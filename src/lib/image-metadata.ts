type ImageDimensions = {
  width: number
  height: number
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function hasBytes(buffer: Buffer, offset: number, bytes: number[]) {
  if (buffer.length < offset + bytes.length) {
    return false
  }

  return bytes.every((byte, index) => buffer[offset + index] === byte)
}

function readPngDimensions(buffer: Buffer): ImageDimensions | null {
  if (!hasBytes(buffer, 0, PNG_SIGNATURE) || buffer.length < 24) {
    return null
  }

  if (buffer.toString("ascii", 12, 16) !== "IHDR") {
    return null
  }

  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)

  return width > 0 && height > 0 ? { width, height } : null
}

function readJpegDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null
  }

  let offset = 2

  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1
      continue
    }

    let marker = buffer[offset + 1]

    // Skip padding bytes inside a marker.
    while (marker === 0xff && offset + 2 < buffer.length) {
      offset += 1
      marker = buffer[offset + 1]
    }

    // Standalone markers without a length field.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }

    const length = buffer.readUInt16BE(offset + 2)

    if (length < 2) {
      return null
    }

    // SOF markers carry the frame dimensions. C4/C8/CC are not SOF.
    const isStartOfFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

    if (isStartOfFrame) {
      const height = buffer.readUInt16BE(offset + 5)
      const width = buffer.readUInt16BE(offset + 7)

      return width > 0 && height > 0 ? { width, height } : null
    }

    offset += 2 + length
  }

  return null
}

function readWebpDimensions(buffer: Buffer): ImageDimensions | null {
  if (
    buffer.length < 30 ||
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return null
  }

  const chunkType = buffer.toString("ascii", 12, 16)

  if (chunkType === "VP8X") {
    const width = buffer.readUIntLE(24, 3) + 1
    const height = buffer.readUIntLE(27, 3) + 1
    return { width, height }
  }

  if (chunkType === "VP8 ") {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) {
      return null
    }

    const width = buffer.readUInt16LE(26) & 0x3fff
    const height = buffer.readUInt16LE(28) & 0x3fff

    return width > 0 && height > 0 ? { width, height } : null
  }

  if (chunkType === "VP8L") {
    if (buffer[20] !== 0x2f || buffer.length < 25) {
      return null
    }

    const b0 = buffer[21]
    const b1 = buffer[22]
    const b2 = buffer[23]
    const b3 = buffer[24]
    const width = 1 + (((b1 & 0x3f) << 8) | b0)
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))

    return { width, height }
  }

  return null
}

/**
 * Reads image dimensions from PNG, JPEG, or WebP bytes without decoding the
 * pixels. Used to validate that an edit mask matches its source image.
 */
export function readImageDimensions(buffer: Buffer, mimeType?: string): ImageDimensions | null {
  const type = (mimeType || "").toLowerCase()

  if (type === "image/png" || hasBytes(buffer, 0, PNG_SIGNATURE)) {
    return readPngDimensions(buffer)
  }

  if (type === "image/jpeg" || type === "image/jpg") {
    return readJpegDimensions(buffer)
  }

  if (type === "image/webp") {
    return readWebpDimensions(buffer)
  }

  return (
    readPngDimensions(buffer) ?? readJpegDimensions(buffer) ?? readWebpDimensions(buffer)
  )
}
