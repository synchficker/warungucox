/* Uji Tahap 7 (audit & keamanan): rantai hash log, pemeriksaan integritas, kunci pembukuan, kunci bersamaan,
   pembersihan masukan, pembatasan laju, kebijakan sandi, sesi, dan cadangan. Jalankan: node dev/uji-keamanan.js */
const assert = require('assert'); const crypto = require('crypto');
const mock = require('./mock-gas.js'); const { post, sheets, setJam, props } = mock;
let ok = 0; const cek = (n, f) => { try { f(); ok++; console.log('  ok  ', n); } catch (e) { console.log('  GAGAL', n, '\n       ', e.message); process.exitCode = 1; } };
const login = (u, p) => { const r = post({ aksi: 'login', username: u, sandi: p }); if (!r.ok) throw new Error('login ' + u + ': ' + r.galat); return r.token; };
const kirim = (tok, aksi, o = {}) => post(Object.assign({ aksi, token: tok }, o));
const D = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'];
let nId = 0; const trx = (tok, d) => kirim(tok, 'transaksi_buat', { trx: Object.assign({ id_klien: 'kp' + (++nId) + '-abcdefgh', metode: 'tunai' }, d) });
const kloning = (x) => JSON.parse(JSON.stringify(x));
const verif = (tok) => kirim(tok, 'audit_verifikasi');
const integ = (tok) => kirim(tok, 'integritas_periksa');
const cekStatus = (r, kode) => r.pemeriksaan.find((x) => x.kode === kode);
const coba = (ubah, pulih, periksa) => { ubah(); try { periksa(); } finally { pulih(); } };   // data SELALU dipulihkan, walau asersi gagal

setJam(D[0] + 'T09:00:00Z');
let tOwner = post({ aksi: 'setup_owner', kunci: 'KunciRahasia123', username: 'ucox', nama: 'Pak Ucox', sandi: 'rahasia1' }).token;
kirim(tOwner, 'pengguna_simpan', { pengguna: { nama: 'Bu Admin', username: 'admin1', peran: 'admin', sandi: 'sementara1' } });
kirim(tOwner, 'pengguna_simpan', { pengguna: { nama: 'Si Kasir', username: 'kasir1', peran: 'kasir', sandi: 'sementara2' } });
let t0 = login('admin1', 'sementara1'); kirim(t0, 'ganti_sandi', { lama: 'sementara1', baru: 'adminBaru1' }); t0 = login('kasir1', 'sementara2'); kirim(t0, 'ganti_sandi', { lama: 'sementara2', baru: 'kasirBaru1' });
let tAdmin = login('admin1', 'adminBaru1'), tKasir = login('kasir1', 'kasirBaru1');
const A = kirim(tOwner, 'produk_simpan', { produk: { nama: 'Produk A', kategori: 'beras', satuan: 'pcs', harga_beli: 6000, harga_jual: 10000, stok: 100, barcode: '8990000000011' } }).id;
const B = kirim(tOwner, 'produk_simpan', { produk: { nama: 'Produk B', kategori: 'beras', satuan: 'pcs', harga_beli: 2000, harga_jual: 2500, stok: 100, barcode: '8990000000028' } }).id;
const T1 = trx(tKasir, { items: [{ produk_id: A, qty: 2 }], bayar: 20000 });
const T2 = trx(tKasir, { items: [{ produk_id: B, qty: 5 }], bayar: 12500 });
cek('data awal dibuat', () => { assert(T1.ok && T2.ok, JSON.stringify([T1.galat, T2.galat])); });
const E1 = kirim(tAdmin, 'keuangan_catat', { entri: { jenis: 'pengeluaran', kategori: 'listrik_air', jumlah: 5000, tanggal: D[0], metode: 'tunai', keterangan: 'token' } });
assert(E1.ok); const idE1 = E1.id;
assert(kirim(tAdmin, 'stok_sesuaikan', { produk_id: B, jenis: 'rusak', jumlah: 2 }).ok);
assert(kirim(tAdmin, 'kas_tutup', { tanggal: D[0], modal_awal: 0, kas_hitung: 20000 + 12500 - 5000 }).ok);

