import { describe, expect, it } from 'vitest';
import { computePlacement } from '@/entrypoints/content/placement';

const viewport = { width: 1280, height: 800 };

describe('computePlacement（浮窗定位）', () => {
  it('空间够时挂在锚点下方，左对齐', () => {
    const placement = computePlacement({ top: 100, bottom: 134, left: 200 }, 396, 300, viewport.width, viewport.height);
    expect(placement).toEqual({ left: 200, top: 142, maxHeight: null });
  });

  it('下方放不下、上方放得下时翻到锚点上方', () => {
    const placement = computePlacement({ top: 650, bottom: 684, left: 200 }, 396, 300, viewport.width, viewport.height);
    expect(placement).toEqual({ left: 200, top: 342, maxHeight: null });
  });

  it('左右贴边时夹进视口并留 8px 边距', () => {
    const right = computePlacement({ top: 100, bottom: 134, left: 1200 }, 396, 300, viewport.width, viewport.height);
    expect(right.left).toBe(1280 - 396 - 8);
    const left = computePlacement({ top: 100, bottom: 134, left: -500 }, 396, 300, viewport.width, viewport.height);
    expect(left.left).toBe(8);
  });

  it('两边都放不下：选空间大的一侧并限制高度，底部不出视口', () => {
    const tall = computePlacement({ top: 390, bottom: 424, left: 100 }, 396, 900, viewport.width, viewport.height);
    // 上方 390-16=374px > 下方 800-424-16=360px：翻到上方，顶边贴到 8px 边距
    expect(tall).toEqual({ left: 100, top: 8, maxHeight: 374 });

    const lower = computePlacement({ top: 300, bottom: 334, left: 100 }, 396, 900, viewport.width, viewport.height);
    // 下方 800-334-16=450px > 上方 284px：留在下方，高度被限制为 450
    expect(lower).toEqual({ left: 100, top: 342, maxHeight: 450 });
  });

  it('极小视口下仍保证最小可用高度', () => {
    const tiny = computePlacement({ top: 60, bottom: 80, left: 10 }, 396, 900, 400, 150);
    expect(tiny.maxHeight).toBe(120);
    expect(tiny.top).toBeGreaterThanOrEqual(8);
    expect(tiny.top + Math.min(900, tiny.maxHeight ?? 900)).toBeLessThanOrEqual(150 - 8);
  });
});
