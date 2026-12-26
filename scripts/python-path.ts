import { fileURLToPath } from 'node:url'

export const analyzerDir = fileURLToPath(new URL('../services/analyzer/', import.meta.url))

export const venvPython = fileURLToPath(
  new URL(
    process.platform === 'win32'
      ? '../services/analyzer/.venv/Scripts/python.exe'
      : '../services/analyzer/.venv/bin/python',
    import.meta.url,
  ),
)
