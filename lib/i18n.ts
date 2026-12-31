/**
 * 中英文双语界面文案（EN / 中文）与语言解析。
 *
 * 所有用户可见文案集中在此处，确保 options / popover / injected buttons /
 * background / LLM / storage 错误提示保持完全一致。
 */
import { browser } from 'wxt/browser';
import type { TargetLang, UiLangSetting, UiLocale } from './types';

function detectBrowserLanguage(): string {
  try {
    const uiLang = browser?.i18n?.getUILanguage?.();
    if (uiLang) return uiLang;
  } catch {
    // Node 测试环境或无 i18n API 时继续回退
  }
  if (typeof document !== 'undefined' && typeof globalThis.navigator?.language === 'string') {
    return globalThis.navigator.language;
  }
  return '';
}

/** 将配置项（auto / zh / en）解析为实际界面语言 */
export function resolveUiLocale(setting?: UiLangSetting): UiLocale {
  if (setting === 'zh' || setting === 'en') return setting;
  const detected = detectBrowserLanguage().trim();
  if (!detected) return 'zh';
  return /^zh\b/i.test(detected) ? 'zh' : 'en';
}

export interface Messages {
  options: {
    pageTitle: string;
    subtitle: string;
    loading: string;
    loadError: (error: string) => string;
    uiLangLabel: string;
    apiTitle: string;
    apiDesc: string;
    providerLabel: string;
    providerHint: string;
    customProvider: string;
    apiBaseUrlLabel: string;
    apiBaseUrlHint: string;
    apiKeyLabel: string;
    apiKeyHint: string;
    getKeyAt: string;
    showKey: string;
    hideKey: string;
    modelLabel: string;
    modelHint: string;
    modelCustomHint: string;
    customModel: string;
    modelCustomPlaceholder: string;
    testBtn: string;
    testingBtn: string;
    testNoResult: string;
    testSendFail: (error: string) => string;
    invalidBaseUrl: string;
    missingApiKey: string;
    missingModel: string;
    apiSavedToast: string;
    unsavedChanges: string;
    discard: string;
    save: string;
    personasTitle: string;
    personasDesc: (pillCount: number) => string;
    resetDefaults: string;
    resetDefaultsConfirm: string;
    resetDefaultsToast: string;
    langLabels: Record<TargetLang, string>;
    pillBadge: (num: number) => string;
    noPromptYet: string;
    personaMeta: (maxChars: number, variants: number) => string;
    dragToReorder: string;
    defaultPersonaTitle: string;
    setDefaultPersonaTitle: string;
    defaultPersonaAria: string;
    setDefaultPersonaAria: string;
    moveUp: string;
    moveDown: string;
    edit: string;
    delete: string;
    keepOnePersona: string;
    deletePersonaConfirm: (name: string) => string;
    deletedPersonaToast: string;
    createPersona: string;
    fieldName: string;
    namePlaceholder: string;
    fieldTargetLang: string;
    fieldSystemPrompt: string;
    promptPlaceholder: string;
    promptHint: string;
    fieldMaxChars: string;
    fieldVariants: string;
    errPersonaName: string;
    errPersonaPrompt: string;
    errPersonaMaxChars: string;
    errPersonaVariants: string;
    createdPersonaToast: string;
    savedPersonaToast: string;
    cancel: string;
    createSubmit: string;
    savePersonaSubmit: string;
    triggersTitle: string;
    triggersDesc: string;
    enableComposerLabel: string;
    enableComposerHint: string;
    enableTweetLabel: string;
    enableTweetHint: string;
    autoDetectLabel: string;
    autoDetectHint: string;
    backupTitle: string;
    backupDesc: string;
    exportJson: string;
    includeApiKey: string;
    importJson: string;
    importHint: string;
    exportedWithKeyToast: string;
    exportedToast: string;
    importedToast: string;
    importFailedPrefix: (message: string) => string;
    importFailedFallback: string;
    privacyFooter: string;
  };
  popover: {
    noKeyTitle: string;
    noKeyHint: string;
    goToSettings: string;
    emptyDraftTitle: string;
    emptyDraftHint: string;
    rereadDraft: string;
    insertFailedFallback: string;
    copiedToClipboard: string;
    retry: string;
    switchToReply: string;
    requestFailedFallback: string;
    regenerateTitle: string;
    regenerateAria: string;
    settingsTitle: string;
    settingsAria: string;
    noModelSet: string;
    footerTweet: string;
    footerComposer: string;
    noTweetText: string;
    replyingToPrefix: (who: string) => string;
    replyingPrefix: string;
    langAutoTitle: string;
    langTitle: string;
    langAria: (name: string) => string;
    actionGroupAria: string;
    replyLabel: string;
    replyTitle: string;
    quoteLabel: string;
    quoteTitle: string;
  };
  buttons: {
    composer: string;
    tweet: string;
  };
  controller: {
    cannotOpenQuote: string;
    cannotOpenReply: string;
  };
  stream: {
    bgNoResponse: string;
    disconnectedDetail: (detail: string) => string;
    disconnected: string;
    cannotConnect: string;
    requestFailed: string;
  };
  llm: {
    statusLabels: Record<number, string>;
    serverError: string;
    redirected: string;
    requestFailed: string;
    htmlResponse: string;
    withDetail: (label: string, status: number, detail: string) => string;
    withoutDetail: (label: string, status: number) => string;
    aborted: string;
    networkError: string;
    failedWithMessage: (message: string) => string;
    emptyResponseBody: string;
  };
  background: {
    noApiKeyStream: string;
    noPersona: string;
    missingApiKeyTest: string;
    missingModelTest: string;
    notOpenAiFormat: string;
    timeoutSeconds: (seconds: number) => string;
  };
  storage: {
    invalidJson: string;
    notObject: string;
    missingSettings: string;
    invalidPersonas: string;
  };
}

