import { BASE_URL, getActiveSession } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";
import { addToCart, updateCartUI, buyNow } from "./transaction.js?v=20261238";
import { CATEGORIES, CATEGORY_BY_KEY, categoryOf, categoryLabel, matchesSub, SEARCH_SYNONYMS } from "../categories.js?v=20261235";
import { loadSocialState, heartButtonHTML, toggleWishlist } from "./wishlist.js?v=20261235";
import { fetchJSONWithTimeout, fetchWithRetry, catalogErrorMessage, DEFAULT_CATALOG_TIMEOUT_MS } from "../catalog-fetch.js?v=20261235";

// ─── Alert helper ──────────────────────────────────────────────────────────
function showAlert(message, type) {
  if (window.showAlert) { window.showAlert(message, type); return; }
  const container = document.getElementById('alert-container');
  if (!container) return;
  const div = document.createElement('div');
  div.className = `alert alert-${type}`;
  div.textContent = message;
  container.prepend(div);
  setTimeout(() => div.remove(), 3500);
}

const FALLBACK_IMG = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&q=80';
const fmtRp = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;

// ─── Cache data (dipakai katalog, halaman toko, dan modal detail) ───────────
let shopCache = {};                 // id -> nama
export let shopDetailCache = {};    // id -> objek toko
let soldMap = {};                   // product_id -> jumlah terjual (tanpa dibatalkan)
let allProducts = [];               // katalog lengkap terakhir
let state = { filter: 'all', shop: null, sort: 'relevan', q: '' };

/** Kategori spesifik produk untuk etalase toko: sub-kategori, atau tag "[Kategori: X]" lama. */
export function parseCategories(p) {
  if (p.subcategory) return [p.subcategory];
  const m = /\[kategori:\s*([^\]]+)\]/i.exec(p.description || '');
  if (!m) return [];
  return m[1].split(',').map(s => s.trim()).filter(Boolean);
}

/** Deskripsi tanpa tag "[Kategori: …]" untuk ditampilkan ke pembeli. */
function cleanDesc(text) {
  return String(text || '').replace(/\s*\[kategori:[^\]]*\]\s*/ig, ' ').trim();
}

/** Pesanan lama berisi produk contoh ("Produk Mockup (m1)") yang sudah tidak dijual. */
export function isLegacyMockName(name) {
  return /^Produk Mockup \(m\d+\)$/i.test(String(name || '').trim());
}

const shopNameOf = (p) => p.shop_name || shopCache[p.shop_id] || '';
const imageOf = (p) => (p.images && p.images[0]) ? p.images[0] : FALLBACK_IMG;
const soldOf = (p) => soldMap[p.id] || 0;
const soldText = (n) => n >= 1000 ? `${(n / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} rb terjual` : `${n} terjual`;
const hasOptions = (p) => Array.isArray(p.options) && p.options.length > 0;
/** Gratis ongkir ruko (ditanggung penjual), atau null. */
export const freeShipOf = (shopId) => {
  const fs = shopDetailCache[shopId] && shopDetailCache[shopId].free_shipping;
  return fs && fs.enabled && fs.max_subsidy > 0 ? fs : null;
};
/** Badge Toko Terpercaya (dinilai server; toko tidak aktif otomatis tanpa badge). */
export const isTrustedShop = (shopId) => !!(shopDetailCache[shopId] && shopDetailCache[shopId].tier === 'terpercaya');
export const TIER_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 11.5 11 13.5 15 9.5"/></svg>';
const freeShipText = (fs) => `Gratis ongkir s.d. ${fmtRp(fs.max_subsidy)}${fs.min_order > 0 ? ` · min. belanja ${fmtRp(fs.min_order)}` : ''}`;
const TRUCK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="1" y="6" width="14" height="10" rx="1"/><path d="M15 9h4l3 3v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>';
// Rating dihitung server dari ulasan pembeli pesanan selesai (rata-rata 2 desimal)
const fmtRating = (n) => Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z';
const starIcon = (size = 12) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" fill="currentColor"/></svg>`;
/** Deretan 5 bintang, terisi sesuai nilai (dibulatkan ke 0,5 terdekat lewat lebar). */
const starsHTML = (value, size = 14) => `
  <span class="stars" style="--star-size:${size}px" role="img" aria-label="${fmtRating(value)} dari 5 bintang">
    <span class="stars-base">${starIcon(size).repeat(5)}</span>
    <span class="stars-fill" style="width:${Math.max(0, Math.min(5, Number(value) || 0)) / 5 * 100}%">${starIcon(size).repeat(5)}</span>
  </span>`;

const basePriceOf = (p) => (p.promo_price && p.promo_price > 0 && p.promo_price < p.price) ? Number(p.promo_price) : (Number(p.price) || 0);
const isPromo = (p) => Boolean(p.promo_price && p.promo_price > 0 && p.promo_price < p.price);

/** Harga termurah & termahal dari kombinasi variasi. */
function priceRange(p) {
  let min = basePriceOf(p), max = min;
  (p.options || []).forEach(g => {
    const deltas = (g.values || []).map(v => Number(v.price_delta) || 0);
    if (!deltas.length) return;
    min += Math.min(...deltas);
    max += Math.max(...deltas);
  });
  return { min, max };
}

const colorGroup = (p) => (p.options || []).find(g => (g.values || []).some(v => v.swatch));

// ─── Kartu produk ───────────────────────────────────────────────────────────
function renderCard(p) {
  const shopName = shopNameOf(p);
  const image = imageOf(p);
  const inStock = p.stock > 0;
  const sold = soldOf(p);
  const { min, max } = priceRange(p);
  const colors = colorGroup(p);
  const promo = isPromo(p);

  let badge = '';
  if (p.stock === 0)     badge = '<span class="pc-badge pc-badge--out">Habis</span>';
  else if (promo)        badge = `<span class="pc-badge" style="background:#DC2626;color:#fff;">${esc(p.promo_label || `-${p.discount_percent || 0}%`)}</span>`;
  else if (p.stock <= 5) badge = `<span class="pc-badge">Sisa ${p.stock}</span>`;

  const swatches = colors ? `
        <div class="pc-swatches" aria-label="${colors.values.length} pilihan ${esc(colors.name.toLowerCase())}">
          ${colors.values.slice(0, 5).map(v => `<span class="pc-swatch" style="background:${esc(v.swatch || '#ddd')}" title="${esc(v.label)}"></span>`).join('')}
          ${colors.values.length > 5 ? `<span class="pc-swatch-more">+${colors.values.length - 5}</span>` : ''}
        </div>` : '<div class="pc-swatches" aria-hidden="true"></div>';

  const data = `data-id="${esc(p.id)}"`;
  return `
    <article class="product-card" data-product-id="${esc(p.id)}" tabindex="0" aria-label="${esc(p.name)}, ${fmtRp(min)}">
      <div class="product-img-wrapper">
        <img class="product-img" src="${esc(image)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
        ${badge}
        ${heartButtonHTML(p, 'wish-btn--card')}
      </div>
      <div class="product-body">
        <h3 class="product-name">${esc(p.name)}</h3>
        ${freeShipOf(p.shop_id) ? `<span class="freeship-chip" title="${esc(freeShipText(freeShipOf(p.shop_id)))}">${TRUCK}Gratis Ongkir</span>` : ''}
        ${swatches}
        <div class="product-price-row">
          <span class="product-price" ${promo ? 'style="color:#DC2626;"' : ''}>${max > min ? '<small class="pc-from">mulai</small>' : ''}${fmtRp(min)}${promo ? ` <small style="text-decoration:line-through;color:var(--mute);font-weight:400;font-size:11px;">${fmtRp(p.price)}</small>` : ''}</span>
          ${sold || p.rating_count ? `<span class="pc-sold">${p.rating_count ? `<span class="pc-rating" aria-label="Rating ${fmtRating(p.rating_avg)} dari ${p.rating_count} ulasan">${starIcon(12)}${fmtRating(p.rating_avg)}</span>` : ''}${p.rating_count && sold ? ' · ' : ''}${sold ? soldText(sold) : ''}</span>` : ''}
        </div>
        ${shopName ? `
        <button type="button" class="product-shop-tag shop-clickable" data-shop="${esc(shopName)}" aria-label="Kunjungi toko ${esc(shopName)}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v8h14v-8"/></svg>
          <span>${esc(shopName)}</span>
          ${isTrustedShop(p.shop_id) ? `<span class="tier-mark" title="Toko Terpercaya" aria-label="Toko Terpercaya">${TIER_ICON}</span>` : ''}
        </button>` : ''}
        <div class="pc-actions">
          <button class="pc-cart btn-add-cart" type="button" ${data} ${inStock ? '' : 'disabled'} aria-label="Tambah ${esc(p.name)} ke keranjang">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>
          </button>
          <button class="pc-buy btn-buy-now" type="button" ${data} ${inStock ? '' : 'disabled'}>${inStock ? 'Beli sekarang' : 'Stok habis'}</button>
        </div>
      </div>
    </article>`;
}

