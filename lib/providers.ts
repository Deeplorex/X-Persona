/**
 * LLM 服务商预设：配置页只需选服务商、填 Key、选模型。
 *
 * 不单独存 provider 字段——服务商由已保存的 apiBaseUrl 反推（见 providerFromBaseUrl），
 * 这样旧配置、导入的配置、手填的中转网关地址都不需要迁移。
 * 所有预设都是 OpenAI 兼容的 chat/completions 接口，Bearer 鉴权。
 */
export interface ProviderPreset {
  id: string;
  /** 展示名（品牌名，不翻译） */
  name: string;
  /** 已含版本前缀，拼 /chat/completions 即可 */
  baseUrl: string;
  /** 常用模型，排在最前的作为切换到该服务商时的默认模型；不在列表里的走手动填写 */
  models: readonly string[];
  /** 申请 Key 的控制台，配置页提示里给出链接 */
  consoleUrl: string;
}

export const CUSTOM_PROVIDER_ID = 'custom';

/** 任意 OpenAI 兼容网关 / 中转：地址与模型都手动填 */
export const CUSTOM_PROVIDER: ProviderPreset = {
  id: CUSTOM_PROVIDER_ID,
  name: '',
  baseUrl: '',
  models: [],
  consoleUrl: '',
};

export const PROVIDERS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    consoleUrl: 'https://platform.openai.com/api-keys',
    models: ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4o', 'gpt-5-mini', 'gpt-5'],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    consoleUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    consoleUrl: 'https://aistudio.google.com/apikey',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    models: ['claude-haiku-4-5', 'claude-sonnet-4-5', 'claude-opus-4-1'],
  },
  {
    id: 'moonshot',
    name: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    consoleUrl: 'https://platform.moonshot.cn/console/api-info',
    models: ['kimi-k2-turbox', 'kimi-latest', 'moonshot-v1-8k'],
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    consoleUrl: 'https://open.bigmodel.cn',
    models: ['glm-4.5-air', 'glm-4.6', 'glm-4-flash'],
  },
  {
    id: 'qwen',
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    consoleUrl: 'https://bailian.console.aliyun.com',
    models: ['qwen-plus', 'qwen-turbo', 'qwen3-max'],
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    consoleUrl: 'https://console.x.ai',
    models: ['grok-4-fast-non-reasoning', 'grok-4-fast', 'grok-3-mini'],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    consoleUrl: 'https://openrouter.ai/keys',
    models: ['openai/gpt-4.1-mini', 'anthropic/claude-haiku-4.5', 'google/gemini-2.5-flash', 'deepseek/deepseek-chat'],
  },
];

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

/** 由接口地址反推服务商；不匹配任何预设（中转、自建网关、自填地址）即视为自定义 */
export function providerFromBaseUrl(baseUrl: string): ProviderPreset {
  const target = normalizeUrl(baseUrl);
  return PROVIDERS.find((preset) => normalizeUrl(preset.baseUrl) === target) ?? CUSTOM_PROVIDER;
}

/** 当前模型是否在该服务商的预设列表里；不在的话配置页改为手动填写 */
export function isPresetModel(preset: ProviderPreset, model: string): boolean {
  return preset.models.includes(model.trim());
}
