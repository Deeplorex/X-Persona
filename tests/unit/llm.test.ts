import { describe, expect, it, vi } from 'vitest';
import {
  buildHeaders,
  buildRequestBody,
  chatCompletionsUrl,
  createSseParser,
  extractDelta,
  extractFullText,
  httpErrorMessage,
  networkErrorMessage,
  redactSecrets,
  streamChat,
} from '@/lib/llm';
import type { StreamResponse } from '@/lib/types';

const encoder = new TextEncoder();

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

function sseResponse(chunks: string[], contentType = 'text/event-stream; charset=utf-8'): Response {
  return new Response(streamOf(chunks), { status: 200, headers: { 'content-type': contentType } });
}

describe('chatCompletionsUrl / buildHeaders', () => {
  it('容忍末尾多余斜杠', () => {
    expect(chatCompletionsUrl('https://api.deepseek.com/v1')).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(chatCompletionsUrl(' https://x.y/z// ')).toBe('https://x.y/z/chat/completions');
  });

  it('带 Bearer 鉴权；流式请求声明 Accept', () => {
    expect(buildHeaders('sk-1', true)).toEqual({
      Authorization: 'Bearer sk-1',
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    });
    expect(buildHeaders('sk-1', false)).not.toHaveProperty('Accept');
  });
});

describe('buildRequestBody', () => {
  it('只带 model / messages / stream，不带 temperature 等采样参数（OpenAI 推理模型只接受默认温度）', () => {
    const body = JSON.parse(buildRequestBody('m', [{ role: 'user', content: 'ping' }], false)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['messages', 'model', 'stream']);
    expect(body).toMatchObject({ model: 'm', stream: false, messages: [{ role: 'user', content: 'ping' }] });
  });
});

describe('createSseParser', () => {
  it('任意切片下都能正确分行', () => {
    const events: Array<[string, string | null]> = [];
    const parser = createSseParser((data, event) => events.push([data, event]));
    parser.write('data: {"a":1}\n\ndata: {"b"');
    parser.write(':2}\n');
    parser.write('\n');
    expect(events).toEqual([['{"a":1}', null], ['{"b":2}', null]]);
  });

  it('CRLF、多行 data 与注释行', () => {
    const events: string[] = [];
    const parser = createSseParser((data) => events.push(data));
    parser.write(': OPENROUTER PROCESSING\r\nevent: message\r\ndata: line one\r\ndata: line two\r\n\r\n');
    expect(events).toEqual(['line one\nline two']);
  });

  it('流末尾没有空行时 flush 补发', () => {
    const events: string[] = [];
    const parser = createSseParser((data) => events.push(data));
    parser.write('data: [DONE]');
    expect(events).toEqual([]);
    parser.flush();
    expect(events).toEqual(['[DONE]']);
  });
});

