import rawBaseline from "../data/aramhex_baseline.json"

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

const typedBaseline = rawBaseline as unknown as HexBaselineData

export function getHexBaseline(): HexBaselineData {
  return typedBaseline
}

export function getLiveAugmentIdSet(baseline: HexBaselineData = typedBaseline): Set<string> {
  return new Set((baseline.live_augments || []).map((id) => String(id)))
}

export function baselineAugmentName(
  aid: number | string,
  baseline: HexBaselineData = typedBaseline,
): string {
  return baseline.live_augments_meta?.[String(aid)]?.name || ""
}
