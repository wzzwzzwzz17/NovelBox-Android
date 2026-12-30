// ============================================================================
// NovelBox Core Engine — AI Smart Extractors & Universal Text Parsers (v1.2.1)
// 1. Resilient SSE / Multi-Block / Truncated JSON Extractor & Repair Engine
// 2. World Passage -> Structured Lorebook Entries Summarizer
// 3. ANY-Text Character Bio (Markdown, KV, JSON, or Unformatted Prose) ->
//    StaticPersonaAnchor + Dynamic Custom Slots + Initial Dynamic State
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

function uniqueStrings(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

// ============================================================================
// 0. Industrial-Grade LLM Output Unwrapper & Fault-Tolerant JSON Repair Engine
// ============================================================================

function isApiTransportObject(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const rec = obj as Record<string, unknown>;
  if (typeof rec.object === 'string' && rec.object.includes('chat.completion')) return true;
  if (Array.isArray(rec.choices) && !('name' in rec) && !('entries' in rec)) return true;
  if (Array.isArray(rec.candidates) && !('name' in rec) && !('entries' in rec)) return true;
  if (
    typeof rec.type === 'string' &&
    ['content_block_delta', 'message_start', 'message_delta', 'message_stop'].includes(rec.type)
  ) {
    return true;
  }
  return false;
}

function extractTextFromTransportJson(obj: unknown): { text: string; reasoning: string } {
  let text = '';
  let reasoning = '';
  if (!obj || typeof obj !== 'object') return { text, reasoning };
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const sub = extractTextFromTransportJson(item);
      text += sub.text;
      reasoning += sub.reasoning;
    }
    return { text, reasoning };
  }
  const rec = obj as Record<string, unknown>;

  // OpenAI / DeepSeek / OpenRouter choices
  if (Array.isArray(rec.choices)) {
    for (const ch of rec.choices) {
      if (!ch || typeof ch !== 'object') continue;
      const c = ch as Record<string, unknown>;
      const delta = c.delta as Record<string, unknown> | undefined;
      const message = c.message as Record<string, unknown> | undefined;
      const src = delta ?? message;
      if (src) {
        if (typeof src.content === 'string') text += src.content;
        else if (Array.isArray(src.content)) {
          for (const p of src.content) {
            if (p && typeof p === 'object' && typeof (p as Record<string, unknown>).text === 'string') {
              text += (p as Record<string, unknown>).text as string;
            }
          }
        }
        if (typeof src.reasoning_content === 'string') reasoning += src.reasoning_content;
        else if (typeof src.reasoning === 'string') reasoning += src.reasoning;
      } else if (typeof c.text === 'string') {
        text += c.text;
      }
    }
  }

  // Gemini candidates
  if (Array.isArray(rec.candidates)) {
    for (const cand of rec.candidates) {
      if (!cand || typeof cand !== 'object') continue;
      const content = (cand as Record<string, unknown>).content as Record<string, unknown> | undefined;
      const parts = content?.parts as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(parts)) {
        for (const p of parts) {
          if (typeof p.text === 'string') {
            if (p.thought === true) reasoning += p.text;
            else text += p.text;
          }
        }
      }
    }
  }

  // Anthropic delta or full message
  if (rec.type === 'content_block_delta' && rec.delta && typeof rec.delta === 'object') {
    const d = rec.delta as Record<string, unknown>;
    if (d.type === 'text_delta' && typeof d.text === 'string') text += d.text;
    if (d.type === 'thinking_delta' && typeof d.thinking === 'string') reasoning += d.thinking;
  } else if (Array.isArray(rec.content) && !('name' in rec)) {
    for (const blk of rec.content) {
      if (blk && typeof blk === 'object') {
        const b = blk as Record<string, unknown>;
        if (b.type === 'text' && typeof b.text === 'string') text += b.text;
        else if (b.type === 'thinking' && typeof b.thinking === 'string') reasoning += b.thinking;
      }
    }
  }

  // Ollama / KoboldCpp
  if (rec.message && typeof rec.message === 'object' && !Array.isArray(rec.choices)) {
    const m = rec.message as Record<string, unknown>;
    if (typeof m.content === 'string') text += m.content;
    if (typeof m.thinking === 'string') reasoning += m.thinking;
  }
  if (typeof rec.token === 'string' && !('name' in rec)) {
    text += rec.token;
  }
  if (rec.type === 'response.output_text.delta' && typeof rec.delta === 'string') {
    text += rec.delta;
  }

  return { text, reasoning };
}

/**
 * Unwraps raw SSE streams (`data: {...}\n\ndata: {...}`) or API response envelopes
 * (OpenAI/Gemini/Anthropic/Ollama) back into actual assistant output text so raw
 * transport chunks can NEVER trigger `Unexpected non-whitespace character after JSON`.
 */
export function unwrapRawLlmTransport(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  // Case 1: Raw SSE lines (`data: {...}`)
  if (/(?:^|\n)\s*data:\s*[\[{]/.test(trimmed)) {
    let textAcc = '';
    let reasonAcc = '';
    let sawTransport = false;
    for (const line of trimmed.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const obj = JSON.parse(payload) as unknown;
        if (isApiTransportObject(obj)) {
          sawTransport = true;
          const got = extractTextFromTransportJson(obj);
          textAcc += got.text;
          reasonAcc += got.reasoning;
        }
      } catch {
        // Ignore partial SSE line
      }
    }
    if (sawTransport) {
      return textAcc.trim() ? textAcc : reasonAcc;
    }
  }

  // Case 2: Whole-body JSON or JSON array transport envelope (Gemini / OpenAI / Anthropic)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (
        isApiTransportObject(parsed) ||
        (Array.isArray(parsed) && parsed.length > 0 && isApiTransportObject(parsed[0]))
      ) {
        const got = extractTextFromTransportJson(parsed);
        return got.text.trim() ? got.text : got.reasoning;
      }
    } catch {
      // Not a single JSON envelope; fall through to NDJSON check
    }
  }

  // Case 3: NDJSON lines of API chunks (Ollama / OpenAI without `data:` prefix)
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2 && lines[0].startsWith('{') && lines[0].endsWith('}')) {
    let textAcc = '';
    let reasonAcc = '';
    let transportLines = 0;
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      try {
        const obj = JSON.parse(line) as unknown;
        if (isApiTransportObject(obj)) {
          transportLines += 1;
          const got = extractTextFromTransportJson(obj);
          textAcc += got.text;
          reasonAcc += got.reasoning;
        }
      } catch {
        // ignore
      }
    }
    if (transportLines > 0) {
      return textAcc.trim() ? textAcc : reasonAcc;
    }
  }

  return trimmed;
}

