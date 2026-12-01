# Laporan Lengkap EARNED — R-P1-1 + P2 + Verifikasi Live

**Tanggal:** 1 Desember 2026 (22:16 WIB)
**Repo:** `unuserv01-lab/earned` (lokal `~/workspace/earned`)
**Status:** **T-20-real HIJAU** — S1–S5 + S7 PASS live, deploy v2.8.0
**Sumber klaim:** `docs/p2-build-log.md`, `docs/p1-r-p1-1-implementation-review.md`,
`docs/p2-plan.md`, `BRIEF_MUSE_EARNED_P2.md`, `git log`, `forge logs`,
dan smoke check via curl (1 Des 22:16 WIB). Tidak ada klaim tanpa sumber.
Tidak ada nilai token di dokumen ini.

---

## 1. Ringkasan eksekutif

- **T-20-real HIJAU** (1 Des 22:16 WIB, diverifikasi dari `forge logs` + curl):
  issue TD-4 baru → Rovo usul 3 poin (confidence 0.65) → Confirm → tulis 3 →
  Done → resolusi jalan → License row tertulis. `lastDemotionAt` ABSENT (bukan null).
- **S1–S5 dan S7 semuanya PASS live** di development (detail + bukti di §5).
- **Deploy v2.8.0** ke development. HEAD lokal `9af3ad1`, tree bersih.
  **Remote masih `88311fb` — P2 BELUM di-push ke GitHub.**
- **CI hijau: 180/180 tes, 11 file** (`npm run ci`: typecheck + lint + vitest +
  build:ui + check-manifest).
- **Tiga bug live ditemukan selama verifikasi S4, semuanya diperbaiki + diuji**
  (tes baru T-61–T-68, masing-masing diverifikasi FAIL sebelum perbaikan via
  `git stash`) dan sudah masuk deploy v2.8.0.
- **Freeze `docs/p0-freeze.md` tidak tersentuh** sejak v2 (diff `f49efa7..HEAD` kosong).
- **Keputusan Owner ditunggu:** (a) R-P1-1 merged atau tetap HOLD; (b) push
  commit P2 ke GitHub (remote masih `88311fb`).

---

## 2. R-P1-1 — apa yang dibangun

Disetujui Owner (brief §2, revisi) dengan varian **TWO-STORED-ONE-COMPUTED**.

- **Disimpan di `License` (aditif, opsional):** `lastDemotionAt?: string` dan
  `reason?: string`. Field tetap `string` untuk forward-compat.
- **`status` TIDAK disimpan.** Dihitung lewat helper `licenseStatus`
  (per-level minima = D-OPEN-1 opsi (ii); pin `nLive` lewat D-P1-4/A6).
- **Union `Reason` (tepat, typo = error kompilasi):** `DEMOTION_BRIER`,
  `PROMOTION_ASSISTED`, `PROMOTION_AUTONOMOUS`, `NO_CHANGE`, `COOLDOWN_14D`,
  dan template `` `need ${number} more` ``.
- **Cooldown 14 hari dipaksakan DI DALAM `evaluateLicense`:**
  1.209.600.000 ms, `>=` pada batas. Promosi ke AUTONOMOUS saat cooldown
  aktif → level tetap, `reason: 'COOLDOWN_14D'` (dibedakan dari `'NO_CHANGE'`).
  `lastDemotionAt` di masa depan = promosi tetap diblokir. Setiap demosi
  mengisi `lastDemotionAt`.
- **Doc comment `licenseStatus`** menyatakan verbatim: "caller wajib
  menampilkan `updatedAt` bersama hasil".
- **Writer dua langkah** (LicenseEvent dulu, lalu License) dengan seam
  fault-injection agar T-19b menguji writer asli, bukan mock.
- **Tes wajib di merge gate** (CI gagal bila hilang): T-10b, T-23, T-17,
  T-18b, T-19, T-19b, T-20, T-22.
- **Freeze v2 APPROVED** (commit `f49efa7` — `freeze: License R-P1-1 — v2`).
- **Review adversarial Lebrel** (`lebrel/deepseek-v4.1-flash-uncensored`,
  ~10.800 in / ~1.430 out token, **~$0,0055**): verdict APPROVE-WITH-FIXES.
  F3/F4/F5 diperbaiki (commit `4e88c24`, `2759ae8`); F1/F2 **ditolak setelah
  verifikasi** — reviewer salah baca kode (detail lengkap:
  `docs/p1-r-p1-1-implementation-review.md`). Tidak ada kode Lebrel yang
  masuk repo.
