/* Warung Ucox | panel/audit.js | Audit (Owner & Admin): log aktivitas yang bisa dicari, keaslian log (rantai hash), pemeriksaan integritas data */

const LABEL_AUDIT = {
  login: ['Masuk', 'log-in', 'text-biru'], logout: ['Keluar', 'log-out', 'text-stone-500'],
  login_gagal: ['Gagal masuk', 'shield-alert', 'text-tomat'], login_ditolak: ['Masuk ditolak', 'shield-alert', 'text-tomat'],
  akses_ditolak: ['Akses ditolak', 'ban', 'text-tomat'], setup_owner: ['Akun Owner dibuat', 'crown', 'text-amber-600'],
  pengguna_tambah: ['Pengguna ditambah', 'user-plus', 'text-biru'], pengguna_ubah: ['Pengguna diubah', 'user-cog', 'text-biru'],
  pengguna_reset_sandi: ['Reset kata sandi', 'key-round', 'text-amber-600'], reset_sandi_darurat: ['Reset darurat (Sheets)', 'key-round', 'text-amber-600'],
  ganti_sandi: ['Ganti kata sandi', 'key-round', 'text-biru'], pengaturan_ubah: ['Pengaturan toko', 'settings-2', 'text-biru'],
  produk_tambah: ['Produk ditambah', 'package-plus', 'text-biru'], produk_ubah: ['Produk diubah', 'package', 'text-biru'], produk_hapus: ['Produk dihapus', 'package-x', 'text-tomat'],
  kategori_tambah: ['Kategori ditambah', 'layout-grid', 'text-biru'], kategori_ubah: ['Kategori diubah', 'layout-grid', 'text-biru'], kategori_hapus: ['Kategori dihapus', 'layout-grid', 'text-tomat'],
  supplier_tambah: ['Supplier ditambah', 'truck', 'text-biru'], supplier_ubah: ['Supplier diubah', 'truck', 'text-biru'], supplier_hapus: ['Supplier dihapus', 'truck', 'text-tomat'],
  gambar_unggah: ['Foto produk diunggah', 'image-plus', 'text-biru'],
  barang_masuk: ['Barang masuk', 'package-plus', 'text-biru'], stok_sesuaikan: ['Penyesuaian stok', 'clipboard-check', 'text-amber-600'], stok_min_ubah: ['Stok minimum diubah', 'triangle-alert', 'text-biru'],
  transaksi_batal: ['Transaksi dibatalkan', 'undo-2', 'text-tomat'], diskon_besar: ['Diskon melebihi batas kasir', 'tag', 'text-amber-600'],
  keuangan_catat: ['Catatan kas', 'notebook-pen', 'text-biru'], keuangan_ubah: ['Catatan kas diubah', 'notebook-pen', 'text-amber-600'], keuangan_batal: ['Catatan kas dibatalkan', 'undo-2', 'text-tomat'],
  wa_batal: ['Pesanan WhatsApp dibatalkan', 'message-circle', 'text-tomat'],
  kas_tutup: ['Tutup kas', 'vault', 'text-biru'], kas_tutup_ulang: ['Tutup kas ulang', 'vault', 'text-amber-600'],
  kunci_pembukuan: ['Pembukuan dikunci', 'lock-keyhole', 'text-biru'], kunci_dibuka: ['Kunci pembukuan dibuka', 'lock-open', 'text-tomat'],
  cadangan_buat: ['Cadangan manual', 'database-backup', 'text-biru'], cadangan_otomatis: ['Cadangan otomatis', 'database-backup', 'text-biru'], cadangan_gagal: ['Cadangan GAGAL', 'shield-alert', 'text-tomat'],
  sesi_cabut: ['Sesi dicabut', 'monitor-smartphone', 'text-amber-600'], rantai_dibangun_ulang: ['Rantai audit dibangun ulang', 'badge-check', 'text-amber-600']
};
const labelAu = (k) => (LABEL_AUDIT[k] || [k, 'activity', 'text-stone-500']);
const AU = { tab: 'log', f: { dari: '', sampai: '', username: '', kegiatan: '', q: '' }, data: [], ada: false, berikut: 0, opsi: { pengguna: [], aksi: [] }, verif: null, integ: null, sibuk: false };
let timerCariAu = 0;

