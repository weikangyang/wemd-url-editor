const WEMD_URL = "https://edit.wemd.app/";

const state = {
  urlsText: "",
  files: [],
  sourcesDirty: false,
  prompt: "",
  sessionId: "",
  title: "",
  sources: [],
  markdown: "",
  versionId: "",
  confirmed: false,
  loading: "",
  notifyEnabled: false,
  toast: "",
  lastAction: "",
  promptHistory: [],
  historyExpanded: false,
  resultExpanded: false,
  model: "deepseek-v4-flash",
  thinking: false,
  appliedSettings: null,
  transferState: "",
  status: { tone: "idle", text: "等待新任务" }
};

const root = document.getElementById("root");

render();
loadConfig();
clearBrowserRestoredFields();

window.addEventListener("beforeunload", () => {
  for (const field of document.querySelectorAll("input, textarea")) {
    if (field.id !== "modelInput") field.value = "";
  }
});

function render() {
  root.innerHTML = `
    <main class="shell">
      <section class="workspace" aria-label="WeMD AI 内容工作台">
        <header class="toolbar">
          <div class="brand">
            <span class="brand-icon" aria-hidden="true">MD</span>
            <div>
              <h1>WeMD AI 内容工作台</h1>
              <p title="${escapeAttr(state.title || "网页、本地文件与纯提示内容处理")}">${escapeHtml(state.title || "网页、本地文件与纯提示内容处理")}</p>
            </div>
          </div>
          <div class="status status-${state.status.tone}" role="status">
            <span class="${state.loading ? "spinner" : "status-dot"}" aria-hidden="true"></span>
            <span>${escapeHtml(state.status.text)}</span>
          </div>
        </header>

        <section class="control-surface">
          <form class="source-section" id="fetchForm" autocomplete="off">
            <div class="section-heading">
              <div>
                <span class="step-index">01</span>
                <div>
                  <strong>内容来源</strong>
                  <p>支持网页、PDF 和常见文本文件，也可直接输入提示</p>
                </div>
              </div>
              <span class="source-count">${sourceCountText()}</span>
            </div>
            <div class="source-input-row">
              <textarea
                id="urlsInput"
                name="source_urls_${Date.now()}"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                placeholder="https://example.com/article-1&#10;https://example.com/article-2"
                rows="2"
              >${escapeHtml(state.urlsText)}</textarea>
              <button class="button primary" type="submit" ${!canFetch() ? "disabled" : ""}>
                <span class="button-code" aria-hidden="true">IN</span>
                <span>载入来源</span>
              </button>
            </div>
            <div class="file-upload-row">
              <label class="file-picker" for="fileInput">
                <span class="button-code" aria-hidden="true">UP</span>
                <span>上传 PDF / 文件</span>
                <input
                  id="fileInput"
                  type="file"
                  multiple
                  accept=".pdf,.md,.markdown,.txt,.html,.htm,.csv,.json,.xml,.yaml,.yml,.log,.js,.mjs,.cjs,.ts,.tsx,.jsx,.css,.scss,.less,.py,.java,.c,.h,.cpp,.hpp,.cs,.go,.rs,.php,.sql,.ini,.conf,.toml,application/pdf,text/*,application/json,application/xml"
                />
              </label>
              <div class="file-help">
                <strong>支持 PDF 与文本文件</strong>
                <span>最多 8 个 · 文本每个 2 MB · PDF 每个 15 MB · 总计 30 MB</span>
              </div>
            </div>
            ${renderSelectedFiles()}
            ${renderLoadedSources()}
          </form>

          <section class="settings-section" aria-label="AI 设置">
            <div class="section-heading compact-heading">
              <div>
                <span class="step-index">02</span>
                <div>
                  <strong>AI 设置</strong>
                  <p>设置只作用于当前编辑请求</p>
                </div>
              </div>
            </div>
            <div class="settings-grid">
              <label class="field">
                <span>模型类型</span>
                <select
                  id="modelInput"
                >
                  <option value="deepseek-v4-flash" ${state.model === "deepseek-v4-flash" ? "selected" : ""}>DeepSeek V4 Flash</option>
                  <option value="deepseek-v4-pro" ${state.model === "deepseek-v4-pro" ? "selected" : ""}>DeepSeek V4 Pro</option>
                  <option value="deepseek-chat" ${state.model === "deepseek-chat" ? "selected" : ""}>deepseek-chat（旧名称）</option>
                  <option value="deepseek-reasoner" ${state.model === "deepseek-reasoner" ? "selected" : ""}>deepseek-reasoner（旧名称）</option>
                </select>
              </label>
              <label class="toggle-row">
                <span>
                  <strong>启用思考</strong>
                  <small>发送 thinking.enabled</small>
                </span>
                <input id="thinkingInput" type="checkbox" ${state.thinking ? "checked" : ""} />
                <span class="toggle-track" aria-hidden="true"><span></span></span>
              </label>
              <button class="button ghost icon-only" type="button" id="notifyButton" title="开启系统通知">
                <span class="button-code" aria-hidden="true">!</span>
              </button>
            </div>
          </section>

          <form class="prompt-section" id="editForm" autocomplete="off">
            <div class="section-heading compact-heading">
              <div>
                <span class="step-index">03</span>
                <div>
                  <strong>处理提示</strong>
                  <p>有来源时处理来源，无来源时直接按提示创作</p>
                </div>
              </div>
            </div>
            <div class="prompt-input-row">
              <textarea
                id="promptInput"
                name="edit_prompt_${Date.now()}"
                autocomplete="off"
                placeholder="例如：根据来源整理技术文章；或不添加来源，直接生成一份产品发布稿"
                rows="3"
              >${escapeHtml(state.prompt)}</textarea>
              <div class="prompt-actions">
                <button class="button primary" type="submit" ${!canEdit() ? "disabled" : ""}>
                  <span class="button-code" aria-hidden="true">AI</span>
                  <span>开始处理</span>
                </button>
                <button class="button success" type="button" id="confirmButton" ${!canConfirm() ? "disabled" : ""}>
                  <span class="button-code" aria-hidden="true">OK</span>
                  <span>确认完成</span>
                </button>
              </div>
            </div>
          </form>
        </section>
        ${renderWemdArea()}
      </section>
      <div class="toast" id="toast" ${state.toast ? "" : "hidden"}>${escapeHtml(state.toast)}</div>
    </main>
  `;

  bindEvents();
}

