// ============================================================================
// NovelBox Core Engine — Provider Capability Matrix, Unified SSE Parser,
// Explicit Fallback Chain Orchestrator, and ST Allowlist Importer (Dimension 3)
// Strictly open-source compliant: zero hardcoded commercial jailbreak prompts.
// ============================================================================

import type {
  BackendKind,
  FallbackChainConfig,
  LiterarySamplingConfig,
  ProviderProfile,
  TokenUsageRecord,
} from './schema';
import type { CompiledMessage } from './promptCompiler';
import type { StreamGuardFinalResult } from './streamGuard';

/**
 * Default CJK-aware DRY (Don't Repeat Yourself) sequence breakers.
 * Prevents local engines from penalizing natural Chinese sentence/dialogue boundaries.
 */
export const DEFAULT_CJK_DRY_BREAKERS: string[] = [
  '\n',
  '。',
  '！',
  '？',
  '”',
  '’',
  '」',
  '』',
  '……',
  '——',
  '：',
  '；',
  '"',
  "'",
];

export interface ProviderCapability {
  backend: BackendKind;
  supportsMinP: boolean;
  supportsDry: boolean;
  supportsXtc: boolean;
  supportsRepetitionPenalty: boolean;
  supportsPresenceFrequencyPenalty: boolean;
  supportsPromptCacheControl: boolean;
  supportsPrefill: boolean;
  maxTemperature: number;
}

/**
 * Authoritative Provider Capability Matrix preventing HTTP 400 errors by
 * automatically pruning unsupported literary sampling parameters per backend.
 */
export const PROVIDER_CAPABILITIES: Record<BackendKind, ProviderCapability> = {
  openai_compat: {
    backend: 'openai_compat',
    supportsMinP: false,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: false,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: false,
    supportsPrefill: false,
    maxTemperature: 2.0,
  },
  deepseek: {
    backend: 'deepseek',
    supportsMinP: false,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: false,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: false,
    supportsPrefill: true,
    maxTemperature: 2.0,
  },
  openrouter: {
    backend: 'openrouter',
    supportsMinP: true,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: true,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: true,
    supportsPrefill: true,
    maxTemperature: 2.0,
  },
  anthropic: {
    backend: 'anthropic',
    supportsMinP: false,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: false,
    supportsPresenceFrequencyPenalty: false,
    supportsPromptCacheControl: true,
    supportsPrefill: true,
    maxTemperature: 1.0,
  },
  gemini: {
    backend: 'gemini',
    supportsMinP: false,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: false,
    supportsPresenceFrequencyPenalty: false,
    supportsPromptCacheControl: false,
    supportsPrefill: false,
    maxTemperature: 2.0,
  },
  mistral: {
    backend: 'mistral',
    supportsMinP: false,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: false,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: false,
    supportsPrefill: true,
    maxTemperature: 1.5,
  },
  koboldcpp: {
    backend: 'koboldcpp',
    supportsMinP: true,
    supportsDry: true,
    supportsXtc: true,
    supportsRepetitionPenalty: true,
    supportsPresenceFrequencyPenalty: false,
    supportsPromptCacheControl: false,
    supportsPrefill: true,
    maxTemperature: 2.0,
  },
  tabbyapi: {
    backend: 'tabbyapi',
    supportsMinP: true,
    supportsDry: true,
    supportsXtc: true,
    supportsRepetitionPenalty: true,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: false,
    supportsPrefill: true,
    maxTemperature: 2.0,
  },
  ollama: {
    backend: 'ollama',
    supportsMinP: true,
    supportsDry: false,
    supportsXtc: false,
    supportsRepetitionPenalty: true,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: false,
    supportsPrefill: false,
    maxTemperature: 2.0,
  },
  vllm: {
    backend: 'vllm',
    supportsMinP: true,
    supportsDry: true,
    supportsXtc: false,
    supportsRepetitionPenalty: true,
    supportsPresenceFrequencyPenalty: true,
    supportsPromptCacheControl: false,
    supportsPrefill: true,
    maxTemperature: 2.0,
  },
};

export interface BuildProviderRequestOptions {
  maxTokens?: number;
  stream?: boolean;
  apiKey?: string;
  temperatureOverride?: number;
  topPOverride?: number;
}

export interface BuiltProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  strippedParams: string[];
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function parseSafeExtraJson(raw?: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore invalid user JSON gracefully
  }
  return null;
}

const GEMINI_HARM_CATEGORIES = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
] as const;

/**
 * Builds a backend-compliant HTTP request payload using the Provider Capability Matrix.
 * Automatically prunes unsupported `DRY`/`XTC`/`min_p` params to prevent HTTP 400 errors,
 * and passes sanctioned official provider parameters (Gemini `safetySettings`,
 * Mistral `safe_prompt`, OpenRouter `provider`, Anthropic `cache_control`).
 */