- **Implementasi:** 7 commit setelah `f49efa7` (`f9c648b` … `4756986`),
  **138 tes hijau** pada HEAD `4756986` (1 Des 17:50 WIB, diverifikasi).
- **Biaya Lebrel R-P1-1:** ~$0,0055 (satu review). P1 sebelumnya $0,0085.

---

## 3. P2 wiring — Wave 1–3

P2 memasang core P1 (murni) ke aplikasi Forge yang hidup: loop
SHADOW → resolusi → skor → lisensi di Jira sungguhan.
**13 commit, 22 file, +3085/−53** (`4756986..837d6d4`).

### Wave 1 — Foundation (T-30–T-38, 147 tes)

- `proposeEstimate` memakai `lockContract` kanonik (hash tidak lagi berisi
  `createdAt`/`issueKey`); baris forecast lengkap + `contractHash`.
- `KvsLicenseStore` baru; listing berpaginasi (cursor, 100 baris/halaman —
  diverifikasi dari tipe `@forge/kvs` v1.6.5 yang terinstal).
- Keputusan D-P2-1–D-P2-7: mode/visibility tersimpan (`live`/`HIDDEN` untuk
  forecast live, `backtest` untuk baris backtest); kunci forecast
  `fc_<agent>_<issue>_<epoch-ms>`; atribut opsional dihilangkan bila
  `undefined` (jangan tulis placeholder `null` — perilaku sparse-attribute
  KVS inilah yang dibuktikan T-20); LicenseEvent ditulis di setiap evaluasi
  (termasuk `from === to`); tanpa baseline → forecast tetap PENDING
  (`NO_BASELINE`), tidak pernah void; `outcome` disimpan sebagai string JSON
  (atribut KVS hanya skalar).

### Wave 2 — Trigger / resolusi / lisensi (T-40–T-56, 164 tes)

- `resolveDoneIssue` + `runSweep` (dependency injection, tanpa import
  `@forge/*` di logika yang bisa dites): cek kategori Done → hanya forecast
  PENDING (aturan first-transition) → nilai akhir kosong/non-numerik =
  void semua PENDING sebagai `NO_FINAL_VALUE` → baris VISIBLE hanya dicatat
  hasilnya (tanpa naive, tanpa lisensi) → baris HIDDEN dapat `naivePredict`
  dari 50 issue tertutup sebelum cutoff (0 final → tunda PENDING +
  log `NO_BASELINE`) → `evaluateLicense` atas seluruh set RESOLVED → event
  dulu, lalu License → satu baris log per resolusi. Fail-closed: throw dari
  `evaluateLicense` menulis TIDAK ADA baris License dan mengembalikan
  `{error}`; forecast tetap RESOLVED dan sembuh sendiri di resolusi berikut.
- Adapter JQL: `POST /rest/api/3/search/jql` (bentuk respons dipersempit).
- `actionLicense` membaca License tersimpan: tanpa baris → SHADOW, n 0,
  pesan jujur; ada baris → level + evidence (n/nLive/hitRate/wilsonLow/
  naiveHit/bss) + `licenseStatus` + `updatedAt` di pesan.
- `runSweep`: void PENDING lebih tua dari 90 hari (`TTL_EXPIRED`) SEBELUM
  retry; retry tiap issue PENDING berbeda sekali.
- **Review adversarial Lebrel atas trigger flow** (~5.650 in / ~2.192 out
  token, **~$0,0048**): APPROVE-WITH-FIXES. 3 diperbaiki (F1/F2/F3 →
  T-28/T-29/T-39: default `toResolved` konservatif, defer bila field estimasi
  belum dikonfigurasi, escaping JQL); 5 ditolak setelah dicek sebagai benign.
  CI 167/167 setelah perbaikan.
- **Deviasi tercatat (T-49):** pola fixtureA + satu hit biasa GAGAL BSS
  sebesar −0,0004, jadi T-49 memakai pola fixtureB (18 hit conf 0.95 /
  2 miss conf 0.5) + satu hit live 0.85 → SHADOW → ASSISTED, n 21.

