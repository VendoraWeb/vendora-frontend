import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CatalogFetchError,
  fetchJSONWithTimeout,
  fetchWithRetry,
  isRetryableError,
  catalogErrorMessage,
} from './catalog-fetch.js';

function fakeResponse({ ok = true, status = 200, body = '{}' } = {}) {
  return {
    ok,
    status,
    async text() { return typeof body === 'string' ? body : JSON.stringify(body); },
  };
}

test('fetchJSONWithTimeout mengembalikan JSON saat respons 200 valid', async () => {
  const data = await fetchJSONWithTimeout('https://example.test/products', {
    timeoutMs: 1000,
    fetchImpl: async () => fakeResponse({ ok: true, status: 200, body: { status: 200, data: [{ id: 'p1' }] } }),
  });
  assert.equal(data.status, 200);
  assert.equal(data.data.length, 1);
  assert.equal(data.data[0].id, 'p1');
});

test('fetchJSONWithTimeout menolak respons bukan JSON (mis. HTML 504 cold start)', async () => {
  await assert.rejects(
    () => fetchJSONWithTimeout('https://example.test/products', {
      timeoutMs: 1000,
      fetchImpl: async () => fakeResponse({ ok: false, status: 504, body: '<html><body>504 Gateway Timeout</body></html>' }),
    }),
    (err) => err instanceof CatalogFetchError && err.code === 'non_json' && err.status === 504,
  );
});

test('fetchJSONWithTimeout membatalkan permintaan yang melewati batas timeout', async () => {
  const slowFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      const e = new Error('The operation was aborted.');
      e.name = 'AbortError';
      reject(e);
    });
  });

  await assert.rejects(
    () => fetchJSONWithTimeout('https://example.test/products', { timeoutMs: 30, fetchImpl: slowFetch }),
    (err) => err instanceof CatalogFetchError && err.code === 'timeout',
  );
});

test('fetchJSONWithTimeout melempar http_error dengan pesan server saat status 500', async () => {
  await assert.rejects(
    () => fetchJSONWithTimeout('https://example.test/products', {
      timeoutMs: 1000,
      fetchImpl: async () => fakeResponse({ ok: false, status: 500, body: { message: 'Database sibuk' } }),
    }),
    (err) => err instanceof CatalogFetchError && err.code === 'http_error' && err.status === 500 && err.message === 'Database sibuk',
  );
});

test('fetchWithRetry mengulang otomatis 1 kali lalu berhasil pada percobaan kedua', async () => {
  let calls = 0;
  let retryCount = 0;
  const result = await fetchWithRetry(
    async () => {
      calls += 1;
      if (calls === 1) throw new CatalogFetchError('timeout', 'timeout');
      return { ok: true };
    },
    { retries: 1, delayMs: 0, sleepImpl: async () => {}, onRetry: () => { retryCount += 1; } },
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 2);
  assert.equal(retryCount, 1);
});

test('fetchWithRetry berhenti setelah 1 kali retry jika tetap gagal', async () => {
  let calls = 0;
  await assert.rejects(
    () => fetchWithRetry(
      async () => {
        calls += 1;
        throw new CatalogFetchError('Respons bukan JSON', 'non_json', 502);
      },
      { retries: 1, delayMs: 0, sleepImpl: async () => {} },
    ),
    (err) => err instanceof CatalogFetchError && err.code === 'non_json',
  );
  assert.equal(calls, 2);
});

test('fetchWithRetry tidak mengulang error 404 klien', async () => {
  let calls = 0;
  assert.equal(isRetryableError(new CatalogFetchError('Not found', 'http_error', 404)), false);
  await assert.rejects(
    () => fetchWithRetry(
      async () => {
        calls += 1;
        throw new CatalogFetchError('Tidak ditemukan', 'http_error', 404);
      },
      { retries: 1, delayMs: 0, sleepImpl: async () => {} },
    ),
    (err) => err.status === 404,
  );
  assert.equal(calls, 1);
});

test('catalogErrorMessage memberi pesan ramah untuk timeout, non-JSON, dan error jaringan', () => {
  const mTimeout = catalogErrorMessage(new CatalogFetchError('t', 'timeout'));
  assert.match(mTimeout.title, /Server sedang bangun/i);
  assert.match(mTimeout.body, /12 detik/i);

  const mNonJson = catalogErrorMessage(new CatalogFetchError('nj', 'non_json', 504));
  assert.match(mNonJson.title, /Server sedang bangun/i);
  assert.match(mNonJson.body, /bukan JSON/i);

  const mNet = catalogErrorMessage(new CatalogFetchError('offline', 'network'));
  assert.match(mNet.title, /Server sedang bangun/i);
  assert.match(mNet.body, /Coba lagi/i);
});
