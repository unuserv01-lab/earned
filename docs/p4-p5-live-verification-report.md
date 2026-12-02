# EARNED — Laporan verifikasi live P4 + P5

**Tanggal:** 2 Desember 2026 (dikerjakan 08:14–~02:45 WIB).
**Koordinator:** Muse (subagent P4+P5). Perintah Tuan 08:14 WIB:
"Kerjakan earned sampai selesai, kasih laporan lengkapnya nanti.
Kalau butuh apa-apa diskusi sama Deepseek."
**Repo lokal:** `~/workspace/earned/`, HEAD `fefb4d6`, tree bersih.
**TIDAK ADA PUSH ke GitHub** — remote masih `c6a8797` (P3/P4/P5 belum
di-push; parent yang mengurus push via browser).
**Baseline awal:** P3 v2.10.0 sudah deploy, CI 214/214, HEAD `d6defa6`.
**Akhir:** v2.12.0 deploy, CI 238/238, check-manifest green.
**Total commit P4+P5:** 14 (aab340c → fefb4d6), semua lokal, kecil,
tanpa amend/rebase/squash/force-push.

---

## 1. Ringkasan eksekutif

P4 SELESAI (semua item a–d dibangun, dites, di-review adversarial
oleh DeepSeek/Lebrel 2 ronde, di-deploy v2.11.0, dan data layer-nya
terverifikasi live — License T-20 UTUH). P5 SELESAI kecuali 3 hal yang
secara desain butuh browser/Tuan (lihat §7): modul `rovo:mcp`
DIHAPUS, smoke webtrigger + handler + `SMOKE_TOKEN` DIHAPUS (deploy
v2.12.0, URL lama mati HTTP 424), README + Devpost diperbarui,
naskah video demo ≤3 menit + instruksi rekam + aturan demo hygiene
ditulis.

Yang BELUM terverifikasi live (jujur dicatat, bukan disembunyikan):
(1) klik Approve pada issue nyata (TD-5) — butuh sesi browser +
Tuan sign-in; (2) render UI dashboard 4 tab di Jira — masih
UNVERIFIED-live sejak P3; (3) jalur tulis AUTONOMOUS live —
UNVERIFIED-live BY DESIGN (butuh 15 resolusi live; membuatnya akan
merusak bukti T-20); (4) rotasi token Atlassian — BLOCKED; (5)
rekaman video — naskah siap, belum direkam; (6) push GitHub — tugas
parent.

Angka yang bisa dipegang: CI 238/238; check-manifest green (5
handler, 2 action, 2 agent action); License live SHADOW n=2 nLive=1
"need 18 more" brier 0.0925 hitRate 1 (T-20 utuh, tidak bergerak
sejak 1 Des 15:15 WIB); backtest `tickets[]` 8 baris LIVE; Approvals
`decisions: []` sebelum propose (jujur — gate writer baru bekerja
saat ada propose).

---

## 2. P4a — Gate-decision writer (SELESAI, deploy v2.11.0)

- Commit `830711d` — CI 221/221.
- `actionPropose` kini mengevaluasi `gate()` pada License row yang
  tersimpan setelah forecast disimpan (baris SHADOW baru bila belum
  ada; proven `{wilsonLow ?? 0, hitRate, n}`), lalu menyimpan
  GateDecision via `KvsGateDecisionStore`. ALLOW (hanya bila level
  AUTONOMOUS) → `tryWriteEstimate` (baca ulang issue, konfirmasi
  tulis dengan baca ulang) + forecast VISIBLE; bila tulis gagal →
  `WRITE_FAILED`, tetap HIDDEN. Bukan ALLOW → tidak menulis: SHADOW
  `RECORDED_SHADOW`, ASSISTED/AUTONOMOUS hold `HELD_FOR_APPROVAL`
  dengan alasan gate. Gate melempar error → fail-closed, tanpa
  decision, tanpa tulis. Propose ulang yang tersupersede: tidak ada
  evaluasi gate.
- Tes T-97–T-103 (`tests/p4-gate-writer.test.ts`).
- Bukti live: setelah deploy v2.11.0, smoke `check=dashboard-data`
  menunjukkan Approvals `decisions: []` — benar: belum ada propose
  baru sejak deploy, jadi gate writer belum terpanggil di production.
  Uji live-nya adalah TD-5 (lihat §7.1).

## 3. P4b — Write paths ASSISTED/AUTONOMOUS + approve-to-write (SELESAI)

- Commit `49ee46e` — CI 230/230; perbaikan review commit `e8beffa`
  (CI 238/238) dan `6c9e304` (CI 240/240) — lihat §6.
