/**
 * 浮窗定位（纯函数，便于单测）：默认挂在锚点下方，下方放不下则翻到上方，
 * 水平方向夹在视口内；两边都放不下时限制高度交给浮窗内部滚动。
 */
export interface Placement {
  left: number;
  top: number;
  /** 需要限制高度时给出上限（px），否则为 null */
  maxHeight: number | null;
}

export interface AnchorBox {
  top: number;
  bottom: number;
  left: number;
}

const GAP = 8;
const MARGIN = 8;
const MIN_HEIGHT = 120;

export function computePlacement(
  anchor: AnchorBox,
  popoverWidth: number,
  popoverHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): Placement {
  const width = Math.min(popoverWidth, Math.max(0, viewportWidth - MARGIN * 2));
  const left = Math.min(Math.max(anchor.left, MARGIN), Math.max(MARGIN, viewportWidth - width - MARGIN));

  const spaceBelow = viewportHeight - anchor.bottom - GAP - MARGIN;
  const spaceAbove = anchor.top - GAP - MARGIN;

  if (popoverHeight <= spaceBelow) {
    return { left, top: anchor.bottom + GAP, maxHeight: null };
  }
  if (popoverHeight <= spaceAbove) {
    return { left, top: anchor.top - GAP - popoverHeight, maxHeight: null };
  }

  // 两边都放不下：选空间大的一侧，夹住底部并限制高度
  const above = spaceAbove > spaceBelow;
  const maxHeight = Math.max(MIN_HEIGHT, above ? spaceAbove : spaceBelow);
  const height = Math.min(popoverHeight, maxHeight);
  const preferred = above ? anchor.top - GAP - height : anchor.bottom + GAP;
  const top = Math.min(Math.max(MARGIN, preferred), Math.max(MARGIN, viewportHeight - MARGIN - height));
  return { left, top, maxHeight };
}
