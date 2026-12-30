// ============================================================================
// NovelBox StoryBibleDrawer (Right Drawer — 4-Tab Author Workbench)
// Tab 1: Outline & Micro-Beats + Custom Delimiters
// Tab 2: Character Workshop (Static Persona CRUD + 1:1 Dynamic State Visualizer)
// Tab 3: Lorebook CRUD
// Tab 4: Anti-OOC L1 Lint + Sidecar PostTurnAnalyzer + Diff Delta Sync Cards
// ============================================================================

import { useState } from 'preact/hooks';
import {
  AlertOctagon,
  AlertTriangle,
  BookMarked,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  EyeOff,
  Flame,
  Heart,
  Library,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-preact';
import type {
  CharacterDynamicState,
  CustomPersonaSlot,
  LorebookEntry,
  StaticPersonaAnchor,
} from '../core/schema';
import { LorebookPresetModal } from './LorebookPresetModal';
import {
  activeBook,
  activeChapter,
  analysisByVersionId,
  analyzingVersionId,
  batchImportLorebookEntries,
  currentDynamicStates,
  decideStateDelta,
  deleteCharacter,
  deleteLorebookEntry,
  extractCharacterFromBioWithAi,
  extractCharacterLocally,
  extractLoreFromPassageWithAi,
  lastCompiledPacket,
  lastL1OocIssues,
  latestActiveVersionId,
  openInlineRewrite,
  pendingDeltaCount,
  primaryProvider,
  pushToast,
  rightDrawerOpen,
  rightDrawerTab,
  runL1OocCheck,
  runPostTurnAnalysis,
  settings,
  updateActiveBook,
  updateActiveChapter,
  updateCurrentCharacterDynamicState,
  upsertCharacter,
  upsertLorebookEntry,
  type RightDrawerTab,
} from '../store/appStore';

const DELTA_KIND_LABELS: Record<string, string> = {
  LOCATION_CHANGE: '地点移动',
  INJURY_ADDED: '新增伤势',
  INJURY_HEALED: '伤势愈合',
  ATTIRE_OR_CONDITION_UPDATE: '状态/衣着更新',
  INVENTORY_CHANGE: '物品变动',
  RELATIONSHIP_DELTA: '关系变动',
  SECRET_REVEALED: '秘密揭晓',
  IMPLICIT_FACT_FROM_GUIDANCE: '隐式新设定',
};

const OOC_CATEGORY_LABELS: Record<string, string> = {
  NEGATIVE_TABOO_VIOLATION: '违背禁忌/禁词',
  EPISTEMIC_LEAK: '信息差穿帮',
  PHYSICAL_CONTINUITY_ERROR: '物理/伤势穿帮',
  VOICE_OR_ADDRESS_DRIFT: '称呼/声线偏移',
  OFFSTAGE_SPEECH: '离场角色发言',
};

function createBlankCharacter(): StaticPersonaAnchor {
  return {
    id: `char_${Date.now().toString(36)}`,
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

function createBlankLore(): LorebookEntry {
  return {
    id: `lore_${Date.now().toString(36)}`,
    title: '',
    primaryKeys: [],
    secondaryKeys: [],
    secondaryLogic: 'AND',
    content: '',
    priority: 70,
    alwaysActive: false,
    enabled: true,
  };
}

export function StoryBibleDrawer() {
  if (!rightDrawerOpen.value) return null;

  const book = activeBook.value;
  const chapter = activeChapter.value;
  const tab = rightDrawerTab.value;
  const dynStates = currentDynamicStates.value;
  const activeVerId = latestActiveVersionId.value;
  const l1Issues = lastL1OocIssues.value;
  const analysis = activeVerId ? analysisByVersionId.value[activeVerId] : undefined;
  const isAnalyzing = Boolean(analyzingVersionId.value);
  const pendingDeltas = pendingDeltaCount.value;
  const lastPacket = lastCompiledPacket.value;

  // Outline tab local states
  const [newBeatText, setNewBeatText] = useState('');

  // Character tab local states
  const [expandedCharId, setExpandedCharId] = useState<string | null>(
    book?.characters[0]?.id ?? null,
  );
  const [editingChar, setEditingChar] = useState<StaticPersonaAnchor | null>(null);
  const [showAiBioBox, setShowAiBioBox] = useState(true);
  const [aiBioText, setAiBioText] = useState('');
  const [aiBioLoading, setAiBioLoading] = useState(false);
  const [pendingInitDynState, setPendingInitDynState] =
    useState<Partial<CharacterDynamicState> | undefined>(undefined);
  const [newInjuryPart, setNewInjuryPart] = useState('');
  const [newInjuryLimit, setNewInjuryLimit] = useState('');
  const [newBlindSpot, setNewBlindSpot] = useState('');

  // Lorebook tab local states
  const [editingLore, setEditingLore] = useState<LorebookEntry | null>(null);
  const [showAiLoreBox, setShowAiLoreBox] = useState(false);
  const [aiLorePassage, setAiLorePassage] = useState('');
  const [aiLoreLoading, setAiLoreLoading] = useState(false);
  const [aiLorePreview, setAiLorePreview] = useState<LorebookEntry[]>([]);
  const [presetLibraryOpen, setPresetLibraryOpen] = useState(false);

  const isDemoMode = settings.value.demoMockMode;
  const activeEngine = primaryProvider.value;

  const handleImportBioFile = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result as ArrayBuffer;
      if (!buf) return;
      let decoded = new TextDecoder('utf-8').decode(buf);
      // Graceful GB18030/GBK fallback for Windows-encoded .txt character sheets
      if (decoded.includes('\uFFFD')) {
        try {
          decoded = new TextDecoder('gb18030').decode(buf);
        } catch {
          // keep utf-8
        }
      }
      setAiBioText(decoded);
      pushToast(`已载入「${file.name}」（${decoded.length}字），请点击识别填表`, 'success');
    };
    reader.readAsArrayBuffer(file);
    input.value = '';
  };

  const handleLocalExtractCharacter = () => {
    if (!editingChar) return;
    const raw = aiBioText.trim();
    if (!raw) {
      pushToast('请先粘贴或导入任意角色设定文本', 'warn');
      return;
    }
    const res = extractCharacterLocally(raw, editingChar.id);
    if (!res.ok) {
      pushToast(res.warnings[0] || '未能识别到有效文本', 'warn');
      return;
    }
    setEditingChar({
      ...res.character,
      id: editingChar.id,
      personaVersion: editingChar.personaVersion,
    });
    setPendingInitDynState(res.initialDynamicState);
    const slotCount = res.character.customSlots?.length ?? 0;
    pushToast(
      `已本地极速填妥「${res.character.name || '角色'}」并自动生成 ${slotCount} 个专属槽位！`,
      'success',
      3600,
    );
  };

  const handleAiExtractCharacter = async () => {
    if (!editingChar) return;
    const raw = aiBioText.trim();
    if (!raw) {
      pushToast('请先粘贴或导入任意角色设定文本', 'warn');
      return;
    }
    setAiBioLoading(true);
    try {
      const res = await extractCharacterFromBioWithAi(raw, editingChar.id);
      if (!res.ok) {
        pushToast(res.warnings[0] || 'AI 识别失败，请检查模型配置或改用本地秒解', 'error', 4000);
        return;
      }
      setEditingChar({
        ...res.character,
        id: editingChar.id,
        personaVersion: editingChar.personaVersion,
      });
      setPendingInitDynState(res.initialDynamicState);
      const slotCount = res.character.customSlots?.length ?? 0;
      pushToast(
        `${res.usedLocalFallback ? '全格式引擎' : 'AI'}已填妥「${res.character.name || '角色'}」并新增 ${slotCount} 个专属槽位！`,
        'success',
        3600,
      );
      if (res.warnings.length > 0) {
        pushToast(res.warnings[0], 'info', 4000);
      }
    } catch (err) {
      pushToast(
        `API 调用异常：${err instanceof Error ? err.message : String(err)}（可点击「本地秒解」离线直解）`,
        'error',
        5000,
      );
    } finally {
      setAiBioLoading(false);
    }
  };

  const handleAiExtractLore = async () => {
    const raw = aiLorePassage.trim();
    if (!raw) {
      pushToast('请先输入一段世界观设定行文', 'warn');
      return;
    }
    setAiLoreLoading(true);
    try {
      const res = await extractLoreFromPassageWithAi(raw);
      if (!res.ok || res.entries.length === 0) {
        pushToast(res.warnings[0] || 'AI 提炼失败，请检查模型配置或重试', 'error', 4000);
        return;
      }
      setAiLorePreview(res.entries);
      pushToast(`AI 已从行文中提炼概括出 ${res.entries.length} 条结构化世界书！`, 'success');
    } catch (err) {
      pushToast(
        `AI 提炼失败：${err instanceof Error ? err.message : String(err)}`,
        'error',
        4500,
      );
    } finally {
      setAiLoreLoading(false);
    }
  };

  if (!book) return null;

  const tabs: Array<{ id: RightDrawerTab; label: string; badge?: number }> = [
    { id: 'outline', label: '大纲节拍' },
    { id: 'cast', label: '角色工坊', badge: book.characters.length },
    { id: 'lore', label: '世界书', badge: book.lorebook.filter((l) => l.enabled).length },
    {
      id: 'ooc',
      label: '防OOC同步',
      badge: l1Issues.length + pendingDeltas > 0 ? l1Issues.length + pendingDeltas : undefined,
    },
  ];

  const handleJumpRewriteForIssue = (issueText: string, suggestion?: string) => {
    if (!chapter) return;
    const sorted = [...chapter.scenes]
      .filter((s) => s.nodeKind !== 'meta_chat' && s.includeInManuscript)
      .sort((a, b) => b.orderIndex - a.orderIndex);
    for (const sc of sorted) {
      const ver = sc.generations.find((g) => g.id === sc.activeVersionId);
      if (!ver) continue;
      const idx = ver.finalProse.indexOf(issueText);
      if (idx >= 0) {
        rightDrawerOpen.value = false;
        openInlineRewrite(sc.id, ver.id, idx, idx + issueText.length, issueText);
        pushToast(suggestion ? `建议：${suggestion}` : '已定位问题句，请点击改写修复', 'info', 4000);
        return;
      }
    }
    pushToast('未在当前章活动版本中定位到该原句', 'warn');
  };

  return (
    <div
      class="fixed inset-0 z-50 flex justify-end bg-black/45 nb-anim-fade"
      onClick={() => {
        rightDrawerOpen.value = false;
      }}
    >
      <aside
        class="flex h-full w-[92vw] max-w-[392px] flex-col border-l safe-top safe-bottom nb-anim-drawer-right"
        style={{
          backgroundColor: 'var(--nb-surface)',
          borderColor: 'var(--nb-border-strong)',
          boxShadow: 'var(--nb-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div class="border-b px-4 pt-3.5 pb-2.5" style={{ borderColor: 'var(--nb-border)' }}>
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <BookMarked size={17} style={{ color: 'var(--nb-accent)' }} />
              <h2 class="text-[15.5px] font-bold">剧情圣经与防OOC工坊</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                rightDrawerOpen.value = false;
              }}
              class="rounded-lg p-1"
              style={{ color: 'var(--nb-text-muted)' }}
            >
              <X size={18} />
            </button>
          </div>

          {/* 4-Tab Bar */}
          <div
            class="mt-3 grid grid-cols-4 gap-1 rounded-xl p-1"
            style={{ backgroundColor: 'var(--nb-bg)' }}
          >
            {tabs.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    rightDrawerTab.value = t.id;
                  }}
                  class="relative flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11.5px] font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--nb-surface)' : 'transparent',
                    color: active ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                    boxShadow: active ? '0 1px 4px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  <span>{t.label}</span>
                  {t.badge !== undefined && (
                    <span
                      class="rounded-full px-1 text-[9.5px] font-bold"
                      style={{
                        backgroundColor:
                          t.id === 'ooc' ? 'var(--nb-danger-bg)' : 'var(--nb-surface-2)',
                        color: t.id === 'ooc' ? 'var(--nb-danger)' : 'var(--nb-text-muted)',
                      }}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Tab Content */}
        <div class="flex-1 overflow-y-auto px-4 py-3.5">
          {/* ==================== TAB 1: OUTLINE & BEATS ==================== */}
          {tab === 'outline' && (
            <div class="space-y-4">
              {/* Layer 1 Base Outline */}
              <div>
                <div class="mb-1 flex items-center justify-between">
                  <label class="text-[12.5px] font-bold">基础总大纲（Layer 1 静态基座）</label>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px]"
                    style={{ backgroundColor: 'var(--nb-warn-bg)', color: 'var(--nb-warn)' }}
                  >
                    改动将重置缓存前缀
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={book.baseOutlinePrompt}
                  onInput={(e) =>
                    updateActiveBook((b) => ({
                      ...b,
                      baseOutlinePrompt: (e.target as HTMLTextAreaElement).value,
                    }))
                  }
                  placeholder="写入全书核心主线、时代背景与情感基调…"
                  class="w-full rounded-xl border p-2.5 text-[12.5px] leading-relaxed outline-none"
                  style={{
                    backgroundColor: 'var(--nb-bg)',
                    borderColor: 'var(--nb-border-strong)',
                  }}
                />
              </div>

              {/* Style Preset */}
              <div>
                <label class="mb-1 block text-[12.5px] font-bold">文风与软注入提示词（Layer 1，可完全自由修改）</label>
                <textarea
                  rows={4}
                  value={book.stylePresetPrompt}
                  onInput={(e) =>
                    updateActiveBook((b) => ({
                      ...b,
                      stylePresetPrompt: (e.target as HTMLTextAreaElement).value,
                    }))
                  }
                  placeholder="自由编写任意文风规范、感官描写要求或软注入提示词（可清空或导入 SillyTavern 预设）…"
                  class="w-full rounded-xl border p-2.5 text-[12.5px] leading-relaxed outline-none"
                  style={{
                    backgroundColor: 'var(--nb-bg)',
                    borderColor: 'var(--nb-border-strong)',
                  }}
                />
              </div>

              {/* Depth-1 Post-History Soft Injection Slot */}
              <div>
                <div class="mb-1 flex items-center justify-between">
                  <label class="text-[12.5px] font-bold">Depth-1 后置软注入槽（紧贴生成前注入）</label>
                  <span class="text-[10px]" style={{ color: 'var(--nb-accent)' }}>
                    高权重 · 不破缓存
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={book.postHistoryPrompt ?? ''}
                  onInput={(e) =>
                    updateActiveBook((b) => ({
                      ...b,
                      postHistoryPrompt: (e.target as HTMLTextAreaElement).value,
                    }))
                  }
                  placeholder="可选：每次生成前紧贴在剧情引导末端注入的高权重提示词（随时修改或留空）…"
                  class="w-full rounded-xl border p-2.5 text-[12.5px] leading-relaxed outline-none"
                  style={{
                    backgroundColor: 'var(--nb-bg)',
                    borderColor: 'var(--nb-border-strong)',
                  }}
                />
              </div>

              {/* Unconstrained Freedom & Custom System Prompt Override */}
              <div
                class="space-y-2.5 rounded-2xl border p-3"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="text-[12.5px] font-bold">自由创作与底层系统词完全控制</div>
                <textarea
                  rows={3}
                  value={book.customSystemPrompt ?? ''}
                  onInput={(e) =>
                    updateActiveBook((b) => ({
                      ...b,
                      customSystemPrompt: (e.target as HTMLTextAreaElement).value,
                    }))
                  }
                  placeholder="留空则使用默认执笔协议；填写后将完全替换底层系统提示词…"
                  class="w-full rounded-xl border p-2 text-[12px] leading-relaxed outline-none"
                  style={{
                    backgroundColor: 'var(--nb-surface)',
                    borderColor: 'var(--nb-border)',
                  }}
                />
                <div class="space-y-1.5 text-[11.5px]">
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(book.disableBuiltInProtocol)}
                      onChange={(e) =>
                        updateActiveBook((b) => ({
                          ...b,
                          disableBuiltInProtocol: (e.target as HTMLInputElement).checked,
                        }))
                      }
                    />
                    <span>关闭内置执笔协议（100% 仅发我自己写的大纲/注入词/剧情）</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(book.disableRefusalGuard)}
                      onChange={(e) =>
                        updateActiveBook((b) => ({
                          ...b,
                          disableRefusalGuard: (e.target as HTMLInputElement).checked,
                        }))
                      }
                    />
                    <span>关闭客户端拒答启发拦截（完全自由直出模型原话）</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(book.disableOutputScrubbing)}
                      onChange={(e) =>
                        updateActiveBook((b) => ({
                          ...b,
                          disableOutputScrubbing: (e.target as HTMLInputElement).checked,
                        }))
                      }
                    />
                    <span>关闭流式寒暄自动裁剪（保留 100% 原始生成文本）</span>
                  </label>
                </div>
              </div>

              {/* Chapter Outline Checklist */}
              {chapter && (
                <div
                  class="rounded-2xl border p-3"
                  style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                >
                  <div class="mb-2 flex items-center justify-between">
                    <span class="text-[12.5px] font-bold">本章细纲节拍 Checklist</span>
                    <span class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                      {chapter.title}
                    </span>
                  </div>
                  <div class="space-y-1.5">
                    {chapter.outlineChecklist.map((item) => (
                      <div key={item.id} class="flex items-start gap-2 text-[12.5px]">
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveChapter((c) => ({
                              ...c,
                              outlineChecklist: c.outlineChecklist.map((x) =>
                                x.id === item.id ? { ...x, done: !x.done } : x,
                              ),
                            }))
                          }
                          class="mt-0.5 shrink-0"
                          style={{ color: item.done ? 'var(--nb-success)' : 'var(--nb-text-faint)' }}
                        >
                          {item.done ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
                        <span
                          class={`flex-1 leading-snug ${item.done ? 'line-through opacity-60' : ''}`}
                        >
                          {item.text}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveChapter((c) => ({
                              ...c,
                              outlineChecklist: c.outlineChecklist.filter((x) => x.id !== item.id),
                            }))
                          }
                          class="opacity-50 hover:opacity-100"
                          style={{ color: 'var(--nb-danger)' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div class="mt-2.5 flex gap-1.5">
                    <input
                      type="text"
                      value={newBeatText}
                      onInput={(e) => setNewBeatText((e.target as HTMLInputElement).value)}
                      placeholder="添加本章情节节点…"
                      class="min-w-0 flex-1 rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                      style={{
                        backgroundColor: 'var(--nb-surface)',
                        borderColor: 'var(--nb-border)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newBeatText.trim();
                        if (!clean) return;
                        updateActiveChapter((c) => ({
                          ...c,
                          outlineChecklist: [
                            ...c.outlineChecklist,
                            { id: `cl_${Date.now().toString(36)}`, text: clean, done: false },
                          ],
                        }));
                        setNewBeatText('');
                      }}
                      class="rounded-xl px-3 py-1.5 text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--nb-accent)',
                        color: 'var(--nb-accent-fg)',
                      }}
                    >
                      添加
                    </button>
                  </div>
                </div>
              )}

              {/* Project Custom Directive Delimiters */}
              <div
                class="rounded-2xl border p-3"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="text-[12.5px] font-bold">项目级导演指令分隔符</div>
                <p class="mt-0.5 text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
                  写系统流/无限流时可改为 {'{{}}'}，100% 避免与正文里的【叮！】弹窗冲突。
                </p>
                <div class="mt-2 flex flex-wrap gap-1.5">
                  {[
                    { label: '【 】 默认', open: '【', close: '】' },
                    { label: '{{ }} 系统流推荐', open: '{{', close: '}}' },
                    { label: '《 》 双书名', open: '《', close: '》' },
                  ].map((d) => {
                    const active =
                      book.directiveOpenDelim === d.open && book.directiveCloseDelim === d.close;
                    return (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() =>
                          updateActiveBook((b) => ({
                            ...b,
                            directiveOpenDelim: d.open,
                            directiveCloseDelim: d.close,
                          }))
                        }
                        class="rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold"
                        style={{
                          backgroundColor: active ? 'var(--nb-accent-soft)' : 'var(--nb-surface)',
                          borderColor: active ? 'var(--nb-accent)' : 'var(--nb-border)',
                          color: active ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                        }}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Persistent Scene Directives */}
              {book.sceneScopedDirectives.length > 0 && (
                <div
                  class="rounded-2xl border p-3"
                  style={{ backgroundColor: 'var(--nb-hard-bg)', borderColor: 'var(--nb-hard-border)' }}
                >
                  <div class="flex items-center justify-between text-[12px] font-bold" style={{ color: 'var(--nb-hard-fg)' }}>
                    <span>生效中的持久场景锁（! 前缀）</span>
                    <button
                      type="button"
                      onClick={() => updateActiveBook((b) => ({ ...b, sceneScopedDirectives: [] }))}
                      class="underline text-[11px]"
                    >
                      全部清空
                    </button>
                  </div>
                  <div class="mt-1.5 flex flex-wrap gap-1.5">
                    {book.sceneScopedDirectives.map((d, idx) => (
                      <span
                        key={idx}
                        class="rounded-md px-2 py-0.5 text-[11.5px] font-medium"
                        style={{ backgroundColor: 'var(--nb-surface)', color: 'var(--nb-hard-fg)' }}
                      >
                        {d.rawText}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: CHARACTER WORKSHOP ==================== */}
          {tab === 'cast' && (
            <div class="space-y-3">
              {editingChar ? (
                /* Static Persona Editor Form */
                <div class="space-y-3 nb-anim-fade">
                  <div class="flex items-center justify-between">
                    <span class="text-[13.5px] font-bold">
                      {book.characters.some((c) => c.id === editingChar.id)
                        ? `编辑角色：${editingChar.name}`
                        : '新建角色档案'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChar(null);
                        setPendingInitDynState(undefined);
                      }}
                      class="text-[12px]"
                      style={{ color: 'var(--nb-text-muted)' }}
                    >
                      返回列表
                    </button>
                  </div>

                  {/* AI One-Click Bio Parser + Dynamic Custom Slots Generator */}
                  <div
                    class="rounded-2xl border p-3"
                    style={{
                      backgroundColor: 'var(--nb-accent-soft)',
                      borderColor: 'var(--nb-accent)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setShowAiBioBox(!showAiBioBox)}
                      class="flex w-full items-center justify-between text-left"
                    >
                      <span
                        class="flex items-center gap-1.5 text-[12.5px] font-bold"
                        style={{ color: 'var(--nb-accent)' }}
                      >
                        <Sparkles size={14} />
                        <span>AI 大模型一键识别大段人设（自动填表 + 按需增槽）</span>
                      </span>
                      {showAiBioBox ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>

                    {showAiBioBox && (
                      <div class="mt-2.5 space-y-2">
                        <div class="flex items-center justify-between gap-2">
                          <p class="text-[11px] leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
                            无论有格式（Markdown/设定卡/JSON）还是<strong>纯无格式大白话</strong>，都能自动填表并<strong>按需增槽</strong>。
                          </p>
                          <label
                            class="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold"
                            style={{
                              backgroundColor: 'var(--nb-surface)',
                              borderColor: 'var(--nb-border-strong)',
                              color: 'var(--nb-text)',
                            }}
                          >
                            <Upload size={11} />
                            <span>导入txt/md</span>
                            <input
                              type="file"
                              accept=".txt,.md,.json,text/plain,text/markdown"
                              class="hidden"
                              onChange={handleImportBioFile}
                            />
                          </label>
                        </div>
                        <textarea
                          rows={5}
                          value={aiBioText}
                          onInput={(e) => setAiBioText((e.target as HTMLTextAreaElement).value)}
                          placeholder="粘贴任意角色设定文本，或点右上角直接导入 .txt / .md 文件（无需任何固定格式）…"
                          class="w-full rounded-xl border p-2.5 text-[12px] leading-relaxed outline-none"
                          style={{
                            backgroundColor: 'var(--nb-surface)',
                            borderColor: 'var(--nb-border-strong)',
                          }}
                        />
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <span class="min-w-0 flex-1 truncate text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                            {isDemoMode
                              ? '演示模式：本地全格式引擎'
                              : `引擎：${activeEngine?.name ?? '主模型'} (${activeEngine?.model ?? ''})`}
                          </span>
                          <div class="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={aiBioLoading}
                              onClick={handleLocalExtractCharacter}
                              class="rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-60"
                              style={{
                                backgroundColor: 'var(--nb-surface)',
                                borderColor: 'var(--nb-border-strong)',
                                color: 'var(--nb-text)',
                              }}
                              title="零 Token 瞬间解析任意有/无格式文本"
                            >
                              本地秒解
                            </button>
                            <button
                              type="button"
                              disabled={aiBioLoading}
                              onClick={() => void handleAiExtractCharacter()}
                              class="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-bold disabled:opacity-60"
                              style={{
                                backgroundColor: 'var(--nb-accent)',
                                color: 'var(--nb-accent-fg)',
                              }}
                            >
                              {aiBioLoading ? (
                                <Loader2 size={13} class="animate-spin" />
                              ) : (
                                <Wand2 size={13} />
                              )}
                              <span>{aiBioLoading ? 'AI 识别填充中…' : '一键识别并填表'}</span>
                            </button>
                          </div>
                        </div>
                        {pendingInitDynState &&
                          (pendingInitDynState.attire ||
                            pendingInitDynState.locationDesc ||
                            pendingInitDynState.surfaceMask ||
                            pendingInitDynState.innerTruth) && (
                            <div
                              class="rounded-xl px-2.5 py-1.5 text-[10.5px]"
                              style={{
                                backgroundColor: 'var(--nb-success-bg)',
                                color: 'var(--nb-success)',
                              }}
                            >
                              ✓ 已同步提取初始动态状态（
                              {[
                                pendingInitDynState.locationDesc && '地点',
                                pendingInitDynState.attire && '外貌衣着',
                                pendingInitDynState.surfaceMask && '表面伪装',
                                pendingInitDynState.innerTruth && '内心状态',
                                (pendingInitDynState.keyInventory?.length ?? 0) > 0 && '随身物',
                                (pendingInitDynState.injuries?.length ?? 0) > 0 && '初始伤势',
                              ]
                                .filter(Boolean)
                                .join(' / ')}
                              ），保存角色时自动写入。
                            </div>
                          )}
                      </div>
                    )}
                  </div>

                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        角色姓名 *
                      </label>
                      <input
                        type="text"
                        value={editingChar.name}
                        onInput={(e) =>
                          setEditingChar({ ...editingChar, name: (e.target as HTMLInputElement).value })
                        }
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12.5px] outline-none"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      />
                    </div>
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        角色层级
                      </label>
                      <select
                        value={editingChar.roleTier}
                        onChange={(e) =>
                          setEditingChar({
                            ...editingChar,
                            roleTier: (e.target as HTMLSelectElement)
                              .value as StaticPersonaAnchor['roleTier'],
                          })
                        }
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12.5px]"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      >
                        <option value="protagonist">主角 (Protagonist)</option>
                        <option value="deuteragonist">核心搭档/女主</option>
                        <option value="supporting">重要配角</option>
                        <option value="minor">次要角色</option>
                      </select>
                    </div>
                  </div>

                  <label
                    class="flex items-center justify-between rounded-xl border px-3 py-2 text-[12px]"
                    style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                  >
                    <div>
                      <div class="font-semibold">锁定在 Layer 1 静态前缀</div>
                      <div class="text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                        建议仅锁定 1~2 名核心主角，配角自动按需召回省 Token
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={editingChar.pinInLayer1}
                      onChange={(e) =>
                        setEditingChar({
                          ...editingChar,
                          pinInLayer1: (e.target as HTMLInputElement).checked,
                        })
                      }
                    />
                  </label>

                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        别名/外号（逗号分隔）
                      </label>
                      <input
                        type="text"
                        value={editingChar.aliases.join(', ')}
                        onInput={(e) =>
                          setEditingChar({
                            ...editingChar,
                            aliases: (e.target as HTMLInputElement).value
                              .split(/[,，、]/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      />
                    </div>
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        防误召回词（如砚台）
                      </label>
                      <input
                        type="text"
                        value={(editingChar.excludeAliasPatterns ?? []).join(', ')}
                        onInput={(e) =>
                          setEditingChar({
                            ...editingChar,
                            excludeAliasPatterns: (e.target as HTMLInputElement).value
                              .split(/[,，、]/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      />
                    </div>
                  </div>

                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      核心驱动力（Core Drive）
                    </label>
                    <textarea
                      rows={2}
                      value={editingChar.coreDrive}
                      onInput={(e) =>
                        setEditingChar({
                          ...editingChar,
                          coreDrive: (e.target as HTMLTextAreaElement).value,
                        })
                      }
                      class="mt-1 w-full rounded-xl border p-2 text-[12px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>

                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      决策习惯（Decision Heuristic）
                    </label>
                    <textarea
                      rows={2}
                      value={editingChar.decisionHeuristic}
                      onInput={(e) =>
                        setEditingChar({
                          ...editingChar,
                          decisionHeuristic: (e.target as HTMLTextAreaElement).value,
                        })
                      }
                      class="mt-1 w-full rounded-xl border p-2 text-[12px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>

                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-danger)' }}>
                      行为禁忌（每行一条）
                    </label>
                    <textarea
                      rows={2}
                      value={editingChar.negativeConstraints.behavioralTaboos.join('\n')}
                      onInput={(e) =>
                        setEditingChar({
                          ...editingChar,
                          negativeConstraints: {
                            ...editingChar.negativeConstraints,
                            behavioralTaboos: (e.target as HTMLTextAreaElement).value
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      class="mt-1 w-full rounded-xl border p-2 text-[12px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>

                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-danger)' }}>
                      口癖/言语禁忌（逗号分隔，L1 自动体检）
                    </label>
                    <input
                      type="text"
                      value={editingChar.negativeConstraints.speechTaboos.join(', ')}
                      onInput={(e) =>
                        setEditingChar({
                          ...editingChar,
                          negativeConstraints: {
                            ...editingChar.negativeConstraints,
                            speechTaboos: (e.target as HTMLInputElement).value
                              .split(/[,，、]/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>

                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-warn)' }}>
                      高唤醒护栏（情绪激动/冲突/亲密时防崩人设）
                    </label>
                    <textarea
                      rows={2}
                      value={editingChar.negativeConstraints.highArousalGuardrail}
                      onInput={(e) =>
                        setEditingChar({
                          ...editingChar,
                          negativeConstraints: {
                            ...editingChar.negativeConstraints,
                            highArousalGuardrail: (e.target as HTMLTextAreaElement).value,
                          },
                        })
                      }
                      class="mt-1 w-full rounded-xl border p-2 text-[12px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>

                  <div class="grid grid-cols-1 gap-2">
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        声线与句式节奏
                      </label>
                      <input
                        type="text"
                        value={editingChar.voiceFingerprint.sentenceRhythm}
                        onInput={(e) =>
                          setEditingChar({
                            ...editingChar,
                            voiceFingerprint: {
                              ...editingChar.voiceFingerprint,
                              sentenceRhythm: (e.target as HTMLInputElement).value,
                            },
                          })
                        }
                        placeholder="句式长短、停顿习惯…"
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      />
                    </div>
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        用词时代感与语域风格
                      </label>
                      <input
                        type="text"
                        value={editingChar.voiceFingerprint.lexicalStyle}
                        onInput={(e) =>
                          setEditingChar({
                            ...editingChar,
                            voiceFingerprint: {
                              ...editingChar.voiceFingerprint,
                              lexicalStyle: (e.target as HTMLInputElement).value,
                            },
                          })
                        }
                        placeholder="例如：冷峻克制、医学隐喻、半文言官腔…"
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      />
                    </div>
                  </div>

                  {/* Dynamic Custom Persona Slots (AI-created or manual) */}
                  <div
                    class="space-y-2 rounded-2xl border p-3"
                    style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                  >
                    <div class="flex items-center justify-between">
                      <div>
                        <div class="text-[12px] font-bold">
                          专属扩展槽位 ({(editingChar.customSlots ?? []).length})
                        </div>
                        <div class="text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                          AI 识别按需自动创建，也可随时自由增删；将自动注入人设提示词
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextSlot: CustomPersonaSlot = {
                            id: `slot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                            key: '',
                            value: '',
                          };
                          setEditingChar({
                            ...editingChar,
                            customSlots: [...(editingChar.customSlots ?? []), nextSlot],
                          });
                        }}
                        class="flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-accent)',
                          color: 'var(--nb-accent)',
                        }}
                      >
                        <Plus size={11} />
                        <span>加槽位</span>
                      </button>
                    </div>

                    {(editingChar.customSlots ?? []).length === 0 ? (
                      <div class="py-2 text-center text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                        暂无扩展槽位。可点击上方「一键识别并填表」让 AI 自动按题材生成，或点「+ 加槽位」手动添加。
                      </div>
                    ) : (
                      <div class="space-y-2">
                        {(editingChar.customSlots ?? []).map((slot, idx) => (
                          <div
                            key={slot.id}
                            class="flex items-start gap-1.5 rounded-xl border p-2"
                            style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                          >
                            <input
                              type="text"
                              value={slot.key}
                              onInput={(e) => {
                                const val = (e.target as HTMLInputElement).value;
                                setEditingChar({
                                  ...editingChar,
                                  customSlots: (editingChar.customSlots ?? []).map((s, i) =>
                                    i === idx ? { ...s, key: val } : s,
                                  ),
                                });
                              }}
                              placeholder="槽位名"
                              class="w-24 shrink-0 rounded-lg border px-2 py-1 text-[11.5px] font-semibold outline-none"
                              style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                            />
                            <textarea
                              rows={2}
                              value={slot.value}
                              onInput={(e) => {
                                const val = (e.target as HTMLTextAreaElement).value;
                                setEditingChar({
                                  ...editingChar,
                                  customSlots: (editingChar.customSlots ?? []).map((s, i) =>
                                    i === idx ? { ...s, value: val } : s,
                                  ),
                                });
                              }}
                              placeholder="槽位具体设定…"
                              class="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[11.5px] leading-snug outline-none"
                              style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditingChar({
                                  ...editingChar,
                                  customSlots: (editingChar.customSlots ?? []).filter(
                                    (_, i) => i !== idx,
                                  ),
                                })
                              }
                              class="mt-1 shrink-0 p-1 opacity-65 hover:opacity-100"
                              style={{ color: 'var(--nb-danger)' }}
                              title="删除此槽位"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Voice Anchors Quick Preview if AI Extracted */}
                  {editingChar.voiceAnchors.length > 0 && (
                    <div
                      class="rounded-xl border p-2.5 text-[11.5px]"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                    >
                      <div class="mb-1 flex items-center justify-between font-bold" style={{ color: 'var(--nb-accent)' }}>
                        <span>代表台词锚点 ({editingChar.voiceAnchors.length})</span>
                        <button
                          type="button"
                          onClick={() => setEditingChar({ ...editingChar, voiceAnchors: [] })}
                          class="text-[10.5px] font-normal underline"
                          style={{ color: 'var(--nb-text-faint)' }}
                        >
                          清空
                        </button>
                      </div>
                      {editingChar.voiceAnchors.map((va, idx) => (
                        <div key={idx} class="mt-1 leading-snug" style={{ color: 'var(--nb-text-muted)' }}>
                          <span class="font-semibold">[{va.situation}]</span> {va.line}
                        </div>
                      ))}
                    </div>
                  )}

                  <div class="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChar(null);
                        setPendingInitDynState(undefined);
                      }}
                      class="flex-1 rounded-xl py-2.5 text-[12.5px] font-semibold"
                      style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!editingChar.name.trim()) {
                          pushToast('请填写角色姓名', 'warn');
                          return;
                        }
                        const cleanedChar: StaticPersonaAnchor = {
                          ...editingChar,
                          customSlots: (editingChar.customSlots ?? [])
                            .map((s) => ({ ...s, key: s.key.trim(), value: s.value.trim() }))
                            .filter((s) => s.key && s.value),
                        };
                        upsertCharacter(cleanedChar, pendingInitDynState);
                        setExpandedCharId(cleanedChar.id);
                        setEditingChar(null);
                        setPendingInitDynState(undefined);
                        setAiBioText('');
                      }}
                      class="flex-1 rounded-xl py-2.5 text-[12.5px] font-bold"
                      style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                    >
                      保存角色锚点
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                      静态锚点 + AI 智能建档
                    </span>
                    <div class="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingChar(createBlankCharacter());
                          setPendingInitDynState(undefined);
                          setShowAiBioBox(true);
                        }}
                        class="flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--nb-accent-soft)',
                          borderColor: 'var(--nb-accent)',
                          color: 'var(--nb-accent)',
                        }}
                      >
                        <Sparkles size={12} />
                        <span>AI 识别建档</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingChar(createBlankCharacter());
                          setPendingInitDynState(undefined);
                          setShowAiBioBox(false);
                        }}
                        class="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                        style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                      >
                        <UserPlus size={12} />
                        <span>新建</span>
                      </button>
                    </div>
                  </div>

                  {book.characters.map((char) => {
                    const isExp = expandedCharId === char.id;
                    const st = dynStates[char.id];

                    return (
                      <div
                        key={char.id}
                        class="rounded-2xl border overflow-hidden"
                        style={{
                          backgroundColor: 'var(--nb-bg)',
                          borderColor: isExp ? 'var(--nb-accent)' : 'var(--nb-border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedCharId(isExp ? null : char.id)}
                          class="flex w-full items-center justify-between px-3 py-2.5 text-left"
                        >
                          <div class="flex min-w-0 items-center gap-2">
                            <div
                              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold"
                              style={{
                                backgroundColor: char.pinInLayer1
                                  ? 'var(--nb-accent)'
                                  : 'var(--nb-surface-2)',
                                color: char.pinInLayer1 ? 'var(--nb-accent-fg)' : 'var(--nb-text)',
                              }}
                            >
                              {char.name.slice(0, 1)}
                            </div>
                            <div class="min-w-0">
                              <div class="flex items-center gap-1.5">
                                <span class="text-[13.5px] font-bold">{char.name}</span>
                                {char.pinInLayer1 && (
                                  <span
                                    class="flex items-center gap-0.5 rounded px-1 py-0.5 text-[9.5px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--nb-hard-bg)',
                                      color: 'var(--nb-hard-fg)',
                                    }}
                                  >
                                    <Pin size={9} />
                                    L1常驻
                                  </span>
                                )}
                                {(char.customSlots?.length ?? 0) > 0 && (
                                  <span
                                    class="rounded px-1 py-0.5 text-[9.5px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--nb-accent-soft)',
                                      color: 'var(--nb-accent)',
                                    }}
                                  >
                                    +{char.customSlots!.length}槽
                                  </span>
                                )}
                              </div>
                              <div class="truncate text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                                {st?.locationDesc || char.coreDrive.slice(0, 24)}
                              </div>
                            </div>
                          </div>
                          {isExp ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>

                        {isExp && (
                          <div
                            class="space-y-3 border-t px-3 py-3 text-[12px]"
                            style={{ borderColor: 'var(--nb-border)' }}
                          >
                            {/* Static Brief + Edit/Delete */}
                            <div class="flex items-center justify-between">
                              <span class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                                别名：{char.aliases.join('、') || '无'}
                              </span>
                              <div class="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingChar(JSON.parse(JSON.stringify(char)))}
                                  class="flex items-center gap-0.5 text-[11.5px] font-semibold"
                                  style={{ color: 'var(--nb-accent)' }}
                                >
                                  <Edit3 size={12} />
                                  <span>编辑人设</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteCharacter(char.id)}
                                  class="text-[11.5px]"
                                  style={{ color: 'var(--nb-danger)' }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>

                            <div class="space-y-1.5 rounded-xl p-2.5 leading-relaxed" style={{ backgroundColor: 'var(--nb-surface)' }}>
                              <div><strong>核心驱动：</strong>{char.coreDrive}</div>
                              <div><strong>高唤醒护栏：</strong>{char.negativeConstraints.highArousalGuardrail || '未设定'}</div>
                              {char.negativeConstraints.speechTaboos.length > 0 && (
                                <div class="text-[11px]" style={{ color: 'var(--nb-danger)' }}>
                                  <strong>言语禁忌：</strong>{char.negativeConstraints.speechTaboos.join('、')}
                                </div>
                              )}
                              {Object.keys(char.voiceFingerprint.addressMatrix).length > 0 && (
                                <div class="text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
                                  <strong>称呼矩阵：</strong>
                                  {Object.entries(char.voiceFingerprint.addressMatrix)
                                    .map(([tid, addr]) => {
                                      const tn = book.characters.find((c) => c.id === tid)?.name ?? tid;
                                      return `对${tn}(公:${addr.public}/私:${addr.private}${addr.hostile ? `/敌:${addr.hostile}` : ''})`;
                                    })
                                    .join('；')}
                                </div>
                              )}
                              {char.voiceAnchors.length > 0 && (
                                <div class="rounded-lg p-2 text-[11px] italic" style={{ backgroundColor: 'var(--nb-bg)', color: 'var(--nb-text-muted)' }}>
                                  <div class="not-italic font-semibold mb-0.5" style={{ color: 'var(--nb-accent)' }}>
                                    声线范例台词：
                                  </div>
                                  {char.voiceAnchors[0].line}
                                </div>
                              )}
                              {(char.customSlots?.length ?? 0) > 0 && (
                                <div
                                  class="space-y-1 rounded-lg border p-2 text-[11.5px]"
                                  style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                                >
                                  <div class="text-[10.5px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                                    专属扩展槽位（{char.customSlots!.length}）
                                  </div>
                                  {char.customSlots!.map((slot) => (
                                    <div key={slot.id} class="leading-snug">
                                      <strong>{slot.key}：</strong>
                                      <span style={{ color: 'var(--nb-text-muted)' }}>{slot.value}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Live Dynamic State Visualizer */}
                            {st && (
                              <div class="space-y-2.5">
                                <div class="flex items-center justify-between">
                                  <span class="text-[11.5px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                                    当前分支动态状态快照
                                  </span>
                                  <span class="flex items-center gap-1 text-[11px]" style={{ color: 'var(--nb-warn)' }}>
                                    <Flame size={11} />
                                    情绪唤醒 {st.arousalLevel}/5
                                  </span>
                                </div>

                                {/* Arousal Selector */}
                                <div class="flex gap-1">
                                  {([1, 2, 3, 4, 5] as const).map((lvl) => (
                                    <button
                                      key={lvl}
                                      type="button"
                                      onClick={() =>
                                        updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                          ...prev,
                                          arousalLevel: lvl,
                                        }))
                                      }
                                      class="flex-1 rounded-lg py-1 text-[11px] font-bold"
                                      style={{
                                        backgroundColor:
                                          st.arousalLevel >= lvl
                                            ? lvl >= 4
                                              ? 'var(--nb-danger)'
                                              : 'var(--nb-warn)'
                                            : 'var(--nb-surface-2)',
                                        color: st.arousalLevel >= lvl ? '#fff' : 'var(--nb-text-faint)',
                                      }}
                                    >
                                      L{lvl}
                                    </button>
                                  ))}
                                </div>

                                {/* Location & Attire */}
                                <div class="grid grid-cols-1 gap-1.5 text-[11.5px]">
                                  <input
                                    type="text"
                                    value={st.locationDesc}
                                    onInput={(e) =>
                                      updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                        ...prev,
                                        locationDesc: (e.target as HTMLInputElement).value,
                                      }))
                                    }
                                    placeholder="当前地点…"
                                    class="rounded-lg border px-2 py-1 outline-none"
                                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                                  />
                                  <input
                                    type="text"
                                    value={st.attire}
                                    onInput={(e) =>
                                      updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                        ...prev,
                                        attire: (e.target as HTMLInputElement).value,
                                      }))
                                    }
                                    placeholder="衣着外貌…"
                                    class="rounded-lg border px-2 py-1 outline-none"
                                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                                  />
                                </div>

                                {/* Physical Injuries */}
                                <div class="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}>
                                  <div class="mb-1.5 text-[11px] font-bold" style={{ color: 'var(--nb-danger)' }}>
                                    物理伤势硬限制 ({st.injuries.length})
                                  </div>
                                  {st.injuries.map((inj, i) => (
                                    <div
                                      key={i}
                                      class="mb-1 flex items-start justify-between gap-2 rounded-lg px-2 py-1 text-[11px]"
                                      style={{ backgroundColor: 'var(--nb-danger-bg)' }}
                                    >
                                      <div>
                                        <span class="font-bold" style={{ color: 'var(--nb-danger)' }}>
                                          {inj.part}
                                        </span>
                                        <span class="ml-1" style={{ color: 'var(--nb-text-muted)' }}>
                                          · {inj.functionalLimit}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                            ...prev,
                                            injuries: prev.injuries.filter((_, idx) => idx !== i),
                                          }))
                                        }
                                        class="shrink-0 text-[10px] underline"
                                        style={{ color: 'var(--nb-success)' }}
                                      >
                                        愈合
                                      </button>
                                    </div>
                                  ))}
                                  <div class="mt-1.5 flex gap-1">
                                    <input
                                      type="text"
                                      value={newInjuryPart}
                                      onInput={(e) => setNewInjuryPart((e.target as HTMLInputElement).value)}
                                      placeholder="部位"
                                      class="w-20 rounded-lg border px-2 py-1 text-[11px] outline-none"
                                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                                    />
                                    <input
                                      type="text"
                                      value={newInjuryLimit}
                                      onInput={(e) => setNewInjuryLimit((e.target as HTMLInputElement).value)}
                                      placeholder="动作受限说明…"
                                      class="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[11px] outline-none"
                                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!newInjuryPart.trim()) return;
                                        updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                          ...prev,
                                          injuries: [
                                            ...prev.injuries,
                                            {
                                              part: newInjuryPart.trim(),
                                              severity: 'moderate',
                                              functionalLimit: newInjuryLimit.trim() || '行动受限',
                                            },
                                          ],
                                        }));
                                        setNewInjuryPart('');
                                        setNewInjuryLimit('');
                                      }}
                                      class="rounded-lg px-2 py-1 text-[11px] font-semibold"
                                      style={{ backgroundColor: 'var(--nb-danger)', color: '#fff' }}
                                    >
                                      +伤
                                    </button>
                                  </div>
                                </div>

                                {/* Relationships Progress Bars */}
                                {Object.keys(st.relationships).length > 0 && (
                                  <div class="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}>
                                    <div class="mb-1.5 flex items-center gap-1 text-[11px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                                      <Heart size={11} />
                                      <span>关系张力矩阵</span>
                                    </div>
                                    <div class="space-y-2">
                                      {Object.values(st.relationships).map((rel) => {
                                        const targetName =
                                          book.characters.find((c) => c.id === rel.targetCharId)?.name ??
                                          rel.targetCharId;
                                        return (
                                          <div key={rel.targetCharId} class="space-y-1 text-[11px]">
                                            <div class="flex justify-between font-semibold">
                                              <span>对 {targetName}</span>
                                              <span style={{ color: 'var(--nb-text-faint)' }}>
                                                {rel.currentStance}
                                              </span>
                                            </div>
                                            <div class="grid grid-cols-3 gap-1.5">
                                              {[
                                                { label: '好感', val: rel.affinity, color: '#E15B78' },
                                                { label: '信任', val: rel.trust, color: 'var(--nb-success)' },
                                                { label: '戒备', val: rel.wariness, color: 'var(--nb-warn)' },
                                              ].map((bar) => (
                                                <div key={bar.label}>
                                                  <div class="flex justify-between text-[10px]">
                                                    <span>{bar.label}</span>
                                                    <span class="tabular-nums">{bar.val}</span>
                                                  </div>
                                                  <div class="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--nb-surface-2)' }}>
                                                    <div
                                                      class="h-full rounded-full"
                                                      style={{
                                                        width: `${Math.min(100, Math.max(0, bar.val))}%`,
                                                        backgroundColor: bar.color,
                                                      }}
                                                    />
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* Epistemic Blind Spots Redlines */}
                                <div class="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}>
                                  <div class="mb-1.5 flex items-center gap-1 text-[11px] font-bold" style={{ color: 'var(--nb-hard-fg)' }}>
                                    <EyeOff size={11} />
                                    <span>信息差盲区红线 ({st.activeBlindSpots.length})</span>
                                  </div>
                                  {st.activeBlindSpots.map((bs, idx) => (
                                    <div
                                      key={bs.secretId}
                                      class="mb-1.5 flex items-start justify-between gap-2 rounded-lg p-2 text-[11px]"
                                      style={{ backgroundColor: 'var(--nb-hard-bg)' }}
                                    >
                                      <div class="leading-snug">
                                        <div class="font-semibold" style={{ color: 'var(--nb-hard-fg)' }}>
                                          未知：{bs.summary}
                                        </div>
                                        {bs.blindspotGuardrail && (
                                          <div class="mt-0.5 text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                                            红线：{bs.blindspotGuardrail}
                                          </div>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                            ...prev,
                                            activeBlindSpots: prev.activeBlindSpots.filter((_, i) => i !== idx),
                                            knownOrSuspected: [
                                              ...prev.knownOrSuspected,
                                              { ...bs, status: 'known' },
                                            ],
                                          }))
                                        }
                                        class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                        style={{ backgroundColor: 'var(--nb-surface)', color: 'var(--nb-accent)' }}
                                      >
                                        已揭晓
                                      </button>
                                    </div>
                                  ))}
                                  <div class="mt-1.5 flex gap-1">
                                    <input
                                      type="text"
                                      value={newBlindSpot}
                                      onInput={(e) => setNewBlindSpot((e.target as HTMLInputElement).value)}
                                      placeholder="新增此角色尚不知晓的秘密红线…"
                                      class="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[11px] outline-none"
                                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!newBlindSpot.trim()) return;
                                        updateCurrentCharacterDynamicState(char.id, (prev) => ({
                                          ...prev,
                                          activeBlindSpots: [
                                            ...prev.activeBlindSpots,
                                            {
                                              secretId: `bs_${Date.now().toString(36)}`,
                                              summary: newBlindSpot.trim(),
                                              status: 'unknown_blindspot',
                                              blindspotGuardrail: `严禁让${char.name}提前知道或暗示：${newBlindSpot.trim()}`,
                                            },
                                          ],
                                        }));
                                        setNewBlindSpot('');
                                      }}
                                      class="rounded-lg px-2 py-1 text-[11px] font-semibold"
                                      style={{ backgroundColor: 'var(--nb-hard-fg)', color: '#fff' }}
                                    >
                                      +盲区
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {/* ==================== TAB 3: LOREBOOK ==================== */}
          {tab === 'lore' && (
            <div class="space-y-3">
              {editingLore ? (
                <div class="space-y-3 nb-anim-fade">
                  <div class="flex items-center justify-between">
                    <span class="text-[13.5px] font-bold">编辑世界书条目</span>
                    <button
                      type="button"
                      onClick={() => setEditingLore(null)}
                      class="text-[12px]"
                      style={{ color: 'var(--nb-text-muted)' }}
                    >
                      返回
                    </button>
                  </div>
                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      条目标题 *
                    </label>
                    <input
                      type="text"
                      value={editingLore.title}
                      onInput={(e) =>
                        setEditingLore({ ...editingLore, title: (e.target as HTMLInputElement).value })
                      }
                      class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12.5px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>
                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      主触发关键词（逗号分隔）
                    </label>
                    <input
                      type="text"
                      value={editingLore.primaryKeys.join(', ')}
                      onInput={(e) =>
                        setEditingLore({
                          ...editingLore,
                          primaryKeys: (e.target as HTMLInputElement).value
                            .split(/[,，、]/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="例如：虎符, 盐税, 盐仓"
                      class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        权重优先级 (1-100)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={editingLore.priority}
                        onInput={(e) =>
                          setEditingLore({
                            ...editingLore,
                            priority: Number((e.target as HTMLInputElement).value) || 50,
                          })
                        }
                        class="mt-1 w-full rounded-xl border px-2.5 py-1.5 text-[12px] outline-none"
                        style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                      />
                    </div>
                    <label class="mt-5 flex items-center gap-2 text-[12px]">
                      <input
                        type="checkbox"
                        checked={Boolean(editingLore.alwaysActive)}
                        onChange={(e) =>
                          setEditingLore({
                            ...editingLore,
                            alwaysActive: (e.target as HTMLInputElement).checked,
                          })
                        }
                      />
                      <span>常驻激活</span>
                    </label>
                  </div>
                  <div>
                    <label class="text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      设定内容
                    </label>
                    <textarea
                      rows={5}
                      value={editingLore.content}
                      onInput={(e) =>
                        setEditingLore({
                          ...editingLore,
                          content: (e.target as HTMLTextAreaElement).value,
                        })
                      }
                      class="mt-1 w-full rounded-xl border p-2.5 text-[12.5px] leading-relaxed outline-none"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border-strong)' }}
                    />
                  </div>
                  <div class="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingLore(null)}
                      class="flex-1 rounded-xl py-2.5 text-[12.5px] font-semibold"
                      style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!editingLore.title.trim()) {
                          pushToast('请填写世界书标题', 'warn');
                          return;
                        }
                        upsertLorebookEntry(editingLore);
                        setEditingLore(null);
                      }}
                      class="flex-1 rounded-xl py-2.5 text-[12.5px] font-bold"
                      style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                    >
                      保存条目
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Lorebook Action Bar: 300+ Preset Library + AI Passage Summarizer + Manual Add */}
                  <div class="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPresetLibraryOpen(true)}
                      class="flex items-center justify-center gap-1 rounded-xl border py-2 text-[11.5px] font-bold"
                      style={{
                        backgroundColor: 'var(--nb-accent-soft)',
                        borderColor: 'var(--nb-accent)',
                        color: 'var(--nb-accent)',
                      }}
                    >
                      <BookOpen size={12} />
                      <span>300+预设库</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAiLoreBox(!showAiLoreBox)}
                      class="flex items-center justify-center gap-1 rounded-xl border py-2 text-[11.5px] font-bold"
                      style={{
                        backgroundColor: showAiLoreBox ? 'var(--nb-accent)' : 'var(--nb-surface-2)',
                        borderColor: showAiLoreBox ? 'var(--nb-accent)' : 'var(--nb-border-strong)',
                        color: showAiLoreBox ? 'var(--nb-accent-fg)' : 'var(--nb-text)',
                      }}
                    >
                      <Sparkles size={12} />
                      <span>AI行文提炼</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingLore(createBlankLore())}
                      class="flex items-center justify-center gap-1 rounded-xl py-2 text-[11.5px] font-bold"
                      style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                    >
                      <Plus size={12} />
                      <span>手写条目</span>
                    </button>
                  </div>

                  {/* AI World Passage -> Structured Lorebook Summarizer Panel */}
                  {showAiLoreBox && (
                    <div
                      class="space-y-2.5 rounded-2xl border p-3 nb-anim-fade"
                      style={{
                        backgroundColor: 'var(--nb-bg)',
                        borderColor: 'var(--nb-accent)',
                      }}
                    >
                      <div class="flex items-center justify-between">
                        <span
                          class="flex items-center gap-1.5 text-[12.5px] font-bold"
                          style={{ color: 'var(--nb-accent)' }}
                        >
                          <Sparkles size={14} />
                          <span>自由行文 → AI 总结概括世界书</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAiLoreBox(false)}
                          style={{ color: 'var(--nb-text-muted)' }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                      <p class="text-[11px] leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
                        写一段或多段世界观构思（势力格局、时代风貌、货币物价、魔法规则、地理禁忌等），大模型将自动浓缩提炼并拆分为带触发关键词的世界书词条。
                      </p>
                      <textarea
                        rows={5}
                        value={aiLorePassage}
                        onInput={(e) => setAiLorePassage((e.target as HTMLTextAreaElement).value)}
                        placeholder="在此自由行文你的世界设定，例如：大靖年间朝廷推行海禁，私贩硫磺者满门抄斩；沿海渔村通行剪边银角，一两纹银可买稻米两石。传闻黑礁岛海底埋有前朝沉船与寒铁古碑……"
                        class="w-full rounded-xl border p-2.5 text-[12px] leading-relaxed outline-none"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-border-strong)',
                        }}
                      />
                      <div class="flex items-center justify-between gap-2">
                        <span class="truncate text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                          {isDemoMode
                            ? '演示模式：本地智能提炼'
                            : `引擎：${activeEngine?.name ?? '主模型'}`}
                        </span>
                        <button
                          type="button"
                          disabled={aiLoreLoading}
                          onClick={() => void handleAiExtractLore()}
                          class="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-bold disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--nb-accent)',
                            color: 'var(--nb-accent-fg)',
                          }}
                        >
                          {aiLoreLoading ? (
                            <Loader2 size={13} class="animate-spin" />
                          ) : (
                            <Wand2 size={13} />
                          )}
                          <span>{aiLoreLoading ? 'AI 总结提炼中…' : 'AI 生成世界书'}</span>
                        </button>
                      </div>

                      {aiLorePreview.length > 0 && (
                        <div class="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--nb-border)' }}>
                          <div class="flex items-center justify-between">
                            <span class="text-[11.5px] font-bold" style={{ color: 'var(--nb-success)' }}>
                              已提炼 {aiLorePreview.length} 条世界书预览
                            </span>
                            <div class="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setAiLorePreview([])}
                                class="text-[11px]"
                                style={{ color: 'var(--nb-text-faint)' }}
                              >
                                清空
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  batchImportLorebookEntries(aiLorePreview);
                                  setAiLorePreview([]);
                                  setAiLorePassage('');
                                }}
                                class="rounded-lg px-2.5 py-1 text-[11px] font-bold"
                                style={{
                                  backgroundColor: 'var(--nb-success)',
                                  color: '#fff',
                                }}
                              >
                                一键全部导入
                              </button>
                            </div>
                          </div>

                          {aiLorePreview.map((item, idx) => (
                            <div
                              key={item.id}
                              class="space-y-1.5 rounded-xl border p-2.5 text-[11.5px]"
                              style={{
                                backgroundColor: 'var(--nb-surface)',
                                borderColor: 'var(--nb-border)',
                              }}
                            >
                              <div class="flex items-center justify-between gap-2">
                                <span class="font-bold">{item.title}</span>
                                <div class="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      upsertLorebookEntry(item);
                                      setAiLorePreview((prev) => prev.filter((_, i) => i !== idx));
                                    }}
                                    class="rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--nb-accent-soft)',
                                      color: 'var(--nb-accent)',
                                    }}
                                  >
                                    导入
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingLore(item);
                                      setAiLorePreview((prev) => prev.filter((_, i) => i !== idx));
                                    }}
                                    class="text-[10.5px]"
                                    style={{ color: 'var(--nb-text-muted)' }}
                                  >
                                    精修
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAiLorePreview((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    style={{ color: 'var(--nb-danger)' }}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </div>
                              <div class="flex flex-wrap gap-1">
                                {item.primaryKeys.map((k) => (
                                  <span
                                    key={k}
                                    class="rounded px-1.5 py-0.5 text-[10px]"
                                    style={{
                                      backgroundColor: 'var(--nb-surface-2)',
                                      color: 'var(--nb-text-muted)',
                                    }}
                                  >
                                    {k}
                                  </span>
                                ))}
                              </div>
                              <p class="leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
                                {item.content}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {book.lorebook.map((entry) => {
                    const wasRecalled = lastPacket?.activeLoreIds.includes(entry.id);
                    return (
                      <div
                        key={entry.id}
                        class="rounded-2xl border p-3"
                        style={{
                          backgroundColor: 'var(--nb-bg)',
                          borderColor: wasRecalled ? 'var(--nb-success)' : 'var(--nb-border)',
                          opacity: entry.enabled ? 1 : 0.55,
                        }}
                      >
                        <div class="flex items-start justify-between gap-2">
                          <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-1.5">
                              <span class="text-[13px] font-bold">{entry.title}</span>
                              {wasRecalled && (
                                <span
                                  class="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                                  style={{ backgroundColor: 'var(--nb-success-bg)', color: 'var(--nb-success)' }}
                                >
                                  上轮已召回
                                </span>
                              )}
                            </div>
                            <div class="mt-1 flex flex-wrap gap-1">
                              {entry.primaryKeys.map((k) => (
                                <span
                                  key={k}
                                  class="rounded px-1.5 py-0.5 text-[10px]"
                                  style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
                                >
                                  {k}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div class="flex shrink-0 items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={entry.enabled}
                              onChange={() =>
                                upsertLorebookEntry({ ...entry, enabled: !entry.enabled })
                              }
                            />
                            <button
                              type="button"
                              onClick={() => setEditingLore(JSON.parse(JSON.stringify(entry)))}
                              style={{ color: 'var(--nb-accent)' }}
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteLorebookEntry(entry.id)}
                              style={{ color: 'var(--nb-danger)' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <p class="mt-2 text-[12px] leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
                          {entry.content}
                        </p>
                      </div>
                    );
                  })}

                  {book.lorebook.length === 0 && (
                    <div class="py-10 text-center text-[12.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                      <Library size={26} class="mx-auto mb-2 opacity-50" />
                      暂无世界书条目，点击右上角添加地理、势力或道具规则。
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ==================== TAB 4: ANTI-OOC & POST-TURN SYNC ==================== */}
          {tab === 'ooc' && (
            <div class="space-y-4">
              {/* Action Buttons Row */}
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const issues = runL1OocCheck();
                    pushToast(
                      issues.length === 0
                        ? 'L1 零成本规则体检通过，未发现禁忌或AI套话！'
                        : `L1 规则体检发现 ${issues.length} 处风险`,
                      issues.length === 0 ? 'success' : 'warn',
                    );
                  }}
                  class="flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-[12px] font-bold"
                  style={{
                    backgroundColor: 'var(--nb-surface-2)',
                    borderColor: 'var(--nb-border-strong)',
                    color: 'var(--nb-text)',
                  }}
                >
                  <ShieldAlert size={14} style={{ color: 'var(--nb-accent)' }} />
                  <span>一键 L1 规则体检</span>
                </button>

                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => void runPostTurnAnalysis(activeVerId ?? undefined, true)}
                  class="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[12px] font-bold disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--nb-accent)',
                    color: 'var(--nb-accent-fg)',
                  }}
                >
                  <RefreshCw size={13} class={isAnalyzing ? 'animate-spin' : ''} />
                  <span>{isAnalyzing ? '深度审计中…' : '提取状态与OOC'}</span>
                </button>
              </div>

              {/* L1 OOC Lint Results */}
              <div>
                <div class="mb-2 flex items-center justify-between text-[12px] font-bold">
                  <span>L1 零成本规则 OOC 体检结果</span>
                  <span style={{ color: l1Issues.length > 0 ? 'var(--nb-danger)' : 'var(--nb-success)' }}>
                    {l1Issues.length === 0 ? '✓ 干净无告警' : `${l1Issues.length} 处待检查`}
                  </span>
                </div>

                {l1Issues.length > 0 && (
                  <div class="space-y-2">
                    {l1Issues.map((issue) => (
                      <div
                        key={issue.issueId}
                        class="rounded-2xl border p-3 text-[12px]"
                        style={{
                          backgroundColor:
                            issue.severity === 'error' ? 'var(--nb-danger-bg)' : 'var(--nb-warn-bg)',
                          borderColor: 'var(--nb-border)',
                        }}
                      >
                        <div class="flex items-center justify-between gap-2">
                          <span
                            class="flex items-center gap-1 font-bold"
                            style={{
                              color: issue.severity === 'error' ? 'var(--nb-danger)' : 'var(--nb-warn)',
                            }}
                          >
                            {issue.severity === 'error' ? (
                              <AlertOctagon size={13} />
                            ) : (
                              <AlertTriangle size={13} />
                            )}
                            <span>{OOC_CATEGORY_LABELS[issue.category] ?? issue.category}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleJumpRewriteForIssue(
                                issue.originalText,
                                issue.surgicalRewriteSuggestion,
                              )
                            }
                            class="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              backgroundColor: 'var(--nb-surface)',
                              color: 'var(--nb-accent)',
                            }}
                          >
                            <Wand2 size={11} />
                            <span>局部修复</span>
                          </button>
                        </div>
                        <p class="mt-1 font-medium">{issue.explanation}</p>
                        <div
                          class="mt-1.5 rounded-lg p-2 text-[11.5px] italic"
                          style={{ backgroundColor: 'var(--nb-surface)', color: 'var(--nb-text-muted)' }}
                        >
                          “{issue.originalText}”
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* PostTurnAnalyzer Diff State Sync Cards */}
              <div>
                <div class="mb-2 flex items-center justify-between text-[12px] font-bold">
                  <span>侧车状态变更 Diff 确认卡片</span>
                  {analysis && (
                    <span class="text-[10.5px] font-normal" style={{ color: 'var(--nb-text-faint)' }}>
                      {analysis.analyzerModel}
                    </span>
                  )}
                </div>

                {analysis && analysis.deltas.length > 0 ? (
                  <div class="space-y-2.5">
                    {analysis.deltas.map((delta) => {
                      const decided = delta.userDecision !== 'pending';
                      return (
                        <div
                          key={delta.id}
                          class="rounded-2xl border p-3 text-[12px]"
                          style={{
                            backgroundColor: 'var(--nb-bg)',
                            borderColor:
                              delta.userDecision === 'accepted'
                                ? 'var(--nb-success)'
                                : delta.userDecision === 'rejected'
                                  ? 'var(--nb-border)'
                                  : 'var(--nb-accent)',
                            opacity: delta.userDecision === 'rejected' ? 0.55 : 1,
                          }}
                        >
                          <div class="flex items-center justify-between gap-2">
                            <span
                              class="rounded-md px-1.5 py-0.5 text-[10.5px] font-bold"
                              style={{ backgroundColor: 'var(--nb-accent-soft)', color: 'var(--nb-accent)' }}
                            >
                              {DELTA_KIND_LABELS[delta.kind] ?? delta.kind}
                            </span>
                            <span class="text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                              置信度 {Math.round(delta.confidence * 100)}%
                            </span>
                          </div>

                          <div class="mt-1.5 font-semibold">{delta.summary}</div>

                          {(delta.beforeValue || delta.afterValue) && (
                            <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                              {delta.beforeValue && (
                                <span class="nb-diff-del">{delta.beforeValue}</span>
                              )}
                              <span>→</span>
                              <span class="nb-diff-ins">{delta.afterValue}</span>
                            </div>
                          )}

                          {delta.evidenceQuote && (
                            <div
                              class="mt-2 rounded-lg border-l-2 px-2 py-1 text-[11px] italic"
                              style={{
                                backgroundColor: 'var(--nb-surface)',
                                borderColor: 'var(--nb-accent)',
                                color: 'var(--nb-text-muted)',
                              }}
                            >
                              原文证据：“{delta.evidenceQuote}”
                            </div>
                          )}

                          <div class="mt-2.5 flex items-center justify-end gap-2">
                            {decided ? (
                              <span
                                class="text-[11px] font-semibold"
                                style={{
                                  color:
                                    delta.userDecision === 'accepted'
                                      ? 'var(--nb-success)'
                                      : 'var(--nb-text-faint)',
                                }}
                              >
                                {delta.userDecision === 'accepted' ? '✓ 已采纳同步至快照' : '已忽略'}
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    activeVerId && decideStateDelta(activeVerId, delta.id, 'rejected')
                                  }
                                  class="rounded-lg px-2.5 py-1 text-[11.5px]"
                                  style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
                                >
                                  忽略
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    activeVerId && decideStateDelta(activeVerId, delta.id, 'accepted')
                                  }
                                  class="flex items-center gap-1 rounded-lg px-3 py-1 text-[11.5px] font-semibold"
                                  style={{ backgroundColor: 'var(--nb-success)', color: '#fff' }}
                                >
                                  <Check size={12} />
                                  <span>采纳同步</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    class="rounded-2xl border border-dashed p-5 text-center text-[12px]"
                    style={{ borderColor: 'var(--nb-border-strong)', color: 'var(--nb-text-faint)' }}
                  >
                    <Sparkles size={20} class="mx-auto mb-1.5 opacity-60" />
                    点击上方「提取状态与OOC」，系统将把伤势、关系、物品与新设定整理为带原文证据的 Diff 卡片供你一键审定。
                  </div>
                )}
              </div>

              {/* Deep Analyzer OOC Issues if any */}
              {analysis && analysis.oocIssues.length > 0 && (
                <div class="space-y-2">
                  <div class="text-[12px] font-bold" style={{ color: 'var(--nb-danger)' }}>
                    深度语义 OOC 预警 ({analysis.oocIssues.length})
                  </div>
                  {analysis.oocIssues.map((oi) => (
                    <div
                      key={oi.issueId}
                      class="rounded-xl border p-2.5 text-[12px]"
                      style={{ backgroundColor: 'var(--nb-danger-bg)', borderColor: 'var(--nb-danger)' }}
                    >
                      <div class="font-bold" style={{ color: 'var(--nb-danger)' }}>
                        {oi.violatedRule}
                      </div>
                      <p class="mt-1">{oi.explanation}</p>
                    </div>
                  ))}
                </div>
              )}

              <div class="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                <Users size={12} />
                <span>状态快照与定稿版本 1:1 绑定，切换平行版本零串台。</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* 300+ Preset Lorebook Library Modal */}
      <LorebookPresetModal
        open={presetLibraryOpen}
        onClose={() => setPresetLibraryOpen(false)}
      />
    </div>
  );
}