- Baru `src/handlers/approvals.ts`: `decideApproval(decisionId,
  approve, deps)` + `liveApprovalDeps()`. Hanya pending
  (HOLD/SHADOW_ONLY) yang bisa diputuskan; ALLOW/REJECT atau sibling
  ALLOW/REJECT → `ALREADY_DECIDED`; id tidak dikenal →
  `DECISION_NOT_FOUND`. Approve: baca ulang issue, field harus masih
  kosong, tulis via `tryWriteEstimate` yang dipakai bersama P4a,
  tandai forecast VISIBLE, tambahkan GateDecision BARU (ALLOW, alasan
  `[...original, 'HUMAN_APPROVAL']`, id `gd-` + sha256 dari
  `sourceId|decision|reasons` 16 hex pertama — record asli tidak
  pernah ditimpa). Reject: tambahkan REJECT dengan `HUMAN_REJECTION`,
  tanpa tulis, tanpa panggilan Jira.
- `GateDecisionStore` mendapat `getDecision(id)` (KVS + InMemory) dan
  `listDecisionsByForecast(forecastId)` (KVS index `by-forecast` —
  sudah ada di manifest.yml; InMemory filter + createdAt ASC).
- UI: `renderApprovals` membagi berdasarkan `latestDecisions()`
  (verdict terbaru per forecastId, di `src/core/dashboard/decisions.ts`
  yang baru dan bebas dependensi — dibuat karena import helper dari
  `data.ts` menyeret `node:crypto` ke bundle esbuild browser dan
  merusak build); kartu pending mendapat tombol Approve/Reject
  (`data-decision-id`, `data-approve`), kartu yang sudah diputuskan
  tidak ada tombol; `main.ts` memasang tombol via event delegation ke
  `invoke('decideApproval', …)` lalu memuat ulang tab; CSS ditambah
  di `static/dashboard/index.html`. Teks empty-state diperbarui (gate
  writer tidak lagi "belum ada").
- Resolver `decideApproval` ditambah di `src/index.ts`. Kasus smoke
  sementara `check=approve&decisionId=…&approve=true|false` ditambah
  di `src/handlers/smoke.ts` memanggil handler YANG SAMA — DIHAPUS
  di P5 bersama seluruh smoke.
- Tes T-104–T-110; T-88 diperbarui. `approvalRate` (§5.4,
  informasional) TIDAK dihitung di P4 — ditunda, tidak ada field
  license untuk itu.
- Bukti live: BELUM — butuh TD-5 + klik Approve di browser (lihat
  §7.1). Yang terverifikasi live: tidak ada tulis liar — License row
  tidak bergerak setelah deploy v2.11.0 (n tetap 2).

## 4. P4c — Backtest per-ticket table (SELESAI, TERBUKTI LIVE)

- Commit `90c25ab` — CI 234/234.
- Hasil `runBacktest` kini menambah `skippedIssues: {key, reason}[]`
  — `NO_FINAL_VALUE` (tidak ada final/tidak valid), `NO_HISTORY`
  (tidak ada issue lebih awal), jalur catch = pesan error (200
  karakter pertama). `BacktestData` mendapat `tickets:
  BacktestTicket[]` (`issueKey, points, confidence, finalPoints,
  hit, brier, naivePoints?`) dipetakan lewat `toResolved` yang sama
  dengan metrik, plus `skippedIssues`. `renderBacktest` merender
  tabel asli + daftar skip; catatan jujur "tidak ada baris per-ticket"
  dihapus.
- Tes T-111–T-115. T-111: 8 tiket, nilai golden T-58, urutan replay
  (resolved) — SAMPLE-4 (resolved 2026-11-08T10:00) sebelum SAMPLE-3z
  (12:00), bukan urutan key. T-112: skipped = `[{SAMPLE-1,
  NO_HISTORY}]`. T-113: fake source dengan ketiga jalur skip. T-114:
  `skippedIssues.length == skipped`, `tickets.length == replayed`,
  total 9. T-115: tabel UI + daftar skip dirender, tanpa baris
  palsu. Kontrak T-81 DIPERBARUI (key backtest kini `result,
  skippedIssues, source, tickets`; key tiket dipatok). Golden
  T-58/T-75 tidak berubah (hitRate 0.75, naiveHitRate 0.875, brier
  0.1925625, wilsonLow 0.46097, bss −0.027, ece 0.16875, replayed 8,
  skipped 1).
