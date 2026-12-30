// ============================================================================
// NovelBox Core Engine — Combined Single-Pass Post-Turn Sidecar Analyzer
// Merges: Implicit Setting Guard + State/Injury/Relationship/Epistemic Delta
// Extraction + High-Risk OOC Warning into one compact JSON request.
// Strictly respects default `analyzerMode: 'off'` and Local GPU Cache Lock.
// (Dimensions 5 + 6)
// ============================================================================

import type {
  CharacterDynamicState,
  FallbackChainConfig,
  OocLintIssue,
  PostTurnAnalysisResult,
  ProviderProfile,
  StateDeltaItem,
  StateDeltaKind,
  StaticPersonaAnchor,
} from './schema';
import { escapeXmlContent, type CompiledMessage } from './promptCompiler';

export interface AnalyzerGateInput {
  routing: FallbackChainConfig;
  primaryProfile?: ProviderProfile;
  analyzerProfile?: ProviderProfile;
  isChapterEnd?: boolean;
  manualTrigger?: boolean;
}

export type AnalyzerGateReason =
  | 'MANUAL_TRIGGER'
  | 'ANALYZER_OFF'
  | 'LOCAL_GPU_CACHE_PROTECTED'
  | 'WAITING_FOR_CHAPTER_END'
  | 'CHAPTER_BATCH_READY'
  | 'EVERY_TURN_ENABLED';

export interface AnalyzerGateDecision {
  shouldRun: boolean;
  reason: AnalyzerGateReason;
  targetProfileId?: string;
}

/**
 * Determines whether the sidecar Post-Turn Analyzer should execute:
 * - Default `analyzerMode === 'off'` strictly blocks automatic runs.
 * - `protectLocalGpuCache === true` blocks automatic runs when the primary engine
 *   is local (`isLocalFree`) and the analyzer shares the same local endpoint/profile,
 *   preventing local llama.cpp / Ollama / vLLM KV-cache eviction.
 * - `manualTrigger === true` overrides automatic gating for on-demand user inspection.
 */
export function shouldRunPostTurnAnalyzer(
  input: AnalyzerGateInput,
): AnalyzerGateDecision {
  const {
    routing,
    primaryProfile,
    analyzerProfile,
    isChapterEnd = false,
    manualTrigger = false,
  } = input;

  const targetProfile = analyzerProfile ?? primaryProfile;
  const targetProfileId = routing.analyzerProfileId || targetProfile?.id;

  if (manualTrigger) {
    return {
      shouldRun: true,
      reason: 'MANUAL_TRIGGER',
      targetProfileId,
    };
  }

  if (routing.analyzerMode === 'off') {
    return {
      shouldRun: false,
      reason: 'ANALYZER_OFF',
    };
  }

  // Local GPU Cache Protection Lock
  if (routing.protectLocalGpuCache && primaryProfile?.isLocalFree) {
    const sharesLocalBackend =
      !analyzerProfile ||
      analyzerProfile.id === primaryProfile.id ||
      (analyzerProfile.isLocalFree &&
        analyzerProfile.baseUrl.replace(/\/+$/, '') ===
          primaryProfile.baseUrl.replace(/\/+$/, ''));

    if (sharesLocalBackend) {
      return {
        shouldRun: false,
        reason: 'LOCAL_GPU_CACHE_PROTECTED',
      };
    }
  }

  if (routing.analyzerMode === 'chapter_batch') {
    if (!isChapterEnd) {
      return {
        shouldRun: false,
        reason: 'WAITING_FOR_CHAPTER_END',
      };
    }
    return {
      shouldRun: true,
      reason: 'CHAPTER_BATCH_READY',
      targetProfileId,
    };
  }

  return {
    shouldRun: true,
    reason: 'EVERY_TURN_ENABLED',
    targetProfileId,
  };
}