VIEW.audit = {
  judul: 'Audit', ikon: 'shield-check', izin: 'audit', grup: 'lainnya', judulPanjang: 'Audit & integritas', info: 'Log aktivitas, keaslian log, pemeriksaan data',
  async html() { AU.tab = 'log'; AU.data = []; AU.verif = null; AU.integ = null; await muatLogAu(true); return kerangkaAu(); }
};
async function muatLogAu(ulang) {
  const r = await api('audit_daftar', Object.assign({ limit: 50, sebelum: ulang ? 0 : AU.berikut }, AU.f));
  AU.data = ulang ? r.audit : AU.data.concat(r.audit); AU.ada = r.ada_lagi; AU.berikut = r.berikut; AU.opsi = r.opsi;
}
function kerangkaAu() {
  const tabs = [['log', 'Log aktivitas', 'file-search'], ['integritas', 'Integritas data', 'list-checks']];
  return `<div class="mx-auto max-w-[480px] px-4 pt-5 md:max-w-3xl"><h2 class="font-display text-xl font-extrabold">Audit</h2>
    <div class="mt-3 flex gap-1 rounded-full bg-stone-200/70 p-1" role="tablist">${tabs.map((t) => `<button type="button" role="tab" aria-selected="${t[0] === AU.tab}" data-aksi="tab-au" data-tab="${t[0]}"
      class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-sm font-bold transition ${t[0] === AU.tab ? 'bg-white text-biru shadow-sm' : 'text-stone-500'}">${ic(t[2], 'w-4 h-4')}${t[1]}</button>`).join('')}</div>
    <div id="area-au" class="mt-4">${AU.tab === 'integritas' ? isiIntegritas() : isiLogAu()}</div></div>`;
}
function segarAu() { if (S.rute === 'audit' && $('area-au')) { $('area-au').innerHTML = AU.tab === 'integritas' ? isiIntegritas() : isiLogAu(); icons(); } }
AKSI['tab-au'] = (el) => { AU.tab = el.dataset.tab; $('p-main').innerHTML = kerangkaAu(); icons(); };

const opsiAu = (daftar, pilih, kosong, label) => `<option value="">${kosong}</option>${daftar.map((x) => `<option value="${esc(x)}" ${x === pilih ? 'selected' : ''}>${esc(label ? label(x) : x)}</option>`).join('')}`;
const barisAudit = (a) => {
  const l = labelAu(a.aksi);
  return `<li class="flex items-start gap-3 py-3">
    <span class="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-stone-100 ${l[2]}">${ic(ikonAman(l[1]), 'w-4 h-4')}</span>
    <span class="min-w-0 flex-1">
      <span class="block text-sm font-bold">${esc(l[0])}${a.target ? ` <span class="font-semibold text-stone-500">${esc(a.target)}</span>` : ''}</span>
      ${a.detail ? `<span class="block break-words text-xs text-stone-500">${esc(a.detail)}</span>` : ''}
      <span class="block text-[11px] text-stone-400">${esc(a.waktu)} &middot; ${esc(a.username)}${a.peran && a.peran !== '-' ? ' (' + esc(a.peran) + ')' : ''}</span>
    </span></li>`;
};
function daftarLogAu() {
  return AU.data.length ? `<ul class="divide-y divide-stone-100">${AU.data.map(barisAudit).join('')}</ul>${AU.ada ? `<button type="button" data-aksi="au-lagi" class="mb-3 mt-1 w-full rounded-full border border-stone-200 py-2.5 text-sm font-bold text-biru">Muat lebih banyak</button>` : `<p class="py-3 text-center text-xs text-stone-400">${AU.data.length} aktivitas ditampilkan</p>`}`
    : kartuKosong('search-x', 'Tidak ada aktivitas', 'Ubah atau atur ulang filter.');
}
function isiLogAu() {
  const f = AU.f, aktif = Object.values(f).some((v) => v !== '');
  const v = AU.verif;
  const hasilV = !v ? '' : v.aman
    ? `<p data-hasil-verifikasi="aman" class="mt-2 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">${ic('badge-check', 'mt-0.5 h-4 w-4 shrink-0')}<span>Log utuh: ${v.berhash} baris terantai dan cocok dengan ujung rantai yang tersimpan di luar Sheet.${v.tanpa_hash ? ` ${v.tanpa_hash} baris lama (sebelum fitur ini) tidak bertanda dan tidak ikut diperiksa.` : ''}</span></p>`
    : `<p data-hasil-verifikasi="rusak" class="mt-2 flex items-start gap-2 rounded-xl bg-tomat/10 px-3 py-2 text-sm font-semibold text-tomat">${ic('shield-alert', 'mt-0.5 h-4 w-4 shrink-0')}<span><b>Log TIDAK utuh.</b> ${v.rusak ? `Ketidakcocokan pertama di baris ${v.rusak.baris} (${esc(v.rusak.aksi)}, ${esc(v.rusak.waktu)}): ${v.rusak.jenis === 'hash_hilang' ? 'tanda keaslian hilang' : 'isi atau urutan berubah'}.` : 'Ujung log tidak cocok: ada baris yang dihapus dari akhir log.'} Periksa riwayat edit Google Sheet (Berkas &gt; Riwayat versi).</span></p>`;
  return `
  <section class="rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,.08)] ring-1 ring-stone-900/5">
    <div class="flex items-center justify-between gap-2"><h3 class="flex items-center gap-2 font-display text-base font-extrabold">${ic('badge-check', 'w-5 h-5 text-biru')}Keaslian log</h3>
      <button type="button" data-aksi="au-verifikasi" ${AU.sibuk ? 'disabled' : ''} class="rounded-full border border-biru px-3.5 py-1.5 text-sm font-bold text-biru disabled:opacity-40">${AU.sibuk ? 'Memeriksa...' : 'Periksa sekarang'}</button></div>
    <p class="mt-1 text-xs text-stone-500">Setiap baris log dirantai dengan tanda keaslian yang memakai kunci rahasia di server. Mengedit, menghapus, atau menyisipkan baris langsung di Google Sheet akan ketahuan.</p>${hasilV}
  </section>
  <section class="mt-3 rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,.08)] ring-1 ring-stone-900/5">
    <div class="flex items-center justify-between"><h3 class="flex items-center gap-2 font-display text-base font-extrabold">${ic('funnel', 'w-5 h-5 text-biru')}Filter</h3>
      <span class="flex gap-3"><button type="button" data-aksi="au-reset" class="text-sm font-bold text-stone-500 ${aktif ? '' : 'hidden'}">Atur ulang</button><button type="button" data-aksi="au-csv" class="inline-flex items-center gap-1 text-sm font-bold text-biru">${ic('download', 'w-4 h-4')} CSV</button></span></div>
    <div class="mt-2 grid grid-cols-2 gap-2">
      <label class="block text-xs font-semibold text-stone-500">Dari<input type="date" data-au="dari" value="${esc(f.dari)}" class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-base font-semibold text-stone-800"></label>
      <label class="block text-xs font-semibold text-stone-500">Sampai<input type="date" data-au="sampai" value="${esc(f.sampai)}" class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-base font-semibold text-stone-800"></label>
      <label class="block text-xs font-semibold text-stone-500">Pengguna<select data-au="username" class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-base font-semibold text-stone-800">${opsiAu(AU.opsi.pengguna, f.username, 'Semua')}</select></label>
      <label class="block text-xs font-semibold text-stone-500">Kegiatan<select data-au="kegiatan" class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-base font-semibold text-stone-800">${opsiAu(AU.opsi.aksi, f.kegiatan, 'Semua', (k) => labelAu(k)[0])}</select></label>
    </div>
    <div class="relative mt-2"><span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">${ic('search', 'w-5 h-5')}</span>
      <input id="cari-au" type="search" autocomplete="off" value="${esc(f.q)}" placeholder="Cari target atau detail" class="h-11 w-full rounded-full border border-stone-200 bg-white pl-11 pr-4 text-base"></div>
  </section>
  <div id="isi-au" class="mt-3 rounded-2xl bg-white px-4 shadow-[0_1px_3px_rgba(16,24,40,.08)] ring-1 ring-stone-900/5">${daftarLogAu()}</div>`;
}
function tampilkanReset() { const r = document.querySelector('[data-aksi=au-reset]'); if (r) r.classList.toggle('hidden', !Object.values(AU.f).some((v) => v !== '')); }
async function ulangLogAu() { tampilkanReset(); const a = $('isi-au'); if (a) { a.innerHTML = memuatHtml; icons(); } try { await muatLogAu(true); } catch (e) { toast(pesanGalat(e), true); } const b = $('isi-au'); if (b) { b.innerHTML = daftarLogAu(); icons(); } }
document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.au; if (!k) return; AU.f[k] = e.target.value; ulangLogAu(); });
document.addEventListener('input', (e) => { if (e.target.id !== 'cari-au') return; AU.f.q = e.target.value; clearTimeout(timerCariAu); timerCariAu = setTimeout(ulangLogAu, 350); });
AKSI['au-reset'] = () => { AU.f = { dari: '', sampai: '', username: '', kegiatan: '', q: '' }; segarAu(); ulangLogAu(); };
AKSI['au-lagi'] = async () => { try { await muatLogAu(false); const b = $('isi-au'); if (b) { b.innerHTML = daftarLogAu(); icons(); } } catch (e) { toast(pesanGalat(e), true); } };
AKSI['au-verifikasi'] = async () => { AU.sibuk = true; segarAu(); try { AU.verif = await api('audit_verifikasi'); } catch (e) { toast(pesanGalat(e), true); } AU.sibuk = false; segarAu(); };
AKSI['au-csv'] = async () => {
  try {
    const r = await api('audit_daftar', Object.assign({ limit: 500 }, AU.f));
    const baris = [['Waktu', 'Pengguna', 'Peran', 'Kegiatan', 'Target', 'Detail'], ...r.audit.map((a) => [a.waktu, a.username, a.peran, labelAu(a.aksi)[0], a.target, a.detail])];
    const csv = '\uFEFF' + baris.map((b) => b.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `audit-${hariIniKu()}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast(`${r.audit.length} baris log diunduh${r.ada_lagi ? ' (500 terbaru)' : ''}.`);
  } catch (e) { toast(pesanGalat(e), true); }
};

