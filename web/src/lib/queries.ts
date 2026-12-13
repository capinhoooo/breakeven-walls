import { queryOptions, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

const MIN = 60_000

export const leaderboardQuery = queryOptions({ queryKey: ['leaderboard'], queryFn: api.leaderboard, staleTime: 5 * MIN })
export const studyQuery = queryOptions({ queryKey: ['study'], queryFn: api.study, staleTime: 10 * MIN })
export const reportQuery = queryOptions({ queryKey: ['report'], queryFn: api.report, staleTime: 10 * MIN })
export const tokenQuery = (mint: string) => queryOptions({ queryKey: ['token', mint], queryFn: () => api.token(mint), staleTime: 5 * MIN })
export const wallsQuery = (mint: string) => queryOptions({ queryKey: ['walls', mint], queryFn: () => api.walls(mint), staleTime: 5 * MIN })
export const ohlcvQuery = (mint: string) => queryOptions({ queryKey: ['ohlcv', mint], queryFn: () => api.ohlcv(mint), staleTime: 5 * MIN })
export const verifyQuery = (id: string) => queryOptions({ queryKey: ['verify', id], queryFn: () => api.verify(id), staleTime: 30 * MIN })
export const holdersChartQuery = (mint: string) =>
  queryOptions({ queryKey: ['holders-chart', mint], queryFn: () => api.holdersChart(mint), staleTime: 30 * MIN, retry: false })
export const launchesQuery = queryOptions({ queryKey: ['launches'], queryFn: () => api.launches(60), staleTime: 20_000, refetchInterval: 30_000 })
export const launchStatsQuery = queryOptions({ queryKey: ['launch-stats'], queryFn: () => api.launchStats(14), staleTime: 5 * MIN })
export const fullWallsQuery = (mint: string) => queryOptions({ queryKey: ['walls-full', mint], queryFn: () => api.fullWalls(mint), staleTime: 5 * MIN })
export const healthQuery = queryOptions({ queryKey: ['health'], queryFn: api.health, staleTime: 5 * MIN, retry: false })

/** The graduates page is only worth linking when the backend streams graduations (needs a paid CoinGecko key). */
export const useGraduatesLive = () => useQuery(healthQuery).data?.launchFeed === 'stream'
