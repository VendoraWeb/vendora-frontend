// ─── Ruko Siap Pakai (Kebaruan 2): foto, stok, dan tambah produk dari daftar bawaan ──
// Template jenis usaha & deskripsi otomatis dihitung server (controller/ready_shop.go);
// modul ini hanya menampilkan dan mengirim pilihan penjual.
import { BASE_URL, authHeaders } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";
import { compressImage } from "./chat.js?v=20261235";

export const MAX_PHOTOS = 10;
export const LOW_STOCK = 5;
const $id = (id) => document.getElementById(id);
const alertMsg = (msg, type) => window.showAlert && window.showAlert(msg, type);

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method, headers: authHeaders({ 'Content-Type': 'application/json' }), body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Permintaan gagal');
  return data.data;
}

/** Perkecil foto di perangkat lalu unggah; hasilnya URL foto di server. */
export async function uploadPhotoFile(file) {
  const dataUrl = await compressImage(file);
  const out = await api('/media/upload', { method: 'POST', body: { image: dataUrl } });
  if (!out || !out.path) throw new Error('Gagal mengunggah foto.');
  return `${BASE_URL}${out.path}`;
}

// ── Kolom foto: Ambil foto (kamera HP) + Pilih dari galeri, maks 10 ──
export function mountPhotoField(el, { max = MAX_PHOTOS, onChange } = {}) {
  if (!el) return { get: () => [], set: () => {}, clear: () => {}, busy: () => false };
  let photos = [];
  let busy = false;
  let batch = 0; // naik saat form diganti/dikosongkan, agar unggahan lama tidak nyasar ke produk lain
  el.classList.add('photo-field');
  el.innerHTML = `
    <div class="photo-tiles" aria-live="polite"></div>
    <div class="photo-actions">
      <label class="btn-line btn-sm photo-btn">Ambil foto
        <input type="file" accept="image/*" capture="environment" hidden data-photo-camera>
      </label>
      <label class="btn-line btn-sm photo-btn">Pilih dari galeri
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-photo-gallery>
      </label>
      <span class="form-hint" data-photo-hint></span>
    </div>`;
  const tiles = el.querySelector('.photo-tiles');
  const hint = el.querySelector('[data-photo-hint]');
  const render = () => {
    tiles.innerHTML = photos.map((src, i) => `
      <div class="photo-tile">
        <img src="${esc(src)}" alt="Foto ${i + 1}" loading="lazy">
        ${i === 0 ? '<span class="photo-main">Utama</span>' : ''}
        <button type="button" class="photo-del" data-del="${i}" aria-label="Hapus foto ${i + 1}">&times;</button>
      </div>`).join('') || '<div class="photo-empty">Belum ada foto. Wajib minimal 1 foto asli barangmu.</div>';
    hint.textContent = busy ? 'Mengunggah…' : `${photos.length}/${max} foto`;
    el.querySelectorAll('input[type=file]').forEach(i => { i.disabled = busy || photos.length >= max; });
    if (onChange) onChange(photos.slice());
  };
  const addFiles = async (files) => {
    const room = max - photos.length;
    const list = [...files].slice(0, room);
    if (files.length > room) alertMsg(`Maksimal ${max} foto per produk.`, 'error');
    if (!list.length) return;
    const mine = batch;
    busy = true; render();
    for (const f of list) {
      try {
        const url = await uploadPhotoFile(f);
        if (mine !== batch) return;
        photos.push(url); render();
      } catch (e) {
        if (mine !== batch) return;
        alertMsg(e.message || 'Gagal mengunggah foto.', 'error');
      }
    }
    busy = false; render();
  };
  el.addEventListener('change', (e) => {
    if (e.target.matches('input[type=file]') && e.target.files) { addFiles(e.target.files); e.target.value = ''; }
  });
  el.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) { photos.splice(Number(del.dataset.del), 1); render(); }
  });
  render();
  return {
    get: () => photos.slice(),
    set: (arr) => { batch++; busy = false; photos = (arr || []).filter(Boolean).slice(0, max); render(); },
    clear: () => { batch++; busy = false; photos = []; render(); },
    busy: () => busy,
  };
}

// ── Stok dengan tombol −/+, pilihan cepat, dan peringatan stok menipis ──
export function mountStockStepper(input, { low = LOW_STOCK } = {}) {
  if (!input || input.dataset.stepper) return;
  input.dataset.stepper = '1';
  const wrap = document.createElement('div');
  wrap.className = 'stock-stepper';
  input.parentNode.insertBefore(wrap, input);
  wrap.innerHTML = `
    <div class="stepper-row">
      <button type="button" class="stepper-btn" data-step="-1" aria-label="Kurangi stok">−</button>
      <span class="stepper-slot"></span>
      <button type="button" class="stepper-btn" data-step="1" aria-label="Tambah stok">+</button>
      <span class="stepper-quick">${[5, 10, 20].map(n => `<button type="button" class="chip-btn" data-set="${n}">${n}</button>`).join('')}</span>
    </div>
    <span class="stock-low" hidden>Stok menipis</span>`;
  wrap.querySelector('.stepper-slot').appendChild(input);
  const lowEl = wrap.querySelector('.stock-low');
  const sync = () => {
    const v = parseInt(input.value, 10);
    lowEl.hidden = !(Number.isFinite(v) && v <= low);
    lowEl.textContent = v === 0 ? 'Stok habis' : 'Stok menipis';
  };
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step],[data-set]');
    if (!b) return;
    const cur = parseInt(input.value, 10) || 0;
    const next = b.dataset.set ? Number(b.dataset.set) : Math.max(0, cur + Number(b.dataset.step));
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  input.addEventListener('input', sync);
  sync();
}

