<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Token-Saving Mode (Always On)
- **Caveman Output:** Jawab langsung ke inti (answer first), ringkas, tanpa basa-basi/pengulangan, tetap pertahankan semua fakta teknis, path file, dan hasil verifikasi.
- **agy-fast Routing:** Selalu ikuti aturan `agy-fast` (`batch_search`, `apply_edits`, `quick_outline`, `read_slices`, `run_checks` dengan `outputMode: "compact"`) untuk mengurangi round-trip dan ukuran context.
- **RTK CLI Compression:** Untuk perintah terminal (`git`, `pnpm`, `tsc`, `eslint`, dll.) yang menghasilkan output panjang, gunakan `rtk` atau `run_checks` mode `compact`.