export interface BuildPostTurnAnalysisPromptInput {
  plotGuidance: string;
  generatedProse: string;
  activeCast: StaticPersonaAnchor[];
  currentStates: Record<string, CharacterDynamicState>;
  existingLoreSummary?: string;
}

const ANALYZER_SYSTEM_PROMPT = [
  '你是长篇中文小说的幕后连续性与设定审计员。',
  '请将以下三项分析合并为单次紧凑 JSON 输出，不要输出任何额外解释或 Markdown 废话：',
  '1. 隐式设定守卫（IMPLICIT_FACT_FROM_GUIDANCE）：捕捉作者在 plot_guidance 中随口引入但设定库未登记的新事实。',
  '2. 动态状态增量提取（deltas）：仅记录本轮实际发生的变化，kind 限定为：',
  '   LOCATION_CHANGE | INJURY_ADDED | INJURY_HEALED | ATTIRE_OR_CONDITION_UPDATE | INVENTORY_CHANGE | RELATIONSHIP_DELTA | SECRET_REVEALED | IMPLICIT_FACT_FROM_GUIDANCE',
  '3. 高危 OOC 预警（oocIssues）：仅报告确凿违背人设红线、信息差泄漏或物理伤势穿帮的问题，category 限定为：',
  '   NEGATIVE_TABOO_VIOLATION | EPISTEMIC_LEAK | PHYSICAL_CONTINUITY_ERROR | VOICE_OR_ADDRESS_DRIFT | OFFSTAGE_SPEECH',
  '',
  '严格返回合法 JSON 对象：',
  '{',
  '  "deltas": [{"id":"d1","kind":"...","targetCharId":"...","relatedCharId":"可选","summary":"...","beforeValue":"可选","afterValue":"...","evidenceQuote":"原文证据","confidence":0.9}],',
  '  "oocIssues": [{"issueId":"o1","originalText":"问题句","category":"...","severity":"error|warning","characterId":"...","violatedRule":"...","explanation":"...","surgicalRewriteSuggestion":"可选修改建议"}]',
  '}',
  '若无变化或无 OOC，对应数组返回空数组 []。',
].join('\n');

/**
 * Builds the single-pass compact JSON sidecar prompt merging:
 * Implicit Setting Guard + Dynamic State Delta Extraction + High-Risk OOC Lint.
 */
export function buildPostTurnAnalysisPrompt(
  input: BuildPostTurnAnalysisPromptInput,
): CompiledMessage[] {
  const {
    plotGuidance,
    generatedProse,
    activeCast,
    currentStates,
    existingLoreSummary,
  } = input;

  const castSummaryLines = activeCast.map((char) => {
    const st = currentStates[char.id];
    const injuries =
      st?.injuries.map((i) => `${i.part}(${i.severity}:${i.functionalLimit})`).join('；') || '无';
    const blindSpots =
      st?.activeBlindSpots.map((b) => b.blindspotGuardrail || b.summary).join('；') || '无';
    const taboos = [
      ...char.negativeConstraints.behavioralTaboos,
      ...char.negativeConstraints.speechTaboos,
    ].join('；') || '无';

    return [
      `- ${char.name} (id=${char.id}):`,
      `  地点=${st?.locationDesc || st?.locationId || '未知'} | 衣着=${st?.attire || '未知'} | 伤势=${injuries}`,
      `  禁忌=${taboos} | 盲区=${blindSpots}`,
    ].join('\n');
  });

  const userParts: string[] = [];
  if (castSummaryLines.length > 0) {
    userParts.push(`<active_cast_snapshot>\n${castSummaryLines.join('\n')}\n</active_cast_snapshot>`);
  }
  if (existingLoreSummary?.trim()) {
    userParts.push(`<known_lore_brief>\n${escapeXmlContent(existingLoreSummary.trim())}\n</known_lore_brief>`);
  }
  userParts.push(`<author_plot_guidance>\n${escapeXmlContent(plotGuidance.trim())}\n</author_plot_guidance>`);
  userParts.push(`<generated_prose>\n${escapeXmlContent(generatedProse.trim())}\n</generated_prose>`);

  return [
    { role: 'system', content: ANALYZER_SYSTEM_PROMPT, layer: 'layer1' },
    { role: 'user', content: userParts.join('\n\n'), layer: 'layer4' },
  ];
}

