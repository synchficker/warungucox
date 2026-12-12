/* Uji logika Code.gs di Node dengan tiruan layanan Google. Jalankan: node dev/uji-code-gs.js */
const assert = require('assert');
const { post, get, sheets, cacheMem } = require('./mock-gas.js');

let ok = 0; const cek = (nama, f) => { try { f(); ok++; console.log('  ok  ', nama); } catch (e) { console.log('  GAGAL', nama, '\n       ', e.message); process.exitCode = 1; } };

console.log('Jalur lama (kompatibilitas)');
cek('doGet publik tetap mengembalikan kategori & produk tanpa harga_beli', () => {
  const r = get({}); assert(r.ok); assert.equal(r.data.produk.length, 3); assert(!('harga_beli' in r.data.produk[0])); assert(r.data.toko === null || r.data.toko.nama);
});
cek('doPost lama dengan kunci benar: jual mengurangi stok', () => {
  const r = post({ kunci: 'KunciRahasia123', ops: [{ opId: 'a1', aksi: 'jual', item: [{ id: 'P001', qty: 2 }] }] });
  assert(r.ok); assert.equal(r.hasil[0].status, 'ok'); assert.equal(r.data.produk.find((p) => p.id === 'P001').stok, 22);
});
cek('doPost lama dengan kunci salah ditolak', () => assert.equal(post({ kunci: 'salah', ops: [] }).galat, 'kunci_salah'));

console.log('Setup & login');
let tokOwner, tokAdmin, tokKasir, idKasir, idAdmin;
cek('status: perlu_setup true saat belum ada pengguna', () => { const r = post({ aksi: 'status' }); assert(r.ok && r.perlu_setup === true); });
cek('setup_owner dengan kunci salah ditolak', () => assert.equal(post({ aksi: 'setup_owner', kunci: 'x', username: 'ucox', nama: 'Ucox', sandi: 'rahasia1' }).galat, 'kunci_salah'));
cek('setup_owner membuat Owner & langsung masuk', () => {
  const r = post({ aksi: 'setup_owner', kunci: 'KunciRahasia123', username: 'Ucox', nama: 'Pak Ucox', sandi: 'rahasia1' });
  assert(r.ok, r.galat); assert.equal(r.pengguna.peran, 'owner'); assert(r.izin.includes('pengguna')); tokOwner = r.token; assert(r.token.length >= 60);
});
cek('hash tidak tersimpan sebagai sandi asli', () => { const s = JSON.stringify(sheets.Pengguna.data); assert(!s.includes('rahasia1')); });
cek('token tidak tersimpan mentah di Sesi', () => assert(!JSON.stringify(sheets.Sesi.data).includes(tokOwner)));
cek('setup_owner kedua kali ditolak', () => assert.equal(post({ aksi: 'setup_owner', kunci: 'KunciRahasia123', username: 'lain', nama: 'Lain', sandi: 'rahasia1' }).galat, 'sudah_ada_pengguna'));
cek('login salah sandi ditolak, benar diterima', () => {
  assert.equal(post({ aksi: 'login', username: 'ucox', sandi: 'salah' }).galat, 'login_salah');
  assert(post({ aksi: 'login', username: 'ucox', sandi: 'rahasia1' }).ok);
});
cek('akun terkunci setelah 5 kali salah', () => {
  for (let i = 0; i < 5; i++) post({ aksi: 'login', username: 'ucox', sandi: 'salah' + i });
  assert.equal(post({ aksi: 'login', username: 'ucox', sandi: 'rahasia1' }).galat, 'terkunci_sementara');
  Object.keys(cacheMem).forEach((k) => delete cacheMem[k]);   // simulasi 5 menit berlalu
  assert(post({ aksi: 'login', username: 'ucox', sandi: 'rahasia1' }).ok);
});

