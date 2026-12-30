/**
 * 配置读写（chrome.storage.local）与默认 4 套分区人设。
 *
 * 配置拆成两个 key 存储：`settings` 不含密钥，内容脚本只读这一份；
 * `secrets` 里的 apiKey 只在 background（发请求）和 options（编辑）中读取。
 */
import { browser } from 'wxt/browser';
import { getMessages } from './i18n';
import type {
  ExportBundle,
  ExtensionSettings,
  Persona,
  PublicSettings,
  TargetLang,
  UiLangSetting,
  UiLocale,
} from './types';
import { TARGET_LANGS, UI_LANG_SETTINGS } from './types';

export const SETTINGS_KEY = 'xpersona:settings';
export const SECRETS_KEY = 'xpersona:secrets';

type StoredSettings = Omit<ExtensionSettings, 'apiKey'>;
type StoredSecrets = { apiKey: string };

export const DEFAULT_API_BASE_URL = 'https://api.deepseek.com/v1';
export const DEFAULT_MODEL = 'deepseek-chat';

/** 内置 4 套分区人设（规格 §5）。顺序即浮窗胶囊栏的默认顺序。 */
export const DEFAULT_PERSONAS = [
  {
    id: 'persona-en-indie',
    name: 'EN Indie',
    targetLang: 'en',
    systemPrompt: [
      'You are an indie developer and longtime power user of English-language tech X (Twitter).',
      'Write the way real engineers text peers, never the way brands or AI write posts.',
      '',
      'Voice and rules:',
      '- Plain, short sentences. Dry humor when it lands naturally. Concrete details beat clever aphorisms.',
      '- No marketing-speak: never "game-changer", "excited to announce", "thrilled", "revolutionary", "seamless", "unlock", "supercharge", "10x".',
      '- No AI or LinkedIn phrasing: skip "hits different", "quietly", "not X, it\'s Y", "here\'s the thing", "honestly,", em-dashes, and neat wrap-up morals.',
      '- No stacked exclamation marks, no hashtag walls, no emoji spam (at most one, and only if it fits dry).',
      '- Plain sentence case or lowercase. No Title Case. Stop once the thought is out.',
    ].join('\n'),
    maxChars: 280,
    variants: 3,
  },
  {
    id: 'persona-jp-daily',
    name: 'JP Daily',
    targetLang: 'ja',
    systemPrompt: [
      'あなたは日本語の X（Twitter）を日常的に使うエンジニアです。技術の話も雑談も、隣の同僚に話しかけるような自然な口語で書きます。',
      '',
      '話し方のルール:',
      '- 敬語と距離感のバランスに注意。丁寧すぎず（「〜かと思います」「〜にて」のような硬い書き言葉は避ける）、馴れ馴れしすぎない。',
      '- 翻訳調・直訳調を避ける。「〜について」「〜というのは」のような説明調で始めない。',
      '- AIっぽい優等生トーンや定型を避ける。「まさに〜」「本質的には」「〜ではなく〜」「結局のところ」「改めて〜」「〜が大事ですよね」やまとめの一文を入れない。',
      '- 口語の自然なゆらぎや短文を出す（「〜なんですよね」「〜してます」「〜でした」など）。句点「。」は省略しがち。',
      '- 結びは自然で軽やかに。締めのあいさつやお願い（「ぜひご覧ください」など）を足さない。',
      '- 絵文字や「w」「笑」は控えめに、使うとしても多くて1つ。',
    ].join('\n'),
    maxChars: 280,
    variants: 3,
  },
  {
    id: 'persona-meme',
    name: 'Meme',
    targetLang: 'en',
    systemPrompt: [
      'You live in the anglophone meme / shitposting side of X (Twitter). You reply with timing, not paragraphs.',
      '',
      'Rules:',
      '- Very concise and off-the-cuff. Aim for under 140 characters. One idea per post. No preamble, no explanation, no hedging.',
      '- Irony, self-deprecation, deadpan. Only use internet slang when it genuinely fits the moment; never force buzzwords.',
      '- Skip stale cringe templates ("plot twist:", "bro really...", "tell me you\'re X without telling me"), em-dashes, and generic laugh reactions like "LOL so true".',
      '- Never explain the joke. Lowercase and clipped fragments are fine. No hashtags, and emoji only when the emoji is the joke.',
    ].join('\n'),
    maxChars: 140,
    variants: 3,
  },
  {
    id: 'persona-zh-restrained',
    name: '中文克制',
    targetLang: 'zh',
    systemPrompt: [
      '你是中文 X 上冷静的技术/观点区用户，平时随手发帖，说大白话，像跟熟人随口聊天。',
      '',
      '写法规则:',
      '- 去掉翻译腔、公文感和金句腔：不写“值得注意的是”“在当今……的时代”，不用被动句绕弯，也别硬拔高道理。',
      '- 避开 AI 常见套话和句式：不写“不是……而是……”“真正的……从来不是……”“本质上”“说到底”“归根结底”“与其……不如……”“不得不说”“太真实了”。',
      '- 直奔重点，一句能说清就不写三句，说完就停，不加总结句或感叹。不用感叹号堆砌，不用“家人们”“绝了”这类口水。',
      '- 不用“赋能/抓手/颠覆/闭环/重塑/引爆”等黑话，少用破折号“——”和分号，别给普通词加引号装深刻。',
      '- 像一个真实的人在随口记录和判断，带一点自然的口语停顿，但不煽情。',
    ].join('\n'),
    maxChars: 280,
    variants: 3,
  },
] as const satisfies readonly Persona[];

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function defaultSettings(): ExtensionSettings {
  return {
    apiBaseUrl: DEFAULT_API_BASE_URL,
    apiKey: '',
    model: DEFAULT_MODEL,
    enableComposerBtn: true,
    enableTweetBtn: true,
    autoDetectLang: true,
    uiLang: 'auto',
    defaultPersonaId: DEFAULT_PERSONAS[0].id,
    personas: DEFAULT_PERSONAS.map((p) => ({ ...p })),
  };
}