/** Data barang untuk keranjang, termasuk variasi terpilih. */
function cartPayload(p, sel = {}) {
  let price = basePriceOf(p);
  let image = imageOf(p);
  const labels = [];
  (p.options || []).forEach(g => {
    const v = (g.values || []).find(x => x.label === sel[g.name]);
    if (!v) return;
    price += Number(v.price_delta) || 0;
    if (v.image) image = v.image;
    labels.push(v.label);
  });
  return { id: p.id, name: p.name, price, image, shopName: shopNameOf(p), shopId: p.shop_id || '',
           options: hasOptions(p) ? { ...sel } : null, variant: labels.join(', ') };
}

function goToShop(name) {
  if (!name) return;
  window.location.href = `index.html?shop=${encodeURIComponent(name)}`;
}

/** Delegasi klik untuk grid kartu katalog. */
function bindGrid(grid, list) {
  grid._list = list;
  if (grid.dataset.bound) return;
  grid.dataset.bound = '1';
  const find = (id) => (grid._list || []).find(p => p.id === id);

  grid.addEventListener('click', async (e) => {
    const wishBtn = e.target.closest('[data-wish]');
    if (wishBtn) { e.stopPropagation(); toggleWishlist(wishBtn.dataset.wish); return; }
    const shopBtn = e.target.closest('.shop-clickable');
    const cartBtn = e.target.closest('.btn-add-cart');
    const buyBtn  = e.target.closest('.btn-buy-now');
    const card    = e.target.closest('.product-card');
    if (shopBtn) { e.stopPropagation(); goToShop(shopBtn.dataset.shop); return; }
    if (cartBtn) {
      e.stopPropagation();
      const p = find(cartBtn.dataset.id);
      if (!p) return;
      // Produk bervariasi: pilih warna/ukuran dulu di detail produk (seperti Shopee)
      if (hasOptions(p)) { showProductDetailModal(p, { pickFor: 'cart' }); return; }
      if (addToCart(cartPayload(p))) {
        updateCartUI();
        showAlert(`"${p.name}" masuk keranjang.`, 'success');
        cartBtn.classList.add('is-added');
        setTimeout(() => cartBtn.classList.remove('is-added'), 1200);
      }
      return;
    }
    if (buyBtn) {
      e.stopPropagation();
      const p = find(buyBtn.dataset.id);
      if (!p) return;
      if (hasOptions(p)) { showProductDetailModal(p, { pickFor: 'buy' }); return; }
      await buyNow(cartPayload(p), 1);
      return;
    }
    if (card) {
      const p = find(card.dataset.productId);
      if (p) showProductDetailModal(p);
    }
  });
  grid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const card = e.target.closest('.product-card');
    if (card && e.target === card) {
      const p = find(card.dataset.productId);
      if (p) showProductDetailModal(p);
    }
  });
}

// ─── Laporkan produk / toko ke moderator ─────────────────────────────────────
const REPORT_REASONS = [
  ['counterfeit', 'Barang palsu / tiruan'],
  ['prohibited', 'Barang terlarang atau melanggar hukum'],
  ['misleading', 'Deskripsi atau harga menyesatkan'],
  ['scam', 'Indikasi penipuan'],
  ['inappropriate', 'Konten tidak pantas'],
  ['other', 'Lainnya'],
];

function openReportDialog(p, shopName) {
  document.getElementById('report-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay';
  wrap.id = 'report-modal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'report-title');
  wrap.innerHTML = `
    <div class="modal-content report-modal">
      <div class="modal-header">
        <h3 class="modal-title" id="report-title">Laporkan pelanggaran</h3>
        <button class="modal-close" type="button" data-close aria-label="Tutup">&times;</button>
      </div>
      <form class="modal-body report-form" novalidate>
        <fieldset class="report-target">
          <legend>Yang dilaporkan</legend>
          <label><input type="radio" name="report-target" value="product" checked> Produk <b>${esc(p.name)}</b></label>
          ${p.shop_id ? `<label><input type="radio" name="report-target" value="shop"> Toko <b>${esc(shopName || 'penjual')}</b></label>` : ''}
        </fieldset>
        <div class="form-group">
          <label for="report-reason">Alasan</label>
          <select id="report-reason" class="auth-input">${REPORT_REASONS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
        </div>
        <div class="form-group">
          <label for="report-desc">Ceritakan masalahnya</label>
          <textarea id="report-desc" class="auth-input" rows="4" maxlength="1000" placeholder="Contoh: foto produk diambil dari toko lain, barang yang datang berbeda."></textarea>
          <span class="form-hint">Laporan dikirim ke tim moderasi Vendora. Penjual tidak melihat siapa pelapornya.</span>
        </div>
        <div class="report-actions">
          <button type="button" class="btn-line" data-close>Batal</button>
          <button type="submit" class="btn-ink">Kirim laporan</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('active'));
  const close = () => { wrap.classList.remove('active'); setTimeout(() => wrap.remove(), 250); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  const desc = wrap.querySelector('#report-desc');
  desc.focus();

  wrap.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const description = desc.value.trim();
    if (description.length < 5) { showAlert('Tulis keterangan laporan minimal 5 karakter.', 'error'); desc.focus(); return; }
    const target = wrap.querySelector('input[name="report-target"]:checked').value;
    const btn = wrap.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await fetch(`${BASE_URL}/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_type: target,
          product_id: target === 'product' ? p.id : '',
          shop_id: p.shop_id || '',
          reason: wrap.querySelector('#report-reason').value,
          description,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Gagal mengirim laporan.');
      showAlert('Laporan terkirim ke tim moderasi Vendora. Terima kasih.', 'success');
      close();
    } catch (err) {
      showAlert(err.message || 'Koneksi bermasalah saat mengirim laporan.', 'error');
      btn.disabled = false;
    }
  });
}

// ─── Data katalog ───────────────────────────────────────────────────────────
function isShopEffectivelyActive(s) {
  if (!s) return false;
  if (s.effective_status) return s.effective_status === 'active';
  if (s.status !== 'active') return false;
  if (!s.rental_expires) return true;
  return new Date(s.rental_expires).getTime() >= Date.now();
}

let catalogLoadSeq = 0;

