/// <reference lib="webworker" />
import { KokoroTTS } from 'kokoro-js';

type KokoroBackend = 'wasm-q8' | 'webgpu-fp32';

type WorkerRequest =
  | { type: 'load'; modelId: string; backend?: KokoroBackend }
  | { type: 'generate'; requestId: string; text: string; voice: string; speed: number }
  | { type: 'unload' };

type WorkerResponse =
  | { type: 'load_progress'; ratio: number; status: string }
  | { type: 'loaded'; modelId: string; device: string; dtype: string }
  | { type: 'audio'; requestId: string; wavBuffer: ArrayBuffer; sampleRate: number }
  | { type: 'error'; requestId?: string; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let ttsInstance: KokoroTTS | null = null;
let loadedKey = '';
let activeDevice = 'wasm';
let activeDtype = 'q8';

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, transfer);
}

/**
 * Sanitizes raw Float32 PCM samples from Kokoro and encodes a guaranteed-valid
 * 16-bit mono RIFF/WAVE buffer (24 kHz). Eliminates NaN/Inf spikes and quiet output.
 */
function encodeSanitizedWav16(raw: Float32Array, sampleRate: number): { buffer: ArrayBuffer; rms: number } {
  const len = raw.length;
  const clean = new Float32Array(len);
  let peak = 0;
  let sumSq = 0;

  for (let i = 0; i < len; i++) {
    const s = Number.isFinite(raw[i]) ? Math.max(-1, Math.min(1, raw[i])) : 0;
    clean[i] = s;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, len));
  // Gentle peak normalization if output is abnormally quiet (but never amplify pure silence)
  const gain = peak > 0.01 && peak < 0.75 ? Math.min(2.5, 0.9 / peak) : 1.0;

  const byteLen = 44 + len * 2;
  const buffer = new ArrayBuffer(byteLen);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + len * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, len * 2, true);

  let offset = 44;
  for (let i = 0; i < len; i++) {
    const v = Math.max(-1, Math.min(1, clean[i] * gain));
    view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    offset += 2;
  }

  return { buffer, rms };
}

/** Splits extra-long sentences (> 260 chars) safely so Kokoro's 510-phoneme limit never truncates or hums. */
function splitSafeChunk(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= 240) return [cleaned];

  const parts: string[] = [];
  const clauses = cleaned.split(/(?<=[,;:.!?])\s+/);
  let buf = '';
  for (const clause of clauses) {
    if ((buf + ' ' + clause).trim().length <= 240) {
      buf = (buf + ' ' + clause).trim();
    } else {
      if (buf) parts.push(buf);
      if (clause.length <= 240) {
        buf = clause;
      } else {
        // Word wrap ultra-long clause
        let wordBuf = '';
        for (const w of clause.split(' ')) {
          if ((wordBuf + ' ' + w).trim().length <= 220) {
            wordBuf = (wordBuf + ' ' + w).trim();
          } else {
            if (wordBuf) parts.push(wordBuf);
            wordBuf = w;
          }
        }
        buf = wordBuf;
      }
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

function concatFloat32(chunks: Float32Array[], pauseSamples: number): Float32Array {
  const total = chunks.reduce((s, c) => s + c.length, 0) + Math.max(0, chunks.length - 1) * pauseSamples;
  const out = new Float32Array(total);
  let offset = 0;
  chunks.forEach((c, idx) => {
    out.set(c, offset);
    offset += c.length;
    if (idx < chunks.length - 1) offset += pauseSamples;
  });
  return out;
}

async function resolveBackend(preferred: KokoroBackend): Promise<{ device: 'wasm' | 'webgpu'; dtype: 'q8' | 'fp32' }> {
  // Default to WASM q8 — eliminates the well-known Windows WebGPU shader humming/distortion bug!
  if (preferred === 'webgpu-fp32') {
    try {
      const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
      if (nav.gpu) {
        const adapter = await nav.gpu.requestAdapter();
        if (adapter) return { device: 'webgpu', dtype: 'fp32' };
      }
    } catch {
      // Fall back cleanly to WASM q8
    }
  }
  return { device: 'wasm', dtype: 'q8' };
}

async function loadModel(modelId: string, preferred: KokoroBackend = 'wasm-q8'): Promise<void> {
  const { device, dtype } = await resolveBackend(preferred);
  const key = `${modelId}|${device}|${dtype}`;

  if (ttsInstance && loadedKey === key) {
    post({ type: 'loaded', modelId, device, dtype });
    return;
  }

  post({
    type: 'load_progress',
    ratio: 0.03,
    status: `Loading Kokoro-82M (${device.toUpperCase()} / ${dtype})…`,
  });

  const progressMap = new Map<string, { loaded: number; total: number }>();

  const instance = await KokoroTTS.from_pretrained(modelId, {
    dtype,
    device,
    progress_callback: (info: { status?: string; file?: string; loaded?: number; total?: number }) => {
      if (info.file && typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0) {
        progressMap.set(info.file, { loaded: info.loaded, total: info.total });
        let loadedSum = 0;
        let totalSum = 0;
        for (const v of progressMap.values()) {
          loadedSum += v.loaded;
          totalSum += v.total;
        }
        const ratio = Math.min(0.99, loadedSum / Math.max(1, totalSum));
        post({
          type: 'load_progress',
          ratio,
          status: `Downloading Kokoro (${device.toUpperCase()} ${dtype}) ${Math.round(ratio * 100)}%…`,
        });
      } else if (info.status === 'ready') {
        post({ type: 'load_progress', ratio: 0.99, status: 'Initializing Kokoro voice engine…' });
      }
    },
  });

  ttsInstance = instance;
  loadedKey = key;
  activeDevice = device;
  activeDtype = dtype;
  post({ type: 'loaded', modelId, device, dtype });
}

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'load') {
      await loadModel(msg.modelId, msg.backend ?? 'wasm-q8');
      return;
    }

    if (msg.type === 'unload') {
      ttsInstance = null;
      loadedKey = '';
      return;
    }

    if (msg.type === 'generate') {
      if (!ttsInstance) {
        throw new Error('Kokoro-82M model is not loaded yet.');
      }

      const subChunks = splitSafeChunk(msg.text);
      if (subChunks.length === 0) {
        const empty = encodeSanitizedWav16(new Float32Array(1200), 24000);
        post({ type: 'audio', requestId: msg.requestId, wavBuffer: empty.buffer, sampleRate: 24000 }, [empty.buffer]);
        return;
      }

      const sampleRate = 24000;
      const pcmParts: Float32Array[] = [];
      for (const part of subChunks) {
        const audio = await ttsInstance.generate(part, {
          voice: (msg.voice || 'af_heart') as Parameters<KokoroTTS['generate']>[1] extends { voice?: infer V } ? V : never,
          speed: Math.max(0.5, Math.min(2.0, msg.speed || 1.0)),
        });
        pcmParts.push(new Float32Array(audio.audio));
      }

      const merged = concatFloat32(pcmParts, Math.round(sampleRate * 0.08));
      const { buffer, rms } = encodeSanitizedWav16(merged, sampleRate);

      if (rms < 0.0005 && msg.text.trim().length > 2) {
        throw new Error(
          `Kokoro produced silent output on ${activeDevice}/${activeDtype}. Switch backend to WASM q8 or try Edge Natural Voices.`,
        );
      }

      post({ type: 'audio', requestId: msg.requestId, wavBuffer: buffer, sampleRate }, [buffer]);
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: msg.type === 'generate' ? msg.requestId : undefined,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
