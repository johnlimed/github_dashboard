import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('prints the address it really uses, and stops when the app that started it goes away', { timeout: 10_000 }, async (t) => {
  const main = fileURLToPath(new URL('../src/main.ts', import.meta.url))
  const child = spawn(process.execPath, [main, '--exit-with-parent'], { env: { ...process.env, PORT: '0' }, stdio: ['pipe', 'pipe', 'inherit'] })
  t.after(() => child.kill())
  const [line] = await once(child.stdout, 'data')
  const address = /http:\/\/localhost:\d+/.exec(String(line))?.[0]
  assert.ok(address)
  assert.equal((await fetch(address)).status, 200)
  const exited = once(child, 'exit')
  child.stdin.end()
  assert.deepEqual(await exited, [0, null])
})
