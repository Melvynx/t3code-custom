import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { useVoiceTranscriptionDestination } from "~/speech/useEnvironmentSpeechInput";
import {
  useRetainedVoiceInputSession,
  useVoiceInputSessionActivity,
  type VoiceInputSessionActivity,
} from "~/speech/voiceInputSession";
import { VOICE_LEVEL_PILL_SURFACE } from "./VoiceInputPill";

const selectPreview = (activity: VoiceInputSessionActivity) => activity.preview;

/**
 * The words of a running dictation, as they are heard, above the draft they will join. Muted
 * words can still change. Subscribes here so each update leaves the editor alone.
 */
export function ComposerDictationTranscript({ ownerKey }: { readonly ownerKey: string }) {
  const gt = useGT();
  const { session } = useRetainedVoiceInputSession(useVoiceTranscriptionDestination());
  const preview = useVoiceInputSessionActivity(session, ownerKey, selectPreview);
  if (!preview?.committed && !preview?.tentative) return null;
  return (
    <div
      data-chat-composer-dictation-transcript="true"
      className={cn(
        VOICE_LEVEL_PILL_SURFACE,
        // Reversed, so a long dictation stays scrolled to its latest words.
        "pointer-events-auto flex max-h-40 w-full flex-col-reverse overflow-y-auto rounded-2xl px-4 py-3",
        "origin-bottom transition-[opacity,translate] duration-200 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none",
      )}
    >
      <p
        aria-label={gt`Live transcript`}
        className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed"
      >
        {preview.committed}
        <span className="text-muted-foreground">{preview.tentative}</span>
      </p>
    </div>
  );
}
