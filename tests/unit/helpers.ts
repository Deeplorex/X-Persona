import { vi } from 'vitest';
import type { BackgroundMessage, StreamRequest, StreamResponse } from '@/lib/types';

type MessageListener = (message: unknown) => void;
type DisconnectListener = () => void;

/** vitest 里的最小 Port 替身：只实现 background 用到的部分 */
export function createFakePort(name: string) {
  const posted: StreamResponse[] = [];
  const messageListeners: MessageListener[] = [];
  const disconnectListeners: DisconnectListener[] = [];
  const postMessage = vi.fn((message: StreamResponse) => {
    posted.push(message);
  });
  const disconnect = vi.fn();
  return {
    name,
    /** 经 postMessage 发出的全部消息（按顺序） */
    posted,
    messageListeners,
    disconnectListeners,
    onMessage: { addListener: (listener: MessageListener) => messageListeners.push(listener) },
    onDisconnect: { addListener: (listener: DisconnectListener) => disconnectListeners.push(listener) },
    postMessage,
    disconnect,
    /** 模拟内容脚本经端口发来一条消息 */
    emitMessage: (message: unknown) => messageListeners.forEach((listener) => listener(message)),
    /** 模拟端口断开（浮窗关闭 / 切换人设） */
    emitDisconnect: () => disconnectListeners.forEach((listener) => listener()),
  };
}

export type FakePort = ReturnType<typeof createFakePort>;

export const START_STREAM = (overrides: Partial<StreamRequest> = {}): StreamRequest => ({
  type: 'START_STREAM',
  mode: 'composer',
  personaId: 'persona-en-indie',
  draftText: '今天把 CI 时间砍了一半',
  ...overrides,
});

export const TEST_CONNECTION: BackgroundMessage = { type: 'TEST_CONNECTION' };

const encoder = new TextEncoder();

/** 可手动推进的 SSE 响应体 */
export function controlledSseResponse() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
    },
  });
  const response = new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  return {
    response,
    push(event: string) {
      controller.enqueue(encoder.encode(`data: ${event}\n\n`));
    },
    close() {
      controller.close();
    },
  };
}

/** 一条 SSE 的 delta 内容事件 */
export const delta = (content: string): string => JSON.stringify({ choices: [{ delta: { content } }] });