/**
 * Repairs common LLM JSON formatting glitches:
 * - JS comments outside strings
 * - Unescaped literal newlines/tabs inside JSON strings
 * - Trailing commas before `}` or `]`
 * - Unescaped inner ASCII quotes inside Chinese text values (when safe)
 */
function repairJsonSyntax(input: string, fixInnerQuotes = false): string {
  let out = '';
  let inString = false;
  let escaped = false;
  const len = input.length;

  for (let i = 0; i < len; i++) {
    const ch = input[i];
    const next = i + 1 < len ? input[i + 1] : '';

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      if (ch === '"') {
        if (fixInnerQuotes) {
          // Check if this quote legitimately closes a JSON key or value
          let j = i + 1;
          while (j < len && /\s/.test(input[j])) j++;
          const after = j < len ? input[j] : '';
          if (after && !',:}]'.includes(after)) {
            out += '\\"';
            continue;
          }
        }
        inString = false;
        out += ch;
        continue;
      }
      out += ch;
    } else {
      // Strip // single-line comments
      if (ch === '/' && next === '/') {
        while (i < len && input[i] !== '\n') i++;
        continue;
      }
      // Strip /* ... */ block comments
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i++;
        i += 1;
        continue;
      }
      if (ch === '"') {
        inString = true;
        out += ch;
        continue;
      }
      out += ch;
    }
  }

  // Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, '$1').trim();
}

/**
 * Auto-closes truncated JSON (e.g., when an LLM hit max_tokens mid-response)
 * so all already-generated fields and customSlots are recovered cleanly.
 */
function repairTruncatedJson(input: string): string {
  const repaired = repairJsonSyntax(input, false);
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < repaired.length; i++) {
    const ch = repaired[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
      stack.pop();
    }
  }

  let out = repaired;
  if (inString) {
    // Drop dangling trailing backslash if cut mid-escape
    if (escaped) out = out.slice(0, -1);
    out += '"';
  }

  // Remove dangling incomplete property or trailing comma/colon (e.g. `, "key":` or `, "key"`)
  out = out.replace(/,\s*"[^"]*"\s*:\s*$/, '');
  out = out.replace(/,\s*"[^"]*"\s*$/, '');
  out = out.replace(/:\s*$/, ': ""');
  out = out.replace(/,\s*$/, '');

  while (stack.length > 0) {
    out += stack.pop();
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function tryParseJsonRelaxed(candidate: string): unknown | null {
  const attempts = [
    () => candidate.trim(),
    () => repairJsonSyntax(candidate, false),
    () => repairJsonSyntax(candidate, true),
    () => repairTruncatedJson(candidate),
  ];

  for (const build of attempts) {
    try {
      const s = build();
      if (!s) continue;
      return JSON.parse(s) as unknown;
    } catch {
      // try next strategy
    }
  }
  return null;
}

/**
 * Scans a string with a string-aware balanced-brace/bracket parser and extracts
 * EVERY top-level JSON object/array independently (preventing two separate JSON
 * blocks from ever colliding with `Unexpected non-whitespace character after JSON`).
 */
function scanTopLevelJsonSlices(text: string): string[] {
  const slices: string[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') {
      i++;
      continue;
    }

    const start = i;
    const stack: string[] = [ch === '{' ? '}' : ']'];
    let inString = false;
    let escaped = false;
    i++;

    while (i < len && stack.length > 0) {
      const c = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          inString = false;
        }
      } else {
        if (c === '"') {
          inString = true;
        } else if (c === '{') {
          stack.push('}');
        } else if (c === '[') {
          stack.push(']');
        } else if (c === '}' || c === ']') {
          if (stack[stack.length - 1] === c) {
            stack.pop();
          }
        }
      }
      i++;
    }

    // Even if truncated (stack.length > 0), record the slice so repairTruncatedJson can salvage it
    slices.push(text.slice(start, i));
  }

  return slices;
}

