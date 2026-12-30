// ============================================================================
// NovelBox Authoritative Data Schema (Single Source of Truth)
// Covers: Book/Volume/Chapter/SceneNode/GenerationVersion/GenerationSegment,
//         StaticPersonaAnchor, DynamicStateSnapshot (1:1 GenerationVersion),
//         LorebookEntry, ParsedTurnAST, ProviderProfile, ExportPreset & Whitelist
// ============================================================================

export type ThemeMode =
  | 'paper'
  | 'sepia'
  | 'bamboo'
  | 'sakura'
  | 'eink'
  | 'midnight'
  | 'noir_gold'
  | 'oled';
export type FontMode = 'wenkai' | 'zhisong' | 'xihei' | 'serif' | 'sans' | 'mono';
export type ViewMode = 'manuscript' | 'debug';

export type BackendKind =
  | 'openai_compat'
  | 'deepseek'
  | 'openrouter'
  | 'anthropic'
  | 'gemini'
  | 'mistral'
  | 'koboldcpp'
  | 'tabbyapi'
  | 'ollama'
  | 'vllm';

export type TokenizerFamily =
  | 'deepseek_qwen'
  | 'gemini'
  | 'openai'
  | 'llama_mistral'
  | 'claude';

export interface LiterarySamplingConfig {
  temperature: number;
  top_p?: number;
  min_p?: number;
  dry_multiplier?: number;
  dry_base?: number;
  dry_allowed_length?: number;
  dry_penalty_last_n?: number;
  dry_sequence_breakers?: string[];
  xtc_threshold?: number;
  xtc_probability?: number;
  repetition_penalty?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
}

export interface ProviderSanctionedExtras {
  geminiSafetyThreshold?: 'BLOCK_MEDIUM_AND_ABOVE' | 'BLOCK_ONLY_HIGH' | 'BLOCK_NONE' | 'OFF';
  mistralSafePrompt?: boolean;
  openRouterProviderOrder?: string[];
  openRouterProviderIgnore?: string[];
  customExtraBodyJson?: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  backend: BackendKind;
  baseUrl: string;
  model: string;
  tokenizerFamily: TokenizerFamily;
  maxOutputTokensCap: number;
  supportsPrefill: boolean;
  isLocalFree: boolean;
  inputPricePerMillionUsd?: number;
  outputPricePerMillionUsd?: number;
  sampling: LiterarySamplingConfig;
  extras: ProviderSanctionedExtras;
  /** Stored securely in Android Keystore; in-memory placeholder only */
  hasApiKey?: boolean;
  /** Used in web preview fallback only; native Android keeps keys in EncryptedSharedPreferences */
  fallbackApiKey?: string;
}

export interface FallbackChainConfig {
  primaryProfileId: string;
  fallbackProfileIds: string[];
  allowFallbackToPaidFromLocal: boolean;
  maxFallbackHops: number;
  analyzerProfileId?: string;
  analyzerMode: 'off' | 'chapter_batch' | 'every_turn';
  protectLocalGpuCache: boolean;
}

// ----------------------------------------------------------------------------
// Q7: Deterministic 【...】 Directive AST
// ----------------------------------------------------------------------------

export type DirectiveTier = 'hard' | 'soft';
export type DirectiveScope = 'turn' | 'scene';

export type HardCommandName =
  | 'word_count'
  | 'cast_pin'
  | 'cast_unpin'
  | 'pov_lock'
  | 'model'
  | 'temperature'
  | 'top_p'
  | 'ban_words'
  | 'action_continue'
  | 'action_rewrite'
  | 'action_expand'
  | 'action_condense';

export interface SourceSpan {
  start: number;
  end: number;
}

export interface HardDirectiveNode {
  tier: 'hard';
  command: HardCommandName;
  scope: DirectiveScope;
  rawText: string;
  normalizedValue: unknown;
  span: SourceSpan;
}

