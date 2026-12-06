import fs from "node:fs";
import path from "node:path";
import { policyDocx } from "./../policy/policyDocx";
import { policyPdf } from "../policy/policyFiles";

const DIR = path.resolve(__dirname, "../../test-data/evidence");

export interface EvidenceFile {
  /** File name with extension, as uploaded. */
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** 1x1 PNG and a minimal JPEG (valid images, a few dozen bytes). */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const JPG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  "base64",
);

const fromDisk = (file: string) => fs.readFileSync(path.join(DIR, file));

/**
 * One small file per accepted format (the upload takes PDF, DOC, DOCX, XLS, XLSX, CSV, JSON, TXT, PNG, JPG, JPEG,
 * up to 24 MB each). `tag` makes the names unique per run. The .doc, .xls and .xlsx files were made with Word and
 * Excel and live in test-data/evidence/.
 */
export function evidenceFiles(tag: string): EvidenceFile[] {
  return [
    { name: `${tag}-pdf.pdf`, mimeType: "application/pdf", buffer: policyPdf(`Evidence ${tag}`).buffer },
    { name: `${tag}-docx.docx`, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: policyDocx(`Evidence ${tag}`).buffer },
    { name: `${tag}-doc.doc`, mimeType: "application/msword", buffer: fromDisk("sample.doc") },
    { name: `${tag}-xlsx.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: fromDisk("sample.xlsx") },
    { name: `${tag}-xls.xls`, mimeType: "application/vnd.ms-excel", buffer: fromDisk("sample.xls") },
    { name: `${tag}-csv.csv`, mimeType: "text/csv", buffer: Buffer.from("control,result\naccess review,passed\n") },
    { name: `${tag}-json.json`, mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ control: "access review", result: "passed" })) },
    { name: `${tag}-txt.txt`, mimeType: "text/plain", buffer: Buffer.from("Access review evidence.\n") },
    { name: `${tag}-png.png`, mimeType: "image/png", buffer: PNG },
    { name: `${tag}-jpg.jpg`, mimeType: "image/jpeg", buffer: JPG },
    { name: `${tag}-jpeg.jpeg`, mimeType: "image/jpeg", buffer: JPG },
  ];
}