/** Extracts all parseable JSON values from noisy LLM output (fences, thinking, multiple blocks, truncated). */
export function extractAllParsedJsonValues(rawText: string): unknown[] {
  const unwrapped = unwrapRawLlmTransport(rawText);
  if (!unwrapped) return [];

  // Strip closed <think>...</think> blocks
  let cleaned = unwrapped.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '').trim();
  // Also handle unclosed <think> if JSON follows inside/after it
  if (/^<think\b[^>]*>/i.test(cleaned)) {
    const braceIdx = cleaned.indexOf('{');
    if (braceIdx > 0) cleaned = cleaned.slice(braceIdx);
  }

  const candidateStrings: string[] = [];

  // 1. Collect all fenced markdown blocks first
  const fenceRe = /```(?:json|json5|jsonc)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(cleaned)) !== null) {
    const inner = match[1]?.trim();
    if (inner) {
      candidateStrings.push(inner);
      for (const s of scanTopLevelJsonSlices(inner)) {
        candidateStrings.push(s);
      }
    }
  }

  // Handle unclosed ```json fence (truncated response)
  const unclosedFence = cleaned.match(/```(?:json|json5|jsonc)?\s*([\s\S]+)$/i);
  if (unclosedFence && unclosedFence[1]) {
    candidateStrings.push(unclosedFence[1].trim());
  }

  // 2. Scan top-level balanced JSON slices across the cleaned text
  for (const s of scanTopLevelJsonSlices(cleaned)) {
    candidateStrings.push(s);
  }

  // 3. Fallback: whole cleaned text
  candidateStrings.push(cleaned);

  const results: unknown[] = [];
  const seenKeys = new Set<string>();

  for (const cand of candidateStrings) {
    const parsed = tryParseJsonRelaxed(cand);
    if (parsed === null || parsed === undefined) continue;
    if (isApiTransportObject(parsed)) continue;
    const dedupKey = JSON.stringify(parsed);
    if (!seenKeys.has(dedupKey)) {
      seenKeys.add(dedupKey);
      results.push(parsed);
    }
  }

  return results;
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
    '你是专业长篇小说世界观整理架构师。无论作者输入的是有格式笔记、清单还是毫无格式的大白话散文，请将其总结、概括并拆解为高密度、可直接被大模型检索调用的结构化「世界书（Lorebook）」词条。',
    '输出要求：',
    '1. 严格仅输出**一个**合法 JSON 对象（严禁输出两个 JSON 块、严禁寒暄或解释；字符串内部的引号请用「」或中文引号“”避免破坏 JSON 转义）：',
    '{',
    '  "entries": [',
    '    {',
    '      "title": "简明准确的词条标题（4~16字）",',
    '      "primaryKeys": ["触发关键词1", "同义词/简称2", "地点/物品/体系名3"],',
    '      "secondaryKeys": [],',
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
  userParts.push(`【待提炼的世界观文本】\n${worldPassage.trim()}`);

  return [
    { role: 'system', content: systemPrompt, layer: 'layer1' },
    { role: 'user', content: userParts.join('\n\n'), layer: 'layer4' },
  ];
}

export function parseLoreExtractResponse(rawText: string): LoreExtractionResult {
  const warnings: string[] = [];
  const parsedValues = extractAllParsedJsonValues(rawText);

  const rawItems: Record<string, unknown>[] = [];
  for (const val of parsedValues) {
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          rawItems.push(item as Record<string, unknown>);
        }
      }
    } else if (val && typeof val === 'object') {
      const rec = val as Record<string, unknown>;
      const list = rec.entries ?? rec.lorebook ?? rec.items ?? rec.worldInfo;
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            rawItems.push(item as Record<string, unknown>);
          }
        }
      } else if (typeof rec.title === 'string' || typeof rec.content === 'string') {
        rawItems.push(rec);
      }
    }
  }

  const entries: LorebookEntry[] = [];
  const seenTitles = new Set<string>();

  for (const rec of rawItems) {
    const title = String(rec.title ?? rec.name ?? '').trim();
    const content = String(rec.content ?? rec.summary ?? rec.description ?? '').trim();
    if (!title && !content) continue;
    const finalTitle = title || content.slice(0, 14);
    const dedup = finalTitle.toLowerCase();
    if (seenTitles.has(dedup)) continue;
    seenTitles.add(dedup);

    const primaryKeys = toStringArray(rec.primaryKeys ?? rec.keys ?? rec.keywords);
    const secondaryKeys = toStringArray(rec.secondaryKeys);
    const prioRaw = Number(rec.priority);
    const priority = Number.isFinite(prioRaw) ? Math.min(100, Math.max(10, Math.round(prioRaw))) : 80;

    entries.push({
      id: uid('lore_ai'),
      title: finalTitle,
      primaryKeys: primaryKeys.length > 0 ? primaryKeys : [finalTitle],
      ...(secondaryKeys.length > 0
        ? { secondaryKeys, secondaryLogic: rec.secondaryLogic === 'NOT' ? 'NOT' : 'AND' }
        : {}),
      content: content || finalTitle,
      priority,
      alwaysActive: Boolean(rec.alwaysActive),
      enabled: true,
    });
  }

  if (entries.length === 0) {
    warnings.push('模型返回内容未包含可解析的世界书 JSON 词条');
    return { ok: false, entries: [], warnings };
  }
  return { ok: true, entries, warnings };
}

/** Local high-signal fallback summarizer (handles formatted AND completely unformatted text) */
export function buildDemoLoreExtract(worldPassage: string): LoreExtractionResult {
  const clean = worldPassage.trim();
  if (!clean) {
    return { ok: false, entries: [], warnings: ['请先输入一段世界观行文'] };
  }

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 8);

  const chunks = paragraphs.length > 1 ? paragraphs.slice(0, 6) : [clean];
  const entries: LorebookEntry[] = chunks.map((chunk, idx) => {
    const cleanChunk = chunk.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim();
    const firstSentence = cleanChunk.split(/[。！？\n]/)[0]?.trim() || cleanChunk.slice(0, 16);
    const titleMatch = cleanChunk.match(
      /^[【\[「『]?([^：:，,。！？\n】\]」』]{2,18})[】\]」』]?[：:]/,
    );
    const title = titleMatch
      ? titleMatch[1].trim()
      : firstSentence.length <= 16
        ? firstSentence
        : `${firstSentence.slice(0, 12)}·设定${idx + 1}`;

    const quoted = Array.from(
      cleanChunk.matchAll(/[「『“"《【]([^」』”"》】]{2,10})[」』”"》】]/g),
    ).map((m) => m[1]);
    const tokens = uniqueStrings([title.replace(/·设定\d+$/, ''), ...quoted]).slice(0, 6);

    return {
      id: uid('lore_ai'),
      title,
      primaryKeys: tokens.length > 0 ? tokens : [title],
      content: cleanChunk.length > 320 ? `${cleanChunk.slice(0, 316)}…` : cleanChunk,
      priority: Math.max(60, 88 - idx * 5),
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
  usedLocalFallback?: boolean;
}

export function buildCharacterExtractPrompt(
  rawBioText: string,
  bookGenreHint?: string,
  existingCharNames?: string[],
): CompiledMessage[] {
  const systemPrompt = [
    '你是资深长篇小说角色架构师。无论作者输入的是 Markdown 设定卡、杂乱笔记、对话草稿还是毫无格式的纯散文段落，都必须完整识别并结构化填充为角色档案 JSON；同时**根据文本内容与题材，按需动态新增合适的专属扩展槽位（customSlots）**，绝不漏掉任何细节！',
    '格式铁律：',
    '1. 严格仅输出**单独一个**合法 JSON 对象（禁止输出两个 JSON 块、禁止任何前后说明文字）。',
    '2. JSON 字符串值内部如需引号，请一律使用中文引号「」或“”，切勿使用未转义的英文双引号 "，也不要在字符串值内部直接换行。',
    '3. 请严格按以下结构输出（initialDynamicState 必须包含在同一个根 JSON 对象内部）：',
    '{',
    '  "name": "角色姓名",',
    '  "aliases": ["别名/小名/外号/代号"],',
    '  "excludeAliasPatterns": ["可能误触发的常见词（可选）"],',
    '  "roleTier": "protagonist | deuteragonist | supporting | minor",',
    '  "pinInLayer1": true,',
    '  "coreDrive": "核心驱动力与终极渴望（20~80字）",',
    '  "decisionHeuristic": "遇事、受委屈或博弈时的惯用决策与反应模式（20~80字）",',
    '  "negativeConstraints": {',
    '    "behavioralTaboos": ["绝对不会做的事或厌恶雷区1", "雷区2"],',
    '    "speechTaboos": ["绝不会说的腔调或雷词"],',
    '    "highArousalGuardrail": "情绪激动/紧张/冲突/亲密高唤醒场景下的防OOC行为特征"',
    '  },',
    '  "voiceFingerprint": {',
    '    "sentenceRhythm": "说话音量、语速、句式节奏与紧张时的语言特征",',
    '    "lexicalStyle": "用词习惯、口头禅与时代/身份语域"',
    '  },',
    '  "voiceAnchors": [',
    '    { "situation": "典型场景", "line": "极具角色辨识度的代表台词", "subtext": "潜台词解读" }',
    '  ],',
    '  "customSlots": [',
    '    { "key": "按需动态生成的槽位名（如：性别与年龄 / 外貌特征 / 体征与身材 / 气质印象 / 穿衣风格 / 饮食偏好 / 特长与短板 / 喜好与厌恶 / 背景故事 / 特殊癖好 / 人物关系印象 / 境界能力等）", "value": "对应具体高密度内容" }',
    '  ],',
    '  "initialDynamicState": {',
    '    "locationDesc": "当前所在地点（如有提及）",',
    '    "attire": "外貌衣着与随身标识（如有提及）",',
    '    "keyInventory": ["随身物件/挂件/配饰/武器"],',
    '    "surfaceMask": "外在表面形象",',
    '    "innerTruth": "真实内心状态或隐秘想法",',
    '    "injuries": [{ "part": "伤疤或旧伤（如有）", "severity": "minor|moderate|severe", "functionalLimit": "表现或影响" }]',
    '  }',
    '}',
    '重要原则：',
    '1. 凡是原作文本中出现但不属于标准字段的独特设定，全部按需拆入 `customSlots`（建议 4~12 个槽位），完整保留细节！',
    '2. 若原文无明确格式（纯散文/口语），请自行推理提炼姓名、性格、目标、禁忌与合适的扩展槽位。',
  ].join('\n');

  const userParts: string[] = [];
  if (bookGenreHint?.trim()) {
    userParts.push(`【作品题材】${bookGenreHint.trim()}`);
  }
  if (existingCharNames && existingCharNames.length > 0) {
    userParts.push(`【本书已有角色】${existingCharNames.join('、')}`);
  }
  userParts.push(`【作者输入的角色文本（可能含任意格式或无格式）】\n${rawBioText.trim()}`);

  return [
    { role: 'system', content: systemPrompt, layer: 'layer1' },
    { role: 'user', content: userParts.join('\n\n'), layer: 'layer4' },
  ];
}

function makeEmptyCharacter(existingId?: string): StaticPersonaAnchor {
  return {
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
}

function scoreCharacterObject(obj: Record<string, unknown>): number {
  let score = 0;
  if (typeof obj.name === 'string' && obj.name.trim()) score += 10;
  if (typeof obj.coreDrive === 'string' && obj.coreDrive.trim()) score += 4;
  if (typeof obj.decisionHeuristic === 'string' && obj.decisionHeuristic.trim()) score += 3;
  if (obj.customSlots) score += 5;
  if (obj.negativeConstraints) score += 4;
  if (obj.voiceFingerprint) score += 3;
  if (obj.voiceAnchors) score += 2;
  if (obj.aliases) score += 2;
  if (obj.initialDynamicState) score += 2;
  return score;
}

function unwrapCharacterEnvelope(val: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  if (!val || typeof val !== 'object') return out;
  if (Array.isArray(val)) {
    for (const item of val) {
      out.push(...unwrapCharacterEnvelope(item));
    }
    return out;
  }
  const rec = val as Record<string, unknown>;
  if (isApiTransportObject(rec)) return out;

  // Unwrap common LLM envelope keys (`{ character: {...} }`, `{ persona: {...} }`, etc.)
  for (const key of ['character', 'persona', 'profile', 'data', 'result']) {
    const inner = rec[key];
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      const innerRec = inner as Record<string, unknown>;
      if (scoreCharacterObject(innerRec) > scoreCharacterObject(rec)) {
        out.push({
          ...innerRec,
          ...(rec.initialDynamicState && !innerRec.initialDynamicState
            ? { initialDynamicState: rec.initialDynamicState }
            : {}),
          ...(rec.customSlots && !innerRec.customSlots ? { customSlots: rec.customSlots } : {}),
        });
        return out;
      }
    }
  }

  out.push(rec);
  return out;
}

export function parseCharacterExtractResponse(
  rawText: string,
  existingId?: string,
): CharacterExtractionResult {
  const warnings: string[] = [];
  const emptyFallback = makeEmptyCharacter(existingId);

  const parsedValues = extractAllParsedJsonValues(rawText);
  const candidates: Record<string, unknown>[] = [];
  for (const v of parsedValues) {
    candidates.push(...unwrapCharacterEnvelope(v));
  }

  if (candidates.length === 0) {
    warnings.push('模型返回内容中未检测到有效角色 JSON 对象');
    return { ok: false, character: emptyFallback, warnings };
  }

  // Pick highest-scoring character object, and merge complementary sibling objects
  // (e.g., if LLM emitted `{ name, ... }` and a second `{ initialDynamicState }` block!)
  candidates.sort((a, b) => scoreCharacterObject(b) - scoreCharacterObject(a));
  const primary = { ...candidates[0] };

  if (scoreCharacterObject(primary) === 0) {
    warnings.push('解析到的 JSON 对象不包含角色档案字段');
    return { ok: false, character: emptyFallback, warnings };
  }

  for (let i = 1; i < candidates.length; i++) {
    const extra = candidates[i];
    if (!primary.initialDynamicState && extra.initialDynamicState) {
      primary.initialDynamicState = extra.initialDynamicState;
    }
    if (!primary.customSlots && extra.customSlots) {
      primary.customSlots = extra.customSlots;
    }
    if (!primary.negativeConstraints && extra.negativeConstraints) {
      primary.negativeConstraints = extra.negativeConstraints;
    }
    if (!primary.voiceFingerprint && extra.voiceFingerprint) {
      primary.voiceFingerprint = extra.voiceFingerprint;
    }
    if (!primary.voiceAnchors && extra.voiceAnchors) {
      primary.voiceAnchors = extra.voiceAnchors;
    }
  }

  const parsed = primary;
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
        const line = String(rec.line ?? rec.quote ?? '').trim();
        if (line) {
          voiceAnchors.push({
            situation: String(rec.situation ?? rec.context ?? '代表发言').trim(),
            line,
            subtext: String(rec.subtext ?? '').trim(),
          });
        }
      } else if (typeof a === 'string' && a.trim()) {
        voiceAnchors.push({ situation: '代表发言', line: a.trim(), subtext: '' });
      }
    }
  }

  const customSlots: CustomPersonaSlot[] = [];
  const seenSlotKeys = new Set<string>();
  const pushSlot = (keyRaw: string, valRaw: string) => {
    const key = keyRaw.trim();
    const value = valRaw.trim();
    if (!key || !value) return;
    const norm = key.toLowerCase();
    if (seenSlotKeys.has(norm)) return;
    seenSlotKeys.add(norm);
    customSlots.push({ id: uid('slot'), key, value });
  };

  if (Array.isArray(parsed.customSlots)) {
    for (const slot of parsed.customSlots) {
      if (slot && typeof slot === 'object') {
        const rec = slot as Record<string, unknown>;
        pushSlot(
          String(rec.key ?? rec.name ?? rec.label ?? rec.title ?? ''),
          typeof rec.value === 'string'
            ? rec.value
            : typeof rec.content === 'string'
              ? rec.content
              : rec.value !== undefined
                ? JSON.stringify(rec.value)
                : '',
        );
      }
    }
  } else if (parsed.customSlots && typeof parsed.customSlots === 'object') {
    for (const [k, v] of Object.entries(parsed.customSlots as Record<string, unknown>)) {
      pushSlot(k, typeof v === 'string' ? v : JSON.stringify(v ?? ''));
    }
  }

  // Also absorb any unexpected extra top-level keys the LLM invented into customSlots!
  const STANDARD_KEYS = new Set([
    'id',
    'personaVersion',
    'name',
    'aliases',
    'excludeAliasPatterns',
    'roleTier',
    'pinInLayer1',
    'coreDrive',
    'decisionHeuristic',
    'negativeConstraints',
    'voiceFingerprint',
    'voiceAnchors',
    'customSlots',
    'initialDynamicState',
  ]);
  for (const [k, v] of Object.entries(parsed)) {
    if (STANDARD_KEYS.has(k) || v === null || v === undefined) continue;
    const valStr =
      typeof v === 'string'
        ? v.trim()
        : Array.isArray(v)
          ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('；')
          : typeof v === 'object'
            ? Object.entries(v as Record<string, unknown>)
                .map(([ik, iv]) => `${ik}: ${typeof iv === 'string' ? iv : JSON.stringify(iv)}`)
                .join('；')
            : String(v);
    if (valStr) pushSlot(k, valStr);
  }

  const character: StaticPersonaAnchor = {
    id: existingId || uid('char'),
    personaVersion: 1,
    name: String(parsed.name ?? '').trim(),
    aliases: uniqueStrings(toStringArray(parsed.aliases)),
    excludeAliasPatterns: uniqueStrings(toStringArray(parsed.excludeAliasPatterns)),
    roleTier,
    pinInLayer1: Boolean(parsed.pinInLayer1 ?? roleTier === 'protagonist'),
    coreDrive: String(parsed.coreDrive ?? '').trim(),
    decisionHeuristic: String(parsed.decisionHeuristic ?? '').trim(),
    negativeConstraints: {
      behavioralTaboos: uniqueStrings(toStringArray(neg.behavioralTaboos)),
      speechTaboos: uniqueStrings(toStringArray(neg.speechTaboos)),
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
      keyInventory: uniqueStrings(toStringArray(dyn.keyInventory)),
      surfaceMask: String(dyn.surfaceMask ?? '').trim(),
      innerTruth: String(dyn.innerTruth ?? '').trim(),
      injuries,
    };
  }

  if (!character.name) {
    warnings.push('AI 未能提取出角色姓名，请手动补充');
  }

  return { ok: true, character, initialDynamicState, warnings };
}

// ============================================================================
// 3. Universal Any-Text Character Parser (Markdown / KV / JSON / Pure Prose!)
//    Works 100% deterministically on ANY text with or without formatting.
// ============================================================================

interface ExtractedSection {
  key: string;
  value: string;
}

function cleanMarkdownDecor(s: string): string {
  return s
    .replace(/\\([\[\]()*_`#])/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^[-*•·]\s*/, '')
    .trim();
}

