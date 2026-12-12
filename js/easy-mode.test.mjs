import test from 'node:test';
import assert from 'node:assert/strict';
import { readEasyMode, saveEasyMode } from './easy-mode.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('bawaan mati, lalu pilihan diingat', () => {
  const s = memory();
  assert.equal(readEasyMode(s), false);
  assert.equal(saveEasyMode(true, s), true);
  assert.equal(readEasyMode(s), true);
  saveEasyMode(false, s);
  assert.equal(readEasyMode(s), false);
});
test('penyimpanan diblokir tidak membuat galat', () => {
  const blocked = { getItem() { throw new Error('blokir'); }, setItem() { throw new Error('blokir'); } };
  assert.equal(readEasyMode(blocked), false);
  assert.equal(saveEasyMode(true, blocked), false);
  assert.equal(readEasyMode(null), false);
});
