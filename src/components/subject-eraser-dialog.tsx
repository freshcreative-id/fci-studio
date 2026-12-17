"use client"

import type { PointerEvent as ReactPointerEvent } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { blobToDataUrl, loadImageBitmap as loadBitmap } from "@/lib/utils"
import {
  BlendIcon,
  CheckIcon,
  EraserIcon,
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
  onApply: (result: { subjectLayerSrc: string; compositedSrc: string }) => void
  onClose: () => void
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
  onApply,
  onClose,
}: SubjectEraserDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const panStateRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null)
  const origSubjectRef = useRef<HTMLCanvasElement | null>(null)
  const bgBitmapRef = useRef<ImageBitmap | null>(null)
  const activeStrokeRef = useRef<BrushStroke | null>(null)
  const strokesRef = useRef<BrushStroke[]>([])
  const redoStackRef = useRef<BrushStroke[]>([])

  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isApplying, setIsApplying] = useState(false)
  const [mode, setMode] = useState<BrushMode>("erase")
  const [isSpaceDown, setIsSpaceDown] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [brushSize, setBrushSize] = useState(28)
  const [zoom, setZoom] = useState(1)
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [strokeCount, setStrokeCount] = useState(0)
  const [redoCount, setRedoCount] = useState(0)
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null)

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current
    const orig = origSubjectRef.current
    if (!canvas || !orig) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(orig, 0, 0)
    for (const stroke of strokesRef.current) {
      paintStroke(ctx, orig, stroke)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const canvasEl = canvasRef.current
    strokesRef.current = []
    redoStackRef.current = []

    Promise.all([loadBitmap(backgroundSrc), loadBitmap(subjectSrc)])
      .then(([bgBitmap, fgBitmap]) => {
        if (cancelled) {
          bgBitmap.close()
          fgBitmap.close()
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
        fgBitmap.close()
        origSubjectRef.current = origCanvas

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
      if (canvasEl) {
        canvasEl.width = 0
        canvasEl.height = 0
      }
    }
  }, [open, backgroundSrc, subjectSrc])

  useEffect(() => {
    const canvas = canvasRef.current
    const orig = origSubjectRef.current
    if (!dimensions || !canvas || !orig) return
    canvas.width = dimensions.width
    canvas.height = dimensions.height
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.clearRect(0, 0, dimensions.width, dimensions.height)
    ctx.drawImage(orig, 0, 0)
  }, [dimensions])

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
      if (event.code === "Space" && !event.repeat) {
        event.preventDefault()
        setIsSpaceDown(true)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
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
    const canvas = canvasRef.current
    const orig = origSubjectRef.current
    if (!pt || !canvas || !orig) return

    event.currentTarget.setPointerCapture(event.pointerId)

    const stroke: BrushStroke = {
      mode: mode === "restore" ? "restore" : mode === "blend" ? "blend" : "erase",
      size: getImageBrushSize(),
      points: [pt],
    }
    activeStrokeRef.current = stroke
    const ctx = canvas.getContext("2d")
    if (ctx) {
      paintStroke(ctx, orig, stroke)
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
    const canvas = canvasRef.current
    const orig = origSubjectRef.current
    if (!pt || !canvas || !orig) return

    const prev = active.points[active.points.length - 1]
    active.points.push(pt)
    const ctx = canvas.getContext("2d")
    if (ctx) {
      paintStroke(ctx, orig, {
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
    strokesRef.current.push(active)
    redoStackRef.current = []
    setStrokeCount(strokesRef.current.length)
    setRedoCount(0)
  }

  const handleUndo = useCallback(() => {
    const popped = strokesRef.current.pop()
    if (!popped) return
    redoStackRef.current.push(popped)
    setStrokeCount(strokesRef.current.length)
    setRedoCount(redoStackRef.current.length)
    redrawAll()
  }, [redrawAll])

  const handleRedo = useCallback(() => {
    const restored = redoStackRef.current.pop()
    if (!restored) return
    strokesRef.current.push(restored)
    setStrokeCount(strokesRef.current.length)
    setRedoCount(redoStackRef.current.length)
    redrawAll()
  }, [redrawAll])

  const handleReset = useCallback(() => {
    if (strokesRef.current.length === 0 && redoStackRef.current.length === 0) return
    strokesRef.current = []
    redoStackRef.current = []
    setStrokeCount(0)
    setRedoCount(0)
    redrawAll()
  }, [redrawAll])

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

      const compCanvas = document.createElement("canvas")
      compCanvas.width = bgBitmap.width
      compCanvas.height = bgBitmap.height
      const compCtx = compCanvas.getContext("2d")
      if (!compCtx) throw new Error("Canvas context unavailable.")
      compCtx.drawImage(bgBitmap, 0, 0, compCanvas.width, compCanvas.height)
      compCtx.drawImage(canvas, 0, 0, compCanvas.width, compCanvas.height)

      const compBlob = await new Promise<Blob>((resolve, reject) => {
        compCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export composite."))),
          "image/jpeg",
          0.95
        )
      })

      const [subjectLayerSrc, compositedSrc] = await Promise.all([
        blobToDataUrl(subjectBlob),
        blobToDataUrl(compBlob),
      ])

      onApply({ subjectLayerSrc, compositedSrc })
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
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={backgroundSrc}
              alt="Background layer"
              draggable={false}
              className="pointer-events-none h-full w-full select-none object-contain"
            />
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
