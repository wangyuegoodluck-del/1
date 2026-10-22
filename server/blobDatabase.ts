import type { LocalDb } from './database';

// A conditional write retries the complete mutation, so concurrent Lambda
// instances cannot silently overwrite each other's customers or purchases.
export interface BlobDatabaseStore {
  getWithMetadata(key: string, options: { type: 'json' }): Promise<{ data: LocalDb; etag: string } | null>;
  setJSON(key: string, data: LocalDb, options: { onlyIfMatch: string } | { onlyIfNew: true }): Promise<{ modified: boolean }>;
}

export async function withBlobDatabase<T>(
  store: BlobDatabaseStore,
  mutate: (db: LocalDb) => T,
  legacy: () => LocalDb = () => ({}),
): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await store.getWithMetadata('database', { type: 'json' });
    const db = current?.data || legacy();
    const before = JSON.stringify(db);
    const result = mutate(db);
    if (current && before === JSON.stringify(db)) return result;
    const written = await store.setJSON('database', db,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
    if (written.modified) return result;
  }
  throw new Error('数据正在被其他用户更新，请重试');
}
