// ─── Status pesanan dalam bahasa sehari-hari ────────────────────────────────
// Fungsi murni: hanya memilih teks dari status yang dikirim server, tidak mengubah alur escrow.
// Kalimat tentang uang hanya dipakai bila data escrow mendukungnya (pesanan lama bisa tanpa escrow).

const TECH_STATUS = {
  pending_payment: 'menunggu pembayaran',
  pending: 'menunggu konfirmasi penjual',
  paid: 'dikemas',
  processing: 'dikemas',
  shipped: 'dikirim',
  disputed: 'sengketa',
  success: 'selesai',
  success_pending_release: 'selesai, pencairan diproses',
  cancelled: 'dibatalkan',
  cancelling_auto: 'pembatalan diproses',
};
const TECH_ESCROW = {
  unpaid: 'belum dibayar',
  held: 'dana ditahan',
  released: 'dana diteruskan ke penjual',
  refunded: 'dana dikembalikan ke pembeli',
};

const join = (...parts) => parts.filter(Boolean).join(' ');

function buyerText(status, escrow) {
  const held = escrow === 'held';
  switch (status) {
    case 'pending_payment': return 'Pesananmu belum dibayar. Selesaikan pembayaran supaya diproses.';
    case 'pending': return held ? 'Uangmu aman di Vendora, menunggu penjual menerima pesanan.' : 'Menunggu penjual menerima pesananmu.';
    case 'paid':
    case 'processing': return held ? 'Uangmu aman di Vendora, menunggu penjual mengirim barang.' : 'Penjual sedang menyiapkan barangmu.';
    case 'shipped': return join('Barang dalam perjalanan.', held && 'Kamu punya waktu untuk memeriksa barang sebelum uang diteruskan ke penjual.');
    case 'disputed': return join('Komplainmu sedang diperiksa admin.', held && 'Uangmu tetap aman sampai ada keputusan.');
    case 'success_pending_release': return 'Pesanan selesai. Uang sedang diteruskan ke penjual.';
    case 'success': return join('Pesanan selesai.', escrow === 'released' && 'Uang sudah diteruskan ke penjual.');
    case 'cancelling_auto': return join('Pesanan sedang dibatalkan.', held && 'Uangmu akan dikembalikan.');
    case 'cancelled': return join('Pesanan dibatalkan.',
      escrow === 'refunded' && 'Uangmu sudah dikembalikan.',
      escrow === 'unpaid' && 'Tidak ada uang yang ditarik.',
      held && 'Pengembalian uangmu sedang diproses.');
    default: return 'Status pesanan sedang diperbarui.';
  }
}

function sellerText(status, escrow) {
  const held = escrow === 'held';
  switch (status) {
    case 'pending_payment': return 'Pembeli belum membayar. Jangan kirim barang dulu.';
    case 'pending': return 'Ada pesanan baru. Terima pesanan supaya bisa dikemas.';
    case 'paid':
    case 'processing': return join('Kemas dan kirim barangnya.', held && 'Uang pembeli sudah aman di Vendora.');
    case 'shipped': return join('Barang dalam perjalanan.', held && 'Uang masuk ke saldomu setelah pembeli menerima barang.');
    case 'disputed': return join('Pembeli mengajukan komplain.', held ? 'Uang ditahan sampai admin memutuskan.' : 'Menunggu keputusan admin.');
    case 'success_pending_release': return 'Pesanan selesai. Uang sedang diteruskan ke saldomu.';
    case 'success': return join('Pesanan selesai.', escrow === 'released' && 'Uang sudah masuk ke saldomu.');
    case 'cancelling_auto': return join('Pesanan sedang dibatalkan.', held && 'Uang akan dikembalikan ke pembeli.');
    case 'cancelled':
      if (escrow === 'unpaid') return 'Pesanan dibatalkan sebelum dibayar.';
      return join('Pesanan dibatalkan.',
        escrow === 'refunded' && 'Uang dikembalikan ke pembeli.',
        held && 'Pengembalian uang ke pembeli sedang diproses.');
    default: return 'Status pesanan sedang diperbarui.';
  }
}

/**
 * @param {string} status status asli dari server (belum dinormalkan)
 * @param {string} escrow escrow_status: unpaid, held, released, refunded, atau kosong (pesanan lama)
 * @param {'buyer'|'seller'} role
 * @returns {{text: string, tech: string}} kalimat utama dan istilah teknis untuk teks kecil
 */
export function orderStatusText(status, escrow = '', role = 'buyer') {
  const text = role === 'seller' ? sellerText(status, escrow) : buyerText(status, escrow);
  const tech = [`Status: ${TECH_STATUS[status] || status || 'tidak diketahui'}`];
  if (TECH_ESCROW[escrow]) tech.push(`Escrow: ${TECH_ESCROW[escrow]}`);
  return { text, tech: tech.join(' · ') };
}
