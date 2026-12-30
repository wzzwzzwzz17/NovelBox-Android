// ============================================================================
// NovelBox Core Engine — Word Count, TPH Calibration, Micro-Beat Pacing,
// Summary-Tail Detection, and Continuation Decision Engine (Dimension 4)
// ============================================================================

import type { TokenizerFamily } from './schema';

/**
 * Default Tokens-Per-Hanzi (TPH) calibration values isolated by tokenizer family.
 * Used for pass max_tokens budgeting and local token estimation.
 */
export const DEFAULT_TPH_BY_FAMILY: Record<TokenizerFamily, number> = {
  deepseek_qwen: 0.72,
  gemini: 0.85,
  openai: 0.95,
  claude: 1.15,
  llama_mistral: 1.45,
};

const THINK_BLOCK_RE = /<think(?:\s+[^>]*)?>[\s\S]*?<\/think>/gi;
const BEAT_PLAN_BLOCK_RE = /<beat_plan(?:\s+[^>]*)?>[\s\S]*?<\/beat_plan>/gi;
const PROTOCOL_XML_TAG_RE = /<\/?[a-zA-Z_][\w:-]*(?:\s+[^<>]*)?\/?>/g;

// CJK Ideographs, CJK punctuation (excluding U+3000 full-width space),
// Fullwidth ASCII variants, and Chinese typographic quotes/dashes/ellipsis.
const CJK_AND_PUNCT_RE =
  /[\u3001-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFE10-\uFE1F\uFE30-\uFE4F\uFF01-\uFF60\uFFE0-\uFFE6\u2014\u2018\u2019\u201C\u201D\u2026·]/g;