async function fetchCatalog() {
  const timeoutMs = DEFAULT_CATALOG_TIMEOUT_MS;
  const socialWithCap = Promise.race([
    loadSocialState().catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
  ]);
  const [prodRes, shopRes, soldRes] = await Promise.all([
    fetchWithRetry(
      () => fetchJSONWithTimeout(`${BASE_URL}/products`, { timeoutMs }),
      { retries: 1, delayMs: 800 },
    ),
    fetchWithRetry(
      () => fetchJSONWithTimeout(`${BASE_URL}/shops`, { timeoutMs }),
      { retries: 1, delayMs: 800 },
    ).catch(() => ({ data: [] })),
    // Jumlah terjual dihitung server (tanpa data pembeli; pesanan batal tidak dihitung)
    fetchJSONWithTimeout(`${BASE_URL}/products/sold`, { timeoutMs }).catch(() => ({ data: {} })),
    // Status hati (wishlist) & toko yang diikuti, hanya bila sudah masuk (dibatasi waktu agar tidak menghambat katalog)
    socialWithCap,
  ]);

  if (!prodRes || !Array.isArray(prodRes.data)) {
    throw Object.assign(new Error('Format daftar produk tidak valid.'), { code: 'non_json' });
  }

  (shopRes.data || []).forEach(s => { shopCache[s.id] = s.name; shopDetailCache[s.id] = s; });
  soldMap = soldRes.data || {};

  // Hanya tampilkan produk yang tidak disembunyikan admin dan dari ruko yang aktif (belum jatuh tempo)
  allProducts = prodRes.data
    .filter(p => {
      if (p.hidden) return false;
      const shop = shopDetailCache[p.shop_id];
      return !shop || isShopEffectivelyActive(shop);
    })
    .filter((v, i, a) => a.findIndex(t => `${t.shop_id || ''}::${t.name.toLowerCase()}` === `${v.shop_id || ''}::${v.name.toLowerCase()}`) === i);
  return allProducts;
}

/** Data katalog untuk halaman lain (mis. Pesanan saya): produk, toko, jumlah terjual. */
export async function loadCatalogData() {
  if (!allProducts.length) await fetchCatalog();
  return { products: allProducts, shops: shopDetailCache, soldOf, imageOf, shopNameOf };
}

function sortProducts(list, sort) {
  const out = [...list];
  const low = (p) => priceRange(p).min;
  if (sort === 'terlaris') out.sort((a, b) => soldOf(b) - soldOf(a));
  // Rating tertinggi; seri dipecah jumlah ulasan, produk tanpa ulasan di belakang
  if (sort === 'rating')   out.sort((a, b) => (Number(b.rating_avg) || 0) - (Number(a.rating_avg) || 0) || (b.rating_count || 0) - (a.rating_count || 0));
  if (sort === 'termurah') out.sort((a, b) => low(a) - low(b));
  if (sort === 'termahal') out.sort((a, b) => low(b) - low(a));
  if (sort === 'terbaru')  out.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return out;
}

export function setCatalogSort(sort) {
  state.sort = sort;
  return loadCatalogProducts(state.filter, state.shop, { refetch: false });
}

function applyFilter(products, filter) {
  if (!filter || filter === 'all') return products;
  if (filter.startsWith('kat:')) {
    const cat = filter.slice(4).toLowerCase();
    return products.filter(p => parseCategories(p).some(c => c.toLowerCase() === cat));
  }
  if (filter.startsWith('sub:')) {
    const [catKey, sub] = filter.slice(4).split('|');
    return products.filter(p => categoryOf(p) === catKey && matchesSub(p, sub));
  }
  return products.filter(p => categoryOf(p) === filter);
}

function filterLabel(filter) {
  if (!filter || filter === 'all') return '';
  if (filter.startsWith('kat:')) return filter.slice(4);
  if (filter.startsWith('sub:')) return filter.slice(4).split('|')[1];
  return categoryLabel(filter);
}

/**
 * Muat & render katalog.
 * filter: 'all' | kunci kategori ('fashion', 'dapur', …) | 'sub:<kategori>|<sub>' | 'kat:<etalase toko>'
 * Tanpa argumen → pakai filter/toko terakhir (mis. setelah checkout).
 */
export async function loadCatalogProducts(filter, shopQuery, { refetch = true } = {}) {
  const grid = document.getElementById('product-list');
  if (!grid) return;
  const seq = ++catalogLoadSeq;
  if (filter !== undefined) state.filter = filter || 'all';
  if (shopQuery !== undefined) state.shop = shopQuery || null;

  if (!allProducts.length) {
    grid.innerHTML = Array(10).fill(0).map(() => `
      <div class="product-card is-skeleton" aria-hidden="true">
        <div class="product-img-wrapper sk-block"></div>
        <div class="product-body"><div class="sk-line" style="width:85%"></div><div class="sk-line" style="width:55%"></div><div class="sk-line" style="width:35%"></div></div>
      </div>`).join('');
  }

  try {
    if (refetch || !allProducts.length) await fetchCatalog();
    if (seq !== catalogLoadSeq) return;

    let products = allProducts;
    if (state.shop) {
      const q = state.shop.toLowerCase();
      products = products.filter(p => shopNameOf(p).toLowerCase() === q);
    }
    const shopProducts = products;

    products = applyFilter(products, state.filter);
    if (state.q) {
      const ranked = searchProducts(state.q, products);
      products = state.sort === 'relevan' ? ranked : sortProducts(ranked, state.sort);
    } else {
      products = sortProducts(products, state.sort);
    }

    // Beri tahu halaman (header toko, etalase kategori, jumlah hasil)
    document.dispatchEvent(new CustomEvent('vendora:catalog-loaded', {
      detail: { shopProducts, shown: products.length, soldOf, parseCategories, shop: state.shop, shopDetailCache,
                q: state.q, filter: state.filter, filterLabel: filterLabel(state.filter) }
    }));

    if (!products.length) {
      const what = state.q ? `untuk "${esc(state.q)}"` : (state.filter !== 'all' ? `di ${esc(filterLabel(state.filter))}` : 'di sini');
      grid.innerHTML = `
        <div class="catalog-empty">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <h3>Belum ada produk ${what}</h3>
          <p>${state.q ? 'Coba kata kunci lain, misalnya nama merek atau jenis barang.' : 'Penjual belum menambahkan produk di kategori ini. Coba kategori lain.'}</p>
          <button type="button" class="btn-line" data-reset-catalog>Lihat semua produk</button>
        </div>`;
      grid.querySelector('[data-reset-catalog]')?.addEventListener('click', () => {
        clearSearch();
        document.dispatchEvent(new CustomEvent('vendora:filter-changed', { detail: { filter: 'all' } }));
        loadCatalogProducts('all', state.shop, { refetch: false });
      });
      return;
    }

    grid.innerHTML = products.map(renderCard).join('');
    bindGrid(grid, products);
  } catch (err) {
    if (seq !== catalogLoadSeq) return;
    console.error('Failed to load products:', err);
    const msg = catalogErrorMessage(err);
    grid.innerHTML = `
      <div class="catalog-empty" role="alert">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <h3>${esc(msg.title)}</h3>
        <p>${esc(msg.body)}</p>
        <button type="button" class="btn-ink" data-retry-catalog>Coba lagi</button>
      </div>`;
    grid.querySelector('[data-retry-catalog]')?.addEventListener('click', () => {
      loadCatalogProducts(state.filter, state.shop, { refetch: true });
    });
  }
}

