// ─── Chat Vendora Real-Time ("1 Server untuk Semua") ─────────────────────────
// Terhubung ke server WebSocket Go (chathub) dengan pola 1 hub untuk:
//   1. Grup Pemilik Ruko (seller + admin)
//   2. Ruang Sengketa 3 Pihak (pembeli + penjual + admin, terkunci sebagai bukti)
//   3. DM Pembeli <-> Penjual (teks, foto, reply, edit, hapus lunak, status online)
// Jika server WebSocket tidak terjangkau, otomatis fallback ke polling REST 2 detik.
import { BASE_URL, CHAT_WS_URL, getActiveSession, authHeaders } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";

const POLL_THREAD = 2000;
const POLL_LIST = 5000;
const POLL_BADGE = 15000;
const MAX_DIM = 1600;
const OWNERS_GROUP_ROOM = 'group:owners';
const COMMUNITY_GROUP_ROOM = 'group:community';
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const GUIDE_DISMISSED_KEY = 'vendora_chat_guide_hidden';

const isGroupRoom = (r) => r === OWNERS_GROUP_ROOM || r === COMMUNITY_GROUP_ROOM;

const ICON = {
  chat: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.4-4.6A8.4 8.4 0 0 1 3 11.5a8.5 8.5 0 0 1 9-8.4 8.5 8.5 0 0 1 9 8.4z"/></svg>',
  back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  clip: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>',
  send: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>',
  camera: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  tick: '<svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 6 4.5 9.5 11 2"/></svg>',
  ticks: '<svg width="18" height="11" viewBox="0 0 18 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 6 4.5 9.5 11 2"/><polyline points="7.5 9.5 14 2"/></svg>',
  clock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>',
  group: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  globe: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  chevron: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  reply: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>',
  edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
  trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  warn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  smile: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
};

const QUICK_EMOJIS = ['😊', '😂', '😍', '👍', '🙏', '🔥', '❤️', '🎉', '👌', '😅', '😢', '😮', '🤔', '👏', '✨', '📦', '🛍️', '⭐', '✅', '❌', '🚚', '💬', '🙌', '💯'];

const ROLE_LABEL = { admin: 'Admin', seller: 'Penjual', buyer: 'Pembeli' };

/** Samarkan nama pembeli dengan tanda bintang (mis. "Nabila" → "Na***a") demi privasi
 *  di daftar anggota grup publik, sementara Admin dan Penjual tetap tampil jelas. */
function maskMemberName(name, role, isSelf = false) {
  const clean = String(name || 'Pengguna').trim();
  if (isSelf || role === 'admin' || role === 'seller') return clean;
  if (clean.length <= 2) return `${clean.charAt(0)}*`;
  if (clean.length <= 4) return `${clean.slice(0, 1)}***`;
  return `${clean.slice(0, 2)}${'*'.repeat(Math.min(4, clean.length - 3))}${clean.slice(-1)}`;
}

// Filter kata kasar/maki-makian (selaras dengan validasi server di backend/chathub/rules.go)
// agar pengguna langsung mendapat peringatan merah saat mengetik.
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

// ─── Foto: kompres di browser sebelum dikirim ────────────────────────────────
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

// ─── Lightbox foto ──────────────────────────────────────────────────────────
function openLightbox(src) {
  let box = document.getElementById('cm-lightbox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'cm-lightbox';
    box.className = 'cm-lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Foto');
    box.innerHTML = `<button type="button" class="cm-lightbox-x" aria-label="Tutup">${ICON.close}</button><img alt="">`;
    box.addEventListener('click', (e) => { if (e.target.tagName !== 'IMG') box.classList.remove('is-open'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.classList.remove('is-open'); });
    document.body.appendChild(box);
  }
  box.querySelector('img').src = src;
  box.classList.add('is-open');
  box.querySelector('.cm-lightbox-x').focus();
}

