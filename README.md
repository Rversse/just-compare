# KomparasiHP

Website perbandingan spesifikasi smartphone berbasis HTML, CSS, dan JavaScript biasa. Tidak memakai framework atau dependency eksternal.

## Menjalankan lokal

Karena browser membatasi `fetch()` dari URL `file://`, jalankan melalui server statis dari folder proyek:

```bash
python -m http.server 8000
```

Buka `http://localhost:8000`.

## File

- `index.html` — struktur halaman dan elemen UI.
- `styles.css` — dark/light theme, tabel sticky, responsivitas.
- `app.js` — pencarian, pilihan maksimal 3 HP, tabel, filter beda saja, highlight nilai terbaik, URL share, tema.
- `phones.json` — sumber data perangkat dan skema kategori.

## Skema `phones.json`

```json
{
  "schemaVersion": 1,
  "currency": "IDR",
  "categories": [
    {
      "id": "battery",
      "name": "Baterai",
      "items": [
        {
          "id": "capacity",
          "label": "Kapasitas",
          "metric": "capacity",
          "better": "higher"
        }
      ]
    }
  ],
  "phones": [
    {
      "id": "contoh-hp",
      "name": "Contoh HP",
      "brand": "Merek",
      "source": {
        "name": "Nama sumber",
        "url": "https://contoh.invalid",
        "checkedAt": "2027-01-01",
        "status": "verified",
        "note": "Catatan sumber"
      },
      "specs": {
        "battery": {
          "capacity": {
            "display": "5000 mAh",
            "numeric": 5000
          }
        }
      }
    }
  ]
}
```

### Aturan pengisian data

- `display`: teks yang ditampilkan di tabel. Isi `"-"` bila tidak diketahui.
- `numeric`: angka opsional untuk perbandingan otomatis. Isi hanya jika angka tersebut benar-benar diketahui dan satuannya sebanding antarmodel.
- `better`: `higher` atau `lower`. Dipakai untuk menentukan nilai terbaik pada baris numerik. Jangan gunakan untuk spesifikasi yang tidak punya arah "lebih baik" universal.
- `source.status`: gunakan `verified` untuk data yang sudah diverifikasi; `unverified` untuk data yang belum diverifikasi.
- `source.checkedAt`: tanggal pemeriksaan data format `YYYY-MM-DD`.
- `source.url`: URL sumber spesifik jika tersedia; boleh string kosong bila tidak ada.
- Semua data tiap HP berada di `specs` dan dikelompokkan menggunakan ID kategori serta item.

## Logika highlight

Highlight hanya aktif jika:
1. item mempunyai properti `better`;
2. minimal dua perangkat memiliki nilai `numeric` valid;
3. nilai dibandingkan pada metrik dan satuan yang sama.

Aplikasi tidak menganggap nilai `"-"` sebagai nol. Untuk skor benchmark, durasi baterai, refresh rate, kapasitas, dan charging, pastikan metode pengukuran setara sebelum menambahkan angka.

## URL yang bisa dibagikan

Contoh:

`/?hp=vivo-x500-pro-max,poco-f9-ultra`

ID perangkat diambil dari `phones.json`. Maksimal tiga ID valid yang dipulihkan dari URL.

## Migrasi ke API

Saat ini `app.js` membaca `phones.json` melalui fungsi `loadPhoneData()`. Ketika API siap, ubah fungsi tersebut menjadi `fetch("/api/phones")` dan pertahankan bentuk JSON respons agar renderer tetap sama.

Jika API memerlukan API key:
- simpan key hanya di environment variable server;
- browser memanggil endpoint backend milik aplikasi;
- backend yang berkomunikasi dengan penyedia data;
- jangan menaruh key di `app.js`, HTML, atau `phones.json`.

Contoh bentuk fungsi pengganti:

```js
async function loadPhoneData() {
  const response = await fetch("/api/phones");
  if (!response.ok) throw new Error("Gagal memuat data API.");
  return response.json();
}
```

## Catatan data contoh

Tiga perangkat awal dan nilai yang terisi berasal dari gambar referensi pengguna. Informasi tersebut belum diverifikasi secara independen. Seluruh spesifikasi lain yang tidak terlihat pada gambar sengaja diisi `"-"`. Jangan menganggap nama model atau nilai contoh sebagai produk/konfigurasi resmi sebelum diverifikasi dari sumber yang sah.
