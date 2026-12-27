/**
 * 浮窗控制器：不依赖 React 的状态机，持有会话（入口上下文 + 当前人设 + 流式状态），
 * React 侧通过 `useSyncExternalStore` 订阅快照；键盘事件流也直接调用这里的方法。
 */
import { getMessages, resolveUiLocale } from '@/lib/i18n';
import { detectLang, pickPersonaForLang, type LangInfo } from '@/lib/lang';
import { splitVariants } from '@/lib/prompt';
import type { Mode, Persona, PublicSettings, StreamRequest, TriggerPayload, TweetAction } from '@/lib/types';
import type { StreamHandlers } from './stream';

export type Phase = 'blocked' | 'streaming' | 'done' | 'error';
export type BlockReason = 'no-key' | 'empty-draft';

/** 上屏失败后等待重试的候选 */
export interface PendingPick {
  index: number;
  text: string;
  /** 打不开编辑器时是否已把候选放进剪贴板 */
  copied: boolean;
}

export interface PopoverSnapshot {
  open: boolean;
  mode: Mode;
  anchorRect: DOMRect | null;
  anchorEl: HTMLElement | null;
  persona: Persona | null;
  phase: Phase;
  /** 已选版本要写回的入口上下文 */
  payload: TriggerPayload | null;
  raw: string;
  /** 按 ===VARIANT=== 拆好的候选（长度恒等于 persona.variants） */
  variants: string[];
  error: string | null;
  blockReason: BlockReason | null;
  /** tweet 模式：回复对方还是引用 */
  tweetAction: TweetAction;
  /** 原帖（或被回复的推文）的语种 */
  lang: LangInfo | null;
  /** 当前人设是按原帖语种自动选的，且不是默认人设 */
  autoPicked: boolean;
  /** 胶囊窗口在人设列表里的起点：自动选中的人设排在第 5 位之后时，窗口平移到它 */
  pillStart: number;
  /** 正在打开回复 / 引用编辑器 */
  busy: boolean;
  pendingPick: PendingPick | null;
}

export interface ControllerDeps {
  getSettings: () => PublicSettings;
  startStream: (request: StreamRequest, handlers: StreamHandlers) => () => void;
  /**
   * tweet 模式选中后，先打开目标编辑器（回复框 / 引用框）。
   * 返回 null 表示打不开，浮窗留在原地报错，候选不丢。
   */
  openTweetEditor: (payload: TriggerPayload) => Promise<HTMLElement | null>;
  /** 选中版本后把文本写进 X 编辑器；tweet 模式下 editor 是刚打开的目标编辑器 */
  writeBack: (payload: TriggerPayload, text: string, editor?: HTMLElement | null) => void | Promise<void>;
  /** 读取编辑器当前文本；用于“草稿为空”状态下重新取草稿 */
  readDraft: (editor: HTMLElement) => string;
  /** 上屏失败时把候选放进剪贴板 */
  copyText: (text: string) => Promise<boolean>;
}

/** 浮窗顶部胶囊栏只展示 4 个人设 */
export const MAX_PILLS = 4;

const EMPTY: PopoverSnapshot = {
  open: false,
  mode: 'composer',
  anchorRect: null,
  anchorEl: null,
  persona: null,
  phase: 'blocked',
  payload: null,
  raw: '',
  variants: [],
  error: null,
  blockReason: null,
  tweetAction: 'reply',
  lang: null,
  autoPicked: false,
  pillStart: 0,
  busy: false,
  pendingPick: null,
};

/** 默认人设：配置里标星的那个，不存在则取第一个 */
function defaultPersona(settings: PublicSettings): Persona | null {
  return settings.personas.find((p) => p.id === settings.defaultPersonaId) ?? settings.personas[0] ?? null;
}

/** 让第 index 个人设出现在胶囊窗口里：排在前 4 位时窗口从头开始，否则窗口末尾对齐它 */
function windowStartFor(index: number): number {
  return index >= MAX_PILLS ? index - MAX_PILLS + 1 : 0;
}

export class PopoverController {
  private snapshot: PopoverSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private abort: (() => void) | null = null;
  /** 每次重新生成自增；旧请求迟到的回调据此丢弃 */
  private generation = 0;

  constructor(private readonly deps: ControllerDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PopoverSnapshot => this.snapshot;

  get isOpen(): boolean {
    return this.snapshot.open;
  }

  get mode(): Mode {
    return this.snapshot.mode;
  }

  private emit(patch: Partial<PopoverSnapshot>): void {
    const persona = patch.persona ?? this.snapshot.persona ?? null;
    const raw = patch.raw ?? this.snapshot.raw;
    const phase = patch.phase ?? this.snapshot.phase;
    const payload = patch.payload ?? this.snapshot.payload;
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      // 有母语草稿时，每个版本都按草稿的版式兜底修正
      variants: persona
        ? splitVariants(raw, persona.variants, phase === 'done', payload?.mode === 'composer' ? payload.draftText : undefined)
        : [],
    };
    this.listeners.forEach((listener) => listener());
  }

