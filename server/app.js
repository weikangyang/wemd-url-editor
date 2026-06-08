import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createAiEditor } from "./services/aiEditor.js";
import { MAX_TOTAL_FILE_BYTES, parseUploadedFile } from "./services/fileParser.js";
import { fetchAndExtractPage, fetchRemoteImage, validateHttpUrl } from "./services/pageReader.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const mimeTypes = {
  ".html": "text/html;charset=utf-8",
  ".css": "text/css;charset=utf-8",
  ".js": "text/javascript;charset=utf-8",
  ".json": "application/json;charset=utf-8"
};

export function createApp(dependencies = {}) {
  const sessions = dependencies.sessions || new Map();
  const pageReader = dependencies.pageReader || fetchAndExtractPage;
  const fileParser = dependencies.fileParser || parseUploadedFile;
  const aiEditor = dependencies.aiEditor || createAiEditor();

  return async function app(req, res) {
    try {
      const requestUrl = new URL(req.url || "/", "http://localhost");

      if (req.method === "GET" && requestUrl.pathname === "/api/config") {
        return sendJson(res, 200, {
          provider: process.env.AI_PROVIDER || (process.env.DEEPSEEK_API_KEY ? "deepseek" : "openai"),
          model: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
          thinking: (process.env.DEEPSEEK_THINKING || "disabled") === "enabled"
        });
      }

      if (req.method === "GET" && requestUrl.pathname === "/api/image") {
        const imageUrl = String(requestUrl.searchParams.get("url") || "").trim();
        if (!imageUrl) throw httpError(400, "缺少图片网址。");

        const image = await fetchRemoteImage(imageUrl);
        res.writeHead(200, {
          "Content-Type": image.contentType,
          "Content-Length": image.body.byteLength,
          "Cache-Control": "public, max-age=3600"
        });
        res.end(image.body);
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/api/sessions") {
        const body = await readJson(req);
        const urls = normalizeUrls(body);
        const files = await normalizeFiles(body, fileParser);
        for (const url of urls) validateHttpUrl(url);

        const pages = await Promise.all(urls.map((url) => pageReader(url)));
        const source = combineSources(urls, pages, files);
        const sessionId = randomUUID();
        const versionId = randomUUID();

        sessions.set(sessionId, {
          id: sessionId,
          urls,
          files: files.map(({ name, type, size }) => ({ name, type, size })),
          title: source.title,
          sourceMarkdown: source.markdown,
          currentMarkdown: source.markdown,
          versions: [{ id: versionId, markdown: source.markdown, source: "source" }],
          confirmedVersionId: null,
          createdAt: new Date().toISOString()
        });

        return sendJson(res, 200, {
          sessionId,
          title: source.title,
          sourceMarkdown: source.markdown,
          sources: source.sources
        });
      }

      const editMatch = requestUrl.pathname.match(/^\/api\/sessions\/([^/]+)\/edits$/);
      if (req.method === "POST" && editMatch) {
        const session = sessions.get(editMatch[1]);
        if (!session) throw httpError(404, "没有找到该编辑会话。");

        const body = await readJson(req);
        const prompt = String(body?.prompt || "").trim();
        const currentMarkdown = String(body?.currentMarkdown || "").trim();
        const model = String(body?.model || "").trim();
        const thinking = Boolean(body?.thinking);

        if (!prompt) throw httpError(400, "请输入处理提示。");
        if (model && !/^[a-zA-Z0-9._:/-]{1,120}$/.test(model)) {
          throw httpError(400, "模型名称格式不正确。");
        }

        const editResult = await aiEditor.editMarkdown({
          originalMarkdown: session.sourceMarkdown,
          currentMarkdown,
          prompt,
          model,
          thinking
        });
        const markdown = typeof editResult === "string" ? editResult : editResult.markdown;
        const warning = typeof editResult === "string" ? null : editResult.warning || null;
        const warningCode = typeof editResult === "string" ? null : editResult.warningCode || null;

        const versionId = randomUUID();
        session.currentMarkdown = markdown;
        session.versions.push({
          id: versionId,
          markdown,
          prompt,
          model,
          thinking,
          source: "ai",
          createdAt: new Date().toISOString()
        });

        return sendJson(res, 200, {
          versionId,
          markdown,
          status: "completed",
          warning,
          warningCode,
          appliedSettings: {
            model: model || process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
            thinking
          }
        });
      }

      const confirmMatch = requestUrl.pathname.match(/^\/api\/sessions\/([^/]+)\/confirm$/);
      if (req.method === "POST" && confirmMatch) {
        const session = sessions.get(confirmMatch[1]);
        if (!session) throw httpError(404, "没有找到该编辑会话。");

        const body = await readJson(req);
        let versionId = String(body?.versionId || "");
        let version = session.versions.find((item) => item.id === versionId);

        if (!version) {
          const currentMarkdown = String(body?.currentMarkdown || "").trim();
          if (!currentMarkdown) throw httpError(400, "当前内容不能为空。");

          versionId = randomUUID();
          version = {
            id: versionId,
            markdown: currentMarkdown,
            source: "wemd",
            createdAt: new Date().toISOString()
          };
          session.currentMarkdown = currentMarkdown;
          session.versions.push(version);
        }

        session.confirmedVersionId = versionId;
        return sendJson(res, 200, { status: "confirmed", versionId });
      }

      if (req.method === "GET") {
        return serveStatic(requestUrl.pathname, res);
      }

      throw httpError(405, "不支持该请求方法。");
    } catch (error) {
      sendError(res, error);
    }
  };
}

