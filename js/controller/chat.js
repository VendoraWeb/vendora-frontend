// ─── Chat Vendora Real-Time ("1 Server untuk Semua") ─────────────────────────
// Terhubung ke server WebSocket Go (chathub) dengan pola 1 hub untuk:
//   1. Forum Komunitas Vendora (pembeli + penjual + admin)
//   2. Grup Pemilik Ruko (penjual + admin)
//   3. Ruang Sengketa 3 Pihak (pembeli + penjual + admin, terkunci sebagai bukti audit)
//   4. DM Pembeli <-> Penjual (teks, foto, dokumen PDF/DOCX/XLSX/TXT/CSV, kartu konteks,
//      reply dengan lompat pesan, edit/hapus real-time, pencarian pesan, dan transkrip bukti)
// Jika server WebSocket tidak terjangkau, otomatis fallback ke REST polling 2 detik.
import { BASE_URL, CHAT_WS_URL, getActiveSession, authHeaders } from "../config/api.js?v=20261240";
import { esc } from "../ui.js?v=20261240";

const POLL_THREAD = 2000;
const POLL_LIST = 5000;
const POLL_BADGE = 15000;
const MAX_DIM = 1600;
const MAX_DOC_BYTES = 5 * 1024 * 1024; // 5 MB untuk dokumen
const OWNERS_GROUP_ROOM = 'group:owners';
const COMMUNITY_GROUP_ROOM = 'group:community';
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const GUIDE_DISMISSED_KEY = 'vendora_chat_guide_hidden';

const isGroupRoom = (r) => r === OWNERS_GROUP_ROOM || r === COMMUNITY_GROUP_ROOM;

const ICON = {
  chat: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.4-4.6A8.4 8.4 0 0 1 3 11.5a8.5 8.5 0 0 1 9-8.4 8.5 8.5 0 0 1 9 8.4z"/></svg>',
  back: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
  close: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  expand: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  shrink: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  download: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  file: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  clip: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>',
  send: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>',
  camera: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  tick: '<svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 6 4.5 9.5 11 2"/></svg>',
  ticks: '<svg width="18" height="11" viewBox="0 0 18 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 6 4.5 9.5 11 2"/><polyline points="7.5 9.5 14 2"/></svg>',
  clock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>',
  group: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  globe: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  tag: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
  chevron: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  reply: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>',
  edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
  trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  warn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  smile: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
};

const QUICK_EMOJIS = ['😊', '😂', '😍', '👍', '🙏', '🔥', '❤️', '🎉', '👌', '😅', '😢', '😮', '🤔', '👏', '✨', '📦', '🛍️', '⭐', '✅', '❌', '🚚', '💬', '🙌', '💯'];

const QUICK_REPLIES = {
  buyer: [
    'Halo, apakah stok masih tersedia?',
    'Bisa dikirim hari ini kak?',
    'Boleh lihat foto aslinya?',
    'Terima kasih banyak!',
  ],
  seller: [
    'Halo kak, stok masih tersedia ya!',
    'Pesanan segera kami kemas dan kirim.',
    'Silakan pilih variasi lalu checkout ya kak.',
    'Terima kasih sudah berbelanja di ruko kami!',
  ],
  admin: [
    'Halo, Admin Vendora bergabung untuk mediasi 3 pihak.',
    'Mohon lampirkan bukti foto/dokumen resi atau unboxing.',
    'Terima kasih atas konfirmasinya, keputusan sedang diproses.',
  ],
  group: [
    'Halo semuanya!',
    'Ada rekomendasi produk atau promo terbaru?',
    'Terima kasih infonya!',
  ],
};

const ROLE_LABEL = { admin: 'Admin', seller: 'Penjual', buyer: 'Pembeli' };

const ALLOWED_DOC_EXT_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  csv: 'text/csv',
};

const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp,image/gif,.pdf,.docx,.doc,.xlsx,.txt,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/csv';

