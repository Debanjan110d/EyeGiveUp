import type { SpeakCallbacks, SpeakOptions, TtsEngine, VoiceInfo } from './types';

/**
 * Zero-download local OS TTS engine built on `window.speechSynthesis`.
 * Strictly prefers `localService === true` voices so offline use is honest and predictable.
 * Emits genuine `word-boundary` events on OS voices that support them (Windows OneCore / Edge).
 */
export class SystemTtsEngine implements TtsEngine {
  readonly id = 'system' as const;
  readonly name = 'Local System Voices (Zero Download)';
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  isAvailable(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  listVoices(allowOnline = false): VoiceInfo[] {
    if (!this.isAvailable()) return [];
    const voices = window.speechSynthesis.getVoices();
    const mapped = voices.map((v): VoiceInfo => ({
      id: v.voiceURI || v.name,
      name: v.name,
      language: v.lang || 'en-US',
      engine: 'system',
      quality: 'standard',
      localOnly: v.localService !== false,
      description: v.localService !== false ? 'Local offline OS voice' : 'Network-backed browser voice',
    }));

    const filtered = allowOnline ? mapped : mapped.filter((v) => v.localOnly);
    // Fallback if a browser reports zero localService flags
    const finalList = filtered.length > 0 ? filtered : mapped;
    return finalList.sort((a, b) => {
      const aEn = a.language.toLowerCase().startsWith('en') ? 0 : 1;
      const bEn = b.language.toLowerCase().startsWith('en') ? 0 : 1;
      if (aEn !== bEn) return aEn - bEn;
      if (a.localOnly !== b.localOnly) return a.localOnly ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  private findNativeVoice(voiceId: string): SpeechSynthesisVoice | undefined {
    if (!this.isAvailable()) return undefined;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return undefined;
    if (voiceId) {
      const exact = voices.find((v) => v.voiceURI === voiceId || v.name === voiceId);
      if (exact) return exact;
    }
    return (
      voices.find((v) => v.localService && v.lang.toLowerCase().startsWith('en')) ??
      voices.find((v) => v.localService) ??
      voices[0]
    );
  }

  speak(options: SpeakOptions, callbacks: SpeakCallbacks): Promise<void> {
    if (!this.isAvailable()) {
      const err = new Error('Speech synthesis is not supported in this browser.');
      callbacks.onError?.(err);
      return Promise.reject(err);
    }

    const { text, voiceId, rate, volume, signal } = options;
    if (!text.trim()) {
      callbacks.onEnd?.();
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        resolve();
        return;
      }

      // Cancel any stray utterance cleanly before starting
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      const voice = this.findNativeVoice(voiceId);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      }
      utterance.rate = Math.max(0.5, Math.min(3.0, rate));
      utterance.volume = Math.max(0, Math.min(1, volume));

      let settled = false;
      let startTime = performance.now();
      let receivedBoundary = false;

      const cleanup = () => {
        if (this.keepAliveTimer) {
          clearInterval(this.keepAliveTimer);
          this.keepAliveTimer = null;
        }
        signal.removeEventListener('abort', onAbort);
        if (this.activeUtterance === utterance) {
          this.activeUtterance = null;
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        resolve();
      };

      signal.addEventListener('abort', onAbort, { once: true });

      utterance.onstart = () => {
        startTime = performance.now();
        callbacks.onStart?.();
        // Workaround for Chromium's ~15s speechSynthesis stall bug on long sentences
        this.keepAliveTimer = setInterval(() => {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        }, 12000);
      };

      utterance.onboundary = (event) => {
        if (event.name === 'word' || event.name === undefined) {
          receivedBoundary = true;
          const elapsedSec = (performance.now() - startTime) / 1000;
          callbacks.onWordBoundary?.({
            charIndex: event.charIndex,
            charLength: event.charLength || 1,
            elapsedSec,
            totalSec: Math.max(elapsedSec + 0.5, text.length / (14 * Math.max(0.5, rate))),
            precision: 'word-boundary',
          });
        }
      };

      utterance.onend = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (!receivedBoundary) {
          callbacks.onWordBoundary?.({
            charIndex: text.length,
            charLength: 0,
            elapsedSec: (performance.now() - startTime) / 1000,
            totalSec: (performance.now() - startTime) / 1000,
            precision: 'sentence',
          });
        }
        callbacks.onEnd?.();
        resolve();
      };

      utterance.onerror = (event) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (event.error === 'canceled' || event.error === 'interrupted') {
          resolve();
          return;
        }
        const err = new Error(`System TTS error: ${event.error || 'synthesis failed'}`);
        callbacks.onError?.(err);
        reject(err);
      };

      this.activeUtterance = utterance;
      window.speechSynthesis.speak(utterance);
    });
  }

  stop(): void {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    this.activeUtterance = null;
    if (this.isAvailable()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }
}
