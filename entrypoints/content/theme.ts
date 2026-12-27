/**
 * X 主题监听：X 切换主题时会改 body 的内联 background-color，
 * 据此映射到 lights-out / dim / default 三态。
 */
import { detectTheme } from '@/lib/theme';
import type { XTheme } from '@/lib/types';

function readBackground(): string | null {
  const body = document.body;
  if (!body) return null;
  const inline = body.style.backgroundColor;
  if (inline) return inline;
  return getComputedStyle(body).backgroundColor;
}

export function currentTheme(): XTheme {
  return detectTheme(readBackground());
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
  if (document.body) {
    observer.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  // 未登录等场景下 X 跟随系统深浅色，没有内联背景色
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', check);

  return () => {
    observer.disconnect();
    media.removeEventListener('change', check);
  };
}
