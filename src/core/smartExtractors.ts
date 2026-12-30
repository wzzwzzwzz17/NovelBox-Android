// ============================================================================
// NovelBox Core Engine — AI Smart Extractors (v1.2.0)
// 1. World Passage -> Structured Lorebook Entries Summarizer
// 2. Free-Form Character Bio -> StaticPersonaAnchor + Dynamic Custom Slots
//    + Optional Initial Dynamic State
// Includes fault-tolerant JSON parsing + offline heuristic fallback for Demo Mode.
// ============================================================================

import type {
  CharacterDynamicState,
  CustomPersonaSlot,
  LorebookEntry,
  StaticPersonaAnchor,
  VoiceAnchor,
} from './schema';
import type { CompiledMessage } from './promptCompiler';

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Strips <think> blocks, markdown fences, and trailing commas before JSON.parse */
function extractCleanJsonCandidate(rawText: string): string {
  let s = rawText.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    s = fenceMatch[1].trim();
  }
  const firstBrace = s.indexOf('{');
  const firstBracket = s.indexOf('[');
  let start = -1;
  let end = -1;
  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)) {
    start = firstBrace;
    end = s.lastIndexOf('}');
  } else if (firstBracket >= 0) {
    start = firstBracket;
    end = s.lastIndexOf(']');
  }
  if (start >= 0 && end > start) {
    s = s.slice(start, end + 1);
  }
  // Remove trailing commas before } or ]
  s = s.replace(/,\s*([}\]])/g, '$1');
  return s;
}

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val
      .map((x) => (typeof x === 'string' ? x.trim() : String(x ?? '').trim()))
      .filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(/[,，、;；\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

// ============================================================================
// 1. AI World Passage -> Lorebook Summarizer
// ============================================================================

export interface LoreExtractionResult {
  ok: boolean;
  entries: LorebookEntry[];
  warnings: string[];
}

export function buildLoreExtractPrompt(
  worldPassage: string,
  bookContextHint?: string,
): CompiledMessage[] {
  const systemPrompt = [
    '你是专业长篇小说世界观整理架构师。请把作者提供的一段自由世界观行文，总结、概括并拆解为高密度、可直接被大模型检索调用的结构化「世界书（Lorebook）」词条。',
    '输出要求：',
    '1. 严格仅输出一个合法 JSON 对象，禁止输出额外寒暄或解释：',
    '{',
    '  "entries": [',
    '    {',
    '      "title": "简明准确的词条标题（4~16字）",',
    '      "primaryKeys": ["触发关键词1", "同义词/简称2", "地点/物品/体系名3"],',
    '      "secondaryKeys": ["可选限定副键（没有则留空数组）"],',
    '      "secondaryLogic": "AND",',
    '      "priority": 80,',
    '      "alwaysActive": false,',
    '      "content": "高度浓缩、去水分但保留硬核事实/规则/代价/物价/习俗的设定正文（80~280字）"',
    '    }',
    '  ]',
    '}',
    '2. 若行文包含多个独立维度（如地理势力、力量体系、货币物价、禁忌铁律），请合理拆分为 2~6 条独立词条；若只讲单一设定则输出 1 条精炼词条。',
    '3. primaryKeys 必须是正文中大概率会自然出现的实体名或概念词（每条 3~7 个），避免过于泛化的单字。',
  ].join('\n');

  const userParts: string[] = [];
  if (bookContextHint?.trim()) {
    userParts.push(`【当前作品背景参考】\n${bookContextHint.trim().slice(0, 400)}`);
  }
  userParts.push(`【待提炼的世界观行文】\n${worldPassage.trim()}`);

  return [
    { role: 'system', content: systemPrompt, layer: 'layer1' },
    { role: 'user', content: userParts.join('\n\n'), layer: 'layer4' },
  ];
}

export function parseLoreExtractResponse(rawText: string): LoreExtractionResult {
  const warnings: string[] = [];
  const candidate = extractCleanJsonCandidate(rawText);

  try {
    const parsed = JSON.parse(candidate) as unknown;
    const rawList: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).entries)
        ? ((parsed as Record<string, unknown>).entries as unknown[])
        : parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).title === 'string'
          ? [parsed]
          : [];

    const entries: LorebookEntry[] = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = String(rec.title ?? '').trim();
      const content = String(rec.content ?? rec.summary ?? rec.description ?? '').trim();
      if (!title && !content) continue;
      const primaryKeys = toStringArray(rec.primaryKeys ?? rec.keys ?? rec.keywords);
      const secondaryKeys = toStringArray(rec.secondaryKeys);
      const prioRaw = Number(rec.priority);
      const priority = Number.isFinite(prioRaw) ? Math.min(100, Math.max(10, Math.round(prioRaw))) : 80;

      entries.push({
        id: uid('lore_ai'),
        title: title || content.slice(0, 14),
        primaryKeys: primaryKeys.length > 0 ? primaryKeys : [title || '世界设定'],
        ...(secondaryKeys.length > 0 ? { secondaryKeys, secondaryLogic: rec.secondaryLogic === 'NOT' ? 'NOT' : 'AND' } : {}),
        content: content || title,
        priority,
        alwaysActive: Boolean(rec.alwaysActive),
        enabled: true,
      });
    }

    if (entries.length === 0) {
      warnings.push('模型返回 JSON 中未包含有效的 entries 词条数组');
      return { ok: false, entries: [], warnings };
    }
    return { ok: true, entries, warnings };
  } catch (err) {
    warnings.push(`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, entries: [], warnings };
  }
}

/** Local high-signal fallback summarizer used when Demo Mock Mode is ON */
export function buildDemoLoreExtract(worldPassage: string): LoreExtractionResult {
  const clean = worldPassage.trim();
  if (!clean) {
    return { ok: false, entries: [], warnings: ['请先输入一段世界观行文'] };
  }
  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 12);

  const chunks = paragraphs.length > 1 ? paragraphs.slice(0, 4) : [clean];
  const entries: LorebookEntry[] = chunks.map((chunk, idx) => {
    const firstSentence = chunk.split(/[。！？\n]/)[0]?.trim() || chunk.slice(0, 16);
    const titleMatch = chunk.match(/^[【\[「『]?([^：:，,。！？\n】\]」』]{2,16})[】\]」』]?[：:]/);
    const title = titleMatch
      ? titleMatch[1].trim()
      : firstSentence.length <= 16
        ? firstSentence
        : `${firstSentence.slice(0, 12)}·设定${idx + 1}`;

    // Extract candidate nouns / quoted terms as keywords
    const quoted = Array.from(chunk.matchAll(/[「『“"《【]([^」』”"》】]{2,10})[」』”"》】]/g)).map(
      (m) => m[1],
    );
    const tokens = Array.from(
      new Set([title.replace(/·设定\d+$/, ''), ...quoted]),
    ).slice(0, 6);

    return {
      id: uid('lore_ai'),
      title,
      primaryKeys: tokens.length > 0 ? tokens : [title],
      content: chunk.length > 280 ? `${chunk.slice(0, 276)}…` : chunk,
      priority: Math.max(60, 88 - idx * 6),
      alwaysActive: false,
      enabled: true,
    };
  });

  return { ok: true, entries, warnings: [] };
}

// ============================================================================
// 2. AI Free-Form Character Bio -> Full Character Card + Dynamic Custom Slots
// ============================================================================

export interface CharacterExtractionResult {
  ok: boolean;
  character: StaticPersonaAnchor;
  initialDynamicState?: Partial<CharacterDynamicState>;
  warnings: string[];
}

export function buildCharacterExtractPrompt(
  rawBioText: string,
  bookGenreHint?: string,
  existingCharNames?: string[],
): CompiledMessage[] {
  const systemPrompt = [
    '你是资深长篇小说角色架构师。请阅读作者提供的一整段自由角色设定（可能是杂乱笔记、长段人设或小说摘录），自动识别并结构化填充为完整角色档案 JSON；同时**根据题材与该角色的独特性，按需动态新增合适的专属扩展槽位（customSlots）**，绝不漏掉重要细节！',
    '严格仅输出一个合法 JSON 对象（严禁任何多余解释）：',
    '{',
    '  "name": "角色姓名",',
    '  "aliases": ["小名", "称号", "职位简称"],',
    '  "excludeAliasPatterns": ["可能误触发的常见词（如单字别名对应词）"],',
    '  "roleTier": "protagonist | deuteragonist | supporting | minor",',
    '  "pinInLayer1": true,',
    '  "coreDrive": "核心驱动力与终极渴望（精炼 20~80 字）",',
    '  "decisionHeuristic": "遇险或博弈时的惯用决策逻辑（20~80 字）",',
    '  "negativeConstraints": {',
    '    "behavioralTaboos": ["绝对不会做的事1", "绝对不会做的事2"],',
    '    "speechTaboos": ["绝不会说的腔调或雷词"],',
    '    "highArousalGuardrail": "极端愤怒/危机/亲密高唤醒场景下的防崩坏行为底线"',
    '  },',
    '  "voiceFingerprint": {',
    '    "sentenceRhythm": "句式长短与停顿习惯",',
    '    "lexicalStyle": "用词时代感、职业腔或修辞风格"',
    '  },',
    '  "voiceAnchors": [',
    '    { "situation": "典型场景", "line": "极具角色辨识度的代表台词", "subtext": "潜台词解读" }',
    '  ],',
    '  "customSlots": [',
    '    { "key": "按需动态生成的槽位名（如：外貌气质 / 境界与灵根 / 魔法学派 / 义体改装 / 家族背景 / 情感软肋 / 秘密底牌 / 特殊癖好 等）", "value": "对应具体内容" }',
    '  ],',
    '  "initialDynamicState": {',
    '    "locationDesc": "当前所在地点（如有提及）",',
    '    "attire": "外貌衣着特征（如有提及）",',
    '    "keyInventory": ["随身武器/关键道具"],',
    '    "surfaceMask": "外在伪装形象",',
    '    "innerTruth": "真实内心状态",',
    '    "injuries": [{ "part": "伤处（如有）", "severity": "minor|moderate|severe", "functionalLimit": "动作限制" }]',
    '  }',
    '}',
    '重要原则：',
    '1. 凡是原作文本中出现、但不属于标准字段的独特信息（年龄、身高外貌、血脉/境界/异能/义体、势力派系、秘密/弱点、亲密偏好、过往创伤、人际关系等），必须主动拆解到 `customSlots` 中（推荐按需生成 3~8 个高价值专属槽位），切勿丢弃信息！',
    '2. 若原文未明说负向禁忌或台词，请基于角色性格合理补全 1~2 条高质量防 OOC 约束。',
  ].join('\n');

  const userParts: string[] = [];
  if (bookGenreHint?.trim()) {
    userParts.push(`【作品题材】${bookGenreHint.trim()}`);
  }
  if (existingCharNames && existingCharNames.length > 0) {
    userParts.push(`【本书已有角色】${existingCharNames.join('、')}`);
  }
  userParts.push(`【作者输入的大段角色设定】\n${rawBioText.trim()}`);

  return [
    { role: 'system', content: systemPrompt, layer: 'layer1' },
    { role: 'user', content: userParts.join('\n\n'), layer: 'layer4' },
  ];
}

export function parseCharacterExtractResponse(
  rawText: string,
  existingId?: string,
): CharacterExtractionResult {
  const warnings: string[] = [];
  const candidate = extractCleanJsonCandidate(rawText);

  const emptyFallback: StaticPersonaAnchor = {
    id: existingId || uid('char'),
    personaVersion: 1,
    name: '',
    aliases: [],
    excludeAliasPatterns: [],
    roleTier: 'supporting',
    pinInLayer1: false,
    coreDrive: '',
    decisionHeuristic: '',
    negativeConstraints: {
      behavioralTaboos: [],
      speechTaboos: [],
      highArousalGuardrail: '',
    },
    voiceFingerprint: {
      sentenceRhythm: '',
      lexicalStyle: '',
      addressMatrix: {},
    },
    voiceAnchors: [],
    customSlots: [],
  };

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      warnings.push('返回内容不是有效 JSON 对象');
      return { ok: false, character: emptyFallback, warnings };
    }

    const neg = (parsed.negativeConstraints ?? {}) as Record<string, unknown>;
    const voice = (parsed.voiceFingerprint ?? {}) as Record<string, unknown>;
    const roleRaw = String(parsed.roleTier ?? 'supporting').toLowerCase();
    const roleTier: StaticPersonaAnchor['roleTier'] =
      roleRaw === 'protagonist' ||
      roleRaw === 'deuteragonist' ||
      roleRaw === 'supporting' ||
      roleRaw === 'minor'
        ? roleRaw
        : 'supporting';

    const voiceAnchors: VoiceAnchor[] = [];
    if (Array.isArray(parsed.voiceAnchors)) {
      for (const a of parsed.voiceAnchors) {
        if (a && typeof a === 'object') {
          const rec = a as Record<string, unknown>;
          const line = String(rec.line ?? '').trim();
          if (line) {
            voiceAnchors.push({
              situation: String(rec.situation ?? '代表发言').trim(),
              line,
              subtext: String(rec.subtext ?? '').trim(),
            });
          }
        }
      }
    }

    const customSlots: CustomPersonaSlot[] = [];
    if (Array.isArray(parsed.customSlots)) {
      for (const slot of parsed.customSlots) {
        if (slot && typeof slot === 'object') {
          const rec = slot as Record<string, unknown>;
          const key = String(rec.key ?? rec.name ?? rec.label ?? '').trim();
          const value = String(rec.value ?? rec.content ?? '').trim();
          if (key && value) {
            customSlots.push({ id: uid('slot'), key, value });
          }
        }
      }
    } else if (parsed.customSlots && typeof parsed.customSlots === 'object') {
      for (const [k, v] of Object.entries(parsed.customSlots as Record<string, unknown>)) {
        const valStr = typeof v === 'string' ? v.trim() : JSON.stringify(v ?? '');
        if (k.trim() && valStr) {
          customSlots.push({ id: uid('slot'), key: k.trim(), value: valStr });
        }
      }
    }

    const character: StaticPersonaAnchor = {
      id: existingId || uid('char'),
      personaVersion: 1,
      name: String(parsed.name ?? '').trim(),
      aliases: toStringArray(parsed.aliases),
      excludeAliasPatterns: toStringArray(parsed.excludeAliasPatterns),
      roleTier,
      pinInLayer1: Boolean(parsed.pinInLayer1 ?? roleTier === 'protagonist'),
      coreDrive: String(parsed.coreDrive ?? '').trim(),
      decisionHeuristic: String(parsed.decisionHeuristic ?? '').trim(),
      negativeConstraints: {
        behavioralTaboos: toStringArray(neg.behavioralTaboos),
        speechTaboos: toStringArray(neg.speechTaboos),
        highArousalGuardrail: String(neg.highArousalGuardrail ?? '').trim(),
      },
      voiceFingerprint: {
        sentenceRhythm: String(voice.sentenceRhythm ?? '').trim(),
        lexicalStyle: String(voice.lexicalStyle ?? '').trim(),
        addressMatrix: {},
      },
      voiceAnchors,
      customSlots,
    };

    let initialDynamicState: Partial<CharacterDynamicState> | undefined;
    if (parsed.initialDynamicState && typeof parsed.initialDynamicState === 'object') {
      const dyn = parsed.initialDynamicState as Record<string, unknown>;
      const injuriesRaw = Array.isArray(dyn.injuries) ? dyn.injuries : [];
      const injuries = injuriesRaw
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => {
          const sev = String(x.severity ?? 'minor');
          return {
            part: String(x.part ?? '').trim(),
            severity: (sev === 'moderate' || sev === 'severe' ? sev : 'minor') as
              | 'minor'
              | 'moderate'
              | 'severe',
            functionalLimit: String(x.functionalLimit ?? '').trim(),
          };
        })
        .filter((x) => x.part);

      initialDynamicState = {
        locationDesc: String(dyn.locationDesc ?? '').trim(),
        attire: String(dyn.attire ?? '').trim(),
        keyInventory: toStringArray(dyn.keyInventory),
        surfaceMask: String(dyn.surfaceMask ?? '').trim(),
        innerTruth: String(dyn.innerTruth ?? '').trim(),
        injuries,
      };
    }

    if (!character.name) {
      warnings.push('AI 未能提取出角色姓名，请手动补充');
    }

    return { ok: true, character, initialDynamicState, warnings };
  } catch (err) {
    warnings.push(`角色 JSON 解析失败：${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, character: emptyFallback, warnings };
  }
}

