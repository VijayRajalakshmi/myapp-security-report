import { open as openFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { open as openZip, type Options, type ZipFile } from 'yauzl'
import { HttpProblem } from '../http/problem.ts'

const LIMITS = {
  entries: 100_000,
  totalBytes: 4 * 1024 ** 3,
  /** Real apps expand a few times at most. Small files may exceed the ratio harmlessly. */
  ratio: 100,
  ratioAppliesAbove: 100 * 1024 ** 2,
}
const ZIP_START = Buffer.from([0x50, 0x4b, 0x03, 0x04])
const MANIFEST = 'AndroidManifest.xml'

const openArchive = promisify<string, Options, ZipFile>(openZip)
const invalid = (detail: string) => new HttpProblem('invalid_apk', detail)

/**
 * Checks that a file is plausibly an APK by reading the archive's table of contents. Nothing is decompressed here:
 * that only happens inside the analysis sandbox.
 */
export async function inspectApk(path: string, sizeBytes: number, limits = LIMITS): Promise<void> {
  const file = await openFile(path)
  try {
    const start = Buffer.alloc(ZIP_START.length)
    await file.read(start, 0, start.length, 0)
    // Data in front of the archive is a known way to hide code from signature checks.
    if (!start.equals(ZIP_START)) throw invalid('The file is not a ZIP archive')
  } finally {
    await file.close()
  }

  let archive: ZipFile
  try {
    archive = await openArchive(path, { lazyEntries: true, autoClose: false, strictFileNames: true })
  } catch {
    throw invalid('The archive is damaged')
  }
  try {
    if (archive.entryCount > limits.entries) throw invalid('The archive has too many files')
    let total = 0
    let manifests = 0
    // yauzl rejects names that are absolute or contain "..".
    for await (const entry of archive.eachEntry()) {
      total += entry.uncompressedSize
      if (total > limits.totalBytes || (total > limits.ratioAppliesAbove && total > sizeBytes * limits.ratio)) {
        throw invalid('The archive expands to an unreasonable size')
      }
      if (entry.fileName === MANIFEST) manifests += 1
    }
    if (manifests === 0) throw invalid('It has no AndroidManifest.xml')
    if (manifests > 1) throw invalid('It has more than one AndroidManifest.xml')
  } catch (error) {
    if (error instanceof HttpProblem) throw error
    throw invalid('The archive is damaged or has unsafe file names')
  } finally {
    archive.close()
  }
}