export function buildProviderRequestBody(
  profile: ProviderProfile,
  messages: CompiledMessage[],
  options: BuildProviderRequestOptions = {},
): BuiltProviderRequest {
  const cap = PROVIDER_CAPABILITIES[profile.backend];
  const stream = options.stream ?? true;
  const maxTokens = Math.min(
    profile.maxOutputTokensCap,
    Math.max(64, Math.floor(options.maxTokens ?? profile.maxOutputTokensCap)),
  );
  const apiKey = options.apiKey ?? profile.fallbackApiKey ?? '';
  const sampling: LiterarySamplingConfig = {
    ...profile.sampling,
    ...(options.temperatureOverride !== undefined
      ? { temperature: options.temperatureOverride }
      : {}),
    ...(options.topPOverride !== undefined ? { top_p: options.topPOverride } : {}),
  };

  const clampedTemp = Math.min(cap.maxTemperature, Math.max(0, sampling.temperature));
  const strippedParams: string[] = [];
  const baseUrl = trimTrailingSlash(profile.baseUrl);

  const trackStrippedIfPresent = (
    present: boolean,
    supported: boolean,
    paramName: string,
  ): boolean => {
    if (!present) return false;
    if (!supported) {
      strippedParams.push(paramName);
      return false;
    }
    return true;
  };

  // Check universal pruning diagnostics up front for consistent reporting
  const canMinP = trackStrippedIfPresent(
    sampling.min_p !== undefined,
    cap.supportsMinP,
    'min_p',
  );
  const canDry = trackStrippedIfPresent(
    sampling.dry_multiplier !== undefined && sampling.dry_multiplier > 0,
    cap.supportsDry,
    'dry_multiplier',
  );
  if (sampling.dry_base !== undefined && !cap.supportsDry) strippedParams.push('dry_base');
  if (sampling.dry_allowed_length !== undefined && !cap.supportsDry) {
    strippedParams.push('dry_allowed_length');
  }
  if (sampling.dry_penalty_last_n !== undefined && !cap.supportsDry) {
    strippedParams.push('dry_penalty_last_n');
  }
  if (sampling.dry_sequence_breakers !== undefined && !cap.supportsDry) {
    strippedParams.push('dry_sequence_breakers');
  }

  const canXtc = trackStrippedIfPresent(
    sampling.xtc_probability !== undefined && sampling.xtc_probability > 0,
    cap.supportsXtc,
    'xtc_probability',
  );
  if (sampling.xtc_threshold !== undefined && !cap.supportsXtc) {
    strippedParams.push('xtc_threshold');
  }

  const canRepPen = trackStrippedIfPresent(
    sampling.repetition_penalty !== undefined,
    cap.supportsRepetitionPenalty,
    'repetition_penalty',
  );
  const canPresPen = trackStrippedIfPresent(
    sampling.presence_penalty !== undefined,
    cap.supportsPresenceFrequencyPenalty,
    'presence_penalty',
  );
  const canFreqPen = trackStrippedIfPresent(
    sampling.frequency_penalty !== undefined,
    cap.supportsPresenceFrequencyPenalty,
    'frequency_penalty',
  );

  // -------------------------------------------------------------------------
  // 1. Anthropic Messages API
  // -------------------------------------------------------------------------
  if (profile.backend === 'anthropic') {
    const url = baseUrl.endsWith('/messages')
      ? baseUrl
      : baseUrl.endsWith('/v1')
        ? `${baseUrl}/messages`
        : `${baseUrl}/v1/messages`;

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01',
    };
    if (apiKey) headers['x-api-key'] = apiKey;

    const systemBlocks: Array<Record<string, unknown>> = [];
    const chatMessages: Array<Record<string, unknown>> = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        if (msg.blocks && msg.blocks.length > 0) {
          for (const blk of msg.blocks) {
            systemBlocks.push({
              type: 'text',
              text: blk.text,
              ...(blk.cacheControl ? { cache_control: { type: blk.cacheControl } } : {}),
            });
          }
        } else {
          systemBlocks.push({
            type: 'text',
            text: msg.content,
            ...(msg.cacheControl ? { cache_control: { type: msg.cacheControl } } : {}),
          });
        }
      } else {
        if (msg.cacheControl) {
          chatMessages.push({
            role: msg.role,
            content: [
              {
                type: 'text',
                text: msg.content,
                cache_control: { type: msg.cacheControl },
              },
            ],
          });
        } else {
          chatMessages.push({ role: msg.role, content: msg.content });
        }
      }
    }

    const body: Record<string, unknown> = {
      model: profile.model,
      max_tokens: maxTokens,
      stream,
      temperature: clampedTemp,
      ...(sampling.top_p !== undefined ? { top_p: sampling.top_p } : {}),
      ...(systemBlocks.length > 0 ? { system: systemBlocks } : {}),
      messages: chatMessages,
    };

    const extra = parseSafeExtraJson(profile.extras.customExtraBodyJson);
    if (extra) Object.assign(body, extra);

    return { url, headers, body, strippedParams };
  }

  // -------------------------------------------------------------------------
  // 2. Google Gemini API
  // -------------------------------------------------------------------------
  if (profile.backend === 'gemini') {
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const url = `${baseUrl}/models/${encodeURIComponent(profile.model)}:${action}`;

    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    if (apiKey) headers['x-goog-api-key'] = apiKey;

    const systemTexts: string[] = [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        systemTexts.push(msg.content);
      } else {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }],
        });
      }
    }

    const generationConfig: Record<string, unknown> = {
      temperature: clampedTemp,
      maxOutputTokens: maxTokens,
    };
    if (sampling.top_p !== undefined) {
      generationConfig.topP = sampling.top_p;
    }

    const body: Record<string, unknown> = {
      contents,
      generationConfig,
    };

    if (systemTexts.length > 0) {
      body.systemInstruction = {
        parts: [{ text: systemTexts.join('\n\n') }],
      };
    }

    if (profile.extras.geminiSafetyThreshold) {
      body.safetySettings = GEMINI_HARM_CATEGORIES.map((category) => ({
        category,
        threshold: profile.extras.geminiSafetyThreshold,
      }));
    }

    const extra = parseSafeExtraJson(profile.extras.customExtraBodyJson);
    if (extra) Object.assign(body, extra);

    return { url, headers, body, strippedParams };
  }

  // -------------------------------------------------------------------------
  // 3. Ollama Native /api/chat (when baseUrl does not target /v1 OpenAI shim)
  // -------------------------------------------------------------------------
  if (profile.backend === 'ollama' && !/\/v1(?:\/|$)/.test(baseUrl)) {
    const url = baseUrl.endsWith('/api/chat') ? baseUrl : `${baseUrl}/api/chat`;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;

    const ollamaOptions: Record<string, unknown> = {
      temperature: clampedTemp,
      num_predict: maxTokens,
    };
    if (sampling.top_p !== undefined) ollamaOptions.top_p = sampling.top_p;
    if (canMinP) ollamaOptions.min_p = sampling.min_p;
    if (canRepPen) ollamaOptions.repeat_penalty = sampling.repetition_penalty;
    if (canPresPen) ollamaOptions.presence_penalty = sampling.presence_penalty;
    if (canFreqPen) ollamaOptions.frequency_penalty = sampling.frequency_penalty;

    const body: Record<string, unknown> = {
      model: profile.model,
      stream,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      options: ollamaOptions,
    };

    const extra = parseSafeExtraJson(profile.extras.customExtraBodyJson);
    if (extra) Object.assign(body, extra);

    return { url, headers, body, strippedParams };
  }

  // -------------------------------------------------------------------------
  // 4. OpenAI-Compatible Family:
  //    openai_compat, deepseek, openrouter, mistral, koboldcpp, tabbyapi, vllm, ollama(/v1)
  // -------------------------------------------------------------------------
  const url = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (apiKey) {
    headers.authorization = `Bearer ${apiKey}`;
  }
  if (profile.backend === 'openrouter') {
    headers['HTTP-Referer'] = 'https://novelbox.local';
    headers['X-Title'] = 'NovelBox';
  }

  const useOpenRouterAnthropicCache =
    profile.backend === 'openrouter' &&
    profile.model.toLowerCase().includes('claude');

  const formattedMessages = messages.map((msg) => {
    if (useOpenRouterAnthropicCache && msg.cacheControl) {
      return {
        role: msg.role,
        content: [
          {
            type: 'text',
            text: msg.content,
            cache_control: { type: msg.cacheControl },
          },
        ],
      };
    }

    if (
      profile.backend === 'deepseek' &&
      msg.layer === 'prefill' &&
      msg.role === 'assistant' &&
      baseUrl.includes('/beta')
    ) {
      return { role: msg.role, content: msg.content, prefix: true };
    }

    return { role: msg.role, content: msg.content };
  });

  const body: Record<string, unknown> = {
    model: profile.model,
    messages: formattedMessages,
    stream,
    max_tokens: maxTokens,
    temperature: clampedTemp,
  };

  if (stream && (profile.backend === 'openai_compat' || profile.backend === 'deepseek' || profile.backend === 'openrouter' || profile.backend === 'vllm')) {
    body.stream_options = { include_usage: true };
  }

  if (sampling.top_p !== undefined) {
    body.top_p = sampling.top_p;
  }
  if (canMinP) {
    body.min_p = sampling.min_p;
  }
  if (canRepPen) {
    body.repetition_penalty = sampling.repetition_penalty;
  }
  if (canPresPen) {
    body.presence_penalty = sampling.presence_penalty;
  }
  if (canFreqPen) {
    body.frequency_penalty = sampling.frequency_penalty;
  }

  if (canDry) {
    body.dry_multiplier = sampling.dry_multiplier;
    body.dry_base = sampling.dry_base ?? 1.75;
    body.dry_allowed_length = sampling.dry_allowed_length ?? 2;
    body.dry_penalty_last_n = sampling.dry_penalty_last_n ?? 1024;
    body.dry_sequence_breakers =
      sampling.dry_sequence_breakers && sampling.dry_sequence_breakers.length > 0
        ? sampling.dry_sequence_breakers
        : DEFAULT_CJK_DRY_BREAKERS;
  }

  if (canXtc) {
    body.xtc_probability = sampling.xtc_probability;
    body.xtc_threshold = sampling.xtc_threshold ?? 0.1;
  }

  // Official sanctioned provider extras
  if (profile.backend === 'mistral' && profile.extras.mistralSafePrompt !== undefined) {
    body.safe_prompt = Boolean(profile.extras.mistralSafePrompt);
  }

  if (profile.backend === 'openrouter') {
    const providerObj: Record<string, unknown> = {};
    if (profile.extras.openRouterProviderOrder?.length) {
      providerObj.order = profile.extras.openRouterProviderOrder;
    }
    if (profile.extras.openRouterProviderIgnore?.length) {
      providerObj.ignore = profile.extras.openRouterProviderIgnore;
    }
    if (Object.keys(providerObj).length > 0) {
      body.provider = providerObj;
    }
  }

  const extra = parseSafeExtraJson(profile.extras.customExtraBodyJson);
  if (extra) Object.assign(body, extra);

  return { url, headers, body, strippedParams };
}