// ─── API REST Helpers ───────────────────────────────────────────────────────
async function reqJSON(path, { method = 'GET', body, timeoutMs = 18000 } = {}) {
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
// Autentikasi dilakukan lewat frame JSON pertama (`auth`), bukan lewat URL,
// supaya token sesi tidak bocor ke riwayat browser atau log server.
function createWSManager(token) {
  let ws = null;
  let authed = false;
  let closed = false;
  let backoff = 2000;
  let retryTimer = null;
  let activeRoom = '';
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
    ws.onopen = () => {
      authed = false;
      try { ws.send(JSON.stringify({ type: 'auth', token })); } catch { /* abaikan */ }
    };
    ws.onmessage = (e) => {
      let frame;
      try { frame = JSON.parse(e.data); } catch { return; }
      if (frame.type === 'ack' && frame.action === 'auth') {
        authed = true;
        backoff = 2000;
        notify({ type: 'ws_state', connected: true });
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
  const membersPanel = root.querySelector('.cm-members-panel');
  const membersBtn = root.querySelector('.cm-members-btn');
  const rendered = new Map(); // id -> { el, msg }

  let lastDay = '';
  let timer = null;
  let stopped = false;
  let firstLoad = true;
  let sending = 0;
  let tempSeq = 0;
  let locked = false;
  let onlineUsers = [];
  let typingMap = new Map(); // userId -> { name, until }
  let typingClearTimer = null;

  box.innerHTML = '<div class="cm-loading">Memuat percakapan…</div>';
  if (lockBanner) lockBanner.hidden = true;
  if (membersPanel) { membersPanel.hidden = true; membersPanel.innerHTML = ''; }
  if (membersBtn) membersBtn.hidden = !isGroup;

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
        <small>Nama pembeli disamarkan demi privasi</small>
      </div>
      <ul class="cm-members-list">
        ${list.map((u) => {
          const self = u.user_id === conv.myId;
          const label = maskMemberName(u.name, u.role, self);
          const rText = ROLE_LABEL[u.role] || '';
          return `<li>
            <span class="cm-online-dot" aria-hidden="true"></span>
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
      const count = onlineUsers.length;
      const names = isGroup && count
        ? `${count} online · klik Anggota`
        : count > 1
          ? `Online · ${count} peserta aktif`
          : 'Terhubung real-time';
      subEl.innerHTML = `<span class="cm-online-dot" aria-hidden="true"></span>${esc(names)}`;
      if (membersPanel && !membersPanel.hidden) renderMembersPanel();
      return;
    }
    subEl.textContent = conv.subtitle || '';
  }

  function setLocked(val) {
    locked = Boolean(val);
    if (lockBanner) lockBanner.hidden = !locked;
    // Perbarui tombol edit/hapus pada pesan yang sudah tampil
    rendered.forEach((entry) => {
      if (isMine(entry.msg)) {
        entry.el.innerHTML = rowHTML(entry.msg, true);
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

  function rowHTML(m, mine, pending = false) {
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
    const img = !deleted && (m.image || m._preview);
    const showSender = !mine && (isGroup || m.sender_role === 'admin' || m.dispute_id);
    const roleText = m.sender_role && ROLE_LABEL[m.sender_role] ? ROLE_LABEL[m.sender_role] : '';
    const displaySender = maskMemberName(m.sender_name || 'Pengguna', m.sender_role, false);
    const senderHeader = showSender
      ? `<div class="cm-sender"><b>${esc(displaySender)}</b>${roleText ? `<span class="cm-role-pill cm-role-pill--${esc(m.sender_role)}">${esc(roleText)}</span>` : ''}</div>`
      : '';
    const autoLabel = m.auto ? '<span class="cm-from">Pesan otomatis</span>' : '';
    const replyBlock = (!deleted && m.reply_preview)
      ? `<div class="cm-reply-quote"><b>${esc(m.reply_preview.sender_name || 'Pesan')}</b><span>${esc(m.reply_preview.deleted ? 'Pesan telah dihapus' : m.reply_preview.text)}</span></div>`
      : '';
    const bodyHTML = deleted
      ? `<p class="cm-text cm-deleted">Pesan telah dihapus</p>`
      : `${img ? `<button type="button" class="cm-photo" data-full="${esc(m._preview || mediaUrl(m.image))}" aria-label="Lihat foto"><img src="${esc(m._preview || mediaUrl(m.image))}" alt="Foto" loading="lazy"></button>` : ''}${m.text ? `<p class="cm-text">${richText(m.text)}</p>` : ''}`;
    const editedTag = (!deleted && m.edited_at) ? '<span class="cm-edited">diedit</span>' : '';
    const interactive = !pending && !deleted && m.id && !String(m.id).startsWith('tmp');
    const moreBtn = interactive
      ? `<button type="button" class="cm-more-btn" data-msg-menu="${esc(m.id)}" aria-label="Menu pesan" title="Balas, Edit, atau Hapus">${ICON.chevron}</button>`
      : '';

    return `
      ${interactive ? `<span class="cm-swipe-badge" aria-hidden="true">${ICON.reply}</span>` : ''}
      <div class="cm-bubble${img ? ' has-photo' : ''}${img && !m.text ? ' photo-only' : ''}${deleted ? ' is-deleted' : ''}${interactive ? ' is-interactive' : ''}"${interactive ? ` data-msg-id="${esc(m.id)}"` : ''}>
        ${moreBtn}
        ${senderHeader}
        ${autoLabel}
        ${replyBlock}
        ${bodyHTML}
        <span class="cm-meta">${editedTag}<time datetime="${esc(m.created_at)}">${clock(d)}</time>${status}</span>
      </div>`;
  }

  function addDayIfNeeded(d) {
    const k = dayKey(d);
    if (k === lastDay) return;
    lastDay = k;
    const sep = document.createElement('div');
    sep.className = 'cm-day';
    sep.innerHTML = `<span>${esc(dayLabel(d))}</span>`;
    box.appendChild(sep);
  }

  function append(m, { pending = false } = {}) {
    const mine = isMine(m);
    addDayIfNeeded(new Date(m.created_at));
    const row = document.createElement('div');
    row.className = m.kind === 'system'
      ? 'cm-row cm-row--system'
      : `cm-row ${mine ? 'cm-row--me' : 'cm-row--them'}`;
    row.dataset.id = m.id || '';
    row.dataset.read = m.read_at ? '1' : '';
    row.innerHTML = rowHTML(m, mine, pending);
    box.appendChild(row);
    return row;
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
        existing.el.innerHTML = rowHTML(existing.msg, isMine(existing.msg));
      }
      return false;
    }
    box.querySelector('.cm-empty')?.remove();
    const el = append(m);
    rendered.set(m.id, { el, msg: m });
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
          <span>${esc(conv.emptyHint || (isGroup ? 'Sampaikan pesan di sini agar langsung diterima semua peserta yang online.' : 'Tanyakan stok, ukuran, atau warna sebelum membeli.'))}</span>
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
      // Fallback otomatis ke endpoint DM lama bila /chat/room/history gagal atau belum tersedia (mis. 404/timeout)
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
    // Bila riwayat awal belum berhasil termuat, selalu coba ulang cepat (2 detik) walau WS sudah terhubung.
    // Setelah termuat & WS terhubung, perlambat polling ke 15 detik sebagai jaring pengaman ringan.
    const gap = (!firstLoad && wsMgr && wsMgr.isConnected()) ? 15000 : POLL_THREAD;
    timer = setTimeout(async () => {
      if (document.visibilityState === 'visible') await refresh();
      loop();
    }, gap);
  }

  // Dengarkan event real-time dari server WebSocket
  const pendingByClientID = new Map();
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
          entry.el.innerHTML = rowHTML(entry.msg, true);
        }
      });
      return;
    }
    if (frame.type === 'ack' && frame.action === 'send' && frame.client_msg_id) {
      const resolver = pendingByClientID.get(frame.client_msg_id);
      if (resolver) {
        pendingByClientID.delete(frame.client_msg_id);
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

  async function send({ text, image, replyTo }) {
    const now = new Date().toISOString();
    const clientMsgId = `tmp${++tempSeq}_${Date.now()}`;
    const temp = { id: clientMsgId, sender_id: conv.myId, text, created_at: now, _preview: image || '' };
    box.querySelector('.cm-empty')?.remove();
    const row = append(temp, { pending: true });
    row.classList.add('is-pending');
    toBottom();
    sending++;
    try {
      let msg;
      // Pengiriman foto selalu lewat REST /chat/send agar frame WS tetap ringkas (maks 64 KB)
      if (!image && wsMgr && wsMgr.isConnected()) {
        msg = await new Promise((resolve, reject) => {
          const to = setTimeout(() => {
            pendingByClientID.delete(clientMsgId);
            reject(new Error('Waktu kirim habis, mencoba lagi'));
          }, 8000);
          pendingByClientID.set(clientMsgId, {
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
      } else if (image && !isGroup) {
        msg = await reqJSON('/chat/send', {
          method: 'POST',
          body: { receiver_id: conv.receiverId || '', shop_id: conv.shopId, text, image, reply_to: replyTo || '' },
        });
      } else {
        msg = await reqJSON('/chat/room/send', {
          method: 'POST',
          body: { room, text, reply_to: replyTo || '' },
        });
      }

      // Bila event broadcast WS lebih dulu me-render msg.id, hapus baris temp agar tidak ganda
      if (rendered.has(msg.id)) {
        row.remove();
      } else {
        row.classList.remove('is-pending');
        row.dataset.id = msg.id;
        row.innerHTML = rowHTML({ ...msg, _preview: image || '' }, true);
        rendered.set(msg.id, { el: row, msg: { ...msg, _preview: image || '' } });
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

  async function editMessage(messageId, newText) {
    const updated = await reqJSON(`/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'PATCH', body: { text: newText },
    });
    upsertMessage(updated, { scrollIfNear: false });
    if (wsMgr && wsMgr.isConnected()) {
      // Change stream / WS sync menyiarkan ke peserta lain; jika standalone, refresh berkala menangani
    }
    return updated;
  }

  async function deleteMessage(messageId) {
    const deleted = await reqJSON(`/chat/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' });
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

  // ── Menu konteks gaya WhatsApp (klik kanan / tekan lama / tombol ⌄) ──
  let ctxMenu = root.querySelector('.cm-ctx-menu');
  if (!ctxMenu) {
    ctxMenu = document.createElement('div');
    ctxMenu.className = 'cm-ctx-menu';
    ctxMenu.setAttribute('role', 'menu');
    ctxMenu.hidden = true;
    root.appendChild(ctxMenu);
  }
  const closeCtxMenu = () => { ctxMenu.hidden = true; ctxMenu.innerHTML = ''; };

  function openCtxMenu(msgId, clientX, clientY) {
    const entry = rendered.get(msgId);
    if (!entry || entry.msg.deleted_at || entry.msg.kind === 'system') return;
    const m = entry.msg;
    const mut = canMutate(m);
    const lockNote = (locked && isMine(m) && !m.auto)
      ? '<div class="cm-ctx-note">Edit &amp; hapus terkunci (sengketa)</div>'
      : '';
    ctxMenu.innerHTML = `
      <button type="button" class="cm-ctx-item" data-ctx-reply="${esc(m.id)}" role="menuitem">${ICON.reply}<span>Balas pesan</span></button>
      ${mut ? `<button type="button" class="cm-ctx-item" data-ctx-edit="${esc(m.id)}" role="menuitem">${ICON.edit}<span>Edit pesan</span></button>` : ''}
      ${mut ? `<button type="button" class="cm-ctx-item is-danger" data-ctx-delete="${esc(m.id)}" role="menuitem">${ICON.trash}<span>Hapus pesan</span></button>` : ''}
      ${lockNote}`;
    ctxMenu.hidden = false;
    const rect = root.getBoundingClientRect();
    const mw = ctxMenu.offsetWidth || 176;
    const mh = ctxMenu.offsetHeight || 120;
    const z = root.currentCSSZoom || 1; // Mode Mudah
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
    const ed = e.target.closest('[data-ctx-edit]');
    if (ed) {
      const entry = rendered.get(ed.dataset.ctxEdit);
      closeCtxMenu();
      if (entry && onComposeMode) onComposeMode({ mode: 'edit', msg: entry.msg });
      return;
    }
    const del = e.target.closest('[data-ctx-delete]');
    if (del) {
      const id = del.dataset.ctxDelete;
      closeCtxMenu();
      if (!confirm('Hapus pesan ini? Pesan akan tampil sebagai "Pesan telah dihapus".')) return;
      deleteMessage(id).catch((err) => {
        if (window.showAlert) window.showAlert(err.message || 'Pesan tidak dapat dihapus.', 'error');
      });
    }
  };
  const onDocPointerDown = (e) => { if (!ctxMenu.hidden && !ctxMenu.contains(e.target)) closeCtxMenu(); };
  ctxMenu.addEventListener('click', onCtxClick);
  document.addEventListener('pointerdown', onDocPointerDown);

  // Klik tombol ⌄ di bubble, tombol muat ulang, atau klik foto lightbox
  const onBoxClick = (e) => {
    if (e.target.closest('[data-chat-retry]')) {
      box.innerHTML = '<div class="cm-loading">Memuat ulang percakapan…</div>';
      refresh();
      return;
    }
    const ph = e.target.closest('.cm-photo');
    if (ph) { openLightbox(ph.dataset.full); return; }

    const menuBtn = e.target.closest('[data-msg-menu]');
    if (menuBtn) {
      e.stopPropagation();
      const r = menuBtn.getBoundingClientRect();
      openCtxMenu(menuBtn.dataset.msgMenu, r.left - 130, r.bottom + 4);
    }
  };

  // Klik kanan (desktop) pada gelembung pesan
  const onContextMenu = (e) => {
    const bubble = e.target.closest('.cm-bubble.is-interactive');
    if (!bubble) return;
    e.preventDefault();
    openCtxMenu(bubble.dataset.msgId, e.clientX, e.clientY);
  };

  // Tekan lama (450ms) untuk buka menu + seret pesan ke kanan (>44px) untuk Balas
  let swipeState = null;
  let longPressTimer = null;

  const clearLongPress = () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } };

  const onPointerDown = (e) => {
    if (e.button === 2) return; // klik kanan ditangani contextmenu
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
      if (membersPanel) membersPanel.hidden = true;
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
      if (wsMgr) wsMgr.leaveRoom(room);
    },
  };
}

// ─── Dock Chat (Daftar Ruang + Utas) ────────────────────────────────────────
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
    ? '<b>Panduan cepat:</b> Klik kanan / tekan lama pesan (atau ikon <b>⌄</b>) untuk <b>Edit &amp; Hapus</b>; <b>seret pesan ke kanan</b> untuk <b>Balas</b>. Gunakan bahasa yang sopan.'
    : isSeller
      ? '<b>Panduan cepat:</b> <b>Forum Komunitas</b> untuk menyapa pembeli, <b>Grup Pemilik Ruko</b> khusus seller &amp; admin. Klik kanan / tekan lama pesan untuk <b>Edit &amp; Hapus</b>, atau <b>seret ke kanan</b> untuk <b>Balas</b>.'
      : '<b>Panduan cepat:</b> Gabung <b>Forum Komunitas</b> atau DM toko. Klik kanan / tekan lama pesan (atau ikon <b>⌄</b>) untuk <b>Edit &amp; Hapus</b>; <b>seret pesan ke kanan</b> untuk <b>Balas</b>. Mohon gunakan bahasa sopan.';

  const el = document.createElement('div');
  el.className = 'cdock';
  el.innerHTML = `
    <button type="button" class="cdock-fab" aria-label="Buka Chat & Forum" aria-expanded="false">
      ${ICON.chat}<span class="cdock-fab-label">Chat &amp; Forum</span><span class="cdock-badge" hidden>0</span>
    </button>
    <section class="cdock-panel" role="dialog" aria-label="Chat & Forum Vendora" hidden>
      <div class="cdock-view cdock-list-view">
        <header class="cdock-head">
          <div class="cdock-head-text"><b>Chat &amp; Forum Vendora</b><small>${isAdmin ? 'Forum komunitas, grup ruko & mediasi sengketa' : isSeller ? 'Forum komunitas, grup ruko & chat pembeli' : 'Forum komunitas & chat dengan penjual'}</small></div>
          <button type="button" class="cdock-icon" data-close aria-label="Tutup">${ICON.close}</button>
        </header>
        <div class="cdock-search"><input type="search" placeholder="Cari forum, grup, atau nama" aria-label="Cari percakapan" autocomplete="off"></div>
        <div class="cdock-guide"${guideHidden ? ' hidden' : ''}>
          <p>${guideText}</p>
          <button type="button" class="cdock-guide-x" aria-label="Tutup panduan">${ICON.close}</button>
        </div>
        <div class="cdock-list" role="list"><div class="cm-loading">Memuat…</div></div>
      </div>
      <div class="cdock-view cdock-thread-view" hidden>
        <header class="cdock-head">
          <button type="button" class="cdock-icon" data-back aria-label="Kembali">${ICON.back}</button>
          <span class="cdock-avatar" aria-hidden="true"></span>
          <div class="cdock-head-text"><b class="cdock-title"></b><small class="cdock-sub"></small></div>
          <a class="cm-visit-shop" href="index.html" hidden title="Kunjungi halaman toko ini">Toko ↗</a>
          <button type="button" class="cm-members-btn" hidden aria-expanded="false" title="Lihat anggota online">${ICON.group}<span>Anggota</span></button>
          <button type="button" class="cdock-icon" data-close aria-label="Tutup">${ICON.close}</button>
        </header>
        <div class="cm-members-panel" hidden></div>
        <div class="cm-lock-banner" hidden>${ICON.shield}<span>Sengketa terbuka — riwayat chat terkunci sebagai bukti (tidak dapat diedit/dihapus).</span></div>
        <div class="cm-messages" aria-live="polite"></div>
        <button type="button" class="cm-jump" hidden>Pesan baru ↓</button>
        <form class="cm-compose" novalidate>
          <div class="cm-profanity-warn" role="alert" hidden>${ICON.warn}<span class="cm-profanity-text">Pesan mengandung kata kasar atau tidak pantas. Mohon gunakan bahasa yang sopan.</span></div>
          <div class="cm-reply-bar" hidden>
            <div class="cm-reply-bar-text"><b class="cm-reply-bar-title"></b><span class="cm-reply-bar-snippet"></span></div>
            <button type="button" class="cdock-icon cm-reply-bar-x" aria-label="Batalkan">${ICON.close}</button>
          </div>
          <div class="cm-preview" hidden>
            <img alt="Pratinjau foto">
            <span>Foto siap dikirim. Tambahkan keterangan bila perlu.</span>
            <button type="button" class="cdock-icon cm-preview-x" aria-label="Batalkan foto">${ICON.close}</button>
          </div>
          <div class="cm-emoji-pop" hidden aria-label="Pilih emoji">
            ${QUICK_EMOJIS.map((em) => `<button type="button" class="cm-emoji-item" data-emoji="${em}">${em}</button>`).join('')}
          </div>
          <div class="cm-compose-row">
            <button type="button" class="cm-attach" aria-label="Kirim foto" title="Kirim foto">${ICON.clip}</button>
            <button type="button" class="cm-emoji-btn" aria-label="Pilih emoji" aria-expanded="false" title="Sisipkan emoji">${ICON.smile}</button>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
            <textarea rows="1" placeholder="Tulis pesan" aria-label="Tulis pesan" maxlength="2000"></textarea>
            <button type="submit" class="cm-send" aria-label="Kirim">${ICON.send}</button>
          </div>
        </form>
      </div>
    </section>`;
  document.body.appendChild(el);

  const fab = el.querySelector('.cdock-fab');
  const badge = el.querySelector('.cdock-badge');
  const panel = el.querySelector('.cdock-panel');
  const listView = el.querySelector('.cdock-list-view');
  const threadView = el.querySelector('.cdock-thread-view');
  const listEl = el.querySelector('.cdock-list');
  const search = el.querySelector('.cdock-search input');
  const form = el.querySelector('.cm-compose');
  const attachBtn = form.querySelector('.cm-attach');
  const emojiBtn = form.querySelector('.cm-emoji-btn');
  const emojiPop = form.querySelector('.cm-emoji-pop');
  const sendBtn = form.querySelector('.cm-send');
  const textarea = form.querySelector('textarea');
  const fileInput = form.querySelector('input[type=file]');
  const preview = form.querySelector('.cm-preview');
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
  let listTimer = null;
  let items = [];
  let lastListHTML = '';
  let pendingImage = '';
  let composeMode = null; // null | { mode: 'reply'|'edit', msg }

  const isOpen = () => !panel.hidden;

  function setComposeMode(next) {
    composeMode = next;
    if (!next) {
      replyBar.hidden = true;
      textarea.placeholder = 'Tulis pesan';
      if (thread && !thread.isGroup) attachBtn.hidden = false;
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
      replyBar.querySelector('.cm-reply-bar-title').textContent = `Membalas ${next.msg.sender_name || 'pesan'}`;
      replyBar.querySelector('.cm-reply-bar-snippet').textContent = next.msg.text || '[Foto]';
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
  function renderList() {
    const q = search.value.trim().toLowerCase();
    const shown = items.filter((i) => !q || i.name.toLowerCase().includes(q) || (i.text || '').toLowerCase().includes(q));
    if (!shown.length) { listEl.innerHTML = '<div class="cm-loading">Tidak ada ruang atau percakapan yang cocok.</div>'; return; }

    const groups = shown.filter((i) => i.section === 'group');
    const convs = shown.filter((i) => i.section !== 'group');
    const renderItem = (i) => `
      <button type="button" class="cdock-item${i.unread ? ' has-unread' : ''}${i.isPinned ? ' is-pinned' : ''}" data-idx="${items.indexOf(i)}">
        ${i.avatar
          ? `<img class="cdock-avatar" src="${esc(i.avatar)}" alt="">`
          : `<span class="cdock-avatar${i.isPinned ? ' is-group' : ''}" aria-hidden="true">${i.icon || esc(i.name.charAt(0).toUpperCase())}</span>`}
        <span class="cdock-item-main">
          <span class="cdock-item-top"><b>${esc(i.name)}</b><time>${esc(listTime(i.updated_at))}</time></span>
          <span class="cdock-item-bottom">
            <span class="cdock-preview">${i.fromMe ? 'Kamu: ' : ''}${i.isImage ? `${ICON.camera} ${i.text ? esc(i.text) : 'Foto'}` : esc(i.text)}</span>
            ${i.unread ? `<span class="cdock-unread">${i.unread}</span>` : ''}
          </span>
        </span>
      </button>`;

    let html = '';
    if (groups.length) {
      html += `<div class="cdock-section-label">Grup &amp; Forum (Real-Time)</div>${groups.map(renderItem).join('')}`;
    }
    html += `<div class="cdock-section-label">${isAdmin ? 'Ruang Sengketa Terbuka (3 Pihak)' : 'Percakapan Langsung (DM)'}</div>`;
    if (convs.length) {
      html += convs.map(renderItem).join('');
    } else if (!q) {
      html += `<div class="cdock-empty-inline">${isAdmin ? 'Belum ada sengketa terbuka saat ini.' : isSeller ? 'Belum ada pesan dari pembeli.' : 'Belum ada DM toko. Buka halaman produk lalu klik “Chat” untuk bertanya ke penjual.'}</div>`;
    }
    if (html === lastListHTML) return;
    lastListHTML = html;
    listEl.innerHTML = html;
  }

  async function loadList() {
    try {
      const nextItems = [];
      // 1. Forum Komunitas Vendora — terbuka untuk semua pengguna login (pembeli, penjual, admin)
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
      // 2. Grup Pemilik Ruko — khusus seller & admin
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
            name: `Sengketa #${shortId}`,
            icon: ICON.shield,
            text: d.description || 'Ruang mediasi 3 pihak (pembeli, penjual, admin)',
            unread: 0,
            updated_at: d.created_at,
            conv: {
              myId: me.id, role: 'admin', buyerId: d.buyer_id, shopId, receiverId: d.buyer_id,
              room: convRoom(shopId, d.buyer_id),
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
          name: x.buyer_name || 'Pembeli', avatar: x.buyer_avatar || '', text: x.last_message || '', isImage: x.last_is_image,
          fromMe: x.last_from_me, unread: x.unread || 0, updated_at: x.updated_at,
          conv: {
            myId: me.id, role: me.role, buyerId: x.buyer_id, shopId: myShop.id, receiverId: x.buyer_id,
            room: convRoom(myShop.id, x.buyer_id),
            title: x.buyer_name || 'Pembeli', subtitle: 'Pembeli',
            emptyHint: 'Balas pertanyaan pembeli di sini.',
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
    listTimer = setInterval(() => { if (document.visibilityState === 'visible' && isOpen() && threadView.hidden) loadList(); }, POLL_LIST);
  }

  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.cdock-item');
    if (!btn) return;
    const it = items[+btn.dataset.idx];
    if (it) openThread(it.conv);
  });
  search.addEventListener('input', renderList);

  // ── Buka / tutup ──
  function openPanel() {
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    el.classList.add('is-open');
    if (threadView.hidden) startListPolling();
  }
  function closePanel() {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    el.classList.remove('is-open');
    clearInterval(listTimer);
    if (thread) { thread.stop(); thread = null; }
    setComposeMode(null);
    threadView.hidden = true;
    listView.hidden = false;
    refreshBadge();
  }
  function showList() {
    if (thread) { thread.stop(); thread = null; }
    setComposeMode(null);
    threadView.hidden = true;
    listView.hidden = false;
    clearPending();
    startListPolling();
  }

  function openThread(conv) {
    clearInterval(listTimer);
    if (thread) thread.stop();
    listView.hidden = true;
    threadView.hidden = false;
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
      : isGroup ? ICON.group : esc((conv.title || '?').charAt(0).toUpperCase());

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
    attachBtn.hidden = isGroup || isAdmin;
    clearPending();
    closeEmojiPop();
    setComposeMode(null);
    textarea.value = '';
    updateProfanityWarning();
    autoGrow();
    thread = createThread(threadView, { ...conv, myName: conv.myName || me.name }, wsMgr, {
      onActivity: refreshBadge,
      onComposeMode: setComposeMode,
    });
    if (window.matchMedia('(pointer: fine)').matches) setTimeout(() => textarea.focus(), 50);
  }

  fab.addEventListener('click', () => (isOpen() ? closePanel() : openPanel()));
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closePanel));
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
    pendingImage = '';
    preview.hidden = true;
    preview.querySelector('img').removeAttribute('src');
    fileInput.value = '';
  }
  async function attach(file) {
    if (thread && thread.isGroup) return;
    try {
      pendingImage = await compressImage(file);
      preview.querySelector('img').src = pendingImage;
      preview.hidden = false;
      textarea.placeholder = 'Tambah keterangan (opsional)';
      textarea.focus();
    } catch (err) {
      if (window.showAlert) window.showAlert(err.message, 'error');
    }
  }

  textarea.addEventListener('input', () => {
    autoGrow();
    updateProfanityWarning();
    if (thread && textarea.value.trim()) thread.sendTyping(true);
  });
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  textarea.addEventListener('paste', (e) => {
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (file && thread && !thread.isGroup) { e.preventDefault(); attach(file); }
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
  preview.querySelector('.cm-preview-x').addEventListener('click', () => { clearPending(); textarea.placeholder = 'Tulis pesan'; textarea.focus(); });

  const messages = threadView.querySelector('.cm-messages');
  messages.addEventListener('dragover', (e) => { if (thread && !thread.isGroup) { e.preventDefault(); messages.classList.add('is-drop'); } });
  messages.addEventListener('dragleave', () => messages.classList.remove('is-drop'));
  messages.addEventListener('drop', (e) => {
    e.preventDefault();
    messages.classList.remove('is-drop');
    const file = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'));
    if (file && thread && !thread.isGroup) attach(file);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!thread) return;
    const text = textarea.value.trim();
    const image = pendingImage;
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

    if (!text && !image) return;
    const replyTo = (composeMode && composeMode.mode === 'reply') ? composeMode.msg.id : '';
    textarea.value = '';
    textarea.placeholder = 'Tulis pesan';
    updateProfanityWarning();
    closeEmojiPop();
    autoGrow();
    clearPending();
    closeEmojiPop();
    setComposeMode(null);
    thread.sendTyping(false);
    try {
      await thread.send({ text, image, replyTo });
    } catch (err) {
      if (/kata kasar|tidak pantas/i.test(err.message || '')) updateProfanityWarning(err.message);
      else if (window.showAlert) window.showAlert(err.message || 'Pesan gagal terkirim.', 'error');
    }
  });

  // ── Dibuka dari halaman produk / toko / sengketa ──
  window.openShopChat = (shop, name) => {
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
    });
  };

  window.openDisputeChat = ({ shopId, buyerId, title }) => {
    if (!shopId || !buyerId) return;
    openPanel();
    openThread({
      myId: me.id, role: me.role, buyerId, shopId, receiverId: buyerId,
      room: convRoom(shopId, buyerId),
      title: title || 'Ruang Mediasi Sengketa',
      subtitle: 'Ruang 3 pihak · Pembeli, Penjual, Admin',
    });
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
