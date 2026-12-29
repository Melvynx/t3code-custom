import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { PrimaryConnectionTarget, type PreparedConnection } from "../connection/model.ts";
import * as RpcHttp from "../rpc/http.ts";
import { fetchThreadCreator } from "./threadCreator.ts";

const THREAD_ID = ThreadId.make("sub-chat");
const TARGET = new PrimaryConnectionTarget({
  environmentId: EnvironmentId.make("vps"),
  label: "VPS",
  httpBaseUrl: "https://vps.example.test",
  wsBaseUrl: "wss://vps.example.test",
});
const PREPARED: PreparedConnection = {
  environmentId: TARGET.environmentId,
  label: TARGET.label,
  httpBaseUrl: TARGET.httpBaseUrl,
  socketUrl: TARGET.wsBaseUrl,
  httpAuthorization: null,
  target: TARGET,
};
const at = (minute: number) => `2026-12-28T10:${String(minute).padStart(2, "0")}:00.000Z`;

type Sender = {
  senderThreadId?: string;
  linkedSender?: { environmentId: string; threadId: string; title: string };
};
const message = (minute: number, sender: Sender = {}) => ({
  createdBy: "agent",
  creationSource: "mcp",
  id: `message-${minute}`,
  threadId: String(THREAD_ID),
  runId: null,
  nodeId: null,
  role: "user",
  text: "Go",
  attachments: [],
  streaming: false,
  createdAt: at(minute),
  updatedAt: at(minute),
  ...sender,
});
const historyItem = (minute: number, sender: Sender = {}) => ({
  position: minute,
  visibility: "local",
  sourceThreadId: String(THREAD_ID),
  sourceItemId: `item-${minute}`,
  item: {
    id: `item-${minute}`,
    type: "user_message",
    threadId: String(THREAD_ID),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: minute,
    status: "completed",
    title: null,
    createdBy: "agent",
    creationSource: "mcp",
    messageId: `message-${minute}`,
    inputIntent: "turn_start",
    text: "Go",
    attachments: [],
    startedAt: at(minute),
    completedAt: at(minute),
    updatedAt: at(minute),
    ...sender,
  },
});
const snapshot = (input: { launchedFrom?: object; messages?: object[]; cursor?: string }) => ({
  snapshotSequence: 9,
  eventLogId: "log",
  projection: {
    thread: {
      createdBy: "agent",
      creationSource: "mcp",
      id: String(THREAD_ID),
      projectId: "project-1",
      title: "Sub-chat",
      providerInstanceId: "codex",
      modelSelection: { instanceId: "codex", model: "gpt-5" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeProviderThreadId: null,
      lineage: {
        parentThreadId: null,
        relationshipToParent: null,
        rootThreadId: String(THREAD_ID),
      },
      forkedFrom: null,
      createdAt: at(0),
      updatedAt: at(0),
      archivedAt: null,
      deletedAt: null,
      settledOverride: null,
      settledAt: null,
      ...(input.launchedFrom ? { launchedFrom: input.launchedFrom } : {}),
    },
    runs: [],
    attempts: [],
    nodes: [],
    subagents: [],
    providerSessions: [],
    providerThreads: [],
    providerTurns: [],
    runtimeRequests: [],
    messages: input.messages ?? [],
    plans: [],
    turnItems: [],
    checkpointScopes: [],
    checkpoints: [],
    contextHandoffs: [],
    contextTransfers: [],
    visibleTurnItems: [],
    updatedAt: at(0),
  },
  historyCursor: input.cursor ?? null,
  hasMoreHistory: input.cursor !== undefined,
  latestLocalTurnOrdinal: null,
});

const creatorFrom = (bodies: { bounded: object; pages?: Record<string, object> }) => {
  const views: Array<string | null> = [];
  const fetchFn = ((input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/bounded")) return Promise.resolve(Response.json(bodies.bounded));
    views.push(url.searchParams.get("view"));
    return Promise.resolve(Response.json(bodies.pages![url.searchParams.get("cursor")!]));
  }) satisfies typeof fetch;
  return fetchThreadCreator({
    prepared: PREPARED,
    threadId: THREAD_ID,
    signer: Option.none(),
  }).pipe(
    Effect.map((creator) => ({ creator, views })),
    Effect.provide(RpcHttp.layerRemoteHttpClient(fetchFn)),
  );
};

describe("fetchThreadCreator", () => {
  it.effect("takes the creator the server recorded, without reading the conversation", () =>
    Effect.gen(function* () {
      const { creator, views } = yield* creatorFrom({
        bounded: snapshot({
          launchedFrom: { environmentId: "mac", threadId: "main", title: "Main" },
          messages: [message(5, { senderThreadId: "someone-else" })],
          cursor: "older",
        }),
      });
      expect(creator).toMatchObject({ environmentId: "mac", threadId: "main" });
      expect(views).toEqual([]);
    }),
  );

  it.effect("reads an older server's conversation back to the first thread that wrote in it", () =>
    Effect.gen(function* () {
      const { creator, views } = yield* creatorFrom({
        bounded: snapshot({
          messages: [message(30, { senderThreadId: "a sibling, later" })],
          cursor: "page-1",
        }),
        pages: {
          "page-1": {
            snapshotSequence: 9,
            items: [historyItem(20, { senderThreadId: "another one" })],
            nextCursor: "page-2",
            hasMoreHistory: true,
          },
          "page-2": {
            snapshotSequence: 9,
            // The launch itself names nobody on these servers; the follow-up does.
            items: [
              historyItem(1),
              historyItem(2, {
                linkedSender: { environmentId: "mac", threadId: "main", title: "Main" },
              }),
            ],
            nextCursor: null,
            hasMoreHistory: false,
          },
        },
      });
      expect(creator).toMatchObject({ environmentId: "mac", threadId: "main" });
      expect(views).toEqual(["conversation", "conversation"]);
    }),
  );

  it.effect("answers null when no thread wrote in it", () =>
    Effect.gen(function* () {
      const { creator } = yield* creatorFrom({ bounded: snapshot({ messages: [message(1)] }) });
      expect(creator).toBeNull();
    }),
  );
});