function renderSelectedFiles() {
  if (!state.files.length) return "";

  return `
    <ul class="selected-files" aria-label="已选择的本地文件">
      ${state.files.map((file, index) => `
        <li>
          <span class="file-type" aria-hidden="true">${escapeHtml(fileExtension(file.name))}</span>
          <span title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</span>
          <small>${formatFileSize(file.size)}</small>
          <button type="button" class="remove-file" data-file-index="${index}" title="移除 ${escapeAttr(file.name)}" aria-label="移除 ${escapeAttr(file.name)}">×</button>
        </li>
      `).join("")}
    </ul>
  `;
}

function renderLoadedSources() {
  if (!state.sources.length) return "";

  return `
    <div class="loaded-sources" aria-label="已读取来源">
      <strong>已读取 ${state.sources.length} 个来源</strong>
      <div class="source-tags">
        ${state.sources.map((source, index) => `
          <span title="${escapeAttr(source.url || source.name || source.title)}">
            ${index + 1}. ${source.kind === "file" ? "文件 · " : ""}${escapeHtml(source.title || source.url || source.name)}
          </span>
        `).join("")}
      </div>
    </div>
  `;
}

function renderPromptHistory() {
  const hasHistory = state.promptHistory.length > 0;
  const body = hasHistory
    ? `<ol class="history-list">
        ${state.promptHistory.map((item) => `
          <li class="history-item">
            <div>
              <time>${escapeHtml(item.time)}</time>
              <p>${escapeHtml(item.prompt)}</p>
              <small>${escapeHtml(item.model)} \u00b7 ${item.thinking ? "\u601d\u8003\u5df2\u5f00\u542f" : "\u601d\u8003\u5df2\u5173\u95ed"}</small>
            </div>
            <button class="button ghost compact history-reuse" type="button" data-history-id="${item.id}">
              <span class="button-code" aria-hidden="true">RE</span>
              <span>\u518d\u7528</span>
            </button>
          </li>
        `).join("")}
      </ol>`
    : `<div class="history-empty">\u6682\u65e0\u63d0\u793a\u5386\u53f2\u3002\u5904\u7406\u4e00\u6b21\u5185\u5bb9\u540e\uff0c\u8fd9\u91cc\u4f1a\u4fdd\u7559\u6700\u8fd1 8 \u6761\u63d0\u793a\u3002</div>`;

  return `
    <aside class="history-panel history-dock ${state.historyExpanded ? "is-expanded" : "is-collapsed"}" aria-label="\u63d0\u793a\u5386\u53f2">
      <div class="section-title history-title">
        <div>
          <strong>\u63d0\u793a\u5386\u53f2</strong>
          <span>${state.promptHistory.length} \u6761\u8bb0\u5f55</span>
        </div>
        <button class="button ghost compact history-toggle" type="button" id="historyToggle" aria-expanded="${state.historyExpanded}">
          <span class="history-chevron" aria-hidden="true">${state.historyExpanded ? "\u25b4" : "\u25be"}</span>
          <span>${state.historyExpanded ? "\u9690\u85cf" : "\u67e5\u770b"}</span>
        </button>
      </div>
      ${state.historyExpanded ? body : ""}
    </aside>
  `;
}

