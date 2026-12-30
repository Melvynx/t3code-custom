/** A product name, shown untranslated. */
export const TINY_ASR_LABEL = "TinyASR";

/**
 * Files are pinned to one commit and to the SHA-256 of their unpacked bytes, so a changed or
 * damaged download is refused wherever it came from. To update, change both together with the
 * WebAssembly in `vendor/`: a model only loads in the library version it was made for.
 */
const SOURCES = [
  "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/",
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/",
] as const;

const FILES = {
  "fr-de.tzf": {
    sha256: "18d414e8063fc51930fde88790432d1072043f8a23962c494371471d3cdbb4dc",
    downloadSize: 32_274_593,
  },
  "en-es-it-pt.tzf": {
    sha256: "93d31b5893148bc52012611ad0075fd84d1b51eee5b32bac8fca39fa1c8afdf3",
    downloadSize: 32_201_841,
  },
  "silero_vad.onnx": {
    sha256: "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31",
    downloadSize: 1_936_861,
  },
  "tinylid.bin": {
    sha256: "fd4535843d26625a3267b5ca269e145007c62188da718672930bb409653e64bc",
    downloadSize: 3_878_012,
  },
} as const;

export type TinyAsrFile = keyof typeof FILES;

export const TINY_ASR_VAD_FILE: TinyAsrFile = "silero_vad.onnx";
export const TINY_ASR_LANGUAGE_DETECTOR_FILE: TinyAsrFile = "tinylid.bin";

const RECOGNIZERS: readonly {
  readonly file: TinyAsrFile;
  readonly languages: readonly string[];
}[] = [
  { file: "fr-de.tzf", languages: ["fr", "de"] },
  { file: "en-es-it-pt.tzf", languages: ["en", "es", "it", "pt"] },
];

export const TINY_ASR_LANGUAGES: readonly string[] = RECOGNIZERS.flatMap(
  ({ languages }) => languages,
);

export const tinyAsrRecognizers = (languages: readonly string[]) =>
  RECOGNIZERS.filter((recognizer) =>
    recognizer.languages.some((language) => languages.includes(language)),
  );

/** What must be on this device to recognize these languages. */
export const tinyAsrFiles = (languages: readonly string[]): readonly TinyAsrFile[] => [
  TINY_ASR_VAD_FILE,
  ...(languages.length > 1 ? [TINY_ASR_LANGUAGE_DETECTOR_FILE] : []),
  ...tinyAsrRecognizers(languages).map(({ file }) => file),
];

export const tinyAsrDownloadSize = (files: readonly TinyAsrFile[]) =>
  files.reduce((size, file) => size + FILES[file].downloadSize, 0);

export const tinyAsrFileKey = (file: TinyAsrFile) => `${file}@${FILES[file].sha256}`;

export const TINY_ASR_FILE_KEYS: ReadonlySet<string> = new Set(
  (Object.keys(FILES) as TinyAsrFile[]).map(tinyAsrFileKey),
);

/**
 * The languages one dictation listens for, the likeliest first. "auto" means the ones this person
 * reads (in likelihood order), then English and French: many French speakers here keep their
 * computer in English, and TinyLID tells these two apart reliably. Not everything the models know,
 * because it confidently took short English clips for Spanish when it could answer all six.
 */
export function resolveTinyAsrLanguages(
  preference: string,
  known: readonly (string | null | undefined)[],
): readonly string[] {
  if (TINY_ASR_LANGUAGES.includes(preference)) return [preference];
  const languages = [...known, "en", "fr"].flatMap((language) => {
    const base = language?.toLowerCase().split(/[-_]/, 1)[0];
    return base && TINY_ASR_LANGUAGES.includes(base) ? [base] : [];
  });
  return [...new Set(languages)];
}

const toHex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

export async function matchesTinyAsrFile(file: TinyAsrFile, bytes: Uint8Array<ArrayBuffer>) {
  return toHex(await crypto.subtle.digest("SHA-256", bytes)) === FILES[file].sha256;
}

/** Downloads, unpacks and verifies one file, from the mirror when the first source fails. */
export async function downloadTinyAsrFile(
  file: TinyAsrFile,
  options: { readonly signal: AbortSignal; readonly onProgress: (downloaded: number) => void },
): Promise<Uint8Array<ArrayBuffer>> {
  let failure: unknown;
  for (const source of SOURCES) {
    try {
      const response = await fetch(`${source}${file}.gz`, {
        signal: options.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok || !response.body) throw new Error(`${file}: HTTP ${response.status}`);
      let downloaded = 0;
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          transform(chunk, controller) {
            downloaded += chunk.byteLength;
            options.onProgress(downloaded);
            controller.enqueue(chunk);
          },
        }),
      );
      const unpacked = await new Response(
        counted.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const bytes = new Uint8Array(unpacked);
      if (!(await matchesTinyAsrFile(file, bytes)))
        throw new Error(`${file}: the download does not match its checksum`);
      return bytes;
    } catch (cause) {
      options.signal.throwIfAborted();
      failure = cause;
    }
  }
  throw failure;
}
