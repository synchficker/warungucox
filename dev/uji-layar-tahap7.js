const { chromium } = require('/home/claude/.npm-global/lib/node_modules/playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.resolve(__dirname, '..');   // jalankan: node dev/uji-layar-tahap7.js (butuh Playwright + Chromium)
const mock = require(root + '/dev/mock-gas.js');
const tipe = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]); const f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': tipe[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
}).listen(8093);
const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
let lolos = 0, gagal = 0; const cek = (n, ok, info = '') => { if (ok) { lolos++; console.log('  ok  ', n); } else { gagal++; console.log('  GAGAL', n, info); } };

(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const buatCtx = async (w = 390, h = 844) => {
    const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, acceptDownloads: true });
    await c.route('https://script.google.com/**', (route) => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = r.method() === 'POST' ? mock.post(JSON.parse(r.postData())) : mock.get(Object.fromEntries(new URL(r.url()).searchParams));
      route.fulfill({ status: 200, headers: cors, body: JSON.stringify(body) });
    });
    return c;
  };
  const errs = [];
  const buka = async (c) => { const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); }); return p; };
  const masuk = async (p, u, s) => { await p.goto('http://localhost:8093/panel.html'); await p.waitForSelector('form[data-form=login]'); await p.fill('input[name=username]', u); await p.fill('input[name=sandi]', s); await p.click('button[type=submit]'); };
  const menu = async (p, ke) => { if (await p.locator(`#p-nav button[data-ke=${ke}]`).count()) await p.click(`#p-nav button[data-ke=${ke}]`); else { await p.click('#p-nav button[data-ke=lainnya]'); await p.click(`#p-main [data-aksi=pindah][data-ke=${ke}]`); } };
  const api = (tok, aksi, o = {}) => mock.post(Object.assign({ aksi, token: tok }, o));
  const login = (u, p) => mock.post({ aksi: 'login', username: u, sandi: p }).token;

  const o = mock.post({ aksi: 'setup_owner', kunci: 'KunciRahasia123', username: 'ucox', nama: 'Pak Ucox', sandi: 'rahasia1' }); const tO = o.token;
  api(tO, 'pengguna_simpan', { pengguna: { nama: 'Budi Admin', username: 'budi', peran: 'admin', sandi: 'budiSem1' } });
  api(tO, 'pengguna_simpan', { pengguna: { nama: 'Siti Kasir', username: 'siti', peran: 'kasir', sandi: 'sitiSem1' } });
  let t = login('budi', 'budiSem1'); api(t, 'ganti_sandi', { lama: 'budiSem1', baru: 'budiBaru1' }); t = login('siti', 'sitiSem1'); api(t, 'ganti_sandi', { lama: 'sitiSem1', baru: 'sitiBaru1' });
  const A = api(tO, 'produk_simpan', { produk: { nama: 'Produk A', kategori: 'beras', satuan: 'pcs', harga_beli: 6000, harga_jual: 10000, stok: 50, barcode: '8990000000011' } }).id;
  const B = api(tO, 'produk_simpan', { produk: { nama: 'Produk B', kategori: 'beras', satuan: 'pcs', harga_beli: 2000, harga_jual: 2500, stok: 80 } }).id;
  const tS = login('siti', 'sitiBaru1');
  api(tS, 'transaksi_buat', { trx: { id_klien: 'e7-1-abcdefgh', metode: 'tunai', items: [{ produk_id: A, qty: 2 }], bayar: 20000 } });
  api(tO, 'keuangan_catat', { entri: { jenis: 'pengeluaran', kategori: 'listrik_air', jumlah: 5000, tanggal: new Date().toISOString().slice(0, 10), metode: 'tunai' } });
  mock.post({ kunci: 'KunciRahasia123', ops: [{ opId: 'wa-e7-1', aksi: 'jual', item: [{ id: B, qty: 3 }] }] });
  const stok = (id) => api(tO, 'master_ambil').produk.find((x) => x.id === id).stok;

  const ow = await buka(await buatCtx()); await masuk(ow, 'ucox', 'rahasia1'); await ow.waitForSelector('h2:has-text("Halo, Pak Ucox")');
  console.log('Navigasi & Beranda');
  cek('nav Owner: Beranda, Kasir, Data, Stok, Keuangan, Lainnya', JSON.stringify(await ow.$$eval('#p-nav button', (x) => x.map((e) => e.textContent.trim()))) === JSON.stringify(['Beranda', 'Kasir', 'Data', 'Stok', 'Keuangan', 'Lainnya']));
  await ow.click('#p-nav button[data-ke=lainnya]'); await ow.waitForSelector('text=Menu lainnya');
  const isiLain = await ow.$$eval('#p-main [data-aksi=pindah]', (x) => x.map((e) => e.dataset.ke));
  cek('Lainnya memuat Pengguna, Pengaturan, Audit, Analitik, Keamanan, Akun', ['pengguna', 'pengaturan', 'audit', 'analitik', 'keamanan', 'akun'].every((k) => isiLain.includes(k)), isiLain.join(','));
  await ow.click('#p-nav button[data-ke=dashboard]'); await ow.waitForSelector('text=Data toko belum pernah dicadangkan'); cek('Beranda Owner memperingatkan belum ada cadangan', true);

  console.log('Keamanan: cadangan');
  await ow.click('button:has-text("Data toko belum pernah dicadangkan")'); await ow.waitForSelector('[data-status-cadangan]');
  cek('status "belum pernah ada cadangan"; cadangan otomatis belum aktif', /Belum pernah ada cadangan/.test(await ow.textContent('[data-status-cadangan]')) && /belum aktif/.test(await ow.textContent('[data-status-otomatis]')));
  await ow.click('[data-aksi=km-cadang]'); await ow.waitForFunction(() => /Cadangan terakhir hari ini/.test(document.querySelector('[data-status-cadangan]').textContent));
  cek('cadangan manual: salinan di Drive tiruan, muncul di daftar dengan tautan Buka', Object.values(mock.berkas).some((f) => /^Cadangan Warung Ucox .*\(manual\)$/.test(f.name)) && (await ow.locator('#area-km a:has-text("Buka")').count()) === 1);
  mock.jalankan('pasangCadanganHarian'); await ow.reload(); await ow.waitForSelector('[data-status-otomatis]'); cek('setelah pemicu dipasang: "aktif"', /aktif/.test(await ow.textContent('[data-status-otomatis]')) && !/belum aktif/.test(await ow.textContent('[data-status-otomatis]')));

  console.log('Keamanan: kunci pembukuan');
  const kemarin = await ow.getAttribute('input[name=sampai]', 'max'); const hariIni = new Date().toISOString().slice(0, 10);
  cek('batas tanggal kunci = kemarin', /^\d{4}-\d{2}-\d{2}$/.test(kemarin) && kemarin < hariIni, kemarin);
  await ow.fill('input[name=sampai]', kemarin); await ow.click('form[data-form=kunci] button[type=submit]'); await ow.waitForFunction(() => /terkunci sampai/.test(document.querySelector('[data-status-kunci]').textContent));
  cek('pembukuan terkunci sampai kemarin', mock.sheets.Pengaturan.data.some((r) => r && r[0] === 'kunci_sampai' && r[1] === kemarin));
  await ow.click('[data-aksi=km-buka]'); await ow.waitForFunction(() => /Isi alasan/.test(document.querySelector('[data-galat]').textContent)); cek('membuka kunci tanpa alasan ditolak di layar', true);
  await ow.fill('input[name=alasan]', 'uji buka kunci'); await ow.click('[data-aksi=km-buka]'); await ow.waitForFunction(() => /Belum ada kunci/.test(document.querySelector('[data-status-kunci]').textContent)); cek('dibuka dengan alasan', true);
  await ow.fill('input[name=sampai]', kemarin); await ow.click('form[data-form=kunci] button[type=submit]'); await ow.waitForFunction(() => /terkunci sampai/.test(document.querySelector('[data-status-kunci]').textContent));

  console.log('Keuangan pada hari terkunci');
  await ow.click('#p-nav button[data-ke=keuangan]'); await ow.waitForSelector('[data-aksi=tab-ku]'); await ow.click('[data-aksi=tab-ku][data-tab=kas]'); await ow.waitForSelector('input[data-ku-kas=tanggal]');
  await ow.fill('input[data-ku-kas=tanggal]', kemarin); await ow.waitForFunction(() => /Tanggal ini terkunci/.test(document.getElementById('area-ku').textContent)); cek('tutup kas pada hari terkunci: banner kunci & tombol tutup kas tidak ada', (await ow.locator('form[data-form=kas] button[type=submit]').count()) === 0);
  await ow.click('[data-aksi=tab-ku][data-tab=catatan]'); await ow.waitForSelector('[data-aksi=ku-catat]'); await ow.click('[data-aksi=ku-catat]'); await ow.waitForSelector('form[data-form=entri]');
  cek('formulir catatan baru: tanggal paling awal = sehari setelah kunci', (await ow.getAttribute('input[name=tanggal]', 'min')) === hariIni, await ow.getAttribute('input[name=tanggal]', 'min')); await ow.click('[data-aksi=tutup]');
  cek('server menolak catatan di hari terkunci walau UI dilewati', (await ow.evaluate(async (k) => (await api('keuangan_catat', { entri: { jenis: 'pengeluaran', kategori: 'sewa', jumlah: 1, tanggal: k, metode: 'tunai' } }).catch((e) => e.kode)), kemarin)) === 'hari_terkunci');

  console.log('Audit: log');
  await menu(ow, 'audit'); await ow.waitForSelector('#isi-au li'); const nAwal = await ow.locator('#isi-au li').count(); cek('log aktivitas tampil', nAwal >= 5, nAwal);
  await ow.selectOption('select[data-au=kegiatan]', 'cadangan_buat'); await ow.waitForFunction(() => document.querySelectorAll('#isi-au li').length === 1); cek('filter kegiatan "Cadangan manual" = 1 baris', /Cadangan manual/.test(await ow.textContent('#isi-au')));
  await ow.waitForSelector('[data-aksi=au-reset]:not(.hidden)'); cek('tombol "Atur ulang" muncul begitu filter dipilih', true);
  await ow.click('[data-aksi=au-reset]'); await ow.waitForFunction((n) => document.querySelectorAll('#isi-au li').length >= n - 1, nAwal); await ow.fill('#cari-au', 'kunci'); await ow.waitForFunction(() => /dikunci|dibuka/.test(document.getElementById('isi-au').textContent) && document.querySelectorAll('#isi-au li').length <= 6); cek('pencarian kata kunci', true);
  await ow.fill('#cari-au', ''); await ow.waitForTimeout(600);
  const [unduh] = await Promise.all([ow.waitForEvent('download'), ow.click('[data-aksi=au-csv]')]); const csv = fs.readFileSync(await unduh.path(), 'utf8'); cek('CSV log terunduh dengan judul kolom', /^\uFEFF"Waktu";"Pengguna";"Peran";"Kegiatan";"Target";"Detail"/.test(csv) && /audit-\d{4}-\d{2}-\d{2}\.csv/.test(unduh.suggestedFilename()));
  await ow.click('[data-aksi=au-verifikasi]'); await ow.waitForSelector('[data-hasil-verifikasi=aman]'); cek('verifikasi keaslian: log utuh', true);
  const asli = JSON.parse(JSON.stringify(mock.sheets.Audit.data)); mock.sheets.Audit.data[3][5] = 'dipalsukan';
  await ow.click('[data-aksi=au-verifikasi]'); await ow.waitForSelector('[data-hasil-verifikasi=rusak]'); cek('log yang diedit di Sheet terdeteksi di layar, menyebut baris 4', /Log TIDAK utuh/.test(await ow.textContent('[data-hasil-verifikasi=rusak]')) && /baris 4/.test(await ow.textContent('[data-hasil-verifikasi=rusak]')));
  console.log('Audit: integritas');
  await ow.click('[data-aksi=tab-au][data-tab=integritas]'); await ow.click('[data-aksi=int-jalankan]'); await ow.waitForSelector('[data-cek=audit_rantai]');
  cek('integritas menandai "rantai audit" gagal saat log dipalsukan', (await ow.getAttribute('[data-cek=audit_rantai]', 'data-status')) === 'gagal' && (await ow.textContent('[data-ringkas=gagal]')).trim() === '1');
  mock.sheets.Audit.data = asli; await ow.click('[data-aksi=int-jalankan]'); await ow.waitForFunction(() => document.querySelector('[data-ringkas=gagal]') && document.querySelector('[data-ringkas=gagal]').textContent.trim() === '0');
  cek('setelah dipulihkan: 0 gagal, 13+ pemeriksaan', (await ow.locator('[data-cek]').count()) >= 13);
  const stokA = mock.sheets.Produk.data.find((r) => r && r[0] === A), lamaA = stokA[6]; stokA[6] = lamaA + 9;
  await ow.click('[data-aksi=int-jalankan]'); await ow.waitForFunction(() => document.querySelector('[data-cek=mutasi_vs_stok]') && document.querySelector('[data-cek=mutasi_vs_stok]').dataset.status === 'gagal'); cek('stok yang diubah langsung di Sheet terdeteksi di layar', /Produk A: buku mutasi/.test(await ow.textContent('[data-cek=mutasi_vs_stok]'))); stokA[6] = lamaA;

  console.log('Analitik, Kasir, Pesanan WA (regresi)');
  await menu(ow, 'analitik'); await ow.waitForSelector('#area-an section'); cek('Analitik memuat bagian-bagian utama', (await ow.locator('#area-an section').count()) >= 9);
  await ow.click('#p-nav button[data-ke=pos]'); await ow.waitForSelector('[data-aksi=pos-tambah]');
  await ow.click(`[data-aksi=pos-tambah][data-id=${A}]`); await ow.click('[data-aksi=pos-keranjang]'); await ow.click('#modal-isi [data-aksi=pos-bayar]'); await ow.click('[data-aksi=uang-cepat]:first-child'); await ow.click('#btn-bayar'); await ow.waitForSelector('#struk-cetak');
  cek('penjualan di Kasir: struk tampil dan stok berkurang', /TRX-\d{6}-00\d/.test(await ow.textContent('#struk-cetak')) && stok(A) === 50 - 2 - 1); await ow.click('[data-aksi=tutup]');
  const stokB0 = stok(B); await ow.click('[data-aksi=pos-wa]'); await ow.waitForSelector('[data-aksi=wa-detail]'); await ow.click('[data-aksi=wa-detail]'); await ow.click('[data-aksi=wa-catat]'); await ow.click('#modal-isi [data-aksi=pos-bayar]'); await ow.click('[data-aksi=uang-cepat]:first-child'); await ow.click('#btn-bayar'); await ow.waitForSelector('#struk-cetak');
  cek('pesanan WA dicatat sebagai penjualan tanpa mengurangi stok lagi', stok(B) === stokB0 && api(tO, 'transaksi_daftar', {}).transaksi.some((x) => x.sumber === 'wa')); await ow.click('[data-aksi=tutup]');
  const nBefore = mock.sheets.Audit.data.length;
  cek('diskon besar oleh Owner tercatat di Audit', (() => { api(tO, 'transaksi_buat', { trx: { id_klien: 'e7-d-abcdefgh', metode: 'tunai', items: [{ produk_id: A, qty: 1 }], diskon_trx: { jenis: 'persen', nilai: 40 }, bayar: 99999 } }); return api(tO, 'audit_daftar', { kegiatan: 'diskon_besar' }).audit.length === 1 && mock.sheets.Audit.data.length > nBefore; })());

  console.log('Hak akses');
  const k = await buka(await buatCtx()); await masuk(k, 'siti', 'sitiBaru1'); await k.waitForSelector('h2:has-text("Halo, Siti")');
  cek('nav Kasir: Beranda, Kasir, Akun', JSON.stringify(await k.$$eval('#p-nav button', (x) => x.map((e) => e.textContent.trim()))) === JSON.stringify(['Beranda', 'Kasir', 'Akun']));
  await k.goto('http://localhost:8093/panel.html#keamanan'); await k.waitForSelector('h2:has-text("Halo, Siti")'); cek('Kasir membuka #keamanan -> dialihkan ke Beranda', true);
  cek('server menolak Kasir untuk keamanan/audit/cadangan', await k.evaluate(async () => { const r = []; for (const x of ['audit_verifikasi', 'integritas_periksa', 'kunci_atur', 'cadangan_buat', 'sesi_daftar', 'audit_daftar']) r.push(await api(x, {}).catch((e) => e.kode)); return r.every((v) => v === 'tidak_berhak'); }));
  const ad = await buka(await buatCtx()); await masuk(ad, 'budi', 'budiBaru1'); await ad.waitForSelector('h2:has-text("Halo, Budi")');
  await ad.click('#p-nav button[data-ke=lainnya]'); const lainAdmin = await ad.$$eval('#p-main [data-aksi=pindah]', (x) => x.map((e) => e.dataset.ke));
  cek('Admin: punya Audit & Analitik, tanpa Keamanan/Pengguna/Pengaturan', lainAdmin.includes('audit') && lainAdmin.includes('analitik') && !lainAdmin.includes('keamanan') && !lainAdmin.includes('pengguna') && !lainAdmin.includes('pengaturan'), lainAdmin.join(','));
  cek('Admin ditolak untuk kunci pembukuan & cadangan; boleh verifikasi & integritas', await ad.evaluate(async () => (await api('kunci_atur', { sampai: '' }).catch((e) => e.kode)) === 'tidak_berhak' && (await api('cadangan_buat').catch((e) => e.kode)) === 'tidak_berhak' && (await api('audit_verifikasi')).ok === true && (await api('integritas_periksa')).ok === true));
  await ad.click('#p-main [data-aksi=pindah][data-ke=audit]'); await ad.waitForSelector('#isi-au li'); cek('Admin melihat log yang sama', (await ad.locator('#isi-au li').count()) >= 5);

  console.log('Sesi');
  await ow.click('#p-nav button[data-ke=lainnya]'); await ow.click('#p-main [data-aksi=pindah][data-ke=keamanan]'); await ow.waitForSelector('[data-aksi=km-cabut]');
  cek('daftar sesi memuat Kasir yang sedang masuk', api(tO, 'sesi_daftar').pengguna.find((x) => x.username === 'siti').sesi >= 1);
  const idSiti = api(tO, 'sesi_daftar').pengguna.find((x) => x.username === 'siti').id;
  await ow.click(`[data-aksi=km-cabut][data-id="${idSiti}"]`); await ow.click('[data-aksi=konfirmasi-ya]'); await ow.waitForFunction((id) => !document.querySelector(`[data-aksi=km-cabut][data-id="${id}"]`), idSiti);
  cek('sesi Kasir dicabut: tombol hilang dan server menolak token lama', api(tO, 'sesi_daftar').pengguna.find((x) => x.username === 'siti').sesi === 0);
  await k.reload(); await k.waitForSelector('form[data-form=login]'); cek('Kasir yang sesinya dicabut harus masuk lagi', true);

  console.log('Tata letak');
  for (const [w, h] of [[390, 844], [1100, 800]]) {
    await ow.setViewportSize({ width: w, height: h });
    for (const ke of ['audit', 'keamanan', 'analitik']) { await menu(ow, ke); await ow.waitForTimeout(500); cek(`${ke} tanpa scroll horizontal (${w}px)`, !(await ow.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))); }
  }
  await ow.setViewportSize({ width: 390, height: 844 }); await menu(ow, 'keamanan'); await ow.waitForSelector('[data-status-kunci]'); await ow.screenshot({ path: '/tmp/t7-keamanan.png' });
  await menu(ow, 'audit'); await ow.waitForSelector('#isi-au'); await ow.screenshot({ path: '/tmp/t7-audit.png' });
  cek('tidak ada galat JavaScript di konsol', errs.length === 0, errs.join(' | '));
  console.log(`\n${lolos} lolos, ${gagal} gagal`); await b.close(); srv.close(); process.exit(gagal ? 1 : 0);
})().catch((e) => { console.error('E2E ERROR', e.message); process.exit(2); });
