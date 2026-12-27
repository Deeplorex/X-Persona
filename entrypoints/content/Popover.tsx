/**
 * 浮窗 UI：流式拆分渲染、人设胶囊、异常态。
 *
 * 布局全部是 px（见 assets/tokens.css 的说明）；颜色只走 `--x-*` 变量，
 * 三态主题由宿主元素上的 `data-xp-theme` 切换，这里不写死任何颜色。
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { cn } from '@/lib/cn';
import { getMessages, resolveUiLocale, type Messages } from '@/lib/i18n';
import { countChars, charBudget } from '@/lib/prompt';
import type { Store } from '@/lib/store';
import type { LangInfo } from '@/lib/lang';
import type { Persona, PublicSettings, TweetAction, TweetContext } from '@/lib/types';
import { MAX_PILLS, type PopoverController, type PopoverSnapshot } from './controller';
import { summarizeTweet } from './dom-utils';
import { Icon } from './icons';
import { computePlacement } from './placement';

export const POPOVER_WIDTH = 396;
/** 流结束前，正在接收文本的候选位末尾显示光标 */
const SEPARATOR = '===VARIANT===';

interface PopoverProps {
  controller: PopoverController;
  settingsStore: Store<PublicSettings>;
  onOpenOptions: () => void;
}

export function Popover({ controller, settingsStore, onOpenOptions }: PopoverProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get);
  if (!snapshot.open) return null;
  return (
    <PopoverPanel
      snapshot={snapshot}
      settings={settings}
      controller={controller}
      onOpenOptions={onOpenOptions}
    />
  );
}

interface Metrics {
  /** 不限高时的整体高度，定位决策只看它，避免“限高 → 放得下 → 撤销限高”的抖动 */
  natural: number;
  /** header + context bar + footer + 边框 的高度 */
  chrome: number;
}

/** 首帧渲染前的估算值：header 44 + footer 32 + 边框 2，三行骨架 68×3 */
const INITIAL_METRICS: Metrics = { natural: 282, chrome: 78 };

