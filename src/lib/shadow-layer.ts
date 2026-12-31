/**
 * Enterprise CPU-only Shadow Layer Engine for FCI Studio.
 * Supports:
 * 1. "original" (Differential 3D Shadow Extraction): extracts the real cast & wall shadows
 *    from the original photo relative to the Clean Empty Plate BG, preserving 3D pillar/floor bending.
 * 2. "cast" (Procedural Contact + Directional Cast): generates grounded floor + contact shadows
 *    when the background scene is completely replaced.
 * Both render as a separate transparent PNG composited with optical `multiply` blending.
 */

import { blobToDataUrl, loadImageBitmap } from "@/lib/utils"

export type ShadowMode = "cast"

export type ShadowSettings = {
  enabled: boolean
  mode: ShadowMode
  opacity: number // 0..100
  directionDeg: number // -60..60 (used in "cast" mode)
  blur: number // 2..40 px (relative to 1024px height)
  wallReach?: number // 0..100 ("cast" mode): how far to the side the shadow climbs onto a wall, 0 = floor only
  depth?: number // floor foreshortening of the cast shadow (auto-fitted)
  autoFit?: boolean // auto-fit direction / wall reach / depth to the real shadow in the original photo
  offsetX?: number // -15..15 (% of canvas width)
  offsetY?: number // -15..15 (% of canvas height)
  anchorOffsetX?: number // baseline offsetX restored by Reset
  anchorOffsetY?: number // baseline offsetY restored by Reset
  widthPct?: number // 60..140 (% horizontal width around subject center)
}

export const DEFAULT_SHADOW_SETTINGS: ShadowSettings = {
  enabled: true,
  mode: "cast",
  opacity: 100,
  directionDeg: 22,
  blur: 18,
  offsetX: 0,
  offsetY: 0,
  widthPct: 100,
}

type SceneLightingInfo = {
  recommendedDirectionDeg: number
  shadowRgb: [number, number, number]
  floorLuma: number
}

/**
 * Samples the background at 128x128 to estimate dominant light direction,
 * ambient shadow tint, and floor brightness near the subject's feet.
 */
function analyzeBackgroundLighting(
  bgBitmap: ImageBitmap,
  footYRatio: number
): SceneLightingInfo {
  const S = 128
  const canvas = new OffscreenCanvas(S, S)
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    return {
      recommendedDirectionDeg: 22,
      shadowRgb: [22, 18, 16],
      floorLuma: 0.45,
    }
  }
  ctx.drawImage(bgBitmap, 0, 0, S, S)
  const data = ctx.getImageData(0, 0, S, S).data
  canvas.width = 0
  canvas.height = 0

  let leftLuma = 0
  let rightLuma = 0
  let leftCount = 0
  let rightCount = 0

  let darkR = 0
  let darkG = 0
  let darkB = 0
  let darkCount = 0

  let floorLumaSum = 0
  let floorCount = 0
  const floorRowStart = Math.max(0, Math.min(S - 1, Math.floor(footYRatio * S) - 4))
  const floorRowEnd = Math.min(S - 1, floorRowStart + 10)

  for (let y = 0; y < S; y += 1) {
    const row = y * S
    for (let x = 0; x < S; x += 1) {
      const i = (row + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

      if (y < S * 0.65) {
        if (x < S * 0.45) {
          leftLuma += luma
          leftCount += 1
        } else if (x > S * 0.55) {
          rightLuma += luma
          rightCount += 1
        }
      }

      if (luma < 0.25) {
        darkR += r
        darkG += g
        darkB += b
        darkCount += 1
      }

      if (y >= floorRowStart && y <= floorRowEnd) {
        floorLumaSum += luma
        floorCount += 1
      }
    }
  }

  const avgLeft = leftCount > 0 ? leftLuma / leftCount : 0.5
  const avgRight = rightCount > 0 ? rightLuma / rightCount : 0.5
  const diff = avgLeft - avgRight
  const rawDeg = Math.max(-42, Math.min(42, Math.round(diff * 160)))
  const recommendedDirectionDeg = Math.abs(rawDeg) < 6 ? 18 : rawDeg

  const shadowRgb: [number, number, number] =
    darkCount > 20
      ? [
          Math.max(4, Math.min(18, Math.round((darkR / darkCount) * 0.25))),
          Math.max(4, Math.min(18, Math.round((darkG / darkCount) * 0.25))),
          Math.max(4, Math.min(18, Math.round((darkB / darkCount) * 0.25))),
        ]
      : [8, 7, 7]

  return {
    recommendedDirectionDeg,
    shadowRgb,
    floorLuma: floorCount > 0 ? floorLumaSum / floorCount : 0.45,
  }
}

function morphAlpha(
  src: Uint8Array,
  sw: number,
  sh: number,
  zX0: number,
  zX1: number,
  zY0: number,
  zY1: number,
  r: number,
  mode: "erode" | "dilate"
): Uint8Array {
  const out = new Uint8Array(src.length)
  const isErode = mode === "erode"
  for (let y = zY0; y <= zY1; y += 1) {
    const row = y * sw
    for (let x = zX0; x <= zX1; x += 1) {
      const i = row + x
      if (isErode && src[i] === 0) continue
      let best = isErode ? 255 : 0
      const y0 = Math.max(0, y - r)
      const y1 = Math.min(sh - 1, y + r)
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(sw - 1, x + r)
      for (let ny = y0; ny <= y1; ny += 1) {
        const nRow = ny * sw
        for (let nx = x0; nx <= x1; nx += 1) {
          const v = src[nRow + nx]
          if (isErode) {
            if (v < best) best = v
            if (best === 0) break
          } else if (v > best) {
            best = v
          }
        }
        if (isErode && best === 0) break
      }
      out[i] = best
    }
  }
  return out
}

/**
 * Box blur that ignores invalid (subject) pixels (normalized convolution) via integral images.
 * Heavy low-pass removes tile/grout texture and AI sub-pixel misalignment so only the
 * large-scale illumination (i.e. real cast shadows) remains for a robust quotient image.
 */
function normalizedBoxBlur(
  values: Float32Array,
  valid: Uint8Array,
  sw: number,
  sh: number,
  r: number
): Float32Array {
  const W = sw + 1
  const sumV = new Float64Array(W * (sh + 1))
  const sumW = new Float64Array(W * (sh + 1))
  for (let y = 0; y < sh; y += 1) {
    let rowV = 0
    let rowW = 0
    for (let x = 0; x < sw; x += 1) {
      const i = y * sw + x
      const w = valid[i]
      rowV += values[i] * w
      rowW += w
      sumV[(y + 1) * W + x + 1] = sumV[y * W + x + 1] + rowV
      sumW[(y + 1) * W + x + 1] = sumW[y * W + x + 1] + rowW
    }
  }
  const out = new Float32Array(values)
  for (let y = 0; y < sh; y += 1) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(sh, y + r + 1)
    for (let x = 0; x < sw; x += 1) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(sw, x + r + 1)
      const w =
        sumW[y1 * W + x1] - sumW[y0 * W + x1] - sumW[y1 * W + x0] + sumW[y0 * W + x0]
      if (w >= 1) {
        const v =
          sumV[y1 * W + x1] - sumV[y0 * W + x1] - sumV[y1 * W + x0] + sumV[y0 * W + x0]
        out[y * sw + x] = v / w
      }
    }
  }
  return out
}