function renderResultPanel() {
  if (!state.markdown) return "";

  const title = state.lastAction === "edit" ? "\u6700\u65b0 AI \u5904\u7406\u7ed3\u679c" : "\u6765\u6e90\u5185\u5bb9\u8349\u7a3f";
  const displayedSettings = state.appliedSettings || {
    model: state.model,
    thinking: state.thinking
  };
  const settingsHtml = state.lastAction === "edit"
    ? `
      <span class="applied-settings">
        \u672c\u6b21\u5b9e\u9645\u4f7f\u7528\uff1a
        <b>${escapeHtml(displayedSettings.model)}</b>
        \u00b7
        <b>${displayedSettings.thinking ? "\u601d\u8003\u5df2\u5f00\u542f" : "\u601d\u8003\u5df2\u5173\u95ed"}</b>
      </span>
    `
    : `<span class="applied-settings">\u6765\u6e90\u5185\u5bb9\u5df2\u8f7d\u5165\uff0c\u53ef\u8f93\u5165\u63d0\u793a\u5f00\u59cb\u5904\u7406</span>`;
  return `
    <section class="result-panel ${state.resultExpanded ? "is-expanded" : "is-collapsed"}" aria-label="\u6700\u65b0\u7ed3\u679c">
      <div class="result-header">
        <div class="result-summary">
          <div class="result-title-line">
            <strong>${title}</strong>
            ${state.transferState ? renderTransferNotice("inline") : ""}
          </div>
          ${settingsHtml}
        </div>
        <div class="result-actions">
          <span class="result-meta">${formatCharCount(state.markdown)}</span>
          <button class="button ghost compact result-toggle" type="button" id="resultToggle" aria-expanded="${state.resultExpanded}">
            <span class="history-chevron" aria-hidden="true">${state.resultExpanded ? "\u25b4" : "\u25be"}</span>
            <span>${state.resultExpanded ? "\u9690\u85cf" : "\u67e5\u770b"}</span>
          </button>
          <button class="button accent" type="button" id="copyResultButton" ${state.loading ? "disabled" : ""}>
            <span class="button-code" aria-hidden="true">CP</span>
            <span>\u590d\u5236 AI \u7ed3\u679c</span>
          </button>
        </div>
      </div>
      ${state.resultExpanded ? `<textarea class="result-text" id="resultText" readonly spellcheck="false">${escapeHtml(state.markdown)}</textarea>` : ""}
    </section>
  `;
}