console.log('Log audit tahan-ubah (rantai hash)');
cek('log yang utuh dinyatakan aman; setiap baris baru punya hash', () => {
  const v = verif(tOwner); assert(v.ok && v.aman, JSON.stringify(v)); assert.equal(v.tanpa_hash, 0); assert.equal(v.berhash, v.total); assert(v.total >= 8);
  assert(sheets.Audit.data.slice(1).filter((r) => r && r[0]).every((r) => /^[0-9a-f]{64}$/.test(r[6])));
});
cek('Kasir ditolak; Admin boleh memverifikasi', () => { assert.equal(verif(tKasir).galat, 'tidak_berhak'); assert(verif(tAdmin).aman); });
cek('MENGEDIT isi baris terdeteksi di baris yang diedit', () => {
  const cad = kloning(sheets.Audit.data), i = sheets.Audit.data.findIndex((r) => r && r[3] === 'login');
  sheets.Audit.data[i][5] = 'detail dipalsukan'; const v = verif(tOwner);
  assert.equal(v.aman, false); assert.deepEqual([v.rusak.baris, v.rusak.jenis, v.rusak.aksi], [i + 1, 'isi_atau_urutan_berubah', 'login']); sheets.Audit.data = cad;
});
cek('MENGHAPUS baris di tengah terdeteksi', () => {
  const cad = kloning(sheets.Audit.data), i = 4; sheets.Audit.data.splice(i, 1); const v = verif(tOwner);
  assert.equal(v.aman, false); assert(v.rusak && v.rusak.baris === i + 1, JSON.stringify(v.rusak)); sheets.Audit.data = cad;
});
cek('MENGHAPUS baris terakhir (ekor log) terdeteksi lewat posisi ujung rantai yang disimpan di luar Sheet', () => {
  const cad = kloning(sheets.Audit.data); sheets.Audit.data.pop(); const v = verif(tOwner);
  assert.equal(v.aman, false); assert.equal(v.ekor, 'tidak_cocok'); assert.equal(v.rusak, null); sheets.Audit.data = cad;
});
cek('MENYISIPKAN baris palsu terdeteksi', () => {
  const cad = kloning(sheets.Audit.data); sheets.Audit.data.splice(5, 0, ['2026-10-01 10:00:00', 'ucox', 'owner', 'login', 'ucox', '', 'a'.repeat(64)]); const v = verif(tOwner);
  assert.equal(v.aman, false); sheets.Audit.data = cad;
});
cek('PENYERANG yang menghitung ulang seluruh rantai TANPA kunci rahasia tetap tertangkap', () => {
  const cad = kloning(sheets.Audit.data), i = 6; sheets.Audit.data[i][5] = 'dipalsukan';
  let prev = i > 1 ? sheets.Audit.data[i - 1][6] : '';
  for (let k = i; k < sheets.Audit.data.length; k++) { const r = sheets.Audit.data[k]; if (!r || !r[0]) continue; prev = crypto.createHash('sha256').update(prev + '|' + r.slice(0, 6).join('\u241F')).digest('hex'); r[6] = prev; }
  const v = verif(tOwner); assert.equal(v.aman, false, 'rantai buatan penyerang harus ditolak'); sheets.Audit.data = cad;
});
cek('hash yang dikosongkan di tengah terdeteksi; baris lama (sebelum fitur ini) tanpa hash diabaikan', () => {
  const cad = kloning(sheets.Audit.data); sheets.Audit.data[5][6] = ''; let v = verif(tOwner); assert.equal(v.aman, false); assert.equal(v.rusak.jenis, 'hash_hilang'); sheets.Audit.data = cad;
  sheets.Audit.data.splice(1, 0, ['2026-09-01 08:00:00', 'lama', 'owner', 'login', 'x', '', ''], ['2026-09-01 08:01:00', 'lama', 'owner', 'logout', 'x', '', '']);
  v = verif(tOwner); assert(v.aman, JSON.stringify(v)); assert.equal(v.tanpa_hash, 2); sheets.Audit.data = cad;
});
cek('migrasi: Sheet Audit dari versi lama (tanpa kolom hash) otomatis mendapat header', () => {
  sheets.Audit.data[0][6] = ''; mock.evalKode("kolomSudahDicek_.audit = false"); assert(kirim(tOwner, 'audit_daftar', { limit: 5 }).ok); assert.equal(sheets.Audit.data[0][6], 'hash');
});