  private stopStream(): void {
    this.generation += 1;
    this.abort?.();
    this.abort = null;
  }

  private evaluateBlock(payload: TriggerPayload): BlockReason | null {
    if (!this.deps.getSettings().hasApiKey) return 'no-key';
    if (payload.mode === 'composer') {
      const draft = payload.draftText ?? '';
      if (!draft.trim()) return 'empty-draft';
    }
    return null;
  }

  private async copyText(text: string): Promise<boolean> {
    try {
      return await this.deps.copyText(text);
    } catch {
      return false;
    }
  }

  /**
   * 唤醒浮窗并立即开始流式生成。
   * 开启了语种自动识别时，按原帖语种挑同语区的人设，首个请求就是对的语种。
   */
  open(payload: TriggerPayload): void {
    this.stopStream();
    const settings = this.deps.getSettings();
    const lang = payload.tweetContext ? detectLang(payload.tweetContext.tweetText) : null;
    const useLang = settings.autoDetectLang ? lang : null;
    const persona =
      (useLang ? pickPersonaForLang(settings.personas, settings.defaultPersonaId, useLang) : null) ??
      defaultPersona(settings);
    const tweetAction: TweetAction = payload.tweetAction ?? 'reply';
    const blockReason = this.evaluateBlock(payload);
    this.emit({
      open: true,
      mode: payload.mode,
      anchorRect: payload.anchorRect,
      anchorEl: payload.anchorEl ?? null,
      payload: { ...payload, tweetAction },
      persona,
      raw: '',
      error: null,
      blockReason,
      phase: blockReason ? 'blocked' : 'streaming',
      tweetAction,
      lang,
      autoPicked: useLang !== null && persona?.id !== settings.defaultPersonaId,
      pillStart: persona ? windowStartFor(settings.personas.indexOf(persona)) : 0,
      busy: false,
      pendingPick: null,
    });
    if (!blockReason) this.generate();
  }

  /** 关闭浮窗；中断未完成的流式请求。refocus 时把焦点还给原输入框 */
  close(options: { refocus?: boolean } = {}): void {
    if (!this.snapshot.open) return;
    const { payload } = this.snapshot;
    this.stopStream();
    this.emit({ ...EMPTY });
    if (options.refocus && payload?.mode === 'composer' && payload.editorEl?.isConnected) {
      payload.editorEl.focus({ preventScroll: true });
    }
  }

  /** 选中某个编号的版本：写入输入框并关闭浮窗 */
  pick(index: number): void {
    const { payload, variants } = this.snapshot;
    if (!this.snapshot.open || !payload || this.snapshot.busy) return;
    const text = variants[index]?.trim();
    if (!text) return;
    // tweet 模式的目标编辑器要先打开；打不开时留在浮窗里报错，候选不丢
    if (payload.mode === 'tweet' && payload.tweetContext) {
      void this.pickTweet(payload, index, text);
      return;
    }
    this.close();
    void this.deps.writeBack(payload, text);
  }

  private async pickTweet(payload: TriggerPayload, index: number, text: string): Promise<void> {
    this.emit({ busy: true, error: null, pendingPick: null });
    let editor: HTMLElement | null = null;
    try {
      editor = await this.deps.openTweetEditor(payload);
    } catch {
      editor = null;
    }
    // 等待编辑器期间浮窗被关掉了：什么都不做
    if (!this.snapshot.open) return;
    if (editor) {
      this.emit({ busy: false });
      this.close();
      await this.deps.writeBack(payload, text, editor);
      return;
    }
    const copied = await this.copyText(text);
    if (!this.snapshot.open) return;
    const m = getMessages(resolveUiLocale(this.deps.getSettings().uiLang)).controller;
    this.emit({
      busy: false,
      phase: 'error',
      error: payload.tweetAction === 'quote' ? m.cannotOpenQuote : m.cannotOpenReply,
      pendingPick: { index, text, copied },
    });
  }

