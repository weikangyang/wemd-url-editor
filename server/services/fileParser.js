import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export const MAX_TEXT_FILE_BYTES = 2_000_000;
export const MAX_PDF_FILE_BYTES = 15_000_000;
export const MAX_TOTAL_FILE_BYTES = 30_000_000;

export async function parseUploadedFile(file) {
  const name = path.basename(String(file?.name || "未命名文件")).slice(0, 180);
  const type = String(file?.type || "application/octet-stream").slice(0, 120);
  const isPdf = type === "application/pdf" || /\.pdf$/i.test(name);

  if (isPdf) {
    const data = decodeBase64(file?.data, name);
    if (data.byteLength > MAX_PDF_FILE_BYTES) {
      throw fileError(413, `PDF“${name}”超过 15 MB 限制。`);
    }

    const content = await extractPdfText(data, name);
    return { name, type: "application/pdf", size: data.byteLength, content, format: "pdf" };
  }

  const content = String(file?.content || "");
  const size = Buffer.byteLength(content);
  if (size > MAX_TEXT_FILE_BYTES) {
    throw fileError(413, `文本文件“${name}”超过 2 MB 限制。`);
  }
  if (!content.trim()) {
    throw fileError(400, `文件“${name}”没有可读取的文本内容。`);
  }

  return { name, type, size, content, format: "text" };
}

async function extractPdfText(data, name) {
  let document;
  let loadingTask;
  try {
    loadingTask = getDocument({
      data,
      disableWorker: true,
      useSystemFonts: true
    });
    document = await loadingTask.promise;

    const pages = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const text = textContent.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .trim();

      if (text) pages.push(`## 第 ${pageNumber} 页\n\n${text}`);
      page.cleanup();
    }

    const content = pages.join("\n\n");
    if (!content.trim()) {
      throw fileError(
        422,
        `PDF“${name}”没有可提取的文字，可能是扫描件。请先进行 OCR 后再上传。`
      );
    }
    return content;
  } catch (error) {
    if (error.status) throw error;
    throw fileError(422, `无法解析 PDF“${name}”：${error.message || "文件可能已损坏或加密。"}`);
  } finally {
    await loadingTask?.destroy();
  }
}

function decodeBase64(value, name) {
  const encoded = String(value || "").replace(/^data:application\/pdf;base64,/i, "");
  if (!encoded) throw fileError(400, `PDF“${name}”没有文件数据。`);
  return new Uint8Array(Buffer.from(encoded, "base64"));
}

function fileError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}
