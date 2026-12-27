import { describe, expect, it } from 'vitest';
import { extractHandle, summarizeTweet } from '@/entrypoints/content/dom-utils';
import { SEL } from '@/entrypoints/content/dom-utils';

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

describe('SEL（X 页面选择器）', () => {
  it('与规格中的 data-testid 保持一致', () => {
    expect(SEL.toolBar).toBe('[data-testid="toolBar"]');
    expect(SEL.editor).toBe('[data-testid="tweetTextarea_0"]');
    expect(SEL.tweet).toBe('article[data-testid="tweet"]');
    expect(SEL.group).toBe('article[data-testid="tweet"] [role="group"]');
    expect(SEL.tweetText).toBe('[data-testid="tweetText"]');
    expect(SEL.userName).toBe('[data-testid="User-Name"]');
    expect(SEL.replyBtn).toBe('[data-testid="reply"]');
  });
});
