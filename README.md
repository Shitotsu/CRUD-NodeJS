# Simulasi CRUD MySQL dengan Stream XOR

Aplikasi **terminal (CLI) Node.js** untuk menyimpan data kontak (nama dan email) menggunakan operasi Create, Read, Update, dan Delete. Nama dan email dienkripsi sebelum masuk ke MySQL, lalu didekripsi saat dibaca. MySQL dijalankan melalui Docker Compose.

## Persyaratan

- Node.js **20.18 atau lebih baru** dan npm.
- Docker Engine atau Docker Desktop yang sedang berjalan, dengan Docker Compose v2.
- Port lokal `3307` tersedia. Tidak perlu menginstal server MySQL di komputer.

Jalankan semua perintah dari direktori proyek.

## Menjalankan aplikasi

```sh
npm ci
npm run setup
npm run db:up
npm start -- help
```

`npm run setup` membuat `.env` dari `.env.example` dan menghasilkan `XOR_KEY` acak 32 byte (64 karakter heksadesimal). Jika kunci sudah ada, perintah mempertahankannya. `.env` tidak dimasukkan ke Git. Simpan salinannya karena data tidak bisa didekripsi jika kunci hilang atau diganti.

`npm run db:up` menjalankan MySQL 8.4 dan menunggu sampai tabel siap dipakai. Penarikan image pertama memerlukan internet dan bisa memakan waktu beberapa menit. Konfigurasi bawaan:

| Variabel | Nilai / fungsi |
| --- | --- |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `3307`, diteruskan ke port 3306 container |
| `DB_USER` | `crud_xor` |
| `DB_PASSWORD` | `crud_local_password` |
| `DB_NAME` | `crud_stream_xor` (sesuai schema dan Docker) |
| `MYSQL_ROOT_PASSWORD` | `root_local_password`, untuk administrasi container |
| `XOR_KEY` | Dibuat otomatis oleh `npm run setup` |

Sandi bawaan hanya untuk simulasi lokal. Jika perlu mengubah port atau sandi, edit `.env` sebelum menjalankan database pertama kali. Docker menyimpan data pada volume `mysql_data`; perubahan sandi di `.env` tidak mengganti sandi akun yang sudah tersimpan dalam volume.

## Simulasi CRUD

Buat kontak, lalu gunakan ID yang ditampilkan aplikasi untuk perintah berikutnya (contoh di bawah memakai ID `1`).

```sh
npm start -- create "Budi Santoso" "budi@example.com"
npm start -- read
npm start -- read 1
npm start -- update 1 "Budi Pratama" "budi.pratama@example.com"
npm start -- read 1
```

Bandingkan data asli yang ditampilkan aplikasi dengan data terenkripsi di MySQL:

```sh
docker compose exec mysql mysql -u crud_xor -p crud_stream_xor
```

Masukkan `DB_PASSWORD`, kemudian jalankan:

```sql
SELECT id, HEX(nonce) AS nonce, HEX(ciphertext) AS ciphertext, HEX(tag) AS tag
FROM kontak;
EXIT;
```

Nama dan email tidak disimpan sebagai kolom plaintext. Hapus kontak dan pastikan daftar berubah:

```sh
npm start -- delete 1
npm start -- read
```

Nama wajib diisi (maksimal 150 karakter), email harus valid (maksimal 254 karakter), dan ID berupa bilangan bulat positif. ID yang tidak ditemukan, argumen keliru, serta kegagalan dekripsi menghasilkan pesan `Gagal:` dan exit code `1`.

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

`npm test` menguji round-trip UTF-8 lintas blok, nonce baru, serta penolakan ciphertext yang diubah dan kunci yang salah, tanpa database.

`npm run test:integration` benar-benar menjalankan CLI terhadap MySQL yang dikonfigurasi di `.env`: Create, Read tunggal dan daftar, Update, Delete, validasi input, ID yang tidak ditemukan, pemeriksaan ciphertext tersimpan, serta penolakan data yang dimanipulasi. Tes membuat satu kontak sementara dan membersihkannya setelah selesai; gunakan database lokal untuk pengujian. Tes memerlukan database aktif dan kunci valid, serta akan gagal jika koneksi tidak tersedia.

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
