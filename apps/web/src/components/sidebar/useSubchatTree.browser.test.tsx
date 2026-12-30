import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { arrangeTree, type Relations } from "./subchatTree";
import { groupSubchats, listTasksAtWork } from "./subchatThreads";
import { resolveSubchats, subchatRoots, useSubchatTree } from "./useSubchatTree";

const thread = (id: string) =>
  ({
    id,
    environmentId: "env",
    createdAt: "2026-12-29T10:00:00.000Z",
    archivedAt: null,
    settledOverride: null,
    delegatedFrom: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
    source: {
      createdBy: "agent",
      creationSource: "mcp",
      lineage: { relationshipToParent: null },
    },
    group: { id: "group", name: "🎛️ Work" },
  }) as unknown as EnvironmentThreadShell;
const outline = (group: { id: string; name: string }, members: string[]) => ({
  members: members.map((id) => ({ ...thread(id), group })),
  group,
  section: "active",
  collapsed: false,
});
const groups = new Map([["group", outline({ id: "group", name: "🎛️ Work" }, ["parent", "child"])]]);
const NONE: ReadonlySet<string> = new Set();
const NO_PARENTS: ReadonlyMap<string, string> = new Map();
const links = {
  environment: "env",
  edges: [{ parent: "parent", child: "child" }],
} as unknown as Relations;
const parents = new Map([["env:child", "env:parent"]]);

function Tree({ route }: { route: string | null }) {
  const tree = useSubchatTree(groups, route, parents, true);
  return (
    <>
      <button type="button" onClick={() => tree.toggle("env:parent")}>
        Toggle
      </button>
      <output>{(tree.order.get("group") ?? []).join(" ")}</output>
    </>
  );
}

const forgetClosed = () => {
  const stack = new DisposableStack();
  window.localStorage.removeItem("t3.sidebar.subchatsClosed");
  stack.defer(() => window.localStorage.removeItem("t3.sidebar.subchatsClosed"));
  return stack;
};

it("reveals a collapsed sub-chat when it is opened, and lets it collapse again", async () => {
  using _storage = forgetClosed();
  await using screen = await render(<Tree route={null} />);
  const rows = screen.getByRole("status");
  const toggle = screen.getByRole("button", { name: "Toggle" });
  await expect.element(rows).toHaveTextContent("env:parent env:child");
  await toggle.click();
  await expect.element(rows).not.toHaveTextContent("env:child");
  await screen.rerender(<Tree route="env:child" />);
  await expect.element(rows).toHaveTextContent("env:parent env:child");
  await toggle.click();
  await expect.element(rows).not.toHaveTextContent("env:child");
});

it("remembers the sub-chats the user hid, and leaves the open one hidden on the next launch", async () => {
  using _storage = forgetClosed();
  {
    await using screen = await render(<Tree route="env:child" />);
    await expect.element(screen.getByRole("status")).toHaveTextContent("env:parent env:child");
    await screen.getByRole("button", { name: "Toggle" }).click();
    await expect.element(screen.getByRole("status")).not.toHaveTextContent("env:child");
  }
  await using screen = await render(<Tree route="env:child" />);
  await expect.element(screen.getByRole("status")).toHaveTextContent("env:parent");
  await expect.element(screen.getByRole("status")).not.toHaveTextContent("env:child");
  await screen.getByRole("button", { name: "Toggle" }).click();
  await expect.element(screen.getByRole("status")).toHaveTextContent("env:parent env:child");
});

it("lays out several levels, with the line of each level ending at its last row", () => {
  const above = new Map([
    ["a", "root"],
    ["a1", "a"],
    ["a1x", "a1"],
    ["a2", "a"],
    ["b", "root"],
    ["b1", "b"],
  ]);
  const keys = ["b1", "root", "a", "b", "a1", "a2", "a1x", "alone"];
  const rows = arrangeTree(keys, above, new Set());
  expect([...rows].map(([key, row]) => [key, row.rails, row.descendants.length])).toEqual([
    ["root", "", 6],
    ["a", "1", 3],
    ["a1", "11", 1],
    ["a1x", "110", 0],
    ["a2", "10", 0],
    ["b", "0", 1],
    ["b1", "00", 0],
    ["alone", "", 0],
  ]);
  const closed = arrangeTree(keys, above, new Set(["a"]));
  expect([...closed.keys()]).toEqual(["root", "a", "b", "b1", "alone"]);
  // A hidden branch still counts everything in it.
  expect(closed.get("a")).toMatchObject({ collapsed: true, descendants: ["a1", "a1x", "a2"] });
});

