/** How the approver is written in an uploaded policy: a table, a plain line under the heading, or not at all. */
export type ApprovalStyle = "table" | "text";

export interface PolicyFileOptions {
  /** Written as "Policy Owner: <name>". Leave out to upload a file with no owner. */
  owner?: string;
  /** Written in the "Review and Approval" section. Leave out to upload a file with no approver. */
  approver?: string;
  approval?: ApprovalStyle;
}

/** The import takes the policy title from the text, so the unique title is repeated in the body to keep it. */
const bodyFor = (title: string) => [
  "Version 1.0",
  `1. Purpose: rules for the ${title} system and the company data it holds.`,
  `2. Scope: every employee and contractor using ${title}.`,
  "3. Policy statements: access is granted on a need-to-know basis, reviewed every quarter and removed when a person leaves.",
  "Staff must use multi-factor authentication and report any security incident within 24 hours.",
  "4. Responsibilities: managers approve access, the security team monitors compliance and all staff follow this policy.",
  "5. Enforcement: breaches of this policy may lead to disciplinary action.",
];

const pdfText = (s: string) => s.replace(/[()\\]/g, " ");

/**
 * A one-page PDF that reads like a real policy (the import runs an AI check that the file is a policy).
 * The approval section is a ruled table with real cell borders, or a plain line, as `approval` says.
 */
export function policyPdf(title: string, { owner, approver, approval = "table" }: PolicyFileOptions = {}) {
  const ops: string[] = [];
  let y = 750;
  const text = (s: string, x = 50, bold = false) => {
    ops.push(`BT /${bold ? "F2" : "F1"} 11 Tf 1 0 0 1 ${x} ${y} Tm (${pdfText(s)}) Tj ET`);
  };
  const line = (s: string, bold = false) => {
    text(s, 50, bold);
    y -= 20;
  };

  line(title, true);
  // Ruled table: columns of 150 points, rows of 24 points, every cell drawn as a rectangle. Moves y below it.
  const ruledTable = (rows: string[][], boldHeader: boolean) => {
    const rowHeight = 24;
    rows.forEach((cells, r) => {
      const top = y - r * rowHeight;
      cells.forEach((cell, c) => {
        const x = 50 + c * 150;
        ops.push(`${x} ${top - rowHeight + 6} 150 ${rowHeight} re S`);
        ops.push(`BT /${boldHeader && r === 0 ? "F2" : "F1"} 11 Tf 1 0 0 1 ${x + 6} ${top - rowHeight + 14} Tm (${pdfText(cell)}) Tj ET`);
      });
    });
    y -= rows.length * rowHeight + 14;
  };

  const body = bodyFor(title);
  line(body[0]);
  if (owner) {
    line("Document Control", true);
    // A header row first: the PDF converter reads the first table row as column headings.
    ruledTable([["Field", "Value"], ["Policy Owner", owner]], true);
  }
  for (const l of body.slice(1)) line(l);
  y -= 10;
  line("Review and Approval", true);

  if (approval === "text") {
    if (approver) line(`Approved By: ${approver}`);
  } else {
    ruledTable([["Name", "Role", "Date"], ...(approver ? [[approver, "Approver", "01 Dec 2026"]] : [])], true);
  }

  const stream = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return { name: "e2e-policy.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) };
}

export const policyHtml = (title: string, marker: string) => `<h1>${title}</h1><h2>Purpose</h2><p>${marker}</p>`;