  /**
   * 切换人设并重新生成（Tab / Shift+Tab 在胶囊窗口的 4 个人设间循环）。
   * 当前人设是按原帖语种自动选的时，第一次 Tab 直接回到默认人设——这是最常见的改选。
   */
  cyclePersona(direction: 1 | -1): void {
    if (!this.isOpen || this.snapshot.busy) return;
    const { personas, defaultPersonaId } = this.deps.getSettings();
    if (this.snapshot.autoPicked) {
      const fallback = personas.find((p) => p.id === defaultPersonaId);
      if (fallback) {
        this.emit({ autoPicked: false, pillStart: windowStartFor(personas.indexOf(fallback)) });
        this.selectPersona(fallback.id);
        return;
      }
    }
    const start = this.snapshot.pillStart;
    const pills = personas.slice(start, start + MAX_PILLS);
    if (pills.length < 2) return;
    const current = pills.findIndex((p) => p.id === this.snapshot.persona?.id);
    const next = (current + direction + pills.length) % pills.length;
    const target = pills[next];
    if (target) this.selectPersona(target.id);
  }

  selectPersona(personaId: string): void {
    if (!this.snapshot.open) return;
    const persona = this.deps.getSettings().personas.find((p) => p.id === personaId);
    if (!persona || persona.id === this.snapshot.persona?.id) {
      // 点了当前人设：当作重新生成
      if (persona && !this.snapshot.blockReason) this.generate();
      return;
    }
    this.emit({ persona, raw: '', error: null, autoPicked: false });
    if (!this.snapshot.blockReason) this.generate();
  }

  /** 回复 ⇄ 引用（Q） */
  toggleTweetAction(): void {
    if (this.snapshot.mode !== 'tweet') return;
    this.setTweetAction(this.snapshot.tweetAction === 'quote' ? 'reply' : 'quote');
  }

  /**
   * 切换回应方式。两种写法不同（回复是对作者说话，引用是对自己的关注者评论），默认重新生成；
   * regenerate=false 只切回上一次的结果，用于“引用打不开，改为回复”时保住已生成的候选。
   */
  setTweetAction(action: TweetAction, options: { regenerate?: boolean } = {}): void {
    if (!this.isOpen || this.snapshot.busy || action === this.snapshot.tweetAction) return;
    const { regenerate = true } = options;
    const payload = this.snapshot.payload;
    this.emit({
      tweetAction: action,
      payload: payload ? { ...payload, tweetAction: action } : null,
      error: null,
      pendingPick: null,
      ...(regenerate
        ? { raw: '', phase: this.snapshot.blockReason ? ('blocked' as const) : ('streaming' as const) }
        : { phase: 'done' as const }),
    });
    if (regenerate && !this.snapshot.blockReason) this.generate();
  }

  /** 用当前人设重新生成（R） */
  reroll(): void {
    if (!this.isOpen || this.snapshot.busy) return;
    if (this.snapshot.blockReason) this.retry();
    else this.generate();
  }

  /** 重试 / 重新读取：上屏失败重试上屏；草稿为空时重新取输入框内容；其余情况直接重新生成 */
  retry(): void {
    if (!this.isOpen || this.snapshot.busy) return;
    const pending = this.snapshot.pendingPick;
    if (pending) {
      this.pick(pending.index);
      return;
    }
    const { payload } = this.snapshot;
    if (!payload) return;
    if (payload.mode === 'composer' && payload.editorEl?.isConnected) {
      payload.draftText = this.deps.readDraft(payload.editorEl);
    }
    const blockReason = this.evaluateBlock(payload);
    this.emit({ blockReason, error: null });
    if (blockReason) {
      this.emit({ phase: 'blocked' });
      return;
    }
    this.generate();
  }

  /** 配置页里补上了 API Key：浮窗若停在“未配置”状态，自动开始生成 */
  reconcileSettings(): void {
    if (!this.snapshot.open || this.snapshot.blockReason !== 'no-key') return;
    if (this.deps.getSettings().hasApiKey) this.retry();
  }

  private generate(): void {
    const { payload, persona } = this.snapshot;
    if (!payload || !persona) return;
    this.stopStream();
    const generation = this.generation;
    const stale = () => generation !== this.generation || !this.snapshot.open;

    this.emit({ phase: 'streaming', raw: '', error: null, pendingPick: null });
    this.abort = this.deps.startStream(
      {
        type: 'START_STREAM',
        mode: payload.mode,
        personaId: persona.id,
        draftText: payload.draftText,
        // composer 模式下的 tweetContext 只用来按对方语种挑人设，不发给模型
        tweetContext:
          payload.mode === 'tweet' && payload.tweetContext
            ? { authorHandle: payload.tweetContext.authorHandle, tweetText: payload.tweetContext.tweetText }
            : undefined,
        ...(payload.mode === 'tweet' ? { tweetAction: this.snapshot.tweetAction } : {}),
      },
      {
        onChunk: (delta) => {
          if (stale()) return;
          this.emit({ raw: this.snapshot.raw + delta });
        },
        onDone: () => {
          if (stale()) return;
          this.emit({ phase: 'done' });
        },
        onError: (message) => {
          if (stale()) return;
          this.emit({ phase: 'error', error: message });
        },
      },
    );
  }
}