function renderTransferNotice(variant = "block") {
  if (!state.transferState) return "";

  const text = state.transferState === "imported"
    ? "\u7ed3\u679c\u5df2\u5bfc\u5165\u4e0b\u65b9 WeMD \u7f16\u8f91\u533a\uff0c\u53ef\u7ee7\u7eed\u7f16\u8f91\u6587\u5b57\u3001\u56fe\u7247\u548c\u6392\u7248\u3002"
    : "\u7ed3\u679c\u5df2\u590d\u5236\uff0c\u8bf7\u7c98\u8d34\u5230\u4e0b\u65b9 WeMD \u7f16\u8f91\u533a\uff0c\u968f\u540e\u53ef\u76f4\u63a5\u7ee7\u7eed\u4fee\u6539\u3002";
  const className = variant === "inline" ? "continue-notice inline" : "continue-notice";

  return `<div class="${className}"><span>\u2713</span><strong>${text}</strong></div>`;
}

function renderWemdArea() {
  const hasResult = Boolean(state.markdown);
  const frame = !state.sessionId
    ? `
      <section class="empty-workspace wemd-empty">
        <strong>\u5f00\u59cb\u4e00\u4e2a\u5168\u65b0\u7684\u5185\u5bb9\u4efb\u52a1</strong>
        <p>\u53ef\u8bfb\u53d6\u7f51\u9875\u3001\u4e0a\u4f20 PDF \u6216\u6587\u672c\u6587\u4ef6\uff0c\u4e5f\u53ef\u4e0d\u6dfb\u52a0\u6765\u6e90\u76f4\u63a5\u8f93\u5165\u63d0\u793a\u3002\u751f\u6210\u7ed3\u679c\u540e\uff0c\u8fd9\u91cc\u4f1a\u663e\u793a WeMD \u7f16\u8f91\u5668\u3002</p>
      </section>
    `
    : `
      <section class="wemd-frame-wrap">
        <iframe
          id="wemdFrame"
          src="${WEMD_URL}"
          title="WeMD \u7f51\u9875\u7f16\u8f91\u5668"
          allow="clipboard-read; clipboard-write"
          referrerpolicy="strict-origin-when-cross-origin"
        ></iframe>
      </section>
    `;

  return `
    <section class="wemd-workbench ${hasResult ? "has-result" : "no-result"}" aria-label="WeMD \u7f16\u8f91\u5de5\u4f5c\u533a">
      <div class="wemd-workbench-bar">
        ${renderResultPanel()}
        ${renderPromptHistory()}
      </div>
      ${frame}
    </section>
  `;
}

function bindEvents() {
  const urlsInput = document.getElementById("urlsInput");
  const promptInput = document.getElementById("promptInput");
  const modelInput = document.getElementById("modelInput");
  const thinkingInput = document.getElementById("thinkingInput");
  const fileInput = document.getElementById("fileInput");

  urlsInput.addEventListener("input", (event) => {
    state.urlsText = event.target.value;
    state.sourcesDirty = true;
    updateButtons();
    updateSourceCount();
  });
  fileInput.addEventListener("change", handleFileSelection);
  promptInput.addEventListener("input", (event) => {
    state.prompt = event.target.value;
    updateButtons();
  });
  modelInput.addEventListener("change", (event) => {
    state.model = event.target.value.trim();
    updateButtons();
  });
  thinkingInput.addEventListener("change", (event) => {
    state.thinking = event.target.checked;
  });

  document.getElementById("fetchForm").addEventListener("submit", handleFetch);
  document.getElementById("editForm").addEventListener("submit", handleEdit);
  document.getElementById("confirmButton").addEventListener("click", handleConfirm);
  document.getElementById("notifyButton").addEventListener("click", enableNotifications);
  document.getElementById("copyResultButton")?.addEventListener("click", copyLatestResult);
  document.getElementById("historyToggle")?.addEventListener("click", () => {
    state.historyExpanded = !state.historyExpanded;
    render();
  });
  document.getElementById("resultToggle")?.addEventListener("click", () => {
    state.resultExpanded = !state.resultExpanded;
    render();
  });

  for (const button of document.querySelectorAll(".remove-file")) {
    button.addEventListener("click", () => removeSelectedFile(Number(button.dataset.fileIndex)));
  }
  for (const button of document.querySelectorAll(".history-reuse")) {
    button.addEventListener("click", () => reusePrompt(button.dataset.historyId));
  }
}

