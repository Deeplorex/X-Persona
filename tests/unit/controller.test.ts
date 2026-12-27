import { describe, expect, it, vi } from 'vitest';
import { MAX_PILLS, PopoverController } from '@/entrypoints/content/controller';
import type { StreamHandlers } from '@/entrypoints/content/stream';
import { DEFAULT_PERSONAS, defaultSettings } from '@/lib/storage';
import type { Persona, PublicSettings, StreamRequest, TriggerPayload } from '@/lib/types';

/** 锚点矩形：Node 环境没有 DOMRect，用同形对象代替 */
const rect = { top: 100, bottom: 134, left: 200, width: 34, height: 34 } as DOMRect;

type AbortFn = ReturnType<typeof vi.fn>;

interface Harness {
  controller: PopoverController;
  /** 每次生成对应的流式回调，按发起顺序排列 */
  handlers: StreamHandlers[];
  aborts: AbortFn[];
  startStream: ReturnType<typeof vi.fn>;
  writeBack: ReturnType<typeof vi.fn>;
  readDraft: ReturnType<typeof vi.fn>;
  openTweetEditor: ReturnType<typeof vi.fn>;
  copyText: ReturnType<typeof vi.fn>;
  /** openTweetEditor 默认返回的“刚打开的编辑器” */
  editor: HTMLElement;
}

/** 默认配置去掉 apiKey、补上 hasApiKey，得到内容脚本可见的公开视图 */
function makeSettings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  const { apiKey: _apiKey, ...rest } = defaultSettings();
  return { ...rest, hasApiKey: true, ...overrides };
}

function setup(getSettings: () => PublicSettings = makeSettings): Harness {
  const handlers: StreamHandlers[] = [];
  const aborts: AbortFn[] = [];
  const startStream = vi.fn((_request: StreamRequest, streamHandlers: StreamHandlers) => {
    handlers.push(streamHandlers);
    const abort = vi.fn();
    aborts.push(abort);
    return abort;
  });
  const writeBack = vi.fn();
  const readDraft = vi.fn(() => '');
  const editor = { isConnected: true } as HTMLElement;
  const openTweetEditor = vi.fn(() => Promise.resolve<HTMLElement | null>(editor));
  const copyText = vi.fn(() => Promise.resolve(true));
  const controller = new PopoverController({ getSettings, startStream, writeBack, readDraft, openTweetEditor, copyText });
  return { controller, handlers, aborts, startStream, writeBack, readDraft, openTweetEditor, copyText, editor };
}

const composerPayload = (draftText = '今天把 CI 时间砍了一半'): TriggerPayload => ({
  mode: 'composer',
  anchorRect: rect,
  draftText,
});

const tweetPayload = (tweetText = 'vibe coding is just sunk cost'): TriggerPayload => ({
  mode: 'tweet',
  anchorRect: rect,
  tweetContext: {
    authorHandle: 'someone',
    tweetText,
    articleEl: {} as HTMLElement,
  },
});

/** pick 在 tweet 模式下要先等编辑器打开，这里把微任务队列跑完 */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

