/// <reference lib="webworker" />
import { KokoroTTS } from 'kokoro-js';

type WorkerRequest =
  | { type: 'load'; modelId: string }
  | { type: 'generate'; requestId: string; text: string; voice: string; speed: number }
  | { type: 'unload' };

type WorkerResponse =
  | { type: 'load_progress'; ratio: number; status: string }
  | { type: 'loaded'; modelId: string; device: string }
  | { type: 'audio'; requestId: string; wavBuffer: ArrayBuffer; sampleRate: number }
  | { type: 'error'; requestId?: string; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let ttsInstance: KokoroTTS | null = null;
let loadedModelId = '';
let activeDevice = 'wasm';

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, transfer);
}

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
    if (nav.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fallback to WASM
  }
  return 'wasm';
}

async function loadModel(modelId: string): Promise<void> {
  if (ttsInstance && loadedModelId === modelId) {
    post({ type: 'loaded', modelId, device: activeDevice });
    return;
  }

  post({ type: 'load_progress', ratio: 0.02, status: 'Checking local hardware acceleration…' });
  const device = await detectDevice();
  activeDevice = device;
  const dtype = device === 'webgpu' ? 'fp32' : 'q8';

  post({
    type: 'load_progress',
    ratio: 0.06,
    status: `Loading Kokoro-82M (${device.toUpperCase()} / ${dtype})…`,
  });

  const progressMap = new Map<string, { loaded: number; total: number }>();

  const instance = await KokoroTTS.from_pretrained(modelId, {
    dtype,
    device,
    progress_callback: (info: { status?: string; file?: string; loaded?: number; total?: number; progress?: number }) => {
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
          status: `Downloading model weights (${Math.round(ratio * 100)}%)…`,
        });
      } else if (info.status === 'ready') {
        post({ type: 'load_progress', ratio: 0.99, status: 'Initializing voice engine…' });
      }
    },
  });

  ttsInstance = instance;
  loadedModelId = modelId;
  post({ type: 'loaded', modelId, device });
}

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'load') {
      await loadModel(msg.modelId);
      return;
    }

    if (msg.type === 'unload') {
      ttsInstance = null;
      loadedModelId = '';
      return;
    }

    if (msg.type === 'generate') {
      if (!ttsInstance) {
        throw new Error('Kokoro-82M model is not loaded yet.');
      }
      const audio = await ttsInstance.generate(msg.text, {
        voice: msg.voice as Parameters<KokoroTTS['generate']>[1] extends { voice?: infer V } ? V : never,
        speed: Math.max(0.5, Math.min(2.0, msg.speed || 1.0)),
      });
      const blob = audio.toBlob();
      const wavBuffer = await blob.arrayBuffer();
      post(
        {
          type: 'audio',
          requestId: msg.requestId,
          wavBuffer,
          sampleRate: audio.sampling_rate || 24000,
        },
        [wavBuffer],
      );
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: msg.type === 'generate' ? msg.requestId : undefined,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
