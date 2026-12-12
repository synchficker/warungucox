# Warung Ucox — Tahap 7: Audit & Keamanan (tahap terakhir)

Seluruh tujuh modul kini selesai. Tahap ini menambah perlindungan data: **log audit tahan-ubah**, **pemeriksaan integritas**, **kunci pembukuan**,
**validasi masukan dan pembatasan laju**, **kebijakan sandi**, **pengelolaan sesi**, dan **cadangan ke Google Drive**.
Panduan Tahap 1 sampai 6 tetap berlaku.

## Pembaruan yang perlu dipasang (urut)

1. **Ganti isi `Code.gs`** di Apps Script, lalu *Save*.
2. **Deploy ulang:** *Deploy > Manage deployments > pensil > Version: New version > Deploy*. URL tetap sama.
3. Muat ulang Google Sheet. Tab **Audit** otomatis mendapat kolom `hash` di ujung kanan (baris lama tidak diubah dan ditandai "tanpa hash").
4. **Unggah seluruh isi folder** ke website.
5. Owner: buka **Lainnya > Keamanan** dan klik **Cadangkan sekarang**. (Bila muncul pesan izin Drive, jalankan menu *Warung Ucox > Izinkan akses Drive* satu kali.)
6. **Cadangan harian otomatis:** di Google Sheets pilih *Warung Ucox > Aktifkan cadangan harian otomatis*. Google akan meminta **izin baru** (mengelola pemicu waktu). Setujui. Setiap hari sekitar pukul 02.00 salinan Spreadsheet dibuat dan 30 terbaru disimpan.

## Keputusan tentang cadangan

Anda belum memilih antara otomatis dan manual, jadi **keduanya tersedia**. Manual cukup untuk memulai tanpa izin tambahan; otomatis ikut mencegah kelalaian (cadangan yang bergantung pada ingatan cenderung terlewat).
Beranda Owner memperingatkan bila cadangan terakhir lebih dari 7 hari atau belum pernah dibuat. Bila ingin manual saja, cukup jangan aktifkan pemicu otomatis.

## Yang baru

**Log audit tahan-ubah.** Setiap baris Audit membawa tanda keaslian yang dirantai dengan baris sebelumnya dan memakai **kunci rahasia yang hanya ada di server** (properti skrip, tidak terlihat dari Sheet).
Ujung rantai juga disimpan di luar Sheet. Hasilnya, orang yang hanya punya akses edit Sheet tidak bisa diam-diam **mengedit, menghapus, menyisipkan, atau memangkas** log, bahkan bila ia menghitung ulang seluruh rantai dengan algoritma yang sama (tidak punya kuncinya).
*Audit > Log aktivitas > Periksa sekarang* memverifikasi dan menunjuk baris pertama yang tidak cocok.
Log juga bisa dicari (pengguna, kegiatan, tanggal, kata kunci), dimuat bertahap, dan diunduh sebagai CSV. Diskon yang melebihi batas kasir (oleh Admin/Owner) kini ikut tercatat.

**Pemeriksaan integritas data** (*Audit > Integritas data*, Owner dan Admin). Mencocokkan: stok di Sheet dengan buku mutasi, rantai mutasi, hitungan setiap transaksi dengan rincian barangnya, nomor transaksi ganda, penjualan tanpa mutasi stok,
hitungan tutup kas, ID/barcode ganda, rujukan kategori, harga di bawah modal, Owner aktif, dan keaslian log. Berguna untuk mendeteksi data yang diubah langsung di Sheet.

**Kunci pembukuan** (*Lainnya > Keamanan*, Owner). Mengunci semua tanggal sampai hari tertentu (paling akhir kemarin). Tanggal terkunci tidak bisa lagi: membatalkan transaksi, mencatat/mengubah/membatalkan catatan kas, atau menutup kas. Laporan tetap terbaca.
Membuka atau memundurkan kunci **wajib beralasan** dan tercatat. Layar mengingatkan hari yang ada penjualan tetapi belum ditutup kasnya. Saran: tutup kas, lalu kunci setiap awal pekan atau bulan.

**Validasi dan pembatasan.** Semua isian dibersihkan dari karakter kontrol; isian yang terlalu panjang, terlalu dalam, atau terlalu banyak ditolak; maksimal 150 permintaan per menit per pengguna (bisa diubah lewat properti skrip `BATAS_PERMINTAAN_MENIT`).
Kata sandi umum (123456, password, huruf sama semua) dan yang sama dengan username ditolak.

**Sesi aktif.** Owner melihat siapa saja yang sedang masuk dan bisa mengeluarkan seseorang dari semua perangkat (misalnya ponsel hilang atau staf berhenti).

