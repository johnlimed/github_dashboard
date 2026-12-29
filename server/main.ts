import { readFile } from 'node:fs/promises'
import { githubGet } from './api.ts'
import { createApp } from './app.ts'
import { createAuth } from './auth.ts'
import { computerToken, fileStore } from './login.ts'

const { clientId, slug } = JSON.parse(await readFile(new URL('../github-app.json', import.meta.url), 'utf8')) as Record<string, string>
const port = Number(process.env.PORT ?? 4747)
const server = createApp({
  auth: createAuth({ clientId: clientId ?? '', store: fileStore(), computerToken }),
  installUrl: `https://github.com/apps/${slug}/installations/new`,
  get: githubGet,
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`Something is already running at http://localhost:${port}, perhaps an earlier Runboard. Stop it, or choose another port: PORT=4748 npm start`)
  process.exit(1)
})
// 127.0.0.1 keeps it off the network: only this computer can open it.
server.listen(port, '127.0.0.1', () => console.log(`Runboard is at http://localhost:${port}`))
