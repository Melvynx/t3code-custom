import type { SpeechStreamText } from "@t3tools/contracts/speech";

/** The part of TinyASR's C API (include/tinyasr.h, include/tinylid.h) that dictation uses. */
export interface TinyAsrExports {
  readonly memory: WebAssembly.Memory;
  tinyasr_alloc(length: number): number;
  tinyasr_dealloc(pointer: number, length: number): void;
  tinyasr_clock(): number;
  tinyasr_load(
    model: number,
    modelLength: number,
    vad: number,
    vadLength: number,
    error: number,
    errorLength: number,
  ): number;
  tinyasr_session_new(
    models: number,
    language: number,
    clock: number,
    beam: number,
    lowCpu: number,
    error: number,
    errorLength: number,
  ): number;
  tinyasr_session_set_context(
    session: number,
    title: number,
    description: number,
    caption: number,
    score: number,
  ): void;
  tinyasr_session_push(session: number, pcm: number, samples: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
  tinyasr_file_new(
    models: number,
    language: number,
    beam: number,
    error: number,
    errorLength: number,
  ): number;
  tinyasr_file_set_context(
    file: number,
    title: number,
    description: number,
    caption: number,
    score: number,
  ): void;
  tinyasr_file_push(file: number, pcm: number, samples: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_free(file: number): void;
  tinylid_load(model: number, length: number): number;
  tinylid_set_vad(model: number, vad: number, length: number): number;
  tinylid_speech(model: number, pcm: number, samples: number, speech: number): bigint;
  tinylid_detect(
    model: number,
    pcm: number,
    samples: number,
    candidates: number,
    language: number,
    languageLength: number,
    probability: number,
  ): number;
}

interface Word {
  readonly text: string;
  /** Glued to the word before it. */
  readonly join?: boolean;
}

type SessionEvent =
  | { readonly type: "commit" | "replace"; readonly words: readonly Word[] }
  | { readonly type: "partial"; readonly open: readonly Word[]; readonly tail: readonly Word[] }
  | { readonly type: "eou"; readonly p: number };

export interface TinyAsrDictationOptions {
  /** Where to start, then what TinyLID may switch to. One entry never switches. */
  readonly languages: readonly string[];
  /** Names and terms the recognizer should prefer. */
  readonly vocabulary: readonly string[];
}

/** Live text and the language it is in. Words in `committed` rarely change, but still can. */
export type TinyAsrLiveText = SpeechStreamText & { readonly language: string };

export interface TinyAsrTranscript {
  readonly text: string;
  readonly language: string;
}

const SAMPLE_RATE = 16_000;
const ERROR_BYTES = 512;
const LANGUAGE_BYTES = 32;

/**
 * TinyASR hears one language per session, so TinyLID listens again each time this much speech has
 * added up, and the recording so far is replayed when the answer changes.
 */
const LANGUAGE_CHECK_SECONDS = [1, 2, 5, 10] as const;
/** Mostly silent audio never reaches the last check; stop holding it for a replay. */
const LANGUAGE_CHECK_MAX_SECONDS = 60;
const LANGUAGE_CHECK_STEP_SECONDS = 0.5;
/**
 * Below this TinyLID is guessing and the language stays as it was. Half a second of French is
 * recognized this surely about every other time, a full second nearly always; wrong answers between
 * French and English stayed under 0.2.
 */
const LANGUAGE_SURE = 0.5;

/**
 * TinyASR settles a whole sentence at its end. Until then a word that kept its spelling for this
 * long, with this many words after it, changes about one time in thirty, so it counts as heard.
 */
const HEARD_SECONDS = 1;
const HEARD_WORDS_BEHIND = 2;

function joinWords(words: readonly Word[], before = ""): string {
  let text = before;
  for (const word of words) text += word.join || !text ? word.text : ` ${word.text}`;
  return text.slice(before.length);
}

/** TinyASR ends an unfinished sentence with dots. Someone who pressed Stop did not dictate them. */
const withoutTrailingDots = (text: string) => text.replace(/(?:\.\.\.|…)$/u, "");

function concatenate(chunks: readonly Float32Array[]): Float32Array<ArrayBuffer> {
  const pcm = new Float32Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.length;
  }
  return pcm;
}

export function createTinyAsrEngine(wasm: TinyAsrExports) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const models = new Map<string, number>();
  let detector = 0;

