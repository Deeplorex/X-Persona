/**
 * X-Persona 核心类型定义。
 *
 * 三方共用：content script（浮窗）、background（流式代理）、options（配置页）。
 */

/** X 的三态主题 */
export type XTheme = 'lights-out' | 'dim' | 'default';

/** 候选版本的工作模式：发帖/回复改写、信息流语境回复 */
export type Mode = 'composer' | 'tweet';

/** 人设的目标语区；auto 表示跟随原帖/草稿语种 */
export type TargetLang = 'en' | 'ja' | 'zh' | 'auto';

/** 界面显示语言 */
export type UiLocale = 'zh' | 'en';
/** 界面语言设置：auto 表示跟随浏览器语言 */
export type UiLangSetting = 'auto' | UiLocale;

export const UI_LANG_SETTINGS: readonly UiLangSetting[] = ['auto', 'zh', 'en'];

export interface Persona {
  id: string;
  name: string;
  targetLang: TargetLang;
  systemPrompt: string;
  maxChars: number; // 默认 280
  variants: number; // 默认 3
}

/** 信息流入口的回应方式：直接回复对方，或引用到自己主页 */
export type TweetAction = 'reply' | 'quote';

export interface ExtensionSettings {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  enableComposerBtn: boolean;
  enableTweetBtn: boolean;
  /** 回复时按原帖语种自动挑同语区的人设，免去 Tab 切换带来的重复请求 */
  autoDetectLang: boolean;
  /** 界面语言：auto 跟随浏览器，或手动指定 zh / en */
  uiLang: UiLangSetting;
  defaultPersonaId: string;
  personas: Persona[];
}

/**
 * 内容脚本可见的配置视图：不含 apiKey 明文，只暴露“是否已配置”。
 * 密钥只在 background（发请求）与 options（编辑）两个上下文里读取。
 */
export type PublicSettings = Omit<ExtensionSettings, 'apiKey'> & {
  hasApiKey: boolean;
};

/** BYOK 连接参数 */
export type ApiConfig = Pick<ExtensionSettings, 'apiBaseUrl' | 'apiKey' | 'model'>;

/** 信息流推文上下文（入口 B） */
export interface TweetContext {
  authorHandle: string;
  tweetText: string;
  articleEl: HTMLElement;
}

/** 唤醒浮窗时由入口采集的全部上下文 */
export interface TriggerPayload {
  mode: Mode;
  /** 锚点矩形（注入的按钮或聚焦的编辑器） */
  anchorRect: DOMRect;
  /** 锚点元素：滚动/缩放时据此重新定位；元素被虚拟滚动卸载时关闭浮窗 */
  anchorEl?: HTMLElement;
  draftText?: string;
  editorEl?: HTMLElement;
  /**
   * tweet 模式下是要回应的推文；
   * composer 模式下仅当编辑器是回复框时存在，指向被回复的推文（只用来判断对方语种）
   */
  tweetContext?: TweetContext;
  /** tweet 模式：回复还是引用，默认回复 */
  tweetAction?: TweetAction;
}

/** OpenAI 兼容的 chat message */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

// Content <-> Background 长连接消息协议
export const PORT_NAME = 'llm-stream';

export type StreamRequest = {
  type: 'START_STREAM';
  mode: Mode;
  personaId: string;
  draftText?: string;
  tweetContext?: { authorHandle: string; tweetText: string };
  tweetAction?: TweetAction;
};

export type StreamResponse =
  | { type: 'CHUNK'; delta: string }
  | { type: 'DONE' }
  | { type: 'ERROR'; message: string };

// Content / Options -> Background 一次性消息
export type BackgroundMessage =
  /** 连通性测试；省略 config 时使用已保存的配置 */
  | { type: 'TEST_CONNECTION'; config?: ApiConfig }
  | { type: 'OPEN_OPTIONS' };

export type TestConnectionResult =
  | { ok: true; ms: number; model: string }
  | { ok: false; ms: number; message: string; status?: number };

/** JSON 导出文件结构 */
export interface ExportBundle {
  app: 'x-persona';
  version: 1;
  exportedAt: string;
  settings: ExtensionSettings;
}

export const TARGET_LANGS: readonly TargetLang[] = ['en', 'ja', 'zh', 'auto'];

export const TARGET_LANG_LABELS: Record<TargetLang, string> = {
  en: 'EN',
  ja: 'JA',
  zh: 'ZH',
  auto: 'AUTO',
};