export function loadEnvFile(filePath = path.join(rootDir, ".env")) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const index = trimmed.indexOf("=");
    if (index === -1) continue;

    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizeUrls(body) {
  const candidates = Array.isArray(body?.urls)
    ? body.urls
    : String(body?.url || "").split(/\r?\n/);
  const urls = [...new Set(candidates.map((value) => String(value || "").trim()).filter(Boolean))];

  if (urls.length > 8) throw httpError(400, "一次最多读取 8 个网址。");
  return urls;
}

async function normalizeFiles(body, fileParser) {
  const candidates = Array.isArray(body?.files) ? body.files : [];
  if (candidates.length > 8) throw httpError(400, "一次最多上传 8 个文件。");

  let totalBytes = 0;
  const files = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const parsed = await fileParser({
      ...candidates[index],
      name: candidates[index]?.name || `文件-${index + 1}`
    });
    totalBytes += parsed.size;
    if (totalBytes > MAX_TOTAL_FILE_BYTES) {
      throw httpError(413, "上传文件总大小超过 30 MB 限制。");
    }
    files.push(parsed);
  }
  return files;
}

function combineSources(urls, pages, files) {
  const webSources = pages.map((page, index) => ({
    kind: "url",
    title: page.title || urls[index],
    url: urls[index],
    markdown: page.markdown
  }));
  const fileSources = files.map((file) => ({
    kind: "file",
    title: file.name,
    name: file.name,
    type: file.type,
    size: file.size,
    markdown: file.content
  }));
  const sources = [...webSources, ...fileSources];

  if (!sources.length) {
    return { title: "纯提示内容任务", markdown: "", sources: [] };
  }
  if (sources.length === 1 && sources[0].kind === "url") {
    return {
      title: sources[0].title,
      markdown: sources[0].markdown,
      sources: sources.map(toPublicSource)
    };
  }
  if (sources.length === 1 && sources[0].kind === "file") {
    return {
      title: sources[0].name,
      markdown: sources[0].markdown,
      sources: sources.map(toPublicSource)
    };
  }

  return {
    title: `${sources[0].title} 等 ${sources.length} 个来源`,
    markdown: sources
      .map((source, index) => [
        `# 来源 ${index + 1}: ${source.title}`,
        "",
        source.kind === "url"
          ? `> 原网址: ${source.url}`
          : `> 本地文件: ${source.name}`,
        "",
        source.markdown
      ].join("\n"))
      .join("\n\n---\n\n"),
    sources: sources.map(toPublicSource)
  };
}

function toPublicSource(source) {
  if (source.kind === "url") {
    return { kind: "url", title: source.title, url: source.url };
  }
  return {
    kind: "file",
    title: source.title,
    name: source.name,
    type: source.type,
    size: source.size
  };
}

async function readJson(req) {
  const raw = await readBody(req, 45_000_000);
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, "请求 JSON 格式不正确。");
  }
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = "";

    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > maxBytes) {
        reject(httpError(413, "请求内容过大。"));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json;charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error.status || 500;
  sendJson(res, status, {
    error: {
      message: error.message || "服务器处理失败。",
      status
    }
  });
}

function serveStatic(urlPath, res) {
  const normalizedPath = urlPath === "/" ? "/index.html" : decodeURIComponent(urlPath);
  const candidate = path.normalize(path.join(rootDir, normalizedPath));

  if (!candidate.startsWith(rootDir)) throw httpError(403, "无权访问该路径。");

  const filePath = fs.existsSync(candidate) && fs.statSync(candidate).isFile()
    ? candidate
    : path.join(rootDir, "index.html");
  const ext = path.extname(filePath);
  const body = fs.readFileSync(filePath);
  const cacheControl = [".html", ".js", ".css"].includes(ext)
    ? "no-store"
    : "public, max-age=3600";

  res.writeHead(200, {
    "Content-Type": mimeTypes[ext] || "application/octet-stream",
    "Content-Length": body.length,
    "Cache-Control": cacheControl
  });
  res.end(body);
}
