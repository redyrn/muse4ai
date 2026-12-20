# Muse4AI Operator (Android)

Aplikasi Android operator untuk Muse4AI di PC Redy. Kotlin native,
Jetpack Compose + Material 3, single-activity, UI Bahasa Indonesia,
bukan WebView.

- `applicationId`: `id.redy.muse4ai.operator`
- `versionName`: `0.3.0` (versionCode 3)
- minSdk 29 (Android 10), target/compile SDK 34
- Target ukuran APK: ≤ 25 MB (dijaga gate di CI)

## ⚠️ APK uji — debug signing

APK dari `assembleDebug`/CI ditandatangani **kunci debug bawaan Android**,
bukan kunci rilis stabil Redy. Artinya:

- Cocok untuk uji pairing/task di HP Redy.
- Update menimpa versi berikutnya hanya terjamin bila kunci debug yang
  sama; APK rilis bertanda tangan stabil nanti mungkin harus install
  ulang (pairing ulang), karena tanda tangannya beda.
- Jangan distribusikan APK debug ini sebagai rilis resmi.

## Update langsung (Cek Update)

Kartu **Update aplikasi** ada di tab Karyawan dan di layar pairing:

1. **Cek Update** mengambil manifest
   `https://github.com/redyrn/muse4ai/releases/latest/download/latest.json`
   (skema `{version, date, page, notes:[{en,vi}], windows:{...},
   android:{version, versionCode, url, sha256, bytes}}`; bagian windows
   diabaikan Android, notes `en` didahulukan lalu `vi`).
2. Kartu menampilkan versi sekarang/terbaru, tanggal, catatan, dan status.
   Update hanya ditawarkan bila `versionCode` **dan** `version` sama-sama
   lebih baru; downgrade/tidak konsisten ditolak, rilis tanpa bagian
   `android` dilaporkan apa adanya.
3. **Unduh & pasang** mengunduh APK ke cache internal aplikasi dengan
   progress, lalu memverifikasi ukuran persis + SHA-256 dari manifest.
   Gagal verifikasi = file dihapus, update dibatalkan. Pairing/data tidak
   dihapus; pemasangan menimpa aplikasi lewat installer resmi Android
   (FileProvider + `ACTION_VIEW`
   `application/vnd.android.package-archive`).
4. Bila izin "install unknown apps" untuk aplikasi ini belum diberikan,
   kartu mengarahkan ke Settings (`ACTION_MANAGE_UNKNOWN_APP_SOURCES`);
   sesudah izin diberikan, tekan **Pasang sekarang**.

Keamanan unduhan (`core/UpdateCore.kt` + `data/UpdateClient.kt`, ada unit
test-nya):

- Hanya HTTPS. URL APK wajib persis host `github.com` path
  `/redyrn/muse4ai/releases/download/<tag>/<file>.apk` (tag Android boleh
  sama dengan release Windows), tanpa query/fragment/userinfo/port aneh;
  halaman rilis wajib `/redyrn/muse4ai/releases/...`.
- Redirect diikuti manual maks 5 dan setiap tujuan divalidasi: hanya
  `github.com`, `objects.githubusercontent.com`, atau
  `release-assets.githubusercontent.com`; kembali ke `github.com` harus
  tetap pola download rilis repo ini.
- Batas ukuran: manifest ≤ 256 KiB, APK ≤ 100 MiB (gate APK sendiri
  ≤ 25 MB); unduhan melebihi `bytes` manifest langsung dibatalkan.

## Signing rilis stabil

Supaya update bisa menimpa tanpa uninstall/pairing ulang, APK rilis harus
selalu ditandatangani kunci yang sama. Konfigurasinya di
`app/build.gradle.kts`, nilainya **tidak pernah** ditulis di repo:

| Environment / CI secret | Gradle property lokal (mis. `~/.gradle/gradle.properties`) |
| --- | --- |
| `ANDROID_KEYSTORE_PATH` | `muse4ai.keystorePath` |
| `ANDROID_KEYSTORE_PASSWORD` | `muse4ai.keystorePassword` |
| `ANDROID_KEY_ALIAS` | `muse4ai.keyAlias` |
| `ANDROID_KEY_PASSWORD` | `muse4ai.keyPassword` |

Di CI, keystore biasanya disimpan sebagai secret base64
`ANDROID_KEYSTORE_BASE64`, di-decode workflow ke file sementara, lalu
`ANDROID_KEYSTORE_PATH` menunjuk file itu. Aturan gerbangnya:

- Keempat nilai ada → `assembleRelease`/`bundleRelease` ditandatangani
  kunci stabil tersebut (V1+V2).
- Sebagian ada → build gagal menyebut nama yang kurang (tanpa nilai).
- Tidak ada sama sekali → `assembleRelease`/`bundleRelease` **gagal**
  dengan pesan jelas. Rilis tidak pernah diam-diam memakai kunci debug;
  kunci debug hanya untuk `assembleDebug`.
- Kunci/keystore tidak dibuat atau di-commit dari repo ini. Kehilangan
  kunci stabil = update menimpa berhenti (harus uninstall + pairing
  ulang), jadi backup keystore + password-nya di tempat aman milik Redy.

## Cara kerja