### Wave 3 — Backtest (T-57–T-60, 172 tes)

- `runBacktest`: replay issue Done dalam urutan resolved lewat `snapshot`
  P1; cutoff = waktu estimasi pertama diset (atau created + 1 menit); kNN
  atas issue yang resolved sebelum cutoff; baseline naive = median 50 final
  tertutup terakhir sebelum cutoff; baris disimpan sebagai
  `mode: 'backtest'`, `visibility: 'HIDDEN'`, `status: 'RESOLVED'`.
  Manual/admin-triggered SAJA — tidak jalan saat install maupun dari sweep.
- Datasource: `types.ts`, `jiraSource.ts` (live site via `searchIssuesJql` +
  `getIssue` + `getChangelog`; bentuk tidak cocok → fail-closed),
  `fixtureSource.ts` (tolak issue tanpa marker SAMPLE).
- Fixture `fixtures/sample-project/`: 9 tiket SAMPLE **ditulis tangan**
  (bukan Lebrel, deterministik, $0), lengkap dengan README yang menyatakan
  data sintetis.
- T-57 membuktikan disiplin leakage dua kali (snapshot mengembalikan edit
  deskripsi + komentar pasca-cutoff; prediksi dari field CURRENT akan
  berbeda — tes akan menangkap kebocoran). T-58 mematok replay goldens
  (8 replayed, 1 skipped — SAMPLE-1, belum ada histori). T-59: baris
  backtest tidak pernah menaikkan `nLive` — 20 baris backtest →
  SHADOW → ASSISTED, dan tetap ASSISTED (AUTONOMOUS tidak tercapai dari
  backtest saja). T-60 mematok gerbang SAMPLE.
- **Biaya Lebrel P2 total: ~$0,0048** (satu review trigger flow; Wave 1 dan
  Wave 3 $0). Total Lebrel EARNED sejauh ini: P1 $0,0085 + R-P1-1 $0,0055 +
  P2 $0,0048 = **~$0,0188**.

---

## 4. Riwayat deploy (development)

| Versi | Isi | Commit |
|---|---|---|
| v2.3.0 | R-P1-1 (1 Des 20:52, lint bersih) | — |
| v2.4.0 | Rename entitas KVS `licenseEvent`/`gateDecision` → `license-event`/`gate-decision` | `0c24632` |
| v2.5.0 | Smoke baru `check=license` (baca License row + `hasLastDemotionAt`/`lastDemotionAtIsNull`) | `18c5858` |
| v2.6.0 | Perbaikan bug live #1 (deps guard) | `e7c3cd3` |
| v2.7.0 | Perbaikan bug live #2 (kunci Done lowercase) | `9e65884` |
| v2.8.0 | Perbaikan bug live #3 (P0 row + `naiveHitRate` NaN) + T-66–T-68 | `2e6366e` |

**Blocker deploy v2.4.0:** `forge deploy` pertama GAGAL di lint —
`MANIFEST_INVALID_RULE` (nama manifest harus lowercase). Dibiseksi empiris
(5 kali lint): dua entitas yang gagal adalah persis dua entitas camelCase
(`licenseEvent`, `gateDecision`); entitas lowercase (`license`, `contract`,
`forecast`, `smoke`) lolos. Perbaikan: hanya string NAMA entitas yang
diubah (manifest + `kvsLicenseStore.ts` + fake tes + `p2-plan.md`); tipe
domain (`LicenseEvent`, `GateDecision`) tetap camelCase. Tidak ada baris
di bawah nama lama (belum pernah di-deploy), jadi tidak perlu migrasi.

**Catatan jujur:** commit `check=license` pertama kali di-commit dengan
error TypeScript (TS2352) karena CI dirangkai dengan `;` — error ketahuan
dari output CI, diperbaiki, CI diulang hijau, dan commit lokal yang
**belum pernah di-push** di-amend. Tidak ada riwayat publik yang ditulis ulang.

---

## 5. Verifikasi live S1–S7

Semua dijalankan di development, site demo `one-atlas-gyfi`
(aceharival) kecuali S7 (site `one-atlas-fytu`, achrival007).
App: `ari:cloud:ecosystem::app/7483259f-da0c-424c-a346-e02e2595d902`.

