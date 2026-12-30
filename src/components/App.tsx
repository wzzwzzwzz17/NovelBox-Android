// ============================================================================
// NovelBox Root Shell — App.tsx
// Top Editorial Bar + Manuscript Canvas + Director Composer + All Drawers/Modals
// + PIN / Biometric Privacy Gate + Realistic Boss Key Disguise + Toast Stack
// ============================================================================

import { useEffect, useState } from 'preact/hooks';
import {
  BookDown,
  BookMarked,
  Bug,
  Delete,
  FileText,
  Fingerprint,
  Lock,
  Menu,
  Settings,
  Sparkles,
  Type,
} from 'lucide-preact';
import { PlatformBridge } from '../platform/bridge';
import { THEME_META } from '../store/templates';
import {
  activeBook,
  activeChapter,
  exportModalOpen,
  hydrateVault,
  hydrated,
  isLocked,
  lastL1OocIssues,
  leftDrawerOpen,
  pendingDeltaCount,
  pushToast,
  rightDrawerOpen,
  settings,
  settingsModalOpen,
  settingsTab,
  toasts,
  toggleBossKey,
  typographySheetOpen,
  updateSettings,
  verifyPrivacyPin,
} from '../store/appStore';
import { ManuscriptStream } from './ManuscriptStream';
import { DirectorComposer } from './DirectorComposer';
import { TypographySheet } from './TypographySheet';
import { ChapterDrawer } from './ChapterDrawer';
import { StoryBibleDrawer } from './StoryBibleDrawer';
import { ExportModal } from './ExportModal';
import { SettingsModal } from './SettingsModal';

function PrivacyLockOverlay() {
  const [pin, setPin] = useState('');
  const [errorShake, setErrorShake] = useState(false);
  const [bioReady, setBioReady] = useState(false);

  useEffect(() => {
    void PlatformBridge.checkBiometricAvailable().then(setBioReady);
  }, []);

  const handleDigit = (d: string) => {
    if (pin.length >= 6) return;
    const next = pin + d;
    setPin(next);
    setErrorShake(false);
    if (next.length >= 4) {
      void verifyPrivacyPin(next).then((ok) => {
        if (ok) {
          setPin('');
        } else if (next.length === 6) {
          setErrorShake(true);
          setPin('');
        }
      });
    }
  };

  const handleManualUnlock = () => {
    if (pin.length < 4) return;
    void verifyPrivacyPin(pin).then((ok) => {
      if (ok) {
        setPin('');
      } else {
        setErrorShake(true);
        setPin('');
        pushToast('PIN 码不正确，请重试', 'error');
      }
    });
  };

  const handleBioUnlock = () => {
    void PlatformBridge.authenticateBiometric('解锁 NovelBox 加密书库').then((ok) => {
      if (ok) {
        isLocked.value = false;
      }
    });
  };

  return (
    <div
      class="fixed inset-0 z-[90] flex flex-col items-center justify-center px-6 safe-top safe-bottom"
      style={{ backgroundColor: 'var(--nb-bg)', color: 'var(--nb-text)' }}
    >
      <div
        class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
        style={{ backgroundColor: 'var(--nb-accent-soft)', color: 'var(--nb-accent)' }}
      >
        <Lock size={26} />
      </div>
      <h1 class="text-[18px] font-bold">NovelBox 私密书库已锁定</h1>
      <p class="mt-1 text-[12.5px]" style={{ color: 'var(--nb-text-muted)' }}>
        {errorShake ? 'PIN 码有误，请重新输入' : '请输入 4~6 位数字 PIN 码或使用指纹解锁'}
      </p>

      {/* PIN Dots */}
      <div class="my-6 flex items-center gap-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            class="h-3.5 w-3.5 rounded-full border transition-all"
            style={{
              backgroundColor: i < pin.length ? 'var(--nb-accent)' : 'transparent',
              borderColor: errorShake ? 'var(--nb-danger)' : 'var(--nb-border-strong)',
            }}
          />
        ))}
      </div>

      {/* Numeric Keypad */}
      <div class="grid w-full max-w-[268px] grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => handleDigit(d)}
            class="flex h-14 items-center justify-center rounded-2xl border text-[20px] font-semibold transition-transform active:scale-95"
            style={{
              backgroundColor: 'var(--nb-surface)',
              borderColor: 'var(--nb-border)',
            }}
          >
            {d}
          </button>
        ))}

        <button
          type="button"
          onClick={handleBioUnlock}
          disabled={!bioReady}
          class="flex h-14 items-center justify-center rounded-2xl border disabled:opacity-30"
          style={{
            backgroundColor: 'var(--nb-surface)',
            borderColor: 'var(--nb-border)',
            color: 'var(--nb-accent)',
          }}
          title="指纹验证"
        >
          <Fingerprint size={22} />
        </button>

        <button
          type="button"
          onClick={() => handleDigit('0')}
          class="flex h-14 items-center justify-center rounded-2xl border text-[20px] font-semibold transition-transform active:scale-95"
          style={{
            backgroundColor: 'var(--nb-surface)',
            borderColor: 'var(--nb-border)',
          }}
        >
          0
        </button>

        <button
          type="button"
          onClick={() => setPin((p) => p.slice(0, -1))}
          class="flex h-14 items-center justify-center rounded-2xl border"
          style={{
            backgroundColor: 'var(--nb-surface)',
            borderColor: 'var(--nb-border)',
            color: 'var(--nb-text-muted)',
          }}
          title="退格"
        >
          <Delete size={20} />
        </button>
      </div>

      {pin.length >= 4 && (
        <button
          type="button"
          onClick={handleManualUnlock}
          class="mt-5 rounded-2xl px-8 py-2.5 text-[13.5px] font-bold"
          style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
        >
          确认解锁
        </button>
      )}
    </div>
  );
}

