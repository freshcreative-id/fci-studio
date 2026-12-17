export type MaskPoint = {
  x: number
  y: number
}

export type MaskRegion = MaskPoint[]

export type RegionMaskOptions = {
  /** Natural width of the source image in pixels. */
  width: number
  /** Natural height of the source image in pixels. */
  height: number
  /** Grow the selection outward by this many pixels before feathering. */
  expandPx?: number
  /** Soften the selection edge by this many pixels. */
  featherPx?: number
  /** Additional binary white-on-transparent PNG masks (e.g. from Smart Select). */
  extraMasks?: Blob[]
}

const MIN_REGION_POINTS = 3
const MAX_DIMENSION = 8192

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

function sanitizeRegion(region: MaskRegion): MaskRegion {
  const points = region
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    .map((point) => ({ x: clamp01(point.x), y: clamp01(point.y) }))

  return points.length >= MIN_REGION_POINTS ? points : []
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas
}

function getContext2d(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d")

  if (!context) {
    throw new Error("region-mask-context-unavailable")
  }

  return context
}

function traceRegion(
  context: CanvasRenderingContext2D,
  region: MaskRegion,
  width: number,
  height: number,
  closePath: boolean
) {
  context.beginPath()

  region.forEach((point, index) => {
    const x = point.x * width
    const y = point.y * height

    if (index === 0) {
      context.moveTo(x, y)
    } else {
      context.lineTo(x, y)
    }
  })

  if (closePath) {
    context.closePath()
  }
}

function paintRegions(
  context: CanvasRenderingContext2D,
  regions: MaskRegion[],
  width: number,
  height: number,
  expandPx: number
) {
  context.save()
  context.fillStyle = "#ffffff"
  context.strokeStyle = "#ffffff"
  context.lineJoin = "round"
  context.lineCap = "round"
  context.lineWidth = expandPx * 2

  for (const region of regions) {
    traceRegion(context, region, width, height, true)
    // evenodd keeps self-intersecting lasso strokes predictable.
    context.fill("evenodd")

    if (expandPx > 0) {
      context.stroke()
    }
  }

  context.restore()
}

function canvasToPngBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error("region-mask-export-failed"))
      }
    }, "image/png")
  })
}

/**
 * Builds a PNG mask for OpenAI-compatible image edits.
 *
 * The mask has the exact dimensions of the source image, is fully opaque
 * outside the selection, and transparent inside the lassoed regions.
 */
export async function createRegionMaskBlob(
  regions: MaskRegion[],
  { width, height, expandPx = 0, featherPx = 0, extraMasks = [] }: RegionMaskOptions
): Promise<Blob> {
  const sanitizedRegions = regions.map(sanitizeRegion).filter((region) => region.length > 0)

  if (sanitizedRegions.length === 0 && extraMasks.length === 0) {
    throw new Error("region-mask-empty")
  }

  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION
  ) {
    throw new Error("region-mask-invalid-dimensions")
  }

  const safeExpand = Math.max(0, Math.min(64, Math.round(expandPx)))
  const safeFeather = Math.max(0, Math.min(64, Math.round(featherPx)))

  const selectionCanvas = createCanvas(width, height)
  const selectionCtx = getContext2d(selectionCanvas)
  if (sanitizedRegions.length > 0) {
    paintRegions(selectionCtx, sanitizedRegions, width, height, safeExpand)
  }
  for (const extra of extraMasks) {
    const bmp = await createImageBitmap(extra)
    try {
      selectionCtx.drawImage(bmp, 0, 0, width, height)
    } finally {
      bmp.close()
    }
  }

  const maskCanvas = createCanvas(width, height)
  const maskContext = getContext2d(maskCanvas)
  maskContext.fillStyle = "#ffffff"
  maskContext.fillRect(0, 0, width, height)
  maskContext.globalCompositeOperation = "destination-out"

  if (safeFeather > 0) {
    const softCanvas = createCanvas(width, height)
    const softContext = getContext2d(softCanvas)
    softContext.filter = `blur(${safeFeather}px)`
    softContext.drawImage(selectionCanvas, 0, 0)
    maskContext.drawImage(softCanvas, 0, 0)
  } else {
    maskContext.drawImage(selectionCanvas, 0, 0)
  }

  maskContext.globalCompositeOperation = "source-over"

  return canvasToPngBlob(maskCanvas)
}
