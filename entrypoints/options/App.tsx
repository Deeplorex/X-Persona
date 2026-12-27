/**
 * 独立配置页：API 配置（BYOK）、人设管理、入口开关、配置备份、中英文界面切换。
 * 极简双栏（标签 | 控件），最大内容宽度 680px。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { cn } from '@/lib/cn';
import { getMessages, resolveUiLocale, type Messages } from '@/lib/i18n';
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

const MODEL_SUGGESTIONS = [
  'deepseek-chat',
  'deepseek-reasoner',
  'gpt-4o-mini',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'claude-haiku-4-5',
  'qwen-plus',
  'glm-4.5-air',
];

type Tone = 'muted' | 'danger' | 'success';

function sameApi(a: ApiConfig, b: ApiConfig): boolean {
  return (
    a.apiBaseUrl.trim() === b.apiBaseUrl &&
    a.apiKey.trim() === b.apiKey &&
    a.model.trim() === b.model
  );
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
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestConnectionResult | null>(null);

  // 已保存的 API 配置在别处发生变化（保存成功 / 导入）时，把表单拉回与存储一致；
  // 只保存人设、切换开关、切换语言不会触发，未保存的输入不会被冲掉
  const savedSignature = `${saved.apiBaseUrl}\u0000${saved.apiKey}\u0000${saved.model}`;
  useEffect(() => {
    setForm(toForm(saved));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSignature]);

  const dirty = !sameApi(form, toForm(saved));

  const update = (patch: Partial<ApiConfig>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setError(null);
    setResult(null);
  };

  const save = async () => {
    const apiBaseUrl = form.apiBaseUrl.trim();
    const apiKey = form.apiKey.trim();
    const model = form.model.trim();
    if (!/^https?:\/\/\S+$/i.test(apiBaseUrl)) return setError(m.invalidBaseUrl);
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

  return (
    <>
      <Section title={m.apiTitle} description={m.apiDesc}>
        <Field label={m.apiBaseUrlLabel} hint={m.apiBaseUrlHint}>
          <input
            className="xp-input font-mono"
            spellCheck={false}
            autoComplete="off"
            value={form.apiBaseUrl}
            placeholder={DEFAULT_API_BASE_URL}
            onChange={(event) => update({ apiBaseUrl: event.target.value })}
          />
        </Field>

        <Field label={m.apiKeyLabel} hint={m.apiKeyHint}>
          <div className="flex gap-[8px]">
            <input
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

        <Field label={m.modelLabel} hint={m.modelHint}>
          <div className="flex flex-col gap-[8px]">
            <div className="flex gap-[8px]">
              <input
                className="xp-input font-mono"
                list="xp-model-suggestions"
                spellCheck={false}
                autoComplete="off"
                value={form.model}
                onChange={(event) => update({ model: event.target.value })}
              />
              <datalist id="xp-model-suggestions">
                {MODEL_SUGGESTIONS.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <button
                type="button"
                className="xp-btn xp-btn-secondary xp-btn-sm shrink-0"
                disabled={testing || !form.apiKey.trim() || !form.model.trim()}
                onClick={() => void test()}
              >
                {testing ? m.testingBtn : m.testBtn}
              </button>
            </div>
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
