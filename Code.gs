/**
 * Toko Sembako si Ucox | Code.gs
 * Versi: Tahap 1 (Autentikasi & Peran) - berbasis versi FINAL FIX 01 Nov 2026
 * Jalur lama (halaman toko + kunci sinkron) tetap utuh. Jalur multi-user ada di bagian MODUL 1 di bawah.
 */

const TAB = { kategori: 'Kategori', produk: 'Produk', supplier: 'Supplier', log: '_Log' };

const KOLOM = {
  kategori: ['id', 'nama', 'ikon'],
  produk: ['id', 'nama', 'kategori', 'satuan', 'harga_beli', 'harga_jual', 'stok', 'gambar', 'barcode'],
  supplier: ['id', 'nama', 'kontak', 'telepon', 'kota', 'kategori', 'termin_hari']
};

const KOLOM_TEKS = {
  kategori: ['id', 'nama', 'ikon'],
  produk: ['id', 'nama', 'kategori', 'satuan', 'gambar', 'barcode'],
  supplier: ['id', 'nama', 'kontak', 'telepon', 'kota', 'kategori']
};

const KOLOM_ANGKA_PRODUK = ['harga_beli', 'harga_jual', 'stok'];

/* ================= MENU ================= */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Warung Ucox')
    .addItem('Cek data', 'cekData')
    .addItem('Siapkan tabel (rapikan format)', 'siapkanTabel')
    .addSeparator()
    .addItem('Atur kunci sinkron', 'aturKunci')
    .addSeparator()
    .addItem('Siapkan tabel multi-user', 'siapkanMultiUser')
    .addItem('Reset kata sandi akun (darurat)', 'resetSandiDarurat')
    .addToUi();
}

function aturKunci() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Atur kunci sinkron','Ketik kunci baru (minimal 10 karakter, campur huruf dan angka).', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const k = r.getResponseText().trim();
  if (k.length < 10) { ui.alert('Kunci terlalu pendek. Minimal 10 karakter.'); return; }
  PropertiesService.getScriptProperties().setProperty('KUNCI', k);
  ui.alert('Kunci tersimpan! Masukkan kunci yang sama di website: Kelola > Isi kunci');
}

function siapkanTabel() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(KOLOM).forEach((nama) => {
    const sh = ss.getSheetByName(TAB[nama]);
    if (!sh) throw new Error('Tab "' + TAB[nama] + '" tidak ditemukan.');
    const peta = petaKolom_(sh);
    KOLOM[nama].forEach((k) => { if (!(k in peta)) throw new Error('Tab "' + TAB[nama] + '" kehilangan kolom "' + k + '".'); });
    const baris = Math.max(sh.getMaxRows() - 1, 1);
    KOLOM_TEKS[nama].forEach((k) => sh.getRange(2, peta[k] + 1, baris, 1).setNumberFormat('@'));
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#DCEBF5');
  });
  siapkanLog_();
  SpreadsheetApp.getUi().alert('Selesai. Format kolom sudah dirapikan.');
}

function cekData() {
  const masalah = periksa_();
  SpreadsheetApp.getUi().alert(masalah.length ? 'Ditemukan ' + masalah.length + ' masalah:\n\n' + masalah.slice(0,25).join('\n') : 'Data aman. Tidak ada masalah.');
}

