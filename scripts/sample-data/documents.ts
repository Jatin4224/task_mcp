/**
 * Content of the 8 fictional company documents (DECISIONS Q19–Q26, Q33, Q35).
 *
 * Rules every document follows:
 * - Numbered section headings; the number is added by the writers ("3. Damaged ...").
 * - No profit, margin, cost-price or revenue figures anywhere (Q23).
 * - Facts agree with the CSVs: credit periods (30/45 days), cities, salespeople.
 * - PDFs use "Rs." because the built-in PDF fonts have no ₹ glyph; Word files use ₹.
 */

export type Block =
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'table'; columns: [string, string, string]; rows: [string, string, string][] };

export interface Section {
  heading: string;
  blocks: Block[];
}

export interface SampleDocument {
  title: string;
  fileName: string;
  format: 'pdf' | 'docx';
  version: string;
  effective: string;
  sections: Section[];
}

export const COMPANY_NAME = 'Sharma Building Supplies';
export const FICTIONAL_NOTICE = 'Fictional sample data created for the OARTH assignment';

const p = (text: string): Block => ({ kind: 'paragraph', text });
const bullets = (...items: string[]): Block => ({ kind: 'bullets', items });

const returnPolicy: SampleDocument = {
  title: 'Return Policy',
  fileName: 'Return Policy.pdf',
  format: 'pdf',
  version: '3.0',
  effective: '1 April 2026',
  sections: [
    {
      heading: 'Purpose and Scope',
      blocks: [
        p(
          'This policy explains when and how customers can return goods bought from Sharma Building Supplies. It applies to all cement, TMT steel, tiles, adhesives and accessories supplied from our Jaipur warehouse and our Ajmer and Kota branch yards, for both trade customers on credit and walk-in retail customers.',
        ),
      ],
    },
    {
      heading: 'Standard Returns',
      blocks: [
        p(
          'Goods that are not damaged or defective can be returned within the time limits below, provided they are in their original condition and the customer quotes the invoice number.',
        ),
        bullets(
          'Cement: unopened bags in original, dry and undamaged packaging, within 7 days of delivery.',
          'TMT steel: unused, uncut and unbent bars, within 15 days of delivery.',
          'Tiles: full, unopened boxes from the same batch, within 15 days of delivery.',
        ),
        p(
          'A restocking fee of 5 per cent of the returned value applies to standard returns. The balance is credited to the customer account after our warehouse team inspects the goods.',
        ),
      ],
    },
    {
      heading: 'Damaged or Broken Goods on Delivery',
      blocks: [
        p(
          'Tiles, cement bags or any other goods that arrive damaged or broken must be reported to us within 48 hours of delivery. The customer must send clear photos of the damaged items and of the boxes or packaging, together with the invoice number, to their salesperson or to the branch on WhatsApp or email.',
        ),
        p(
          'Damaged tiles reported within 48 hours are replaced free of charge with the same design and the same batch. If the same batch is no longer available, we issue a full credit note for the damaged quantity instead. Our delivery team collects the damaged goods at no charge when the replacement is delivered.',
        ),
        p(
          'Damaged tiles must not be installed. Once tiles are fixed they are no longer covered by this section; defects found after installation are handled under the Warranty and Quality Claims policy. Damage reported after 48 hours is accepted only at the branch manager’s discretion.',
        ),
      ],
    },
    {
      heading: 'Non-returnable Items',
      blocks: [
        bullets(
          'Steel bars that have been cut, bent or welded.',
          'Cement bags that have been opened or exposed to moisture.',
          'Tiles bought from clearance or discontinued lots, and mixed-batch tiles.',
          'Special orders placed on request, including non-stock tile designs.',
          'Opened adhesive, grout and wall putty bags.',
        ),
      ],
    },
    {
      heading: 'How to Request a Return',
      blocks: [
        p(
          'Contact your salesperson or the branch with the invoice number, the items and quantities you want to return, and the reason. The warehouse team inspects returned goods within 2 working days of receiving them and confirms whether the return is accepted.',
        ),
      ],
    },
    {
      heading: 'Refunds and Credit Notes',
      blocks: [
        p(
          'Accepted returns from trade customers are settled as a credit note against future purchases, issued within 5 working days of inspection. Retail customers who paid at the counter receive a refund to the original payment method within 10 working days.',
        ),
      ],
    },
  ],
};

