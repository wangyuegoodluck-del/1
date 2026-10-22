import { Timestamp } from 'firebase/firestore';
import type { ContractData } from './contractGenerator';
import { apiGet, apiSet, apiPoll, deepConvertTimestamps } from './apiDataHub';

const CUSTOMER_HISTORY_SCOPE = (import.meta.env?.VITE_CUSTOMER_HISTORY_SCOPE || '').trim();
const LOCAL_CUSTOMERS_KEY = 'fairino_customer_memory_backup_v1';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  approved: boolean;
  createdAt: Timestamp;
  lastLoginAt: Timestamp;
}

export interface ContactPerson {
  name: string;
  phone: string;
  email?: string;
  position?: string;
  isDefault: boolean;
}

export interface DeliveryAddress {
  id: string;
  name: string;
  address: string;
  contactName: string;
  contactPhone: string;
  isDefault: boolean;
}

export interface CustomerWithMemory {
  id: string;
  userId: string;
  historyScope?: string;
  pendingSync?: boolean;
  name: string;
  shortName?: string;
  taxId: string;
  address: string;
  phone: string;
  bank: string;
  account: string;
  bankCode: string;
  email?: string;
  contacts: ContactPerson[];
  deliveryAddresses: DeliveryAddress[];
  purchaseHistory: PurchaseRecord[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PurchaseRecord {
  id: string;
  contractNumber: string;
  date: Timestamp;
  products: PurchasedProduct[];
  totalAmount: number;
  contractData?: ContractData;
}

export interface PurchasedProduct {
  name: string;
  quantity: number;
  unitPrice: number;
  unit: string;
}

export interface CatalogProduct {
  id: string;
  name: string;
  model?: string;
  unitPrice: number;
  unit: string;
  category?: string;
  description?: string;
  isActive: boolean;
  hasPrecisionVersion?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

function removeUndefinedFields<T extends Record<string, unknown>>(data: T): T {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined)
  ) as T;
}

function getStoredUser(): (UserProfile & { uid: string; email: string }) | null {
  const savedUser = localStorage.getItem('auth_user');
  if (!savedUser) return null;
  try {
    return JSON.parse(savedUser);
  } catch {
    return null;
  }
}

function requireStoredUser() {
  const user = getStoredUser();
  if (!user?.uid) throw new Error('User not authenticated');
  return user;
}

function canUseLocalStorage() {
  return typeof localStorage !== 'undefined';
}

function readLocalCustomers(): CustomerWithMemory[] {
  if (!canUseLocalStorage()) return [];
  try {
    const saved = localStorage.getItem(LOCAL_CUSTOMERS_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved) as unknown;
    const customers = Array.isArray(parsed) ? parsed.filter(customer => customer && typeof customer.name === 'string') : [];
    return deepConvertTimestamps(customers) as CustomerWithMemory[];
  } catch (error) {
    console.warn('读取本地历史备份失败:', error);
    return [];
  }
}

function writeLocalCustomers(customers: CustomerWithMemory[]) {
  if (!canUseLocalStorage()) return;
  try {
    localStorage.setItem(LOCAL_CUSTOMERS_KEY, JSON.stringify(customers));
  } catch (error) {
    throw new Error('本地历史备份失败，请检查浏览器存储空间：' + (error instanceof Error ? error.message : String(error)));
  }
}

function scopedCustomerFilter(base: Record<string, unknown> = {}) {
  return {
    ...base,
    ...(CUSTOMER_HISTORY_SCOPE ? { historyScope: CUSTOMER_HISTORY_SCOPE } : {}),
  };
}

function customerMatchesCurrentScope(customer: CustomerWithMemory, user: { uid: string }, isAdmin: boolean) {
  const scopeMatches = !CUSTOMER_HISTORY_SCOPE || !customer.historyScope || customer.historyScope === CUSTOMER_HISTORY_SCOPE;
  const userMatches = isAdmin || !customer.userId || customer.userId === user.uid;
  return scopeMatches && userMatches;
}

function customerIdentityKey(customer: Pick<CustomerWithMemory, 'id' | 'taxId' | 'name'>) {
  if (customer.taxId) return `tax:${normalizeCustomerKey(customer.taxId)}`;
  if (customer.name) return `name:${normalizeCustomerKey(customer.name)}`;
  return `id:${customer.id}`;
}

function mergePurchaseHistory(
  existing: PurchaseRecord[] = [],
  incoming: PurchaseRecord[] = [],
) {
  const byContract = new Map<string, PurchaseRecord>();
  [...existing, ...incoming].forEach((record) => {
    const key = record.contractNumber || record.id;
    byContract.set(key, record);
  });
  return [...byContract.values()].sort((a, b) =>
    (b.date?.toMillis?.() || 0) - (a.date?.toMillis?.() || 0)
  );
}

function mergeCustomer(existing: CustomerWithMemory, incoming: CustomerWithMemory): CustomerWithMemory {
  return {
    ...existing,
    ...incoming,
    id: existing.id || incoming.id,
    userId: existing.userId || incoming.userId,
    contacts: mergeContacts(existing.contacts, incoming.contacts),
    deliveryAddresses: mergeDeliveryAddresses(existing.deliveryAddresses, incoming.deliveryAddresses),
    purchaseHistory: mergePurchaseHistory(existing.purchaseHistory, incoming.purchaseHistory),
    createdAt: existing.createdAt || incoming.createdAt,
    updatedAt: incoming.updatedAt || existing.updatedAt,
  };
}

function mergeCustomerLists(...lists: CustomerWithMemory[][]) {
  const byKey = new Map<string, CustomerWithMemory>();
  lists.flat().forEach((customer) => {
    const key = `${customer.userId || ''}|${customer.historyScope || ''}|${customerIdentityKey(customer)}`;
    const existing = byKey.get(key);
    const incomingIsNewer = (customer.updatedAt?.toMillis?.() || 0) >= (existing?.updatedAt?.toMillis?.() || 0);
    byKey.set(key, existing ? (incomingIsNewer ? mergeCustomer(existing, customer) : mergeCustomer(customer, existing)) : customer);
  });
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

function upsertLocalCustomer(customer: CustomerWithMemory) {
  const current = readLocalCustomers();
  writeLocalCustomers(mergeCustomerLists(current, [customer]));
}

function subscribeByPolling<T>(
  fetcher: () => Promise<T>,
  callback: (value: T) => void,
  intervalMs = 10000,
  onError?: (error: unknown) => void,
) {
  let cancelled = false;
  let fetching = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const fetchOnce = async () => {
    if (fetching || cancelled) return;
    fetching = true;
    try {
      const value = await fetcher();
      if (!cancelled) callback(value);
    } catch (error) {
      console.error('API polling failed:', error);
      if (!cancelled) onError?.(error);
    } finally {
      fetching = false;
    }
  };

  fetchOnce();
  timer = setInterval(fetchOnce, intervalMs);
  if (typeof window !== 'undefined') window.addEventListener('fairino-data-changed', fetchOnce);

  return () => {
    cancelled = true;
    if (timer) clearInterval(timer);
    if (typeof window !== 'undefined') window.removeEventListener('fairino-data-changed', fetchOnce);
  };
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const user = getStoredUser();
  if (!user) return false;
  if (user.isAdmin || user.email === 'admin@fairino.com') return true;

  try {
    const profile = await apiGet('users', user.uid) as UserProfile | null;
    return profile?.isAdmin === true;
  } catch (error) {
    console.error('Error checking admin status:', error);
    return false;
  }
}

export async function createUserProfile(uid: string, email: string, displayName: string, isAdmin = false) {
  const now = Timestamp.now();
  await apiSet('users', uid, {
    uid,
    email,
    displayName,
    isAdmin,
    approved: isAdmin,
    createdAt: now,
    lastLoginAt: now,
  });
}

export function subscribeToAllUsers(callback: (users: UserProfile[]) => void) {
  return subscribeByPolling(async () => apiPoll<UserProfile>('users'), callback);
}

export async function updateUserApproval(uid: string, approved: boolean) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) throw new Error('Admin only');
  await apiSet('users', uid, {
    approved,
    updatedAt: Timestamp.now(),
  });
}

