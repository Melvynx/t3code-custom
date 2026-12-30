import type { SpeechStreamText } from "@t3tools/contracts/speech";
import type { TinyAsrDictationOptions, TinyAsrTranscript } from "./engine";

/** `id` ties an answer to its request; a live dictation keeps one id from `start` to `finish`. */
export type TinyAsrRequest =
  | { readonly type: "load"; readonly id: number; readonly languages: readonly string[] }
  | ({ readonly type: "start"; readonly id: number } & TinyAsrDictationOptions)
  | { readonly type: "audio"; readonly id: number; readonly pcm: Float32Array }
  | { readonly type: "finish"; readonly id: number }
  | { readonly type: "cancel"; readonly id: number }
  | ({
      readonly type: "transcribe";
      readonly id: number;
      readonly pcm: Float32Array;
    } & TinyAsrDictationOptions);

export type TinyAsrResponse =
  | { readonly type: "loaded"; readonly id: number }
  | { readonly type: "text"; readonly id: number; readonly text: SpeechStreamText }
  | { readonly type: "transcript"; readonly id: number; readonly transcript: TinyAsrTranscript }
  | { readonly type: "failed"; readonly id: number; readonly message: string };