/**
 * Extracts the real 3D cast & contact shadows from the original photo by comparing
 * luminance against the Clean Empty Plate BG (normalized for global exposure shift),
 * masked to the subject's proximity aura so faraway props/changes are never touched.
 */
function extractDifferentialOriginalShadow(
  origData: Uint8ClampedArray,
  bgData: Uint8ClampedArray,
  silData: Uint8ClampedArray,
  sw: number,
  sh: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  shadowRgb: [number, number, number],
  blurPx: number
): OffscreenCanvas | null {
  const n = sw * sh
  const origL = new Float32Array(n)
  const bgL = new Float32Array(n)
  const subjMask = new Uint8Array(n)

  const ratios: number[] = []
  for (let i = 0; i < n; i += 1) {
    const p = i * 4
    const ol = (0.2126 * origData[p] + 0.7152 * origData[p + 1] + 0.0722 * origData[p + 2]) / 255
    const bl = (0.2126 * bgData[p] + 0.7152 * bgData[p + 1] + 0.0722 * bgData[p + 2]) / 255
    origL[i] = ol
    bgL[i] = bl
    const isSubj = silData[p + 3] >= 8
    subjMask[i] = isSubj ? 1 : 0
    if (!isSubj && bl > 0.14 && ol > 0.14 && i % 4 === 0) {
      ratios.push(ol / bl)
    }
  }

  // Dilate subject mask outward by 3px so semi-transparent hair/skirt/shoe fringes
  // are never mistaken for a cast shadow outline on the lit side.
  const fringeDilateR = 3
  const dilatedSubjMask = new Uint8Array(subjMask)
  for (let y = Math.max(0, minY - fringeDilateR); y <= Math.min(sh - 1, maxY + fringeDilateR); y += 1) {
    const row = y * sw
    for (let x = Math.max(0, minX - fringeDilateR); x <= Math.min(sw - 1, maxX + fringeDilateR); x += 1) {
      if (subjMask[row + x] === 1) continue
      let nearSubj = 0
      const y0 = Math.max(0, y - fringeDilateR)
      const y1 = Math.min(sh - 1, y + fringeDilateR)
      const x0 = Math.max(0, x - fringeDilateR)
      const x1 = Math.min(sw - 1, x + fringeDilateR)
      for (let ny = y0; ny <= y1 && !nearSubj; ny += 1) {
        const nRow = ny * sw
        for (let nx = x0; nx <= x1; nx += 1) {
          if (subjMask[nRow + nx] === 1) {
            nearSubj = 1
            break
          }
        }
      }
      if (nearSubj) dilatedSubjMask[row + x] = 1
    }
  }

  const subjW = maxX - minX + 1
  const subjH = maxY - minY + 1
  const padX = Math.max(24, subjW * 1.15)
  const padTop = Math.max(16, subjH * 0.22)
  const padBottom = Math.max(12, subjH * 0.12)

  const zoneLeft = Math.max(0, minX - padX)
  const zoneRight = Math.min(sw - 1, maxX + padX)
  const zoneTop = Math.max(0, minY - padTop)
  const zoneBottom = Math.min(sh - 1, maxY + padBottom)
  const zY0 = Math.max(0, Math.floor(zoneTop))
  const zY1 = Math.min(sh - 1, Math.ceil(zoneBottom))
  const zX0 = Math.max(0, Math.floor(zoneLeft))
  const zX1 = Math.min(sw - 1, Math.ceil(zoneRight))

  // Calibrate exposure gain ONLY from lit non-subject pixels in the local zone around the person
  // (ignoring the dark far corridor so checkerboard & wall ratios stay accurate).
  const localRatios: number[] = []
  for (let y = zY0; y <= zY1; y += 2) {
    const row = y * sw
    for (let x = zX0; x <= zX1; x += 2) {
      const i = row + x
      if (dilatedSubjMask[i] === 1) continue
      const bl = bgL[i]
      const ol = origL[i]
      if (bl > 0.2 && ol > 0.2) {
        localRatios.push(ol / bl)
      }
    }
  }
  const activeRatios = localRatios.length >= 80 ? localRatios : ratios
  if (activeRatios.length < 40) return null
  activeRatios.sort((a, b) => a - b)
  const gain = activeRatios[Math.floor(activeRatios.length * 0.65)] || 1

  // Quotient (ratio) image: heavily low-passed original / low-passed Clean Plate BG.
  // Blur radius (~tile size) wipes out checkerboard texture + AI tile misalignment, so the ratio
  // is a smooth, hole-free illumination map instead of a noisy thresholded difference.
  const validPx = new Uint8Array(n)
  for (let i = 0; i < n; i += 1) validPx[i] = dilatedSubjMask[i] === 1 ? 0 : 1
  const qR = Math.max(6, Math.round(sh * 0.011))
  const smoothOrigL = normalizedBoxBlur(origL, validPx, sw, sh, qR)
  const smoothBgL = normalizedBoxBlur(bgL, validPx, sw, sh, qR)

  // Self-referenced lit-surface estimate from the ORIGINAL only (separable max filter of the
  // low-passed luminance, subject excluded). A pixel is only a shadow if it is darker than
  // BOTH the clean BG (differential) AND its own lit neighbourhood in the original. This rejects
  // false positives caused by AI colour-grade differences, dark tile bands and wall/floor edges.
  const litR = Math.max(24, Math.round(sh * 0.06))
  const litTmp = new Float32Array(n)
  const litMax = new Float32Array(n)
  for (let y = zY0; y <= zY1; y += 1) {
    const row = y * sw
    for (let x = zX0; x <= zX1; x += 1) {
      let m = 0
      const xa = Math.max(0, x - litR)
      const xb = Math.min(sw - 1, x + litR)
      for (let k = xa; k <= xb; k += 1) {
        const ki = row + k
        if (validPx[ki] === 1 && smoothOrigL[ki] > m) m = smoothOrigL[ki]
      }
      litTmp[row + x] = m
    }
  }
  for (let y = zY0; y <= zY1; y += 1) {
    const ya = Math.max(0, y - litR)
    const yb = Math.min(sh - 1, y + litR)
    for (let x = zX0; x <= zX1; x += 1) {
      let m = 0
      for (let k = ya; k <= yb; k += 1) {
        const v = litTmp[k * sw + x]
        if (v > m) m = v
      }
      litMax[y * sw + x] = m
    }
  }

  const [sr, sg, sb] = shadowRgb
  const rawA = new Uint8Array(n)
  let shadowPixels = 0

  for (let y = zY0; y <= zY1; y += 1) {
    const row = y * sw
    const vFadeTop = y < minY ? Math.max(0, (y - zoneTop) / Math.max(1, minY - zoneTop)) : 1
    const vFadeBot = y > maxY ? Math.max(0, (zoneBottom - y) / Math.max(1, zoneBottom - maxY)) : 1
    const vFade = Math.min(vFadeTop, vFadeBot)

    for (let x = zX0; x <= zX1; x += 1) {
      const i = row + x
      if (dilatedSubjMask[i] === 1) continue

      const bl = smoothBgL[i]
      // Skip pitch-dark night sky, dark foliage, and black recesses that cannot hold a visible cast shadow.
      if (bl < 0.14) continue
      const diffRatio = smoothOrigL[i] / Math.max(0.2, gain) / bl
      const selfRatio = smoothOrigL[i] / Math.max(0.15, litMax[i])
      const ratio = Math.max(diffRatio, selfRatio)
      if (ratio >= 0.93) continue

      const hFadeLeft = x < minX ? Math.max(0, (x - zoneLeft) / Math.max(1, minX - zoneLeft)) : 1
      const hFadeRight = x > maxX ? Math.max(0, (zoneRight - x) / Math.max(1, zoneRight - maxX)) : 1
      const spatialFade = Math.min(vFade, hFadeLeft, hFadeRight)

      // Crisp but smooth contour (narrow smoothstep band) + physically based depth (alpha ~ 1 - ratio).
      const s0 = Math.min(1, Math.max(0, (0.93 - ratio) / 0.1))
      const shape = s0 * s0 * (3 - 2 * s0)
      const depth = Math.min(1, Math.max(0, (1 - ratio) / 0.9))
      const a = Math.round(shape * depth * spatialFade * 255)
      if (a > 10) {
        rawA[i] = a
        shadowPixels += 1
      }
    }
  }

  // Keep ONLY shadow regions physically connected to the subject (flood fill from the subject
  // contact area). Removes every detached blotch / dirty patch around the person.
  {
    const nearSubj = morphAlpha(
      dilatedSubjMask.map((v) => (v === 1 ? 255 : 0)) as unknown as Uint8Array,
      sw,
      sh,
      zX0,
      zX1,
      zY0,
      zY1,
      7,
      "dilate"
    )
    const keep = new Uint8Array(n)
    const stack: number[] = []
    for (let y = zY0; y <= zY1; y += 1) {
      const row = y * sw
      for (let x = zX0; x <= zX1; x += 1) {
        const i = row + x
        if (rawA[i] > 10 && nearSubj[i] > 0) {
          keep[i] = 1
          stack.push(i)
        }
      }
    }
    while (stack.length) {
      const i = stack.pop() as number
      const x = i % sw
      const y = (i - x) / sw
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy
        if (ny < zY0 || ny > zY1) continue
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx
          if (nx < zX0 || nx > zX1) continue
          const ni = ny * sw + nx
          if (keep[ni] === 0 && rawA[ni] > 10) {
            keep[ni] = 1
            stack.push(ni)
          }
        }
      }
    }
    shadowPixels = 0
    for (let i = 0; i < n; i += 1) {
      if (keep[i] === 0) rawA[i] = 0
      else shadowPixels += 1
    }
  }

  // If almost no differential shadow was detected (e.g. completely replaced BG), signal fallback to "cast".
  if (shadowPixels < (subjW * subjH) * 0.03) {
    return null
  }

  // Light tidy only (the quotient image is already smooth & hole-free).
  const closeR = 3
  const closedPreA = morphAlpha(
    morphAlpha(rawA, sw, sh, zX0, zX1, zY0, zY1, closeR, "dilate"),
    sw,
    sh,
    zX0,
    zX1,
    zY0,
    zY1,
    closeR,
    "erode"
  )
  const openR = 2
  const openedA = morphAlpha(
    morphAlpha(closedPreA, sw, sh, zX0, zX1, zY0, zY1, openR, "erode"),
    sw,
    sh,
    zX0,
    zX1,
    zY0,
    zY1,
    openR,
    "dilate"
  )

  // 2D Multi-Scale Harmonic Diffusion inside dilatedSubjMask:
  // smoothly propagates the outer 3D shadow into the subject interior in both X & Y,
  // completely eliminating horizontal scanline bars, ankle notches, and hollow cutouts.
  const diffA = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    diffA[i] = openedA[i]
  }
  const diffB = new Float32Array(diffA)
  for (const step of [16, 8, 4, 2, 1]) {
    const passes = step >= 8 ? 3 : 4
    for (let pass = 0; pass < passes; pass += 1) {
      for (let y = zY0; y <= zY1; y += 1) {
        const row = y * sw
        const yUp = Math.max(0, y - step) * sw
        const yDn = Math.min(sh - 1, y + step) * sw
        for (let x = zX0; x <= zX1; x += 1) {
          const i = row + x
          if (dilatedSubjMask[i] !== 1) continue
          const xLt = Math.max(0, x - step)
          const xRt = Math.min(sw - 1, x + step)
          diffB[i] =
            (diffA[row + xLt] + diffA[row + xRt] + diffA[yUp + x] + diffA[yDn + x]) * 0.25
        }
      }
      diffA.set(diffB)
    }
  }

  const filledAlpha = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i += 1) {
    const a = Math.round(diffA[i])
    if (a > 12) {
      const p = i * 4
      filledAlpha[p] = sr
      filledAlpha[p + 1] = sg
      filledAlpha[p + 2] = sb
      filledAlpha[p + 3] = a
    }
  }

  const outCanvas = new OffscreenCanvas(sw, sh)
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: true })
  if (!outCtx) return null

  const tmpCanvas = new OffscreenCanvas(sw, sh)
  const tmpCtx = tmpCanvas.getContext("2d", { willReadFrequently: true })
  if (!tmpCtx) return null
  tmpCtx.putImageData(new ImageData(filledAlpha, sw, sh), 0, 0)

  const softBlur = Math.max(1.5, blurPx * 0.35)
  outCtx.filter = `blur(${softBlur.toFixed(1)}px)`
  outCtx.drawImage(tmpCanvas, 0, 0)
  outCtx.filter = "none"

  tmpCanvas.width = 0
  tmpCanvas.height = 0
  return outCanvas
}

