// ============================================================================
// NovelBox ChapterDrawer (Left Drawer) & 6-Genre Quick-Start New Book Modal
// Multi-Book Shelf + Telemetry Dashboard + SQLCipher FTS5 Full-Text Search
// + Volume/Chapter Tree CRUD + .nbox Backup Import
// ============================================================================

import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  BookPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Edit2,
  Eye,
  EyeOff,
  FileText,
  FolderPlus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-preact';
import type { Chapter } from '../core/schema';
import { countEffectiveNovelChars } from '../core/wordCountEngine';
import { BOOK_GENRE_TEMPLATES } from '../store/templates';
import {
  activeBook,
  activeBookTotalChars,
  activeChapterId,
  addChapter,
  addVolume,
  books,
  createBookFromTemplate,
  deleteBook,
  deleteChapter,
  deleteVolume,
  importNboxBackupJson,
  leftDrawerOpen,
  moveChapterOrder,
  moveChapterToVolume,
  moveVolume,
  newBookModalOpen,
  renameChapter,
  renameVolume,
  searchActiveBook,
  selectChapter,
  stats,
  switchBook,
  toggleChapterExport,
  toggleVolumeExport,
  type SearchResultItem,
} from '../store/appStore';

function highlightMatch(snippet: string, query: string) {
  const q = query.trim();
  if (!q) return snippet;
  const idx = snippet.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return snippet;
  return (
    <>
      {snippet.slice(0, idx)}
      <mark
        class="rounded px-0.5 font-semibold"
        style={{ backgroundColor: 'var(--nb-soft-bg)', color: 'var(--nb-soft-fg)' }}
      >
        {snippet.slice(idx, idx + q.length)}
      </mark>
      {snippet.slice(idx + q.length)}
    </>
  );
}

