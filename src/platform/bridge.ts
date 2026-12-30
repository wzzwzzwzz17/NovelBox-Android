import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

export interface NativeHttpStreamOptions {
  requestId: string;
  url: string;
  method?: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs?: number;
}

export interface NativeStreamChunkEvent {
  requestId: string;
  chunk?: string;
  done?: boolean;
  statusCode?: number;
  error?: string;
}

export interface NativeExportFileOptions {
  fileName: string;
  mimeType: string;
  encoding: 'utf-8' | 'utf-8-bom' | 'gb18030' | 'base64';
  content: string;
  shareAfterSave?: boolean;
}

export interface NativeExportFileResult {
  savedPath: string;
  byteLength: number;
  shared: boolean;
}

export interface NativeSearchHit {
  bookId: string;
  chapterId: string;
  sceneNodeId: string;
  snippet: string;
}

export interface NovelBoxNativePlugin {
  /** CORS-free OkHttp 4 streaming SSE request */
  startHttpStream(options: NativeHttpStreamOptions): Promise<{ started: boolean }>;
  abortHttpStream(options: { requestId: string }): Promise<{ aborted: boolean }>;
  addListener(
    eventName: 'httpStreamChunk',
    listenerFunc: (event: NativeStreamChunkEvent) => void
  ): Promise<PluginListenerHandle>;

  /** SQLCipher AES-256 + FTS5 encrypted vault key-value & full-text index */
  vaultSaveState(options: { key: string; jsonPayload: string }): Promise<{ ok: boolean; encrypted: boolean }>;
  vaultLoadState(options: { key: string }): Promise<{ jsonPayload: string | null; encrypted: boolean }>;
  vaultUpsertSearchIndex(options: {
    bookId: string;
    chapterId: string;
    sceneNodeId: string;
    chapterTitle: string;
    prose: string;
  }): Promise<{ ok: boolean }>;
  vaultSearchFts(options: { bookId: string; query: string; limit?: number }): Promise<{ hits: NativeSearchHit[] }>;

  /** Android Keystore EncryptedSharedPreferences for BYOK API keys */
  saveSecretKey(options: { profileId: string; apiKey: string }): Promise<{ ok: boolean }>;
  getSecretKey(options: { profileId: string }): Promise<{ apiKey: string | null }>;
  deleteSecretKey(options: { profileId: string }): Promise<{ ok: boolean }>;

  /** Native JVM GB18030 / UTF-8 / Binary EPUB export to Downloads + Android Share Sheet */
  exportNovelFile(options: NativeExportFileOptions): Promise<NativeExportFileResult>;

  /** Device & Vault runtime info */
  getRuntimeInfo(): Promise<{
    platform: string;
    sqlcipherVersion: string;
    fts5Enabled: boolean;
    keystoreEncrypted: boolean;
    appVersion: string;
  }>;

  /** Android Biometric / Device Credential privacy lock */
  checkBiometricAvailable(): Promise<{ available: boolean; reason?: string }>;
  authenticatePrivacyLock(options?: {
    title?: string;
    subtitle?: string;
  }): Promise<{ authenticated: boolean; error?: string }>;
}

const NovelBoxNative = registerPlugin<NovelBoxNativePlugin>('NovelBoxNative');

export const isNativeAndroid = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const LS_STATE_PREFIX = 'novelbox_vault_v1_';
const LS_SECRET_PREFIX = 'novelbox_secret_v1_';