/** Buka detail produk berdasarkan ID (dipakai pencarian & tautan ?p=). */
export async function openProductById(id) {
  if (!allProducts.length) await fetchCatalog();
  const p = allProducts.find(x => x.id === id);
  if (p) showProductDetailModal(p);
}

// ─── Chat penjual (dari modal detail) ───────────────────────────────────────
function openChat(shop, name, product = null) {
  if (!shop) { showAlert('Chat belum tersedia untuk toko ini.', 'error'); return; }
  document.getElementById('product-detail-modal')?.classList.remove('active');
  const ctx = product ? {
    type: 'product',
    ref_id: product.id || '',
    title: product.name || 'Produk',
    meta: product.price ? `Rp ${Number((product.promo_price > 0 && product.promo_price < product.price) ? product.promo_price : product.price).toLocaleString('id-ID')}` : '',
    image: (Array.isArray(product.images) && product.images[0]) ? product.images[0] : (product.image || ''),
    link: product.id ? `index.html?p=${encodeURIComponent(product.id)}` : '',
  } : null;
  if (window.openShopChat) window.openShopChat(shop, name, ctx);
}

// ─── Modal detail produk ────────────────────────────────────────────────────
function sizeGuideTable(g) {
  if (!g) return '';
  const hasImg = Boolean(g.image);
  const hasTable = Array.isArray(g.columns) && g.columns.length > 0 && Array.isArray(g.rows) && g.rows.length > 0;
  return `
    ${hasImg ? `
      <div class="pd-guide-img-wrap">
        <a href="${esc(g.image)}" target="_blank" rel="noopener noreferrer" title="Klik untuk memperbesar panduan ukuran">
          <img class="pd-guide-img" src="${esc(g.image)}" alt="Panduan ukuran produk" loading="lazy">
        </a>
        <small class="pd-guide-img-cap">Klik gambar untuk memperbesar panduan ukuran.</small>
      </div>` : ''}
    ${hasTable ? `
      <div class="pd-guide-table-wrap">
        <table class="pd-guide-table">
          <thead><tr>${g.columns.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${g.rows.map(r => `<tr>${r.map((c, i) => i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>` : ''}
    ${g.note ? `<p class="pd-guide-note">${esc(g.note)}</p>` : ''}`;
}

function showProductDetailModal(p, { pickFor = null } = {}) {
  const modal = document.getElementById('product-detail-modal');
  const body = modal ? modal.querySelector('.product-detail-modal-body') : null;
  if (!modal || !body) return;

  const shopName = shopNameOf(p);
  const shop = shopDetailCache[p.shop_id];
  const inStock = p.stock > 0;
  const sold = soldOf(p);
  const images = p.images && p.images.length ? p.images : [imageOf(p)];
  const desc = cleanDesc(p.description) || 'Penjual belum menulis deskripsi.';
  const catKey = categoryOf(p);
  const sub = p.subcategory || parseCategories(p)[0] || '';
  const shopList = allProducts.filter(x => shopNameOf(x) === shopName);
  const others = shopList.filter(x => x.id !== p.id).slice(0, 6);
  const shopSold = shopList.reduce((s, x) => s + soldOf(x), 0);
  const since = shop && shop.created_at
    ? new Date(shop.created_at).toLocaleDateString('id-ID', { month: 'short', year: 'numeric' }) : '';
  const groups = p.options || [];
  const sel = {};
  // Pilihan tunggal langsung terpilih
  groups.forEach(g => { if ((g.values || []).length === 1) sel[g.name] = g.values[0].label; });

  const specRows = [
    ['Kategori', [catKey ? categoryLabel(catKey) : '', sub].filter((v, i, a) => v && a.indexOf(v) === i).join(' › ')],
    ...(p.specs || []).map(s => [s.label, s.value]),
    ['Stok', inStock ? `${p.stock} unit` : 'Habis'],
    ['Dikirim dari', shop && shop.ship_from ? shop.ship_from : ''],
  ].filter(r => r[1]);

  const optionHTML = groups.map((g, gi) => {
    const isSize = /ukuran|size/i.test(g.name);
    return `
      <div class="pd-opt" data-group="${gi}">
        <div class="pd-opt-head">
          <span class="pd-opt-name">${esc(g.name)}${groups.length ? `<b class="pd-opt-picked" data-picked="${gi}"></b>` : ''}</span>
          ${isSize && p.size_guide ? `<button type="button" class="pd-guide-link" data-open-guide>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21.3 8.7 8.7 21.3a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4L15.3 2.7a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4z"/><path d="m7.5 10.5 2 2"/><path d="m10.5 7.5 2 2"/><path d="m13.5 4.5 2 2"/><path d="m4.5 13.5 2 2"/></svg>
            Panduan ukuran</button>` : ''}
        </div>
        <div class="pd-opt-values" role="radiogroup" aria-label="${esc(g.name)}">
          ${(g.values || []).map((v, vi) => `
            <button type="button" class="pd-chip${v.swatch ? ' pd-chip--color' : ''}" role="radio" aria-checked="false"
                    data-g="${gi}" data-v="${vi}">
              ${v.swatch ? `<span class="pd-chip-swatch" style="background:${esc(v.swatch)}"></span>` : ''}
              <span>${esc(v.label)}</span>
            </button>`).join('')}
        </div>
        <p class="pd-opt-error" data-error="${gi}" hidden>Pilih ${esc(g.name.toLowerCase())} dulu.</p>
      </div>`;
  }).join('');

  body.innerHTML = `
    <div class="pd">
      <div class="pd-top">
        <div class="pd-gallery">
          <div class="pd-main">
            <div class="pd-track" tabindex="0" aria-label="Foto produk, geser untuk melihat foto lain">${images.map((src, i) => `
              <img src="${esc(src)}" alt="${esc(p.name)}${images.length > 1 ? ` (foto ${i + 1})` : ''}" ${i ? 'loading="lazy"' : ''} onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">`).join('')}</div>
            ${images.length > 1 ? `<span class="pd-count" aria-hidden="true">1/${images.length}</span>` : ''}
          </div>
          ${images.length > 1 ? `<div class="pd-thumbs">${images.map((src, i) => `
            <button type="button" class="pd-thumb ${i === 0 ? 'active' : ''}" data-src="${esc(src)}" aria-label="Foto ${i + 1}"><img src="${esc(src)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
        </div>

        <div class="pd-info">
          <h1 class="pd-name">${esc(p.name)}</h1>
          <div class="pd-meta">
            ${p.rating_count ? `<a href="#pd-reviews" class="pd-meta-rating" data-jump-reviews>${starIcon(14)}<b>${fmtRating(p.rating_avg)}</b> (${p.rating_count} ulasan)</a><span class="pd-dot" aria-hidden="true"></span>` : ''}
            <span>${sold ? soldText(sold) : 'Belum ada penjualan'}</span>
            <span class="pd-dot" aria-hidden="true"></span>
            <span>${esc(catKey ? categoryLabel(catKey) : 'Lainnya')}</span>
          </div>
          <div class="pd-price" id="pd-price"></div>

          ${groups.length ? `<div class="pd-options" id="pd-options">${optionHTML}</div>` : ''}

          <dl class="pd-rows">
            <div><dt>Pengiriman</dt><dd><b>Kurir mulai Rp 18.000</b>${freeShipOf(p.shop_id) ? `<span class="freeship-chip freeship-chip--lg">${TRUCK}${esc(freeShipText(freeShipOf(p.shop_id)))}</span>` : ''}${shop && shop.ship_from ? `<small>Dikirim dari ${esc(shop.ship_from)}</small>` : ''}</dd></div>
            <div><dt>Kuantitas</dt><dd class="pd-qty-row">
              <div class="qty-selector">
                <button class="qty-btn" id="qty-minus" type="button" aria-label="Kurangi" ${inStock ? '' : 'disabled'}>−</button>
                <input type="number" id="qty-input" value="1" min="1" max="${p.stock}" aria-label="Jumlah" ${inStock ? '' : 'disabled'}>
                <button class="qty-btn" id="qty-plus" type="button" aria-label="Tambah" ${inStock ? '' : 'disabled'}>+</button>
              </div>
              ${inStock ? `<span class="pd-stock${p.stock <= 5 ? ' is-low' : ''}">Tersisa ${p.stock} unit</span>` : '<span class="v-status v-status--bad">Stok habis</span>'}
            </dd></div>
          </dl>

          <div class="pd-actions">
            <button class="btn-p-add-cart" id="modal-add-cart-btn" type="button" ${inStock ? '' : 'disabled'}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>
              Masukkan keranjang
            </button>
            <button class="btn-p-buy-now" id="modal-buy-now-btn" type="button" ${inStock ? '' : 'disabled'}>Beli sekarang</button>
            ${heartButtonHTML(p, 'wish-btn--detail')}
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:10px;">
            <p class="pd-assure" style="margin:0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 11 11 13 15 9"/></svg>
              Dijual oleh merchant terverifikasi Vendora
            </p>
            <button type="button" id="pd-report-btn" class="link-plain" style="font-size:12px;color:#B91C1C;display:inline-flex;align-items:center;gap:4px;">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>
              Laporkan produk / toko
            </button>
          </div>
        </div>
      </div>

      ${shopName ? `
      <section class="pd-shop">
        <span class="pd-shop-avatar" aria-hidden="true">${esc(shopName.charAt(0).toUpperCase())}</span>
        <div class="pd-shop-id">
          <b>${esc(shopName)}</b>
          <span class="pd-shop-badges">
            <span class="v-status v-status--good">Diverifikasi admin</span>
            ${isTrustedShop(p.shop_id) ? `<span class="tier-chip">${TIER_ICON}Toko Terpercaya</span>` : ''}
          </span>
        </div>
        <dl class="pd-shop-stats">
          <div><dt>Produk</dt><dd>${shopList.length}</dd></div>
          <div><dt>Terjual</dt><dd>${shopSold.toLocaleString('id-ID')}</dd></div>
          ${shop && shop.rating_count ? `<div><dt>Rating</dt><dd class="pd-shop-rating">${starIcon(13)}${fmtRating(shop.rating_avg)}</dd></div>` : ''}
          ${since ? `<div><dt>Bergabung</dt><dd>${esc(since)}</dd></div>` : ''}
        </dl>
        <div class="pd-shop-actions">
          ${shop ? `<button type="button" class="btn-line btn-line--sm" id="pd-chat">Chat</button>` : ''}
          <button type="button" class="btn-ink btn-ink--sm" id="pd-visit">Kunjungi toko</button>
        </div>
      </section>` : ''}

      <div class="pd-details">
        <section>
          <h2>Spesifikasi produk</h2>
          <dl class="pd-spec">${specRows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        </section>
        <section>
          <h2>Deskripsi produk</h2>
          <p class="pd-desc">${esc(desc)}</p>
          ${p.size_guide ? `<h2 class="pd-guide-title" id="pd-guide-section">Panduan ukuran</h2>${sizeGuideTable(p.size_guide)}` : ''}
        </section>
      </div>

      <section class="pd-reviews" id="pd-reviews" aria-labelledby="pd-reviews-h">
        <h2 id="pd-reviews-h">Ulasan pembeli</h2>
        <div class="pd-reviews-body"><p class="rv-empty">Memuat ulasan…</p></div>
      </section>

      ${others.length ? `
      <section class="pd-more">
        <div class="pd-more-head">
          <h2>Produk lain dari ${esc(shopName)}</h2>
          <button type="button" class="link-plain" id="pd-more-all">Lihat semua</button>
        </div>
        <div class="pd-more-grid">${others.map(o => `
          <button type="button" class="pd-mini" data-id="${esc(o.id)}">
            <img src="${esc(imageOf(o))}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
            <span class="pd-mini-name">${esc(o.name)}</span>
            <span class="pd-mini-price">${fmtRp(priceRange(o).min)}</span>
          </button>`).join('')}</div>
      </section>` : ''}

      ${p.size_guide ? `
      <div class="pd-guide-sheet" id="pd-guide-sheet" hidden>
        <div class="pd-guide-card" role="dialog" aria-modal="true" aria-labelledby="pd-guide-h">
          <div class="pd-guide-head">
            <h3 id="pd-guide-h">Panduan ukuran</h3>
            <button type="button" class="modal-close" data-close-guide aria-label="Tutup">&times;</button>
          </div>
          ${sizeGuideTable(p.size_guide)}
        </div>
      </div>` : ''}
    </div>`;

  // Galeri
  const track = body.querySelector('.pd-track');
  const countEl = body.querySelector('.pd-count');
  const markSlide = (i) => {
    body.querySelectorAll('.pd-thumb').forEach((x, n) => x.classList.toggle('active', n === i));
    if (countEl) countEl.textContent = `${Math.min(i + 1, images.length)}/${images.length}`;
  };
  const setMain = (src) => {
    if (!src) return;
    let i = images.indexOf(src);
    if (i < 0) { // foto warna pada produk lama yang belum masuk daftar foto
      i = images.length;
      const extra = track.children[i] || track.appendChild(Object.assign(document.createElement('img'), { alt: p.name }));
      extra.src = src;
    }
    track.scrollTo({ left: i * track.clientWidth });
    markSlide(i);
  };
  track.addEventListener('scroll', () => {
    if (track.clientWidth) markSlide(Math.round(track.scrollLeft / track.clientWidth));
  }, { passive: true });
  body.querySelectorAll('.pd-thumb').forEach(t => t.addEventListener('click', () => setMain(t.dataset.src)));

  // Harga mengikuti variasi
  const priceEl = body.querySelector('#pd-price');
  const renderPrice = () => {
    const allPicked = groups.every(g => sel[g.name]);
    const { min, max } = priceRange(p);
    if (allPicked || max === min) {
      priceEl.textContent = fmtRp(cartPayload(p, sel).price);
    } else {
      priceEl.innerHTML = `<span class="pd-amount">${fmtRp(min)}</span> <span class="pd-price-sep">–</span> <span class="pd-amount">${fmtRp(max)}</span>`;
    }
  };

  // Variasi
  const syncOptions = () => {
    groups.forEach((g, gi) => {
      body.querySelectorAll(`.pd-chip[data-g="${gi}"]`).forEach(btn => {
        const on = g.values[+btn.dataset.v].label === sel[g.name];
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-checked', String(on));
      });
      const picked = body.querySelector(`[data-picked="${gi}"]`);
      if (picked) picked.textContent = sel[g.name] ? `: ${sel[g.name]}` : '';
    });
    renderPrice();
  };
  body.querySelectorAll('.pd-chip').forEach(btn => btn.addEventListener('click', () => {
    const g = groups[+btn.dataset.g];
    const v = g.values[+btn.dataset.v];
    sel[g.name] = v.label;
    body.querySelector(`[data-error="${btn.dataset.g}"]`).hidden = true;
    btn.closest('.pd-opt').classList.remove('is-missing');
    if (v.image) setMain(v.image);
    syncOptions();
  }));
  syncOptions();

  const missingGroup = () => {
    const gi = groups.findIndex(g => !sel[g.name]);
    if (gi < 0) return false;
    const opt = body.querySelector(`.pd-opt[data-group="${gi}"]`);
    body.querySelector(`[data-error="${gi}"]`).hidden = false;
    opt.classList.remove('is-missing'); void opt.offsetWidth; opt.classList.add('is-missing');
    opt.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return true;
  };

  // Panduan ukuran
  const sheet = body.querySelector('#pd-guide-sheet');
  body.querySelector('[data-open-guide]')?.addEventListener('click', () => { sheet.hidden = false; sheet.querySelector('[data-close-guide]').focus(); });
  sheet?.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('[data-close-guide]')) sheet.hidden = true; });

  // Kuantitas
  const qtyInput = body.querySelector('#qty-input');
  const clampQty = () => {
    let v = parseInt(qtyInput.value, 10) || 1;
    v = Math.min(Math.max(1, v), Math.max(1, p.stock));
    qtyInput.value = v;
    return v;
  };
  body.querySelector('#qty-minus')?.addEventListener('click', () => { qtyInput.value = clampQty() - 1; clampQty(); });
  body.querySelector('#qty-plus')?.addEventListener('click', () => { qtyInput.value = clampQty() + 1; clampQty(); });
  qtyInput?.addEventListener('change', clampQty);

  // Aksi
  body.querySelector('#modal-add-cart-btn')?.addEventListener('click', () => {
    if (missingGroup()) return;
    const qty = clampQty();
    const item = cartPayload(p, sel);
    if (!addToCart(item, qty)) return;
    updateCartUI();
    showAlert(`${qty} × "${p.name}${item.variant ? ` (${item.variant})` : ''}" masuk keranjang.`, 'success');
  });
  body.querySelector('#modal-buy-now-btn')?.addEventListener('click', async () => {
    if (missingGroup()) return;
    const qty = clampQty();
    modal.classList.remove('active');
    await buyNow(cartPayload(p, sel), qty);
  });
  body.querySelector('#pd-visit')?.addEventListener('click', () => goToShop(shopName));
  body.querySelector('#pd-more-all')?.addEventListener('click', () => goToShop(shopName));
  body.querySelector('#pd-chat')?.addEventListener('click', () => openChat(shop, shopName, p));
  body.querySelector('#pd-report-btn')?.addEventListener('click', () => openReportDialog(p, shopName));
  body.querySelector('.wish-btn--detail')?.addEventListener('click', () => toggleWishlist(p.id));
  body.querySelector('[data-jump-reviews]')?.addEventListener('click', (e) => {
    e.preventDefault();
    body.querySelector('#pd-reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  loadProductReviews(p, body.querySelector('#pd-reviews'));
  body.querySelectorAll('.pd-mini').forEach(btn => btn.addEventListener('click', () => {
    const next = allProducts.find(x => x.id === btn.dataset.id);
    if (next) showProductDetailModal(next);
  }));

  body.scrollTop = 0;
  document.title = `${p.name} — Vendora`;
  modal.classList.add('active');

  // Dibuka dari tombol kartu: arahkan langsung ke pilihan variasi
  if (pickFor && groups.length) {
    const opts = body.querySelector('#pd-options');
    opts?.classList.add('is-prompt');
    const actionBtn = body.querySelector(pickFor === 'buy' ? '#modal-buy-now-btn' : '#modal-add-cart-btn');
    actionBtn?.classList.add('is-primary-pick');
    setTimeout(() => opts?.querySelector('.pd-chip')?.focus({ preventScroll: true }), 250);
  }
}

// ─── Ulasan pembeli di detail produk ────────────────────────────────────────
// Publik melihat ulasan yang tampil; pemilik ruko bisa membalas sekali per ulasan;
// admin bisa menyembunyikan ulasan yang melanggar (dan menampilkannya kembali).
const RATING_WORDS = { 1: 'Sangat buruk', 2: 'Buruk', 3: 'Cukup', 4: 'Baik', 5: 'Sangat baik' };
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const safeImg = (u) => /^https?:\/\//i.test(String(u || '')) ? u : '';

function reviewItemHTML(r, { canReply, canModerate }) {
  const imgs = (r.images || []).map(safeImg).filter(Boolean);
  return `
    <li class="rv-item${r.hidden ? ' is-hidden' : ''}" data-review="${esc(r.id)}">
      <div class="rv-head">
        ${starsHTML(r.rating, 13)}
        <b class="rv-name">${esc(r.buyer_name)}${r.mine ? ' <small>(kamu)</small>' : ''}</b>
        <span class="rv-date">${fmtDate(r.created_at)}</span>
      </div>
      ${r.variant ? `<p class="rv-variant">Variasi: ${esc(r.variant)}</p>` : ''}
      ${r.comment ? `<p class="rv-comment">${esc(r.comment)}</p>` : ''}
      ${imgs.length ? `<div class="rv-photos">${imgs.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><img src="${esc(u)}" alt="Foto dari pembeli" loading="lazy"></a>`).join('')}</div>` : ''}
      ${r.seller_reply ? `
        <div class="rv-reply"><b>Balasan penjual</b><p>${esc(r.seller_reply)}</p></div>` : ''}
      ${r.hidden ? `<p class="rv-flag">Disembunyikan admin: ${esc(r.hidden_reason || '-')}</p>` : ''}
      ${(canReply && !r.seller_reply) || canModerate ? `
        <div class="rv-tools">
          ${canReply && !r.seller_reply ? `<button type="button" class="link-plain" data-rv-reply>Balas ulasan</button>` : ''}
          ${canModerate ? (r.hidden
            ? `<button type="button" class="link-plain" data-rv-unhide>Tampilkan lagi</button>`
            : `<button type="button" class="link-plain rv-danger" data-rv-hide>Sembunyikan</button>`) : ''}
        </div>` : ''}
    </li>`;
}

function reviewSummaryHTML(sum) {
  const count = sum.count || 0;
  const dist = sum.distribution || {};
  return `
    <div class="rv-summary">
      <div class="rv-score">
        <b>${fmtRating(sum.avg)}</b><span>/5</span>
        ${starsHTML(sum.avg, 16)}
        <small>${count} ulasan</small>
      </div>
      <ul class="rv-bars" aria-label="Sebaran rating">
        ${[5, 4, 3, 2, 1].map(n => {
          const c = dist[n] || 0;
          return `<li><span>${n}${starIcon(11)}</span><span class="rv-bar"><i style="width:${count ? c / count * 100 : 0}%"></i></span><span class="rv-bar-n">${c}</span></li>`;
        }).join('')}
      </ul>
    </div>`;
}

async function loadProductReviews(p, section) {
  if (!section) return;
  const box = section.querySelector('.pd-reviews-body');
  let data;
  try {
    const res = await fetch(`${BASE_URL}/products/${encodeURIComponent(p.id)}/reviews`).then(r => r.json());
    if (res.status !== 200) throw new Error(res.message);
    data = res.data || {};
  } catch (e) {
    box.innerHTML = '<p class="rv-empty">Ulasan belum bisa dimuat. Coba buka lagi nanti.</p>';
    return;
  }
  const flags = { canReply: !!data.can_reply, canModerate: !!data.can_moderate };
  const render = () => {
    const list = data.reviews || [];
    box.innerHTML = list.length
      ? `${(data.summary && data.summary.count) ? reviewSummaryHTML(data.summary) : ''}
         <ul class="rv-list">${list.map(r => reviewItemHTML(r, flags)).join('')}</ul>`
      : '<p class="rv-empty">Belum ada ulasan. Ulasan muncul setelah pembeli menerima pesanannya.</p>';
  };
  render();

  const refresh = async () => {
    const res = await fetch(`${BASE_URL}/products/${encodeURIComponent(p.id)}/reviews`).then(r => r.json()).catch(() => null);
    if (res && res.status === 200) { data = res.data || data; render(); }
  };

  // Form kecil di bawah ulasan (balasan penjual / alasan moderasi), tanpa prompt()
  const openInlineForm = (li, { label, placeholder, submitText, onSubmit }) => {
    li.querySelector('.rv-inline')?.remove();
    const form = document.createElement('form');
    form.className = 'rv-inline';
    form.innerHTML = `
      <label class="visually-hidden" for="rv-in-${esc(li.dataset.review)}">${esc(label)}</label>
      <textarea id="rv-in-${esc(li.dataset.review)}" class="auth-input" rows="2" maxlength="500" placeholder="${esc(placeholder)}" required></textarea>
      <div class="rv-inline-actions">
        <button type="button" class="btn-line btn-line--sm" data-cancel>Batal</button>
        <button type="submit" class="btn-ink btn-ink--sm">${esc(submitText)}</button>
      </div>`;
    li.appendChild(form);
    const ta = form.querySelector('textarea');
    ta.focus();
    form.querySelector('[data-cancel]').addEventListener('click', () => form.remove());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try { await onSubmit(text); } catch (err) { showAlert(err.message || 'Gagal menyimpan.', 'error'); btn.disabled = false; }
    });
  };

  const send = async (url, method, body) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.message || 'Permintaan gagal');
    return out;
  };

  box.addEventListener('click', async (e) => {
    const li = e.target.closest('[data-review]');
    if (!li) return;
    const id = li.dataset.review;
    if (e.target.closest('[data-rv-reply]')) {
      openInlineForm(li, {
        label: 'Balasan penjual', placeholder: 'Tulis balasan untuk pembeli (sekali saja)', submitText: 'Kirim balasan',
        onSubmit: async (reply) => {
          await send(`${BASE_URL}/reviews/${encodeURIComponent(id)}/reply`, 'POST', { reply });
          showAlert('Balasan terkirim.', 'success');
          await refresh();
        },
      });
    } else if (e.target.closest('[data-rv-hide]')) {
      openInlineForm(li, {
        label: 'Alasan menyembunyikan', placeholder: 'Alasan menyembunyikan (mis. kata kasar, spam)', submitText: 'Sembunyikan',
        onSubmit: async (reason) => {
          await send(`${BASE_URL}/admin/reviews/${encodeURIComponent(id)}/hide`, 'PATCH', { hidden: true, reason });
          showAlert('Ulasan disembunyikan dari publik.', 'success');
          await refresh();
        },
      });
    } else if (e.target.closest('[data-rv-unhide]')) {
      try {
        await send(`${BASE_URL}/admin/reviews/${encodeURIComponent(id)}/hide`, 'PATCH', { hidden: false });
        showAlert('Ulasan ditampilkan kembali.', 'success');
        await refresh();
      } catch (err) { showAlert(err.message, 'error'); }
    }
  });
}

