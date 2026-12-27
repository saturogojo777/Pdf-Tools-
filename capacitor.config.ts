import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor shell for the offline Android build.
 * - webDir points at the Vite output, copied verbatim into the APK (no remote URL).
 * - Android scheme stays https:// so the WebView can use crypto.subtle and module workers.
 * - No plugin requests network access; the app never fetches remote content.
 */
const config: CapacitorConfig = {
  appId: 'com.pageforge.app',
  appName: 'PageForge',
  webDir: 'dist',
  android: {
    // Android 15 forces edge-to-edge for targetSdk 35. Keep the WebView full-bleed
    // so its CSS viewport matches the window, and let the app apply safe-area
    // insets itself (env(safe-area-inset-*) in index.css / layout components).
    adjustMarginsForEdgeToEdge: 'disable',
    backgroundColor: '#0B0D12',
    allowMixedContent: false,
    // Keeps chrome://inspect + Maestro/Espresso able to see the WebView in debug builds.
    webContentsDebuggingEnabled: true,
    captureInput: true,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
