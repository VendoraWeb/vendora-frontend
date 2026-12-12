import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { searchOptions, regionLine, phoneOk, addressErrors } from './address-core.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../data/wilayah/${f}`, import.meta.url), 'utf8'));
const names = (list, q) => searchOptions(list.map(name => ({ name })), q).map(o => o.name);

test('ketik "sumpi" menemukan Sumpiuh di Banyumas, lengkap dengan kode pos desa', () => {
  const kecamatan = read('kota/33.02.json');
  assert.deepEqual(names(kecamatan.map(k => k[0]), 'sumpi'), ['Sumpiuh']);
  const desa = kecamatan.find(k => k[0] === 'Sumpiuh')[1];
  assert.deepEqual(desa.find(d => d[0] === 'Kebokura'), ['Kebokura', '53195']);
});
test('pencarian: awal nama didahulukan, awalan Kota/Kabupaten diabaikan, singkatan dikenali', () => {
  assert.deepEqual(names(['Kabupaten Kebumen', 'Kabupaten Banyumas', 'Kota Magelang'], 'bany'), ['Kabupaten Banyumas']);
  assert.deepEqual(names(['Padang Batu', 'Batu Ampar', 'Sebatu'], 'batu'), ['Batu Ampar', 'Padang Batu', 'Sebatu']);
  const prov = read('index.json').map(p => p[1]);
  assert.deepEqual(names(prov, 'jatim'), ['Jawa Timur']);
  assert.deepEqual(names(prov, 'Jogja'), ['DI Yogyakarta']);
  assert.equal(names(prov, '').length, 38);
  assert.deepEqual(names(prov, 'zzz'), []);
});
test('data wilayah: setiap kota punya berkas dan setiap desa punya kode pos', () => {
  const codes = read('index.json').flatMap(p => p[2].map(k => k[0]));
  assert.equal(codes.length, 514);
  assert.equal(readdirSync(new URL('../data/wilayah/kota/', import.meta.url)).length, 514);
  for (const c of codes) for (const [kec, desa] of read(`kota/${c}.json`)) {
    assert.ok(kec && desa.length, `${c} ${kec}`);
    for (const [nama, pos] of desa) assert.match(pos, /^[1-9]\d{4}$/, `${c} ${kec} ${nama}`);
  }
});
test('nomor HP mengikuti aturan server', () => {
  for (const ok of ['0812 3456 7890', '+62 812-3456-7890', '81234567890']) assert.ok(phoneOk(ok), ok);
  for (const bad of ['', '123', '0274123456', '08123']) assert.ok(!phoneOk(bad), bad);
});
test('formulir: kolom yang kurang disebut satu per satu', () => {
  assert.deepEqual(Object.keys(addressErrors({})), ['recipient_name', 'phone', 'province', 'city', 'district', 'village', 'street', 'postal_code']);
  assert.deepEqual(addressErrors({ recipient_name: 'Siti', phone: '081234567890', province_code: '33', city_code: '33.02', district: 'Sumpiuh', village: 'Kebokura', postal_code: '53195', street: 'Jl. Melati 5' }), {});
});
test('baris ringkas alamat', () => {
  assert.equal(regionLine({ village: 'Kebokura', district: 'Sumpiuh', city: 'Kabupaten Banyumas', postal_code: '53195' }), 'Kebokura, Sumpiuh, Kab. Banyumas 53195');
});
