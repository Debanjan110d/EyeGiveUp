# Android Build Guide (PWA & Capacitor APK)

EyeGiveUp supports Android tablets in two tiers:

## Tier 1: Installable Android PWA (Recommended First Step)

1. Open the deployed HTTPS URL of **EyeGiveUp** in **Google Chrome** on your Android tablet.
2. Tap the browser menu (`⋮`) → **Add to Home screen** / **Install app**.
3. Open **Settings → Voices & Models** inside EyeGiveUp to download the offline speech packs you want (`Kokoro-82M Neural TTS`, `Whisper Tiny English`).
4. Import your PDFs locally. Once cached, the entire app works offline.

### Browser Limitations on Android
- Chrome / WebView may pause JavaScript execution or suspend microphone streams when the screen locks or the app moves to the background.
- Hardware/lock-screen media buttons (Play/Pause/Next/Previous/Seek) **do** work via the `MediaSession` API while the audio element is active.
- Continuous background microphone recognition while the screen is locked is **not** guaranteed by browsers.

---

## Tier 2: Optional Native Android APK (Capacitor)

When you need true screen-lock audio playback and an Android Foreground Service for microphone handling:

### Prerequisites
- JDK 17 (verified installed on this workstation: OpenJDK 17)
- Android Studio / Android SDK (`ANDROID_HOME` configured)
- Node.js 20+

### Steps

```bash
# 1. Build the production web bundle
npm run build

# 2. Install Capacitor dependencies
npm install @capacitor/core @capacitor/cli @capacitor/android

# 3. Add the Android project (uses capacitor.config.ts)
npx cap add android

# 4. Sync the built dist/ bundle into android/
npx cap sync android

# 5. Open in Android Studio to inspect permissions, sign, and build APK
npx cap open android
```

### Recommended Native Android Permissions (`AndroidManifest.xml`)
- `android.permission.RECORD_AUDIO` — for voice command listening
- `android.permission.FOREGROUND_SERVICE`
- `android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK` — for uninterrupted screen-lock TTS audio
- `android.permission.FOREGROUND_SERVICE_MICROPHONE` — only when user explicitly enables continuous voice commands
- `android.permission.WAKE_LOCK` — prevents CPU sleep during long lecture playback

### Building a Debug APK via Gradle
```bash
cd android
./gradlew assembleDebug
```
Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`.

### Note on Native Offline Speech Engines
The `TtsEngine` and `AsrEngine` TypeScript interfaces allow plugging in a native Capacitor `sherpa-onnx` Android plugin in the future (including native Hindi and Bengali VITS models) without modifying the React UI, document structuring, or playback controller.