export interface SoftDirectiveNode {
  tier: 'soft';
  id: string;
  instruction: string;
  inlineAnchorOffset: number;
  rawText: string;
  span: SourceSpan;
}

export interface ParseDiagnostic {
  severity: 'error' | 'warning';
  code:
    | 'UNCLOSED_DIRECTIVE'
    | 'EMPTY_DIRECTIVE'
    | 'INVALID_HARD_ARG'
    | 'UNMATCHED_CLOSE_BRACKET';
  message: string;
  span: SourceSpan;
}

export type ExecutionIntent =
  | 'ADVANCE_PLOT'
  | 'REWRITE_LAST_TURN'
  | 'CONTINUE_PROSE'
  | 'EXPAND_LAST_TURN'
  | 'CONDENSE_LAST_TURN'
  | 'CONFIG_ONLY'
  | 'AMBIGUOUS_PURE_DIRECTIVE';

export interface ParsedTurnAST {
  rawInput: string;
  plotGuidance: string;
  hardDirectives: HardDirectiveNode[];
  softDirectives: SoftDirectiveNode[];
  diagnostics: ParseDiagnostic[];
  intent: ExecutionIntent;
  canSubmitDirectly: boolean;
}

// ----------------------------------------------------------------------------
// Q6: Anti-OOC Character Cards, Dynamic State (1:1 GenerationVersion), Lorebook
// ----------------------------------------------------------------------------

export interface VoiceAnchor {
  situation: string;
  line: string;
  subtext: string;
}

export interface AddressEntry {
  public: string;
  private: string;
  hostile?: string;
}

export interface CustomPersonaSlot {
  id: string;
  key: string;
  value: string;
}

export interface StaticPersonaAnchor {
  id: string;
  personaVersion: number;
  name: string;
  aliases: string[];
  excludeAliasPatterns?: string[];
  roleTier: 'protagonist' | 'deuteragonist' | 'supporting' | 'minor';
  /** If true, locked in Layer 1 static prefix (recommended 1-2 main leads only) */
  pinInLayer1: boolean;
  coreDrive: string;
  decisionHeuristic: string;
  negativeConstraints: {
    behavioralTaboos: string[];
    speechTaboos: string[];
    highArousalGuardrail: string;
  };
  voiceFingerprint: {
    sentenceRhythm: string;
    lexicalStyle: string;
    addressMatrix: Record<string, AddressEntry>;
  };
  voiceAnchors: VoiceAnchor[];
  /** Dynamic genre/character-specific slots (auto-created by AI parser or added manually) */
  customSlots?: CustomPersonaSlot[];
}

export interface EpistemicEntry {
  secretId: string;
  summary: string;
  status: 'known' | 'suspected' | 'misled' | 'unknown_blindspot';
  source?: string;
  blindspotGuardrail?: string;
}

export interface RelationshipState {
  targetCharId: string;
  affinity: number;
  trust: number;
  wariness: number;
  powerDynamic: string;
  currentStance: string;
}

export interface CharacterDynamicState {
  characterId: string;
  storyTimeLabel: string;
  locationId: string;
  locationDesc: string;
  injuries: Array<{
    part: string;
    severity: 'minor' | 'moderate' | 'severe';
    functionalLimit: string;
  }>;
  attire: string;
  conditionTags: string[];
  keyInventory: string[];
  surfaceMask: string;
  innerTruth: string;
  arousalLevel: 1 | 2 | 3 | 4 | 5;
  relationships: Record<string, RelationshipState>;
  knownOrSuspected: EpistemicEntry[];
  activeBlindSpots: EpistemicEntry[];
}

/** 1:1 bound to GenerationVersion.id to guarantee zero cross-branch contamination */
export interface DynamicStateSnapshot {
  id: string;
  versionId: string;
  createdAt: number;
  confirmStatus: 'baseline' | 'pending' | 'accepted' | 'rejected';
  characterStates: Record<string, CharacterDynamicState>;
}

