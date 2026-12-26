/**
 * Creates .env from .env.example with random passwords. If .env exists, only adds settings that are missing from it
 * and never changes what is there.
 */
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const envFile = new URL('.env', root)
const template = readFileSync(new URL('.env.example', root), 'utf8')

const secrets = new Map<string, string>()
const fillSecrets = (text: string) =>
  text.replace(/CHANGE_ME_[A-Z]+/g, (name) => {
    if (!secrets.has(name)) secrets.set(name, randomBytes(32).toString('hex'))
    return secrets.get(name)!
  })

if (!existsSync(envFile)) {
  writeFileSync(envFile, fillSecrets(template), { flag: 'wx', mode: 0o600 })
  console.log('Created .env with random local passwords.')
} else {
  const existing = readFileSync(envFile, 'utf8')
  const nameOf = (line: string) => /^([A-Z_]+)=/.exec(line)?.[1]
  const present = new Set(existing.split(/\r?\n/).map(nameOf))
  const missing = template.split(/\r?\n/).filter((line) => nameOf(line) && !present.has(nameOf(line)))

  // A new password for an existing database would not match it, so those need a person.
  const unsafe = missing.filter((line) => /POSTGRES|REDIS/.test(line))
  if (unsafe.length) {
    console.error(`.env has no ${unsafe.map(nameOf).join(', ')}. Add it by hand; see .env.example.`)
    process.exit(1)
  }
  if (missing.length) {
    appendFileSync(envFile, `\n# Added by env:init\n${fillSecrets(missing.join('\n'))}\n`)
    console.log(`Added to .env: ${missing.map(nameOf).join(', ')}`)
  } else {
    console.log('.env is complete; left unchanged.')
  }
}
