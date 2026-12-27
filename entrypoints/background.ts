/**
 * Background service worker。
 *
 * - BYOK SSE 流式代理：内容脚本通过长连接端口发起请求，apiKey 只在这里读取；
 *   端口断开（Esc / 切换人设）即刻 Abort 上游请求，节省 Token。
 * - 连通性测试：极简请求，返回状态与耗时。
 * - 点击插件图标 → 在新标签页打开配置页。
 */
import { browser } from 'wxt/browser';
import { getMessages, resolveUiLocale } from '@/lib/i18n';
import {
  buildHeaders,
  chatCompletionsUrl,
  extractFullText,
  httpErrorMessage,
  networkErrorMessage,
  redactSecrets,
  streamChat,
  TEST_TIMEOUT_MS,
} from '@/lib/llm';
import { buildMessages } from '@/lib/prompt';
import { loadSettings } from '@/lib/storage';
import {
  PORT_NAME,
  type ApiConfig,
  type BackgroundMessage,
  type Persona,
  type StreamRequest,
  type StreamResponse,
  type TestConnectionResult,
  type UiLocale,
} from '@/lib/types';

type Post = (message: StreamResponse) => void;

/** 处理一次 START_STREAM：读配置 → 组 Prompt → 流式转发 */
async function runStream(request: StreamRequest, signal: AbortSignal, post: Post) {
  let locale: UiLocale = 'zh';
  try {
    const settings = await loadSettings();
    locale = resolveUiLocale(settings.uiLang);
    const m = getMessages(locale).background;
    if (!settings.apiKey) {
      post({ type: 'ERROR', message: m.noApiKeyStream });
      return;
    }
    const persona: Persona | undefined =
      settings.personas.find((p) => p.id === request.personaId) ?? settings.personas[0];
    if (!persona) {
      post({ type: 'ERROR', message: m.noPersona });
      return;
    }
    const redactingPost: Post = (message) =>
      post(message.type === 'ERROR' ? { ...message, message: redactSecrets(message.message, settings.apiKey) } : message);
    const messages = buildMessages(persona, {
      mode: request.mode,
      draftText: request.draftText,
      tweetContext: request.tweetContext,
      tweetAction: request.tweetAction,
    });
    await streamChat({
      apiBaseUrl: settings.apiBaseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
      messages,
      signal,
      post: redactingPost,
      locale,
    });
  } catch (error) {
    if (!signal.aborted) post({ type: 'ERROR', message: networkErrorMessage(error, locale) });
  }
}

/** 连通性测试：使用未保存的表单配置（若有），否则使用已保存配置 */
async function testConnection(config?: ApiConfig): Promise<TestConnectionResult> {
  let apiBaseUrl = '';
  let apiKey = '';
  let model = '';
  let locale: UiLocale = 'zh';
  const started = performance.now();
  try {
    const saved = await loadSettings();
    locale = resolveUiLocale(saved.uiLang);
    const m = getMessages(locale).background;
    apiBaseUrl = config?.apiBaseUrl ?? saved.apiBaseUrl;
    apiKey = config?.apiKey ?? saved.apiKey;
    model = config?.model ?? saved.model;
    const ms = () => Math.round(performance.now() - started);

    if (!apiKey) return { ok: false, ms: ms(), message: m.missingApiKeyTest };
    if (!model.trim()) return { ok: false, ms: ms(), message: m.missingModelTest };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), TEST_TIMEOUT_MS);
    try {
      const response = await fetch(chatCompletionsUrl(apiBaseUrl), {
        method: 'POST',
        headers: buildHeaders(apiKey, false),
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], stream: false }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const message = await httpErrorMessage(response, locale);
        return { ok: false, ms: ms(), status: response.status, message: redactSecrets(message, apiKey) };
      }
      const text = extractFullText(await response.json());
      if (!text) {
        return { ok: false, ms: ms(), status: response.status, message: m.notOpenAiFormat };
      }
      return { ok: true, ms: ms(), model };
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const ms = Math.round(performance.now() - started);
    const message =
      error instanceof DOMException && error.name === 'TimeoutError'
        ? getMessages(locale).background.timeoutSeconds(TEST_TIMEOUT_MS / 1000)
        : redactSecrets(networkErrorMessage(error, locale), apiKey);
    return { ok: false, ms, message };
  }
}

function isBackgroundMessage(value: unknown): value is BackgroundMessage {
  return !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string';
}

export default defineBackground(() => {
  // 长连接：一个端口对应一次流式请求
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== PORT_NAME) return;
    const controller = new AbortController();
    let connected = true;
    let started = false;

    const post: Post = (message) => {
      if (!connected || controller.signal.aborted) return;
      try {
        port.postMessage(message);
      } catch {
        connected = false;
      }
    };

    // 端口断开 = 浮窗关闭或切换人设：立即取消上游请求
    port.onDisconnect.addListener(() => {
      connected = false;
      if (!controller.signal.aborted) controller.abort(new DOMException('aborted', 'AbortError'));
    });

    port.onMessage.addListener((message: unknown) => {
      if (started || !message || typeof message !== 'object') return;
      const request = message as StreamRequest;
      if (request.type !== 'START_STREAM') return;
      started = true;
      void runStream(request, controller.signal, post);
    });
  });

  // 一次性消息
  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isBackgroundMessage(message)) return false;
    if (message.type === 'OPEN_OPTIONS') {
      void browser.runtime.openOptionsPage().catch(() => undefined);
      sendResponse({ ok: true });
      return false;
    }
    if (message.type === 'TEST_CONNECTION') {
      void testConnection(message.config).then(sendResponse);
      return true; // 异步响应
    }
    return false;
  });

  // 点击插件图标 → 配置页（options_ui.open_in_tab = true，即新标签页打开）
  browser.action.onClicked.addListener(() => {
    void browser.runtime.openOptionsPage().catch(() => undefined);
  });
});