type CastGeom = {
  sw: number
  sh: number
  minY: number
  maxY: number
  footY: number
  centerX: number
  subjH: number
}

/**
 * Single source of truth for the cast-shadow projection: floor projection that bends onto a wall
 * (when wallReach > 0) once the shadow travels past the wall distance. Used for both the final
 * render and the auto-fit search so the fitted parameters reproduce exactly.
 */
function drawCastProjection(
  ctx: OffscreenCanvasRenderingContext2D,
  sil: OffscreenCanvas,
  g: CastGeom,
  directionDeg: number,
  wallReach: number,
  depthScaleY: number,
  blurPx: number,
  alpha: number
): void {
  const skewX = Math.tan((directionDeg * Math.PI) / 180) * 0.88
  const offset = 0

  const drawUnblurred = (target: OffscreenCanvasRenderingContext2D) => {
    if (wallReach <= 0 || Math.abs(skewX) < 1e-4) {
      target.save()
      target.setTransform(
        1,
        0,
        skewX,
        depthScaleY,
        -skewX * g.footY,
        g.footY * (1 - depthScaleY) - offset
      )
      target.drawImage(sil, 0, 0)
      target.restore()
      return
    }

    // Exact 2-plane projective bend clipped at the vertical wall line `wallX`:
    // Floor shadow stays 100% flat until it physically hits `wallX`, then bends seamlessly
    // upward onto the wall/pillar right at `x = wallX` (never bending early in the middle of the floor).
    const absSkew = Math.abs(skewX)
    const side = -skewX < 0 ? -1 : 1
    const wallX = g.centerX + side * (wallReach / 100) * (g.sw * 0.55)
    const lift = 1.15
    const wallScaleX = 0.65
    const m = -side * lift

    // 1. Floor plane (strictly clipped to the floor side of wallX)
    target.save()
    target.beginPath()
    if (side > 0) {
      target.rect(0, 0, Math.max(0, wallX), g.sh)
    } else {
      target.rect(Math.max(0, wallX), 0, g.sw - Math.max(0, wallX), g.sh)
    }
    target.clip()
    target.setTransform(
      1,
      0,
      skewX,
      depthScaleY,
      -skewX * g.footY,
      g.footY * (1 - depthScaleY) - offset
    )
    target.drawImage(sil, 0, 0)
    target.restore()

    // 2. Wall plane (strictly clipped to the wall side of wallX, C0-continuous at fx === wallX)
    if (absSkew >= 1e-4) {
      target.save()
      target.beginPath()
      if (side > 0) {
        target.rect(Math.max(0, wallX), 0, g.sw - Math.max(0, wallX), g.sh)
      } else {
        target.rect(0, 0, Math.max(0, wallX), g.sh)
      }
      target.clip()
      target.setTransform(
        wallScaleX,
        m,
        wallScaleX * skewX,
        depthScaleY + m * skewX,
        (1 - wallScaleX) * wallX - wallScaleX * skewX * g.footY,
        g.footY * (1 - depthScaleY) - offset - m * skewX * g.footY - m * wallX
      )
      target.drawImage(sil, 0, 0)
      target.restore()
    }
  }

  ctx.save()
  ctx.globalAlpha = alpha
  if (blurPx > 0) {
    // Draw both planes unblurred once, then apply Gaussian blur ONCE.
    const scratch = new OffscreenCanvas(g.sw, g.sh)
    const sCtx = scratch.getContext("2d")
    if (sCtx) {
      drawUnblurred(sCtx)
      ctx.filter = `blur(${blurPx.toFixed(1)}px)`
      ctx.drawImage(scratch, 0, 0)
    }
    scratch.width = 0
    scratch.height = 0
  } else {
    drawUnblurred(ctx)
  }
  ctx.restore()
}