/** Local heuristic character parser for offline Demo Mode (extracts fields + dynamic customSlots!) */
export function buildDemoCharacterExtract(
  rawBioText: string,
  existingId?: string,
): CharacterExtractionResult {
  const text = rawBioText.trim();
  const findField = (labels: string[]): string => {
    for (const lb of labels) {
      const re = new RegExp(`(?:^|[\\n，,；;。])\\s*${lb}\\s*[：:是为]\\s*([^\\n。；;]{1,80})`, 'i');
      const m = text.match(re);
      if (m && m[1]) return m[1].trim();
    }
    return '';
  };

  const name =
    findField(['姓名', '名字', '角色名', '人物', '主角']) ||
    text.match(/^([\u4e00-\u9fa5]{2,4})[，,（(：:\s]/)?.[1] ||
    '未命名角色';

  const aliases = toStringArray(findField(['别名', '外号', '绰号', '称号', '字号', '小名']));
  const age = findField(['年龄', '岁数']);
  const appearance = findField(['外貌', '长相', '容貌', '气质', '身高', '体型', '衣着', '穿搭']);
  const identity = findField(['身份', '职业', '职位', '背景', '出身', '阵营', '宗门', '势力']);
  const ability = findField(['能力', '境界', '灵根', '魔法', '异能', '武功', '义体', '武器', '法宝']);
  const personality = findField(['性格', '人设', '特点', '脾气']);
  const secret = findField(['秘密', '弱点', '软肋', '创伤', '底牌', '癖好']);
  const goal = findField(['目标', '动机', '追求', '执念', '渴望', '核心驱动']);

  const customSlots: CustomPersonaSlot[] = [];
  if (age) customSlots.push({ id: uid('slot'), key: '年龄', value: age });
  if (identity) customSlots.push({ id: uid('slot'), key: '身份与阵营', value: identity });
  if (appearance) customSlots.push({ id: uid('slot'), key: '外貌与气质', value: appearance });
  if (ability) customSlots.push({ id: uid('slot'), key: '能力 / 装备', value: ability });
  if (personality) customSlots.push({ id: uid('slot'), key: '核心性格标签', value: personality });
  if (secret) customSlots.push({ id: uid('slot'), key: '秘密与软肋', value: secret });
  if (customSlots.length === 0) {
    customSlots.push({
      id: uid('slot'),
      key: '原始人设摘录',
      value: text.slice(0, 140),
    });
  }

  const quotedLines = Array.from(text.matchAll(/[“「『"]([^”」』"\n]{4,60})[”」』"]/g)).slice(0, 2);
  const voiceAnchors: VoiceAnchor[] = quotedLines.map((m, idx) => ({
    situation: idx === 0 ? '代表语录' : '关键台词',
    line: `“${m[1]}”`,
    subtext: '提取自原始角色设定文本',
  }));

  const isLead = /主角|女主|男主|第一主角/.test(text);

  return {
    ok: true,
    character: {
      id: existingId || uid('char'),
      personaVersion: 1,
      name,
      aliases,
      excludeAliasPatterns: [],
      roleTier: isLead ? 'protagonist' : 'supporting',
      pinInLayer1: isLead,
      coreDrive: goal || personality || text.slice(0, 72),
      decisionHeuristic: personality
        ? `行事紧扣「${personality.slice(0, 32)}」的性格底色，兼顾自身利益与底线。`
        : '审慎观察局势后再做行动，避免盲目妥协。',
      negativeConstraints: {
        behavioralTaboos: ['绝不违背核心动机与基本人设底线'],
        speechTaboos: ['避免千篇一律的机械客服腔与空洞说教'],
        highArousalGuardrail: '情绪剧烈波动或极端情境下仍保留角色独有惯性与克制层次。',
      },
      voiceFingerprint: {
        sentenceRhythm: '自然流畅，符合角色年龄与身份节奏',
        lexicalStyle: identity ? `贴合「${identity.slice(0, 20)}」的语域与措辞习惯` : '贴合作品时代与题材语境',
        addressMatrix: {},
      },
      voiceAnchors,
      customSlots,
    },
    initialDynamicState: {
      attire: appearance || '',
      surfaceMask: personality.slice(0, 30) || '',
      innerTruth: secret.slice(0, 40) || goal.slice(0, 40) || '',
    },
    warnings: [],
  };
}
