// ─── Mode Mudah: huruf & tombol lebih besar, tampilan lebih sederhana ───────
// Pilihan disimpan di perangkat. Kelas html.mode-mudah dipasang lebih awal oleh skrip kecil
// di <head> tiap halaman supaya tidak berkedip; gaya ada di css/theme.css.
export const EASY_KEY = 'vendora_mode_mudah';
const CLASS = 'mode-mudah';
function device() { try { return globalThis.localStorage; } catch { return null; } }

export function readEasyMode(storage = device()) {
  try { return storage.getItem(EASY_KEY) === '1'; } catch { return false; }
}
/** Mengembalikan false bila penyimpanan diblokir (mode tetap aktif untuk halaman ini saja). */
export function saveEasyMode(on, storage = device()) {
  try { storage.setItem(EASY_KEY, on ? '1' : '0'); return true; } catch { return false; }
}

export function initEasyMode(doc = document) {
  const root = doc.documentElement;
  if (doc.querySelector('[data-easy-toggle]')) return;
  root.classList.toggle(CLASS, readEasyMode());

  const makeButton = ({ compact = false, extraClass = '' } = {}) => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `easy-toggle${compact ? ' easy-toggle--compact' : ''}${extraClass ? ` ${extraClass}` : ''}`;
    btn.dataset.easyToggle = '';
    btn.dataset.easyCompact = compact ? '1' : '';
    return btn;
  };

  const paintAll = () => {
    const on = root.classList.contains(CLASS);
    doc.querySelectorAll('[data-easy-toggle]').forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      const compact = b.dataset.easyCompact === '1';
      b.textContent = compact ? (on ? 'Aa ✓' : 'Aa') : (on ? 'Mode biasa' : 'Mode Mudah');
      b.setAttribute('aria-label', on ? 'Matikan Mode Mudah (kembali ke tampilan biasa)' : 'Aktifkan Mode Mudah (huruf dan tombol lebih besar)');
      b.title = on ? 'Kembali ke tampilan biasa' : 'Perbesar huruf dan tombol, sederhanakan tampilan';
    });
  };

  const toggle = () => {
    const on = root.classList.toggle(CLASS);
    saveEasyMode(on);
    paintAll();
    doc.defaultView.dispatchEvent(new Event('resize')); // elemen yang diukur JS ikut menyesuaikan
  };

  const bind = (btn) => { btn.addEventListener('click', toggle); return btn; };

  const isWide = doc.defaultView.matchMedia('(min-width: 901px)').matches;
  const authTop = doc.querySelector('.auth-top');
  const consoleHead = doc.querySelector('.console-header-meta');
  const accHead = doc.querySelector('.acc-top-right');

  if (authTop) {
    // Halaman login: sejajar tombol kembali di pojok kanan atas (tidak pernah menutupi tombol Masuk)
    authTop.appendChild(bind(makeButton({ compact: !isWide, extraClass: 'easy-toggle--auth' })));
  } else if (accHead) {
    // Halaman akun / pesanan / wishlist: selalu rapi di header kanan atas
    accHead.prepend(bind(makeButton({ compact: !isWide })));
  } else if (consoleHead && isWide) {
    // Konsol penjual/admin desktop: di header kanan atas (di HP ada di sheet "Lainnya")
    consoleHead.prepend(bind(makeButton()));
  } else if (isWide) {
    // Storefront desktop: tetap mudah dijangkau di pojok kiri bawah layar lebar
    const btn = bind(makeButton({ extraClass: 'easy-toggle--float' }));
    doc.body.appendChild(btn);
  } else {
    // Layar HP (storefront / konsol): dipasang rapi ke dalam drawer/sheet oleh navkit.js
    // tanpa melayang menutupi konten atau tombol utama.
    doc.addEventListener('vendora:easy-mount', (e) => {
      const slot = e.detail && e.detail.slot;
      if (!slot || slot.querySelector('[data-easy-toggle]')) return;
      slot.appendChild(bind(makeButton({ extraClass: e.detail.extraClass || '' })));
      paintAll();
    });
  }

  paintAll();
}