1. Di Muse4AI PC, buat kode pairing perangkat (scope `operator`).
2. Di HP, masukkan alamat server + kode + nama perangkat.
   Contoh alamat Tailscale: `http://100.x.y.z:47821`.
3. Setujui perangkat di PC; HP polling sampai token diterbitkan.
4. Tab Karyawan menampilkan status server, tim, dan status akun
   tersanitasi. Tab Antrean menampilkan daftar/detail tugas, follow-up,
   cancel, rerun. Tab Studio mengirim tugas baru. UI/UX mengikuti
   bahasa visual Windows Muse4AI: canvas krem, kartu kaca, tombol pill
   hitam, status pill, avatar bulat, segmented Tim/Akun, filter Antrean.

Android **tidak** menyimpan password/cookie/token sesi Muse. Login Muse
tetap hanya di PC.

## Kontrak server yang dipakai

- Pairing: `POST /oauth/device/claim`
  `{user_code, device_name, platform:"android", app_version}` →
  `{device_code, expires_in, interval, status:"pending_approval"}`,
  lalu polling `POST /oauth/device/token` `{device_code}`
  (428 = `authorization_pending`) sampai sukses
  `{access_token, refresh_token, token_type, expires_in,
  scope:"operator", device_id}`.
- Refresh: `POST /oauth/token` form
  `grant_type=refresh_token&refresh_token=…&client_id=<device_id>`.
  Refresh proaktif sebelum kedaluwarsa + sekali retry sesudah 401.
- Bearer API: `GET /v1/server/status`, `GET /v1/accounts/status`,
  `GET /v1/employees`, `GET /v1/tasks?limit=50`, `GET /v1/tasks/{code}`,
  `POST /v1/tasks` `{employee, prompt, title?, request_id}`,
  `POST /v1/tasks/{code}/messages` `{message}`,
  `POST /v1/tasks/{code}/cancel`, `POST /v1/tasks/{code}/rerun`.
- Parsing JSON defensif: field tambahan diabaikan, beberapa nama field
  alternatif diterima (lihat `core/Models.kt`).

## Keamanan alamat & token

- HTTPS boleh untuk host apa pun (sertifikat divalidasi sistem, tidak ada
  trust-all).
- HTTP hanya loopback, privat RFC1918, CGNAT/Tailscale `100.64.0.0/10`,
  link-local, IPv6 loopback/ULA/link-local, `localhost`, `*.local`.
  HTTP publik selalu ditolak di aplikasi sebelum request pertama
  (`core/UrlPolicy.kt`, ada unit test-nya).
- Catatan cleartext: Android network security config tidak bisa
  membatasi cleartext per rentang CIDR (hanya hostname/IP persis),
  sedangkan IP Tailscale/LAN PC bisa berubah. Karena itu
  `network_security_config.xml` mengizinkan cleartext di level platform
  dan gerbang sebenarnya adalah validasi URL di aplikasi di atas.
  Target akhir tetap HTTPS di semua jalur.
- Token + base URL + device_id, draft prompt, dan antrean offline
  disimpan terenkripsi AES-256-GCM dengan kunci di Android Keystore
  (`data/SecureStore.kt`). `allowBackup=false`.
- Keluar (logout lokal) menghapus token dari HP. Pencabutan perangkat
  tetap dari PC; sesudah dicabut, HP kembali ke layar pairing.

## Offline

- Draft prompt/judul/employee tersimpan otomatis (terenkripsi).
- Buat task saat server tidak terjangkau masuk antrean persisten dengan
  `request_id` tetap (idempotent di server, tidak dobel saat retry).
- Antrean dikirim ulang saat app dibuka, saat Muat ulang, lewat tombol
  "Kirim ulang antrean", dan oleh WorkManager saat jaringan kembali.

## Build & test

Butuh JDK 17 + Android SDK platform 34.

```bash
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

Gradle wrapper jar tidak disimpan di repo ini (dibuat di VM tanpa Java;
tidak ada binary yang diselipkan). `gradle/wrapper/gradle-wrapper.properties`
mem-pin Gradle 8.9, dan workflow
`.github/workflows/android-operator.yml` mengunduh Gradle 8.9 resmi,
menjalankan `gradle wrapper`, lalu `./gradlew testDebugUnitTest
lintDebug assembleDebug`, memeriksa ukuran ≤ 25 MB, dan mengunggah APK +
SHA256 + ukuran sebagai artifact. Untuk build lokal pertama tanpa
`gradlew`, pasang Gradle 8.9 lalu jalankan `gradle wrapper` sekali di
folder `android/`.

Unit test murni (tanpa emulator): validasi URL privat/publik, parser JSON,
parsing model defensif, logika antrean, dan update langsung (parser
manifest, banding versi, keputusan update/downgrade/missing asset,
allowlist host/path/redirect, checksum SHA-256)
(`app/src/test/java/id/redy/muse4ai/operator/`).

## Belum termasuk MVP ini

- Pindai QR pairing, unduh file hasil, notifikasi push/FCM, app lock
  biometrik, @all, lampiran, remote login/takeover.
- Field test di Realme 8 Pro dan pairing nyata ke PC: belum terbukti
  sampai APK dari CI hijau dipasang dan diuji Redy.
