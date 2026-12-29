import { useState, useEffect } from "react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { sidebarStatusRoot } from "./sidebarStatusSections";
import { arrangeTree, type Relations, type Branch } from "./subchatTree";

type Group = { members: readonly EnvironmentThreadShell[]; group: { name: string } };
declare global {
  interface Window {
    subchatTree?: { read: () => Promise<Relations | null> };
  }
}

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
 * Each sub-chat's parent by key, among the threads of one 🎛 group, which can spread over machines.
 * Only this machine's links can be read. On another one, a thread an agent created goes under the
 * chat that leads the group: the oldest one the user started.
 */
export function subchatParents(
  threads: readonly EnvironmentThreadShell[],
  links: Relations | null,
): ReadonlyMap<string, string> {
  const parents = new Map<string, string>();
  if (!links) return parents;
  const creator = new Map(
    links.edges.map(({ child, parent, parentEnvironment }) => [
      `${links.environment}:${child}`,
      `${parentEnvironment ?? links.environment}:${parent}`,
    ]),
  );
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
      const parent = creator.get(key) ?? guessed;
      if (parent !== undefined && keys.has(parent)) parents.set(key, parent);
    }
  }
  return parents;
}

/** The parents of `threads` that are listed with them. */
export function parentsAmong(
  threads: readonly EnvironmentThreadShell[],
  parents: ReadonlyMap<string, string>,
): Map<string, string> {
  const among = new Map<string, string>();
  if (!parents.size) return among;
  const keys = new Set(threads.map(keyOf));
  for (const key of keys) {
    const parent = parents.get(key);
    if (parent !== undefined && keys.has(parent)) among.set(key, parent);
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
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const candidates = [...groups.entries()].filter(([, g]) => g.group.name.startsWith("🎛"));
  const rows = new Map<string, Branch>();
  const order = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  const owners = new Map<string, string>();
  for (const [id, g] of candidates) {
    const parents = parentsAmong(g.members, parentByKey);
    if (!parents.size) continue;
    for (const [key, parent] of parents) parentOf.set(key, parent);
    const tree = arrangeTree(g.members.map(keyOf), parents, closed);
    order.set(id, [...tree.keys()]);
    for (const thread of g.members) owners.set(keyOf(thread), id);
    for (const [key, row] of tree) rows.set(key, row);
  }
  const toggle = (key: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  // Direct navigation to a hidden child reveals its branch.
  const ancestors = new Set<string>();
  let nextParent = route ? parentOf.get(route) : undefined;
  while (nextParent && !ancestors.has(nextParent)) {
    ancestors.add(nextParent);
    nextParent = parentOf.get(nextParent);
  }
  const reveal = JSON.stringify([route, ...ancestors]);
  const [revealed, setRevealed] = useState(reveal);
  if (revealed !== reveal) {
    setRevealed(reveal);
    if ([...ancestors].some((key) => closed.has(key)))
      setClosed(new Set([...closed].filter((key) => !ancestors.has(key))));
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
