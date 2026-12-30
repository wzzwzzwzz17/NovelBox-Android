// ============================================================================
// NovelBox DirectorComposer — CodeMirror 6 Minimal Inline 【】 Directive Editor
// Real-time Hard/Soft/Escape/Error Decorations + 2-Tier Autocompletion
// + Quick-Insert Capsule Bar + Live AST Pre-Flight Bar + Dynamic Action CTA
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EditorState, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import {
  AlertTriangle,
  CornerDownLeft,
  PauseCircle,
  Send,
  Sparkles,
  Square,
  SlidersHorizontal,
  Users,
  Wand2,
  X,
} from 'lucide-preact';
import type { ExecutionIntent } from '../core/schema';
import { extractDirectiveOverrides, parseDirectiveInput } from '../core/directiveLexer';
import { resolveActiveCastAndLore } from '../core/activeCast';
import {
  activeBook,
  activeChapter,
  activeTtlByBook,
  composerInsertRequest,
  composerText,
  pendingAmbiguousAst,
  settings,
  stopGeneration,
  streamingState,
  submitDirectorInput,
} from '../store/appStore';

const hardDeco = Decoration.mark({ class: 'nb-pill-hard' });
const softDeco = Decoration.mark({ class: 'nb-pill-soft' });
const escapeDeco = Decoration.mark({ class: 'nb-pill-escape' });
const errorDeco = Decoration.mark({ class: 'nb-pill-error' });

interface SpanMark {
  from: number;
  to: number;
  deco: Decoration;
}

function buildDirectiveDecorations(
  docText: string,
  openDelim: string,
  closeDelim: string,
): DecorationSet {
  const len = docText.length;
  if (len === 0) return Decoration.none;

  const ast = parseDirectiveInput(docText, openDelim, closeDelim);
  const marks: SpanMark[] = [];

  for (const h of ast.hardDirectives) {
    if (h.span.start >= 0 && h.span.end > h.span.start && h.span.end <= len) {
      marks.push({ from: h.span.start, to: h.span.end, deco: hardDeco });
    }
  }

  for (const s of ast.softDirectives) {
    if (s.span.start >= 0 && s.span.end > s.span.start && s.span.end <= len) {
      marks.push({ from: s.span.start, to: s.span.end, deco: softDeco });
    }
  }

  for (const d of ast.diagnostics) {
    if (
      d.severity === 'error' &&
      d.span.start >= 0 &&
      d.span.end > d.span.start &&
      d.span.end <= len
    ) {
      marks.push({ from: d.span.start, to: d.span.end, deco: errorDeco });
    }
  }

  // Highlight escaped delimiters like \【 or \】
  const openEsc = `\\${openDelim}`;
  const closeEsc = `\\${closeDelim}`;
  let idx = 0;
  while (idx < len) {
    if (docText.startsWith(openEsc, idx)) {
      marks.push({ from: idx, to: idx + openEsc.length, deco: escapeDeco });
      idx += openEsc.length;
    } else if (docText.startsWith(closeEsc, idx)) {
      marks.push({ from: idx, to: idx + closeEsc.length, deco: escapeDeco });
      idx += closeEsc.length;
    } else {
      idx += 1;
    }
  }

  marks.sort((a, b) => (a.from !== b.from ? a.from - b.from : a.to - b.to));

  const builder = new RangeSetBuilder<Decoration>();
  let lastEnd = -1;
  for (const m of marks) {
    if (m.from < lastEnd) continue;
    builder.add(m.from, m.to, m.deco);
    lastEnd = m.to;
  }
  return builder.finish();
}

const INTENT_META: Record<
  ExecutionIntent,
  { label: string; cta: string; bgVar: string; fgVar: string }
