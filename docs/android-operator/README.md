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