// Tutup modal detail
function bindProductDetailClose() {
  const closeBtn = document.getElementById('product-detail-close-btn');
  const modal = document.getElementById('product-detail-modal');
  if (closeBtn && modal && !modal.dataset.closeBound) {
    modal.dataset.closeBound = '1';
    const baseTitle = document.title;
    const closeDetail = () => { modal.classList.remove('active'); document.title = baseTitle; };
    closeBtn.addEventListener('click', closeDetail);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeDetail(); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const sheet = document.getElementById('pd-guide-sheet');
      if (sheet && !sheet.hidden) { sheet.hidden = true; return; }
      if (modal.classList.contains('active')) closeDetail();
    });
  }
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindProductDetailClose);
} else {
  bindProductDetailClose();
}

// ─── Pencarian ──────────────────────────────────────────────────────────────
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function expandTerms(q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return words.map(w => [w, ...(SEARCH_SYNONYMS[w] || [])]);
}

/** Cari produk: setiap kata harus cocok (atau sinonimnya). Hasil diurutkan menurut skor. */
export function searchProducts(q, list = allProducts) {
  const groups = expandTerms(q);
  if (!groups.length) return [];
  const scored = [];
  list.forEach(p => {
    const name = norm(p.name);
    const shop = norm(shopNameOf(p));
    const cat = categoryOf(p);
    const catText = norm(`${cat ? categoryLabel(cat) : ''} ${p.subcategory || ''} ${parseCategories(p).join(' ')}`);
    const desc = norm(cleanDesc(p.description));
    const opts = norm((p.options || []).flatMap(g => g.values.map(v => v.label)).join(' '));
    let score = 0;
    for (const alts of groups) {
      let best = 0;
      for (const w of alts) {
        if (name.startsWith(w)) best = Math.max(best, 12);
        else if (new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(name)) best = Math.max(best, 10);
        else if (name.includes(w)) best = Math.max(best, 7);
        else if (shop.includes(w)) best = Math.max(best, 6);
        else if (catText.includes(w)) best = Math.max(best, 5);
        else if (opts.includes(w)) best = Math.max(best, 4);
        else if (desc.includes(w)) best = Math.max(best, 2);
      }
      if (!best) return; // satu kata tidak cocok → produk tidak tampil
      score += best;
    }
    scored.push({ p, score: score + Math.min(soldOf(p), 50) / 100 });
  });
  return scored.sort((a, b) => b.score - a.score).map(x => x.p);
}

