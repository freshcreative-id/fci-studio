/**
 * Reinhard et al. (2001) L*a*b* color transfer for harmonizing a transparent
 * subject cutout with its background image in-browser without any ML model.
 */

import { blobToDataUrl, loadImageBitmap } from "@/lib/utils"
import { computeSubjectSilhouette } from "@/lib/subject-composite"
import { runLabTransferInWorker } from "@/lib/pixel-worker"
import { tauriHarmonizeRgba } from "@/lib/tauri-bridge"

// Precomputed 8-bit sRGB -> linear LUT & 12-bit linear -> sRGB LUT to avoid Math.pow per pixel on 26MP images.
const SRGB_TO_LINEAR_LUT = new Float64Array(256)
for (let i = 0; i < 256; i += 1) {
  const v = i / 255
  SRGB_TO_LINEAR_LUT[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

const LINEAR_LUT_MAX = 4096
const LINEAR_TO_SRGB_LUT = new Uint8Array(LINEAR_LUT_MAX + 1)
for (let i = 0; i <= LINEAR_LUT_MAX; i += 1) {
  const v = i / LINEAR_LUT_MAX
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
  LINEAR_TO_SRGB_LUT[i] = (s * 255 + 0.5) | 0
}

function linearToSrgb(v: number): number {
  if (v <= 0) return 0
  if (v >= 1) return 255
  return LINEAR_TO_SRGB_LUT[(v * LINEAR_LUT_MAX + 0.5) | 0]
}

const LAB_F_LUT_MAX = 4096
const LAB_F_LUT_RANGE = 1.05
const LAB_F_LUT_SCALE = LAB_F_LUT_MAX / LAB_F_LUT_RANGE
const LAB_F_LUT = new Float64Array(LAB_F_LUT_MAX + 1)
for (let i = 0; i <= LAB_F_LUT_MAX; i += 1) {
  const t = i / LAB_F_LUT_SCALE
  LAB_F_LUT[i] = t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

function labF(t: number): number {
  if (t <= 0) return 16 / 116
  if (t >= LAB_F_LUT_RANGE) return Math.cbrt(t)
  return LAB_F_LUT[(t * LAB_F_LUT_SCALE + 0.5) | 0]
}

function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = SRGB_TO_LINEAR_LUT[r] ?? 0
  const lg = SRGB_TO_LINEAR_LUT[g] ?? 0
  const lb = SRGB_TO_LINEAR_LUT[b] ?? 0

  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883

  const fx = labF(x)
  const fy = labF(y)
  const fz = labF(z)

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

type LabStats = {
  meanL: number
  meanA: number
  meanB: number
  stdL: number
  stdA: number
  stdB: number
}

function computeRegionLabStats(
  fgData: Uint8ClampedArray,
  bgData: Uint8ClampedArray
): { fgStats: LabStats; targetStats: LabStats } {
  let fgSumL = 0
  let fgSumA = 0
  let fgSumB = 0
  let fgCount = 0

  let tgtSumL = 0
  let tgtSumA = 0
  let tgtSumB = 0
  let tgtCount = 0

  let ambSumL = 0
  let ambSumA = 0
  let ambSumB = 0
  let ambCount = 0

  const fgLabs: number[] = []
  const tgtLabs: number[] = []

  const len = Math.min(fgData.length, bgData.length)
  for (let i = 0; i < len; i += 4) {
    const alpha = fgData[i + 3]
    const [bL, ba, bb] = rgbToLab(bgData[i], bgData[i + 1], bgData[i + 2])

    if (alpha >= 40) {
      const [fL, fa, fb] = rgbToLab(fgData[i], fgData[i + 1], fgData[i + 2])
      fgSumL += fL
      fgSumA += fa
      fgSumB += fb
      fgLabs.push(fL, fa, fb)
      fgCount += 1

      tgtSumL += bL
      tgtSumA += ba
      tgtSumB += bb
      tgtLabs.push(bL, ba, bb)
      tgtCount += 1
    } else {
      ambSumL += bL
      ambSumA += ba
      ambSumB += bb
      ambCount += 1
    }
  }

  if (fgCount === 0) {
    const fallback = { meanL: 50, meanA: 0, meanB: 0, stdL: 18, stdA: 8, stdB: 8 }
    return { fgStats: fallback, targetStats: fallback }
  }

  const fgMeanL = fgSumL / fgCount
  const fgMeanA = fgSumA / fgCount
  const fgMeanB = fgSumB / fgCount

  let fgVarL = 0
  let fgVarA = 0
  let fgVarB = 0
  for (let i = 0; i < fgLabs.length; i += 3) {
    fgVarL += (fgLabs[i] - fgMeanL) ** 2
    fgVarA += (fgLabs[i + 1] - fgMeanA) ** 2
    fgVarB += (fgLabs[i + 2] - fgMeanB) ** 2
  }

  const subjMeanL = tgtSumL / tgtCount
  const subjMeanA = tgtSumA / tgtCount
  const subjMeanB = tgtSumB / tgtCount

  let tgtVarL = 0
  let tgtVarA = 0
  let tgtVarB = 0
  for (let i = 0; i < tgtLabs.length; i += 3) {
    tgtVarL += (tgtLabs[i] - subjMeanL) ** 2
    tgtVarA += (tgtLabs[i + 1] - subjMeanA) ** 2
    tgtVarB += (tgtLabs[i + 2] - subjMeanB) ** 2
  }

  // Blend 80% AI-relit subject region + 20% ambient background for natural scene integration.
  const ambMeanL = ambCount > 0 ? ambSumL / ambCount : subjMeanL
  const ambMeanA = ambCount > 0 ? ambSumA / ambCount : subjMeanA
  const ambMeanB = ambCount > 0 ? ambSumB / ambCount : subjMeanB

  return {
    fgStats: {
      meanL: fgMeanL,
      meanA: fgMeanA,
      meanB: fgMeanB,
      stdL: Math.max(1e-3, Math.sqrt(fgVarL / fgCount)),
      stdA: Math.max(1e-3, Math.sqrt(fgVarA / fgCount)),
      stdB: Math.max(1e-3, Math.sqrt(fgVarB / fgCount)),
    },
    targetStats: {
      meanL: subjMeanL * 0.8 + ambMeanL * 0.2,
      meanA: subjMeanA * 0.8 + ambMeanA * 0.2,
      meanB: subjMeanB * 0.8 + ambMeanB * 0.2,
      stdL: Math.max(1e-3, Math.sqrt(tgtVarL / tgtCount)),
      stdA: Math.max(1e-3, Math.sqrt(tgtVarA / tgtCount)),
      stdB: Math.max(1e-3, Math.sqrt(tgtVarB / tgtCount)),
    },
  }
}

export interface ForegroundFit {
  scale: number
  shiftXRatio: number
  shiftYRatio: number
  anchorXRatio: number
  anchorYRatio: number
}

/**
 * Fits the AI background (`aiMask`) uniformly (`scaleX === scaleY` + shift) behind the
 * 1:1 locked original subject (`fgData`) so the original subject NEVER zooms or shifts
 * between Original and Result (Compare view stays 1:1 identical).
 */
function computeBackgroundFitToSubject(
  fgData: Uint8ClampedArray,
  aiMask: Uint8Array,
  sw: number,
  sh: number
): ForegroundFit | null {
  const MASK_SIZE = Math.max(1, Math.round(Math.sqrt(aiMask.length)))
  if (sw < 32 || sh < 32 || fgData.length === 0 || aiMask.length !== MASK_SIZE * MASK_SIZE) {
    return null
  }

  const orig = new Uint8Array(sw * sh)
  let origArea = 0
  let oMinX = sw
  let oMaxX = -1
  let oMinY = sh
  let oMaxY = -1
  const aiPts: number[] = []
  let aMinX = sw
  let aMaxX = -1
  let aMinY = sh
  let aMaxY = -1

  for (let y = 0; y < sh; y += 1) {
    const my = Math.min(MASK_SIZE - 1, Math.floor(((y + 0.5) / sh) * MASK_SIZE))
    const row = y * sw
    for (let x = 0; x < sw; x += 1) {
      const i = row + x
      if (fgData[i * 4 + 3] >= 128) {
        orig[i] = 1
        origArea += 1
        if (x < oMinX) oMinX = x
        if (x > oMaxX) oMaxX = x
        if (y < oMinY) oMinY = y
        if (y > oMaxY) oMaxY = y
      }
      const mx = Math.min(MASK_SIZE - 1, Math.floor(((x + 0.5) / sw) * MASK_SIZE))
      if (aiMask[my * MASK_SIZE + mx] >= 128) {
        aiPts.push(x, y)
        if (x < aMinX) aMinX = x
        if (x > aMaxX) aMaxX = x
        if (y < aMinY) aMinY = y
        if (y > aMaxY) aMaxY = y
      }
    }
  }

  const aiArea = aiPts.length / 2
  if (origArea < 150 || aiArea < 150) return null

  const ax = (aMinX + aMaxX) / 2
  const ay = (aMinY + aMaxY) / 2
  const stride = aiArea > 8000 ? 2 : 1
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

  type Params = { s: number; dx: number; dy: number }

  const loss = ({ s, dx, dy }: Params): number => {
    let inside = 0
    let total = 0
    for (let p = 0; p < aiPts.length; p += 2 * stride) {
      const x = Math.round(ax + dx + s * (aiPts[p] - ax))
      const y = Math.round(ay + dy + s * (aiPts[p + 1] - ay))
      total += 1
      if (x >= 0 && x < sw && y >= 0 && y < sh && orig[y * sw + x] === 1) {
        inside += 1
      }
    }
    const unit = s * s * stride
    const outsideAi = (total - inside) * unit
    const uncoveredOrig = Math.max(0, origArea - inside * unit)
    return outsideAi + 0.3 * uncoveredOrig
  }

  const descend = (start: Params): { params: Params; value: number } => {
    let best = { ...start }
    let bestLoss = loss(best)
    let steps = { s: 0.02, dx: 2, dy: 2 }
    for (let round = 0; round < 6; round += 1) {
      let improved = true
      let guard = 0
      while (improved && guard < 24) {
        improved = false
        guard += 1
        for (const key of ["s", "dx", "dy"] as const) {
          for (const dir of [-1, 1]) {
            const candidate: Params = { ...best, [key]: best[key] + dir * steps[key] }
            candidate.s = clamp(candidate.s, 0.9, 1.1)
            const value = loss(candidate)
            if (value < bestLoss - 1e-6) {
              best = candidate
              bestLoss = value
              improved = true
            }
          }
        }
      }
      steps = { s: steps.s / 2, dx: steps.dx / 2, dy: steps.dy / 2 }
    }
    return { params: best, value: bestLoss }
  }

  const identity: Params = { s: 1, dx: 0, dy: 0 }
  const identityLoss = loss(identity)
  const scaleFromH = (oMaxY - oMinY + 1) / (aMaxY - aMinY + 1)
  const scaleFromW = (oMaxX - oMinX + 1) / (aMaxX - aMinX + 1)
  const bboxStart: Params = {
    s: clamp(Math.sqrt(scaleFromH * scaleFromW), 0.9, 1.1),
    dx: (oMinX + oMaxX) / 2 - ax,
    dy: (oMinY + oMaxY) / 2 - ay,
  }

  const fromIdentity = descend(identity)
  const fromBbox = descend(bboxStart)
  const winner = fromBbox.value < fromIdentity.value ? fromBbox : fromIdentity

  if (winner.value >= identityLoss * 0.96) {
    return null
  }

  return {
    scale: winner.params.s,
    shiftXRatio: winner.params.dx / sw,
    shiftYRatio: winner.params.dy / sh,
    anchorXRatio: ax / sw,
    anchorYRatio: ay / sh,
  }
}

function samplePairImageData(
  fgBitmap: ImageBitmap,
  bgBitmap: ImageBitmap,
  maxSize = 256
): { fgData: Uint8ClampedArray; bgData: Uint8ClampedArray; sw: number; sh: number } {
  const scale = Math.min(1, maxSize / Math.max(fgBitmap.width, fgBitmap.height))
  const w = Math.max(1, Math.round(fgBitmap.width * scale))
  const h = Math.max(1, Math.round(fgBitmap.height * scale))
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    return { fgData: new Uint8ClampedArray(), bgData: new Uint8ClampedArray(), sw: w, sh: h }
  }
  ctx.drawImage(fgBitmap, 0, 0, w, h)
  const fgData = ctx.getImageData(0, 0, w, h).data
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(bgBitmap, 0, 0, w, h)
  const bgData = ctx.getImageData(0, 0, w, h).data
  return { fgData, bgData, sw: w, sh: h }
}

/**
 * Aligns a Clean Empty Plate BG back to the Original photo's architecture (stairs, doors, walls)
 * using illumination-invariant edge-gradient correlation outside the subject mask,
 * eliminating AI zoom/shift drift so standing/sitting subjects stay planted on steps & floors.
 */
function alignCleanPlateToOriginal(
  origBitmap: ImageBitmap,
  bgBitmap: ImageBitmap,
  fgData: Uint8ClampedArray,
  sw: number,
  sh: number
): ForegroundFit | null {
  const w = Math.min(160, sw)
  const h = Math.max(32, Math.round((sh / sw) * w))
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext("2d")
  if (!ctx) return null

  ctx.drawImage(origBitmap, 0, 0, w, h)
  const oPx = ctx.getImageData(0, 0, w, h).data
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(bgBitmap, 0, 0, w, h)
  const bPx = ctx.getImageData(0, 0, w, h).data
  c.width = 0
  c.height = 0

  const n = w * h
  const oEdge = new Float32Array(n)
  const bEdge = new Float32Array(n)
  const mask = new Uint8Array(n)

  for (let y = 1; y < h - 1; y += 1) {
    const sy = Math.min(sh - 1, Math.floor((y / h) * sh))
    for (let x = 1; x < w - 1; x += 1) {
      const sx = Math.min(sw - 1, Math.floor((x / w) * sw))
      const i = y * w + x
      if (fgData[(sy * sw + sx) * 4 + 3] >= 30) {
        mask[i] = 1
        continue
      }
      const l = (px: Uint8ClampedArray, k: number) =>
        0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2]
      const idx = i * 4
      const ogx = l(oPx, idx + 4) - l(oPx, idx - 4)
      const ogy = l(oPx, idx + w * 4) - l(oPx, idx - w * 4)
      const bgx = l(bPx, idx + 4) - l(bPx, idx - 4)
      const bgy = l(bPx, idx + w * 4) - l(bPx, idx - w * 4)
      oEdge[i] = Math.min(80, Math.hypot(ogx, ogy))
      bEdge[i] = Math.min(80, Math.hypot(bgx, bgy))
    }
  }

  const cx = w / 2
  const cy = h / 2
  const score = (s: number, dx: number, dy: number): number => {
    let dot = 0
    let normO = 0
    let normB = 0
    for (let y = 6; y < h - 6; y += 2) {
      for (let x = 6; x < w - 6; x += 2) {
        const i = y * w + x
        if (mask[i] === 1) continue
        const bx = Math.round(cx + (x - cx - dx) / s)
        const by = Math.round(cy + (y - cy - dy) / s)
        if (bx < 1 || bx >= w - 1 || by < 1 || by >= h - 1) continue
        const bi = by * w + bx
        if (mask[bi] === 1) continue
        const ov = oEdge[i]
        const bv = bEdge[bi]
        dot += ov * bv
        normO += ov * ov
        normB += bv * bv
      }
    }
    const denom = Math.sqrt(normO * normB)
    return denom > 1 ? dot / denom : 0
  }

  const baseScore = score(1, 0, 0)
  let best = { s: 1, dx: 0, dy: 0, val: baseScore }
  const maxShift = Math.max(6, Math.round(w * 0.06))
  for (const s of [0.94, 0.96, 0.98, 1, 1.02, 1.04, 1.06, 1.08]) {
    for (let dy = -maxShift; dy <= maxShift; dy += 2) {
      for (let dx = -maxShift; dx <= maxShift; dx += 2) {
        const v = score(s, dx, dy)
        if (v > best.val) best = { s, dx, dy, val: v }
      }
    }
  }
  const bs = best.s
  const bdx = best.dx
  const bdy = best.dy
  for (const s of [bs - 0.01, bs, bs + 0.01]) {
    for (let dy = bdy - 1; dy <= bdy + 1; dy += 1) {
      for (let dx = bdx - 1; dx <= bdx + 1; dx += 1) {
        const v = score(s, dx, dy)
        if (v > best.val) best = { s, dx, dy, val: v }
      }
    }
  }

  if (best.val < baseScore + 0.025) return null
  return {
    scale: best.s,
    shiftXRatio: best.dx / w,
    shiftYRatio: best.dy / h,
    anchorXRatio: 0.5,
    anchorYRatio: 0.5,
  }
}

/**
 * Harmonizes a transparent subject cutout to match the color & luminance
 * distribution of the background image, applies subtle edge light-wrap,
 * and returns updated subject & composited data URLs.
 */
export async function harmonizeSubjectWithBackground(
  subjectSrc: string,
  backgroundSrc: string,
  strength = 0.55,
  options?: { cleanPlate?: boolean; originalSrc?: string }
): Promise<{
  subjectLayerSrc: string
  compositedSrc: string
  backgroundLayerSrc: string
  subjectFit: ForegroundFit | null
}> {
  const [fgBitmap, bgBitmap, origBitmap] = await Promise.all([
    loadImageBitmap(subjectSrc),
    loadImageBitmap(backgroundSrc),
    options?.originalSrc ? loadImageBitmap(options.originalSrc).catch(() => null) : Promise.resolve(null),
  ])

  let fgCanvas: OffscreenCanvas | null = null
  let alignedFgCanvas: OffscreenCanvas | null = null
  let compCanvas: OffscreenCanvas | null = null
  let wrapCanvas: OffscreenCanvas | null = null
  let fgClosed = false
  let bgClosed = false
  try {
    const { fgData, bgData, sw, sh } = samplePairImageData(fgBitmap, bgBitmap)
    const { fgStats, targetStats } = computeRegionLabStats(fgData, bgData)
    let bgFit: ForegroundFit | null = null
    if (options?.cleanPlate && origBitmap) {
      bgFit = alignCleanPlateToOriginal(origBitmap, bgBitmap, fgData, sw, sh)
    } else if (!options?.cleanPlate) {
      try {
        const bgBlobForMask = await (await fetch(backgroundSrc)).blob()
        const aiMask = await computeSubjectSilhouette(bgBlobForMask)
        bgFit = computeBackgroundFitToSubject(fgData, aiMask, sw, sh)
      } catch {
        // If silhouette model is unavailable, draw AI background at 1:1.
      }
    }
    if (origBitmap) origBitmap.close()

    const w = fgBitmap.width
    const h = fgBitmap.height

    fgCanvas = new OffscreenCanvas(w, h)
    const fgCtx = fgCanvas.getContext("2d", { willReadFrequently: true })
    if (!fgCtx) throw new Error("Canvas 2D context unavailable.")
    fgCtx.drawImage(fgBitmap, 0, 0, w, h)
    fgBitmap.close()
    fgClosed = true

    let imgData = fgCtx.getImageData(0, 0, w, h)

    // Gentle clamped contrast & luminance matching against the AI-relit subject region,
    // with shadow/highlight roll-off protection so skin and blacks stay rich and alive.
    const rawScaleL = targetStats.stdL / fgStats.stdL
    const scaleL = Math.max(0.9, Math.min(1.14, rawScaleL))
    const alphaBlend = Math.max(0, Math.min(1, strength))
    const chromaRatio = 0.68
    const fgMeanL = fgStats.meanL
    const fgMeanA = fgStats.meanA
    const fgMeanB = fgStats.meanB
    const deltaL = Math.max(-16, Math.min(16, targetStats.meanL - fgMeanL))
    const deltaA = Math.max(-12, Math.min(12, targetStats.meanA - fgMeanA)) * chromaRatio
    const deltaB = Math.max(-14, Math.min(14, targetStats.meanB - fgMeanB)) * chromaRatio

    const wrapW = Math.min(512, w)
    const wrapH = Math.max(1, Math.round((h / w) * wrapW))
    wrapCanvas = new OffscreenCanvas(wrapW, wrapH)
    const wrapCtx = wrapCanvas.getContext("2d")
    let bgSample: Uint8ClampedArray | null = null
    if (wrapCtx) {
      wrapCtx.filter = "blur(6px)"
      wrapCtx.drawImage(bgBitmap, 0, 0, wrapW, wrapH)
      wrapCtx.filter = "none"
      bgSample = wrapCtx.getImageData(0, 0, wrapW, wrapH).data
    }

    const workerImgData =
      (await tauriHarmonizeRgba(
        imgData,
        fgMeanL,
        scaleL,
        deltaL,
        deltaA,
        deltaB,
        alphaBlend,
        bgSample ? { data: bgSample, width: wrapW, height: wrapH } : null
      )) ??
      (await runLabTransferInWorker(
        imgData,
        fgMeanL,
        scaleL,
        deltaL,
        deltaA,
        deltaB,
        alphaBlend,
        bgSample ? { data: bgSample, width: wrapW, height: wrapH } : null
      ))
    if (workerImgData) {
      imgData = workerImgData
    } else {
      await applyLabToneTransferAsync(imgData.data, fgMeanL, scaleL, deltaL, deltaA, deltaB, alphaBlend)
      const data = imgData.data
      if (bgSample) {
        const sxRatio = wrapW / w
        const syRatio = wrapH / h
        for (let y = 0; y < h; y += 1) {
          const by = Math.min(wrapH - 1, (y * syRatio) | 0)
          const row = y * w
          const bRow = by * wrapW
          for (let x = 0; x < w; x += 1) {
            const idx = (row + x) * 4
            const a = data[idx + 3]
            if (a === 0 || a >= 242) continue
            const bx = Math.min(wrapW - 1, (x * sxRatio) | 0)
            const bIdx = (bRow + bx) * 4
            const wrapWeight = ((242 - a) / 242) * 0.24
            const keep = 1 - wrapWeight
            data[idx] = (data[idx] * keep + bgSample[bIdx] * wrapWeight + 0.5) | 0
            data[idx + 1] = (data[idx + 1] * keep + bgSample[bIdx + 1] * wrapWeight + 0.5) | 0
            data[idx + 2] = (data[idx + 2] * keep + bgSample[bIdx + 2] * wrapWeight + 0.5) | 0
          }
        }
      }
    }

    fgCtx.putImageData(imgData, 0, 0)

    compCanvas = new OffscreenCanvas(w, h)
    const compCtx = compCanvas.getContext("2d", { willReadFrequently: true })
    if (!compCtx) throw new Error("Canvas 2D context unavailable.")
    compCtx.imageSmoothingEnabled = true
    compCtx.imageSmoothingQuality = "high"

    let finalSubjectCanvas: OffscreenCanvas = fgCanvas
    let appliedSubjectFit: ForegroundFit | null = null

    if (!bgFit) {
      compCtx.drawImage(bgBitmap, 0, 0, w, h)
    } else {
      const anchorX = bgFit.anchorXRatio * w
      const anchorY = bgFit.anchorYRatio * h
      const shiftX = bgFit.shiftXRatio * w
      const shiftY = bgFit.shiftYRatio * h
      const destX = anchorX + shiftX - anchorX * bgFit.scale
      const destY = anchorY + shiftY - anchorY * bgFit.scale
      const destW = w * bgFit.scale
      const destH = h * bgFit.scale

      // Find the largest w:h rectangle fully covered by BOTH the aligned BG and the 1:1 Subject,
      // then uniformly zoom both BG and Subject by that exact cover factor (zero border gaps, zero edge fill).
      const validLeft = Math.max(0, destX)
      const validTop = Math.max(0, destY)
      const validRight = Math.min(w, destX + destW)
      const validBottom = Math.min(h, destY + destH)
      const availW = Math.max(1, validRight - validLeft)
      const availH = Math.max(1, validBottom - validTop)
      const coverScale = Math.max(1, w / availW, h / availH)
      const cropW = w / coverScale
      const cropH = h / coverScale
      const cropX = Math.max(validLeft, Math.min(validRight - cropW, (validLeft + validRight - cropW) / 2))
      const cropY = Math.max(validTop, Math.min(validBottom - cropH, (validTop + validBottom - cropH) / 2))

      // Draw aligned BG zoomed by coverScale so all 4 edges are 100% real pixels.
      compCtx.drawImage(
        bgBitmap,
        (destX - cropX) * coverScale,
        (destY - cropY) * coverScale,
        destW * coverScale,
        destH * coverScale
      )

      if (coverScale > 1.0001 || Math.abs(cropX) > 0.5 || Math.abs(cropY) > 0.5) {
        alignedFgCanvas = new OffscreenCanvas(w, h)
        const alignedCtx = alignedFgCanvas.getContext("2d", { willReadFrequently: true })
        if (alignedCtx) {
          alignedCtx.imageSmoothingEnabled = true
          alignedCtx.imageSmoothingQuality = "high"
          alignedCtx.drawImage(fgCanvas, cropX, cropY, cropW, cropH, 0, 0, w, h)
          finalSubjectCanvas = alignedFgCanvas
          // Store exact transform so SubjectEraserDialog Restore aligns 1:1 with zero offset.
          appliedSubjectFit = {
            scale: coverScale,
            shiftXRatio: (-cropX * coverScale) / w,
            shiftYRatio: (-cropY * coverScale) / h,
            anchorXRatio: 0,
            anchorYRatio: 0,
          }
        }
      }
    }
    const bgNativeW = bgBitmap.width
    bgBitmap.close()
    bgClosed = true

    const subjectBlob = await finalSubjectCanvas.convertToBlob({ type: "image/webp", quality: 0.94 })

    let bgBlob: Blob | null = null
    if (backgroundSrc.startsWith("data:image/png") || bgFit !== null) {
      const bgOutW = Math.min(w, Math.max(bgNativeW, 1536))
      if (bgOutW < w) {
        const bgOutH = Math.max(1, Math.round((h / w) * bgOutW))
        const bgOutCanvas = new OffscreenCanvas(bgOutW, bgOutH)
        const bgOutCtx = bgOutCanvas.getContext("2d")
        if (bgOutCtx) {
          bgOutCtx.imageSmoothingEnabled = true
          bgOutCtx.imageSmoothingQuality = "high"
          bgOutCtx.drawImage(compCanvas, 0, 0, bgOutW, bgOutH)
          bgBlob = await bgOutCanvas.convertToBlob({ type: "image/jpeg", quality: 0.92 })
        }
        bgOutCanvas.width = 0
        bgOutCanvas.height = 0
      } else {
        bgBlob = await compCanvas.convertToBlob({ type: "image/jpeg", quality: 0.93 })
      }
    }

    compCtx.drawImage(finalSubjectCanvas, 0, 0, w, h)
    fgCanvas.width = 0
    fgCanvas.height = 0
    fgCanvas = null
    if (alignedFgCanvas) {
      alignedFgCanvas.width = 0
      alignedFgCanvas.height = 0
      alignedFgCanvas = null
    }

    const compBlob = await compCanvas.convertToBlob({ type: "image/jpeg", quality: 0.92 })
    compCanvas.width = 0
    compCanvas.height = 0
    compCanvas = null

    const [subjectLayerSrc, compositedSrc, backgroundLayerSrc] = await Promise.all([
      blobToDataUrl(subjectBlob),
      blobToDataUrl(compBlob),
      bgBlob ? blobToDataUrl(bgBlob) : Promise.resolve(backgroundSrc),
    ])

    return { subjectLayerSrc, compositedSrc, backgroundLayerSrc, subjectFit: appliedSubjectFit }
  } finally {
    if (!fgClosed) fgBitmap.close()
    if (!bgClosed) bgBitmap.close()
    if (fgCanvas) {
      fgCanvas.width = 0
      fgCanvas.height = 0
    }
    if (alignedFgCanvas) {
      alignedFgCanvas.width = 0
      alignedFgCanvas.height = 0
    }
    if (compCanvas) {
      compCanvas.width = 0
      compCanvas.height = 0
    }
    if (wrapCanvas) {
      wrapCanvas.width = 0
      wrapCanvas.height = 0
    }
  }
}

/**
 * Matches a full-frame restore canvas to the already-harmonized Subject canvas in Lab space
 * so manually restored limbs/hair/edges seamlessly share the same tone without two-tone seams.
 */
export function matchRestoreCanvasTone(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement
): void {
  const w = sourceCanvas.width
  const h = sourceCanvas.height
  if (w <= 0 || h <= 0 || targetCanvas.width !== w || targetCanvas.height !== h) return

  const maxSample = 256
  const scale = Math.min(1, maxSample / Math.max(w, h))
  const sw = Math.max(16, Math.round(w * scale))
  const sh = Math.max(16, Math.round(h * scale))

  let sCanvas: OffscreenCanvas | null = null
  let tCanvas: OffscreenCanvas | null = null
  try {
    sCanvas = new OffscreenCanvas(sw, sh)
    tCanvas = new OffscreenCanvas(sw, sh)
    const sCtx = sCanvas.getContext("2d", { willReadFrequently: true })
    const tCtx = tCanvas.getContext("2d", { willReadFrequently: true })
    if (!sCtx || !tCtx) return
    sCtx.drawImage(sourceCanvas, 0, 0, sw, sh)
    tCtx.drawImage(targetCanvas, 0, 0, sw, sh)

    const sData = sCtx.getImageData(0, 0, sw, sh).data
    const tData = tCtx.getImageData(0, 0, sw, sh).data

    let sumSL = 0
    let sumSA = 0
    let sumSB = 0
    let sumTL = 0
    let sumTA = 0
    let sumTB = 0
    let count = 0
    const sLabs: number[] = []
    const tLabs: number[] = []

    for (let i = 0; i < tData.length; i += 4) {
      if (tData[i + 3] < 40) continue
      const [sL, sa, sb] = rgbToLab(sData[i], sData[i + 1], sData[i + 2])
      const [tL, ta, tb] = rgbToLab(tData[i], tData[i + 1], tData[i + 2])
      sumSL += sL
      sumSA += sa
      sumSB += sb
      sumTL += tL
      sumTA += ta
      sumTB += tb
      sLabs.push(sL)
      tLabs.push(tL)
      count += 1
    }

    if (count < 16) return
    const meanSL = sumSL / count
    const meanSA = sumSA / count
    const meanSB = sumSB / count
    const meanTL = sumTL / count
    const meanTA = sumTA / count
    const meanTB = sumTB / count

    let varSL = 0
    let varTL = 0
    for (let i = 0; i < count; i += 1) {
      varSL += (sLabs[i] - meanSL) ** 2
      varTL += (tLabs[i] - meanTL) ** 2
    }
    const stdSL = Math.max(1e-3, Math.sqrt(varSL / count))
    const stdTL = Math.max(1e-3, Math.sqrt(varTL / count))
    const scaleL = Math.max(0.85, Math.min(1.2, stdTL / stdSL))
    const deltaL = Math.max(-20, Math.min(20, meanTL - meanSL))
    const deltaA = Math.max(-16, Math.min(16, meanTA - meanSA))
    const deltaB = Math.max(-18, Math.min(18, meanTB - meanSB))

    if (
      Math.abs(deltaL) < 0.25 &&
      Math.abs(deltaA) < 0.25 &&
      Math.abs(deltaB) < 0.25 &&
      Math.abs(scaleL - 1) < 0.015
    ) {
      return
    }

    const srcCtx = sourceCanvas.getContext("2d", { willReadFrequently: true })
    if (!srcCtx) return
    const imgData = srcCtx.getImageData(0, 0, w, h)
    applyLabToneTransferChunk(imgData.data, 0, imgData.data.length, meanSL, scaleL, deltaL, deltaA, deltaB, 1)
    srcCtx.putImageData(imgData, 0, 0)
  } finally {
    if (sCanvas) {
      sCanvas.width = 0
      sCanvas.height = 0
    }
    if (tCanvas) {
      tCanvas.width = 0
      tCanvas.height = 0
    }
  }
}

/**
 * Applies Lab-space luminance/chroma transfer on a slice `[start, end)` of RGBA pixel data.
 */
function applyLabToneTransferChunk(
  data: Uint8ClampedArray,
  start: number,
  end: number,
  meanL: number,
  scaleL: number,
  deltaL: number,
  deltaA: number,
  deltaB: number,
  alphaBlend: number
): void {
  const invAlphaBlend = 1 - alphaBlend
  const u32 = new Uint32Array(data.buffer, data.byteOffset, data.length >>> 2)
  for (let i = start; i < end; i += 4) {
    if (u32[i >>> 2] >>> 24 < 5) continue
    const r0 = data[i]
    const g0 = data[i + 1]
    const b0 = data[i + 2]

    const lr0 = SRGB_TO_LINEAR_LUT[r0]
    const lg0 = SRGB_TO_LINEAR_LUT[g0]
    const lb0 = SRGB_TO_LINEAR_LUT[b0]

    const x0 = (0.4124564 * lr0 + 0.3575761 * lg0 + 0.1804375 * lb0) / 0.95047
    const y0 = 0.2126729 * lr0 + 0.7151522 * lg0 + 0.072175 * lb0
    const z0 = (0.0193339 * lr0 + 0.119192 * lg0 + 0.9503041 * lb0) / 1.08883

    const fx0 = labF(x0)
    const fy0 = labF(y0)
    const fz0 = labF(z0)

    const L = 116 * fy0 - 16
    const a = 500 * (fx0 - fy0)
    const b = 200 * (fy0 - fz0)

    const highlightProtect =
      L > 98
        ? (100 - L) / 2
        : L > 85
          ? deltaL < 0
            ? Math.max(0.35, (100 - L) / 15)
            : Math.max(0.15, (100 - L) / 15)
          : 1
    const lProtect = L < 10 ? L / 10 : highlightProtect
    const nL = Math.max(0, Math.min(100, meanL + (L - meanL) * scaleL + deltaL * lProtect))
    const na = a + deltaA * lProtect
    const nb = b + deltaB * lProtect

    const fy1 = (nL + 16) / 116
    const fx1 = na / 500 + fy1
    const fz1 = fy1 - nb / 200

    const fx3 = fx1 * fx1 * fx1
    const fy3 = fy1 * fy1 * fy1
    const fz3 = fz1 * fz1 * fz1

    const x1 = 0.95047 * (fx3 > 0.008856 ? fx3 : (fx1 - 16 / 116) / 7.787)
    const y1 = fy3 > 0.008856 ? fy3 : (fy1 - 16 / 116) / 7.787
    const z1 = 1.08883 * (fz3 > 0.008856 ? fz3 : (fz1 - 16 / 116) / 7.787)

    const lr1 = 3.2404542 * x1 - 1.5371385 * y1 - 0.4985314 * z1
    const lg1 = -0.969266 * x1 + 1.8760108 * y1 + 0.041556 * z1
    const lb1 = 0.0556434 * x1 - 0.2040259 * y1 + 1.0572252 * z1

    if (alphaBlend >= 1) {
      data[i] = linearToSrgb(lr1)
      data[i + 1] = linearToSrgb(lg1)
      data[i + 2] = linearToSrgb(lb1)
    } else {
      data[i] = (r0 * invAlphaBlend + linearToSrgb(lr1) * alphaBlend + 0.5) | 0
      data[i + 1] = (g0 * invAlphaBlend + linearToSrgb(lg1) * alphaBlend + 0.5) | 0
      data[i + 2] = (b0 * invAlphaBlend + linearToSrgb(lb1) * alphaBlend + 0.5) | 0
    }
  }
}

async function applyLabToneTransferAsync(
  data: Uint8ClampedArray,
  meanL: number,
  scaleL: number,
  deltaL: number,
  deltaA: number,
  deltaB: number,
  alphaBlend: number
): Promise<void> {
  const chunkBytes = data.length > 16_000_000 ? 4_000_000 : data.length
  for (let start = 0; start < data.length; start += chunkBytes) {
    if (start > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    applyLabToneTransferChunk(
      data,
      start,
      Math.min(data.length, start + chunkBytes),
      meanL,
      scaleL,
      deltaL,
      deltaA,
      deltaB,
      alphaBlend
    )
  }
}
