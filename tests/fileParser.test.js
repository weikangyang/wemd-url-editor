import test from "node:test";
import assert from "node:assert/strict";
import { parseUploadedFile } from "../server/services/fileParser.js";

test("parseUploadedFile extracts text from a PDF", async () => {
  const pdf = createTextPdf("Hello PDF upload");
  const parsed = await parseUploadedFile({
    name: "sample.pdf",
    type: "application/pdf",
    data: pdf.toString("base64")
  });

  assert.equal(parsed.format, "pdf");
  assert.equal(parsed.type, "application/pdf");
  assert.match(parsed.content, /Hello PDF upload/);
  assert.match(parsed.content, /第 1 页/);
});

test("parseUploadedFile keeps plain text content", async () => {
  const parsed = await parseUploadedFile({
    name: "notes.md",
    type: "text/markdown",
    content: "# Notes"
  });

  assert.equal(parsed.format, "text");
  assert.equal(parsed.content, "# Notes");
});

function createTextPdf(text) {
  const escapedText = text.replace(/([\\()])/g, "\\$1");
  const stream = `BT /F1 18 Tf 72 720 Td (${escapedText}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];

  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  body += `startxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body);
}
