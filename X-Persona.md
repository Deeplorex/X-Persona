# X-Persona（BYOK Native 版）完整产品与技术设计文档

> **版本**：v1.0 (MVP)  
> **形态**：Chrome / Edge Manifest V3 浏览器插件  
> **核心定位**：寄生于 X（Twitter）原生界面的多语区运营助手。通过自带 API Key（BYOK）与分区人设系统，实现“母语输入 → 多语区地道转译/语境回复 → 键盘 1-3 一键上屏”的零打断闭环。

---

## 1. 设计原则与边界

* **零劫持、零订阅**：纯 API 直连（兼容 OpenAI 格式），不劫持网页版 ChatGPT/Gemini/Grok 登录态，不污染个人对话记忆，不触碰第三方服务条款红线。
* **X 原生寄生感**：1:1 复刻 X 官方三态视觉（Lights Out / Dim / Default）、阴影层级与按钮 Hover 物理反馈，彻底杜绝花哨的 AI 渐变套壳感。
* **纯本地与防风控**：API Key 与配置仅存本地 `chrome.storage.local`；插件只负责生成草稿并填入编辑器，**绝不自动点击发布按钮、绝不做批量自动回复**。
* **MVP 边界**：
  * **一期包含**：发帖/回复工具栏入口、信息流推文回复入口、全局三态自适应浮窗、SSE 流式 3 版本输出、React 受控 textarea 写入、独立 Options 配置页、4 套内置分区人设、JSON 导入导出。
  * **一期不做**：私信（DM）入口、云端账号同步、历史生成记录库、多轮对话追问。

---

## 2. 功能规格说明（Functional Spec）

### 2.1 双核心入口与业务流

> 2025 末 X 重写了 Web 前端：不再输出 `data-testid`，发帖框从 Draft.js 换成了 React 受控的原生 `<textarea>`。下表及后文的 DOM 钩子均以新版为准。

| 入口 | 注入位置 | 触发方式 | 上下文采集 | 上屏行为 |
| :--- | :--- | :--- | :--- | :--- |
| **入口 A：发帖/回复改写** | 发帖框 `[data-composer]` 内图标行 `[data-truncated-list]` 的紧后面 | 点击图标，或输入框聚焦时按 `Cmd/Ctrl + Shift + K` | 读取同属一个 `[data-composer]` 的 `<textarea>` 中的母语草稿 | 选中版本后，直接替换当前输入框内容并关闭浮窗 |
| **入口 B：信息流语境回复** | 推文卡片操作栏 `[role="group"][id$="-counts"]`，点赞列之后 | 点击操作栏里注入的图标 | 抓取该推文正文 `[id$="-text"]`、作者 Handle（卡片内 `/handle` 主页链接），自动识别语种 | 选中版本后，自动触发该推文原生回复按钮 `[data-engagement-action="reply"]`，轮询等待回复弹窗编辑器渲染完成，写入草稿并聚焦 |

### 2.2 纯键盘操作流（Keyboard-First）
* `Cmd/Ctrl + Shift + K`：在 X 输入框内呼出浮窗，立即按默认人设开始流式生成。
* `Tab` / `Shift + Tab`：在浮窗打开时循环切换顶部人设胶囊并重新生成。
* `1` / `2` / `3`：将对应编号的候选版本直接写入输入框并关闭浮窗。
* `R`：使用当前人设重新生成（Re-roll）。
* `Esc`：关闭浮窗，中断未完成的流式请求，焦点返回原输入框。

### 2.3 独立配置页（Options Page）
点击浮窗齿轮图标或插件图标，在新标签页打开极简双栏设置页（最大内容宽度 `680px`）：
1. **API 配置（BYOK）**：选服务商 → 填 Key → 选模型，三步完成。
   * `服务商`（下拉：OpenAI / DeepSeek / Google Gemini / Anthropic Claude / Moonshot Kimi / 智谱 GLM / 通义千问 / xAI Grok / OpenRouter / 自定义）。选中预设后自动带出接口地址与常用模型；服务商由已保存的 `apiBaseUrl` 反推，不单独存储，旧配置与导入文件无需迁移。
   * `API Base URL`（仅「自定义」显示）：任意 OpenAI 兼容网关或中转地址，需含版本前缀，如 `https://api.deepseek.com/v1`（默认配置）。
   * `API Key`（密码框脱敏展示；提示里附该服务商申请 Key 的控制台链接）。
   * `Model`（下拉选该服务商的常用模型；选「其他模型」可手动填写任意模型 ID）。
   * **连通性测试按钮**：与正式生成共用同一份请求体，返回状态与耗时（如 `210ms OK` 或具体 HTTP 错误码）。请求体只带 `model / messages / stream`，不传 `temperature` 等采样参数（OpenAI 推理模型只接受默认温度，传 0.9 会直接 400）。
