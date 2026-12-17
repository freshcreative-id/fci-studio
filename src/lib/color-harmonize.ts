/**
 * Reinhard et al. (2001) L*a*b* color transfer for harmonizing a transparent
 * subject cutout with its background image in-browser without any ML model.
 */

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

function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = SRGB_TO_LINEAR_LUT[r] ?? 0
  const lg = SRGB_TO_LINEAR_LUT[g] ?? 0
  const lb = SRGB_TO_LINEAR_LUT[b] ?? 0

  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883

  const fx = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116
  const fz = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116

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

interface SubjectAlignment {
  scale: number
  shiftXRatio: number
  shiftYRatio: number
  anchorXRatio: number
  anchorYRatio: number
}

function computeSubjectAlignment(
  fgData: Uint8ClampedArray,
  bgData: Uint8ClampedArray,
  sw: number,
  sh: number
): SubjectAlignment {
  const identity: SubjectAlignment = {
    scale: 1,
    shiftXRatio: 0,
    shiftYRatio: 0,
    anchorXRatio: 0.5,
    anchorYRatio: 0.5,
  }
  const maxShift = 10
  if (sw < 32 || sh < 32 || fgData.length === 0 || bgData.length === 0) {
    return identity
  }

  // Collect opaque foreground sample coordinates (every 2nd pixel) and compute centroid.
  const pts: number[] = []
  let sumX = 0
  let sumY = 0
  for (let y = 2; y < sh - 2; y += 2) {
    for (let x = 2; x < sw - 2; x += 2) {
      const i = (y * sw + x) * 4
      if (fgData[i + 3] >= 200) {
        const lum = fgData[i] * 0.3 + fgData[i + 1] * 0.59 + fgData[i + 2] * 0.11
        pts.push(x, y, lum)
        sumX += x
        sumY += y
      }
    }
  }
  const count = pts.length / 3
  if (count < 150) {
    return identity
  }

  const cx = sumX / count
  const cy = sumY / count

  const evalTransform = (scale: number, dx: number, dy: number, cutoff: number): number => {
    const invScale = 1 / scale
    let err = 0
    for (let p = 0; p < pts.length; p += 3) {
      const bx = Math.round(cx + (pts[p] - cx - dx) * invScale)
      const by = Math.round(cy + (pts[p + 1] - cy - dy) * invScale)
      const clampedX = bx < 0 ? 0 : bx >= sw ? sw - 1 : bx
      const clampedY = by < 0 ? 0 : by >= sh ? sh - 1 : by
      const idx = (clampedY * sw + clampedX) * 4
      const bgLum = bgData[idx] * 0.3 + bgData[idx + 1] * 0.59 + bgData[idx + 2] * 0.11
      err += Math.abs(pts[p + 2] - bgLum)
      if (err >= cutoff) return err
    }
    return err
  }

  const zeroError = evalTransform(1, 0, 0, Number.POSITIVE_INFINITY)
  let bestScale = 1
  let bestDx = 0
  let bestDy = 0
  let bestError = zeroError

  // Coarse pass: uniform scale (0.93..1.07) + shift (-maxShift..maxShift, step 2)
  const scales = [0.93, 0.95, 0.97, 0.985, 1, 1.015, 1.03, 1.05, 1.07]
  for (const s of scales) {
    for (let dy = -maxShift; dy <= maxShift; dy += 2) {
      for (let dx = -maxShift; dx <= maxShift; dx += 2) {
        const err = evalTransform(s, dx, dy, bestError)
        if (err < bestError) {
          bestError = err
          bestScale = s
          bestDx = dx
          bestDy = dy
        }
      }
    }
  }

  // Fine pass: 1px shift + 0.005 scale refinement around coarse winner
  const fineScales = [bestScale - 0.005, bestScale, bestScale + 0.005]
  const baseDx = bestDx
  const baseDy = bestDy
  for (const s of fineScales) {
    if (s < 0.9 || s > 1.1) continue
    for (let dy = baseDy - 1; dy <= baseDy + 1; dy += 1) {
      for (let dx = baseDx - 1; dx <= baseDx + 1; dx += 1) {
        const err = evalTransform(s, dx, dy, bestError)
        if (err < bestError) {
          bestError = err
          bestScale = s
          bestDx = dx
          bestDy = dy
        }
      }
    }
  }

  // Only apply if alignment error improves meaningfully (>6%) over identity.
  if (bestError >= zeroError * 0.94) {
    return identity
  }

  return {
    scale: bestScale,
    shiftXRatio: bestDx / sw,
    shiftYRatio: bestDy / sh,
    anchorXRatio: cx / sw,
    anchorYRatio: cy / sh,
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

async function loadImageBitmap(src: string): Promise<ImageBitmap> {
  const res = await fetch(src)
  const blob = await res.blob()
  return createImageBitmap(blob, { imageOrientation: "from-image" })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob."))
    reader.readAsDataURL(blob)
  })
}

