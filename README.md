# Dockbench Pay per Token

Fund a Stellar Testnet session, stream one AI response, and reconcile its exact token cost against an on-chain payout and refund. The Stellar MPP SDK verifies the usage voucher and closes the channel. Dockbench posts the verified receipt to Usage and Billing.

**Stellar Hacks: Full Orbit · Stellar Testnet · Browser-verified local candidate**

**License:** MIT for EndPx-owned Dockbench code in the submission snapshot. Screenshot distribution and third-party materials have separate terms. [License](LICENSE) · [Notices](NOTICE)

[Judge walkthrough](docs/STELLAR-FULL-ORBIT.md#judge-walkthrough) · [Clean run and receipt replay](docs/stellar-judge/RUN.md) · [Evidence and source audit](docs/STELLAR-FULL-ORBIT.md)



Local Chrome run, 27 December 2026. The session settled **9,753** and refunded **9,990,247** base units of Dockbench-issued `MOCKUSDC` on Stellar Testnet. [Verify the close transaction](https://stellar.expert/explorer/testnet/tx/3438f53d83530f981a9293a75d8ea8166a7b035fee99ae99f9eea372fdda6ec9)

1. In **Chat → Stellar MPP Session**, use the provisioned demo account to open and fund the channel with 1 MOCKUSDC Testnet.
2. Run inference. The response streams with a **final cost pending** label. Provider-reported input and output counts determine the final commitment at 11 and 37 base units per token.
3. Close the session. Match payout, refund and the explorer receipt with the Usage and Billing entry after reloading.

This submission builds on the existing Dockbench workspace. The Stellar channel, measured AI usage, settlement reconciliation and judge workflow are the work for Full Orbit. Field Notes, OCI and deployment billing are outside the judge walkthrough.

## Menjalankan demo lokal

Siapkan Go 1.27 atau lebih baru, Node.js 22.12 atau lebih baru, PostgreSQL dan Redis. Jalankan PostgreSQL dan Redis khusus Dockbench di loopback. Pada mesin pengujian keduanya berjalan secara native di Ubuntu WSL dan diteruskan ke loopback Windows.

Di mesin ini servis WSL sudah disiapkan. Untuk menghidupkan ulang keduanya, jalankan `wsl -d Ubuntu -- bash ./scripts/start-native-services.sh` dari root repo. Di komputer lain, siapkan database `dockbench` dan Redis lokal, lalu sesuaikan URL di bawah. Migrasi PostgreSQL jalan otomatis saat API dimulai.

Pada sesi demo 19 Desember 2026, PostgreSQL Dockbench berjalan di `55434` karena cluster lain memakai `55432`. Gunakan port `55434` di `DATABASE_URL` selama servis lokal tersebut masih berjalan. Redis Dockbench tetap memakai `56379`.

Dari root repo, buka dua terminal PowerShell.

```powershell
cd backend
$env:DATABASE_URL = 'postgres://dockbench:dockbench@127.0.0.1:55432/dockbench?sslmode=disable'
$env:REDIS_URL = 'redis://127.0.0.1:56379/0'
go run .
```

```powershell
cd frontend
pnpm.cmd install --frozen-lockfile
pnpm.cmd run dev
```

Buka [Dockbench](http://127.0.0.1:4173). Vite meneruskan `/api` ke Go di `127.0.0.1:8090`. Untuk berhenti, tekan `Ctrl+C` di setiap terminal. Demo membutuhkan kedua proses dan layanan lokal tetap berjalan.

| Variabel backend | Nilai untuk demo |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL lokal. Contoh di atas memakai kredensial khusus database demo. |
| `REDIS_URL` | URL Redis lokal. |
| `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Kosong untuk mode Demo. Untuk mode provider, isi ketiganya dengan endpoint OpenAI-compatible, key yang sudah memiliki kuota yang diizinkan, dan ID model. |
| `DOCKBENCH_DOCKER_CONTEXT` | Isi dengan konteks Docker lokal, misalnya `desktop-linux` pada Windows dengan Docker Desktop. Jika kosong, fitur deployment dinonaktifkan. |

### Login dengan kode email

Pada proyek Supabase yang dipakai Dockbench, aktifkan Email Auth, pastikan pengiriman email tersedia, dan sertakan `{{ .Token }}` di template **Magic link or OTP** dan **Confirm sign up**. Setelah template dan pengiriman siap, set `DOCKBENCH_SUPABASE_EMAIL_OTP=1` di API Dockbench. Login dengan kode memakai akun Dockbench yang sudah terdaftar dan email yang dikonfirmasi oleh Supabase. [Panduan kode email Supabase](https://supabase.com/docs/guides/auth/auth-email-passwordless)

### Menyiapkan container Field Notes

Jalankan dari root repo dengan Docker Desktop dalam mode Linux, lalu set konteks yang sama di terminal API sebelum `go run .`.

```powershell
docker --context desktop-linux build --tag dockbench-field-notes:local ./demo
$env:DOCKBENCH_DOCKER_CONTEXT = 'desktop-linux'
```

Dockbench memakai image lokal yang dibangun dari `demo/`. Container menjalankan server HTTP di loopback internal tanpa port yang dipublikasikan. **Open preview** membuka URL di origin Dockbench melalui sesi pemilik, misalnya `http://127.0.0.1:4173/api/deployments/<id>/preview`.

Untuk memeriksa container dan log saat demo berjalan:

```powershell
docker --context desktop-linux ps --filter 'label=io.dockbench.template=field-notes'
docker --context desktop-linux logs dockbench-field-notes-<id>
```

## Alur demo

1. Buat akun baru. Dashboard menampilkan saldo awal 0 kredit.
2. Buka **Billing**, pilih 10 kredit, lalu konfirmasi checkout **Sandbox**. Saldo naik menjadi 10 dan riwayat menampilkan satu top-up.
3. Buka **AI Playground**, kirim prompt, lalu periksa hasil berlabel **Demo**. Saldo turun menjadi 9 dan riwayat mencatat 1 kredit. Mode Demo memakai respons simulasi lokal.
4. Buka **Apps (Services)** → **Add App** untuk memilih template. Gunakan **Pods** untuk menyiapkan workload saat runtime OCI tersedia dan akun mendapat akses. [Panduan template](docs/APP-TEMPLATES.md)
5. Logout dan login kembali untuk melihat riwayat akun yang sama.

Checkout **Sandbox** adalah simulasi lokal. Integrasi Managed Payment SumoPod memerlukan API key sandbox dan verifikasi status pembayaran dari server. Panggilan ke provider AI eksternal memerlukan konfigurasi dan kuota yang tersedia.

Pada mesin demo, penerimaan AI juga memakai llama.cpp di `http://127.0.0.1:18091/v1` dengan model `qwen2.5-0.5b-instruct`. Jika server model lokal tersebut sedang berjalan, set `AI_API_BASE_URL` dan `AI_MODEL` dengan nilai di atas dan gunakan `AI_API_KEY=dockbench-local` sebagai nilai dummy untuk sesi demo itu. Playground menampilkan **Live** saat benar-benar memanggil endpoint model lokal.

## Hasil uji lokal

- Build Vite, `go vet` dan `TestNativeIntegration` lulus dengan PostgreSQL 18.7 dan Redis 8.0.5.
- Edge memakai frontend dan API lokal tanpa intersepsi. Register, checkout Sandbox, AI Demo, riwayat dan logout setelah reload lulus. Saldo teramati `0 → 10 → 9`.
- Uji API memeriksa cookie HttpOnly, replay checkout, saldo tidak cukup, pembatasan akun lain, dan penolakan deployment saat runtime mati.
- Uji integrasi Go menguji konfirmasi dan permintaan AI bersamaan serta refund lewat provider HTTP uji yang gagal atau memberi respons tak valid.
- Pada 19 Desember 2026, browser Orca membuka tautan **Open preview** dari status **Running** dan menampilkan **Field Notes** serta **Along the ridge**. Docker Desktop melaporkan container aktif dan log mencatat permintaan preview.
- Gladi browser REA pada tanggal yang sama mencatat registrasi, top-up Sandbox 10 kredit, respons **Live** `42` dari model lokal, saldo 9 dan histori debit, deploy, preview HTTP 200, serta Stop dengan status `stopped` (`ev_c8e8337dcbafae5a10547c945b9fc37ca8024f492fa3981dffd87b873e6be255`).

Ulangi tes database dari direktori `backend` dengan `$env:DOCKBENCH_INTEGRATION='1'; go test -p 1 -count=1 -v ./...`. Saat memori Windows terbatas, gunakan `$env:GOMAXPROCS='2'; $env:GOGC='35'; $env:GOMEMLIMIT='500MiB'` sebelum menjalankan Go.
