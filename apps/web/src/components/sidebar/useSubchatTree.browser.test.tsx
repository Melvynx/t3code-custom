import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { type Relations } from "./subchatTree";
import { useSubchatTree } from "./useSubchatTree";

const thread = (id: string) =>
  ({
    id,
    environmentId: "env",
    group: { id: "group", name: "🎛️ Work" },
  }) as unknown as EnvironmentThreadShell;
const groups = new Map([
  ["group", { members: [thread("parent"), thread("child")], group: { name: "🎛️ Work" } }],
]);
const links = {
  environment: "env",
  edges: [{ parent: "parent", child: "child" }],
} as unknown as Relations;

function Tree({ route }: { route: string | null }) {
  const tree = useSubchatTree(groups, route, links);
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
