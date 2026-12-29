import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadConnectionStatus } from "@t3tools/client-runtime/state/models";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";

/** By a sub-chat's key, the key of the thread that created it, or null when its server can't say. */
const Creators = Schema.Record(Schema.String, Schema.NullOr(Schema.String));
export type SubchatCreators = typeof Creators.Type;
const NO_CREATORS: SubchatCreators = {};
const MAX_STORED_CREATORS = 500;
const MAX_ATTEMPTS = 3;

type LoadCreator = (
  value: { readonly environmentId: EnvironmentId; readonly input: { readonly threadId: ThreadId } },
  call: { readonly signal: AbortSignal },
) => Promise<AtomCommandResult<ScopedThreadRef | null, unknown>>;

/**
 * Who created the sub-chats of other machines, whose database the desktop app can't open. Reads
 * each one from its server once, one at a time, and remembers it: a creator never changes.
 * `localEnvironment` is null while this machine's own links are unknown, and nothing is read.
 */
export function useSubchatCreators(
  threads: readonly EnvironmentThreadShell[],
  localEnvironment: string | null,
  loadCreator: LoadCreator,
): SubchatCreators {
  const [creators, setCreators] = useLocalStorage(
    "t3.sidebar.subchatCreators",
    NO_CREATORS,
    Creators,
  );
  const [attempts, setAttempts] = useState<ReadonlyMap<string, number>>(() => new Map());

  let next: { key: string; thread: EnvironmentThreadShell; tries: number } | null = null;
  for (const thread of localEnvironment === null ? [] : threads) {
    if (
      thread.environmentId === localEnvironment ||
      thread.source.createdBy !== "agent" ||
      !thread.group?.name.startsWith("🎛") ||
      // Its creator writes the first message, which starts the first run.
      thread.latestRun === null ||
      resolveThreadConnectionStatus(thread) !== null
    )
      continue;
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const tries = attempts.get(key) ?? 0;
    if (
      creators[key] === undefined &&
      tries < MAX_ATTEMPTS &&
      (next === null || tries < next.tries)
    )
      next = { key, thread, tries };
  }

  const key = next?.key ?? null;
  const environmentId = next?.thread.environmentId ?? null;
  const threadId = next?.thread.id ?? null;
  const tries = next?.tries ?? 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the creator of one sub-chat from its server, then the next
  useEffect(() => {
    if (key === null || environmentId === null || threadId === null) return;
    const controller = new AbortController();
    void loadCreator({ environmentId, input: { threadId } }, { signal: controller.signal }).then(
      (result) => {
        if (controller.signal.aborted) return;
        // Counts a success too, so an entry the storage dropped is not read again and again.
        setAttempts((current) =>
          new Map(current).set(key, result._tag === "Success" ? MAX_ATTEMPTS : tries + 1),
        );
        if (result._tag === "Success") {
          const creator = result.value === null ? null : scopedThreadKey(result.value);
          setCreators((current) => ({
            ...Object.fromEntries(Object.entries(current).slice(1 - MAX_STORED_CREATORS)),
            [key]: creator,
          }));
        }
      },
    );
    return () => controller.abort();
  }, [key, environmentId, threadId, tries, loadCreator, setCreators]);

  return creators;
}