export interface LorebookEntry {
  id: string;
  title: string;
  primaryKeys: string[];
  secondaryKeys?: string[];
  secondaryLogic?: 'AND' | 'NOT';
  content: string;
  priority: number;
  alwaysActive?: boolean;
  enabled: boolean;
}

export type StateDeltaKind =
  | 'LOCATION_CHANGE'
  | 'INJURY_ADDED'
  | 'INJURY_HEALED'
  | 'ATTIRE_OR_CONDITION_UPDATE'
  | 'INVENTORY_CHANGE'
  | 'RELATIONSHIP_DELTA'
  | 'SECRET_REVEALED'
  | 'IMPLICIT_FACT_FROM_GUIDANCE';

export interface StateDeltaItem {
  id: string;
  kind: StateDeltaKind;
  targetCharId?: string;
  relatedCharId?: string;
  summary: string;
  beforeValue?: string;
  afterValue: string;
  evidenceQuote: string;
  confidence: number;
  userDecision: 'pending' | 'accepted' | 'rejected';
}

export interface OocLintIssue {
  issueId: string;
  sentenceIndex?: number;
  originalText: string;
  category:
    | 'NEGATIVE_TABOO_VIOLATION'
    | 'EPISTEMIC_LEAK'
    | 'PHYSICAL_CONTINUITY_ERROR'
    | 'VOICE_OR_ADDRESS_DRIFT'
    | 'OFFSTAGE_SPEECH';
  severity: 'error' | 'warning';
  characterId: string;
  violatedRule: string;
  explanation: string;
  surgicalRewriteSuggestion?: string;
}

export interface PostTurnAnalysisResult {
  versionId: string;
  analyzedAt: number;
  analyzerModel: string;
  deltas: StateDeltaItem[];
  oocIssues: OocLintIssue[];
}

// ----------------------------------------------------------------------------
// Q5 & Q10: Book -> Volume -> Chapter -> SceneNode -> GenerationVersion -> Segment
// ----------------------------------------------------------------------------

export type SceneNodeKind = 'manuscript' | 'meta_chat' | 'author_manual';

export interface AuthorInputCabin {
  rawInput: string;
  ast: ParsedTurnAST;
  pinnedEntityIds: string[];
}

export type SegmentKind =
  | 'thinking'
  | 'beat_plan'
  | 'meta_preamble'
  | 'prose_body'
  | 'meta_postscript';

export interface GenerationSegment {
  id: string;
  versionId: string;
  seqIndex: number;
  kind: SegmentKind;
  content: string;
  seamDedupTrimmed: number;
}

export interface TokenUsageRecord {
  promptTokens: number;
  cachedPromptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  estimatedCostUsd: number;
}

export interface GenerationVersion {
  id: string;
  sceneNodeId: string;
  parentVersionId: string | null;
  versionIndex: number;
  actualModelId: string;
  status: 'streaming' | 'completed' | 'aborted' | 'refusal_detected' | 'locked_canon';
  /** Single Source of Truth read by Q5 Prompt Compiler, Q8 UI, and Q10 Exporter */
  finalProse: string;
  isHumanEdited: boolean;
  charCount: number;
  continuationRounds: number;
  segments: GenerationSegment[];
  tokenUsage?: TokenUsageRecord;
  createdAt: number;
  editedAt?: number;
}

export interface SceneNode {
  id: string;
  chapterId: string;
  orderIndex: number;
  nodeKind: SceneNodeKind;
  includeInManuscript: boolean;
  /** Strictly isolated from Export Engine */
  authorInputCabin: AuthorInputCabin;
  generations: GenerationVersion[];
  activeVersionId: string | null;
  createdAt: number;
}

export interface ContextSummaryChunk {
  id: string;
  chapterId: string;
  coveredVersionIds: string[];
  summaryText: string;
  frozenBaselineSnapshotId?: string;
  isStale: boolean;
  createdAt: number;
}

