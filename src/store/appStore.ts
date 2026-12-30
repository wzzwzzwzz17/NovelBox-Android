// ============================================================================
// NovelBox Reactive Signal Store (@preact/signals)
// Connects all 8 Core Engines + SQLCipher Vault / FTS5 / Keystore / OkHttp SSE
// ============================================================================

import { computed, signal } from '@preact/signals';
import type {
  AppSettings,
  Book,
  Chapter,
  CharacterDynamicState,
  DynamicStateSnapshot,
  ExecutionIntent,
  ExportPreset,
  GenerationSegment,
  GenerationVersion,
  LorebookEntry,
  OocLintIssue,
  ParsedTurnAST,
  PostTurnAnalysisResult,
  ProviderProfile,
  SceneNode,
  StateDeltaItem,
  StaticPersonaAnchor,
  TokenUsageRecord,
  Volume,
} from '../core/schema';
import { extractDirectiveOverrides, parseDirectiveInput } from '../core/directiveLexer';
import { resolveActiveCastAndLore, runRuleBasedOocLint } from '../core/activeCast';
import {
  compileContinuationMessages,
  compileInlineRewritePrompt,
  compilePromptPacket,
  type CompiledMessage,
  type CompiledPromptPacket,
} from '../core/promptCompiler';
import { StreamGuardFSM, type StreamGuardFinalResult } from '../core/streamGuard';
import {
  computePassMaxTokens,
  countEffectiveNovelChars,
  DEFAULT_TPH_BY_FAMILY,
  evaluateContinuationNeed,
  joinContinuationProse,
  updateFamilyTphCalibration,
} from '../core/wordCountEngine';
import {
  buildConnectionTestRequest,
  buildModelsListRequest,
  buildProviderRequestBody,
  executeWithFallback,
  parseModelsListResponse,
  parseSseLine,
  type ConnectionTestResult,
} from '../core/llmClient';
import { runExportPipeline } from '../core/exporter';
import {
  buildPostTurnAnalysisPrompt,
  parsePostTurnAnalysisResponse,
  shouldRunPostTurnAnalyzer,
} from '../core/postTurnAnalyzer';
import {
  buildCharacterExtractPrompt,
  buildDemoCharacterExtract,
  buildDemoLoreExtract,
  buildLoreExtractPrompt,
  parseCharacterExtractResponse,
  parseCharacterFromAnyText,
  parseLoreExtractResponse,
  unwrapRawLlmTransport,
  type CharacterExtractionResult,
  type LoreExtractionResult,
} from '../core/smartExtractors';
import { PlatformBridge, type NativeSearchHit } from '../platform/bridge';
import {
  BOOK_GENRE_TEMPLATES,
  buildDemoInlineRewrite,
  buildDemoMockRawStream,
  buildDemoPostTurnAnalysisJson,
  createDefaultDemoBook,
  createDefaultSettings,
  createDefaultTphCalibration,
} from './templates';

const VAULT_STATE_KEY = 'novelbox_state_v1';

export interface BookCacheStat {
  promptTokens: number;
  cachedTokens: number;
}

export interface PersistedStats {
  todayDate: string;
  todayChars: number;
  totalCostUsdByBook: Record<string, number>;
  cacheStatsByBook: Record<string, BookCacheStat>;
}

interface PersistedVaultPayload {
  version: 1;
  books: Book[];
  activeBookId: string;
  activeChapterId: string;
  settings: AppSettings;
  stats: PersistedStats;
  analysisByVersionId: Record<string, PostTurnAnalysisResult>;
  activeTtlByBook: Record<string, Record<string, number>>;
}

export interface StreamingRuntimeState {
  active: boolean;
  sceneNodeId: string | null;
  versionId: string | null;
  modelLabel: string;
  round: number;
  maxRounds: number;
  targetWords: number;
  currentWords: number;
  thinkingText: string;
  beatPlanText: string;
  proseText: string;
  preambleStripped: string;
  gracefulStopRequested: boolean;
  statusNote: string;
  isDemoStream: boolean;
}

export interface InlineRewriteRuntime {
  sceneNodeId: string;
  versionId: string;
  selectionStart: number;
  selectionEnd: number;
  originalSelection: string;
  instruction: string;
  rewrittenSelection: string;
  loading: boolean;
  error?: string;
}

export interface ToastItem {
  id: string;
  text: string;
  kind: 'info' | 'success' | 'warn' | 'error';
}

export type RightDrawerTab = 'outline' | 'cast' | 'lore' | 'ooc';
export type SettingsTab = 'providers' | 'sampling' | 'memory' | 'privacy';

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyStreamingState(): StreamingRuntimeState {
  return {
    active: false,
    sceneNodeId: null,
    versionId: null,
    modelLabel: '',
    round: 0,
    maxRounds: 3,
    targetWords: 1500,
    currentWords: 0,
    thinkingText: '',
    beatPlanText: '',
    proseText: '',
    preambleStripped: '',
    gracefulStopRequested: false,
    statusNote: '',
    isDemoStream: false,
  };
}

// ============================================================================
// Core Reactive Signals
// ============================================================================

const initialBook = createDefaultDemoBook();

export const hydrated = signal<boolean>(false);
export const books = signal<Book[]>([initialBook]);
export const activeBookId = signal<string>(initialBook.id);
export const activeChapterId = signal<string>('ch_1');
export const settings = signal<AppSettings>(createDefaultSettings());
export const stats = signal<PersistedStats>({
  todayDate: todayIsoDate(),
  todayChars: 1320,
  totalCostUsdByBook: { [initialBook.id]: 0.0028 },
  cacheStatsByBook: {
    [initialBook.id]: { promptTokens: 9800, cachedTokens: 7930 },
  },
});
export const analysisByVersionId = signal<Record<string, PostTurnAnalysisResult>>({});
export const activeTtlByBook = signal<Record<string, Record<string, number>>>({});

// UI State Signals
export const isLocked = signal<boolean>(false);
export const leftDrawerOpen = signal<boolean>(false);
export const rightDrawerOpen = signal<boolean>(false);
export const rightDrawerTab = signal<RightDrawerTab>('outline');
export const typographySheetOpen = signal<boolean>(false);
export const exportModalOpen = signal<boolean>(false);
export const settingsModalOpen = signal<boolean>(false);
export const settingsTab = signal<SettingsTab>('providers');
export const newBookModalOpen = signal<boolean>(false);

export const composerText = signal<string>('');
export const composerInsertRequest = signal<{ text: string; nonce: number } | null>(null);
export const pendingAmbiguousAst = signal<ParsedTurnAST | null>(null);
export const focusedSceneId = signal<string | null>(null);
export const scrollTargetSceneId = signal<string | null>(null);

export const streamingState = signal<StreamingRuntimeState>(createEmptyStreamingState());
export const lastCompiledPacket = signal<CompiledPromptPacket | null>(null);
export const lastL1OocIssues = signal<OocLintIssue[]>([]);
export const analyzingVersionId = signal<string | null>(null);
export const inlineRewriteState = signal<InlineRewriteRuntime | null>(null);
export const toasts = signal<ToastItem[]>([]);

// Abort controllers & internal timers
let currentAbortController: AbortController | null = null;
let saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let gracefulStopPending = false;

// ============================================================================
// Computed Selectors
// ============================================================================

export const activeBook = computed<Book>(() => {
  const list = books.value;
  return list.find((b) => b.id === activeBookId.value) ?? list[0];
});

export const activeChapter = computed<Chapter | undefined>(() => {
  const book = activeBook.value;
  if (!book) return undefined;
  if (book.chapters[activeChapterId.value]) {
    return book.chapters[activeChapterId.value];
  }
  const firstId = book.volumes[0]?.chapterIds[0] ?? Object.keys(book.chapters)[0];
  return firstId ? book.chapters[firstId] : undefined;
});

export const activeBookTotalChars = computed<number>(() => {
  const book = activeBook.value;
  if (!book) return 0;
  let total = 0;
  for (const ch of Object.values(book.chapters)) {
    for (const sc of ch.scenes) {
      if (sc.nodeKind === 'meta_chat' || !sc.includeInManuscript) continue;
      const v = sc.generations.find((g) => g.id === sc.activeVersionId);
      if (v && v.status !== 'refusal_detected') {
        total += v.charCount || countEffectiveNovelChars(v.finalProse);
      }
    }
  }
  return total;
});

export const activeChapterChars = computed<number>(() => {
  const ch = activeChapter.value;
  if (!ch) return 0;
  let total = 0;
  for (const sc of ch.scenes) {
    if (sc.nodeKind === 'meta_chat' || !sc.includeInManuscript) continue;
    const v = sc.generations.find((g) => g.id === sc.activeVersionId);
    if (v && v.status !== 'refusal_detected') {
      total += v.charCount || countEffectiveNovelChars(v.finalProse);
    }
  }
  return total;
});

export const latestActiveVersionId = computed<string | null>(() => {
  const ch = activeChapter.value;
  if (!ch) return null;
  const sorted = [...ch.scenes].sort((a, b) => a.orderIndex - b.orderIndex);
  for (let i = sorted.length - 1; i >= 0; i--) {
    const sc = sorted[i];
    if (sc.nodeKind === 'meta_chat' || !sc.includeInManuscript) continue;
    if (sc.activeVersionId) return sc.activeVersionId;
  }
  return null;
});

export const currentDynamicStates = computed<Record<string, CharacterDynamicState>>(() => {
  const book = activeBook.value;
  if (!book) return {};
  const vid = latestActiveVersionId.value;
  if (vid && book.versionSnapshots[vid]) {
    return book.versionSnapshots[vid].characterStates;
  }
  return book.baselineState;
});

export const pendingDeltaCount = computed<number>(() => {
  const vid = latestActiveVersionId.value;
  if (!vid) return 0;
  const res = analysisByVersionId.value[vid];
  if (!res) return 0;
  return res.deltas.filter((d) => d.userDecision === 'pending').length;
});

export const primaryProvider = computed<ProviderProfile>(() => {
  const cfg = settings.value;
  return (
    cfg.providers.find((p) => p.id === cfg.routing.primaryProfileId) ??
    cfg.providers[0]
  );
});

// ============================================================================
// Toast & Persistence Helpers
// ============================================================================

export function pushToast(
  text: string,
  kind: ToastItem['kind'] = 'info',
  durationMs = 3000,
): void {
  const id = uid('toast');
  toasts.value = [...toasts.value.slice(-3), { id, text, kind }];
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, durationMs);
}

export function schedulePersistVault(): void {
  if (!hydrated.value) return;
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    void persistVaultNow();
  }, 450);
}

export async function persistVaultNow(): Promise<void> {
  const sanitizedProviders = settings.value.providers.map((p) => ({
    ...p,
    // Keep fallbackApiKey only on web preview; native Android reads from Keystore
    fallbackApiKey: PlatformBridge.isNative() ? undefined : p.fallbackApiKey,
  }));

  const payload: PersistedVaultPayload = {
    version: 1,
    books: books.value,
    activeBookId: activeBookId.value,
    activeChapterId: activeChapterId.value,
    settings: {
      ...settings.value,
      providers: sanitizedProviders,
    },
    stats: stats.value,
    analysisByVersionId: analysisByVersionId.value,
    activeTtlByBook: activeTtlByBook.value,
  };

  try {
    await PlatformBridge.saveVaultJson(VAULT_STATE_KEY, JSON.stringify(payload));
  } catch {
    // Silent fallback
  }
}

async function syncSceneSearchIndex(book: Book, chapter: Chapter, scene: SceneNode): Promise<void> {
  if (scene.nodeKind === 'meta_chat' || !scene.includeInManuscript) return;
  const activeVer = scene.generations.find((g) => g.id === scene.activeVersionId);
  if (!activeVer) return;
  try {
    await PlatformBridge.upsertSearchIndex({
      bookId: book.id,
      chapterId: chapter.id,
      sceneNodeId: scene.id,
      chapterTitle: chapter.title,
      prose: activeVer.finalProse,
    });
  } catch {
    // Ignore on web preview
  }
}

async function syncBookSearchIndex(book: Book): Promise<void> {
  for (const ch of Object.values(book.chapters)) {
    for (const sc of ch.scenes) {
      await syncSceneSearchIndex(book, ch, sc);
    }
  }
}

