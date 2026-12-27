/**
 * 双入口注入：MutationObserver + 200ms 节流。
 *
 * X 是虚拟滚动的 SPA，推文卡片随滚动不断挂载/卸载，所以不能只扫一次。
 * 每轮扫描只做两件事：给尚未处理的 composer 工具栏、推文操作栏补一个原生按钮，
 * 并顺手校正已有按钮的位置（X 重渲染后图标行可能变了）。
 * 幂等性直接看 DOM（是否已存在带标记的按钮），这样即使 React 重渲染把我们的按钮
 * 从同一个容器里抹掉，下一轮也能补回来。
 */
import { resolveUiLocale } from '@/lib/i18n';
import type { PublicSettings } from '@/lib/types';
import { anchorOf, createIconButton, INJECTED_ATTR, type InjectedKind } from './buttons';
import { SEL, findComposerEditor } from './dom-utils';

export interface InjectorCallbacks {
  getSettings: () => PublicSettings;
  onComposer: (payload: { toolbar: HTMLElement; editor: HTMLElement; button: HTMLElement }) => void;
  onTweet: (payload: { article: HTMLElement; button: HTMLElement }) => void;
}

export interface EntryInjector {
  /** 请求一轮扫描（同样受节流约束） */
  scan: () => void;
  destroy: () => void;
}

const THROTTLE_MS = 200;

/** 只有带着这些操作按钮的 role=group 才是推文操作栏（媒体轮播等容器也可能有 role=group） */
const ACTION_BTN_SEL = '[data-testid="reply"], [data-testid="retweet"], [data-testid="like"]';

/**
 * 发帖工具栏里各图标的 data-testid。X 改过名（gifButton → gifSearchButton、
 * pollButton → createPollButton，媒体按钮现在没有 testid），新旧都列上，再带上图标行容器本身。
 */
const COMPOSER_ICON_SEL = [
  '[data-testid="ScrollSnap-List"]',
  '[data-testid="addButton"]',
  '[data-testid="gifSearchButton"]',
  '[data-testid="gifButton"]',
  '[data-testid="createPollButton"]',
  '[data-testid="pollButton"]',
  '[data-testid="emojiButton"]',
  '[data-testid="scheduleOption"]',
  '[data-testid="geoButton"]',
  '[data-testid="contentDisclosureButton"]',
].join(', ');

