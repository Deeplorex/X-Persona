import { describe, expect, it } from 'vitest';
import { describeLayout, fitDraftLayout, layoutOf, restoreTokenCase, startsWithListMarker } from '@/lib/layout';

describe('layoutOf / describeLayout（草稿版式）', () => {
  it('单行；首尾空白不算', () => {
    expect(describeLayout('今天把 CI 时间砍了一半')).toBe('1 line.');
    expect(describeLayout('  今天把 CI 时间砍了一半 \n ')).toBe('1 line.');
  });

  it('多行无空行：紧凑列表', () => {
    const draft = '1. 先写测试\n2. 少开会\n3. 多睡觉';
    expect(layoutOf(draft)).toEqual({ lines: 3, paragraphs: 1, blankLines: 0, list: 'numbered', emojiLedLines: 0 });
    expect(describeLayout(draft)).toBe('3 lines, no blank lines; numbered list.');
  });

  it('段落之间有空行；Windows 换行符也认', () => {
    const draft = '今天把 CI 时间砍了一半。\r\n\r\n做法很简单：缓存依赖 + 并行测试。\r\n';
    expect(layoutOf(draft)).toMatchObject({ lines: 2, paragraphs: 2, blankLines: 1, list: 'none' });
    expect(describeLayout(draft)).toBe('2 paragraphs, a blank line between them.');
  });

  it('项目符号与表情开头的行', () => {
    expect(describeLayout('- a\n- b\n- c')).toBe('3 lines, no blank lines; bulleted list.');
    expect(describeLayout('🚀 发布了\n🐛 修了两个 bug')).toBe('2 lines, no blank lines; 2 lines start with an emoji.');
    // 只有一行以 "* " 开头不算列表（比如 *强调*）
    expect(describeLayout('* emphasis * works')).toBe('1 line.');
  });

  it('中文里序号后不加空格也算列表；小数和年份不算', () => {
    expect(describeLayout('1.先写测试\n2.少开会')).toBe('2 lines, no blank lines; numbered list.');
    expect(describeLayout('3.5x faster\n2023. What a year.')).toBe('2 lines, no blank lines.');
  });
});

describe('fitDraftLayout（候选贴合草稿版式，不调模型）', () => {
  it('草稿是紧凑列表：去掉模型在列表项之间多出的空行', () => {
    const draft = '1. 先写测试\n2. 少开会\n3. 多睡觉';
    expect(fitDraftLayout('1. Write tests first\n\n2. Fewer meetings\n\n3. Sleep more', draft)).toBe(
      '1. Write tests first\n2. Fewer meetings\n3. Sleep more',
    );
  });

  it('草稿只有一行：候选的硬换行并掉，中日韩文字之间不留空格', () => {
    expect(fitDraftLayout('CI time cut in half.\nMostly by deleting config.', '今天把 CI 时间砍了一半')).toBe(
      'CI time cut in half. Mostly by deleting config.',
    );
    expect(fitDraftLayout('CI 时间砍了一半，\n多半是删配置删出来的。', '今天把 CI 时间砍了一半')).toBe(
      'CI 时间砍了一半，多半是删配置删出来的。',
    );
  });

  it('草稿自己有空行：候选的空行原样保留；候选丢掉的空行没法可靠地补，不硬补', () => {
    const draft = '第一段。\n\n第二段。';
    expect(fitDraftLayout('Para one.\n\nPara two.', draft)).toBe('Para one.\n\nPara two.');
    expect(fitDraftLayout('Para one.\nPara two.', draft)).toBe('Para one.\nPara two.');
  });
});

describe('restoreTokenCase / startsWithListMarker', () => {
  it('@handle 与 #hashtag 照草稿里的写法还原大小写', () => {
    const draft = '感谢 @DanceOnCode 的 #BuildInPublic 系列';
    expect(restoreTokenCase('thanks to @danceoncode for the #buildinpublic series', draft)).toBe(
      'thanks to @DanceOnCode for the #BuildInPublic series',
    );
    // 草稿里没有的标签不动
    expect(restoreTokenCase('shipped #AI today', draft)).toBe('shipped #AI today');
  });

  it('草稿首个非空行是否以列表符号开头', () => {
    expect(startsWithListMarker('1. 先写测试\n2. 少开会')).toBe(true);
    expect(startsWithListMarker('\n- a\n- b')).toBe(true);
    expect(startsWithListMarker('这周学到的三件事：\n1. 先写测试')).toBe(false);
    expect(startsWithListMarker('3.5x faster')).toBe(false);
  });
});
