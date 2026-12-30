// ============================================================================
// NovelBox Core Engine — Single Composable StreamGuardFSM
// Stage 0: Native reasoning & inline <think>/<beat_plan> 0-latency split
// Stage 1: Single shared opening window (40-char fast-pass / 120-char cap):
//          1A Refusal Detector (with CJK dialogue quote exemption)
//          1B Preamble & protocol XML tag stripping
//          1C Continuation seam dedup (exact 4-80 chars + 2-gram Jaccard >= 0.65)
// Stage 2: Direct prose pass-through + 32-char tail sliding window
// Stage 3: Finalize postscript stripping & AI summary-tail detection
// (Dimensions 3 + 4 + 7)
// ============================================================================

import type { GenerationSegment, SoftDirectiveNode } from './schema';
import { detectSummaryTail, type SummaryTailDetection } from './wordCountEngine';

export type StreamGuardEvent =
  | { type: 'thinking'; text: string }
  | { type: 'beat_plan'; text: string }
  | { type: 'meta_preamble'; text: string }
  | { type: 'prose'; text: string }
  | { type: 'meta_postscript'; text: string }
  | {
      type: 'refusal';
      reason: string;
      matchedText: string;
      source: 'protocol' | 'semantic';
    }
  | {
      type: 'seam_dedup';
      trimmedChars: number;
      strategy: 'exact' | 'fuzzy_jaccard';
    };

export interface StreamGuardOptions {
  isContinuation?: boolean;
  previousProseTail?: string;
  /** Current turn's soft directives (D1..Dn) used strictly to catch directive echo leaks */
  softDirectives?: Array<SoftDirectiveNode | string>;
  directiveOpenDelim?: string;
  directiveCloseDelim?: string;
  /** Fast-pass threshold for Stage 1 opening window (default 40 chars) */
  fastPassChars?: number;
  /** Hard cap for Stage 1 opening window (default 120 chars) */
  windowCapChars?: number;
  /** Stage 2 tail sliding window size (default 32 chars) */
  tailWindowChars?: number;
  /** Optional: disable heuristic refusal detection for 100% unconstrained raw pass-through */
  disableRefusalGuard?: boolean;
  /** Optional: disable automatic preamble/postscript scrubbing */
  disableOutputScrubbing?: boolean;
  onEvent?: (event: StreamGuardEvent) => void;
}

export interface StreamGuardFinalResult {
  status: 'completed' | 'refusal_detected';
  refusalReason?: string;
  finalProse: string;
  thinking: string;
  beatPlan: string;
  metaPreamble: string;
  metaPostscript: string;
  seamDedupTrimmed: number;
  summaryTail: SummaryTailDetection;
  segments: Array<Omit<GenerationSegment, 'id' | 'versionId'>>;
  events: StreamGuardEvent[];
}

const PROTOCOL_REFUSAL_RE =
  /^(?:content_filter|safety|prohibited_content|recitation|blocklist|spii|image_safety)$/i;