### S1 — PASS (Rovo chat + Confirm, site 1)

Issue baru **TD-3** "Test forecast S1 live" (proyek Tally Dev, estimasi
KOSONG) → Rovo "EARNED Estimator" → usul **5 poin, confidence 0.75** →
"Confirm selected" diklik → agen menjawab estimasi tercatat, lisensi SHADOW.
Bukti log Forge (14:45:39Z):

```
actionPropose recorded fc_earned-estimator_TD-3_1796136339251 points=5 confidence=0.75 contract=9eedcc70c93f
```

### S2 — PASS (changelog)

Smoke write 8 ke TD-1 → changelog mendapat entri
`{field: "Story point estimate", from: "5", to: "8", author: "earned"}`.
Bentuk `getChangelog` terverifikasi live. TD-1 dikembalikan ke 5 sesudahnya.
(Menulis nilai yang sama, 5, tidak membuat entri changelog — sesuai harapan.)

### S3 — PASS (tulis via asApp)

Smoke `write` TD-1 points=5 →
`{"confirmed":5,"changeAuthor":"earned","fieldId":"customfield_10016"}`.

### S5 — PASS (kinerja KVS)

10× `kvs-write rows=100`; `kvs-query` → 100 baris (limit), **65 ms**;
`kvs-count` → **1.000 baris, 532 ms**. (P0: 47 ms / 549 ms.)

### S7 — PASS (isolasi tenant, site 2)

Issue baru **CLSD-7** "Test forecast S7 (second check)" di site 2
(achrival007, jendela browser terpisah) → usul **5 poin, confidence 0.70**
→ Confirm → agen melaporkan lisensi **SHADOW (0/20 estimasi ternilai)** —
tidak melihat satu pun forecast site 1. Bukti log Forge (14:46:50Z):

```
actionPropose recorded fc_earned-estimator_CLSD-7_1796136410159 points=5 confidence=0.7
```

Isolasi tenant TERBUKTI.

### S4 — PASS (trigger → resolusi → License)

Lihat §7 (T-20-real): TD-4 dibuat → estimasi Rovo → Confirm → tulis 3 →
Done → trigger menandai + resolusi jalan → License row tertulis. Marker
trigger TD-4 tercatat (`trigger-markers`, 15:15:22Z, itemCount 1).

### Catatan jujur (S1/S7)

- **Rationale kedua estimasi sama-sama menyebut "CI/CD pipeline"** padahal
  issue tes kosong — tampak generik, bukan berdasar isi issue. Ini catatan
  atas kualitas usulan Rovo, bukan atas loop EARNED.
- **Dashboard site 2 masih skeleton P0** (tidak ada counter forecast —
  angka 0/20 berasal dari agen Rovo, bukan dari UI).
- Tidak ada field Story points di form create issue proyek CLSD (site 2).

---

## 6. Tiga bug live (ditemukan saat verifikasi S4)

Ketiga bug punya pola masking yang sama: **fake tes memakai nilai yang
tidak sama dengan data live**, sehingga jalur yang rusak lolos CI.
Masing-masing tes baru diverifikasi FAIL sebelum perbaikan (`git stash`)
dan PASS sesudahnya.

### Bug #1 — Trigger deps guard (`getIssue` undefined)

- **Gejala (live, 14:47:10Z):**
  `resolveDoneIssue TD-3: cannot read issue: Cannot read properties of undefined (reading 'getIssue')`.
  Trigger jalan (marker tertulis), resolusi error, **tidak ada License row**.
- **Akar masalah:** Forge memanggil trigger handler sebagai
  `handler(event, context)`, sehingga `onIssueUpdated(event, deps = liveDeps())`
  menerima objek context Forge sebagai `deps` — default tidak pernah jalan
  (context terdefinisi), `deps.jira` undefined, dan resolusi pertama yang
  nyata melempar. Tidak terlihat sebelumnya: trigger P0 tidak pernah
  menyentuh `deps` (marker saja), dan semua tes lokal memakai fake deps
  eksplisit — jalur default tidak pernah dieksekusi. `sweep()` TIDAK
  terpengaruh (memanggil `liveDeps()` langsung, tanpa argumen).
