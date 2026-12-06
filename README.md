# Backend CRUD Kontak dengan MySQL dan Stream XOR

Aplikasi **backend web Node.js** dengan REST API JSON untuk menyimpan data kontak (nama dan email) menggunakan operasi Create, Read, Update, dan Delete. Server menggunakan modul HTTP bawaan Node.js tanpa framework tambahan. Nama dan email dienkripsi sebelum masuk ke MySQL, lalu didekripsi saat dibaca. MySQL dijalankan melalui Docker Compose.

## Persyaratan

- Node.js **20.18 atau lebih baru** dan npm.
- Docker Engine atau Docker Desktop yang sedang berjalan, dengan Docker Compose v2.
- Port lokal `3000` (API) dan `3307` (MySQL) tersedia. Tidak perlu menginstal server MySQL di komputer.

Jalankan semua perintah dari direktori proyek.

## Menjalankan aplikasi

```sh
npm ci
npm run setup
npm run db:up
npm start
```

API tersedia di `http://localhost:3000/api/kontak`. Gunakan `npm run dev` untuk menjalankan server dengan restart otomatis saat kode berubah. Server memeriksa koneksi dan tabel MySQL sebelum menerima request. Hentikan dengan `Ctrl+C`.

`npm run setup` membuat `.env` dari `.env.example` dan menghasilkan `XOR_KEY` acak 32 byte (64 karakter heksadesimal). Jika kunci sudah ada, perintah mempertahankannya. `.env` tidak dimasukkan ke Git. Simpan salinannya karena data tidak bisa didekripsi jika kunci hilang atau diganti.

`npm run db:up` menjalankan MySQL 8.4 dan menunggu sampai tabel siap dipakai. Penarikan image pertama memerlukan internet dan bisa memakan waktu beberapa menit. Konfigurasi bawaan:

| Variabel | Nilai / fungsi |
| --- | --- |
| `PORT` | `3000`, port HTTP API (opsional) |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `3307`, diteruskan ke port 3306 container |
| `DB_USER` | `crud_xor` |
| `DB_PASSWORD` | `crud_local_password` |
| `DB_NAME` | `crud_stream_xor` (sesuai schema dan Docker) |
| `MYSQL_ROOT_PASSWORD` | `root_local_password`, untuk administrasi container |
| `XOR_KEY` | Dibuat otomatis oleh `npm run setup` |

Sandi bawaan hanya untuk simulasi lokal. Jika perlu mengubah port atau sandi, edit `.env` sebelum menjalankan database pertama kali. Docker menyimpan data pada volume `mysql_data`; perubahan sandi di `.env` tidak mengganti sandi akun yang sudah tersimpan dalam volume.

## Endpoint CRUD

Semua response menggunakan JSON. POST dan PUT wajib menyertakan header `Content-Type: application/json` dan body dengan field `nama` serta `email`. PUT mengganti kedua field kontak.

| Metode | Endpoint | Fungsi | Status sukses |
| --- | --- | --- | --- |
| GET | `/api/kontak` | Daftar semua kontak | 200 |
| GET | `/api/kontak/:id` | Detail kontak | 200 |
| POST | `/api/kontak` | Buat kontak | 201 |
| PUT | `/api/kontak/:id` | Perbarui kontak | 200 |
| DELETE | `/api/kontak/:id` | Hapus kontak | 200 |

Contoh request menggunakan curl (Bash). Ganti ID `1` dengan ID hasil POST:

```sh
curl -i -X POST http://localhost:3000/api/kontak \
  -H 'Content-Type: application/json' \
  -d '{"nama":"Budi Santoso","email":"budi@example.com"}'

curl http://localhost:3000/api/kontak
curl http://localhost:3000/api/kontak/1

curl -X PUT http://localhost:3000/api/kontak/1 \
  -H 'Content-Type: application/json' \
  -d '{"nama":"Budi Pratama","email":"budi.pratama@example.com"}'

curl -X DELETE http://localhost:3000/api/kontak/1
```

Contoh response POST (header `Location: /api/kontak/1`):

```json
{"data":{"id":1,"nama":"Budi Santoso","email":"budi@example.com"}}
```

GET detail dan PUT mengembalikan objek kontak dalam `data`. GET daftar mengembalikan array dalam `data`, atau `{"data":[]}` jika kosong. DELETE mengembalikan `{"message":"Kontak ID 1 dihapus."}`.

Nama wajib diisi (maksimal 150 karakter), email harus valid (maksimal 254 karakter), dan ID berupa bilangan bulat antara 1 dan 4294967295. Spasi di awal dan akhir nama/email dihapus. Body request dibatasi 16 KB.

| Status error | Penyebab |
| --- | --- |
| 400 | Input, ID, atau JSON tidak valid |
| 404 | Kontak atau endpoint tidak ditemukan |
| 405 | Metode HTTP tidak didukung; header `Allow` berisi metode yang tersedia |
| 413 | Body melebihi 16 KB |
| 415 | Content-Type bukan application/json |
| 500 | Kegagalan database atau dekripsi; detail dicatat di terminal server |

Contoh response error:

```json
{"message":"Kontak ID 1 tidak ditemukan."}
```

API ini untuk simulasi lokal dan belum memiliki autentikasi. Backend menyediakan JSON untuk klien seperti curl, Postman, atau frontend terpisah.

