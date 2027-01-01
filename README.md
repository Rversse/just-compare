# KomparasiHP

Website komparasi spesifikasi smartphone bergaya tabel berdampingan. Frontend menggunakan HTML, CSS, dan JavaScript biasa. Tidak memakai framework, bundler, build step, atau dependency eksternal.

## Target deployment dan biaya

- GitHub Pages menjadi target uji/deploy statis; gunakan branch `main` dan folder `/(root)`.
- Tidak ada deployment ke Vercel dari repository ini.
- Katalog publik tahap awal tidak membutuhkan backend maupun API key.
- `phones.json` menyimpan kategori dan tiga contoh lokal dari gambar referensi.
- Katalog eksternal dibaca langsung dari static JSON TechAPI (GitHub Pages).

Jika endpoint TechAPI tidak tersedia, contoh lokal tetap dapat digunakan. Katalog TechAPI adalah subset kurasi, bukan database lengkap seluruh HP.

## Sistem visual

- Lapisan visual `fluid.css` menambahkan latar ambient gradient, panel glass, navigasi sticky, kartu dengan depth, state hover/focus, serta breakpoint responsif untuk desktop, tablet, dan ponsel.
- Tidak memakai gambar eksternal, font eksternal, framework, atau library animasi. Animasi dikurangi otomatis ketika sistem memakai `prefers-reduced-motion`.

## Fitur

- Pencarian katalog berbentuk dropdown: daftar hasil tidak tampil sampai pengguna mengetik minimal dua karakter.
- Hasil pencarian dibatasi pada merek populer yang umum dikenal di Indonesia dan model rilis 2018 ke atas.
- Menggabungkan kartu berdasarkan merek, nama model yang dinormalisasi, dan tahun; varian RAM/storage tetap tersedia pada detail tanpa membuat kartu duplikat.
- Nama tampilan dibersihkan dari kode SKU/regional dan alias yang tidak membantu pencarian. Tahun rilis di masa depan disaring.
- Status verifikasi TechAPI ditampilkan pada setiap kartu; data yang belum diverifikasi tidak diberi label sebagai fakta terverifikasi.
- Maksimal dua belas saran ditampilkan per pencarian, diurutkan berdasarkan kecocokan nama dan tahun rilis.
- Maksimal tiga perangkat dipilih untuk perbandingan bersamaan.
- Halaman katalog dengan filter merek, tahun, RAM minimal, chipset, serta rentang harga marketplace Indonesia ketika snapshot DPrice IDR tersedia.
- Halaman detail smartphone dengan sumber per-field, tanggal pembaruan, skor kategori, gambar berlisensi bila tersedia, pemilih varian, harga toko Indonesia, MSRP global dalam USD beserta estimasi IDR, dan riwayat snapshot harga mingguan jika tersedia.
- Favorit dan riwayat dilihat disimpan di localStorage per browser.
- Rekomendasi berdasarkan skor kategori TechAPI pada kandidat terbatas, dengan filter anggaran ketika data harga IDR tersedia; bukan peringkat seluruh katalog atau benchmark independen.
- Snapshot benchmark mentah hanya ditampilkan jika metadata suite/version, platform, unit, tanggal, dan sumber lengkap; skor kategori TechAPI tidak dianggap sebagai AnTuTu/Geekbench/3DMark.
- Tabel komparasi menampilkan sumber dan tanggal per-field; highlight benchmark ditekan jika suite/version/platform/unit tidak sebanding.
- Ekspor komparasi melalui dialog cetak browser (pilih Save as PDF) dan salin tabel/spesifikasi ke clipboard.
- Detail perangkat dimuat saat dipilih, bukan memuat semua detail sekaligus.
- Tabel berdampingan, header dan label spesifikasi sticky, serta filter tampilkan yang berbeda saja.
- Highlight hanya pada nilai numerik yang bisa dibandingkan dengan satuan sebanding.
- URL berbagi menggunakan parameter `?hp=slug-a,slug-b,slug-c`.
- Dark/light mode disimpan di localStorage.
- Status verifikasi, sumber dan tanggal pembaruan data ditampilkan pada header perangkat.
- Nilai yang tidak tersedia ditampilkan sebagai tanda strip (-).
- Harga marketplace lokal dan MSRP global dipisahkan. MSRP USD dari TechAPI ditampilkan sebagai harga rilis referensi dan dikonversi menjadi estimasi IDR memakai kurs referensi USD/IDR bertanggal dari Frankfurter. Konversi ini bukan harga transaksi, harga checkout Indonesia, atau estimasi total impor. Filter harga dan riwayat marketplace hanya aktif untuk observasi IDR dari DPrice.