/* ================= API - INI YANG DIPERBAIKI ================= */
function keluar_(obj) {
  // FIX: paksa lowercase di level paling atas biar app.js tidak bingung
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doOptions(e) {
  // WAJIB ADA biar POST dari D:/ tidak diblok Chrome
  return keluar_({});
}

function doGet(e) {
  const aksi = (e && e.parameter && e.parameter.aksi) || 'publik';
  if (aksi === 'ping') return keluar_({ ok: true });
  if (aksi !== 'publik') return keluar_({ ok: false, galat: 'aksi_tidak_dikenal' });
  try {
    // PAKSA KUNCI LOWERCASE: ini yang bikin screenshot kamu jadi "Kategori" besar kemarin
    const raw = ambilData_(false);
    const dataFix = {
      kategori: raw.kategori,
      produk: raw.produk,
      toko: tokoPublik_()
    };
    return keluar_({ ok: true, waktu: new Date().toISOString(), data: dataFix });
  } catch (err) {
    return keluar_({ ok: false, galat: String(err.message || err) });
  }
}

function doPost(e) {
  let isi;
  try { isi = JSON.parse(e.postData.contents); } catch (err) { return keluar_({ ok: false, galat: 'permintaan_rusak' }); }
  if (isi && isi.aksi) return keluar_(apiBaru_(isi));   // jalur baru multi-user (panel.html)
  const cek = cekKunci_(isi.kunci);
  if (cek) return keluar_({ ok: false, galat: cek });

  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return keluar_({ ok: false, galat: 'sibuk_coba_lagi' }); }
  try {
    const hasil = (isi.ops || []).slice(0, 100).map(jalankanOp_);
    const raw = ambilData_(true);
    const dataFix = {
      kategori: raw.kategori,
      produk: raw.produk,
      supplier: raw.supplier,
      toko: tokoPublik_()
    };
    return keluar_({ ok: true, waktu: new Date().toISOString(), hasil: hasil, data: dataFix });
  } catch (err) {
    return keluar_({ ok: false, galat: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function cekKunci_(kirim) {
  const cache = CacheService.getScriptCache();
  const gagal = Number(cache.get('gagal') || 0);
  if (gagal >= 10) return 'terkunci_sementara';
  const asli = PropertiesService.getScriptProperties().getProperty('KUNCI');
  if (!asli) return 'kunci_belum_diatur';
  if (typeof kirim !== 'string' || kirim !== asli) {
    cache.put('gagal', String(gagal + 1), 600);
    return 'kunci_salah';
  }
  cache.remove('gagal');
  return '';
}

/* ================= BACA / TULIS ================= */
function petaKolom_(sh) {
  const kepala = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
  const peta = {};
  kepala.forEach((h, i) => { const k = String(h).trim().toLowerCase(); if (k) peta[k] = i; });
  return peta;
}

function bacaTab_(nama) {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB[nama]);
  if (!sh) throw new Error('Tab "' + TAB[nama] + '" tidak ditemukan');
  const peta = petaKolom_(sh);
  KOLOM[nama].forEach((k) => { if (!(k in peta)) throw new Error('Tab "' + TAB[nama] + '" kehilangan kolom "' + k + '"'); });
  const n = sh.getLastRow() - 1;
  const nilai = n > 0 ? sh.getRange(2, 1, n, sh.getLastColumn()).getValues() : [];
  const baris = [];
  nilai.forEach((r, i) => {
    const o = { _baris: i + 2 };
    KOLOM[nama].forEach((k) => { o[k] = r[peta[k]]; });
    if (String(o.id).trim() !== '') baris.push(o);
  });
  return { sh: sh, peta: peta, baris: baris };
}

const teks_ = (v) => (v === null || v === undefined ? '' : String(v).trim());
const angka_ = (v) => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(0, n) : 0; };
const daftar_ = (v) => teks_(v).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

function ambilData_(penuh) {
  const kategori = bacaTab_('kategori').baris.map((r) => ({
    id: teks_(r.id).toLowerCase(), nama: teks_(r.nama), ikon: teks_(r.ikon) || 'package'
  }));
  const produk = bacaTab_('produk').baris.map((r) => {
    const p = {
      id: teks_(r.id), nama: teks_(r.nama), kategori: teks_(r.kategori).toLowerCase(), satuan: teks_(r.satuan),
      harga_beli: angka_(r.harga_beli), harga_jual: angka_(r.harga_jual), stok: angka_(r.stok),
      gambar: teks_(r.gambar), barcode: teks_(r.barcode)
    };
    if (!penuh) delete p.harga_beli;
    return p;
  });
  const data = { kategori: kategori, produk: produk };
  if (penuh) {
    data.supplier = bacaTab_('supplier').baris.map((r) => ({
      id: teks_(r.id), nama: teks_(r.nama), kontak: teks_(r.kontak), telepon: teks_(r.telepon), kota: teks_(r.kota),
      kategori: daftar_(r.kategori), termin_hari: angka_(r.termin_hari)
    }));
  }
  return data;
}

function siapkanLog_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(TAB.log);
  if (!sh) {
    sh = ss.insertSheet(TAB.log);
    sh.getRange(1, 1, 1, 6).setValues([['waktu', 'op_id', 'aksi', 'produk', 'perubahan', 'catatan']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('B:B').setNumberFormat('@');
  }
  return sh;
}

function opSudahDiproses_(logSh, opId) {
  const n = logSh.getLastRow() - 1;
  if (n < 1) return false;
  const awal = Math.max(2, logSh.getLastRow() - 999);
  return logSh.getRange(awal, 2, logSh.getLastRow() - awal + 1, 1).getValues().some((r) => String(r[0]) === opId);
}

function jalankanOp_(op) {
  const opId = teks_(op && op.opId);
  if (!opId) return { opId: '', status: 'galat', pesan: 'op_id_kosong' };
  const logSh = siapkanLog_();
  if (opSudahDiproses_(logSh, opId)) return { opId: opId, status: 'sudah' };
  const t = bacaTab_('produk');
  const idx = {}; t.baris.forEach((r) => { idx[teks_(r.id)] = r; });
  const sekarang = new Date();
  const catatan = [];
  const kolomKe = (k) => t.peta[k] + 1;

  if (op.aksi === 'jual') {
    (op.item || []).forEach((i) => {
      const r = idx[teks_(i.id)];
      const qty = angka_(i.qty);
      if (!r || !qty) { catatan.push('lewati ' + teks_(i.id)); return; }
      const lama = angka_(r.stok);
      const baru = Math.max(0, lama - qty);
      if (lama - qty < 0) catatan.push(teks_(r.nama) + ': stok kurang ' + (qty - lama));
      t.sh.getRange(r._baris, kolomKe('stok')).setValue(baru);
      logSh.appendRow([sekarang, opId, 'jual', teks_(r.id) + ' ' + teks_(r.nama), 'stok ' + lama + ' -> ' + baru + ' (-' + qty + ')', '']);
    });
    return { opId: opId, status: 'ok', catatan: catatan };
  }

  if (op.aksi === 'ubah') {
    const r = idx[teks_(op.id)];
    if (!r) return { opId: opId, status: 'galat', pesan: 'produk_tidak_ada' };
    const ubah = [];
    KOLOM_ANGKA_PRODUK.forEach((k) => {
      if (op.set && k in op.set) {
        const lama = angka_(r[k]); const baru = angka_(op.set[k]);
        t.sh.getRange(r._baris, kolomKe(k)).setValue(baru);
        ubah.push(k + ' ' + lama + ' -> ' + baru);
      }
    });
    if (ubah.length) logSh.appendRow([sekarang, opId, 'ubah', teks_(r.id) + ' ' + teks_(r.nama), ubah.join('; '), '']);
    return { opId: opId, status: 'ok', catatan: [] };
  }
  return { opId: opId, status: 'galat', pesan: 'aksi_tidak_dikenal' };
}

function periksa_() {
  const m = [];
  const kat = bacaTab_('kategori').baris;
  const idKat = {};
  kat.forEach((r) => {
    const id = teks_(r.id).toLowerCase();
    if (idKat[id]) m.push('Kategori baris ' + r._baris + ': ID "' + id + '" kembar');
    idKat[id] = r._baris;
    if (!teks_(r.nama)) m.push('Kategori baris ' + r._baris + ': nama kosong');
  });
  const prod = bacaTab_('produk').baris;
  const idProd = {}; const barcode = {};
  prod.forEach((r) => {
    const id = teks_(r.id);
    if (idProd[id]) m.push('Produk baris ' + r._baris + ': ID "' + id + '" kembar');
    idProd[id] = r._baris;
    if (!idKat[teks_(r.kategori).toLowerCase()]) m.push('Produk baris ' + r._baris + ': kategori "' + teks_(r.kategori) + '" tidak ada');
    const b = teks_(r.barcode);
    if (b) {
      if (barcode[b]) m.push('Produk baris ' + r._baris + ': barcode ' + b + ' kembar');
      barcode[b] = r._baris;
    }
    KOLOM_ANGKA_PRODUK.forEach((k) => {
      if (isNaN(Number(r[k])) || Number(r[k]) < 0) m.push('Produk baris ' + r._baris + ': ' + k + ' harus angka >=0');
    });
    if (Number(r.harga_jual) < Number(r.harga_beli)) m.push('Produk baris ' + r._baris + ': harga jual < beli (rugi)');
  });
  return m;
}

/* =====================================================================
 * MODUL 1: AUTENTIKASI & MANAJEMEN PERAN (multi-user)
 * Jalur lama (kunci sinkron untuk halaman toko) tetap berjalan.
 * Jalur baru: POST { aksi, token, ... } dari panel.html.
 * ===================================================================== */
const TAB_BARU = { pengguna: 'Pengguna', sesi: 'Sesi', pengaturan: 'Pengaturan', audit: 'Audit' };
const KOLOM_BARU = {
  pengguna: ['id', 'username', 'nama', 'peran', 'hash', 'garam', 'aktif', 'dibuat', 'login_terakhir', 'wajib_ganti'],
  sesi: ['token_hash', 'user_id', 'dibuat', 'kedaluwarsa'],
  pengaturan: ['kunci', 'nilai'],
  audit: ['waktu', 'username', 'peran', 'aksi', 'target', 'detail']
};
const KOLOM_TEKS_BARU = {
  pengguna: ['id', 'username', 'nama', 'peran', 'hash', 'garam', 'aktif', 'dibuat', 'login_terakhir', 'wajib_ganti'],
  sesi: ['token_hash', 'user_id'],
  pengaturan: ['kunci', 'nilai'],
  audit: ['waktu', 'username', 'peran', 'aksi', 'target', 'detail']
};

const PERAN = ['owner', 'admin', 'kasir'];
// Matriks hak akses. Setiap aksi API memeriksa salah satu kunci di sini.
const IZIN = {
  dashboard: ['owner', 'admin', 'kasir'],
  produk: ['owner', 'admin'],
  kategori_supplier: ['owner', 'admin'],
  pos: ['owner', 'admin', 'kasir'],
  barang_masuk: ['owner', 'admin'],
  penyesuaian_stok: ['owner', 'admin'],
  laporan: ['owner', 'admin'],
  pengeluaran: ['owner', 'admin'],
  pengguna: ['owner'],
  pengaturan: ['owner'],
  audit: ['owner', 'admin']
};
const SESI_JAM = 12;          // sesi berlaku sekian jam sejak aktivitas terakhir
const HASH_ULANG = 600;       // jumlah putaran SHA-256 untuk kata sandi
const BATAS_GAGAL = 5;        // salah sandi berturut-turut per akun
const BATAS_GAGAL_GLOBAL = 40;
const KUNCI_LOGIN_DETIK = 300;
const ZONA = 'Asia/Jakarta';
const PENGATURAN_AWAL = {
  nama_toko: 'Toko Sembako si Ucox',
  alamat: 'Jl. Curug Raya Gg. Rukun 2 No. 6, Curug, Bojongsari, Kota Depok',
  wa_nomor: '628989921788',
  wa_tampil: '0898-9921-788',
  stok_menipis: '10',
  pesan_struk: 'Terima kasih sudah belanja!'
};

/* ---------- Tabel ---------- */
function tabBaru_(k) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(TAB_BARU[k]);
  if (!sh) {
    sh = ss.insertSheet(TAB_BARU[k]);
    const kol = KOLOM_BARU[k];
    sh.getRange(1, 1, 1, kol.length).setValues([kol]).setFontWeight('bold').setBackground('#DCEBF5');
    sh.setFrozenRows(1);
    KOLOM_TEKS_BARU[k].forEach((n) => sh.getRange(1, kol.indexOf(n) + 1, sh.getMaxRows(), 1).setNumberFormat('@'));
    if (k === 'pengaturan') Object.keys(PENGATURAN_AWAL).forEach((n) => sh.appendRow([n, PENGATURAN_AWAL[n]]));
  }
  return sh;
}

function bacaBaru_(k) {
  const sh = tabBaru_(k);
  const kol = KOLOM_BARU[k];
  const n = sh.getLastRow() - 1;
  const nilai = n > 0 ? sh.getRange(2, 1, n, kol.length).getValues() : [];
  const baris = [];
  nilai.forEach((r, i) => {
    const o = { _baris: i + 2 };
    kol.forEach((c, j) => { o[c] = r[j]; });
    if (teks_(o[kol[0]]) !== '') baris.push(o);
  });
  return { sh: sh, kol: kol, baris: baris };
}

function tulisBaris_(t, o) {   // tulis satu baris utuh (pakai o._baris)
  t.sh.getRange(o._baris, 1, 1, t.kol.length).setValues([t.kol.map((c) => (o[c] === undefined ? '' : o[c]))]);
}

/* ---------- Utilitas ---------- */
const waktu_ = () => Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH:mm:ss');
const aman_ = (v) => { const s = teks_(v); return /^[=+\-@]/.test(s) ? "'" + s : s; };   // cegah rumus dari input pengguna

function hex_(bytes) { return bytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join(''); }
function sha_(s) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function garam_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 16); }
function hashSandi_(sandi, garam) {
  let h = sandi + ':' + garam;
  for (let i = 0; i < HASH_ULANG; i++) h = sha_(h + garam);
  return h;
}
function sama_(a, b) {   // perbandingan waktu-tetap
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function idBaru_(awalan) { return awalan + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); }

