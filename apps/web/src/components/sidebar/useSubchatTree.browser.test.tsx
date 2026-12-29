import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { type Relations } from "./subchatTree";
import { subchatParents, subchatRoots, useSubchatTree } from "./useSubchatTree";

const thread = (id: string) =>
  ({
    id,
    environmentId: "env",
    createdAt: "2026-12-29T10:00:00.000Z",
    source: { createdBy: "agent" },
    group: { id: "group", name: "🎛️ Work" },
  }) as unknown as EnvironmentThreadShell;
const groups = new Map([
  ["group", { members: [thread("parent"), thread("child")], group: { name: "🎛️ Work" } }],
]);
const links = {
  environment: "env",
  edges: [{ parent: "parent", child: "child" }],
} as unknown as Relations;
const parents = new Map([["env:child", "env:parent"]]);

function Tree({ route }: { route: string | null }) {
  const tree = useSubchatTree(groups, route, parents);
  return (
    <>
      <button type="button" onClick={() => tree.toggle("env:parent")}>
        Toggle
      </button>
      <output>{(tree.order.get("group") ?? []).join(" ")}</output>
    </>
  );
}

it("reveals a collapsed sub-chat when it is opened, and lets it collapse again", async () => {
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

it("finds the top parent of a sub-chat, and none across two groups", () => {
  const chain = { ...links, edges: [...links.edges, { parent: "child", child: "grandchild" }] };
  const other = {
    ...thread("elsewhere"),
    group: { id: "other", name: "🎛️ Other" },
  } as unknown as EnvironmentThreadShell;
  const threads = [thread("grandchild"), thread("child"), thread("parent"), other];
  const roots = subchatRoots(
    threads,
    subchatParents(threads, {
      ...chain,
      edges: [...chain.edges, { parent: "parent", child: "elsewhere" }],
    }),
  );
  expect([...roots].map(([key, root]) => [key, root.id])).toEqual([
    ["env:grandchild", "parent"],
    ["env:child", "parent"],
  ]);
});

it("links the chats of a group that spreads over machines", () => {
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
      source: { createdBy },
      group: { id: group, name: "🎛️ Mixed" },
    }) as unknown as EnvironmentThreadShell;
  const found = subchatParents(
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
    {
      environment: "env",
      edges: [
        { parent: "main", child: "local child", parentEnvironment: null },
        { parent: "later chat", child: "started from the VPS", parentEnvironment: "vps" },
      ],
    },
  );
  expect([...found]).toEqual([
    ["vps:remote child", "env:main"],
    ["env:local child", "env:main"],
    ["env:started from the VPS", "vps:later chat"],
  ]);
});
