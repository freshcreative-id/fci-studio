/**
 * Tone matching for generative fill, ported from toorop/fulla (MIT, plugin/src/tone.js).
 *
 * Image models often shift the colours of the whole picture they return. Around the
 * selection (the ring the model was told to keep) the returned tile should equal the
 * original, so comparing them there gives a per-channel correction (`fitTone`), then a
 * smooth local drift field carried into the selection (`localTone`).
 */

const GRID = 128
const RING_GAP = 0.04
const MIN_CELLS = 40
const GAIN: [number, number] = [0.5, 2]
const MAX_OFFSET = 60
const NEGLIGIBLE = 3
const MISMATCH = 10

const LOCAL_MAX = 80
const LOCAL_NEGLIGIBLE = 3
const MEMBRANE_PASSES = 600
const LOCAL_GRID = 256

export type ChannelFit = { gain: number; offset: number }

export type ToneFit = {
  channels: ChannelFit[]
}

export type LocalTone = {
  width: number
  height: number
  /** 3 offsets (R, G, B, in levels) per cell. */
  field: Float32Array
}

type AreaInput = {
  /** Original pixels of the area sent, interleaved RGBA. */
  orig: Uint8ClampedArray
  /** The placed result over the same area and size, interleaved RGBA. */
  tile: Uint8ClampedArray
  /** Selection, 1 byte per pixel (>0 = selected), same size. */
  mask: Uint8Array
  width: number
  height: number
  /** Distance kept from the selection, in pixels of this size (the model's blend). */
  gap?: number
}

const COMPS = 4

function shrink(
  src: ArrayLike<number>,
  w: number,
  h: number,
  comps: number,
  gw: number,
  gh: number,
  useMax = false
) {
  const out = new Float64Array(gw * gh * comps)
  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy * h) / gh)
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / gh))
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * w) / gw)
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / gw))
      const o = (gy * gw + gx) * comps
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * comps
          for (let k = 0; k < comps; k++) {
            out[o + k] = useMax ? Math.max(out[o + k], src[i + k]) : out[o + k] + src[i + k]
          }
        }
      }
      if (!useMax) {
        for (let k = 0; k < comps; k++) out[o + k] /= (y1 - y0) * (x1 - x0)
      }
    }
  }
  return out
}

function blur(g: Float64Array, gw: number, gh: number, comps: number) {
  const out = new Float64Array(g.length)
  const acc = new Float64Array(comps)
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let n = 0
      acc.fill(0)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue
          const i = (yy * gw + xx) * comps
          for (let k = 0; k < comps; k++) acc[k] += g[i + k]
          n++
        }
      }
      const o = (y * gw + x) * comps
      for (let k = 0; k < comps; k++) out[o + k] = acc[k] / n
    }
  }
  return out
}

function fitLine(xs: number[], ys: number[]): ChannelFit {
  const n = xs.length
  let mx = 0
  let my = 0
  for (let i = 0; i < n; i++) {
    mx += xs[i]
    my += ys[i]
  }
  mx /= n
  my /= n
  let sxx = 0
  let sxy = 0
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2
    sxy += (xs[i] - mx) * (ys[i] - my)
  }
  const gain = sxx / n < 16 ? 1 : Math.min(GAIN[1], Math.max(GAIN[0], sxy / sxx))
  const offset = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, my - gain * mx))
  return { gain, offset }
}

function robustFit(xs: number[], ys: number[]): ChannelFit {
  const first = fitLine(xs, ys)
  const res = xs.map((x, i) => Math.abs(first.gain * x + first.offset - ys[i]))
  const cut = res.slice().sort((a, b) => a - b)[Math.floor(res.length * 0.8)]
  const keep = res.map((r) => r <= cut)
  return fitLine(
    xs.filter((_, i) => keep[i]),
    ys.filter((_, i) => keep[i])
  )
}

function quantileFit(xs: number[], ys: number[]) {
  const qs = (v: number[]) => {
    const s = Float64Array.from(v).sort()
    return Array.from(
      { length: 17 },
      (_, i) => s[Math.min(s.length - 1, Math.floor(((i + 2) / 20) * s.length))]
    )
  }
  const qx = qs(xs)
  const qy = qs(ys)
  const f = fitLine(qx, qy)
  return {
    ...f,
    residual: Math.max(...qx.map((x, i) => Math.abs(f.gain * x + f.offset - qy[i]))),
  }
}

/**
 * The correction that brings the tile's ring back to the original's, or null when there
 * is no ring to compare, the ring is not the same picture, or the correction is negligible.
 */
