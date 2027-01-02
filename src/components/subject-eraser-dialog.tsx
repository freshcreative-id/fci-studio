"use client"

import type { PointerEvent as ReactPointerEvent } from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { blobToDataUrl, loadImageBitmap as loadBitmap } from "@/lib/utils"
import { matchRestoreCanvasTone, type ForegroundFit } from "@/lib/color-harmonize"
import { canvasToSam2Rgb1024 } from "@/lib/smart-select"
import { tauriRunSam2Prompt, tauriUnloadSam2 } from "@/lib/tauri-bridge"
import {
  BlendIcon,
  CheckIcon,
  EraserIcon,
  HandIcon,
  LassoIcon,
  LoaderCircleIcon,
  PaintbrushIcon,
  PipetteIcon,
  Redo2Icon,
  RotateCcwIcon,
  SparklesIcon,
  SplineIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"

type BrushMode = "erase" | "blend" | "restore" | "clone" | "lasso" | "pan"
type LassoSubMode = "object" | "freehand" | "polygonal"

type StrokePoint = {
  x: number
  y: number
}

type LassoMaskRegion = {
  rx: number
  ry: number
  rw: number
  rh: number
  maskCanvas: HTMLCanvasElement
}

type BrushStroke = {
  mode:
    | "erase"
    | "blend"
    | "restore"
    | "clone"
    | "lasso-erase"
    | "lasso-erase-outside"
    | "lasso-restore"
    | "lasso-restore-outside"
  size: number
  strength?: number
  feather?: number
  isShadowRestore?: boolean
  cloneOffset?: { dx: number; dy: number }
  points: StrokePoint[]
  maskRegion?: LassoMaskRegion
}

export type InlineEraserBinding = {
  active: boolean
  isLoading: boolean
  hasShadow: boolean
  shadowBlendMode: "normal" | "multiply" | "screen" | "overlay"
  editingExtraId?: string | null
  editTarget: "subject" | "shadow"
  isPanTool: boolean
  isPanning: boolean
  isLassoTool: boolean
  lassoSubMode: LassoSubMode
  lassoPoints: StrokePoint[]
  lassoSelection: StrokePoint[] | null
  lassoHoverPt: StrokePoint | null
  lassoWidth: number
  lassoHeight: number
  attachSubjectCanvas: (el: HTMLCanvasElement | null) => void
  attachShadowCanvas: (el: HTMLCanvasElement | null) => void
  onPointerEnter: (event: ReactPointerEvent<HTMLCanvasElement>) => void
  onPointerDown: (event: ReactPointerEvent<HTMLCanvasElement>) => void
  onPointerMove: (event: ReactPointerEvent<HTMLCanvasElement>) => void
  onPointerUp: () => void
  onPointerLeave: () => void
}

export type UseInlineEdgeEraserOptions = {
  open: boolean
  backgroundSrc?: string
  subjectSrc?: string
  shadowSrc?: string
  shadowOpacity?: number
  shadowEnabled?: boolean
  shadowBlendMode?: "normal" | "multiply" | "screen" | "overlay"
  editingExtraId?: string | null
  shadowRestoreSrc?: string
  onRequestShadowRestoreSrc?: () => Promise<string | null>
  originalSrc?: string
  subjectFit?: ForegroundFit | null
  cutoutOnly?: boolean
  initialEditTarget?: "subject" | "shadow"
  pan: { x: number; y: number }
  onPanChange: (nextPan: { x: number; y: number }) => void
  onApply: (result: {
    subjectLayerSrc: string
    shadowLayerSrc?: string
    shadowEdited?: boolean
    compositedSrc: string
  }) => void | Promise<void>
  onClose: () => void
}

function estimateOriginalToSubjectFit(
  fgBitmap: ImageBitmap,
  fullOrigBitmap: ImageBitmap,
  hintFit?: ForegroundFit | null
): ForegroundFit | null {
  const maxSize = 220
  const scale = Math.min(1, maxSize / Math.max(fgBitmap.width, fgBitmap.height))
  const sw = Math.max(32, Math.round(fgBitmap.width * scale))
  const sh = Math.max(32, Math.round(fgBitmap.height * scale))
  const c = new OffscreenCanvas(sw, sh)
  const ctx = c.getContext("2d")
  if (!ctx) return null

  ctx.clearRect(0, 0, sw, sh)
  ctx.drawImage(fgBitmap, 0, 0, sw, sh)
  const fgData = ctx.getImageData(0, 0, sw, sh).data

  ctx.clearRect(0, 0, sw, sh)
  ctx.drawImage(fullOrigBitmap, 0, 0, sw, sh)
  const origData = ctx.getImageData(0, 0, sw, sh).data

  const samples: number[] = []
  let sumX = 0
  let sumY = 0
  let count = 0
  for (let y = 0; y < sh; y += 3) {
    for (let x = 0; x < sw; x += 3) {
      const idx = (y * sw + x) * 4
      if (fgData[idx + 3] >= 220) {
        samples.push(x, y)
        sumX += x
        sumY += y
        count += 1
      }
    }
  }
  if (count < 40) return null
  const cx = sumX / count
  const cy = sumY / count

  const scoreCandidate = (s: number, dx: number, dy: number, stride = 2): number => {
    let err = 0
    let used = 0
    for (let i = 0; i < samples.length; i += stride) {
      const px = samples[i]
      const py = samples[i + 1]
      const ox = Math.round(cx + (px - cx - dx) / s)
      const oy = Math.round(cy + (py - cy - dy) / s)
      if (ox < 0 || ox >= sw || oy < 0 || oy >= sh) continue
      const fIdx = (py * sw + px) * 4
      const oIdx = (oy * sw + ox) * 4
      err +=
        Math.abs(fgData[fIdx] - origData[oIdx]) +
        Math.abs(fgData[fIdx + 1] - origData[oIdx + 1]) +
        Math.abs(fgData[fIdx + 2] - origData[oIdx + 2])
      used += 1
    }
    const minUsed = Math.max(12, (samples.length / stride) * 0.45)
    return used >= minUsed ? err / used : Number.POSITIVE_INFINITY
  }

  const zeroErr = scoreCandidate(1, 0, 0, 2)
  let bestErr = zeroErr
  let bestS = 1
  let bestDx = 0
  let bestDy = 0

  if (hintFit) {
    const hS = hintFit.scale
    const hDx =
      (hintFit.shiftXRatio + (1 - hS) * (cx / sw - hintFit.anchorXRatio)) * sw
    const hDy =
      (hintFit.shiftYRatio + (1 - hS) * (cy / sh - hintFit.anchorYRatio)) * sh
    const hintErr = scoreCandidate(hS, hDx, hDy, 2)
    if (hintErr < bestErr) {
      bestErr = hintErr
      bestS = hS
      bestDx = hDx
      bestDy = hDy
    }
  }

  // Coarse search across both shrunk (0.55x) and enlarged (1.30x) + ±25% shift
  const coarseStride = Math.max(2, Math.floor(samples.length / 160) * 2)
  const maxShiftX = Math.round(sw * 0.25)
  const maxShiftY = Math.round(sh * 0.25)
  const stepX = Math.max(2, Math.round(sw * 0.035))
  const stepY = Math.max(2, Math.round(sh * 0.035))
  let coarseBestErr = scoreCandidate(1, 0, 0, coarseStride)
  let coarseS = 1
  let coarseDx = 0
  let coarseDy = 0

  for (let s = 0.55; s <= 1.31; s += 0.05) {
    for (let dy = -maxShiftY; dy <= maxShiftY; dy += stepY) {
      for (let dx = -maxShiftX; dx <= maxShiftX; dx += stepX) {
        const err = scoreCandidate(s, dx, dy, coarseStride)
        if (err < coarseBestErr) {
          coarseBestErr = err
          coarseS = s
          coarseDx = dx
          coarseDy = dy
        }
      }
    }
  }

  // Fine refinement around the coarse winner using all sampled pixels
  for (let s = Math.max(0.5, coarseS - 0.04); s <= Math.min(1.36, coarseS + 0.04); s += 0.01) {
    for (let dy = coarseDy - stepY; dy <= coarseDy + stepY; dy += 1) {
      for (let dx = coarseDx - stepX; dx <= coarseDx + stepX; dx += 1) {
        const err = scoreCandidate(s, dx, dy, 2)
        if (err < bestErr) {
          bestErr = err
          bestS = s
          bestDx = dx
          bestDy = dy
        }
      }
    }
  }

  if (bestErr >= zeroErr * 0.98) return null
  return {
    scale: bestS,
    shiftXRatio: bestDx / sw,
    shiftYRatio: bestDy / sh,
    anchorXRatio: cx / sw,
    anchorYRatio: cy / sh,
  }
}

let cloneStampCanvas: HTMLCanvasElement | null = null

function getCloneStampCanvas(diam: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null
  if (!cloneStampCanvas) {
    cloneStampCanvas = document.createElement("canvas")
  }
  const size = Math.max(4, Math.ceil(diam))
  if (cloneStampCanvas.width !== size) cloneStampCanvas.width = size
  if (cloneStampCanvas.height !== size) cloneStampCanvas.height = size
  return cloneStampCanvas
}

/**
 * Auto Object Selection inside a rough user-drawn polygon:
 * samples center object colors vs rim/background colors on a fast <=160px ROI grid,
 * grows the main foreground region, and traces its tight contour for Marching Ants.
 */
function autoSelectObjectContour(
  poly: StrokePoint[],
  sourceCanvas: HTMLCanvasElement
): { contour: StrokePoint[]; maskRegion?: LassoMaskRegion } {
  if (poly.length < 3) return { contour: poly }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of poly) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  const pad = 4
  const rx = Math.max(0, Math.floor(minX - pad))
  const ry = Math.max(0, Math.floor(minY - pad))
  const rw = Math.min(sourceCanvas.width - rx, Math.ceil(maxX - minX + pad * 2))
  const rh = Math.min(sourceCanvas.height - ry, Math.ceil(maxY - minY + pad * 2))
  if (rw < 8 || rh < 8) return { contour: poly }

  const maxGrid = 144
  const scale = Math.min(1, maxGrid / Math.max(rw, rh))
  const gw = Math.max(12, Math.round(rw * scale))
  const gh = Math.max(12, Math.round(rh * scale))

  const roiCanvas = document.createElement("canvas")
  roiCanvas.width = gw
  roiCanvas.height = gh
  const rCtx = roiCanvas.getContext("2d", { willReadFrequently: true })
  if (!rCtx) return poly
  rCtx.drawImage(sourceCanvas, rx, ry, rw, rh, 0, 0, gw, gh)
  const imgData = rCtx.getImageData(0, 0, gw, gh).data

  // Rasterize user polygon onto the grid
  const polyMaskCanvas = document.createElement("canvas")
  polyMaskCanvas.width = gw
  polyMaskCanvas.height = gh
  const pCtx = polyMaskCanvas.getContext("2d", { willReadFrequently: true })
  if (!pCtx) return poly
  pCtx.fillStyle = "#ffffff"
  pCtx.beginPath()
  pCtx.moveTo((poly[0].x - rx) * scale, (poly[0].y - ry) * scale)
  for (let i = 1; i < poly.length; i += 1) {
    pCtx.lineTo((poly[i].x - rx) * scale, (poly[i].y - ry) * scale)
  }
  pCtx.closePath()
  pCtx.fill()
  const polyAlpha = pCtx.getImageData(0, 0, gw, gh).data

  const n = gw * gh
  const inside = new Uint8Array(n)
  let sumX = 0
  let sumY = 0
  let inCount = 0
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      const i = y * gw + x
      if (polyAlpha[i * 4] > 128 && imgData[i * 4 + 3] > 20) {
        inside[i] = 1
        sumX += x
        sumY += y
        inCount += 1
      }
    }
  }
  if (inCount < 16) {
    roiCanvas.width = 0
    polyMaskCanvas.width = 0
    return { contour: poly }
  }

  const cx = sumX / inCount
  const cy = sumY / inCount
  const maxR = Math.hypot(gw * 0.5, gh * 0.5)

  // Sample core (center) colors vs outer rim colors
  const fgSamples: Array<[number, number, number]> = []
  const bgSamples: Array<[number, number, number]> = []
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      const i = y * gw + x
      if (!inside[i]) continue
      const d = Math.hypot(x - cx, y - cy) / maxR
      const o = i * 4
      const rgb: [number, number, number] = [imgData[o], imgData[o + 1], imgData[o + 2]]
      if (d <= 0.36 && fgSamples.length < 180) {
        fgSamples.push(rgb)
      } else if (d >= 0.62 && bgSamples.length < 180) {
        bgSamples.push(rgb)
      }
    }
  }
  if (fgSamples.length < 4) {
    roiCanvas.width = 0
    polyMaskCanvas.width = 0
    return { contour: poly }
  }

  // Subsample representative prototypes (max 16) for fast distance checks
  const stepFg = Math.max(1, Math.floor(fgSamples.length / 16))
  const fgProtos = fgSamples.filter((_, idx) => idx % stepFg === 0)
  const stepBg = Math.max(1, Math.floor(bgSamples.length / 16))
  const bgProtos = bgSamples.filter((_, idx) => idx % stepBg === 0)

  const minColorDist = (r: number, g: number, b: number, protos: Array<[number, number, number]>) => {
    let best = Infinity
    for (const pr of protos) {
      const d = Math.hypot(r - pr[0], g - pr[1], b - pr[2])
      if (d < best) best = d
    }
    return best
  }

  const fgMask = new Uint8Array(n)
  for (let i = 0; i < n; i += 1) {
    if (!inside[i]) continue
    const o = i * 4
    const dFg = minColorDist(imgData[o], imgData[o + 1], imgData[o + 2], fgProtos)
    const dBg = bgProtos.length > 0 ? minColorDist(imgData[o], imgData[o + 1], imgData[o + 2], bgProtos) : 999
    if (dFg <= 58 || (dFg < dBg * 0.92 && dFg <= 115)) {
      fgMask[i] = 1
    }
  }

  // 1-pass majority smoothing to close small gaps inside object
  const smoothed = new Uint8Array(n)
  for (let y = 1; y < gh - 1; y += 1) {
    for (let x = 1; x < gw - 1; x += 1) {
      const i = y * gw + x
      if (!inside[i]) continue
      let votes = fgMask[i] ? 2 : 0
      if (fgMask[i - 1]) votes += 1
      if (fgMask[i + 1]) votes += 1
      if (fgMask[i - gw]) votes += 1
      if (fgMask[i + gw]) votes += 1
      if (votes >= 3) smoothed[i] = 1
    }
  }

  // Find seed near centroid and flood-fill largest connected component
  let seed = -1
  let bestSeedDist = Infinity
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      const i = y * gw + x
      if (!smoothed[i]) continue
      const d = Math.hypot(x - cx, y - cy)
      if (d < bestSeedDist) {
        bestSeedDist = d
        seed = i
      }
    }
  }
  if (seed === -1) {
    roiCanvas.width = 0
    polyMaskCanvas.width = 0
    return { contour: poly }
  }

  const comp = new Uint8Array(n)
  const queue = [seed]
  comp[seed] = 1
  let qHead = 0
  let compCount = 0
  let compSumX = 0
  let compSumY = 0
  while (qHead < queue.length) {
    const cur = queue[qHead++]
    const x = cur % gw
    const y = (cur - x) / gw
    compCount += 1
    compSumX += x
    compSumY += y
    const neighbors = [
      x > 0 ? cur - 1 : -1,
      x + 1 < gw ? cur + 1 : -1,
      y > 0 ? cur - gw : -1,
      y + 1 < gh ? cur + gw : -1,
    ]
    for (const nb of neighbors) {
      if (nb >= 0 && smoothed[nb] && !comp[nb]) {
        comp[nb] = 1
        queue.push(nb)
      }
    }
  }
  roiCanvas.width = 0
  polyMaskCanvas.width = 0

  if (compCount < 12) return { contour: poly }

  // 1px morphological dilate so dark anti-aliased edge fringes are included cleanly
  const dilated = new Uint8Array(comp)
  for (let y = 1; y < gh - 1; y += 1) {
    for (let x = 1; x < gw - 1; x += 1) {
      const i = y * gw + x
      if (comp[i]) continue
      if (comp[i - 1] || comp[i + 1] || comp[i - gw] || comp[i + gw]) {
        dilated[i] = 1
      }
    }
  }

  // Build compact <=144px alpha mask canvas (only ~20KB) for pixel-accurate Erase/Restore
  const maskCanvas = document.createElement("canvas")
  maskCanvas.width = gw
  maskCanvas.height = gh
  const mCtx = maskCanvas.getContext("2d")
  if (mCtx) {
    const mImg = mCtx.createImageData(gw, gh)
    for (let i = 0; i < n; i += 1) {
      if (dilated[i]) {
        const o = i * 4
        mImg.data[o] = 255
        mImg.data[o + 1] = 255
        mImg.data[o + 2] = 255
        mImg.data[o + 3] = 255
      }
    }
    mCtx.putImageData(mImg, 0, 0)
  }

  // Trace outer boundary points ordered by angle around component centroid
  const ocx = compSumX / compCount
  const ocy = compSumY / compCount
  const bins = 96
  const maxBinDist = new Float32Array(bins).fill(-1)
  const maxBinPt: Array<StrokePoint | null> = new Array(bins).fill(null)

  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      const i = y * gw + x
      if (!dilated[i]) continue
      const isEdge =
        x === 0 ||
        x === gw - 1 ||
        y === 0 ||
        y === gh - 1 ||
        !dilated[i - 1] ||
        !dilated[i + 1] ||
        !dilated[i - gw] ||
        !dilated[i + gw]
      if (!isEdge) continue
      const ang = Math.atan2(y - ocy, x - ocx)
      const normAng = ang < 0 ? ang + Math.PI * 2 : ang
      const bin = Math.min(bins - 1, Math.floor((normAng / (Math.PI * 2)) * bins))
      const dist = Math.hypot(x - ocx, y - ocy)
      if (dist > maxBinDist[bin]) {
        maxBinDist[bin] = dist
        maxBinPt[bin] = {
          x: rx + (x + 0.5) / scale,
          y: ry + (y + 0.5) / scale,
        }
      }
    }
  }

  const contour = maxBinPt.filter((p): p is StrokePoint => p !== null)
  return {
    contour: contour.length >= 4 ? contour : poly,
    maskRegion: { rx, ry, rw, rh, maskCanvas },
  }
}

