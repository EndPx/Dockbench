# Dockbench Pay per Token — Stellar Hacks: Full Orbit

Item 81 · 26 Desember 2026 · Stellar Testnet · Baseline `294e90c21152328d4c52a74b447ee220de6fa376`

## Item 99 · MockUSDC Testnet

Kandidat sesi baru menggunakan aset pembayaran berdesimal 7. Konfigurasi default adalah USDC resmi Testnet dengan label **MockUSDC (USDC Testnet)**. Issuer resmi `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` menghasilkan SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` menggunakan passphrase Testnet. RPC mengembalikan 7 dari metode `decimals`. Identitas aset mengikuti [referensi Stellar](https://developers.stellar.org/docs/build/agentic-payments/x402). Pembayaran menggunakan [MPP Session](https://developers.stellar.org/docs/build/agentic-payments/mpp/channel-guide).

Trustline payer dan recipient resmi berhasil dibuat pada wallet Testnet terisolasi. Faucet Circle memiliki reCAPTCHA dan akses browser untuk pengisian tidak tersedia pada tahap ini. Uji browser memakai fallback **MOCKUSDC (Dockbench Testnet)**, issuer `GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI`, SAC `CB5OL4YWJDM2PC5WXYZQBAINF2NQTICAO3D4AW4PHY5A5HV6HX5CVNUQ`. Test XLM dari Friendbot hanya mendukung reserve dan fee jaringan. Histori XLM di bawah merupakan bukti lama, dengan nominal dan label aslinya.

Untuk kandidat lokal, gunakan akun uji baru, direktori sesi privat dan konfigurasi `DOCKBENCH_STELLAR_ASSET=MOCKUSDC` dengan `DOCKBENCH_STELLAR_MOCK_ISSUER_FILE` berupa path file signer issuer Testnet yang dibatasi untuk service account. Sesi menghitung `input × 11 + output × 37` dalam unit dasar aset terpilih dan deposit 10.000.000 unit dasar berarti 1 token uji. Channel memverifikasi SAC dan penerima, challenge mengikat SAC lewat `externalId`, dan receipt baru menyimpan issuer/SAC/desimal. Reviewer dapat memverifikasi bukti historis tanpa signer atau transaksi baru.

Smoke browser bersih di `http://127.0.0.1:18191` membuktikan 39 token input dan 252 output, **9.753** unit dasar ke penerima, **9.990.247** ke payer, dan saldo channel nol. Receipt tampil setelah reload, replay meninggalkan satu baris, saldo sandbox tetap 10 kredit, dan akun lain ditolak dengan HTTP 403. Challenge SAC berbeda, jaringan berbeda, dan voucher replay ditolak. Verifier standalone mengulang pemeriksaan event SAC untuk receipt baru dan receipt historis XLM.

