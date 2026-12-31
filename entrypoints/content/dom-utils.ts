/**
 * X 页面 DOM 工具：选择器常量、上下文抓取、textarea 写入、自动回复 / 引用。
 *
 * X 会不定期改版，所有选择器集中在 `SEL`。2025 末 X 换掉了 React + Draft.js 的旧前端：
 * 新版不再输出 data-testid，改用 data-* 语义标记（data-composer / data-engagement-action …）
 * 与 React useId() 拼出来的语义后缀（`-text` / `-counts`）；发帖框也从 Draft.js 换成了原生 textarea。
 */
import type { TweetContext } from '@/lib/types';

export const SEL = {
  /** 发帖框根：首页内联框、回复 / 引用弹窗、详情页内联回复框都带这个标记（值目前为 "v1"） */
  composer: '[data-composer]',
  /** 发帖框编辑器：新版 X 是原生 textarea */
  editor: '[data-composer] textarea',
  /** 工具栏图标行：每个图标包在 data-truncated-item 里，窄屏时溢出的收进“更多” */
  iconList: '[data-truncated-list]',
  iconItem: '[data-truncated-item]',
  /** 推文卡片；被引用的推文也是 article，但没有操作栏 */
  tweet: 'article',
  /** 正文节点：React useId() + 语义后缀。详情页的主推文没有这组 id */
  tweetText: '[id$="-text"]',
  /** 操作栏：带计数 aria-label 的 role=group */
  counts: '[role="group"][id$="-counts"]',
  /** 操作栏里的动作包装（reply / retweet / like / bookmark / share），真正可点的是里面的 button */
  action: '[data-engagement-action]',
  replyBtn: '[data-engagement-action="reply"] button',
  repostBtn: '[data-engagement-action="retweet"] button',
  likeBtn: '[data-engagement-action="like"]',
  menuItem: '[role="menuitem"]',
  dialog: '[role="dialog"]',
} as const;

/** 转推菜单里的确认项（新版没有 testid，按文案认）；剩下的那一项就是“Quote” */
const REPOST_CONFIRM_LABEL_RE =
  /^(?:undo\s+)?(?:repost|retweet|转推|轉推|转发|轉發|リポスト|リツイート|ретвит|повторить|repostear|리포스트|리트윗)(?![A-Za-z0-9_])/i;
/** “Quote”菜单项的文案随界面语言变化，按常见语言的写法认 */
const QUOTE_LABEL_RE = /quote|引用|引述|인용|цитир|cit(?:ar|a\b|are|er)|zitieren/i;
const STATUS_PATH_RE = /\/status(?:es)?\/\d+/i;

/** X 的内置路由；抓 handle 时用来排除 `/home`、`/explore` 这类非用户主页链接 */
const RESERVED_PATH_RE =
  /^(?:home|explore|notifications|messages|i|settings|compose|search|login|logout|signup|tos|privacy|about|jobs|download)$/i;

// handle 最长 15 位；后面若还是 handle 字符，说明这串 @ 后面并不是一个 handle
const HANDLE_RE = /@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/;
/** 整段文本就是一个 @handle（弹窗里“Replying to @xxx” 的那一格） */
const HANDLE_ONLY_RE = /^@([A-Za-z0-9_]{1,15})$/;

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

export function isRepostConfirmLabel(label: string): boolean {
  return REPOST_CONFIRM_LABEL_RE.test(label.trim());
}

export function isQuoteLabel(label: string): boolean {
  return QUOTE_LABEL_RE.test(label);
}

