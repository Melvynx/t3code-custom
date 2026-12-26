import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useAtomCommand } from "../../state/use-atom-command";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import {
  previewSidebarStatusThreads,
  resolveSidebarStatusSections,
  SIDEBAR_DONE_PREVIEW_COUNT,
  SIDEBAR_STATUS_SECTIONS,
  sidebarStatusRoot,
  type SidebarStatusSection,
} from "./sidebarStatusSections";
import type { Relations } from "./subchatTree";
import { useAskingThreads } from "./useAskingThreads";
import { subchatParents } from "./useSubchatTree";

const CollapsedSections = Schema.Array(Schema.Literals(SIDEBAR_STATUS_SECTIONS));
const NONE_COLLAPSED: typeof CollapsedSections.Type = [];
const NO_THREADS: readonly EnvironmentThreadShell[] = [];

const keyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export interface SidebarStatusSectionList {
  readonly section: SidebarStatusSection;
  readonly collapsed: boolean;
  readonly count: number;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly hiddenCount: number;
  readonly canShowLess: boolean;
}

export function useSidebarStatusSections(input: {
  readonly enabled: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly routeThreadKey: string | null;
  readonly subchatLinks: Relations | null;
}) {
  const { enabled, threads, routeThreadKey, subchatLinks } = input;
  const localLastVisitedAtById = useUiStateStore((state) =>
    enabled ? state.threadLastVisitedAtById : null,
  );
  const [collapsedSections, setCollapsedSections] = useLocalStorage(
    "t3.sidebar.statusCollapsed",
    NONE_COLLAPSED,
    CollapsedSections,
  );
  const [showAllDone, setShowAllDone] = useState(false);
  const [opened, setOpened] = useState<{
    readonly key: string | null;
    readonly section: SidebarStatusSection | null;
  }>({ key: null, section: null });

  const loadLastReply = useAtomCommand(orchestrationEnvironment.threadLastReply, {
    reportFailure: false,
    reportDefect: false,
  });
  const asking = useAskingThreads(enabled ? threads : NO_THREADS, loadLastReply);
  const parents = subchatParents(enabled ? threads : NO_THREADS, subchatLinks);
  const rootOf = (thread: EnvironmentThreadShell) => sidebarStatusRoot(keyOf(thread), parents);
  const sectionByKey = enabled
    ? resolveSidebarStatusSections(
        threads.map((thread) => ({
          ...thread,
          // A dropped connection keeps the last known status, so rows don't move on every reconnect.
          connectionPhase: undefined,
          lastVisitedAt: resolveThreadLastVisitedAt(
            thread.lastVisitedAt,
            localLastVisitedAtById?.[keyOf(thread)],
          ),
        })),
        keyOf,
        parents,
        asking,
      )
    : null;

  // Opening a Review thread reads it. It stays in Review until another thread opens, so the row
  // doesn't move away from under the pointer.
  const routeSection = routeThreadKey === null ? null : (sectionByKey?.get(routeThreadKey) ?? null);
  if (
    opened.key !== routeThreadKey ||
    (routeSection !== "done" && routeSection !== opened.section)
  ) {
    setOpened({ key: routeThreadKey, section: routeSection });
  }
  const routeThread =
    routeSection === "done" && opened.key === routeThreadKey && opened.section === "review"
      ? threads.find((thread) => keyOf(thread) === routeThreadKey)
      : undefined;
  const heldRoot = routeThread ? rootOf(routeThread) : null;

  const sections =
    sectionByKey === null
      ? null
      : SIDEBAR_STATUS_SECTIONS.flatMap((section): SidebarStatusSectionList[] => {
          const members = threads.filter(
            (thread) =>
              (heldRoot !== null && rootOf(thread) === heldRoot
                ? "review"
                : sectionByKey.get(keyOf(thread))) === section,
          );
          if (members.length === 0) return [];
          const collapsed = collapsedSections.includes(section);
          const { shown, hidden } = previewSidebarStatusThreads(
            members,
            collapsed ? 0 : section === "done" ? SIDEBAR_DONE_PREVIEW_COUNT : members.length,
            rootOf,
          );
          // The open thread stays listed, so the user can see where they are.
          const route = hidden.filter((thread) => keyOf(thread) === routeThreadKey);
          const hiddenCount = hidden.length - route.length;
          const listsAll = !collapsed && (showAllDone || hiddenCount === 0);
          return [
            {
              section,
              collapsed,
              count: members.length,
              threads: listsAll ? members : [...shown, ...route],
              hiddenCount: listsAll ? 0 : hiddenCount,
              canShowLess: listsAll && hiddenCount > 0,
            },
          ];
        });

  return {
    statusSections: sections,
    toggleStatusSection: (section: SidebarStatusSection) =>
      setCollapsedSections((current) =>
        current.includes(section)
          ? current.filter((entry) => entry !== section)
          : [...current, section],
      ),
    toggleDoneShowAll: () => setShowAllDone((value) => !value),
  };
}
