const { ipcMain } = require("electron");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
ipcMain.handle("local-subchat-tree", (event) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !frame.url.startsWith("t3code://app/"))
    return null;
  const dir = join(process.env.T3CODE_HOME, "userdata");
  const environment = readFileSync(join(dir, "environment-id"), "utf8").trim();
  const db = new DatabaseSync(join(dir, "statev2.sqlite"), { readOnly: true });
  try {
    // create_threads records an item in the parent. t3_thread_launch, the only way into another
    // project, records none: the child names its parent in launchedFrom (T3 0.1.18 and later), with
    // the parent's machine when it is another one.
    const edges = db
      .prepare(`SELECT i.thread_id AS parent, json_extract(i.payload_json,'$.targetThreadId') AS child,
        NULL AS parentEnvironment
      FROM orchestration_v2_projection_turn_items i
      JOIN orchestration_v2_projection_threads t ON i.thread_id=t.thread_id
      WHERE i.type='thread_created' AND t.deleted_at IS NULL
        AND json_extract(t.payload_json,'$.group.name') LIKE '🎛%'
      UNION
      SELECT json_extract(c.payload_json,'$.launchedFrom.threadId'), c.thread_id,
        nullif(json_extract(c.payload_json,'$.launchedFrom.environmentId'),?)
      FROM orchestration_v2_projection_threads c
      WHERE c.deleted_at IS NULL
        AND json_extract(c.payload_json,'$.group.name') LIKE '🎛%'
        AND json_extract(c.payload_json,'$.launchedFrom.threadId') IS NOT NULL`)
      .all(environment);
    return { environment, edges };
  } finally {
    db.close();
  }
});