- **Bukti live (2 Des ~02:15 WIB, deploy v2.11.0, smoke
  `check=dashboard-data`): PASS.** `tickets[]` 8 baris dalam urutan
  replay (SAMPLE-2, SAMPLE-3, SAMPLE-3x, SAMPLE-3y, SAMPLE-4,
  SAMPLE-3z, SAMPLE-5, SAMPLE-6) dengan metrik golden yang sama
  persis + `skippedIssues: [{SAMPLE-1, NO_HISTORY}]`. Sama persis
  dengan T-58/T-111–T-115.

## 5. P4d — Tes 14-day re-promotion block (SELESAI)

- Commit `24bc1d3` — CI 223/223.
- Tes end-to-end T-117–T-118 di `tests/p2-trigger.test.ts` + audit
  `out/_meta/p4d-coverage-audit.md` (subagent). Audit: aturan sudah
  tercakup penuh di level unit engine (T-01–T-14, T-18, T-23 di
  licensing.test.ts; T-19/T-20 level writer), BELUM tercakup lewat
  `resolveDoneIssue` sebelum P4d.
- T-117: demosi 13 hari lalu → tetap ASSISTED, alasan `COOLDOWN_14D`,
  row + event tersimpan, `lastDemotionAt` tidak berubah. T-118:
  demosi tepat 14 hari lalu → naik ke AUTONOMOUS,
  `PROMOTION_AUTONOMOUS`, `lastDemotionAt` dipertahankan. Keduanya
  memakai fixtureB 20 baris RESOLVED yang di-seed + 1 baris PENDING
  live, dengan guard setup `computeEvidence` yang memastikan set 21
  baris itu seharusnya naik (nLive 21, wilsonLow 0.749744, bss
  0.686382, hitRate 0.904762, naiveHit 0.52381). Jebakan yang dicatat:
  seed agentId harus `earned-estimator`, bukan
  `rovo:earned-estimator`.
- Bukti live: tidak ada jalur live (aturan ini hanya terpicu setelah
  demosi live, yang belum pernah terjadi) — diverifikasi oleh tes
  dengan data berbentuk live. Ditandai begitu di sini, bukan PASS
  live.

## 6. Review adversarial Lebrel/DeepSeek — 2 ronde (SELESAI)

Model `lebrel/deepseek-v4.1-flash-uncensored` via helper Lebrel.
Prompt/balasan disimpan: `out/_meta/lebrel-p4-review-prompt.md`,
`...-reply.md`, `out/_meta/lebrel-p4-re-review-prompt.md`,
`...-reply.md`. Biaya dicatat di
`~/workspace/lebrel-burn/out/_meta/budget.csv` (stream earned-p4-p5):
ronde 1 $0.004582 (prompt 19.789 karakter ≈ 4.947 token masuk;
balasan 8.935 karakter ≈ 2.234 token keluar), ronde 2 $0.002507
(prompt 11.666 karakter ≈ 2.917 masuk; balasan ≈ 1.169 keluar).
**Total $0.007089.** Token diestimasi karakter/4 — helper tidak
mengembalikan usage. Semua call Lebrel P4+P5 selesai JAUH sebelum
hard stop 3 Des 22:00 WIB.

### Ronde 1 — verdict REJECT
- BLOCKER 1 (race approve-setelah-ALLOW): batal sendiri — reviewer
  mengakui race itu aman karena `tryWriteEstimate` membaca ulang;
  dicatat saja, tanpa perubahan.
- **BLOCKER 2 (nyata):** sibling check memakai `listDecisions(100)`
  yang ter-cap — verdict lebih tua dari 100 decision terbaru akan
  terlewat → tulis ganda / reject-lalu-approve tetap menulis.
- **MAJOR 3 (nyata):** approve menandai forecast VISIBLE SEBELUM
  menyimpan record ALLOW — bila save gagal, jejak audit hilang
  permanen.
- **MAJOR 4 (nyata):** konfirmasi `tryWriteEstimate` memakai `!==`
  ketat — Jira bisa mengembalikan field angka sebagai string `"5"`
  → `WRITE_NOT_CONFIRMED` padahal tulis sudah mendarat.
- MAJOR 5 (race baca-ulang tidak tertutup — set Jira tanpa
  syarat, tanpa compare-and-set): inheren; didokumentasikan di
  komentar `tryWriteEstimate` + di sini; risiko diterima (jendela
  dua panggilan API berurutan).
- MINOR 6 (tabrakan id, teoretis), 8 (tidak ada validasi bentuk
  decisionId — sampah → DECISION_NOT_FOUND, bisa diterima), 9
  (reject menyimpan REJECT tanpa cek keberadaan forecast — tidak
  berbahaya): dicatat saja.