function extractSectionsFromText(rawText: string): {
  titleHint: string;
  sections: ExtractedSection[];
  unstructuredLines: string[];
} {
  // Also split inline single-line `。键名：` / `；键名：` pairs (common when copied from QQ/WeChat)
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(
      /([。；;])\s*(?=(?:\*\*)?(?!(?:她说|他说|我说|你说|她道|他道|她问|他问|她笑|他笑|她答|他答))[\u4e00-\u9fa5A-Za-z/]{2,10}(?:\*\*)?[：:])/g,
      '$1\n',
    );
  const lines = normalized.split('\n');
  const sections: ExtractedSection[] = [];
  const unstructuredLines: string[] = [];
  let titleHint = '';
  let currentGroupHeading = '';
  let currentGroupItems: string[] = [];

  const flushGroup = () => {
    if (currentGroupHeading && currentGroupItems.length > 0) {
      sections.push({
        key: currentGroupHeading,
        value: currentGroupItems.join('；'),
      });
    }
    currentGroupHeading = '';
    currentGroupItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-_*=]{3,}$/.test(trimmed)) {
      flushGroup();
      continue;
    }
    if (/^\\?\[(?:persona|character|profile|info|设定|人设|角色)\]$/i.test(trimmed)) {
      continue;
    }

    // Group heading line: e.g. `**【对表哥吴宗灿的印象】**`, `### 背景设定`, `【人物关系】`
    const headingMatch =
      trimmed.match(/^\*{0,2}[【\[《]([^】\]》]{2,24})[】\]》]\*{0,2}$/) ||
      trimmed.match(/^#{1,4}\s+([^：:\n]{2,24})$/);
    if (headingMatch && headingMatch[1]) {
      flushGroup();
      currentGroupHeading = cleanMarkdownDecor(headingMatch[1]);
      continue;
    }

    // Bullet sub-item inside a group heading (e.g. `- **声音**：QQ语音里偏低...`)
    if (currentGroupHeading && /^[-*•·]\s+/.test(trimmed)) {
      const cleanedBullet = cleanMarkdownDecor(trimmed);
      if (cleanedBullet) currentGroupItems.push(cleanedBullet);
      continue;
    }

    // Key-Value line: `**名字/别名/代号**：潘莫雅...` or `外貌：...` or `- 性格：...`
    const kvMatch =
      trimmed.match(/^(?:[-*•·]\s*)?\*\*([^*：:\n]{1,22})\*\*\s*[：:]\s*(.+)$/) ||
      trimmed.match(/^(?:[-*•·]\s*)?[【\[]?([^\n：:，,。！？]{1,16})[】\]]?\s*[：:]\s*(.+)$/);

    if (kvMatch && kvMatch[1] && kvMatch[2]) {
      const key = cleanMarkdownDecor(kvMatch[1]);
      const val = cleanMarkdownDecor(kvMatch[2]);
      // Guard against dialogue lines like `她说：“你好”` being misread as KV
      const looksLikeDialogue = /[她他我你]?(?:说|道|问|笑|喊|叫|叹|答)$/.test(key) || /^[“"「『]/.test(val);
      if (key && val && !looksLikeDialogue && key.length <= 20) {
        if (currentGroupHeading) {
          currentGroupItems.push(`${key}：${val}`);
        } else {
          sections.push({ key, value: val });
        }
        continue;
      }
    }

    // Capture a short top-line title hint like `表妹人设` or `林晚人物卡`
    if (!titleHint && sections.length === 0 && trimmed.length <= 24) {
      titleHint = cleanMarkdownDecor(trimmed);
      continue;
    }

    // Continuation line for previous section or unstructured prose
    if (currentGroupHeading) {
      currentGroupItems.push(cleanMarkdownDecor(trimmed));
    } else if (sections.length > 0 && trimmed.length > 0 && !/^[A-Za-z0-9\u4e00-\u9fa5]{1,12}[：:]/.test(trimmed)) {
      unstructuredLines.push(cleanMarkdownDecor(trimmed));
    } else {
      unstructuredLines.push(cleanMarkdownDecor(trimmed));
    }
  }

  flushGroup();
  return { titleHint, sections, unstructuredLines };
}

