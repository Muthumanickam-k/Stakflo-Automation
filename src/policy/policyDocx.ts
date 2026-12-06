/**
 * A small Word policy with real paragraphs and an approval table. The import reads the owner and the approvers
 * from the document itself (the dialog has no such fields), and a Word table survives conversion, which a
 * hand-built PDF does not reliably do.
 */
import type { PolicyFileOptions } from "./policyFiles";

const CRC_TABLE = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Zip with the "stored" method (no compression): enough for a .docx. */
function zip(files: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const para = (text: string, bold = false) =>
  `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
const row = (cells: string[]) =>
  `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="2500" w:type="dxa"/></w:tcPr>${para(c)}</w:tc>`).join("")}</w:tr>`;
// A table needs <w:tblGrid> (as Word writes it), or readers such as python-docx / Docling may drop it.
const table = (rows: string[][]) =>
  `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`)
    .join("")}</w:tblBorders><w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid>${rows[0]
    .map(() => `<w:gridCol w:w="2500"/>`)
    .join("")}</w:tblGrid>${rows.map(row).join("")}</w:tbl>`;

export function policyDocx(title: string, { owner, approver, approval = "table" }: PolicyFileOptions = {}) {
  const body = [
    para(title, true),
    para("Version 1.0"),
    ...(owner ? [para("Document Control", true), table([["Policy Owner", owner]])] : []),
    para("1. Purpose", true),
    para(`Rules for the ${title} system and the company data it holds.`),
    para("2. Scope", true),
    para(`Every employee and contractor using ${title}.`),
    para("3. Policy statements", true),
    para("Access is granted on a need-to-know basis, reviewed every quarter and removed when a person leaves. Staff must use multi-factor authentication and report any security incident within 24 hours."),
    para("4. Responsibilities", true),
    para("Managers approve access, the security team monitors compliance and all staff follow this policy."),
    para("5. Enforcement", true),
    para("Breaches of this policy may lead to disciplinary action."),
    para("Review and Approval", true),
    ...(approval === "text"
      ? approver
        ? [para(`Approved By: ${approver}`)]
        : []
      : [
          table([
            ["Name", "Role", "Date"],
            ...(approver ? [[approver, "Approver", "01 Dec 2026"]] : []),
          ]),
        ]),
  ].join("");

  const files = [
    {
      name: "[Content_Types].xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
    },
    {
      name: "word/document.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
      ),
    },
  ];
  return {
    name: "e2e-policy.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: zip(files),
  };
}