- **Perbaikan** (`src/handlers/trigger.ts`, commit `e7c3cd3`): `effectiveDeps(deps?)`
  yang diekspor — menghormati argumen kedua hanya bila benar-benar membawa
  klien Jira (`typeof deps.jira?.getIssue === 'function'`); selain itu
  (undefined, `{}`, context Forge) fallback ke `liveDeps()`.
- **Tes T-61–T-63:** T-61 menghormati fake deps eksplisit; T-62 fallback
  untuk undefined / `{}` / objek berbentuk context Forge /
  `{jira: undefined}`; T-63 mereproduksi bentuk panggilan live (context
  Forge sebagai argumen ke-2) terhadap mock klien live dan menegaskan
  pembacaan dicoba. Diskriminasi: dengan perbaikan di-stash, T-63 GAGAL
  (dan T-61/T-62 gagal karena export hilang).
- **Deploy:** v2.6.0. CI 175/175.

### Bug #2 — Kunci statusCategory lowercase (`'done'`, bukan `'Done'`)

- **Gejala (live, setelah deploy v2.6.0):** TD-2 ditulis estimasi 3 dan
  dipindah To Do → Done (14:57:15Z, marker tertulis) — tetapi TIDAK ADA
  baris `resolveDoneIssue TD-2` di `forge logs` sama sekali, dan
  `check=license` tetap `{found: false}`. Tanpa error, tanpa resolusi:
  early return yang diam-diam.
- **Akar masalah:** `resolve.ts` membandingkan kunci statusCategory
  dengan `'Done'` (nama TAMPILAN). API Jira mengembalikan kunci huruf
  kecil — dibuktikan output smoke `transitions` live untuk TD-2
  (`toCategory: "new" / "indeterminate" / "done"`) dan oleh smoke `done`
  sendiri yang cocok dengan `=== 'done'` dan jalan. Pengecekan tidak
  pernah bisa cocok dengan data live. Fake tes memakai nama tampilan
  ('Done', 'In Progress') sebagai kunci — pola masking yang sama seperti
  bug #1. (JQL `statusCategory = Done` BENAR — JQL memakai nama kategori;
  hanya perbandingan kunci respons REST yang salah.)
- **Perbaikan** (`src/handlers/resolve.ts`, commit `9e65884`):
  `statusCategoryOf` kini me-lowercase kunci di boundary (dengan komentar
  yang menamai jebakan ini) dan perbandingan memakai `'done'`.
- **Tes T-64–T-65:** T-64 memakai kunci lowercase asli `'done'` dan
  resolve (FAIL terhadap perbandingan lama); T-65 mematok
  `'indeterminate'` (kunci asli In Progress) sebagai tidak resolve.
- **Smoke baru** (harness P0-only): `check=transition&issueKey=X&to=<nama
  status atau kunci kategori>` — memindah issue ke status apa pun.
- **Deploy:** v2.7.0. CI 177/177.

### Bug #3 — Baris P0 resolved-but-uncounted + `naiveHitRate` NaN

- **Gejala (live, setelah deploy v2.7.0):** transisi TD-2 To Do → Done
  (15:01:13Z) menjalankan resolusi kali ini — tetapi gagal di tulis License:
  `onIssueUpdated TD-2: resolution failed: Value for attribute "naiveHit" cannot be null`.
  `check=license` tetap `{found: false}`.
- **Akar masalah (dua cacat, satu kegagalan live):**
  (a) Baris forecast TD-2 ditulis oleh `actionPropose` P0, yang tidak
  memberi cap `mode` maupun `visibility` (baru sejak P2 Wave 1, commit
  `553a96a`). Loop resolve memakai default visibility `'HIDDEN'` dan
  me-resolve baris itu — tetapi `toResolved` memakai default `'VISIBLE'`,
  mengeluarkannya dari evidence. Baris yang sama resolved-tetapi-tidak-
  dihitung, nTotal menjadi 0. (b) `computeEvidence` menghitung
  `naiveHitRate` sebagai pembagian TANPA penjaga (`hits / nTotal`) —
  satu-satunya rate tanpa penjaga di fungsi itu. 0/0 = NaN, NaN lolos
  `?? undefined` di `nextLicense`, terserialisasi jadi null di Forge KVS,
  dan KVS menolak seluruh tulis License. Default BLOCKER-2 dari review
  Lebrel (`'VISIBLE'` untuk visibility yang hilang) bertumpu pada asumsi
  field yang hilang "tidak tercapai lewat writer saat ini" — salah untuk
  baris P0 (dibuktikan riwayat git: baseline P0 `22ad425` tidak memberi
  cap kedua field itu).
