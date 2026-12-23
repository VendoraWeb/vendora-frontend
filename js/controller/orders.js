// ─── Halaman "Pesanan saya" (pesanan.html) ───────────────────────────────────
import { BASE_URL, getActiveSession, authHeaders } from "../config/api.js?v=20261235";
import { esc, fmtRp, fmtDateTime, shortId, TX_STATUS, normStatus, txStatusHTML } from "../ui.js?v=20261235";
import { loadCatalogData, isLegacyMockName, cartItemFor } from "./product.js?v=20261240";
import { addToCart } from "./transaction.js?v=20261238";
import { compressImage } from "./chat.js?v=20261240";
import { payState, dropPayToken } from "../pay-later.js?v=20261235";
import { orderStatusText } from "../order-status.js?v=20261235";
import { getPaymentConfig, payWithMidtransSnap, syncMidtransOrder } from "../midtrans.js?v=20261238";

let midtransEnabled = false;

const $ = (id) => document.getElementById(id);
const notify = (msg, type) => { if (window.showAlert) window.showAlert(msg, type); };

/** Kurir & resi hanya untuk pesanan yang sudah diproses penjual. */
const TRACKABLE = new Set(['paid', 'shipped', 'disputed', 'success']);
function shipInfo(status, t) {
  if (!TRACKABLE.has(status)) return '';
  const kurir = t.courier_service ? ` Kurir: <b>${esc(t.courier_service)}</b>.` : '';
  const resi = t.tracking_number && status !== 'paid' ? ` Resi: <b>${esc(t.tracking_number)}</b>.` : '';
  return kurir + resi;
}

const PAY_HINT = {
  ready: (t) => t.payment_expires_at ? `Bayar sebelum <b>${fmtDateTime(t.payment_expires_at)}</b>. Setelah itu pesanan dibatalkan otomatis.` : '',
  'other-device': () => 'Pembayaran hanya bisa dilanjutkan di perangkat dan browser tempat kamu memesan.',
  expired: () => 'Batas waktu bayar sudah habis. Pesanan akan dibatalkan otomatis.',
};
const STEPS = [
  { key: 'pending', label: 'Dipesan' },
  { key: 'paid',    label: 'Dikemas' },
  { key: 'shipped', label: 'Dikirim' },
  { key: 'success', label: 'Selesai' },
];
const STEP_INDEX = { pending: 0, paid: 1, shipped: 2, disputed: 2, success: 3 };

let orders = [];
let filter = 'all';
let query = '';
let catalog = { products: [], shops: {} };
let catalogReady = false; // katalog (nama toko & foto) menyusul; daftar pesanan tampil lebih dulu
// Ulasan milik pembeli: kunci "transaksi:produk" → ulasan (satu ulasan per produk per pesanan)
let myReviews = new Map();
const reviewKey = (txId, productId) => `${txId}:${productId}`;
const RATING_WORDS = { 1: 'Sangat buruk', 2: 'Buruk', 3: 'Cukup', 4: 'Baik', 5: 'Sangat baik' };

/** Status ulasan satu barang pada pesanan selesai: bintang yang sudah diberi, atau tombol ulasan. */
function itemReviewHTML(o, i) {
  if (o.status !== 'success' || i.legacy || !i.product_id) return '';
  const rv = myReviews.get(reviewKey(o.tx.id, i.product_id));
  if (rv) {
    return `<span class="order-item-review" aria-label="Ulasanmu: ${rv.rating} dari 5 bintang">
      <span class="rv-mini-stars" aria-hidden="true">${'★'.repeat(rv.rating)}<span>${'★'.repeat(5 - rv.rating)}</span></span>
      Ulasanmu${rv.seller_reply ? ' · dibalas penjual' : ''}</span>`;
  }
  return `<button type="button" class="order-item-review-btn" data-review-tx="${esc(o.tx.id)}" data-review-pid="${esc(i.product_id)}">
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
    Beri ulasan</button>`;
}

