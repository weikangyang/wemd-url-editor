# WeMD AI Content Workspace

WeMD AI Content Workspace is a local web app for turning webpages, PDF files, local text files, or prompt-only requests into Markdown content, then copying the result into the real [WeMD editor](https://edit.wemd.app/) for final layout and editing.

The app keeps API keys on the local Node.js backend. The browser never receives your DeepSeek or OpenAI API key.

## Features

- Load up to 8 webpages as source material.
- Upload up to 8 local files, including PDF and common text/code formats.
- Generate content from a prompt without adding any source.
- Choose a DeepSeek model and whether to enable thinking mode.
- View and reuse recent prompt history.
- Keep AI results collapsed by default, with copy and confirm actions.
- Embed the real WeMD editor so you can continue editing and formatting after copying the AI result.

## Requirements

- Node.js 20 or newer.
- A DeepSeek API key.
- Network access for webpage reading and AI requests.

## Setup

Install dependencies:

```powershell
npm install
```

Create a local environment file:

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set your real API key:

```text
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=your_real_deepseek_api_key
DEEPSEEK_MODEL=deepseek-v4-flash
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_THINKING=disabled
PORT=3020
```

Important: `.env` contains secrets and must stay local. It is ignored by Git and should never be committed to GitHub.

## Run

```powershell
node server/index.js
```

Open:

```text
http://localhost:3020
```

If port `3020` is already in use, either open the existing app or stop the old Node.js process:

```powershell
Get-NetTCPConnection -LocalPort 3020 -State Listen
Stop-Process -Id <OwningProcess>
node server/index.js
```

## Usage

### Webpage sources

Enter one URL per line in the source box, then click `Load sources`. You can also enter a prompt and start processing directly; unloaded sources are loaded automatically before the AI request.

### Local files

Use `Upload PDF / file` to add local documents. Supported formats include PDF, Markdown, TXT, HTML, CSV, JSON, XML, YAML, logs, and common source-code files.

Limits:

- Text files: up to 2 MB each.
- PDF files: up to 15 MB each.
- Total upload size: up to 30 MB.
- Maximum files per request: 8.

Text-based PDF files are extracted directly. Scanned image-only PDFs need OCR before upload.

### Prompt-only generation

Leave the URL and file inputs empty, enter a prompt, and click `Start processing`. The app creates an empty session and asks the model to generate content from the prompt.

### WeMD editing

After AI processing completes, use `Copy AI result` and paste into the WeMD editor area. When browser security allows it, the app also tries to import the content directly into the embedded WeMD editor.

WeMD is a local-first web app. Its drafts are stored under the WeMD domain, so this local app cannot reliably read WeMD content back because of browser same-origin rules.

## API

- `GET /api/config`: returns public model and thinking defaults. It never returns API keys.
- `POST /api/sessions`: creates a content session from optional `urls` and `files`.
- `POST /api/sessions/:id/edits`: generates or edits Markdown using the configured AI provider.
- `POST /api/sessions/:id/confirm`: marks the current version as confirmed.
- `GET /api/image?url=...`: proxies remote images for safe previewing when needed.

## Tests

```powershell
node --check src/main.js
node --check server/app.js
node tests/run-tests.js
```

## GitHub Safety

This repository is intended to be safe for public GitHub upload.

Before committing, always check:

```powershell
git status --short
git diff --cached --name-only
git grep -n "DEEPSEEK_API_KEY\\|OPENAI_API_KEY\\|Bearer\\|sk-" -- .
```

Expected behavior:

- `.env` is ignored and not committed.
- `.env.example` contains placeholders only.
- API keys stay on the backend and are not sent to the browser.

If a real API key is ever committed or pushed:

1. Revoke or rotate the leaked key immediately.
2. Remove the secret from Git history before pushing again.
3. Force-push only after confirming the secret is gone from all commits.
