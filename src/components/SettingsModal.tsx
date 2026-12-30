// ============================================================================
// NovelBox SettingsModal — 4-Tab Commercial Flagship Settings Center
// Tab 1: API & Explicit Fallback Routing + Keystore Encrypted Keys + Demo Mode
// Tab 2: Literary Sampling (DRY / XTC / Min-P + Capability Matrix) & ST Importer
// Tab 3: Word-Count Engine, Auto-Continue, TPH Calibration & Sidecar Memory
// Tab 4: Privacy PIN Lock, Android Biometric, Boss Key & SQLCipher Diagnostics
// ============================================================================

import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Cpu,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-preact';
import type {
  BackendKind,
  ProviderProfile,
  TokenizerFamily,
} from '../core/schema';
import {
  importSillyTavernPresetAllowlist,
  PROVIDER_CAPABILITIES,
  type ConnectionTestResult,
  type StImportResult,
} from '../core/llmClient';
import { PlatformBridge } from '../platform/bridge';
import {
  BACKEND_LABELS,
  createDefaultTphCalibration,
  createProfileFromTemplate,
  getSuggestedModelsForBackend,
  PROVIDER_TEMPLATES,
} from '../store/templates';
import {
  activeBook,
  deleteProviderProfile,
  disablePrivacyPin,
  fetchProviderModelsLive,
  primaryProvider,
  pushToast,
  saveProviderApiKey,
  setPrivacyPin,
  settings,
  settingsModalOpen,
  settingsTab,
  testProviderConnectionLive,
  toggleBossKey,
  updateActiveBook,
  updateSettings,
  upsertProviderProfile,
  type SettingsTab,
} from '../store/appStore';

