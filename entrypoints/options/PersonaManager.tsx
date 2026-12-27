/**
 * 人设管理：列表（排序 / 设默认 / 编辑 / 删除）+ 编辑表单。
 * 所有修改都通过 `onChange` 交回 App 统一落盘，组件本身不碰 storage。
 */
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { cn } from '@/lib/cn';
import { getMessages } from '@/lib/i18n';
import { createId } from '@/lib/storage';
import { TARGET_LANGS, type Persona, type TargetLang, type UiLocale } from '@/lib/types';

/** 浮窗胶囊栏展示的人设数量 */
export const PILL_COUNT = 4;

/** 表单草稿：数字字段用字符串，避免输入中途为空时被强制回填 */
interface Draft {
  name: string;
  targetLang: TargetLang;
  systemPrompt: string;
  maxChars: string;
  variants: string;
}

const EMPTY_DRAFT: Draft = { name: '', targetLang: 'auto', systemPrompt: '', maxChars: '280', variants: '3' };

const toDraft = (persona: Persona): Draft => ({
  name: persona.name,
  targetLang: persona.targetLang,
  systemPrompt: persona.systemPrompt,
  maxChars: String(persona.maxChars),
  variants: String(persona.variants),
});

type Tone = 'muted' | 'danger' | 'success';

interface Props {
  personas: Persona[];
  defaultPersonaId: string;
  locale: UiLocale;
  onChange: (personas: Persona[], defaultPersonaId?: string) => Promise<unknown>;
  notify: (message: string, tone?: Tone) => void;
}

