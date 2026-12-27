import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  buildExportBundle,
  DEFAULT_PERSONAS,
  loadPublicSettings,
  loadSettings,
  normalizeSettings,
  parseImportBundle,
  saveSettings,
  SECRETS_KEY,
  SETTINGS_KEY,
  watchPublicSettings,
} from '@/lib/storage';
import type { Persona } from '@/lib/types';

const persona = (overrides: Partial<Persona> = {}): Persona => ({
  id: 'p1',
  name: 'P1',
  targetLang: 'en',
  systemPrompt: 'be terse',
  maxChars: 280,
  variants: 3,
  ...overrides,
});

beforeEach(() => {
  fakeBrowser.storage.resetState();
});

describe('loadPublicSettings / loadSettings', () => {
  it('存储为空时回退到默认配置与 4 套内置人设', async () => {
    const settings = await loadPublicSettings();
    expect(settings.apiBaseUrl).toBe('https://api.deepseek.com/v1');
    expect(settings.model).toBe('deepseek-chat');
    expect(settings.enableComposerBtn).toBe(true);
    expect(settings.enableTweetBtn).toBe(true);
    expect(settings.personas.map((p) => p.name)).toEqual(['EN Indie', 'JP Daily', 'Meme', '中文克制']);
    expect(settings.defaultPersonaId).toBe(DEFAULT_PERSONAS[0].id);
    expect(settings.hasApiKey).toBe(false);
  });

  it('公开视图不含 apiKey 明文，只暴露 hasApiKey', async () => {
    await saveSettings({ apiKey: 'sk-secret-123' });
    const publicSettings = await loadPublicSettings();
    expect(publicSettings.hasApiKey).toBe(true);
    expect(publicSettings).not.toHaveProperty('apiKey');
    expect(JSON.stringify(publicSettings)).not.toContain('sk-secret');
    expect((await loadSettings()).apiKey).toBe('sk-secret-123');
  });

  it('密钥与配置分开存放，内容脚本读不到密钥', async () => {
    await saveSettings({ apiKey: 'sk-secret-123', model: 'gpt-4o-mini' });
    const stored = await fakeBrowser.storage.local.get([SETTINGS_KEY, SECRETS_KEY]);
    expect(stored[SETTINGS_KEY]).not.toHaveProperty('apiKey');
    expect(stored[SECRETS_KEY]).toEqual({ apiKey: 'sk-secret-123' });
  });
});

describe('saveSettings', () => {
  it('只更新传入的字段', async () => {
    await saveSettings({ apiKey: 'k', model: 'm1' });
    const next = await saveSettings({ enableTweetBtn: false });
    expect(next).toMatchObject({ apiKey: 'k', model: 'm1', enableTweetBtn: false, enableComposerBtn: true });
  });

  it('删除默认人设后，默认项自动落到第一个人设', async () => {
    const a = persona({ id: 'a', name: 'A' });
    const b = persona({ id: 'b', name: 'B' });
    await saveSettings({ personas: [a, b], defaultPersonaId: 'a' });
    const next = await saveSettings({ personas: [b] });
    expect(next.defaultPersonaId).toBe('b');
  });

  it('保存时对配置做规范化（越界数值、空名称）', async () => {
    const next = await saveSettings({
      personas: [persona({ maxChars: 5, variants: 99 }), { id: 'x', name: '   ' } as Persona],
    });
    expect(next.personas).toHaveLength(1);
    expect(next.personas[0]).toMatchObject({ maxChars: 20, variants: 5 });
  });
});

describe('normalizeSettings', () => {
  it('非法数据逐字段回退', () => {
    const settings = normalizeSettings({ model: 123, apiBaseUrl: '  ', enableTweetBtn: 'yes' });
    expect(settings.model).toBe('deepseek-chat');
    expect(settings.apiBaseUrl).toBe('https://api.deepseek.com/v1');
    expect(settings.enableTweetBtn).toBe(true);
  });

  it('defaultPersonaId 不存在时指向第一个人设', () => {
    const settings = normalizeSettings({ personas: [persona({ id: 'a' })], defaultPersonaId: 'gone' });
    expect(settings.defaultPersonaId).toBe('a');
  });

  it('旧配置缺 autoDetectLang 时默认开启；非法值同样回退为开启', () => {
    expect(normalizeSettings({}).autoDetectLang).toBe(true);
    expect(normalizeSettings({ autoDetectLang: false }).autoDetectLang).toBe(false);
    expect(normalizeSettings({ autoDetectLang: 'no' }).autoDetectLang).toBe(true);
  });

  it('人设全部无效时回退到内置人设；重复 id 只保留第一个', () => {
    expect(normalizeSettings({ personas: [{ name: '' }, null] }).personas).toHaveLength(4);
    const settings = normalizeSettings({
      personas: [persona({ id: 'a', name: 'first' }), persona({ id: 'a', name: 'second' })],
    });
    expect(settings.personas.map((p) => p.name)).toEqual(['first']);
  });
});

describe('watchPublicSettings', () => {
  it('配置或密钥变化后回调一次完整快照；取消后不再回调', async () => {
    const callback = vi.fn();
    const unwatch = watchPublicSettings(callback);
    await saveSettings({ apiKey: 'sk-1', enableComposerBtn: false });
    await vi.waitFor(() => expect(callback).toHaveBeenCalledTimes(1));
    expect(callback).toHaveBeenLastCalledWith(expect.objectContaining({ hasApiKey: true, enableComposerBtn: false }));

    unwatch();
    await saveSettings({ model: 'another' });
    expect(callback).toHaveBeenCalledTimes(1);
  });
});

describe('导入 / 导出', () => {
  it('默认不导出 API Key，勾选后才包含', async () => {
    await saveSettings({ apiKey: 'sk-secret-123' });
    const settings = await loadSettings();
    expect(buildExportBundle(settings, false).settings.apiKey).toBe('');
    expect(buildExportBundle(settings, true).settings.apiKey).toBe('sk-secret-123');
  });

  it('解析导出文件（含裸 settings 对象）', async () => {
    await saveSettings({ apiKey: 'sk-secret-123' });
    const bundle = buildExportBundle(await loadSettings(), false);
    const imported = parseImportBundle(JSON.stringify(bundle));
    expect(imported.apiKey).toBe('');
    expect(imported.personas).toHaveLength(4);

    const raw = parseImportBundle(JSON.stringify({ model: 'x', personas: [persona()] }));
    expect(raw.model).toBe('x');
  });

  it('非法文件给出中文原因且不写入', async () => {
    await saveSettings({ model: 'keep-me' });
    expect(() => parseImportBundle('{bad json')).toThrow('不是合法的 JSON 文件');
    expect(() => parseImportBundle('[]')).toThrow('配置对象');
    expect(() => parseImportBundle(JSON.stringify({ settings: {} }))).toThrow('人设数据格式不正确');
    expect((await loadSettings()).model).toBe('keep-me');
  });
});
