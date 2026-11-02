import { readFileSync, statSync, watch } from "node:fs"
import path from "node:path"

export function watchParent(directory: string, publish: (file: string | null) => void) {
  const subscription = watch(directory, { recursive: false }, (_event, file) => {
    if (process.platform === "win32" && file && path.win32.isAbsolute(file)) return subscription.close()
    publish(file)
  })
  return subscription
}

export function unchangedHead(target: string, platform = process.platform) {
  if (platform !== "win32" || path.basename(target) !== "HEAD" || !path.dirname(target).split(path.sep).includes(".git")) return
  let known: string | undefined
  return () => {
    try {
      const stat = statSync(target, { bigint: true })
      const version = `${stat.ino}:${stat.size}:${stat.mtimeNs}`
      if (known === version) return true
      known = readFileSync(target, "utf8").includes("refs/heads/.invalid") ? undefined : version
    } catch {
      known = undefined
    }
    return false
  }
}
