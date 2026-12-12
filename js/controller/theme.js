// ─── Tampilan ruko (tema) ───────────────────────────────────────────────────
// Dipakai bersama oleh halaman toko publik (index.html?shop=…) dan pratinjau di
// dasbor penjual. Nilai dari penjual hanya dipasang lewat DOM API (textContent,
// setAttribute, style.setProperty) dan divalidasi ulang di sini. Tidak pernah innerHTML.
import { BASE_URL } from "../config/api.js?v=20261235";

const HEX = /^#[0-9a-f]{6}$/i;
const LAYOUTS = ['classic', 'banner', 'minimal'];
const httpsUrl = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
};

// Warna teks yang terbaca di atas warna latar (sama dengan aturan server, untuk pratinjau)
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export function readableOn(bg) {
  const white = '#ffffff', ink = '#14181f', black = '#000000';
  if (contrast(bg, white) >= 4.5 && contrast(bg, white) >= contrast(bg, ink)) return white;
  if (contrast(bg, ink) >= 4.5) return ink;
  return contrast(bg, white) >= contrast(bg, black) ? white : black;
}

const ICONS = {
  instagram: 'M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5zm5 5a5 5 0 100 10 5 5 0 000-10zm6-1.5a1 1 0 100 2 1 1 0 000-2z',
  tiktok: 'M16 3c.4 2.4 2 4 4.5 4.3v3a8 8 0 01-4.5-1.4V15a6 6 0 11-6-6v3.2a2.8 2.8 0 102.8 2.8V3z',
  website: 'M12 2a10 10 0 100 20 10 10 0 000-20zm0 0c2.5 2.7 4 6.2 4 10s-1.5 7.3-4 10m0-20C9.5 4.7 8 8.2 8 12s1.5 7.3 4 10M2 12h20',
};
const LABELS = { instagram: 'Instagram', tiktok: 'TikTok', website: 'Situs web' };

function svgIcon(type) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '15'); svg.setAttribute('height', '15'); svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[type]);
  if (type === 'website') { path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.8'); }
  else path.setAttribute('fill', 'currentColor');
  svg.appendChild(path);
  return svg;
}

/**
 * Terapkan tema ke header toko (.shop-head). theme = data "theme" dari API (boleh null).
 * scope = elemen tambahan yang ikut diberi CSS variable (mis. body untuk chip etalase).
 */
