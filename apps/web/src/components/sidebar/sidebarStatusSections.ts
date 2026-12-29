import { resolveProjectFolderDot } from "@t3tools/client-runtime/state/thread-list";
import {
  resolveThreadListRowStatus,
  type ThreadListRowStatusInput,
} from "@t3tools/client-runtime/state/thread-status";

export const SIDEBAR_STATUS_SECTIONS = ["request", "review", "done", "working"] as const;
export type SidebarStatusSection = (typeof SIDEBAR_STATUS_SECTIONS)[number];

/** Read threads pile up, so Done previews a few and keeps Working in sight below it. */
export const SIDEBAR_DONE_PREVIEW_COUNT = 10;

const SECTION_BY_DOT = {
  attention: "request",
  failed: "request",
  unread: "review",
  working: "working",
} as const;

/** The top parent of a sub-chat; any other thread is its own root. */
export function sidebarStatusRoot(key: string, parents: ReadonlyMap<string, string>): string {
  const seen = new Set<string>();
  let root = key;
  for (let parent = parents.get(root); parent && !seen.has(parent); parent = parents.get(root)) {
    seen.add(root);
    root = parent;
  }
  return root;
}

/**
 * Each thread's section by key, one per tree: Working while any chat in it works, unless one is
 * stuck on an answer or a failure in T3. `asking` holds the finished threads whose last reply asks
 * something in plain text; a sub-chat's goes to its parent, so only the root's counts.
 */
export function resolveSidebarStatusSections<T extends ThreadListRowStatusInput>(
  threads: readonly T[],
  keyOf: (thread: T) => string,
  parents: ReadonlyMap<string, string>,
  asking: ReadonlySet<string> = new Set(),
): Map<string, SidebarStatusSection> {
  const trees = new Map<string, Set<SidebarStatusSection | "stuck">>();
  const rootByKey = new Map<string, string>();
  for (const thread of threads) {
    const key = keyOf(thread);
    const root = sidebarStatusRoot(key, parents);
    rootByKey.set(key, root);
    const tree = trees.get(root) ?? new Set();
    trees.set(root, tree);
    const dot = resolveProjectFolderDot([thread]);
    const finished = dot === null || dot === "unread";
    if (finished && asking.has(key) && !parents.has(key)) tree.add("request");
    else if (dot === null) tree.add("done");
    else {
      const section = SECTION_BY_DOT[dot];
      const stuck = section === "request" && resolveThreadListRowStatus(thread) !== "action";
      tree.add(stuck ? "stuck" : section);
    }
  }
  const sections = new Map<string, SidebarStatusSection>();
  for (const [key, root] of rootByKey) {
    const tree = trees.get(root)!;
    sections.set(
      key,
      tree.has("stuck")
        ? "request"
        : tree.has("working")
          ? "working"
          : tree.has("request")
            ? "request"
            : tree.has("review")
              ? "review"
              : "done",
    );
  }
  return sections;
}

/** Splits a section after `count` threads without cutting a sub-chat tree in two. */
export function previewSidebarStatusThreads<T>(
  threads: readonly T[],
  count: number,
  rootOf: (thread: T) => string,
): { readonly shown: T[]; readonly hidden: T[] } {
  const roots = new Set(threads.slice(0, count).map(rootOf));
  return {
    shown: threads.filter((thread) => roots.has(rootOf(thread))),
    hidden: threads.filter((thread) => !roots.has(rootOf(thread))),
  };
}
