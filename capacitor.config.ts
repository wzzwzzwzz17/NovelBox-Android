import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.novelbox.android',
  appName: 'NovelBox',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#FBF9F5',
    webContentsDebuggingEnabled: true,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