- **Perbaikan:** `toResolved` kini memakai default visibility hilang =
  `'HIDDEN'` (cocok dengan loop resolve dan fakta bahwa setiap forecast
  P0 adalah forecast SHADOW live Rovo); mode hilang tetap `'backtest'`
  (konservatif — baris P0 dihitung ke n tetapi tidak pernah ke nLive,
  jadi tidak bisa promosi ke AUTONOMOUS tanpa evidence live-mode
  eksplisit). `naiveHitRate` kini `nTotal > 0 ? hits / nTotal : null` —
  set evidence kosong menghasilkan null (dihilangkan dari License),
  bukan NaN.
- **Tes T-66–T-68:** T-66 menguji `computeEvidence` pada set terhitung
  kosong (rate null, tidak pernah NaN); T-67 adalah regresi bentuk-live
  penuh (baris P0 resolve DAN terhitung: n=1, nLive=0, naiveHit=1,
  'need 19 more'); T-68 mematok naiveHit=0 sebagai angka nyata saat
  baseline naive meleset (`isHit` membandingkan JARAK INDEKS skala
  Fibonacci, toleransi 1 langkah — naive 1 vs final 5 berjarak 3 langkah,
  miss; naive 3 vs final 5 akan adjacent, hit — draf pertama T-68 salah
  nilai ini dan diperbaiki sebelum commit). Ketiganya FAIL pre-fix
  (via `git stash`) dan PASS post-fix.
- **Catatan:** percobaan v2.7.0 yang gagal TETAP menulis satu baris
  LicenseEvent (urutan event-dulu) dengan evidence n=0 sebelum tulis
  License gagal. Baris itu tetap di histori (append-only, tidak berbahaya);
  resolusi sukses berikutnya menulis event kedua yang benar.
- **Deploy:** v2.8.0. CI 180/180.

---

## 7. T-20-real — HIJAU

### Kriteria

Setelah SATU perubahan lisensi nyata lewat trigger, baca License row:
`lastDemotionAt` harus ABSENT (bukan null), `reason` punya backing
LicenseEvent, dan baris berisi angka evidence nyata (n, nLive, hitRate,
wilsonLow, naiveHit, bss).

### Bukti (TD-4, 1 Des 22:15–22:16 WIB)

1. Issue baru **TD-4** "Test forecast S4 retest live" (estimasi kosong).
2. Rovo EARNED Estimator usul **3 poin, confidence 0.65** → Confirm diklik.
   Log Forge (15:14:14Z):
   `actionPropose recorded fc_earned-estimator_TD-4_1796138054698 points=3 confidence=0.65 contract=9eedcc70c93f`
3. Smoke `write` TD-4 points=3 → `{"confirmed":3,"changeAuthor":"earned"}`.
4. Smoke `done` TD-4 → `{"transitionedVia":"Done","to":"Done"}`.
5. Log Forge (15:15:29Z):
   `resolveDoneIssue TD-4: resolved 1 forecast(s), license SHADOW -> SHADOW (need 18 more)`
6. Smoke `check=license&agent=earned-estimator` (diverifikasi ulang via
   curl sesaat sebelum laporan ini ditulis):

```json
{"ok":true,"found":true,
 "row":{"agentId":"earned-estimator","brier":0.0925,
  "categoryId":"story_point_estimation","hitRate":1,"level":"SHADOW",
  "n":2,"nLive":1,"naiveHit":1,"reason":"need 18 more",
  "updatedAt":"2026-12-01T15:15:28.691Z","wilsonLow":0.42647560559535996},
 "hasLastDemotionAt":false,"lastDemotionAtIsNull":false,"hasReason":true}
```

