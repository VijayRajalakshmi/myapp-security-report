/** Browsers have no secure storage, so the preview forgets the session on reload. */
let stored: string | null = null

export const tokenStore = {
  read: () => Promise.resolve(stored),
  write: (value: string) => {
    stored = value
    return Promise.resolve()
  },
  clear: () => {
    stored = null
    return Promise.resolve()
  },
}
