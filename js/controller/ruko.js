// ─── Sewa ruko (seller.html): paket, sewa baru & perpanjangan ───────────────
import { BASE_URL, updateSessionUser } from "../config/api.js?v=20261235";
import { esc, fmtRp, fmtDate } from "../ui.js?v=20261235";
import { CATEGORIES } from "../categories.js?v=20261235";
import { renderRentTemplateInfo } from "./readyshop.js?v=20261235";
import { getPaymentConfig, payShopRentalWithMidtrans } from "../midtrans.js?v=20261239";

const $id = (id) => document.getElementById(id);
const alertMsg = (msg, type) => window.showAlert && window.showAlert(msg, type);

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Permintaan gagal');
  return data.data;
}

/** Ruko milik pengguna yang sedang masuk, atau null. */
export async function loadMyShop() {
  try { return await api('/shop/mine'); } catch { return null; }
}

// ── Paket sewa ──
const FEATURE_LABELS = {
  voucher: 'Voucher toko',
  free_shipping: 'Gratis ongkir',
  customization: 'Kustomisasi tampilan ruko',
  analytics: 'Analitik penjual',
};
export const pctText = (rate) => `${(Math.round(Number(rate || 0) * 1000) / 10).toLocaleString('id-ID')}%`;
const productLimitText = (n) => (n > 0 ? `Maks. ${Number(n).toLocaleString('id-ID')} produk` : 'Produk tanpa batas');

let plansCache = null;
async function loadPlans() {
  if (!plansCache) plansCache = api('/plans').catch((e) => { plansCache = null; throw e; });
  return plansCache;
}

/** Kartu perbandingan paket (radio). */
function planCardsHTML(plans, selectedCode, trialAvailable) {
  return plans.map(p => {
    const trial = trialAvailable && (p.trial_days > 0 || p.first_rent_discount_percent > 0);
    return `
      <label class="plan-card${p.code === selectedCode ? ' is-selected' : ''}">
        <input type="radio" name="rent-plan-code" value="${esc(p.code)}" ${p.code === selectedCode ? 'checked' : ''}>
        <span class="plan-card-head">
          <b>${esc(p.name)}</b>
          ${p.is_default ? '<span class="plan-tag">Bawaan</span>' : ''}
        </span>
        <span class="plan-card-price">${fmtRp(p.price_per_month)}<small>/30 hari</small></span>
        ${p.description ? `<span class="plan-card-desc">${esc(p.description)}</span>` : ''}
        <ul class="plan-card-list">
          <li>Komisi ${pctText(p.commission_rate)} per pesanan</li>
          <li>${productLimitText(p.max_products)}</li>
          ${Object.keys(FEATURE_LABELS).map(f => `<li class="${(p.features || []).includes(f) ? '' : 'is-off'}">${FEATURE_LABELS[f]}</li>`).join('')}
        </ul>
        ${trial ? `<span class="plan-card-trial">${[p.trial_days > 0 ? `+${p.trial_days} hari gratis` : '', p.first_rent_discount_percent > 0 ? `diskon ${p.first_rent_discount_percent}% sewa pertama` : ''].filter(Boolean).join(' · ')}</span>` : ''}
      </label>`;
  }).join('');
}

// ── Pembayaran sewa baru & perpanjangan (Midtrans Snap bila aktif, fallback simulasi) ──
export async function openPayment(amount, title, onPaid, { shopId = '', kind = 'rent' } = {}) {
  const numAmount = Number(amount) || 0;
  // Uji coba gratis 100% (Rp 0) langsung diproses tanpa popup Midtrans
  if (numAmount <= 0) {
    await onPaid('Uji Coba Gratis');
    return;
  }

  try {
    const cfg = await getPaymentConfig();
    if (cfg && cfg.midtrans_enabled) {
      const out = await payShopRentalWithMidtrans({ amount: numAmount, title, shopId, kind });
      if (out.status === 'paid') {
        await onPaid('Midtrans');
      } else if (out.status === 'pending' || out.status === 'closed') {
        alertMsg('Pembayaran sewa di Midtrans belum selesai. Selesaikan pembayaran terlebih dahulu agar masa sewa diperbarui.', 'error');
      } else {
        alertMsg('Pembayaran Midtrans gagal atau dibatalkan.', 'error');
      }
      return;
    }
  } catch (err) {
    alertMsg(err.message || 'Gagal membuka Midtrans Snap.', 'error');
    return;
  }

  const modal = $id('snap-modal');
  const amountEl = $id('snap-amount-display');
  if (!modal || !amountEl) { alertMsg('Jalur pembayaran tidak termuat. Muat ulang halaman.', 'error'); return; }
  const titleEl = $id('snap-title');
  if (titleEl) titleEl.textContent = title || 'Pembayaran';
  amountEl.textContent = fmtRp(numAmount);
  modal.classList.add('active');
  const closeBtn = $id('snap-close-btn');
  if (closeBtn) closeBtn.onclick = () => { modal.classList.remove('active'); alertMsg('Pembayaran dibatalkan.', 'error'); };
  window.snapProcess = async (method) => {
    const ok = await onPaid(method);
    if (ok !== false) modal.classList.remove('active');
  };
}