function sam2Mask256ToRegion(
  maskBytes: Uint8Array,
  targetW: number,
  targetH: number
): { contour: StrokePoint[]; maskRegion: LassoMaskRegion } | null {
  const S = 256
  if (maskBytes.length < S * S) return null
  const maskCanvas = document.createElement("canvas")
  maskCanvas.width = S
  maskCanvas.height = S
  const mCtx = maskCanvas.getContext("2d", { willReadFrequently: true })
  if (!mCtx) return null
  const img = mCtx.createImageData(S, S)
  const d = img.data
  const n = S * S

  const bin = new Uint8Array(n)
  let sumX = 0
  let sumY = 0
  let count = 0
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = y * S + x
      if (maskBytes[i] >= 128) {
        bin[i] = 1
        sumX += x
        sumY += y
        count += 1
      }
    }
  }
  if (count < 8) {
    maskCanvas.width = 0
    maskCanvas.height = 0
    return null
  }

  // 1px morphological dilate so dark anti-aliased edge fringes are cleanly covered
  const dilated = new Uint8Array(bin)
  for (let y = 1; y < S - 1; y += 1) {
    for (let x = 1; x < S - 1; x += 1) {
      const i = y * S + x
      if (bin[i]) continue
      if (bin[i - 1] || bin[i + 1] || bin[i - S] || bin[i + S]) {
        dilated[i] = 1
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (dilated[i]) {
      const o = i * 4
      d[o] = 255
      d[o + 1] = 255
      d[o + 2] = 255
      d[o + 3] = 255
    }
  }
  mCtx.putImageData(img, 0, 0)

  const ocx = sumX / count
  const ocy = sumY / count
  const bins = 96
  const maxBinDist = new Float32Array(bins).fill(-1)
  const maxBinPt: Array<StrokePoint | null> = new Array(bins).fill(null)

  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = y * S + x
      if (!dilated[i]) continue
      const isEdge =
        x === 0 ||
        x === S - 1 ||
        y === 0 ||
        y === S - 1 ||
        !dilated[i - 1] ||
        !dilated[i + 1] ||
        !dilated[i - S] ||
        !dilated[i + S]
      if (!isEdge) continue
      const ang = Math.atan2(y - ocy, x - ocx)
      const normAng = ang < 0 ? ang + Math.PI * 2 : ang
      const binIdx = Math.min(bins - 1, Math.floor((normAng / (Math.PI * 2)) * bins))
      const dist = Math.hypot(x - ocx, y - ocy)
      if (dist > maxBinDist[binIdx]) {
        maxBinDist[binIdx] = dist
        maxBinPt[binIdx] = {
          x: ((x + 0.5) / S) * targetW,
          y: ((y + 0.5) / S) * targetH,
        }
      }
    }
  }

  const contour = maxBinPt.filter((p): p is StrokePoint => p !== null)
  if (contour.length < 4) {
    maskCanvas.width = 0
    maskCanvas.height = 0
    return null
  }
  return {
    contour,
    maskRegion: { rx: 0, ry: 0, rw: targetW, rh: targetH, maskCanvas },
  }
}

