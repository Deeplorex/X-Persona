/**
 * X 主题监听：新版 X 把当前主题写在 `<html data-theme="light|dark">`，
 * 据此映射到 lights-out / default；属性缺失或取值不认识时回退到 body 背景色识别。
 */
import { detectTheme, themeFromDataTheme } from '@/lib/theme';
import type { XTheme } from '@/lib/types';

function readBackground(): string | null {
  const body = document.body;
  if (!body) return null;
  const inline = body.style.backgroundColor;
  if (inline) return inline;
  return getComputedStyle(body).backgroundColor;
}

export function currentTheme(): XTheme {
  const declared = themeFromDataTheme(document.documentElement.getAttribute('data-theme'));
  return declared ?? detectTheme(readBackground());
}

/** 立即回调一次当前主题，之后主题变化时再次回调；返回取消监听函数 */
export function watchTheme(callback: (theme: XTheme) => void): () => void {
  let last = currentTheme();
  callback(last);

  const check = () => {
    const next = currentTheme();
    if (next === last) return;
    last = next;
    callback(next);
  };

  const observer = new MutationObserver(check);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
  if (document.body) {
    observer.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  // “跟随系统”时系统深浅色变化会翻转 data-theme；偶尔属性没跟上，再兜一层媒体查询
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', check);

  return () => {
    observer.disconnect();
    media.removeEventListener('change', check);
  };
}