export async function hydrateVault(): Promise<void> {
  try {
    const raw = await PlatformBridge.loadVaultJson(VAULT_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedVaultPayload>;
      if (Array.isArray(parsed.books) && parsed.books.length > 0) {
        books.value = parsed.books;
        const nextBookId =
          parsed.activeBookId && parsed.books.some((b) => b.id === parsed.activeBookId)
            ? parsed.activeBookId
            : parsed.books[0].id;
        activeBookId.value = nextBookId;
        const targetBook = parsed.books.find((b) => b.id === nextBookId) ?? parsed.books[0];
        const nextChId =
          parsed.activeChapterId && targetBook.chapters[parsed.activeChapterId]
            ? parsed.activeChapterId
            : targetBook.volumes[0]?.chapterIds[0] ?? Object.keys(targetBook.chapters)[0] ?? '';
        activeChapterId.value = nextChId;
      }
      if (parsed.settings) {
        const defaults = createDefaultSettings();
        settings.value = {
          ...defaults,
          ...parsed.settings,
          providers:
            Array.isArray(parsed.settings.providers) && parsed.settings.providers.length > 0
              ? parsed.settings.providers
              : defaults.providers,
          routing: {
            ...defaults.routing,
            ...(parsed.settings.routing ?? {}),
          },
        };
      }
      if (parsed.stats) {
        const today = todayIsoDate();
        stats.value = {
          todayDate: today,
          todayChars: parsed.stats.todayDate === today ? parsed.stats.todayChars : 0,
          totalCostUsdByBook: parsed.stats.totalCostUsdByBook ?? {},
          cacheStatsByBook: parsed.stats.cacheStatsByBook ?? {},
        };
      }
      if (parsed.analysisByVersionId) {
        analysisByVersionId.value = parsed.analysisByVersionId;
      }
      if (parsed.activeTtlByBook) {
        activeTtlByBook.value = parsed.activeTtlByBook;
      }
    }
  } catch {
    // Keep clean demo state on parse error
  }

  // Refresh hasApiKey flags from Keystore / secure storage
  const providersWithKeys = await Promise.all(
    settings.value.providers.map(async (p) => {
      try {
        const key = await PlatformBridge.getApiKey(p.id);
        return {
          ...p,
          hasApiKey: Boolean(key && key.trim().length > 0) || Boolean(p.fallbackApiKey?.trim()),
        };
      } catch {
        return p;
      }
    }),
  );
  settings.value = { ...settings.value, providers: providersWithKeys };

  // Enable PIN lock screen on launch if configured
  if (settings.value.privacyLockEnabled && settings.value.privacyPinHash) {
    isLocked.value = true;
  }

  hydrated.value = true;

  // Background FTS5 sync on Android
  if (PlatformBridge.isNative()) {
    for (const b of books.value) {
      void syncBookSearchIndex(b);
    }
  }
}

// ============================================================================
// Book & Settings Immutable Updaters
// ============================================================================

export function updateSettings(patch: Partial<AppSettings>): void {
  settings.value = { ...settings.value, ...patch };
  schedulePersistVault();
}

export function updateActiveBook(updater: (book: Book) => Book): void {
  const targetId = activeBookId.value;
  books.value = books.value.map((b) =>
    b.id === targetId ? { ...updater(b), updatedAt: Date.now() } : b,
  );
  schedulePersistVault();
}

export function updateActiveChapter(updater: (chapter: Chapter) => Chapter): void {
  const ch = activeChapter.value;
  if (!ch) return;
  updateActiveBook((b) => ({
    ...b,
    chapters: {
      ...b.chapters,
      [ch.id]: updater(ch),
    },
  }));
}

function recordTodayChars(delta: number): void {
  if (delta <= 0) return;
  const today = todayIsoDate();
  const prev = stats.value;
  stats.value = {
    ...prev,
    todayDate: today,
    todayChars: (prev.todayDate === today ? prev.todayChars : 0) + delta,
  };
  schedulePersistVault();
}

function recordBookUsageStats(bookId: string, usage?: TokenUsageRecord): void {
  if (!usage) return;
  const prev = stats.value;
  const prevCost = prev.totalCostUsdByBook[bookId] ?? 0;
  const prevCache = prev.cacheStatsByBook[bookId] ?? { promptTokens: 0, cachedTokens: 0 };
  stats.value = {
    ...prev,
    totalCostUsdByBook: {
      ...prev.totalCostUsdByBook,
      [bookId]: Math.round((prevCost + usage.estimatedCostUsd) * 100000) / 100000,
    },
    cacheStatsByBook: {
      ...prev.cacheStatsByBook,
      [bookId]: {
        promptTokens: prevCache.promptTokens + usage.promptTokens,
        cachedTokens: prevCache.cachedTokens + usage.cachedPromptTokens,
      },
    },
  };
  schedulePersistVault();
}

export function insertIntoComposer(text: string): void {
  composerInsertRequest.value = { text, nonce: Date.now() + Math.random() };
}

// ============================================================================
// PIN Hash & Privacy Lock / Boss Key
// ============================================================================