function enrich(t) {
  const items = (t.items || []).map(i => {
    const legacy = isLegacyMockName(i.name);
    const p = legacy ? null : catalog.products.find(x => x.id === i.product_id);
    const shop = catalog.shops[i.shop_id] || (p && catalog.shops[p.shop_id]);
    return {
      ...i,
      // nama/foto dari katalog bila produk masih ada; kalau tidak, pakai data di pesanan
      // Nama yang tersimpan saat membeli; produk contoh lama diberi label jelas
      displayName: legacy ? 'Produk contoh lama (sudah tidak dijual)' : i.name || (p && p.name) || 'Produk',
      legacy,
      // foto variasi yang dibeli (disimpan saat checkout), lalu foto katalog
      image: i.image || (p ? catalog.imageOf(p) : ''),
      shopName: (shop && shop.name) || (p && catalog.shopNameOf(p)) || '',
      shopGone: !(shop || p),
      product: p || null,
    };
  });
  // kelompokkan item per toko, seperti marketplace pada umumnya
  const groups = [];
  items.forEach(i => {
    let g = groups.find(x => x.shopName === i.shopName);
    if (!g) { g = { shopName: i.shopName, items: [] }; groups.push(g); }
    g.items.push(i);
  });
  return { tx: t, status: normStatus(t.status), items, groups };
}

function renderTabs() {
  const counts = { all: orders.length };
  orders.forEach(o => { counts[o.status] = (counts[o.status] || 0) + 1; });
  document.querySelectorAll('#order-tabs [data-status]').forEach(tab => {
    const n = counts[tab.dataset.status] || 0;
    tab.querySelector('.tab-count').textContent = n;
    tab.classList.toggle('active', tab.dataset.status === filter);
    tab.setAttribute('aria-selected', tab.dataset.status === filter);
  });
}

