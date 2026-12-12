/* Warung Ucox | panel/keamanan.js | Keamanan (khusus Owner): kunci pembukuan, cadangan ke Google Drive, sesi aktif */

const KM = { kunci: null, cad: null, sesi: null, sibuk: '' };
const hariLaluKm = (w) => { const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(w || '')); if (!m) return null; return Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime()) / 86400000); };

VIEW.keamanan = {
  judul: 'Keamanan', ikon: 'lock-keyhole', izin: 'pengaturan', grup: 'lainnya', judulPanjang: 'Keamanan', info: 'Kunci pembukuan, cadangan, sesi aktif',
  async html() {
    const [k, c, s2] = await Promise.all([api('kunci_status'), api('cadangan_daftar').catch((e) => ({ galat: e.kode || 'galat' })), api('sesi_daftar')]);
    KM.kunci = k; KM.cad = c; KM.sesi = s2; return kerangkaKm();
  }
};
const kartuKm = (judul, ikon, isi) => `<section class="rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,.08)] ring-1 ring-stone-900/5"><h3 class="flex items-center gap-2 font-display text-base font-extrabold">${ic(ikon, 'w-5 h-5 text-biru')}${judul}</h3>${isi}</section>`;
function kerangkaKm() { return `<div class="mx-auto max-w-[480px] px-4 pt-5 md:max-w-3xl"><h2 class="font-display text-xl font-extrabold">Keamanan</h2><p class="text-sm text-stone-500">Hanya Owner. Melindungi pembukuan dari perubahan yang tidak disengaja dan memastikan data bisa dipulihkan.</p>
  <div id="area-km" class="mt-4 space-y-4">${isiKm()}</div></div>`; }
function segarKm() { if (S.rute === 'keamanan' && $('area-km')) { $('area-km').innerHTML = isiKm(); icons(); } }

function isiKm() {
  const k = KM.kunci, c = KM.cad, sesi = KM.sesi;
  const kunci = kartuKm('Kunci pembukuan', 'lock-keyhole', `
    <p class="mt-1 text-sm ${k.kunci_sampai ? 'font-bold text-biru' : 'text-stone-600'}" data-status-kunci>${k.kunci_sampai ? `Pembukuan terkunci sampai <b>${esc(tglPanjang(k.kunci_sampai))}</b>.` : 'Belum ada kunci. Semua tanggal masih bisa diubah.'}</p>
    <p class="mt-1 text-xs text-stone-500">Tanggal yang terkunci tidak bisa lagi: membatalkan transaksi, mencatat/mengubah/membatalkan catatan kas, atau menutup kas. Laporan tetap bisa dibaca. Membuka kunci wajib beralasan dan tercatat di Audit.</p>
    ${k.belum_ditutup.length ? `<p class="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">${ic('triangle-alert', 'mt-0.5 h-4 w-4 shrink-0')}<span>Ada penjualan tetapi kas belum ditutup pada: ${k.belum_ditutup.slice(-8).map((t) => esc(t.slice(5).split('-').reverse().join('/'))).join(', ')}. Tutup kas dulu sebelum mengunci.</span></p>` : ''}
    <form data-form="kunci" class="mt-3 space-y-2">
      <label class="block text-sm font-semibold text-stone-600">Kunci sampai tanggal
        <input type="date" name="sampai" required value="${esc(k.kunci_sampai || '')}" max="${esc(k.kemarin)}" class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-base font-semibold text-stone-800">
        <span class="mt-1 block text-xs font-normal text-stone-500">Paling akhir kemarin (${esc(tglPanjang(k.kemarin))}); hari ini masih berjalan.</span></label>
      ${kolom('alasan', 'Alasan (wajib bila membuka atau memundurkan kunci)', { maks: 120, wajib: false, contoh: 'Contoh: koreksi salah catat tanggal 3' })}
      <p data-galat role="alert" class="min-h-5 text-sm font-bold text-tomat"></p>
      <div class="flex gap-2"><button type="submit" class="flex-1 rounded-full bg-biru py-3 font-extrabold text-white disabled:opacity-40">Terapkan kunci</button>
        ${k.kunci_sampai ? `<button type="button" data-aksi="km-buka" class="rounded-full border border-tomat/40 px-4 py-3 text-sm font-bold text-tomat">Buka semua</button>` : ''}</div>
    </form>`);
  let cadangan;
  if (c.galat) cadangan = kartuKm('Cadangan', 'database-backup', `<p class="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">${esc(PESAN[c.galat] || 'Cadangan belum bisa diakses.')}</p>`);
  else {
    const hari = hariLaluKm(c.terakhir), usang = hari === null || hari > 7;
    cadangan = kartuKm('Cadangan ke Google Drive', 'database-backup', `
    <p class="mt-1 text-sm ${usang ? 'font-bold text-tomat' : 'text-stone-700'}" data-status-cadangan>${hari === null ? 'Belum pernah ada cadangan. Buat sekarang.' : `Cadangan terakhir ${hari === 0 ? 'hari ini' : hari + ' hari lalu'} (${esc(c.terakhir)}).`}</p>
    <p class="mt-1 text-sm" data-status-otomatis>Cadangan otomatis harian: ${c.otomatis === true ? '<b class="text-emerald-700">aktif</b>' : c.otomatis === false ? '<b class="text-amber-700">belum aktif</b>. Di Google Sheets pilih menu <i>Warung Ucox &gt; Aktifkan cadangan harian otomatis</i>.' : '<b class="text-stone-500">tidak diketahui</b> (izin pemicu belum diberikan; aktifkan lewat menu Warung Ucox di Google Sheets).'}</p>
    <button type="button" data-aksi="km-cadang" ${KM.sibuk === 'cadang' ? 'disabled' : ''} class="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-biru py-3 font-extrabold text-white disabled:opacity-40">${ic('cloud-upload', 'w-5 h-5')}${KM.sibuk === 'cadang' ? 'Menyalin... (bisa beberapa detik)' : 'Cadangkan sekarang'}</button>
    ${c.cadangan.length ? `<ul class="mt-3 divide-y divide-stone-100">${c.cadangan.slice(0, 8).map((x) => `<li class="flex items-center justify-between gap-2 py-2"><span class="min-w-0"><span class="block truncate text-sm font-bold">${esc(x.nama.replace('Cadangan Warung Ucox ', ''))}</span><span class="block text-xs text-stone-500">${esc(x.waktu)} &middot; ${x.ukuran_kb} KB</span></span>
      <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-biru">${ic('external-link', 'w-4 h-4')} Buka</a></li>`).join('')}</ul><p class="mt-1 text-xs text-stone-400">${c.cadangan.length} cadangan tersimpan (maksimal ${c.simpan} terbaru; yang lebih lama dibuang otomatis).</p>` : ''}
    <p class="mt-2 text-xs text-stone-500">Folder <i>Warung Ucox - Cadangan</i> di Google Drive Anda berisi salinan penuh Spreadsheet, termasuk daftar pengguna. Jangan bagikan folder itu. Cara memulihkan ada di PANDUAN-TAHAP-7.md.</p>`);
  }
  const daftarSesi = kartuKm('Sesi aktif', 'monitor-smartphone', `<ul class="mt-2 divide-y divide-stone-100">${sesi.pengguna.map((u) => `<li class="flex items-center justify-between gap-2 py-2.5"><span class="min-w-0"><span class="block truncate text-sm font-bold">${esc(u.nama)} ${lencana(u.peran)}</span>
      <span class="block text-xs text-stone-500">@${esc(u.username)} &middot; ${u.sesi} perangkat masuk${u.masuk_terakhir ? ' &middot; terakhir ' + esc(waktuPendek(u.masuk_terakhir)) : ''}</span></span>
    ${u.sesi > 0 ? `<button type="button" data-aksi="km-cabut" data-id="${esc(u.id)}" class="shrink-0 rounded-full border border-stone-200 px-3 py-1.5 text-xs font-bold text-tomat">${u.id === S.pengguna.id ? 'Keluarkan perangkat lain' : 'Keluarkan semua'}</button>` : ''}</li>`).join('')}</ul>
    <p class="mt-2 text-xs text-stone-500">Gunakan bila perangkat hilang atau ada staf yang berhenti. Sesi juga berakhir otomatis setelah 12 jam tanpa aktivitas.</p>`);
  return kunci + cadangan + daftarSesi;
}

