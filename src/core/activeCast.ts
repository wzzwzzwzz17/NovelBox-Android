// ============================================================================
// NovelBox Core Engine — Deterministic Active Cast & Lorebook Recall,
// Scene Anchor Card Compiler (<= 150 tokens), and L1 Rule-Based OOC Lint
// (Dimension 6)
// ============================================================================

import type {
  CharacterDynamicState,
  LorebookEntry,
  OocLintIssue,
  StaticPersonaAnchor,
  TokenizerFamily,
} from './schema';
import { estimateTokens } from './wordCountEngine';

export type CastTier = 'TIER_0_FULL' | 'TIER_1_COMPACT' | 'TIER_2_MENTION_ONLY';

export type RecallSource =
  | 'P0_POV'
  | 'P0_PINNED'
  | 'P1_GUIDANCE'
  | 'P2_RECENT_PROSE'
  | 'P2_STICKY_TTL';

export interface ActiveCastMember {
  character: StaticPersonaAnchor;
  tier: CastTier;
  sources: RecallSource[];
  remainingTtl: number;
}

export interface ResolveActiveCastInput {
  characters: StaticPersonaAnchor[];
  lorebook: LorebookEntry[];
  plotGuidance: string;
  /** Most recent prose turns (engine uses at most the last 2 entries). */
  recentProseTurns: string[];
  /** Character names, aliases, or IDs explicitly pinned for this turn/scene. */
  pinnedCastNames?: string[];
  /** Character names, aliases, or IDs explicitly excluded/offstage. */
  unpinnedCastNames?: string[];
  /** POV character name, alias, or ID (e.g. "林默" or "第三人称限知:林默"). */
  povLock?: string;
  /** Sticky TTL map from the previous turn (characterId -> remaining absent turns, max 2). */
  previousActiveTtl?: Record<string, number>;
  maxLoreEntries?: number;
  maxLoreTokens?: number;
  tokenizerFamily?: TokenizerFamily;
  tphCalibration?: Partial<Record<TokenizerFamily, number>>;
}

export interface ActiveCastAndLoreResult {
  /** Deterministically sorted by character.id lexicographically. */
  activeCast: ActiveCastMember[];
  /** Deterministically sorted by entry.id lexicographically (after priority pruning). */
  activeLore: LorebookEntry[];
  /** IDs of characters explicitly excluded via P0 unpin. */
  excludedCharacterIds: string[];
  /** Resolved POV character if povLock matches a character card. */
  povCharacter?: StaticPersonaAnchor;
  /** Updated Sticky TTL map to carry into the next turn (TTL=2 for active matches). */
  nextActiveTtl: Record<string, number>;
}

const DEFAULT_STICKY_TTL = 2;

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExcludeRanges(text: string, patterns?: string[]): Array<[number, number]> {
  if (!patterns || patterns.length === 0 || !text) return [];
  const ranges: Array<[number, number]> = [];
  for (const rawPat of patterns) {
    if (!rawPat) continue;
    let re: RegExp;
    try {
      re = new RegExp(rawPat, 'gi');
    } catch {
      re = new RegExp(escapeRegExp(rawPat), 'gi');
    }
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      ranges.push([m.index, m.index + m[0].length]);
    }
  }
  return ranges;
}

function overlapsRange(start: number, end: number, ranges: Array<[number, number]>): boolean {
  for (const [rStart, rEnd] of ranges) {
    if (start < rEnd && end > rStart) {
      return true;
    }
  }
  return false;
}

/**
 * Matches a character's name or aliases in `text` while strictly honoring
 * `excludeAliasPatterns` (span-overlap suppression).
 */
export function matchCharacterInText(char: StaticPersonaAnchor, text: string): boolean {
  if (!text) return false;
  const excludeRanges = buildExcludeRanges(text, char.excludeAliasPatterns);

  const needles = [char.name, ...char.aliases]
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const needle of needles) {
    const isAsciiWord = /^[A-Za-z0-9_]+$/.test(needle);
    const re = isAsciiWord
      ? new RegExp(`\\b${escapeRegExp(needle)}\\b`, 'gi')
      : new RegExp(escapeRegExp(needle), 'gi');

    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      if (!overlapsRange(start, end, excludeRanges)) {
        return true;
      }
    }
  }

  return false;
}

