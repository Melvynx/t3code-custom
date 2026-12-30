import { getLocale } from "gt-react";
import * as Schema from "effect/Schema";
import { useEffect, useSyncExternalStore } from "react";

import { readLocalStorageValue, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import { preferredSpeechLanguages } from "../preferredSpeechLanguages";
import { unloadTinyAsr } from "./client";
import {
  downloadTinyAsrFile,
  resolveTinyAsrLanguages,
  TINY_ASR_FILE_KEYS,
  type TinyAsrFile,
  tinyAsrDownloadSize,
  tinyAsrFileKey,
  tinyAsrFiles,
} from "./models";
import {
  clearStoredTinyAsrFiles,
  deleteStoredTinyAsrFile,
  listStoredTinyAsrFiles,
  storeTinyAsrFile,
} from "./modelStorage";

const LANGUAGE_KEY = "t3code:tinyasr-language:v1";
const Language = Schema.NullOr(Schema.String);

/** The languages a dictation started now listens for, led by the one heard last. */
export const tinyAsrLanguages = (preference: string) =>
  resolveTinyAsrLanguages(preference, [
    readLocalStorageValue(LANGUAGE_KEY, null, Language),
    getLocale(),
    ...preferredSpeechLanguages(),
  ]);

export function rememberTinyAsrLanguage(language: string) {
  if (readLocalStorageValue(LANGUAGE_KEY, null, Language) !== language)
    writeLocalStorageValue(LANGUAGE_KEY, language, null, Language);
}

interface TinyAsrModelState {
  /** Null until this device's storage has been read. */
  readonly stored: ReadonlySet<string> | null;
  readonly download: { readonly downloaded: number; readonly total: number } | null;
  /** The last download failed or was cancelled, so only a person starts the next one. */
  readonly paused: boolean;
}

let state: TinyAsrModelState = { stored: null, download: null, paused: false };
const listeners = new Set<() => void>();
let activeDownload: { readonly promise: Promise<void>; readonly abort: AbortController } | null =
  null;

function publish(change: Partial<TinyAsrModelState>) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const missingFiles = (stored: ReadonlySet<string>, files: readonly TinyAsrFile[]) =>
  files.filter((file) => !stored.has(tinyAsrFileKey(file)));

/** Reads what this device holds. Unreadable storage counts as empty; the download reports why. */
export async function refreshTinyAsrModels(): Promise<ReadonlySet<string>> {
  const stored = await listStoredTinyAsrFiles().catch(() => new Set<string>());
  publish({ stored });
  return stored;
}

export async function hasTinyAsrModels(languages: readonly string[]): Promise<boolean> {
  return missingFiles(await refreshTinyAsrModels(), tinyAsrFiles(languages)).length === 0;
}

async function download(languages: readonly string[], abort: AbortController) {
  const stored = await refreshTinyAsrModels();
  const files = missingFiles(stored, tinyAsrFiles(languages));
  if (files.length === 0) return;
  // Files of an earlier version are never read again.
  for (const key of stored) if (!TINY_ASR_FILE_KEYS.has(key)) await deleteStoredTinyAsrFile(key);
  const total = tinyAsrDownloadSize(files);
  const progress = new Map<TinyAsrFile, number>();
  publish({ download: { downloaded: 0, total }, paused: false });
  await Promise.all(
    files.map(async (file) => {
      const bytes = await downloadTinyAsrFile(file, {
        signal: abort.signal,
        onProgress: (downloaded) => {
          progress.set(file, downloaded);
          if (!abort.signal.aborted)
            publish({
              download: {
                downloaded: [...progress.values()].reduce((sum, value) => sum + value, 0),
                total,
              },
            });
        },
      });
      await storeTinyAsrFile(file, bytes);
    }),
  );
}

/** Downloads what these languages still need. Callers share one download. */
export function downloadTinyAsrModels(languages: readonly string[]): Promise<void> {
  if (activeDownload) return activeDownload.promise;
  const abort = new AbortController();
  const promise = download(languages, abort)
    .catch((cause: unknown) => {
      // One failed file stops the others.
      abort.abort(cause);
      publish({ paused: true });
      throw cause;
    })
    .finally(async () => {
      activeDownload = null;
      publish({ download: null });
      await refreshTinyAsrModels();
    });
  activeDownload = { promise, abort };
  return promise;
}

export function cancelTinyAsrDownload() {
  activeDownload?.abort.abort(new DOMException("Cancelled", "AbortError"));
}

export async function deleteTinyAsrModels() {
  cancelTinyAsrDownload();
  await activeDownload?.promise.catch(() => {});
  unloadTinyAsr();
  // If storage refuses, the models are still listed below.
  await clearStoredTinyAsrFiles().catch(() => {});
  publish({ paused: true });
  await refreshTinyAsrModels();
}

/**
 * Whether the files for these languages are on this device, while `enabled`. Choosing TinyASR or
 * another language is what asks for them, so missing ones download on their own.
 */
export function useTinyAsrModels(languages: readonly string[], enabled: boolean) {
  const { stored, download: progress, paused } = useSyncExternalStore(subscribe, () => state);
  const files = tinyAsrFiles(languages);
  const missing = stored === null ? null : missingFiles(stored, files);
  const wanted = languages.join(",");
  const needsDownload = enabled && !paused && progress === null && missing?.length !== 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads this device's model storage, then fetches what the chosen languages lack
  useEffect(() => {
    if (needsDownload) void downloadTinyAsrModels(wanted.split(",")).catch(() => {});
  }, [needsDownload, wanted]);
  return {
    /** Null until this device's storage has been read. */
    ready: missing === null ? null : missing.length === 0,
    download: progress,
    size: tinyAsrDownloadSize(files),
  };
}
