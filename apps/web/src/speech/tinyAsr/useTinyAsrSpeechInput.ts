import { msg, useMessages } from "gt-react";

import { toastManager } from "../../components/ui/toast";
import { useClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { loadTinyAsr } from "./client";
import { TINY_ASR_LABEL } from "./models";
import {
  cancelTinyAsrDownload,
  downloadTinyAsrModels,
  hasTinyAsrModels,
  tinyAsrLanguages,
  useTinyAsrModels,
} from "./modelState";

/** What an editor needs from TinyASR before it records: its models, on this device. */
export function useTinyAsrSpeechInput(enabled: boolean) {
  const m = useMessages();
  const preference = useClientSettings((settings) => settings.speechLanguage);
  const models = useTinyAsrModels(tinyAsrLanguages(preference), enabled);
  return {
    ready: models.ready === true,
    download: enabled ? models.download : null,
    cancelDownload: cancelTinyAsrDownload,
    prewarm: useStableCallback(() => {
      if (models.ready) void loadTinyAsr(tinyAsrLanguages(preference)).catch(() => {});
    }),
    /** True when recording can start now. Otherwise the models download, and a note says when to try again. */
    prepare: useStableCallback(async () => {
      const languages = tinyAsrLanguages(preference);
      if (await hasTinyAsrModels(languages)) return true;
      try {
        await downloadTinyAsrModels(languages);
        if (!(await hasTinyAsrModels(languages))) await downloadTinyAsrModels(languages);
        toastManager.add({
          type: "success",
          title: m(msg("Voice input is ready")),
          description: m(msg("Press the microphone to start dictating.")),
        });
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return false;
        toastManager.add({
          type: "error",
          title: m(msg`Could not download ${{ model: TINY_ASR_LABEL }}`),
          description: m(
            msg("Check your internet connection and free disk space, then try again."),
          ),
        });
      }
      return false;
    }),
  };
}