> = {
  ADVANCE_PLOT: {
    label: '推进剧情',
    cta: '推进',
    bgVar: 'var(--nb-accent)',
    fgVar: 'var(--nb-accent-fg)',
  },
  REWRITE_LAST_TURN: {
    label: '重写上段',
    cta: '重写',
    bgVar: 'var(--nb-warn)',
    fgVar: '#FFFFFF',
  },
  CONTINUE_PROSE: {
    label: '无缝续写',
    cta: '续写',
    bgVar: 'var(--nb-success)',
    fgVar: '#FFFFFF',
  },
  EXPAND_LAST_TURN: {
    label: '扩写精修',
    cta: '扩写',
    bgVar: 'var(--nb-warn)',
    fgVar: '#FFFFFF',
  },
  CONDENSE_LAST_TURN: {
    label: '精简凝练',
    cta: '精简',
    bgVar: 'var(--nb-warn)',
    fgVar: '#FFFFFF',
  },
  CONFIG_ONLY: {
    label: '仅改配置',
    cta: '应用',
    bgVar: 'var(--nb-hard-fg)',
    fgVar: '#FFFFFF',
  },
  AMBIGUOUS_PURE_DIRECTIVE: {
    label: '纯导演指令',
    cta: '执行',
    bgVar: 'var(--nb-soft-fg)',
    fgVar: '#FFFFFF',
  },
};