**T-20-real HIJAU.** License row ADA; `hasLastDemotionAt: false` DAN
`lastDemotionAtIsNull: false` — `lastDemotionAt` ABSENT, bukan null.
n=2 (TD-2 + TD-4), nLive=1 (hanya TD-4 mode live; TD-2 baris P0 tanpa
mode dihitung ke n, bukan ke nLive — sesuai perbaikan bug #3),
naiveHit=1, reason `'need 18 more'` (sesuai prediksi sebelum re-test).

### Yang terjadi pada issue tes sebelumnya (untuk kejelasan)

- **TD-3:** forecast VOID oleh sweep per jam sebagai `NO_FINAL_VALUE`
  (`resolveDoneIssue TD-3: no final value — voided 1 forecast(s)`,
  15:03:22Z) — perilaku BENAR per T-42 untuk issue Done tanpa estimasi.
  VOID bersifat terminal, tidak bisa di-score ulang.
- **TD-2:** forecast RESOLVED (naivePoints 5) tetapi tulis License-nya
  mati sebelum perbaikan bug #3 — itulah mengapa n=2 sekarang (TD-2
  terhitung sebagai evidence), bukan karena TD-2 punya License sendiri.

---

## 8. Keadaan saat ini (1 Des 22:16 WIB)

- **HEAD lokal:** `9af3ad1` — `p2: build log — v2.8.0 deployed; S4 re-test
  blocked (TD-3 voided by sweep, no PENDING rows); next step = browser task
  for fresh issue + Rovo estimate — docs only`. Tree bersih. Total 57 commit.
- **Remote GitHub:** masih `88311fb` (P2 + perbaikan bug live BELUM push).
- **Deploy:** v2.8.0 di development. **Freeze tidak tersentuh**
  (diff `f49efa7..HEAD -- docs/p0-freeze.md` kosong).
- **CI:** 180/180 tes, 11 file (`npm run ci` hijau).
- **Token API Atlassian aceharival** ("muse-forge-2026-12-01") berlaku
  s.d. **8 Des 2026**. Login Forge CLI saat ini: aceharival.
- **Rovo overage mulai 3 Des** ($0,01/kredit) — tes chat diminimalkan
  (re-test T-20-real hanya memakai 1 chat Rovo; demo AUTONOMOUS nanti
  lewat jalur trigger, bukan chat).
- **JQL/changelog vs site asli:** TER VERIFIKASI live (S2 + resolusi TD-2/TD-4
  memakai `searchIssuesJql` dan `getIssue` sungguhan). Bentuk respons JQL
  yang tadinya UNVERIFIED di rencana kini terbukti oleh resolusi yang jalan.
- **Biaya Lebrel EARNED total:** ~$0,0188 (P1 $0,0085 + R-P1-1 $0,0055 +
  P2 $0,0048). Kredit trial $100 hangus 3 Des 22:00 WIB (hard stop semua
  panggilan Lebrel).

---

## 9. Yang belum / langkah berikut

### Keputusan Owner (ditunggu)

1. **R-P1-1: merged atau tetap HOLD?** Rekomendasi koordinator sejak awal:
   HOLD klaim merged sampai T-20 hijau. T-20 kini hijau — keputusan ada di
   Owner.
2. **Push commit P2 ke GitHub?** Remote masih `88311fb`; lokal `9af3ad1`
   berisi P2 + 3 perbaikan bug live + laporan ini. Push via web UI (jalur
   push API masih 403 — GitHub App belum mencakup repo; Tuan sudah
   mengizinkan repo 2×, penyebab 403 belum ketemu).

### P3 — Dashboard (brief §4, belum dimulai)

Tab Licenses, Backtest, Approvals, Reality Check (Spearman, baca
`policy.reality.enabled`). Tampilkan Wilson, Brier, BSS, ECE, hit rate vs
naive, alasan lisensi (termasuk COOLDOWN_14D). `build-ui.mjs` harus
benar-benar build (F8). Screenshot untuk video.

### P4 — Jalur tulis ASSISTED / AUTONOMOUS (brief §5, belum dimulai)

ASSISTED: tulis hanya setelah klik "Confirm selected". AUTONOMOUS: tulis
lewat `asApp()` hanya jika gate lolos; keputusan gate dicatat dengan
`reasons[]`. Demo AUTONOMOUS lewat jalur trigger (bukan chat Rovo).
Tes: agent yang overclaim ditahan gate; agent yang baru didemosi tidak
bisa naik lagi sebelum 14 hari.

### P5 — Submission (brief §6, belum dimulai)

