/**
 * 视觉核对用：在真实浏览器里加载插件，对三态主题下的浮窗、注入按钮、配置页截图。
 * 输出到 tests/e2e/output/（已 gitignore）。运行：`pnpm shots`
 *
 * 前置：先执行 `pnpm build`。
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockLlm } from './mock-llm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '../..');
const extensionPath = path.join(projectRoot, '.output', 'chrome-mv3');
const profileDir = path.join(here, '.profile-shots');
const outputDir = path.join(here, 'output');
const docsDir = path.join(projectRoot, 'docs');
const mockHtml = readFileSync(path.join(here, 'mock-x.html'), 'utf8');

if (!existsSync(path.join(extensionPath, 'manifest.json'))) {
  console.error('未找到构建产物，请先执行 `pnpm build`');
  process.exit(2);
}
rmSync(profileDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });
mkdirSync(docsDir, { recursive: true });

const playwrightRoot = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = readdirSync(playwrightRoot)
  .filter((name) => /^chromium-\d+$/.test(name))
  .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  .map((name) => path.join(playwrightRoot, name, 'chrome-win64', 'chrome.exe'))
  .find((file) => existsSync(file));

const llm = await startMockLlm({ chunkIntervalMs: 60 });
const context = await chromium.launchPersistentContext(profileDir, {
  ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  headless: false,
  args: [
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    '--headless=new',
    '--no-first-run',
    '--disable-gpu',
  ],
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
});

const shot = async (page, name, locator, padding = 16) => {
  const box = await locator.boundingBox();
  const file = path.join(outputDir, `${name}.png`);
  await page.screenshot({
    path: file,
    clip: {
      x: Math.max(0, box.x - padding),
      y: Math.max(0, box.y - padding),
      width: box.width + padding * 2,
      height: box.height + padding * 2,
    },
  });
  console.log(`✔ ${file}`);
};

try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const extensionId = new URL(sw.url()).host;
  await sw.evaluate(
    (baseUrl) =>
      chrome.storage.local.set({
        'xpersona:settings': { apiBaseUrl: baseUrl, model: 'deepseek-chat', uiLang: 'zh' },
        'xpersona:secrets': { apiKey: 'sk-visual-check' },
      }),
    llm.baseUrl,
  );
  await context.route('https://x.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: mockHtml }),
  );

  const page = await context.newPage();
  await page.goto('https://x.com/home');
  const popover = page.locator('xpersona-popover .xp-popover');
  const tweetButtons = page.locator('[data-xpersona-injected="tweet"]');
  await tweetButtons.first().waitFor();

  // 注入位置：发帖框工具栏 + 第一条推文的操作栏
  await shot(page, 'injected-buttons', page.locator('.timeline'), 8);

  // 流式进行中（顶部微光条 + 骨架位）。第 3 条是英文推文，默认人设 EN Indie
  await tweetButtons.nth(2).click();
  await popover.waitFor();
  await page.waitForTimeout(450);
  await shot(page, 'popover-streaming', popover);

  // 三态主题下的完成态
  await page.waitForFunction(() => {
    const rows = document.querySelector('xpersona-popover')?.shadowRoot?.querySelectorAll('.xp-rows > div');
    return rows && rows.length === 3 && !document.querySelector('xpersona-popover').shadowRoot.querySelector('.xp-progress');
  });
  for (const [name, theme, color] of [
    ['popover-default', 'light', 'rgb(255, 255, 255)'],
    ['popover-dim', null, 'rgb(21, 32, 43)'],
    ['popover-lights-out', 'dark', 'rgb(0, 0, 0)'],
  ]) {
    await page.evaluate(
      ({ theme, color }) => {
        // 新版 X 的主题写在 <html data-theme>；dim 是旧版遗留的档位，只能靠去掉属性后走背景色兜底
        if (theme) window.__x.setTheme(theme);
        else {
          document.documentElement.removeAttribute('data-theme');
          document.body.style.backgroundColor = color;
        }
      },
      { theme, color },
    );
    await page.waitForFunction((value) => {
      const panel = document.querySelector('xpersona-popover').shadowRoot.querySelector('.xp-popover');
      return getComputedStyle(panel).backgroundColor === value;
    }, color);
    await page.waitForTimeout(250);
    await shot(page, name, popover);
  }

  // 引用模式：分段开关切到「引用」（浮窗仍停在刚才那条英文推文上）
  await page.evaluate(() => {
    window.__x.setTheme('light');
  });
  await page.waitForFunction(() => document.querySelector('xpersona-popover').dataset.xpTheme === 'default');
  const settled = () =>
    page.waitForFunction(() => {
      const rows = document.querySelector('xpersona-popover')?.shadowRoot?.querySelectorAll('.xp-rows > div');
      return rows && rows.length === 3 && !document.querySelector('xpersona-popover').shadowRoot.querySelector('.xp-progress');
    });
  await page.keyboard.press('q');
  await page.waitForTimeout(300);
  await settled();
  await page.waitForTimeout(250);
  await shot(page, 'popover-quote', popover);

  // 日文推文：按对方语种自动选 JP Daily，引用条右侧出现语种角标
  await page.keyboard.press('Escape');
  await tweetButtons.nth(1).click();
  await popover.waitFor();
  await page.waitForTimeout(300);
  await settled();
  await page.waitForTimeout(250);
  await shot(page, 'popover-lang-auto', popover);
  await page.keyboard.press('Escape');

  // 配置页：浅色 / 深色（中文）
  const optionsPage = await context.newPage();
  await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optionsPage.getByRole('heading', { name: 'X-Persona' }).waitFor();
  await optionsPage.getByRole('button', { name: '新建人设' }).click();
  await optionsPage.waitForTimeout(300);
  await optionsPage.screenshot({ path: path.join(outputDir, 'options-light.png'), fullPage: true });
  console.log(`✔ ${path.join(outputDir, 'options-light.png')}`);
  await optionsPage.emulateMedia({ colorScheme: 'dark' });
  await optionsPage.waitForTimeout(200);
  await optionsPage.screenshot({ path: path.join(outputDir, 'options-dark.png'), fullPage: true });
  console.log(`✔ ${path.join(outputDir, 'options-dark.png')}`);

  // 切换到英文界面：截一张英文深色配置页 + 英文 Lights Out 浮窗
  await optionsPage.getByRole('button', { name: 'EN', exact: true }).click();
  await optionsPage.getByRole('heading', { name: 'API Configuration' }).waitFor();
  await optionsPage.waitForTimeout(200);
  await optionsPage.screenshot({ path: path.join(outputDir, 'options-dark-en.png'), fullPage: true });
  console.log(`✔ ${path.join(outputDir, 'options-dark-en.png')}`);

  await page.bringToFront();
  // 新版 X 的主题写在 <html data-theme>，body 背景色只在属性缺失时兜底
  await page.evaluate(() => {
    window.__x.setTheme('dark');
  });
  await page.waitForFunction(() => document.querySelector('xpersona-popover').dataset.xpTheme === 'lights-out');
  await tweetButtons.nth(2).click();
  await popover.waitFor();
  await page.waitForTimeout(300);
  await settled();
  await page.waitForTimeout(250);
  await shot(page, 'popover-lights-out-en', popover);
  // README 预览图：紧贴浮窗边界截取，避免背景 mock 页面残留图标露出
  const docsPopover = path.join(docsDir, 'preview-popover.png');
  await page.screenshot({
    path: docsPopover,
    omitBackground: true,
    clip: await popover.boundingBox(),
  });
  console.log(`✔ ${docsPopover}`);
  await page.keyboard.press('Escape');

  // README 预览图：深色配置页（预设服务商 + 模型下拉，展示 Logo / 中英文切换 / API / 人设列表）。
  // 配置页只在打开时读一次配置：换成预设服务商后重新加载，预览图里不出现 mock 的本机地址
  await sw.evaluate(() =>
    chrome.storage.local.get('xpersona:settings').then((stored) =>
      chrome.storage.local.set({
        'xpersona:settings': { ...stored['xpersona:settings'], apiBaseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
      }),
    ),
  );
  await optionsPage.bringToFront();
  await optionsPage.setViewportSize({ width: 900, height: 780 });
  await optionsPage.reload();
  await optionsPage.getByRole('heading', { name: 'X-Persona' }).waitFor();
  await optionsPage.evaluate(() => window.scrollTo(0, 0));
  await optionsPage.waitForTimeout(200);
  const docsOptions = path.join(docsDir, 'preview-options.png');
  await optionsPage.screenshot({ path: docsOptions, fullPage: false });
  console.log(`✔ ${docsOptions}`);
} finally {
  await context.close();
  await llm.close();
  rmSync(profileDir, { recursive: true, force: true });
}