console.log('Daftar log: filter & halaman');
cek('filter pengguna, kegiatan, kata kunci; opsi dropdown', () => {
  const sem = kirim(tOwner, 'audit_daftar', { limit: 500 }); assert(sem.audit.length >= 8); assert(sem.opsi.pengguna.includes('admin1') && sem.opsi.aksi.includes('login'));
  const a = kirim(tOwner, 'audit_daftar', { limit: 500, username: 'admin1' }); assert(a.audit.length > 0 && a.audit.every((x) => x.username === 'admin1'));
  const k = kirim(tOwner, 'audit_daftar', { limit: 500, kegiatan: 'keuangan_catat' }); assert.equal(k.audit.length, 1); assert.equal(k.audit[0].aksi, 'keuangan_catat');
  const q = kirim(tOwner, 'audit_daftar', { limit: 500, q: 'LISTRIK' }); assert(q.audit.length >= 1 && q.audit.every((x) => /listrik/i.test(x.aksi + x.target + x.detail)));
  assert.equal(kirim(tOwner, 'audit_daftar', { kegiatan: 'tidak_ada' }).audit.length, 0);
});
cek('halaman: limit, ada_lagi, "sebelum" melanjutkan tanpa duplikat dan tanpa terlewat', () => {
  const semua = kirim(tOwner, 'audit_daftar', { limit: 500 }).audit, kumpul = []; let sebelum = 0, putaran = 0;
  while (putaran++ < 50) { const r = kirim(tOwner, 'audit_daftar', { limit: 4, sebelum }); kumpul.push(...r.audit); if (!r.ada_lagi) break; sebelum = r.berikut; }
  assert.deepEqual(kumpul.map((x) => x.baris), semua.map((x) => x.baris)); assert(putaran > 2); assert(semua.every((x, i) => i === 0 || x.baris < semua[i - 1].baris), 'terbaru dulu');
});
cek('filter tanggal memakai blok baris; Kasir ditolak', () => {
  assert(kirim(tOwner, 'audit_daftar', { dari: D[0], sampai: D[0], limit: 500 }).audit.length >= 8); assert.equal(kirim(tOwner, 'audit_daftar', { dari: '2026-12-01', sampai: '2026-12-31' }).audit.length, 0);
  assert.equal(kirim(tKasir, 'audit_daftar', {}).galat, 'tidak_berhak');
});

console.log('Pemeriksaan integritas data');
cek('data yang sehat: 0 pemeriksaan gagal', () => {
  const r = integ(tOwner); assert(r.ok); assert.equal(r.ringkas.gagal, 0, JSON.stringify(r.pemeriksaan.filter((x) => x.status === 'gagal'))); assert(r.pemeriksaan.length >= 13); assert(r.diperiksa.transaksi >= 2 && r.diperiksa.mutasi >= 5);
  assert.equal(integ(tKasir).galat, 'tidak_berhak');
});
const barisProd = (id) => sheets.Produk.data.find((r) => r && r[0] === id);
const kolT = (n) => ['no', 'waktu', 'tanggal', 'kasir', 'kasir_nama', 'jumlah_item', 'kotor', 'diskon_item', 'diskon_trx', 'total', 'pembulatan', 'tagihan', 'metode', 'bayar', 'kembali', 'status'].indexOf(n);
cek('stok yang diedit langsung di Sheet terdeteksi (buku mutasi tidak cocok)', () => {
  const r = barisProd(A), lama = r[6]; coba(() => { r[6] = lama + 5; }, () => { r[6] = lama; }, () => { const h = integ(tOwner); assert.equal(cekStatus(h, 'mutasi_vs_stok').status, 'gagal'); assert(/Produk A: buku mutasi \d+, stok di Sheet \d+/.test(cekStatus(h, 'mutasi_vs_stok').contoh[0])); });
});
cek('stok NEGATIF di Sheet terdeteksi (nilai mentah, bukan yang dipotong jadi 0)', () => {
  const r = barisProd(B), lama = r[6]; coba(() => { r[6] = -1; }, () => { r[6] = lama; }, () => { const h = integ(tOwner); assert.equal(cekStatus(h, 'stok_negatif').status, 'gagal'); assert(/Produk B: -1/.test(cekStatus(h, 'stok_negatif').contoh[0])); });
});
cek('total transaksi yang diubah di Sheet terdeteksi', () => {
  const r = sheets.Transaksi.data.find((x) => x && x[0] === T1.trx.no), lama = r[kolT('total')];
  coba(() => { r[kolT('total')] = lama + 1; }, () => { r[kolT('total')] = lama; }, () => { const h = integ(tOwner); assert.equal(cekStatus(h, 'transaksi_hitungan').status, 'gagal'); assert(cekStatus(h, 'transaksi_hitungan').contoh[0].startsWith(T1.trx.no)); });
});
cek('nomor transaksi ganda terdeteksi', () => { const r = sheets.Transaksi.data.find((x) => x && x[0] === T1.trx.no); coba(() => { sheets.Transaksi.data.push(r.slice()); }, () => { sheets.Transaksi.data.pop(); }, () => assert.equal(cekStatus(integ(tOwner), 'transaksi_ganda').status, 'gagal')); });
cek('mutasi penjualan yang dihapus terdeteksi (stok tidak berkurang tanpa jejak)', () => {
  const i = sheets.Mutasi.data.findIndex((r) => r && r[4] === 'penjualan' && r[10] === T2.trx.no); let cad;
  coba(() => { cad = sheets.Mutasi.data.splice(i, 1)[0]; }, () => { sheets.Mutasi.data.splice(i, 0, cad); }, () => { const h = integ(tOwner); assert.equal(cekStatus(h, 'penjualan_tanpa_mutasi').status, 'peringatan'); assert(cekStatus(h, 'penjualan_tanpa_mutasi').contoh[0].startsWith(T2.trx.no)); });
});
cek('hitungan tutup kas yang diubah terdeteksi', () => { const r = sheets.TutupKas.data[1], lama = r[10]; coba(() => { r[10] = lama + 100; }, () => { r[10] = lama; }, () => assert.equal(cekStatus(integ(tOwner), 'tutup_kas_hitungan').status, 'gagal')); });
cek('barcode ganda, kategori yatim, harga di bawah modal terdeteksi', () => {
  const a = barisProd(A), b = barisProd(B), bc = b[8], kat = a[2], jual = a[5];
  coba(() => { b[8] = a[8]; a[2] = 'tidak-ada'; a[5] = 100; }, () => { b[8] = bc; a[2] = kat; a[5] = jual; }, () => { const h = integ(tOwner); assert.equal(cekStatus(h, 'produk_ganda').status, 'gagal'); assert.equal(cekStatus(h, 'kategori_yatim').status, 'gagal'); assert.equal(cekStatus(h, 'harga_di_bawah_modal').status, 'peringatan'); });
});
cek('pemalsuan log audit ikut dilaporkan sebagai pemeriksaan gagal', () => {
  const cad = kloning(sheets.Audit.data); coba(() => { sheets.Audit.data[3][5] = 'palsu'; }, () => { sheets.Audit.data = cad; }, () => { const h = integ(tOwner); assert.equal(cekStatus(h, 'audit_rantai').status, 'gagal'); assert(/baris 4/.test(cekStatus(h, 'audit_rantai').contoh[0])); });
});
cek('setelah semua dipulihkan: kembali 0 gagal', () => { assert.equal(integ(tOwner).ringkas.gagal, 0); assert(verif(tOwner).aman); });

