import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getStore } from '@netlify/blobs';
import { withBlobDatabase } from '../../server/blobDatabase';
import { prepareProducts, writeDocument } from '../../server/database';

type ApiEvent = { path: string; httpMethod: string; body: string | null; queryStringParameters: Record<string, string>; rawUrl: string };

type LocalDoc = Record<string, unknown>;
type LocalDb = Record<string, Record<string, LocalDoc>>;

const presetUsers = [
  {
    email: 'admin@fairino.com',
    password: 'FairinoAdmin2024!',
    uid: 'admin_fairino_local_uid',
    displayName: '管理员',
    isAdmin: true,
  },
  {
    email: 'zhouqiang@fairino.com',
    password: '123456!',
    uid: 'zhouqiang_mock_uid',
    displayName: '周强',
  },
  {
    email: 'liwei@fairino.com',
    password: 'Fairino2026!',
    uid: 'liwei_preset_uid',
    displayName: '李伟',
  },
  {
    email: 'zhangmin@fairino.com',
    password: 'Fairino2026!',
    uid: 'zhangmin_preset_uid',
    displayName: '张敏',
  },
  {
    email: 'songhaorui@fairino.com',
    password: 'Fairino2026!',
    uid: 'songhaorui_preset_uid',
    displayName: '宋昊睿',
  },
];

function json(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function nowTimestamp() {
  const millis = Date.now();
  return {
    _seconds: Math.floor(millis / 1000),
    _nanoseconds: (millis % 1000) * 1_000_000,
  };
}

function getDbPath() {
  return path.join('/tmp', 'fairino-contract-db.json');
}

function readDb(): LocalDb {
  const dbPath = getDbPath();
  if (!fs.existsSync(dbPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(dbPath, 'utf8')) as LocalDb;
  } catch {
    throw new Error('旧数据库读取失败，已停止迁移以防覆盖');
  }
}

function ensureDb(db: LocalDb) {
  db.users ||= {};
  db.customers ||= {};
  for (const preset of presetUsers) {
    db.users[preset.uid] ||= {
      uid: preset.uid, email: preset.email, displayName: preset.displayName,
      isAdmin: preset.isAdmin === true, approved: true,
      createdAt: nowTimestamp(), lastLoginAt: nowTimestamp(),
    };
  }
  prepareProducts(db);
}

function normalizeFilterValue(value: unknown) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return value;
}

function matchesFilters(doc: LocalDoc, filters: Record<string, unknown>) {
  return Object.entries(filters).every(([key, value]) => doc[key] === normalizeFilterValue(value));
}

function sha256(message: string, secret: string | Buffer = '', encoding?: 'hex'): string | Buffer {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(message);
  return encoding ? hmac.digest(encoding) : hmac.digest();
}

function getTencentSignature(secretKey: string, date: string, service: string, str2sign: string): string {
  const kDate = sha256(date, `TC3${secretKey}`);
  const kService = sha256(service, kDate);
  const kSigning = sha256('tc3_request', kService);
  return sha256(str2sign, kSigning, 'hex') as string;
}

async function handleTencentProxy(body: Record<string, unknown>) {
  const secretId = process.env.VITE_TENCENT_SECRET_ID || process.env.TENCENT_SECRET_ID;
  const secretKey = process.env.VITE_TENCENT_SECRET_KEY || process.env.TENCENT_SECRET_KEY;
  if (!secretId || !secretKey) {
    return json(400, {
      error: 'ConfigurationError',
      message: '腾讯云 AI 密钥未配置。',
    });
  }

  const { service, action, version, region = 'ap-guangzhou', payload } = body;
  if (!service || !action || !version || !payload) {
    return json(400, { error: 'BadRequest', message: '腾讯云代理请求缺少必要参数。' });
  }

  const host = `${service}.tencentcloudapi.com`;
  const contentType = 'application/json; charset=utf-8';
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().split('T')[0];
  const requestPayload = JSON.stringify(payload);

  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-tc-action:${String(action).toLowerCase()}\n`;
  const signedHeaders = 'content-type;host;x-tc-action';
  const hashedRequestPayload = crypto.createHash('sha256').update(requestPayload).digest('hex');
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, hashedRequestPayload].join('\n');

  const algorithm = 'TC3-HMAC-SHA256';
  const credentialScope = `${date}/${service}/tc3_request`;
  const hashedCanonicalRequest = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const stringToSign = `${algorithm}\n${timestamp}\n${credentialScope}\n${hashedCanonicalRequest}`;
  const signature = getTencentSignature(secretKey, date, String(service), stringToSign);
  const authorization = `${algorithm} Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(`https://${host}`, {
    method: 'POST',
    headers: {
      Host: host,
      Authorization: authorization,
      'Content-Type': contentType,
      'X-TC-Action': String(action),
      'X-TC-Version': String(version),
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Region': String(region),
    },
    body: requestPayload,
  });
  const result = await response.json();
  return json(response.ok ? 200 : response.status, result.Response || result);
}

