import { expect } from "bun:test"
import { Effect } from "effect"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Shell } from "@opencode/core/shell"
import { Location } from "@opencode/core/location"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { tempLocationLayer } from "./fixture/location"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Shell.node, Location.node]), [Location.node.replace(tempLocationLayer)]),
)
const assembly = fileURLToPath(
  new URL("../src/windows-recycle/bin/Release/netstandard2.0/OpenCode.Windows.RecycleBin.dll", import.meta.url),
)
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`
const setup = Effect.fnUntraced(function* (shell: string) {
  const location = yield* Location.Service
  const shells = yield* Shell.Service
  const run = Effect.fnUntraced(function* (command: string) {
    const started = yield* shells.create({ command, shell, cwd: location.directory })
    const finished = yield* shells.wait(started.id)
    return { exitCode: finished.exit, output: (yield* shells.output(started.id)).output }
  })
  return { run, directory: location.directory }
})

for (const name of ["pwsh", "powershell"]) {
  const shell = process.platform === "win32" ? Bun.which(name) : null
  const windowsTest = shell ? it.live : it.live.skip

  windowsTest(
    `keeps Unicode source, filenames, native pipes and shell output intact [${name}]`,
    () => Effect.gen(function* () {
      const fixture = yield* setup(shell!)
      const text = "报告−…←"
      const file = path.join(fixture.directory, `${text}.txt`)
      const result = yield* fixture.run(`
$text = '${text}'
[IO.File]::WriteAllText(${quote(file)}, $text)
$piped = $text | node -e "process.stdin.pipe(process.stdout)"
if ($piped -cne $text) { throw 'native pipe changed the text' }
[Console]::Error.WriteLine($piped)
Write-Output ([IO.File]::ReadAllText(${quote(file)}))`)
      expect(result.exitCode).toBe(0)
      expect(result.output.trim().split(/\r?\n/)).toEqual([text, text])
      expect(yield* Effect.promise(() => Bun.file(file).text())).toBe(text)
    }),
    { timeout: 20_000 },
  )

  windowsTest(
    `preserves PowerShell's implicit status and explicit exit codes [${name}]`,
    () => Effect.gen(function* () {
      const fixture = yield* setup(shell!)
      expect((yield* fixture.run('node -e "process.exit(7)"')).exitCode).toBe(1)
      expect((yield* fixture.run('node -e "process.exit(7)"; Write-Output recovered')).exitCode).toBe(0)
      expect((yield* fixture.run("return cmd /c exit 7")).exitCode).toBe(1)
      expect((yield* fixture.run("cmd /c exit 3; exit 17")).exitCode).toBe(17)
      const continued = yield* fixture.run("[int]::Parse('bad'); Write-Output later")
      expect(continued.exitCode).toBe(0)
      expect(continued.output).toContain("later")
      const blocks = yield* fixture.run("using namespace System.Text\nparam($word = 'hello')\nend { Write-Output $word }")
      expect(blocks.exitCode).toBe(0)
      expect(blocks.output.trim()).toBe("hello")
    }),
    { timeout: 20_000 },
  )

  windowsTest(
    `recycles through the guarded aliases without locking the helper [${name}]`,
    () =>
      Effect.gen(function* () {
        const fixture = yield* setup(shell!)
        const file = path.join(fixture.directory, "recycle.txt")
        const result = yield* fixture.run(`Set-StrictMode -Version Latest
Set-Content -LiteralPath ${quote(file)} -Value example
Get-Item -LiteralPath ${quote(file)} | Remove-Item -WhatIf
Write-Output ('whatif-kept:' + (Test-Path -LiteralPath ${quote(file)}))
rm -LiteralPath ${quote(file)}
Write-Output ('recycled:' + (-not (Test-Path -LiteralPath ${quote(file)})))
$env:OPENCODE_RECYCLE_TEST = 'value'
Remove-Item Env:OPENCODE_RECYCLE_TEST
Write-Output ('environment-removed:' + (-not (Test-Path Env:OPENCODE_RECYCLE_TEST)))
$stream = [IO.File]::Open(${quote(assembly)}, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
$stream.Dispose()
$type = [OpenCode.Windows.RecycleBin].Assembly.GetType('OpenCode.Windows.FileOperationProgressSink')
$sink = [Activator]::CreateInstance($type, $true)
$hr = $type.GetMethod('PreDeleteItem').Invoke($sink, @([uint32]0, $null))
Write-Output ('unsafe-delete-denied:' + ($hr -lt 0))`)
        expect(result.exitCode).toBe(0)
        for (const text of [
          "whatif-kept:True",
          "recycled:True",
          "environment-removed:True",
          "unsafe-delete-denied:True",
        ])
          expect(result.output).toContain(text)
      }),
    { timeout: 20_000 },
  )

  for (const kind of ["handle", "mapping", "image"] as const) {
    windowsTest(
      `diagnoses a ${kind} blocker and preserves the target [${name}]`,
      () =>
        Effect.gen(function* () {
          const fixture = yield* setup(shell!)
          const target = path.join(fixture.directory, kind === "image" ? "loaded-image" : `${kind}.txt`)
          const file = kind === "image" ? path.join(target, "image.dll") : target
          const initialize =
            kind === "image"
              ? `New-Item -ItemType Directory -Path ${quote(target)} | Out-Null
Copy-Item -LiteralPath ${quote(assembly)} -Destination ${quote(file)}
$assembly = [Reflection.Assembly]::LoadFile(${quote(file)})`
              : `Set-Content -LiteralPath ${quote(file)} -Value locked
$stream = [IO.File]::Open(${quote(file)}, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, ${kind === "handle" ? "[IO.FileShare]::None" : "([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)"})
${
  kind === "mapping"
    ? `$mapping = [IO.MemoryMappedFiles.MemoryMappedFile]::CreateFromFile($stream, [System.Management.Automation.Language.NullString]::Value, 0, [IO.MemoryMappedFiles.MemoryMappedFileAccess]::ReadWrite, [IO.HandleInheritability]::None, $false)
$view = $mapping.CreateViewAccessor()
$stream.Dispose()`
    : ""
}`
          const release =
            kind === "image" ? "" : kind === "mapping" ? "$view.Dispose(); $mapping.Dispose()" : "$stream.Dispose()"
          const result = yield* fixture.run(`${initialize}
try { Remove-Item -LiteralPath ${quote(target)} -Recurse } finally { ${release} }`)
          expect(result.exitCode).not.toBe(0)
          expect(result.output).toContain("Deletion stopped:")
          expect(result.output).toContain("Recheck resolved targets and diagnose the cause before retrying.")
          expect(result.output).toContain(
            "Permanent deletion requires verified targets, a reason that warrants bypassing recycling, and explicit user consent after explaining the exact targets and irreversibility.",
          )
          expect(result.output).toContain("Without consent, suggest manual steps.")
          expect(result.output).toContain(file)
          expect(result.output).toContain(
            kind === "handle"
              ? "open handle denies deletion"
              : kind === "mapping"
                ? "memory-mapped file"
                : "loaded image",
          )
          expect(result.output).toContain("PID ")
          expect(yield* Effect.promise(() => Bun.file(file).exists())).toBe(true)
          const cleaned = yield* fixture.run(`Remove-Item -LiteralPath ${quote(target)} -Recurse`)
          expect(cleaned.exitCode).toBe(0)
        }),
      { timeout: 25_000 },
    )
  }
}
