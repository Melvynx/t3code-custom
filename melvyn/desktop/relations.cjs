const {ipcMain} = require('electron');
const {join} = require('node:path');
const {readFileSync} = require('node:fs');
const {DatabaseSync} = require('node:sqlite');
ipcMain.handle('local-subchat-tree', (event) => {
  const frame = event.senderFrame;
  if(!frame || frame !== event.sender.mainFrame || !frame.url.startsWith('t3code://app/')) return null;
  const dir = join(process.env.T3CODE_HOME, 'userdata');
  const environment = readFileSync(join(dir,'environment-id'),'utf8').trim();
  const db = new DatabaseSync(join(dir,'statev2.sqlite'),{readOnly:true});
  try {
    const edges=db.prepare(`SELECT i.thread_id AS parent, json_extract(i.payload_json,'$.targetThreadId') AS child
      FROM orchestration_v2_projection_turn_items i
      JOIN orchestration_v2_projection_threads t ON i.thread_id=t.thread_id
      WHERE i.type='thread_created' AND t.deleted_at IS NULL
        AND json_extract(t.payload_json,'$.group.name') LIKE '🎛%'`).all();
    return {environment,edges};
  } finally {db.close()}
});
