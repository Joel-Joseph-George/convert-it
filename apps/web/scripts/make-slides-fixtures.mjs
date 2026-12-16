// Builds the Word files used to test Word to PowerPoint.
//   node scripts/make-slides-fixtures.mjs [outDir]   (default: e2e/fixtures)
// policy.docx: a handbook with a Title, headings, a list, a table and a picture.
// essay.docx: plain paragraphs with no headings.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';

const out = process.argv[2] ?? new URL('../e2e/fixtures', import.meta.url).pathname;

/** A small solid-colour PNG with a darker band, so the picture is visible on a slide. */
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = [0];
    for (let x = 0; x < w; x++) row.push(...(y > h * 0.6 ? [15, 118, 110] : [94, 234, 212]));
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const H = (text, level) => new Paragraph({ text, heading: level });
const P = (text) => new Paragraph({ children: [new TextRun(text)] });
const B = (text) => new Paragraph({ text, bullet: { level: 0 } });
const row = (cells) => new TableRow({ children: cells.map((c) => new TableCell({ children: [P(c)] })) });

const policy = new Document({
  sections: [{
    children: [
      new Paragraph({ text: 'Remote Work Policy', heading: HeadingLevel.TITLE }),
      new Paragraph({ text: 'How we work from home, starting January 2027', style: 'Subtitle' }),
      H('Purpose', HeadingLevel.HEADING_1),
      P('This policy explains how employees can work from home while keeping the team productive and connected. It applies to every full-time and part-time employee in the company. The goal is to give people flexibility without losing the collaboration that happens in the office. Managers and employees share responsibility for making remote work succeed. This document replaces the temporary guidance issued in 2024.'),
      H('Eligibility', HeadingLevel.HEADING_1),
      P('Most roles can be done remotely for part of the week. Employees become eligible after completing their three-month probation period. However, roles that need physical presence (such as reception, lab work and the warehouse) are not eligible. Managers approve remote work requests based on the needs of the team. A request can be turned down if the employee has an open performance plan. Approval is reviewed every six months.'),
      H('Working hours', HeadingLevel.HEADING_1),
      P('Remote employees keep the same working hours as their office colleagues. Everyone must be available during the core hours of 10:00 to 16:00 in their local time zone. Outside core hours, people can arrange their day as they like. Additionally, employees should update their calendar status so colleagues know when they are reachable. Overtime rules are the same whether you work at home or in the office.'),
      B('Core hours are 10:00 to 16:00, local time.'),
      B('Keep your calendar status up to date.'),
      B('Breaks follow the normal leave rules.'),
      H('Equipment and security', HeadingLevel.HEADING_1),
      H('Equipment', HeadingLevel.HEADING_2),
      P('The company provides a laptop, a monitor and a headset for every remote employee. Employees can claim up to 300 euros a year for internet costs and office furniture. It is important to note that claims must include a receipt. Equipment stays the property of the company and must be returned when the employee leaves. Broken equipment is repaired or replaced by IT at no cost to the employee. Requests for extra equipment, such as a second monitor, go through the IT service desk.'),
      new Table({ rows: [row(['Item', 'Provided by', 'Budget']), row(['Laptop', 'IT', 'Covered']), row(['Monitor and headset', 'IT', 'Covered']), row(['Internet and furniture', 'Employee claim', '300 euros a year'])] }),
      H('Security', HeadingLevel.HEADING_2),
      P('All work must be done on company devices, never on personal computers. Company laptops must use full-disk encryption and the company VPN when handling customer data. Lost or stolen devices must be reported to IT within 24 hours. Public Wi-Fi may only be used with the VPN switched on. Printed documents with customer data must be shredded, not thrown away. Family members and visitors must not use company devices. Screens must be locked whenever the employee steps away, even at home. Security training is repeated every year and is required for all remote employees.'),
      H('Communication', HeadingLevel.HEADING_1),
      P('Clear communication matters more when the team is not in the same room. Teams hold a short video check-in at least twice a week. Urgent questions go to chat, and decisions are written down in the team wiki so everyone can find them later. Cameras are encouraged in meetings but not required. Managers hold a one-to-one meeting with each remote employee every two weeks. For example, a manager may use this time to discuss workload, goals and wellbeing.'),
      new Paragraph({ children: [new ImageRun({ type: 'png', data: png(160, 100), transformation: { width: 320, height: 200 }, altText: { name: 'chart', description: 'Weekly check-in rhythm', title: 'Check-ins' } })] }),
      H('Review of this policy', HeadingLevel.HEADING_1),
      P('Human Resources reviews this policy once a year. Feedback from employees is collected through the annual survey. Changes are announced at least one month before they take effect. Questions about the policy can be sent to the HR team at any time.'),
    ],
  }],
});

const essay = new Document({
  sections: [{
    children: [
      P('Cities around the world are planting more trees to cope with hotter summers. Streets without shade can be several degrees warmer than streets lined with trees. This effect, known as the urban heat island, makes heat waves more dangerous for older people and young children. Trees cool the air by shading surfaces and by releasing water vapour through their leaves.'),
      P('Planting trees is cheaper than many other ways of cooling a city. A young tree costs a few hundred euros to plant and maintain for its first years. Air conditioning, by contrast, uses a lot of electricity and pushes even more heat into the street. Over twenty years, a well-placed tree can save more energy than it costs.'),
      P('Not every tree suits every street. Some species need a lot of water, which is a problem in dry regions. Others have roots that damage pavements and pipes. City planners now choose species that tolerate drought and heat, and they mix several species so a single disease cannot wipe out a whole street.'),
      P('Trees also bring benefits beyond cooling. They absorb rainwater and reduce flooding after storms. They give birds and insects a place to live. Studies show that people who live near green streets report less stress and walk more. House prices on tree-lined streets are often higher as well.'),
      P('The biggest challenge is keeping young trees alive. Many newly planted trees die in their first three summers because nobody waters them. Some cities now ask residents to adopt a tree and water it during dry spells. Apps let volunteers see which trees need water and record when they have watered them.'),
      P('In the end, trees are a long-term investment. The benefits grow as the trees grow, and a tree planted today will give the most shade in twenty or thirty years. Cities that start planting now will be better prepared for the summers to come.'),
    ],
  }],
});

fs.writeFileSync(`${out}/policy.docx`, await Packer.toBuffer(policy));
fs.writeFileSync(`${out}/essay.docx`, await Packer.toBuffer(essay));
console.log(`Wrote policy.docx and essay.docx to ${out}`);
