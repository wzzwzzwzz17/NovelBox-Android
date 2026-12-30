// ============================================================================
// NovelBox LorebookPresetModal (v1.2.0)
// 300+ Categorized Worldbuilding Presets Browser & Batch Importer
// Covers 1970~2025 (every 5 years), Ancient Dynasties, Western Fantasy,
// Magic Worlds, Eastern Xianxia/Wuxia, Modern Urban, Sci-Fi & Infinite Flow.
// ============================================================================

import { useMemo, useState } from 'preact/hooks';
import { BookOpen, Check, Download, Search, Sparkles, X } from 'lucide-preact';
import {
  LOREBOOK_PRESETS,
  LORE_PRESET_CATEGORIES,
  presetToLorebookEntry,
  type LorePresetCategoryId,
  type LorebookPresetItem,
} from '../store/lorebookPresets';
import {
  activeBook,
  batchImportLorebookEntries,
  upsertLorebookEntry,
} from '../store/appStore';

interface LorebookPresetModalProps {
  open: boolean;
  onClose: () => void;
}

const PAGE_STEP = 40;

export function LorebookPresetModal({ open, onClose }: LorebookPresetModalProps) {
  const [selectedCat, setSelectedCat] = useState<'all' | LorePresetCategoryId>('all');
  const [selectedSubTag, setSelectedSubTag] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);

  const book = activeBook.value;

  const { existingIdSet, existingTitleSet } = useMemo(() => {
    const idSet = new Set<string>();
    const titleSet = new Set<string>();
    if (!book) return { existingIdSet: idSet, existingTitleSet: titleSet };
    for (const l of book.lorebook) {
      idSet.add(l.id);
      titleSet.add(l.title.trim().toLowerCase());
    }
    return { existingIdSet: idSet, existingTitleSet: titleSet };
  }, [book?.lorebook]);

  const isPresetImported = (preset: LorebookPresetItem): boolean => {
    const convertedTitle = `[${preset.subTag}] ${preset.title}`.trim().toLowerCase();
    return (
      existingIdSet.has(`preset_${preset.id}`) ||
      existingTitleSet.has(convertedTitle) ||
      existingTitleSet.has(preset.title.trim().toLowerCase())
    );
  };

  const countByCat = useMemo(() => {
    const map: Record<string, number> = { all: LOREBOOK_PRESETS.length };
    for (const item of LOREBOOK_PRESETS) {
      map[item.category] = (map[item.category] ?? 0) + 1;
    }
    return map;
  }, []);

  const subTagsForCategory = useMemo(() => {
    if (selectedCat === 'all') return [];
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const item of LOREBOOK_PRESETS) {
      if (item.category === selectedCat && item.subTag && !seen.has(item.subTag)) {
        seen.add(item.subTag);
        ordered.push(item.subTag);
      }
    }
    return ordered;
  }, [selectedCat]);

  const filteredPresets = useMemo<LorebookPresetItem[]>(() => {
    const q = query.trim().toLowerCase();
    return LOREBOOK_PRESETS.filter((item) => {
      if (selectedCat !== 'all' && item.category !== selectedCat) return false;
      if (selectedSubTag !== 'all' && item.subTag !== selectedSubTag) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subTag.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        item.primaryKeys.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [selectedCat, selectedSubTag, query]);

  if (!open) return null;

  const unimportedInFilter = filteredPresets.filter((p) => !isPresetImported(p));
  const shownPresets = filteredPresets.slice(0, visibleCount);
  const activeCatMeta = LORE_PRESET_CATEGORIES.find((c) => c.id === selectedCat);

  return (
    <div
      class="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-2 sm:p-4 nb-anim-fade"
      onClick={onClose}
    >
      <div
        class="flex h-[90vh] max-h-[820px] w-full max-w-[660px] flex-col overflow-hidden rounded-3xl border safe-top safe-bottom"
        style={{
          backgroundColor: 'var(--nb-surface)',
          borderColor: 'var(--nb-border-strong)',
          boxShadow: 'var(--nb-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div class="border-b px-4 pt-3.5 pb-3" style={{ borderColor: 'var(--nb-border)' }}>
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <BookOpen size={18} style={{ color: 'var(--nb-accent)' }} />
              <h3 class="text-[15.5px] font-bold">世界书预设百科库</h3>
              <span
                class="rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                style={{
                  backgroundColor: 'var(--nb-accent-soft)',
                  color: 'var(--nb-accent)',
                }}
              >
                内置 {LOREBOOK_PRESETS.length} 条
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              class="rounded-lg p-1"
              style={{ color: 'var(--nb-text-muted)' }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Search Bar */}
          <div class="relative mt-2.5">
            <Search
              size={14}
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
              style={{ color: 'var(--nb-text-faint)' }}
            />
            <input
              type="text"
              value={query}
              onInput={(e) => {
                setQuery((e.target as HTMLInputElement).value);
                setVisibleCount(PAGE_STEP);
              }}
              placeholder="搜索年代（如 1985 / 1995 / 2025）、朝代（盛唐/明代）、西方幻想、魔法规则或关键词…"
              class="w-full rounded-xl border py-2 pr-8 pl-8 text-[12.5px] outline-none"
              style={{
                backgroundColor: 'var(--nb-bg)',
                borderColor: 'var(--nb-border-strong)',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setVisibleCount(PAGE_STEP);
                }}
                class="absolute top-1/2 right-2.5 -translate-y-1/2 p-0.5"
                style={{ color: 'var(--nb-text-faint)' }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Category Horizontal Tabs */}
          <div class="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setSelectedCat('all');
                setSelectedSubTag('all');
                setVisibleCount(PAGE_STEP);
              }}
              class="shrink-0 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors"
              style={{
                backgroundColor: selectedCat === 'all' ? 'var(--nb-accent)' : 'var(--nb-bg)',
                borderColor: selectedCat === 'all' ? 'var(--nb-accent)' : 'var(--nb-border)',
                color: selectedCat === 'all' ? 'var(--nb-accent-fg)' : 'var(--nb-text-muted)',
              }}
            >
              全部 ({countByCat.all ?? 0})
            </button>
            {LORE_PRESET_CATEGORIES.map((cat) => {
              const active = selectedCat === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCat(cat.id);
                    setSelectedSubTag('all');
                    setVisibleCount(PAGE_STEP);
                  }}
                  class="shrink-0 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--nb-accent)' : 'var(--nb-bg)',
                    borderColor: active ? 'var(--nb-accent)' : 'var(--nb-border)',
                    color: active ? 'var(--nb-accent-fg)' : 'var(--nb-text-muted)',
                  }}
                >
                  {cat.label} ({countByCat[cat.id] ?? 0})
                </button>
              );
            })}
          </div>

          {/* Sub-Tag Filter Chips (e.g. 1970年..2025年 every 5 years / Dynasties / Magic branches) */}
          {subTagsForCategory.length > 0 && (
            <div class="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedSubTag('all');
                  setVisibleCount(PAGE_STEP);
                }}
                class="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold"
                style={{
                  backgroundColor:
                    selectedSubTag === 'all' ? 'var(--nb-accent-soft)' : 'var(--nb-surface-2)',
                  color: selectedSubTag === 'all' ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                }}
              >
                全部分支
              </button>
              {subTagsForCategory.map((tag) => {
                const active = selectedSubTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setSelectedSubTag(tag);
                      setVisibleCount(PAGE_STEP);
                    }}
                    class="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--nb-accent-soft)' : 'var(--nb-surface-2)',
                      color: active ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                    }}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          )}

          {/* Category Description + Batch Import Bar */}
          <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0 flex-1 text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
              {activeCatMeta ? (
                <span>
                  <strong>{activeCatMeta.badge}</strong> · {activeCatMeta.description}
                </span>
              ) : (
                <span>
                  涵盖 1970~2025 每 5 年年代、古代朝代、西方幻想、魔法世界、仙侠武侠、都市与科幻无限流
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={unimportedInFilter.length === 0}
              onClick={() => {
                batchImportLorebookEntries(unimportedInFilter.map(presetToLorebookEntry));
              }}
              class="flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-[11.5px] font-bold disabled:opacity-45"
              style={{
                backgroundColor: 'var(--nb-accent)',
                color: 'var(--nb-accent-fg)',
              }}
            >
              <Download size={12} />
              <span>
                {unimportedInFilter.length > 0
                  ? `一键导入当前筛选 (${unimportedInFilter.length}条)`
                  : '当前筛选已全部导入'}
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Preset List */}
        <div class="flex-1 overflow-y-auto px-4 py-3">
          {shownPresets.length === 0 ? (
            <div class="py-12 text-center text-[12.5px]" style={{ color: 'var(--nb-text-faint)' }}>
              <Sparkles size={24} class="mx-auto mb-2 opacity-50" />
              未找到匹配的预设世界书，试试更换关键词或切换分类。
            </div>
          ) : (
            <div class="space-y-2.5">
              {shownPresets.map((preset) => {
                const imported = isPresetImported(preset);
                return (
                  <div
                    key={preset.id}
                    class="rounded-2xl border p-3"
                    style={{
                      backgroundColor: 'var(--nb-bg)',
                      borderColor: imported ? 'var(--nb-success)' : 'var(--nb-border)',
                    }}
                  >
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                          <span
                            class="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: 'var(--nb-accent-soft)',
                              color: 'var(--nb-accent)',
                            }}
                          >
                            {preset.subTag}
                          </span>
                          <span class="text-[13px] font-bold">{preset.title}</span>
                          <span
                            class="text-[10px] tabular-nums"
                            style={{ color: 'var(--nb-text-faint)' }}
                          >
                            权重 {preset.priority}
                          </span>
                        </div>
                        <div class="mt-1.5 flex flex-wrap gap-1">
                          {preset.primaryKeys.map((k) => (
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
                      </div>

                      <button
                        type="button"
                        disabled={imported}
                        onClick={() => upsertLorebookEntry(presetToLorebookEntry(preset))}
                        class="flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-75"
                        style={{
                          backgroundColor: imported ? 'var(--nb-success-bg)' : 'var(--nb-accent)',
                          color: imported ? 'var(--nb-success)' : 'var(--nb-accent-fg)',
                        }}
                      >
                        {imported ? (
                          <>
                            <Check size={12} />
                            <span>已导入</span>
                          </>
                        ) : (
                          <>
                            <Download size={12} />
                            <span>导入</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p
                      class="mt-2 text-[12px] leading-relaxed"
                      style={{ color: 'var(--nb-text-muted)' }}
                    >
                      {preset.content}
                    </p>
                  </div>
                );
              })}

              {visibleCount < filteredPresets.length && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
                  class="w-full rounded-xl border py-2.5 text-[12px] font-bold"
                  style={{
                    backgroundColor: 'var(--nb-surface-2)',
                    borderColor: 'var(--nb-border-strong)',
                    color: 'var(--nb-text)',
                  }}
                >
                  加载更多（已显示 {shownPresets.length} / {filteredPresets.length} 条）
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
