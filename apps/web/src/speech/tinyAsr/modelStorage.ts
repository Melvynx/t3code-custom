import { matchesTinyAsrFile, type TinyAsrFile, tinyAsrFileKey } from "./models";

// Shared by the page, which downloads the files, and the worker, which reads them.
const DATABASE_NAME = "t3code:tinyasr-models";
const STORE_NAME = "files";

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(STORE_NAME);
    });
    request.addEventListener("success", () => {
      const db = request.result;
      const forget = () => {
        database = undefined;
        db.close();
      };
      db.addEventListener("close", forget);
      db.addEventListener("versionchange", forget);
      resolve(db);
    });
    request.addEventListener("error", () => {
      database = undefined;
      reject(request.error);
    });
  }));
}

async function withStore<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A>,
): Promise<A> {
  const transaction = (await openDatabase()).transaction(STORE_NAME, mode);
  const request = use(transaction.objectStore(STORE_NAME));
  await new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
  return request.result;
}

export const listStoredTinyAsrFiles = async (): Promise<ReadonlySet<string>> =>
  new Set((await withStore("readonly", (store) => store.getAllKeys())).map(String));

export const storeTinyAsrFile = (file: TinyAsrFile, bytes: Uint8Array<ArrayBuffer>) =>
  withStore("readwrite", (store) => store.put(bytes, tinyAsrFileKey(file)));

export const deleteStoredTinyAsrFile = (key: string) =>
  withStore("readwrite", (store) => store.delete(key));

export const clearStoredTinyAsrFiles = () => withStore("readwrite", (store) => store.clear());

/** Null when the file is missing; a damaged copy is deleted, so the next download replaces it. */
export async function readStoredTinyAsrFile(
  file: TinyAsrFile,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const bytes = (await withStore("readonly", (store) => store.get(tinyAsrFileKey(file)))) as
    | Uint8Array<ArrayBuffer>
    | undefined;
  if (!bytes) return null;
  if (await matchesTinyAsrFile(file, bytes)) return bytes;
  await deleteStoredTinyAsrFile(tinyAsrFileKey(file));
  return null;
}