function paintStroke(
  ctx: CanvasRenderingContext2D,
  origSubject: HTMLCanvasElement,
  stroke: BrushStroke,
  mirrorCtx?: CanvasRenderingContext2D | null
) {
  if (stroke.points.length === 0) return

  if (
    stroke.mode === "lasso-erase" ||
    stroke.mode === "lasso-erase-outside" ||
    stroke.mode === "lasso-restore" ||
    stroke.mode === "lasso-restore-outside"
  ) {
    const feather = Math.max(0, Math.min(24, stroke.size || 0))
    if (stroke.mode === "lasso-restore-outside") {
      if (!stroke.maskRegion && stroke.points.length < 3) return
      const invCanvas = document.createElement("canvas")
      invCanvas.width = ctx.canvas.width
      invCanvas.height = ctx.canvas.height
      const mCtx = invCanvas.getContext("2d")
      if (mCtx) {
        mCtx.fillStyle = "#000000"
        mCtx.fillRect(0, 0, invCanvas.width, invCanvas.height)
        mCtx.globalCompositeOperation = "destination-out"
        if (feather > 0) mCtx.filter = `blur(${feather}px)`
        if (stroke.maskRegion) {
          const { rx, ry, rw, rh, maskCanvas } = stroke.maskRegion
          mCtx.imageSmoothingEnabled = true
          mCtx.imageSmoothingQuality = "high"
          mCtx.drawImage(maskCanvas, rx, ry, rw, rh)
        } else {
          mCtx.beginPath()
          mCtx.moveTo(stroke.points[0].x, stroke.points[0].y)
          for (let i = 1; i < stroke.points.length; i += 1) {
            mCtx.lineTo(stroke.points[i].x, stroke.points[i].y)
          }
          mCtx.closePath()
          mCtx.fill()
        }
        mCtx.filter = "none"
        ctx.save()
        ctx.globalCompositeOperation = "destination-out"
        ctx.drawImage(invCanvas, 0, 0)
        mCtx.globalCompositeOperation = "source-in"
        mCtx.drawImage(origSubject, 0, 0)
        ctx.globalCompositeOperation = "lighter"
        ctx.drawImage(invCanvas, 0, 0)
        ctx.restore()
      }
      invCanvas.width = 0
      invCanvas.height = 0
      return
    }
    if (stroke.maskRegion) {
      const { rx, ry, rw, rh, maskCanvas } = stroke.maskRegion
      if (stroke.mode === "lasso-erase" || stroke.mode === "lasso-erase-outside") {
        ctx.save()
        if (feather > 0) ctx.filter = `blur(${feather}px)`
        ctx.globalCompositeOperation =
          stroke.mode === "lasso-erase-outside" ? "destination-in" : "destination-out"
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = "high"
        ctx.drawImage(maskCanvas, rx, ry, rw, rh)
        ctx.restore()
      } else {
        const pad = feather > 0 ? Math.ceil(feather * 2) : 0
        const px = Math.max(0, rx - pad)
        const py = Math.max(0, ry - pad)
        const pw = Math.min(ctx.canvas.width - px, rw + (rx - px) + pad)
        const ph = Math.min(ctx.canvas.height - py, rh + (ry - py) + pad)
        const tmp = document.createElement("canvas")
        tmp.width = pw
        tmp.height = ph
        const tCtx = tmp.getContext("2d")
        if (tCtx) {
          if (feather > 0) tCtx.filter = `blur(${feather}px)`
          tCtx.drawImage(maskCanvas, rx - px, ry - py, rw, rh)
          tCtx.filter = "none"
          ctx.save()
          ctx.globalCompositeOperation = "destination-out"
          ctx.drawImage(tmp, px, py)
          tCtx.globalCompositeOperation = "source-in"
          tCtx.drawImage(origSubject, px, py, pw, ph, 0, 0, pw, ph)
          ctx.globalCompositeOperation = "lighter"
          ctx.drawImage(tmp, px, py)
          ctx.restore()
        }
        tmp.width = 0
        tmp.height = 0
      }
      return
    }
    if (stroke.points.length < 3) return
    if (feather === 0) {
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y)
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y)
      }
      ctx.closePath()
      if (stroke.mode === "lasso-erase" || stroke.mode === "lasso-erase-outside") {
        ctx.globalCompositeOperation =
          stroke.mode === "lasso-erase-outside" ? "destination-in" : "destination-out"
        ctx.fillStyle = "#000000"
        ctx.fill()
      } else {
        ctx.clip()
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
        ctx.globalCompositeOperation = "source-over"
        ctx.drawImage(origSubject, 0, 0)
      }
      ctx.restore()
      return
    }

    const maskCanvas = document.createElement("canvas")
    maskCanvas.width = ctx.canvas.width
    maskCanvas.height = ctx.canvas.height
    const mCtx = maskCanvas.getContext("2d")
    if (!mCtx) return
    mCtx.filter = `blur(${feather}px)`
    mCtx.fillStyle = "#000000"
    mCtx.beginPath()
    mCtx.moveTo(stroke.points[0].x, stroke.points[0].y)
    for (let i = 1; i < stroke.points.length; i += 1) {
      mCtx.lineTo(stroke.points[i].x, stroke.points[i].y)
    }
    mCtx.closePath()
    mCtx.fill()

    if (stroke.mode === "lasso-erase" || stroke.mode === "lasso-erase-outside") {
      ctx.save()
      ctx.globalCompositeOperation =
        stroke.mode === "lasso-erase-outside" ? "destination-in" : "destination-out"
      ctx.drawImage(maskCanvas, 0, 0)
      ctx.restore()
    } else {
      ctx.save()
      ctx.globalCompositeOperation = "destination-out"
      ctx.drawImage(maskCanvas, 0, 0)
      mCtx.filter = "none"
      mCtx.globalCompositeOperation = "source-in"
      mCtx.drawImage(origSubject, 0, 0)
      ctx.globalCompositeOperation = "lighter"
      ctx.drawImage(maskCanvas, 0, 0)
      ctx.restore()
    }
    maskCanvas.width = 0
    maskCanvas.height = 0
    return
  }

  if (stroke.mode === "clone" && stroke.cloneOffset) {
    const radius = stroke.size / 2
    const diam = Math.max(4, Math.ceil(stroke.size))
    const strength = Math.max(10, Math.min(100, stroke.strength ?? 80)) / 100
    const stamp = getCloneStampCanvas(diam)
    const sCtx = stamp?.getContext("2d")
    if (!stamp || !sCtx) return
    const { dx, dy } = stroke.cloneOffset
    const stepSpacing = Math.max(1.5, radius * 0.2)

    ctx.save()
    ctx.globalCompositeOperation = "source-over"
    for (let i = 0; i < stroke.points.length; i += 1) {
      const a = stroke.points[i]
      const prev = i > 0 ? stroke.points[i - 1] : a
      const dist = Math.hypot(a.x - prev.x, a.y - prev.y)
      const steps = Math.max(1, Math.ceil(dist / stepSpacing))
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps
        const cx = prev.x + (a.x - prev.x) * t
        const cy = prev.y + (a.y - prev.y) * t
        const sx = cx + dx - radius
        const sy = cy + dy - radius

        sCtx.clearRect(0, 0, diam, diam)
        sCtx.globalCompositeOperation = "source-over"
        sCtx.drawImage(origSubject, sx, sy, diam, diam, 0, 0, diam, diam)

        sCtx.globalCompositeOperation = "destination-in"
        const r = diam / 2
        const grad = sCtx.createRadialGradient(r, r, 0, r, r, r)
        grad.addColorStop(0, `rgba(0,0,0,${strength.toFixed(3)})`)
        grad.addColorStop(0.55, `rgba(0,0,0,${(strength * 0.72).toFixed(3)})`)
        grad.addColorStop(1, "rgba(0,0,0,0)")
        sCtx.fillStyle = grad
        sCtx.fillRect(0, 0, diam, diam)

        ctx.drawImage(stamp, cx - radius, cy - radius, diam, diam)
      }
    }
    ctx.restore()
    return
  }

  if (stroke.mode === "erase" || stroke.mode === "blend") {
    const isBlend = stroke.mode === "blend"
    const baseRadius = stroke.size / 2
    const strength = Math.max(10, Math.min(100, stroke.strength ?? 50)) / 100
    const flowT = isBlend ? 0 : Math.max(0, Math.min(0.95, (stroke.strength ?? 0) / 100))
    const featherT = Math.max(0, Math.min(1, (stroke.feather ?? (isBlend ? 65 : 0)) / 100))
    const radius = isBlend ? baseRadius * (1 + 0.55 * featherT) : baseRadius * (1 + 0.25 * featherT)
    const innerRadius = isBlend ? 0 : radius * 0.28 * (1 - Math.max(flowT, featherT))
    const centerAlpha = isBlend
      ? 0.015 + strength * 0.075
      : Math.max(0.03, 1 - flowT)

    ctx.save()
    ctx.globalCompositeOperation = "destination-out"
    for (let i = 0; i < stroke.points.length; i += 1) {
      const a = stroke.points[i]
      const prev = i > 0 ? stroke.points[i - 1] : a
      const dist = Math.hypot(a.x - prev.x, a.y - prev.y)
      const stepSpacing = isBlend
        ? Math.max(1.5, radius * 0.14)
        : flowT > 0 || featherT > 0
          ? Math.max(1.5, radius * 0.16)
          : Math.max(2, radius * 0.25)
      const steps = Math.max(1, Math.ceil(dist / stepSpacing))
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps
        const cx = prev.x + (a.x - prev.x) * t
        const cy = prev.y + (a.y - prev.y) * t
        const grad = ctx.createRadialGradient(cx, cy, innerRadius, cx, cy, radius)
        if (isBlend) {
          grad.addColorStop(0, `rgba(0,0,0,${centerAlpha.toFixed(3)})`)
          grad.addColorStop(0.25, `rgba(0,0,0,${(centerAlpha * 0.72).toFixed(3)})`)
          grad.addColorStop(0.5, `rgba(0,0,0,${(centerAlpha * 0.36).toFixed(3)})`)
          grad.addColorStop(0.75, `rgba(0,0,0,${(centerAlpha * 0.11).toFixed(3)})`)
          grad.addColorStop(1, "rgba(0,0,0,0)")
        } else if (featherT > 0) {
          grad.addColorStop(0, `rgba(0,0,0,${centerAlpha.toFixed(3)})`)
          grad.addColorStop(Math.max(0.15, 0.55 - featherT * 0.3), `rgba(0,0,0,${(centerAlpha * (1 - featherT * 0.55)).toFixed(3)})`)
          grad.addColorStop(1, "rgba(0,0,0,0)")
        } else {
          grad.addColorStop(0, `rgba(0,0,0,${centerAlpha})`)
          grad.addColorStop(1, "rgba(0,0,0,0)")
        }
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, radius, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
    return
  }

  if (
    stroke.isShadowRestore &&
    !(stroke.strength && stroke.strength > 0) &&
    !(stroke.feather && stroke.feather > 0)
  ) {
    // Shadow Restore: single-pass Uint32Array pixel copy with mirrorCtx blit (0 GPU stall, 0 donut rings)
    const origCtx = origSubject.getContext("2d", { willReadFrequently: true })
    if (!origCtx) return
    const radius = stroke.size / 2
    const r2 = radius * radius
    const pad = 1
    for (let i = 0; i < stroke.points.length; i += 1) {
      const a = stroke.points[i]
      const prev = i > 0 ? stroke.points[i - 1] : a
      const minX = Math.max(0, Math.floor(Math.min(prev.x, a.x) - radius - pad))
      const minY = Math.max(0, Math.floor(Math.min(prev.y, a.y) - radius - pad))
      const maxX = Math.min(ctx.canvas.width, Math.ceil(Math.max(prev.x, a.x) + radius + pad))
      const maxY = Math.min(ctx.canvas.height, Math.ceil(Math.max(prev.y, a.y) + radius + pad))
      const bw = maxX - minX
      const bh = maxY - minY
      if (bw <= 0 || bh <= 0) continue

      const dstImg = ctx.getImageData(minX, minY, bw, bh)
      const dst32 = new Uint32Array(dstImg.data.buffer)
      const src32 = new Uint32Array(origCtx.getImageData(minX, minY, bw, bh).data.buffer)
      const segDx = a.x - prev.x
      const segDy = a.y - prev.y
      const segLen2 = segDx * segDx + segDy * segDy

      for (let y = 0; y < bh; y += 1) {
        const py = minY + y + 0.5
        const rowOff = y * bw
        if (segLen2 <= 0.25) {
          const dy = py - a.y
          const rem = r2 - dy * dy
          if (rem <= 0) continue
          const hw = Math.sqrt(rem)
          const x0 = Math.max(0, Math.ceil(a.x - hw - minX - 0.5))
          const x1 = Math.min(bw - 1, Math.floor(a.x + hw - minX - 0.5))
          for (let x = x0; x <= x1; x += 1) {
            dst32[rowOff + x] = src32[rowOff + x]
          }
        } else {
          for (let x = 0; x < bw; x += 1) {
            const px = minX + x + 0.5
            let t = ((px - prev.x) * segDx + (py - prev.y) * segDy) / segLen2
            if (t < 0) t = 0
            else if (t > 1) t = 1
            const dx = px - (prev.x + segDx * t)
            const dy = py - (prev.y + segDy * t)
            if (dx * dx + dy * dy <= r2) {
              dst32[rowOff + x] = src32[rowOff + x]
            }
          }
        }
      }
      ctx.putImageData(dstImg, minX, minY)
      if (mirrorCtx) {
        mirrorCtx.putImageData(dstImg, minX, minY)
      }
    }
    return
  }

  // Subject (or feathered Shadow) Restore mode: fast GPU radial stamp (zero getImageData stall).
  const flowT = Math.max(0, Math.min(0.95, (stroke.strength ?? 0) / 100))
  const featherT = Math.max(0, Math.min(1, (stroke.feather ?? 0) / 100))
  const flowAlpha = Math.max(0.03, 1 - flowT)
  const radius = stroke.size / 2
  const diam = Math.max(4, Math.ceil(stroke.size))
  const stamp = getCloneStampCanvas(diam)
  const sCtx = stamp?.getContext("2d")
  if (!stamp || !sCtx) return
  const stepSpacing =
    flowT > 0 || featherT > 0 ? Math.max(1.5, radius * 0.16) : Math.max(2, radius * 0.25)

  ctx.save()
  ctx.globalCompositeOperation = "source-over"
  for (let i = 0; i < stroke.points.length; i += 1) {
    const a = stroke.points[i]
    const prev = i > 0 ? stroke.points[i - 1] : a
    const dist = Math.hypot(a.x - prev.x, a.y - prev.y)
    const steps = Math.max(1, Math.ceil(dist / stepSpacing))
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps
      const cx = prev.x + (a.x - prev.x) * t
      const cy = prev.y + (a.y - prev.y) * t
      const sx = cx - radius
      const sy = cy - radius

      sCtx.clearRect(0, 0, diam, diam)
      sCtx.globalCompositeOperation = "source-over"
      sCtx.drawImage(origSubject, sx, sy, diam, diam, 0, 0, diam, diam)

      sCtx.globalCompositeOperation = "destination-in"
      const r = diam / 2
      const grad = sCtx.createRadialGradient(
        r,
        r,
        r * 0.72 * (1 - Math.max(flowT, featherT)),
        r,
        r,
        r
      )
      grad.addColorStop(0, `rgba(0,0,0,${flowAlpha.toFixed(3)})`)
      if (featherT > 0) {
        grad.addColorStop(
          Math.max(0.15, 0.55 - featherT * 0.3),
          `rgba(0,0,0,${(flowAlpha * (1 - featherT * 0.55)).toFixed(3)})`
        )
      }
      grad.addColorStop(1, "rgba(0,0,0,0)")
      sCtx.fillStyle = grad
      sCtx.fillRect(0, 0, diam, diam)

      ctx.drawImage(stamp, sx, sy, diam, diam)
    }
  }
  ctx.restore()
}

