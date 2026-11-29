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
  },
};

export default config;