function PopoverPanel({
  snapshot,
  settings,
  controller,
  onOpenOptions,
}: {
  snapshot: PopoverSnapshot;
  settings: PublicSettings;
  controller: PopoverController;
  onOpenOptions: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const anchorRect = useAnchorRect(snapshot, controller);
  const metrics = useNaturalMetrics(panelRef, bodyRef, contentRef);
  const placement = anchorRect
    ? computePlacement(anchorRect, POPOVER_WIDTH, metrics.natural, window.innerWidth, window.innerHeight)
    : null;
  const bodyMaxHeight =
    placement?.maxHeight != null ? Math.max(0, placement.maxHeight - metrics.chrome) : undefined;

  const { persona, variants, phase, blockReason, error, payload, tweetAction } = snapshot;
  const m = getMessages(resolveUiLocale(settings.uiLang)).popover;
  const streaming = phase === 'streaming';
  // 胶囊窗口：只展示 4 个人设，自动选中的人设排在后面时窗口平移到它
  const pills = settings.personas.slice(snapshot.pillStart, snapshot.pillStart + MAX_PILLS);
  const maxChars = persona ? charBudget(persona, { tweetAction }) : 280;
  const isTweet = payload?.mode === 'tweet' && !!payload.tweetContext;
  // 已经开始接收文本的是前 (分隔符数 + 1) 个候选位
  const headIndex = payload ? snapshot.raw.split(SEPARATOR).length - 1 : -1;
  const canReroll = phase !== 'blocked' || blockReason === 'empty-draft';

  let body: ReactNode;
  if (blockReason === 'no-key') {
    body = (
      <StateMessage
        title={m.noKeyTitle}
        hint={m.noKeyHint}
        action={m.goToSettings}
        onAction={onOpenOptions}
      />
    );
  } else if (blockReason === 'empty-draft') {
    body = (
      <StateMessage
        title={m.emptyDraftTitle}
        hint={m.emptyDraftHint}
        action={m.rereadDraft}
        onAction={() => controller.retry()}
      />
    );
  } else if (phase === 'error' && snapshot.pendingPick) {
    // 上屏失败：候选还留着，重试会再次打开编辑器；引用打不开时可以不改写法直接改成回复
    const pending = snapshot.pendingPick;
    body = (
      <StateMessage
        title={error ?? m.insertFailedFallback}
        hint={pending.copied ? m.copiedToClipboard : undefined}
        action={m.retry}
        onAction={() => controller.pick(pending.index)}
        secondaryAction={tweetAction === 'quote' ? m.switchToReply : undefined}
        onSecondaryAction={() => controller.setTweetAction('reply', { regenerate: false })}
      />
    );
  } else if (phase === 'error') {
    body = <StateMessage title={error ?? m.requestFailedFallback} action={m.retry} onAction={() => controller.retry()} />;
  } else {
    body = (
      <div className="xp-rows">
        {variants.map((text, index) => (
          <VariantRow
            key={index}
            index={index}
            text={text}
            maxChars={maxChars}
            streaming={streaming}
            showCaret={streaming && index === headIndex}
            onPick={() => controller.pick(index)}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      className="xp-popover"
      role="dialog"
      aria-label="X-Persona"
      style={{ left: placement?.left, top: placement?.top }}
    >
      {(streaming || snapshot.busy) && <div className="xp-progress" aria-hidden="true" />}

      <header className="flex h-[44px] shrink-0 items-center gap-[4px] pl-[8px] pr-[6px]">
        <div className="xp-no-scrollbar flex min-w-0 flex-1 items-center gap-[6px] overflow-x-auto">
          {pills.map((pill) => (
            <PersonaPill
              key={pill.id}
              persona={pill}
              active={pill.id === persona?.id}
              onSelect={() => controller.selectPersona(pill.id)}
            />
          ))}
        </div>
        <button
          type="button"
          className="xp-iconbtn disabled:cursor-default disabled:opacity-40"
          title={m.regenerateTitle}
          aria-label={m.regenerateAria}
          disabled={!canReroll}
          onClick={() => controller.reroll()}
        >
          <Icon name="refresh" className={streaming ? 'xp-spin' : undefined} />
        </button>
        <button
          type="button"
          className="xp-iconbtn"
          title={m.settingsTitle}
          aria-label={m.settingsAria}
          onClick={onOpenOptions}
        >
          <Icon name="settings" />
        </button>
      </header>

      {payload?.tweetContext && (
        <ContextBar
          context={payload.tweetContext}
          lang={snapshot.lang}
          autoPicked={snapshot.autoPicked}
          tweetAction={isTweet ? tweetAction : null}
          onActionChange={(next) => controller.setTweetAction(next)}
          messages={m}
        />
      )}

      <div ref={bodyRef} className="xp-body" style={{ maxHeight: bodyMaxHeight }}>
        <div ref={contentRef}>{body}</div>
      </div>

      <footer className="flex h-[32px] shrink-0 items-center justify-between gap-[8px] px-[16px] text-[11px] leading-[16px] text-[var(--x-text-muted)]">
        <span className="min-w-0 truncate">{settings.model || m.noModelSet} · BYOK</span>
        <span className="shrink-0 font-mono text-[10.5px]">
          {isTweet ? m.footerTweet : m.footerComposer}
        </span>
      </footer>
    </div>
  );
}

function PersonaPill({
  persona,
  active,
  onSelect,
}: {
  persona: Persona;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn(
        'h-[28px] shrink-0 cursor-pointer rounded-full px-[12px] text-[12.5px] leading-none font-bold transition-colors duration-150',
        active
          ? 'bg-[var(--x-pill-active-bg)] text-[var(--x-pill-active-text)]'
          : 'bg-[var(--x-pill-bg)] text-[var(--x-text)] hover:bg-[var(--x-hover)]',
      )}
    >
      {persona.name}
    </button>
  );
}

/**
 * 引用条。tweet 模式左侧是「回复 | 引用」分段开关；右侧是原帖语种角标，
 * 人设是按语种自动选的时候提示一句，免得用户疑惑为什么胶囊不是自己的默认人设。
 */
function ContextBar({
  context,
  lang,
  autoPicked,
  tweetAction,
  onActionChange,
  messages: m,
}: {
  context: TweetContext;
  lang: LangInfo | null;
  autoPicked: boolean;
  /** tweet 模式才有分段开关；composer 模式（在回复框里触发）传 null */
  tweetAction: TweetAction | null;
  onActionChange: (next: TweetAction) => void;
  messages: Messages['popover'];
}) {
  const who = context.authorHandle ? `@${context.authorHandle}` : '';
  const quote = context.tweetText
    ? `"${summarizeTweet(context.tweetText, 40)}"`
    : m.noTweetText;
  return (
    <div
      className={cn(
        'xp-context flex shrink-0 items-center gap-[10px] px-[16px] pb-[8px] text-[12.5px] leading-[16px] text-[var(--x-text-muted)]',
        tweetAction ? 'min-h-[38px] pt-[4px]' : 'min-h-[24px]',
      )}
    >
      {tweetAction && <ActionSwitch value={tweetAction} onChange={onActionChange} messages={m} />}
      <span className="min-w-0 flex-1 truncate">
        {tweetAction ? (who ? `${who}: ` : '') : who ? m.replyingToPrefix(who) : m.replyingPrefix}
        {quote}
      </span>
      {lang?.label && (
        <span
          data-xp-lang-badge="1"
          className="shrink-0 rounded-full bg-[var(--x-pill-bg)] px-[6px] font-mono text-[10.5px] leading-[16px] text-[var(--x-text-muted)]"
          title={autoPicked ? m.langAutoTitle : m.langTitle}
          aria-label={m.langAria(lang.name)}
        >
          {lang.label}
        </span>
      )}
    </div>
  );
}

function ActionSwitch({
  value,
  onChange,
  messages: m,
}: {
  value: TweetAction;
  onChange: (next: TweetAction) => void;
  messages: Messages['popover'];
}) {
  const items: Array<{ action: TweetAction; label: string; title: string }> = [
    { action: 'reply', label: m.replyLabel, title: m.replyTitle },
    { action: 'quote', label: m.quoteLabel, title: m.quoteTitle },
  ];
  return (
    <div className="flex shrink-0 gap-[2px] rounded-full bg-[var(--x-pill-bg)] p-[2px]" role="group" aria-label={m.actionGroupAria}>
      {items.map((item) => (
        <button
          key={item.action}
          type="button"
          aria-pressed={value === item.action}
          title={item.title}
          onClick={() => onChange(item.action)}
          className={cn(
            'h-[20px] cursor-pointer rounded-full px-[8px] text-[12px] leading-none font-bold transition-colors duration-150',
            value === item.action
              ? 'bg-[var(--x-pill-active-bg)] text-[var(--x-pill-active-text)]'
              : 'text-[var(--x-text)] hover:bg-[var(--x-hover)]',
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function VariantRow({
  index,
  text,
  maxChars,
  streaming,
  showCaret,
  onPick,
}: {
  index: number;
  text: string;
  maxChars: number;
  streaming: boolean;
  showCaret: boolean;
  onPick: () => void;
}) {
  const count = countChars(text);
  const over = count > maxChars;
  const pickable = text.length > 0;

  return (
    <div
      role="button"
      tabIndex={-1}
      aria-disabled={!pickable}
      onClick={() => {
        if (pickable) onPick();
      }}
      className={cn(
        'grid min-h-[68px] grid-cols-[20px_1fr] gap-x-[10px] px-[14px] pt-[12px] pb-[8px]',
        pickable && 'cursor-pointer hover:bg-[var(--x-hover)]',
      )}
    >
      <span className="mt-[-1px] flex h-[20px] w-[20px] items-center justify-center rounded-[6px] bg-[var(--x-pill-bg)] font-mono text-[11px] leading-none text-[var(--x-text-muted)]">
        {index + 1}
      </span>
      <div className="min-w-0">
        {pickable ? (
          <p className="whitespace-pre-wrap text-[14.5px] leading-[20px] [overflow-wrap:anywhere] text-[var(--x-text)]">
            {text}
            {showCaret && <span className="xp-caret" aria-hidden="true" />}
          </p>
        ) : (
          streaming && <Skeleton />
        )}
        {pickable && (
          <div className="mt-[4px] flex justify-end">
            <span
              className={cn(
                'font-mono text-[11px] leading-[16px] tabular-nums',
                over ? 'text-[var(--x-danger)]' : 'text-[var(--x-text-muted)]',
              )}
            >
              {count}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="xp-skeleton" aria-hidden="true">
      <div className="xp-skeleton__bar w-[88%]" />
      <div className="xp-skeleton__bar w-[62%]" />
    </div>
  );
}

function StateMessage({
  title,
  hint,
  action,
  onAction,
  secondaryAction,
  onSecondaryAction,
}: {
  title: string;
  hint?: string;
  action?: string;
  onAction?: () => void;
  secondaryAction?: string;
  onSecondaryAction?: () => void;
}) {
  return (
    <div className="flex min-h-[204px] flex-col items-center justify-center gap-[12px] px-[24px] py-[32px] text-center">
      <p className="text-[14px] leading-[20px] break-words text-[var(--x-text)]">{title}</p>
      {hint && <p className="text-[12.5px] leading-[18px] text-[var(--x-text-muted)]">{hint}</p>}
      <div className="flex items-center gap-[8px]">
        {action && (
          <button type="button" className="xp-btn-primary" onClick={onAction}>
            {action}
          </button>
        )}
        {secondaryAction && (
          <button
            type="button"
            // border 系工具类在 Shadow DOM 里拿不到 @property 的初值，边框样式要显式写 solid
            className="h-[32px] cursor-pointer rounded-full border border-solid border-[var(--x-border)] px-[14px] text-[14px] font-bold leading-none text-[var(--x-text)] transition-colors duration-150 hover:bg-[var(--x-hover)]"
            onClick={onSecondaryAction}
          >
            {secondaryAction}
          </button>
        )}
      </div>
    </div>
  );
}

/** 跟随锚点：滚动 / 缩放时按锚点元素重新取矩形；锚点被虚拟滚动卸载时关闭浮窗 */
function useAnchorRect(snapshot: PopoverSnapshot, controller: PopoverController): DOMRect | null {
  const { anchorEl, anchorRect } = snapshot;
  const [rect, setRect] = useState<DOMRect | null>(anchorRect);

  useEffect(() => {
    if (!anchorEl) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!anchorEl.isConnected) {
        controller.close();
        return;
      }
      const next = anchorEl.getBoundingClientRect();
      setRect((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [anchorEl, controller]);

  return rect;
}

function useNaturalMetrics(
  panelRef: RefObject<HTMLDivElement | null>,
  bodyRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
): Metrics {
  const [metrics, setMetrics] = useState<Metrics>(INITIAL_METRICS);

  const measure = useCallback(() => {
    const panel = panelRef.current;
    const body = bodyRef.current;
    const content = contentRef.current;
    if (!panel || !body || !content) return;
    const chrome = Math.max(0, panel.scrollHeight - body.clientHeight);
    const contentHeight = Math.max(content.offsetHeight, body.scrollHeight);
    const next = { natural: contentHeight + chrome, chrome };
    setMetrics((prev) => (prev.natural === next.natural && prev.chrome === next.chrome ? prev : next));
  }, [panelRef, bodyRef, contentRef]);

  // 每次提交后同步测量，保证首帧就落在正确位置
  useLayoutEffect(measure);

  useEffect(() => {
    const body = bodyRef.current;
    const content = contentRef.current;
    if (!body || !content || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(content);
    return () => observer.disconnect();
  }, [measure, bodyRef, contentRef]);

  return metrics;
}