export async function updateUserAdmin(uid: string, isAdminValue: boolean) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) throw new Error('Admin only');
  await apiSet('users', uid, {
    isAdmin: isAdminValue,
    updatedAt: Timestamp.now(),
  });
}

export function subscribeToUserProfile(uid: string, callback: (profile: UserProfile | null) => void) {
  return subscribeByPolling(async () => {
    try {
      return await apiGet('users', uid) as UserProfile;
    } catch {
      return null;
    }
  }, callback);
}

async function persistCustomer(customer: CustomerWithMemory) {
  let backedUp = false;
  try {
    upsertLocalCustomer({ ...customer, pendingSync: true });
    backedUp = true;
  } catch (error) {
    console.warn('浏览器历史备份不可用，继续尝试服务器保存:', error);
  }
  try {
    await apiSet('customers', customer.id, { ...customer, pendingSync: false });
  } catch (error) {
    throw new Error((backedUp
      ? '历史已备份到此浏览器，服务器保存失败，将在下次读取时重试：'
      : '服务器保存失败，本地备份也不可用：') + (error instanceof Error ? error.message : String(error)));
  }
  try {
    upsertLocalCustomer({ ...customer, pendingSync: false });
  } catch (error) {
    console.warn('服务器已保存，本地历史备份失败:', error);
  }
  return customer.id;
}