function audit_(u, aksi, target, detail) {
  tabBaru_('audit').appendRow([waktu_(), u ? u.username : '-', u ? u.peran : '-', aman_(aksi), aman_(target), aman_(detail)]);
}

/* ---------- Pengaturan toko ---------- */
function ambilPengaturan_(buat) {
  const hasil = {};
  Object.keys(PENGATURAN_AWAL).forEach((k) => { hasil[k] = PENGATURAN_AWAL[k]; });
  const sh = buat ? tabBaru_('pengaturan') : SpreadsheetApp.getActive().getSheetByName(TAB_BARU.pengaturan);
  if (!sh || sh.getLastRow() < 2) return hasil;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach((r) => {
    const k = teks_(r[0]);
    if (k in PENGATURAN_AWAL && teks_(r[1]) !== '') hasil[k] = teks_(r[1]);
  });
  return hasil;
}

function tokoPublik_() {   // dibaca halaman toko; tidak boleh melempar galat
  try {
    const p = ambilPengaturan_(false);
    return { nama: p.nama_toko, alamat: p.alamat, waNumber: p.wa_nomor, waTampil: p.wa_tampil, stokMenipis: angka_(p.stok_menipis) };
  } catch (err) { return null; }
}

/* ---------- Sesi ---------- */
function infoPengguna_(r) {
  return { id: teks_(r.id), username: teks_(r.username), nama: teks_(r.nama), peran: teks_(r.peran), wajib_ganti: teks_(r.wajib_ganti) === 'ya' ? 'ya' : 'tidak' };
}