/** 容器里已有的注入按钮（按钮可能嵌在图标行等更深的层级里，所以按后代查找） */
function injectedIn(container: HTMLElement, kind: InjectedKind): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[${INJECTED_ATTR}="${kind}"]`);
}

/** 图标行的容器：首尾两个已知图标最近的公共祖先 */
function commonAncestor(a: HTMLElement, b: HTMLElement, fallback: HTMLElement): HTMLElement {
  let node: HTMLElement | null = a;
  while (node && !node.contains(b)) node = node.parentElement;
  return node ?? fallback;
}

/** 图标行里不算图标的东西：我们自己注入的按钮，以及 ScrollSnap 列表左右两侧的滚动箭头 */
const NOT_ICON_SEL = `[${INJECTED_ATTR}], [data-testid="ScrollSnap-prevButtonWrapper"], [data-testid="ScrollSnap-nextButtonWrapper"]`;

/**
 * 图标行容器里最后一个原生图标（按文档顺序）。带已知 testid 的节点，或者内含 svg 的按钮都算；
 * 我们自己注入的按钮要排除掉，否则它自己就是“最后一个”，挪位逻辑等于原地不动。
 */
function lastNativeIcon(list: HTMLElement): HTMLElement | null {
  const nodes = Array.from(list.querySelectorAll<HTMLElement>(`${COMPOSER_ICON_SEL}, button, [role="button"]`));
  const icons = nodes.filter(
    (el): el is HTMLElement =>
      el !== list && el.closest(NOT_ICON_SEL) === null && (el.matches(COMPOSER_ICON_SEL) || el.querySelector('svg') !== null),
  );
  return icons.at(-1) ?? null;
}

/**
 * 工具栏图标行的末尾在哪：返回「图标行容器」和「最后一个图标所在的直接子项」。
 * 旧版 X 是图标组里一排按钮；新版把每个图标包在一层容器里再放进可横向滚动的 ScrollSnap-List。
 * 两种结构都能定位，不依赖某一个具体图标。找不到图标时返回 null。
 */
function composerIconAnchor(toolbar: HTMLElement): { list: HTMLElement; lastItem: HTMLElement } | null {
  const known = Array.from(toolbar.querySelectorAll<HTMLElement>(COMPOSER_ICON_SEL)).filter((el) => el.closest(NOT_ICON_SEL) === null);
  const first = known[0];
  if (!first) return null;
  const last = known.at(-1) ?? first;
  // 只认出一个图标时公共祖先就是它自己，往上取一层才是图标行
  const list = first === last ? (first.parentElement ?? toolbar) : commonAncestor(first, last, toolbar);
  const icon = lastNativeIcon(list);
  if (!icon) return null;
  // 图标可能还包着几层（新版是 div[role=presentation] > div > button），上溯到容器的直接子项
  let item: HTMLElement = icon;
  while (item.parentElement && item.parentElement !== list && item !== list) item = item.parentElement;
  return { list, lastItem: item };
}

/**
 * 把按钮放到工具栏图标行的最后（媒体 / GIF / 投票 / 表情 / 定时 / 位置 / 话题 之后）。
 * 图标还没渲染出来时返回 false：这一轮先不插入，免得落到工具栏最左边。
 */
function placeComposerButton(toolbar: HTMLElement, button: HTMLElement): boolean {
  const anchor = composerIconAnchor(toolbar);
  if (!anchor) return false;
  if (button.parentElement !== anchor.list || button.previousElementSibling !== anchor.lastItem) {
    anchor.lastItem.after(button);
  }
  return true;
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

    // 入口 A：发帖 / 回复框工具栏
    if (settings.enableComposerBtn) {
      for (const toolbar of document.querySelectorAll<HTMLElement>(SEL.toolBar)) {
        const existing = injectedIn(toolbar, 'composer');
        if (existing) {
          // 窗口变窄、新增图标之后图标行会重排：位置不对就挪回末尾
          placeComposerButton(toolbar, existing);
          continue;
        }
        const editor = findComposerEditor(toolbar);
        if (!editor) continue;
        const button = createIconButton('composer', locale);
        bindButton(button, () => {
          // 编辑器节点可能在重渲染后被替换，点击时现取
          const current = findComposerEditor(toolbar);
          if (current) callbacks.onComposer({ toolbar, editor: current, button });
        });
        if (!placeComposerButton(toolbar, button)) continue;
      }
    }

    // 入口 B：信息流推文操作栏
    if (settings.enableTweetBtn) {
      for (const group of document.querySelectorAll<HTMLElement>(SEL.group)) {
        if (!group.querySelector(ACTION_BTN_SEL)) continue;
        const article = group.closest<HTMLElement>(SEL.tweet);
        if (!article) continue;
        // 假如 X 把操作栏做成嵌套的 role=group，只往最外层放，一条操作栏一个按钮
        const outer = group.parentElement?.closest<HTMLElement>(SEL.group);
        if (outer && article.contains(outer)) continue;

        const existing = group.querySelector<HTMLElement>(`[${INJECTED_ATTR}="tweet"]`);
        if (existing) {
          // X 重渲染后可能在后面又追加了新列：挪回末尾
          if (group.lastElementChild !== existing) group.appendChild(existing);
          continue;
        }
        const button = createIconButton('tweet', locale);
        bindButton(button, () => {
          // 虚拟滚动可能已经卸载了卡片，点击时确认仍在文档里
          const current = group.closest<HTMLElement>(SEL.tweet);
          if (current) callbacks.onTweet({ article: current, button });
        });
        group.appendChild(button);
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
