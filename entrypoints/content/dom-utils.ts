/**
 * X 页面 DOM 工具：选择器常量、上下文抓取、Draft.js 无损写入、自动回复。
 *
 * X 会不定期改版，所有选择器集中在 `SEL`，其余逻辑不写死 testid。
 */
import type { TweetContext } from '@/lib/types';

export const SEL = {
  toolBar: '[data-testid="toolBar"]',
  editor: '[data-testid="tweetTextarea_0"]',
  anyEditor: '[data-testid^="tweetTextarea_"]',
  tweet: 'article[data-testid="tweet"]',
  group: 'article[data-testid="tweet"] [role="group"]',
  tweetText: '[data-testid="tweetText"]',
  userName: '[data-testid="User-Name"]',
  replyBtn: '[data-testid="reply"]',
  repostBtn: '[data-testid="retweet"], [data-testid="repost"]',
  menuItem: '[role="menuitem"]',
  /** 详情页的主推文：X 只给聚焦的那一条加 tabindex="-1" */
  focusedTweet: 'article[data-testid="tweet"][tabindex="-1"]',
  dialog: '[role="dialog"]',
} as const;

/** 转推菜单里的两个确认项；剩下的那一项就是“Quote” */
const REPOST_CONFIRM_RE = /^(?:retweetConfirm|unretweetConfirm)$/;
/** “Quote”菜单项的文案随界面语言变化，按常见语言的写法认 */
const QUOTE_LABEL_RE = /quote|引用|引述|인용|цитир|cit(?:ar|a\b|are|er)|zitieren/i;
/** 找不到 testid 时，按 aria-label 认转推按钮；只认得出是“转推”的才点，避免误触点赞 */
const REPOST_LABEL_RE = /repost|retweet|转发|轉推|转推|轉發|リポスト|リツイート|ретвит|repostear/i;
const STATUS_PATH_RE = /\/status(?:es)?\/\d+/i;

/** X 的内置路由；抓 handle 时用来排除 `/home`、`/explore` 这类非用户主页链接 */
const RESERVED_PATH_RE =
  /^(?:home|explore|notifications|messages|i|settings|compose|search|login|logout|signup|tos|privacy|about|jobs|download)$/i;

// handle 最长 15 位；后面若还是 handle 字符，说明这串 @ 后面并不是一个 handle
const HANDLE_RE = /@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** `@handle · 2h` 这类文本里提取 handle（不含 @） */
export function extractHandle(text: string): string | null {
  const match = HANDLE_RE.exec(text);
  return match?.[1] ?? null;
}

/** 推文卡片内所有文本压成单行并裁剪，用于浮窗顶部的引用条 */
export function summarizeTweet(text: string, max = 40): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
}

function normalizeText(text: string): string {
  return text.replace(/\u00A0/g, ' ').trim();
}

/**
 * 读取编辑器纯文本。Draft.js 以 `[data-block]` 分段，按块拼接可保留换行，
 * 且不受 innerText 触发排版的代价影响；结构不符时退回 innerText。
 */
export function readEditorText(editor: HTMLElement): string {
  const blocks = editor.querySelectorAll<HTMLElement>('[data-block="true"]');
  if (blocks.length > 0) {
    return Array.from(blocks)
      .map((block) => (block.textContent ?? '').replace(/\u00A0/g, ' '))
      .join('\n')
      .trim();
  }
  return normalizeText(editor.innerText ?? editor.textContent ?? '');
}

/**
 * 写入校验用的比较：忽略行内空白差异（编辑器可能规范化空格），但保留分行与空行。
 * 版式要跟草稿一致：空行丢了不算写成功，交给下一档逐行写入的兜底。
 * （x.com 实测：原生 paste 路径会把空行保留成空块，正常情况下这里不会误判。）
 */
function loose(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .trim();
}

export function isEditor(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.matches(SEL.anyEditor);
}

/** 当前聚焦的 X 编辑器（快捷键入口用） */
export function getActiveEditor(): HTMLElement | null {
  const active = document.activeElement;
  if (isEditor(active) && active.isContentEditable) return active;
  // 焦点可能落在编辑器内部的文本节点容器上
  return active?.closest<HTMLElement>(SEL.anyEditor) ?? null;
}

/**
 * 从任意节点向上找最近的、包含编辑器的容器，返回其中的主编辑器。
 * 用于把工具栏按钮与“同级”的 tweetTextarea_0 关联起来。
 */