function infoSesi_(user) {
  const izin = Object.keys(IZIN).filter((k) => IZIN[k].indexOf(user.peran) >= 0);
  return { pengguna: user, izin: izin, toko: ambilPengaturan_(false) };
}

function buatSesi_(user) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sh = tabBaru_('sesi');
  const sekarang = Date.now();
  bersihSesi_(sekarang);
  sh.appendRow([sha_(token), user.id, sekarang, sekarang + SESI_JAM * 3600000]);
  return token;
}

function bersihSesi_(sekarang) {
  const t = bacaBaru_('sesi');
  t.baris.slice().reverse().forEach((r) => { if (Number(r.kedaluwarsa) < sekarang) t.sh.deleteRow(r._baris); });
}

function cabutSesiUser_(userId, kecualiHash) {
  const t = bacaBaru_('sesi');
  t.baris.slice().reverse().forEach((r) => {
    if (teks_(r.user_id) === teks_(userId) && teks_(r.token_hash) !== (kecualiHash || '')) t.sh.deleteRow(r._baris);
  });
}

function cariSesi_(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  const h = sha_(token);
  const sekarang = Date.now();
  const ts = bacaBaru_('sesi');
  const s = ts.baris.filter((r) => sama_(teks_(r.token_hash), h))[0];
  if (!s || Number(s.kedaluwarsa) < sekarang) return null;
  const tp = bacaBaru_('pengguna');
  const u = tp.baris.filter((r) => teks_(r.id) === teks_(s.user_id))[0];
  if (!u || teks_(u.aktif) !== 'ya' || PERAN.indexOf(teks_(u.peran)) < 0) return null;
  if (Number(s.kedaluwarsa) - sekarang < (SESI_JAM - 1) * 3600000) {   // perpanjang paling sering sekali per jam
    ts.sh.getRange(s._baris, 4).setValue(sekarang + SESI_JAM * 3600000);
  }
  return { hash: h, user: infoPengguna_(u), baris: u };
}

