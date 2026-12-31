/**
 * 端到端验证：用本机 Chrome 加载构建产物，对着模拟的 X 页面跑通双入口闭环。
 *
 * 前置：先执行 `pnpm build`。运行：`pnpm test:e2e`
 *
 * - https://x.com/* 由 Playwright 路由拦截并返回 tests/e2e/mock-x.html（内容脚本照常注入）；
 *   模拟页复刻的是 2025 末重写后的新版 X（data-* 标记 + 原生 textarea，没有 data-testid）
 * - LLM 接口由本地 mock（mock-llm.mjs）提供，通过配置页的「自定义」服务商写入 Base URL
 */
import { chromium } from 'playwright-core';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockLlm } from './mock-llm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '../..');
const extensionPath = path.join(projectRoot, '.output', 'chrome-mv3');
const profileDir = path.join(here, '.profile');
const mockHtml = readFileSync(path.join(here, 'mock-x.html'), 'utf8');

if (!existsSync(path.join(extensionPath, 'manifest.json'))) {
  console.error('未找到构建产物，请先执行 `pnpm build`');
  process.exit(2);
}
rmSync(profileDir, { recursive: true, force: true });

// ---------------------------------------------------------------------------
// 迷你断言 / 轮询
// ---------------------------------------------------------------------------

const results = [];
let currentGroup = '';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

async function until(fn, { timeout = 8000, interval = 50, message = '条件未满足' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error(`等待超时：${message}${lastError ? `（最后一次错误：${lastError.message}）` : ''}`);
}

async function test(name, fn) {
  try {
    const detail = await fn();
    results.push({ ok: true, name });
    console.log(`  ✔ ${name}${detail ? `  — ${detail}` : ''}`);
  } catch (error) {
    results.push({ ok: false, name, error });
    const lines = String(error?.message ?? error).split('\n');
    console.log(`  ✘ ${name}\n      ${lines.join('\n      ')}`);
    // 失败现场：浮窗文案、mock 里的编辑器状态、最后一次请求（便于排查用例间的状态串扰）
    if (globalThis.__page) {
      const snap = await globalThis.__page
        .evaluate(() => ({
          editors: (window.__x?.editors || []).map((e) => e.text),
          dialogs: (window.__x?.dialogs || []).map((d) => d.draft.text),
          popover: document.querySelector('xpersona-popover')?.shadowRoot?.querySelector('.xp-popover')?.innerText.replace(/\s+/g, ' ').slice(0, 200) ?? null,
        }))
        .catch(() => null);
      const last = globalThis.__llm?.requests.at(-1);
      console.log(`      [scene] ${JSON.stringify(snap)}\n      [last req] draft=${JSON.stringify(last?.user.match(/<<<DRAFT\n([\s\S]*?)\nDRAFT>>>/)?.[1] ?? null)} layout=${JSON.stringify(last?.user.match(/Layout of my draft:[^\n]*/)?.[0] ?? null)}`);
    }
  }
}

function group(name) {
  currentGroup = name;
  console.log(`\n${name}`);
}

// ---------------------------------------------------------------------------

const llm = await startMockLlm();

/**
 * 选择能加载未打包扩展的浏览器。
 * 品牌版 Chrome / Edge 137+ 已禁用 `--load-extension`，所以优先用 Playwright 自带的 Chromium；
 * 找不到时退回系统 Chrome 并尝试重新打开该开关。
 */
async function pickBrowser() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (existsSync(root)) {
    const build = readdirSync(root)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      .map((name) => path.join(root, name, 'chrome-win64', 'chrome.exe'))
      .find((file) => existsSync(file));
    if (build) return { executablePath: build, args: [], label: `Playwright Chromium (${path.basename(path.dirname(path.dirname(build)))})` };
  }
  return {
    channel: 'chrome',
    args: ['--disable-features=DisableLoadExtensionCommandLineSwitch'],
    label: '系统 Chrome',
  };
}

const browser = await pickBrowser();
console.log(`浏览器：${browser.label}`);
const context = await chromium.launchPersistentContext(profileDir, {
  headless: false,
  // 新版无头模式支持扩展；用显式参数避免 Playwright 套用旧的无头开关
  args: [
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--lang=en-US',
    ...browser.args,
  ],
  ...(browser.channel ? { channel: browser.channel } : {}),
  ...(browser.executablePath ? { executablePath: browser.executablePath } : {}),
  viewport: { width: 1280, height: 800 },
  acceptDownloads: true,
});

