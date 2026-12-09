// ─── Voucher toko (dasbor penjual) ──────────────────────────────────────────
// Penjual membuat, mengubah, menonaktifkan, dan menghapus voucher rukonya.
// Diskon ditanggung penjual: dipotong dari pendapatan ruko, bukan dari komisi platform.
import { BASE_URL } from "../config/api.js?v=20261221";
import { esc, fmtRp, fmtDate } from "../ui.js?v=20261221";

const $id = (id) => document.getElementById(id);
const statusDot = (text, tone) => `<span class="v-status${tone ? ` v-status--${tone}` : ''}">${esc(text)}</span>`;
const notify = (msg, type) => {
  if (window.showAlert) return window.showAlert(msg, type);
  const box = $id('alert-container') || document.body;
  const el = document.createElement('div');
  el.className = `alert alert-${type}`;
  el.textContent = msg;
  box.prepend(el);
  setTimeout(() => el.remove(), 4000);
};

let vouchers = [];
let editing = null;

/** Status tampilan voucher dari data server. */
function voucherState(v) {
  const now = Date.now();
  if (!v.active) return ['Nonaktif', ''];
  if (new Date(v.ends_at).getTime() < now) return ['Berakhir', 'bad'];
  if (new Date(v.starts_at).getTime() > now) return ['Terjadwal', 'warn'];
  if (v.used_count >= v.quota) return ['Kuota habis', 'bad'];
  return ['Aktif', 'good'];
}

function benefitText(v) {
  if (v.type === 'percent') return `${v.value}% (maks. ${fmtRp(v.max_discount)})`;
  return `Potongan ${fmtRp(v.value)}`;
}

