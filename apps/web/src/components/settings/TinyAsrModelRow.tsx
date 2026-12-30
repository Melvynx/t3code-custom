import { speechLanguageLabel } from "@t3tools/client-runtime/speech-model-search";
import { speechModelDownloadPercent } from "@t3tools/shared/speech";
import { DownloadIcon, Trash2Icon, XIcon } from "lucide-react";
import { T, useGT, useLocale } from "gt-react";

import { useClientSettings } from "../../hooks/useSettings";
import { TINY_ASR_LABEL, TINY_ASR_LANGUAGES } from "../../speech/tinyAsr/models";
import {
  cancelTinyAsrDownload,
  deleteTinyAsrModels,
  downloadTinyAsrModels,
  tinyAsrLanguages,
  useTinyAsrModels,
} from "../../speech/tinyAsr/modelState";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { SettingsRow } from "./settingsLayout";
import { useSpeechModelSizeFormatter } from "./SpeechModelComparison";

/** TinyASR's languages and the download its current language choice needs, as text. */
export function useTinyAsrDetails() {
  const gt = useGT();
  const locale = useLocale();
  const formatSize = useSpeechModelSizeFormatter();
  const preference = useClientSettings((settings) => settings.speechLanguage);
  const { size } = useTinyAsrModels(tinyAsrLanguages(preference), false);
  const list = (languages: readonly string[]) =>
    new Intl.ListFormat(locale, { type: "conjunction" }).format(
      languages
        .map((language) => speechLanguageLabel(language, locale))
        .toSorted((left, right) => left.localeCompare(right, locale)),
    );
  return {
    languages: list(TINY_ASR_LANGUAGES),
    automaticLanguages: list(tinyAsrLanguages("auto")),
    size: gt`${{ size: formatSize(size) }}, downloaded once`,
  };
}

export function TinyAsrModelRow() {
  const gt = useGT();
  const formatSize = useSpeechModelSizeFormatter();
  const preference = useClientSettings((settings) => settings.speechLanguage);
  const languages = tinyAsrLanguages(preference);
  const { ready, download, size } = useTinyAsrModels(languages, true);
  const { languages: languageNames } = useTinyAsrDetails();
  const stateLabel = download
    ? gt`${{ percent: speechModelDownloadPercent(download.downloaded, download.total) }}% downloaded`
    : ready === null
      ? null
      : ready
        ? gt`Ready`
        : gt`Not downloaded`;
  const reportFailure = (cause: unknown) => {
    if (cause instanceof DOMException && cause.name === "AbortError") return;
    toastManager.add({
      type: "error",
      title: gt`Could not download the model`,
      description: gt`Check your internet connection and free disk space, then try again.`,
    });
  };
  return (
    <SettingsRow
      title={gt({ context: "speech-to-text model setting" })`Model`}
      devicePreference
      description={
        <>
          <span aria-live="polite">
            {TINY_ASR_LABEL} · {formatSize(size)}
            {stateLabel ? (
              <>
                {" · "}
                <span>{stateLabel}</span>
              </>
            ) : null}
          </span>
          <br />
          {gt`Text appears while you speak and your audio stays in this app. Languages: ${{ languages: languageNames }}.`}
        </>
      }
      control={
        download ? (
          <Button size="sm" variant="outline" onClick={cancelTinyAsrDownload}>
            <XIcon />
            <T>Cancel</T>
          </Button>
        ) : ready ? (
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Delete ${{ name: TINY_ASR_LABEL }}`}
                onClick={() => void deleteTinyAsrModels()}
              >
                <Trash2Icon />
              </Button>
            }
            label={gt`Delete ${{ name: TINY_ASR_LABEL }}`}
          />
        ) : ready === false ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void downloadTinyAsrModels(languages).catch(reportFailure)}
          >
            <DownloadIcon />
            <T>Download</T>
          </Button>
        ) : null
      }
    />
  );
}
