// ─── Wishlist & ikuti toko ──────────────────────────────────────────────────
// Status tersimpan/diikuti dimuat sekali per halaman. Tombol hati di kartu, detail
// produk, dan halaman Wishlist saling sinkron lewat atribut data-wish.
import { BASE_URL, getActiveSession } from "../config/api.js?v=20261214";
import { esc, fmtRp } from "../ui.js?v=20261214";

const savedIds = new Set();
const followedIds = new Set();
let loading = null;

const notify = (msg, type) => {
  if (window.showAlert) return window.showAlert(msg, type);
  const box = document.getElementById('alert-container') || document.body;
  const el = document.createElement('div');
  el.className = `alert alert-${type}`;
  el.textContent = msg;
  box.prepend(el);
  setTimeout(() => el.remove(), 4000);
};

const loggedIn = () => {
  const s = getActiveSession();
  return s && s.user && s.user.role !== 'admin' ? s : null;
};

/** Muat id produk tersimpan & toko yang diikuti (sekali per halaman). */
export function loadSocialState({ force = false } = {}) {
  if (loading && !force) return loading;
  if (!loggedIn()) return (loading = Promise.resolve());
  loading = Promise.all([
    fetch(`${BASE_URL}/wishlist`).then(r => r.json()).catch(() => ({ data: [] })),
    fetch(`${BASE_URL}/me/following`).then(r => r.json()).catch(() => ({ data: [] })),
  ]).then(([w, f]) => {
    savedIds.clear();
    followedIds.clear();
    (w.data || []).forEach(x => x.product && savedIds.add(x.product.id));
    (f.data || []).forEach(s => followedIds.add(s.id));
    syncHearts();
    return { wishlist: w.data || [], following: f.data || [] };
  });
  return loading;
}

export const isSaved = (productId) => savedIds.has(productId);
export const isFollowing = (shopId) => followedIds.has(shopId);

const HEART = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

/** Tombol hati untuk satu produk. */
export function heartButtonHTML(p, extraClass = '') {
  const on = isSaved(p.id);
  return `<button type="button" class="wish-btn ${extraClass}${on ? ' is-on' : ''}" data-wish="${esc(p.id)}" aria-pressed="${on}" aria-label="${on ? 'Hapus' : 'Simpan'} ${esc(p.name)} ${on ? 'dari' : 'ke'} wishlist">${HEART}</button>`;
}

function syncHearts(productId) {
  document.querySelectorAll(productId ? `[data-wish="${CSS.escape(productId)}"]` : '[data-wish]').forEach(btn => {
    const on = savedIds.has(btn.dataset.wish);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
    const label = btn.getAttribute('aria-label') || '';
    btn.setAttribute('aria-label', label.replace(/^(Simpan|Hapus)/, on ? 'Hapus' : 'Simpan').replace(/ (ke|dari) wishlist$/, on ? ' dari wishlist' : ' ke wishlist'));
  });
}

function requireLogin(what) {
  const s = getActiveSession();
  if (s && s.user && s.user.role === 'admin') { notify(`Akun admin tidak bisa ${what}.`, 'error'); return false; }
  if (s) return true;
  notify(`Masuk dulu untuk ${what}.`, 'error');
  setTimeout(() => { window.location.href = 'login.html'; }, 1500);
  return false;
}

/** Simpan / hapus produk dari wishlist. Mengembalikan status baru (atau null bila gagal). */
export async function toggleWishlist(productId) {
  if (!requireLogin('menyimpan produk')) return null;
  const wasOn = savedIds.has(productId);
  // optimistis: hati langsung berubah, dikembalikan bila server menolak
  wasOn ? savedIds.delete(productId) : savedIds.add(productId);
  syncHearts(productId);
  try {
    const res = await fetch(`${BASE_URL}/wishlist/${encodeURIComponent(productId)}`, { method: wasOn ? 'DELETE' : 'POST' });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.message || 'Gagal memperbarui wishlist');
    notify(wasOn ? 'Dihapus dari wishlist.' : 'Disimpan ke wishlist.', 'success');
    return !wasOn;
  } catch (err) {
    wasOn ? savedIds.add(productId) : savedIds.delete(productId);
    syncHearts(productId);
    notify(err.message, 'error');
    return null;
  }
}

/** Ikuti / berhenti ikuti toko. Mengembalikan { following, follower_count } atau null. */
export async function toggleFollow(shopId) {
  if (!requireLogin('mengikuti toko')) return null;
  const wasOn = followedIds.has(shopId);
  try {
    const res = await fetch(`${BASE_URL}/shops/${encodeURIComponent(shopId)}/follow`, { method: wasOn ? 'DELETE' : 'POST' });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.message || 'Gagal memperbarui');
    wasOn ? followedIds.delete(shopId) : followedIds.add(shopId);
    notify(wasOn ? 'Berhenti mengikuti toko.' : 'Kamu mengikuti toko ini. Produk barunya akan muncul di notifikasi.', 'success');
    return out.data;
  } catch (err) {
    notify(err.message, 'error');
    return null;
  }
}

