import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import {
  previewSidebarStatusThreads,
  resolveSidebarStatusSections,
  SIDEBAR_REVIEW_PREVIEW_COUNT,
  SIDEBAR_STATUS_SECTIONS,
  sidebarStatusRoot,
  type SidebarStatusSection,
} from "./sidebarStatusSections";
import type { Relations } from "./subchatTree";
import { subchatParents } from "./useSubchatTree";

const CollapsedSections = Schema.Array(Schema.Literals(SIDEBAR_STATUS_SECTIONS));
const NONE_COLLAPSED: typeof CollapsedSections.Type = [];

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
  const [showAllReview, setShowAllReview] = useState(false);
  const [opened, setOpened] = useState<{
    readonly key: string | null;
    readonly section: SidebarStatusSection | null;
  }>({ key: null, section: null });

  const parents = subchatParents(enabled ? threads : [], subchatLinks);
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
      )
    : null;

  // Opening a Done thread reads it. It stays in Done until another thread opens, so the row
  // doesn't move away from under the pointer.
  const routeSection = routeThreadKey === null ? null : (sectionByKey?.get(routeThreadKey) ?? null);
  if (
    opened.key !== routeThreadKey ||
    (routeSection !== "review" && routeSection !== opened.section)
  ) {
    setOpened({ key: routeThreadKey, section: routeSection });
  }
  const routeThread =
    routeSection === "review" && opened.key === routeThreadKey && opened.section === "done"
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
                ? "done"
                : sectionByKey.get(keyOf(thread))) === section,
          );
          if (members.length === 0) return [];
          const collapsed = collapsedSections.includes(section);
          const { shown, hidden } = previewSidebarStatusThreads(
            members,
            collapsed ? 0 : section === "review" ? SIDEBAR_REVIEW_PREVIEW_COUNT : members.length,
            rootOf,
          );
          // The open thread stays listed, so the user can see where they are.
          const route = hidden.filter((thread) => keyOf(thread) === routeThreadKey);
          const hiddenCount = hidden.length - route.length;
          const listsAll = !collapsed && (showAllReview || hiddenCount === 0);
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
    toggleReviewShowAll: () => setShowAllReview((value) => !value),
  };
}
