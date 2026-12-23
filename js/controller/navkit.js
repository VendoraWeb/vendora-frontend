// ─── Navigasi bersama: notifikasi (lonceng) & menu HP ────────────────────────
import { BASE_URL, getActiveSession, logout } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";
import { CATEGORIES } from "../categories.js?v=20261235";

const SEEN_KEY = 'vendora_notif_seen';
const POLL_MS = 60000;

function relTime(iso) {
  const diff = (Date.now() - new Date(iso)) / 1000;
  if (diff < 60) return 'baru saja';
  if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} hari lalu`;
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

const KIND_ICON = {
  order: '<path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/>',
  shop: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v8h14v-8"/>',
  ticket: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.4-4.6A8.4 8.4 0 0 1 3 11.5a8.5 8.5 0 0 1 9-8.4 8.5 8.5 0 0 1 9 8.4z"/>',
  escrow: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M16 15h2"/>',
  dispute: '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  promo: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  system: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
};

/** Tautan notifikasi hanya ke halaman Vendora atau alamat https (bukan javascript:, data:, dll.). */
function safeLink(link) {
  const l = String(link || '').trim();
  if (!l) return '#';
  if (/^https:\/\//i.test(l)) return l;
  if (/[:\s"'<>\\]/.test(l) || l.startsWith('//')) return '#';
  return l;
}

/** Notifikasi dari server → bentuk yang dipakai panel. */
const toItem = (n) => ({
  id: n.id || '',
  kind: n.type || n.kind || 'system',
  title: n.title || '',
  body: n.message || n.body || '',
  link: safeLink(n.link),
  at: n.created_at || n.at,
  read: !!n.is_read,
});

const isNew = (n, seen) => !n.read && new Date(n.at) > seen;

function seenAt(userId) {
  try { return Number(JSON.parse(localStorage.getItem(SEEN_KEY) || '{}')[userId] || 0); } catch { return 0; }
}
function markSeen(userId) {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
    all[userId] = Date.now();
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch { /* abaikan */ }
}

/** Lonceng notifikasi. Tombol: elemen dengan [data-notif-btn]. */
export function initNotifications() {
  const btn = document.querySelector('[data-notif-btn]');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  btn.style.position = 'relative';
  const badge = document.createElement('span');
  badge.className = 'notif-badge';
  badge.hidden = true;
  btn.appendChild(badge);

  const panel = document.createElement('div');
  panel.className = 'notif-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Notifikasi');
  panel.hidden = true;
  document.body.appendChild(panel);

  const session = getActiveSession();
  let items = [];

  const position = () => {
    const r = btn.getBoundingClientRect();
    const z = btn.currentCSSZoom || 1; // Mode Mudah memperbesar halaman dengan CSS zoom
    const vw = window.innerWidth / z;
    const w = Math.min(380, vw - 24);
    panel.style.width = `${w}px`;
    panel.style.top = `${r.bottom / z + 10}px`;
    panel.style.left = `${Math.max(12, Math.min(r.right / z - w, vw - w - 12))}px`;
  };

  const render = () => {
    if (!session) {
      panel.innerHTML = `
        <div class="notif-head"><b>Notifikasi</b></div>
        <div class="notif-empty">Masuk untuk melihat status pesanan, dana, promo, dan balasan tim Vendora.
          <a href="login.html" class="btn-ink btn-ink--sm">Masuk</a></div>`;
      return;
    }
    const seen = seenAt(session.user.id);
    panel.innerHTML = `
      <div class="notif-head"><b>Notifikasi</b>${items.length ? '<button type="button" class="notif-mark">Tandai sudah dibaca</button>' : ''}</div>
      ${items.length ? `<ul class="notif-list">${items.map(n => `
        <li><a href="${esc(n.link)}" class="notif-item${isNew(n, seen) ? ' is-new' : ''}"${n.id ? ` data-nid="${esc(n.id)}"` : ''}>
          <span class="notif-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${KIND_ICON[n.kind] || KIND_ICON.order}</svg></span>
          <span class="notif-text"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<time>${esc(relTime(n.at))}</time></span>
        </a></li>`).join('')}</ul>` : '<div class="notif-empty">Belum ada notifikasi.</div>'}`;
    panel.querySelectorAll('.notif-item[data-nid]').forEach(a => a.addEventListener('click', () => {
      const nid = a.dataset.nid;
      if (!nid) return;
      const found = items.find(x => x.id === nid);
      if (found) found.read = true;
      fetch(`${BASE_URL}/notifications/${encodeURIComponent(nid)}/read`, { method: 'PUT', keepalive: true }).catch(() => {});
    }));
    panel.querySelector('.notif-mark')?.addEventListener('click', () => {
      markSeen(session.user.id);
      items.forEach(n => { n.read = true; });
      fetch(`${BASE_URL}/notifications/read-all`, { method: 'PUT' }).catch(() => {});
      updateBadge(); render();
    });
  };

  const updateBadge = () => {
    if (!session) return;
    const seen = seenAt(session.user.id);
    const n = items.filter(x => isNew(x, seen)).length;
    badge.hidden = n === 0;
    badge.textContent = n > 9 ? '9+' : n;
    btn.setAttribute('aria-label', n ? `Notifikasi, ${n} baru` : 'Notifikasi');
  };

  const load = async () => {
    if (!session) return;
    try {
      const res = await fetch(`${BASE_URL}/notifications`);
      const d = await res.json();
      if (res.ok) {
        const list = Array.isArray(d.data) ? d.data : ((d.data && d.data.notifications) || []);
        items = list.map(toItem).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 30);
        updateBadge(); if (!panel.hidden) render();
      }
    } catch { /* coba lagi nanti */ }
  };

  const close = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!panel.hidden) { close(); return; }
    render();
    position();
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', () => { if (!panel.hidden) position(); });
  window.addEventListener('scroll', () => { if (!panel.hidden) position(); }, { passive: true });

  load();
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, POLL_MS);
}

/** Menu HP (tombol ☰): akun, kategori lengkap, bantuan. */
export function initMobileMenu() {
  const btn = document.getElementById('nav-mobile-menu-btn');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  const session = getActiveSession();
  const u = session && session.user;

  const drawer = document.createElement('div');
  drawer.className = 'mnav';
  drawer.hidden = true;
  drawer.innerHTML = `
    <div class="mnav-backdrop" data-close></div>
    <nav class="mnav-panel" aria-label="Menu utama" role="dialog" aria-modal="true">
      <div class="mnav-head">
        ${u ? `<div class="mnav-user"><span class="nav-avatar" aria-hidden="true">${esc((u.name || 'U').charAt(0).toUpperCase())}</span><div><b>${esc(u.name || 'Akun')}</b><small>${esc(u.email || '')}</small></div></div>`
            : '<div class="mnav-auth"><a href="login.html" class="btn-line btn-line--sm">Masuk</a><a href="login.html?tab=daftar" class="btn-ink btn-ink--sm">Daftar</a></div>'}
        <button type="button" class="mnav-close" data-close aria-label="Tutup menu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </div>
      <div class="mnav-body">
        <div class="mnav-group">
          <a href="index.html">Beranda</a>
          ${u && u.role !== 'admin' ? '<a href="pesanan.html">Pesanan saya</a><a href="wishlist.html">Wishlist saya</a>' : (!u ? '<a href="pesanan.html">Lacak pesanan</a>' : '')}
          ${u ? '<a href="akun.html">Pengaturan akun</a>' : ''}
          ${u && u.role !== 'admin' ? `<a href="seller.html">${u.has_shop ? 'Toko saya' : 'Buka ruko'}</a>` : ''}
          ${u && u.role === 'admin' ? '<a href="admin.html">Konsol admin</a>' : ''}
        </div>
        <p class="mnav-label">Kategori</p>
        <div class="mnav-cats">
          ${CATEGORIES.map(c => `
            <details>
              <summary>${esc(c.label)}</summary>
              <a href="index.html?cat=${encodeURIComponent(c.key)}">Semua ${esc(c.label.toLowerCase())}</a>
              ${c.subs.map(sub => `<a href="index.html?cat=${encodeURIComponent(`sub:${c.key}|${sub}`)}">${esc(sub)}</a>`).join('')}
            </details>`).join('')}
        </div>
        <p class="mnav-label">Tampilan</p>
        <div class="mnav-easy-slot" data-mnav-easy-slot></div>
        <p class="mnav-label">Bantuan</p>
        <div class="mnav-group">
          <a href="bantuan.html">Pusat bantuan</a>
          <a href="bantuan.html#pengembalian">Pengembalian</a>
          <a href="tentang.html">Tentang Vendora</a>
        </div>
      </div>
      <div class="mnav-foot">
        ${u ? '<button type="button" class="btn-line" data-logout>Keluar</button>' : ''}
        ${!u ? '<a href="login.html?tab=daftar&amp;next=seller.html" class="btn-ink" data-open-shop>Buka toko</a>' : (u.role !== 'admin' && !u.has_shop ? '<a href="seller.html" class="btn-ink">Buka ruko</a>' : '')}
      </div>
    </nav>`;
  document.body.appendChild(drawer);
  const easySlot = drawer.querySelector('[data-mnav-easy-slot]');
  if (easySlot) {
    document.dispatchEvent(new CustomEvent('vendora:easy-mount', { detail: { slot: easySlot, extraClass: 'easy-toggle--drawer' } }));
  }

  const open = () => {
    drawer.hidden = false;
    requestAnimationFrame(() => drawer.classList.add('is-open'));
    document.body.style.overflow = 'hidden';
    btn.setAttribute('aria-expanded', 'true');
    drawer.querySelector('.mnav-close').focus();
  };
  const close = () => {
    drawer.classList.remove('is-open');
    document.body.style.overflow = '';
    btn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { drawer.hidden = true; }, 260);
  };
  btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', open);
  drawer.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) close(); });
  drawer.querySelector('[data-logout]')?.addEventListener('click', async () => { await logout(); location.href = 'index.html'; });
}

// ─── Bottom Navigation Bar Khusus HP (Storefront, Penjual, Admin) ────────────
const BNAV_ICON = {
  home: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5"/></svg>',
  orders: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>',
  wish: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z"/></svg>',
  chat: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.4-4.6A8.4 8.4 0 0 1 3 11.5a8.5 8.5 0 0 1 9-8.4 8.5 8.5 0 0 1 9 8.4z"/></svg>',
  user: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  shop: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v8h14v-8"/></svg>',
  dash: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  box: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
  tx: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  warn: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  cart: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6"/></svg>',
  cat: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  more: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  shield: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
};

function openChatFromBottomNav() {
  const fab = document.querySelector('.cdock-fab');
  if (fab) { fab.click(); return; }
  if (window.openCommunityChat) { window.openCommunityChat(); return; }
  window.location.href = 'login.html';
}

function mirrorBadge(srcSelector, targetEl) {
  if (!targetEl) return;
  const sync = () => {
    const src = document.querySelector(srcSelector);
    const raw = src ? String(src.textContent || '').trim() : '';
    const hidden = !src || src.hidden || src.style.display === 'none' || !raw || raw === '0';
    targetEl.hidden = hidden;
    targetEl.textContent = hidden ? '' : raw;
  };
  sync();
  const obs = new MutationObserver(sync);
  const attach = () => {
    const src = document.querySelector(srcSelector);
    if (src) obs.observe(src, { childList: true, characterData: true, attributes: true, subtree: true });
    sync();
  };
  attach();
  setTimeout(attach, 900);
}

/**
 * Memasang Bottom Navigation Bar bersih khusus layar HP (desktop tetap memakai navbar/sidebar asli).
 */
export function initMobileBottomNav() {
  if (document.querySelector('.mbnav')) return;
  const path = window.location.pathname;
  const isPage = (p) => path.endsWith(p) || path.endsWith(p.replace('.html', ''));
  if (isPage('login.html')) return;

  const isConsole = document.body.classList.contains('console-page');
  if (isConsole) {
    initConsoleBottomNav(isPage('admin.html') ? 'admin' : 'seller');
  } else {
    initStorefrontBottomNav(path, isPage);
  }
}

function openCartFromBottomNav() {
  if (document.getElementById('cart-drawer')) {
    document.dispatchEvent(new CustomEvent('vendora:open-cart'));
    return;
  }
  const btn = document.getElementById('cart-toggle-btn');
  if (btn) { btn.click(); return; }
  window.location.href = 'index.html?cart=1';
}

function openCategoryFromBottomNav() {
  const menuBtn = document.getElementById('nav-mobile-menu-btn');
  if (menuBtn) {
    menuBtn.click();
    setTimeout(() => {
      document.querySelector('.mnav-cats')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return;
  }
  window.location.href = 'index.html#catalog-anchor';
}

function syncCartBadge(targetEl) {
  if (!targetEl) return;
  const readCount = () => {
    const dom = document.getElementById('cart-count');
    if (dom) {
      const n = parseInt(dom.textContent || '0', 10) || 0;
      return n;
    }
    try {
      const list = JSON.parse(localStorage.getItem('vendora_cart') || '[]');
      if (Array.isArray(list)) return list.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
    } catch { /* abaikan */ }
    return 0;
  };
  const paint = () => {
    const n = readCount();
    targetEl.hidden = n <= 0;
    targetEl.textContent = n > 99 ? '99+' : (n > 0 ? String(n) : '');
  };
  paint();
  const dom = document.getElementById('cart-count');
  if (dom) new MutationObserver(paint).observe(dom, { childList: true, characterData: true, subtree: true });
  window.addEventListener('storage', paint);
  setTimeout(paint, 800);
}

function initStorefrontBottomNav(path, isPage) {
  const session = getActiveSession();
  const u = session && session.user;
  const isHome = isPage('index.html') || path === '/' || path.endsWith('/');
  const isMe = isPage('akun.html') || isPage('pesanan.html') || isPage('wishlist.html');

  let tabs;
  if (u && u.role === 'admin') {
    tabs = [
      { key: 'home', label: 'Beranda', href: 'index.html', icon: BNAV_ICON.home, active: isHome },
      { key: 'admin', label: 'Admin', href: 'admin.html', icon: BNAV_ICON.shield, active: false },
      { key: 'chat', label: 'Chat', action: 'chat', icon: BNAV_ICON.chat, chatBadge: true },
      { key: 'akun', label: 'Saya', href: 'akun.html', icon: BNAV_ICON.user, active: isMe },
    ];
  } else if (u && u.role === 'seller') {
    tabs = [
      { key: 'home', label: 'Beranda', href: 'index.html', icon: BNAV_ICON.home, active: isHome },
      { key: 'toko', label: 'Toko', href: 'seller.html', icon: BNAV_ICON.shop, active: false },
      { key: 'cart', label: 'Keranjang', action: 'cart', icon: BNAV_ICON.cart, cartBadge: true },
      { key: 'chat', label: 'Chat', action: 'chat', icon: BNAV_ICON.chat, chatBadge: true },
      { key: 'akun', label: 'Saya', href: 'akun.html', icon: BNAV_ICON.user, active: isMe },
    ];
  } else {
    tabs = [
      { key: 'home', label: 'Beranda', href: 'index.html', icon: BNAV_ICON.home, active: isHome },
      { key: 'cat', label: 'Kategori', action: 'cat', icon: BNAV_ICON.cat },
      { key: 'cart', label: 'Keranjang', action: 'cart', icon: BNAV_ICON.cart, cartBadge: true },
      { key: 'chat', label: 'Chat', action: 'chat', icon: BNAV_ICON.chat, chatBadge: Boolean(u) },
      { key: 'akun', label: u ? 'Saya' : 'Masuk', href: u ? 'akun.html' : 'login.html', icon: BNAV_ICON.user, active: isMe },
    ];
  }

  const nav = document.createElement('nav');
  nav.className = 'mbnav mbnav--store';
  nav.setAttribute('aria-label', 'Navigasi utama HP');
  nav.innerHTML = tabs.map((t) => {
    const badgeHTML = t.chatBadge
      ? '<span class="mbnav-badge" data-mbnav-chat-badge hidden></span>'
      : t.cartBadge
        ? '<span class="mbnav-badge" data-mbnav-cart-badge hidden></span>'
        : '';
    const inner = `<span class="mbnav-ico" aria-hidden="true">${t.icon}${badgeHTML}</span><span class="mbnav-lbl">${esc(t.label)}</span>`;
    if (t.action) {
      return `<button type="button" class="mbnav-item" data-mbnav-action="${t.action}">${inner}</button>`;
    }
    return `<a href="${t.href}" class="mbnav-item${t.active ? ' is-active' : ''}"${t.active ? ' aria-current="page"' : ''}>${inner}</a>`;
  }).join('');

  document.body.appendChild(nav);
  document.body.classList.add('has-mbnav');
  nav.querySelector('[data-mbnav-action="chat"]')?.addEventListener('click', openChatFromBottomNav);
  nav.querySelector('[data-mbnav-action="cart"]')?.addEventListener('click', openCartFromBottomNav);
  nav.querySelector('[data-mbnav-action="cat"]')?.addEventListener('click', openCategoryFromBottomNav);
  mirrorBadge('.cdock-badge', nav.querySelector('[data-mbnav-chat-badge]'));
  syncCartBadge(nav.querySelector('[data-mbnav-cart-badge]'));
}

function initConsoleBottomNav(kind) {
  const menu = document.querySelector('.console-menu');
  if (!menu) return;

  const primary = kind === 'admin'
    ? [
        { id: 'menu-dashboard', label: 'Dashboard', icon: BNAV_ICON.dash },
        { id: 'menu-verifikasi', label: 'Ruko', icon: BNAV_ICON.shop },
        { id: 'menu-transaksi', label: 'Transaksi', icon: BNAV_ICON.tx },
        { id: 'menu-komplain', label: 'Komplain', icon: BNAV_ICON.warn, badgeSel: '#sidebar-disputes-badge' },
      ]
    : [
        { id: 'menu-dashboard', label: 'Dashboard', icon: BNAV_ICON.dash },
        { id: 'menu-produk', label: 'Produk', icon: BNAV_ICON.box },
        { id: 'menu-pesanan', label: 'Pesanan', icon: BNAV_ICON.orders, badgeSel: '#nav-pending-badge' },
        { id: 'menu-ruko', label: 'Ruko', icon: BNAV_ICON.shop },
      ];

  const extraIds = kind === 'admin'
    ? ['menu-user', 'menu-moderasi']
    : ['menu-voucher', 'menu-analitik', 'menu-tampilan'];

  const nav = document.createElement('nav');
  nav.className = 'mbnav mbnav--console';
  nav.setAttribute('aria-label', kind === 'admin' ? 'Navigasi admin HP' : 'Navigasi penjual HP');
  nav.innerHTML = [
    ...primary.map((p) => `
      <button type="button" class="mbnav-item" data-target-menu="${esc(p.id)}">
        <span class="mbnav-ico" aria-hidden="true">${p.icon}${p.badgeSel ? `<span class="mbnav-badge" data-badge-for="${esc(p.id)}" hidden></span>` : ''}</span>
        <span class="mbnav-lbl">${esc(p.label)}</span>
      </button>`),
    `<button type="button" class="mbnav-item" data-mbnav-more aria-expanded="false">
      <span class="mbnav-ico" aria-hidden="true">${BNAV_ICON.more}<span class="mbnav-badge" data-badge-more hidden></span></span>
      <span class="mbnav-lbl">Lainnya</span>
    </button>`,
  ].join('');

  // Bottom sheet untuk menu lanjutan, Chat & Forum, dan Mode Mudah
  const sheet = document.createElement('div');
  sheet.className = 'mbnav-sheet';
  sheet.hidden = true;
  const extraButtonsHTML = extraIds.map((id) => {
    const src = document.getElementById(id);
    if (!src) return '';
    const text = src.querySelector('.item-text')?.textContent?.trim() || src.textContent.trim();
    const svg = src.querySelector('svg')?.outerHTML || '';
    return `<button type="button" class="mbnav-sheet-item" data-sheet-menu="${esc(id)}">${svg}<span>${esc(text)}</span></button>`;
  }).join('');

  sheet.innerHTML = `
    <div class="mbnav-sheet-backdrop" data-close-sheet></div>
    <div class="mbnav-sheet-panel" role="dialog" aria-modal="true" aria-label="Menu lainnya">
      <div class="mbnav-sheet-head">
        <b>Menu lainnya</b>
        <button type="button" class="mnav-close" data-close-sheet aria-label="Tutup">&times;</button>
      </div>
      <div class="mbnav-sheet-list">
        ${extraButtonsHTML}
        <button type="button" class="mbnav-sheet-item" data-sheet-chat>
          ${BNAV_ICON.chat}<span>Chat &amp; Forum</span><span class="mbnav-sheet-badge" data-sheet-chat-badge hidden></span>
        </button>
        <a href="index.html" class="mbnav-sheet-item">
          ${BNAV_ICON.home}<span>Lihat katalog</span>
        </a>
      </div>
      <div class="mbnav-sheet-easy" data-sheet-easy-slot></div>
    </div>`;

  document.body.appendChild(nav);
  document.body.appendChild(sheet);
  document.body.classList.add('has-mbnav');

  const easySlot = sheet.querySelector('[data-sheet-easy-slot]');
  if (easySlot) {
    document.dispatchEvent(new CustomEvent('vendora:easy-mount', { detail: { slot: easySlot, extraClass: 'easy-toggle--drawer' } }));
  }

  const moreBtn = nav.querySelector('[data-mbnav-more]');
  const openSheet = () => {
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add('is-open'));
    moreBtn?.setAttribute('aria-expanded', 'true');
  };
  const closeSheet = () => {
    sheet.classList.remove('is-open');
    moreBtn?.setAttribute('aria-expanded', 'false');
    setTimeout(() => { sheet.hidden = true; }, 220);
  };

  moreBtn?.addEventListener('click', () => (sheet.hidden ? openSheet() : closeSheet()));
  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-sheet]')) { closeSheet(); return; }
    const mBtn = e.target.closest('[data-sheet-menu]');
    if (mBtn) {
      closeSheet();
      document.getElementById(mBtn.dataset.sheetMenu)?.click();
      return;
    }
    if (e.target.closest('[data-sheet-chat]')) {
      closeSheet();
      openChatFromBottomNav();
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });

  nav.querySelectorAll('[data-target-menu]').forEach((b) => {
    b.addEventListener('click', () => {
      if (!sheet.hidden) closeSheet();
      document.getElementById(b.dataset.targetMenu)?.click();
    });
  });

  // Sinkronkan tab aktif & visibilitas item (mis. saat Mode Mudah menyembunyikan Analitik/Tampilan)
  const syncActive = () => {
    const active = menu.querySelector('.sidebar-item.active');
    const activeId = active ? active.id : '';
    let matchedPrimary = false;
    nav.querySelectorAll('[data-target-menu]').forEach((b) => {
      const on = b.dataset.targetMenu === activeId;
      b.classList.toggle('is-active', on);
      if (on) matchedPrimary = true;
    });
    moreBtn?.classList.toggle('is-active', !matchedPrimary && extraIds.includes(activeId));
    sheet.querySelectorAll('[data-sheet-menu]').forEach((b) => {
      const src = document.getElementById(b.dataset.sheetMenu);
      b.classList.toggle('is-active', b.dataset.sheetMenu === activeId);
      b.hidden = !src || getComputedStyle(src).display === 'none';
    });
  };
  syncActive();
  new MutationObserver(syncActive).observe(menu, { attributes: true, subtree: true, attributeFilter: ['class', 'style'] });
  window.addEventListener('resize', syncActive);

  // Sinkronkan angka lencana pesanan / komplain / chat
  primary.forEach((p) => {
    if (p.badgeSel) mirrorBadge(p.badgeSel, nav.querySelector(`[data-badge-for="${p.id}"]`));
  });
  mirrorBadge('.cdock-badge', sheet.querySelector('[data-sheet-chat-badge]'));
  mirrorBadge(kind === 'admin' ? '#sidebar-reports-badge' : '.cdock-badge', nav.querySelector('[data-badge-more]'));
}