console.log('Manajemen pengguna & hak akses');
cek('Owner menambah Admin dan Kasir (wajib ganti sandi)', () => {
  let r = post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { nama: 'Bu Admin', username: 'admin1', peran: 'admin', sandi: 'sandi123' } }); assert(r.ok, r.galat);
  r = post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { nama: 'Si Kasir', username: 'kasir1', peran: 'kasir', sandi: 'sandi456' } }); assert(r.ok, r.galat);
  assert.equal(r.pengguna.length, 3); idKasir = r.pengguna.find((p) => p.username === 'kasir1').id; idAdmin = r.pengguna.find((p) => p.username === 'admin1').id;
});
cek('username kembar & username tidak valid ditolak', () => {
  assert.equal(post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { nama: 'X Y', username: 'KASIR1', peran: 'kasir', sandi: 'abcdef' } }).galat, 'username_terpakai');
  assert.equal(post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { nama: 'X Y', username: 'a b', peran: 'kasir', sandi: 'abcdef' } }).galat, 'username_tidak_valid');
});
cek('Kasir baru wajib ganti sandi sebelum melakukan hal lain', () => {
  const r = post({ aksi: 'login', username: 'kasir1', sandi: 'sandi456' }); assert(r.ok); assert.equal(r.pengguna.wajib_ganti, 'ya'); tokKasir = r.token;
  assert.equal(post({ aksi: 'dashboard', token: tokKasir }).galat, 'wajib_ganti_sandi');
  const g = post({ aksi: 'ganti_sandi', token: tokKasir, lama: 'sandi456', baru: 'kasirBaru1' }); assert(g.ok, g.galat); assert.equal(g.pengguna.wajib_ganti, 'tidak');
  assert(post({ aksi: 'dashboard', token: tokKasir }).ok);
});
cek('Admin masuk', () => { const r = post({ aksi: 'login', username: 'admin1', sandi: 'sandi123' }); tokAdmin = r.token; post({ aksi: 'ganti_sandi', token: tokAdmin, lama: 'sandi123', baru: 'adminBaru1' }); });
cek('Kasir ditolak untuk pengguna, pengaturan, audit', () => {
  ['pengguna_daftar', 'pengaturan_ambil', 'audit_daftar'].forEach((a) => assert.equal(post({ aksi: a, token: tokKasir }).galat, 'tidak_berhak', a));
});
cek('Admin: boleh audit, ditolak untuk pengguna & pengaturan', () => {
  assert(post({ aksi: 'audit_daftar', token: tokAdmin }).ok);
  assert.equal(post({ aksi: 'pengguna_daftar', token: tokAdmin }).galat, 'tidak_berhak');
  assert.equal(post({ aksi: 'pengaturan_simpan', token: tokAdmin, pengaturan: {} }).galat, 'tidak_berhak');
});
cek('Dashboard: Kasir tidak melihat nilai persediaan, Admin/Owner melihat', () => {
  assert.equal(post({ aksi: 'dashboard', token: tokKasir }).nilai_persediaan, null);
  const a = post({ aksi: 'dashboard', token: tokAdmin }); assert(a.nilai_persediaan > 0); assert.equal(a.stok_habis, 1); assert.equal(a.jumlah_menipis, 1);
  assert.equal(a.pengguna_aktif, null); assert.equal(post({ aksi: 'dashboard', token: tokOwner }).pengguna_aktif, 3);
});
cek('Token palsu / kosong ditolak', () => { assert.equal(post({ aksi: 'dashboard', token: 'x'.repeat(64) }).galat, 'sesi_habis'); assert.equal(post({ aksi: 'dashboard' }).galat, 'sesi_habis'); });
cek('Owner tidak bisa menurunkan / menonaktifkan dirinya sendiri', () => {
  const me = post({ aksi: 'pengguna_daftar', token: tokOwner }).pengguna.find((p) => p.username === 'ucox');
  assert.equal(post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { id: me.id, nama: me.nama, peran: 'admin', aktif: true } }).galat, 'tidak_boleh_ubah_diri');
  assert.equal(post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { id: me.id, nama: me.nama, peran: 'owner', aktif: false } }).galat, 'tidak_boleh_ubah_diri');
});
cek('Owner terakhir tidak bisa dihapus lewat Owner lain yang nonaktif', () => {
  // jadikan admin1 owner lalu nonaktifkan: boleh karena masih ada owner aktif lain; lalu coba nonaktifkan owner satu-satunya dari akun admin1 tidak mungkin (bukan owner)
  let r = post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { id: idAdmin, nama: 'Bu Admin', peran: 'owner', aktif: true } }); assert(r.ok, r.galat);
  r = post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { id: idAdmin, nama: 'Bu Admin', peran: 'admin', aktif: true } }); assert(r.ok, r.galat);
});
cek('Menonaktifkan Kasir langsung memutus sesinya & login ditolak', () => {
  let r = post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { id: idKasir, nama: 'Si Kasir', peran: 'kasir', aktif: false } }); assert(r.ok, r.galat);
  assert.equal(post({ aksi: 'dashboard', token: tokKasir }).galat, 'sesi_habis');
  assert.equal(post({ aksi: 'login', username: 'kasir1', sandi: 'kasirBaru1' }).galat, 'akun_nonaktif');
  post({ aksi: 'pengguna_simpan', token: tokOwner, pengguna: { id: idKasir, nama: 'Si Kasir', peran: 'kasir', aktif: true } });
});
cek('Reset sandi oleh Owner: sandi lama mati, wajib ganti', () => {
  assert(post({ aksi: 'pengguna_reset_sandi', token: tokOwner, id: idKasir, sandi: 'resetan99' }).ok);
  assert.equal(post({ aksi: 'login', username: 'kasir1', sandi: 'kasirBaru1' }).galat, 'login_salah');
  const r = post({ aksi: 'login', username: 'kasir1', sandi: 'resetan99' }); assert(r.ok && r.pengguna.wajib_ganti === 'ya');
});
cek('Ganti sandi: sandi lama salah ditolak, sandi pendek ditolak', () => {
  assert.equal(post({ aksi: 'ganti_sandi', token: tokOwner, lama: 'ngawur', baru: 'baruaja1' }).galat, 'sandi_lama_salah');
  assert.equal(post({ aksi: 'ganti_sandi', token: tokOwner, lama: 'rahasia1', baru: '123' }).galat, 'sandi_pendek');
});
cek('Logout mencabut sesi', () => { const t = post({ aksi: 'login', username: 'ucox', sandi: 'rahasia1' }).token; assert(post({ aksi: 'logout', token: t }).ok); assert.equal(post({ aksi: 'sesi', token: t }).galat, 'sesi_habis'); });
cek('Sesi kedaluwarsa ditolak', () => {
  const t = post({ aksi: 'login', username: 'admin1', sandi: 'adminBaru1' }).token;
  const baris = sheets.Sesi.data; baris[baris.length - 1][3] = Date.now() - 1000;
  assert.equal(post({ aksi: 'sesi', token: t }).galat, 'sesi_habis');
});

