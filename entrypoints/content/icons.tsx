/**
 * 图标：同一份几何数据既输出给 Shadow DOM 里的 React 组件，
 * 也输出成内联 SVG 字符串给注入 X 页面的原生按钮。
 */
import type { SVGProps } from 'react';

export type IconName = 'sparkles' | 'replySpark' | 'refresh' | 'settings';

interface IconShape {
  paths: string[];
  circle?: { cx: number; cy: number; r: number };
  polyline?: string;
}

const SHAPES: Record<IconName, IconShape> = {
  // 发帖工具栏：光学居中的四角星 + 副星（呼应 X-Persona 品牌星标）
  sparkles: {
    paths: [
      'M10.5 2.75c.75 4.25 3.5 7 7.75 7.75-4.25.75-7 3.5-7.75 7.75-.75-4.25-3.5-7-7.75-7.75 4.25-.75 7-3.5 7.75-7.75Z',
      'M18.25 14c.38 2.05 1.7 3.37 3.75 3.75-2.05.38-3.37 1.7-3.75 3.75-.38-2.05-1.7-3.37-3.75-3.75 2.05-.38 3.37-1.7 3.75-3.75Z',
    ],
  },
  // 信息流推文：X 风格圆角对话气泡 + 居中四角星
  replySpark: {
    paths: [
      'M7.5 4h9A3.5 3.5 0 0 1 20 7.5v5.5a3.5 3.5 0 0 1-3.5 3.5h-4.75l-3.7 3.08a.55.55 0 0 1-.9-.42V16.5H7.5A3.5 3.5 0 0 1 4 13V7.5A3.5 3.5 0 0 1 7.5 4Z',
      'M12 6.65c.4 2.1 1.75 3.45 3.85 3.85-2.1.4-3.45 1.75-3.85 3.85-.4-2.1-1.75-3.45-3.85-3.85 2.1-.4 3.45-1.75 3.85-3.85Z',
    ],
  },
  // 刷新（重新生成）
  refresh: {
    paths: ['M20 13.5A8 8 0 1 1 17.6 6.3L20.5 9'],
    polyline: '20.5 4.2 20.5 9 15.7 9',
  },
  // 设置齿轮
  settings: {
    paths: [
      'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z',
    ],
    circle: { cx: 12, cy: 12, r: 3 },
  },
};

/** 注入到 X 页面（light DOM）的按钮用：返回 `<svg>` 标签字符串，颜色走 currentColor */
export function iconMarkup(name: IconName, size: number, strokeWidth: number): string {
  const shape = SHAPES[name];
  const parts = [
    ...shape.paths.map((d) => `<path d="${d}"/>`),
    shape.polyline ? `<polyline points="${shape.polyline}"/>` : '',
    shape.circle ? `<circle cx="${shape.circle.cx}" cy="${shape.circle.cy}" r="${shape.circle.r}"/>` : '',
  ].join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" ` +
    `aria-hidden="true" focusable="false">${parts}</svg>`
  );
}

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}

/** Shadow DOM 浮窗里的 React 组件 */
export function Icon({ name, size = 16, strokeWidth = 1.8, ...rest }: IconProps) {
  const shape = SHAPES[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {shape.paths.map((d) => (
        <path key={d} d={d} />
      ))}
      {shape.polyline && <polyline points={shape.polyline} />}
      {shape.circle && <circle cx={shape.circle.cx} cy={shape.circle.cy} r={shape.circle.r} />}
    </svg>
  );
}
