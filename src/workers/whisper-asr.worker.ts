/// <reference lib="webworker" />
import { pipeline, env } from '@huggingface/transformers';

// Always fetch weights cleanly into Cache Storage and never touch local disk paths
env.allowLocalModels = false;
env.useBrowserCache = true;

type AsrWorkerRequest =
  | { type: 'load'; modelId: string }
  | { type: 'transcribe'; requestId: string; pcm: Float32Array; sampleRate: number }
  | { type: 'unload' };

type AsrWorkerResponse =
  | { type: 'load_progress'; ratio: number; status: string }
  | { type: 'loaded'; modelId: string; device: string }
  | { type: 'transcript'; requestId: string; text: string }
  | { type: 'error'; requestId?: string; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let transcriber: any = null;
let loadedModelId = '';

function post(msg: AsrWorkerResponse): void {
  ctx.postMessage(msg);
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
  if (transcriber && loadedModelId === modelId) {
    post({ type: 'loaded', modelId, device: 'cached' });
    return;
  }

  post({ type: 'load_progress', ratio: 0.04, status: 'Preparing offline Whisper recognizer…' });
  const device = await detectDevice();
  const progressMap = new Map<string, { loaded: number; total: number }>();

  transcriber = await pipeline('automatic-speech-recognition', modelId, {
    device,
    dtype: device === 'webgpu' ? 'fp32' : 'q8',
    progress_callback: (info: { file?: string; loaded?: number; total?: number; status?: string }) => {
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
          status: `Downloading Whisper model (${Math.round(ratio * 100)}%)…`,
        });
      } else if (info.status === 'ready') {
        post({ type: 'load_progress', ratio: 0.99, status: 'Warming up speech recognizer…' });
      }
    },
  });

  loadedModelId = modelId;
  post({ type: 'loaded', modelId, device });
}

ctx.onmessage = async (event: MessageEvent<AsrWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'load') {
      await loadModel(msg.modelId);
      return;
    }

    if (msg.type === 'unload') {
      transcriber = null;
      loadedModelId = '';
      return;
    }

    if (msg.type === 'transcribe') {
      if (!transcriber) {
        throw new Error('Whisper model is not loaded yet.');
      }
      const result = await transcriber(msg.pcm, {
        return_timestamps: false,
        chunk_length_s: 10,
      });
      const text = typeof result?.text === 'string' ? result.text.trim() : '';
      post({ type: 'transcript', requestId: msg.requestId, text });
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: msg.type === 'transcribe' ? msg.requestId : undefined,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
