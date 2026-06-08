import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../server/app.js";

test("API creates a session from a URL", async () => {
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "页面", markdown: "# 页面\n\n正文" }),
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const response = await postJson(`${baseUrl}/api/sessions`, { url: "https://example.com" });
    assert.equal(response.status, 200);
    assert.ok(response.body.sessionId);
    assert.match(response.body.sourceMarkdown, /正文/);
    assert.equal(response.body.sources.length, 1);
  } finally {
    await close();
  }
});

test("API combines multiple URLs into one editing session", async () => {
  const seenUrls = [];
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async (url) => {
        seenUrls.push(url);
        return { title: `Page ${seenUrls.length}`, markdown: `Content ${seenUrls.length}` };
      },
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const response = await postJson(`${baseUrl}/api/sessions`, {
      urls: ["https://one.example.com", "https://two.example.com"]
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.sources.length, 2);
    assert.match(response.body.sourceMarkdown, /来源 1/);
    assert.match(response.body.sourceMarkdown, /来源 2/);
    assert.deepEqual(seenUrls, ["https://one.example.com", "https://two.example.com"]);
  } finally {
    await close();
  }
});

test("API creates a session from local text files", async () => {
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "Page", markdown: "Content" }),
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const response = await postJson(`${baseUrl}/api/sessions`, {
      files: [
        {
          name: "notes.md",
          type: "text/markdown",
          size: 18,
          content: "# Local notes\n\nFile body"
        }
      ]
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.title, "notes.md");
    assert.equal(response.body.sourceMarkdown, "# Local notes\n\nFile body");
    assert.equal(response.body.sources[0].kind, "file");
    assert.equal(response.body.sources[0].name, "notes.md");
  } finally {
    await close();
  }
});

test("API combines webpages and local files as sources", async () => {
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "Web page", markdown: "Web content" }),
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const response = await postJson(`${baseUrl}/api/sessions`, {
      urls: ["https://example.com"],
      files: [{ name: "brief.txt", type: "text/plain", content: "Local brief" }]
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.sources.length, 2);
    assert.match(response.body.sourceMarkdown, /原网址/);
    assert.match(response.body.sourceMarkdown, /本地文件/);
    assert.match(response.body.sourceMarkdown, /Local brief/);
  } finally {
    await close();
  }
});

test("API allows prompt-only sessions and edits without current markdown", async () => {
  let receivedInput;
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "Page", markdown: "Content" }),
      aiEditor: {
        editMarkdown: async (input) => {
          receivedInput = input;
          return "# Generated from prompt";
        }
      }
    })
  );

  try {
    const session = await postJson(`${baseUrl}/api/sessions`, {});
    assert.equal(session.status, 200);
    assert.equal(session.body.title, "纯提示内容任务");
    assert.equal(session.body.sourceMarkdown, "");
    assert.deepEqual(session.body.sources, []);

    const edit = await postJson(`${baseUrl}/api/sessions/${session.body.sessionId}/edits`, {
      prompt: "Write an article",
      currentMarkdown: "",
      model: "deepseek-v4-flash",
      thinking: false
    });

    assert.equal(edit.status, 200);
    assert.equal(edit.body.markdown, "# Generated from prompt");
    assert.equal(receivedInput.currentMarkdown, "");
    assert.equal(receivedInput.prompt, "Write an article");
  } finally {
    await close();
  }
});

test("API rejects more than eight URLs", async () => {
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "Page", markdown: "Content" }),
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const urls = Array.from({ length: 9 }, (_, index) => `https://${index}.example.com`);
    const response = await postJson(`${baseUrl}/api/sessions`, { urls });
    assert.equal(response.status, 400);
    assert.match(response.body.error.message, /最多读取 8 个网址/);
  } finally {
    await close();
  }
});

test("API exposes public AI defaults without an API key", async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModel = process.env.DEEPSEEK_MODEL;
  process.env.AI_PROVIDER = "deepseek";
  process.env.DEEPSEEK_API_KEY = "secret-key";
  process.env.DEEPSEEK_MODEL = "custom-model";

  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "Page", markdown: "Content" }),
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const response = await fetch(`${baseUrl}/api/config`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.model, "custom-model");
    assert.equal(body.provider, "deepseek");
    assert.equal(JSON.stringify(body).includes("secret-key"), false);
  } finally {
    await close();
    restoreEnv("AI_PROVIDER", originalProvider);
    restoreEnv("DEEPSEEK_API_KEY", originalKey);
    restoreEnv("DEEPSEEK_MODEL", originalModel);
  }
});