const pageErrors = [];
try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const extensionId = new URL(sw.url()).host;
  await context.route('https://x.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: mockHtml }),
  );

  const page = await context.newPage();
  globalThis.__page = page;
  globalThis.__llm = llm;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });

  const popover = page.locator('xpersona-popover .xp-popover');
  const tweetButtons = page.locator('[data-xpersona-injected="tweet"]');
  const composerButtons = page.locator('[data-xpersona-injected="composer"]');
  // 只看 header 里的人设胶囊：引用条上的「回复 | 引用」分段开关同样用 aria-pressed
  const activePill = page.locator('xpersona-popover header button[aria-pressed="true"]');
  const rows = page.locator('xpersona-popover .xp-rows > div');
  const editorText = (index) => page.evaluate((i) => window.__x.editors[i].text, index);
  const hostTheme = () => page.evaluate(() => document.querySelector('xpersona-popover').dataset.xpTheme);
  const langBadge = page.locator('xpersona-popover .xp-context [data-xp-lang-badge]');
  const actionPressed = (label) =>
    popover.getByRole('button', { name: label, exact: true }).getAttribute('aria-pressed');

  group('入口注入（双入口 / 尺寸 / Hover / 单例 Shadow DOM）');
  await page.goto('https://x.com/home');

  await test('时间线 25 条推文每条都注入原生灰色小按钮', async () => {
    await until(async () => (await tweetButtons.count()) === 25, { message: '25 个推文按钮' });
    return '25 / 25';
  });

  await test('发帖框注入按钮，紧跟在图标行之后（图标行最后一个图标是 Add location）', async () => {
    await until(async () => (await composerButtons.count()) === 1, { message: '1 个工具栏按钮' });
    const info = await page.evaluate(() => {
      const button = document.querySelector('[data-xpersona-injected="composer"]');
      const previous = button.previousElementSibling;
      const items = previous?.querySelectorAll('[data-truncated-item]');
      return {
        previousIsList: previous?.hasAttribute('data-truncated-list') ?? false,
        itemCount: items?.length ?? 0,
        lastIcon: items?.[items.length - 1]?.querySelector('button')?.getAttribute('aria-label') ?? null,
      };
    });
    assert(info.previousIsList, '前一项应是图标行 [data-truncated-list]');
    assertEqual(info.lastIcon, 'Add location', '图标行最后一个图标');
    return `${info.itemCount} 个图标`;
  });

  await test('尺寸与配色符合规格：推文光晕 34.75px / 工具栏 34px，图标 18px / 19px', async () => {
    const tweet = await tweetButtons.first().evaluate((el) => {
      const halo = el.querySelector('.xpersona-btn__halo');
      const style = getComputedStyle(halo);
      const svg = halo.querySelector('svg');
      return {
        width: style.width,
        height: style.height,
        radius: style.borderRadius,
        color: getComputedStyle(el).color,
        icon: svg?.getAttribute('width'),
        stroke: svg?.getAttribute('stroke-width'),
      };
    });
    assertEqual(tweet.width, '34.75px', '推文按钮光晕宽');
    assertEqual(tweet.height, '34.75px', '推文按钮光晕高');
    assertEqual(tweet.radius, '50%', '推文按钮圆角');
    assertEqual(tweet.color, 'rgb(83, 100, 113)', '推文按钮默认色（浅色 muted）');
    assertEqual(tweet.icon, '18', '推文按钮图标尺寸');
    assertEqual(tweet.stroke, '1.8', '推文按钮线宽');

    const composer = await composerButtons.first().evaluate((el) => {
      const style = getComputedStyle(el);
      const svg = el.querySelector('svg');
      return { width: style.width, height: style.height, color: style.color, icon: svg?.getAttribute('width'), stroke: svg?.getAttribute('stroke-width') };
    });
    assertEqual(composer.width, '34px', '工具栏按钮宽');
    assertEqual(composer.height, '34px', '工具栏按钮高');
    assertEqual(composer.color, 'rgb(29, 155, 240)', '工具栏按钮默认色（accent）');
    assertEqual(composer.icon, '19', '工具栏按钮图标尺寸');
    assertEqual(composer.stroke, '1.9', '工具栏按钮线宽');
    return 'ok';
  });

  await test('推文按钮是操作栏里等宽的一列：撑满行高、与其它操作垂直居中，hover 光晕落在图标上', async () => {
    const metrics = await tweetButtons.first().evaluate((el) => {
      const group = el.parentElement;
      const sibling = group.querySelector('[data-engagement-action="reply"] button');
      const halo = el.querySelector('.xpersona-btn__halo');
      const rect = (node) => node.getBoundingClientRect();
      return {
        buttonHeight: rect(el).height,
        rowHeight: rect(group).height,
        // 图标中心与同一行原生操作中心的垂直差
        centerOffset: Math.abs(rect(halo).top + rect(halo).height / 2 - (rect(sibling).top + rect(sibling).height / 2)),
        flexGrow: getComputedStyle(el).flexGrow,
        // 新版操作栏：回复 / 转推 / 点赞三列等宽，收藏·分享在尾部；按钮作为第 4 列落在点赞之后、尾部之前
        afterLike: el.previousElementSibling?.matches('[data-engagement-action="like"]'),
        beforeTail: el.nextElementSibling?.querySelector('[data-engagement-action="share"]') !== null,
      };
    });
    assertEqual(metrics.buttonHeight, metrics.rowHeight, '按钮高度应等于操作栏行高');
    assert(metrics.centerOffset < 1, `图标中心偏移 ${metrics.centerOffset}px`);
    assertEqual(metrics.flexGrow, '1', '应与其它操作一样平分宽度');
    assert(metrics.afterLike, '应紧跟在点赞那一列之后');
    assert(metrics.beforeTail, '应排在收藏 / 分享之前');
    // 按钮不能把行撑高：拿掉按钮后行高应该一模一样
    const naturalRowHeight = await tweetButtons.first().evaluate((el) => {
      const group = el.parentElement;
      el.style.display = 'none';
      const height = group.getBoundingClientRect().height;
      el.style.display = '';
      return height;
    });
    assertEqual(metrics.rowHeight, naturalRowHeight, '按钮不应撑高操作栏（时间线上每条推文都会跟着变高）');

    const button = tweetButtons.first();
    await button.hover();
    await until(async () => (await button.evaluate((el) => getComputedStyle(el).color)) === 'rgb(29, 155, 240)', {
      message: 'hover 文字色',
    });
    // 光晕是 0.2s 渐变出来的，等它到位
    await until(
      async () => (await button.evaluate((el) => getComputedStyle(el.querySelector('.xpersona-btn__halo')).backgroundColor)) === 'rgba(29, 155, 240, 0.1)',
      { message: 'hover 光晕' },
    );
    assertEqual(
      await button.evaluate((el) => getComputedStyle(el).transitionDuration),
      '0.2s, 0.2s',
      '文字色应与 X 原生图标一样 0.2s 渐变（不能被内联 all:unset 重置成 0s）',
    );
    assertEqual(
      await button.evaluate((el) => getComputedStyle(el.querySelector('.xpersona-btn__halo')).backgroundColor),
      'rgba(29, 155, 240, 0.1)',
      'hover 光晕应落在图标所在的圆上',
    );
    assertEqual(await button.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', '整列不应出现底色');
    await page.mouse.move(5, 5);
    return `行高 ${metrics.rowHeight}px / 图标中心偏移 ${metrics.centerOffset.toFixed(2)}px`;
  });

  await test('图标行后面新增图标时按钮自动挪回末尾；图标没渲染出来时不会乱插', async () => {
    // 主发帖框：模拟 X 重渲染后在图标行末尾追加了一个新图标
    await page.evaluate(() => {
      const item = document.createElement('div');
      item.setAttribute('data-truncated-item', '8');
      item.innerHTML = '<button type="button" data-slot="xds-button" aria-label="Add poll">P</button>';
      document.querySelector('main [data-composer] [data-truncated-list]').appendChild(item);
    });
    const previousIcon = () =>
      page.evaluate(() => {
        const list = document.querySelector('[data-xpersona-injected="composer"]').previousElementSibling;
        const items = list?.querySelectorAll('[data-truncated-item]');
        return items?.[items.length - 1]?.querySelector('button')?.getAttribute('aria-label') ?? null;
      });
    await until(async () => (await previousIcon()) === 'Add poll', { message: '按钮仍紧跟在图标行之后，图标行多了新图标' });

    // 新出现一个还没有图标行的发帖框：不应该被插入
    await page.evaluate(() => {
      const host = document.createElement('div');
      host.setAttribute('data-composer', 'v1');
      host.className = 'composer';
      host.innerHTML = '<textarea aria-label="What\'s happening?" rows="1"></textarea><div><button type="button" class="post-button">Post</button></div>';
      document.querySelector('.timeline').prepend(host);
    });
    await page.waitForTimeout(600);
    assertEqual(await composerButtons.count(), 1, '图标行还没渲染时不应注入');

    await page.evaluate(() => {
      const list = document.createElement('div');
      list.setAttribute('data-truncated-list', '_r_extra_');
      list.innerHTML = '<div data-truncator="0" hidden></div><div data-truncated-item="1"><button type="button" data-slot="xds-button" aria-label="Add media">A</button></div>';
      document.querySelector('.timeline [data-composer]').lastElementChild.insertBefore(list, document.querySelector('.timeline [data-composer] .post-button'));
    });
    await until(async () => (await composerButtons.count()) === 2, { message: '图标行出现后注入' });
    const placed = await page.evaluate(() => {
      const button = document.querySelector('.timeline [data-composer] [data-xpersona-injected="composer"]');
      const list = button.previousElementSibling;
      return { previousIsList: list.hasAttribute('data-truncated-list'), lastIcon: list.querySelector('[data-truncated-item] button')?.getAttribute('aria-label') ?? null };
    });
    assert(placed.previousIsList, '应紧跟在图标行之后，而不是别处');
    assertEqual(placed.lastIcon, 'Add media', '图标行里应只有这一个图标');
    await page.evaluate(() => {
      document.querySelector('.timeline [data-composer]').remove();
      document.querySelector('main [data-truncated-list] [data-truncated-item="8"]').remove();
    });
    return 'ok';
  });

  await test('全局只有一个 Shadow DOM 宿主，主题为 default', async () => {
    assertEqual(await page.evaluate(() => document.querySelectorAll('xpersona-popover').length), 1, '宿主数量');
    assertEqual(await hostTheme(), 'default', '初始主题');
    return 'ok';
  });

  group('异常态与外部交互');
  await test('未配置 Key（默认英文环境）：注入按钮与浮窗为英文', async () => {
    assertEqual(
      await tweetButtons.first().getAttribute('aria-label'),
      'Draft reply with X-Persona',
      '英文推文按钮 aria-label',
    );
    assertEqual(
      await composerButtons.first().getAttribute('aria-label'),
      'Rewrite with X-Persona (Ctrl/⌘ + Shift + K)',
      '英文工具栏按钮 aria-label',
    );
    await composerButtons.first().click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes('API Key not configured'), { message: '英文未配置提示' });
    await page.mouse.click(640, 30);
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    return 'ok';
  });

  await test('未配置 Key：快捷键呼出同样停在英文“Open Settings”，不发请求', async () => {
    await page.locator('[data-composer] textarea').first().click();
    await page.keyboard.type('今天把 CI 时间砍了一半');
    await page.keyboard.press('Control+Shift+K');
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes('API Key not configured'), { message: '英文未配置提示' });
    assertEqual(llm.requests.length, 0, '不应发起请求');
    return 'ok';
  });

  group('独立配置页（BYOK + 双语切换）');
  const optionsPage = await context.newPage();
  optionsPage.on('dialog', (dialog) => void dialog.accept());
  optionsPage.on('pageerror', (error) => pageErrors.push(`options: ${error.message}`));
  await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);

  await test('在新标签页打开、极简双栏（内容宽度 ≤ 680px），默认跟随浏览器渲染英文', async () => {
    await optionsPage.getByRole('heading', { name: 'X-Persona' }).waitFor();
    await optionsPage.getByRole('heading', { name: 'API Configuration' }).waitFor();
    const width = await optionsPage.locator('main').evaluate((el) => el.getBoundingClientRect().width);
    assert(width <= 680, `内容宽度 ${width}px 超过 680px`);
    const columns = await optionsPage.locator('.sm\\:grid-cols-\\[150px_1fr\\]').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    assertEqual(columns, 2, '字段行应为双栏');
    return `${Math.round(width)}px`;
  });

  await test('在配置页切换 EN → 中文：配置页、浮窗与已注入按钮实时同步', async () => {
    await optionsPage.getByRole('button', { name: '中文', exact: true }).click();
    await optionsPage.getByRole('heading', { name: 'API 配置' }).waitFor();
    await until(
      async () => (await tweetButtons.first().getAttribute('aria-label')) === '用 X-Persona 生成回复',
      { message: '推文按钮标签同步为中文' },
    );
    await until(async () => (await popover.innerText()).includes('尚未配置 API Key'), { message: '浮窗同步为中文' });
    return 'ok';
  });

  await test('配置页：选服务商自动带出地址与常用模型；选「自定义」才出现 Base URL 与手填模型', async () => {
    const provider = optionsPage.locator('select#xp-provider');
    const model = optionsPage.locator('select#xp-model');
    const customModel = optionsPage.locator('input#xp-custom-model');
    const baseUrl = optionsPage.locator('input#xp-base-url');
    // 默认配置是 DeepSeek：服务商与模型下拉都由已保存的地址 / 模型反推出来
    assertEqual(await provider.inputValue(), 'deepseek', '默认服务商');
    assertEqual(await model.inputValue(), 'deepseek-chat', '默认模型');
    assertEqual(await baseUrl.count(), 0, '预设服务商不显示 Base URL');
    assertEqual(await customModel.count(), 0, '预设模型不显示手填框');

    await provider.selectOption('openai');
    assertEqual(await model.inputValue(), 'gpt-4.1-mini', '切换服务商后默认选第一个常用模型');
    assertEqual(await baseUrl.count(), 0, 'OpenAI 也不显示 Base URL');
    await model.selectOption('gpt-5');
    assertEqual(await customModel.count(), 0, '选预设模型仍是下拉');

    // 「其他模型…」→ 出现手填框，下拉停在该项
    await model.selectOption('__custom__');
    await customModel.waitFor();
    await customModel.fill('gpt-4-turbo');
    assertEqual(await model.inputValue(), '__custom__', '手填模型时下拉停在「其他模型」');
    await model.selectOption('gpt-4.1');
    assertEqual(await customModel.count(), 0, '选回预设模型后手填框收起');

    // 切到自定义：地址先为空，手填过一次后来回切换能恢复
    await provider.selectOption('custom');
    await baseUrl.waitFor();
    assertEqual(await baseUrl.inputValue(), '', '首次切到自定义时地址为空');
    assertEqual(await model.count(), 0, '自定义网关没有模型下拉，只保留手填框');
    assertEqual(await customModel.inputValue(), 'gpt-4.1', '切到自定义时保留当前模型供修改');
    await baseUrl.fill(llm.baseUrl);
    await provider.selectOption('deepseek');
    assertEqual(await baseUrl.count(), 0, '选回预设后 Base URL 隐藏');
    assertEqual(await customModel.count(), 0, '选回预设后只显示下拉');
    await provider.selectOption('custom');
    await baseUrl.waitFor();
    assertEqual(await baseUrl.inputValue(), llm.baseUrl, '切回自定义时恢复上次手填的地址');
    return 'ok';
  });

  await test('填写 API 配置 → 测试连通 → 保存（结果提示保留）', async () => {
    await optionsPage.locator('input#xp-base-url').fill(llm.baseUrl);
    await optionsPage.locator('input#xp-api-key').fill('sk-test-secret');
    await optionsPage.locator('input#xp-custom-model').fill('mock-model');
    await optionsPage.getByRole('button', { name: '测试连通' }).click();
    const result = optionsPage.getByText(/\d+ms OK · mock-model/);
    await result.waitFor({ timeout: 10000 });
    const summary = (await result.innerText()).trim();
    const ping = llm.requests.at(-1);
    assertEqual(ping.stream, false, '连通性测试应为非流式');
    assertEqual(ping.model, 'mock-model', '测试请求的模型');
    assertEqual(ping.temperature, undefined, '测试请求不应带 temperature（推理模型只接受默认值）');

    await optionsPage.getByRole('button', { name: '保存', exact: true }).click();
    await optionsPage.getByText('API 配置已保存').waitFor();
    assert(await result.isVisible(), '保存后连通性结果不应消失');
    return summary;
  });

  await test('保存后表单与存储一致，不再显示“未保存”', async () => {
    const stored = await sw.evaluate(() => chrome.storage.local.get(['xpersona:settings', 'xpersona:secrets']));
    assertEqual(stored['xpersona:secrets'].apiKey, 'sk-test-secret', '密钥存放在 secrets');
    assertEqual(stored['xpersona:settings'].apiKey, undefined, 'settings 中不应出现密钥');
    assertEqual(stored['xpersona:settings'].model, 'mock-model', '模型');
    assertEqual(await optionsPage.getByText('API 配置有未保存的修改').isVisible(), false, '保存栏应隐藏');
    return 'ok';
  });

  group('入口 A：发帖改写闭环（Cmd/Ctrl + Shift + K → 流式 3 版本 → 按键上屏）');
  await page.bringToFront();

  await test('配置页补上 Key 后，停在“未配置”的浮窗自动开始生成', async () => {
    await until(async () => (await popover.innerText()).includes('Half the CI time'), { timeout: 12000, message: '三个版本' });
    return 'ok';
  });

  await test('浮窗规格：396px / 圆角 16px / 44px header / 68px 行 / 1px 分隔线 / 字号 14.5px', async () => {
    const metrics = await popover.evaluate((el) => {
      const style = getComputedStyle(el);
      const header = el.querySelector('header');
      const row = el.querySelector('.xp-rows > div');
      const secondRow = el.querySelector('.xp-rows > div:nth-child(2)');
      const text = row.querySelector('p');
      return {
        width: style.width,
        radius: style.borderRadius,
        background: style.backgroundColor,
        border: style.borderTopWidth,
        shadow: style.boxShadow,
        fontFamily: style.fontFamily.split(',')[0],
        headerHeight: header.getBoundingClientRect().height,
        rowMinHeight: row.getBoundingClientRect().height,
        rowSeparator: getComputedStyle(secondRow).borderTop,
        fontSize: getComputedStyle(text).fontSize,
        lineHeight: getComputedStyle(text).lineHeight,
        footer: el.querySelector('footer').innerText.replace(/\s+/g, ' '),
      };
    });
    assertEqual(metrics.width, '396px', '宽度');
    assertEqual(metrics.radius, '16px', '圆角');
    assertEqual(metrics.background, 'rgb(255, 255, 255)', '浅色主题底色');
    assertEqual(metrics.border, '1px', '边框');
    assert(metrics.shadow.includes('rgba(101, 119, 134, 0.2) 0px 0px 15px'), `浅色阴影不符：${metrics.shadow}`);
    assertEqual(metrics.fontFamily.trim(), 'TwitterChirp', '字体栈首选 TwitterChirp');
    assertEqual(metrics.headerHeight, 44, 'header 高度');
    assert(metrics.rowMinHeight >= 68, `行高 ${metrics.rowMinHeight} < 68`);
    assert(metrics.rowSeparator.includes('1px solid rgb(239, 243, 244)'), `分隔线：${metrics.rowSeparator}`);
    assertEqual(metrics.fontSize, '14.5px', '正文字号');
    assertEqual(metrics.lineHeight, '20px', '正文行高');
    assert(metrics.footer.startsWith('mock-model · BYOK'), `footer 左侧：${metrics.footer}`);
    assert(metrics.footer.endsWith('Tab 人设 · 1-3 上屏 · Esc 关闭'), `footer 右侧：${metrics.footer}`);
    return `${metrics.width} × ${Math.round(await popover.evaluate((el) => el.getBoundingClientRect().height))}px`;
  });

  const variant1 = 'Shipped it. No tests, no regrets.';
  const variant2 = 'CI time cut in half. Mostly by deleting config.';
  const variant3 = 'Half the CI time, twice the coffee.';
  // mock 按人设语种返回的候选：日文 / 中文版本的最后一个（流式结束的标志）
  const jaVariant1 = 'それな。沈没コストって言葉、今日も使う。';
  const jaVariant2 = 'ログ見たら自分のコミットだった。静かにタブを閉じた。';
  const jaDone = 'vibe coding、結局テスト書く時間が一番かかる。';
  const zhDone = '少即是多，这次信了。';

  await test('三个候选各占一行并带 1/2/3 角标与字数', async () => {
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '流式结束' });
    assertEqual(await rows.count(), 3, '候选行数');
    const texts = (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim());
    assertEqual(texts[0], `1 ${variant1} ${[...variant1].length}`, `第 1 行：${texts[0]}`);
    assertEqual(texts[1], `2 ${variant2} ${[...variant2].length}`, `第 2 行：${texts[1]}`);
    assertEqual(texts[2], `3 ${variant3} ${[...variant3].length}`, `第 3 行：${texts[2]}`);
    return 'ok';
  });

  await test('按 2 上屏：替换 textarea 内容，React 状态同步（提交按钮启用、光标在末尾）', async () => {
    await page.evaluate(() => {
      window.__x.editors[0].log.length = 0;
    });
    await page.keyboard.press('2');
    await until(async () => (await editorText(0)) === variant2, { message: '编辑器状态文本' });
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    assert(await page.evaluate(() => document.activeElement === window.__x.editors[0].root), '焦点应回到编辑器');
    const info = await page.evaluate(() => {
      const draft = window.__x.editors[0];
      return {
        value: draft.text,
        submitDisabled: draft.submit.disabled,
        caret: draft.root.selectionStart,
        inputs: draft.log.filter((entry) => entry.type === 'input'),
        domValue: draft.root.value,
      };
    });
    assertEqual(info.value, variant2, '编辑器值');
    assertEqual(info.domValue, variant2, 'DOM value');
    assertEqual(info.submitDisabled, false, '提交按钮应被 React 启用（状态已同步）');
    assertEqual(info.caret, variant2.length, '光标应落到末尾');
    assertEqual(info.inputs.length, 1, '走原生 setter + 一次 input 事件，不应退回 execCommand');
    assertEqual(info.inputs[0].value, variant2, 'input 事件携带的值');
    return 'ok';
  });

  await test('草稿为空：提示“请先在输入框输入草稿”，Esc 关闭并把焦点还给输入框', async () => {
    await page.evaluate(() => {
      window.__x.editors[0].setText('');
    });
    await composerButtons.first().click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes('请先在输入框输入草稿'), { message: '空草稿提示' });
    const requestsBefore = llm.requests.length;
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    assert(await page.evaluate(() => document.activeElement === window.__x.editors[0].root), '焦点应回到编辑器');
    assertEqual(llm.requests.length, requestsBefore, '空草稿不应发请求');
    return 'ok';
  });

  group('版式：母语草稿的分行、分段、列表符号原样带到译文');
  const setDraft = (lines) =>
    page.evaluate((text) => {
      const editor = window.__x.editors[0];
      editor.setText(text);
      editor.root.focus();
    }, lines.join('\n'));
  const editorLines = () => page.evaluate(() => window.__x.editors[0].root.value.split('\n'));
  const firstCandidate = () => rows.first().locator('p').first().innerText();
  const listDraft = ['1. 先写测试', '2. 少开会', '3. 多睡觉'];
  const listVariant1 = ['1. 先写测试', '2. 少开会', `3. ${variant1}`];

  await test('草稿是列表：prompt 附版式摘要；候选保留序号、不多出空行；按 1 后逐行写回', async () => {
    await setDraft(listDraft);
    await composerButtons.first().click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '三个版本' });
    const request = llm.requests.at(-1);
    assert(request.user.includes(`<<<DRAFT\n${listDraft.join('\n')}\nDRAFT>>>`), '草稿应原样（含换行）进入 prompt');
    assert(request.user.includes('Layout of my draft: 3 lines, no blank lines; numbered list.'), `版式摘要：${request.user}`);
    // 模拟模型在列表项之间多敲了空行：前端按草稿版式去掉；开头的 “1.” 是草稿自己的序号，不能当成模型的编号删掉
    assertEqual(await firstCandidate(), listVariant1.join('\n'), '第一个候选');
    await page.keyboard.press('1');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await until(async () => (await editorText(0)) === listVariant1.join('\n'), { message: '多行候选写回编辑器' });
    const lines = await editorLines();
    assertEqual(lines.length, 3, `应是 3 行、没有空行：${JSON.stringify(lines)}`);
    assertEqual(lines[0], '1. 先写测试', '首行序号保留');
    return 'ok';
  });

  await test('草稿分段：段间空行保留，写回后仍是两段', async () => {
    await setDraft(['今天把 CI 时间砍了一半。', '', '做法很简单：缓存依赖 + 并行测试。']);
    await composerButtons.first().click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '三个版本' });
    assert(llm.requests.at(-1).user.includes('Layout of my draft: 2 paragraphs, a blank line between them.'), '版式摘要');
    const expected = ['今天把 CI 时间砍了一半。', '', variant1];
    assertEqual(await firstCandidate(), expected.join('\n'), '第一个候选');
    await page.keyboard.press('1');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await until(async () => (await editorText(0)) === expected.join('\n'), { message: '带空行的候选写回编辑器' });
    assertEqual((await editorLines()).length, 3, '两段之间保留一个空行');
    // 后面的用例假设发帖框是空的
    await setDraft(['']);
    return 'ok';
  });

  group('入口 B：信息流语境回复闭环（上下文抓取 → 回复弹窗 → 写入草稿）');

  await test('点击推文按钮：浮窗显示引用条与 3 条回复', async () => {
    await tweetButtons.nth(4).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '三个版本' });
    const text = (await popover.innerText()).replace(/\s+/g, ' ');
    assert(text.includes('@handle_5: "Deleted 40% of our dependencies. Tests s..."'), `引用条：${text}`);
    assertEqual(await actionPressed('回复'), 'true', '默认回应方式是回复');
    const request = llm.requests.at(-1);
    assert(request.user.includes('@handle_5'), '原帖 handle 应进入 prompt');
    assert(request.user.includes('Deleted 40% of our dependencies'), '原帖正文应进入 prompt');
    assert(request.user.includes('write in English'), 'EN Indie 人设应指定英文语区');
    return 'ok';
  });

  await test('按 1：触发原生回复按钮，轮询等回复弹窗渲染完成并写入草稿', async () => {
    await page.keyboard.press('1');
    await until(async () => (await page.evaluate(() => window.__x.dialogs.length)) === 1, { message: '回复弹窗' });
    await until(async () => (await page.evaluate(() => window.__x.dialogs[0]?.draft.text)) === variant1, {
      message: '回复编辑器文本',
    });
    const info = await page.evaluate(() => {
      const { draft, editorEl } = window.__x.dialogs[0];
      return { focused: document.activeElement === editorEl, openReplyCount: window.__x.openReplyCount, submitDisabled: draft.submit.disabled };
    });
    assertEqual(info.openReplyCount, 1, '应触发一次原生回复按钮');
    assert(info.focused, '回复编辑器应获得焦点');
    assertEqual(info.submitDisabled, false, '弹窗里的 Reply 按钮应被启用');
    return 'ok';
  });

  await test('回复弹窗内注入工具栏按钮；弹窗里的推文副本没有操作栏，不注入推文按钮', async () => {
    await until(async () => (await composerButtons.count()) === 2, { message: '弹窗内的工具栏按钮' });
    // 副本只是给人看的原帖，没有回复 / 转发 / 点赞，往里塞按钮既点不了又很怪
    assertEqual(await tweetButtons.count(), 25, '推文按钮数量不应因回复弹窗增加');
    return 'ok';
  });

  await test('X 现版本的工具栏结构（图标行 [data-truncated-list] 固定为内容宽度）：按钮作为图标行的兄弟节点紧随其后', async () => {
    const info = await page.evaluate(() => {
      const list = window.__x.dialogs[0].toolbar;
      const composer = list.closest('[data-composer]');
      const button = composer.querySelector('[data-xpersona-injected="composer"]');
      const items = list.querySelectorAll('[data-truncated-item]');
      return {
        count: composer.querySelectorAll('[data-xpersona-injected="composer"]').length,
        afterList: button?.previousElementSibling === list,
        sameParentAsList: button?.parentElement === list.parentElement,
        lastIcon: items[items.length - 1]?.querySelector('button')?.getAttribute('aria-label') ?? null,
        notInsideList: button?.closest('[data-truncated-list]') === null,
      };
    });
    assertEqual(info.count, 1, '每个发帖框只应有一个按钮');
    assert(info.afterList, '应紧跟在图标行之后');
    assert(info.sameParentAsList, '应与图标行同处一行，而不是塞进图标行里（会被截断逻辑挤到右侧按钮下面）');
    assert(info.notInsideList, '不应放进图标行内部');
    assertEqual(info.lastIcon, 'Add location', '图标行最后一个图标');
    return 'ok';
  });

  await test('Esc：关闭浮窗并中断上游请求，节省 Token', async () => {
    await page.evaluate(() => window.__x.dialogs[0].dialog.remove());
    await tweetButtons.nth(5).click();
    await popover.waitFor({ state: 'visible' });
    await until(() => llm.requests.at(-1)?.chunksSent >= 2, { message: '流式已开始' });
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await until(() => llm.requests.at(-1)?.aborted === true, { message: '上游请求被中止' });
    const sent = llm.requests.at(-1).chunksSent;
    return `中断时已收到 ${sent} 个分片`;
  });

  group('入口 A · 回复框：自己写的回复 → 按对方语种翻译 → 上屏');
  const replyEditor = page.locator('[role="dialog"][data-composer] textarea');
  const replyText = () => page.evaluate(() => window.__x.dialogs[1]?.draft.text);

  await test('在回复弹窗里键入中文回复：原帖是日文，自动选中 JP Daily，按 1 写回回复框', async () => {
    await page.locator('article[data-index="12"] [data-engagement-action="reply"] button').click();
    await until(async () => (await page.evaluate(() => window.__x.dialogs.length)) === 2, { message: '第二个回复弹窗' });
    await until(async () => (await composerButtons.count()) === 2, { message: '回复框工具栏按钮' });

    await replyEditor.click();
    await page.keyboard.press('Control+A');
    const myReply = '这个思路不错，我下周也试试';
    await page.keyboard.type(myReply);
    await until(async () => (await replyText()) === myReply, { message: '回复已键入' });

    await composerButtons.nth(1).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await activePill.innerText()) === 'JP Daily', { message: '按被回复的日文推文选中 JP Daily' });
    await until(async () => (await popover.innerText()).includes(jaDone), { timeout: 12000, message: '三个译法' });
    const contextBar = (await page.locator('xpersona-popover .xp-context').innerText()).replace(/\s+/g, ' ');
    assert(contextBar.includes('回复 @handle_12: "ビブコーディング'), `引用条应指向被回复的推文：${contextBar}`);
    const request = llm.requests.at(-1);
    assert(request.user.includes('I wrote a draft'), '应按“改写我的草稿”处理');
    assert(request.user.includes(myReply), '用户写的回复应作为草稿发给模型');
    assert(!request.user.includes('ビブコーディング'), '被回复的推文只用来挑人设，不进 prompt（省 Token）');

    await page.keyboard.press('1');
    await until(async () => (await replyText()) === jaVariant1, { message: '译稿写回回复框' });
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    assertEqual(await editorText(0), '', '发帖框不应被改动');
    return 'ok';
  });

  await test('上屏后焦点回到回复框，Ctrl+Shift+K 可把当前回复再翻一次', async () => {
    assert(await page.evaluate(() => document.activeElement === window.__x.dialogs[1].editorEl), '上屏后焦点应回到回复框');
    await page.keyboard.press('Control+Shift+K');
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(jaDone), { timeout: 12000, message: '三个译法' });
    assert(llm.requests.at(-1).user.includes(jaVariant1), '应把回复框当前内容作为草稿');
    await page.keyboard.press('2');
    await until(async () => (await replyText()) === jaVariant2, { message: '第二个译稿写回' });
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await page.evaluate(() => window.__x.dialogs[1].dialog.remove());
    return 'ok';
  });

  group('语种自动识别：按对方语种选人设，免去 Tab 切换');
  await test('日文推文：直接选中 JP Daily，首个请求就是日文人设', async () => {
    await tweetButtons.nth(1).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await activePill.innerText()) === 'JP Daily', { message: '胶囊自动切到 JP Daily' });
    await until(async () => (await popover.innerText()).includes(jaDone), { timeout: 12000, message: '日文版本' });
    assert(llm.requests.at(-1).system.includes('あなたは日本語'), '首个请求就应使用 JP Daily 的人设');
    assertEqual((await langBadge.innerText()).trim(), 'JA', '语种角标');
    return 'ok';
  });

  await test('自动选择后按 Tab 直接回到默认人设 EN Indie，只发一个请求', async () => {
    const before = llm.requests.length;
    await page.keyboard.press('Tab');
    await until(async () => (await activePill.innerText()) === 'EN Indie', { message: '胶囊回到 EN Indie' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '英文版本' });
    assertEqual(llm.requests.length, before + 1, '一次 Tab 只发一个请求');
    return 'ok';
  });

  await test('中文推文：直接选中「中文克制」', async () => {
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await tweetButtons.nth(5).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await activePill.innerText()) === '中文克制', { message: '胶囊自动切到 中文克制' });
    await until(async () => (await popover.innerText()).includes(zhDone), { timeout: 12000, message: '中文版本' });
    assertEqual((await langBadge.innerText()).trim(), 'ZH', '语种角标');
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    return 'ok';
  });

  group('回复 / 引用（Q 切换）');
  await test('Q 切到引用：分段开关高亮，重新生成且 prompt 要求写引用', async () => {
    await tweetButtons.nth(2).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '回复版本' });
    assertEqual(await actionPressed('回复'), 'true', '默认是回复');

    const before = llm.requests.length;
    await page.keyboard.press('q');
    await until(async () => (await actionPressed('引用')) === 'true', { message: '切到引用' });
    await until(async () => (await popover.innerText()).includes(`QT: ${variant3}`), { timeout: 12000, message: '引用版本' });
    assertEqual(llm.requests.length, before + 1, '切换会重新生成一次');
    assert(llm.requests.at(-1).user.includes('quote post'), 'prompt 应要求写引用');
    assert(llm.requests.at(-1).user.includes('under 257 characters'), '引用的字数预算应扣掉原帖链接的 23 字符');
    return 'ok';
  });

  await test('按 1：走原生流程打开引用编辑器（转推 → Quote）并写入', async () => {
    const before = await page.evaluate(() => ({ replies: window.__x.openReplyCount, quotes: window.__x.quotes.length }));
    await page.keyboard.press('1');
    await until(
      async () => (await page.evaluate(() => window.__x.quotes.length)) === before.quotes + 1,
      { message: '引用编辑器' },
    );
    await until(async () => (await page.evaluate(() => window.__x.quotes.at(-1)?.draft.text)) === `QT: ${variant1}`, {
      message: '引用编辑器文本',
    });
    const info = await page.evaluate(() => ({
      reposts: window.__x.repostCount,
      replies: window.__x.openReplyCount,
      menuOpen: Boolean(window.__x.menu?.isConnected),
      written: window.__x.quotes.at(-1).draft.log.some((entry) => entry.type === 'input' && entry.value.length > 0),
    }));
    assertEqual(info.reposts, 1, '应点一次转推按钮');
    assertEqual(info.replies, before.replies, '引用不应打开回复框');
    assert(info.written, '应通过 input 事件写入');
    assert(!info.menuOpen, '菜单应已收起');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await page.evaluate(() => window.__x.quotes.at(-1).dialog.remove());
    return 'ok';
  });

  await test('没有引用权限：菜单收起、浮窗留在原地报错，候选不丢，可一键“改为回复”', async () => {
    await page.evaluate(() => {
      window.__x.quoteEnabled = false;
    });
    await tweetButtons.nth(3).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '回复版本' });
    await page.keyboard.press('q');
    await until(async () => (await popover.innerText()).includes(`QT: ${variant3}`), { timeout: 12000, message: '引用版本' });

    const before = await page.evaluate(() => ({ replies: window.__x.openReplyCount, quotes: window.__x.quotes.length }));
    await page.keyboard.press('1');
    await until(async () => (await popover.innerText()).includes('无法打开引用编辑器'), { message: '内联报错' });
    assertEqual(await page.evaluate(() => window.__x.quotes.length), before.quotes, '不应打开引用编辑器');
    await until(
      async () => (await page.evaluate(() => Boolean(window.__x.menu?.isConnected))) === false,
      { message: '菜单收起' },
    );
    // 合成的 Esc 只用来收菜单，不能把浮窗一起关掉
    assertEqual(await popover.count(), 1, '收菜单的 Esc 不应关闭浮窗');
    const copied = (await popover.innerText()).includes('已复制到剪贴板');

    const requests = llm.requests.length;
    await popover.getByRole('button', { name: '改为回复' }).click();
    await until(async () => (await rows.count()) === 3, { message: '候选恢复' });
    assertEqual(llm.requests.length, requests, '改为回复不应重新生成');
    assertEqual(await actionPressed('回复'), 'true', '分段开关回到回复');

    await page.keyboard.press('1');
    await until(
      async () => (await page.evaluate(() => window.__x.dialogs.length)) === before.replies + 1,
      { message: '改为回复后打开回复框' },
    );
    await until(async () => (await page.evaluate(() => window.__x.dialogs.at(-1)?.draft.text)) === `QT: ${variant1}`, {
      message: '写入回复框',
    });
    await page.evaluate(() => {
      window.__x.dialogs.at(-1).dialog.remove();
      window.__x.quoteEnabled = true;
    });
    return `剪贴板${copied ? '可用' : '不可用（无头模式未授权）'}`;
  });

  group('键盘流（Tab 切人设 / Shift+Tab / R 重生成）');
  await test('Tab 切到 JP Daily 并重新生成，旧请求被中止', async () => {
    // 第 9 条是英文推文：默认人设就是 EN Indie，Tab 的行为与改动前一致
    await tweetButtons.nth(8).click();
    await popover.waitFor({ state: 'visible' });
    await until(() => llm.requests.at(-1)?.chunksSent >= 1, { message: '首轮流式已开始' });
    const firstRequest = llm.requests.at(-1);

    await page.keyboard.press('Tab');
    await until(async () => (await activePill.innerText()) === 'JP Daily', { message: '胶囊切到 JP Daily' });
    await until(async () => (await popover.innerText()).includes('沈没コスト'), { timeout: 12000, message: '日文版本' });
    assertEqual(firstRequest.aborted, true, '切换前的请求应被中止');
    assert(llm.requests.at(-1).system.includes('あなたは日本語'), '应使用 JP Daily 的人设 prompt');
    return 'ok';
  });

  await test('Shift+Tab 切回 EN Indie；R 用当前人设重新生成', async () => {
    await page.keyboard.press('Shift+Tab');
    await until(async () => (await activePill.innerText()) === 'EN Indie', { message: '胶囊切回 EN Indie' });
    await until(async () => (await popover.innerText()).includes('Half the CI time'), { timeout: 12000, message: '英文版本' });

    const before = llm.requests.length;
    await page.keyboard.press('r');
    await until(() => llm.requests.length === before + 1, { message: 'R 触发新请求' });
    await until(async () => (await popover.innerText()).includes('Half the CI time'), { timeout: 12000, message: '重新生成完成' });

    // 其它按键（如普通字母）在浮窗打开期间不应被吞掉之外的东西影响：Esc 关闭
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    return 'ok';
  });

  group('主题实时同步（<html data-theme> 优先，背景色兜底）');
  await test('属性缺失时走背景色兜底：Dim 的浮窗底色 / 文字 / 阴影 / 推文按钮 muted 色同步', async () => {
    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-theme');
      document.body.style.backgroundColor = 'rgb(21, 32, 43)';
    });
    await until(async () => (await hostTheme()) === 'dim', { message: '主题切到 dim' });
    // 按钮颜色是 0.2s 渐变过去的
    await until(
      async () => (await tweetButtons.first().evaluate((el) => getComputedStyle(el).color)) === 'rgb(139, 152, 165)',
      { message: 'dim 下按钮色' },
    );

    await tweetButtons.nth(7).click();
    await popover.waitFor({ state: 'visible' });
    const style = await popover.evaluate((el) => {
      const computed = getComputedStyle(el);
      return { background: computed.backgroundColor, shadow: computed.boxShadow, text: getComputedStyle(el.querySelector('header')).color };
    });
    assertEqual(style.background, 'rgb(21, 32, 43)', 'dim 底色');
    assertEqual(style.text, 'rgb(247, 249, 249)', 'dim 文字色');
    assert(style.shadow.includes('rgba(255, 255, 255, 0.2) 0px 0px 15px'), `dim 阴影：${style.shadow}`);
    return 'ok';
  });

  await test('data-theme="dark"：立即切到 Lights Out，且不污染页面自身样式', async () => {
    await page.evaluate(() => {
      window.__x.setTheme('dark');
    });
    await until(async () => (await hostTheme()) === 'lights-out', { message: '主题切到 lights-out' });
    await until(async () => (await popover.evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(0, 0, 0)', {
      message: '浮窗底色',
    });
    const pill = await popover.locator('header button[aria-pressed="true"]').evaluate((el) => getComputedStyle(el).backgroundColor);
    assertEqual(pill, 'rgb(239, 243, 244)', '深色下选中胶囊为反色高对比');

    const pageButton = await page.locator('.post-button').first().evaluate((el) => {
      const style = getComputedStyle(el);
      return `${style.fontSize}|${style.backgroundColor}|${style.borderRadius}`;
    });
    assertEqual(pageButton, '15px|rgb(29, 155, 240)|9999px', '页面自身按钮样式不应被污染');

    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      window.__x.setTheme('light');
    });
    await until(async () => (await hostTheme()) === 'default', { message: '主题切回 default' });
    return 'ok';
  });

  group('容错');
  await test('填错 API Key：浮窗内联显示状态码与原因（Key 片段已抹掉），修正后点“重试”恢复', async () => {
    await sw.evaluate(() => chrome.storage.local.set({ 'xpersona:secrets': { apiKey: 'sk-wrong-key' } }));
    await tweetButtons.nth(8).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes('API Key 无效或已失效 (HTTP 401)'), {
      message: '内联报错',
    });
    const errorText = (await popover.innerText()).replace(/\s+/g, ' ');
    assert(errorText.includes('Incorrect API key provided'), `应附上网关返回的原因：${errorText}`);
    assert(!errorText.includes('sk-wrong-key'), `报错里不应回显 Key：${errorText}`);
    assertEqual(await rows.count(), 0, '出错时不应渲染候选行');

    await sw.evaluate(() => chrome.storage.local.set({ 'xpersona:secrets': { apiKey: 'sk-test-secret' } }));
    await popover.getByRole('button', { name: '重试' }).click();
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '重试后生成成功' });
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    return 'ok';
  });

  await test('模型把分隔符缩写成单独一行 ===：流式中就按行拆开、光标落到下一行，结束后 3 条候选不含 ===', async () => {
    const setModel = (value) =>
      sw.evaluate(async (model) => {
        const stored = (await chrome.storage.local.get('xpersona:settings'))['xpersona:settings'];
        await chrome.storage.local.set({ 'xpersona:settings': { ...stored, model } });
      }, value);
    await setModel('mock-bare-sep');
    await tweetButtons.nth(8).click();
    await popover.waitFor({ state: 'visible' });
    // 第 1 条写完、=== 后面的换行到了之后，第 2 行开始接收文本，光标跟着过去（而不是全部堆在第 1 行）
    await until(async () => (await rows.nth(1).locator('.xp-caret').count()) === 1, { message: '光标按 === 落到第 2 行' });
    assertEqual(await rows.first().locator('p').first().innerText(), variant1, '第 1 行应已完整显示且不含分隔符');

    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '流式结束' });
    await until(async () => (await popover.locator('.xp-progress').count()) === 0, { message: '进度条消失' });
    const texts = (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim());
    assertEqual(texts.length, 3, `候选行数：${texts.join(' | ')}`);
    assertEqual(texts[0], `1 ${variant1} ${[...variant1].length}`, `第 1 行：${texts[0]}`);
    assertEqual(texts[1], `2 ${variant2} ${[...variant2].length}`, `第 2 行：${texts[1]}`);
    assertEqual(texts[2], `3 ${variant3} ${[...variant3].length}`, `第 3 行：${texts[2]}`);
    assertEqual(llm.requests.at(-1).temperature, undefined, '正式生成不应带 temperature');
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await setModel('mock-model');
    return 'ok';
  });

  group('虚拟滚动下的持续注入（性能）');
  await test('追加 25 条推文后全部补齐按钮，期间无长任务', async () => {
    await page.evaluate(() => {
      window.__longTasks = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__longTasks.push(entry.duration);
      }).observe({ entryTypes: ['longtask'] });
    });
    const started = Date.now();
    await page.evaluate(() => window.__x.addTweets(25));
    await until(async () => (await tweetButtons.count()) === 50, { timeout: 5000, message: '50 个按钮' });
    const elapsed = Date.now() - started;
    const longest = await page.evaluate(() => Math.max(0, ...window.__longTasks));
    assert(longest < 100, `出现 ${Math.round(longest)}ms 的长任务`);
    assert(elapsed < 2500, `注入耗时 ${elapsed}ms`);
    return `50 个按钮 / ${elapsed}ms / 最长任务 ${Math.round(longest)}ms`;
  });

  group('配置页：入口开关 / 语种识别 / 人设 CRUD / 导入导出');
  await optionsPage.bringToFront();

  await test('关闭“信息流推文按钮”后立即移除，重新开启后恢复', async () => {
    await optionsPage.getByRole('switch', { name: '启用信息流推文按钮' }).click();
    await until(async () => (await tweetButtons.count()) === 0, { message: '推文按钮被移除' });
    await optionsPage.getByRole('switch', { name: '启用信息流推文按钮' }).click();
    await until(async () => (await tweetButtons.count()) === 50, { message: '推文按钮恢复' });
    return 'ok';
  });

  await test('关闭“发帖工具栏按钮”后，快捷键入口仍可用', async () => {
    await optionsPage.getByRole('switch', { name: '启用发帖工具栏按钮' }).click();
    await until(async () => (await composerButtons.count()) === 0, { message: '工具栏按钮被移除' });
    await page.bringToFront();
    await page.locator('[data-composer] textarea').first().click();
    await page.keyboard.type('草稿：快捷键也要能用');
    await page.keyboard.press('Control+Shift+K');
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes('Half the CI time'), { timeout: 12000, message: '生成完成' });
    await page.keyboard.press('Escape');
    await optionsPage.bringToFront();
    await optionsPage.getByRole('switch', { name: '启用发帖工具栏按钮' }).click();
    await until(async () => (await composerButtons.count()) === 1, { message: '工具栏按钮恢复' });
    return 'ok';
  });

  await test('关闭“按对方语种自动选人设”后，日文推文也用默认人设；重新开启后恢复', async () => {
    const langSwitch = optionsPage.getByRole('switch', { name: '按对方语种自动选人设' });
    await langSwitch.click();
    await page.bringToFront();
    await tweetButtons.nth(6).click(); // 第 7 条是日文推文
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await activePill.innerText()) === 'EN Indie', { message: '关闭后用默认人设' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '英文版本' });
    assertEqual((await langBadge.innerText()).trim(), 'JA', '语种角标照常显示');
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });

    await optionsPage.bringToFront();
    await langSwitch.click();
    await page.bringToFront();
    await tweetButtons.nth(6).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await activePill.innerText()) === 'JP Daily', { message: '重新开启后按语种选 JP Daily' });
    await until(async () => (await popover.innerText()).includes(jaDone), { timeout: 12000, message: '日文版本' });
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    await optionsPage.bringToFront();
    return 'ok';
  });

  await test('新建人设 → 出现在列表与浮窗胶囊候选中 → 删除', async () => {
    await optionsPage.getByRole('button', { name: '新建人设' }).click();
    await optionsPage.getByPlaceholder('例如 EN Indie').fill('Test Persona');
    await optionsPage.locator('textarea.xp-input').fill('You are a test persona.');
    await optionsPage.getByRole('button', { name: '创建人设' }).click();
    await optionsPage.getByText('已新建人设').waitFor();
    await optionsPage.getByText('Test Persona').first().waitFor();

    const stored = await sw.evaluate(() => chrome.storage.local.get('xpersona:settings'));
    assertEqual(stored['xpersona:settings'].personas.length, 5, '存储中应有 5 个人设');

    await optionsPage.getByRole('button', { name: '删除' }).last().click();
    await optionsPage.getByText('已删除人设').waitFor();
    const after = await sw.evaluate(() => chrome.storage.local.get('xpersona:settings'));
    assertEqual(after['xpersona:settings'].personas.length, 4, '删除后应回到 4 个');
    return 'ok';
  });

  await test('导出默认不含 API Key，勾选后才包含；导入会覆盖配置', async () => {
    const [plain] = await Promise.all([
      optionsPage.waitForEvent('download'),
      optionsPage.getByRole('button', { name: '导出 JSON' }).click(),
    ]);
    const plainBundle = JSON.parse(readFileSync(await plain.path(), 'utf8'));
    assertEqual(plainBundle.settings.apiKey, '', '默认导出不应含 Key');
    assertEqual(plainBundle.settings.model, 'mock-model', '导出应含模型');

    await optionsPage.getByLabel('包含 API Key').check();
    const [withKey] = await Promise.all([
      optionsPage.waitForEvent('download'),
      optionsPage.getByRole('button', { name: '导出 JSON' }).click(),
    ]);
    assertEqual(JSON.parse(readFileSync(await withKey.path(), 'utf8')).settings.apiKey, 'sk-test-secret', '勾选后应含 Key');

    const imported = { ...plainBundle, settings: { ...plainBundle.settings, model: 'imported-model' } };
    await optionsPage.locator('input[type="file"]').setInputFiles({
      name: 'config.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(imported)),
    });
    await optionsPage.getByText('配置已导入').waitFor();
    assertEqual(await optionsPage.locator('input#xp-custom-model').inputValue(), 'imported-model', '导入后模型应更新');
    assertEqual(
      await sw.evaluate(async () => (await chrome.storage.local.get('xpersona:secrets'))['xpersona:secrets'].apiKey),
      'sk-test-secret',
      '导入不含 Key 的文件时不应清空已保存的 Key',
    );
    return 'ok';
  });

  await test('非法文件给出错误提示；恢复默认回到 4 套内置人设', async () => {
    await optionsPage.locator('input[type="file"]').setInputFiles({
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{ not json'),
    });
    await optionsPage.getByText(/导入失败：不是合法的 JSON 文件/).waitFor();

    await optionsPage.getByRole('button', { name: '恢复默认' }).click();
    await optionsPage.getByText('已恢复默认人设').waitFor();
    const restored = await sw.evaluate(() => chrome.storage.local.get('xpersona:settings'));
    assertEqual(restored['xpersona:settings'].personas.map((p) => p.name).join(','), 'EN Indie,JP Daily,Meme,中文克制', '内置人设');
    return 'ok';
  });

  group('推文详情页：顶部回复框按主推文语种选人设');
  await test('内联回复框对应的是主推文（靠指向当前页的链接识别，没有 -text / -counts id），不是上方的父推文', async () => {
    await page.goto('https://x.com/handle_2/status/99');
    const inlineEditor = page.locator('main [data-composer] textarea').first();
    await inlineEditor.waitFor();
    await inlineEditor.click();
    await page.keyboard.type('这个思路不错');
    await page.keyboard.press('Control+Shift+K');
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await activePill.innerText()) === 'JP Daily', { message: '按主推文（日文）选中 JP Daily' });
    await until(async () => (await popover.innerText()).includes(jaDone), { timeout: 12000, message: '三个译法' });
    const contextBar = (await page.locator('xpersona-popover .xp-context').innerText()).replace(/\s+/g, ' ');
    assert(contextBar.includes('回复 @handle_2: "ビブコーディング'), `引用条应指向主推文：${contextBar}`);
    assert(!contextBar.includes('@handle_1'), `不应取到上方的父推文：${contextBar}`);
    assert(llm.requests.at(-1).user.includes('这个思路不错'), '草稿应发给模型');
    assert(!llm.requests.at(-1).user.includes('ビブコーディング'), '回复框语境只用来挑人设，不进 prompt');

    await page.keyboard.press('1');
    await until(async () => (await editorText(0)) === jaVariant1, { message: '译稿写回内联回复框' });
    return 'ok';
  });

  group('英文界面完整验证');
  await test('切回 EN 后，浮窗 footer / Reply & Quote 开关 / 报错文案均为英文且无溢出', async () => {
    await optionsPage.bringToFront();
    await optionsPage.getByRole('button', { name: 'EN', exact: true }).click();
    await optionsPage.getByRole('heading', { name: 'API Configuration' }).waitFor();

    await page.bringToFront();
    await page.goto('https://x.com/home');
    await until(async () => (await tweetButtons.count()) >= 9, { message: '回到时间线' });
    await tweetButtons.nth(2).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes(variant3), { timeout: 12000, message: '英文浮窗内容' });
    assertEqual(await actionPressed('Reply'), 'true', '英文 Reply 高亮');
    const footerInfo = await popover.locator('footer').evaluate((el) => ({
      text: el.innerText.replace(/\s+/g, ' ').trim(),
      overflow: el.scrollWidth > el.clientWidth + 1,
    }));
    assert(footerInfo.text.endsWith('Tab Persona · Q Reply/Quote · 1-3 · Esc'), `英文 footer：${footerInfo.text}`);
    assert(!footerInfo.overflow, `英文 footer 不应溢出：${footerInfo.text}`);
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });

    await sw.evaluate(() => chrome.storage.local.set({ 'xpersona:secrets': { apiKey: 'sk-wrong-key' } }));
    await tweetButtons.nth(8).click();
    await popover.waitFor({ state: 'visible' });
    await until(async () => (await popover.innerText()).includes('Invalid or expired API Key (HTTP 401)'), {
      message: '英文 401 报错',
    });
    await page.keyboard.press('Escape');
    await until(async () => (await popover.count()) === 0, { message: '浮窗关闭' });
    return footerInfo.text;
  });

  await test('全程无控制台报错 / 未捕获异常', async () => {
    const filtered = pageErrors.filter((message) => !/favicon|net::ERR/.test(message));
    assert(filtered.length === 0, filtered.join('\n'));
    return 'ok';
  });
} finally {
  await context.close();
  await llm.close();
  rmSync(profileDir, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) {
  for (const { name, error } of failed) console.log(`  ✘ ${name}\n      ${String(error?.message ?? error).split('\n').join('\n      ')}`);
  process.exit(1);
}
