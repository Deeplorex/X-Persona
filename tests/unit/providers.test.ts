import { describe, expect, it } from 'vitest';
import { CUSTOM_PROVIDER, CUSTOM_PROVIDER_ID, isPresetModel, PROVIDERS, providerFromBaseUrl } from '@/lib/providers';
import { DEFAULT_API_BASE_URL, DEFAULT_MODEL } from '@/lib/storage';

describe('providers：服务商预设', () => {
  it('id 唯一、地址为 https、至少一个常用模型且不重复', () => {
    const ids = PROVIDERS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(CUSTOM_PROVIDER_ID);
    for (const preset of PROVIDERS) {
      expect(preset.baseUrl).toMatch(/^https:\/\/\S+$/);
      expect(preset.consoleUrl).toMatch(/^https:\/\/\S+$/);
      expect(preset.models.length).toBeGreaterThan(0);
      expect(new Set(preset.models).size).toBe(preset.models.length);
    }
  });

  it('默认配置（DeepSeek）能反推出对应预设，且默认模型在常用列表里', () => {
    const preset = providerFromBaseUrl(DEFAULT_API_BASE_URL);
    expect(preset.id).toBe('deepseek');
    expect(preset.models).toContain(DEFAULT_MODEL);
  });

  it('反推时容忍首尾空白、大小写与末尾斜杠', () => {
    expect(providerFromBaseUrl(`${DEFAULT_API_BASE_URL}/`).id).toBe('deepseek');
    expect(providerFromBaseUrl(`  ${DEFAULT_API_BASE_URL.toUpperCase()} `).id).toBe('deepseek');
    expect(providerFromBaseUrl('https://API.OPENAI.COM/v1/').id).toBe('openai');
  });

  it('中转 / 自建网关 / 缺版本前缀 / 空地址都归为自定义', () => {
    expect(providerFromBaseUrl('https://my-relay.example.com/v1')).toBe(CUSTOM_PROVIDER);
    expect(providerFromBaseUrl('https://api.openai.com')).toBe(CUSTOM_PROVIDER);
    expect(providerFromBaseUrl('')).toBe(CUSTOM_PROVIDER);
    expect(CUSTOM_PROVIDER.models).toHaveLength(0);
  });

  it('isPresetModel：忽略首尾空白；自定义网关下任何模型都算手动填写', () => {
    const openai = providerFromBaseUrl('https://api.openai.com/v1');
    expect(isPresetModel(openai, ' gpt-4o-mini ')).toBe(true);
    expect(isPresetModel(openai, 'gpt-4-turbo')).toBe(false);
    expect(isPresetModel(CUSTOM_PROVIDER, 'gpt-4o-mini')).toBe(false);
  });
});
