import type { RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import { baselineAugmentName, canonicalAugmentId, isHexBaselineLoaded } from "../shared/baseline"
import { pct, wrTone } from "../shared/matchUtils"

export const augmentVsBaselinePlugin: StatsPluginDefinition = {
  id: "hex.augment-vs-baseline",
  title: "海克斯偏好与胜率对照",
  description: "最常拿的 8 个海克斯 + 与前 5% 分段大盘胜率对比（高于/低于各 Top 5）",
  category: "hex",
  defaultEnabled: true,
  order: 100,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const byAug = new Map<number, { aid: number; g: number; w: number; matches: RecentGame[] }>()
    for (const g of ctx.games) {
      const seenInGame = new Set<number>()
      for (const rawAid of g.augmentIds || []) {
        const aid = canonicalAugmentId(rawAid, ctx.augmentMap, ctx.baseline)
        if (!aid || seenInGame.has(aid)) continue
        seenInGame.add(aid)
        const st = byAug.get(aid) || { aid, g: 0, w: 0, matches: [] }
        st.g += 1
        st.w += g.win ? 1 : 0
        st.matches.push(g)
        byAug.set(aid, st)
      }
    }

    const all = [...byAug.values()]
    const topPicked: RankRow[] = [...all]
      .sort((a, b) => b.g - a.g || b.w - a.w)
      .slice(0, 8)
      .map((st, idx) => {
        const nm =
          ctx.augmentMap[st.aid]?.name ||
          baselineAugmentName(st.aid, ctx.baseline) ||
          `海克斯#${st.aid}`
        const wr = st.w / st.g
        return {
          rank: idx + 1,
          augmentId: st.aid,
          title: nm,
          subtitle: `拿过 ${st.g} 次 · 赢 ${st.w} 局`,
          value: pct(wr),
          valueSub: "实战胜率",
          tone: wrTone(wr),
          action: {
            drilldown: { title: `海克斯「${nm}」对局记录`, matches: st.matches },
          },
        }
      })

    const augBl = ctx.baseline.aug_wr || {}
    const withSite = all
      .map((st) => {
        const entry = augBl[String(st.aid)]
        if (!entry) return null
        const siteWr = entry[0]
        const myWr = st.w / st.g
        return { ...st, myWr, siteWr, diff: myWr - siteWr }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)

    let floor = 2
    let pool = withSite
    for (const fl of [8, 5, 3, 2]) {
      const cands = withSite.filter((x) => x.g >= fl)
      if (cands.length >= 10 || fl === 2) {
        floor = fl
        pool = cands
        break
      }
    }

    const toCmpRow = (
      st: (typeof withSite)[number],
      idx: number,
      positive: boolean,
    ): RankRow => {
      const nm =
        ctx.augmentMap[st.aid]?.name ||
        baselineAugmentName(st.aid, ctx.baseline) ||
        `海克斯#${st.aid}`
      const sign = st.diff >= 0 ? "+" : ""
      return {
        rank: idx + 1,
        augmentId: st.aid,
        title: nm,
        subtitle: `你 ${pct(st.myWr)} (${st.g}次) vs 前5% ${pct(st.siteWr)}`,
        value: `${sign}${(st.diff * 100).toFixed(1)}%`,
        valueSub: positive ? "高于大盘" : "低于大盘",
        tone: positive ? "green" : "red",
        action: {
          drilldown: {
            title: `${nm}（你 ${pct(st.myWr)} vs 前5% ${pct(st.siteWr)}）`,
            matches: st.matches,
          },
        },
      }
    }

    const above = pool
      .filter((x) => x.diff > 0.001)
      .sort((a, b) => b.diff - a.diff || b.g - a.g)
      .slice(0, 5)
      .map((x, idx) => toCmpRow(x, idx, true))

    const below = pool
      .filter((x) => x.diff < -0.001)
      .sort((a, b) => a.diff - b.diff || b.g - a.g)
      .slice(0, 5)
      .map((x, idx) => toCmpRow(x, idx, false))

    const baselineReady = isHexBaselineLoaded(ctx.baseline)
    const emptyCmpText = baselineReady ? "样本不足" : "正在加载大盘基准…"
    const bl = ctx.baseline
    return {
      kicker: `海克斯统计 · 对照 ${bl.patch || "16.24"} ${bl.band_label || "前5%分段"}`,
      headline: "哪些海克斯在你手里超常发挥，哪些水土不服",
      subtitle: `直接拿你每个海克斯的胜率与前 5% 分段大盘掰手腕（门槛 ≥${floor} 次）`,
      blocks: [
        {
          type: "dualColumns",
          left: {
            title: "比前 5% 大盘高最多 Top 5",
            subtitle: "真·版本答案",
            tone: "green",
            blocks: [{ type: "rankList", rows: above, emptyText: emptyCmpText }],
          },
          right: {
            title: "比前 5% 大盘低最多 Top 5",
            subtitle: "下次别盲选啦",
            tone: "red",
            blocks: [{ type: "rankList", rows: below, emptyText: emptyCmpText }],
          },
        },
        {
          type: "rankList",
          title: "你最爱抓的 8 个海克斯",
          rows: topPicked,
          emptyText: "暂无海克斯数据",
        },
      ],
    }
  },
}
