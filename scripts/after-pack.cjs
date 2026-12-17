const { cpSync, existsSync, rmSync } = require("node:fs")
const path = require("node:path")

exports.default = async function afterPack(context) {
  const srcNodeModules = path.join(context.packager.projectDir, ".electron-standalone", "node_modules")
  const destNodeModules = path.join(context.appOutDir, "resources", "standalone", "node_modules")
  if (!existsSync(srcNodeModules)) {
    throw new Error(`Missing ${srcNodeModules}`)
  }
  rmSync(destNodeModules, { recursive: true, force: true })
  cpSync(srcNodeModules, destNodeModules, {
    recursive: true,
    dereference: true,
    force: true,
  })
  console.log(`Copied standalone node_modules to ${destNodeModules}`)
}
