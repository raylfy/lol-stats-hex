import type { RecentGame } from "../../types"
import type { HistogramBar, StatsPluginDefinition } from "../types"
import { canonicalItemId, PEN_ITEMS_8 } from "../shared/hexMeta"
import { pct, wrTone } from "../shared/matchUtils"

const SNOWBALL_SPELL_ID = 32

export const habitsAndPenPlugin: StatsPluginDefinition = {
  id: "hex.habits-and-pen",
  title: "海斗习惯",
  description: "带不带雪球胜率对比 + 大穿/重伤穿甲/界弓/巨蛇之牙/大法穿/蜕生/放血者/黑切/深渊面具 竖直直方图",
  category: "builds",
  defaultEnabled: true,
  order: 80,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const sbOn: RecentGame[] = []
    const sbOff: RecentGame[] = []
    for (const g of ctx.games) {
      if (g.spell1Id === SNOWBALL_SPELL_ID || g.spell2Id === SNOWBALL_SPELL_ID) {
        sbOn.push(g)
      } else {
        sbOff.push(g)
      }
    }
    const sbOnW = sbOn.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const sbOffW = sbOff.reduce((s, g) => s + (g.win ? 1 : 0), 0)

    const penBars: HistogramBar[] = PEN_ITEMS_8.map((meta) => {
      const ms = ctx.games.filter((g) =>
        (g.itemIds || []).slice(0, 6).some((id) => canonicalItemId(id) === meta.id),
      )
      const wins = ms.reduce((s, g) => s + (g.win ? 1 : 0), 0)
      const wr = ms.length ? wins / ms.length : 0
      return {
        key: String(meta.id),
        label: meta.label,
        value: wr,
        heightPct: ms.length ? Math.max(8, Math.round(wr * 100)) : 4,
        displayValue: ms.length ? pct(wr, 0) : "—",
        subLabel: `${ms.length}局`,
        itemId: meta.id,
        tone: ms.length ? wrTone(wr) : "default",
        action: ms.length
          ? {
              drilldown: {
                title: `出「${meta.full}」的对局（${ms.length} 局 · 胜率 ${pct(wr)}）`,
                matches: ms,
              },
            }
          : undefined,
      }
    })

    return {
      kicker: "海斗习惯",
      headline: "带不带雪球，以及出穿透 / 破盾装到底香不香",
      subtitle: "点击雪球卡片或任意装备柱子，直接查对应对局记录",
      blocks: [
        {
          type: "metrics",
          columns: 2,
          items: [
            {
              label: "带雪球（就爱飞进去干）",
              value: sbOn.length ? pct(sbOnW / sbOn.length) : "—",
              sub: `${sbOn.length} 局（占 ${pct(sbOn.length / ctx.games.length, 0)}）· 赢 ${sbOnW} 局`,
              spellId: SNOWBALL_SPELL_ID,
              tone: sbOn.length ? wrTone(sbOnW / sbOn.length) : "default",
              action: sbOn.length
                ? { drilldown: { title: "带雪球的对局", matches: sbOn } }
                : undefined,
            },
            {
              label: "不带雪球（稳健拉扯流）",
              value: sbOff.length ? pct(sbOffW / sbOff.length) : "—",
              sub: `${sbOff.length} 局（占 ${pct(sbOff.length / ctx.games.length, 0)}）· 赢 ${sbOffW} 局`,
              tone: sbOff.length ? wrTone(sbOffW / sbOff.length) : "default",
              action: sbOff.length
                ? { drilldown: { title: "不带雪球的对局", matches: sbOff } }
                : undefined,
            },
          ],
        },
        {
          type: "histogram",
          title: "9 件核心穿透 / 破盾 / 减抗装备胜率直方图",
          subtitle: "横坐标：装备 · 纵坐标：胜率（虚线为 50% 胜率线）",
          referenceLinePct: 50,
          referenceLabel: "50% 胜率线",
          bars: penBars,
        },
      ],
    }
  },
}
