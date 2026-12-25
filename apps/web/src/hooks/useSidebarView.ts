import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

const SidebarView = Schema.Literals(["project", "status"]);
export type SidebarView = typeof SidebarView.Type;

/** How the one-line sidebar groups active threads: project folders or status sections. */
export function useSidebarView() {
  return useLocalStorage("t3.sidebar.view", "project", SidebarView);
}
