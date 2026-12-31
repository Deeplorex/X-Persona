import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import background from '@/entrypoints/background';
import { DEFAULT_PERSONAS, saveSettings } from '@/lib/storage';
import { PORT_NAME } from '@/lib/types';
import { controlledSseResponse, createFakePort, delta, START_STREAM, TEST_CONNECTION } from './helpers';

type ConnectListener = (port: unknown) => void;

let connectListeners: ConnectListener[];
let openOptionsPage: ReturnType<typeof vi.fn>;

/** 启动 background：把 fake browser 没有的 onConnect / openOptionsPage 补上，再执行入口函数 */
function startBackground(): void {
  const runtime = fakeBrowser.runtime as unknown as Record<string, unknown>;
  connectListeners = [];
  openOptionsPage = vi.fn(async () => undefined);
  runtime.onConnect = { addListener: (listener: ConnectListener) => connectListeners.push(listener) };
  runtime.openOptionsPage = openOptionsPage;
  background.main();
}

const fetchMock = () => vi.mocked(fetch);

/** 发送一次性消息并取回同步结果 */
async function send(message: unknown): Promise<unknown> {
  const responses = await fakeBrowser.runtime.onMessage.trigger(message, {}, vi.fn());
  return responses[0];
}

/** 发送一次性消息并等待异步 sendResponse */
async function sendAsync(message: unknown): Promise<unknown> {
  const sendResponse = vi.fn();
  await fakeBrowser.runtime.onMessage.trigger(message, {}, sendResponse);
  await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledTimes(1));
  return sendResponse.mock.calls[0]?.[0];
}

/** 模拟内容脚本连接端口（可同时送出第一条消息） */
function connectPort(port: unknown, message?: unknown): void {
  expect(connectListeners).toHaveLength(1);
  for (const listener of connectListeners) listener(port);
  if (message !== undefined && port && typeof port === 'object' && 'emitMessage' in port) {
    (port as { emitMessage: (message: unknown) => void }).emitMessage(message);
  }
}

/** background 发起 fetch 时的 URL / headers / 解析后的 body */
function requestAt(index: number): { url: string; init: RequestInit; body: Record<string, unknown> } {
  const [url, init] = fetchMock().mock.calls[index] as unknown as [string, RequestInit];
  return { url, init, body: JSON.parse(init.body as string) as Record<string, unknown> };
}

const pingResponse = () =>
  new Response(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  fakeBrowser.storage.resetState();
  fakeBrowser.runtime.resetState();
  vi.stubGlobal('fetch', vi.fn());
  startBackground();
});