function extractNameAndAliasesFromValue(rawVal: string): { name: string; aliases: string[] } {
  const clean = cleanMarkdownDecor(rawVal);
  // First segment before punctuation / explanation
  const firstSegment = clean.split(/[。；;\n]/)[0]?.trim() || clean;
  const primaryName =
    firstSegment
      .replace(/^(?:本名|全名|大名|真名|叫|叫做|名叫|名为|是)[：:\s]*/, '')
      .split(/[，,、/（(\s]/)[0]
      ?.trim() || '';

  // Extract quoted nicknames/aliases like 「莫雅」「小潘」「小雅」「豆芽」
  const quoted = Array.from(clean.matchAll(/[「『“"《]([^」』”"》]{1,10})[」』”"》]/g)).map(
    (m) => m[1].trim(),
  );
  // Also extract after 别名/外号/绰号/小名/叫她/喊她/称呼
  const called = Array.from(
    clean.matchAll(/(?:喊[她他]|叫[她他]|外号|小名|别名|绰号|代号|简称)[：:是为叫喊]*[「『“"]?([\u4e00-\u9fa5A-Za-z0-9·]{1,10})/g),
  ).map((m) => m[1].trim());

  const aliases = uniqueStrings([...quoted, ...called]).filter(
    (a) => a && a !== primaryName && a.length <= 10,
  );

  return { name: primaryName, aliases };
}

function extractNameFromFreeProse(text: string, titleHint: string): string {
  const clean = cleanMarkdownDecor(text);
  const patterns: RegExp[] = [
    /(?:姓名|名字|本名|真名|角色名|人物名)\s*[：:是为叫]\s*[「『“"]?([\u4e00-\u9fa5A-Za-z·]{1,10})/,
    /(?:她叫|他叫|名叫|叫做|名字叫|名字是|主角叫|女主叫|男主叫|女孩叫|男孩叫|少女叫|少年叫|表妹叫|师姐叫|师妹叫|哥哥叫|姐姐叫)\s*[「『“"]?([\u4e00-\u9fa5A-Za-z·]{2,8})/,
    /叫[「『“"]([\u4e00-\u9fa5A-Za-z·]{2,8})[」』”"]/,
    /(?:叫|名为)([\u4e00-\u9fa5]{2,4})(?:[，,。；;（(\s]|的|是|今年|今年刚|今年才|住|在)/,
    /^([\u4e00-\u9fa5]{2,4})(?:[，,（(：:\s]|是个|是一|今年|生于|出身|表面|性格|身高)/,
  ];
  for (const re of patterns) {
    const m = clean.match(re);
    if (m && m[1]) {
      const cand = m[1].trim();
      if (!/^(?:一个|这个|那个|主角|人物|角色|女生|男生|女孩|男孩|少女|少年|表面|性格|外貌)$/.test(cand)) {
        return cand;
      }
    }
  }
  if (titleHint) {
    const cleanedTitle = titleHint.replace(/(?:人设|设定|角色卡|档案|简介|小传|资料)$/g, '').trim();
    if (cleanedTitle && cleanedTitle.length <= 12) return cleanedTitle;
  }
  return '未命名角色';
}

function extractVoiceQuotes(text: string, aliasesToSkip: string[]): VoiceAnchor[] {
  const skipSet = new Set(aliasesToSkip.map((s) => s.toLowerCase()));
  const quotes = Array.from(text.matchAll(/[「『“"]([^」』”"\n]{4,60})[」』”"]/g))
    .map((m) => m[1].trim())
    .filter((q) => !skipSet.has(q.toLowerCase()) && !/^[A-Za-z0-9_-]+$/.test(q));

  const uniqueQuotes = uniqueStrings(quotes).slice(0, 3);
  return uniqueQuotes.map((q, idx) => ({
    situation: idx === 0 ? '典型口吻/代表语句' : idx === 1 ? '心理/互动台词' : '标志语句',
    line: `“${q}”`,
    subtext: '提取自原始角色设定文本',
  }));
}

function extractDislikesAndTaboos(text: string): string[] {
  const taboos: string[] = [];
  const patterns = [
    /(?:厌恶|讨厌|最讨厌|最恨|痛恨|反感|忌讳|禁忌|雷区)[：:是为]?\s*([^。\n]{2,80})/g,
    /(?:绝不|从不|决不|永远不会|最怕|不吃|不戴|不会)([^，,。；;\n]{2,36})/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const piece = m[0].trim();
      if (piece.length >= 4 && taboos.length < 6) {
        taboos.push(piece);
      }
    }
  }
  return uniqueStrings(taboos).slice(0, 5);
}

function extractScarsOrInjuries(
  text: string,
): Array<{ part: string; severity: 'minor' | 'moderate' | 'severe'; functionalLimit: string }> {
  const out: Array<{ part: string; severity: 'minor' | 'moderate' | 'severe'; functionalLimit: string }> = [];
  const m = text.match(/([^，,。；;\n]{2,18}(?:疤|伤疤|旧伤|刀疤|烫伤|胎记|跛|残疾|失明|骨折)[^。；;\n]{0,36})/);
  if (m && m[1]) {
    const full = m[1].trim();
    const partMatch = full.match(/(左|右)?(?:手|臂|肩|腿|脚|背|胸|腰|颈|眉|脸|眼|耳|指|食指|无名指|小指|额头|锁骨)[^\s，,。]{0,6}/);
    out.push({
      part: partMatch ? partMatch[0] : full.slice(0, 12),
      severity: /重伤|残疾|失明|骨折|贯通/.test(full) ? 'severe' : /跛|旧伤|刀伤/.test(full) ? 'moderate' : 'minor',
      functionalLimit: full,
    });
  }
  return out;
}

/**
 * Universal Character Parser: reliably parses ANY input text (JSON, Markdown persona sheets,
 * key-value cards, bullet lists, OR completely unformatted casual prose) into a rich
 * StaticPersonaAnchor with dynamic customSlots and initialDynamicState.
 */
export function parseCharacterFromAnyText(
  rawBioText: string,
  existingId?: string,
): CharacterExtractionResult {
  const text = rawBioText.trim();
  if (!text) {
    return {
      ok: false,
      character: makeEmptyCharacter(existingId),
      warnings: ['请先输入或粘贴角色设定文本'],
    };
  }

  // 0. If the user directly pasted a JSON character card, parse it directly!
  if (text.startsWith('{') || text.includes('"name"')) {
    const directJson = parseCharacterExtractResponse(text, existingId);
    if (directJson.ok && directJson.character.name) {
      return directJson;
    }
  }

  const { titleHint, sections, unstructuredLines } = extractSectionsFromText(text);

  // Helper to lookup section by matching key regex
  const findSec = (re: RegExp): ExtractedSection | undefined =>
    sections.find((s) => re.test(s.key));

  // 1. Name & Aliases
  const nameSec = findSec(/名字|姓名|昵称|别名|代号|称呼|人物|主角/);
  let name = '';
  let aliases: string[] = [];
  if (nameSec) {
    const got = extractNameAndAliasesFromValue(nameSec.value);
    name = got.name;
    aliases = got.aliases;
  }
  if (!name) {
    name = extractNameFromFreeProse(text, titleHint);
  }
  const extraAliasSec = findSec(/^(?:别名|外号|绰号|称号|小名|代号|字号)$/);
  if (extraAliasSec) {
    aliases = uniqueStrings([...aliases, ...toStringArray(extraAliasSec.value)]);
  }
  // Scan whole text for explicit nicknames if aliases still empty
  if (aliases.length === 0) {
    const called = Array.from(
      text.matchAll(/(?:外号|小名|别名|绰号|代号|喊[她他]|叫[她他])[：:是为叫喊]*[「『“"]?([\u4e00-\u9fa5A-Za-z0-9·]{2,8})/g),
    ).map((m) => m[1].trim());
    aliases = uniqueStrings(called).filter((a) => a !== name);
  }

  // 2. Standard Narrative Fields
  const personalitySec = findSec(/性格|人设|脾气|心性|心理/);
  const goalSec = findSec(/目标|动机|渴望|执念|追求|核心驱动|愿望/);
  const bgSec = findSec(/背景|身世|经历|过往|故事|出身/);
  const attireSec = findSec(/穿衣|衣着|穿搭|服饰|装扮|造型/);
  const appearanceSec = findSec(/外貌|长相|容貌|样貌|颜值|特征/);
  const likeDislikeSec = findSec(/喜好|厌恶|雷区|禁忌|偏好|讨厌/);
  const weaknessSec = findSec(/特长|短板|弱点|能力|技能|武器|法宝|境界|异能|魔法/);
  const habitSec = findSec(/癖好|习惯|细节|小动作/);
  const temperamentSec = findSec(/气质|印象|风格/);

  // 3. Build Dynamic Custom Slots from ALL sections OR semantic sentence grouping for pure prose!
  const customSlots: CustomPersonaSlot[] = [];
  const seenKeys = new Set<string>();
  const addSlot = (key: string, value: string) => {
    const k = key.trim();
    const v = value.trim();
    if (!k || !v) return;
    if (seenKeys.has(k.toLowerCase())) return;
    seenKeys.add(k.toLowerCase());
    customSlots.push({ id: uid('slot'), key: k, value: v });
  };

  if (sections.length > 0) {
    // Preserve EVERY structured section as a tailored custom slot (except pure name-only line if short)
    for (const sec of sections) {
      if (sec === nameSec && sec.value.length <= 24) continue;
      addSlot(sec.key, sec.value);
    }
    if (unstructuredLines.length > 0) {
      addSlot('补充设定', unstructuredLines.join('\n'));
    }
  } else {
    // Completely unformatted free-form prose! Dynamically classify sentences into smart slots!
    const sentences = cleanMarkdownDecor(text)
      .split(/(?<=[。！？!?])\s*|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const buckets: Array<{ key: string; re: RegExp; items: string[] }> = [
      {
        key: '基础身份与年龄',
        re: /岁|高三|高二|大学|学生|职业|身份|出身|独生|家族|老板|医生|学生|侦探|弟子|骑士|法师|住在|来自|表妹|表哥|师姐|师妹/,
        items: [],
      },
      {
        key: '外貌体征与穿搭',
        re: /身高|体重|cm|kg|长发|短发|眼睛|皮肤|脸|酒窝|锁骨|手腕|三围|罩杯|穿|校服|卫衣|裙|鞋|发尾|刘海|瘦|高挑|疤|胎记/,
        items: [],
      },
      {
        key: '性格与处事习惯',
        re: /性格|安静|乖巧|温柔|冷漠|倔|暴躁|开朗|内向|好奇|发火|吵架|原谅|拒绝|委屈|嘴硬|心软|胆小|敏感|克制/,
        items: [],
      },
      {
        key: '喜好、厌恶与习惯',
        re: /喜欢|爱喝|爱吃|口味|怕辣|香菜|厌恶|讨厌|习惯|癖好|咬笔|抠指甲|睡前|收藏|怕黑|害怕/,
        items: [],
      },
      {
        key: '能力特长与短板',
        re: /擅长|特长|短板|精通|不会|境界|灵根|魔法|异能|武功|义体|武器|成绩|数学|方向感|手工|画/,
        items: [],
      },
      {
        key: '背景经历与人际关系',
        re: /父母|家庭|朋友|同学|初三|高二|寒假|补课|过去|小时候|仇人|恋人|前任|秘密|印象|空间|寄来/,
        items: [],
      },
    ];
    const leftover: string[] = [];

    for (const s of sentences) {
      let matched = false;
      for (const b of buckets) {
        if (b.re.test(s)) {
          b.items.push(s);
          matched = true;
          break;
        }
      }
      if (!matched) leftover.push(s);
    }

    for (const b of buckets) {
      if (b.items.length > 0) {
        addSlot(b.key, b.items.join(''));
      }
    }
    if (leftover.length > 0) {
      addSlot(customSlots.length === 0 ? '完整人设原文' : '补充细节', leftover.join(''));
    }
  }

  // 4. Synthesize Core Drive, Decision Heuristic, Taboos, Voice Fingerprint & Anchors
  const bgSummary = bgSec?.value || '';
  const persSummary = personalitySec?.value || '';
  const coreDrive =
    goalSec?.value ||
    (bgSummary ? bgSummary.slice(0, 100) : '') ||
    (persSummary ? persSummary.slice(0, 100) : cleanMarkdownDecor(text).slice(0, 96));

  const decisionHeuristic = persSummary
    ? persSummary.slice(0, 110)
    : weaknessSec?.value
      ? weaknessSec.value.slice(0, 100)
      : '遵循角色自身性格与利害边界行事，言行保持前后一致。';

  const behavioralTaboos = extractDislikesAndTaboos(
    [likeDislikeSec?.value ?? '', persSummary, text].join('\n'),
  );
  if (behavioralTaboos.length === 0) {
    behavioralTaboos.push('绝不违背核心性格底色与既定人设边界');
  }

  const speechTaboos: string[] = [];
  if (/轻声|安静|乖巧|不抢话|没跟人.*吵过架/.test(text)) {
    speechTaboos.push('避免突然变成油腻老练或粗暴呛人的腔调');
  }
  if (/不爱说话|冷峻|寡言|克制/.test(text)) {
    speechTaboos.push('避免喋喋不休或夸张撒娇腔');
  }
  if (speechTaboos.length === 0) {
    speechTaboos.push('避免千篇一律的机械客服腔与空洞说教');
  }

  const highArousalMatch = text.match(/(?:紧张时|生气时|委屈|发火|吵架|受委屈|情绪|突然的肢体接触)[^。\n]{2,60}/);
  const highArousalGuardrail = highArousalMatch
    ? `高唤醒/紧张场景下遵循：${highArousalMatch[0].trim()}，切忌违背原有性格惯性。`
    : '情绪剧烈波动、紧张或极端情境下仍保留角色独有反应习惯与克制层次。';

  const voiceRhythmMatch = text.match(/(?:说话|声音|语气|语速|一紧张就)[^。\n]{2,50}/);
  const sentenceRhythm = voiceRhythmMatch
    ? voiceRhythmMatch[0].trim()
    : '自然流畅，贴合角色年龄、性格与身份节奏';

  const lexicalStyle = temperamentSec?.value
    ? `契合「${temperamentSec.value.slice(0, 36)}」的质感与语域`
    : '贴合角色背景与作品时代语境';

  const voiceAnchors = extractVoiceQuotes(text, aliases);
  const isLead = /主角|女主|男主|第一主角|核心女主|核心男主/.test(text);

  // 5. Synthesize Initial Dynamic State
  const attireParts = [attireSec?.value, appearanceSec?.value]
    .filter((x): x is string => Boolean(x))
    .map((x) => x.slice(0, 90));
  const injuries = extractScarsOrInjuries(text);
  const inventoryItems: string[] = [];
  for (const m of text.matchAll(/(?:挂着|戴着|带着|拿着|随身|只有|揣着)[^，,。；;\n]{1,18}/g)) {
    inventoryItems.push(m[0].trim());
  }

  const surfaceMask = persSummary
    ? persSummary.split(/[。；;]/)[0]?.slice(0, 48) ?? ''
    : temperamentSec?.value.slice(0, 48) ?? '';
  const innerTruth =
    habitSec?.value.slice(0, 56) ||
    (persSummary.split(/[。；;]/)[1]?.slice(0, 56) ?? '') ||
    coreDrive.slice(0, 48);

  return {
    ok: true,
    character: {
      id: existingId || uid('char'),
      personaVersion: 1,
      name,
      aliases,
      excludeAliasPatterns: [],
      roleTier: isLead ? 'protagonist' : 'deuteragonist',
      pinInLayer1: true,
      coreDrive,
      decisionHeuristic,
      negativeConstraints: {
        behavioralTaboos,
        speechTaboos,
        highArousalGuardrail,
      },
      voiceFingerprint: {
        sentenceRhythm,
        lexicalStyle,
        addressMatrix: {},
      },
      voiceAnchors,
      customSlots,
    },
    initialDynamicState: {
      attire: attireParts[0] || '',
      keyInventory: uniqueStrings(inventoryItems).slice(0, 5),
      surfaceMask,
      innerTruth,
      injuries,
    },
    warnings: [],
    usedLocalFallback: true,
  };
}

/** Backward-compatible alias for Demo Mode & tests */
export function buildDemoCharacterExtract(
  rawBioText: string,
  existingId?: string,
): CharacterExtractionResult {
  return parseCharacterFromAnyText(rawBioText, existingId);
}