/**
 * Grid-searches direction / wall reach / depth so the synthetic cast shadow best overlaps
 * (IoU) the real shadow extracted from the original photo. Runs at ~200px, so it is instant.
 */
function fitCastToOriginal(
  target: OffscreenCanvas,
  sil: OffscreenCanvas,
  g: CastGeom
): { dir: number; wall: number; depth: number } | null {
  const f = 200 / Math.max(g.sw, g.sh)
  const w = Math.max(16, Math.round(g.sw * f))
  const h = Math.max(16, Math.round(g.sh * f))
  const small: CastGeom = {
    sw: w,
    sh: h,
    minY: Math.floor(g.minY * f),
    maxY: Math.min(h - 1, Math.ceil(g.maxY * f)),
    footY: g.footY * f,
    centerX: g.centerX * f,
    subjH: g.subjH * f,
  }
  const tCanvas = new OffscreenCanvas(w, h)
  const sCanvas = new OffscreenCanvas(w, h)
  const cCanvas = new OffscreenCanvas(w, h)
  const tCtx = tCanvas.getContext("2d", { willReadFrequently: true })
  const sCtx2 = sCanvas.getContext("2d")
  const cCtx2 = cCanvas.getContext("2d", { willReadFrequently: true })
  if (!tCtx || !sCtx2 || !cCtx2) return null
  tCtx.drawImage(target, 0, 0, w, h)
  sCtx2.drawImage(sil, 0, 0, w, h)
  const tA = tCtx.getImageData(0, 0, w, h).data
  const sA = sCtx2.getImageData(0, 0, w, h).data
  let targetMass = 0
  for (let i = 3; i < tA.length; i += 4) {
    if (sA[i] < 40) targetMass += tA[i]
  }
  if (targetMass < 255 * 25) return null

  // Only score VISIBLE pixels outside the subject silhouette (sA < 40) so hidden interior
  // overlap never biases direction or wall-reach fitting.
  let bestFloor: { dir: number; wall: number; depth: number; score: number } | null = null
  let bestWall: { dir: number; wall: number; depth: number; score: number } | null = null
  // Include tight wall distances (4..14%) for subjects leaning directly against a railing/wall,
  // as well as mid/far pillar distances (22..60%) and floor-only (0%).
  const wallCandidates = [0, 4, 8, 14, 22, 32, 44, 60]

  for (const depth of [0.28, 0.38, 0.52, 0.66]) {
    for (let dir = -44; dir <= 44; dir += 4) {
      for (const wall of wallCandidates) {
        cCtx2.clearRect(0, 0, w, h)
        drawCastProjection(cCtx2, sCanvas, small, dir, wall, depth, 0, 1)
        const cA = cCtx2.getImageData(0, 0, w, h).data
        let tp = 0
        let fp = 0
        let fn = 0
        const anchorY = small.minY + small.subjH * 0.4
        for (let y = 0; y < h; y += 1) {
          const wt = y >= anchorY ? 2 : 1
          const rowOff = y * w
          for (let x = 0; x < w; x += 1) {
            const idx = (rowOff + x) * 4 + 3
            if (sA[idx] >= 40) continue
            const a = cA[idx]
            const b = tA[idx]
            if (a < b) {
              tp += a * wt
              fn += (b - a) * wt
            } else {
              tp += b * wt
              fp += (a - b) * wt
            }
          }
        }
        // Tversky score penalizes shadow spilling onto lit bricks/walls (1.45 * fp),
        // keeping Auto-match tight and flush to the real shadow boundary.
        const denom = tp + 1.35 * fp + 0.85 * fn
        const score = denom > 0 ? tp / denom : 0
        if (wall === 0) {
          if (!bestFloor || score > bestFloor.score) {
            bestFloor = { dir, wall: 0, depth, score }
          }
        } else if (!bestWall || score > bestWall.score) {
          bestWall = { dir, wall, depth, score }
        }
      }
    }
  }
  for (const c of [tCanvas, sCanvas, cCanvas]) {
    c.width = 0
    c.height = 0
  }
  // Enable Wall reach when it improves visible shadow overlap over floor-only.
  const best =
    bestWall && (!bestFloor || bestWall.score > bestFloor.score + 0.015)
      ? bestWall
      : bestFloor
  if (!best || best.score < 0.05) return null
  return { dir: best.dir, wall: best.wall, depth: best.depth }
}

const castCache = new Map<
  string,
  {
    sil: OffscreenCanvas
    geom: CastGeom
    contactSil: OffscreenCanvas
    previewSil: OffscreenCanvas
    previewGeom: CastGeom
    previewContactSil: OffscreenCanvas
    shadowRgb: [number, number, number]
  }
>()
const MAX_CAST_CACHE = 4

/**
 * Builds a per-column ground contact AO map hugging the true bottom contour of BOTH shoes & heels
 * (handles staggered stance, heels, and perspective height differences without floating blobs).
 */