2. **人设管理（Persona CRUD）**：
   * 列表展示所有人设，支持新建、编辑、删除、排序、恢复默认。
   * 排序前 4 位自动显示在浮窗顶部胶囊栏。
3. **入口开关**：独立开关 `启用发帖工具栏按钮`、`启用信息流推文按钮`。
4. **配置备份**：一键导出/导入 JSON 文件（导出时提供“是否包含 API Key”勾选框，默认不勾选）。

---

## 3. 视觉与交互规范（Visual & UX Spec）

### 3.1 X 原生三态主题 Token
通过监听 `document.body.style.backgroundColor` 自动映射主题：
* `rgb(0, 0, 0)` → `lights-out`
* `rgb(21, 32, 43)` → `dim`
* 其他（默认 `rgb(255, 255, 255)`）→ `default`

| CSS 变量 | Lights Out（纯黑） | Dim（深蓝灰） | Default（浅色） |
| :--- | :--- | :--- | :--- |
| `--x-popover-bg` | `#000000` | `#15202B` | `#FFFFFF` |
| `--x-border` | `#2F3336` | `#38444D` | `#EFF3F4` |
| `--x-text` | `#E7E9EA` | `#F7F9F9` | `#0F1419` |
| `--x-text-muted` | `#71767B` | `#8B98A5` | `#536471` |
| `--x-hover` | `rgba(255, 255, 255, 0.03)` | `rgba(255, 255, 255, 0.03)` | `#F7F9F9` |
| `--x-pill-bg` | `#16181C` | `#1E2732` | `#EFF3F4` |
| `--x-pill-active-bg` | `#EFF3F4` | `#EFF3F4` | `#0F1419` |
| `--x-pill-active-text` | `#0F1419` | `#0F1419` | `#FFFFFF` |
| `--x-accent` | `#1D9BF0` | `#1D9BF0` | `#1D9BF0` |
| `--x-danger` | `#F4212E` | `#F4212E` | `#F4212E` |

**浮窗阴影（核心原生层级感）**：
* 深色模式（Lights Out / Dim）：`rgba(255, 255, 255, 0.2) 0px 0px 15px, rgba(255, 255, 255, 0.15) 0px 0px 3px 1px`
* 浅色模式（Default）：`rgba(101, 119, 134, 0.2) 0px 0px 15px, rgba(101, 119, 134, 0.15) 0px 0px 3px 1px`

### 3.2 字体与注入按钮
* **字体栈**：`TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`；字数统计、快捷键与 Prompt 编辑使用等宽字体。
* **发帖工具栏按钮**：`34×34px` 圆形容器，图标 `19px`（1.9px 线宽），默认 `#1D9BF0`，Hover 出现 `rgba(29, 155, 240, 0.1)` 淡蓝光晕。
* **信息流推文按钮**：`34.75×34.75px` 圆形容器，图标 `18px`，默认 `--x-text-muted`，Hover 变 `#1D9BF0` 并浮现淡蓝光晕。