function BossKeyDisguiseOverlay() {
  return (
    <div
      class="fixed inset-0 z-[85] flex flex-col overflow-y-auto bg-[#F8FAFC] text-[#1E293B] safe-top safe-bottom"
      style={{ fontFamily: 'system-ui, -apple-system, "PingFang SC", sans-serif' }}
    >
      {/* Corporate Document Top Bar */}
      <div
        class="flex items-center justify-between border-b border-[#E2E8F0] bg-white px-4 py-3"
        onDblClick={() => toggleBossKey()}
      >
        <div class="flex items-center gap-2">
          <div class="flex h-7 w-7 items-center justify-center rounded-md bg-[#2563EB] text-xs font-bold text-white">
            W
          </div>
          <div>
            <div class="text-[13.5px] font-semibold">Q4 供应链履约系统优化 · 第14次研发周会纪要</div>
            <div class="text-[10.5px] text-[#64748B]">云文档 · 已自动同步 · 仅内部可见</div>
          </div>
        </div>
        <span class="rounded bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-medium text-[#2563EB]">
          已归档
        </span>
      </div>

      {/* Realistic Work Meeting Notes Content */}
      <div class="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-5 text-[13.5px] leading-relaxed">
        <div class="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-white p-3 text-[12px]">
          <div>
            <span class="text-[#64748B]">会议时间：</span>周四 14:30 - 15:45
          </div>
          <div>
            <span class="text-[#64748B]">主持人：</span>周明（基础架构组）
          </div>
          <div>
            <span class="text-[#64748B]">参会团队：</span>仓储履约 / 结算中台 / QA
          </div>
          <div>
            <span class="text-[#64748B]">文档状态：</span>待各组确认 Action Items
          </div>
        </div>

        <section class="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <h2 class="text-[14.5px] font-bold text-[#0F172A]">一、本周核心指标复盘</h2>
          <ul class="mt-2 list-disc space-y-1.5 pl-5 text-[#334155]">
            <li>华东主仓高峰期库存扣减 P99 延迟由 148ms 降至 <strong>82ms</strong>，达成季度 SLA 目标。</li>
            <li>对账异步任务堆积告警本周触发 1 次，原因为批次锁粒度偏大，已拆分为按商户分片执行。</li>
            <li>灰度环境已完成 15% 流量切换，错误率维持在 0.002% 以下，计划下周二全量放开。</li>
          </ul>
        </section>

        <section class="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <h2 class="text-[14.5px] font-bold text-[#0F172A]">二、下周行动项跟进表</h2>
          <div class="mt-2.5 overflow-x-auto">
            <table class="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr class="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                  <th class="p-2">事项</th>
                  <th class="p-2">负责人</th>
                  <th class="p-2">截止日期</th>
                  <th class="p-2">当前进度</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#F1F5F9]">
                <tr>
                  <td class="p-2">冷热数据归档索引压缩验证</td>
                  <td class="p-2">陈工</td>
                  <td class="p-2">下周三</td>
                  <td class="p-2 text-[#16A34A]">进行中 75%</td>
                </tr>
                <tr>
                  <td class="p-2">跨仓调拨幂等重试补全单测</td>
                  <td class="p-2">林琳</td>
                  <td class="p-2">下周四</td>
                  <td class="p-2 text-[#2563EB]">评审中</td>
                </tr>
                <tr>
                  <td class="p-2">大促前全链路压测脚本校准</td>
                  <td class="p-2">王涛</td>
                  <td class="p-2">下周五</td>
                  <td class="p-2 text-[#D97706]">待排期</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <h2 class="text-[14.5px] font-bold text-[#0F172A]">三、风险与跨组依赖</h2>
          <p class="mt-2 text-[#334155]">
            三方物流回调接口将于月底升级 TLS 1.3 证书链，需提前一周完成网关白名单与回退预案演练，确保高峰期运单回传不丢单。
          </p>
        </section>
      </div>

      {/* Discreet Tap-to-Restore Version Footer */}
      <footer class="border-t border-[#E2E8F0] bg-white px-4 py-2.5 text-center text-[11px] text-[#94A3B8]">
        <button
          type="button"
          onClick={() => toggleBossKey()}
          class="cursor-pointer rounded px-2 py-1 hover:text-[#64748B]"
          title="恢复工作台"
        >
          WorkNote Enterprise · DocHub v2.4.1 (点击恢复)
        </button>
      </footer>
    </div>
  );
}

export function App() {
  const cfg = settings.value;
  const book = activeBook.value;
  const chapter = activeChapter.value;
  const isReady = hydrated.value;
  const locked = isLocked.value;
  const toastList = toasts.value;
  const oocBadgeCount = lastL1OocIssues.value.length + pendingDeltaCount.value;

  // Hydrate encrypted vault on first mount
  useEffect(() => {
    void hydrateVault();
  }, []);

  // Sync theme, font, typography CSS vars & mobile status-bar theme-color
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = cfg.theme;
    root.dataset.font = cfg.font;
    root.style.setProperty('--nb-prose-size', `${cfg.fontSizePx}px`);
    root.style.setProperty('--nb-prose-line-height', String(cfg.lineHeight));
    root.style.setProperty('--nb-prose-para-gap', `${cfg.paragraphSpacingPx}px`);
    root.style.setProperty('--nb-prose-padding-x', `${cfg.pagePaddingPx}px`);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    const matched = THEME_META.find((t) => t.id === cfg.theme);
    if (metaTheme && matched) {
      metaTheme.setAttribute('content', matched.themeColor);
    }
  }, [
    cfg.theme,
    cfg.font,
    cfg.fontSizePx,
    cfg.lineHeight,
    cfg.paragraphSpacingPx,
    cfg.pagePaddingPx,
  ]);

  if (!isReady) {
    return (
      <div
        class="flex h-full w-full flex-col items-center justify-center gap-2"
        style={{ backgroundColor: 'var(--nb-bg)', color: 'var(--nb-text-muted)' }}
      >
        <Sparkles size={24} style={{ color: 'var(--nb-accent)' }} />
        <div class="text-[13px] font-medium">正在解密本地创作金库…</div>
      </div>
    );
  }

  return (
    <div
      class={`relative flex h-full w-full flex-col overflow-hidden ${cfg.paperTexture ? 'paper-texture' : ''}`}
      style={{ backgroundColor: 'var(--nb-bg)', color: 'var(--nb-text)' }}
    >
      {/* Top Editorial Bar (Hidden in Zen Pure-Read Mode) */}
      {!cfg.zenReadMode && (
        <header
          class="relative z-30 border-b safe-top backdrop-blur-md"
          style={{
            backgroundColor: 'var(--nb-bar)',
            borderColor: 'var(--nb-border)',
          }}
        >
          <div class="flex h-[52px] items-center justify-between gap-1.5 px-2.5">
            {/* Left: Drawer Trigger + Book/Chapter Title (Double-Tap = Boss Key!) */}
            <div class="flex min-w-0 flex-1 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  leftDrawerOpen.value = true;
                }}
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors active:scale-95"
                style={{ color: 'var(--nb-text)' }}
                title="目录与全文检索"
              >
                <Menu size={20} />
              </button>

              <div
                class="min-w-0 flex-1 cursor-pointer select-none"
                onDblClick={() => toggleBossKey()}
                title="双击快速切换老板键伪装"
              >
                <div class="flex items-center gap-1.5">
                  <span
                    class="truncate text-[14.5px] font-bold leading-tight"
                    style={{ fontFamily: 'var(--nb-font-prose)' }}
                  >
                    {book?.title ?? 'NovelBox'}
                  </span>
                  {cfg.demoMockMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        settingsTab.value = 'providers';
                        settingsModalOpen.value = true;
                      }}
                      class="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                      style={{
                        backgroundColor: 'var(--nb-soft-bg)',
                        color: 'var(--nb-soft-fg)',
                        border: '1px solid var(--nb-soft-border)',
                      }}
                      title="当前为离线仿真演示模式，点击配置真实 API Key"
                    >
                      演练
                    </button>
                  )}
                </div>
                <div
                  class="truncate text-[11px] leading-tight"
                  style={{ color: 'var(--nb-text-faint)' }}
                >
                  {chapter?.title ?? '未选择章节'}
                </div>
              </div>
            </div>

            {/* Right: Compact Commercial Action Cluster */}
            <div class="flex shrink-0 items-center gap-0.5">
              {/* View Mode Switch (Manuscript vs Debug X-Ray) */}
              <button
                type="button"
                onClick={() =>
                  updateSettings({
                    viewMode: cfg.viewMode === 'manuscript' ? 'debug' : 'manuscript',
                  })
                }
                class="flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor:
                    cfg.viewMode === 'debug' ? 'var(--nb-hard-bg)' : 'var(--nb-surface-2)',
                  color: cfg.viewMode === 'debug' ? 'var(--nb-hard-fg)' : 'var(--nb-text-muted)',
                }}
                title={cfg.viewMode === 'debug' ? '切换回纯净书稿视图' : '切换至调试透视视图（查看思维链/4层Prompt/缓存）'}
              >
                {cfg.viewMode === 'debug' ? <Bug size={13} /> : <FileText size={13} />}
                <span class="hidden xs:inline sm:inline">
                  {cfg.viewMode === 'debug' ? '透视' : '书稿'}
                </span>
              </button>

              {/* Typography & 8 Themes Sheet */}
              <button
                type="button"
                onClick={() => {
                  typographySheetOpen.value = true;
                }}
                class="flex h-9 w-9 items-center justify-center rounded-xl transition-transform active:scale-95"
                style={{ color: 'var(--nb-text)' }}
                title="排版字体与 8 套主题"
              >
                <Type size={18} />
              </button>

              {/* Story Bible & Anti-OOC Drawer */}
              <button
                type="button"
                onClick={() => {
                  rightDrawerOpen.value = true;
                }}
                class="relative flex h-9 w-9 items-center justify-center rounded-xl transition-transform active:scale-95"
                style={{ color: 'var(--nb-text)' }}
                title="剧情圣经 · 角色 · 世界书 · 防OOC"
              >
                <BookMarked size={18} />
                {oocBadgeCount > 0 && (
                  <span
                    class="absolute top-1.5 right-1.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
                    style={{ backgroundColor: 'var(--nb-danger)' }}
                  >
                    {oocBadgeCount}
                  </span>
                )}
              </button>

              {/* Pure Export Modal */}
              <button
                type="button"
                onClick={() => {
                  exportModalOpen.value = true;
                }}
                class="flex h-9 w-9 items-center justify-center rounded-xl transition-transform active:scale-95"
                style={{ color: 'var(--nb-text)' }}
                title="一键纯净导出 (TXT / MD / EPUB)"
              >
                <BookDown size={18} />
              </button>

              {/* Settings Center */}
              <button
                type="button"
                onClick={() => {
                  settingsModalOpen.value = true;
                }}
                class="flex h-9 w-9 items-center justify-center rounded-xl transition-transform active:scale-95"
                style={{ color: 'var(--nb-text)' }}
                title="API / 采样 / 隐私与运行设置"
              >
                <Settings size={18} />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Primary Zero-Bubble Book Manuscript Stream */}
      <ManuscriptStream />

      {/* Bottom CodeMirror 6 Director Composer (Hidden in Zen Pure-Read Mode) */}
      {!cfg.zenReadMode && <DirectorComposer />}

      {/* Drawers & Modals */}
      <ChapterDrawer />
      <StoryBibleDrawer />
      <TypographySheet />
      <ExportModal />
      <SettingsModal />

      {/* Floating Toast Stack */}
      {toastList.length > 0 && (
        <div class="pointer-events-none fixed top-16 left-1/2 z-[75] flex w-[90vw] max-w-sm -translate-x-1/2 flex-col items-center gap-1.5">
          {toastList.map((t) => (
            <div
              key={t.id}
              class="rounded-full border px-3.5 py-1.5 text-[12px] font-semibold backdrop-blur-md nb-anim-sheet"
              style={{
                backgroundColor:
                  t.kind === 'error'
                    ? 'var(--nb-danger)'
                    : t.kind === 'success'
                      ? 'var(--nb-success)'
                      : t.kind === 'warn'
                        ? 'var(--nb-warn)'
                        : 'var(--nb-surface)',
                color: t.kind === 'info' ? 'var(--nb-text)' : '#FFFFFF',
                borderColor: t.kind === 'info' ? 'var(--nb-border-strong)' : 'transparent',
                boxShadow: 'var(--nb-shadow)',
              }}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}

      {/* Boss Key Realistic Work Disguise Overlay */}
      {cfg.bossKeyMode && <BossKeyDisguiseOverlay />}

      {/* Privacy PIN & Biometric Lock Screen */}
      {locked && <PrivacyLockOverlay />}
    </div>
  );
}