export function useInlineEdgeEraser({
  open,
  backgroundSrc,
  subjectSrc,
  shadowSrc,
  shadowOpacity = 100,
  shadowEnabled = true,
  shadowBlendMode = "multiply",
  editingExtraId = null,
  shadowRestoreSrc,
  onRequestShadowRestoreSrc,
  originalSrc,
  subjectFit,
  cutoutOnly = false,
  initialEditTarget = "subject",
  pan,
  onPanChange,
  onApply,
  onClose,
}: UseInlineEdgeEraserOptions) {
  const displaySubjectRef = useRef<HTMLCanvasElement | null>(null)
  const displayShadowRef = useRef<HTMLCanvasElement | null>(null)
  const workSubjectRef = useRef<HTMLCanvasElement | null>(null)
  const workShadowRef = useRef<HTMLCanvasElement | null>(null)
  const origSubjectRef = useRef<HTMLCanvasElement | null>(null)
  const origShadowRef = useRef<HTMLCanvasElement | null>(null)
  const restoreSourceRef = useRef<HTMLCanvasElement | null>(null)
  const shadowRestoreSourceRef = useRef<HTMLCanvasElement | null>(null)
  const bgBitmapRef = useRef<ImageBitmap | null>(null)
  const onRequestShadowRestoreRef = useRef(onRequestShadowRestoreSrc)
  useEffect(() => {
    onRequestShadowRestoreRef.current = onRequestShadowRestoreSrc
  }, [onRequestShadowRestoreSrc])
  const panStateRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null)
  const cloneSourceRef = useRef<StrokePoint | null>(null)
  const [hasCloneSource, setHasCloneSource] = useState(false)
  const activeStrokeRef = useRef<BrushStroke | null>(null)
  const shadowRestoreRafRef = useRef<number | null>(null)
  const shadowRestoreFlushedLenRef = useRef<number>(0)
  const undoRedoRef = useRef<{ undo: () => void; redo: () => void }>({
    undo: () => {},
    redo: () => {},
  })
  const strokesRef = useRef<BrushStroke[]>([])
  const redoStackRef = useRef<BrushStroke[]>([])
  const shadowStrokesRef = useRef<BrushStroke[]>([])
  const shadowRedoStackRef = useRef<BrushStroke[]>([])

  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isApplying, setIsApplying] = useState(false)
  const [editTarget, setEditTarget] = useState<"subject" | "shadow">(initialEditTarget)
  const [mode, setMode] = useState<BrushMode>("erase")
  const [isSpaceDown, setIsSpaceDown] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [brushSize, setBrushSize] = useState(28)
  const [blendStrength, setBlendStrength] = useState(60)
  const [brushFlow, setBrushFlow] = useState(0)
  const [brushFeather, setBrushFeather] = useState(0)
  const [lassoSubMode, setLassoSubMode] = useState<LassoSubMode>("object")
  const [lassoFeather, setLassoFeather] = useState(1)
  const [lassoPoints, setLassoPoints] = useState<StrokePoint[]>([])
  const [lassoSelection, setLassoSelection] = useState<StrokePoint[] | null>(null)
  const [isAutoSelecting, setIsAutoSelecting] = useState(false)
  const lassoMaskRegionRef = useRef<LassoMaskRegion | null>(null)
  const [lassoHoverPt, setLassoHoverPt] = useState<StrokePoint | null>(null)
  const lassoRedoPointsRef = useRef<StrokePoint[]>([])
  const [lassoRedoCount, setLassoRedoCount] = useState(0)
  const lassoFreehandRef = useRef<{ active: boolean; pts: StrokePoint[] }>({
    active: false,
    pts: [],
  })
  const [strokeCount, setStrokeCount] = useState(0)
  const [redoCount, setRedoCount] = useState(0)
  const cursorRingRef = useRef<HTMLDivElement | null>(null)
  const brushSizeRef = useRef(brushSize)
  useEffect(() => {
    brushSizeRef.current = brushSize
    if (cursorRingRef.current) {
      cursorRingRef.current.style.width = `${brushSize}px`
      cursorRingRef.current.style.height = `${brushSize}px`
    }
  }, [brushSize])

  useEffect(() => {
    if (!open) {
      void tauriUnloadSam2()
    }
  }, [open])

  useEffect(() => {
    const hideRing = mode === "pan" || mode === "lasso" || isSpaceDown
    if (!open || hideRing || isLoading || typeof document === "undefined") {
      if (cursorRingRef.current) {
        cursorRingRef.current.remove()
        cursorRingRef.current = null
      }
      return
    }
    const el = document.createElement("div")
    el.className =
      "pointer-events-none fixed top-0 left-0 z-50 hidden rounded-full border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
    el.style.width = `${brushSizeRef.current}px`
    el.style.height = `${brushSizeRef.current}px`
    document.body.appendChild(el)
    cursorRingRef.current = el
    return () => {
      el.remove()
      if (cursorRingRef.current === el) {
        cursorRingRef.current = null
      }
    }
  }, [open, mode, isSpaceDown, isLoading])

  const updateCursorOverlay = useCallback((x: number | null, y: number | null) => {
    const el = cursorRingRef.current
    if (!el) return
    if (x === null || y === null) {
      el.style.display = "none"
      return
    }
    const half = brushSizeRef.current / 2
    el.style.display = "block"
    el.style.transform = `translate3d(${x - half}px, ${y - half}px, 0)`
  }, [])

  const syncCounts = useCallback((layer: "subject" | "shadow") => {
    const strokes = layer === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = layer === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    setStrokeCount(strokes.length)
    setRedoCount(redos.length)
  }, [])

  const syncDisplayCanvas = useCallback((layer: "subject" | "shadow") => {
    const work = layer === "shadow" ? workShadowRef.current : workSubjectRef.current
    const display = layer === "shadow" ? displayShadowRef.current : displaySubjectRef.current
    if (!work || !display) return
    if (display.width !== work.width) display.width = work.width
    if (display.height !== work.height) display.height = work.height
    const ctx = display.getContext("2d")
    if (!ctx) return
    ctx.clearRect(0, 0, display.width, display.height)
    ctx.drawImage(work, 0, 0)
  }, [])

  const setSubjectCanvasRef = useCallback(
    (el: HTMLCanvasElement | null) => {
      displaySubjectRef.current = el
      if (el) syncDisplayCanvas("subject")
    },
    [syncDisplayCanvas]
  )

  const setShadowCanvasRef = useCallback(
    (el: HTMLCanvasElement | null) => {
      displayShadowRef.current = el
      if (el) syncDisplayCanvas("shadow")
    },
    [syncDisplayCanvas]
  )

  const redrawLayer = useCallback(
    (layer: "subject" | "shadow") => {
      const work = layer === "shadow" ? workShadowRef.current : workSubjectRef.current
      const orig = layer === "shadow" ? origShadowRef.current : origSubjectRef.current
      if (!work || !orig) return
      const ctx = work.getContext("2d", layer === "shadow" ? { willReadFrequently: true } : undefined)
      if (!ctx) return
      ctx.clearRect(0, 0, work.width, work.height)
      ctx.drawImage(orig, 0, 0)
      const strokes = layer === "shadow" ? shadowStrokesRef.current : strokesRef.current
      const restoreSrc =
        layer === "shadow"
          ? (shadowRestoreSourceRef.current ?? orig)
          : (restoreSourceRef.current ?? orig)
      for (const stroke of strokes) {
        paintStroke(ctx, stroke.mode === "clone" ? orig : restoreSrc, stroke)
      }
      syncDisplayCanvas(layer)
    },
    [syncDisplayCanvas]
  )

  const shadowSrcRef = useRef(shadowSrc)
  const shadowRestoreSrcPropRef = useRef(shadowRestoreSrc)
  const originalSrcRef = useRef(originalSrc)
  const subjectFitRef = useRef(subjectFit)
  const initialEditTargetRef = useRef(initialEditTarget)
  useEffect(() => {
    shadowSrcRef.current = shadowSrc
    shadowRestoreSrcPropRef.current = shadowRestoreSrc
    originalSrcRef.current = originalSrc
    subjectFitRef.current = subjectFit
    initialEditTargetRef.current = initialEditTarget
  }, [shadowSrc, shadowRestoreSrc, originalSrc, subjectFit, initialEditTarget])

  useEffect(() => {
    if (!open || !backgroundSrc || !subjectSrc) {
      return
    }
    const curShadowSrc = shadowSrcRef.current
    const curShadowRestoreSrc = shadowRestoreSrcPropRef.current
    const curOriginalSrc = originalSrcRef.current
    const curSubjectFit = subjectFitRef.current
    const curInitialEditTarget = initialEditTargetRef.current

    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      setEditTarget(curInitialEditTarget)
      setMode("erase")
      setIsLoading(true)
      setLoadError(null)
      setStrokeCount(0)
      setRedoCount(0)
      setDimensions(null)
      updateCursorOverlay(null, null)
    })
    strokesRef.current = []
    redoStackRef.current = []
    shadowStrokesRef.current = []
    shadowRedoStackRef.current = []
    cloneSourceRef.current = null
    queueMicrotask(() => {
      if (!cancelled) setHasCloneSource(false)
    })

    Promise.all([
      loadBitmap(backgroundSrc),
      loadBitmap(subjectSrc),
      curShadowSrc && (!cutoutOnly || Boolean(editingExtraId))
        ? loadBitmap(curShadowSrc).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([bgBitmap, fgBitmap, shBitmap]) => {
        if (cancelled) {
          bgBitmap.close()
          fgBitmap.close()
          shBitmap?.close()
          return
        }
        bgBitmapRef.current?.close()
        bgBitmapRef.current = bgBitmap

        const w = bgBitmap.width
        const h = bgBitmap.height

        const origCanvas = document.createElement("canvas")
        origCanvas.width = w
        origCanvas.height = h
        const origCtx = origCanvas.getContext("2d")
        if (origCtx) {
          origCtx.drawImage(fgBitmap, 0, 0, w, h)
        }
        origSubjectRef.current = origCanvas

        const workSubj = document.createElement("canvas")
        workSubj.width = w
        workSubj.height = h
        const workSubjCtx = workSubj.getContext("2d")
        if (workSubjCtx) {
          workSubjCtx.drawImage(origCanvas, 0, 0)
        }
        workSubjectRef.current = workSubj

        if (shBitmap) {
          const shOrigCanvas = document.createElement("canvas")
          shOrigCanvas.width = w
          shOrigCanvas.height = h
          const shCtx = shOrigCanvas.getContext("2d", { willReadFrequently: true })
          if (shCtx) {
            shCtx.drawImage(shBitmap, 0, 0, w, h)
          }
          shBitmap.close()
          origShadowRef.current = shOrigCanvas
          loadedShadowSrcRef.current = curShadowSrc

          const workShad = document.createElement("canvas")
          workShad.width = w
          workShad.height = h
          const workShadCtx = workShad.getContext("2d", { willReadFrequently: true })
          if (workShadCtx) {
            workShadCtx.drawImage(shOrigCanvas, 0, 0)
          }
          workShadowRef.current = workShad

          // Load uncropped shadow restore source lazily in background so Restore works on cropped shadows.
          const loadShadowRestore = curShadowRestoreSrc
            ? Promise.resolve<string | null>(curShadowRestoreSrc)
            : onRequestShadowRestoreRef.current
              ? onRequestShadowRestoreRef.current().catch(() => null)
              : Promise.resolve<string | null>(null)
          void loadShadowRestore
            .then((resolvedRestoreSrc) => {
              if (cancelled || !resolvedRestoreSrc) return null
              return loadBitmap(resolvedRestoreSrc)
            })
            .then((shRestoreBitmap) => {
              if (cancelled || !shRestoreBitmap) {
                shRestoreBitmap?.close()
                return
              }
              const srCanvas = document.createElement("canvas")
              srCanvas.width = w
              srCanvas.height = h
              const srCtx = srCanvas.getContext("2d", { willReadFrequently: true })
              if (srCtx) {
                srCtx.drawImage(shRestoreBitmap, 0, 0, w, h)
              }
              shRestoreBitmap.close()
              shadowRestoreSourceRef.current = srCanvas
            })
            .catch(() => {})
        } else {
          origShadowRef.current = null
          workShadowRef.current = null
          shadowRestoreSourceRef.current = null
        }

        // Prepare restore source lazily in background so canvas opens immediately with zero lag.
        if (curOriginalSrc) {
          void loadBitmap(curOriginalSrc)
            .then((fullOrigBitmap) => {
              if (cancelled) {
                fullOrigBitmap.close()
                fgBitmap.close()
                return
              }
              const resolvedFit = estimateOriginalToSubjectFit(fgBitmap, fullOrigBitmap, curSubjectFit)
              const restoreCanvas = document.createElement("canvas")
              restoreCanvas.width = w
              restoreCanvas.height = h
              const restoreCtx = restoreCanvas.getContext("2d")
              if (restoreCtx) {
                restoreCtx.imageSmoothingEnabled = true
                restoreCtx.imageSmoothingQuality = "high"
                if (resolvedFit) {
                  const anchorX = resolvedFit.anchorXRatio * w
                  const anchorY = resolvedFit.anchorYRatio * h
                  const shiftX = resolvedFit.shiftXRatio * w
                  const shiftY = resolvedFit.shiftYRatio * h
                  restoreCtx.save()
                  restoreCtx.translate(anchorX + shiftX, anchorY + shiftY)
                  restoreCtx.scale(resolvedFit.scale, resolvedFit.scale)
                  restoreCtx.translate(-anchorX, -anchorY)
                  restoreCtx.drawImage(fullOrigBitmap, 0, 0, w, h)
                  restoreCtx.restore()
                } else {
                  restoreCtx.drawImage(fullOrigBitmap, 0, 0, w, h)
                }
                matchRestoreCanvasTone(restoreCanvas, origCanvas)
                restoreCtx.drawImage(origCanvas, 0, 0, w, h)
              }
              fullOrigBitmap.close()
              fgBitmap.close()
              restoreSourceRef.current = restoreCanvas
            })
            .catch(() => {
              fgBitmap.close()
            })
        } else {
          fgBitmap.close()
        }

        setDimensions({ width: w, height: h })
        setIsLoading(false)
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Failed to load layers.")
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
      loadedShadowSrcRef.current = undefined
      bgBitmapRef.current?.close()
      bgBitmapRef.current = null
      for (const ref of [
        origSubjectRef,
        origShadowRef,
        workSubjectRef,
        workShadowRef,
        restoreSourceRef,
        shadowRestoreSourceRef,
      ]) {
        if (ref.current) {
          ref.current.width = 0
          ref.current.height = 0
          ref.current = null
        }
      }
      if (cloneStampCanvas) {
        cloneStampCanvas.width = 0
        cloneStampCanvas.height = 0
        cloneStampCanvas = null
      }
    }
  }, [open, backgroundSrc, subjectSrc, cutoutOnly, editingExtraId, updateCursorOverlay])

  const loadedShadowSrcRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!open || (cutoutOnly && !editingExtraId) || isLoading || !shadowSrc || !dimensions) return
    if (loadedShadowSrcRef.current === shadowSrc) return
    let cancelled = false
    const rafId = window.requestAnimationFrame(() => {
      void loadBitmap(shadowSrc)
        .then((shBitmap) => {
          if (cancelled) {
            shBitmap.close()
            return
          }
          loadedShadowSrcRef.current = shadowSrc
          const { width: w, height: h } = dimensions
          const shOrig = origShadowRef.current ?? document.createElement("canvas")
          shOrig.width = w
          shOrig.height = h
          const shCtx = shOrig.getContext("2d", { willReadFrequently: true })
          if (shCtx) {
            shCtx.clearRect(0, 0, w, h)
            shCtx.drawImage(shBitmap, 0, 0, w, h)
          }
          shBitmap.close()
          origShadowRef.current = shOrig

          if (!workShadowRef.current) {
            const workShad = document.createElement("canvas")
            workShad.width = w
            workShad.height = h
            workShadowRef.current = workShad
          }
          redrawLayer("shadow")
        })
        .catch(() => {})
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [open, cutoutOnly, editingExtraId, isLoading, shadowSrc, dimensions, redrawLayer])

  useEffect(() => {
    if (!dimensions || !origSubjectRef.current) return
    redrawLayer("subject")
    if (origShadowRef.current) {
      redrawLayer("shadow")
    }
  }, [dimensions, redrawLayer])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.code === "Space") {
        event.preventDefault()
        if (!event.repeat) setIsSpaceDown(true)
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const k = event.key.toLowerCase()
        if (k === "z" && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          undoRedoRef.current.undo()
        } else if ((k === "z" && event.shiftKey) || k === "y") {
          event.preventDefault()
          event.stopPropagation()
          undoRedoRef.current.redo()
        }
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        event.preventDefault()
        setIsSpaceDown(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [open])

  const getScaledPoint = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>): StrokePoint | null => {
      const canvas =
        editTarget === "shadow" && displayShadowRef.current
          ? displayShadowRef.current
          : displaySubjectRef.current
      if (!canvas) return null
      const rect = canvas.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      const x = ((event.clientX - rect.left) / rect.width) * canvas.width
      const y = ((event.clientY - rect.top) / rect.height) * canvas.height
      return { x, y }
    },
    [editTarget]
  )

  const getImageBrushSize = useCallback(() => {
    const canvas =
      editTarget === "shadow" && displayShadowRef.current
        ? displayShadowRef.current
        : displaySubjectRef.current
    if (!canvas) return brushSize
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0) return brushSize
    return Math.max(2, (brushSize / rect.width) * canvas.width)
  }, [brushSize, editTarget])

  const isPanTool = mode === "pan" || isSpaceDown

  const applyLassoSelection = useCallback(
    (action: "erase" | "erase-outside" | "restore" | "restore-outside") => {
      const pts = lassoSelection ?? (lassoPoints.length >= 3 ? lassoPoints : null)
      if (!pts || pts.length < 3) return
      const workCanvas = editTarget === "shadow" ? workShadowRef.current : workSubjectRef.current
      const orig = editTarget === "shadow" ? origShadowRef.current : origSubjectRef.current
      if (!workCanvas || !orig) return

      const stroke: BrushStroke = {
        mode:
          action === "restore"
            ? "lasso-restore"
            : action === "restore-outside"
              ? "lasso-restore-outside"
              : action === "erase-outside"
                ? "lasso-erase-outside"
                : "lasso-erase",
        size: lassoFeather,
        points: pts,
        maskRegion: lassoMaskRegionRef.current ?? undefined,
      }
      const restoreSrc =
        editTarget === "shadow"
          ? (shadowRestoreSourceRef.current ?? orig)
          : (restoreSourceRef.current ?? orig)
      const workCtx = workCanvas.getContext("2d")
      if (workCtx) paintStroke(workCtx, restoreSrc, stroke)
      syncDisplayCanvas(editTarget)

      if (editTarget === "shadow") {
        shadowStrokesRef.current.push(stroke)
        shadowRedoStackRef.current = []
      } else {
        strokesRef.current.push(stroke)
        redoStackRef.current = []
      }
      lassoMaskRegionRef.current = null
      setLassoPoints([])
      setLassoSelection(null)
      setLassoHoverPt(null)
      syncCounts(editTarget)
    },
    [editTarget, lassoFeather, lassoPoints, lassoSelection, syncCounts, syncDisplayCanvas]
  )

  useEffect(() => {
    if (!open || mode !== "lasso") return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault()
        setLassoPoints([])
        setLassoSelection(null)
        setLassoHoverPt(null)
      } else if (e.key === "Escape") {
        e.preventDefault()
        setLassoPoints([])
        setLassoSelection(null)
        setLassoHoverPt(null)
      } else if (e.key === "Enter") {
        if (lassoPoints.length >= 3 && !lassoSelection) {
          e.preventDefault()
          setLassoSelection(lassoPoints)
          setLassoPoints([])
          setLassoHoverPt(null)
        }
      } else if (e.key === "Delete") {
        if (lassoSelection) {
          e.preventDefault()
          applyLassoSelection("erase")
        }
      } else if (e.key === "Backspace") {
        if (lassoSelection) {
          e.preventDefault()
          applyLassoSelection("erase")
        } else if (lassoPoints.length > 0) {
          e.preventDefault()
          const last = lassoPoints[lassoPoints.length - 1]
          lassoRedoPointsRef.current.push(last)
          setLassoRedoCount(lassoRedoPointsRef.current.length)
          setLassoPoints((prev) => prev.slice(0, -1))
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [applyLassoSelection, lassoPoints, lassoSelection, mode, open])

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (isPanTool || event.button === 1 || event.button === 2) {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        panStateRef.current = {
          startX: event.clientX,
          startY: event.clientY,
          originX: pan.x,
          originY: pan.y,
        }
        setIsPanning(true)
        return
      }
      if (event.button !== 0 || isLoading || isApplying) return
      const rawPt = getScaledPoint(event)
      const workCanvas = editTarget === "shadow" ? workShadowRef.current : workSubjectRef.current
      const displayCanvas =
        editTarget === "shadow" ? displayShadowRef.current : displaySubjectRef.current
      const orig = editTarget === "shadow" ? origShadowRef.current : origSubjectRef.current
      if (!rawPt || !workCanvas || !orig) return

      if (mode === "lasso") {
        const pt = rawPt

        if (lassoSubMode === "freehand" || lassoSubMode === "object") {
          setLassoSelection(null)
          event.currentTarget.setPointerCapture(event.pointerId)
          lassoFreehandRef.current = { active: true, pts: [pt] }
          setLassoPoints([pt])
          setLassoHoverPt(null)
          return
        }

        // Polygonal click-to-place / close into Marching Ants
        if (lassoSelection) {
          setLassoSelection(null)
        }
        const rect = event.currentTarget.getBoundingClientRect()
        const scale = rect.width > 0 ? event.currentTarget.width / rect.width : 1
        const closeRadius = 14 * scale
        const first = lassoPoints[0]
        if (
          lassoPoints.length >= 3 &&
          (event.detail >= 2 ||
            (first && Math.hypot(pt.x - first.x, pt.y - first.y) <= closeRadius))
        ) {
          setLassoSelection(lassoPoints)
          setLassoPoints([])
          setLassoHoverPt(null)
          return
        }
        lassoRedoPointsRef.current = []
        setLassoRedoCount(0)
        setLassoPoints((prev) => [...prev, pt])
        setLassoHoverPt(pt)
        return
      }
      const pt = rawPt

      if (mode === "clone") {
        if (event.altKey || !cloneSourceRef.current) {
          cloneSourceRef.current = pt
          setHasCloneSource(true)
          return
        }
      }

      event.currentTarget.setPointerCapture(event.pointerId)

      const cloneOffset =
        mode === "clone" && cloneSourceRef.current
          ? {
              dx: cloneSourceRef.current.x - pt.x,
              dy: cloneSourceRef.current.y - pt.y,
            }
          : undefined

      const stroke: BrushStroke = {
        mode:
          mode === "restore"
            ? "restore"
            : mode === "blend"
              ? "blend"
              : mode === "clone"
                ? "clone"
                : "erase",
        size: getImageBrushSize(),
        strength:
          mode === "blend" || mode === "clone"
            ? blendStrength
            : brushFlow,
        feather:
          mode === "erase" || mode === "restore" || mode === "blend"
            ? brushFeather
            : undefined,
        isShadowRestore: mode === "restore" && editTarget === "shadow",
        cloneOffset,
        points: [pt],
      }
      activeStrokeRef.current = stroke
      const restoreSrc =
        editTarget === "shadow"
          ? (shadowRestoreSourceRef.current ?? orig)
          : (restoreSourceRef.current ?? orig)
      const strokeSrc = stroke.mode === "clone" ? orig : restoreSrc
      const workCtx = workCanvas.getContext("2d")
      const displayCtx = displayCanvas?.getContext("2d")
      if (
        stroke.isShadowRestore &&
        !(stroke.strength && stroke.strength > 0) &&
        !(stroke.feather && stroke.feather > 0)
      ) {
        shadowRestoreFlushedLenRef.current = 0
        if (workCtx) {
          paintStroke(workCtx, strokeSrc, stroke, displayCtx)
          shadowRestoreFlushedLenRef.current = 1
        }
      } else {
        if (workCtx) paintStroke(workCtx, strokeSrc, stroke)
        if (displayCtx) paintStroke(displayCtx, strokeSrc, stroke)
      }
    },
    [
      blendStrength,
      brushFeather,
      brushFlow,
      editTarget,
      getImageBrushSize,
      getScaledPoint,
      isApplying,
      isLoading,
      isPanTool,
      lassoPoints,
      lassoSelection,
      lassoSubMode,
      mode,
      pan.x,
      pan.y,
    ]
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const panDrag = panStateRef.current
      if (panDrag) {
        onPanChange({
          x: panDrag.originX + (event.clientX - panDrag.startX),
          y: panDrag.originY + (event.clientY - panDrag.startY),
        })
        return
      }
      updateCursorOverlay(event.clientX, event.clientY)
      if (mode === "lasso") {
        const pt = getScaledPoint(event)
        if (!pt) return
        if (lassoFreehandRef.current.active) {
          const pts = lassoFreehandRef.current.pts
          const last = pts[pts.length - 1]
          if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 4) {
            pts.push(pt)
            setLassoPoints([...pts])
          }
          return
        }
        setLassoHoverPt(pt)
        return
      }
      const active = activeStrokeRef.current
      if (!active) return
      const pt = getScaledPoint(event)
      const workCanvas = editTarget === "shadow" ? workShadowRef.current : workSubjectRef.current
      const displayCanvas =
        editTarget === "shadow" ? displayShadowRef.current : displaySubjectRef.current
      const orig = editTarget === "shadow" ? origShadowRef.current : origSubjectRef.current
      if (!pt || !workCanvas || !orig) return

      const prev = active.points[active.points.length - 1]
      active.points.push(pt)
      const restoreSrc =
        editTarget === "shadow"
          ? (shadowRestoreSourceRef.current ?? orig)
          : (restoreSourceRef.current ?? orig)
      const strokeSrc = active.mode === "clone" ? orig : restoreSrc
      const workCtx = workCanvas.getContext("2d")
      const displayCtx = displayCanvas?.getContext("2d")
      if (
        active.isShadowRestore &&
        !(active.strength && active.strength > 0) &&
        !(active.feather && active.feather > 0)
      ) {
        // Coalesce high-frequency pointermove events to 1 realtime Uint32Array pass per vsync frame
        if (shadowRestoreRafRef.current === null) {
          shadowRestoreRafRef.current = window.requestAnimationFrame(() => {
            shadowRestoreRafRef.current = null
            const cur = activeStrokeRef.current
            if (
              !cur ||
              !cur.isShadowRestore ||
              (cur.strength && cur.strength > 0) ||
              (cur.feather && cur.feather > 0)
            )
              return
            const startIdx = Math.max(0, shadowRestoreFlushedLenRef.current - 1)
            if (cur.points.length <= startIdx + 1) return
            const batch: BrushStroke = {
              ...cur,
              points: cur.points.slice(startIdx),
            }
            const wCtx = workShadowRef.current?.getContext("2d")
            const dCtx = displayShadowRef.current?.getContext("2d")
            const sOrig = shadowRestoreSourceRef.current ?? origShadowRef.current
            if (wCtx && sOrig) {
              paintStroke(wCtx, sOrig, batch, dCtx)
              shadowRestoreFlushedLenRef.current = cur.points.length
            }
          })
        }
      } else {
        const segment: BrushStroke = {
          mode: active.mode,
          size: active.size,
          strength: active.strength,
          cloneOffset: active.cloneOffset,
          points: [prev, pt],
        }
        if (workCtx) paintStroke(workCtx, strokeSrc, segment)
        if (displayCtx) paintStroke(displayCtx, strokeSrc, segment)
      }
    },
    [editTarget, getScaledPoint, mode, onPanChange, updateCursorOverlay]
  )

  const finishStroke = useCallback(() => {
    if (panStateRef.current) {
      panStateRef.current = null
      setIsPanning(false)
    }
    if (lassoFreehandRef.current.active) {
      const pts = lassoFreehandRef.current.pts
      lassoFreehandRef.current = { active: false, pts: [] }
      if (pts.length >= 4) {
        if (lassoSubMode === "object") {
          const workCanvas = editTarget === "shadow" ? workShadowRef.current : workSubjectRef.current
          if (workCanvas) {
            setLassoPoints([])
            setLassoHoverPt(null)

            let minX = Infinity
            let minY = Infinity
            let maxX = -Infinity
            let maxY = -Infinity
            for (const p of pts) {
              if (p.x < minX) minX = p.x
              if (p.y < minY) minY = p.y
              if (p.x > maxX) maxX = p.x
              if (p.y > maxY) maxY = p.y
            }
            const cw = workCanvas.width
            const ch = workCanvas.height
            const normBox = {
              minX: Math.max(0, minX / cw),
              minY: Math.max(0, minY / ch),
              maxX: Math.min(1, maxX / cw),
              maxY: Math.min(1, maxY / ch),
            }
            const samKey = `${editTarget}:${subjectSrc.slice(0, 64)}:${subjectSrc.length}`
            const rgb1024 = canvasToSam2Rgb1024(workCanvas)
            if (normBox.maxX > normBox.minX && normBox.maxY > normBox.minY) {
              setIsAutoSelecting(true)
              void tauriRunSam2Prompt(samKey, rgb1024, { box: normBox })
                .then((maskBytes) => {
                  if (maskBytes) {
                    const samRes = sam2Mask256ToRegion(maskBytes, cw, ch)
                    if (samRes) {
                      lassoMaskRegionRef.current = samRes.maskRegion
                      setLassoSelection(samRes.contour)
                      return
                    }
                  }
                  const fallback = autoSelectObjectContour(pts, workCanvas)
                  lassoMaskRegionRef.current = fallback.maskRegion ?? null
                  setLassoSelection(fallback.contour)
                })
                .catch(() => {
                  const fallback = autoSelectObjectContour(pts, workCanvas)
                  lassoMaskRegionRef.current = fallback.maskRegion ?? null
                  setLassoSelection(fallback.contour)
                })
                .finally(() => {
                  setIsAutoSelecting(false)
                })
            }
            return
          }
          lassoMaskRegionRef.current = null
          setLassoSelection(pts)
        } else {
          // Release closes selection into Photoshop-style Marching Ants
          lassoMaskRegionRef.current = null
          setLassoSelection(pts)
        }
        setLassoPoints([])
        setLassoHoverPt(null)
      }
      return
    }
    const active = activeStrokeRef.current
    if (!active) return
    activeStrokeRef.current = null
    if (editTarget === "shadow") {
      if (shadowRestoreRafRef.current !== null) {
        window.cancelAnimationFrame(shadowRestoreRafRef.current)
        shadowRestoreRafRef.current = null
      }
      shadowStrokesRef.current.push(active)
      shadowRedoStackRef.current = []
      if (
        active.isShadowRestore &&
        !(active.strength && active.strength > 0) &&
        !(active.feather && active.feather > 0)
      ) {
        const startIdx = Math.max(0, shadowRestoreFlushedLenRef.current - 1)
        const workCtx = workShadowRef.current?.getContext("2d")
        const displayCtx = displayShadowRef.current?.getContext("2d")
        const orig = origShadowRef.current
        if (workCtx && orig && active.points.length > startIdx + 1) {
          paintStroke(
            workCtx,
            orig,
            { ...active, points: active.points.slice(startIdx) },
            displayCtx
          )
        }
      }
    } else {
      strokesRef.current.push(active)
      redoStackRef.current = []
    }
    syncCounts(editTarget)
  }, [editTarget, lassoSubMode, subjectSrc, syncCounts])

  const handlePointerEnter = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      updateCursorOverlay(e.clientX, e.clientY)
    },
    [updateCursorOverlay]
  )

  const handlePointerLeave = useCallback(() => {
    updateCursorOverlay(null, null)
    finishStroke()
  }, [finishStroke, updateCursorOverlay])

  const handleUndo = useCallback(() => {
    if (
      mode === "lasso" &&
      lassoSubMode === "polygonal" &&
      lassoSelection &&
      lassoSelection.length > 0 &&
      !lassoMaskRegionRef.current
    ) {
      lassoRedoPointsRef.current = []
      setLassoRedoCount(0)
      setLassoPoints(lassoSelection)
      setLassoHoverPt(lassoSelection[lassoSelection.length - 1])
      setLassoSelection(null)
      return
    }
    if (
      mode === "lasso" &&
      lassoSubMode === "polygonal" &&
      !lassoSelection &&
      lassoPoints.length > 0
    ) {
      const last = lassoPoints[lassoPoints.length - 1]
      lassoRedoPointsRef.current.push(last)
      setLassoRedoCount(lassoRedoPointsRef.current.length)
      setLassoPoints((prev) => prev.slice(0, -1))
      return
    }
    const strokes = editTarget === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = editTarget === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    const popped = strokes.pop()
    if (!popped) return
    redos.push(popped)
    syncCounts(editTarget)
    redrawLayer(editTarget)
    if (
      popped.mode === "lasso-erase" ||
      popped.mode === "lasso-erase-outside" ||
      popped.mode === "lasso-restore" ||
      popped.mode === "lasso-restore-outside"
    ) {
      lassoFreehandRef.current = { active: false, pts: [] }
      lassoMaskRegionRef.current = popped.maskRegion ?? null
      setLassoPoints([])
      setLassoSelection(popped.points)
      setLassoHoverPt(null)
      setMode("lasso")
    }
  }, [editTarget, lassoPoints, lassoSelection, lassoSubMode, mode, redrawLayer, syncCounts])

  const handleRedo = useCallback(() => {
    if (
      mode === "lasso" &&
      lassoSubMode === "polygonal" &&
      !lassoSelection &&
      lassoRedoPointsRef.current.length > 0
    ) {
      const nextPt = lassoRedoPointsRef.current.pop()!
      setLassoRedoCount(lassoRedoPointsRef.current.length)
      setLassoPoints((prev) => [...prev, nextPt])
      return
    }
    if (
      mode === "lasso" &&
      lassoSubMode === "polygonal" &&
      !lassoSelection &&
      lassoPoints.length >= 3 &&
      lassoRedoPointsRef.current.length === 0
    ) {
      setLassoSelection(lassoPoints)
      setLassoPoints([])
      setLassoHoverPt(null)
      return
    }
    const strokes = editTarget === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = editTarget === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    const restored = redos.pop()
    if (!restored) return
    strokes.push(restored)
    syncCounts(editTarget)
    redrawLayer(editTarget)
    if (
      restored.mode === "lasso-erase" ||
      restored.mode === "lasso-erase-outside" ||
      restored.mode === "lasso-restore" ||
      restored.mode === "lasso-restore-outside"
    ) {
      lassoFreehandRef.current = { active: false, pts: [] }
      lassoMaskRegionRef.current = null
      setLassoPoints([])
      setLassoSelection(null)
      setLassoHoverPt(null)
    }
  }, [editTarget, lassoSelection, lassoSubMode, mode, redrawLayer, syncCounts])

  useEffect(() => {
    undoRedoRef.current = { undo: handleUndo, redo: handleRedo }
  }, [handleUndo, handleRedo])

  const handleReset = useCallback(() => {
    const strokes = editTarget === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = editTarget === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    if (strokes.length === 0) return
    strokes.length = 0
    redos.length = 0
    syncCounts(editTarget)
    redrawLayer(editTarget)
  }, [editTarget, redrawLayer, syncCounts])

  const handleSelectEditTarget = useCallback(
    (next: "subject" | "shadow") => {
      setEditTarget(next)
      syncCounts(next)
    },
    [syncCounts]
  )

  const handleApply = async () => {
    const workSubject = workSubjectRef.current
    const bgBitmap = bgBitmapRef.current
    if (!workSubject || !bgBitmap || isApplying) return
    setIsApplying(true)
    try {
      const subjectBlob = await new Promise<Blob>((resolve, reject) => {
        workSubject.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export subject layer."))),
          cutoutOnly ? "image/webp" : "image/png"
        )
      })

      const subjectLayerSrc = await blobToDataUrl(subjectBlob)
      if (cutoutOnly && !editingExtraId) {
        await onApply({ subjectLayerSrc, compositedSrc: subjectLayerSrc })
        return
      }

      let nextShadowLayerSrc: string | undefined
      const workShadow = workShadowRef.current
      if (workShadow && origShadowRef.current) {
        const shadowBlob = await new Promise<Blob>((resolve, reject) => {
          workShadow.toBlob(
            (b) => (b ? resolve(b) : reject(new Error("Failed to export shadow layer."))),
            "image/png"
          )
        })
        nextShadowLayerSrc = await blobToDataUrl(shadowBlob)
      }

      if (cutoutOnly) {
        await onApply({
          subjectLayerSrc,
          shadowLayerSrc: nextShadowLayerSrc,
          shadowEdited: shadowStrokesRef.current.length > 0,
          compositedSrc: subjectLayerSrc,
        })
        return
      }

      const compCanvas = document.createElement("canvas")
      compCanvas.width = bgBitmap.width
      compCanvas.height = bgBitmap.height
      const compCtx = compCanvas.getContext("2d")
      if (!compCtx) throw new Error("Canvas context unavailable.")
      compCtx.drawImage(bgBitmap, 0, 0, compCanvas.width, compCanvas.height)
      if (workShadow && origShadowRef.current && shadowEnabled && shadowOpacity > 0) {
        compCtx.save()
        compCtx.globalCompositeOperation =
          shadowBlendMode === "normal" ? "source-over" : shadowBlendMode
        compCtx.globalAlpha = Math.max(0, Math.min(1, shadowOpacity / 100))
        compCtx.drawImage(workShadow, 0, 0, compCanvas.width, compCanvas.height)
        compCtx.restore()
      }
      compCtx.drawImage(workSubject, 0, 0, compCanvas.width, compCanvas.height)

      const compBlob = await new Promise<Blob>((resolve, reject) => {
        compCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export composite."))),
          "image/jpeg",
          0.95
        )
      })
      compCanvas.width = 0
      compCanvas.height = 0

      const compositedSrc = await blobToDataUrl(compBlob)
      await onApply({
        subjectLayerSrc,
        shadowLayerSrc: nextShadowLayerSrc,
        shadowEdited: shadowStrokesRef.current.length > 0,
        compositedSrc,
      })
    } finally {
      setIsApplying(false)
    }
  }

  const hasShadow = Boolean(shadowSrc && (!cutoutOnly || editingExtraId))
  const isReady = Boolean(open && dimensions && !isLoading)
  const binding: InlineEraserBinding | null = useMemo(
    () =>
      isReady
        ? {
            active: true,
            isLoading: false,
            hasShadow,
            shadowBlendMode,
            editingExtraId,
            editTarget,
            isPanTool,
            isPanning,
            isLassoTool: mode === "lasso",
            lassoSubMode,
            lassoPoints,
            lassoSelection,
            lassoHoverPt,
            lassoWidth: dimensions?.width ?? 0,
            lassoHeight: dimensions?.height ?? 0,
            attachSubjectCanvas: setSubjectCanvasRef,
            attachShadowCanvas: setShadowCanvasRef,
            onPointerEnter: handlePointerEnter,
            onPointerDown: handlePointerDown,
            onPointerMove: handlePointerMove,
            onPointerUp: finishStroke,
            onPointerLeave: handlePointerLeave,
          }
        : null,
    [
      editTarget,
      finishStroke,
      handlePointerDown,
      handlePointerEnter,
      handlePointerLeave,
      handlePointerMove,
      hasShadow,
      isPanTool,
      isPanning,
      isReady,
      lassoHoverPt,
      lassoPoints,
      lassoSelection,
      lassoSubMode,
      mode,
      dimensions?.width,
      dimensions?.height,
      setShadowCanvasRef,
      setSubjectCanvasRef,
      shadowBlendMode,
      editingExtraId,
    ]
  )

  return {
    binding,
    hasShadow: Boolean(shadowSrc && (!cutoutOnly || editingExtraId)),
    editTarget,
    setEditTarget: handleSelectEditTarget,
    mode,
    setMode: (next: BrushMode) => {
      if (next !== "lasso") {
        lassoFreehandRef.current = { active: false, pts: [] }
        lassoMaskRegionRef.current = null
        setLassoPoints([])
        setLassoSelection(null)
        setLassoHoverPt(null)
      }
      setMode(next)
    },
    lassoSubMode,
    setLassoSubMode: (next: LassoSubMode) => {
      lassoFreehandRef.current = { active: false, pts: [] }
      lassoMaskRegionRef.current = null
      setLassoPoints([])
      setLassoSelection(null)
      setLassoHoverPt(null)
      setLassoSubMode(next)
    },
    lassoFeather,
    setLassoFeather,
    isAutoSelecting,
    hasLassoSelection: Boolean(lassoSelection),
    lassoPointsCount: lassoPoints.length,
    applyLassoSelection,
    clearLassoSelection: () => {
      lassoFreehandRef.current = { active: false, pts: [] }
      lassoMaskRegionRef.current = null
      setLassoPoints([])
      setLassoSelection(null)
      setLassoHoverPt(null)
    },
    brushSize,
    setBrushSize,
    blendStrength,
    setBlendStrength,
    brushFlow,
    setBrushFlow,
    brushFeather,
    setBrushFeather,
    hasCloneSource,
    clearCloneSource: () => {
      cloneSourceRef.current = null
      setHasCloneSource(false)
    },
    strokeCount,
    hasUnsavedChanges: () =>
      strokesRef.current.length > 0 ||
      shadowStrokesRef.current.length > 0 ||
      Boolean(lassoSelection),
    redoCount,
    lassoRedoCount,
    isLoading,
    loadError,
    isApplying,
    isPanTool,
    handleUndo,
    handleRedo,
    handleReset,
    handleApply,
    handleCancel: onClose,
  }
}