export function findComposerEditor(start: HTMLElement, maxDepth = 10): HTMLElement | null {
  let node: HTMLElement | null = start;
  for (let depth = 0; node && depth < maxDepth; depth += 1) {
    if (node.matches(SEL.editor)) return node;
    const editor = node.querySelector<HTMLElement>(SEL.editor);
    if (editor) return editor;
    node = node.parentElement;
  }
  return null;
}

/** 从编辑器向上找所属 composer 的工具栏 */
export function findComposerToolbar(editor: HTMLElement, maxDepth = 8): HTMLElement | null {
  let node: HTMLElement | null = editor;
  for (let depth = 0; node && depth < maxDepth; depth += 1) {
    if (node.matches(SEL.toolBar)) return node;
    const toolbar = node.querySelector<HTMLElement>(SEL.toolBar);
    if (toolbar) return toolbar;
    node = node.parentElement;
  }
  return null;
}

function extractHandleFromLinks(articleEl: HTMLElement): string | null {
  const scope = articleEl.querySelector(SEL.userName) ?? articleEl;
  for (const anchor of scope.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const path = anchor.getAttribute('href') ?? '';
    const match = /^\/([A-Za-z0-9_]{1,15})(?:\/with_replies)?\/?$/.exec(path);
    const handle = match?.[1];
    if (handle && !RESERVED_PATH_RE.test(handle)) return handle;
  }
  return null;
}

/** 抓取推文正文与作者 handle（入口 B 的上下文采集） */
export function collectTweetContext(articleEl: HTMLElement): TweetContext | null {
  const textEl = articleEl.querySelector<HTMLElement>(SEL.tweetText);
  const nameEl = articleEl.querySelector<HTMLElement>(SEL.userName);
  const rawText = textEl ? (textEl.innerText || textEl.textContent || '') : '';
  return {
    authorHandle:
      extractHandle(nameEl?.textContent ?? '') ?? extractHandleFromLinks(articleEl) ?? '',
    tweetText: rawText
      .replace(/\u00A0/g, ' ')
      .split('\n')
      .map((line) => line.trim())
      .join('\n')
      .trim(),
    articleEl,
  };
}

/**
 * 编辑器若是回复框，找出它回复的那条推文：用来按对方语种挑人设。
 * - 回复 / 引用弹窗：弹窗里同时有原帖卡片和编辑器；
 * - 推文详情页：页面上的编辑器都是对主推文的回复（主推文带 tabindex="-1"）。
 * 普通发帖框返回 null。
 */
export function findReplyContext(editor: HTMLElement): TweetContext | null {
  const dialog = editor.closest<HTMLElement>(SEL.dialog);
  if (dialog) {
    const article = dialog.querySelector<HTMLElement>(SEL.tweet);
    return article ? collectTweetContext(article) : null;
  }
  if (!STATUS_PATH_RE.test(location.pathname)) return null;
  const focused = document.querySelector<HTMLElement>(SEL.focusedTweet);
  return focused ? collectTweetContext(focused) : null;
}

// ---------------------------------------------------------------------------
// Draft.js 无损写入
// ---------------------------------------------------------------------------

/** 轮询等待编辑器内容落定：等于目标文本即成功；内容稳定若干轮仍不相等则提前放弃 */
async function waitForEditorText(editor: HTMLElement, expected: string, timeoutMs: number): Promise<boolean> {
  const target = loose(expected);
  const deadline = performance.now() + timeoutMs;
  let lastText: string | null = null;
  let stableRounds = 0;
  do {
    await sleep(25);
    const current = loose(readEditorText(editor));
    if (current === target) return true;
    stableRounds = current === lastText ? stableRounds + 1 : 0;
    lastText = current;
    // 已有内容且连续 4 轮不变却不是目标：编辑器没按预期写入，别白等
    if (stableRounds >= 4 && current !== '') break;
  } while (performance.now() < deadline);
  return false;
}

/**
 * 全选编辑器内容。优先落到 Draft.js 的文本叶子节点（`[data-text]`）上，
 * 这与 Draft.js 自身的 selection 建模一致；结构不符时退回整体选中。
 * 返回 `changed`：选区是否真的发生了变化（决定调用方要不要等框架同步）。
 */
export function selectEditorContents(editor: HTMLElement): { range: Range; changed: boolean } | null {
  const selection = window.getSelection();
  if (!selection) return null;
  const previous = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const range = document.createRange();
  const leaves = editor.querySelectorAll<HTMLElement>('[data-text=”true”]');
  const first = leaves[0];
  const last = leaves[leaves.length - 1];
  if (first && last) {
    range.setStart(first, 0);
    range.setEnd(last, last.childNodes.length);
  } else {
    range.selectNodeContents(editor);
  }
  selection.removeAllRanges();
  selection.addRange(range);
  return { range, changed: !previous || !rangesEqual(previous, range) };
}

