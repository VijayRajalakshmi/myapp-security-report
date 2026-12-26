/** Creates services/analyzer/.venv and installs the analyzer with its development tools. */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { analyzerDir, venvPython } from './python-path.ts'

const run = (command: string, args: string[]) =>
  execFileSync(command, args, { cwd: analyzerDir, stdio: 'inherit' })

if (!existsSync(venvPython)) {
  run(process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3'), ['-m', 'venv', '.venv'])
}
run(venvPython, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-e', '.[dev]'])
console.log('Analyzer environment ready.')