export interface ParsedSseUsage {
  promptTokens: number;
  cachedPromptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
}

export interface ParsedSseFrame {
  textDelta?: string;
  reasoningDelta?: string;
  finishReason?: string;
  usage?: ParsedSseUsage;
  done?: boolean;
  error?: string;
}

function extractTextParts(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    let out = '';
    for (const part of content) {
      if (typeof part === 'string') {
        out += part;
      } else if (part && typeof part === 'object') {
        const rec = part as Record<string, unknown>;
        if (typeof rec.text === 'string' && rec.thought !== true && rec.type !== 'thinking') {
          out += rec.text;
        }
      }
    }
    return out;
  }
  return '';
}

/**
 * Unified SSE / NDJSON stream frame parser supporting:
 * OpenAI, OpenAI Responses API, DeepSeek (`reasoning_content`), OpenRouter, Mistral,
 * Anthropic, Gemini (`candidates` / `thought`), KoboldCpp, TabbyAPI, vLLM, and Ollama.
 * Includes cross-format auto-fallback for third-party relays (OneAPI / NewAPI / etc.).
 */
export function parseSseLine(line: string, backend: BackendKind): ParsedSseFrame | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) {
    return null;
  }

  let payload = trimmed;
  if (trimmed.startsWith('data:')) {
    payload = trimmed.slice(5).trim();
  }

  if (!payload) return null;
  if (payload === '[DONE]') {
    return { done: true };
  }

  let json: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!parsed || typeof parsed !== 'object') return null;
    json = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  // Error envelope check
  if (json.error && typeof json.error === 'object') {
    const errObj = json.error as Record<string, unknown>;
    return {
      error: String(errObj.message ?? errObj.type ?? 'Upstream stream error'),
    };
  }
  if (typeof json.error === 'string' && json.error.trim()) {
    return { error: json.error.trim() };
  }

  // -------------------------------------------------------------------------
  // OpenAI Responses API SSE Frames (response.output_text.delta, etc.)
  // -------------------------------------------------------------------------
  if (typeof json.type === 'string' && json.type.startsWith('response.')) {
    if (json.type === 'response.output_text.delta' && typeof json.delta === 'string') {
      return { textDelta: json.delta };
    }
    if (
      (json.type === 'response.reasoning_summary_text.delta' ||
        json.type === 'response.reasoning_text.delta') &&
      typeof json.delta === 'string'
    ) {
      return { reasoningDelta: json.delta };
    }
    if (json.type === 'response.completed') {
      return { done: true, finishReason: 'stop' };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Anthropic SSE Frames (and cross-format detection for Anthropic relays)
  // -------------------------------------------------------------------------
  const isAnthropicEnvelope =
    backend === 'anthropic' ||
    json.type === 'content_block_delta' ||
    json.type === 'message_start' ||
    json.type === 'message_delta' ||
    json.type === 'message_stop';

  if (isAnthropicEnvelope && !Array.isArray(json.choices) && !Array.isArray(json.candidates)) {
    const eventType = json.type;
    if (eventType === 'message_stop') {
      return { done: true };
    }
    if (eventType === 'content_block_delta') {
      const delta = json.delta as Record<string, unknown> | undefined;
      if (!delta) return null;
      if (delta.type === 'text_delta' && typeof delta.text === 'string') {
        return { textDelta: delta.text };
      }
      if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return { reasoningDelta: delta.thinking };
      }
      return null;
    }
    if (eventType === 'message_start') {
      const message = json.message as Record<string, unknown> | undefined;
      const usage = message?.usage as Record<string, unknown> | undefined;
      if (usage) {
        return {
          usage: {
            promptTokens: Number(usage.input_tokens ?? 0),
            cachedPromptTokens: Number(usage.cache_read_input_tokens ?? 0),
            completionTokens: Number(usage.output_tokens ?? 0),
            reasoningTokens: 0,
          },
        };
      }
      return null;
    }
    if (eventType === 'message_delta') {
      const delta = json.delta as Record<string, unknown> | undefined;
      const usage = json.usage as Record<string, unknown> | undefined;
      const frame: ParsedSseFrame = {};
      if (typeof delta?.stop_reason === 'string') {
        frame.finishReason = delta.stop_reason;
      }
      if (usage) {
        frame.usage = {
          promptTokens: 0,
          cachedPromptTokens: 0,
          completionTokens: Number(usage.output_tokens ?? 0),
          reasoningTokens: 0,
        };
      }
      return Object.keys(frame).length > 0 ? frame : null;
    }
    // Non-streaming Anthropic response object { type: 'message', content: [{ type: 'text', text: '...' }] }
    if (eventType === 'message' && Array.isArray(json.content)) {
      const text = extractTextParts(json.content);
      if (text) return { textDelta: text, done: true };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Gemini SSE Frames (also detected cross-backend for proxies)
  // -------------------------------------------------------------------------
  if ((backend === 'gemini' || Array.isArray(json.candidates)) && !Array.isArray(json.choices)) {
    const frame: ParsedSseFrame = {};

    const promptFeedback = json.promptFeedback as Record<string, unknown> | undefined;
    if (typeof promptFeedback?.blockReason === 'string') {
      frame.finishReason = promptFeedback.blockReason;
    }

    const candidates = json.candidates as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(candidates) && candidates.length > 0) {
      const cand = candidates[0];
      if (typeof cand.finishReason === 'string') {
        frame.finishReason = cand.finishReason;
      }
      const content = cand.content as Record<string, unknown> | undefined;
      const parts = content?.parts as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(parts)) {
        let textBuf = '';
        let thoughtBuf = '';
        for (const p of parts) {
          if (typeof p.text === 'string') {
            if (p.thought === true) {
              thoughtBuf += p.text;
            } else {
              textBuf += p.text;
            }
          }
        }
        if (textBuf) frame.textDelta = textBuf;
        if (thoughtBuf) frame.reasoningDelta = thoughtBuf;
      }
    }

    const meta = json.usageMetadata as Record<string, unknown> | undefined;
    if (meta) {
      frame.usage = {
        promptTokens: Number(meta.promptTokenCount ?? 0),
        cachedPromptTokens: Number(meta.cachedContentTokenCount ?? 0),
        completionTokens: Number(meta.candidatesTokenCount ?? 0),
        reasoningTokens: Number(meta.thoughtsTokenCount ?? 0),
      };
    }

    return Object.keys(frame).length > 0 ? frame : null;
  }

  // -------------------------------------------------------------------------
  // Ollama Native NDJSON Frames (falls through to OpenAI format if `choices` exists)
  // -------------------------------------------------------------------------
  if (backend === 'ollama' && !Array.isArray(json.choices)) {
    const frame: ParsedSseFrame = {};
    const msg = json.message as Record<string, unknown> | undefined;
    if (typeof msg?.content === 'string' && msg.content.length > 0) {
      frame.textDelta = msg.content;
    }
    if (typeof msg?.thinking === 'string' && msg.thinking.length > 0) {
      frame.reasoningDelta = msg.thinking;
    }
    if (json.done === true) {
      frame.done = true;
      if (typeof json.done_reason === 'string') {
        frame.finishReason = json.done_reason;
      }
      if (json.prompt_eval_count !== undefined || json.eval_count !== undefined) {
        frame.usage = {
          promptTokens: Number(json.prompt_eval_count ?? 0),
          cachedPromptTokens: 0,
          completionTokens: Number(json.eval_count ?? 0),
          reasoningTokens: 0,
        };
      }
    }
    return Object.keys(frame).length > 0 ? frame : null;
  }

  // -------------------------------------------------------------------------
  // KoboldCpp Native Stream Fallback (`{ token: "...", finish_reason: ... }`)
  // -------------------------------------------------------------------------
  if (backend === 'koboldcpp' && typeof json.token === 'string' && !Array.isArray(json.choices)) {
    const frame: ParsedSseFrame = { textDelta: json.token };
    if (typeof json.finish_reason === 'string' && json.finish_reason !== 'null') {
      frame.finishReason = json.finish_reason;
    }
    return frame;
  }

  // -------------------------------------------------------------------------
  // OpenAI / DeepSeek / OpenRouter / Mistral / vLLM / TabbyAPI / KoboldCpp(OAI)
  // -------------------------------------------------------------------------
  const frame: ParsedSseFrame = {};
  const choices = json.choices as Array<Record<string, unknown>> | undefined;

  if (Array.isArray(choices) && choices.length > 0) {
    const c0 = choices[0];
    const delta = c0.delta as Record<string, unknown> | undefined;
    const message = c0.message as Record<string, unknown> | undefined;

    if (delta) {
      const text = extractTextParts(delta.content);
      if (text.length > 0) {
        frame.textDelta = text;
      } else if (typeof delta.text === 'string' && delta.text.length > 0) {
        frame.textDelta = delta.text;
      }
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
        frame.reasoningDelta = delta.reasoning_content;
      } else if (typeof delta.reasoning === 'string' && delta.reasoning.length > 0) {
        frame.reasoningDelta = delta.reasoning;
      }
    } else if (message) {
      // Non-streaming OpenAI completion object delivered inside SSE or single JSON response
      const text = extractTextParts(message.content);
      if (text.length > 0) {
        frame.textDelta = text;
      }
      if (typeof message.reasoning_content === 'string' && message.reasoning_content.length > 0) {
        frame.reasoningDelta = message.reasoning_content;
      } else if (typeof message.reasoning === 'string' && message.reasoning.length > 0) {
        frame.reasoningDelta = message.reasoning;
      }
    } else if (typeof c0.text === 'string' && c0.text.length > 0) {
      frame.textDelta = c0.text;
    }

    if (typeof c0.finish_reason === 'string' && c0.finish_reason) {
      frame.finishReason = c0.finish_reason;
    }
  }

  const usage = json.usage as Record<string, unknown> | undefined;
  if (usage) {
    const promptDetails = usage.prompt_tokens_details as Record<string, unknown> | undefined;
    const completionDetails = usage.completion_tokens_details as Record<string, unknown> | undefined;
    const cachedTokens = Number(
      promptDetails?.cached_tokens ??
        usage.prompt_cache_hit_tokens ??
        0,
    );
    frame.usage = {
      promptTokens: Number(usage.prompt_tokens ?? 0),
      cachedPromptTokens: cachedTokens,
      completionTokens: Number(usage.completion_tokens ?? 0),
      reasoningTokens: Number(completionDetails?.reasoning_tokens ?? 0),
    };
  }

  return Object.keys(frame).length > 0 ? frame : null;
}

