"use client"

import type { PointerEvent as ReactPointerEvent } from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { blobToDataUrl, loadImageBitmap as loadBitmap } from "@/lib/utils"
import { matchRestoreCanvasTone, type ForegroundFit } from "@/lib/color-harmonize"
import {
  BlendIcon,
  CheckIcon,
  EraserIcon,
  HandIcon,
  LoaderCircleIcon,
  PaintbrushIcon,
  PipetteIcon,
  Redo2Icon,
  RotateCcwIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"

type BrushMode = "erase" | "blend" | "restore" | "clone" | "pan"

type StrokePoint = {
  x: number
  y: number
}

type BrushStroke = {
  mode: "erase" | "blend" | "restore" | "clone"
  size: number
  strength?: number
  cloneOffset?: { dx: number; dy: number }
  points: StrokePoint[]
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
  fullOrigBitmap: ImageBitmap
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

  const scoreCandidate = (s: number, dx: number, dy: number): number => {
    let err = 0
    let used = 0
    for (let i = 0; i < samples.length; i += 2) {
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
    return used >= count * 0.5 ? err / used : Number.POSITIVE_INFINITY
  }

  const zeroErr = scoreCandidate(1, 0, 0)
  let bestErr = zeroErr
  let bestS = 1
  let bestDx = 0
  let bestDy = 0

  for (let s = 1.0; s <= 1.24; s += 0.03) {
    const maxShift = Math.round((s - 1) * Math.max(sw, sh) * 0.55) + 4
    const step = Math.max(1, Math.round(maxShift / 5))
    for (let dy = -maxShift; dy <= maxShift; dy += step) {
      for (let dx = -maxShift; dx <= maxShift; dx += step) {
        const err = scoreCandidate(s, dx, dy)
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

function paintStroke(
  ctx: CanvasRenderingContext2D,
  origSubject: HTMLCanvasElement,
  stroke: BrushStroke
) {
  if (stroke.points.length === 0) return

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
    const radius = isBlend ? baseRadius * 1.35 : baseRadius
    const innerRadius = isBlend ? 0 : radius * 0.28
    const centerAlpha = isBlend ? 0.015 + strength * 0.075 : 1

    ctx.save()
    ctx.globalCompositeOperation = "destination-out"
    for (let i = 0; i < stroke.points.length; i += 1) {
      const a = stroke.points[i]
      const prev = i > 0 ? stroke.points[i - 1] : a
      const dist = Math.hypot(a.x - prev.x, a.y - prev.y)
      const stepSpacing = isBlend ? Math.max(1.5, radius * 0.14) : Math.max(2, radius * 0.25)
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

  // Restore mode: stamp feathered circular patches from origSubject without ctx.clip()/clearRect()
  // so anti-aliased clip boundaries never leave semi-transparent circular rings on laptop GPUs.
  const radius = stroke.size / 2
  const diam = Math.max(4, Math.ceil(stroke.size))
  const stamp = getCloneStampCanvas(diam)
  const sCtx = stamp?.getContext("2d")
  if (!stamp || !sCtx) return
  const stepSpacing = Math.max(2, radius * 0.25)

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
      const grad = sCtx.createRadialGradient(r, r, r * 0.72, r, r, r)
      grad.addColorStop(0, "rgba(0,0,0,1)")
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
    const panActive = mode === "pan" || isSpaceDown
    if (!open || panActive || isLoading || typeof document === "undefined") {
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
      const ctx = work.getContext("2d")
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
      curShadowSrc && !cutoutOnly ? loadBitmap(curShadowSrc).catch(() => null) : Promise.resolve(null),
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
          const shCtx = shOrigCanvas.getContext("2d")
          if (shCtx) {
            shCtx.drawImage(shBitmap, 0, 0, w, h)
          }
          shBitmap.close()
          origShadowRef.current = shOrigCanvas

          const workShad = document.createElement("canvas")
          workShad.width = w
          workShad.height = h
          const workShadCtx = workShad.getContext("2d")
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
              const srCtx = srCanvas.getContext("2d")
              if (srCtx) {
                srCtx.drawImage(shRestoreBitmap, 0, 0, w, h)
                srCtx.globalCompositeOperation = "destination-over"
                srCtx.drawImage(shOrigCanvas, 0, 0)
                srCtx.globalCompositeOperation = "source-over"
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
              const resolvedFit = curSubjectFit ?? estimateOriginalToSubjectFit(fgBitmap, fullOrigBitmap)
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
      const pt = getScaledPoint(event)
      const workCanvas = editTarget === "shadow" ? workShadowRef.current : workSubjectRef.current
      const displayCanvas =
        editTarget === "shadow" ? displayShadowRef.current : displaySubjectRef.current
      const orig = editTarget === "shadow" ? origShadowRef.current : origSubjectRef.current
      if (!pt || !workCanvas || !orig) return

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
        strength: mode === "blend" || mode === "clone" ? blendStrength : undefined,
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
      if (workCtx) paintStroke(workCtx, strokeSrc, stroke)
      const displayCtx = displayCanvas?.getContext("2d")
      if (displayCtx) paintStroke(displayCtx, strokeSrc, stroke)
    },
    [
      blendStrength,
      editTarget,
      getImageBrushSize,
      getScaledPoint,
      isApplying,
      isLoading,
      isPanTool,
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
      const segment: BrushStroke = {
        mode: active.mode,
        size: active.size,
        strength: active.strength,
        cloneOffset: active.cloneOffset,
        points: [prev, pt],
      }
      const restoreSrc =
        editTarget === "shadow"
          ? (shadowRestoreSourceRef.current ?? orig)
          : (restoreSourceRef.current ?? orig)
      const strokeSrc = segment.mode === "clone" ? orig : restoreSrc
      const workCtx = workCanvas.getContext("2d")
      if (workCtx) paintStroke(workCtx, strokeSrc, segment)
      const displayCtx = displayCanvas?.getContext("2d")
      if (displayCtx) paintStroke(displayCtx, strokeSrc, segment)
    },
    [editTarget, getScaledPoint, onPanChange, updateCursorOverlay]
  )

  const finishStroke = useCallback(() => {
    if (panStateRef.current) {
      panStateRef.current = null
      setIsPanning(false)
    }
    const active = activeStrokeRef.current
    if (!active) return
    activeStrokeRef.current = null
    if (editTarget === "shadow") {
      shadowStrokesRef.current.push(active)
      shadowRedoStackRef.current = []
    } else {
      strokesRef.current.push(active)
      redoStackRef.current = []
    }
    syncCounts(editTarget)
  }, [editTarget, syncCounts])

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
    const strokes = editTarget === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = editTarget === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    const popped = strokes.pop()
    if (!popped) return
    redos.push(popped)
    syncCounts(editTarget)
    redrawLayer(editTarget)
  }, [editTarget, redrawLayer, syncCounts])

  const handleRedo = useCallback(() => {
    const strokes = editTarget === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = editTarget === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    const restored = redos.pop()
    if (!restored) return
    strokes.push(restored)
    syncCounts(editTarget)
    redrawLayer(editTarget)
  }, [editTarget, redrawLayer, syncCounts])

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
      if (cutoutOnly) {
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

  const hasShadow = Boolean(shadowSrc && !cutoutOnly)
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
      setShadowCanvasRef,
      setSubjectCanvasRef,
      shadowBlendMode,
      editingExtraId,
    ]
  )

  return {
    binding,
    hasShadow: Boolean(shadowSrc && !cutoutOnly),
    editTarget,
    setEditTarget: handleSelectEditTarget,
    mode,
    setMode,
    brushSize,
    setBrushSize,
    blendStrength,
    setBlendStrength,
    hasCloneSource,
    clearCloneSource: () => {
      cloneSourceRef.current = null
      setHasCloneSource(false)
    },
    strokeCount,
    redoCount,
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
      <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b bg-card/90 px-3 py-1.5">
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

          <div className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border bg-muted/40 px-1.5">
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

          {(eraser.mode === "blend" || eraser.mode === "clone") && (
            <div className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border bg-muted/40 px-1.5">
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

          {eraser.mode === "clone" && (
            <button
              type="button"
              onClick={eraser.clearCloneSource}
              title="Klik untuk ambil sampel area bersih baru (atau tahan Alt+Klik)"
              className={cn(
                "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium whitespace-nowrap transition",
                eraser.hasCloneSource
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              )}
            >
              <PipetteIcon className="size-3" />
              {eraser.hasCloneSource ? "Re-pick" : "Pick Source"}
            </button>
          )}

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
            disabled={eraser.strokeCount === 0}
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
            disabled={eraser.redoCount === 0}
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
    </>
  )
}
