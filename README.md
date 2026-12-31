<div align="center">
  <img src="docs/logo.png" width="88" height="88" alt="X-Persona Logo" />
  <h1>X-Persona</h1>
  <p><strong>Native multi-language writing &amp; reply assistant for X (Twitter) — Bring Your Own Key (BYOK)</strong></p>
  <p>Draft in your native language → Get 3 persona-tuned options → Insert with keys <code>1</code>–<code>3</code>.</p>
  <p>
    <img src="https://img.shields.io/badge/Manifest-V3-1D9BF0?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge-15202B?style=flat-square" alt="Chrome & Edge" />
    <img src="https://img.shields.io/badge/Mode-BYOK%20Local--First-00BA7C?style=flat-square" alt="BYOK Local-First" />
    <img src="https://img.shields.io/badge/UI-English%20%2F%20%E4%B8%AD%E6%96%87-38BDF8?style=flat-square" alt="Bilingual EN / ZH" />
  </p>
  <p><strong>English</strong> | <a href="./README_ZH.md">简体中文</a></p>
</div>

---

<table>
  <tr>
    <td align="center" valign="middle" width="46%">
      <img src="docs/preview-popover.png" alt="X-Persona Popover Preview" width="100%" />
    </td>
    <td align="center" valign="middle" width="54%">
      <img src="docs/preview-options.png" alt="X-Persona Options Preview" width="100%" />
    </td>
  </tr>
</table>

## Why X-Persona?

X-Persona lives directly inside X's native UI as a Chrome / Edge Manifest V3 extension. It uses your own OpenAI-compatible API key (BYOK), stores everything locally in `chrome.storage.local`, never hijacks logged-in web sessions, and **never auto-posts**.

Design spec: [X-Persona.md](./X-Persona.md).

## Features

