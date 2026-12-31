import { describe, expect, it } from 'vitest';
import {
  detectTheme,
  optionsPageThemeCss,
  parseRgb,
  shadowHostThemeCss,
  THEME_TOKENS,
  themeDeclarations,
  themeFromDataTheme,
} from '@/lib/theme';

describe('themeFromDataTheme（新版 <html data-theme>：只有 Light / Dark 两档）', () => {
  it.each([
    ['dark', 'lights-out'],
    ['light', 'default'],
    // 取值不认识或属性缺失：返回 null，交给背景色识别兜底
    ['dim', null],
    ['', null],
    [null, null],
    [undefined, null],
  ])('%s → %s', (value, expected) => {
    expect(themeFromDataTheme(value)).toBe(expected);
  });
});

describe('detectTheme（body 背景色 → X 三态主题）', () => {
  it.each([
    ['rgb(0, 0, 0)', 'lights-out'],
    ['rgb(21, 32, 43)', 'dim'],
    ['rgb(255, 255, 255)', 'default'],
    // 空格写法 / rgba / 过渡色容差
    ['rgb(21 32 43)', 'dim'],
    ['rgba(21, 32, 43, 1)', 'dim'],
    ['rgb(2, 2, 2)', 'lights-out'],
    ['rgb(23, 33, 44)', 'dim'],
    // 其他颜色一律浅色
    ['rgb(21, 32, 60)', 'default'],
    ['rgb(240, 242, 245)', 'default'],
    ['', 'default'],
    [null, 'default'],
    [undefined, 'default'],
    ['transparent', 'default'],
  ])('%s → %s', (color, expected) => {
    expect(detectTheme(color)).toBe(expected);
  });

  it('parseRgb', () => {
    expect(parseRgb('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(parseRgb('rgb(1 2 3 / 50%)')).toEqual([1, 2, 3]);
    expect(parseRgb('#fff')).toBeNull();
  });
});

describe('主题 Token（规格 §3.1）', () => {
  it('三态取值与规格表格一致', () => {
    expect(THEME_TOKENS['lights-out']).toMatchObject({
      popoverBg: '#000000',
      border: '#2F3336',
      text: '#E7E9EA',
      textMuted: '#71767B',
      pillBg: '#16181C',
      pillActiveBg: '#EFF3F4',
      pillActiveText: '#0F1419',
      accent: '#1D9BF0',
      danger: '#F4212E',
    });
    expect(THEME_TOKENS.dim).toMatchObject({ popoverBg: '#15202B', border: '#38444D', text: '#F7F9F9', pillBg: '#1E2732' });
    expect(THEME_TOKENS.default).toMatchObject({ popoverBg: '#FFFFFF', text: '#0F1419', pillActiveBg: '#0F1419', pillActiveText: '#FFFFFF' });
  });

  it('深色两态用白色辉光阴影，浅色用蓝灰阴影', () => {
    const dark = 'rgba(255, 255, 255, 0.2) 0px 0px 15px, rgba(255, 255, 255, 0.15) 0px 0px 3px 1px';
    const light = 'rgba(101, 119, 134, 0.2) 0px 0px 15px, rgba(101, 119, 134, 0.15) 0px 0px 3px 1px';
    expect(THEME_TOKENS['lights-out'].shadow).toBe(dark);
    expect(THEME_TOKENS.dim.shadow).toBe(dark);
    expect(THEME_TOKENS.default.shadow).toBe(light);
  });

  it('生成的 CSS 变量覆盖全部 token', () => {
    const declarations = themeDeclarations('dim');
    for (const variable of [
      '--x-popover-bg',
      '--x-border',
      '--x-text',
      '--x-text-muted',
      '--x-hover',
      '--x-pill-bg',
      '--x-pill-active-bg',
      '--x-pill-active-text',
      '--x-accent',
      '--x-danger',
      '--x-popover-shadow',
    ]) {
      expect(declarations).toContain(`${variable}:`);
    }
  });

  it('Shadow 宿主按 data-xp-theme 切换；配置页按系统深浅色切换', () => {
    const host = shadowHostThemeCss();
    expect(host).toContain(':host([data-xp-theme="lights-out"]){--x-popover-bg:#000000');
    expect(host).toContain(':host([data-xp-theme="dim"]){--x-popover-bg:#15202B');
    expect(host).toContain('color-scheme:dark');

    const page = optionsPageThemeCss();
    expect(page).toMatch(/^:root\{--x-popover-bg:#FFFFFF/);
    expect(page).toContain('@media (prefers-color-scheme: dark){:root{--x-popover-bg:#15202B');
  });
});
