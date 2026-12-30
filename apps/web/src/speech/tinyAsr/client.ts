import type { SpeechStreamText } from "@t3tools/contracts/speech";
import type { TinyAsrDictationOptions, TinyAsrTranscript } from "./engine";
import type { TinyAsrRequest, TinyAsrResponse } from "./protocol";

/** The models take about 150 MB of memory and load again in a moment. */
const UNLOAD_AFTER_MS = 5 * 60_000;

interface Pending {
  readonly onText?: ((text: SpeechStreamText) => void) | undefined;
  readonly resolve: (transcript: TinyAsrTranscript | null) => void;
  readonly reject: (error: Error) => void;
}

let worker: Worker | null = null;
let unloadTimer: ReturnType<typeof setTimeout> | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

/** Frees the models. Whatever was still being recognized fails. */
export function unloadTinyAsr(error = new Error("TinyASR stopped.")) {
  clearTimeout(unloadTimer);
  worker?.terminate();
  worker = null;
  const interrupted = [...pending.values()];
  pending.clear();
  for (const { reject } of interrupted) reject(error);
}

function scheduleUnload() {
  clearTimeout(unloadTimer);
  if (worker && pending.size === 0) unloadTimer = setTimeout(unloadTinyAsr, UNLOAD_AFTER_MS);
}

function settle(id: number) {
  const request = pending.get(id);
  pending.delete(id);
  scheduleUnload();
  return request;
}

function startWorker() {
  const started = new Worker(new URL("./tinyAsr.worker.ts", import.meta.url), { type: "module" });
  started.addEventListener("message", ({ data }: MessageEvent<TinyAsrResponse>) => {
    switch (data.type) {
      case "text":
        pending.get(data.id)?.onText?.(data.text);
        return;
      case "loaded":
        settle(data.id)?.resolve(null);
        return;
      case "transcript":
        settle(data.id)?.resolve(data.transcript);
        return;
      case "failed":
        // The WebAssembly instance cannot be trusted after a trap, so the next request gets a new one.
        if (worker === started) unloadTinyAsr(new Error(data.message));
    }
  });
  started.addEventListener("error", (event) => {
    if (worker === started) unloadTinyAsr(new Error(event.message || "TinyASR did not start."));
  });
  return started;
}

function send(request: TinyAsrRequest) {
  worker ??= startWorker();
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- workers do not accept a target origin
  worker.postMessage(request);
}

function request(id: number, onText?: Pending["onText"]) {
  clearTimeout(unloadTimer);
  const { promise, resolve, reject } = Promise.withResolvers<TinyAsrTranscript | null>();
  // A failure can come before anybody awaits the transcript.
  void promise.catch(() => {});
  pending.set(id, { onText, resolve, reject });
  return promise;
}

const requireTranscript = (transcript: TinyAsrTranscript | null) => {
  if (!transcript) throw new Error("TinyASR returned no transcript.");
  return transcript;
};

/** Loads the models for these languages, so the first words do not wait for them. */
export async function loadTinyAsr(languages: readonly string[]): Promise<void> {
  const id = ++nextId;
  const loaded = request(id);
  send({ type: "load", id, languages });
  await loaded;
}

export function startTinyAsrDictation(
  options: TinyAsrDictationOptions,
  onText: (text: SpeechStreamText) => void,
) {
  const id = ++nextId;
  const transcript = request(id, onText);
  send({ type: "start", id, ...options });
  // After a failure the audio has nowhere to go, and must not start another worker.
  const active = () => pending.has(id);
  return {
    feed(pcm: Float32Array) {
      if (active()) send({ type: "audio", id, pcm });
    },
    async finish(): Promise<TinyAsrTranscript> {
      if (active()) send({ type: "finish", id });
      return requireTranscript(await transcript);
    },
    cancel() {
      if (!active()) return;
      send({ type: "cancel", id });
      settle(id);
    },
  };
}

/** Reads a finished recording. Stopping it stops the worker, which cannot be interrupted. */
export async function transcribeWithTinyAsr(
  pcm: Float32Array,
  options: TinyAsrDictationOptions,
  signal: AbortSignal,
): Promise<TinyAsrTranscript> {
  signal.throwIfAborted();
  const id = ++nextId;
  const transcript = request(id);
  send({ type: "transcribe", id, pcm, ...options });
  const stop = () => {
    if (pending.has(id)) unloadTinyAsr();
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    return requireTranscript(await transcript);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
