/**
 * Toko Sembako si Ucox | Code.gs
 * Versi: Tahap 7 (lengkap: Autentikasi, Master Data, Inventaris, POS, Keuangan, Analitik, Audit & Keamanan) - berbasis versi FINAL FIX 01 Nov 2026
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
const KOLOM_OPSI = { produk: ['stok_min'] };   // kolom tambahan: boleh belum ada di Sheet (halaman toko tetap jalan)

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
    .addItem('Izinkan akses Drive (foto produk)', 'izinkanDrive')
    .addItem('Siapkan inventaris (tab Mutasi, stok minimum)', 'siapkanInventaris')
    .addSeparator()
    .addItem('Aktifkan cadangan harian otomatis', 'pasangCadanganHarian')
    .addItem('Matikan cadangan harian otomatis', 'lepasCadanganHarian')
    .addItem('Bangun ulang rantai audit (setelah pemulihan)', 'bangunUlangRantaiAudit')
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
    (KOLOM_OPSI[nama] || []).forEach((k) => { o[k] = k in peta ? r[peta[k]] : ''; });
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
      gambar: teks_(r.gambar), barcode: teks_(r.barcode),
      stok_min: teks_(r.stok_min) === '' ? null : angka_(r.stok_min)   // null = pakai batas stok menipis toko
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
      catatMutasiLama_(r, 'penjualan', lama, baru, opId, 'toko-online', lama - qty < 0 ? 'stok kurang ' + (qty - lama) : '');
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
        if (k === 'stok' && lama !== baru) catatMutasiLama_(r, 'koreksi_kelola', lama, baru, opId, 'kelola-lama', '');
      }
    });
    if (ubah.length) logSh.appendRow([sekarang, opId, 'ubah', teks_(r.id) + ' ' + teks_(r.nama), ubah.join('; '), '']);
    return { opId: opId, status: 'ok', catatan: [] };
  }
  return { opId: opId, status: 'galat', pesan: 'aksi_tidak_dikenal' };
}

function catatMutasiLama_(r, jenis, sebelum, sesudah, ref, pelaku, catatan) {   // jalur lama ikut tercatat; kegagalan mencatat tidak boleh menggagalkan penjualan
  try { catatMutasi_({ produk_id: teks_(r.id), nama: teks_(r.nama), jenis: jenis, jumlah: sesudah - sebelum, sebelum: sebelum, sesudah: sesudah, ref: ref, catatan: catatan, user: pelaku }); }
  catch (err) { Logger.log('mutasi lama gagal: ' + err); }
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
const TAB_BARU = { pengguna: 'Pengguna', sesi: 'Sesi', pengaturan: 'Pengaturan', audit: 'Audit', mutasi: 'Mutasi', transaksi: 'Transaksi', itemtransaksi: 'ItemTransaksi', keuangan: 'Keuangan', tutupkas: 'TutupKas' };
const KOLOM_BARU = {
  pengguna: ['id', 'username', 'nama', 'peran', 'hash', 'garam', 'aktif', 'dibuat', 'login_terakhir', 'wajib_ganti'],
  sesi: ['token_hash', 'user_id', 'dibuat', 'kedaluwarsa'],
  pengaturan: ['kunci', 'nilai'],
  audit: ['waktu', 'username', 'peran', 'aksi', 'target', 'detail', 'hash'],
  mutasi: ['id', 'waktu', 'produk_id', 'produk', 'jenis', 'jumlah', 'stok_sebelum', 'stok_sesudah', 'harga_beli', 'supplier_id', 'ref', 'catatan', 'user'],
  transaksi: ['no', 'waktu', 'tanggal', 'kasir', 'kasir_nama', 'jumlah_item', 'kotor', 'diskon_item', 'diskon_trx', 'total', 'pembulatan', 'tagihan', 'metode', 'bayar', 'kembali',
    'status', 'catatan', 'id_klien', 'item_awal', 'item_n', 'batal_oleh', 'batal_waktu', 'batal_alasan', 'sumber', 'ref_wa'],
  itemtransaksi: ['no', 'produk_id', 'produk', 'satuan', 'qty', 'harga', 'diskon', 'subtotal', 'harga_beli'],
  keuangan: ['id', 'tanggal', 'jenis', 'kategori', 'jumlah', 'metode', 'keterangan', 'oleh', 'waktu', 'status', 'diubah_oleh', 'diubah_waktu', 'batal_alasan'],
  tutupkas: ['id', 'tanggal', 'waktu', 'oleh', 'modal_awal', 'penjualan_tunai', 'pemasukan_tunai', 'pengeluaran_tunai', 'kas_seharusnya', 'kas_hitung', 'selisih', 'catatan']
};
const KOLOM_TEKS_BARU = {
  pengguna: ['id', 'username', 'nama', 'peran', 'hash', 'garam', 'aktif', 'dibuat', 'login_terakhir', 'wajib_ganti'],
  sesi: ['token_hash', 'user_id'],
  pengaturan: ['kunci', 'nilai'],
  audit: ['waktu', 'username', 'peran', 'aksi', 'target', 'detail', 'hash'],
  mutasi: ['id', 'waktu', 'produk_id', 'produk', 'jenis', 'supplier_id', 'ref', 'catatan', 'user'],
  transaksi: ['no', 'waktu', 'tanggal', 'kasir', 'kasir_nama', 'metode', 'status', 'catatan', 'id_klien', 'batal_oleh', 'batal_waktu', 'batal_alasan', 'sumber', 'ref_wa'],
  itemtransaksi: ['no', 'produk_id', 'produk', 'satuan'],
  keuangan: ['id', 'tanggal', 'jenis', 'kategori', 'metode', 'keterangan', 'oleh', 'waktu', 'status', 'diubah_oleh', 'diubah_waktu', 'batal_alasan'],
  tutupkas: ['id', 'tanggal', 'waktu', 'oleh', 'catatan']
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
  pesan_struk: 'Terima kasih sudah belanja!',
  diskon_maks_kasir: '10',   // persen dari harga kotor; di atas ini harus Admin/Owner
  jual_stok_kurang: 'tidak',   // 'ya' = kasir boleh menjual walau stok tercatat kurang (stok dikunci 0)
  pembulatan: '0',   // pembulatan ke atas untuk pembayaran tunai: 0, 100, 500, atau 1000
  lead_time_hari: '3',   // lama barang datang setelah dipesan (untuk saran restok)
  hari_cakupan: '7',   // pesan sampai stok cukup sekian hari penjualan di atas titik pesan ulang
  kunci_sampai: ''   // pembukuan terkunci sampai tanggal ini (diatur Owner lewat aksi kunci_atur, bukan lewat pengaturan biasa)
};

/* ---------- Tabel ---------- */
const kolomSudahDicek_ = {};   // pemeriksaan header cukup sekali per eksekusi
function tabBaru_(k) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(TAB_BARU[k]);
  const kol = KOLOM_BARU[k];
  if (!sh) {
    sh = ss.insertSheet(TAB_BARU[k]);
    sh.getRange(1, 1, 1, kol.length).setValues([kol]).setFontWeight('bold').setBackground('#DCEBF5');
    sh.setFrozenRows(1);
    KOLOM_TEKS_BARU[k].forEach((n) => sh.getRange(1, kol.indexOf(n) + 1, sh.getMaxRows(), 1).setNumberFormat('@'));
    if (k === 'pengaturan') Object.keys(PENGATURAN_AWAL).forEach((n) => sh.appendRow([n, PENGATURAN_AWAL[n]]));
    kolomSudahDicek_[k] = true;
  } else if (!kolomSudahDicek_[k]) {   // Sheet dibuat oleh versi lama: tambahkan header kolom baru di ujung kanan (data lama tidak disentuh)
    kolomSudahDicek_[k] = true;
    if (k !== 'pengaturan') {
      const h = sh.getRange(1, 1, 1, kol.length).getValues()[0];
      kol.forEach((n, i) => {
        if (teks_(h[i]) !== '') return;
        sh.getRange(1, i + 1).setValue(n).setFontWeight('bold').setBackground('#DCEBF5');
        if (KOLOM_TEKS_BARU[k].indexOf(n) >= 0) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      });
    }
  }
  return sh;
}

function runTeks_(k) {   // kolom bertipe teks yang berurutan dikelompokkan: satu panggilan format per kelompok
  const kol = KOLOM_BARU[k], idx = KOLOM_TEKS_BARU[k].map((c) => kol.indexOf(c)).sort((a, b) => a - b), runs = [];
  idx.forEach((i) => { const l = runs[runs.length - 1]; if (l && l[0] + l[1] === i) l[1]++; else runs.push([i, 1]); });
  return runs.map((r) => [r[0] + 1, r[1]]);
}
function tambahBarisBaru_(k, baris) {   // menulis blok baris; format teks dipasang dulu pada baris tujuan (tab tumbuh melewati 1000 baris awal)
  const sh = tabBaru_(k), n = sh.getLastRow() + 1, akhir = n + baris.length - 1;
  if (akhir > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), Math.max(500, akhir - sh.getMaxRows()));
  runTeks_(k).forEach((r) => sh.getRange(n, r[0], baris.length, r[1]).setNumberFormat('@'));
  sh.getRange(n, 1, baris.length, KOLOM_BARU[k].length).setValues(baris);
  return n;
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

