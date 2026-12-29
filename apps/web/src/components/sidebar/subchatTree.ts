/** Who created the threads of this machine. `parentEnvironment` is set for a parent on another one. */
export type Relations = {
  environment: string;
  edges: { parent: string; child: string; parentEnvironment?: string | null }[];
};
export type Branch = { depth: number; hasChildren: boolean; parent?: string; collapsed: boolean };
export function arrangeTree(
  keys: readonly string[],
  parents: ReadonlyMap<string, string>,
  closed: ReadonlySet<string>,
) {
  const allowed = new Set(keys);
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const key of keys) {
    const parent = parents.get(key);
    if (!parent || !allowed.has(parent) || key === parent) {
      roots.push(key);
      continue;
    }
    const siblings = children.get(parent) ?? [];
    siblings.push(key);
    children.set(parent, siblings);
  }
  const rows = new Map<string, Branch>();
  const visited = new Set<string>();
  function visit(key: string, depth: number, hidden: boolean, parent?: string) {
    if (visited.has(key)) return;
    visited.add(key);
    const collapsed = closed.has(key);
    if (!hidden)
      rows.set(key, {
        depth,
        collapsed,
        hasChildren: children.has(key),
        ...(parent ? { parent } : {}),
      });
    for (const child of children.get(key) ?? []) visit(child, depth + 1, hidden || collapsed, key);
  }
  for (const key of roots) visit(key, 0, false);
  for (const key of keys) if (!visited.has(key)) visit(key, 0, false);
  return rows;
}
