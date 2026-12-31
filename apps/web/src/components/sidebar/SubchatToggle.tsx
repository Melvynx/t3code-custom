import { useGT, plural, part, n } from "gt-react";
import { ChevronRightIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function subchatCountLabel(gt: ReturnType<typeof useGT>, count: number) {
  return gt`${plural({ count }, { one: part`${n} sub-chat`, other: part`${n} sub-chats` })}`;
}

/** The arrow after a chat's title that shows or hides its sub-chats. The arrow keys use it too. */
export function SubchatToggle(props: { count: number; open: boolean; onToggle: () => void }) {
  const label = subchatCountLabel(useGT(), props.count);
  return (
    <SharedTooltipTrigger
      side="top"
      label={label}
      render={
        <button
          type="button"
          data-sidebar-disclosure=""
          aria-label={label}
          aria-expanded={props.open}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            props.onToggle();
          }}
          className="relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-sidebar-muted-foreground outline-none transition-colors after:absolute after:-inset-x-1 after:-inset-y-1.5 hover:bg-sidebar-row-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      }
    >
      <ChevronRightIcon
        aria-hidden
        className={cn(
          "size-3 transition-transform duration-150 motion-reduce:transition-none",
          props.open ? "rotate-90" : "rtl:rotate-180",
        )}
      />
    </SharedTooltipTrigger>
  );
}