function buildContactShadowMask(
  sil: OffscreenCanvas,
  g: CastGeom,
  shadowRgb: [number, number, number]
): OffscreenCanvas {
  const out = new OffscreenCanvas(g.sw, g.sh)
  const oCtx = out.getContext("2d")
  const sCtx = sil.getContext("2d", { willReadFrequently: true })
  if (!oCtx || !sCtx) return out

  const data = sCtx.getImageData(0, 0, g.sw, g.sh).data
  const img = new Uint8ClampedArray(g.sw * g.sh * 4)
  const [sr, sg, sb] = shadowRgb
  const groundBandRatio = g.subjH < g.sh * 0.45 ? 0.08 : 0.035
  const groundBandTop = Math.max(g.minY, g.maxY - Math.max(4, Math.round(g.subjH * groundBandRatio)))
  const coreThick = Math.max(1, Math.round(g.sh * 0.0025))
  const softThick = Math.max(3, Math.round(g.sh * 0.008))
  const maxAlpha = 185

  for (let x = 0; x < g.sw; x += 1) {
    // Only add contact AO on the true ground-touching base (bottom 3.5%, e.g. shoes/hem),
    // never under raised hands/palms resting on steps or benches.
    for (let y = g.maxY; y >= groundBandTop; y -= 1) {
      const aHere = data[(y * g.sw + x) * 4 + 3]
      const aBelow = y + 1 < g.sh ? data[((y + 1) * g.sw + x) * 4 + 3] : 0
      if (aHere < 80 || aBelow >= 80) continue

      const yEnd = Math.min(g.sh - 1, y + softThick)
      const yStart = Math.max(0, y - 1)
      for (let sy = yStart; sy <= yEnd; sy += 1) {
        const d = sy - y
        const a =
          d <= coreThick
            ? maxAlpha
            : Math.round(
                maxAlpha * Math.max(0, 1 - (d - coreThick) / Math.max(1, softThick - coreThick)) * 0.55
              )
        if (a <= 4) continue
        const p = (sy * g.sw + x) * 4
        if (a > img[p + 3]) {
          img[p] = sr
          img[p + 1] = sg
          img[p + 2] = sb
          img[p + 3] = a
        }
      }
    }
  }
  oCtx.putImageData(new ImageData(img, g.sw, g.sh), 0, 0)
  return out
}

function rememberCastCache(
  key: string,
  sil: OffscreenCanvas,
  geom: CastGeom,
  shadowRgb: [number, number, number]
): void {
  const copy = new OffscreenCanvas(sil.width, sil.height)
  const ctx = copy.getContext("2d")
  if (!ctx) return
  ctx.drawImage(sil, 0, 0)
  const contactSil = buildContactShadowMask(copy, geom, shadowRgb)

  const pScale = Math.min(1, 256 / Math.max(geom.sw, geom.sh))
  const pw = Math.max(32, Math.round(geom.sw * pScale))
  const ph = Math.max(32, Math.round(geom.sh * pScale))
  const previewSil = new OffscreenCanvas(pw, ph)
  const pCtx = previewSil.getContext("2d")
  if (pCtx) {
    pCtx.drawImage(sil, 0, 0, pw, ph)
  }
  const previewGeom: CastGeom = {
    sw: pw,
    sh: ph,
    minY: Math.floor(geom.minY * pScale),
    maxY: Math.min(ph - 1, Math.ceil(geom.maxY * pScale)),
    footY: geom.footY * pScale,
    centerX: geom.centerX * pScale,
    subjH: geom.subjH * pScale,
  }
  const previewContactSil = new OffscreenCanvas(pw, ph)
  const pcCtx = previewContactSil.getContext("2d")
  if (pcCtx) {
    pcCtx.drawImage(contactSil, 0, 0, pw, ph)
  }

  const old = castCache.get(key)
  if (old) {
    disposeCastCacheEntry(old)
    castCache.delete(key)
  }
  if (castCache.size >= MAX_CAST_CACHE) {
    const oldestKey = castCache.keys().next().value
    if (oldestKey !== undefined) {
      const oldest = castCache.get(oldestKey)
      if (oldest) disposeCastCacheEntry(oldest)
      castCache.delete(oldestKey)
    }
  }
  castCache.set(key, {
    sil: copy,
    geom,
    contactSil,
    previewSil,
    previewGeom,
    previewContactSil,
    shadowRgb,
  })
}

function disposeCastCacheEntry(entry: {
  sil: OffscreenCanvas
  contactSil: OffscreenCanvas
  previewSil: OffscreenCanvas
  previewContactSil: OffscreenCanvas
}) {
  entry.sil.width = 0
  entry.sil.height = 0
  entry.contactSil.width = 0
  entry.contactSil.height = 0
  entry.previewSil.width = 0
  entry.previewSil.height = 0
  entry.previewContactSil.width = 0
  entry.previewContactSil.height = 0
}

export function clearCastShadowCache(): void {
  for (const entry of castCache.values()) {
    disposeCastCacheEntry(entry)
  }
  castCache.clear()
}

export function hasCastShadowCache(subjectSrc: string): boolean {
  return castCache.has(subjectSrc)
}

/** Cast projection + vertical distance fade (no contact shadow). */
function buildCastShadowCanvas(
  sil: OffscreenCanvas,
  g: CastGeom,
  directionDeg: number,
  wallReach: number,
  depth: number,
  blurPx: number
): OffscreenCanvas {
  const out = new OffscreenCanvas(g.sw, g.sh)
  const ctx = out.getContext("2d")
  if (!ctx) return out
  drawCastProjection(ctx, sil, g, directionDeg, wallReach, depth, blurPx, 0.92)
  ctx.globalCompositeOperation = "destination-in"
  const bottomPad = Math.max(6, Math.ceil(blurPx * 1.5))
  const topY = Math.max(
    0,
    g.footY - g.subjH * Math.max(depth * 1.15, wallReach > 0 ? 1.35 : 0.78)
  )
  const fadeGrad = ctx.createLinearGradient(0, g.footY + bottomPad, 0, topY)
  fadeGrad.addColorStop(0, "rgba(0,0,0,0.0)")
  fadeGrad.addColorStop(0.08, "rgba(0,0,0,0.96)")
  if (wallReach > 0) {
    // Keep wall-climbing shadow clearly visible all the way up to shoulders/head.
    fadeGrad.addColorStop(0.5, "rgba(0,0,0,0.88)")
    fadeGrad.addColorStop(1, "rgba(0,0,0,0.74)")
  } else {
    fadeGrad.addColorStop(0.55, "rgba(0,0,0,0.68)")
    fadeGrad.addColorStop(1, "rgba(0,0,0,0.0)")
  }
  ctx.fillStyle = fadeGrad
  ctx.fillRect(0, 0, g.sw, g.sh)
  ctx.globalCompositeOperation = "source-over"
  return out
}

/** Tight per-sole contact shadow hugging both shoes & heels. */
function drawContactShadow(
  ctx: OffscreenCanvasRenderingContext2D,
  contactSil: OffscreenCanvas,
  blurPx: number
): void {
  ctx.save()
  ctx.filter = `blur(${Math.max(1.2, blurPx * 0.28).toFixed(1)}px)`
  ctx.globalAlpha = 0.96
  ctx.drawImage(contactSil, 0, 0)
  ctx.restore()
}

/**
 * Realtime re-render of the cast shadow from cached silhouette geometry (no bitmap decoding,
 * no auto-fit). Typically a few milliseconds, so sliders can update live while dragging.
 */