function rangesEqual(a: Range, b: Range): boolean {
  return (
    a.startContainer === b.startContainer &&
    a.startOffset === b.startOffset &&
    a.endContainer === b.endContainer &&
    a.endOffset === b.endOffset
  );
}

const SELECT_SYNC_TIMEOUT_MS = 120;

/**
 * 等页面框架把 DOM selection 同步进编辑器的内部状态。
 *
 * Draft.js 的 paste 路径用的是编辑器 state 里的 selection，而它要靠 React 的 onSelect
 * （监听 document 上的 selectionchange）才会更新。程序化改 selection 后先等这一轮
 * selectionchange 送达再派发 paste，才能保证是“替换”而不是“插入到旧光标处”。
 * 注意不能因为“DOM 选区已经是目标”就跳过等待：那正是我们自己刚设上去的。
 */
function waitForSelectionSync(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('selectionchange', finish);
      // selectionchange 先到 document（React 在这里处理）再到 window；再让出一个宏任务确保处理完成
      setTimeout(resolve, 0);
    };
    const timer = setTimeout(finish, SELECT_SYNC_TIMEOUT_MS);
    window.addEventListener('selectionchange', finish);
  });
}

/** 构造 DataTransfer 并派发 paste；返回事件是否未被 preventDefault */
export function dispatchPaste(editor: HTMLElement, text: string): boolean {
  const data = new DataTransfer();
  data.setData('text/plain', text);
  const event = new ClipboardEvent('paste', {
    clipboardData: data,
    bubbles: true,
    cancelable: true,
  });
  return editor.dispatchEvent(event);
}

function execCommand(command: string, value?: string): boolean {
  try {
    return document.execCommand(command, false, value);
  } catch {
    return false;
  }
}

/** 兜底策略：execCommand 会触发“可信”的 beforeinput/input，任何编辑器框架都会响应 */
async function replaceViaExecCommand(editor: HTMLElement, text: string, lineByLine: boolean): Promise<boolean> {
  selectEditorContents(editor);
  if (!lineByLine) {
    if (!execCommand('insertText', text)) return false;
  } else {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) execCommand('insertLineBreak');
      if (lines[i]) execCommand('insertText', lines[i]);
    }
  }
  return waitForEditorText(editor, text, 400);
}

/**
 * 把文本写入 X 的 Draft.js 编辑器并替换全部内容。
 *
 * 直接改 innerText 不会同步 React 状态，所以按优先级尝试：
 * 1. 聚焦 → 全选 → 等待 selection 同步 → 合成 paste（规格指定的原生 onPaste 路径）
 * 2. execCommand('insertText')（触发可信 input 事件）
 * 3. 多行文本逐行 insertLineBreak + insertText
 * 每一步都用编辑器实际文本校验，失败自动降级，不会把半截内容留在框里。
 */
export async function insertTextIntoEditor(editor: HTMLElement, text: string): Promise<boolean> {
  if (!editor.isConnected || !text) return false;
  editor.focus({ preventScroll: true });

  const selection = selectEditorContents(editor);
  // 选区刚被改过：先等编辑器框架把它同步进内部状态，再走原生 paste 路径
  if (selection?.changed) await waitForSelectionSync();
  dispatchPaste(editor, text);
  if (await waitForEditorText(editor, text, 300)) return true;

  if (await replaceViaExecCommand(editor, text, false)) return true;
  if (text.includes('\n') && (await replaceViaExecCommand(editor, text, true))) return true;
  return false;
}

// ---------------------------------------------------------------------------
// 信息流自动回复 / 引用
// ---------------------------------------------------------------------------

function isVisible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

/** 以固定间隔轮询，直到 probe 返回非空值或超时 */
async function waitFor<T>(probe: () => T | null | undefined, timeoutMs: number, intervalMs: number): Promise<T | null> {
  const deadline = performance.now() + timeoutMs;
  do {
    await sleep(intervalMs);
    const value = probe();
    if (value) return value;
  } while (performance.now() < deadline);
  return null;
}

/** 点击之前先记下已有的编辑器，之后新出现的可见编辑器就是刚打开的那个 */
function newEditorSince(known: Set<Element>): HTMLElement | null {
  for (const editor of document.querySelectorAll<HTMLElement>(SEL.editor)) {
    if (!known.has(editor) && isVisible(editor)) return editor;
  }
  return null;
}

