import { useAtomValue } from "@effect/atom-react";
import { composerModelMentionsToPlainText } from "@t3tools/client-runtime/composer-model-mentions";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { graphemePrefix } from "@t3tools/shared/graphemes";
import { mSource, msg, T, useGT, useMessages, Var, plural, part } from "gt-react";
import { FileIcon, Trash2Icon } from "lucide-react";
import { memo, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";

import { RelativeTime } from "../RelativeTime";
import type { MessageResolver } from "~/i18n/messages";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { cn, isMacPlatform } from "~/lib/utils";
import { markdownProseDirection, type TextDirection } from "~/textDirection";
import { type PromptStashEntry } from "../../promptStashStore";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerBanner } from "./ComposerBanner";
import { modelMentionKey, modelMentionKeysAtom } from "./ModelMentionChip";

const SNIPPET_MAX_CHARS = 160;
const PREVIEW_MAX_CHARS = 800;
const COMPOSER_TEXTBOX_SELECTOR = 'textarea, [role="textbox"]';
const NO_MODEL_KEYS: ReadonlySet<string> = new Set();

// The drawer portals out of its composer, so DOM ancestry cannot name the form it serves.
const drawerForms = new WeakMap<Element, RefObject<HTMLFormElement | null>>();

/** Whether an open stash drawer closes on Escape pressed at this target. */
export function stashDrawerTakesEscape(drawer: Element, target: Element) {
  return (
    target === target.ownerDocument.body ||
    !!target.closest('[data-prompt-stash-badge="true"]') ||
    drawer.contains(target) ||
    !!drawerForms.get(drawer)?.current?.contains(target)
  );
}

// A stash action can close the menu before the held key stops repeating.
function suppressHeldKey(key: "Backspace" | "Enter", composerForm: HTMLFormElement | null) {
  const view = composerForm?.ownerDocument.defaultView;
  if (!view || !composerForm) return;
  const heldKey = new AbortController();
  const capture = { capture: true, signal: heldKey.signal };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== key) return;
    // A fresh press also clears the listener if the browser missed the keyup.
    if (event.type === "keyup" || !event.repeat) {
      heldKey.abort();
      return;
    }
    if (!isElementOfAnyWindow(event.target) || !composerForm.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  view.addEventListener("keydown", onKey, capture);
  view.addEventListener("keyup", onKey, capture);
  view.addEventListener("blur", () => heldKey.abort(), { signal: heldKey.signal });
}

function missingImageCount(entry: PromptStashEntry): number {
  return entry.droppedImageNames.length + (entry.unreadableImageNames?.length ?? 0);
}

/**
 * The row shows a prompt on one line, but its direction is read before the line breaks go:
 * a tilde fence is only a fence at the start of a line.
 */
export function stashEntrySnippet(
  entry: PromptStashEntry,
  resolve: MessageResolver = mSource,
  modelKeys: ReadonlySet<string> = NO_MODEL_KEYS,
  maxChars = SNIPPET_MAX_CHARS,
): { readonly text: string; readonly direction: TextDirection | undefined } {
  // Only a model the composer draws as a chip reads as its slug, as in the thread's title.
  const lines = assistantCitationsToPlainText(
    composerModelMentionsToPlainText(
      composerFileLinksToPlainText(
        replaceComposerContextReferences(entry.prompt, (reference) => reference.label),
      ),
      (_source, { instanceId, model }) =>
        modelKeys.has(modelMentionKey(instanceId, model)) ? model : undefined,
    ),
  )
    .trim()
    .replace(/\s+/g, (space) => (/[\r\n]/.test(space) ? "\n" : " "));
  if (lines.length > 0) {
    const trimmed = lines.replaceAll("\n", " ");
    if (trimmed.length <= maxChars) {
      return { text: trimmed, direction: markdownProseDirection(lines, { flatten: true }) };
    }
    const end = graphemePrefix(trimmed, maxChars).length;
    return {
      text: `${trimmed.slice(0, end).trimEnd()}…`,
      direction: markdownProseDirection(lines.slice(0, end), { flatten: true }),
    };
  }
  const text = stashAttachmentSummary(entry, resolve);
  return { text, direction: markdownProseDirection(text) };
}