async function loadConfig() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    const config = await response.json();
    state.model = config.model || state.model;
    state.thinking = Boolean(config.thinking);
    render();
  } catch {
    // Defaults remain usable when the config endpoint is unavailable.
  }
}

async function handleFetch(event) {
  event.preventDefault();
  syncInputs();

  state.loading = "fetch";
  setStatus("working", "正在载入内容来源", false);
  render();

  try {
    await createSessionFromCurrentSources();
    setStatus("ready", `${state.sources.length} 个来源已载入`, false);
    showToast("来源内容已准备好");
  } catch (error) {
    setStatus("error", error.message, false);
    showToast(error.message);
  } finally {
    state.loading = "";
    render();
  }
}

async function handleEdit(event) {
  event.preventDefault();
  syncInputs();
  const usedPrompt = state.prompt.trim();
  const usedModel = state.model.trim();
  const usedThinking = state.thinking;

  state.loading = "edit";
  state.confirmed = false;
  state.transferState = "";
  setStatus("working", `${usedModel} 正在修改`, false);
  render();

  try {
    if (!state.sessionId || state.sourcesDirty) {
      await createSessionFromCurrentSources();
    }

    const data = await postJson(`/api/sessions/${state.sessionId}/edits`, {
      prompt: usedPrompt,
      currentMarkdown: state.markdown,
      model: usedModel,
      thinking: usedThinking
    });

    state.markdown = data.markdown || "";
    state.versionId = data.versionId || "";
    state.resultExpanded = false;
    state.appliedSettings = data.appliedSettings || {
      model: usedModel,
      thinking: usedThinking
    };
    state.lastAction = "edit";
    addPromptHistory(usedPrompt, usedModel, usedThinking);

    if (data.warningCode === "empty_response") {
      setStatus("error", data.warning, false);
      showToast(data.warning);
    } else {
      state.prompt = "";
      const result = await deliverToWemd();
      setStatus("done", result.statusText, false);
      showToast(result.toastText);
      notifyDone();
    }
  } catch (error) {
    setStatus("error", error.message, false);
    showToast(error.message);
  } finally {
    state.loading = "";
    render();
  }
}

async function createSessionFromCurrentSources() {
  const data = await postJson("/api/sessions", {
    urls: parseUrls(),
    files: state.files.map(({ name, type, size, content, data }) => ({
      name,
      type,
      size,
      content,
      data
    }))
  });

  state.sessionId = data.sessionId;
  state.title = data.title || "纯提示内容任务";
  state.sources = data.sources || [];
  state.markdown = data.sourceMarkdown || "";
  state.promptHistory = [];
  state.historyExpanded = false;
  state.versionId = "";
  state.confirmed = false;
  state.lastAction = state.sources.length ? "fetch" : "";
    state.appliedSettings = null;
    state.transferState = "";
  state.sourcesDirty = false;
  state.resultExpanded = false;
}

async function deliverToWemd() {
  if (tryWriteIntoWemdFrame(state.markdown)) {
    state.transferState = "imported";
    return {
      statusText: "AI 已修改，可在 WeMD 中继续编辑",
      toastText: "结果已导入 WeMD"
    };
  }

  const copied = await tryCopyLatestResult();
  if (copied) {
    state.transferState = "copied";
    return {
      statusText: "AI 已修改并复制，可粘贴到 WeMD 继续编辑",
      toastText: "AI 结果已复制"
    };
  }

  return {
    statusText: "AI 已修改，请使用结果区按钮复制",
    toastText: "AI 修改完成"
  };
}

