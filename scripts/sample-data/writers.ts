/**
 * Turns a SampleDocument into a real PDF (pdfkit) or Word file (docx).
 *
 * Headings are written as "N. Heading" in bold (PDF) or as Word "Heading 2" styles (DOCX),
 * so the ingest step can find sections and cite them. Every page/file carries the
 * fictional-data notice in its footer (Q26).
 */
import { createWriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { finished } from 'node:stream/promises';
import { Document, Footer, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import PDFDocument from 'pdfkit';
import { type Block, COMPANY_NAME, FICTIONAL_NOTICE, type SampleDocument } from './documents.js';

const FIXED_CREATION_DATE = new Date(Date.UTC(2026, 3, 1));

function sectionHeading(index: number, heading: string): string {
  return `${index + 1}. ${heading}`;
}

function subtitle(doc: SampleDocument): string {
  return `${COMPANY_NAME} · Version ${doc.version} · Effective ${doc.effective}`;
}

/* ------------------------------------------------------------------ PDF */

type Pdf = InstanceType<typeof PDFDocument>;

function ensureSpace(pdf: Pdf, needed: number): void {
  if (pdf.y + needed > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
}

function drawTable(pdf: Pdf, block: Extract<Block, { kind: 'table' }>): void {
  const left = pdf.page.margins.left;
  const width = pdf.page.width - left - pdf.page.margins.right;
  const columnX = [left, left + width * 0.64, left + width * 0.82];
  const columnWidth = [width * 0.62, width * 0.17, width * 0.18];
  const rowHeight = 17;

  let y = pdf.y;
  const drawRow = (cells: readonly string[], bold: boolean) => {
    if (y + rowHeight > pdf.page.height - pdf.page.margins.bottom) {
      pdf.addPage();
      y = pdf.page.margins.top;
    }
    pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    cells.forEach((cell, c) => {
      pdf.text(cell, columnX[c] ?? left, y, {
        width: columnWidth[c] ?? 0,
        align: c === 2 ? 'right' : 'left',
        lineBreak: false,
      });
    });
    y += rowHeight;
    pdf
      .moveTo(left, y - 4)
      .lineTo(left + width, y - 4)
      .lineWidth(0.5)
      .strokeColor(bold ? '#888888' : '#dddddd')
      .stroke();
  };

  drawRow(block.columns, true);
  for (const row of block.rows) drawRow(row, false);
  pdf.x = left;
  pdf.y = y + 6;
}

function drawBlock(pdf: Pdf, block: Block): void {
  const left = pdf.page.margins.left;
  switch (block.kind) {
    case 'paragraph':
      ensureSpace(pdf, 30);
      pdf.font('Helvetica').fontSize(10.5).fillColor('black').text(block.text, left, pdf.y, {
        lineGap: 2,
      });
      pdf.moveDown(0.6);
      break;
    case 'bullets':
      ensureSpace(pdf, 30);
      pdf.font('Helvetica').fontSize(10.5).fillColor('black');
      pdf.list(block.items, left + 6, pdf.y, { bulletRadius: 1.8, textIndent: 12, lineGap: 2 });
      pdf.x = left;
      pdf.moveDown(0.6);
      break;
    case 'table':
      ensureSpace(pdf, 60);
      drawTable(pdf, block);
      break;
  }
}

export async function writePdf(doc: SampleDocument, outPath: string): Promise<void> {
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: 56, bottom: 64, left: 56, right: 56 },
    bufferPages: true,
    info: {
      Title: doc.title,
      Author: COMPANY_NAME,
      Subject: FICTIONAL_NOTICE,
      CreationDate: FIXED_CREATION_DATE,
    },
  });
  const stream = createWriteStream(outPath);
  pdf.pipe(stream);

  pdf.font('Helvetica-Bold').fontSize(18).fillColor('black').text(doc.title);
  pdf.font('Helvetica').fontSize(10).fillColor('#555555').text(subtitle(doc));
  pdf.fillColor('black').moveDown(1.2);

  doc.sections.forEach((section, index) => {
    ensureSpace(pdf, 70);
    pdf
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor('black')
      .text(sectionHeading(index, section.heading), pdf.page.margins.left, pdf.y);
    pdf.moveDown(0.4);
    for (const block of section.blocks) drawBlock(pdf, block);
    pdf.moveDown(0.4);
  });

  // Footer on every page. Margins are lifted briefly so writing near the bottom
  // doesn't make pdfkit start a new page.
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    const bottomMargin = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    const left = pdf.page.margins.left;
    const width = pdf.page.width - left - pdf.page.margins.right;
    pdf
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#777777')
      .text(
        `${COMPANY_NAME} · ${doc.title} · ${FICTIONAL_NOTICE} · Page ${i + 1} of ${range.count}`,
        left,
        pdf.page.height - 40,
        { width, align: 'center', lineBreak: false },
      );
    pdf.page.margins.bottom = bottomMargin;
  }

  pdf.end();
  await finished(stream);
}

/* ----------------------------------------------------------------- DOCX */

function docxBlocks(block: Block): Paragraph[] {
  switch (block.kind) {
    case 'paragraph':
      return [new Paragraph({ text: block.text, spacing: { after: 160 } })];
    case 'bullets':
      return block.items.map((item) => new Paragraph({ text: item, bullet: { level: 0 } }));
    case 'table':
      // No Word document uses tables today; keep it readable if one ever does.
      return [block.columns, ...block.rows].map((row) => new Paragraph({ text: row.join(' | ') }));
  }
}

export async function writeDocx(doc: SampleDocument, outPath: string): Promise<void> {
  const children: Paragraph[] = [
    new Paragraph({ text: doc.title, heading: HeadingLevel.HEADING_1 }),
    new Paragraph({
      children: [new TextRun({ text: subtitle(doc), italics: true, color: '555555' })],
      spacing: { after: 240 },
    }),
  ];
  doc.sections.forEach((section, index) => {
    children.push(
      new Paragraph({
        text: sectionHeading(index, section.heading),
        heading: HeadingLevel.HEADING_2,
      }),
    );
    for (const block of section.blocks) children.push(...docxBlocks(block));
  });

  const wordDoc = new Document({
    creator: COMPANY_NAME,
    title: doc.title,
    description: FICTIONAL_NOTICE,
    sections: [
      {
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${COMPANY_NAME} · ${doc.title} · ${FICTIONAL_NOTICE}`,
                    size: 16,
                    color: '777777',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  await writeFile(outPath, await Packer.toBuffer(wordDoc));
}