// ── Template jenis usaha ──
const tplCache = {};
export function loadTemplate(category) {
  if (!category) return Promise.reject(new Error('Kategori ruko belum dipilih'));
  if (!tplCache[category]) tplCache[category] = api(`/shop-templates/${encodeURIComponent(category)}`).catch((e) => { delete tplCache[category]; throw e; });
  return tplCache[category];
}

/** Ringkasan template di form sewa ruko. */
export async function renderRentTemplateInfo(el, category) {
  if (!el) return;
  el.dataset.category = category || '';
  if (!category) { el.hidden = true; return; }
  try {
    const { template } = await loadTemplate(category);
    if (el.dataset.category !== category) return;
    el.hidden = false;
    el.textContent = template.items.length
      ? `Ruko Siap Pakai: ${template.name}. ${template.groups.length} kelompok, ${template.items.length} barang siap dipilih. Kamu tinggal isi harga, stok, dan foto.`
      : `Ruko Siap Pakai: isian umum (ukuran, bahan, kondisi) dengan deskripsi otomatis.`;
  } catch { if (el.dataset.category === category) el.hidden = true; }
}

export function describe(category, group, name, fields) {
  return api('/shop-templates/describe', { method: 'POST', body: { category, group, name, fields } }).then(d => d.description);
}