// Native Functions API supplies the full Blobs runtime context, including
// the uncached endpoint required for strong reads (the old Lambda adapter does not).
export default async function handler(request: Request) {
  const url = new URL(request.url);
  const event: ApiEvent = {
    path: url.pathname, httpMethod: request.method,
    body: ['GET', 'HEAD'].includes(request.method) ? null : await request.text(),
    queryStringParameters: Object.fromEntries(url.searchParams), rawUrl: request.url,
  };
  const result = await handleApiEvent(event);
  return new Response(result.body, { status: result.statusCode, headers: result.headers });
}

async function handleApiEvent(event: ApiEvent) {
  try {
    const route = getRoute(event);
    if (route === 'tencent-proxy' && event.httpMethod === 'POST') {
      return await handleTencentProxy(JSON.parse(event.body || '{}'));
    }
    const store = getStore({ name: 'fairino-contract-db', consistency: 'strong' });
    return await withBlobDatabase({
      getWithMetadata: async (key, options) => {
        const current = await store.getWithMetadata(key, options);
        if (!current) return null;
        if (!current.etag) throw new Error('持久存储未返回版本，已停止写入以防覆盖');
        return { data: current.data as LocalDb, etag: current.etag };
      },
      setJSON: (key, data, options) => store.setJSON(key, data, options),
    }, db => {
      ensureDb(db);
      return handleDatabaseEvent(event, db);
    }, readDb);
  } catch (error) {
    console.error('Persistent database error:', error);
    return json(503, { error: error instanceof Error ? error.message : '持久化存储暂不可用，请重试' });
  }
}

function handleDatabaseEvent(event: ApiEvent, db: LocalDb) {
  const route = getRoute(event);
  const body = event.body ? JSON.parse(event.body) as Record<string, unknown> : {};

  if (route === 'health') {
    return json(200, {
      ok: true,
      mode: 'netlify-blobs-persistent',
      time: new Date().toISOString(),
    });
  }

  if (route === 'auth/login' && event.httpMethod === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const preset = presetUsers.find(user => user.email === email && user.password === password);
    if (!preset) return json(401, { success: false, message: '账号或密码错误' });

    const existing = Object.values(db.users).find(user => user.email === email);
    db.users[preset.uid] = {
      ...existing,
      uid: preset.uid,
      email: preset.email,
      displayName: preset.displayName,
      isAdmin: preset.isAdmin === true,
      approved: true,
      createdAt: existing?.createdAt || nowTimestamp(),
      lastLoginAt: nowTimestamp(),
    };
    return json(200, { success: true, user: db.users[preset.uid], token: `local_${preset.uid}` });
  }

  if (route === 'auth/register' && event.httpMethod === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return json(400, { success: false, message: '邮箱和密码不能为空' });

    const existing = Object.values(db.users).find(user => user.email === email);
    if (existing) return json(409, { success: false, message: '该邮箱已注册，请直接登录' });

    const uid = `user_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    db.users[uid] = {
      uid,
      email,
      displayName: body.displayName || email.split('@')[0],
      isAdmin: false,
      approved: false,
      createdAt: nowTimestamp(),
      lastLoginAt: nowTimestamp(),
    };
    return json(200, { success: true, user: db.users[uid], token: `local_${uid}` });
  }

  if (route.startsWith('db/')) {
    const collection = route.split('/')[1];
    db[collection] ||= {};

    if (event.httpMethod === 'GET') {
      const { _docId, ...filters } = event.queryStringParameters || {};
      delete filters.path;
      if (_docId) {
        const doc = db[collection][_docId];
        return doc ? json(200, doc) : json(404, { error: 'Not found' });
      }
      return json(200, Object.values(db[collection]).filter(doc => matchesFilters(doc, filters)));
    }

    if (event.httpMethod === 'POST') {
      const id = String(body.docId || `${collection}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`);
      try {
        writeDocument(db, collection, id, (body.data || {}) as LocalDoc, nowTimestamp());
      } catch (error) {
        return json(409, { error: error instanceof Error ? error.message : '保存失败' });
      }
      return json(200, { success: true, id, data: db[collection][id] });
    }
  }

  return json(404, { error: 'Not found', route });
}

function getRoute(event: ApiEvent) {
  const queryRoute = event.queryStringParameters?.path;
  if (queryRoute) return String(queryRoute).replace(/^\/+/, '');

  const pathRoute = event.path
    .replace(/^\/api\/?/, '')
    .replace(/^\/\.netlify\/functions\/api\/?/, '');
  if (pathRoute && pathRoute !== event.path) return pathRoute.replace(/^\/+/, '');

  const rawUrl = event.rawUrl || '';
  const marker = '/api/';
  const markerIndex = rawUrl.indexOf(marker);
  if (markerIndex >= 0) {
    return rawUrl.slice(markerIndex + marker.length).split('?')[0].replace(/^\/+/, '');
  }

  return '';
}