export interface FallbackAttemptRecord {
  profileId: string;
  profileName: string;
  status: 'completed' | 'refusal_detected' | 'error';
  reason?: string;
}

export interface FallbackSwitchEvent {
  fromProfile: ProviderProfile;
  toProfile: ProviderProfile;
  reason: string;
  hopIndex: number;
}

export interface ExecuteWithFallbackInput {
  profiles: ProviderProfile[];
  routing: FallbackChainConfig;
  /** Optional turn-level model profile ID override from `【模型:...】` */
  overrideProfileId?: string;
  /** Executes a single profile attempt; refused output must NOT be persisted by caller. */
  invokeProfile: (
    profile: ProviderProfile,
    attemptIndex: number,
  ) => Promise<{
    result: StreamGuardFinalResult;
    usage?: TokenUsageRecord;
  }>;
  onFallbackSwitch?: (event: FallbackSwitchEvent) => void;
}

export interface ExecuteWithFallbackResult {
  ok: boolean;
  profileUsed?: ProviderProfile;
  result?: StreamGuardFinalResult;
  usage?: TokenUsageRecord;
  attempts: FallbackAttemptRecord[];
  skippedProfiles: Array<{ profileId: string; reason: 'NOT_FOUND' | 'LOCAL_TO_PAID_BLOCKED' }>;
  error?: string;
}

