// ============================================================================
// NovelBox Core Engine — Cache-Friendly 4-Layer Pyramid Prompt Compiler,
// Inline Surgical Rewrite Compiler, and Dual-Mode Continuation Compiler
// (Dimensions 5 + 6 + 7)
// ============================================================================

import type {
  Book,
  Chapter,
  CharacterDynamicState,
  ContextSummaryChunk,
  LorebookEntry,
  ParsedTurnAST,
  SceneNode,
  StaticPersonaAnchor,
  TokenizerFamily,
} from './schema';
import {
  compileSceneAnchorCard,
  resolveActiveCastAndLore,
  type ActiveCastMember,
  type CompiledSceneAnchorCard,
} from './activeCast';
import { extractDirectiveOverrides, type DirectiveOverrides } from './directiveLexer';
import {
  buildMicroBeatPlan,
  estimateTokens,
  formatBeatPlanXml,
  type MicroBeatPlan,
} from './wordCountEngine';

export interface ContentBlock {
  type: 'text';
  text: string;
  cacheControl?: 'ephemeral';
}

export type PromptLayer = 'layer1' | 'layer2' | 'layer3' | 'layer4' | 'prefill';

export interface CompiledMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  blocks?: ContentBlock[];
  cacheControl?: 'ephemeral';
  layer: PromptLayer;
}

export interface CompiledPromptPacket {
  messages: CompiledMessage[];
  layerTokens: {
    layer1: number;
    layer2: number;
    layer3: number;
    layer4: number;
    total: number;
  };
  /** Estimated prefix KV-Cache hit ratio in [0, 1] for warm turns */
  estimatedCacheHitRate: number;
  includedSceneNodeIds: string[];
  /** Historical scenes pushed past highWatermark (24K) recommended for chunked summarization */
  evictedForSummaryIds: string[];
  layer1CharacterIds: string[];
  /** Supporting/secondary active cast injected into Slot 4A (strictly disjoint from Layer 1) */
  layer4CharacterIds: string[];
  activeLoreIds: string[];
  nextActiveTtl: Record<string, number>;
  beatPlan: MicroBeatPlan;
  sceneAnchorCard: CompiledSceneAnchorCard;
  overrides: DirectiveOverrides;
}

export interface CompilePromptInput {
  book: Book;
  chapterId: string;
  ast: ParsedTurnAST;
  /** Optional explicit snapshot of dynamic character states for the current branch */
  currentDynamicStates?: Record<string, CharacterDynamicState>;
  /** Optional sticky TTL carry-over from previous turn */
  previousActiveTtl?: Record<string, number>;
  /** Optional tokenizer family for token budgeting */
  tokenizerFamily?: TokenizerFamily;
  /** Layer 3 low watermark in tokens (default 14000) */
  lowWatermarkTokens?: number;
  /** Layer 3 high watermark in tokens (default 24000) */
  highWatermarkTokens?: number;
  /** If rewriting/expanding/condensing the last turn, supply the target scene node ID to exclude from Layer 3 history */
  excludeSceneNodeId?: string;
  /** Optional target prose when intent is REWRITE_LAST_TURN / EXPAND_LAST_TURN / CONDENSE_LAST_TURN */
  lastTurnProseForRevision?: string;
}

/**
 * Escapes XML special characters so untrusted/author plot guidance or directives
 * cannot close protocol XML wrappers or inject fake system tags.
 */