export function PersonaManager({ personas, defaultPersonaId, locale, onChange, notify }: Props) {
  const m = getMessages(locale).options;
  // null = 未在编辑；'new' = 新建；其余为正在编辑的人设 id
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);
  const dragIndex = useRef<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const startEdit = (persona: Persona) => {
    setDraft(toDraft(persona));
    setFormError(null);
    setEditingId(persona.id);
  };

  const startCreate = () => {
    setDraft(EMPTY_DRAFT);
    setFormError(null);
    setEditingId('new');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setFormError(null);
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= personas.length || from === to) return;
    const next = personas.slice();
    const item = next[from];
    if (!item) return;
    next.splice(from, 1);
    next.splice(to, 0, item);
    void onChange(next);
  };

  const remove = (persona: Persona) => {
    if (personas.length <= 1) {
      notify(m.keepOnePersona, 'danger');
      return;
    }
    if (!window.confirm(m.deletePersonaConfirm(persona.name))) return;
    void onChange(personas.filter((p) => p.id !== persona.id)).then(() => {
      if (editingId === persona.id) cancelEdit();
      notify(m.deletedPersonaToast);
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.name.trim();
    const systemPrompt = draft.systemPrompt.trim();
    const maxChars = Number(draft.maxChars);
    const variants = Number(draft.variants);
    if (!name) return setFormError(m.errPersonaName);
    if (!systemPrompt) return setFormError(m.errPersonaPrompt);
    if (!Number.isInteger(maxChars) || maxChars < 20 || maxChars > 25000) {
      return setFormError(m.errPersonaMaxChars);
    }
    if (!Number.isInteger(variants) || variants < 1 || variants > 3) {
      return setFormError(m.errPersonaVariants);
    }
    const persona: Persona = {
      id: editingId === 'new' ? createId() : editingId ?? createId(),
      name,
      targetLang: draft.targetLang,
      systemPrompt,
      maxChars,
      variants,
    };
    const creating = editingId === 'new';
    const next = creating ? [...personas, persona] : personas.map((p) => (p.id === persona.id ? persona : p));
    setFormError(null);
    void onChange(next).then(() => {
      cancelEdit();
      notify(creating ? m.createdPersonaToast : m.savedPersonaToast);
    });
  };

  const onDragStart = (index: number) => (event: DragEvent<HTMLElement>) => {
    dragIndex.current = index;
    event.dataTransfer.effectAllowed = 'move';
  };

  const onDragOver = (index: number) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropIndex(index);
  };

  const onDrop = (index: number) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (dragIndex.current !== null) move(dragIndex.current, index);
    dragIndex.current = null;
    setDropIndex(null);
  };

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-col">
        {personas.map((persona, index) => {
          const isDefault = persona.id === defaultPersonaId;
          return (
            <div
              key={persona.id}
              className={cn(
                'xp-row grid grid-cols-[auto_auto_1fr_auto] items-center gap-[10px] rounded-[12px] px-[6px] py-[4px]',
              )}
              draggable={editingId === null}
              data-dragging={dropIndex !== null && dragIndex.current === index ? 'true' : undefined}
              data-drop-target={dropIndex === index && dragIndex.current !== index ? 'true' : undefined}
              onDragStart={onDragStart(index)}
              onDragOver={onDragOver(index)}
              onDragLeave={() => setDropIndex((current) => (current === index ? null : current))}
              onDrop={onDrop(index)}
              onDragEnd={() => {
                dragIndex.current = null;
                setDropIndex(null);
              }}
            >
              <span className="cursor-grab text-[var(--x-text-muted)]" title={m.dragToReorder} aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="9" cy="6" r="1.4" />
                  <circle cx="15" cy="6" r="1.4" />
                  <circle cx="9" cy="12" r="1.4" />
                  <circle cx="15" cy="12" r="1.4" />
                  <circle cx="9" cy="18" r="1.4" />
                  <circle cx="15" cy="18" r="1.4" />
                </svg>
              </span>

              <button
                type="button"
                className={cn('xp-icon-btn', isDefault && 'text-[var(--x-accent)]')}
                title={isDefault ? m.defaultPersonaTitle : m.setDefaultPersonaTitle}
                aria-label={isDefault ? m.defaultPersonaAria : m.setDefaultPersonaAria}
                aria-pressed={isDefault}
                disabled={isDefault}
                onClick={() => void onChange(personas, persona.id)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill={isDefault ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z" />
                </svg>
              </button>

              <button
                type="button"
                className="min-w-0 cursor-pointer rounded-[8px] px-[6px] py-[4px] text-left"
                onClick={() => startEdit(persona)}
              >
                <div className="flex items-center gap-[8px]">
                  <span className="truncate text-[15px] leading-[20px] font-bold">{persona.name}</span>
                  <span className="shrink-0 rounded-full bg-[var(--x-pill-bg)] px-[8px] font-mono text-[11px] leading-[17px] text-[var(--x-text-muted)]">
                    {m.langLabels[persona.targetLang]}
                  </span>
                  {index < PILL_COUNT && (
                    <span className="shrink-0 text-[11px] leading-[16px] text-[var(--x-text-muted)]">{m.pillBadge(index + 1)}</span>
                  )}
                </div>
                <div className="truncate text-[13px] leading-[18px] text-[var(--x-text-muted)]">
                  {persona.systemPrompt ? persona.systemPrompt.split('\n')[0] : m.noPromptYet}
                  {' · '}
                  {m.personaMeta(persona.maxChars, persona.variants)}
                </div>
              </button>

              <div className="flex items-center">
                <IconAction icon="up" label={m.moveUp} disabled={index === 0} onClick={() => move(index, index - 1)} />
                <IconAction
                  icon="down"
                  label={m.moveDown}
                  disabled={index === personas.length - 1}
                  onClick={() => move(index, index + 1)}
                />
                <IconAction icon="edit" label={m.edit} onClick={() => startEdit(persona)} />
                <IconAction icon="trash" label={m.delete} onClick={() => remove(persona)} danger />
              </div>
            </div>
          );
        })}
      </div>

      {editingId === null ? (
        <div>
          <button type="button" className="xp-btn xp-btn-secondary xp-btn-sm" onClick={startCreate}>
            {m.createPersona}
          </button>
        </div>
      ) : (
        <form
          onSubmit={submit}
          className="flex flex-col gap-[12px] rounded-[16px] border border-[var(--x-border)] p-[16px]"
        >
          <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
            <label className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-bold">{m.fieldName}</span>
              <input
                className="xp-input"
                value={draft.name}
                maxLength={40}
                autoFocus
                placeholder={m.namePlaceholder}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-bold">{m.fieldTargetLang}</span>
              <select
                className="xp-input"
                value={draft.targetLang}
                onChange={(event) => setDraft({ ...draft, targetLang: event.target.value as TargetLang })}
              >
                {TARGET_LANGS.map((lang) => (
                  <option key={lang} value={lang}>
                    {m.langLabels[lang]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-[6px]">
            <span className="text-[13px] font-bold">{m.fieldSystemPrompt}</span>
            <textarea
              className="xp-input"
              value={draft.systemPrompt}
              placeholder={m.promptPlaceholder}
              onChange={(event) => setDraft({ ...draft, systemPrompt: event.target.value })}
            />
            <span className="text-[12.5px] leading-[18px] text-[var(--x-text-muted)]">
              {m.promptHint}
            </span>
          </label>

          <div className="grid grid-cols-1 gap-[12px] sm:grid-cols-2">
            <label className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-bold">{m.fieldMaxChars}</span>
              <input
                className="xp-input font-mono"
                type="number"
                min={20}
                max={25000}
                value={draft.maxChars}
                onChange={(event) => setDraft({ ...draft, maxChars: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-bold">{m.fieldVariants}</span>
              <input
                className="xp-input font-mono"
                type="number"
                min={1}
                max={3}
                value={draft.variants}
                onChange={(event) => setDraft({ ...draft, variants: event.target.value })}
              />
            </label>
          </div>

          {formError && <p className="text-[12.5px] leading-[18px] text-[var(--x-danger)]">{formError}</p>}

          <div className="flex justify-end gap-[8px]">
            <button type="button" className="xp-btn xp-btn-secondary xp-btn-sm" onClick={cancelEdit}>
              {m.cancel}
            </button>
            <button type="submit" className="xp-btn xp-btn-primary xp-btn-sm" disabled={!draft.name.trim()}>
              {editingId === 'new' ? m.createSubmit : m.savePersonaSubmit}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** 行内图标按钮 */
function IconAction({
  icon,
  label,
  onClick,
  disabled,
  danger,
}: {
  icon: 'up' | 'down' | 'edit' | 'trash';
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const paths = {
    up: ['M12 19V5', 'M5 12l7-7 7 7'],
    down: ['M5 12l7 7 7-7', 'M12 5v14'],
    edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
    trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'],
  } as const;
  return (
    <button
      type="button"
      className={cn('xp-icon-btn', danger && 'hover:text-[var(--x-danger)]!')}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {paths[icon].map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </button>
  );
}
