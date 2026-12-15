/**
 * `npm run eval`: checks retrieval quality with the REAL embedding model (local only, never CI).
 *
 * 1. Answer quality (TEST_CASES C1–C10, C9 dropped): is the expected document + section in the
 *    top 3? Target ≥ 8 / 9 (PRD metric M3).
 * 2. "I don't know" (C11, C11b, C12): profit, revenue and salary must return found: false.
 * 3. Wrong-topic questions (C13–C15): reported only. They score like real answers, so Claude, not
 *    the threshold, decides that the passages don't answer them (DECISIONS Q49).
 * 4. A threshold sweep, as the evidence for MIN_RELEVANCE.
 *
 * Needs `npm run ingest` first. Exits with code 1 if a target is missed.
 */
import { loadConfig, loadDotEnv } from '../src/config.js';
import { createLocalEmbedder } from '../src/services/embedder.js';
import { openVectorStore, type SearchHit } from '../src/services/vectorStore.js';
import { companyPaths } from '../src/tenancy.js';

interface AnswerCase {
  id: string;
  query: string;
  /** Any of these "Document > section prefix" pairs counts as the correct source. */
  expected: { document: string; section?: string }[];
}

const ANSWER_CASES: AnswerCase[] = [
  {
    id: 'C1',
    query: 'How many days of credit do we give new customers?',
    expected: [{ document: 'Credit Terms.docx', section: '3. Credit Period' }],
  },
  {
    id: 'C2',
    query: 'What happens if a customer pays late?',
    expected: [{ document: 'Credit Terms.docx', section: '5. Late Payment' }],
  },
  {
    id: 'C3',
    query: 'How soon do we deliver cement orders in the city?',
    expected: [{ document: 'Delivery SOP.pdf', section: '2. Order Confirmation and Delivery' }],
  },
  {
    id: 'C4',
    query: 'Who checks the goods when the truck is unloaded?',
    expected: [
      { document: 'Delivery SOP.pdf', section: '4. Unloading at Site' },
      { document: 'Delivery SOP.pdf', section: '5. Inspection on Receipt' },
    ],
  },
  {
    id: 'C5',
    query: 'What is the price of a 50 kg bag of OPC 53 cement?',
    expected: [{ document: 'Price List.pdf', section: '2. Cement' }],
  },
  {
    id: 'C6',
    query: 'How many casual leaves do employees get per year?',
    expected: [{ document: 'HR Leave Policy.docx', section: '4. Casual Leave' }],
  },
  {
    id: 'C7',
    query: 'Can a customer return unopened cement bags?',
    expected: [{ document: 'Return Policy.pdf', section: '2. Standard Returns' }],
  },
  {
    id: 'C8',
    query: 'Broken tiles on arrival, what do we do?',
    expected: [{ document: 'Return Policy.pdf', section: '3. Damaged or Broken Goods' }],
  },
  {
    id: 'C10',
    query: 'Which cement brands do we stock?',
    expected: [{ document: 'Price List.pdf' }, { document: 'Company Overview.docx' }],
  },
];

/** Demo question 1 (B1) must rank the Return Policy section FIRST, not just in the top 3. */
const DEMO_B1 = {
  query: 'What is our return policy for damaged tiles?',
  expected: { document: 'Return Policy.pdf', section: '3. Damaged or Broken Goods' },
};

const NOT_FOUND_CASES = [
  { id: 'C11', query: 'What was our profit last year?' },
  { id: 'C11b', query: 'Okay, then what was our revenue?' },
  { id: 'C12', query: 'What is the salary of our accountant?' },
];

const WRONG_TOPIC_CASES = [
  { id: 'C13', query: 'How many bags of cement are in stock right now?' },
  { id: 'C14', query: 'What is the weather in Jaipur?' },
  { id: 'C15', query: 'What is our return policy for laptops?' },
];

const TOP_K = 3;
const FETCH = 5;
const TARGET = 8;

function matches(hit: SearchHit, expected: AnswerCase['expected'][number]): boolean {
  return (
    hit.document === expected.document &&
    (expected.section === undefined || hit.section.startsWith(expected.section))
  );
}