export async function hashPin(pin: string): Promise<string> {
  const salted = `novelbox_pin_v1::${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const buf = new TextEncoder().encode(salted);
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fall through to pure JS FNV-1a double hash
    }
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < salted.length; i++) {
    const c = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function setPrivacyPin(pin: string): Promise<void> {
  const hashed = await hashPin(pin);
  updateSettings({ privacyPinHash: hashed, privacyLockEnabled: true });
  pushToast('私密书库 PIN 锁已启用', 'success');
}

export function disablePrivacyPin(): void {
  updateSettings({ privacyLockEnabled: false, privacyPinHash: undefined });
  isLocked.value = false;
  pushToast('已关闭 PIN 隐私锁', 'info');
}

export async function verifyPrivacyPin(pin: string): Promise<boolean> {
  const stored = settings.value.privacyPinHash;
  if (!stored) {
    isLocked.value = false;
    return true;
  }
  const hashed = await hashPin(pin);
  if (hashed === stored) {
    isLocked.value = false;
    return true;
  }
  return false;
}

export function toggleBossKey(): void {
  updateSettings({ bossKeyMode: !settings.value.bossKeyMode });
}

// ============================================================================
// Multi-Book, Volume, Chapter, Scene & Backup CRUD
// ============================================================================

export function switchBook(bookId: string): void {
  const found = books.value.find((b) => b.id === bookId);
  if (!found) return;
  activeBookId.value = found.id;
  const firstCh = found.volumes[0]?.chapterIds[0] ?? Object.keys(found.chapters)[0] ?? '';
  activeChapterId.value = firstCh;
  lastL1OocIssues.value = [];
  inlineRewriteState.value = null;
  schedulePersistVault();
  pushToast(`已切换书目《${found.title}》`, 'info');
}

export function createBookFromTemplate(
  templateId: string,
  customTitle?: string,
  customAuthor?: string,
): void {
  const tpl = BOOK_GENRE_TEMPLATES.find((t) => t.id === templateId) ?? BOOK_GENRE_TEMPLATES[0];
  const newBook = tpl.buildBook(customTitle, customAuthor);
  books.value = [newBook, ...books.value];
  activeBookId.value = newBook.id;
  activeChapterId.value = newBook.volumes[0]?.chapterIds[0] ?? Object.keys(newBook.chapters)[0];
  newBookModalOpen.value = false;
  leftDrawerOpen.value = false;
  schedulePersistVault();
  void syncBookSearchIndex(newBook);
  pushToast(`已创建新书《${newBook.title}》(${tpl.badge})`, 'success');
}

export function deleteBook(bookId: string): void {
  if (books.value.length <= 1) {
    pushToast('至少需保留一部作品', 'warn');
    return;
  }
  const remaining = books.value.filter((b) => b.id !== bookId);
  books.value = remaining;
  if (activeBookId.value === bookId) {
    switchBook(remaining[0].id);
  }
  schedulePersistVault();
  pushToast('已删除作品', 'info');
}

export function selectChapter(chapterId: string, targetSceneId?: string): void {
  const book = activeBook.value;
  if (!book || !book.chapters[chapterId]) return;
  activeChapterId.value = chapterId;
  leftDrawerOpen.value = false;
  inlineRewriteState.value = null;
  if (targetSceneId) {
    scrollTargetSceneId.value = targetSceneId;
    focusedSceneId.value = targetSceneId;
  }
  schedulePersistVault();
}

export function addVolume(title: string): void {
  const clean = title.trim();
  if (!clean) return;
  updateActiveBook((b) => {
    const vol: Volume = {
      id: uid('vol'),
      bookId: b.id,
      title: clean,
      volumeIndex: b.volumes.length + 1,
      includeInExport: true,
      chapterIds: [],
    };
    return { ...b, volumes: [...b.volumes, vol] };
  });
  pushToast(`已新增分卷「${clean}」`, 'success');
}

export function renameVolume(volumeId: string, newTitle: string): void {
  const clean = newTitle.trim();
  if (!clean) return;
  updateActiveBook((b) => ({
    ...b,
    volumes: b.volumes.map((v) => (v.id === volumeId ? { ...v, title: clean } : v)),
  }));
  pushToast(`分卷已重命名为「${clean}」`, 'success');
}

export function toggleVolumeExport(volumeId: string): void {
  updateActiveBook((b) => ({
    ...b,
    volumes: b.volumes.map((v) =>
      v.id === volumeId ? { ...v, includeInExport: !v.includeInExport } : v,
    ),
  }));
}

export function moveVolume(volumeId: string, direction: 'up' | 'down'): void {
  updateActiveBook((b) => {
    const sorted = [...b.volumes].sort((a, b2) => a.volumeIndex - b2.volumeIndex);
    const idx = sorted.findIndex((v) => v.id === volumeId);
    if (idx < 0) return b;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sorted.length) return b;
    [sorted[idx], sorted[swapIdx]] = [sorted[swapIdx], sorted[idx]];
    const reindexed = sorted.map((v, i) => ({ ...v, volumeIndex: i + 1 }));
    return { ...b, volumes: reindexed };
  });
}

export function deleteVolume(
  volumeId: string,
  mode: 'delete_chapters' | 'migrate_chapters' = 'migrate_chapters',
): void {
  const book = activeBook.value;
  if (!book) return;
  if (book.volumes.length <= 1) {
    pushToast('至少需保留一个分卷', 'warn');
    return;
  }

  const targetVol = book.volumes.find((v) => v.id === volumeId);
  if (!targetVol) return;

  const sortedOthers = [...book.volumes]
    .filter((v) => v.id !== volumeId)
    .sort((a, b) => a.volumeIndex - b.volumeIndex);
  const fallbackVol = sortedOthers[0];
  if (!fallbackVol) return;

  const remainingChaptersIfDeleted = Object.keys(book.chapters).filter(
    (cid) => !targetVol.chapterIds.includes(cid),
  );
  const effectiveMode =
    mode === 'delete_chapters' && remainingChaptersIfDeleted.length === 0
      ? 'migrate_chapters'
      : mode;

  updateActiveBook((b) => {
    const nextChapters = { ...b.chapters };
    let nextVolumes = [...b.volumes]
      .filter((v) => v.id !== volumeId)
      .sort((a, c) => a.volumeIndex - c.volumeIndex);

    if (effectiveMode === 'migrate_chapters') {
      for (const cid of targetVol.chapterIds) {
        if (nextChapters[cid]) {
          nextChapters[cid] = { ...nextChapters[cid], volumeId: fallbackVol.id };
        }
      }
      nextVolumes = nextVolumes.map((v) =>
        v.id === fallbackVol.id
          ? { ...v, chapterIds: [...v.chapterIds, ...targetVol.chapterIds] }
          : v,
      );
    } else {
      for (const cid of targetVol.chapterIds) {
        delete nextChapters[cid];
      }
    }

    nextVolumes = nextVolumes.map((v, idx) => ({ ...v, volumeIndex: idx + 1 }));
    return { ...b, volumes: nextVolumes, chapters: nextChapters };
  });

  if (targetVol.chapterIds.includes(activeChapterId.value) && effectiveMode === 'delete_chapters') {
    const nextCh = Object.keys(activeBook.value.chapters)[0];
    if (nextCh) activeChapterId.value = nextCh;
  }

  pushToast(
    effectiveMode === 'migrate_chapters' && targetVol.chapterIds.length > 0
      ? `已删除分卷「${targetVol.title}」，原有章节已迁入「${fallbackVol.title}」`
      : `已删除分卷「${targetVol.title}」`,
    'info',
  );
}

export function moveChapterOrder(
  volumeId: string,
  chapterId: string,
  direction: 'up' | 'down',
): void {
  updateActiveBook((b) => ({
    ...b,
    volumes: b.volumes.map((v) => {
      if (v.id !== volumeId) return v;
      const ids = [...v.chapterIds];
      const idx = ids.indexOf(chapterId);
      if (idx < 0) return v;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= ids.length) return v;
      [ids[idx], ids[swapIdx]] = [ids[swapIdx], ids[idx]];
      return { ...v, chapterIds: ids };
    }),
  }));
}

export function moveChapterToVolume(chapterId: string, targetVolumeId: string): void {
  updateActiveBook((b) => {
    const ch = b.chapters[chapterId];
    if (!ch || ch.volumeId === targetVolumeId) return b;
    const targetVol = b.volumes.find((v) => v.id === targetVolumeId);
    if (!targetVol) return b;
    return {
      ...b,
      volumes: b.volumes.map((v) => {
        if (v.id === ch.volumeId) {
          return { ...v, chapterIds: v.chapterIds.filter((id) => id !== chapterId) };
        }
        if (v.id === targetVolumeId) {
          return {
            ...v,
            chapterIds: v.chapterIds.includes(chapterId)
              ? v.chapterIds
              : [...v.chapterIds, chapterId],
          };
        }
        return v;
      }),
      chapters: {
        ...b.chapters,
        [chapterId]: { ...ch, volumeId: targetVolumeId },
      },
    };
  });
  pushToast('已将章节移至目标分卷', 'success');
}

export function addChapter(
  volumeId: string,
  title: string,
  chapterKind: Chapter['chapterKind'] = 'main',
): void {
  const clean = title.trim() || '新章节';
  const newChId = uid('ch');
  updateActiveBook((b) => {
    const newCh: Chapter = {
      id: newChId,
      bookId: b.id,
      volumeId,
      title: clean,
      chapterKind,
      includeInExport: true,
      targetWordCount: b.defaultTargetWords || 1500,
      outlineChecklist: [],
      scenes: [],
      summaryChunks: [],
    };
    return {
      ...b,
      volumes: b.volumes.map((v) =>
        v.id === volumeId ? { ...v, chapterIds: [...v.chapterIds, newChId] } : v,
      ),
      chapters: { ...b.chapters, [newChId]: newCh },
    };
  });
  activeChapterId.value = newChId;
  leftDrawerOpen.value = false;
  pushToast(`已新建章节「${clean}」`, 'success');
}

export function renameChapter(chapterId: string, newTitle: string): void {
  const clean = newTitle.trim();
  if (!clean) return;
  updateActiveBook((b) => {
    const ch = b.chapters[chapterId];
    if (!ch) return b;
    return {
      ...b,
      chapters: { ...b.chapters, [chapterId]: { ...ch, title: clean } },
    };
  });
}

export function toggleChapterExport(chapterId: string): void {
  updateActiveBook((b) => {
    const ch = b.chapters[chapterId];
    if (!ch) return b;
    return {
      ...b,
      chapters: {
        ...b.chapters,
        [chapterId]: { ...ch, includeInExport: !ch.includeInExport },
      },
    };
  });
}

export function deleteChapter(chapterId: string): void {
  const book = activeBook.value;
  if (!book) return;
  if (Object.keys(book.chapters).length <= 1) {
    pushToast('至少需保留一个章节', 'warn');
    return;
  }
  updateActiveBook((b) => {
    const nextChapters = { ...b.chapters };
    delete nextChapters[chapterId];
    const nextVolumes = b.volumes.map((v) => ({
      ...v,
      chapterIds: v.chapterIds.filter((id) => id !== chapterId),
    }));
    return { ...b, volumes: nextVolumes, chapters: nextChapters };
  });
  if (activeChapterId.value === chapterId) {
    const fallback = Object.keys(activeBook.value.chapters)[0];
    if (fallback) activeChapterId.value = fallback;
  }
  pushToast('已删除章节', 'info');
}

export function addManualScene(initialText = ''): string {
  const ch = activeChapter.value;
  if (!ch) return '';
  const scId = uid('sc_manual');
  const verId = uid('ver_manual');
  const now = Date.now();
  const nextOrder = ch.scenes.length > 0 ? Math.max(...ch.scenes.map((s) => s.orderIndex)) + 1 : 0;

  const newScene: SceneNode = {
    id: scId,
    chapterId: ch.id,
    orderIndex: nextOrder,
    nodeKind: 'author_manual',
    includeInManuscript: true,
    authorInputCabin: {
      rawInput: '作者手写段落',
      ast: parseDirectiveInput('作者手写段落', activeBook.value.directiveOpenDelim, activeBook.value.directiveCloseDelim),
      pinnedEntityIds: [],
    },
    generations: [
      {
        id: verId,
        sceneNodeId: scId,
        parentVersionId: null,
        versionIndex: 1,
        actualModelId: 'author-manual',
        status: 'completed',
        finalProse: initialText,
        isHumanEdited: true,
        charCount: countEffectiveNovelChars(initialText),
        continuationRounds: 0,
        segments: [
          {
            id: uid('seg'),
            versionId: verId,
            seqIndex: 0,
            kind: 'prose_body',
            content: initialText,
            seamDedupTrimmed: 0,
          },
        ],
        createdAt: now,
        editedAt: now,
      },
    ],
    activeVersionId: verId,
    createdAt: now,
  };

  updateActiveChapter((c) => ({ ...c, scenes: [...c.scenes, newScene] }));
  return scId;
}

export function addMetaNote(text = '在这里记录构思备忘或伏笔提醒（永不混入正文与导出）…'): string {
  const ch = activeChapter.value;
  if (!ch) return '';
  const scId = uid('sc_meta');
  const nextOrder = ch.scenes.length > 0 ? Math.max(...ch.scenes.map((s) => s.orderIndex)) + 1 : 0;
  const newScene: SceneNode = {
    id: scId,
    chapterId: ch.id,
    orderIndex: nextOrder,
    nodeKind: 'meta_chat',
    includeInManuscript: false,
    authorInputCabin: {
      rawInput: text,
      ast: parseDirectiveInput(text, activeBook.value.directiveOpenDelim, activeBook.value.directiveCloseDelim),
      pinnedEntityIds: [],
    },
    generations: [],
    activeVersionId: null,
    createdAt: Date.now(),
  };
  updateActiveChapter((c) => ({ ...c, scenes: [...c.scenes, newScene] }));
  pushToast('已添加剧情便签（仅本地备忘，不入导出）', 'info');
  return scId;
}

export function updateMetaNoteText(sceneId: string, text: string): void {
  updateActiveChapter((c) => ({
    ...c,
    scenes: c.scenes.map((s) =>
      s.id === sceneId
        ? {
            ...s,
            authorInputCabin: {
              ...s.authorInputCabin,
              rawInput: text,
              ast: parseDirectiveInput(text, activeBook.value.directiveOpenDelim, activeBook.value.directiveCloseDelim),
            },
          }
        : s,
    ),
  }));
}

export function deleteSceneNode(sceneId: string): void {
  updateActiveChapter((c) => ({
    ...c,
    scenes: c.scenes.filter((s) => s.id !== sceneId),
  }));
  pushToast('已移除该段落节点', 'info');
}

export function switchSceneVersion(sceneId: string, versionId: string): void {
  updateActiveChapter((c) => ({
    ...c,
    scenes: c.scenes.map((s) => (s.id === sceneId ? { ...s, activeVersionId: versionId } : s)),
  }));
  const book = activeBook.value;
  const ch = activeChapter.value;
  const scene = ch?.scenes.find((s) => s.id === sceneId);
  if (book && ch && scene) {
    void syncSceneSearchIndex(book, ch, scene);
  }
}

export function toggleVersionLock(sceneId: string, versionId: string): void {
  updateActiveChapter((c) => ({
    ...c,
    scenes: c.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      return {
        ...s,
        generations: s.generations.map((g) => {
          if (g.id !== versionId) return g;
          const nextStatus = g.status === 'locked_canon' ? 'completed' : 'locked_canon';
          return { ...g, status: nextStatus };
        }),
      };
    }),
  }));
}

export function updateSceneProse(sceneId: string, versionId: string, newProse: string): void {
  const ch = activeChapter.value;
  const oldScene = ch?.scenes.find((s) => s.id === sceneId);
  const oldVer = oldScene?.generations.find((g) => g.id === versionId);
  const oldCount = oldVer?.charCount ?? 0;
  const newCount = countEffectiveNovelChars(newProse);

  updateActiveChapter((c) => ({
    ...c,
    scenes: c.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      return {
        ...s,
        generations: s.generations.map((g) =>
          g.id === versionId
            ? {
                ...g,
                finalProse: newProse,
                isHumanEdited: true,
                charCount: newCount,
                editedAt: Date.now(),
              }
            : g,
        ),
      };
    }),
  }));

  if (newCount > oldCount) {
    recordTodayChars(newCount - oldCount);
  }

  const book = activeBook.value;
  const nextCh = activeChapter.value;
  const nextScene = nextCh?.scenes.find((s) => s.id === sceneId);
  if (book && nextCh && nextScene) {
    void syncSceneSearchIndex(book, nextCh, nextScene);
  }
}

export function restoreOriginalAiProse(sceneId: string, versionId: string): void {
  const ch = activeChapter.value;
  const sc = ch?.scenes.find((s) => s.id === sceneId);
  const ver = sc?.generations.find((g) => g.id === versionId);
  if (!ver) return;
  const aiBody = ver.segments
    .filter((seg) => seg.kind === 'prose_body')
    .map((seg) => seg.content)
    .join('\n\n');
  if (!aiBody) {
    pushToast('该版本没有可还原的原始 AI 稿件', 'warn');
    return;
  }
  updateActiveChapter((c) => ({
    ...c,
    scenes: c.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      return {
        ...s,
        generations: s.generations.map((g) =>
          g.id === versionId
            ? {
                ...g,
                finalProse: aiBody,
                isHumanEdited: false,
                charCount: countEffectiveNovelChars(aiBody),
                editedAt: Date.now(),
              }
            : g,
        ),
      };
    }),
  }));
  pushToast('已还原至 AI 原稿', 'success');
}

// ============================================================================
// Story Bible CRUD: Characters, Dynamic State, Lorebook, Checklist, Whitelist
// ============================================================================

export function upsertCharacter(
  char: StaticPersonaAnchor,
  initialDynamicState?: Partial<CharacterDynamicState>,
): void {
  const activeVid = latestActiveVersionId.value;
  updateActiveBook((b) => {
    const exists = b.characters.some((c) => c.id === char.id);
    const nextChars = exists
      ? b.characters.map((c) => (c.id === char.id ? { ...char, personaVersion: c.personaVersion + 1 } : c))
      : [...b.characters, char];
    const nextBaseline = { ...b.baselineState };
    const existingBase = nextBaseline[char.id] ?? {
      characterId: char.id,
      storyTimeLabel: '',
      locationId: '',
      locationDesc: '未设定',
      injuries: [],
      attire: '',
      conditionTags: [],
      keyInventory: [],
      surfaceMask: '',
      innerTruth: '',
      arousalLevel: 1,
      relationships: {},
      knownOrSuspected: [],
      activeBlindSpots: [],
    };
    const mergedBase: CharacterDynamicState = initialDynamicState
      ? {
          ...existingBase,
          ...(initialDynamicState.locationDesc ? { locationDesc: initialDynamicState.locationDesc } : {}),
          ...(initialDynamicState.attire ? { attire: initialDynamicState.attire } : {}),
          ...(initialDynamicState.surfaceMask ? { surfaceMask: initialDynamicState.surfaceMask } : {}),
          ...(initialDynamicState.innerTruth ? { innerTruth: initialDynamicState.innerTruth } : {}),
          ...(initialDynamicState.keyInventory && initialDynamicState.keyInventory.length > 0
            ? { keyInventory: initialDynamicState.keyInventory }
            : {}),
          ...(initialDynamicState.injuries && initialDynamicState.injuries.length > 0
            ? { injuries: initialDynamicState.injuries }
            : {}),
        }
      : existingBase;

    nextBaseline[char.id] = mergedBase;

    let nextSnapshots = b.versionSnapshots;
    if (activeVid && b.versionSnapshots[activeVid] && (!exists || initialDynamicState)) {
      const curSnap = b.versionSnapshots[activeVid];
      nextSnapshots = {
        ...b.versionSnapshots,
        [activeVid]: {
          ...curSnap,
          characterStates: {
            ...curSnap.characterStates,
            [char.id]: mergedBase,
          },
        },
      };
    }

    return {
      ...b,
      characters: nextChars,
      baselineState: nextBaseline,
      versionSnapshots: nextSnapshots,
    };
  });
  pushToast(`已保存角色「${char.name}」`, 'success');
}

export function deleteCharacter(charId: string): void {
  updateActiveBook((b) => {
    const nextBaseline = { ...b.baselineState };
    delete nextBaseline[charId];
    return {
      ...b,
      characters: b.characters.filter((c) => c.id !== charId),
      baselineState: nextBaseline,
    };
  });
  pushToast('已删除角色档案', 'info');
}

export function updateCurrentCharacterDynamicState(
  charId: string,
  updater: (prev: CharacterDynamicState) => CharacterDynamicState,
): void {
  const vid = latestActiveVersionId.value;
  updateActiveBook((b) => {
    const baseCharState: CharacterDynamicState =
      (vid ? b.versionSnapshots[vid]?.characterStates[charId] : undefined) ??
      b.baselineState[charId] ?? {
        characterId: charId,
        storyTimeLabel: '',
        locationId: '',
        locationDesc: '',
        injuries: [],
        attire: '',
        conditionTags: [],
        keyInventory: [],
        surfaceMask: '',
        innerTruth: '',
        arousalLevel: 1,
        relationships: {},
        knownOrSuspected: [],
        activeBlindSpots: [],
      };

    const updatedCharState = updater(baseCharState);

    if (!vid) {
      return {
        ...b,
        baselineState: { ...b.baselineState, [charId]: updatedCharState },
      };
    }

    const existingSnap = b.versionSnapshots[vid];
    const nextSnap: DynamicStateSnapshot = existingSnap
      ? {
          ...existingSnap,
          confirmStatus: 'accepted',
          characterStates: {
            ...existingSnap.characterStates,
            [charId]: updatedCharState,
          },
        }
      : {
          id: uid('snap'),
          versionId: vid,
          createdAt: Date.now(),
          confirmStatus: 'accepted',
          characterStates: {
            ...JSON.parse(JSON.stringify(b.baselineState)),
            [charId]: updatedCharState,
          },
        };

    return {
      ...b,
      versionSnapshots: { ...b.versionSnapshots, [vid]: nextSnap },
    };
  });
}

export function upsertLorebookEntry(entry: LorebookEntry): void {
  updateActiveBook((b) => {
    const exists = b.lorebook.some((l) => l.id === entry.id);
    return {
      ...b,
      lorebook: exists
        ? b.lorebook.map((l) => (l.id === entry.id ? entry : l))
        : [...b.lorebook, entry],
    };
  });
  pushToast(`已保存世界书条目「${entry.title}」`, 'success');
}

export function batchImportLorebookEntries(entries: LorebookEntry[]): {
  added: number;
  skipped: number;
} {
  const book = activeBook.value;
  if (!book || entries.length === 0) return { added: 0, skipped: 0 };

  const existingTitles = new Set(book.lorebook.map((l) => l.title.trim().toLowerCase()));
  const existingIds = new Set(book.lorebook.map((l) => l.id));
  const toAdd: LorebookEntry[] = [];
  let skipped = 0;

  for (const raw of entries) {
    const normTitle = raw.title.trim().toLowerCase();
    if (!normTitle || existingTitles.has(normTitle)) {
      skipped += 1;
      continue;
    }
    existingTitles.add(normTitle);
    const finalId = existingIds.has(raw.id) ? uid('lore_imp') : raw.id;
    existingIds.add(finalId);
    toAdd.push({ ...raw, id: finalId });
  }

  if (toAdd.length > 0) {
    updateActiveBook((b) => ({
      ...b,
      lorebook: [...b.lorebook, ...toAdd],
    }));
    pushToast(
      skipped > 0
        ? `成功导入 ${toAdd.length} 条世界书（跳过 ${skipped} 条重复项）`
        : `成功导入 ${toAdd.length} 条世界书设定`,
      'success',
    );
  } else {
    pushToast('所选世界书条目均已存在于当前作品中', 'info');
  }

  return { added: toAdd.length, skipped };
}

export function deleteLorebookEntry(entryId: string): void {
  updateActiveBook((b) => ({
    ...b,
    lorebook: b.lorebook.filter((l) => l.id !== entryId),
  }));
  pushToast('已删除世界书条目', 'info');
}

export function toggleExportWhitelist(fingerprint: string): void {
  updateActiveBook((b) => {
    const next = { ...b.exportWhitelist };
    if (next[fingerprint]) {
      delete next[fingerprint];
    } else {
      next[fingerprint] = true;
    }
    return { ...b, exportWhitelist: next };
  });
}

export function updateBookExportConfig(patch: Partial<ExportPreset>): void {
  updateActiveBook((b) => ({
    ...b,
    exportConfig: { ...b.exportConfig, ...patch },
  }));
}

// ============================================================================
// Full-Text Search (SQLCipher FTS5 on Android + Instant In-Memory Fallback)
// ============================================================================

export interface SearchResultItem {
  chapterId: string;
  chapterTitle: string;
  sceneNodeId: string;
  snippet: string;
  matchCount: number;
}

export async function searchActiveBook(query: string): Promise<SearchResultItem[]> {
  const q = query.trim();
  const book = activeBook.value;
  if (!q || !book) return [];

  // Prefer native SQLCipher FTS5 when running on Android
  if (PlatformBridge.isNative()) {
    try {
      const hits: NativeSearchHit[] = await PlatformBridge.searchFts(book.id, q, 30);
      if (hits.length > 0) {
        return hits.map((h) => ({
          chapterId: h.chapterId,
          chapterTitle: book.chapters[h.chapterId]?.title ?? '未命名章节',
          sceneNodeId: h.sceneNodeId,
          snippet: h.snippet,
          matchCount: 1,
        }));
      }
    } catch {
      // Fallback to in-memory scan below
    }
  }

  const lowerQ = q.toLowerCase();
  const results: SearchResultItem[] = [];

  for (const vol of [...book.volumes].sort((a, b) => a.volumeIndex - b.volumeIndex)) {
    for (const chId of vol.chapterIds) {
      const ch = book.chapters[chId];
      if (!ch) continue;
      for (const sc of [...ch.scenes].sort((a, b) => a.orderIndex - b.orderIndex)) {
        const activeVer = sc.generations.find((g) => g.id === sc.activeVersionId);
        const text = sc.nodeKind === 'meta_chat' ? sc.authorInputCabin.rawInput : activeVer?.finalProse ?? '';
        if (!text) continue;
        const lowerText = text.toLowerCase();
        const idx = lowerText.indexOf(lowerQ);
        if (idx >= 0) {
          let count = 0;
          let pos = idx;
          while (pos >= 0) {
            count += 1;
            pos = lowerText.indexOf(lowerQ, pos + lowerQ.length);
          }
          const start = Math.max(0, idx - 26);
          const end = Math.min(text.length, idx + q.length + 46);
          const prefix = start > 0 ? '…' : '';
          const suffix = end < text.length ? '…' : '';
          results.push({
            chapterId: ch.id,
            chapterTitle: ch.title,
            sceneNodeId: sc.id,
            snippet: `${prefix}${text.slice(start, end).replace(/\n+/g, ' ')}${suffix}`,
            matchCount: count,
          });
        }
      }
    }
  }
  return results;
}

// ============================================================================
// .nbox Whole-Book JSON Backup Export & Import
// ============================================================================

export async function exportNboxBackup(): Promise<void> {
  const book = activeBook.value;
  if (!book) return;
  const payload = JSON.stringify({ format: 'novelbox_book_v1', exportedAt: Date.now(), book }, null, 2);
  const safeName = (book.title || 'novelbox').replace(/[\\/:*?"<>|]/g, '_');
  const res = await PlatformBridge.exportFile({
    fileName: `${safeName}.nbox.json`,
    mimeType: 'application/json',
    encoding: 'utf-8',
    content: payload,
    shareAfterSave: true,
  });
  pushToast(`已导出整书备份：${res.savedPath}`, 'success');
}

export function importNboxBackupJson(jsonText: string): boolean {
  try {
    const parsed = JSON.parse(jsonText) as { book?: Book } & Partial<Book>;
    const candidate = parsed.book ?? (parsed.id && parsed.chapters ? (parsed as Book) : null);
    if (!candidate || !candidate.title || !candidate.chapters || !Array.isArray(candidate.volumes)) {
      pushToast('备份文件格式无效，缺少必要书稿结构', 'error');
      return false;
    }
    const importedBook: Book = {
      ...candidate,
      id: books.value.some((b) => b.id === candidate.id) ? uid('book_imp') : candidate.id,
      tphCalibration: candidate.tphCalibration ?? createDefaultTphCalibration(),
      updatedAt: Date.now(),
    };
    books.value = [importedBook, ...books.value];
    switchBook(importedBook.id);
    void syncBookSearchIndex(importedBook);
    pushToast(`成功导入作品《${importedBook.title}》`, 'success');
    return true;
  } catch (err) {
    pushToast(`导入失败：${err instanceof Error ? err.message : 'JSON 解析错误'}`, 'error');
    return false;
  }
}

// ============================================================================
// Export Execution (TXT / MD / EPUB 3.0)
// ============================================================================

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function executeNovelExport(): Promise<void> {
  const book = activeBook.value;
  if (!book) return;
  const preset = book.exportConfig;
  const result = runExportPipeline(book, preset);
  const safeTitle = (book.title || 'novelbox_book').replace(/[\\/:*?"<>|]/g, '_');

  if (preset.format === 'epub' && result.epubBytes) {
    const b64 = uint8ToBase64(result.epubBytes);
    const res = await PlatformBridge.exportFile({
      fileName: `${safeTitle}.epub`,
      mimeType: 'application/epub+zip',
      encoding: 'base64',
      content: b64,
      shareAfterSave: true,
    });
    pushToast(`EPUB 3.0 已导出 (${Math.round(res.byteLength / 1024)} KB)`, 'success');
    return;
  }

  if (preset.format === 'md') {
    const res = await PlatformBridge.exportFile({
      fileName: `${safeTitle}.md`,
      mimeType: 'text/markdown;charset=utf-8',
      encoding: 'utf-8',
      content: result.markdownContent,
      shareAfterSave: true,
    });
    pushToast(`纯净 Markdown 已导出至 ${res.savedPath}`, 'success');
    return;
  }

  const res = await PlatformBridge.exportFile({
    fileName: `${safeTitle}.txt`,
    mimeType: 'text/plain;charset=utf-8',
    encoding: preset.encoding,
    content: result.txtContent,
    shareAfterSave: true,
  });
  pushToast(
    `纯净 TXT (${preset.encoding.toUpperCase()}) 已导出至 ${res.savedPath}`,
    'success',
  );
}

// ============================================================================
// Streaming Helper: Real Provider HTTP SSE OR Offline High-Fidelity Demo Stream
// ============================================================================

function computeEstimatedCost(
  profile: ProviderProfile,
  promptTokens: number,
  cachedPromptTokens: number,
  completionTokens: number,
): number {
  if (profile.isLocalFree) return 0;
  const inPrice = profile.inputPricePerMillionUsd ?? 0;
  const outPrice = profile.outputPricePerMillionUsd ?? 0;
  const uncachedPrompt = Math.max(0, promptTokens - cachedPromptTokens);
  // Cached prompt tokens typically discounted ~80%-90% across DeepSeek/Anthropic/OpenAI
  const cost =
    (uncachedPrompt * inPrice + cachedPromptTokens * inPrice * 0.15 + completionTokens * outPrice) /
    1_000_000;
  return Math.round(cost * 100000) / 100000;
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runSingleLlmPass(params: {
  profile: ProviderProfile;
  messages: CompiledMessage[];
  maxTokens: number;
  temperatureOverride?: number;
  topPOverride?: number;
  isContinuation: boolean;
  previousProseTail: string;
  softDirectives: ParsedTurnAST['softDirectives'];
  openDelim: string;
  closeDelim: string;
  abortController: AbortController;
  onLiveThinking: (delta: string) => void;
  onLiveBeatPlan: (delta: string) => void;
  onLiveProse: (delta: string) => void;
  onLivePreamble: (text: string) => void;
}): Promise<{ result: StreamGuardFinalResult; usage: TokenUsageRecord; aborted: boolean }> {
  const {
    profile,
    messages,
    maxTokens,
    temperatureOverride,
    topPOverride,
    isContinuation,
    previousProseTail,
    softDirectives,
    openDelim,
    closeDelim,
    abortController,
    onLiveThinking,
    onLiveBeatPlan,
    onLiveProse,
    onLivePreamble,
  } = params;

  const apiKey =
    (await PlatformBridge.getApiKey(profile.id)) ?? profile.fallbackApiKey ?? '';
  if (!profile.isLocalFree && !apiKey.trim()) {
    throw new Error(`未配置「${profile.name}」的 API Key（请在设置中填写，或开启离线演示模式）`);
  }

  const built = buildProviderRequestBody(profile, messages, {
    maxTokens,
    stream: true,
    apiKey,
    temperatureOverride,
    topPOverride,
  });

  let liveProseBuf = '';
  let finishReason: string | null = null;
  let promptTokens = 0;
  let cachedPromptTokens = 0;
  let completionTokens = 0;
  let reasoningTokens = 0;
  let wasAborted = false;

  const fsm = new StreamGuardFSM({
    isContinuation,
    previousProseTail,
    softDirectives,
    directiveOpenDelim: openDelim,
    directiveCloseDelim: closeDelim,
    disableRefusalGuard: activeBook.value?.disableRefusalGuard,
    disableOutputScrubbing: activeBook.value?.disableOutputScrubbing,
    onEvent: (ev) => {
      if (ev.type === 'thinking') {
        onLiveThinking(ev.text);
      } else if (ev.type === 'beat_plan') {
        onLiveBeatPlan(ev.text);
      } else if (ev.type === 'meta_preamble') {
        onLivePreamble(ev.text);
      } else if (ev.type === 'prose') {
        liveProseBuf += ev.text;
        onLiveProse(ev.text);
        if (gracefulStopPending && /[。！？!?][”’」』]?$/.test(liveProseBuf.trimEnd())) {
          abortController.abort();
        }
      }
    },
  });

  let sseRemainder = '';

  try {
    await PlatformBridge.streamHttp({
      requestId: uid('req'),
      url: built.url,
      headers: built.headers,
      body: JSON.stringify(built.body),
      signal: abortController.signal,
      onChunk: (rawChunk) => {
        sseRemainder += rawChunk;
        const lines = sseRemainder.split(/\r?\n/);
        sseRemainder = lines.pop() ?? '';
        for (const line of lines) {
          const frame = parseSseLine(line, profile.backend);
          if (!frame) continue;
          if (frame.error) {
            throw new Error(frame.error);
          }
          if (frame.reasoningDelta) {
            fsm.pushReasoningDelta(frame.reasoningDelta);
          }
          if (frame.textDelta || frame.finishReason) {
            if (frame.finishReason) finishReason = frame.finishReason;
            fsm.pushTextDelta(frame.textDelta ?? '', frame.finishReason);
          }
          if (frame.usage) {
            if (frame.usage.promptTokens > 0) promptTokens = frame.usage.promptTokens;
            if (frame.usage.cachedPromptTokens > 0) cachedPromptTokens = frame.usage.cachedPromptTokens;
            if (frame.usage.completionTokens > 0) completionTokens = frame.usage.completionTokens;
            if (frame.usage.reasoningTokens > 0) reasoningTokens = frame.usage.reasoningTokens;
          }
        }
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      wasAborted = true;
    } else if (err instanceof Error && /abort/i.test(err.message)) {
      wasAborted = true;
    } else {
      throw err;
    }
  }

  if (sseRemainder.trim() && !wasAborted) {
    const tailFrame = parseSseLine(sseRemainder, profile.backend);
    if (tailFrame?.textDelta) fsm.pushTextDelta(tailFrame.textDelta, tailFrame.finishReason);
  }

  const finalRes = fsm.finalize(finishReason);
  const estCompletion =
    completionTokens ||
    Math.ceil(
      countEffectiveNovelChars(finalRes.finalProse) *
        (activeBook.value.tphCalibration[profile.tokenizerFamily] ??
          DEFAULT_TPH_BY_FAMILY[profile.tokenizerFamily]),
    );
  const usage: TokenUsageRecord = {
    promptTokens: promptTokens || (lastCompiledPacket.value?.layerTokens.total ?? 1500),
    cachedPromptTokens,
    completionTokens: estCompletion,
    reasoningTokens,
    estimatedCostUsd: computeEstimatedCost(
      profile,
      promptTokens || (lastCompiledPacket.value?.layerTokens.total ?? 1500),
      cachedPromptTokens,
      estCompletion,
    ),
  };

  return { result: finalRes, usage, aborted: wasAborted };
}

async function runDemoMockPass(params: {
  book: Book;
  packet: CompiledPromptPacket;
  ast: ParsedTurnAST;
  targetWords: number;
  round: number;
  isRewrite: boolean;
  previousProseTail: string;
  abortController: AbortController;
  onLiveThinking: (delta: string) => void;
  onLiveBeatPlan: (delta: string) => void;
  onLiveProse: (delta: string) => void;
  onLivePreamble: (text: string) => void;
}): Promise<{ result: StreamGuardFinalResult; usage: TokenUsageRecord; aborted: boolean }> {
  const {
    book,
    packet,
    ast,
    targetWords,
    round,
    isRewrite,
    previousProseTail,
    abortController,
    onLiveThinking,
    onLiveBeatPlan,
    onLiveProse,
    onLivePreamble,
  } = params;

  const activeNames = [
    ...packet.layer1CharacterIds,
    ...packet.layer4CharacterIds,
  ]
    .map((id) => book.characters.find((c) => c.id === id)?.name)
    .filter((n): n is string => Boolean(n));

  const mock = buildDemoMockRawStream({
    book,
    plotGuidance: ast.plotGuidance,
    softInstructions: ast.softDirectives.map((s) => s.instruction),
    targetWords,
    round,
    isRewrite,
    povName: packet.overrides.povLock,
    activeCharNames: activeNames,
    includeSamplePreamble: round === 0,
  });

  let liveProseBuf = '';
  let wasAborted = false;

  const fsm = new StreamGuardFSM({
    isContinuation: round > 0,
    previousProseTail,
    softDirectives: ast.softDirectives,
    directiveOpenDelim: book.directiveOpenDelim,
    directiveCloseDelim: book.directiveCloseDelim,
    onEvent: (ev) => {
      if (ev.type === 'thinking') onLiveThinking(ev.text);
      else if (ev.type === 'beat_plan') onLiveBeatPlan(ev.text);
      else if (ev.type === 'meta_preamble') onLivePreamble(ev.text);
      else if (ev.type === 'prose') {
        liveProseBuf += ev.text;
        onLiveProse(ev.text);
        if (gracefulStopPending && /[。！？!?][”’」』]?$/.test(liveProseBuf.trimEnd())) {
          abortController.abort();
        }
      }
    },
  });

  const wrappedFull = `<think>${mock.thinking}</think>\n${mock.body}`;

  try {
    // Stream in realistic variable-size chunks through the REAL StreamGuardFSM
    let idx = 0;
    while (idx < wrappedFull.length) {
      const step = 6 + Math.floor(Math.random() * 10);
      const piece = wrappedFull.slice(idx, idx + step);
      idx += step;
      fsm.pushTextDelta(piece);
      await sleep(22, abortController.signal);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      wasAborted = true;
    } else {
      throw err;
    }
  }

  const finalRes = fsm.finalize(wasAborted ? 'stop' : 'stop');
  const outChars = countEffectiveNovelChars(finalRes.finalProse);
  const promptTokens = packet.layerTokens.total;
  const cachedPromptTokens = Math.round(promptTokens * Math.min(0.96, packet.estimatedCacheHitRate));
  const usage: TokenUsageRecord = {
    promptTokens,
    cachedPromptTokens,
    completionTokens: Math.ceil(outChars * 0.72),
    reasoningTokens: Math.ceil(mock.thinking.length * 0.65),
    estimatedCostUsd: 0,
  };

  return { result: finalRes, usage, aborted: wasAborted };
}

// ============================================================================
// Main Orchestrator: submitDirectorInput & stopGeneration
// ============================================================================

export async function testProviderConnectionLive(
  profileId: string,
  overrideApiKey?: string,
): Promise<ConnectionTestResult> {
  const profile = settings.value.providers.find((p) => p.id === profileId);
  if (!profile) {
    return { ok: false, latencyMs: 0, error: '未找到该服务商档案' };
  }
  const storedKey = overrideApiKey?.trim() || (await PlatformBridge.getApiKey(profile.id)) || profile.fallbackApiKey || '';
  if (!profile.isLocalFree && !storedKey) {
    return { ok: false, latencyMs: 0, error: '请先输入并保存 API Key 再测试连接' };
  }

  const startedAt = Date.now();
  const built = buildConnectionTestRequest(profile, storedKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let rawAll = '';
  let textPreview = '';
  let sseRemainder = '';
  let statusCode = 200;

  try {
    const res = await PlatformBridge.streamHttp({
      requestId: uid('ping'),
      url: built.url,
      method: 'POST',
      headers: built.headers,
      body: JSON.stringify(built.body),
      timeoutMs: 20000,
      signal: controller.signal,
      onChunk: (chunk) => {
        rawAll += chunk;
        sseRemainder += chunk;
        const lines = sseRemainder.split(/\r?\n/);
        sseRemainder = lines.pop() ?? '';
        for (const line of lines) {
          const frame = parseSseLine(line, profile.backend);
          if (frame?.error) {
            throw new Error(frame.error);
          }
          if (frame?.textDelta) {
            textPreview += frame.textDelta;
            if (textPreview.length >= 24) {
              controller.abort();
            }
          }
        }
      },
    });
    statusCode = res.statusCode;
  } catch (err) {
    const isAbortWithReply =
      textPreview.trim().length > 0 &&
      ((err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && /abort/i.test(err.message)));
    if (!isAbortWithReply) {
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        latencyMs,
        error: /abort/i.test(msg) ? '连接超时（20秒无响应），请检查网络、代理或 BaseURL' : msg.slice(0, 260),
      };
    }
  } finally {
    clearTimeout(timer);
  }

  if (sseRemainder.trim()) {
    const tailFrame = parseSseLine(sseRemainder, profile.backend);
    if (tailFrame?.error) {
      return { ok: false, latencyMs: Date.now() - startedAt, error: tailFrame.error };
    }
    if (tailFrame?.textDelta) textPreview += tailFrame.textDelta;
  }

  const latencyMs = Date.now() - startedAt;
  if (!textPreview.trim() && rawAll.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(rawAll) as Record<string, unknown>;
      if (obj.error) {
        const errMsg =
          typeof obj.error === 'string'
            ? obj.error
            : JSON.stringify(obj.error).slice(0, 240);
        return { ok: false, latencyMs, statusCode, error: errMsg };
      }
      textPreview = '模型返回有效响应';
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    latencyMs,
    statusCode,
    replyPreview: textPreview.trim().slice(0, 40) || 'OK',
  };
}

export async function fetchProviderModelsLive(
  profileId: string,
  overrideApiKey?: string,
): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const profile = settings.value.providers.find((p) => p.id === profileId);
  if (!profile) return { ok: false, models: [], error: '未找到服务商' };
  const storedKey = overrideApiKey?.trim() || (await PlatformBridge.getApiKey(profile.id)) || profile.fallbackApiKey || '';
  const req = buildModelsListRequest(profile, storedKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let bodyText = '';

  try {
    await PlatformBridge.streamHttp({
      requestId: uid('models'),
      url: req.url,
      method: 'GET',
      headers: req.headers,
      timeoutMs: 15000,
      signal: controller.signal,
      onChunk: (chunk) => {
        bodyText += chunk;
      },
    });
    clearTimeout(timer);
    const models = parseModelsListResponse(profile.backend, bodyText);
    if (models.length === 0) {
      return { ok: false, models: [], error: '接口返回成功但未解析到模型列表，请手动填写 Model ID' };
    }
    return { ok: true, models };
  } catch (err) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, models: [], error: msg.slice(0, 220) };
  }
}

// ============================================================================
// AI Smart Extractors (v1.2.0): World Passage -> Lorebook & Bio -> Character
// ============================================================================

async function resolveWorkingUtilityProfile(): Promise<{
  profile: ProviderProfile;
  apiKey: string;
}> {
  const cfg = settings.value;
  const candidates: ProviderProfile[] = [];
  const primary = primaryProvider.value;
  if (primary) candidates.push(primary);
  const analyzer = cfg.providers.find((p) => p.id === cfg.routing.analyzerProfileId);
  if (analyzer && !candidates.some((c) => c.id === analyzer.id)) candidates.push(analyzer);
  for (const p of cfg.providers) {
    if (!candidates.some((c) => c.id === p.id)) candidates.push(p);
  }

  for (const p of candidates) {
    const key = ((await PlatformBridge.getApiKey(p.id)) ?? p.fallbackApiKey ?? '').trim();
    if (p.isLocalFree || key.length > 0) {
      return { profile: p, apiKey: key };
    }
  }

  throw new Error(
    `未检测到已配置 API Key 的模型引擎（请前往「设置 → 引擎」填写 API Key，或开启「离线演示模式」本地体验）`,
  );
}

async function runUtilityLlmCompletion(
  messages: CompiledMessage[],
  maxTokens = 6000,
): Promise<{ text: string; finishReason: string }> {
  const { profile, apiKey } = await resolveWorkingUtilityProfile();
  const cap = profile.maxOutputTokensCap || 8192;
  const effectiveMaxTokens = Math.min(cap, Math.max(4096, maxTokens));
  const built = buildProviderRequestBody(profile, messages, {
    maxTokens: effectiveMaxTokens,
    stream: true,
    apiKey,
    temperatureOverride: 0.3,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 110000);
  let sseRemainder = '';
  let assembled = '';
  let reasoningBuf = '';
  let lastFinishReason = '';
  let rawAll = '';

  try {
    await PlatformBridge.streamHttp({
      requestId: uid('extract'),
      url: built.url,
      method: 'POST',
      headers: built.headers,
      body: JSON.stringify(built.body),
      timeoutMs: 110000,
      signal: controller.signal,
      onChunk: (rawChunk) => {
        rawAll += rawChunk;
        sseRemainder += rawChunk;
        const lines = sseRemainder.split(/\r?\n/);
        sseRemainder = lines.pop() ?? '';
        for (const line of lines) {
          const frame = parseSseLine(line, profile.backend);
          if (!frame) continue;
          if (frame.error) {
            throw new Error(frame.error);
          }
          if (frame.textDelta) {
            assembled += frame.textDelta;
          }
          if (frame.reasoningDelta) {
            reasoningBuf += frame.reasoningDelta;
          }
          if (frame.finishReason) {
            lastFinishReason = frame.finishReason;
          }
        }
      },
    });
  } finally {
    clearTimeout(timer);
  }

  if (sseRemainder.trim()) {
    const tail = parseSseLine(sseRemainder, profile.backend);
    if (tail?.textDelta) assembled += tail.textDelta;
    if (tail?.reasoningDelta) reasoningBuf += tail.reasoningDelta;
    if (tail?.finishReason) lastFinishReason = tail.finishReason;
  }

  if (assembled.trim()) {
    return { text: assembled, finishReason: lastFinishReason };
  }

  // Safely unwrap non-SSE JSON, Gemini arrays, or unrecognized SSE frames (NEVER return raw `data:` lines!)
  const unwrapped = unwrapRawLlmTransport(rawAll);
  if (unwrapped.trim() && !/^\s*data:\s*[\[{]/.test(unwrapped)) {
    return { text: unwrapped, finishReason: lastFinishReason };
  }

  if (reasoningBuf.trim()) {
    return { text: reasoningBuf, finishReason: lastFinishReason };
  }

  return { text: '', finishReason: lastFinishReason };
}

export async function extractLoreFromPassageWithAi(
  worldPassage: string,
): Promise<LoreExtractionResult> {
  const trimmed = worldPassage.trim();
  if (!trimmed) {
    return { ok: false, entries: [], warnings: ['请先输入一段世界观行文描述'] };
  }

  if (settings.value.demoMockMode) {
    await sleep(350);
    return buildDemoLoreExtract(trimmed);
  }

  const book = activeBook.value;
  const bookHint = book
    ? `书名《${book.title}》，题材：${book.genre || '通用'}。总大纲摘录：${book.baseOutlinePrompt.slice(0, 220)}`
    : undefined;

  const messages = buildLoreExtractPrompt(trimmed, bookHint);
  const reply = await runUtilityLlmCompletion(messages, 6000);
  const parsed = parseLoreExtractResponse(reply.text);
  if (parsed.ok && parsed.entries.length > 0) {
    return parsed;
  }

  // Zero-failure salvage when upstream model outputs prose or empty content
  const salvaged = buildDemoLoreExtract(trimmed);
  return {
    ...salvaged,
    warnings: [
      `模型未返回标准世界书 JSON${reply.finishReason ? `（${reply.finishReason}）` : ''}，已自动切换全格式引擎完成本地提炼`,
    ],
  };
}

export function extractCharacterLocally(
  rawBioText: string,
  existingCharId?: string,
): CharacterExtractionResult {
  return parseCharacterFromAnyText(rawBioText, existingCharId);
}

export async function extractCharacterFromBioWithAi(
  rawBioText: string,
  existingCharId?: string,
): Promise<CharacterExtractionResult> {
  const trimmed = rawBioText.trim();
  if (!trimmed) {
    return {
      ok: false,
      character: buildDemoCharacterExtract('', existingCharId).character,
      warnings: ['请先粘贴或导入角色设定文本'],
    };
  }

  if (settings.value.demoMockMode) {
    await sleep(350);
    return parseCharacterFromAnyText(trimmed, existingCharId);
  }

  const book = activeBook.value;
  const existingNames = book?.characters.map((c) => c.name).filter(Boolean) ?? [];
  const messages = buildCharacterExtractPrompt(trimmed, book?.genre, existingNames);
  const reply = await runUtilityLlmCompletion(messages, 6400);

  if (reply.text.trim()) {
    const parsed = parseCharacterExtractResponse(reply.text, existingCharId);
    if (parsed.ok && (parsed.character.name || (parsed.character.customSlots?.length ?? 0) > 0)) {
      // If model forgot the name on a valid extraction, salvage name from original text
      if (!parsed.character.name) {
        const localHint = parseCharacterFromAnyText(trimmed, existingCharId);
        parsed.character.name = localHint.character.name;
      }
      return parsed;
    }

    // If model replied with structured Markdown/prose instead of JSON (and not a refusal), parse it directly
    const looksLikeRefusal = /(?:抱歉|无法|不能|安全政策|违反|I cannot|I'm sorry|as an AI)/i.test(
      reply.text.slice(0, 120),
    );
    if (!looksLikeRefusal && reply.text.trim().length >= 40) {
      const fromModelProse = parseCharacterFromAnyText(reply.text, existingCharId);
      if (fromModelProse.ok && fromModelProse.character.name && fromModelProse.character.name !== '未命名角色') {
        return {
          ...fromModelProse,
          warnings: ['模型以非 JSON 格式回复，已自动兼容解析并填表'],
        };
      }
    }
  }

  // Zero-failure universal fallback: parse user's original text regardless of format (or no format!)
  const salvaged = parseCharacterFromAnyText(trimmed, existingCharId);
  const reasonNote = reply.finishReason
    ? `上游状态: ${reply.finishReason}`
    : '模型未输出有效 JSON';
  return {
    ...salvaged,
    warnings: [`${reasonNote}，已自动启用全格式引擎完整提取人设并按需生成槽位`],
  };
}

export function stopGeneration(gracefulSentenceEnd: boolean): void {
  if (!streamingState.value.active) return;
  if (gracefulSentenceEnd) {
    gracefulStopPending = true;
    streamingState.value = {
      ...streamingState.value,
      gracefulStopRequested: true,
      statusNote: '等待当前句子自然收尾后停止…',
    };
    pushToast('将在当前句尾自然停笔', 'info');
  } else {
    gracefulStopPending = false;
    currentAbortController?.abort();
    pushToast('已立即中断生成', 'warn');
  }
}

export async function submitDirectorInput(
  rawInput: string,
  overrideIntent?: ExecutionIntent,
): Promise<void> {
  if (streamingState.value.active) {
    pushToast('正在创作生成中，请先等待或停止当前轮次', 'warn');
    return;
  }

  const book = activeBook.value;
  const chapter = activeChapter.value;
  if (!book || !chapter) return;

  const trimmedRaw = rawInput.trim();
  if (!trimmedRaw) {
    pushToast('请输入剧情指令或导演批注', 'warn');
    return;
  }

  const ast = parseDirectiveInput(trimmedRaw, book.directiveOpenDelim, book.directiveCloseDelim);

  const firstError = ast.diagnostics.find((d) => d.severity === 'error');
  if (firstError) {
    pushToast(firstError.message, 'error', 4000);
    return;
  }

  // Handle AMBIGUOUS_PURE_DIRECTIVE via user confirmation modal
  if (!overrideIntent && ast.intent === 'AMBIGUOUS_PURE_DIRECTIVE') {
    pendingAmbiguousAst.value = ast;
    return;
  }

  const effectiveIntent: ExecutionIntent = overrideIntent ?? ast.intent;
  const effectiveAst: ParsedTurnAST = { ...ast, intent: effectiveIntent };
  const overrides = extractDirectiveOverrides(effectiveAst, book.sceneScopedDirectives);

  // Persist scene-level `!` directives if changed
  if (JSON.stringify(overrides.mergedSceneDirectives) !== JSON.stringify(book.sceneScopedDirectives)) {
    updateActiveBook((b) => ({
      ...b,
      sceneScopedDirectives: overrides.mergedSceneDirectives,
    }));
  }

  // CONFIG_ONLY -> apply directives cleanly with zero LLM cost
  if (effectiveIntent === 'CONFIG_ONLY') {
    if (overrides.targetWords) {
      updateActiveChapter((c) => ({ ...c, targetWordCount: overrides.targetWords! }));
    }
    composerText.value = '';
    pushToast(
      `已应用配置指令${overrides.targetWords ? `（本章目标字数：${overrides.targetWords}字）` : ''}${overrides.povLock ? `（视角锁：${overrides.povLock}）` : ''}`,
      'success',
    );
    return;
  }

  // Resolve target scene & revision context
  const sortedManuscriptScenes = [...chapter.scenes]
    .filter((s) => s.nodeKind !== 'meta_chat' && s.includeInManuscript)
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const lastScene = sortedManuscriptScenes[sortedManuscriptScenes.length - 1];
  const lastActiveVer = lastScene?.generations.find((g) => g.id === lastScene.activeVersionId);

  const isRevisionIntent =
    effectiveIntent === 'REWRITE_LAST_TURN' ||
    effectiveIntent === 'EXPAND_LAST_TURN' ||
    effectiveIntent === 'CONDENSE_LAST_TURN';

  const isContinueIntent = effectiveIntent === 'CONTINUE_PROSE';

  let targetSceneId: string;
  let excludeSceneNodeId: string | undefined;
  let lastTurnProseForRevision: string | undefined;
  let parentVersionId: string | null = lastActiveVer?.id ?? null;

  if (isRevisionIntent && lastScene && lastActiveVer) {
    targetSceneId = lastScene.id;
    excludeSceneNodeId = lastScene.id;
    lastTurnProseForRevision = lastActiveVer.finalProse;
    parentVersionId = lastActiveVer.parentVersionId;
  } else {
    targetSceneId = uid('scene');
  }

  // Resolve provider profile (supporting 【模型:...】 override)
  const cfg = settings.value;
  let overrideProfileId: string | undefined;
  if (overrides.modelOverride) {
    const q = overrides.modelOverride.toLowerCase();
    const matched = cfg.providers.find(
      (p) =>
        p.id.toLowerCase() === q ||
        p.name.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q),
    );
    if (matched) overrideProfileId = matched.id;
  }
  const activeProfile =
    cfg.providers.find((p) => p.id === (overrideProfileId ?? cfg.routing.primaryProfileId)) ??
    cfg.providers[0];

  const isDemo = cfg.demoMockMode;

  // Compile 4-layer cache-friendly prompt pyramid
  const currentBookSnapshot = activeBook.value;
  const packet = compilePromptPacket({
    book: currentBookSnapshot,
    chapterId: chapter.id,
    ast: effectiveAst,
    currentDynamicStates: currentDynamicStates.value,
    previousActiveTtl: activeTtlByBook.value[currentBookSnapshot.id] ?? {},
    tokenizerFamily: activeProfile.tokenizerFamily,
    excludeSceneNodeId,
    lastTurnProseForRevision,
  });
  lastCompiledPacket.value = packet;

  const targetWords =
    overrides.targetWords ??
    chapter.targetWordCount ??
    currentBookSnapshot.defaultTargetWords ??
    1500;

  // Prepare SceneNode (if new) & streaming state
  const newVersionId = uid('ver');
  const nextVersionIndex =
    isRevisionIntent && lastScene ? lastScene.generations.length + 1 : 1;

  if (!(isRevisionIntent && lastScene)) {
    const nextOrder =
      chapter.scenes.length > 0 ? Math.max(...chapter.scenes.map((s) => s.orderIndex)) + 1 : 0;
    const pinnedIds = [
      ...packet.layer1CharacterIds,
      ...packet.layer4CharacterIds,
    ];
    const newScene: SceneNode = {
      id: targetSceneId,
      chapterId: chapter.id,
      orderIndex: nextOrder,
      nodeKind: 'manuscript',
      includeInManuscript: true,
      authorInputCabin: {
        rawInput: trimmedRaw,
        ast: effectiveAst,
        pinnedEntityIds: pinnedIds,
      },
      generations: [],
      activeVersionId: null,
      createdAt: Date.now(),
    };
    updateActiveChapter((c) => ({ ...c, scenes: [...c.scenes, newScene] }));
  }

  composerText.value = '';
  pendingAmbiguousAst.value = null;
  gracefulStopPending = false;
  currentAbortController = new AbortController();

  streamingState.value = {
    active: true,
    sceneNodeId: targetSceneId,
    versionId: newVersionId,
    modelLabel: isDemo ? `仿真演练 · ${activeProfile.model}` : activeProfile.name,
    round: 0,
    maxRounds: currentBookSnapshot.enableAutoContinue ? 3 : 0,
    targetWords,
    currentWords: 0,
    thinkingText: '',
    beatPlanText: '',
    proseText: '',
    preambleStripped: '',
    gracefulStopRequested: false,
    statusNote: isContinueIntent
      ? '无缝续写中…'
      : isRevisionIntent
        ? '精修重绘新版本…'
        : '构思与执笔中…',
    isDemoStream: isDemo,
  };

  let accumulatedProse = '';
  let accumulatedThinking = '';
  let accumulatedBeatPlan = '';
  let accumulatedPreamble = '';
  let accumulatedPostscript = '';
  let totalSeamDedup = 0;
  let totalUsage: TokenUsageRecord = {
    promptTokens: 0,
    cachedPromptTokens: 0,
    completionTokens: 0,
    reasoningTokens: 0,
    estimatedCostUsd: 0,
  };
  let usedModelId = isDemo ? `${activeProfile.model} (demo)` : activeProfile.model;
  let usedProfile: ProviderProfile = activeProfile;
  let continuationRoundsDone = 0;
  let abortedByUser = false;

  try {
    // -------------------- PASS 1 --------------------
    let pass1Result: StreamGuardFinalResult;
    let pass1Usage: TokenUsageRecord;

    if (isDemo) {
      const demoOut = await runDemoMockPass({
        book: currentBookSnapshot,
        packet,
        ast: effectiveAst,
        targetWords,
        round: 0,
        isRewrite: isRevisionIntent,
        previousProseTail: lastActiveVer?.finalProse.slice(-220) ?? '',
        abortController: currentAbortController,
        onLiveThinking: (d) => {
          accumulatedThinking += d;
          streamingState.value = { ...streamingState.value, thinkingText: accumulatedThinking };
        },
        onLiveBeatPlan: (d) => {
          accumulatedBeatPlan += d;
          streamingState.value = { ...streamingState.value, beatPlanText: accumulatedBeatPlan };
        },
        onLivePreamble: (t) => {
          accumulatedPreamble += t;
          streamingState.value = { ...streamingState.value, preambleStripped: accumulatedPreamble };
        },
        onLiveProse: (d) => {
          accumulatedProse += d;
          streamingState.value = {
            ...streamingState.value,
            proseText: accumulatedProse,
            currentWords: countEffectiveNovelChars(accumulatedProse),
          };
        },
      });
      pass1Result = demoOut.result;
      pass1Usage = demoOut.usage;
      abortedByUser = demoOut.aborted;
    } else {
      const fallbackRes = await executeWithFallback({
        profiles: cfg.providers,
        routing: cfg.routing,
        overrideProfileId,
        onFallbackSwitch: (ev) => {
          accumulatedProse = '';
          accumulatedThinking = '';
          streamingState.value = {
            ...streamingState.value,
            proseText: '',
            thinkingText: '',
            modelLabel: ev.toProfile.name,
            statusNote: `已自动切换至备用引擎「${ev.toProfile.name}」…`,
          };
          pushToast(`主模型异常/拒答，已切换至「${ev.toProfile.name}」`, 'warn');
        },
        invokeProfile: async (profile) => {
          accumulatedProse = '';
          accumulatedThinking = '';
          accumulatedBeatPlan = '';
          accumulatedPreamble = '';
          streamingState.value = {
            ...streamingState.value,
            modelLabel: profile.name,
            proseText: '',
            thinkingText: '',
          };
          const passMaxTokens = computePassMaxTokens({
            remainingTargetWords: targetWords,
            tokenizerFamily: profile.tokenizerFamily,
            tphCalibration: currentBookSnapshot.tphCalibration,
            maxOutputTokensCap: profile.maxOutputTokensCap,
            isReasoningModel: /r1|reasoner|think|o3|o1/i.test(profile.model),
          });
          const out = await runSingleLlmPass({
            profile,
            messages: packet.messages,
            maxTokens: passMaxTokens,
            temperatureOverride: overrides.temperatureOverride,
            topPOverride: overrides.topPOverride,
            isContinuation: isContinueIntent,
            previousProseTail: lastActiveVer?.finalProse.slice(-220) ?? '',
            softDirectives: effectiveAst.softDirectives,
            openDelim: currentBookSnapshot.directiveOpenDelim,
            closeDelim: currentBookSnapshot.directiveCloseDelim,
            abortController: currentAbortController!,
            onLiveThinking: (d) => {
              accumulatedThinking += d;
              streamingState.value = { ...streamingState.value, thinkingText: accumulatedThinking };
            },
            onLiveBeatPlan: (d) => {
              accumulatedBeatPlan += d;
              streamingState.value = { ...streamingState.value, beatPlanText: accumulatedBeatPlan };
            },
            onLivePreamble: (t) => {
              accumulatedPreamble += t;
              streamingState.value = { ...streamingState.value, preambleStripped: accumulatedPreamble };
            },
            onLiveProse: (d) => {
              accumulatedProse += d;
              streamingState.value = {
                ...streamingState.value,
                proseText: accumulatedProse,
                currentWords: countEffectiveNovelChars(accumulatedProse),
              };
            },
          });
          abortedByUser = out.aborted;
          return { result: out.result, usage: out.usage };
        },
      });

      if (!fallbackRes.ok || !fallbackRes.result) {
        throw new Error(fallbackRes.error || '所有配置引擎均未能完成生成');
      }
      pass1Result = fallbackRes.result;
      pass1Usage = fallbackRes.usage ?? totalUsage;
      if (fallbackRes.profileUsed) {
        usedProfile = fallbackRes.profileUsed;
        usedModelId = fallbackRes.profileUsed.model;
      }
    }

    accumulatedProse = pass1Result.finalProse;
    accumulatedThinking = pass1Result.thinking;
    accumulatedBeatPlan = pass1Result.beatPlan;
    accumulatedPreamble = pass1Result.metaPreamble;
    accumulatedPostscript = pass1Result.metaPostscript;
    totalSeamDedup += pass1Result.seamDedupTrimmed;
    totalUsage = { ...pass1Usage };

    let lastRoundDelta = countEffectiveNovelChars(accumulatedProse);

    // -------------------- AUTO-CONTINUATION LOOP --------------------
    while (
      !abortedByUser &&
      currentBookSnapshot.enableAutoContinue &&
      continuationRoundsDone < 3
    ) {
      const decision = evaluateContinuationNeed({
        accumulatedProse,
        targetWords,
        continuationRoundsCompleted: continuationRoundsDone,
        lastRoundDeltaChars: lastRoundDelta,
        maxRounds: 3,
        enableSummaryTailRollback: currentBookSnapshot.enableSummaryTailRollback,
      });

      if (!decision.shouldContinue) break;

      if (decision.retractChars > 0) {
        accumulatedProse = decision.cleanBaseProse;
        streamingState.value = {
          ...streamingState.value,
          proseText: accumulatedProse,
          statusNote: `已回滚总结尾，正在第 ${continuationRoundsDone + 1} 轮无缝续写…`,
        };
      } else {
        streamingState.value = {
          ...streamingState.value,
          round: continuationRoundsDone + 1,
          statusNote: `字数进度 ${decision.currentWords}/${targetWords}，第 ${continuationRoundsDone + 1} 轮无缝续写…`,
        };
      }

      const contMessages = compileContinuationMessages({
        baseMessages: packet.messages,
        accumulatedProse,
        remainingWords: decision.remainingWords,
        mode: usedProfile.supportsPrefill ? 'prefill' : 'chat_tail',
      });

      let roundProseLive = '';
      let contRes: StreamGuardFinalResult;
      let contUsage: TokenUsageRecord;

      if (isDemo) {
        const demoCont = await runDemoMockPass({
          book: currentBookSnapshot,
          packet,
          ast: effectiveAst,
          targetWords: decision.remainingWords,
          round: continuationRoundsDone + 1,
          isRewrite: false,
          previousProseTail: accumulatedProse.slice(-220),
          abortController: currentAbortController,
          onLiveThinking: (d) => {
            accumulatedThinking += `\n${d}`;
            streamingState.value = { ...streamingState.value, thinkingText: accumulatedThinking };
          },
          onLiveBeatPlan: () => {},
          onLivePreamble: () => {},
          onLiveProse: (d) => {
            roundProseLive += d;
            const preview = joinContinuationProse(accumulatedProse, roundProseLive);
            streamingState.value = {
              ...streamingState.value,
              proseText: preview,
              currentWords: countEffectiveNovelChars(preview),
            };
          },
        });
        contRes = demoCont.result;
        contUsage = demoCont.usage;
        abortedByUser = demoCont.aborted;
      } else {
        const contMaxTokens = computePassMaxTokens({
          remainingTargetWords: decision.remainingWords,
          tokenizerFamily: usedProfile.tokenizerFamily,
          tphCalibration: currentBookSnapshot.tphCalibration,
          maxOutputTokensCap: usedProfile.maxOutputTokensCap,
          isReasoningModel: /r1|reasoner|think|o3|o1/i.test(usedProfile.model),
        });
        const realCont = await runSingleLlmPass({
          profile: usedProfile,
          messages: contMessages,
          maxTokens: contMaxTokens,
          temperatureOverride: overrides.temperatureOverride,
          topPOverride: overrides.topPOverride,
          isContinuation: true,
          previousProseTail: accumulatedProse.slice(-220),
          softDirectives: effectiveAst.softDirectives,
          openDelim: currentBookSnapshot.directiveOpenDelim,
          closeDelim: currentBookSnapshot.directiveCloseDelim,
          abortController: currentAbortController,
          onLiveThinking: (d) => {
            accumulatedThinking += d;
            streamingState.value = { ...streamingState.value, thinkingText: accumulatedThinking };
          },
          onLiveBeatPlan: () => {},
          onLivePreamble: () => {},
          onLiveProse: (d) => {
            roundProseLive += d;
            const preview = joinContinuationProse(accumulatedProse, roundProseLive);
            streamingState.value = {
              ...streamingState.value,
              proseText: preview,
              currentWords: countEffectiveNovelChars(preview),
            };
          },
        });
        contRes = realCont.result;
        contUsage = realCont.usage;
        abortedByUser = realCont.aborted;
      }

      if (contRes.status === 'refusal_detected') break;

      const beforeLen = countEffectiveNovelChars(accumulatedProse);
      accumulatedProse = joinContinuationProse(accumulatedProse, contRes.finalProse);
      const afterLen = countEffectiveNovelChars(accumulatedProse);
      lastRoundDelta = Math.max(0, afterLen - beforeLen);
      totalSeamDedup += contRes.seamDedupTrimmed;
      if (contRes.metaPostscript) {
        accumulatedPostscript = [accumulatedPostscript, contRes.metaPostscript]
          .filter(Boolean)
          .join('\n');
      }

      totalUsage = {
        promptTokens: totalUsage.promptTokens + contUsage.promptTokens,
        cachedPromptTokens: totalUsage.cachedPromptTokens + contUsage.cachedPromptTokens,
        completionTokens: totalUsage.completionTokens + contUsage.completionTokens,
        reasoningTokens: totalUsage.reasoningTokens + contUsage.reasoningTokens,
        estimatedCostUsd:
          Math.round((totalUsage.estimatedCostUsd + contUsage.estimatedCostUsd) * 100000) / 100000,
      };

      continuationRoundsDone += 1;
    }

    // -------------------- COMMIT FINAL VERSION & SNAPSHOT --------------------
    const finalCharCount = countEffectiveNovelChars(accumulatedProse);
    if (!accumulatedProse.trim()) {
      // Remove empty newly-created scene
      if (!(isRevisionIntent && lastScene)) {
        updateActiveChapter((c) => ({
          ...c,
          scenes: c.scenes.filter((s) => s.id !== targetSceneId),
        }));
      }
      throw new Error('本轮未产出有效正文内容');
    }

    const segments: GenerationSegment[] = [];
    let segIdx = 0;
    if (accumulatedThinking) {
      segments.push({
        id: uid('seg'),
        versionId: newVersionId,
        seqIndex: segIdx++,
        kind: 'thinking',
        content: accumulatedThinking,
        seamDedupTrimmed: 0,
      });
    }
    if (accumulatedBeatPlan) {
      segments.push({
        id: uid('seg'),
        versionId: newVersionId,
        seqIndex: segIdx++,
        kind: 'beat_plan',
        content: accumulatedBeatPlan,
        seamDedupTrimmed: 0,
      });
    }
    if (accumulatedPreamble) {
      segments.push({
        id: uid('seg'),
        versionId: newVersionId,
        seqIndex: segIdx++,
        kind: 'meta_preamble',
        content: accumulatedPreamble,
        seamDedupTrimmed: 0,
      });
    }
    segments.push({
      id: uid('seg'),
      versionId: newVersionId,
      seqIndex: segIdx++,
      kind: 'prose_body',
      content: accumulatedProse,
      seamDedupTrimmed: totalSeamDedup,
    });
    if (accumulatedPostscript) {
      segments.push({
        id: uid('seg'),
        versionId: newVersionId,
        seqIndex: segIdx++,
        kind: 'meta_postscript',
        content: accumulatedPostscript,
        seamDedupTrimmed: 0,
      });
    }

    const newVersion: GenerationVersion = {
      id: newVersionId,
      sceneNodeId: targetSceneId,
      parentVersionId,
      versionIndex: nextVersionIndex,
      actualModelId: usedModelId,
      status: abortedByUser ? 'aborted' : 'completed',
      finalProse: accumulatedProse,
      isHumanEdited: false,
      charCount: finalCharCount,
      continuationRounds: continuationRoundsDone,
      segments,
      tokenUsage: totalUsage,
      createdAt: Date.now(),
    };

    // Clone parent dynamic state snapshot 1:1 to new versionId (zero cross-branch pollution)
    const parentStates =
      (parentVersionId && currentBookSnapshot.versionSnapshots[parentVersionId]?.characterStates) ||
      currentBookSnapshot.baselineState;

    const newSnapshot: DynamicStateSnapshot = {
      id: uid('snap'),
      versionId: newVersionId,
      createdAt: Date.now(),
      confirmStatus: 'baseline',
      characterStates: JSON.parse(JSON.stringify(parentStates)),
    };

    const updatedTph = updateFamilyTphCalibration(
      currentBookSnapshot.tphCalibration,
      usedProfile.tokenizerFamily,
      finalCharCount,
      totalUsage.completionTokens,
    );

    updateActiveBook((b) => {
      const ch = b.chapters[chapter.id];
      if (!ch) return b;
      return {
        ...b,
        tphCalibration: updatedTph,
        versionSnapshots: {
          ...b.versionSnapshots,
          [newVersionId]: newSnapshot,
        },
        chapters: {
          ...b.chapters,
          [chapter.id]: {
            ...ch,
            scenes: ch.scenes.map((s) =>
              s.id === targetSceneId
                ? {
                    ...s,
                    generations: [...s.generations, newVersion],
                    activeVersionId: newVersionId,
                  }
                : s,
            ),
          },
        },
      };
    });

    activeTtlByBook.value = {
      ...activeTtlByBook.value,
      [currentBookSnapshot.id]: packet.nextActiveTtl,
    };

    recordTodayChars(finalCharCount);
    recordBookUsageStats(currentBookSnapshot.id, totalUsage);

    // Sync FTS5 search index
    const finalBook = activeBook.value;
    const finalCh = finalBook.chapters[chapter.id];
    const finalScene = finalCh?.scenes.find((s) => s.id === targetSceneId);
    if (finalCh && finalScene) {
      void syncSceneSearchIndex(finalBook, finalCh, finalScene);
    }

    // Run zero-cost L1 OOC lint immediately
    const l1Issues = runL1OocCheck(accumulatedProse, overrides.bannedWords, packet.overrides.unpinnedCastNames);
    if (l1Issues.length > 0) {
      pushToast(`本轮完成 (${finalCharCount}字) · L1 体检发现 ${l1Issues.length} 处提醒`, 'warn', 4000);
    } else {
      pushToast(
        `已完成 ${finalCharCount} 字${continuationRoundsDone > 0 ? `（自动续写 ${continuationRoundsDone} 轮）` : ''}${accumulatedPreamble ? ' · 已净化开场白' : ''}`,
        'success',
      );
    }

    // Respect PostTurnAnalyzer 3-tier gate + local GPU cache lock
    const analyzerProfile = cfg.providers.find((p) => p.id === cfg.routing.analyzerProfileId);
    const gate = shouldRunPostTurnAnalyzer({
      routing: cfg.routing,
      primaryProfile: usedProfile,
      analyzerProfile,
      isChapterEnd: false,
      manualTrigger: false,
    });
    if (gate.shouldRun) {
      void runPostTurnAnalysis(newVersionId, false);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pushToast(`生成中止：${msg}`, 'error', 4500);
    // Clean up empty newly created scene on failure
    if (!(isRevisionIntent && lastScene)) {
      updateActiveChapter((c) => ({
        ...c,
        scenes: c.scenes.filter((s) => s.id !== targetSceneId || s.generations.length > 0),
      }));
    }
  } finally {
    currentAbortController = null;
    gracefulStopPending = false;
    streamingState.value = createEmptyStreamingState();
  }
}

// ============================================================================
// Inline Surgical Diff Rewrite (compileInlineRewritePrompt + fast-diff)
// ============================================================================

export function openInlineRewrite(
  sceneNodeId: string,
  versionId: string,
  selectionStart: number,
  selectionEnd: number,
  originalSelection: string,
): void {
  inlineRewriteState.value = {
    sceneNodeId,
    versionId,
    selectionStart,
    selectionEnd,
    originalSelection,
    instruction: '',
    rewrittenSelection: '',
    loading: false,
  };
}

export function closeInlineRewrite(): void {
  inlineRewriteState.value = null;
}

export async function runInlineRewrite(
  sceneNodeId: string,
  selectedText: string,
  instruction: string,
  explicitRange?: { start: number; end: number },
): Promise<void> {
  const book = activeBook.value;
  const ch = activeChapter.value;
  const sc = ch?.scenes.find((s) => s.id === sceneNodeId);
  const ver = sc?.generations.find((g) => g.id === sc.activeVersionId);
  if (!book || !ch || !sc || !ver) return;

  const fullText = ver.finalProse;
  let start = explicitRange?.start ?? fullText.indexOf(selectedText);
  if (start < 0) start = 0;
  const end = explicitRange?.end ?? Math.min(fullText.length, start + selectedText.length);
  const targetSlice = fullText.slice(start, end);
  if (!targetSlice.trim()) {
    pushToast('请先选择需要微调的正文片段', 'warn');
    return;
  }

  inlineRewriteState.value = {
    sceneNodeId,
    versionId: ver.id,
    selectionStart: start,
    selectionEnd: end,
    originalSelection: targetSlice,
    instruction,
    rewrittenSelection: '',
    loading: true,
  };

  try {
    const cfg = settings.value;
    if (cfg.demoMockMode) {
      await sleep(550);
      const rewritten = buildDemoInlineRewrite(targetSlice, instruction);
      inlineRewriteState.value = {
        ...inlineRewriteState.value!,
        rewrittenSelection: rewritten,
        loading: false,
      };
      return;
    }

    const compiled = compileInlineRewritePrompt({
      fullText,
      selectionStart: start,
      selectionEnd: end,
      instruction,
      styleBrief: book.stylePresetPrompt,
      sceneAnchorCardXml: lastCompiledPacket.value?.sceneAnchorCard.xml,
    });

    const profile = primaryProvider.value;
    const abortCtrl = new AbortController();
    let streamed = '';
    const out = await runSingleLlmPass({
      profile,
      messages: compiled.messages,
      maxTokens: Math.max(400, Math.ceil(targetSlice.length * 2.2)),
      isContinuation: false,
      previousProseTail: '',
      softDirectives: [],
      openDelim: book.directiveOpenDelim,
      closeDelim: book.directiveCloseDelim,
      abortController: abortCtrl,
      onLiveThinking: () => {},
      onLiveBeatPlan: () => {},
      onLivePreamble: () => {},
      onLiveProse: (d) => {
        streamed += d;
        if (inlineRewriteState.value) {
          inlineRewriteState.value = {
            ...inlineRewriteState.value,
            rewrittenSelection: streamed,
          };
        }
      },
    });

    inlineRewriteState.value = {
      ...inlineRewriteState.value!,
      rewrittenSelection: out.result.finalProse || streamed,
      loading: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    inlineRewriteState.value = {
      ...inlineRewriteState.value!,
      loading: false,
      error: msg,
    };
    pushToast(`局部改写失败：${msg}`, 'error');
  }
}

export function acceptInlineRewrite(): void {
  const st = inlineRewriteState.value;
  if (!st || !st.rewrittenSelection.trim()) return;
  const ch = activeChapter.value;
  const sc = ch?.scenes.find((s) => s.id === st.sceneNodeId);
  const ver = sc?.generations.find((g) => g.id === st.versionId);
  if (!sc || !ver) return;

  const updated =
    ver.finalProse.slice(0, st.selectionStart) +
    st.rewrittenSelection.trim() +
    ver.finalProse.slice(st.selectionEnd);

  updateSceneProse(st.sceneNodeId, st.versionId, updated);
  inlineRewriteState.value = null;
  pushToast('已采纳局部精修并写入书稿', 'success');
}

// ============================================================================
// L1 Zero-Cost OOC Lint & Sidecar PostTurnAnalyzer + Delta Decision Sync
// ============================================================================

export function runL1OocCheck(
  explicitProse?: string,
  extraBannedWords: string[] = [],
  unpinnedNames: string[] = [],
): OocLintIssue[] {
  const book = activeBook.value;
  const ch = activeChapter.value;
  if (!book || !ch) return [];

  const targetProse =
    explicitProse ??
    [...ch.scenes]
      .filter((s) => s.nodeKind !== 'meta_chat' && s.includeInManuscript)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((s) => s.generations.find((g) => g.id === s.activeVersionId)?.finalProse ?? '')
      .filter(Boolean)
      .join('\n\n');

  if (!targetProse.trim()) {
    lastL1OocIssues.value = [];
    return [];
  }

  const recall = resolveActiveCastAndLore({
    characters: book.characters,
    lorebook: book.lorebook,
    plotGuidance: '',
    recentProseTurns: [targetProse],
    unpinnedCastNames: unpinnedNames,
  });

  const issues = runRuleBasedOocLint({
    prose: targetProse,
    activeCast:
      recall.activeCast.length > 0
        ? recall.activeCast.map((m) => m.character)
        : book.characters,
    allCharacters: book.characters,
    excludedCharacterIds: recall.excludedCharacterIds,
    bannedWords: extraBannedWords,
    sceneContext: 'public',
  });

  lastL1OocIssues.value = issues;
  return issues;
}

export async function runPostTurnAnalysis(
  versionId?: string,
  manualTrigger = true,
): Promise<void> {
  const book = activeBook.value;
  const ch = activeChapter.value;
  if (!book || !ch) return;

  const targetVerId = versionId ?? latestActiveVersionId.value;
  if (!targetVerId) {
    pushToast('当前章节暂无可分析的正文版本', 'warn');
    return;
  }

  let targetScene: SceneNode | undefined;
  let targetVer: GenerationVersion | undefined;
  for (const sc of ch.scenes) {
    const found = sc.generations.find((g) => g.id === targetVerId);
    if (found) {
      targetScene = sc;
      targetVer = found;
      break;
    }
  }
  if (!targetScene || !targetVer) return;

  const cfg = settings.value;
  const primary = primaryProvider.value;
  const analyzer =
    cfg.providers.find((p) => p.id === cfg.routing.analyzerProfileId) ?? primary;

  const gate = shouldRunPostTurnAnalyzer({
    routing: cfg.routing,
    primaryProfile: primary,
    analyzerProfile: analyzer,
    manualTrigger,
  });
  if (!gate.shouldRun) {
    return;
  }

  analyzingVersionId.value = targetVerId;

  try {
    let rawJsonText = '';
    const modelLabel = cfg.demoMockMode ? 'demo-sidecar-analyzer' : analyzer.model;

    if (cfg.demoMockMode) {
      await sleep(600);
      rawJsonText = buildDemoPostTurnAnalysisJson(book, targetVer.finalProse);
    } else {
      const promptMsgs = buildPostTurnAnalysisPrompt({
        plotGuidance: targetScene.authorInputCabin.ast.plotGuidance,
        generatedProse: targetVer.finalProse,
        activeCast: book.characters,
        currentStates: currentDynamicStates.value,
        existingLoreSummary: book.lorebook
          .filter((l) => l.enabled)
          .map((l) => `${l.title}: ${l.content.slice(0, 60)}`)
          .join('\n'),
      });
      const out = await runSingleLlmPass({
        profile: analyzer,
        messages: promptMsgs,
        maxTokens: 1200,
        isContinuation: false,
        previousProseTail: '',
        softDirectives: [],
        openDelim: book.directiveOpenDelim,
        closeDelim: book.directiveCloseDelim,
        abortController: new AbortController(),
        onLiveThinking: () => {},
        onLiveBeatPlan: () => {},
        onLivePreamble: () => {},
        onLiveProse: () => {},
      });
      rawJsonText = out.result.finalProse;
    }

    const parsed = parsePostTurnAnalysisResponse(rawJsonText, targetVerId, modelLabel);
    analysisByVersionId.value = {
      ...analysisByVersionId.value,
      [targetVerId]: parsed.result,
    };
    schedulePersistVault();

    if (manualTrigger) {
      pushToast(
        `审计完成：发现 ${parsed.result.deltas.length} 条状态变更，${parsed.result.oocIssues.length} 条深度预警`,
        'success',
      );
    }
  } catch (err) {
    if (manualTrigger) {
      pushToast(`状态分析失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  } finally {
    analyzingVersionId.value = null;
  }
}

