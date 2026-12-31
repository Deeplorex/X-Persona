<div align="center">
  <img src="docs/logo.png" width="88" height="88" alt="X-Persona Logo" />
  <h1>X-Persona</h1>
  <p><strong>寄生于 X（Twitter）原生界面的多语区运营助手 — 自带 API Key（BYOK）</strong></p>
  <p>母语输入 → 按语区人设地道转译 / 语境回复 → 键盘 <code>1</code>–<code>3</code> 一键上屏。</p>
  <p>
    <img src="https://img.shields.io/badge/Manifest-V3-1D9BF0?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge-15202B?style=flat-square" alt="Chrome & Edge" />
    <img src="https://img.shields.io/badge/Mode-BYOK%20Local--First-00BA7C?style=flat-square" alt="BYOK Local-First" />
    <img src="https://img.shields.io/badge/UI-English%20%2F%20%E4%B8%AD%E6%96%87-38BDF8?style=flat-square" alt="Bilingual EN / ZH" />
  </p>
  <p><a href="./README.md">English</a> | <strong>简体中文</strong></p>
</div>

---

<table>
  <tr>
    <td align="center" valign="middle" width="46%">
      <img src="docs/preview-popover.png" alt="X-Persona 浮窗预览" width="100%" />
    </td>
    <td align="center" valign="middle" width="54%">
      <img src="docs/preview-options.png" alt="X-Persona 配置页预览" width="100%" />
    </td>
  </tr>
</table>

## 简介

X-Persona 是一款 Chrome / Edge Manifest V3 浏览器插件，直接寄生于 X（Twitter）原生界面。自带 API Key（BYOK，兼容 OpenAI 格式），纯本地存储于 `chrome.storage.local`，不劫持任何登录态，**绝不自动发布**。

设计文档见 [X-Persona.md](./X-Persona.md)。

## 功能亮点

- **中英文双语界面（`中文 / EN`）**：扩展元数据（`public/_locales/`）与界面文案默认跟随浏览器语言，配置页右上角提供 `中文 | EN` 实时切换开关，同步更新配置页、浮窗、注入按钮提示与错误文案。
- **入口 A · 发帖/回复改写**：在发帖框或回复框写好母语草稿 → 点工具栏 ✦ 图标或按 `Ctrl/⌘ + Shift + K` → 生成 3 个译法，`1`–`3` 一键上屏。
- **入口 B · 信息流语境回复与引用**：每条推文操作栏右侧的气泡星标按钮，自动抓取正文与 `@handle`；支持 `Q` 一键切换**回复**或**引用**。
- **沿用母语草稿版式**：保留草稿的分行、空行、列表符号、表情位置和行尾标点风格；草稿定版式，人设定措辞。
- **按对方语种自动选人设**：本地识别原帖语种（英 / 日 / 中 / 韩 / 西 / 法 / 葡 / 德 / 意 / 俄 / 阿 / 泰），首个请求就是对应语区的人设；回复框里翻译自己写的回复时同样生效。
- **三态主题 Shadow DOM 浮窗**：全局唯一 Shadow DOM 实例，实时跟随 X 的 **Lights Out / Dim / Default** 三态主题，不污染宿主样式。
- **纯键盘流**：切人设、切回复/引用、选版本上屏、重新生成、取消请求全程无需鼠标。
- **独立配置页与备份**：API 配置与连通性测试、人设增删改与拖拽排序、入口与语种识别开关、JSON 导入导出（默认不含 API Key）。
- **内置 4 套分区人设**：`EN Indie`、`JP Daily`、`Meme`、`中文克制`。

## 快捷键

| 快捷键 | 说明 |
| :--- | :--- |
| `Ctrl/⌘ + Shift + K` | 在聚焦的发帖框 / 回复框呼出浮窗 |
| `Tab` / `Shift + Tab` | 循环切换人设并重新生成（立即中断旧流） |
| `Q` | 切换 **回复 ⇄ 引用**（仅信息流入口） |
| `1` / `2` / `3` | 将对应候选写入 X 编辑器并关闭浮窗 |
| `R` | 使用当前人设重新生成（草稿为空时重新读取） |
| `Esc` | 关闭浮窗、中断未完成的流式请求，焦点回到原输入框 |

## 快速开始

### 构建并加载未打包扩展

```bash
pnpm install
pnpm build
```

1. 打开 `chrome://extensions`（或 `edge://extensions`）。
2. 开启 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择 `.output/chrome-mv3`。
4. 点击浏览器工具栏的 **X-Persona** 图标打开设置页，选择**服务商**、填写 **API Key**、选择**模型**，点击 **测试连通** → **保存**。列表之外的 OpenAI 兼容网关或中转，选「自定义」填写 Base URL。

> Chrome / Edge 137+ 已禁用 `--load-extension`，`pnpm dev` 自动拉起的品牌版浏览器可能加载不上插件。此时手动加载 `.output/chrome-mv3` 即可，或改用 Chromium / Chrome for Testing。

## 开发与脚本

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 开发模式（HMR） |
| `pnpm dev:edge` | Edge 开发模式 |
| `pnpm build` | 生产构建 → `.output/chrome-mv3` |
| `pnpm zip` | 打包发布 zip → `.output/*.zip` |
| `pnpm compile` | TypeScript 类型检查（`tsc --noEmit`） |
| `pnpm test` | 单元测试（Vitest） |
| `pnpm test:e2e` | 端到端测试：真实浏览器加载构建产物，跑通双入口与双语闭环 |
| `pnpm shots` | 生成三态主题与中英文界面截图到 `tests/e2e/output/` |
| `pnpm icons` | 将 `public/logo.svg` 光栅化为 `public/icon/{16,32,48,96,128}.png` |
| `pnpm check` | 依次执行类型检查 + 单元测试 + 构建 |