export function applyShopTheme(head, theme, { scope = null } = {}) {
  if (!head) return;
  // bersihkan penerapan sebelumnya (pratinjau dipanggil berulang)
  head.querySelectorAll('[data-theme-part]').forEach(el => el.remove());
  const avatar = head.querySelector('.shop-head-avatar');
  if (avatar && avatar.dataset.letter) avatar.textContent = avatar.dataset.letter;
  head.classList.remove('is-themed', ...LAYOUTS.map(l => `shop-head--${l}`));
  [head, scope].filter(Boolean).forEach(el => ['--shop-primary', '--shop-on-primary', '--shop-accent', '--shop-on-accent'].forEach(v => el.style.removeProperty(v)));
  if (scope) scope.classList.remove('has-shop-theme');
  if (!theme) return;

  const layout = LAYOUTS.includes(theme.layout) ? theme.layout : 'classic';
  head.classList.add('is-themed', `shop-head--${layout}`);
  const vars = {};
  if (HEX.test(theme.primary_color || '')) {
    vars['--shop-primary'] = theme.primary_color;
    vars['--shop-on-primary'] = HEX.test(theme.on_primary || '') ? theme.on_primary : readableOn(theme.primary_color);
  }
  if (HEX.test(theme.accent_color || '')) {
    vars['--shop-accent'] = theme.accent_color;
    vars['--shop-on-accent'] = HEX.test(theme.on_accent || '') ? theme.on_accent : readableOn(theme.accent_color);
  }
  [head, scope].filter(Boolean).forEach(el => Object.entries(vars).forEach(([k, v]) => el.style.setProperty(k, v)));
  if (scope && Object.keys(vars).length) scope.classList.add('has-shop-theme');

  // Banner (tidak dipakai tata letak minimal)
  const banner = httpsUrl(theme.banner_url || '');
  if (banner && layout !== 'minimal') {
    const cover = document.createElement('div');
    cover.className = 'shop-head-cover';
    cover.dataset.themePart = '1';
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.setAttribute('src', banner);
    img.addEventListener('error', () => cover.remove());
    cover.appendChild(img);
    head.prepend(cover);
  }
  // Logo menggantikan huruf awal
  const logo = httpsUrl(theme.logo_url || '');
  if (logo && avatar) {
    if (!avatar.dataset.letter) avatar.dataset.letter = avatar.textContent;
    const img = document.createElement('img');
    img.alt = '';
    img.setAttribute('src', logo);
    img.addEventListener('error', () => { avatar.textContent = avatar.dataset.letter; });
    avatar.textContent = '';
    avatar.appendChild(img);
  }
  const id = head.querySelector('.shop-head-id');
  if (id && theme.tagline) {
    const p = document.createElement('p');
    p.className = 'shop-head-tagline';
    p.dataset.themePart = '1';
    p.textContent = theme.tagline;
    id.querySelector('h1')?.after(p);
  }
  const social = (theme.social || []).filter(s => ICONS[s.type] && httpsUrl(s.url));
  if (id && social.length) {
    const box = document.createElement('div');
    box.className = 'shop-head-social';
    box.dataset.themePart = '1';
    social.forEach(s => {
      const a = document.createElement('a');
      a.href = httpsUrl(s.url);
      a.target = '_blank';
      a.rel = 'noopener noreferrer nofollow';
      a.setAttribute('aria-label', `${LABELS[s.type]} ${s.handle || ''}`.trim());
      a.appendChild(svgIcon(s.type));
      const span = document.createElement('span');
      span.textContent = s.type === 'website' ? (() => { try { return new URL(s.url).host; } catch { return 'Situs web'; } })() : `@${s.handle}`;
      a.appendChild(span);
      box.appendChild(a);
    });
    id.appendChild(box);
  }
}

// ─── Editor "Tampilan ruko" (seller.html) ───────────────────────────────────
const $id = (id) => document.getElementById(id);
const notify = (m, t) => window.showAlert && window.showAlert(m, t);

/** Data tema dari isian form, dalam bentuk yang sama dengan respons API (untuk pratinjau). */
function themeFromForm() {
  const v = (id) => ($id(id)?.value || '').trim();
  const handle = (s) => s.replace(/^@/, '');
  const primary = v('th-primary-hex').toLowerCase();
  const accent = v('th-accent-hex').toLowerCase();
  const social = [];
  if (v('th-instagram')) social.push({ type: 'instagram', handle: handle(v('th-instagram')), url: `https://instagram.com/${encodeURIComponent(handle(v('th-instagram')))}` });
  if (v('th-tiktok')) social.push({ type: 'tiktok', handle: handle(v('th-tiktok')), url: `https://www.tiktok.com/@${encodeURIComponent(handle(v('th-tiktok')))}` });
  if (v('th-website')) social.push({ type: 'website', handle: v('th-website'), url: v('th-website') });
  return {
    layout: (document.querySelector('input[name="th-layout"]:checked') || {}).value || 'classic',
    primary_color: HEX.test(primary) ? primary : '',
    accent_color: HEX.test(accent) ? accent : '',
    logo_url: v('th-logo'), banner_url: v('th-banner'), tagline: v('th-tagline'), social,
  };
}

