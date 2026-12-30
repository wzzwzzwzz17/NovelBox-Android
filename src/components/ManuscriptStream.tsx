// ============================================================================
// NovelBox ManuscriptStream — Zero-Bubble Publishing Book Canvas
// 24px Collapsible Director Bar + Swipe Versions + Version Diff + Sanitization Badge
// + Native Auto-Grow Textarea In-Place Editing + Surgical Red/Green Diff Rewrite
// + Debug X-Ray (<think>, <beat_plan>, 4-Layer Prompt Pyramid, KV Cache & Cost)
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import fastDiff from 'fast-diff';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Cpu,
  Edit3,
  Eye,
  GitCompare,
  Layers,
  Lock,
  MessageSquare,
  PenLine,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Trash2,
  Unlock,
  Wand2,
  X,
} from 'lucide-preact';
import type { GenerationVersion, SceneNode } from '../core/schema';
import { formatChapterHeading } from '../core/exporter';
import {
  acceptInlineRewrite,
  activeBook,
  activeChapter,
  activeChapterChars,
  addManualScene,
  addMetaNote,
  closeInlineRewrite,
  deleteSceneNode,
  focusedSceneId,
  inlineRewriteState,
  lastCompiledPacket,
  openInlineRewrite,
  restoreOriginalAiProse,
  rightDrawerOpen,
  rightDrawerTab,
  runInlineRewrite,
  scrollTargetSceneId,
  settings,
  streamingState,
  switchSceneVersion,
  toggleVersionLock,
  updateMetaNoteText,
  updateSceneProse,
  updateSettings,
} from '../store/appStore';