const ZH: Messages = {
  options: {
    pageTitle: 'X-Persona 设置',
    subtitle: '多语区运营助手 · 自带 API Key（BYOK）',
    loading: '正在读取配置…',
    loadError: (error) => `读取配置失败：${error}。请重新加载插件后再试。`,
    uiLangLabel: '界面语言',
    apiTitle: 'API 配置',
    apiDesc: '选服务商、填 Key、选模型即可，直连 OpenAI 兼容接口；密钥只在本机保存。',
    providerLabel: '服务商',
    providerHint: '列表里没有的服务商或中转网关，选「自定义」并填写其 Base URL。',
    customProvider: '自定义（OpenAI 兼容）',
    apiBaseUrlLabel: 'API Base URL',
    apiBaseUrlHint: 'OpenAI 兼容网关的地址，需包含版本前缀，例如 /v1。',
    apiKeyLabel: 'API Key',
    apiKeyHint: '以密码形式脱敏展示；仅在发起请求时由插件后台读取。',
    getKeyAt: '申请 Key：',
    showKey: '显示',
    hideKey: '隐藏',
    modelLabel: 'Model',
    modelHint: '该服务商的常用模型；选「其他模型」可手动填写任意模型 ID。',
    modelCustomHint: '填写网关支持的模型 ID，例如 deepseek-chat、gpt-4.1-mini。',
    customModel: '其他模型…',
    modelCustomPlaceholder: '模型 ID，例如 gpt-4.1-mini',
    testBtn: '测试连通',
    testingBtn: '测试中…',
    testNoResult: '插件后台没有返回结果',
    testSendFail: (error) => `测试请求发送失败：${error}`,
    invalidBaseUrl: 'Base URL 需以 http:// 或 https:// 开头',
    missingApiKey: '请填写 API Key',
    missingModel: '请填写模型名',
    apiSavedToast: 'API 配置已保存',
    unsavedChanges: 'API 配置有未保存的修改',
    discard: '放弃',
    save: '保存',
    personasTitle: '人设管理',
    personasDesc: (pillCount) => `每人设对应一个语区的语气与禁忌；排序前 ${pillCount} 位会显示在浮窗顶部的胶囊栏。`,
    resetDefaults: '恢复默认',
    resetDefaultsConfirm: '恢复内置的 4 套人设？当前所有自定义人设都会被替换。',
    resetDefaultsToast: '已恢复默认人设',
    langLabels: {
      en: 'EN · 英文',
      ja: 'JA · 日文',
      zh: 'ZH · 中文',
      auto: 'AUTO · 自动跟随',
    },
    pillBadge: (num) => `胶囊 ${num}`,
    noPromptYet: '（尚未填写 Prompt）',
    personaMeta: (maxChars, variants) => `${maxChars} 字 · ${variants} 版`,
    dragToReorder: '拖动排序',
    defaultPersonaTitle: '默认人设（浮窗打开时选中）',
    setDefaultPersonaTitle: '设为默认人设',
    defaultPersonaAria: '默认人设',
    setDefaultPersonaAria: '设为默认人设',
    moveUp: '上移',
    moveDown: '下移',
    edit: '编辑',
    delete: '删除',
    keepOnePersona: '至少保留一个人设',
    deletePersonaConfirm: (name) => `删除人设「${name}」？`,
    deletedPersonaToast: '已删除人设',
    createPersona: '新建人设',
    fieldName: '名称',
    namePlaceholder: '例如 EN Indie',
    fieldTargetLang: '目标语区',
    fieldSystemPrompt: 'System Prompt',
    promptPlaceholder: '例如：You are an indie developer on English tech X. Short sentences, dry humor…',
    promptHint: '输出协议与去 AI 味自然口语规则会自动拼接，这里只写你想要的人设风格即可。',
    fieldMaxChars: '单条字数上限',
    fieldVariants: '版本数',
    errPersonaName: '请填写人设名称',
    errPersonaPrompt: '请填写 System Prompt',
    errPersonaMaxChars: '单条上限需为 20 – 25000 之间的整数',
    errPersonaVariants: '版本数需为 1 – 3 的整数（对应键盘 1-3）',
    createdPersonaToast: '已新建人设',
    savedPersonaToast: '已保存人设',
    cancel: '取消',
    createSubmit: '创建人设',
    savePersonaSubmit: '保存人设',
    triggersTitle: '入口与回复',
    triggersDesc: '控制 X 页面上的注入位置和回复时的人设选择；修改后立即生效。',
    enableComposerLabel: '启用发帖工具栏按钮',
    enableComposerHint: '在发帖框 / 回复框的工具栏注入 X-Persona 图标。',
    enableTweetLabel: '启用信息流推文按钮',
    enableTweetHint: '在每条推文底部操作栏右侧注入 X-Persona 图标。',
    autoDetectLabel: '按对方语种自动选人设',
    autoDetectHint: '识别原帖语种（英 / 日 / 中等），直接用对应语区的人设，省掉 Tab 切换和重复请求；没有对应语种的人设时用 auto 或默认人设。',
    backupTitle: '配置备份',
    backupDesc: '导出为 JSON 文件；导入会覆盖当前的全部配置。',
    exportJson: '导出 JSON',
    includeApiKey: '包含 API Key',
    importJson: '导入 JSON',
    importHint: '导入会覆盖 API 配置、人设、入口开关与回复设置。',
    exportedWithKeyToast: '已导出（含 API Key，请妥善保管文件）',
    exportedToast: '已导出配置',
    importedToast: '配置已导入',
    importFailedPrefix: (message) => `导入失败：${message}`,
    importFailedFallback: '导入失败',
    privacyFooter: 'API Key 与全部配置只保存在本机 chrome.storage.local，不上传任何服务器。插件只负责生成草稿并填入编辑器，不会自动发布。',
  },
  popover: {
    noKeyTitle: '尚未配置 API Key',
    noKeyHint: '使用你自己的 Key，兼容 OpenAI 格式接口',
    goToSettings: '前往配置',
    emptyDraftTitle: '请先在输入框输入草稿',
    emptyDraftHint: '写好后按 R 重新生成',
    rereadDraft: '重新读取草稿',
    insertFailedFallback: '上屏失败',
    copiedToClipboard: '选中的内容已复制到剪贴板',
    retry: '重试',
    switchToReply: '改为回复',
    requestFailedFallback: '请求失败',
    regenerateTitle: '重新生成 (R)',
    regenerateAria: '重新生成',
    settingsTitle: '设置',
    settingsAria: '设置',
    noModelSet: '未设置模型',
    footerTweet: 'Tab 人设 · Q 回复/引用 · 1-3 上屏 · Esc 关闭',
    footerComposer: 'Tab 人设 · 1-3 上屏 · Esc 关闭',
    noTweetText: '（这条推文没有文字内容）',
    replyingToPrefix: (who) => `回复 ${who}: `,
    replyingPrefix: '回复: ',
    langAutoTitle: '已按原帖语种自动选择人设（Tab 回到默认人设）',
    langTitle: '原帖语种',
    langAria: (name) => `原帖语种：${name}`,
    actionGroupAria: '回应方式',
    replyLabel: '回复',
    replyTitle: '回复：直接回复对方 (Q)',
    quoteLabel: '引用',
    quoteTitle: '引用：发到你主页的评论，下方嵌入原帖 (Q)',
  },
  buttons: {
    composer: '用 X-Persona 改写（Ctrl/⌘ + Shift + K）',
    tweet: '用 X-Persona 生成回复',
  },
  controller: {
    cannotOpenQuote: '无法打开引用编辑器，可能没有这条推文的引用权限',
    cannotOpenReply: '无法打开回复框',
  },
  stream: {
    bgNoResponse: '插件后台未响应（可能刚更新或重载过插件），请刷新页面后重试',
    disconnectedDetail: (detail) => `连接中断：${detail}`,
    disconnected: '连接已中断',
    cannotConnect: '无法连接到插件后台，请重新加载插件后刷新页面',
    requestFailed: '请求失败',
  },
  llm: {
    statusLabels: {
      400: '请求参数不合法',
      401: 'API Key 无效或已失效',
      403: '无权访问该模型',
      404: '接口地址或模型不存在',
      408: '请求超时',
      413: '请求体过大',
      422: '请求参数不合法',
      429: '请求过于频繁或额度不足',
    },
    serverError: '模型服务端错误',
    redirected: '请求被重定向',
    requestFailed: '请求失败',
    htmlResponse: '接口返回了网页而非 API 响应，可能被网关或登录页拦截',
    withDetail: (label, status, detail) => `${label} (HTTP ${status})：${detail}`,
    withoutDetail: (label, status) => `${label} (HTTP ${status})`,
    aborted: '请求已取消',
    networkError: '无法连接到接口，请检查 Base URL、网络或代理设置',
    failedWithMessage: (message) => `请求失败：${message}`,
    emptyResponseBody: '接口没有返回响应体',
  },
  background: {
    noApiKeyStream: '尚未配置 API Key，请前往配置页填写',
    noPersona: '没有人设可用，请前往配置页新建',
    missingApiKeyTest: '请先填写 API Key',
    missingModelTest: '请先填写模型名',
    notOpenAiFormat: '接口可达，但响应不是 OpenAI 兼容格式',
    timeoutSeconds: (seconds) => `超过 ${seconds} 秒未响应`,
  },
  storage: {
    invalidJson: '不是合法的 JSON 文件',
    notObject: '文件内容不是配置对象',
    missingSettings: '文件里缺少 settings 字段',
    invalidPersonas: '人设数据格式不正确，未导入任何内容',
  },
};

