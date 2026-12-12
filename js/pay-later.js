// ─── "Bayar nanti": simpan token pembayaran simulasi di perangkat ini ───────
// Server hanya mengirim payment_token sekali, yaitu saat checkout, dan memintanya lagi saat
// membayar. Jadi pesanan hanya bisa dibayar dari perangkat tempat pesanan dibuat.
const KEY = 'vendora_pay_tokens';

function read(storage) {
  try {
    const v = JSON.parse(storage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function write(storage, v) {
  try { storage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; }
}
function device() { try { return globalThis.localStorage; } catch { return null; } }

/** Simpan token pesanan baru; token yang sudah lewat batas waktu ikut dibersihkan. */
export function savePayTokens(transactions, storage = device(), now = Date.now()) {
  const kept = Object.fromEntries(Object.entries(read(storage)).filter(([, v]) => v && v.exp > now));
  (transactions || []).forEach((t) => {
    if (t && t.id && t.payment_token) kept[t.id] = { token: t.payment_token, exp: Date.parse(t.payment_expires_at) || now };
  });
  return write(storage, kept);
}

/**
 * Keadaan pembayaran sebuah pesanan:
 * 'none' (tidak perlu dibayar), 'ready' (bisa dibayar di sini), 'other-device', atau 'expired'.
 */
export function payState(tx, storage = device(), now = Date.now()) {
  if (!tx || tx.status !== 'pending_payment') return { state: 'none' };
  if (tx.payment_expires_at && Date.parse(tx.payment_expires_at) <= now) return { state: 'expired' };
  const saved = read(storage)[tx.id];
  return saved && saved.token ? { state: 'ready', token: saved.token } : { state: 'other-device' };
}

export function dropPayToken(id, storage = device()) {
  const all = read(storage);
  delete all[id];
  write(storage, all);
}
