const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_MAX_BYTES = 1_500_000;
const DEFAULT_MAX_IMAGE_BYTES = 5_000_000;

export async function fetchAndExtractPage(url, options = {}) {
  validateHttpUrl(url);
  const html = await fetchHtml(url, options);
  return extractPageContent(html, url);
}

export function validateHttpUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    const error = new Error("请输入有效的网址。");
    error.status = 400;
    throw error;
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    const error = new Error("仅支持 http 或 https 网址。");
    error.status = 400;
    throw error;
  }

  return parsed;
}

export async function fetchHtml(url, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes || DEFAULT_MAX_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "WeMD-URL-Editor/1.0",
        Accept: "text/html,text/plain;q=0.8,*/*;q=0.3"
      }
    });

    if (!response.ok) {
      const error = new Error(`网址读取失败：HTTP ${response.status}`);
      error.status = 502;
      throw error;
    }

    const contentType = response.headers?.get?.("content-type") || "";
    if (contentType && !/text\/html|text\/plain|application\/xhtml\+xml/i.test(contentType)) {
      const error = new Error("该网址返回的不是可编辑的网页文本。");
      error.status = 415;
      throw error;
    }

    return await readLimitedText(response, maxBytes);
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("网址读取超时。");
      timeoutError.status = 504;
      throw timeoutError;
    }
    if (error.message === "fetch failed" || error.name === "TypeError") {
      const code = error.cause?.code ? `（${error.cause.code}）` : "";
      const networkError = new Error(`网址读取失败：无法连接到该网址${code}。请确认该网址在当前网络可访问，或换一个可公开访问的网页。`);
      networkError.status = 502;
      throw networkError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRemoteImage(url, options = {}) {
  const parsedUrl = validateHttpUrl(url);
  validateRemoteImageHost(parsedUrl);

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes || DEFAULT_MAX_IMAGE_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(parsedUrl.href, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 WeMD-URL-Editor/1.0",
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml,image/*;q=0.8",
        Referer: `${parsedUrl.protocol}//${parsedUrl.host}/`
      }
    });

    if (!response.ok) {
      const error = new Error(`图片读取失败：HTTP ${response.status}`);
      error.status = 502;
      throw error;
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().startsWith("image/")) {
      const error = new Error("远程地址返回的不是图片。");
      error.status = 415;
      throw error;
    }

    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > maxBytes) {
      const error = new Error("图片过大，已超过读取限制。");
      error.status = 413;
      throw error;
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      const error = new Error("图片过大，已超过读取限制。");
      error.status = 413;
      throw error;
    }

    return {
      body: bytes,
      contentType
    };
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("图片读取超时。");
      timeoutError.status = 504;
      throw timeoutError;
    }
    if (error.message === "fetch failed" || error.name === "TypeError") {
      const networkError = new Error("图片读取失败：远程图片地址无法访问。");
      networkError.status = 502;
      throw networkError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function extractPageContent(html, pageUrl = "https://example.com") {
  const title = decodeHtml((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "未命名网页").trim());
  const source = pickReadableHtml(html);
  const markdown = htmlToMarkdown(source, pageUrl);

  return {
    title: cleanText(title),
    markdown: markdown || cleanText(stripTags(source)) || "该网页没有可读取的正文。"
  };
}

function validateRemoteImageHost(parsedUrl) {
  const hostname = parsedUrl.hostname.toLowerCase();
  const blocked =
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname.startsWith("127.") ||
    hostname.startsWith("10.") ||
    hostname.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
    hostname === "0.0.0.0";

  if (blocked) {
    const error = new Error("不允许代理本机或内网图片。");
    error.status = 403;
    throw error;
  }
}

async function readLimitedText(response, maxBytes) {
  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text) > maxBytes) {
      const error = new Error("网页内容过大，已超过读取限制。");
      error.status = 413;
      throw error;
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    received += value.byteLength;
    if (received > maxBytes) {
      const error = new Error("网页内容过大，已超过读取限制。");
      error.status = 413;
      throw error;
    }

    text += decoder.decode(value, { stream: true });
  }

  text += decoder.decode();
  return text;
}

function pickReadableHtml(html) {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
    .replace(/<(nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, "");

  return matchTag(cleaned, "article") || matchTag(cleaned, "main") || matchTag(cleaned, "body") || cleaned;
}

function matchTag(html, tag) {
  return html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] || "";
}

function htmlToMarkdown(html, pageUrl) {
  let text = html;

  text = text.replace(/<img\b([^>]*)>/gi, (_match, attributes) => {
    const src =
      readAttribute(attributes, "src") ||
      readAttribute(attributes, "data-src") ||
      readFirstSrcsetUrl(readAttribute(attributes, "srcset"));
    if (!src) return "";

    const absoluteUrl = resolveAssetUrl(src, pageUrl);
    if (!absoluteUrl) return "";

    const alt = cleanText(readAttribute(attributes, "alt") || "图片").replace(/[\[\]]/g, "");
    const title = cleanText(readAttribute(attributes, "title") || "").replace(/"/g, "'");
    return `\n\n![${alt}](${absoluteUrl}${title ? ` "${title}"` : ""})\n\n`;
  });
  text = text.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level, content) => {
    return `\n\n${"#".repeat(Number(level))} ${inlineMarkdown(content)}\n\n`;
  });
  text = text.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_match, content) => `\n\n${inlineMarkdown(content)}\n\n`);
  text = text.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_match, content) => `\n- ${inlineMarkdown(content)}`);
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/(ul|ol|section|div)>/gi, "\n");
  text = text.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag, content) => `**${inlineMarkdown(content)}**`);
  text = text.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag, content) => `*${inlineMarkdown(content)}*`);
  text = text.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, content) => {
    return `[${inlineMarkdown(content)}](${decodeHtml(href)})`;
  });

  return normalizeMarkdown(stripTags(text));
}

function inlineMarkdown(html) {
  return cleanText(stripTags(htmlToInlineLinks(html)));
}

function htmlToInlineLinks(html) {
  return html.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, content) => {
    return `[${cleanText(stripTags(content))}](${decodeHtml(href)})`;
  });
}

function readAttribute(attributes, name) {
  const quoted = attributes.match(new RegExp(`\\b${name}\\s*=\\s*([\"'])(.*?)\\1`, "i"));
  if (quoted) return decodeHtml(quoted[2]);

  const unquoted = attributes.match(new RegExp(`\\b${name}\\s*=\\s*([^\\s>]+)`, "i"));
  return unquoted ? decodeHtml(unquoted[1]) : "";
}

function readFirstSrcsetUrl(srcset) {
  return String(srcset || "").split(",")[0]?.trim().split(/\s+/)[0] || "";
}

function resolveAssetUrl(value, pageUrl) {
  try {
    const resolved = new URL(value, pageUrl);
    return ["http:", "https:"].includes(resolved.protocol) ? resolved.href : "";
  } catch {
    return "";
  }
}

function stripTags(value) {
  return decodeHtml(String(value).replace(/<[^>]+>/g, ""));
}

function decodeHtml(value) {
  return String(value)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function cleanText(value) {
  return String(value).replace(/\s+/g, " ").trim();
}

function normalizeMarkdown(markdown) {
  return markdown
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}
