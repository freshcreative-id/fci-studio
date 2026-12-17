import { existsSync, readdirSync, rmSync } from "node:fs"
import path from "node:path"

const distDir = path.join(process.cwd(), "dist-electron")
if (!existsSync(distDir)) process.exit(0)

for (const entry of readdirSync(distDir)) {
  if (
    entry === "win-unpacked" ||
    entry === "builder-debug.yml" ||
    entry.endsWith(".blockmap")
  ) {
    rmSync(path.join(distDir, entry), { recursive: true, force: true })
  }
}

console.log("Cleaned temporary Electron build artifacts.")