function tryWriteIntoWemdFrame(markdown) {
  const iframe = document.getElementById("wemdFrame");
  if (!iframe?.contentWindow) return false;

  try {
    const frameDocument = iframe.contentWindow.document;
    const editor =
      frameDocument.querySelector("textarea") ||
      frameDocument.querySelector("[contenteditable='true']") ||
      frameDocument.querySelector(".cm-content");
    if (!editor) return false;

    if (editor.tagName === "TEXTAREA") {
      editor.value = markdown;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      editor.textContent = markdown;
      editor.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: markdown
      }));
    }
    iframe.focus();
    return true;
  } catch {
    return false;
  }
}

async function copyLatestResult() {
  try {
    await writeClipboard(state.markdown);
    state.transferState = "copied";
    setStatus("ready", "结果已复制，可粘贴到 WeMD 继续编辑");
    showToast("复制成功");
  } catch (error) {
    setStatus("error", error.message);
    showToast(error.message);
  }
}

async function handleConfirm() {
  state.loading = "confirm";
  render();

  try {
    const data = await postJson(`/api/sessions/${state.sessionId}/confirm`, {
      versionId: state.versionId,
      currentMarkdown: state.markdown
    });
    state.versionId = data.versionId;
    state.confirmed = data.status === "confirmed";
    setStatus("done", "当前版本已确认", false);
    showToast("已确认当前版本");
  } catch (error) {
    setStatus("error", error.message, false);
    showToast(error.message);
  } finally {
    state.loading = "";
    render();
  }
}

async function enableNotifications() {
  if (!("Notification" in window)) {
    showToast("当前浏览器不支持系统通知");
    return;
  }

  const permission = await Notification.requestPermission();
  state.notifyEnabled = permission === "granted";
  showToast(permission === "granted" ? "系统通知已开启" : "系统通知未开启");
}

function reusePrompt(id) {
  const item = state.promptHistory.find((entry) => entry.id === id);
  if (!item) return;
  state.prompt = item.prompt;
  state.model = item.model;
  state.thinking = item.thinking;
  render();
  document.getElementById("promptInput")?.focus();
}

function addPromptHistory(prompt, model, thinking) {
  state.promptHistory.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    prompt,
    model,
    thinking,
    time: new Date().toLocaleString("zh-CN", { hour12: false })
  });
  state.promptHistory = state.promptHistory.slice(0, 8);
}

async function tryCopyLatestResult() {
  try {
    await writeClipboard(state.markdown);
    return true;
  } catch {
    return false;
  }
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("无法写入剪贴板。");
  }
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || "请求失败。");
  return data;
}

function syncInputs() {
  const urlsInput = document.getElementById("urlsInput");
  const promptInput = document.getElementById("promptInput");
  const modelInput = document.getElementById("modelInput");
  const thinkingInput = document.getElementById("thinkingInput");
  if (urlsInput) state.urlsText = urlsInput.value;
  if (promptInput) state.prompt = promptInput.value;
  if (modelInput) state.model = modelInput.value.trim();
  if (thinkingInput) state.thinking = thinkingInput.checked;
}