it("finds the top parent of a sub-chat, whatever groups the chats are in", () => {
  const chain = { ...links, edges: [...links.edges, { parent: "child", child: "grandchild" }] };
  const other = {
    ...thread("elsewhere"),
    group: { id: "other", name: "🎛️ Other" },
  } as unknown as EnvironmentThreadShell;
  const threads = [thread("grandchild"), thread("child"), thread("parent"), other];
  const roots = subchatRoots(
    threads,
    resolveSubchats(
      threads,
      NONE,
      NO_PARENTS,
      { ...chain, edges: [...chain.edges, { parent: "parent", child: "elsewhere" }] },
      {},
    ).parents,
  );
  expect([...roots].map(([key, root]) => [key, root.id])).toEqual([
    ["env:grandchild", "parent"],
    ["env:child", "parent"],
    ["env:elsewhere", "parent"],
  ]);
});

const on = (
  environmentId: string,
  id: string,
  createdBy: "user" | "agent",
  createdAt: string,
  group = "mixed",
) =>
  ({
    ...thread(id),
    environmentId,
    createdAt: `2026-12-29T${createdAt}:00.000Z`,
    source: { createdBy, creationSource: "mcp" },
    group: { id: group, name: "🎛️ Mixed" },
  }) as unknown as EnvironmentThreadShell;

it("links the chats of a group that spreads over machines", () => {
  const { parents: found } = resolveSubchats(
    [
      on("vps", "remote child", "agent", "10:30"),
      on("vps", "later chat", "user", "10:20"),
      on("env", "main", "user", "10:00"),
      on("env", "local child", "agent", "10:10"),
      on("env", "started from the VPS", "agent", "10:25"),
      // No link names its parent, and this machine's links are complete: it stays on its own.
      on("env", "unlinked", "agent", "10:15"),
      // Nobody the user started leads this group.
      on("vps", "alone", "agent", "10:00", "leaderless"),
      on("vps", "alone too", "agent", "10:05", "leaderless"),
    ],
    NONE,
    NO_PARENTS,
    {
      environment: "env",
      edges: [
        { parent: "main", child: "local child", parentEnvironment: null },
        { parent: "later chat", child: "started from the VPS", parentEnvironment: "vps" },
      ],
    },
    {},
  );
  expect([...found]).toEqual([
    ["vps:remote child", "env:main"],
    ["env:local child", "env:main"],
    ["env:started from the VPS", "vps:later chat"],
  ]);
});

it("puts a sub-chat of a VPS under the chat that created it, or the closest one above still listed", () => {
  const vps = (id: string) => on("vps", id, "agent", "10:30");
  const { parents: found } = resolveSubchats(
    [
      on("env", "main", "user", "10:00"),
      vps("research"),
      vps("source"),
      vps("under an archived chat"),
      vps("unknown"),
      on("env", "local", "agent", "10:40"),
    ],
    NONE,
    NO_PARENTS,
    {
      environment: "env",
      edges: [
        { parent: "archived here", child: "local" },
        { parent: "research", child: "archived here", parentEnvironment: "vps" },
      ],
    },
    {
      "vps:research": "env:main",
      "vps:source": "vps:research",
      "vps:under an archived chat": "vps:archived",
      "vps:archived": "vps:research",
      "vps:unknown": null,
    },
  );
  expect([...found]).toEqual([
    ["vps:research", "env:main"],
    ["vps:source", "vps:research"],
    ["vps:under an archived chat", "vps:research"],
    ["vps:unknown", "env:main"],
    ["env:local", "vps:research"],
  ]);
});