const creditTerms: SampleDocument = {
  title: 'Credit Terms',
  fileName: 'Credit Terms.docx',
  format: 'docx',
  version: '2.1',
  effective: '1 April 2026',
  sections: [
    {
      heading: 'Purpose',
      blocks: [
        p(
          'These terms explain how Sharma Building Supplies offers credit to registered trade customers such as contractors, builders and retailers, and what happens when payments are late.',
        ),
      ],
    },
    {
      heading: 'Eligibility and Application',
      blocks: [
        p(
          'New customers can apply for credit after six months of cash purchases with us. The application needs a GST registration certificate, PAN, address proof and two trade references. The accounts team and the branch manager review each application and reply within 7 working days.',
        ),
      ],
    },
    {
      heading: 'Credit Period',
      blocks: [
        p(
          'The standard credit period is 30 days from the invoice date. Customers with at least two years of on-time payments can be approved for an extended credit period of 45 days. New customers always start on 30 days.',
        ),
        p(
          'The due date is printed on every invoice and is the invoice date plus the customer’s credit period.',
        ),
      ],
    },
    {
      heading: 'Credit Limits',
      blocks: [
        p(
          'Every credit customer has a credit limit, which is the most they can owe us at any time. Limits are reviewed every six months. An order that would take a customer above their limit needs advance payment for the excess or written approval from the branch manager.',
        ),
      ],
    },
    {
      heading: 'Late Payment',
      blocks: [
        bullets(
          '7 days after the due date: the salesperson sends a payment reminder.',
          '30 days after the due date: new credit orders are put on hold until the overdue amount is cleared.',
          'More than 30 days after the due date: interest of 1.5 per cent per month is charged on the overdue amount.',
          '60 days after the due date: the account is referred to the owner and the credit facility may be withdrawn.',
        ),
      ],
    },
    {
      heading: 'Payment Methods',
      blocks: [
        p(
          'Payments can be made by NEFT, RTGS, UPI or cheque. Post-dated cheques are accepted only from customers on the 45-day credit period. Cash payments are accepted at the counter up to the legal limit.',
        ),
      ],
    },
    {
      heading: 'Disputed Invoices',
      blocks: [
        p(
          'Any dispute about an invoice must be raised within 7 days of the invoice date. The undisputed part of the invoice must still be paid by the due date.',
        ),
      ],
    },
  ],
};

