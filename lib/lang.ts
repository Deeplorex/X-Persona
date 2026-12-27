/**
 * 轻量语种识别：只看字符集和功能词，不调用模型。
 *
 * 用途是回复时按原帖语种自动挑人设，省掉“先按默认人设生成、再 Tab 切换”那一轮请求。
 * en / ja / zh 与人设的语区一一对应；其它语种没有对应人设时，回退到 auto 或默认人设。
 */
import type { Persona } from './types';

export type LangCode =
  | 'en'
  | 'ja'
  | 'zh'
  | 'ko'
  | 'es'
  | 'fr'
  | 'pt'
  | 'de'
  | 'it'
  | 'ru'
  | 'ar'
  | 'th'
  /** 认得出文字但定不到具体语种（西里尔字母、希伯来字母等），只给人看 */
  | 'other';

export interface LangInfo {
  code: LangCode;
  /** 语种英文名；auto 人设的语种提示直接引用它 */
  name: string;
  /** 浮窗角标用的短标签；没有合适缩写时为空 */
  label: string;
  /** 拉丁字母但功能词不足以定种：按英语挑人设，同时提示模型自行判断 */
  uncertain?: boolean;
}

const EN: LangInfo = { code: 'en', name: 'English', label: 'EN' };
const JA: LangInfo = { code: 'ja', name: 'Japanese', label: 'JA' };
const ZH: LangInfo = { code: 'zh', name: 'Chinese', label: 'ZH' };
const KO: LangInfo = { code: 'ko', name: 'Korean', label: 'KO' };
const RU: LangInfo = { code: 'ru', name: 'Russian', label: 'RU' };
const AR: LangInfo = { code: 'ar', name: 'Arabic', label: 'AR' };
const TH: LangInfo = { code: 'th', name: 'Thai', label: 'TH' };

/** 各语种的高频功能词。只用来区分拉丁字母的几种主要语言；权重见 `detectLatin` */
const LATIN_STOPWORDS: Array<[LangCode, Set<string>]> = (
  [
    [
      'en',
      // 2 字母词只收其它语种列表里没有的（no / me / on / do / as / am / so 都有歧义，不收）
      'is it of to at by we my he if or up an be in the and that with this have just but not what all out get can will dont cant im ive youre they them their was were are for you from has had been being about would could should into than then when which while your only also very still even much many more most over under again never always here there going gonna want need know think time people thanks please one two like back see make made really right look good new old first last long great little own same man woman day days year years says said using used use does didnt doesnt isnt wasnt arent',
    ],
    [
      'es',
      'el la en un no se su al lo me ya mi tu te ni si que los las una por con para esta este estos esa ese eso muy porque sin sobre desde hasta donde todo todos todas nos les entre mis tus pero como mas está más también tambien así cada luego pues años año ser tiene tengo hay fue son está están mismo nada otra otras otro otros unos unas bien día días vez veces nunca siempre todavía todavia aunque hacia según segun durante contra otros quiero puede pueden hemos hoy aquí',
    ],
    [
      'fr',
      'le la et un de ne il on au si se je tu te du que les des est pour dans par pas plus avec sont nous vous ils elle aux cette mais aussi comme tout tous très tres été ete était etait leur leurs depuis entre pendant sans sous bien chez notre votre cela quoi faire fait avoir suis êtes etes être etre ainsi alors encore jamais toujours cest peuvent doivent voulez merci beaucoup seulement ceux celles dont étant ayant vais vient allez',
    ],
    [
      'pt',
      'o a e em um no da do na nos me te mi ti que os para con uma não nao dos das nas por mais como mas seus suas aos ele eles ela elas isso este essa esse estas esses estas já ja também tambem muito muitos muitas foi foram ser são sao tem têm desde entre sobre depois antes sempre ainda quando onde porque enquanto minha lhes lhe nós você voce vocês voces tudo nada algum alguma até ate vezes vez coisa coisas hoje nunca agora então entao aqui',
    ],
    [
      'de',
      'so um der die das und ist nicht ein eine einer einem einen mit für fur auf von dem den des sich wir sie ihr auch als bei aus nach über uber unter durch gegen ohne wie wenn aber oder doch nur noch schon wieder immer sehr mehr meisten eines kann müssen mussen sollen wollen macht machen sagt geben gibt geht gut nie vielleicht wirklich dort hier jetzt heute morgen gestern war hat habe haben bin bist sind werde wirst werden alles etwas nichts nach ich',
    ],
    [
      'it',
      'di e le lo la il un ma ci vi mi ti che non per con una uno del della dei delle nel nella sulla sullo sono come anche gli più piu molto pochi alcuni tutte tutti viene fanno fare fa essere stato stata sempre dopo prima durante tra fra senza sotto sopra contro fino oppure poi allora ecco bene questo questa questi quello quelli quale però perche perché così cosi ogni nostro vostro loro cosa cose quando mentre invece',
    ],
  ] as Array<[LangCode, string]>
).map(([code, words]) => [code, new Set(words.split(' '))]);

