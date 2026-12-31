// Capacitor configuration for optional native Android APK packaging.
// Install @capacitor/core, @capacitor/cli, and @capacitor/android when building the APK.
// See docs/ANDROID_BUILD.md for full instructions and foreground service notes.

const config = {
  appId: 'app.eyegiveup.reader',
  appName: 'EyeGiveUp',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#0c0e0b',
    allowMixedContent: false,
  },
};

export default config;
