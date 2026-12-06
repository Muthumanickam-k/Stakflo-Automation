import * as zlib from "node:zlib";

/** An upload payload for `VendorPortalApi.uploadEvidence` / multipart fields. */
export interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const file = (name: string, mimeType: string, buffer: Buffer | string): UploadFile => ({
  name,
  mimeType,
  buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer),
});

/** Minimal ZIP with stored (uncompressed) entries — enough for Office "OOXML" content checks. */
function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name);
    const data = Buffer.from(content);
    const crc = zlib.crc32(data);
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
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`;

/** Valid-by-content files for every extension the backend accepts (see SafeUploadedFile). */
export const valid = {
  pdf: (name = "valid.pdf") => file(name, "application/pdf", "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"),
  txt: (name = "valid.txt", text = "E2E plain text evidence.") => file(name, "text/plain", text),
  csv: (name = "valid.csv") => file(name, "text/csv", "control,owner\nAccess review,IT Security\n"),
  json: (name = "valid.json") => file(name, "application/json", JSON.stringify({ control: "Access review", frequency: "quarterly" })),
  doc: (name = "valid.doc") => file(name, "application/msword", Buffer.concat([Buffer.from("D0CF11E0A1B11AE1", "hex"), Buffer.alloc(64)])),
  xls: (name = "valid.xls") => file(name, "application/vnd.ms-excel", Buffer.concat([Buffer.from("D0CF11E0A1B11AE1", "hex"), Buffer.alloc(64)])),
  docx: (name = "valid.docx") =>
    file(name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", zip({ "[Content_Types].xml": CONTENT_TYPES, "word/document.xml": "<w:document/>" })),
  xlsx: (name = "valid.xlsx") =>
    file(name, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", zip({ "[Content_Types].xml": CONTENT_TYPES, "xl/workbook.xml": "<workbook/>" })),
  png: (name = "valid.png") => file(name, "image/png", Buffer.concat([Buffer.from("89504E470D0A1A0A", "hex"), Buffer.alloc(32)])),
  jpg: (name = "valid.jpg") => file(name, "image/jpeg", Buffer.concat([Buffer.from("FFD8FFE0", "hex"), Buffer.alloc(32)])),
  gif: (name = "valid.gif") => file(name, "image/gif", Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(32)])),
  webp: (name = "valid.webp") => file(name, "image/webp", Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(16)])),
  svg: (name = "valid.svg") => file(name, "image/svg+xml", `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>`),
};

/** Extensions the backend accepts, each with a content-valid sample. */
export const ACCEPTED_TYPES = ["pdf", "doc", "docx", "xls", "xlsx", "csv", "json", "txt", "png", "jpg", "gif", "webp", "svg"] as const;
export type AcceptedType = (typeof ACCEPTED_TYPES)[number];

const EICAR = String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`;

/** Files the backend must refuse, with the message it should give. */
export const invalid: { case: string; file: UploadFile; message: RegExp }[] = [
  { case: ".exe executable", file: file("setup.exe", "application/x-msdownload", "MZ fake"), message: /file type is not allowed/i },
  { case: ".sh script", file: file("run.sh", "text/x-shellscript", "#!/bin/sh\necho hi\n"), message: /file type is not allowed/i },
  { case: ".bat script", file: file("run.bat", "application/x-bat", "@echo off\n"), message: /file type is not allowed/i },
  { case: ".js script", file: file("run.js", "text/javascript", "alert(1)"), message: /file type is not allowed/i },
  { case: ".html page", file: file("page.html", "text/html", "<html><script>alert(1)</script></html>"), message: /file type is not allowed/i },
  { case: ".php script", file: file("shell.php", "application/x-httpd-php", "<?php echo 1;"), message: /file type is not allowed/i },
  { case: "double extension evidence.pdf.exe", file: file("evidence.pdf.exe", "application/pdf", valid.pdf().buffer), message: /file type is not allowed/i },
  { case: "no extension", file: file("evidence", "application/octet-stream", "plain text"), message: /file type is not allowed/i },
  { case: ".pdf that is really text", file: file("fake.pdf", "application/pdf", "this is not a pdf"), message: /content does not match/i },
  { case: ".pdf that is really a PNG", file: file("png-as.pdf", "application/pdf", valid.png().buffer), message: /content does not match/i },
  { case: ".docx that is not a zip", file: file("fake.docx", "application/octet-stream", "plain"), message: /content does not match/i },
  { case: ".docx zip without Word parts", file: file("zip-not-word.docx", "application/octet-stream", zip({ "readme.txt": "x" })), message: /content does not match/i },
  { case: ".xlsx zip without Excel parts", file: file("zip-not-excel.xlsx", "application/octet-stream", zip({ "[Content_Types].xml": CONTENT_TYPES, "word/document.xml": "<w/>" })), message: /content does not match/i },
  { case: ".png with wrong magic bytes", file: file("fake.png", "image/png", "not a png"), message: /content does not match/i },
  { case: ".json that is not JSON", file: file("broken.json", "application/json", "{ not json"), message: /content does not match/i },
  { case: ".txt with binary (NUL) content", file: file("binary.txt", "text/plain", Buffer.from([0x68, 0x00, 0x69])), message: /content does not match/i },
  { case: "empty .pdf", file: file("empty.pdf", "application/pdf", Buffer.alloc(0)), message: /content does not match|file/i },
  { case: "antivirus test signature (EICAR)", file: file("eicar.txt", "text/plain", EICAR), message: /antivirus test signature/i },
];

/** A plain-text file of exactly `bytes` bytes (cheap to build, passes the text-content check). */
export function sizedTextFile(name: string, bytes: number): UploadFile {
  return file(name, "text/plain", Buffer.alloc(bytes, "a"));
}

/** A PDF-looking file of exactly `bytes` bytes. */
export function sizedPdf(name: string, bytes: number): UploadFile {
  const header = Buffer.from("%PDF-1.4\n");
  return file(name, "application/pdf", Buffer.concat([header, Buffer.alloc(Math.max(0, bytes - header.length), "a")]));
}

export const MB = 1024 * 1024;
export const UPLOAD_LIMIT_BYTES = 24 * MB;