export function ChapterDrawer() {
  const open = leftDrawerOpen.value;
  const showNewBook = newBookModalOpen.value;
  const allBooks = books.value;
  const book = activeBook.value;
  const currentChId = activeChapterId.value;
  const totalChars = activeBookTotalChars.value;
  const statData = stats.value;

  const [showShelf, setShowShelf] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [collapsedVols, setCollapsedVols] = useState<Record<string, boolean>>({});
  const [addingVol, setAddingVol] = useState(false);
  const [newVolTitle, setNewVolTitle] = useState('');
  const [renamingVolId, setRenamingVolId] = useState<string | null>(null);
  const [renameVolText, setRenameVolText] = useState('');
  const [deletingVolId, setDeletingVolId] = useState<string | null>(null);
  const [addingChVolId, setAddingChVolId] = useState<string | null>(null);
  const [newChTitle, setNewChTitle] = useState('');
  const [newChKind, setNewChKind] = useState<Chapter['chapterKind']>('main');
  const [renamingChId, setRenamingChId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  // New Book Template Modal State
  const [selectedTplId, setSelectedTplId] = useState(BOOK_GENRE_TEMPLATES[0].id);
  const [customBookTitle, setCustomBookTitle] = useState('');
  const [customAuthor, setCustomAuthor] = useState('执笔人');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void searchActiveBook(q).then((res) => {
        if (!cancelled) {
          setSearchHits(res);
          setSearching(false);
        }
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, book?.id]);

  const handleImportNboxFile = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        importNboxBackupJson(reader.result);
      }
    };
    reader.readAsText(file);
    input.value = '';
  };

  const bookCost = book ? statData.totalCostUsdByBook[book.id] ?? 0 : 0;
  const bookCache = book ? statData.cacheStatsByBook[book.id] : undefined;
  const cacheRate =
    bookCache && bookCache.promptTokens > 0
      ? Math.round((bookCache.cachedTokens / bookCache.promptTokens) * 100)
      : 0;

  return (
    <>
      {open && book && (
        <div
          class="fixed inset-0 z-50 flex bg-black/45 nb-anim-fade"
          onClick={() => {
            leftDrawerOpen.value = false;
          }}
        >
          <aside
            class="flex h-full w-[86vw] max-w-[344px] flex-col border-r safe-top safe-bottom nb-anim-drawer-left"
            style={{
              backgroundColor: 'var(--nb-surface)',
              borderColor: 'var(--nb-border-strong)',
              boxShadow: 'var(--nb-shadow)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Book Switcher Header */}
            <div class="border-b px-4 pt-3.5 pb-3" style={{ borderColor: 'var(--nb-border)' }}>
              <div class="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowShelf((v) => !v)}
                  class="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <div
                    class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--nb-accent-soft)', color: 'var(--nb-accent)' }}
                  >
                    <BookOpen size={18} />
                  </div>
                  <div class="min-w-0">
                    <div class="flex items-center gap-1">
                      <span class="truncate text-[15px] font-bold">{book.title}</span>
                      <ChevronDown
                        size={14}
                        class="shrink-0 transition-transform"
                        style={{
                          transform: showShelf ? 'rotate(180deg)' : 'rotate(0deg)',
                          color: 'var(--nb-text-muted)',
                        }}
                      />
                    </div>
                    <div class="truncate text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                      {book.genre} · 书架 {allBooks.length} 部
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    leftDrawerOpen.value = false;
                  }}
                  class="rounded-lg p-1.5"
                  style={{ color: 'var(--nb-text-muted)' }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Multi-Book Switcher Dropdown */}
              {showShelf && (
                <div
                  class="mt-3 space-y-1.5 rounded-2xl border p-2 nb-anim-fade"
                  style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                >
                  {allBooks.map((b) => {
                    const isCur = b.id === book.id;
                    return (
                      <div
                        key={b.id}
                        class="flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-2"
                        style={{
                          backgroundColor: isCur ? 'var(--nb-accent-soft)' : 'transparent',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            switchBook(b.id);
                            setShowShelf(false);
                          }}
                          class="min-w-0 flex-1 text-left"
                        >
                          <div
                            class="truncate text-[13px] font-bold"
                            style={{ color: isCur ? 'var(--nb-accent)' : 'var(--nb-text)' }}
                          >
                            {b.title}
                          </div>
                          <div class="truncate text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                            {b.genre} · {Object.keys(b.chapters).length} 章
                          </div>
                        </button>
                        {allBooks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => deleteBook(b.id)}
                            class="rounded p-1 opacity-60 hover:opacity-100"
                            style={{ color: 'var(--nb-danger)' }}
                            title="删除本书"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <div class="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCustomBookTitle('');
                        newBookModalOpen.value = true;
                      }}
                      class="flex items-center justify-center gap-1 rounded-xl py-2 text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--nb-accent)',
                        color: 'var(--nb-accent-fg)',
                      }}
                    >
                      <BookPlus size={13} />
                      <span>模板开书</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      class="flex items-center justify-center gap-1 rounded-xl border py-2 text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--nb-surface)',
                        borderColor: 'var(--nb-border-strong)',
                        color: 'var(--nb-text-muted)',
                      }}
                    >
                      <Upload size={13} />
                      <span>导入 .nbox</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,.nbox"
                      class="hidden"
                      onChange={handleImportNboxFile}
                    />
                  </div>
                </div>
              )}

              {/* Quick 4-Card Telemetry Dashboard */}
              <div class="mt-3 grid grid-cols-4 gap-1.5 text-center">
                <div class="rounded-xl px-1 py-1.5" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[9.5px]" style={{ color: 'var(--nb-text-faint)' }}>全书字数</div>
                  <div class="text-[12px] font-bold tabular-nums">
                    {totalChars >= 10000 ? `${(totalChars / 10000).toFixed(1)}万` : totalChars}
                  </div>
                </div>
                <div class="rounded-xl px-1 py-1.5" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[9.5px]" style={{ color: 'var(--nb-text-faint)' }}>今日码字</div>
                  <div class="text-[12px] font-bold tabular-nums" style={{ color: 'var(--nb-accent)' }}>
                    +{statData.todayChars}
                  </div>
                </div>
                <div class="rounded-xl px-1 py-1.5" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[9.5px]" style={{ color: 'var(--nb-text-faint)' }}>累计估算</div>
                  <div class="text-[12px] font-bold tabular-nums">${bookCost.toFixed(3)}</div>
                </div>
                <div class="rounded-xl px-1 py-1.5" style={{ backgroundColor: 'var(--nb-bg)' }}>
                  <div class="text-[9.5px]" style={{ color: 'var(--nb-text-faint)' }}>缓存命中</div>
                  <div class="text-[12px] font-bold tabular-nums" style={{ color: 'var(--nb-success)' }}>
                    {cacheRate}%
                  </div>
                </div>
              </div>

              {/* Instant FTS5 Full-Text Search Bar */}
              <div
                class="mt-3 flex items-center gap-2 rounded-xl border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <Search size={14} style={{ color: 'var(--nb-text-faint)' }} />
                <input
                  type="text"
                  value={searchQuery}
                  onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
                  placeholder="全文检索伏笔、台词或人名 (FTS5)…"
                  class="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none"
                  style={{ color: 'var(--nb-text)' }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    style={{ color: 'var(--nb-text-faint)' }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Search Hits OR Volume/Chapter Tree */}
            <div class="flex-1 overflow-y-auto px-3 py-3">
              {searchQuery.trim() ? (
                <div class="space-y-2">
                  <div class="px-1 text-[11px] font-semibold" style={{ color: 'var(--nb-text-faint)' }}>
                    {searching ? '正在检索全书…' : `共找到 ${searchHits.length} 处匹配`}
                  </div>
                  {searchHits.map((hit, idx) => (
                    <button
                      key={`${hit.chapterId}_${hit.sceneNodeId}_${idx}`}
                      type="button"
                      onClick={() => selectChapter(hit.chapterId, hit.sceneNodeId)}
                      class="block w-full rounded-xl border p-2.5 text-left transition-colors"
                      style={{
                        backgroundColor: 'var(--nb-bg)',
                        borderColor: 'var(--nb-border)',
                      }}
                    >
                      <div class="flex items-center justify-between text-[11.5px] font-bold" style={{ color: 'var(--nb-accent)' }}>
                        <span>{hit.chapterTitle}</span>
                        <span class="text-[10px] font-normal" style={{ color: 'var(--nb-text-faint)' }}>
                          点击跳转
                        </span>
                      </div>
                      <p class="mt-1 text-[12px] leading-relaxed" style={{ color: 'var(--nb-text-muted)' }}>
                        {highlightMatch(hit.snippet, searchQuery)}
                      </p>
                    </button>
                  ))}
                  {!searching && searchHits.length === 0 && (
                    <div class="py-8 text-center text-[12.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                      未在当前作品中找到“{searchQuery}”
                    </div>
                  )}
                </div>
              ) : (
                <div class="space-y-3">
                  {[...book.volumes]
                    .sort((a, b) => a.volumeIndex - b.volumeIndex)
                    .map((vol, volIdx, sortedVols) => {
                      const collapsed = Boolean(collapsedVols[vol.id]);
                      const isRenamingVol = renamingVolId === vol.id;
                      const isDeletingVol = deletingVolId === vol.id;
                      return (
                        <div key={vol.id}>
                          {/* Volume Row with Full Management Controls */}
                          {isRenamingVol ? (
                            <div class="mb-1.5 flex items-center gap-1 px-1">
                              <input
                                type="text"
                                value={renameVolText}
                                onInput={(e) =>
                                  setRenameVolText((e.target as HTMLInputElement).value)
                                }
                                placeholder="分卷名称"
                                class="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[12.5px] font-semibold outline-none"
                                style={{
                                  backgroundColor: 'var(--nb-bg)',
                                  borderColor: 'var(--nb-accent)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  renameVolume(vol.id, renameVolText);
                                  setRenamingVolId(null);
                                }}
                                class="rounded-lg p-1.5"
                                style={{
                                  backgroundColor: 'var(--nb-accent)',
                                  color: 'var(--nb-accent-fg)',
                                }}
                                title="确认重命名分卷"
                              >
                                <Check size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingVolId(null)}
                                class="rounded-lg p-1.5"
                                style={{ color: 'var(--nb-text-muted)' }}
                                title="取消"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <div class="mb-1 flex items-center justify-between gap-1 px-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsedVols((m) => ({ ...m, [vol.id]: !m[vol.id] }))
                                }
                                class="flex min-w-0 flex-1 items-center gap-1 text-left text-[12px] font-bold"
                                style={{
                                  color: vol.includeInExport
                                    ? 'var(--nb-text-muted)'
                                    : 'var(--nb-text-faint)',
                                }}
                              >
                                {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                                <span class="truncate">{vol.title}</span>
                                <span class="shrink-0 text-[10.5px] font-normal" style={{ color: 'var(--nb-text-faint)' }}>
                                  ({vol.chapterIds.length})
                                </span>
                                {!vol.includeInExport && (
                                  <span
                                    class="shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--nb-surface-2)',
                                      color: 'var(--nb-text-faint)',
                                    }}
                                  >
                                    不导出
                                  </span>
                                )}
                              </button>

                              <div class="flex shrink-0 items-center gap-0.5">
                                {sortedVols.length > 1 && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={volIdx === 0}
                                      onClick={() => moveVolume(vol.id, 'up')}
                                      class="rounded p-1 opacity-70 hover:opacity-100 disabled:opacity-25"
                                      style={{ color: 'var(--nb-text-muted)' }}
                                      title="上移分卷"
                                    >
                                      <ArrowUp size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={volIdx === sortedVols.length - 1}
                                      onClick={() => moveVolume(vol.id, 'down')}
                                      class="rounded p-1 opacity-70 hover:opacity-100 disabled:opacity-25"
                                      style={{ color: 'var(--nb-text-muted)' }}
                                      title="下移分卷"
                                    >
                                      <ArrowDown size={12} />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => toggleVolumeExport(vol.id)}
                                  class="rounded p-1 opacity-70 hover:opacity-100"
                                  style={{ color: 'var(--nb-text-muted)' }}
                                  title={vol.includeInExport ? '导出包含本卷（点击排除）' : '导出已排除本卷（点击包含）'}
                                >
                                  {vol.includeInExport ? <Eye size={12} /> : <EyeOff size={12} />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingVolId(vol.id);
                                    setRenameVolText(vol.title);
                                    setDeletingVolId(null);
                                  }}
                                  class="rounded p-1 opacity-70 hover:opacity-100"
                                  style={{ color: 'var(--nb-text-muted)' }}
                                  title="重命名分卷"
                                >
                                  <Edit2 size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingChVolId(addingChVolId === vol.id ? null : vol.id);
                                    setNewChTitle('');
                                    setNewChKind('main');
                                    setDeletingVolId(null);
                                  }}
                                  class="rounded p-1"
                                  style={{ color: 'var(--nb-accent)' }}
                                  title="在此卷新建章节"
                                >
                                  <Plus size={13.5} />
                                </button>
                                {sortedVols.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeletingVolId(isDeletingVol ? null : vol.id)
                                    }
                                    class="rounded p-1 opacity-70 hover:opacity-100"
                                    style={{ color: 'var(--nb-danger)' }}
                                    title="删除分卷"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Safe Delete Volume Confirmation Panel */}
                          {isDeletingVol && (
                            <div
                              class="mb-2 space-y-2 rounded-xl border p-2.5 text-[11.5px] nb-anim-fade"
                              style={{
                                backgroundColor: 'var(--nb-danger-bg)',
                                borderColor: 'var(--nb-danger)',
                              }}
                            >
                              <div class="font-bold" style={{ color: 'var(--nb-danger)' }}>
                                删除分卷「{vol.title}」（含 {vol.chapterIds.length} 章）？
                              </div>
                              <div class="flex flex-wrap gap-1.5">
                                {vol.chapterIds.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      deleteVolume(vol.id, 'migrate_chapters');
                                      setDeletingVolId(null);
                                    }}
                                    class="rounded-lg border px-2 py-1 font-semibold"
                                    style={{
                                      backgroundColor: 'var(--nb-surface)',
                                      borderColor: 'var(--nb-border-strong)',
                                      color: 'var(--nb-text)',
                                    }}
                                  >
                                    仅删卷 · 保留章节
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteVolume(vol.id, 'delete_chapters');
                                    setDeletingVolId(null);
                                  }}
                                  class="rounded-lg px-2 py-1 font-semibold text-white"
                                  style={{ backgroundColor: 'var(--nb-danger)' }}
                                >
                                  {vol.chapterIds.length > 0 ? '连同章节删除' : '确认删除'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingVolId(null)}
                                  class="rounded-lg px-2 py-1"
                                  style={{ color: 'var(--nb-text-muted)' }}
                                >
                                  取消
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Add Chapter Inline Form */}
                          {addingChVolId === vol.id && (
                            <div
                              class="mb-2 space-y-2 rounded-xl border p-2.5 nb-anim-fade"
                              style={{
                                backgroundColor: 'var(--nb-bg)',
                                borderColor: 'var(--nb-accent)',
                              }}
                            >
                              <input
                                type="text"
                                value={newChTitle}
                                onInput={(e) => setNewChTitle((e.target as HTMLInputElement).value)}
                                placeholder="章节标题，如：暗渠夜行"
                                class="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                                style={{
                                  backgroundColor: 'var(--nb-surface)',
                                  borderColor: 'var(--nb-border)',
                                }}
                              />
                              <div class="flex items-center justify-between gap-2">
                                <select
                                  value={newChKind}
                                  onChange={(e) =>
                                    setNewChKind(
                                      (e.target as HTMLSelectElement).value as Chapter['chapterKind'],
                                    )
                                  }
                                  class="rounded-lg border px-2 py-1 text-[11.5px]"
                                  style={{
                                    backgroundColor: 'var(--nb-surface)',
                                    borderColor: 'var(--nb-border)',
                                  }}
                                >
                                  <option value="main">正文章节</option>
                                  <option value="prologue">序章 / 楔子</option>
                                  <option value="epilogue">尾声</option>
                                  <option value="extra">番外</option>
                                </select>
                                <div class="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setAddingChVolId(null)}
                                    class="rounded-lg px-2 py-1 text-[11.5px]"
                                    style={{ color: 'var(--nb-text-muted)' }}
                                  >
                                    取消
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      addChapter(vol.id, newChTitle || '新章节', newChKind);
                                      setAddingChVolId(null);
                                    }}
                                    class="rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--nb-accent)',
                                      color: 'var(--nb-accent-fg)',
                                    }}
                                  >
                                    创建
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Chapter List */}
                          {!collapsed && (
                            <div class="space-y-1 pl-2">
                              {vol.chapterIds.map((chId) => {
                                const ch = book.chapters[chId];
                                if (!ch) return null;
                                const isActive = ch.id === currentChId;
                                const chChars = ch.scenes
                                  .filter((s) => s.nodeKind !== 'meta_chat' && s.includeInManuscript)
                                  .reduce((sum, s) => {
                                    const v = s.generations.find((g) => g.id === s.activeVersionId);
                                    return sum + (v ? v.charCount || countEffectiveNovelChars(v.finalProse) : 0);
                                  }, 0);

                                if (renamingChId === ch.id) {
                                  const chIdx = vol.chapterIds.indexOf(ch.id);
                                  return (
                                    <div
                                      key={ch.id}
                                      class="space-y-1.5 rounded-xl border p-2"
                                      style={{
                                        backgroundColor: 'var(--nb-bg)',
                                        borderColor: 'var(--nb-accent)',
                                      }}
                                    >
                                      <div class="flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={renameText}
                                          onInput={(e) =>
                                            setRenameText((e.target as HTMLInputElement).value)
                                          }
                                          class="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[12.5px] outline-none"
                                          style={{
                                            backgroundColor: 'var(--nb-surface)',
                                            borderColor: 'var(--nb-border)',
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            renameChapter(ch.id, renameText);
                                            setRenamingChId(null);
                                          }}
                                          class="rounded-lg p-1.5"
                                          style={{
                                            backgroundColor: 'var(--nb-accent)',
                                            color: 'var(--nb-accent-fg)',
                                          }}
                                          title="保存"
                                        >
                                          <Check size={12} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setRenamingChId(null)}
                                          class="rounded-lg p-1"
                                          style={{ color: 'var(--nb-text-muted)' }}
                                        >
                                          <X size={12} />
                                        </button>
                                      </div>
                                      <div class="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                                        <div class="flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={chIdx <= 0}
                                            onClick={() => moveChapterOrder(vol.id, ch.id, 'up')}
                                            class="flex items-center gap-0.5 rounded border px-1.5 py-0.5 disabled:opacity-30"
                                            style={{
                                              backgroundColor: 'var(--nb-surface)',
                                              borderColor: 'var(--nb-border)',
                                            }}
                                          >
                                            <ArrowUp size={10} />
                                            <span>上移</span>
                                          </button>
                                          <button
                                            type="button"
                                            disabled={chIdx >= vol.chapterIds.length - 1}
                                            onClick={() => moveChapterOrder(vol.id, ch.id, 'down')}
                                            class="flex items-center gap-0.5 rounded border px-1.5 py-0.5 disabled:opacity-30"
                                            style={{
                                              backgroundColor: 'var(--nb-surface)',
                                              borderColor: 'var(--nb-border)',
                                            }}
                                          >
                                            <ArrowDown size={10} />
                                            <span>下移</span>
                                          </button>
                                        </div>
                                        {sortedVols.length > 1 && (
                                          <select
                                            value={vol.id}
                                            onChange={(e) => {
                                              const targetId = (e.target as HTMLSelectElement).value;
                                              moveChapterToVolume(ch.id, targetId);
                                              setRenamingChId(null);
                                            }}
                                            class="max-w-[140px] rounded border px-1.5 py-0.5 text-[11px]"
                                            style={{
                                              backgroundColor: 'var(--nb-surface)',
                                              borderColor: 'var(--nb-border)',
                                            }}
                                            title="移至其他分卷"
                                          >
                                            {sortedVols.map((vOpt) => (
                                              <option key={vOpt.id} value={vOpt.id}>
                                                移至：{vOpt.title}
                                              </option>
                                            ))}
                                          </select>
                                        )}
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <div
                                    key={ch.id}
                                    class="group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-colors"
                                    style={{
                                      backgroundColor: isActive
                                        ? 'var(--nb-accent-soft)'
                                        : 'transparent',
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => selectChapter(ch.id)}
                                      class="flex min-w-0 flex-1 items-center gap-2 text-left"
                                    >
                                      <FileText
                                        size={13.5}
                                        class="shrink-0"
                                        style={{
                                          color: isActive
                                            ? 'var(--nb-accent)'
                                            : 'var(--nb-text-faint)',
                                        }}
                                      />
                                      <div class="min-w-0 flex-1">
                                        <div
                                          class="truncate text-[13px] font-medium"
                                          style={{
                                            color: isActive ? 'var(--nb-accent)' : 'var(--nb-text)',
                                            fontWeight: isActive ? 700 : 500,
                                          }}
                                        >
                                          {ch.title}
                                        </div>
                                        <div
                                          class="text-[10.5px]"
                                          style={{ color: 'var(--nb-text-faint)' }}
                                        >
                                          {chChars} 字 · {ch.scenes.filter((s) => s.nodeKind !== 'meta_chat').length} 节
                                          {!ch.includeInExport && ' · 不入导出'}
                                        </div>
                                      </div>
                                    </button>

                                    <div class="flex shrink-0 items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() => toggleChapterExport(ch.id)}
                                        class="rounded p-1 opacity-65 hover:opacity-100"
                                        style={{ color: 'var(--nb-text-muted)' }}
                                        title={ch.includeInExport ? '导出包含本章' : '导出排除本章'}
                                      >
                                        {ch.includeInExport ? (
                                          <Eye size={12} />
                                        ) : (
                                          <EyeOff size={12} />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRenamingChId(ch.id);
                                          setRenameText(ch.title);
                                        }}
                                        class="rounded p-1 opacity-65 hover:opacity-100"
                                        style={{ color: 'var(--nb-text-muted)' }}
                                        title="重命名章节"
                                      >
                                        <Edit2 size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deleteChapter(ch.id)}
                                        class="rounded p-1 opacity-65 hover:opacity-100"
                                        style={{ color: 'var(--nb-danger)' }}
                                        title="删除章节"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {/* Add Volume Inline */}
                  {addingVol ? (
                    <div
                      class="space-y-2 rounded-xl border p-2.5"
                      style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-accent)' }}
                    >
                      <input
                        type="text"
                        value={newVolTitle}
                        onInput={(e) => setNewVolTitle((e.target as HTMLInputElement).value)}
                        placeholder="新分卷名，如：卷三 · 金陵暗局"
                        class="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                        style={{
                          backgroundColor: 'var(--nb-surface)',
                          borderColor: 'var(--nb-border)',
                        }}
                      />
                      <div class="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAddingVol(false)}
                          class="rounded-lg px-2 py-1 text-[11.5px]"
                          style={{ color: 'var(--nb-text-muted)' }}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            addVolume(newVolTitle || `第 ${book.volumes.length + 1} 卷`);
                            setNewVolTitle('');
                            setAddingVol(false);
                          }}
                          class="rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--nb-accent)',
                            color: 'var(--nb-accent-fg)',
                          }}
                        >
                          添加分卷
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingVol(true)}
                      class="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed py-2 text-[12px] font-medium"
                      style={{
                        borderColor: 'var(--nb-border-strong)',
                        color: 'var(--nb-text-muted)',
                      }}
                    >
                      <FolderPlus size={13} />
                      <span>新建分卷</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Footer Quick New Book CTA */}
            <div class="border-t p-3" style={{ borderColor: 'var(--nb-border)' }}>
              <button
                type="button"
                onClick={() => {
                  setCustomBookTitle('');
                  newBookModalOpen.value = true;
                }}
                class="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[12.5px] font-bold"
                style={{
                  backgroundColor: 'var(--nb-accent)',
                  color: 'var(--nb-accent-fg)',
                }}
              >
                <Sparkles size={14} />
                <span>＋ 新建书目（空白 / 全题材模板）</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* 6-Genre Quick-Start New Book Modal */}
      {showNewBook && (
        <div
          class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-3 sm:items-center nb-anim-fade"
          onClick={() => {
            newBookModalOpen.value = false;
          }}
        >
          <div
            class="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl border p-4 safe-bottom nb-anim-sheet"
            style={{
              backgroundColor: 'var(--nb-surface)',
              borderColor: 'var(--nb-border-strong)',
              boxShadow: 'var(--nb-shadow)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="mb-3 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <BookPlus size={18} style={{ color: 'var(--nb-accent)' }} />
                <h2 class="text-[16px] font-bold">新建书目 · 空白与全题材模板</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  newBookModalOpen.value = false;
                }}
                class="rounded-lg p-1"
                style={{ color: 'var(--nb-text-muted)' }}
              >
                <X size={18} />
              </button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              {BOOK_GENRE_TEMPLATES.map((tpl) => {
                const selected = selectedTplId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setSelectedTplId(tpl.id);
                      setCustomBookTitle(tpl.defaultTitle);
                    }}
                    class="rounded-2xl border p-3 text-left transition-transform active:scale-[0.98]"
                    style={{
                      backgroundColor: selected ? 'var(--nb-accent-soft)' : 'var(--nb-bg)',
                      borderColor: selected ? 'var(--nb-accent)' : 'var(--nb-border)',
                    }}
                  >
                    <div class="flex items-center justify-between gap-1">
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: tpl.accentColor }}
                      >
                        {tpl.badge}
                      </span>
                      {selected && <Check size={14} style={{ color: 'var(--nb-accent)' }} />}
                    </div>
                    <div class="mt-2 text-[13.5px] font-bold">{tpl.defaultTitle}</div>
                    <div class="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--nb-text-muted)' }}>
                      {tpl.tagline}
                    </div>
                  </button>
                );
              })}
            </div>

            <div class="mt-4 grid grid-cols-3 gap-2">
              <div class="col-span-2">
                <label class="mb-1 block text-[11.5px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                  书名（留空使用模板默认名）
                </label>
                <input
                  type="text"
                  value={customBookTitle}
                  onInput={(e) => setCustomBookTitle((e.target as HTMLInputElement).value)}
                  placeholder={
                    BOOK_GENRE_TEMPLATES.find((t) => t.id === selectedTplId)?.defaultTitle
                  }
                  class="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                  style={{
                    backgroundColor: 'var(--nb-bg)',
                    borderColor: 'var(--nb-border-strong)',
                  }}
                />
              </div>
              <div>
                <label class="mb-1 block text-[11.5px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
                  笔名
                </label>
                <input
                  type="text"
                  value={customAuthor}
                  onInput={(e) => setCustomAuthor((e.target as HTMLInputElement).value)}
                  class="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                  style={{
                    backgroundColor: 'var(--nb-bg)',
                    borderColor: 'var(--nb-border-strong)',
                  }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => createBookFromTemplate(selectedTplId, customBookTitle, customAuthor)}
              class="mt-4 flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-[13.5px] font-bold"
              style={{
                backgroundColor: 'var(--nb-accent)',
                color: 'var(--nb-accent-fg)',
              }}
            >
              <Sparkles size={15} />
              <span>立即创建并进入书稿台</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
