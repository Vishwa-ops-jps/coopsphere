import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shrichidambara.bank',
  appName: 'Shri Chidambara Bank',
  webDir: 'dist',
  server: {
    url: 'https://shri-chidambara-bank-frontend.onrender.com',
    cleartext: false,
    androidScheme: 'https',
  },
};

export default config;