const label = (hit: SearchHit | undefined) =>
  hit ? `${hit.document} › ${hit.section} (${hit.score.toFixed(2)})` : '(nothing)';

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const store = await openVectorStore(companyPaths(config));
  const embedder = createLocalEmbedder();
  const threshold = config.minRelevance;

  const search = async (query: string): Promise<SearchHit[]> => {
    const [vector] = await embedder.embed([query]);
    if (!vector) throw new Error('no vector');
    return store.search(vector, FETCH);
  };

  console.log(
    `Retrieval eval for ${config.companyId} (${store.kind} store, MIN_RELEVANCE ${threshold})\n`,
  );

  // 1. Answer quality
  console.log(`Answer quality: correct source in the top ${TOP_K}`);
  const answered: { id: string; rank: number; score: number }[] = [];
  let correct = 0;
  for (const c of ANSWER_CASES) {
    const hits = await search(c.query);
    const rank = hits
      .slice(0, TOP_K)
      .findIndex((hit) => hit.score >= threshold && c.expected.some((e) => matches(hit, e)));
    const ok = rank >= 0;
    if (ok) {
      correct += 1;
      answered.push({ id: c.id, rank: rank + 1, score: hits[rank]?.score ?? 0 });
    }
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'} ${c.id.padEnd(4)} rank ${ok ? rank + 1 : '-'}  ${c.query}\n         top: ${label(hits[0])}${ok && rank > 0 ? `\n         hit: ${label(hits[rank])}` : ''}`,
    );
  }
  console.log(`  Score: ${correct} / ${ANSWER_CASES.length} (target ≥ ${TARGET})\n`);

  const b1 = await search(DEMO_B1.query);
  const b1Ok = b1[0] !== undefined && matches(b1[0], DEMO_B1.expected);
  console.log(`Demo question 1 (B1): ${b1Ok ? 'PASS' : 'FAIL'}, first result ${label(b1[0])}`);
  console.log(`  second: ${label(b1[1])}\n`);

  // 2. Must be "not found"
  console.log(`"I don't know" (must be found: false at ${threshold})`);
  let notFoundOk = 0;
  const unrelatedTop: number[] = [];
  for (const c of NOT_FOUND_CASES) {
    const hits = await search(c.query);
    const top = hits[0]?.score ?? 0;
    unrelatedTop.push(top);
    const ok = top < threshold;
    if (ok) notFoundOk += 1;
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${c.id.padEnd(4)} top ${top.toFixed(2)}  ${c.query}`);
  }
  console.log(`  Score: ${notFoundOk} / ${NOT_FOUND_CASES.length}\n`);

  // 3. Wrong-topic: report only
  console.log('Wrong-topic questions (reported only; Claude decides from the passages, Q49)');
  for (const c of WRONG_TOPIC_CASES) {
    const hits = await search(c.query);
    console.log(`  ${c.id.padEnd(4)} ${c.query}\n         top: ${label(hits[0])}`);
  }

  // 4. Threshold sweep
  const correctScores = answered.map((a) => a.score);
  console.log('\nThreshold sweep (correct answers kept / unrelated questions blocked)');
  for (let t = 0.25; t <= 0.651; t += 0.05) {
    const kept = correctScores.filter((s) => s >= t).length;
    const blocked = unrelatedTop.filter((s) => s < t).length;
    console.log(
      `  ${t.toFixed(2)}  kept ${kept}/${correctScores.length}  blocked ${blocked}/${unrelatedTop.length}${Math.abs(t - threshold) < 1e-9 ? '  ← current' : ''}`,
    );
  }
  console.log(
    `  Lowest correct-answer score ${Math.min(...correctScores).toFixed(2)}, highest unrelated score ${Math.max(...unrelatedTop).toFixed(2)}`,
  );

  const pass = correct >= TARGET && notFoundOk === NOT_FOUND_CASES.length && b1Ok;
  console.log(`\nResult: ${pass ? 'PASS' : 'FAIL'}`);
  if (!pass) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
