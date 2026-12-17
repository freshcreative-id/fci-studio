<p align="center">
  <img src="./public/fci-logo.png" alt="FCI Studio" width="72" />
</p>

<h1 align="center">FCI Studio</h1>

<p align="center">
  AI Image Workspace for batch photo retouching, subject preservation, local AI upscaling, PSD layered export, and Windows desktop distribution.
</p>

## Overview

**FCI Studio** is a Next.js + Electron creative workspace built for high-volume photo production with OpenAI-compatible image APIs (`gpt-image-2`, `gpt-image-2.6-sunburst`, `gpt-image-1`).

## Key Features

- **Batch & Iterative Generation**: Upload up to 20 photos, iterate with full Undo/Redo version history per photo, or tick **Start fresh** to regenerate from the original upload.
- **Cost-Saving Style Extraction**: Attach up to 2 style references or use **Extract to Prompt (Save Cost)** to extract reusable style prompts with cached results and cost reporting.
- **Preserve Original Subject**: Cut out and composite the original subject onto AI-generated backgrounds with **Auto Micro-Alignment**, **Color Harmonize**, and an interactive **Subject Eraser** (Brush, Blend, Pan, Zoom up to 1000%, Undo/Redo).
- **Local AI Enhance**: Upscale and sharpen results locally using bundled `upscayl-ncnn` (`remacri-4x`).
- **Lasso Region Editing**: Remove objects, repair areas, or generative-fill masked regions at natural image resolution.
- **Multi-Format & Layered PSD Export**: Export single or batch results to `JPEG`, `PNG`, `WEBP`, or layered `PSD` (`Original`, `Background`, `Subject`) directly to a chosen folder.
- **Windows Desktop App & Auto-Update**: Packaged with Electron + NSIS (`perMachine: false`) and `electron-updater` connected to GitHub Releases (`Check for Update` → `Update` directly in the header).

## Tech Stack

- **Web / UI**: Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui + Base UI, Sonner
- **Image & AI**: OpenAI Node SDK, `@huggingface/transformers` (SlimSAM), `onnxruntime-node`, `ag-psd`, `upscayl-ncnn`
- **Desktop**: Electron 45, `electron-builder`, `electron-updater`

## Quick Start

### 1. Clone

```bash
git clone https://github.com/freshcreative-id/fci-studio.git
cd fci-studio
```

### 2. Install dependencies

```bash
pnpm install
```

### 3. Configure environment

Create `.env.local` in the project root:

```env
OPENAI_API_KEY=your_api_key_here
OPENAI_BASE_URL=https://api.openai.com/v1
```

### 4. Run development server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Building Windows Desktop Installer

```bash
pnpm run electron:pack
```

Output installer is generated in `dist-electron/`.

### Releasing Auto-Updates (GitHub Releases)

1. Bump `version` in `package.json` and commit to `main`.
2. Push a version tag:

```bash
git tag v1.0.4
git push origin v1.0.4
```

GitHub Actions (`.github/workflows/release.yml`) builds and publishes the NSIS installer, `.blockmap`, and `latest.yml` to GitHub Releases.