export async function saveCustomerMemory(customer: Omit<CustomerWithMemory, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) {
  const user = requireStoredUser();
  const id = `cust_${encodeURIComponent([user.uid, CUSTOMER_HISTORY_SCOPE, normalizeCustomerKey(customer.taxId) || normalizeCustomerKey(customer.name)].join('|'))}`;
  const now = Timestamp.now();
  const customerData: CustomerWithMemory = {
    ...customer,
    pendingSync: true,
    id,
    userId: user.uid,
    ...(CUSTOMER_HISTORY_SCOPE ? { historyScope: CUSTOMER_HISTORY_SCOPE } : {}),
    createdAt: now,
    updatedAt: now,
  };

  return persistCustomer(customerData);
}

function normalizeCustomerKey(value?: string) {
  return (value || '').replace(/\s+/g, '').trim().toLowerCase();
}

function mergeContacts(
  existing: ContactPerson[] = [],
  incoming: ContactPerson[] = [],
) {
  const merged = [...existing];
  for (const contact of incoming) {
    const key = `${normalizeCustomerKey(contact.name)}|${normalizeCustomerKey(contact.phone)}`;
    const exists = merged.some(item =>
      `${normalizeCustomerKey(item.name)}|${normalizeCustomerKey(item.phone)}` === key
    );
    if (!exists && (contact.name || contact.phone)) merged.push(contact);
  }
  return merged;
}

function mergeDeliveryAddresses(
  existing: DeliveryAddress[] = [],
  incoming: DeliveryAddress[] = [],
) {
  const merged = [...existing];
  for (const address of incoming) {
    const key = `${normalizeCustomerKey(address.address)}|${normalizeCustomerKey(address.contactPhone)}`;
    const exists = merged.some(item =>
      `${normalizeCustomerKey(item.address)}|${normalizeCustomerKey(item.contactPhone)}` === key
    );
    if (!exists && address.address) merged.push(address);
  }
  return merged;
}

export async function saveOrUpdateCustomerMemory(customer: Omit<CustomerWithMemory, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) {
  const user = requireStoredUser();
  const allCustomers = await getCustomersMemory().catch(() => readLocalCustomers()
    .filter(item => customerMatchesCurrentScope(item, user, user.isAdmin)));
  const customerTaxId = normalizeCustomerKey(customer.taxId);
  const customerName = normalizeCustomerKey(customer.name);
  const existing = allCustomers.find(item => {
    const sameTaxId = customerTaxId && normalizeCustomerKey(item.taxId) === customerTaxId;
    const sameName = customerName && normalizeCustomerKey(item.name) === customerName;
    return sameTaxId || (sameName && (!customerTaxId || !item.taxId));
  });

  if (!existing) return saveCustomerMemory(customer);

  const updatedCustomer = {
    ...customer,
    id: existing.id,
    userId: existing.userId || user.uid,
    contacts: mergeContacts(existing.contacts, customer.contacts),
    deliveryAddresses: mergeDeliveryAddresses(existing.deliveryAddresses, customer.deliveryAddresses),
    purchaseHistory: mergePurchaseHistory(existing.purchaseHistory, customer.purchaseHistory),
    pendingSync: true,
    ...(CUSTOMER_HISTORY_SCOPE ? { historyScope: CUSTOMER_HISTORY_SCOPE } : {}),
    updatedAt: Timestamp.now(),
    createdAt: existing.createdAt || Timestamp.now(),
  } as CustomerWithMemory;

  return persistCustomer(updatedCustomer);
}

export async function updateCustomerMemory(customerId: string, updates: Partial<CustomerWithMemory>) {
  const customer = await getCustomerMemory(customerId);
  if (!customer) throw new Error('Customer not found');
  await persistCustomer({
    ...customer, ...updates, id: customer.id, userId: customer.userId,
    purchaseHistory: mergePurchaseHistory(customer.purchaseHistory, updates.purchaseHistory),
    updatedAt: Timestamp.now(),
  });
}

export function subscribeToCustomersMemory(callback: (customers: CustomerWithMemory[]) => void, onError?: (error: unknown) => void) {
  const user = getStoredUser();
  if (!user) {
    callback([]);
    return () => {};
  }

  return subscribeByPolling(() => getCustomersMemory(), callback, 10000, onError);
}

