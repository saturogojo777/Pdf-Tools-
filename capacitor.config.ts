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
    // Android 15 forces edge-to-edge for targetSdk 35. Inset the WebView by the
    // system bars so bottom bars are never drawn under the navigation bar (the
    // shell sizes itself from the real viewport, not dvh units).
    adjustMarginsForEdgeToEdge: 'force',
    backgroundColor: '#0B0D12',
    allowMixedContent: false,
    // Keeps chrome://inspect + Maestro/Espresso able to see the WebView in debug builds.
    webContentsDebuggingEnabled: true,
    captureInput: true,
  },
  plugins: {
    // Android 15 runs edge-to-edge, so the system keyboard does not shrink the WebView on its
    // own: sticky tool footers ("Save details") ended up behind the keyboard. Resizing the body
    // keeps every pinned action visible while typing, without a JS workaround.
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
      style: 'dark',
    },
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