**Kunci transaksi bersamaan.** Sudah ada sejak awal untuk panel dan halaman toko (satu transaksi diproses pada satu waktu; bila antre terlalu lama, jawabannya "sibuk, coba lagi" tanpa menulis apa pun). Tahap ini memastikan pemeriksaannya lewat uji dan menerapkan kunci yang sama pada cadangan otomatis dan reset sandi darurat.

## Memulihkan dari cadangan

Cadangan adalah salinan penuh Spreadsheet di folder **Warung Ucox - Cadangan** (Google Drive Anda). Ada dua skenario:

**A. Memulihkan sebagian data (paling umum, misalnya satu tab rusak).** Buka cadangan yang tepat, klik kanan tab yang diperlukan > *Salin ke > Spreadsheet yang ada* > pilih Spreadsheet toko, lalu ganti tab lama (hapus yang lama dan beri nama tab salinan persis seperti semula, tanpa "Salinan dari").
Setelah memulihkan tab **Audit** atau bila ujung rantai log tidak cocok, jalankan menu *Warung Ucox > Bangun ulang rantai audit (setelah pemulihan)*. Ini menghitung ulang seluruh tanda keaslian dan mencatat kejadiannya di log; perubahan sebelum saat itu tidak lagi terdeteksi, jadi gunakan hanya setelah pemulihan yang sah.

**B. Memulihkan seluruhnya ke Spreadsheet baru.** Buka cadangan, gunakan sebagai Spreadsheet toko baru (skrip terikat ikut tersalin), lalu *Deploy > New deployment* (aplikasi web) dan ganti `sheetsUrl` di `config.js` dengan URL baru.
Pengaturan rahasia tidak ikut tersalin (sepengetahuan saya, properti skrip tidak ikut disalin bersama berkas; belum saya uji di Google): jalankan *Atur kunci sinkron*, *Izinkan akses Drive*, aktifkan lagi cadangan otomatis, dan jalankan *Bangun ulang rantai audit*. Pengguna dan kata sandi ikut tersalin karena disimpan di tab Pengguna.

Latih langkah A satu kali pada salinan uji sebelum Anda benar-benar membutuhkannya.

## Batasan yang jujur

1. **Pelindung log ini menghentikan penyuntingan diam-diam dari Sheet, bukan dari orang yang menguasai proyek Apps Script atau akun Google Anda.** Siapa pun yang bisa membuka skrip dapat membaca kunci rahasia. Batasi akses edit Sheet dan skrip hanya untuk pemilik.
2. **Siapa pun dengan akses edit Sheet masih bisa mengubah data transaksi, stok, dan keuangan.** Fitur ini membuat perubahan itu **ketahuan** lewat pemeriksaan integritas, tetapi tidak mencegahnya. Pemeriksaan hanya menjangkau 3.000 transaksi dan 20.000 mutasi terakhir.
3. **Cadangan memuat daftar pengguna dan hash kata sandi.** Folder cadangan harus tetap pribadi. Cadangan otomatis hanya berjalan bila Anda mengaktifkannya dan memberi izin.
4. **Cadangan pertama bisa lambat** (salinan Spreadsheet besar butuh beberapa detik) dan bergantung pada kuota Google Drive Anda.
5. **Kunci pembukuan tidak mengunci stok.** Penyesuaian stok dan barang masuk dicatat pada hari berjalan dan tidak terpengaruh.
6. **Pembatasan laju per pengguna, bukan per alamat IP** (Apps Script tidak menyediakan IP). Percobaan masuk sudah punya pembatas sendiri sejak Tahap 1.
7. Beberapa perilaku Google (pemicu waktu, penyalinan properti, kuota) tidak dapat diuji dari lingkungan pengembangan saya; semuanya diuji terhadap tiruan layanan. Mohon uji cadangan manual dan otomatis sekali di Sheet asli.

## Penutup seluruh proyek

Tujuh modul selesai: Autentikasi & Peran, Master Data, Inventaris, POS, Keuangan, Analitik, dan Audit & Keamanan. Folder `dev/` berisi uji otomatis untuk backend dan satu uji layar (butuh Playwright):

```
node dev/uji-code-gs.js        # umum: Tahap 1 sampai 4
node dev/uji-keuangan.js       # keuangan, susut stok, pesanan WhatsApp
node dev/uji-analitik.js       # rumus analitik terhadap hitungan independen
node dev/uji-keamanan.js       # audit, integritas, kunci, cadangan
node dev/uji-layar-tahap7.js   # layar (Playwright)
```