describe('PopoverController', () => {
  it('打开即按默认人设开始流式生成', () => {
    const h = setup();
    h.controller.open(composerPayload());
    expect(h.controller.getSnapshot()).toMatchObject({
      open: true,
      phase: 'streaming',
      blockReason: null,
      persona: { id: DEFAULT_PERSONAS[0].id },
      variants: ['', '', ''],
    });
    expect(h.startStream).toHaveBeenCalledTimes(1);
    expect(h.startStream.mock.calls[0]?.[0]).toEqual({
      type: 'START_STREAM',
      mode: 'composer',
      personaId: DEFAULT_PERSONAS[0].id,
      draftText: '今天把 CI 时间砍了一半',
      tweetContext: undefined,
    });
  });

  it('流式过程中实时拆成 3 行，半截分隔符不会闪现', () => {
    const h = setup();
    h.controller.open(composerPayload());
    const stream = h.handlers[0]!;
    stream.onChunk('Shipped it.===VARIANT===CI is 2x faster');
    expect(h.controller.getSnapshot().variants).toEqual(['Shipped it.', 'CI is 2x faster', '']);
    stream.onChunk('\n===VA');
    expect(h.controller.getSnapshot().variants).toEqual(['Shipped it.', 'CI is 2x faster', '']);
    stream.onChunk('RIANT===\nNo tests, no regrets.');
    expect(h.controller.getSnapshot().variants).toEqual(['Shipped it.', 'CI is 2x faster', 'No tests, no regrets.']);
    stream.onDone();
    expect(h.controller.getSnapshot().phase).toBe('done');
  });

  it('tweet 模式只把 handle 与正文发给后台，不带 DOM 元素', () => {
    const h = setup();
    h.controller.open(tweetPayload());
    expect(h.startStream.mock.calls[0]?.[0]).toMatchObject({
      mode: 'tweet',
      tweetContext: { authorHandle: 'someone', tweetText: 'vibe coding is just sunk cost' },
    });
    expect(JSON.stringify(h.startStream.mock.calls[0]?.[0])).not.toContain('articleEl');
  });

  it('按 2 上屏：把第 2 个版本写回入口并关闭浮窗', () => {
    const h = setup();
    h.controller.open(composerPayload());
    h.handlers[0]!.onChunk('one===VARIANT===two===VARIANT===three');
    h.controller.pick(1);
    expect(h.writeBack).toHaveBeenCalledTimes(1);
    expect(h.writeBack).toHaveBeenCalledWith(expect.objectContaining({ mode: 'composer' }), 'two');
    expect(h.controller.isOpen).toBe(false);
  });

  it('还没有内容的候选位不能上屏', () => {
    const h = setup();
    h.controller.open(composerPayload());
    h.controller.pick(2);
    expect(h.writeBack).not.toHaveBeenCalled();
    expect(h.controller.isOpen).toBe(true);
  });

  it('Esc 关闭：中断请求，焦点回到原输入框', () => {
    const h = setup();
    const editor = { isConnected: true, focus: vi.fn() } as unknown as HTMLElement;
    h.controller.open({ ...composerPayload(), editorEl: editor });
    h.controller.close({ refocus: true });
    expect(h.aborts[0]).toHaveBeenCalledTimes(1);
    expect(editor.focus).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot()).toMatchObject({ open: false, payload: null, raw: '' });
  });

  it('未配置 API Key：停在“前往配置”不发请求；配置页补上后自动开始', () => {
    const settings = makeSettings({ hasApiKey: false });
    const h = setup(() => settings);
    h.controller.open(composerPayload());
    expect(h.controller.getSnapshot()).toMatchObject({ phase: 'blocked', blockReason: 'no-key' });
    expect(h.startStream).not.toHaveBeenCalled();

    settings.hasApiKey = true;
    h.controller.reconcileSettings();
    expect(h.controller.getSnapshot()).toMatchObject({ phase: 'streaming', blockReason: null });
    expect(h.startStream).toHaveBeenCalledTimes(1);
  });

  it('草稿为空：提示先写草稿；写入后按 R 重新读取并生成', () => {
    const h = setup();
    h.readDraft.mockReturnValue('现在有草稿了');
    const editor = { isConnected: true } as HTMLElement;
    h.controller.open({ ...composerPayload('   '), editorEl: editor });
    expect(h.controller.getSnapshot()).toMatchObject({ phase: 'blocked', blockReason: 'empty-draft' });
    expect(h.startStream).not.toHaveBeenCalled();

    h.controller.reroll();
    expect(h.readDraft).toHaveBeenCalledWith(editor);
    expect(h.startStream).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().phase).toBe('streaming');
  });

  it('Tab / Shift+Tab 只在前 4 个胶囊间循环，并按新的人设重新生成', () => {
    const fifth: Persona = { ...DEFAULT_PERSONAS[0], id: 'p5', name: 'Fifth' };
    const h = setup(() =>
      makeSettings({ personas: [...DEFAULT_PERSONAS.map((p) => ({ ...p })), fifth] }),
    );
    const current = () => h.controller.getSnapshot().persona?.id;
    const generateCount = () => h.startStream.mock.calls.length;

    h.controller.open(composerPayload());
    expect(current()).toBe(DEFAULT_PERSONAS[0].id);
    const baseline = generateCount();

    h.controller.cyclePersona(1);
    expect(current()).toBe(DEFAULT_PERSONAS[1].id);
    h.controller.cyclePersona(1);
    h.controller.cyclePersona(1);
    expect(current()).toBe(DEFAULT_PERSONAS[3].id);
    // 第 5 个人设不进胶囊栏：再 Tab 回绕到第一个
    h.controller.cyclePersona(1);
    expect(current()).toBe(DEFAULT_PERSONAS[0].id);
    expect(MAX_PILLS).toBe(4);
    expect(generateCount()).toBe(baseline + 4);

    h.controller.cyclePersona(-1);
    expect(current()).toBe(DEFAULT_PERSONAS[3].id);
  });

  it('切换人设时中断旧请求，旧请求迟到的回调被丢弃', () => {
    const h = setup();
    h.controller.open(composerPayload());
    const stale = h.handlers[0]!;

    h.controller.selectPersona(DEFAULT_PERSONAS[1].id);
    expect(h.aborts[0]).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().raw).toBe('');

    stale.onChunk('late text from the old request');
    stale.onDone();
    expect(h.controller.getSnapshot()).toMatchObject({
      raw: '',
      phase: 'streaming',
      persona: { id: DEFAULT_PERSONAS[1].id },
    });

    h.handlers[1]!.onChunk('fresh');
    expect(h.controller.getSnapshot().raw).toBe('fresh');
  });

  it('重新打开会中断上一轮尚未结束的请求', () => {
    const h = setup();
    h.controller.open(composerPayload());
    h.controller.open(tweetPayload());
    expect(h.aborts[0]).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().mode).toBe('tweet');
  });

  it('请求出错后内联显示原因，重试会重新生成', () => {
    const h = setup();
    h.controller.open(composerPayload());
    h.handlers[0]!.onError('API Key 无效或已失效 (HTTP 401)');
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      error: 'API Key 无效或已失效 (HTTP 401)',
    });

    h.controller.retry();
    expect(h.controller.getSnapshot()).toMatchObject({ phase: 'streaming', error: null });
    expect(h.startStream).toHaveBeenCalledTimes(2);
  });

  it('订阅者在每次状态变化时收到通知，取消后不再收到', () => {
    const h = setup();
    const listener = vi.fn();
    const unsubscribe = h.controller.subscribe(listener);
    h.controller.open(composerPayload());
    const afterOpen = listener.mock.calls.length;
    expect(afterOpen).toBeGreaterThan(0);

    h.handlers[0]!.onChunk('x');
    expect(listener).toHaveBeenCalledTimes(afterOpen + 1);

    unsubscribe();
    h.handlers[0]!.onDone();
    expect(listener).toHaveBeenCalledTimes(afterOpen + 1);
  });
});