/**
 * Harmonizes a transparent subject cutout to match the color & luminance
 * distribution of the background image, returning updated subject & composited data URLs.
 */
export async function harmonizeSubjectWithBackground(
  subjectSrc: string,
  backgroundSrc: string,
  strength = 0.55
): Promise<{ subjectLayerSrc: string; compositedSrc: string; backgroundLayerSrc: string }> {
  const [fgBitmap, bgBitmap] = await Promise.all([
    loadImageBitmap(subjectSrc),
    loadImageBitmap(backgroundSrc),
  ])

  let fgCanvas: OffscreenCanvas | null = null
  let compCanvas: OffscreenCanvas | null = null
  let fgClosed = false
  let bgClosed = false
  try {
    const { fgData, bgData, sw, sh } = samplePairImageData(fgBitmap, bgBitmap)
    const { fgStats, targetStats } = computeRegionLabStats(fgData, bgData)
    const alignment = computeSubjectAlignment(fgData, bgData, sw, sh)

    const w = fgBitmap.width
    const h = fgBitmap.height

    fgCanvas = new OffscreenCanvas(w, h)
    const fgCtx = fgCanvas.getContext("2d")
    if (!fgCtx) throw new Error("Canvas 2D context unavailable.")
    fgCtx.drawImage(fgBitmap, 0, 0, w, h)
    fgBitmap.close()
    fgClosed = true

    const imgData = fgCtx.getImageData(0, 0, w, h)
    const data = imgData.data

    // Gentle clamped contrast & luminance matching against the AI-relit subject region,
    // with shadow/highlight roll-off protection so skin and blacks stay rich and alive.
    const rawScaleL = targetStats.stdL / fgStats.stdL
    const scaleL = Math.max(0.9, Math.min(1.14, rawScaleL))
    const alphaBlend = Math.max(0, Math.min(1, strength))
    const chromaRatio = 0.68
    const invAlphaBlend = 1 - alphaBlend
    const fgMeanL = fgStats.meanL
    const fgMeanA = fgStats.meanA
    const fgMeanB = fgStats.meanB
    const deltaL = Math.max(-16, Math.min(16, targetStats.meanL - fgMeanL))
    const deltaA = Math.max(-12, Math.min(12, targetStats.meanA - fgMeanA)) * chromaRatio
    const deltaB = Math.max(-14, Math.min(14, targetStats.meanB - fgMeanB)) * chromaRatio

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 5) continue
      const r0 = data[i]
      const g0 = data[i + 1]
      const b0 = data[i + 2]

      const lr0 = SRGB_TO_LINEAR_LUT[r0]
      const lg0 = SRGB_TO_LINEAR_LUT[g0]
      const lb0 = SRGB_TO_LINEAR_LUT[b0]

      const x0 = (0.4124564 * lr0 + 0.3575761 * lg0 + 0.1804375 * lb0) / 0.95047
      const y0 = 0.2126729 * lr0 + 0.7151522 * lg0 + 0.072175 * lb0
      const z0 = (0.0193339 * lr0 + 0.119192 * lg0 + 0.9503041 * lb0) / 1.08883

      const fx0 = x0 > 0.008856 ? Math.cbrt(x0) : 7.787 * x0 + 16 / 116
      const fy0 = y0 > 0.008856 ? Math.cbrt(y0) : 7.787 * y0 + 16 / 116
      const fz0 = z0 > 0.008856 ? Math.cbrt(z0) : 7.787 * z0 + 16 / 116

      const L = 116 * fy0 - 16
      const a = 500 * (fx0 - fy0)
      const b = 200 * (fy0 - fz0)

      // Protect deep blacks (L < 10) and bright speculars (L > 92) from washing out.
      const lProtect = L < 10 ? L / 10 : L > 92 ? (100 - L) / 8 : 1
      const nL = Math.max(0, Math.min(100, fgMeanL + (L - fgMeanL) * scaleL + deltaL * lProtect))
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

      data[i] = (r0 * invAlphaBlend + linearToSrgb(lr1) * alphaBlend + 0.5) | 0
      data[i + 1] = (g0 * invAlphaBlend + linearToSrgb(lg1) * alphaBlend + 0.5) | 0
      data[i + 2] = (b0 * invAlphaBlend + linearToSrgb(lb1) * alphaBlend + 0.5) | 0
    }

    fgCtx.putImageData(imgData, 0, 0)
    const subjectBlob = await fgCanvas.convertToBlob({ type: "image/webp", quality: 0.94 })

    compCanvas = new OffscreenCanvas(w, h)
    const compCtx = compCanvas.getContext("2d")
    if (!compCtx) throw new Error("Canvas 2D context unavailable.")
    compCtx.imageSmoothingEnabled = true
    compCtx.imageSmoothingQuality = "high"
    // Base draw ensures seamless edges if scale < 1 or translation exposes borders.
    compCtx.drawImage(bgBitmap, 0, 0, w, h)
    if (alignment.scale !== 1 || alignment.shiftXRatio !== 0 || alignment.shiftYRatio !== 0) {
      const anchorX = alignment.anchorXRatio * w
      const anchorY = alignment.anchorYRatio * h
      const shiftX = alignment.shiftXRatio * w
      const shiftY = alignment.shiftYRatio * h
      compCtx.save()
      compCtx.translate(anchorX + shiftX, anchorY + shiftY)
      compCtx.scale(alignment.scale, alignment.scale)
      compCtx.translate(-anchorX, -anchorY)
      compCtx.drawImage(bgBitmap, 0, 0, w, h)
      compCtx.restore()
    }
    bgBitmap.close()
    bgClosed = true

    const bgBlob =
      backgroundSrc.startsWith("data:image/png") ||
      alignment.scale !== 1 ||
      alignment.shiftXRatio !== 0 ||
      alignment.shiftYRatio !== 0
        ? await compCanvas.convertToBlob({ type: "image/jpeg", quality: 0.93 })
        : null

    compCtx.drawImage(fgCanvas, 0, 0, w, h)
    fgCanvas.width = 0
    fgCanvas.height = 0
    fgCanvas = null

    const compBlob = await compCanvas.convertToBlob({ type: "image/jpeg", quality: 0.92 })
    compCanvas.width = 0
    compCanvas.height = 0
    compCanvas = null

    const [subjectLayerSrc, compositedSrc, backgroundLayerSrc] = await Promise.all([
      blobToDataUrl(subjectBlob),
      blobToDataUrl(compBlob),
      bgBlob ? blobToDataUrl(bgBlob) : Promise.resolve(backgroundSrc),
    ])

    return { subjectLayerSrc, compositedSrc, backgroundLayerSrc }
  } finally {
    if (!fgClosed) fgBitmap.close()
    if (!bgClosed) bgBitmap.close()
    if (fgCanvas) {
      fgCanvas.width = 0
      fgCanvas.height = 0
    }
    if (compCanvas) {
      compCanvas.width = 0
      compCanvas.height = 0
    }
  }
}