// ── Kuota kategori (harga & kuota dihitung server; frontend hanya menampilkan) ──
const categoryLabel = (key) => (CATEGORIES.find(c => c.key === key) || {}).label || key;
const multText = (m) => `×${Number(m || 1).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
async function loadQuotas() { return api('/categories/quota'); }

/** Ringkasan kuota satu kategori untuk penjual. */
function quotaInfoText(q) {
  if (!q || q.unlimited) return 'Kategori ini tanpa batas kuota. Harga normal.';
  const surge = q.price_multiplier > 1 ? ` Harga sewa naik ${multText(q.price_multiplier)} karena kategori hampir penuh.` : '';
  return q.remaining_standard > 0
    ? `Sisa ${q.remaining_standard} dari ${q.total_slots} kursi.${surge}`
    : `Kuota kategori ini penuh (${q.occupied}/${q.total_slots}). Masuk daftar tunggu supaya admin tahu kamu menunggu kursi.`;
}

const daysLeft = (iso) => Math.ceil((new Date(iso) - new Date()) / 86400000);

/** Kartu "Sewa ruko": paket, masa berlaku, total dibayar, dan perpanjangan (bisa pindah paket). */
export function renderLeaseCard(shop, { onChange }) {
  const el = $id('lease-card');
  if (!el) return;
  const left = daysLeft(shop.rental_expires);
  const plan = shop.plan || {};

  el.innerHTML = `
    <div class="card-head">
      <div><h2 class="card-title">Sewa ruko</h2><p class="card-sub">Produkmu tampil di katalog selama masa sewa berjalan.</p></div>
    </div>
    <dl class="info-rows">
      <div><dt>Paket</dt><dd><b>${esc(plan.name || 'Basic')}</b> · komisi ${pctText(plan.commission_rate || 0.025)} · ${productLimitText(plan.max_products)}</dd></div>
      <div><dt>Berlaku sampai</dt><dd>${fmtDate(shop.rental_expires)} <span class="v-status v-status--${left < 0 ? 'bad' : left <= 7 ? 'warn' : 'good'}">${left < 0 ? `Lewat ${-left} hari` : `Sisa ${left} hari`}</span></dd></div>
      <div><dt>Total sewa dibayar</dt><dd>${fmtRp(shop.rental_price || 0)}${shop.price_multiplier > 1 ? ` <span class="sub">(pengali kuota ${multText(shop.price_multiplier)} terkunci)</span>` : ''}</dd></div>
      ${shop.category ? `<div><dt>Kategori</dt><dd>${esc(categoryLabel(shop.category))}</dd></div>` : ''}
    </dl>
    <div class="renew-box">
      <label for="renew-days">Perpanjang sewa</label>
      <div class="renew-row">
        <select id="renew-plan" aria-label="Paket saat perpanjang"><option value="${esc(plan.code || '')}">${esc(plan.name || 'Paket saat ini')}</option></select>
        <select id="renew-days">
          <option value="30">30 hari</option><option value="90">90 hari</option><option value="365">365 hari</option>
        </select>
        <button id="btn-renew-shop" type="button" class="btn-ink"${shop.status === 'suspended' ? ' disabled' : ''}>Perpanjang</button>
      </div>
      <p class="renew-total">Total bayar <b id="renew-total">–</b></p>
      ${shop.status === 'suspended' ? '<p class="renew-hint" style="color:#DC2626;">Ruko sedang ditangguhkan admin dan tidak dapat diperpanjang. Hubungi admin.</p>' : ''}
      <p class="renew-hint" id="renew-hint" hidden></p>
    </div>`;

  const planSel = $id('renew-plan');
  const days = () => parseInt($id('renew-days').value, 10);
  let quote = null;
  const refresh = async () => {
    try {
      const cat = shop.category ? `&category=${encodeURIComponent(shop.category)}` : '';
      quote = await api(`/rent/quote?days=${days()}&plan=${encodeURIComponent(planSel.value)}${cat}`);
      $id('renew-total').textContent = fmtRp(quote.total);
      const hint = $id('renew-hint');
      const switching = planSel.value && planSel.value !== plan.code;
      const notes = [];
      if (switching) notes.push(`Paket berubah ke ${quote.plan_name} mulai sekarang. Komisi & batas produk baru berlaku untuk pesanan berikutnya.`);
      if (quote.multiplier > 1) notes.push(`Termasuk pengali kuota kategori ${multText(quote.multiplier)} (dari ${fmtRp(quote.base_total)}).`);
      hint.hidden = !notes.length;
      hint.textContent = notes.join(' ');
    } catch (e) { $id('renew-total').textContent = '–'; }
  };
  loadPlans().then(d => {
    planSel.innerHTML = (d.plans || []).map(p => `<option value="${esc(p.code)}" ${p.code === plan.code ? 'selected' : ''}>${esc(p.name)} — ${fmtRp(p.price_per_month)}/30 hari</option>`).join('');
    refresh();
  }).catch(refresh);
  planSel.addEventListener('change', refresh);
  $id('renew-days').addEventListener('change', refresh);
  $id('btn-renew-shop').addEventListener('click', async () => {
    if (!quote) { alertMsg('Harga sewa belum termuat. Coba lagi.', 'error'); return; }
    const q = quote;
    openPayment(q.total, `Perpanjang ${q.plan_name} ${q.days} hari`, async () => {
      try {
        await api(`/shop/${shop.id}/renew`, { method: 'PUT', body: { rental_days: q.days, plan: q.plan_code, quoted_total: q.total } });
        alertMsg(`Sewa ${q.plan_name} diperpanjang ${q.days} hari.`, 'success');
        onChange();
        return true;
      } catch (e) { alertMsg(e.message, 'error'); refresh(); return false; }
    }, { shopId: shop.id, kind: 'renew' });
  });
}

/** Formulir sewa ruko baru (penjual yang belum punya ruko). */
export function initRentOnboarding({ onDone }) {
  const form = $id('rent-shop-form');
  if (!form || form.dataset.bound) return;
  form.dataset.bound = '1';
  let quote = null;
  let plans = [];
  let trialAvailable = true;
  const daysEl = () => parseInt((form.querySelector('input[name="rent-plan"]:checked') || {}).value || '30', 10);
  const planEl = () => (form.querySelector('input[name="rent-plan-code"]:checked') || {}).value || '';
  const catSel = $id('shop-category');
  const catEl = () => (catSel ? catSel.value : '');
  const submitBtn = form.querySelector('button[type="submit"]');
  const waitBtn = $id('btn-rent-waitlist');
  let quotas = { categories: [], my_waitlist: [] };
  if (catSel) catSel.innerHTML = '<option value="">Pilih kategori…</option>' +
    CATEGORIES.map(c => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');

  // Info kuota kategori terpilih: sisa kursi, pengali harga, tombol daftar tunggu bila penuh
  const renderQuota = () => {
    const info = $id('rent-quota-info');
    const q = (quotas.categories || []).find(x => x.category === catEl());
    const full = !!q && !q.unlimited && q.remaining_standard <= 0;
    if (info) { info.hidden = !catEl(); info.textContent = catEl() ? quotaInfoText(q) : ''; }
    if (submitBtn) submitBtn.disabled = full;
    if (waitBtn) {
      const waiting = (quotas.my_waitlist || []).includes(catEl());
      waitBtn.hidden = !full;
      waitBtn.dataset.waiting = waiting ? '1' : '';
      waitBtn.textContent = waiting ? 'Keluar dari daftar tunggu' : 'Masuk daftar tunggu';
    }
  };
  const refreshQuotas = async () => {
    try { quotas = await loadQuotas(); } catch { /* info kuota opsional; server tetap memeriksa */ }
    renderQuota();
  };
  waitBtn?.addEventListener('click', async () => {
    const cat = catEl();
    if (!cat) return;
    const leaving = waitBtn.dataset.waiting === '1';
    try {
      const r = await api(`/categories/${encodeURIComponent(cat)}/waitlist`, { method: leaving ? 'DELETE' : 'POST' });
      alertMsg(leaving ? 'Kamu keluar dari daftar tunggu.' : `Masuk daftar tunggu ${categoryLabel(cat)} (antrean ke-${r.position}).`, 'success');
    } catch (e) { alertMsg(e.message, 'error'); }
    refreshQuotas();
  });

  const updateQuote = async () => {
    const total = $id('rent-total');
    try {
      const cat = catEl() ? `&category=${encodeURIComponent(catEl())}` : '';
      quote = await api(`/rent/quote?days=${daysEl()}&plan=${encodeURIComponent(planEl())}&new=1${cat}`);
      total.textContent = fmtRp(quote.total);
      form.querySelectorAll('input[name="rent-plan"]').forEach(r => {
        const small = r.closest('label').querySelector('small');
        if (small) small.textContent = fmtRp(quote.daily_rate * parseInt(r.value, 10));
      });
      const trialEl = $id('rent-trial');
      const perks = [];
      if (quote.discount > 0) perks.push(`hemat ${fmtRp(quote.discount)}`);
      if (quote.trial_days > 0) perks.push(`+${quote.trial_days} hari gratis (total ${quote.total_days} hari)`);
      const notes = perks.length ? [`Uji coba sewa pertama: ${perks.join(', ')}. Hanya berlaku sekali.`] : [];
      if (quote.multiplier > 1) notes.push(`Termasuk pengali kuota ${multText(quote.multiplier)} (dari ${fmtRp(quote.base_total)}), terkunci selama masa sewa ini.`);
      trialEl.hidden = !notes.length;
      trialEl.textContent = notes.join(' ');
    } catch (e) { total.textContent = '–'; alertMsg(e.message, 'error'); }
  };

  const box = $id('plan-cards');
  loadPlans().then(d => {
    plans = d.plans || [];
    trialAvailable = d.trial_available !== false;
    const def = (plans.find(p => p.is_default) || plans[0] || {}).code;
    box.innerHTML = '<legend>Paket</legend>' + planCardsHTML(plans, def, trialAvailable);
    updateQuote();
  }).catch(() => { box.innerHTML = '<legend>Paket</legend><p class="plan-cards-empty">Paket belum bisa dimuat. Muat ulang halaman.</p>'; updateQuote(); });
  box.addEventListener('change', (e) => {
    if (!e.target.matches('input[name="rent-plan-code"]')) return;
    box.querySelectorAll('.plan-card').forEach(c => c.classList.toggle('is-selected', c.contains(e.target)));
    updateQuote();
  });
  form.querySelectorAll('input[name="rent-plan"]').forEach(r => r.addEventListener('change', updateQuote));
  catSel?.addEventListener('change', () => { renderQuota(); updateQuote(); renderRentTemplateInfo($id('rent-template-info'), catEl()); });
  refreshQuotas();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $id('shop-name').value.trim();
    const description = $id('shop-desc').value.trim();
    const category = catEl();
    if (!name || !description) { alertMsg('Isi nama dan deskripsi toko dulu.', 'error'); return; }
    if (!category) { alertMsg('Pilih kategori toko dulu.', 'error'); return; }
    if (!quote || quote.category !== category) { alertMsg('Harga sewa belum termuat. Coba lagi.', 'error'); return; }
    const q = quote;
    openPayment(q.total, `Sewa ruko ${q.plan_name} ${q.days} hari`, async (method) => {
      try {
        const r = await api('/shop/rent', { method: 'POST', body: { name, description, category, rental_days: q.days, plan: q.plan_code, quoted_total: q.total } });
        updateSessionUser({ role: 'seller', has_shop: true, shop_id: r.shop.id, shop_name: r.shop.name });
        alertMsg(`Pembayaran via ${method} berhasil. Ruko ${q.plan_name} langsung aktif dan siap berjualan!`, 'success');
        onDone();
        return true;
      } catch (err) { alertMsg(err.message, 'error'); refreshQuotas(); updateQuote(); return false; }
    });
  });
}

// ─── Konsol admin: kelola paket sewa ────────────────────────────────────────
export async function initAdminPlans() {
  const box = $id('admin-plans');
  if (!box) return;
  let plans = [];
  const render = () => {
    box.innerHTML = plans.length ? `
      <table class="data-table">
        <thead><tr><th>Paket</th><th class="num">Harga /30 hari</th><th class="num">Komisi</th><th class="num">Maks. produk</th><th>Uji coba</th><th>Fitur</th><th>Status</th><th class="actions">Aksi</th></tr></thead>
        <tbody>${plans.map(p => `
          <tr>
            <td><span class="strong">${esc(p.name)}</span><span class="sub">${esc(p.code)}${p.is_default ? ' · bawaan' : ''}</span></td>
            <td class="num">${fmtRp(p.price_per_month)}</td>
            <td class="num">${pctText(p.commission_rate)}</td>
            <td class="num">${p.max_products > 0 ? Number(p.max_products).toLocaleString('id-ID') : '∞'}</td>
            <td>${p.trial_days ? `${p.trial_days} hari` : '–'}${p.first_rent_discount_percent ? `<span class="sub">diskon ${p.first_rent_discount_percent}%</span>` : ''}</td>
            <td><span class="sub">${(p.features || []).map(f => esc(FEATURE_LABELS[f] || f)).join(', ') || '–'}</span></td>
            <td>${p.active ? '<span class="v-status v-status--good">Aktif</span>' : '<span class="v-status">Nonaktif</span>'}</td>
            <td class="actions"><div class="row-actions"><button class="btn-sm" type="button" data-plan-edit="${esc(p.id)}">Ubah</button></div></td>
          </tr>`).join('')}</tbody>
      </table>` : '<div class="table-empty">Belum ada paket.</div>';
  };
  const load = async () => {
    try { plans = (await api('/plans?all=1')).plans || []; render(); }
    catch (e) { box.innerHTML = `<div class="table-empty">${esc(e.message)}</div>`; }
  };
  load();
  if (box.dataset.bound) return;
  box.dataset.bound = '1';

  const modal = $id('plan-modal');
  const form = $id('plan-form');
  let editing = null;
  const close = () => modal.classList.remove('active');
  const open = (p) => {
    editing = p;
    form.reset();
    $id('plan-modal-title').textContent = p ? `Ubah paket ${p.name}` : 'Tambah paket';
    $id('pl-code').disabled = !!p;
    $id('pl-code').value = p ? p.code : '';
    $id('pl-name').value = p ? p.name : '';
    $id('pl-desc').value = p ? (p.description || '') : '';
    $id('pl-price').value = p ? p.price_per_month : '';
    $id('pl-commission').value = p ? Math.round(p.commission_rate * 1000) / 10 : 2.5;
    $id('pl-max').value = p ? p.max_products : 0;
    $id('pl-trial').value = p ? p.trial_days : 0;
    $id('pl-discount').value = p ? p.first_rent_discount_percent : 0;
    $id('pl-active').checked = p ? p.active : true;
    $id('pl-default').checked = p ? p.is_default : false;
    form.querySelectorAll('input[name="pl-feature"]').forEach(cb => { cb.checked = p ? (p.features || []).includes(cb.value) : true; });
    $id('pl-error').hidden = true;
    modal.classList.add('active');
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-plan-edit]');
    if (b) open(plans.find(p => p.id === b.dataset.planEdit));
  });
  $id('btn-add-plan')?.addEventListener('click', () => open(null));
  $id('plan-close')?.addEventListener('click', close);
  $id('plan-cancel')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => { if (e.target === modal) close(); });
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const num = (id) => parseFloat($id(id).value || '0') || 0;
    const body = {
      name: $id('pl-name').value.trim(),
      description: $id('pl-desc').value.trim(),
      price_per_month: num('pl-price'),
      commission_rate: Math.round(num('pl-commission') * 10) / 1000,
      max_products: parseInt($id('pl-max').value || '0', 10) || 0,
      trial_days: parseInt($id('pl-trial').value || '0', 10) || 0,
      first_rent_discount_percent: parseInt($id('pl-discount').value || '0', 10) || 0,
      active: $id('pl-active').checked,
      is_default: $id('pl-default').checked,
      features: [...form.querySelectorAll('input[name="pl-feature"]:checked')].map(cb => cb.value),
    };
    if (!editing) body.code = $id('pl-code').value.trim().toLowerCase();
    const btn = $id('plan-submit');
    btn.disabled = true;
    try {
      await api(editing ? `/admin/plans/${editing.id}` : '/admin/plans', { method: editing ? 'PATCH' : 'POST', body });
      alertMsg(editing ? 'Paket diperbarui. Berlaku untuk pesanan & perpanjangan berikutnya.' : 'Paket dibuat.', 'success');
      plansCache = null;
      close();
      load();
    } catch (err) {
      $id('pl-error').textContent = err.message;
      $id('pl-error').hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}

// ─── Konsol admin: kuota kategori & daftar tunggu ───────────────────────────
export async function initAdminCategoryQuotas() {
  const box = $id('admin-category-quotas');
  const waitBox = $id('admin-category-waitlist');
  if (!box) return;
  const load = async () => {
    try {
      const [q, wl] = await Promise.all([loadQuotas(), api('/admin/category-waitlist')]);
      const waiting = {};
      (wl || []).forEach(w => { waiting[w.category] = (waiting[w.category] || 0) + 1; });
      box.innerHTML = `
        <table class="data-table">
          <thead><tr><th>Kategori</th><th class="num">Terisi</th><th class="num">Total kursi</th><th class="num">Cadangan terpercaya</th><th class="num">Sisa biasa</th><th class="num">Pengali</th><th class="num">Antrean</th><th class="actions">Aksi</th></tr></thead>
          <tbody>${(q.categories || []).map(c => `
            <tr data-cat="${esc(c.category)}">
              <td><span class="strong">${esc(categoryLabel(c.category))}</span><span class="sub">${esc(c.category)}</span></td>
              <td class="num">${c.occupied}</td>
              <td class="num"><input type="number" min="0" class="form-control" style="width:80px" data-q-total value="${c.total_slots}" aria-label="Total kursi ${esc(c.category)}"></td>
              <td class="num"><input type="number" min="0" class="form-control" style="width:80px" data-q-premium value="${c.premium_slots}" aria-label="Kursi cadangan ${esc(c.category)}"></td>
              <td class="num">${c.unlimited ? '∞' : c.remaining_standard}</td>
              <td class="num">${multText(c.price_multiplier)}</td>
              <td class="num">${waiting[c.category] || 0}</td>
              <td class="actions"><div class="row-actions">
                <button class="btn-sm" type="button" data-q-save>Simpan</button>
                ${c.unlimited ? '' : '<button class="btn-sm btn-sm--danger" type="button" data-q-del>Hapus</button>'}
              </div></td>
            </tr>`).join('')}</tbody>
        </table>`;
      if (waitBox) waitBox.innerHTML = (wl || []).length ? `
        <table class="data-table">
          <thead><tr><th>Kategori</th><th class="num">Antrean</th><th>Penjual</th><th>Sejak</th></tr></thead>
          <tbody>${wl.map(w => `<tr><td>${esc(categoryLabel(w.category))}</td><td class="num">${w.position}</td><td>${esc(w.user_name || '–')}</td><td>${fmtDate(w.created_at)}</td></tr>`).join('')}</tbody>
        </table>` : '<div class="table-empty">Belum ada penjual di daftar tunggu.</div>';
    } catch (e) { box.innerHTML = `<div class="table-empty">${esc(e.message)}</div>`; }
  };
  load();
  if (box.dataset.bound) return;
  box.dataset.bound = '1';
  box.addEventListener('click', async (e) => {
    const row = e.target.closest('tr[data-cat]');
    if (!row) return;
    const cat = encodeURIComponent(row.dataset.cat);
    try {
      if (e.target.closest('[data-q-save]')) {
        const total = parseInt(row.querySelector('[data-q-total]').value || '0', 10) || 0;
        const premium = parseInt(row.querySelector('[data-q-premium]').value || '0', 10) || 0;
        await api(`/admin/category-quotas/${cat}`, { method: 'PUT', body: { total_slots: total, premium_slots: premium } });
        alertMsg('Kuota disimpan. Ruko yang sudah ada terpengaruh saat perpanjangan berikutnya.', 'success');
      } else if (e.target.closest('[data-q-del]')) {
        await api(`/admin/category-quotas/${cat}`, { method: 'DELETE' });
        alertMsg('Kuota dihapus. Kategori kembali tanpa batas.', 'success');
      } else return;
      load();
    } catch (err) { alertMsg(err.message, 'error'); }
  });
}
