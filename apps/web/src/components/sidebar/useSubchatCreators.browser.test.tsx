import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { useSubchatCreators } from "./useSubchatCreators";

const STORAGE_KEY = "t3.sidebar.subchatCreators";
const thread = (id: string, over: object = {}) =>
  ({
    id,
    environmentId: "vps",
    runtime: null,
    archivedAt: null,
    delegatedFrom: null,
    lineage: { relationshipToParent: null },
    source: { createdBy: "agent", lineage: { relationshipToParent: null } },
    latestRun: { runId: "run", status: "running" },
    ...over,
  }) as unknown as EnvironmentThreadShell;

type Load = Parameters<typeof useSubchatCreators>[2];
const LINKS = { environment: "mac", edges: [{ parent: "main", child: "linked" }] };
function Creators(props: {
  threads: readonly EnvironmentThreadShell[];
  load: Load;
  links?: typeof LINKS | null;
}) {
  const creators = useSubchatCreators(
    props.threads,
    props.links === undefined ? LINKS : props.links,
    props.load,
  );
  return <output>{JSON.stringify(creators)}</output>;
}
const forget = () => {
  const stack = new DisposableStack();
  window.localStorage.removeItem(STORAGE_KEY);
  stack.defer(() => window.localStorage.removeItem(STORAGE_KEY));
  return stack;
};
const asked = (load: ReturnType<typeof vi.fn<Load>>) =>
  load.mock.calls.map(([call]) => call.input.threadId);

it("reads who launched each chat the links leave out once, and remembers it", async () => {
  using stack = forget();
  window.subchatTree = { read: async () => null };
  stack.defer(() => delete window.subchatTree);
  const load = vi.fn<Load>(async ({ input }) =>
    AsyncResult.success(
      input.threadId === "a"
        ? { environmentId: EnvironmentId.make("mac"), threadId: ThreadId.make("main") }
        : null,
    ),
  );
  const threads = [
    thread("a"),
    thread("b"),
    thread("linked", { environmentId: "mac" }),
    thread("not linked", { environmentId: "mac" }),
    thread("by the user", { source: { createdBy: "user" } }),
    thread("without a message yet", { latestRun: null }),
    thread("archived", { archivedAt: "2026-12-29T10:00:00.000Z" }),
    thread("native", { lineage: { relationshipToParent: "subagent" } }),
    thread("delegated", { delegatedFrom: { environmentId: "mac", threadId: "main" } }),
  ];
  const known = JSON.stringify({ "vps:a": "mac:main", "vps:b": null, "mac:not linked": null });
  {
    await using screen = await render(<Creators threads={threads} load={load} links={null} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent("{}");
    expect(load).not.toHaveBeenCalled();
    await screen.rerender(<Creators threads={threads} load={load} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent(known);
  }
  await using screen = await render(<Creators threads={threads} load={load} />);
  await expect.element(screen.getByRole("status")).toHaveTextContent(known);
  expect(asked(load)).toEqual(["a", "b", "not linked"]);
});

it("reads every launched chat in a browser, where nothing gives the links", async () => {
  using _storage = forget();
  const load = vi.fn<Load>(async () => AsyncResult.success(null));
  await using screen = await render(
    <Creators threads={[thread("a"), thread("b")]} load={load} links={null} />,
  );
  await expect.element(screen.getByRole("status")).toHaveTextContent('{"vps:a":null,"vps:b":null}');
});

it("moves on when a server does not answer, then gives up on that sub-chat", async () => {
  using _storage = forget();
  const load = vi.fn<Load>(async ({ input }) =>
    input.threadId === "down"
      ? AsyncResult.failure(Cause.fail("offline"))
      : AsyncResult.success(null),
  );
  await using screen = await render(
    <Creators threads={[thread("down"), thread("up")]} load={load} />,
  );
  await expect.element(screen.getByRole("status")).toHaveTextContent('{"vps:up":null}');
  await vi.waitFor(() => expect(asked(load)).toEqual(["down", "up", "down", "down"]));
});
