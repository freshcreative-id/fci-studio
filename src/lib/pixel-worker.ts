/**
 * Off-main-thread Web Worker for heavy 26MP pixel loops (edge decontamination & Lab tone transfer).
 * Uses an inline Blob worker so Next.js (webpack/turbopack) and Electron standalone bundle with zero config.
 * Automatically terminates after 30s idle to avoid keeping worker memory around.
 */

const IDLE_TERMINATE_MS = 30_000

const WORKER_SOURCE = `
const SRGB_TO_LINEAR_LUT = new Float64Array(256);
for (let i = 0; i < 256; i += 1) {
  const v = i / 255;
  SRGB_TO_LINEAR_LUT[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const LINEAR_LUT_MAX = 4096;
const LINEAR_TO_SRGB_LUT = new Uint8Array(LINEAR_LUT_MAX + 1);
for (let i = 0; i <= LINEAR_LUT_MAX; i += 1) {
  const v = i / LINEAR_LUT_MAX;
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB_LUT[i] = (s * 255 + 0.5) | 0;
}
function linearToSrgb(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return LINEAR_TO_SRGB_LUT[(v * LINEAR_LUT_MAX + 0.5) | 0];
}
const LAB_F_LUT_MAX = 4096;
const LAB_F_LUT_RANGE = 1.05;
const LAB_F_LUT_SCALE = LAB_F_LUT_MAX / LAB_F_LUT_RANGE;
const LAB_F_LUT = new Float64Array(LAB_F_LUT_MAX + 1);
for (let i = 0; i <= LAB_F_LUT_MAX; i += 1) {
  const t = i / LAB_F_LUT_SCALE;
  LAB_F_LUT[i] = t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}
function labF(t) {
  if (t <= 0) return 16 / 116;
  if (t >= LAB_F_LUT_RANGE) return Math.cbrt(t);
  return LAB_F_LUT[(t * LAB_F_LUT_SCALE + 0.5) | 0];
}

function runDecontaminate(data, w, h) {
  const radius = 3;
  const u32 = new Uint32Array(data.buffer, data.byteOffset, w * h);
  for (let y = 0; y < h; y += 1) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x += 1) {
      const p = rowOffset + x;
      const a = u32[p] >>> 24;
      if (a === 0 || a >= 242) continue;
      let bestDistSq = 999;
      let bestIdx = -1;
      const yMin = Math.max(0, y - radius);
      const yMax = Math.min(h - 1, y + radius);
      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(w - 1, x + radius);
      for (let ny = yMin; ny <= yMax; ny += 1) {
        const dy = ny - y;
        const nRow = ny * w;
        for (let nx = xMin; nx <= xMax; nx += 1) {
          const np = nRow + nx;
          if (u32[np] >>> 24 < 245) continue;
          const dx = nx - x;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = np * 4;
            if (d2 <= 1) break;
          }
        }
        if (bestDistSq <= 1) break;
      }
      if (bestIdx !== -1) {
        const idx = p * 4;
        const weight = ((242 - a) / 242) * 0.72;
        const keep = 1 - weight;
        data[idx] = (data[idx] * keep + data[bestIdx] * weight + 0.5) | 0;
        data[idx + 1] = (data[idx + 1] * keep + data[bestIdx + 1] * weight + 0.5) | 0;
        data[idx + 2] = (data[idx + 2] * keep + data[bestIdx + 2] * weight + 0.5) | 0;
      }
    }
  }
}

function runLabTransfer(data, meanL, scaleL, deltaL, deltaA, deltaB, alphaBlend) {
  const invAlphaBlend = 1 - alphaBlend;
  const u32 = new Uint32Array(data.buffer, data.byteOffset, data.length >>> 2);
  for (let i = 0; i < data.length; i += 4) {
    if (u32[i >>> 2] >>> 24 < 5) continue;
    const r0 = data[i];
    const g0 = data[i + 1];
    const b0 = data[i + 2];
    const lr0 = SRGB_TO_LINEAR_LUT[r0];
    const lg0 = SRGB_TO_LINEAR_LUT[g0];
    const lb0 = SRGB_TO_LINEAR_LUT[b0];
    const x0 = (0.4124564 * lr0 + 0.3575761 * lg0 + 0.1804375 * lb0) / 0.95047;
    const y0 = 0.2126729 * lr0 + 0.7151522 * lg0 + 0.072175 * lb0;
    const z0 = (0.0193339 * lr0 + 0.119192 * lg0 + 0.9503041 * lb0) / 1.08883;
    const fx0 = labF(x0);
    const fy0 = labF(y0);
    const fz0 = labF(z0);
    const L = 116 * fy0 - 16;
    const a = 500 * (fx0 - fy0);
    const b = 200 * (fy0 - fz0);
    const highlightProtect = L > 98 ? (100 - L) / 2 : L > 85 ? (deltaL < 0 ? Math.max(0.35, (100 - L) / 15) : Math.max(0.15, (100 - L) / 15)) : 1;
    const lProtect = L < 10 ? L / 10 : highlightProtect;
    const nL = Math.max(0, Math.min(100, meanL + (L - meanL) * scaleL + deltaL * lProtect));
    const na = a + deltaA * lProtect;
    const nb = b + deltaB * lProtect;
    const fy1 = (nL + 16) / 116;
    const fx1 = na / 500 + fy1;
    const fz1 = fy1 - nb / 200;
    const fx3 = fx1 * fx1 * fx1;
    const fy3 = fy1 * fy1 * fy1;
    const fz3 = fz1 * fz1 * fz1;
    const x1 = 0.95047 * (fx3 > 0.008856 ? fx3 : (fx1 - 16 / 116) / 7.787);
    const y1 = fy3 > 0.008856 ? fy3 : (fy1 - 16 / 116) / 7.787;
    const z1 = 1.08883 * (fz3 > 0.008856 ? fz3 : (fz1 - 16 / 116) / 7.787);
    const lr1 = 3.2404542 * x1 - 1.5371385 * y1 - 0.4985314 * z1;
    const lg1 = -0.969266 * x1 + 1.8760108 * y1 + 0.041556 * z1;
    const lb1 = 0.0556434 * x1 - 0.2040259 * y1 + 1.0572252 * z1;
    if (alphaBlend >= 1) {
      data[i] = linearToSrgb(lr1);
      data[i + 1] = linearToSrgb(lg1);
      data[i + 2] = linearToSrgb(lb1);
    } else {
      data[i] = (r0 * invAlphaBlend + linearToSrgb(lr1) * alphaBlend + 0.5) | 0;
      data[i + 1] = (g0 * invAlphaBlend + linearToSrgb(lg1) * alphaBlend + 0.5) | 0;
      data[i + 2] = (b0 * invAlphaBlend + linearToSrgb(lb1) * alphaBlend + 0.5) | 0;
    }
  }
}

function runEdgeLightWrap(data, w, h, bgSample, wrapW, wrapH) {
  const u32 = new Uint32Array(data.buffer, data.byteOffset, w * h);
  const sxRatio = wrapW / w;
  const syRatio = wrapH / h;
  for (let y = 0; y < h; y += 1) {
    const by = Math.min(wrapH - 1, (y * syRatio) | 0);
    const row = y * w;
    const bRow = by * wrapW;
    for (let x = 0; x < w; x += 1) {
      const p = row + x;
      const a = u32[p] >>> 24;
      if (a === 0 || a >= 242) continue;
      const bx = Math.min(wrapW - 1, (x * sxRatio) | 0);
      const bIdx = (bRow + bx) * 4;
      const idx = p * 4;
      const wrapWeight = ((242 - a) / 242) * 0.24;
      const keep = 1 - wrapWeight;
      data[idx] = (data[idx] * keep + bgSample[bIdx] * wrapWeight + 0.5) | 0;
      data[idx + 1] = (data[idx + 1] * keep + bgSample[bIdx + 1] * wrapWeight + 0.5) | 0;
      data[idx + 2] = (data[idx + 2] * keep + bgSample[bIdx + 2] * wrapWeight + 0.5) | 0;
    }
  }
}

self.onmessage = (event) => {
  const msg = event.data;
  try {
    const data = new Uint8ClampedArray(msg.buffer);
    if (msg.type === "decontaminate") {
      runDecontaminate(data, msg.width, msg.height);
    } else if (msg.type === "labTransfer") {
      runLabTransfer(data, msg.meanL, msg.scaleL, msg.deltaL, msg.deltaA, msg.deltaB, msg.alphaBlend);
      if (msg.wrapBuffer) {
        const bgSample = new Uint8ClampedArray(msg.wrapBuffer);
        runEdgeLightWrap(data, msg.width, msg.height, bgSample, msg.wrapW, msg.wrapH);
      }
    }
    self.postMessage({ id: msg.id, buffer: data.buffer }, [data.buffer]);
  } catch (err) {
    self.postMessage({ id: msg.id, error: err && err.message ? err.message : "Worker failed" });
  }
};
`

