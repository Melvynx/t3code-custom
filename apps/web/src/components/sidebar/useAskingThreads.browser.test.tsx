import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { useAskingThreads } from "./useAskingThreads";

const thread = (id: string, runId: string, status = "completed") =>
  ({
    id,
    environmentId: "env",
    runtime: null,
    latestRun: { runId, status },
  }) as unknown as EnvironmentThreadShell;

function Asking(props: {
  threads: readonly EnvironmentThreadShell[];
  load: Parameters<typeof useAskingThreads>[1];
}) {
  const asking = useAskingThreads(props.threads, props.load);
  return (
    <output>{props.threads.map((t) => `${t.id}:${asking.has(`env:${t.id}`)}`).join(" ")}</output>
  );
}
type Load = ComponentProps<typeof Asking>["load"];

const forgetAnswers = () => {
  const stack = new DisposableStack();
  window.localStorage.removeItem("t3.sidebar.asking");
  stack.defer(() => window.localStorage.removeItem("t3.sidebar.asking"));
  return stack;
};

it("reads each finished run's last reply once, and again after the next run", async () => {
  using _storage = forgetAnswers();
  const replies: Record<string, string> = { a: "Ready. Should I push it?", b: "Pushed." };
  const load = vi.fn<Load>(async ({ input }) =>
    AsyncResult.success(replies[input.threadId] ?? null),
  );
  const first = () => [thread("a", "run-1"), thread("b", "run-1"), thread("c", "run-1", "running")];

  await using screen = await render(<Asking threads={first()} load={load} />);
  const output = screen.getByRole("status");
  await expect.element(output).toHaveTextContent("a:true b:false c:false");
  await screen.rerender(<Asking threads={first()} load={load} />);
  await vi.waitFor(() =>
    expect(load.mock.calls.map(([call]) => call.input.threadId)).toEqual(["a", "b"]),
  );

  replies.a = "Pushed.";
  const second = [thread("a", "run-2"), thread("b", "run-1")];
  await screen.rerender(<Asking threads={second} load={load} />);
  await expect.element(output).toHaveTextContent("a:false b:false");
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(3));
});

it("moves on to other threads when one server does not answer, then gives up on it", async () => {
  using _storage = forgetAnswers();
  const load = vi.fn<Load>(async ({ input }) =>
    input.threadId === "down"
      ? AsyncResult.failure(Cause.fail("offline"))
      : AsyncResult.success("Which one do you prefer?"),
  );
  await using screen = await render(
    <Asking threads={[thread("down", "run-1"), thread("up", "run-1")]} load={load} />,
  );
  await expect.element(screen.getByRole("status")).toHaveTextContent("down:false up:true");
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(4));
});
