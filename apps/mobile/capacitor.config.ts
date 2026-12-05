import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'digital.orizn.kortex',
  appName: 'Kortex',
  webDir: '../web/dist',
  server: {
    androidScheme: 'https',
    allowNavigation: ['anki.orizn.digital', 'kortex.orizn.digital', 'academy.orizn.digital'],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#16222a',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#16222a',
    },
    LocalNotifications: {
      iconColor: '#5eead4',
    },
  },
};

export default config;