const isoDate = (d) => {
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return '';
  // tanggal kalender WIB
  return new Date(t.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
};

function render() {
  const box = $id('seller-vouchers');
  if (!box) return;
  $id('voucher-count-badge') && ($id('voucher-count-badge').textContent = vouchers.length ? `${vouchers.length} voucher` : '');
  if (!vouchers.length) {
    box.innerHTML = `
      <div class="empty-state">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3 8a2 2 0 012-2h14a2 2 0 012 2v2a2 2 0 000 4v2a2 2 0 01-2 2H5a2 2 0 01-2-2v-2a2 2 0 000-4z"/><path d="M9 6v12" stroke-dasharray="2 2"/></svg>
        <h3>Belum ada voucher</h3>
        <p>Buat kode diskon untuk menarik pembeli. Potongan dibayar dari pendapatan rukomu.</p>
        <button type="button" class="btn-ink btn-ink--sm" data-voucher-new>Buat voucher</button>
      </div>`;
    return;
  }
  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Kode</th><th>Manfaat</th><th class="num">Min. belanja</th><th class="num">Terpakai</th><th>Berlaku</th><th>Status</th><th class="actions">Aksi</th></tr></thead>
        <tbody>${vouchers.map(v => {
          const [label, tone] = voucherState(v);
          return `
            <tr>
              <td data-label="Kode"><span class="voucher-code">${esc(v.code)}</span></td>
              <td data-label="Manfaat">${esc(benefitText(v))}</td>
              <td data-label="Min. belanja" class="num">${v.min_spend ? fmtRp(v.min_spend) : '–'}</td>
              <td data-label="Terpakai" class="num">${v.used_count}/${v.quota}<span class="sub">maks. ${v.per_buyer_limit}× per pembeli</span></td>
              <td data-label="Berlaku">${fmtDate(v.starts_at)} – ${fmtDate(v.ends_at)}</td>
              <td data-label="Status">${statusDot(label, tone)}</td>
              <td class="actions">
                <div class="row-actions">
                  <button class="btn-sm" type="button" data-voucher-edit="${esc(v.id)}">Ubah</button>
                  <button class="btn-sm" type="button" data-voucher-toggle="${esc(v.id)}">${v.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  ${v.used_count ? '' : `<button class="btn-sm btn-sm--danger" type="button" data-voucher-delete="${esc(v.id)}">Hapus</button>`}
                </div>
              </td>
            </tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
}

async function load() {
  const box = $id('seller-vouchers');
  try {
    const res = await fetch(`${BASE_URL}/shop/vouchers`).then(r => r.json());
    if (res.status !== 200) throw new Error(res.message);
    vouchers = res.data || [];
    render();
  } catch (e) {
    if (box) box.innerHTML = '<div class="table-empty">Voucher belum bisa dimuat. Muat ulang halaman.</div>';
  }
}

async function send(url, method, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.message || 'Permintaan gagal');
  return out;
}

function syncTypeFields() {
  const isPercent = $id('vc-type').value === 'percent';
  $id('vc-max-wrap').hidden = !isPercent;
  $id('vc-max').required = isPercent;
  $id('vc-value-prefix').textContent = isPercent ? '%' : 'Rp';
  $id('vc-value').max = isPercent ? '90' : '';
  $id('vc-value').placeholder = isPercent ? '10' : '15000';
}

function openForm(v = null) {
  editing = v;
  const form = $id('voucher-form');
  form.reset();
  $id('voucher-modal-title').textContent = v ? `Ubah voucher ${v.code}` : 'Buat voucher';
  $id('vc-code').disabled = !!v;
  const today = isoDate(new Date());
  const in30 = isoDate(new Date(Date.now() + 30 * 864e5));
  $id('vc-code').value = v ? v.code : '';
  $id('vc-type').value = v ? v.type : 'percent';
  $id('vc-value').value = v ? v.value : '';
  $id('vc-max').value = v && v.max_discount ? v.max_discount : '';
  $id('vc-min').value = v ? v.min_spend : '';
  $id('vc-quota').value = v ? v.quota : 100;
  $id('vc-per-buyer').value = v ? v.per_buyer_limit : 1;
  $id('vc-start').value = v ? isoDate(v.starts_at) : today;
  $id('vc-end').value = v ? isoDate(v.ends_at) : in30;
  $id('vc-error').hidden = true;
  syncTypeFields();
  $id('voucher-modal').classList.add('active');
  setTimeout(() => (v ? $id('vc-value') : $id('vc-code')).focus(), 60);
}

const closeForm = () => $id('voucher-modal')?.classList.remove('active');

/** Dipanggil saat ruko penjual sudah termuat. Aman dipanggil berulang. */
export function initSellerVouchers() {
  const view = $id('view-voucher');
  if (!view) return;
  load();
  if (view.dataset.bound) return;
  view.dataset.bound = '1';

  view.addEventListener('click', async (e) => {
    if (e.target.closest('[data-voucher-new]')) return openForm();
    const editBtn = e.target.closest('[data-voucher-edit]');
    if (editBtn) return openForm(vouchers.find(v => v.id === editBtn.dataset.voucherEdit));
    const toggle = e.target.closest('[data-voucher-toggle]');
    if (toggle) {
      const v = vouchers.find(x => x.id === toggle.dataset.voucherToggle);
      toggle.disabled = true;
      try {
        await send(`${BASE_URL}/shop/vouchers/${encodeURIComponent(v.id)}`, 'PATCH', { active: !v.active });
        notify(v.active ? `Voucher ${v.code} dinonaktifkan.` : `Voucher ${v.code} aktif lagi.`, 'success');
        await load();
      } catch (err) { notify(err.message, 'error'); toggle.disabled = false; }
      return;
    }
    const del = e.target.closest('[data-voucher-delete]');
    if (del) {
      const v = vouchers.find(x => x.id === del.dataset.voucherDelete);
      if (!confirm(`Hapus voucher ${v.code}? Tindakan ini tidak bisa dibatalkan.`)) return;
      del.disabled = true;
      try {
        await send(`${BASE_URL}/shop/vouchers/${encodeURIComponent(v.id)}`, 'DELETE');
        notify(`Voucher ${v.code} dihapus.`, 'success');
        document.dispatchEvent(new CustomEvent('vendora:onboarding-refresh'));
        await load();
      } catch (err) { notify(err.message, 'error'); del.disabled = false; }
    }
  });

  const modal = $id('voucher-modal');
  $id('voucher-close')?.addEventListener('click', closeForm);
  $id('voucher-cancel')?.addEventListener('click', closeForm);
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeForm(); });
  modal?.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeForm(); });
  $id('vc-type')?.addEventListener('change', syncTypeFields);
  $id('vc-code')?.addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  $id('voucher-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $id('vc-error');
    const num = (id) => parseFloat($id(id).value || '0') || 0;
    const body = {
      type: $id('vc-type').value,
      value: num('vc-value'),
      max_discount: num('vc-max'),
      min_spend: num('vc-min'),
      quota: parseInt($id('vc-quota').value, 10) || 0,
      per_buyer_limit: parseInt($id('vc-per-buyer').value, 10) || 0,
      starts_at: $id('vc-start').value,
      ends_at: $id('vc-end').value,
    };
    if (!editing) body.code = $id('vc-code').value.trim();
    const btn = $id('voucher-submit');
    btn.disabled = true;
    err.hidden = true;
    try {
      await send(editing ? `${BASE_URL}/shop/vouchers/${encodeURIComponent(editing.id)}` : `${BASE_URL}/shop/vouchers`, editing ? 'PATCH' : 'POST', body);
      notify(editing ? 'Voucher diperbarui.' : 'Voucher dibuat. Bagikan kodenya ke pembeli.', 'success');
      document.dispatchEvent(new CustomEvent('vendora:onboarding-refresh')); // daftar langkah awal
      closeForm();
      await load();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}

// ─── Gratis ongkir (ditanggung penjual) ─────────────────────────────────────
/** Isi & kirim pengaturan gratis ongkir. shop = data ruko dari /api/shop/mine. */
export function initSellerFreeShipping(shop) {
  const form = $id('freeship-form');
  if (!form || !shop) return;
  const fs = shop.free_shipping || {};
  const enabled = $id('fs-enabled');
  const min = $id('fs-min');
  const max = $id('fs-max');
  const label = $id('fs-enabled-label');

  const sync = () => {
    label.textContent = enabled.checked ? 'Aktif' : 'Nonaktif';
    form.classList.toggle('is-off', !enabled.checked);
    const m = parseFloat(min.value || '0') || 0;
    const x = parseFloat(max.value || '0') || 0;
    $id('fs-preview').textContent = enabled.checked && x > 0
      ? `Contoh: belanja ${m > 0 ? `mulai ${fmtRp(m)}` : 'berapa pun'} dengan kurir JNE (${fmtRp(18000)}) → pembeli bayar ongkir ${fmtRp(Math.max(0, 18000 - x))}, kamu menanggung ${fmtRp(Math.min(18000, x))}.`
      : 'Pembeli membayar ongkir penuh.';
  };
  if (!form.dataset.bound) {
    form.dataset.bound = '1';
    [enabled, min, max].forEach(el => el.addEventListener('input', sync));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $id('fs-error');
      const btn = $id('fs-submit');
      err.hidden = true;
      btn.disabled = true;
      try {
        const out = await send(`${BASE_URL}/shop/free-shipping`, 'PATCH', {
          enabled: enabled.checked,
          min_order: parseFloat(min.value || '0') || 0,
          max_subsidy: parseFloat(max.value || '0') || 0,
        });
        notify(out.message || 'Pengaturan disimpan.', 'success');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      } finally {
        btn.disabled = false;
      }
    });
  }
  enabled.checked = !!fs.enabled;
  min.value = fs.min_order || '';
  max.value = fs.max_subsidy || '';
  sync();
}
