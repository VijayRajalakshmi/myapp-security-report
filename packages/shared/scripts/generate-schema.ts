import { writeFileSync } from 'node:fs'
import { contractPath, renderContract } from './contract.ts'

writeFileSync(contractPath, renderContract())
console.log(`Wrote ${contractPath}`)
