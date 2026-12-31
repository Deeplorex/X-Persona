/**
 * 独立配置页：API 配置（选服务商 → 填 Key → 选模型）、人设管理、入口开关、配置备份、中英文界面切换。
 * 极简双栏（标签 | 控件），最大内容宽度 680px。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { cn } from '@/lib/cn';
import { getMessages, resolveUiLocale, type Messages } from '@/lib/i18n';
import { CUSTOM_PROVIDER_ID, PROVIDERS, isPresetModel, providerFromBaseUrl } from '@/lib/providers';
import {
  buildExportBundle,
  DEFAULT_API_BASE_URL,
  DEFAULT_PERSONAS,
  loadSettings,
  parseImportBundle,
  saveSettings,
} from '@/lib/storage';
import type { ApiConfig, ExtensionSettings, TestConnectionResult, UiLocale } from '@/lib/types';
import { Field, Note, Section, Toggle } from './controls';
import { PILL_COUNT, PersonaManager } from './PersonaManager';

/** 模型下拉里「其他模型」那一项的值：选中后改为手动填写 */
const CUSTOM_MODEL_OPTION = '__custom__';

type Tone = 'muted' | 'danger' | 'success';

function sameApi(a: ApiConfig, b: ApiConfig): boolean {
  return (
    a.apiBaseUrl.trim() === b.apiBaseUrl &&
    a.apiKey.trim() === b.apiKey &&
    a.model.trim() === b.model
  );
}

/** 自定义网关，或预设服务商里不在常用列表中的模型：都要手动填写 */
function usesCustomModel(config: ApiConfig): boolean {
  const preset = providerFromBaseUrl(config.apiBaseUrl);
  return preset.id === CUSTOM_PROVIDER_ID || !isPresetModel(preset, config.model);
}

export default function App() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: Tone } | null>(null);

  const locale = resolveUiLocale(settings?.uiLang);
  const m = getMessages(locale).options;

  useEffect(() => {
    document.title = m.pageTitle;
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale, m.pageTitle]);

  const notify = useCallback((message: string, tone: Tone = 'success') => setToast({ message, tone }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    loadSettings().then(setSettings, (error: unknown) => setLoadError(String(error)));
  }, []);

  /** 统一落盘：保存后刷新页面状态 */
  const commit = useCallback(async (patch: Partial<ExtensionSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
    return next;
  }, []);

  if (loadError) {
    return (
      <PageShell icon={null} locale={locale} m={m} onLocaleChange={undefined}>
        <Note tone="danger">{m.loadError(loadError)}</Note>
      </PageShell>
    );
  }
  if (!settings) {
    return (
      <PageShell icon={null} locale={locale} m={m} onLocaleChange={undefined}>
        <p className="text-[var(--x-text-muted)]">{m.loading}</p>
      </PageShell>
    );
  }

  return (
    <PageShell
      icon={browser.runtime.getURL('/logo.svg')}
      locale={locale}
      m={m}
      onLocaleChange={(nextLocale) => {
        if (nextLocale !== locale) void commit({ uiLang: nextLocale });
      }}
    >
      <ApiSection
        saved={settings}
        m={m}
        onSave={async (form) => {
          const next = await commit({ apiBaseUrl: form.apiBaseUrl, apiKey: form.apiKey, model: form.model });
          notify(m.apiSavedToast);
          return next;
        }}
      />

      <Section
        title={m.personasTitle}
        description={m.personasDesc(PILL_COUNT)}
        actions={
          <button
            type="button"
            className="xp-btn xp-btn-ghost xp-btn-sm"
            onClick={() => {
              if (!window.confirm(m.resetDefaultsConfirm)) return;
              void commit({ personas: DEFAULT_PERSONAS.map((p) => ({ ...p })), defaultPersonaId: DEFAULT_PERSONAS[0].id })
                .then(() => notify(m.resetDefaultsToast));
            }}
          >
            {m.resetDefaults}
          </button>
        }
      >
        <PersonaManager
          personas={settings.personas}
          defaultPersonaId={settings.defaultPersonaId}
          locale={locale}
          onChange={async (personas, defaultPersonaId) => {
            await commit(defaultPersonaId ? { personas, defaultPersonaId } : { personas });
          }}
          notify={notify}
        />
      </Section>

      <Section title={m.triggersTitle} description={m.triggersDesc}>
        <Field label={m.enableComposerLabel} hint={m.enableComposerHint}>
          <div className="flex items-center">
            <Toggle
              checked={settings.enableComposerBtn}
              onChange={(next) => void commit({ enableComposerBtn: next })}
              label={m.enableComposerLabel}
            />
          </div>
        </Field>
        <Field label={m.enableTweetLabel} hint={m.enableTweetHint}>
          <div className="flex items-center">
            <Toggle
              checked={settings.enableTweetBtn}
              onChange={(next) => void commit({ enableTweetBtn: next })}
              label={m.enableTweetLabel}
            />
          </div>
        </Field>
        <Field label={m.autoDetectLabel} hint={m.autoDetectHint}>
          <div className="flex items-center">
            <Toggle
              checked={settings.autoDetectLang}
              onChange={(next) => void commit({ autoDetectLang: next })}
              label={m.autoDetectLabel}
            />
          </div>
        </Field>
      </Section>

      <Section title={m.backupTitle} description={m.backupDesc}>
        <BackupPanel
          settings={settings}
          locale={locale}
          m={m}
          notify={notify}
          onImported={async (imported) => {
            // 不含 Key 的备份（默认导出方式）不应把本机已保存的 Key 清空
            const next = await commit(imported.apiKey ? imported : { ...imported, apiKey: settings.apiKey });
            return next;
          }}
        />
      </Section>

      <p className="py-[16px] text-[12.5px] leading-[18px] text-[var(--x-text-muted)]">
        {m.privacyFooter}
      </p>

      {toast && (
        <div
          role="status"
          className={cn(
            'xp-toast fixed inset-x-0 bottom-[24px] z-50 mx-auto w-fit rounded-full px-[16px] py-[8px] text-[13px] font-bold',
            'bg-[var(--x-pill-active-bg)] text-[var(--x-pill-active-text)] shadow-[0_2px_12px_rgba(0,0,0,0.25)]',
          )}
        >
          {toast.message}
        </div>
      )}
    </PageShell>
  );
}

