import test from 'node:test';
import assert from 'node:assert/strict';
import { savePayTokens, payState, dropPayToken } from './pay-later.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const blocked = { getItem() { throw new Error('blokir'); }, setItem() { throw new Error('blokir'); } };
const NOW = Date.parse('2026-12-12T10:00:00Z');
const tx = (over = {}) => ({ id: 'a', status: 'pending_payment', payment_token: 'rahasia', payment_expires_at: '2026-12-12T10:15:00Z', ...over });

test('token tersimpan: pesanan siap dibayar dari perangkat ini', () => {
  const s = memory();
  assert.equal(savePayTokens([tx()], s, NOW), true);
  assert.deepEqual(payState(tx({ payment_token: undefined }), s, NOW), { state: 'ready', token: 'rahasia' });
});
test('tanpa token: harus dibayar dari perangkat lain', () => {
  assert.equal(payState(tx(), memory(), NOW).state, 'other-device');
  assert.equal(payState(tx(), blocked, NOW).state, 'other-device');
});
test('lewat batas waktu: tidak bisa dibayar, token lama dibersihkan', () => {
  const s = memory();
  savePayTokens([tx()], s, NOW);
  const later = NOW + 15 * 60 * 1000;
  assert.equal(payState(tx(), s, later).state, 'expired');
  savePayTokens([], s, later);
  assert.equal(s.getItem('vendora_pay_tokens'), '{}');
});
test('pesanan yang sudah dibayar atau dibatalkan tidak menawarkan pembayaran', () => {
  const s = memory();
  savePayTokens([tx()], s, NOW);
  for (const status of ['pending', 'paid', 'shipped', 'success', 'cancelled']) assert.equal(payState(tx({ status }), s, NOW).state, 'none');
});
test('token dihapus setelah dipakai, data rusak dan penyimpanan diblokir tetap aman', () => {
  const s = memory();
  savePayTokens([tx(), tx({ id: 'b' })], s, NOW);
  dropPayToken('a', s);
  assert.equal(payState(tx(), s, NOW).state, 'other-device');
  assert.equal(payState(tx({ id: 'b' }), s, NOW).state, 'ready');
  s.setItem('vendora_pay_tokens', 'bukan json');
  assert.equal(payState(tx(), s, NOW).state, 'other-device');
  assert.equal(savePayTokens([tx()], blocked, NOW), false);
  assert.doesNotThrow(() => dropPayToken('a', blocked));
});