describe('PopoverController：按原帖语种自动选人设', () => {
  const [indie, jp, meme, zh] = DEFAULT_PERSONAS;
  const personaOf = (h: Harness) => h.controller.getSnapshot().persona?.id;

  it('日文推文 → JP Daily；中文推文 → 中文克制；首个请求就是对应语区的人设', () => {
    const h = setup();
    h.controller.open(tweetPayload('TypeScriptの型パズル、楽しい'));
    expect(personaOf(h)).toBe(jp.id);
    expect(h.controller.getSnapshot()).toMatchObject({ autoPicked: true, lang: { code: 'ja', label: 'JA' }, pillStart: 0 });
    expect(h.startStream).toHaveBeenCalledTimes(1);
    expect(h.startStream.mock.calls[0]?.[0]).toMatchObject({ mode: 'tweet', tweetAction: 'reply' });

    h.controller.open(tweetPayload('今天把 CI 时间砍了一半'));
    expect(personaOf(h)).toBe(zh.id);
  });

  it('同语区有两个人设时默认人设优先；命中默认人设不算自动选择', () => {
    const h = setup(() => makeSettings({ defaultPersonaId: meme.id }));
    h.controller.open(tweetPayload());
    expect(personaOf(h)).toBe(meme.id);
    expect(h.controller.getSnapshot().autoPicked).toBe(false);
  });

  it('原帖语种没有对应人设：用 auto 人设，再没有就回退到默认人设', () => {
    const auto: Persona = { ...indie, id: 'auto', name: 'Auto', targetLang: 'auto' };
    const h = setup(() => makeSettings({ personas: [indie, jp, auto].map((p) => ({ ...p })), defaultPersonaId: indie.id }));
    h.controller.open(tweetPayload('No tengo ni idea de lo que estoy haciendo'));
    expect(personaOf(h)).toBe(auto.id);

    const plain = setup();
    plain.controller.open(tweetPayload('No tengo ni idea de lo que estoy haciendo'));
    expect(personaOf(plain)).toBe(indie.id);
    expect(plain.controller.getSnapshot().autoPicked).toBe(false);
  });

  it('关闭自动识别后一律用默认人设，但语种角标照常显示', () => {
    const h = setup(() => makeSettings({ autoDetectLang: false }));
    h.controller.open(tweetPayload('TypeScriptの型パズル、楽しい'));
    expect(personaOf(h)).toBe(indie.id);
    expect(h.controller.getSnapshot()).toMatchObject({ autoPicked: false, lang: { code: 'ja' } });
  });

  it('自动选中的人设排在第 5 位之后：胶囊窗口平移到它；Tab 回默认人设时窗口再移回去', () => {
    const late: Persona = { ...jp, id: 'ja-late', name: 'JP Late' };
    const h = setup(() =>
      makeSettings({
        personas: [
          { ...indie },
          { ...meme },
          { ...zh },
          { ...indie, id: 'en-2', name: 'EN 2' },
          { ...indie, id: 'en-3', name: 'EN 3' },
          late,
        ],
        defaultPersonaId: indie.id,
      }),
    );
    h.controller.open(tweetPayload('ビブコーディング、楽しい'));
    expect(personaOf(h)).toBe(late.id);
    expect(h.controller.getSnapshot().pillStart).toBe(2); // 窗口 [2..5]，末尾对齐第 6 个人设

    h.controller.cyclePersona(1);
    expect(personaOf(h)).toBe(indie.id);
    expect(h.controller.getSnapshot().pillStart).toBe(0);
  });

  it('自动选择后按 Tab 直接回到默认人设，之后按列表顺序继续', () => {
    const h = setup();
    h.controller.open(tweetPayload('TypeScriptの型パズル、楽しい'));
    expect(personaOf(h)).toBe(jp.id);

    h.controller.cyclePersona(1);
    expect(personaOf(h)).toBe(indie.id);
    expect(h.controller.getSnapshot().autoPicked).toBe(false);

    h.controller.cyclePersona(1);
    expect(personaOf(h)).toBe(jp.id);
    h.controller.cyclePersona(-1);
    expect(personaOf(h)).toBe(indie.id);
  });

  it('回复框（composer 模式带被回复的推文）同样按对方语种挑人设', () => {
    const h = setup();
    h.controller.open({
      ...composerPayload('这个思路不错'),
      tweetContext: { authorHandle: 'someone', tweetText: 'vibe coding is just sunk cost', articleEl: {} as HTMLElement },
    });
    expect(personaOf(h)).toBe(indie.id);
    h.controller.open({
      ...composerPayload('这个思路不错'),
      tweetContext: { authorHandle: 'someone', tweetText: 'ビブコーディング、楽しい', articleEl: {} as HTMLElement },
    });
    expect(personaOf(h)).toBe(jp.id);
    // 回复框语境只用来挑人设，不进 prompt
    expect(h.startStream.mock.calls.at(-1)?.[0]).toMatchObject({ mode: 'composer', tweetContext: undefined });
  });
});