console.log('Kunci pembukuan');
cek('catatan diskon besar oleh Admin/Owner masuk Audit; kasir dalam batas tidak', () => {
  trx(tKasir, { items: [{ produk_id: A, qty: 1 }], diskon_trx: { jenis: 'persen', nilai: 10 }, bayar: 20000 });
  assert(!kirim(tOwner, 'audit_daftar', { kegiatan: 'diskon_besar' }).audit.length);
  const r = trx(tAdmin, { items: [{ produk_id: A, qty: 2 }], diskon_trx: { jenis: 'persen', nilai: 50 }, bayar: 20000 }); assert(r.ok, r.galat);
  const a = kirim(tOwner, 'audit_daftar', { kegiatan: 'diskon_besar' }).audit; assert.equal(a.length, 1); assert(/50% .* melebihi batas kasir 10%/.test(a[0].detail), a[0].detail); assert.equal(a[0].username, 'admin1');
});
setJam(D[1] + 'T09:00:00Z'); tOwner = login('ucox', 'rahasia1'); tAdmin = login('admin1', 'adminBaru1'); tKasir = login('kasir1', 'kasirBaru1');
cek('hanya Owner yang mengunci; tanggal hari ini/masa depan/rusak ditolak', () => {
  assert.equal(kirim(tAdmin, 'kunci_atur', { sampai: D[0] }).galat, 'tidak_berhak'); assert.equal(kirim(tKasir, 'kunci_atur', { sampai: D[0] }).galat, 'tidak_berhak');
  ['2026-10-02', '2026-10-09', 'kemarin', '2026-02-30'].forEach((x) => assert.equal(kirim(tOwner, 'kunci_atur', { sampai: x }).galat, 'kunci_tanggal_tidak_valid', x));
});
cek('Owner mengunci sampai hari 1; status & respons memuat kunci; tercatat di Audit', () => {
  const r = kirim(tOwner, 'kunci_atur', { sampai: D[0] }); assert(r.ok); assert.equal(r.kunci_sampai, D[0]);
  assert.equal(kirim(tAdmin, 'kunci_status').kunci_sampai, D[0]); assert.equal(kirim(tAdmin, 'kas_hitung', { tanggal: D[0] }).kunci_sampai, D[0]); assert.equal(kirim(tAdmin, 'keuangan_daftar', { dari: D[0], sampai: D[0] }).kunci_sampai, D[0]);
  assert(kirim(tOwner, 'audit_daftar', { kegiatan: 'kunci_pembukuan' }).audit.length === 1);
});
cek('hari 1 TERKUNCI: batal transaksi, catat/ubah/batal catatan kas, dan tutup kas ditolak', () => {
  const dilarang = (r) => { assert.equal(r.galat, 'hari_terkunci', JSON.stringify(r)); assert.equal(r.kunci, D[0]); };
  dilarang(kirim(tAdmin, 'transaksi_batal', { no: T1.trx.no, alasan: 'coba batal' }));
  dilarang(kirim(tAdmin, 'keuangan_catat', { entri: { jenis: 'pengeluaran', kategori: 'sewa', jumlah: 1000, tanggal: D[0], metode: 'tunai' } }));
  dilarang(kirim(tAdmin, 'keuangan_catat', { entri: { id: idE1, jenis: 'pengeluaran', kategori: 'listrik_air', jumlah: 9999, tanggal: D[1], metode: 'tunai' } }));
  dilarang(kirim(tAdmin, 'keuangan_batal', { id: idE1, alasan: 'coba batal' }));
  dilarang(kirim(tAdmin, 'kas_tutup', { tanggal: D[0], modal_awal: 0, kas_hitung: 1 }));
  assert.equal(sheets.Transaksi.data.find((r) => r && r[0] === T1.trx.no)[kolT('status')], 'selesai');
});
cek('hari 2 (belum terkunci) tetap berjalan normal; laporan hari terkunci tetap bisa dibaca', () => {
  assert(trx(tKasir, { items: [{ produk_id: B, qty: 1 }], bayar: 2500 }).ok); assert(kirim(tAdmin, 'keuangan_catat', { entri: { jenis: 'pengeluaran', kategori: 'sewa', jumlah: 1000, tanggal: D[1], metode: 'tunai' } }).ok);
  assert(kirim(tAdmin, 'laporan_keuangan', { dari: D[0], sampai: D[0] }).ok);
});
cek('membuka/mengurangi kunci wajib beralasan, tercatat; menghapus kunci', () => {
  assert.equal(kirim(tOwner, 'kunci_atur', { sampai: '' }).galat, 'alasan_buka_kunci_wajib');
  const r = kirim(tOwner, 'kunci_atur', { sampai: '', alasan: 'koreksi salah catat' }); assert(r.ok); assert.equal(r.kunci_sampai, '');
  assert(kirim(tAdmin, 'keuangan_batal', { id: idE1, alasan: 'sekarang boleh' }).ok);
  const a = kirim(tOwner, 'audit_daftar', { kegiatan: 'kunci_dibuka' }).audit; assert.equal(a.length, 1); assert(/koreksi salah catat/.test(a[0].detail));
  assert(kirim(tOwner, 'kunci_atur', { sampai: D[0] }).ok);
});
setJam(D[2] + 'T09:00:00Z'); tOwner = login('ucox', 'rahasia1'); tAdmin = login('admin1', 'adminBaru1');
cek('status kunci: hari yang ada penjualan tetapi belum ditutup kasnya (hari 2) diingatkan', () => {
  const r = kirim(tAdmin, 'kunci_status'); assert.deepEqual(r.belum_ditutup, [D[1]]); assert.equal(r.kemarin, D[1]);
});

