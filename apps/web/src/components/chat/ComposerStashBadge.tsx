import { StackSimpleIcon } from "@phosphor-icons/react";
import { useGT } from "gt-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerBanner } from "./ComposerBanner";

export const ComposerStashBadge = memo(function ComposerStashBadge(props: {
  count: number;
  menuOpen: boolean;
  /** Bumped per stash; each new key replays the pulse. 0 means never pulsed. */
  pulseKey: number;
  shortcutLabel: string | null;
  onToggleMenu: () => void;
}) {
  const gt = useGT();
  if (props.count === 0) return null;
  const pulsed = props.pulseKey > 0;
  const label = gt({ context: "noun, saved prompts set aside for later" })`Stash`;

  return (
    <ComposerBanner.Root
      density="comfortable"
      width="content"
      data-composer-shoulder-tab
      // Icon and count keep the text margin of the menus and of the row under the card.
      className="ml-auto px-2"
    >
      <SharedTooltipTrigger
        disabled={props.menuOpen}
        render={
          <ComposerBanner.Row
            render={<button type="button" />}
            data-prompt-stash-badge="true"
            aria-label={gt`Stashed prompts: ${{ count: props.count }}. Open stash.`}
            aria-expanded={props.menuOpen}
            className={cn(
              "flex gap-1.5 px-2 transition-colors duration-200",
              props.menuOpen && "pointer-events-none",
              props.menuOpen ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              // The button keeps its identity (focus, hover) across stashes. Swapping between two
              // identical keyframes restarts the row's animation instead.
              pulsed &&
                (props.pulseKey % 2 === 0
                  ? "animate-stash-pulse-row-alt"
                  : "animate-stash-pulse-row"),
            )}
            onPointerDown={(event) => event.preventDefault()}
            onClick={props.onToggleMenu}
          />
        }
        label={props.shortcutLabel ? `${label} (${props.shortcutLabel})` : label}
      >
        <StackSimpleIcon aria-hidden className="size-4 shrink-0" />
        <span
          // Remounting the count per stash restarts its CSS pulse; no timer has to end it.
          key={props.pulseKey}
          className={cn(
            "font-medium tabular-nums",
            pulsed &&
              "animate-stash-pulse-count transition-[opacity,translate] duration-180 ease-out starting:translate-y-0.5 starting:opacity-0 motion-reduce:transition-none",
          )}
        >
          {props.count}
        </span>
      </SharedTooltipTrigger>
    </ComposerBanner.Root>
  );
});