/* ---------- Validasi ---------- */
const USERNAME_OK = /^[a-z0-9._-]{3,20}$/;
function cekSandi_(s) {
  s = String(s === undefined || s === null ? '' : s);
  if (s.length < 6) return 'sandi_pendek';
  if (s.length > 64) return 'sandi_panjang';
  return '';
}
function cekNama_(n) { n = teks_(n); return n.length >= 2 && n.length <= 40 ? '' : 'nama_tidak_valid'; }

/* ---------- Aksi tanpa sesi ---------- */
function aksiStatus_() {
  return { ok: true, perlu_setup: bacaBaru_('pengguna').baris.length === 0, toko: ambilPengaturan_(true) };
}

function aksiSetupOwner_(p) {
  const cek = cekKunci_(p.kunci);
  if (cek) return { ok: false, galat: cek };
  const t = bacaBaru_('pengguna');
  if (t.baris.length) return { ok: false, galat: 'sudah_ada_pengguna' };
  const uname = teks_(p.username).toLowerCase();
  if (!USERNAME_OK.test(uname)) return { ok: false, galat: 'username_tidak_valid' };
  const gn = cekNama_(p.nama); if (gn) return { ok: false, galat: gn };
  const gs = cekSandi_(p.sandi); if (gs) return { ok: false, galat: gs };
  const g = garam_();
  const o = { id: idBaru_('U'), username: uname, nama: teks_(p.nama), peran: 'owner', hash: hashSandi_(String(p.sandi), g), garam: g,
              aktif: 'ya', dibuat: waktu_(), login_terakhir: waktu_(), wajib_ganti: 'tidak' };
  t.sh.appendRow(t.kol.map((c) => o[c]));
  const u = infoPengguna_(o);
  audit_(u, 'setup_owner', uname, 'Akun Owner pertama dibuat');
  return Object.assign({ ok: true, token: buatSesi_(u) }, infoSesi_(u));
}

function aksiLogin_(p) {
  const uname = teks_(p.username).toLowerCase();
  const sandi = String(p.sandi === undefined || p.sandi === null ? '' : p.sandi);
  const cache = CacheService.getScriptCache();
  const kk = 'gagal_' + uname.slice(0, 30);
  if (Number(cache.get('gagal_semua') || 0) >= BATAS_GAGAL_GLOBAL) return { ok: false, galat: 'terkunci_sementara' };
  if (Number(cache.get(kk) || 0) >= BATAS_GAGAL) return { ok: false, galat: 'terkunci_sementara' };
  const t = bacaBaru_('pengguna');
  const u = USERNAME_OK.test(uname) ? t.baris.filter((r) => teks_(r.username).toLowerCase() === uname)[0] : null;
  const h = hashSandi_(sandi.slice(0, 64), u ? teks_(u.garam) : 'xxxxxxxxxxxxxxxx');   // selalu hitung agar waktu respons seragam
  if (!u || !sama_(h, teks_(u.hash))) {
    cache.put(kk, String(Number(cache.get(kk) || 0) + 1), KUNCI_LOGIN_DETIK);
    cache.put('gagal_semua', String(Number(cache.get('gagal_semua') || 0) + 1), KUNCI_LOGIN_DETIK * 2);
    audit_(null, 'login_gagal', uname.slice(0, 30), '');
    return { ok: false, galat: 'login_salah' };
  }
  if (teks_(u.aktif) !== 'ya') { audit_(infoPengguna_(u), 'login_ditolak', uname, 'akun nonaktif'); return { ok: false, galat: 'akun_nonaktif' }; }
  cache.remove(kk);
  u.login_terakhir = waktu_();
  tulisBaris_(t, u);
  const user = infoPengguna_(u);
  audit_(user, 'login', uname, '');
  return Object.assign({ ok: true, token: buatSesi_(user) }, infoSesi_(user));
}