  // Views are made per use: growing the memory detaches every earlier one.
  const readString = (pointer: number) => {
    const memory = new Uint8Array(wasm.memory.buffer);
    return decoder.decode(memory.slice(pointer, memory.indexOf(0, pointer)));
  };
  const withBytes = <A>(bytes: Uint8Array, use: (pointer: number) => A): A => {
    const pointer = wasm.tinyasr_alloc(bytes.byteLength);
    try {
      new Uint8Array(wasm.memory.buffer).set(bytes, pointer);
      return use(pointer);
    } finally {
      wasm.tinyasr_dealloc(pointer, bytes.byteLength);
    }
  };
  const withString = <A>(text: string, use: (pointer: number) => A): A =>
    withBytes(encoder.encode(`${text.replaceAll("\0", "")}\0`), use);
  const withPcm = <A>(pcm: Float32Array, use: (pointer: number) => A): A =>
    withBytes(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), use);
  /** Runs a constructor that returns null and explains itself in an error buffer. */
  const create = (make: (error: number) => number): number =>
    withBytes(new Uint8Array(ERROR_BYTES), (error) => {
      const pointer = make(error);
      if (pointer === 0) throw new Error(`TinyASR: ${readString(error) || "unknown error"}`);
      return pointer;
    });
  const modelFor = (language: string) => {
    const model = models.get(language);
    if (model === undefined) throw new Error(`TinyASR: no model loaded for ${language}`);
    return model;
  };
  // A lone dot between terms keeps TinyASR from pairing the end of one with the start of the next.
  const withVocabulary = (vocabulary: readonly string[], use: (title: number) => void) => {
    if (vocabulary.length > 0) withString(vocabulary.join(" · "), use);
  };

  const speechSeconds = (pcm: Float32Array) =>
    withPcm(pcm, (audio) =>
      withBytes(
        new Uint8Array(pcm.byteLength),
        (speech) => Number(wasm.tinylid_speech(detector, audio, pcm.length, speech)) / SAMPLE_RATE,
      ),
    );
  /** Null when there is no speech, or too little to be sure. */
  const detectLanguage = (pcm: Float32Array, languages: readonly string[]) =>
    withPcm(pcm, (audio) =>
      withString(languages.join(","), (candidates) =>
        withBytes(new Uint8Array(LANGUAGE_BYTES), (language) =>
          withBytes(new Uint8Array(4), (probability) =>
            wasm.tinylid_detect(
              detector,
              audio,
              pcm.length,
              candidates,
              language,
              LANGUAGE_BYTES,
              probability,
            ) === 1 &&
            new DataView(wasm.memory.buffer).getFloat32(probability, true) >= LANGUAGE_SURE
              ? readString(language)
              : null,
          ),
        ),
      ),
    );

  const openSession = (language: string, vocabulary: readonly string[]) => {
    const session = withString(language, (code) =>
      create((error) =>
        wasm.tinyasr_session_new(
          modelFor(language),
          code,
          wasm.tinyasr_clock(),
          0,
          0,
          error,
          ERROR_BYTES,
        ),
      ),
    );
    withVocabulary(vocabulary, (title) =>
      wasm.tinyasr_session_set_context(session, title, 0, 0, 0),
    );
    return session;
  };

  return {
    recognizes: (language: string) => models.has(language),
    detectsLanguages: () => detector !== 0,

    /** `languages` are the ones this file recognizes; `vad` is Silero's silence detector. */
    loadModel(languages: readonly string[], model: Uint8Array, vad: Uint8Array) {
      const pointer = withBytes(model, (modelBytes) =>
        withBytes(vad, (vadBytes) =>
          create((error) =>
            wasm.tinyasr_load(
              modelBytes,
              model.byteLength,
              vadBytes,
              vad.byteLength,
              error,
              ERROR_BYTES,
            ),
          ),
        ),
      );
      for (const language of languages) models.set(language, pointer);
    },

    loadLanguageDetector(model: Uint8Array, vad: Uint8Array) {
      const pointer = withBytes(model, (bytes) => wasm.tinylid_load(bytes, model.byteLength));
      if (
        pointer === 0 ||
        withBytes(vad, (bytes) => wasm.tinylid_set_vad(pointer, bytes, vad.byteLength)) !== 0
      )
        throw new Error("TinyASR: the language detector could not load");
      detector = pointer;
    },

    /** Live dictation: words appear while they are spoken and settle at each pause. */
    startDictation({ languages, vocabulary }: TinyAsrDictationOptions) {
      let language = languages[0]!;
      let session = openSession(language, vocabulary);
      let committed = "";
      let open: { readonly word: Word; readonly since: number }[] = [];
      let samples = 0;
      let unfinished = false;
      // Audio is kept only while its language can still change.
      let heard: Float32Array[] | null = languages.length > 1 ? [] : null;
      let heardSamples = 0;
      let check = 0;
      let nextCheckAt = LANGUAGE_CHECK_SECONDS[0] * SAMPLE_RATE;

      const apply = (events: number) => {
        for (const event of JSON.parse(readString(events)) as SessionEvent[]) {
          if (event.type === "partial") {
            const previous = open;
            open = [...event.open, ...event.tail].map((word, index) => {
              const known = previous[index];
              return known?.word.text === word.text ? known : { word, since: samples };
            });
          } else if (event.type === "eou") unfinished = event.p <= 0.5;
          else {
            committed =
              event.type === "replace"
                ? joinWords(event.words)
                : committed + joinWords(event.words, committed);
            open = open.slice(event.words.length);
          }
        }
      };
      const push = (pcm: Float32Array) => {
        samples += pcm.length;
        apply(withPcm(pcm, (audio) => wasm.tinyasr_session_push(session, audio, pcm.length)));
      };
      const liveText = (): TinyAsrLiveText => {
        const changing = open.findIndex(
          ({ since }, index) =>
            samples - since < HEARD_SECONDS * SAMPLE_RATE ||
            index >= open.length - HEARD_WORDS_BEHIND,
        );
        const words = open.map(({ word }) => word);
        const heard = committed + joinWords(words.slice(0, Math.max(0, changing)), committed);
        return {
          committed: heard,
          tentative: withoutTrailingDots(joinWords(words.slice(Math.max(0, changing)), heard)),
          language,
        };
      };
      const free = () => {
        wasm.tinyasr_session_free(session);
        session = 0;
        heard = null;
      };
      const restartIn = (next: string, pcm: Float32Array) => {
        wasm.tinyasr_session_free(session);
        session = 0;
        session = openSession(next, vocabulary);
        language = next;
        committed = "";
        open = [];
        samples = 0;
        unfinished = false;
        push(pcm);
      };
      const checkLanguage = () => {
        if (!heard || heardSamples < nextCheckAt) return;
        nextCheckAt = heardSamples + LANGUAGE_CHECK_STEP_SECONDS * SAMPLE_RATE;
        const pcm = concatenate(heard);
        heard = [pcm];
        if (speechSeconds(pcm) >= LANGUAGE_CHECK_SECONDS[check]!) {
          check += 1;
          const detected = detectLanguage(pcm, languages);
          if (detected && detected !== language) restartIn(detected, pcm);
        }
        if (
          check === LANGUAGE_CHECK_SECONDS.length ||
          heardSamples >= LANGUAGE_CHECK_MAX_SECONDS * SAMPLE_RATE
        )
          heard = null;
      };

      return {
        push(pcm: Float32Array): TinyAsrLiveText {
          push(pcm);
          if (heard) {
            heard.push(pcm);
            heardSamples += pcm.length;
            checkLanguage();
          }
          return liveText();
        },
        finish(): TinyAsrTranscript {
          try {
            // The recording ended before the language was settled: ask once more about all of it.
            if (heard && heardSamples > 0) {
              const pcm = concatenate(heard);
              const detected = detectLanguage(pcm, languages);
              if (detected && detected !== language) restartIn(detected, pcm);
            }
            apply(wasm.tinyasr_session_finish(session));
            return { text: unfinished ? withoutTrailingDots(committed) : committed, language };
          } finally {
            free();
          }
        },
        cancel() {
          if (session !== 0) free();
        },
      };
    },

    /** A finished recording, read once with its full context. */
    transcribe(
      pcm: Float32Array,
      { languages, vocabulary }: TinyAsrDictationOptions,
    ): TinyAsrTranscript {
      const language = (languages.length > 1 && detectLanguage(pcm, languages)) || languages[0]!;
      const file = withString(language, (code) =>
        create((error) => wasm.tinyasr_file_new(modelFor(language), code, 0, error, ERROR_BYTES)),
      );
      try {
        withVocabulary(vocabulary, (title) => wasm.tinyasr_file_set_context(file, title, 0, 0, 0));
        const words: Word[] = [];
        const drain = () => {
          for (let next = wasm.tinyasr_file_next(file); next; next = wasm.tinyasr_file_next(file))
            words.push(...(JSON.parse(readString(next)) as Word[]));
        };
        for (let offset = 0; offset < pcm.length; offset += 5 * SAMPLE_RATE) {
          const chunk = pcm.subarray(offset, offset + 5 * SAMPLE_RATE);
          withPcm(chunk, (audio) => wasm.tinyasr_file_push(file, audio, chunk.length));
          drain();
        }
        wasm.tinyasr_file_finish(file);
        drain();
        return { text: joinWords(words), language };
      } finally {
        wasm.tinyasr_file_free(file);
      }
    },
  };
}

export type TinyAsrEngine = ReturnType<typeof createTinyAsrEngine>;
