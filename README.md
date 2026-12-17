# ImgX Studio

> A polished, self-hosted GPT Image workspace for teams that need product shots, campaign visuals, AI creative exploration, and multilingual image workflows.

![ImgX Studio logo](./public/logo.png)

**Read this in:** [English](./README.md) | [简体中文](./README.zh-CN.md) | [繁體中文](./README.zh-TW.md) | [日本語](./README.ja.md) | [한국어](./README.ko.md) | [Español](./README.es.md) | [Français](./README.fr.md) | [Deutsch](./README.de.md) | [Português](./README.pt.md)

## Turn GPT Image into a real creative workspace

ImgX Studio is a premium WebUI for **GPT Image / OpenAI-compatible image APIs**. It helps designers, marketers, product teams, and AI creators move from idea to production-ready visual in one focused flow: write a brief, upload references, tune output specs, generate multiple candidates, pick the strongest image, then keep iterating from that result.

If you want a beautiful, customizable, self-hosted **gpt-image-2 WebUI**, ImgX Studio is designed to be the fastest path from API access to a usable product.

## Product screenshots

<p align="center">
  <img src="./public/img.png" alt="ImgX Studio workspace" width="100%">
</p>

<p align="center">
  <img src="./public/img_1.png" alt="ImgX Studio generation controls and preview" width="100%">
</p>

<p align="center">
  <img src="./public/img_2.png" alt="ImgX Studio iteration workflow" width="100%">
</p>

## Why teams choose ImgX Studio

| What you need | How ImgX Studio helps |
| --- | --- |
| A polished image-generation UI | Modern Next.js interface with a designer-friendly control panel and clean result grid. |
| Reliable creative output | Requests 1-4 images as separate calls to reduce missing results from batch limits. |
| Text-to-image and image-to-image | Generate from a prompt alone, or upload up to 20 photos (10MB each) plus up to 2 style attachments. |
| Iteration, not one-off prompts | Every generate continues from the latest result and keeps earlier versions in undo/redo. |
| Flexible API routing | Use browser-direct requests or a server proxy through `/api/images` to keep keys on the server. |
| OpenAI-compatible endpoints | Base URLs are normalized automatically for `/v1/images/generations` and `/v1/images/edits`. |
| Global-ready interface | Ships with UI copy for 9 languages and dedicated README files for each supported language. |

## Built for high-value image workflows

| Workflow | Example use case |
| --- | --- |
| Product hero shots | Turn product photos into premium e-commerce visuals, ads, and social covers. |
| Campaign exploration | Generate several creative directions, compare them quickly, and branch from the strongest option. |
| Commercial retouching | Continue from a result, then refine artifacts, material realism, lighting, and composition. |
| Controlled variations | Keep the subject and layout stable while exploring backgrounds, angles, mood, and styling. |
| Private team deployment | Run it on your own server or Vercel for internal design, marketing, or content teams. |

## Highlight features

- **Designed for gpt-image-2**: includes `gpt-image-2`, `gpt-image-2-2026-04-21`, and `gpt-image-1` model options.
- **Reference-aware generation**: upload PNG, JPG, or WEBP photos (up to 20, 10MB each) and add up to 2 style attachments.
- **Creative iteration board**: generate, then keep refining the same image; undo/redo walks through every version.
- **Creative moves**: recipes that append a prepared prompt for polish, upscale, or detail repair, then continue from the current version.
- **Lasso region edits**: draw one or more loops on any result to remove objects, repair damaged areas, or generative-fill the selection with mask-based `gpt-image-2` editing.
- **Output control**: choose smart, square, landscape, portrait, 2K, 4K, or custom dimensions from 64-8192 px per side.
- **Production formats**: export PNG, JPEG, or WEBP with auto, opaque, or transparent background modes.
- **Privacy-aware key handling**: store connection settings only in local browser storage, or keep server keys in `OPENAI_API_KEY`.
- **Localized product experience**: language switcher, locale-aware metadata, UI labels, prompt presets, and error messages.

## One timeline per image

Every image behaves like a single evolving timeline, so there is no "source" or "round" to manage:

- **Photos** are the files you upload. They are never modified.
- **Results** are the versions the model generates. Each new generate adds a version instead of overwriting the previous one.
- **Undo / Redo** in the canvas toolbar steps between versions; the counter shows `current/total`.