// English word or numeric cluster (counts as 1 effective unit per cluster).
const LATIN_WORD_OR_NUM_CLUSTER_RE = /[A-Za-z0-9]+(?:[._'-][A-Za-z0-9]+)*/g;

// Remaining visible ASCII punctuation (outside tags and word clusters).
const ASCII_PUNCT_RE = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g;

/**
 * Counts effective Chinese novel characters:
 * - Strips `<think>...</think>`, `<beat_plan>...</beat_plan>`, and protocol XML tags
 * - Excludes all whitespace (including full-width U+3000 paragraph indent)
 * - Counts each CJK character and CJK/full-width punctuation as 1
 * - Counts each English word / numeric cluster as 1
 * - Counts remaining visible ASCII punctuation as 1
 */
export function countEffectiveNovelChars(text: string): number {
  if (!text) return 0;

  let cleaned = text
    .replace(THINK_BLOCK_RE, '')
    .replace(BEAT_PLAN_BLOCK_RE, '')
    .replace(PROTOCOL_XML_TAG_RE, '');

  // Strip all whitespace including full-width ideographic space (\u3000)
  cleaned = cleaned.replace(/[\s\u3000]+/g, ' ');

  let count = 0;

  const cjkMatches = cleaned.match(CJK_AND_PUNCT_RE);
  if (cjkMatches) {
    count += cjkMatches.length;
  }

  // Remove CJK chars before scanning Latin/number clusters and ASCII punctuation
  const nonCjk = cleaned.replace(CJK_AND_PUNCT_RE, ' ');

  const wordMatches = nonCjk.match(LATIN_WORD_OR_NUM_CLUSTER_RE);
  if (wordMatches) {
    count += wordMatches.length;
  }

  const remaining = nonCjk
    .replace(LATIN_WORD_OR_NUM_CLUSTER_RE, '')
    .replace(/\s+/g, '');

  const asciiPunctMatches = remaining.match(ASCII_PUNCT_RE);
  if (asciiPunctMatches) {
    count += asciiPunctMatches.length;
  }

  return count;
}

/**
 * Estimates token count for mixed CJK / English / XML prompt text
 * using the specified tokenizer family and optional calibrated TPH map.
 */
export function estimateTokens(
  text: string,
  tokenizerFamily: TokenizerFamily = 'deepseek_qwen',
  tphCalibration?: Partial<Record<TokenizerFamily, number>>,
): number {
  if (!text) return 0;
  const tph = tphCalibration?.[tokenizerFamily] ?? DEFAULT_TPH_BY_FAMILY[tokenizerFamily];

  const cjkMatches = text.match(CJK_AND_PUNCT_RE);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjkLength = Math.max(0, text.length - cjkCount);

  // Non-CJK (English, XML tags, numbers, spaces) averages ~0.30 tokens per char
  return Math.ceil(cjkCount * tph + nonCjkLength * 0.3);
}

/**
 * Updates Tokens-Per-Hanzi (TPH) using an Exponentially Weighted Moving Average (EWMA).
 * Ignores noisy micro-samples (< 50 effective chars or <= 0 tokens).
 */
export function updateEwmaTph(
  prevTph: number,
  observedEffectiveChars: number,
  observedCompletionTokens: number,
  alpha = 0.25,
): number {
  if (
    !Number.isFinite(prevTph) ||
    prevTph <= 0 ||
    observedEffectiveChars < 50 ||
    observedCompletionTokens <= 0
  ) {
    return Number.isFinite(prevTph) && prevTph > 0 ? prevTph : 0.9;
  }

  const clampedAlpha = Math.min(1, Math.max(0.05, alpha));
  const rawSample = observedCompletionTokens / observedEffectiveChars;
  const clampedSample = Math.min(3.0, Math.max(0.35, rawSample));
  const next = prevTph * (1 - clampedAlpha) + clampedSample * clampedAlpha;
  return Math.round(next * 10000) / 10000;
}

/**
 * Immutably updates the TPH calibration record for a single isolated TokenizerFamily.
 */
export function updateFamilyTphCalibration(
  calibration: Record<TokenizerFamily, number>,
  family: TokenizerFamily,
  observedEffectiveChars: number,
  observedCompletionTokens: number,
  alpha = 0.25,
): Record<TokenizerFamily, number> {
  const prev = calibration[family] ?? DEFAULT_TPH_BY_FAMILY[family];
  const updated = updateEwmaTph(prev, observedEffectiveChars, observedCompletionTokens, alpha);
  return {
    ...calibration,
    [family]: updated,
  };
}

export interface PassMaxTokensOptions {
  remainingTargetWords: number;
  tokenizerFamily: TokenizerFamily;
  tphCalibration?: Partial<Record<TokenizerFamily, number>>;
  maxOutputTokensCap: number;
  isReasoningModel?: boolean;
  safetyMultiplier?: number;
  minTokens?: number;
}

/**
 * Computes an appropriate `max_tokens` budget for a single generation or continuation pass,
 * respecting tokenizer TPH, reasoning overhead, and provider hard output caps.
 */
export function computePassMaxTokens(options: PassMaxTokensOptions): number {
  const {
    remainingTargetWords,
    tokenizerFamily,
    tphCalibration,
    maxOutputTokensCap,
    isReasoningModel = false,
    safetyMultiplier = 1.28,
    minTokens = 256,
  } = options;

  const tph = tphCalibration?.[tokenizerFamily] ?? DEFAULT_TPH_BY_FAMILY[tokenizerFamily];
  const safeTarget = Math.max(100, remainingTargetWords);
  const proseBudget = Math.ceil(safeTarget * tph * safetyMultiplier);
  const structuralCushion = 180;
  const reasoningOverhead = isReasoningModel
    ? Math.min(2048, Math.max(512, Math.ceil(proseBudget * 0.6)))
    : 0;

  const desired = proseBudget + structuralCushion + reasoningOverhead;
  const cap = Math.max(minTokens, Math.floor(maxOutputTokensCap));
  return Math.min(cap, Math.max(minTokens, desired));
}

export interface MicroBeatItem {
  index: number;
  label: string;
  role: string;
  quotaWords: number;
  cumulativeTarget: number;
}

export interface MicroBeatPlan {
  targetWords: number;
  beatCount: number;
  beats: MicroBeatItem[];
}

const BEAT_TEMPLATES: Record<number, Array<{ label: string; role: string; weight: number }>> = {
  3: [
    { label: '切入与环境锚定', role: '即时动作切入，确立空间与情绪基调', weight: 0.25 },
    { label: '核心冲突推进', role: '通过具体对话、微动作与心理暗涌展开主事件', weight: 0.5 },
    { label: '转折与悬念落点', role: '以具象动作或未尽台词收束，禁止抽象升华总结', weight: 0.25 },
  ],
  4: [
    { label: '场景切入', role: '感官细节与当前处境落地', weight: 0.2 },
    { label: '试探与摩擦', role: '人物互动、立场差异与潜在信息差显现', weight: 0.3 },
    { label: '冲突升级', role: '关键抉择或局势突变，放大情绪张力', weight: 0.32 },
    { label: '余波与钩子', role: '停在具体行为或新线索上，留出后续空间', weight: 0.18 },
  ],
  5: [
    { label: '开场锚定', role: '紧接上文或瞬间入戏，建立现场感', weight: 0.16 },
    { label: '暗流铺垫', role: '细节观察与潜台词交锋', weight: 0.22 },
    { label: '核心爆发', role: '主要事件展开与角色决策执行', weight: 0.28 },
    { label: '代价与反馈', role: '伤势、关系或局势的即时后果显现', weight: 0.2 },
    { label: '具象收口', role: '以画面或对话停顿结尾，不写概括性结语', weight: 0.14 },
  ],
  6: [
    { label: '即时承接', role: '承接上文状态与环境细节', weight: 0.14 },
    { label: '信息展开', role: '抛出局面变量与角色各自盘算', weight: 0.18 },
    { label: '交锋升温', role: '言语试探、动作博弈与节奏收紧', weight: 0.2 },
    { label: '关键转折', role: '核心冲突落地或秘密边缘触碰', weight: 0.22 },
    { label: '余震反应', role: '角色表里反差与局势重排', weight: 0.15 },
    { label: '悬念切出', role: '定格在下一拍触发点，避免总结感', weight: 0.11 },
  ],
  7: [
    { label: '入戏定调', role: '动作与环境切入，锚定视角与氛围', weight: 0.12 },
    { label: '细节蓄势', role: '次要互动与微表情铺陈', weight: 0.15 },
    { label: '矛盾浮现', role: '利益分歧或信息差引发摩擦', weight: 0.16 },
    { label: '第一轮交锋', role: '角色按各自性格策略出招', weight: 0.17 },
    { label: '局势突变', role: '意外变量打破僵局，推向高潮', weight: 0.18 },
    { label: '后果沉淀', role: '物理限制、心理冲击或关系位移显现', weight: 0.12 },
    { label: '具象落幕', role: '以具体感官或对话截停，杜绝说教式总结', weight: 0.1 },
  ],
};

/**
 * Generates a dynamic 3–7 micro-beat pacing plan whose word quotas sum exactly to `targetWords`.
 */
export function buildMicroBeatPlan(targetWords: number): MicroBeatPlan {
  const safeTarget = Math.max(200, Math.round(targetWords));
  let beatCount: number;
  if (safeTarget <= 800) {
    beatCount = 3;
  } else if (safeTarget <= 1600) {
    beatCount = 4;
  } else if (safeTarget <= 2600) {
    beatCount = 5;
  } else if (safeTarget <= 4000) {
    beatCount = 6;
  } else {
    beatCount = 7;
  }

  const template = BEAT_TEMPLATES[beatCount];
  let assigned = 0;
  const beats: MicroBeatItem[] = [];

  for (let i = 0; i < template.length; i++) {
    const item = template[i];
    const isLast = i === template.length - 1;
    const quotaWords = isLast
      ? Math.max(50, safeTarget - assigned)
      : Math.max(50, Math.round(safeTarget * item.weight));
    assigned += quotaWords;
    beats.push({
      index: i + 1,
      label: item.label,
      role: item.role,
      quotaWords,
      cumulativeTarget: assigned,
    });
  }

  // Rebalance final rounding discrepancy if clamped min shifted sum
  const diff = safeTarget - assigned;
  if (diff !== 0 && beats.length > 0) {
    const last = beats[beats.length - 1];
    last.quotaWords = Math.max(50, last.quotaWords + diff);
    let running = 0;
    for (const beat of beats) {
      running += beat.quotaWords;
      beat.cumulativeTarget = running;
    }
  }

  return {
    targetWords: safeTarget,
    beatCount: beats.length,
    beats,
  };
}

/**
 * Formats a MicroBeatPlan as compact XML for Layer 4 Slot 4C injection.
 */
export function formatBeatPlanXml(plan: MicroBeatPlan): string {
  const lines = plan.beats.map(
    (b) => `  <beat n="${b.index}" words="${b.quotaWords}" name="${b.label}">${b.role}</beat>`,
  );
  return `<beat_plan target_words="${plan.targetWords}" beats="${plan.beatCount}">\n${lines.join('\n')}\n</beat_plan>`;
}

export interface SummaryTailDetection {
  detected: boolean;
  matchedText: string;
  matchedPattern?: string;
  retractChars: number;
  retractedProse: string;
}

interface NamedPattern {
  name: string;
  re: RegExp;
}

const SUMMARY_TAIL_PATTERNS: NamedPattern[] = [
  {
    name: 'realization_cliche',
    re: /(?:这一刻|那一刻|就在此时)[，,、\s]*(?:他|她|他们|她们|我)?(?:终于|彻底|恍然|清晰地)?(?:明白了|意识到|懂得了|看清了)/,
  },
  {
    name: 'gears_of_fate',
    re: /命运的齿轮(?:悄然|缓缓|开始|已经|终于|再次)?(?:转动|咬合|启动|滚滚向前)/,
  },
  {
    name: 'new_chapter_cliche',
    re: /(?:一场|新的|真正的|更大的)(?:风暴|旅途|篇章|序幕|博弈|较量|试炼)(?:才刚刚|就此|悄然|正式)?(?:拉开|开始|降临|上演|启程)/,
  },
  {
    name: 'just_the_beginning',
    re: /(?:而这|这一切)[，,]?(?:都|不过)?(?:只是|仅仅是)(?:开始|序曲|开端|冰山一角|风暴的前奏)/,
  },
  {
    name: 'long_road_ahead',
    re: /(?:未来|前方|前路)(?:的道路|的路)?(?:还很长|充满未知|无人知晓|注定坎坷|仍不明朗)/,
  },
  {
    name: 'story_begins_cliche',
    re: /(?:等待着?(?:他|她|他们|她们|我)的|属于(?:他|她|他们|她们)的故事)[^。！？\n]{0,24}(?:才刚刚|就此|即将|无人知晓)/,
  },
  {
    name: 'determined_summary',
    re: /(?:不管|无论)(?:前路|未来|接下来)(?:如何|怎样|有多少|有多么)[^。！？\n]{0,30}(?:都不会|都必须|都要走下去|无所畏惧)/,
  },
  {
    name: 'abstract_wrapup',
    re: /(?:总而言之|至此|就这样)[，,](?:一段|这场|这一夜|所有的)[^。！？\n]{2,36}(?:画上了句号|落下了帷幕|尘埃落定)/,
  },
];

function stripDialogueQuotesForInspection(text: string): string {
  return text
    .replace(/“[^”]*”/g, '')
    .replace(/「[^」]*」/g, '')
    .replace(/『[^』]*』/g, '')
    .replace(/"[^"]*"/g, '');
}

/**
 * Detects AI-typical moralizing / premature summary-tail sentences at the very end
 * of a prose passage so the continuation engine can atomically roll them back
 * before requesting the next pass. Ignores dialogue inside quotes.
 */
export function detectSummaryTail(prose: string): SummaryTailDetection {
  const empty: SummaryTailDetection = {
    detected: false,
    matchedText: '',
    retractChars: 0,
    retractedProse: prose,
  };

  if (!prose) return empty;
  const trimmedEnd = prose.trimEnd();
  if (trimmedEnd.length < 12) return empty;

  // Inspect only the last paragraph (or trailing 160 chars if single long paragraph)
  const lastNewlineIdx = trimmedEnd.lastIndexOf('\n');
  const tailParagraphStart = lastNewlineIdx >= 0 ? lastNewlineIdx + 1 : 0;
  const lastParagraph = trimmedEnd.slice(tailParagraphStart);

  // Split the last paragraph into sentences while keeping start offsets
  const sentenceRe = /[^。！？!?\n]+[。！？!?]*[”’」』]?/g;
  const sentences: Array<{ text: string; startInTrimmed: number; endInTrimmed: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = sentenceRe.exec(lastParagraph)) !== null) {
    if (m[0].trim().length > 0) {
      sentences.push({
        text: m[0],
        startInTrimmed: tailParagraphStart + m.index,
        endInTrimmed: tailParagraphStart + m.index + m[0].length,
      });
    }
  }

  if (sentences.length === 0) return empty;

  // Check up to the last 2 sentences of the final paragraph
  const startCandidateIdx = Math.max(0, sentences.length - 2);
  let earliestCutOffset = -1;
  let matchedPatternName: string | undefined;

  for (let i = startCandidateIdx; i < sentences.length; i++) {
    const candidate = sentences[i];
    const nonDialogue = stripDialogueQuotesForInspection(candidate.text);
    if (!nonDialogue.trim()) continue;

    for (const pat of SUMMARY_TAIL_PATTERNS) {
      const mNonDiag = nonDialogue.match(pat.re);
      if (mNonDiag) {
        // Locate match position in original candidate sentence to support clause-level rollback
        const mOrig = candidate.text.match(pat.re);
        const matchIdx = mOrig?.index ?? 0;
        let cutOffset = candidate.startInTrimmed;

        if (matchIdx >= 5) {
          // Preserve concrete narrative clause before the trailing summary clause's comma/semicolon
          const beforeMatch = candidate.text.slice(0, matchIdx);
          const clauseSepIdx = Math.max(
            beforeMatch.lastIndexOf('，'),
            beforeMatch.lastIndexOf(','),
            beforeMatch.lastIndexOf('；'),
            beforeMatch.lastIndexOf(';'),
          );
          if (clauseSepIdx >= 4) {
            cutOffset = candidate.startInTrimmed + clauseSepIdx;
          }
        }

        earliestCutOffset = cutOffset;
        matchedPatternName = pat.name;
        break;
      }
    }
    if (earliestCutOffset >= 0) break;
  }

  if (earliestCutOffset < 0) {
    return empty;
  }

  const rawRetracted = trimmedEnd.slice(0, earliestCutOffset).trimEnd();
  const matchedText = trimmedEnd.slice(earliestCutOffset);
  const retractChars = prose.length - rawRetracted.length;

  return {
    detected: true,
    matchedText,
    matchedPattern: matchedPatternName,
    retractChars,
    retractedProse: rawRetracted,
  };
}

export type ContinuationStatus =
  | 'TARGET_REACHED'
  | 'CONTINUE'
  | 'MAX_ROUNDS_REACHED'
  | 'STALL_ABORT';

export interface ContinuationEvalInput {
  accumulatedProse: string;
  targetWords: number;
  /** Number of continuation rounds ALREADY completed (0 right after initial generation). */
  continuationRoundsCompleted: number;
  /** Effective novel chars added by the most recent generation pass. */
  lastRoundDeltaChars: number;
  maxRounds?: number;
  completionThreshold?: number;
  minDeltaChars?: number;
  enableSummaryTailRollback?: boolean;
}

export interface ContinuationDecision {
  shouldContinue: boolean;
  status: ContinuationStatus;
  currentWords: number;
  targetWords: number;
  remainingWords: number;
  ratio: number;
  retractChars: number;
  cleanBaseProse: string;
  summaryTailMatched?: string;
}

/**
 * Evaluates whether another auto-continuation pass is required:
 * - Target reached when `currentWords / targetWords >= 0.90`
 * - Stops at `maxRounds = 3`
 * - Triggers `STALL_ABORT` stop-loss if a pass adds `< 120` effective chars
 * - Detects and atomically rolls back AI summary tails before continuing
 */
export function evaluateContinuationNeed(input: ContinuationEvalInput): ContinuationDecision {
  const {
    accumulatedProse,
    targetWords,
    continuationRoundsCompleted,
    lastRoundDeltaChars,
    maxRounds = 3,
    completionThreshold = 0.9,
    minDeltaChars = 120,
    enableSummaryTailRollback = true,
  } = input;

  const safeTarget = Math.max(1, targetWords);
  const currentWords = countEffectiveNovelChars(accumulatedProse);
  const ratio = currentWords / safeTarget;

  if (ratio >= completionThreshold) {
    return {
      shouldContinue: false,
      status: 'TARGET_REACHED',
      currentWords,
      targetWords: safeTarget,
      remainingWords: Math.max(0, safeTarget - currentWords),
      ratio,
      retractChars: 0,
      cleanBaseProse: accumulatedProse,
    };
  }

  if (continuationRoundsCompleted >= maxRounds) {
    return {
      shouldContinue: false,
      status: 'MAX_ROUNDS_REACHED',
      currentWords,
      targetWords: safeTarget,
      remainingWords: Math.max(0, safeTarget - currentWords),
      ratio,
      retractChars: 0,
      cleanBaseProse: accumulatedProse,
    };
  }

  if (lastRoundDeltaChars < minDeltaChars) {
    return {
      shouldContinue: false,
      status: 'STALL_ABORT',
      currentWords,
      targetWords: safeTarget,
      remainingWords: Math.max(0, safeTarget - currentWords),
      ratio,
      retractChars: 0,
      cleanBaseProse: accumulatedProse,
    };
  }

  let cleanBaseProse = accumulatedProse;
  let retractChars = 0;
  let summaryTailMatched: string | undefined;

  if (enableSummaryTailRollback) {
    const tail = detectSummaryTail(accumulatedProse);
    if (tail.detected) {
      cleanBaseProse = tail.retractedProse;
      retractChars = tail.retractChars;
      summaryTailMatched = tail.matchedText;
    }
  }

  const effectiveBaseWords = countEffectiveNovelChars(cleanBaseProse);
  const remainingWords = Math.max(120, safeTarget - effectiveBaseWords);

  return {
    shouldContinue: true,
    status: 'CONTINUE',
    currentWords,
    targetWords: safeTarget,
    remainingWords,
    ratio,
    retractChars,
    cleanBaseProse,
    summaryTailMatched,
  };
}

const SENTENCE_TERMINAL_RE = /[。！？!?…”’」』]$/;
const DIALOGUE_CLOSE_RE = /[”」』]$/;
const DIALOGUE_OPEN_RE = /^[“「『]/;
const ASCII_WORD_END_RE = /[A-Za-z0-9]$/;
const ASCII_WORD_START_RE = /^[A-Za-z0-9]/;

/**
 * Punctuation-aware seamless joining of previous prose and a continuation segment.
 * - Mid-sentence cutoffs concatenate directly without breaking the sentence.
 * - Paragraph breaks and adjacent dialogue turns get clean `\n\n` separation.
 * - Prevents duplicate boundary punctuation (e.g. `。。`).
 */
export function joinContinuationProse(prev: string, next: string): string {
  if (!prev) return next;
  if (!next) return prev;

  const prevEndsWithNewline = /\n\s*$/.test(prev);
  const nextStartsWithNewline = /^\s*\n/.test(next);

  const left = prev.trimEnd();
  let right = next.replace(/^[ \t\r\n]+/, '');
  if (!left) return right;
  if (!right) return left;

  // Deduplicate accidental repeated single boundary punctuation (except ellipsis)
  const lastChar = left[left.length - 1];
  const firstChar = right[0];
  if (
    lastChar === firstChar &&
    /[。！？，、；：!?,.]/.test(lastChar)
  ) {
    right = right.slice(1).replace(/^[ \t]+/, '');
    if (!right) return left;
  }

  const prevSentenceComplete = SENTENCE_TERMINAL_RE.test(left);

  // Mid-sentence continuation: stitch seamlessly without newline
  if (!prevSentenceComplete) {
    if (ASCII_WORD_END_RE.test(left) && ASCII_WORD_START_RE.test(right)) {
      return `${left} ${right}`;
    }
    return `${left}${right}`;
  }

  // Sentence complete: preserve explicit paragraph boundary or separate consecutive dialogues
  if (
    prevEndsWithNewline ||
    nextStartsWithNewline ||
    (DIALOGUE_CLOSE_RE.test(left) && DIALOGUE_OPEN_RE.test(right)) ||
    right.startsWith('\u3000\u3000')
  ) {
    return `${left}\n\n${right}`;
  }

  if (ASCII_WORD_END_RE.test(left) && ASCII_WORD_START_RE.test(right)) {
    return `${left} ${right}`;
  }

  return `${left}${right}`;
}