function renderList() {
  const list = $('orders-list');
  const q = query.trim().toLowerCase();
  const shown = orders.filter(o =>
    (filter === 'all' || o.status === filter) &&
    (!q || shortId(o.tx.id).toLowerCase().includes(q) ||
      o.items.some(i => i.displayName.toLowerCase().includes(q) || i.shopName.toLowerCase().includes(q))));

  if (!shown.length) {
    list.innerHTML = `
      <div class="orders-empty">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>
        <h3>${orders.length ? 'Tidak ada pesanan di sini' : 'Belum ada pesanan'}</h3>
        <p>${orders.length ? 'Coba tab lain atau kata kunci lain.' : 'Yuk mulai belanja dari merchant terverifikasi.'}</p>
        <a href="index.html#catalog-anchor" class="btn-ink">Belanja sekarang</a>
      </div>`;
    return;
  }

  list.innerHTML = shown.map(o => {
    const t = o.tx;
    const say = orderStatusText(t.status, t.escrow_status, 'buyer');
    const pay = payState(t).state;
    const step = STEP_INDEX[o.status];
    const canBuyAgain = o.items.some(i => i.product && i.product.stock > 0);
    return `
      <article class="order" data-id="${esc(t.id)}">
        <header class="order-top">
          <div class="order-top-left">
            <span class="order-no">${esc(shortId(t.id))}</span>
            <span class="order-date">${fmtDateTime(t.created_at)}</span>
          </div>
          ${txStatusHTML(o.status)}
        </header>

        ${o.groups.map(g => `
          <div class="order-shop">
            <div class="order-shop-head">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v8h14v-8"/></svg>
              <b>${esc(g.shopName || (catalogReady ? 'Toko tidak tersedia' : 'Memuat toko…'))}</b>
              ${g.shopName ? `<a href="index.html?shop=${encodeURIComponent(g.shopName)}" class="order-shop-link">Kunjungi toko</a>` : ''}
            </div>
            <ul class="order-items">
              ${g.items.map(i => `
                <li>
                  <span class="order-thumb"${i.image ? ` style="background-image:url('${esc(i.image)}')"` : ''} aria-hidden="true"></span>
                  <div class="order-item-text">
                    <span class="order-item-name">${esc(i.displayName)}</span>
                    ${i.variant ? `<span class="order-item-variant">Variasi: ${esc(i.variant)}</span>` : ''}
                    <span class="order-item-qty">×${i.quantity}</span>
                    ${itemReviewHTML(o, i)}
                  </div>
                  <span class="order-item-price">${fmtRp(i.price * i.quantity)}</span>
                </li>`).join('')}
            </ul>
          </div>`).join('')}

        ${o.status !== 'cancelled' ? `
        <ol class="order-track" aria-label="Status pengiriman">
          ${STEPS.map((s, i) => `<li class="${i <= step ? 'done' : ''}${i === step ? ' current' : ''}"><span>${s.label}</span></li>`).join('')}
        </ol>` : ''}
        <p class="order-say">${esc(say.text)}</p>
        <p class="order-note">
          ${PAY_HINT[pay] ? PAY_HINT[pay](t) : ''}
          ${o.status === 'shipped' && t.auto_complete_at ? ` Jika tidak ada konfirmasi atau komplain, pesanan selesai otomatis pada <b>${fmtDateTime(t.auto_complete_at)}</b>.` : ''}
          ${t.auto_completed ? ' (Diselesaikan otomatis oleh sistem.)' : ''}
          ${shipInfo(o.status, t)}
          <small class="order-tech">${esc(say.tech)}</small>
        </p>

        <footer class="order-bottom">
          <div class="order-ship">
            <span>Dikirim ke <b>${esc(t.recipient_name || 'Pembeli')}</b>${t.recipient_phone ? ` · ${esc(t.recipient_phone)}` : ''}</span>
            ${t.shipping_address ? `<small>${esc(t.shipping_address)}</small>` : ''}
          </div>
          <div class="order-sum">
            <span>Total pesanan</span>
            <b>${fmtRp(t.total_amount)}</b>
            ${t.voucher_discount ? `<small class="order-voucher">Voucher ${esc(t.voucher_code || '')} −${fmtRp(t.voucher_discount)}</small>` : ''}
            ${t.shipping_subsidy ? `<small class="order-voucher">Gratis ongkir −${fmtRp(t.shipping_subsidy)}</small>` : ''}
          </div>
          <div class="order-actions">
            ${o.status === 'pending_payment' && midtransEnabled && pay !== 'expired' ? `<button type="button" class="btn-ink btn-ink--sm" data-pay-midtrans="${esc(t.id)}">Bayar via Midtrans</button>` : ''}
            ${o.status === 'pending_payment' && midtransEnabled && t.midtrans_order_id ? `<button type="button" class="btn-line btn-line--sm" data-sync-midtrans="${esc(t.id)}">Cek status bayar</button>` : ''}
            ${!midtransEnabled && pay === 'ready' ? `<button type="button" class="btn-ink btn-ink--sm" data-pay="${esc(t.id)}">Bayar sekarang (simulasi)</button>` : ''}
            ${TRACKABLE.has(o.status) && t.tracking_history ? `<button type="button" class="btn-line btn-line--sm" data-track="${esc(t.id)}">Lacak paket</button>` : ''}
            ${o.status === 'shipped' ? `<button type="button" class="btn-ink btn-ink--sm" data-confirm-received="${esc(t.id)}">Pesanan diterima</button><button type="button" class="btn-line btn-line--sm" data-dispute="${esc(t.id)}">Ajukan komplain</button>` : ''}
            ${o.status === 'disputed' && (t.shop_id || (t.items && t.items[0] && t.items[0].shop_id)) ? `<button type="button" class="btn-ink btn-ink--sm" data-order-dispute-chat data-shop-id="${esc(t.shop_id || t.items[0].shop_id)}" data-tx-short="${esc(shortId(t.id))}">Chat Sengketa (3 Pihak)</button>` : ''}
            ${o.status === 'pending' ? `<button type="button" class="btn-line btn-line--sm" data-cancel="${esc(t.id)}">Batalkan</button>` : ''}
            ${canBuyAgain && o.status !== 'shipped' ? `<button type="button" class="btn-line btn-line--sm" data-again="${esc(t.id)}">Beli lagi</button>` : ''}
            ${o.groups[0] && o.groups[0].shopName ? `<a class="btn-line btn-line--sm" href="index.html?shop=${encodeURIComponent(o.groups[0].shopName)}">Lihat toko</a>` : ''}
          </div>
        </footer>
      </article>`;
  }).join('');
}