export async function renderCastShadowFast(
  subjectSrc: string,
  s: { directionDeg: number; wallReach?: number; depth?: number; blur: number; widthPct?: number },
  quality: "preview" | "full" = "preview"
): Promise<string | null> {
  const c = castCache.get(subjectSrc)
  if (!c) return null
  const sil = quality === "preview" ? c.previewSil : c.sil
  const geom = quality === "preview" ? c.previewGeom : c.geom
  const contactSil = quality === "preview" ? c.previewContactSil : c.contactSil
  const blurPx = Math.max(0.5, (s.blur / 1024) * geom.sh)
  const out = new OffscreenCanvas(geom.sw, geom.sh)
  let cast: OffscreenCanvas | null = null
  try {
    const ctx = out.getContext("2d")
    if (!ctx) return null
    const scaleX = (s.widthPct ?? 100) / 100
    if (Math.abs(scaleX - 1) > 1e-3) {
      ctx.save()
      ctx.translate(geom.centerX, 0)
      ctx.scale(scaleX, 1)
      ctx.translate(-geom.centerX, 0)
    }
    cast = buildCastShadowCanvas(
      sil,
      geom,
      s.directionDeg,
      s.wallReach ?? 0,
      s.depth ?? 0.36,
      blurPx
    )
    ctx.drawImage(cast, 0, 0)
    cast.width = 0
    cast.height = 0
    cast = null
    drawContactShadow(ctx, contactSil, blurPx)
    if (Math.abs(scaleX - 1) > 1e-3) {
      ctx.restore()
    }
    const blob = await out.convertToBlob(
      quality === "preview"
        ? { type: "image/webp", quality: 0.78 }
        : { type: "image/png" }
    )
    return await blobToDataUrl(blob)
  } finally {
    if (cast) {
      cast.width = 0
      cast.height = 0
    }
    out.width = 0
    out.height = 0
  }
}

/**
 * Blurs an already-cropped/edited shadow layer without regenerating from the uncropped silhouette.
 */
export async function renderBlurredShadowDataUrl(
  shadowSrc: string,
  blur: number,
  quality: "preview" | "full" = "preview",
  transform?: { skewDeg?: number; scaleX?: number; scaleY?: number }
): Promise<string | null> {
  const bitmap = await loadImageBitmap(shadowSrc)
  let out: OffscreenCanvas | null = null
  try {
    const maxDim = quality === "preview" ? 420 : Math.max(bitmap.width, bitmap.height)
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(32, Math.round(bitmap.width * scale))
    const h = Math.max(32, Math.round(bitmap.height * scale))
    out = new OffscreenCanvas(w, h)
    const ctx = out.getContext("2d", { willReadFrequently: true })
    if (!ctx) return null
    const blurPx = Math.max(0, ((Math.max(2, blur) - 2) / 1024) * h)
    if (blurPx > 0.2) {
      ctx.filter = `blur(${blurPx.toFixed(1)}px)`
    }
    const skewDeg = transform?.skewDeg ?? 0
    const sx = Math.max(0.3, Math.min(2, transform?.scaleX ?? 1))
    const sy = Math.max(0.2, Math.min(2.5, transform?.scaleY ?? 1))
    if (Math.abs(skewDeg) > 0.1 || Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) {
      const anchorX = w * 0.5
      const anchorY = h * 0.72
      const skewX = Math.tan((skewDeg * Math.PI) / 180)
      ctx.save()
      ctx.translate(anchorX, anchorY)
      ctx.transform(sx, 0, skewX, sy, 0, 0)
      ctx.translate(-anchorX, -anchorY)
      ctx.drawImage(bitmap, 0, 0, w, h)
      ctx.restore()
    } else {
      ctx.drawImage(bitmap, 0, 0, w, h)
    }
    ctx.filter = "none"
    const blob = await out.convertToBlob(
      quality === "preview" ? { type: "image/webp", quality: 0.78 } : { type: "image/png" }
    )
    return await blobToDataUrl(blob)
  } finally {
    bitmap.close()
    if (out) {
      out.width = 0
      out.height = 0
    }
  }
}

/**
 * Generates a separate transparent PNG shadow layer ("original" differential 3D shadow
 * or "cast" directional floor + contact shadow).
 */