/* ---------- Aksi dengan sesi ---------- */
function aksiSesi_(s) { return Object.assign({ ok: true }, infoSesi_(s.user)); }

function aksiLogout_(s) {   // keluar hanya mencabut sesi perangkat ini; perangkat lain tetap masuk
  const t = bacaBaru_('sesi');
  t.baris.slice().reverse().forEach((r) => { if (teks_(r.token_hash) === s.hash) t.sh.deleteRow(r._baris); });
  audit_(s.user, 'logout', s.user.username, '');
  return { ok: true };
}

function aksiGantiSandi_(s, p) {
  const t = bacaBaru_('pengguna');
  const u = t.baris.filter((r) => teks_(r.id) === s.user.id)[0];
  if (!sama_(hashSandi_(String(p.lama || '').slice(0, 64), teks_(u.garam)), teks_(u.hash))) return { ok: false, galat: 'sandi_lama_salah' };
  const g = cekSandi_(p.baru); if (g) return { ok: false, galat: g };
  if (String(p.baru) === String(p.lama)) return { ok: false, galat: 'sandi_sama' };
  const garam = garam_();
  u.garam = garam; u.hash = hashSandi_(String(p.baru), garam); u.wajib_ganti = 'tidak';
  tulisBaris_(t, u);
  cabutSesiUser_(s.user.id, s.hash);   // perangkat lain harus masuk ulang
  audit_(s.user, 'ganti_sandi', s.user.username, '');
  const baru = infoPengguna_(u);
  return Object.assign({ ok: true }, infoSesi_(baru));
}

function aksiPenggunaDaftar_() {
  const t = bacaBaru_('pengguna');
  return { ok: true, pengguna: t.baris.map((r) => Object.assign(infoPengguna_(r), { aktif: teks_(r.aktif) === 'ya', dibuat: teks_(r.dibuat), login_terakhir: teks_(r.login_terakhir) })) };
}

function jumlahOwnerAktif_(t, kecualiId) {
  return t.baris.filter((r) => teks_(r.peran) === 'owner' && teks_(r.aktif) === 'ya' && teks_(r.id) !== kecualiId).length;
}

function aksiPenggunaSimpan_(s, p) {
  const d = p.pengguna || {};
  const t = bacaBaru_('pengguna');
  const gn = cekNama_(d.nama); if (gn) return { ok: false, galat: gn };
  if (PERAN.indexOf(d.peran) < 0) return { ok: false, galat: 'peran_tidak_valid' };
  const aktif = d.aktif === false || d.aktif === 'tidak' ? 'tidak' : 'ya';

  if (!d.id) {   // tambah pengguna baru
    const uname = teks_(d.username).toLowerCase();
    if (!USERNAME_OK.test(uname)) return { ok: false, galat: 'username_tidak_valid' };
    if (t.baris.some((r) => teks_(r.username).toLowerCase() === uname)) return { ok: false, galat: 'username_terpakai' };
    const gs = cekSandi_(d.sandi); if (gs) return { ok: false, galat: gs };
    const g = garam_();
    const o = { id: idBaru_('U'), username: uname, nama: teks_(d.nama), peran: d.peran, hash: hashSandi_(String(d.sandi), g), garam: g,
                aktif: aktif, dibuat: waktu_(), login_terakhir: '', wajib_ganti: 'ya' };   // wajib ganti sandi saat masuk pertama
    t.sh.appendRow(t.kol.map((c) => o[c]));
    audit_(s.user, 'pengguna_tambah', uname, 'peran ' + d.peran);
    return aksiPenggunaDaftar_();
  }

  const u = t.baris.filter((r) => teks_(r.id) === teks_(d.id))[0];
  if (!u) return { ok: false, galat: 'pengguna_tidak_ada' };
  const ubah = [];
  if (teks_(u.id) === s.user.id && (d.peran !== teks_(u.peran) || aktif !== teks_(u.aktif))) return { ok: false, galat: 'tidak_boleh_ubah_diri' };
  if (teks_(u.peran) === 'owner' && (d.peran !== 'owner' || aktif !== 'ya') && jumlahOwnerAktif_(t, teks_(u.id)) < 1) return { ok: false, galat: 'owner_terakhir' };
  if (teks_(u.nama) !== teks_(d.nama)) ubah.push('nama');
  if (teks_(u.peran) !== d.peran) ubah.push('peran ' + teks_(u.peran) + ' -> ' + d.peran);
  if (teks_(u.aktif) !== aktif) ubah.push('aktif ' + teks_(u.aktif) + ' -> ' + aktif);
  const cabut = teks_(u.peran) !== d.peran || teks_(u.aktif) !== aktif;
  u.nama = teks_(d.nama); u.peran = d.peran; u.aktif = aktif;
  tulisBaris_(t, u);
  if (cabut) cabutSesiUser_(u.id, '');
  if (ubah.length) audit_(s.user, 'pengguna_ubah', teks_(u.username), ubah.join('; '));
  return aksiPenggunaDaftar_();
}