export function decideStateDelta(
  versionId: string,
  deltaId: string,
  decision: 'accepted' | 'rejected',
): void {
  const analysis = analysisByVersionId.value[versionId];
  if (!analysis) return;

  const targetDelta = analysis.deltas.find((d) => d.id === deltaId);
  if (!targetDelta) return;

  // Update decision status
  const updatedAnalysis: PostTurnAnalysisResult = {
    ...analysis,
    deltas: analysis.deltas.map((d) =>
      d.id === deltaId ? { ...d, userDecision: decision } : d,
    ),
  };
  analysisByVersionId.value = {
    ...analysisByVersionId.value,
    [versionId]: updatedAnalysis,
  };

  if (decision === 'accepted') {
    applyDeltaToVersionSnapshot(versionId, targetDelta);
    pushToast(`已采纳并同步：${targetDelta.summary}`, 'success');
  } else {
    pushToast('已忽略该状态建议', 'info');
  }
  schedulePersistVault();
}

function applyDeltaToVersionSnapshot(versionId: string, delta: StateDeltaItem): void {
  const targetCharId = delta.targetCharId;
  if (!targetCharId) return;

  updateActiveBook((b) => {
    const existingSnap = b.versionSnapshots[versionId];
    const baseStates: Record<string, CharacterDynamicState> = JSON.parse(
      JSON.stringify(existingSnap?.characterStates ?? b.baselineState),
    );
    const charState = baseStates[targetCharId];
    if (!charState) return b;

    switch (delta.kind) {
      case 'LOCATION_CHANGE':
        charState.locationDesc = delta.afterValue;
        break;
      case 'INJURY_ADDED':
        charState.injuries = [
          ...charState.injuries,
          { part: delta.summary.slice(0, 14), severity: 'moderate', functionalLimit: delta.afterValue },
        ];
        break;
      case 'INJURY_HEALED':
        charState.injuries = charState.injuries.slice(0, -1);
        break;
      case 'ATTIRE_OR_CONDITION_UPDATE':
        if (!charState.conditionTags.includes(delta.afterValue)) {
          charState.conditionTags = [...charState.conditionTags, delta.afterValue];
        }
        break;
      case 'INVENTORY_CHANGE':
        if (!charState.keyInventory.includes(delta.afterValue)) {
          charState.keyInventory = [...charState.keyInventory, delta.afterValue];
        }
        break;
      case 'RELATIONSHIP_DELTA':
        if (delta.relatedCharId) {
          const prevRel = charState.relationships[delta.relatedCharId] ?? {
            targetCharId: delta.relatedCharId,
            affinity: 50,
            trust: 50,
            wariness: 50,
            powerDynamic: '',
            currentStance: '',
          };
          charState.relationships[delta.relatedCharId] = {
            ...prevRel,
            trust: Math.min(100, prevRel.trust + 4),
            wariness: Math.max(0, prevRel.wariness - 3),
            currentStance: delta.afterValue,
          };
        }
        break;
      case 'SECRET_REVEALED':
        charState.activeBlindSpots = charState.activeBlindSpots.filter(
          (bs) => !delta.summary.includes(bs.summary.slice(0, 8)),
        );
        charState.knownOrSuspected = [
          ...charState.knownOrSuspected,
          { secretId: uid('sec'), summary: delta.afterValue, status: 'known' },
        ];
        break;
      case 'IMPLICIT_FACT_FROM_GUIDANCE':
        charState.conditionTags = [...charState.conditionTags, delta.afterValue];
        break;
    }

    const nextSnap: DynamicStateSnapshot = existingSnap
      ? { ...existingSnap, confirmStatus: 'accepted', characterStates: baseStates }
      : {
          id: uid('snap'),
          versionId,
          createdAt: Date.now(),
          confirmStatus: 'accepted',
          characterStates: baseStates,
        };

    return {
      ...b,
      versionSnapshots: { ...b.versionSnapshots, [versionId]: nextSnap },
    };
  });
}

