import type { GameAssetEntry } from "../../types"

export interface HexBaselineHeroEntry {
  wr: number
  exp: number
  games: number
  strong: string[]
  top3: { aid: string; swr: number; pick: number }[]
  /** augId -> [winRate(0..1), pickRate(0..1), picks] */
  augs: Record<string, [number, number, number]>
}

export interface HexBaselineData {
  source?: string
  license?: string
  patch?: string
  band?: string
  band_label?: string
  band_participations?: number
  snapshot_at?: string
  matches?: number
  live_augments: string[]
  live_augments_meta?: Record<string, { name: string; rarity: string }>
  /** augId -> [winRate(0..1), picks] */
  aug_wr: Record<string, [number, number]>
  heroes: Record<string, HexBaselineHeroEntry>
}

export const EMPTY_HEX_BASELINE: HexBaselineData = {
  live_augments: [],
  live_augments_meta: {},
  aug_wr: {},
  heroes: {},
}

let loadedBaseline: HexBaselineData | null = null
let baselinePromise: Promise<HexBaselineData> | null = null

export function isHexBaselineLoaded(baseline: HexBaselineData): boolean {
  return (baseline.live_augments?.length || 0) > 0 || Object.keys(baseline.heroes || {}).length > 0
}

export function loadHexBaseline(): Promise<HexBaselineData> {
  if (loadedBaseline) return Promise.resolve(loadedBaseline)
  if (!baselinePromise) {
    baselinePromise = import("../data/aramhex_baseline.json")
      .then((mod) => {
        const data = (mod.default || mod) as unknown as HexBaselineData
        loadedBaseline = data
        return data
      })
      .catch(() => {
        baselinePromise = null
        return EMPTY_HEX_BASELINE
      })
  }
  return baselinePromise
}

export function getHexBaseline(): HexBaselineData {
  return loadedBaseline || EMPTY_HEX_BASELINE
}

const liveSetCache = new WeakMap<HexBaselineData, Set<string>>()
const liveNameMapCache = new WeakMap<HexBaselineData, Map<string, number>>()

function normalizeAugmentNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s·•・.。,:：\-_'’"“”()（）【】[\]]+/g, "")
}

export function getLiveAugmentIdSet(baseline: HexBaselineData = getHexBaseline()): Set<string> {
  const cached = liveSetCache.get(baseline)
  if (cached) return cached
  const set = new Set((baseline.live_augments || []).map((id) => String(id)))
  liveSetCache.set(baseline, set)
  return set
}

export function getLiveAugmentNameMap(baseline: HexBaselineData = getHexBaseline()): Map<string, number> {
  const cached = liveNameMapCache.get(baseline)
  if (cached) return cached
  const liveSet = getLiveAugmentIdSet(baseline)
  const map = new Map<string, number>()
  const meta = baseline.live_augments_meta || {}
  for (const [idStr, info] of Object.entries(meta)) {
    if (!liveSet.has(idStr)) continue
    const numId = Number(idStr)
    if (!Number.isFinite(numId) || numId <= 0) continue
    const key = normalizeAugmentNameKey(info?.name || "")
    if (!key) continue
    // 优先保留已有更高版本段 ID（如 1xxx/2xxx）或已有胜率基准的现役 ID
    const prev = map.get(key)
    const hasWr = Boolean(baseline.aug_wr?.[idStr])
    const prevHasWr = prev !== undefined && Boolean(baseline.aug_wr?.[String(prev)])
    if (prev === undefined || (hasWr && !prevHasWr) || (hasWr === prevHasWr && numId > prev)) {
      map.set(key, numId)
    }
  }
  liveNameMapCache.set(baseline, map)
  return map
}

/**
 * 将历史版本旧海克斯 ID（如 30 尤里卡）按规范化中文名归一到现役池 ID（如 1030 尤里卡）。
 * 避免 98 个仅改了 ID 的现役海克斯被误报为绝版，并让基准对照与非酋榜正确累计命中次数。
 */
export function canonicalAugmentId(
  aid: number | string,
  augmentMap?: Record<number, GameAssetEntry>,
  baseline: HexBaselineData = getHexBaseline(),
): number {
  const numId = Number(aid)
  if (!Number.isFinite(numId) || numId <= 0) return 0
  const idStr = String(numId)
  const liveSet = getLiveAugmentIdSet(baseline)
  if (liveSet.has(idStr)) return numId

  const rawName = augmentMap?.[numId]?.name || baseline.live_augments_meta?.[idStr]?.name || ""
  if (!rawName) return numId
  const nameKey = normalizeAugmentNameKey(rawName)
  if (!nameKey) return numId
  return getLiveAugmentNameMap(baseline).get(nameKey) ?? numId
}

export function baselineAugmentName(
  aid: number | string,
  baseline: HexBaselineData = getHexBaseline(),
): string {
  return baseline.live_augments_meta?.[String(aid)]?.name || ""
}
