import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** `incoming` holds uploads that are not checked yet. Accepted files sit in the main folder, named by storage key. */
export async function openStorage(directory: string) {
  const incoming = join(directory, 'incoming')
  await mkdir(incoming, { recursive: true, mode: 0o700 })

  return {
    incoming,
    /** The key comes from the database, never from the client. */
    async accept(incomingPath: string, storageKey: string): Promise<void> {
      const target = join(directory, storageKey)
      const exists = await stat(target).then(
        () => true,
        () => false,
      )
      // An existing file has the same SHA-256, and a running scan may be reading it.
      if (exists) await rm(incomingPath)
      else await rename(incomingPath, target)
    },
    remove: (storageKey: string) => rm(join(directory, storageKey), { force: true }),
    /** Removes uploads left behind by a crash. */
    async clearAbandoned(olderThanMs: number): Promise<number> {
      let removed = 0
      for (const name of await readdir(incoming)) {
        const path = join(incoming, name)
        const info = await stat(path).catch(() => null)
        if (info && Date.now() - info.mtimeMs > olderThanMs) {
          await rm(path, { force: true })
          removed += 1
        }
      }
      return removed
    },
  }
}
export type Storage = Awaited<ReturnType<typeof openStorage>>
