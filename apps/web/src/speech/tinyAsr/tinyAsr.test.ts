// oxlint-disable-next-line effecttsgo/node-builtin-import -- reads the vendored WebAssembly, outside any Effect runtime
import * as NodeFSP from "node:fs/promises";
import * as NodeZlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createTinyAsrEngine, type TinyAsrExports } from "./engine";
import { downloadTinyAsrFile, resolveTinyAsrLanguages } from "./models";

afterEach(() => {
  vi.unstubAllGlobals();
});

type FakeSession = { readonly language: string; samples: number };

/** Stands in for the recognizer: a session's text is its language and how much it heard. */
function fakeEngine(detect: (samples: number) => { language: string; probability: number }) {
  const memory = new WebAssembly.Memory({ initial: 16 });
  const sessions: FakeSession[] = [];
  let free = 1_024;
  const alloc = (length: number) => {
    const pointer = free;
    free += Math.ceil((length + 1) / 16) * 16;
    if (free > memory.buffer.byteLength) memory.grow(64);
    return pointer;
  };
  const read = (pointer: number) => {
    const bytes = new Uint8Array(memory.buffer);
    return new TextDecoder().decode(bytes.slice(pointer, bytes.indexOf(0, pointer)));
  };
  const write = (text: string, pointer = alloc(text.length)) => {
    new Uint8Array(memory.buffer).set(new TextEncoder().encode(`${text}\0`), pointer);
    return pointer;
  };
  const engine = createTinyAsrEngine({
    memory,
    tinyasr_alloc: alloc,
    tinyasr_dealloc: () => {},
    tinyasr_clock: () => 0,
    tinyasr_load: () => 1,
    tinyasr_session_new: (_models: number, language: number) =>
      sessions.push({ language: read(language), samples: 0 }),
    tinyasr_session_push: (session: number, _pcm: number, samples: number) => {
      const current = sessions[session - 1]!;
      current.samples += samples;
      const word = { text: `${current.language}:${current.samples / 16_000}` };
      return write(JSON.stringify([{ type: "partial", open: [word], tail: [] }]));
    },
    tinyasr_session_finish: (session: number) => {
      const current = sessions[session - 1]!;
      return write(
        JSON.stringify([
          {
            type: "commit",
            words: [
              { text: current.language },
              { text: `${current.samples / 16_000}` },
              { text: "s...", join: true },
            ],
          },
          { type: "eou", at: 0, p: 0.2 },
        ]),
      );
    },
    tinyasr_session_free: () => {},
    tinylid_load: () => 1,
    tinylid_set_vad: () => 0,
    tinylid_speech: (_model: number, _pcm: number, samples: number) => BigInt(samples),
    tinylid_detect: (
      _model: number,
      _pcm: number,
      samples: number,
      _candidates: number,
      language: number,
      _length: number,
      probability: number,
    ) => {
      const detected = detect(samples);
      write(detected.language, language);
      new DataView(memory.buffer).setFloat32(probability, detected.probability, true);
      return 1;
    },
  } as unknown as TinyAsrExports);
  engine.loadModel(["en", "fr"], new Uint8Array(1), new Uint8Array(1));
  engine.loadLanguageDetector(new Uint8Array(1), new Uint8Array(1));
  return engine;
}

const seconds = (value: number) => new Float32Array(value * 16_000);

describe("live dictation", () => {
  it("replays everything heard in the language it turns out to be", () => {
    const dictation = fakeEngine((samples) => ({
      language: "fr",
      probability: samples >= 32_000 ? 0.9 : 0.3,
    })).startDictation({ languages: ["en", "fr"], vocabulary: [] });
    expect(dictation.push(seconds(1))).toEqual({
      committed: "",
      tentative: "en:1",
      language: "en",
    });
    expect(dictation.push(seconds(1))).toEqual({
      committed: "",
      tentative: "fr:2",
      language: "fr",
    });
    // Stop cut the sentence short, so its dots go too.
    expect(dictation.finish()).toEqual({ text: "fr 2s", language: "fr" });
  });

  it("asks about a clip too short for a check, and keeps its language when unsure", () => {
    const heard = (probability: number) => {
      const dictation = fakeEngine(() => ({ language: "fr", probability })).startDictation({
        languages: ["en", "fr"],
        vocabulary: [],
      });
      dictation.push(seconds(0.5));
      return dictation.finish().language;
    };
    expect([heard(0.7), heard(0.3)]).toEqual(["fr", "en"]);
  });
});

it("keeps to the WebAssembly interface of the vendored builds", async () => {
  for (const build of ["tinyasr.wasm", "tinyasr-relaxed.wasm"]) {
    const bytes = await NodeFSP.readFile(new URL(`./vendor/${build}`, import.meta.url));
    const { instance } = await WebAssembly.instantiate(bytes, { env: { now: () => 0 } });
    const engine = createTinyAsrEngine(instance.exports as unknown as TinyAsrExports);
    const damaged = new Uint8Array(64);
    expect(() => engine.loadModel(["fr"], damaged, damaged)).toThrow(/^TinyASR: \w/);
    expect(() => engine.loadLanguageDetector(damaged, damaged)).toThrow(/^TinyASR: \w/);
  }
});

it("listens for the person's languages, English and French, or only for a chosen one", () => {
  expect(resolveTinyAsrLanguages("auto", [null, "fr", "en-US", "fr-FR", "ja"])).toEqual([
    "fr",
    "en",
  ]);
  expect(resolveTinyAsrLanguages("auto", ["ja", "de"])).toEqual(["de", "en", "fr"]);
  expect(resolveTinyAsrLanguages("auto", ["en-US"])).toEqual(["en", "fr"]);
  expect(resolveTinyAsrLanguages("de", ["fr"])).toEqual(["de"]);
});

it("refuses a model that does not match its checksum, from every source", async () => {
  const fetched = vi.fn(async () => new Response(NodeZlib.gzipSync("not the model")));
  vi.stubGlobal("fetch", fetched);
  await expect(
    downloadTinyAsrFile("fr-de.tzf", {
      signal: new AbortController().signal,
      onProgress: () => {},
    }),
  ).rejects.toThrow("checksum");
  expect(fetched).toHaveBeenCalledTimes(2);
});