const deliverySop: SampleDocument = {
  title: 'Delivery SOP',
  fileName: 'Delivery SOP.pdf',
  format: 'pdf',
  version: '1.4',
  effective: '1 April 2026',
  sections: [
    {
      heading: 'Purpose and Scope',
      blocks: [
        p(
          'This standard operating procedure describes how orders are scheduled, loaded, delivered and handed over to customers from our Jaipur warehouse and the Ajmer and Kota branch yards.',
        ),
      ],
    },
    {
      heading: 'Order Confirmation and Delivery Timelines',
      blocks: [
        p('Orders confirmed by 2 pm are dispatched as follows:'),
        bullets(
          'Within Jaipur city: next working day.',
          'Ajmer, Kota and Udaipur: within 2 to 3 working days.',
          'Gurugram and Delhi: within 3 to 4 working days.',
        ),
        p(
          'Delivery within Jaipur is free for orders above Rs. 25,000. Smaller orders and deliveries outside Jaipur are charged as shown in the Price List.',
        ),
      ],
    },
    {
      heading: 'Loading and Vehicle Checks',
      blocks: [
        p(
          'Cement is loaded only on covered trucks with tarpaulins tied down. Tile boxes are loaded standing on edge, no more than 8 boxes high, with wooden spacers between rows. Steel bars are bundled by diameter and tagged with the invoice number. The dispatch supervisor checks the load against the delivery challan before the truck leaves.',
        ),
      ],
    },
    {
      heading: 'Unloading at Site',
      blocks: [
        p(
          'The customer must provide safe access to the site and a clear, dry unloading area. Our crew unloads cement and tiles. Steel bundles above 2 tonnes are unloaded by crane, arranged by the customer.',
        ),
        p(
          'The customer or their site supervisor must check the goods with our driver while they are unloaded, count every item against the delivery challan, and look for visible damage before signing.',
        ),
      ],
    },
    {
      heading: 'Inspection on Receipt and Delivery Challan',
      blocks: [
        p(
          'Any shortage or visible damage must be written on the delivery challan before it is signed, and photographed. Damaged goods must then be reported within 48 hours as set out in section 3 of the Return Policy. A challan signed without remarks is treated as confirmation that the goods arrived complete and in good condition.',
        ),
      ],
    },
    {
      heading: 'Failed or Rescheduled Deliveries',
      blocks: [
        p(
          'If the site is closed or nobody is available to receive the goods, the truck returns to the warehouse and a re-delivery charge applies. Customers who need to move a delivery must tell their salesperson at least one working day in advance.',
        ),
      ],
    },
    {
      heading: 'Proof of Delivery',
      blocks: [
        p(
          'The driver photographs the signed challan at the site and uploads it to the dispatch system on the same day. The original challan is returned to the accounts team within 3 working days.',
        ),
      ],
    },
  ],
};

const priceList: SampleDocument = {
  title: 'Price List',
  fileName: 'Price List.pdf',
  format: 'pdf',
  version: 'Q3-2026',
  effective: '1 October 2026',
  sections: [
    {
      heading: 'About This Price List',
      blocks: [
        p(
          'Prices are in Indian rupees per unit shown. All prices are exclusive of GST, which is charged at the prevailing rate on the tax invoice. Prices are valid until the next revision. Quantity rates for large orders are available from your salesperson.',
        ),
      ],
    },
    {
      heading: 'Cement',
      blocks: [
        {
          kind: 'table',
          columns: ['Product', 'Unit', 'Price (Rs.)'],
          rows: [
            ['Shakti OPC 53 Grade Cement', '50 kg bag', '420.00'],
            ['Shakti PPC Cement', '50 kg bag', '390.00'],
            ['Aravali OPC 43 Grade Cement', '50 kg bag', '400.00'],
            ['Aravali PSC Cement', '50 kg bag', '385.00'],
            ['Shakti White Cement', '5 kg bag', '260.00'],
          ],
        },
      ],
    },
    {
      heading: 'TMT Steel Bars',
      blocks: [
        {
          kind: 'table',
          columns: ['Product', 'Unit', 'Price (Rs.)'],
          rows: [
            ['Rajputana Fe 500D TMT Bar 8 mm', 'per kg', '66.00'],
            ['Rajputana Fe 500D TMT Bar 10 mm', 'per kg', '64.50'],
            ['Rajputana Fe 500D TMT Bar 12 mm', 'per kg', '63.00'],
            ['Rajputana Fe 500D TMT Bar 16 mm', 'per kg', '62.50'],
            ['Rajputana Fe 500D TMT Bar 20 mm', 'per kg', '62.50'],
            ['Vajra Fe 550D TMT Bar 12 mm', 'per kg', '65.00'],
            ['Vajra Fe 550D TMT Bar 16 mm', 'per kg', '64.50'],
            ['Binding Wire 18 gauge', 'per kg', '88.00'],
          ],
        },
      ],
    },
    {
      heading: 'Tiles',
      blocks: [
        {
          kind: 'table',
          columns: ['Product', 'Unit', 'Price (Rs.)'],
          rows: [
            ['Marwar Ceramics Floor Tile 400x400 mm', 'per sq ft', '42.00'],
            ['Marwar Ceramics Wall Tile 300x450 mm', 'per sq ft', '38.00'],
            ['Marwar Anti-Skid Bathroom Tile 300x300 mm', 'per sq ft', '52.00'],
            ['Pinkstone Vitrified Tile 600x600 mm', 'per sq ft', '68.00'],
            ['Pinkstone Double Charge Vitrified Tile 800x800 mm', 'per sq ft', '84.00'],
            ['Pinkstone Glazed Vitrified Tile 600x1200 mm', 'per sq ft', '96.00'],
            ['Pinkstone Parking Tile 300x300 mm', 'per sq ft', '48.00'],
          ],
        },
      ],
    },
    {
      heading: 'Tile Adhesives and Accessories',
      blocks: [
        {
          kind: 'table',
          columns: ['Product', 'Unit', 'Price (Rs.)'],
          rows: [
            ['Tile Adhesive Type 1 grey', '20 kg bag', '420.00'],
            ['Tile Adhesive Type 2 white, for large tiles', '20 kg bag', '640.00'],
            ['Cement Grout', '1 kg pack', '95.00'],
            ['Epoxy Tile Grout', '1 kg pack', '340.00'],
            ['Tile Spacers 3 mm', 'pack of 100', '60.00'],
            ['Wall Putty', '40 kg bag', '780.00'],
          ],
        },
      ],
    },
    {
      heading: 'Delivery and Handling Charges',
      blocks: [
        p(
          'Delivery within Jaipur is free for orders above Rs. 25,000; smaller orders are charged Rs. 800 per trip. Delivery outside Jaipur is quoted per order. Unloading of cement and tiles by our crew is included. Crane unloading of steel is arranged by the customer.',
        ),
      ],
    },
  ],
};