export async function generateSubjectShadowLayer(
  subjectSrc: string,
  backgroundSrc: string,
  overrideSettings?: Partial<ShadowSettings>,
  originalSrc?: string
): Promise<{
  shadowLayerSrc: string
  shadowSettings: ShadowSettings
}> {
  const [fgBitmap, bgBitmap, origBitmap] = await Promise.all([
    loadImageBitmap(subjectSrc, 640),
    loadImageBitmap(backgroundSrc, 320),
    originalSrc ? loadImageBitmap(originalSrc, 640).catch(() => null) : Promise.resolve(null),
  ])

  let silCanvas: OffscreenCanvas | null = null
  let shadowCanvas: OffscreenCanvas | null = null
  let castCanvas: OffscreenCanvas | null = null

  try {
    const w = fgBitmap.width
    const h = fgBitmap.height

    const maxSide = 640
    const scale = Math.min(1, maxSide / Math.max(w, h))
    const sw = Math.max(64, Math.round(w * scale))
    const sh = Math.max(64, Math.round(h * scale))

    silCanvas = new OffscreenCanvas(sw, sh)
    const silCtx = silCanvas.getContext("2d", { willReadFrequently: true })
    if (!silCtx) throw new Error("Canvas 2D context unavailable.")
    silCtx.drawImage(fgBitmap, 0, 0, sw, sh)
    const silData = silCtx.getImageData(0, 0, sw, sh).data

    let minX = sw
    let maxX = -1
    let minY = sh
    let maxY = -1
    for (let y = 0; y < sh; y += 1) {
      const row = y * sw
      for (let x = 0; x < sw; x += 1) {
        if (silData[(row + x) * 4 + 3] >= 80) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      const emptyCanvas = new OffscreenCanvas(64, 64)
      const emptyCtx = emptyCanvas.getContext("2d")
      emptyCtx?.clearRect(0, 0, 64, 64)
      const emptyBlob = await emptyCanvas.convertToBlob({ type: "image/png" })
      emptyCanvas.width = 0
      emptyCanvas.height = 0
      return {
        shadowLayerSrc: await blobToDataUrl(emptyBlob),
        shadowSettings: { ...DEFAULT_SHADOW_SETTINGS, ...overrideSettings },
      }
    }

    const footYRatio = (maxY + 1) / sh
    const lighting = analyzeBackgroundLighting(bgBitmap, footYRatio)

    const requestedMode: ShadowMode =
      overrideSettings?.mode ?? "cast"

    const blurVal = overrideSettings?.blur ?? 18
    const blurPx = Math.max(0.5, (blurVal / 1024) * sh)
    const [sr, sg, sb] = lighting.shadowRgb

    shadowCanvas = new OffscreenCanvas(sw, sh)
    const sCtx = shadowCanvas.getContext("2d", { willReadFrequently: true })
    if (!sCtx) throw new Error("Shadow canvas context unavailable.")

    const resolvedMode: ShadowMode = requestedMode

    const subjH = maxY - minY + 1
    const footY = maxY + 1
    const centerX = (minX + maxX) / 2

    // Tint silhouette for cast/contact shadows.
    silCtx.globalCompositeOperation = "source-in"
    silCtx.fillStyle = `rgb(${sr}, ${sg}, ${sb})`
    silCtx.fillRect(0, 0, sw, sh)
    silCtx.globalCompositeOperation = "source-over"

    const directionDeg = overrideSettings?.directionDeg ?? lighting.recommendedDirectionDeg

    let fitted: { dir: number; wall: number; depth: number } | null = null

    if (resolvedMode === "cast") {
      castCanvas = new OffscreenCanvas(sw, sh)
      const cCtx = castCanvas.getContext("2d", { willReadFrequently: true })
      if (cCtx) {
        const geom: CastGeom = { sw, sh, minY, maxY, footY, centerX, subjH }
        let castDir = directionDeg
        let castWall = overrideSettings?.wallReach ?? 0
        let castDepth = overrideSettings?.depth ?? 0.36

        // Auto-fit to the REAL shadow in the original photo (direction + wall reach + depth).
        if (overrideSettings?.autoFit !== false && origBitmap) {
          const oc = new OffscreenCanvas(sw, sh)
          const bc = new OffscreenCanvas(sw, sh)
          const ocCtx = oc.getContext("2d", { willReadFrequently: true })
          const bcCtx = bc.getContext("2d", { willReadFrequently: true })
          if (ocCtx && bcCtx) {
            ocCtx.drawImage(origBitmap, 0, 0, sw, sh)
            bcCtx.drawImage(bgBitmap, 0, 0, sw, sh)
            const targetCanvas = extractDifferentialOriginalShadow(
              ocCtx.getImageData(0, 0, sw, sh).data,
              bcCtx.getImageData(0, 0, sw, sh).data,
              silData,
              sw,
              sh,
              minX,
              maxX,
              minY,
              maxY,
              lighting.shadowRgb,
              blurPx
            )
            if (targetCanvas) {
              const fit = fitCastToOriginal(targetCanvas, silCanvas, geom)
              if (fit) {
                castDir = fit.dir
                castWall = fit.wall
                castDepth = fit.depth
              }
              targetCanvas.width = 0
              targetCanvas.height = 0
            }
          }
          oc.width = 0
          oc.height = 0
          bc.width = 0
          bc.height = 0
        }
        fitted = { dir: castDir, wall: castWall, depth: castDepth }
        rememberCastCache(subjectSrc, silCanvas, geom, lighting.shadowRgb)

        const builtCast = buildCastShadowCanvas(silCanvas, geom, castDir, castWall, castDepth, blurPx)
        const widthRatio = Math.max(0.3, Math.min(2, (overrideSettings?.widthPct ?? 100) / 100))
        if (Math.abs(widthRatio - 1) > 0.005) {
          sCtx.save()
          sCtx.translate(centerX, 0)
          sCtx.scale(widthRatio, 1)
          sCtx.translate(-centerX, 0)
          sCtx.drawImage(builtCast, 0, 0)
          sCtx.restore()
        } else {
          sCtx.drawImage(builtCast, 0, 0)
        }
        builtCast.width = 0
        builtCast.height = 0
      }
    }

    const cachedEntry = castCache.get(subjectSrc)
    if (cachedEntry) {
      const widthRatio = Math.max(0.3, Math.min(2, (overrideSettings?.widthPct ?? 100) / 100))
      if (Math.abs(widthRatio - 1) > 0.005) {
        sCtx.save()
        sCtx.translate(centerX, 0)
        sCtx.scale(widthRatio, 1)
        sCtx.translate(-centerX, 0)
        drawContactShadow(sCtx, cachedEntry.contactSil, blurPx)
        sCtx.restore()
      } else {
        drawContactShadow(sCtx, cachedEntry.contactSil, blurPx)
      }
    }

    const shadowSettings: ShadowSettings = {
      enabled: overrideSettings?.enabled ?? true,
      mode: resolvedMode,
      opacity:
        overrideSettings?.opacity ?? 100,
      directionDeg: fitted?.dir ?? directionDeg,
      blur: blurVal,
      wallReach: fitted?.wall ?? overrideSettings?.wallReach ?? 0,
      depth: fitted?.depth ?? overrideSettings?.depth ?? 0.36,
      autoFit: overrideSettings?.autoFit !== false,
      offsetX: overrideSettings?.offsetX ?? 0,
      offsetY: overrideSettings?.offsetY ?? 0,
      widthPct: overrideSettings?.widthPct ?? 100,
    }

    const shadowBlob = await shadowCanvas.convertToBlob({ type: "image/png" })
    const shadowLayerSrc = await blobToDataUrl(shadowBlob)

    return { shadowLayerSrc, shadowSettings }
  } finally {
    fgBitmap.close()
    bgBitmap.close()
    if (origBitmap) origBitmap.close()
    if (silCanvas) {
      silCanvas.width = 0
      silCanvas.height = 0
    }
    if (shadowCanvas) {
      shadowCanvas.width = 0
      shadowCanvas.height = 0
    }
    if (castCanvas) {
      castCanvas.width = 0
      castCanvas.height = 0
    }
  }
}

export type ExtraLayerBlendMode = "normal" | "multiply" | "screen" | "overlay"

export type ExtraImageLayer = {
  id: string
  name: string
  src: string
  visible: boolean
  opacity: number
  blendMode: ExtraLayerBlendMode
  placement: "below-subject" | "above-subject"
  offsetX: number
  offsetY: number
  scale: number
  brightness?: number
  contrast?: number
  saturation?: number
  warmth?: number
  highlights?: number
  kind?: "shadow" | "subject" | "background" | "image"
  shadowSettings?: ShadowSettings
  shadowEditedManually?: boolean
  shadowUnblurredSrc?: string
  shadowOriginalSrc?: string
  shadowSourceSrc?: string
  linkedToLayerId?: string
}

export function computeHighlightTransfer(t: number, highlights: number): number {
  if (highlights === 0 || t <= 0.45) return t
  const u = (t - 0.45) / 0.55
  const delta = (highlights / 100) * 0.28 * Math.pow(u, 1.5)
  return Math.max(0, Math.min(1, t + delta))
}

export function buildHighlightTableValues(highlights: number): string {
  const pts: string[] = []
  for (let i = 0; i <= 16; i += 1) {
    pts.push(computeHighlightTransfer(i / 16, highlights).toFixed(4))
  }
  return pts.join(" ")
}

export function applyHighlightsToCanvas(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  width: number,
  height: number,
  highlights: number
) {
  if (!highlights) return
  const lut = new Uint8ClampedArray(256)
  for (let i = 0; i < 256; i += 1) {
    lut[i] = Math.round(computeHighlightTransfer(i / 255, highlights) * 255)
  }
  const imgData = ctx.getImageData(0, 0, width, height)
  const data = imgData.data
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    data[i] = lut[data[i]]
    data[i + 1] = lut[data[i + 1]]
    data[i + 2] = lut[data[i + 2]]
  }
  ctx.putImageData(imgData, 0, 0)
}

