import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { setEnvironmentContext } from '@netlify/blobs';
import handler from '../netlify/functions/api';

test('Netlify handler persists customers and products through a Blobs server restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'fairino-blobs-test-'));
  let server = new BlobsServer({ directory });
  let address = await server.start();
  // @netlify/blobs' local emulator supplies ETags on list/PUT but omits
  // them on GET. Forward its own listed ETag to emulate production reads;
  // conditional PUTs still use the emulator's real version checks.
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const response = await fetch(input, init);
    const url = new URL(String(input));
    if ((!init?.method || init.method.toLowerCase() === 'get') && url.pathname.endsWith('/database') && response.status === 200 && !response.headers.has('etag')) {
      const listing = await (await fetch(new URL(url.pathname.replace(/\/database$/, ''), url), init)).json();
      const etag = listing.blobs.find((blob: { key: string }) => blob.key === 'database')?.etag;
      assert.ok(etag, 'Local emulator must provide a real persisted version');
      const headers = new Headers(response.headers);
      headers.set('etag', etag);
      return new Response(response.body, { status: response.status, headers });
    }
    return response;
  });
  const request = async (collection: string, method: string, data?: object) => {
    const endpoint = `http://127.0.0.1:${address.port}`;
    setEnvironmentContext({ siteID: 'local-test-site', token: 'local-test', edgeURL: endpoint, uncachedEdgeURL: endpoint });
    const url = `http://local-test/api/db/${collection}${collection === 'products' ? '?isActive=true' : ''}`;
    const result = await handler(new Request(url, {
      method, body: data ? JSON.stringify(data) : undefined,
      headers: { 'Content-Type': 'application/json' },
    }));
    const body = await result.text();
    assert.equal(result.status, 200, body);
    return JSON.parse(body);
  };
  try {
    const seeded = await request('products', 'GET');
    assert.equal(seeded.length, 9);
    await request('customers', 'POST', { docId: 'customer', data: { name: '重启保留', purchaseHistory: [{ id: 'r', contractNumber: 'N-1' }] } });
    await request('products', 'POST', { docId: seeded[0].id, data: { isActive: false } });
    await server.stop();
    server = new BlobsServer({ directory });
    address = await server.start();
    assert.equal((await request('customers', 'GET'))[0].name, '重启保留');
    assert.equal((await request('products', 'GET')).length, 8);
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
