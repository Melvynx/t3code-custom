import * as Schema from "effect/Schema";
import { useState, useEffect } from "react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useStableCallback } from "~/hooks/useStableCallback";
import { sidebarStatusRoot } from "./sidebarStatusSections";
import { arrangeTree, type Relations, type Branch } from "./subchatTree";
import type { SubchatCreators } from "./useSubchatCreators";

type Group = { members: readonly EnvironmentThreadShell[]; group: { name: string } };
declare global {
  interface Window {
    subchatTree?: { read: () => Promise<Relations | null> };
  }
}

/** The threads whose sub-chats the user hid. */
const Closed = Schema.Array(Schema.String);
const NONE_CLOSED: typeof Closed.Type = [];
const MAX_STORED_CLOSED = 300;

const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Which thread created which, for the threads in 🎛 groups. Null outside the desktop app. */
export function useSubchatLinks(threads: readonly EnvironmentThreadShell[]) {
  const [links, setLinks] = useState<Relations | null>(null);
  const signature = JSON.stringify(
    threads.flatMap((t) => (t.group?.name.startsWith("🎛") ? [`${t.group.id}:${t.id}`] : [])).sort(),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the links from the desktop app over IPC again when the 🎛 groups change
  useEffect(() => {
    if (!window.subchatTree || signature === "[]") return;
    let stale = false;
    void window.subchatTree
      .read()
      .then((result) => {
        if (!stale) setLinks(result);
      })
      .catch(() => {
        if (!stale) setLinks(null);
      });
    return () => {
      stale = true;
    };
  }, [signature]);
  return links;
}

/**
 * Each sub-chat's parent by key, among the threads of one 🎛 group, which can spread over machines:
 * the thread that created it, or the closest one above it still in the group. When a sub-chat of
 * another machine has none, it goes under the chat that leads the group: the oldest one the user
 * started.
 */
export function subchatParents(
  threads: readonly EnvironmentThreadShell[],
  links: Relations | null,
  creators: SubchatCreators,
): ReadonlyMap<string, string> {
  const parents = new Map<string, string>();
  if (!links) return parents;
  const linked = new Map(
    links.edges.map(({ child, parent, parentEnvironment }) => [
      `${links.environment}:${child}`,
      `${parentEnvironment ?? links.environment}:${parent}`,
    ]),
  );
  const creatorOf = (key: string) => linked.get(key) ?? creators[key] ?? undefined;
  const groups = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of threads) {
    if (!thread.group?.name.startsWith("🎛")) continue;
    const members = groups.get(thread.group.id);
    if (members) members.push(thread);
    else groups.set(thread.group.id, [thread]);
  }
  for (const members of groups.values()) {
    const keys = new Set(members.map(keyOf));
    const lead = members
      .filter((thread) => thread.source.createdBy === "user")
      .reduce<EnvironmentThreadShell | null>(
        (oldest, thread) =>
          oldest === null || thread.createdAt < oldest.createdAt ? thread : oldest,
        null,
      );
    for (const thread of members) {
      const key = keyOf(thread);
      const guessed =
        lead !== null &&
        thread.environmentId !== links.environment &&
        thread.source.createdBy === "agent"
          ? keyOf(lead)
          : undefined;
      const parent = closestAmong(key, keys, creatorOf) ?? guessed;
      if (parent !== undefined) parents.set(key, parent);
    }
  }
  return parents;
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
) {
  const [stored, setStored] = useLocalStorage("t3.sidebar.subchatsClosed", NONE_CLOSED, Closed);
  // Trees reopened to show the thread that was opened. They close again with the next launch.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set());
  const closed = new Set(stored.filter((key) => !revealed.has(key)));
  const candidates = [...groups.entries()].filter(([, g]) => g.group.name.startsWith("🎛"));
  const rows = new Map<string, Branch>();
  const order = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  const owners = new Map<string, string>();
  for (const [id, g] of candidates) {
    const parents = parentsAmong(g.members, parentByKey);
    // A group of one needs no heading above it either.
    if (!parents.size && g.members.length > 1) continue;
    for (const [key, parent] of parents) parentOf.set(key, parent);
    const tree = arrangeTree(g.members.map(keyOf), parents, closed);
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
