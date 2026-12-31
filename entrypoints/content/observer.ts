/**
 * 双入口注入：MutationObserver + 200ms 节流。
 *
 * X 是虚拟滚动的 SPA，推文卡片随滚动不断挂载/卸载，所以不能只扫一次。
 * 每轮扫描只做两件事：给尚未处理的 composer 图标行、推文操作栏补一个原生按钮，
 * 并顺手校正已有按钮的位置（X 重渲染后图标行 / 操作栏可能变了）。
 * 幂等性直接看 DOM（是否已存在带标记的按钮），这样即使 React 重渲染把我们的按钮
 * 从同一个容器里抹掉，下一轮也能补回来。
 */
import { resolveUiLocale } from '@/lib/i18n';
import type { PublicSettings } from '@/lib/types';
import { anchorOf, createIconButton, INJECTED_ATTR, type InjectedKind } from './buttons';
import { SEL, findComposerEditor } from './dom-utils';

export interface InjectorCallbacks {
  getSettings: () => PublicSettings;
  onComposer: (payload: { toolbar: HTMLElement; editor: HTMLTextAreaElement; button: HTMLElement }) => void;
  onTweet: (payload: { article: HTMLElement; button: HTMLElement }) => void;
}

export interface EntryInjector {
  /** 请求一轮扫描（同样受节流约束） */
  scan: () => void;
  destroy: () => void;
}

const THROTTLE_MS = 200;

/** 容器里已有的注入按钮（按钮可能嵌在图标行等更深的层级里，所以按后代查找） */
function injectedIn(container: HTMLElement, kind: InjectedKind): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[${INJECTED_ATTR}="${kind}"]`);
}

/**
 * 把按钮放到图标行的紧后面（媒体 / GIF / 表情 / 投票 / 定时 / 位置 / 话题 之后）。
 * X 的截断逻辑把图标行固定成内容宽度，往里追加会溢出到右侧“谁可回复”按钮下面；
 * 作为图标行的兄弟节点，右侧簇会自动让位。图标还没渲染出来时返回 false：这一轮先不插入。
 */
function placeComposerButton(list: HTMLElement, button: HTMLElement): boolean {
  if (!list.querySelector(SEL.iconItem)) return false;
  // X 重渲染后可能换了一个图标行节点：按钮跟着挪到新的后面
  if (button.previousElementSibling !== list) list.after(button);
  return true;
}

/** 操作栏里按钮该放的位置：点赞那一列之后（回复 / 转推 / 点赞 / ✨ / 收藏·分享），没有点赞就退回转推、回复 */
function tweetAnchor(group: HTMLElement): HTMLElement | null {
  for (const selector of [SEL.likeBtn, SEL.repostBtn, SEL.replyBtn]) {
    let node: HTMLElement | null = group.querySelector<HTMLElement>(selector);
    while (node && node.parentElement && node.parentElement !== group) node = node.parentElement;
    if (node) return node;
  }
  return group.lastElementChild as HTMLElement | null;
}

function placeTweetButton(group: HTMLElement, button: HTMLElement): void {
  const anchor = tweetAnchor(group);
  // X 重渲染后可能在后面又追加了新列：挪回点赞之后
  if (anchor && (button.parentElement !== group || button.previousElementSibling !== anchor)) anchor.after(button);
}

function bindButton(
  button: HTMLButtonElement,
  onClick: (anchor: HTMLElement) => void,
): void {
  // 阻止 mousedown 默认行为：点击按钮时不抢走编辑器焦点，草稿光标位置得以保留
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    // 不让点击冒泡到 X 的 React 根节点，避免被当成“点开了这条推文”
    event.stopPropagation();
    onClick(anchorOf(button));
  });
}

export function startEntryInjector(callbacks: InjectorCallbacks): EntryInjector {
  let timer: number | null = null;
  let lastRun = 0;
  let dirty = false;
  let destroyed = false;

  const scan = (): void => {
    const settings = callbacks.getSettings();
    const locale = resolveUiLocale(settings.uiLang);

    // 入口 A：发帖 / 回复框的图标行
    if (settings.enableComposerBtn) {
      for (const composer of document.querySelectorAll<HTMLElement>(SEL.composer)) {
        const existing = injectedIn(composer, 'composer');
        const list = composer.querySelector<HTMLElement>(SEL.iconList);
        if (existing) {
          if (list) placeComposerButton(list, existing);
          continue;
        }
        // 图标行还没渲染出来：这一轮先不插入
        if (!list) continue;
        const editor = findComposerEditor(composer);
        if (!editor) continue;
        const button = createIconButton('composer', locale);
        bindButton(button, () => {
          // 编辑器节点可能在重渲染后被替换，点击时现取
          const current = findComposerEditor(composer);
          if (current) callbacks.onComposer({ toolbar: list, editor: current, button });
        });
        placeComposerButton(list, button);
      }
    }

    // 入口 B：信息流推文操作栏（被引用的卡片没有操作栏，自然不会命中）
    if (settings.enableTweetBtn) {
      for (const group of document.querySelectorAll<HTMLElement>(SEL.counts)) {
        const article = group.closest<HTMLElement>(SEL.tweet);
        if (!article) continue;
        const existing = injectedIn(group, 'tweet');
        if (existing) {
          placeTweetButton(group, existing);
          continue;
        }
        const button = createIconButton('tweet', locale);
        bindButton(button, () => {
          // 虚拟滚动可能已经卸载了卡片，点击时确认仍在文档里
          const current = group.closest<HTMLElement>(SEL.tweet);
          if (current) callbacks.onTweet({ article: current, button });
        });
        placeTweetButton(group, button);
      }
    }
  };

  const run = (): void => {
    timer = null;
    lastRun = performance.now();
    if (!dirty || destroyed) return;
    dirty = false;
    scan();
  };

  // 前沿 + 后沿节流：节流窗口已过则立即扫；窗口内的变更合并成窗口末尾的一次
  const schedule = (): void => {
    if (destroyed) return;
    dirty = true;
    const wait = THROTTLE_MS - (performance.now() - lastRun);
    if (wait <= 0) {
      run();
      return;
    }
    if (timer === null) timer = window.setTimeout(run, wait);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });

  scan();

  return {
    scan: schedule,
    destroy: () => {
      destroyed = true;
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    },
  };
}
