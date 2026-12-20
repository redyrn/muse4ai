# Muse4AI Server Login + Android Operator

The Windows app is the server and the only place Muse accounts sign in. A fresh
store defaults Server Login **on**, private-network only (LAN/Tailscale,
port 47821). Public tunnel/domain remain off. Existing stores are not forced on
upgrade: saved off/local-only settings stay that way, and a pre-v10 store with
no saved API rows keeps the old off/local defaults until the user changes them
in Settings.

Pairing: Settings → API & agent → Server Login → Add device shows an
8-character, single-use code (5 minutes, 5 wrong attempts). Android claims it
at `POST /oauth/device/claim`, polls `POST /oauth/device/token`, and waits for
approval in the local Windows UI. Approval creates an `operator` device;
refresh uses `POST /oauth/token` with `client_id=<device_id>` and rotates.
Revoking the device immediately revokes its access/refresh tokens.

Operator scope (`read ⊂ generate ⊂ operator ⊂ staff`) can list/get/create/
reply/cancel/rerun every employee task, download task results, and read
`GET /v1/server/status` + sanitized `GET /v1/accounts/status`. It cannot read
memory/profile files/snapshots, export/import, edit/delete employees, or
swap/detach accounts. Android never receives Muse cookies or passwords.

## Update langsung dari fork

Kanal update Windows dan Android adalah GitHub Releases fork
`redyrn/muse4ai`. Aplikasi membaca
`https://github.com/redyrn/muse4ai/releases/latest/download/latest.json`.
Manifest berisi versi, catatan, URL asset fork, ukuran, dan SHA-256 untuk
Windows EXE dan Android APK. Asset di luar repo fork, redirect ke host selain
host asset GitHub, versi turun, asset hilang, ukuran salah, atau SHA-256
tidak cocok ditolak sebelum install.

Windows: Settings › About › Updates › Check now. Bila ada versi baru, unduh
dan install dari aplikasi; installer Inno berjalan
`/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`, menimpa instalasi lama, membuka
lagi aplikasi, dan mempertahankan data/sesi. ZIP tetap tersedia sebagai
fallback manual dari halaman release.

Android: buka kartu Cek Update, periksa versi, unduh APK, tunggu verifikasi
SHA-256, lalu setujui installer Android resmi untuk menimpa aplikasi lama.
Pairing/token/data dipertahankan bila package dan signing certificate sama.
Bila Android meminta izin install unknown apps untuk Muse4AI Operator,
aktifkan izin itu di Settings Android lalu kembali ke aplikasi.

Rilis dibuat hanya dari tag `v<versi desktop>` yang cocok dengan
`desktop/package.json`. Workflow membangun Windows EXE/ZIP, Android APK,
checksum, dan `latest.json`, lalu menerbitkan GitHub Release. Release tidak
boleh ditandai prerelease bila ingin menjadi `latest` untuk aplikasi.

Signing Android stabil memakai GitHub Actions secrets berikut, tanpa nilai
kunci di repo/chat:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Tanpa secret itu CI hanya membuat APK debug-signed. APK debug dari mesin/CI
berbeda dapat mempunyai certificate berbeda sehingga overwrite dan pairing
tidak dijamin; buat dan backup keystore rilis sekali, simpan sebagai secret,
lalu pakai kunci yang sama untuk semua rilis berikutnya.
