/* ============================================================================
   CLUB AKL — SMK PL TARCISIUS
   Master Dataset: Kurikulum 4 Jalur, Bank Soal Akuntansi (MCQ A-E + Jurnal),
   Leaderboard Siswa, & Sampel Multi-Document Parser (.docx / .pdf / .xlsx)
   ============================================================================ */

window.CLUB_AKL_DATA = {
  // 1. Daftar Pengguna (Diisi secara dinamis dari Login Google OAuth 2.0 & Supabase Database)
  oauthAccounts: [],

  // 2. Katalog Materi 4 Jalur Kurikulum (PRD BAB 3.2: Modul PDF + Video Pembahasan Ber-Chapter)
  learningModules: [
    // JALUR 1: KELAS X
    {
      id: 'mod-x-01',
      track: 'kelas_x',
      track_label: 'Kelas X • Dasar Akuntansi',
      chapter_order: 1,
      title: 'Bab 1: Persamaan Dasar Akuntansi & Analisis Bukti Transaksi',
      description: 'Konsep keseimbangan Aset = Liabilitas + Ekuitas, identifikasi nota kontan, faktur, kuitansi, serta mekanisme perubahan posisi keuangan perusahaan jasa.',
      duration_minutes: 35,
      pdf_filename: 'Modul_AKL_X_Bab01_Persamaan_Dasar_Akuntansi.pdf',
      pdf_size_kb: 1420,
      youtube_video_id: 'dQw4w9WgXcQ',
      video_title: 'Bedah Konsep Persamaan Dasar Akuntansi & Bukti Transaksi (SMK PL Tarcisius)',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Konsep Dasar: Mengapa Aset Selalu Sama dengan Liabilitas + Ekuitas?', summary: 'Memahami logika sumber pendanaan (kreditur vs pemilik) dan wujud harta perusahaan tanpa hafalan buta.' },
        { time: '04:15', seconds: 255, title: 'Identifikasi Bukti Transaksi Ekstern & Intern', summary: 'Membedakan Nota Kontan (tunai), Faktur (kredit), Kuitansi, Nota Debit/Kredit, dan Bukti Memo.' },
        { time: '10:30', seconds: 630, title: 'Simulasi 8 Transaksi Perusahaan Jasa pada Tabel PDA', summary: 'Langkah demi langkah mencatat setoran modal, pembelian perlengkapan kredit, beban sewa, dan prive.' },
        { time: '17:45', seconds: 1065, title: 'Menyusun Laporan Keuangan Mini dari Baris Akhir PDA', summary: 'Mengubah saldo akhir tabel PDA menjadi Laporan Laba Rugi, Perubahan Ekuitas, dan Neraca.' }
      ],
      pdf_content: {
        subtitle: 'MODUL PRAKTIKUM AKUNTANSI DASAR • KELAS X SEMESTER GANJIL',
        competency: 'KD 3.2 & 4.2 — Menganalisis transaksi bisnis ke dalam Persamaan Dasar Akuntansi (PDA)',
        sections: [
          {
            heading: '1. Rumus Fundamental Persamaan Dasar Akuntansi',
            body: 'Seluruh pencatatan akuntansi berakar pada keseimbangan antara Harta (Aset) yang dikuasai perusahaan dengan klaim atas harta tersebut, baik dari pihak ketiga (Liabilitas/Utang) maupun pemilik (Ekuitas/Modal):',
            formula: 'ASET (Harta) = LIABILITAS (Utang) + EKUITAS (Modal + Pendapatan - Beban - Prive)'
          },
          {
            heading: '2. Aturan Saldo Normal & Mekanisme Debit-Kredit',
            body: 'Sebelum masuk ke Jurnal Umum, siswa wajib menguasai posisi saldo normal5 kelompok akun utama berikut:'
          }
        ],
        ledger_title: 'Tabel Referensi Saldo Normal 5 Kelompok Akun Utama',
        ledger_headers: ['Kelompok Akun', 'Kode Akun', 'Bertambah (+)', 'Berkurang (-)', 'Saldo Normal'],
        ledger_rows: [
          ['1. Aset (Harta Lancar & Tetap)', '1-xxxx', 'Debit (D)', 'Kredit (K)', 'Debit (D)'],
          ['2. Liabilitas (Utang Jangka Pendek/Panjang)', '2-xxxx', 'Kredit (K)', 'Debit (D)', 'Kredit (K)'],
          ['3. Ekuitas (Modal Pemilik)', '3-1xxx', 'Kredit (K)', 'Debit (D)', 'Kredit (K)'],
          ['   Prive (Pengambilan Pribadi)', '3-2xxx', 'Debit (D)', 'Kredit (K)', 'Debit (Kontra Ekuitas)'],
          ['4. Pendapatan Usaha / Jasa', '4-xxxx', 'Kredit (K)', 'Debit (D)', 'Kredit (K)'],
          ['5. Beban Operasional', '5-xxxx', 'Debit (D)', 'Kredit (K)', 'Debit (D)']
        ],
        case_study: {
          title: 'Contoh Kasus Terpadu: Bengkel Tarcisius Auto Service (Bulan November 2026)',
          table_headers: ['Tgl', 'Kas (Rp)', 'Perlengkapan (Rp)', 'Peralatan (Rp)', 'Utang Usaha (Rp)', 'Modal Pemilik (Rp)', 'Keterangan'],
          table_rows: [
            ['01 Nov', '50.000.000', '0', '15.000.000', '0', '65.000.000', 'Setoran Modal Awal'],
            ['05 Nov', '50.000.000', '4.500.000', '15.000.000', '4.500.000', '65.000.000', 'Beli Perlengkapan Kredit'],
            ['12 Nov', '58.200.000', '4.500.000', '15.000.000', '4.500.000', '73.200.000', 'Pendapatan Jasa Tunai'],
            ['20 Nov', '55.700.000', '4.500.000', '15.000.000', '4.500.000', '70.700.000', 'Beban Gaji & Listrik']
          ]
        }
      }
    },
    {
      id: 'mod-x-02',
      track: 'kelas_x',
      track_label: 'Kelas X • Dasar Akuntansi',
      chapter_order: 2,
      title: 'Bab 2: Jurnal Umum, Posting Buku Besar & Neraca Saldo Perusahaan Jasa',
      description: 'Teknik penjurnalan transaksi harian secara kronologis, rekapitulasi kode akun, posting ke Buku Besar bentuk 4 kolom, hingga penyusunan Neraca Saldo.',
      duration_minutes: 40,
      pdf_filename: 'Modul_AKL_X_Bab02_Jurnal_Umum_dan_Buku_Besar.pdf',
      pdf_size_kb: 1680,
      youtube_video_id: 'M7lc1UVf-VE',
      video_title: 'Langkah Praktis Jurnal Umum ke Buku Besar 4 Kolom Tanpa Selisih',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Anatomi Jurnal Umum & Kolom Referensi (Ref)', summary: 'Fungsi Jurnal Umum sebagai buku catatan pertama (book of original entry) dan cara mengisi nomor akun.' },
        { time: '05:20', seconds: 320, title: 'Jebakan Umum: Pembelian Sebagian Tunai & Sebagian Kredit', summary: 'Cara memecah 1 transaksi gabungan menjadi 3 baris jurnal yang seimbang antara Debit dan Kredit.' },
        { time: '11:40', seconds: 700, title: 'Prosedur Posting ke Buku Besar Bentuk Saldo 4 Kolom', summary: 'Teknik memindahkan angka jurnal ke akun masing-masing dan menuliskan nomor halaman JU-01.' },
        { time: '18:10', seconds: 1090, title: 'Cara Melacak Kesalahan jika Neraca Saldo Tidak Seimbang', summary: 'Trik angka selisih habis dibagi 9 (kesalahan transposisi/slide) dan pengecekan saldo normal.' }
      ],
      pdf_content: {
        subtitle: 'MODUL PRAKTIKUM SIKLUS AKUNTANSI JASA • KELAS X',
        competency: 'KD 3.4 & 4.4 — Menerapkan pencatatan transaksi ke dalam Jurnal Umum dan Buku Besar',
        sections: [
          {
            heading: '1. Prinsip Keseimbangan Double-Entry Bookkeeping',
            body: 'Setiap transaksi bisnis minimal memengaruhi 2 akun dengan total nilai nominal Debit wajib sama persis dengan total nilai nominal Kredit.',
            formula: 'TOTAL DEBIT (Rp) = TOTAL KREDIT (Rp)'
          }
        ],
        ledger_title: 'Contoh Jurnal Umum: Kantor Konsultan Pajak Tarcisius Mitra (Halaman JU-01)',
        ledger_headers: ['Tanggal', 'Nama Akun & Keterangan Transaksi', 'Ref', 'Debit (Rp)', 'Kredit (Rp)'],
        ledger_rows: [
          ['2026 Nov 02', 'Peralatan Kantor', '1-210', '24.000.000', '—'],
          ['', '   Kas di Bank', '1-110', '—', '10.000.000'],
          ['', '   Utang Usaha (Pembelian komputer sebagian kredit)', '2-110', '—', '14.000.000'],
          ['2026 Nov 08', 'Piutang Usaha', '1-120', '12.500.000', '—'],
          ['', '   Pendapatan Jasa Konsultasi (Faktur No. F-104)', '4-110', '—', '12.500.000'],
          ['2026 Nov 15', 'Beban Sewa Ruang Kantor', '5-120', '6.000.000', '—'],
          ['', '   Kas di Bank', '1-110', '—', '6.000.000']
        ]
      }
    },
    {
      id: 'mod-x-03',
      track: 'kelas_x',
      track_label: 'Kelas X • Dasar Akuntansi',
      chapter_order: 3,
      title: 'Bab 3: Ayat Jurnal Penyesuaian (AJP) & Kertas Kerja 10 Kolom',
      description: 'Mengupas tuntas 7 pos penyesuaian akhir periode: pemakaian perlengkapan, beban dibayar di muka (pendekatan Harta vs Beban), penyusutan, dan akrual.',
      duration_minutes: 45,
      pdf_filename: 'Modul_AKL_X_Bab03_Jurnal_Penyesuaian_Kertas_Kerja.pdf',
      pdf_size_kb: 1950,
      youtube_video_id: 'ysz5S6PUM-U',
      video_title: 'Trik Cepat Membedakan Pendekatan Neraca (Harta) vs Laba Rugi (Beban) pada AJP',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Mengapa Saldo Neraca Saldo Belum Siap Jadi Laporan Keuangan?', summary: 'Prinsip akrual (accrual basis) dan konsep penandingan beban dengan pendapatan (matching principle).' },
        { time: '06:00', seconds: 360, title: 'Beban Dibayar di Muka: Pendekatan Harta vs Pendekatan Beban', summary: 'Rumus kunci: Jika dicatat sebagai Harta -> cari nilai yang TERPAKAI; jika dicatat sebagai Beban -> cari nilai yang BELUM TERPAKAI.' },
        { time: '13:15', seconds: 795, title: 'Penyesuaian Perlengkapan & Penyusutan Aset Tetap', summary: 'Menghitung perlengkapan yang habis dipakai (Saldo Awal - Sisa Fisik) dan Akumulasi Penyusutan.' },
        { time: '19:40', seconds: 1180, title: 'Penyelesaian Kertas Kerja (Worksheet) 10 Kolom', summary: 'Memindahkan saldo NSD ke kolom Laba Rugi (akun 4 & 5) dan Neraca (akun 1, 2 & 3).' }
      ],
      pdf_content: {
        subtitle: 'MODUL INTENSIF JURNAL PENYESUAIAN • KELAS X AKL',
        competency: 'KD 3.6 & 4.6 — Menganalisis dan menyusun Ayat Jurnal Penyesuaian (AJP) serta Neraca Lajur',
        sections: [
          {
            heading: '1. Kunci Emas Penyesuaian Beban Dibayar di Muka (Prepaid Expense)',
            body: 'Perhatikan akun apa yang muncul di Neraca Saldo per 31 Desember sebelum menyusun jurnal penyesuaian:',
            formula: 'Pendekatan Harta (Sewa Dibayar di Muka) -> Nilai AJP = Nominal yang SUDAH TERLEWATI / TERPAKAI\nPendekatan Beban (Beban Sewa) -> Nilai AJP = Nominal yang BELUM TERLEWATI / SISA'
          }
        ],
        ledger_title: 'Ringkasan Jurnal Penyesuaian Akhir Periode (31 Desember 2026)',
        ledger_headers: ['Pos Penyesuaian', 'Jurnal Penyesuaian (Debit / Kredit)', 'Rumus Nominal (Rp)'],
        ledger_rows: [
          ['Pemakaian Perlengkapan', '(D) Beban Perlengkapan / (K) Perlengkapan', 'Saldo NS − Sisa Fisik Akhir'],
          ['Sewa Dibayar di Muka (Harta)', '(D) Beban Sewa / (K) Sewa Dibayar di Muka', 'Bulan Terpakai / Total Bulan × Nilai'],
          ['Beban Sewa (Pendekatan Beban)', '(D) Sewa Dibayar di Muka / (K) Beban Sewa', 'Bulan Sisa / Total Bulan × Nilai'],
          ['Penyusutan Aset Tetap', '(D) Beban Penyusutan / (K) Akumulasi Penyusutan', 'Tarif % × (Harga Perolehan − Nilai Residu)'],
          ['Beban Masih Harus Dibayar', '(D) Beban Gaji / (K) Utang Gaji', 'Nominal gaji yang belum dibayar']
        ]
      }
    },

    // JALUR 2: KELAS XI
    {
      id: 'mod-xi-01',
      track: 'kelas_xi',
      track_label: 'Kelas XI • Akuntansi Dagang & Pajak',
      chapter_order: 1,
      title: 'Bab 1: Akuntansi Perusahaan Dagang — Jurnal Khusus & Sistem Perpetual vs Periodik',
      description: 'Pencatatan transaksi pembelian/penjualan barang dagang, syarat pembayaran (2/10, n/30), FOB Shipping Point vs Destination, dan 5 Jurnal Khusus.',
      duration_minutes: 45,
      pdf_filename: 'Modul_AKL_XI_Bab01_Perusahaan_Dagang_Jurnal_Khusus.pdf',
      pdf_size_kb: 2140,
      youtube_video_id: 'jNQXAC9IVRw',
      video_title: 'Perbandingan Lengkap Metode Fisik (Periodik) vs Perpetual & 4 Jurnal Khusus',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Karakteristik Perusahaan Dagang & Syarat Termin 2/10, n/30', summary: 'Cara menghitung potongan pembelian/penjualan apabila pelunasan dilakukan dalam masa diskon 10 hari.' },
        { time: '05:45', seconds: 345, title: 'Perbedaan Jurnal Metode Periodik (Fisik) vs Metode Perpetual', summary: 'Mengapa metode Perpetual langsung mendebit Persediaan Barang Dagang dan mencatat HPP setiap kali ada penjualan.' },
        { time: '12:20', seconds: 740, title: '4 Jurnal Khusus: Pembelian (JPb), Penjualan (JPn), JKM, dan JKK', summary: 'Efisiensi pencatatan transaksi berulang dan pemindahan rekapitulasi ke Buku Besar Pembantu Utang/Piutang.' },
        { time: '18:50', seconds: 1130, title: 'Perhitungan Harga Pokok Penjualan (HPP) pada Laporan Laba Rugi', summary: 'Rumus: Persediaan Awal + Pembelian Bersih - Persediaan Akhir.' }
      ],
      pdf_content: {
        subtitle: 'MODUL AKUNTANSI KEUANGAN & DAGANG • KELAS XI AKL',
        competency: 'KD 3.1 & 4.1 — Menganalisis pencatatan transaksi perusahaan dagang pada Jurnal Khusus',
        sections: [
          {
            heading: '1. Rumus Harga Pokok Penjualan (HPP / Cost of Goods Sold)',
            body: 'Pada sistem periodik, Harga Pokok Penjualan dihitung pada akhir periode melalui komponen berikut:',
            formula: 'HPP = Persediaan Barang Dagang Awal + (Pembelian + Beban Angkut Pembelian − Retur Pembelian − Potongan Pembelian) − Persediaan Akhir'
          }
        ],
        ledger_title: 'Tabel Komparasi Jurnal: Sistem Periodik vs Sistem Perpetual',
        ledger_headers: ['Transaksi Dagang', 'Metode Periodik (Fisik)', 'Metode Perpetual (Buku)'],
        ledger_rows: [
          ['Pembelian barang dagang kredit Rp 10.000.000', '(D) Pembelian Rp 10.000.000\n(K) Utang Dagang Rp 10.000.000', '(D) Persediaan Barang Dagang Rp 10.000.000\n(K) Utang Dagang Rp 10.000.000'],
          ['Retur pembelian kredit Rp 1.000.000', '(D) Utang Dagang Rp 1.000.000\n(K) Retur Pembelian Rp 1.000.000', '(D) Utang Dagang Rp 1.000.000\n(K) Persediaan Barang Dagang Rp 1.000.000'],
          ['Penjualan kredit Rp 15.000.000 (HPP Rp 9.500.000)', '(D) Piutang Dagang Rp 15.000.000\n(K) Penjualan Rp 15.000.000', '(D) Piutang Dagang Rp 15.000.000 / (K) Penjualan Rp 15.000.000\n(D) HPP Rp 9.500.000 / (K) Persediaan Rp 9.500.000']
        ]
      }
    },
    {
      id: 'mod-xi-02',
      track: 'kelas_xi',
      track_label: 'Kelas XI • Akuntansi Dagang & Pajak',
      chapter_order: 2,
      title: 'Bab 2: Rekonsiliasi Bank & Pengendalian Kas Kecil (Imprest vs Fluctuation Fund)',
      description: 'Menyusun laporan Rekonsiliasi Bank untuk mencari saldo kas yang benar (deposit in transit, outstanding check, NSF check) serta jurnal Kas Kecil.',
      duration_minutes: 40,
      pdf_filename: 'Modul_AKL_XI_Bab02_Rekonsiliasi_Bank_dan_Kas_Kecil.pdf',
      pdf_size_kb: 1790,
      youtube_video_id: 'aqz-KE-bpKQ',
      video_title: 'Bedah Kasus Rekonsiliasi Bank & Kas Kecil Metode Dana Tetap vs Berfluktuasi',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Mengapa Saldo Kas Menurut Perusahaan Berbeda dengan Rekening Koran?', summary: 'Memahami faktor perbedaan waktu (time lags) dan kesalahan pencatatan (errors).' },
        { time: '04:50', seconds: 290, title: 'Pos Penyesuaian Sisi Bank: Deposit in Transit & Outstanding Check', summary: 'Setoran dalam perjalanan menambah saldo bank; cek beredar mengurangi saldo bank.' },
        { time: '10:15', seconds: 615, title: 'Pos Penyesuaian Sisi Perusahaan: Jasa Giro, Beban Admin & Cek Kosong (NSF)', summary: 'Hanya pos di sisi perusahaan yang wajib dibuatkan Ayat Jurnal Penyesuaian!' },
        { time: '16:00', seconds: 960, title: 'Kas Kecil: Metode Imprest (Dana Tetap) vs Fluctuation (Dana Tidak Tetap)', summary: 'Pada metode Imprest, penjurnalan beban baru dilakukan saat pengisian kembali (replenishment).' }
      ],
      pdf_content: {
        subtitle: 'MODUL AKUNTANSI KEUANGAN KAS & BANK • KELAS XI AKL',
        competency: 'KD 3.3 & 4.3 — Menganalisis pembentukan, penggunaan, pengisian kembali Kas Kecil & Rekonsiliasi Bank',
        sections: [
          {
            heading: '1. Skema Dua Sisi Rekonsiliasi Bank (Mencari Saldo Kas yang Benar)',
            body: 'Rekonsiliasi bank menyamakan saldo catatan Kas Perusahaan dengan saldo Rekening Koran Bank pada akhir bulan:',
            formula: 'Saldo Kas Perusahaan + Penagihan Bank + Jasa Giro − Beban Admin − Cek Kosong (NSF) = Saldo Bank + Deposit in Transit − Outstanding Check'
          }
        ],
        ledger_title: 'Rekonsiliasi Bank PT Tarcisius Niaga per 30 November 2026',
        ledger_headers: ['Keterangan Sisi Perusahaan', 'Nominal (Rp)', 'Keterangan Sisi Bank', 'Nominal (Rp)'],
        ledger_rows: [
          ['Saldo Kas sebelum rekonsiliasi', '42.500.000', 'Saldo menurut Rekening Koran', '46.800.000'],
          ['(+) Penagihan piutang oleh bank', '8.000.000', '(+) Setoran dalam perjalanan (DIT)', '5.200.000'],
          ['(+) Pendapatan jasa giro bank', '450.000', '(−) Cek beredar (Outstanding Check)', '(4.300.000)'],
          ['(−) Cek kosong (NSF Check)', '(3.100.000)', '', ''],
          ['(−) Beban administrasi bank', '(150.000)', '', ''],
          ['SALDO KAS YANG BENAR', '47.700.000', 'SALDO BANK YANG BENAR', '47.700.000']
        ]
      }
    },
    {
      id: 'mod-xi-03',
      track: 'kelas_xi',
      track_label: 'Kelas XI • Akuntansi Dagang & Pajak',
      chapter_order: 3,
      title: 'Bab 3: Administrasi Pajak (PPh Pasal 21, PPN Masukan/Keluaran & Komputer Akuntansi)',
      description: 'Perhitungan PPh Pasal 21 pegawai tetap (TER & Pasal 17), mekanisme pengkreditan Pajak Masukan terhadap Pajak Keluaran, dan setup awal Accurate/MYOB.',
      duration_minutes: 50,
      pdf_filename: 'Modul_AKL_XI_Bab03_Perpajakan_PPh21_dan_PPN.pdf',
      pdf_size_kb: 2310,
      youtube_video_id: 'ScMzIvxBSi4',
      video_title: 'Panduan Perhitungan PPh 21 & Jurnal PPN Kurang/Lebih Bayar',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Konsep PKP (Penghasilan Kena Pajak) & Tarif PTKP Terbaru', summary: 'Rincian PTKP TK/0 (Rp 54.000.000/tahun), tambahan K/0, dan tanggungan maksimal 3 orang.' },
        { time: '06:30', seconds: 390, title: 'Pengurang Penghasilan Bruto: Biaya Jabatan (5%) & Iuran Pensiun', summary: 'Batas maksimal Biaya Jabatan Rp 500.000/bulan atau Rp 6.000.000/tahun.' },
        { time: '12:45', seconds: 765, title: 'Mekanisme PPN Keluaran (VAT Out) vs PPN Masukan (VAT In)', summary: 'Cara menjurnal pemungutan PPN 11% dan memperhitungkan Utang PPN (PPN Kurang Bayar) akhir masa.' }
      ],
      pdf_content: {
        subtitle: 'MODUL ADMINISTRASI PAJAK & KOMPUTER AKUNTANSI • KELAS XI AKL',
        competency: 'KD 3.5 & 4.5 — Menghitung PPh Pasal 21 dan mencatat transaksi PPN Keluaran & PPN Masukan',
        sections: [
          {
            heading: '1. Tabel Penghasilan Tidak Kena Pajak (PTKP) Setahun',
            body: 'Besaran PTKP wajib pajak orang pribadi yang berlaku untuk perhitungan PPh Pasal 21 tahunan:',
            formula: 'TK/0 = Rp 54.000.000 | Kawin (+Rp 4.500.000) | Setiap Tanggungan (+Rp 4.500.000, maks. 3 orang)'
          }
        ],
        ledger_title: 'Tabel Tarif PTKP Wajib Pajak Orang Pribadi',
        ledger_headers: ['Status PTKP', 'Uraian Status Wajib Pajak', 'PTKP Setahun (Rp)', 'PTKP Sebulan (Rp)'],
        ledger_rows: [
          ['TK/0', 'Tidak Kawin, 0 Tanggungan', '54.000.000', '4.500.000'],
          ['K/0', 'Kawin, 0 Tanggungan', '58.500.000', '4.875.000'],
          ['K/1', 'Kawin, 1 Tanggungan', '63.000.000', '5.250.000'],
          ['K/2', 'Kawin, 2 Tanggungan', '67.500.000', '5.625.000'],
          ['K/3', 'Kawin, 3 Tanggungan (Maksimal)', '72.000.000', '6.000.000']
        ]
      }
    },

    // JALUR 3: KELAS XII
    {
      id: 'mod-xii-01',
      track: 'kelas_xii',
      track_label: 'Kelas XII • Manufaktur & Audit',
      chapter_order: 1,
      title: 'Bab 1: Akuntansi Perusahaan Manufaktur — Perhitungan Harga Pokok Produksi (HPP)',
      description: 'Klasifikasi Biaya Bahan Baku (BBB), Biaya Tenaga Kerja Langsung (BTKL), Biaya Overhead Pabrik (BOP) dibebankan vs sesungguhnya, dan Laporan HPP.',
      duration_minutes: 50,
      pdf_filename: 'Modul_AKL_XII_Bab01_Akuntansi_Manufaktur_HPP.pdf',
      pdf_size_kb: 2480,
      youtube_video_id: 'LXb3EKWsInQ',
      video_title: 'Kupas Tuntas Laporan Harga Pokok Produksi (COGM) & 3 Persediaan Manufaktur',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: '3 Jenis Persediaan di Perusahaan Manufaktur', summary: 'Persediaan Bahan Baku (Raw Materials), Barang Dalam Proses (WIP), dan Barang Jadi (Finished Goods).' },
        { time: '06:10', seconds: 370, title: 'Biaya Utama (Prime Cost) vs Biaya Konversi (Conversion Cost)', summary: 'Prime Cost = BBB + BTKL; Conversion Cost = BTKL + BOP.' },
        { time: '13:00', seconds: 780, title: 'Menyusun Laporan Harga Pokok Produksi (Schedule of COGM)', summary: 'Alur lengkap dari Pemakaian Bahan Baku + BTKL + BOP + BDP Awal - BDP Akhir = Harga Pokok Produksi.' },
        { time: '19:25', seconds: 1165, title: 'Jurnal Pembebanan BOP & Selisih BOP (Over/Under Applied)', summary: 'Cara menutup selisih BOP Dibebankan dengan BOP Sesungguhnya ke Harga Pokok Penjualan.' }
      ],
      pdf_content: {
        subtitle: 'MODUL AKUNTANSI PERUSAHAAN MANUFAKTUR • KELAS XII AKL',
        competency: 'KD 3.1 & 4.1 — Menyusun Laporan Harga Pokok Produksi (Cost of Goods Manufactured)',
        sections: [
          {
            heading: '1. Rumus Sistematis Harga Pokok Produksi (COGM)',
            body: 'Berbeda dengan perusahaan dagang, perusahaan manufaktur mengolah bahan baku menjadi barang jadi melalui 3 komponen biaya produksi:',
            formula: 'Total Biaya Produksi = Pemakaian Bahan Baku Langsung + BTKL + BOP\nHarga Pokok Produksi (COGM) = Total Biaya Produksi + Persediaan BDP Awal − Persediaan BDP Akhir'
          }
        ],
        ledger_title: 'Laporan Harga Pokok Produksi PT Tarcisius Garment (November 2026)',
        ledger_headers: ['Komponen Biaya Produksi', 'Sub-Nominal (Rp)', 'Total Nominal (Rp)'],
        ledger_rows: [
          ['Persediaan Bahan Baku Awal (1 Nov)', '25.000.000', ''],
          ['(+) Pembelian Bahan Baku Bersih', '115.000.000', ''],
          ['(−) Persediaan Bahan Baku Akhir (30 Nov)', '(30.000.000)', ''],
          ['1. Pemakaian Bahan Baku Langsung (BBB)', '', '110.000.000'],
          ['2. Biaya Tenaga Kerja Langsung (BTKL)', '', '65.000.000'],
          ['3. Biaya Overhead Pabrik (BOP)', '', '45.000.000'],
          ['TOTAL BIAYA PRODUKSI PERIODE BERJALAN', '', '220.000.000'],
          ['(+) Persediaan Barang Dalam Proses (BDP) Awal', '', '18.000.000'],
          ['(−) Persediaan Barang Dalam Proses (BDP) Akhir', '', '(23.000.000)'],
          ['HARGA POKOK PRODUKSI (COGM)', '', '215.000.000']
        ]
      }
    },
    {
      id: 'mod-xii-02',
      track: 'kelas_xii',
      track_label: 'Kelas XII • Manufaktur & Audit',
      chapter_order: 2,
      title: 'Bab 2: Akuntansi Lembaga / Instansi Pemerintah (Jurnal Finansial vs Pelaksanaan Anggaran)',
      description: 'Pencatatan akuntansi pemerintah daerah (SKPD & PPKD), persamaan akuntansi pemerintah, jurnal LO/Neraca (Basis Akrual) dan jurnal LRA (Basis Kas).',
      duration_minutes: 45,
      pdf_filename: 'Modul_AKL_XII_Bab02_Akuntansi_Pemerintah_SKPD_PPKD.pdf',
      pdf_size_kb: 1980,
      youtube_video_id: 'tgbNymZ7vqY',
      video_title: 'Jurnal Kembar Akuntansi Pemerintah: Jurnal Finansial (LO) & Jurnal Anggaran (LRA)',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Konsep Dual Basis (Basis Akrual untuk LO/Neraca & Basis Kas untuk LRA)', summary: 'Mengapa setiap transaksi kas yang melibatkan pendapatan/belanja daerah menghasilkan 2 jurnal sekaligus.' },
        { time: '05:40', seconds: 340, title: 'Akun Penyeimbang: Perubahan SAL (Estimasi Perubahan SAL)', summary: 'Pasangan jurnal wajib pada Laporan Realisasi Anggaran (LRA).' },
        { time: '12:15', seconds: 735, title: 'Hubungan Rekening RK-PPKD dan RK-SKPD (Transaksi Resiprokal)', summary: 'Pencatatan pencairan SP2D-UP, GU, TU, dan SP2D-LS Gaji Pegawai.' }
      ],
      pdf_content: {
        subtitle: 'MODUL PRAKTIKUM AKUNTANSI LEMBAGA / PEMERINTAH • KELAS XII AKL',
        competency: 'KD 3.4 & 4.4 — Menerapkan pencatatan transaksi SKPD dan PPKD pada Jurnal Finansial dan LRA',
        sections: [
          {
            heading: '1. Aturan Jurnal Kembar (Dual Recording) PP No. 71 Tahun 2010',
            body: 'Setiap transaksi Pendapatan/Belanja yang melibatkan arus Kas Daerah dicatat pada Jurnal Finansial (Basis Akrual) dan Jurnal Pelaksanaan Anggaran (Basis Kas - LRA):',
            formula: 'Jurnal Finansial: Kas di Bendahara <-> Pendapatan-LO / Beban\nJurnal Anggaran (LRA): Perubahan SAL <-> Pendapatan-LRA / Belanja'
          }
        ],
        ledger_title: 'Contoh Penjurnalan Penerimaan Pajak Hotel Tunai Rp 25.000.000 pada SKPD',
        ledger_headers: ['Jenis Jurnal', 'Nama Akun', 'Debit (Rp)', 'Kredit (Rp)'],
        ledger_rows: [
          ['Jurnal Finansial (Akrual)', 'Kas di Bendahara Penerimaan', '25.000.000', '—'],
          ['', '   Pendapatan Pajak Hotel - LO', '—', '25.000.000'],
          ['Jurnal Anggaran (LRA)', 'Perubahan SAL', '25.000.000', '—'],
          ['', '   Pendapatan Pajak Hotel - LRA', '—', '25.000.000']
        ]
      }
    },
    {
      id: 'mod-xii-03',
      track: 'kelas_xii',
      track_label: 'Kelas XII • Manufaktur & Audit',
      chapter_order: 3,
      title: 'Bab 3: Aset Tetap (Perolehan, Penyusutan Garis Lurus & Saldo Menurun, Pertukaran)',
      description: 'Perhitungan harga perolehan aset tetap, tabel depresiasi metode Garis Lurus, Saldo Menurun Ganda, Jumlah Angka Tahun, serta jurnal penghentian aset.',
      duration_minutes: 45,
      pdf_filename: 'Modul_AKL_XII_Bab03_Aset_Tetap_dan_Penyusutan.pdf',
      pdf_size_kb: 1860,
      youtube_video_id: 'kJQP7kiw5Fk',
      video_title: 'Perbandingan 3 Metode Penyusutan Aset Tetap & Jurnal Pertukaran Aset',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Komponen Harga Perolehan Aset Tetap (PSAK 16 / SAK EP)', summary: 'Harga beli + bea masuk + biaya angkut + biaya instalasi/uji coba hingga aset siap digunakan.' },
        { time: '05:50', seconds: 350, title: 'Metode Garis Lurus (Straight-Line) vs Saldo Menurun Ganda (DDB)', summary: 'Pada Saldo Menurun Ganda, tarif 2x garis lurus dikalikan langsung dengan Nilai Buku Awal Tahun (tanpa dikurangi nilai residu di awal).' },
        { time: '12:30', seconds: 750, title: 'Metode Jumlah Angka Tahun (Sum-of-the-Years-Digits)', summary: 'Rumus penyebut JAT = n(n+1)/2 dan perhitungan proporsional apabila aset dibeli di tengah tahun.' }
      ],
      pdf_content: {
        subtitle: 'MODUL AKUNTANSI KEUANGAN ASET TETAP • KELAS XII AKL',
        competency: 'KD 3.2 & 4.2 — Menganalisis perolehan, penyusutan, dan pelepasan aset tetap',
        sections: [
          {
            heading: '1. Rumus 3 Metode Penyusutan Aset Tetap',
            body: 'Pastikan memperhatikan tanggal perolehan aset untuk menghitung penyusutan proporsional (jumlah bulan pemakaian / 12):',
            formula: '1. Garis Lurus = (Harga Perolehan − Nilai Residu) ÷ Umur Ekonomis\n2. Saldo Menurun Ganda = (2 ÷ Umur Ekonomis) × Nilai Buku Awal Tahun\n3. Jumlah Angka Tahun = (Sisa Umur ÷ JAT) × (Harga Perolehan − Nilai Residu)'
          }
        ],
        ledger_title: 'Simulasi Penyusutan Mesin Produksi (HP Rp 100.000.000, Residu Rp 10.000.000, Umur 4 Tahun)',
        ledger_headers: ['Tahun Ke-', 'Garis Lurus (Rp)', 'Saldo Menurun Ganda 50% (Rp)', 'Jumlah Angka Tahun (JAT=10) (Rp)'],
        ledger_rows: [
          ['Tahun 1', '22.500.000', '50.000.000', '36.000.000 (4/10)'],
          ['Tahun 2', '22.500.000', '25.000.000', '27.000.000 (3/10)'],
          ['Tahun 3', '22.500.000', '12.500.000', '18.000.000 (2/10)'],
          ['Tahun 4', '22.500.000', '2.500.000 (Disesuaikan Residu)', '9.000.000 (1/10)']
        ]
      }
    },

    // JALUR 4: MODUL KHUSUS PERLOMBAAN (LKS & OLIMPIADE)
    {
      id: 'mod-lomba-01',
      track: 'lomba',
      track_label: 'Tim Lomba • LKS & Olimpiade',
      chapter_order: 1,
      title: 'Modul LKS #1: Laporan Arus Kas Metode Tidak Langsung & Metode Langsung (HOTS)',
      description: 'Teknik cepat mengonversi Laba Bersih dan perubahan Neraca Komparatif menjadi Arus Kas Operasi, Investasi, dan Pendanaan standar LKS Nasional.',
      duration_minutes: 60,
      pdf_filename: 'Modul_LKS_Olimpiade_01_Laporan_Arus_Kas_HOTS.pdf',
      pdf_size_kb: 2760,
      youtube_video_id: 'fJ9rUzIMcZQ',
      video_title: 'Strategi Olimpiade: Menyusun Laporan Arus Kas dalam 12 Menit Tanpa Selisih',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Anatomi 3 Aktivitas Arus Kas: Operasi, Investasi & Pendanaan', summary: 'Klasifikasi cepat: Aset Lancar Non-Kas -> Operasi; Aset Tetap/Investasi -> Investasi; Utang Bank/Saham/Dividen -> Pendanaan.' },
        { time: '07:10', seconds: 430, title: 'Rumus Logika Metode Tidak Langsung (Indirect Method)', summary: 'Laba Bersih + Beban Non-Kas (Penyusutan) - Laba Penjualan Aset - Kenaikan Aset Lancar + Kenaikan Utang Lancar.' },
        { time: '14:40', seconds: 880, title: 'Menghitung Kas Diterima dari Pelanggan (Metode Langsung)', summary: 'Penjualan Bersih + Penurunan Piutang (atau dikurangi Kenaikan Piutang) - Penghapusan Piutang.' }
      ],
      pdf_content: {
        subtitle: 'MODUL PEMBINAAN TIM OLIMPIADE & LKS AKUNTANSI • SMK PL TARCISIUS',
        competency: 'Kompetensi LKS Nasional — Penyusunan Statement of Cash Flows (IAS 7 / PSAK 2)',
        sections: [
          {
            heading: '1. Matriks Penyesuaian Modal Kerja pada Arus Kas Operasi (Metode Tidak Langsung)',
            body: 'Gunakan aturan hubungan terbalik untuk Aset Lancar Non-Kas dan hubungan searah untuk Liabilitas Jangka Pendek:',
            formula: 'Δ Aset Lancar Naik (+) -> Mengurangi Kas (−) | Δ Aset Lancar Turun (−) -> Menambah Kas (+)\nΔ Utang Lancar Naik (+) -> Menambah Kas (+) | Δ Utang Lancar Turun (−) -> Mengurangi Kas (−)'
          }
        ],
        ledger_title: 'Cuplikan Arus Kas Aktivitas Operasi (Metode Tidak Langsung) — Kasus LKS Provinsi',
        ledger_headers: ['Uraian Penyesuaian Laba Bersih', 'Perubahan Neraca', 'Efek Arus Kas (Rp)'],
        ledger_rows: [
          ['Laba Bersih setelah Pajak (Net Income)', 'Laporan Laba Rugi', '145.000.000'],
          ['(+) Beban Penyusutan Aset Tetap (Non-cash expense)', 'Penyesuaian Non-Kas', '32.000.000'],
          ['(−) Keuntungan Penjualan Kendaraan', 'Dialihkan ke Investasi', '(8.500.000)'],
          ['(−) Kenaikan Piutang Usaha', 'Rp 40 jt -> Rp 52 jt', '(12.000.000)'],
          ['(+) Penurunan Persediaan Barang Dagang', 'Rp 65 jt -> Rp 58 jt', '7.000.000'],
          ['(+) Kenaikan Utang Dagang', 'Rp 28 jt -> Rp 36 jt', '8.000.000'],
          ['ARUS KAS BERSIH DARI AKTIVITAS OPERASI', 'Total Kas Operasi', '171.500.000']
        ]
      }
    },
    {
      id: 'mod-lomba-02',
      track: 'lomba',
      track_label: 'Tim Lomba • LKS & Olimpiade',
      chapter_order: 2,
      title: 'Modul LKS #2: Rekonsiliasi Fiskal (Koreksi Fiskal Positif & Negatif) & PPh Badan',
      description: 'Mengidentifikasi beda tetap (permanent difference) dan beda waktu (temporary difference) untuk menghitung Penghasilan Kena Pajak komersial ke fiskal.',
      duration_minutes: 55,
      pdf_filename: 'Modul_LKS_Olimpiade_02_Rekonsiliasi_Fiskal_PPh_Badan.pdf',
      pdf_size_kb: 2590,
      youtube_video_id: '9bZkp7q19f0',
      video_title: 'Kunci Cepat Koreksi Fiskal Positif vs Negatif & Fasilitas Pasal 31E PPh Badan',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Prinsip Koreksi Fiskal Positif vs Koreksi Fiskal Negatif', summary: 'Koreksi Positif = menambah Laba Fiskal (beban komersial tidak diakui pajak); Koreksi Negatif = mengurangi Laba Fiskal (penghasilan sudah dikenai PPh Final).' },
        { time: '06:25', seconds: 385, title: 'Daftar Beban Non-Deductible (Pasal 9 UU PPh)', summary: 'Sumbangan tidak resmi, natura tertentu, sanksi denda pajak, cadangan piutang tak tertagih perusahaan dagang.' },
        { time: '13:50', seconds: 830, title: 'Perhitungan PPh Badan Terutang dengan Fasilitas Pasal 31E (Omzet <= 50 Miliar)', summary: 'Bagian peredaran bruto s.d. Rp 4,8 Miliar mendapat diskon tarif 50% dari tarif PPh Badan 22% (efektif 11%).' }
      ],
      pdf_content: {
        subtitle: 'MODUL PEMBINAAN TIM OLIMPIADE & LKS AKUNTANSI • SMK PL TARCISIUS',
        competency: 'Kompetensi LKS Nasional — Perpajakan Korporasi & Rekonsiliasi Laba Komersial ke Fiskal',
        sections: [
          {
            heading: '1. Rumus Cepat Koreksi Fiskal',
            body: 'Tujuan rekonsiliasi fiskal adalah menyesuaikan Laba Bersih Komersial (SAK) menjadi Penghasilan Neto Fiskal (UU PPh):',
            formula: 'Laba Neto Fiskal = Laba Komersial Sebelum Pajak + Koreksi Fiskal Positif − Koreksi Fiskal Negatif'
          }
        ],
        ledger_title: 'Tabel Kertas Kerja Rekonsiliasi Fiskal PT Tarcisius Utama (Tahun Pajak 2026)',
        ledger_headers: ['Pos Laba Rugi', 'Komersial (Rp)', 'Koreksi Positif (Rp)', 'Koreksi Negatif (Rp)', 'Fiskal (Rp)'],
        ledger_rows: [
          ['Laba Bruto Usaha', '950.000.000', '—', '—', '950.000.000'],
          ['(−) Beban Gaji & Tunjangan', '(320.000.000)', '15.000.000 (PPh 21 ditanggung)', '—', '(305.000.000)'],
          ['(−) Beban Jamuan Tanpa Daftar Nominatif', '(18.000.000)', '18.000.000', '—', '0'],
          ['(−) Sanksi Denda STP Pajak', '(4.500.000)', '4.500.000', '—', '0'],
          ['(+) Pendapatan Jasa Giro Bank (PPh Final)', '12.000.000', '—', '(12.000.000)', '0'],
          ['PENGHASILAN NETO KOMERSIAL / FISKAL', '619.500.000', '37.500.000', '(12.000.000)', '645.000.000']
        ]
      }
    },
    {
      id: 'mod-lomba-03',
      track: 'lomba',
      track_label: 'Tim Lomba • LKS & Olimpiade',
      chapter_order: 3,
      title: 'Modul LKS #3: Analisis Rasio Keuangan, Penilaian Persediaan (FIFO/Average) & Siklus Lengkap',
      description: 'Rasio Likuiditas (Current & Quick Ratio), Solvabilitas (DER), Profitabilitas (ROE, ROA, NPM), Aktivitas (Perputaran Persediaan), dan Kartu Persediaan.',
      duration_minutes: 55,
      pdf_filename: 'Modul_LKS_Olimpiade_03_Analisis_Rasio_dan_Kartu_Persediaan.pdf',
      pdf_size_kb: 2410,
      youtube_video_id: 'C0DPdy98e4c',
      video_title: 'Bedah Soal Olimpiade: Analisis Rasio Keuangan & Efek Inflasi pada FIFO vs Average',
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Rasio Likuiditas: Current Ratio, Quick Ratio (Acid Test), & Cash Ratio', summary: 'Mengapa Persediaan dan Beban Dibayar di Muka dikeluarkan dari perhitungan Quick Ratio.' },
        { time: '06:15', seconds: 375, title: 'Efek Kenaikan Harga (Inflasi) terhadap Metode FIFO vs Moving Average', summary: 'Saat harga barang naik terus, FIFO menghasilkan Persediaan Akhir lebih tinggi, HPP lebih rendah, dan Laba Bersih lebih tinggi.' },
        { time: '13:20', seconds: 800, title: 'DuPont Analysis: Membedah Return on Equity (ROE)', summary: 'ROE = Net Profit Margin × Total Asset Turnover × Equity Multiplier.' }
      ],
      pdf_content: {
        subtitle: 'MODUL PEMBINAAN TIM OLIMPIADE & LKS AKUNTANSI • SMK PL TARCISIUS',
        competency: 'Kompetensi Olimpiade — Financial Statement Analysis & Inventory Valuation (PSAK 14)',
        sections: [
          {
            heading: '1. Ringkasan Rumus Analisis Rasio Keuangan Inti',
            body: 'Empat pilar rasio keuangan yang selalu diujikan pada babak penyisihan dan final Olimpiade Akuntansi:',
            formula: 'Current Ratio = Aset Lancar ÷ Utang Lancar | Quick Ratio = (Aset Lancar − Persediaan) ÷ Utang Lancar\nInventory Turnover = HPP ÷ Rata-rata Persediaan | ROE = Laba Bersih ÷ Total Ekuitas'
          }
        ],
        ledger_title: 'Perbandingan Dampak Metode FIFO vs Average Saat Harga Beli Naik (Inflasi)',
        ledger_headers: ['Indikator Keuangan', 'Metode FIFO (MPKP)', 'Metode Rata-Rata Tertimbang (Average)'],
        ledger_rows: [
          ['Nilai Persediaan Akhir di Neraca', 'Lebih Tinggi (menggunakan harga beli terbaru)', 'Lebih Rendah (rata-rata tertimbang)'],
          ['Harga Pokok Penjualan (HPP)', 'Lebih Rendah (menggunakan harga beli lama)', 'Lebih Tinggi'],
          ['Laba Kotor & Laba Bersih', 'Lebih Tinggi', 'Lebih Rendah'],
          ['Beban Pajak Penghasilan', 'Lebih Tinggi', 'Lebih Hemat']
        ]
      }
    }
  ],

  // 3. Paket Kuis Harian 24-Jam Hari Ini (PRD BAB 3.3: 10 Soal PG A-E Seragam + Pembahasan Jurnal)
  dailyQuizPackage: {
    id: 'quiz-pkg-2026-11-14',
    package_code: 'PAKET-AKL-20261114',
    title: 'Kuis Harian Club AKL • Siklus Akuntansi, Penyesuaian, HPP & Rekonsiliasi',
    duration_seconds: 900, // 15 Menit (Strict Server-Side Countdown Timer)
    questions: [
      {
        id: 'q-daily-01',
        number: 1,
        track: 'kelas_x',
        topic_tag: 'Jurnal Penyesuaian (Beban Dibayar di Muka)',
        question_text: 'Pada Neraca Saldo PT Tarcisius Jaya per 31 Desember 2026, terdapat akun "Sewa Dibayar di Muka" sebesar Rp 36.000.000. Sewa gedung tersebut dibayar pada tanggal 1 Mei 2026 untuk masa kontrak 2 tahun (24 bulan). Bagaimanakah Ayat Jurnal Penyesuaian (AJP) yang tepat pada tanggal 31 Desember 2026?',
        table_data: {
          title: 'Cuplikan Neraca Saldo (Sebelum Penyesuaian) per 31 Desember 2026',
          headers: ['No. Akun', 'Nama Akun', 'Debit (Rp)', 'Kredit (Rp)'],
          rows: [
            ['1-140', 'Sewa Dibayar di Muka (Dibayar 1 Mei 2026 untuk 24 bulan)', '36.000.000', '—'],
            ['5-130', 'Beban Sewa Gedung', '—', '—']
          ]
        },
        options: {
          A: '(D) Beban Sewa Rp 12.000.000; (K) Sewa Dibayar di Muka Rp 12.000.000',
          B: '(D) Beban Sewa Rp 18.000.000; (K) Sewa Dibayar di Muka Rp 18.000.000',
          C: '(D) Sewa Dibayar di Muka Rp 24.000.000; (K) Beban Sewa Rp 24.000.000',
          D: '(D) Beban Sewa Rp 24.000.000; (K) Sewa Dibayar di Muka Rp 24.000.000',
          E: '(D) Sewa Dibayar di Muka Rp 12.000.000; (K) Beban Sewa Rp 12.000.000'
        },
        correct_option: 'A',
        explanation_text: 'Langkah 1: Karena di Neraca Saldo tercatat akun "Sewa Dibayar di Muka" (Pendekatan Harta/Neraca), maka nominal AJP yang dicari adalah jumlah sewa yang SUDAH TERPAKAI (terlewati) dari 1 Mei 2026 s.d. 31 Desember 2026.\nLangkah 2: Hitung bulan terpakai = Mei, Juni, Juli, Agustus, September, Oktober, November, Desember = 8 bulan.\nLangkah 3: Hitung sewa terpakai = (8 / 24 bulan) × Rp 36.000.000 = Rp 12.000.000.\nLangkah 4: Jurnal penyesuaiannya mendebit Beban Sewa dan mengkredit Sewa Dibayar di Muka sebesar Rp 12.000.000.',
        journal_illustration: [
          { date: '31 Des 2026', account: 'Beban Sewa Gedung', ref: '5-130', debit: '12.000.000', kredit: '—' },
          { date: '', account: '   Sewa Dibayar di Muka', ref: '1-140', debit: '—', kredit: '12.000.000' }
        ]
      },
      {
        id: 'q-daily-02',
        number: 2,
        track: 'kelas_xi',
        topic_tag: 'Akuntansi Perusahaan Dagang (Termin & Pelunasan)',
        question_text: 'Tanggal 4 November 2026, PD Tarcisius Makmur menjual barang dagang secara kredit kepada Toko Sinar sebesar Rp 25.000.000 dengan syarat pembayaran 2/10, n/30. Tanggal 6 November 2026 diterima retur barang rusak senilai Rp 5.000.000. Apabila Toko Sinar melunasi seluruh tagihannya pada tanggal 12 November 2026, berapakah kas bersih yang diterima PD Tarcisius Makmur?',
        table_data: null,
        options: {
          A: 'Rp 24.500.000',
          B: 'Rp 20.000.000',
          C: 'Rp 19.600.000',
          D: 'Rp 19.500.000',
          E: 'Rp 19.200.000'
        },
        correct_option: 'C',
        explanation_text: 'Langkah 1: Hitung sisa Piutang Dagang setelah retur = Rp 25.000.000 − Rp 5.000.000 = Rp 20.000.000.\nLangkah 2: Periksa masa potongan (4 Nov ke 12 Nov = 8 hari, masih <= 10 hari sehingga berhak atas potongan penjualan 2%).\nLangkah 3: Hitung Potongan Penjualan = 2% × Rp 20.000.000 = Rp 400.000.\nLangkah 4: Kas yang diterima = Rp 20.000.000 − Rp 400.000 = Rp 19.600.000.',
        journal_illustration: [
          { date: '12 Nov 2026', account: 'Kas di Tangan / Bank', ref: '1-110', debit: '19.600.000', kredit: '—' },
          { date: '', account: 'Potongan Penjualan (2% × Rp 20.000.000)', ref: '4-130', debit: '400.000', kredit: '—' },
          { date: '', account: '   Piutang Dagang (Toko Sinar)', ref: '1-120', debit: '—', kredit: '20.000.000' }
        ]
      },
      {
        id: 'q-daily-03',
        number: 3,
        track: 'kelas_xi',
        topic_tag: 'Rekonsiliasi Bank',
        question_text: 'Berdasarkan data Rekonsiliasi Bank PT Tarcisius Sentosa per 30 November 2026 berikut ini, berapakah Saldo Kas yang Benar setelah rekonsiliasi?',
        table_data: {
          title: 'Data Rekonsiliasi Bank PT Tarcisius Sentosa per 30 November 2026',
          headers: ['Keterangan Pos Rekonsiliasi', 'Nominal (Rp)'],
          rows: [
            ['Saldo Kas menurut catatan perusahaan (sebelum rekonsiliasi)', '64.000.000'],
            ['Saldo menurut Rekening Koran Bank', '69.300.000'],
            ['Setoran dalam perjalanan (Deposit in Transit)', '12.500.000'],
            ['Cek yang masih beredar (Outstanding Check)', '9.800.000'],
            ['Penagihan piutang wesel oleh bank (belum dicatat perusahaan)', '10.000.000'],
            ['Jasa giro bank bulan November', '350.000'],
            ['Cek kosong dari pelanggan (NSF Check)', '2.200.000'],
            ['Beban administrasi bank', '150.000']
          ]
        },
        options: {
          A: 'Rp 71.500.000',
          B: 'Rp 72.000.000',
          C: 'Rp 74.200.000',
          D: 'Rp 76.500.000',
          E: 'Rp 81.800.000'
        },
        correct_option: 'B',
        explanation_text: 'Mari kita uji dari kedua sisi agar terjamin seimbang:\n• Sisi Perusahaan = Saldo awal Rp 64.000.000 + Penagihan wesel Rp 10.000.000 + Jasa giro Rp 350.000 − Cek kosong Rp 2.200.000 − Beban admin Rp 150.000 = Rp 72.000.000.\n• Sisi Bank = Saldo Rekening Koran Rp 69.300.000 + Deposit in Transit Rp 12.500.000 − Outstanding Check Rp 9.800.000 = Rp 72.000.000.\nKedua sisi sama-sama menunjukkan Saldo Kas yang Benar sebesar Rp 72.000.000.',
        journal_illustration: [
          { date: '30 Nov 2026', account: 'Kas di Bank (Selisih bersih penambahan)', ref: '1-110', debit: '8.000.000', kredit: '—' },
          { date: '', account: 'Piutang Usaha (Cek kosong / NSF)', ref: '1-120', debit: '2.200.000', kredit: '—' },
          { date: '', account: 'Beban Administrasi Bank', ref: '5-290', debit: '150.000', kredit: '—' },
          { date: '', account: '   Piutang Wesel', ref: '1-130', debit: '—', kredit: '10.000.000' },
          { date: '', account: '   Pendapatan Jasa Giro', ref: '4-210', debit: '—', kredit: '350.000' }
        ]
      },
      {
        id: 'q-daily-04',
        number: 4,
        track: 'kelas_xii',
        topic_tag: 'Akuntansi Manufaktur (Harga Pokok Produksi)',
        question_text: 'Perhatikan data biaya pabrik PT Tarcisius Industri selama bulan November 2026 pada tabel di bawah ini. Berapakah besarnya Harga Pokok Produksi (Cost of Goods Manufactured) bulan November 2026?',
        table_data: {
          title: 'Data Akuntansi Biaya PT Tarcisius Industri (November 2026)',
          headers: ['Uraian Akun Manufaktur', 'Nominal (Rp)'],
          rows: [
            ['Pemakaian Bahan Baku Langsung (BBB)', '85.000.000'],
            ['Biaya Tenaga Kerja Langsung (BTKL)', '50.000.000'],
            ['Biaya Overhead Pabrik (BOP) Total', '35.000.000'],
            ['Persediaan Barang Dalam Proses (BDP) Awal (1 Nov)', '22.000.000'],
            ['Persediaan Barang Dalam Proses (BDP) Akhir (30 Nov)', '17.000.000'],
            ['Persediaan Barang Jadi Awal (1 Nov)', '40.000.000']
          ]
        },
        options: {
          A: 'Rp 165.000.000',
          B: 'Rp 170.000.000',
          C: 'Rp 175.000.000',
          D: 'Rp 192.000.000',
          E: 'Rp 215.000.000'
        },
        correct_option: 'C',
        explanation_text: 'Langkah 1: Hitung Total Biaya Produksi = BBB (Rp 85.000.000) + BTKL (Rp 50.000.000) + BOP (Rp 35.000.000) = Rp 170.000.000.\nLangkah 2: Hitung Harga Pokok Produksi (COGM) = Total Biaya Produksi + BDP Awal − BDP Akhir.\nCOGM = Rp 170.000.000 + Rp 22.000.000 − Rp 17.000.000 = Rp 175.000.000.\n(Catatan: Persediaan Barang Jadi Awal hanya digunakan saat menghitung Harga Pokok Penjualan / COGS, bukan Harga Pokok Produksi).',
        journal_illustration: [
          { date: '30 Nov 2026', account: 'Persediaan Barang Jadi (Harga Pokok Produksi)', ref: '1-160', debit: '175.000.000', kredit: '—' },
          { date: '', account: '   Barang Dalam Proses - Akhir', ref: '1-150', debit: '—', kredit: '175.000.000' }
        ]
      },
      {
        id: 'q-daily-05',
        number: 5,
        track: 'kelas_xii',
        topic_tag: 'Penyusutan Aset Tetap (Saldo Menurun Ganda)',
        question_text: 'Pada tanggal 2 Januari 2025, PT Tarcisius membeli mesin cetak digital dengan harga perolehan Rp 120.000.000, estimasi nilai residu Rp 15.000.000, dan umur ekonomis 5 tahun. Jika perusahaan menggunakan metode Saldo Menurun Ganda (Double Declining Balance), berapakah Beban Penyusutan untuk tahun ke-2 (Tahun 2026)?',
        table_data: null,
        options: {
          A: 'Rp 48.000.000',
          B: 'Rp 42.000.000',
          C: 'Rp 28.800.000',
          D: 'Rp 25.200.000',
          E: 'Rp 21.000.000'
        },
        correct_option: 'C',
        explanation_text: 'Langkah 1: Hitung tarif Saldo Menurun Ganda = 2 × (100% / 5 tahun) = 40% per tahun.\nLangkah 2: Ingat! Pada metode Saldo Menurun Ganda, Nilai Residu TIDAK dikurangkan di awal perhitungan.\n• Penyusutan Tahun 1 (2025) = 40% × Rp 120.000.000 = Rp 48.000.000.\n• Nilai Buku Awal Tahun 2 (2026) = Rp 120.000.000 − Rp 48.000.000 = Rp 72.000.000.\n• Penyusutan Tahun 2 (2026) = 40% × Rp 72.000.000 = Rp 28.800.000.',
        journal_illustration: [
          { date: '31 Des 2026', account: 'Beban Penyusutan Mesin', ref: '5-240', debit: '28.800.000', kredit: '—' },
          { date: '', account: '   Akumulasi Penyusutan Mesin', ref: '1-221', debit: '—', kredit: '28.800.000' }
        ]
      },
      {
        id: 'q-daily-06',
        number: 6,
        track: 'kelas_x',
        topic_tag: 'Jurnal Penyesuaian (Pemakaian Perlengkapan)',
        question_text: 'Di Neraca Saldo bengkel "Tarcisius Motor" per 31 Desember 2026 tercatat akun Perlengkapan Bengkel sebesar Rp 9.400.000. Hasil perhitungan fisik di gudang pada 31 Desember 2026 menunjukkan perlengkapan yang masih tersisa adalah Rp 3.150.000. Jurnal penyesuaian yang benar adalah...',
        table_data: null,
        options: {
          A: '(D) Beban Perlengkapan Rp 3.150.000; (K) Perlengkapan Rp 3.150.000',
          B: '(D) Beban Perlengkapan Rp 6.250.000; (K) Perlengkapan Rp 6.250.000',
          C: '(D) Perlengkapan Rp 6.250.000; (K) Beban Perlengkapan Rp 6.250.000',
          D: '(D) Beban Perlengkapan Rp 9.400.000; (K) Perlengkapan Rp 9.400.000',
          E: '(D) Ikhtisar Laba Rugi Rp 6.250.000; (K) Perlengkapan Rp 6.250.000'
        },
        correct_option: 'B',
        explanation_text: 'Perlengkapan yang telah habis terpakai selama periode berjalan = Saldo Awal di Neraca Saldo (Rp 9.400.000) − Sisa Fisik Akhir (Rp 3.150.000) = Rp 6.250.000.\nMaka Beban Perlengkapan bertambah di Debit Rp 6.250.000 dan akun harta Perlengkapan berkurang di Kredit Rp 6.250.000.',
        journal_illustration: [
          { date: '31 Des 2026', account: 'Beban Perlengkapan Bengkel', ref: '5-140', debit: '6.250.000', kredit: '—' },
          { date: '', account: '   Perlengkapan Bengkel', ref: '1-130', debit: '—', kredit: '6.250.000' }
        ]
      },
      {
        id: 'q-daily-07',
        number: 7,
        track: 'kelas_xi',
        topic_tag: 'Perpajakan (PPN Keluaran & PPN Masukan)',
        question_text: 'Selama masa pajak November 2026, PT Tarcisius Elektronik (PKP) mencatat total penjualan kena pajak sebesar Rp 400.000.000 dan pembelian barang dagang kena pajak dari pemasok PKP sebesar Rp 280.000.000 (tarif PPN 11%). Bagaimanakah status dan nilai PPN pada akhir masa November 2026?',
        table_data: null,
        options: {
          A: 'PPN Lebih Bayar sebesar Rp 13.200.000',
          B: 'PPN Kurang Bayar sebesar Rp 12.000.000',
          C: 'PPN Kurang Bayar sebesar Rp 13.200.000',
          D: 'PPN Kurang Bayar sebesar Rp 30.800.000',
          E: 'PPN Kurang Bayar sebesar Rp 44.000.000'
        },
        correct_option: 'C',
        explanation_text: 'Langkah 1: Hitung PPN Keluaran (VAT Out) = 11% × Rp 400.000.000 = Rp 44.000.000.\nLangkah 2: Hitung PPN Masukan (VAT In) = 11% × Rp 280.000.000 = Rp 30.800.000.\nLangkah 3: Karena PPN Keluaran > PPN Masukan, maka terjadi PPN Kurang Bayar (Utang PPN) sebesar Rp 44.000.000 − Rp 30.800.000 = Rp 13.200.000 yang wajib disetor ke kas negara.',
        journal_illustration: [
          { date: '30 Nov 2026', account: 'PPN Keluaran (VAT Out)', ref: '2-140', debit: '44.000.000', kredit: '—' },
          { date: '', account: '   PPN Masukan (VAT In)', ref: '1-180', debit: '—', kredit: '30.800.000' },
          { date: '', account: '   Utang PPN (PPN Kurang Bayar)', ref: '2-145', debit: '—', kredit: '13.200.000' }
        ]
      },
      {
        id: 'q-daily-08',
        number: 8,
        track: 'lomba',
        topic_tag: 'Laporan Arus Kas (Metode Tidak Langsung)',
        question_text: 'PT Tarcisius Global membukukan Laba Bersih tahun 2026 sebesar Rp 90.000.000. Selama tahun berjalan terdapat Beban Penyusutan Rp 15.000.000, Kenaikan Piutang Usaha Rp 8.000.000, Penurunan Persediaan Rp 5.000.000, dan Kenaikan Utang Usaha Rp 6.000.000. Berapakah Arus Kas Bersih dari Aktivitas Operasi?',
        table_data: null,
        options: {
          A: 'Rp 92.000.000',
          B: 'Rp 98.000.000',
          C: 'Rp 102.000.000',
          D: 'Rp 108.000.000',
          E: 'Rp 114.000.000'
        },
        correct_option: 'D',
        explanation_text: 'Gunakan rumus Arus Kas Aktivitas Operasi (Metode Tidak Langsung):\n• Laba Bersih = Rp 90.000.000\n• (+) Beban Penyusutan (beban non-kas) = +Rp 15.000.000\n• (−) Kenaikan Piutang Usaha = −Rp 8.000.000\n• (+) Penurunan Persediaan = +Rp 5.000.000\n• (+) Kenaikan Utang Usaha = +Rp 6.000.000\nTotal Arus Kas Operasi = 90.000.000 + 15.000.000 − 8.000.000 + 5.000.000 + 6.000.000 = Rp 108.000.000.',
        journal_illustration: [
          { date: 'Rekap CF', account: 'Laba Bersih + Penyusutan (90 jt + 15 jt)', ref: 'CF-OP', debit: '105.000.000', kredit: '—' },
          { date: '', account: 'Penyesuaian Modal Kerja Bersih (−8 jt + 5 jt + 6 jt)', ref: 'CF-WC', debit: '3.000.000', kredit: '—' },
          { date: '', account: '   Arus Kas Bersih Aktivitas Operasi', ref: 'CF-TOT', debit: '—', kredit: '108.000.000' }
        ]
      },
      {
        id: 'q-daily-09',
        number: 9,
        track: 'kelas_xii',
        topic_tag: 'Akuntansi Pemerintah (Jurnal SKPD)',
        question_text: 'Bendahara Pengeluaran SKPD Dinas Pendidikan membayar pembelian alat tulis kantor (ATK) secara tunai menggunakan uang persediaan (UP) sebesar Rp 4.500.000. Berdasarkan PP No. 71 Tahun 2010, pasangan Jurnal Pelaksanaan Anggaran (LRA) yang dicatat oleh SKPD adalah...',
        table_data: null,
        options: {
          A: '(D) Beban Persediaan ATK Rp 4.500.000; (K) Kas di Bendahara Pengeluaran Rp 4.500.000',
          B: '(D) Belanja Bahan Pakai Habis ATK Rp 4.500.000; (K) Perubahan SAL Rp 4.500.000',
          C: '(D) Perubahan SAL Rp 4.500.000; (K) Belanja Bahan Pakai Habis ATK Rp 4.500.000',
          D: '(D) Belanja Bahan Pakai Habis ATK Rp 4.500.000; (K) RK-PPKD Rp 4.500.000',
          E: 'Tidak dijurnal di LRA karena menggunakan dana UP'
        },
        correct_option: 'B',
        explanation_text: 'Perhatikan yang ditanyakan adalah Jurnal Pelaksanaan Anggaran (LRA - Basis Kas):\n• Pada Jurnal Finansial (LO): (D) Beban Persediaan ATK Rp 4.500.000 / (K) Kas di Bendahara Pengeluaran Rp 4.500.000.\n• Pada Jurnal Anggaran (LRA): Setiap terjadi pengeluaran kas belanja daerah, akun Belanja didebit dan akun penyeimbang "Perubahan SAL" dikredit sebesar Rp 4.500.000.',
        journal_illustration: [
          { date: 'Jurnal LRA', account: 'Belanja Bahan Pakai Habis ATK (LRA)', ref: '5-1-2', debit: '4.500.000', kredit: '—' },
          { date: '', account: '   Perubahan SAL', ref: '0-0-0', debit: '—', kredit: '4.500.000' }
        ]
      },
      {
        id: 'q-daily-10',
        number: 10,
        track: 'lomba',
        topic_tag: 'Rekonsiliasi Fiskal & Analisis Rasio (HOTS)',
        question_text: 'PT Tarcisius Prima memiliki Total Aset Lancar Rp 180.000.000 (terdiri atas Kas Rp 50.000.000, Piutang Usaha Rp 55.000.000, dan Persediaan Barang Dagang Rp 75.000.000) serta Total Liabilitas Jangka Pendek sebesar Rp 70.000.000. Berapakah rasio cepat (Quick Ratio / Acid-Test Ratio) perusahaan tersebut?',
        table_data: null,
        options: {
          A: '2,57 kali (257%)',
          B: '1,80 kali (180%)',
          C: '1,50 kali (150%)',
          D: '1,07 kali (107%)',
          E: '0,71 kali (71%)'
        },
        correct_option: 'C',
        explanation_text: 'Langkah 1: Ingat rumus Quick Ratio (Rasio Cepat) mengeluarkan Persediaan dari Aset Lancar karena persediaan memerlukan waktu paling lama untuk dikonversi menjadi kas.\nLangkah 2: Quick Assets = Aset Lancar (Rp 180.000.000) − Persediaan (Rp 75.000.000) = Rp 105.000.000 (atau Kas Rp 50 jt + Piutang Rp 55 jt).\nLangkah 3: Quick Ratio = Rp 105.000.000 ÷ Rp 70.000.000 = 1,50 kali (150%).',
        journal_illustration: [
          { date: 'Analisis Likuiditas', account: 'Aset Sangat Likuid (Kas Rp 50 jt + Piutang Rp 55 jt)', ref: 'QA', debit: '105.000.000', kredit: '—' },
          { date: '', account: '   Liabilitas Jangka Pendek (Pembagi Rasio = 1,50x)', ref: 'CL', debit: '—', kredit: '70.000.000' }
        ]
      }
    ]
  },

  // 4. Data Leaderboard Siswa SMK PL Tarcisius (Diambil secara live dari Supabase Database public.users)
  leaderboardUsers: [],

  // 5. Sampel Batch Dokumen untuk Simulasi Multi-Document Question Parser (PRD BAB 3.5)
  sampleParserBatches: {
    docx: {
      file_name: 'Contoh_Soal_Jurnal_Penyesuaian_XI.docx',
      file_type: 'docx',
      size_kb: 428,
      parser_engine: 'mammoth.js (.docx) + Gemini 2.5 Flash JSON Normalizer',
      questions: [
        {
          id: 'stg-docx-1',
          track: 'kelas_xi',
          topic_tag: 'Piutang Tak Tertagih (Metode Cadangan)',
          question_text: 'Saldo Piutang Dagang PT Tarcisius per 31 Desember 2026 sebesar Rp 150.000.000 dan saldo Cadangan Kerugian Piutang (Kredit) Rp 1.200.000. Jika perusahaan menetapkan taksiran piutang tak tertagih sebesar 2% dari saldo piutang akhir, berapakah Beban Kerugian Piutang yang dijurnal pada 31 Desember 2026?',
          options: {
            A: 'Rp 3.000.000',
            B: 'Rp 4.200.000',
            C: 'Rp 1.800.000',
            D: 'Rp 1.200.000',
            E: 'Rp 2.400.000'
          },
          correct_option: 'C',
          explanation_text: 'Target saldo akhir CKP (Pendekatan Neraca) = 2% × Rp 150.000.000 = Rp 3.000.000. Karena sudah ada saldo Kredit CKP Rp 1.200.000, maka tambahan Beban Kerugian Piutang = Rp 3.000.000 − Rp 1.200.000 = Rp 1.800.000.',
          has_table_attachment: true,
          table_data: {
            title: 'Cuplikan Buku Besar Pembantu Piutang & CKP (31 Des 2026)',
            headers: ['Kode Akun', 'Nama Akun', 'Debit (Rp)', 'Kredit (Rp)'],
            rows: [
              ['1-120', 'Piutang Dagang', '150.000.000', '—'],
              ['1-121', 'Cadangan Kerugian Piutang (Saldo Sebelum AJP)', '—', '1.200.000']
            ]
          }
        },
        {
          id: 'stg-docx-2',
          track: 'kelas_xi',
          topic_tag: 'Kas Kecil (Imprest Fund System)',
          question_text: 'Pada tanggal 28 November 2026, pemegang Kas Kecil melakukan pengisian kembali dana kas kecil (metode Dana Tetap / Imprest) atas pengeluaran: beban bensin Rp 350.000, perlengkapan kantor Rp 480.000, dan beban konsumsi rapat Rp 270.000. Akun apakah yang dikredit pada saat pengisian kembali tersebut?',
          options: {
            A: 'Kas Kecil sebesar Rp 1.100.000',
            B: 'Kas di Bank sebesar Rp 1.100.000',
            C: 'Ikhtisar Beban Kas Kecil sebesar Rp 1.100.000',
            D: 'Utang Biaya sebesar Rp 1.100.000',
            E: 'Tidak dijurnal pada saat pengisian kembali'
          },
          correct_option: 'B',
          explanation_text: 'Pada metode Imprest (Dana Tetap), saat pengisian kembali (replenishment) jurnalnya adalah mendebit rupa-rupa beban/perlengkapan Rp 1.100.000 dan mengkredit Kas di Bank sebesar Rp 1.100.000 agar saldo fisik Kas Kecil kembali ke plafon tetapnya.',
          has_table_attachment: false,
          table_data: null
        }
      ]
    },
    pdf: {
      file_name: 'Bank_Soal_LKS_Akuntansi_2026.pdf',
      file_type: 'pdf',
      size_kb: 1840,
      parser_engine: 'pdf-parse (.pdf) + Gemini 2.5 Flash JSON Normalizer',
      questions: [
        {
          id: 'stg-pdf-1',
          track: 'lomba',
          topic_tag: 'Koreksi Fiskal & PPh Badan Pasal 31E',
          question_text: 'PT Tarcisius Nusantara memiliki peredaran bruto (omzet) tahun 2026 sebesar Rp 4.200.000.000 dan Penghasilan Kena Pajak (PKP) setelah rekonsiliasi fiskal sebesar Rp 500.000.000. Karena omzet di bawah Rp 4,8 Miliar, berapakah PPh Badan Terutang tahun 2026 setelah fasilitas pengurangan tarif Pasal 31E (50% × 22%)?',
          options: {
            A: 'Rp 110.000.000',
            B: 'Rp 82.500.000',
            C: 'Rp 55.000.000',
            D: 'Rp 50.000.000',
            E: 'Rp 21.000.000'
          },
          correct_option: 'C',
          explanation_text: 'Karena peredaran bruto Rp 4,2 Miliar <= Rp 4,8 Miliar, maka seluruh PKP (Rp 500.000.000) memperoleh fasilitas pengurangan tarif 50% dari tarif normal 22% (tarif efektif 11%). PPh Badan Terutang = 11% × Rp 500.000.000 = Rp 55.000.000.',
          has_table_attachment: true,
          table_data: {
            title: 'Ringkasan Kertas Kerja PPh Badan PT Tarcisius Nusantara',
            headers: ['Komponen Perhitungan Pajak', 'Nominal (Rp)'],
            rows: [
              ['Peredaran Bruto (Omzet) Tahun 2026', '4.200.000.000'],
              ['Penghasilan Kena Pajak (Fiskal)', '500.000.000'],
              ['Tarif Efektif Fasilitas Pasal 31E (50% × 22%)', '11%']
            ]
          }
        },
        {
          id: 'stg-pdf-2',
          track: 'lomba',
          topic_tag: 'Penilaian Persediaan (FIFO Perpetual)',
          question_text: 'Persediaan awal Barang X adalah 100 unit @ Rp 50.000. Tanggal 10 Nov dibeli 150 unit @ Rp 56.000. Tanggal 18 Nov terjual 180 unit. Dengan metode FIFO Perpetual, berapakah Harga Pokok Penjualan (HPP) atas transaksi tanggal 18 November tersebut?',
          options: {
            A: 'Rp 9.000.000',
            B: 'Rp 9.480.000',
            C: 'Rp 9.720.000',
            D: 'Rp 10.080.000',
            E: 'Rp 3.920.000'
          },
          correct_option: 'B',
          explanation_text: 'Metode FIFO mengambil lapisan persediaan paling awal terlebih dahulu:\n• 100 unit pertama dari saldo awal @ Rp 50.000 = Rp 5.000.000.\n• 80 unit sisanya dari pembelian 10 Nov @ Rp 56.000 = Rp 4.480.000.\nTotal HPP (180 unit) = Rp 5.000.000 + Rp 4.480.000 = Rp 9.480.000.',
          has_table_attachment: false,
          table_data: null
        }
      ]
    },
    xlsx: {
      file_name: 'Template_Soal_HPP_Manufaktur_XII.xlsx',
      file_type: 'xlsx',
      size_kb: 315,
      parser_engine: 'SheetJS (xlsx) + Gemini 2.5 Flash JSON Normalizer',
      questions: [
        {
          id: 'stg-xlsx-1',
          track: 'kelas_xii',
          topic_tag: 'Biaya Konversi & Biaya Utama Manufaktur',
          question_text: 'Selama bulan November 2026, PT Tarcisius Tekstil mengeluarkan Biaya Bahan Baku Langsung Rp 95.000.000, Biaya Tenaga Kerja Langsung Rp 60.000.000, dan Biaya Overhead Pabrik Rp 40.000.000. Berapakah besarnya Biaya Utama (Prime Cost) dan Biaya Konversi (Conversion Cost)?',
          options: {
            A: 'Prime Cost Rp 155.000.000 dan Conversion Cost Rp 100.000.000',
            B: 'Prime Cost Rp 135.000.000 dan Conversion Cost Rp 155.000.000',
            C: 'Prime Cost Rp 195.000.000 dan Conversion Cost Rp 100.000.000',
            D: 'Prime Cost Rp 100.000.000 dan Conversion Cost Rp 155.000.000',
            E: 'Prime Cost Rp 155.000.000 dan Conversion Cost Rp 135.000.000'
          },
          correct_option: 'A',
          explanation_text: '• Biaya Utama (Prime Cost) = BBB + BTKL = Rp 95.000.000 + Rp 60.000.000 = Rp 155.000.000.\n• Biaya Konversi (Conversion Cost) = BTKL + BOP = Rp 60.000.000 + Rp 40.000.000 = Rp 100.000.000.',
          has_table_attachment: false,
          table_data: null
        }
      ]
    }
  }
};
