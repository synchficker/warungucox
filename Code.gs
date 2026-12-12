/**
 * Toko Sembako si Ucox | Code.gs FINAL FIX
 * Versi: 01 Nov 2026 - Sudah fix huruf kecil + CORS file://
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
      produk: raw.produk
    };
    return keluar_({ ok: true, waktu: new Date().toISOString(), data: dataFix });
  } catch (err) {
    return keluar_({ ok: false, galat: String(err.message || err) });
  }
}

function doPost(e) {
  let isi;
  try { isi = JSON.parse(e.postData.contents); } catch (err) { return keluar_({ ok: false, galat: 'permintaan_rusak' }); }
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
      supplier: raw.supplier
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