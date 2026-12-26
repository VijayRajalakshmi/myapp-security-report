import { createHash } from 'node:crypto'
import type { RequestHandler } from 'express'

const STYLE = `
body { font: 18px/1.5 system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1.25rem; color: #16212b }
a { display: block; padding: 1rem; border-radius: 10px; background: #0f6671; color: #fff; text-align: center;
  font-weight: 600; text-decoration: none }
@media (prefers-color-scheme: dark) { body { background: #10161d; color: #e8edf2 } }`
// The code is after the #, which browsers never send, so it stays out of server and proxy logs.
const SCRIPT = `
const code = location.hash.slice(1)
if (/^[\\w-]{20,64}$/.test(code)) {
  const link = document.getElementById('open')
  link.href = 'apkanalyzer://connect?server=' + encodeURIComponent(location.origin) + '&code=' + code
  link.hidden = false
} else document.getElementById('text').textContent = 'This link is incomplete. Scan the QR code again.'`
const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect your phone</title>
<style>${STYLE}</style></head><body><h1>Connect your phone</h1>
<p id="text">Your phone can reach the server. Tap the button to open the app and connect it.</p>
<a id="open" hidden>Open the app</a>
<p>Nothing happens? Install APK Analyzer on this phone first.</p>
<script>${SCRIPT}</script></body></html>`

/** What a phone's camera opens after scanning the QR code from `npm run connect`. */
export const connectPage: RequestHandler = (_req, res) => {
  res.set({
    'Content-Security-Policy': `default-src 'none'; style-src ${hash(STYLE)}; script-src ${hash(SCRIPT)}; base-uri 'none'; frame-ancestors 'none'`,
    'Cache-Control': 'no-store',
  })
  res.type('html').send(PAGE)
}