describe('PopoverController：回复 / 引用', () => {
  it('Q 切到引用：中断当前请求并重新生成，请求带上 tweetAction', () => {
    const h = setup();
    h.controller.open(tweetPayload());
    h.controller.toggleTweetAction();
    expect(h.aborts[0]).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot()).toMatchObject({ tweetAction: 'quote', phase: 'streaming', payload: { tweetAction: 'quote' } });
    expect(h.startStream).toHaveBeenCalledTimes(2);
    expect(h.startStream.mock.calls[1]?.[0]).toMatchObject({ tweetAction: 'quote' });

    h.controller.toggleTweetAction();
    expect(h.startStream.mock.calls[2]?.[0]).toMatchObject({ tweetAction: 'reply' });
  });

  it('composer 模式不响应 Q', () => {
    const h = setup();
    h.controller.open(composerPayload());
    h.controller.toggleTweetAction();
    expect(h.startStream).toHaveBeenCalledTimes(1);
  });

  it('改为回复但不重新生成：保留已生成的候选，不发新请求', () => {
    const h = setup();
    h.controller.open(tweetPayload());
    h.controller.toggleTweetAction();
    const stream = h.handlers[1]!;
    stream.onChunk('one===VARIANT===two===VARIANT===three');
    stream.onDone();

    h.controller.setTweetAction('reply', { regenerate: false });
    expect(h.controller.getSnapshot()).toMatchObject({ tweetAction: 'reply', phase: 'done', variants: ['one', 'two', 'three'] });
    expect(h.startStream).toHaveBeenCalledTimes(2);
  });
});