async function handleFileSelection(event) {
  const selected = [...event.target.files];
  if (!selected.length) return;

  try {
    if (state.files.length + selected.length > 8) {
      throw new Error("一次最多上传 8 个文件。");
    }

    const nextFiles = [];
    for (const file of selected) {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const maxSize = isPdf ? 15_000_000 : 2_000_000;
      if (file.size > maxSize) {
        throw new Error(
          isPdf
            ? `PDF“${file.name}”超过 15 MB 限制。`
            : `文本文件“${file.name}”超过 2 MB 限制。`
        );
      }

      if (isPdf) {
        nextFiles.push({
          name: file.name,
          type: "application/pdf",
          size: file.size,
          content: "",
          data: await fileToBase64(file)
        });
      } else {
        const content = await file.text();
        if (!content.trim() || content.includes("\u0000")) {
          throw new Error(`文件“${file.name}”不是可读取的文本文件。`);
        }
        nextFiles.push({
          name: file.name,
          type: file.type || "text/plain",
          size: file.size,
          content,
          data: ""
        });
      }
    }

    const totalSize = [...state.files, ...nextFiles]
      .reduce((sum, file) => sum + file.size, 0);
    if (totalSize > 30_000_000) {
      throw new Error("上传文件总大小不能超过 30 MB。");
    }

    state.files.push(...nextFiles);
    state.sourcesDirty = true;
    showToast(`已选择 ${nextFiles.length} 个文件`);
    render();
  } catch (error) {
    showToast(error.message);
    event.target.value = "";
  }
}

function removeSelectedFile(index) {
  if (!Number.isInteger(index) || !state.files[index]) return;
  state.files.splice(index, 1);
  state.sourcesDirty = true;
  render();
}

function parseUrls() {
  return [...new Set(
    state.urlsText
      .split(/\r?\n/)
      .map((url) => url.trim())
      .filter(Boolean)
  )];
}

function countUrls() {
  return parseUrls().length;
}

function sourceCountText() {
  return `${countUrls()} 个网址 · ${state.files.length} 个文件`;
}

function updateSourceCount() {
  const counter = document.querySelector(".source-count");
  if (counter) counter.textContent = sourceCountText();
}

function setStatus(tone, text, shouldRender = true) {
  state.status = { tone, text };
  if (shouldRender) render();
}

function showToast(message) {
  state.toast = message;
  const toast = document.getElementById("toast");
  if (toast) {
    toast.textContent = message;
    toast.hidden = false;
  }
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    state.toast = "";
    const currentToast = document.getElementById("toast");
    if (currentToast) currentToast.hidden = true;
  }, 2800);
}

function notifyDone() {
  if (state.notifyEnabled && "Notification" in window && Notification.permission === "granted") {
    new Notification("WeMD AI 内容工作台", { body: "AI 处理完成，可继续在 WeMD 中编辑。" });
  }
}

function clearBrowserRestoredFields() {
  window.setTimeout(() => {
    if (state.sessionId) return;
    const urlsInput = document.getElementById("urlsInput");
    const promptInput = document.getElementById("promptInput");
    if (urlsInput) urlsInput.value = "";
    if (promptInput) promptInput.value = "";
    state.urlsText = "";
    state.files = [];
    state.sourcesDirty = false;
    state.prompt = "";
    updateButtons();
    updateSourceCount();
  }, 100);
}

function canFetch() {
  const urlCount = countUrls();
  return !state.loading &&
    urlCount <= 8 &&
    state.files.length <= 8 &&
    (urlCount > 0 || state.files.length > 0);
}

function canEdit() {
  return !state.loading &&
    state.prompt.trim() &&
    state.model.trim();
}

function canConfirm() {
  return !state.loading && state.sessionId && state.markdown.trim() && !state.confirmed;
}

function updateButtons() {
  const fetchButton = document.querySelector("#fetchForm .primary");
  const editButton = document.querySelector("#editForm .primary");
  const confirmButton = document.getElementById("confirmButton");
  if (fetchButton) fetchButton.disabled = !canFetch();
  if (editButton) editButton.disabled = !canEdit();
  if (confirmButton) confirmButton.disabled = !canConfirm();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/\n/g, " ");
}

function fileExtension(name) {
  const match = String(name).match(/\.([^.]+)$/);
  return (match?.[1] || "TXT").slice(0, 5).toUpperCase();
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatCharCount(text) {
  const count = String(text || "").length;
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k 字符` : `${count} 字符`;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.split(",", 2)[1] || "");
    };
    reader.onerror = () => reject(new Error(`无法读取 PDF“${file.name}”。`));
    reader.readAsDataURL(file);
  });
}