export async function getCustomersMemory(): Promise<CustomerWithMemory[]> {
  const user = requireStoredUser();
  const isAdmin = await isCurrentUserAdmin();
  const filters = isAdmin
    ? scopedCustomerFilter()
    : scopedCustomerFilter({ userId: user.uid });
  const localCustomers = readLocalCustomers()
    .filter(customer => customerMatchesCurrentScope(customer, user, isAdmin));
  let serverCustomers: CustomerWithMemory[] = [];
  try {
    serverCustomers = await apiPoll<CustomerWithMemory>('customers', filters);
  } catch (error) {
    if (localCustomers.length === 0) throw error;
  }
  // Restore surviving backups when an older server lost its temporary database,
  // including pre-upgrade backups that have no pendingSync flag.
  for (const customer of localCustomers.filter(customer => customer.pendingSync
    || !serverCustomers.some(server => server.id === customer.id))) {
    try {
      await apiSet('customers', customer.id, { ...customer, pendingSync: false });
      customer.pendingSync = false;
      upsertLocalCustomer(customer);
    } catch (error) {
      customer.pendingSync = true;
      console.warn('历史备份同步失败，保留待同步数据:', error);
    }
  }
  const mergedCustomers = mergeCustomerLists(serverCustomers, localCustomers);
  // Never replace another account/scope's browser backup with this filtered view.
  try {
    writeLocalCustomers(mergeCustomerLists(readLocalCustomers(), mergedCustomers));
  } catch (error) {
    console.warn('服务器历史已读取，本地备份不可用:', error);
  }
  return mergedCustomers;
}

export async function getCustomerMemory(customerId: string): Promise<CustomerWithMemory | null> {
  const customers = await getCustomersMemory();
  return customers.find(customer => customer.id === customerId) || null;
}

export async function addPurchaseRecord(customerId: string, record: Omit<PurchaseRecord, 'id'>) {
  const customer = await getCustomerMemory(customerId);
  if (!customer) throw new Error('Customer not found');
  await persistCustomer({
    ...customer,
    purchaseHistory: mergePurchaseHistory(customer.purchaseHistory, [{
      ...record, id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
    }]),
    updatedAt: Timestamp.now(),
  });
}

export async function exportContractDataCSV() {
  const user = requireStoredUser();
  const adminStatus = await isCurrentUserAdmin();
  if (!adminStatus) throw new Error('仅限管理员操作');

  const allCustomers = await getCustomersMemory();
  const rows: string[] = [];
  rows.push(['合同编号', '签订日期', '客户名称', '税号', '总金额', '产品明细', '经办人ID'].join(','));

  allCustomers.forEach(customer => {
    if (customer.purchaseHistory && customer.purchaseHistory.length > 0) {
      customer.purchaseHistory.forEach(record => {
        const productSummary = record.products.map(p => `${p.name}*${p.quantity}`).join(' | ');
        rows.push([
          `"${record.contractNumber}"`,
          `"${record.date.toDate().toISOString().split('T')[0]}"`,
          `"${customer.name}"`,
          `"${customer.taxId}"`,
          record.totalAmount,
          `"${productSummary}"`,
          `"${customer.userId || user.uid}"`,
        ].join(','));
      });
    }
  });

  if (rows.length <= 1) throw new Error('暂无可导出的合同数据');

  const csvContent = '\uFEFF' + rows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `contract_data_export_${new Date().toISOString().split('T')[0]}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function getCatalogProducts(): Promise<CatalogProduct[]> {
  return apiPoll<CatalogProduct>('products', { isActive: true });
}

export function subscribeToCatalogProducts(callback: (products: CatalogProduct[]) => void, onError?: (error: unknown) => void) {
  return subscribeByPolling(getCatalogProducts, callback, 10000, onError);
}

export async function addCatalogProduct(product: Omit<CatalogProduct, 'id' | 'createdAt' | 'updatedAt'>) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) throw new Error('Admin only');

  const productRefId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Timestamp.now();
  await apiSet('products', productRefId, {
    ...removeUndefinedFields(product),
    id: productRefId,
    createdAt: now,
    updatedAt: now,
  });
  return productRefId;
}

export async function updateCatalogProduct(productId: string, updates: Partial<CatalogProduct>) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) throw new Error('Admin only');

  await apiSet('products', productId, {
    ...removeUndefinedFields(updates),
    updatedAt: Timestamp.now(),
  });
}

export async function deleteCatalogProduct(productId: string) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) throw new Error('Admin only');
  await apiSet('products', productId, {
    isActive: false,
    updatedAt: Timestamp.now(),
  });
}

export interface ContactInfo {
  name: string;
  phone: string;
  email?: string;
  position?: string;
  company?: string;
}

export async function parseContactFromText(text: string): Promise<ContactInfo> {
  console.log('Attempting to parse contact from text:', text);
  throw new Error('Contact parsing not implemented yet');
}
