import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'com.pennywise.app',
  appName: 'Pennywise',
  webDir: 'out',
  backgroundColor: '#F5F7F3',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      // Explicitly disabled so binary multipart FormData receipt uploads work natively
      enabled: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#F5F7F3',
    },
    Keyboard: {
      resize: KeyboardResize.Body,
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      launchShowDuration: 2500,
      launchAutoHide: true,
      launchFadeOutDuration: 200,
      backgroundColor: '#F5F7F3',
      showSpinner: false,
    },
  },
};

export default config;
