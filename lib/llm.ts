/**
 * LLM 请求的纯逻辑层：URL 拼接、SSE 解析、错误归一化、流式读取。
 * 不直接依赖扩展 API，方便在 Node 里用伪造的 fetch 做单元测试。
 */
import { getMessages } from './i18n';
import type { ChatMessage, StreamResponse, UiLocale } from './types';

/** 连通性测试 / 建连的超时（毫秒） */
export const TEST_TIMEOUT_MS = 20_000;

/** `https://api.deepseek.com/v1` + `chat/completions`，容忍末尾多余的斜杠 */
export function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
}

/**
 * chat/completions 的请求体。连通性测试与正式生成共用，保证“测试通过 = 正式生成也能过”。
 * 刻意不带 temperature 等采样参数：OpenAI 的推理模型（o 系列、GPT-5）只接受默认值，
 * 传 0.9 会直接 400。各家默认温度本就是 1 左右，版本差异靠 prompt 里的差异化要求。
 */
export function buildRequestBody(model: string, messages: ChatMessage[], stream: boolean): string {
  return JSON.stringify({ model, messages, stream });
}

export function buildHeaders(apiKey: string, stream: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (stream) headers.Accept = 'text/event-stream';
  return headers;
}

/** 从网关返回的 body 里尽量挖出人类可读的原因 */
function extractDetail(body: string, locale: UiLocale): string | null {
  const text = body.trim();
  if (!text) return null;
  if (text.startsWith('<')) return getMessages(locale).llm.htmlResponse;
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const err = json.error;
    const message =
      (typeof err === 'string' && err) ||
      (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '') ||
      (typeof json.message === 'string' ? json.message : '') ||
      (typeof json.detail === 'string' ? json.detail : '') ||
      (typeof json.error_description === 'string' ? json.error_description : '') ||
      '';
    return message ? message.replace(/\s+/g, ' ').slice(0, 160) : null;
  } catch {
    return text.replace(/\s+/g, ' ').slice(0, 120);
  }
}

/** 非 2xx 响应 → 一行可直接展示在浮窗里的本地化错误 */
export async function httpErrorMessage(response: Response, locale: UiLocale = 'zh'): Promise<string> {
  const m = getMessages(locale).llm;
  let body = '';
  try {
    body = await response.text();
  } catch {
    // 读取 body 失败时只展示状态码
  }
  const status = response.status;
  const label =
    m.statusLabels[status] ?? (status >= 500 ? m.serverError : status >= 300 ? m.redirected : m.requestFailed);
  const detail = extractDetail(body, locale);
  return detail ? m.withDetail(label, status, detail) : m.withoutDetail(label, status);
}

/** fetch 抛出的异常 → 可展示文案 */
export function networkErrorMessage(error: unknown, locale: UiLocale = 'zh'): string {
  const m = getMessages(locale).llm;
  if (error instanceof DOMException && error.name === 'AbortError') return m.aborted;
  if (error instanceof TypeError) {
    return m.networkError;
  }
  const message = error instanceof Error ? error.message : String(error);
  return message ? m.failedWithMessage(message) : m.requestFailed;
}

/** 部分网关会在报错里回显 Key 片段，展示前抹掉 */
export function redactSecrets(text: string, apiKey: string): string {
  let out = text;
  if (apiKey) out = out.split(apiKey).join('sk-***');
  return out.replace(/\bsk-[A-Za-z0-9_-]{4,}/g, (match) => `${match.slice(0, 3)}***`);
}

/**
 * 增量 SSE 解析器。
 *
 * `write()` 可喂任意切片的文本，按行缓冲；空行表示一个事件结束，
 * 多行 `data:` 以 `\n` 拼接，注释行（`:` 开头）与 `id:`/`retry:` 忽略。
 */
export function createSseParser(onData: (data: string, event: string | null) => void) {
  let buffer = '';
  let event: string | null = null;
  let dataLines: string[] = [];

  const dispatch = () => {
    if (dataLines.length > 0) onData(dataLines.join('\n'), event);
    dataLines = [];
    event = null;
  };

  const handleLine = (line: string) => {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return; // 注释 / 心跳
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') event = value;
  };

  return {
    write(chunk: string) {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        handleLine(buffer.slice(0, newline).replace(/\r$/, ''));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    },
    /** 流结束时调用：处理最后一行（可能没有结尾换行）并派发残余事件 */
    flush() {
      if (buffer) {
        handleLine(buffer.replace(/\r$/, ''));
        buffer = '';
      }
      dispatch();
    },
  };
}

const DONE_MARKER = '[DONE]';

/** 从一个 SSE `data:` 负载里取出增量文本；忽略 reasoning_content 与空 delta */
export function extractDelta(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const choice = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choice) || !choice[0]) return '';
  const first = choice[0] as Record<string, unknown>;
  const source = first.delta ?? first.message ?? first;
  const content = (source as { content?: unknown }).content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    // 个别网关按多模态格式返回 [{type:'text', text:'…'}]
    return content
      .map((part) =>
        part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : '',
      )
      .join('');
  }
  return typeof first.text === 'string' ? first.text : '';
}

/** 非流式响应里取出完整文本 */
export function extractFullText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const choice = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choice) || !choice[0]) return '';
  const first = choice[0] as Record<string, unknown>;
  const message = first.message as { content?: unknown } | undefined;
  const content = message?.content;
  if (typeof content === 'string') return content;
  return extractDelta({ choices: [{ delta: { content } }] });
}

export interface StreamChatParams {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  signal: AbortSignal;
  post: (message: StreamResponse) => void;
  fetchImpl?: typeof fetch;
  locale?: UiLocale;
}

/**
 * 发起流式请求并把结果转成 CHUNK / DONE / ERROR 消息。
 * `signal` 中止时静默返回，不发送 ERROR。
 */
export async function streamChat(params: StreamChatParams): Promise<void> {
  const { apiBaseUrl, apiKey, model, messages, signal, post } = params;
  const locale: UiLocale = params.locale ?? 'zh';
  const fetchImpl = params.fetchImpl ?? fetch;
  const safePost = (message: StreamResponse) => {
    if (!signal.aborted) post(message);
  };

  try {
    const response = await fetchImpl(chatCompletionsUrl(apiBaseUrl), {
      method: 'POST',
      headers: buildHeaders(apiKey, true),
      body: buildRequestBody(model, messages, true),
      signal,
    });

    if (!response.ok) {
      safePost({ type: 'ERROR', message: await httpErrorMessage(response, locale) });
      return;
    }
    if (!response.body) {
      safePost({ type: 'ERROR', message: getMessages(locale).llm.emptyResponseBody });
      return;
    }

    // 个别网关不支持 stream，会直接回一个完整 JSON
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('event-stream') && contentType.includes('json')) {
      const text = extractFullText(await response.json());
      if (text) safePost({ type: 'CHUNK', delta: text });
      safePost({ type: 'DONE' });
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let finished = false;
    const parser = createSseParser((data) => {
      if (finished) return;
      if (data.trim() === DONE_MARKER) {
        finished = true;
        return;
      }
      const delta = extractDelta(safeJsonParse(data));
      if (delta) safePost({ type: 'CHUNK', delta });
    });

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.write(decoder.decode(value, { stream: true }));
      if (finished) {
        // 收到 [DONE] 后主动断开，不再等网关关闭连接
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
    parser.flush();
    safePost({ type: 'DONE' });
  } catch (error) {
    if (signal.aborted) return;
    safePost({ type: 'ERROR', message: networkErrorMessage(error, locale) });
  }
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
