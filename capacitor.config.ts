import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.graven.apexsovereign',
  appName: 'Apex Sovereign: Leonida Outbreak',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#090912',
      overlaysWebView: true,
    },
    SystemBars: {
      hidden: true,
      style: 'DARK',
      // index.html viewport-fit=cover + game.css env(safe-area-inset-*) already handle insets
      // natively in Chromium; disabling JS injection prevents startup DOM null TypeErrors.
      insetsHandling: 'disable',
    },
  },
};

export default config;
