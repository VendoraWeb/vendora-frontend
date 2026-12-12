// ─── Pengambilan data katalog dengan timeout, validasi JSON, dan retry ──────
// Modul murni (tanpa ketergantungan DOM) agar mudah diuji lewat `node --test`.

export const DEFAULT_CATALOG_TIMEOUT_MS = 12000;
export const DEFAULT_RETRY_DELAY_MS = 800;

export class CatalogFetchError extends Error {
  constructor(message, code = 'network', status = 0) {
    super(message);
    this.name = 'CatalogFetchError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Mengambil JSON dari sebuah URL dengan batas waktu (default 12 detik).
 * Menolak respons non-JSON (mis. halaman HTML 502/504 saat cold start) dan status HTTP gagal.
 */
export async function fetchJSONWithTimeout(
  url,
  { timeoutMs = DEFAULT_CATALOG_TIMEOUT_MS, fetchImpl = globalThis.fetch, init = {} } = {},
) {
  if (typeof fetchImpl !== 'function') {
    throw new CatalogFetchError('Fungsi fetch tidak tersedia di lingkungan ini.', 'network');
  }
  const hasAbort = typeof AbortController !== 'undefined';
  const controller = hasAbort ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    if (controller) controller.abort();
  }, Math.max(1, Number(timeoutMs) || DEFAULT_CATALOG_TIMEOUT_MS));

  try {
    const reqInit = controller ? { ...init, signal: controller.signal } : init;
    let res;
    try {
      res = await fetchImpl(url, reqInit);
    } catch (err) {
      if (timedOut || (err && err.name === 'AbortError')) {
        throw new CatalogFetchError('Waktu tunggu server habis.', 'timeout');
      }
      throw new CatalogFetchError(
        (err && err.message) || 'Gagal terhubung ke server.',
        'network',
      );
    }

    let rawText = '';
    try {
      rawText = await res.text();
    } catch (err) {
      if (timedOut || (err && err.name === 'AbortError')) {
        throw new CatalogFetchError('Waktu tunggu membaca respons habis.', 'timeout');
      }
      throw new CatalogFetchError('Gagal membaca respons server.', 'network', res.status || 0);
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new CatalogFetchError(
        'Respons server tidak valid (bukan JSON).',
        'non_json',
        res.status || 0,
      );
    }

    if (!res.ok) {
      const msg = (parsed && typeof parsed === 'object' && parsed.message)
        ? String(parsed.message)
        : `Permintaan gagal dengan status HTTP ${res.status}.`;
      throw new CatalogFetchError(msg, 'http_error', res.status || 0);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

/** Menentukan apakah error layak dicoba ulang otomatis (timeout, jaringan, non-JSON, atau 5xx). */
export function isRetryableError(err) {
  if (!err) return true;
  if (err.code === 'http_error' && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
    return false;
  }
  return true;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Menjalankan fungsi asinkron dengan ulang otomatis (default 1 kali retry).
 */
export async function fetchWithRetry(
  task,
  { retries = 1, delayMs = DEFAULT_RETRY_DELAY_MS, sleepImpl = defaultSleep, onRetry } = {},
) {
  const maxAttempts = Math.max(1, 1 + Math.max(0, Number(retries) || 0));
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await task(attempt);
    } catch (err) {
      lastErr = err;
      const canRetry = attempt < maxAttempts && isRetryableError(err);
      if (!canRetry) throw err;
      if (typeof onRetry === 'function') onRetry(err, attempt);
      if (delayMs > 0) await sleepImpl(delayMs);
    }
  }
  throw lastErr;
}

/**
 * Pesan ramah pengguna untuk error pemuatan katalog (selalu disertai aksi "Coba lagi").
 */
export function catalogErrorMessage(err) {
  const code = err && err.code;
  if (code === 'non_json') {
    return {
      title: 'Server sedang bangun, coba lagi',
      body: 'Server mengembalikan respons bukan JSON (sedang memulai ulang). Klik "Coba lagi" beberapa detik lagi.',
    };
  }
  if (code === 'timeout') {
    return {
      title: 'Server sedang bangun, coba lagi',
      body: 'Permintaan katalog melewati batas waktu 12 detik. Klik "Coba lagi" untuk memuat ulang produk.',
    };
  }
  if (code === 'http_error' && err.status >= 500) {
    return {
      title: 'Server sedang bangun, coba lagi',
      body: 'Layanan sementara sibuk. Klik "Coba lagi" untuk memuat daftar produk.',
    };
  }
  return {
    title: 'Server sedang bangun, coba lagi',
    body: 'Gagal terhubung ke server. Periksa koneksi internetmu lalu klik "Coba lagi".',
  };
}