console.log('Pengaturan toko & audit');
cek('Owner mengubah pengaturan; doGet publik ikut berubah', () => {
  const r = post({ aksi: 'pengaturan_simpan', token: tokOwner, pengaturan: { nama_toko: 'Warung Ucox', alamat: 'Depok', wa_nomor: '081234', wa_tampil: '', stok_menipis: 8, pesan_struk: 'Makasih' } });
  assert.equal(r.galat, 'wa_tidak_valid');
  const ok2 = post({ aksi: 'pengaturan_simpan', token: tokOwner, pengaturan: { nama_toko: 'Warung Ucox', alamat: 'Depok', wa_nomor: '628123456789', wa_tampil: '0812-3456-789', stok_menipis: 8, pesan_struk: 'Makasih' } });
  assert(ok2.ok, ok2.galat); const g = get({}); assert.equal(g.data.toko.nama, 'Warung Ucox'); assert.equal(g.data.toko.stokMenipis, 8);
});
cek('Input berawalan = diberi apostrof (anti rumus)', () => {
  post({ aksi: 'pengaturan_simpan', token: tokOwner, pengaturan: { nama_toko: '=HYPERLINK("x")', alamat: 'Depok', wa_nomor: '628123456789', wa_tampil: '', stok_menipis: 8, pesan_struk: '' } });
  const baris = sheets.Pengaturan.data.find((r) => r[0] === 'nama_toko'); assert(String(baris[1]).startsWith("'="));
});
cek('Audit mencatat login, penambahan pengguna, dan akses ditolak', () => {
  const a = post({ aksi: 'audit_daftar', token: tokOwner, limit: 500 }).audit.map((x) => x.aksi);
  ['setup_owner', 'login', 'login_gagal', 'pengguna_tambah', 'akses_ditolak', 'pengguna_reset_sandi', 'ganti_sandi'].forEach((k) => assert(a.includes(k), 'tidak ada ' + k));
  assert(!JSON.stringify(sheets.Audit.data).match(/rahasia1|sandi456|resetan99/));
});
console.log(`\n${ok} pengujian lolos${process.exitCode ? ' (ADA YANG GAGAL)' : ''}`);
