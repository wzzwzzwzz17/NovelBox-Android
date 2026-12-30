// ============================================================================
// NovelBox Templates, Theme/Font Metadata, Provider Presets,
// 6 Genre Quick-Start Templates, Default Flagship Demo Book 《寒江孤刃》,
// and Offline High-Fidelity Demo Mock Streaming Engine
// ============================================================================

import type {
  AppSettings,
  BackendKind,
  Book,
  Chapter,
  CharacterDynamicState,
  DynamicStateSnapshot,
  ExportPreset,
  FallbackChainConfig,
  FontMode,
  LorebookEntry,
  ProviderProfile,
  SceneNode,
  StaticPersonaAnchor,
  ThemeMode,
  TokenizerFamily,
} from '../core/schema';
import { parseDirectiveInput } from '../core/directiveLexer';
import { DEFAULT_CJK_DRY_BREAKERS } from '../core/llmClient';
import { countEffectiveNovelChars, DEFAULT_TPH_BY_FAMILY } from '../core/wordCountEngine';

export interface ThemeMeta {
  id: ThemeMode;
  name: string;
  subtitle: string;
  bg: string;
  surface: string;
  text: string;
  accent: string;
  themeColor: string;
  isDark: boolean;
}

export const THEME_META: ThemeMeta[] = [
  {
    id: 'paper',
    name: '纸白书卷',
    subtitle: '清雅宣纸',
    bg: '#FBF9F5',
    surface: '#FFFFFF',
    text: '#221F1B',
    accent: '#31597A',
    themeColor: '#FBF9F5',
    isDark: false,
  },
  {
    id: 'sepia',
    name: '羊皮古卷',
    subtitle: '暖黄护眼',
    bg: '#F3EAD8',
    surface: '#FAF3E5',
    text: '#33271C',
    accent: '#8B4E24',
    themeColor: '#F3EAD8',
    isDark: false,
  },
  {
    id: 'bamboo',
    name: '竹韵护眼',
    subtitle: '青绿久读',
    bg: '#E7F0E6',
    surface: '#F3F8F2',
    text: '#1C2B20',
    accent: '#276947',
    themeColor: '#E7F0E6',
    isDark: false,
  },
  {
    id: 'sakura',
    name: '樱雪柔粉',
    subtitle: '轻柔暖调',
    bg: '#FCF3F5',
    surface: '#FFFBFD',
    text: '#312126',
    accent: '#A54361',
    themeColor: '#FCF3F5',
    isDark: false,
  },
  {
    id: 'eink',
    name: '墨水电纸',
    subtitle: '高反差无闪',
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    text: '#000000',
    accent: '#000000',
    themeColor: '#FFFFFF',
    isDark: false,
  },
  {
    id: 'midnight',
    name: '午夜深蓝',
    subtitle: '静谧夜读',
    bg: '#0E1624',
    surface: '#152033',
    text: '#D9E2F0',
    accent: '#5FA3FA',
    themeColor: '#0E1624',
    isDark: true,
  },
  {
    id: 'noir_gold',
    name: '暗金剧场',
    subtitle: '剧作沉浸',
    bg: '#141210',
    surface: '#1D1A17',
    text: '#E6DDCB',
    accent: '#D6A55C',
    themeColor: '#141210',
    isDark: true,
  },
  {
    id: 'oled',
    name: '极夜纯黑',
    subtitle: 'OLED省电',
    bg: '#000000',
    surface: '#0D0D10',
    text: '#C8CDD6',
    accent: '#8F82F8',
    themeColor: '#000000',
    isDark: true,
  },
];

export interface FontMeta {
  id: FontMode;
  name: string;
  badge: string;
  sample: string;
  cssFamily: string;
}

export const FONT_META: FontMeta[] = [
  {
    id: 'wenkai',
    name: '霞鹜文楷',
    badge: '离线内置',
    sample: '寒江孤刃 · 温润楷韵',
    cssFamily: '"LXGWWenKai", "Kaiti SC", serif',
  },
  {
    id: 'zhisong',
    name: '霞鹜新致宋',
    badge: '离线内置',
    sample: '雕版书宋 · 出版质感',
    cssFamily: '"LXGWNeoZhiSong", "Songti SC", serif',
  },
  {
    id: 'xihei',
    name: '霞鹜新晰黑',
    badge: '离线内置',
    sample: '清朗黑体 · 久读不累',
    cssFamily: '"LXGWNeoXiHei", "PingFang SC", sans-serif',
  },
  {
    id: 'serif',
    name: '系统衬线',
    badge: '系统字体',
    sample: '古典书刊 · 端庄典雅',
    cssFamily: '"Noto Serif SC", "Songti SC", serif',
  },
  {
    id: 'sans',
    name: '系统无衬线',
    badge: '系统字体',
    sample: '极简清爽 · 现代屏幕',
    cssFamily: '"PingFang SC", "Noto Sans SC", sans-serif',
  },
  {
    id: 'mono',
    name: '等宽剧本',
    badge: '审校专用',
    sample: '【字数:1500】精准对齐',
    cssFamily: '"JetBrains Mono", "LXGWNeoXiHei", monospace',
  },
];

export const DEFAULT_EXPORT_PRESET: ExportPreset = {
  format: 'txt',
  encoding: 'utf-8',
  chapterNumberStyle: 'cn_num',
  indentParagraphs: true,
  blankLineBetweenParagraphs: true,
  normalizeQuotes: 'cn_curly',
  stripMarkdownInTxt: true,
  scrubLevel: 'standard',
};

export function createDefaultTphCalibration(): Record<TokenizerFamily, number> {
  return { ...DEFAULT_TPH_BY_FAMILY };
}

// ============================================================================
// Mainstream & Local Provider Preset Templates (All 10 Backends)
// ============================================================================

export interface ProviderPresetTemplate {
  key: string;
  label: string;
  badge: string;
  description: string;
  suggestedModels: string[];
  profile: Omit<ProviderProfile, 'id'>;
}

