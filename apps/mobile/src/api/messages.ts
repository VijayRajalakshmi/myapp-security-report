import { ApiError, type ApiErrorKind } from './client'

type Message = { title: string; body: string; canRetry: boolean }

const MESSAGES: Record<ApiErrorKind, Message> = {
  network: {
    title: 'Can’t reach the server',
    body: 'Check your connection, and the server address in Settings.',
    canRetry: true,
  },
  not_implemented: { title: 'Not available yet', body: 'The server does not support this yet.', canRetry: false },
  signed_out: { title: 'You’re signed out', body: 'Sign in to see this.', canRetry: false },
  forbidden: { title: 'No access', body: 'Your role does not allow this. Ask an administrator.', canRetry: false },
  not_found: { title: 'Not found', body: 'It may have been deleted, or it belongs to someone else.', canRetry: false },
  too_large: { title: 'File too large', body: 'The server did not accept a file of this size.', canRetry: false },
  rate_limited: { title: 'Too many requests', body: 'Wait a minute, then try again.', canRetry: true },
  rejected: {
    title: 'The server did not accept this',
    body: 'Check what you entered, then try again.',
    canRetry: true,
  },
  server: { title: 'The server had a problem', body: 'Try again in a moment.', canRetry: true },
  unexpected_answer: {
    title: 'Unexpected answer from the server',
    body: 'The app and server versions may not match, or the address in Settings is not this service.',
    canRetry: true,
  },
}

export function describeError(error: unknown): Message {
  if (!(error instanceof ApiError)) {
    return { title: 'Something went wrong', body: 'Try again in a moment.', canRetry: true }
  }
  const message = MESSAGES[error.kind]
  if (error.code === 'invalid_apk') {
    return { title: 'This is not a valid APK', body: `${error.detail ?? 'Choose a different file'}.`, canRetry: false }
  }
  // The server's own explanation is more precise than the general one.
  if (error.kind === 'rejected' && error.detail) return { ...message, body: `${error.detail}.` }
  if (error.code === 'too_many_scans') {
    return { title: 'Too many scans in progress', body: 'Wait for one to finish, then try again.', canRetry: true }
  }
  if (error.kind === 'not_implemented' && error.phase) {
    return { ...message, body: `This is being built in Phase ${error.phase} of the project.` }
  }
  return message
}
