import { resolveProjectFolderDot } from "@t3tools/client-runtime/state/thread-list";
import type { ThreadListRowStatusInput } from "@t3tools/client-runtime/state/thread-status";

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
 * Each thread's section by key. Sub-chats list under their parent, so a tree shares one section:
 * its root's, unless a sub-chat needs the user or the root is read and a sub-chat has more to say.
 * `asking` holds finished threads whose last reply asks the user something in plain text. A
 * sub-chat's reply goes to its parent, so only the root's counts.
 */
export function resolveSidebarStatusSections<T extends ThreadListRowStatusInput>(
  threads: readonly T[],
  keyOf: (thread: T) => string,
  parents: ReadonlyMap<string, string>,
  asking: ReadonlySet<string> = new Set(),
): Map<string, SidebarStatusSection> {
  const own = new Map<string, SidebarStatusSection>();
  const inTree = new Map<string, Set<SidebarStatusSection>>();
  for (const thread of threads) {
    const key = keyOf(thread);
    const dot = resolveProjectFolderDot([thread]);
    const finished = dot === null || dot === "unread";
    const section =
      finished && asking.has(key) && !parents.has(key)
        ? "request"
        : dot === null
          ? "done"
          : SECTION_BY_DOT[dot];
    own.set(key, section);
    const root = sidebarStatusRoot(key, parents);
    inTree.set(root, (inTree.get(root) ?? new Set()).add(section));
  }
  const sections = new Map<string, SidebarStatusSection>();
  for (const key of own.keys()) {
    const root = sidebarStatusRoot(key, parents);
    const tree = inTree.get(root)!;
    const rootSection = own.get(root) ?? "done";
    sections.set(
      key,
      tree.has("request")
        ? "request"
        : rootSection !== "done"
          ? rootSection
          : tree.has("review")
            ? "review"
            : tree.has("working")
              ? "working"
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