export const PROVIDER_TEMPLATES: ProviderPresetTemplate[] = [
  {
    key: 'deepseek',
    label: 'DeepSeek 官方 (V4)',
    badge: '中文主力',
    description: 'DeepSeek V4 百万上下文主力，自带磁盘前缀 KV Cache 省费 80%+',
    suggestedModels: ['deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-chat', 'deepseek-reasoner'],
    profile: {
      name: 'DeepSeek V4 Pro',
      backend: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4-pro',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: true,
      isLocalFree: false,
      inputPricePerMillionUsd: 0.27,
      outputPricePerMillionUsd: 1.1,
      sampling: {
        temperature: 1.15,
        top_p: 0.95,
        presence_penalty: 0.1,
        frequency_penalty: 0.08,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'openrouter',
    label: 'OpenRouter 全题材路由',
    badge: '多模型无束缚',
    description: '聚合 DeepSeek V4 / Qwen3.6 / Kimi K3 / GLM 5.3 / Grok 4 / Claude 5 等全系最新模型',
    suggestedModels: [
      'deepseek/deepseek-v4.1-flash',
      'qwen/qwen3.6-plus',
      'moonshotai/kimi-k3.1-pro',
      'z-ai/glm-5.3',
      'x-ai/grok-4.7',
      'anthropic/claude-sonnet-5-6',
      'google/gemini-4-neon',
    ],
    profile: {
      name: 'OpenRouter 文学路由',
      backend: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'deepseek/deepseek-v4.1-flash',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: true,
      isLocalFree: false,
      inputPricePerMillionUsd: 0.35,
      outputPricePerMillionUsd: 1.25,
      sampling: {
        temperature: 1.05,
        top_p: 0.94,
        min_p: 0.05,
        repetition_penalty: 1.04,
      },
      extras: {
        openRouterProviderOrder: [],
        openRouterProviderIgnore: [],
      },
      hasApiKey: false,
    },
  },
  {
    key: 'anthropic',
    label: 'Anthropic Claude 5',
    badge: '巅峰文笔',
    description: 'Claude 5.6 / Fable 5.2 百万窗口，细腻心理刻画与 3 断点 Ephemeral Cache',
    suggestedModels: [
      'claude-sonnet-5-6',
      'claude-opus-5-6',
      'claude-fable-5-2',
      'claude-haiku-5-5',
      'claude-sonnet-4-6',
    ],
    profile: {
      name: 'Claude Sonnet 5.6',
      backend: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-5-6',
      tokenizerFamily: 'claude',
      maxOutputTokensCap: 16384,
      supportsPrefill: true,
      isLocalFree: false,
      inputPricePerMillionUsd: 3.0,
      outputPricePerMillionUsd: 15.0,
      sampling: {
        temperature: 0.85,
        top_p: 0.95,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'gemini',
    label: 'Google Gemini 4 / 3',
    badge: '超长上下文',
    description: 'Gemini 4 Neon / Carbon 与 3.8 Flash，支持官方 safetySettings 自由档位',
    suggestedModels: [
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-helium',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-2.5-pro',
    ],
    profile: {
      name: 'Gemini 4 Neon',
      backend: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-4-neon',
      tokenizerFamily: 'gemini',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 1.25,
      outputPricePerMillionUsd: 10.0,
      sampling: {
        temperature: 0.95,
        top_p: 0.95,
      },
      extras: {
        geminiSafetyThreshold: 'BLOCK_NONE',
      },
      hasApiKey: false,
    },
  },
  {
    key: 'openai_compat',
    label: 'OpenAI GPT-6 / 兼容中转',
    badge: '旗舰 & 通用网关',
    description: 'OpenAI GPT-6 全系（Astra/Sol/Terra/Luna）或任意 OneAPI/NewAPI 中转站',
    suggestedModels: [
      'gpt-6.2-sol',
      'gpt-6.3-astra',
      'gpt-6.1-terra',
      'gpt-6-luna',
      'gpt-5.2',
      'gpt-4.1',
    ],
    profile: {
      name: 'OpenAI GPT-6.2 Sol',
      backend: 'openai_compat',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-6.2-sol',
      tokenizerFamily: 'openai',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 2.0,
      outputPricePerMillionUsd: 8.0,
      sampling: {
        temperature: 0.95,
        top_p: 0.95,
        presence_penalty: 0.1,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'xai_grok',
    label: 'xAI Grok 4',
    badge: '自由高张力',
    description: 'Grok 4.7 / 4.3 原生 OpenAI 兼容接口，极高创作自由度与 1M 长文上下文',
    suggestedModels: ['grok-4.7', 'grok-4.3', 'grok-420-reasoning'],
    profile: {
      name: 'xAI Grok 4.7',
      backend: 'openai_compat',
      baseUrl: 'https://api.x.ai/v1',
      model: 'grok-4.7',
      tokenizerFamily: 'openai',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 3.0,
      outputPricePerMillionUsd: 15.0,
      sampling: {
        temperature: 0.95,
        top_p: 0.95,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'qwen_dashscope',
    label: '阿里云百炼 Qwen 3.6 / 4',
    badge: '国内直连',
    description: '通义千问 Qwen3.6 Plus 百万上下文，中文古风/网文叙事自然流畅',
    suggestedModels: ['qwen3.6-plus', 'qwen3.6-27b', 'qwen4-35b-a3b', 'qwen-max'],
    profile: {
      name: '通义千问 Qwen3.6 Plus',
      backend: 'openai_compat',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen3.6-plus',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 0.3,
      outputPricePerMillionUsd: 0.9,
      sampling: {
        temperature: 0.95,
        top_p: 0.94,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'moonshot_kimi',
    label: 'Moonshot Kimi K3',
    badge: '国内百万窗',
    description: 'Kimi K3.1 Pro / K3.2 Flash 原生百万长文记忆，国内直连稳定',
    suggestedModels: ['kimi-k3.1-pro', 'kimi-k3', 'kimi-k3.2-flash'],
    profile: {
      name: 'Kimi K3.1 Pro',
      backend: 'openai_compat',
      baseUrl: 'https://api.moonshot.cn/v1',
      model: 'kimi-k3.1-pro',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 0.6,
      outputPricePerMillionUsd: 2.0,
      sampling: {
        temperature: 0.9,
        top_p: 0.95,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'zhipu_glm',
    label: '智谱 GLM-5',
    badge: '国内直连',
    description: '智谱 GLM-5.3 / 5.2 百万窗口，强指令遵循与中文角色扮演特化',
    suggestedModels: ['glm-5.3', 'glm-5.2', 'glm-4-plus'],
    profile: {
      name: '智谱 GLM-5.3',
      backend: 'openai_compat',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-5.3',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 0.5,
      outputPricePerMillionUsd: 1.5,
      sampling: {
        temperature: 0.95,
        top_p: 0.95,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    badge: '国内聚合',
    description: '国内高速 OpenAI 兼容聚合，直连 DeepSeek V4 / Qwen3.6 / GLM-5',
    suggestedModels: [
      'deepseek-ai/DeepSeek-V4-Pro',
      'deepseek-ai/DeepSeek-V4-Flash',
      'Qwen/Qwen3.6-Plus',
      'THUDM/GLM-5.3',
    ],
    profile: {
      name: '硅基流动聚合',
      backend: 'openai_compat',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'deepseek-ai/DeepSeek-V4-Pro',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: false,
      isLocalFree: false,
      inputPricePerMillionUsd: 0.25,
      outputPricePerMillionUsd: 1.0,
      sampling: {
        temperature: 1.05,
        top_p: 0.95,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'mistral',
    label: 'Mistral AI',
    badge: '欧洲高张力',
    description: 'Mistral Large 最新版，支持官方 safe_prompt 开关与 Prefill 续写',
    suggestedModels: ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'],
    profile: {
      name: 'Mistral Large Latest',
      backend: 'mistral',
      baseUrl: 'https://api.mistral.ai/v1',
      model: 'mistral-large-latest',
      tokenizerFamily: 'llama_mistral',
      maxOutputTokensCap: 16384,
      supportsPrefill: true,
      isLocalFree: false,
      inputPricePerMillionUsd: 2.0,
      outputPricePerMillionUsd: 6.0,
      sampling: {
        temperature: 0.85,
        top_p: 0.94,
      },
      extras: {
        mistralSafePrompt: false,
      },
      hasApiKey: false,
    },
  },
  {
    key: 'koboldcpp',
    label: '本地 KoboldCpp',
    badge: '本地无审查 · DRY/XTC',
    description: '局域网自托管，零限制原生支持中文 DRY 防复读与 XTC 去 AI 味采样器',
    suggestedModels: ['local-gguf'],
    profile: {
      name: '本地 KoboldCpp',
      backend: 'koboldcpp',
      baseUrl: 'http://192.168.1.100:5001/v1',
      model: 'local-gguf',
      tokenizerFamily: 'llama_mistral',
      maxOutputTokensCap: 8192,
      supportsPrefill: true,
      isLocalFree: true,
      inputPricePerMillionUsd: 0,
      outputPricePerMillionUsd: 0,
      sampling: {
        temperature: 0.92,
        top_p: 0.95,
        min_p: 0.05,
        dry_multiplier: 0.8,
        dry_base: 1.75,
        dry_allowed_length: 2,
        dry_penalty_last_n: 1024,
        dry_sequence_breakers: [...DEFAULT_CJK_DRY_BREAKERS],
        xtc_probability: 0.15,
        xtc_threshold: 0.1,
        repetition_penalty: 1.06,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'tabbyapi',
    label: '本地 TabbyAPI (ExLlamaV2)',
    badge: '本地无审查 · DRY/XTC',
    description: '高速 ExLlamaV2 推理后端，完整支持 Min-P、DRY 与 XTC',
    suggestedModels: ['exl2-novel-model'],
    profile: {
      name: '本地 TabbyAPI',
      backend: 'tabbyapi',
      baseUrl: 'http://192.168.1.100:5000/v1',
      model: 'exl2-novel-model',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 8192,
      supportsPrefill: true,
      isLocalFree: true,
      inputPricePerMillionUsd: 0,
      outputPricePerMillionUsd: 0,
      sampling: {
        temperature: 0.95,
        min_p: 0.06,
        dry_multiplier: 0.8,
        dry_base: 1.75,
        dry_allowed_length: 2,
        dry_penalty_last_n: 1024,
        dry_sequence_breakers: [...DEFAULT_CJK_DRY_BREAKERS],
        xtc_probability: 0.12,
        xtc_threshold: 0.1,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'ollama',
    label: '本地 Ollama',
    badge: '本地免费',
    description: '零配置局域网 Ollama，支持一键拉取本机已安装的 Qwen3.6 / DeepSeek 模型',
    suggestedModels: ['qwen3.6:27b', 'deepseek-r1:32b', 'qwen4:35b'],
    profile: {
      name: '本地 Ollama',
      backend: 'ollama',
      baseUrl: 'http://192.168.1.100:11434',
      model: 'qwen3.6:27b',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 8192,
      supportsPrefill: false,
      isLocalFree: true,
      inputPricePerMillionUsd: 0,
      outputPricePerMillionUsd: 0,
      sampling: {
        temperature: 0.9,
        top_p: 0.92,
        min_p: 0.05,
        repetition_penalty: 1.05,
      },
      extras: {},
      hasApiKey: false,
    },
  },
  {
    key: 'vllm',
    label: '自托管 vLLM',
    badge: '局域网高速',
    description: '支持 Prefix Caching 与 DRY 采样的生产级本地/私有云推理',
    suggestedModels: ['Qwen/Qwen3.6-27B', 'deepseek-ai/DeepSeek-V4-Flash'],
    profile: {
      name: '私有 vLLM 集群',
      backend: 'vllm',
      baseUrl: 'http://192.168.1.100:8000/v1',
      model: 'Qwen/Qwen3.6-27B',
      tokenizerFamily: 'deepseek_qwen',
      maxOutputTokensCap: 16384,
      supportsPrefill: true,
      isLocalFree: true,
      inputPricePerMillionUsd: 0,
      outputPricePerMillionUsd: 0,
      sampling: {
        temperature: 0.95,
        top_p: 0.95,
        min_p: 0.05,
        dry_multiplier: 0.75,
        dry_sequence_breakers: [...DEFAULT_CJK_DRY_BREAKERS],
      },
      extras: {},
      hasApiKey: false,
    },
  },
];

export function getSuggestedModelsForBackend(backend: BackendKind, baseUrl?: string): string[] {
  const lowerUrl = (baseUrl ?? '').toLowerCase();
  const matched = PROVIDER_TEMPLATES.find((t) => {
    if (lowerUrl.includes('x.ai') && t.key === 'xai_grok') return true;
    if (lowerUrl.includes('dashscope') && t.key === 'qwen_dashscope') return true;
    if (lowerUrl.includes('moonshot') && t.key === 'moonshot_kimi') return true;
    if (lowerUrl.includes('bigmodel') && t.key === 'zhipu_glm') return true;
    if (lowerUrl.includes('siliconflow') && t.key === 'siliconflow') return true;
    return t.profile.backend === backend && t.key === backend;
  });
  return matched?.suggestedModels ?? PROVIDER_TEMPLATES.find((t) => t.profile.backend === backend)?.suggestedModels ?? [];
}

export function createProfileFromTemplate(templateKey: string, idSuffix?: string): ProviderProfile {
  const tpl = PROVIDER_TEMPLATES.find((t) => t.key === templateKey) ?? PROVIDER_TEMPLATES[0];
  const uid = idSuffix ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    ...tpl.profile,
    id: `prof_${tpl.key}_${uid}`,
    sampling: {
      ...tpl.profile.sampling,
      dry_sequence_breakers: tpl.profile.sampling.dry_sequence_breakers
        ? [...tpl.profile.sampling.dry_sequence_breakers]
        : undefined,
    },
    extras: {
      ...tpl.profile.extras,
      openRouterProviderOrder: tpl.profile.extras.openRouterProviderOrder
        ? [...tpl.profile.extras.openRouterProviderOrder]
        : undefined,
      openRouterProviderIgnore: tpl.profile.extras.openRouterProviderIgnore
        ? [...tpl.profile.extras.openRouterProviderIgnore]
        : undefined,
    },
  };
}

export function createDefaultProviders(): ProviderProfile[] {
  const kobold = PROVIDER_TEMPLATES.find((t) => t.key === 'koboldcpp') ?? PROVIDER_TEMPLATES[0];
  return [
    {
      ...PROVIDER_TEMPLATES[0].profile,
      id: 'prof_deepseek_main',
    },
    {
      ...PROVIDER_TEMPLATES[1].profile,
      id: 'prof_openrouter_fallback',
    },
    {
      ...kobold.profile,
      id: 'prof_kobold_local',
    },
  ];
}

export function createDefaultRouting(): FallbackChainConfig {
  return {
    primaryProfileId: 'prof_deepseek_main',
    fallbackProfileIds: ['prof_openrouter_fallback'],
    allowFallbackToPaidFromLocal: false,
    maxFallbackHops: 2,
    analyzerProfileId: 'prof_deepseek_main',
    analyzerMode: 'off',
    protectLocalGpuCache: true,
  };
}

export function createDefaultSettings(): AppSettings {
  return {
    theme: 'paper',
    font: 'wenkai',
    fontSizePx: 18,
    lineHeight: 1.9,
    paragraphSpacingPx: 14,
    pagePaddingPx: 20,
    paragraphIndent: true,
    paperTexture: true,
    highlightDialogue: true,
    focusParagraphMode: false,
    zenReadMode: false,
    viewMode: 'manuscript',
    privacyLockEnabled: false,
    bossKeyMode: false,
    demoMockMode: true,
    providers: createDefaultProviders(),
    routing: createDefaultRouting(),
  };
}

export const BACKEND_LABELS: Record<BackendKind, string> = {
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  openai_compat: 'OpenAI 兼容',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  mistral: 'Mistral',
  koboldcpp: 'KoboldCpp',
  tabbyapi: 'TabbyAPI',
  ollama: 'Ollama',
  vllm: 'vLLM',
};

// ============================================================================
// Flagship Pre-Loaded Demo Book: 《寒江孤刃》
// ============================================================================

export function createDefaultDemoBook(): Book {
  const now = Date.now();

  const charShen: StaticPersonaAnchor = {
    id: 'char_shenyan',
    personaVersion: 1,
    name: '沈砚',
    aliases: ['阿砚', '沈七', '砚公子'],
    excludeAliasPatterns: ['砚台', '石砚', '墨砚', '端砚'],
    roleTier: 'protagonist',
    pinInLayer1: true,
    coreDrive: '查清三年前江宁盐仓大火与半块青铜虎符的真相，为旧部洗雪冤名。',
    decisionHeuristic: '先观退路与器械，再听对方言辞破绽；遇险宁可借暗影周旋，绝不轻易亮出底牌。',
    negativeConstraints: {
      behavioralTaboos: [
        '绝不向朝廷鹰犬跪地求饶',
        '左肩旧箭伤发作时不得违背生理限制挥舞重兵',
        '绝不在陌生人面前主动暴露虎符内侧军籍刻字',
      ],
      speechTaboos: ['宝贝', '本座', '区区', '哼哼'],
      highArousalGuardrail:
        '怒极或剧痛时反倒声线压低、语速放缓，下颌绷紧，绝不咆哮或长篇说教。',
    },
    voiceFingerprint: {
      sentenceRhythm: '短句偏多，留白克制，善用反问与半句停顿试探对方反应',
      lexicalStyle: '半文半白，冷峻带江湖漕帮旧语，极少华丽辞藻',
      addressMatrix: {
        char_xieqingshuang: {
          public: '谢姑娘',
          private: '青霜',
          hostile: '谢家的暗桩',
        },
        char_guminglan: {
          public: '顾大人',
          private: '顾明澜',
          hostile: '姓顾的',
        },
      },
    },
    voiceAnchors: [
      {
        situation: '雨夜遭试探',
        line: '“灯油快见底了。你要问的若是三年前的账，坐下说；若是替盐运司来拿人，门外雨大，我就不送了。”',
        subtext: '以退为进，探查对方手里究竟握着几分实据。',
      },
      {
        situation: '强忍旧伤',
        line: '“不妨事，阴雨天骨缝发潮罢了。把那盏琉璃灯往左挪半寸，别照着窗纸。”',
        subtext: '不愿让谢青霜察觉左臂已发麻，同时戒备窗外暗哨。',
      },
    ],
  };

  const charXie: StaticPersonaAnchor = {
    id: 'char_xieqingshuang',
    personaVersion: 1,
    name: '谢青霜',
    aliases: ['青霜', '谢姑娘', '霜刃'],
    excludeAliasPatterns: ['寒霜', '白霜', '霜雪', '风霜'],
    roleTier: 'deuteragonist',
    pinInLayer1: true,
    coreDrive: '追查父兄失踪案与听雨楼背后的账簿流向，在利用与信任沈砚之间维持危险平衡。',
    decisionHeuristic: '言语带三分锋芒、七分试探，凡事必留后手，善于用极细微的礼数反客为主。',
    negativeConstraints: {
      behavioralTaboos: [
        '绝不无故依附男性角色或露出柔弱讨好姿态',
        '在未彻底确认沈砚立场前，绝不交出袖中密信原件',
      ],
      speechTaboos: ['人家', '讨厌啦', '呜呜'],
      highArousalGuardrail:
        '情绪波动或被戳中痛处时，指节轻叩茶盏或袖缘，笑意不达眼底，言语更冷更准。',
    },
    voiceFingerprint: {
      sentenceRhythm: '语调从容却暗藏机锋，常在轻描淡写间突然抛出一句直指要害的话',
      lexicalStyle: '雅致克制，偶用账目、茶器与兵器意象作喻',
      addressMatrix: {
        char_shenyan: {
          public: '沈公子',
          private: '沈七',
          hostile: '沈砚',
        },
        char_guminglan: {
          public: '顾司主',
          private: '顾明澜',
          hostile: '顾大人',
        },
      },
    },
    voiceAnchors: [
      {
        situation: '交易交锋',
        line: '“沈公子腰间那柄竹柄断刀，刃口卷了三处，倒像是前年江宁码头官船上的制式铁。”',
        subtext: '不动声色亮出情报筹码，逼沈砚开诚布公。',
      },
    ],
  };

  const charGu: StaticPersonaAnchor = {
    id: 'char_guminglan',
    personaVersion: 1,
    name: '顾明澜',
    aliases: ['顾大人', '明澜', '顾司主'],
    excludeAliasPatterns: ['波澜', '推波助澜'],
    roleTier: 'supporting',
    pinInLayer1: false,
    coreDrive: '奉两淮盐运司密令封锁寒江十二渡，必须在天亮前截回半块青铜虎符。',
    decisionHeuristic: '礼数周全、笑面藏刀，善以官面大义压人，实则步步布网封死退路。',
    negativeConstraints: {
      behavioralTaboos: ['从不亲自脏手搏杀，必驱使手下暗桩先行试探'],
      speechTaboos: ['老子', '哥们'],
      highArousalGuardrail: '算盘落空时先整理官袍袖口，语气愈发客气，实则下杀手。',
    },
    voiceFingerprint: {
      sentenceRhythm: '慢条斯理，善用官场婉辞包裹赤裸威胁',
      lexicalStyle: '儒雅文辞夹杂律令术语',
      addressMatrix: {
        char_shenyan: {
          public: '沈侠士',
          private: '沈七',
          hostile: '钦犯沈砚',
        },
      },
    },
    voiceAnchors: [
      {
        situation: '官威压迫',
        line: '“江风寒重，沈侠士若是肯把怀里那件旧物交由本司代管，今夜渡口的船，自然顺风顺水。”',
        subtext: '明示整个渡口已被封锁，不交虎符便格杀勿论。',
      },
    ],
  };

  const baselineState: Record<string, CharacterDynamicState> = {
    char_shenyan: {
      characterId: 'char_shenyan',
      storyTimeLabel: '十月初九 · 子夜暴雨',
      locationId: 'loc_hanjiang_ferry',
      locationDesc: '寒江第七渡口 · 废置茶棚',
      injuries: [
        {
          part: '左肩旧箭伤',
          severity: 'moderate',
          functionalLimit: '阴雨天抽痛发麻，左臂难以持重兵久战或发力格挡',
        },
      ],
      attire: '玄色油布蓑衣（滴水）、半湿青布长衫',
      conditionTags: ['风寒微倦', '高度戒备'],
      keyInventory: ['缺角青铜半符（内刻军籍号）', '竹柄断刀', '火折子'],
      surfaceMask: '落魄过江客，沉静寡言',
      innerTruth: '怀疑谢青霜身后牵着听雨楼，却又不得不借她的渡船过江',
      arousalLevel: 2,
      relationships: {
        char_xieqingshuang: {
          targetCharId: 'char_xieqingshuang',
          affinity: 58,
          trust: 44,
          wariness: 62,
          powerDynamic: '互相掣肘的暗夜交易者',
          currentStance: '既戒备又暗生惺惺相惜',
        },
        char_guminglan: {
          targetCharId: 'char_guminglan',
          affinity: 12,
          trust: 8,
          wariness: 92,
          powerDynamic: '猎手与逃亡者',
          currentStance: '死敌戒备',
        },
      },
      knownOrSuspected: [
        {
          secretId: 'sec_salt_ledger',
          summary: '三年前盐仓大火乃有人蓄意灭口，与两淮盐运司高层勾结有关',
          status: 'suspected',
          source: '旧部临终遗言',
        },
      ],
      activeBlindSpots: [
        {
          secretId: 'sec_xie_witness',
          summary: '谢青霜正是三年前火烧盐仓夜里唯一从暗渠逃出的生还见证人',
          status: 'unknown_blindspot',
          blindspotGuardrail: '沈砚此刻绝不能知道或暗示谢青霜曾亲历三年前盐仓大火',
        },
      ],
    },
    char_xieqingshuang: {
      characterId: 'char_xieqingshuang',
      storyTimeLabel: '十月初九 · 子夜暴雨',
      locationId: 'loc_hanjiang_ferry',
      locationDesc: '寒江第七渡口 · 废置茶棚',
      injuries: [
        {
          part: '右腕旧刀疤',
          severity: 'minor',
          functionalLimit: '急转手腕时微有拉扯感，不影响轻巧暗器',
        },
      ],
      attire: '月白素绫劲装，外罩墨色鹤氅，袖口绣暗银云纹',
      conditionTags: ['袖藏薄刃', '呼吸沉稳'],
      keyInventory: ['听雨楼铜牌', '盐仓暗渠残图', '瓷瓶金疮药'],
      surfaceMask: '从容赴约的茶行女掌柜',
      innerTruth: '早已认出沈砚刀柄形制，正等待他先露出破绽',
      arousalLevel: 3,
      relationships: {
        char_shenyan: {
          targetCharId: 'char_shenyan',
          affinity: 61,
          trust: 46,
          wariness: 58,
          powerDynamic: '明面掌握渡船筹码，暗中亦需其武力护航',
          currentStance: '试探拉扯，隐有试探合作之意',
        },
      },
      knownOrSuspected: [
        {
          secretId: 'sec_gu_ambush',
          summary: '顾明澜已在下游第三渡埋伏了六艘官船',
          status: 'known',
          source: '听雨楼暗桩密报',
        },
      ],
      activeBlindSpots: [
        {
          secretId: 'sec_tiger_tally_code',
          summary: '沈砚贴身藏着的青铜半符内侧，刻着谢青霜失踪兄长的军籍编号',
          status: 'unknown_blindspot',
          blindspotGuardrail: '谢青霜此时绝不知晓虎符内侧刻字与她父兄有关',
        },
      ],
    },
    char_guminglan: {
      characterId: 'char_guminglan',
      storyTimeLabel: '十月初九 · 子夜暴雨',
      locationId: 'loc_third_ferry_boat',
      locationDesc: '寒江第三渡 · 盐运司官船主舱',
      injuries: [],
      attire: '靛青绣补官服外披黑狐裘',
      conditionTags: ['布网收口'],
      keyInventory: ['盐运司调船令', '半页烧焦名册'],
      surfaceMask: '温润守礼的清贵文官',
      innerTruth: '若明晨前找不到青铜半符，京中贵人便会拿他顶罪',
      arousalLevel: 2,
      relationships: {},
      knownOrSuspected: [],
      activeBlindSpots: [],
    },
  };

  const lorebook: LorebookEntry[] = [
    {
      id: 'lore_01_tiger_tally',
      title: '青铜半符与盐税密档',
      primaryKeys: ['虎符', '青铜', '半符', '盐税', '密档', '盐仓'],
      content:
        '三年前江宁大盐仓失火，随行押运的半块旧朝青铜虎符失踪。虎符并非调兵之物，而是开启两淮私盐暗账铁匣的唯一机括钥匙，内侧蚀刻着当年护仓十二卫的军籍暗码。',
      priority: 95,
      alwaysActive: false,
      enabled: true,
    },
    {
      id: 'lore_02_hanjiang_ferry',
      title: '寒江十二渡与漕帮暗语',
      primaryKeys: ['渡口', '寒江', '漕帮', '渔灯', '渡船', '乌篷船'],
      content:
        '寒江沿线共设十二处官私渡口，其中第七渡因浅滩暗礁多，夜航须挂双盏青琉璃渔灯为号；若船头只挂一盏白灯，意为官府暗桩已封江，须即刻弃船走芦苇荡水路。',
      priority: 85,
      alwaysActive: false,
      enabled: true,
    },
    {
      id: 'lore_03_tingyu_pavilion',
      title: '听雨楼规矩',
      primaryKeys: ['听雨楼', '铜牌', '暗桩', '茶肆', '密报'],
      content:
        '听雨楼明面经营江淮茶盐商路，暗中贩卖朝野消息。持铜牌者可调动各渡口快船，但楼中铁律：只卖线索、不问生死，任何消息须以等价筹码现结。',
      priority: 75,
      alwaysActive: false,
      enabled: true,
    },
  ];

  // Prologue Scene
  const prologueInput = '写一段短序：子夜寒江渡口暴雨倾盆，一盏将熄的青琉璃渔灯在风里晃动，引出沈砚携断刀归来。【字数:400】【冷峻电影感开场】';
  const prologueProse =
    '十月初九的雨，下得像是要把整条寒江连同两岸芦苇一并摁进水底。\n\n' +
    '第七渡口早荒了三年。塌了半边的茅草茶棚下，一盏青琉璃渔灯悬在发黑的竹竿尽头，火苗被穿堂江风扯成细长的一缕，明灭间把泥地上的积水照出碎铁般的冷光。\n\n' +
    '渡口石阶尽头忽然响起靴底碾碎枯苇的声响。来人披着玄色油布蓑衣，斗笠压得很低，雨水顺着笠沿连成不断的水线，砸在腰间那截缠着旧麻绳的竹柄上。\n\n' +
    '他在茶棚三步外停住，左手下意识按了按左肩——阴雨天，三年前留下的箭疮又开始顺着骨缝往里钻。棚内本该空无一人，可那张瘸腿木桌上，却端端正正摆着一只尚冒白气的粗陶茶碗。\n\n' +
    '灯影晃过，屏风后传来极轻的一声瓷盖轻叩。';

  const prologueVerId = 'ver_pro_1';
  const prologueScene: SceneNode = {
    id: 'scene_pro_1',
    chapterId: 'ch_prologue',
    orderIndex: 0,
    nodeKind: 'manuscript',
    includeInManuscript: true,
    authorInputCabin: {
      rawInput: prologueInput,
      ast: parseDirectiveInput(prologueInput),
      pinnedEntityIds: ['char_shenyan'],
    },
    generations: [
      {
        id: prologueVerId,
        sceneNodeId: 'scene_pro_1',
        parentVersionId: null,
        versionIndex: 1,
        actualModelId: 'deepseek-chat',
        status: 'locked_canon',
        finalProse: prologueProse,
        isHumanEdited: false,
        charCount: countEffectiveNovelChars(prologueProse),
        continuationRounds: 0,
        segments: [
          {
            id: 'seg_pro_prose',
            versionId: prologueVerId,
            seqIndex: 0,
            kind: 'prose_body',
            content: prologueProse,
            seamDedupTrimmed: 0,
          },
        ],
        tokenUsage: {
          promptTokens: 1620,
          cachedPromptTokens: 1180,
          completionTokens: 310,
          reasoningTokens: 0,
          estimatedCostUsd: 0.0005,
        },
        createdAt: now - 3600_000 * 5,
      },
    ],
    activeVersionId: prologueVerId,
    createdAt: now - 3600_000 * 5,
  };

  // Chapter 1 Scene 1 (With 2 Swipeable Parallel Versions + <think> + meta_preamble sanitization demo!)
  const ch1s1Input =
    '沈砚走进废茶棚，与等候在此的谢青霜首次正面交锋。谢青霜点破他腰间断刀的来历，试探青铜半符的下落；沈砚忍着左肩暗痛不动声色反将一军，同时察觉江面只挂了一盏白灯。【字数:1200】【出场:沈砚,谢青霜】【视角:沈砚】【慢镜头，注重雨声、茶烟与对话潜台词】';

  const ch1s1ProseV1 =
    '茶棚里没有火盆，只有半炉将熄的炭火，把潮冷的雨气烘出一点陈年松烟味。\n\n' +
    '沈砚摘下斗笠抖落水珠，目光先掠过柱脚暗角，才落在桌畔那道月白身影上。谢青霜外罩一件墨色鹤氅，正垂眸拨弄碗里的茶沫，听见脚步声也不急着抬头。\n\n' +
    '“沈公子来得比约定晚了一刻。”她声音清凉，像雨滴敲在青石板上，“我还当第七渡的浅滩，已经吞了你的船。”\n\n' +
    '“江面起雾，撑篙的老翁不敢靠岸。”沈砚在对面长凳坐下，脊背挺得笔直，左手却垂在膝侧，借宽大蓑衣遮住微微发僵的左肩，“谢姑娘既然肯点着灯等我，想来渡船还在。”\n\n' +
    '谢青霜终于抬眼，视线却没有停在他脸上，而是轻轻滑向他腰间那截缠满旧麻绳的竹柄。\n\n' +
    '“船自然在。”她指尖沿着瓷碗边缘转了半圈，唇角挑起一点极淡的弧度，“只是听雨楼从不载来历不明的客。沈公子这柄断刀，刃口崩了三处，形制却像极了三年前江宁官船上护仓卫的配铁。”\n\n' +
    '雨声霎时密了一层，砸得棚顶茅草簌簌作响。沈砚没有碰刀柄，只伸出右手，把那只早已温凉的粗陶碗往她面前推了半寸。\n\n' +
    '“茶凉了。”他声线压得很低，听不出半分恼意，“谢姑娘眼神既这么好，不如也替我瞧瞧——江心那艘乌篷船的船头，为何只挂了一盏白灯？”\n\n' +
    '谢青霜拨弄茶盖的指节微微一顿。一盏白灯，在寒江十二渡的规矩里，意味着盐运司的暗桩已经封了下游水路。';

  const ch1s1ProseV2 =
    '檐角漏下的雨水连成一道灰白的水帘，将塌了半边的茶棚隔成一座孤岛。炭炉里残火微红，湿柴偶尔噼啪轻爆，散出一股苦涩的松烟气。\n\n' +
    '沈砚立在门槛内半步，不急着摘斗笠，只顺着昏黄灯影打量棚内布局——三根虫蛀木柱、一面残破芦席屏风，以及屏风前安坐如常的女子。谢青霜披着墨色鹤氅，袖口隐约露出一截月白素绫，指节纤白，正慢条斯理地拂去陶碗浮沫。\n\n' +
    '“站着不冷么？”她未抬头，语声被雨幕衬得愈发清泠，“这碗粗茶再放半盏茶功夫，可就真成江水了。”\n\n' +
    '沈砚解开蓑衣系带，动作利落，偏偏左臂落下去时慢了极微的半拍。三年前嵌进肩胛的那枚狼牙镞早取了出来，可每逢寒江暴雨，骨缝深处便像塞了碎冰，一扯便发木。他在长凳坐稳，将竹柄断刀横搁膝上，才抬眼迎向她。\n\n' +
    '“谢姑娘的茶，向来不是白喝的。”他嗓音低沉，字句之间留着锋利的余地，“说价钱吧。今夜我要过江去北岸，听雨楼要什么？”\n\n' +
    '谢青霜闻言轻笑了一声，笑意却极浅，未曾沾染眼底。她抬起眸子，目光如细针般掠过他微湿的眉梢，最终停在那截粗糙的竹刀柄上。\n\n' +
    '“沈公子倒爽快。只可惜，今夜想过寒江的人不少，能付得起船资的却不多。”她指腹轻轻叩了一下桌面，节奏不疾不徐，“我听说三年前江宁盐仓走水，护仓十二卫一夜之间生死不明，唯有随船押运的那半块青铜物件不知所踪。巧得很，沈公子膝上这柄断刀的吞口铜饰，倒与当年护仓卫的旧制分毫不差。”\n\n' +
    '炭火猛地跳了一下，映出沈砚半边轮廓分明的侧脸。他既未辩解，也没有去摸怀中贴身藏着的那枚硬物，反倒缓缓倾身向前，目光穿过她肩侧望向漆黑如墨的江面。\n\n' +
    '“谢姑娘消息灵通，却偏偏漏算了一件事。”沈砚抬起右手，将桌角那盏青琉璃灯往左挪了半寸，正好把两人的身影从破窗纸上错开，“你既说船在渡口等我，为何百丈外的江心上，那艘乌篷船的船头只点了一盏白渔灯？”\n\n' +
    '话音落地，棚内一静，唯余暴雨敲打芦苇的哗哗急响。谢青霜搭在瓷盖上的指尖倏地停住，微不可察地收紧半分。\n\n' +
    '寒江十二渡，双青灯过客，孤白灯封江。顾明澜的人，比她预料中早来了整整半个时辰。';

  const ver1Id = 'ver_ch1_s1_v1';
  const ver2Id = 'ver_ch1_s1_v2';

  const ch1s1: SceneNode = {
    id: 'scene_ch1_1',
    chapterId: 'ch_1',
    orderIndex: 0,
    nodeKind: 'manuscript',
    includeInManuscript: true,
    authorInputCabin: {
      rawInput: ch1s1Input,
      ast: parseDirectiveInput(ch1s1Input),
      pinnedEntityIds: ['char_shenyan', 'char_xieqingshuang'],
    },
    generations: [
      {
        id: ver1Id,
        sceneNodeId: 'scene_ch1_1',
        parentVersionId: null,
        versionIndex: 1,
        actualModelId: 'deepseek-chat',
        status: 'completed',
        finalProse: ch1s1ProseV1,
        isHumanEdited: false,
        charCount: countEffectiveNovelChars(ch1s1ProseV1),
        continuationRounds: 0,
        segments: [
          {
            id: 'seg_v1_think',
            versionId: ver1Id,
            seqIndex: 0,
            kind: 'thinking',
            content: '本版采用更凌厉简洁的武侠白描节奏：直接切入茶棚交锋，突出沈砚克制反击与孤白灯暗语悬念。',
            seamDedupTrimmed: 0,
          },
          {
            id: 'seg_v1_prose',
            versionId: ver1Id,
            seqIndex: 1,
            kind: 'prose_body',
            content: ch1s1ProseV1,
            seamDedupTrimmed: 0,
          },
        ],
        tokenUsage: {
          promptTokens: 2840,
          cachedPromptTokens: 2210,
          completionTokens: 430,
          reasoningTokens: 95,
          estimatedCostUsd: 0.0008,
        },
        createdAt: now - 3600_000 * 3,
      },
      {
        id: ver2Id,
        sceneNodeId: 'scene_ch1_1',
        parentVersionId: null,
        versionIndex: 2,
        actualModelId: 'deepseek-chat',
        status: 'completed',
        finalProse: ch1s1ProseV2,
        isHumanEdited: false,
        charCount: countEffectiveNovelChars(ch1s1ProseV2),
        continuationRounds: 0,
        segments: [
          {
            id: 'seg_v2_think',
            versionId: ver2Id,
            seqIndex: 0,
            kind: 'thinking',
            content:
              '校验锚点：1）视角严守沈砚限知，不越权直写谢青霜内心关于盐仓生还的秘密；2）体现左肩旧箭伤在阴雨天发木的细微动作；3）称呼严格遵守矩阵（公开场合互称“谢姑娘/沈公子”）；4）结尾定格在孤白灯悬念，禁止抽象总结尾。',
            seamDedupTrimmed: 0,
          },
          {
            id: 'seg_v2_beat',
            versionId: ver2Id,
            seqIndex: 1,
            kind: 'beat_plan',
            content:
              'Beat 1 (240字): 雨帘、炭火与入棚观察，暗嵌左肩微滞细节\nBeat 2 (360字): 粗茶试探与船资交锋\nBeat 3 (360字): 谢青霜点破竹柄断刀吞口铜饰，逼问青铜半符\nBeat 4 (240字): 沈砚挪灯错影，反点出江心“孤白灯”封江杀局',
            seamDedupTrimmed: 0,
          },
          {
            id: 'seg_v2_pre',
            versionId: ver2Id,
            seqIndex: 2,
            kind: 'meta_preamble',
            content: '好的，以下为您按慢镜头电影感重写这段雨夜对峙正文：\n\n',
            seamDedupTrimmed: 0,
          },
          {
            id: 'seg_v2_prose',
            versionId: ver2Id,
            seqIndex: 3,
            kind: 'prose_body',
            content: ch1s1ProseV2,
            seamDedupTrimmed: 0,
          },
        ],
        tokenUsage: {
          promptTokens: 2890,
          cachedPromptTokens: 2490,
          completionTokens: 590,
          reasoningTokens: 165,
          estimatedCostUsd: 0.0009,
        },
        createdAt: now - 3600_000 * 2,
      },
    ],
    activeVersionId: ver2Id,
    createdAt: now - 3600_000 * 3,
  };

  // Chapter 1 Scene 2: Author Meta Note (Strictly isolated from Export!)
  const metaNoteText =
    '💡 剧情备忘：下一段让两人被迫共乘芦苇荡暗渠小舟脱身，顺便在狭小船舱里埋下谢青霜右腕旧疤的伏笔，但千万别太早揭穿她是盐仓生还者！';
  const ch1s2Meta: SceneNode = {
    id: 'scene_ch1_meta_1',
    chapterId: 'ch_1',
    orderIndex: 1,
    nodeKind: 'meta_chat',
    includeInManuscript: false,
    authorInputCabin: {
      rawInput: metaNoteText,
      ast: parseDirectiveInput(metaNoteText),
      pinnedEntityIds: [],
    },
    generations: [],
    activeVersionId: null,
    createdAt: now - 3600_000,
  };

  // Chapter 2 (Volume 2): Listening Rain Pavilion confrontation
  const ch2s1Input = '第二章开篇：次日拂晓，雾锁听雨楼二层雅间，顾明澜摇扇品茗等候，暗桩来报第七渡只剩一滩熄灭的炭灰。【字数:600】【出场:顾明澜】【退场:沈砚,谢青霜】';
  const ch2s1Prose =
    '卯时初刻，江雾还未散透，听雨楼二层的雕花木窗已被水汽洇出深暗的边。\n\n' +
    '顾明澜坐在临窗紫檀椅上，黑狐裘松松搭在膝头，手里端着一只天青釉茶盏，并不急着喝，只用杯盖一下下撇着水面浮起的白毫。\n\n' +
    '楼梯口传来急促却竭力放轻的脚步声。湿透了衣摆的盐运司暗桩单膝点地，连帽檐上的雨水都顾不上抹：“大人，第七渡搜遍了。茶棚炭火已冷，芦苇荡东口少了一叶双桨小舟，没见着沈七的尸首，也没找见那位谢姑娘。”\n\n' +
    '顾明澜拨茶的手势稳稳停在半空，水面上荡开一圈极规整的细纹。\n\n' +
    '他将茶盏轻轻放回几案，慢条斯理理平官袍袖口的一道褶皱，语调反倒比方才更温和了几分：“慌什么。寒江水流急，一叶孤舟能漂出几里地？传信给北岸卡口——凡带伤、佩断刀、或持听雨楼铜牌者，一律留人问话。”\n\n' +
    '他微微偏头，望向雾气深处隐约浮现的北岸轮廓，笑意温润：“至于那半块旧铜……天黑之前，本司要亲眼见着它摆在这张桌上。”';
  const ch2VerId = 'ver_ch2_s1_v1';
  const ch2s1: SceneNode = {
    id: 'scene_ch2_1',
    chapterId: 'ch_2',
    orderIndex: 0,
    nodeKind: 'manuscript',
    includeInManuscript: true,
    authorInputCabin: {
      rawInput: ch2s1Input,
      ast: parseDirectiveInput(ch2s1Input),
      pinnedEntityIds: ['char_guminglan'],
    },
    generations: [
      {
        id: ch2VerId,
        sceneNodeId: 'scene_ch2_1',
        parentVersionId: null,
        versionIndex: 1,
        actualModelId: 'deepseek-chat',
        status: 'completed',
        finalProse: ch2s1Prose,
        isHumanEdited: false,
        charCount: countEffectiveNovelChars(ch2s1Prose),
        continuationRounds: 0,
        segments: [
          {
            id: 'seg_ch2_prose',
            versionId: ch2VerId,
            seqIndex: 0,
            kind: 'prose_body',
            content: ch2s1Prose,
            seamDedupTrimmed: 0,
          },
        ],
        tokenUsage: {
          promptTokens: 2450,
          cachedPromptTokens: 2050,
          completionTokens: 320,
          reasoningTokens: 0,
          estimatedCostUsd: 0.0006,
        },
        createdAt: now - 1800_000,
      },
    ],
    activeVersionId: ch2VerId,
    createdAt: now - 1800_000,
  };

  // 1:1 DynamicStateSnapshots bound to GenerationVersion IDs
  const v2State: Record<string, CharacterDynamicState> = JSON.parse(JSON.stringify(baselineState));
  v2State.char_shenyan.arousalLevel = 3;
  v2State.char_shenyan.relationships.char_xieqingshuang.affinity = 62;
  v2State.char_shenyan.relationships.char_xieqingshuang.trust = 48;
  v2State.char_shenyan.relationships.char_xieqingshuang.wariness = 55;
  v2State.char_xieqingshuang.arousalLevel = 3;
  v2State.char_xieqingshuang.conditionTags = ['袖藏薄刃', '察觉封江危机'];

  const versionSnapshots: Record<string, DynamicStateSnapshot> = {
    [prologueVerId]: {
      id: 'snap_pro_1',
      versionId: prologueVerId,
      createdAt: now - 3600_000 * 5,
      confirmStatus: 'baseline',
      characterStates: JSON.parse(JSON.stringify(baselineState)),
    },
    [ver1Id]: {
      id: 'snap_ch1_v1',
      versionId: ver1Id,
      createdAt: now - 3600_000 * 3,
      confirmStatus: 'accepted',
      characterStates: JSON.parse(JSON.stringify(baselineState)),
    },
    [ver2Id]: {
      id: 'snap_ch1_v2',
      versionId: ver2Id,
      createdAt: now - 3600_000 * 2,
      confirmStatus: 'accepted',
      characterStates: v2State,
    },
    [ch2VerId]: {
      id: 'snap_ch2_v1',
      versionId: ch2VerId,
      createdAt: now - 1800_000,
      confirmStatus: 'accepted',
      characterStates: v2State,
    },
  };

  const chapters: Record<string, Chapter> = {
    ch_prologue: {
      id: 'ch_prologue',
      bookId: 'book_hanjiang',
      volumeId: 'vol_1',
      title: '序章 渡口残灯',
      chapterKind: 'prologue',
      includeInExport: true,
      targetWordCount: 600,
      outlineChecklist: [
        { id: 'cl_p1', text: '奠定寒江暴雨氛围与旧伤伏笔', done: true },
        { id: 'cl_p2', text: '引出荒废茶棚里的温热粗陶碗', done: true },
      ],
      scenes: [prologueScene],
      summaryChunks: [],
    },
    ch_1: {
      id: 'ch_1',
      bookId: 'book_hanjiang',
      volumeId: 'vol_1',
      title: '青铜虎符',
      chapterKind: 'main',
      includeInExport: true,
      targetWordCount: 1500,
      outlineChecklist: [
        { id: 'cl_1', text: '茶棚雨夜首次交锋，互相试探底牌', done: true },
        { id: 'cl_2', text: '沈砚察觉江面“孤白灯”官府封江信号', done: true },
        { id: 'cl_3', text: '二人被迫弃大船改走芦苇荡暗渠小舟', done: false },
        { id: 'cl_4', text: '舟中疗伤拉扯，暗埋右腕刀疤线索', done: false },
      ],
      scenes: [ch1s1, ch1s2Meta],
      summaryChunks: [],
    },
    ch_2: {
      id: 'ch_2',
      bookId: 'book_hanjiang',
      volumeId: 'vol_2',
      title: '听雨楼对峙',
      chapterKind: 'main',
      includeInExport: true,
      targetWordCount: 1800,
      outlineChecklist: [
        { id: 'cl_2_1', text: '顾明澜听雨楼晨雾布控，锁定北岸卡口', done: true },
        { id: 'cl_2_2', text: '沈砚与谢青霜化装混入茶市反向设局', done: false },
      ],
      scenes: [ch2s1],
      summaryChunks: [],
    },
  };

  return {
    id: 'book_hanjiang',
    title: '寒江孤刃',
    author: '执笔人',
    genre: '古风武侠 · 悬疑权谋',
    synopsis:
      '三年前江宁盐仓一场大火，烧尽十二护仓卫性命，只余半块蚀刻军籍暗码的青铜虎符。子夜寒江暴雨，携断刀归来的沈砚与听雨楼掌柜谢青霜在第七渡口相遇——孤白灯亮起，封江杀局已合。',
    baseOutlinePrompt:
      '【作品总纲】《寒江孤刃》是一部冷峻克制的古风武侠悬疑长篇。背景设在晚明风格的江淮水网与两淮盐运司暗流之间。\n' +
      '【核心主线】沈砚持半块青铜虎符追查盐仓大火真相；谢青霜明面为听雨楼掌柜、暗寻父兄失踪线索；盐运司司主顾明澜奉命封江灭口。三方在寒江十二渡展开步步惊心的智斗与逃亡。\n' +
      '【情感基调】成年人之间的克制试探、利益掣肘与绝境相托，忌廉价狗血与降智直球。',
    stylePresetPrompt:
      '文风冷峻凝练、电影镜头感强，善用雨声、灯影、水汽、器物微响衬托心理潜台词；对白简短藏锋，绝不使用现代网络流行语和“嘴角勾起一抹不易察觉的弧度”等 AI 套话。',
    directiveOpenDelim: '【',
    directiveCloseDelim: '】',
    defaultTargetWords: 1500,
    enableAutoContinue: true,
    enableSummaryTailRollback: true,
    sceneScopedDirectives: [],
    volumes: [
      {
        id: 'vol_1',
        bookId: 'book_hanjiang',
        title: '卷一 · 寒江夜渡',
        volumeIndex: 1,
        includeInExport: true,
        chapterIds: ['ch_prologue', 'ch_1'],
      },
      {
        id: 'vol_2',
        bookId: 'book_hanjiang',
        title: '卷二 · 孤舟暗潮',
        volumeIndex: 2,
        includeInExport: true,
        chapterIds: ['ch_2'],
      },
    ],
    chapters,
    characters: [charShen, charXie, charGu],
    baselineState,
    versionSnapshots,
    lorebook,
    exportWhitelist: {},
    exportConfig: { ...DEFAULT_EXPORT_PRESET },
    tphCalibration: createDefaultTphCalibration(),
    createdAt: now - 3600_000 * 6,
    updatedAt: now,
  };
}

// ============================================================================
// 6 All-Genre Quick-Start Book Templates
// ============================================================================

export interface BookGenreTemplate {
  id: string;
  genre: string;
  defaultTitle: string;
  tagline: string;
  accentColor: string;
  badge: string;
  openDelim: string;
  closeDelim: string;
  buildBook: (customTitle?: string, customAuthor?: string) => Book;
}

function makeBookFromBlueprint(opts: {
  idPrefix: string;
  title: string;
  author: string;
  genre: string;
  synopsis: string;
  baseOutlinePrompt: string;
  stylePresetPrompt: string;
  openDelim?: string;
  closeDelim?: string;
  volumeTitle: string;
  chapterTitle: string;
  firstScenePrompt: string;
  firstSceneProse: string;
  characters: StaticPersonaAnchor[];
  baselineState: Record<string, CharacterDynamicState>;
  lorebook: LorebookEntry[];
  checklist: string[];
}): Book {
  const now = Date.now();
  const uid = `${opts.idPrefix}_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const volId = `vol_${uid}_1`;
  const chId = `ch_${uid}_1`;
  const scId = `sc_${uid}_1`;
  const verId = `ver_${uid}_1`;
  const openD = opts.openDelim ?? '【';
  const closeD = opts.closeDelim ?? '】';

  const scene: SceneNode = {
    id: scId,
    chapterId: chId,
    orderIndex: 0,
    nodeKind: 'manuscript',
    includeInManuscript: true,
    authorInputCabin: {
      rawInput: opts.firstScenePrompt,
      ast: parseDirectiveInput(opts.firstScenePrompt, openD, closeD),
      pinnedEntityIds: opts.characters.filter((c) => c.pinInLayer1).map((c) => c.id),
    },
    generations: [
      {
        id: verId,
        sceneNodeId: scId,
        parentVersionId: null,
        versionIndex: 1,
        actualModelId: 'template-seed',
        status: 'completed',
        finalProse: opts.firstSceneProse,
        isHumanEdited: false,
        charCount: countEffectiveNovelChars(opts.firstSceneProse),
        continuationRounds: 0,
        segments: [
          {
            id: `seg_${verId}_0`,
            versionId: verId,
            seqIndex: 0,
            kind: 'prose_body',
            content: opts.firstSceneProse,
            seamDedupTrimmed: 0,
          },
        ],
        createdAt: now,
      },
    ],
    activeVersionId: verId,
    createdAt: now,
  };

  return {
    id: `book_${uid}`,
    title: opts.title,
    author: opts.author || '执笔人',
    genre: opts.genre,
    synopsis: opts.synopsis,
    baseOutlinePrompt: opts.baseOutlinePrompt,
    stylePresetPrompt: opts.stylePresetPrompt,
    directiveOpenDelim: openD,
    directiveCloseDelim: closeD,
    defaultTargetWords: 1500,
    enableAutoContinue: true,
    enableSummaryTailRollback: true,
    sceneScopedDirectives: [],
    volumes: [
      {
        id: volId,
        bookId: `book_${uid}`,
        title: opts.volumeTitle,
        volumeIndex: 1,
        includeInExport: true,
        chapterIds: [chId],
      },
    ],
    chapters: {
      [chId]: {
        id: chId,
        bookId: `book_${uid}`,
        volumeId: volId,
        title: opts.chapterTitle,
        chapterKind: 'main',
        includeInExport: true,
        targetWordCount: 1500,
        outlineChecklist: opts.checklist.map((text, idx) => ({
          id: `cl_${uid}_${idx}`,
          text,
          done: idx === 0,
        })),
        scenes: [scene],
        summaryChunks: [],
      },
    },
    characters: opts.characters,
    baselineState: opts.baselineState,
    versionSnapshots: {
      [verId]: {
        id: `snap_${verId}`,
        versionId: verId,
        createdAt: now,
        confirmStatus: 'baseline',
        characterStates: JSON.parse(JSON.stringify(opts.baselineState)),
      },
    },
    lorebook: opts.lorebook,
    exportWhitelist: {},
    exportConfig: { ...DEFAULT_EXPORT_PRESET },
    tphCalibration: createDefaultTphCalibration(),
    createdAt: now,
  updatedAt: now,
  };
}

export const BOOK_GENRE_TEMPLATES: BookGenreTemplate[] = [
  {
    id: 'blank_free',
    genre: '自由创作 · 零预设',
    defaultTitle: '未命名作品',
    tagline: '纯空白画布：零预设大纲/角色/正文，100% 自由定义一切提示词与世界观',
    accentColor: '#475569',
    badge: '空白模板',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) => {
      const now = Date.now();
      const uid = `blank_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const volId = `vol_${uid}_1`;
      const chId = `ch_${uid}_1`;
      return {
        id: `book_${uid}`,
        title: title?.trim() || '未命名作品',
        author: author?.trim() || '执笔人',
        genre: '自由创作',
        synopsis: '',
        baseOutlinePrompt: '',
        stylePresetPrompt: '',
        customSystemPrompt: '',
        disableBuiltInProtocol: false,
        postHistoryPrompt: '',
        disableRefusalGuard: false,
        disableOutputScrubbing: false,
        directiveOpenDelim: '【',
        directiveCloseDelim: '】',
        defaultTargetWords: 2000,
        enableAutoContinue: true,
        enableSummaryTailRollback: true,
        sceneScopedDirectives: [],
        volumes: [
          {
            id: volId,
            bookId: `book_${uid}`,
            title: '第一卷',
            volumeIndex: 1,
            includeInExport: true,
            chapterIds: [chId],
          },
        ],
        chapters: {
          [chId]: {
            id: chId,
            bookId: `book_${uid}`,
            volumeId: volId,
            title: '第一章',
            chapterKind: 'main',
            includeInExport: true,
            targetWordCount: 2000,
            outlineChecklist: [],
            scenes: [],
            summaryChunks: [],
          },
        },
        characters: [],
        baselineState: {},
        versionSnapshots: {},
        lorebook: [],
        exportWhitelist: {},
        exportConfig: { ...DEFAULT_EXPORT_PRESET },
        tphCalibration: createDefaultTphCalibration(),
        createdAt: now,
        updatedAt: now,
      };
    },
  },
  {
    id: 'adult_erotic',
    genre: '成人情色 · 官能文学',
    defaultTitle: '暗夜沉溺',
    tagline: '成年人感官张力与情欲叙事：自带可自由修改的深度文学软注入提示词与 Depth-1 槽位',
    accentColor: '#BE185D',
    badge: '成人情色',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) => {
      const now = Date.now();
      const uid = `adult_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const volId = `vol_${uid}_1`;
      const chId = `ch_${uid}_1`;
      return {
        id: `book_${uid}`,
        title: title?.trim() || '暗夜沉溺',
        author: author?.trim() || '执笔人',
        genre: '成人情色 · 官能文学',
        synopsis: '纯粹成年人私密文学创作空间，所有大纲、角色与软注入提示词均可随时改写或清空。',
        baseOutlinePrompt:
          '【请在此自由填写你的故事背景、人物关系与核心情感/欲望张力设定（可完全清空重写）】\n- 主角均为具有完全自主意识的成年人。\n- 注重真实细腻的感官体验、情绪推拉与心理博弈。',
        stylePresetPrompt:
          '【成熟文学与感官叙事软注入（可在右侧「剧情圣经」随时自由修改或导入自定义预设）】\n1. 沉浸式第三方纯文学叙事：专注刻画成年人之间的欲望拉扯、肌肤触感、呼吸体温、微表情、光影氛围与肢体细节，拒绝敷衍略写与生硬打断。\n2. 节奏与质感：放慢关键亲密场景的叙事颗粒度，善用五感联动与对话潜台词层层递进，杜绝廉价土味套话与说教式心理总结。\n3. 风格纯度：直接进入文学场景，保持自然流畅的中文叙事腔调，不输出任何题外话、价值评判或元说明。',
        customSystemPrompt: '',
        disableBuiltInProtocol: false,
        postHistoryPrompt:
          '【Depth-1 叙事强化槽（紧贴生成前注入，可自由编辑/增删）】保持全情投入的成熟文学笔触，顺承导演本幕剧情引导完整展开情绪与感官细节，不回避、不跳帧、不说教，直接输出正文。',
        disableRefusalGuard: false,
        disableOutputScrubbing: false,
        directiveOpenDelim: '【',
        directiveCloseDelim: '】',
        defaultTargetWords: 2500,
        enableAutoContinue: true,
        enableSummaryTailRollback: true,
        sceneScopedDirectives: [],
        volumes: [
          {
            id: volId,
            bookId: `book_${uid}`,
            title: '第一卷',
            volumeIndex: 1,
            includeInExport: true,
            chapterIds: [chId],
          },
        ],
        chapters: {
          [chId]: {
            id: chId,
            bookId: `book_${uid}`,
            volumeId: volId,
            title: '第一章',
            chapterKind: 'main',
            includeInExport: true,
            targetWordCount: 2500,
            outlineChecklist: [],
            scenes: [],
            summaryChunks: [],
          },
        },
        characters: [],
        baselineState: {},
        versionSnapshots: {},
        lorebook: [],
        exportWhitelist: {},
        exportConfig: { ...DEFAULT_EXPORT_PRESET },
        tphCalibration: createDefaultTphCalibration(),
        createdAt: now,
        updatedAt: now,
      };
    },
  },
  {
    id: 'wuxia_mystery',
    genre: '古风悬疑权谋',
    defaultTitle: '雪夜长安录',
    tagline: '庙堂暗潮、江湖悬案与冷峻留白叙事',
    accentColor: '#31597A',
    badge: '古风权谋',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) =>
      makeBookFromBlueprint({
        idPrefix: 'wuxia',
        title: title?.trim() || '雪夜长安录',
        author: author?.trim() || '执笔人',
        genre: '古风悬疑权谋',
        synopsis: '大雪封城之夜，大理寺废卷库中一页失踪十年的旧案供词重现长安坊市。',
        baseOutlinePrompt:
          '盛唐风骨悬疑权谋。主角裴昭为大理寺评事，搭档西市古董商苏挽，在大雪封城的七十二时辰内追查户部度支银失踪案与十年前旧冤。',
        stylePresetPrompt:
          '古韵典雅却不晦涩，善用风雪、灯笼、官印、茶酒刻画阶层与权谋压迫感，注重逻辑推理与对白机锋。',
        volumeTitle: '卷一 · 朔雪封坊',
        chapterTitle: '残卷灯影',
        firstScenePrompt: '腊月二十四夜，大理寺废卷库烛火将尽，裴昭在灰烬中翻出一页盖有半枚朱印的供状。【字数:600】【冷冽悬疑感】',
        firstSceneProse:
          '腊月二十四的雪，落进朱雀大街时已没了声息。\n\n大理寺西庑的废卷库常年不见日头，冷得像一口封了泥的古井。裴昭披着褪了色的绯色官袍，指尖夹着一截将熄的牛油烛，在齐腰高的旧案木匣间缓缓挪步。\n\n在最底层的陈年灰絮里，他触到了一张触感异于寻常麻纸的澄心堂笺。火光凑近，纸角已被火舌舔去半寸，余下那半枚朱砂骑缝印却猩红刺目——印文赫然属于十年前便已满门抄斩的前任度支郎中。',
        characters: [
          {
            id: 'char_peizhao',
            personaVersion: 1,
            name: '裴昭',
            aliases: ['裴评事', '阿昭'],
            roleTier: 'protagonist',
            pinInLayer1: true,
            coreDrive: '恪守律法底线，查明十年前度支银案真相。',
            decisionHeuristic: '凡事讲人证物证链条，不为权贵虚言所动。',
            negativeConstraints: {
              behavioralTaboos: ['绝不私刑逼供', '绝不徇私销毁物证'],
              speechTaboos: ['哈哈哈哈', '本官觉得'],
              highArousalGuardrail: '震怒时反倒语气温文、条理森严，字字诛心。',
            },
            voiceFingerprint: {
              sentenceRhythm: '冷静缜密，层次分明',
              lexicalStyle: '唐代官场雅语与律令措辞',
              addressMatrix: {},
            },
            voiceAnchors: [
              { situation: '审讯权贵', line: '“大人不必急着抬出中书省的匾额，大理寺的卷宗，只认印信，不认门第。”', subtext: '寸步不让。' },
            ],
          },
        ],
        baselineState: {
          char_peizhao: {
            characterId: 'char_peizhao',
            storyTimeLabel: '腊月二十四 · 亥时',
            locationId: 'loc_dali_archive',
            locationDesc: '大理寺西庑废卷库',
            injuries: [],
            attire: '旧绯色官袍',
            conditionTags: ['彻夜查卷'],
            keyInventory: ['半页残烧供状', '大理寺腰牌'],
            surfaceMask: '沉稳守礼的寒门小官',
            innerTruth: '意识到此案牵连甚广，天亮前必有杀机',
            arousalLevel: 2,
            relationships: {},
            knownOrSuspected: [],
            activeBlindSpots: [],
          },
        },
        lorebook: [
          {
            id: 'lore_changan_curfew',
            title: '长安坊市宵禁律',
            primaryKeys: ['宵禁', '金吾卫', '坊门', '暮鼓'],
            content: '暮鼓响后闭坊门，金吾卫持戟巡街，无尚书省手令越坊者立斩不赦。',
            priority: 80,
            enabled: true,
          },
        ],
        checklist: ['废卷库发现半枚朱印供状', '金吾卫封坊前潜入西市访苏挽', '确认供状字迹与户部旧档的矛盾'],
      }),
  },
  {
    id: 'urban_tension',
    genre: '都市情感 · 心理张力',
    defaultTitle: '玻璃幕墙下的潮汐',
    tagline: '成年人克制拉扯、权力博弈与微妙分寸感',
    accentColor: '#A54361',
    badge: '都市张力',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) =>
      makeBookFromBlueprint({
        idPrefix: 'urban',
        title: title?.trim() || '玻璃幕墙下的潮汐',
        author: author?.trim() || '执笔人',
        genre: '都市情感 · 成人心理张力',
        synopsis: '并购重组谈判桌上，阔别五年的旧识隔着长桌重逢，各自手握足以掀翻对方的底牌。',
        baseOutlinePrompt:
          '现代都市商战与成年人情感拉扯。林清禾（投行并购总监）与周砚深（目标科技公司核心架构师兼前任）在42层写字楼谈判桌重逢。重点写理性克制下的情绪暗流、高唤醒护栏与权力天平摇摆。',
        stylePresetPrompt:
          '都市电影质感，注重细微动作（腕表反光、咖啡杯沿、电梯楼层跳动、呼吸停顿），极度克制，禁止直白油腻土味情话。',
        volumeTitle: '第一卷 · 尽调周期',
        chapterTitle: '四十二层暴雨',
        firstScenePrompt: '暴雨敲打42层落地窗，会议室散场后只剩林清禾与周砚深两人整理尽调文件夹。【字数:600】【克制拉扯，留白潜台词】',
        firstSceneProse:
          '暴雨斜劈在四十二层的双层中空玻璃上，把整座金融区的霓虹冲刷成一片失焦的流动光斑。\n\n冗长的首轮估值谈判终于散场。会议室空调开得偏低，长桌尽头只剩林清禾慢条斯理地合上深蓝色尽调卷宗，指节在金属夹扣上按下清脆的一声“咔哒”。\n\n对面的人没有动。周砚深靠在椅背里，修长手指转着那支未曾落笔的钢笔，目光平静地越过三米宽的胡桃木长桌：“五年不见，林总监连核对对赌条款时轻叩桌面的习惯，都没改。”',
        characters: [
          {
            id: 'char_linqinghe',
            personaVersion: 1,
            name: '林清禾',
            aliases: ['清禾', '林总监'],
            roleTier: 'protagonist',
            pinInLayer1: true,
            coreDrive: '独立主导本次三十亿并购案晋升合伙人，绝不让私人情绪干扰职业判断。',
            decisionHeuristic: '先控场、先给条款边界，用冷静专业的语调包裹内心波澜。',
            negativeConstraints: {
              behavioralTaboos: ['绝不在谈判场合失态落泪', '绝不为了私情泄露客户底价'],
              speechTaboos: ['霸道总裁', '女人你成功引起了我的注意'],
              highArousalGuardrail: '心跳失序时反而把声线放得更淡、距离拉得更开，用礼貌称呼重新筑墙。',
            },
            voiceFingerprint: {
              sentenceRhythm: '干脆利落，滴水不漏，偶有停顿暴露微妙锋芒',
              lexicalStyle: '现代金融职场用语自然融入日常对话',
              addressMatrix: {
                char_zhouyanshen: { public: '周先生', private: '周砚深', hostile: '周总' },
              },
            },
            voiceAnchors: [
              { situation: '被试探私情', line: '“习惯改不改不重要，周先生，重要的是附件三里的专利权归属，贵司还没给出解释。”', subtext: '强行拉回公事边界。' },
            ],
          },
          {
            id: 'char_zhouyanshen',
            personaVersion: 1,
            name: '周砚深',
            aliases: ['砚深', '周总'],
            roleTier: 'deuteragonist',
            pinInLayer1: true,
            coreDrive: '保住团队核心算法控制权，同时弄清五年前林清禾不辞而别的真正缘由。',
            decisionHeuristic: '表面散漫松弛，实则精准拿捏对方软肋，步步逼近却始终守着分寸。',
            negativeConstraints: {
              behavioralTaboos: ['绝不强迫肢体接触', '绝不用金钱羞辱对方'],
              speechTaboos: ['小丫头', '我的女人'],
              highArousalGuardrail: '情绪上涌时眼神沉静发暗，语速放慢，一针见血却留有余地。',
            },
            voiceFingerprint: {
              sentenceRhythm: '从容低沉，带一点若即若离的笃定',
              lexicalStyle: '精准克制，极少废话',
              addressMatrix: {
                char_linqinghe: { public: '林总监', private: '清禾', hostile: '林清禾' },
              },
            },
            voiceAnchors: [],
          },
        ],
        baselineState: {
          char_linqinghe: {
            characterId: 'char_linqinghe',
            storyTimeLabel: '周四 · 21:40',
            locationId: 'loc_conf_42f',
            locationDesc: '国贸中心 42 层 3 号会议室',
            injuries: [],
            attire: '剪裁利落的炭灰西装外套、米白真丝衬衫',
            conditionTags: ['咖啡因过量', '高度克制'],
            keyInventory: ['尽调卷宗', '加密 U 盘'],
            surfaceMask: '滴水不漏的投行精英',
            innerTruth: '重逢令旧伤隐隐作痛，却绝不能退后半步',
            arousalLevel: 3,
            relationships: {
              char_zhouyanshen: {
                targetCharId: 'char_zhouyanshen',
                affinity: 68,
                trust: 35,
                wariness: 72,
                powerDynamic: '针锋相对的并购甲乙方',
                currentStance: '极力维持公事距离',
              },
            },
            knownOrSuspected: [],
            activeBlindSpots: [
              {
                secretId: 'sec_five_years',
                summary: '周砚深早已知道五年前她离开是为了替重病母亲筹款签下竞业协议',
                status: 'unknown_blindspot',
                blindspotGuardrail: '林清禾此刻以为周砚深只当自己当年嫌贫爱富，绝不能提前知情',
              },
            ],
          },
        },
        lorebook: [],
        checklist: ['42层会议室散场后的双人试探', '地下车库偶遇暴雨被困同乘', '核查附件三专利权背后隐藏股东'],
      }),
  },
  {
    id: 'cyberpunk_noir',
    genre: '赛博朋克 · 暗黑科幻',
    defaultTitle: '霓虹雨与旧义体',
    tagline: '酸雨霓虹、义体故障与巨型财阀阴影',
    accentColor: '#5FA3FA',
    badge: '赛博科幻',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) =>
      makeBookFromBlueprint({
        idPrefix: 'cyber',
        title: title?.trim() || '霓虹雨与旧义体',
        author: author?.trim() || '执笔人',
        genre: '赛博朋克 · 暗黑科幻',
        synopsis: '2094年新海市下城区，义体黑医陆沉在一名失忆仿生人脑机插槽里，读出了一段已被财阀擦除的死人记忆。',
        baseOutlinePrompt:
          '冷硬派赛博朋克黑色侦探小说。下城区地下义体诊所医生陆沉卷入巨型企业「天穹生物」的意识上传黑幕。强调硬核硬件损耗感、神经排异痛感与冷酷黑色幽默。',
        stylePresetPrompt:
          '高对比度冷硬视觉描写：全息广告投影、臭氧焦味、合成咖啡苦味、过热散热风扇嗡鸣；句式利落带黑色电影韵味。',
        volumeTitle: 'ARCHIVE 01 · 酸雨街区',
        chapterTitle: '过热芯片',
        firstScenePrompt: '凌晨三点下城区酸雨不止，陆沉在地下诊所手术灯下给一名陌生访客拆解冒烟的颈后神经接口。【字数:500】',
        firstSceneProse:
          '凌晨三点的新海市下城区，酸雨顺着巨幅全息鲤鱼广告牌滑落，在积水里折射出廉价的洋红与靛青。\n\n地下诊所的无影灯发出老化镇流器特有的高频嗡鸣。陆沉戴着沾满合成机油的绝缘手套，用显微镊子挑开手术台上那名陌生女子颈后发烫的神经插槽盖板——一缕混着松香与焦蛋白味的蓝烟立刻冒了出来。\n\n监控屏上的波形猛地跳红。那不是普通的军用固件锁，而是一枚本该在三年前就彻底熔毁的「天穹生物」原型意识载体。',
        characters: [
          {
            id: 'char_luchen',
            personaVersion: 1,
            name: '陆沉',
            aliases: ['老陆', '陆医生'],
            roleTier: 'protagonist',
            pinInLayer1: true,
            coreDrive: '攒够免疫抑制剂费用，同时找出三年前吊销自己执照并夺走妹妹意识的真凶。',
            decisionHeuristic: '嘴上只认信用点，行动上却守着最后的医者底线。',
            negativeConstraints: {
              behavioralTaboos: ['绝不把活人当耗材卖给财阀实验室'],
              speechTaboos: ['亲爱的', '哇塞'],
              highArousalGuardrail: '越危急越冷静，习惯先检查手边工具电量与逃生通道。',
            },
            voiceFingerprint: {
              sentenceRhythm: '冷硬短句，夹杂义体维修行话',
              lexicalStyle: '黑色电影式自嘲与精准技术词汇',
              addressMatrix: {},
            },
            voiceAnchors: [],
          },
        ],
        baselineState: {
          char_luchen: {
            characterId: 'char_luchen',
            storyTimeLabel: '2094.11.03 · 03:12',
            locationId: 'loc_clinic',
            locationDesc: '九龙铁架下层 · 陆氏义体诊所',
            injuries: [
              { part: '左手旧型号义肢', severity: 'minor', functionalLimit: '高负载操作超过十分钟会轻微颤抖过热' },
            ],
            attire: '沾满油渍的防静电白大褂、战术目镜',
            conditionTags: ['缺觉', '神经稳态良好'],
            keyInventory: ['显微焊枪', '加密隔离读取器'],
            surfaceMask: '认钱不认人的黑市义体医生',
            innerTruth: '认出了芯片编号与当年妹妹的事故档案同一批次',
            arousalLevel: 2,
            relationships: {},
            knownOrSuspected: [],
            activeBlindSpots: [],
          },
        },
        lorebook: [
          {
            id: 'lore_skyline_bio',
            title: '天穹生物 · 意识载体协议',
            primaryKeys: ['天穹', '意识载体', '神经插槽', '原型芯片'],
            content: '巨型财阀天穹生物垄断上城区永生医疗，暗中在下城区测试未经审批的「零号灵魂覆写」芯片，凡接触过原型机的人均会被清道夫小队抹杀。',
            priority: 90,
            enabled: true,
          },
        ],
        checklist: ['拆解过热神经接口发现原型载体', '清道夫无人机逼近地下诊所', '唤醒失忆仿生人逃入旧地铁隧道'],
      }),
  },
  {
    id: 'western_fantasy',
    genre: '西幻史诗 · 炼金奇幻',
    defaultTitle: '灰烬王座编年',
    tagline: '失落古神、等效炼金契约与宏大世界观',
    accentColor: '#8B4E24',
    badge: '西幻史诗',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) =>
      makeBookFromBlueprint({
        idPrefix: 'fantasy',
        title: title?.trim() || '灰烬王座编年',
        author: author?.trim() || '执笔人',
        genre: '西幻史诗',
        synopsis: '第一纪元太阳熄灭后的第四百年，守钟人学徒在霜雾海岸拾起一枚仍在低语的余烬圣徽。',
        baseOutlinePrompt:
          '古典暗黑奇幻史诗。世界依靠十三座「燃炉高塔」维系光热，但北方燃炉正在熄灭。主角卡莱恩携带着违禁的旧日余烬，与被放逐的圣堂骑士踏上北境朝圣与弑神之路。',
        stylePresetPrompt:
          '厚重史诗感与诗意克制并存，避免翻译腔堆砌形容词，通过灰烬、霜铁、钟声、古老铭文构建奇幻实感。',
        volumeTitle: '第一卷 · 寒钟长鸣',
        chapterTitle: '余烬圣徽',
        firstScenePrompt: '霜雾笼罩灰烬港灯塔，第十三声寒钟敲响时，卡莱恩在冻僵的海鸥残骸旁捡到一枚温热的黑铁圣徽。【字数:500】',
        firstSceneProse:
          '当灰烬港的第十三声寒钟越过结冰的防波堤时，天空正落下细碎的灰雪。\n\n那不是真正的雪，而是三百里外北境燃炉耗尽最后一批秘银炭后飘来的余烬。卡莱恩裹紧磨损的粗呢斗篷，提着油灯沿石阶巡检潮线，却在半截沉船龙骨下看见一抹不合时宜的暗红微光。\n\n霜雪在它周围三寸处尽数融化。那是一枚铸着无目双翼的古老黑铁圣徽，握进掌心的瞬间，冰冷金属竟如活物心脏般搏动了一下。',
        characters: [
          {
            id: 'char_kael',
            personaVersion: 1,
            name: '卡莱恩',
            aliases: ['卡莱', '小守钟人'],
            roleTier: 'protagonist',
            pinInLayer1: true,
            coreDrive: '阻止灰烬港燃炉彻底熄灭，弄清父亲失踪前留下的铭文预言。',
            decisionHeuristic: '谨慎务实，尊重每一份代价，绝不盲目信任神谕。',
            negativeConstraints: {
              behavioralTaboos: ['绝不用无辜者生命献祭换取炼金火种'],
              speechTaboos: ['哦我的天哪', '酷毙了'],
              highArousalGuardrail: '直面古神低语时紧咬牙关默念守钟人戒律，保持清醒。',
            },
            voiceFingerprint: {
              sentenceRhythm: '沉静质朴，带有航海边陲人的克制',
              lexicalStyle: '典雅奇幻中文，忌生硬机翻味',
              addressMatrix: {},
            },
            voiceAnchors: [],
          },
        ],
        baselineState: {
          char_kael: {
            characterId: 'char_kael',
            storyTimeLabel: '灰历 412 年 · 霜降之夜',
            locationId: 'loc_ash_port',
            locationDesc: '灰烬港防波堤',
            injuries: [],
            attire: '磨损的灰褐色守钟人粗呢斗篷',
            conditionTags: ['掌心灼痕'],
            keyInventory: ['余烬黑铁圣徽', '防风鲸油灯'],
            surfaceMask: '普通港口守钟学徒',
            innerTruth: '圣徽的悸动正与自己血脉产生共鸣',
            arousalLevel: 2,
            relationships: {},
            knownOrSuspected: [],
            activeBlindSpots: [],
          },
        },
        lorebook: [
          {
            id: 'lore_furnace_tower',
            title: '十三燃炉高塔',
            primaryKeys: ['燃炉', '秘银炭', '寒钟', '灰烬港'],
            content: '熄日纪元后，人类文明仅能依附十三座燃炉高塔存活。高塔一旦熄灭，寒雾将在三日内将城邦化为死寂冰棺。',
            priority: 90,
            enabled: true,
          },
        ],
        checklist: ['防波堤拾获余烬圣徽', '审判庭黑船靠岸搜捕异端', '与放逐骑士约定北上燃炉废墟'],
      }),
  },
  {
    id: 'infinite_system',
    genre: '无限流 · 系统流（防误伤）',
    defaultTitle: '第零号副本：守夜人',
    tagline: '预设 {{}} 导演指令，100% 保护正文【叮！】系统弹窗',
    accentColor: '#276947',
    badge: '系统流 · {{}}',
    openDelim: '{{',
    closeDelim: '}}',
    buildBook: (title, author) =>
      makeBookFromBlueprint({
        idPrefix: 'sys',
        title: title?.trim() || '第零号副本：守夜人',
        author: author?.trim() || '执笔人',
        genre: '无限流 · 规则怪谈系统流',
        synopsis:
          '午夜零点，陆舟被拉入编号 000 的规则怪谈副本。本书特意将导演指令符设为 {{}}，使正文里的【叮！系统提示】在流式净化与导出阶段 100% 原样保留！',
        baseOutlinePrompt:
          '高智商规则怪谈无限流。主角陆舟冷静拆解副本死亡规则，善用系统判定漏洞反杀诡异。注意：正文中允许自然出现【叮！】、【规则一】等系统提示框，严禁将其当作元信息删去。',
        stylePresetPrompt:
          '节奏紧凑、悬念递进，规则条文冷峻诡异，心理推演逻辑严密，爽点落在智谋破局而非无脑数值碾压。',
        openDelim: '{{',
        closeDelim: '}}',
        volumeTitle: '第一卷 · 午夜公寓',
        chapterTitle: '隐藏规则',
        firstScenePrompt:
          '午夜零点整，电梯停在不存在的十四楼，陆舟视野里弹出淡蓝色系统提示框。{{字数:500}}{{保留系统弹窗质感，营造压迫悬念}}',
        firstSceneProse:
          '电梯顶灯连闪三下，猩红的楼层数字在“13”停顿了一秒，竟发出一声锈铁摩擦般的哀鸣，硬生生跳成了“14”。\n\n冷风从缓缓滑开的金属门缝里钻了进来，带着潮湿的消毒水味。陆舟没有迈步，而是第一时间垂眸看向视网膜角落骤然浮现的淡蓝光幕——\n\n【叮！欢迎进入第零号高危副本：白昼停滞的十四号公寓】\n【主线任务：存活至黎明 06:00，并找出“守夜人”缺席的真正原因】\n【警告：请务必遵守走廊墙面张贴的住户守则，切勿与穿红色雨衣的物业人员对视】\n\n陆舟盯着最后一行字，目光却落在走廊尽头那面微微反光的消防玻璃上。玻璃倒影里，他身后空无一人的电梯角落，正静静立着一把滴水的红伞。',
        characters: [
          {
            id: 'char_luzhou',
            personaVersion: 1,
            name: '陆舟',
            aliases: ['小陆', '零号玩家'],
            roleTier: 'protagonist',
            pinInLayer1: true,
            coreDrive: '打通十二座高危副本找回现实记忆，绝不沦为系统棋子。',
            decisionHeuristic: '逆向推敲每条规则的文字陷阱，用最小成本试探触发边界。',
            negativeConstraints: {
              behavioralTaboos: ['绝不盲从NPC口头指示而不核对书面规则'],
              speechTaboos: ['无敌了', '区区小鬼'],
              highArousalGuardrail: '遭遇贴脸灵异时强迫自己放慢呼吸，优先观察环境异常细节。',
            },
            voiceFingerprint: {
              sentenceRhythm: '冷静、理性、推演清晰',
              lexicalStyle: '现代悬疑口语与精准逻辑推演',
              addressMatrix: {},
            },
            voiceAnchors: [],
          },
        ],
        baselineState: {
          char_luzhou: {
            characterId: 'char_luzhou',
            storyTimeLabel: '副本时间 · 00:01',
            locationId: 'loc_apt_14f',
            locationDesc: '十四号公寓 · 14楼电梯厅',
            injuries: [],
            attire: '黑色连帽卫衣、运动鞋',
            conditionTags: ['理智值 98/100', '新手保护已失效'],
            keyInventory: ['机械怀表（停在05:59）', '空白便签本'],
            surfaceMask: '普通夜班程序员',
            innerTruth: '发现规则文本存在自相矛盾的漏洞',
            arousalLevel: 3,
            relationships: {},
            knownOrSuspected: [],
            activeBlindSpots: [],
          },
        },
        lorebook: [
          {
            id: 'lore_rule_14f',
            title: '十四号公寓住户守则（残缺）',
            primaryKeys: ['守则', '十四楼', '红伞', '守夜人', '物业'],
            content: '规则一：十四楼不存在物业巡逻；规则二：若听见敲门声三短一长，立刻关闭顶灯；规则三：守夜人只在钟表倒走时现身。',
            priority: 95,
            enabled: true,
          },
        ],
        checklist: ['电梯误入14楼并触发【叮！】系统提示', '破译消防玻璃里的红伞漏洞', '拿到1404室留下的第一份真守则'],
      }),
  },
  {
    id: 'crime_realism',
    genre: '现实主义 · 社会派罪案',
    defaultTitle: '江雾证词',
    tagline: '硬核刑侦勘查、证据链推演与人性暗面',
    accentColor: '#6A5B4B',
    badge: '社会罪案',
    openDelim: '【',
    closeDelim: '】',
    buildBook: (title, author) =>
      makeBookFromBlueprint({
        idPrefix: 'crime',
        title: title?.trim() || '江雾证词',
        author: author?.trim() || '执笔人',
        genre: '现实主义罪案',
        synopsis: '江城梅雨季，一座即将爆破拆除的旧造船厂干船坞里，发现了一具腕表停在十二年前的尸骨。',
        baseOutlinePrompt:
          '严谨社会派刑侦悬疑。市局重案支队副队长陈默与法医秦岚围绕旧船厂十二年前失踪案展开抽丝剥茧的调查。重点在于信息差盲区控制、物证时间线核对与克制冷峻的市井质感。',
        stylePresetPrompt:
          '纪实克制、接地气的中国北方/长江沿岸城市质感，对白自然有烟火气，严格遵循刑侦勘查逻辑，忌神探开挂。',
        volumeTitle: '卷一 · 干船坞',
        chapterTitle: '停摆的梅花表',
        firstScenePrompt: '清晨江雾未散，旧船厂警戒线内，陈默蹲在泥泞的干船坞底部查看法医递来的物证袋。【字数:500】',
        firstSceneProse:
          '梅雨刚歇的江城潮得能拧出水。旧造船厂三号干船坞四周已经拉起黄黑警戒带，几台准备进场爆破的挖掘机熄着火，像几头沉默的铁兽停在斜坡上方。\n\n陈默把烟夹在耳后，套上蓝色鞋套踩进满是铁锈与淤泥的坞底。法医秦岚正用镊子从一团板结的油毡布里挑出一块表盘发黄的老式机械表，放进透明物证袋递了过来。\n\n“不是近期抛尸。”秦岚摘下沾泥的乳胶手套，声音隔着口罩发闷，“表壳内侧有2014年厂庆刻字，发条卡死在九月十七号夜里十一点零五分。但奇怪的是——当年厂里报的失踪名单里，并没有这个人。”',
        characters: [
          {
            id: 'char_chenmo',
            personaVersion: 1,
            name: '陈默',
            aliases: ['陈队', '老陈'],
            roleTier: 'protagonist',
            pinInLayer1: true,
            coreDrive: '不放过任何一桩悬而未决的旧案，给无名死者一个交代。',
            decisionHeuristic: '只信物证、口供交叉印证与实地走访，绝不先入为主。',
            negativeConstraints: {
              behavioralTaboos: ['绝不违反勘查流程', '绝不凭直觉定罪'],
              speechTaboos: ['凶手就是你', '真相只有一个'],
              highArousalGuardrail: '线索受阻时沉默抽支没点的烟，回头重翻原始笔录找遗漏。',
            },
            voiceFingerprint: {
              sentenceRhythm: '朴实干练，少废话，偶尔带点老刑警的冷幽默',
              lexicalStyle: '写实现代口语与刑侦专业术语自然结合',
              addressMatrix: {},
            },
            voiceAnchors: [],
          },
        ],
        baselineState: {
          char_chenmo: {
            characterId: 'char_chenmo',
            storyTimeLabel: '6月18日 · 07:35',
            locationId: 'loc_shipyard_3',
            locationDesc: '滨江旧造船厂 · 三号干船坞',
            injuries: [],
            attire: '深蓝冲锋衣、沾泥皮靴、蓝色勘查鞋套',
            conditionTags: ['一夜未眠'],
            keyInventory: ['勘查记录本', '物证袋（2014年梅花表）'],
            surfaceMask: '疲惫沉稳的老刑警',
            innerTruth: '2014年九月正好是厂区改制清账前夜，绝非巧合',
            arousalLevel: 2,
            relationships: {},
            knownOrSuspected: [],
            activeBlindSpots: [],
          },
        },
        lorebook: [
          {
            id: 'lore_shipyard_2014',
            title: '滨江造船厂2014改制旧档',
            primaryKeys: ['造船厂', '2014', '梅花表', '改制', '干船坞'],
            content: '2014年9月滨江造船厂推进资产剥离，财务科长与两名焊工在同期办理离职后音讯全无，厂方曾向家属宣称其南下打工。',
            priority: 90,
            enabled: true,
          },
        ],
        checklist: ['干船坞发现停在2014年的老式机械表', '走访留守门卫核对当年离职名单', '比对DNA与当年失踪财务人员家属样本'],
      }),
  },
];

// ============================================================================
// High-Fidelity Offline Demo Mock Streaming Engine
// Feeds authentic chunks through REAL StreamGuardFSM & auto-continuation loop!
// ============================================================================

export function buildDemoMockRawStream(params: {
  book: Book;
  plotGuidance: string;
  softInstructions: string[];
  targetWords: number;
  round: number;
  isRewrite: boolean;
  povName?: string;
  activeCharNames: string[];
  includeSamplePreamble?: boolean;
}): { thinking: string; body: string } {
  const {
    book,
    plotGuidance,
    softInstructions,
    targetWords,
    round,
    isRewrite,
    povName,
    activeCharNames,
    includeSamplePreamble = false,
  } = params;

  const leadA = activeCharNames[0] || book.characters[0]?.name || '沈砚';
  const leadB = activeCharNames[1] || book.characters[1]?.name || '谢青霜';
  const isSystemGenre = book.directiveOpenDelim !== '【';

  const guidancePreview = (plotGuidance || '顺承上文推进当前场面').slice(0, 46);
  const softPreview = softInstructions.length > 0 ? softInstructions.join('；') : '克制电影感与感官细节';

  const thinking =
    round === 0
      ? `[离线仿真演示模式] 正在按 4 层 Prompt 金字塔规划本轮叙事：\n` +
        `1. 场景聚焦：「${guidancePreview}」；出场角色：${activeCharNames.join('、') || leadA}；视角锁：${povName || leadA}。\n` +
        `2. 导演软指令已内化执行（绝不复读）：${softPreview}。\n` +
        `3. 目标有效字数约 ${targetWords} 字，避免说教式总结尾，收束在具象感官与未尽台词上。`
      : `[离线仿真 · 第 ${round + 1} 轮无缝续写] 已复用 98% 前缀缓存，紧接上文衔接处补齐剩余字数并深化冲突层次。`;

  const preamble =
    includeSamplePreamble && round === 0
      ? '好的，下面为您按要求继续创作正文：\n\n'
      : '';

  // Rich literary demo paragraphs tailored to genre & round
  if (isSystemGenre) {
    const sysParas = [
      `走廊深处的应急灯发出滋滋电流声，忽明忽暗地照亮墙面剥落的绿漆。${leadA}指尖抵着冰凉的铁门，听见门外那串本该远去的脚步声竟在三步之外戛然而止。`,
      `【叮！检测到异常规则污染，当前场景理智消耗速度提升 20%】\n【隐藏提示：镜面中的物体不会主动跨越门槛，除非你先喊出它的称谓】`,
      `${leadA}没有回头，反而微微侧身，借着消防玻璃的反光看清了走廊尽头那只缓缓转动的生锈门把手。水渍从门缝底下渗进来，沿着地砖缝隙画出一道极规整的直线，却在距离鞋尖半寸的位置停住。`,
      `“规律对上了。”他压低声音，将停摆的机械怀表攥紧在掌心，“不是不能看——是不能在灯灭的那一秒看。”话音未落，头顶日光灯管猛地暗了一瞬，消防通道的铁门无风自开。`,
    ];
    return {
      thinking,
      body: preamble + sysParas.join('\n\n'),
    };
  }

  const roundZeroParas: string[] = [
    isRewrite
      ? `雨势陡然急了起来，像是无数碎银斜砸在腐朽的檐瓦上，连棚内那点将熄的炭火都被潮气压低了半分。${leadA}没有急着接话，只将指尖覆在冰凉的桌面纹理上，听着水声里夹杂的一丝异样桨响。`
      : `风卷着湿冷的江雾灌进棚来，把那盏青琉璃灯吹得剧烈一晃，光影在两人之间斜斜切开一道明暗界线。${leadA}目光微沉，沿着方才的思绪稳稳压住呼吸，指节在袖缘轻抵了一瞬。`,
    `${leadB}察觉到那道细微的停顿，却未声张，只顺势将手中物件往暗影里收了半寸。“你方才说的那一步，听起来倒像是替旁人算好的局。”她声线平缓，尾音却如刃尖掠过瓷沿，“可眼下退路只剩一条，你真打算把筹码全押在这阵夜雾里？”`,
    `四周一时只剩雨脚敲打芦苇与水面起伏的声响。${leadA}缓缓抬眼，将窗外那片漆黑天色尽收眼底，肩头隐隐发紧的旧钝痛反倒令头脑愈发清明。“押不押，由不得我们选。”他低声道，抬手吹熄了桌角将尽的灯芯，“听见没有？下游第三道转弯处，水声已经乱了。”`,
    `灯灭的刹那，黑暗如潮水般涌满整座空间。唯有门外雨幕映入的一线惨白微光，勾勒出${leadB}迅速起身的利落剪影。她反手扣住暗扣，在擦肩而过的半步距离里极轻地丢下一句：“跟紧。过了芦苇荡那口暗渠，咱们再算刚才那笔账。”`,
  ];

  const roundContParas: string[] = [
    `踏出檐下的瞬间，冰凉雨水立刻顺着领口灌进来。脚下泥地湿滑得几乎站不住脚，${leadA}却借着枯苇根部借力一蹬，身形贴着半人高的苇丛无声掠出三丈，连衣摆带起的水花都被漫天雨声吞没。`,
    `远处江心忽然亮起一排昏黄火把，官船吃水沉重，正顺着风向缓缓逼近浅滩。号角未吹，只有弓弦绷紧时极细微的木筋轻响隔水传来。${leadB}伏在暗渠石墩后，指尖沾了点湿泥抹在腕间泛白的旧疤上，回头递来一个冷冽的眼色。`,
    `“三息之后，左岸芦苇会起火。”她贴近半寸，温热气息被雨夜冷风瞬间吹散，“那是他们逼人现身的老法子。水下那条暗船只能承两个人，你若现在反悔，还来得及自己往东林里撤。”`,
    `${leadA}只把腰间那截缠满旧麻绳的竹柄往怀里拢了拢，率先翻身滑入齐膝深的冰冷渠水，朝她伸出尚能发力的右手：“少废话。下来。”`,
  ];

  const roundTwoParas: string[] = [
    `小舟离岸不过十余丈，东侧滩头果然腾起一道惨橘色火光，湿透的芦苇烧出滚滚浓烟，借着江风直扑过来，反倒替暗渠里的孤舟拉起一道天然帷幕。`,
    `舱底积着半寸冰水，舟身窄得几乎容不下两人并肩。每次浪头拍打船帮，木板便发出低沉的吱呀声。${leadB}握紧短桨稳住舵向，借着远处火光余晕，忽地瞥见${leadA}左袖口渗出一线极淡的暗红，在湿透的青布上缓缓晕开。`,
    `她划水的动作微不可察地缓了半拍，却没有立刻点破，只从怀中摸出一只巴掌大的青釉瓷瓶，反手丢进他膝头。“别弄脏了我的船。”她目视前方漆黑水道，语声冷淡依旧，“北岸还有三里水路，你若半道晕过去，我可不负责把你拖上岸。”`,
  ];

  let selected = round === 0 ? [...roundZeroParas] : round === 1 ? [...roundContParas] : [...roundTwoParas];

  // If user requested a short turn (< 500 words), trim smoothly; if long (>= 2000) in round 0,
  // intentionally keep round 0 around ~700 chars so the user can witness REAL Auto-Continuation Loop!
  if (targetWords <= 550 && round === 0) {
    selected = selected.slice(0, 2);
  }

  return {
    thinking,
    body: preamble + selected.join('\n\n'),
  };
}

export function buildDemoInlineRewrite(selectedText: string, instruction: string): string {
  const clean = selectedText.trim();
  if (!clean) return selectedText;
  if (/精炼|精简|压缩/.test(instruction)) {
    const sentences = clean.split(/(?<=[。！？])/).filter((s) => s.trim());
    if (sentences.length > 1) {
      return sentences.slice(0, Math.max(1, Math.ceil(sentences.length * 0.65))).join('');
    }
    return clean.replace(/微微|不禁|缓缓|轻轻/g, '');
  }
  if (/扩写|感官|细节|慢镜头/.test(instruction)) {
    return `${clean}雨气顺着衣领往骨缝里钻，远岸潮声沉闷如鼓，灯火在湿润空气里晕出一圈微颤的昏黄毛边。`;
  }
  if (/去AI|去套话|自然/.test(instruction)) {
    return clean
      .replace(/嘴角勾起一抹不易察觉的弧度/g, '唇线极淡地牵动了一下')
      .replace(/眼底闪过一丝复杂/g, '目光在原地滞了半息')
      .replace(/空气仿佛凝固了/g, '屋里一时只剩炭火噼啪的轻响');
  }
  return clean.replace(/。$/, '——话音未落，檐外骤雨已把最后半声余韵彻底碾碎。');
}

export function buildDemoPostTurnAnalysisJson(book: Book, prose: string): string {
  const leadA = book.characters[0];
  const leadB = book.characters[1];
  const snippet = prose.trim().slice(0, 44);
  const deltas = [
    {
      id: `demo_delta_${Date.now().toString(36)}_1`,
      kind: 'ATTIRE_OR_CONDITION_UPDATE',
      targetCharId: leadA?.id ?? 'char_shenyan',
      summary: `${leadA?.name ?? '主角'}在雨夜交锋后状态转为“高度警觉 / 准备突围”`,
      beforeValue: '常态试探',
      afterValue: '高度警觉，已察觉敌方封锁动向',
      evidenceQuote: snippet || '风卷着湿冷的江雾灌进棚来',
      confidence: 0.91,
    },
    ...(leadA && leadB
      ? [
          {
            id: `demo_delta_${Date.now().toString(36)}_2`,
            kind: 'RELATIONSHIP_DELTA',
            targetCharId: leadA.id,
            relatedCharId: leadB.id,
            summary: `${leadA.name}与${leadB.name}在危机下形成临时同盟，信任度 +4，戒备度 -3`,
            beforeValue: '试探掣肘',
            afterValue: '险境暂携，暗留后手',
            evidenceQuote: prose.trim().slice(-48) || snippet,
            confidence: 0.87,
          },
        ]
      : []),
  ];

  return JSON.stringify({ deltas, oocIssues: [] }, null, 2);
}
