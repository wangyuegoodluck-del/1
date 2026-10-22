import { DEFAULT_PRODUCT_CATALOG } from '../src/services/defaultProducts';

export type LocalDoc = Record<string, unknown>;
export type LocalDb = Record<string, Record<string, LocalDoc>>;

export function timestampMillis(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  const ts = value as Record<string, number>;
  return ((ts.seconds ?? ts._seconds) || 0) * 1000 + ((ts.nanoseconds ?? ts._nanoseconds) || 0) / 1e6;
}

function normalize(value: unknown) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

export function productIdentity(product: LocalDoc) {
  return `${normalize(product.name)}|${normalize(product.model)}`;
}

export function mergeRecords(existing: unknown, incoming: unknown): LocalDoc[] {
  const records = new Map<string, LocalDoc>();
  for (const record of [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    const key = normalize(record.contractNumber) || String(record.id);
    records.set(key, record);
  }
  return [...records.values()];
}

// Keep duplicate records recoverable, but expose only the newest active version.
export function prepareProducts(db: LocalDb) {
  db.products ||= {};
  if (Object.keys(db.products).length === 0) {
    const now = { _seconds: Math.floor(Date.now() / 1000), _nanoseconds: 0 };
    for (const product of DEFAULT_PRODUCT_CATALOG) {
      const id = `default_${product.model}`;
      db.products[id] = { ...product, id, isActive: true, createdAt: now, updatedAt: now };
    }
  }
  const groups = new Map<string, LocalDoc[]>();
  for (const [id, product] of Object.entries(db.products)) {
    product.id ||= id;
    product.isActive ??= true;
    if (product.isActive === false) continue;
    const key = productIdentity(product);
    groups.set(key, [...(groups.get(key) || []), product]);
  }
  for (const products of groups.values()) {
    products.sort((a, b) => timestampMillis(b.updatedAt) - timestampMillis(a.updatedAt)
      || timestampMillis(b.createdAt) - timestampMillis(a.createdAt)
      || String(a.id).localeCompare(String(b.id)));
    for (const duplicate of products.slice(1)) {
      duplicate.isActive = false;
      duplicate.duplicateOf = products[0].id;
    }
  }
}

export function writeDocument(db: LocalDb, collection: string, id: string, incoming: LocalDoc, now: unknown) {
  db[collection] ||= {};
  if (collection === 'products') {
    // Reject collisions on create AND rename, including concurrent default imports.
    const candidate = { ...db.products[id], ...incoming };
    const duplicate = Object.values(db.products).find(product => product.id !== id
      && product.isActive !== false && productIdentity(product) === productIdentity(candidate));
    if (candidate.isActive !== false && duplicate) {
      throw new Error('相同名称和型号的产品已存在，请编辑已有产品');
    }
  }
  const existing = db[collection][id] || {};
  const data = {
    ...existing, ...incoming, id,
    ...(collection === 'customers' ? { purchaseHistory: mergeRecords(existing.purchaseHistory, incoming.purchaseHistory) } : {}),
    createdAt: existing.createdAt || incoming.createdAt || now,
    updatedAt: now,
  };
  db[collection][id] = data;
  return data;
}