const VALID_DELTA_KINDS = new Set<StateDeltaKind>([
  'LOCATION_CHANGE',
  'INJURY_ADDED',
  'INJURY_HEALED',
  'ATTIRE_OR_CONDITION_UPDATE',
  'INVENTORY_CHANGE',
  'RELATIONSHIP_DELTA',
  'SECRET_REVEALED',
  'IMPLICIT_FACT_FROM_GUIDANCE',
]);

const VALID_OOC_CATEGORIES = new Set<OocLintIssue['category']>([
  'NEGATIVE_TABOO_VIOLATION',
  'EPISTEMIC_LEAK',
  'PHYSICAL_CONTINUITY_ERROR',
  'VOICE_OR_ADDRESS_DRIFT',
  'OFFSTAGE_SPEECH',
]);

function extractFirstBalancedJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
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
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

function tryTolerantJsonParse(rawText: string): { parsed: Record<string, unknown> | null; warnings: string[] } {
  const warnings: string[] = [];

  // 1. Strip <think>...</think> blocks from reasoning models
  let cleaned = rawText.replace(/<think(?:\s+[^>]*)?>[\s\S]*?<\/think>/gi, '').trim();

  // 2. Unwrap markdown code fences if present
  const fenceMatch = cleaned.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  const attempt = (candidate: string): Record<string, unknown> | null => {
    try {
      const val: unknown = JSON.parse(candidate);
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        return val as Record<string, unknown>;
      }
    } catch {
      // fall through
    }
    return null;
  };

  // Direct parse
  let obj = attempt(cleaned);
  if (obj) return { parsed: obj, warnings };

  // Trailing comma cleanup
  const noTrailingCommas = cleaned.replace(/,\s*([}\]])/g, '$1');
  obj = attempt(noTrailingCommas);
  if (obj) {
    warnings.push('Recovered JSON by stripping trailing commas.');
    return { parsed: obj, warnings };
  }

  // Extract balanced `{ ... }` substring from noisy wrapper text
  const balanced = extractFirstBalancedJsonObject(cleaned);
  if (balanced) {
    obj = attempt(balanced) ?? attempt(balanced.replace(/,\s*([}\]])/g, '$1'));
    if (obj) {
      warnings.push('Recovered JSON object from surrounding commentary.');
      return { parsed: obj, warnings };
    }
  }

  warnings.push('Failed to parse valid JSON object from analyzer response.');
  return { parsed: null, warnings };
}

export interface ParsedPostTurnAnalysis {
  ok: boolean;
  result: PostTurnAnalysisResult;
  parseWarnings: string[];
}

/**
 * Fault-tolerant JSON parser & schema normalizer for the sidecar Post-Turn Analyzer.
 * Never throws on malformed LLM output; returns normalized `PostTurnAnalysisResult`
 * plus diagnostic `parseWarnings`.
 */
