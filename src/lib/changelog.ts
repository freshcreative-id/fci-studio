export interface ChangelogEntry {
  version: string
  title: string
  items: string[]
}

export const FULL_CHANGELOG: ChangelogEntry[] = [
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
