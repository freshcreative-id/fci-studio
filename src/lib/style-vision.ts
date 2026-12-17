import { createHash } from "node:crypto"
import { readFile, rename, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type OpenAI from "openai"

const MAX_STYLE_VISION_CACHE = 64
const STYLE_VISION_CACHE_VERSION = "v3"
const STYLE_VISION_CACHE_FILE = path.join(os.tmpdir(), "fci-studio-vision-cache.json")

const globalForVision = globalThis as typeof globalThis & {
  __fciStyleVisionCache?: Map<string, string>
  __fciStyleVisionHydrated?: boolean
}

async function getStyleVisionCache(): Promise<Map<string, string>> {
  if (!globalForVision.__fciStyleVisionCache) {
    globalForVision.__fciStyleVisionCache = new Map()
  }
  const cache = globalForVision.__fciStyleVisionCache
  if (!globalForVision.__fciStyleVisionHydrated) {
    globalForVision.__fciStyleVisionHydrated = true
    try {
      const raw = await readFile(STYLE_VISION_CACHE_FILE, "utf8")
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "string" && k.startsWith(`${STYLE_VISION_CACHE_VERSION}:`)) {
            cache.set(k, v)
          }
        }
      }
    } catch {
      // Cache file missing or unreadable; start fresh safely.
    }
  }
  return cache
}

async function persistStyleVisionCache(cache: Map<string, string>): Promise<void> {
  try {
    const obj: Record<string, string> = {}
    for (const [k, v] of cache.entries()) {
      obj[k] = v
    }
    const tmpFile = `${STYLE_VISION_CACHE_FILE}.${process.pid}.tmp`
    await writeFile(tmpFile, JSON.stringify(obj), "utf8")
    await rename(tmpFile, STYLE_VISION_CACHE_FILE)
  } catch {
    // Non-fatal: in-memory cache still works for the active session.
  }
}

export type StyleVisionResult = {
  description: string | null
  cached: boolean
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
  }
}

/**
 * Analyzes 1-2 style attachment files using gpt-4o Vision (high detail, temp 0)
 * with a persistent SHA-256 disk cache so identical attachments reuse the exact blueprint.
 */
export async function describeStyleImages({
  client,
  files,
}: {
  client: OpenAI
  files: File[]
}): Promise<StyleVisionResult> {
  const styleSlice = files.slice(0, 2)
  if (styleSlice.length === 0) return { description: null, cached: false }

  const styleBuffers = await Promise.all(
    styleSlice.map(async (file) => ({
      type: file.type,
      buf: Buffer.from(await file.arrayBuffer()),
    }))
  )

  const hash = createHash("sha256")
  for (const item of styleBuffers) {
    hash.update(item.type)
    hash.update(item.buf)
  }
  const cacheKey = `${STYLE_VISION_CACHE_VERSION}:${hash.digest("hex")}`
  const visionCache = await getStyleVisionCache()
  const cached = visionCache.get(cacheKey)
  if (cached) {
    visionCache.delete(cacheKey)
    visionCache.set(cacheKey, cached)
    return { description: cached, cached: true }
  }

  const visionContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    {
      type: "text",
      text: "Analyze the attached reference image(s) for exact multi-angle fixture & environment consistency. Describe in 70-100 words: (1) EXACT design of every permanent wall-mounted fixture (lamp/sconce shape, glass shade, metal bracket, finish, light bulb color, and which pillar/wall surface it is mounted on), (2) lighting warmth, direction, shadow softness, and color grading, (3) wall/plaster finish and movable floor props. STRICTLY IGNORE any people, faces, outfits, or poses.",
    },
    ...styleBuffers.map(({ type, buf }) => ({
      type: "image_url" as const,
      image_url: {
        url: `data:${type};base64,${buf.toString("base64")}`,
        detail: "high" as const,
      },
    })),
  ]

  const visionRes = await client.chat.completions.create({
    model: "gpt-4o",
    temperature: 0,
    max_tokens: 260,
    messages: [{ role: "user", content: visionContent }],
  })

  const styleDescription = visionRes.choices[0]?.message?.content?.trim() || null
  if (styleDescription) {
    if (visionCache.size >= MAX_STYLE_VISION_CACHE) {
      const oldest = visionCache.keys().next().value
      if (oldest) visionCache.delete(oldest)
    }
    visionCache.set(cacheKey, styleDescription)
    await persistStyleVisionCache(visionCache)
  }

  return {
    description: styleDescription,
    cached: false,
    usage: visionRes.usage
      ? {
          prompt_tokens: visionRes.usage.prompt_tokens,
          completion_tokens: visionRes.usage.completion_tokens,
        }
      : undefined,
  }
}