console.log('Kunci transaksi bersamaan (LockService)');
cek('bila kunci tidak bisa didapat: panel dan halaman toko dijawab "sibuk, coba lagi", tidak ada yang tertulis', () => {
  const nT = sheets.Transaksi.data.length, nM = sheets.Mutasi.data.length; mock.setKunciGagal(true);
  const a = trx(tAdmin, { items: [{ produk_id: B, qty: 1 }], bayar: 2500 }), b = post({ kunci: 'KunciRahasia123', ops: [{ opId: 'lk-1', aksi: 'jual', item: [{ id: B, qty: 1 }] }] }), c = post({ aksi: 'login', username: 'ucox', sandi: 'rahasia1' });
  mock.setKunciGagal(false); assert.equal(a.galat, 'sibuk_coba_lagi'); assert.equal(b.galat, 'sibuk_coba_lagi'); assert.equal(c.galat, 'sibuk_coba_lagi');
  assert.equal(sheets.Transaksi.data.length, nT); assert.equal(sheets.Mutasi.data.length, nM);
  assert(trx(tAdmin, { items: [{ produk_id: B, qty: 1 }], bayar: 2500 }).ok, 'setelah kunci tersedia, berjalan normal');
});

console.log('Pembersihan masukan & pembatasan laju');
cek('karakter kontrol dibuang dari semua teks', () => {
  const r = kirim(tOwner, 'produk_simpan', { produk: { nama: 'Gula\u0000\u0007 Pasir\u001f', kategori: 'beras', satuan: 'kg', harga_beli: 1, harga_jual: 2, stok: 0 } }); assert(r.ok, r.galat);
  assert.equal(r.produk.find((x) => x.id === r.id).nama, 'Gula Pasir');
});
cek('masukan terlalu besar / terlalu dalam / terlalu banyak ditolak', () => {
  assert.equal(kirim(tOwner, 'produk_simpan', { produk: { nama: 'x'.repeat(2001) } }).galat, 'permintaan_tidak_valid');
  assert.equal(kirim(tOwner, 'masuk_simpan', { masuk: { items: Array.from({ length: 501 }, () => ({})) } }).galat, 'permintaan_tidak_valid');
  assert.equal(kirim(tOwner, 'dashboard', { a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } }).galat, 'permintaan_tidak_valid');
  const banyak = {}; for (let i = 0; i < 101; i++) banyak['k' + i] = 1; assert.equal(kirim(tOwner, 'dashboard', { x: banyak }).galat, 'permintaan_tidak_valid');
  assert.equal(kirim(tOwner, 'gambar_unggah', { data: 'A'.repeat(700001) }).galat, 'gambar_terlalu_besar', 'unggah gambar boleh lebih panjang, ditolak oleh aturannya sendiri');
});
cek('kunci berbahaya (__proto__) dibuang; tidak ada pencemaran prototipe', () => {
  const r = JSON.parse(mock.ctx.doPost({ postData: { contents: '{"aksi":"dashboard","token":"' + tOwner + '","__proto__":{"terkena":1},"constructor":{"x":1}}' } }).isi);
  assert(r.ok); assert.equal({}.terkena, undefined);
});
cek('pembatasan laju per pengguna per menit (dan menyala kembali di menit berikutnya)', () => {
  props.BATAS_PERMINTAAN_MENIT = '5'; setJam(D[2] + 'T12:00:10Z');
  const hasil = Array.from({ length: 7 }, () => kirim(tAdmin, 'sesi')).map((r) => r.galat || 'ok');
  assert.deepEqual(hasil, ['ok', 'ok', 'ok', 'ok', 'ok', 'terlalu_cepat', 'terlalu_cepat']);
  assert.equal(kirim(tOwner, 'sesi').ok, true, 'pengguna lain tidak ikut dibatasi');
  setJam(D[2] + 'T12:01:20Z'); assert.equal(kirim(tAdmin, 'sesi').ok, true, 'menit baru');
  props.BATAS_PERMINTAAN_MENIT = '1000000';
});