- Dicek OK: tidak ada tulis tanpa ALLOW atau approval manusia; gate
  melempar → fail-closed; `tryWriteEstimate` tidak pernah melempar;
  approve memeriksa ulang field kosong; record gate asli tidak
  pernah ditimpa.

### Perbaikan ronde 1 — commit `e8beffa`, CI 238/238
- BLOCKER 2: `listDecisionsByForecast(forecastId)` baru pada store
  (KVS index `by-forecast`, InMemory filter+sort); sibling check
  memakainya, tidak pernah lagi daftar global ter-cap. Tes T-119
  (101 decision filler lebih baru dari REJECT target — kode lama
  melewatkannya, kode baru mengembalikan ALREADY_DECIDED) +
  perluasan T-109 (filter by-forecast KVS).
- MAJOR 3: record ALLOW disimpan SEBELUM `updateForecast(VISIBLE)`;
  keduanya dibungkus try/catch → ERROR `APPROVAL_NOT_RECORDED`;
  retry mengenali estimasi yang sudah tertulis (di bawah) atau
  melaporkan ALREADY_DECIDED. Tes T-120 (save gagal → ERROR,
  estimasi tertulis, forecast tetap HIDDEN; retry → APPROVED, tanpa
  tulis kedua) + T-121 (field sudah berisi poin kita → APPROVED,
  0 tulis).
- MAJOR 4: konfirmasi memakai `Number(...)` (kemudian diganti helper
  ketat, di bawah).
- MINOR 7: smoke `check=approve` kini mengembalikan `ok: true`
  hanya untuk APPROVED/REJECTED.

### Ronde 2 (re-review diff perbaikan) — verdict REJECT lagi
Temuan dievaluasi Muse (Muse yang memutuskan, bukan Lebrel):
- **MAJOR (nyata):** `Number()` mentah salah-konfirmasi —
  `Number("")===0`, `Number(" ")===0`, `Number({})`→NaN. Diperbaiki
  dengan `numericFieldValue()` yang ketat (angka, atau string
  non-kosong yang ter-parse jadi angka finite; sisanya undefined)
  dipakai di cek already-written DAN konfirmasi tryWriteEstimate.
  Tes T-123 (field terisi `"5"` → APPROVED, 0 tulis) + T-124 (field
  terisi `""` → WRITE_FAILED ALREADY_ESTIMATED). Commit `6c9e304`,
  CI 240/240. Catatan: jalur live tidak pernah melihat `""` (Jira
  mengembalikan null untuk field angka kosong) dan poin tidak pernah
  0 — ini defence-in-depth.
- MAJOR (dibantah): "alreadyWritten melewati pengaman
  REJECT-lalu-approve" — salah urutan: sibling check berjalan
  SEBELUM baca field, jadi sibling REJECT mengembalikan
  ALREADY_DECIDED sebelum jalur already-written terjangkau. Tanpa
  perubahan.
- MINOR (diterima, didokumentasikan): KVS `listDecisionsByForecast`
  tetap `.limit(100)` — batas per-forecast, bukan jendela: satu
  forecast mendapat paling banyak satu gate decision + paling banyak
  satu verdict manusia (klik lanjut mengembalikan ALREADY_DECIDED
  tanpa menyimpan; re-proposal yang tersupersede mendapat forecastId
  baru). 100 adalah margin 30x+. Komentar ditambah di kode.
- MINOR (diperbaiki helper yang sama): `Number(field.value)` pada
  object/array → NaN diam-diam — helper ketat mengembalikan
  undefined untuk nilai non-numerik, yang pemanggil perlakukan
  sebagai ALREADY_ESTIMATED.
- MINOR (dibantah): "pesan ERROR save REJECT kosmetik — HOLD mungkin
  sudah hilang" — decision tidak pernah dihapus; HOLD tetap ada di
  store. Tanpa perubahan.
- **Tidak ada ronde review ke-3:** delta setelah ronde 2 hanyalah
  type guard 10 baris + 2 tes, CI hijau; ronde ke-3 membakar token
  untuk hasil yang makin kecil. Dicatat di sini sebagai keputusan
  sadar.

## 7. P5 — status per item

### (e) Hapus smoke webtrigger + handler + SMOKE_TOKEN — SELESAI
- Commit `db57495` — CI 238/238 (240 − 2 tes T-83/T-83b yang ikut
  terhapus), check-manifest green (5 handler, 2 action, 2 agent
  action — tadinya 6 handler).