function matchesCharacterQuery(char: StaticPersonaAnchor, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (char.id.toLowerCase() === q || char.name.toLowerCase() === q) return true;
  for (const alias of char.aliases) {
    if (alias.trim().toLowerCase() === q) return true;
  }
  return false;
}

function extractPovTargetName(povLock?: string): string {
  if (!povLock) return '';
  const trimmed = povLock.trim();
  const colonIdx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf('：'));
  return colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : trimmed;
}

function matchKeywordInCorpus(keyword: string, corpusLower: string): boolean {
  const trimmed = keyword.trim();
  if (!trimmed) return false;
  return corpusLower.includes(trimmed.toLowerCase());
}

const TIER_RANK: Record<CastTier, number> = {
  TIER_0_FULL: 0,
  TIER_1_COMPACT: 1,
  TIER_2_MENTION_ONLY: 2,
};

function upgradeTier(current: CastTier | undefined, next: CastTier): CastTier {
  if (!current) return next;
  return TIER_RANK[next] < TIER_RANK[current] ? next : current;
}

/**
 * Deterministic local recall engine for characters and Lorebook entries:
 * - P0: Pinned / POV / Hard Exclude
 * - P1: `plotGuidance` alias match respecting `excludeAliasPatterns`
 * - P2: Recent 2 turns prose + Sticky TTL=2 keep-alive
 * - P3: Lorebook primary + secondary (`AND`/`NOT`) matching + priority & token pruning
 * - Output sorted lexicographically by `id` for KV Cache stability
 */
