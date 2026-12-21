"use client"

import type { PointerEvent as ReactPointerEvent } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { blobToDataUrl, loadImageBitmap as loadBitmap } from "@/lib/utils"
import type { ForegroundFit } from "@/lib/color-harmonize"
import {
  BlendIcon,
  CheckIcon,
  EraserIcon,
  EyeIcon,
  EyeOffIcon,
  HandIcon,
  LoaderCircleIcon,
  PaintbrushIcon,
  Redo2Icon,
  RotateCcwIcon,
  Undo2Icon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"

type BrushMode = "erase" | "blend" | "restore" | "pan"

type StrokePoint = {
  x: number
  y: number
}

type BrushStroke = {
  mode: "erase" | "blend" | "restore"
  size: number
  points: StrokePoint[]
}

type SubjectEraserDialogProps = {
  open: boolean
  backgroundSrc: string
  subjectSrc: string
  shadowSrc?: string
  shadowOpacity?: number
  shadowEnabled?: boolean
  shadowOffsetX?: number
  shadowOffsetY?: number
  subjectOffsetX?: number
  subjectOffsetY?: number
  originalSrc?: string
  subjectFit?: ForegroundFit | null
  cutoutOnly?: boolean
  onApply: (result: {
    subjectLayerSrc: string
    shadowLayerSrc?: string
    compositedSrc: string
  }) => void
  onClose: () => void
}

/**
 * Estimates uniform scale + shift of `fgBitmap` relative to `fullOrigBitmap` when `subjectFit`
 * metadata wasn't saved (e.g., cached results generated before this update).
 */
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

  ctx.drawImage(fgBitmap, 0, 0, sw, sh)
  const fgData = ctx.getImageData(0, 0, sw, sh).data
  ctx.clearRect(0, 0, sw, sh)
  ctx.drawImage(fullOrigBitmap, 0, 0, sw, sh)
  const origData = ctx.getImageData(0, 0, sw, sh).data
  c.width = 0
  c.height = 0

  const fgLum = new Float32Array(sw * sh)
  const origLum = new Float32Array(sw * sh)
  for (let i = 0, p = 0; i < sw * sh; i += 1, p += 4) {
    fgLum[i] = fgData[p] * 0.3 + fgData[p + 1] * 0.59 + fgData[p + 2] * 0.11
    origLum[i] = origData[p] * 0.3 + origData[p + 1] * 0.59 + origData[p + 2] * 0.11
  }

  const origEdge = new Float32Array(sw * sh)
  for (let y = 1; y < sh - 1; y += 1) {
    const row = y * sw
    for (let x = 1; x < sw - 1; x += 1) {
      const i = row + x
      origEdge[i] =
        Math.abs(origLum[i + 1] - origLum[i - 1]) + Math.abs(origLum[i + sw] - origLum[i - sw])
    }
  }

  const pts: number[] = []
  let sumX = 0
  let sumY = 0
  for (let y = 2; y < sh - 2; y += 2) {
    const row = y * sw
    for (let x = 2; x < sw - 2; x += 2) {
      const i = row + x
      if (fgData[i * 4 + 3] >= 200) {
        const edge =
          Math.abs(fgLum[i + 1] - fgLum[i - 1]) + Math.abs(fgLum[i + sw] - fgLum[i - sw])
        pts.push(x, y, edge)
        sumX += x
        sumY += y
      }
    }
  }
  const count = pts.length / 3
  if (count < 100) return null
  const cx = sumX / count
  const cy = sumY / count

  const evalFit = (s: number, dx: number, dy: number, cutoff: number): number => {
    const invS = 1 / s
    let err = 0
    for (let p = 0; p < pts.length; p += 3) {
      const ox = Math.round(cx + (pts[p] - cx - dx) * invS)
      const oy = Math.round(cy + (pts[p + 1] - cy - dy) * invS)
      const ux = ox < 1 ? 1 : ox >= sw - 1 ? sw - 2 : ox
      const uy = oy < 1 ? 1 : oy >= sh - 1 ? sh - 2 : oy
      err += Math.abs(pts[p + 2] - origEdge[uy * sw + ux])
      if (err >= cutoff) return err
    }
    return err
  }

  const zeroErr = evalFit(1, 0, 0, Number.POSITIVE_INFINITY)
  let bestS = 1
  let bestDx = 0
  let bestDy = 0
  let bestErr = zeroErr
  const maxShift = 28
  for (const s of [0.9, 0.92, 0.94, 0.96, 0.98, 1, 1.02, 1.04, 1.06, 1.08, 1.1, 1.12]) {
    for (let dy = -maxShift; dy <= maxShift; dy += 2) {
      for (let dx = -maxShift; dx <= maxShift; dx += 2) {
        const err = evalFit(s, dx, dy, bestErr)
        if (err < bestErr) {
          bestErr = err
          bestS = s
          bestDx = dx
          bestDy = dy
        }
      }
    }
  }
  const baseS = bestS
  const baseDx = bestDx
  const baseDy = bestDy
  for (const s of [baseS - 0.005, baseS, baseS + 0.005]) {
    for (let dy = baseDy - 1; dy <= baseDy + 1; dy += 1) {
      for (let dx = baseDx - 1; dx <= baseDx + 1; dx += 1) {
        const err = evalFit(s, dx, dy, bestErr)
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

function paintStroke(
  ctx: CanvasRenderingContext2D,
  origSubject: HTMLCanvasElement,
  stroke: BrushStroke
) {
  if (stroke.points.length === 0) return

  if (stroke.mode === "erase" || stroke.mode === "blend") {
    const isBlend = stroke.mode === "blend"
    const radius = stroke.size / 2
    const innerRadius = isBlend ? 0 : radius * 0.28
    const centerAlpha = isBlend ? 0.12 : 1
    ctx.save()
    ctx.globalCompositeOperation = "destination-out"
    for (let i = 0; i < stroke.points.length; i += 1) {
      const a = stroke.points[i]
      const prev = i > 0 ? stroke.points[i - 1] : a
      const dist = Math.hypot(a.x - prev.x, a.y - prev.y)
      const steps = Math.max(1, Math.ceil(dist / Math.max(2, radius * 0.25)))
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps
        const cx = prev.x + (a.x - prev.x) * t
        const cy = prev.y + (a.y - prev.y) * t
        const grad = ctx.createRadialGradient(cx, cy, innerRadius, cx, cy, radius)
        if (isBlend) {
          grad.addColorStop(0, `rgba(0,0,0,${centerAlpha})`)
          grad.addColorStop(0.35, `rgba(0,0,0,${(centerAlpha * 0.45).toFixed(3)})`)
          grad.addColorStop(0.7, `rgba(0,0,0,${(centerAlpha * 0.12).toFixed(3)})`)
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

  // Restore mode: stamp original subject pixels only within the brush bounding rect.
  const radius = stroke.size / 2
  const srcW = origSubject.width
  const srcH = origSubject.height
  ctx.save()
  ctx.globalCompositeOperation = "source-over"
  for (let i = 0; i < stroke.points.length; i += 1) {
    const a = stroke.points[i]
    const prev = i > 0 ? stroke.points[i - 1] : a
    const dist = Math.hypot(a.x - prev.x, a.y - prev.y)
    const steps = Math.max(1, Math.ceil(dist / Math.max(2, radius * 0.35)))
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps
      const cx = prev.x + (a.x - prev.x) * t
      const cy = prev.y + (a.y - prev.y) * t
      const sx = Math.max(0, Math.floor(cx - radius))
      const sy = Math.max(0, Math.floor(cy - radius))
      const sw = Math.min(srcW, Math.ceil(cx + radius)) - sx
      const sh = Math.min(srcH, Math.ceil(cy + radius)) - sy
      if (sw <= 0 || sh <= 0) continue
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(origSubject, sx, sy, sw, sh, sx, sy, sw, sh)
      ctx.restore()
    }
  }
  ctx.restore()
}

export function SubjectEraserDialog({
  open,
  backgroundSrc,
  subjectSrc,
  shadowSrc,
  shadowOpacity = 100,
  shadowEnabled = true,
  shadowOffsetX = 0,
  shadowOffsetY = 0,
  subjectOffsetX = 0,
  subjectOffsetY = 0,
  originalSrc,
  subjectFit,
  cutoutOnly = false,
  onApply,
  onClose,
}: SubjectEraserDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const shadowCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const panStateRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null)
  const origSubjectRef = useRef<HTMLCanvasElement | null>(null)
  const origShadowRef = useRef<HTMLCanvasElement | null>(null)
  const restoreSourceRef = useRef<HTMLCanvasElement | null>(null)
  const bgBitmapRef = useRef<ImageBitmap | null>(null)
  const activeStrokeRef = useRef<BrushStroke | null>(null)
  const strokesRef = useRef<BrushStroke[]>([])
  const redoStackRef = useRef<BrushStroke[]>([])
  const shadowStrokesRef = useRef<BrushStroke[]>([])
  const shadowRedoStackRef = useRef<BrushStroke[]>([])

  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isApplying, setIsApplying] = useState(false)
  const [editTarget, setEditTarget] = useState<"subject" | "shadow">("subject")
  const [mode, setMode] = useState<BrushMode>("erase")
  const [isSpaceDown, setIsSpaceDown] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [brushSize, setBrushSize] = useState(28)
  const [zoom, setZoom] = useState(1)
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [strokeCount, setStrokeCount] = useState(0)
  const [redoCount, setRedoCount] = useState(0)
  const [showSubject, setShowSubject] = useState(true)
  const [showShadow, setShowShadow] = useState(shadowEnabled)
  const [showBg, setShowBg] = useState(!cutoutOnly)
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null)

  const redrawLayer = useCallback((layer: "subject" | "shadow") => {
    const canvas = layer === "shadow" ? shadowCanvasRef.current : canvasRef.current
    const orig = layer === "shadow" ? origShadowRef.current : origSubjectRef.current
    if (!canvas || !orig) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const restoreSrc = layer === "shadow" ? orig : (restoreSourceRef.current ?? orig)
    const strokes = layer === "shadow" ? shadowStrokesRef.current : strokesRef.current
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(orig, 0, 0)
    for (const stroke of strokes) {
      paintStroke(ctx, restoreSrc, stroke)
    }
  }, [])

  const syncCounts = useCallback((target: "subject" | "shadow") => {
    const strokes = target === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = target === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    setStrokeCount(strokes.length)
    setRedoCount(redos.length)
  }, [])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const canvasEl = canvasRef.current
    const shadowCanvasEl = shadowCanvasRef.current
    strokesRef.current = []
    redoStackRef.current = []
    shadowStrokesRef.current = []
    shadowRedoStackRef.current = []

    Promise.all([
      loadBitmap(backgroundSrc),
      loadBitmap(subjectSrc),
      shadowSrc && !cutoutOnly ? loadBitmap(shadowSrc).catch(() => null) : Promise.resolve(null),
      originalSrc ? loadBitmap(originalSrc).catch(() => null) : Promise.resolve(null),
    ])
      .then(([bgBitmap, fgBitmap, shBitmap, fullOrigBitmap]) => {
        if (cancelled) {
          bgBitmap.close()
          fgBitmap.close()
          shBitmap?.close()
          fullOrigBitmap?.close()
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
        const fgDx = Math.round((subjectOffsetX / 100) * w)
        const fgDy = Math.round((subjectOffsetY / 100) * h)
        if (origCtx) {
          origCtx.drawImage(fgBitmap, fgDx, fgDy, w, h)
        }
        if (fullOrigBitmap) {
          const resolvedFit = subjectFit ?? estimateOriginalToSubjectFit(fgBitmap, fullOrigBitmap)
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
            // Overlay harmonized subject inside the cutout so restored interior pixels stay color-matched.
            restoreCtx.drawImage(origCanvas, 0, 0, w, h)
          }
          fullOrigBitmap.close()
          restoreSourceRef.current = restoreCanvas
        } else {
          restoreSourceRef.current = null
        }
        fgBitmap.close()
        origSubjectRef.current = origCanvas

        if (shBitmap) {
          const shOrigCanvas = document.createElement("canvas")
          shOrigCanvas.width = w
          shOrigCanvas.height = h
          const shCtx = shOrigCanvas.getContext("2d")
          const shDx = Math.round((shadowOffsetX / 100) * w)
          const shDy = Math.round((shadowOffsetY / 100) * h)
          if (shCtx) {
            shCtx.drawImage(shBitmap, shDx, shDy, w, h)
          }
          shBitmap.close()
          origShadowRef.current = shOrigCanvas
        } else {
          origShadowRef.current = null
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
      if (origSubjectRef.current) {
        origSubjectRef.current.width = 0
        origSubjectRef.current.height = 0
        origSubjectRef.current = null
      }
      if (origShadowRef.current) {
        origShadowRef.current.width = 0
        origShadowRef.current.height = 0
        origShadowRef.current = null
      }
      if (restoreSourceRef.current) {
        restoreSourceRef.current.width = 0
        restoreSourceRef.current.height = 0
        restoreSourceRef.current = null
      }
      if (canvasEl) {
        canvasEl.width = 0
        canvasEl.height = 0
      }
      if (shadowCanvasEl) {
        shadowCanvasEl.width = 0
        shadowCanvasEl.height = 0
      }
    }
  }, [
    open,
    backgroundSrc,
    subjectSrc,
    shadowSrc,
    shadowOffsetX,
    shadowOffsetY,
    subjectOffsetX,
    subjectOffsetY,
    cutoutOnly,
    originalSrc,
    subjectFit,
  ])

  useEffect(() => {
    if (!dimensions || !canvasRef.current || !origSubjectRef.current) return
    canvasRef.current.width = dimensions.width
    canvasRef.current.height = dimensions.height
    redrawLayer("subject")
    if (shadowCanvasRef.current && origShadowRef.current) {
      shadowCanvasRef.current.width = dimensions.width
      shadowCanvasRef.current.height = dimensions.height
      redrawLayer("shadow")
    }
  }, [dimensions, redrawLayer])

  useEffect(() => {
    const container = viewportRef.current
    if (!open || !container) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      const delta = event.deltaY < 0 ? 0.25 : -0.25
      setZoom((prev) => {
        const next = Math.min(10, Math.max(1, Number((prev + delta).toFixed(2))))
        if (next === 1) setPanOffset({ x: 0, y: 0 })
        return next
      })
    }
    container.addEventListener("wheel", handleWheel, { passive: false })
    return () => container.removeEventListener("wheel", handleWheel)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        event.preventDefault()
        if (!event.repeat) setIsSpaceDown(true)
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

  const getScaledPoint = useCallback((event: ReactPointerEvent<HTMLCanvasElement>): StrokePoint | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height
    return { x, y }
  }, [])

  const getImageBrushSize = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return brushSize
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0) return brushSize
    return Math.max(2, (brushSize / rect.width) * canvas.width)
  }, [brushSize])

  const isPanTool = mode === "pan" || isSpaceDown

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (isPanTool || event.button === 1 || event.button === 2) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      panStateRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        originX: panOffset.x,
        originY: panOffset.y,
      }
      setIsPanning(true)
      return
    }
    if (event.button !== 0 || isLoading || isApplying) return
    const pt = getScaledPoint(event)
    const targetCanvas =
      editTarget === "shadow" ? shadowCanvasRef.current : canvasRef.current
    const orig = editTarget === "shadow" ? origShadowRef.current : origSubjectRef.current
    if (!pt || !targetCanvas || !orig) return

    event.currentTarget.setPointerCapture(event.pointerId)

    const stroke: BrushStroke = {
      mode: mode === "restore" ? "restore" : mode === "blend" ? "blend" : "erase",
      size: getImageBrushSize(),
      points: [pt],
    }
    activeStrokeRef.current = stroke
    const ctx = targetCanvas.getContext("2d")
    if (ctx) {
      const restoreSrc = editTarget === "shadow" ? orig : (restoreSourceRef.current ?? orig)
      paintStroke(ctx, restoreSrc, stroke)
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const pan = panStateRef.current
    if (pan) {
      setPanOffset({
        x: pan.originX + (event.clientX - pan.startX),
        y: pan.originY + (event.clientY - pan.startY),
      })
      return
    }
    setCursorPos({ x: event.clientX, y: event.clientY })
    const active = activeStrokeRef.current
    if (!active) return
    const pt = getScaledPoint(event)
    const targetCanvas =
      editTarget === "shadow" ? shadowCanvasRef.current : canvasRef.current
    const orig = editTarget === "shadow" ? origShadowRef.current : origSubjectRef.current
    if (!pt || !targetCanvas || !orig) return

    const prev = active.points[active.points.length - 1]
    active.points.push(pt)
    const ctx = targetCanvas.getContext("2d")
    if (ctx) {
      const restoreSrc = editTarget === "shadow" ? orig : (restoreSourceRef.current ?? orig)
      paintStroke(ctx, restoreSrc, {
        mode: active.mode,
        size: active.size,
        points: [prev, pt],
      })
    }
  }

  const finishStroke = () => {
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
  }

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

  const handleReset = useCallback(() => {
    const strokes = editTarget === "shadow" ? shadowStrokesRef.current : strokesRef.current
    const redos = editTarget === "shadow" ? shadowRedoStackRef.current : redoStackRef.current
    if (strokes.length === 0 && redos.length === 0) return
    strokes.length = 0
    redos.length = 0
    syncCounts(editTarget)
    redrawLayer(editTarget)
  }, [editTarget, redrawLayer, syncCounts])

  const handleApply = async () => {
    const canvas = canvasRef.current
    const bgBitmap = bgBitmapRef.current
    if (!canvas || !bgBitmap || isApplying) return
    setIsApplying(true)
    try {
      const subjectBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export subject layer."))),
          "image/webp",
          1
        )
      })

      const subjectLayerSrc = await blobToDataUrl(subjectBlob)
      if (cutoutOnly) {
        onApply({ subjectLayerSrc, compositedSrc: subjectLayerSrc })
        return
      }

      let nextShadowLayerSrc: string | undefined
      const shadowCanvas = shadowCanvasRef.current
      if (shadowCanvas && origShadowRef.current) {
        const shadowBlob = await new Promise<Blob>((resolve, reject) => {
          shadowCanvas.toBlob(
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
      if (shadowCanvas && origShadowRef.current && showShadow && shadowOpacity > 0) {
        compCtx.save()
        compCtx.globalCompositeOperation = "multiply"
        compCtx.globalAlpha = Math.max(0, Math.min(1, shadowOpacity / 100))
        compCtx.drawImage(shadowCanvas, 0, 0, compCanvas.width, compCanvas.height)
        compCtx.restore()
      }
      compCtx.drawImage(canvas, 0, 0, compCanvas.width, compCanvas.height)

      const compBlob = await new Promise<Blob>((resolve, reject) => {
        compCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export composite."))),
          "image/jpeg",
          0.95
        )
      })

      const compositedSrc = await blobToDataUrl(compBlob)
      onApply({
        subjectLayerSrc,
        shadowLayerSrc: nextShadowLayerSrc,
        compositedSrc,
      })
    } finally {
      setIsApplying(false)
    }
  }

  if (!open || typeof document === "undefined") return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-2.5">
        <div className="flex items-center gap-2">
          <EraserIcon className="size-4 text-primary" />
          <span className="text-sm font-semibold">Subject Edge Eraser</span>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            Brush over stray hair or leftover spots to reveal the clean AI background.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {shadowSrc && !cutoutOnly && (
            <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
              {(
                [
                  { id: "subject", label: "Subject" },
                  { id: "shadow", label: "Shadow" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur()
                    setEditTarget(t.id)
                    syncCounts(t.id)
                  }}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition",
                    editTarget === t.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setMode("erase")}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition",
                mode === "erase"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <EraserIcon className="size-3.5" />
              Erase
            </button>
            <button
              type="button"
              onClick={() => setMode("blend")}
              title="Softly blend subject edge into the AI background underneath"
              className={cn(
                "inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition",
                mode === "blend"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <BlendIcon className="size-3.5" />
              Blend
            </button>
            <button
              type="button"
              onClick={() => setMode("restore")}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition",
                mode === "restore"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <PaintbrushIcon className="size-3.5" />
              Restore
            </button>
            <button
              type="button"
              onClick={() => setMode("pan")}
              title="Pan / Geser (or hold Space / Right-drag)"
              className={cn(
                "inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition",
                mode === "pan"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <HandIcon className="size-3.5" />
              Pan
            </button>
          </div>

          <div
            className={cn(
              "flex items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1 transition-opacity",
              mode === "pan" && "pointer-events-none opacity-40"
            )}
          >
            <span className="text-xs text-muted-foreground">Size</span>
            <div className="w-24">
              <Slider
                min={4}
                max={100}
                step={1}
                disabled={mode === "pan"}
                value={[brushSize]}
                onValueChange={(vals) => {
                  const next = Array.isArray(vals) ? vals[0] : vals
                  if (typeof next === "number") setBrushSize(next)
                }}
              />
            </div>
            <span className="w-8 text-right font-mono text-xs">{brushSize}px</span>
          </div>

          <div className="inline-flex items-center gap-1 rounded-md border bg-muted/30 px-1.5 py-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() =>
                setZoom((z) => {
                  const next = Math.max(1, Number((z - 0.5).toFixed(1)))
                  if (next === 1) setPanOffset({ x: 0, y: 0 })
                  return next
                })
              }
              disabled={zoom <= 1}
              aria-label="Zoom out"
            >
              <ZoomOutIcon className="size-3.5" />
            </Button>
            <span className="w-11 text-center font-mono text-xs">{Math.round(zoom * 100)}%</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setZoom((z) => Math.min(10, Number((z + 0.5).toFixed(1))))}
              disabled={zoom >= 10}
              aria-label="Zoom in"
            >
              <ZoomInIcon className="size-3.5" />
            </Button>
          </div>

          <div className="inline-flex items-center gap-1 rounded-md border bg-muted/30 p-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur()
                setShowSubject((v) => !v)
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition",
                showSubject
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              title={showSubject ? "Hide Subject layer" : "Show Subject layer"}
            >
              {showSubject ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
              Subj
            </button>
            {shadowSrc && !cutoutOnly && (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur()
                  setShowShadow((v) => !v)
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition",
                  showShadow
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                title={showShadow ? "Hide Shadow layer" : "Show Shadow layer"}
              >
                {showShadow ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
                Shad
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur()
                setShowBg((v) => !v)
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition",
                showBg
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              title={showBg ? "Hide Background layer" : "Show Background layer"}
            >
              {showBg ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
              BG
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleUndo}
            disabled={strokeCount === 0 || isApplying}
          >
            <Undo2Icon className="size-3.5" />
            Undo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRedo}
            disabled={redoCount === 0 || isApplying}
          >
            <Redo2Icon className="size-3.5" />
            Redo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            disabled={strokeCount === 0 || isApplying}
          >
            <RotateCcwIcon className="size-3.5" />
            Reset
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isApplying}>
            <XIcon className="size-3.5" />
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleApply()}
            disabled={isLoading || isApplying || strokeCount === 0}
          >
            {isApplying ? (
              <LoaderCircleIcon className="size-3.5 animate-spin" />
            ) : (
              <CheckIcon className="size-3.5" />
            )}
            Apply
          </Button>
        </div>
      </div>

      <div
        ref={viewportRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(event) => {
          if (event.button === 1 || event.button === 2) {
            event.preventDefault()
            panStateRef.current = {
              startX: event.clientX,
              startY: event.clientY,
              originX: panOffset.x,
              originY: panOffset.y,
            }
            setIsPanning(true)
          }
        }}
        onPointerMove={(event) => {
          const pan = panStateRef.current
          if (!pan) return
          setPanOffset({
            x: pan.originX + (event.clientX - pan.startX),
            y: pan.originY + (event.clientY - pan.startY),
          })
        }}
        onPointerUp={() => {
          panStateRef.current = null
          setIsPanning(false)
        }}
        onPointerCancel={() => {
          panStateRef.current = null
          setIsPanning(false)
        }}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-6"
      >
        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" />
            Loading layers...
          </div>
        )}
        {loadError && !isLoading && (
          <div className="text-sm text-destructive">{loadError}</div>
        )}
        {dimensions && !isLoading && (
          <div
            className="relative shrink-0 overflow-hidden rounded-lg border bg-black/50 shadow-2xl"
            style={{
              height: "76vh",
              aspectRatio: `${dimensions.width} / ${dimensions.height}`,
              transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoom})`,
              transformOrigin: "center center",
              ...(!showBg
                ? {
                    backgroundImage:
                      "linear-gradient(45deg, #27272a 25%, transparent 25%), linear-gradient(-45deg, #27272a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272a 75%), linear-gradient(-45deg, transparent 75%, #27272a 75%)",
                    backgroundSize: "16px 16px",
                    backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                    backgroundColor: "#18181b",
                  }
                : {}),
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={backgroundSrc}
              alt="Background layer"
              draggable={false}
              style={{ opacity: showBg ? 1 : 0 }}
              className="pointer-events-none h-full w-full select-none object-contain"
            />
            {shadowSrc && !cutoutOnly && (
              <canvas
                ref={shadowCanvasRef}
                style={{
                  opacity: showShadow ? shadowOpacity / 100 : 0,
                  mixBlendMode: "multiply",
                }}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            )}
            <canvas
              ref={canvasRef}
              onContextMenu={(e) => e.preventDefault()}
              onPointerEnter={(e) => setCursorPos({ x: e.clientX, y: e.clientY })}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              onPointerLeave={() => {
                setCursorPos(null)
                finishStroke()
              }}
              style={{
                cursor: isPanTool ? (isPanning ? "grabbing" : "grab") : "none",
                opacity: showSubject ? 1 : 0,
              }}
              className="absolute inset-0 h-full w-full touch-none"
            />
          </div>
        )}
      </div>

      {cursorPos && !isPanTool && !isPanning && (
        <div
          className="pointer-events-none fixed z-[60] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{
            left: cursorPos.x,
            top: cursorPos.y,
            width: brushSize,
            height: brushSize,
          }}
        />
      )}
    </div>,
    document.body
  )
}