export async function initOrdersPage() {
  const session = getActiveSession();
  if (!session || !session.user) {
    $('orders-locked').hidden = false;
    $('orders-app').hidden = true;
    return;
  }
  if (session.user.role === 'admin') {
    window.location.replace('admin.html');
    return;
  }
  $('orders-app').hidden = false;

  // Pesanan tampil begitu /transactions selesai; katalog (/products + /shops, bisa beberapa
  // detik) hanya melengkapi nama toko & foto, jadi tidak boleh menahan daftar pesanan.
  async function reloadOrders() {
    const catalogP = loadCatalogData().catch(() => null);
    const [txRes, rvRes] = await Promise.all([
      fetch(`${BASE_URL}/transactions?mine=1`).then(r => r.json()),
      fetch(`${BASE_URL}/reviews/mine`).then(r => r.json()).catch(() => ({ data: [] })),
    ]);
    myReviews = new Map((rvRes.data || []).map(r => [reviewKey(r.transaction_id, r.product_id), r]));
    const build = () => {
      orders = (txRes.data || [])
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map(enrich);
      renderTabs();
      renderList();
    };
    build();
    catalogP.then(cat => {
      if (cat) catalog = cat;
      catalogReady = true;
      build();
    });
  }

  try {
    const cfg = await getPaymentConfig();
    midtransEnabled = Boolean(cfg && cfg.midtrans_enabled);
    await reloadOrders();
  } catch (e) {
    $('orders-list').innerHTML = `<div class="orders-empty"><h3>Gagal memuat pesanan</h3><p>Periksa koneksi lalu muat ulang halaman.</p></div>`;
    return;
  }

  // Tab dari hash (#dikirim) supaya bisa dibagikan
  const fromHash = location.hash.slice(1);
  if (fromHash && (fromHash === 'all' || TX_STATUS[fromHash])) { filter = fromHash; renderTabs(); renderList(); }

  document.querySelectorAll('#order-tabs [data-status]').forEach(tab => tab.addEventListener('click', () => {
    filter = tab.dataset.status;
    history.replaceState(null, '', filter === 'all' ? location.pathname : `#${filter}`);
    renderTabs();
    renderList();
  }));
  $('orders-search').addEventListener('input', (e) => { query = e.target.value; renderList(); });

  // Pembeli: bayar pesanan lewat Midtrans Snap / cek status / fallback simulasi
  $('orders-list').addEventListener('click', async (e) => {
    const syncBtn = e.target.closest('[data-sync-midtrans]');
    if (syncBtn && !syncBtn.disabled) {
      syncBtn.disabled = true;
      syncBtn.textContent = 'Memeriksa…';
      try {
        const res = await syncMidtransOrder({ transactionId: syncBtn.dataset.syncMidtrans });
        if (res.classification === 'paid') {
          notify('Pembayaran Midtrans terkonfirmasi! Dana diamankan di Escrow.', 'success');
        } else if (res.classification === 'cancelled') {
          notify('Pembayaran dibatalkan atau kedaluwarsa di Midtrans.', 'error');
        } else {
          notify('Pembayaran masih menunggu diselesaikan di Midtrans.', 'error');
        }
      } catch (err) {
        notify(err.message || 'Gagal memeriksa status Midtrans.', 'error');
      }
      try { await reloadOrders(); } catch { renderList(); }
      return;
    }

    const mBtn = e.target.closest('[data-pay-midtrans]');
    if (mBtn && !mBtn.disabled) {
      const txId = mBtn.dataset.payMidtrans;
      mBtn.disabled = true;
      mBtn.textContent = 'Membuka Midtrans…';
      try {
        const out = await payWithMidtransSnap([txId]);
        if (out.status === 'paid') {
          dropPayToken(txId);
          notify('Pembayaran via Midtrans berhasil! Dana diamankan di Escrow.', 'success');
        } else if (out.status === 'pending' || out.status === 'closed') {
          notify('Menunggu pembayaran di Midtrans. Klik "Cek status bayar" setelah selesai transfer.', 'success');
        } else {
          notify('Pembayaran Midtrans gagal atau dibatalkan.', 'error');
        }
      } catch (err) {
        notify(err.message || 'Gagal membuka Midtrans Snap.', 'error');
      }
      try { await reloadOrders(); } catch { renderList(); }
      return;
    }

    const btn = e.target.closest('[data-pay]');
    if (!btn || btn.disabled) return;
    const o = orders.find(x => x.tx.id === btn.dataset.pay);
    const pay = payState(o && o.tx);
    if (pay.state !== 'ready') { renderList(); return; }
    btn.disabled = true;
    btn.textContent = 'Memproses…';
    try {
      const res = await fetch(`${BASE_URL}/payment/${o.tx.id}/pay`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_token: pay.token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Pembayaran gagal. Coba lagi.');
      dropPayToken(o.tx.id);
      notify('Pembayaran simulasi berhasil. Pesanan diteruskan ke penjual.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
    try { await reloadOrders(); } catch { renderList(); }
  });

  // Pembeli: batalkan pesanan yang belum diproses penjual
  $('orders-list').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-cancel]');
    if (!act) return;
    const id = act.dataset.cancel;
    const status = 'cancelled';
    const unpaid = orders.find(x => x.tx.id === id)?.tx.status === 'pending_payment';
    if (!confirm(unpaid ? 'Batalkan pesanan ini? Pesanan belum dibayar.' : 'Batalkan pesanan ini? Dana dikembalikan dan stok dikembalikan ke penjual.')) return;
    act.disabled = true;
    try {
      const res = await fetch(`${BASE_URL}/transaction/${id}/status`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Gagal memperbarui pesanan');
      const o = orders.find(x => x.tx.id === id);
      if (o) {
        o.status = status;
        o.tx.status = status;
        if (o.tx.escrow_status === 'held') o.tx.escrow_status = 'refunded';
      }
      if (window.showAlert) window.showAlert(unpaid ? 'Pesanan dibatalkan.' : 'Pesanan dibatalkan. Dana dikembalikan ke kamu.', 'success');
      renderTabs();
      renderList();
    } catch (err) {
      act.disabled = false;
      if (window.showAlert) window.showAlert(err.message, 'error');
    }
  });

  // Form ulasan produk (pesanan selesai)
  const reviewModal = $('review-modal');
  const closeReview = () => reviewModal?.classList.remove('active');
  $('review-close')?.addEventListener('click', closeReview);
  $('review-cancel')?.addEventListener('click', closeReview);
  reviewModal?.addEventListener('click', (e) => { if (e.target === reviewModal) closeReview(); });
  reviewModal?.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeReview(); });
  reviewModal?.querySelectorAll('input[name="review-rating"]').forEach(r => r.addEventListener('change', () => {
    $('review-rating-word').textContent = RATING_WORDS[r.value] || 'Pilih bintang';
    $('review-rating-word').classList.remove('is-error');
  }));
  $('review-comment')?.addEventListener('input', (e) => { $('review-count').textContent = `${e.target.value.length}/500`; });

  $('orders-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-review-tx]');
    if (!btn) return;
    const o = orders.find(x => x.tx.id === btn.dataset.reviewTx);
    const item = o && o.items.find(i => i.product_id === btn.dataset.reviewPid);
    if (!item) return;
    $('review-form').reset();
    $('review-count').textContent = '0/500';
    $('review-rating-word').textContent = 'Pilih bintang';
    $('review-rating-word').classList.remove('is-error');
    $('review-tx-id').value = o.tx.id;
    $('review-product-id').value = item.product_id;
    $('review-product').innerHTML = `
      <span class="order-thumb"${item.image ? ` style="background-image:url('${esc(item.image)}')"` : ''} aria-hidden="true"></span>
      <span><b>${esc(item.displayName)}</b>${item.variant ? `<small>Variasi: ${esc(item.variant)}</small>` : ''}</span>`;
    reviewModal.classList.add('active');
    setTimeout(() => reviewModal.querySelector('#rv-r5')?.focus(), 150);
  });

  $('review-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const picked = reviewModal.querySelector('input[name="review-rating"]:checked');
    if (!picked) {
      $('review-rating-word').textContent = 'Pilih jumlah bintang dulu';
      $('review-rating-word').classList.add('is-error');
      return;
    }
    const submit = $('review-submit');
    submit.disabled = true;
    try {
      const res = await fetch(`${BASE_URL}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_id: $('review-tx-id').value,
          product_id: $('review-product-id').value,
          rating: Number(picked.value),
          comment: $('review-comment').value.trim(),
          images: ($('review-images').value || '').split('\n').map(s => s.trim()).filter(Boolean),
        }),
      }).then(r => r.json());
      if (res.status === 201 || res.status === 409) {
        closeReview();
        await reloadOrders();
        notify(res.status === 201 ? 'Terima kasih! Ulasanmu sudah tayang di halaman produk.' : res.message, res.status === 201 ? 'success' : 'error');
      } else {
        notify(res.message || 'Gagal mengirim ulasan.', 'error');
      }
    } catch (err) {
      notify('Gagal terhubung ke server.', 'error');
    } finally {
      submit.disabled = false;
    }
  });

  // Form komplain / retur (mendukung upload foto bukti langsung dari perangkat, maks. 5 foto)
  const disputeModal = $('dispute-modal');
  let disputeUploadedUrls = [];
  let disputeUploading = false;

  function renderDisputeEvidence() {
    const grid = $('dispute-evidence-preview');
    const statusEl = $('dispute-evidence-status');
    const pickBtn = $('dispute-evidence-pick');
    if (statusEl) {
      statusEl.textContent = disputeUploading
        ? 'Mengunggah foto bukti…'
        : `${disputeUploadedUrls.length}/5 foto · JPG, PNG, WEBP`;
    }
    if (pickBtn) pickBtn.disabled = disputeUploading || disputeUploadedUrls.length >= 5;
    if (!grid) return;
    if (!disputeUploadedUrls.length) {
      grid.hidden = true;
      grid.innerHTML = '';
      return;
    }
    grid.hidden = false;
    grid.innerHTML = disputeUploadedUrls.map((u, idx) => `
      <div class="dispute-ev-thumb">
        <img src="${esc(u)}" alt="Bukti ${idx + 1}">
        <button type="button" class="dispute-ev-rm" data-rm-ev="${idx}" aria-label="Hapus foto ${idx + 1}">&times;</button>
      </div>`).join('');
  }

  $('dispute-evidence-pick')?.addEventListener('click', () => {
    if (disputeUploading || disputeUploadedUrls.length >= 5) return;
    $('dispute-evidence-file')?.click();
  });

  $('dispute-evidence-preview')?.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm-ev]');
    if (!rm) return;
    const idx = Number(rm.dataset.rmEv);
    if (!Number.isNaN(idx)) {
      disputeUploadedUrls.splice(idx, 1);
      renderDisputeEvidence();
    }
  });

  $('dispute-evidence-file')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const remaining = Math.max(0, 5 - disputeUploadedUrls.length);
    const batch = files.slice(0, remaining);
    if (files.length > remaining) notify('Maksimal 5 foto bukti komplain.', 'error');
    if (!batch.length) return;

    const submit = $('dispute-submit');
    disputeUploading = true;
    if (submit) submit.disabled = true;
    renderDisputeEvidence();
    let failed = 0;
    try {
      for (const file of batch) {
        try {
          const dataUrl = await compressImage(file);
          const upRes = await fetch(`${BASE_URL}/media/upload`, {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ image: dataUrl }),
          }).then(r => r.json());
          if (upRes.status === 201 && upRes.data && upRes.data.path) {
            disputeUploadedUrls.push(`${BASE_URL}${upRes.data.path}`);
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
        renderDisputeEvidence();
      }
      if (failed > 0) notify(`${failed} foto gagal diunggah. Pastikan format JPG/PNG/WEBP.`, 'error');
    } finally {
      disputeUploading = false;
      if (submit) submit.disabled = false;
      renderDisputeEvidence();
    }
  });

  const closeDispute = () => disputeModal?.classList.remove('active');
  $('dispute-close')?.addEventListener('click', closeDispute);
  $('dispute-cancel')?.addEventListener('click', closeDispute);
  disputeModal?.addEventListener('click', (e) => { if (e.target === disputeModal) closeDispute(); });
  $('dispute-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (disputeUploading) {
      notify('Tunggu proses unggah foto selesai dulu.', 'error');
      return;
    }
    const submit = $('dispute-submit');
    const pasted = ($('dispute-evidence')?.value || '').split('\n').map(s => s.trim()).filter(Boolean);
    const evidence = [...new Set([...disputeUploadedUrls, ...pasted])].slice(0, 5);
    submit.disabled = true;
    try {
      const res = await fetch(`${BASE_URL}/disputes`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          transaction_id: $('dispute-tx-id').value,
          reason: $('dispute-reason').value,
          description: $('dispute-desc').value,
          evidence,
        }),
      }).then(r => r.json());
      if (res.status === 201) {
        disputeUploadedUrls = [];
        renderDisputeEvidence();
        closeDispute();
        await reloadOrders();
        notify('Komplain terkirim. Dana kamu ditahan aman sampai admin memutuskan.', 'success');
      } else {
        notify(res.message || 'Gagal mengirim komplain.', 'error');
      }
    } catch (err) {
      notify('Gagal terhubung ke server.', 'error');
    } finally {
      submit.disabled = false;
    }
  });

  // Beli lagi, Lacak Peta, & Konfirmasi Pesanan Diterima
  let leafletMap = null;
  const closeTrackModal = () => $('track-map-modal')?.classList.remove('active');
  $('track-modal-close')?.addEventListener('click', closeTrackModal);
  $('track-map-modal')?.addEventListener('click', (e) => { if (e.target.id === 'track-map-modal') closeTrackModal(); });

  $('orders-list').addEventListener('click', async (e) => {
    const trackBtn = e.target.closest('[data-track]');
    if (trackBtn) {
      const txId = trackBtn.dataset.track;
      const modal = $('track-map-modal');
      if (modal) modal.classList.add('active');
      $('track-meta-box').innerHTML = '<span>Memuat data kurir & peta…</span>';
      $('track-history-list').innerHTML = '';
      try {
        const res = await fetch(`${BASE_URL}/transaction/${encodeURIComponent(txId)}/track`, {}).then(r => r.json());
        const d = res.data || {};
        $('track-meta-box').innerHTML = `
          <div><small style="color:var(--mute);display:block;">Kurir Ekspedisi</small><b>${esc(d.courier_service || 'JNE Reguler')}</b></div>
          <div><small style="color:var(--mute);display:block;">Nomor Resi</small><b style="font-family:monospace;">${esc(d.tracking_number || '-')}</b></div>
          <div><small style="color:var(--mute);display:block;">Posisi Paket Saat Ini</small><b>${esc(d.current_location?.label || 'Gudang Penjual')}</b></div>
        `;
        const hist = d.tracking_history || [];
        $('track-history-list').innerHTML = hist.slice().reverse().map((ev, idx) => `
          <li style="display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:8px;background:${idx === 0 ? 'rgba(16,185,129,0.09)' : 'transparent'};border-left:3px solid ${idx === 0 ? '#10B981' : '#D1D5DB'};">
            <div style="flex:1;">
              <div style="font-weight:700;font-size:13px;">${esc(ev.title)}</div>
              <div style="font-size:12px;color:var(--mute);margin-top:2px;">${esc(ev.description)}</div>
              <div style="font-size:11px;color:var(--mute);margin-top:3px;">${esc(ev.city || '')} · ${fmtDateTime(ev.timestamp)}</div>
            </div>
          </li>
        `).join('');

        // Render Leaflet Map
        if (window.L && d.route_origin && d.route_destination) {
          setTimeout(() => {
            const mapEl = $('order-leaflet-map');
            if (!mapEl) return;
            if (leafletMap) { leafletMap.remove(); leafletMap = null; }
            const orig = [d.route_origin.lat, d.route_origin.lng];
            const dest = [d.route_destination.lat, d.route_destination.lng];
            const curr = d.current_location ? [d.current_location.lat, d.current_location.lng] : orig;
            leafletMap = window.L.map('order-leaflet-map').fitBounds([orig, dest], { padding: [35, 35] });
            window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
              attribution: '&copy; OpenStreetMap'
            }).addTo(leafletMap);
            window.L.polyline([orig, curr, dest], { color: '#111827', weight: 3, dashArray: '6, 6' }).addTo(leafletMap);
            window.L.marker(orig).addTo(leafletMap).bindPopup(`<b>Asal Ruko:</b><br>${esc(d.route_origin.label)}`);
            window.L.marker(dest).addTo(leafletMap).bindPopup(`<b>Tujuan Pembeli:</b><br>${esc(d.route_destination.label)}`);
            window.L.circleMarker(curr, { radius: 9, color: '#059669', fillColor: '#10B981', fillOpacity: 0.9 })
              .addTo(leafletMap)
              .bindPopup(`<b>Posisi Kurir (${esc(d.courier_code || 'JNE')}):</b><br>${esc(d.current_location?.label || '')}`)
              .openPopup();
          }, 120);
        }
      } catch (err) {
        $('track-meta-box').innerHTML = '<span>Gagal memuat informasi pelacakan.</span>';
      }
      return;
    }

    const confirmBtn = e.target.closest('[data-confirm-received]');
    if (confirmBtn) {
      const txId = confirmBtn.dataset.confirmReceived;
      if (!confirm('Pesanan sudah kamu terima dengan baik? Dana akan diteruskan ke penjual dan pesanan tidak bisa dikomplain lagi.')) return;
      confirmBtn.disabled = true;
      try {
        const res = await fetch(`${BASE_URL}/transaction/${encodeURIComponent(txId)}/confirm-received`, { method: 'POST' }).then(r => r.json());
        if (res.status === 200) {
          notify('Terima kasih! Pesanan selesai dan dana diteruskan ke penjual.', 'success');
          await reloadOrders();
        } else {
          notify(res.message || 'Gagal mengonfirmasi pesanan.', 'error');
          confirmBtn.disabled = false;
        }
      } catch (err) {
        notify('Gagal terhubung ke server.', 'error');
        confirmBtn.disabled = false;
      }
      return;
    }

    const disputeChatBtn = e.target.closest('[data-order-dispute-chat]');
    if (disputeChatBtn && window.openDisputeChat) {
      const txShort = disputeChatBtn.dataset.txShort || '';
      window.openDisputeChat({
        shopId: disputeChatBtn.dataset.shopId,
        buyerId: session.user.id,
        title: `Mediasi Sengketa #${txShort}`,
        orderCtx: {
          type: 'order',
          ref_id: txShort,
          title: `Pesanan Sengketa #${txShort}`,
          meta: 'Status: Dalam Mediasi 3 Pihak',
          link: 'pesanan.html',
        },
      });
      return;
    }

    const disputeBtn = e.target.closest('[data-dispute]');
    if (disputeBtn) {
      $('dispute-form').reset();
      $('dispute-tx-id').value = disputeBtn.dataset.dispute;
      disputeUploadedUrls = [];
      renderDisputeEvidence();
      $('dispute-modal').classList.add('active');
      return;
    }

    const btn = e.target.closest('[data-again]');
    if (!btn) return;
    const o = orders.find(x => x.tx.id === btn.dataset.again);
    if (!o) return;
    let added = 0;
    o.items.forEach(i => {
      if (!i.product || i.product.stock <= 0) return;
      const labels = String(i.variant || '').split(',').map(x => x.trim()).filter(Boolean);
      const sel = {};
      (i.product.options || []).forEach((g, gi) => {
        const hit = g.values.find(v => v.label === labels[gi]);
        if (hit) sel[g.name] = hit.label;
      });
      const complete = (i.product.options || []).every(g => sel[g.name]);
      if (!complete) return;
      const ok = addToCart(cartItemFor(i.product, sel), i.quantity);
      if (ok) added += 1;
    });
    if (added) window.location.href = 'index.html?cart=1';
  });
}
