// ─── Buku alamat: daftar di halaman akun dan pemilih alamat di checkout ───────
import { BASE_URL } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";
import { shortCity, regionLine } from "../address-core.js?v=20261235";
import { addressForm, check, labelIcon, svg } from "./address-form.js?v=20261235";

const PLUS = svg('<path d="M12 5v14M5 12h14"/>', 16);
const toast = (msg, type) => window.showAlert && window.showAlert(msg, type);

async function api(method, path = '', body) {
  let res, data;
  try {
    res = await fetch(`${BASE_URL}/user/addresses${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new Error('Koneksi bermasalah. Coba lagi.'); }
  try { data = await res.json(); } catch { throw new Error('Server belum mendukung buku alamat. Coba lagi nanti.'); }
  if (!res.ok) throw new Error(data.message || data.error || 'Alamat belum bisa diproses. Coba lagi.');
  return data.data;
}

const errorBox = (msg) => `<div class="ab-empty"><b>Alamat belum bisa dimuat</b><p>${esc(msg)}</p><button type="button" class="btn-line btn-line--sm" data-reload>Coba lagi</button></div>`;

/** Isian awal alamat pertama: nama, HP, dan teks alamat lama (bila ada) supaya tidak mengetik ulang. */
const firstDefaults = (user, book) => ({ recipient_name: user.name || '', phone: user.phone || '', street: (book.address || '').replace(/\s+/g, ' ').trim().slice(0, 200) });

// ─── Halaman akun ────────────────────────────────────────────────────────────
/** onChange(teks alamat utama) dipanggil setiap buku alamat berubah. */
export function mountAddressBook(root, { user, onChange }) {
  let book = null;

  const addButton = (text, disabled) => `<button type="button" class="btn-ink ab-add" id="acc-address-add" data-add ${disabled ? 'disabled' : ''}>${PLUS}${text}</button>`;

  function list(animate = false) {
    const items = book.addresses;
    if (!items.length) {
      const old = (book.address || '').trim();
      root.innerHTML = `
        <div class="ab-empty">
          <span class="ab-empty-icon">${labelIcon('Rumah', 22)}</span>
          <b>${old ? 'Lengkapi alamatmu' : 'Belum ada alamat'}</b>
          ${old ? `<p>Alamat lama masih tersimpan. Tinggal pilih wilayahnya supaya kurir tidak salah kirim.</p><p class="ab-old">${esc(old)}</p>`
            : '<p>Simpan sekali, lalu tinggal pilih setiap kali checkout.</p>'}
          ${addButton(old ? 'Lengkapi alamat' : 'Tambah alamat')}
        </div>`;
      return;
    }
    const full = items.length >= book.max;
    root.innerHTML = `
      <div class="ab-bar"><span>${items.length} dari ${book.max} alamat${full ? '. Hapus salah satu untuk menambah yang baru.' : ''}</span>${addButton('Tambah alamat', full)}</div>
      <ul class="ab-list${animate ? ' is-in' : ''}">${items.map((a, i) => `
        <li class="ab-card${a.is_primary ? ' is-primary' : ''}" data-id="${esc(a.id)}" style="--i:${i}">
          <div class="ab-card-top"><span class="ab-icon">${labelIcon(a.label)}</span><b>${esc(a.label)}</b>${a.is_primary ? '<span class="ab-tag">Utama</span>' : ''}</div>
          <div class="ab-card-body">
            <p class="ab-who"><b>${esc(a.recipient_name)}</b><span>${esc(a.phone)}</span></p>
            <p>${esc(a.street)}</p>
            <p>${esc(regionLine(a))}, ${esc(a.province)}</p>
            ${a.landmark ? `<p class="ab-mark">Patokan: ${esc(a.landmark)}</p>` : ''}
          </div>
          <div class="ab-actions">
            <button type="button" class="ab-link" data-edit>Ubah</button>
            ${a.is_primary ? '' : '<button type="button" class="ab-link" data-primary>Jadikan utama</button>'}
            <button type="button" class="ab-link ab-link--bad" data-del>Hapus</button>
          </div>
        </li>`).join('')}</ul>`;
  }

  function apply(data, msg) {
    book = data;
    onChange(data.address);
    list();
    toast(msg, 'success');
  }

  function openForm(value) {
    const first = !book.addresses.length;
    const form = addressForm(root, {
      title: value ? 'Ubah alamat' : 'Alamat baru',
      value,
      defaults: first ? firstDefaults(user, book) : {},
      extra: first || (value && value.is_primary) ? '' : check('is_primary', 'Jadikan alamat utama', false),
      onCancel: () => list(),
      onSubmit: async (data, el) => {
        const body = { ...data, is_primary: !!(el.elements.is_primary && el.elements.is_primary.checked) };
        apply(await (value ? api('PUT', `/${value.id}`, body) : api('POST', '', body)), 'Alamat disimpan.');
      },
    });
    const panel = root.closest('.acc-card') || root;
    if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' });
    form.focus();
  }

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.matches('[data-reload]')) return load();
    if (btn.matches('[data-add]')) return openForm();
    const card = btn.closest('.ab-card');
    const a = card && book.addresses.find(x => x.id === card.dataset.id);
    if (!a) return;
    if (btn.matches('[data-edit]')) return openForm(a);
    if (btn.matches('[data-no]')) return list();
    if (btn.matches('[data-del]')) {
      card.querySelector('.ab-actions').innerHTML = `<span>Hapus alamat ini?</span>
        <button type="button" class="ab-link ab-link--bad" data-yes>Ya, hapus</button><button type="button" class="ab-link" data-no>Batal</button>`;
      card.querySelector('[data-no]').focus();
      return;
    }
    btn.disabled = true;
    try {
      if (btn.matches('[data-yes]')) apply(await api('DELETE', `/${a.id}`), 'Alamat dihapus.');
      else apply(await api('PUT', `/${a.id}/primary`), 'Alamat utama diganti.');
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  });

  async function load() {
    root.innerHTML = '<div class="ab-list" aria-busy="true"><div class="ab-skel"></div><div class="ab-skel"></div></div>';
    try { book = await api('GET'); list(true); } catch (err) { root.innerHTML = errorBox(err.message); }
  }
  load();
}

// ─── Checkout ────────────────────────────────────────────────────────────────
/**
 * resolve() mengembalikan { address_id } atau { address } untuk dikirim ke server, atau null
 * bila belum lengkap (kesalahannya sudah ditampilkan di formulir).
 */
export function mountCheckoutAddress(root, { user, onChange }) {
  let book = null, chosen = null, once = null, form = null; // once = alamat sekali pakai, tidak disimpan

  const current = () => once || book.addresses.find(a => a.id === chosen);

  function compact() {
    form = null;
    const a = current();
    if (!a) return openForm();
    root.innerHTML = `
      <div class="ab-pick is-chosen">
        <span class="ab-icon">${labelIcon(a.label)}</span>
        <div class="ab-pick-text">
          <b>${esc(a.label)} · ${esc(`${a.village}, ${a.district}, ${shortCity(a.city)} ${a.postal_code}`)}</b>
          <small>${esc(a.recipient_name)} · ${esc(a.phone)}</small>
          <small>${esc(a.street)}</small>
        </div>
        <button type="button" class="ab-link" data-change>Ganti alamat</button>
      </div>`;
  }

  function choices() {
    form = null;
    const now = current();
    const row = (a) => `
      <button type="button" class="ab-pick" role="radio" aria-checked="${a === now}" data-id="${esc(a.id || '')}">
        <span class="ab-dot"></span>
        <span class="ab-pick-text">
          <b>${esc(a.label)}${a.is_primary ? ' <span class="ab-tag">Utama</span>' : ''}</b>
          <small>${esc(a.recipient_name)} · ${esc(a.phone)}</small>
          <small>${esc(a.street)}, ${esc(regionLine(a))}</small>
        </span>
      </button>`;
    root.innerHTML = `
      <div class="ab-picks" role="radiogroup" aria-label="Pilih alamat pengiriman">${[...(once ? [once] : []), ...book.addresses].map(row).join('')}</div>
      <button type="button" class="ab-link ab-new" data-new>${PLUS}Kirim ke alamat lain</button>`;
    root.querySelector('[aria-checked=true]').focus({ preventScroll: true });
  }

  function openForm() {
    const first = !book.addresses.length;
    const full = book.addresses.length >= book.max;
    form = addressForm(root, {
      title: first ? '' : 'Kirim ke alamat lain',
      defaults: first ? firstDefaults(user, book) : { label: 'Lainnya' },
      extra: full ? '<p class="ab-hint">Buku alamatmu sudah penuh, jadi alamat ini hanya dipakai untuk pesanan ini.</p>'
        : check('save', 'Simpan alamat ini untuk belanja berikutnya', first),
      submitLabel: 'Pakai alamat ini',
      canCancel: !!current(),
      onCancel: compact,
      onSubmit: async (data, el) => {
        if (el.elements.save && el.elements.save.checked) {
          book = await api('POST', '', data);
          onChange(book.address);
          chosen = book.addresses[book.addresses.length - 1].id;
          once = null;
        } else once = data;
        compact();
      },
    });
  }

  root.onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.matches('[data-change]')) choices();
    else if (btn.matches('[data-new]')) { openForm(); form.focus(); }
    else if (btn.matches('[data-reload]')) load();
    else if (btn.matches('[role=radio]')) {
      if (btn.dataset.id) { chosen = btn.dataset.id; once = null; }
      compact();
      root.querySelector('[data-change]').focus({ preventScroll: true });
    }
  };

  async function load() {
    root.innerHTML = '<div class="ab-skel ab-skel--row" aria-busy="true"></div>';
    try {
      book = await api('GET');
      chosen = (book.addresses.find(a => a.is_primary) || {}).id || null;
      compact();
    } catch (err) { book = null; root.innerHTML = errorBox(err.message); }
  }
  load();

  return {
    async resolve() {
      if (!book || (form && !await form.submit())) return null;
      if (once) return { address: once };
      return chosen ? { address_id: chosen } : null;
    },
  };
}