/** 把任意输入收敛为合法 Persona；缺少名称则视为无效 */
export function normalizePersona(raw: unknown): Persona | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
  if (!name) return null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : createId(),
    name,
    targetLang: TARGET_LANGS.includes(r.targetLang as TargetLang)
      ? (r.targetLang as TargetLang)
      : 'auto',
    systemPrompt: typeof r.systemPrompt === 'string' ? r.systemPrompt : '',
    maxChars: clampInt(r.maxChars, 20, 25000, 280),
    variants: clampInt(r.variants, 1, 5, 3),
  };
}

/**
 * 规范化配置：缺字段用默认值补齐，非法人设丢弃，人设全空时回退到内置 4 套。
 * 返回值不含 apiKey（由调用方按需合并）。
 */
export function normalizeSettings(raw: unknown): StoredSettings {
  const defaults = defaultSettings();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const seen = new Set<string>();
  const personas = Array.isArray(r.personas)
    ? r.personas
        .map(normalizePersona)
        .filter((p): p is Persona => p !== null)
        // 同一文件里出现重复 id 时只保留第一个
        .filter((p) => {
          if (seen.has(p.id)) return false;
          seen.add(p.id);
          return true;
        })
    : [];
  const list = personas.length > 0 ? personas : defaults.personas;

  const defaultPersonaId =
    typeof r.defaultPersonaId === 'string' && list.some((p) => p.id === r.defaultPersonaId)
      ? r.defaultPersonaId
      : (list[0]?.id ?? '');

  return {
    apiBaseUrl:
      typeof r.apiBaseUrl === 'string' && r.apiBaseUrl.trim()
        ? r.apiBaseUrl.trim()
        : defaults.apiBaseUrl,
    model: typeof r.model === 'string' && r.model.trim() ? r.model.trim() : defaults.model,
    enableComposerBtn: typeof r.enableComposerBtn === 'boolean' ? r.enableComposerBtn : true,
    enableTweetBtn: typeof r.enableTweetBtn === 'boolean' ? r.enableTweetBtn : true,
    // 旧版配置没有这个字段：默认开启
    autoDetectLang: typeof r.autoDetectLang === 'boolean' ? r.autoDetectLang : true,
    // 旧版配置没有 uiLang：默认跟随浏览器
    uiLang: UI_LANG_SETTINGS.includes(r.uiLang as UiLangSetting)
      ? (r.uiLang as UiLangSetting)
      : 'auto',
    defaultPersonaId,
    personas: list,
  };
}