export function initSellerTheme(shop) {
  const form = $id('theme-form');
  if (!form || !shop) return;
  const plan = shop.plan || {};
  const allowed = (plan.features || []).includes('customization');
  $id('theme-locked').hidden = allowed;
  form.hidden = !allowed;
  $id('theme-preview-wrap').classList.toggle('is-locked', !allowed);
  if (!allowed) {
    $id('theme-locked-plan').textContent = plan.name || 'Basic';
  }

  // Pratinjau memakai markup header toko yang sama dengan halaman publik
  const head = $id('theme-preview');
  head.querySelector('h1').textContent = shop.name || 'Ruko';
  const avatar = head.querySelector('.shop-head-avatar');
  avatar.textContent = (shop.name || '?').charAt(0).toUpperCase();
  avatar.dataset.letter = avatar.textContent;
  head.querySelector('.shop-head-desc').textContent = shop.description || '';

  const t = shop.theme_settings || {};
  const setColor = (base, val) => {
    $id(`${base}-hex`).value = val || '';
    if (HEX.test(val || '')) $id(base).value = val;
  };
  setColor('th-primary', t.primary_color || '#0b5d4b');
  setColor('th-accent', t.accent_color || '#f4b63d');
  const layout = form.querySelector(`input[name="th-layout"][value="${LAYOUTS.includes(t.layout) ? t.layout : 'classic'}"]`);
  if (layout) layout.checked = true;
  $id('th-logo').value = t.logo_url || '';
  $id('th-banner').value = t.banner_url || '';
  $id('th-tagline').value = t.tagline || '';
  $id('th-instagram').value = t.instagram ? `@${t.instagram}` : '';
  $id('th-tiktok').value = t.tiktok ? `@${t.tiktok}` : '';
  $id('th-website').value = t.website || '';

  const preview = () => {
    const th = themeFromForm();
    applyShopTheme(head, th);
    const c = $id('th-contrast');
    if (th.primary_color) {
      const on = readableOn(th.primary_color);
      c.textContent = `Teks di atas warna utama otomatis ${on === '#ffffff' ? 'putih' : 'gelap'} (kontras ${contrast(th.primary_color, on).toFixed(1)}:1).`;
    } else c.textContent = '';
    $id('th-tagline-count').textContent = `${$id('th-tagline').value.length}/120`;
  };
  preview();
  if (form.dataset.bound) return;
  form.dataset.bound = '1';

  // Pemilih warna & kolom hex saling sinkron
  ['th-primary', 'th-accent'].forEach(base => {
    $id(base).addEventListener('input', () => { $id(`${base}-hex`).value = $id(base).value; preview(); });
    $id(`${base}-hex`).addEventListener('input', () => {
      const v = $id(`${base}-hex`).value.trim();
      if (HEX.test(v)) $id(base).value = v.toLowerCase();
      preview();
    });
  });
  form.addEventListener('input', preview);
  form.addEventListener('change', preview);

  const save = async (body, okMsg) => {
    const err = $id('th-error');
    err.hidden = true;
    const res = await fetch(`${BASE_URL}/shop/theme`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { err.textContent = out.message || 'Gagal menyimpan tampilan'; err.hidden = false; return false; }
    notify(okMsg, 'success');
    document.dispatchEvent(new CustomEvent('vendora:onboarding-refresh')); // daftar langkah awal
    return true;
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $id('th-submit');
    btn.disabled = true;
    try {
      await save({
        primary_color: $id('th-primary-hex').value.trim(),
        accent_color: $id('th-accent-hex').value.trim(),
        layout: (form.querySelector('input[name="th-layout"]:checked') || {}).value || 'classic',
        logo_url: $id('th-logo').value.trim(),
        banner_url: $id('th-banner').value.trim(),
        tagline: $id('th-tagline').value.trim(),
        instagram: $id('th-instagram').value.trim(),
        tiktok: $id('th-tiktok').value.trim(),
        website: $id('th-website').value.trim(),
      }, 'Tampilan ruko disimpan. Pembeli langsung melihatnya di halaman tokomu.');
    } finally { btn.disabled = false; }
  });
  $id('th-reset')?.addEventListener('click', async () => {
    if (!confirm('Kembalikan tampilan ruko ke bawaan Vendora?')) return;
    if (await save({ reset: true }, 'Tampilan dikembalikan ke bawaan.')) {
      form.reset();
      setColor('th-primary', '#0b5d4b');
      setColor('th-accent', '#f4b63d');
      applyShopTheme(head, null);
    }
  });
}