Hapus webtrigger `smoke` + handler + variabel `SMOKE_TOKEN`, rotasi token,
pastikan `check-manifest` hijau. Metadata `app.rovo` harus ada. `rovo:mcp`
dipertahankan HANYA jika S6 lolos (satu percobaan MCP Inspector sebelum
cut-line day-5; kalau gagal → hapus modul + klaim bonus MCP). README,
teks Devpost, skrip video demo (≤3 menit), screenshot. Draf teks Devpost
boleh dari Lebrel, tetapi setiap klaim harus cocok dengan bukti di repo.

### Jadwal (brief §7)

Target submit **22 Des siang WIB**; deadline Codegeist **23 Des 03:00 WIB**
(22 Des 12:00 PT). Urutan potong bila jadwal geser >1 hari: MCP →
Reality Check tab → Backtest tab. **Jangan pernah potong** Licenses + gate
+ shadow loop.

### Pekerjaan tertunda lainnya

- **Catatan perubahan freeze §8 gabungan (v3)** untuk seluruh permukaan
  baru P2 — masih deferred, pekerjaan Owner lewat prosedur §8.
- **S6 (bonus MCP):** CUT sejak 30 Nov (penukaran kode OAuth gagal 3×
  `authorization_code is invalid`). Satu percobaan MCP Inspector sebelum
  cut-line day-5; jangan minta consent ke-4 tanpa persetujuan eksplisit Tuan.

---

## 10. Lampiran

### File kunci

- `docs/p0-freeze.md` (v2, tidak tersentuh) — permukaan beku + prosedur §8
- `docs/p1-r-p1-1-proposal.md` + `docs/p1-r-p1-1-implementation-review.md` — R-P1-1
- `docs/p2-plan.md` — rencana P2 (§1–§6; §6 = P3/P4/P5, di luar scope P2)
- `docs/p2-build-log.md` — log build append-only (keputusan D-P2-1–D-P2-7,
  hasil Wave 1–3, review Lebrel, blocker deploy, 3 bug live, re-test)
- `docs/p2-trigger-flow-review.md` — review adversarial Lebrel atas trigger flow
- `docs/p2-live-verification-report.md` — laporan ini
- `src/handlers/trigger.ts`, `src/handlers/resolve.ts`,
  `src/core/licensing/evaluate.ts`, `src/adapters/storage/kvsLicenseStore.ts`,
  `src/adapters/storage/ledger.ts`, `src/adapters/jira/jql.ts`,
  `src/core/backtest/runner.ts`, `src/adapters/datasource/`
- `tests/p2-ledger.test.ts`, `tests/p2-trigger.test.ts`,
  `tests/licensing.test.ts`, `tests/license-writer.test.ts`

### Perintah verifikasi (tanpa token)

```bash
cd ~/workspace/earned
git log --oneline -20            # riwayat commit; HEAD 9af3ad1
git status --short              # harus kosong (tree bersih)
git diff f49efa7..HEAD -- docs/p0-freeze.md   # harus kosong (freeze utuh)
npm run ci                      # harus exit 0: 180/180 tes, 11 file
```

```bash
export PATH=/home/hatch/.npm-global/bin:$PATH
export XDG_CONFIG_HOME=/tmp/forge-config
forge logs --environment development | grep -E "actionPropose recorded|resolveDoneIssue"
```

Smoke (token dibaca transient lewat `forge variables list --environment
development`, TIDAK pernah dicatat):

```
https://be940a89-1914-4af5-a4ef-de5520c14782.webtrigger.atlassian.app/public/WYoduShbpFMEUj7hDb4t3ob3Dpw?check=license&agent=earned-estimator&token=<SMOKE_TOKEN>
https://be940a89-1914-4af5-a4ef-de5520c14782.webtrigger.atlassian.app/public/WYoduShbpFMEUj7hDb4t3ob3Dpw?check=trigger-markers&token=<SMOKE_TOKEN>
```

### Daftar UNVERIFIED

Tidak ada item UNVERIFIED yang tersisa untuk P2 / T-20-real. Semua klaim
PASS di laporan ini punya bukti (log Forge, output smoke, atau CI) yang
disebutkan di bagiannya masing-masing. Yang masih UNVERIFIED adalah
pekerjaan P3/P4/P5 (belum dimulai) dan percobaan MCP Inspector (S6).