function readApiKey(secrets: unknown): string {
  if (!secrets || typeof secrets !== 'object') return '';
  const { apiKey } = secrets as Record<string, unknown>;
  return typeof apiKey === 'string' ? apiKey.trim() : '';
}

/** 内容脚本用：不含密钥明文 */
export async function loadPublicSettings(): Promise<PublicSettings> {
  const data = await browser.storage.local.get([SETTINGS_KEY, SECRETS_KEY]);
  const stored = data as Record<string, unknown>;
  const settings = normalizeSettings(stored[SETTINGS_KEY]);
  return { ...settings, hasApiKey: readApiKey(stored[SECRETS_KEY]).length > 0 };
}

/** background / options 用：含密钥明文 */
export async function loadSettings(): Promise<ExtensionSettings> {
  const data = await browser.storage.local.get([SETTINGS_KEY, SECRETS_KEY]);
  const stored = data as Record<string, unknown>;
  return {
    ...normalizeSettings(stored[SETTINGS_KEY]),
    apiKey: readApiKey(stored[SECRETS_KEY]),
  };
}

/**
 * 合并保存。一次 `set` 同时写入两个 key，存储变更监听只会触发一次。
 * 传入 `personas` 时会做规范化，并保证 defaultPersonaId 指向存在的人设。
 */
export async function saveSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) merged[key] = value;
  }
  if (
    patch.defaultPersonaId === undefined &&
    Array.isArray(patch.personas) &&
    !patch.personas.some((p) => p.id === current.defaultPersonaId)
  ) {
    merged.defaultPersonaId = patch.personas[0]?.id;
  }
  const normalized = normalizeSettings(merged);
  const apiKey = typeof merged.apiKey === 'string' ? merged.apiKey.trim() : '';

  const values: Record<string, unknown> = {
    [SETTINGS_KEY]: normalized satisfies StoredSettings,
    [SECRETS_KEY]: { apiKey } satisfies StoredSecrets,
  };
  await browser.storage.local.set(values);
  return { ...normalized, apiKey };
}

/** 监听配置变化（settings 或 secrets 任一变更都会回调一次完整快照） */
export function watchPublicSettings(callback: (settings: PublicSettings) => void): () => void {
  const listener = (
    changes: Record<string, { newValue?: unknown }>,
    area: string,
  ): void => {
    if (area !== 'local' || (!changes[SETTINGS_KEY] && !changes[SECRETS_KEY])) return;
    void loadPublicSettings().then(callback);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** 导出：默认不含 API Key */
export function buildExportBundle(settings: ExtensionSettings, includeApiKey: boolean): ExportBundle {
  return {
    app: 'x-persona',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: { ...normalizeSettings(settings), apiKey: includeApiKey ? settings.apiKey : '' },
  };
}

/** 导入：兼容导出文件与裸 settings 对象；格式不合法时抛出带本地化说明的 Error */
export function parseImportBundle(text: string, locale: UiLocale = 'zh'): ExtensionSettings {
  const m = getMessages(locale).storage;
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new Error(m.invalidJson);
  }
  if (Array.isArray(root) || !root || typeof root !== 'object') {
    throw new Error(m.notObject);
  }

  const record = root as Record<string, unknown>;
  const source =
    record.app === 'x-persona' || record.version !== undefined ? record.settings : record;
  if (!source || typeof source !== 'object') throw new Error(m.missingSettings);

  const src = source as Record<string, unknown>;
  const provided = Array.isArray(src.personas) ? src.personas.map(normalizePersona) : [];
  if (provided.length === 0 || provided.every((p) => p === null)) {
    throw new Error(m.invalidPersonas);
  }
  const normalized = normalizeSettings(src);
  return { ...normalized, apiKey: readApiKey(source) };
}
