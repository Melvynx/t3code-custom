import { cn } from "~/lib/utils";
import { shownSubchatRails, SUBCHAT_LEVEL_WIDTH } from "./subchatTree";

/** The lines that tie sub-chats to the chats above them. `own` draws the turn into this row. */
export function SubchatRails(props: { rails: string; own: boolean }) {
  const rails = shownSubchatRails(props.rails);
  return (
    // One opacity group: lines that meet share pixels, and translucent ones would add up there.
    // It starts in the 1px gap above the row, so the lines run on from one row to the next. A
    // summary sits 4px up, over the end of the lines above it.
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 text-sidebar-foreground opacity-25",
        props.own ? "-top-px" : "top-[3px]",
      )}
    >
      {[...rails].map((rail, level) => {
        const position = { insetInlineStart: (level + 1) * SUBCHAT_LEVEL_WIDTH - 0.5 };
        return (
          // oxlint-disable-next-line react/no-array-index-key -- a line has no identity but its level
          <span key={level}>
            {rail === "1" && (
              <span className="absolute inset-y-0 border-s border-current" style={position} />
            )}
            {props.own && level === rails.length - 1 && (
              <span
                // It runs up to the row's icon, under the row's surface.
                className="absolute top-0 h-[calc(50%+0.5px)] w-[9px] rounded-es-md border-s border-b border-current"
                style={position}
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

/** The start of the line below a chat's icon, down to its first sub-chat. */
export function SubchatStem(props: { rails: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute top-[calc(50%+11px)] bottom-0 border-s border-sidebar-foreground opacity-25"
      style={{
        insetInlineStart: (shownSubchatRails(props.rails).length + 1) * SUBCHAT_LEVEL_WIDTH - 0.5,
      }}
    />
  );
}