const leavePolicy: SampleDocument = {
  title: 'HR Leave Policy',
  fileName: 'HR Leave Policy.docx',
  format: 'docx',
  version: '2.0',
  effective: '1 January 2026',
  sections: [
    {
      heading: 'Scope',
      blocks: [
        p(
          'This policy applies to all permanent employees of Sharma Building Supplies at the head office, the Jaipur warehouse and the branch yards. Contract and temporary staff follow the terms in their contracts.',
        ),
      ],
    },
    {
      heading: 'Leave Year and Eligibility',
      blocks: [
        p(
          'The leave year runs from 1 January to 31 December. Employees who join during the year receive leave in proportion to the months remaining.',
        ),
      ],
    },
    {
      heading: 'Earned Leave',
      blocks: [
        p(
          'Employees earn 18 days of earned leave per year, credited at 1.5 days per completed month. Up to 30 days of unused earned leave can be carried forward to the next year.',
        ),
      ],
    },
    {
      heading: 'Casual Leave',
      blocks: [
        p(
          'Employees get 8 days of casual leave per year for personal matters. No more than 3 days of casual leave can be taken in a row, and unused casual leave lapses at the end of the year.',
        ),
      ],
    },
    {
      heading: 'Sick Leave',
      blocks: [
        p(
          'Employees get 7 days of sick leave per year. A medical certificate is required for sick leave of more than 2 days in a row.',
        ),
      ],
    },
    {
      heading: 'Public Holidays',
      blocks: [
        p(
          'The company observes 10 paid public holidays each year. The list for the coming year is shared in December. Warehouse staff who work on a public holiday receive a compensatory day off within 30 days.',
        ),
      ],
    },
    {
      heading: 'Maternity and Paternity Leave',
      blocks: [
        p(
          'Women employees are entitled to 26 weeks of paid maternity leave as provided by law. Male employees get 7 days of paternity leave, to be taken within 3 months of the birth or adoption.',
        ),
      ],
    },
    {
      heading: 'Applying for Leave',
      blocks: [
        p(
          'Earned leave must be applied for at least 3 working days in advance and approved by the employee’s manager. Warehouse and delivery staff must also inform the dispatch supervisor. During the peak construction season from October to March, earned leave of more than 5 days needs the branch manager’s approval.',
        ),
      ],
    },
  ],
};

