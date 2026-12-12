import test from 'node:test';
import assert from 'node:assert/strict';
import { orderStatusText } from './order-status.js';

// [status, escrow, kalimat pembeli, kalimat penjual]
const CASES = [
  ['pending_payment', 'unpaid', 'Pesananmu belum dibayar. Selesaikan pembayaran supaya diproses.', 'Pembeli belum membayar. Jangan kirim barang dulu.'],
  ['pending', 'held', 'Uangmu aman di Vendora, menunggu penjual menerima pesanan.', 'Ada pesanan baru. Terima pesanan supaya bisa dikemas.'],
  ['paid', 'held', 'Uangmu aman di Vendora, menunggu penjual mengirim barang.', 'Kemas dan kirim barangnya. Uang pembeli sudah aman di Vendora.'],
  ['processing', 'held', 'Uangmu aman di Vendora, menunggu penjual mengirim barang.', 'Kemas dan kirim barangnya. Uang pembeli sudah aman di Vendora.'],
  ['shipped', 'held', 'Barang dalam perjalanan. Kamu punya waktu untuk memeriksa barang sebelum uang diteruskan ke penjual.', 'Barang dalam perjalanan. Uang masuk ke saldomu setelah pembeli menerima barang.'],
  ['disputed', 'held', 'Komplainmu sedang diperiksa admin. Uangmu tetap aman sampai ada keputusan.', 'Pembeli mengajukan komplain. Uang ditahan sampai admin memutuskan.'],
  ['success_pending_release', 'held', 'Pesanan selesai. Uang sedang diteruskan ke penjual.', 'Pesanan selesai. Uang sedang diteruskan ke saldomu.'],
  ['success', 'released', 'Pesanan selesai. Uang sudah diteruskan ke penjual.', 'Pesanan selesai. Uang sudah masuk ke saldomu.'],
  ['cancelling_auto', 'held', 'Pesanan sedang dibatalkan. Uangmu akan dikembalikan.', 'Pesanan sedang dibatalkan. Uang akan dikembalikan ke pembeli.'],
  ['cancelled', 'refunded', 'Pesanan dibatalkan. Uangmu sudah dikembalikan.', 'Pesanan dibatalkan. Uang dikembalikan ke pembeli.'],
  ['cancelled', 'unpaid', 'Pesanan dibatalkan. Tidak ada uang yang ditarik.', 'Pesanan dibatalkan sebelum dibayar.'],
  ['cancelled', 'held', 'Pesanan dibatalkan. Pengembalian uangmu sedang diproses.', 'Pesanan dibatalkan. Pengembalian uang ke pembeli sedang diproses.'],
];

for (const [status, escrow, buyer, seller] of CASES) {
  test(`${status} + escrow ${escrow}: kalimat pembeli dan penjual`, () => {
    assert.equal(orderStatusText(status, escrow, 'buyer').text, buyer);
    assert.equal(orderStatusText(status, escrow, 'seller').text, seller);
  });
}

test('pesanan lama tanpa escrow tidak menjanjikan apa pun soal uang', () => {
  for (const status of ['pending', 'paid', 'processing', 'shipped', 'disputed', 'success', 'cancelling_auto', 'cancelled']) {
    for (const role of ['buyer', 'seller']) {
      const { text, tech } = orderStatusText(status, undefined, role);
      assert.doesNotMatch(text, /uang|saldo/i, `${status}/${role}`);
      assert.doesNotMatch(tech, /Escrow/);
    }
  }
});

test('istilah teknis hanya di tech, tidak di kalimat utama', () => {
  assert.equal(orderStatusText('disputed', 'held').tech, 'Status: sengketa · Escrow: dana ditahan');
  for (const [status, escrow] of CASES) {
    for (const role of ['buyer', 'seller']) assert.doesNotMatch(orderStatusText(status, escrow, role).text, /escrow|sengketa/i);
  }
});

test('status tidak dikenal atau kosong tetap aman', () => {
  assert.deepEqual(orderStatusText('aneh', 'x'), { text: 'Status pesanan sedang diperbarui.', tech: 'Status: aneh' });
  assert.deepEqual(orderStatusText(undefined, undefined, 'seller'), { text: 'Status pesanan sedang diperbarui.', tech: 'Status: tidak diketahui' });
});
