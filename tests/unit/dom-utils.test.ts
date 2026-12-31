import { describe, expect, it } from 'vitest';
import {
  extractHandle,
  isQuoteLabel,
  isRepostConfirmLabel,
  SEL,
  summarizeTweet,
} from '@/entrypoints/content/dom-utils';

describe('extractHandle', () => {
  it.each([
    ['Elon Musk@elonmusk·2h', 'elonmusk'],
    ['  @some_name_123 ', 'some_name_123'],
    ['中文显示名 @dev', 'dev'],
    ['没有 handle', null],
    ['', null],
  ])('%j → %j', (text, expected) => {
    expect(extractHandle(text)).toBe(expected);
  });

  it('只接受 X 允许的 handle 字符与长度', () => {
    expect(extractHandle('@this_handle_is_way_too_long_for_x')).toBeNull();
    expect(extractHandle('邮件 a@b.com 不是 handle')).toBe('b');
  });
});

describe('summarizeTweet（浮窗顶部引用条）', () => {
  it('压成单行并截到指定长度', () => {
    expect(summarizeTweet('  hello\n\nworld  ', 40)).toBe('hello world');
    const long = 'x'.repeat(60);
    expect(summarizeTweet(long, 40)).toBe(`${'x'.repeat(40)}...`);
  });

  it('短文本不加省略号', () => {
    expect(summarizeTweet('short', 40)).toBe('short');
  });
});

describe('SEL（新版 X 页面选择器：data-* 标记 + useId 语义后缀，没有 data-testid）', () => {
  it('与 2026-12 线上实测的 DOM 保持一致', () => {
    expect(SEL.composer).toBe('[data-composer]');
    expect(SEL.editor).toBe('[data-composer] textarea');
    expect(SEL.iconList).toBe('[data-truncated-list]');
    expect(SEL.iconItem).toBe('[data-truncated-item]');
    expect(SEL.tweet).toBe('article');
    expect(SEL.tweetText).toBe('[id$="-text"]');
    expect(SEL.counts).toBe('[role="group"][id$="-counts"]');
    expect(SEL.replyBtn).toBe('[data-engagement-action="reply"] button');
    expect(SEL.repostBtn).toBe('[data-engagement-action="retweet"] button');
    expect(SEL.likeBtn).toBe('[data-engagement-action="like"]');
    expect(SEL.menuItem).toBe('[role="menuitem"]');
    expect(SEL.dialog).toBe('[role="dialog"]');
  });

  it('所有选择器只含 ASCII 引号（弯引号不会报错，只会静默匹配不到）', () => {
    // 曾因编辑器自动把 " 换成 ” 导致全选落到兜底路径
    const smartQuotes = /[\u2018\u2019\u201C\u201D\u2033\u2036]/;
    for (const [name, selector] of Object.entries(SEL)) {
      expect(selector, name).not.toMatch(smartQuotes);
    }
  });
});

describe('转推菜单项文案（新版没有 testid，只能按文案认）', () => {
  it.each(['Repost', 'Undo repost', 'Retweet', '转推', '轉推', '转发', 'リポスト', '리포스트'])(
    '“%s” 是转推确认项，不能当 Quote 点',
    (label) => {
      expect(isRepostConfirmLabel(label)).toBe(true);
      expect(isQuoteLabel(label)).toBe(false);
    },
  );

  it.each(['Quote', '引用', '引述', '인용', 'Цитировать', 'Citar', 'Citare', 'Zitieren'])('“%s” 是引用项', (label) => {
    expect(isQuoteLabel(label)).toBe(true);
    expect(isRepostConfirmLabel(label)).toBe(false);
  });
});