function aksiPenggunaResetSandi_(s, p) {
  const t = bacaBaru_('pengguna');
  const u = t.baris.filter((r) => teks_(r.id) === teks_(p.id))[0];
  if (!u) return { ok: false, galat: 'pengguna_tidak_ada' };
  if (teks_(u.id) === s.user.id) return { ok: false, galat: 'pakai_ganti_sandi' };
  const g = cekSandi_(p.sandi); if (g) return { ok: false, galat: g };
  const garam = garam_();
  u.garam = garam; u.hash = hashSandi_(String(p.sandi), garam); u.wajib_ganti = 'ya';
  tulisBaris_(t, u);
  cabutSesiUser_(u.id, '');
  audit_(s.user, 'pengguna_reset_sandi', teks_(u.username), '');
  return { ok: true };
}

function aksiPengaturanAmbil_() { return { ok: true, pengaturan: ambilPengaturan_(true) }; }

function aksiPengaturanSimpan_(s, p) {
  const d = p.pengaturan || {};
  const baru = {};
  const nama = teks_(d.nama_toko); if (nama.length < 2 || nama.length > 60) return { ok: false, galat: 'nama_toko_tidak_valid' };
  baru.nama_toko = nama;
  baru.alamat = teks_(d.alamat).slice(0, 200);
  const wa = teks_(d.wa_nomor).replace(/\D/g, ''); if (!/^62\d{8,13}$/.test(wa)) return { ok: false, galat: 'wa_tidak_valid' };
  baru.wa_nomor = wa;
  baru.wa_tampil = teks_(d.wa_tampil).slice(0, 30);
  const sm = Number(d.stok_menipis); if (!isFinite(sm) || sm < 0 || sm > 9999) return { ok: false, galat: 'stok_menipis_tidak_valid' };
  baru.stok_menipis = String(Math.round(sm));
  baru.pesan_struk = teks_(d.pesan_struk).slice(0, 80);
  const lama = ambilPengaturan_(true);
  const sh = tabBaru_('pengaturan');
  const baris = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach((r, i) => { baris[teks_(r[0])] = i + 2; });
  const ubah = [];
  Object.keys(baru).forEach((k) => {
    if (lama[k] === baru[k]) return;
    ubah.push(k);
    if (baris[k]) sh.getRange(baris[k], 2).setValue(aman_(baru[k])); else sh.appendRow([k, aman_(baru[k])]);
  });
  if (ubah.length) audit_(s.user, 'pengaturan_ubah', 'toko', ubah.join(', '));
  return { ok: true, pengaturan: ambilPengaturan_(true) };
}

function aksiAuditDaftar_(s, p) {
  const sh = tabBaru_('audit');
  const batas = Math.min(Math.max(angka_(p.limit) || 100, 1), 500);
  const n = sh.getLastRow() - 1;
  if (n < 1) return { ok: true, audit: [] };
  const awal = Math.max(2, sh.getLastRow() - batas + 1);
  const nilai = sh.getRange(awal, 1, sh.getLastRow() - awal + 1, 6).getValues().reverse();
  return { ok: true, audit: nilai.map((r) => ({ waktu: teks_(r[0]), username: teks_(r[1]), peran: teks_(r[2]), aksi: teks_(r[3]), target: teks_(r[4]), detail: teks_(r[5]) })) };
}

