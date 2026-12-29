/** Who created the threads of this machine. `parentEnvironment` is set for a parent on another one. */
export type Relations = {
  environment: string;
  edges: { parent: string; child: string; parentEnvironment?: string | null }[];
};
export type Branch = {
  parent?: string;
  collapsed: boolean;
  /**
   * The lines left of the row, one character per level above it, the row's own last: "1" when more
   * rows follow at that level, "0" when the line has ended. Empty for a top row.
   */
  rails: string;
  /** Every sub-chat below, at any depth, listed or hidden. */
  descendants: readonly string[];
};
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
  /** Returns the keys it reached: this one, then everything below. */
  function visit(key: string, rails: string, hidden: boolean, parent?: string): string[] {
    if (visited.has(key)) return [];
    visited.add(key);
    const collapsed = closed.has(key);
    const descendants: string[] = [];
    // Set before its children, so rows keep the order they are listed in.
    if (!hidden) rows.set(key, { collapsed, rails, descendants, ...(parent ? { parent } : {}) });
    const below = children.get(key) ?? [];
    for (const [index, child] of below.entries())
      descendants.push(
        ...visit(child, `${rails}${index < below.length - 1 ? 1 : 0}`, hidden || collapsed, key),
      );
    return [key, ...descendants];
  }
  for (const key of roots) visit(key, "", false);
  for (const key of keys) if (!visited.has(key)) visit(key, "", false);
  return rows;
}

/** One level is as wide as the step from a row's icon to its title. */
export const SUBCHAT_LEVEL_WIDTH = 18;
/** From a line to the surface of the row it turns into. */
export const SUBCHAT_ELBOW_WIDTH = 6;
/** Past this many levels rows stop moving right, so titles keep some room. */
const MAX_LEVELS = 5;

export const shownSubchatRails = (rails: string) => rails.slice(-MAX_LEVELS);

/** Where a tree row's surface starts. Its icon centers under the title of the level above. */
export function subchatIndent(rails: string) {
  return rails === ""
    ? 0
    : shownSubchatRails(rails).length * SUBCHAT_LEVEL_WIDTH + SUBCHAT_ELBOW_WIDTH;
}
