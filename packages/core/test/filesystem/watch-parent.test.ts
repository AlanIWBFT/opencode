import fs from "node:fs/promises"
import path from "node:path"
import { expect, test } from "bun:test"
import { watchParent, unchangedHead } from "../../src/filesystem/watch-parent"
import { tmpdir } from "../fixture/tmpdir"

test("the Windows native watcher closes when its parent disappears", async () => {
  if (process.platform !== "win32") return
  await using root = await tmpdir()
  const parent = path.join(root.path, "config")
  await fs.mkdir(parent)
  const changed = Promise.withResolvers<void>()
  const watcher = watchParent(parent, (file) => { if (file === "HEAD") changed.resolve() })
  const closed = Promise.withResolvers<void>()
  watcher.once("close", closed.resolve)
  try {
    await fs.writeFile(path.join(parent, "HEAD"), "test")
    await changed.promise
    await fs.rm(parent, { recursive: true })
    await closed.promise
  } finally {
    watcher.close()
  }
})

test("a Git HEAD can appear later, switch branches, or switch to reftable", async () => {
  await using root = await tmpdir()
  const git = path.join(root.path, ".git")
  await fs.mkdir(git)
  const target = path.join(git, "HEAD")
  const guard = unchangedHead(target, "win32")!
  expect(guard()).toBe(false)
  await fs.writeFile(target, "ref: refs/heads/main\n")
  expect(guard()).toBe(false)
  expect(guard()).toBe(true)
  await fs.writeFile(target + ".lock", "ref: refs/heads/next\n")
  await fs.rename(target + ".lock", target)
  expect(guard()).toBe(false)
  expect(guard()).toBe(true)
  await fs.writeFile(target, "ref: refs/heads/.invalid\n")
  expect(guard()).toBe(false)
  expect(guard()).toBe(false)
  expect(unchangedHead(target, "linux")).toBeUndefined()
  expect(unchangedHead(path.join(root.path, "docs", "HEAD"), "win32")).toBeUndefined()
})