function normalizeText(text: string): string {
  return text.replace(/\u00A0/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// 编辑器（原生 textarea）
// ---------------------------------------------------------------------------

/** 是不是发帖框里的编辑器 */
export function isEditor(element: Element | null): element is HTMLTextAreaElement {
  return element instanceof HTMLTextAreaElement && element.closest(SEL.composer) !== null;
}

function toTextarea(element: Element | null): HTMLTextAreaElement | null {
  return isEditor(element) ? element : null;
}

/** 读取编辑器纯文本 */
export function readEditorText(editor: HTMLElement): string {
  return toTextarea(editor)?.value ?? '';
}

/** 当前聚焦的发帖框编辑器（快捷键入口用） */
export function getActiveEditor(): HTMLTextAreaElement | null {
  return toTextarea(document.activeElement);
}

/** 发帖框里的编辑器 */
export function findComposerEditor(composer: HTMLElement): HTMLTextAreaElement | null {
  return composer.matches(SEL.composer) ? composer.querySelector<HTMLTextAreaElement>('textarea') : null;
}

function execCommand(command: string, value?: string): boolean {
  try {
    return document.execCommand(command, false, value);
  } catch {
    return false;
  }
}

/** 走原生 setter + input 事件写入；返回 React 是否接受了这次输入（DOM 值没有被同步回滚） */
function writeViaInput(textarea: HTMLTextAreaElement, text: string): boolean {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (setter) setter.call(textarea, text);
  else textarea.value = text;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  return textarea.value === text;
}

/**
 * 把文本写进发帖框并替换全部内容。
 *
 * 新版 X 的编辑器是 React 受控的原生 textarea：直接改 `.value` 会被 React 的值追踪忽略，
 * 所以走原型上的 setter 绕过追踪，再派发冒泡的 `input` 事件，React 就会当成用户输入同步进状态。
 * React 对 input 事件是同步处理的：没接受的话会当场把 DOM 值回滚，所以派发后立刻比对即可，
 * 不做延迟校验（否则用户在这期间改了内容会被误判成写入失败而被覆盖）。
 * 没生效时退回 `execCommand('insertText')`（触发可信的 input 事件）。
 */
export function insertTextIntoEditor(editor: HTMLElement, text: string): boolean {
  const textarea = toTextarea(editor);
  if (!textarea || !textarea.isConnected || !text) return false;
  textarea.focus({ preventScroll: true });

  if (writeViaInput(textarea, text)) {
    // 光标落到末尾，和用户粘贴完一致
    textarea.setSelectionRange(text.length, text.length);
    return true;
  }
  textarea.select();
  return execCommand('insertText', text) && textarea.value === text;
}

// ---------------------------------------------------------------------------
// 上下文抓取
// ---------------------------------------------------------------------------

/** 元素自己的文本（只算直接文本子节点），不含子元素里的文字 */
function ownText(el: HTMLElement): string {
  let text = '';
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? '';
  }
  return normalizeText(text);
}

/** scope 自己的正文节点（不含被引用卡片的） */
function ownTextElement(scope: HTMLElement): HTMLElement | null {
  for (const el of scope.querySelectorAll<HTMLElement>(SEL.tweetText)) {
    const owner = el.closest<HTMLElement>(SEL.tweet);
    if (owner === scope || owner === null) return el;
  }
  return null;
}

/**
 * 推文正文：优先取带 `-text` 后缀的正文节点；
 * 详情页主推文和弹窗里的原帖副本没有这组 id，退回容器里直接文本最长的那一块
 * （正文节点里可能还嵌着图片、链接，不能按“叶子节点”算）。排除被引用卡片里的内容。
 */
export function tweetTextOf(scope: HTMLElement): string {
  const textEl = ownTextElement(scope);
  if (textEl) return normalizeText(textEl.textContent ?? '');
  const owner = scope.matches(SEL.tweet) ? scope : null;
  let best = '';
  for (const el of scope.querySelectorAll<HTMLElement>('span, div, p')) {
    if (el.closest<HTMLElement>(SEL.tweet) !== owner) continue;
    const text = ownText(el);
    if (text.length > best.length) best = text;
  }
  return best;
}

/** 从卡片里的用户主页链接抓 handle（`/handle` 或 `/handle/with_replies`），排除被引用卡片的 */
function extractHandleFromLinks(scope: HTMLElement): string | null {
  const isArticle = scope.matches(SEL.tweet);
  for (const anchor of scope.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const match = /^\/([A-Za-z0-9_]{1,15})(?:\/with_replies)?\/?$/.exec(anchor.getAttribute('href') ?? '');
    const handle = match?.[1];
    if (!handle || RESERVED_PATH_RE.test(handle)) continue;
    const owner = anchor.closest<HTMLElement>(SEL.tweet);
    if (isArticle ? owner === scope : owner === null) return handle;
  }
  return null;
}

/** 弹窗里“Replying to @xxx”那一格；没有时退回第一个 @handle */
function replyingToHandle(container: HTMLElement): string | null {
  for (const span of container.querySelectorAll<HTMLElement>('span')) {
    const handle = HANDLE_ONLY_RE.exec((span.textContent ?? '').trim())?.[1];
    if (handle) return handle;
  }
  return null;
}

/** 抓取推文正文与作者 handle（入口 B 的上下文采集） */
export function collectTweetContext(articleEl: HTMLElement): TweetContext {
  return {
    authorHandle: extractHandleFromLinks(articleEl) ?? '',
    tweetText: tweetTextOf(articleEl),
    articleEl,
  };
}

/** 弹窗里的原帖副本：X 把它渲染成平铺的 div，没有链接，只能从“Replying to @xxx”抓 handle */
function contextFromDialogCopy(dialog: HTMLElement): TweetContext {
  return {
    authorHandle: replyingToHandle(dialog) ?? extractHandleFromLinks(dialog) ?? '',
    tweetText: tweetTextOf(dialog),
    articleEl: dialog,
  };
}

/** 详情页的主推文：卡片里带着指向当前地址的链接；回复里也可能有这种链接，但主推文排在最前 */
function mainStatusArticle(): HTMLElement | null {
  const path = location.pathname.replace(/\/+$/, '');
  const articles = document.querySelectorAll<HTMLElement>(`main ${SEL.tweet}`);
  for (const article of articles) {
    for (const anchor of article.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if ((anchor.getAttribute('href') ?? '').replace(/\/+$/, '') === path) return article;
    }
  }
  // 主推文没有指向自己的链接时：它是页面上第一张没有操作栏计数的卡片
  return (
    Array.from(articles).find(
      (article) => article.querySelector(SEL.replyBtn) && !article.querySelector(SEL.counts),
    ) ?? null
  );
}

/**
 * 编辑器若是回复框，找出它回复的那条推文：用来按对方语种挑人设。
 * - 回复 / 引用弹窗：弹窗里有原帖副本和“Replying to @xxx”；
 * - 推文详情页：页面上的编辑器都是对主推文的回复。
 * 普通发帖框返回 null。
 */
export function findReplyContext(editor: HTMLElement): TweetContext | null {
  const dialog = editor.closest<HTMLElement>(SEL.dialog);
  if (dialog) return contextFromDialogCopy(dialog);
  if (!STATUS_PATH_RE.test(location.pathname)) return null;
  const main = mainStatusArticle();
  return main ? collectTweetContext(main) : null;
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

function visibleEditors(): HTMLTextAreaElement[] {
  return Array.from(document.querySelectorAll<HTMLTextAreaElement>(SEL.editor)).filter(isVisible);
}

/** 点击之前先记下已有的编辑器，之后新出现的可见编辑器就是刚打开的那个 */
function newEditorSince(known: Set<Element>): HTMLTextAreaElement | null {
  return visibleEditors().find((editor) => !known.has(editor)) ?? null;
}

/** 点击之前先记下已有的菜单项，之后新出现的里面找“Quote” */
function newQuoteItemSince(known: Set<Element>): HTMLElement | null {
  const fresh = Array.from(document.querySelectorAll<HTMLElement>(SEL.menuItem)).filter(
    (item) => !known.has(item) && isVisible(item) && item.getAttribute('aria-disabled') !== 'true',
  );
  const candidates = fresh.filter((item) => !isRepostConfirmLabel(item.textContent ?? ''));
  const byLabel = candidates.find((item) =>
    isQuoteLabel(`${item.getAttribute('aria-label') ?? ''} ${item.textContent ?? ''}`),
  );
  if (byLabel) return byLabel;
  // 菜单里除“转推 / 撤销转推”外只剩一项，那就是 Quote（界面语言不在上面的正则里时兜底）
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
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
): Promise<HTMLTextAreaElement | null> {
  const { timeoutMs = 2000, intervalMs = 50 } = options;

  // 推文本身已在某个弹窗里（详情 / 引用弹窗内再次触发）：复用该弹窗的编辑器
  const ownDialog = articleEl.closest<HTMLElement>(SEL.dialog);
  const own = ownDialog?.querySelector<HTMLTextAreaElement>('textarea');
  if (own) return own;

  const replyBtn = articleEl.querySelector<HTMLElement>(SEL.replyBtn);
  if (!replyBtn) return null;

  const known = new Set<Element>(visibleEditors());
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
): Promise<HTMLTextAreaElement | null> {
  const { timeoutMs = 2000, intervalMs = 50 } = options;
  const repostBtn = articleEl.querySelector<HTMLElement>(SEL.repostBtn);
  if (!repostBtn) return null;

  const knownItems = new Set<Element>(document.querySelectorAll(SEL.menuItem));
  repostBtn.click();
  const quoteItem = await waitFor(() => newQuoteItemSince(knownItems), timeoutMs, intervalMs);
  if (!quoteItem) {
    await dismissMenus(repostBtn);
    return null;
  }

  const known = new Set<Element>(visibleEditors());
  quoteItem.click();
  const editor = await waitFor(() => newEditorSince(known), timeoutMs, intervalMs);
  if (!editor) await dismissMenus(repostBtn);
  return editor;
}