export function resolveActiveCastAndLore(
  input: ResolveActiveCastInput,
): ActiveCastAndLoreResult {
  const {
    characters,
    lorebook,
    plotGuidance,
    recentProseTurns,
    pinnedCastNames = [],
    unpinnedCastNames = [],
    povLock,
    previousActiveTtl = {},
    maxLoreEntries = 6,
    maxLoreTokens = 1200,
    tokenizerFamily = 'deepseek_qwen',
    tphCalibration,
  } = input;

  const lastTwoProse = recentProseTurns.slice(-2).join('\n');
  const excludedIds = new Set<string>();
  const povTarget = extractPovTargetName(povLock);

  // P0 Hard Exclude first
  for (const char of characters) {
    if (unpinnedCastNames.some((q) => matchesCharacterQuery(char, q))) {
      excludedIds.add(char.id);
    }
  }

  let povCharacter: StaticPersonaAnchor | undefined;
  const activeMap = new Map<
    string,
    { character: StaticPersonaAnchor; tier: CastTier; sources: Set<RecallSource>; remainingTtl: number }
  >();
  const nextActiveTtl: Record<string, number> = {};

  const upsert = (
    char: StaticPersonaAnchor,
    tier: CastTier,
    source: RecallSource,
    ttl: number,
  ): void => {
    const existing = activeMap.get(char.id);
    if (existing) {
      existing.tier = upgradeTier(existing.tier, tier);
      existing.sources.add(source);
      existing.remainingTtl = Math.max(existing.remainingTtl, ttl);
    } else {
      activeMap.set(char.id, {
        character: char,
        tier,
        sources: new Set([source]),
        remainingTtl: ttl,
      });
    }
  };

  for (const char of characters) {
    if (excludedIds.has(char.id)) {
      continue;
    }

    // P0 POV
    const isPov =
      Boolean(povTarget) &&
      (matchesCharacterQuery(char, povTarget) ||
        (povLock ? matchesCharacterQuery(char, povLock) : false));
    if (isPov) {
      povCharacter = char;
      upsert(char, 'TIER_0_FULL', 'P0_POV', DEFAULT_STICKY_TTL);
    }

    // P0 Pinned
    const isPinned = pinnedCastNames.some((q) => matchesCharacterQuery(char, q));
    if (isPinned) {
      upsert(char, 'TIER_0_FULL', 'P0_PINNED', DEFAULT_STICKY_TTL);
    }

    // P1 plotGuidance alias match (respects excludeAliasPatterns)
    if (plotGuidance && matchCharacterInText(char, plotGuidance)) {
      const tier: CastTier = char.roleTier === 'minor' ? 'TIER_1_COMPACT' : 'TIER_0_FULL';
      upsert(char, tier, 'P1_GUIDANCE', DEFAULT_STICKY_TTL);
    }

    // P2 Recent 2 turns prose match
    if (lastTwoProse && matchCharacterInText(char, lastTwoProse)) {
      upsert(char, 'TIER_1_COMPACT', 'P2_RECENT_PROSE', DEFAULT_STICKY_TTL);
    }

    // P2 Sticky TTL keep-alive (only if not refreshed by P0/P1/P2 prose)
    const prevTtl = previousActiveTtl[char.id] ?? 0;
    if (!activeMap.has(char.id) && prevTtl > 0) {
      const decayed = prevTtl - 1;
      upsert(char, 'TIER_2_MENTION_ONLY', 'P2_STICKY_TTL', decayed);
    }
  }

  // Record nextActiveTtl (only keep positive TTL entries for next turn)
  for (const [id, item] of activeMap.entries()) {
    if (item.remainingTtl > 0) {
      nextActiveTtl[id] = item.remainingTtl;
    }
  }

  // Sort activeCast deterministically by id lexicographically
  const activeCast: ActiveCastMember[] = Array.from(activeMap.values())
    .sort((a, b) => compareCodePoint(a.character.id, b.character.id))
    .map((entry) => ({
      character: entry.character,
      tier: entry.tier,
      sources: Array.from(entry.sources),
      remainingTtl: entry.remainingTtl,
    }));

  // P3 Lorebook matching (Primary + Secondary AND/NOT) + Priority & Token Pruning
  const loreCorpusLower = `${plotGuidance}\n${lastTwoProse}`.toLowerCase();
  const matchedLore: LorebookEntry[] = [];

  for (const entry of lorebook) {
    if (!entry.enabled) continue;

    if (entry.alwaysActive) {
      matchedLore.push(entry);
      continue;
    }

    const primaryHit = entry.primaryKeys.some((k) => matchKeywordInCorpus(k, loreCorpusLower));
    if (!primaryHit) continue;

    const secKeys = entry.secondaryKeys?.filter((k) => k.trim().length > 0) ?? [];
    if (secKeys.length > 0) {
      const logic = entry.secondaryLogic ?? 'AND';
      const anySecHit = secKeys.some((k) => matchKeywordInCorpus(k, loreCorpusLower));
      if (logic === 'AND' && !anySecHit) continue;
      if (logic === 'NOT' && anySecHit) continue;
    }

    matchedLore.push(entry);
  }

  // Priority selection first (alwaysActive first, then highest priority, tie-break by id asc)
  const rankedLore = [...matchedLore].sort((a, b) => {
    if (Boolean(a.alwaysActive) !== Boolean(b.alwaysActive)) {
      return a.alwaysActive ? -1 : 1;
    }
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    return compareCodePoint(a.id, b.id);
  });

  const prunedLore: LorebookEntry[] = [];
  let loreTokenSum = 0;

  for (const entry of rankedLore) {
    if (prunedLore.length >= maxLoreEntries) break;
    const entryTokens = estimateTokens(
      `${entry.title}: ${entry.content}`,
      tokenizerFamily,
      tphCalibration,
    );
    if (prunedLore.length > 0 && loreTokenSum + entryTokens > maxLoreTokens) {
      continue;
    }
    prunedLore.push(entry);
    loreTokenSum += entryTokens;
  }

  // Final deterministic lexicographical sort by id for KV Cache stability
  prunedLore.sort((a, b) => compareCodePoint(a.id, b.id));

  const excludedCharacterIds = Array.from(excludedIds).sort(compareCodePoint);

  return {
    activeCast,
    activeLore: prunedLore,
    excludedCharacterIds,
    povCharacter,
    nextActiveTtl,
  };
}