function aksiDashboard_(s) {
  const d = ambilData_(true);
  const batas = angka_(ambilPengaturan_(false).stok_menipis);
  const lihatModal = IZIN.laporan.indexOf(s.user.peran) >= 0;
  const menipis = d.produk.filter((p) => p.stok > 0 && p.stok <= batas).sort((a, b) => a.stok - b.stok);
  const out = {
    ok: true,
    jumlah_produk: d.produk.length,
    jumlah_kategori: d.kategori.length,
    stok_habis: d.produk.filter((p) => p.stok <= 0).length,
    jumlah_menipis: menipis.length,
    menipis: menipis.slice(0, 8).map((p) => ({ id: p.id, nama: p.nama, stok: p.stok, satuan: p.satuan })),
    nilai_persediaan: lihatModal ? d.produk.reduce((a, p) => a + p.stok * p.harga_beli, 0) : null,
    pengguna_aktif: null
  };
  if (s.user.peran === 'owner') out.pengguna_aktif = bacaBaru_('pengguna').baris.filter((r) => teks_(r.aktif) === 'ya').length;
  return out;
}

/* ---------- Pintu masuk API baru ---------- */
function apiBaru_(p) {
  const aksi = teks_(p.aksi);
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return { ok: false, galat: 'sibuk_coba_lagi' }; }
  try {
    if (aksi === 'status') return aksiStatus_();
    if (aksi === 'setup_owner') return aksiSetupOwner_(p);
    if (aksi === 'login') return aksiLogin_(p);
    const s = cariSesi_(p.token);
    if (!s) return { ok: false, galat: 'sesi_habis' };
    const h = HANDLER_[aksi];
    if (!h) return { ok: false, galat: 'aksi_tidak_dikenal' };
    if (h.izin && IZIN[h.izin].indexOf(s.user.peran) < 0) {
      audit_(s.user, 'akses_ditolak', aksi, '');
      return { ok: false, galat: 'tidak_berhak' };
    }
    if (s.user.wajib_ganti === 'ya' && ['sesi', 'logout', 'ganti_sandi'].indexOf(aksi) < 0) return { ok: false, galat: 'wajib_ganti_sandi' };
    return h.jalan(s, p);
  } catch (err) {
    return { ok: false, galat: 'galat_server: ' + String(err.message || err) };
  } finally {
    lock.releaseLock();
  }
}

const HANDLER_ = {
  sesi: { izin: '', jalan: (s) => aksiSesi_(s) },
  logout: { izin: '', jalan: (s) => aksiLogout_(s) },
  ganti_sandi: { izin: '', jalan: (s, p) => aksiGantiSandi_(s, p) },
  dashboard: { izin: 'dashboard', jalan: (s) => aksiDashboard_(s) },
  pengaturan_ambil: { izin: 'pengaturan', jalan: () => aksiPengaturanAmbil_() },
  pengaturan_simpan: { izin: 'pengaturan', jalan: (s, p) => aksiPengaturanSimpan_(s, p) },
  pengguna_daftar: { izin: 'pengguna', jalan: () => aksiPenggunaDaftar_() },
  pengguna_simpan: { izin: 'pengguna', jalan: (s, p) => aksiPenggunaSimpan_(s, p) },
  pengguna_reset_sandi: { izin: 'pengguna', jalan: (s, p) => aksiPenggunaResetSandi_(s, p) },
  audit_daftar: { izin: 'audit', jalan: (s, p) => aksiAuditDaftar_(s, p) }
};

/* ---------- Menu Google Sheets ---------- */
function siapkanMultiUser() {
  Object.keys(TAB_BARU).forEach((k) => tabBaru_(k));
  SpreadsheetApp.getUi().alert('Tab Pengguna, Sesi, Pengaturan, dan Audit sudah siap.\n\nLangkah berikutnya: buka panel.html di website, lalu buat akun Owner pertama memakai kunci sinkron.');
}

function resetSandiDarurat() {   // untuk Owner yang lupa kata sandi; hanya bisa dijalankan oleh editor Spreadsheet
  const ui = SpreadsheetApp.getUi();
  const a = ui.prompt('Reset kata sandi (darurat)', 'Username akun yang akan direset:', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const b = ui.prompt('Reset kata sandi (darurat)', 'Kata sandi baru (minimal 6 karakter). Pengguna wajib menggantinya saat masuk:', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  const uname = a.getResponseText().trim().toLowerCase();
  const sandi = b.getResponseText();
  if (cekSandi_(sandi)) { ui.alert('Kata sandi tidak valid (6 sampai 64 karakter).'); return; }
  const t = bacaBaru_('pengguna');
  const u = t.baris.filter((r) => teks_(r.username).toLowerCase() === uname)[0];
  if (!u) { ui.alert('Username tidak ditemukan.'); return; }
  const g = garam_();
  u.garam = g; u.hash = hashSandi_(sandi, g); u.wajib_ganti = 'ya'; u.aktif = 'ya';
  tulisBaris_(t, u);
  cabutSesiUser_(u.id, '');
  CacheService.getScriptCache().remove('gagal_' + uname.slice(0, 30));
  audit_({ username: 'editor-sheet', peran: 'sistem' }, 'reset_sandi_darurat', uname, '');
  ui.alert('Kata sandi untuk "' + uname + '" sudah direset.');
}