FORM.kunci = (form, d) => jalankan(form, 'Menyimpan...', async () => {
  KM.kunci = await api('kunci_atur', { sampai: d.sampai, alasan: (d.alasan || '').trim() }); segarKm(); toast(KM.kunci.kunci_sampai ? 'Pembukuan dikunci.' : 'Kunci dibuka.');
});
AKSI['km-buka'] = async () => {
  const f = document.querySelector('form[data-form=kunci]'), alasan = f ? f.elements.alasan.value.trim() : '';
  if (alasan.length < 3) { galatForm(f, 'Isi alasan membuka kunci (minimal 3 huruf) dulu.'); return; }
  try { KM.kunci = await api('kunci_atur', { sampai: '', alasan }); segarKm(); toast('Semua kunci dibuka. Tercatat di Audit.'); } catch (e) { galatForm(f, pesanGalat(e)); }
};
AKSI['km-cadang'] = async () => {
  KM.sibuk = 'cadang'; segarKm();
  try { const r = await api('cadangan_buat'); KM.cad = await api('cadangan_daftar'); toast(`Cadangan dibuat: ${r.nama.replace('Cadangan Warung Ucox ', '')}.`); }
  catch (e) { toast(pesanGalat(e), true); }
  KM.sibuk = ''; segarKm();
};
AKSI['km-cabut'] = (el) => {
  const u = KM.sesi.pengguna.find((x) => x.id === el.dataset.id); if (!u) return;
  konfirmasi('Keluarkan dari perangkat?', `<b>${esc(u.nama)}</b> akan keluar dari ${u.id === S.pengguna.id ? 'semua perangkat lain (perangkat ini tetap masuk)' : 'semua perangkat'} dan harus masuk lagi dengan kata sandi.`, 'Ya, keluarkan', async () => {
    KM.sesi = await api('sesi_cabut', { id: u.id }); segarKm(); toast('Sesi dicabut.');
  });
};
