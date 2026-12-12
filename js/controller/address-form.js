// ─── Formulir alamat: pilihan wilayah yang bisa dicari + isian lengkap ────────
import { esc } from "../ui.js?v=20261235";
import { ADDRESS_LABELS, searchOptions, addressErrors } from "../address-core.js?v=20261235";

export const svg = (d, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const LABEL_ICON = {
  Rumah: '<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  Kantor: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7.5h2M13 7.5h2M9 11.5h2M13 11.5h2M10 21v-4.5h4V21"/>',
  Kos: '<path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6"/><path d="M3 15.5h18M6 10V7a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 18 7v3M3 18v1.5M21 18v1.5"/>',
  Lainnya: '<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
};
export const labelIcon = (label, size) => svg(LABEL_ICON[label] || LABEL_ICON.Lainnya, size);
const CHEVRON = svg('<path d="M6 9l6 6 6-6"/>', 16);
let seq = 0;

// ─── Data wilayah (berkas statis di data/wilayah) ────────────────────────────
const DATA_URL = new URL('../../data/wilayah/', import.meta.url);
const cache = new Map();
/** Tiap berkas dimuat sekali per halaman. Yang gagal tidak disimpan supaya bisa dicoba lagi. */
function region(file) {
  if (!cache.has(file)) {
    const p = fetch(new URL(file, DATA_URL)).then(r => { if (!r.ok) throw new Error('wilayah'); return r.json(); });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return cache.get(file);
}

// ─── Kolom pilihan yang bisa dicari ──────────────────────────────────────────
/** options: [{ name, ... }]. onPick menerima pilihan utuh. */
function combo(root, onPick) {
  const id = `ab-list-${++seq}`;
  const input = root.querySelector('input');
  Object.entries({ role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false' })
    .forEach(([k, v]) => input.setAttribute(k, v));
  input.insertAdjacentHTML('afterend', `<span class="ab-chev">${CHEVRON}</span><ul class="ab-pop" role="listbox" id="${id}" hidden></ul>`);
  const pop = root.querySelector('.ab-pop');
  let all = [], shown = [], active = -1, value = '', typed = false;

  const mark = (name) => {
    const q = typed ? input.value.trim() : '';
    const at = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return at < 0 ? esc(name) : `${esc(name.slice(0, at))}<b>${esc(name.slice(at, at + q.length))}</b>${esc(name.slice(at + q.length))}`;
  };
  const highlight = (i) => {
    active = i;
    input.removeAttribute('aria-activedescendant');
    pop.querySelectorAll('[role=option]').forEach((li, n) => {
      li.classList.toggle('is-active', n === i);
      if (n !== i) return;
      input.setAttribute('aria-activedescendant', li.id);
      // Gulir hanya daftarnya, bukan halaman
      if (li.offsetTop < pop.scrollTop) pop.scrollTop = li.offsetTop - 4;
      else if (li.offsetTop + li.offsetHeight > pop.scrollTop + pop.clientHeight) pop.scrollTop = li.offsetTop + li.offsetHeight - pop.clientHeight + 4;
    });
  };
  const render = () => {
    shown = searchOptions(all, typed ? input.value : '');
    pop.innerHTML = shown.length
      ? shown.map((o, i) => `<li role="option" id="${id}-${i}" data-i="${i}" aria-selected="${o.name === value}">${mark(o.name)}</li>`).join('')
      : `<li class="ab-none">"${esc(input.value.trim())}" tidak ada di daftar ini.</li>`;
    highlight(typed && shown.length ? 0 : shown.findIndex(o => o.name === value));
  };
  const open = () => {
    if (input.disabled || !pop.hidden || !all.length) return;
    typed = false;
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    root.classList.add('is-open');
    input.select();
    render();
    if (pop.getBoundingClientRect().bottom > window.innerHeight) pop.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const close = () => {
    pop.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    root.classList.remove('is-open');
    input.value = value;
  };
  const pick = (o) => { value = o.name; close(); onPick(o); };

  input.addEventListener('focus', open);
  input.addEventListener('click', open);
  input.addEventListener('blur', close);
  input.addEventListener('input', () => { const text = input.value; open(); input.value = text; typed = true; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (pop.hidden) open();
      else if (shown.length) highlight(active < 0 ? 0 : (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === 'Enter') {
      e.preventDefault(); // Enter memilih, bukan mengirim formulir
      if (!pop.hidden && shown[active]) pick(shown[active]);
    } else if (e.key === 'Escape' && !pop.hidden) {
      e.stopPropagation();
      close();
    }
  });
  pop.addEventListener('mousedown', (e) => e.preventDefault()); // fokus tetap di kolom saat daftar diklik
  pop.addEventListener('click', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) pick(shown[+li.dataset.i]);
  });

  const off = (text, loading) => { all = []; input.disabled = true; input.placeholder = text; root.classList.toggle('is-loading', !!loading); };
  return {
    focus: () => input.focus(),
    set: (name) => { value = name || ''; input.value = value; },
    options: (list) => { all = list; input.disabled = false; input.placeholder = 'Ketik atau pilih'; root.classList.remove('is-loading'); },
    disable: (text) => off(text),
    loading: () => off('Memuat…', true),
  };
}

// ─── Formulir ────────────────────────────────────────────────────────────────
const WAIT = { city: 'Pilih provinsi dulu', district: 'Pilih kota dulu', village: 'Pilih kecamatan dulu' };

export const check = (name, label, checked) => `<label class="ab-check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;

/**
 * value: alamat yang diubah. defaults: isian awal untuk alamat baru.
 * extra: HTML tambahan di atas tombol (mis. centang "simpan").
 * onSubmit(isian, form) boleh melempar Error; pesannya tampil di formulir.
 * Mengembalikan { submit, focus }; submit() → true bila berhasil.
 */
export function addressForm(host, { title, value, defaults = {}, extra = '', submitLabel = 'Simpan alamat', canCancel = true, onSubmit, onCancel }) {
  const v = { label: 'Rumah', ...defaults, ...(value || {}) };
  const uid = `ab${++seq}`;
  const state = { province_code: (v.city_code || '').slice(0, 2), city_code: v.city_code || '', district: v.district || '', village: v.village || '' };

  const field = (name, label, control, cls = '', hint = '') => `
    <div class="ab-field ${cls}" data-field="${name}">
      <label for="${uid}-${name}">${label}</label>
      ${control}
      ${hint ? `<small class="ab-hint">${hint}</small>` : ''}
      <small class="ab-err" id="${uid}-${name}-err" role="alert"></small>
    </div>`;
  const text = (name, attrs) => `<input id="${uid}-${name}" name="${name}" class="ab-input" value="${esc(v[name])}" ${attrs}>`;
  const choose = (name) => `<div class="ab-combo"><input id="${uid}-${name}" class="ab-input" type="text"></div>`;

  host.innerHTML = `
    <form class="ab-form" novalidate>
      ${title ? `<h3 class="ab-form-title">${title}</h3>` : ''}
      <fieldset class="ab-labels">
        <legend>Tandai sebagai</legend>
        <div>${ADDRESS_LABELS.map(l => `<label><input type="radio" name="label" value="${l}" ${l === v.label ? 'checked' : ''}><span>${labelIcon(l, 17)}${l}</span></label>`).join('')}</div>
      </fieldset>
      <div class="ab-grid">
        ${field('recipient_name', 'Nama penerima', text('recipient_name', 'maxlength="60" autocomplete="name" placeholder="Yang menerima paket"'))}
        ${field('phone', 'Nomor HP penerima', text('phone', 'type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="0812 3456 7890"'))}
        ${field('province', 'Provinsi', choose('province'))}
        ${field('city', 'Kota / Kabupaten', choose('city'))}
        ${field('district', 'Kecamatan', choose('district'))}
        ${field('village', 'Desa / Kelurahan', choose('village'))}
        <p class="ab-retry" role="alert" hidden>Daftar wilayah gagal dimuat. <button type="button" class="ab-link" data-retry>Coba lagi</button></p>
        ${field('street', 'Alamat lengkap', `<textarea id="${uid}-street" name="street" class="ab-input" rows="2" maxlength="200" autocomplete="street-address" placeholder="Nama jalan, nomor rumah, RT/RW, blok">${esc(v.street)}</textarea>`, 'ab-wide')}
        ${field('postal_code', 'Kode pos', text('postal_code', 'inputmode="numeric" maxlength="5" autocomplete="postal-code" placeholder="5 angka"'), '', 'Terisi sendiri setelah desa dipilih.')}
        ${field('landmark', 'Patokan <i>(opsional)</i>', text('landmark', 'maxlength="100" placeholder="Pagar hijau, sebelah masjid"'))}
      </div>
      ${extra}
      <p class="ab-form-err" role="alert" hidden></p>
      <div class="ab-foot">
        <button type="submit" class="btn-ink">${submitLabel}</button>
        ${canCancel ? '<button type="button" class="btn-line" data-cancel>Batal</button>' : ''}
      </div>
    </form>`;

  const form = host.querySelector('form');
  const box = (name) => form.querySelector(`[data-field="${name}"]`);
  const postal = form.elements.postal_code;
  const retry = form.querySelector('.ab-retry');
  const setErr = (name, msg = '') => {
    const b = box(name);
    if (!b) return;
    const input = b.querySelector('.ab-input');
    b.classList.toggle('has-err', !!msg);
    b.querySelector('.ab-err').textContent = msg;
    input.toggleAttribute('aria-invalid', !!msg);
    if (msg) input.setAttribute('aria-describedby', `${uid}-${name}-err`); else input.removeAttribute('aria-describedby');
  };

  // Provinsi → kota → kecamatan → desa. Memilih satu tingkat mengosongkan tingkat di bawahnya
  // dan langsung membuka pilihan berikutnya.
  let provinces = [], districts = [], job = 0;
  const picker = (name, onPick) => combo(box(name).querySelector('.ab-combo'), (o) => { setErr(name); onPick(o); });
  const pickers = {
    province: picker('province', (o) => {
      if (o.code === state.province_code) return;
      state.province_code = o.code;
      clearFrom('city');
      showCities();
      pickers.city.focus();
    }),
    city: picker('city', async (o) => {
      if (o.code === state.city_code) return;
      clearFrom('district');
      state.city_code = o.code;
      if (await loadDistricts()) pickers.district.focus();
    }),
    district: picker('district', (o) => {
      if (o.name === state.district) return;
      clearFrom('village');
      state.district = o.name;
      showVillages();
      pickers.village.focus();
    }),
    village: picker('village', (o) => {
      state.village = o.name;
      postal.value = o.postal;
      setErr('postal_code');
      box('postal_code').classList.add('is-filled');
      form.elements.street.focus();
    }),
  };

  function clearFrom(level) {
    job++; // batalkan pemuatan kota sebelumnya
    const order = ['city', 'district', 'village'];
    order.slice(order.indexOf(level)).forEach(k => {
      state[k === 'city' ? 'city_code' : k] = '';
      pickers[k].set('');
      pickers[k].disable(WAIT[k]);
    });
    postal.value = '';
    box('postal_code').classList.remove('is-filled');
  }
  function showCities() {
    const p = provinces.find(x => x[0] === state.province_code);
    if (p) pickers.city.options(p[2].map(([code, name]) => ({ code, name })));
  }
  function showVillages() {
    const d = districts.find(x => x[0] === state.district);
    if (d) pickers.village.options(d[1].map(([name, code]) => ({ name, postal: code })));
  }
  async function loadDistricts() {
    const mine = ++job;
    retry.hidden = true;
    pickers.district.loading();
    try {
      const list = await region(`kota/${state.city_code}.json`);
      if (mine !== job) return false; // kota sudah diganti lagi
      districts = list;
      pickers.district.options(list.map(([name]) => ({ name })));
      return true;
    } catch {
      if (mine === job) { pickers.district.disable('Belum termuat'); retry.hidden = false; }
      return false;
    }
  }
  async function loadRegions() {
    retry.hidden = true;
    if (!provinces.length) {
      pickers.province.loading();
      try { provinces = await region('index.json'); } catch { pickers.province.disable('Belum termuat'); retry.hidden = false; return; }
    }
    pickers.province.options(provinces.map(([code, name]) => ({ code, name })));
    showCities();
    if (state.city_code && await loadDistricts()) showVillages();
  }
  Object.keys(WAIT).forEach(k => pickers[k].disable(WAIT[k]));
  ['province', 'city', 'district', 'village'].forEach(k => pickers[k].set(v[k]));
  form.querySelector('[data-retry]').addEventListener('click', loadRegions);
  loadRegions();

  postal.addEventListener('input', () => { postal.value = postal.value.replace(/\D/g, ''); });
  form.addEventListener('input', (e) => { if (e.target.name) setErr(e.target.name); });
  if (canCancel) form.querySelector('[data-cancel]').addEventListener('click', onCancel);

  const read = () => ({
    ...Object.fromEntries(['label', 'recipient_name', 'phone', 'postal_code', 'street', 'landmark'].map(k => [k, form.elements[k].value.trim()])),
    ...state,
    city: box('city').querySelector('input').value,
    province: box('province').querySelector('input').value,
  });

  let busy = false;
  async function submit() {
    if (busy) return false;
    const data = read();
    const errors = addressErrors(data);
    form.querySelectorAll('[data-field]').forEach(b => setErr(b.dataset.field, errors[b.dataset.field]));
    if (Object.keys(errors).length) {
      const input = form.querySelector('.has-err .ab-input:not(:disabled)');
      if (input) input.focus();
      return false;
    }
    const btn = form.querySelector('[type=submit]');
    const errBox = form.querySelector('.ab-form-err');
    errBox.hidden = true;
    busy = btn.disabled = true;
    btn.textContent = 'Menyimpan…';
    try {
      await onSubmit(data, form);
      return true;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      return false;
    } finally {
      busy = btn.disabled = false;
      btn.textContent = submitLabel;
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  return { submit, focus: () => form.elements.recipient_name.focus({ preventScroll: true }) };
}
