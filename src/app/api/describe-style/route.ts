import OpenAI from "openai"
import { NextResponse } from "next/server"

import { resolveLocale, t } from "@/lib/i18n"
import { normalizeOpenAIBaseURL } from "@/lib/image-request"
import { describeStyleImages } from "@/lib/style-vision"

export const runtime = "nodejs"
export const maxDuration = 60

function getText(formData: FormData, key: string, fallback = "") {
  const value = formData.get(key)
  return typeof value === "string" && value.trim() ? value.trim() : fallback
}

export async function POST(request: Request) {
  let locale = resolveLocale(request.headers.get("accept-language"))
  try {
    const formData = await request.formData()
    const localeField = getText(formData, "locale")
    if (localeField) {
      locale = resolveLocale(localeField)
    }
    const apiKey = getText(formData, "apiKey", process.env.OPENAI_API_KEY || "")
    if (!apiKey) {
      return NextResponse.json({ error: t(locale, "proxyApiKeyRequired") }, { status: 400 })
    }

    const styleImages = formData
      .getAll("styleImages")
      .filter((value): value is File => value instanceof File && value.size > 0)
    if (styleImages.length === 0) {
      return NextResponse.json({ error: "No attachment provided." }, { status: 400 })
    }

    const baseURL = normalizeOpenAIBaseURL(getText(formData, "endpoint"), locale)
    const client = new OpenAI({ apiKey, baseURL, maxRetries: 0 })
    const { description, cached, usage } = await describeStyleImages({
      client,
      files: styleImages,
    })
    if (!description) {
      return NextResponse.json({ error: "Failed to analyze attachment." }, { status: 502 })
    }

    return NextResponse.json({ description, cached, usage })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to describe attachment." },
      { status: 500 }
    )
  }
}