// ── Modal "Tambah dari daftar siap pakai" ──
let rsState = null;
export function initReadyShop({ shop, onSaved }) {
  const modal = $id('ready-shop-modal');
  const body = $id('ready-shop-body');
  if (!modal || !body || !shop) return;
  // Dipanggil ulang tiap data ruko dimuat: cukup perbarui ruko & callback.
  if (rsState) {
    if (rsState.shop.category !== shop.category) rsState.reset();
    rsState.shop = shop; rsState.onSaved = onSaved;
    return;
  }
  const state = rsState = { shop, onSaved, reset: () => { tpl = null; rows.clear(); body.innerHTML = ''; } };
  const close = () => modal.classList.remove('active');
  $id('ready-shop-close')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-ready-shop]');
    if (!btn || btn.disabled) return;
    modal.classList.add('active');
    render();
  });

  let tpl = null;
  const rows = new Map(); // kunci barang → { el, photo }

  const fieldInput = (f, value) => f.options && f.options.length
    ? `<select class="form-control" data-field="${esc(f.key)}"><option value="">${esc(f.label)}…</option>${f.options.map(o => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
    : `<input type="text" class="form-control" data-field="${esc(f.key)}" placeholder="${esc(f.label)}" value="${esc(value || '')}" maxlength="80">`;

  const rowHTML = (item, group) => `
    <div class="rs-row" data-key="${esc(item.key)}">
      <div class="rs-row-head"><b>${esc(item.name || 'Produk baru')}</b><span class="sub">${esc(group.name)}</span></div>
      <label>Nama produk<input type="text" class="form-control" data-name maxlength="120" value="${esc(item.name)}" placeholder="contoh: Rak bumbu kayu"></label>
      <div class="rs-fields">${group.fields.map(f => fieldInput(f, (item.fields || {})[f.key])).join('')}</div>
      <div class="rs-grid">
        <label>Harga<div class="input-prefix"><span>Rp</span><input type="number" min="1" class="form-control" data-price placeholder="contoh 15000"></div></label>
        <label>Stok<input type="number" min="0" class="form-control" data-stock value="10"></label>
      </div>
      <div data-photo></div>
      <label>Deskripsi <span class="label-opt">(otomatis, boleh diubah)</span>
        <textarea class="form-control" rows="4" data-desc></textarea></label>
      <div class="rs-row-foot">
        <button type="button" class="btn-line btn-sm" data-redesc>Buat ulang deskripsi</button>
        <span class="rs-status" data-status></span>
      </div>
    </div>`;

  const readFields = (el) => Object.fromEntries([...el.querySelectorAll('[data-field]')].map(i => [i.dataset.field, i.value.trim()]));
  const nameOf = (r) => r.el.querySelector('[data-name]').value.trim();
  // Deskripsi yang sudah diketik penjual tidak ditimpa, kecuali lewat "Buat ulang deskripsi".
  const refreshDesc = async (r, force = false) => {
    if (r.edited && !force) return;
    const seq = r.seq = (r.seq || 0) + 1;
    try {
      const text = await describe(state.shop.category, r.item.group, nameOf(r), readFields(r.el));
      if (seq !== r.seq || (r.edited && !force)) return;
      r.el.querySelector('[data-desc]').value = text;
      r.edited = false;
    }
    catch (e) { r.el.querySelector('[data-status]').textContent = e.message; }
  };

  const openRow = (item, group) => {
    const box = $id('rs-selected');
    const wrap = document.createElement('div');
    wrap.innerHTML = rowHTML(item, group);
    const el = wrap.firstElementChild;
    box.appendChild(el);
    const r = { el, item, photo: mountPhotoField(el.querySelector('[data-photo]')) };
    mountStockStepper(el.querySelector('[data-stock]'));
    el.querySelector('[data-redesc]').addEventListener('click', () => refreshDesc(r, true));
    el.querySelector('[data-desc]').addEventListener('input', () => { r.edited = true; });
    el.querySelectorAll('[data-field],[data-name]').forEach(i => i.addEventListener('change', () => refreshDesc(r)));
    rows.set(item.key, r);
    refreshDesc(r);
    updateCount();
  };
  const closeRow = (key) => { const r = rows.get(key); if (r) { r.el.remove(); rows.delete(key); } updateCount(); };
  const updateCount = () => { const c = $id('rs-count'); if (c) c.textContent = rows.size ? `${rows.size} barang dipilih` : 'Belum ada barang dipilih'; };

  const saveRow = async (key, r) => {
    const status = r.el.querySelector('[data-status]');
    const price = parseFloat(r.el.querySelector('[data-price]').value);
    const stock = parseInt(r.el.querySelector('[data-stock]').value, 10);
    const images = r.photo.get();
    const miss = [];
    if (!nameOf(r)) miss.push('nama');
    if (!(price > 0)) miss.push('harga');
    if (!(stock >= 0)) miss.push('stok');
    if (!images.length) miss.push('foto');
    if (r.photo.busy()) miss.push('tunggu foto selesai diunggah');
    if (miss.length) { status.textContent = `Belum lengkap: ${miss.join(', ')}`; return false; }
    status.textContent = 'Menyimpan…';
    try {
      await api('/product', { method: 'POST', body: {
        shop_id: state.shop.id, name: nameOf(r), price, stock, images, category: state.shop.category,
        description: r.el.querySelector('[data-desc]').value.trim(),
      } });
      closeRow(key);
      const cb = body.querySelector(`input[data-item="${CSS.escape(key)}"]`);
      if (cb) cb.checked = false;
      if (cb && r.item.name) { cb.disabled = true; cb.closest('label')?.classList.add('is-done'); }
      return true;
    } catch (e) { status.textContent = e.message; return false; }
  };

  const render = async () => {
    if (tpl) return;
    body.innerHTML = '<div class="table-empty">Memuat daftar barang…</div>';
    try {
      tpl = (await loadTemplate(state.shop.category)).template;
    } catch (e) { body.innerHTML = `<div class="table-empty">${esc(e.message)}</div>`; tpl = null; return; }
    // Jenis usaha tanpa barang bawaan: satu baris kosong dengan isian umum
    const groups = Object.fromEntries(tpl.groups.map(g => [g.key, g]));
    const list = tpl.items.length ? tpl.items : [{ name: '', group: tpl.groups[0].key }];
    list.forEach((it, i) => { it.key = `${it.group}-${i}`; });
    body.innerHTML = `
      <p class="card-sub">Jenis usaha <b>${esc(tpl.name)}</b>. Centang barang yang kamu jual, lalu isi harga, stok, dan foto asli barangmu. Deskripsi dibuat otomatis dan bisa diubah.</p>
      <div class="rs-layout">
        <div class="rs-pick">${tpl.groups.map(g => {
          const its = list.filter(it => it.group === g.key);
          if (!its.length) return '';
          return `<fieldset class="rs-group"><legend>${esc(g.name)}</legend>${its.map(it => `
            <label class="rs-item"><input type="checkbox" data-item="${esc(it.key)}"> ${esc(it.name || 'Produk baru')}${it.fields && it.fields.isi ? ` <span class="sub">${esc(it.fields.isi)}</span>` : ''}</label>`).join('')}</fieldset>`;
        }).join('')}</div>
        <div class="rs-side">
          <div class="rs-side-head"><span id="rs-count"></span><button type="button" class="btn-ink btn-sm" id="rs-save-all">Simpan yang sudah lengkap</button></div>
          <div id="rs-selected"></div>
        </div>
      </div>`;
    updateCount();
    body.querySelector('.rs-pick').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-item]');
      if (!cb) return;
      const it = list.find(x => x.key === cb.dataset.item);
      if (cb.checked) openRow(it, groups[it.group]); else closeRow(it.key);
    });
    $id('rs-save-all').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!rows.size) { alertMsg('Centang barang dulu.', 'error'); return; }
      btn.disabled = true;
      let ok = 0;
      for (const [key, r] of [...rows]) if (await saveRow(key, r)) ok++;
      btn.disabled = false;
      if (ok) { alertMsg(`${ok} produk ditambahkan ke katalog.`, 'success'); if (state.onSaved) state.onSaved(); }
      if (rows.size) alertMsg(`${rows.size} barang belum lengkap. Lihat keterangan di tiap baris.`, 'error');
    });
  };
}
