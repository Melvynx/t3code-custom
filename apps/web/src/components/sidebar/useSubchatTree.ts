import * as Schema from "effect/Schema";
import { useState, useEffect } from "react";
import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroupName } from "@t3tools/client-runtime/state/thread-groups";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useStableCallback } from "~/hooks/useStableCallback";
import { sidebarStatusRoot } from "./sidebarStatusSections";
import { hasOwnRow, isMadeTreeGroup, threadKeyOf as keyOf } from "./subchatThreads";
import { arrangeTree, type Relations, type Branch } from "./subchatTree";
import type { SubchatCreators } from "./useSubchatCreators";

type Group = {
  members: readonly EnvironmentThreadShell[];
  group: { id: string; name: string };
  section: string;
  folderRow?: string | undefined;
  partial?: boolean;
  collapsed: boolean;
};
declare global {
  interface Window {
    subchatTree?: { read: () => Promise<Relations | null> };
  }
}

/** The threads whose sub-chats the user hid. */
const Closed = Schema.Array(Schema.String);
const NONE_CLOSED: typeof Closed.Type = [];
const MAX_STORED_CLOSED = 300;

const NO_LINKS: Relations = { environment: "", edges: [] };

/** Which thread created which on this machine. Null outside the desktop app, and until read. */
export function useSubchatLinks(threads: readonly EnvironmentThreadShell[]) {
  const [links, setLinks] = useState<Relations | null>(null);
  const signature = JSON.stringify(
    threads
      .flatMap((t) =>
        t.group != null || (t.source.createdBy === "agent" && isListedThreadLineage(t.lineage))
          ? [`${t.group?.id ?? ""}:${t.id}`]
          : [],
      )
      .sort(),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the links from the desktop app over IPC again when an agent launches a chat or one changes group
  useEffect(() => {
    const bridge = window.subchatTree;
    if (!bridge || signature === "[]") return;
    let stale = false;
    let reading = false;
    const refresh = () => {
      if (reading || document.hidden) return;
      reading = true;
      void bridge
        .read()
        .then(
          (result) => {
            const next = result ?? NO_LINKS;
            if (!stale)
              setLinks((previous) =>
                JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
              );
          },
          () => {
            if (!stale) setLinks((previous) => previous ?? NO_LINKS);
          },
        )
        .finally(() => {
          reading = false;
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      stale = true;
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [signature]);
  return links;
}

/**
 * Each sub-chat's parent by key: the thread whose agent launched it, on any machine and in any
 * group, or the closest one above it that is still listed. When nothing names the parent of a
 * sub-chat of another machine in a group, it goes under the chat that leads the group: the
 * oldest one the user started.
 */
export function resolveSubchats(
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
  /** The parents the threads name themselves; the links and creators cover the others. */
  named: ReadonlyMap<string, string>,
  links: Relations | null,
  creators: SubchatCreators,
) {
  // Keep the launch history even when one end is archived or on another shelf.
  // Only the parents still listed below can affect nesting or status.
  const direct = new Map<string, string>();
  for (const [child, parent] of Object.entries(creators)) {
    if (parent) direct.set(child, parent);
  }
  if (links) {
    for (const { child, parent, parentEnvironment } of links.edges) {
      direct.set(
        `${links.environment}:${child}`,
        `${parentEnvironment ?? links.environment}:${parent}`,
      );
    }
  }
  for (const [child, parent] of named) direct.set(child, parent);
  const creatorOf = (key: string) => direct.get(key);
  const listed = threads.filter((thread) => hasOwnRow(thread, delegatedUnderParent));
  const keys = new Set(listed.map(keyOf));
  const leads = new Map<string, EnvironmentThreadShell>();
  for (const thread of listed) {
    if (!thread.group || thread.source.createdBy !== "user") continue;
    const oldest = leads.get(thread.group.id);
    if (oldest === undefined || thread.createdAt < oldest.createdAt)
      leads.set(thread.group.id, thread);
  }
  const parents = new Map<string, string>();
  for (const thread of listed) {
    const key = keyOf(thread);
    const lead =
      links !== null &&
      thread.environmentId !== links.environment &&
      thread.source.createdBy === "agent" &&
      thread.group
        ? leads.get(thread.group.id)
        : undefined;
    const parent = closestAmong(key, keys, creatorOf) ?? (lead && keyOf(lead));
    if (parent !== undefined) parents.set(key, parent);
  }
  return { parents, participants: new Set([...direct.keys(), ...direct.values()]) };
}

/** The first of `keys` met going up from `key`, past the parents that are not in them. */
function closestAmong(
  key: string,
  keys: ReadonlySet<string>,
  parentOf: (key: string) => string | undefined,
): string | undefined {
  const passed = new Set([key]);
  let parent = parentOf(key);
  while (parent !== undefined && !passed.has(parent) && !keys.has(parent)) {
    passed.add(parent);
    parent = parentOf(parent);
  }
  return parent !== undefined && !passed.has(parent) ? parent : undefined;
}

/** The parents of `threads` listed with them: a sub-chat goes up past those listed elsewhere. */
export function parentsAmong(
  threads: readonly EnvironmentThreadShell[],
  parents: ReadonlyMap<string, string>,
): Map<string, string> {
  const among = new Map<string, string>();
  if (!parents.size) return among;
  const keys = new Set(threads.map(keyOf));
  for (const key of keys) {
    const parent = closestAmong(key, keys, (above) => parents.get(above));
    if (parent !== undefined) among.set(key, parent);
  }
  return among;
}

/** The threads drawn in trees: those with a parent or sub-chat listed here. */
export function treeThreads(
  threads: readonly EnvironmentThreadShell[],
  parents: ReadonlyMap<string, string>,
): readonly EnvironmentThreadShell[] {
  const among = parentsAmong(threads, parents);
  const inTree = new Set([...among.keys(), ...among.values()]);
  return threads.filter((thread) => inTree.has(keyOf(thread)));
}

/** The top parent of each sub-chat, by the sub-chat's key. */
export function subchatRoots(
  threads: readonly EnvironmentThreadShell[],
  parents: ReadonlyMap<string, string>,
): Map<string, EnvironmentThreadShell> {
  const among = parentsAmong(threads, parents);
  const roots = new Map<string, EnvironmentThreadShell>();
  if (!among.size) return roots;
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  for (const key of among.keys()) roots.set(key, byKey.get(sidebarStatusRoot(key, among))!);
  return roots;
}

export function useSubchatTree(
  groups: ReadonlyMap<string, Group>,
  route: string | null,
  parentByKey: ReadonlyMap<string, string>,
  /** Status sections draw their own headings in Active. */
  activeHeadings: boolean,
  participants?: ReadonlySet<string>,
) {
  const [stored, setStored] = useLocalStorage("t3.sidebar.subchatsClosed", NONE_CLOSED, Closed);
  // Trees reopened to show the thread that was opened. They close again with the next launch.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set());
  const closed = new Set(stored.filter((key) => !revealed.has(key)));
  const rows = new Map<string, Branch>();
  const order = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  const owners = new Map<string, string>();
  /** Named groups whose heading adds information beyond the top row. */
  const headed = new Set<string>();
  for (const [id, g] of groups) {
    const parents = parentsAmong(g.members, parentByKey);
    const synthetic = isMadeTreeGroup(g.group);
    // Keep a lone launch participant on one line in the parked shelves.
    // A page showing just the first member of a larger group still needs its heading.
    const parked = g.section === "settled" || g.section === "snoozed";
    const loneChat =
      g.members.length === 1 &&
      !g.partial &&
      (g.section === "pinned" || (parked && participants?.has(keyOf(g.members[0]!))));
    if (!parents.size && !synthetic && !loneChat) continue;
    const keys = g.members.map(keyOf);
    // T3 names a new launch group after its parent. Keep an independent folder
    // heading when the user gave it its own name, even for a single tree.
    const root = g.folderRow ? g.members.find((member) => !parents.has(keyOf(member))) : undefined;
    const named = root && threadGroupName(root.title.replace(/\s+/gu, " ")) !== g.group.name;
    if (
      !synthetic &&
      (keys.length - parents.size > 1 || named) &&
      (activeHeadings || g.section !== "active")
    ) {
      if (g.collapsed) continue;
      headed.add(id);
    }
    for (const [key, parent] of parents) parentOf.set(key, parent);
    // Under a heading every chat sits one level in, as the sub-chats of the heading.
    const tree = headed.has(id)
      ? arrangeTree(
          [id, ...keys],
          new Map(keys.map((key) => [key, parents.get(key) ?? id])),
          closed,
        )
      : arrangeTree(keys, parents, closed);
    tree.delete(id);
    order.set(id, [...tree.keys()]);
    for (const thread of g.members) owners.set(keyOf(thread), id);
    for (const [key, row] of tree) rows.set(key, row);
  }
  // Every row gets it, so a new identity would draw them all again.
  const toggle = useStableCallback((key: string) => {
    const others = stored.filter((entry) => entry !== key);
    setStored(closed.has(key) ? others : [...others.slice(1 - MAX_STORED_CLOSED), key]);
    if (revealed.has(key)) setRevealed(new Set([...revealed].filter((entry) => entry !== key)));
  });
  // Opening a hidden sub-chat reveals its branch, once: the user can close it again.
  const [opened, setOpened] = useState({ route, pending: false });
  if (opened.route !== route) setOpened({ route, pending: true });
  else if (opened.pending) {
    const ancestors = new Set<string>();
    let above = route ? parentOf.get(route) : undefined;
    while (above && !ancestors.has(above)) {
      ancestors.add(above);
      above = parentOf.get(above);
    }
    if (ancestors.size > 0) {
      setOpened({ route, pending: false });
      if ([...ancestors].some((key) => closed.has(key)))
        setRevealed(new Set([...revealed, ...ancestors]));
    }
  }
  return {
    rows,
    order,
    headed,
    toggle,
    visibleKeys: (keys: readonly string[]) => {
      const seen = new Set<string>();
      return keys.flatMap((key) => {
        const group = owners.get(key);
        if (!group) return [key];
        if (seen.has(group)) return [];
        seen.add(group);
        return order.get(group) ?? [];
      });
    },
  };
}