/** Terapkan status ke tombol Ikuti. */
export function paintFollowButton(btn, following) {
  if (!btn) return;
  btn.classList.toggle('is-following', following);
  btn.setAttribute('aria-pressed', String(following));
  btn.textContent = following ? 'Mengikuti' : 'Ikuti';
}

// ─── Halaman Wishlist saya (wishlist.html) ──────────────────────────────────
const FALLBACK_IMG = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&q=80';
const priceOf = (p) => (p.promo_price && p.promo_price > 0 && p.promo_price < p.price) ? p.promo_price : p.price;
const fmtRating = (n) => Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export async function initWishlistPage() {
  const $ = (id) => document.getElementById(id);
  if (!loggedIn()) {
    $('wl-locked').hidden = false;
    $('wl-app').hidden = true;
    return;
  }
  $('wl-app').hidden = false;
  let tab = location.hash === '#toko' ? 'shops' : 'products';
  let data = { wishlist: [], following: [] };

  const render = () => {
    document.querySelectorAll('#wl-tabs [data-tab]').forEach(t => {
      const on = t.dataset.tab === tab;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    });
    $('wl-count-products').textContent = data.wishlist.length;
    $('wl-count-shops').textContent = data.following.length;
    const box = $('wl-list');
    if (tab === 'products') {
      box.className = 'wl-grid';
      box.innerHTML = data.wishlist.length ? data.wishlist.map(({ product: p, available, reason, shop_name }) => `
        <article class="wl-card${available ? '' : ' is-off'}">
          <a class="wl-img" href="index.html?p=${encodeURIComponent(p.id)}">
            <img src="${esc((p.images && p.images[0]) || FALLBACK_IMG)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
          </a>
          ${heartButtonHTML(p, 'wish-btn--card')}
          <div class="wl-body">
            <a class="wl-name" href="index.html?p=${encodeURIComponent(p.id)}">${esc(p.name)}</a>
            ${p.price ? `<b class="wl-price">${fmtRp(priceOf(p))}</b>` : ''}
            ${shop_name ? `<span class="wl-shop">${esc(shop_name)}</span>` : ''}
            ${available ? '' : `<span class="v-status v-status--bad">${esc(reason)}</span>`}
          </div>
        </article>`).join('') : `
        <div class="orders-empty">
          ${HEART.replace('width="18" height="18"', 'width="36" height="36"')}
          <h3>Wishlist masih kosong</h3>
          <p>Tekan ikon hati di produk untuk menyimpannya di sini.</p>
          <a href="index.html#catalog-anchor" class="btn-ink">Jelajahi produk</a>
        </div>`;
    } else {
      box.className = 'wl-shops';
      box.innerHTML = data.following.length ? data.following.map(s => `
        <article class="wl-shop-row">
          <span class="wl-shop-avatar" aria-hidden="true">${esc((s.name || '?').charAt(0).toUpperCase())}</span>
          <div class="wl-shop-id">
            <a href="index.html?shop=${encodeURIComponent(s.name)}"><b>${esc(s.name)}</b></a>
            <small>${s.rating_count ? `★ ${fmtRating(s.rating_avg)} · ` : ''}${Number(s.follower_count || 0).toLocaleString('id-ID')} pengikut${s.effective_status && s.effective_status !== 'active' ? ' · sedang tidak berjualan' : ''}</small>
          </div>
          <div class="wl-shop-actions">
            <a class="btn-line btn-line--sm" href="index.html?shop=${encodeURIComponent(s.name)}">Kunjungi</a>
            <button type="button" class="btn-line btn-line--sm" data-unfollow="${esc(s.id)}">Berhenti ikuti</button>
          </div>
        </article>`).join('') : `
        <div class="orders-empty">
          <h3>Belum mengikuti toko</h3>
          <p>Tekan <b>Ikuti</b> di halaman toko untuk mendapat kabar produk barunya.</p>
          <a href="index.html" class="btn-ink">Cari toko</a>
        </div>`;
    }
  };

  try {
    data = await loadSocialState({ force: true }) || data;
  } catch (e) {
    $('wl-list').innerHTML = '<div class="orders-empty"><h3>Gagal memuat</h3><p>Periksa koneksi lalu muat ulang halaman.</p></div>';
    return;
  }
  render();

  $('wl-tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    tab = t.dataset.tab;
    history.replaceState(null, '', tab === 'shops' ? '#toko' : location.pathname);
    render();
  });
  $('wl-list').addEventListener('click', async (e) => {
    const heart = e.target.closest('[data-wish]');
    if (heart) {
      const id = heart.dataset.wish;
      const now = await toggleWishlist(id);
      if (now === false) {
        data.wishlist = data.wishlist.filter(x => x.product.id !== id);
        render();
      }
      return;
    }
    const un = e.target.closest('[data-unfollow]');
    if (un) {
      un.disabled = true;
      const res = await toggleFollow(un.dataset.unfollow);
      if (res) {
        data.following = data.following.filter(s => s.id !== un.dataset.unfollow);
        render();
      } else {
        un.disabled = false;
      }
    }
  });
}
