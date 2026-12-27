/**
 * 内容脚本侧的流式传输：通过 `chrome.runtime.connect` 建长连接端口，绕开网页 CSP；
 * 断开端口即代表中断（background 收到 onDisconnect 后立刻 Abort 上游请求）。
 */
import { browser } from 'wxt/browser';
import { getMessages } from '@/lib/i18n';
import { PORT_NAME, type StreamRequest, type StreamResponse, type UiLocale } from '@/lib/types';

type Port = ReturnType<typeof browser.runtime.connect>;

export interface StreamHandlers {
  onChunk: (delta: string) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

function describeDisconnect(detail: string, locale: UiLocale): string {
  const m = getMessages(locale).stream;
  if (/Receiving end does not exist|context invalidated/i.test(detail)) {
    return m.bgNoResponse;
  }
  return detail ? m.disconnectedDetail(detail) : m.disconnected;
}

/** 发起一次流式请求，返回中断函数（幂等，DONE/ERROR 之后也会自动断开端口） */
export function startStream(
  request: StreamRequest,
  handlers: StreamHandlers,
  locale: UiLocale = 'zh',
): () => void {
  const m = getMessages(locale).stream;
  let port: Port;
  try {
    port = browser.runtime.connect({ name: PORT_NAME });
  } catch {
    handlers.onError(m.cannotConnect);
    return () => undefined;
  }

  let finished = false;
  const disconnect = () => {
    try {
      port.disconnect();
    } catch {
      // 端口已断开
    }
  };

  port.onMessage.addListener((message: StreamResponse) => {
    if (finished || !message || typeof message !== 'object') return;
    switch (message.type) {
      case 'CHUNK':
        if (typeof message.delta === 'string' && message.delta) handlers.onChunk(message.delta);
        break;
      case 'DONE':
        finished = true;
        handlers.onDone();
        disconnect();
        break;
      case 'ERROR':
        finished = true;
        handlers.onError(message.message || m.requestFailed);
        disconnect();
        break;
    }
  });

  // 用户中断（Esc / 切换人设 / 重开）时 finished 已置位，不会误报错误
  port.onDisconnect.addListener(() => {
    if (finished) return;
    finished = true;
    handlers.onError(describeDisconnect(browser.runtime.lastError?.message ?? '', locale));
  });

  try {
    port.postMessage(request);
  } catch {
    finished = true;
    handlers.onError(describeDisconnect(browser.runtime.lastError?.message ?? '', locale));
  }

  return () => {
    finished = true;
    disconnect();
  };
}
