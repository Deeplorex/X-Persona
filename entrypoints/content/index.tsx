/**
 * 内容脚本入口：挂载全局唯一的 Shadow DOM 浮窗，接上双入口注入、主题监听与键盘流。
 *
 * 单例架构：无论时间线里有多少条推文，Shadow DOM + React root 只有一个；
 * 注入到推文里的只是纯原生 <button>（见 observer.ts / buttons.ts）。
 */
import './style.css';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { resolveUiLocale } from '@/lib/i18n';
import { loadPublicSettings, watchPublicSettings } from '@/lib/storage';
import { createStore } from '@/lib/store';
import { shadowHostThemeCss } from '@/lib/theme';
import type { PublicSettings, TriggerPayload } from '@/lib/types';
import {
  ensureLightDomStyles,
  INJECTED_ATTR,
  removeInjectedButtons,
  STYLES_ATTR,
  updateInjectedButtonLabels,
} from './buttons';
import { PopoverController } from './controller';
import {
  collectTweetContext,
  findReplyContext,
  getActiveEditor,
  insertTextIntoEditor,
  openQuoteEditor,
  openReplyEditor,
  readEditorText,
  SEL,
} from './dom-utils';
import { startEntryInjector, type EntryInjector } from './observer';
import { Popover } from './Popover';
import { startStream } from './stream';
import { watchTheme } from './theme';

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  cssInjectionMode: 'ui',
  // 不向页面 postMessage 通报“内容脚本已启动”，减少对宿主页面的干扰
  noScriptStartedPostMessage: true,

  async main(ctx) {
    // 1) 配置（不含 apiKey 明文），并跟随配置页的修改
    const settingsStore = createStore<PublicSettings>(await loadPublicSettings());
    let injector: EntryInjector | null = null;
    const controller = new PopoverController({
      getSettings: settingsStore.get,
      startStream: (request, handlers) => startStream(request, handlers, resolveUiLocale(settingsStore.get().uiLang)),
      openTweetEditor,
      writeBack,
      readDraft: readEditorText,
      copyText: (text) => navigator.clipboard.writeText(text).then(() => true, () => false),
    });

    const stopWatchingSettings = watchPublicSettings((next) => {
      const prev = settingsStore.get();
      settingsStore.set(next);
      const prevLocale = resolveUiLocale(prev.uiLang);
      const nextLocale = resolveUiLocale(next.uiLang);
      if (nextLocale !== prevLocale) updateInjectedButtonLabels(nextLocale);
      if (!next.enableComposerBtn && prev.enableComposerBtn) removeInjectedButtons('composer');
      if (!next.enableTweetBtn && prev.enableTweetBtn) removeInjectedButtons('tweet');
      if (
        next.enableComposerBtn !== prev.enableComposerBtn ||
        next.enableTweetBtn !== prev.enableTweetBtn
      ) {
        injector?.scan();
      }
      controller.reconcileSettings();
    });
    ctx.onInvalidated(stopWatchingSettings);

    // 2) 唯一的 Shadow DOM 浮窗
    const ui = await createShadowRootUi(ctx, {
      name: 'xpersona-popover',
      position: 'inline',
      anchor: 'body',
      css: shadowHostThemeCss(),
      onMount: (container) => {
        const mount = document.createElement('div');
        container.appendChild(mount);
        const root = createRoot(mount);
        root.render(
          <Popover controller={controller} settingsStore={settingsStore} onOpenOptions={openOptions} />,
        );
        return root;
      },
      onRemove: (root) => root?.unmount(),
    });
    ui.mount();
    const shadowHost = ui.shadowHost;

    // 3) 三态主题：body 背景色 → 宿主 data-xp-theme + 注入按钮的 muted 色
    const stopWatchingTheme = watchTheme((theme) => {
      shadowHost.dataset.xpTheme = theme;
      ensureLightDomStyles(theme);
    });

    // 4) 双入口注入
    injector = startEntryInjector({
      getSettings: settingsStore.get,
      onComposer: ({ editor, button }) => {
        openPopover({
          mode: 'composer',
          anchorRect: button.getBoundingClientRect(),
          anchorEl: button,
          draftText: readEditorText(editor),
          editorEl: editor,
          // 回复框里触发时带上被回复的推文：只用来按对方语种挑人设，不进 prompt
          tweetContext: findReplyContext(editor) ?? undefined,
        });
      },
      onTweet: ({ article, button }) => {
        const tweetContext = collectTweetContext(article);
        // 正文和 handle 都抓不到：不是一张正常渲染的推文卡片，不打扰
        if (!tweetContext || (!tweetContext.tweetText && !tweetContext.authorHandle)) return;
        openPopover({
          mode: 'tweet',
          anchorRect: button.getBoundingClientRect(),
          anchorEl: button,
          tweetContext,
        });
      },
    });

    // 5) 键盘事件流 + 点击浮窗外部关闭
    window.addEventListener('keydown', onKeyDown, { capture: true, signal: ctx.signal });
    window.addEventListener('pointerdown', onPointerDown, { capture: true, signal: ctx.signal });

    ctx.onInvalidated(() => {
      controller.close();
      injector?.destroy();
      stopWatchingTheme();
      removeInjectedButtons();
      document.querySelector(`style[${STYLES_ATTR}]`)?.remove();
    });

    /** 唤醒浮窗。X 会把弹层层追加到 body 末尾，宿主跟着挪到最后，保证层叠顺序永远在上 */
    function openPopover(payload: TriggerPayload): void {
      if (document.body.lastElementChild !== shadowHost) document.body.appendChild(shadowHost);
      controller.open(payload);
    }

    function openOptions(): void {
      void browser.runtime.sendMessage({ type: 'OPEN_OPTIONS' }).catch(() => undefined);
    }

    /**
     * 选中版本后写回 X 发帖框。tweet 模式的编辑器由 `openTweetEditor` 先打开再传进来；
     * 写不进去时至少把候选放进剪贴板，不让用户白等。
     */
    async function writeBack(payload: TriggerPayload, text: string, opened?: HTMLElement | null): Promise<void> {
      const editor =
        payload.mode === 'composer'
          ? (opened?.isConnected ? opened : (payload.editorEl?.isConnected ? payload.editorEl : null))
          : (opened?.isConnected ? opened : null);
      if (editor && insertTextIntoEditor(editor, text)) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // 剪贴板不可用：静默
      }
    }

    /** tweet 模式选中后：按当前的回应方式打开回复框或引用编辑器；打不开返回 null */
    async function openTweetEditor(payload: TriggerPayload): Promise<HTMLElement | null> {
      const article = payload.tweetContext?.articleEl;
      if (!article?.isConnected) return null;
      return payload.tweetAction === 'quote' ? openQuoteEditor(article) : openReplyEditor(article);
    }

    /** 在聚焦的发帖框上呼出浮窗（Cmd/Ctrl + Shift + K）；浮窗锚在发帖框里的注入按钮上 */
    function openComposerFromEditor(editor: HTMLElement): void {
      const composer = editor.closest<HTMLElement>(SEL.composer);
      const button = composer?.querySelector<HTMLElement>(`[${INJECTED_ATTR}="composer"]`) ?? null;
      const anchor = button ?? editor;
      openPopover({
        mode: 'composer',
        anchorRect: anchor.getBoundingClientRect(),
        anchorEl: anchor,
        draftText: readEditorText(editor),
        editorEl: editor,
        tweetContext: findReplyContext(editor) ?? undefined,
      });
    }

    /** 浮窗打开期间接管快捷键：不让 X 收到这些按键 */
    function swallow(event: KeyboardEvent): void {
      event.preventDefault();
      event.stopPropagation();
    }

    function onKeyDown(event: KeyboardEvent): void {
      // 输入法组合中一律放行（中文候选选字会触发数字键）
      if (event.isComposing || event.keyCode === 229) return;
      // 只认真实按键：页面或本脚本自己派发的合成事件不触发快捷键
      if (!event.isTrusted) return;

      if (controller.isOpen) {
        if (event.key === 'Escape') {
          swallow(event);
          controller.close({ refocus: true });
          return;
        }
        if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
          swallow(event);
          controller.cyclePersona(event.shiftKey ? -1 : 1);
          return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === '1' || event.key === '2' || event.key === '3') {
          swallow(event);
          controller.pick(Number(event.key) - 1);
          return;
        }
        if (event.key === 'r' || event.key === 'R') {
          swallow(event);
          controller.reroll();
          return;
        }
        if ((event.key === 'q' || event.key === 'Q') && controller.mode === 'tweet') {
          swallow(event);
          controller.toggleTweetAction();
        }
        return;
      }

      if (event.code !== 'KeyK' || !event.shiftKey || event.altKey) return;
      if (!event.ctrlKey && !event.metaKey) return;
      const editor = getActiveEditor();
      if (!editor) return;
      swallow(event);
      openComposerFromEditor(editor);
    }

    function onPointerDown(event: PointerEvent): void {
      if (!controller.isOpen) return;
      // 点在浮窗内部时，事件 target 会被重定向为 Shadow DOM 宿主
      if (event.target === shadowHost) return;
      controller.close();
    }
  },
});
