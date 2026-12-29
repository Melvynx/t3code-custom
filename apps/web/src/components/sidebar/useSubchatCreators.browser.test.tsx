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
    source: { createdBy: "agent" },
    group: { id: "group", name: "🎛️ Work" },
    latestRun: { runId: "run", status: "running" },
    ...over,
  }) as unknown as EnvironmentThreadShell;

type Load = Parameters<typeof useSubchatCreators>[2];
function Creators(props: { threads: readonly EnvironmentThreadShell[]; load: Load; local?: null }) {
  const creators = useSubchatCreators(
    props.threads,
    props.local === null ? null : "mac",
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

it("reads who created each sub-chat of another machine once, and remembers it", async () => {
  using _storage = forget();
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
    thread("on this machine", { environmentId: "mac" }),
    thread("by the user", { source: { createdBy: "user" } }),
    thread("without a message yet", { latestRun: null }),
    thread("in no sub-chat group", { group: null }),
  ];
  const known = JSON.stringify({ "vps:a": "mac:main", "vps:b": null });
  {
    await using screen = await render(<Creators threads={threads} load={load} local={null} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent("{}");
    expect(load).not.toHaveBeenCalled();
    await screen.rerender(<Creators threads={threads} load={load} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent(known);
  }
  await using screen = await render(<Creators threads={threads} load={load} />);
  await expect.element(screen.getByRole("status")).toHaveTextContent(known);
  expect(asked(load)).toEqual(["a", "b"]);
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