test("API passes model and thinking settings to the AI editor", async () => {
  let receivedInput;
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "页面", markdown: "# 页面\n\n正文" }),
      aiEditor: {
        editMarkdown: async (input) => {
          receivedInput = input;
          return `${input.currentMarkdown}\n\n${input.prompt}`;
        }
      }
    })
  );

  try {
    const session = await postJson(`${baseUrl}/api/sessions`, { url: "https://example.com" });
    const edit = await postJson(`${baseUrl}/api/sessions/${session.body.sessionId}/edits`, {
      prompt: "添加摘要",
      currentMarkdown: "# 页面",
      model: "deepseek-reasoner",
      thinking: true
    });

    assert.equal(edit.status, 200);
    assert.equal(edit.body.status, "completed");
    assert.match(edit.body.markdown, /添加摘要/);
    assert.equal(receivedInput.model, "deepseek-reasoner");
    assert.equal(receivedInput.thinking, true);
    assert.equal(edit.body.appliedSettings.model, "deepseek-reasoner");
    assert.equal(edit.body.appliedSettings.thinking, true);
  } finally {
    await close();
  }
});



test("API edits and confirms a version", async () => {
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "页面", markdown: "# 页面\n\n正文" }),
      aiEditor: {
        editMarkdown: async ({ currentMarkdown, prompt }) => `${currentMarkdown}\n\n${prompt}`
      }
    })
  );

  try {
    const session = await postJson(`${baseUrl}/api/sessions`, { url: "https://example.com" });
    const edit = await postJson(`${baseUrl}/api/sessions/${session.body.sessionId}/edits`, {
      prompt: "添加摘要",
      currentMarkdown: "# 页面"
    });
    const confirm = await postJson(`${baseUrl}/api/sessions/${session.body.sessionId}/confirm`, {
      versionId: edit.body.versionId
    });

    assert.equal(confirm.status, 200);
    assert.equal(confirm.body.status, "confirmed");
  } finally {
    await close();
  }
});

test("API confirms content copied back from WeMD", async () => {
  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "页面", markdown: "# 页面" }),
      aiEditor: { editMarkdown: async () => "# edited" }
    })
  );

  try {
    const session = await postJson(`${baseUrl}/api/sessions`, { url: "https://example.com" });
    const confirm = await postJson(`${baseUrl}/api/sessions/${session.body.sessionId}/confirm`, {
      currentMarkdown: "# 在 WeMD 中修改后的内容"
    });

    assert.equal(confirm.status, 200);
    assert.equal(confirm.body.status, "confirmed");
    assert.ok(confirm.body.versionId);
  } finally {
    await close();
  }
});

test("API rejects an edit without an API key when using the default AI editor", async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalOpenAiKey = process.env.OPENAI_API_KEY;
  const originalDeepSeekKey = process.env.DEEPSEEK_API_KEY;
  process.env.AI_PROVIDER = "openai";
  delete process.env.OPENAI_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;

  const { baseUrl, close } = await startTestServer(
    createApp({
      pageReader: async () => ({ title: "页面", markdown: "# 页面" })
    })
  );

  try {
    const session = await postJson(`${baseUrl}/api/sessions`, { url: "https://example.com" });
    const edit = await postJson(`${baseUrl}/api/sessions/${session.body.sessionId}/edits`, {
      prompt: "改写",
      currentMarkdown: "# 页面"
    });

    assert.equal(edit.status, 500);
    assert.match(edit.body.error.message, /OPENAI_API_KEY/);
  } finally {
    await close();
    restoreEnv("AI_PROVIDER", originalProvider);
    restoreEnv("OPENAI_API_KEY", originalOpenAiKey);
    restoreEnv("DEEPSEEK_API_KEY", originalDeepSeekKey);
  }
});

function startTestServer(handler) {
  const server = createServer(handler);

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  return {
    status: response.status,
    body: await response.json()
  };
}

function restoreEnv(name, value) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