- **Bilingual UI (`EN / 中文`)** — Follows your browser language automatically (`public/_locales/` + runtime `auto`), with an instant `中文 | EN` toggle in the Options header that updates the Options page, Popover, injected button tooltips, and error messages in real time.
- **Entry A · Composer / Reply Rewrite** — Write a draft in your native language inside any post or reply composer, click the ✦ icon in the toolbar (or press `Ctrl/⌘ + Shift + K`), get 3 localized options, and insert with `1`–`3`.
- **Entry B · Timeline Contextual Reply & Quote** — Click the spark-bubble icon on the right side of any post's action bar to capture the post text and `@handle`; toggle between **Reply** and **Quote** (`Q`).
- **Draft Layout Preservation** — Keeps your original line breaks, blank lines, list markers, emoji positions, and ending punctuation style. Your draft sets the layout; your persona sets the voice.
- **Auto Language Detection** — Detects the source post language locally (EN / JA / ZH / KO / ES / FR / PT / DE / IT / RU / AR / TH) and selects a matching regional persona on the very first request — works for both timeline replies and reply composers.
- **Native 3-Theme Shadow DOM Popover** — A single global Shadow DOM instance that tracks X's **Lights Out**, **Dim**, and **Default** themes live without leaking styles.
- **Keyboard-First Workflow** — Switch personas, toggle Reply/Quote, insert candidates, regenerate, or abort streaming requests without touching your mouse.
- **Full Settings & Backup** — API config with live connectivity test, persona CRUD with drag-and-drop reordering, trigger toggles, language auto-detect toggle, and JSON import/export (API key excluded by default).
- **4 Built-in Personas** — `EN Indie`, `JP Daily`, `Meme`, and `中文克制`.

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl/⌘ + Shift + K` | Open X-Persona from the focused post or reply composer |
| `Tab` / `Shift + Tab` | Cycle personas and regenerate (aborts the previous stream) |
| `Q` | Toggle **Reply ⇄ Quote** (timeline entry only) |
| `1` / `2` / `3` | Insert the selected variant into the X editor |
| `R` | Regenerate with the current persona (or re-read an empty draft) |
| `Esc` | Close popover, cancel in-flight stream, and refocus the editor |

## Quick Start

### Load Unpacked Extension

```bash
pnpm install
pnpm build
```

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.
4. Click the **X-Persona** extension icon to open Settings, pick your **Provider**, paste your **API Key**, choose a **Model**, then click **Test Connection** → **Save**. Any other OpenAI-compatible gateway or relay works via **Custom**.

> Chrome / Edge 137+ disabled `--load-extension` in branded builds, so `pnpm dev` may not auto-load the extension in branded Chrome. Load `.output/chrome-mv3` manually or use Chromium / Chrome for Testing.

## Development & Scripts

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Dev mode with HMR (`wxt`) |
| `pnpm dev:edge` | Dev mode targeting Edge |
| `pnpm build` | Production build → `.output/chrome-mv3` |
| `pnpm zip` | Package distributable zip → `.output/*.zip` |
| `pnpm compile` | TypeScript type check (`tsc --noEmit`) |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:e2e` | End-to-end tests in real Chromium against mock X DOM & mock LLM |
| `pnpm shots` | Capture light/dark & EN/ZH screenshots to `tests/e2e/output/` |
| `pnpm icons` | Rasterize `public/logo.svg` into `public/icon/{16,32,48,96,128}.png` |
| `pnpm check` | Run `compile` + `test` + `build` |

`test:e2e`, `shots`, and `icons` use Playwright's Chromium (`npx playwright install chromium`) and fall back to system Chrome if not found.

## Project Structure

```text
public/
├── logo.svg                    # Master vector brand mark
├── icon/{16,32,48,96,128}.png  # Generated extension icons
└── _locales/                   # Manifest i18n (en / zh_CN)
entrypoints/
├── background.ts               # SSE streaming proxy, AbortController, connection test
├── content/
│   ├── index.tsx               # Singleton Shadow DOM mount, theme sync, hotkeys
│   ├── observer.ts             # Throttled MutationObserver (200ms) for both entries
│   ├── dom-utils.ts            # Selectors, context capture, Draft.js write-back, Reply/Quote
│   ├── buttons.ts              # Lightweight native <button> injection & label updates
│   ├── icons.tsx               # Shared SVG icon shapes (React + inline markup)
│   ├── controller.ts           # Framework-free popover state machine
│   ├── stream.ts               # chrome.runtime.connect long-lived port client
│   ├── Popover.tsx             # Popover UI
│   └── style.css
└── options/                    # Standalone settings page (BYOK, Personas, EN/中文 switcher)
lib/
├── types.ts                    # Core types & message protocol
├── i18n.ts                     # Bilingual dictionary & locale resolver (zh / en / auto)
├── storage.ts                  # chrome.storage.local (isolated secrets) + built-in personas
├── lang.ts                     # Local language detection & persona selection
├── layout.ts                   # Draft layout analysis & deterministic post-processing
├── prompt.ts                   # Prompt builder & ===VARIANT=== streaming splitter
├── llm.ts                      # SSE parser, error normalization, stream reader
└── theme.ts                    # X 3-theme tokens (shared by popover, options & buttons)
tests/
├── unit/                       # Vitest unit tests
└── e2e/                        # Mock X DOM, mock LLM server, E2E & screenshot scripts
```

## Implementation Highlights

- **Secret Isolation** — `apiKey` is stored exclusively under `xpersona:secrets`; content scripts only receive `PublicSettings` (`hasApiKey: boolean`). All API calls run inside the background service worker, and disconnecting the port immediately triggers `AbortController.abort()`.
- **Flicker-Free Streaming Split** — Prompts delimit variants with `===VARIANT===`; the client splits incrementally without exposing partial delimiters.
- **React-Safe Textarea Insertion** — X's rewritten web app (late 2025) replaced the Draft.js editor with a native, React-controlled `<textarea>`. X-Persona writes through the prototype `value` setter (bypassing React's value tracker) and dispatches a bubbling `input` event, then verifies the editor's actual value; `execCommand('insertText')` is the fallback, and the clipboard the last resort.
- **Style Isolation** — All popover dimensions use `px` (X sets `<html>` to `15px`, breaking `rem`) and avoid `@property`-dependent Tailwind utilities that do not resolve inside Shadow DOM.
- **Prompt Injection Defense** — Tweet mode wraps original post text in `<<<POST … POST>>>` and instructs the model to treat it strictly as data. Composer mode in reply dialogs uses the parent post solely for language detection, never sending it to the LLM.
- **Quote Mode Flow** — Reply vs. Quote adjusts both framing and character budget (subtracting 23 chars for the quoted link). Quote insertion drives X's native Repost → Quote menu flow; if quoting is restricted, the popover stays open with the generated candidates preserved so you can retry or click **Switch to Reply** without spending extra tokens.

## Known Limitations

- The character counter uses Unicode code points and does not double-count CJK characters the way X does.
- Long posts truncated behind "Show more" only expose their rendered text.
- Quote insertion depends on X's repost menu (`[data-engagement-action="retweet"]`, `[role="menuitem"]`). Non-English X UIs are matched via localized regex patterns and a fallback heuristic; adjust `SEL` in `entrypoints/content/dom-utils.ts` if X changes its markup. The current selectors target the rewritten X web app (`data-composer`, `data-truncated-list`, `data-engagement-action`, React `useId` suffixes like `-text` / `-counts`) — the pre-2025 `data-testid`-based markup is no longer supported.
- On the status detail page the main post has no action-bar counts, so no tweet button is injected there; use the inline reply composer's toolbar button instead.
- The composer button is placed right after X's icon bar (as its sibling, before the *Who can reply* control). X sizes that bar to its content and collapses overflow into "More", so on narrow viewports the button stays put while X's own icons are the ones that fold away.
- Language detection uses scripts and stopwords; very short non-English Latin posts may fall back to English (with an `auto` hint passed to the model). Traditional Chinese is grouped with Chinese.
- Layout post-processing can deterministically remove *extra* blank lines or unwanted line splits, while missing blank lines and emoji placement rely on prompt adherence.
- Automated E2E tests run against a simulated copy of the rewritten X DOM (controlled-textarea mock); verify against live `x.com` after major X UI updates.