function PageShell({
  icon,
  locale,
  m,
  onLocaleChange,
  children,
}: {
  icon: string | null;
  locale: UiLocale;
  m: Messages['options'];
  onLocaleChange?: (next: UiLocale) => void;
  children: ReactNode;
}) {
  const langs: Array<{ value: UiLocale; label: string }> = [
    { value: 'zh', label: '中文' },
    { value: 'en', label: 'EN' },
  ];
  return (
    <main className="mx-auto min-h-screen max-w-[680px] px-[20px] pb-[120px]">
      <header className="flex items-center justify-between gap-[16px] py-[24px]">
        <div className="flex min-w-0 items-center gap-[12px]">
          {icon ? (
            <img src={icon} alt="" width="40" height="40" className="shrink-0 rounded-[10px]" />
          ) : (
            <span className="inline-block size-[40px] shrink-0 rounded-[10px] bg-[var(--x-pill-bg)]" />
          )}
          <div className="min-w-0">
            <h1 className="text-[22px] leading-[28px] font-extrabold">X-Persona</h1>
            <p className="truncate text-[13px] leading-[18px] text-[var(--x-text-muted)]">{m.subtitle}</p>
          </div>
        </div>
        {onLocaleChange && (
          <div
            className="flex shrink-0 items-center gap-[2px] rounded-full bg-[var(--x-pill-bg)] p-[3px]"
            role="group"
            aria-label={m.uiLangLabel}
          >
            {langs.map((item) => {
              const active = locale === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onLocaleChange(item.value)}
                  className={cn(
                    'h-[26px] cursor-pointer rounded-full px-[12px] text-[12.5px] leading-none font-bold transition-colors duration-150',
                    active
                      ? 'bg-[var(--x-pill-active-bg)] text-[var(--x-pill-active-text)]'
                      : 'text-[var(--x-text)] hover:bg-[var(--x-hover)]',
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </header>
      {children}
    </main>
  );
}

// ---------------------------------------------------------------------------
// API 配置
// ---------------------------------------------------------------------------

function ApiSection({
  saved,
  m,
  onSave,
}: {
  saved: ExtensionSettings;
  m: Messages['options'];
  onSave: (form: ApiConfig) => Promise<ExtensionSettings>;
}) {
  const [form, setForm] = useState<ApiConfig>(toForm(saved));
  // 「其他模型」手动填写态；选回预设模型时退出
  const [customModel, setCustomModel] = useState(() => usesCustomModel(saved));
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestConnectionResult | null>(null);
  // 上一次手填的网关地址：从预设服务商切回「自定义」时恢复，不用重新找
  const lastCustomUrl = useRef('');

  // 已保存的 API 配置在别处发生变化（保存成功 / 导入）时，把表单拉回与存储一致；
  // 只保存人设、切换开关、切换语言不会触发，未保存的输入不会被冲掉
  const savedSignature = `${saved.apiBaseUrl}\u0000${saved.apiKey}\u0000${saved.model}`;
  useEffect(() => {
    setForm(toForm(saved));
    setCustomModel(usesCustomModel(saved));
    rememberCustomUrl(saved.apiBaseUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSignature]);

  // 服务商由地址反推：选预设 → 地址随之固定；把地址改成别处 → 自动落到「自定义」
  const provider = providerFromBaseUrl(form.apiBaseUrl);
  const isCustom = provider.id === CUSTOM_PROVIDER_ID;
  const presetModels = provider.models;
  const modelSelectValue =
    customModel || !presetModels.includes(form.model) ? CUSTOM_MODEL_OPTION : form.model;

  const dirty = !sameApi(form, toForm(saved));

  function rememberCustomUrl(url: string) {
    const trimmed = url.trim();
    if (trimmed && providerFromBaseUrl(trimmed).id === CUSTOM_PROVIDER_ID) lastCustomUrl.current = trimmed;
  }

  const update = (patch: Partial<ApiConfig>) => {
    if (patch.apiBaseUrl !== undefined) rememberCustomUrl(patch.apiBaseUrl);
    setForm((prev) => ({ ...prev, ...patch }));
    setError(null);
    setResult(null);
  };

  const selectProvider = (id: string) => {
    if (id === CUSTOM_PROVIDER_ID) {
      // 切到自定义：地址换回上次手填的（首次为空），模型保留给用户自己改
      update({ apiBaseUrl: lastCustomUrl.current });
      return;
    }
    const preset = PROVIDERS.find((item) => item.id === id);
    if (!preset) return;
    setCustomModel(false);
    update({ apiBaseUrl: preset.baseUrl, model: preset.models[0] ?? '' });
  };

  const save = async () => {
    const apiBaseUrl = form.apiBaseUrl.trim();
    const apiKey = form.apiKey.trim();
    const model = form.model.trim();
    // 预设服务商的地址是固定的，只有自定义网关才需要校验
    if (isCustom && !/^https?:\/\/\S+$/i.test(apiBaseUrl)) return setError(m.invalidBaseUrl);
    if (!apiKey) return setError(m.missingApiKey);
    if (!model) return setError(m.missingModel);
    const next = await onSave({ apiBaseUrl, apiKey, model });
    setForm(toForm(next));
  };

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const response = (await browser.runtime.sendMessage({
        type: 'TEST_CONNECTION',
        config: { apiBaseUrl: form.apiBaseUrl.trim(), apiKey: form.apiKey.trim(), model: form.model.trim() },
      })) as TestConnectionResult | undefined;
      setResult(response ?? { ok: false, ms: 0, message: m.testNoResult });
    } catch (error) {
      setResult({ ok: false, ms: 0, message: m.testSendFail(String(error)) });
    } finally {
      setTesting(false);
    }
  };

  const customModelInput = (autoFocus: boolean) => (
    <input
      id="xp-custom-model"
      className="xp-input font-mono"
      spellCheck={false}
      autoComplete="off"
      autoFocus={autoFocus}
      value={form.model}
      placeholder={m.modelCustomPlaceholder}
      onChange={(event) => update({ model: event.target.value })}
    />
  );

  return (
    <>
      <Section title={m.apiTitle} description={m.apiDesc}>
        <Field label={m.providerLabel} hint={m.providerHint}>
          <select
            id="xp-provider"
            className="xp-input"
            value={provider.id}
            onChange={(event) => selectProvider(event.target.value)}
          >
            {PROVIDERS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
            <option value={CUSTOM_PROVIDER_ID}>{m.customProvider}</option>
          </select>
        </Field>

        {isCustom && (
          <Field label={m.apiBaseUrlLabel} hint={m.apiBaseUrlHint}>
            <input
              id="xp-base-url"
              className="xp-input font-mono"
              spellCheck={false}
              autoComplete="off"
              value={form.apiBaseUrl}
              placeholder={DEFAULT_API_BASE_URL}
              onChange={(event) => update({ apiBaseUrl: event.target.value })}
            />
          </Field>
        )}

        <Field
          label={m.apiKeyLabel}
          hint={
            <>
              {m.apiKeyHint}
              {provider.consoleUrl && (
                <>
                  {' '}
                  {m.getKeyAt}
                  <a
                    className="text-[var(--x-accent)] underline"
                    href={provider.consoleUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {new URL(provider.consoleUrl).hostname}
                  </a>
                </>
              )}
            </>
          }
        >
          <div className="flex gap-[8px]">
            <input
              id="xp-api-key"
              className="xp-input font-mono"
              type={showKey ? 'text' : 'password'}
              spellCheck={false}
              autoComplete="off"
              value={form.apiKey}
              placeholder="sk-…"
              onChange={(event) => update({ apiKey: event.target.value })}
            />
            <button
              type="button"
              className="xp-btn xp-btn-ghost xp-btn-sm shrink-0"
              onClick={() => setShowKey((prev) => !prev)}
              aria-pressed={showKey}
            >
              {showKey ? m.hideKey : m.showKey}
            </button>
          </div>
        </Field>

        <Field label={m.modelLabel} hint={isCustom ? m.modelCustomHint : m.modelHint}>
          <div className="flex flex-col gap-[8px]">
            <div className="flex gap-[8px]">
              {presetModels.length > 0 ? (
                <select
                  id="xp-model"
                  className="xp-input font-mono"
                  value={modelSelectValue}
                  onChange={(event) => {
                    if (event.target.value === CUSTOM_MODEL_OPTION) {
                      setCustomModel(true);
                      setError(null);
                      setResult(null);
                    } else {
                      setCustomModel(false);
                      update({ model: event.target.value });
                    }
                  }}
                >
                  {presetModels.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                  <option value={CUSTOM_MODEL_OPTION}>{m.customModel}</option>
                </select>
              ) : (
                customModelInput(false)
              )}
              <button
                type="button"
                className="xp-btn xp-btn-secondary xp-btn-sm shrink-0"
                disabled={testing || !form.apiKey.trim() || !form.model.trim()}
                onClick={() => void test()}
              >
                {testing ? m.testingBtn : m.testBtn}
              </button>
            </div>
            {presetModels.length > 0 && modelSelectValue === CUSTOM_MODEL_OPTION && customModelInput(true)}
            {result &&
              (result.ok ? (
                <Note tone="success">
                  {result.ms}ms OK · {result.model}
                </Note>
              ) : (
                <Note tone="danger">
                  {result.ms}ms
                  {result.status ? ` · HTTP ${result.status}` : ''} · {result.message}
                </Note>
              ))}
          </div>
        </Field>

        {error && <Note tone="danger">{error}</Note>}
      </Section>

      {/* 有未保存修改时才渲染保存栏（平时不占焦点、不被读屏读到） */}
      {dirty && (
        <div className="xp-savebar fixed inset-x-0 bottom-0 z-40 border-t border-[var(--x-border)] bg-[var(--x-popover-bg)]">
          <div className="mx-auto flex max-w-[680px] items-center justify-between gap-[12px] px-[20px] py-[12px]">
            <span className="text-[14px] font-bold">{m.unsavedChanges}</span>
            <div className="flex gap-[8px]">
              <button
                type="button"
                className="xp-btn xp-btn-ghost xp-btn-sm"
                onClick={() => {
                  setForm(toForm(saved));
                  setError(null);
                  setResult(null);
                }}
              >
                {m.discard}
              </button>
              <button type="button" className="xp-btn xp-btn-primary xp-btn-sm" onClick={() => void save()}>
                {m.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function toForm(settings: ApiConfig): ApiConfig {
  return { apiBaseUrl: settings.apiBaseUrl, apiKey: settings.apiKey, model: settings.model };
}

// ---------------------------------------------------------------------------
// 配置备份
// ---------------------------------------------------------------------------

function BackupPanel({
  settings,
  locale,
  m,
  notify,
  onImported,
}: {
  settings: ExtensionSettings;
  locale: UiLocale;
  m: Messages['options'];
  notify: (message: string, tone?: Tone) => void;
  onImported: (settings: ExtensionSettings) => Promise<ExtensionSettings>;
}) {
  const [includeKey, setIncludeKey] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    const bundle = buildExportBundle(settings, includeKey);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `x-persona-config-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(includeKey ? m.exportedWithKeyToast : m.exportedToast);
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const imported = parseImportBundle(await file.text(), locale);
      await onImported(imported);
      notify(m.importedToast);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : m.importFailedFallback);
    }
  };

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        <button type="button" className="xp-btn xp-btn-secondary xp-btn-sm" onClick={exportJson}>
          {m.exportJson}
        </button>
        <label className="flex cursor-pointer items-center gap-[8px] text-[14px]">
          <input
            type="checkbox"
            className="size-[16px] accent-[var(--x-accent)]"
            checked={includeKey}
            onChange={(event) => setIncludeKey(event.target.checked)}
          />
          {m.includeApiKey}
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-[8px]">
        <button type="button" className="xp-btn xp-btn-secondary xp-btn-sm" onClick={() => fileInput.current?.click()}>
          {m.importJson}
        </button>
        <span className="text-[12.5px] leading-[18px] text-[var(--x-text-muted)]">{m.importHint}</span>
      </div>
      {importError && <Note tone="danger">{m.importFailedPrefix(importError)}</Note>}
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          void importJson(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}