let workerInstance: Worker | null = null
let workerBlobUrl: string | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null
let nextId = 1
const pending = new Map<
  number,
  { resolve: (buf: ArrayBuffer) => void; reject: (err: Error) => void }
>()

function scheduleIdleTerminate() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (pending.size > 0) return
    if (workerInstance) {
      workerInstance.terminate()
      workerInstance = null
    }
    if (workerBlobUrl) {
      URL.revokeObjectURL(workerBlobUrl)
      workerBlobUrl = null
    }
  }, IDLE_TERMINATE_MS)
}

function getPixelWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null
  if (!workerInstance) {
    workerBlobUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "application/javascript" }))
    workerInstance = new Worker(workerBlobUrl)
    workerInstance.onmessage = (event: MessageEvent<{ id: number; buffer?: ArrayBuffer; error?: string }>) => {
      const entry = pending.get(event.data.id)
      if (!entry) return
      pending.delete(event.data.id)
      scheduleIdleTerminate()
      if (event.data.buffer) {
        entry.resolve(event.data.buffer)
      } else {
        entry.reject(new Error(event.data.error || "Pixel worker failed"))
      }
    }
    workerInstance.onerror = (err) => {
      for (const [, entry] of pending) {
        entry.reject(new Error(err.message || "Pixel worker error"))
      }
      pending.clear()
      workerInstance?.terminate()
      workerInstance = null
    }
  }
  if (idleTimer) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
  return workerInstance
}