Bandingkan data asli dari API dengan data terenkripsi di MySQL:

```sh
docker compose exec mysql mysql -u crud_xor -p crud_stream_xor
```

Masukkan `DB_PASSWORD`, kemudian jalankan:

```sql
SELECT id, HEX(nonce) AS nonce, HEX(ciphertext) AS ciphertext, HEX(tag) AS tag
FROM kontak;
EXIT;
```

Nama dan email tidak disimpan sebagai kolom plaintext. Gunakan kembali `XOR_KEY` yang sama untuk membaca data dari versi CLI sebelumnya; schema database tetap kompatibel.

## Cara kerja Stream XOR

1. **Create / Update:** nama dan email diserialisasi menjadi JSON UTF-8. Setiap enkripsi membuat nonce acak 16 byte.
2. Kunci utama diturunkan menjadi dua kunci dengan HMAC-SHA-256: kunci pembangkit keystream dan kunci autentikasi. Keystream dibangkitkan per blok 32 byte menggunakan HMAC atas nonce dan penghitung blok 32-bit big-endian, dimulai dari nol.
3. Setiap byte plaintext di-XOR dengan byte keystream: `C = P XOR K`. Database menyimpan nonce, ciphertext, dan tag HMAC-SHA-256 atas nonce dan ciphertext.
4. **Read:** tag diverifikasi terlebih dahulu. Aplikasi membangkitkan ulang keystream menggunakan kunci dan nonce yang sama, lalu menghitung `P = C XOR K` karena `(P XOR K) XOR K = P`.
5. **Delete:** baris dihapus berdasarkan ID. Semua operasi yang memakai input pengguna menggunakan parameter SQL.

Nonce baru membuat enkripsi kontak yang sama menghasilkan ciphertext berbeda. Kunci yang salah atau ciphertext yang diubah menyebabkan verifikasi gagal. Implementasi ini adalah konstruksi Stream XOR untuk pembelajaran, bukan algoritme standar seperti AES. Tag melindungi nonce dan ciphertext; tag tidak mengikat ID baris. ID dan panjang ciphertext tetap terlihat. Untuk kebutuhan produksi, gunakan algoritme AEAD standar yang telah diaudit.

## Pengujian

```sh
npm test
npm run db:up
npm run test:integration
```

`npm test` menguji enkripsi serta HTTP API tanpa MySQL: CRUD, bentuk response, validasi field dan ID, JSON rusak, batas body, Content-Type, routing, metode HTTP, dan penanganan error internal. Tes HTTP menggunakan port lokal sementara.

`npm run test:integration` menjalankan request HTTP terhadap MySQL yang dikonfigurasi di `.env`: Create, Read tunggal dan daftar, Update, Delete, ID yang tidak ditemukan, pemeriksaan ciphertext tersimpan, serta penolakan data yang dimanipulasi. Tes membuat satu kontak sementara dan membersihkannya setelah selesai; gunakan database lokal untuk pengujian. Tes memerlukan database aktif dan kunci valid, serta akan gagal jika koneksi tidak tersedia.

## Dump dan pemulihan database

- `schema.sql`: struktur awal yang dieksekusi otomatis saat volume MySQL pertama dibuat.
- `database/dump.sql`: dump MySQL berisi struktur database kosong, dihasilkan dari MySQL Docker setelah pengujian. Tidak ada kontak pribadi atau kunci di dalamnya.

Impor dump melalui klien MySQL di container (berlaku di Bash dan PowerShell). Ganti nama pengguna bila `DB_USER` diubah:

```sh
docker compose cp database/dump.sql mysql:/tmp/crud-dump.sql
docker compose exec mysql mysql -u crud_xor -p crud_stream_xor
```

Di prompt MySQL:

```sql
SOURCE /tmp/crud-dump.sql;
EXIT;
```

**Impor dump mengganti tabel `kontak`**, sehingga isi tabel yang ada akan hilang. Untuk membuat backup terbaru berisi kontak terenkripsi (Bash):

```sh
mkdir -p database
docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump --no-tablespaces --set-gtid-purged=OFF --hex-blob -u "$MYSQL_USER" crud_stream_xor' > database/backup.sql
```

Simpan `.env` beserta `XOR_KEY` secara terpisah dari dump. Backup ciphertext memerlukan kunci asli agar dapat dibaca setelah dipulihkan.

## Menghentikan dan mengatasi masalah

```sh
npm run db:down
docker compose logs mysql
```

`db:down` menghentikan container, tetapi mempertahankan data pada volume. Jika port 3307 dipakai, ubah `DB_PORT` lalu jalankan kembali `npm run db:up`. Jika Docker tidak dapat diakses, pastikan daemon/Docker Desktop aktif dan akun memiliki akses Docker. Untuk `Access denied`, cocokkan sandi `.env` dengan sandi saat volume pertama kali dibuat. Jika verifikasi data gagal, gunakan kembali `XOR_KEY` yang dipakai saat data dibuat.

Untuk **menghapus seluruh database lokal** dan mengulang inisialisasi, jalankan `docker compose down -v`, lalu `npm run db:up`. Perintah `down -v` menghapus volume beserta semua kontak; simpan backup terlebih dahulu jika diperlukan.