export interface CompileSceneAnchorCardInput {
  povLabel?: string;
  povCharacter?: StaticPersonaAnchor;
  activeCast: ActiveCastMember[];
  dynamicStates: Record<string, CharacterDynamicState>;
  excludedCharacters?: StaticPersonaAnchor[];
  tokenizerFamily?: TokenizerFamily;
  tphCalibration?: Partial<Record<TokenizerFamily, number>>;
  /** Hard cap cannot exceed 150 tokens. */
  maxTokens?: number;
}

export interface CompiledSceneAnchorCard {
  xml: string;
  estimatedTokens: number;
  truncated: boolean;
}

/**
 * Compiles Slot 4B `<scene_anchor_card>` with a HARD ceiling of `<= 150 tokens`.
 * Contains POV lock, offstage prohibition, physical injury hard limits,
 * high-arousal guardrails, and epistemic blindspot redlines.
 */
export function compileSceneAnchorCard(
  input: CompileSceneAnchorCardInput,
): CompiledSceneAnchorCard {
  const {
    povLabel,
    povCharacter,
    activeCast,
    dynamicStates,
    excludedCharacters = [],
    tokenizerFamily = 'deepseek_qwen',
    tphCalibration,
  } = input;

  const hardLimit = Math.min(150, Math.max(40, input.maxTokens ?? 150));

  interface PrioritizedLine {
    priority: number; // Lower number = higher priority (kept longer)
    text: string;
  }

  const lines: PrioritizedLine[] = [];

  // 1. POV Lock (Highest priority)
  if (povCharacter) {
    lines.push({
      priority: 1,
      text: `视角锁：限知于【${povCharacter.name}】，禁止描写他人未说出口的内心与视野外事件。`,
    });
  } else if (povLabel) {
    lines.push({
      priority: 1,
      text: `视角锁：${povLabel}，严禁越权全知视角。`,
    });
  }

  // 2. Offstage Characters Hard Ban
  if (excludedCharacters.length > 0) {
    const names = [...excludedCharacters]
      .sort((a, b) => compareCodePoint(a.id, b.id))
      .map((c) => c.name)
      .join('、');
    lines.push({
      priority: 2,
      text: `离场禁言：${names}当前不在场，严禁出现或发言。`,
    });
  }

  // 3. Physical Injuries Hard Limits
  const injurySnippets: string[] = [];
  for (const member of activeCast) {
    const st = dynamicStates[member.character.id];
    if (!st || !st.injuries || st.injuries.length === 0) continue;
    for (const inj of st.injuries) {
      injurySnippets.push(`${member.character.name}(${inj.part}/${inj.severity}:${inj.functionalLimit})`);
    }
  }
  if (injurySnippets.length > 0) {
    lines.push({
      priority: 3,
      text: `伤势硬限制：${injurySnippets.join('；')}`,
    });
  }

  // 4. High-Arousal Guardrails (arousalLevel >= 3)
  const guardrailSnippets: string[] = [];
  for (const member of activeCast) {
    const st = dynamicStates[member.character.id];
    const guardrail = member.character.negativeConstraints.highArousalGuardrail?.trim();
    if (st && st.arousalLevel >= 3 && guardrail) {
      guardrailSnippets.push(`${member.character.name}(唤醒${st.arousalLevel}):${guardrail}`);
    }
  }
  if (guardrailSnippets.length > 0) {
    lines.push({
      priority: 4,
      text: `高唤醒护栏：${guardrailSnippets.join('；')}`,
    });
  }

  // 5. Epistemic Blindspots Redline
  const blindspotSnippets: string[] = [];
  for (const member of activeCast) {
    const st = dynamicStates[member.character.id];
    if (!st || !st.activeBlindSpots || st.activeBlindSpots.length === 0) continue;
    for (const bs of st.activeBlindSpots) {
      const rule = bs.blindspotGuardrail?.trim() || bs.summary.trim();
      if (rule) {
        blindspotSnippets.push(`${member.character.name}未知[${rule}]`);
      }
    }
  }
  if (blindspotSnippets.length > 0) {
    lines.push({
      priority: 5,
      text: `信息差盲区：${blindspotSnippets.join('；')}`,
    });
  }

  // If no special constraints exist, provide a minimal anchor
  if (lines.length === 0) {
    const activeNames = activeCast.map((m) => m.character.name).join('、') || '当前场景角色';
    lines.push({
      priority: 1,
      text: `在场锚点：${activeNames}；保持人设一致性与物理连续性。`,
    });
  }

  const wrap = (bodyLines: string[]): string =>
    `<scene_anchor_card>\n${bodyLines.join('\n')}\n</scene_anchor_card>`;

  let selected = [...lines];
  let truncated = false;
  let xml = wrap(selected.map((l) => l.text));
  let est = estimateTokens(xml, tokenizerFamily, tphCalibration);

  // Step 1: Drop lowest-priority lines if over budget (keeping at least 1 line)
  while (est > hardLimit && selected.length > 1) {
    truncated = true;
    // Drop the last item (highest priority number = lowest importance)
    selected.pop();
    xml = wrap(selected.map((l) => l.text));
    est = estimateTokens(xml, tokenizerFamily, tphCalibration);
  }

  // Step 2: If still over budget, trim remaining line(s) from the end cleanly
  while (est > hardLimit && selected.length > 0) {
    truncated = true;
    const lastIdx = selected.length - 1;
    const currentText = selected[lastIdx].text;
    if (currentText.length <= 8) {
      if (selected.length > 1) {
        selected.pop();
      } else {
        selected[0] = { priority: 1, text: currentText.slice(0, Math.max(1, currentText.length - 2)) };
      }
    } else {
      const cutLen = Math.max(6, Math.floor(currentText.length * 0.85));
      selected[lastIdx] = {
        priority: selected[lastIdx].priority,
        text: `${currentText.slice(0, cutLen - 1)}…`,
      };
    }
    xml = wrap(selected.map((l) => l.text));
    est = estimateTokens(xml, tokenizerFamily, tphCalibration);
    if (selected.length === 1 && selected[0].text.length <= 2) {
      break;
    }
  }

  return {
    xml,
    estimatedTokens: est,
    truncated,
  };
}

