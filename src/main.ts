import { loadDashboard } from './dashboard.ts'
import { createGitHub } from './github.ts'
import { createApp } from './server.ts'
import { getToken } from './token.ts'

const port = Number(process.env.PORT ?? 4747)
const github = createGitHub(getToken)

// 127.0.0.1 keeps it off the network: only this computer can open it.
createApp(() => loadDashboard(github)).listen(port, '127.0.0.1', () => console.log(`GitHub Dashboard is at http://localhost:${port}`))
