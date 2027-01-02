export interface ChangelogEntry {
  version: string
  title: string
  items: string[]
}

export const FULL_CHANGELOG: ChangelogEntry[] = [
  {
    version: "1.1.18",
    title: "Lightweight 1800px Canvas Proxy, 2-Row Edge Toolbar & Poly Undo/Redo",
    items: [
      "Menambahkan proxy preview kanvas ringan maks. 1800px WebP (usePreviewImageSrc) dengan deduplikasi in-flight serta menurunkan batas cache decode gambar ke 2-3 slot agar RAM/VRAM GPU di PC low-end (8-12GB) tidak penuh dan background tidak terpotong 1/4 saat Result/Compare (Save & PSD tetap resolusi penuh).",
      "Merapikan toolbar Edge Eraser menjadi 2 baris yang konsisten di semua mode (Erase, Blend, Restore, Clone, Lasso, Pan) serta menambahkan slider Flow (default 0%) dan Feather (0-100%) pada Erase, Restore, dan Blend.",
      "Memperbaiki Undo/Redo pada Lasso & Poly: Undo setelah Erase In/Out atau Restore In/Out mengembalikan garis seleksi aktif tanpa menggambar ulang, serta Poly mendukung Undo/Redo titik demi titik baik saat menggambar maupun setelah seleksi tertutup.",
      "Menghighlight kartu Target Layer (Select first) di Region Edit, melabeli target Original dengan benar saat di tab Original, menyembunyikan tombol Region di tab Original setelah hasil generate tersedia, serta menutup Region Edit otomatis saat berpindah tab.",
    ],
  },
  {
    version: "1.1.17",
    title: "40-Photo Queue, Updater Safety, SAM2 Cache Fix & Move/PSD Polish",
    items: [
      "Menaikkan batas daftar foto (Photos) dari 20 menjadi 40 foto.",
      "Memperbaiki updater Rust (updater.rs) agar download installer yang terputus/parsial langsung dibatalkan dan dihapus (tidak dianggap 100% selesai), serta membersihkan path unduhan lama saat cek versi baru.",
      "Memperbaiki collision imageKey pada SAM 2.1 Smart Select untuk gambar base64 dengan panjang yang sama agar embedding tidak tertukar antar foto.",
      "Memperbaiki kecepatan drag Move tool saat zoom > 100% agar tetap 1:1 mengikuti kursor, serta memperbaiki padding feather MaskRegion pada Lasso Auto Restore In agar tidak terpotong kotak.",
      "Memperbaiki ekspor PSD pada mode Cropping only agar layer Original otomatis tersembunyi (menjaga latar transparan) dan menyamakan formula warna Warmth pada Extra Layer dengan preview kanvas.",
    ],
  },
  {
    version: "1.1.16",
    title: "Remote GitHub Release Notes in Pre-Update Changelog",
    items: [
      "Menambahkan field releaseNotes pada UpdaterState di Rust (updater.rs) yang membaca body catatan rilis langsung dari GitHub Releases API.",
      "Memperbarui ChangelogButton agar selalu menampilkan versi terbaru beserta catatan rilisnya sebelum menekan tombol Update (aktif untuk update berikutnya mulai v1.1.16+).",
    ],
  },
  {
    version: "1.1.15",
    title: "Lightweight Native-Resolution Background Layer (12GB RAM Safe)",
    items: [
      "Mengoptimalkan penyimpanan backgroundLayerSrc di color-harmonize agar tetap berada di resolusi native AI (maks. 1536px saat AI Enhance OFF, tetap 4K saat AI Enhance ON) dan tidak lagi di-upscale kosong ke 25MP.",
      "Mengurangi penggunaan RAM/VRAM GPU hingga 7x-16x pada laptop RAM 12GB / GPU terintegrasi agar background di mode Result dan Compare selalu ter-render penuh tanpa terpotong hitam.",
    ],
  },
  {
    version: "1.1.14",
    title: "Asset Layer Cutout, Linked Shadow, Restore In/Out & 12-Step Undo",
    items: [
      "Menambahkan opsi Make as asset layer (cutout) di dalam kartu Generative Fill untuk mengekstrak objek baru menjadi Extra Layer terpisah agar bebas digeser & di-scale.",
      "Menambahkan tombol Add Shadow / Update Shadow pada Extra Layer dan pada panel Subject (khusus mode Cropping only) dengan tampilan percabangan (↳) di panel Layers serta sinkronisasi geser/scale otomatis tanpa rounding drift.",
      "Memperbaiki gradien cast shadow (menghilangkan garis potong kotak di bawah objek) dan memperluas contact shadow untuk aset kecil, serta mencegah background berubah hitam (JPEG bake) saat Auto Match Shadow di mode Cropping only.",
      "Menambahkan tombol Revert di sebelah Moving untuk membatalkan geseran ke posisi persis sebelum Move aktif, memperluas Undo/Redo menjadi 12 langkah (termasuk geser Move, slider, Reset, dan tambah/hapus layer), serta menjaga editan manual shadow saat klik Reset.",
      "Menambahkan tombol Restore In dan Restore Out pada Lasso (Auto/Free/Poly) di Edge Eraser serta memperbaiki rumus alpha feather (lighter) agar tidak meninggalkan garis tipis 1px di sepanjang seleksi poligon.",
      "Merapikan panel Layers saat generate tanpa Preserve Original Subject dengan menyembunyikan baris Subject/Background pasif dan menambahkan tombol Split Subject & Background beserta konfirmasi sebelum memotong.",
      "Memperbaiki ekspor PSD agar tetap menyertakan Original, Subject, Shadow, Result, dan seluruh Extra Layers pada mode Cropping only maupun generate tanpa Preserve Original Subject.",
      "Membersihkan arsitektur ke native Tauri murni dengan menghapus fallback browser WASM (sam.worker.ts & 26.8 MB ort-wasm), serta mempercepat decode bitmap shadow (resizeWidth 640px/320px).",
    ],
  },
  {
    version: "1.1.13",
    title: "Per-Layer Region Edit & Tauri Remote Changelog",
    items: [
      "Menambahkan pemilih Target Layer di panel Region Edit agar Remove Object, Repair Area, dan Generative Fill bisa menargetkan Background, Subject, Shadow, maupun Extra Layer secara spesifik.",
      "Otomatis memilih Target Layer sesuai layer yang sedang aktif di panel Layers dan menyusun ulang komposit tanpa merusak layer lain.",
      "Menghubungkan tombol Changelog (?) ke updater_get_state Tauri agar catatan rilis versi baru dari GitHub tampil otomatis sebelum menekan tombol Update (aktif mulai build berikutnya).",
    ],
  },
  {
    version: "1.1.12",
    title: "withoutBG Cutout, 4K Color Guided Filter, Move Tool & Lasso Upgrades",
    items: [
      "Mengganti mesin cutout ke withoutbg-open-weights (Depth Anything V2 + DINOv3) agar pemisahan subjek di area gelap/low-contrast lebih akurat, dipadukan dengan 2x Subsampled 4K Color (RGB) Guided Filter dan 2px inward choke di Rust.",
      "Menambahkan tombol Move ala Photoshop (drag langsung dengan mouse di kanvas atau geser presisi dengan tombol panah keyboard, Shift+Panah untuk geser cepat) dengan jangkauan bebas hingga ±150% sampai keluar kanvas.",
      "Menambahkan panel Position (Move + slider ±150%) pada Background layer serta mengaktifkan tombol Reset saat posisi Subject atau Background digeser.",
      "Menghapus dropdown Position pada Extra Layer agar urutan tumpukan layer cukup diatur lewat drag-and-drop di panel Layers.",
      "Menambahkan opsi Lasso Erase In (hapus dalam seleksi) dan Erase Out (hapus luar seleksi, sisakan objek di dalam), serta menipiskan garis Lasso menjadi 1px semi-transparan di semua level zoom.",
      "Memperbaiki mode Cropping only: mengaktifkan ikon mata (toggle tampil/sembunyi) pada Subject, memperbaiki urutan zIndex Subject terhadap Extra Layer, menyembunyikan baris Background yang tidak dipakai, serta mendukung Clean Layer Edge & Apply untuk Extra Layer.",
      "Menampilkan layer Original di paling bawah panel Layers (sesuai urutan export PSD) dengan tombol mata untuk mengintip foto asli.",
      "Memperbaiki Subject Restore agar mencocokkan skala 0.55x-1.35x dan geser ±25% tanpa bayangan ganda, serta menyimpan backup Shadow Restore secara permanen ke IndexedDB agar tetap bisa di-Restore setelah Apply maupun tutup aplikasi.",
      "Menambahkan proteksi coretan Edge Eraser: jika masih ada coretan Subject/Shadow/Lasso yang belum di-Apply, klik ke Background/Original/All/Extra lain akan ditahan dengan toast konfirmasi dan drag-drop layer dikunci sementara.",
      "Memperbaiki error OffscreenCanvas (no rendering context) saat subjek terhapus habis pada proses Lasso/Poly, serta memperbarui installer GitHub Actions untuk mengunduh model withoutBG dan membersihkan warning compiler Rust.",
    ],
  },
  {
    version: "1.1.11",
    title: "Crisper Cutout Edges (Zero Feather Halo) & Re-crop Button",
    items: [
      "Memperketat Fast Guided Filter (radius 1-2px, eps 0.0008) dan threshold alpha (28-238 di Rust, 16-244 di UI) agar tepi subjek tegas tanpa sisa feather halo putih.",
      "Menambahkan tombol Re-crop di tab Adjust -> Subject untuk crop ulang subjek in-place (Rp 0 tanpa generate ulang background & shadow).",
    ],
  },
  {
    version: "1.1.10",
    title: "Realtime Zero-Lag Shadow Restore (RAF + Uint32Array)",
    items: [
      "Mengoptimalkan Restore pada layer Shadow dengan requestAnimationFrame coalescing dan salinan piksel Uint32Array single-pass agar tampil realtime 60fps tanpa efek gelap, tanpa cincin donat, dan tetap ringan di PC/laptop low-end.",
    ],
  },
  {
    version: "1.1.9",
    title: "Exact Shadow Restore & GPU-Safe Non-Clipped Capsule Brush",
    items: [
      "Memperbaiki Restore pada layer Shadow agar mengembalikan piksel bayangan aktif 1:1 tanpa penumpukan alpha hitam maupun ketidakcocokan bayangan lama.",
      "Mengganti metode Restore menjadi mask kapsul tanpa ctx.clip() agar bebas garis cincin/artefak pada GPU laptop terintegrasi.",
    ],
  },
  {
    version: "1.1.8",
    title: "1:1 Shadow/Extra Layer Alignment in Edge Eraser",
    items: [
      "Menambahkan transformasi koordinat SVG Lasso / Marching Ants agar tetap pas 1:1 dengan offset & scale layer Shadow, Extra Layer, dan Subject.",
      "Menghilangkan patah-patah saat menggeser slider geometri Shadow & Extra Layer di mode Edge Eraser dengan realtime RAF coalescing.",
    ],
  },
  {
    version: "1.1.7",
    title: "Unified SAM 2.1 Region/Lasso & Live Edge Eraser Sliders",
    items: [
      "Menyatukan Region Smart Select (point & box) dan Lasso -> Auto ke satu jalur bersih SAM 2.1 Hiera Tiny (Rust) tanpa duplikasi kode.",
      "Memperbaiki semua slider Shadow & Extra Layer agar tetap live dan mulus (realtime RAF coalescing) saat Edge Eraser sedang aktif.",
    ],
  },
  {
    version: "1.1.6",
    title: "SAM 2.1 Hiera Tiny Object Selection (Native Rust Engine)",
    items: [
      "Menambahkan mesin SAM 2.1 Hiera Tiny (onnx-community/sam2.1-hiera-tiny-ONNX) langsung di Rust (ort multi-core) untuk Lasso -> Auto agar seleksi objek sepresisi Object Selection Tool Photoshop.",
      "Encoder SAM 2.1 berjalan 1x per foto lalu langsung di-unload dari RAM, dan seluruh cache SAM 2.1 dibersihkan otomatis saat keluar dari Edge Eraser.",
    ],
  },
  {
    version: "1.1.5",
    title: "Photoshop-Style Lasso Selection & Persistent API Key Storage",
    items: [
      "Menambahkan tool Lasso 1:1 ala Photoshop di Subject Edge Eraser (Auto Object, Freehand, Polygonal) lengkap dengan animasi Marching Ants, Feather (0-16px), Erase/Restore, dan Deselect (Ctrl+D/Esc).",
      "Menyimpan API key & endpoint secara permanen ke file AppData native (connection.json) via Rust agar tidak pernah hilang saat update versi atau ganti origin.",
    ],
  },
  {
    version: "1.1.4",
    title: "Drag-and-Drop Fixes, Attachment Preview & Extract to Prompt Cache",
    items: [
      "Memperbaiki drag-and-drop file dari Windows Explorer di Tauri v2 (dragDropEnabled: false) dan memperluas area drop ke seluruh sidebar kiri serta area Style / Attachment.",
      "Menambahkan preview thumbnail pada item Style Attachment serta command Rust proxy_openai_describe_style dengan persistent SHA/hash disk cache agar Extract to Prompt (Save Cost) berjalan instan dan gratis (Rp 0) untuk gambar yang sama.",
    ],
  },
  {
    version: "1.1.3",
    title: "Fast Guided Filter + Trimap Edge Refinement (1.5GB Peak Cutout)",
    items: [
      "Menambahkan Fast Guided Filter (O(W*H) multi-core Rust) dengan panduan RGB 4K asli + Trimap Edge Gate untuk menajamkan tepi rambut & pakaian dari mask BEN2 1024x1024.",
      "Meningkatkan Edge Color Decontamination adaptif resolusi (radius 3-6 px di 4K) agar bebas halo/spill tanpa menambah RAM berlebih.",
    ],
  },
  {
    version: "1.1.2",
    title: "Tauri v2 + Rust Native Rewrite (Super Lightweight Engine)",
    items: [
      "Migrasi penuh dari Electron + Next.js ke Tauri v2 + Vite + Rust Native Engine (RAM idle turun dari ~1.5 GB menjadi ~80-250 MB).",
      "BiRefNet 2048x2048 Cutout (ort DirectML + fallback CPU), Edge Decontamination & Reinhard Lab Harmonize (rayon multi-core SIMD), Upscaler sidecar, serta OpenAI HTTPS proxy berjalan langsung di Rust.",
      "Perbaikan in-place untuk layer visibility (mata) & slider Adjust/Shadow agar tidak menggeser/menghapus history hasil Generate lama.",
      "Menambahkan Check for Update native Tauri serta kompatibilitas latest.yml agar user v1.0.28 bisa langsung update via tombol Check for Update.",
    ],
  },
  {
    version: "1.0.28",
    title: "Strict ONNX & Electron RAM Cap (Fix 7GB Spike)",
    items: [
      "Menonaktifkan ONNX CPU memory arena retention dan mempercepat idle unload ke 10 detik (2 detik di RAM <= 5.5GB) untuk mencegah lonjakan native C++ RAM 2-4 GB.",
      "Membatasi Renderer V8 heap (--max-old-space-size=1024), menurunkan Server V8 heap cap, dan membatasi history foto per item ke 3 slot (.slice(-3)) untuk memangkas pemakaian Blob store hingga 40%.",
    ],
  },
  {
    version: "1.0.27",
    title: "Faster Upscale/Matching/Shadow & Smooth Multitasking",
    items: [
      "Upscale kini memakai output JPG (-f jpg) untuk mempercepat I/O & decode 3-5x, edgeLightWrap dipindah ke Web Worker bersama Lab transfer, dan resolusi kerja Shadow dipercepat (640px).",
      "Menurunkan OS process priority server AI & upscayl-bin ke BELOW_NORMAL agar multitasking (Chrome, Photoshop, dll) tetap mulus saat batch berjalan.",
    ],
  },
  {
    version: "1.0.26",
    title: "Off-Main-Thread Web Worker for 26MP Pixel Processing",
    items: [
      "Memindahkan olah piksel berat 26 MP (Edge Color Decontamination & Lab Tone Transfer) ke background Web Worker dengan Transferable ArrayBuffer (0% beban UI thread saat batch, auto-terminate setelah 30 detik idle).",
    ],
  },
  {
    version: "1.0.25",
    title: "Lightweight Generate Batch, Dirty-Checked Cache & GPU Bitmap Cap",
    items: [
      "Perbaikan bottleneck IndexedDB saat batch: writeCachedStudioResult kini hanya menulis ulang foto yang berubah (skip foto lain).",
      "Membatasi pre-decoded GPU/bitmap cache dari 24 menjadi 6 (2 di device RAM <= 4GB) untuk menghemat ~1.5-2 GB memori native saat Generate Batch.",
      "Mengganti encode base64 originalShadowRefSrc di batch dengan Blob ObjectURL + auto-revoke, mempercepat idle unload ONNX ke 15 detik pada RAM 8GB, serta menambah jeda 80ms antar foto batch agar UI tetap mulus.",
    ],
  },
  {
    version: "1.0.24",
    title: "Low-VRAM Upscaler Tile Auto-Fallback",
    items: [
      "Perbaikan AI Enhance Background (upscaler) agar otomatis turun ke tile 64 dan 32 saat VGA mengalami OOM/error Vulkan, serta langsung mulai dari tile 64 pada device RAM <= 4GB.",
    ],
  },
  {
    version: "1.0.23",
    title: "Clean System Monitor Badge",
    items: [
      "Merapikan pill & tooltip monitor sistem di header (menghilangkan teks AI Idle/Active dan Click to refresh agar tampilan lebih bersih).",
    ],
  },
  {
    version: "1.0.22",
    title: "Blob ObjectURL Heap Reduction, Graceful Stop & System Monitor",
    items: [
      "Mengurangi UI JS Heap hingga >90% (1464 MB -> ~132 MB) dengan menyimpan gambar history sebagai Blob ObjectURL & IndexedDB native Blob (tetap 100% kompatibel dengan kerjaan versi lama).",
      "Menambahkan tombol Stop saat Generate & Only Cropping (menyelesaikan 1 foto yang sedang berjalan agar credit tidak terbuang, lalu membatalkan sisa antrean).",
      "Perbaikan Undo/Redo kanvas tanpa remount/kedip (stabilized key, LRU pre-decode 24 slot, dan decoding=sync).",
      "Menambahkan monitor RAM, CPU %, App Memory, dan status AI di header, serta transfer binary FormData di /api/upscale dan pembersihan cache shadow.",
    ],
  },
  {
    version: "1.0.21",
    title: "Enterprise Memory, Electron V8 Cap & Lab LUT Optimization",
    items: [
      "3-tier adaptive RAM/CPU profile (4GB/8GB/16+GB) untuk Electron V8 heap, Chromium disk/media cache, ONNX thread/arena, dan client cutout cache.",
      "Mengganti 78 juta Math.cbrt() per foto 26MP dengan LAB_F_LUT + Uint32Array alpha skip + chunked async yield agar tone matching jauh lebih ringan & anti-freeze.",
      "Debounced IndexedDB cache (600ms), memoized ZoomableImage, header-only 64KB image dimension check, serta pembersihan OffscreenCanvas/PSD sequential & cloneStampCanvas.",
    ],
  },
  {
    version: "1.0.20",
    title: "Reliable Cutout Fallback & Low-End Laptop Optimization",
    items: [
      "Perbaikan cutout agar otomatis fallback & lock ke CPU jika DirectML menghasilkan NaN atau mask kosong (mencegah hasil tersimpan sebagai Draft tanpa subject).",
      "Optimasi memori & CPU pada laptop low-end (enableCpuMemArena, batas max 4 thread untuk RAM <=10GB, auto-release buffer idle 60 detik, dan optimasi Uint32Array + async yield di decontaminateEdges).",
    ],
  },
  {
    version: "1.0.19",
    title: "Non-Destructive Adjust, Highlights Slider & Edge Eraser UX",
    items: [
      "Menambahkan slider Highlights (-100%..+100%) real-time di All, Subject, Background, dan Extra Layers (preview GPU SVG + auto-bake saat Save/PSD).",
      "Adjust slider kini non-destructive (tanpa tombol Apply terpisah) dengan auto-bake saat Save, Undo/Redo (Ctrl+Z / Ctrl+Y), serta tombol Reset per layer di bagian atas panel.",
      "Toolbar Edge Eraser dibuat satu baris kompak (tidak bergeser saat klik Blend/Clone) dan mendukung shortcut Ctrl+Z / Ctrl+Y.",
    ],
  },
  {
    version: "1.0.18",
    title: "Tone-Matched Subject Restore",
    items: [
      "Sumber Restore pada Subject di Edge Eraser sekarang otomatis disamakan ke tone terakhir Subject yang sudah di-harmonize (Lab color transfer) agar area yang dikembalikan tidak belang.",
    ],
  },
  {
    version: "1.0.17",
    title: "Bundle BiRefNet_HR-matting in GitHub Releases",
    items: [
      "Perbaikan GitHub Actions release workflow agar file model birefnet-hr-matting-fp16.onnx ikut ter-download dan ter-bundle otomatis di installer auto-update.",
    ],
  },
  {
    version: "1.0.16",
    title: "Safe Deferred Auto-Update Fix",
    items: [
      "Menonaktifkan autoInstallOnAppQuit agar menutup aplikasi setelah download update tanpa klik Install tidak menghapus .exe lama.",
    ],
  },
  {
    version: "1.0.15",
    title: "BiRefNet_HR-matting (2048x2048) & Generative Fill Optimization",
    items: [
      "Upgrade model cutout ke BiRefNet_HR-matting FP16 (2048x2048, alpha matting) untuk potongan rambut, kain tipis, dan foto grup jauh lebih tajam dan halus.",
      "Perbaikan Generative Fill / Region Edit dengan adaptive feather (6–40px) lebih mulus serta cleanup penuh seluruh OffscreenCanvas sementara.",
    ],
  },
  {
    version: "1.0.14",
    title: "Restore Brush Anti-Ring Fix on Laptop GPUs",
    items: [
      "Perbaikan mode Restore di Edge Eraser agar tidak lagi meninggalkan garis tepi lingkaran-lingkaran pada driver GPU laptop (mengganti ctx.clip + clearRect dengan feathered stamp).",
    ],
  },
  {
    version: "1.0.13",
    title: "Clone Brush, Shadow Copy Sliders, Realtime Preview & Per-Photo Cache",
    items: [
      "Menambahkan tool Clone Brush (Alt+Klik / klik area bersih) + Flow di Edge Eraser untuk menambal noda, tangkai, atau rumput.",
      "Perbaikan slider Direction, Length, Wall reach, dan Width di Shadow Copy serta Shadow manual agar aktif dan responsif real-time.",
      "Optimasi coalescing queue & preview 420px saat menggeser slider agar ringan di laptop kentang (full-res otomatis saat dilepas).",
      "Perbaikan bug layer Shadow yang dimatikan masih muncul di Edge Eraser.",
      "Penyimpanan cache IndexedDB sekarang dipecah per foto (result-item) agar batch 15–20 foto tidak hilang saat reload.",
    ],
  },
  {
    version: "1.0.12",
    title: "Shadow Blending, Live Sliders, Layer Rename & Laptop Upscale Fix",
    items: [
      "Blend brush sekarang memakai Soft Round gradient dengan slider Flow (10%–100%) dan Softness hingga 120px.",
      "Edge Eraser aktif di semua layer (Shadow Copy, +Add, Duplicate), plus Auto-match original shadow & Restore dari shadow asli.",
      "Slider Opacity, Move, dan Color tetap bisa digeser bersamaan dengan Edge Eraser tanpa mereset hasil hapus manual.",
      "Double-click nama layer untuk rename (tersimpan di cache & ikut ke export .psd).",
      "AI Enhance memakai idle watchdog (90 detik idle / 15 menit total) agar GPU laptop lebih lambat tidak terkena timeout.",
      "Tombol Update otomatis re-check versi terbaru sebelum download, plus tombol (?) Changelog lengkap.",
    ],
  },
  {
    version: "1.0.11",
    title: "AI Enhance Blank Guard, Save Selected & 1000% Zoom",
    items: [
      "AI Enhance blank guard dengan fallback tile 128/64 agar background tidak menjadi hitam di laptop.",
      "Save All hanya menyimpan foto yang diseleksi/centang.",
      "Zoom canvas ditingkatkan hingga 1000% dengan perbaikan kontrol Size slider.",
      "Perbaikan prompt lock agar penambahan properti tanpa attachment tetap diproses.",
    ],
  },
  {
    version: "1.0.10",
    title: "PSD Layers, Inline Edge Eraser & CPU Canvas Fix",
    items: [
      "Panel Layers ala Photoshop dengan +Add, Duplicate, dan drag-and-drop urutan layer.",
      "Clean Edge Eraser langsung di canvas utama untuk compare real-time.",
      "Perbaikan rendering canvas ringan untuk CPU/GPU laptop.",
    ],
  },
  {
    version: "1.0.9",
    title: "Activity & Error Logs",
    items: [
      "Menambahkan modal Activity & Error Logs untuk diagnosa generate, cutout, enhance, dan export.",
      "Perbaikan error toast agar tidak langsung hilang dan atomic GitHub release publish.",
    ],
  },
  {
    version: "1.0.8",
    title: "Empty Plate BG, Realtime Shadow Layer & 4-Layer PSD",
    items: [
      "Pemisahan layer Subject, Shadow, dan Background (Empty Plate) dengan export PSD 4-layer.",
      "Kontrol Shadow Layer real-time (Opacity, Direction, Length, Width, Softness, Move).",
      "Optimasi biaya attachment dan tombol manual Check for Update.",
    ],
  },
  {
    version: "1.0.7",
    title: "Compact Updater & Pending Cache Cleanup",
    items: [
      "Tombol Update pill yang ringkas di header.",
      "Auto-clean cache updater pending yang sudah terpasang.",
    ],
  },
  {
    version: "1.0.6",
    title: "Update Path Cleanup & Image Cache Fix",
    items: [
      "Auto-clean long path sebelum update dan menonaktifkan Next.js image cache.",
    ],
  },
  {
    version: "1.0.5",
    title: "BiRefNet Portrait Cutout & AI Enhance Bundle",
    items: [
      "Bundling model BiRefNet-portrait FP16 & Upscayl NCNN Vulkan di dalam installer.",
      "1:1 mask lock dan uniform scale + shift alignment tanpa distorsi.",
    ],
  },
  {
    version: "1.0.4",
    title: "Initial Desktop Release",
    items: [
      "Rilis awal FCI Studio Desktop dengan NSIS installer dan GitHub auto-updater.",
    ],
  },
]