export function fitTone({ orig, tile, mask, width, height, gap: gapPx }: AreaInput): ToneFit | null {
  const k = GRID / Math.max(width, height)
  const gw = Math.max(1, Math.min(width, Math.round(width * k)))
  const gh = Math.max(1, Math.min(height, Math.round(height * k)))
  const o = blur(shrink(orig, width, height, COMPS, gw, gh), gw, gh, COMPS)
  const t = blur(shrink(tile, width, height, COMPS, gw, gh), gw, gh, COMPS)
  const m = shrink(mask, width, height, 1, gw, gh, true)

  const most = Math.ceil(RING_GAP * Math.max(gw, gh))
  const gap = Math.max(1, gapPx && gapPx > 0 ? Math.min(most, Math.ceil(gapPx * k)) : most)
  const ring: number[] = []
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let near = false
      for (let dy = -gap; dy <= gap && !near; dy++) {
        for (let dx = -gap; dx <= gap; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx >= 0 && yy >= 0 && xx < gw && yy < gh && m[yy * gw + xx] > 0) {
            near = true
            break
          }
        }
      }
      const i = y * gw + x
      if (!near && t[i * COMPS + 3] > 250) ring.push(i)
    }
  }
  if (ring.length < MIN_CELLS) return null

  const channels = [0, 1, 2].map((c) =>
    robustFit(
      ring.map((i) => t[i * COMPS + c]),
      ring.map((i) => o[i * COMPS + c])
    )
  )
  const residuals = channels.map((f, c) => {
    const res = ring
      .map((i) => Math.abs(f.gain * t[i * COMPS + c] + f.offset - o[i * COMPS + c]))
      .sort((a, b) => a - b)
    return res[Math.floor(res.length / 2)]
  })
  if (residuals.some((r) => r > MISMATCH)) {
    const byTones = [0, 1, 2].map((c) =>
      quantileFit(
        ring.map((i) => t[i * COMPS + c]),
        ring.map((i) => o[i * COMPS + c])
      )
    )
    if (byTones.some((f) => f.residual > MISMATCH)) return null
    channels.splice(0, 3, ...byTones.map(({ gain, offset }) => ({ gain, offset })))
  }
  const moved = channels.some((f, c) => {
    const xs = ring.map((i) => t[i * COMPS + c])
    return [Math.min(...xs), Math.max(...xs)].some(
      (x) => Math.abs(f.gain * x + f.offset - x) >= NEGLIGIBLE
    )
  })
  if (!moved) return null
  return { channels }
}

function distances(m: Float64Array, gw: number, gh: number) {
  const d = new Int32Array(gw * gh).fill(-1)
  let front: number[] = []
  for (let i = 0; i < gw * gh; i++) {
    if (m[i] > 0) {
      d[i] = 0
      front.push(i)
    }
  }
  for (let n = 1; front.length; n++) {
    const next: number[] = []
    for (const i of front) {
      const x = i % gw
      const y = (i - x) / gw
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          const j = yy * gw + xx
          if (xx >= 0 && yy >= 0 && xx < gw && yy < gh && d[j] < 0) {
            d[j] = n
            next.push(j)
          }
        }
      }
    }
    front = next
  }
  return d
}

const applyCurve = (f: ChannelFit | undefined, v: number) =>
  f ? Math.max(0, Math.min(255, f.gain * v + f.offset)) : v

/**
 * The local correction left after the curve: what remains is measured all around the
 * selection, cell by cell, and carried smoothly into it (a membrane), so at every point of
 * the edge the fill lands on the photo next to it.
 */