export function parsePostTurnAnalysisResponse(
  rawText: string,
  versionId: string,
  analyzerModel: string,
  analyzedAt = Date.now(),
): ParsedPostTurnAnalysis {
  const { parsed, warnings } = tryTolerantJsonParse(rawText);

  const emptyResult: PostTurnAnalysisResult = {
    versionId,
    analyzedAt,
    analyzerModel,
    deltas: [],
    oocIssues: [],
  };

  if (!parsed) {
    return {
      ok: false,
      result: emptyResult,
      parseWarnings: warnings,
    };
  }

  const deltas: StateDeltaItem[] = [];
  const rawDeltas = Array.isArray(parsed.deltas) ? parsed.deltas : [];
  rawDeltas.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      warnings.push(`Ignored non-object delta at index ${idx}.`);
      return;
    }
    const rec = item as Record<string, unknown>;
    const rawKind = String(rec.kind ?? '').trim() as StateDeltaKind;
    if (!VALID_DELTA_KINDS.has(rawKind)) {
      warnings.push(`Ignored delta[${idx}] with unknown kind "${rawKind}".`);
      return;
    }
    const summary = String(rec.summary ?? '').trim();
    const afterValue = String(rec.afterValue ?? '').trim();
    if (!summary && !afterValue) {
      warnings.push(`Ignored empty delta[${idx}].`);
      return;
    }

    const rawConf = typeof rec.confidence === 'number' && Number.isFinite(rec.confidence)
      ? rec.confidence
      : 0.8;

    deltas.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `delta_${versionId}_${idx + 1}`,
      kind: rawKind,
      targetCharId: typeof rec.targetCharId === 'string' && rec.targetCharId.trim()
        ? rec.targetCharId.trim()
        : undefined,
      relatedCharId: typeof rec.relatedCharId === 'string' && rec.relatedCharId.trim()
        ? rec.relatedCharId.trim()
        : undefined,
      summary: summary || afterValue,
      beforeValue: typeof rec.beforeValue === 'string' && rec.beforeValue.trim()
        ? rec.beforeValue.trim()
        : undefined,
      afterValue: afterValue || summary,
      evidenceQuote: typeof rec.evidenceQuote === 'string' ? rec.evidenceQuote.trim() : '',
      confidence: Math.min(1, Math.max(0, rawConf)),
      userDecision: 'pending',
    });
  });

  const oocIssues: OocLintIssue[] = [];
  const rawIssues = Array.isArray(parsed.oocIssues) ? parsed.oocIssues : [];
  rawIssues.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      warnings.push(`Ignored non-object oocIssue at index ${idx}.`);
      return;
    }
    const rec = item as Record<string, unknown>;
    const rawCategory = String(rec.category ?? '').trim() as OocLintIssue['category'];
    if (!VALID_OOC_CATEGORIES.has(rawCategory)) {
      warnings.push(`Ignored oocIssue[${idx}] with unknown category "${rawCategory}".`);
      return;
    }
    const originalText = String(rec.originalText ?? '').trim();
    const explanation = String(rec.explanation ?? '').trim();
    if (!originalText && !explanation) {
      warnings.push(`Ignored empty oocIssue[${idx}].`);
      return;
    }

    const severity: 'error' | 'warning' = rec.severity === 'error' ? 'error' : 'warning';

    oocIssues.push({
      issueId:
        typeof rec.issueId === 'string' && rec.issueId.trim()
          ? rec.issueId.trim()
          : `ooc_${versionId}_${idx + 1}`,
      sentenceIndex:
        typeof rec.sentenceIndex === 'number' && Number.isInteger(rec.sentenceIndex)
          ? rec.sentenceIndex
          : undefined,
      originalText: originalText || '(未提供原文片段)',
      category: rawCategory,
      severity,
      characterId:
        typeof rec.characterId === 'string' && rec.characterId.trim()
          ? rec.characterId.trim()
          : 'unknown',
      violatedRule: String(rec.violatedRule ?? rawCategory).trim(),
      explanation: explanation || String(rec.violatedRule ?? '').trim(),
      surgicalRewriteSuggestion:
        typeof rec.surgicalRewriteSuggestion === 'string' && rec.surgicalRewriteSuggestion.trim()
          ? rec.surgicalRewriteSuggestion.trim()
          : undefined,
    });
  });

  return {
    ok: true,
    result: {
      versionId,
      analyzedAt,
      analyzerModel,
      deltas,
      oocIssues,
    },
    parseWarnings: warnings,
  };
}
