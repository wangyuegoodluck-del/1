import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Timestamp } from 'firebase/firestore';
import { saveOrUpdateCustomerMemory, getCustomersMemory, getCustomerMemory, type CustomerWithMemory } from '../src/services/userService';
import { apiGet } from '../src/services/apiDataHub';
import { writeDocument, type LocalDb } from '../server/database';

const fixture = {
  name: '测试客户', taxId: 'TAX-1', address: '测试地址', phone: '', bank: '', account: '', bankCode: '',
  contacts: [], deliveryAddresses: [], purchaseHistory: [],
};
function setup(t: TestContext) {
  const storage = new Map<string,string>();
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) || null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } });
  const db: LocalDb = { customers: {}, users: {} };
  let offline = false;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    if (offline) throw Error('offline');
    const path = new URL(String(url), 'http://test');
    const collection = path.pathname.split('/').at(-1)!;
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      writeDocument(db, collection, body.docId, body.data, Timestamp.now().toJSON());
      return Response.json({ success: true, id: body.docId });
    }
    const id = path.searchParams.get('_docId');
    if (id) return Response.json(db[collection]?.[id] || {}, { status: db[collection]?.[id] ? 200 : 404 });
    return Response.json(Object.values(db[collection] || {}).filter(doc => [...path.searchParams].every(([key,value]) => String(doc[key]) === value)));
  });
  return { db, storage, setOffline: (value: boolean) => { offline = value; }, login: (uid: string) => storage.set('auth_user', JSON.stringify({ uid, email: uid+'@test', isAdmin: true })) };
}

test('full sales/loan snapshots survive save, reload and recall; repeated generation replaces the same contract', async t => {
  const { db, login } = setup(t);
  login('admin');
  const record = { id: 'r1', contractNumber: 'LOAN-1', date: Timestamp.now(), products: [], totalAmount: 123,
    contractData: { contractType: 'loan', warrantyMonths: 12 } };
  const customer = { ...fixture, purchaseHistory: [record] } as unknown as Omit<CustomerWithMemory,'id'|'userId'|'createdAt'|'updatedAt'>;
  const id = await saveOrUpdateCustomerMemory(customer);
  await saveOrUpdateCustomerMemory({ ...customer, purchaseHistory: [{ ...customer.purchaseHistory[0], id: 'r2', totalAmount: 456 }] });
  assert.equal(Object.keys(db.customers).length, 1);
  const restored = await getCustomerMemory(id);
  assert.equal(restored!.purchaseHistory.length, 1);
  assert.equal(restored!.purchaseHistory[0].totalAmount, 456);
  assert.equal(restored!.purchaseHistory[0].contractData!.contractType, 'loan');
  assert.ok(restored!.purchaseHistory[0].date.toMillis() > 0);
});

test('offline writes report pending backup and sync on reconnection without losing the purchase', async t => {
  const { db, login, setOffline } = setup(t);
  login('admin');
  setOffline(true);
  await assert.rejects(saveOrUpdateCustomerMemory({ ...fixture, purchaseHistory: [{ id: 'r1', contractNumber: 'A', date: Timestamp.now(), products: [], totalAmount: 22 }] }), /已备份/);
  assert.equal(Object.keys(db.customers).length, 0);
  assert.equal((await getCustomersMemory())[0].pendingSync, true);
  setOffline(false);
  const customers = await getCustomersMemory();
  assert.equal(customers[0].pendingSync, false);
  assert.equal(customers[0].purchaseHistory[0].totalAmount, 22);
  assert.equal(Object.keys(db.customers).length, 1);
});

test('switching accounts does not delete the other account browser backup', async t => {
  const { login, setOffline, storage } = setup(t);
  login('one'); await saveOrUpdateCustomerMemory(fixture);
  login('two'); await saveOrUpdateCustomerMemory({ ...fixture, taxId: 'TAX-2' });
  // Use non-admin identities when exercising filtering.
  storage.set('auth_user', JSON.stringify({ uid: 'two', email:'two@test' }));
  setOffline(true);
  await getCustomersMemory();
  const backup = JSON.parse(storage.get('fairino_customer_memory_backup_v1')!);
  assert.equal(new Set(backup.map((customer: CustomerWithMemory) => customer.userId)).size, 2);
});

test('API fallback handles an HTML SPA response instead of treating it as JSON', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => ++calls === 1
    ? new Response('<html>SPA</html>', { headers: { 'Content-Type': 'text/html' } })
    : Response.json([{ id: 'found' }]));
  assert.deepEqual(await apiGet('customers'), [{ id: 'found' }]);
  assert.equal(calls, 2);
});

test('pre-upgrade browser history is restored when a temporary server database was lost', async t => {
  const { db, login, storage } = setup(t);
  login('admin');
  storage.set('fairino_customer_memory_backup_v1', JSON.stringify([{
    ...fixture, id: 'legacy', userId: 'admin', createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    purchaseHistory: [{ id: 'old', contractNumber: 'OLD', date: Timestamp.now(), products: [], totalAmount: 88 }],
  }]));
  const customers = await getCustomersMemory();
  assert.equal(customers[0].purchaseHistory[0].contractNumber, 'OLD');
  assert.equal((db.customers.legacy.purchaseHistory as { totalAmount: number }[])[0].totalAmount, 88);
});

test('a full browser storage does not prevent saving to the server', async t => {
  const { db, login } = setup(t);
  login('admin');
  t.mock.method(globalThis.localStorage, 'setItem', () => { throw Error('QuotaExceededError'); });
  const id = await saveOrUpdateCustomerMemory(fixture);
  assert.equal(db.customers[id].name, fixture.name);
  assert.equal((await getCustomersMemory())[0].name, fixture.name);
});
