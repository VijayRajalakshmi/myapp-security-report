import { spawn } from 'node:child_process'
import { type AnalyzerRequest, type AnalyzerResult, AnalyzerResultSchema } from '@apk-analyzer/shared'

export type AnalyzerRunner = (request: AnalyzerRequest) => Promise<AnalyzerResult>

const MAX_OUTPUT_BYTES = 32 * 1024 * 1024
const MAX_ERROR_CHARS = 4_000

/** Only what Python needs to start. The analyzer must never see database or Redis credentials. */
function minimalEnv(): NodeJS.ProcessEnv {
  const names = ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'LANG']
  return {
    ...Object.fromEntries(names.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))),
    PYTHONUTF8: '1',
  }
}

/**
 * Runs the analyzer as a plain local process. DEVELOPMENT ONLY: this limits time, output and environment
 * but does not isolate anything. Phase 4 adds a container runner with the same signature.
 */
export function createLocalRunner(options: {
  command: string
  args?: string[]
  timeoutMs: number
}): AnalyzerRunner {
  const { command, args = ['-m', 'apk_analyzer'], timeoutMs } = options

  return (request) =>
    new Promise((resolve, reject) => {
      const child = spawn(command, args, { env: minimalEnv(), windowsHide: true })
      const output: Buffer[] = []
      let outputBytes = 0
      let errorText = ''
      let stopReason: string | undefined

      const stop = (reason: string) => {
        stopReason ??= reason
        child.kill('SIGKILL')
      }
      const timer = setTimeout(() => stop(`Analyzer timed out after ${timeoutMs} ms`), timeoutMs)

      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length
        if (outputBytes > MAX_OUTPUT_BYTES) stop('Analyzer produced too much output')
        else output.push(chunk)
      })
      child.stderr.on('data', (chunk: Buffer) => {
        errorText = (errorText + chunk.toString()).slice(-MAX_ERROR_CHARS)
      })
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(new Error(`Analyzer could not start: ${error.message}`))
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (stopReason) return reject(new Error(stopReason))
        if (code !== 0) return reject(new Error(`Analyzer exited with code ${code}: ${errorText}`))
        try {
          const result = AnalyzerResultSchema.parse(JSON.parse(Buffer.concat(output).toString('utf8')))
          if (result.scanId !== request.scanId || result.stage !== request.stage) {
            throw new Error('it belongs to a different job')
          }
          resolve(result)
        } catch (error) {
          reject(new Error('Analyzer returned an invalid result', { cause: error }))
        }
      })

      // The process may exit before reading its input; the close handler reports that.
      child.stdin.on('error', () => {})
      child.stdin.end(JSON.stringify(request))
    })
}
