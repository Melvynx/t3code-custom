import { translatableMessage } from "@t3tools/client-runtime/errors";
import {
  throwIfVoiceTranscriptionAborted,
  type VoiceInputFailure,
  VoiceTranscriptionError,
} from "@t3tools/client-runtime/voice-input";
import type { SpeechTranscriptionOptions } from "@t3tools/contracts/speech";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import {
  applySpeechAliases,
  normalizeSpeechCustomWords,
  speechRecognitionWords,
} from "../../../../server/src/speech/customWords";
import { removeSpeechFillerWords } from "../../../../server/src/speech/fillerWords";
import { createBrowserPcmCapture } from "../browserPcmCapture";
import { loadTinyAsr, startTinyAsrDictation, transcribeWithTinyAsr } from "./client";
import type { TinyAsrLiveText, TinyAsrTranscript } from "./engine";
import { refreshTinyAsrModels, rememberTinyAsrLanguage, tinyAsrLanguages } from "./modelState";

const isVoiceTranscriptionError = Schema.is(VoiceTranscriptionError);

/** Names people dictate here all day, which the recognizer otherwise hears as everyday words. */
const APP_VOCABULARY = ["Claude", "Codex", "Anthropic", "OpenAI", "ChatGPT", "GitHub"];

const cancelled = () =>
  new VoiceTranscriptionError({
    code: "cancelled",
    ...translatableMessage(msg("Voice transcription was cancelled.")),
  });

/** Applies the dictionary and the filler setting in the environments' order. */
function correctText({ text, language }: TinyAsrTranscript, options: SpeechTranscriptionOptions) {
  const corrected = applySpeechAliases(text, options.speechCustomWords);
  return (
    options.speechRemoveFillerWords
      ? removeSpeechFillerWords(corrected, language, options.speechCorrectionWord)
      : corrected
  ).trim();
}

function finishTranscript(transcript: TinyAsrTranscript, options: SpeechTranscriptionOptions) {
  if (transcript.text) rememberTinyAsrLanguage(transcript.language);
  return correctText(transcript, options);
}

/** Recognizes speech in this browser with TinyASR; audio never leaves the device. */
export function createTinyAsrVoiceInputPlatform(input: {
  readonly hasAudioConsent: () => boolean;
  readonly getTranscriptionOptions: () => SpeechTranscriptionOptions;
  readonly getMicrophoneId: () => string | Promise<string>;
  readonly onLevel: (level: number) => void;
  readonly onText: (text: TinyAsrLiveText) => void;
  readonly onError: (failure: VoiceInputFailure) => void;
}) {
  return createBrowserPcmCapture(input, async ({ signal }, canStream) => {
    const options = input.getTranscriptionOptions();
    const request = {
      languages: tinyAsrLanguages(options.speechLanguage),
      vocabulary: speechRecognitionWords(options.speechHints, [
        ...normalizeSpeechCustomWords(options.speechCustomWords).terms,
        ...APP_VOCABULARY,
      ]),
    };
    const transcribePcm = async (pcm: Float32Array, transcriptionSignal: AbortSignal) => {
      try {
        const transcript = await transcribeWithTinyAsr(pcm, request, transcriptionSignal);
        if (!input.hasAudioConsent()) throw cancelled();
        return finishTranscript(transcript, options);
      } catch (cause) {
        throwIfVoiceTranscriptionAborted(transcriptionSignal);
        throw cause;
      }
    };
    await loadTinyAsr(request.languages).catch(async (cause: unknown) => {
      // The browser may have cleared the models since the editor looked; the next press downloads them.
      await refreshTinyAsrModels();
      throw cause;
    });
    throwIfVoiceTranscriptionAborted(signal);
    const batch = {
      locale: request.languages[0]!,
      transcribe: async (
        uri: string,
        { signal: transcriptionSignal }: { readonly signal: AbortSignal },
      ) => {
        const response = await fetch(uri, { signal: transcriptionSignal });
        return transcribePcm(new Float32Array(await response.arrayBuffer()), transcriptionSignal);
      },
    };
    // A recording that ended while the models loaded is read as a whole.
    if (!canStream()) return batch;

    const dictation = startTinyAsrDictation(request, (text) => {
      if (signal.aborted) return;
      // The draft takes these words as they come, so they get the same corrections as at the end.
      const committed = correctText({ ...text, text: text.committed }, options);
      input.onText({ ...text, committed });
    });
    signal.addEventListener("abort", dictation.cancel, { once: true });
    const recorded: Float32Array[] = [];
    return {
      ...batch,
      streaming: {
        feed(pcm) {
          recorded.push(pcm);
          dictation.feed(pcm);
        },
        async finish({ signal: finishSignal }) {
          try {
            const transcript = await dictation.finish();
            throwIfVoiceTranscriptionAborted(finishSignal);
            if (!input.hasAudioConsent()) throw cancelled();
            return finishTranscript(transcript, options);
          } catch (cause) {
            throwIfVoiceTranscriptionAborted(finishSignal);
            if (isVoiceTranscriptionError(cause)) throw cause;
            // Live recognition broke down, but the whole recording is still here: read it once more.
            const pcm = new Float32Array(await new Blob(recorded as BlobPart[]).arrayBuffer());
            return transcribePcm(pcm, finishSignal);
          }
        },
      },
    };
  });
}