function audit_(u, aksi, target, detail) {   // setiap baris dirantai dengan hash berkunci rahasia (lihat MODUL 7)
  const b = [waktu_(), u ? u.username : '-', u ? u.peran : '-', aksi, teks_(target), teks_(detail)];
  const k = kepalaAudit_(), h = hashAudit_(k.hash, b);
  tambahBarisBaru_('audit', [b.concat([h])]);
  PropertiesService.getScriptProperties().setProperty('AUDIT_HEAD', JSON.stringify({ n: k.n + 1, hash: h }));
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
const SANDI_LEMAH = ['123456', '1234567', '12345678', '123456789', '1234567890', '654321', '111111', '000000', '123123', 'password', 'password1', 'qwerty', 'qwerty123', 'abcdef', 'abc123', 'admin123', 'passw0rd'];
function cekSandi_(s, username) {
  s = String(s === undefined || s === null ? '' : s);
  if (s.length < 6) return 'sandi_pendek';
  if (s.length > 64) return 'sandi_panjang';
  if (SANDI_LEMAH.indexOf(s.toLowerCase()) >= 0 || /^(.)\1+$/.test(s)) return 'sandi_lemah';
  if (username && s.toLowerCase() === String(username).toLowerCase()) return 'sandi_sama_username';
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
  const gs = cekSandi_(p.sandi, uname); if (gs) return { ok: false, galat: gs };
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
  const g = cekSandi_(p.baru, s.user.username); if (g) return { ok: false, galat: g };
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
    const gs = cekSandi_(d.sandi, uname); if (gs) return { ok: false, galat: gs };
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
  const g = cekSandi_(p.sandi, teks_(u.username)); if (g) return { ok: false, galat: g };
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
  if (d.diskon_maks_kasir !== undefined) { const v = Number(d.diskon_maks_kasir); if (!Number.isInteger(v) || v < 0 || v > 100) return gal_('diskon_maks_tidak_valid'); baru.diskon_maks_kasir = String(v); }
  if (d.jual_stok_kurang !== undefined) baru.jual_stok_kurang = d.jual_stok_kurang === 'ya' ? 'ya' : 'tidak';
  if (d.lead_time_hari !== undefined) { const v = Number(d.lead_time_hari); if (!Number.isInteger(v) || v < 1 || v > 60) return gal_('lead_time_tidak_valid'); baru.lead_time_hari = String(v); }
  if (d.hari_cakupan !== undefined) { const v = Number(d.hari_cakupan); if (!Number.isInteger(v) || v < 1 || v > 60) return gal_('cakupan_tidak_valid'); baru.hari_cakupan = String(v); }
  if (d.pembulatan !== undefined) { const v = Number(d.pembulatan); if (PEMBULATAN_OK.indexOf(v) < 0) return gal_('pembulatan_tidak_valid'); baru.pembulatan = String(v); }
  const lama = ambilPengaturan_(true);
  const sh = tabBaru_('pengaturan');
  const baris = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach((r, i) => { baris[teks_(r[0])] = i + 2; });
  const ubah = [];
  Object.keys(baru).forEach((k) => {
    if (lama[k] === baru[k]) return;
    ubah.push(k);
    if (baris[k]) sh.getRange(baris[k], 2).setNumberFormat('@').setValue(baru[k]); else sh.appendRow([k, baru[k]]);   // kolom bertipe teks: aman dari rumus
  });
  if (ubah.length) audit_(s.user, 'pengaturan_ubah', 'toko', ubah.join(', '));
  return { ok: true, pengaturan: ambilPengaturan_(true) };
}

function aksiDashboard_(s) {
  const d = ambilData_(true);
  const batas = angka_(ambilPengaturan_(false).stok_menipis);
  const lihatModal = IZIN.laporan.indexOf(s.user.peran) >= 0;
  const menipis = d.produk.filter((p) => p.stok > 0 && p.stok <= stokMinEfektif_(p.stok_min, batas)).sort((a, b) => a.stok - b.stok);
  const out = {
    ok: true,
    jumlah_produk: d.produk.length,
    jumlah_kategori: d.kategori.length,
    stok_habis: d.produk.filter((p) => p.stok <= 0).length,
    jumlah_menipis: menipis.length,
    menipis: menipis.slice(0, 8).map((p) => ({ id: p.id, nama: p.nama, stok: p.stok, satuan: p.satuan })),
    nilai_persediaan: lihatModal ? d.produk.reduce((a, p) => a + p.stok * p.harga_beli, 0) : null,
    pengguna_aktif: null,
    penjualan_hari_ini: ringkasHariIni_(s.user)
  };
  if (s.user.peran === 'owner') { out.pengguna_aktif = bacaBaru_('pengguna').baris.filter((r) => teks_(r.aktif) === 'ya').length; out.cadangan_terakhir = PropertiesService.getScriptProperties().getProperty('CADANGAN_TERAKHIR') || ''; }
  return out;
}

/* ---------- Pintu masuk API baru ---------- */
function apiBaru_(pAsli) {
  let p;
  try { p = bersihkan_(pAsli, 0, teks_(pAsli && pAsli.aksi) === 'gambar_unggah' ? 800000 : 2000); } catch (err) { return { ok: false, galat: 'permintaan_tidak_valid' }; }
  const aksi = teks_(p.aksi);
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return { ok: false, galat: 'sibuk_coba_lagi' }; }
  try {
    if (aksi === 'status') return aksiStatus_();
    if (aksi === 'setup_owner') return aksiSetupOwner_(p);
    if (aksi === 'login') return aksiLogin_(p);
    const s = cariSesi_(p.token);
    if (!s) return { ok: false, galat: 'sesi_habis' };
    if (bataskanLaju_(s.user)) return { ok: false, galat: 'terlalu_cepat' };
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
  audit_daftar: { izin: 'audit', jalan: (s, p) => aksiAuditDaftar_(s, p) },
  // Tahap 2: Master Data
  master_ambil: { izin: 'produk', jalan: () => dataMaster_() },
  produk_simpan: { izin: 'produk', jalan: (s, p) => aksiProdukSimpan_(s, p) },
  produk_hapus: { izin: 'produk', jalan: (s, p) => aksiProdukHapus_(s, p) },
  gambar_unggah: { izin: 'produk', jalan: (s, p) => aksiGambarUnggah_(s, p) },
  kategori_simpan: { izin: 'kategori_supplier', jalan: (s, p) => aksiKategoriSimpan_(s, p) },
  kategori_hapus: { izin: 'kategori_supplier', jalan: (s, p) => aksiKategoriHapus_(s, p) },
  supplier_simpan: { izin: 'kategori_supplier', jalan: (s, p) => aksiSupplierSimpan_(s, p) },
  supplier_hapus: { izin: 'kategori_supplier', jalan: (s, p) => aksiSupplierHapus_(s, p) },
  // Tahap 3: Inventaris
  inventaris_ambil: { izin: 'barang_masuk', jalan: () => dataInventaris_() },
  masuk_simpan: { izin: 'barang_masuk', jalan: (s, p) => aksiMasukSimpan_(s, p) },
  stok_sesuaikan: { izin: 'penyesuaian_stok', jalan: (s, p) => aksiStokSesuaikan_(s, p) },
  stok_min_simpan: { izin: 'penyesuaian_stok', jalan: (s, p) => aksiStokMinSimpan_(s, p) },
  mutasi_daftar: { izin: 'barang_masuk', jalan: (s, p) => aksiMutasiDaftar_(s, p) },
  // Tahap 4: POS
  pos_produk: { izin: 'pos', jalan: (s) => aksiPosProduk_(s) },
  transaksi_buat: { izin: 'pos', jalan: (s, p) => aksiTransaksiBuat_(s, p) },
  transaksi_daftar: { izin: 'pos', jalan: (s, p) => aksiTransaksiDaftar_(s, p) },
  transaksi_detail: { izin: 'pos', jalan: (s, p) => aksiTransaksiDetail_(s, p) },
  transaksi_batal: { izin: 'laporan', jalan: (s, p) => aksiTransaksiBatal_(s, p) },
  wa_pesanan_daftar: { izin: 'laporan', jalan: () => aksiWaDaftar_() },
  wa_pesanan_batal: { izin: 'laporan', jalan: (s, p) => aksiWaBatal_(s, p) },
  // Tahap 5: Keuangan
  keuangan_catat: { izin: 'pengeluaran', jalan: (s, p) => aksiKeuanganCatat_(s, p) },
  keuangan_batal: { izin: 'pengeluaran', jalan: (s, p) => aksiKeuanganBatal_(s, p) },
  keuangan_daftar: { izin: 'pengeluaran', jalan: (s, p) => aksiKeuanganDaftar_(s, p) },
  laporan_keuangan: { izin: 'laporan', jalan: (s, p) => aksiLaporanKeuangan_(s, p) },
  kas_hitung: { izin: 'laporan', jalan: (s, p) => aksiKasHitung_(s, p) },
  kas_tutup: { izin: 'laporan', jalan: (s, p) => aksiKasTutup_(s, p) },
  kas_riwayat: { izin: 'laporan', jalan: (s, p) => aksiKasRiwayat_(s, p) },
  // Tahap 6: Analitik
  analitik: { izin: 'laporan', jalan: (s, p) => aksiAnalitik_(s, p) },
  // Tahap 7: Audit & Keamanan
  audit_verifikasi: { izin: 'audit', jalan: () => aksiAuditVerifikasi_() },
  integritas_periksa: { izin: 'audit', jalan: () => aksiIntegritasPeriksa_() },
  kunci_status: { izin: 'laporan', jalan: (s, p) => aksiKunciStatus_(s, p) },
  kunci_atur: { izin: 'pengaturan', jalan: (s, p) => aksiKunciAtur_(s, p) },
  sesi_daftar: { izin: 'pengguna', jalan: () => aksiSesiDaftar_() },
  sesi_cabut: { izin: 'pengguna', jalan: (s, p) => aksiSesiCabut_(s, p) },
  cadangan_buat: { izin: 'pengaturan', jalan: (s) => aksiCadanganBuat_(s) },
  cadangan_daftar: { izin: 'pengaturan', jalan: () => aksiCadanganDaftar_() }
};

/* ---------- Menu Google Sheets ---------- */
function siapkanMultiUser() {
  Object.keys(TAB_BARU).forEach((k) => tabBaru_(k));
  SpreadsheetApp.getUi().alert('Tab Pengguna, Sesi, Pengaturan, Audit, Mutasi, Transaksi, ItemTransaksi, Keuangan, dan TutupKas sudah siap.\n\nLangkah berikutnya: buka panel.html di website, lalu buat akun Owner pertama memakai kunci sinkron.');
}

function resetSandiDarurat() {   // untuk Owner yang lupa kata sandi; hanya bisa dijalankan oleh editor Spreadsheet
  const ui = SpreadsheetApp.getUi();
  const a = ui.prompt('Reset kata sandi (darurat)', 'Username akun yang akan direset:', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const b = ui.prompt('Reset kata sandi (darurat)', 'Kata sandi baru (minimal 6 karakter). Pengguna wajib menggantinya saat masuk:', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  const uname = a.getResponseText().trim().toLowerCase();
  const sandi = b.getResponseText();
  if (cekSandi_(sandi, uname)) { ui.alert('Kata sandi tidak valid (6 sampai 64 karakter).'); return; }
  const kunciReset = LockService.getScriptLock();
  try { kunciReset.waitLock(20000); } catch (err) { ui.alert('Server sedang sibuk. Coba lagi sebentar lagi.'); return; }
  try {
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
  } finally { kunciReset.releaseLock(); }
}

/* =====================================================================
 * MODUL 2: MASTER DATA (kategori, produk, supplier, gambar, barcode)
 * Stok TIDAK diubah dari sini (kecuali stok awal saat produk baru dibuat);
 * perubahan stok dilakukan lewat Inventaris (Tahap 3) agar tercatat sebagai mutasi.
 * ===================================================================== */
const gal_ = (kode) => ({ ok: false, galat: kode });
const bulat_ = (v, min, max) => {   // bilangan bulat dalam rentang, atau null
  if (teks_(v) === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const cocokNama_ = (a, b) => teks_(a).toLowerCase() === teks_(b).toLowerCase();

function tulisSel_(t, nama, nomorBaris, k, nilai) {
  const c = t.sh.getRange(nomorBaris, t.peta[k] + 1);
  if (KOLOM_TEKS[nama].indexOf(k) >= 0) c.setNumberFormat('@');   // format teks: nilai tidak pernah dibaca sebagai rumus/angka
  c.setValue(nilai);
}
function tambahBaris_(t, nama, o) {
  const nomor = t.sh.getLastRow() + 1;
  KOLOM[nama].forEach((k) => tulisSel_(t, nama, nomor, k, o[k] === undefined ? '' : o[k]));
  return nomor;
}
function idBerikut_(baris, awalan, lebar) {
  // ID tidak pernah dipakai ulang, walau barisnya sudah dihapus: riwayat mutasi dan transaksi merujuk ID ini.
  let maks = 0;
  baris.forEach((r) => { const m = new RegExp('^' + awalan + '(\\d+)$').exec(teks_(r.id)); if (m) maks = Math.max(maks, Number(m[1])); });
  const props = PropertiesService.getScriptProperties();
  const kunci = 'URUTAN_' + awalan;
  const n = Math.max(maks, Number(props.getProperty(kunci)) || 0) + 1;
  props.setProperty(kunci, String(n));
  return awalan + ('0000' + n).slice(-Math.max(lebar, String(n).length));
}
function dataMaster_() {
  const d = ambilData_(true);
  return { ok: true, kategori: d.kategori, produk: d.produk, supplier: d.supplier };
}
function selisih_(lama, baru, kunci) {   // daftar perubahan untuk audit
  return kunci.filter((k) => String(lama[k]) !== String(baru[k])).map((k) => k + ' ' + (teks_(lama[k]) || '-') + ' -> ' + (teks_(baru[k]) || '-'));
}

/* ---------- Kategori ---------- */
const IKON_OK = /^[a-z0-9-]{2,40}$/;
function aksiKategoriSimpan_(s, p) {
  const d = p.kategori || {};
  const t = bacaTab_('kategori');
  const nama = teks_(d.nama); if (nama.length < 2 || nama.length > 30) return gal_('nama_kategori_tidak_valid');
  const ikon = teks_(d.ikon).toLowerCase() || 'package'; if (!IKON_OK.test(ikon)) return gal_('ikon_tidak_valid');
  const lainnya = t.baris.filter((r) => teks_(r.id).toLowerCase() !== teks_(d.id).toLowerCase());
  if (lainnya.some((r) => cocokNama_(r.nama, nama))) return gal_('nama_kategori_kembar');
  if (!d.id) {
    let id = nama.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'kategori';
    const dasar = id; let n = 2;
    while (t.baris.some((r) => teks_(r.id).toLowerCase() === id)) id = dasar + '-' + n++;
    tambahBaris_(t, 'kategori', { id: id, nama: nama, ikon: ikon });
    audit_(s.user, 'kategori_tambah', id, nama);
  } else {
    const r = t.baris.filter((x) => teks_(x.id).toLowerCase() === teks_(d.id).toLowerCase())[0];
    if (!r) return gal_('kategori_tidak_ada');
    const ubah = selisih_(r, { nama: nama, ikon: ikon }, ['nama', 'ikon']);
    if (ubah.length) {
      tulisSel_(t, 'kategori', r._baris, 'nama', nama);
      tulisSel_(t, 'kategori', r._baris, 'ikon', ikon);
      audit_(s.user, 'kategori_ubah', teks_(r.id), ubah.join('; '));
    }
  }
  return dataMaster_();
}

function aksiKategoriHapus_(s, p) {
  const id = teks_(p.id).toLowerCase();
  const t = bacaTab_('kategori');
  const r = t.baris.filter((x) => teks_(x.id).toLowerCase() === id)[0];
  if (!r) return gal_('kategori_tidak_ada');
  const dipakai = bacaTab_('produk').baris.filter((x) => teks_(x.kategori).toLowerCase() === id).length;
  if (dipakai) return { ok: false, galat: 'kategori_dipakai', jumlah: dipakai };
  t.sh.deleteRow(r._baris);
  // lepaskan dari daftar kategori milik supplier
  const ts = bacaTab_('supplier');
  ts.baris.forEach((x) => {
    const lama = daftar_(x.kategori);
    if (lama.indexOf(id) >= 0) tulisSel_(ts, 'supplier', x._baris, 'kategori', lama.filter((k) => k !== id).join(','));
  });
  audit_(s.user, 'kategori_hapus', id, teks_(r.nama));
  return dataMaster_();
}

/* ---------- Produk ---------- */
const GAMBAR_OK = /^(https:\/\/[^\s"'<>\\]{4,500}|img\/[A-Za-z0-9._-]{1,100})$/;   // tanpa tanda kutip/kurung sudut: aman disisipkan ke HTML
const BARCODE_OK = /^\d{6,14}$/;
function aksiProdukSimpan_(s, p) {
  const d = p.produk || {};
  const t = tabProduk_();
  const nama = teks_(d.nama); if (nama.length < 2 || nama.length > 60) return gal_('nama_produk_tidak_valid');
  const kat = teks_(d.kategori).toLowerCase();
  if (!bacaTab_('kategori').baris.some((r) => teks_(r.id).toLowerCase() === kat)) return gal_('kategori_tidak_ada');
  const satuan = teks_(d.satuan); if (!satuan || satuan.length > 15) return gal_('satuan_tidak_valid');
  const hb = bulat_(d.harga_beli, 0, 100000000), hj = bulat_(d.harga_jual, 0, 100000000);
  if (hb === null || hj === null) return gal_('harga_tidak_valid');
  const gambar = teks_(d.gambar); if (gambar && !GAMBAR_OK.test(gambar)) return gal_('gambar_tidak_valid');
  const barcode = teks_(d.barcode); if (barcode && !BARCODE_OK.test(barcode)) return gal_('barcode_tidak_valid');
  const stokMin = teks_(d.stok_min) === '' ? '' : bulat_(d.stok_min, 0, 100000); if (stokMin === null) return gal_('stok_min_tidak_valid');
  const lain = t.baris.filter((r) => teks_(r.id) !== teks_(d.id));
  if (barcode && lain.some((r) => teks_(r.barcode) === barcode)) return gal_('barcode_terpakai');
  if (lain.some((r) => cocokNama_(r.nama, nama) && cocokNama_(r.satuan, satuan))) return gal_('produk_kembar');
  const baru = { nama: nama, kategori: kat, satuan: satuan, harga_beli: hb, harga_jual: hj, gambar: gambar, barcode: barcode };

  if (!d.id) {
    const stok = bulat_(d.stok === undefined || teks_(d.stok) === '' ? 0 : d.stok, 0, 1000000);
    if (stok === null) return gal_('stok_tidak_valid');
    const id = idBerikut_(t.baris, 'P', 3);
    const nomor = tambahBaris_(t, 'produk', Object.assign({ id: id, stok: stok }, baru));
    if (stokMin !== '') tulisSel_(t, 'produk', nomor, 'stok_min', stokMin);
    if (stok > 0) catatMutasi_({ produk_id: id, nama: nama, jenis: 'stok_awal', jumlah: stok, sebelum: 0, sesudah: stok, harga_beli: hb, user: s.user.username });
    audit_(s.user, 'produk_tambah', id + ' ' + nama, 'jual ' + hj + ', beli ' + hb + ', stok awal ' + stok);
    const out = dataMaster_(); out.id = id; return out;
  }
  const r = t.baris.filter((x) => teks_(x.id) === teks_(d.id))[0];
  if (!r) return gal_('produk_tidak_ada');
  const lama = { nama: teks_(r.nama), kategori: teks_(r.kategori).toLowerCase(), satuan: teks_(r.satuan), harga_beli: angka_(r.harga_beli),
                 harga_jual: angka_(r.harga_jual), gambar: teks_(r.gambar), barcode: teks_(r.barcode) };
  const kunci = Object.keys(baru);
  const ubah = selisih_(lama, baru, kunci.filter((k) => k !== 'gambar'));
  if (lama.gambar !== gambar) ubah.push('gambar ' + (lama.gambar ? 'diganti' : 'ditambah'));
  kunci.forEach((k) => { if (String(lama[k]) !== String(baru[k])) tulisSel_(t, 'produk', r._baris, k, baru[k]); });   // kolom stok sengaja tidak disentuh
  if (teks_(r.stok_min) !== String(stokMin)) { ubah.push('stok_min ' + (teks_(r.stok_min) || 'default') + ' -> ' + (stokMin === '' ? 'default' : stokMin)); tulisSel_(t, 'produk', r._baris, 'stok_min', stokMin); }
  if (ubah.length) audit_(s.user, 'produk_ubah', teks_(r.id) + ' ' + lama.nama, ubah.join('; '));
  const out = dataMaster_(); out.id = teks_(r.id); return out;
}

function aksiProdukHapus_(s, p) {
  const t = bacaTab_('produk');
  const r = t.baris.filter((x) => teks_(x.id) === teks_(p.id))[0];
  if (!r) return gal_('produk_tidak_ada');
  t.sh.deleteRow(r._baris);
  audit_(s.user, 'produk_hapus', teks_(r.id) + ' ' + teks_(r.nama), 'stok terakhir ' + angka_(r.stok) + ', jual ' + angka_(r.harga_jual));
  return dataMaster_();
}

/* ---------- Supplier ---------- */
const TELEPON_OK = /^[0-9 +()-]{5,20}$/;
function aksiSupplierSimpan_(s, p) {
  const d = p.supplier || {};
  const t = bacaTab_('supplier');
  const nama = teks_(d.nama); if (nama.length < 2 || nama.length > 60) return gal_('nama_supplier_tidak_valid');
  const kontak = teks_(d.kontak).slice(0, 60), kota = teks_(d.kota).slice(0, 40);
  const telepon = teks_(d.telepon); if (telepon && !TELEPON_OK.test(telepon)) return gal_('telepon_tidak_valid');
  const termin = bulat_(teks_(d.termin_hari) === '' ? 0 : d.termin_hari, 0, 365); if (termin === null) return gal_('termin_tidak_valid');
  const idKat = bacaTab_('kategori').baris.map((r) => teks_(r.id).toLowerCase());
  const kat = (Array.isArray(d.kategori) ? d.kategori : daftar_(d.kategori)).map((k) => teks_(k).toLowerCase());
  if (kat.some((k) => idKat.indexOf(k) < 0)) return gal_('kategori_tidak_ada');
  if (t.baris.some((r) => teks_(r.id) !== teks_(d.id) && cocokNama_(r.nama, nama))) return gal_('supplier_kembar');
  const baru = { nama: nama, kontak: kontak, telepon: telepon, kota: kota, kategori: kat.join(','), termin_hari: termin };
  if (!d.id) {
    const id = idBerikut_(t.baris, 'S', 2);
    tambahBaris_(t, 'supplier', Object.assign({ id: id }, baru));
    audit_(s.user, 'supplier_tambah', id + ' ' + nama, 'termin ' + termin + ' hari');
  } else {
    const r = t.baris.filter((x) => teks_(x.id) === teks_(d.id))[0];
    if (!r) return gal_('supplier_tidak_ada');
    const lama = { nama: teks_(r.nama), kontak: teks_(r.kontak), telepon: teks_(r.telepon), kota: teks_(r.kota), kategori: daftar_(r.kategori).join(','), termin_hari: angka_(r.termin_hari) };
    const ubah = selisih_(lama, baru, Object.keys(baru));
    Object.keys(baru).forEach((k) => { if (String(lama[k]) !== String(baru[k])) tulisSel_(t, 'supplier', r._baris, k, baru[k]); });
    if (ubah.length) audit_(s.user, 'supplier_ubah', teks_(r.id) + ' ' + lama.nama, ubah.join('; '));
  }
  return dataMaster_();
}

function aksiSupplierHapus_(s, p) {
  const t = bacaTab_('supplier');
  const r = t.baris.filter((x) => teks_(x.id) === teks_(p.id))[0];
  if (!r) return gal_('supplier_tidak_ada');
  t.sh.deleteRow(r._baris);
  audit_(s.user, 'supplier_hapus', teks_(r.id) + ' ' + teks_(r.nama), '');
  return dataMaster_();
}

/* ---------- Gambar produk (disimpan di Google Drive, tautan disimpan di Sheet) ---------- */
function folderGambar_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('FOLDER_GAMBAR');
  if (id) { try { return DriveApp.getFolderById(id); } catch (err) { /* folder terhapus: buat ulang */ } }
  const f = DriveApp.createFolder('Warung Ucox - Gambar Produk');
  props.setProperty('FOLDER_GAMBAR', f.getId());
  return f;
}

function aksiGambarUnggah_(s, p) {
  const b64 = teks_(p.data).replace(/^data:[^,]*,/, '');
  if (!b64) return gal_('gambar_kosong');
  if (b64.length > 700000) return gal_('gambar_terlalu_besar');   // sekitar 500 KB; browser sudah mengecilkan ke sekitar 60 KB
  let bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (err) { return gal_('gambar_format'); }
  if (!(bytes.length > 3 && bytes[0] === -1 && bytes[1] === -40 && bytes[2] === -1)) return gal_('gambar_format');   // hanya JPEG
  let file;
  try {
    file = folderGambar_().createFile(Utilities.newBlob(bytes, 'image/jpeg', 'produk-' + Date.now() + '.jpg'));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) { return gal_('drive_belum_diizinkan'); }
  audit_(s.user, 'gambar_unggah', file.getId(), Math.round(bytes.length / 1024) + ' KB');
  return { ok: true, url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w600' };
}

function izinkanDrive() {   // dijalankan sekali dari menu agar Google meminta izin Drive
  const f = folderGambar_();
  SpreadsheetApp.getUi().alert('Akses Drive aktif. Foto produk akan disimpan di folder "' + f.getName() + '" di Google Drive Anda.');
}

/* =====================================================================
 * MODUL 3: INVENTARIS (barang masuk, penyesuaian stok, stok minimum, mutasi)
 * Semua perubahan stok WAJIB lewat ubahStok_() agar tercatat di buku Mutasi
 * (stok sebelum, stok sesudah, pelaku, alasan). POS (Tahap 4) memakai fungsi yang sama.
 * ===================================================================== */
const JENIS_MUTASI = {
  stok_awal: 'Stok awal', masuk: 'Barang masuk', temuan: 'Ditemukan', opname: 'Hitung ulang (opname)',
  rusak: 'Rusak', kadaluarsa: 'Kadaluarsa', hilang: 'Hilang', pakai_sendiri: 'Dipakai sendiri', retur_supplier: 'Retur ke supplier',
  penjualan: 'Penjualan', batal_jual: 'Pembatalan penjualan', koreksi_kelola: 'Koreksi (menu Kelola lama)'
};
const SESUAI_ARAH = { rusak: -1, kadaluarsa: -1, hilang: -1, pakai_sendiri: -1, retur_supplier: -1, temuan: 1, opname: 0 };
const SESUAI_WAJIB_CATATAN = ['hilang', 'temuan', 'opname'];
const STOK_MAKS = 1000000;

function pastikanStokMin_() {   // tambah kolom opsional stok_min di tab Produk bila belum ada (tidak mengubah kolom lain)
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB.produk);
  if (!sh) throw new Error('Tab "Produk" tidak ditemukan');
  if ('stok_min' in petaKolom_(sh)) return;
  sh.getRange(1, sh.getLastColumn() + 1).setValue('stok_min').setFontWeight('bold').setBackground('#DCEBF5');
}
function tabProduk_() { pastikanStokMin_(); return bacaTab_('produk'); }
const stokMinEfektif_ = (stokMin, batasToko) => (stokMin === null || stokMin === undefined ? batasToko : stokMin);

const barisMutasi_ = (m, id) => [id, waktu_(), m.produk_id, m.nama, m.jenis, m.jumlah, m.sebelum, m.sesudah,
  m.harga_beli === undefined || m.harga_beli === null ? '' : m.harga_beli, m.supplier || '', m.ref || '', teks_(m.catatan).slice(0, 200), m.user || '-'];
function tulisMutasi_(daftar) {   // satu blok tulis untuk banyak mutasi (penjualan dengan banyak barang)
  if (!daftar.length) return;
  const n = tabBaru_('mutasi').getLastRow() + 1;   // baris tidak pernah dihapus, jadi urutan nomor selalu naik
  tambahBarisBaru_('mutasi', daftar.map((m, i) => barisMutasi_(m, 'M' + ('000000' + (n - 1 + i)).slice(-6))));
}
function catatMutasi_(m) { tulisMutasi_([m]); }

/* Satu-satunya pintu perubahan stok. Menolak stok negatif; mengembalikan {sebelum, sesudah}. */
function ubahStok_(t, r, delta, meta) {
  const sebelum = angka_(r.stok);
  const sesudah = sebelum + delta;
  if (sesudah < 0) { const e = new Error('stok_tidak_cukup'); e.tersedia = sebelum; throw e; }
  if (sesudah > STOK_MAKS) throw new Error('stok_melebihi_batas');
  tulisSel_(t, 'produk', r._baris, 'stok', sesudah);
  r.stok = sesudah;
  const m = Object.assign({ produk_id: teks_(r.id), nama: teks_(r.nama), jumlah: delta, sebelum: sebelum, sesudah: sesudah }, meta);
  if (meta && meta.antrian) meta.antrian.push(m); else catatMutasi_(m);   // antrian: pemanggil menulis sekaligus lewat tulisMutasi_()
  return { sebelum: sebelum, sesudah: sesudah };
}

function refBaru_(awalan) {   // contoh: BM-261101-001 (nomor urut per hari)
  const tgl = waktu_().slice(2, 10).replace(/-/g, '');
  const sh = tabBaru_('mutasi'); const akhir = sh.getLastRow();
  let maks = 0;
  if (akhir > 1) {
    const awal = Math.max(2, akhir - 499);
    sh.getRange(awal, 11, akhir - awal + 1, 1).getValues().forEach((x) => {
      const m = new RegExp('^' + awalan + '-' + tgl + '-(\\d+)$').exec(teks_(x[0])); if (m) maks = Math.max(maks, Number(m[1]));
    });
  }
  return awalan + '-' + tgl + '-' + String(maks + 1).padStart(3, '0');
}

function dataInventaris_() {
  const d = dataMaster_();
  d.batas_toko = angka_(ambilPengaturan_(false).stok_menipis);
  return d;
}

/* ---------- Barang masuk ---------- */
function aksiMasukSimpan_(s, p) {
  const d = p.masuk || {};
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) return gal_('item_kosong');
  if (items.length > 50) return gal_('item_terlalu_banyak');
  const t = tabProduk_();
  const idx = {}; t.baris.forEach((r) => { idx[teks_(r.id)] = r; });
  const supplier = teks_(d.supplier);
  if (supplier && !bacaTab_('supplier').baris.some((r) => teks_(r.id) === supplier)) return gal_('supplier_tidak_ada');
  const faktur = teks_(d.faktur).slice(0, 30), catatan = teks_(d.catatan).slice(0, 100);
  const sudah = {}; const rencana = [];
  for (let i = 0; i < items.length; i++) {   // validasi SEMUA item dulu; tidak ada yang ditulis bila ada satu yang salah
    const it = items[i] || {};
    const r = idx[teks_(it.produk_id)];
    if (!r) return { ok: false, galat: 'produk_tidak_ada', produk_id: teks_(it.produk_id) };
    if (sudah[teks_(r.id)]) return gal_('item_kembar');
    sudah[teks_(r.id)] = true;
    const qty = bulat_(it.qty, 1, 100000); if (qty === null) return { ok: false, galat: 'jumlah_tidak_valid', produk_id: teks_(r.id) };
    const beli = bulat_(it.harga_beli, 0, 100000000); if (beli === null) return { ok: false, galat: 'harga_tidak_valid', produk_id: teks_(r.id) };
    if (angka_(r.stok) + qty > STOK_MAKS) return { ok: false, galat: 'stok_melebihi_batas', produk_id: teks_(r.id) };
    rencana.push({ r: r, qty: qty, beli: beli });
  }
  const ref = refBaru_('BM');
  let total = 0; let modalBerubah = 0;
  rencana.forEach((x) => {
    ubahStok_(t, x.r, x.qty, { jenis: 'masuk', harga_beli: x.beli, supplier: supplier, ref: ref, catatan: [faktur ? 'Faktur ' + faktur : '', catatan].filter(Boolean).join('. '), user: s.user.username });
    total += x.qty * x.beli;
    if (d.perbarui_modal !== false && x.beli !== angka_(x.r.harga_beli)) { tulisSel_(t, 'produk', x.r._baris, 'harga_beli', x.beli); modalBerubah++; }
  });
  audit_(s.user, 'barang_masuk', ref, rencana.length + ' item, total Rp' + total + (supplier ? ', supplier ' + supplier : '') + (modalBerubah ? ', ' + modalBerubah + ' harga modal diperbarui' : ''));
  const out = dataInventaris_(); out.ref = ref; out.total = total; out.jumlah_item = rencana.length; return out;
}

/* ---------- Penyesuaian stok ---------- */
function aksiStokSesuaikan_(s, p) {
  const jenis = teks_(p.jenis);
  if (!(jenis in SESUAI_ARAH)) return gal_('jenis_tidak_valid');
  const catatan = teks_(p.catatan).slice(0, 120);
  if (SESUAI_WAJIB_CATATAN.indexOf(jenis) >= 0 && catatan.length < 3) return gal_('catatan_wajib');
  const t = tabProduk_();
  const r = t.baris.filter((x) => teks_(x.id) === teks_(p.produk_id))[0];
  if (!r) return gal_('produk_tidak_ada');
  const qty = bulat_(p.jumlah, jenis === 'opname' ? 0 : 1, STOK_MAKS); if (qty === null) return gal_('jumlah_tidak_valid');
  const lama = angka_(r.stok);
  const delta = jenis === 'opname' ? qty - lama : SESUAI_ARAH[jenis] * qty;
  if (delta === 0) return gal_('tidak_ada_perubahan');
  const supplier = teks_(p.supplier);
  if (supplier && !bacaTab_('supplier').baris.some((x) => teks_(x.id) === supplier)) return gal_('supplier_tidak_ada');
  let hasil;
  try { hasil = ubahStok_(t, r, delta, { jenis: jenis, supplier: jenis === 'retur_supplier' ? supplier : '', ref: refBaru_('PS'), catatan: catatan, user: s.user.username, harga_beli: angka_(r.harga_beli) }); }   // modal saat itu dicatat untuk menilai kerugian
  catch (err) { if (err.message === 'stok_tidak_cukup') return { ok: false, galat: 'stok_tidak_cukup', tersedia: err.tersedia }; throw err; }
  audit_(s.user, 'stok_sesuaikan', teks_(r.id) + ' ' + teks_(r.nama), JENIS_MUTASI[jenis] + ': ' + hasil.sebelum + ' -> ' + hasil.sesudah + (catatan ? ' (' + catatan + ')' : ''));
  const out = dataInventaris_(); out.sebelum = hasil.sebelum; out.sesudah = hasil.sesudah; return out;
}

/* ---------- Stok minimum ---------- */
function aksiStokMinSimpan_(s, p) {
  const t = tabProduk_();
  const r = t.baris.filter((x) => teks_(x.id) === teks_(p.produk_id))[0];
  if (!r) return gal_('produk_tidak_ada');
  const kosong = teks_(p.stok_min) === '';
  const baru = kosong ? '' : bulat_(p.stok_min, 0, 100000);
  if (baru === null) return gal_('stok_min_tidak_valid');
  const lama = teks_(r.stok_min);
  if (String(lama) !== String(baru)) {
    tulisSel_(t, 'produk', r._baris, 'stok_min', baru);
    audit_(s.user, 'stok_min_ubah', teks_(r.id) + ' ' + teks_(r.nama), (lama === '' ? 'default toko' : lama) + ' -> ' + (kosong ? 'default toko' : baru));
  }
  return dataInventaris_();
}

/* ---------- Riwayat mutasi ---------- */
function aksiMutasiDaftar_(s, p) {
  const sh = tabBaru_('mutasi'); const kol = KOLOM_BARU.mutasi;
  const batas = Math.min(Math.max(angka_(p.limit) || 100, 1), 500);
  const akhir = sh.getLastRow();
  if (akhir < 2) return { ok: true, mutasi: [] };
  const awal = Math.max(2, akhir - (p.produk_id ? 3000 : 1000) + 1);
  const nilai = sh.getRange(awal, 1, akhir - awal + 1, kol.length).getValues();
  const pid = teks_(p.produk_id);
  const hasil = [];
  for (let i = nilai.length - 1; i >= 0 && hasil.length < batas; i--) {
    const o = {}; kol.forEach((c, j) => { o[c] = nilai[i][j]; });
    if (pid && teks_(o.produk_id) !== pid) continue;
    hasil.push({ id: teks_(o.id), waktu: teks_(o.waktu), produk_id: teks_(o.produk_id), produk: teks_(o.produk), jenis: teks_(o.jenis), jumlah: Number(o.jumlah) || 0,
      sebelum: Number(o.stok_sebelum) || 0, sesudah: Number(o.stok_sesudah) || 0, harga_beli: teks_(o.harga_beli) === '' ? null : Number(o.harga_beli),
      supplier_id: teks_(o.supplier_id), ref: teks_(o.ref), catatan: teks_(o.catatan), user: teks_(o.user) });
  }
  return { ok: true, mutasi: hasil };
}

function siapkanInventaris() {   // menu: menyiapkan tab Mutasi dan kolom stok_min
  tabBaru_('mutasi'); pastikanStokMin_();
  SpreadsheetApp.getUi().alert('Inventaris siap: tab Mutasi dan kolom stok_min (tab Produk) sudah tersedia.');
}

/* =====================================================================
 * MODUL 4: POINT OF SALE (transaksi penjualan)
 * Harga SELALU diambil dari Sheet saat transaksi (angka dari browser tidak dipercaya).
 * Semua validasi dilakukan sebelum penulisan; stok berkurang lewat ubahStok_() sehingga tercatat di Mutasi.
 * Tab Transaksi = kepala transaksi; tab ItemTransaksi = rincian barang (salinan nama, harga, modal saat transaksi).
 * ===================================================================== */
const METODE_BAYAR = ['tunai', 'qris', 'transfer'];
const PEMBULATAN_OK = [0, 100, 500, 1000];

function cfgPos_() {
  const p = ambilPengaturan_(false);
  return { diskon_maks_kasir: angka_(p.diskon_maks_kasir), jual_stok_kurang: p.jual_stok_kurang === 'ya', pembulatan: angka_(p.pembulatan) };
}

/* Hitungan uang. Dipakai server DAN dicerminkan persis di browser (panel/pos.js) agar angka layar = angka tersimpan. */
function hitungTrx_(baris, dt, metode, unit) {
  let kotor = 0, dItem = 0;
  for (let i = 0; i < baris.length; i++) {
    const l = baris[i], bruto = l.harga * l.qty;
    if (l.diskon < 0 || l.diskon > bruto) return { galat: 'diskon_tidak_valid', produk_id: l.produk_id };
    kotor += bruto; dItem += l.diskon;
  }
  const setelah = kotor - dItem;
  let dTrx = 0;
  if (dt && dt.jenis === 'persen') {
    const v = Number(dt.nilai) || 0;
    if (!Number.isInteger(v) || v < 0 || v > 100) return { galat: 'diskon_tidak_valid' };
    dTrx = Math.floor(setelah * v / 100);
  } else if (dt && dt.jenis === 'rupiah') {
    const v = Number(dt.nilai) || 0;
    if (!Number.isInteger(v) || v < 0 || v > setelah) return { galat: 'diskon_tidak_valid' };
    dTrx = v;
  }
  const total = setelah - dTrx;
  const pembulatan = metode === 'tunai' && unit > 0 ? Math.ceil(total / unit) * unit - total : 0;   // pembulatan ke atas, hanya untuk tunai
  return { kotor: kotor, diskon_item: dItem, diskon_trx: dTrx, total: total, pembulatan: pembulatan, tagihan: total + pembulatan };
}

const barisKeObj_ = (k, r) => { const o = {}; KOLOM_BARU[k].forEach((c, j) => { o[c] = r[j]; }); return o; };
function trxPublik_(o) {
  const n = (v) => Number(v) || 0;
  return { no: teks_(o.no), waktu: teks_(o.waktu), tanggal: teks_(o.tanggal), kasir: teks_(o.kasir), kasir_nama: teks_(o.kasir_nama), jumlah_item: n(o.jumlah_item),
    kotor: n(o.kotor), diskon_item: n(o.diskon_item), diskon_trx: n(o.diskon_trx), total: n(o.total), pembulatan: n(o.pembulatan), tagihan: n(o.tagihan),
    metode: teks_(o.metode), bayar: n(o.bayar), kembali: n(o.kembali), status: teks_(o.status), catatan: teks_(o.catatan),
    batal_oleh: teks_(o.batal_oleh), batal_waktu: teks_(o.batal_waktu), batal_alasan: teks_(o.batal_alasan),
    sumber: teks_(o.sumber) || 'pos', ref_wa: teks_(o.ref_wa) };
}

function trxTerakhir_(n) {
  const sh = tabBaru_('transaksi'), akhir = sh.getLastRow();
  if (akhir < 2) return [];
  const awal = Math.max(2, akhir - n + 1);
  return sh.getRange(awal, 1, akhir - awal + 1, KOLOM_BARU.transaksi.length).getValues().map((r, i) => ({ baris: awal + i, o: barisKeObj_('transaksi', r) }));
}
function trxCari_(no) {   // cari per nomor: baca kolom nomor saja (murah), lalu satu baris penuh
  const sh = tabBaru_('transaksi'), akhir = sh.getLastRow();
  if (akhir < 2) return null;
  const awal = Math.max(2, akhir - 19999);
  const kol = sh.getRange(awal, 1, akhir - awal + 1, 1).getValues();
  for (let i = kol.length - 1; i >= 0; i--) {
    if (teks_(kol[i][0]) === no) { const n = awal + i; return { baris: n, o: barisKeObj_('transaksi', sh.getRange(n, 1, 1, KOLOM_BARU.transaksi.length).getValues()[0]) }; }
  }
  return null;
}
function trxPadaTanggal_(tanggal) {   // transaksi tersusun menurut waktu, jadi satu hari = satu blok baris berurutan
  const sh = tabBaru_('transaksi'), akhir = sh.getLastRow();
  if (akhir < 2) return [];
  const iT = KOLOM_BARU.transaksi.indexOf('tanggal') + 1;
  const tgl = sh.getRange(2, iT, akhir - 1, 1).getValues();
  let a = -1, z = -1;
  for (let i = tgl.length - 1; i >= 0; i--) { if (teks_(tgl[i][0]) === tanggal) { if (z < 0) z = i; a = i; } else if (z >= 0) break; }
  if (z < 0) return [];
  return sh.getRange(2 + a, 1, z - a + 1, KOLOM_BARU.transaksi.length).getValues().map((r, i) => ({ baris: 2 + a + i, o: barisKeObj_('transaksi', r) })).filter((x) => teks_(x.o.tanggal) === tanggal);
}
function itemTrx_(o) {
  const n = Number(o.item_n) || 0, awal = Number(o.item_awal) || 0;
  if (!n || !awal) return [];
  const sh = tabBaru_('itemtransaksi'), num = (v) => Number(v) || 0;
  return sh.getRange(awal, 1, n, KOLOM_BARU.itemtransaksi.length).getValues().map((r) => {
    const x = barisKeObj_('itemtransaksi', r);
    return { produk_id: teks_(x.produk_id), produk: teks_(x.produk), satuan: teks_(x.satuan), qty: num(x.qty), harga: num(x.harga), diskon: num(x.diskon), subtotal: num(x.subtotal) };
  });
}
function noTransaksi_() {
  const tgl = waktu_().slice(2, 10).replace(/-/g, '');
  const sh = tabBaru_('transaksi'), akhir = sh.getLastRow();
  let maks = 0;
  if (akhir > 1) {
    const awal = Math.max(2, akhir - 499);
    sh.getRange(awal, 1, akhir - awal + 1, 1).getValues().forEach((x) => { const m = new RegExp('^TRX-' + tgl + '-(\\d+)$').exec(teks_(x[0])); if (m) maks = Math.max(maks, Number(m[1])); });
  }
  return 'TRX-' + tgl + '-' + String(maks + 1).padStart(3, '0');
}
const bolehLihatTrx_ = (user, o) => user.peran !== 'kasir' || (teks_(o.kasir) === user.username && teks_(o.tanggal) === waktu_().slice(0, 10));

/* ---------- Data untuk layar kasir (tanpa harga beli) ---------- */
function aksiPosProduk_(s) {
  const d = ambilData_(false);
  return { ok: true, kategori: d.kategori, cfg: cfgPos_(), toko: ambilPengaturan_(false), wa_menunggu: IZIN.laporan.indexOf(s.user.peran) >= 0 ? daftarPesananWa_().length : null,
    produk: d.produk.map((p) => ({ id: p.id, nama: p.nama, kategori: p.kategori, satuan: p.satuan, harga_jual: p.harga_jual, stok: p.stok, gambar: p.gambar, barcode: p.barcode })) };
}

/* ---------- Membuat transaksi ---------- */
function hasilTrx_(o, duplikat) { return { ok: true, duplikat: !!duplikat, trx: trxPublik_(o), items: itemTrx_(o) }; }

function aksiTransaksiBuat_(s, p) {
  const d = p.trx || {};
  const idKlien = teks_(d.id_klien);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(idKlien)) return gal_('id_klien_tidak_valid');
  const ada = trxTerakhir_(300).filter((x) => teks_(x.o.id_klien) === idKlien && teks_(x.o.kasir) === s.user.username)[0];
  if (ada) {   // permintaan yang sama dikirim ulang (koneksi putus / tombol ditekan dua kali): kembalikan hasil lama, JANGAN catat lagi
    if (teks_(ada.o.status) === 'proses') return { ok: false, galat: 'transaksi_tidak_tuntas', no: teks_(ada.o.no) };
    return hasilTrx_(ada.o, true);
  }
  const cfg = cfgPos_();
  const metode = teks_(d.metode); if (METODE_BAYAR.indexOf(metode) < 0) return gal_('metode_tidak_valid');
  let items = Array.isArray(d.items) ? d.items : [];
  const waRef = teks_(d.wa_ref);
  if (waRef) {   // mencatat pesanan WhatsApp yang stoknya SUDAH dikurangi saat dipesan: barang diambil dari catatan pesanan, stok tidak dikurangi lagi
    if (s.user.peran === 'kasir') return gal_('tidak_berhak');
    const pw = daftarPesananWa_().filter((x) => x.ref === waRef)[0];
    if (!pw) return gal_('pesanan_wa_tidak_ada');
    const dm = d.diskon_item && typeof d.diskon_item === 'object' ? d.diskon_item : {};
    items = pw.items.map((it) => ({ produk_id: it.produk_id, qty: it.qty, diskon: dm[it.produk_id] === undefined ? 0 : dm[it.produk_id] }));
  }
  if (!items.length) return gal_('keranjang_kosong');
  if (items.length > 100) return gal_('item_terlalu_banyak');
  const t = tabProduk_();
  const idx = {}; t.baris.forEach((r) => { idx[teks_(r.id)] = r; });
  const sudah = {}, lines = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {}, r = idx[teks_(it.produk_id)];
    if (!r) return { ok: false, galat: 'produk_tidak_ada', produk_id: teks_(it.produk_id) };
    if (sudah[teks_(r.id)]) return gal_('item_kembar');
    sudah[teks_(r.id)] = true;
    const qty = bulat_(it.qty, 1, 10000); if (qty === null) return { ok: false, galat: 'jumlah_tidak_valid', produk_id: teks_(r.id) };
    const diskon = teks_(it.diskon) === '' ? 0 : bulat_(it.diskon, 0, 100000000); if (diskon === null) return { ok: false, galat: 'diskon_tidak_valid', produk_id: teks_(r.id) };
    const tersedia = angka_(r.stok), kurang = waRef ? 0 : Math.max(0, qty - tersedia);
    if (kurang && !cfg.jual_stok_kurang) return { ok: false, galat: 'stok_tidak_cukup', produk_id: teks_(r.id), tersedia: tersedia };
    lines.push({ r: r, produk_id: teks_(r.id), qty: qty, harga: angka_(r.harga_jual), diskon: diskon, kurang: kurang });
  }
  const h = hitungTrx_(lines, d.diskon_trx, metode, cfg.pembulatan);
  if (h.galat) return { ok: false, galat: h.galat, produk_id: h.produk_id };
  if (s.user.peran === 'kasir' && h.kotor > 0 && (h.diskon_item + h.diskon_trx) * 100 > h.kotor * cfg.diskon_maks_kasir) {
    return { ok: false, galat: 'diskon_melebihi_batas', maks: cfg.diskon_maks_kasir };   // diskon lebih besar dari batas kasir: harus Admin/Owner
  }
  let bayar = h.tagihan, kembali = 0;
  if (metode === 'tunai') {
    bayar = bulat_(d.bayar, 0, 1000000000); if (bayar === null) return gal_('bayar_tidak_valid');
    if (bayar < h.tagihan) return { ok: false, galat: 'bayar_kurang', tagihan: h.tagihan };
    kembali = bayar - h.tagihan;
  }
  const catatan = teks_(d.catatan).slice(0, 100);
  const no = noTransaksi_(), wkt = waktu_(), sh2 = tabBaru_('itemtransaksi');
  const itemAwal = sh2.getLastRow() + 1;
  const jumlahItem = lines.reduce((a, l) => a + l.qty, 0);
  // 1) kepala transaksi berstatus "proses"  2) rincian  3) stok + mutasi  4) status "selesai"
  const nBaris = tambahBarisBaru_('transaksi', [[no, wkt, wkt.slice(0, 10), s.user.username, s.user.nama, jumlahItem, h.kotor, h.diskon_item, h.diskon_trx, h.total, h.pembulatan, h.tagihan,
    metode, bayar, kembali, 'proses', catatan, idKlien, itemAwal, lines.length, '', '', '', waRef ? 'wa' : 'pos', waRef]]);
  tambahBarisBaru_('itemtransaksi', lines.map((l) => [no, l.produk_id, teks_(l.r.nama), teks_(l.r.satuan), l.qty, l.harga, l.diskon, l.harga * l.qty - l.diskon, angka_(l.r.harga_beli)]));
  const antrian = [], stokBaru = [];
  lines.forEach((l) => {
    const keluar = waRef ? 0 : l.qty - l.kurang;   // pesanan WhatsApp: stok sudah dikurangi saat dipesan
    if (keluar > 0) ubahStok_(t, l.r, -keluar, { jenis: 'penjualan', ref: no, user: s.user.username, catatan: l.kurang ? 'stok kurang ' + l.kurang : '', antrian: antrian });
    stokBaru.push({ id: l.produk_id, stok: angka_(l.r.stok) });
  });
  tulisMutasi_(antrian);
  tabBaru_('transaksi').getRange(nBaris, KOLOM_BARU.transaksi.indexOf('status') + 1).setValue('selesai');
  if (s.user.peran !== 'kasir' && h.kotor > 0 && (h.diskon_item + h.diskon_trx) * 100 > h.kotor * cfg.diskon_maks_kasir) audit_(s.user, 'diskon_besar', no, desimal_((h.diskon_item + h.diskon_trx) * 100 / h.kotor, 1) + '% (Rp' + (h.diskon_item + h.diskon_trx) + ') melebihi batas kasir ' + cfg.diskon_maks_kasir + '%');
  const o = barisKeObj_('transaksi', [no, wkt, wkt.slice(0, 10), s.user.username, s.user.nama, jumlahItem, h.kotor, h.diskon_item, h.diskon_trx, h.total, h.pembulatan, h.tagihan,
    metode, bayar, kembali, 'selesai', catatan, idKlien, itemAwal, lines.length, '', '', '', waRef ? 'wa' : 'pos', waRef]);
  const out = hasilTrx_(o, false); out.stok = stokBaru; return out;
}

/* ---------- Pesanan WhatsApp dari halaman toko ----------
 * Saat pelanggan mengirim pesanan, stok langsung dikurangi (jalur lama, petugas "toko-online").
 * Admin/Owner kemudian: (a) mencatatnya sebagai PENJUALAN (stok tidak dikurangi lagi), atau (b) MEMBATALKANNYA (stok dikembalikan). */
function daftarPesananWa_() {
  const sm = tabBaru_('mutasi'), akhir = sm.getLastRow();
  if (akhir < 2) return [];
  const awal = Math.max(2, akhir - 19999);
  const pesanan = {}, urut = [], batal = {};
  sm.getRange(awal, 1, akhir - awal + 1, KOLOM_BARU.mutasi.length).getValues().forEach((r) => {
    const m = barisKeObj_('mutasi', r), j = teks_(m.jenis), ref = teks_(m.ref);
    if (!ref) return;
    if (j === 'penjualan' && teks_(m.user) === 'toko-online') {
      if (!pesanan[ref]) { pesanan[ref] = { ref: ref, waktu: teks_(m.waktu), items: [] }; urut.push(ref); }
      const q = -(Number(m.jumlah) || 0);
      if (q > 0) pesanan[ref].items.push({ produk_id: teks_(m.produk_id), produk: teks_(m.produk), qty: q });
    } else if (j === 'batal_jual' && teks_(m.catatan).indexOf('Pesanan WA') === 0) batal[ref] = 1;
  });
  const st = tabBaru_('transaksi'), a2 = st.getLastRow(), dicatat = {};
  if (a2 > 1) {
    const aw = Math.max(2, a2 - 19999), n = a2 - aw + 1, kol = KOLOM_BARU.transaksi;
    const refs = st.getRange(aw, kol.indexOf('ref_wa') + 1, n, 1).getValues(), stat = st.getRange(aw, kol.indexOf('status') + 1, n, 1).getValues();
    refs.forEach((x, i) => { if (teks_(x[0]) && teks_(stat[i][0]) !== 'batal') dicatat[teks_(x[0])] = 1; });   // transaksi yang dibatalkan melepas pesanannya kembali
  }
  return urut.filter((ref) => !batal[ref] && !dicatat[ref] && pesanan[ref].items.length).map((ref) => pesanan[ref]).reverse();
}
function aksiWaDaftar_() {
  const peta = {}; bacaTab_('produk').baris.forEach((r) => { peta[teks_(r.id)] = r; });
  const daftar = daftarPesananWa_().map((p) => {
    const items = p.items.map((i) => { const r = peta[i.produk_id]; return { produk_id: i.produk_id, produk: i.produk, qty: i.qty, satuan: r ? teks_(r.satuan) : '', harga: r ? angka_(r.harga_jual) : 0, ada: !!r }; });
    return { ref: p.ref, waktu: p.waktu, items: items, perkiraan: items.reduce((a, i) => a + i.qty * i.harga, 0) };
  });
  return { ok: true, pesanan: daftar };
}
function aksiWaBatal_(s, p) {
  const alasan = teks_(p.alasan).slice(0, 120);
  if (alasan.length < 3) return gal_('catatan_wajib');
  const pw = daftarPesananWa_().filter((x) => x.ref === teks_(p.ref))[0];
  if (!pw) return gal_('pesanan_wa_tidak_ada');
  const t = tabProduk_(); const idx = {}; t.baris.forEach((r) => { idx[teks_(r.id)] = r; });
  const antrian = []; let kembali = 0, hilang = 0;
  pw.items.forEach((i) => {
    const r = idx[i.produk_id]; if (!r) { hilang++; return; }
    ubahStok_(t, r, i.qty, { jenis: 'batal_jual', ref: pw.ref, user: s.user.username, catatan: 'Pesanan WA dibatalkan: ' + alasan, antrian: antrian }); kembali += i.qty;
  });
  tulisMutasi_(antrian);
  audit_(s.user, 'wa_batal', pw.ref, kembali + ' unit dikembalikan' + (hilang ? ', ' + hilang + ' produk sudah dihapus' : '') + ': ' + alasan);
  const out = aksiWaDaftar_(); out.dikembalikan = kembali; return out;
}

/* ---------- Riwayat & rincian ---------- */
function aksiTransaksiDaftar_(s, p) {
  const hari = waktu_().slice(0, 10);
  const tanggal = s.user.peran === 'kasir' ? hari : (/^\d{4}-\d{2}-\d{2}$/.test(teks_(p.tanggal)) ? teks_(p.tanggal) : hari);
  let list = trxPadaTanggal_(tanggal).filter((x) => s.user.peran !== 'kasir' || teks_(x.o.kasir) === s.user.username);
  list = list.reverse().slice(0, 300).map((x) => trxPublik_(x.o));
  const sah = list.filter((x) => x.status !== 'batal');
  return { ok: true, tanggal: tanggal, transaksi: list, ringkas: { jumlah: sah.length, total: sah.reduce((a, x) => a + x.tagihan, 0), batal: list.length - sah.length } };
}
function aksiTransaksiDetail_(s, p) {
  const f = trxCari_(teks_(p.no));
  if (!f) return gal_('transaksi_tidak_ada');
  if (!bolehLihatTrx_(s.user, f.o)) return gal_('tidak_berhak');
  return hasilTrx_(f.o, false);
}

/* ---------- Pembatalan (Owner/Admin): stok dikembalikan persis sesuai mutasi penjualan ---------- */
function aksiTransaksiBatal_(s, p) {
  const alasan = teks_(p.alasan).slice(0, 120);
  if (alasan.length < 3) return gal_('catatan_wajib');
  const f = trxCari_(teks_(p.no));
  if (!f) return gal_('transaksi_tidak_ada');
  if (teks_(f.o.status) === 'batal') return gal_('sudah_dibatalkan');
  { const kk = terkunci_(teks_(f.o.tanggal)); if (kk) return galKunci_(teks_(f.o.tanggal), kk); }   // hari sudah dikunci Owner
  const sm = tabBaru_('mutasi'), akhir = sm.getLastRow(), kol = KOLOM_BARU.mutasi;
  const t = tabProduk_(); const idx = {}; t.baris.forEach((r) => { idx[teks_(r.id)] = r; });
  const antrian = []; let kembali = 0, hilang = 0;
  if (akhir > 1) {
    const awal = Math.max(2, akhir - 19999);
    sm.getRange(awal, 1, akhir - awal + 1, kol.length).getValues().forEach((r) => {
      const m = barisKeObj_('mutasi', r);
      if (teks_(m.ref) !== teks_(f.o.no) || teks_(m.jenis) !== 'penjualan' || !(Number(m.jumlah) < 0)) return;
      const prod = idx[teks_(m.produk_id)], qty = -Number(m.jumlah);
      if (!prod) { hilang++; return; }   // produk sudah dihapus: tidak ada stok yang bisa dikembalikan
      ubahStok_(t, prod, qty, { jenis: 'batal_jual', ref: teks_(f.o.no), user: s.user.username, catatan: alasan, antrian: antrian }); kembali += qty;
    });
  }
  tulisMutasi_(antrian);
  const sh = tabBaru_('transaksi'), k = KOLOM_BARU.transaksi;
  sh.getRange(f.baris, k.indexOf('status') + 1).setValue('batal');
  sh.getRange(f.baris, k.indexOf('batal_oleh') + 1, 1, 3).setValues([[s.user.username, waktu_(), alasan]]);
  audit_(s.user, 'transaksi_batal', teks_(f.o.no), 'Rp' + (Number(f.o.tagihan) || 0) + ', ' + kembali + ' unit dikembalikan' + (hilang ? ', ' + hilang + ' produk sudah dihapus' : '') + ': ' + alasan);
  f.o.status = 'batal'; f.o.batal_oleh = s.user.username; f.o.batal_alasan = alasan;
  const out = hasilTrx_(f.o, false); out.dikembalikan = kembali; return out;
}

function ringkasHariIni_(user) {
  const hari = waktu_().slice(0, 10);
  const list = trxPadaTanggal_(hari).filter((x) => user.peran !== 'kasir' || teks_(x.o.kasir) === user.username);
  let jumlah = 0, total = 0, batal = 0;
  list.forEach((x) => { if (teks_(x.o.status) === 'batal') batal++; else { jumlah++; total += Number(x.o.tagihan) || 0; } });
  return { jumlah: jumlah, total: total, batal: batal };
}

/* =====================================================================
 * MODUL 5: KEUANGAN (pengeluaran, pemasukan lain, laporan laba, tutup kas)
 * Penjualan & HPP dihitung dari tab Transaksi/ItemTransaksi (harga modal disalin saat transaksi).
 * Laba bersih = penjualan - HPP + pemasukan lain - pengeluaran OPERASIONAL.
 * "Pembayaran ke supplier" bukan beban operasional (modalnya sudah masuk HPP), tetapi ikut hitungan kas laci.
 * ===================================================================== */
const KAT_KEU = {
  pengeluaran: {
    listrik_air: ['Listrik & air', true], sewa: ['Sewa tempat', true], gaji: ['Gaji & upah', true], transport: ['Transportasi & bensin', true],
    perlengkapan: ['Kemasan & perlengkapan', true], perawatan: ['Perawatan & perbaikan', true], pajak: ['Pajak & retribusi', true], lain: ['Lain-lain', true],
    bayar_supplier: ['Pembayaran ke supplier', false]   // false = bukan beban operasional
  },
  pemasukan: { jasa: ['Jasa & komisi (pulsa, token, dll.)', true], lain: ['Pemasukan lain', true] }
};
const TGL_OK = /^\d{4}-\d{2}-\d{2}$/;
const tglValid_ = (s) => { if (!TGL_OK.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const hariIni_ = () => waktu_().slice(0, 10);
const selisihHari_ = (a, b) => Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86400000);
const bulatNum_ = (v) => Number(v) || 0;

function setelBaru_(k, baris, nama, nilai) {   // tulis satu sel; kolom teks diformat teks dulu
  const c = tabBaru_(k).getRange(baris, KOLOM_BARU[k].indexOf(nama) + 1);
  if (KOLOM_TEKS_BARU[k].indexOf(nama) >= 0) c.setNumberFormat('@');
  c.setValue(nilai);
}
function entriKeu_(o) {
  return { id: teks_(o.id), tanggal: teks_(o.tanggal), jenis: teks_(o.jenis), kategori: teks_(o.kategori), jumlah: bulatNum_(o.jumlah), metode: teks_(o.metode), keterangan: teks_(o.keterangan),
    oleh: teks_(o.oleh), waktu: teks_(o.waktu), status: teks_(o.status), diubah_oleh: teks_(o.diubah_oleh), diubah_waktu: teks_(o.diubah_waktu), batal_alasan: teks_(o.batal_alasan) };
}
const labelKat_ = (jenis, kat) => (KAT_KEU[jenis] && KAT_KEU[jenis][kat] ? KAT_KEU[jenis][kat][0] : kat);

/* ---------- Pengeluaran & pemasukan lain ---------- */
function aksiKeuanganCatat_(s, p) {
  const d = p.entri || {};
  const jenis = teks_(d.jenis); if (!KAT_KEU[jenis]) return gal_('jenis_tidak_valid');
  const kategori = teks_(d.kategori); if (!KAT_KEU[jenis][kategori]) return gal_('kategori_tidak_valid');
  const tanggal = teks_(d.tanggal);
  if (!tglValid_(tanggal) || tanggal > hariIni_() || selisihHari_(tanggal, hariIni_()) > 731) return gal_('tanggal_tidak_valid');
  { const kk = terkunci_(tanggal); if (kk) return galKunci_(tanggal, kk); }
  const jumlah = bulat_(d.jumlah, 1, 1000000000); if (jumlah === null) return gal_('jumlah_tidak_valid');
  const metode = teks_(d.metode); if (METODE_BAYAR.indexOf(metode) < 0) return gal_('metode_tidak_valid');
  const ket = teks_(d.keterangan).slice(0, 120);
  if (kategori === 'lain' && ket.length < 3) return gal_('keterangan_wajib');
  if (!d.id) {
    const n = tabBaru_('keuangan').getLastRow() + 1;
    const id = 'K' + ('000000' + (n - 1)).slice(-6);
    tambahBarisBaru_('keuangan', [[id, tanggal, jenis, kategori, jumlah, metode, ket, s.user.username, waktu_(), 'aktif', '', '', '']]);
    audit_(s.user, 'keuangan_catat', id + ' ' + labelKat_(jenis, kategori), jenis + ' Rp' + jumlah + ' tgl ' + tanggal + (ket ? ': ' + ket : ''));
    return aksiKeuanganDaftar_(s, { dari: tanggal, sampai: tanggal, id: id });
  }
  const t = bacaBaru_('keuangan');
  const r = t.baris.filter((x) => teks_(x.id) === teks_(d.id))[0];
  if (!r) return gal_('entri_tidak_ada');
  if (teks_(r.status) !== 'aktif') return gal_('sudah_dibatalkan');
  { const kk = terkunci_(teks_(r.tanggal)); if (kk) return galKunci_(teks_(r.tanggal), kk); }   // tanggal lama juga harus belum terkunci
  if (teks_(r.jenis) !== jenis) return gal_('jenis_tidak_valid');   // jenis tidak boleh berubah; batalkan dan buat baru
  const baru = { tanggal: tanggal, kategori: kategori, jumlah: jumlah, metode: metode, keterangan: ket };
  const ubah = selisih_(r, baru, Object.keys(baru));
  if (ubah.length) {
    Object.keys(baru).forEach((k) => { if (String(r[k]) !== String(baru[k])) setelBaru_('keuangan', r._baris, k, baru[k]); });
    setelBaru_('keuangan', r._baris, 'diubah_oleh', s.user.username); setelBaru_('keuangan', r._baris, 'diubah_waktu', waktu_());
    audit_(s.user, 'keuangan_ubah', teks_(r.id) + ' ' + labelKat_(jenis, kategori), ubah.join('; '));
  }
  return aksiKeuanganDaftar_(s, { dari: tanggal, sampai: tanggal, id: teks_(r.id) });
}

function aksiKeuanganBatal_(s, p) {
  const alasan = teks_(p.alasan).slice(0, 120);
  if (alasan.length < 3) return gal_('catatan_wajib');
  const t = bacaBaru_('keuangan');
  const r = t.baris.filter((x) => teks_(x.id) === teks_(p.id))[0];
  if (!r) return gal_('entri_tidak_ada');
  if (teks_(r.status) !== 'aktif') return gal_('sudah_dibatalkan');
  { const kk = terkunci_(teks_(r.tanggal)); if (kk) return galKunci_(teks_(r.tanggal), kk); }
  setelBaru_('keuangan', r._baris, 'status', 'batal'); setelBaru_('keuangan', r._baris, 'batal_alasan', alasan);
  setelBaru_('keuangan', r._baris, 'diubah_oleh', s.user.username); setelBaru_('keuangan', r._baris, 'diubah_waktu', waktu_());
  audit_(s.user, 'keuangan_batal', teks_(r.id) + ' ' + labelKat_(teks_(r.jenis), teks_(r.kategori)), 'Rp' + bulatNum_(r.jumlah) + ' tgl ' + teks_(r.tanggal) + ': ' + alasan);
  return aksiKeuanganDaftar_(s, { dari: teks_(r.tanggal), sampai: teks_(r.tanggal), id: teks_(r.id) });
}

function rentangAman_(p, bawaDari) {   // kembalikan {dari, sampai} tervalidasi, atau {galat}
  const hari = hariIni_();
  const sampai = teks_(p.sampai) === '' ? hari : teks_(p.sampai);
  const dari = teks_(p.dari) === '' ? bawaDari : teks_(p.dari);
  if (!tglValid_(dari) || !tglValid_(sampai) || dari > sampai) return { galat: 'rentang_tidak_valid' };
  if (selisihHari_(dari, sampai) > 366) return { galat: 'rentang_terlalu_panjang' };
  return { dari: dari, sampai: sampai };
}

function aksiKeuanganDaftar_(s, p) {
  const rg = rentangAman_(p, hariIni_().slice(0, 8) + '01'); if (rg.galat) return gal_(rg.galat);
  const jenis = teks_(p.jenis);
  const t = bacaBaru_('keuangan');
  let list = t.baris.filter((r) => teks_(r.tanggal) >= rg.dari && teks_(r.tanggal) <= rg.sampai && (!jenis || teks_(r.jenis) === jenis)).map((r) => entriKeu_(r));
  list.sort((a, b) => (a.tanggal === b.tanggal ? (a.id < b.id ? 1 : -1) : (a.tanggal < b.tanggal ? 1 : -1)));
  list = list.slice(0, 500);
  const aktif = list.filter((x) => x.status === 'aktif');
  const jml = (j) => aktif.filter((x) => x.jenis === j).reduce((a, x) => a + x.jumlah, 0);
  return { ok: true, kunci_sampai: kunciSampai_(), dari: rg.dari, sampai: rg.sampai, entri: list, kategori: KAT_KEU, id: p.id || '', total: { pemasukan: jml('pemasukan'), pengeluaran: jml('pengeluaran') } };
}

/* ---------- Pembacaan data untuk laporan (blok baris berurutan menurut waktu) ---------- */
function blokTanggal_(sh, kolTanggal, panjangTanggal, dari, sampai, batasBaris) {   // cari blok baris [a..z] yang tanggalnya dalam rentang
  const akhir = sh.getLastRow(); if (akhir < 2) return null;
  const awal = Math.max(2, akhir - batasBaris + 1);
  const nilai = sh.getRange(awal, kolTanggal, akhir - awal + 1, 1).getValues();
  let a = -1, z = -1;
  for (let i = 0; i < nilai.length; i++) {
    const t = teks_(nilai[i][0]).slice(0, panjangTanggal);
    if (t > sampai) break;
    if (t >= dari) { if (a < 0) a = i; z = i; }
  }
  return a < 0 ? null : { awal: awal + a, n: z - a + 1 };
}
function trxDalamRentang_(dari, sampai) {
  const sh = tabBaru_('transaksi'), kol = KOLOM_BARU.transaksi;
  const b = blokTanggal_(sh, kol.indexOf('tanggal') + 1, 10, dari, sampai, 200000); if (!b) return [];
  return sh.getRange(b.awal, 1, b.n, kol.length).getValues().map((r) => barisKeObj_('transaksi', r)).filter((o) => teks_(o.tanggal) >= dari && teks_(o.tanggal) <= sampai);
}
function itemPerTrx_(list) {
  const peta = {}; const ada = list.filter((o) => bulatNum_(o.item_n) > 0 && bulatNum_(o.item_awal) > 0);
  if (!ada.length) return peta;
  const awal = Math.min.apply(null, ada.map((o) => bulatNum_(o.item_awal)));
  const akhir = Math.max.apply(null, ada.map((o) => bulatNum_(o.item_awal) + bulatNum_(o.item_n) - 1));
  tabBaru_('itemtransaksi').getRange(awal, 1, akhir - awal + 1, KOLOM_BARU.itemtransaksi.length).getValues().forEach((r) => {
    const x = barisKeObj_('itemtransaksi', r), no = teks_(x.no); if (!no) return;
    (peta[no] = peta[no] || []).push({ produk_id: teks_(x.produk_id), produk: teks_(x.produk), satuan: teks_(x.satuan), qty: bulatNum_(x.qty), harga_beli: bulatNum_(x.harga_beli), subtotal: bulatNum_(x.subtotal) });
  });
  return peta;
}
function mutasiDalamRentang_(dari, sampai) {
  const sh = tabBaru_('mutasi'), kol = KOLOM_BARU.mutasi;
  const b = blokTanggal_(sh, kol.indexOf('waktu') + 1, 10, dari, sampai, 20000); if (!b) return [];
  return sh.getRange(b.awal, 1, b.n, kol.length).getValues().map((r) => barisKeObj_('mutasi', r)).filter((o) => teks_(o.waktu).slice(0, 10) >= dari && teks_(o.waktu).slice(0, 10) <= sampai);
}

/* ---------- Susut stok (shrinkage) ----------
 * KERUGIAN : rusak, kadaluarsa, hilang, dan opname yang kurang dari catatan  -> mengurangi laba
 * PEMULIHAN: barang ditemukan, dan opname yang lebih dari catatan            -> menambah laba (mengoreksi kerugian)
 * BUKAN kerugian usaha (hanya informasi): "dipakai sendiri" (pengambilan pemilik) dan "retur ke supplier" (dikembalikan ke pemasok).
 * Nilai = jumlah x harga modal SAAT penyesuaian. Baris lama tanpa modal tersimpan dinilai dengan modal produk sekarang (ditandai estimasi). */
function hitungSusut_(mut) {
  let peta = null;
  const modalSkrg = (id) => { if (!peta) { peta = {}; bacaTab_('produk').baris.forEach((r) => { peta[teks_(r.id)] = angka_(r.harga_beli); }); } return peta[id] || 0; };
  const out = { kerugian: 0, pemulihan: 0, bersih: 0, pribadi: 0, retur: 0, estimasi: 0, per_hari: {}, per_jenis: {} };
  mut.forEach((m) => {
    const j = teks_(m.jenis), jml = Number(m.jumlah) || 0; if (!jml) return;
    if (['rusak', 'kadaluarsa', 'hilang', 'opname', 'temuan', 'pakai_sendiri', 'retur_supplier'].indexOf(j) < 0) return;
    let modal = teks_(m.harga_beli) === '' ? null : Number(m.harga_beli);
    if (modal === null) { modal = modalSkrg(teks_(m.produk_id)); out.estimasi++; }
    const nilai = Math.abs(jml) * modal, tgl = teks_(m.waktu).slice(0, 10);
    if (j === 'pakai_sendiri') { out.pribadi += nilai; return; }
    if (j === 'retur_supplier') { out.retur += nilai; return; }
    const efek = (j === 'temuan' || (j === 'opname' && jml > 0)) ? -nilai : nilai;   // + kerugian, - pemulihan
    if (efek > 0) out.kerugian += efek; else out.pemulihan += -efek;
    out.per_hari[tgl] = (out.per_hari[tgl] || 0) + efek;
    out.per_jenis[j] = (out.per_jenis[j] || 0) + efek;
  });
  out.bersih = out.kerugian - out.pemulihan;
  return out;
}

/* ---------- Laporan keuangan ---------- */
function hitungLaporan_(dari, sampai) {
  const trx = trxDalamRentang_(dari, sampai), item = itemPerTrx_(trx);
  const hari = {}; const h = (t) => hari[t] || (hari[t] = { tanggal: t, transaksi: 0, omzet: 0, hpp: 0, diskon: 0, pemasukan_lain: 0, pengeluaran_operasional: 0, bayar_supplier: 0, susut: 0 });
  const metode = { tunai: 0, qris: 0, transfer: 0 }; const batal = { jumlah: 0, total: 0 }; let tidakTuntas = 0; const waDicatat = { transaksi: 0, omzet: 0 };
  trx.forEach((o) => {
    const st = teks_(o.status);
    if (st === 'batal') { batal.jumlah++; batal.total += bulatNum_(o.tagihan); return; }
    if (st !== 'selesai') { tidakTuntas++; return; }
    const d = h(teks_(o.tanggal));
    d.transaksi++; d.omzet += bulatNum_(o.tagihan); d.diskon += bulatNum_(o.diskon_item) + bulatNum_(o.diskon_trx);
    if (teks_(o.sumber) === 'wa') { waDicatat.transaksi++; waDicatat.omzet += bulatNum_(o.tagihan); }
    if (o.metode in metode) metode[teks_(o.metode)] += bulatNum_(o.tagihan);
    (item[teks_(o.no)] || []).forEach((it) => { d.hpp += it.qty * it.harga_beli; });
  });
  const katP = {}, katM = {};
  bacaBaru_('keuangan').baris.forEach((r) => {
    const tgl = teks_(r.tanggal); if (tgl < dari || tgl > sampai || teks_(r.status) !== 'aktif') return;
    const jml = bulatNum_(r.jumlah), kat = teks_(r.kategori), d = h(tgl);
    if (teks_(r.jenis) === 'pemasukan') { d.pemasukan_lain += jml; katM[kat] = (katM[kat] || 0) + jml; }
    else { katP[kat] = (katP[kat] || 0) + jml; if (KAT_KEU.pengeluaran[kat] && KAT_KEU.pengeluaran[kat][1]) d.pengeluaran_operasional += jml; else d.bayar_supplier += jml; }
  });
  const mut = mutasiDalamRentang_(dari, sampai), susut = hitungSusut_(mut);
  Object.keys(susut.per_hari).forEach((t) => { h(t).susut += susut.per_hari[t]; });
  const harian = Object.keys(hari).sort().map((t) => { const d = hari[t]; d.laba_kotor = d.omzet - d.hpp; d.laba_bersih = d.laba_kotor + d.pemasukan_lain - d.pengeluaran_operasional - d.susut; return d; });
  const sum = (k) => harian.reduce((a, d) => a + d[k], 0);
  const ringkas = { transaksi: sum('transaksi'), omzet: sum('omzet'), hpp: sum('hpp'), laba_kotor: sum('laba_kotor'), diskon: sum('diskon'), pemasukan_lain: sum('pemasukan_lain'),
    pengeluaran_operasional: sum('pengeluaran_operasional'), bayar_supplier: sum('bayar_supplier'), susut_stok: sum('susut'), laba_bersih: sum('laba_bersih') };
  ringkas.margin = ringkas.omzet > 0 ? Math.round(ringkas.laba_kotor * 1000 / ringkas.omzet) / 10 : null;
  const daftarKat = (peta, jenis) => Object.keys(peta).map((k) => ({ kategori: k, label: labelKat_(jenis, k), jumlah: peta[k], operasional: jenis === 'pemasukan' ? true : !!(KAT_KEU.pengeluaran[k] && KAT_KEU.pengeluaran[k][1]) })).sort((a, b) => b.jumlah - a.jumlah);
  const refMasuk = {}, refWa = {}; let nilaiMasuk = 0, unitMasuk = 0, unitWa = 0;
  mut.forEach((m) => {
    const j = teks_(m.jenis), jml = bulatNum_(m.jumlah);
    if (j === 'masuk') { nilaiMasuk += jml * bulatNum_(m.harga_beli); unitMasuk += jml; refMasuk[teks_(m.ref)] = 1; }
    else if (j === 'penjualan' && teks_(m.user) === 'toko-online') { unitWa += -jml; refWa[teks_(m.ref)] = 1; }
  });
  return { ringkas: ringkas, metode: metode, batal: batal, tidak_tuntas: tidakTuntas, pengeluaran_kategori: daftarKat(katP, 'pengeluaran'), pemasukan_kategori: daftarKat(katM, 'pemasukan'),
    pembelian_stok: { nilai: nilaiMasuk, penerimaan: Object.keys(refMasuk).length, unit: unitMasuk }, wa: { pesanan: Object.keys(refWa).length, unit: unitWa },
    wa_dicatat: waDicatat, wa_menunggu: daftarPesananWa_().length, susut: { kerugian: susut.kerugian, pemulihan: susut.pemulihan, bersih: susut.bersih, pribadi: susut.pribadi, retur: susut.retur, estimasi: susut.estimasi, per_jenis: susut.per_jenis }, harian: harian };
}
function aksiLaporanKeuangan_(s, p) {
  const rg = rentangAman_(p, hariIni_().slice(0, 8) + '01'); if (rg.galat) return gal_(rg.galat);
  const out = hitungLaporan_(rg.dari, rg.sampai); out.ok = true; out.dari = rg.dari; out.sampai = rg.sampai; return out;
}

/* ---------- Tutup kas harian ---------- */
function komponenKas_(tanggal) {
  const penjualan = trxPadaTanggal_(tanggal).filter((x) => teks_(x.o.status) === 'selesai' && teks_(x.o.metode) === 'tunai').reduce((a, x) => a + bulatNum_(x.o.tagihan), 0);
  let pemasukan = 0, pengeluaran = 0;
  bacaBaru_('keuangan').baris.forEach((r) => {
    if (teks_(r.tanggal) !== tanggal || teks_(r.status) !== 'aktif' || teks_(r.metode) !== 'tunai') return;
    if (teks_(r.jenis) === 'pemasukan') pemasukan += bulatNum_(r.jumlah); else pengeluaran += bulatNum_(r.jumlah);
  });
  return { penjualan_tunai: penjualan, pemasukan_tunai: pemasukan, pengeluaran_tunai: pengeluaran };
}
function tutupObj_(r) {
  return { id: teks_(r.id), tanggal: teks_(r.tanggal), waktu: teks_(r.waktu), oleh: teks_(r.oleh), modal_awal: bulatNum_(r.modal_awal), penjualan_tunai: bulatNum_(r.penjualan_tunai),
    pemasukan_tunai: bulatNum_(r.pemasukan_tunai), pengeluaran_tunai: bulatNum_(r.pengeluaran_tunai), kas_seharusnya: bulatNum_(r.kas_seharusnya), kas_hitung: bulatNum_(r.kas_hitung),
    selisih: bulatNum_(r.selisih), catatan: teks_(r.catatan) };
}
function aksiKasHitung_(s, p) {
  const tanggal = teks_(p.tanggal) === '' ? hariIni_() : teks_(p.tanggal);
  if (!tglValid_(tanggal) || tanggal > hariIni_()) return gal_('tanggal_tidak_valid');
  const t = bacaBaru_('tutupkas');
  const ada = t.baris.filter((r) => teks_(r.tanggal) === tanggal)[0];
  const sebelum = t.baris.filter((r) => teks_(r.tanggal) < tanggal).sort((a, b) => (teks_(a.tanggal) < teks_(b.tanggal) ? 1 : -1))[0];
  const k = komponenKas_(tanggal);
  const out = { ok: true, kunci_sampai: kunciSampai_(), tanggal: tanggal, komponen: k, modal_awal_usulan: sebelum ? bulatNum_(sebelum.kas_hitung) : 0, tutup: null, berubah: false };
  if (ada) {
    out.tutup = tutupObj_(ada);
    out.berubah = out.tutup.penjualan_tunai !== k.penjualan_tunai || out.tutup.pemasukan_tunai !== k.pemasukan_tunai || out.tutup.pengeluaran_tunai !== k.pengeluaran_tunai;   // angka berubah sejak ditutup (mis. transaksi dibatalkan/entri diubah)
  }
  return out;
}
function aksiKasTutup_(s, p) {
  const tanggal = teks_(p.tanggal);
  if (!tglValid_(tanggal) || tanggal > hariIni_()) return gal_('tanggal_tidak_valid');
  { const kk = terkunci_(tanggal); if (kk) return galKunci_(tanggal, kk); }
  const modal = bulat_(p.modal_awal, 0, 1000000000), hitung = bulat_(p.kas_hitung, 0, 1000000000);
  if (modal === null) return gal_('modal_awal_tidak_valid');
  if (hitung === null) return gal_('kas_hitung_tidak_valid');
  const k = komponenKas_(tanggal);
  const seharusnya = modal + k.penjualan_tunai + k.pemasukan_tunai - k.pengeluaran_tunai, selisihKas = hitung - seharusnya;
  const catatan = teks_(p.catatan).slice(0, 150);
  if (selisihKas !== 0 && catatan.length < 3) return { ok: false, galat: 'catatan_selisih_wajib', selisih: selisihKas };
  const t = bacaBaru_('tutupkas');
  const ada = t.baris.filter((r) => teks_(r.tanggal) === tanggal)[0];
  const nilai = { waktu: waktu_(), oleh: s.user.username, modal_awal: modal, penjualan_tunai: k.penjualan_tunai, pemasukan_tunai: k.pemasukan_tunai, pengeluaran_tunai: k.pengeluaran_tunai,
    kas_seharusnya: seharusnya, kas_hitung: hitung, selisih: selisihKas, catatan: catatan };
  if (ada) {
    const lama = tutupObj_(ada);
    Object.keys(nilai).forEach((c) => setelBaru_('tutupkas', ada._baris, c, nilai[c]));
    audit_(s.user, 'kas_tutup_ulang', tanggal, 'dihitung ' + lama.kas_hitung + ' -> ' + hitung + ', selisih ' + lama.selisih + ' -> ' + selisihKas);
  } else {
    const n = tabBaru_('tutupkas').getLastRow() + 1;
    tambahBarisBaru_('tutupkas', [['T' + ('000000' + (n - 1)).slice(-6), tanggal, nilai.waktu, nilai.oleh, modal, k.penjualan_tunai, k.pemasukan_tunai, k.pengeluaran_tunai, seharusnya, hitung, selisihKas, catatan]]);
    audit_(s.user, 'kas_tutup', tanggal, 'seharusnya ' + seharusnya + ', dihitung ' + hitung + ', selisih ' + selisihKas);
  }
  return aksiKasHitung_(s, { tanggal: tanggal });
}
function aksiKasRiwayat_(s, p) {
  const batas = Math.min(Math.max(angka_(p.limit) || 30, 1), 200);
  const list = bacaBaru_('tutupkas').baris.map(tutupObj_).sort((a, b) => (a.tanggal < b.tanggal ? 1 : -1)).slice(0, batas);
  return { ok: true, riwayat: list };
}

/* =====================================================================
 * MODUL 6: ANALITIK (omzet, tren, produk terlaris, ABC, persediaan, titik impas, saran restok)
 * Setiap angka dihitung dari data transaksi nyata. Rumus:
 *  - Kecepatan jual d  = total terjual / hari efektif (hari kalender, termasuk hari tanpa penjualan)
 *  - Simpangan baku s  = sqrt( (sum(x^2) - n*d^2) / (n-1) )   (x = jumlah terjual per hari, n = hari efektif)
 *  - Titik pesan ulang = d*L + z*s*sqrt(L)      (L = lead time hari, z = 1,65 untuk tingkat layanan 95%)
 *  - Stok target       = titik pesan ulang + d*R (R = hari cakupan); saran beli = ceil(stok target - stok)  bila stok <= titik pesan ulang
 *  - ABC (Pareto) berdasarkan omzet bersih produk: A = hingga 80% kumulatif, B = hingga 95%, C = sisanya
 *  - Titik impas harian = (pengeluaran operasional / hari) / (laba kotor / omzet)
 *  - Perputaran persediaan = harga pokok periode / nilai persediaan sekarang; hari persediaan = nilai persediaan / harga pokok per hari
 * ===================================================================== */
const Z_LAYANAN = 1.65;
const ANALITIK_MAKS_HARI = 92;
const NAMA_HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const geserTgl_ = (t, n) => { const d = new Date(t + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const desimal_ = (v, n) => { const f = Math.pow(10, n); return Math.round(v * f) / f; };
const persenUbah_ = (now, prev) => (prev > 0 ? desimal_((now - prev) * 100 / prev, 1) : null);
const hariDalamRentang_ = (dari, sampai) => { const a = []; for (let t = dari; t <= sampai; t = geserTgl_(t, 1)) a.push(t); return a; };

function awalProduk_() {   // tanggal PEMBUATAN produk (mutasi stok_awal pertama). Produk tanpa catatan itu dianggap lama.
  const sh = tabBaru_('mutasi'), akhir = sh.getLastRow(), peta = {};
  if (akhir < 2) return peta;
  const awal = Math.max(2, akhir - 19999), n = akhir - awal + 1, kol = KOLOM_BARU.mutasi;
  const id = sh.getRange(awal, kol.indexOf('produk_id') + 1, n, 1).getValues(), jn = sh.getRange(awal, kol.indexOf('jenis') + 1, n, 1).getValues(), wk = sh.getRange(awal, kol.indexOf('waktu') + 1, n, 1).getValues();
  const lihat = {};
  for (let i = 0; i < n; i++) { const p = teks_(id[i][0]); if (!p || lihat[p]) continue; lihat[p] = 1; if (teks_(jn[i][0]) === 'stok_awal') peta[p] = teks_(wk[i][0]).slice(0, 10); }
  return peta;
}
function ringkasPeriode_(dari, sampai) {
  const trx = trxDalamRentang_(dari, sampai), item = itemPerTrx_(trx);
  let omzet = 0, n = 0, hpp = 0;
  trx.forEach((o) => { if (teks_(o.status) !== 'selesai') return; n++; omzet += bulatNum_(o.tagihan); (item[teks_(o.no)] || []).forEach((i) => { hpp += i.qty * i.harga_beli; }); });
  return { omzet: omzet, transaksi: n, laba_kotor: omzet - hpp };
}

function hitungAnalitik_(dari, sampai) {
  const hariN = selisihHari_(dari, sampai) + 1;
  const pg = ambilPengaturan_(false), lead = Math.max(1, Number(pg.lead_time_hari) || 3), cakupan = Math.max(1, Number(pg.hari_cakupan) || 7);
  const tgls = hariDalamRentang_(dari, sampai);
  const trx = trxDalamRentang_(dari, sampai), item = itemPerTrx_(trx);
  const hari = {}; tgls.forEach((t) => { hari[t] = { tanggal: t, transaksi: 0, omzet: 0, hpp: 0, laba_kotor: 0 }; });
  const jam = []; for (let i = 0; i < 24; i++) jam.push({ jam: i, transaksi: 0, omzet: 0 });
  const dow = NAMA_HARI.map((n) => ({ nama: n, transaksi: 0, omzet: 0, hari: 0 }));
  const idxDow = (t) => (new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7;
  tgls.forEach((t) => { dow[idxDow(t)].hari++; });
  const produk = {}, kasir = {};
  let omzet = 0, hppTot = 0, nTrx = 0, kotorTot = 0, diskonTot = 0, qtyTot = 0, batalN = 0;
  trx.forEach((o) => {
    const kn = teks_(o.kasir), k = kasir[kn] || (kasir[kn] = { username: kn, nama: teks_(o.kasir_nama) || kn, transaksi: 0, omzet: 0, kotor: 0, diskon: 0, batal: 0 });
    const st = teks_(o.status);
    if (st === 'batal') { k.batal++; batalN++; return; }
    if (st !== 'selesai') return;
    const tgl = teks_(o.tanggal), tagihan = bulatNum_(o.tagihan), dTrx = bulatNum_(o.diskon_trx), dItem = bulatNum_(o.diskon_item), kotor = bulatNum_(o.kotor);
    const its = item[teks_(o.no)] || [], sumSub = its.reduce((a, i) => a + i.subtotal, 0);
    let hppT = 0, qtyT = 0;
    its.forEach((i) => {
      const net = i.subtotal - (sumSub > 0 ? dTrx * i.subtotal / sumSub : 0);   // diskon transaksi dibagi ke barang menurut porsi nilainya
      hppT += i.qty * i.harga_beli; qtyT += i.qty;
      const p = produk[i.produk_id] || (produk[i.produk_id] = { id: i.produk_id, nama: i.produk, satuan: i.satuan, qty: 0, omzet: 0, hpp: 0, harian: {} });
      p.qty += i.qty; p.omzet += net; p.hpp += i.qty * i.harga_beli; p.harian[tgl] = (p.harian[tgl] || 0) + i.qty;
    });
    const d = hari[tgl]; d.transaksi++; d.omzet += tagihan; d.hpp += hppT; d.laba_kotor = d.omzet - d.hpp;
    const jm = parseInt(teks_(o.waktu).slice(11, 13), 10); if (jm >= 0 && jm < 24) { jam[jm].transaksi++; jam[jm].omzet += tagihan; }
    const w = dow[idxDow(tgl)]; w.transaksi++; w.omzet += tagihan;
    k.transaksi++; k.omzet += tagihan; k.kotor += kotor; k.diskon += dItem + dTrx;
    nTrx++; omzet += tagihan; hppTot += hppT; kotorTot += kotor; diskonTot += dItem + dTrx; qtyTot += qtyT;
  });
  const labaKotor = omzet - hppTot, aov = nTrx ? omzet / nTrx : 0;
  const hariAktif = tgls.filter((t) => hari[t].transaksi > 0).length;

  // ----- produk: kecepatan jual, simpangan baku, titik pesan ulang
  const dataProd = ambilData_(true).produk, pm = {}; dataProd.forEach((p) => { pm[p.id] = p; });
  const awal = awalProduk_();
  const daftar = Object.keys(produk).map((id) => {
    const p = produk[id], now = pm[id] || null, tglJual = Object.keys(p.harian).sort();
    let mulai = awal[id] && awal[id] > dari ? awal[id] : dari; if (tglJual.length && tglJual[0] < mulai) mulai = tglJual[0];
    const n = Math.max(1, selisihHari_(mulai, sampai) + 1);
    const rata = p.qty / n; let sumsq = 0; Object.keys(p.harian).forEach((t) => { sumsq += p.harian[t] * p.harian[t]; });
    const sd = n > 1 ? Math.sqrt(Math.max(0, (sumsq - n * rata * rata) / (n - 1))) : 0;
    const rop = rata * lead + Z_LAYANAN * sd * Math.sqrt(lead), target = rop + rata * cakupan;
    const stok = now ? now.stok : null;
    const perlu = stok !== null && stok <= rop;
    const saran = perlu ? Math.max(0, Math.ceil(target - stok)) : 0;
    const laba = p.omzet - p.hpp;
    return { id: id, nama: p.nama, satuan: p.satuan, qty: p.qty, omzet: Math.round(p.omzet), hpp: p.hpp, laba: Math.round(laba), margin: p.omzet > 0 ? desimal_(laba * 100 / p.omzet, 1) : null,
      hari_efektif: n, rata_harian: desimal_(rata, 2), sd_harian: desimal_(sd, 2), stok: stok, hari_stok: stok !== null && rata > 0 ? desimal_(stok / rata, 1) : null,
      rop: desimal_(rop, 1), target: desimal_(target, 1), perlu_restok: perlu, saran_qty: saran, biaya_saran: now ? saran * now.harga_beli : 0, data_cukup: n >= 7, _omzet: p.omzet };
  });
  // ----- ABC / Pareto menurut omzet bersih produk
  const urutOmzet = daftar.slice().sort((a, b) => b._omzet - a._omzet), totalOmzetProduk = urutOmzet.reduce((a, p) => a + p._omzet, 0);
  let kum = 0; const abc = { A: { produk: 0, omzet: 0 }, B: { produk: 0, omzet: 0 }, C: { produk: 0, omzet: 0 } }, kelas = {};
  urutOmzet.forEach((p) => {
    const sebelum = totalOmzetProduk > 0 ? kum / totalOmzetProduk : 0, k = sebelum < 0.8 ? 'A' : (sebelum < 0.95 ? 'B' : 'C');
    kum += p._omzet; kelas[p.id] = { kelas: k, kumulatif: totalOmzetProduk > 0 ? desimal_(kum * 100 / totalOmzetProduk, 1) : 0 };
    abc[k].produk++; abc[k].omzet += p._omzet;
  });
  ['A', 'B', 'C'].forEach((k) => { abc[k].omzet = Math.round(abc[k].omzet); abc[k].persen = totalOmzetProduk > 0 ? desimal_(abc[k].omzet * 100 / totalOmzetProduk, 1) : 0; });
  daftar.forEach((p) => { p.kelas = kelas[p.id].kelas; p.kumulatif = kelas[p.id].kumulatif; delete p._omzet; });
  const terlarisQty = daftar.slice().sort((a, b) => b.qty - a.qty || b.omzet - a.omzet).slice(0, 10);
  const terlarisLaba = daftar.slice().sort((a, b) => b.laba - a.laba).slice(0, 10);
  const restok = daftar.filter((p) => p.perlu_restok).sort((a, b) => (a.hari_stok === null ? 1e9 : a.hari_stok) - (b.hari_stok === null ? 1e9 : b.hari_stok)).slice(0, 20);
  // ----- stok mati (ada stok, tidak terjual di periode, bukan produk baru)
  const mati = dataProd.filter((p) => p.stok > 0 && !(p.id in produk) && !(awal[p.id] && awal[p.id] > dari))
    .map((p) => ({ id: p.id, nama: p.nama, stok: p.stok, satuan: p.satuan, nilai: p.stok * p.harga_beli })).sort((a, b) => b.nilai - a.nilai);
  const stokMati = { jumlah: mati.length, nilai: mati.reduce((a, p) => a + p.nilai, 0), daftar: mati.slice(0, 10) };
  // ----- persediaan
  const nilaiModal = dataProd.reduce((a, p) => a + p.stok * p.harga_beli, 0), nilaiJual = dataProd.reduce((a, p) => a + p.stok * p.harga_jual, 0);
  const batas = angka_(pg.stok_menipis);
  const persediaan = { nilai_modal: nilaiModal, nilai_jual: nilaiJual, potensi_laba: nilaiJual - nilaiModal, produk: dataProd.length,
    habis: dataProd.filter((p) => p.stok <= 0).length, menipis: dataProd.filter((p) => p.stok > 0 && p.stok <= stokMinEfektif_(p.stok_min, batas)).length,
    perputaran: nilaiModal > 0 ? desimal_(hppTot / nilaiModal, 2) : null, perputaran_tahunan: nilaiModal > 0 ? desimal_(hppTot * 365 / hariN / nilaiModal, 1) : null,
    hari_persediaan: hppTot > 0 ? desimal_(nilaiModal / (hppTot / hariN), 1) : null, gmroi_tahunan: nilaiModal > 0 ? desimal_(labaKotor * 365 / hariN / nilaiModal, 2) : null };
  // ----- uang: pengeluaran operasional, susut, titik impas
  let opex = 0; bacaBaru_('keuangan').baris.forEach((r) => {
    const t = teks_(r.tanggal); if (t < dari || t > sampai || teks_(r.status) !== 'aktif' || teks_(r.jenis) !== 'pengeluaran') return;
    if (KAT_KEU.pengeluaran[teks_(r.kategori)] && KAT_KEU.pengeluaran[teks_(r.kategori)][1]) opex += bulatNum_(r.jumlah);
  });
  const susut = hitungSusut_(mutasiDalamRentang_(dari, sampai));
  const rasio = omzet > 0 ? labaKotor / omzet : null, tetapHari = opex / hariN, bep = rasio && rasio > 0 ? tetapHari / rasio : null, rataHari = omzet / hariN;
  const impas = { biaya_tetap_harian: Math.round(tetapHari), margin_rasio: rasio === null ? null : desimal_(rasio, 4), omzet_impas_harian: bep === null ? null : Math.round(bep), omzet_rata_harian: Math.round(rataHari),
    selisih: bep === null ? null : Math.round(rataHari - bep), status: bep === null ? null : (rataHari >= bep ? 'di_atas' : 'di_bawah'), transaksi_impas_harian: bep !== null && aov > 0 ? desimal_(bep / aov, 1) : null };
  // ----- pembanding & proyeksi
  const prevSampai = geserTgl_(dari, -1), prevDari = geserTgl_(dari, -hariN), prev = ringkasPeriode_(prevDari, prevSampai);
  const banding = { dari: prevDari, sampai: prevSampai, omzet: prev.omzet, transaksi: prev.transaksi, laba_kotor: prev.laba_kotor,
    omzet_pct: persenUbah_(omzet, prev.omzet), transaksi_pct: persenUbah_(nTrx, prev.transaksi), laba_kotor_pct: persenUbah_(labaKotor, prev.laba_kotor) };
  let proyeksi = null;
  if (sampai === hariIni_() && dari === sampai.slice(0, 8) + '01') {
    const y = Number(sampai.slice(0, 4)), m = Number(sampai.slice(5, 7)), hb = new Date(Date.UTC(y, m, 0)).getUTCDate(), hl = Number(sampai.slice(8, 10));
    proyeksi = { hari_berlalu: hl, hari_bulan: hb, omzet: Math.round(omzet / hl * hb), laba_kotor: Math.round(labaKotor / hl * hb) };
  }
  const kasirList = Object.keys(kasir).map((u) => { const k = kasir[u]; return { username: k.username, nama: k.nama, transaksi: k.transaksi, omzet: k.omzet, rata: k.transaksi ? Math.round(k.omzet / k.transaksi) : 0,
    diskon: k.diskon, diskon_persen: k.kotor > 0 ? desimal_(k.diskon * 100 / k.kotor, 1) : 0, batal: k.batal }; }).sort((a, b) => b.omzet - a.omzet);
  const ringkas = { omzet: omzet, transaksi: nTrx, aov: Math.round(aov), item_per_transaksi: nTrx ? desimal_(qtyTot / nTrx, 2) : 0, laba_kotor: labaKotor, margin: omzet > 0 ? desimal_(labaKotor * 100 / omzet, 1) : null,
    diskon: diskonTot, diskon_persen: kotorTot > 0 ? desimal_(diskonTot * 100 / kotorTot, 1) : 0, rata_harian: Math.round(rataHari), hari_aktif: hariAktif, batal: batalN, hpp: hppTot };
  const hasil = { dari: dari, sampai: sampai, hari: hariN, param: { lead_time: lead, hari_cakupan: cakupan, z: Z_LAYANAN }, ringkas: ringkas, banding: banding,
    harian: tgls.map((t) => hari[t]), jam: jam, hari_minggu: dow.map((d) => ({ nama: d.nama, hari: d.hari, transaksi: d.transaksi, omzet: d.omzet, rata_omzet: d.hari ? Math.round(d.omzet / d.hari) : 0 })),
    terlaris_qty: terlarisQty, terlaris_laba: terlarisLaba, abc: abc, produk_abc: urutOmzet.slice(0, 30).map((p) => ({ id: p.id, nama: p.nama, kelas: kelas[p.id].kelas, kumulatif: kelas[p.id].kumulatif })),
    restok: restok, stok_mati: stokMati, persediaan: persediaan, impas: impas, proyeksi: proyeksi, kasir: kasirList,
    susut: { kerugian: susut.kerugian, pemulihan: susut.pemulihan, bersih: susut.bersih, pribadi: susut.pribadi, retur: susut.retur, estimasi: susut.estimasi }, opex: opex };
  hasil.saran = buatSaran_(hasil, daftar);
  return hasil;
}

/* Temuan & saran: setiap saran menyertakan ANGKA bukti, supaya pemilik bisa memeriksanya. */
function buatSaran_(a, daftar) {
  const out = [], r = a.ringkas, nama = (l, n) => l.slice(0, n).map((p) => p.nama).join(', ');
  const rp0 = (n) => (n < 0 ? '-' : '') + 'Rp' + String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');   // format rupiah sendiri (tidak bergantung pada toLocaleString)
  if (a.ringkas.hari_aktif < 7) out.push({ tingkat: 'info', kode: 'data_sedikit', judul: 'Data masih sedikit', teks: `Baru ${r.hari_aktif} hari ada penjualan pada periode ini. Rata-rata dan saran restok baru cukup andal setelah minimal 7 hari data.`, bukti: [] });
  const mendesak = a.restok.filter((p) => p.hari_stok !== null && p.hari_stok < a.param.lead_time && p.data_cukup);
  if (mendesak.length) out.push({ tingkat: 'penting', kode: 'restok_mendesak', judul: `Restok segera: ${mendesak.length} produk`, teks: `Stok ${nama(mendesak, 4)} diperkirakan habis sebelum barang pesanan tiba (lead time ${a.param.lead_time} hari).`,
    bukti: mendesak.slice(0, 5).map((p) => `${p.nama}: stok ${p.stok} ÷ ${p.rata_harian}/hari = ${p.hari_stok} hari < ${a.param.lead_time} hari; titik pesan ulang ${p.rop}; saran beli ${p.saran_qty} ${p.satuan}`) });
  const rugi = daftar.filter((p) => p.laba < 0);
  if (rugi.length) out.push({ tingkat: 'penting', kode: 'jual_rugi', judul: `${rugi.length} produk terjual di bawah modal`, teks: `${nama(rugi, 4)} menghasilkan laba negatif. Periksa harga jual atau harga modalnya.`,
    bukti: rugi.slice(0, 5).map((p) => `${p.nama}: omzet ${rp0(p.omzet)} − modal ${rp0(p.hpp)} = ${rp0(p.laba)} (margin ${p.margin}%)`) });
  const tipis = r.margin !== null ? daftar.filter((p) => p.kelas === 'A' && p.margin !== null && p.laba >= 0 && p.margin < r.margin - 5) : [];
  if (tipis.length) out.push({ tingkat: 'info', kode: 'andalan_tipis', judul: 'Produk andalan bermargin tipis', teks: `${nama(tipis, 3)} termasuk penyumbang omzet terbesar (kelas A) tetapi marginnya lebih dari 5 poin di bawah rata-rata toko (${r.margin}%).`,
    bukti: tipis.slice(0, 3).map((p) => { const modalSatuan = p.hpp / p.qty, hargaTarget = modalSatuan / (1 - r.margin / 100); return `${p.nama}: margin ${p.margin}%. Untuk mencapai ${r.margin}% dibutuhkan harga rata-rata ≈ ${rp0(hargaTarget)} (modal ${rp0(modalSatuan)} ÷ ${(1 - r.margin / 100).toFixed(3)})`; }) });
  if (a.impas.status === 'di_bawah') out.push({ tingkat: 'penting', kode: 'di_bawah_impas', judul: 'Penjualan harian di bawah titik impas', teks: `Rata-rata omzet ${rp0(a.impas.omzet_rata_harian)} per hari, padahal titik impas ${rp0(a.impas.omzet_impas_harian)} per hari (kurang ${rp0(-a.impas.selisih)}).`,
    bukti: [`Biaya tetap ${rp0(a.impas.biaya_tetap_harian)}/hari ÷ rasio laba kotor ${(a.impas.margin_rasio * 100).toFixed(1)}% = ${rp0(a.impas.omzet_impas_harian)}/hari`, `Setara ±${a.impas.transaksi_impas_harian} transaksi/hari pada rata-rata ${rp0(r.aov)} per transaksi`] });
  else if (a.impas.status === 'di_atas') out.push({ tingkat: 'baik', kode: 'di_atas_impas', judul: 'Penjualan di atas titik impas', teks: `Rata-rata omzet ${rp0(a.impas.omzet_rata_harian)} per hari, ${rp0(a.impas.selisih)} di atas titik impas ${rp0(a.impas.omzet_impas_harian)} per hari.`, bukti: [] });
  if (a.stok_mati.jumlah) out.push({ tingkat: 'info', kode: 'stok_mati', judul: `Modal tertahan ${rp0(a.stok_mati.nilai)} di ${a.stok_mati.jumlah} produk`, teks: `${nama(a.stok_mati.daftar, 4)} tidak terjual sama sekali selama ${a.hari} hari. Pertimbangkan promo atau berhenti membeli.`,
    bukti: a.stok_mati.daftar.slice(0, 4).map((p) => `${p.nama}: ${p.stok} ${p.satuan} × modal = ${rp0(p.nilai)}`) });
  const hppRef = a.ringkas.hpp;
  if (hppRef > 0 && a.susut.bersih > 0 && a.susut.bersih * 100 / hppRef > 2) out.push({ tingkat: 'penting', kode: 'susut_tinggi', judul: 'Susut stok tinggi', teks: `Kerugian stok bersih ${rp0(a.susut.bersih)} = ${desimal_(a.susut.bersih * 100 / hppRef, 1)}% dari harga pokok penjualan (patokan wajar di bawah 2%).`, bukti: [] });
  const kasirTinggi = a.kasir.filter((k) => k.transaksi >= 3 && k.diskon_persen >= 2 * Math.max(r.diskon_persen, 0.5) && k.diskon_persen >= 3);
  kasirTinggi.forEach((k) => out.push({ tingkat: 'info', kode: 'diskon_kasir', judul: `Diskon tinggi: ${k.nama}`, teks: `Diskon ${k.nama} rata-rata ${k.diskon_persen}% dari penjualan kotor, lebih dari dua kali rata-rata toko (${r.diskon_persen}%).`, bukti: [`${k.transaksi} transaksi, total diskon ${rp0(k.diskon)}`] }));
  const jamRamai = a.jam.slice().sort((x, y) => y.transaksi - x.transaksi)[0];
  if (jamRamai && jamRamai.transaksi > 0 && r.transaksi >= 10) out.push({ tingkat: 'info', kode: 'jam_ramai', judul: `Jam tersibuk ${String(jamRamai.jam).padStart(2, '0')}.00`, teks: `${jamRamai.transaksi} dari ${r.transaksi} transaksi (${desimal_(jamRamai.transaksi * 100 / r.transaksi, 1)}%) terjadi pada jam ini. Pastikan kasir dan stok barang laris siap.`, bukti: [] });
  return out;
}

function aksiAnalitik_(s, p) {
  const hari = hariIni_();
  const rg = rentangAman_(p, geserTgl_(hari, -29)); if (rg.galat) return gal_(rg.galat);
  if (selisihHari_(rg.dari, rg.sampai) + 1 > ANALITIK_MAKS_HARI) return gal_('rentang_analitik_terlalu_panjang');
  const out = hitungAnalitik_(rg.dari, rg.sampai); out.ok = true; return out;
}

/* =====================================================================
 * MODUL 7: AUDIT & KEAMANAN
 * ===================================================================== */

/* ---------- Pembersihan masukan (semua permintaan panel melewati ini) ---------- */
function bersihkan_(v, dalam, maksStr) {
  if (dalam > 6) throw new Error('terlalu_dalam');
  if (typeof v === 'string') {
    if (v.length > maksStr) throw new Error('terlalu_panjang');
    return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');   // buang karakter kontrol; baris baru dan tab tetap
  }
  if (Array.isArray(v)) { if (v.length > 500) throw new Error('terlalu_banyak'); return v.map((x) => bersihkan_(x, dalam + 1, maksStr)); }
  if (v && typeof v === 'object') {
    const k = Object.keys(v); if (k.length > 100) throw new Error('terlalu_banyak');
    const o = {}; k.forEach((n) => { if (n === '__proto__' || n === 'constructor' || n === 'prototype') return; o[n] = bersihkan_(v[n], dalam + 1, maksStr); }); return o;
  }
  return v;
}
function bataskanLaju_(user) {   // maksimal N permintaan per menit per pengguna (bisa diubah lewat properti skrip BATAS_PERMINTAAN_MENIT)
  const lim = Number(PropertiesService.getScriptProperties().getProperty('BATAS_PERMINTAAN_MENIT')) || 150;
  const cache = CacheService.getScriptCache(), kk = 'rl_' + user.id + '_' + Math.floor(Date.now() / 60000);
  const n = Number(cache.get(kk) || 0) + 1; cache.put(kk, String(n), 90);
  return n > lim;
}

/* ---------- Log audit tahan-ubah (rantai hash berkunci rahasia) ---------- */
function rahasiaAudit_() {
  const pr = PropertiesService.getScriptProperties(); let r = pr.getProperty('AUDIT_RAHASIA');
  if (!r) { r = Utilities.getUuid() + Utilities.getUuid(); pr.setProperty('AUDIT_RAHASIA', r); }
  return r;
}
const hashAudit_ = (prev, b) => sha_(rahasiaAudit_() + '|' + prev + '|' + b.map((x) => teks_(x)).join('\u241F'));
function kepalaAudit_() {   // ujung rantai disimpan di properti skrip (tidak bisa diedit dari Sheet)
  const pr = PropertiesService.getScriptProperties(), j = pr.getProperty('AUDIT_HEAD');
  if (j) { try { const o = JSON.parse(j); if (o && typeof o.n === 'number') return o; } catch (err) { /* turunkan ulang */ } }
  const sh = tabBaru_('audit'), akhir = sh.getLastRow(); let n = 0, hash = '';
  if (akhir > 1) sh.getRange(2, 7, akhir - 1, 1).getValues().forEach((r) => { if (teks_(r[0]) !== '') { n++; hash = teks_(r[0]); } });
  return { n: n, hash: hash };
}
function aksiAuditVerifikasi_() {
  const sh = tabBaru_('audit'), akhir = sh.getLastRow();
  const out = { ok: true, aman: true, total: Math.max(0, akhir - 1), berhash: 0, tanpa_hash: 0, rusak: null, ekor: 'cocok' };
  let prev = '', mulai = false;
  if (akhir > 1) {
    const nilai = sh.getRange(2, 1, akhir - 1, 7).getValues();
    for (let i = 0; i < nilai.length; i++) {
      const r = nilai[i], b = r.slice(0, 6), h = teks_(r[6]);
      if (!mulai) { if (h === '') { out.tanpa_hash++; continue; } mulai = true; }
      if (h === '' || h !== hashAudit_(prev, b)) { out.aman = false; out.rusak = { baris: i + 2, waktu: teks_(r[0]), aksi: teks_(r[3]), jenis: h === '' ? 'hash_hilang' : 'isi_atau_urutan_berubah' }; break; }
      prev = h; out.berhash++;
    }
  }
  if (out.aman) { const k = kepalaAudit_(); if (k.n !== out.berhash || k.hash !== prev) { out.aman = false; out.ekor = 'tidak_cocok'; } }
  return out;
}

function aksiAuditDaftar_(s, p) {
  const sh = tabBaru_('audit'), akhir = sh.getLastRow();
  const batas = Math.min(Math.max(angka_(p.limit) || 100, 1), 500);
  const kosong = { ok: true, audit: [], ada_lagi: false, berikut: 0, opsi: { pengguna: [], aksi: [] } };
  if (akhir < 2) return kosong;
  const dari = tglValid_(teks_(p.dari)) ? teks_(p.dari) : '', sampai = tglValid_(teks_(p.sampai)) ? teks_(p.sampai) : '';
  let awal, n;
  if (dari || sampai) { const b = blokTanggal_(sh, 1, 10, dari || '0000-00-00', sampai || '9999-12-31', 200000); if (!b) return kosong; awal = b.awal; n = b.n; }
  else { awal = Math.max(2, akhir - 4999); n = akhir - awal + 1; }
  const nilai = sh.getRange(awal, 1, n, 7).getValues();
  const sebelum = angka_(p.sebelum) || 0, pengguna = teks_(p.username), kegiatan = teks_(p.kegiatan), q = teks_(p.q).toLowerCase();   // 'kegiatan' (bukan 'aksi': itu nama perintah API)
  const hasil = [], optU = {}, optA = {}; let ada = false;
  for (let i = nilai.length - 1; i >= 0; i--) {
    const r = nilai[i], baris = awal + i;
    optU[teks_(r[1])] = 1; optA[teks_(r[3])] = 1;
    if (ada || (sebelum && baris >= sebelum)) continue;
    if (pengguna && teks_(r[1]) !== pengguna) continue;
    if (kegiatan && teks_(r[3]) !== kegiatan) continue;
    if (q && (teks_(r[1]) + ' ' + teks_(r[3]) + ' ' + teks_(r[4]) + ' ' + teks_(r[5])).toLowerCase().indexOf(q) < 0) continue;
    if (hasil.length >= batas) { ada = true; continue; }
    hasil.push({ baris: baris, waktu: teks_(r[0]), username: teks_(r[1]), peran: teks_(r[2]), aksi: teks_(r[3]), target: teks_(r[4]), detail: teks_(r[5]) });
  }
  return { ok: true, audit: hasil, ada_lagi: ada, berikut: hasil.length ? hasil[hasil.length - 1].baris : 0, opsi: { pengguna: Object.keys(optU).sort().slice(0, 60), aksi: Object.keys(optA).sort().slice(0, 80) } };
}

/* ---------- Kunci pembukuan ---------- */
const kunciSampai_ = () => teks_(ambilPengaturan_(false).kunci_sampai);
function terkunci_(tanggal) { const k = kunciSampai_(); return k !== '' && teks_(tanggal) <= k ? k : ''; }
const galKunci_ = (tanggal, k) => ({ ok: false, galat: 'hari_terkunci', tanggal: tanggal, kunci: k });
function setPengaturan_(kunci, nilai) {
  const sh = tabBaru_('pengaturan'); let baris = 0;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach((r, i) => { if (teks_(r[0]) === kunci) baris = i + 2; });
  if (baris) sh.getRange(baris, 2).setNumberFormat('@').setValue(nilai); else sh.appendRow([kunci, nilai]);
}
function aksiKunciAtur_(s, p) {
  const baru = teks_(p.sampai), lama = kunciSampai_();
  if (baru !== '' && (!tglValid_(baru) || baru >= hariIni_())) return gal_('kunci_tanggal_tidak_valid');   // hanya sampai KEMARIN; hari ini masih berjalan
  const membuka = baru < lama;   // '' < tanggal juga benar: menghapus kunci = membuka
  const alasan = teks_(p.alasan).slice(0, 120);
  if (membuka && alasan.length < 3) return gal_('alasan_buka_kunci_wajib');
  if (baru === lama) return aksiKunciStatus_(s, {});
  setPengaturan_('kunci_sampai', baru);
  audit_(s.user, membuka ? 'kunci_dibuka' : 'kunci_pembukuan', baru || '(tanpa kunci)', (lama || '(tanpa kunci)') + ' -> ' + (baru || '(tanpa kunci)') + (alasan ? ': ' + alasan : ''));
  return aksiKunciStatus_(s, {});
}
function aksiKunciStatus_() {
  const hari = hariIni_(), kemarin = geserTgl_(hari, -1), awal = geserTgl_(hari, -31);
  const ada = {}; trxDalamRentang_(awal, kemarin).forEach((o) => { if (teks_(o.status) === 'selesai') ada[teks_(o.tanggal)] = 1; });
  const tutup = {}; bacaBaru_('tutupkas').baris.forEach((r) => { tutup[teks_(r.tanggal)] = 1; });
  return { ok: true, kunci_sampai: kunciSampai_(), belum_ditutup: Object.keys(ada).filter((t) => !tutup[t]).sort(), kemarin: kemarin };
}

/* ---------- Pemeriksaan integritas data ---------- */
function aksiIntegritasPeriksa_() {
  const hasil = [], diperiksa = {};
  const tambah = (kode, judul, status, jumlah, contoh) => hasil.push({ kode: kode, judul: judul, status: status, jumlah: jumlah, contoh: (contoh || []).slice(0, 8) });
  const rp1 = (n) => 'Rp' + String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const mentah = (v) => Number(v) || 0;   // angka_() memotong angka negatif menjadi 0 sehingga akan MENYEMBUNYIKAN stok negatif; pemeriksaan ini harus membaca nilai apa adanya
  const produk = bacaTab_('produk').baris, kategori = bacaTab_('kategori').baris, supplier = bacaTab_('supplier').baris;
  diperiksa.produk = produk.length;
  const idKat = {}; kategori.forEach((r) => { idKat[teks_(r.id).toLowerCase()] = 1; });
  const pm = {}; produk.forEach((r) => { pm[teks_(r.id)] = r; });
  const neg = produk.filter((r) => mentah(r.stok) < 0);
  tambah('stok_negatif', 'Tidak ada stok negatif', neg.length ? 'gagal' : 'lulus', neg.length, neg.map((r) => teks_(r.nama) + ': ' + mentah(r.stok)));
  const cnt = {}, cb = {}; produk.forEach((r) => { cnt[teks_(r.id)] = (cnt[teks_(r.id)] || 0) + 1; const b = teks_(r.barcode); if (b) cb[b] = (cb[b] || 0) + 1; });
  const ganda = Object.keys(cnt).filter((k) => cnt[k] > 1).map((k) => 'ID ' + k).concat(Object.keys(cb).filter((k) => cb[k] > 1).map((k) => 'barcode ' + k));
  tambah('produk_ganda', 'ID dan barcode produk unik', ganda.length ? 'gagal' : 'lulus', ganda.length, ganda);
  const yatim = produk.filter((r) => !idKat[teks_(r.kategori).toLowerCase()]).map((r) => teks_(r.nama) + ' (kategori "' + teks_(r.kategori) + '")')
    .concat(supplier.filter((r) => daftar_(r.kategori).some((k) => !idKat[k])).map((r) => 'supplier ' + teks_(r.nama)));
  tambah('kategori_yatim', 'Semua produk dan supplier merujuk kategori yang ada', yatim.length ? 'gagal' : 'lulus', yatim.length, yatim);
  const rugi = produk.filter((r) => mentah(r.harga_jual) < mentah(r.harga_beli));
  tambah('harga_di_bawah_modal', 'Harga jual tidak di bawah harga modal', rugi.length ? 'peringatan' : 'lulus', rugi.length, rugi.map((r) => teks_(r.nama) + ': jual ' + rp1(mentah(r.harga_jual)) + ' < modal ' + rp1(mentah(r.harga_beli))));
  const sm = tabBaru_('mutasi'), akhirM = sm.getLastRow(), awalM = Math.max(2, akhirM - 19999), kM = KOLOM_BARU.mutasi;
  const mut = akhirM > 1 ? sm.getRange(awalM, 1, akhirM - awalM + 1, kM.length).getValues().map((r) => barisKeObj_('mutasi', r)) : [];
  diperiksa.mutasi = mut.length;
  const akhirProd = {}, putus = [];
  mut.forEach((m) => {
    const id = teks_(m.produk_id); if (!id) return;
    if (id in akhirProd && akhirProd[id] !== Number(m.stok_sebelum)) putus.push(id + ' (' + teks_(m.id) + ')');
    if (Number(m.stok_sesudah) !== Number(m.stok_sebelum) + Number(m.jumlah)) putus.push(id + ' hitungan ' + teks_(m.id));
    akhirProd[id] = Number(m.stok_sesudah);
  });
  const beda = Object.keys(akhirProd).filter((id) => pm[id] && mentah(pm[id].stok) !== akhirProd[id]).map((id) => teks_(pm[id].nama) + ': buku mutasi ' + akhirProd[id] + ', stok di Sheet ' + mentah(pm[id].stok));
  tambah('mutasi_vs_stok', 'Stok di Sheet sama dengan hasil buku mutasi', beda.length ? 'gagal' : 'lulus', beda.length, beda);
  tambah('mutasi_rantai', 'Rantai buku mutasi tidak terputus', putus.length ? 'gagal' : 'lulus', putus.length, putus);
  const trx = trxTerakhir_(3000), listO = trx.map((x) => x.o), item = itemPerTrx_(listO);
  diperiksa.transaksi = trx.length;
  const salah = [], noC = {}, kC = {}, ganda2 = []; let proses = 0;
  trx.forEach((x) => {
    const o = x.o, no = teks_(o.no), n = (v) => Number(v) || 0;
    noC[no] = (noC[no] || 0) + 1; if (noC[no] === 2) ganda2.push('nomor ' + no);
    const kk = teks_(o.kasir) + '|' + teks_(o.id_klien); if (teks_(o.id_klien)) { kC[kk] = (kC[kk] || 0) + 1; if (kC[kk] === 2) ganda2.push('permintaan ' + teks_(o.id_klien)); }
    if (teks_(o.status) === 'proses') proses++;
    const its = item[no] || [], subItem = its.reduce((a, i) => a + i.subtotal, 0), qtyItem = its.reduce((a, i) => a + i.qty, 0);
    if (n(o.total) !== n(o.kotor) - n(o.diskon_item) - n(o.diskon_trx)) salah.push(no + ': total ' + n(o.total) + ' != kotor - diskon');
    else if (n(o.tagihan) !== n(o.total) + n(o.pembulatan)) salah.push(no + ': tagihan != total + pembulatan');
    else if (teks_(o.metode) === 'tunai' ? n(o.kembali) !== n(o.bayar) - n(o.tagihan) : n(o.bayar) !== n(o.tagihan)) salah.push(no + ': bayar/kembalian tidak cocok');
    else if (its.length && subItem !== n(o.kotor) - n(o.diskon_item)) salah.push(no + ': jumlah rincian barang ' + subItem + ' != kotor - diskon barang ' + (n(o.kotor) - n(o.diskon_item)));
    else if (its.length && qtyItem !== n(o.jumlah_item)) salah.push(no + ': jumlah barang tidak cocok');
    else if (!its.length && n(o.item_n) > 0) salah.push(no + ': rincian barang tidak ditemukan');
  });
  tambah('transaksi_hitungan', 'Hitungan setiap transaksi cocok dengan rincian barangnya', salah.length ? 'gagal' : 'lulus', salah.length, salah);
  tambah('transaksi_ganda', 'Nomor transaksi dan permintaan tidak ganda', ganda2.length ? 'gagal' : 'lulus', ganda2.length, ganda2);
  tambah('transaksi_proses', 'Tidak ada transaksi tidak tuntas', proses ? 'peringatan' : 'lulus', proses, proses ? [proses + ' transaksi berstatus "proses". Periksa di Kasir > Riwayat'] : []);
  const refMutTrx = {}; let awalWaktuMut = '';
  mut.forEach((m) => { if (!awalWaktuMut) awalWaktuMut = teks_(m.waktu); if (teks_(m.jenis) === 'penjualan' && /^TRX-/.test(teks_(m.ref))) refMutTrx[teks_(m.ref)] = 1; });
  const tanpaMut = trx.filter((x) => teks_(x.o.sumber) !== 'wa' && ['selesai', 'batal'].indexOf(teks_(x.o.status)) >= 0 && teks_(x.o.waktu) >= awalWaktuMut && !refMutTrx[teks_(x.o.no)]).map((x) => teks_(x.o.no));
  tambah('penjualan_tanpa_mutasi', 'Setiap penjualan punya mutasi stok', tanpaMut.length ? 'peringatan' : 'lulus', tanpaMut.length, tanpaMut.length ? tanpaMut.map((no) => no + ' (wajar bila stok tercatat kosong dan opsi "izinkan" aktif)') : []);
  const noAda = {}; trx.forEach((x) => { noAda[teks_(x.o.no)] = 1; });
  const mutYatim = Object.keys(refMutTrx).filter((r) => !noAda[r] && trx.length && r >= teks_(trx[0].o.no));
  tambah('mutasi_tanpa_transaksi', 'Setiap mutasi penjualan punya transaksi', mutYatim.length ? 'gagal' : 'lulus', mutYatim.length, mutYatim);
  const tk = bacaBaru_('tutupkas').baris, salahKas = [];
  tk.forEach((r) => { const n = (v) => Number(v) || 0;
    if (n(r.kas_seharusnya) !== n(r.modal_awal) + n(r.penjualan_tunai) + n(r.pemasukan_tunai) - n(r.pengeluaran_tunai)) salahKas.push(teks_(r.tanggal) + ': kas seharusnya tidak cocok');
    else if (n(r.selisih) !== n(r.kas_hitung) - n(r.kas_seharusnya)) salahKas.push(teks_(r.tanggal) + ': selisih tidak cocok'); });
  diperiksa.tutup_kas = tk.length;
  tambah('tutup_kas_hitungan', 'Hitungan tutup kas konsisten', salahKas.length ? 'gagal' : 'lulus', salahKas.length, salahKas);
  const ownerAktif = bacaBaru_('pengguna').baris.filter((r) => teks_(r.peran) === 'owner' && teks_(r.aktif) === 'ya').length;
  tambah('owner_aktif', 'Ada minimal satu Owner aktif', ownerAktif ? 'lulus' : 'gagal', ownerAktif ? 0 : 1, []);
  const au = aksiAuditVerifikasi_();
  tambah('audit_rantai', 'Log audit tidak diubah (rantai keaslian)', au.aman ? 'lulus' : 'gagal', au.aman ? 0 : 1, au.aman ? [] : [au.rusak ? 'baris ' + au.rusak.baris + ' (' + au.rusak.aksi + '): ' + au.rusak.jenis : 'ujung rantai tidak cocok (ada baris yang dihapus dari akhir log)']);
  const ringkas = { gagal: hasil.filter((h) => h.status === 'gagal').length, peringatan: hasil.filter((h) => h.status === 'peringatan').length, lulus: hasil.filter((h) => h.status === 'lulus').length };
  return { ok: true, waktu: waktu_(), diperiksa: diperiksa, pemeriksaan: hasil, ringkas: ringkas };
}

/* ---------- Sesi aktif ---------- */
function aksiSesiDaftar_() {
  const sekarang = Date.now(), perUser = {};
  bacaBaru_('sesi').baris.forEach((r) => { if (Number(r.kedaluwarsa) < sekarang) return; const id = teks_(r.user_id), o = perUser[id] || (perUser[id] = { sesi: 0, terakhir: 0 }); o.sesi++; o.terakhir = Math.max(o.terakhir, Number(r.dibuat) || 0); });
  const daftar = bacaBaru_('pengguna').baris.map((u) => { const o = perUser[teks_(u.id)] || { sesi: 0, terakhir: 0 };
    return { id: teks_(u.id), username: teks_(u.username), nama: teks_(u.nama), peran: teks_(u.peran), aktif: teks_(u.aktif) === 'ya', sesi: o.sesi, masuk_terakhir: o.terakhir ? Utilities.formatDate(new Date(o.terakhir), ZONA, 'yyyy-MM-dd HH:mm:ss') : '' }; });
  return { ok: true, pengguna: daftar };
}
function aksiSesiCabut_(s, p) {
  const u = bacaBaru_('pengguna').baris.filter((r) => teks_(r.id) === teks_(p.id))[0];
  if (!u) return gal_('pengguna_tidak_ada');
  cabutSesiUser_(teks_(u.id), teks_(u.id) === s.user.id ? s.hash : '');   // untuk akun sendiri, sesi yang sedang dipakai dipertahankan
  audit_(s.user, 'sesi_cabut', teks_(u.username), teks_(u.id) === s.user.id ? 'perangkat lain' : 'semua perangkat');
  return aksiSesiDaftar_();
}

/* ---------- Cadangan (salinan Spreadsheet ke Google Drive) ---------- */
const JUMLAH_CADANGAN = 30;
const AWALAN_CADANGAN = 'Cadangan Warung Ucox ';
function folderCadangan_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('FOLDER_CADANGAN');
  if (id) { try { return DriveApp.getFolderById(id); } catch (err) { /* folder terhapus: buat ulang */ } }
  const f = DriveApp.createFolder('Warung Ucox - Cadangan'); props.setProperty('FOLDER_CADANGAN', f.getId()); return f;
}
function buatCadangan_(cara, user) {
  const folder = folderCadangan_(), w = waktu_();
  const nama = AWALAN_CADANGAN + w.slice(0, 10) + ' ' + w.slice(11, 16).replace(':', '') + ' (' + cara + ')';
  const salin = DriveApp.getFileById(SpreadsheetApp.getActive().getId()).makeCopy(nama, folder);
  PropertiesService.getScriptProperties().setProperty('CADANGAN_TERAKHIR', w);
  const semua = [], it = folder.getFiles();
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf(AWALAN_CADANGAN) === 0) semua.push({ f: f, t: f.getDateCreated().getTime() }); }
  semua.sort((a, b) => b.t - a.t);
  let dibuang = 0; semua.slice(JUMLAH_CADANGAN).forEach((x) => { x.f.setTrashed(true); dibuang++; });   // hanya salinan kita sendiri yang dibuang
  audit_(user, cara === 'otomatis' ? 'cadangan_otomatis' : 'cadangan_buat', nama, dibuang ? dibuang + ' cadangan lama dibuang (simpan ' + JUMLAH_CADANGAN + ' terbaru)' : '');
  return { nama: nama, id: salin.getId(), url: salin.getUrl(), waktu: w, dibuang: dibuang };
}
function aksiCadanganBuat_(s) {
  try { const c = buatCadangan_('manual', s.user); return Object.assign({ ok: true }, c); } catch (err) { return gal_('drive_belum_diizinkan'); }
}
function aksiCadanganDaftar_() {
  const daftar = []; let otomatis = null;
  try { const it = folderCadangan_().getFiles(); while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf(AWALAN_CADANGAN) === 0) daftar.push({ nama: f.getName(), id: f.getId(), url: f.getUrl(), t: f.getDateCreated().getTime(), ukuran_kb: Math.round(f.getSize() / 1024) }); } }
  catch (err) { return gal_('drive_belum_diizinkan'); }
  daftar.sort((a, b) => b.t - a.t);
  try { otomatis = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'cadanganOtomatis'); } catch (err) { otomatis = null; }   // null = izin pemicu belum diberikan
  return { ok: true, cadangan: daftar.slice(0, 40).map((d) => ({ nama: d.nama, id: d.id, url: d.url, waktu: Utilities.formatDate(new Date(d.t), ZONA, 'yyyy-MM-dd HH:mm:ss'), ukuran_kb: d.ukuran_kb })),
    terakhir: PropertiesService.getScriptProperties().getProperty('CADANGAN_TERAKHIR') || '', otomatis: otomatis, simpan: JUMLAH_CADANGAN };
}
function cadanganOtomatis() {   // dijalankan pemicu harian; memakai kunci yang sama agar tidak menyalin di tengah penulisan
  const lock = LockService.getScriptLock(), sistem = { username: 'sistem', peran: 'sistem' };
  try { lock.waitLock(60000); } catch (err) { return; }
  try { buatCadangan_('otomatis', sistem); }
  catch (err) { try { audit_(sistem, 'cadangan_gagal', '', String(err.message || err).slice(0, 200)); } catch (e2) { /* tidak ada yang bisa dilakukan */ } }
  finally { lock.releaseLock(); }
}
function pasangCadanganHarian() {
  ScriptApp.getProjectTriggers().forEach((t) => { if (t.getHandlerFunction() === 'cadanganOtomatis') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cadanganOtomatis').timeBased().everyDays(1).atHour(2).create();
  SpreadsheetApp.getUi().alert('Cadangan otomatis aktif: setiap hari sekitar pukul 02.00 salinan Spreadsheet disimpan di folder "Warung Ucox - Cadangan" di Google Drive (disimpan ' + JUMLAH_CADANGAN + ' terbaru).');
}
function lepasCadanganHarian() {
  ScriptApp.getProjectTriggers().forEach((t) => { if (t.getHandlerFunction() === 'cadanganOtomatis') ScriptApp.deleteTrigger(t); });
  SpreadsheetApp.getUi().alert('Cadangan otomatis dimatikan.');
}

/* ---------- Bangun ulang rantai audit (setelah memulihkan data dari cadangan) ---------- */
function bangunRantaiAudit_() {   // menghitung ulang tanda keaslian SELURUH log dari isi saat ini dan menyimpan ujung rantai baru
  const sh = tabBaru_('audit'), akhir = sh.getLastRow(); let prev = '', n = 0;
  if (akhir > 1) {
    const hs = sh.getRange(2, 1, akhir - 1, 6).getValues().map((r) => { if (teks_(r[0]) === '') return ['']; prev = hashAudit_(prev, r); n++; return [prev]; });
    sh.getRange(2, 7, hs.length, 1).setNumberFormat('@').setValues(hs);
  }
  PropertiesService.getScriptProperties().setProperty('AUDIT_HEAD', JSON.stringify({ n: n, hash: prev }));
  audit_({ username: 'editor-sheet', peran: 'sistem' }, 'rantai_dibangun_ulang', '', n + ' baris dihitung ulang; perubahan sebelum ini tidak lagi terdeteksi');
  return n;
}
function bangunUlangRantaiAudit() {   // menu Sheets; hanya dijalankan oleh editor Spreadsheet
  const ui = SpreadsheetApp.getUi();
  const j = ui.alert('Bangun ulang rantai audit', 'Gunakan HANYA setelah memulihkan data dari cadangan atau setelah Anda sengaja memperbaiki baris log.\n\nSemua tanda keaslian dihitung ulang dari isi log saat ini, sehingga perubahan SEBELUM ini tidak lagi terdeteksi. Kejadian ini dicatat di log. Lanjutkan?', ui.ButtonSet.YES_NO);
  if (j !== ui.Button.YES) return;
  const lock = LockService.getScriptLock();
  try { lock.waitLock(30000); } catch (err) { ui.alert('Server sedang sibuk. Coba lagi sebentar lagi.'); return; }
  try { const n = bangunRantaiAudit_(); ui.alert('Selesai. ' + n + ' baris log dirantai ulang.'); } finally { lock.releaseLock(); }
}
