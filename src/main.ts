import type { AddressInfo } from 'node:net'
import { loadDashboard } from './dashboard.ts'
import { createGitHub } from './github.ts'
import { createApp } from './server.ts'
import { getToken } from './token.ts'

const github = createGitHub(getToken)
const server = createApp(() => loadDashboard(github))

// 127.0.0.1 keeps it off the network: only this computer can open it.
server.listen(Number(process.env.PORT ?? 4747), '127.0.0.1', () => {
  // The Mac app reads the address from this line.
  console.log(`Runboard is at http://localhost:${(server.address() as AddressInfo).port}`)
})

// The Mac app holds this end open. It closes even if the app crashes, so no server is left behind.
if (process.argv.includes('--exit-with-parent')) process.stdin.on('end', () => process.exit()).resume()