### 3.3 浮窗布局与状态（宽 `396px`，圆角 `16px`）
1. **顶部加载条**：流式传输期间在浮窗最顶部显示 `2px` 高的 `#1D9BF0` 滑动微光条。
2. **Header（44px）**：左侧横向 `rounded-full` 人设胶囊（选中态高对比反色）；右侧放极简刷新图标与设置齿轮。
3. **Context Bar（仅信息流模式）**：单行截断灰色引用条（如 `回复 @handle: "原帖前 40 字..."`）。
4. **Body（候选区）**：3 条候选推文之间仅用 `1px solid var(--x-border)` 细线分隔（**严禁卡片套卡片**）。每行最小高度 `68px` 防抖动，正文 `14.5px / 行高 20px`，左侧 `1/2/3` 角标，右下角等宽字符计数（超过 `280` 变 `#F4212E`）。
5. **Footer（32px）**：左侧显示 `模型名 · BYOK`，右侧提示 `Tab 人设 · 1-3 上屏 · Esc 关闭`。
6. **异常态**：
   * 未配置 Key：Body 内联显示提示 +“前往配置”按钮。
   * 草稿为空（入口 A）：Body 提示“请先在输入框输入中文草稿”。
   * 请求报错：Body 内联显示错误码/原因 +“重试”按钮。

---

## 4. 技术架构与工程实现（Technical Architecture）

### 4.1 技术栈与 Manifest V3 权限
* **工程框架**：WXT + React 18 + TypeScript + Tailwind CSS。
* **样式隔离**：浮窗挂载在独立 Shadow DOM 中，彻底隔离 X 全局 CSS。
* **Manifest 权限**：
  ```json
  {
    "permissions": ["storage"],
    "host_permissions": [
      "https://x.com/*",
      "https://twitter.com/*",
      "https://*/*"
    ]
  }
  ```

### 4.2 目录结构
```text
x-persona-ext/
├── entrypoints/
│   ├── background.ts           # BYOK SSE 流式代理、Abort 控制、连通性测试
│   ├── content/
│   │   ├── index.tsx           # 挂载全局唯一 Shadow DOM 浮窗 + 主题监听
│   │   ├── observer.ts         # 200ms 节流 MutationObserver：双入口注入
│   │   ├── dom-utils.ts        # 选择器常量、上下文抓取、自动回复、textarea 写入
│   │   └── Popover.tsx         # 浮窗 UI、流式拆分、键盘事件流
│   └── options/
│       └── App.tsx             # 独立配置页（API、人设 CRUD、导入导出）
├── lib/
│   ├── storage.ts              # chrome.storage.local 读写 + 默认 4 套人设
│   ├── prompt.ts               # System/User Prompt 组装与流式分隔协议
│   └── types.ts                # 核心 TS 类型定义
└── wxt.config.ts
```

### 4.3 核心数据模型（`lib/types.ts`）
```typescript
export type XTheme = 'lights-out' | 'dim' | 'default';

export interface Persona {
  id: string;
  name: string;
  targetLang: 'en' | 'ja' | 'zh' | 'auto';
  systemPrompt: string;
  maxChars: number;   // 默认 280
  variants: number;   // 默认 3
}

export interface ExtensionSettings {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  enableComposerBtn: boolean;
  enableTweetBtn: boolean;
  defaultPersonaId: string;
  personas: Persona[];
}

export interface TriggerPayload {
  mode: 'composer' | 'tweet';
  anchorRect: DOMRect;
  draftText?: string;
  editorEl?: HTMLElement;
  tweetContext?: {
    authorHandle: string;
    tweetText: string;
    articleEl: HTMLElement;
  };
}

// Content <-> Background 长连接消息协议
export type StreamRequest = {
  type: 'START_STREAM';
  mode: 'composer' | 'tweet';
  personaId: string;
  draftText?: string;
  tweetContext?: { authorHandle: string; tweetText: string };
};

export type StreamResponse =
  | { type: 'CHUNK'; delta: string }
  | { type: 'DONE' }
  | { type: 'ERROR'; message: string };
```

### 4.4 三大核心技术难点与解法

1. **虚拟滚动零卡顿（单例 Shadow DOM 架构）**
   * `observer.ts` 仅向 DOM 注入纯原生 `<button>`（内联 SVG）并打上 `data-xpersona-injected="1"` 标记，绝不在每条推文下 `createRoot`。
   * 全局只在 `document.body` 挂载唯一一个 Shadow DOM 浮窗。点击任意按钮时，通过 `getBoundingClientRect()` 计算锚点位置（自动防视口溢出），唤醒浮窗。

