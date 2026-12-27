import { describe, expect, it } from 'vitest';
import { detectLang, pickPersonaForLang, type LangInfo } from '@/lib/lang';
import { DEFAULT_PERSONAS } from '@/lib/storage';
import type { Persona } from '@/lib/types';

const code = (text: string): string | null => detectLang(text)?.code ?? null;

describe('detectLang（本地语种识别）', () => {
  it('假名、谚文出现即定；混在里面的拉丁品牌名不干扰', () => {
    expect(code('TypeScriptの型パズル、楽しい')).toBe('ja');
    expect(code('今日、TypeScript で CI の時間を半分にした')).toBe('ja');
    expect(code('이게 맞나 싶다')).toBe('ko');
  });

  it('汉字占三成以上算中文，否则按拉丁字母处理', () => {
    expect(code('今天把 CI 时间砍了一半')).toBe('zh');
    expect(code('今天用 TypeScript 重写了 CI')).toBe('zh');
    expect(code('The best 小笼包 in town!')).toBe('en');
  });

  it.each([
    ['just shipped it, no tests', 'en'],
    ['We just shipped a new build and the tests are green', 'en'],
    ['No tengo ni idea de lo que estoy haciendo', 'es'],
    ["Je pense que c'est une bonne idée", 'fr'],
    ['Não sei o que estou fazendo com isso', 'pt'],
    ['Ich habe keine Ahnung, was ich hier machen soll', 'de'],
    ['Non ho idea di cosa sto facendo con questa cosa', 'it'],
  ])('拉丁字母按功能词区分：%s → %s', (text, expected) => {
    expect(code(text)).toBe(expected);
  });

  it('功能词不足以定种时按英语处理并标记 uncertain，让模型自己判断', () => {
    expect(detectLang('Nice one!')).toMatchObject({ code: 'en', uncertain: true });
    expect(detectLang('We just shipped a new build and the tests are green')?.uncertain).toBeUndefined();
  });

  it('西里尔字母：带俄语独有字母才算俄语，其余只报“西里尔”', () => {
    expect(detectLang('Мы просто делаем свою работу хорошо')).toMatchObject({ code: 'ru', label: 'RU' });
    expect(detectLang('Привет, як справи')).toMatchObject({ code: 'other', name: expect.stringContaining('Cyrillic') });
  });

  it('链接、@、话题标签不参与判断；纯符号没有语种', () => {
    expect(code('https://x.com/someone/status/1 https://t.co/abc @someone #hashtag')).toBeNull();
    expect(code('🔥🔥🔥')).toBeNull();
  });
});

describe('pickPersonaForLang（按原帖语种挑人设）', () => {
  const [indie, jp, meme, zh] = DEFAULT_PERSONAS;
  const personas = DEFAULT_PERSONAS.map((p) => ({ ...p }));
  const lang = (partial: Pick<LangInfo, 'code'>): LangInfo => ({ name: partial.code, label: '', ...partial });

  it('同语区的人设优先', () => {
    expect(pickPersonaForLang(personas, indie.id, lang({ code: 'ja' }))?.id).toBe(jp.id);
    expect(pickPersonaForLang(personas, indie.id, lang({ code: 'zh' }))?.id).toBe(zh.id);
  });

  it('同语区有多个时默认人设优先', () => {
    expect(pickPersonaForLang(personas, meme.id, lang({ code: 'en' }))?.id).toBe(meme.id);
    expect(pickPersonaForLang(personas, indie.id, lang({ code: 'en' }))?.id).toBe(indie.id);
  });

  it('没有同语区的：先用 auto 人设，再回退到默认人设', () => {
    const auto: Persona = { ...indie, id: 'auto', name: 'Auto', targetLang: 'auto' };
    const withAuto = [indie, auto].map((p) => ({ ...p }));
    expect(pickPersonaForLang(withAuto, indie.id, lang({ code: 'es' }))?.id).toBe(auto.id);
    // 确有同语区人设时不轮到 auto
    expect(pickPersonaForLang([...withAuto, { ...jp }], indie.id, lang({ code: 'ja' }))?.id).toBe(jp.id);
    expect(pickPersonaForLang(personas, indie.id, lang({ code: 'ko' }))?.id).toBe(indie.id);
  });

  it('认不出语种或默认人设不存在时，取默认 / 第一个人设', () => {
    expect(pickPersonaForLang(personas, indie.id, null)?.id).toBe(indie.id);
    expect(pickPersonaForLang(personas, 'missing', lang({ code: 'ja' }))?.id).toBe(jp.id);
  });
});
