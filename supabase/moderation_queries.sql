-- Pulau Harapan (Wish Island) — Query Moderasi Manual (Supabase SQL Editor)
-- Jalankan HANYA di Supabase Dashboard -> SQL Editor (hak admin).
-- Jangan pernah mengekspos view moderasi ke role anon / authenticated.

-- 1) Lihat semua laporan yang masih terbuka beserta isi harapannya
select
  r.id as report_id,
  r.created_at as reported_at,
  r.reason,
  r.status,
  w.id as wish_id,
  w.author_name,
  w.tense_type,
  w.text,
  w.report_count,
  w.is_hidden
from public.wish_reports r
join public.wishes w on w.id = r.wish_id
where r.status = 'open'
order by w.report_count desc, r.created_at desc;

-- 2) Sembunyikan (soft-hide) sebuah harapan tanpa menghapus riwayat laporan
-- update public.wishes set is_hidden = true where id = '<WISH_UUID>';

-- 3) Tampilkan kembali (unhide) harapan yang salah dilaporkan
-- update public.wishes set is_hidden = false where id = '<WISH_UUID>';

-- 4) Tandai laporan sebagai sudah ditinjau atau ditolak
-- update public.wish_reports set status = 'reviewed' where wish_id = '<WISH_UUID>' and status = 'open';
-- update public.wish_reports set status = 'dismissed' where id = '<REPORT_UUID>';

-- 5) Ringkasan jumlah harapan aktif per kategori tense
select
  tense_type,
  count(*) filter (where is_seed = true) as seed_count,
  count(*) filter (where is_seed = false) as user_count,
  count(*) filter (where is_hidden = true) as hidden_count
from public.wishes
group by tense_type
order by tense_type;

-- 6) Hapus permanen baris uji coba (HATI-HATI: hanya non-seed!)
-- delete from public.wishes where id = '<TEST_WISH_UUID>' and is_seed = false;
