import { describe, expect, it } from 'vitest'
import { AUTHORIZATION_STATEMENT, NetworkHostSchema, UploadAuthorizationSchema } from '../src/index.ts'

const authorization = {
  basis: 'owner',
  statementVersion: AUTHORIZATION_STATEMENT.version,
  dynamicAllowed: false,
  allowedNetworkHosts: [],
}

describe('upload authorization', () => {
  it('needs a reference only when permission came from someone else', () => {
    const written = { ...authorization, basis: 'written_authorization' }
    expect(UploadAuthorizationSchema.safeParse(authorization).success).toBe(true)
    expect(UploadAuthorizationSchema.safeParse(written).success).toBe(false)
    expect(UploadAuthorizationSchema.safeParse({ ...written, reference: '  ' }).success).toBe(false)
    expect(UploadAuthorizationSchema.safeParse({ ...written, reference: 'Contract 12' }).success).toBe(true)
  })
})

describe('network hosts', () => {
  it.each(['api.example.com', 'example.co.uk', 'a-b.example.com'])('accepts %s', (host) => {
    expect(NetworkHostSchema.safeParse(host).success).toBe(true)
  })

  it.each(['localhost', '127.0.0.1', '169.254.169.254', '*.example.com', 'example.com:80', 'https://example.com', '[::1]'])(
    'rejects %s',
    (host) => {
      expect(NetworkHostSchema.safeParse(host).success).toBe(false)
    },
  )
})