describe('extractDelta / extractFullText', () => {
  it('取 delta.content，忽略 reasoning_content', () => {
    expect(extractDelta({ choices: [{ delta: { content: 'hi', reasoning_content: 'thinking…' } }] })).toBe('hi');
    expect(extractDelta({ choices: [{ delta: { reasoning_content: 'only thinking' } }] })).toBe('');
    expect(extractDelta({ choices: [] })).toBe('');
    expect(extractDelta(null)).toBe('');
  });

  it('兼容分段数组与 legacy text', () => {
    expect(extractDelta({ choices: [{ delta: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] })).toBe('ab');
    expect(extractDelta({ choices: [{ text: 'legacy' }] })).toBe('legacy');
    expect(extractFullText({ choices: [{ message: { content: 'pong' } }] })).toBe('pong');
    expect(extractFullText({})).toBe('');
  });
});

describe('错误归一化', () => {
  it('常见状态码映射为中文并附上网关原因', async () => {
    const message = await httpErrorMessage(
      new Response(JSON.stringify({ error: { message: 'Incorrect API key provided' } }), { status: 401 }),
    );
    expect(message).toBe('API Key 无效或已失效 (HTTP 401)：Incorrect API key provided');
    expect(await httpErrorMessage(new Response('', { status: 429 }))).toBe('请求过于频繁或额度不足 (HTTP 429)');
    expect(await httpErrorMessage(new Response('', { status: 503 }))).toBe('模型服务端错误 (HTTP 503)');
  });

  it('返回网页（被网关拦截）时给出提示', async () => {
    const message = await httpErrorMessage(new Response('<html>blocked</html>', { status: 403 }));
    expect(message).toContain('网页');
  });

  it('网络异常 / 中止', () => {
    expect(networkErrorMessage(new TypeError('Failed to fetch'))).toContain('无法连接到接口');
    expect(networkErrorMessage(new DOMException('aborted', 'AbortError'))).toBe('请求已取消');
    expect(networkErrorMessage(new Error('boom'))).toBe('请求失败：boom');
  });

  it('报错里回显的 Key 片段被抹掉', () => {
    expect(redactSecrets('Incorrect API key provided: sk-1234567890abcdef', 'sk-1234567890abcdef')).toBe(
      'Incorrect API key provided: sk-***',
    );
    expect(redactSecrets('bad key sk-abcd1234efgh', 'other')).toBe('bad key sk-***');
    expect(redactSecrets('plain', '')).toBe('plain');
  });
});

describe('streamChat', () => {
  function setup(response: Response | (() => Promise<Response>)) {
    const fetchImpl = vi.fn(async () => (typeof response === 'function' ? response() : response));
    const posted: StreamResponse[] = [];
    const controller = new AbortController();
    const run = () =>
      streamChat({
        apiBaseUrl: 'https://api.test/v1',
        apiKey: 'sk-1',
        model: 'm',
        messages: [
          { role: 'system', content: 'sys' },
          { role: 'user', content: 'usr' },
        ],
        signal: controller.signal,
        post: (message) => posted.push(message),
        fetchImpl: fetchImpl as typeof fetch,
      });
    return { fetchImpl, posted, controller, run };
  }

  it('把 SSE 流转成 CHUNK / DONE，并带上鉴权与流式参数', async () => {
    const { fetchImpl, posted, run } = setup(
      sseResponse([
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n: keep-alive\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    await run();
    expect(posted).toEqual([
      { type: 'CHUNK', delta: 'Hel' },
      { type: 'CHUNK', delta: 'lo' },
      { type: 'DONE' },
    ]);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-1');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ model: 'm', stream: true });
    // 传 temperature 会让 OpenAI 的推理模型直接 400（"does not support 0.9"）
    expect(body).not.toHaveProperty('temperature');
  });

  it('JSON 被拆到多个网络分片时仍能解析', async () => {
    const text = 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n';
    const { posted, run } = setup(
      sseResponse([text.slice(0, 20), text.slice(20, 33), text.slice(33), 'data: [DONE]\n\n']),
    );
    await run();
    expect(posted).toEqual([{ type: 'CHUNK', delta: 'ok' }, { type: 'DONE' }]);
  });

  it('网关不支持流式、直接回 JSON 时也能出结果', async () => {
    const { posted, run } = setup(new Response(JSON.stringify({ choices: [{ message: { content: 'whole' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    await run();
    expect(posted).toEqual([{ type: 'CHUNK', delta: 'whole' }, { type: 'DONE' }]);
  });

  it('非 2xx 转成带状态码的 ERROR', async () => {
    const { posted, run } = setup(new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 404 }));
    await run();
    expect(posted).toEqual([{ type: 'ERROR', message: '接口地址或模型不存在 (HTTP 404)：nope' }]);
  });

  it('网络异常转成 ERROR', async () => {
    const { posted, run } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    await run();
    expect(posted[0]?.type).toBe('ERROR');
  });

  it('中止后静默返回，不再投递任何消息', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"first"}}]}\n\n'));
      },
    });
    const { posted, controller, run } = setup(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));

    const pending = run();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(posted).toEqual([{ type: 'CHUNK', delta: 'first' }]);

    // 用户按 Esc：上游通过 signal 取消，读取循环随之中断
    controller.abort();
    streamController!.close();
    await pending;
    expect(posted).toEqual([{ type: 'CHUNK', delta: 'first' }]);
  });
});
