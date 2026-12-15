// ─── Midtrans Snap Helper (Sandbox / Production) ─────────────────────────────
import { BASE_URL, authHeaders } from "./config/api.js?v=20261235";

let configPromise = null;
let snapScriptPromise = null;

/** Ambil konfigurasi Midtrans publik dari backend (/api/payment/config). */
export function getPaymentConfig() {
  if (!configPromise) {
    configPromise = fetch(`${BASE_URL}/payment/config`)
      .then((r) => r.json())
      .then((res) => (res && res.data) || { midtrans_enabled: false })
      .catch(() => ({ midtrans_enabled: false }));
  }
  return configPromise;
}

/** Muat script snap.js resmi Midtrans secara dinamis dengan data-client-key dari backend. */
export function ensureMidtransSnap(cfg) {
  if (window.snap && typeof window.snap.pay === 'function') {
    return Promise.resolve(window.snap);
  }
  if (!cfg || !cfg.midtrans_enabled || !cfg.client_key || !cfg.snap_js_url) {
    return Promise.reject(new Error('Midtrans belum dikonfigurasi di server.'));
  }
  if (!snapScriptPromise) {
    snapScriptPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-vendora-midtrans-snap]');
      if (existing) existing.remove();
      const s = document.createElement('script');
      s.src = cfg.snap_js_url;
      s.setAttribute('data-client-key', cfg.client_key);
      s.setAttribute('data-vendora-midtrans-snap', '1');
      s.onload = () => (window.snap ? resolve(window.snap) : reject(new Error('Midtrans Snap gagal dimuat.')));
      s.onerror = () => {
        snapScriptPromise = null;
        reject(new Error('Gagal memuat skrip Midtrans Snap. Periksa koneksi internet.'));
      };
      document.head.appendChild(s);
    });
  }
  return snapScriptPromise;
}

/** Sinkronkan status pembayaran langsung ke Midtrans Status API lewat backend. */
export async function syncMidtransOrder({ orderId = '', transactionId = '' } = {}) {
  const res = await fetch(`${BASE_URL}/payment/midtrans/sync`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ order_id: orderId, transaction_id: transactionId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Gagal memeriksa status Midtrans.');
  return data.data || {};
}

/**
 * Minta Snap Token ke backend untuk 1 atau beberapa transaksi, lalu buka popup Midtrans Snap.
 * Mengembalikan Promise hasil: { status: 'paid' | 'pending' | 'closed' | 'error', orderId, result }.
 */
export async function payWithMidtransSnap(transactionIds) {
  const ids = (Array.isArray(transactionIds) ? transactionIds : [transactionIds]).filter(Boolean);
  if (!ids.length) throw new Error('ID transaksi tidak ditemukan.');

  const cfg = await getPaymentConfig();
  if (!cfg.midtrans_enabled) {
    throw new Error('Midtrans belum aktif di server.');
  }

  const snapRes = await fetch(`${BASE_URL}/payment/midtrans/snap`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ transaction_ids: ids }),
  });
  const snapData = await snapRes.json().catch(() => ({}));
  if (!snapRes.ok || !snapData.data || !snapData.data.snap_token) {
    throw new Error(snapData.message || 'Gagal membuat sesi pembayaran Midtrans.');
  }

  const { snap_token: snapToken, order_id: orderId, redirect_url: redirectUrl } = snapData.data;

  let snap;
  try {
    snap = await ensureMidtransSnap(cfg);
  } catch (err) {
    // Fallback jika popup snap.js terblokir: buka halaman bayar resmi Midtrans
    if (redirectUrl) {
      window.open(redirectUrl, '_blank', 'noopener');
      return { status: 'pending', orderId, redirectUrl };
    }
    throw err;
  }

  return new Promise((resolve) => {
    snap.pay(snapToken, {
      onSuccess: async (result) => {
        try {
          const synced = await syncMidtransOrder({ orderId });
          resolve({ status: synced.classification === 'paid' ? 'paid' : 'pending', orderId, result, synced });
        } catch {
          resolve({ status: 'paid', orderId, result });
        }
      },
      onPending: async (result) => {
        try {
          const synced = await syncMidtransOrder({ orderId });
          resolve({ status: synced.classification === 'paid' ? 'paid' : 'pending', orderId, result, synced });
        } catch {
          resolve({ status: 'pending', orderId, result });
        }
      },
      onError: (result) => {
        resolve({ status: 'error', orderId, result });
      },
      onClose: async () => {
        try {
          const synced = await syncMidtransOrder({ orderId });
          if (synced.classification === 'paid') {
            resolve({ status: 'paid', orderId, synced });
            return;
          }
        } catch { /* abaikan */ }
        resolve({ status: 'closed', orderId });
      },
    });
  });
}

/**
 * Minta Snap Token ke backend untuk pembayaran sewa ruko baru / perpanjang sewa,
 * lalu buka popup Midtrans Snap dan verifikasi status bayarnya.
 */
export async function payShopRentalWithMidtrans({ amount, title = 'Sewa Ruko Vendora', shopId = '', kind = 'rent' }) {
  const cfg = await getPaymentConfig();
  if (!cfg.midtrans_enabled) {
    throw new Error('Midtrans belum aktif di server.');
  }

  const snapRes = await fetch(`${BASE_URL}/payment/midtrans/shop-snap`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ amount: Number(amount) || 0, title, shop_id: shopId, kind }),
  });
  const snapData = await snapRes.json().catch(() => ({}));
  if (!snapRes.ok || !snapData.data || !snapData.data.snap_token) {
    throw new Error(snapData.message || 'Gagal membuat transaksi pembayaran sewa Midtrans.');
  }

  const { snap_token: snapToken, order_id: orderId, redirect_url: redirectUrl } = snapData.data;

  const checkShopStatus = async () => {
    const r = await fetch(`${BASE_URL}/payment/midtrans/shop-sync`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ order_id: orderId }),
    });
    const d = await r.json().catch(() => ({}));
    return (d && d.data) || {};
  };

  let snap;
  try {
    snap = await ensureMidtransSnap(cfg);
  } catch (err) {
    if (redirectUrl) {
      window.open(redirectUrl, '_blank', 'noopener');
      return { status: 'pending', orderId, redirectUrl };
    }
    throw err;
  }

  return new Promise((resolve) => {
    snap.pay(snapToken, {
      onSuccess: async (result) => {
        try {
          const synced = await checkShopStatus();
          resolve({ status: synced.classification === 'paid' ? 'paid' : 'pending', orderId, result, synced });
        } catch {
          resolve({ status: 'paid', orderId, result });
        }
      },
      onPending: async (result) => {
        try {
          const synced = await checkShopStatus();
          resolve({ status: synced.classification === 'paid' ? 'paid' : 'pending', orderId, result, synced });
        } catch {
          resolve({ status: 'pending', orderId, result });
        }
      },
      onError: (result) => resolve({ status: 'error', orderId, result }),
      onClose: async () => {
        try {
          const synced = await checkShopStatus();
          if (synced.classification === 'paid') {
            resolve({ status: 'paid', orderId, synced });
            return;
          }
        } catch { /* abaikan */ }
        resolve({ status: 'closed', orderId });
      },
    });
  });
}