export function SettingsModal() {
  if (!settingsModalOpen.value) return null;

  const cfg = settings.value;
  const tab = settingsTab.value;
  const book = activeBook.value;
  const activeProf = primaryProvider.value;

  // Tab 1 states
  const [showTplPicker, setShowTplPicker] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [testingProfileId, setTestingProfileId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ConnectionTestResult>>({});
  const [fetchingModelsId, setFetchingModelsId] = useState<string | null>(null);
  const [fetchedModelsMap, setFetchedModelsMap] = useState<Record<string, string[]>>({});

  const handleTestConnection = async (profileId: string, draftKey?: string) => {
    setTestingProfileId(profileId);
    const res = await testProviderConnectionLive(profileId, draftKey);
    setTestingProfileId(null);
    setTestResults((m) => ({ ...m, [profileId]: res }));
    if (res.ok) {
      if (cfg.demoMockMode) {
        updateSettings({ demoMockMode: false });
      }
      pushToast(`连接成功（${res.latencyMs}ms）· 回复：${res.replyPreview ?? 'OK'}`, 'success');
    } else {
      pushToast(`连接失败：${res.error ?? '未知错误'}`, 'error', 4500);
    }
  };

  const handleFetchModels = async (profileId: string, draftKey?: string) => {
    setFetchingModelsId(profileId);
    const res = await fetchProviderModelsLive(profileId, draftKey);
    setFetchingModelsId(null);
    if (res.ok) {
      setFetchedModelsMap((m) => ({ ...m, [profileId]: res.models }));
      pushToast(`已从接口拉取 ${res.models.length} 个最新可用模型`, 'success');
    } else {
      pushToast(res.error ?? '拉取模型列表失败', 'warn', 4000);
    }
  };

  // Tab 2 ST Importer states
  const [stJsonInput, setStJsonInput] = useState('');
  const [stResult, setStResult] = useState<StImportResult | null>(null);
  const stFileRef = useRef<HTMLInputElement | null>(null);

  // Tab 4 Privacy & Runtime states
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState<boolean>(false);
  const [runtimeInfo, setRuntimeInfo] = useState<{
    platform: string;
    sqlcipherVersion: string;
    fts5Enabled: boolean;
    keystoreEncrypted: boolean;
    appVersion: string;
  } | null>(null);

  useEffect(() => {
    void PlatformBridge.getRuntimeInfo().then(setRuntimeInfo);
    void PlatformBridge.checkBiometricAvailable().then(setBiometricAvailable);
  }, []);

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'providers', label: 'API与路由' },
    { id: 'sampling', label: '采样与预设' },
    { id: 'memory', label: '控字与记忆' },
    { id: 'privacy', label: '隐私与运行' },
  ];

  const editingProfile = cfg.providers.find((p) => p.id === editingProfileId) ?? null;

  const updatePrimarySampling = (patch: Partial<ProviderProfile['sampling']>) => {
    if (!activeProf) return;
    upsertProviderProfile({
      ...activeProf,
      sampling: { ...activeProf.sampling, ...patch },
    });
  };

  const handleStParse = (raw: string) => {
    setStJsonInput(raw);
    if (!raw.trim()) {
      setStResult(null);
      return;
    }
    setStResult(importSillyTavernPresetAllowlist(raw));
  };

  const handleApplyStPreset = () => {
    if (!stResult || !stResult.ok) return;
    if (activeProf && Object.keys(stResult.sampling).length > 0) {
      upsertProviderProfile({
        ...activeProf,
        sampling: { ...activeProf.sampling, ...stResult.sampling },
      });
    }
    if (stResult.stylePresetPrompt.trim() && book) {
      updateActiveBook((b) => ({
        ...b,
        stylePresetPrompt: stResult.stylePresetPrompt,
      }));
    }
    pushToast('已安全应用白名单采样参数与文学文风预设', 'success');
  };

  const handleSavePin = async () => {
    if (!/^\d{4,6}$/.test(pinDraft)) {
      pushToast('请输入 4~6 位纯数字 PIN 码', 'warn');
      return;
    }
    if (pinDraft !== pinConfirm) {
      pushToast('两次输入的 PIN 码不一致', 'error');
      return;
    }
    await setPrivacyPin(pinDraft);
    setPinDraft('');
    setPinConfirm('');
  };

  const cap = activeProf ? PROVIDER_CAPABILITIES[activeProf.backend] : null;

  return (
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 nb-anim-fade"
      onClick={() => {
        settingsModalOpen.value = false;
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
          class="border-b px-4 pt-3.5 pb-2.5"
          style={{ borderColor: 'var(--nb-border)' }}
        >
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <Settings size={18} style={{ color: 'var(--nb-accent)' }} />
              <h2 class="text-[15.5px] font-bold">NovelBox 创作引擎与隐私设置</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                settingsModalOpen.value = false;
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
                    settingsTab.value = t.id;
                  }}
                  class="rounded-lg py-1.5 text-[11.5px] font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--nb-surface)' : 'transparent',
                    color: active ? 'var(--nb-accent)' : 'var(--nb-text-muted)',
                    boxShadow: active ? '0 1px 4px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div class="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-[12.5px]">
          {/* ==================== TAB 1: API & FALLBACK ROUTING ==================== */}
          {tab === 'providers' && (
            <>
              {/* Demo Mock Mode Card */}
              <div
                class="flex items-center justify-between gap-3 rounded-2xl border p-3.5"
                style={{
                  backgroundColor: cfg.demoMockMode ? 'var(--nb-soft-bg)' : 'var(--nb-bg)',
                  borderColor: cfg.demoMockMode ? 'var(--nb-soft-border)' : 'var(--nb-border)',
                }}
              >
                <div>
                  <div class="flex items-center gap-1.5 font-bold" style={{ color: cfg.demoMockMode ? 'var(--nb-soft-fg)' : 'var(--nb-text)' }}>
                    <Sparkles size={14} />
                    <span>离线高仿真演示模式</span>
                  </div>
                  <p class="mt-0.5 text-[11.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                    无需 API Key 即可真切体验流式吐字、&lt;think&gt; 折叠、自动续写闭环与局部 Diff。填好真实 Key 后关闭即可直连。
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={cfg.demoMockMode}
                  onChange={(e) =>
                    updateSettings({ demoMockMode: (e.target as HTMLInputElement).checked })
                  }
                  class="h-5 w-5 shrink-0"
                />
              </div>

              {/* Providers Header */}
              <div class="flex items-center justify-between">
                <span class="font-bold">BYOK 模型与服务商档案 ({cfg.providers.length})</span>
                <button
                  type="button"
                  onClick={() => setShowTplPicker((v) => !v)}
                  class="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                  style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                >
                  <Plus size={12} />
                  <span>添加主流服务商</span>
                </button>
              </div>

              {/* 10 Mainstream Provider Templates Grid */}
              {showTplPicker && (
                <div
                  class="grid grid-cols-2 gap-1.5 rounded-2xl border p-2.5 nb-anim-fade"
                  style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-accent)' }}
                >
                  {PROVIDER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.key}
                      type="button"
                      onClick={() => {
                        const created = createProfileFromTemplate(tpl.key);
                        upsertProviderProfile(created);
                        setEditingProfileId(created.id);
                        setApiKeyDraft('');
                        setShowTplPicker(false);
                        pushToast(`已添加「${created.name}」，请填入 API Key 或局域网地址`, 'info');
                      }}
                      class="rounded-xl border p-2 text-left transition-colors"
                      style={{
                        backgroundColor: 'var(--nb-surface)',
                        borderColor: 'var(--nb-border)',
                      }}
                    >
                      <div class="flex items-center justify-between gap-1">
                        <span class="text-[12px] font-bold">{tpl.label}</span>
                      </div>
                      <div class="mt-0.5 text-[10px]" style={{ color: 'var(--nb-accent)' }}>
                        {tpl.badge}
                      </div>
                      <div class="mt-0.5 line-clamp-2 text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                        {tpl.description}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Provider Profile List */}
              <div class="space-y-2">
                {cfg.providers.map((prof) => {
                  const isPrimary = cfg.routing.primaryProfileId === prof.id;
                  const isExpanded = editingProfileId === prof.id;
                  return (
                    <div
                      key={prof.id}
                      class="rounded-2xl border overflow-hidden"
                      style={{
                        backgroundColor: 'var(--nb-bg)',
                        borderColor: isPrimary ? 'var(--nb-accent)' : 'var(--nb-border)',
                      }}
                    >
                      <div class="flex items-center justify-between gap-2 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProfileId(isExpanded ? null : prof.id);
                            setApiKeyDraft('');
                          }}
                          class="min-w-0 flex-1 text-left"
                        >
                          <div class="flex items-center gap-1.5">
                            <span class="truncate font-bold">{prof.name}</span>
                            {isPrimary && (
                              <span
                                class="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
                                style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                              >
                                主力
                              </span>
                            )}
                            {prof.isLocalFree && (
                              <span
                                class="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                                style={{ backgroundColor: 'var(--nb-success-bg)', color: 'var(--nb-success)' }}
                              >
                                本地免费
                              </span>
                            )}
                          </div>
                          <div class="mt-0.5 truncate text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                            {BACKEND_LABELS[prof.backend]} · {prof.model} ·{' '}
                            {prof.isLocalFree
                              ? '免 Key'
                              : prof.hasApiKey
                                ? '✓ Keystore 已加密'
                                : '未填 Key'}
                          </div>
                        </button>

                        <div class="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={testingProfileId === prof.id}
                            onClick={() =>
                              void handleTestConnection(
                                prof.id,
                                isExpanded ? apiKeyDraft : undefined,
                              )
                            }
                            class="flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
                            style={{
                              backgroundColor: testResults[prof.id]?.ok
                                ? 'var(--nb-success-bg)'
                                : testResults[prof.id]
                                  ? 'var(--nb-danger-bg)'
                                  : 'var(--nb-surface)',
                              borderColor: testResults[prof.id]?.ok
                                ? 'var(--nb-success)'
                                : testResults[prof.id]
                                  ? 'var(--nb-danger)'
                                  : 'var(--nb-border-strong)',
                              color: testResults[prof.id]?.ok
                                ? 'var(--nb-success)'
                                : testResults[prof.id]
                                  ? 'var(--nb-danger)'
                                  : 'var(--nb-text-muted)',
                            }}
                            title="发送真实最小请求测试 API 连通性"
                          >
                            <Wifi size={11} />
                            <span>
                              {testingProfileId === prof.id
                                ? '检测中'
                                : testResults[prof.id]?.ok
                                  ? `${testResults[prof.id].latencyMs}ms`
                                  : '测连接'}
                            </span>
                          </button>
                          {!isPrimary && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSettings({
                                  routing: { ...cfg.routing, primaryProfileId: prof.id },
                                })
                              }
                              class="rounded-lg px-2 py-1 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text-muted)' }}
                            >
                              设为主力
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void deleteProviderProfile(prof.id)}
                            class="rounded p-1.5"
                            style={{ color: 'var(--nb-danger)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Connection Test Result Banner */}
                      {testResults[prof.id] && (
                        <div
                          class="border-t px-3 py-1.5 text-[11px]"
                          style={{
                            borderColor: 'var(--nb-border)',
                            backgroundColor: testResults[prof.id].ok
                              ? 'var(--nb-success-bg)'
                              : 'var(--nb-danger-bg)',
                            color: testResults[prof.id].ok
                              ? 'var(--nb-success)'
                              : 'var(--nb-danger)',
                          }}
                        >
                          {testResults[prof.id].ok
                            ? `✓ 连接成功 · 延迟 ${testResults[prof.id].latencyMs}ms · 响应预览：${testResults[prof.id].replyPreview}`
                            : `✕ 连接失败（${testResults[prof.id].latencyMs}ms）：${testResults[prof.id].error}`}
                        </div>
                      )}

                      {/* Expanded Profile Editor */}
                      {isExpanded && editingProfile && (
                        <div
                          class="space-y-2.5 border-t px-3 py-3 text-[12px]"
                          style={{ borderColor: 'var(--nb-border)' }}
                        >
                          <div class="grid grid-cols-2 gap-2">
                            <div>
                              <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>显示名称</label>
                              <input
                                type="text"
                                value={editingProfile.name}
                                onInput={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    name: (e.target as HTMLInputElement).value,
                                  })
                                }
                                class="mt-0.5 w-full rounded-lg border px-2 py-1.5 outline-none"
                                style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                              />
                            </div>
                            <div>
                              <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>后端协议</label>
                              <select
                                value={editingProfile.backend}
                                onChange={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    backend: (e.target as HTMLSelectElement).value as BackendKind,
                                  })
                                }
                                class="mt-0.5 w-full rounded-lg border px-2 py-1.5"
                                style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                              >
                                {(Object.keys(BACKEND_LABELS) as BackendKind[]).map((bk) => (
                                  <option key={bk} value={bk}>
                                    {BACKEND_LABELS[bk]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div>
                            <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>API Base URL</label>
                            <input
                              type="text"
                              value={editingProfile.baseUrl}
                              onInput={(e) =>
                                upsertProviderProfile({
                                  ...editingProfile,
                                  baseUrl: (e.target as HTMLInputElement).value,
                                })
                              }
                              class="mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-[11.5px] outline-none"
                              style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                            />
                          </div>

                          <div class="grid grid-cols-2 gap-2">
                            <div>
                              <div class="flex items-center justify-between">
                                <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>Model ID（可手填任意最新模型）</label>
                                <button
                                  type="button"
                                  disabled={fetchingModelsId === editingProfile.id}
                                  onClick={() =>
                                    void handleFetchModels(editingProfile.id, apiKeyDraft)
                                  }
                                  class="flex items-center gap-0.5 text-[10px] font-semibold disabled:opacity-50"
                                  style={{ color: 'var(--nb-accent)' }}
                                  title="从服务商 /models 接口实时拉取最新模型"
                                >
                                  <RefreshCw
                                    size={10}
                                    class={fetchingModelsId === editingProfile.id ? 'animate-spin' : ''}
                                  />
                                  <span>{fetchingModelsId === editingProfile.id ? '拉取中' : '拉取列表'}</span>
                                </button>
                              </div>
                              <input
                                type="text"
                                value={editingProfile.model}
                                onInput={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    model: (e.target as HTMLInputElement).value,
                                  })
                                }
                                class="mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-[11.5px] outline-none"
                                style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                              />
                            </div>
                            <div>
                              <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>单次最大输出 Tokens</label>
                              <input
                                type="number"
                                value={editingProfile.maxOutputTokensCap}
                                onInput={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    maxOutputTokensCap:
                                      Number((e.target as HTMLInputElement).value) || 8192,
                                  })
                                }
                                class="mt-0.5 w-full rounded-lg border px-2 py-1.5 outline-none"
                                style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                              />
                            </div>
                          </div>

                          {/* Latest Suggested Models Quick-Pick + Live Fetched Models */}
                          {(() => {
                            const suggested = getSuggestedModelsForBackend(
                              editingProfile.backend,
                              editingProfile.baseUrl,
                            );
                            const liveList = fetchedModelsMap[editingProfile.id] ?? [];
                            return (
                              <div class="space-y-1.5">
                                {suggested.length > 0 && (
                                  <div class="flex flex-wrap items-center gap-1">
                                    <span class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>
                                      最新推荐：
                                    </span>
                                    {suggested.map((mId) => (
                                      <button
                                        key={mId}
                                        type="button"
                                        onClick={() =>
                                          upsertProviderProfile({ ...editingProfile, model: mId })
                                        }
                                        class="rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
                                        style={{
                                          backgroundColor:
                                            editingProfile.model === mId
                                              ? 'var(--nb-accent-soft)'
                                              : 'var(--nb-surface)',
                                          borderColor:
                                            editingProfile.model === mId
                                              ? 'var(--nb-accent)'
                                              : 'var(--nb-border)',
                                          color:
                                            editingProfile.model === mId
                                              ? 'var(--nb-accent)'
                                              : 'var(--nb-text-muted)',
                                        }}
                                      >
                                        {mId}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {liveList.length > 0 && (
                                  <select
                                    value={liveList.includes(editingProfile.model) ? editingProfile.model : ''}
                                    onChange={(e) => {
                                      const v = (e.target as HTMLSelectElement).value;
                                      if (v) upsertProviderProfile({ ...editingProfile, model: v });
                                    }}
                                    class="w-full rounded-lg border px-2 py-1.5 font-mono text-[11px]"
                                    style={{
                                      backgroundColor: 'var(--nb-surface)',
                                      borderColor: 'var(--nb-accent)',
                                    }}
                                  >
                                    <option value="">从接口实时拉取的 {liveList.length} 个模型中选择…</option>
                                    {liveList.map((mId) => (
                                      <option key={mId} value={mId}>
                                        {mId}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            );
                          })()}

                          {/* Keystore Encrypted API Key Input */}
                          <div
                            class="rounded-xl border p-2.5"
                            style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                          >
                            <div class="mb-1 flex items-center justify-between text-[11px] font-semibold">
                              <span class="flex items-center gap-1">
                                <KeyRound size={12} style={{ color: 'var(--nb-accent)' }} />
                                <span>Android Keystore 硬件加密 API Key</span>
                              </span>
                              <span style={{ color: editingProfile.hasApiKey ? 'var(--nb-success)' : 'var(--nb-text-faint)' }}>
                                {editingProfile.hasApiKey ? '已安全写入' : '未配置'}
                              </span>
                            </div>
                            <div class="flex gap-1.5">
                              <input
                                type="password"
                                value={apiKeyDraft}
                                onInput={(e) => setApiKeyDraft((e.target as HTMLInputElement).value)}
                                placeholder="粘贴新 API Key（本地模型可留空）…"
                                class="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] outline-none"
                                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  void saveProviderApiKey(editingProfile.id, apiKeyDraft).then(() => {
                                    if (apiKeyDraft.trim() && cfg.demoMockMode) {
                                      updateSettings({ demoMockMode: false });
                                      pushToast('已自动关闭演示模式，现已直连真实 API', 'success');
                                    }
                                    setApiKeyDraft('');
                                  });
                                }}
                                class="rounded-lg px-3 py-1.5 text-[11.5px] font-bold"
                                style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                              >
                                加密保存
                              </button>
                            </div>
                          </div>

                          {/* Sanctioned Official Extras */}
                          {editingProfile.backend === 'gemini' && (
                            <div>
                              <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                                Gemini 官方安全阈值 (safetySettings)
                              </label>
                              <select
                                value={editingProfile.extras.geminiSafetyThreshold ?? 'BLOCK_ONLY_HIGH'}
                                onChange={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    extras: {
                                      ...editingProfile.extras,
                                      geminiSafetyThreshold: (e.target as HTMLSelectElement)
                                        .value as ProviderProfile['extras']['geminiSafetyThreshold'],
                                    },
                                  })
                                }
                                class="mt-0.5 w-full rounded-lg border px-2 py-1.5"
                                style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                              >
                                <option value="BLOCK_MEDIUM_AND_ABOVE">BLOCK_MEDIUM_AND_ABOVE</option>
                                <option value="BLOCK_ONLY_HIGH">BLOCK_ONLY_HIGH</option>
                                <option value="BLOCK_NONE">BLOCK_NONE</option>
                                <option value="OFF">OFF</option>
                              </select>
                            </div>
                          )}

                          {editingProfile.backend === 'mistral' && (
                            <label class="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={Boolean(editingProfile.extras.mistralSafePrompt)}
                                onChange={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    extras: {
                                      ...editingProfile.extras,
                                      mistralSafePrompt: (e.target as HTMLInputElement).checked,
                                    },
                                  })
                                }
                              />
                              <span>启用 Mistral 官方 safe_prompt</span>
                            </label>
                          )}

                          {/* Custom Extra JSON Body (100% unconstrained API extension) */}
                          <div>
                            <label class="text-[10.5px]" style={{ color: 'var(--nb-text-muted)' }}>
                              自定义扩展请求体 JSON（可选，透传任意官方/中转参数如 reasoning_effort）
                            </label>
                            <textarea
                              rows={2}
                              value={editingProfile.extras.customExtraBodyJson ?? ''}
                              onInput={(e) =>
                                upsertProviderProfile({
                                  ...editingProfile,
                                  extras: {
                                    ...editingProfile.extras,
                                    customExtraBodyJson: (e.target as HTMLTextAreaElement).value,
                                  },
                                })
                              }
                              placeholder='例如：{"reasoning_effort": "medium"}'
                              class="mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                            />
                          </div>

                          {/* Prominent Live Test Connection Action Row */}
                          <div class="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={testingProfileId === editingProfile.id}
                              onClick={() =>
                                void handleTestConnection(editingProfile.id, apiKeyDraft)
                              }
                              class="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-bold disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--nb-accent)',
                                color: 'var(--nb-accent-fg)',
                              }}
                            >
                              <Wifi size={13} />
                              <span>
                                {testingProfileId === editingProfile.id
                                  ? '正在检测真实 API 连通性…'
                                  : '检测 API 连接与模型可用性'}
                              </span>
                            </button>
                          </div>

                          <div class="flex flex-wrap gap-3 text-[11.5px]">
                            <label class="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={editingProfile.isLocalFree}
                                onChange={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    isLocalFree: (e.target as HTMLInputElement).checked,
                                  })
                                }
                              />
                              <span>免费本地自托管引擎</span>
                            </label>
                            <label class="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={editingProfile.supportsPrefill}
                                onChange={(e) =>
                                  upsertProviderProfile({
                                    ...editingProfile,
                                    supportsPrefill: (e.target as HTMLInputElement).checked,
                                  })
                                }
                              />
                              <span>支持 Assistant Prefill 续写</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Explicit Fallback Chain Orchestration */}
              <div
                class="space-y-2.5 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="font-bold">显式 Fallback 降级链与费用护栏</div>
                <p class="text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
                  当主力引擎遭遇超时、限流或拒答拦截时，零污染清空草稿并按顺序切换至备用引擎。
                </p>

                <div class="space-y-1.5">
                  {cfg.routing.fallbackProfileIds.map((fid, idx) => {
                    const p = cfg.providers.find((x) => x.id === fid);
                    if (!p) return null;
                    return (
                      <div
                        key={fid}
                        class="flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-[12px]"
                        style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                      >
                        <span>
                          #{idx + 1} 备用：{p.name}
                        </span>
                        <div class="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const arr = [...cfg.routing.fallbackProfileIds];
                              [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                              updateSettings({ routing: { ...cfg.routing, fallbackProfileIds: arr } });
                            }}
                            class="p-1 disabled:opacity-30"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === cfg.routing.fallbackProfileIds.length - 1}
                            onClick={() => {
                              const arr = [...cfg.routing.fallbackProfileIds];
                              [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                              updateSettings({ routing: { ...cfg.routing, fallbackProfileIds: arr } });
                            }}
                            class="p-1 disabled:opacity-30"
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSettings({
                                routing: {
                                  ...cfg.routing,
                                  fallbackProfileIds: cfg.routing.fallbackProfileIds.filter(
                                    (id) => id !== fid,
                                  ),
                                },
                              })
                            }
                            class="p-1"
                            style={{ color: 'var(--nb-danger)' }}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <select
                    value=""
                    onChange={(e) => {
                      const val = (e.target as HTMLSelectElement).value;
                      if (!val) return;
                      if (!cfg.routing.fallbackProfileIds.includes(val)) {
                        updateSettings({
                          routing: {
                            ...cfg.routing,
                            fallbackProfileIds: [...cfg.routing.fallbackProfileIds, val],
                          },
                        });
                      }
                    }}
                    class="w-full rounded-xl border px-2.5 py-1.5 text-[11.5px]"
                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                  >
                    <option value="">＋ 添加备用降级引擎…</option>
                    {cfg.providers
                      .filter(
                        (p) =>
                          p.id !== cfg.routing.primaryProfileId &&
                          !cfg.routing.fallbackProfileIds.includes(p.id),
                      )
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.isLocalFree ? '本地免费' : '云端付费'})
                        </option>
                      ))}
                  </select>
                </div>

                <label class="flex items-center justify-between gap-2 pt-1 text-[11.5px]">
                  <span>
                    <strong>免费本地禁切付费云端</strong>（费用防线：防本地出错静默产生云端账单）
                  </span>
                  <input
                    type="checkbox"
                    checked={!cfg.routing.allowFallbackToPaidFromLocal}
                    onChange={(e) =>
                      updateSettings({
                        routing: {
                          ...cfg.routing,
                          allowFallbackToPaidFromLocal: !(e.target as HTMLInputElement).checked,
                        },
                      })
                    }
                  />
                </label>
              </div>
            </>
          )}

          {/* ==================== TAB 2: LITERARY SAMPLING & ST IMPORTER ==================== */}
          {tab === 'sampling' && activeProf && cap && (
            <>
              <div
                class="rounded-2xl border p-3"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="flex items-center justify-between">
                  <span class="flex items-center gap-1.5 font-bold">
                    <Sliders size={14} style={{ color: 'var(--nb-accent)' }} />
                    <span>当前调优：{activeProf.name}</span>
                  </span>
                  <span class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                    能力矩阵自动防 400
                  </span>
                </div>
                <div class="mt-2 flex flex-wrap gap-1.5 text-[10.5px]">
                  {[
                    { name: 'Min-P', ok: cap.supportsMinP },
                    { name: 'DRY 中文防复读', ok: cap.supportsDry },
                    { name: 'XTC 去AI味', ok: cap.supportsXtc },
                    { name: 'Cache Control', ok: cap.supportsPromptCacheControl },
                    { name: 'Prefill 续写', ok: cap.supportsPrefill },
                  ].map((item) => (
                    <span
                      key={item.name}
                      class="rounded-md px-2 py-0.5 font-medium"
                      style={{
                        backgroundColor: item.ok ? 'var(--nb-success-bg)' : 'var(--nb-surface-2)',
                        color: item.ok ? 'var(--nb-success)' : 'var(--nb-text-faint)',
                      }}
                    >
                      {item.ok ? '✓' : '自动裁剪'} {item.name}
                    </span>
                  ))}
                </div>
              </div>

              {/* Sampling Sliders */}
              <div
                class="space-y-3.5 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div>
                  <div class="mb-1 flex justify-between">
                    <span>Temperature（创作发散度）</span>
                    <strong class="tabular-nums">{activeProf.sampling.temperature.toFixed(2)}</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={cap.maxTemperature}
                    step={0.05}
                    value={activeProf.sampling.temperature}
                    onInput={(e) =>
                      updatePrimarySampling({
                        temperature: Number((e.target as HTMLInputElement).value),
                      })
                    }
                    class="nb-slider"
                  />
                </div>

                <div>
                  <div class="mb-1 flex justify-between">
                    <span>Top-P（核采样）</span>
                    <strong class="tabular-nums">{(activeProf.sampling.top_p ?? 0.95).toFixed(2)}</strong>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.01}
                    value={activeProf.sampling.top_p ?? 0.95}
                    onInput={(e) =>
                      updatePrimarySampling({
                        top_p: Number((e.target as HTMLInputElement).value),
                      })
                    }
                    class="nb-slider"
                  />
                </div>

                <div>
                  <div class="mb-1 flex justify-between">
                    <span>Min-P（斩断低概率胡言）</span>
                    <strong class="tabular-nums">{(activeProf.sampling.min_p ?? 0.05).toFixed(2)}</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.3}
                    step={0.01}
                    value={activeProf.sampling.min_p ?? 0.05}
                    onInput={(e) =>
                      updatePrimarySampling({
                        min_p: Number((e.target as HTMLInputElement).value),
                      })
                    }
                    class="nb-slider"
                  />
                </div>

                <div>
                  <div class="mb-1 flex justify-between">
                    <span>DRY Multiplier（中文 n-gram 防复读，内置 CJK 断句保护）</span>
                    <strong class="tabular-nums">{(activeProf.sampling.dry_multiplier ?? 0).toFixed(2)}</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={activeProf.sampling.dry_multiplier ?? 0}
                    onInput={(e) =>
                      updatePrimarySampling({
                        dry_multiplier: Number((e.target as HTMLInputElement).value),
                      })
                    }
                    class="nb-slider"
                  />
                </div>

                <div>
                  <div class="mb-1 flex justify-between">
                    <span>XTC Probability（抑制套话 · 去 AI 味）</span>
                    <strong class="tabular-nums">{(activeProf.sampling.xtc_probability ?? 0).toFixed(2)}</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.5}
                    step={0.02}
                    value={activeProf.sampling.xtc_probability ?? 0}
                    onInput={(e) =>
                      updatePrimarySampling({
                        xtc_probability: Number((e.target as HTMLInputElement).value),
                        xtc_threshold: activeProf.sampling.xtc_threshold ?? 0.1,
                      })
                    }
                    class="nb-slider"
                  />
                </div>
              </div>

              {/* SillyTavern Allowlist JSON Importer */}
              <div
                class="space-y-2.5 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-1.5 font-bold">
                    <ShieldCheck size={15} style={{ color: 'var(--nb-success)' }} />
                    <span>SillyTavern 预设安全白名单导入</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => stFileRef.current?.click()}
                    class="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--nb-accent-soft)', color: 'var(--nb-accent)' }}
                  >
                    <Upload size={11} />
                    <span>选择 JSON</span>
                  </button>
                  <input
                    ref={stFileRef}
                    type="file"
                    accept=".json"
                    class="hidden"
                    onChange={(e) => {
                      const f = (e.target as HTMLInputElement).files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') handleStParse(reader.result);
                      };
                      reader.readAsText(f);
                    }}
                  />
                </div>
                <p class="text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
                  仅提取白名单文学采样参数与纯净文风指令，自动清洗旧版宏并拦截越狱/脚本注入，生成透明审计报告。
                </p>

                <textarea
                  rows={3}
                  value={stJsonInput}
                  onInput={(e) => handleStParse((e.target as HTMLTextAreaElement).value)}
                  placeholder='粘贴 SillyTavern 预设 JSON，例如：{"temperature":1.05,"dry_multiplier":0.8,"system_prompt":"文风克制凝练…"}'
                  class="w-full rounded-xl border p-2 font-mono text-[11px] outline-none"
                  style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                />

                {stResult && (
                  <div
                    class="space-y-1.5 rounded-xl border p-2.5 text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--nb-surface)',
                      borderColor: stResult.ok ? 'var(--nb-success)' : 'var(--nb-danger)',
                    }}
                  >
                    {!stResult.ok ? (
                      <div style={{ color: 'var(--nb-danger)' }}>{stResult.error}</div>
                    ) : (
                      <>
                        <div class="font-bold" style={{ color: 'var(--nb-success)' }}>
                          安全审计通过 · 可导入 {stResult.audit.importedFields.length} 项
                        </div>
                        {stResult.audit.importedFields.length > 0 && (
                          <div style={{ color: 'var(--nb-text-muted)' }}>
                            已提取：{stResult.audit.importedFields.join('，')}
                          </div>
                        )}
                        {stResult.audit.sanitizedMacroCount > 0 && (
                          <div style={{ color: 'var(--nb-warn)' }}>
                            已清洗旧版宏变量：{stResult.audit.sanitizedMacroCount} 处
                          </div>
                        )}
                        {stResult.audit.rejectedPrompts.length > 0 && (
                          <div style={{ color: 'var(--nb-danger)' }}>
                            已安全拦截不合规条目：
                            {stResult.audit.rejectedPrompts.map((r) => r.name).join('、')}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={handleApplyStPreset}
                          class="mt-1.5 flex items-center gap-1 rounded-xl px-3 py-1.5 text-[12px] font-bold"
                          style={{ backgroundColor: 'var(--nb-success)', color: '#fff' }}
                        >
                          <Check size={13} />
                          <span>应用到当前引擎与本书文风</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ==================== TAB 3: WORD COUNT & MEMORY ==================== */}
          {tab === 'memory' && book && (
            <>
              <div
                class="space-y-3 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="font-bold">控字引擎与自动无缝续写闭环</div>
                <div class="flex flex-wrap gap-1.5">
                  {[800, 1500, 2500, 3500, 5000].map((w) => {
                    const active = book.defaultTargetWords === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateActiveBook((b) => ({ ...b, defaultTargetWords: w }))}
                        class="rounded-xl border px-3 py-1.5 text-[12px] font-bold"
                        style={{
                          backgroundColor: active ? 'var(--nb-accent)' : 'var(--nb-surface)',
                          borderColor: active ? 'var(--nb-accent)' : 'var(--nb-border)',
                          color: active ? 'var(--nb-accent-fg)' : 'var(--nb-text)',
                        }}
                      >
                        {w} 字
                      </button>
                    );
                  })}
                </div>

                <label class="flex items-center justify-between gap-2 pt-1">
                  <div>
                    <div class="font-semibold">字数未达 90% 自动无缝续写（最多 3 轮）</div>
                    <div class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                      保持前缀字节级不变，享受 98%+ KV Cache 命中率与接缝去重
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={book.enableAutoContinue}
                    onChange={(e) =>
                      updateActiveBook((b) => ({
                        ...b,
                        enableAutoContinue: (e.target as HTMLInputElement).checked,
                      }))
                    }
                  />
                </label>

                <label class="flex items-center justify-between gap-2">
                  <div>
                    <div class="font-semibold">AI 提前“命运齿轮”总结尾自动回滚</div>
                    <div class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                      续写前自动撤回说教/总结句再无痕承接，杜绝断层感
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={book.enableSummaryTailRollback}
                    onChange={(e) =>
                      updateActiveBook((b) => ({
                        ...b,
                        enableSummaryTailRollback: (e.target as HTMLInputElement).checked,
                      }))
                    }
                  />
                </label>
              </div>

              {/* PostTurnAnalyzer 3-Tier Switch */}
              <div
                class="space-y-2.5 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="font-bold">侧车状态同步与深度防OOC（PostTurnAnalyzer）</div>
                <div class="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'off', label: '关闭省钱', sub: '默认 · 手动触发' },
                      { id: 'chapter_batch', label: '每章批量', sub: '兼顾省费与同步' },
                      { id: 'every_turn', label: '每轮自动', sub: '最高连续性' },
                    ] as const
                  ).map((opt) => {
                    const active = cfg.routing.analyzerMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateSettings({
                            routing: { ...cfg.routing, analyzerMode: opt.id },
                          })
                        }
                        class="rounded-xl border p-2 text-center"
                        style={{
                          backgroundColor: active ? 'var(--nb-accent-soft)' : 'var(--nb-surface)',
                          borderColor: active ? 'var(--nb-accent)' : 'var(--nb-border)',
                        }}
                      >
                        <div class="font-bold" style={{ color: active ? 'var(--nb-accent)' : 'var(--nb-text)' }}>
                          {opt.label}
                        </div>
                        <div class="text-[10px]" style={{ color: 'var(--nb-text-faint)' }}>
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label class="text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
                    侧车分析专用引擎（可选轻量便宜模型）
                  </label>
                  <select
                    value={cfg.routing.analyzerProfileId ?? cfg.routing.primaryProfileId}
                    onChange={(e) =>
                      updateSettings({
                        routing: {
                          ...cfg.routing,
                          analyzerProfileId: (e.target as HTMLSelectElement).value,
                        },
                      })
                    }
                    class="mt-1 w-full rounded-xl border px-2.5 py-1.5"
                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                  >
                    {cfg.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.model})
                      </option>
                    ))}
                  </select>
                </div>

                <label class="flex items-center justify-between gap-2 pt-1">
                  <div>
                    <div class="font-semibold">本地 GPU KV-Cache 保护锁</div>
                    <div class="text-[11px]" style={{ color: 'var(--nb-text-faint)' }}>
                      主力为本地单卡引擎时自动禁止同节点侧车并发，防显存缓存抖动
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={cfg.routing.protectLocalGpuCache}
                    onChange={(e) =>
                      updateSettings({
                        routing: {
                          ...cfg.routing,
                          protectLocalGpuCache: (e.target as HTMLInputElement).checked,
                        },
                      })
                    }
                  />
                </label>
              </div>

              {/* Online TPH Calibration Telemetry */}
              <div
                class="rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="mb-2 flex items-center justify-between">
                  <span class="font-bold">分词器 TPH 在线自校准系数</span>
                  <button
                    type="button"
                    onClick={() => {
                      updateActiveBook((b) => ({
                        ...b,
                        tphCalibration: createDefaultTphCalibration(),
                      }));
                      pushToast('已重置 TPH 校准默认值', 'info');
                    }}
                    class="flex items-center gap-1 text-[11px]"
                    style={{ color: 'var(--nb-accent)' }}
                  >
                    <RotateCcw size={11} />
                    <span>重置</span>
                  </button>
                </div>
                <div class="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  {(Object.keys(book.tphCalibration) as TokenizerFamily[]).map((fam) => (
                    <div
                      key={fam}
                      class="rounded-xl p-2"
                      style={{ backgroundColor: 'var(--nb-surface)' }}
                    >
                      <div style={{ color: 'var(--nb-text-faint)' }}>{fam}</div>
                      <div class="font-bold tabular-nums">{book.tphCalibration[fam].toFixed(3)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 4: PRIVACY & RUNTIME DIAGNOSTICS ==================== */}
          {tab === 'privacy' && (
            <>
              {/* PIN Privacy Lock */}
              <div
                class="space-y-2.5 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="flex items-center justify-between">
                  <span class="flex items-center gap-1.5 font-bold">
                    <Lock size={14} style={{ color: 'var(--nb-accent)' }} />
                    <span>私密书库 PIN 锁与生物识别</span>
                  </span>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      backgroundColor: cfg.privacyLockEnabled
                        ? 'var(--nb-success-bg)'
                        : 'var(--nb-surface-2)',
                      color: cfg.privacyLockEnabled ? 'var(--nb-success)' : 'var(--nb-text-faint)',
                    }}
                  >
                    {cfg.privacyLockEnabled ? '已开启保护' : '未开启'}
                  </span>
                </div>

                <div class="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinDraft}
                    onInput={(e) =>
                      setPinDraft((e.target as HTMLInputElement).value.replace(/\D/g, ''))
                    }
                    placeholder="设置 4~6 位数字 PIN"
                    class="rounded-xl border px-2.5 py-2 text-[12px] outline-none"
                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinConfirm}
                    onInput={(e) =>
                      setPinConfirm((e.target as HTMLInputElement).value.replace(/\D/g, ''))
                    }
                    placeholder="确认 PIN 码"
                    class="rounded-xl border px-2.5 py-2 text-[12px] outline-none"
                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                  />
                </div>

                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSavePin()}
                    class="rounded-xl px-3.5 py-1.5 text-[12px] font-bold"
                    style={{ backgroundColor: 'var(--nb-accent)', color: 'var(--nb-accent-fg)' }}
                  >
                    {cfg.privacyLockEnabled ? '修改 PIN 码' : '启用 PIN 锁'}
                  </button>
                  {cfg.privacyLockEnabled && (
                    <button
                      type="button"
                      onClick={() => disablePrivacyPin()}
                      class="rounded-xl px-3 py-1.5 text-[12px]"
                      style={{ backgroundColor: 'var(--nb-danger-bg)', color: 'var(--nb-danger)' }}
                    >
                      关闭锁屏
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void PlatformBridge.authenticateBiometric().then((ok) => {
                        pushToast(
                          ok
                            ? 'Android 指纹/锁屏认证测试通过！'
                            : biometricAvailable
                              ? '验证已取消或失败'
                              : '当前为浏览器预览环境，安装至 Android 真机后自动启用原生指纹解锁',
                          ok ? 'success' : 'info',
                        );
                      });
                    }}
                    class="flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[12px]"
                    style={{ backgroundColor: 'var(--nb-surface)', borderColor: 'var(--nb-border)' }}
                  >
                    <Fingerprint size={13} />
                    <span>测试指纹解锁</span>
                  </button>
                </div>
              </div>

              {/* Boss Key Disguise Mode */}
              <div
                class="flex items-center justify-between gap-3 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div>
                  <div class="flex items-center gap-1.5 font-bold">
                    <EyeOff size={14} style={{ color: 'var(--nb-accent)' }} />
                    <span>一键老板键伪装（会议纪要模式）</span>
                  </div>
                  <p class="mt-0.5 text-[11px]" style={{ color: 'var(--nb-text-muted)' }}>
                    在主界面<strong>双击顶部书名栏</strong>，瞬间切换至逼真的“项目研发周会纪要”；点击页脚版本号即可瞬间恢复。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    settingsModalOpen.value = false;
                    toggleBossKey();
                  }}
                  class="shrink-0 rounded-xl px-3 py-2 text-[11.5px] font-bold"
                  style={{ backgroundColor: 'var(--nb-surface-2)', color: 'var(--nb-text)' }}
                >
                  立即体验
                </button>
              </div>

              {/* Native Android SQLCipher & Keystore Runtime Diagnostics */}
              <div
                class="rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="mb-2 flex items-center gap-1.5 font-bold">
                  <Server size={14} style={{ color: 'var(--nb-success)' }} />
                  <span>设备加密金库与原生运行诊断</span>
                </div>
                {runtimeInfo ? (
                  <div class="grid grid-cols-2 gap-2 text-[11.5px]">
                    <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface)' }}>
                      <div style={{ color: 'var(--nb-text-faint)' }}>运行平台</div>
                      <div class="font-bold">{runtimeInfo.platform}</div>
                    </div>
                    <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface)' }}>
                      <div style={{ color: 'var(--nb-text-faint)' }}>SQLCipher 加密引擎</div>
                      <div class="font-bold">{runtimeInfo.sqlcipherVersion}</div>
                    </div>
                    <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface)' }}>
                      <div style={{ color: 'var(--nb-text-faint)' }}>FTS5 全文索引</div>
                      <div class="font-bold" style={{ color: runtimeInfo.fts5Enabled ? 'var(--nb-success)' : 'var(--nb-text-muted)' }}>
                        {runtimeInfo.fts5Enabled ? '已启用原生 FTS5' : '内存即时检索'}
                      </div>
                    </div>
                    <div class="rounded-xl p-2" style={{ backgroundColor: 'var(--nb-surface)' }}>
                      <div style={{ color: 'var(--nb-text-faint)' }}>Keystore 密钥保护</div>
                      <div class="font-bold" style={{ color: runtimeInfo.keystoreEncrypted ? 'var(--nb-success)' : 'var(--nb-text-muted)' }}>
                        {runtimeInfo.keystoreEncrypted ? '硬件级 AES-256' : 'Web 本地存储'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div class="text-[11.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                    正在读取运行环境…
                  </div>
                )}
              </div>

              {/* Open-Source Non-Commercial License Card */}
              <div
                class="rounded-2xl border p-3.5 text-[11.5px] leading-relaxed"
                style={{ backgroundColor: 'var(--nb-bg)', borderColor: 'var(--nb-border)' }}
              >
                <div class="flex items-center gap-1.5 font-bold">
                  <Shield size={14} style={{ color: 'var(--nb-accent)' }} />
                  <span>开源非商用与本地优先声明</span>
                </div>
                <p class="mt-1" style={{ color: 'var(--nb-text-muted)' }}>
                  NovelBox Android v1.2.1 遵循 <strong>PolyForm-Noncommercial-1.0.0</strong> 非商用源码可用协议。纯本地加密存储、BYOK 直连用户自选云端或本地推理引擎，零官方中转服务器、零书稿遥测上传、零内置违规越狱提示词。
                </p>
                <div class="mt-1.5 flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--nb-text-faint)' }}>
                  <Cpu size={11} />
                  <span>内置开源字体：霞鹜文楷 / 霞鹜新致宋 / 霞鹜新晰黑 (SIL OFL 1.1)</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
