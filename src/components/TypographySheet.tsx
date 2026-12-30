// ============================================================================
// NovelBox TypographySheet — WeRead-Grade Bottom Reading & Craft Sheet
// 8 Eye-Care Themes + 6 Fonts (3 Offline Bundled Literary Fonts Live Preview)
// + FontSize/LineHeight/Spacing/Margin Sliders + Literary Switches
// ============================================================================

import { Check, RotateCcw, Sparkles, Type, X } from 'lucide-preact';
import { FONT_META, THEME_META } from '../store/templates';
import {
  settings,
  typographySheetOpen,
  updateSettings,
} from '../store/appStore';

export function TypographySheet() {
  if (!typographySheetOpen.value) return null;
  const cfg = settings.value;

  const resetTypography = () => {
    updateSettings({
      fontSizePx: 18,
      lineHeight: 1.9,
      paragraphSpacingPx: 14,
      pagePaddingPx: 20,
      paragraphIndent: true,
      paperTexture: true,
      highlightDialogue: true,
      focusParagraphMode: false,
    });
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/45 nb-anim-fade"
      onClick={() => {
        typographySheetOpen.value = false;
      }}
    >
      <div
        class="max-h-[86vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border-t px-4 pt-3 pb-6 safe-bottom nb-anim-sheet"
        style={{
          backgroundColor: 'var(--nb-surface)',
          borderColor: 'var(--nb-border-strong)',
          boxShadow: 'var(--nb-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle */}
        <div
          class="mx-auto mb-3 h-1 w-10 rounded-full opacity-40"
          style={{ backgroundColor: 'var(--nb-text-faint)' }}
        />

        {/* Header */}
        <div class="mb-4 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Type size={17} style={{ color: 'var(--nb-accent)' }} />
            <h2 class="text-[15.5px] font-bold">版式与护眼主题</h2>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              onClick={resetTypography}
              class="flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px]"
              style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
            >
              <RotateCcw size={11} />
              <span>恢复默认</span>
            </button>
            <button
              type="button"
              onClick={() => {
                typographySheetOpen.value = false;
              }}
              class="rounded-lg p-1"
              style={{ color: 'var(--nb-text-muted)' }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Section 1: 8 Theme Swatch Cards */}
        <div class="mb-5">
          <div class="mb-2 flex items-center justify-between text-[12px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
            <span>8 套精调书卷与护眼主题</span>
            <span class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
              {THEME_META.find((t) => t.id === cfg.theme)?.name}
            </span>
          </div>
          <div class="grid grid-cols-4 gap-2">
            {THEME_META.map((t) => {
              const active = cfg.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updateSettings({ theme: t.id })}
                  class="relative flex flex-col items-start rounded-2xl border p-2 text-left transition-transform active:scale-95"
                  style={{
                    backgroundColor: t.bg,
                    borderColor: active ? t.accent : t.isDark ? '#333845' : '#DED6C8',
                    boxShadow: active ? `0 0 0 2px ${t.accent}` : 'none',
                  }}
                >
                  {/* Mini Page Lines Visual */}
                  <div class="mb-2 flex w-full items-center justify-between">
                    <span
                      class="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: t.accent }}
                    />
                    {active && (
                      <span
                        class="flex h-4 w-4 items-center justify-center rounded-full"
                        style={{ backgroundColor: t.accent, color: t.isDark ? '#111' : '#fff' }}
                      >
                        <Check size={10} strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <div class="w-full space-y-1 opacity-75">
                    <div class="h-1 w-4/5 rounded-full" style={{ backgroundColor: t.text }} />
                    <div class="h-1 w-3/5 rounded-full" style={{ backgroundColor: t.text }} />
                  </div>
                  <div
                    class="mt-2 text-[11.5px] font-bold leading-tight"
                    style={{ color: t.text }}
                  >
                    {t.name}
                  </div>
                  <div
                    class="text-[9.5px] opacity-70"
                    style={{ color: t.text }}
                  >
                    {t.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: 6 Fonts with Real Font-Face Live Preview */}
        <div class="mb-5">
          <div class="mb-2 flex items-center justify-between text-[12px] font-semibold" style={{ color: 'var(--nb-text-muted)' }}>
            <span>正文字体（含 3 款离线文学字库）</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            {FONT_META.map((f) => {
              const active = cfg.font === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updateSettings({ font: f.id })}
                  class="rounded-2xl border p-2.5 text-left transition-transform active:scale-[0.98]"
                  style={{
                    backgroundColor: active ? 'var(--nb-accent-soft)' : 'var(--nb-bg)',
                    borderColor: active ? 'var(--nb-accent)' : 'var(--nb-border)',
                  }}
                >
                  <div class="flex items-center justify-between gap-1">
                    <span class="text-[12.5px] font-bold" style={{ color: active ? 'var(--nb-accent)' : 'var(--nb-text)' }}>
                      {f.name}
                    </span>
                    <span
                      class="rounded-full px-1.5 py-0.5 text-[9.5px] font-medium"
                      style={{
                        backgroundColor: f.badge === '离线内置' ? 'var(--nb-success-bg)' : 'var(--nb-surface-2)',
                        color: f.badge === '离线内置' ? 'var(--nb-success)' : 'var(--nb-text-faint)',
                      }}
                    >
                      {f.badge}
                    </span>
                  </div>
                  <div
                    class="mt-1.5 truncate text-[14.5px]"
                    style={{ fontFamily: f.cssFamily, color: 'var(--nb-text)' }}
                  >
                    {f.sample}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3: Precision Sliders */}
        <div
          class="mb-5 space-y-3.5 rounded-2xl border p-3.5"
          style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
        >
          <div>
            <div class="mb-1 flex justify-between text-[12px]">
              <span style={{ color: 'var(--nb-text-muted)' }}>字号</span>
              <span class="font-bold tabular-nums">{cfg.fontSizePx} px</span>
            </div>
            <input
              type="range"
              min={14}
              max={26}
              step={1}
              value={cfg.fontSizePx}
              onInput={(e) => updateSettings({ fontSizePx: Number((e.target as HTMLInputElement).value) })}
              class="nb-slider"
            />
          </div>

          <div>
            <div class="mb-1 flex justify-between text-[12px]">
              <span style={{ color: 'var(--nb-text-muted)' }}>行距</span>
              <span class="font-bold tabular-nums">{cfg.lineHeight.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={1.4}
              max={2.4}
              step={0.05}
              value={cfg.lineHeight}
              onInput={(e) => updateSettings({ lineHeight: Number((e.target as HTMLInputElement).value) })}
              class="nb-slider"
            />
          </div>

          <div>
            <div class="mb-1 flex justify-between text-[12px]">
              <span style={{ color: 'var(--nb-text-muted)' }}>段距</span>
              <span class="font-bold tabular-nums">{cfg.paragraphSpacingPx} px</span>
            </div>
            <input
              type="range"
              min={6}
              max={28}
              step={2}
              value={cfg.paragraphSpacingPx}
              onInput={(e) => updateSettings({ paragraphSpacingPx: Number((e.target as HTMLInputElement).value) })}
              class="nb-slider"
            />
          </div>

          <div>
            <div class="mb-1 flex justify-between text-[12px]">
              <span style={{ color: 'var(--nb-text-muted)' }}>页边距</span>
              <span class="font-bold tabular-nums">{cfg.pagePaddingPx} px</span>
            </div>
            <input
              type="range"
              min={12}
              max={36}
              step={2}
              value={cfg.pagePaddingPx}
              onInput={(e) => updateSettings({ pagePaddingPx: Number((e.target as HTMLInputElement).value) })}
              class="nb-slider"
            />
          </div>
        </div>

        {/* Section 4: Craft & Reading Toggles */}
        <div class="grid grid-cols-2 gap-2">
          {[
            { key: 'paragraphIndent' as const, label: '段首缩进两格', desc: '中文书刊排版' },
            { key: 'paperTexture' as const, label: '宣纸微纹理', desc: '内联零体积质感' },
            { key: 'highlightDialogue' as const, label: '对话引号着色', desc: '“台词”淡雅区分' },
            { key: 'focusParagraphMode' as const, label: '聚光段落聚焦', desc: '点击当前段聚光' },
          ].map((item) => {
            const on = cfg[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => updateSettings({ [item.key]: !on })}
                class="flex items-center justify-between rounded-2xl border px-3 py-2.5 text-left transition-colors"
                style={{
                  backgroundColor: on ? 'var(--nb-accent-soft)' : 'var(--nb-bg)',
                  borderColor: on ? 'var(--nb-accent)' : 'var(--nb-border)',
                }}
              >
                <div>
                  <div class="text-[12.5px] font-semibold">{item.label}</div>
                  <div class="text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                    {item.desc}
                  </div>
                </div>
                <span
                  class="flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors"
                  style={{ backgroundColor: on ? 'var(--nb-accent)' : 'var(--nb-border-strong)' }}
                >
                  <span
                    class="h-4 w-4 rounded-full bg-white transition-transform"
                    style={{ transform: on ? 'translateX(16px)' : 'translateX(0)' }}
                  />
                </span>
              </button>
            );
          })}
        </div>

        {/* Zen Pure Read Mode CTA */}
        <button
          type="button"
          onClick={() => {
            updateSettings({ zenReadMode: !cfg.zenReadMode });
            typographySheetOpen.value = false;
          }}
          class="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-[13px] font-bold transition-transform active:scale-[0.99]"
          style={{
            backgroundColor: cfg.zenReadMode ? 'var(--nb-surface-2)' : 'var(--nb-accent)',
            color: cfg.zenReadMode ? 'var(--nb-text)' : 'var(--nb-accent-fg)',
          }}
        >
          <Sparkles size={15} />
          <span>{cfg.zenReadMode ? '退出纯读 Zen 模式' : '进入纯读 Zen 模式（隐藏全部工具栏与导演框）'}</span>
        </button>
      </div>
    </div>
  );
}