function stashAttachmentSummary(entry: PromptStashEntry, resolve: MessageResolver): string {
  const imageCount =
    entry.attachments.length + missingImageCount(entry) + (entry.pendingImageCount ?? 0);
  const fileCount = entry.files?.length ?? 0;
  const attachmentCount = imageCount + fileCount;
  if (attachmentCount === 0) {
    return resolve(msg("(empty)"));
  }
  if (imageCount > 0 && fileCount > 0) {
    return resolve(
      msg`${plural(
        { count: attachmentCount },
        {
          one: part`(${{ count: attachmentCount }} attachment)`,
          other: part`(${{ count: attachmentCount }} attachments)`,
        },
      )}`,
    );
  }
  return fileCount > 0
    ? resolve(
        msg`${plural(
          { count: attachmentCount },
          {
            one: part`(${{ count: attachmentCount }} file)`,
            other: part`(${{ count: attachmentCount }} files)`,
          },
        )}`,
      )
    : resolve(
        msg`${plural(
          { count: attachmentCount },
          {
            one: part`(${{ count: attachmentCount }} image)`,
            other: part`(${{ count: attachmentCount }} images)`,
          },
        )}`,
      );
}

/** Window capture gives the open menu priority over composer key handlers. */
export const ComposerStashMenu = memo(function ComposerStashMenu(props: {
  environmentId?: EnvironmentId | null;
  entries: ReadonlyArray<PromptStashEntry>;
  stashShortcutLabel: string | null;
  composerFormRef: RefObject<HTMLFormElement | null>;
  onRestore: (entry: PromptStashEntry) => void;
  onDelete: (entry: PromptStashEntry) => void;
  onClose: () => void;
}) {
  const { entries, stashShortcutLabel, composerFormRef, onRestore, onClose } = props;
  const modelKeys = useAtomValue(modelMentionKeysAtom(props.environmentId ?? ""));
  const view = useOwnerWindow();
  const gt = useGT();
  const [highlightedId, setHighlightedId] = useState<string | null>(entries[0]?.id ?? null);

  const highlightedEntry = entries.find((entry) => entry.id === highlightedId) ?? entries[0];
  // The highlight moves to the next row, so repeated deletes go down the list.
  const onDelete = (entry: PromptStashEntry) => {
    const index = entries.findIndex((candidate) => candidate.id === entry.id);
    setHighlightedId((entries[index + 1] ?? entries[index - 1])?.id ?? null);
    props.onDelete(entry);
  };
  const drawerRef = useRef<HTMLDivElement>(null);
  const focusBeforeOpenRef = useRef<HTMLElement | null>(null);

  // Both listeners read entries, highlight and callbacks at event time, so they subscribe
  // once for the menu's lifetime instead of on every highlight change.
  const closeOnOutsidePointer = useEffectEvent((event: PointerEvent) => {
    const drawer = drawerRef.current;
    if (
      (drawer && event.composedPath().includes(drawer)) ||
      (isElementOfAnyWindow(event.target) &&
        event.target.closest('[data-prompt-stash-badge="true"]'))
    ) {
      return;
    }
    onClose();
  });

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;
    const drawer = drawerRef.current;
    if (!drawer) return;
    const target = event.target;
    if (!isElementOfAnyWindow(target)) return;
    // Escape from any composer control (such as Stop voice input) closes the drawer, because
    // dictation leaves Escape to it; other keys stay with the composer's buttons.
    if (event.key === "Escape") {
      if (!stashDrawerTakesEscape(drawer, target)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      const focusBeforeOpen = focusBeforeOpenRef.current;
      if (focusBeforeOpen?.isConnected) focusBeforeOpen.focus({ preventScroll: true });
      return;
    }
    if (
      target !== view.document.body &&
      !target.closest('[data-prompt-stash-badge="true"]') &&
      !drawer.contains(target) &&
      !composerFormRef.current?.querySelector(COMPOSER_TEXTBOX_SELECTOR)?.contains(target)
    ) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (entries.length === 0) return;
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const currentIndex = entries.findIndex((entry) => entry.id === highlightedEntry?.id);
      const offset = event.key === "ArrowDown" ? 1 : -1;
      const normalizedIndex = currentIndex >= 0 ? currentIndex : offset === 1 ? -1 : 0;
      const nextIndex = (normalizedIndex + offset + entries.length) % entries.length;
      setHighlightedId(entries[nextIndex]?.id ?? null);
      const nextButton =
        drawer.querySelectorAll<HTMLButtonElement>("[data-stash-restore]")[nextIndex];
      nextButton?.scrollIntoView({ block: "nearest" });
      if (drawer.contains(view.document.activeElement)) {
        nextButton?.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === "Enter") {
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) {
        // A focused restore button would otherwise fire its native click.
        if (drawer.contains(target) && target.closest("[data-stash-restore]")) {
          event.preventDefault();
        }
        return;
      }
      // Enter on a restore button follows the highlight, which can move without focus.
      if (
        drawer.contains(target) &&
        target.closest("button[aria-label]:not([data-stash-restore])")
      ) {
        return;
      }
      if (!highlightedEntry) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      suppressHeldKey("Enter", composerFormRef.current);
      onRestore(highlightedEntry);
      return;
    }
    if (
      event.key === "Backspace" &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey
    ) {
      if (!highlightedEntry) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      suppressHeldKey("Backspace", composerFormRef.current);
      onDelete(highlightedEntry);
    }
  });

  const focusOnOpen = useEffectEvent(() => {
    const drawer = drawerRef.current;
    const active = view.document.activeElement as HTMLElement | null;
    if (!drawer || !active || active === view.document.body || drawer.contains(active)) return;
    // StrictMode replays this effect after focus has moved, so keep the first opener.
    if (typeof active.focus === "function" && !focusBeforeOpenRef.current) {
      focusBeforeOpenRef.current = active;
    }
    if (active.closest('[data-prompt-stash-badge="true"], [role="dialog"], [role="alertdialog"]')) {
      return;
    }
    const textbox = composerFormRef.current?.querySelector<HTMLElement>(COMPOSER_TEXTBOX_SELECTOR);
    if (textbox?.contains(active)) return;
    const disabledSelector =
      ':disabled, [aria-disabled="true"], [aria-readonly="true"], [contenteditable="false"]';
    if (textbox && !textbox.matches(disabledSelector)) textbox.focus({ preventScroll: true });
    if (!textbox?.contains(view.document.activeElement)) drawer.focus({ preventScroll: true });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the drawer's form, moves initial focus when opened from outside the composer and subscribes capture-phase listeners
  useEffect(() => {
    const drawer = drawerRef.current;
    if (drawer) drawerForms.set(drawer, composerFormRef);
    focusOnOpen();
    const onPointerDown = (event: PointerEvent) => closeOnOutsidePointer(event);
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
    view.document.addEventListener("pointerdown", onPointerDown, true);
    view.addEventListener("keydown", onKeyDown, true);
    return () => {
      view.document.removeEventListener("pointerdown", onPointerDown, true);
      view.removeEventListener("keydown", onKeyDown, true);
    };
  }, [view, composerFormRef]);

  return (
    <ComposerBanner.Root
      ref={drawerRef}
      tabIndex={-1}
      // The command menu's padding, so both menus and the tray under the card share one text edge.
      className="flex min-h-0 flex-col px-2 [--composer-banner-padding-block:--spacing(2)] focus:outline-none after:shrink-0"
      data-composer-stash-drawer="true"
    >
      {entries.length === 0 ? (
        <ul role="list" aria-label={gt`Stashed prompts`}>
          <li className="px-2 py-1.5 text-muted-foreground">
            <T>Nothing stashed yet.</T>
            {stashShortcutLabel ? (
              <>
                {" "}
                <T>
                  Press <Var>{stashShortcutLabel}</Var> with a prompt in the composer to stash it.
                </T>
              </>
            ) : null}
          </li>
        </ul>
      ) : (
        <>
          <div className="flex min-h-7 shrink-0 items-center gap-3 px-2 text-muted-foreground">
            <span className="me-auto font-medium">
              {gt({ context: "noun, saved prompts set aside for later" })`Stash`}
            </span>
            <span className="flex items-center gap-1.5 pointer-coarse:hidden @max-[24rem]:hidden">
              {gt({ context: "verb, puts a stashed prompt back in the composer" })`Restore`}
              <Kbd>↵</Kbd>
            </span>
            <span className="flex items-center gap-1.5 pointer-coarse:hidden @max-[24rem]:hidden">
              {gt`Delete`}
              <Kbd>{isMacPlatform(navigator.platform) ? "⌘⌫" : "Ctrl+Backspace"}</Kbd>
            </span>
          </div>
          <ComposerBanner.Scroll className="flex flex-col">
            <ul role="list" aria-label={gt`Stashed prompts`} className="grid gap-px">
              {entries.map((entry) => (
                <StashRow
                  key={entry.id}
                  entry={entry}
                  modelKeys={modelKeys}
                  highlighted={highlightedEntry?.id === entry.id}
                  onHighlight={setHighlightedId}
                  onRestore={onRestore}
                  onDelete={onDelete}
                />
              ))}
            </ul>
          </ComposerBanner.Scroll>
        </>
      )}
    </ComposerBanner.Root>
  );
});