function renderParagraphWithDialogue(text: string, highlightDialogue: boolean) {
  if (!highlightDialogue) return text;
  const parts = text.split(/(“[^”]*”|「[^」]*」|『[^』]*』)/g);
  return parts.map((part, idx) => {
    if (/^(?:“[^”]*”|「[^」]*」|『[^』]*』)$/.test(part)) {
      return (
        <span key={idx} class="nb-dialogue">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

interface InlineDiffProps {
  before: string;
  after: string;
}

function InlineCharDiff({ before, after }: InlineDiffProps) {
  const diffs = useMemo(() => fastDiff(before, after), [before, after]);
  return (
    <div class="nb-manuscript-prose text-[15px] leading-relaxed whitespace-pre-wrap">
      {diffs.map(([op, text], i) => {
        if (op === -1) {
          return (
            <span key={i} class="nb-diff-del">
              {text}
            </span>
          );
        }
        if (op === 1) {
          return (
            <span key={i} class="nb-diff-ins">
              {text}
            </span>
          );
        }
        return <span key={i}>{text}</span>;
      })}
    </div>
  );
}

interface AutoGrowTextareaProps {
  value: string;
  onInput: (val: string) => void;
  autoFocus?: boolean;
  placeholder?: string;
}

function AutoGrowTextarea({ value, onInput, autoFocus, placeholder }: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(120, el.scrollHeight + 4)}px`;
  }, [value]);

  useEffect(() => {
    if (autoFocus && ref.current) {
      ref.current.focus();
      const end = ref.current.value.length;
      ref.current.setSelectionRange(end, end);
    }
  }, [autoFocus]);

  return (
    <textarea
      ref={ref}
      class="nb-inline-textarea"
      value={value}
      placeholder={placeholder}
      onInput={(e) => onInput((e.target as HTMLTextAreaElement).value)}
    />
  );
}

export function ManuscriptStream() {
  const book = activeBook.value;
  const chapter = activeChapter.value;
  const cfg = settings.value;
  const stream = streamingState.value;
  const rewrite = inlineRewriteState.value;
  const focusId = focusedSceneId.value;
  const scrollTarget = scrollTargetSceneId.value;
  const packet = lastCompiledPacket.value;
  const chapterWordCount = activeChapterChars.value;

  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [expandedBarIds, setExpandedBarIds] = useState<Record<string, boolean>>({});
  const [sanitizationInspectId, setSanitizationInspectId] = useState<string | null>(null);
  const [diffCompareSceneId, setDiffCompareSceneId] = useState<string | null>(null);
  const [diffBaseVersionId, setDiffBaseVersionId] = useState<string | null>(null);
  const [expandedThinkIds, setExpandedThinkIds] = useState<Record<string, boolean>>({});
  const [expandedBeatIds, setExpandedBeatIds] = useState<Record<string, boolean>>({});
  const [showPromptPyramid, setShowPromptPyramid] = useState(false);
  const [liveThinkExpanded, setLiveThinkExpanded] = useState(false);
  const [customRewritePrompt, setCustomRewritePrompt] = useState('');
  const [pickerSceneId, setPickerSceneId] = useState<string | null>(null);
  const [nativeSelection, setNativeSelection] = useState<{
    sceneId: string;
    versionId: string;
    text: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);

  // Scroll to target scene when triggered from Full-Text Search
  useEffect(() => {
    if (!scrollTarget) return;
    const el = document.getElementById(`scene-node-${scrollTarget}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    scrollTargetSceneId.value = null;
  }, [scrollTarget]);

  // Smooth auto-scroll during active streaming
  useEffect(() => {
    if (stream.active && bottomSentinelRef.current) {
      bottomSentinelRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [stream.active, stream.proseText.length]);

  // Detect native text selection inside a manuscript scene
  useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setNativeSelection(null);
        return;
      }
      const txt = sel.toString().trim();
      if (txt.length < 4 || txt.length > 800) {
        setNativeSelection(null);
        return;
      }
      let node: Node | null = sel.anchorNode;
      while (node && node !== document.body) {
        if (node instanceof HTMLElement && node.dataset.sceneId && node.dataset.versionId) {
          setNativeSelection({
            sceneId: node.dataset.sceneId,
            versionId: node.dataset.versionId,
            text: txt,
          });
          return;
        }
        node = node.parentNode;
      }
      setNativeSelection(null);
    };

    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  if (!book || !chapter) {
    return (
      <div class="flex flex-1 items-center justify-center p-8 text-sm" style={{ color: 'var(--nb-text-muted)' }}>
        暂无打开的章节
      </div>
    );
  }

  const volume = book.volumes.find((v) => v.id === chapter.volumeId);
  const mainChapterOrdinal = (() => {
    let ord = 0;
    for (const v of [...book.volumes].sort((a, b) => a.volumeIndex - b.volumeIndex)) {
      for (const cid of v.chapterIds) {
        const c = book.chapters[cid];
        if (!c) continue;
        if (c.chapterKind === 'main') ord += 1;
        if (c.id === chapter.id) return ord;
      }
    }
    return 1;
  })();

  const formattedHeading = formatChapterHeading(
    chapter,
    mainChapterOrdinal,
    book.exportConfig.chapterNumberStyle,
  );
  const sortedScenes = [...chapter.scenes].sort((a, b) => a.orderIndex - b.orderIndex);
  const doneChecklist = chapter.outlineChecklist.filter((c) => c.done).length;
  const totalChecklist = chapter.outlineChecklist.length;

  const isDebug = cfg.viewMode === 'debug';
  const isZen = cfg.zenReadMode;

  const handleOpenPickerForScene = (scene: SceneNode, ver: GenerationVersion) => {
    const paragraphs = ver.finalProse
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length === 1) {
      openInlineRewrite(scene.id, ver.id, 0, ver.finalProse.length, ver.finalProse);
      setCustomRewritePrompt('');
    } else {
      setPickerSceneId(pickerSceneId === scene.id ? null : scene.id);
    }
  };

  const handleStartManualParagraph = () => {
    const newId = addManualScene('');
    if (newId) {
      setEditingSceneId(newId);
    }
  };

  return (
    <main
      ref={containerRef}
      class="relative z-10 flex-1 overflow-y-auto overscroll-contain"
      style={{
        paddingLeft: `${cfg.pagePaddingPx}px`,
        paddingRight: `${cfg.pagePaddingPx}px`,
      }}
      onClick={() => {
        if (cfg.focusParagraphMode && focusId) {
          focusedSceneId.value = null;
        }
      }}
    >
      <div class="mx-auto max-w-[680px] pt-5 pb-16">
        {/* Literary Chapter Title Header */}
        <header class="mb-7 text-center">
          {volume && (
            <div
              class="text-[11.5px] font-medium tracking-[0.18em] uppercase"
              style={{ color: 'var(--nb-text-faint)' }}
            >
              {volume.title}
            </div>
          )}
          <h1
            class="mt-1.5 text-[23px] font-bold tracking-wide"
            style={{ fontFamily: 'var(--nb-font-prose)', color: 'var(--nb-text)' }}
          >
            {formattedHeading}
          </h1>

          {!isZen && (
            <div class="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-[11.5px]">
              <span
                class="rounded-full px-2.5 py-0.5"
                style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
              >
                本章 {chapterWordCount.toLocaleString()} 字
              </span>
              {totalChecklist > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    rightDrawerTab.value = 'outline';
                    rightDrawerOpen.value = true;
                  }}
                  class="rounded-full px-2.5 py-0.5 transition-opacity hover:opacity-80"
                  style={{ backgroundColor: 'var(--nb-accent-soft)', color: 'var(--nb-accent)' }}
                >
                  细纲进度 {doneChecklist}/{totalChecklist}
                </button>
              )}
              {isDebug && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowPromptPyramid((v) => !v);
                  }}
                  class="flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium"
                  style={{ backgroundColor: 'var(--nb-hard-bg)', color: 'var(--nb-hard-fg)' }}
                >
                  <Layers size={11} />
                  <span>4层Prompt透视</span>
                </button>
              )}
            </div>
          )}

          {/* Editorial Hairline Ornament */}
          <div class="mx-auto mt-5 flex items-center justify-center gap-3 opacity-45">
            <span class="h-[1px] w-14" style={{ backgroundColor: 'var(--nb-border-strong)' }} />
            <span class="h-1.5 w-1.5 rotate-45" style={{ backgroundColor: 'var(--nb-accent)' }} />
            <span class="h-[1px] w-14" style={{ backgroundColor: 'var(--nb-border-strong)' }} />
          </div>
        </header>

        {/* Debug Mode: 4-Layer Prompt Pyramid Inspector */}
        {isDebug && showPromptPyramid && (
          <section
            class="mb-6 rounded-2xl border p-3.5 text-[12px] nb-anim-fade"
            style={{
              backgroundColor: 'var(--nb-surface)',
              borderColor: 'var(--nb-border-strong)',
            }}
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-1.5 font-bold" style={{ color: 'var(--nb-hard-fg)' }}>
                <Cpu size={14} />
                <span>4 层 KV-Cache 友好 Prompt 金字塔</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPromptPyramid(false)}
                style={{ color: 'var(--nb-text-faint)' }}
              >
                <X size={14} />
              </button>
            </div>
            {packet ? (
              <div class="mt-2.5 space-y-2">
                <div class="grid grid-cols-4 gap-1.5 text-center">
                  <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface-2)' }}>
                    <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>Layer 1 基座</div>
                    <div class="font-bold">{packet.layerTokens.layer1}t</div>
                  </div>
                  <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface-2)' }}>
                    <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>Layer 2 摘要</div>
                    <div class="font-bold">{packet.layerTokens.layer2}t</div>
                  </div>
                  <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface-2)' }}>
                    <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>Layer 3 净史</div>
                    <div class="font-bold">{packet.layerTokens.layer3}t</div>
                  </div>
                  <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface-2)' }}>
                    <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>Layer 4 动态</div>
                    <div class="font-bold">{packet.layerTokens.layer4}t</div>
                  </div>
                </div>
                <div class="flex flex-wrap items-center gap-2 text-[11.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                  <span>预估缓存命中率：<strong style={{ color: 'var(--nb-success)' }}>{Math.round(packet.estimatedCacheHitRate * 100)}%</strong></span>
                  <span>·</span>
                  <span>锚点卡：{packet.sceneAnchorCard.estimatedTokens}t (≤150t)</span>
                  <span>·</span>
                  <span>世界书召回：{packet.activeLoreIds.length} 条</span>
                </div>
                <pre
                  class="max-h-48 overflow-auto rounded-xl p-2.5 text-[11px] leading-relaxed whitespace-pre-wrap"
                  style={{ backgroundColor: 'var(--nb-bg)', color: 'var(--nb-text-muted)' }}
                >
                  {packet.sceneAnchorCard.xml}
                  {'\n\n'}
                  {packet.messages[packet.messages.length - 1]?.content.slice(0, 900)}
                </pre>
              </div>
            ) : (
              <p class="mt-2 text-[12px]" style={{ color: 'var(--nb-text-muted)' }}>
                发送一轮导演指令后，此处将实时透视真实编译的 4 层消息体与 KV Cache 断点分布。
              </p>
            )}
          </section>
        )}

        {/* Empty Chapter Guidance */}
        {sortedScenes.length === 0 && !stream.active && (
          <div
            class="my-10 rounded-2xl border border-dashed p-7 text-center"
            style={{ borderColor: 'var(--nb-border-strong)', backgroundColor: 'var(--nb-surface)' }}
          >
            <Clapperboard size={28} class="mx-auto mb-2.5 opacity-60" style={{ color: 'var(--nb-accent)' }} />
            <div class="text-[15px] font-bold">本章尚为空白稿纸</div>
            <p class="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
              在下方导演输入框写下第一幕剧情与{' '}
              <span class="nb-pill-hard text-[11.5px]">【字数:1500】</span> 即可直接起笔，或点击下方亲自手写。
            </p>
          </div>
        )}

        {/* Manuscript Scene Nodes Flow */}
        <div class="space-y-6">
          {sortedScenes.map((scene) => {
            // 1. Meta Chat / Author Marginalia Sticky Note (Strictly excluded from Export!)
            if (scene.nodeKind === 'meta_chat') {
              if (isZen) return null;
              return (
                <div
                  key={scene.id}
                  id={`scene-node-${scene.id}`}
                  class="rounded-2xl border border-dashed px-3.5 py-2.5 text-[13px]"
                  style={{
                    backgroundColor: 'var(--nb-soft-bg)',
                    borderColor: 'var(--nb-soft-border)',
                  }}
                >
                  <div class="mb-1 flex items-center justify-between">
                    <span
                      class="flex items-center gap-1.5 text-[11px] font-semibold"
                      style={{ color: 'var(--nb-soft-fg)' }}
                    >
                      <StickyNote size={12} />
                      <span>剧情便签 · 永不混入正文与导出</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteSceneNode(scene.id)}
                      class="rounded p-1 opacity-70 hover:opacity-100"
                      style={{ color: 'var(--nb-soft-fg)' }}
                      title="删除便签"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={scene.authorInputCabin.rawInput}
                    onInput={(e) => updateMetaNoteText(scene.id, (e.target as HTMLTextAreaElement).value)}
                    class="w-full resize-none bg-transparent text-[13px] leading-relaxed outline-none"
                    style={{ color: 'var(--nb-text)' }}
                  />
                </div>
              );
            }

            // 2. Manuscript / Author Manual Scene
            const activeVer = scene.generations.find((g) => g.id === scene.activeVersionId);
            if (!activeVer) return null;

            const verIdx = scene.generations.findIndex((g) => g.id === activeVer.id);
            const totalVers = scene.generations.length;
            const isLockedCanon = activeVer.status === 'locked_canon';
            const isEditing = editingSceneId === scene.id;
            const isBarExpanded = Boolean(expandedBarIds[scene.id]);

            const thinkSeg = activeVer.segments.find((s) => s.kind === 'thinking');
            const beatSeg = activeVer.segments.find((s) => s.kind === 'beat_plan');
            const preambleSeg = activeVer.segments.find((s) => s.kind === 'meta_preamble');
            const postscriptSeg = activeVer.segments.find((s) => s.kind === 'meta_postscript');
            const seamTrimmed = activeVer.segments.reduce((acc, s) => acc + (s.seamDedupTrimmed || 0), 0);
            const hasSanitization = Boolean(preambleSeg || postscriptSeg || seamTrimmed > 0);

            const isFocusedDim = cfg.focusParagraphMode && focusId !== null && focusId !== scene.id;
            const paragraphs = activeVer.finalProse
              .split(/\n+/)
              .map((p) => p.trim())
              .filter(Boolean);

            const cacheRatio =
              activeVer.tokenUsage && activeVer.tokenUsage.promptTokens > 0
                ? Math.round(
                    (activeVer.tokenUsage.cachedPromptTokens / activeVer.tokenUsage.promptTokens) * 100,
                  )
                : null;

            const isRewritingThis = rewrite && rewrite.sceneNodeId === scene.id;

            return (
              <article
                key={scene.id}
                id={`scene-node-${scene.id}`}
                class={isFocusedDim ? 'nb-focus-dim' : 'nb-focus-active'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (cfg.focusParagraphMode) {
                    focusedSceneId.value = focusId === scene.id ? null : scene.id;
                  }
                }}
              >
                {/* 24px Compact Collapsible Director Annotation Bar */}
                {!isZen && (
                  <div class="mb-2">
                    <div
                      class="flex min-h-[26px] items-center justify-between gap-1.5 rounded-lg px-2 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--nb-surface-2)',
                        color: 'var(--nb-text-muted)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBarIds((m) => ({ ...m, [scene.id]: !m[scene.id] }))
                        }
                        class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <Clapperboard
                          size={11}
                          class="shrink-0"
                          style={{ color: 'var(--nb-accent)' }}
                        />
                        <span class="truncate font-medium">
                          {scene.nodeKind === 'author_manual'
                            ? '手写段落'
                            : scene.authorInputCabin.ast.plotGuidance ||
                              scene.authorInputCabin.rawInput}
                        </span>
                        {scene.authorInputCabin.ast.hardDirectives.slice(0, 2).map((h, i) => (
                          <span
                            key={i}
                            class="hidden shrink-0 rounded px-1 py-0 text-[10px] sm:inline"
                            style={{
                              backgroundColor: 'var(--nb-hard-bg)',
                              color: 'var(--nb-hard-fg)',
                            }}
                          >
                            {h.rawText}
                          </span>
                        ))}
                      </button>

                      {/* Right Compact Controls */}
                      <div class="flex shrink-0 items-center gap-1">
                        {/* Sanitization Shield Badge */}
                        {hasSanitization && (
                          <button
                            type="button"
                            onClick={() =>
                              setSanitizationInspectId(
                                sanitizationInspectId === scene.id ? null : scene.id,
                              )
                            }
                            class="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--nb-success-bg)',
                              color: 'var(--nb-success)',
                            }}
                            title="StreamGuard 已自动净化寒暄/接缝，点击查看"
                          >
                            <ShieldCheck size={11} />
                            <span>已净化</span>
                          </button>
                        )}

                        {/* Swipe Version Stepper */}
                        {totalVers > 1 && (
                          <div
                            class="flex items-center rounded-md px-0.5"
                            style={{ backgroundColor: 'var(--nb-surface)' }}
                          >
                            <button
                              type="button"
                              disabled={verIdx <= 0}
                              onClick={() =>
                                switchSceneVersion(scene.id, scene.generations[verIdx - 1].id)
                              }
                              class="p-0.5 disabled:opacity-30"
                              title="上一版本"
                            >
                              <ChevronLeft size={12} />
                            </button>
                            <span class="px-0.5 text-[10.5px] font-bold tabular-nums">
                              {verIdx + 1}/{totalVers}
                            </span>
                            <button
                              type="button"
                              disabled={verIdx >= totalVers - 1}
                              onClick={() =>
                                switchSceneVersion(scene.id, scene.generations[verIdx + 1].id)
                              }
                              class="p-0.5 disabled:opacity-30"
                              title="下一版本"
                            >
                              <ChevronRight size={12} />
                            </button>
                          </div>
                        )}

                        {/* Dual Version Diff Compare Button */}
                        {totalVers > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (diffCompareSceneId === scene.id) {
                                setDiffCompareSceneId(null);
                              } else {
                                const other = scene.generations.find((g) => g.id !== activeVer.id);
                                setDiffBaseVersionId(other?.id ?? null);
                                setDiffCompareSceneId(scene.id);
                              }
                            }}
                            class="rounded p-0.5"
                            style={{
                              color:
                                diffCompareSceneId === scene.id
                                  ? 'var(--nb-accent)'
                                  : 'var(--nb-text-muted)',
                            }}
                            title="双版本差异对比"
                          >
                            <GitCompare size={12} />
                          </button>
                        )}

                        {/* Lock Canon Toggle */}
                        <button
                          type="button"
                          onClick={() => toggleVersionLock(scene.id, activeVer.id)}
                          class="rounded p-0.5"
                          style={{
                            color: isLockedCanon ? 'var(--nb-accent)' : 'var(--nb-text-faint)',
                          }}
                          title={isLockedCanon ? '已锁定定稿' : '锁定为定稿'}
                        >
                          {isLockedCanon ? <Lock size={11.5} /> : <Unlock size={11.5} />}
                        </button>

                        {/* Local Surgical Rewrite Button */}
                        <button
                          type="button"
                          onClick={() => handleOpenPickerForScene(scene, activeVer)}
                          class="rounded p-0.5"
                          style={{
                            color:
                              pickerSceneId === scene.id || isRewritingThis
                                ? 'var(--nb-accent)'
                                : 'var(--nb-text-muted)',
                          }}
                          title="局部精修 Diff"
                        >
                          <Wand2 size={11.5} />
                        </button>

                        {/* Toggle In-Place Native Editor */}
                        <button
                          type="button"
                          onClick={() => setEditingSceneId(isEditing ? null : scene.id)}
                          class="rounded p-0.5"
                          style={{
                            color: isEditing ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                          }}
                          title="原地编辑正文"
                        >
                          <Edit3 size={11.5} />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Full Director Input Cabin Metadata */}
                    {isBarExpanded && (
                      <div
                        class="mt-1.5 rounded-xl border p-2.5 text-[11.5px] nb-anim-fade"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-border)',
                        }}
                      >
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                            导演指令舱（永不导出） · {activeVer.charCount} 字 · {activeVer.actualModelId}
                            {activeVer.isHumanEdited ? ' · 已精修' : ''}
                          </span>
                          <div class="flex items-center gap-2">
                            {activeVer.isHumanEdited && (
                              <button
                                type="button"
                                onClick={() => restoreOriginalAiProse(scene.id, activeVer.id)}
                                class="flex items-center gap-0.5 text-[11px] font-medium"
                                style={{ color: 'var(--nb-accent)' }}
                              >
                                <RotateCcw size={11} />
                                <span>还原AI原稿</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteSceneNode(scene.id)}
                              class="flex items-center gap-0.5 text-[11px]"
                              style={{ color: 'var(--nb-danger)' }}
                            >
                              <Trash2 size={11} />
                              <span>删除节点</span>
                            </button>
                          </div>
                        </div>
                        <p class="mt-1 leading-relaxed" style={{ color: 'var(--nb-text)' }}>
                          {scene.authorInputCabin.rawInput}
                        </p>
                      </div>
                    )}

                    {/* Sanitization Inspector Popover */}
                    {sanitizationInspectId === scene.id && hasSanitization && (
                      <div
                        class="mt-1.5 rounded-xl border p-2.5 text-[11.5px] nb-anim-fade"
                        style={{
                          backgroundColor: 'var(--nb-success-bg)',
                          borderColor: 'var(--nb-border)',
                        }}
                      >
                        <div class="flex items-center justify-between font-semibold" style={{ color: 'var(--nb-success)' }}>
                          <span>StreamGuard 流式净化记录（已从书稿与导出隔离）</span>
                          <button type="button" onClick={() => setSanitizationInspectId(null)}>
                            <X size={13} />
                          </button>
                        </div>
                        {preambleSeg && (
                          <div class="mt-1.5">
                            <span class="font-medium" style={{ color: 'var(--nb-text-muted)' }}>已剥离寒暄开场白：</span>
                            <span class="nb-diff-del ml-1">{preambleSeg.content.trim()}</span>
                          </div>
                        )}
                        {postscriptSeg && (
                          <div class="mt-1">
                            <span class="font-medium" style={{ color: 'var(--nb-text-muted)' }}>已剥离尾部废话/字数汇报：</span>
                            <span class="nb-diff-del ml-1">{postscriptSeg.content.trim()}</span>
                          </div>
                        )}
                        {seamTrimmed > 0 && (
                          <div class="mt-1" style={{ color: 'var(--nb-text-muted)' }}>
                            续写接缝去重：自动裁除重复 {seamTrimmed} 字符。
                          </div>
                        )}
                      </div>
                    )}

                    {/* Dual-Version Diff Comparison Drawer */}
                    {diffCompareSceneId === scene.id && totalVers > 1 && (
                      <div
                        class="mt-1.5 rounded-xl border p-3 nb-anim-fade"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-border-strong)',
                        }}
                      >
                        <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                          <div class="flex items-center gap-1.5 font-bold">
                            <GitCompare size={13} style={{ color: 'var(--nb-accent)' }} />
                            <span>版本对比：</span>
                            <select
                              value={diffBaseVersionId ?? ''}
                              onChange={(e) =>
                                setDiffBaseVersionId((e.target as HTMLSelectElement).value)
                              }
                              class="rounded-md border px-1.5 py-0.5 text-[11px]"
                              style={{
                                backgroundColor: 'var(--nb-bg)',
                                borderColor: 'var(--nb-border-strong)',
                              }}
                            >
                              {scene.generations
                                .filter((g) => g.id !== activeVer.id)
                                .map((g) => (
                                  <option key={g.id} value={g.id}>
                                    版本 {g.versionIndex} ({g.charCount}字)
                                  </option>
                                ))}
                            </select>
                            <span>→ 当前版本 {activeVer.versionIndex}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDiffCompareSceneId(null)}
                            style={{ color: 'var(--nb-text-muted)' }}
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <div class="max-h-56 overflow-y-auto rounded-lg p-2.5" style={{ backgroundColor: 'var(--nb-bg)' }}>
                          <InlineCharDiff
                            before={
                              scene.generations.find((g) => g.id === diffBaseVersionId)?.finalProse ?? ''
                            }
                            after={activeVer.finalProse}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Debug X-Ray Cards: <think>, <beat_plan>, Token/Cache/Cost Telemetry */}
                {isDebug && !isZen && (
                  <div class="mb-2.5 space-y-1.5 text-[11.5px]">
                    {thinkSeg && (
                      <div
                        class="rounded-xl border px-3 py-2"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedThinkIds((m) => ({ ...m, [activeVer.id]: !m[activeVer.id] }))
                          }
                          class="flex w-full items-center justify-between font-medium"
                          style={{ color: 'var(--nb-hard-fg)' }}
                        >
                          <span class="flex items-center gap-1.5">
                            <Brain size={12} />
                            <span>&lt;think&gt; 思维链 ({thinkSeg.content.length}字)</span>
                          </span>
                          {expandedThinkIds[activeVer.id] ? (
                            <ChevronUp size={13} />
                          ) : (
                            <ChevronDown size={13} />
                          )}
                        </button>
                        {expandedThinkIds[activeVer.id] && (
                          <p
                            class="mt-1.5 leading-relaxed whitespace-pre-wrap"
                            style={{ color: 'var(--nb-text-muted)' }}
                          >
                            {thinkSeg.content}
                          </p>
                        )}
                      </div>
                    )}

                    {beatSeg && (
                      <div
                        class="rounded-xl border px-3 py-2"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBeatIds((m) => ({ ...m, [activeVer.id]: !m[activeVer.id] }))
                          }
                          class="flex w-full items-center justify-between font-medium"
                          style={{ color: 'var(--nb-soft-fg)' }}
                        >
                          <span class="flex items-center gap-1.5">
                            <Sparkles size={12} />
                            <span>&lt;beat_plan&gt; 节拍配额拆解</span>
                          </span>
                          {expandedBeatIds[activeVer.id] ? (
                            <ChevronUp size={13} />
                          ) : (
                            <ChevronDown size={13} />
                          )}
                        </button>
                        {expandedBeatIds[activeVer.id] && (
                          <pre
                            class="mt-1.5 leading-relaxed whitespace-pre-wrap font-sans"
                            style={{ color: 'var(--nb-text-muted)' }}
                          >
                            {beatSeg.content}
                          </pre>
                        )}
                      </div>
                    )}

                    {activeVer.tokenUsage && (
                      <div
                        class="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[10.5px]"
                        style={{ color: 'var(--nb-text-faint)' }}
                      >
                        <span>模型: {activeVer.actualModelId}</span>
                        <span>输入: {activeVer.tokenUsage.promptTokens}t</span>
                        <span>输出: {activeVer.tokenUsage.completionTokens}t</span>
                        {cacheRatio !== null && (
                          <span style={{ color: 'var(--nb-success)' }}>
                            KV Cache 命中: {cacheRatio}%
                          </span>
                        )}
                        <span>估算: ${activeVer.tokenUsage.estimatedCostUsd.toFixed(4)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Paragraph Picker for Mobile Surgical Micro-Rewrite */}
                {pickerSceneId === scene.id && !isRewritingThis && (
                  <div
                    class="mb-2.5 rounded-2xl border p-3 nb-anim-fade"
                    style={{
                      backgroundColor: 'var(--nb-surface)',
                      borderColor: 'var(--nb-accent)',
                    }}
                  >
                    <div class="mb-2 flex items-center justify-between text-[12px] font-bold">
                      <span style={{ color: 'var(--nb-accent)' }}>点击任一段落进行局部红绿 Diff 微调</span>
                      <button type="button" onClick={() => setPickerSceneId(null)}>
                        <X size={14} />
                      </button>
                    </div>
                    <div class="space-y-1.5">
                      {paragraphs.map((p, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            const start = activeVer.finalProse.indexOf(p);
                            openInlineRewrite(
                              scene.id,
                              activeVer.id,
                              Math.max(0, start),
                              Math.max(0, start) + p.length,
                              p,
                            );
                            setPickerSceneId(null);
                            setCustomRewritePrompt('');
                          }}
                          class="block w-full truncate rounded-xl border px-3 py-2 text-left text-[12.5px] transition-colors"
                          style={{
                            backgroundColor: 'var(--nb-bg)',
                            borderColor: 'var(--nb-border)',
                            color: 'var(--nb-text)',
                          }}
                        >
                          <span class="mr-1.5 font-bold" style={{ color: 'var(--nb-accent)' }}>
                            P{idx + 1}
                          </span>
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inline Surgical Diff Rewrite Card */}
                {isRewritingThis && rewrite && (
                  <div
                    class="mb-3 rounded-2xl border p-3.5 nb-anim-sheet"
                    style={{
                      backgroundColor: 'var(--nb-surface)',
                      borderColor: 'var(--nb-accent)',
                      boxShadow: 'var(--nb-shadow)',
                    }}
                  >
                    <div class="flex items-center justify-between">
                      <span class="flex items-center gap-1.5 text-[12.5px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                        <Wand2 size={14} />
                        <span>局部手术刀精修 · Diff 审校</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => closeInlineRewrite()}
                        style={{ color: 'var(--nb-text-muted)' }}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    {/* Selected Slice Preview */}
                    <div
                      class="mt-2 rounded-xl px-2.5 py-2 text-[12px] leading-relaxed"
                      style={{ backgroundColor: 'var(--nb-bg)', color: 'var(--nb-text-muted)' }}
                    >
                      <span class="font-semibold">原片段：</span>
                      {rewrite.originalSelection.slice(0, 120)}
                      {rewrite.originalSelection.length > 120 ? '…' : ''}
                    </div>

                    {/* Quick Instruction Chips */}
                    <div class="mt-2.5 flex flex-wrap gap-1.5">
                      {[
                        { label: '改写润色', cmd: '重新润色此片段，增强画面层次与文采' },
                        { label: '扩写感官', cmd: '扩写此片段的环境感官、动作细节与氛围' },
                        { label: '精炼凝练', cmd: '精炼压缩冗余词句，保留核心张力' },
                        { label: '去AI味', cmd: '彻底去除AI套话与模板化描写，改写为克制自然文学笔触' },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          disabled={rewrite.loading}
                          onClick={() =>
                            void runInlineRewrite(
                              rewrite.sceneNodeId,
                              rewrite.originalSelection,
                              opt.cmd,
                              { start: rewrite.selectionStart, end: rewrite.selectionEnd },
                            )
                          }
                          class="rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-transform active:scale-95 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--nb-accent-soft)',
                            color: 'var(--nb-accent)',
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* Custom 【】 Rewrite Instruction Input */}
                    <div class="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        value={customRewritePrompt}
                        onInput={(e) => setCustomRewritePrompt((e.target as HTMLInputElement).value)}
                        placeholder="输入自定义微调要求，例如：语气再冷三分…"
                        class="flex-1 rounded-xl border px-3 py-1.5 text-[12.5px] outline-none"
                        style={{
                          backgroundColor: 'var(--nb-bg)',
                          borderColor: 'var(--nb-border-strong)',
                          color: 'var(--nb-text)',
                        }}
                      />
                      <button
                        type="button"
                        disabled={rewrite.loading || !customRewritePrompt.trim()}
                        onClick={() =>
                          void runInlineRewrite(
                            rewrite.sceneNodeId,
                            rewrite.originalSelection,
                            customRewritePrompt.trim(),
                            { start: rewrite.selectionStart, end: rewrite.selectionEnd },
                          )
                        }
                        class="rounded-xl px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40"
                        style={{
                          backgroundColor: 'var(--nb-accent)',
                          color: 'var(--nb-accent-fg)',
                        }}
                      >
                        改写
                      </button>
                    </div>

                    {/* Diff Result Area */}
                    {rewrite.loading && (
                      <div class="mt-3 text-[12px]" style={{ color: 'var(--nb-accent)' }}>
                        正在生成局部精修对比…
                      </div>
                    )}

                    {!rewrite.loading && rewrite.rewrittenSelection && (
                      <div class="mt-3">
                        <div
                          class="rounded-xl border p-3"
                          style={{
                            backgroundColor: 'var(--nb-bg)',
                            borderColor: 'var(--nb-border)',
                          }}
                        >
                          <InlineCharDiff
                            before={rewrite.originalSelection}
                            after={rewrite.rewrittenSelection}
                          />
                        </div>
                        <div class="mt-2.5 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => closeInlineRewrite()}
                            class="rounded-xl px-3 py-1.5 text-[12px] font-medium"
                            style={{
                              backgroundColor: 'var(--nb-surface-2)',
                              color: 'var(--nb-text-muted)',
                            }}
                          >
                            放弃
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void runInlineRewrite(
                                rewrite.sceneNodeId,
                                rewrite.originalSelection,
                                rewrite.instruction || '重新换一种更有质感的文学表达',
                                { start: rewrite.selectionStart, end: rewrite.selectionEnd },
                              )
                            }
                            class="rounded-xl px-3 py-1.5 text-[12px] font-medium"
                            style={{
                              backgroundColor: 'var(--nb-warn-bg)',
                              color: 'var(--nb-warn)',
                            }}
                          >
                            重试
                          </button>
                          <button
                            type="button"
                            onClick={() => acceptInlineRewrite()}
                            class="flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold"
                            style={{
                              backgroundColor: 'var(--nb-success)',
                              color: '#FFFFFF',
                            }}
                          >
                            <Check size={13} />
                            <span>采纳替换</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Zero-Bubble Book Prose Body OR Native Auto-Grow Textarea */}
                {isEditing ? (
                  <div class="space-y-2">
                    <AutoGrowTextarea
                      value={activeVer.finalProse}
                      autoFocus
                      placeholder="在这里直接撰写或精修正文，自动保存至加密书库…"
                      onInput={(val) => updateSceneProse(scene.id, activeVer.id, val)}
                    />
                    <div class="flex items-center justify-between text-[11.5px]">
                      <span style={{ color: 'var(--nb-text-faint)' }}>
                        已实时保存 · {activeVer.charCount} 字
                      </span>
                      <div class="flex items-center gap-2">
                        {activeVer.isHumanEdited && scene.nodeKind !== 'author_manual' && (
                          <button
                            type="button"
                            onClick={() => restoreOriginalAiProse(scene.id, activeVer.id)}
                            class="flex items-center gap-1 rounded-lg px-2 py-1"
                            style={{
                              backgroundColor: 'var(--nb-surface-2)',
                              color: 'var(--nb-text-muted)',
                            }}
                          >
                            <RotateCcw size={11} />
                            <span>还原原稿</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingSceneId(null)}
                          class="flex items-center gap-1 rounded-lg px-3 py-1 font-semibold"
                          style={{
                            backgroundColor: 'var(--nb-accent)',
                            color: 'var(--nb-accent-fg)',
                          }}
                        >
                          <Check size={12} />
                          <span>完成精修</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    data-scene-id={scene.id}
                    data-version-id={activeVer.id}
                    class={`nb-manuscript-prose select-text ${cfg.paragraphIndent ? 'nb-prose-indent' : ''}`}
                    onDblClick={() => {
                      if (!isZen) setEditingSceneId(scene.id);
                    }}
                  >
                    {paragraphs.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => setEditingSceneId(scene.id)}
                        class="text-[14px] italic"
                        style={{ color: 'var(--nb-text-faint)' }}
                      >
                        （空段落，点击开始写作…）
                      </button>
                    ) : (
                      paragraphs.map((para, idx) => (
                        <p key={idx} class="nb-prose-p">
                          {renderParagraphWithDialogue(para, cfg.highlightDialogue)}
                        </p>
                      ))
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {/* Live Streaming Canvas Stage */}
          {stream.active && (
            <section class="pt-2 nb-anim-fade">
              <div
                class="mb-2.5 flex items-center justify-between rounded-xl px-3 py-2 text-[11.5px]"
                style={{
                  backgroundColor: 'var(--nb-accent-soft)',
                  color: 'var(--nb-accent)',
                }}
              >
                <span class="flex items-center gap-1.5 font-semibold">
                  <Sparkles size={13} />
                  <span>{stream.modelLabel}</span>
                  {stream.round > 0 && (
                    <span class="rounded px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--nb-surface)' }}>
                      自动续写 R{stream.round + 1}
                    </span>
                  )}
                </span>
                <span class="tabular-nums font-semibold">
                  {stream.currentWords} / {stream.targetWords} 字
                </span>
              </div>

              {/* Word-Count Progress Hairline */}
              <div
                class="mb-3 h-1 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--nb-surface-2)' }}
              >
                <div
                  class="h-full rounded-full transition-all duration-300"
                  style={{
                    backgroundColor: 'var(--nb-accent)',
                    width: `${Math.min(100, Math.round((stream.currentWords / Math.max(1, stream.targetWords)) * 100))}%`,
                  }}
                />
              </div>

              {/* Live Collapsible <think> Preview */}
              {stream.thinkingText && (
                <div
                  class="mb-3 rounded-xl border px-3 py-2 text-[12px]"
                  style={{
                    backgroundColor: 'var(--nb-surface)',
                    borderColor: 'var(--nb-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setLiveThinkExpanded((v) => !v)}
                    class="flex w-full items-center justify-between font-medium"
                    style={{ color: 'var(--nb-hard-fg)' }}
                  >
                    <span class="flex items-center gap-1.5">
                      <Brain size={12} />
                      <span>正在推演剧情锚点与潜台词…</span>
                    </span>
                    {liveThinkExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {liveThinkExpanded && (
                    <p
                      class="mt-1.5 leading-relaxed whitespace-pre-wrap"
                      style={{ color: 'var(--nb-text-muted)' }}
                    >
                      {stream.thinkingText}
                    </p>
                  )}
                </div>
              )}

              {stream.preambleStripped && (
                <div
                  class="mb-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px]"
                  style={{ backgroundColor: 'var(--nb-success-bg)', color: 'var(--nb-success)' }}
                >
                  <ShieldCheck size={11} />
                  <span>StreamGuard 已自动剥离寒暄开场白</span>
                </div>
              )}

              {/* Live Prose Stream */}
              <div class={`nb-manuscript-prose ${cfg.paragraphIndent ? 'nb-prose-indent' : ''}`}>
                {stream.proseText ? (
                  stream.proseText
                    .split(/\n+/)
                    .filter((p) => p.trim().length > 0)
                    .map((p, idx, arr) => (
                      <p key={idx} class="nb-prose-p">
                        {renderParagraphWithDialogue(p, cfg.highlightDialogue)}
                        {idx === arr.length - 1 && <span class="nb-ink-cursor" />}
                      </p>
                    ))
                ) : (
                  <p class="nb-prose-p" style={{ color: 'var(--nb-text-faint)' }}>
                    正在落笔第一句…
                    <span class="nb-ink-cursor" />
                  </p>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Floating Selection Action Pill (When User Highlights Text Natively) */}
        {nativeSelection && !rewrite && !isZen && (
          <div class="fixed bottom-40 left-1/2 z-40 -translate-x-1/2 nb-anim-sheet">
            <button
              type="button"
              onClick={() => {
                const sc = chapter.scenes.find((s) => s.id === nativeSelection.sceneId);
                const ver = sc?.generations.find((g) => g.id === nativeSelection.versionId);
                if (!sc || !ver) return;
                const start = Math.max(0, ver.finalProse.indexOf(nativeSelection.text));
                openInlineRewrite(
                  sc.id,
                  ver.id,
                  start,
                  start + nativeSelection.text.length,
                  nativeSelection.text,
                );
                window.getSelection()?.removeAllRanges();
                setNativeSelection(null);
              }}
              class="flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-semibold shadow-lg"
              style={{
                backgroundColor: 'var(--nb-accent)',
                color: 'var(--nb-accent-fg)',
                boxShadow: 'var(--nb-shadow)',
              }}
            >
              <Wand2 size={14} />
              <span>局部 Diff 改写所选（{nativeSelection.text.length}字）</span>
            </button>
          </div>
        )}

        {/* Bottom Quick Author Actions */}
        {!isZen && !stream.active && (
          <div class="mt-10 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={handleStartManualParagraph}
              class="flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-medium transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--nb-surface)',
                borderColor: 'var(--nb-border-strong)',
                color: 'var(--nb-text-muted)',
              }}
            >
              <PenLine size={13} />
              <span>手写一段</span>
            </button>
            <button
              type="button"
              onClick={() => addMetaNote()}
              class="flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-medium transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--nb-surface)',
                borderColor: 'var(--nb-border-strong)',
                color: 'var(--nb-text-muted)',
              }}
            >
              <MessageSquare size={13} />
              <span>剧情便签（不入导出）</span>
            </button>
          </div>
        )}

        {/* Zen Mode Floating Exit Pill */}
        {isZen && (
          <button
            type="button"
            onClick={() => updateSettings({ zenReadMode: false })}
            class="fixed right-4 bottom-6 z-40 flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold backdrop-blur-md"
            style={{
              backgroundColor: 'var(--nb-bar)',
              borderColor: 'var(--nb-border-strong)',
              color: 'var(--nb-text)',
              boxShadow: 'var(--nb-shadow)',
            }}
          >
            <Eye size={13} />
            <span>退出纯读</span>
          </button>
        )}

        <div ref={bottomSentinelRef} class="h-4" />
      </div>
    </main>
  );
}
