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

/** Each sub-chat's parent by key, among threads of one group on this machine. */
export function subchatParents(
  threads: readonly EnvironmentThreadShell[],
  links: Relations | null,
): Map<string, string> {
  const parents = new Map<string, string>();
  if (!links) return parents;
  const creator = new Map(links.edges.map((edge) => [edge.child, edge.parent]));
  const byId = new Map<string, EnvironmentThreadShell>();
  const mixedGroups = new Set<string>();
  for (const thread of threads) {
    if (!thread.group?.name.startsWith("🎛")) continue;
    if (thread.environmentId === links.environment) byId.set(thread.id, thread);
    else mixedGroups.add(thread.group.id);
  }
  for (const thread of byId.values()) {
    const parent = byId.get(creator.get(thread.id) ?? "");
    if (parent && parent.group?.id === thread.group?.id && !mixedGroups.has(parent.group!.id))
      parents.set(keyOf(thread), keyOf(parent));
  }
  return parents;
}

/** The top parent of each sub-chat, by the sub-chat's key. */
export function subchatRoots(
  threads: readonly EnvironmentThreadShell[],
  links: Relations | null,
): Map<string, EnvironmentThreadShell> {
  const parents = subchatParents(threads, links);
  const roots = new Map<string, EnvironmentThreadShell>();
  if (!parents.size) return roots;
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  for (const key of parents.keys()) roots.set(key, byKey.get(sidebarStatusRoot(key, parents))!);
  return roots;
}

export function useSubchatTree(
  groups: ReadonlyMap<string, Group>,
  route: string | null,
  links: Relations | null,
) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const candidates = [...groups.entries()].filter(([, g]) => g.group.name.startsWith("🎛"));
  const rows = new Map<string, Branch>();
  const order = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  const owners = new Map<string, string>();
  if (links) {
    const creator = new Map(links.edges.map((edge) => [edge.child, edge.parent]));
    for (const [id, g] of candidates) {
      if (!g.members.every((t) => t.environmentId === links.environment)) continue;
      const keys = new Map<string, string>(
        g.members.map((t) => [t.id, scopedThreadKey(scopeThreadRef(t.environmentId, t.id))]),
      );
      const parents = new Map<string, string>();
      for (const [tid, key] of keys) {
        const parent = keys.get(creator.get(tid) ?? "");
        if (parent) {
          parents.set(key, parent);
          parentOf.set(key, parent);
        }
      }
      if (!parents.size) continue;
      const tree = arrangeTree([...keys.values()], parents, closed);
      order.set(id, [...tree.keys()]);
      for (const key of keys.values()) owners.set(key, id);
      for (const [key, row] of tree) rows.set(key, row);
    }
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