function StashRow(props: {
  entry: PromptStashEntry;
  modelKeys: ReadonlySet<string>;
  highlighted: boolean;
  onHighlight: (entryId: string) => void;
  onRestore: (entry: PromptStashEntry) => void;
  onDelete: (entry: PromptStashEntry) => void;
}) {
  const { entry, highlighted } = props;
  const gt = useGT();
  const m = useMessages();
  const textRef = useRef<HTMLSpanElement>(null);
  const { text: snippet, direction } = stashEntrySnippet(entry, m, props.modelKeys);
  const missingImages = missingImageCount(entry);
  const fileCount = entry.files?.length ?? 0;

  return (
    <li
      // The same row as the command menu, so themes highlight both alike.
      data-slot="command-item"
      data-active={highlighted || undefined}
      data-stash-entry={entry.id}
      className={cn(
        "relative flex min-h-7.5 items-center gap-3 rounded-lg px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:pe-2.5",
        highlighted &&
          "bg-accent text-accent-foreground dark:not-forced-colors:bg-foreground/8 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2",
      )}
      onMouseMove={() => {
        if (!highlighted) props.onHighlight(entry.id);
      }}
      onFocus={() => props.onHighlight(entry.id)}
    >
      <Tooltip
        onOpenChange={(open, details) => {
          const text = textRef.current;
          // Only a prompt cut short has more to show.
          if (open && text && text.scrollHeight <= text.clientHeight && !snippet.endsWith("…")) {
            details.cancel();
          }
        }}
      >
        <TooltipTrigger
          render={
            <button
              type="button"
              className="min-w-0 flex-1 cursor-pointer text-start text-foreground outline-none before:absolute before:inset-0 before:rounded-lg focus-visible:before:ring-2 focus-visible:before:ring-inset focus-visible:before:ring-ring"
              data-stash-restore={entry.id}
              dir={direction}
              aria-label={gt`Restore stashed prompt: ${{ snippet }}`}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => props.onRestore(entry)}
            />
          }
        >
          <span ref={textRef} className="line-clamp-1 wrap-anywhere @max-[30rem]:line-clamp-2">
            {snippet}
          </span>
        </TooltipTrigger>
        <TooltipPopup align="start" className="max-w-md" dir={direction}>
          {stashEntrySnippet(entry, m, props.modelKeys, PREVIEW_MAX_CHARS).text}
        </TooltipPopup>
      </Tooltip>
      {entry.pendingImageCount ? (
        <span className="shrink-0 text-muted-foreground">
          {gt`${plural(
            { count: entry.pendingImageCount },
            {
              one: part`saving ${{ count: entry.pendingImageCount }} image…`,
              other: part`saving ${{ count: entry.pendingImageCount }} images…`,
            },
          )}`}
        </span>
      ) : missingImages > 0 ? (
        <span className="shrink-0 text-warning-foreground">
          {gt`${plural(
            { count: missingImages },
            {
              one: part`${{ count: missingImages }} image dropped`,
              other: part`${{ count: missingImages }} images dropped`,
            },
          )}`}
        </span>
      ) : null}
      {entry.attachments.length > 0 ? (
        <span className="flex shrink-0 items-center gap-1">
          {entry.attachments.slice(0, 3).map((attachment) => (
            <img
              key={attachment.id}
              src={attachment.dataUrl}
              alt=""
              className="size-5 rounded-sm object-cover outline -outline-offset-1 outline-black/10 dark:outline-white/10"
            />
          ))}
        </span>
      ) : null}
      {fileCount > 0 ? (
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums">
          <FileIcon className="size-3.5" aria-hidden />
          {fileCount}
        </span>
      ) : null}
      {/* Delete takes the time's place on the highlighted row; touch has no highlight, so it shows both. */}
      <span className="-my-1 grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1 pointer-coarse:flex pointer-coarse:gap-1">
        <time
          dateTime={entry.createdAt}
          className={cn(
            "text-muted-foreground tabular-nums pointer-coarse:opacity-100 @max-[30rem]:hidden",
            highlighted && "opacity-0",
          )}
        >
          <RelativeTime timestamp={entry.createdAt} />
        </time>
        <span className={cn("z-10 flex pointer-coarse:opacity-100", !highlighted && "opacity-0")}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-destructive"
            aria-label={gt`Delete stashed prompt`}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => props.onDelete(entry)}
          >
            <Trash2Icon />
          </Button>
        </span>
      </span>
    </li>
  );
}
