/** 配置页基础控件：分区、双栏字段、开关、提示 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-[var(--x-border)] py-[20px]">
      <div className="mb-[12px] flex min-h-[36px] items-center justify-between gap-[12px]">
        <div className="min-w-0">
          <h2 className="text-[20px] leading-[24px] font-bold">{title}</h2>
          {description && (
            <p className="mt-[2px] text-[13px] leading-[18px] text-[var(--x-text-muted)]">{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-[8px]">{actions}</div>}
      </div>
      <div className="flex flex-col gap-[12px]">{children}</div>
    </section>
  );
}

/** 双栏行：左侧标签 + 右侧控件（窄屏自动堆叠） */
export function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-[16px] gap-y-[6px] sm:grid-cols-[150px_1fr]">
      <div className="pt-[8px] text-[14px] leading-[20px] font-bold">{label}</div>
      <div className="min-w-0">
        {children}
        {hint && <p className="mt-[6px] text-[12.5px] leading-[18px] text-[var(--x-text-muted)]">{hint}</p>}
      </div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="xp-toggle mt-[2px]"
      onClick={() => onChange(!checked)}
    />
  );
}

export function Note({
  children,
  tone = 'muted',
}: {
  children: ReactNode;
  tone?: 'muted' | 'danger' | 'success';
}) {
  return (
    <p
      className={cn(
        'text-[12.5px] leading-[18px]',
        tone === 'danger' && 'text-[var(--x-danger)]',
        tone === 'success' && 'text-[rgb(0,186,124)]',
        tone === 'muted' && 'text-[var(--x-text-muted)]',
      )}
    >
      {children}
    </p>
  );
}
