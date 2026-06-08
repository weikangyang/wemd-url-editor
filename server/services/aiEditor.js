const PROVIDERS = {
  openai: {
    name: "OpenAI",
    apiKeyEnv: "OPENAI_API_KEY",
    defaultModel: "gpt-5.4-mini",
    defaultBaseUrl: "https://api.openai.com/v1"
  },
  deepseek: {
    name: "DeepSeek",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    defaultModel: "deepseek-v4-flash",
    defaultBaseUrl: "https://api.deepseek.com"
  }
};

const DEFAULT_TIMEOUT_MS = 30000;
const SYSTEM_PROMPT =
  "你是一个严谨的 Markdown 内容创作与编辑助手。请以用户的最新提示为最高优先级：有当前内容时基于它修改，没有当前内容时直接按提示创作。只输出最终的完整 Markdown 正文，不要解释、不要寒暄、不要包裹代码块。不要答非所问，也不要退回网页导航、登录信息或无关内容。";
const RETRY_SUFFIX =
  "\n\n重要：上一次模型返回了空内容。请必须返回完整 Markdown 正文。如果用户提示不够明确，请做最小合理修改；如果无法修改，请原样返回当前编辑器 Markdown。绝对不要空回复。";
const EMPTY_FALLBACK_WARNING =
  "DeepSeek 连续两次返回空内容，已保留当前内容。请换一个更明确的提示后重试。";

export function createAiEditor(options = {}) {
  const config = resolveProviderConfig(options);
  const fetchImpl = options.fetchImpl || fetch;

  return {
    async editMarkdown({ originalMarkdown, currentMarkdown, prompt, model, thinking }) {
      if (!config.apiKey) {
        const error = new Error(`缺少 ${config.apiKeyEnv}，请先在 .env 中配置。`);
        error.status = 500;
        throw error;
      }

      if (config.provider === "deepseek") {
        return editWithDeepSeek(fetchImpl, config, { originalMarkdown, currentMarkdown, prompt, model, thinking });
      }

      return editWithOpenAi(fetchImpl, config, { originalMarkdown, currentMarkdown, prompt, model, thinking });
    }
  };
}

export function buildEditPrompt({ originalMarkdown, currentMarkdown, prompt }) {
  const normalizedOriginal = String(originalMarkdown || "").trim();
  const normalizedCurrent = String(currentMarkdown || "").trim();
  const includeOriginal = normalizedOriginal && normalizedOriginal !== normalizedCurrent;
  const isCreation = !normalizedCurrent;

  return [
    isCreation ? "用户创作提示：" : "用户修改提示：",
    prompt,
    "",
    includeOriginal ? "原始来源 Markdown（可能来自网页或本地文件，仅作事实参考，不要优先覆盖当前草稿）：" : "",
    includeOriginal ? clipLongMarkdown(normalizedOriginal) : "",
    includeOriginal ? "" : "",
    isCreation ? "" : "当前 WeMD 编辑器 Markdown（请基于这份内容修改并完整返回）：",
    isCreation ? "" : clipLongMarkdown(normalizedCurrent),
    isCreation
      ? "当前没有预置内容。请直接按照用户提示创作，只输出最终 Markdown。"
      : "请基于当前 WeMD 编辑器 Markdown 完成修改，只输出最终 Markdown。"
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function extractOutputText(response) {
  if (typeof response?.output_text === "string") return response.output_text;

  const choice = response?.choices?.[0];
  const chatContent = choice?.message?.content;
  const chatText = normalizeContentParts(chatContent);
  if (chatText) return chatText;

  if (typeof choice?.text === "string") return choice.text;

  const outputParts = [];
  for (const item of response?.output || []) {
    outputParts.push(normalizeContentParts(item?.content));
  }
  return outputParts.filter(Boolean).join("\n");
}

export function describeEmptyResponse(response) {
  const choice = response?.choices?.[0];
  const messageKeys = choice?.message && typeof choice.message === "object"
    ? Object.keys(choice.message).join(", ")
    : "";
  const outputKeys = response && typeof response === "object" ? Object.keys(response).join(", ") : "";

  return {
    finishReason: choice?.finish_reason || "",
    messageKeys,
    outputKeys
  };
}

export function resolveProviderConfig(options = {}) {
  const provider = String(
    options.provider ||
      process.env.AI_PROVIDER ||
      (process.env.DEEPSEEK_API_KEY ? "deepseek" : "openai")
  ).toLowerCase();

  if (!PROVIDERS[provider]) {
    const error = new Error("AI_PROVIDER 只能设置为 openai 或 deepseek。");
    error.status = 500;
    throw error;
  }

  const metadata = PROVIDERS[provider];
  const prefix = provider.toUpperCase();
  const apiKey = options.apiKey ?? process.env[metadata.apiKeyEnv];
  const model = options.model ?? process.env[`${prefix}_MODEL`] ?? metadata.defaultModel;
  const baseUrl = stripTrailingSlash(
    options.baseUrl ?? process.env[`${prefix}_BASE_URL`] ?? metadata.defaultBaseUrl
  );
  const timeoutMs = Number(
    options.timeoutMs ??
      process.env[`${prefix}_TIMEOUT_MS`] ??
      process.env.AI_TIMEOUT_MS ??
      DEFAULT_TIMEOUT_MS
  );

  return {
    ...metadata,
    provider,
    apiKey,
    model,
    baseUrl,
    timeoutMs
  };
}

async function editWithOpenAi(fetchImpl, config, input) {
  const response = await requestJson(fetchImpl, config, `${config.baseUrl}/responses`, {
    model: input.model || config.model,
    reasoning: { effort: "low" },
    input: [
      { role: "developer", content: SYSTEM_PROMPT },
      { role: "user", content: buildEditPrompt(input) }
    ]
  });

  const markdown = finalizeMarkdown(response);
  if (markdown) return completeMarkdownResult(markdown, input);

  const retryResponse = await requestJson(fetchImpl, config, `${config.baseUrl}/responses`, {
    model: input.model || config.model,
    reasoning: { effort: "low" },
    input: [
      { role: "developer", content: SYSTEM_PROMPT },
      { role: "user", content: buildEditPrompt(input) + RETRY_SUFFIX }
    ]
  });
  return requireMarkdownOrFallback(retryResponse, config.name, input);
}

async function editWithDeepSeek(fetchImpl, config, input) {
  const thinkingType = typeof input.thinking === "boolean"
    ? (input.thinking ? "enabled" : "disabled")
    : (process.env.DEEPSEEK_THINKING || "disabled");
  const body = {
    model: input.model || config.model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildEditPrompt(input) }
    ],
    thinking: { type: thinkingType },
    stream: false
  };

  if (thinkingType === "enabled") {
    body.reasoning_effort = process.env.DEEPSEEK_REASONING_EFFORT || "high";
  }

  const response = await requestJson(fetchImpl, config, `${config.baseUrl}/chat/completions`, body);
  const markdown = finalizeMarkdown(response);
  if (markdown) return completeMarkdownResult(markdown, input);

  const retryBody = {
    ...body,
    messages: [
      body.messages[0],
      {
        role: "user",
        content: buildEditPrompt(input) + RETRY_SUFFIX
      }
    ]
  };
  const retryResponse = await requestJson(fetchImpl, config, `${config.baseUrl}/chat/completions`, retryBody);
  return requireMarkdownOrFallback(retryResponse, config.name, input);
}