/** 认得出文字但不在上表里的语种：只给人读，不参与挑人设 */
const OTHER_SCRIPTS: Array<[string, RegExp]> = [
  ['Hebrew or another right-to-left script', /\p{Script=Hebrew}/u],
  ['Devanagari (Hindi or another Indic language)', /\p{Script=Devanagari}/u],
  ['Greek', /\p{Script=Greek}/u],
  ['Armenian', /\p{Script=Armenian}/u],
  ['Georgian', /\p{Script=Georgian}/u],
];

const KANA_RE = /\p{Script=Hiragana}|\p{Script=Katakana}/gu;
const HANGUL_RE = /\p{Script=Hangul}/gu;
const HAN_RE = /\p{Script=Han}/gu;
const LATIN_RE = /\p{Script=Latin}/gu;
const CYRILLIC_RE = /\p{Script=Cyrillic}/gu;
const ARABIC_RE = /\p{Script=Arabic}/gu;
const THAI_RE = /\p{Script=Thai}/gu;

/** 俄语独有、乌克兰语 / 白俄罗斯语 / 保加利亚语等没有的字母 */
const RUSSIAN_ONLY_RE = /[ыэъё]/u;

function count(text: string, re: RegExp): number {
  return (text.match(re) ?? []).length;
}

/**
 * 拉丁字母定种：按功能词给每种语言打分（3 字母以上 1 分，2 字母 0.5 分，只算不重复的词）。
 * 最高分至少 2 分且领先第二名 1 分以上才认定；否则按英语处理（X 上拉丁字母绝大多数是英语），
 * 但标记 uncertain，让 auto 人设的提示词把定种交给模型。
 */
function detectLatin(clean: string): LangInfo | null {
  const tokens = clean.toLowerCase().replace(/['’]/g, '').match(/\p{Script=Latin}+/gu);
  if (!tokens) return null;
  const unique = new Set(tokens);
  const scores = LATIN_STOPWORDS.map(([code, words]) => {
    let score = 0;
    for (const token of unique) {
      if (words.has(token)) score += token.length >= 3 ? 1 : 0.5;
    }
    return { code, score };
  }).sort((a, b) => b.score - a.score);
  const best = scores[0];
  const second = scores[1]?.score ?? 0;
  if (best && best.score >= 2 && best.score >= second + 1) {
    const lang: LangInfo = { code: best.code, name: LATIN_NAMES[best.code] ?? best.code, label: best.code.toUpperCase() };
    return lang;
  }
  return { ...EN, uncertain: true };
}

const LATIN_NAMES: Partial<Record<LangCode, string>> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  pt: 'Portuguese',
  de: 'German',
  it: 'Italian',
};

/**
 * 识别一段文本的语种。
 * 假名只出现在日语里，谚文只出现在韩语里，出现即定；汉字按占比判中文；
 * 拉丁字母看功能词；纯符号 / 表情返回 null。
 */
export function detectLang(text: string): LangInfo | null {
  // 链接、@ 与 # 后面大多是拉丁字母，会干扰判断
  const clean = text.replace(/https?:\/\/\S+/g, ' ').replace(/[@#＃]\w+/g, ' ');

  if (count(clean, KANA_RE) > 0) return JA;
  if (count(clean, HANGUL_RE) > 0) return KO;

  const han = count(clean, HAN_RE);
  const latinLetters = count(clean, LATIN_RE);
  // 混排时汉字至少要占三成才算中文（“The best 小笼包 in town” 仍按英语处理）
  if (han > 0 && han >= latinLetters * 0.3) return ZH;

  const cyrillic = count(clean, CYRILLIC_RE);
  const arabic = count(clean, ARABIC_RE);
  const thai = count(clean, THAI_RE);
  if (cyrillic > 0 && cyrillic >= Math.max(latinLetters, arabic, thai)) {
    return RUSSIAN_ONLY_RE.test(clean) ? RU : { code: 'other', name: 'Russian or another Cyrillic language', label: '' };
  }
  if (arabic > 0 && arabic >= Math.max(latinLetters, thai)) return AR;
  if (thai > 0 && thai >= latinLetters) return TH;

  const latin = detectLatin(clean);
  if (latin) return latin;
  const other = OTHER_SCRIPTS.find(([, re]) => re.test(clean));
  return other ? { code: 'other', name: other[0], label: '' } : null;
}

/**
 * 按原帖语种挑人设：
 * 1. 同语区的人设（其中默认人设优先，其次列表顺序）；
 * 2. 没有同语区的，用 auto 人设（跟随原帖语种）；
 * 3. 都没有，回退到默认人设。
 */
export function pickPersonaForLang(
  personas: readonly Persona[],
  defaultPersonaId: string,
  lang: LangInfo | null,
): Persona | null {
  const preferDefault = (list: readonly Persona[]): Persona | null =>
    list.find((p) => p.id === defaultPersonaId) ?? list[0] ?? null;
  const fallback = preferDefault(personas);
  if (!lang) return fallback;
  const same = personas.filter((p) => p.targetLang === lang.code);
  if (same.length > 0) return preferDefault(same);
  const auto = personas.filter((p) => p.targetLang === 'auto');
  if (auto.length > 0) return preferDefault(auto);
  return fallback;
}