const warranty: SampleDocument = {
  title: 'Warranty and Quality Claims',
  fileName: 'Warranty and Quality Claims.docx',
  format: 'docx',
  version: '1.2',
  effective: '1 April 2026',
  sections: [
    {
      heading: 'Scope',
      blocks: [
        p(
          'This policy covers manufacturing defects and quality problems found in products after they have been delivered and accepted, including after installation. Goods damaged in transit are not a warranty matter and must be reported under section 3 of the Return Policy within 48 hours of delivery.',
        ),
      ],
    },
    {
      heading: 'Tiles: Manufacturing Defects After Installation',
      blocks: [
        p(
          'Manufacturing defects in tiles that appear after installation, such as glaze cracks, warping, delamination or shade variation beyond the batch tolerance, can be claimed within 12 months of the invoice date. We raise the claim with the manufacturer, whose inspector visits the site.',
        ),
        p(
          'If the manufacturer approves the claim, replacement tiles are supplied free of charge. Labour for removing and refixing tiles is not covered unless the manufacturer agrees to it in writing.',
        ),
      ],
    },
    {
      heading: 'Cement: Quality Complaints',
      blocks: [
        p(
          'Complaints about setting time or strength must be reported within 30 days of delivery. Keep at least one unopened bag from the same batch; the manufacturer tests it in an approved laboratory before deciding the claim.',
        ),
      ],
    },
    {
      heading: 'TMT Steel: Quality Certificates and Claims',
      blocks: [
        p(
          'Mill test certificates are available on request for every steel delivery. Claims for bend or rebend failures must include a test report from a recognised laboratory and the heat number printed on the bar tags.',
        ),
      ],
    },
    {
      heading: 'What Is Not Covered',
      blocks: [
        bullets(
          'Damage caused by wrong storage at the site, such as cement kept on bare ground or tiles stacked flat.',
          'Wrong mixing, curing or fixing methods, and poor workmanship.',
          'Use of adhesives or grout not recommended for the tile type.',
          'Natural shade variation within the same batch.',
        ),
      ],
    },
    {
      heading: 'How to Raise a Claim',
      blocks: [
        p(
          'Send the claim to your salesperson with the invoice number, the batch number from the tile boxes or cement bags, and clear photos of the problem. We acknowledge every claim within 2 working days. Most claims are settled within 15 to 30 days, depending on the manufacturer’s inspection.',
        ),
      ],
    },
  ],
};