console.log('Kebijakan sandi');
cek('sandi lemah, serupa username, dan seragam ditolak di semua jalur', () => {
  ['123456', 'password', 'QWERTY', 'aaaaaa', '111111'].forEach((x) => { assert.equal(kirim(tOwner, 'pengguna_simpan', { pengguna: { nama: 'Uji Satu', username: 'ujisatu', peran: 'kasir', sandi: x } }).galat, 'sandi_lemah', x); });
  assert.equal(kirim(tOwner, 'pengguna_simpan', { pengguna: { nama: 'Uji Satu', username: 'ujisatu', peran: 'kasir', sandi: 'ujisatu' } }).galat, 'sandi_sama_username');
  const u = kirim(tOwner, 'pengguna_simpan', { pengguna: { nama: 'Uji Dua', username: 'ujidua', peran: 'kasir', sandi: 'sandiKuat9' } }); assert(u.ok);
  const id = u.pengguna.find((x) => x.username === 'ujidua').id;
  assert.equal(kirim(tOwner, 'pengguna_reset_sandi', { id, sandi: '123456' }).galat, 'sandi_lemah'); assert.equal(kirim(tOwner, 'pengguna_reset_sandi', { id, sandi: 'ujidua' }).galat, 'sandi_sama_username');
  assert.equal(kirim(tAdmin, 'ganti_sandi', { lama: 'adminBaru1', baru: 'admin1' }).galat, 'sandi_sama_username'); assert.equal(kirim(tOwner, 'ganti_sandi', { lama: 'rahasia1', baru: 'password1' }).galat, 'sandi_lemah'); assert.equal(kirim(tOwner, 'ganti_sandi', { lama: 'rahasia1', baru: 'ucox' }).galat, 'sandi_pendek');
});

