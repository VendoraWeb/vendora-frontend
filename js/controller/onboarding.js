// ─── Langkah awal penjual & rekening penarikan (seller.html, Fase 2.4) ───────
// Status langkah dihitung server (GET /shop/mine -> onboarding). Modul ini hanya
// menampilkan, menautkan ke panel terkait, dan memuat ulang setelah ada perubahan
// (event "vendora:onboarding-refresh" dikirim modul produk, voucher, tema, rekening).
import { BASE_URL } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";

const $id = (id) => document.getElementById(id);
const notify = (msg, type) => window.showAlert && window.showAlert(msg, type);
export const REFRESH_EVENT = 'vendora:onboarding-refresh';

let payout = null;          // rekening tersimpan (versi tersamar dari server)
let bound = false;

/** Rekening penarikan tersimpan (tersamar) atau null. */
export const savedPayout = () => payout;

/** Minta daftar langkah awal dimuat ulang (dipanggil setelah simpan berhasil di modul lain). */
export const requestOnboardingRefresh = () => document.dispatchEvent(new CustomEvent(REFRESH_EVENT));

const ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ICON_LOCK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>';

const ACTION_LABEL = {
  shop_active: 'Lihat sewa', first_product: 'Tambah produk', theme: 'Atur tampilan',
  payout: 'Atur rekening', first_voucher: 'Buat voucher',
};

function renderPayoutSummary() {
  const el = $id('payout-summary');
  if (!el) return;
  el.textContent = payout
    ? `${payout.bank_name} · ${payout.account_number_masked} · a.n. ${payout.account_holder}`
    : 'Belum diatur';
  el.classList.toggle('is-empty', !payout);
  const btn = document.querySelector('#payout-row [data-open-payout]');
  if (btn) btn.textContent = payout ? 'Ubah' : 'Atur rekening';
}

function renderOnboarding(o) {
  const card = $id('onboarding-card');
  if (!card) return;
  if (!o || !Array.isArray(o.steps) || o.complete) { card.hidden = true; return; }
  card.hidden = false;
  $id('onb-count').textContent = `${o.done} dari ${o.total} selesai`;
  const bar = $id('onb-bar');
  bar.setAttribute('aria-valuemax', String(o.total));
  bar.setAttribute('aria-valuenow', String(o.done));
  $id('onb-bar-fill').style.width = `${o.total ? Math.round((o.done / o.total) * 100) : 0}%`;

  // Langkah belum selesai yang pertama ditonjolkan sebagai langkah berikutnya
  const next = o.steps.find(s => !s.done && !s.locked);
  $id('onb-list').innerHTML = o.steps.map((s, i) => {
    const state = s.done ? 'is-done' : s.locked ? 'is-locked' : (s === next ? 'is-next' : '');
    const mark = s.done ? ICON_CHECK : s.locked ? ICON_LOCK : String(i + 1);
    const status = s.done ? 'Selesai' : s.locked ? 'Opsional, terkunci' : 'Belum selesai';
    const action = s.done ? ''
      : s.locked ? `<button type="button" class="btn-line btn-line--sm" data-onb-target="menu-ruko">Lihat paket</button>`
        : `<button type="button" class="${s === next ? 'btn-ink btn-ink--sm' : 'btn-line btn-line--sm'}" data-onb-target="${esc(s.target)}">${esc(ACTION_LABEL[s.key] || 'Buka')}</button>`;
    return `<li class="onb-step ${state}" style="--i:${i}">
      <span class="onb-mark" aria-hidden="true">${mark}</span>
      <div class="onb-text">
        <b>${esc(s.title)}<span class="sr-only">: ${status}</span></b>
        <small>${esc(s.hint)}</small>
      </div>
      ${action}
    </li>`;
  }).join('');
}

function goTo(target) {
  if (target === 'payout') return openPayoutModal();
  if (target === 'add-product') {
    window.sellerShowSection && window.sellerShowSection('menu-produk');
    const btn = [...document.querySelectorAll('[data-open-add-product]')].find(b => !b.disabled);
    if (btn) btn.click();
    else notify('Produk bisa ditambahkan setelah ruko aktif (diverifikasi admin).', 'error');
    return;
  }
  if (target && target.startsWith('menu-') && window.sellerShowSection) window.sellerShowSection(target);
}

// ── Modal rekening ──
function openPayoutModal() {
  const modal = $id('payout-modal');
  if (!modal) return;
  $id('payout-error').hidden = true;
  $id('payout-bank').value = payout ? payout.bank_name : '';
  $id('payout-holder').value = payout ? payout.account_holder : '';
  $id('payout-number').value = '';   // nomor lengkap tidak pernah dikirim balik oleh server
  $id('payout-number').placeholder = payout ? `Tersimpan: ${payout.account_number_masked}. Isi ulang untuk mengubah` : '6–20 digit';
  modal.classList.add('active');
  setTimeout(() => (payout ? $id('payout-number') : $id('payout-bank')).focus(), 50);
}
const closePayoutModal = () => $id('payout-modal')?.classList.remove('active');
export { openPayoutModal };

function bindOnce() {
  if (bound) return;
  bound = true;
  $id('onb-list')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-onb-target]');
    if (b) goTo(b.dataset.onbTarget);
  });
  document.querySelectorAll('[data-open-payout]').forEach(b => b.addEventListener('click', openPayoutModal));
  document.querySelectorAll('[data-close-payout]').forEach(b => b.addEventListener('click', closePayoutModal));
  const modal = $id('payout-modal');
  modal?.addEventListener('click', (e) => { if (e.target === modal) closePayoutModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePayoutModal(); });

  $id('payout-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $id('payout-error');
    const btn = $id('payout-submit');
    err.hidden = true;
    btn.disabled = true;
    try {
      const res = await fetch(`${BASE_URL}/shop/payout-account`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bank_name: $id('payout-bank').value,
          account_number: $id('payout-number').value,
          account_holder: $id('payout-holder').value,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.message || 'Gagal menyimpan rekening');
      payout = out.data || null;
      $id('payout-number').value = '';
      renderPayoutSummary();
      closePayoutModal();
      notify('Rekening penarikan disimpan.', 'success');
      requestOnboardingRefresh();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  document.addEventListener(REFRESH_EVENT, async () => {
    try {
      const res = await fetch(`${BASE_URL}/shop/mine`);
      const out = await res.json();
      if (res.ok && out.data) {
        payout = out.data.payout_account || null;
        renderPayoutSummary();
        renderOnboarding(out.data.onboarding);
      }
    } catch { /* daftar tetap seperti sebelumnya */ }
  });
}

/** Dipanggil dari dashboard setelah data ruko termuat. */
export function initSellerOnboarding(shop) {
  bindOnce();
  payout = (shop && shop.payout_account) || null;
  renderPayoutSummary();
  renderOnboarding(shop && shop.onboarding);
}