function formatBytes(n) {
  const num = Number(n) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function fileExtBadge(name = '', mime = '') {
  const ext = (String(name).split('.').pop() || '').toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') return { label: 'PDF', cls: 'pdf' };
  if (ext === 'docx' || ext === 'doc' || /word/.test(mime)) return { label: ext === 'doc' ? 'DOC' : 'DOCX', cls: 'doc' };
  if (ext === 'xlsx' || /sheet/.test(mime)) return { label: 'XLSX', cls: 'xls' };
  if (ext === 'csv' || mime === 'text/csv') return { label: 'CSV', cls: 'txt' };
  return { label: 'TXT', cls: 'txt' };
}

const BUYER_AVATAR_PALETTE = [
  { bg: '#0F766E', fg: '#FFFFFF' },
  { bg: '#6D28D9', fg: '#FFFFFF' },
  { bg: '#B45309', fg: '#FFFFFF' },
  { bg: '#BE185D', fg: '#FFFFFF' },
  { bg: '#334155', fg: '#FFFFFF' },
  { bg: '#047857', fg: '#FFFFFF' },
];

function senderAvatarStyle(seed, role) {
  if (role === 'admin') return { bg: '#111111', fg: '#F3DFC1' };
  if (role === 'seller') return { bg: '#1D4ED8', fg: '#FFFFFF' };
  const str = String(seed || 'u');
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return BUYER_AVATAR_PALETTE[Math.abs(h) % BUYER_AVATAR_PALETTE.length];
}

function senderInitials(name) {
  const parts = String(name || 'P').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Format nama pengirim yang jelas dan mudah dibaca di seluruh ruang chat. */
function displaySenderName(name, fallback = 'Pengguna') {
  const clean = String(name || '').trim();
  return clean || fallback;
}

// Filter kata kasar/maki-makian (selaras dengan validasi server di backend/chathub/rules.go)
const PROFANITY_SET = new Set([
  'anjing', 'anjng', 'anjg', 'babi', 'bangsat', 'bgst',
  'bajingan', 'keparat', 'brengsek', 'kampret',
  'kontol', 'kntl', 'memek', 'ngentot', 'ngentod', 'entot',
  'pepek', 'puki', 'pukimak', 'jembut', 'lonte', 'perek',
  'jalang', 'pelacur', 'tolol', 'goblok', 'goblog', 'taik', 'tai',
  'bacot', 'bacod', 'jancok', 'jancuk', 'dancok', 'asu', 'kimak',
  'fuck', 'fucking', 'shit', 'bitch', 'ashole', 'bastard', 'dick', 'pusy',
]);
const LEET_MAP = { '4': 'a', '@': 'a', '3': 'e', '1': 'i', '0': 'o', '5': 's', '$': 's', '7': 't' };

function normalizeWord(tok) {
  let out = '';
  let prev = '';
  for (const ch of tok.toLowerCase()) {
    const mapped = LEET_MAP[ch] || ch;
    if (!/[a-z]/.test(mapped)) continue;
    if (mapped === prev) continue;
    out += mapped;
    prev = mapped;
  }
  return out;
}

function hasProfanity(text) {
  if (!text) return false;
  const tokens = String(text).split(/[\s.,;:!?()[\]{}"'`~_+=\\/|<>-]+/);
  for (const tok of tokens) {
    if (!tok) continue;
    if (PROFANITY_SET.has(normalizeWord(tok))) return true;
  }
  return false;
}

export const mediaUrl = (id) => `${BASE_URL}/chat/media/${encodeURIComponent(id)}`;
const convRoom = (shopId, buyerId) => `conv:${shopId}:${buyerId}`;

// ─── Waktu ──────────────────────────────────────────────────────────────────
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function dayLabel(d) {
  const today = new Date();
  const yest = new Date(); yest.setDate(today.getDate() - 1);
  if (dayKey(d) === dayKey(today)) return 'Hari ini';
  if (dayKey(d) === dayKey(yest)) return 'Kemarin';
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
const clock = (d) => d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
function listTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (dayKey(d) === dayKey(new Date())) return clock(d);
  const label = dayLabel(d);
  return label === 'Kemarin' ? label : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

function richText(t) {
  return esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

// ─── Foto & Lampiran Dokumen Aman ───────────────────────────────────────────
export function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { reject(new Error('Pilih file foto (JPG, PNG, WEBP, atau GIF).')); return; }
    if (file.size > 15 * 1024 * 1024) { reject(new Error('Foto terlalu besar (maksimal 15 MB).')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Foto tidak bisa dibaca.'));
    reader.onload = () => {
      if (file.type === 'image/gif' && file.size < 2.5 * 1024 * 1024) { resolve(reader.result); return; }
      const img = new Image();
      img.onerror = () => reject(new Error('Foto tidak bisa dibuka.'));
      img.onload = () => {
        const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function prepareAttachment(file) {
  if (!file) throw new Error('Pilih file terlebih dahulu.');
  if (/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
    const dataUrl = await compressImage(file);
    return {
      dataUrl,
      name: file.name || 'foto.jpg',
      size: file.size || 0,
      kind: 'image',
      mime: file.type === 'image/gif' ? 'image/gif' : 'image/jpeg',
    };
  }
  const ext = (String(file.name || '').split('.').pop() || '').toLowerCase();
  const mappedMime = ALLOWED_DOC_EXT_MIME[ext] || (Object.values(ALLOWED_DOC_EXT_MIME).includes(file.type) ? file.type : '');
  if (!mappedMime) {
    throw new Error('Format file didukung: JPG, PNG, WEBP, GIF, PDF, DOCX, DOC, XLSX, TXT, atau CSV.');
  }
  if (file.size > MAX_DOC_BYTES) {
    throw new Error('Ukuran dokumen maksimal 5 MB.');
  }
  if (file.size === 0) {
    throw new Error('File kosong tidak dapat dikirim.');
  }
  const rawUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Dokumen tidak bisa dibaca.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
  const comma = rawUrl.indexOf(',');
  if (comma < 0) throw new Error('Format file tidak valid.');
  const normalizedDataUrl = `data:${mappedMime};base64,${rawUrl.slice(comma + 1)}`;
  return {
    dataUrl: normalizedDataUrl,
    name: file.name || `dokumen.${ext || 'pdf'}`,
    size: file.size,
    kind: 'file',
    mime: mappedMime,
  };
}

// ─── Simpan Foto ke Galeri / Dokumen ke Perangkat ───────────────────────────
async function saveAttachmentToDevice(url, fileName = 'lampiran', kind = 'file') {
  if (!url || url === '#') return;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    let finalName = String(fileName || (kind === 'image' ? 'foto_vendora.jpg' : 'dokumen_vendora')).trim();
    if (!finalName.includes('.')) {
      const mimeExt = {
        'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
        'application/pdf': '.pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
        'application/msword': '.doc',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
        'text/plain': '.txt', 'text/csv': '.csv',
      }[blob.type] || '';
      finalName += mimeExt;
    }

    // Di iOS (iPhone/iPad), Web Share API membuka sheet asli "Simpan Gambar" ke Galeri Foto.
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (kind === 'image' && isIOS && typeof File === 'function' && navigator.canShare) {
      const f = new File([blob], finalName, { type: blob.type || 'image/jpeg' });
      if (navigator.canShare({ files: [f] })) {
        try {
          await navigator.share({ files: [f], title: finalName });
          return;
        } catch (shareErr) {
          if (shareErr && shareErr.name === 'AbortError') return;
        }
      }
    }

    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    if (window.showAlert) {
      window.showAlert(
        kind === 'image'
          ? 'Foto berhasil disimpan ke galeri / perangkat.'
          : `File "${finalName}" berhasil disimpan.`,
        'success'
      );
    }
  } catch {
    // Fallback terakhir bila fetch diblokir
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'lampiran';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

// ─── Lightbox foto + tombol Simpan ke Galeri ────────────────────────────────
function openLightbox(src, fileName = 'foto_vendora.jpg') {
  let box = document.getElementById('cm-lightbox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'cm-lightbox';
    box.className = 'cm-lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Foto');
    box.innerHTML = `
      <div class="cm-lightbox-bar">
        <button type="button" class="cm-lightbox-dl" aria-label="Simpan ke Galeri">${ICON.download}<span>Simpan ke Galeri</span></button>
        <button type="button" class="cm-lightbox-x" aria-label="Tutup">${ICON.close}</button>
      </div>
      <img alt="">`;
    box.addEventListener('click', (e) => {
      if (e.target.closest('.cm-lightbox-dl')) return;
      if (e.target.tagName !== 'IMG') box.classList.remove('is-open');
    });
    box.querySelector('.cm-lightbox-dl').addEventListener('click', (e) => {
      e.stopPropagation();
      saveAttachmentToDevice(box.dataset.src || '', box.dataset.name || 'foto_vendora.jpg', 'image');
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.classList.remove('is-open'); });
    document.body.appendChild(box);
  }
  box.dataset.src = src;
  box.dataset.name = fileName;
  box.querySelector('img').src = src;
  box.classList.add('is-open');
  box.querySelector('.cm-lightbox-x').focus();
}

// ─── API REST Helpers ───────────────────────────────────────────────────────
async function reqJSON(path, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  const headers = authHeaders(body !== undefined ? { 'Content-Type': 'application/json' } : {});
  const opts = { method, headers };
  if (body !== undefined) {
    opts.body = JSON.stringify(body);
  }
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const to = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  if (ctrl) opts.signal = ctrl.signal;
  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  try {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Gagal memproses chat (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data.data;
  } finally {
    if (to) clearTimeout(to);
  }
}

// ─── Klien WebSocket 1-Server dengan Fallback Otomatis ──────────────────────
function createWSManager(token) {
  let ws = null;
  let authed = false;
  let closed = false;
  let backoff = 2000;
  let retryTimer = null;
  let activeRoom = '';
  let lastLatencyMs = null;
  const listeners = new Set();

  const notify = (evt) => listeners.forEach((fn) => { try { fn(evt); } catch { /* abaikan */ } });

  function sendFrame(frame) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !authed) return false;
    try {
      ws.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }

  function scheduleReconnect() {
    if (closed || !CHAT_WS_URL) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      backoff = Math.min(backoff * 2, 15000);
      connect();
    }, backoff);
  }

  function connect() {
    if (closed || !CHAT_WS_URL || !token) return;
    if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
    try {
      ws = new WebSocket(CHAT_WS_URL);
    } catch {
      scheduleReconnect();
      return;
    }
    let authStart = 0;
    ws.onopen = () => {
      authed = false;
      authStart = performance.now();
      try { ws.send(JSON.stringify({ type: 'auth', token })); } catch { /* abaikan */ }
    };
    ws.onmessage = (e) => {
      let frame;
      try { frame = JSON.parse(e.data); } catch { return; }
      if (frame.type === 'ack' && frame.action === 'auth') {
        authed = true;
        backoff = 2000;
        const rtt = authStart ? Math.max(1, Math.round(performance.now() - authStart)) : null;
        // Hindari menampilkan lonjakan cold-connect awal (>400ms) sebagai latensi WS reguler
        lastLatencyMs = (rtt && rtt <= 400) ? rtt : null;
        notify({ type: 'ws_state', connected: true, latencyMs: lastLatencyMs });
        if (activeRoom) sendFrame({ type: 'join', room: activeRoom });
        return;
      }
      notify(frame);
    };
    ws.onclose = () => {
      const wasAuthed = authed;
      authed = false;
      ws = null;
      if (wasAuthed) notify({ type: 'ws_state', connected: false });
      scheduleReconnect();
    };
    ws.onerror = () => { /* onclose menangani fallback & reconnect */ };
  }

  connect();

  return {
    isConnected: () => Boolean(ws && ws.readyState === WebSocket.OPEN && authed),
    getLatencyMs: () => lastLatencyMs,
    setLatencyMs(ms) { lastLatencyMs = Math.max(1, Math.round(ms)); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    joinRoom(room) {
      if (activeRoom && activeRoom !== room) sendFrame({ type: 'leave', room: activeRoom });
      activeRoom = room;
      if (room) sendFrame({ type: 'join', room });
    },
    leaveRoom(room) {
      if (activeRoom === room) activeRoom = '';
      if (room) sendFrame({ type: 'leave', room });
    },
    sendFrame,
    close() {
      closed = true;
      clearTimeout(retryTimer);
      if (ws) { try { ws.close(); } catch { /* abaikan */ } }
    },
  };
}

// ─── Utas Pesan (Grup / Sengketa / DM) ──────────────────────────────────────
function createThread(root, conv, wsMgr, { onActivity, onComposeMode } = {}) {
  const room = conv.room || convRoom(conv.shopId, conv.buyerId);
  const isGroup = isGroupRoom(room);
  const isMine = (m) => m.sender_id === conv.myId && m.kind !== 'system';

  const box = root.querySelector('.cm-messages');
  const subEl = root.querySelector('.cdock-sub');
  const lockBanner = root.querySelector('.cm-lock-banner');
  const transcriptBtn = root.querySelector('.cm-export-btn');
  const membersPanel = root.querySelector('.cm-members-panel');
  const membersBtn = root.querySelector('.cm-members-btn');
  const membersCountEl = root.querySelector('.cm-members-count');
  const searchBtn = root.querySelector('.cm-search-toggle');
  const searchBar = root.querySelector('.cm-inthread-search');
  const searchInput = root.querySelector('.cm-inthread-search input');
  const searchCount = root.querySelector('.cm-inthread-count');
  const searchPrev = root.querySelector('.cm-inthread-prev');
  const searchNext = root.querySelector('.cm-inthread-next');
  const searchClose = root.querySelector('.cm-inthread-close');
  const rendered = new Map(); // id -> { el, msg, grouped }

  let lastDay = '';
  let lastSenderKey = '';
  let lastSenderTs = 0;
  let timer = null;
  let stopped = false;
  let firstLoad = true;
  let sending = 0;
  let tempSeq = 0;
  let locked = Boolean(conv.isDispute);
  let onlineUsers = [];
  let typingMap = new Map();
  let typingClearTimer = null;
  let searchHits = [];
  let searchIdx = -1;

  box.innerHTML = '<div class="cm-loading">Memuat percakapan…</div>';
  if (lockBanner) lockBanner.hidden = !locked;
  if (membersPanel) { membersPanel.hidden = true; membersPanel.innerHTML = ''; }
  if (membersBtn) membersBtn.hidden = !isGroup;
  if (membersCountEl) membersCountEl.textContent = '1';
  if (searchBar) { searchBar.hidden = true; if (searchInput) searchInput.value = ''; }

  const nearBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const toBottom = () => { box.scrollTop = box.scrollHeight; };

  function renderMembersPanel() {
    if (!membersPanel || !isGroup) return;
    const list = onlineUsers.length
      ? onlineUsers
      : [{ user_id: conv.myId, name: conv.myName || 'Kamu', role: conv.role || 'buyer' }];
    membersPanel.innerHTML = `
      <div class="cm-members-head">
        <b>Anggota online (${list.length})</b>
        <small>Real-time via WebSocket</small>
      </div>
      <ul class="cm-members-list">
        ${list.map((u) => {
          const self = u.user_id === conv.myId;
          const label = displaySenderName(u.name, self ? 'Kamu' : 'Pengguna');
          const rText = ROLE_LABEL[u.role] || '';
          const av = senderAvatarStyle(u.user_id || label, u.role);
          return `<li>
            <span class="cm-member-av" style="background:${av.bg};color:${av.fg}" aria-hidden="true">${esc(senderInitials(label))}</span>
            <span class="cm-member-name">${esc(label)}${self ? ' <em>(Kamu)</em>' : ''}</span>
            ${rText ? `<span class="cm-role-pill cm-role-pill--${esc(u.role)}">${esc(rText)}</span>` : ''}
          </li>`;
        }).join('')}
      </ul>`;
  }

  const onMembersToggle = () => {
    if (!membersPanel || !isGroup) return;
    const opening = membersPanel.hidden;
    if (opening) renderMembersPanel();
    membersPanel.hidden = !opening;
    membersBtn?.setAttribute('aria-expanded', opening ? 'true' : 'false');
  };
  membersBtn?.addEventListener('click', onMembersToggle);

  function updateSubtitle() {
    if (membersCountEl && isGroup) {
      membersCountEl.textContent = String(Math.max(1, onlineUsers.length));
    }
    if (!subEl) return;
    const now = Date.now();
    const activeTypers = [];
    typingMap.forEach((v, k) => {
      if (v.until > now) activeTypers.push(v.name);
      else typingMap.delete(k);
    });
    if (activeTypers.length) {
      subEl.innerHTML = `<span class="cm-typing-text">${esc(activeTypers[0])} sedang mengetik…</span>`;
      return;
    }
    if (wsMgr && wsMgr.isConnected()) {
      const count = Math.max(1, onlineUsers.length);
      const ms = wsMgr.getLatencyMs();
      const wsTag = ms ? `Live · ${ms}ms` : 'Live';
      const detail = isGroup
        ? `${count} online`
        : count > 1
          ? `${count} aktif`
          : (conv.subtitle || 'Terhubung');
      subEl.innerHTML = `<span class="cm-online-dot" aria-hidden="true"></span><span class="cm-live-tag">${esc(wsTag)}</span> · ${esc(detail)}`;
      if (membersPanel && !membersPanel.hidden) renderMembersPanel();
      return;
    }
    subEl.textContent = conv.subtitle || 'Sinkronisasi otomatis';
  }

  function setLocked(val) {
    locked = Boolean(val);
    if (lockBanner) lockBanner.hidden = !locked;
    rendered.forEach((entry) => {
      if (isMine(entry.msg)) {
        entry.el.innerHTML = rowHTML(entry.msg, true, { grouped: entry.grouped });
      }
    });
  }

  function canMutate(m) {
    if (locked || !m || !m.id || String(m.id).startsWith('tmp')) return false;
    if (!isMine(m) || m.deleted_at || m.auto || m.kind === 'system' || m.kind === 'greeting') return false;
    const created = new Date(m.created_at).getTime();
    if (!created || Date.now() - created > EDIT_WINDOW_MS) return false;
    return true;
  }

  function contextCardHTML(card) {
    if (!card || !card.title) return '';
    const isOrder = card.type === 'order';
    const label = isOrder ? 'Referensi Pesanan' : 'Produk Ditanyakan';
    const thumb = card.image
      ? `<img class="cm-ctx-card-img" src="${esc(card.image)}" alt="" loading="lazy">`
      : `<span class="cm-ctx-card-ico" aria-hidden="true">${isOrder ? ICON.shield : ICON.tag}</span>`;
    const inner = `
      ${thumb}
      <span class="cm-ctx-card-body">
        <small>${esc(label)}</small>
        <b>${esc(card.title)}</b>
        ${card.meta ? `<span>${esc(card.meta)}</span>` : ''}
      </span>`;
    if (card.link) {
      return `<a class="cm-ctx-card" href="${esc(card.link)}">${inner}</a>`;
    }
    return `<div class="cm-ctx-card">${inner}</div>`;
  }

  function attachmentHTML(m, deleted) {
    if (deleted) return '';
    const att = m.attachment;
    // Dokumen (PDF / DOCX / XLSX / TXT / CSV)
    if (att && att.kind === 'file') {
      const badge = fileExtBadge(att.name, att.mime);
      const href = att.id ? mediaUrl(att.id) : (m._fileUrl || '#');
      const fname = att.name || 'dokumen_vendora';
      return `
        <a class="cm-file-card" href="${esc(href)}" download="${esc(fname)}" data-save-url="${esc(href)}" data-save-name="${esc(fname)}" data-save-kind="file">
          <span class="cm-file-badge cm-file-badge--${badge.cls}">${esc(badge.label)}</span>
          <span class="cm-file-info">
            <b title="${esc(fname)}">${esc(fname)}</b>
            <small>${esc(formatBytes(att.size))} · Klik untuk simpan</small>
          </span>
          <span class="cm-file-dl" aria-hidden="true">${ICON.download}<span>Simpan</span></span>
        </a>`;
    }
    // Foto (baik dari field legacy `image` maupun `attachment.kind === 'image'`)
    const imgSrc = m._preview || (m.image ? mediaUrl(m.image) : (att && att.id ? mediaUrl(att.id) : ''));
    if (!imgSrc) return '';
    const imgName = (att && att.name) ? att.name : `foto_vendora_${String(m.id || Date.now()).slice(-6)}.jpg`;
    return `
      <div class="cm-photo-wrap">
        <button type="button" class="cm-photo" data-full="${esc(imgSrc)}" data-name="${esc(imgName)}" aria-label="Perbesar foto"><img src="${esc(imgSrc)}" alt="Foto" loading="lazy"></button>
        <button type="button" class="cm-photo-save" data-save-url="${esc(imgSrc)}" data-save-name="${esc(imgName)}" data-save-kind="image" title="Simpan foto ke galeri / perangkat">
          ${ICON.download}<span>Simpan ke Galeri</span>
        </button>
      </div>`;
  }

  function rowHTML(m, mine, { pending = false, grouped = false } = {}) {
    if (m.kind === 'system') {
      return `<div class="cm-system">${ICON.shield}<span>${esc(m.text)}</span></div>`;
    }
    const d = new Date(m.created_at);
    const deleted = Boolean(m.deleted_at);
    const status = pending
      ? `<span class="cm-tick is-pending" title="Mengirim">${ICON.clock}</span>`
      : (mine && !isGroup)
        ? `<span class="cm-tick${m.read_at ? ' is-read' : ''}" title="${m.read_at ? 'Dibaca' : 'Terkirim'}">${m.read_at ? ICON.ticks : ICON.tick}</span>`
        : '';
    const hasImg = !deleted && Boolean(m._preview || m.image || (m.attachment && m.attachment.kind === 'image'));
    const hasFile = !deleted && Boolean(m.attachment && m.attachment.kind === 'file');
    const isMultiParty = isGroup || m.sender_role === 'admin' || Boolean(m.dispute_id) || locked;
    const showSender = !mine && isMultiParty && !grouped;
    const roleText = m.sender_role && ROLE_LABEL[m.sender_role] ? ROLE_LABEL[m.sender_role] : '';
    const displaySender = displaySenderName(m.sender_name, roleText || 'Pengguna');
    const avStyle = senderAvatarStyle(m.sender_id || displaySender, m.sender_role);
    const avatarCol = (!mine && isMultiParty)
      ? (grouped
        ? '<span class="cm-av-spacer" aria-hidden="true"></span>'
        : `<span class="cm-av" style="background:${avStyle.bg};color:${avStyle.fg}" title="${esc(displaySender)}${roleText ? ` (${roleText})` : ''}" aria-hidden="true">${esc(senderInitials(displaySender))}</span>`)
      : '';
    const senderHeader = showSender
      ? `<div class="cm-sender"><b>${esc(displaySender)}</b>${roleText ? `<span class="cm-role-pill cm-role-pill--${esc(m.sender_role)}">${esc(roleText)}</span>` : ''}</div>`
      : '';
    const autoLabel = m.auto ? '<span class="cm-from">Pesan otomatis</span>' : '';
    const replyBlock = (!deleted && m.reply_preview)
      ? `<button type="button" class="cm-reply-quote" data-jump-msg="${esc(m.reply_preview.id || m.reply_to || '')}"><b>${esc(m.reply_preview.sender_name || 'Pesan')}</b><span>${esc(m.reply_preview.deleted ? 'Pesan telah dihapus' : m.reply_preview.text)}</span></button>`
      : '';
    const ctxCard = !deleted ? contextCardHTML(m.context) : '';
    const attHTML = attachmentHTML(m, deleted);
    const bodyHTML = deleted
      ? `<p class="cm-text cm-deleted">Pesan telah dihapus</p>`
      : `${ctxCard}${attHTML}${m.text ? `<p class="cm-text">${richText(m.text)}</p>` : ''}`;
    const editedTag = (!deleted && m.edited_at) ? '<span class="cm-edited">diedit</span>' : '';
    const interactive = !pending && !deleted && m.id && !String(m.id).startsWith('tmp');
    const moreBtn = interactive
      ? `<button type="button" class="cm-more-btn" data-msg-menu="${esc(m.id)}" aria-label="Menu pesan" title="Balas, Edit, atau Hapus">${ICON.chevron}</button>`
      : '';
    const adminAccent = (!mine && m.sender_role === 'admin') ? ' cm-bubble--admin' : '';

    return `
      ${interactive ? `<span class="cm-swipe-badge" aria-hidden="true">${ICON.reply}</span>` : ''}
      ${avatarCol}
      <div class="cm-bubble${adminAccent}${grouped ? ' is-grouped' : ''}${hasImg ? ' has-photo' : ''}${hasFile ? ' has-file' : ''}${hasImg && !m.text && !ctxCard ? ' photo-only' : ''}${deleted ? ' is-deleted' : ''}${interactive ? ' is-interactive' : ''}"${interactive ? ` data-msg-id="${esc(m.id)}"` : ''}>
        ${moreBtn}
        ${senderHeader}
        ${autoLabel}
        ${replyBlock}
        ${bodyHTML}
        <div class="cm-meta">${editedTag}<time datetime="${esc(m.created_at)}">${clock(d)}</time>${status}</div>
      </div>`;
  }

  function addDayIfNeeded(d) {
    const k = dayKey(d);
    if (k === lastDay) return;
    lastDay = k;
    lastSenderKey = '';
    lastSenderTs = 0;
    const sep = document.createElement('div');
    sep.className = 'cm-day';
    sep.innerHTML = `<span>${esc(dayLabel(d))}</span>`;
    box.appendChild(sep);
  }

  function append(m, { pending = false } = {}) {
    const mine = isMine(m);
    const d = new Date(m.created_at);
    addDayIfNeeded(d);
    const ts = d.getTime() || Date.now();
    const senderKey = m.kind === 'system' ? '' : `${m.sender_id || ''}:${m.sender_role || ''}`;
    const grouped = Boolean(senderKey && senderKey === lastSenderKey && (ts - lastSenderTs) < 180000);
    lastSenderKey = senderKey;
    lastSenderTs = ts;
    const row = document.createElement('div');
    row.className = m.kind === 'system'
      ? 'cm-row cm-row--system'
      : `cm-row ${mine ? 'cm-row--me' : 'cm-row--them'}${grouped ? ' is-grouped' : ''}`;
    row.dataset.id = m.id || '';
    row.dataset.read = m.read_at ? '1' : '';
    row.innerHTML = rowHTML(m, mine, { pending, grouped });
    box.appendChild(row);
    return { row, grouped };
  }

  function upsertMessage(m, { scrollIfNear = true } = {}) {
    if (!m || !m.id) return false;
    const wasBottom = firstLoad || nearBottom();
    const existing = rendered.get(m.id);
    if (existing) {
      const changed = existing.msg.text !== m.text
        || Boolean(existing.msg.edited_at) !== Boolean(m.edited_at)
        || Boolean(existing.msg.deleted_at) !== Boolean(m.deleted_at)
        || Boolean(existing.msg.read_at) !== Boolean(m.read_at);
      existing.msg = { ...existing.msg, ...m };
      if (changed) {
        existing.el.dataset.read = m.read_at ? '1' : '';
        existing.el.innerHTML = rowHTML(existing.msg, isMine(existing.msg), { grouped: existing.grouped });
      }
      return false;
    }
    box.querySelector('.cm-empty')?.remove();
    const { row: el, grouped } = append(m);
    rendered.set(m.id, { el, msg: m, grouped });
    if (scrollIfNear && wasBottom) requestAnimationFrame(toBottom);
    if (!isMine(m) && !firstLoad && !wasBottom) root.querySelector('.cm-jump')?.removeAttribute('hidden');
    return !isMine(m);
  }

  function renderAll(list) {
    const wasBottom = firstLoad || nearBottom();
    if (firstLoad) {
      box.innerHTML = list.length ? '' : `
        <div class="cm-empty">
          <span class="cm-empty-icon" aria-hidden="true">${room === COMMUNITY_GROUP_ROOM ? ICON.globe : isGroup ? ICON.group : ICON.chat}</span>
          <b>${esc(conv.title || 'Mulai percakapan')}</b>
          <span>${esc(conv.emptyHint || (isGroup ? 'Sampaikan pesan di sini agar langsung diterima semua peserta yang online.' : 'Tanyakan stok, ukuran, warna, atau kirim lampiran foto/dokumen.'))}</span>
        </div>`;
    }
    let incoming = false;
    list.forEach((m) => {
      if (upsertMessage(m, { scrollIfNear: false })) incoming = true;
    });
    if (wasBottom) requestAnimationFrame(toBottom);
    if (incoming && !firstLoad && !wasBottom) root.querySelector('.cm-jump')?.removeAttribute('hidden');
    firstLoad = false;
    return incoming || list.some((m) => !isMine(m) && !m.read_at && m.kind !== 'system');
  }

  function markRead() {
    if (isGroup || conv.role === 'admin') return;
    if (wsMgr && wsMgr.isConnected()) {
      wsMgr.sendFrame({ type: 'read', room });
      return;
    }
    reqJSON('/chat/read', { method: 'POST', body: { buyer_id: conv.buyerId, shop_id: conv.shopId } })
      .then(() => onActivity && onActivity()).catch(() => {});
  }

  let refreshing = false;
  async function fetchThreadHistory() {
    try {
      return await reqJSON(`/chat/room/history?room=${encodeURIComponent(room)}`);
    } catch (err) {
      if (!isGroup && conv.buyerId && conv.shopId && err && err.status !== 401 && err.status !== 403) {
        const legacyList = await reqJSON(`/chat/history?buyer_id=${encodeURIComponent(conv.buyerId)}&shop_id=${encodeURIComponent(conv.shopId)}`);
        return { room, kind: 'conv', locked, messages: Array.isArray(legacyList) ? legacyList : [] };
      }
      throw err;
    }
  }

  async function refresh() {
    if (stopped || sending || refreshing) return;
    refreshing = true;
    try {
      const data = await fetchThreadHistory();
      if (stopped || sending) return;
      if (data && typeof data.locked === 'boolean') setLocked(data.locked);
      const list = (data && data.messages) || [];
      const unreadIncoming = renderAll(list);
      if (unreadIncoming && document.visibilityState === 'visible') markRead();
    } catch (err) {
      console.warn('[Vendora Chat] Gagal memuat riwayat:', err?.message || err);
      if (firstLoad) {
        box.innerHTML = `<div class="cm-loading"><span>Gagal memuat pesan. Mencoba lagi…</span><button type="button" class="cm-retry-btn" data-chat-retry>Coba muat ulang</button></div>`;
      }
    } finally {
      refreshing = false;
    }
  }

  function loop() {
    clearTimeout(timer);
    if (stopped) return;
    const gap = (!firstLoad && wsMgr && wsMgr.isConnected()) ? 15000 : POLL_THREAD;
    timer = setTimeout(async () => {
      if (document.visibilityState === 'visible') await refresh();
      loop();
    }, gap);
  }

  // ── Pencarian pesan di dalam ruang percakapan ──
  function clearSearchHighlights() {
    box.querySelectorAll('.cm-row.is-match, .cm-row.is-match-current').forEach((r) => {
      r.classList.remove('is-match', 'is-match-current');
    });
  }

  function focusSearchHit(idx) {
    if (!searchHits.length) return;
    searchIdx = ((idx % searchHits.length) + searchHits.length) % searchHits.length;
    box.querySelectorAll('.cm-row.is-match-current').forEach((r) => r.classList.remove('is-match-current'));
    const target = searchHits[searchIdx];
    target.classList.add('is-match-current');
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (searchCount) searchCount.textContent = `${searchIdx + 1}/${searchHits.length}`;
  }

  function runInThreadSearch() {
    clearSearchHighlights();
    const q = (searchInput?.value || '').trim().toLowerCase();
    searchHits = [];
    searchIdx = -1;
    if (!q) {
      if (searchCount) searchCount.textContent = '';
      return;
    }
    rendered.forEach(({ el, msg }) => {
      const hay = `${msg.text || ''} ${msg.attachment?.name || ''} ${msg.context?.title || ''}`.toLowerCase();
      if (hay.includes(q)) {
        el.classList.add('is-match');
        searchHits.push(el);
      }
    });
    if (searchHits.length) {
      focusSearchHit(searchHits.length - 1);
    } else if (searchCount) {
      searchCount.textContent = '0/0';
    }
  }

  const onSearchToggle = () => {
    if (!searchBar) return;
    const opening = searchBar.hidden;
    searchBar.hidden = !opening;
    if (opening) { searchInput?.focus(); }
    else { if (searchInput) searchInput.value = ''; clearSearchHighlights(); if (searchCount) searchCount.textContent = ''; }
  };
  const onSearchClose = () => {
    if (searchBar) searchBar.hidden = true;
    if (searchInput) searchInput.value = '';
    clearSearchHighlights();
    if (searchCount) searchCount.textContent = '';
  };
  const onSearchPrev = () => focusSearchHit(searchIdx - 1);
  const onSearchNext = () => focusSearchHit(searchIdx + 1);
  searchBtn?.addEventListener('click', onSearchToggle);
  searchInput?.addEventListener('input', runInThreadSearch);
  searchPrev?.addEventListener('click', onSearchPrev);
  searchNext?.addEventListener('click', onSearchNext);
  searchClose?.addEventListener('click', onSearchClose);

  // ── Ekspor Transkrip Bukti Percakapan (.txt) untuk Mediasi & Audit ──
  const onExportTranscript = () => {
    const ordered = [...rendered.values()].map((e) => e.msg);
    if (!ordered.length) {
      if (window.showAlert) window.showAlert('Belum ada pesan untuk diekspor.', 'error');
      return;
    }
    const headerLines = [
      '====================================================================',
      'TRANSKRIP BUKTI PERCAKAPAN — VENDORA LIVE CHAT & MEDIASI',
      '====================================================================',
      `Ruang          : ${conv.title || room} (${room})`,
      `Status Audit   : ${locked ? 'TERKUNCI (Audit Lock Sengketa — Anti-Edit/Hapus)' : 'Percakapan Reguler'}`,
      `Diekspor oleh  : ${conv.myName || 'Pengguna'} (${ROLE_LABEL[conv.role] || conv.role})`,
      `Waktu Ekspor   : ${new Date().toLocaleString('id-ID')}`,
      `Jumlah Pesan   : ${ordered.length}`,
      '--------------------------------------------------------------------',
      '',
    ];
    const bodyLines = ordered.map((m, idx) => {
      const ts = new Date(m.created_at).toLocaleString('id-ID');
      const roleTag = (m.kind === 'system') ? 'SISTEM' : (ROLE_LABEL[m.sender_role] || m.sender_role || 'PENGGUNA').toUpperCase();
      const sender = m.sender_name || (isMine(m) ? (conv.myName || 'Saya') : 'Pengguna');
      const parts = [];
      if (m.context && m.context.title) parts.push(`[Konteks ${m.context.type === 'order' ? 'Pesanan' : 'Produk'}: ${m.context.title}${m.context.meta ? ` — ${m.context.meta}` : ''}]`);
      if (m.attachment) parts.push(`[Lampiran ${m.attachment.kind === 'image' ? 'Foto' : 'File'}: ${m.attachment.name} (${formatBytes(m.attachment.size)})]`);
      else if (m.image) parts.push('[Lampiran Foto]');
      if (m.deleted_at) parts.push('(Pesan telah dihapus)');
      else if (m.text) parts.push(m.text);
      const flags = [];
      if (m.edited_at && !m.deleted_at) flags.push('diedit');
      if (m.dispute_id) flags.push('sengketa');
      const flagStr = flags.length ? ` [${flags.join(', ')}]` : '';
      return `${String(idx + 1).padStart(3, '0')}. [${ts}] [${roleTag}] ${sender}${flagStr}:\n     ${parts.join(' ')}`;
    });
    const content = [...headerLines, ...bodyLines, '', '=== AKHIR TRANSKRIP ==='].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    const slug = room.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 40);
    a.href = URL.createObjectURL(blob);
    a.download = `transkrip_vendora_${slug}_${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    if (window.showAlert) window.showAlert('Transkrip bukti percakapan berhasil diunduh.', 'success');
  };
  transcriptBtn?.addEventListener('click', onExportTranscript);

  // ── Dengarkan event real-time dari server WebSocket ──
  const pendingByClientID = new Map();
  const pendingMutation = new Map(); // "edit:<id>" | "delete:<id>" -> { resolve, reject }
  const unsubscribe = wsMgr ? wsMgr.subscribe((frame) => {
    if (stopped) return;
    if (frame.type === 'ws_state') {
      if (!frame.connected) onlineUsers = [];
      updateSubtitle();
      if (frame.connected && firstLoad) refresh();
      loop();
      return;
    }
    if (frame.type === 'ack' && frame.action === 'join' && frame.room === room) {
      onlineUsers = frame.users || [];
      setLocked(frame.locked);
      updateSubtitle();
      if (firstLoad) refresh();
      return;
    }
    if (frame.type === 'presence' && frame.room === room) {
      onlineUsers = frame.users || [];
      updateSubtitle();
      return;
    }
    if (frame.type === 'typing' && frame.room === room && frame.user_id !== conv.myId) {
      if (frame.is_typing) {
        typingMap.set(frame.user_id, { name: frame.user_name || 'Pengguna', until: Date.now() + 3500 });
        clearTimeout(typingClearTimer);
        typingClearTimer = setTimeout(updateSubtitle, 3600);
      } else {
        typingMap.delete(frame.user_id);
      }
      updateSubtitle();
      return;
    }
    if (frame.type === 'room_locked' && frame.room === room) {
      setLocked(true);
      return;
    }
    if (frame.type === 'read_receipt' && frame.room === room && frame.user_id !== conv.myId) {
      rendered.forEach((entry) => {
        if (isMine(entry.msg) && !entry.msg.read_at) {
          entry.msg.read_at = new Date().toISOString();
          entry.el.dataset.read = '1';
          entry.el.innerHTML = rowHTML(entry.msg, true, { grouped: entry.grouped });
        }
      });
      return;
    }
    if (frame.type === 'ack' && frame.action === 'send' && frame.client_msg_id) {
      const resolver = pendingByClientID.get(frame.client_msg_id);
      if (resolver) {
        pendingByClientID.delete(frame.client_msg_id);
        if (resolver.startedAt) {
          wsMgr.setLatencyMs(performance.now() - resolver.startedAt);
          updateSubtitle();
        }
        resolver.resolve(frame.message);
      }
      return;
    }
    if (frame.type === 'ack' && (frame.action === 'edit' || frame.action === 'delete')) {
      const mid = frame.message_id || (frame.message && frame.message.id);
      const key = `${frame.action}:${mid}`;
      const resolver = pendingMutation.get(key);
      if (resolver) {
        pendingMutation.delete(key);
        resolver.resolve(frame.message);
      }
      return;
    }
    if (frame.type === 'error' && frame.client_msg_id) {
      const resolver = pendingByClientID.get(frame.client_msg_id);
      if (resolver) {
        pendingByClientID.delete(frame.client_msg_id);
        resolver.reject(new Error(frame.error || 'Pesan gagal diproses'));
      }
      return;
    }
    if (frame.type === 'error' && frame.code === 'chat_locked_dispute') {
      setLocked(true);
      if (window.showAlert) window.showAlert(frame.error, 'error');
      return;
    }
    if (frame.type === 'message' && frame.room === room && frame.message) {
      const isIncoming = upsertMessage(frame.message);
      if (frame.message.kind === 'system' && frame.message.dispute_id) setLocked(true);
      if (isIncoming && document.visibilityState === 'visible') markRead();
      onActivity && onActivity();
      return;
    }
    if ((frame.type === 'message_updated' || frame.type === 'message_deleted') && frame.room === room && frame.message) {
      upsertMessage(frame.message, { scrollIfNear: false });
    }
  }) : () => {};

  if (wsMgr) wsMgr.joinRoom(room);
  updateSubtitle();

  async function send({ text, attachment, replyTo, context }) {
    const now = new Date().toISOString();
    const clientMsgId = `tmp${++tempSeq}_${Date.now()}`;
    const hasAtt = Boolean(attachment && attachment.dataUrl);
    const temp = {
      id: clientMsgId,
      sender_id: conv.myId,
      text,
      created_at: now,
      _preview: (hasAtt && attachment.kind === 'image') ? attachment.dataUrl : '',
      attachment: (hasAtt && attachment.kind === 'file') ? { name: attachment.name, size: attachment.size, mime: attachment.mime, kind: 'file' } : null,
      context: context || null,
    };
    box.querySelector('.cm-empty')?.remove();
    const { row, grouped } = append(temp, { pending: true });
    row.classList.add('is-pending');
    toBottom();
    sending++;
    try {
      let msg;
      // Pesan teks murni tanpa lampiran/kartu konteks dikirim lewat WebSocket real-time
      if (!hasAtt && !context && wsMgr && wsMgr.isConnected()) {
        const startedAt = performance.now();
        msg = await new Promise((resolve, reject) => {
          const to = setTimeout(() => {
            pendingByClientID.delete(clientMsgId);
            reject(new Error('Waktu kirim habis, mencoba lagi'));
          }, 8000);
          pendingByClientID.set(clientMsgId, {
            startedAt,
            resolve: (m) => { clearTimeout(to); resolve(m); },
            reject: (e) => { clearTimeout(to); reject(e); },
          });
          const ok = wsMgr.sendFrame({
            type: 'send', room, text, reply_to: replyTo || '', client_msg_id: clientMsgId,
          });
          if (!ok) {
            clearTimeout(to);
            pendingByClientID.delete(clientMsgId);
            reject(new Error('WS terputus'));
          }
        }).catch(() => reqJSON('/chat/room/send', { method: 'POST', body: { room, text, reply_to: replyTo || '' } }));
      } else {
        // Lampiran foto/dokumen atau kartu konteks dikirim lewat endpoint ruang serbaguna `/chat/room/send`
        // (berlaku untuk DM, Ruang Sengketa 3 Pihak termasuk Admin, Grup Pemilik Ruko, dan Forum Komunitas).
        const payload = {
          room,
          text,
          reply_to: replyTo || '',
          file: hasAtt ? attachment.dataUrl : '',
          file_name: hasAtt ? attachment.name : '',
          context: context || undefined,
        };
        msg = await reqJSON('/chat/room/send', { method: 'POST', body: payload });
      }

      if (rendered.has(msg.id)) {
        row.remove();
      } else {
        row.classList.remove('is-pending');
        row.dataset.id = msg.id;
        const hydrated = { ...msg, _preview: temp._preview };
        row.innerHTML = rowHTML(hydrated, true, { grouped });
        rendered.set(msg.id, { el: row, msg: hydrated, grouped });
      }
      onActivity && onActivity();
      return true;
    } catch (e) {
      row.classList.add('is-failed');
      const meta = row.querySelector('.cm-meta');
      if (meta) meta.innerHTML = '<span class="cm-failed">Gagal terkirim</span>';
      throw e;
    } finally {
      sending--;
    }
  }

  // Edit & Hapus pesan: prioritaskan WebSocket agar langsung broadcast real-time ke semua peserta,
  // dengan fallback otomatis ke REST bila WebSocket tidak tersambung.
  async function editMessage(messageId, newText) {
    let updated;
    if (wsMgr && wsMgr.isConnected()) {
      updated = await new Promise((resolve, reject) => {
        const key = `edit:${messageId}`;
        const to = setTimeout(() => { pendingMutation.delete(key); reject(new Error('timeout')); }, 6000);
        pendingMutation.set(key, {
          resolve: (m) => { clearTimeout(to); resolve(m); },
          reject: (e) => { clearTimeout(to); reject(e); },
        });
        if (!wsMgr.sendFrame({ type: 'edit', message_id: messageId, text: newText })) {
          clearTimeout(to); pendingMutation.delete(key); reject(new Error('ws_closed'));
        }
      }).catch(() => reqJSON(`/chat/messages/${encodeURIComponent(messageId)}`, { method: 'PATCH', body: { text: newText } }));
    } else {
      updated = await reqJSON(`/chat/messages/${encodeURIComponent(messageId)}`, { method: 'PATCH', body: { text: newText } });
    }
    upsertMessage(updated, { scrollIfNear: false });
    return updated;
  }

  async function deleteMessage(messageId) {
    let deleted;
    if (wsMgr && wsMgr.isConnected()) {
      deleted = await new Promise((resolve, reject) => {
        const key = `delete:${messageId}`;
        const to = setTimeout(() => { pendingMutation.delete(key); reject(new Error('timeout')); }, 6000);
        pendingMutation.set(key, {
          resolve: (m) => { clearTimeout(to); resolve(m); },
          reject: (e) => { clearTimeout(to); reject(e); },
        });
        if (!wsMgr.sendFrame({ type: 'delete', message_id: messageId })) {
          clearTimeout(to); pendingMutation.delete(key); reject(new Error('ws_closed'));
        }
      }).catch(() => reqJSON(`/chat/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' }));
    } else {
      deleted = await reqJSON(`/chat/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' });
    }
    upsertMessage(deleted, { scrollIfNear: false });
    return deleted;
  }

  let lastTypingSent = 0;
  function sendTyping(isTyping) {
    if (!wsMgr || !wsMgr.isConnected()) return;
    const now = Date.now();
    if (isTyping && now - lastTypingSent < 2000) return;
    lastTypingSent = now;
    wsMgr.sendFrame({ type: 'typing', room, is_typing: isTyping });
  }

  // ── Menu konteks gaya modern dengan konfirmasi hapus inline (tanpa window.confirm) ──
  let ctxMenu = root.querySelector('.cm-ctx-menu');
  if (!ctxMenu) {
    ctxMenu = document.createElement('div');
    ctxMenu.className = 'cm-ctx-menu';
    ctxMenu.setAttribute('role', 'menu');
    ctxMenu.hidden = true;
    root.appendChild(ctxMenu);
  }
  const closeCtxMenu = () => { ctxMenu.hidden = true; ctxMenu.innerHTML = ''; };

  function messageMediaInfo(m) {
    if (!m || m.deleted_at) return null;
    const att = m.attachment;
    if (att && att.kind === 'file' && att.id) {
      return { url: mediaUrl(att.id), name: att.name || 'dokumen_vendora', kind: 'file', label: 'Simpan file' };
    }
    const imgSrc = m._preview || (m.image ? mediaUrl(m.image) : (att && att.id ? mediaUrl(att.id) : ''));
    if (imgSrc) {
      return {
        url: imgSrc,
        name: (att && att.name) ? att.name : `foto_vendora_${String(m.id || Date.now()).slice(-6)}.jpg`,
        kind: 'image',
        label: 'Simpan ke Galeri',
      };
    }
    return null;
  }

  function openCtxMenu(msgId, clientX, clientY) {
    const entry = rendered.get(msgId);
    if (!entry || entry.msg.deleted_at || entry.msg.kind === 'system') return;
    const m = entry.msg;
    const mut = canMutate(m);
    const media = messageMediaInfo(m);
    const lockNote = (locked && isMine(m) && !m.auto)
      ? '<div class="cm-ctx-note">Edit &amp; hapus terkunci (Audit Sengketa)</div>'
      : '';
    ctxMenu.innerHTML = `
      <button type="button" class="cm-ctx-item" data-ctx-reply="${esc(m.id)}" role="menuitem">${ICON.reply}<span>Balas pesan</span></button>
      ${media ? `<button type="button" class="cm-ctx-item" data-ctx-save="${esc(m.id)}" role="menuitem">${ICON.download}<span>${esc(media.label)}</span></button>` : ''}
      ${mut ? `<button type="button" class="cm-ctx-item" data-ctx-edit="${esc(m.id)}" role="menuitem">${ICON.edit}<span>Edit pesan</span></button>` : ''}
      ${mut ? `<button type="button" class="cm-ctx-item is-danger" data-ctx-delete-ask="${esc(m.id)}" role="menuitem">${ICON.trash}<span>Hapus pesan</span></button>` : ''}
      ${lockNote}`;
    ctxMenu.hidden = false;
    const rect = root.getBoundingClientRect();
    const mw = ctxMenu.offsetWidth || 184;
    const mh = ctxMenu.offsetHeight || 144;
    const z = root.currentCSSZoom || 1;
    const left = Math.max(10, Math.min((clientX - rect.left) / z, rect.width / z - mw - 10));
    const top = Math.max(52, Math.min((clientY - rect.top) / z, rect.height / z - mh - 68));
    ctxMenu.style.left = `${left}px`;
    ctxMenu.style.top = `${top}px`;
  }

  const onCtxClick = (e) => {
    const rep = e.target.closest('[data-ctx-reply]');
    if (rep) {
      const entry = rendered.get(rep.dataset.ctxReply);
      closeCtxMenu();
      if (entry && onComposeMode) onComposeMode({ mode: 'reply', msg: entry.msg });
      return;
    }
    const sv = e.target.closest('[data-ctx-save]');
    if (sv) {
      const entry = rendered.get(sv.dataset.ctxSave);
      closeCtxMenu();
      const media = entry ? messageMediaInfo(entry.msg) : null;
      if (media) saveAttachmentToDevice(media.url, media.name, media.kind);
      return;
    }
    const ed = e.target.closest('[data-ctx-edit]');
    if (ed) {
      const entry = rendered.get(ed.dataset.ctxEdit);
      closeCtxMenu();
      if (entry && onComposeMode) onComposeMode({ mode: 'edit', msg: entry.msg });
      return;
    }
    const delAsk = e.target.closest('[data-ctx-delete-ask]');
    if (delAsk) {
      const id = delAsk.dataset.ctxDeleteAsk;
      ctxMenu.innerHTML = `
        <div class="cm-ctx-confirm">
          <p>Hapus pesan ini?</p>
          <div class="cm-ctx-confirm-actions">
            <button type="button" class="cm-ctx-btn-cancel" data-ctx-cancel>Batal</button>
            <button type="button" class="cm-ctx-btn-del" data-ctx-delete-yes="${esc(id)}">Ya, hapus</button>
          </div>
        </div>`;
      return;
    }
    if (e.target.closest('[data-ctx-cancel]')) {
      closeCtxMenu();
      return;
    }
    const delYes = e.target.closest('[data-ctx-delete-yes]');
    if (delYes) {
      const id = delYes.dataset.ctxDeleteYes;
      closeCtxMenu();
      deleteMessage(id).catch((err) => {
        if (window.showAlert) window.showAlert(err.message || 'Pesan tidak dapat dihapus.', 'error');
      });
    }
  };
  const onDocPointerDown = (e) => { if (!ctxMenu.hidden && !ctxMenu.contains(e.target)) closeCtxMenu(); };
  ctxMenu.addEventListener('click', onCtxClick);
  document.addEventListener('pointerdown', onDocPointerDown);

  const onBoxClick = (e) => {
    if (e.target.closest('[data-chat-retry]')) {
      box.innerHTML = '<div class="cm-loading">Memuat ulang percakapan…</div>';
      refresh();
      return;
    }
    const jump = e.target.closest('[data-jump-msg]');
    if (jump && jump.dataset.jumpMsg) {
      const target = rendered.get(jump.dataset.jumpMsg);
      if (target && target.el) {
        target.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.el.classList.remove('is-flash');
        void target.el.offsetWidth;
        target.el.classList.add('is-flash');
        setTimeout(() => target.el.classList.remove('is-flash'), 1500);
      }
      return;
    }
    const saveEl = e.target.closest('[data-save-url]');
    if (saveEl) {
      e.preventDefault();
      e.stopPropagation();
      saveAttachmentToDevice(
        saveEl.dataset.saveUrl,
        saveEl.dataset.saveName || 'lampiran',
        saveEl.dataset.saveKind || 'file'
      );
      return;
    }
    const ph = e.target.closest('.cm-photo');
    if (ph) { openLightbox(ph.dataset.full, ph.dataset.name || 'foto_vendora.jpg'); return; }

    const menuBtn = e.target.closest('[data-msg-menu]');
    if (menuBtn) {
      e.stopPropagation();
      const r = menuBtn.getBoundingClientRect();
      openCtxMenu(menuBtn.dataset.msgMenu, r.left - 136, r.bottom + 4);
    }
  };

  const onContextMenu = (e) => {
    const bubble = e.target.closest('.cm-bubble.is-interactive');
    if (!bubble) return;
    e.preventDefault();
    openCtxMenu(bubble.dataset.msgId, e.clientX, e.clientY);
  };

  let swipeState = null;
  let longPressTimer = null;
  const clearLongPress = () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } };

  const onPointerDown = (e) => {
    if (e.button === 2) return;
    if (e.target.closest('button, a')) return;
    const bubble = e.target.closest('.cm-bubble.is-interactive');
    if (!bubble) return;
    const row = bubble.closest('.cm-row');
    swipeState = {
      id: bubble.dataset.msgId,
      bubble,
      badge: row ? row.querySelector('.cm-swipe-badge') : null,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      swiping: false,
      pointerType: e.pointerType,
    };
    if (e.pointerType === 'touch') {
      clearLongPress();
      longPressTimer = setTimeout(() => {
        if (swipeState && !swipeState.swiping) {
          const { id, startX, startY } = swipeState;
          swipeState = null;
          openCtxMenu(id, startX, startY);
        }
      }, 450);
    }
  };

  const onPointerMove = (e) => {
    if (!swipeState) return;
    const dx = e.clientX - swipeState.startX;
    const dy = e.clientY - swipeState.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearLongPress();
    if (!swipeState.swiping) {
      if (dx > 12 && dx > Math.abs(dy) * 1.4) {
        swipeState.swiping = true;
        swipeState.bubble.classList.add('is-swiping');
      } else if (Math.abs(dy) > 12) {
        swipeState = null;
        return;
      } else {
        return;
      }
    }
    const clamped = Math.max(0, Math.min(dx, 56));
    swipeState.dx = clamped;
    swipeState.bubble.style.transform = `translateX(${clamped}px)`;
    if (swipeState.badge) {
      swipeState.badge.style.opacity = String(Math.min(1, clamped / 40));
      swipeState.badge.style.transform = `scale(${0.7 + 0.3 * Math.min(1, clamped / 44)})`;
    }
  };

  const endSwipe = () => {
    clearLongPress();
    if (!swipeState) return;
    const st = swipeState;
    swipeState = null;
    st.bubble.classList.remove('is-swiping');
    st.bubble.style.transform = '';
    if (st.badge) { st.badge.style.opacity = ''; st.badge.style.transform = ''; }
    if (st.swiping && st.dx >= 44) {
      const entry = rendered.get(st.id);
      if (entry && onComposeMode) onComposeMode({ mode: 'reply', msg: entry.msg });
    }
  };

  const onScroll = () => {
    closeCtxMenu();
    if (nearBottom()) root.querySelector('.cm-jump')?.setAttribute('hidden', '');
  };

  box.addEventListener('click', onBoxClick);
  box.addEventListener('contextmenu', onContextMenu);
  box.addEventListener('pointerdown', onPointerDown);
  box.addEventListener('pointermove', onPointerMove);
  box.addEventListener('pointerup', endSwipe);
  box.addEventListener('pointercancel', endSwipe);
  box.addEventListener('scroll', onScroll);

  const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
  document.addEventListener('visibilitychange', onVisible);

  refresh().then(loop);

  return {
    room,
    isGroup,
    send,
    editMessage,
    sendTyping,
    refresh,
    toBottom,
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(typingClearTimer);
      clearLongPress();
      closeCtxMenu();
      ctxMenu.removeEventListener('click', onCtxClick);
      document.removeEventListener('pointerdown', onDocPointerDown);
      box.removeEventListener('click', onBoxClick);
      box.removeEventListener('contextmenu', onContextMenu);
      box.removeEventListener('pointerdown', onPointerDown);
      box.removeEventListener('pointermove', onPointerMove);
      box.removeEventListener('pointerup', endSwipe);
      box.removeEventListener('pointercancel', endSwipe);
      box.removeEventListener('scroll', onScroll);
      membersBtn?.removeEventListener('click', onMembersToggle);
      searchBtn?.removeEventListener('click', onSearchToggle);
      searchInput?.removeEventListener('input', runInThreadSearch);
      searchPrev?.removeEventListener('click', onSearchPrev);
      searchNext?.removeEventListener('click', onSearchNext);
      searchClose?.removeEventListener('click', onSearchClose);
      transcriptBtn?.removeEventListener('click', onExportTranscript);
      if (membersPanel) membersPanel.hidden = true;
      if (searchBar) searchBar.hidden = true;
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
      if (wsMgr) wsMgr.leaveRoom(room);
    },
  };
}

// ─── Dock Chat (Mode Pop-up & Split-View 2 Kolom) ───────────────────────────
let dock = null;
let myShopPromise = null;

function loadMyShop() {
  if (!myShopPromise) {
    myShopPromise = fetch(`${BASE_URL}/shop/mine`).then((r) => r.json()).then((d) => d.data || null).catch(() => null);
  }
  return myShopPromise;
}

export function initChatDock() {
  const session = getActiveSession();
  const redirectToLogin = (msg) => {
    if (window.showAlert) window.showAlert(msg, 'error');
    setTimeout(() => { window.location.href = 'login.html'; }, 1200);
  };
  if (!session || !session.user || !['buyer', 'seller', 'admin'].includes(session.user.role)) {
    window.openShopChat = () => redirectToLogin('Masuk dulu untuk chat dengan penjual.');
    window.openCommunityChat = () => redirectToLogin('Masuk dulu untuk bergabung ke Forum Komunitas Vendora.');
    window.openOwnersGroupChat = () => redirectToLogin('Masuk sebagai penjual atau admin untuk membuka Grup Pemilik Ruko.');
    if (!document.body.dataset.chatGuestBound) {
      document.body.dataset.chatGuestBound = '1';
      document.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-community-chat]')) { e.preventDefault(); window.openCommunityChat(); }
        if (e.target.closest('[data-open-owners-chat]')) { e.preventDefault(); window.openOwnersGroupChat(); }
      });
    }
    return;
  }
  if (dock) return;

  const me = session.user;
  const isSeller = me.role === 'seller';
  const isAdmin = me.role === 'admin';
  const wsMgr = createWSManager(session.token);
  const guideHidden = (() => { try { return sessionStorage.getItem(GUIDE_DISMISSED_KEY) === '1'; } catch { return false; } })();
  const guideText = isAdmin
    ? '<b>Mediasi &amp; Forum:</b> Kirim teks, foto, atau dokumen (PDF/DOCX/XLSX). Ruang sengketa terkunci otomatis &amp; dapat diekspor ke transkrip bukti.'
    : isSeller
      ? '<b>Chat &amp; Ruko:</b> Balas pembeli, kirim foto/PDF/DOCX, atau diskusi di Grup Pemilik Ruko. Klik <b>⤢</b> untuk mode layar lebar.'
      : '<b>Chat &amp; Forum:</b> Tanya stok penjual, kirim foto atau dokumen (PDF/DOCX/XLSX), dan ikuti Forum Komunitas. Klik <b>⤢</b> untuk layar lebar.';

  const el = document.createElement('div');
  el.className = 'cdock';
  el.innerHTML = `
    <button type="button" class="cdock-fab" aria-label="Buka Chat & Forum" aria-expanded="false">
      ${ICON.chat}<span class="cdock-fab-label">Chat &amp; Forum</span><span class="cdock-badge" hidden>0</span>
    </button>
    <section class="cdock-panel" role="dialog" aria-label="Chat & Forum Vendora" hidden>
      <div class="cdock-body">
        <div class="cdock-view cdock-list-view">
          <header class="cdock-head">
            <div class="cdock-head-text">
              <b>Chat &amp; Forum</b>
              <small>${isAdmin ? 'Mediasi sengketa 3 pihak & forum' : isSeller ? 'Pembeli, grup ruko & komunitas' : 'Penjual & forum komunitas'}</small>
            </div>
            <button type="button" class="cdock-icon cdock-expand-btn" data-expand aria-label="Mode layar lebar" title="Perluas tampilan 2 kolom">${ICON.expand}</button>
            <button type="button" class="cdock-icon" data-close aria-label="Tutup">${ICON.close}</button>
          </header>
          <div class="cdock-search"><input type="search" placeholder="Cari forum, grup, atau nama" aria-label="Cari percakapan" autocomplete="off"></div>
          <div class="cdock-tabs" role="tablist" aria-label="Filter ruang chat">
            <button type="button" class="cdock-tab is-active" data-tab="all" role="tab" aria-selected="true">Semua</button>
            <button type="button" class="cdock-tab" data-tab="group" role="tab" aria-selected="false">Grup</button>
            <button type="button" class="cdock-tab" data-tab="${isAdmin ? 'dispute' : 'dm'}" role="tab" aria-selected="false">${isAdmin ? 'Sengketa' : 'DM Toko'}</button>
          </div>
          <div class="cdock-guide"${guideHidden ? ' hidden' : ''}>
            <p>${guideText}</p>
            <button type="button" class="cdock-guide-x" aria-label="Tutup panduan">${ICON.close}</button>
          </div>
          <div class="cdock-list" role="list"><div class="cm-loading">Memuat…</div></div>
        </div>

        <div class="cdock-view cdock-thread-view" hidden>
          <div class="cdock-thread-placeholder" hidden>
            <span class="cm-empty-icon" aria-hidden="true">${ICON.chat}</span>
            <b>Pilih percakapan di sebelah kiri</b>
            <span>Mulai diskusi di Forum Komunitas, Grup Pemilik Ruko, DM toko, atau Ruang Mediasi Sengketa 3 Pihak.</span>
          </div>
          <div class="cdock-thread-inner">
            <header class="cdock-head cdock-thread-head">
              <button type="button" class="cdock-icon cdock-back-btn" data-back aria-label="Kembali">${ICON.back}</button>
              <span class="cdock-avatar" aria-hidden="true"></span>
              <div class="cdock-head-text">
                <b class="cdock-title"></b>
                <small class="cdock-sub"></small>
              </div>
              <div class="cdock-head-actions">
                <a class="cm-visit-shop" href="index.html" hidden title="Kunjungi halaman toko ini">Toko ↗</a>
                <button type="button" class="cm-members-btn" hidden aria-expanded="false" title="Lihat anggota online">${ICON.group}<span class="cm-members-count">1</span><span class="cm-members-txt">Anggota</span></button>
                <button type="button" class="cdock-icon cm-search-toggle" aria-label="Cari dalam chat" title="Cari pesan">${ICON.search}</button>
                <button type="button" class="cdock-icon cdock-expand-btn" data-expand aria-label="Mode layar lebar" title="Perluas tampilan 2 kolom">${ICON.expand}</button>
                <button type="button" class="cdock-icon" data-close aria-label="Tutup">${ICON.close}</button>
              </div>
            </header>
            <div class="cm-inthread-search" hidden>
              <input type="search" placeholder="Cari kata kunci atau nama file…" aria-label="Cari di percakapan">
              <span class="cm-inthread-count"></span>
              <button type="button" class="cm-inthread-prev" aria-label="Hasil sebelumnya" title="Sebelumnya">↑</button>
              <button type="button" class="cm-inthread-next" aria-label="Hasil berikutnya" title="Berikutnya">↓</button>
              <button type="button" class="cm-inthread-close" aria-label="Tutup pencarian">${ICON.close}</button>
            </div>
            <div class="cm-members-panel" hidden></div>
            <div class="cm-lock-banner" hidden>
              <div class="cm-lock-left">
                ${ICON.shield}
                <div>
                  <b>Ruang Sengketa 3 Pihak · Audit Lock Aktif</b>
                  <span>Pembeli · Penjual · Admin — riwayat terkunci sebagai bukti (tidak dapat diedit/dihapus).</span>
                </div>
              </div>
              <button type="button" class="cm-export-btn" title="Unduh transkrip kronologis bukti sengketa">${ICON.download}<span>Transkrip</span></button>
            </div>
            <div class="cm-messages" aria-live="polite"></div>
            <button type="button" class="cm-jump" hidden>Pesan baru ↓</button>
            <form class="cm-compose" novalidate>
              <div class="cm-profanity-warn" role="alert" hidden>${ICON.warn}<span class="cm-profanity-text">Pesan mengandung kata kasar atau tidak pantas. Mohon gunakan bahasa yang sopan.</span></div>
              <div class="cm-quick-bar" aria-label="Balasan cepat"></div>
              <div class="cm-context-preview" hidden></div>
              <div class="cm-reply-bar" hidden>
                <div class="cm-reply-bar-text"><b class="cm-reply-bar-title"></b><span class="cm-reply-bar-snippet"></span></div>
                <button type="button" class="cdock-icon cm-reply-bar-x" aria-label="Batalkan">${ICON.close}</button>
              </div>
              <div class="cm-preview" hidden>
                <div class="cm-preview-thumb"></div>
                <div class="cm-preview-meta"><b class="cm-preview-name"></b><span class="cm-preview-info"></span></div>
                <button type="button" class="cdock-icon cm-preview-x" aria-label="Batalkan lampiran">${ICON.close}</button>
              </div>
              <div class="cm-emoji-pop" hidden aria-label="Pilih emoji">
                ${QUICK_EMOJIS.map((em) => `<button type="button" class="cm-emoji-item" data-emoji="${em}">${em}</button>`).join('')}
              </div>
              <div class="cm-compose-row">
                <button type="button" class="cm-attach" aria-label="Lampirkan foto atau dokumen" title="Kirim foto, PDF, DOCX, XLSX, TXT/CSV (maks. 5 MB)">${ICON.clip}</button>
                <button type="button" class="cm-emoji-btn" aria-label="Pilih emoji" aria-expanded="false" title="Sisipkan emoji">${ICON.smile}</button>
                <input type="file" accept="${ACCEPT_ATTR}" hidden>
                <textarea rows="1" placeholder="Tulis pesan atau lampirkan file…" aria-label="Tulis pesan" maxlength="2000"></textarea>
                <button type="submit" class="cm-send" aria-label="Kirim">${ICON.send}</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>`;
  document.body.appendChild(el);

  const fab = el.querySelector('.cdock-fab');
  const badge = el.querySelector('.cdock-badge');
  const panel = el.querySelector('.cdock-panel');
  const listView = el.querySelector('.cdock-list-view');
  const threadView = el.querySelector('.cdock-thread-view');
  const threadPlaceholder = el.querySelector('.cdock-thread-placeholder');
  const threadInner = el.querySelector('.cdock-thread-inner');
  const listEl = el.querySelector('.cdock-list');
  const search = el.querySelector('.cdock-search input');
  const tabsWrap = el.querySelector('.cdock-tabs');
  const form = el.querySelector('.cm-compose');
  const attachBtn = form.querySelector('.cm-attach');
  const emojiBtn = form.querySelector('.cm-emoji-btn');
  const emojiPop = form.querySelector('.cm-emoji-pop');
  const quickBar = form.querySelector('.cm-quick-bar');
  const ctxPreview = form.querySelector('.cm-context-preview');
  const sendBtn = form.querySelector('.cm-send');
  const textarea = form.querySelector('textarea');
  const fileInput = form.querySelector('input[type=file]');
  const preview = form.querySelector('.cm-preview');
  const previewThumb = form.querySelector('.cm-preview-thumb');
  const previewName = form.querySelector('.cm-preview-name');
  const previewInfo = form.querySelector('.cm-preview-info');
  const replyBar = form.querySelector('.cm-reply-bar');
  const profanityWarn = form.querySelector('.cm-profanity-warn');
  const profanityText = form.querySelector('.cm-profanity-text');

  const closeEmojiPop = () => {
    if (!emojiPop) return;
    emojiPop.hidden = true;
    emojiBtn?.setAttribute('aria-expanded', 'false');
  };

  function updateProfanityWarning(customMsg = '') {
    const bad = Boolean(customMsg) || hasProfanity(textarea.value);
    profanityWarn.hidden = !bad;
    form.classList.toggle('has-profanity', bad);
    sendBtn.disabled = bad;
    if (bad) {
      profanityText.textContent = customMsg || 'Pesan mengandung kata kasar atau tidak pantas. Mohon gunakan bahasa yang sopan.';
    }
    return bad;
  }

  let thread = null;
  let activeRoomKey = '';
  let activeTab = 'all';
  let expanded = false;
  let listTimer = null;
  let items = [];
  let lastListHTML = '';
  let pendingAttachment = null; // { dataUrl, name, size, kind, mime }
  let pendingContext = null;    // { type, ref_id, title, meta, image, link }
  let composeMode = null;

  const isOpen = () => !panel.hidden;

  function syncLayoutMode() {
    const isDesktop = window.innerWidth > 760;
    const split = expanded && isDesktop;
    panel.classList.toggle('is-expanded', split);
    el.querySelectorAll('[data-expand]').forEach((b) => {
      b.innerHTML = split ? ICON.shrink : ICON.expand;
      b.title = split ? 'Kembali ke tampilan ringkas' : 'Perluas tampilan 2 kolom';
      b.setAttribute('aria-label', b.title);
    });
    if (split) {
      listView.hidden = false;
      threadView.hidden = false;
      threadPlaceholder.hidden = Boolean(thread);
      threadInner.hidden = !thread;
    } else {
      threadPlaceholder.hidden = true;
      threadInner.hidden = false;
      listView.hidden = Boolean(thread);
      threadView.hidden = !thread;
    }
  }
  window.addEventListener('resize', () => { if (isOpen()) syncLayoutMode(); });

  function renderQuickReplies(conv) {
    if (!quickBar) return;
    const isGrp = isGroupRoom(conv.room);
    const list = isGrp
      ? QUICK_REPLIES.group
      : (conv.role === 'admin' ? QUICK_REPLIES.admin : (conv.role === 'seller' && conv.buyerId !== me.id ? QUICK_REPLIES.seller : QUICK_REPLIES.buyer));
    quickBar.innerHTML = list.map((txt) => `<button type="button" class="cm-quick-chip" data-quick="${esc(txt)}">${esc(txt)}</button>`).join('');
    quickBar.hidden = false;
  }

  function renderContextPreview() {
    if (!ctxPreview) return;
    if (!pendingContext) {
      ctxPreview.hidden = true;
      ctxPreview.innerHTML = '';
      return;
    }
    const label = pendingContext.type === 'order' ? 'Lampirkan Referensi Pesanan' : 'Tanyakan Produk Ini';
    ctxPreview.innerHTML = `
      <div class="cm-ctx-draft">
        ${pendingContext.image ? `<img src="${esc(pendingContext.image)}" alt="">` : `<span class="cm-ctx-card-ico">${pendingContext.type === 'order' ? ICON.shield : ICON.tag}</span>`}
        <div class="cm-ctx-draft-text">
          <small>${esc(label)}</small>
          <b>${esc(pendingContext.title)}</b>
          ${pendingContext.meta ? `<span>${esc(pendingContext.meta)}</span>` : ''}
        </div>
        <button type="button" class="cdock-icon cm-ctx-draft-x" aria-label="Hapus konteks">${ICON.close}</button>
      </div>`;
    ctxPreview.hidden = false;
  }

  ctxPreview?.addEventListener('click', (e) => {
    if (e.target.closest('.cm-ctx-draft-x')) {
      pendingContext = null;
      renderContextPreview();
    }
  });

  quickBar?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-quick]');
    if (!chip) return;
    textarea.value = chip.dataset.quick;
    autoGrow();
    updateProfanityWarning();
    textarea.focus();
  });

  function setComposeMode(next) {
    composeMode = next;
    if (!next) {
      replyBar.hidden = true;
      textarea.placeholder = 'Tulis pesan atau lampirkan file…';
      attachBtn.hidden = false;
      return;
    }
    replyBar.hidden = false;
    if (next.mode === 'edit') {
      replyBar.querySelector('.cm-reply-bar-title').textContent = 'Mengedit pesan';
      replyBar.querySelector('.cm-reply-bar-snippet').textContent = next.msg.text || '';
      textarea.value = next.msg.text || '';
      textarea.placeholder = 'Tulis isi pesan baru';
      attachBtn.hidden = true;
      clearPending();
      autoGrow();
    } else {
      const snip = next.msg.text || (next.msg.attachment?.kind === 'file' ? `[File] ${next.msg.attachment.name}` : '[Foto]');
      replyBar.querySelector('.cm-reply-bar-title').textContent = `Membalas ${next.msg.sender_name || 'pesan'}`;
      replyBar.querySelector('.cm-reply-bar-snippet').textContent = snip;
      textarea.placeholder = 'Tulis balasan…';
    }
    textarea.focus();
  }

  // ── Badge belum dibaca ──
  async function refreshBadge() {
    if (isAdmin) return;
    try {
      const d = await reqJSON(`/chat/unread?user_id=${encodeURIComponent(me.id)}`);
      const n = d && d.unread ? d.unread : 0;
      badge.hidden = n === 0;
      badge.textContent = n > 99 ? '99+' : n;
      fab.setAttribute('aria-label', n ? `Buka chat, ${n} pesan belum dibaca` : 'Buka chat');
    } catch { /* diam saja */ }
  }
  refreshBadge();
  setInterval(() => { if (document.visibilityState === 'visible' && !isOpen()) refreshBadge(); }, POLL_BADGE);

  // ── Daftar ruang & percakapan ──
  function renderList(force = false) {
    const q = search.value.trim().toLowerCase();
    const shown = items.filter((i) => {
      if (activeTab === 'group' && i.section !== 'group') return false;
      if (activeTab === 'dm' && i.section !== 'dm') return false;
      if (activeTab === 'dispute' && i.section !== 'dispute') return false;
      return !q || i.name.toLowerCase().includes(q) || (i.text || '').toLowerCase().includes(q);
    });
    if (!shown.length) {
      const msg = '<div class="cm-loading">Tidak ada ruang atau percakapan yang cocok.</div>';
      if (force || msg !== lastListHTML) { lastListHTML = msg; listEl.innerHTML = msg; }
      return;
    }

    const groups = shown.filter((i) => i.section === 'group');
    const disputes = shown.filter((i) => i.section === 'dispute');
    const dms = shown.filter((i) => i.section === 'dm');

    const renderItem = (i) => {
      const isActive = activeRoomKey && i.conv.room === activeRoomKey;
      const previewContent = i.isImage
        ? `${ICON.camera} ${i.text ? esc(i.text) : 'Foto'}`
        : esc(i.text);
      return `
        <button type="button" class="cdock-item${i.unread ? ' has-unread' : ''}${i.isPinned ? ' is-pinned' : ''}${isActive ? ' is-active' : ''}" data-idx="${items.indexOf(i)}">
          ${i.avatar
            ? `<img class="cdock-avatar" src="${esc(i.avatar)}" alt="">`
            : `<span class="cdock-avatar${i.isPinned ? ' is-group' : ''}${i.section === 'dispute' ? ' is-dispute' : ''}" aria-hidden="true">${i.icon || esc(i.name.charAt(0).toUpperCase())}</span>`}
          <span class="cdock-item-main">
            <span class="cdock-item-top">
              <b>${esc(i.name)}</b>
              <time>${esc(listTime(i.updated_at))}</time>
            </span>
            <span class="cdock-item-bottom">
              <span class="cdock-preview">${i.fromMe ? 'Kamu: ' : ''}${previewContent}</span>
              ${i.badgeLabel ? `<span class="cdock-tag">${esc(i.badgeLabel)}</span>` : ''}
              ${i.unread ? `<span class="cdock-unread">${i.unread}</span>` : ''}
            </span>
          </span>
        </button>`;
    };

    let html = '';
    if (groups.length) {
      html += `<div class="cdock-section-label">Grup &amp; Forum (Real-Time)</div>${groups.map(renderItem).join('')}`;
    }
    if (disputes.length) {
      html += `<div class="cdock-section-label">Ruang Sengketa 3 Pihak</div>${disputes.map(renderItem).join('')}`;
    } else if (isAdmin && (activeTab === 'all' || activeTab === 'dispute') && !q) {
      html += `<div class="cdock-section-label">Ruang Sengketa 3 Pihak</div><div class="cdock-empty-inline">Belum ada sengketa terbuka saat ini.</div>`;
    }
    if (!isAdmin && (activeTab === 'all' || activeTab === 'dm')) {
      html += `<div class="cdock-section-label">Percakapan Langsung (DM)</div>`;
      if (dms.length) {
        html += dms.map(renderItem).join('');
      } else if (!q) {
        html += `<div class="cdock-empty-inline">${isSeller ? 'Belum ada pesan dari pembeli.' : 'Belum ada DM toko. Buka detail produk lalu klik “Chat” untuk bertanya ke penjual.'}</div>`;
      }
    }
    if (!force && html === lastListHTML) return;
    lastListHTML = html;
    listEl.innerHTML = html;
  }

  async function loadList() {
    try {
      const nextItems = [];
      nextItems.push({
        section: 'group',
        name: 'Forum Komunitas Vendora',
        icon: ICON.globe,
        isPinned: true,
        text: 'Diskusi real-time pembeli, penjual & admin',
        unread: 0,
        updated_at: '',
        conv: {
          myId: me.id, role: me.role, room: COMMUNITY_GROUP_ROOM,
          title: 'Forum Komunitas Vendora',
          subtitle: 'Forum terbuka · Pembeli, Penjual & Admin',
          emptyHint: 'Tanyakan rekomendasi produk, promo ruko, atau tips belanja aman di Vendora.',
        },
      });
      if (isSeller || isAdmin) {
        nextItems.push({
          section: 'group',
          name: 'Grup Pemilik Ruko',
          icon: ICON.group,
          isPinned: true,
          text: 'Forum khusus pemilik ruko & admin',
          unread: 0,
          updated_at: '',
          conv: {
            myId: me.id, role: me.role, room: OWNERS_GROUP_ROOM,
            title: 'Grup Pemilik Ruko',
            subtitle: 'Forum pemilik ruko & admin',
            emptyHint: 'Sampaikan info ruko, kuota kategori, atau diskusi operasional di sini.',
          },
        });
      }

      const mapBuyerInbox = (list) => (list || []).map((x) => ({
        section: 'dm',
        name: x.shop_name || 'Toko', avatar: '', text: x.last_message || '', isImage: x.last_is_image,
        fromMe: x.last_from_me, unread: x.unread || 0, updated_at: x.updated_at,
        conv: {
          myId: me.id, myName: me.name, role: me.role, buyerId: me.id, shopId: x.shop_id, receiverId: '',
          room: convRoom(x.shop_id, me.id),
          shopName: x.shop_name || '',
          title: x.shop_name || 'Toko', subtitle: 'Penjual · klik Toko ↗ untuk ke etalase',
        },
      }));

      if (isAdmin) {
        const disputes = await reqJSON('/disputes?status=open').catch(() => []);
        (disputes || []).forEach((d) => {
          const shopId = (d.shop_ids && d.shop_ids[0]) || '';
          if (!shopId || !d.buyer_id) return;
          const shortId = String(d.transaction_id || d.id).slice(-6).toUpperCase();
          nextItems.push({
            section: 'dispute',
            name: `Sengketa #${shortId}`,
            icon: ICON.shield,
            badgeLabel: '3 Pihak',
            text: d.description || 'Ruang mediasi 3 pihak (pembeli, penjual, admin)',
            unread: 0,
            updated_at: d.created_at,
            conv: {
              myId: me.id, role: 'admin', buyerId: d.buyer_id, shopId, receiverId: d.buyer_id,
              room: convRoom(shopId, d.buyer_id),
              isDispute: true,
              title: `Mediasi Sengketa #${shortId}`,
              subtitle: 'Ruang 3 pihak · Pembeli, Penjual, Admin',
            },
          });
        });
      } else if (isSeller) {
        const myShop = await loadMyShop();
        const reqs = [reqJSON(`/chat/inbox?buyer_id=${encodeURIComponent(me.id)}`).catch(() => [])];
        if (myShop) reqs.unshift(reqJSON(`/chat/inbox?shop_id=${encodeURIComponent(myShop.id)}`).catch(() => []));
        const results = await Promise.all(reqs);
        const shopInbox = myShop ? results[0] : [];
        const buyerInbox = myShop ? results[1] : results[0];
        const shopItems = (shopInbox || []).map((x) => ({
          section: 'dm',
          name: x.buyer_name || 'Pembeli', avatar: x.buyer_avatar || '', text: x.last_message || '', isImage: x.last_is_image,
          fromMe: x.last_from_me, unread: x.unread || 0, updated_at: x.updated_at,
          conv: {
            myId: me.id, role: me.role, buyerId: x.buyer_id, shopId: myShop.id, receiverId: x.buyer_id,
            room: convRoom(myShop.id, x.buyer_id),
            title: x.buyer_name || 'Pembeli', subtitle: 'Pembeli',
            emptyHint: 'Balas pertanyaan pembeli atau kirim foto/dokumen di sini.',
          },
        }));
        const buyItems = mapBuyerInbox(buyerInbox);
        const dmItems = [...shopItems, ...buyItems].sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
        nextItems.push(...dmItems);
      } else {
        const data = await reqJSON(`/chat/inbox?buyer_id=${encodeURIComponent(me.id)}`);
        nextItems.push(...mapBuyerInbox(data));
      }

      items = nextItems;
      renderList();
      const total = items.reduce((s, i) => s + (i.unread || 0), 0);
      badge.hidden = total === 0;
      badge.textContent = total > 99 ? '99+' : total;
    } catch {
      if (!items.length) listEl.innerHTML = '<div class="cm-loading">Gagal memuat chat. Mencoba lagi…</div>';
    }
  }

  function startListPolling() {
    clearInterval(listTimer);
    loadList();
    listTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && isOpen() && (!listView.hidden)) loadList();
    }, POLL_LIST);
  }

  tabsWrap?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    tabsWrap.querySelectorAll('.cdock-tab').forEach((t) => {
      const on = t === btn;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    renderList(true);
  });

  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.cdock-item');
    if (!btn) return;
    const it = items[+btn.dataset.idx];
    if (it) openThread(it.conv);
  });
  search.addEventListener('input', () => renderList(true));

  // ── Buka / tutup ──
  function openPanel() {
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    el.classList.add('is-open');
    syncLayoutMode();
    startListPolling();
  }
  function closePanel() {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    el.classList.remove('is-open');
    clearInterval(listTimer);
    if (thread) { thread.stop(); thread = null; }
    activeRoomKey = '';
    pendingContext = null;
    renderContextPreview();
    setComposeMode(null);
    syncLayoutMode();
    refreshBadge();
  }
  function showList() {
    if (thread) { thread.stop(); thread = null; }
    activeRoomKey = '';
    pendingContext = null;
    renderContextPreview();
    setComposeMode(null);
    clearPending();
    syncLayoutMode();
    startListPolling();
  }

  function openThread(conv, { contextCard = null } = {}) {
    if (thread) thread.stop();
    activeRoomKey = conv.room;
    const isGroup = isGroupRoom(conv.room);
    const titleEl = threadView.querySelector('.cdock-title');
    const avatarEl = threadView.querySelector('.cdock-head .cdock-avatar');
    const visitShopEl = threadView.querySelector('.cm-visit-shop');
    const canVisitShop = !isGroup && Boolean(conv.shopName) && conv.buyerId === me.id && !isAdmin;
    const shopHref = canVisitShop ? `index.html?shop=${encodeURIComponent(conv.shopName)}` : '';

    titleEl.textContent = conv.title;
    threadView.querySelector('.cdock-sub').textContent = conv.subtitle || '';
    avatarEl.innerHTML = conv.room === COMMUNITY_GROUP_ROOM
      ? ICON.globe
      : conv.isDispute ? ICON.shield : isGroup ? ICON.group : esc((conv.title || '?').charAt(0).toUpperCase());

    if (visitShopEl) {
      visitShopEl.hidden = !canVisitShop;
      if (canVisitShop) visitShopEl.href = shopHref;
    }
    const headText = threadView.querySelector('.cdock-thread-view .cdock-head-text');
    [avatarEl, headText].forEach((node) => {
      if (!node) return;
      node.classList.toggle('is-shop-link', canVisitShop);
      node.title = canVisitShop ? `Kunjungi toko ${conv.shopName}` : '';
      node.onclick = canVisitShop ? () => { window.location.href = shopHref; } : null;
    });

    threadView.querySelector('.cm-jump').hidden = true;
    attachBtn.hidden = false; // Semua ruang (termasuk Admin & Grup) dapat melampirkan foto/dokumen aman
    clearPending();
    closeEmojiPop();
    setComposeMode(null);
    pendingContext = contextCard || null;
    renderContextPreview();
    renderQuickReplies(conv);
    textarea.value = '';
    updateProfanityWarning();
    autoGrow();

    thread = createThread(threadView, { ...conv, myName: conv.myName || me.name }, wsMgr, {
      onActivity: () => { refreshBadge(); if (!listView.hidden) loadList(); },
      onComposeMode: setComposeMode,
    });
    syncLayoutMode();
    renderList(true);
    if (window.matchMedia('(pointer: fine)').matches) setTimeout(() => textarea.focus(), 50);
  }

  fab.addEventListener('click', () => (isOpen() ? closePanel() : openPanel()));
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closePanel));
  el.querySelectorAll('[data-expand]').forEach((b) => b.addEventListener('click', () => {
    expanded = !expanded;
    syncLayoutMode();
    if (expanded && !items.length) startListPolling();
  }));
  el.querySelector('[data-back]').addEventListener('click', showList);
  el.querySelector('.cdock-guide-x')?.addEventListener('click', () => {
    const g = el.querySelector('.cdock-guide');
    if (g) g.hidden = true;
    try { sessionStorage.setItem(GUIDE_DISMISSED_KEY, '1'); } catch { /* abaikan */ }
  });
  el.querySelector('.cm-jump').addEventListener('click', (e) => { e.currentTarget.hidden = true; thread && thread.toBottom(); });
  replyBar.querySelector('.cm-reply-bar-x').addEventListener('click', () => {
    if (composeMode && composeMode.mode === 'edit') { textarea.value = ''; autoGrow(); }
    setComposeMode(null);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    if (document.getElementById('cm-lightbox')?.classList.contains('is-open')) return;
    closePanel();
  });

  // ── Menulis & mengirim ──
  function autoGrow() {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  }
  function clearPending() {
    pendingAttachment = null;
    preview.hidden = true;
    previewThumb.innerHTML = '';
    previewName.textContent = '';
    previewInfo.textContent = '';
    fileInput.value = '';
  }
  async function attach(file) {
    try {
      const att = await prepareAttachment(file);
      pendingAttachment = att;
      if (att.kind === 'image') {
        previewThumb.innerHTML = `<img src="${esc(att.dataUrl)}" alt="Pratinjau foto">`;
        previewName.textContent = att.name;
        previewInfo.textContent = 'Foto siap dikirim · tambah keterangan opsional';
      } else {
        const b = fileExtBadge(att.name, att.mime);
        previewThumb.innerHTML = `<span class="cm-file-badge cm-file-badge--${b.cls}">${esc(b.label)}</span>`;
        previewName.textContent = att.name;
        previewInfo.textContent = `${formatBytes(att.size)} · dokumen siap dikirim`;
      }
      preview.hidden = false;
      textarea.placeholder = 'Tambah keterangan lampiran (opsional)…';
      textarea.focus();
    } catch (err) {
      if (window.showAlert) window.showAlert(err.message, 'error');
    }
  }

  textarea.addEventListener('input', () => {
    autoGrow();
    updateProfanityWarning();
    if (quickBar) quickBar.hidden = textarea.value.trim().length > 24;
    if (thread && textarea.value.trim()) thread.sendTyping(true);
  });
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  textarea.addEventListener('paste', (e) => {
    const file = [...(e.clipboardData?.files || [])][0];
    if (file && thread) { e.preventDefault(); attach(file); }
  });
  attachBtn.addEventListener('click', () => { closeEmojiPop(); fileInput.click(); });
  emojiBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = emojiPop.hidden;
    emojiPop.hidden = !opening;
    emojiBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
  });
  emojiPop?.addEventListener('click', (e) => {
    const item = e.target.closest('[data-emoji]');
    if (!item) return;
    const em = item.dataset.emoji;
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    textarea.value = textarea.value.slice(0, start) + em + textarea.value.slice(end);
    const pos = start + em.length;
    textarea.focus();
    textarea.setSelectionRange(pos, pos);
    autoGrow();
    updateProfanityWarning();
  });
  document.addEventListener('pointerdown', (e) => {
    if (emojiPop && !emojiPop.hidden && !emojiPop.contains(e.target) && !emojiBtn.contains(e.target)) {
      closeEmojiPop();
    }
  });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) attach(fileInput.files[0]); });
  preview.querySelector('.cm-preview-x').addEventListener('click', () => {
    clearPending();
    textarea.placeholder = 'Tulis pesan atau lampirkan file…';
    textarea.focus();
  });

  const messages = threadView.querySelector('.cm-messages');
  messages.addEventListener('dragover', (e) => { if (thread) { e.preventDefault(); messages.classList.add('is-drop'); } });
  messages.addEventListener('dragleave', () => messages.classList.remove('is-drop'));
  messages.addEventListener('drop', (e) => {
    e.preventDefault();
    messages.classList.remove('is-drop');
    const file = [...(e.dataTransfer?.files || [])][0];
    if (file && thread) attach(file);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!thread) return;
    const text = textarea.value.trim();
    const attachment = pendingAttachment;
    const context = pendingContext;
    if (updateProfanityWarning()) {
      textarea.focus();
      return;
    }

    if (composeMode && composeMode.mode === 'edit') {
      if (!text) return;
      const targetId = composeMode.msg.id;
      textarea.value = '';
      autoGrow();
      setComposeMode(null);
      try {
        await thread.editMessage(targetId, text);
      } catch (err) {
        if (/kata kasar|tidak pantas/i.test(err.message || '')) updateProfanityWarning(err.message);
        else if (window.showAlert) window.showAlert(err.message || 'Gagal mengedit pesan.', 'error');
      }
      return;
    }

    if (!text && !attachment) return;
    const replyTo = (composeMode && composeMode.mode === 'reply') ? composeMode.msg.id : '';
    textarea.value = '';
    textarea.placeholder = 'Tulis pesan atau lampirkan file…';
    updateProfanityWarning();
    closeEmojiPop();
    autoGrow();
    clearPending();
    pendingContext = null;
    renderContextPreview();
    if (quickBar) quickBar.hidden = false;
    setComposeMode(null);
    thread.sendTyping(false);
    try {
      await thread.send({ text, attachment, replyTo, context });
    } catch (err) {
      if (/kata kasar|tidak pantas/i.test(err.message || '')) updateProfanityWarning(err.message);
      else if (window.showAlert) window.showAlert(err.message || 'Pesan gagal terkirim.', 'error');
    }
  });

  // ── Dibuka dari halaman produk / toko / sengketa ──
  window.openShopChat = (shop, name, productCtx = null) => {
    if (!shop || !shop.id) return;
    if (isAdmin) { openPanel(); return; }
    const mine = shop.owner_id === me.id;
    if (mine) {
      if (window.showAlert) window.showAlert('Ini rukomu sendiri. Pesan pembeli ada di daftar chat.', 'error');
      openPanel();
      return;
    }
    openPanel();
    openThread({
      myId: me.id, myName: me.name, role: me.role, buyerId: me.id, shopId: shop.id, receiverId: '',
      room: convRoom(shop.id, me.id),
      shopName: name || shop.name,
      title: name || shop.name, subtitle: 'Penjual · klik Toko ↗ untuk ke etalase',
    }, { contextCard: productCtx });
  };

  window.openDisputeChat = ({ shopId, buyerId, title, orderCtx = null }) => {
    if (!shopId || !buyerId) return;
    openPanel();
    openThread({
      myId: me.id, role: me.role, buyerId, shopId, receiverId: buyerId,
      room: convRoom(shopId, buyerId),
      isDispute: true,
      title: title || 'Ruang Mediasi Sengketa',
      subtitle: 'Ruang 3 pihak · Pembeli, Penjual, Admin',
    }, { contextCard: orderCtx });
  };

  window.openOwnersGroupChat = () => {
    if (!isSeller && !isAdmin) {
      if (window.showAlert) window.showAlert('Grup Pemilik Ruko hanya untuk penjual dan admin.', 'error');
      return;
    }
    openPanel();
    openThread({
      myId: me.id, role: me.role, room: OWNERS_GROUP_ROOM,
      title: 'Grup Pemilik Ruko',
      subtitle: 'Forum pemilik ruko & admin',
      emptyHint: 'Sampaikan info ruko, kuota kategori, atau diskusi operasional di sini.',
    });
  };

  window.openCommunityChat = () => {
    openPanel();
    openThread({
      myId: me.id, role: me.role, room: COMMUNITY_GROUP_ROOM,
      title: 'Forum Komunitas Vendora',
      subtitle: 'Forum terbuka · Pembeli, Penjual & Admin',
      emptyHint: 'Tanyakan rekomendasi produk, promo ruko, atau tips belanja aman di Vendora.',
    });
  };

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-community-chat]')) { e.preventDefault(); window.openCommunityChat(); }
    if (e.target.closest('[data-open-owners-chat]')) { e.preventDefault(); window.openOwnersGroupChat(); }
  });

  dock = { open: openPanel, close: closePanel };
}
