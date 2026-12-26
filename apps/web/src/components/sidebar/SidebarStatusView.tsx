import { useGT, plural, part } from "gt-react";
import { CheckIcon, ChevronDownIcon, CircleDashedIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import type { SidebarStatusSection } from "./sidebarStatusSections";

/** A status section's sidebar tree row; its thread rows name it as their parent. */
export function sidebarStatusRowId(section: SidebarStatusSection) {
  return `status:${section}`;
}

/** The filter menu's row that groups threads by status instead of project. */
export function SidebarStatusViewOption(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const gt = useGT();
  return (
    <div className="shrink-0 border-t border-border/70 p-1">
      <button
        type="button"
        aria-pressed={props.checked}
        onClick={() => props.onChange(!props.checked)}
        className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-base outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-7 sm:text-sm"
      >
        <CircleDashedIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{gt`Group by status`}</span>
        {props.checked ? <CheckIcon aria-hidden className="size-3.5 shrink-0" /> : null}
      </button>
    </div>
  );
}

export function SidebarStatusSectionHeader(props: {
  section: SidebarStatusSection;
  count: number;
  collapsed: boolean;
  onToggle: (section: SidebarStatusSection) => void;
}) {
  const gt = useGT();
  const { section } = props;
  return (
    <li
      data-testid={`sidebar-status-${section}`}
      className="relative mx-0.5 mt-2 h-8 list-none first:mt-0"
    >
      <CollapsibleSectionHeader
        data-sidebar-row={sidebarStatusRowId(section)}
        expanded={!props.collapsed}
        tone={section === "request" ? "emphasized" : "muted"}
        onClick={() => props.onToggle(section)}
        accessory={<span className="font-normal tabular-nums">{props.count}</span>}
      >
        {section === "request"
          ? gt({
              context: "sidebar section: threads where the agent asks the user something",
            })`Asking`
          : section === "review"
            ? gt({ context: "sidebar section: finished threads not opened yet" })`Review`
            : section === "done"
              ? gt({ context: "sidebar section: finished threads already opened" })`Done`
              : gt({ context: "sidebar section" })`Working`}
      </CollapsibleSectionHeader>
    </li>
  );
}

export function SidebarStatusShowMore(props: {
  section: SidebarStatusSection;
  hiddenCount: number;
  className: string;
  onToggle: () => void;
}) {
  const gt = useGT();
  const rowId = sidebarStatusRowId(props.section);
  return (
    <li className="list-none">
      <button
        type="button"
        data-sidebar-row={`${rowId}:more`}
        data-sidebar-parent={rowId}
        onClick={props.onToggle}
        className={props.className}
      >
        <ChevronDownIcon
          aria-hidden
          className={cn("size-4 shrink-0", props.hiddenCount === 0 && "rotate-180")}
        />
        {props.hiddenCount > 0
          ? gt`${plural(
              { count: props.hiddenCount },
              {
                one: part`Show ${{ count: props.hiddenCount }} more`,
                other: part`Show ${{ count: props.hiddenCount }} more`,
              },
            )}`
          : gt`Show less`}
      </button>
    </li>
  );
}