// ============================================================================
// Provider Profile & Keystore API Key Management
// ============================================================================

export async function saveProviderApiKey(profileId: string, apiKey: string): Promise<void> {
  const trimmed = apiKey.trim();
  if (trimmed) {
    await PlatformBridge.saveApiKey(profileId, trimmed);
  } else {
    await PlatformBridge.deleteApiKey(profileId);
  }
  const nextProviders = settings.value.providers.map((p) =>
    p.id === profileId
      ? {
          ...p,
          hasApiKey: Boolean(trimmed),
          fallbackApiKey: PlatformBridge.isNative() ? undefined : trimmed || undefined,
        }
      : p,
  );
  // If user configured a real API key while in demo mode, gently offer/switch hint
  updateSettings({ providers: nextProviders });
  pushToast(trimmed ? 'API Key 已加密写入设备安全区' : '已清除该引擎 API Key', 'success');
}

export function upsertProviderProfile(profile: ProviderProfile): void {
  const exists = settings.value.providers.some((p) => p.id === profile.id);
  const nextProviders = exists
    ? settings.value.providers.map((p) => (p.id === profile.id ? profile : p))
    : [...settings.value.providers, profile];
  updateSettings({ providers: nextProviders });
}

export async function deleteProviderProfile(profileId: string): Promise<void> {
  if (settings.value.providers.length <= 1) {
    pushToast('至少需保留一个推理引擎配置', 'warn');
    return;
  }
  await PlatformBridge.deleteApiKey(profileId);
  const remaining = settings.value.providers.filter((p) => p.id !== profileId);
  const routing = { ...settings.value.routing };
  if (routing.primaryProfileId === profileId) {
    routing.primaryProfileId = remaining[0].id;
  }
  routing.fallbackProfileIds = routing.fallbackProfileIds.filter((id) => id !== profileId);
  if (routing.analyzerProfileId === profileId) {
    routing.analyzerProfileId = remaining[0].id;
  }
  updateSettings({ providers: remaining, routing });
  pushToast('已移除服务商配置', 'info');
}