const siteSafety: SampleDocument = {
  title: 'Site Safety and Material Handling',
  fileName: 'Site Safety and Material Handling.pdf',
  format: 'pdf',
  version: '1.1',
  effective: '1 April 2026',
  sections: [
    {
      heading: 'Purpose',
      blocks: [
        p(
          'This guide sets out safety rules for our warehouse and yard staff and gives customers advice on storing and handling cement, steel and tiles at their sites.',
        ),
      ],
    },
    {
      heading: 'Personal Protective Equipment',
      blocks: [
        p(
          'Everyone working in the warehouse or yard must wear a safety helmet and safety shoes. Gloves are required when handling steel and tiles, and dust masks when handling cement.',
        ),
      ],
    },
    {
      heading: 'Storing Cement',
      blocks: [
        bullets(
          'Stack bags on a raised wooden platform at least 15 cm above the floor and 30 cm away from walls.',
          'Keep stacks no more than 10 bags high and cover them with plastic sheets.',
          'Use the oldest stock first and use cement within 90 days of manufacture.',
        ),
      ],
    },
    {
      heading: 'Handling and Storing Steel',
      blocks: [
        p(
          'Store steel bars on timber supports, separated by diameter and grade, and cover them against rain. Never walk on stacked bars. Two people must carry bars longer than 6 metres.',
        ),
      ],
    },
    {
      heading: 'Handling and Storing Tiles',
      blocks: [
        p(
          'Store tile boxes standing on edge on a flat, dry surface, never stacked flat. Keep boxes from the same batch together. Large-format tiles such as 600x1200 mm must be carried by two people, holding the box vertically.',
        ),
      ],
    },
    {
      heading: 'Vehicle Movement in the Yard',
      blocks: [
        p(
          'The speed limit inside the yard is 10 km/h. Reversing trucks must be guided by a banksman, and nobody may stand under a load being lifted by crane.',
        ),
      ],
    },
    {
      heading: 'Incident Reporting',
      blocks: [
        p(
          'Every injury or near miss must be reported to the warehouse supervisor on the same day. First aid kits are kept at the warehouse office, the loading bay and each branch office.',
        ),
      ],
    },
  ],
};

const companyOverview: SampleDocument = {
  title: 'Company Overview',
  fileName: 'Company Overview.docx',
  format: 'docx',
  version: '2026',
  effective: '1 April 2026',
  sections: [
    {
      heading: 'About Us',
      blocks: [
        p(
          'Sharma Building Supplies was founded in 1998 by Rajesh Sharma in Jaipur. We distribute cement, TMT steel, tiles and fixing materials to contractors, builders and retailers across Rajasthan and the Delhi NCR region. The company has about 40 staff.',
        ),
      ],
    },
    {
      heading: 'What We Sell',
      blocks: [
        bullets(
          'Cement: Shakti Cement (OPC 53, PPC and white cement) and Aravali Cement (OPC 43 and PSC).',
          'TMT steel: Rajputana TMT (Fe 500D) and Vajra Steel (Fe 550D), with binding wire.',
          'Tiles: Marwar Ceramics floor, wall and anti-skid tiles, and Pinkstone vitrified and parking tiles.',
          'Fixing materials: tile adhesives, grout, spacers and wall putty.',
        ),
      ],
    },
    {
      heading: 'Locations',
      blocks: [
        p(
          'Our head office and main warehouse are in the Sitapura Industrial Area, Jaipur. We run branch yards in Ajmer and Kota. Customers in Udaipur, Gurugram and Delhi are served from Jaipur through our own trucks and partner transporters.',
        ),
      ],
    },
    {
      heading: 'Sales Team',
      blocks: [
        bullets(
          'Ravi Meena: Jaipur contractors and builders.',
          'Pooja Saini: Kota and Jaipur retailers.',
          'Amit Choudhary: Ajmer and Udaipur.',
          'Neha Gupta: Gurugram and Delhi.',
        ),
        p('Each credit customer has one salesperson who handles orders, reminders and follow-ups.'),
      ],
    },
    {
      heading: 'Working Hours and Contact',
      blocks: [
        p(
          'We are open Monday to Saturday from 9 am to 7 pm and closed on Sundays and public holidays. Orders can be placed with your salesperson, by phone at the head office, or by email to orders@sharmabuildingsupplies.example.',
        ),
      ],
    },
    {
      heading: 'Customers We Serve',
      blocks: [
        p(
          'Our customers include building contractors, real estate developers, interior firms, hardware and tile retailers, and individual home builders. Most trade customers buy on credit under our Credit Terms.',
        ),
      ],
    },
  ],
};

export const DOCUMENTS: SampleDocument[] = [
  returnPolicy,
  creditTerms,
  deliverySop,
  priceList,
  leavePolicy,
  warranty,
  siteSafety,
  companyOverview,
];
