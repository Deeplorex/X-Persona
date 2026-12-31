/**
 * X 原生三态主题 Token（规格 §3.1）与主题识别。
 *
 * 这里是颜色的唯一来源：浮窗（Shadow DOM）与配置页的 CSS 变量都由本文件生成，
 * 注入到 X 页面里的原生按钮也从这里取色。
 */
import type { XTheme } from './types';

export interface XThemeTokens {
  popoverBg: string;
  border: string;
  text: string;
  textMuted: string;
  hover: string;
  pillBg: string;
  pillActiveBg: string;
  pillActiveText: string;
  accent: string;
  danger: string;
  /** 浮窗阴影：深色模式用白色辉光，浅色模式用蓝灰，是 X 原生层级感的核心 */
  shadow: string;
}

const DARK_SHADOW =
  'rgba(255, 255, 255, 0.2) 0px 0px 15px, rgba(255, 255, 255, 0.15) 0px 0px 3px 1px';
const LIGHT_SHADOW =
  'rgba(101, 119, 134, 0.2) 0px 0px 15px, rgba(101, 119, 134, 0.15) 0px 0px 3px 1px';

export const X_ACCENT = '#1D9BF0';
export const X_DANGER = '#F4212E';
export const X_HOVER_GLOW = 'rgba(29, 155, 240, 0.1)';

export const THEME_TOKENS: Record<XTheme, XThemeTokens> = {
  'lights-out': {
    popoverBg: '#000000',
    border: '#2F3336',
    text: '#E7E9EA',
    textMuted: '#71767B',
    hover: 'rgba(255, 255, 255, 0.03)',
    pillBg: '#16181C',
    pillActiveBg: '#EFF3F4',
    pillActiveText: '#0F1419',
    accent: X_ACCENT,
    danger: X_DANGER,
    shadow: DARK_SHADOW,
  },
  dim: {
    popoverBg: '#15202B',
    border: '#38444D',
    text: '#F7F9F9',
    textMuted: '#8B98A5',
    hover: 'rgba(255, 255, 255, 0.03)',
    pillBg: '#1E2732',
    pillActiveBg: '#EFF3F4',
    pillActiveText: '#0F1419',
    accent: X_ACCENT,
    danger: X_DANGER,
    shadow: DARK_SHADOW,
  },
  default: {
    popoverBg: '#FFFFFF',
    border: '#EFF3F4',
    text: '#0F1419',
    textMuted: '#536471',
    hover: '#F7F9F9',
    pillBg: '#EFF3F4',
    pillActiveBg: '#0F1419',
    pillActiveText: '#FFFFFF',
    accent: X_ACCENT,
    danger: X_DANGER,
    shadow: LIGHT_SHADOW,
  },
};

/** 把一组 token 输出为 CSS 自定义属性声明 */
export function themeDeclarations(theme: XTheme): string {
  const t = THEME_TOKENS[theme];
  return [
    `--x-popover-bg:${t.popoverBg}`,
    `--x-border:${t.border}`,
    `--x-text:${t.text}`,
    `--x-text-muted:${t.textMuted}`,
    `--x-hover:${t.hover}`,
    `--x-pill-bg:${t.pillBg}`,
    `--x-pill-active-bg:${t.pillActiveBg}`,
    `--x-pill-active-text:${t.pillActiveText}`,
    `--x-accent:${t.accent}`,
    `--x-danger:${t.danger}`,
    `--x-popover-shadow:${t.shadow}`,
  ].join(';');
}

/** Shadow DOM 宿主上的主题变量：`:host([data-xp-theme="…"])`，深色两态同时声明 color-scheme 供滚动条/表单控件使用 */
export function shadowHostThemeCss(): string {
  const variables = (Object.keys(THEME_TOKENS) as XTheme[])
    .map((theme) => `:host([data-xp-theme="${theme}"]){${themeDeclarations(theme)}}`)
    .join('\n');
  const dark = `:host([data-xp-theme="lights-out"]),:host([data-xp-theme="dim"]){color-scheme:dark;}`;
  return `${variables}\n${dark}`;
}

/** 配置页：默认浅色，系统深色偏好时使用 Dim */
export function optionsPageThemeCss(): string {
  return [
    `:root{${themeDeclarations('default')};color-scheme:light}`,
    `@media (prefers-color-scheme: dark){:root{${themeDeclarations('dim')};color-scheme:dark}}`,
  ].join('\n');
}

const RGB_RE = /rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/i;

/** 解析 `rgb(21, 32, 43)` / `rgb(21 32 43)` / `rgba(...)`，失败返回 null */export function parseRgb(color: string | null | undefined): [number, number, number] | null {
  if (!color) return null;
  const m = RGB_RE.exec(color);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * 根据 body 背景色映射 X 主题：
 * rgb(0,0,0) → lights-out；rgb(21,32,43) → dim；其余 → default。
 * 颜色过渡动画会产生中间值，因此留 3 个色阶的容差。
 */
export function detectTheme(backgroundColor: string | null | undefined): XTheme {
  const rgb = parseRgb(backgroundColor);
  if (!rgb) return 'default';
  if (rgb.every((c) => c <= 3)) return 'lights-out';
  const [r, g, b] = rgb;
  if (Math.abs(r - 21) <= 3 && Math.abs(g - 32) <= 3 && Math.abs(b - 43) <= 3) return 'dim';
  return 'default';
}

/**
 * 新版 X 把当前主题写在 `<html data-theme>`，只有 Light / Dark 两档（没有 Dim），
 * “跟随系统”时该属性会随系统深浅色翻转。dark 是纯黑底，对应旧版的 lights-out。
 * 取值不认识时返回 null，交给调用方回退到背景色识别。
 */
export function themeFromDataTheme(value: string | null | undefined): XTheme | null {
  if (value === 'dark') return 'lights-out';
  if (value === 'light') return 'default';
  return null;
}
