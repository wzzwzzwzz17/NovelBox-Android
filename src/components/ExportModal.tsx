// ============================================================================
// NovelBox ExportModal — One-Tap Pure Publishing Export Center
// TXT (UTF-8 / BOM / GB18030) / Markdown / EPUB 3.0 / .nbox Whole-Book Backup
// + Live Red/Green Diff Scrubbing Preview + Permanent Whitelist Exemption
// ============================================================================

import { useMemo, useState } from 'preact/hooks';
import {
  AlertTriangle,
  Archive,
  BookDown,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FileCode,
  FileText,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-preact';
import type { ChapterNumberStyle, ExportEncoding, ExportFormat, ExportPreset } from '../core/schema';
import { computeExportDiff, runExportPipeline } from '../core/exporter';
import {
  activeBook,
  executeNovelExport,
  exportModalOpen,
  exportNboxBackup,
  toggleExportWhitelist,
  updateBookExportConfig,
} from '../store/appStore';

export function ExportModal() {
  if (!exportModalOpen.value) return null;
  const book = activeBook.value;
  if (!book) return null;

  const preset = book.exportConfig;
  const [selectedTab, setSelectedTab] = useState<ExportFormat | 'nbox'>(preset.format);
  const [diffFilter, setDiffFilter] = useState<'review' | 'all' | 'whitelisted'>('review');
  const [showCleanPreview, setShowCleanPreview] = useState(false);
  const [exporting, setExporting] = useState(false);

  const pipelineResult = useMemo(
    () => runExportPipeline(book, preset),
    [book, preset],
  );

  const reviewableEvents = pipelineResult.scrubEvents.filter(
    (e) => e.severity !== 'auto_safe' || e.whitelisted,
  );
  const whitelistedEvents = pipelineResult.scrubEvents.filter((e) => e.whitelisted);

  const visibleEvents =
    diffFilter === 'review'
      ? reviewableEvents.length > 0
        ? reviewableEvents
        : pipelineResult.scrubEvents
      : diffFilter === 'whitelisted'
        ? whitelistedEvents
        : pipelineResult.scrubEvents;

  const handleSelectFormat = (fmt: ExportFormat | 'nbox') => {
    setSelectedTab(fmt);
    if (fmt !== 'nbox') {
      updateBookExportConfig({ format: fmt });
    }
  };

  const handleRunExport = async () => {
    setExporting(true);
    try {
      if (selectedTab === 'nbox') {
        await exportNboxBackup();
      } else {
        await executeNovelExport();
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 nb-anim-fade"
      onClick={() => {
        exportModalOpen.value = false;
      }}
    >
      <div
        class="flex max-h-[90vh] w-full max-w-xl flex-col rounded-t-3xl border sm:rounded-3xl safe-bottom nb-anim-sheet"
        style={{
          backgroundColor: 'var(--nb-surface)',
          borderColor: 'var(--nb-border-strong)',
          boxShadow: 'var(--nb-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          class="flex items-center justify-between border-b px-4 py-3.5"
          style={{ borderColor: 'var(--nb-border)' }}
        >
          <div class="flex items-center gap-2">
            <BookDown size={18} style={{ color: 'var(--nb-accent)' }} />
            <div>
              <h2 class="text-[15.5px] font-bold">一键纯净出版导出中心</h2>
              <div class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                自动隔离指令舱、剧情便签、思考链与未选用分支
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              exportModalOpen.value = false;
            }}
            class="rounded-lg p-1"
            style={{ color: 'var(--nb-text-muted)' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div class="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
          {/* Format Selector Cards */}
          <div class="grid grid-cols-4 gap-1.5">
            {(
              [
                { id: 'txt', label: 'TXT 纯文本', sub: '网文/阅读器', icon: FileText },
                { id: 'md', label: 'Markdown', sub: '排版通用', icon: FileCode },
                { id: 'epub', label: 'EPUB 3.0', sub: '标准电子书', icon: BookDown },
                { id: 'nbox', label: '.nbox 备份', sub: '全数据迁移', icon: Archive },
              ] as const
            ).map((f) => {
              const Icon = f.icon;
              const active = selectedTab === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => handleSelectFormat(f.id)}
                  class="flex flex-col items-center rounded-2xl border p-2.5 text-center transition-all"
                  style={{
                    backgroundColor: active ? 'var(--nb-accent-soft)' : 'var(--nb-bg)',
                    borderColor: active ? 'var(--nb-accent)' : 'var(--nb-border)',
                    color: active ? 'var(--nb-accent)' : 'var(--nb-text)',
                  }}
                >
                  <Icon size={16} />
                  <div class="mt-1 text-[11.5px] font-bold">{f.label}</div>
                  <div class="text-[9.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                    {f.sub}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedTab === 'nbox' ? (
            <div
              class="rounded-2xl border p-4 text-[12.5px] leading-relaxed"
              style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
            >
              <div class="font-bold">完整无损 `.nbox.json` 整书工程备份</div>
              <p class="mt-1.5" style={{ color: 'var(--nb-text-muted)' }}>
                包含《{book.title}》全部卷章、所有平行 Swipe 版本、导演指令舱、角色静态/动态状态快照、世界书条目、导出白名单与 TPH 校准数据（不含任何 API Key 私钥，安全分享与换机迁移）。
              </p>
            </div>
          ) : (
            <>
              {/* Live Pipeline Telemetry Strip */}
              <div class="grid grid-cols-4 gap-1.5 text-center">
                <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>导出章节</div>
                  <div class="text-[13.5px] font-bold">{pipelineResult.chapters.length} 章</div>
                </div>
                <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>纯净字数</div>
                  <div class="text-[13.5px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                    {pipelineResult.totalEffectiveChars.toLocaleString()}
                  </div>
                </div>
                <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>清洗命中</div>
                  <div class="text-[13.5px] font-bold" style={{ color: 'var(--nb-success)' }}>
                    {pipelineResult.scrubEvents.length} 项
                  </div>
                </div>
                <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>异常预警</div>
                  <div
                    class="text-[13.5px] font-bold"
                    style={{
                      color:
                        pipelineResult.warnings.length > 0
                          ? 'var(--nb-danger)'
                          : 'var(--nb-text-muted)',
                    }}
                  >
                    {pipelineResult.warnings.length} 条
                  </div>
                </div>
              </div>

              {/* Typography & Encoding Options */}
              <div
                class="space-y-3 rounded-2xl border p-3.5 text-[12px]"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="grid grid-cols-2 gap-2.5">
                  {selectedTab === 'txt' && (
                    <div>
                      <label class="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                        TXT 字符编码
                      </label>
                      <select
                        value={preset.encoding}
                        onChange={(e) =>
                          updateBookExportConfig({
                            encoding: (e.target as HTMLSelectElement).value as ExportEncoding,
                          })
                        }
                        class="w-full rounded-xl border px-2.5 py-1.5 text-[12px]"
                        style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                      >
                        <option value="utf-8">UTF-8（现代通用）</option>
                        <option value="utf-8-bom">UTF-8 with BOM（Windows记事本）</option>
                        <option value="gb18030">GB18030（老款电纸书/MP4兼容）</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label class="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      智能章号排版
                    </label>
                    <select
                      value={preset.chapterNumberStyle}
                      onChange={(e) =>
                        updateBookExportConfig({
                          chapterNumberStyle: (e.target as HTMLSelectElement)
                            .value as ChapterNumberStyle,
                        })
                      }
                      class="w-full rounded-xl border px-2.5 py-1.5 text-[12px]"
                      style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                    >
                      <option value="cn_num">第一章 标题（自动跳过序章/番外）</option>
                      <option value="arabic">第1章 标题</option>
                      <option value="english">Chapter 1: Title</option>
                      <option value="raw">保留原始标题</option>
                    </select>
                  </div>

                  <div>
                    <label class="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      引号规范化
                    </label>
                    <select
                      value={preset.normalizeQuotes}
                      onChange={(e) =>
                        updateBookExportConfig({
                          normalizeQuotes: (e.target as HTMLSelectElement)
                            .value as ExportPreset['normalizeQuotes'],
                        })
                      }
                      class="w-full rounded-xl border px-2.5 py-1.5 text-[12px]"
                      style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                    >
                      <option value="cn_curly">大陆出版弯引号 “ ”</option>
                      <option value="corner">港台/日系直角引号 「 」</option>
                      <option value="keep">保持原文引号不变</option>
                    </select>
                  </div>

                  <div>
                    <label class="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                      二次清洗强度
                    </label>
                    <select
                      value={preset.scrubLevel}
                      onChange={(e) =>
                        updateBookExportConfig({
                          scrubLevel: (e.target as HTMLSelectElement)
                            .value as ExportPreset['scrubLevel'],
                        })
                      }
                      class="w-full rounded-xl border px-2.5 py-1.5 text-[12px]"
                      style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                    >
                      <option value="conservative">保守（仅剥协议XML与指令复读）</option>
                      <option value="standard">标准（+首尾寒暄/字数汇报）</option>
                      <option value="aggressive">激进（+尾部作者注/PS）</option>
                    </select>
                  </div>
                </div>

                <div class="flex flex-wrap gap-3 pt-1">
                  <label class="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={preset.indentParagraphs}
                      onChange={(e) =>
                        updateBookExportConfig({
                          indentParagraphs: (e.target as HTMLInputElement).checked,
                        })
                      }
                    />
                    <span>段首空两格</span>
                  </label>
                  <label class="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={preset.blankLineBetweenParagraphs}
                      onChange={(e) =>
                        updateBookExportConfig({
                          blankLineBetweenParagraphs: (e.target as HTMLInputElement).checked,
                        })
                      }
                    />
                    <span>段间空行</span>
                  </label>
                  {selectedTab === 'txt' && (
                    <label class="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={preset.stripMarkdownInTxt}
                        onChange={(e) =>
                          updateBookExportConfig({
                            stripMarkdownInTxt: (e.target as HTMLInputElement).checked,
                          })
                        }
                      />
                      <span>剥离 TXT 中 **Markdown** 符号</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Red/Green Diff Scrubbing Audit Preview */}
              <div
                class="rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 text-[12.5px] font-bold">
                    <ShieldCheck size={15} style={{ color: 'var(--nb-success)' }} />
                    <span>红绿 Diff 清洗校对与白名单</span>
                  </div>
                  <div class="flex gap-1 text-[11px]">
                    {(
                      [
                        { id: 'review', label: '重点复核' },
                        { id: 'all', label: `全部(${pipelineResult.scrubEvents.length})` },
                        { id: 'whitelisted', label: `已放行(${whitelistedEvents.length})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setDiffFilter(f.id)}
                        class="rounded-lg px-2 py-0.5 font-medium"
                        style={{
                          backgroundColor:
                            diffFilter === f.id ? 'var(--nb-accent-soft)' : 'var(--nb-surface)',
                          color:
                            diffFilter === f.id ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                        }}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleEvents.length === 0 ? (
                  <div class="flex items-center gap-2 rounded-xl p-3 text-[12px]" style={{ backgroundColor: 'var(--nb-success-bg)', color: 'var(--nb-success)' }}>
                    <CheckCircle2 size={16} class="shrink-0" />
                    <span>
                      当前书稿极其纯净！所有指令舱、便签与【叮！】等正文合法方括号均已安全保护，无高风险剔除项。
                    </span>
                  </div>
                ) : (
                  <div class="max-h-52 space-y-2 overflow-y-auto pr-0.5">
                    {visibleEvents.map((ev) => {
                      const diffs = computeExportDiff(ev.originalSlice, ev.replacementSlice);
                      const chTitle = book.chapters[ev.chapterId]?.title ?? ev.chapterId;
                      return (
                        <div
                          key={ev.fingerprint}
                          class="rounded-xl border p-2.5 text-[11.5px]"
                          style={{
                            backgroundColor: 'var(--nb-surface)',
                            borderColor: ev.whitelisted
                              ? 'var(--nb-success)'
                              : ev.severity === 'warning_refusal'
                                ? 'var(--nb-danger)'
                                : 'var(--nb-border)',
                          }}
                        >
                          <div class="flex items-center justify-between gap-2">
                            <span class="flex items-center gap-1 font-semibold">
                              {ev.severity === 'warning_refusal' && (
                                <AlertTriangle size={12} style={{ color: 'var(--nb-danger)' }} />
                              )}
                              <span>{chTitle}</span>
                              <span style={{ color: 'var(--nb-text-faint)' }}>· {ev.reason}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExportWhitelist(ev.fingerprint)}
                              class="flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                              style={{
                                backgroundColor: ev.whitelisted
                                  ? 'var(--nb-surface-2)'
                                  : 'var(--nb-success-bg)',
                                color: ev.whitelisted ? 'var(--nb-text-muted)' : 'var(--nb-success)',
                              }}
                            >
                              {ev.whitelisted ? (
                                <>
                                  <Undo2 size={11} />
                                  <span>撤销放行</span>
                                </>
                              ) : (
                                <>
                                  <Check size={11} />
                                  <span>放行保留</span>
                                </>
                              )}
                            </button>
                          </div>

                          <div
                            class="mt-1.5 rounded-lg p-2 leading-relaxed break-all"
                            style={{ backgroundColor: 'var(--nb-bg)' }}
                          >
                            {ev.whitelisted ? (
                              <span style={{ color: 'var(--nb-success)' }}>
                                [白名单永久保留] {ev.originalSlice}
                              </span>
                            ) : (
                              diffs.map((seg, i) => (
                                <span
                                  key={i}
                                  class={
                                    seg.op === 'delete'
                                      ? 'nb-diff-del'
                                      : seg.op === 'insert'
                                        ? 'nb-diff-ins'
                                        : ''
                                  }
                                >
                                  {seg.text}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Collapsible Clean Text Preview */}
                <button
                  type="button"
                  onClick={() => setShowCleanPreview((v) => !v)}
                  class="mt-2.5 flex items-center gap-1 text-[11.5px] font-semibold"
                  style={{ color: 'var(--nb-accent)' }}
                >
                  <Eye size={13} />
                  <span>{showCleanPreview ? '收起纯净成稿预览' : '预览纯净导出正文（前 1500 字）'}</span>
                </button>

                {showCleanPreview && (
                  <pre
                    class="mt-2 max-h-48 overflow-auto rounded-xl border p-3 text-[12px] leading-relaxed whitespace-pre-wrap"
                    style={{
                      backgroundColor: 'var(--nb-surface)',
                      borderColor: 'var(--nb-border)',
                      fontFamily: 'var(--nb-font-prose)',
                    }}
                  >
                    {(selectedTab === 'md'
                      ? pipelineResult.markdownContent
                      : pipelineResult.txtContent
                    ).slice(0, 1500)}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer Primary CTA */}
        <div
          class="border-t px-4 py-3"
          style={{ borderColor: 'var(--nb-border)' }}
        >
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleRunExport()}
            class="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-[13.5px] font-bold transition-transform active:scale-[0.99] disabled:opacity-50"
            style={{
              backgroundColor: 'var(--nb-accent)',
              color: 'var(--nb-accent-fg)',
            }}
          >
            <Download size={16} />
            <span>
              {exporting
                ? '正在封装导出…'
                : selectedTab === 'nbox'
                  ? '一键导出 .nbox.json 整书备份并分享'
                  : `一键导出纯净 ${selectedTab.toUpperCase()} 并唤起系统分享`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
