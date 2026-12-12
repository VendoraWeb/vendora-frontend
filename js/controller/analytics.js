// ─── Analitik penjual (seller.html → menu "Analitik") ───────────────────────
// Satu seri per grafik (omzet / pesanan / kunjungan dipilih lewat tombol), satu sumbu,
// satu warna merek, tooltip saat hover & fokus, dan tampilan tabel sebagai alternatif.
// Tanpa library grafik: SVG dibangun dari angka yang sudah dihitung server.
import { BASE_URL } from "../config/api.js?v=20261235";
import { esc, fmtRp } from "../ui.js?v=20261235";

const $id = (id) => document.getElementById(id);
const fmtNum = (n) => Number(n || 0).toLocaleString('id-ID');
const fmtPct = (r) => `${(Math.round(Number(r || 0) * 1000) / 10).toLocaleString('id-ID')}%`;
const fmtShortRp = (n) => {
  const v = Number(n || 0);
  if (v >= 1e9) return `Rp ${(v / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
  if (v >= 1e6) return `Rp ${(v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  if (v >= 1e3) return `Rp ${(v / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  return `Rp ${fmtNum(v)}`;
};
const STATUS_LABEL = {
  pending: 'Menunggu', paid: 'Dikemas', shipped: 'Dikirim', success: 'Selesai',
  disputed: 'Komplain', cancelled: 'Dibatalkan', pending_payment: 'Belum dibayar',
};
const METRICS = {
  revenue: { label: 'Omzet', fmt: fmtRp, axis: fmtShortRp },
  orders: { label: 'Pesanan', fmt: (v) => `${fmtNum(v)} pesanan`, axis: fmtNum },
  visits: { label: 'Kunjungan', fmt: (v) => `${fmtNum(v)} kunjungan`, axis: fmtNum },
};

const state = { days: 30, group: 'day', metric: 'revenue', data: null, table: false };

const dateOf = (s) => new Date(`${s}T00:00:00+07:00`);
function periodLabel(s, group, long = false) {
  const d = dateOf(s);
  if (group === 'week') {
    const end = new Date(d.getTime() + 6 * 864e5);
    const f = (x) => x.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });
    return long ? `Minggu ${f(d)} – ${f(end)}` : f(d);
  }
  return d.toLocaleDateString('id-ID', long
    ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }
    : { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });
}

/** Langkah sumbu "bagus" (1, 2, 5 × 10ⁿ) untuk 4 garis bantu. */
function niceTop(max) {
  if (max <= 0) return { tick: 1, top: 4 };
  const raw = max / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const tick = Math.max(1, [1, 2, 5, 10].map(s => s * pow).find(s => s >= raw));
  return { tick, top: tick * 4 };
}

function renderChart() {
  const box = $id('an-chart');
  const { series, group } = state.data;
  const m = METRICS[state.metric];
  const values = series.map(p => Number(p[state.metric] || 0));
  const total = values.reduce((a, b) => a + b, 0);
  $id('an-chart-title').textContent = `${m.label} per ${group === 'week' ? 'minggu' : 'hari'}`;
  $id('an-chart-total').textContent = state.metric === 'revenue' ? fmtRp(total) : fmtNum(total);

  if (!total) {
    box.innerHTML = `<div class="an-empty">Belum ada ${m.label.toLowerCase()} dalam rentang ini.</div>`;
    renderTable();
    return;
  }
  // Digambar seukuran wadah (1 unit SVG = 1 px) supaya teks sumbu tetap 11px
  const W = Math.max(320, Math.round(box.clientWidth || 720)), H = 240, L = 64, R = 8, T = 10, B = 28;
  const pw = W - L - R, ph = H - T - B;
  const { tick, top } = niceTop(Math.max(...values));
  const n = values.length;
  const slot = pw / n;
  const gap = 2;
  const bw = Math.max(2, Math.min(28, slot - gap));
  const y = (v) => T + ph - (v / top) * ph;
  const labelEvery = Math.max(1, Math.ceil(n / 8));

  const grid = [0, 1, 2, 3, 4].map(i => {
    const yy = y(tick * i);
    return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="an-grid${i === 0 ? ' an-base' : ''}"/>
            <text x="${L - 8}" y="${yy + 4}" class="an-axis" text-anchor="end">${esc(i === 0 ? '0' : m.axis(tick * i))}</text>`;
  }).join('');
  const bars = values.map((v, i) => {
    const cx = L + slot * i + slot / 2;
    const h = v === 0 ? 0 : Math.max(2, (v / top) * ph);
    const x = cx - bw / 2;
    const r = Math.min(4, bw / 2, h);
    // batang dengan ujung atas membulat 4px, menempel di garis dasar
    const path = h ? `M${x},${T + ph} V${T + ph - h + r} Q${x},${T + ph - h} ${x + r},${T + ph - h} H${x + bw - r} Q${x + bw},${T + ph - h} ${x + bw},${T + ph - h + r} V${T + ph} Z` : '';
    const label = i % labelEvery === 0 ? `<text x="${cx}" y="${H - 8}" class="an-axis" text-anchor="middle">${esc(periodLabel(series[i].date, group))}</text>` : '';
    return `<g class="an-col" data-i="${i}" tabindex="0" role="listitem" aria-label="${esc(periodLabel(series[i].date, group, true))}: ${esc(m.fmt(v))}">
      <rect class="an-hit" x="${L + slot * i}" y="${T}" width="${slot}" height="${ph}"/>
      ${path ? `<path class="an-bar" d="${path}"/>` : ''}${label}</g>`;
  }).join('');
  box.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="an-svg" role="list" aria-label="${esc(`${m.label} per ${group === 'week' ? 'minggu' : 'hari'}, total ${m.fmt(total)}`)}">${grid}${bars}</svg>
    <div class="an-tip" id="an-tip" hidden></div>`;

  const tip = $id('an-tip');
  const show = (g) => {
    const i = +g.dataset.i;
    box.querySelectorAll('.an-col.is-active').forEach(x => x.classList.remove('is-active'));
    g.classList.add('is-active');
    const p = series[i];
    tip.innerHTML = `<b>${esc(m.fmt(p[state.metric]))}</b><span>${esc(periodLabel(p.date, group, true))}</span>`;
    tip.hidden = false;
    const svgRect = box.querySelector('svg').getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const z = box.currentCSSZoom || 1; // Mode Mudah
    const cx = ((L + slot * i + slot / 2) / W * svgRect.width + (svgRect.left - boxRect.left)) / z;
    const left = Math.min(Math.max(cx, tip.offsetWidth / 2 + 4), boxRect.width / z - tip.offsetWidth / 2 - 4);
    tip.style.left = `${left}px`;
  };
  const hide = () => { tip.hidden = true; box.querySelectorAll('.an-col.is-active').forEach(x => x.classList.remove('is-active')); };
  box.querySelectorAll('.an-col').forEach(g => {
    g.addEventListener('mouseenter', () => show(g));
    g.addEventListener('focus', () => show(g));
    g.addEventListener('blur', hide);
  });
  box.querySelector('svg').addEventListener('mouseleave', hide);
  renderTable();
}

function renderTable() {
  const wrap = $id('an-table');
  wrap.hidden = !state.table;
  $id('an-table-toggle').textContent = state.table ? 'Sembunyikan tabel' : 'Lihat sebagai tabel';
  $id('an-table-toggle').setAttribute('aria-expanded', String(state.table));
  if (!state.table) return;
  const { series, group } = state.data;
  wrap.innerHTML = `
    <table class="data-table">
      <thead><tr><th>${group === 'week' ? 'Minggu mulai' : 'Tanggal'}</th><th class="num">Omzet</th><th class="num">Pesanan</th><th class="num">Kunjungan</th></tr></thead>
      <tbody>${series.map(p => `<tr><td>${esc(periodLabel(p.date, group))}</td><td class="num">${fmtRp(p.revenue)}</td><td class="num">${fmtNum(p.orders)}</td><td class="num">${fmtNum(p.visits)}</td></tr>`).join('')}</tbody>
    </table>`;
}

function renderSummary() {
  const s = state.data.summary;
  const kpis = [
    ['Omzet', fmtRp(s.revenue), 'Nilai barang setelah voucher, tanpa ongkir'],
    ['Pesanan dibayar', fmtNum(s.orders), `Rata-rata ${fmtRp(s.avg_order_value)} per pesanan`],
    // Tanpa persen konversi: pesanan juga datang dari katalog & pencarian, bukan hanya halaman toko
    ['Kunjungan halaman toko', fmtNum(s.visits), 'Sekali per sesi pengunjung'],
    ['Rating', s.rating_count ? `${Number(s.rating_avg).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 5` : '–', s.rating_count ? `${fmtNum(s.rating_count)} ulasan` : 'Belum ada ulasan'],
    ['Pembatalan', fmtPct(s.cancel_rate), `${fmtNum(s.cancelled_orders)} dari ${fmtNum(s.total_orders)} pesanan masuk`],
    ['Komplain', fmtPct(s.dispute_rate), `${fmtNum(s.disputes)} komplain diajukan`],
  ];
  $id('an-kpis').innerHTML = kpis.map(([label, value, sub]) => `
    <div class="kpi"><span class="kpi-label">${esc(label)}</span><span class="kpi-value">${esc(value)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('');
}

function renderStatus() {
  const list = state.data.by_status || [];
  const max = Math.max(1, ...list.map(x => x.count));
  $id('an-status').innerHTML = list.length ? `<ul class="an-status-list">${list.map(x => `
    <li><span class="an-status-label">${esc(STATUS_LABEL[x.status] || x.status)}</span>
      <span class="an-status-bar" aria-hidden="true"><i style="width:${(x.count / max) * 100}%"></i></span>
      <b>${fmtNum(x.count)}</b></li>`).join('')}</ul>` : '<div class="an-empty">Belum ada pesanan dalam rentang ini.</div>';
}

function renderTop() {
  const top = state.data.top_products || [];
  $id('an-top').innerHTML = top.length ? `
    <table class="data-table">
      <thead><tr><th>Produk</th><th class="num">Terjual</th><th class="num">Omzet</th></tr></thead>
      <tbody>${top.map((p, i) => `<tr><td><span class="an-rank">${i + 1}</span><span class="strong">${esc(p.name)}</span></td><td class="num">${fmtNum(p.quantity)}</td><td class="num">${fmtRp(p.revenue)}</td></tr>`).join('')}</tbody>
    </table>` : '<div class="an-empty">Belum ada produk terjual dalam rentang ini.</div>';
}

async function load() {
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const from = new Date(Date.now() + 7 * 3600e3 - (state.days - 1) * 864e5).toISOString().slice(0, 10);
  $id('an-chart').innerHTML = '<div class="an-empty">Memuat analitik…</div>';
  try {
    const res = await fetch(`${BASE_URL}/shop/analytics?from=${from}&to=${today}&group=${state.group}`).then(r => r.json());
    if (res.status !== 200) throw new Error(res.message || 'Gagal memuat analitik');
    state.data = res.data;
    renderSummary();
    renderChart();
    renderStatus();
    renderTop();
  } catch (e) {
    $id('an-chart').innerHTML = `<div class="an-empty">${esc(e.message)}</div>`;
  }
}

/** Dipanggil saat ruko penjual termuat. shop = data /api/shop/mine. */
export function initSellerAnalytics(shop) {
  const view = $id('view-analitik');
  if (!view || !shop) return;
  const allowed = ((shop.plan || {}).features || []).includes('analytics');
  $id('an-locked').hidden = allowed;
  $id('an-app').hidden = !allowed;
  if (!allowed) { $id('an-locked-plan').textContent = (shop.plan || {}).name || 'Basic'; return; }
  if (view.dataset.bound) { load(); return; }
  view.dataset.bound = '1';

  const seg = (id, key, cast = (v) => v) => {
    $id(id).addEventListener('click', (e) => {
      const b = e.target.closest('[data-value]');
      if (!b) return;
      state[key] = cast(b.dataset.value);
      $id(id).querySelectorAll('[data-value]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      key === 'metric' ? renderChart() : load();
    });
  };
  seg('an-range', 'days', Number);
  seg('an-group', 'group');
  seg('an-metric', 'metric');
  $id('an-table-toggle').addEventListener('click', () => { state.table = !state.table; renderTable(); });
  // Gambar ulang grafik saat lebar berubah (sidebar, rotasi layar)
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (state.data && !view.hidden && view.offsetParent) renderChart(); }, 150); });
  load();
}
