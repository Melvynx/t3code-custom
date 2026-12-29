import type { OrchestrationV2ThreadReference } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { messageSenderReference } from "../threadOrigin.ts";
import { fetchEnvironmentBoundedThreadSnapshot } from "./boundedThreadSnapshotHttp.ts";
import { fetchEnvironmentThreadHistoryPage } from "./threadHistoryHttp.ts";

const MAX_HISTORY_PAGES = 8;

/**
 * The thread whose agent created this one, or null when nothing says. Servers before 0.1.18 keep no
 * creator, so there it is the first thread whose agent wrote in this one, which takes reading the
 * conversation back to its start.
 */
export const fetchThreadCreator = Effect.fn("clientRuntime.state.fetchThreadCreator")(function* (
  input: Pick<
    Parameters<typeof fetchEnvironmentBoundedThreadSnapshot>[0],
    "prepared" | "threadId" | "signer" | "remoteAuthorization"
  >,
) {
  const snapshot = yield* fetchEnvironmentBoundedThreadSnapshot(input);
  const { launchedFrom } = snapshot.projection.thread;
  if (launchedFrom !== undefined) return launchedFrom;

  let first: { readonly at: number; readonly sender: OrchestrationV2ThreadReference } | null = null;
  const consider = (
    message: Parameters<typeof messageSenderReference>[0],
    sentAt: { readonly epochMilliseconds: number },
  ) => {
    const sender = messageSenderReference(message);
    const at = sentAt.epochMilliseconds;
    if (sender !== null && (first === null || at < first.at)) first = { at, sender };
  };
  for (const message of snapshot.projection.messages) consider(message, message.createdAt);
  let cursor = snapshot.hasMoreHistory ? snapshot.historyCursor : null;
  for (let page = 0; cursor !== null && page < MAX_HISTORY_PAGES; page += 1) {
    const older = yield* fetchEnvironmentThreadHistoryPage({
      ...input,
      cursor,
      view: "conversation",
    });
    for (const { item } of older.items)
      if (item.type === "user_message") consider(item, item.startedAt ?? item.updatedAt);
    cursor = older.hasMoreHistory ? older.nextCursor : null;
  }
  // TypeScript does not follow the assignment inside `consider`.
  return (first as { readonly sender: OrchestrationV2ThreadReference } | null)?.sender ?? null;
});