2. **React 受控 textarea 文本回填（`dom-utils.ts`）**
   * X 编辑器是 React 受控的原生 `<textarea>`，直接改 `.value` 会被 React 的值追踪忽略。通过 `HTMLTextAreaElement.prototype.value` 的 setter 绕过追踪，再派发冒泡的 `input` 事件；React 对 input 事件是同步处理的，派发后立刻比对 DOM 值即可判断是否生效，失败退回 `execCommand('insertText')`。
   * 信息流回复模式下，先触发 `articleEl.querySelector('[data-engagement-action="reply"] button').click()`，再以 50ms 间隔轮询新出现的可见 `[data-composer] textarea`（超时 2000ms，线上实测约 100ms），节点就绪后立即写入。引用模式走转推按钮 `[data-engagement-action="retweet"]` → 菜单项 `[role="menuitem"]`（无 testid，按文案排除 Repost、匹配 Quote）→ 等新编辑器。
   * 主题读 `<html data-theme="light|dark">`（新版只剩两档），属性缺失时回退到 body 背景色识别。

3. **Background 长连接 SSE 代理与流式拆卡**
   * Content Script 通过 `chrome.runtime.connect({ name: 'llm-stream' })` 发起请求，绕过网页 CSP 限制，同时保证 `apiKey` 仅在 Background 进程内读取。
   * 端口断开（如用户按 `Esc` 关闭浮窗或切换人设）时，Background 立即触发 `AbortController.abort()` 取消上游请求，节省 Token。
   * **流式拆卡协议**：Prompt 强制模型用 `===VARIANT===` 分隔 3 个版本，禁止输出编号、引号或多余解释。前端实时执行 `rawText.split('===VARIANT===')` 渲染到 3 行中，彻底规避流式 JSON 解析崩溃问题。模型偶尔把分隔符缩写成独占一行的 `===`（或带空格 / 大小写差异的变体）时，`splitVariants` 同样按行拆开（标准分隔符已够数时不兜底，正文里的等号串原样保留）。

---

## 5. 内置分区人设与 Prompt 规范

系统提示词（System Prompt）在发送给模型前，由 `lib/prompt.ts` 自动拼接统一的输出协议后缀：
> `Output exactly 3 distinct versions separated by ===VARIANT=== on its own line. No numbering, no markdown quotes, no explanations. Keep each version under {maxChars} characters.`

内置 4 套默认人设定位：

| 人设名称 | 目标语区 | 风格约束要点 |
| :--- | :--- | :--- |
| **EN Indie** | 英文 Tech / 独立开发者区 | 短句、干幽默、极度克制；禁用 `game-changer` / `excited to announce` 等营销腔与感叹号堆砌；贴近真实工程师日常口语 |
| **JP Daily** | 日文日常与技术互动区 | 自然口语、注意敬语与距离感分寸（不过度生硬也不过度亲昵）；避免直译腔，结尾自然利落 |
| **Meme** | 欧美玩梗/吐槽区 | 极简犀利、善用反讽与自嘲（如 sunk cost / vibe coding 等社区黑话），字数尽量控制在 140 字符以内 |
| **中文克制** | 中文观点/技术圈 | 去掉翻译腔和公文感，直奔结论、留白克制，少用“赋能/抓手/颠覆”等黑话 |

---

## 6. 验收标准（MVP Acceptance Criteria）

1. **视觉无缝**：在 X 依次切换 Lights Out、Dim、Default 三种主题，浮窗底色、边框、阴影和按钮 Hover 光晕均实时同步，无样式污染。
2. **发帖闭环**：在发帖框输入中文草稿 → 按 `Cmd/Ctrl + Shift + K` → 流式出 3 个英文版本 → 按 `2` 上屏 → 点击 X 原生发布按钮，实际发出内容与版本 2 完全一致。
3. **信息流闭环**：滚动时间线 20 条以上推文，每条推文底部均出现原生灰色小按钮且页面不掉帧；点击任意英文推文按钮 → 流式出 3 条回复 → 按 `1` 后自动弹出回复框并正确填入草稿。
4. **中断与容错**：流式输出到一半时按 `Tab` 切人设或按 `Esc` 关闭，旧请求正确 Abort，无串台；填错 API Key 时浮窗内联给出清晰报错。