async function requestJson(fetchImpl, config, url, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify(body)
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.error?.message || `${config.name} 请求失败：HTTP ${response.status}`;
      const error = new Error(message);
      error.status = 502;
      throw error;
    }

    return data;
  } catch (error) {
    if (error.status) throw error;
    throw normalizeNetworkError(error, config);
  } finally {
    clearTimeout(timer);
  }
}

function completeMarkdownResult(markdown, input) {
  return {
    markdown: String(markdown || "").trim(),
    warning: null,
    warningCode: null
  };
}

function finalizeMarkdown(response) {
  const markdown = extractOutputText(response).trim();
  return markdown ? stripMarkdownFence(markdown) : "";
}

function requireMarkdownOrFallback(response, providerName, input) {
  const markdown = finalizeMarkdown(response);
  if (markdown) return completeMarkdownResult(markdown, input);

  const detail = describeEmptyResponse(response);
  console.warn(
    `${providerName} returned empty content twice.`,
    JSON.stringify(detail)
  );

  return {
    markdown: String(input.currentMarkdown || ""),
    warning: EMPTY_FALLBACK_WARNING,
    warningCode: "empty_response"
  };
}

function normalizeContentParts(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  const parts = [];
  for (const part of content) {
    if (typeof part === "string") {
      parts.push(part);
    } else if (typeof part?.text === "string") {
      parts.push(part.text);
    } else if (typeof part?.content === "string") {
      parts.push(part.content);
    } else if (typeof part?.value === "string") {
      parts.push(part.value);
    }
  }
  return parts.join("\n");
}

function clipLongMarkdown(markdown) {
  const value = String(markdown || "");
  const maxCharacters = Number(process.env.AI_MARKDOWN_MAX_CHARS || 24000);
  if (value.length <= maxCharacters) return value;

  const headLength = Math.floor(maxCharacters * 0.65);
  const tailLength = maxCharacters - headLength;
  return [
    value.slice(0, headLength),
    "",
    `...[中间内容过长，已省略 ${value.length - maxCharacters} 个字符]...`,
    "",
    value.slice(-tailLength)
  ].join("\n");
}

function normalizeNetworkError(error, config) {
  const normalized = new Error("");
  normalized.status = 502;

  if (error.name === "AbortError") {
    normalized.message = `${config.name} 请求超时。请检查网络，或在 .env 中调大 ${config.provider.toUpperCase()}_TIMEOUT_MS。`;
    return normalized;
  }

  const code = error.cause?.code ? `（${error.cause.code}）` : "";
  normalized.message = `${config.name} 请求失败：无法连接到 ${config.baseUrl}${code}。请检查网络、代理或 API Base URL 配置。`;
  return normalized;
}

function stripMarkdownFence(markdown) {
  const trimmed = markdown.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function stripTrailingSlash(value) {
  return String(value).replace(/\/+$/, "");
}