const EN: Messages = {
  options: {
    pageTitle: 'X-Persona Settings',
    subtitle: 'Native multi-language X assistant · Bring Your Own Key (BYOK)',
    loading: 'Loading settings…',
    loadError: (error) => `Failed to load settings: ${error}. Reload the extension and try again.`,
    uiLangLabel: 'Interface language',
    apiTitle: 'API Configuration',
    apiDesc: 'Pick a provider, paste your key, choose a model. Direct OpenAI-compatible API calls; keys stay strictly on this device.',
    providerLabel: 'Provider',
    providerHint: 'For a provider or relay gateway that is not listed, choose Custom and enter its Base URL.',
    customProvider: 'Custom (OpenAI-compatible)',
    apiBaseUrlLabel: 'API Base URL',
    apiBaseUrlHint: 'The OpenAI-compatible gateway address, including the version prefix such as /v1.',
    apiKeyLabel: 'API Key',
    apiKeyHint: 'Masked in storage view; read only by the background worker when sending requests.',
    getKeyAt: 'Get a key: ',
    showKey: 'Show',
    hideKey: 'Hide',
    modelLabel: 'Model',
    modelHint: 'Common models for this provider. Choose "Other model" to enter any model ID.',
    modelCustomHint: 'Enter a model ID your gateway supports, e.g. deepseek-chat or gpt-4.1-mini.',
    customModel: 'Other model…',
    modelCustomPlaceholder: 'Model ID, e.g. gpt-4.1-mini',
    testBtn: 'Test Connection',
    testingBtn: 'Testing…',
    testNoResult: 'No response from extension background worker',
    testSendFail: (error) => `Failed to send test request: ${error}`,
    invalidBaseUrl: 'Base URL must start with http:// or https://',
    missingApiKey: 'Please enter an API Key',
    missingModel: 'Please enter a model name',
    apiSavedToast: 'API settings saved',
    unsavedChanges: 'Unsaved API changes',
    discard: 'Discard',
    save: 'Save',
    personasTitle: 'Personas',
    personasDesc: (pillCount) => `Each persona defines voice and rules for a target region. The first ${pillCount} appear in the popover pill bar.`,
    resetDefaults: 'Reset Defaults',
    resetDefaultsConfirm: 'Restore the 4 built-in personas? All current custom personas will be replaced.',
    resetDefaultsToast: 'Default personas restored',
    langLabels: {
      en: 'EN · English',
      ja: 'JA · Japanese',
      zh: 'ZH · Chinese',
      auto: 'AUTO · Auto-detect',
    },
    pillBadge: (num) => `Pill ${num}`,
    noPromptYet: '(No prompt yet)',
    personaMeta: (maxChars, variants) => `${maxChars} chars · ${variants} variants`,
    dragToReorder: 'Drag to reorder',
    defaultPersonaTitle: 'Default persona (selected when popover opens)',
    setDefaultPersonaTitle: 'Set as default persona',
    defaultPersonaAria: 'Default persona',
    setDefaultPersonaAria: 'Set as default persona',
    moveUp: 'Move up',
    moveDown: 'Move down',
    edit: 'Edit',
    delete: 'Delete',
    keepOnePersona: 'Keep at least one persona',
    deletePersonaConfirm: (name) => `Delete persona "${name}"?`,
    deletedPersonaToast: 'Persona deleted',
    createPersona: 'New Persona',
    fieldName: 'Name',
    namePlaceholder: 'e.g. EN Indie',
    fieldTargetLang: 'Target Language',
    fieldSystemPrompt: 'System Prompt',
    promptPlaceholder: 'e.g. You are an indie developer on English tech X. Short sentences, dry humor…',
    promptHint: 'Output format and natural human-writing rules are appended automatically. Focus on persona voice here.',
    fieldMaxChars: 'Max Characters',
    fieldVariants: 'Variants',
    errPersonaName: 'Please enter a persona name',
    errPersonaPrompt: 'Please enter a System Prompt',
    errPersonaMaxChars: 'Max characters must be an integer between 20 and 25000',
    errPersonaVariants: 'Variants must be an integer between 1 and 3 (keys 1-3)',
    createdPersonaToast: 'Persona created',
    savedPersonaToast: 'Persona saved',
    cancel: 'Cancel',
    createSubmit: 'Create Persona',
    savePersonaSubmit: 'Save Persona',
    triggersTitle: 'Triggers & Replies',
    triggersDesc: 'Control where icons are injected on X and how reply personas are picked. Changes apply immediately.',
    enableComposerLabel: 'Show composer toolbar icon',
    enableComposerHint: 'Inject the X-Persona icon into post and reply composer toolbars.',
    enableTweetLabel: 'Show timeline post icon',
    enableTweetHint: 'Inject the X-Persona icon on the right side of each post action bar.',
    autoDetectLabel: 'Auto-select persona by language',
    autoDetectHint: 'Detect the source post language (EN / JA / ZH, etc.) and pick a matching persona on the first request. Falls back to auto or default when none matches.',
    backupTitle: 'Backup & Restore',
    backupDesc: 'Export settings as JSON. Importing overwrites your current configuration.',
    exportJson: 'Export JSON',
    includeApiKey: 'Include API Key',
    importJson: 'Import JSON',
    importHint: 'Importing overwrites API settings, personas, trigger toggles, and reply preferences.',
    exportedWithKeyToast: 'Exported (includes API Key — keep this file safe)',
    exportedToast: 'Settings exported',
    importedToast: 'Settings imported',
    importFailedPrefix: (message) => `Import failed: ${message}`,
    importFailedFallback: 'Import failed',
    privacyFooter: 'API keys and settings are stored only in local chrome.storage.local and never uploaded to any server. X-Persona only drafts text into editors and never auto-posts.',
  },
  popover: {
    noKeyTitle: 'API Key not configured',
    noKeyHint: 'Bring your own OpenAI-compatible API key',
    goToSettings: 'Open Settings',
    emptyDraftTitle: 'Type a draft in the input first',
    emptyDraftHint: 'Press R to regenerate after writing',
    rereadDraft: 'Re-read draft',
    insertFailedFallback: 'Failed to insert',
    copiedToClipboard: 'Selected draft copied to clipboard',
    retry: 'Retry',
    switchToReply: 'Switch to Reply',
    requestFailedFallback: 'Request failed',
    regenerateTitle: 'Regenerate (R)',
    regenerateAria: 'Regenerate',
    settingsTitle: 'Settings',
    settingsAria: 'Settings',
    noModelSet: 'No model',
    footerTweet: 'Tab Persona · Q Reply/Quote · 1-3 · Esc',
    footerComposer: 'Tab Persona · 1-3 Insert · Esc Close',
    noTweetText: '(No text in this post)',
    replyingToPrefix: (who) => `Replying to ${who}: `,
    replyingPrefix: 'Replying: ',
    langAutoTitle: 'Persona auto-selected by source language (Tab for default)',
    langTitle: 'Detected source language',
    langAria: (name) => `Source language: ${name}`,
    actionGroupAria: 'Response mode',
    replyLabel: 'Reply',
    replyTitle: 'Reply directly to the author (Q)',
    quoteLabel: 'Quote',
    quoteTitle: 'Quote post with your commentary above the original (Q)',
  },
  buttons: {
    composer: 'Rewrite with X-Persona (Ctrl/⌘ + Shift + K)',
    tweet: 'Draft reply with X-Persona',
  },
  controller: {
    cannotOpenQuote: 'Could not open the quote editor. Quoting may be restricted on this post.',
    cannotOpenReply: 'Could not open the reply composer',
  },
  stream: {
    bgNoResponse: 'Extension background did not respond (it may have just updated). Refresh the page and retry.',
    disconnectedDetail: (detail) => `Disconnected: ${detail}`,
    disconnected: 'Connection lost',
    cannotConnect: 'Cannot connect to extension background. Reload the extension and refresh the page.',
    requestFailed: 'Request failed',
  },
  llm: {
    statusLabels: {
      400: 'Invalid request parameters',
      401: 'Invalid or expired API Key',
      403: 'Access denied for this model',
      404: 'Endpoint URL or model not found',
      408: 'Request timed out',
      413: 'Request payload too large',
      422: 'Invalid request parameters',
      429: 'Rate limit exceeded or insufficient quota',
    },
    serverError: 'Model server error',
    redirected: 'Request was redirected',
    requestFailed: 'Request failed',
    htmlResponse: 'Received an HTML page instead of an API response (possibly blocked by a gateway or login page)',
    withDetail: (label, status, detail) => `${label} (HTTP ${status}): ${detail}`,
    withoutDetail: (label, status) => `${label} (HTTP ${status})`,
    aborted: 'Request canceled',
    networkError: 'Cannot reach endpoint. Check your Base URL, network, or proxy settings.',
    failedWithMessage: (message) => `Request failed: ${message}`,
    emptyResponseBody: 'Endpoint returned an empty response body',
  },
  background: {
    noApiKeyStream: 'API Key not configured. Open Settings to add one.',
    noPersona: 'No persona available. Create one in Settings.',
    missingApiKeyTest: 'Please enter an API Key first',
    missingModelTest: 'Please enter a model name first',
    notOpenAiFormat: 'Endpoint reachable, but response is not OpenAI-compatible',
    timeoutSeconds: (seconds) => `Timed out after ${seconds}s`,
  },
  storage: {
    invalidJson: 'Not a valid JSON file',
    notObject: 'File contents are not a configuration object',
    missingSettings: 'Missing settings field in file',
    invalidPersonas: 'Invalid persona data; nothing was imported',
  },
};

export const MESSAGES: Record<UiLocale, Messages> = { zh: ZH, en: EN };

export function getMessages(locale: UiLocale): Messages {
  return MESSAGES[locale];
}