`test:e2e`、`shots` 与 `icons` 优先使用 Playwright 的 Chromium（`npx playwright install chromium`），找不到时退回系统 Chrome。

## 目录结构

```text
public/
├── logo.svg                    # 矢量主 Logo 源稿
├── icon/{16,32,48,96,128}.png  # 生成的多尺寸扩展图标
└── _locales/                   # 扩展 Manifest 多语言（en / zh_CN）
entrypoints/
├── background.ts               # SSE 流式代理、Abort 控制、连通性测试
├── content/
│   ├── index.tsx               # 单例 Shadow DOM 浮窗挂载、主题监听、快捷键
│   ├── observer.ts             # 200ms 节流的 MutationObserver：双入口注入
│   ├── dom-utils.ts            # 选择器、上下文抓取、Draft.js 写入、自动回复/引用
│   ├── buttons.ts              # 注入 X 页面的原生 <button> 与动态文案更新
│   ├── icons.tsx               # 复用 SVG 图标几何数据（React + 内联标记）
│   ├── controller.ts           # 浮窗状态机（无 React 依赖）
│   ├── stream.ts               # chrome.runtime.connect 长连接
│   ├── Popover.tsx             # 浮窗 UI
│   └── style.css
└── options/                    # 独立配置页（BYOK、人设管理、中英文切换）
lib/
├── types.ts                    # 核心类型与消息协议
├── i18n.ts                     # 中英文文案字典与语言解析（zh / en / auto）
├── storage.ts                  # chrome.storage.local（密钥隔离）+ 默认人设
├── lang.ts                     # 本地语种识别 + 按语种挑人设
├── layout.ts                   # 草稿版式分析与确定性兜底修正
├── prompt.ts                   # Prompt 组装与 ===VARIANT=== 流式拆分
├── llm.ts                      # SSE 解析、错误归一化、流式读取
└── theme.ts                    # X 三态主题 Token（浮窗 / 配置页 / 按钮共用）
tests/
├── unit/                       # Vitest 单元测试
└── e2e/                        # 模拟 X 页面 + 模拟 LLM 接口 + E2E 与截图脚本
```

## 实现要点

- **密钥隔离**：`apiKey` 单独存放在 `xpersona:secrets`，内容脚本只读不含密钥的 `PublicSettings`（仅暴露 `hasApiKey`）。请求全部由 background 发起，端口断开即 `AbortController.abort()`。
- **流式拆卡**：Prompt 约定使用 `===VARIANT===` 分隔多个版本，前端按字符串增量切分，半截分隔符不会闪现。
- **React 受控 textarea 写入**：X 在 2025 末重写了 Web 前端，Draft.js 编辑器换成了 React 受控的原生 `<textarea>`。X-Persona 通过原型上的 `value` setter 绕过 React 的值追踪，再派发冒泡的 `input` 事件，并按编辑器实际值校验；失败退回 `execCommand('insertText')`，仍失败则复制候选到剪贴板。
- **样式隔离**：浮窗尺寸全部使用 `px`（X 的 `<html>` 为 `15px`，`rem` 会失真），且不依赖 Shadow DOM 内不解析的 `@property` 工具类。
- **防提示词注入**：tweet 模式将原帖夹在 `<<<POST … POST>>>` 中并声明仅作为数据；回复框内的入口 A 仅用被回复推文判断语种，不将其送入 Prompt。
- **回复 ⇄ 引用**：切换会重新生成，引用字数预算会扣掉原帖链接占用的 23 个字符。上屏走 X 原生转推 → Quote 菜单流程；若无法打开（如受限推文），浮窗留在原地保留候选，支持“重试”或“改为回复”（不重复消耗 Token）。

## 已知限制

- 字数角标按 Unicode 码点计数，未按 X 的口径对中日韩字符加倍。
- 带“显示更多”的长推文只取到已渲染部分。
- 引用依赖 X 的转推菜单（`[data-engagement-action="retweet"]`、`[role="menuitem"]`）。非英文界面通过文案正则与兜底逻辑匹配，若 X 改版请按 `entrypoints/content/dom-utils.ts` 的 `SEL` 调整。当前选择器针对重写后的新版 X（`data-composer`、`data-truncated-list`、`data-engagement-action`、React `useId` 后缀 `-text` / `-counts`），不再支持 2025 之前基于 `data-testid` 的旧版结构。
- 推文详情页的主推文没有操作栏计数，不会注入推文按钮；请用顶部内联回复框的工具栏按钮。
- 发帖框按钮放在 X 图标行的紧后面（作为图标行的兄弟节点，排在“谁可回复”之前）。X 会把图标行固定为内容宽度并把溢出的图标收进“更多”，所以窗口变窄时被折叠的是 X 自己的图标，按钮位置不受影响。
- 语种识别基于字符集和功能词，很短的非英语拉丁字母推文可能被判为英语（同时提示模型自行判断）；繁体中文归为中文。
- 版式兜底仅确定性修复“多出来的”空行与拆行，缺失空行和表情位置依赖模型遵循 Prompt。
- 自动化测试基于模拟的新版 X DOM（受控 textarea），X 大改版后建议在真实 `x.com` 上核对验收。
