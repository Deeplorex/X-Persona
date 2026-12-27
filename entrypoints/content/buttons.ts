/**
 * 注入到 X 页面（light DOM）的原生按钮。
 *
 * 为了不拖慢虚拟滚动，这里只创建纯 DOM 的 `<button>`（内联 SVG），
 * 不在每条推文下挂 React root。基础外观用内联样式（`all: unset` 抵消 X 的全局 button 规则），
 * Hover 光晕等伪类状态走一份极小的 class 样式表。
 */
import { getMessages } from '@/lib/i18n';
import { THEME_TOKENS } from '@/lib/theme';
import type { UiLocale, XTheme } from '@/lib/types';
import { iconMarkup } from './icons';

export type InjectedKind = 'composer' | 'tweet';

/** 按钮上的标记：值即按钮种类，同时用于去重判断 */
export const INJECTED_ATTR = 'data-xpersona-injected';
/** 注入到页面的那份小样式表的标记 */
export const STYLES_ATTR = 'data-xpersona-styles';
const BTN_CLASS = 'xpersona-btn';
/** 推文按钮里包着图标的圆形光晕；hover 高亮落在它上面 */
const HALO_CLASS = 'xpersona-btn__halo';

/**
 * 尺寸规格：发帖工具栏 34×34 / 图标 19px / 线宽 1.9；
 * 信息流按钮的光晕 34.75×34.75 / 图标 18px / 线宽 1.8。
 */
export const BUTTON_SPEC: Record<InjectedKind, { size: number; icon: number; strokeWidth: number }> = {
  composer: { size: 34, icon: 19, strokeWidth: 1.9 },
  tweet: { size: 34.75, icon: 18, strokeWidth: 1.8 },
};

function labelFor(kind: InjectedKind, locale: UiLocale): string {
  return getMessages(locale).buttons[kind];
}

/** 语言切换后原地刷新已注入按钮的 title / aria-label */
export function updateInjectedButtonLabels(locale: UiLocale): void {
  for (const kind of ['composer', 'tweet'] as const) {
    const label = labelFor(kind, locale);
    for (const button of selectInjectedButtons(kind)) {
      button.setAttribute('aria-label', label);
      button.title = label;
    }
  }
}

function lightDomCss(theme: XTheme): string {
  const muted = THEME_TOKENS[theme].textMuted;
  return [
    `:root{--xpersona-text-muted:${muted};}`,
    // 按钮内联的 all:unset 会把这里的 transition 也重置成 0s，所以要 !important；颜色和光晕才都是 X 同款 0.2s 渐变
    `.${BTN_CLASS},.${HALO_CLASS}{box-sizing:border-box;-webkit-tap-highlight-color:transparent;transition:background-color .2s ease,color .2s ease!important;}`,
    `.${BTN_CLASS} svg{display:block;pointer-events:none;}`,
    `.${BTN_CLASS}--composer:hover,.${BTN_CLASS}--composer:focus-visible{background-color:rgba(29,155,240,.1)!important;outline:none;}`,
    `.${BTN_CLASS}--tweet{color:var(--xpersona-text-muted,#71767B)!important;outline:none;}`,
    `.${BTN_CLASS}--tweet:hover .${HALO_CLASS},.${BTN_CLASS}--tweet:focus-visible .${HALO_CLASS}{background-color:rgba(29,155,240,.1)!important;}`,
    `.${BTN_CLASS}--tweet:hover,.${BTN_CLASS}--tweet:focus-visible{color:#1D9BF0!important;}`,
  ].join('\n');
}

let styleEl: HTMLStyleElement | null = null;

/** 注入（或更新）light DOM 样式表；带当前主题的 muted 文本色 */
export function ensureLightDomStyles(theme: XTheme): void {
  if (!styleEl || !styleEl.isConnected) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLES_ATTR, '1');
    (document.head ?? document.documentElement).appendChild(styleEl);
  }
  styleEl.textContent = lightDomCss(theme);
}

/**
 * 创建注入用的原生按钮。
 *
 * 发帖工具栏按钮是一个 34×34 的圆，和旁边的图标一样。
 * 推文操作栏按钮则不设固定宽高，而是充当操作栏里的“一列”：和回复 / 转发 / 点赞一样平分宽度、
 * 撑满行高（时间线 20px、详情页 47px），图标靠右垂直居中，且不改变行高。写死 34.75px 会被 flex
 * 顶部对齐，在详情页里比其它图标高出一截，还会紧贴在只有 20px 宽的分享列后面。
 */
export function createIconButton(kind: InjectedKind, locale: UiLocale = 'zh'): HTMLButtonElement {
  const spec = BUTTON_SPEC[kind];
  const label = labelFor(kind, locale);
  const button = document.createElement('button');
  const { style } = button;

  button.type = 'button';
  button.className = `${BTN_CLASS} ${BTN_CLASS}--${kind}`;
  button.setAttribute(INJECTED_ATTR, kind);
  button.tabIndex = -1;
  button.setAttribute('aria-label', label);
  button.title = label;

  // all: unset 抹掉 X 的全局 button 规则，再按 X 原生图标按钮的规格摆回去
  style.all = 'unset';
  style.boxSizing = 'border-box';
  style.display = 'flex';
  style.alignItems = 'center';
  style.justifyContent = 'center';
  style.cursor = 'pointer';

  if (kind === 'composer') {
    style.width = `${spec.size}px`;
    style.height = `${spec.size}px`;
    style.borderRadius = '50%';
    style.flex = '0 0 auto';
    // X 的图标行是 align-items:stretch、每项 36px；固定高度的按钮要自己居中，否则比原生图标高 1px
    style.alignSelf = 'center';
    style.color = '#1D9BF0';
    button.innerHTML = iconMarkup('sparkles', spec.icon, spec.strokeWidth);
    return button;
  }

  style.flex = '1 1 0';
  style.minWidth = '0';
  style.alignSelf = 'stretch';
  style.position = 'relative';
  const halo = document.createElement('span');
  halo.className = HALO_CLASS;
  // 光晕脱离文档流，贴着这一列的行尾垂直居中。时间线原生行高只有 20px，光晕放在文档流里
  // 会把整行撑到 34.75px，每条推文都跟着变高一截；X 原生图标同样是固定行高 + 溢出显示的。
  Object.assign(halo.style, {
    position: 'absolute',
    insetInlineEnd: '0',
    top: '50%',
    transform: 'translateY(-50%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: `${spec.size}px`,
    height: `${spec.size}px`,
    borderRadius: '50%',
  } as Partial<CSSStyleDeclaration>);
  halo.innerHTML = iconMarkup('replySpark', spec.icon, spec.strokeWidth);
  button.appendChild(halo);
  return button;
}

/** 浮窗定位用的锚点：图标本身所在的元素（推文按钮整列都很宽，不适合当锚点） */
export function anchorOf(button: HTMLElement): HTMLElement {
  return button.querySelector<HTMLElement>(`.${HALO_CLASS}`) ?? button;
}

/** 移除已注入的按钮；返回移除数量 */
export function removeInjectedButtons(kind?: InjectedKind): number {
  const selector = kind ? `[${INJECTED_ATTR}="${kind}"]` : `[${INJECTED_ATTR}]`;
  const nodes = document.querySelectorAll(selector);
  nodes.forEach((node) => node.remove());
  return nodes.length;
}

/** 选中指定种类的全部按钮 */
export function selectInjectedButtons(kind: InjectedKind): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(`[${INJECTED_ATTR}="${kind}"]`));
}