/**
 * Default Chinese web-fiction AI cliché blacklist for L1 rule-based linting.
 */
export const DEFAULT_AI_CLICHE_BLACKLIST: string[] = [
  '嘴角勾起一抹不易察觉的弧度',
  '嘴角微微上扬',
  '眼底闪过一丝复杂',
  '眼神中闪过一丝不易察觉',
  '空气仿佛凝固了',
  '空气瞬间凝固',
  '三分凉薄三分讥笑',
  '扇形统计图',
  '倒吸一口凉气',
  '恐怖如斯',
];

export interface RuleBasedOocLintInput {
  prose: string;
  activeCast: StaticPersonaAnchor[];
  allCharacters: StaticPersonaAnchor[];
  excludedCharacterIds?: string[];
  bannedWords?: string[];
  aiClicheBlacklist?: string[];
  sceneContext?: 'public' | 'private' | 'hostile';
}

interface IndexedSentence {
  index: number;
  text: string;
}

function splitSentences(prose: string): IndexedSentence[] {
  const parts = prose
    .split(/(?<=[。！？!?])(?![”’」』"])|(?<=[。！？!?][”’」』"])|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.map((text, index) => ({ index, text }));
}

function extractQuotedDialogue(sentence: string): string[] {
  const results: string[] = [];
  const re = /[“「『"]([^”」』"]+)[”」』"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    if (m[1]) results.push(m[1]);
  }
  return results;
}

function isCharacterSpeakingInSentence(char: StaticPersonaAnchor, sentence: string): boolean {
  const dialogues = extractQuotedDialogue(sentence);
  if (dialogues.length === 0) return false;

  const needles = [char.name, ...char.aliases].filter((s) => s.trim().length > 0);
  const verbs = '说|道|问|冷笑|轻笑|低声|开口|喊|叫|叹|回道|答道|喝道|嘲讽|喃喃|补了一句|打断|追问|应声';

  for (const name of needles) {
    const escaped = escapeRegExp(name);
    // Pattern A: Speaker before quote, e.g. "沈砚冷笑道：“..."
    const beforeRe = new RegExp(`${escaped}[^。！？\\n“「『"]{0,14}(?:${verbs})?[：:]?\\s*[“「『"]`);
    // Pattern B: Speaker after closing quote, e.g. "……”沈砚道。
    const afterRe = new RegExp(`[”」』"][^。！？\\n]{0,8}${escaped}[^。！？\\n]{0,6}(?:${verbs})`);
    if (beforeRe.test(sentence) || afterRe.test(sentence)) {
      return true;
    }
  }
  return false;
}