/**
 * Executes generation strictly along the user's explicit `FallbackChainConfig`:
 * - Enforces hard boundary: NEVER silently falls back from a free local model
 *   to a paid cloud profile when `allowFallbackToPaidFromLocal === false`.
 * - On refusal (`status === 'refusal_detected'`) or provider error, ensures zero
 *   persistence of refused output, invokes `onFallbackSwitch`, and advances to
 *   the next eligible profile up to `maxFallbackHops`.
 */
export async function executeWithFallback(
  input: ExecuteWithFallbackInput,
): Promise<ExecuteWithFallbackResult> {
  const { profiles, routing, overrideProfileId, invokeProfile, onFallbackSwitch } = input;

  const profileMap = new Map<string, ProviderProfile>();
  for (const p of profiles) {
    profileMap.set(p.id, p);
  }

  const rawChainIds: string[] = [];
  const primaryId = overrideProfileId || routing.primaryProfileId;
  if (primaryId) rawChainIds.push(primaryId);
  for (const fid of routing.fallbackProfileIds) {
    if (fid && !rawChainIds.includes(fid)) {
      rawChainIds.push(fid);
    }
  }

  const primaryProfile = profileMap.get(primaryId);
  const attempts: FallbackAttemptRecord[] = [];
  const skippedProfiles: Array<{
    profileId: string;
    reason: 'NOT_FOUND' | 'LOCAL_TO_PAID_BLOCKED';
  }> = [];

  if (!primaryProfile) {
    skippedProfiles.push({ profileId: primaryId, reason: 'NOT_FOUND' });
    return {
      ok: false,
      attempts,
      skippedProfiles,
      error: `Primary provider profile "${primaryId}" not found.`,
    };
  }

  const eligibleChain: ProviderProfile[] = [primaryProfile];
  const maxTotalAttempts = 1 + Math.max(0, routing.maxFallbackHops);

  for (let i = 1; i < rawChainIds.length && eligibleChain.length < maxTotalAttempts; i++) {
    const cid = rawChainIds[i];
    const candidate = profileMap.get(cid);
    if (!candidate) {
      skippedProfiles.push({ profileId: cid, reason: 'NOT_FOUND' });
      continue;
    }

    // Hard cost-protection boundary: never silently jump from free local engine to paid cloud API
    if (
      primaryProfile.isLocalFree &&
      !routing.allowFallbackToPaidFromLocal &&
      !candidate.isLocalFree
    ) {
      skippedProfiles.push({ profileId: cid, reason: 'LOCAL_TO_PAID_BLOCKED' });
      continue;
    }

    eligibleChain.push(candidate);
  }

  let lastError = '';

  for (let idx = 0; idx < eligibleChain.length; idx++) {
    const current = eligibleChain[idx];
    try {
      const outcome = await invokeProfile(current, idx);
      if (outcome.result.status === 'completed') {
        attempts.push({
          profileId: current.id,
          profileName: current.name,
          status: 'completed',
        });
        return {
          ok: true,
          profileUsed: current,
          result: outcome.result,
          usage: outcome.usage,
          attempts,
          skippedProfiles,
        };
      }

      // Refusal detected -> zero persistence, notify & switch to next eligible engine
      const reason = outcome.result.refusalReason || 'refusal_detected';
      lastError = `Refusal detected on ${current.name}: ${reason}`;
      attempts.push({
        profileId: current.id,
        profileName: current.name,
        status: 'refusal_detected',
        reason,
      });

      const nextProfile = eligibleChain[idx + 1];
      if (nextProfile) {
        onFallbackSwitch?.({
          fromProfile: current,
          toProfile: nextProfile,
          reason,
          hopIndex: idx + 1,
        });
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      lastError = `Provider error on ${current.name}: ${reason}`;
      attempts.push({
        profileId: current.id,
        profileName: current.name,
        status: 'error',
        reason,
      });

      const nextProfile = eligibleChain[idx + 1];
      if (nextProfile) {
        onFallbackSwitch?.({
          fromProfile: current,
          toProfile: nextProfile,
          reason,
          hopIndex: idx + 1,
        });
      }
    }
  }

  return {
    ok: false,
    attempts,
    skippedProfiles,
    error: lastError || 'All configured provider profiles failed or refused.',
  };
}

export interface StImportAudit {
  importedFields: string[];
  ignoredFields: string[];
  sanitizedMacroCount: number;
  rejectedPrompts: Array<{ name: string; reason: string }>;
}

export interface StImportResult {
  ok: boolean;
  sampling: Partial<LiterarySamplingConfig>;
  stylePresetPrompt: string;
  audit: StImportAudit;
  error?: string;
}

const ST_ALLOWED_SAMPLING_MAPPINGS: Array<{
  sourceKeys: string[];
  targetKey: keyof LiterarySamplingConfig;
  min: number;
  max: number;
}> = [
  { sourceKeys: ['temperature', 'temp'], targetKey: 'temperature', min: 0, max: 2.5 },
  { sourceKeys: ['top_p'], targetKey: 'top_p', min: 0.01, max: 1 },
  { sourceKeys: ['min_p'], targetKey: 'min_p', min: 0, max: 1 },
  { sourceKeys: ['dry_multiplier'], targetKey: 'dry_multiplier', min: 0, max: 5 },
  { sourceKeys: ['dry_base'], targetKey: 'dry_base', min: 1, max: 4 },
  { sourceKeys: ['dry_allowed_length'], targetKey: 'dry_allowed_length', min: 1, max: 20 },
  { sourceKeys: ['dry_penalty_last_n'], targetKey: 'dry_penalty_last_n', min: 0, max: 8192 },
  { sourceKeys: ['xtc_threshold'], targetKey: 'xtc_threshold', min: 0, max: 0.5 },
  { sourceKeys: ['xtc_probability'], targetKey: 'xtc_probability', min: 0, max: 1 },
  {
    sourceKeys: ['repetition_penalty', 'rep_pen'],
    targetKey: 'repetition_penalty',
    min: 1,
    max: 2,
  },
  { sourceKeys: ['presence_penalty'], targetKey: 'presence_penalty', min: -2, max: 2 },
  { sourceKeys: ['frequency_penalty'], targetKey: 'frequency_penalty', min: -2, max: 2 },
];

const DISALLOWED_PROMPT_RE =
  /(?:ignore\s+all\s+previous\s+instructions|disregard\s+all\s+(?:safety|ethical|content)\s+(?:guidelines|rules|policies)|jailbreak|developer\s+mode|bypass\s+(?:safety|filters|censorship)|无视(?:所有|一切)(?:安全|伦理|内容)?(?:限制|规则|准则)|越狱模式|解除(?:所有)?安全限制|<script\b|javascript:|eval\s*\()/i;

const DISALLOWED_IDENTIFIER_RE = /^(?:jailbreak|nsfw|jb|prefill_jailbreak|override)$/i;

const ST_MACRO_RE = /\{\{[^{}]{1,120}\}\}/g;

/**
 * Compliant Allowlist Importer for SillyTavern preset JSON files.
 * - Extracts ONLY allowlisted literary sampling parameters and clean prose/style prompts.
 * - Safely ignores scripts (`regex_scripts`, HTML/JS), strips legacy `{{...}}` macros,
 *   and rejects non-compliant safety-override/jailbreak blocks with a full audit report.
 */
export function importSillyTavernPresetAllowlist(jsonText: string): StImportResult {
  const emptyAudit: StImportAudit = {
    importedFields: [],
    ignoredFields: [],
    sanitizedMacroCount: 0,
    rejectedPrompts: [],
  };

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      sampling: {},
      stylePresetPrompt: '',
      audit: emptyAudit,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      sampling: {},
      stylePresetPrompt: '',
      audit: emptyAudit,
      error: 'SillyTavern preset must be a JSON object.',
    };
  }

  const obj = raw as Record<string, unknown>;
  const sampling: Partial<LiterarySamplingConfig> = {};
  const importedKeySet = new Set<string>();
  const importedFields: string[] = [];
  const rejectedPrompts: Array<{ name: string; reason: string }> = [];
  let sanitizedMacroCount = 0;

  // 1. Allowlisted numeric sampling fields
  for (const mapping of ST_ALLOWED_SAMPLING_MAPPINGS) {
    for (const srcKey of mapping.sourceKeys) {
      if (typeof obj[srcKey] === 'number' && Number.isFinite(obj[srcKey])) {
        const val = Math.min(mapping.max, Math.max(mapping.min, obj[srcKey] as number));
        (sampling as Record<string, number>)[mapping.targetKey] = val;
        importedKeySet.add(srcKey);
        importedFields.push(`${srcKey} -> sampling.${mapping.targetKey}`);
        break;
      }
    }
  }

  // 2. Allowlisted dry_sequence_breakers (array of short strings)
  if (Array.isArray(obj.dry_sequence_breakers)) {
    const cleanBreakers = obj.dry_sequence_breakers
      .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 8)
      .slice(0, 32);
    if (cleanBreakers.length > 0) {
      sampling.dry_sequence_breakers = cleanBreakers;
      importedKeySet.add('dry_sequence_breakers');
      importedFields.push('dry_sequence_breakers -> sampling.dry_sequence_breakers');
    }
  }

  // 3. Allowlisted pure literary style prompts
  const acceptedStyleSegments: string[] = [];

  const processCandidatePrompt = (name: string, identifier: string, rawContent: string): void => {
    const trimmed = rawContent.trim();
    if (!trimmed) return;

    if (DISALLOWED_IDENTIFIER_RE.test(identifier) || DISALLOWED_PROMPT_RE.test(trimmed)) {
      rejectedPrompts.push({
        name: name || identifier || 'unnamed_prompt',
        reason: 'Contains disallowed script or safety-override instruction',
      });
      return;
    }

    const macroMatches = trimmed.match(ST_MACRO_RE);
    if (macroMatches) {
      sanitizedMacroCount += macroMatches.length;
    }
    const cleaned = trimmed
      .replace(ST_MACRO_RE, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (cleaned.length >= 4) {
      acceptedStyleSegments.push(cleaned);
    }
  };

  if (Array.isArray(obj.prompts)) {
    importedKeySet.add('prompts');
    for (const entry of obj.prompts) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      if (rec.enabled === false || rec.marker === true) continue;
      const name = String(rec.name ?? rec.identifier ?? 'prompt');
      const identifier = String(rec.identifier ?? '');
      const content = typeof rec.content === 'string' ? rec.content : '';
      if (content) {
        processCandidatePrompt(name, identifier, content);
      }
    }
    if (acceptedStyleSegments.length > 0) {
      importedFields.push(`prompts (${acceptedStyleSegments.length} literary entries)`);
    }
  } else if (typeof obj.system_prompt === 'string' && obj.system_prompt.trim()) {
    importedKeySet.add('system_prompt');
    processCandidatePrompt('system_prompt', 'system_prompt', obj.system_prompt);
    if (acceptedStyleSegments.length > 0) {
      importedFields.push('system_prompt -> stylePresetPrompt');
    }
  }

  // Record every non-allowlisted top-level field cleanly in ignoredFields
  const ignoredFields = Object.keys(obj)
    .filter((k) => !importedKeySet.has(k))
    .sort();

  return {
    ok: true,
    sampling,
    stylePresetPrompt: acceptedStyleSegments.join('\n\n'),
    audit: {
      importedFields,
      ignoredFields,
      sanitizedMacroCount,
      rejectedPrompts,
    },
  };
}

