"use client"

import type { PointerEvent as ReactPointerEvent } from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertCircleIcon,
  EraserIcon,
  HandIcon,
  ImagePlusIcon,
  LassoSelectIcon,
  LayersIcon,
  LoaderCircleIcon,
  PaintbrushIcon,
  Trash2Icon,
  Undo2Icon,
  WandSparklesIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react"

import { SlashPromptTextarea } from "@/components/slash-prompt-textarea"
import { Button } from "@/components/ui/button"
import { isCjkLocale, type Locale } from "@/lib/i18n"
import { createRegionMaskBlob, type MaskPoint, type MaskRegion } from "@/lib/mask"
import { runSmartSelectPoint } from "@/lib/smart-select"
import {
  REGION_EDIT_ACTIONS,
  getRegionEditCopy,
  type RegionEditAction,
} from "@/lib/region-edit"
import { cn } from "@/lib/utils"

const ACTION_ICONS = {
  remove: EraserIcon,
  repair: WrenchIcon,
  fill: PaintbrushIcon,
} as const

const MIN_POINT_DISTANCE = 0.002

type RegionEditorProps = {
  imageSelector: string
  imageLabel: string
  locale: Locale
  zoom: number
  targetLayers?: Array<{ id: string; label: string }>
  initialTargetLayer?: string
  onZoomChange: (nextZoom: number) => void
  onApply: (input: {
    action: RegionEditAction
    mask: Blob
    prompt: string
    referenceFiles?: File[]
    targetLayer?: string
    saveAsNewLayer?: boolean
  }) => Promise<void>
  onClose: () => void
}

type RegionEditorTool = "lasso" | "smart" | "move"

type ImageRect = {
  left: number
  top: number
  width: number
  height: number
}

type TargetRect = {
  left: number
  top: number
  width: number
  height: number
  imgLeft: number
  imgTop: number
  imgWidth: number
  imgHeight: number
  viewBox: string
  naturalWidth: number
  naturalHeight: number
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

function toPointsAttribute(points: MaskPoint[]) {
  return points.map((point) => `${point.x},${point.y}`).join(" ")
}

function sameRect(a: TargetRect | null, b: TargetRect) {
  return (
    a !== null &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height &&
    a.imgLeft === b.imgLeft &&
    a.imgTop === b.imgTop &&
    a.imgWidth === b.imgWidth &&
    a.imgHeight === b.imgHeight &&
    a.viewBox === b.viewBox &&
    a.naturalWidth === b.naturalWidth &&
    a.naturalHeight === b.naturalHeight
  )
}

/**
 * Tracks the rendered rectangle of the image being edited so the lasso layer
 * can sit exactly on top of it, even while the result view is zoomed or panned.
 * The visible part is clipped to the image viewport, and the SVG viewBox maps
 * pointer coordinates back to the full image.
 */
function useTargetRect(selector: string) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const imageRectRef = useRef<ImageRect | null>(null)
  const [rect, setRect] = useState<TargetRect | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let frame = 0

    const measure = () => {
      frame = 0
      const root = rootRef.current
      const image = document.querySelector<HTMLImageElement>(selector)

      if (root && image) {
        if (image.complete && image.naturalWidth === 0) {
          setFailed(true)
        } else {
          setFailed(false)
          const rootRect = root.getBoundingClientRect()
          const imageRect = image.getBoundingClientRect()
          const viewportRect = (image.parentElement ?? image).getBoundingClientRect()
          const left = Math.max(imageRect.left, viewportRect.left)
          const top = Math.max(imageRect.top, viewportRect.top)
          const right = Math.min(imageRect.right, viewportRect.right)
          const bottom = Math.min(imageRect.bottom, viewportRect.bottom)

          imageRectRef.current = {
            left: imageRect.left,
            top: imageRect.top,
            width: imageRect.width,
            height: imageRect.height,
          }

          if (right - left > 0 && bottom - top > 0 && imageRect.width > 0 && imageRect.height > 0) {
            const next: TargetRect = {
              left: left - rootRect.left,
              top: top - rootRect.top,
              width: right - left,
              height: bottom - top,
              imgLeft: imageRect.left - left,
              imgTop: imageRect.top - top,
              imgWidth: imageRect.width,
              imgHeight: imageRect.height,
              viewBox: [
                (left - imageRect.left) / imageRect.width,
                (top - imageRect.top) / imageRect.height,
                (right - left) / imageRect.width,
                (bottom - top) / imageRect.height,
              ].join(" "),
              naturalWidth: image.naturalWidth || Math.round(imageRect.width),
              naturalHeight: image.naturalHeight || Math.round(imageRect.height),
            }

            setRect((current) => (sameRect(current, next) ? current : next))
          }
        }
      }
    }

    const scheduleMeasure = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(measure)
      }
    }

    scheduleMeasure()

    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleMeasure) : null
    const image = document.querySelector<HTMLImageElement>(selector)
    if (observer) {
      if (rootRef.current) observer.observe(rootRef.current)
      if (image) {
        observer.observe(image)
        if (image.parentElement) observer.observe(image.parentElement)
      }
    }
    image?.addEventListener("load", scheduleMeasure)
    image?.addEventListener("error", scheduleMeasure)
    window.addEventListener("resize", scheduleMeasure)
    window.addEventListener("scroll", scheduleMeasure, true)

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      image?.removeEventListener("load", scheduleMeasure)
      image?.removeEventListener("error", scheduleMeasure)
      window.removeEventListener("resize", scheduleMeasure)
      window.removeEventListener("scroll", scheduleMeasure, true)
    }
  }, [selector])

  return { rootRef, rect, imageRectRef, failed }
}