function drawExtraLayerOnCtx(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  layer: ExtraImageLayer,
  w: number,
  h: number
) {
  if (!layer.visible || layer.opacity <= 0) return
  const scaleFactor = Math.max(0.2, Math.min(2, (layer.scale ?? 100) / 100))
  const baseScale = Math.min(w / bitmap.width, h / bitmap.height)
  const drawW = bitmap.width * baseScale * scaleFactor
  const drawH = bitmap.height * baseScale * scaleFactor
  const cx = w / 2 + (layer.offsetX / 100) * w
  const cy = h / 2 + (layer.offsetY / 100) * h
  const b = layer.brightness ?? 100
  const c = layer.contrast ?? 100
  const s = layer.saturation ?? 100
  const wrm = layer.warmth ?? 0
  const hl = layer.highlights ?? 0
  ctx.save()
  ctx.globalCompositeOperation =
    layer.blendMode === "normal" ? "source-over" : layer.blendMode
  ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100))
  if (hl !== 0) {
    const temp = new OffscreenCanvas(w, h)
    const tCtx = temp.getContext("2d", { willReadFrequently: true })
    if (tCtx) {
      if (b !== 100 || c !== 100 || s !== 100 || wrm !== 0) {
        const parts = [`brightness(${b}%)`, `contrast(${c}%)`, `saturate(${s}%)`]
        if (wrm > 0) parts.push(`sepia(${(wrm * 0.35).toFixed(1)}%)`)
        if (wrm < 0) parts.push(`hue-rotate(${(wrm * 0.25).toFixed(1)}deg)`)
        tCtx.filter = parts.join(" ")
      }
      tCtx.drawImage(bitmap, cx - drawW / 2, cy - drawH / 2, drawW, drawH)
      tCtx.filter = "none"
      applyHighlightsToCanvas(tCtx, w, h, hl)
      ctx.drawImage(temp, 0, 0)
      temp.width = 0
      temp.height = 0
      ctx.restore()
      return
    }
  }
  if (b !== 100 || c !== 100 || s !== 100 || wrm !== 0) {
    const parts = [`brightness(${b}%)`, `contrast(${c}%)`, `saturate(${s}%)`]
    if (wrm > 0) parts.push(`sepia(${(wrm * 0.35).toFixed(1)}%)`)
    if (wrm < 0) parts.push(`hue-rotate(${(wrm * 0.25).toFixed(1)}deg)`)
    ctx.filter = parts.join(" ")
  }
  ctx.drawImage(bitmap, cx - drawW / 2, cy - drawH / 2, drawW, drawH)
  ctx.restore()
}

export function resolveLayerOrder(
  hasShadow: boolean,
  extraLayers: ExtraImageLayer[] = [],
  layerOrder?: string[]
): string[] {
  const defaultAbove = extraLayers
    .filter((l) => l.placement !== "below-subject")
    .map((l) => `extra:${l.id}`)
    .reverse()
  const defaultBelow = extraLayers
    .filter((l) => l.placement === "below-subject")
    .map((l) => `extra:${l.id}`)
    .reverse()
  const validIds = new Set<string>([
    "subject",
    ...(hasShadow ? ["shadow"] : []),
    "background",
    ...extraLayers.map((l) => `extra:${l.id}`),
  ])
  const defaults = [
    ...defaultAbove,
    "subject",
    ...defaultBelow,
    ...(hasShadow ? ["shadow"] : []),
    "background",
  ]
  if (!layerOrder || layerOrder.length === 0) return defaults
  const seen = new Set<string>()
  const result: string[] = []
  for (const id of layerOrder) {
    if (validIds.has(id) && !seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  for (const id of defaults) {
    if (!seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  return result
}

/**
 * Composites Background -> Shadow (optical multiply) -> Subject (+ extraLayers) into a single JPEG data URL.
 */
export async function compositeLayeredResult({
  backgroundSrc,
  subjectSrc,
  shadowSrc,
  shadowOpacity = 68,
  shadowEnabled = true,
  subjectEnabled = true,
  backgroundEnabled = true,
  shadowOffsetX = 0,
  shadowOffsetY = 0,
  subjectOffsetX = 0,
  subjectOffsetY = 0,
  extraLayers = [],
  layerOrder,
  format,
}: {
  backgroundSrc: string
  subjectSrc: string
  shadowSrc?: string
  shadowOpacity?: number
  shadowEnabled?: boolean
  subjectEnabled?: boolean
  backgroundEnabled?: boolean
  shadowOffsetX?: number
  shadowOffsetY?: number
  subjectOffsetX?: number
  subjectOffsetY?: number
  extraLayers?: ExtraImageLayer[]
  layerOrder?: string[]
  format?: "jpeg" | "png"
}): Promise<string> {
  const visibleExtras = extraLayers.filter((l) => l.visible && l.opacity > 0)
  const [bgBitmap, fgBitmap, shBitmap, ...extraBitmaps] = await Promise.all([
    loadImageBitmap(backgroundSrc),
    loadImageBitmap(subjectSrc),
    shadowEnabled && shadowSrc ? loadImageBitmap(shadowSrc) : Promise.resolve(null),
    ...visibleExtras.map((l) => loadImageBitmap(l.src).catch(() => null)),
  ])

  let canvas: OffscreenCanvas | null = null
  try {
    const w = fgBitmap.width
    const h = fgBitmap.height
    canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) throw new Error("Canvas 2D context unavailable.")
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"

    const extraBitmapById = new Map<string, { layer: ExtraImageLayer; bitmap: ImageBitmap }>()
    visibleExtras.forEach((layer, idx) => {
      const bm = extraBitmaps[idx]
      if (bm) extraBitmapById.set(`extra:${layer.id}`, { layer, bitmap: bm })
    })

    const bottomToTop = resolveLayerOrder(
      Boolean(shBitmap && shadowEnabled && shadowOpacity > 0),
      extraLayers,
      layerOrder
    ).reverse()

    for (const id of bottomToTop) {
      if (id === "background" && backgroundEnabled) {
        ctx.drawImage(bgBitmap, 0, 0, w, h)
      } else if (id === "shadow" && shBitmap && shadowEnabled && shadowOpacity > 0) {
        const dx = Math.round((shadowOffsetX / 100) * w)
        const dy = Math.round((shadowOffsetY / 100) * h)
        ctx.save()
        ctx.globalCompositeOperation = "multiply"
        ctx.globalAlpha = Math.max(0, Math.min(1, shadowOpacity / 100))
        ctx.drawImage(shBitmap, dx, dy, w, h)
        ctx.restore()
      } else if (id === "subject" && subjectEnabled) {
        const fgDx = Math.round((subjectOffsetX / 100) * w)
        const fgDy = Math.round((subjectOffsetY / 100) * h)
        ctx.drawImage(fgBitmap, fgDx, fgDy, w, h)
      } else if (id.startsWith("extra:")) {
        const entry = extraBitmapById.get(id)
        if (entry) drawExtraLayerOnCtx(ctx, entry.bitmap, entry.layer, w, h)
      }
    }

    const usePng = format === "png" || !backgroundEnabled
    const blob = await canvas.convertToBlob({
      type: usePng ? "image/png" : "image/jpeg",
      quality: usePng ? undefined : 0.93,
    })
    return await blobToDataUrl(blob)
  } finally {
    bgBitmap.close()
    fgBitmap.close()
    if (shBitmap) shBitmap.close()
    for (const bm of extraBitmaps) {
      if (bm) bm.close()
    }
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}
