// ─── Sewa ruko (seller.html): paket, sewa baru & perpanjangan ───────────────
import { BASE_URL, updateSessionUser } from "../config/api.js?v=20261214";
import { esc, fmtRp, fmtDate } from "../ui.js?v=20261214";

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

// ── Pembayaran simulasi (sewa baru & perpanjangan) ──
export function openPayment(amount, title, onPaid) {
  const modal = $id('snap-modal');
  const amountEl = $id('snap-amount-display');
  if (!modal || !amountEl) { alertMsg('Jalur pembayaran tidak termuat. Muat ulang halaman.', 'error'); return; }
  const titleEl = $id('snap-title');
  if (titleEl) titleEl.textContent = title || 'Pembayaran';
  amountEl.textContent = fmtRp(amount);
  modal.classList.add('active');
  const closeBtn = $id('snap-close-btn');
  if (closeBtn) closeBtn.onclick = () => { modal.classList.remove('active'); alertMsg('Pembayaran dibatalkan.', 'error'); };
  window.snapProcess = async (method) => {
    const ok = await onPaid(method);
    if (ok !== false) modal.classList.remove('active');
  };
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
      <div><dt>Total sewa dibayar</dt><dd>${fmtRp(shop.rental_price || 0)}</dd></div>
    </dl>
    <div class="renew-box">
      <label for="renew-days">Perpanjang sewa</label>
      <div class="renew-row">
        <select id="renew-plan" aria-label="Paket saat perpanjang"><option value="${esc(plan.code || '')}">${esc(plan.name || 'Paket saat ini')}</option></select>
        <select id="renew-days">
          <option value="30">30 hari</option><option value="90">90 hari</option><option value="365">365 hari</option>
        </select>
        <button id="btn-renew-shop" type="button" class="btn-ink">Perpanjang</button>
      </div>
      <p class="renew-total">Total bayar <b id="renew-total">–</b></p>
      <p class="renew-hint" id="renew-hint" hidden></p>
    </div>`;

  const planSel = $id('renew-plan');
  const days = () => parseInt($id('renew-days').value, 10);
  let quote = null;
  const refresh = async () => {
    try {
      quote = await api(`/rent/quote?days=${days()}&plan=${encodeURIComponent(planSel.value)}`);
      $id('renew-total').textContent = fmtRp(quote.total);
      const hint = $id('renew-hint');
      const switching = planSel.value && planSel.value !== plan.code;
      hint.hidden = !switching;
      if (switching) hint.textContent = `Paket berubah ke ${quote.plan_name} mulai sekarang. Komisi & batas produk baru berlaku untuk pesanan berikutnya.`;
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
        await api(`/shop/${shop.id}/renew`, { method: 'PUT', body: { rental_days: q.days, plan: q.plan_code } });
        alertMsg(`Sewa ${q.plan_name} diperpanjang ${q.days} hari.`, 'success');
        onChange();
        return true;
      } catch (e) { alertMsg(e.message, 'error'); return false; }
    });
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

  const updateQuote = async () => {
    const total = $id('rent-total');
    try {
      quote = await api(`/rent/quote?days=${daysEl()}&plan=${encodeURIComponent(planEl())}&new=1`);
      total.textContent = fmtRp(quote.total);
      form.querySelectorAll('input[name="rent-plan"]').forEach(r => {
        const small = r.closest('label').querySelector('small');
        if (small) small.textContent = fmtRp(quote.daily_rate * parseInt(r.value, 10));
      });
      const trialEl = $id('rent-trial');
      const perks = [];
      if (quote.discount > 0) perks.push(`hemat ${fmtRp(quote.discount)}`);
      if (quote.trial_days > 0) perks.push(`+${quote.trial_days} hari gratis (total ${quote.total_days} hari)`);
      trialEl.hidden = !perks.length;
      trialEl.textContent = perks.length ? `Uji coba sewa pertama: ${perks.join(', ')}. Hanya berlaku sekali.` : '';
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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $id('shop-name').value.trim();
    const description = $id('shop-desc').value.trim();
    if (!name || !description) { alertMsg('Isi nama dan deskripsi toko dulu.', 'error'); return; }
    if (!quote) { alertMsg('Harga sewa belum termuat. Coba lagi.', 'error'); return; }
    const q = quote;
    openPayment(q.total, `Sewa ruko ${q.plan_name} ${q.days} hari`, async (method) => {
      try {
        const r = await api('/shop/rent', { method: 'POST', body: { name, description, rental_days: q.days, plan: q.plan_code } });
        updateSessionUser({ has_shop: true, shop_id: r.shop.id, shop_name: r.shop.name });
        alertMsg(`Pembayaran via ${method} berhasil. Ruko ${q.plan_name} menunggu verifikasi admin.`, 'success');
        onDone();
        return true;
      } catch (err) { alertMsg(err.message, 'error'); return false; }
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