describe('background：一次性消息', () => {
  it('OPEN_OPTIONS → 打开配置页', async () => {
    await send({ type: 'OPEN_OPTIONS' });
    expect(openOptionsPage).toHaveBeenCalledTimes(1);
  });

  it('未知消息不处理', async () => {
    expect(await send({ type: 'NOPE' })).toBe(false);
    expect(await send(null)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('连通性测试使用已保存的配置，返回耗时', async () => {
    await saveSettings({ apiKey: 'sk-saved', apiBaseUrl: 'https://saved.test/v1', model: 'saved-model' });
    fetchMock().mockResolvedValue(pingResponse());

    const result = (await sendAsync(TEST_CONNECTION)) as { ok: boolean; ms: number; model: string };
    expect(result.ok).toBe(true);
    expect(result.model).toBe('saved-model');
    expect(typeof result.ms).toBe('number');

    const { url, init, body } = requestAt(0);
    expect(url).toBe('https://saved.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-saved');
    expect(body).toMatchObject({ model: 'saved-model', stream: false });
    // 与正式生成共用请求体构造：不带 temperature，测试通过就意味着正式请求也能过
    expect(body).not.toHaveProperty('temperature');
  });

  it('连通性测试优先使用配置页传入的未保存表单值', async () => {
    await saveSettings({ apiKey: 'sk-saved' });
    fetchMock().mockResolvedValue(pingResponse());

    await sendAsync({
      type: 'TEST_CONNECTION',
      config: { apiBaseUrl: 'https://form.test/v1', apiKey: 'sk-form', model: 'form-model' },
    });
    const { url, init } = requestAt(0);
    expect(url).toBe('https://form.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-form');
  });

  it('没有 API Key 时不发请求', async () => {
    const result = (await sendAsync(TEST_CONNECTION)) as { ok: boolean; message: string };
    expect(result).toMatchObject({ ok: false, message: '请先填写 API Key' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('HTTP 错误带状态码返回，并抹掉网关回显的 Key', async () => {
    await saveSettings({ apiKey: 'sk-leak-123456' });
    fetchMock().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Incorrect API key provided: sk-leak-123456' } }), {
        status: 401,
      }),
    );
    const result = (await sendAsync(TEST_CONNECTION)) as { ok: boolean; status: number; message: string };
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
    expect(result.message).toContain('(HTTP 401)');
    expect(result.message).not.toContain('sk-leak-123456');
  });
});

describe('background：SSE 流式代理', () => {
  it('按人设组 Prompt 请求，把上游流转成 CHUNK / DONE 发回端口', async () => {
    await saveSettings({ apiKey: 'sk-stream', model: 'm1' });
    const sse = controlledSseResponse();
    fetchMock().mockResolvedValue(sse.response);

    const port = createFakePort(PORT_NAME);
    connectPort(port, START_STREAM({ mode: 'tweet', tweetContext: { authorHandle: 'someone', tweetText: 'hello' } }));

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const { url, init, body } = requestAt(0);
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-stream');
    expect(body).toMatchObject({ model: 'm1', stream: true });
    expect(body).not.toHaveProperty('temperature');

    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.content).toContain('===VARIANT===');
    expect(messages[1]?.content).toContain('@someone'); // 原帖 handle 进入 prompt

    sse.push(delta('Hel'));
    sse.push(JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking' } }] }));
    sse.push(delta('lo'));
    sse.push('[DONE]');
    sse.close();

    await vi.waitFor(() =>
      expect(port.posted).toEqual([
        { type: 'CHUNK', delta: 'Hel' },
        { type: 'CHUNK', delta: 'lo' },
        { type: 'DONE' },
      ]),
    );
  });

  it('引用请求带上 tweetAction：prompt 要求写引用，字数预算扣掉原帖链接', async () => {
    await saveSettings({ apiKey: 'sk-stream', model: 'm1' });
    const sse = controlledSseResponse();
    fetchMock().mockResolvedValue(sse.response);

    const port = createFakePort(PORT_NAME);
    connectPort(
      port,
      START_STREAM({ mode: 'tweet', tweetContext: { authorHandle: 'a', tweetText: 'hello' }, tweetAction: 'quote' }),
    );

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const messages = requestAt(0).body.messages as Array<{ role: string; content: string }>;
    expect(messages[0]?.content).toContain('under 257 characters');
    expect(messages[1]?.content).toContain('quote post');

    sse.push('[DONE]');
    sse.close();
    await vi.waitFor(() => expect(port.posted).toEqual([{ type: 'DONE' }]));
  });

  it('端口断开（Esc / 切换人设）即刻 Abort 上游请求，且不再投递消息', async () => {
    await saveSettings({ apiKey: 'sk-stream' });
    const sse = controlledSseResponse();
    fetchMock().mockResolvedValue(sse.response);

    const port = createFakePort(PORT_NAME);
    connectPort(port, START_STREAM());
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const signal = requestAt(0).init.signal as AbortSignal;

    sse.push(delta('first'));
    await vi.waitFor(() => expect(port.posted).toEqual([{ type: 'CHUNK', delta: 'first' }]));
    expect(signal.aborted).toBe(false);

    port.emitDisconnect();
    expect(signal.aborted).toBe(true);

    sse.push(delta('late'));
    sse.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(port.posted).toEqual([{ type: 'CHUNK', delta: 'first' }]);
  });

  it('同一端口只接受一次 START_STREAM', async () => {
    await saveSettings({ apiKey: 'sk-stream' });
    const sse = controlledSseResponse();
    fetchMock().mockResolvedValue(sse.response);

    const port = createFakePort(PORT_NAME);
    connectPort(port, START_STREAM());
    port.emitMessage(START_STREAM());
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetch).toHaveBeenCalledTimes(1);
    sse.close();
  });

  it('没有 Key 时返回 ERROR；未知的人设 id 回退到第一个人设', async () => {
    const port = createFakePort(PORT_NAME);
    connectPort(port, START_STREAM({ personaId: 'missing' }));
    await vi.waitFor(() =>
      expect(port.posted).toEqual([{ type: 'ERROR', message: '尚未配置 API Key，请前往配置页填写' }]),
    );
    expect(fetch).not.toHaveBeenCalled();

    await saveSettings({ apiKey: 'sk-stream' });
    const sse = controlledSseResponse();
    fetchMock().mockResolvedValue(sse.response);
    const second = createFakePort(PORT_NAME);
    connectPort(second, START_STREAM({ personaId: 'missing' }));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

    const messages = requestAt(0).body.messages as Array<{ content: string }>;
    const firstPromptLine = DEFAULT_PERSONAS[0].systemPrompt.split('\n')[0] ?? '';
    expect(messages[0]?.content).toContain(firstPromptLine);

    sse.push(delta('ok'));
    sse.push('[DONE]');
    sse.close();
    await vi.waitFor(() => expect(second.posted).toEqual([{ type: 'CHUNK', delta: 'ok' }, { type: 'DONE' }]));
  });

  it('非 llm-stream 端口直接忽略', () => {
    const port = createFakePort('other-port');
    for (const listener of connectListeners) listener(port);
    expect(port.messageListeners).toHaveLength(0);
  });
});