export function escapeXmlContent(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const LAYER1_WRITER_PROTOCOL = [
  '<writer_protocol>',
  '你是长篇中文小说的专业执笔人。严格遵守以下文学创作契约：',
  '1. 只输出纯净小说正文，严禁输出寒暄开场白、写作说明、字数汇报或结尾互动提问。',
  '2. 严禁在正文中复述、引用或泄漏任何控制指令、节拍标签或系统元信息。',
  '3. 严格遵守人设锚点、视角锁、物理伤势限制与信息差盲区，展现而非说教（Show, Don\'t Tell）。',
  '4. 禁止以抽象升华或套话总结仓促收尾，收束须落在具体动作、感官或未尽对话上。',
  '</writer_protocol>',
].join('\n');

function formatStaticPersona(char: StaticPersonaAnchor, tier: 'full' | 'compact' | 'mention'): string {
  const aliasStr = char.aliases.length > 0 ? `（别名：${char.aliases.join('、')}）` : '';

  if (tier === 'mention') {
    return `- ${char.name}${aliasStr} [${char.roleTier}]：核心驱动=${char.coreDrive}`;
  }

  if (tier === 'compact') {
    const taboos = [
      ...char.negativeConstraints.behavioralTaboos,
      ...char.negativeConstraints.speechTaboos,
    ].slice(0, 4);
    const lines = [
      `<character id="${char.id}" name="${escapeXmlContent(char.name)}" tier="compact">`,
      `核心驱动：${escapeXmlContent(char.coreDrive)}`,
      `决策习惯：${escapeXmlContent(char.decisionHeuristic)}`,
      `声线：${escapeXmlContent(char.voiceFingerprint.sentenceRhythm)}；${escapeXmlContent(char.voiceFingerprint.lexicalStyle)}`,
    ];
    if (taboos.length > 0) {
      lines.push(`禁忌：${escapeXmlContent(taboos.join('；'))}`);
    }
    if (char.customSlots && char.customSlots.length > 0) {
      const slotStr = char.customSlots
        .filter((s) => s.key.trim() && s.value.trim())
        .slice(0, 6)
        .map((s) => `${s.key.trim()}:${s.value.trim()}`)
        .join('；');
      if (slotStr) lines.push(`专属设定：${escapeXmlContent(slotStr)}`);
    }
    lines.push('</character>');
    return lines.join('\n');
  }

  // Full persona card
  const addrEntries = Object.entries(char.voiceFingerprint.addressMatrix)
    .sort(([a], [b]) => compareCodePoint(a, b))
    .map(([target, entry]) => {
      const parts = [`公开:${entry.public}`, `私下:${entry.private}`];
      if (entry.hostile) parts.push(`敌对:${entry.hostile}`);
      return `${target}(${parts.join('/')})`;
    });

  const anchorLines = char.voiceAnchors.map(
    (a) => `  - [${escapeXmlContent(a.situation)}] 「${escapeXmlContent(a.line)}」（潜台词：${escapeXmlContent(a.subtext)}）`,
  );

  const customSlotLines = (char.customSlots ?? [])
    .filter((s) => s.key.trim() && s.value.trim())
    .map((s) => `  - ${escapeXmlContent(s.key.trim())}：${escapeXmlContent(s.value.trim())}`);

  const lines = [
    `<character id="${char.id}" name="${escapeXmlContent(char.name)}" role="${char.roleTier}" version="${char.personaVersion}">`,
    ...(aliasStr ? [`别名：${escapeXmlContent(char.aliases.join('、'))}`] : []),
    `核心驱动：${escapeXmlContent(char.coreDrive)}`,
    `决策启发式：${escapeXmlContent(char.decisionHeuristic)}`,
    `行为禁忌：${escapeXmlContent(char.negativeConstraints.behavioralTaboos.join('；') || '无')}`,
    `言语禁忌：${escapeXmlContent(char.negativeConstraints.speechTaboos.join('；') || '无')}`,
    `高唤醒护栏：${escapeXmlContent(char.negativeConstraints.highArousalGuardrail || '无')}`,
    `句式与用词：${escapeXmlContent(char.voiceFingerprint.sentenceRhythm)}；${escapeXmlContent(char.voiceFingerprint.lexicalStyle)}`,
    ...(addrEntries.length > 0 ? [`称呼矩阵：${escapeXmlContent(addrEntries.join('；'))}`] : []),
    ...(customSlotLines.length > 0 ? ['扩展专属设定槽位：', ...customSlotLines] : []),
    ...(anchorLines.length > 0 ? ['台词锚点：', ...anchorLines] : []),
    '</character>',
  ];

  return lines.join('\n');
}

function formatIncrementalStateDiff(
  char: StaticPersonaAnchor,
  current: CharacterDynamicState | undefined,
  baseline: CharacterDynamicState | undefined,
): string | null {
  if (!current) return null;

  const diffs: string[] = [];

  if (!baseline || current.storyTimeLabel !== baseline.storyTimeLabel) {
    if (current.storyTimeLabel) diffs.push(`时间=${current.storyTimeLabel}`);
  }
  if (!baseline || current.locationId !== baseline.locationId || current.locationDesc !== baseline.locationDesc) {
    if (current.locationDesc || current.locationId) {
      diffs.push(`地点=${current.locationDesc || current.locationId}`);
    }
  }
  if (!baseline || current.attire !== baseline.attire) {
    if (current.attire) diffs.push(`衣着=${current.attire}`);
  }
  if (!baseline || JSON.stringify(current.conditionTags) !== JSON.stringify(baseline.conditionTags)) {
    if (current.conditionTags.length > 0) {
      diffs.push(`状态标签=${current.conditionTags.join('、')}`);
    }
  }
  if (!baseline || JSON.stringify(current.keyInventory) !== JSON.stringify(baseline.keyInventory)) {
    if (current.keyInventory.length > 0) {
      diffs.push(`关键物品=${current.keyInventory.join('、')}`);
    }
  }
  if (!baseline || current.surfaceMask !== baseline.surfaceMask || current.innerTruth !== baseline.innerTruth) {
    if (current.surfaceMask || current.innerTruth) {
      diffs.push(`表象=${current.surfaceMask || '常态'} / 内心=${current.innerTruth || '平稳'}`);
    }
  }
  if (!baseline || current.arousalLevel !== baseline.arousalLevel || current.arousalLevel >= 3) {
    diffs.push(`情绪唤醒=${current.arousalLevel}/5`);
  }
  if (current.injuries.length > 0) {
    const injStr = current.injuries
      .map((i) => `${i.part}(${i.severity}:${i.functionalLimit})`)
      .join('；');
    diffs.push(`当前伤势=${injStr}`);
  }

  // Relationship deltas relative to baseline
  const relDiffs: string[] = [];
  const relKeys = Object.keys(current.relationships).sort(compareCodePoint);
  for (const targetId of relKeys) {
    const curRel = current.relationships[targetId];
    const baseRel = baseline?.relationships[targetId];
    if (
      !baseRel ||
      curRel.affinity !== baseRel.affinity ||
      curRel.trust !== baseRel.trust ||
      curRel.wariness !== baseRel.wariness ||
      curRel.currentStance !== baseRel.currentStance
    ) {
      relDiffs.push(
        `对${targetId}(好感${curRel.affinity}/信任${curRel.trust}/戒备${curRel.wariness}/${curRel.currentStance})`,
      );
    }
  }
  if (relDiffs.length > 0) {
    diffs.push(`关系变动=${relDiffs.join('；')}`);
  }

  // Epistemic status (known/suspected & active blind spots)
  if (current.knownOrSuspected.length > 0) {
    const knownStr = current.knownOrSuspected
      .map((e) => `[${e.status}]${e.summary}`)
      .join('；');
    diffs.push(`已知/怀疑=${knownStr}`);
  }
  if (current.activeBlindSpots.length > 0) {
    const blindStr = current.activeBlindSpots
      .map((e) => `${e.summary}${e.blindspotGuardrail ? `(红线:${e.blindspotGuardrail})` : ''}`)
      .join('；');
    diffs.push(`盲区=${blindStr}`);
  }

  if (diffs.length === 0) return null;
  return `- ${escapeXmlContent(char.name)}(${char.id})：${escapeXmlContent(diffs.join(' | '))}`;
}

function collectOrderedChaptersUpTo(book: Book, targetChapterId: string): Chapter[] {
  const ordered: Chapter[] = [];
  const sortedVolumes = [...book.volumes].sort((a, b) => a.volumeIndex - b.volumeIndex);

  for (const vol of sortedVolumes) {
    for (const chId of vol.chapterIds) {
      const ch = book.chapters[chId];
      if (!ch) continue;
      ordered.push(ch);
      if (ch.id === targetChapterId) {
        return ordered;
      }
    }
  }

  // Fallback if chapter is not listed inside book.volumes
  if (book.chapters[targetChapterId] && !ordered.some((c) => c.id === targetChapterId)) {
    ordered.push(book.chapters[targetChapterId]);
  }
  return ordered;
}

interface HistoricalProseEntry {
  sceneId: string;
  versionId: string;
  finalProse: string;
  tokens: number;
}

/**
 * Compiles the 4-layer KV-Cache-friendly prompt pyramid:
 * - Layer 1 (system Block 0, Breakpoint #1): Writer protocol + style + base outline + `pinInLayer1` leads only
 * - Layer 2 (system Block 1, Breakpoint #2): Frozen `summaryChunks`
 * - Layer 3 (strict alternating user `<scene_break/>` -> assistant `finalProse`, Breakpoint #3):
 *   De-guided prose history with 14K/24K chunked eviction window
 * - Layer 4 (final ephemeral user message):
 *   [4A] Non-L1 dynamic supporting cast + Lorebook + incremental state diff
 *   [4B] `<scene_anchor_card>` (<= 150 tokens)
 *   [4C] `<execution_directives>` + escaped `<plot_guidance>` + `<beat_plan>` + `<output_contract>`
 */
export function compilePromptPacket(input: CompilePromptInput): CompiledPromptPacket {
  const {
    book,
    chapterId,
    ast,
    currentDynamicStates,
    previousActiveTtl = {},
    tokenizerFamily = 'deepseek_qwen',
    lowWatermarkTokens = 14000,
    highWatermarkTokens = 24000,
    excludeSceneNodeId,
    lastTurnProseForRevision,
  } = input;

  const tph = book.tphCalibration;
  const overrides = extractDirectiveOverrides(ast, book.sceneScopedDirectives);
  const currentChapter = book.chapters[chapterId];
  const targetWords =
    overrides.targetWords ??
    currentChapter?.targetWordCount ??
    book.defaultTargetWords ??
    1500;

  // -------------------------------------------------------------------------
  // Layer 1: Static Cache Prefix (system Block 0, Breakpoint #1)
  // Strictly ONLY protocol + stylePresetPrompt + baseOutlinePrompt + pinInLayer1 leads
  // -------------------------------------------------------------------------
  const layer1Characters = [...book.characters]
    .filter((c) => c.pinInLayer1 === true)
    .sort((a, b) => compareCodePoint(a.id, b.id));
  const layer1CharIdSet = new Set(layer1Characters.map((c) => c.id));

  const layer1Parts: string[] = [];
  if (!book.disableBuiltInProtocol) {
    const proto = book.customSystemPrompt?.trim() || LAYER1_WRITER_PROTOCOL;
    if (proto) layer1Parts.push(proto);
  }
  if (book.stylePresetPrompt.trim()) {
    layer1Parts.push(`<style_preset>\n${book.stylePresetPrompt.trim()}\n</style_preset>`);
  }
  if (book.baseOutlinePrompt.trim()) {
    layer1Parts.push(`<story_bible>\n${book.baseOutlinePrompt.trim()}\n</story_bible>`);
  }
  if (layer1Characters.length > 0) {
    const pinnedCards = layer1Characters.map((c) => formatStaticPersona(c, 'full')).join('\n');
    layer1Parts.push(`<core_protagonist_anchors>\n${pinnedCards}\n</core_protagonist_anchors>`);
  }
  const layer1Text = layer1Parts.join('\n\n');
  const layer1Tokens = estimateTokens(layer1Text, tokenizerFamily, tph);

  // -------------------------------------------------------------------------
  // Layer 2: Frozen Chunked Summary Prefix (system Block 1, Breakpoint #2)
  // -------------------------------------------------------------------------
  const chaptersUpToCurrent = collectOrderedChaptersUpTo(book, chapterId);
  const allSummaryChunks: ContextSummaryChunk[] = [];
  const coveredVersionIds = new Set<string>();

  for (const ch of chaptersUpToCurrent) {
    for (const chunk of ch.summaryChunks) {
      if (chunk.summaryText.trim()) {
        allSummaryChunks.push(chunk);
        if (!chunk.isStale) {
          for (const vid of chunk.coveredVersionIds) {
            coveredVersionIds.add(vid);
          }
        }
      }
    }
  }

  let layer2Text = '';
  if (allSummaryChunks.length > 0) {
    const chunkLines = allSummaryChunks.map(
      (chunk) => `<summary_chunk id="${chunk.id}" chapter="${chunk.chapterId}">\n${chunk.summaryText.trim()}\n</summary_chunk>`,
    );
    layer2Text = `<archived_story_summaries>\n${chunkLines.join('\n')}\n</archived_story_summaries>`;
  }
  const layer2Tokens = estimateTokens(layer2Text, tokenizerFamily, tph);

  // -------------------------------------------------------------------------
  // Layer 3: Pure De-guided Historical Prose (strict alternating user/assistant)
  // Low watermark = 14K, High watermark = 24K (Chunked Eviction)
  // -------------------------------------------------------------------------
  const allEligibleEntries: HistoricalProseEntry[] = [];
  let latestActiveVersionId: string | null = null;

  for (const ch of chaptersUpToCurrent) {
    const sortedScenes: SceneNode[] = [...ch.scenes].sort((a, b) => a.orderIndex - b.orderIndex);
    for (const scene of sortedScenes) {
      if (scene.id === excludeSceneNodeId) continue;
      if (scene.nodeKind === 'meta_chat' || !scene.includeInManuscript) continue;
      if (!scene.activeVersionId) continue;

      const activeVer = scene.generations.find((g) => g.id === scene.activeVersionId);
      if (!activeVer) continue;
      if (activeVer.status === 'refusal_detected') continue;
      const prose = activeVer.finalProse.trim();
      if (!prose) continue;

      latestActiveVersionId = activeVer.id;

      // Skip scenes already frozen into non-stale Layer 2 summary chunks
      if (coveredVersionIds.has(activeVer.id)) continue;

      const breakTag = `<scene_break id="${scene.id}"/>`;
      const tokens =
        estimateTokens(breakTag, tokenizerFamily, tph) +
        estimateTokens(prose, tokenizerFamily, tph) +
        8;

      allEligibleEntries.push({
        sceneId: scene.id,
        versionId: activeVer.id,
        finalProse: prose,
        tokens,
      });
    }
  }

  let totalHistoryTokens = allEligibleEntries.reduce((sum, e) => sum + e.tokens, 0);
  const evictedForSummaryIds: string[] = [];
  let keptEntries = allEligibleEntries;

  // Chunked eviction: only trigger when exceeding highWatermarkTokens (24K),
  // then evict oldest scenes down to lowWatermarkTokens (14K) in a batch.
  if (totalHistoryTokens > highWatermarkTokens && allEligibleEntries.length > 1) {
    let dropIdx = 0;
    while (
      dropIdx < allEligibleEntries.length - 1 &&
      totalHistoryTokens > lowWatermarkTokens
    ) {
      evictedForSummaryIds.push(allEligibleEntries[dropIdx].sceneId);
      totalHistoryTokens -= allEligibleEntries[dropIdx].tokens;
      dropIdx += 1;
    }
    keptEntries = allEligibleEntries.slice(dropIdx);
  }

  const layer3Messages: CompiledMessage[] = [];
  for (let i = 0; i < keptEntries.length; i++) {
    const entry = keptEntries[i];
    const isLastAssistant = i === keptEntries.length - 1;
    layer3Messages.push({
      role: 'user',
      content: `<scene_break id="${entry.sceneId}"/>`,
      layer: 'layer3',
    });
    layer3Messages.push({
      role: 'assistant',
      content: entry.finalProse,
      layer: 'layer3',
      // Breakpoint #3 on the final assistant message in Layer 3
      ...(isLastAssistant ? { cacheControl: 'ephemeral' as const } : {}),
    });
  }

  const layer3Tokens = keptEntries.reduce((sum, e) => sum + e.tokens, 0);
  const recentProseTurns = keptEntries.slice(-2).map((e) => e.finalProse);

  // -------------------------------------------------------------------------
  // Resolve Active Cast & Lorebook + Dynamic State Snapshot
  // -------------------------------------------------------------------------
  const snapshotStates = latestActiveVersionId
    ? book.versionSnapshots[latestActiveVersionId]?.characterStates
    : undefined;
  const resolvedStates: Record<string, CharacterDynamicState> =
    currentDynamicStates ?? snapshotStates ?? book.baselineState;

  const recall = resolveActiveCastAndLore({
    characters: book.characters,
    lorebook: book.lorebook,
    plotGuidance: ast.plotGuidance,
    recentProseTurns,
    pinnedCastNames: overrides.pinnedCastNames,
    unpinnedCastNames: overrides.unpinnedCastNames,
    povLock: overrides.povLock,
    previousActiveTtl,
    tokenizerFamily,
    tphCalibration: tph,
  });

  // Deduplicate Slot 4A character cards against Layer 1 pinned protagonists
  const layer4DynamicCast: ActiveCastMember[] = recall.activeCast.filter(
    (m) => !layer1CharIdSet.has(m.character.id),
  );

  // Ensure Layer 1 leads are also included when computing incremental state diffs & anchor card
  const activeWithL1Leads: ActiveCastMember[] = [...recall.activeCast];
  const activeIdSet = new Set(activeWithL1Leads.map((m) => m.character.id));
  const excludedSet = new Set(recall.excludedCharacterIds);

  for (const lead of layer1Characters) {
    if (!activeIdSet.has(lead.id) && !excludedSet.has(lead.id)) {
      activeWithL1Leads.push({
        character: lead,
        tier: 'TIER_0_FULL',
        sources: ['P0_PINNED'],
        remainingTtl: 2,
      });
    }
  }
  activeWithL1Leads.sort((a, b) => compareCodePoint(a.character.id, b.character.id));

  // -------------------------------------------------------------------------
  // Layer 4: Ephemeral Execution Packet (Slot 4A + Slot 4B + Slot 4C)
  // -------------------------------------------------------------------------
  const slot4AParts: string[] = [];

  // [4A-1] Dynamic Supporting Cast (disjoint from Layer 1)
  if (layer4DynamicCast.length > 0) {
    const cards = layer4DynamicCast.map((member) => {
      const style =
        member.tier === 'TIER_0_FULL'
          ? 'full'
          : member.tier === 'TIER_1_COMPACT'
            ? 'compact'
            : 'mention';
      return formatStaticPersona(member.character, style);
    });
    slot4AParts.push(`<active_supporting_cast>\n${cards.join('\n')}\n</active_supporting_cast>`);
  }

  // [4A-2] Active Lorebook entries (sorted by id asc)
  if (recall.activeLore.length > 0) {
    const loreLines = recall.activeLore.map(
      (entry: LorebookEntry) =>
        `<lore id="${entry.id}" title="${escapeXmlContent(entry.title)}">${escapeXmlContent(entry.content)}</lore>`,
    );
    slot4AParts.push(`<active_lorebook>\n${loreLines.join('\n')}\n</active_lorebook>`);
  }

  // [4A-3] Incremental Dynamic State & Epistemic Diff relative to book.baselineState
  const diffLines: string[] = [];
  for (const member of activeWithL1Leads) {
    const diffLine = formatIncrementalStateDiff(
      member.character,
      resolvedStates[member.character.id],
      book.baselineState[member.character.id],
    );
    if (diffLine) diffLines.push(diffLine);
  }
  if (diffLines.length > 0) {
    slot4AParts.push(`<dynamic_state_delta>\n${diffLines.join('\n')}\n</dynamic_state_delta>`);
  }

  // [4B] <scene_anchor_card> (Hard <= 150 tokens)
  const excludedChars = book.characters.filter((c) => excludedSet.has(c.id));
  const sceneAnchorCard = compileSceneAnchorCard({
    povLabel: overrides.povLock,
    povCharacter: recall.povCharacter,
    activeCast: activeWithL1Leads,
    dynamicStates: resolvedStates,
    excludedCharacters: excludedChars,
    tokenizerFamily,
    tphCalibration: tph,
    maxTokens: 150,
  });

  // [4C] Execution Directives + Escaped Plot Guidance + Micro-Beat Plan + Output Contract
  const directiveLines: string[] = [];
  if (overrides.povLock) {
    directiveLines.push(`- 视角约束：${escapeXmlContent(overrides.povLock)}`);
  }
  if (overrides.bannedWords.length > 0) {
    directiveLines.push(`- 禁用词黑名单（严禁出现）：${escapeXmlContent(overrides.bannedWords.join('、'))}`);
  }
  if (ast.intent === 'REWRITE_LAST_TURN') {
    directiveLines.push('- 执行动作：重写上一轮正文，严格按下方修订要求改写，不要重复旧版错误。');
  } else if (ast.intent === 'EXPAND_LAST_TURN') {
    directiveLines.push('- 执行动作：扩写上一轮正文，补足感官细节、动作层次与心理潜台词。');
  } else if (ast.intent === 'CONDENSE_LAST_TURN') {
    directiveLines.push('- 执行动作：精简上一轮正文，保留核心信息与情绪张力，去除冗余描写。');
  }
  for (const soft of ast.softDirectives) {
    directiveLines.push(`- [${soft.id}] ${escapeXmlContent(soft.instruction)}`);
  }

  const beatPlan = buildMicroBeatPlan(targetWords);
  const beatPlanXml = formatBeatPlanXml(beatPlan);

  const slot4CParts: string[] = [];
  if (directiveLines.length > 0) {
    slot4CParts.push(`<execution_directives>\n${directiveLines.join('\n')}\n</execution_directives>`);
  }

  if (lastTurnProseForRevision && lastTurnProseForRevision.trim()) {
    slot4CParts.push(
      `<revision_source_prose>\n${escapeXmlContent(lastTurnProseForRevision.trim())}\n</revision_source_prose>`,
    );
  }

  const escapedGuidance = escapeXmlContent(ast.plotGuidance);
  slot4CParts.push(`<plot_guidance>\n${escapedGuidance || '顺承上文自然推进当前场景。'}\n</plot_guidance>`);
  slot4CParts.push(beatPlanXml);

  if (book.postHistoryPrompt?.trim()) {
    slot4CParts.push(
      `<author_depth1_injection>\n${book.postHistoryPrompt.trim()}\n</author_depth1_injection>`,
    );
  }

  if (!book.disableBuiltInProtocol) {
    const outputContractLines = [
      '<output_contract>',
      `- 本轮目标字数：约 ${targetWords} 字（中文有效字数）。`,
      '- 严格直接从小说正文第一句开始输出，严禁寒暄、严禁复述控制指令、严禁附带字数统计。',
      '- 末尾自然停在具象画面或台词处，禁止写概括性或说教式总结尾。',
      '</output_contract>',
    ];
    slot4CParts.push(outputContractLines.join('\n'));
  } else if (overrides.targetWords) {
    slot4CParts.push(`<length_hint>约 ${targetWords} 字</length_hint>`);
  }

  const layer4Sections: string[] = [];
  if (slot4AParts.length > 0) {
    layer4Sections.push(slot4AParts.join('\n\n'));
  }
  layer4Sections.push(sceneAnchorCard.xml);
  layer4Sections.push(slot4CParts.join('\n\n'));

  const layer4Text = layer4Sections.join('\n\n');
  const layer4Tokens = estimateTokens(layer4Text, tokenizerFamily, tph);

  // Assemble final messages
  const messages: CompiledMessage[] = [
    {
      role: 'system',
      content: layer1Text,
      blocks: [{ type: 'text', text: layer1Text, cacheControl: 'ephemeral' }],
      cacheControl: 'ephemeral',
      layer: 'layer1',
    },
  ];

  if (layer2Text) {
    messages.push({
      role: 'system',
      content: layer2Text,
      blocks: [{ type: 'text', text: layer2Text, cacheControl: 'ephemeral' }],
      cacheControl: 'ephemeral',
      layer: 'layer2',
    });
  }

  messages.push(...layer3Messages);

  messages.push({
    role: 'user',
    content: layer4Text,
    layer: 'layer4',
  });

  const totalTokens = layer1Tokens + layer2Tokens + layer3Tokens + layer4Tokens;
  const cacheableTokens = layer1Tokens + layer2Tokens + layer3Tokens;
  const estimatedCacheHitRate =
    totalTokens > 0 ? Math.round((cacheableTokens / totalTokens) * 10000) / 10000 : 0;

  return {
    messages,
    layerTokens: {
      layer1: layer1Tokens,
      layer2: layer2Tokens,
      layer3: layer3Tokens,
      layer4: layer4Tokens,
      total: totalTokens,
    },
    estimatedCacheHitRate,
    includedSceneNodeIds: keptEntries.map((e) => e.sceneId),
    evictedForSummaryIds,
    layer1CharacterIds: layer1Characters.map((c) => c.id),
    layer4CharacterIds: layer4DynamicCast.map((m) => m.character.id),
    activeLoreIds: recall.activeLore.map((l) => l.id),
    nextActiveTtl: recall.nextActiveTtl,
    beatPlan,
    sceneAnchorCard,
    overrides,
  };
}

export interface InlineRewriteInput {
  fullText: string;
  selectionStart: number;
  selectionEnd: number;
  instruction: string;
  styleBrief?: string;
  sceneAnchorCardXml?: string;
  beforeAnchorChars?: number;
  afterAnchorChars?: number;
}

export interface CompiledInlineRewrite {
  messages: CompiledMessage[];
  beforeAnchor: string;
  selectedText: string;
  afterAnchor: string;
  estimatedTokens: number;
}

/**
 * Compiles an ultra-token-efficient inline surgical rewrite prompt using
 * up to 600 chars before + `<REWRITE_TARGET>` + up to 400 chars after.
 */
export function compileInlineRewritePrompt(input: InlineRewriteInput): CompiledInlineRewrite {
  const {
    fullText,
    selectionStart,
    selectionEnd,
    instruction,
    styleBrief,
    sceneAnchorCardXml,
    beforeAnchorChars = 600,
    afterAnchorChars = 400,
  } = input;

  const safeStart = Math.max(0, Math.min(fullText.length, selectionStart));
  const safeEnd = Math.max(safeStart, Math.min(fullText.length, selectionEnd));

  const beforeAnchor = fullText.slice(Math.max(0, safeStart - beforeAnchorChars), safeStart);
  const selectedText = fullText.slice(safeStart, safeEnd);
  const afterAnchor = fullText.slice(safeEnd, Math.min(fullText.length, safeEnd + afterAnchorChars));

  const sysLines = [
    '你是专业中文小说精修编辑。你的任务是仅重写 <REWRITE_TARGET> 中的片段，使其与前后锚点无缝衔接。',
    '严格要求：只输出替换后的新片段正文，严禁重复前后锚点内容，严禁输出任何解释、引号包裹或寒暄。',
  ];
  if (styleBrief?.trim()) {
    sysLines.push(`文风参考：${styleBrief.trim()}`);
  }
  const sysText = sysLines.join('\n');

  const userParts: string[] = [];
  if (sceneAnchorCardXml?.trim()) {
    userParts.push(sceneAnchorCardXml.trim());
  }
  userParts.push(
    `<rewrite_context>\n<before_anchor>${escapeXmlContent(beforeAnchor)}</before_anchor>\n<REWRITE_TARGET>${escapeXmlContent(selectedText)}</REWRITE_TARGET>\n<after_anchor>${escapeXmlContent(afterAnchor)}</after_anchor>\n</rewrite_context>`,
  );
  userParts.push(
    `<rewrite_instruction>\n${escapeXmlContent(instruction.trim() || '优化这段正文的画面感与节奏，保持人设一致。')}\n</rewrite_instruction>`,
  );

  const userText = userParts.join('\n\n');
  const messages: CompiledMessage[] = [
    { role: 'system', content: sysText, layer: 'layer1' },
    { role: 'user', content: userText, layer: 'layer4' },
  ];

  return {
    messages,
    beforeAnchor,
    selectedText,
    afterAnchor,
    estimatedTokens: estimateTokens(sysText) + estimateTokens(userText),
  };
}

export interface CompileContinuationInput {
  baseMessages: CompiledMessage[];
  accumulatedProse: string;
  remainingWords: number;
  mode: 'prefill' | 'chat_tail';
}

/**
 * Compiles continuation messages while preserving the ENTIRE base prompt prefix
 * byte-for-byte (achieving 98%+ KV Cache hit rates across continuation passes):
 * - `'prefill'`: appends assistant prefill message directly for prefill-capable engines
 * - `'chat_tail'`: appends assistant message + ultra-compact continuation user contract
 */
export function compileContinuationMessages(
  input: CompileContinuationInput,
): CompiledMessage[] {
  const { baseMessages, accumulatedProse, remainingWords, mode } = input;
  const safeRemaining = Math.max(120, Math.round(remainingWords));

  // Clone base messages untouched to preserve exact prefix bytes
  const prefix = baseMessages.map((m) => ({ ...m }));

  if (mode === 'prefill') {
    return [
      ...prefix,
      {
        role: 'assistant',
        content: accumulatedProse,
        layer: 'prefill',
      },
    ];
  }

  const tailPreview = accumulatedProse.trimEnd().slice(-40);
  const tailContract = [
    '<continue_contract>',
    `请紧接上文末尾（……${escapeXmlContent(tailPreview)}）无缝继续往下写约 ${safeRemaining} 字。`,
    '严禁重复上文已写过的任何句子，严禁输出开场白或字数汇报，直接续写正文下一句。',
    '</continue_contract>',
  ].join('\n');

  return [
    ...prefix,
    {
      role: 'assistant',
      content: accumulatedProse,
      cacheControl: 'ephemeral',
      layer: 'layer3',
    },
    {
      role: 'user',
      content: tailContract,
      layer: 'layer4',
    },
  ];
}
