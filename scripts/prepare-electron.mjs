import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import path from "node:path"

const root = process.cwd()
const standaloneDir = path.join(root, ".next", "standalone")
const stagingDir = path.join(root, ".electron-standalone")
const staticSrc = path.join(root, ".next", "static")
const publicSrc = path.join(root, "public")

if (!existsSync(path.join(standaloneDir, "server.js"))) {
  throw new Error("Missing .next/standalone/server.js. Run `pnpm build` first.")
}

rmSync(stagingDir, { recursive: true, force: true })
cpSync(standaloneDir, stagingDir, {
  recursive: true,
  dereference: true,
  force: true,
})

// Flatten pnpm's nested .pnpm/*/node_modules/* into top-level node_modules
// so dereferenced packages resolve everywhere without deep .pnpm paths (>260 chars breaks NSIS).
const topNodeModules = path.join(stagingDir, "node_modules")
const pnpmStoreDir = path.join(topNodeModules, ".pnpm")

function copyIfMissing(src, dest) {
  if (!existsSync(dest)) {
    cpSync(src, dest, { recursive: true, dereference: true })
  }
}

if (existsSync(pnpmStoreDir)) {
  for (const storeEntry of readdirSync(pnpmStoreDir, { withFileTypes: true })) {
    if (!storeEntry.isDirectory()) continue
    const innerNm = path.join(pnpmStoreDir, storeEntry.name, "node_modules")
    if (!existsSync(innerNm)) continue
    for (const pkgEntry of readdirSync(innerNm, { withFileTypes: true })) {
      if (pkgEntry.name.startsWith(".")) continue
      const pkgSrc = path.join(innerNm, pkgEntry.name)
      if (pkgEntry.name.startsWith("@")) {
        const scopeDest = path.join(topNodeModules, pkgEntry.name)
        mkdirSync(scopeDest, { recursive: true })
        for (const scopedPkg of readdirSync(pkgSrc, { withFileTypes: true })) {
          copyIfMissing(
            path.join(pkgSrc, scopedPkg.name),
            path.join(scopeDest, scopedPkg.name)
          )
        }
      } else {
        copyIfMissing(pkgSrc, path.join(topNodeModules, pkgEntry.name))
      }
    }
  }
  rmSync(pnpmStoreDir, { recursive: true, force: true })
}

for (const meta of [".bin", ".modules.yaml", ".pnpm-workspace-state-v1.json"]) {
  rmSync(path.join(topNodeModules, meta), { recursive: true, force: true })
}

mkdirSync(path.join(stagingDir, ".next"), { recursive: true })
cpSync(staticSrc, path.join(stagingDir, ".next", "static"), {
  recursive: true,
  dereference: true,
  force: true,
})
if (existsSync(publicSrc)) {
  cpSync(publicSrc, path.join(stagingDir, "public"), {
    recursive: true,
    dereference: true,
    force: true,
  })
}

// Never ship local .env files inside the standalone bundle.
for (const entry of readdirSync(stagingDir)) {
  if (entry.startsWith(".env")) {
    rmSync(path.join(stagingDir, entry), { force: true })
  }
}

function getMaxRelativePathLength(dir, base = dir) {
  let maxLen = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const childMax = getMaxRelativePathLength(full, base)
      if (childMax > maxLen) maxLen = childMax
    } else {
      const relLen = path.relative(base, full).length
      if (relLen > maxLen) maxLen = relLen
    }
  }
  return maxLen
}

const maxRelLen = getMaxRelativePathLength(stagingDir)
console.log(`Prepared flattened .electron-standalone bundle (max relative path: ${maxRelLen} chars).`)
if (maxRelLen > 180) {
  throw new Error(`Relative path length ${maxRelLen} exceeds 180-char NSIS safety budget.`)
}