export function localTone({
  orig,
  tile,
  mask,
  width,
  height,
  gap: gapPx,
  fit,
}: AreaInput & { fit: ToneFit | null }): LocalTone | null {
  const k = LOCAL_GRID / Math.max(width, height)
  const gw = Math.max(1, Math.min(width, Math.round(width * k)))
  const gh = Math.max(1, Math.min(height, Math.round(height * k)))
  const o = blur(shrink(orig, width, height, COMPS, gw, gh), gw, gh, COMPS)
  const t = blur(shrink(tile, width, height, COMPS, gw, gh), gw, gh, COMPS)
  const m = shrink(mask, width, height, 1, gw, gh, true)
  const gap = Math.max(
    1,
    Math.ceil((gapPx && gapPx > 0 ? gapPx : RING_GAP * Math.max(width, height)) * k)
  )
  const dist = distances(m, gw, gh)
  const n = gw * gh

  const known = new Uint8Array(n)
  const d = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    if (!(dist[i] > gap) || t[i * COMPS + 3] <= 250) continue
    known[i] = 1
    for (let c = 0; c < 3; c++) {
      d[i * 3 + c] = o[i * COMPS + c] - applyCurve(fit?.channels[c], t[i * COMPS + c])
    }
  }

  const med = new Float32Array(n * 3)
  const vals: number[] = []
  for (let i = 0; i < n; i++) {
    if (!known[i]) continue
    const x = i % gw
    const y = (i - x) / gw
    for (let c = 0; c < 3; c++) {
      vals.length = 0
      for (let yy = Math.max(0, y - 2); yy <= Math.min(gh - 1, y + 2); yy++) {
        for (let xx = Math.max(0, x - 2); xx <= Math.min(gw - 1, x + 2); xx++) {
          if (known[yy * gw + xx]) vals.push(d[(yy * gw + xx) * 3 + c])
        }
      }
      vals.sort((a, b) => a - b)
      med[i * 3 + c] = vals[vals.length >> 1]
    }
  }

  const edge: number[] = []
  for (let i = 0; i < n; i++) if (known[i] && dist[i] <= gap + 3) edge.push(i)
  if (!edge.length) return null
  const typical = edge
    .map((i) => Math.max(Math.abs(med[i * 3]), Math.abs(med[i * 3 + 1]), Math.abs(med[i * 3 + 2])))
    .sort((a, b) => a - b)[edge.length >> 1]
  if (typical > LOCAL_MAX) return null

  const field = new Float32Array(n * 3)
  const start = [0, 1, 2].map((c) => edge.reduce((a, i) => a + med[i * 3 + c], 0) / edge.length)
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      field[i * 3 + c] = known[i]
        ? Math.max(-LOCAL_MAX, Math.min(LOCAL_MAX, med[i * 3 + c]))
        : start[c]
    }
  }
  for (let pass = 0; pass < MEMBRANE_PASSES; pass++) {
    for (let i = 0; i < n; i++) {
      if (known[i]) continue
      const x = i % gw
      const y = (i - x) / gw
      for (let c = 0; c < 3; c++) {
        let sum = 0
        let cnt = 0
        if (x > 0) {
          sum += field[(i - 1) * 3 + c]
          cnt++
        }
        if (x < gw - 1) {
          sum += field[(i + 1) * 3 + c]
          cnt++
        }
        if (y > 0) {
          sum += field[(i - gw) * 3 + c]
          cnt++
        }
        if (y < gh - 1) {
          sum += field[(i + gw) * 3 + c]
          cnt++
        }
        const v = field[i * 3 + c]
        field[i * 3 + c] = v + 1.9 * (sum / cnt - v)
      }
    }
  }
  let biggest = 0
  for (let i = 0; i < n; i++) {
    if (m[i] > 0) for (let c = 0; c < 3; c++) biggest = Math.max(biggest, Math.abs(field[i * 3 + c]))
  }
  if (biggest < LOCAL_NEGLIGIBLE) return null
  return { width: gw, height: gh, field }
}

/**
 * Applies the curve and the local field to an RGBA tile in place. The field's grid covers
 * the whole tile, so it maps by normalised coordinates whatever the tile's resolution.
 */
export function applyToneCorrection(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  fit: ToneFit | null,
  local: LocalTone | null
) {
  if (!fit && !local) return

  const luts = [0, 1, 2].map((c) => {
    const lut = new Uint8ClampedArray(256)
    for (let v = 0; v < 256; v++) lut[v] = applyCurve(fit?.channels[c], v)
    return lut
  })

  if (!local) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = luts[0][data[i]]
      data[i + 1] = luts[1][data[i + 1]]
      data[i + 2] = luts[2][data[i + 2]]
    }
    return
  }

  const { width: gw, height: gh, field } = local
  const xa = new Int32Array(width)
  const xb = new Int32Array(width)
  const tx = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const fx = Math.max(0, Math.min(gw - 1, ((x + 0.5) * gw) / width - 0.5))
    xa[x] = Math.floor(fx)
    xb[x] = Math.min(gw - 1, xa[x] + 1)
    tx[x] = fx - xa[x]
  }
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(gh - 1, ((y + 0.5) * gh) / height - 0.5))
    const ya = Math.floor(fy)
    const yb = Math.min(gh - 1, ya + 1)
    const ty = fy - ya
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const a =
          field[(ya * gw + xa[x]) * 3 + c] * (1 - tx[x]) + field[(ya * gw + xb[x]) * 3 + c] * tx[x]
        const b =
          field[(yb * gw + xa[x]) * 3 + c] * (1 - tx[x]) + field[(yb * gw + xb[x]) * 3 + c] * tx[x]
        const v = luts[c][data[p + c]] + (a * (1 - ty) + b * ty)
        data[p + c] = v < 0 ? 0 : v > 255 ? 255 : v
      }
    }
  }
}
