import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEditPrompt,
  createAiEditor,
  describeEmptyResponse,
  extractOutputText,
  resolveProviderConfig
} from "../server/services/aiEditor.js";

test("buildEditPrompt includes prompt and current markdown", () => {
  const prompt = buildEditPrompt({
    originalMarkdown: "原始内容",
    currentMarkdown: "当前内容",
    prompt: "改成摘要"
  });

  assert.match(prompt, /改成摘要/);
  assert.match(prompt, /原始内容/);
  assert.match(prompt, /当前内容/);
});

test("buildEditPrompt avoids duplicating identical original and current markdown", () => {
  const prompt = buildEditPrompt({
    originalMarkdown: "# Same",
    currentMarkdown: "# Same",
    prompt: "总结"
  });

  assert.equal(prompt.match(/# Same/g).length, 1);
});

test("buildEditPrompt supports creation without source markdown", () => {
  const prompt = buildEditPrompt({
    originalMarkdown: "",
    currentMarkdown: "",
    prompt: "写一篇新品发布稿"
  });

  assert.match(prompt, /用户创作提示/);
  assert.match(prompt, /写一篇新品发布稿/);
  assert.match(prompt, /当前没有预置内容/);
});

test("extractOutputText supports common chat content shapes", () => {
  assert.equal(
    extractOutputText({ choices: [{ message: { content: [{ type: "text", text: "# Done" }] } }] }),
    "# Done"
  );
  assert.equal(extractOutputText({ choices: [{ text: "# From text" }] }), "# From text");
  assert.equal(extractOutputText({ output_text: "# From output_text" }), "# From output_text");
});


test("describeEmptyResponse exposes diagnostic fields without leaking prompts", () => {
  const detail = describeEmptyResponse({
    choices: [{ finish_reason: "stop", message: { reasoning_content: "hidden", content: "" } }]
  });

  assert.equal(detail.finishReason, "stop");
  assert.match(detail.messageKeys, /content/);
  assert.match(detail.messageKeys, /reasoning_content/);
});

test("createAiEditor calls the OpenAI Responses API and returns markdown only", async () => {
  let request;
  const editor = createAiEditor({
    provider: "openai",
    apiKey: "test-key",
    model: "test-model",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ output_text: "```markdown\n# 完成\n```" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
  });

  const result = await editor.editMarkdown({
    originalMarkdown: "# 原始",
    currentMarkdown: "# 当前",
    prompt: "润色"
  });

  assert.equal(result.markdown, "# 完成");
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");

  const body = JSON.parse(request.options.body);
  assert.equal(body.model, "test-model");
  assert.equal(body.input[0].role, "developer");
  assert.equal(body.input[1].role, "user");
});

test("createAiEditor calls the DeepSeek Chat Completions API and returns markdown only", async () => {
  let request;
  const editor = createAiEditor({
    provider: "deepseek",
    apiKey: "deepseek-key",
    model: "deepseek-v4-pro",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "```markdown\n# DeepSeek 完成\n```" } }]
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      );
    }
  });

  const result = await editor.editMarkdown({
    originalMarkdown: "# 原始",
    currentMarkdown: "# 当前",
    prompt: "润色"
  });

  assert.equal(result.markdown, "# DeepSeek 完成");
  assert.equal(request.url, "https://api.deepseek.com/chat/completions");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer deepseek-key");

  const body = JSON.parse(request.options.body);
  assert.equal(body.model, "deepseek-v4-pro");
  assert.equal(body.messages[0].role, "system");
  assert.equal(body.messages[1].role, "user");
  assert.equal(body.thinking.type, "disabled");
  assert.equal(body.stream, false);
});

test("createAiEditor uses per-request model and thinking settings", async () => {
  let requestBody;
  const editor = createAiEditor({
    provider: "deepseek",
    apiKey: "deepseek-key",
    model: "default-model",
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "# 完成" } }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      );
    }
  });

  await editor.editMarkdown({
    originalMarkdown: "# 原始",
    currentMarkdown: "# 当前",
    prompt: "改写",
    model: "deepseek-reasoner",
    thinking: true
  });

  assert.equal(requestBody.model, "deepseek-reasoner");
  assert.equal(requestBody.thinking.type, "enabled");
});

test("createAiEditor preserves image URLs returned by DeepSeek", async () => {
  const editor = createAiEditor({
    provider: "deepseek",
    apiKey: "deepseek-key",
    model: "deepseek-v4-flash",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "# 完成\n\n![假的图](https://fake.example.com/a.png)" } }]
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
  });

  const result = await editor.editMarkdown({
    originalMarkdown: "# 原始",
    currentMarkdown: "# 当前",
    prompt: "加入简介"
  });

  assert.equal(result.markdown, "# 完成\n\n![假的图](https://fake.example.com/a.png)");
  assert.equal(result.warning, null);
});



test("createAiEditor retries once when DeepSeek returns empty content", async () => {
  const requests = [];
  const editor = createAiEditor({
    provider: "deepseek",
    apiKey: "deepseek-key",
    model: "deepseek-v4-flash",
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      const responseBody =
        requests.length === 1
          ? { choices: [{ message: { content: "" }, finish_reason: "stop" }] }
          : { choices: [{ message: { content: "# 第二次成功" }, finish_reason: "stop" }] };

      return new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
  });

  const result = await editor.editMarkdown({
    originalMarkdown: "# 原始",
    currentMarkdown: "# 当前",
    prompt: "幅度"
  });

  assert.equal(result.markdown, "# 第二次成功");
  assert.equal(requests.length, 2);
  const retryBody = JSON.parse(requests[1].options.body);
  assert.match(retryBody.messages[1].content, /绝对不要空回复/);
});

test("createAiEditor falls back to current markdown after two empty DeepSeek responses", async () => {
  const editor = createAiEditor({
    provider: "deepseek",
    apiKey: "deepseek-key",
    model: "deepseek-v4-flash",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: "" }, finish_reason: "stop" }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
  });

  const result = await editor.editMarkdown({
    originalMarkdown: "# 原始",
    currentMarkdown: "# 当前",
    prompt: "幅度"
  });

  assert.equal(result.markdown, "# 当前");
  assert.match(result.warning, /返回空内容/);
});

test("resolveProviderConfig defaults to DeepSeek when DEEPSEEK_API_KEY exists", () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalDeepSeekKey = process.env.DEEPSEEK_API_KEY;
  delete process.env.AI_PROVIDER;
  process.env.DEEPSEEK_API_KEY = "deepseek-key";

  const config = resolveProviderConfig();
  assert.equal(config.provider, "deepseek");
  assert.equal(config.model, "deepseek-v4-flash");

  restoreEnv("AI_PROVIDER", originalProvider);
  restoreEnv("DEEPSEEK_API_KEY", originalDeepSeekKey);
});

test("createAiEditor throws when the selected provider API key is missing", async () => {
  const editor = createAiEditor({ provider: "deepseek", apiKey: "" });
  await assert.rejects(
    () =>
      editor.editMarkdown({
        originalMarkdown: "a",
        currentMarkdown: "b",
        prompt: "c"
      }),
    /缺少 DEEPSEEK_API_KEY/
  );
});

function restoreEnv(name, value) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
