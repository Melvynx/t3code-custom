import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { resolveSidebarThreadStatus, TopStatusIcon } from "./SidebarThreadRow";
import { SubchatRails } from "./SubchatRails";
import { subchatCountLabel } from "./SubchatToggle";
import { subchatIndent } from "./subchatTree";

const STATUS_ORDER = [
  "input",
  "action",
  "approval",
  "request",
  "failed",
  "working",
  "waiting",
  "woke",
  "done",
  "connection",
] as const;

/** The line under a chat whose sub-chats are hidden: counts them by status, and shows them again. */
export function SidebarSubchatSummary(props: {
  threadKey: string;
  rails: string;
  subchats: readonly EnvironmentThreadShell[];
  onToggle: (threadKey: string) => void;
}) {
  const gt = useGT();
  const { rails, subchats, threadKey } = props;
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const statuses = new Map<
    (typeof STATUS_ORDER)[number],
    { label: string; className: string; count: number }
  >();
  for (const thread of subchats) {
    const { topStatus } = resolveSidebarThreadStatus(
      thread,
      resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
      ),
      null,
      gt,
    );
    if (topStatus === null) continue;
    const { icon, label, className } = topStatus;
    statuses.set(icon, { label, className, count: (statuses.get(icon)?.count ?? 0) + 1 });
  }
  const shown = STATUS_ORDER.flatMap((icon) => {
    const status = statuses.get(icon);
    return status ? [{ icon, ...status }] : [];
  });
  const title = subchatCountLabel(gt, subchats.length);
  return (
    <li className="relative -mt-1 list-none" style={{ paddingInlineStart: subchatIndent(rails) }}>
      <button
        type="button"
        data-testid="sidebar-subchat-summary"
        data-sidebar-row={`${threadKey}:subchats`}
        data-sidebar-parent={threadKey}
        aria-expanded={false}
        aria-label={[title, ...shown.map((status) => `${status.label}: ${status.count}`)].join(
          ", ",
        )}
        onClick={() => props.onToggle(threadKey)}
        className={cn(
          "flex h-6 w-full cursor-pointer items-center gap-2.5 rounded-md pe-2.5 text-start text-xs text-secondary-label outline-none select-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          // Under the title of the chat above.
          rails === "" ? "ps-9" : "ps-7.5",
        )}
      >
        <span className="shrink-0 tabular-nums">{title}</span>
        {/* In a narrow sidebar the least urgent counts wrap out of sight; none is cut in half. */}
        <span className="flex h-4 min-w-0 flex-1 flex-wrap justify-end gap-x-2 overflow-hidden tabular-nums">
          {shown.map(({ icon, className, count }) => (
            <span key={icon} className={cn("flex h-4 items-center gap-1", className)}>
              <TopStatusIcon icon={icon} className="size-3" />
              {count}
            </span>
          ))}
        </span>
      </button>
      <SubchatRails rails={rails} own={false} />
    </li>
  );
}
