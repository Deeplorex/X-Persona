/**
 * 本地模拟的 OpenAI 兼容接口：POST /v1/chat/completions
 * 支持 stream（SSE，按固定间隔逐片推送）与非流式两种模式，并记录每个请求是否被客户端中止。
 */
import http from 'node:http';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Authorization, Content-Type, Accept',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '600',
};

/** 按人设 prompt 的语种返回不同的候选，方便断言“切人设后重新生成” */
const VARIANTS = {
  ja: [
    'それな。沈没コストって言葉、今日も使う。',
    'ログ見たら自分のコミットだった。静かにタブを閉じた。',
    'vibe coding、結局テスト書く時間が一番かかる。',
  ],
  zh: ['CI 快了一半。多半是删配置删出来的。', '把测试补上了，心安了一点点。', '少即是多，这次信了。'],
  meme: [
    'CI time down 50%. deleted 3 yamls. touch grass',
    'sunk cost? never heard of her',
    'my CI runs faster than my tests fail',
  ],
  en: [
    'Shipped it. No tests, no regrets.',
    'CI time cut in half. Mostly by deleting config.',
    'Half the CI time, twice the coffee.',
  ],
};

export const SEPARATOR = '===VARIANT===';
/** 约定的模型名：模拟把分隔符缩写成单独一行 === 的模型，验证前端兜底拆分 */
export const BARE_SEPARATOR_MODEL = 'mock-bare-sep';

/** 从 prompt 里取出母语草稿（<<<DRAFT … DRAFT>>> 之间） */
function draftFrom(userPrompt) {
  const match = /<<<DRAFT\n([\s\S]*?)\nDRAFT>>>/.exec(userPrompt);
  return match ? match[1] : '';
}

/** 按人设 prompt 的语种返回不同的候选，方便断言“切人设后重新生成” */
function pickVariants(systemPrompt, userPrompt = '') {
  const base = /あなたは日本語/.test(systemPrompt)
    ? VARIANTS.ja
    : /你是中文/.test(systemPrompt)
      ? VARIANTS.zh
      : /meme \//.test(systemPrompt)
        ? VARIANTS.meme
        : VARIANTS.en;
  // 引用请求（prompt 里要求写 quote post）：加个前缀，方便断言确实走了引用的写法
  const quoted = /Write a quote post/.test(userPrompt) ? base.map((text) => `QT: ${text}`) : base;
  const lines = draftFrom(userPrompt).split('\n');
  if (lines.length < 2) return quoted;
  // 草稿有多行时模拟“照着版式写”的模型：逐行对应，最后一行换成人设的版本（保留它行首的序号）。
  // 同时犯一个常见的小错：行与行之间多敲了空行，而草稿里并没有——用来验证前端会按草稿版式兜底修正。
  const marker = /^\s*(?:\d{1,3}[.)]|[-•*])\s*/.exec(lines[lines.length - 1])?.[0] ?? '';
  return quoted.map((text) => lines.map((line, i) => (i === lines.length - 1 ? `${marker}${text}` : line)).join('\n\n'));
}

/** 把完整输出切成小片，分隔符自然会被切在两个分片之间，用来验证流式拆分的半截处理 */
function tokenize(text, size = 14) {
  const tokens = [];
  for (let i = 0; i < text.length; i += size) tokens.push(text.slice(i, i + size));
  return tokens;
}

export async function startMockLlm({ chunkIntervalMs = 25, tokenSize = 14 } = {}) {
  /** @type {Array<{ model: string, stream: boolean, temperature: unknown, system: string, user: string, aborted: boolean, completed: boolean, chunksSent: number }>} */
  const requests = [];

  const server = http.createServer((req, res) => {
    const sendJson = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json', ...CORS });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      res.end();
      return;
    }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      sendJson(404, { error: { message: `Not found: ${req.method} ${req.url}`, type: 'invalid_request_error' } });
      return;
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const json = JSON.parse(body);
      const record = {
        model: json.model,
        stream: Boolean(json.stream),
        temperature: json.temperature,
        system: json.messages?.[0]?.content ?? '',
        user: json.messages?.[1]?.content ?? '',
        aborted: false,
        completed: false,
        chunksSent: 0,
      };
      requests.push(record);

      if (!String(req.headers.authorization || '').startsWith('Bearer ')) {
        sendJson(401, { error: { message: 'Missing API key', type: 'invalid_request_error' } });
        record.completed = true;
        return;
      }
      // 约定的错误 Key：用来验证浮窗内联报错（网关会在报错里回显 Key 片段）
      if (req.headers.authorization === 'Bearer sk-wrong-key') {
        sendJson(401, {
          error: { message: 'Incorrect API key provided: sk-wrong-key', type: 'invalid_request_error' },
        });
        record.completed = true;
        return;
      }
      if (!json.stream) {
        sendJson(200, {
          id: 'chatcmpl-mock',
          object: 'chat.completion',
          model: json.model,
          choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        });
        record.completed = true;
        return;
      }

      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
        ...CORS,
      });
      // 指定模型会犯“把分隔符缩写成单独一行 ===”的错，用来验证前端兜底
      const separator = json.model === BARE_SEPARATOR_MODEL ? '\n===\n' : `\n${SEPARATOR}\n`;
      const tokens = tokenize(pickVariants(record.system, record.user).join(separator), tokenSize);
      let index = 0;
      // 犯错的模型流得慢一些，留出时间断言“光标已经按 === 落到下一行”
      const interval = json.model === BARE_SEPARATOR_MODEL ? Math.max(chunkIntervalMs, 90) : chunkIntervalMs;
      const timer = setInterval(() => {
        if (index >= tokens.length) {
          res.write('data: [DONE]\n\n');
          res.end();
          clearInterval(timer);
          record.completed = true;
          return;
        }
        res.write(
          `data: ${JSON.stringify({
            id: 'chatcmpl-mock',
            object: 'chat.completion.chunk',
            model: json.model,
            choices: [{ index: 0, delta: { content: tokens[index] }, finish_reason: null }],
          })}\n\n`,
        );
        index += 1;
        record.chunksSent = index;
      }, interval);

      res.on('close', () => {
        clearInterval(timer);
        if (!record.completed) record.aborted = true;
      });
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      }),
  };
}