/** 点击之前先记下已有的菜单项，之后新出现的里面找“Quote” */
function newQuoteItemSince(known: Set<Element>): HTMLElement | null {
  const fresh = Array.from(document.querySelectorAll<HTMLElement>(SEL.menuItem)).filter(
    (item) => !known.has(item) && isVisible(item) && item.getAttribute('aria-disabled') !== 'true',
  );
  const candidates = fresh.filter((item) => !REPOST_CONFIRM_RE.test(item.getAttribute('data-testid') ?? ''));
  const byLabel = candidates.find((item) =>
    QUOTE_LABEL_RE.test(`${item.getAttribute('aria-label') ?? ''} ${item.textContent ?? ''}`),
  );
  if (byLabel) return byLabel;
  // 菜单里除“转推 / 撤销转推”外只剩一项，那就是 Quote（界面语言不在上面的正则里时兜底）
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}

function findRepostButton(articleEl: HTMLElement): HTMLElement | null {
  const direct = articleEl.querySelector<HTMLElement>(SEL.repostBtn);
  if (direct) return direct;
  for (const element of articleEl.querySelectorAll<HTMLElement>('button, [role="button"]')) {
    if (REPOST_LABEL_RE.test(element.getAttribute('aria-label') ?? '')) return element;
  }
  return null;
}

/** 页面上还开着菜单项 */
function hasOpenMenu(): boolean {
  for (const item of document.querySelectorAll<HTMLElement>(SEL.menuItem)) {
    if (isVisible(item)) return true;
  }
  return false;
}

/**
 * 关掉程序点出来、却没关上的下拉菜单：先发 Esc，没关就再点一次触发按钮（它只会收起菜单，不会真的转推）。
 * 合成按键 isTrusted=false，X-Persona 自己的快捷键监听会忽略它。
 */
async function dismissMenus(trigger: HTMLElement | null): Promise<void> {
  if (!hasOpenMenu()) return;
  for (const target of [document.activeElement, document.body]) {
    if (!(target instanceof HTMLElement)) continue;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  }
  await sleep(120);
  if (!hasOpenMenu() || !trigger?.isConnected) return;
  trigger.click();
  await sleep(120);
}

/**
 * 触发推文的原生回复按钮，并轮询等待回复弹窗里的编辑器渲染完成。
 * 以 50ms 间隔轮询，最长等待 2000ms；节点就绪后立即返回。
 */
export async function openReplyEditor(
  articleEl: HTMLElement,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<HTMLElement | null> {
  const { timeoutMs = 2000, intervalMs = 50 } = options;

  // 推文本身已在某个弹窗里（详情/引用弹窗内再次触发）：复用该弹窗的编辑器
  const ownDialog = articleEl.closest<HTMLElement>(SEL.dialog);
  if (ownDialog) {
    const editor = ownDialog.querySelector<HTMLElement>(SEL.editor);
    if (editor) return editor;
  }

  const replyBtn = articleEl.querySelector<HTMLElement>(SEL.replyBtn);
  if (!replyBtn) return null;

  const known = new Set<Element>(document.querySelectorAll(SEL.editor));
  replyBtn.click();
  return waitFor(() => newEditorSince(known), timeoutMs, intervalMs);
}

/**
 * 走 X 的原生流程打开引用编辑器：点转推按钮 → 在弹出的菜单里选“Quote” → 等编辑器渲染完成。
 * 菜单没出来、没有 Quote 项（没有引用权限）或编辑器超时，都返回 null，并顺手把菜单收起来。
 */
export async function openQuoteEditor(
  articleEl: HTMLElement,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<HTMLElement | null> {
  const { timeoutMs = 2000, intervalMs = 50 } = options;
  const repostBtn = findRepostButton(articleEl);
  if (!repostBtn) return null;

  const knownItems = new Set<Element>(document.querySelectorAll(SEL.menuItem));
  repostBtn.click();
  const quoteItem = await waitFor(() => newQuoteItemSince(knownItems), timeoutMs, intervalMs);
  if (!quoteItem) {
    await dismissMenus(repostBtn);
    return null;
  }

  const knownEditors = new Set<Element>(document.querySelectorAll(SEL.editor));
  quoteItem.click();
  const editor = await waitFor(() => newEditorSince(knownEditors), timeoutMs, intervalMs);
  if (!editor) await dismissMenus(repostBtn);
  return editor;
}