describe('PopoverController：tweet 模式上屏', () => {
  const ready = (h: Harness): void => {
    h.controller.open(tweetPayload());
    h.handlers[0]!.onChunk('one===VARIANT===two===VARIANT===three');
    h.handlers[0]!.onDone();
  };

  it('先打开目标编辑器，再把选中的版本写进去并关闭浮窗', async () => {
    const h = setup();
    ready(h);
    h.controller.pick(1);
    await flush();
    expect(h.openTweetEditor).toHaveBeenCalledTimes(1);
    expect(h.openTweetEditor.mock.calls[0]?.[0]).toMatchObject({ mode: 'tweet', tweetAction: 'reply' });
    expect(h.writeBack).toHaveBeenCalledWith(expect.objectContaining({ mode: 'tweet' }), 'two', h.editor);
    expect(h.controller.isOpen).toBe(false);
  });

  it('引用模式下打开的是引用编辑器', async () => {
    const h = setup();
    ready(h);
    h.controller.toggleTweetAction();
    h.handlers[1]!.onChunk('q1===VARIANT===q2===VARIANT===q3');
    h.handlers[1]!.onDone();
    h.controller.pick(0);
    await flush();
    expect(h.openTweetEditor.mock.calls[0]?.[0]).toMatchObject({ tweetAction: 'quote' });
    expect(h.writeBack).toHaveBeenCalledWith(expect.anything(), 'q1', h.editor);
  });

  it('编辑器打不开：留在浮窗里报错并复制候选，重试成功后写入', async () => {
    const h = setup();
    ready(h);
    h.openTweetEditor.mockResolvedValueOnce(null);
    h.controller.pick(0);
    await flush();
    expect(h.controller.isOpen).toBe(true);
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      error: '无法打开回复框',
      busy: false,
      pendingPick: { index: 0, text: 'one', copied: true },
    });
    expect(h.copyText).toHaveBeenCalledWith('one');
    expect(h.writeBack).not.toHaveBeenCalled();

    h.controller.retry();
    await flush();
    expect(h.writeBack).toHaveBeenCalledWith(expect.anything(), 'one', h.editor);
    expect(h.controller.isOpen).toBe(false);
  });

  it('等待编辑器期间不重复触发；按 Esc 关闭后迟到的编辑器不再写入', async () => {
    const h = setup();
    ready(h);
    let resolve!: (editor: HTMLElement | null) => void;
    h.openTweetEditor.mockImplementationOnce(() => new Promise<HTMLElement | null>((r) => (resolve = r)));
    h.controller.pick(0);
    h.controller.pick(2);
    expect(h.openTweetEditor).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().busy).toBe(true);

    h.controller.close();
    resolve(h.editor);
    await flush();
    expect(h.writeBack).not.toHaveBeenCalled();
    expect(h.controller.getSnapshot().busy).toBe(false);
  });
});