function runWorkerBufferTask(
  payload: Record<string, unknown>,
  buffer: ArrayBuffer,
  extraTransfer: Transferable[] = []
): Promise<ArrayBuffer | null> {
  const worker = getPixelWorker()
  if (!worker) return Promise.resolve(null)
  const id = nextId
  nextId += 1
  return new Promise<ArrayBuffer | null>((resolve) => {
    pending.set(id, {
      resolve: (buf) => resolve(buf),
      reject: () => resolve(null),
    })
    try {
      worker.postMessage({ ...payload, id, buffer }, [buffer, ...extraTransfer])
    } catch {
      pending.delete(id)
      resolve(null)
    }
  })
}

/**
 * Runs edge color decontamination in a background Web Worker, returning an updated ImageData.
 */
export async function runDecontaminateInWorker(
  imgData: ImageData
): Promise<ImageData | null> {
  const outBuf = await runWorkerBufferTask(
    { type: "decontaminate", width: imgData.width, height: imgData.height },
    imgData.data.buffer
  )
  if (!outBuf) return null
  return new ImageData(new Uint8ClampedArray(outBuf), imgData.width, imgData.height)
}

/**
 * Runs Lab-space tone transfer (+ optional edge light-wrap) in a background Web Worker.
 */
export async function runLabTransferInWorker(
  imgData: ImageData,
  meanL: number,
  scaleL: number,
  deltaL: number,
  deltaA: number,
  deltaB: number,
  alphaBlend: number,
  wrapSample?: { data: Uint8ClampedArray; width: number; height: number } | null
): Promise<ImageData | null> {
  const wrapBuffer = wrapSample ? wrapSample.data.buffer : undefined
  const outBuf = await runWorkerBufferTask(
    {
      type: "labTransfer",
      width: imgData.width,
      height: imgData.height,
      meanL,
      scaleL,
      deltaL,
      deltaA,
      deltaB,
      alphaBlend,
      wrapBuffer,
      wrapW: wrapSample?.width ?? 0,
      wrapH: wrapSample?.height ?? 0,
    },
    imgData.data.buffer,
    wrapBuffer ? [wrapBuffer] : []
  )
  if (!outBuf) return null
  return new ImageData(new Uint8ClampedArray(outBuf), imgData.width, imgData.height)
}