## Provider katalog

Indeks dan detail diambil dari static JSON berikut:

- https://gettechapi.github.io/TechAPI/v1/smartphones/search.json
- https://gettechapi.github.io/TechAPI/v1/smartphones/<slug>/index.json

File search berisi properti `fields` dan `rows`. Kode mencari posisi kolom berdasarkan nama di `fields`, bukan mengunci posisi kolom. Satu indeks katalog dimuat untuk pencarian; detail hanya dimuat ketika perangkat dipilih, maksimal tiga.

### Filter model yang ditampilkan

- Merek yang diizinkan: Apple, ASUS, Google, HONOR, Huawei, Infinix, iQOO, itel, Motorola, Nokia, Nothing, OnePlus, OPPO, POCO, realme, Redmi, Samsung, Sony, TECNO, vivo, dan Xiaomi.
- Tahun rilis minimal 2018. Record tanpa tahun rilis tidak ditampilkan.
- Untuk grup model dengan beberapa varian, hanya record model dasar yang ditampilkan; spesifikasi RAM/storage diambil dari record detail tersebut.
- Nama berupa kode model mentah pendek (contoh kode alfanumerik) disaring agar daftar lebih mudah dikenali.
- Filter ini adalah kurasi UI, bukan klaim bahwa merek atau model lain tidak valid. Data yang tersaring tidak dihapus dari provider eksternal.

Dokumentasi upstream melaporkan 97.881 record varian smartphone (43.325 produk) dan 27% record terverifikasi pada snapshot dataset yang didokumentasikan. Cakupan dapat berubah dan bukan daftar lengkap semua model. Field yang kosong tetap ditampilkan sebagai -.

### Lisensi dan atribusi

Dataset TechAPI berlisensi **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**. Atribusi yang dipakai di website:

