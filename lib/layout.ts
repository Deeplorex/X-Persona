/**
 * 草稿版式：分行 / 分段 / 列表符号 / 表情开头。
 *
 * 只做确定性的描述与兜底修正，不调模型：
 * - describeLayout 写进 prompt，让模型有明确的版式目标（而不是凭感觉重排）；
 * - fitDraftLayout 在模型没照做时修掉最常见的两种跑偏：列表项之间多出空行、单行草稿被拆成多行。
 * 反方向（草稿有空行而候选没有）没法可靠地补，交给 prompt 约束。
 */

export interface DraftLayout {
  /** 行数（不含首尾空行） */
  lines: number;
  /** 段数（空行分隔） */
  paragraphs: number;
  /** 段间空行总数 */
  blankLines: number;
  list: 'none' | 'numbered' | 'bullet';
  /** 以表情开头的行数 */
  emojiLedLines: number;
}

/**
 * 行首编号：点 / 括号后要有空白，或者紧跟非 ASCII 字符（中文里常写 “1.先写测试”，不加空格）。
 * 这样 “3.5x faster” “2023. What a year” 不会被当成列表。
 */
const NUMBERED_RE = /^\s*\d{1,3}(?:[.)](?:\s+|(?=[^\x00-\x7F]))|、\s*)/;
/** 后面必须跟空白，免得把 *强调* 当成项目符号 */
const BULLET_RE = /^\s*[-*•–]\s+/;
const EMOJI_LEAD_RE = /^\s*\p{Extended_Pictographic}/u;

/** 统一成 LF；只去首尾空白，草稿内部的分行与空行原样保留 */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** 行首的列表符号（编号或项目符号），没有则返回空串 */
export function listMarkerOf(line: string): string {
  const match = NUMBERED_RE.exec(line) ?? BULLET_RE.exec(line);
  return match ? match[0].trimStart() : '';
}

export function startsWithListMarker(text: string): boolean {
  const first = normalizeNewlines(text).split('\n').find((line) => line.trim() !== '');
  return first ? listMarkerOf(first) !== '' : false;
}

export function layoutOf(text: string): DraftLayout {
  const lines = normalizeNewlines(text).trim().split('\n');
  const content = lines.filter((line) => line.trim() !== '');
  const numbered = content.filter((line) => NUMBERED_RE.test(line)).length;
  const bulleted = content.filter((line) => BULLET_RE.test(line)).length;
  return {
    lines: content.length,
    paragraphs: lines.join('\n').trim().split(/\n[ \t]*\n/).filter((part) => part.trim() !== '').length,
    blankLines: lines.length - content.length,
    list: numbered >= 2 ? 'numbered' : bulleted >= 2 ? 'bullet' : 'none',
    emojiLedLines: content.filter((line) => EMOJI_LEAD_RE.test(line)).length,
  };
}

/** 给模型看的版式摘要，例如 “4 lines, no blank lines; numbered list” */
export function describeLayout(text: string): string {
  const layout = layoutOf(text);
  const parts: string[] = [];
  if (layout.lines <= 1) parts.push('1 line');
  else if (layout.paragraphs <= 1) parts.push(`${layout.lines} lines, no blank lines`);
  else parts.push(`${layout.paragraphs} paragraphs, a blank line between them`);
  if (layout.list === 'numbered') parts.push('numbered list');
  else if (layout.list === 'bullet') parts.push('bulleted list');
  if (layout.emojiLedLines >= 2) parts.push(`${layout.emojiLedLines} lines start with an emoji`);
  return `${parts.join('; ')}.`;
}

const HAN_KANA = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}`;
/** 中日韩标点（句号、逗号、引号等） */
const CJK_PUNCT = String.raw`\u3000-\u303f\uff00-\uffef`;
const CJK_EDGE_RE = new RegExp(`^[${HAN_KANA}${CJK_PUNCT}]$`, 'u');

/** 把硬换行并成一行：拉丁文字之间补空格，中日韩文字（及其标点）之间直接相连 */
function joinHardLines(text: string): string {
  return normalizeNewlines(text)
    .trim()
    .replace(/[ \t]*\n+[ \t]*/g, (gap, offset: number, whole: string) => {
      const before = whole[offset - 1] ?? '';
      const after = whole[offset + gap.length] ?? '';
      return CJK_EDGE_RE.test(before) && CJK_EDGE_RE.test(after) ? '' : ' ';
    });
}

/**
 * 让候选贴合草稿的版式。只做确定安全的修正：
 * - 草稿只有一行 → 候选的硬换行并掉；
 * - 草稿没有空行 → 去掉候选里的空行（模型爱把紧凑的列表写成隔行列表）。
 */
export function fitDraftLayout(text: string, draft: string): string {
  const want = layoutOf(draft);
  if (want.lines <= 1) return joinHardLines(text);
  if (want.blankLines === 0) return text.replace(/\n[ \t]*\n+/g, '\n');
  return text;
}

/** @handle、#hashtag、$cashtag：原样照抄草稿里的写法（小写风格的人设容易把它们改了大小写） */
const TOKEN_RE = /[@#$][\p{L}\p{N}_]+/gu;

export function restoreTokenCase(text: string, draft: string): string {
  const wanted = new Map<string, string>();
  for (const match of normalizeNewlines(draft).matchAll(TOKEN_RE)) wanted.set(match[0].toLowerCase(), match[0]);
  if (wanted.size === 0) return text;
  return text.replace(TOKEN_RE, (token) => wanted.get(token.toLowerCase()) ?? token);
}
