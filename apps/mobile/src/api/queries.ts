import { isTerminal } from '@apk-analyzer/shared'
import { QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useApi } from '../auth/AuthProvider'
import { useSettings } from '../settings/SettingsProvider'
import { ApiError } from './client'

const RETRYABLE = ['network', 'server']
const POLL_MS = 5_000

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        retry: (count, error) => count < 2 && error instanceof ApiError && RETRYABLE.includes(error.kind),
      },
    },
  })

// The server address is part of every key, so data from one server is never shown for another.

export function useMeta() {
  const { publicApi } = useSettings()
  return useQuery({ queryKey: [publicApi.baseUrl, 'meta'], queryFn: publicApi.meta })
}

export function useScans() {
  const api = useApi()
  return useInfiniteQuery({
    queryKey: [api.baseUrl, 'scans'],
    queryFn: ({ pageParam }) => api.scans(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: ({ state }) =>
      state.data?.pages.some((page) => page.items.some((scan) => !isTerminal(scan.status))) && POLL_MS,
  })
}

export function useScan(id: string) {
  const api = useApi()
  return useQuery({
    queryKey: [api.baseUrl, 'scan', id],
    queryFn: () => api.scan(id),
    refetchInterval: ({ state }) => (state.data && !isTerminal(state.data.status) ? POLL_MS : false),
  })
}

export function useFindings(id: string) {
  const api = useApi()
  return useQuery({ queryKey: [api.baseUrl, 'findings', id], queryFn: () => api.findings(id) })
}

export function useReports(id: string) {
  const api = useApi()
  return useQuery({ queryKey: [api.baseUrl, 'reports', id], queryFn: () => api.reports(id) })
}