/** Unified Platform Bridge: Native Android SQLCipher/OkHttp/Keystore + Web Preview Fallback */
export const PlatformBridge = {
  isNative(): boolean {
    return isNativeAndroid();
  },

  async saveVaultJson(key: string, jsonPayload: string): Promise<void> {
    if (isNativeAndroid()) {
      await NovelBoxNative.vaultSaveState({ key, jsonPayload });
      return;
    }
    try {
      localStorage.setItem(LS_STATE_PREFIX + key, jsonPayload);
    } catch {
      // Ignore quota exceeded in browser preview
    }
  },

  async loadVaultJson(key: string): Promise<string | null> {
    if (isNativeAndroid()) {
      const res = await NovelBoxNative.vaultLoadState({ key });
      return res.jsonPayload;
    }
    return localStorage.getItem(LS_STATE_PREFIX + key);
  },

  async upsertSearchIndex(params: {
    bookId: string;
    chapterId: string;
    sceneNodeId: string;
    chapterTitle: string;
    prose: string;
  }): Promise<void> {
    if (isNativeAndroid()) {
      await NovelBoxNative.vaultUpsertSearchIndex(params);
    }
  },

  async searchFts(bookId: string, query: string, limit = 30): Promise<NativeSearchHit[]> {
    if (isNativeAndroid()) {
      const res = await NovelBoxNative.vaultSearchFts({ bookId, query, limit });
      return res.hits ?? [];
    }
    return [];
  },

  async saveApiKey(profileId: string, apiKey: string): Promise<void> {
    if (isNativeAndroid()) {
      await NovelBoxNative.saveSecretKey({ profileId, apiKey });
      return;
    }
    localStorage.setItem(LS_SECRET_PREFIX + profileId, apiKey);
  },

  async getApiKey(profileId: string): Promise<string | null> {
    if (isNativeAndroid()) {
      const res = await NovelBoxNative.getSecretKey({ profileId });
      return res.apiKey;
    }
    return localStorage.getItem(LS_SECRET_PREFIX + profileId);
  },

  async deleteApiKey(profileId: string): Promise<void> {
    if (isNativeAndroid()) {
      await NovelBoxNative.deleteSecretKey({ profileId });
      return;
    }
    localStorage.removeItem(LS_SECRET_PREFIX + profileId);
  },

  /** Streams HTTP response text chunks via OkHttp 4 on Android (0 CORS), or fetch() in web preview */
  async streamHttp(params: {
    requestId: string;
    url: string;
    method?: 'GET' | 'POST';
    headers: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    onChunk: (text: string) => void;
  }): Promise<{ statusCode: number }> {
    const method = params.method ?? 'POST';
    const body = method === 'GET' ? '' : (params.body ?? '');
    if (isNativeAndroid()) {
      return new Promise<{ statusCode: number }>((resolve, reject) => {
        let settled = false;
        let finalStatus = 200;
        let handle: PluginListenerHandle | null = null;

        const cleanup = () => {
          if (handle) {
            handle.remove().catch(() => {});
            handle = null;
          }
          if (params.signal) {
            params.signal.removeEventListener('abort', onAbort);
          }
        };

        const onAbort = () => {
          NovelBoxNative.abortHttpStream({ requestId: params.requestId }).catch(() => {});
          if (!settled) {
            settled = true;
            cleanup();
            reject(new DOMException('Aborted', 'AbortError'));
          }
        };

        if (params.signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        params.signal?.addEventListener('abort', onAbort, { once: true });

        NovelBoxNative.addListener('httpStreamChunk', (ev) => {
          if (ev.requestId !== params.requestId) return;
          if (typeof ev.statusCode === 'number') {
            finalStatus = ev.statusCode;
          }
          if (ev.chunk) {
            params.onChunk(ev.chunk);
          }
          if (ev.error) {
            if (!settled) {
              settled = true;
              cleanup();
              reject(new Error(ev.error));
            }
            return;
          }
          if (ev.done) {
            if (!settled) {
              settled = true;
              cleanup();
              resolve({ statusCode: finalStatus });
            }
          }
        })
          .then((h) => {
            handle = h;
            return NovelBoxNative.startHttpStream({
              requestId: params.requestId,
              url: params.url,
              method,
              headers: params.headers,
              body,
              timeoutMs: params.timeoutMs ?? 120000,
            });
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              cleanup();
              reject(err);
            }
          });
      });
    }

    // Browser preview fallback
    const res = await fetch(params.url, {
      method,
      headers: params.headers,
      ...(method === 'GET' ? {} : { body }),
      signal: params.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 400)}`);
    }
    const reader = res.body?.getReader();
    if (!reader) {
      const txt = await res.text();
      params.onChunk(txt);
      return { statusCode: res.status };
    }
    const decoder = new TextDecoder('utf-8');
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        params.onChunk(decoder.decode(value, { stream: true }));
      }
    }
    const tail = decoder.decode();
    if (tail) params.onChunk(tail);
    return { statusCode: res.status };
  },

  async exportFile(options: NativeExportFileOptions): Promise<NativeExportFileResult> {
    if (isNativeAndroid()) {
      return NovelBoxNative.exportNovelFile(options);
    }
    // Browser download fallback
    let blob: Blob;
    if (options.encoding === 'base64') {
      const bin = atob(options.content);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      blob = new Blob([arr], { type: options.mimeType });
    } else if (options.encoding === 'utf-8-bom') {
      blob = new Blob(['\uFEFF', options.content], { type: options.mimeType });
    } else {
      blob = new Blob([options.content], { type: options.mimeType });
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = options.fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return {
      savedPath: `Downloads/${options.fileName}`,
      byteLength: blob.size,
      shared: false,
    };
  },

  async getRuntimeInfo() {
    if (isNativeAndroid()) {
      return NovelBoxNative.getRuntimeInfo();
    }
    return {
      platform: 'web-preview',
      sqlcipherVersion: 'browser-localStorage',
      fts5Enabled: false,
      keystoreEncrypted: false,
      appVersion: '1.2.0',
    };
  },

  async checkBiometricAvailable(): Promise<boolean> {
    if (isNativeAndroid()) {
      try {
        const res = await NovelBoxNative.checkBiometricAvailable();
        return Boolean(res.available);
      } catch {
        return false;
      }
    }
    return false;
  },

  async authenticateBiometric(title = '解锁 NovelBox 私密书库'): Promise<boolean> {
    if (isNativeAndroid()) {
      try {
        const res = await NovelBoxNative.authenticatePrivacyLock({
          title,
          subtitle: '使用指纹或设备锁屏密码验证身份',
        });
        return Boolean(res.authenticated);
      } catch {
        return false;
      }
    }
    return false;
  },
};