const task = (id: string, parent: string, over: object = {}) =>
  ({
    ...thread(id),
    group: null,
    lineage: { parentThreadId: parent, relationshipToParent: "subagent", rootThreadId: parent },
    ...over,
  }) as unknown as EnvironmentThreadShell;

it("lists a delegated task under its parent while it works, and no other hidden thread", () => {
  const native = {
    source: {
      createdBy: "agent",
      creationSource: "provider",
      lineage: { relationshipToParent: "subagent" },
    },
  };
  const linked = {
    ...thread("linked"),
    environmentId: "vps",
    delegatedFrom: { environmentId: "env", threadId: "main" },
  } as unknown as EnvironmentThreadShell;
  const input = [
    { ...thread("main"), source: { createdBy: "user" } } as unknown as EnvironmentThreadShell,
    task("at work", "main"),
    task("handed back", "main", { settledOverride: "settled" }),
    task("native", "main", native),
    // The native subagent between them has no row, so this one goes under the chat above.
    task("below a native one", "native"),
    task("orphan", "gone"),
    task("archived", "main", { archivedAt: "2026-12-29T10:00:00.000Z" }),
    linked,
  ];
  const listed = listTasksAtWork(input, new Set(["vps:linked"]));
  expect(listed.delegatedUnderParent.size).toBe(0);
  const { parents } = resolveSubchats(
    listed.threads,
    listed.delegatedUnderParent,
    listed.parents,
    null,
    {},
  );
  expect([...parents]).toEqual([
    ["env:at work", "env:main"],
    ["env:below a native one", "env:main"],
    ["vps:linked", "env:main"],
  ]);
  // The same thread keeps the same row, so the list draws it once.
  const again = listTasksAtWork(input, new Set(["vps:linked"]));
  expect(again.threads.every((row, index) => row === listed.threads[index])).toBe(true);
});

it("keeps a tree in the group of its top chat, or in one of its own", () => {
  const plain = { id: "plain", name: "Launch" };
  const bare = (id: string, group: object | null = null) =>
    ({ ...thread(id), group }) as unknown as EnvironmentThreadShell;
  const input = [
    bare("a"),
    bare("a1", { id: "other", name: "🎛️ Other" }),
    bare("b", plain),
    bare("b1"),
    bare("alone"),
  ];
  const tree = new Map([
    ["env:a1", "env:a"],
    ["env:b1", "env:b"],
  ]);
  const rows = groupSubchats(input, tree);
  expect(rows.map((row) => row.group?.id ?? null)).toEqual([
    "subchats:env:a",
    "subchats:env:a",
    "plain",
    "plain",
    null,
  ]);
  expect(groupSubchats(input, tree).every((row, index) => row === rows[index])).toBe(true);
});

it("draws a group's heading only when the group holds more than one tree", async () => {
  using _storage = forgetClosed();
  const plain = { id: "plain", name: "Launch" };
  const shown = new Map([["env:child", "env:parent"]]);
  function Group(props: { members: string[]; activeHeadings: boolean }) {
    const outlines = new Map([["plain", outline(plain, props.members)]]);
    const tree = useSubchatTree(outlines, null, shown, props.activeHeadings);
    const rails = [...tree.rows].map(([key, row]) => `${key}/${row.rails}`);
    return <output>{[tree.headed.has("plain") ? "heading" : "none", ...rails].join(" ")}</output>;
  }
  await using screen = await render(<Group members={["parent", "child"]} activeHeadings />);
  const text = () => screen.getByRole("status").element().textContent;
  await vi.waitFor(() => expect(text()).toBe("none env:parent/ env:child/0"));
  await screen.rerender(<Group members={["parent", "child", "alone"]} activeHeadings />);
  await vi.waitFor(() => expect(text()).toBe("heading env:parent/1 env:child/10 env:alone/0"));
  await screen.rerender(<Group members={["parent", "child", "alone"]} activeHeadings={false} />);
  await vi.waitFor(() => expect(text()).toBe("none env:parent/ env:child/0 env:alone/"));
});