console.log('Sesi aktif');
cek('daftar sesi per pengguna; Admin/Kasir ditolak', () => {
  tKasir = login('kasir1', 'kasirBaru1'); const k2 = login('kasir1', 'kasirBaru1'); const r = kirim(tOwner, 'sesi_daftar'); assert(r.ok);
  const kas = r.pengguna.find((x) => x.username === 'kasir1'); assert(kas.sesi >= 2, JSON.stringify(kas)); assert(r.pengguna.find((x) => x.username === 'ucox').sesi >= 1);
  assert.equal(kirim(tAdmin, 'sesi_daftar').galat, 'tidak_berhak'); assert.equal(kirim(tKasir, 'sesi_cabut', { id: 'x' }).galat, 'tidak_berhak'); void k2;
});
cek('mencabut sesi: semua perangkat pengguna itu keluar; akun sendiri mempertahankan sesi yang sedang dipakai', () => {
  const idK = kirim(tOwner, 'sesi_daftar').pengguna.find((x) => x.username === 'kasir1').id, tK2 = login('kasir1', 'kasirBaru1');
  const r = kirim(tOwner, 'sesi_cabut', { id: idK }); assert.equal(r.pengguna.find((x) => x.username === 'kasir1').sesi, 0);
  assert.equal(kirim(tKasir, 'sesi').galat, 'sesi_habis'); assert.equal(kirim(tK2, 'sesi').galat, 'sesi_habis');
  const tO2 = login('ucox', 'rahasia1'), idO = kirim(tOwner, 'sesi_daftar').pengguna.find((x) => x.username === 'ucox').id;
  kirim(tOwner, 'sesi_cabut', { id: idO }); assert.equal(kirim(tO2, 'sesi').galat, 'sesi_habis', 'perangkat lain keluar'); assert.equal(kirim(tOwner, 'sesi').ok, true, 'sesi yang dipakai tetap');
  assert(kirim(tOwner, 'audit_daftar', { kegiatan: 'sesi_cabut' }).audit.length >= 2); assert.equal(kirim(tOwner, 'sesi_cabut', { id: 'U-GAIB' }).galat, 'pengguna_tidak_ada');
  tKasir = login('kasir1', 'kasirBaru1');
});