export function EdgeEraserToolbar({
  eraser,
}: {
  eraser: ReturnType<typeof useInlineEdgeEraser>
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/90 px-3 py-1.5">
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="inline-flex h-6 items-center rounded border border-primary/40 bg-primary/10 px-1.5 text-[11px] font-semibold text-foreground">
            {eraser.editTarget === "shadow" ? "Shadow" : "Subject"}
          </span>
          <div className="inline-flex shrink-0 rounded-md border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => eraser.setMode("erase")}
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition",
                eraser.mode === "erase"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <EraserIcon className="size-3" />
              Erase
            </button>
            <button
              type="button"
              onClick={() => eraser.setMode("blend")}
              title="Softly blend edge into the background underneath"
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition",
                eraser.mode === "blend"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <BlendIcon className="size-3" />
              Blend
            </button>
            <button
              type="button"
              onClick={() => eraser.setMode("restore")}
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition",
                eraser.mode === "restore"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <PaintbrushIcon className="size-3" />
              Restore
            </button>
            <button
              type="button"
              onClick={() => eraser.setMode("clone")}
              title="Clone / Patch Brush: klik area bersih (atau Alt+Klik), lalu sapu untuk menutup noda/rumput"
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition",
                eraser.mode === "clone"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <PipetteIcon className="size-3" />
              Clone
            </button>
            <button
              type="button"
              onClick={() => eraser.setMode("lasso")}
              title="Lasso Selection (1:1 Photoshop): Auto Object, Freehand, atau Polygonal"
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition",
                eraser.mode === "lasso"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LassoIcon className="size-3" />
              Lasso
            </button>
            <button
              type="button"
              onClick={() => eraser.setMode("pan")}
              title="Drag to pan (or hold Space)"
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition",
                eraser.mode === "pan"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <HandIcon className="size-3" />
              Pan
            </button>
          </div>

          {eraser.isLoading && (
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
              <LoaderCircleIcon className="size-3 animate-spin" />
              Loading...
            </span>
          )}
          {eraser.loadError && (
            <span className="shrink-0 text-[11px] text-destructive">{eraser.loadError}</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            title="Undo (Ctrl+Z)"
            className="h-7 px-2 text-xs"
            disabled={
              eraser.strokeCount === 0 &&
              eraser.lassoPointsCount === 0 &&
              !eraser.hasLassoSelection
            }
            onClick={eraser.handleUndo}
          >
            <Undo2Icon className="size-3" />
            Undo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            title="Redo (Ctrl+Y)"
            className="h-7 px-2 text-xs"
            disabled={
              eraser.redoCount === 0 &&
              eraser.lassoRedoCount === 0 &&
              !(
                eraser.mode === "lasso" &&
                eraser.lassoSubMode === "polygonal" &&
                !eraser.hasLassoSelection &&
                eraser.lassoPointsCount >= 3
              )
            }
            onClick={eraser.handleRedo}
          >
            <Redo2Icon className="size-3" />
            Redo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={eraser.strokeCount === 0}
            onClick={eraser.handleReset}
          >
            <RotateCcwIcon className="size-3" />
            Reset
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={eraser.handleCancel}
            disabled={eraser.isApplying}
          >
            <XIcon className="size-3" />
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => void eraser.handleApply()}
            disabled={eraser.isLoading || Boolean(eraser.loadError) || eraser.isApplying}
          >
            {eraser.isApplying ? (
              <LoaderCircleIcon className="size-3 animate-spin" />
            ) : (
              <CheckIcon className="size-3" />
            )}
            Apply
          </Button>
        </div>
      </div>
      {eraser.mode !== "lasso" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-1">
          <div className="flex flex-wrap items-center gap-2">
            {eraser.mode !== "pan" && (
              <div className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border bg-background/60 px-2">
                <span className="text-[11px] text-muted-foreground">Size</span>
                <button
                  type="button"
                  onClick={() => eraser.setBrushSize((s) => Math.max(6, s - 6))}
                  className="flex size-4 shrink-0 items-center justify-center rounded text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Decrease brush size"
                >
                  −
                </button>
                <div className="w-16 shrink-0">
                  <Slider
                    min={6}
                    max={240}
                    step={2}
                    value={[eraser.brushSize]}
                    onValueChange={(vals) => {
                      const next = Array.isArray(vals) ? vals[0] : vals
                      if (typeof next === "number") eraser.setBrushSize(next)
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => eraser.setBrushSize((s) => Math.min(240, s + 6))}
                  className="flex size-4 shrink-0 items-center justify-center rounded text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Increase brush size"
                >
                  +
                </button>
                <span className="w-8 text-right font-mono text-[11px]">{eraser.brushSize}px</span>
              </div>
            )}

            {(eraser.mode === "erase" || eraser.mode === "restore") && (
              <div className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border bg-background/60 px-2">
                <span className="text-[11px] text-muted-foreground">Flow</span>
                <div className="w-14 shrink-0">
                  <Slider
                    min={0}
                    max={95}
                    step={5}
                    value={[eraser.brushFlow]}
                    onValueChange={(vals) => {
                      const next = Array.isArray(vals) ? vals[0] : vals
                      if (typeof next === "number") eraser.setBrushFlow(next)
                    }}
                  />
                </div>
                <span className="w-7 text-right font-mono text-[11px]">{eraser.brushFlow}%</span>
              </div>
            )}

            {(eraser.mode === "blend" || eraser.mode === "clone") && (
              <div className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border bg-background/60 px-2">
                <span className="text-[11px] text-muted-foreground">Flow</span>
                <div className="w-14 shrink-0">
                  <Slider
                    min={10}
                    max={100}
                    step={5}
                    value={[eraser.blendStrength]}
                    onValueChange={(vals) => {
                      const next = Array.isArray(vals) ? vals[0] : vals
                      if (typeof next === "number") eraser.setBlendStrength(next)
                    }}
                  />
                </div>
                <span className="w-8 text-right font-mono text-[11px]">{eraser.blendStrength}%</span>
              </div>
            )}

            {(eraser.mode === "erase" || eraser.mode === "restore" || eraser.mode === "blend") && (
              <div className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border bg-background/60 px-2">
                <span className="text-[11px] text-muted-foreground">Feather</span>
                <div className="w-14 shrink-0">
                  <Slider
                    min={0}
                    max={100}
                    step={5}
                    value={[eraser.brushFeather]}
                    onValueChange={(vals) => {
                      const next = Array.isArray(vals) ? vals[0] : vals
                      if (typeof next === "number") eraser.setBrushFeather(next)
                    }}
                  />
                </div>
                <span className="w-8 text-right font-mono text-[11px]">{eraser.brushFeather}%</span>
              </div>
            )}

            {eraser.mode === "clone" && (
              <button
                type="button"
                onClick={eraser.clearCloneSource}
                title="Klik untuk ambil sampel area bersih baru (atau tahan Alt+Klik)"
                className={cn(
                  "inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium whitespace-nowrap transition",
                  eraser.hasCloneSource
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                )}
              >
                <PipetteIcon className="size-3" />
                {eraser.hasCloneSource ? "Re-pick" : "Pick Source"}
              </button>
            )}
          </div>
          <span className="text-[11px] text-muted-foreground">
            {eraser.mode === "pan"
              ? "Seret kanvas untuk geser posisi, atau tahan Space di tool lain"
              : eraser.mode === "clone"
                ? "Alt+Klik untuk pilih titik sampel lalu sapukan"
                : "Sapukan kuas pada tepi • [ / ] ubah ukuran • Tahan Space untuk geser"}
          </span>
        </div>
      )}
      {eraser.mode === "lasso" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-1">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border bg-background/60 p-0.5">
              <button
                type="button"
                onClick={() => eraser.setLassoSubMode("object")}
                title="Auto Object Selection: lingkari kasar sekitar objek -> lepas -> otomatis mengikuti bentuk objek"
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition",
                  eraser.lassoSubMode === "object"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <SparklesIcon className="size-3" />
                Auto
              </button>
              <button
                type="button"
                onClick={() => eraser.setLassoSubMode("freehand")}
                title="Freehand Lasso: tahan & seret bebas, lepas untuk buat Marching Ants"
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition",
                  eraser.lassoSubMode === "freehand"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <LassoIcon className="size-3" />
                Free
              </button>
              <button
                type="button"
                onClick={() => eraser.setLassoSubMode("polygonal")}
                title="Polygonal Lasso: klik titik garis lurus -> klik awal / double-click"
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition",
                  eraser.lassoSubMode === "polygonal"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <SplineIcon className="size-3" />
                Poly
              </button>
            </div>
            <div className="flex h-6 items-center gap-1.5 rounded-md border bg-background/60 px-2">
              <span className="text-[11px] text-muted-foreground">Feather</span>
              <div className="w-14 shrink-0">
                <Slider
                  min={0}
                  max={16}
                  step={1}
                  value={[eraser.lassoFeather]}
                  onValueChange={(vals) => {
                    const next = Array.isArray(vals) ? vals[0] : vals
                    if (typeof next === "number") eraser.setLassoFeather(next)
                  }}
                />
              </div>
              <span className="w-6 text-right font-mono text-[11px]">{eraser.lassoFeather}px</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {eraser.isAutoSelecting && (
              <span className="inline-flex items-center gap-1 text-[11px] text-sky-400">
                <LoaderCircleIcon className="size-3 animate-spin" />
                Selecting...
              </span>
            )}
            {eraser.hasLassoSelection ? (
              <>
                <button
                  type="button"
                  onClick={() => eraser.applyLassoSelection("erase")}
                  title="Hapus area di dalam seleksi (Delete)"
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-destructive/50 bg-destructive/15 px-2.5 text-[11px] font-medium text-red-300 hover:bg-destructive/25"
                >
                  <Trash2Icon className="size-3" />
                  Erase In
                </button>
                <button
                  type="button"
                  onClick={() => eraser.applyLassoSelection("erase-outside")}
                  title="Hapus area di luar seleksi (sisakan objek di dalam)"
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-500/45 bg-amber-500/15 px-2.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25"
                >
                  <Trash2Icon className="size-3" />
                  Erase Out
                </button>
                <button
                  type="button"
                  onClick={() => eraser.applyLassoSelection("restore")}
                  title="Pulihkan area asli di dalam seleksi"
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  <PaintbrushIcon className="size-3" />
                  Restore In
                </button>
                <button
                  type="button"
                  onClick={() => eraser.applyLassoSelection("restore-outside")}
                  title="Pulihkan area asli di luar seleksi"
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-teal-500/40 bg-teal-500/15 px-2.5 text-[11px] font-medium text-teal-300 hover:bg-teal-500/25"
                >
                  <PaintbrushIcon className="size-3" />
                  Restore Out
                </button>
              </>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                {eraser.lassoSubMode === "polygonal"
                  ? "Klik titik mengelilingi objek -> klik titik hijau / double-click"
                  : "Tahan & lingkari objek -> lepas"}
              </span>
            )}
            {(eraser.hasLassoSelection || eraser.lassoPointsCount > 0) && (
              <button
                type="button"
                onClick={eraser.clearLassoSelection}
                title="Deselect (Ctrl+D / Esc)"
                className="inline-flex h-6 items-center gap-1 rounded-md border bg-background/60 px-2 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Deselect
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