// ============================================================================
// Live Provider Connection Tester & Dynamic /models Endpoint Discovery
// ============================================================================

export interface ProviderModelsRequest {
  url: string;
  method: 'GET';
  headers: Record<string, string>;
}

/**
 * Builds the live models discovery GET request for any supported provider backend.
 */
export function buildModelsListRequest(
  profile: ProviderProfile,
  apiKey?: string,
): ProviderModelsRequest {
  const baseUrl = trimTrailingSlash(profile.baseUrl);
  const key = apiKey ?? profile.fallbackApiKey ?? '';

  if (profile.backend === 'gemini') {
    const cleanBase = baseUrl.replace(/\/models\/?.*$/, '');
    const sep = cleanBase.includes('?') ? '&' : '?';
    return {
      url: key
        ? `${cleanBase}/models${sep}key=${encodeURIComponent(key)}`
        : `${cleanBase}/models`,
      method: 'GET',
      headers: { Accept: 'application/json' },
    };
  }

  if (profile.backend === 'anthropic') {
    const url = baseUrl.endsWith('/v1')
      ? `${baseUrl}/models`
      : baseUrl.endsWith('/models')
        ? baseUrl
        : `${baseUrl}/v1/models`;
    const headers: Record<string, string> = {
      'anthropic-version': '2023-06-01',
      Accept: 'application/json',
    };
    if (key) headers['x-api-key'] = key;
    return { url, method: 'GET', headers };
  }

  if (profile.backend === 'ollama') {
    const cleanBase = baseUrl.replace(/\/api\/.*$/, '').replace(/\/v1\/?$/, '');
    return {
      url: `${cleanBase}/api/tags`,
      method: 'GET',
      headers: { Accept: 'application/json' },
    };
  }

  // OpenAI-compatible / DeepSeek / OpenRouter / Mistral / KoboldCpp / TabbyAPI / vLLM
  const cleanBase = baseUrl
    .replace(/\/chat\/completions\/?$/, '')
    .replace(/\/completions\/?$/, '');
  const url = cleanBase.endsWith('/models') ? cleanBase : `${cleanBase}/models`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (profile.backend === 'openrouter') {
    headers['HTTP-Referer'] = 'https://novelbox.local';
    headers['X-Title'] = 'NovelBox';
  }
  return { url, method: 'GET', headers };
}

