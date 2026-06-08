import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractPageContent,
  fetchHtml,
  fetchRemoteImage,
  validateHttpUrl
} from "../server/services/pageReader.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = fs.readFileSync(path.join(__dirname, "fixtures", "article.html"), "utf8");

test("validates http and https URLs only", () => {
  assert.doesNotThrow(() => validateHttpUrl("https://example.com"));
  assert.throws(() => validateHttpUrl("ftp://example.com"), /仅支持 http 或 https 网址/);
});

test("extracts readable content and converts it to markdown", () => {
  const page = extractPageContent(fixture, "https://example.com/articles/test.html");

  assert.match(page.title, /测试文章/);
  assert.match(page.markdown, /# 测试文章标题/);
  assert.match(page.markdown, /这是第一段正文。/);
  assert.match(page.markdown, /\[链接\]\(https:\/\/example.com\)/);
  assert.match(page.markdown, /!\[测试示意图\]\(https:\/\/example.com\/assets\/diagram.png\)/);
});

test("rejects oversized responses", async () => {
  const response = new Response("too large", {
    headers: { "content-type": "text/html" }
  });
  const fetchImpl = async () => response;

  await assert.rejects(
    () => fetchHtml("https://example.com", { fetchImpl, maxBytes: 4 }),
    /网页内容过大/
  );
});

test("fetchRemoteImage returns image bytes and content type", async () => {
  const imageBytes = new Uint8Array([137, 80, 78, 71]);
  const fetchImpl = async () =>
    new Response(imageBytes, {
      status: 200,
      headers: { "content-type": "image/png" }
    });

  const image = await fetchRemoteImage("https://example.com/image.png", { fetchImpl });
  assert.equal(image.contentType, "image/png");
  assert.deepEqual([...image.body], [...imageBytes]);
});

test("fetchRemoteImage rejects non-image content", async () => {
  const fetchImpl = async () =>
    new Response("<html>not an image</html>", {
      status: 200,
      headers: { "content-type": "text/html" }
    });

  await assert.rejects(
    () => fetchRemoteImage("https://example.com/image.png", { fetchImpl }),
    /不是图片/
  );
});