function highlight(text, q) {
  const safe = esc(text);
  const words = norm(q).split(/\s+/).filter(w => w.length > 1);
  if (!words.length) return safe;
  const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return safe.replace(re, '<mark>$1</mark>');
}

const RECENT_KEY = 'vendora_recent_search';
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
const pushRecent = (q) => {
  try {
    const list = [q, ...readRecent().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* penyimpanan tidak tersedia */ }
};

export function clearSearch() {
  state.q = '';
  const input = document.getElementById('nav-search-input');
  if (input) { input.value = ''; input.closest('.nav-search')?.classList.remove('has-value'); }
}

/** Jalankan pencarian penuh: filter katalog di beranda, atau pindah ke beranda dari halaman lain. */
export function applySearch(q) {
  q = String(q || '').trim();
  if (!q) return;
  pushRecent(q);
  const grid = document.getElementById('product-list');
  const onHome = grid && !new URLSearchParams(location.search).get('shop');
  if (!onHome) { window.location.href = `index.html?q=${encodeURIComponent(q)}#catalog-anchor`; return; }
  state.q = q;
  state.filter = 'all';
  document.dispatchEvent(new CustomEvent('vendora:filter-changed', { detail: { filter: 'all' } }));
  loadCatalogProducts('all', state.shop, { refetch: !allProducts.length }).then(() => {
    const anchor = document.getElementById('catalog-anchor');
    if (anchor) window.scrollTo({ top: anchor.getBoundingClientRect().top + window.scrollY - 72, behavior: 'smooth' });
  });
}

export function initSearch() {
  const input = document.getElementById('nav-search-input');
  if (!input || input.dataset.bound) return;
  input.dataset.bound = '1';
  const wrap = input.closest('.nav-search');
  wrap.setAttribute('role', 'search');

  // Tombol hapus sendiri (tombol bawaan browser berwarna biru & tidak serasi)
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'nav-search-clear';
  clearBtn.setAttribute('aria-label', 'Hapus kata kunci');
  clearBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  wrap.appendChild(clearBtn);

  const panel = document.createElement('div');
  panel.className = 'search-suggest';
  panel.id = 'search-suggest';
  panel.setAttribute('role', 'listbox');
  panel.hidden = true;
  wrap.appendChild(panel);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', 'search-suggest');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-autocomplete', 'list');

  let active = -1;
  let timer = null;
  const items = () => [...panel.querySelectorAll('[data-sg]')];
  const open = () => { panel.hidden = false; input.setAttribute('aria-expanded', 'true'); wrap.classList.add('is-open'); };
  const close = () => { panel.hidden = true; input.setAttribute('aria-expanded', 'false'); wrap.classList.remove('is-open'); active = -1; };
  const setActive = (i) => {
    const list = items();
    active = list.length ? (i + list.length) % list.length : -1;
    list.forEach((el, idx) => el.classList.toggle('is-active', idx === active));
    if (active >= 0) { list[active].scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', list[active].id); }
  };

  const renderEmpty = () => {
    const recent = readRecent();
    panel.innerHTML = `
      ${recent.length ? `
      <div class="sg-section">
        <div class="sg-head"><span>Pencarian terakhir</span><button type="button" class="sg-clear-recent">Hapus</button></div>
        <div class="sg-chips">${recent.map((r, i) => `<button type="button" class="sg-chip" id="sg-r${i}" data-sg="query" data-q="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      </div>` : ''}
      <div class="sg-section">
        <div class="sg-head"><span>Kategori populer</span></div>
        <div class="sg-chips">${CATEGORIES.slice(0, 8).map((c, i) => `<button type="button" class="sg-chip" id="sg-c${i}" data-sg="cat" data-cat="${c.key}">${esc(c.label)}</button>`).join('')}</div>
      </div>`;
    panel.querySelector('.sg-clear-recent')?.addEventListener('click', (e) => {
      e.stopPropagation();
      try { localStorage.removeItem(RECENT_KEY); } catch { /* abaikan */ }
      renderEmpty();
    });
    active = -1;
    open();
  };

  const render = async (q) => {
    if (!allProducts.length) {
      panel.innerHTML = '<div class="sg-loading">Mencari…</div>';
      open();
      try { await fetchCatalog(); } catch { panel.innerHTML = '<div class="sg-loading">Gagal memuat produk.</div>'; return; }
      if (input.value.trim() !== q) return;
    }
    const prods = searchProducts(q).slice(0, 6);
    const nq = norm(q);
    const shops = Object.values(shopDetailCache)
      .filter(s => isShopEffectivelyActive(s) && norm(s.name).includes(nq)).slice(0, 3);
    const cats = [];
    CATEGORIES.forEach(c => {
      if (norm(c.label).includes(nq)) cats.push({ filter: c.key, label: c.label, parent: '' });
      c.subs.forEach(s => { if (norm(s).includes(nq)) cats.push({ filter: `sub:${c.key}|${s}`, label: s, parent: c.label }); });
    });

    if (!prods.length && !shops.length && !cats.length) {
      panel.innerHTML = `
        <div class="sg-none">
          <b>Tidak ada hasil untuk "${esc(q)}"</b>
          <span>Coba kata lain, misalnya nama merek atau jenis barang.</span>
        </div>`;
      open();
      return;
    }

    panel.innerHTML = `
      ${cats.length ? `<div class="sg-section"><div class="sg-head"><span>Kategori</span></div>
        <div class="sg-chips">${cats.slice(0, 5).map((c, i) => `<button type="button" class="sg-chip" id="sg-k${i}" data-sg="filter" data-filter="${esc(c.filter)}">${c.parent ? `<small>${esc(c.parent)} ›</small> ` : ''}${highlight(c.label, q)}</button>`).join('')}</div></div>` : ''}
      ${prods.length ? `<div class="sg-section"><div class="sg-head"><span>Produk</span></div>
        ${prods.map((p, i) => `
        <button type="button" class="sg-product" id="sg-p${i}" data-sg="product" data-id="${esc(p.id)}" role="option">
          <img src="${esc(imageOf(p))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <span class="sg-product-text">
            <span class="sg-product-name">${highlight(p.name, q)}</span>
            <span class="sg-product-meta">${esc(shopNameOf(p))}</span>
          </span>
          <span class="sg-product-price">${fmtRp(priceRange(p).min)}</span>
        </button>`).join('')}</div>` : ''}
      ${shops.length ? `<div class="sg-section"><div class="sg-head"><span>Toko</span></div>
        ${shops.map((s, i) => `
        <button type="button" class="sg-shop" id="sg-s${i}" data-sg="shop" data-shop="${esc(s.name)}" role="option">
          <span class="sg-shop-avatar" aria-hidden="true">${esc(s.name.charAt(0).toUpperCase())}</span>
          <span>${highlight(s.name, q)}</span>
          <small>Kunjungi toko ›</small>
        </button>`).join('')}</div>` : ''}
      <button type="button" class="sg-all" id="sg-all" data-sg="query" data-q="${esc(q)}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <span>Lihat semua hasil untuk <b>"${esc(q)}"</b></span>
      </button>`;
    active = -1;
    open();
  };

  const choose = (el) => {
    if (!el) return;
    const kind = el.dataset.sg;
    close();
    if (kind === 'product') {
      const q = input.value.trim();
      if (q) pushRecent(q);
      if (document.getElementById('product-detail-modal')) openProductById(el.dataset.id);
      else window.location.href = `index.html?p=${encodeURIComponent(el.dataset.id)}`;
    } else if (kind === 'shop') {
      goToShop(el.dataset.shop);
    } else if (kind === 'query') {
      input.value = el.dataset.q;
      wrap.classList.add('has-value');
      applySearch(el.dataset.q);
    } else if (kind === 'cat' || kind === 'filter') {
      const filter = kind === 'cat' ? el.dataset.cat : el.dataset.filter;
      clearSearch();
      if (document.getElementById('catalog-filter-bar')) {
        document.dispatchEvent(new CustomEvent('vendora:pick-category', { detail: { filter } }));
      } else {
        window.location.href = `index.html?cat=${encodeURIComponent(filter)}#catalog-anchor`;
      }
    }
  };

  panel.addEventListener('mousedown', (e) => e.preventDefault()); // fokus tetap di input
  panel.addEventListener('click', (e) => choose(e.target.closest('[data-sg]')));

  input.addEventListener('focus', () => {
    const q = input.value.trim();
    if (q) render(q); else renderEmpty();
  });
  input.addEventListener('input', () => {
    const q = input.value.trim();
    wrap.classList.toggle('has-value', !!input.value);
    clearTimeout(timer);
    if (!q) {
      renderEmpty();
      if (state.q) { state.q = ''; loadCatalogProducts(state.filter, state.shop, { refetch: false }); }
      return;
    }
    timer = setTimeout(() => render(q), 90);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (panel.hidden) input.dispatchEvent(new Event('focus')); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) choose(items()[active]);
      else if (input.value.trim()) { close(); applySearch(input.value); input.blur(); }
    } else if (e.key === 'Escape') { close(); input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  clearBtn.addEventListener('mousedown', (e) => e.preventDefault());
  clearBtn.addEventListener('click', () => {
    input.value = '';
    wrap.classList.remove('has-value');
    input.focus();
    renderEmpty();
    if (state.q) { state.q = ''; loadCatalogProducts(state.filter, state.shop, { refetch: false }); }
  });
  // Ikon kaca pembesar ikut menjalankan pencarian
  wrap.querySelector('.nav-search-icon')?.addEventListener('click', () => { if (input.value.trim()) applySearch(input.value); });

  // ?q= dari halaman lain
  const q = new URLSearchParams(location.search).get('q');
  if (q) { input.value = q; wrap.classList.add('has-value'); state.q = q.trim(); }
}

export const cartItemFor = cartPayload;
export { CATEGORIES, CATEGORY_BY_KEY };