| Bukti Testnet | Transaksi |
| --- | --- |
| Trustline payer | [5bb4c28f…](https://stellar.expert/explorer/testnet/tx/5bb4c28fcb9793b16b866ad93c2b924bdb1a7f89d750ec69e488cc3b8d0ae9ad) |
| Trustline recipient | [deda98a9…](https://stellar.expert/explorer/testnet/tx/deda98a991204bdf482f0c890fa40be2e579da44ec91a7b1efafb652346ba9e6) |
| Deploy SAC | [c3aa37a2…](https://stellar.expert/explorer/testnet/tx/c3aa37a222671d5be66c6224bb2668bedba4d27cbf1c294a97d79c974af0a476) |
| Penerbitan 1 MOCKUSDC | [e5cb8194…](https://stellar.expert/explorer/testnet/tx/e5cb8194df17c43c21a246042754c589a617fad0f770c6d00422c4db3585f8d0) |
| Open/fund channel | [2309568a…](https://stellar.expert/explorer/testnet/tx/2309568a0ef73a20c93cb4785ff8f8ac05cfda8d8dcb0bda403bafc92b72cc5f) |
| Close, payout, refund | [3438f53d…](https://stellar.expert/explorer/testnet/tx/3438f53d83530f981a9293a75d8ea8166a7b035fee99ae99f9eea372fdda6ec9), ledger 6468171 |

[Panduan juri dan draft form terbaru](stellar-judge/RUN.md) · [Receipt tersanitasi](stellar-judge/mockusdc-receipt.json) · Screenshot streaming (review evidence) · Screenshot Billing (review evidence)

## Checkpoint submission source-only

**MIT staging update.** The owner selected MIT for EndPx-owned Dockbench code included in the submission snapshot. The new local package has **62 files** and is staged at `.dockbench-review/item99-submission-02-mit/clean-snapshot.zip`, source commit `c2cfa70`, snapshot commit `e31eec0`. SHA-256 `5e2a121742ccfbea8f5b95842c3bc86cfa389eaa9196279ef929c037e924b98d`. The package inventory and checksum are staged alongside it. Compared with the earlier 60-file archive, only `LICENSE`, `NOTICE`, the snapshot README and the run/form guide differ. Redacted Gitleaks checks passed for both the new tree and its one-commit history.

The earlier package below is retained and its hash still matches. Third-party obligations and screenshot rights remain separate. The latest form draft names MIT with that scope and uses close `f4d85503`. Public distribution of the screenshots and source, remote creation, submission and deployment are held for the coordinated release. The gateway harness remains at the design stage and is outside the verified claims.

### Earlier staging checkpoint

The proposed publication is a **60-file AI payment snapshot** from `fb0ddb8`, staged in the ignored workspace at `.dockbench-review/item99-submission-01/clean-snapshot.zip`, with the absolute source revision and file inventory alongside it. A single synthetic root commit preserves the checkout's baseline and implementation pointers in the README while excluding unrelated Git refs and history from the proposed publication. [Clean run and draft form](stellar-judge/RUN.md)

- **New work during submission:** `294e90c..3311689` contains 22 changed paths for the demo and review work. `4c7698b` records the brief, `84d1a08` adds the isolated MPP flow, `84ba92b` links receipts to account history, `0ca16c3` adds the browser actions and `3311689` adds streaming and judge evidence. `5dfcb68` records staging findings. `fb0ddb8` adds the clean replay package. The existing workspace and OCI features remain baseline.
- **Allowlist:** the Go build inputs and migrations under `backend`, the four standalone Stellar scripts/pages and pnpm manifest/lock, the curated README, the two captured judge frames, and two redacted evidence files. The Go build closure retains baseline support code. The review surface follows only the AI payment path.
- **Excluded:** normal frontend sources and their tracked app/Google/SumoRouter logos, SumoPod Clone and reviewer materials, OCI/Field Notes deployment assets, Cloudflare configs, npm's old lockfile, working-tree changes, Orca refs, private signer/session files, data directories, logs, model files, binaries, npm installs and caches.
- **Secret scan:** checksum-verified Gitleaks 8.24.3 returned zero detections for the clean candidate tree, its proposed one-commit history, and the source checkout history reachable from `HEAD`. Scanner output was suppressed with full redaction. The scoped scan does not cover excluded local working files or Orca refs. The final zip SHA-256 is `767051c45c8ba48654139b91d2e58986cc744b365f00728846e562676482570a`.
- **Reproduction checks:** frozen pnpm install, Go tests and Go build passed from the clean export. The read-only verifier independently matched the funding and close RPC events to the separate Go usage-journal fields. Chrome re-opened the existing Billing receipt on loopback with 10 sandbox credits. This checkpoint used no new Testnet transaction. The optional instructions for a fresh session reuse the earlier live proof.
- **Owner decisions at that checkpoint:** choose the source license and approve the snapshot, screenshots, repository destination and submission. The MIT update above resolves the license choice. A private staging URL is optional if reviewers use the run instructions. The official portal's exact fields still need a final comparison before submitting.

## Judge walkthrough

Item 99 · 27 Desember 2026. **Pay per Token** is the sole judging flow. Use the operator-provisioned demo account in the isolated workspace. Select **Chat → Stellar MPP Session** and follow the three actions in order.

1. **Open and fund**. Show the 1 XLM Testnet deposit and the input/output rates. The deposit is a spending cap.
2. **Run metered inference**. Show Qwen text arriving while the screen says **final cost pending**. When the provider completes, multiply the final input and output counts by 11 and 37 stroops respectively. The Go journal records those counts, and the Stellar MPP merchant verifies a voucher for the exact resulting amount.
3. **Close and settle**. Show the payout, refund and zero channel balance. Open **Usage** or **Billing**, reload the workspace, open the same history again and follow the receipt to the explorer. Match the transaction, asset and account-scoped usage entry.

```mermaid
flowchart LR
    Judge -->|Fund · infer · close| Workspace[Dockbench · account gate]
    Workspace -->|Stream and final usage| Model[Qwen via llama.cpp]
    Workspace -->|Exact-amount MPP voucher| Channel[Stellar Testnet channel]
    Channel -->|Verified payout and refund| Workspace
    Workspace -->|Usage and receipt| Ledger[(PostgreSQL)]
    Ledger -->|Receipt link after reload| Explorer[Stellar Expert]
```

The demo uses a service-held, per-channel Testnet signer. The allowlisted account, isolated database, loopback provider and one-session cap limit authority. Stream previews contain response text and no charged amount. Only final provider usage drives the voucher. Confirmation requires matching on-chain transfers and channel state before the receipt is posted.

### Item 99 browser evidence

Clean Chrome at `http://127.0.0.1:18188` observed text while final cost was pending. The provider reported 39 input tokens and 86 output tokens, so the final commitment was `39 × 11 + 86 × 37 = 3,611` stroops. The independently verified close succeeded at ledger **6467842**, paid **3,611 stroops**, and refunded **9,996,389 stroops** in the same transaction. Usage ID `c34d81391f98ad26b0891e43125997d54877aff2f27d89bd` matched both histories, including Billing after reload. Replayed actions produced one receipt row, sandbox credits stayed at 10, and a second account received HTTP 403 with an empty settlement history. Streaming frame (review evidence) · Billing frame (review evidence) · [Close transaction](https://stellar.expert/explorer/testnet/tx/f4d855032cd3f18ff949a9e9aa5efb349d1bc78793755e46504ae82d08ed631b)

### Demo script and submission draft

- **0–20 seconds:** show Chat, the one-session budget and the input/output rates. Fund the channel.
- **20–55 seconds:** launch Qwen, show the streaming label and then multiply the final token counts by the two rates.
- **55–90 seconds:** close, show payout and refund, reload the workspace, reopen Billing and follow the verified receipt.
- **Listing:** “Dockbench Pay per Token lets a developer stream an AI response, commit its actual token cost through a Stellar MPP Session, and verify one payout and refund in Dockbench.”
- **Form notes:** choose Stellar Testnet, use channel `CDELJQAJ73PXCIYXS77UUO5PVIUAJHTU37H6ZPEYIFFM7SWY4QPVI3DO` and the Item 99 close above, paste the run guide, and leave the staging URL and public source URL for the authorized owner handoff. Video optional. The coordinator verified the official window as 14 December 23.00 WIB through 30 December 03.00 WIB, with work during that window evaluated and public source plus Stellar evidence and run instructions or a live URL requested.

### Private staging checkpoint

**Follow-up, 27 December 2026 — Starfruit deployment stays pending.** A read-only SSH check as `pencari` showed 1,911 MiB RAM, 609 MiB available, 644 MiB swap in use and 15 GiB free disk. The Qwen process on the existing Windows demo measured 354 MiB working set and 617 MiB private memory. These are point-in-time measurements on different systems. Starfruit already runs the SumoPod review, Dockbench OCI staging and AI84 services. The current SSH identity could list those workloads but could not read `/srv/dockbench`.

The Dockbench AI QA Worker answered unauthenticated health with HTTP 200 and returned HTTP 405 for GET on its inference path. The existing tunnel readiness endpoint returned HTTP 200 on Starfruit. Those results establish reachability only. They provide no qualified item 99 Access audience, credential or isolated origin. The existing Worker source forces `stream: false` for both Granite and Mistral and builds a JSON response. The item 99 runner requires actual SSE deltas, final provider input/output counts and a completion marker. This preflight used no authenticated provider calls, reused no production secrets, and made no infrastructure changes. The preflight inspected the existing local deployment copy of the Worker. [Workers AI model API](https://developers.cloudflare.com/api/ai/methods/run-model/)

Smallest staging option if the owner wants an external demo: route a new, approved Cloudflare Access hostname to the already-running local loopback candidate at `127.0.0.1:18188`. Reuse its Qwen process and isolated Testnet workspace, pre-provision the reviewer account, and verify the Access deny path and successful receipt read before inviting anyone. Removing only the dedicated route rolls it back. This option needs approval for the hostname, reviewer audience and connector. Moving the runner to Starfruit would instead require a separately authorized SSE provider path, proof of final usage for its actual model, and dedicated credentials and resources. Existing QA and production routes are out of scope for either option.

SSH to Starfruit as `pencari` worked. Read-only preflight reported 1,911 MiB total RAM, 671 MiB available, 644 MiB swap in use, and about 15 GiB free on `/srv`. Existing Dockbench and OCI listeners were present. The SSH account did not expose Node, PostgreSQL or Redis binaries on PATH. Capacity for a second model plus dedicated data services, a dedicated service identity and an approved Access route were not established, so the candidate is staged locally.

- [Cloudflare Tunnel template](stellar-judge/cloudflare-tunnel.example.yml) requires the judge application's Access JWT audience and a tunnel dedicated to this candidate. [Caddy template](stellar-judge/Caddyfile.example) binds a dedicated proxy to loopback and blocks registration. These are unpublished handoff templates. [Cloudflare origin settings](https://developers.cloudflare.com/tunnel/reference/origin-parameters/)
- For an authorized remote cutover, provision a distinct PostgreSQL database and Redis process, a capped loopback Qwen service and an isolated service account. Pre-create the judge account, set `DOCKBENCH_PUBLIC_ORIGIN` to the dedicated HTTPS hostname, and keep JWT secrets, signer files and the tunnel credential outside the checkout. Validate rendered Caddy and tunnel config in isolation, confirm access denial before login and confirm the fresh-session browser proof after login.
- For rollback, remove only the candidate ingress and stop its tunnel, proxy, API and inference services. Retain its isolated ledger and proof. The production and OCI routes need no cutover.
- The private Hackacton Notion template returned `object_not_found`. The candidate materials follow the locally available EndPx README guide. Publication still needs license and asset clearance, approved access destination and the final field mapping in DoraHacks.

## Bukti settlement Testnet

### Settlement baru dari browser

Smoke ulang pada kandidat akhir di `127.0.0.1:18187` menghasilkan **39 token input dan 317 token output**, pembayaran **12.158 stroops XLM Testnet**, refund **9.987.842 stroops**, status `SUCCESS` pada ledger **6450368**, dan usage ID `91a5a933dfe32cbc5617171b013c66b099574fb3d16b63c6`. Bukti ada di `D:\Dockbench-item81\stellar-browser-recheck-proof.json` dan screenshot `stellar-browser-recheck-*.png`. Saldo sandbox tetap 10 kredit, tiga aksi dapat diulang tanpa menciptakan pembayaran kedua, dan akun lain mendapat HTTP 403. [Receipt settlement terbaru](https://stellar.expert/explorer/testnet/tx/65d97029dab3901f97ede63c30dfbbc46695c7ceca55b93ae71e2704be611c29) · [Funding](https://stellar.expert/explorer/testnet/tx/7bfabefd4d6a6c795929d9c50314ab8d4459366c21c93a67f80efd16396890d2)

Chrome menjalankan ketiga aksi di workspace Dockbench pada 26 Desember 2026. Qwen menghasilkan **39 token input dan 37 token output** dengan biaya **1.798 stroops XLM Testnet**. Penutupan channel mengembalikan **9.998.202 stroops** dari deposit 1 XLM Testnet. Hash close berstatus `SUCCESS` pada ledger 6450330 dan tampil di Usage serta Billing untuk usage ID `512bbbb0bd97befb295b5340b328d8b782389cd92ea0fb79`. [Receipt settlement](https://stellar.expert/explorer/testnet/tx/6cc7d34d1f005e8dbf6f7c36b8a40cf3c2ca80b1892b0440e424578011c4e05f) · [Funding](https://stellar.expert/explorer/testnet/tx/db29dd3d2651238c52b145ce4957074444a3ca4a6fde728fe0e23d5a48d7d1e4)

Replay setiap aksi mengembalikan hasil yang sama. Histori berisi satu baris untuk hash tersebut dan saldo sandbox tetap 10 kredit. Akun kedua menerima HTTP 403 saat mencoba membuka sesi, dan tidak melihat receipt. Bukti QA lokal tersedia di `D:\Dockbench-item81\stellar-browser-proof.json`, dengan screenshot `stellar-browser-open.png`, `stellar-browser-infer.png`, `stellar-browser-close.png`, `stellar-browser-usage.png` dan `stellar-browser-billing.png`.

### Settlement awal dari runner

Demo lokal menjalankan Qwen 2.5 0.5B Instruct lewat llama.cpp dan parser usage Go Dockbench. Payer mendanai channel dengan **1 XLM Testnet**. Sebanyak 39 token input × 11 dan 83 token output × 37 menghasilkan **3.500 stroops (0,0003500 XLM)**. Merchant menerima satu voucher MPP Session. Payer yang dipin ke jaringan salah menolak challenge, dan pengiriman ulang voucher yang sama mendapat HTTP 402. Penerima menutup channel melalui SDK resmi dengan nominal voucher yang sama.

| Bukti | Nilai |
| --- | --- |
| Channel | `CCPWWTLCLVKSV2KVBWAZMM4RIR5255SIE2XBZFFFIKB7SKZYM3QNSTUK` |
| Usage / jurnal Go | `90314d2b93f3f679b782615cfc33d46fbdf6f6e7e710c051` |
| Referensi receipt voucher | `d54ac853-6629-476c-8ef8-a24da8e9c15c` |
| Funding | [9022b39b…](https://stellar.expert/explorer/testnet/tx/9022b39be27118e3b49e2fc74574c03e4829c9220bcc34f728cada8eeaacb999), ledger 6450079 |
| Settlement | [8ff2078f…](https://stellar.expert/explorer/testnet/tx/8ff2078f851ee77067cb88f68047e76ac05d3ad02ae559ed36016de10f466918), `SUCCESS`, ledger 6450101 |
| Payout dan refund | Event SAC dan event channel mencatat 3.500 stroops ke recipient dan 9.996.500 stroops ke payer, balance channel 0 |

Konfirmasi ulang dengan [Horizon Testnet](https://horizon-testnet.stellar.org/transactions/8ff2078f851ee77067cb88f68047e76ac05d3ad02ae559ed36016de10f466918). Artefak lokal untuk juri `D:\Dockbench-item81\evidence.json`; file sesi privat dan store SDK berada di direktori kerja yang sama dan harus tetap privat.

### Menjalankan ulang demo lokal

1. Aktifkan model Qwen pada `127.0.0.1:18181` dengan llama.cpp. Pada mesin ini binary dan GGUF ada di `.dockbench-ai-qa`. Setel `TEMP`, `TMP`, `GOCACHE` dan `GOMODCACHE` ke direktori yang tersedia di D. Pasang dependency dengan `pnpm --dir frontend install --frozen-lockfile --store-dir D:\.pnpm-store`.
2. Build Go dari `backend` dengan `go build -o D:\Dockbench-item81\dockbench.exe .`. WASM berasal dari [one-way-channel 25dea1b](https://github.com/stellar-experimental/one-way-channel/commit/25dea1b303495a7a4184af7605bbb7671ff08da6), dibangun dengan `cargo build --locked --release --target wasm32v1-none -p channel`.
3. Jalankan `node frontend/stellar-demo-local.mjs <binary> <direktori privat> <channel.wasm> --serve`. Buka `http://127.0.0.1:18183` dan jalankan inference. Hilangkan `--serve` untuk smoke CLI. Gunakan direktori yang sama untuk membaca kembali settlement terdahulu tanpa mendanai channel tambahan. Pilih direktori privat kosong jika memang ingin sesi baru. Jika close timeout, runner menyisakan penanda untuk mencegah broadcast otomatis. Periksa transaksi recipient dan state channel sebelum mengizinkan percobaan lain.

Inference dan close berjalan melalui entry point `stellar-demo` untuk satu sesi dan satu request. Jurnal Go demo memakai file atomik. Workspace Testnet mengaitkan satu receipt terverifikasi dengan satu akun Dockbench di PostgreSQL dan menampilkannya melalui Chat, Usage, dan Billing. SDK MPP dipin ke 0.7.1 dan JS SDK dipin ke 16.4.1 lewat override pnpm. JS SDK 15.1.0 gagal membaca ledger Testnet protocol 30, sedangkan SDK 17.5.0 mengubah representasi ScVal dan gagal di MPP 0.7.1. pnpm melaporkan peer warning viem/mppx; jalur channel yang diuji berhasil.

## Handoff workspace juri

1. Siapkan PostgreSQL khusus dengan database bernama `dockbench_stellar_testnet` dan Redis khusus. Siapkan `DATABASE_URL` dan `REDIS_URL` via environment. Build Go dari `backend` dan jalankan `pnpm --dir frontend install --frozen-lockfile` serta `pnpm --dir frontend build`.
2. Setel `DOCKBENCH_STELLAR_TESTNET=1`, `DOCKBENCH_STATIC_DIR` ke output Vite, dan `DOCKBENCH_API_ADDR=127.0.0.1:18184`. Jalankan binary Dockbench biasa agar migrasi PostgreSQL diterapkan. Buat akun review sintetis melalui halaman Register di `http://127.0.0.1:18184/register`.
3. Dari root, verifikasi ulang event settlement menggunakan `node frontend/stellar-verify.mjs <evidence.json> <dockbench-ledger.json>`. Jalankan untuk evidence dan jurnal asli yang berasal dari demo. Verifier memeriksa jaringan, ID usage, receipt, funding dan close RPC, asset SAC, payout dan refund. Pipe stdout verifier yang berhasil ke `<binary> stellar-import <email-akun-review>` dengan environment Testnet yang sama. CLI merupakan jalur operator tepercaya. Command tersebut mengembalikan sukses yang sama untuk payload dan pemilik yang sama, dan menolak jika hash, channel, atau ID usage sudah terikat ke akun atau evidence berbeda.
4. Setelah masuk, buka **Chat**, arahkan ke **Stellar MPP Session** dan pilih **Open usage history**. Halaman **Usage** dan **Billing** menampilkan receipt yang sama dari PostgreSQL. Cocokkan ID usage dan 3.500 stroops dengan event close di [Stellar Expert](https://stellar.expert/explorer/testnet/tx/8ff2078f851ee77067cb88f68047e76ac05d3ad02ae559ed36016de10f466918). Pembayaran Stellar dicatat sebagai aktivitas eksternal XLM. Import tidak menulis ke saldo atau ledger kredit sandbox.

### Demo satu sesi dari Chat

Gunakan build Go dan Vite yang sama. Sediakan llama.cpp dengan model yang dijelaskan di atas, Node dan dependency pnpm, serta WASM one-way channel yang dipin. Tentukan konfigurasi server sebelum menjalankan workspace:

| Environment | Nilai |
| --- | --- |
| `DOCKBENCH_STELLAR_TESTNET` | `1`, dengan PostgreSQL `dockbench_stellar_testnet` dan Redis khusus |
| `DOCKBENCH_STELLAR_DEMO_EMAIL` | Akun demo yang dibuat operator sebelum membuka akses review |
| `DOCKBENCH_STELLAR_SESSION_ROOT` | Direktori absolut privat, writable hanya oleh akun layanan. Di Windows atur ACL sebelum start |
| `DOCKBENCH_STELLAR_NODE` | Path absolut binary Node |
| `DOCKBENCH_STELLAR_LAUNCHER` | Path absolut `frontend/stellar-demo-local.mjs` |
| `DOCKBENCH_CHANNEL_WASM` | Path absolut WASM channel yang telah diaudit |
| `DOCKBENCH_API_ADDR` | Gunakan loopback terpisah. Kandidat akhir lokal menggunakan `127.0.0.1:18187` |

Masuk dengan akun demo dan buka **Chat → Stellar MPP Session**. Klik **Open and fund Testnet session**, **Run metered inference**, lalu **Close and settle session**. Workspace menampilkan batas 1 XLM Testnet, tarif, jumlah token, nominal voucher, refund, dan status close. Setelah event SAC dan catatan Go cocok, transaksi yang sama memasang receipt untuk akun tersebut pada Usage dan Billing.

Batas kandidat adalah satu sesi untuk satu akun demo per database. Go menjalankan runner server-side; penitipan kunci dan jurnal bridge menggunakan direktori privat serta koneksi loopback. PostgreSQL mengunci langkah aktif, dan retry memakai sesi, voucher, serta hash yang disimpan. Jika status broadcast close belum diketahui, runner mencari event close dari ledger terakhir yang dicatat dan memverifikasi transfer. Ia tidak membroadcast close kedua selama status ambigu. Jangan memulai proses lain yang memakai port jurnal privat `18185`.

Staging juri membutuhkan tujuan privat yang diotorisasi, HTTPS, data service khusus, akun review pra-provisi dan host provider yang terisolasi. Kandidat telah disiapkan di loopback lokal. Untuk rollback, hentikan proses candidate atau nonaktifkan `DOCKBENCH_STELLAR_DEMO_EMAIL`; simpan database, signer yang masih diperlukan untuk rekonsiliasi, dan jurnal bukti pada lokasi privat. Pengaturan untuk akses eksternal harus tetap membatasi audiens.

Smoke 26 Desember pada Chrome dan PostgreSQL terisolasi membuktikan jalur Chat → Usage → Billing, receipt yang mengarah ke hash close, satu baris Stellar setelah impor berulang, saldo 10 kredit sandbox sebelum dan sesudah, serta histori kredit yang sama. Impor untuk akun kedua ditolak dan histori akun kedua kosong. Akses tanpa login mendapat HTTP 401. Screenshot lokal tersedia di `D:\Dockbench-item81\workspace-usage.png` dan `D:\Dockbench-item81\workspace-billing.png`. SHA-256 evidence asli `962542055d38d7d3361750f4537db3019f00de555888aaaf7649a7739ebce751`.

### Audit sumber kandidat

- Riwayat reuse mulai dari baseline `294e90c`. Kontribusi item 81 mencakup SDK Session, inference nyata dengan tarif integer, lifecycle channel, verifikasi event, dan rekonsiliasi receipt di workspace. WASM kontrak berasal dari upstream yang dipin; binary WASM, model GGUF, signer, cache, data PostgreSQL dan file sesi privat berada di luar paket sumber.
- Pencarian terfokus pada tracked baseline tidak menemukan private-key PEM/SSH atau token live dengan prefix yang dicek. Pemeriksaan ini membantu menentukan cakupan review; riwayat Git penuh dan secret scan sebelum publish masih diperlukan. Root belum memuat lisensi yang dipilih pemilik. Verifikasi atribusi dependency, template dan model sebelum distribusi.
- Build Vite default mencakup screenshot Dockbench, favicon dan logo aplikasi template. Tinjau hak publikasi untuk logo n8n, Hermes, QwenPaw, SumoRouter, ikon Google dan screenshot tracked. Mode review SumoPod, copy/link SumoPod, dan aset untracked review perlu diaudit sebelum distribusi. Paket kandidat gunakan desain Dockbench yang sudah disetujui dan jangan masukkan direktori review atau aset private.
- Handoff juri memerlukan source URL publik yang telah disetujui, lisensi, dan instruksi run atau live URL. Hanya kerja baru selama submission yang dinilai. Baseline dan bukti lebih awal dicantumkan sebagai riwayat.
- Draft form final kandidat lokal: **Dockbench Pay per Token**, **Stellar Testnet**, kontrak `CDELJQAJ73PXCIYXS77UUO5PVIUAJHTU37H6ZPEYIFFM7SWY4QPVI3DO`, close `f4d855032cd3f18ff949a9e9aa5efb349d1bc78793755e46504ae82d08ed631b`. Horizon mengonfirmasi ulang `successful: true` pada ledger 6467842. Isi URL repo, lisensi, URL staging jika tersedia, dan video opsional setelah persetujuan. [Receipt final](https://stellar.expert/explorer/testnet/tx/f4d855032cd3f18ff949a9e9aa5efb349d1bc78793755e46504ae82d08ed631b)

## Pitch dan ruang lingkup

Developer dan AI agent bisa menetapkan batas pengeluaran sebelum memanggil satu model, melihat harga berdasarkan token input/output aktual, lalu menutup sesi dengan satu settlement. Go menyimpan usage dan ledger. Stellar menyediakan bukti pembayaran yang bisa dibandingkan dengan baris ledger tersebut. Kandidat item 99 menampilkan respons Qwen secara bertahap dengan prompt tetap. Billing Pods, katalog model dan deployment berada di luar jalur demo.

## Lomba, sumber dan batas verifikasi

- Koordinator mengonfirmasi dari Rules dan Ideas resmi bahwa submission buka **14 Desember 23.00 WIB** dan tutup **30 Desember 03.00 WIB**. Source repository publik wajib, dengan bukti contract ID atau transaksi di Stellar Testnet/Mainnet dan instruksi run atau live link. Video opsional. Pekerjaan baru selama submission yang dinilai. Kolom form yang persis masih perlu diperiksa saat handoff. [DoraHacks Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) · [DoraHacks Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas)
- Isi halaman Web3Voyager mencantumkan jam yang sama dengan portal resmi. Metadata mesinnya mencantumkan 22.00 UTC, sehingga checkpoint mengikuti jam portal resmi. [Web3Voyager](https://web3voyager.com/event/stellar-hacks-full-orbit)
- Sumber pendukung tersebut menyebut repo publik berisi source lengkap, README serta petunjuk run/test, deployment Stellar Testnet atau mainnet, contract ID atau transaction hash, dan video opsional. Hanya pekerjaan selama periode submission yang dinilai menurut sumber itu. Detail izin reuse baseline belum terverifikasi. Buat diff sejak baseline, nyatakan fitur baru item 81 secara eksplisit, dan pisahkan riwayat reuse dalam README. Sumber yang sama menyebut rubrik Working Product 30, Innovation 25, Market Fit 25, Code Quality 20, dan DoraHacks menangani submission. [Web3Voyager](https://web3voyager.com/event/stellar-hacks-full-orbit)
- [Rise In](https://www.risein.com/programs/stellar-hacks-full-orbit) menguatkan tanggal 14–29 Desember, format daring dan relevansi agent payments. Halaman ini tidak mengonfirmasi jam, rubrik atau kolom submission.
- [Agent Operating Guide v0.0.6](https://app.notion.com/p/41b879defa0881e59bc3cca159dd4adf) terbaca. [Template Brief Hackathon EndPx](https://app.notion.com/p/2f2faa63e9b08050a67fc881854009a1) memberi `object_not_found` dan pencarian tidak menemukan template yang sama. Struktur brief ini sementara. Pencarian Dockbench/MPP Session tidak menemukan catatan item yang relevan.

## Baseline dan akses

- Checkout `D:\Belajar\Golang\Dockbench`, `main`. HEAD dicatat 25 Desember 23.28 WIB. Ada berkas untracked milik alur review lain. Bandingkan source lewat HEAD dan sertakan hanya path item 81 ketika commit. Baseline belum memiliki LICENSE/NOTICE tingkat repo. Pemilik perlu menentukan lisensi dan menyetujui daftar sumber yang boleh dipublikasi. Audit riwayat dan dependency/asset attribution sebelum membuka repo. Gunakan aset Dockbench yang disetujui. Jangan membawa paket aset SumoPod dari clone/private review, termasuk gambar, logo provider dan screenshot yang hak publikasinya belum terbukti. Telaah juga logo app-template dan ikon Google yang sudah tracked. Riwayat baseline dan bukti publikasi adalah dua pemeriksaan berbeda.
- Go 1.27.0, Node 24.18.0, pnpm 10.21.0, Docker CLI 29.10.2. React 19 dan Vite 7. Compose menetapkan PostgreSQL 17 dan Redis 7; README mencatat WSL PostgreSQL di 55434, Compose 55432, Redis 56379. Jalankan namespace DB/cache terisolasi. Gunakan satu checkout dan `frontend/pnpm-lock.yaml`; `package-lock.json` lama bukan sumber resolusi build ini. Setel TEMP/TMP, GOCACHE, GOMODCACHE, dan store pnpm ke direktori kerja di D per proses. C sempat 0 byte (npm ENOSPC), pada pengecekan terakhir kembali sekitar 2,1 GB; D sekitar 28,8 GB.
- RPC `https://soroban-testnet.stellar.org` menjawab `getNetwork`, passphrase `Test SDF Network ; September 2015`, protocol 30 ketika diperiksa. Friendbot merespons HTTP 400 pada probe tanpa alamat; pendanaan butuh wallet uji. Registry mengonfirmasi `@stellar/mpp@0.7.1`, Node >=22, peer `@stellar/stellar-sdk ^15.1.0` dan `mppx ^0.6.29`. Pin SDK dan versi peer yang telah diuji di lockfile. [SDK](https://github.com/stellar/stellar-mpp-sdk) · [Agentic Payments](https://github.com/stellar/ecosystem-resources/tree/main/agentic-payments)
- Mulai dengan XLM Testnet native SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`, skala 7, tanpa trustline. Buat payer dan recipient terpisah, isi test XLM untuk reserve dan fee, cek network, SAC dan saldo sebelum deploy. Opsi USDC Testnet memerlukan XLM untuk reserve dan fee, trustline pada kedua wallet, serta pasokan faucet. SAC USDC SDK `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Gunakan signer Testnet khusus, local secret store atau environment terisolasi, dan redaksi seed, session cookie, API key, header pembayaran serta voucher dari log publik.

## Rencana implementasi dan kriteria selesai

1. Jalankan provider nyata yang tersedia, prioritaskan model lokal Qwen yang sudah ada di `.dockbench-ai-qa`, lalu pilih satu model yang mengembalikan usage. Baseline: `backend/ai.go` memanggil provider, `ai_workspace.go` membawa Playground dan API ke `meteredChat` di `token_billing.go`. Request API OpenAI-compatible membawa `model`, `messages` dan `Idempotency-Key`; Playground mengembalikan `id`, `reply`, `usage.prompt_tokens`, `usage.completion_tokens`, `costSubcredits` dan saldo. `GET /api/ai/usage` dan ledger memberi pembacaan balik. Pricing baseline `input*inputRate + output*outputRate` menghasilkan subcredits. Saldo sandbox didebit oleh `settleTokens` secara atomik dengan `ai_requests` dan `ledger.ai_charge`; sesi Stellar harus memilih jalur pembayaran eksternal agar user tidak didebit lagi dari saldo sandbox.
2. Gunakan sidecar TS tipis pada loopback/private network untuk HTTP 402 MPP, verifikasi voucher via SDK, state channel dan close. Tetapkan Go sebagai pemilik quote dan ledger. Deploy kontrak one-way channel dari WASM dengan provenance tercatat dan deposit di constructor. SDK v0.7 tidak menyediakan aksi MPP `open`; gunakan lifecycle kontrak resmi, lalu `channel` untuk voucher dan `closeWithLatestCommitment` atau close credential sesuai versi. Pakai AtomicStore dengan CAS atomik persisten, termasuk setelah restart. Pin Testnet di client, server dan RPC; validasi asset, recipient, channel ID, signer role, limit dan ownership. Jalankan di infra Testnet terpisah tanpa route/secret produksi.
3. Reservasi batas terburuk di sesi Go sebelum inference. Persist quote aktual dan respons secara atomik setelah provider mengembalikan usage valid. Lepaskan reservasi pada kegagalan provider; tahan respons inference sampai voucher sesuai quote diterima. Payload Go↔sidecar mengikat request ID, idempotency key, session/contract ID, network, asset SAC, decimals, amount dan cumulative sebagai string integer, serta expiry. Tarif demo asset harus eksplisit dan stabil per quote. Untuk tarif pecahan gunakan integer/bigint dan satu aturan pembulatan pada total gabungan; uji nilai di sekitar batas dan satu unit minimum. Jangan menyamakan subcredits USD dengan stroops XLM.
4. Ulangi key dan payload identik untuk mendapat hasil tersimpan. Fingerprint berbeda dengan key sama harus 409, dan request yang masih berjalan tidak boleh memanggil provider lagi. Gunakan constraint unik per session/request dan transaksi/lock per sesi untuk reservasi, posting, dan recovery. Pastikan cumulative = cumulative sebelumnya + biaya tersimpan dan ≤ deposit. Uji retry setelah respons hilang, voucher salah amount, replay, network salah dan restart saat close; satu request menghasilkan satu posting pembayaran dan satu kenaikan cumulative.
5. Close sesi, hentikan voucher baru, polling RPC untuk transaksi. Pada timeout baca status/hash dan state channel sebelum kirim ulang. Pindah ke settled setelah event/withdrawn terkonfirmasi dan terikat channel, asset, recipient serta total Go. Buktikan refund payer lewat event dan saldo kontrak. Jika kontrak masih menunjukkan sisa, ikuti close/refund flow upstream dan laporkan status aktual. Fee jaringan dicatat terpisah dari harga inference. Lulus jika `deposit = settlement + refund`, jumlah settlement sama dengan ledger, retry tidak mengirim debit kedua, dan explorer memuat **hash close**, bukan hanya hash deploy.

## Bahan README, juri dan submission

> Dockbench Pay per Token lets a developer fund one Stellar Testnet MPP Session, run live AI inference at a disclosed token rate, and reconcile a single on-chain close with the usage ledger. Set a spending cap, inspect input and output tokens, then verify the receipt in the Testnet explorer.

- README siap diisi setelah smoke: prasyarat, versi terkunci, setup DB/Redis dan provider, cara deploy/fund channel mock-free, perintah run/test, API/Playground, akar billing, commit baseline dan diff item 81, lisensi dan atribusi. Rollback Testnet: blokir request baru, tutup/reconcile sesi aktif, simpan bukti, nonaktifkan route, hentikan sidecar, dan kembali ke tag sebelum fitur dengan backup DB Testnet.
- UI: tampilkan Testnet, asset, tarif input/output, batas sesi dan saldo yang masih bisa dipakai. Setelah inference tampilkan token, biaya, cumulative dan status voucher. Saat close tampilkan status pending/confirmed/refunded, contract ID, tautan close, dan ID usage/ledger yang dapat diperiksa. Screenshot 1 sebelum inference, screenshot 2 setelah voucher, screenshot 3 receipt dan ledger berdampingan.
- Video draft 90 detik: 0–20 detik masalah/batas dan funding, 20–55 detik model nyata dan kalkulasi token, 55–90 detik close, refund, replay dan explorer. Rubrik: tunjukkan alur end-to-end untuk working product, cumulative session untuk innovation, budget agent untuk market fit, dan lockfile/recovery/tests untuk code quality.
- Payload form draft: nama, pitch di atas, masalah/audiens, teknologi, sumber dan lisensi, URL demo, URL repo, langkah uji, network, SAC, channel ID, tx deploy, tx close/refund, screenshot dan URL video. Cocokkan field dan persyaratan upload dengan form resmi sebelum submit. Jangan isi ID atau hash contoh upstream sebagai bukti Dockbench.

## Handoff dan keputusan pemilik

Checkpoint internal **28 Desember 2026 pukul 18.00 WIB** untuk demo privat, hasil open/fund/inference/close, dan bukti yang masih kurang. Target internal submit **29 Desember pukul 18.00 WIB**. Estimasi awal 12–20 jam kerja jika provider, WAL persist, CLI/WASM dan RPC siap, tambah setengah sampai satu hari jika ada kendala setup. Pemilik perlu menentukan persetujuan publikasi/lisensi, memastikan kelayakan reuse dan field DoraHacks, serta menyediakan tujuan hosting Testnet bila demo publik disyaratkan. Checkpoint ini dicatat sebagai jadwal kerja di brief.
