import { describe, expect, it } from 'vitest';
import { getMessages, MESSAGES, resolveUiLocale } from '@/lib/i18n';
import { httpErrorMessage, networkErrorMessage } from '@/lib/llm';
import { normalizeSettings, parseImportBundle } from '@/lib/storage';

describe('i18n: resolveUiLocale', () => {
  it('显式设置直接返回对应语言', () => {
    expect(resolveUiLocale('zh')).toBe('zh');
    expect(resolveUiLocale('en')).toBe('en');
  });

  it('auto 或缺省在无浏览器语言时回退到 zh（保持 Node 单测稳定）', () => {
    expect(resolveUiLocale('auto')).toBe('zh');
    expect(resolveUiLocale(undefined)).toBe('zh');
  });
});

describe('i18n: MESSAGES completeness', () => {
  function collectKeys(obj: unknown, prefix = ''): string[] {
    if (!obj || typeof obj !== 'object') return [];
    const keys: string[] = [];
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      keys.push(path);
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        keys.push(...collectKeys(v, path));
      }
    }
    return keys.sort();
  }

  it('zh 与 en 拥有完全一致的键结构', () => {
    expect(collectKeys(MESSAGES.en)).toEqual(collectKeys(MESSAGES.zh));
  });

  it('English Popover footer 文案简洁完整', () => {
    const en = getMessages('en').popover;
    expect(en.footerTweet).toBe('Tab Persona · Q Reply/Quote · 1-3 · Esc');
    expect(en.footerComposer).toBe('Tab Persona · 1-3 Insert · Esc Close');
  });
});

describe('storage: uiLang 规范化', () => {
  it('缺省与非法值回退为 auto；合法值原样保留', () => {
    expect(normalizeSettings({}).uiLang).toBe('auto');
    expect(normalizeSettings({ uiLang: 'fr' }).uiLang).toBe('auto');
    expect(normalizeSettings({ uiLang: 'en' }).uiLang).toBe('en');
    expect(normalizeSettings({ uiLang: 'zh' }).uiLang).toBe('zh');
    expect(normalizeSettings({ uiLang: 'auto' }).uiLang).toBe('auto');
  });
});

describe('English error messages', () => {
  it('httpErrorMessage 支持英文', async () => {
    const msg = await httpErrorMessage(
      new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }),
      'en',
    );
    expect(msg).toBe('Invalid or expired API Key (HTTP 401): bad key');
    expect(await httpErrorMessage(new Response('', { status: 429 }), 'en')).toBe(
      'Rate limit exceeded or insufficient quota (HTTP 429)',
    );
    expect(await httpErrorMessage(new Response('<html>nope</html>', { status: 403 }), 'en')).toContain(
      'HTML page',
    );
  });

  it('networkErrorMessage 支持英文', () => {
    expect(networkErrorMessage(new TypeError('Failed to fetch'), 'en')).toContain('Cannot reach endpoint');
    expect(networkErrorMessage(new DOMException('aborted', 'AbortError'), 'en')).toBe('Request canceled');
    expect(networkErrorMessage(new Error('boom'), 'en')).toBe('Request failed: boom');
  });

  it('parseImportBundle 支持英文错误提示', () => {
    expect(() => parseImportBundle('{bad', 'en')).toThrow('Not a valid JSON file');
    expect(() => parseImportBundle('[]', 'en')).toThrow('configuration object');
    expect(() => parseImportBundle(JSON.stringify({ version: 1 }), 'en')).toThrow('Missing settings field');
    expect(() => parseImportBundle(JSON.stringify({ settings: {} }), 'en')).toThrow('Invalid persona data');
  });
});