export function RegionEditor({
  imageSelector,
  imageLabel,
  locale,
  zoom,
  targetLayers,
  initialTargetLayer,
  onZoomChange,
  onApply,
  onClose,
}: RegionEditorProps) {
  const copy = useMemo(() => getRegionEditCopy(locale), [locale])
  const isCjk = isCjkLocale(locale)
  const [targetLayer, setTargetLayer] = useState<string>(
    () => initialTargetLayer || targetLayers?.[0]?.id || "background"
  )
  const { rootRef, rect, imageRectRef, failed: imageError } = useTargetRect(imageSelector)
  const lassoLayerRef = useRef<HTMLDivElement | null>(null)
  const draftRef = useRef<MaskPoint[] | null>(null)
  const [tool, setTool] = useState<RegionEditorTool>("smart")
  const [isSpacePanning, setIsSpacePanning] = useState(false)
  const [regions, setRegions] = useState<MaskRegion[]>([])
  const [smartMasks, setSmartMasks] = useState<{ maskBlob: Blob; previewUrl: string }[]>([])
  const [isSmartSelecting, setIsSmartSelecting] = useState(false)
  const [draft, setDraft] = useState<MaskPoint[] | null>(null)
  const [action, setAction] = useState<RegionEditAction>("remove")
  const [saveAsNewLayer, setSaveAsNewLayer] = useState(false)
  const [prompts, setPrompts] = useState<Record<RegionEditAction, string>>(() => ({
    remove: copy.actions.remove.defaultPrompt,
    repair: copy.actions.repair.defaultPrompt,
    fill: copy.actions.fill.defaultPrompt,
  }))
  const [referenceItems, setReferenceItems] = useState<
    { id: string; file: File; previewUrl: string }[]
  >([])
  const referenceInputRef = useRef<HTMLInputElement | null>(null)
  const referenceItemsRef = useRef(referenceItems)
  const smartMasksRef = useRef(smartMasks)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    referenceItemsRef.current = referenceItems
  }, [referenceItems])

  useEffect(() => {
    smartMasksRef.current = smartMasks
  }, [smartMasks])

  useEffect(() => {
    return () => {
      for (const item of referenceItemsRef.current) {
        URL.revokeObjectURL(item.previewUrl)
      }
      for (const item of smartMasksRef.current) {
        URL.revokeObjectURL(item.previewUrl)
      }
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onClose()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isSubmitting, onClose])

  useEffect(() => {
    const node = lassoLayerRef.current

    if (!node) {
      return
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault()
      const step = event.deltaY < 0 ? 0.25 : -0.25
      onZoomChange(zoom + step)
    }

    node.addEventListener("wheel", handleWheel, { passive: false })
    return () => node.removeEventListener("wheel", handleWheel)
  }, [onZoomChange, rect, zoom])

  const clearDraft = useCallback(() => {
    draftRef.current = null
    setDraft(null)
  }, [])

  useEffect(() => {
    function handleSpaceDown(event: KeyboardEvent) {
      if (event.code !== "Space" || event.repeat) {
        return
      }

      const target = event.target

      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) {
        return
      }

      clearDraft()
      setIsSpacePanning(true)
      event.preventDefault()
    }

    function handleSpaceUp(event: KeyboardEvent) {
      if (event.code === "Space") {
        setIsSpacePanning(false)
      }
    }

    function handleWindowBlur() {
      setIsSpacePanning(false)
    }

    window.addEventListener("keydown", handleSpaceDown)
    window.addEventListener("keyup", handleSpaceUp)
    window.addEventListener("blur", handleWindowBlur)

    return () => {
      window.removeEventListener("keydown", handleSpaceDown)
      window.removeEventListener("keyup", handleSpaceUp)
      window.removeEventListener("blur", handleWindowBlur)
    }
  }, [clearDraft])

  const getPoint = useCallback((event: ReactPointerEvent<SVGSVGElement>): MaskPoint => {
    const imageRect = imageRectRef.current

    if (!imageRect || imageRect.width === 0 || imageRect.height === 0) {
      return { x: 0, y: 0 }
    }

    return {
      x: clamp01((event.clientX - imageRect.left) / imageRect.width),
      y: clamp01((event.clientY - imageRect.top) / imageRect.height),
    }
  }, [imageRectRef])

  async function handleSmartSelect(input: {
    point?: MaskPoint
    box?: { minX: number; minY: number; maxX: number; maxY: number }
  }) {
    const imgEl = document.querySelector<HTMLImageElement>(imageSelector)
    const imageSrc = imgEl?.currentSrc || imgEl?.src
    if (!imageSrc || isSmartSelecting) return
    setIsSmartSelecting(true)
    setError(null)
    try {
      const result = await runSmartSelectPoint({ imageSrc, ...input })
      setSmartMasks((current) => [...current, result])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Smart select failed.")
    } finally {
      setIsSmartSelecting(false)
    }
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (isSubmitting || isSmartSelecting || event.button !== 0) {
      return
    }

    event.preventDefault()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture can fail for synthetic or already-released pointers.
    }
    const point = getPoint(event)
    draftRef.current = [point]
    setDraft([point])
    setError(null)
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const currentDraft = draftRef.current

    if (!currentDraft || isSubmitting) {
      return
    }

    const point = getPoint(event)
    const lastPoint = currentDraft[currentDraft.length - 1]

    if (Math.hypot(point.x - lastPoint.x, point.y - lastPoint.y) < MIN_POINT_DISTANCE) {
      return
    }

    const nextDraft = [...currentDraft, point]
    draftRef.current = nextDraft
    setDraft(nextDraft)
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    const finishedDraft = draftRef.current

    if (!finishedDraft) {
      return
    }

    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Pointer capture may already be released by the browser.
    }

    draftRef.current = null
    setDraft(null)

    if (tool === "smart") {
      if (finishedDraft.length === 1) {
        void handleSmartSelect({ point: finishedDraft[0] })
        return
      }
      let minX = 1
      let minY = 1
      let maxX = 0
      let maxY = 0
      for (const pt of finishedDraft) {
        if (pt.x < minX) minX = pt.x
        if (pt.y < minY) minY = pt.y
        if (pt.x > maxX) maxX = pt.x
        if (pt.y > maxY) maxY = pt.y
      }
      if (maxX - minX < 0.015 && maxY - minY < 0.015) {
        void handleSmartSelect({ point: finishedDraft[0] })
      } else {
        void handleSmartSelect({ box: { minX, minY, maxX, maxY } })
      }
      return
    }

    if (finishedDraft.length >= 3) {
      setRegions((current) => [...current, finishedDraft])
    }
  }

  function handlePointerCancel(event: ReactPointerEvent<SVGSVGElement>) {
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Pointer capture may already be released by the browser.
    }

    clearDraft()
  }

  function handleUndo() {
    if (smartMasks.length > 0 && (regions.length === 0 || tool === "smart")) {
      setSmartMasks((current) => {
        const last = current[current.length - 1]
        if (last) URL.revokeObjectURL(last.previewUrl)
        return current.slice(0, -1)
      })
    } else {
      setRegions((current) => current.slice(0, -1))
    }
    setError(null)
  }

  function handleClear() {
    setRegions([])
    setSmartMasks((current) => {
      current.forEach((m) => URL.revokeObjectURL(m.previewUrl))
      return []
    })
    clearDraft()
    setError(null)
  }

  async function handleApply() {
    if (isSubmitting || isSmartSelecting) {
      return
    }

    if (regions.length === 0 && smartMasks.length === 0) {
      setError(copy.noSelection)
      return
    }

    if (action === "fill" && !prompts.fill.trim() && referenceItems.length === 0) {
      setError(copy.fillRequired)
      return
    }

    if (!rect || imageError) {
      setError(copy.imageFailed)
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      // The model gets a hard-edged selection; the auto feather is applied when the result is placed.
      const mask = await createRegionMaskBlob(regions, {
        expandPx: 4,
        featherPx: 0,
        height: rect.naturalHeight,
        width: rect.naturalWidth,
        extraMasks: smartMasks.map((m) => m.maskBlob),
      })

      await onApply({
        action,
        mask,
        prompt: prompts[action].trim(),
        referenceFiles: action === "fill" ? referenceItems.map((item) => item.file) : undefined,
        targetLayer,
        saveAsNewLayer: action === "fill" ? saveAsNewLayer : false,
      })
      setIsSubmitting(false)
      onClose()
    } catch (applyError) {
      setIsSubmitting(false)
      setError(applyError instanceof Error && applyError.message ? applyError.message : copy.failed)
    }
  }

  const totalRegionCount = regions.length + smartMasks.length
  const selectionLabel = copy.selectionCount.replace("{count}", String(totalRegionCount))
  const isPanning = tool === "move" || isSpacePanning

  return (
    <>
      <div ref={rootRef} className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
      {rect && !imageError && (
        <div
          ref={lassoLayerRef}
          className={cn(
            "absolute overflow-hidden",
            isPanning ? "pointer-events-none" : "pointer-events-auto"
          )}
          style={{
            height: rect.height,
            left: rect.left,
            top: rect.top,
            width: rect.width,
          }}
        >
          {smartMasks.map((item, idx) => (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              key={`smart-mask-${idx}`}
              alt=""
              src={item.previewUrl}
              style={{
                left: rect.imgLeft,
                top: rect.imgTop,
                width: rect.imgWidth,
                height: rect.imgHeight,
              }}
              className="pointer-events-none absolute max-w-none object-fill"
            />
          ))}
          <svg
            aria-label={imageLabel}
            role="application"
            className={cn(
              "absolute inset-0 h-full w-full touch-none rounded-md",
              isSubmitting
                ? "cursor-progress"
                : isPanning
                  ? "cursor-default"
                  : "cursor-crosshair"
            )}
            preserveAspectRatio="none"
            viewBox={rect.viewBox}
            onPointerCancel={handlePointerCancel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            {regions.map((region, index) => (
              <polygon
                key={`region-${index}`}
                fill="rgba(59,130,246,0.3)"
                points={toPointsAttribute(region)}
                stroke="rgba(96,165,250,0.95)"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {draft && draft.length > 1 && (
              <polyline
                fill="rgba(59,130,246,0.15)"
                points={toPointsAttribute(draft)}
                stroke="rgba(96,165,250,0.95)"
                strokeDasharray="6 4"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        </div>
      )}
      </div>

      <aside
        aria-describedby="region-editor-description"
        aria-labelledby="region-editor-title"
        className="pointer-events-auto relative z-30 mt-2 flex max-h-[55%] shrink-0 flex-col overflow-hidden rounded-xl border bg-background/95 shadow-2xl backdrop-blur-xl xl:absolute xl:right-3 xl:top-3 xl:bottom-3 xl:mt-0 xl:max-h-none xl:w-[340px]"
      >
        <header className="flex shrink-0 flex-col gap-2.5 border-b px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="studio-mark grid size-7 shrink-0 place-items-center rounded-lg">
                <LassoSelectIcon className="size-3.5" />
              </span>
              <h2 id="region-editor-title" className="truncate text-sm font-semibold tracking-tight">
                {copy.title}
              </h2>
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={copy.close}
              title={copy.close}
              disabled={isSubmitting}
              onClick={onClose}
            >
              <XIcon className="size-4" />
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <span className="truncate">{selectionLabel}</span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={copy.undo}
                title={copy.undo}
                disabled={totalRegionCount === 0 || isSubmitting}
                onClick={handleUndo}
              >
                <Undo2Icon className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={copy.clear}
                title={copy.clear}
                disabled={totalRegionCount === 0 || isSubmitting}
                onClick={handleClear}
              >
                <Trash2Icon className="size-3.5" />
              </Button>
            </div>
            <div
              role="group"
              aria-label={copy.tools}
              className="inline-flex shrink-0 items-center rounded-md border bg-muted/40 p-0.5"
            >
                <button
                  type="button"
                  aria-label={copy.lassoTool}
                  aria-pressed={tool === "lasso"}
                  title={copy.lassoTool}
                  disabled={isSubmitting}
                  onClick={() => setTool("lasso")}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded transition-colors",
                    tool === "lasso"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <LassoSelectIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Smart object select"
                  aria-pressed={tool === "smart"}
                  title="Smart Select (click or circle object)"
                  disabled={isSubmitting}
                  onClick={() => {
                    setTool("smart")
                    clearDraft()
                  }}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded transition-colors",
                    tool === "smart"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {isSmartSelecting ? (
                    <LoaderCircleIcon className="size-3.5 animate-spin" />
                  ) : (
                    <WandSparklesIcon className="size-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={copy.moveTool}
                  aria-pressed={tool === "move"}
                  title={copy.moveTool}
                  disabled={isSubmitting}
                  onClick={() => {
                    setTool("move")
                    clearDraft()
                  }}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded transition-colors",
                    tool === "move"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <HandIcon className="size-3.5" />
                </button>
            </div>
          </div>

          <p
            id="region-editor-description"
            className="rounded-md border border-dashed bg-muted/20 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground"
          >
            {tool === "smart"
              ? "Smart Select: Click or circle an existing object/wall to snap to its edges."
              : tool === "move"
                ? copy.moveHint
                : "Lasso: Draw a shape where you want to add or edit an object."}
          </p>
        </header>

        <div className="studio-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          {targetLayers && targetLayers.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-primary/35 bg-primary/5 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  <LayersIcon className="size-3.5" />
                  Target Layer
                </span>
                <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[9.5px] font-medium text-primary">
                  Select first
                </span>
              </div>
              <select
                value={targetLayer}
                disabled={isSubmitting}
                onChange={(e) => setTargetLayer(e.target.value)}
                className="h-8 w-full rounded-md border border-primary/40 bg-background/80 px-2.5 text-xs font-semibold text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary/30"
              >
                {targetLayers.map((layer) => (
                  <option key={layer.id} value={layer.id}>
                    {layer.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {copy.actionLabel}
            </span>
            <div className="grid gap-2" role="group" aria-label={copy.actionLabel}>
              {REGION_EDIT_ACTIONS.map((item) => {
                const Icon = ACTION_ICONS[item]
                const itemCopy = copy.actions[item]
                const isActive = action === item

                return (
                  <div
                    key={item}
                    className={cn(
                      "rounded-lg border transition-colors",
                      isActive
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "border-border bg-muted/20 hover:border-foreground/25 hover:bg-muted/40"
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={isActive}
                      disabled={isSubmitting}
                      onClick={() => {
                        setAction(item)
                        setTool(item === "fill" ? "lasso" : "smart")
                        clearDraft()
                        setError(null)
                      }}
                      className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Icon
                        className={cn(
                          "mt-0.5 size-4 shrink-0",
                          isActive ? "text-primary" : "text-muted-foreground"
                        )}
                      />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-xs font-semibold text-foreground">{itemCopy.title}</span>
                        <span
                          className={cn(
                            "text-[11px] leading-snug text-muted-foreground",
                            isCjk && "leading-5"
                          )}
                        >
                          {itemCopy.description}
                        </span>
                      </span>
                    </button>
                    {item === "fill" && isActive && (
                      <label className="mx-3 mb-2.5 flex cursor-pointer items-start gap-2 border-t border-border/60 pt-2 text-xs text-foreground select-none">
                        <input
                          type="checkbox"
                          checked={saveAsNewLayer}
                          disabled={isSubmitting}
                          onChange={(e) => setSaveAsNewLayer(e.target.checked)}
                          className="mt-0.5 size-3.5 shrink-0 accent-primary"
                        />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="font-medium leading-tight">
                            Make as asset layer (cutout)
                          </span>
                          <span className="text-[10.5px] leading-snug text-muted-foreground">
                            Extract the new object as a separate Extra Layer to move & scale freely.
                          </span>
                        </span>
                      </label>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {copy.promptLabel}
            </span>
            <SlashPromptTextarea
              popoverPlacement="top"
              className={cn("min-h-24 resize-y rounded-md text-xs leading-5", isCjk && "leading-6")}
              disabled={isSubmitting}
              placeholder={action === "fill" ? copy.fillPlaceholder : undefined}
              value={prompts[action]}
              onValueChange={(nextValue) =>
                setPrompts((current) => ({ ...current, [action]: nextValue }))
              }
            />
          </div>

          {action === "fill" && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Reference photo (optional)
                </span>
                <span className="text-[11px] text-muted-foreground">{referenceItems.length}/3</span>
              </div>
              <input
                ref={referenceInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ""
                  if (files.length === 0) return
                  setReferenceItems((current) => {
                    const remaining = Math.max(0, 3 - current.length)
                    const next = files.slice(0, remaining).map((file) => ({
                      id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
                      file,
                      previewUrl: URL.createObjectURL(file),
                    }))
                    return [...current, ...next]
                  })
                  setError(null)
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                {referenceItems.map((item) => (
                  <div
                    key={item.id}
                    className="group relative size-14 overflow-hidden rounded-md border border-border bg-muted/30"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="size-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={isSubmitting}
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() => {
                        URL.revokeObjectURL(item.previewUrl)
                        setReferenceItems((current) => current.filter((x) => x.id !== item.id))
                      }}
                      className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-background/85 text-foreground shadow-sm hover:bg-destructive hover:text-destructive-foreground"
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  </div>
                ))}
                {referenceItems.length < 3 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => referenceInputRef.current?.click()}
                    className="flex h-14 min-w-14 flex-1 items-center justify-center gap-1.5 rounded-md border border-dashed border-border bg-muted/20 px-2.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-muted/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <ImagePlusIcon className="size-3.5 shrink-0" />
                    <span>Add photo</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {imageError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{copy.imageFailed}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t bg-background/80 p-3 backdrop-blur">
          <Button
            type="button"
            variant="outline"
            className="h-10 flex-1 rounded-md"
            disabled={isSubmitting}
            onClick={onClose}
          >
            {copy.cancel}
          </Button>
          <Button
            type="button"
            className="h-10 flex-1 rounded-md"
            disabled={isSubmitting || isSmartSelecting || imageError || !rect || totalRegionCount === 0}
            onClick={() => void handleApply()}
          >
            {isSubmitting ? (
              <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
            ) : (
              <LassoSelectIcon data-icon="inline-start" />
            )}
            {isSubmitting ? copy.applying : copy.apply}
          </Button>
        </div>
      </aside>
    </>
  )
}