const STATUS_INT = { lulus: ['badge-check', 'text-emerald-700', 'bg-emerald-50'], peringatan: ['triangle-alert', 'text-amber-700', 'bg-amber-50'], gagal: ['circle-alert', 'text-tomat', 'bg-tomat/10'] };
function isiIntegritas() {
  const r = AU.integ;
  const kepala2 = `<section class="rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,.08)] ring-1 ring-stone-900/5">
    <h3 class="flex items-center gap-2 font-display text-base font-extrabold">${ic('list-checks', 'w-5 h-5 text-biru')}Pemeriksaan integritas data</h3>
    <p class="mt-1 text-sm text-stone-600">Mencocokkan buku mutasi dengan stok, hitungan setiap transaksi dengan rincian barangnya, penomoran, tutup kas, rujukan data, dan keaslian log. Berguna untuk mendeteksi data yang diubah langsung di Google Sheet.</p>
    <button type="button" data-aksi="int-jalankan" ${AU.sibuk ? 'disabled' : ''} class="mt-3 w-full rounded-full bg-biru py-3 font-extrabold text-white disabled:opacity-40">${AU.sibuk ? 'Memeriksa...' : (r ? 'Periksa ulang' : 'Jalankan pemeriksaan')}</button></section>`;
  if (!r) return kepala2;
  const g = r.ringkas, dp = r.diperiksa;
  return `${kepala2}
  <div class="mt-3 grid grid-cols-3 gap-2 text-center">
    ${[['lulus', g.lulus, 'Lulus'], ['peringatan', g.peringatan, 'Peringatan'], ['gagal', g.gagal, 'Gagal']].map(([k, n, l]) => `<div class="rounded-2xl ${STATUS_INT[k][2]} p-3"><p data-ringkas="${k}" class="font-display text-2xl font-extrabold ${STATUS_INT[k][1]}">${n}</p><p class="text-xs font-bold text-stone-600">${l}</p></div>`).join('')}</div>
  <p class="mt-2 px-1 text-xs text-stone-500">Diperiksa ${esc(r.waktu)}: ${dp.produk} produk, ${dp.mutasi} mutasi stok, ${dp.transaksi} transaksi terakhir, ${dp.tutup_kas} penutupan kas.</p>
  <ul class="mt-2 space-y-2">${r.pemeriksaan.map((c) => { const w = STATUS_INT[c.status]; return `<li data-cek="${c.kode}" data-status="${c.status}" class="rounded-2xl bg-white p-3 shadow-[0_1px_3px_rgba(16,24,40,.08)] ring-1 ring-stone-900/5">
    <p class="flex items-start gap-2 text-sm font-bold ${c.status === 'lulus' ? 'text-stone-700' : w[1]}">${ic(w[0], `mt-0.5 h-4 w-4 shrink-0 ${w[1]}`)}<span>${esc(c.judul)}${c.jumlah ? ` <span class="font-semibold">(${c.jumlah})</span>` : ''}</span></p>
    ${c.contoh.length ? `<ul class="mt-1.5 list-disc space-y-0.5 pl-9 text-xs text-stone-600">${c.contoh.map((x) => `<li class="break-words">${esc(x)}</li>`).join('')}</ul>` : ''}</li>`; }).join('')}</ul>
  ${g.gagal ? `<p class="mt-3 rounded-xl bg-tomat/10 px-3 py-2 text-sm font-semibold text-tomat">Ada pemeriksaan yang gagal. Buka Google Sheet, lihat Berkas &gt; Riwayat versi untuk tahu siapa dan kapan data diubah, lalu pulihkan dari versi atau cadangan yang benar. Jangan lanjut berjualan bila stok atau transaksi terlihat salah.</p>` : ''}`;
}
AKSI['int-jalankan'] = async () => { AU.sibuk = true; segarAu(); try { AU.integ = await api('integritas_periksa'); } catch (e) { toast(pesanGalat(e), true); } AU.sibuk = false; segarAu(); };
