/**
 * 生成插件图标（public/icon/{16,32,48,96,128}.png）。
 *
 * 直接用 Chromium（playwright-core）把矢量源稿 public/logo.svg 光栅化为透明圆角 PNG，
 * 保证所有尺寸锐利无伪影、与网页/README 里的 Logo 完全一致。运行：`pnpm icons`。
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svgPath = path.join(rootDir, 'public', 'logo.svg');
const outDir = path.join(rootDir, 'public', 'icon');
const docsDir = path.join(rootDir, 'docs');
const SIZES = [16, 32, 48, 96, 128];
const EXTRA_OUTPUTS = [{ file: path.join(docsDir, 'logo.png'), size: 256 }];

const svgMarkup = readFileSync(svgPath, 'utf8');

function pickBrowser() {
  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    const msPlaywright = path.join(process.env.LOCALAPPDATA, 'ms-playwright');
    if (existsSync(msPlaywright)) {
      const builds = readdirSync(msPlaywright)
        .filter((name) => /^chromium-\d+$/.test(name))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
      for (const name of builds) {
        candidates.push(path.join(msPlaywright, name, 'chrome-win64', 'chrome.exe'));
      }
    }
  }
  const executablePath = candidates.find((file) => existsSync(file));
  if (executablePath) return { executablePath };
  return { channel: 'chrome' };
}

mkdirSync(outDir, { recursive: true });
mkdirSync(docsDir, { recursive: true });

const browser = await chromium.launch({
  ...pickBrowser(),
  headless: true,
  args: ['--no-first-run', '--no-default-browser-check', '--disable-gpu'],
});

try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const renderIcon = async (file, size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: ${size}px;
    height: ${size}px;
    background: transparent;
    overflow: hidden;
  }
  svg {
    display: block;
    width: ${size}px;
    height: ${size}px;
  }
</style>
</head>
<body>${svgMarkup}</body>
</html>`,
      { waitUntil: 'load' },
    );
    const buffer = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    writeFileSync(file, buffer);
    console.log(`wrote ${file} (${size}x${size})`);
  };
  for (const size of SIZES) {
    await renderIcon(path.join(outDir, `${size}.png`), size);
  }
  for (const extra of EXTRA_OUTPUTS) {
    await renderIcon(extra.file, extra.size);
  }
} finally {
  await browser.close();
}
