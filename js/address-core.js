// ─── Buku alamat: aturan tanpa DOM (dipakai formulir akun & checkout) ─────────

export const ADDRESS_LABELS = ['Rumah', 'Kantor', 'Kos', 'Lainnya'];

/** Huruf kecil, tanpa aksen dan tanda baca, supaya nama wilayah mudah dicari. */
export const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/jogja/g, 'yogya').replace(/[^a-z0-9]+/g, ' ').trim();

// Singkatan yang lazim diketik orang untuk provinsi
const ALIASES = {
  jabar: 'jawa barat', jateng: 'jawa tengah', jatim: 'jawa timur', diy: 'di yogyakarta',
  ntb: 'nusa tenggara barat', ntt: 'nusa tenggara timur',
  sumut: 'sumatera utara', sumbar: 'sumatera barat', sumsel: 'sumatera selatan',
  sulut: 'sulawesi utara', sulteng: 'sulawesi tengah', sulsel: 'sulawesi selatan', sultra: 'sulawesi tenggara', sulbar: 'sulawesi barat',
  kalbar: 'kalimantan barat', kalteng: 'kalimantan tengah', kalsel: 'kalimantan selatan', kaltim: 'kalimantan timur', kaltara: 'kalimantan utara',
  kepri: 'kepulauan riau', babel: 'kepulauan bangka belitung',
};

/** Saring pilihan: awal nama dulu ("sumpi" → Sumpiuh), lalu awal kata, lalu di tengah kata. */
export function searchOptions(options, query) {
  const q = ALIASES[plain(query)] || plain(query);
  if (!q) return options;
  const rank = (name) => {
    const n = plain(name);
    if (n.startsWith(q) || n.replace(/^(kota|kabupaten) /, '').startsWith(q)) return 0;
    if (` ${n}`.includes(` ${q}`)) return 1;
    return n.includes(q) ? 2 : 3;
  };
  return options.map((o, i) => ({ o, i, r: rank(o.name) })).filter(x => x.r < 3)
    .sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.o);
}

export const shortCity = (city) => String(city || '').replace(/^Kota /, '').replace(/^Kabupaten /, 'Kab. ');

/** Satu baris ringkas: "Kebokura, Sumpiuh, Kab. Banyumas 53195". */
export const regionLine = (a) => [a.village, a.district, `${shortCity(a.city)} ${a.postal_code || ''}`.trim()].filter(Boolean).join(', ');

/** Sama dengan NormalizePhone di server: nomor seluler 08… / 62… / 8…, 10–15 digit. */
export function phoneOk(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{7,12}$/.test(d);
}

/** Kesalahan per kolom, urut sesuai formulir. Objek kosong = siap disimpan. */
export function addressErrors(v) {
  const len = (s) => [...String(s || '').trim()].length;
  const e = {};
  if (len(v.recipient_name) < 2) e.recipient_name = 'Isi nama penerima paket.';
  if (!phoneOk(v.phone)) e.phone = v.phone ? 'Nomor HP belum benar. Contoh: 0812 3456 7890.' : 'Isi nomor HP supaya kurir bisa menghubungi.';
  if (!v.province_code) e.province = 'Pilih provinsi.';
  if (!v.city_code) e.city = 'Pilih kota atau kabupaten.';
  if (!v.district) e.district = 'Pilih kecamatan.';
  if (!v.village) e.village = 'Pilih desa atau kelurahan.';
  if (len(v.street) < 5) e.street = 'Isi jalan, nomor rumah, dan RT/RW.';
  if (!/^[1-9]\d{4}$/.test(v.postal_code || '')) e.postal_code = 'Kode pos harus 5 angka.';
  return e;
}