- Yang dihapus: blok `webtrigger:` + entri function `smoke` di
  `manifest.yml`, `src/handlers/smoke.ts`, export smoke di
  `src/index.ts`, tes T-83/T-83b, mock client Jira yang sudah mati
  di `tests/p3-dashboard-data.test.ts`, `scripts/mcp-smoke-client.mjs`
  (itu bagian MCP — lihat (f) bawah, file yang sama). Variabel
  `SMOKE_TOKEN` di-unset (`forge variables list` kini: "There are no
  variables in the development environment").
- Yang DIPERTAHANKAN sesuai rencana: entitas KVS `smoke` (production
  `onIssueUpdated` tetap menulis trigger marker ke dalamnya) —
  dibuktikan: `manifest.yml` masih memuat entitas `smoke` + index
  `by-kind`; komentar di `trigger.ts` diperbarui menjelaskan marker
  kini hanya catatan delivery trigger. Komentar-komentar yang menyebut
  smoke check di `index.ts`, `dashboard.ts`, `approvals.ts`,
  `actions.ts`, `data.ts` diperbarui ke bentuk lampau (dicek satu
  per satu; tidak ada referensi handler smoke yang tersisa di `src/`
  kecuali riwayat).
- Deploy v2.12.0 (lihat §8). Bukti hapusan: URL smoke lama kini
  mengembalikan **HTTP 424 "Failed Dependency", tanpa payload app**
  (dicek via curl 2 Des ~02:40 WIB).

### (f) Hapus modul `rovo:mcp` — SELESAI (commit terpisah)
- Commit `38860b9` — check-manifest green, CI 240/240.
- Yang dihapus: blok `rovo:mcp:` di `manifest.yml`,
  `scripts/mcp-smoke-client.mjs` (klien smoke S6),
  member `'mcp'` dari union `Agent.kind` di
  `src/core/domain/types.ts` (tidak pernah bisa terjadi: satu-satunya
  tool MCP adalah `earned-get-license` yang read-only, jadi tidak
  ada forecast berkind `mcp`), cek #3 di `scripts/check-manifest.ts`
  (terminator cek #2 diubah dari `rovo:mcp:` ke `function:`).
- Alasan: S6 CUT 30 Nov — OAuth code exchange gagal 3x
  (`authorization_code is invalid`). Bonus MCP TIDAK diklaim di
  mana pun (README + Devpost diperbarui, lihat (g)).
- `docs/p0-freeze.md` TIDAK disentuh (frozen; hanya via §8 reopen)
  — penyebutan `rovo:mcp` di sana adalah catatan sejarah. Log
  `p0-smoke-report.md` / `p1-build-log.md` juga dibiarkan sebagai
  riwayat (keputusan P1 saat itu KEEP; P5 membalikkannya dan
  pembalikan ini dicatat di sini + di pesan commit).
- Efek samping yang diamati (bukan dibuktikan sebabnya): deploy
  v2.11.0 menyatakan "not eligible for the Runs on Atlassian
  program", deploy v2.12.0 menyatakan "eligible". Satu-satunya
  perubahan manifest di antara keduanya adalah penghapusan MCP +
  smoke. Dicatat sebagai observasi, bukan klaim sebab-akibat.

### (g) Rotasi token Atlassian — BLOCKED (dicatat, tidak memblokir)
- Token sekarang "muse-forge-2026-12-01" (aceharival@gmail.com)
  berlaku s.d. **8 Des 2026**. JANGAN minta token baru ke Tuan —
  sesuai perintah, dicatat sebagai blocked dengan langkah yang
  dibutuhkan:
  1. Tuan (atau sesi browser dengan sign-in Google-nya) membuka
     id.atlassian.com → API tokens → buat token baru.
  2. Jalankan `forge login` ulang dengan token baru di VM ini
     (login CLI Forge saat ini adalah aceharival).
  3. Token lama bisa dicabut setelah login baru terverifikasi
     (`forge deploy` berhasil).
- **Nuansa penting:** token ini adalah login Forge CLI untuk
  aceharival — aplikasi yang sudah ter-deploy TIDAK memakainya
  (memakai asApp). Jadi bila lewat 8 Des tanpa rotasi, yang mati
  adalah kemampuan SAYA deploy dari VM ini, bukan app live-nya.
- Pengingat sudah ada: cron `atlassian-token-renewal-reminder-2026-12-06`
  berbunyi Min 6 Des 09:00 WIB; tracked item `goal_bef766c65533`.
- Nilai token TIDAK PERNAH ditulis di file/chat/memory mana pun.

### (h) check-manifest green, README/Devpost, video demo — SELESAI (kecuali rekaman)
- `npm run ci` hijau di setiap commit; final: **CI 238/238**,
  **check-manifest OK: 5 handlers, 2 actions, 2 agent actions**
  (dijalankan terakhir 2 Des ~02:45 WIB pada HEAD `fefb4d6`).
- README: commit `b424ace` — header (bonus MCP dihapus dari daftar,
  `rovo:mcp` dihapus dari stack), bagian Status P0–P5 ditulis ulang
  penuh (P0 S1–S5+S7 PASS live + S6 CUT; P1; R-P1-1 MERGED; P2
  T-20-real; P3 data layer live + UI UNVERIFIED-live; P4 DONE
  v2.11.0 CI 240/240; P5 in progress + MCP/smoke REMOVED), baris
  repo layout diperbaiki (`rovo:mcp` dihapus; `fixtures/` yang
  tadinya "(P3, not yet present)" kini benar — `fixtures/sample-project`
  ada + fixture SAMPLE di `src/adapters/datasource/`).
- Devpost: `docs/p5-devpost-draft.md` (commit `b424ace` +
  `d184850` + `fefb4d6`) — tagline verbatim dari manifest
  ("Autonomy licence for AI agents on Jira — estimate story points,
  earn trust."), short description, what-it-does, how-it-works,
  live evidence, challenges, what's-next; bagian Status §(a)
  diverifikasi **identik kata-per-kata** dengan README yang
  diterapkan (diff setelah melipat baris: kosong); angka diperbarui
  (214 → 240 tes; P4 DONE; MCP removed); daftar DO-NOT-USE 10 butir
  diperbarui (butir 2, 5, 7, 8 kini mencerminkan keadaan saat ini).
- Video demo: `docs/p5-video-script.md` (commit `27bb0d4`) —
  naskah ≤3 menit (**~2:45, ~360 kata**, narasi Inggris, 6 segmen
  ber-waktu: hook 0:00–0:15, propose TD-5 0:15–0:50, tur dashboard
  0:50–1:20, loop TD-4 yang sudah selesai 1:20–1:50, Approve
  1:50–2:30, penutup 2:30–2:45) + instruksi rekam (Tuan sign-in
  sendiri sebagai aceharival via "Continue with Google" di situs
  demo one-atlas-gyfi; satu take per segmen; cek tab Approvals
  menampilkan HOLD TD-5 sebelum take Approve, bila kosong BERHENTI
  dan laporkan) + daftar hal yang TIDAK BOLEH ditampilkan (tulis
  AUTONOMOUS live, backtest sebagai performa nyata, bonus MCP,
  production/users). **Naskah saja — belum direkam** (butuh browser/
  Tuan; lihat §8.2).

### (i) Demo hygiene — SELESAI (aturan tertulis, bukan eksekusi)
Aturan ada di `docs/p5-video-script.md` bagian "Demo hygiene":
- Pakai TD-5 (issue realistis) untuk take propose/approve. JANGAN
  pakai baris P0 (TD-2) sebagai bukti demo — baris P0 dikeluarkan
  dari angka license by design (T-78b) dan tidak boleh muncul di
  angka mana pun di kamera.
- JANGAN resolve TD-5 (pindah ke Done) di kamera tanpa go-ahead
  eksplisit parent: resolve menggerakkan License n 2→3 ("need 18
  more" → "need 17 more") dan me-re-baseline T-20. Take resolusi
  memakai TD-4 yang sudah resolve 1 Des.
- JANGAN reset demo KVS sebelum rekaman: License row ADALAH bukti
  T-20; reset menghancurkannya. Reset KVS hanya untuk install demo
  TERPISAH, tidak pernah yang ini, dan hanya dengan persetujuan
  eksplisit parent.
- Bila take gagal, buat issue BARU untuk retake — jangan re-propose
  TD-5 (re-proposal yang tersupersede membuat forecast baru + kartu
  HOLD kedua; tab Approvals akan menampilkan dua).
- Setelah rekaman, take Approve TD-5 sekaligus menjadi verifikasi
  live approve: konfirmasi di kamera estimasi (3) ada di TD-5,
  forecast VISIBLE, dan record ALLOW membawa HUMAN_APPROVAL — lalu
  laporkan ketiga fakta itu ke parent.

## 8. Deploy + verifikasi live

### 8.1 Deploy v2.11.0 (P4) — 2 Des ~02:1x WIB
- `forge deploy`: "Deployed earned to the development environment",
  versi 2.11.0 (Forge menaikkan versi otomatis dari 2.10.0 — tidak
  ada versi eksplisit di manifest.yml; tidak ada commit yang mengubah
  string versi). Tanpa error deploy.
- Smoke `check=dashboard-data` (token transient via `forge variables
  list`, tidak pernah ditulis) — **PASS, 2 Des ~02:15 WIB:**
  - Licenses: TIDAK BERUBAH, T-20 utuh — SHADOW n=2 nLive=1 "need
    18 more" brier 0.0925 hitRate 1 wilsonLow 0.42647560559535996,
    updatedAt 2026-12-01T15:15:28.691Z (sama seperti P3), 2 event
    (baris n=0 yang basi masih ada, append-only).
  - Backtest: P4c LIVE — `tickets[]` 8 baris + `skippedIssues:
    [{SAMPLE-1, NO_HISTORY}]` (lihat §4).
  - Approvals: `decisions: []` — masih kosong sebelum propose
    (sesuai harapan; gate writer butuh propose Rovo).
  - Reality Check: enabled, spearman null, n=1 — tidak berubah.
  - Deploy tidak mengganggu state live.

### 8.2 Deploy v2.12.0 (P5) — 2 Des ~02:40 WIB
- `forge deploy`: "Deployed earned to the development environment",
  versi 2.12.0. Tanpa error deploy. Pesan kelayakan berubah: kini
  "eligible for the Runs on Atlassian program" (lihat §7(f)).
- Verifikasi pasca-hapus smoke: URL smoke lama → **HTTP 424 "Failed
  Dependency", tanpa payload** (curl 2 Des ~02:40 WIB). Jalur curl
  sudah mati by design.
- Bukti live P5 = deploy sukses + check-manifest green + CI hijau;
  state data-layer live bersandar pada bukti langkah P4 (§8.1) —
  karena setelah smoke dihapus tidak ada lagi jalur curl. Itulah
  alasan urutannya: verifikasi P4 dulu via smoke, baru hapus smoke.

## 9. Asumsi yang dicatat (sesuai pesan Claude: buntu → catat + lanjut)

1. **File brief tidak ada.** `BRIEF_MUSE_EARNED_P2.md` TIDAK
   ditemukan — tidak di `~/workspace/your_files/` dan tidak di
   mana pun di `~/workspace`. P4+P5 dikerjakan dari laporan P2
   (§9 + rencana), build log P3, blueprint (`EARNED_BLUEPRINT.txt`),
   dan kode sumber, yang memuat aturan §0 dan lingkup P4/P5.
2. **P4 live-verify via smoke dulu, baru hapus smoke.** Urutan ini
   dipilih koordinator (bukan perintah eksplisit parent) agar bukti
   data-layer P4 terekam sebelum jalur curl dimatikan.
3. **Approve live lewat tombol UI, bukan smoke.** Setelah smoke
   dihapus, verifikasi live approve (TD-5) harus lewat tombol
   Approve di dashboard (resolver — handler yang sama dengan yang
   dipakai smoke `check=approve`). Naskah video disusun begitu.
4. **Tidak ada ronde review Lebrel ke-3** (lihat §6) — keputusan
   sadar koordinator: delta terakhir terlalu kecil untuk biaya
   tokennya.
5. **Tidak ada deployment ulang setelah commit dokumentasi terakhir
   (`fefb4d6`).** Commit `b424ace`–`fefb4d6` hanya docs (README,
   Devpost, video script) — tidak ada perubahan kode setelah deploy
   v2.12.0, jadi deploy tetap mewakili HEAD. Bila parent meragukan,
   `forge deploy` ulang tidak mengubah apa pun (tidak ada perubahan
   manifest/kode sejak v2.12.0).
6. **Skor/angka demo di video memakai TD-5 + TD-4** (lihat §7(i)) —
   bukan angka baru yang dibuat untuk video.

## 10. Sisa blocked + yang harus dilakukan parent/Tuan

| # | Item | Yang dibutuhkan | Status |
|---|------|-----------------|--------|
| 1 | **TD-5 live: propose + Approve** | Sesi browser: buat issue TD-5 (realistis, bukan P0) → Rovo propose → Confirm → cek tab Approvals berisi HOLD (`LICENSE_LEVEL`, SHADOW), License n tetap 2 → klik Approve → cek estimasi tertulis di TD-5, forecast VISIBLE, ALLOW baru dengan `HUMAN_APPROVAL`. JANGAN resolve TD-5 tanpa persetujuan parent (n 2→3). | Menunggu parent |
| 2 | **Render UI dashboard 4 tab** | Tuan sign-in sendiri ke Jira sebagai aceharival via "Continue with Google", lalu buka dashboard EARNED + screenshot 4 tab. Browser kami ditolak sign-in (2 Des 00:40 + P3). | Menunggu Tuan |
| 3 | **Rotasi token Atlassian** | Tuan/ browser: token baru di id.atlassian.com → `forge login` ulang di VM. Berlaku s.d. 8 Des; pengingat cron 6 Des 09:00. App live tidak terdampak (asApp). | BLOCKED |
| 4 | **Rekam video demo** | Tuan/ browser: ikuti `docs/p5-video-script.md` (~2:45). Take Approve TD-5 sekaligus menjadi verifikasi live #1. | Menunggu Tuan |
| 5 | **Push GitHub** | Parent via browser (web UI — push CLI 403). Remote masih `c6a8797`; lokal `fefb4d6` (14 commit P4+P5: P3 v2.10.0 + P4 v2.11.0 + P5 v2.12.0). | Tugas parent |
| 6 | **Keputusan merged vs HOLD** | Masih ditunggu sejak P3 (R-P1-1 sudah MERGED; yang ditunggu: status P2/P3/P4 di GitHub setelah push). | Menunggu owner |
| 7 | **AUTONOMOUS live** | UNVERIFIED-live BY DESIGN — butuh 15 resolusi live. Jangan dibuat-buat. Tumbuhkan basis bukti live secara alami. | By design |

## 11. Daftar commit P4+P5 (lokal, tanpa push)

Baseline P3: `d6defa6` (CI 214/214, v2.10.0).

| Commit | Isi | CI |
|--------|-----|----|
| `aab340c` | p4: plan — gate writer + write paths + per-ticket + 14-day (docs only) | — |
| `830711d` | p4: gate writer in actionPropose + tests T-97–T-103 | 221/221 |
| `24bc1d3` | p4: 14-day re-promotion block end-to-end tests T-117–T-118 + coverage audit | 223/223 |
| `49ee46e` | p4: approve-to-write resolver + handler + UI buttons + tests T-104–T-110 | 230/230 |
| `90c25ab` | p4: backtest per-ticket table + skip reasons + tests T-111–T-115 | 234/234 |
| `e8beffa` | p4: Lebrel review fixes — per-forecast sibling lookup, save-before-VISIBLE + already-written recovery, Number confirm — tests T-119–T-122 | 238/238 |
| `6c9e304` | p4: re-review fix — strict numericFieldValue + tests T-123–T-124 | 240/240 |
| `6164b2c` | p4: build log — Lebrel review rounds, fixes T-119–T-124, deploy v2.11.0 + live dashboard-data PASS — docs only | — |
| `38860b9` | p5: remove rovo:mcp module + S6 smoke client + 'mcp' agent kind | 240/240 |
| `b424ace` | p5: README Status P0–P5 refreshed + Devpost draft updated — docs only | — |
| `27bb0d4` | p5: demo video script ≤3 min + recording instructions + demo hygiene — docs only | — |
| `db57495` | p5: remove smoke webtrigger + handler + SMOKE_TOKEN (T-83/T-83b go with it; smoke KVS entity kept) — deploy v2.12.0, old URL HTTP 424 | 238/238 |
| `d184850` | p5: fill smoke-removal commit hash db57495 in README + Devpost draft — docs only | — |
| `fefb4d6` | p5: Devpost draft What's next — smoke removal DONE, token rotation + video remain — docs only | — |

HEAD akhir: `fefb4d6`. Final `npm run ci` pada HEAD: **238/238**,
check-manifest OK (5 handlers, 2 actions, 2 agent actions), tree
bersih. Deploy live: **v2.12.0**.

## 12. File-file deliverable

- Laporan ini: `~/workspace/earned/docs/p4-p5-live-verification-report.md`
  (+ salinan `.txt` di `~/workspace/your_files/`).
- Build log P4: `~/workspace/earned/docs/p4-build-log.md`.
- Rencana P4: `~/workspace/earned/docs/p4-plan.md`.
- Audit P4d: `~/workspace/earned/out/_meta/p4d-coverage-audit.md`.
- Devpost + README Status: `~/workspace/earned/docs/p5-devpost-draft.md`
  (+ `README.md` — bagian Status identik kata-per-kata, terverifikasi
  diff).
- Naskah video + instruksi rekam + demo hygiene:
  `~/workspace/earned/docs/p5-video-script.md`.
- Bukti review Lebrel: `~/workspace/earned/out/_meta/lebrel-p4-review-prompt.md`,
  `...-reply.md`, `lebrel-p4-re-review-prompt.md`, `...-reply.md`.
- Biaya Lebrel: `~/workspace/lebrel-burn/out/_meta/budget.csv`
  (stream `earned-p4-p5`, total $0.007089).
