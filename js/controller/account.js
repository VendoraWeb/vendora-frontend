// ─── Halaman Pengaturan Akun (akun.html) ─────────────────────────────────────
import { BASE_URL, getActiveSession, setActiveSession, logout } from "../config/api.js?v=20261235";
import { fmtDate } from "../ui.js?v=20261235";
import { mountAddressBook } from "./address.js?v=20261235";

const $ = (id) => document.getElementById(id);
const ROLE_LABEL = { buyer: 'Pembeli', seller: 'Penjual', admin: 'Admin' };

function toast(message, type) {
  if (window.showAlert) window.showAlert(message, type);
}

/** Perkecil foto jadi persegi 256px JPEG (data URL) sebelum dikirim ke backend. */
function resizeImage(file, size = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function paintAvatar(el, user) {
  if (!el) return;
  const initial = (user.name || '?').trim().charAt(0).toUpperCase();
  if (user.avatar) {
    el.style.backgroundImage = `url("${String(user.avatar).replace(/"/g, '%22')}")`;
    el.textContent = '';
    el.classList.add('has-photo');
  } else {
    el.style.backgroundImage = '';
    el.textContent = initial;
    el.classList.remove('has-photo');
  }
}

export async function initAccountPage() {
  const session = getActiveSession();
  if (!session || !session.user) {
    $('account-locked').hidden = false;
    $('account-app').hidden = true;
    $('acc-top-avatar').hidden = true; // tamu: jangan tampilkan lingkaran avatar kosong
    return;
  }

  // Data terbaru dari server (avatar, alamat, tanggal bergabung) melalui endpoint sesi /user/me
  let user = { ...session.user };
  try {
    const res = await fetch(`${BASE_URL}/me`);
    const data = await res.json();
    if (res.ok && data.data) user = { ...user, ...data.data };
  } catch (e) { /* tetap pakai data sesi */ }

  // Tautan kembali sesuai peran
  const back = $('account-back');
  const setBack = (href, label) => { back.href = href; back.querySelector('span').textContent = ' ' + label; back.setAttribute('aria-label', label); };
  if (user.role === 'seller') setBack('seller.html', 'Dashboard toko');
  if (user.role === 'admin') setBack('admin.html', 'Konsol admin');

  // Label alamat untuk penjual
  if (user.role === 'seller') {
    $('address-title').textContent = 'Alamat toko';
    $('address-desc').textContent = 'Alamat utama menjadi lokasi tokomu. Pembeli hanya melihat kota dan provinsinya di "Dikirim dari".';
    $('acc-phone-hint').textContent = 'Kontak toko untuk pembeli dan admin.';
  }

  // Penyesuaian tampilan khusus Administrator (sembunyikan tab Alamat & Notifikasi serta teks pembeli/penjual)
  if (user.role === 'admin') {
    const navAlamat = $('acc-nav-alamat') || document.querySelector('.acc-nav a[href="#alamat"]');
    const navNotif = $('acc-nav-notifikasi') || document.querySelector('.acc-nav a[href="#notifikasi"]');
    const panelAlamat = $('panel-alamat');
    const panelNotif = $('panel-notifikasi');
    if (navAlamat) navAlamat.style.display = 'none';
    if (navNotif) navNotif.style.display = 'none';
    if (panelAlamat) panelAlamat.remove();
    if (panelNotif) panelNotif.remove();

    if ($('acc-head-desc')) $('acc-head-desc').textContent = 'Atur profil dan keamanan akun administrator Vendora.';
    if ($('acc-profil-desc')) $('acc-profil-desc').textContent = 'Foto dan informasi kontak akun administrator sistem.';
    if ($('acc-name-hint')) $('acc-name-hint').textContent = 'Nama identitas akun administrator sistem.';
    if ($('acc-phone-hint')) $('acc-phone-hint').textContent = 'Nomor kontak internal administrator untuk verifikasi keamanan.';
  }

  // Ringkasan akun
  const fillSummary = () => {
    paintAvatar($('acc-summary-avatar'), user);
    paintAvatar($('acc-avatar-preview'), user);
    paintAvatar($('acc-top-avatar'), user);
    $('acc-summary-name').textContent = user.name || '–';
    $('acc-summary-email').textContent = user.email || '';
    $('acc-summary-role').textContent = ROLE_LABEL[user.role] || user.role;
    $('acc-summary-since').textContent = user.created_at ? `Bergabung ${fmtDate(user.created_at)}` : '';
    $('acc-avatar-remove').hidden = !user.avatar;
    renderCompleteness();
  };

  // Kelengkapan profil: hanya dihitung dari data yang sudah tersimpan di server
  function renderCompleteness() {
    const box = $('acc-complete');
    if (!box) return;
    const items = [
      { label: 'Nama & email', done: !!(user.name && user.email), href: '#profil', focus: 'acc-name' },
      { label: 'Foto profil', done: !!user.avatar, href: '#profil', focus: 'acc-avatar-input' },
      { label: 'Nomor WhatsApp', done: !!user.phone, href: '#profil', focus: 'acc-phone' },
    ];
    if (user.role !== 'admin') items.push({ label: user.role === 'seller' ? 'Alamat toko' : 'Alamat pengiriman', done: !!user.address, href: '#alamat', focus: 'acc-address-add' });
    const done = items.filter(i => i.done).length;
    $('acc-complete-count').textContent = done === items.length ? 'Lengkap' : `${done} dari ${items.length}`;
    $('acc-complete-fill').style.width = `${Math.round((done / items.length) * 100)}%`;
    box.classList.toggle('is-done', done === items.length);
    const list = $('acc-complete-list');
    list.replaceChildren(...items.map(it => {
      const li = document.createElement('li');
      li.className = it.done ? 'done' : '';
      if (it.done) {
        li.textContent = it.label;
      } else {
        const a = document.createElement('a');
        a.href = it.href;
        a.textContent = it.label;
        a.addEventListener('click', () => setTimeout(() => {
          const el = $(it.focus);
          if (!el) return;
          if (el.type === 'file') el.click(); else el.focus();
        }, 60));
        li.appendChild(a);
      }
      return li;
    }));
    box.hidden = false;
  }

  // Pintasan sesuai peran
  const SHORTCUTS = {
    buyer: [['pesanan.html', 'Pesanan saya'], ['wishlist.html', 'Wishlist saya'], ['index.html', 'Lanjut belanja']],
    seller: [['seller.html', 'Dashboard toko'], ['pesanan.html', 'Pesanan belanja saya'], ['index.html', 'Lihat katalog']],
    admin: [['admin.html', 'Konsol admin'], ['index.html', 'Lihat katalog']],
  };
  const sc = SHORTCUTS[user.role] || SHORTCUTS.buyer;
  if ($('acc-shortcuts')) {
    $('acc-shortcuts-list').replaceChildren(...sc.map(([href, label]) => {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = label;
      return a;
    }));
    $('acc-shortcuts').hidden = false;
  }

  // Isi form
  $('acc-name').value = user.name || '';
  $('acc-email').value = user.email || '';
  $('acc-phone').value = user.phone || '';
  let avatar = user.avatar || '';
  fillSummary();

  // Buku alamat menyimpan sendiri ke /user/addresses, terpisah dari tombol "Simpan profil"
  if ($('address-book')) {
    mountAddressBook($('address-book'), {
      user,
      onChange: (address) => {
        user.address = address;
        const s = getActiveSession();
        if (s) { s.user = { ...s.user, address }; setActiveSession(s); }
        renderCompleteness();
      },
    });
  }

  // Simpan — backend menimpa email, phone, avatar sekaligus,
  // jadi selalu kirim semuanya dari isi form saat ini.
  const snapshot = () => JSON.stringify([
    $('acc-name').value.trim(), $('acc-email').value.trim(), $('acc-phone').value.trim(), avatar
  ]);
  let saved = snapshot();
  const refreshDirty = () => {
    const dirty = snapshot() !== saved;
    document.querySelectorAll('[data-save]').forEach(b => { b.disabled = !dirty; });
  };
  ['acc-name', 'acc-email', 'acc-phone'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('input', refreshDirty);
  });
  refreshDirty();

  async function save(btn) {
    const name = $('acc-name').value.replace(/\s+/g, ' ').trim();
    const email = $('acc-email').value.trim();
    const phone = $('acc-phone').value.trim();
    if (name.length < 2) {
      toast('Nama minimal 2 huruf.', 'error'); $('acc-name').focus(); return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast('Format email belum benar.', 'error'); $('acc-email').focus(); return;
    }
    if (phone && !/^\+?\d[\d\s-]{7,15}$/.test(phone)) {
      toast('Nomor WhatsApp hanya boleh angka, 8–16 digit.', 'error'); $('acc-phone').focus(); return;
    }
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Menyimpan…';
    try {
      const res = await fetch(`${BASE_URL}/user/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, name, email, phone, avatar })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.message || 'Gagal menyimpan');
      Object.assign(user, { name, email, phone, avatar });
      const s = getActiveSession();
      if (s) { s.user = { ...s.user, name, email, phone, avatar }; setActiveSession(s); }
      saved = snapshot();
      fillSummary();
      toast('Perubahan disimpan.', 'success');
    } catch (err) {
      toast(err.message === 'Failed to fetch' ? 'Koneksi bermasalah. Coba lagi.' : (err.message || 'Gagal menyimpan.'), 'error');
    } finally {
      btn.textContent = label;
      refreshDirty();
    }
  }
  document.querySelectorAll('[data-save]').forEach(btn => btn.addEventListener('click', () => save(btn)));

  // Foto profil
  $('acc-avatar-input').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast('Gunakan foto JPG, PNG, atau WebP.', 'error'); return; }
    if (file.size > 5 * 1024 * 1024) { toast('Ukuran foto maksimal 5 MB.', 'error'); return; }
    try {
      avatar = await resizeImage(file);
      paintAvatar($('acc-avatar-preview'), { ...user, avatar });
      $('acc-avatar-remove').hidden = false;
      refreshDirty();
      toast('Foto siap. Klik "Simpan profil" untuk menyimpan.', 'success');
    } catch {
      toast('Foto tidak bisa dibaca. Coba file lain.', 'error');
    }
  });
  $('acc-avatar-remove').addEventListener('click', () => {
    avatar = '';
    paintAvatar($('acc-avatar-preview'), { ...user, avatar: '' });
    $('acc-avatar-remove').hidden = true;
    refreshDirty();
  });

  // Keamanan: status verifikasi email / nomor HP + tautan ganti kata sandi lewat OTP
  const verifyBadge = (ok) => `<span class="v-status${ok ? ' v-status--good' : ''}">${ok ? 'Terverifikasi' : 'Belum diverifikasi'}</span>`;
  const setText = (el, text) => { const s = document.createElement('span'); s.textContent = text; el.replaceChildren(s); };
  const emailEl = $('acc-verify-email');
  const phoneEl = $('acc-verify-phone');
  if (emailEl) {
    setText(emailEl, user.email || '–');
    emailEl.insertAdjacentHTML('beforeend', ' ' + verifyBadge(user.email_verified));
  }
  if (phoneEl) {
    if (user.phone) {
      setText(phoneEl, user.phone);
      phoneEl.insertAdjacentHTML('beforeend', ' ' + verifyBadge(user.phone_verified));
    } else {
      setText(phoneEl, 'Belum ditambahkan. Isi di bagian Profil supaya bisa menerima OTP lewat WhatsApp/SMS.');
    }
  }
  const changePass = $('acc-change-pass');
  if (changePass) changePass.href = `login.html?reset=1&id=${encodeURIComponent(user.email || '')}`;

  // Keamanan: sesi di perangkat ini
  $('acc-session-device').textContent = (() => {
    const ua = navigator.userAgent;
    const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
    return `${browser}${os ? ' di ' + os : ''}`;
  })();
  $('acc-logout').addEventListener('click', async () => {
    await logout();
    window.location.href = 'index.html';
  });

  // Notifikasi — disimpan di perangkat ini
  const prefKey = `vendora_notif_${user.id}`;
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(prefKey) || '{}'); } catch { prefs = {}; }
  document.querySelectorAll('[data-pref]').forEach(input => {
    const k = input.dataset.pref;
    if (k in prefs) input.checked = !!prefs[k];
    input.addEventListener('change', () => {
      prefs[k] = input.checked;
      try { localStorage.setItem(prefKey, JSON.stringify(prefs)); } catch { /* abaikan */ }
      toast('Preferensi notifikasi disimpan.', 'success');
    });
  });

  // Navigasi bagian (hash)
  const tabs = document.querySelectorAll('.acc-nav a');
  const panels = document.querySelectorAll('.acc-panel');
  const show = (id) => {
    if (!document.getElementById(`panel-${id}`)) id = 'profil';
    tabs.forEach(t => {
      const on = t.getAttribute('href') === `#${id}`;
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    panels.forEach(p => { p.hidden = p.id !== `panel-${id}`; });
  };
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  // Tombol kamera di avatar besar: buka bagian Profil (tempat tombol Simpan foto)
  const avatarEdit = $('acc-avatar-edit');
  if (avatarEdit) avatarEdit.addEventListener('click', () => { if (location.hash !== '#profil') location.hash = 'profil'; });
  show(location.hash.slice(1) || 'profil');

  $('account-app').hidden = false;
  document.body.classList.add('is-ready');
  $('acc-summary-name').title = user.name || '';
}
