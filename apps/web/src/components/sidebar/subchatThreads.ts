import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  isListedThreadLineage,
  isProviderNativeSubagentThread,
  type ThreadGroup,
} from "@t3tools/contracts/orchestrationV2";

import { sidebarStatusRoot } from "./sidebarStatusSections";

const TREE_GROUP = "subchats:";

export const threadKeyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Whether a group is a sub-chat tree by its name, or one the sidebar made for a tree. */
export const isTreeGroup = (group: Pick<ThreadGroup, "name"> | null | undefined) =>
  group?.name.startsWith("🎛") === true;

export const isMadeTreeGroup = (group: Pick<ThreadGroup, "id">) => group.id.startsWith(TREE_GROUP);

/** The thread whose agent delegated, forked or natively started this one, by key. */
function parentInLineage(thread: EnvironmentThreadShell): string | undefined {
  if (thread.delegatedFrom != null)
    return scopedThreadKey(
      scopeThreadRef(thread.delegatedFrom.environmentId, thread.delegatedFrom.threadId),
    );
  const { parentThreadId, relationshipToParent } = thread.lineage;
  return parentThreadId !== null &&
    (relationshipToParent === "subagent" ||
      (relationshipToParent === "fork" && thread.source.createdBy === "agent"))
    ? scopedThreadKey(scopeThreadRef(thread.environmentId, parentThreadId))
    : undefined;
}

/** A task an agent handed to another one, in a chat of its own, until its result is handed back. */
const isTaskAtWork = (thread: EnvironmentThreadShell) =>
  thread.archivedAt === null &&
  thread.settledOverride !== "settled" &&
  (thread.delegatedFrom != null ||
    (thread.lineage.relationshipToParent === "subagent" &&
      !isProviderNativeSubagentThread(thread.source)));

// Rows compare threads by identity, so a thread that did not change keeps its copy.
const taskRows = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();
const groupedRows = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();

/**
 * T3 lists a delegated task inside its parent only. At work it is a sub-chat like any other, so it
 * gets a row here; once its result is handed back, T3 settles it and the row goes.
 */
export function listTasksAtWork(
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
) {
  /** By key, the parent that the thread itself names. */
  const parents = new Map<string, string>();
  const reachable = new Set<string>();
  for (const thread of threads) {
    const parent = parentInLineage(thread);
    if (parent !== undefined) parents.set(threadKeyOf(thread), parent);
    if (thread.archivedAt === null) reachable.add(threadKeyOf(thread));
  }
  const listed = new Set<string>();
  const rows = threads.map((thread) => {
    const key = threadKeyOf(thread);
    if (!isTaskAtWork(thread) || !reachable.has(parents.get(key) ?? "")) return thread;
    listed.add(key);
    let row = taskRows.get(thread);
    if (row === undefined) {
      row = {
        ...thread,
        delegatedFrom: null,
        lineage: { ...thread.lineage, parentThreadId: null, relationshipToParent: null },
      };
      taskRows.set(thread, row);
    }
    return row;
  });
  return {
    threads: listed.size === 0 ? threads : rows,
    delegatedUnderParent: [...listed].some((key) => delegatedUnderParent.has(key))
      ? new Set([...delegatedUnderParent].filter((key) => !listed.has(key)))
      : delegatedUnderParent,
    parents,
  };
}

/** Whether lists give the thread a row of its own, in some section. */
export const hasOwnRow = (
  thread: EnvironmentThreadShell,
  delegatedUnderParent: ReadonlySet<string>,
) =>
  thread.archivedAt === null &&
  isListedThreadLineage(thread.lineage) &&
  !delegatedUnderParent.has(threadKeyOf(thread));

/**
 * Puts every chat of a tree in one group, which the list keeps together: the group of the chat on
 * top, or one made up here. For display only. Never write these groups to a server.
 */
export function groupSubchats(
  threads: readonly EnvironmentThreadShell[],
  parents: ReadonlyMap<string, string>,
): readonly EnvironmentThreadShell[] {
  if (parents.size === 0) return threads;
  const byKey = new Map(threads.map((thread) => [threadKeyOf(thread), thread]));
  const above = new Set(parents.values());
  return threads.map((thread) => {
    const key = threadKeyOf(thread);
    if (!parents.has(key) && !above.has(key)) return thread;
    const rootKey = sidebarStatusRoot(key, parents);
    const group = byKey.get(rootKey)?.group ?? { id: `${TREE_GROUP}${rootKey}`, name: "🎛" };
    if (thread.group?.id === group.id) return thread;
    const known = groupedRows.get(thread);
    if (known?.group?.id === group.id && known.group.name === group.name) return known;
    const row = { ...thread, group };
    groupedRows.set(thread, row);
    return row;
  });
}