/**
 * L1 zero-cost deterministic OOC rule-based lint:
 * 1. Detects offstage/excluded characters speaking (`OFFSTAGE_SPEECH`)
 * 2. Detects speech taboos, author banned words, and AI clichés (`NEGATIVE_TABOO_VIOLATION`)
 * 3. Detects Address Matrix boundary violations (`VOICE_OR_ADDRESS_DRIFT`)
 */
export function runRuleBasedOocLint(input: RuleBasedOocLintInput): OocLintIssue[] {
  const {
    prose,
    activeCast,
    allCharacters,
    excludedCharacterIds = [],
    bannedWords = [],
    aiClicheBlacklist = DEFAULT_AI_CLICHE_BLACKLIST,
    sceneContext = 'public',
  } = input;

  if (!prose.trim()) return [];

  const issues: OocLintIssue[] = [];
  let issueSeq = 0;
  const nextId = (prefix: string): string => `${prefix}_${++issueSeq}`;

  const sentences = splitSentences(prose);
  const charById = new Map<string, StaticPersonaAnchor>();
  for (const c of allCharacters) {
    charById.set(c.id, c);
  }
  for (const c of activeCast) {
    charById.set(c.id, c);
  }

  // 1. Offstage / Excluded Character Speech Detection
  const excludedSet = new Set(excludedCharacterIds);
  const offstageChars = allCharacters.filter((c) => excludedSet.has(c.id));

  for (const sent of sentences) {
    for (const offChar of offstageChars) {
      if (isCharacterSpeakingInSentence(offChar, sent.text)) {
        issues.push({
          issueId: nextId('offstage'),
          sentenceIndex: sent.index,
          originalText: sent.text,
          category: 'OFFSTAGE_SPEECH',
          severity: 'error',
          characterId: offChar.id,
          violatedRule: `角色「${offChar.name}」已标记退场/离场`,
          explanation: `离场角色「${offChar.name}」在当前正文片段中意外开口发言。`,
          surgicalRewriteSuggestion: `删除「${offChar.name}」的台词，或改由在场角色接话。`,
        });
      }
    }
  }

  // 2. User Banned Words (`【禁词:...】`) & AI Cliché Blacklist
  const uniqueBanned = Array.from(new Set(bannedWords.map((w) => w.trim()).filter(Boolean)));
  const uniqueCliches = Array.from(
    new Set(aiClicheBlacklist.map((w) => w.trim()).filter((w) => w && !uniqueBanned.includes(w))),
  );

  for (const sent of sentences) {
    for (const word of uniqueBanned) {
      if (sent.text.includes(word)) {
        issues.push({
          issueId: nextId('ban'),
          sentenceIndex: sent.index,
          originalText: sent.text,
          category: 'NEGATIVE_TABOO_VIOLATION',
          severity: 'error',
          characterId: 'global',
          violatedRule: `作者禁词：${word}`,
          explanation: `正文中命中了本轮/本场景禁用词「${word}」。`,
          surgicalRewriteSuggestion: `请将「${word}」替换为具象动作或符合文风的表达。`,
        });
      }
    }

    for (const cliche of uniqueCliches) {
      if (sent.text.includes(cliche)) {
        issues.push({
          issueId: nextId('cliche'),
          sentenceIndex: sent.index,
          originalText: sent.text,
          category: 'NEGATIVE_TABOO_VIOLATION',
          severity: 'warning',
          characterId: 'global',
          violatedRule: `AI 套话黑名单：${cliche}`,
          explanation: `检测到高频 AI 模板化描写「${cliche}」。`,
          surgicalRewriteSuggestion: `删去「${cliche}」，改用符合角色习惯的细节描写。`,
        });
      }
    }
  }

  // 3. Character Speech Taboos & Address Matrix Violations
  for (const sent of sentences) {
    const dialogues = extractQuotedDialogue(sent.text);
    if (dialogues.length === 0) continue;
    const joinedDialogue = dialogues.join(' ');

    for (const speaker of activeCast) {
      if (!isCharacterSpeakingInSentence(speaker, sent.text)) continue;

      // 3a. Speech taboos
      for (const taboo of speaker.negativeConstraints.speechTaboos) {
        const cleanTaboo = taboo.trim();
        if (cleanTaboo && joinedDialogue.includes(cleanTaboo)) {
          issues.push({
            issueId: nextId('taboo'),
            sentenceIndex: sent.index,
            originalText: sent.text,
            category: 'NEGATIVE_TABOO_VIOLATION',
            severity: 'error',
            characterId: speaker.id,
            violatedRule: `${speaker.name} 口癖/言语禁忌：${cleanTaboo}`,
            explanation: `角色「${speaker.name}」在台词中说出了禁忌用语「${cleanTaboo}」。`,
            surgicalRewriteSuggestion: `改写「${speaker.name}」此句台词，移除「${cleanTaboo}」。`,
          });
        }
      }

      // 3b. Address Matrix validation
      const matrix = speaker.voiceFingerprint.addressMatrix;
      for (const [targetKey, addrEntry] of Object.entries(matrix)) {
        const targetChar =
          charById.get(targetKey) ??
          allCharacters.find((c) => c.name === targetKey || c.id === targetKey);

        const expectedAddress =
          sceneContext === 'hostile'
            ? addrEntry.hostile || addrEntry.public
            : sceneContext === 'private'
              ? addrEntry.private
              : addrEntry.public;

        // Check wrong-register address usage (e.g. using private pet-name in public)
        const disallowedCandidates: Array<{ term: string; reason: string }> = [];

        if (sceneContext === 'public') {
          if (addrEntry.private && addrEntry.private !== addrEntry.public) {
            disallowedCandidates.push({
              term: addrEntry.private,
              reason: `公开场合误用私下称呼「${addrEntry.private}」（应使用「${addrEntry.public}」）`,
            });
          }
          if (addrEntry.hostile && addrEntry.hostile !== addrEntry.public) {
            disallowedCandidates.push({
              term: addrEntry.hostile,
              reason: `公开场合误用敌对称呼「${addrEntry.hostile}」（应使用「${addrEntry.public}」）`,
            });
          }
        } else if (sceneContext === 'private') {
          if (addrEntry.hostile && addrEntry.hostile !== addrEntry.private) {
            disallowedCandidates.push({
              term: addrEntry.hostile,
              reason: `私下场合误用敌对称呼「${addrEntry.hostile}」（应使用「${addrEntry.private}」）`,
            });
          }
        } else if (sceneContext === 'hostile') {
          if (addrEntry.private && addrEntry.private !== expectedAddress) {
            disallowedCandidates.push({
              term: addrEntry.private,
              reason: `敌对场合误用私下称呼「${addrEntry.private}」（应使用「${expectedAddress}」）`,
            });
          }
        }

        // Also flag calling raw full name when ALL matrix forms differ from target's raw name
        if (
          targetChar &&
          targetChar.name !== addrEntry.public &&
          targetChar.name !== addrEntry.private &&
          targetChar.name !== addrEntry.hostile
        ) {
          disallowedCandidates.push({
            term: targetChar.name,
            reason: `直呼对方大名「${targetChar.name}」，违反称呼矩阵（当前场合应称「${expectedAddress}」）`,
          });
        }

        for (const item of disallowedCandidates) {
          const term = item.term.trim();
          if (term && term !== expectedAddress && joinedDialogue.includes(term)) {
            issues.push({
              issueId: nextId('addr'),
              sentenceIndex: sent.index,
              originalText: sent.text,
              category: 'VOICE_OR_ADDRESS_DRIFT',
              severity: 'warning',
              characterId: speaker.id,
              violatedRule: `称呼矩阵越界：${speaker.name} -> ${targetChar?.name ?? targetKey}`,
              explanation: `角色「${speaker.name}」${item.reason}。`,
              surgicalRewriteSuggestion: `将台词中的「${term}」替换为「${expectedAddress}」。`,
            });
          }
        }
      }
    }
  }

  return issues;
}