Click a photo in **Photos** to start from it. After the first result, pressing **Generate** continues from the version on the canvas (image-to-image), so results keep building on each other. Tick **Start fresh** to generate from the prompt only, without the canvas image. Creative moves (polish, upscale, detail repair) only append a prepared prompt and let the next generate continue from the current version. To restart from the original photo, simply click that photo again in **Photos**.

## Region editing (lasso)

Open any result, choose **Edit region**, lasso the area, then pick an action:

- **Remove object** — erase the lassoed object and rebuild the background.
- **Repair area** — restore damaged, messy, or inconsistent details inside the selection.
- **Generative fill** — describe what should appear inside the selection.

The mask is generated in the browser at the source image's natural resolution (transparent = editable, opaque = preserved). Expand and feather controls keep edges clean, edits always return PNG, and the server validates mask type, byte size, and dimensions before forwarding to `/v1/images/edits`.

While editing, the lasso draws directly on the displayed result. Scroll to zoom and switch to the Move tool to pan; the selection stays locked to the image at any zoom level.

## Supported languages

| Locale | README | UI support |
| --- | --- | --- |
| English | [README.md](./README.md) | Yes |
| 简体中文 | [README.zh-CN.md](./README.zh-CN.md) | Yes |
| 繁體中文 | [README.zh-TW.md](./README.zh-TW.md) | Yes |
| 日本語 | [README.ja.md](./README.ja.md) | Yes |
| 한국어 | [README.ko.md](./README.ko.md) | Yes |
| Español | [README.es.md](./README.es.md) | Yes |
| Français | [README.fr.md](./README.fr.md) | Yes |
| Deutsch | [README.de.md](./README.de.md) | Yes |
| Português | [README.pt.md](./README.pt.md) | Yes |

## Tech stack

- [Next.js 16](https://nextjs.org/) + React 19
- TypeScript
- Tailwind CSS 4
- shadcn/ui + Base UI
- OpenAI Node SDK
- Sonner Toast

## Quick Start

### 1. Clone

```bash
git clone <your-repo-url>
cd gpt-image-2-webui
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

For **browser direct** mode, you can skip server environment variables and enter the API key directly in the UI.

For **server proxy** mode, copy the example file:

```bash
cp .env.example .env.local
```

Then fill in:

```bash
OPENAI_API_KEY=sk-...
```

### 4. Start the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## How to use

1. Enter a prompt or start from a built-in prompt preset.
2. Optionally upload PNG / JPG / WEBP photos, up to 20 images at 10MB each, and attach up to 2 style images.
3. Choose size, quality, output format, and background.
4. Select a connection mode:
   - **Browser direct**: the browser calls your endpoint directly; the endpoint must support CORS.
   - **Server proxy**: the app forwards requests through `/api/images` and can use `OPENAI_API_KEY`.
5. Generate images, then keep pressing **Generate** to continue from the version on the canvas; use undo/redo to walk back through versions. Tick **Start fresh** to generate from the prompt alone.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `OPENAI_API_KEY` | No | Used by server proxy mode. A key entered in the UI takes priority; otherwise the server env value is used. |
| `NEXT_ASSET_PREFIX` | No | Sets the static asset prefix for sub-path or CDN deployments. |

## Deploy

### Vercel

1. Fork this repository.
2. Import it into Vercel.
3. Add `OPENAI_API_KEY` in Vercel Project Settings if you want server proxy mode.
4. Deploy and open your project domain.

### Node.js / Docker-like environments

The project uses Next.js `standalone` output:

```bash
npm run build
npm run start
```

## API key and privacy

- In browser-direct mode, the API key is sent from the browser to the endpoint you configure.
- If you enable **Remember on this device**, the API key and base URL are stored only in the current browser's `localStorage`.
- In server-proxy mode, `OPENAI_API_KEY` can stay on the server so team members do not need to enter a shared key repeatedly.

## Roadmap

- [ ] Generation history
- [ ] Prompt template management
- [ ] Project / canvas grouping
- [ ] More model provider presets
- [ ] Dockerfile and one-click deployment templates

## Contributing

Issues and pull requests are welcome, especially for:

- OpenAI-compatible endpoint adapters
- Better prompt presets
- Localization improvements
- Workflow and UI refinements
- Deployment examples and docs

If ImgX Studio saves you time building a gpt-image-2 WebUI, consider starring the project and sharing it with creators who need a better AI image workflow.

## License

This repository does not include a License file yet. Add MIT, Apache-2.0, or your preferred open-source license before formal release.
