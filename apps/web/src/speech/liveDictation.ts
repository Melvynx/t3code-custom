import { mapPosition, resolveTranscriptCommit } from "@t3tools/client-runtime/voice-input";
import type { SpeechStreamText } from "@t3tools/contracts/speech";

/** Replaces `start` to `end` of the draft, in its own offsets. */
export type LiveDraftEdit = {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** Leave a caret at the insertion before the new text: the person is typing there. */
  readonly keepCaret: boolean;
};

/** The draft a dictation writes into while the person keeps editing it. */
export type LiveDraft = {
  readonly read: () => {
    readonly text: string;
    readonly selection: { readonly start: number; readonly end: number };
  } | null;
  /** False when it takes no edit right now, such as during an input method's composition. */
  readonly edit: (edit: LiveDraftEdit) => boolean;
  /** Shows words that can still change at `offset` without adding them; null clears them. */
  readonly show: (words: { readonly offset: number; readonly text: string } | null) => void;
};

/** Someone who typed this recently at the insertion point is still typing. */
const TYPING_MS = 1_000;

/** `transcript` with the spaces it needs between `before` and `after`. */
function spaced(before: string, after: string, transcript: string, locale: string): string {
  const caret = { start: before.length, end: before.length };
  const draft = { ownerKey: "", text: before + after, selection: caret };
  const result = resolveTranscriptCommit(draft, draft, transcript, locale);
  return result.kind === "commit"
    ? result.text.slice(before.length, result.text.length - after.length)
    : "";
}

/** The part of `transcript` after `settled`, or after as many words when the recognizer revised it. */
function unsettled(transcript: string, settled: string): string {
  if (transcript.startsWith(settled)) return transcript.slice(settled.length);
  const words = settled.trim().split(/\s+/u).length;
  return [...transcript.matchAll(/\s*\S+/gu)]
    .slice(words)
    .map(([word]) => word)
    .join("");
}

/**
 * Writes a dictation into its draft while it is spoken. It owns one passage, which follows the
 * edits made around it. An edit inside the passage makes it the person's text: it is never
 * rewritten, and the next words go on in a new passage right after it.
 */
export class LiveDictation {
  private readonly draft: LiveDraft;
  private readonly now: () => number;
  /** The draft as last seen. Null until the first words, which go where the caret is by then. */
  private text: string | null = null;
  private start = 0;
  private end = 0;
  /** What the passage holds, and what it replaced. */
  private written = "";
  private replaced = "";
  /** The transcript so far, and its beginning that earlier passages hold. */
  private heard = "";
  private settled = "";
  private editedAt = Number.NEGATIVE_INFINITY;
  private latest: { readonly text: SpeechStreamText; readonly locale: string } | null = null;

  constructor(draft: LiveDraft, now: () => number = () => performance.now()) {
    this.draft = draft;
    this.now = now;
  }

  update(text: SpeechStreamText, locale: string): void {
    if (this.text === null && !text.committed.trim() && !text.tentative.trim()) return;
    this.latest = { text, locale };
    if (!this.follow()) return;
    if (this.write(text.committed, locale)) this.show(text.tentative, locale);
  }

  /**
   * Adds what is missing from the final transcript and returns the draft, or null when nothing was
   * dictated here. `raw` is the transcript before cleanup, which cannot reword edited passages.
   */
  finish(transcript: string, raw: string): string | null {
    const locale = this.latest?.locale;
    if (locale === undefined || !this.follow()) return null;
    const heard = raw.trim() ? raw : transcript;
    this.write(heard, locale);
    if (transcript !== heard && !this.settled) this.write(transcript, locale);
    this.draft.show(null);
    return this.text;
  }

  /** The recording broke off: keep every word heard so far. */
  keep(): void {
    if (!this.latest) return;
    const { text, locale } = this.latest;
    if (this.follow()) this.write(text.committed + text.tentative, locale);
    this.draft.show(null);
  }

  /** Takes back what was dictated, except passages the person edited. */
  discard(): void {
    if (!this.latest) return;
    if (this.follow()) this.replace(this.replaced);
    this.draft.show(null);
  }

  /** Finds the passage again after edits. False when the draft is gone. */
  private follow(): boolean {
    const draft = this.draft.read();
    if (!draft) return false;
    const { text, selection } = draft;
    if (this.text === null) {
      // A select-all is usually left over from copying the draft, not a request to replace it.
      const selectsAll = selection.start === 0 && selection.end === text.length;
      this.start = selectsAll ? selection.end : selection.start;
      this.end = selection.end;
      this.written = this.replaced = text.slice(this.start, this.end);
    } else if (text !== this.text) {
      const before = this.text;
      // Over repeated text an edit's place is ambiguous, so take the later of both readings.
      const moved = (position: number) =>
        Math.max(
          mapPosition(before, text, position, false),
          mapPosition(before, text, position, true),
        );
      const end = moved(this.end);
      this.start = Math.min(moved(this.start), end);
      this.end = end;
      if (text.slice(this.start, this.end) !== this.written) {
        this.settled = this.heard;
        this.start = this.end;
        this.written = this.replaced = "";
        this.editedAt = this.now();
      }
    }
    this.text = text;
    return true;
  }

  private write(transcript: string, locale: string): boolean {
    const text = this.text!;
    const next = unsettled(transcript, this.settled);
    // Punctuation that belongs to the word before the passage stays against it.
    const glued = this.settled !== "" && !/^\s/u.test(next);
    const passage = !next.trim()
      ? this.replaced
      : glued
        ? next.trimEnd()
        : spaced(text.slice(0, this.start), text.slice(this.end), next, locale);
    if (!this.replace(passage)) return false;
    this.heard = transcript;
    return true;
  }

  /** Edits only what differs, so a caret or selection beside it stays where it is. */
  private replace(passage: string): boolean {
    const { written } = this;
    if (passage === written) return true;
    const shared = Math.min(passage.length, written.length);
    let head = 0;
    while (head < shared && passage[head] === written[head]) head += 1;
    let tail = 0;
    while (tail < shared - head && passage.at(-1 - tail) === written.at(-1 - tail)) tail += 1;
    const applied = this.draft.edit({
      start: this.start + head,
      end: this.end - tail,
      text: passage.slice(head, passage.length - tail),
      keepCaret: this.now() - this.editedAt < TYPING_MS,
    });
    if (!applied) return false;
    this.text = this.text!.slice(0, this.start) + passage + this.text!.slice(this.end);
    this.end = this.start + passage.length;
    this.written = passage;
    return true;
  }

  private show(tentative: string, locale: string): void {
    const words = tentative.trimEnd();
    if (!words) return this.draft.show(null);
    const text = this.text!;
    // A space added before the text that follows stays after the words still to come.
    const offset =
      this.start + (this.dictated ? this.written.trimEnd().length : this.written.length);
    const continues = this.dictated || (this.settled !== "" && !/^\s/u.test(words));
    this.draft.show({
      offset,
      text: continues ? words : spaced(text.slice(0, offset), text.slice(offset), words, locale),
    });
  }

  /** Whether the passage holds dictated words, not the selection they will replace. */
  private get dictated(): boolean {
    return this.written !== this.replaced;
  }
}