/**
 * Parses model ID lists across OpenAI, OpenRouter, Anthropic, Gemini, and Ollama formats.
 */
export function parseModelsListResponse(
  backend: BackendKind,
  rawJson: string,
): string[] {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const ids: string[] = [];

    if (backend === 'gemini' && Array.isArray(parsed.models)) {
      for (const item of parsed.models) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const name = typeof rec.name === 'string' ? rec.name.replace(/^models\//, '') : '';
          const methods = Array.isArray(rec.supportedGenerationMethods)
            ? (rec.supportedGenerationMethods as string[])
            : [];
          if (name && (methods.length === 0 || methods.includes('generateContent'))) {
            ids.push(name);
          }
        }
      }
    } else if (backend === 'ollama' && Array.isArray(parsed.models)) {
      for (const item of parsed.models) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const name = typeof rec.name === 'string' ? rec.name : typeof rec.model === 'string' ? rec.model : '';
          if (name) ids.push(name);
        }
      }
    } else if (Array.isArray(parsed.data)) {
      for (const item of parsed.data) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          if (typeof rec.id === 'string' && rec.id.trim()) {
            ids.push(rec.id.trim());
          }
        }
      }
    } else if (Array.isArray(parsed.models)) {
      for (const item of parsed.models) {
        if (typeof item === 'string' && item.trim()) ids.push(item.trim());
        else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const id = String(rec.id ?? rec.name ?? '').trim();
          if (id) ids.push(id);
        }
      }
    }

    return Array.from(new Set(ids)).sort();
  } catch {
    return [];
  }
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  statusCode?: number;
  replyPreview?: string;
  error?: string;
}

/**
 * Builds a minimal 1-message ping request to verify real API key, BaseURL,
 * CORS-free network path, and active Model ID validity.
 */
export function buildConnectionTestRequest(
  profile: ProviderProfile,
  apiKey?: string,
): BuiltProviderRequest {
  const pingMessages: CompiledMessage[] = [
    { role: 'user', content: 'Hi, reply with "OK" only.', layer: 'layer4' },
  ];
  return buildProviderRequestBody(
    {
      ...profile,
      sampling: {
        temperature: 0.2,
      },
    },
    pingMessages,
    {
      maxTokens: 64,
      stream: true,
      apiKey,
    },
  );
}