export interface Chapter {
  id: string;
  bookId: string;
  volumeId: string;
  title: string;
  chapterKind: 'main' | 'prologue' | 'epilogue' | 'extra';
  includeInExport: boolean;
  targetWordCount: number;
  outlineChecklist: Array<{ id: string; text: string; done: boolean }>;
  scenes: SceneNode[];
  summaryChunks: ContextSummaryChunk[];
}

export interface Volume {
  id: string;
  bookId: string;
  title: string;
  volumeIndex: number;
  includeInExport: boolean;
  chapterIds: string[];
}

export type ExportFormat = 'txt' | 'md' | 'epub';
export type ExportEncoding = 'utf-8' | 'utf-8-bom' | 'gb18030';
export type ChapterNumberStyle = 'cn_num' | 'arabic' | 'english' | 'raw';

export interface ExportPreset {
  format: ExportFormat;
  encoding: ExportEncoding;
  chapterNumberStyle: ChapterNumberStyle;
  indentParagraphs: boolean;
  blankLineBetweenParagraphs: boolean;
  normalizeQuotes: 'cn_curly' | 'corner' | 'keep';
  stripMarkdownInTxt: boolean;
  scrubLevel: 'conservative' | 'standard' | 'aggressive';
}

export interface ScrubEvent {
  fingerprint: string;
  chapterId: string;
  sceneNodeId: string;
  stage: 1 | 2 | 3;
  ruleId: string;
  reason: string;
  severity: 'auto_safe' | 'review_recommended' | 'warning_refusal';
  originalSlice: string;
  replacementSlice: string;
  whitelisted: boolean;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  genre: string;
  synopsis: string;
  /** Persistent Base Outline & Story Bible system prompt (Layer 1) */
  baseOutlinePrompt: string;
  /** Style preset / soft-injection prompt (Layer 1, 100% user-editable) */
  stylePresetPrompt: string;
  /** Optional custom system protocol replacing built-in <writer_protocol> */
  customSystemPrompt?: string;
  /** If true, omits built-in <writer_protocol> completely for 100% unconstrained prompt control */
  disableBuiltInProtocol?: boolean;
  /** Optional Depth-1 post-history soft-injection prompt (editable in Story Bible) */
  postHistoryPrompt?: string;
  /** Optional: disable client-side refusal heuristics for completely raw pass-through */
  disableRefusalGuard?: boolean;
  /** Optional: disable client-side streaming preamble/tail stripping */
  disableOutputScrubbing?: boolean;
  /** Project-level custom directive delimiters (default 【】) */
  directiveOpenDelim: string;
  directiveCloseDelim: string;
  defaultTargetWords: number;
  enableAutoContinue: boolean;
  enableSummaryTailRollback: boolean;
  /** Persistent scene-level directives (e.g. 【!视角:...】) */
  sceneScopedDirectives: HardDirectiveNode[];
  volumes: Volume[];
  chapters: Record<string, Chapter>;
  characters: StaticPersonaAnchor[];
  baselineState: Record<string, CharacterDynamicState>;
  versionSnapshots: Record<string, DynamicStateSnapshot>;
  lorebook: LorebookEntry[];
  /** Persistent user whitelist for Export Diff Preview */
  exportWhitelist: Record<string, true>;
  exportConfig: ExportPreset;
  /** Online calibrated Tokens-Per-Hanzi per tokenizer family */
  tphCalibration: Record<TokenizerFamily, number>;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  theme: ThemeMode;
  font: FontMode;
  fontSizePx: number;
  lineHeight: number;
  paragraphSpacingPx: number;
  pagePaddingPx: number;
  paragraphIndent: boolean;
  paperTexture: boolean;
  highlightDialogue: boolean;
  focusParagraphMode: boolean;
  zenReadMode: boolean;
  viewMode: ViewMode;
  privacyPinHash?: string;
  privacyLockEnabled: boolean;
  bossKeyMode: boolean;
  demoMockMode: boolean;
  providers: ProviderProfile[];
  routing: FallbackChainConfig;
}