export function DirectorComposer() {
  const book = activeBook.value;
  const chapter = activeChapter.value;
  const stream = streamingState.value;
  const cfg = settings.value;
  const text = composerText.value;
  const ambiguous = pendingAmbiguousAst.value;
  const insertReq = composerInsertRequest.value;

  const openDelim = book?.directiveOpenDelim || '【';
  const closeDelim = book?.directiveCloseDelim || '】';

  const [quickBarExpanded, setQuickBarExpanded] = useState(true);

  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const internalUpdateRef = useRef(false);

  // Keep latest book/provider metadata in ref for CM6 ViewPlugin & Autocomplete
  const dynamicMetaRef = useRef({
    openDelim,
    closeDelim,
    characters: book?.characters ?? [],
    providers: cfg.providers,
  });
  dynamicMetaRef.current = {
    openDelim,
    closeDelim,
    characters: book?.characters ?? [],
    providers: cfg.providers,
  };

  // Mount CodeMirror 6 Minimal once (recreate only if project custom delimiters change)
  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;

    const directivePlugin = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          const { openDelim: od, closeDelim: cd } = dynamicMetaRef.current;
          this.decorations = buildDirectiveDecorations(view.state.doc.toString(), od, cd);
        }
        update(update: ViewUpdate) {
          if (update.docChanged) {
            const { openDelim: od, closeDelim: cd } = dynamicMetaRef.current;
            this.decorations = buildDirectiveDecorations(update.state.doc.toString(), od, cd);
          }
        }
      },
      { decorations: (v) => v.decorations },
    );

    const completionSource = (context: CompletionContext): CompletionResult | null => {
      const { openDelim: od, closeDelim: cd, characters, providers } = dynamicMetaRef.current;
      const lineBefore = context.state.sliceDoc(
        Math.max(0, context.pos - 48),
        context.pos,
      );

      // Trigger 1: Inside open delimiter e.g. `【...`
      const lastOpen = lineBefore.lastIndexOf(od);
      const lastClose = lineBefore.lastIndexOf(cd);
      if (lastOpen >= 0 && lastOpen > lastClose) {
        const innerQuery = lineBefore.slice(lastOpen + od.length);
        const from = context.pos - innerQuery.length;

        const options: Completion[] = [
          { label: `字数:1500${cd}`, displayLabel: '字数:1500', detail: '硬指令 · 目标字数', type: 'keyword', boost: 99 },
          { label: `字数:3000${cd}`, displayLabel: '字数:3000', detail: '硬指令 · 自动续写', type: 'keyword', boost: 95 },
          { label: `续写${cd}`, displayLabel: '续写', detail: '动作 · 无缝续写', type: 'function', boost: 92 },
          { label: `重写上段${cd}`, displayLabel: '重写上段', detail: '动作 · 生成平行版', type: 'function', boost: 90 },
          { label: `扩写${cd}`, displayLabel: '扩写', detail: '动作 · 补足细节', type: 'function', boost: 86 },
          { label: `精简${cd}`, displayLabel: '精简', detail: '动作 · 提炼节奏', type: 'function', boost: 84 },
          { label: `禁词:嘴角勾起,眼底闪过${cd}`, displayLabel: '禁词:...', detail: '硬指令 · 黑名单', type: 'keyword', boost: 80 },
          { label: `温度:1.1${cd}`, displayLabel: '温度:1.1', detail: '硬指令 · 采样温度', type: 'keyword', boost: 72 },
          // Dynamic characters
          ...characters.flatMap((c) => [
            {
              label: `出场:${c.name}${cd}`,
              displayLabel: `出场:${c.name}`,
              detail: '硬指令 · 强制挂载',
              type: 'variable',
              boost: 89,
            },
            {
              label: `视角:${c.name}${cd}`,
              displayLabel: `视角:${c.name}`,
              detail: '硬指令 · 限知视角',
              type: 'variable',
              boost: 87,
            },
            {
              label: `!视角:${c.name}${cd}`,
              displayLabel: `!视角:${c.name}`,
              detail: '场景级 · 持久锁视角',
              type: 'variable',
              boost: 75,
            },
            {
              label: `退场:${c.name}${cd}`,
              displayLabel: `退场:${c.name}`,
              detail: '硬指令 · 禁言离场',
              type: 'variable',
              boost: 70,
            },
          ]),
          // Dynamic models
          ...providers.map((p) => ({
            label: `模型:${p.name}${cd}`,
            displayLabel: `模型:${p.name}`,
            detail: p.model,
            type: 'class',
            boost: 68,
          })),
          // Literary soft directives
          { label: `慢镜头，放大环境感官与呼吸停顿${cd}`, displayLabel: '慢镜头 · 感官', detail: '软指令 · 节奏', type: 'text', boost: 65 },
          { label: `克制拉扯，留白潜台词，忌直白表白${cd}`, displayLabel: '克制拉扯', detail: '软指令 · 氛围', type: 'text', boost: 64 },
          { label: `快节奏短句动作交锋${cd}`, displayLabel: '快节奏交锋', detail: '软指令 · 动作', type: 'text', boost: 60 },
        ];

        return {
          from,
          options,
          validFor: /^[^\s】}]*$/,
        };
      }

      // Trigger 2: `@` character quick mention
      const atMatch = context.matchBefore(/@[\u4e00-\u9fa5A-Za-z0-9_]*/);
      if (atMatch) {
        return {
          from: atMatch.from,
          options: characters.map((c) => ({
            label: `${od}出场:${c.name}${cd}`,
            displayLabel: `@${c.name}`,
            detail: `${c.roleTier === 'protagonist' ? '主角' : '角色'} · 锁定出场`,
            type: 'variable',
          })),
        };
      }

      return null;
    };

    const submitShortcut = keymap.of([
      {
        key: 'Mod-Enter',
        run: (view) => {
          const val = view.state.doc.toString();
          if (val.trim()) {
            void submitDirectorInput(val);
          }
          return true;
        },
      },
    ]);

    const state = EditorState.create({
      doc: composerText.value,
      extensions: [
        history(),
        submitShortcut,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        cmPlaceholder(
          `输入下一幕剧情，或键入 ${openDelim}字数:2000${closeDelim} ${openDelim}慢镜头${closeDelim} 导演指令…`,
        ),
        directivePlugin,
        autocompletion({
          override: [completionSource],
          activateOnTyping: true,
          icons: false,
          maxRenderedOptions: 10,
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            internalUpdateRef.current = true;
            composerText.value = update.state.doc.toString();
            internalUpdateRef.current = false;
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [openDelim, closeDelim]);

  // Sync external clears (e.g., after submission)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || internalUpdateRef.current) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== text) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: text },
      });
    }
  }, [text]);

  // Sync quick-insert requests at cursor
  useEffect(() => {
    if (!insertReq || !viewRef.current) return;
    const view = viewRef.current;
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: insertReq.text },
      selection: { anchor: sel.from + insertReq.text.length },
    });
    view.focus();
  }, [insertReq?.nonce]);

  // Real-time AST & Active Cast Pre-Flight Analysis
  const preflight = useMemo(() => {
    const ast = parseDirectiveInput(text, openDelim, closeDelim);
    const overrides = extractDirectiveOverrides(ast, book?.sceneScopedDirectives ?? []);
    const recentProse = (chapter?.scenes ?? [])
      .filter((s) => s.nodeKind !== 'meta_chat' && s.includeInManuscript)
      .slice(-2)
      .map((s) => s.generations.find((g) => g.id === s.activeVersionId)?.finalProse ?? '')
      .filter(Boolean);

    const recall = book
      ? resolveActiveCastAndLore({
          characters: book.characters,
          lorebook: book.lorebook,
          plotGuidance: ast.plotGuidance,
          recentProseTurns: recentProse,
          pinnedCastNames: overrides.pinnedCastNames,
          unpinnedCastNames: overrides.unpinnedCastNames,
          povLock: overrides.povLock,
          previousActiveTtl: activeTtlByBook.value[book.id] ?? {},
        })
      : null;

    const layer1Leads = (book?.characters ?? []).filter((c) => c.pinInLayer1);
    const mergedCastNames = Array.from(
      new Set([
        ...layer1Leads.map((c) => c.name),
        ...(recall?.activeCast.map((m) => m.character.name) ?? []),
      ]),
    ).filter((name) => !overrides.unpinnedCastNames.includes(name));

    const targetWords =
      overrides.targetWords ?? chapter?.targetWordCount ?? book?.defaultTargetWords ?? 1500;
    const firstError = ast.diagnostics.find((d) => d.severity === 'error');
    const firstWarn = ast.diagnostics.find((d) => d.severity === 'warning');

    return {
      ast,
      overrides,
      mergedCastNames,
      activeLoreCount: recall?.activeLore.length ?? 0,
      targetWords,
      firstError,
      firstWarn,
    };
  }, [text, openDelim, closeDelim, book, chapter]);

  const intentMeta = INTENT_META[preflight.ast.intent];
  const hasInput = text.trim().length > 0;
  const canSend = hasInput && !preflight.firstError && !stream.active;

  const insertSnippet = (snippet: string) => {
    const view = viewRef.current;
    if (!view) {
      composerText.value = composerText.value + snippet;
      return;
    }
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: snippet },
      selection: { anchor: sel.from + snippet.length },
    });
    view.focus();
  };

  const quickChips: Array<{ label: string; snippet: string; tier: 'hard' | 'soft' | 'char' }> = [
    { label: `${openDelim}字数:1500${closeDelim}`, snippet: `${openDelim}字数:1500${closeDelim}`, tier: 'hard' },
    { label: `${openDelim}字数:3000${closeDelim}`, snippet: `${openDelim}字数:3000${closeDelim}`, tier: 'hard' },
    { label: `${openDelim}慢镜头${closeDelim}`, snippet: `${openDelim}慢镜头，放大环境感官与呼吸停顿${closeDelim}`, tier: 'soft' },
    { label: `${openDelim}克制拉扯${closeDelim}`, snippet: `${openDelim}克制拉扯，留白潜台词${closeDelim}`, tier: 'soft' },
    { label: `${openDelim}续写${closeDelim}`, snippet: `${openDelim}续写${closeDelim}`, tier: 'hard' },
    { label: `${openDelim}重写上段${closeDelim}`, snippet: `${openDelim}重写上段${closeDelim}`, tier: 'hard' },
    ...(book?.characters.slice(0, 3).map((c) => ({
      label: `@${c.name}`,
      snippet: `${openDelim}出场:${c.name}${closeDelim}`,
      tier: 'char' as const,
    })) ?? []),
  ];

  return (
    <>
      <div
        class="relative z-30 border-t safe-bottom backdrop-blur-md"
        style={{
          backgroundColor: 'var(--nb-bar)',
          borderColor: 'var(--nb-border)',
        }}
      >
        {/* Top Horizontal Quick-Insert Capsule Bar */}
        {quickBarExpanded && !stream.active && (
          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 pt-2 pb-1">
            {quickChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => insertSnippet(chip.snippet)}
                class="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-transform active:scale-95"
                style={{
                  backgroundColor:
                    chip.tier === 'hard'
                      ? 'var(--nb-hard-bg)'
                      : chip.tier === 'soft'
                        ? 'var(--nb-soft-bg)'
                        : 'var(--nb-accent-soft)',
                  color:
                    chip.tier === 'hard'
                      ? 'var(--nb-hard-fg)'
                      : chip.tier === 'soft'
                        ? 'var(--nb-soft-fg)'
                        : 'var(--nb-accent)',
                  border: `1px solid ${
                    chip.tier === 'hard'
                      ? 'var(--nb-hard-border)'
                      : chip.tier === 'soft'
                        ? 'var(--nb-soft-border)'
                        : 'transparent'
                  }`,
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* CodeMirror 6 Editor Card */}
        <div class="px-3 pt-1.5 pb-2">
          <div
            class="rounded-2xl border px-3 py-1.5 transition-colors"
            style={{
              backgroundColor: 'var(--nb-surface)',
              borderColor: preflight.firstError
                ? 'var(--nb-danger)'
                : 'var(--nb-border-strong)',
              boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
            }}
          >
            <div ref={editorHostRef} class="nb-cm-host w-full" />

            {/* Live AST Pre-Flight Status & Submit Controls */}
            <div
              class="mt-1 flex items-center justify-between gap-2 border-t pt-1.5"
              style={{ borderColor: 'var(--nb-border)' }}
            >
              <div class="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setQuickBarExpanded((v) => !v)}
                  title="切换快捷指令胶囊栏"
                  class="shrink-0 rounded-lg p-1 text-xs"
                  style={{
                    color: quickBarExpanded ? 'var(--nb-accent)' : 'var(--nb-text-faint)',
                    backgroundColor: quickBarExpanded ? 'var(--nb-accent-soft)' : 'transparent',
                  }}
                >
                  <SlidersHorizontal size={13} />
                </button>

                {stream.active ? (
                  <span
                    class="truncate text-[11.5px] font-medium"
                    style={{ color: 'var(--nb-accent)' }}
                  >
                    {stream.statusNote} ({stream.currentWords}/{stream.targetWords}字)
                  </span>
                ) : preflight.firstError ? (
                  <span
                    class="flex items-center gap-1 truncate text-[11.5px] font-medium"
                    style={{ color: 'var(--nb-danger)' }}
                  >
                    <AlertTriangle size={12} class="shrink-0" />
                    <span class="truncate">{preflight.firstError.message}</span>
                  </span>
                ) : (
                  <>
                    <span
                      class="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={{
                        backgroundColor: 'var(--nb-surface-2)',
                        color: hasInput ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                      }}
                    >
                      {hasInput ? intentMeta.label : '导演就绪'}
                    </span>

                    <span
                      class="flex shrink-0 items-center gap-0.5 text-[11px]"
                      style={{ color: 'var(--nb-text-muted)' }}
                    >
                      <Users size={11} />
                      <span>{preflight.mergedCastNames.slice(0, 2).join('·') || '自动'}</span>
                      {preflight.mergedCastNames.length > 2 && (
                        <span>+{preflight.mergedCastNames.length - 2}</span>
                      )}
                    </span>

                    <span
                      class="shrink-0 text-[11px]"
                      style={{ color: 'var(--nb-text-faint)' }}
                    >
                      约{preflight.targetWords}字
                    </span>

                    {preflight.overrides.povLock && (
                      <span
                        class="shrink-0 rounded px-1 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--nb-hard-bg)',
                          color: 'var(--nb-hard-fg)',
                        }}
                      >
                        视角:{preflight.overrides.povLock}
                      </span>
                    )}

                    {preflight.firstWarn && (
                      <span
                        class="truncate text-[10.5px]"
                        style={{ color: 'var(--nb-warn)' }}
                      >
                        {preflight.firstWarn.message}
                      </span>
                    )}
                  </>
                )}
              </div>

              {/* Action Buttons */}
              <div class="flex shrink-0 items-center gap-1.5">
                {stream.active ? (
                  <>
                    <button
                      type="button"
                      disabled={stream.gracefulStopRequested}
                      onClick={() => stopGeneration(true)}
                      class="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[12px] font-semibold transition-opacity disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--nb-warn-bg)',
                        color: 'var(--nb-warn)',
                      }}
                    >
                      <PauseCircle size={13} />
                      <span>停在句尾</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stopGeneration(false)}
                      class="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--nb-danger)',
                        color: '#FFFFFF',
                      }}
                    >
                      <Square size={11} fill="currentColor" />
                      <span>急停</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!canSend}
                    onClick={() => void submitDirectorInput(text)}
                    class="flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold transition-all active:scale-95 disabled:opacity-40"
                    style={{
                      backgroundColor: hasInput ? intentMeta.bgVar : 'var(--nb-accent)',
                      color: hasInput ? intentMeta.fgVar : 'var(--nb-accent-fg)',
                    }}
                  >
                    {preflight.ast.intent === 'REWRITE_LAST_TURN' ||
                    preflight.ast.intent === 'EXPAND_LAST_TURN' ||
                    preflight.ast.intent === 'CONDENSE_LAST_TURN' ? (
                      <Wand2 size={13} />
                    ) : preflight.ast.intent === 'AMBIGUOUS_PURE_DIRECTIVE' ? (
                      <Sparkles size={13} />
                    ) : (
                      <Send size={13} />
                    )}
                    <span>{hasInput ? intentMeta.cta : '执笔'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* AMBIGUOUS_PURE_DIRECTIVE Light Disambiguation Modal */}
      {ambiguous && (
        <div
          class="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center nb-anim-fade"
          onClick={() => {
            pendingAmbiguousAst.value = null;
          }}
        >
          <div
            class="w-full max-w-md rounded-2xl border p-4 nb-anim-sheet"
            style={{
              backgroundColor: 'var(--nb-surface)',
              borderColor: 'var(--nb-border-strong)',
              boxShadow: 'var(--nb-shadow)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <Sparkles size={16} style={{ color: 'var(--nb-soft-fg)' }} />
                <h3 class="text-[15px] font-bold">检测到纯导演修饰指令</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  pendingAmbiguousAst.value = null;
                }}
                class="rounded-lg p-1"
                style={{ color: 'var(--nb-text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <p class="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
              你输入了未附带新剧情的软指令（如{' '}
              <span
                class="rounded px-1.5 py-0.5 text-[12px]"
                style={{ backgroundColor: 'var(--nb-soft-bg)', color: 'var(--nb-soft-fg)' }}
              >
                {ambiguous.softDirectives.map((s) => s.rawText).join(' ')}
              </span>
              ）。请问你希望系统如何执行？
            </p>

            <div class="mt-3.5 grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => void submitDirectorInput(ambiguous.rawInput, 'REWRITE_LAST_TURN')}
                class="flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: 'var(--nb-warn-bg)',
                  borderColor: 'var(--nb-soft-border)',
                }}
              >
                <div>
                  <div class="text-[13.5px] font-bold" style={{ color: 'var(--nb-warn)' }}>
                    按此要求重写上一段（新增平行版本）
                  </div>
                  <div class="mt-0.5 text-[11.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                    保留原稿不丢失，可通过版本步进器 ‹ 1/2 › 随时对比切换
                  </div>
                </div>
                <Wand2 size={16} style={{ color: 'var(--nb-warn)' }} />
              </button>

              <button
                type="button"
                onClick={() => void submitDirectorInput(ambiguous.rawInput, 'CONTINUE_PROSE')}
                class="flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: 'var(--nb-accent-soft)',
                  borderColor: 'var(--nb-border-strong)',
                }}
              >
                <div>
                  <div class="text-[13.5px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                    顺承上文继续往下写新段落
                  </div>
                  <div class="mt-0.5 text-[11.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                    保留上一段不动，将导演指令应用到接下来的新剧情推进
                  </div>
                </div>
                <CornerDownLeft size={16} style={{ color: 'var(--nb-accent)' }} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
