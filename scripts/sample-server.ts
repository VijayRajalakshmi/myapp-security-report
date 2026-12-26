/**
 * Serves INVENTED DATA so the app's screens can be looked at before the real API exists. It analyzes nothing, and
 * binds to this computer only. Start it with `npm run preview:server`, then point the app's server address at it.
 */
import { createServer } from 'node:http'
import {
  cleanScan,
  runningScan,
  sampleFindings,
  sampleMeta,
  sampleReports,
  sampleScans,
  sampleSession,
  sampleUpload,
  sampleUser,
  partialScan,
} from '@apk-analyzer/shared/test-samples'

const PORT = 4099

function answer(method: string, path: string): unknown {
  if (method === 'POST') return {
      // Accepts any email and password.
      '/v1/auth/login': sampleSession,
      '/v1/auth/refresh': sampleSession,
      '/v1/auth/change-password': sampleSession,
      '/v1/apks': sampleUpload,
      '/v1/scans': runningScan,
    }[path]
  if (path === '/v1/meta') return sampleMeta
  if (path === '/v1/users/me') return sampleUser
  if (path === '/v1/scans') return { items: sampleScans, nextCursor: null }
  if (/^\/v1\/reports\/[^/]+\/file$/.test(path)) return { notice: 'INVENTED SAMPLE, not a scan report' }

  const [, id, part] = /^\/v1\/scans\/([^/]+)(?:\/(findings|reports))?$/.exec(path) ?? []
  const scan = sampleScans.find((item) => item.id === id)
  if (!scan) return undefined
  if (part === 'findings') return { items: scan === partialScan ? sampleFindings : [] }
  if (part === 'reports') return { items: scan === partialScan || scan === cleanScan ? sampleReports : [] }
  return scan
}

createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  // Read and drop any uploaded bytes.
  req.resume()
  req.on('end', () => {
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    if (path === '/v1/auth/logout') return res.writeHead(204).end()
    const body = answer(req.method ?? 'GET', path)
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body ?? { title: 'Not found', status: 404 }))
  })
}).listen(PORT, '127.0.0.1', () => {
  console.log(`SAMPLE DATA server on http://localhost:${PORT} - nothing it returns is a real scan.`)
})
