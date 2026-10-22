import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareProducts, writeDocument, type LocalDb } from '../server/database';
import { withBlobDatabase, type BlobDatabaseStore } from '../server/blobDatabase';

test('legacy products are deduplicated by normalized name/model, keeping latest edits and recoverable originals', () => {
  const db: LocalDb = { products: {
    old: { name: 'FR5 机器人', model: 'ＦＲ５', unitPrice: 100, updatedAt: { seconds: 1 } },
    edited: { name: 'fr5机器人', model: 'fr5', unitPrice: 200, updatedAt: { _seconds: 2 } },
    other: { name: 'FR5 机器人', model: 'other', unitPrice: 300 },
  } };
  prepareProducts(db);
  assert.equal(db.products.old.isActive, false);
  assert.equal(db.products.old.duplicateOf, 'edited');
  assert.equal(db.products.old.unitPrice, 100);
  assert.equal(db.products.edited.unitPrice, 200);
  assert.notEqual(db.products.other.isActive, false);
  const snapshot = JSON.stringify(db);
  prepareProducts(db);
  assert.equal(JSON.stringify(db), snapshot);
});

test('default catalog seeds once and never resurrects deletions, even when all products are inactive', () => {
  const db: LocalDb = {};
  prepareProducts(db);
  assert.equal(Object.keys(db.products).length, 9);
  for (const product of Object.values(db.products)) product.isActive = false;
  prepareProducts(db);
  assert.equal(Object.values(db.products).filter(p => p.isActive).length, 0);
  assert.equal(Object.keys(db.products).length, 9);
});

test('duplicate additions and renames are rejected without overwriting prices', () => {
  const db: LocalDb = { products: {} };
  writeDocument(db, 'products', 'one', { name: '机器人', model: 'M', isActive: true, unitPrice: 100 }, {});
  assert.throws(() => writeDocument(db, 'products', 'two', { name: ' 机器人 ', model: 'm', isActive: true, unitPrice: 200 }, {}), /已存在/);
  writeDocument(db, 'products', 'two', { name: '其他', model: 'M', isActive: true }, {});
  assert.throws(() => writeDocument(db, 'products', 'two', { name: '机器人' }, {}), /已存在/);
  assert.equal(db.products.one.unitPrice, 100);
  assert.equal(db.products.two.name, '其他');
});

test('customer profile updates and stale purchase writes cannot erase other contracts', () => {
  const db: LocalDb = {};
  writeDocument(db, 'customers', 'one', { name: '客户', purchaseHistory: [{ id: 'a', contractNumber: 'A', totalAmount: 1 }] }, {});
  writeDocument(db, 'customers', 'one', { purchaseHistory: [] }, {});
  writeDocument(db, 'customers', 'one', { purchaseHistory: [{ id: 'b', contractNumber: 'B' }] }, {});
  writeDocument(db, 'customers', 'one', { purchaseHistory: [{ id: 'c', contractNumber: 'A', totalAmount: 2 }] }, {});
  assert.deepEqual(db.customers.one.purchaseHistory, [
    { id: 'c', contractNumber: 'A', totalAmount: 2 }, { id: 'b', contractNumber: 'B' },
  ]);
});

class MemoryBlobStore implements BlobDatabaseStore {
  db: LocalDb | null = null;
  version = 0;
  async getWithMetadata() {
    return this.db ? { data: structuredClone(this.db), etag: String(this.version) } : null;
  }
  async setJSON(_key: string, db: LocalDb, options: { onlyIfMatch: string } | { onlyIfNew: true }) {
    if (('onlyIfNew' in options && this.db) || ('onlyIfMatch' in options && options.onlyIfMatch !== String(this.version))) return { modified: false };
    this.db = structuredClone(db);
    this.version++;
    return { modified: true };
  }
}

test('concurrent Netlify instances retry conditional writes and retain both contracts', async () => {
  const store = new MemoryBlobStore();
  await Promise.all(['A', 'B', 'C'].map(contractNumber => withBlobDatabase(store, db => {
    writeDocument(db, 'customers', 'customer', { purchaseHistory: [{ contractNumber }] }, {});
  })));
  assert.deepEqual((store.db!.customers.customer.purchaseHistory as { contractNumber: string }[]).map(r => r.contractNumber).sort(), ['A','B','C']);
});

test('a new function instance reads durable data rather than its empty temp directory', async () => {
  const store = new MemoryBlobStore();
  await withBlobDatabase(store, db => { db.customers = { old: { name: '旧数据' } }; });
  const restored = await withBlobDatabase(store, db => db.customers.old.name, () => { throw Error('Must not read temp once durable data exists'); });
  assert.equal(restored, '旧数据');
});

test('persistent storage failures and retry exhaustion are visible to callers', async () => {
  await assert.rejects(withBlobDatabase({
    getWithMetadata: async () => { throw Error('storage unavailable'); },
    setJSON: async () => ({ modified: false }),
  }, () => null), /storage unavailable/);
  await assert.rejects(withBlobDatabase({
    getWithMetadata: async () => null,
    setJSON: async () => ({ modified: false }),
  }, () => null), /请重试/);
});