console.log('Cadangan (backup)');
cek('awal: belum ada cadangan, pemicu harian mati; hanya Owner', () => {
  const r = kirim(tOwner, 'cadangan_daftar'); assert(r.ok); assert.deepEqual([r.cadangan.length, r.otomatis, r.terakhir], [0, false, '']);
  assert.equal(kirim(tAdmin, 'cadangan_daftar').galat, 'tidak_berhak'); assert.equal(kirim(tAdmin, 'cadangan_buat').galat, 'tidak_berhak');
});
cek('cadangan manual: salinan Spreadsheet tersimpan di folder sendiri, tercatat di Audit & Beranda', () => {
  setJam(D[3] + 'T01:00:00Z'); tOwner = login('ucox', 'rahasia1'); const r = kirim(tOwner, 'cadangan_buat');
  assert(r.ok, r.galat); assert(/^Cadangan Warung Ucox 2026-10-04 0100 \(manual\)$/.test(r.nama), r.nama); assert(/^https:\/\/drive\.google\.com\/file\/d\/COPY\d+$/.test(r.url));
  const f = mock.berkas[r.id]; assert(f && f.folder && !f.trashed); assert.notEqual(r.id, 'SS1', 'yang disalin, bukan aslinya');
  const d = kirim(tOwner, 'cadangan_daftar'); assert.equal(d.cadangan.length, 1); assert.equal(d.terakhir, '2026-10-04 01:00:00'); assert.equal(kirim(tOwner, 'dashboard').cadangan_terakhir, '2026-10-04 01:00:00');
  assert.equal(kirim(tOwner, 'audit_daftar', { kegiatan: 'cadangan_buat' }).audit.length, 1);
});
cek('pangkas: hanya 30 cadangan terbaru disimpan; berkas lain di folder yang sama TIDAK dibuang; berkas asli aman', () => {
  const idFolder = props.FOLDER_CADANGAN; mock.berkas.CATATAN = { id: 'CATATAN', name: 'Catatan penting pemilik', created: 1, size: 100, trashed: false, folder: idFolder };
  const dasar = new Date(D[3] + 'T01:00:00Z').getTime();
  for (let i = 1; i <= 33; i++) { setJam(new Date(dasar + i * 60000).toISOString()); const r = kirim(tOwner, 'cadangan_buat'); assert(r.ok, r.galat); }
  const salinan = Object.values(mock.berkas).filter((f) => /^Cadangan Warung Ucox/.test(f.name)), hidup = salinan.filter((f) => !f.trashed);
  assert.equal(hidup.length, 30); assert.equal(salinan.length - hidup.length, 4); assert.equal(mock.berkas.CATATAN.trashed, false); assert.equal(mock.berkas.SS1.trashed, false);
  const d = kirim(tOwner, 'cadangan_daftar'); assert.equal(d.cadangan.length, 30); assert(d.cadangan[0].waktu > d.cadangan.at(-1).waktu, 'terbaru dulu');
  assert(!d.cadangan.some((x) => /0100 \(manual\)/.test(x.nama)), 'yang tertua sudah dibuang');
});
cek('cadangan harian otomatis: pasang (tidak ganda), jalan oleh "sistem", lepas', () => {
  mock.jalankan('pasangCadanganHarian'); mock.jalankan('pasangCadanganHarian'); assert.equal(mock.pemicu.length, 1); assert.equal(kirim(tOwner, 'cadangan_daftar').otomatis, true);
  setJam(D[3] + 'T03:00:00Z'); const sebelum = Object.keys(mock.berkas).length; mock.jalankan('cadanganOtomatis'); assert.equal(Object.keys(mock.berkas).length, sebelum + 1);
  const a = kirim(tOwner, 'audit_daftar', { kegiatan: 'cadangan_otomatis' }).audit; assert.equal(a.length, 1); assert.equal(a[0].username, 'sistem'); assert(/\(otomatis\)/.test(a[0].target));
  mock.jalankan('lepasCadanganHarian'); assert.equal(mock.pemicu.length, 0); assert.equal(kirim(tOwner, 'cadangan_daftar').otomatis, false);
});
cek('cadangan otomatis tidak menyalin di tengah penulisan (kunci sibuk) dan kegagalan Drive dilaporkan, bukan diam-diam', () => {
  const sebelum = Object.keys(mock.berkas).length; mock.setKunciGagal(true); mock.jalankan('cadanganOtomatis'); mock.setKunciGagal(false); assert.equal(Object.keys(mock.berkas).length, sebelum);
  const asli = mock.ctx.DriveApp.getFileById; mock.ctx.DriveApp.getFileById = () => { throw new Error('izin Drive ditolak'); };
  assert.equal(kirim(tOwner, 'cadangan_buat').galat, 'drive_belum_diizinkan'); mock.jalankan('cadanganOtomatis'); mock.ctx.DriveApp.getFileById = asli;
  const g = kirim(tOwner, 'audit_daftar', { kegiatan: 'cadangan_gagal' }).audit; assert.equal(g.length, 1); assert(/izin Drive ditolak/.test(g[0].detail));
});
cek('pemulihan: setelah log diganti dari cadangan, rantai dibangun ulang secara sah dan tercatat; penulisan berikutnya tetap tervalidasi', () => {
  const cad = kloning(sheets.Audit.data); sheets.Audit.data[4][5] = 'isi dari cadangan lama'; assert.equal(verif(tOwner).aman, false);
  const n = mock.ctx.bangunRantaiAudit_(); assert(n >= 20, n); const v = verif(tOwner); assert(v.aman, JSON.stringify(v)); assert.equal(v.berhash, v.total);
  const a = kirim(tOwner, 'audit_daftar', { kegiatan: 'rantai_dibangun_ulang' }).audit; assert.equal(a.length, 1); assert.equal(a[0].username, 'editor-sheet'); assert(/tidak lagi terdeteksi/.test(a[0].detail));
  assert(kirim(tOwner, 'sesi').ok); kirim(tOwner, 'kunci_atur', { sampai: '', alasan: 'uji setelah bangun ulang' }); assert(verif(tOwner).aman, 'baris baru setelah bangun ulang tetap valid'); void cad;
});
cek('rantai audit tetap utuh setelah semua kegiatan (termasuk entri oleh "sistem")', () => { const v = verif(tOwner); assert(v.aman, JSON.stringify(v)); assert.equal(integ(tOwner).ringkas.gagal, 0); });
console.log(`\n${ok} pengujian keamanan lolos${process.exitCode ? ' (ADA YANG GAGAL)' : ''}`);
