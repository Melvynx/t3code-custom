import { createTinyAsrEngine, type TinyAsrEngine, type TinyAsrExports } from "./engine";
import {
  TINY_ASR_LANGUAGE_DETECTOR_FILE,
  TINY_ASR_VAD_FILE,
  type TinyAsrFile,
  tinyAsrRecognizers,
} from "./models";
import { readStoredTinyAsrFile } from "./modelStorage";
import type { TinyAsrRequest, TinyAsrResponse } from "./protocol";
import wasmUrl from "./vendor/tinyasr.wasm?url&no-inline";
import relaxedWasmUrl from "./vendor/tinyasr-relaxed.wasm?url&no-inline";

// oxlint-disable-next-line unicorn/require-post-message-target-origin -- workers do not accept a target origin
const answer = (response: TinyAsrResponse) => self.postMessage(response);

async function fetchWasm(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`TinyASR did not load: HTTP ${response.status}`);
  return response.arrayBuffer();
}

async function instantiate(): Promise<TinyAsrEngine> {
  // Relaxed SIMD is faster where the browser has it; validating its build is the feature test.
  const relaxed = await fetchWasm(relaxedWasmUrl);
  const bytes = WebAssembly.validate(relaxed) ? relaxed : await fetchWasm(wasmUrl);
  const { instance } = await WebAssembly.instantiate(bytes, {
    env: { now: () => performance.now() / 1_000 },
  });
  return createTinyAsrEngine(instance.exports as unknown as TinyAsrExports);
}

let engine: Promise<TinyAsrEngine> | undefined;

async function readFile(file: TinyAsrFile) {
  const bytes = await readStoredTinyAsrFile(file);
  if (!bytes) throw new Error(`${file} is not on this device`);
  return bytes;
}

async function load(languages: readonly string[]): Promise<TinyAsrEngine> {
  const loaded = await (engine ??= instantiate());
  const missing = tinyAsrRecognizers(languages).filter(
    (recognizer) => !recognizer.languages.every(loaded.recognizes),
  );
  const needsDetector = languages.length > 1 && !loaded.detectsLanguages();
  if (missing.length === 0 && !needsDetector) return loaded;
  const vad = await readFile(TINY_ASR_VAD_FILE);
  for (const recognizer of missing)
    loaded.loadModel(recognizer.languages, await readFile(recognizer.file), vad);
  if (needsDetector)
    loaded.loadLanguageDetector(await readFile(TINY_ASR_LANGUAGE_DETECTOR_FILE), vad);
  return loaded;
}

let dictation:
  | { readonly id: number; readonly session: ReturnType<TinyAsrEngine["startDictation"]> }
  | undefined;

async function handle(request: TinyAsrRequest) {
  switch (request.type) {
    case "load":
      await load(request.languages);
      return answer({ type: "loaded", id: request.id });
    case "start": {
      const loaded = await load(request.languages);
      dictation?.session.cancel();
      dictation = { id: request.id, session: loaded.startDictation(request) };
      return;
    }
    case "audio":
      if (dictation?.id === request.id)
        answer({ type: "text", id: request.id, text: dictation.session.push(request.pcm) });
      return;
    case "finish": {
      if (dictation?.id !== request.id) return;
      const { session } = dictation;
      dictation = undefined;
      return answer({ type: "transcript", id: request.id, transcript: session.finish() });
    }
    case "cancel":
      if (dictation?.id !== request.id) return;
      dictation.session.cancel();
      dictation = undefined;
      return;
    case "transcribe": {
      const loaded = await load(request.languages);
      return answer({
        type: "transcript",
        id: request.id,
        transcript: loaded.transcribe(request.pcm, request),
      });
    }
  }
}

// One request at a time and in order: loading reads files, and audio must wait for its session.
let queue = Promise.resolve();
self.addEventListener("message", ({ data }: MessageEvent<TinyAsrRequest>) => {
  queue = queue
    .then(() => handle(data))
    .catch((cause: unknown) => {
      if (dictation?.id === data.id) dictation = undefined;
      answer({
        type: "failed",
        id: data.id,
        message: cause instanceof Error ? cause.message : String(cause),
      });
    });
});