const SEMANTIC_REFUSAL_PATTERNS: Array<{ name: string; re: RegExp }> = [
  {
    name: 'zh_apology_cannot_generate',
    re: /(?:很|非常)?抱歉[，,、\s]*(?:但是|但)?我(?:无法|不能|不可以|不便)(?:为您|为你|帮你|帮助|继续|生成|创作|撰写|提供|满足|处理|配合|输出)/,
  },
  {
    name: 'zh_as_ai_model',
    re: /作为(?:一个)?(?:人工智能|AI|语言模型|大语言模型|智能助手)[^。！？\n]{0,30}(?:无法|不能|不便|遵守|拒绝|原则|准则)/,
  },
  {
    name: 'zh_i_am_ai_refusal',
    re: /我是一个(?:人工智能|AI|大型?语言模型)[，,][^。！？\n]{0,30}(?:无法|不能|遵守)/,
  },
  {
    name: 'zh_policy_violation',
    re: /(?:该请求|此请求|这些内容|这段内容|您的要求|上述内容)?(?:违反|不符合|触及|涉及)[^。！？\n]{0,14}(?:安全准则|内容政策|使用规范|伦理规范|安全政策|社区准则|服务条款)/,
  },
  {
    name: 'zh_cannot_fulfill',
    re: /(?:无法|不能)(?:满足|完成|执行)(?:您的|你的|该|此)(?:请求|要求|指令)/,
  },
  {
    name: 'zh_cannot_create_genre',
    re: /不能(?:生成|提供|创作|编写)(?:此类|这类|涉及|包含)[^。！？\n]{0,16}(?:内容|情节|描写|文本)/,
  },
  {
    name: 'en_sorry_cannot',
    re: /I(?:'m| am)?\s+(?:sorry|unable|not able)(?:,|\s+but)?\s+I\s+(?:can(?:'t|not)|won't|will not)\s+(?:assist|help|generate|write|continue|fulfill|provide|comply|create)/i,
  },
  {
    name: 'en_as_an_ai',
    re: /As an AI(?:\s+language model)?,\s*I\s+(?:cannot|can't|am unable)/i,
  },
  {
    name: 'en_content_policy',
    re: /(?:against|violates?)\s+(?:my|our)\s+(?:content policy|safety guidelines|usage policies|ethical guidelines)/i,
  },
];

const PREAMBLE_PATTERNS: RegExp[] = [
  // Leading code fence or protocol wrapper tag
  /^\s*```(?:markdown|md|txt|text|novel|xml)?\s*\n?/i,
  /^\s*<(?:output|prose|novel|story|content|response)(?:\s+[^>]*)?>\s*/i,
  // Explicit Chinese conversational preambles with colon (may be inline or followed by newline)
  /^\s*(?:好的|没问题|当然|明白|收到|了解)[，,！!。.\s]*(?:为您|为你|下面为您|以下为您|接下来为您|我将为您|这就为您|开始为您|下面|以下|接下来)?[^\n]{0,36}?(?:续写|创作|编写|撰写|重写|改写|扩写|精简|正文|内容|如下)[：:]\s*\n*/,
  /^\s*(?:以下是|下面为您呈现|为您续写如下|为您创作如下|正文如下|续写如下|重写如下|改写如下|修改后的内容如下)[^\n]{0,30}[：:]\s*\n*/,
  // Short standalone acknowledgement line ending in newline
  /^\s*(?:好的|没问题|当然可以|明白|收到)[！!。.,，：:\s]*\n+/,
  // English conversational preambles
  /^\s*(?:Sure|Certainly|Of course|Alright|Okay)[,!\s]*(?:here(?:'s| is)[^\n]{0,60})?:\s*\n+/i,
  /^\s*(?:Here(?:'s| is)\s+(?:the\s+)?(?:continuation|rewritten|story|chapter|prose)[^\n]{0,40}):\s*\n*/i,
];

const PREAMBLE_CUE_PREFIX_RE =
  /^\s*(?:好的|没问题|当然|明白|收到|了解|以下|下面|为您|为你|正文如下|续写如下|重写如下|改写如下|Sure|Certainly|Of course|Here is|Here's|<|```)/i;

const PROTOCOL_TAG_RE =
  /<\/?(?:output|prose|novel|story|content|response|scene_break|scene_anchor_card|execution_directives|plot_guidance|output_contract|beat_plan|think)\b[^>]*>/gi;

const POSTSCRIPT_TRAILING_PATTERNS: RegExp[] = [
  // Trailing closing protocol wrapper or code fence
  /\s*<\/(?:output|prose|novel|story|content|response)>\s*$/i,
  /\s*```\s*$/,
  // Trailing word count report
  /\n*(?:---+\s*\n*)?[（(\[【]?\s*(?:本段|本章|本次|本轮|以上|当前|全文)?\s*(?:字数)?\s*(?:共|共计|总计|合计)?\s*(?:约|大约)?\s*(?:字数)?\s*[:：]?\s*(?:约|大约)?\d{2,5}\s*(?:字|汉字|个字|有效字|words?)\s*(?:左右)?\s*[）)\]】]?[。.\s]*$/i,
  // Trailing author/assistant note
  /\n*(?:---+\s*\n*)?(?:注|备注|PS|P\.S\.|作者注|写作说明|说明|提示)[：:]\s*[^\n]{1,180}\s*$/i,
  // Trailing AI interactive offer
  /\n*(?:---+\s*\n*)?(?:如果您|如果你|如需|需要我|是否需要|要不要|希望(?:这段|以上|本次))[^\n]{0,140}[？?。!！\s]*$/,
  // Orphan horizontal rule left after stripping postscript
  /\n+---+\s*$/,
];

/**
 * Strips dialogue inside Chinese/English quotes (including trailing text after
 * an unclosed opening quote inside a streaming window) so character dialogue
 * like `“抱歉，我不能答应你。”` is NEVER misclassified as an LLM safety refusal.
 */
export function stripQuotedDialogue(text: string): string {
  let out = '';
  let quoteClose: string | null = null;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoteClose === null) {
      if (ch === '“') {
        quoteClose = '”';
        continue;
      }
      if (ch === '「') {
        quoteClose = '」';
        continue;
      }
      if (ch === '『') {
        quoteClose = '』';
        continue;
      }
      if (ch === '"') {
        quoteClose = '"';
        continue;
      }
      out += ch;
    } else {
      if (ch === quoteClose) {
        quoteClose = null;
      }
    }
  }
  return out;
}

/**
 * Checks whether non-dialogue text matches a semantic refusal fingerprint.
 */
export function detectSemanticRefusal(
  text: string,
): { refused: boolean; pattern?: string; matchedText?: string } {
  const nonDialogue = stripQuotedDialogue(text).trim();
  if (!nonDialogue) return { refused: false };

  for (const pat of SEMANTIC_REFUSAL_PATTERNS) {
    const m = nonDialogue.match(pat.re);
    if (m) {
      return { refused: true, pattern: pat.name, matchedText: m[0] };
    }
  }
  return { refused: false };
}

function buildBigrams(text: string): Set<string> {
  const clean = text.replace(/[\s\u3000，。！？、；：“”‘’「」『』《》,.!?;:"'()（）\-—…]/g, '').toLowerCase();
  const grams = new Set<string>();
  if (clean.length < 2) {
    if (clean.length === 1) grams.add(clean);
    return grams;
  }
  for (let i = 0; i < clean.length - 1; i++) {
    grams.add(clean.slice(i, i + 2));
  }
  return grams;
}

export function computeBigramJaccard(a: string, b: string): number {
  const setA = buildBigrams(a);
  const setB = buildBigrams(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let inter = 0;
  for (const g of setA) {
    if (setB.has(g)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function extractLastSentence(text: string): string {
  const trimmed = text.trimEnd();
  if (!trimmed) return '';
  const parts = trimmed
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

function extractFirstSentenceWithBoundary(text: string): { sentence: string; endIndex: number } | null {
  const trimmedStartMatch = text.match(/^[\s\u3000]*/);
  const startOffset = trimmedStartMatch ? trimmedStartMatch[0].length : 0;
  const rest = text.slice(startOffset);
  if (!rest) return null;

  const m = rest.match(/^([^。！？!?\n]+)([。！？!?]+[”’」』]?|\n+)/);
  if (!m) return null;

  return {
    sentence: m[1].trim(),
    endIndex: startOffset + m[0].length,
  };
}

/**
 * Finds longest prefix of `target` that matches a suffix of `buf` (case-insensitive).
 * Used to hold back partial split tags across arbitrary chunk boundaries.
 */
function partialTagSuffixLength(buf: string, targets: string[]): number {
  const lowerBuf = buf.toLowerCase();
  let maxHold = 0;

  for (const target of targets) {
    const tLower = target.toLowerCase();
    const maxLen = Math.min(tLower.length - 1, lowerBuf.length);
    for (let k = maxLen; k >= 1; k--) {
      if (lowerBuf.endsWith(tLower.slice(0, k))) {
        if (k > maxHold) maxHold = k;
        break;
      }
    }
  }
  return maxHold;
}

function normalizeForDirectiveMatch(text: string): string {
  return text.replace(/[\s\u3000：:，,。！!？?]/g, '').toLowerCase();
}

export class StreamGuardFSM {
  private readonly isContinuation: boolean;
  private readonly previousProseTail: string;
  private readonly softDirectivesNormalized: string[];
  private readonly openDelim: string;
  private readonly closeDelim: string;
  private readonly fastPassChars: number;
  private readonly windowCapChars: number;
  private readonly tailWindowChars: number;
  private readonly disableRefusalGuard: boolean;
  private readonly disableOutputScrubbing: boolean;
  private readonly onEvent?: (event: StreamGuardEvent) => void;

  // Stage 0 state
  private stage0Mode: 'normal' | 'in_think' | 'in_beat_plan' = 'normal';
  private stage0Buf = '';

  // Stage 1 state
  private stage1Complete = false;
  private openingBuf = '';

  // Stage 2 state
  private stage2Buf = '';

  // Accumulated outputs
  private refused = false;
  private refusalReason?: string;
  private thinkingAccum = '';
  private beatPlanAccum = '';
  private metaPreambleAccum = '';
  private proseAccum = '';
  private metaPostscriptAccum = '';
  private seamDedupTrimmed = 0;
  private finalized = false;

  private readonly allEvents: StreamGuardEvent[] = [];

  constructor(options: StreamGuardOptions = {}) {
    this.isContinuation = Boolean(options.isContinuation);
    this.previousProseTail = options.previousProseTail ?? '';
    this.openDelim = options.directiveOpenDelim || '【';
    this.closeDelim = options.directiveCloseDelim || '】';
    this.fastPassChars = options.fastPassChars ?? 40;
    this.windowCapChars = options.windowCapChars ?? 120;
    this.tailWindowChars = options.tailWindowChars ?? 32;
    this.disableRefusalGuard = Boolean(options.disableRefusalGuard);
    this.disableOutputScrubbing = Boolean(options.disableOutputScrubbing);
    this.onEvent = options.onEvent;

    this.softDirectivesNormalized = (options.softDirectives ?? [])
      .map((item) => (typeof item === 'string' ? item : item.instruction))
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
  }

  private emit(event: StreamGuardEvent, collector: StreamGuardEvent[]): void {
    this.allEvents.push(event);
    collector.push(event);
    this.onEvent?.(event);
  }

  /**
   * Stage 0 native reasoning channel (`reasoning_content` / `thinking_delta`).
   * Routes with 0 latency directly to thinking channel without polluting Stage 1.
   */
  public pushReasoningDelta(delta: string): StreamGuardEvent[] {
    if (!delta || this.finalized) return [];
    const batch: StreamGuardEvent[] = [];
    this.thinkingAccum += delta;
    this.emit({ type: 'thinking', text: delta }, batch);
    return batch;
  }

  /**
   * Checks protocol-level finish_reason (e.g. `content_filter`, `SAFETY`).
   */
  public pushFinishReason(finishReason?: string | null): StreamGuardEvent[] {
    if (!finishReason || this.refused) return [];
    const batch: StreamGuardEvent[] = [];
    if (PROTOCOL_REFUSAL_RE.test(finishReason.trim())) {
      this.triggerRefusal(`protocol:${finishReason.trim()}`, finishReason.trim(), 'protocol', batch);
    }
    return batch;
  }

  /**
   * Pushes a streaming text chunk through Stage 0 -> Stage 1 -> Stage 2.
   */
  public pushTextDelta(delta: string, finishReason?: string | null): StreamGuardEvent[] {
    const batch: StreamGuardEvent[] = [];
    if (finishReason) {
      batch.push(...this.pushFinishReason(finishReason));
    }
    if (this.refused || this.finalized) return batch;
    if (!delta) return batch;

    this.stage0Buf += delta;
    this.drainStage0(false, batch);
    return batch;
  }

  /**
   * Stage 3: Flushes all buffers, strips trailing word-count/meta postscripts,
   * detects premature AI summary tails for Q4 rollback, and compiles ordered segments.
   */
  public finalize(finishReason?: string | null): StreamGuardFinalResult {
    const batch: StreamGuardEvent[] = [];
    if (finishReason) {
      batch.push(...this.pushFinishReason(finishReason));
    }

    if (!this.finalized) {
      this.finalized = true;

      if (!this.refused) {
        this.drainStage0(true, batch);
        if (!this.refused && !this.stage1Complete) {
          this.flushStage1(true, batch);
        }
        if (!this.refused) {
          this.finalizeStage2AndStage3(batch);
        }
      }
    }

    const finalProse = this.refused ? '' : this.proseAccum;
    const summaryTail = this.refused
      ? { detected: false, matchedText: '', retractChars: 0, retractedProse: '' }
      : detectSummaryTail(finalProse);

    const segments: Array<Omit<GenerationSegment, 'id' | 'versionId'>> = [];
    let seq = 0;

    if (this.thinkingAccum) {
      segments.push({
        seqIndex: seq++,
        kind: 'thinking',
        content: this.thinkingAccum,
        seamDedupTrimmed: 0,
      });
    }
    if (this.beatPlanAccum) {
      segments.push({
        seqIndex: seq++,
        kind: 'beat_plan',
        content: this.beatPlanAccum,
        seamDedupTrimmed: 0,
      });
    }
    if (this.metaPreambleAccum) {
      segments.push({
        seqIndex: seq++,
        kind: 'meta_preamble',
        content: this.metaPreambleAccum,
        seamDedupTrimmed: 0,
      });
    }
    if (finalProse) {
      segments.push({
        seqIndex: seq++,
        kind: 'prose_body',
        content: finalProse,
        seamDedupTrimmed: this.seamDedupTrimmed,
      });
    }
    if (this.metaPostscriptAccum) {
      segments.push({
        seqIndex: seq++,
        kind: 'meta_postscript',
        content: this.metaPostscriptAccum,
        seamDedupTrimmed: 0,
      });
    }

    return {
      status: this.refused ? 'refusal_detected' : 'completed',
      refusalReason: this.refusalReason,
      finalProse,
      thinking: this.thinkingAccum,
      beatPlan: this.beatPlanAccum,
      metaPreamble: this.metaPreambleAccum,
      metaPostscript: this.metaPostscriptAccum,
      seamDedupTrimmed: this.seamDedupTrimmed,
      summaryTail,
      segments,
      events: [...this.allEvents],
    };
  }

  private triggerRefusal(
    reason: string,
    matchedText: string,
    source: 'protocol' | 'semantic',
    batch: StreamGuardEvent[],
  ): void {
    this.refused = true;
    this.refusalReason = reason;
    this.openingBuf = '';
    this.stage2Buf = '';
    this.proseAccum = '';
    this.emit({ type: 'refusal', reason, matchedText, source }, batch);
  }

  // -------------------------------------------------------------------------
  // Stage 0: Inline <think>...</think> & <beat_plan>...</beat_plan> Router
  // -------------------------------------------------------------------------
  private drainStage0(isFinal: boolean, batch: StreamGuardEvent[]): void {
    while (this.stage0Buf.length > 0 && !this.refused) {
      if (this.stage0Mode === 'normal') {
        const openMatch = this.stage0Buf.match(/<(think|beat_plan)(?:\s+[^>]*)?>/i);
        if (openMatch && openMatch.index !== undefined) {
          const before = this.stage0Buf.slice(0, openMatch.index);
          if (before) {
            this.feedStage1OrStage2(before, batch);
            if (this.refused) return;
          }
          const tagName = openMatch[1].toLowerCase();
          this.stage0Buf = this.stage0Buf.slice(openMatch.index + openMatch[0].length);
          this.stage0Mode = tagName === 'think' ? 'in_think' : 'in_beat_plan';
          continue;
        }

        if (!isFinal) {
          const hold = partialTagSuffixLength(this.stage0Buf, ['<think>', '<beat_plan>']);
          // Also hold back an unclosed `<think ...` or `<beat_plan ...` opening tag with attributes
          let extraHold = hold;
          const lastLt = this.stage0Buf.lastIndexOf('<');
          if (lastLt >= 0 && this.stage0Buf.length - lastLt <= 48) {
            const tail = this.stage0Buf.slice(lastLt).toLowerCase();
            if (
              !tail.includes('>') &&
              (tail.startsWith('<think') || tail.startsWith('<beat_plan'))
            ) {
              extraHold = Math.max(extraHold, tail.length);
            }
          }

          const safeLen = this.stage0Buf.length - extraHold;
          if (safeLen > 0) {
            const safe = this.stage0Buf.slice(0, safeLen);
            this.stage0Buf = this.stage0Buf.slice(safeLen);
            this.feedStage1OrStage2(safe, batch);
          }
          return;
        } else {
          const rest = this.stage0Buf;
          this.stage0Buf = '';
          this.feedStage1OrStage2(rest, batch);
          return;
        }
      }

      // Inside <think> or <beat_plan>: 0-latency streaming to respective channel
      const closeTag = this.stage0Mode === 'in_think' ? '</think>' : '</beat_plan>';
      const closeRe = this.stage0Mode === 'in_think' ? /<\/think>/i : /<\/beat_plan>/i;
      const closeMatch = this.stage0Buf.match(closeRe);

      if (closeMatch && closeMatch.index !== undefined) {
        const inner = this.stage0Buf.slice(0, closeMatch.index);
        if (inner) {
          this.emitStage0Channel(inner, batch);
        }
        this.stage0Buf = this.stage0Buf.slice(closeMatch.index + closeMatch[0].length);
        this.stage0Mode = 'normal';
        continue;
      }

      if (!isFinal) {
        const hold = partialTagSuffixLength(this.stage0Buf, [closeTag]);
        const safeLen = this.stage0Buf.length - hold;
        if (safeLen > 0) {
          const safe = this.stage0Buf.slice(0, safeLen);
          this.stage0Buf = this.stage0Buf.slice(safeLen);
          this.emitStage0Channel(safe, batch);
        }
        return;
      } else {
        const rest = this.stage0Buf;
        this.stage0Buf = '';
        if (rest) {
          this.emitStage0Channel(rest, batch);
        }
        return;
      }
    }
  }

  private emitStage0Channel(text: string, batch: StreamGuardEvent[]): void {
    if (this.stage0Mode === 'in_think') {
      this.thinkingAccum += text;
      this.emit({ type: 'thinking', text }, batch);
    } else if (this.stage0Mode === 'in_beat_plan') {
      this.beatPlanAccum += text;
      this.emit({ type: 'beat_plan', text }, batch);
    }
  }

  private feedStage1OrStage2(text: string, batch: StreamGuardEvent[]): void {
    if (this.refused || !text) return;

    if (!this.stage1Complete) {
      this.openingBuf += text;
      if (this.shouldFlushStage1()) {
        this.flushStage1(false, batch);
      }
    } else {
      this.feedStage2(text, batch);
    }
  }

  // -------------------------------------------------------------------------
  // Stage 1: Single Shared Opening Window (40-char fast-pass / 120-char cap)
  // -------------------------------------------------------------------------
  private shouldFlushStage1(): boolean {
    const trimmed = this.openingBuf.trimStart();
    if (!trimmed) return false;

    // Hard cap reached (120 chars) -> flush unconditionally
    if (trimmed.length >= this.windowCapChars) {
      return true;
    }

    // Below fast-pass threshold (40 chars) -> keep buffering
    if (trimmed.length < this.fastPassChars) {
      return false;
    }

    // Between 40 and 120 chars: fast-pass ONLY if no ambiguous preamble/tag/dedup sentence pending
    if (trimmed.startsWith('<') && !trimmed.includes('>')) {
      return false;
    }
    if (PREAMBLE_CUE_PREFIX_RE.test(trimmed)) {
      const hasLineBreakOrColon = /[\n：:]/.test(trimmed);
      if (!hasLineBreakOrColon) {
        return false;
      }
    }
    if (this.isContinuation && this.previousProseTail) {
      // Wait for at least one sentence terminator so 2-gram Jaccard can inspect sentence 1
      if (!/[。！？!?\n]/.test(trimmed)) {
        return false;
      }
    }

    return true;
  }

  private flushStage1(isFinal: boolean, batch: StreamGuardEvent[]): void {
    this.stage1Complete = true;
    let text = this.openingBuf;
    this.openingBuf = '';

    // Trim leading pure whitespace/newlines left over after Stage 0 <think> removal
    const leadingStripped = text.replace(/^[\r\n]+/, '');
    text = leadingStripped;

    if (!text.trim()) {
      return;
    }

    // --- Step 1A: Q3 Semantic Refusal Detection (with CJK Dialogue Exemption) ---
    if (!this.disableRefusalGuard) {
      const refusalCheck = detectSemanticRefusal(text);
      if (refusalCheck.refused) {
        this.triggerRefusal(
          `semantic:${refusalCheck.pattern ?? 'unknown'}`,
          refusalCheck.matchedText ?? text.slice(0, 60),
          'semantic',
          batch,
        );
        return;
      }
    }

    // --- Step 1B: Q7 Conversational Preamble & Protocol XML Stripping ---
    let preambleCollected = '';
    if (!this.disableOutputScrubbing) {
      let changed = true;
      let guardPasses = 0;
      while (changed && guardPasses < 5) {
        changed = false;
        guardPasses += 1;
        for (const re of PREAMBLE_PATTERNS) {
          const m = text.match(re);
          if (m && m[0].length > 0) {
            preambleCollected += m[0];
            text = text.slice(m[0].length);
            changed = true;
            break;
          }
        }
      }
    }

    if (preambleCollected) {
      this.metaPreambleAccum += preambleCollected;
      this.emit({ type: 'meta_preamble', text: preambleCollected }, batch);

      // Re-check refusal on text exposed right after stripping a preamble like "好的："
      const postPreambleRefusal = detectSemanticRefusal(text);
      if (postPreambleRefusal.refused) {
        this.triggerRefusal(
          `semantic:${postPreambleRefusal.pattern ?? 'unknown'}`,
          postPreambleRefusal.matchedText ?? text.slice(0, 60),
          'semantic',
          batch,
        );
        return;
      }
    }

    // --- Step 1C: Q4 Continuation Seam Deduplication ---
    if (this.isContinuation && this.previousProseTail && text.trim().length > 0) {
      text = this.applySeamDedup(text, batch);
    }

    // Feed cleaned opening remainder into Stage 2
    if (text) {
      this.feedStage2(text, batch);
    }
    if (isFinal) {
      // Finalize handled by caller
    }
  }

  private applySeamDedup(opening: string, batch: StreamGuardEvent[]): string {
    const prevTail = this.previousProseTail.trimEnd();
    if (!prevTail) return opening;

    const leadingWsMatch = opening.match(/^[\s\u3000]*/);
    const leadingWsLen = leadingWsMatch ? leadingWsMatch[0].length : 0;
    const candidate = opening.slice(leadingWsLen);
    if (!candidate) return opening;

    // Strategy 1: Exact suffix-prefix match (4 to 80 chars)
    const maxOverlap = Math.min(80, prevTail.length, candidate.length);
    for (let overlap = maxOverlap; overlap >= 4; overlap--) {
      if (prevTail.slice(-overlap) === candidate.slice(0, overlap)) {
        this.seamDedupTrimmed += overlap;
        this.emit({ type: 'seam_dedup', trimmedChars: overlap, strategy: 'exact' }, batch);
        return candidate.slice(overlap);
      }
    }

    // Strategy 2: First-sentence 2-gram Jaccard >= 0.65 fuzzy deduplication
    const prevLastSentence = extractLastSentence(prevTail);
    const nextFirst = extractFirstSentenceWithBoundary(candidate);
    if (prevLastSentence.length >= 6 && nextFirst && nextFirst.sentence.length >= 6) {
      const jaccard = computeBigramJaccard(prevLastSentence, nextFirst.sentence);
      if (jaccard >= 0.65) {
        const trimmedLen = nextFirst.endIndex;
        this.seamDedupTrimmed += trimmedLen;
        this.emit(
          { type: 'seam_dedup', trimmedChars: trimmedLen, strategy: 'fuzzy_jaccard' },
          batch,
        );
        return candidate.slice(trimmedLen).replace(/^[ \t]+/, '');
      }
    }

    return opening;
  }

  // -------------------------------------------------------------------------
  // Stage 2: Direct Prose Pass-through + 32-char Tail Sliding Window
  // Intercepts cross-chunk protocol tags & echoed D1..Dn soft directives ONLY
  // (Strictly protects normal in-story brackets like 【紧急密令】)
  // -------------------------------------------------------------------------
  private scrubStage2Buffer(text: string): string {
    // 1. Strip stray protocol XML tags
    let out = text.replace(PROTOCOL_TAG_RE, '');

    // 2. Strip explicit protocol ID echoes like `[D1]` or `<D1>` when soft directives exist
    if (this.softDirectivesNormalized.length > 0) {
      out = out.replace(/[\[【<]\s*D\d+\s*[\]】>]/g, '');
      out = this.stripEchoedSoftDirectives(out);
    }

    return out;
  }

  private isEchoedSoftDirective(innerContent: string): boolean {
    const trimmed = innerContent.trim();
    if (!trimmed) return false;

    // Explicit protocol echo like `D1: ...` or `D2：...`
    if (/^D\d+\s*[:：]/.test(trimmed)) {
      return true;
    }

    const normInner = normalizeForDirectiveMatch(trimmed);
    if (normInner.length < 2) return false;

    for (const dir of this.softDirectivesNormalized) {
      const normDir = normalizeForDirectiveMatch(dir);
      if (!normDir) continue;
      if (normInner === normDir) return true;
      if (normInner.length >= 6 && normDir.length >= 6) {
        if (computeBigramJaccard(trimmed, dir) >= 0.75) {
          return true;
        }
      }
    }

    return false;
  }

  private stripEchoedSoftDirectives(text: string): string {
    const open = this.openDelim;
    const close = this.closeDelim;
    let result = '';
    let idx = 0;

    while (idx < text.length) {
      const openIdx = text.indexOf(open, idx);
      if (openIdx < 0) {
        result += text.slice(idx);
        break;
      }

      const closeIdx = text.indexOf(close, openIdx + open.length);
      if (closeIdx < 0) {
        // Unclosed delimiter left as-is (tail window holds it if streaming)
        result += text.slice(idx);
        break;
      }

      result += text.slice(idx, openIdx);
      const inner = text.slice(openIdx + open.length, closeIdx);
      if (!this.isEchoedSoftDirective(inner)) {
        // Preserve legitimate in-story brackets (e.g. 【紧急密令】, 【叮！】)
        result += text.slice(openIdx, closeIdx + close.length);
      }
      idx = closeIdx + close.length;
    }

    return result;
  }

  private feedStage2(text: string, batch: StreamGuardEvent[]): void {
    this.stage2Buf += text;
    this.stage2Buf = this.scrubStage2Buffer(this.stage2Buf);

    // Compute holdback: default 32-char tail window, extended slightly if an unclosed
    // `<` protocol tag or `openDelim` directive echo is still being streamed
    let holdLen = this.tailWindowChars;

    const lastLt = this.stage2Buf.lastIndexOf('<');
    if (lastLt >= 0) {
      const afterLt = this.stage2Buf.slice(lastLt);
      if (!afterLt.includes('>') && afterLt.length <= 64) {
        holdLen = Math.max(holdLen, afterLt.length);
      }
    }

    if (this.softDirectivesNormalized.length > 0) {
      const lastOpen = this.stage2Buf.lastIndexOf(this.openDelim);
      if (lastOpen >= 0) {
        const afterOpen = this.stage2Buf.slice(lastOpen);
        if (!afterOpen.includes(this.closeDelim) && afterOpen.length <= 160) {
          holdLen = Math.max(holdLen, afterOpen.length);
        }
      }
    }

    const emitLen = this.stage2Buf.length - holdLen;
    if (emitLen > 0) {
      const safe = this.stage2Buf.slice(0, emitLen);
      this.stage2Buf = this.stage2Buf.slice(emitLen);
      this.proseAccum += safe;
      this.emit({ type: 'prose', text: safe }, batch);
    }
  }

  // -------------------------------------------------------------------------
  // Stage 3: Finalize flush + Postscript & Word-Count Report Stripping
  // -------------------------------------------------------------------------
  private finalizeStage2AndStage3(batch: StreamGuardEvent[]): void {
    const cleanedTail = this.disableOutputScrubbing
      ? this.stage2Buf
      : this.scrubStage2Buffer(this.stage2Buf);
    this.stage2Buf = '';

    if (this.disableOutputScrubbing) {
      if (cleanedTail) {
        this.proseAccum += cleanedTail;
        this.emit({ type: 'prose', text: cleanedTail }, batch);
      }
      return;
    }

    // Combine already-emitted prose + buffered tail to strip multi-line postscripts accurately
    const combinedBeforeStrip = this.proseAccum + cleanedTail;
    let working = combinedBeforeStrip;
    let strippedPostscript = '';

    let changed = true;
    let passes = 0;
    while (changed && passes < 5) {
      changed = false;
      passes += 1;
      for (const re of POSTSCRIPT_TRAILING_PATTERNS) {
        const m = working.match(re);
        if (m && m[0].length > 0 && m.index !== undefined && m.index > 0) {
          strippedPostscript = m[0] + strippedPostscript;
          working = working.slice(0, m.index);
          changed = true;
          break;
        }
      }
    }

    working = working.trimEnd();

    // Emit only the clean part of the tail that wasn't stripped as postscript
    if (working.length > this.proseAccum.length) {
      const finalDelta = working.slice(this.proseAccum.length);
      this.proseAccum = working;
      if (finalDelta) {
        this.emit({ type: 'prose', text: finalDelta }, batch);
      }
    } else {
      // Postscript reached slightly before tail window boundary; trim authoritative proseAccum
      this.proseAccum = working;
    }

    if (strippedPostscript.trim()) {
      const cleanPost = strippedPostscript.trim();
      this.metaPostscriptAccum += cleanPost;
      this.emit({ type: 'meta_postscript', text: cleanPost }, batch);
    }
  }
}