> Data from TechAPI (https://github.com/GetTechAPI/TechAPI), CC BY-SA 4.0

Redistribusi dataset turunan wajib mengikuti ketentuan ShareAlike. Lisensi kode website dan lisensi dataset adalah dua hal terpisah. Periksa lisensi sumber sebelum menyalin atau membundel data ke repository ini.

- Repository: https://github.com/GetTechAPI/TechAPI
- Static API: https://gettechapi.github.io/TechAPI/
- Lisensi data: https://github.com/GetTechAPI/TechAPI/blob/develop/data/LICENSE.md

## Multi-source data engine

Semua provider dinormalisasi ke kontrak data yang sama. Satu field dapat memiliki metadata sumber sendiri: `providerId`, `sourceUrls`, `checkedAt`, dan `verificationStatus`. Nilai yang bertentangan tidak dihapus; resolver memilih kandidat terverifikasi dengan prioritas sumber tertinggi, sambil mempertahankan alternatif untuk audit.

File utama:
- `data/providers.json`: registry provider, status akses, endpoint, lisensi, dan secret name (bukan API key).
- `data/source-policy.json`: urutan prioritas dan kebijakan konflik.
- `data/catalog-index.json`: snapshot katalog ringkas dari TechAPI; frontend memakainya lebih dulu dan fallback ke static API jika snapshot kosong.
- `data/prices.json`: snapshot penawaran marketplace Indonesia dalam IDR dari DPrice.
- `data/exchange-rates.json`: snapshot kurs referensi USD/IDR dari Frankfurter.
- `data/price-watchlist.json`: watchlist DPrice yang dibuat otomatis dari katalog TechAPI, maksimal 40 model/varian dasar per siklus.
- `data/benchmarks.json`: kontrak observasi benchmark. Default kosong sampai sumber resmi/berizin tersedia.
- `scripts/lib/normalizer.mjs`: validasi nilai, prioritas sumber, dan aturan mata uang.
- `scripts/providers/techapi.mjs`: adapter katalog smartphone TechAPI.
- `scripts/providers/dprice.mjs`: adapter harga DPrice opsional.
- `scripts/build-catalog.mjs`, `scripts/refresh-prices.mjs`, dan `scripts/refresh-exchange-rates.mjs`: perintah refresh.

### Provider yang aktif dan yang menunggu akses

| Provider | Cakupan | Kondisi |
|---|---|---|
| TechAPI | Katalog dan spesifikasi smartphone | Aktif, static JSON, tanpa API key, CC BY-SA 4.0 |
| DPrice | Penawaran dan riwayat harga marketplace Indonesia | Opsional, API key, free tier 1.000 request/hari dan 30 request/menit menurut dokumentasi provider |
| Frankfurter | Kurs referensi USD/IDR | Aktif, API publik tanpa API key; kurs disertai tanggal sumber |
| TechAPI MSRP | Harga rilis global USD untuk sebagian model | Aktif jika field `msrp_usd` tersedia; bukan harga retail langsung |
| Geekbench Browser API | Hasil Geekbench | Belum aktif; API masih development dan key harus diminta |
| Produsen | Spesifikasi resmi dan dukungan software | Sumber URL manual per-field; tidak ada satu API publik universal |
| UL 3DMark | Skor 3DMark | Belum aktif; belum ada API publik umum yang diverifikasi untuk integrasi ini |

Dokumentasi provider: [TechAPI](https://github.com/GetTechAPI/TechAPI), [DPrice Developers](https://dprice.id/developers), [Frankfurter](https://frankfurter.dev/), [Geekbench Browser API](https://www.geekbench.com/api/api.html).

API listing harga global GSMArena melalui Anysite tersedia sebagai layanan komersial, tetapi tidak diaktifkan karena paket REST berbayar mulai US$49/bulan. KomparasiHP tidak mengaktifkan layanan tersebut atau mengirim data tanpa konfigurasi biaya yang eksplisit.

### Harga Indonesia (opsional)

1. Buat API key DPrice dan simpan di GitHub repository **Settings → Secrets and variables → Actions** dengan nama `DPRICE_API_KEY`.
2. Workflow membangun watchlist maksimal 40 model dari katalog TechAPI. Jika field verifikasi tersedia, hanya model berstatus verified yang dipilih. Model diprioritaskan berdasarkan merek yang umum di Indonesia. Tidak perlu mengisi watchlist manual.
3. Adapter DPrice menolak listing yang tidak memiliki bukti metadata RAM/storage yang cocok; listing multi-varian yang ambigu tidak dimasukkan.
4. Workflow berjalan otomatis setiap hari pukul 10:41 WIB dan dapat dijalankan manual bila diperlukan. Jika snapshot berubah, workflow langsung commit file harga/watchlist ke `main`; tidak perlu membuat atau menggabungkan PR secara manual.
5. Satu siklus normal maksimal sekitar 80 request DPrice (dua request per model), di bawah kuota gratis yang didokumentasikan. Nilai harga adalah observasi listing, bukan harga checkout final.
6. Setiap refresh menambahkan satu titik riwayat per hari untuk masing-masing model (refresh manual pada hari yang sama mengganti titik hari itu), dibatasi maksimal 52 titik. Grafik di halaman detail adalah riwayat snapshot mingguan KomparasiHP, bukan histori listing penuh dari DPrice.

API key hanya dipakai di GitHub Actions Secret. Jangan mengirim atau menaruhnya di `app.js`, `index.html`, `phones.json`, maupun file hasil build. Jika secret belum diatur atau watchlist kosong, refresh harga dilewati tanpa gagal.

### Pembaruan katalog

Workflow **Refresh smartphone catalog snapshot** berjalan mingguan dan dapat dijalankan manual dari tab Actions. Workflow mengambil rilis TechAPI terbaru, membangun indeks lokal untuk merek yang dikurasi, lalu membuka PR jika snapshot berubah. Detail spesifikasi penuh tetap diambil on demand agar repository tidak menyalin puluhan ribu file detail.

### Benchmark dan konflik antar-sumber

- Jangan menganggap skor kategori TechAPI sebagai AnTuTu, Geekbench, atau 3DMark.
- Benchmark mentah baru boleh masuk jika suite/version, platform, model/varian, score/unit, tanggal, dan source URL diketahui. Highlight hanya aktif saat kelompok pengujian yang dibandingkan identik.
- Harga hanya dibandingkan jika sama-sama IDR, kondisi barang sama, dan varian memori/region sesuai. Penawaran yang tidak memiliki bukti kecocokan RAM/storage tidak ditampilkan sebagai harga model.
- Nilai sumber berbeda disimpan sebagai kandidat; sumber terverifikasi tidak ditimpa sumber yang belum diverifikasi.
- Harga USD global ditampilkan terpisah sebagai MSRP referensi dan boleh dikonversi ke estimasi IDR hanya dengan kurs bertanggal; angka hasil konversi tidak diperlakukan sebagai harga pasar Indonesia.

## Menjalankan data engine lokal

Dengan Node.js 22 (tanpa dependency pihak ketiga):

```bash
node scripts/build-catalog.mjs
node scripts/refresh-exchange-rates.mjs
node scripts/test-data-engine.mjs
```

Untuk refresh harga, set environment variable `DPRICE_API_KEY` dan isi watchlist terlebih dahulu:

```bash
DPRICE_API_KEY=... node scripts/refresh-prices.mjs
```

Jangan memasukkan key ke repository atau commit file environment lokal.

## Menjalankan lokal

Jalankan server statis karena fetch tidak bekerja normal dari skema file://.

```bash
python -m http.server 8000
```

Buka http://localhost:8000.

## GitHub Pages

1. Buka **Settings → Pages** di repository.
2. Di **Build and deployment**, pilih **Deploy from a branch**.
3. Pilih branch `main`, folder `/(root)`, lalu Save.
4. Tunggu GitHub menyelesaikan publish dan buka URL Pages repository.

Pengaturan Pages tidak diubah oleh PR ini. Workflow validasi juga tidak melakukan deployment.

## Struktur

```text
just-compare/
├── .github/
│   └── workflows/
│       ├── validate.yml
│       ├── update-catalog.yml
│       └── refresh-prices.yml
├── data/
│   ├── providers.json
│   ├── source-policy.json
│   ├── catalog-index.json
│   ├── prices.json
│   ├── exchange-rates.json
│   ├── price-watchlist.json
│   └── benchmarks.json
├── scripts/
│   ├── lib/normalizer.mjs
│   ├── providers/techapi.mjs
│   ├── providers/dprice.mjs
│   ├── build-catalog.mjs
│   ├── build-price-watchlist.mjs
│   ├── refresh-prices.mjs
│   ├── refresh-exchange-rates.mjs
│   └── test-data-engine.mjs
├── THIRD_PARTY_NOTICES.md
├── .nojekyll
├── index.html
├── styles.css
├── features.css
├── app.js
├── phones.json
└── README.md
```

## Skema phones.json

- `schemaVersion`: versi skema data lokal.
- `categories[]`: kelompok spesifikasi. Setiap kategori berisi `id`, `name`, dan `items[]`.
- `items[].id`: kunci data di setiap perangkat.
- `items[].label`: label baris tabel.
- `items[].better`: arah metrik untuk highlight, hanya `higher` atau `lower` jika memang bermakna.
- `phones[]`: contoh lokal atau override perangkat.
- `source.name`, `source.url` / `source.urls`, `source.checkedAt`, `source.status`: metadata asal dan pemeriksaan data.
- `specs`: objek yang menggunakan ID kategori dan ID item; tiap nilai berbentuk `{ "display": "...", "numeric": 123 }`. Properti numeric opsional.

Contoh bentuk satu nilai:

```json
{
  "battery": {
    "capacity": {
      "display": "5000 mAh",
      "numeric": 5000
    }
  }
}
```

Tiga perangkat contoh dari gambar referensi tetap berstatus **unverified**. Nilainya tidak boleh dianggap spek atau harga resmi.

## Fitur lokal dan batasan

- Favorit dan riwayat hanya tersimpan pada browser/perangkat yang dipakai. Tidak ada akun atau sinkronisasi lintas perangkat.
- Rekomendasi mengambil skor TechAPI untuk kandidat yang dibatasi pada model terbaru dan model dengan RAM/baterai tinggi; skor kosong tidak dibuat. Skor performa bukan FPS game dan tidak menggantikan pengujian independen.
- Ekspor PDF menggunakan fitur Print browser. Tata letak print disederhanakan ke tabel komparasi; pengguna memilih "Save as PDF" pada dialog cetak.
- Filter harga IDR, batas anggaran rekomendasi, dan panel harga di detail menjadi aktif jika snapshot DPrice memiliki observasi untuk perangkat tersebut. Tanpa API key, refresh DPrice dilewati. Saat API key tersedia, watchlist dibuat otomatis dari katalog TechAPI.
- Riwayat pada grafik adalah snapshot mingguan yang dikumpulkan workflow KomparasiHP, maksimum 52 titik. Ini tidak sama dengan seluruh histori listing DPrice.
- Login, sinkronisasi favorit antarperangkat, dan admin panel tetap memerlukan backend/database.
- Variasi RAM/storage ditampilkan jika dicantumkan oleh indeks. Varian region/jaringan tidak dijanjikan bila metadata sumber tidak menyediakannya.

## Aturan kualitas data

- Jangan mengisi nilai berdasarkan tebakan. Gunakan - bila tidak diketahui.
- `msrp_usd` adalah MSRP referensi global dari TechAPI, bukan harga transaksi. Estimasi rupiah memakai kurs referensi USD/IDR Frankfurter dengan tanggal kurs yang ditampilkan; estimasi ini tidak termasuk pajak, bea masuk, ongkir, atau selisih kurs bank.
- Status resmi Indonesia, TKDN, garansi distributor, PWM, video, focal length, autofocus, UFS, benchmark mentah, dan informasi lain yang tidak disediakan sumber akan tetap -.
- Status `verified` mengikuti metadata record TechAPI. Tanggal `updated_at` ditampilkan sebagai tanggal pembaruan dataset, bukan klaim bahwa semua field diperiksa pada tanggal tersebut.
- Komparasi menampilkan sumber dan tanggal di setiap sel yang memiliki metadata. Harga marketplace berstatus observasi belum terverifikasi sampai pembelian/checkout diperiksa pengguna.
- Highlight muncul saat sedikitnya dua perangkat memiliki angka valid di metrik yang sama. Highlight tidak menilai kualitas perangkat secara keseluruhan.
- Jangan scraping GSMArena.

## Validasi otomatis

GitHub Actions menjalankan pemeriksaan sintaks JavaScript, pengujian normalizer, validasi JSON, snapshot harga IDR, watchlist, dan keberadaan file frontend. Workflow pembaruan data terpisah membuka PR; tidak ada dependency install atau deployment Vercel.

## Migrasi ke API sendiri

Provider eksternal dikapsulkan dalam fungsi `loadRemoteCatalog()` dan `ensureSelectedDetails()` di `app.js`. Jika kelak dibutuhkan backend, fungsi tersebut dapat diarahkan ke endpoint milik sendiri. API key privat hanya boleh berada di environment variable server; jangan masukkan ke `app.js`, `index.html`, atau `phones.json`.
