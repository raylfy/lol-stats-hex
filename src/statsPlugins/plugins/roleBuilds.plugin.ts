import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { PluginBlock, RankRow, StatsPluginDefinition } from "../types"
import {
  extractCompletedItems,
  itemNameOf,
  matchHeroRole,
  ROLES_6,
  type HexRole6,
} from "../shared/hexMeta"
import { pct, wrTone } from "../shared/matchUtils"

export const roleBuildsPlugin: StatsPluginDefinition = {
  id: "hex.role-builds",
  title: "6 定位玩法与出装统计",
  description: "战刺/法刺/远程法师/ADC/坦克硬辅/软辅的常用前 3 件成装（含守护者）与胜率最高单件/两件套",
  category: "builds",
  defaultEnabled: true,
  order: 50,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const byRole = new Map<HexRole6, RecentGame[]>()
    for (const r of ROLES_6) byRole.set(r, [])

    for (const g of ctx.games) {
      const r = matchHeroRole(
        g.championId,
        g.itemIds,
        g.magicDamageDealtToChampions || 0,
        g.physicalDamageDealtToChampions || 0,
        ctx.champions,
        ctx.itemMap,
      )
      byRole.get(r)?.push(g)
    }

    const sortedRoles = [...byRole.entries()].sort((a, b) => b[1].length - a[1].length)
    const favRole = sortedRoles[0]?.[0] || "战刺"

    const tabs = sortedRoles
      .filter(([, ms]) => ms.length > 0)
      .map(([role, ms]) => {
        const wins = ms.reduce((s, g) => s + (g.win ? 1 : 0), 0)
        const wr = wins / ms.length

        const itemStats = new Map<number, { g: number; w: number; matches: RecentGame[] }>()
        const pairStats = new Map<
          string,
          { ids: [number, number]; g: number; w: number; matches: RecentGame[] }
        >()

        for (const g of ms) {
          const citems = extractCompletedItems(g.itemIds, ctx.itemMap)
          for (const iid of citems) {
            const st = itemStats.get(iid) || { g: 0, w: 0, matches: [] }
            st.g += 1
            st.w += g.win ? 1 : 0
            st.matches.push(g)
            itemStats.set(iid, st)
          }
          const sorted = [...citems].sort((a, b) => a - b)
          for (let i = 0; i < sorted.length; i += 1) {
            for (let j = i + 1; j < sorted.length; j += 1) {
              const key = `${sorted[i]}_${sorted[j]}`
              const st = pairStats.get(key) || {
                ids: [sorted[i], sorted[j]] as [number, number],
                g: 0,
                w: 0,
                matches: [],
              }
              st.g += 1
              st.w += g.win ? 1 : 0
              st.matches.push(g)
              pairStats.set(key, st)
            }
          }
        }

        const heroFreq = new Map<number, { g: number; w: number; matches: RecentGame[] }>()
        for (const g of ms) {
          const hs = heroFreq.get(g.championId) || { g: 0, w: 0, matches: [] }
          hs.g += 1
          hs.w += g.win ? 1 : 0
          hs.matches.push(g)
          heroFreq.set(g.championId, hs)
        }
        const top3RoleHeroes = [...heroFreq.entries()]
          .sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w)
          .slice(0, 3)

        const top3Items: RankRow[] = [...itemStats.entries()]
          .sort((a, b) => b[1].g - a[1].g || b[1].w - a[1].w)
          .slice(0, 3)
          .map(([iid, st], idx) => {
            const name = itemNameOf(iid, ctx.itemMap) || `装备#${iid}`
            const iwr = st.w / st.g
            return {
              rank: idx + 1,
              itemId: iid,
              title: name,
              subtitle: `出装 ${st.g} 局（${pct(st.g / ms.length, 0)} 出场率）`,
              value: pct(iwr),
              valueSub: "胜率",
              barPct: Math.max(12, Math.round((st.g / ms.length) * 100)),
              tone: wrTone(iwr),
              action: {
                drilldown: {
                  title: `${role} · 出装「${name}」（${st.g} 局）`,
                  matches: st.matches,
                },
              },
            }
          })

        const itemVals = [...itemStats.entries()]
        let singleFloor = 1
        let bestSingle: [number, { g: number; w: number; matches: RecentGame[] }] | null = null
        for (const fl of [8, 5, 3, 2, 1]) {
          const cands = itemVals.filter(([, st]) => st.g >= fl)
          if (cands.length) {
            singleFloor = fl
            cands.sort((a, b) => b[1].w / b[1].g - a[1].w / a[1].g || b[1].g - a[1].g)
            bestSingle = cands[0]
            break
          }
        }

        const pairVals = [...pairStats.values()]
        let pairFloor = 1
        let bestPair: { ids: [number, number]; g: number; w: number; matches: RecentGame[] } | null = null
        for (const fl of [6, 4, 3, 2, 1]) {
          const cands = pairVals.filter((st) => st.g >= fl)
          if (cands.length) {
            pairFloor = fl
            cands.sort((a, b) => b.w / b.g - a.w / a.g || b.g - a.g)
            bestPair = cands[0]
            break
          }
        }

        const pairCards: {
          label: string
          itemIds: number[]
          title: string
          value: string
          sub?: string
          tone?: "green" | "accent" | "red"
          action?: { drilldown: { title: string; matches: RecentGame[] } }
        }[] = []

        if (bestSingle) {
          const [iid, st] = bestSingle
          const nm = itemNameOf(iid, ctx.itemMap) || `装备#${iid}`
          const bwr = st.w / st.g
          pairCards.push({
            label: `胜率最高单件（≥${singleFloor} 局）`,
            itemIds: [iid],
            title: nm,
            value: pct(bwr),
            sub: `${st.w}胜 / ${st.g}局`,
            tone: bwr >= 0.55 ? "green" : bwr <= 0.45 ? "red" : "accent",
            action: {
              drilldown: { title: `${role} 胜率王单件 · ${nm}`, matches: st.matches },
            },
          })
        }

        if (bestPair) {
          const [a, b] = bestPair.ids
          const nm = `${itemNameOf(a, ctx.itemMap) || a} + ${itemNameOf(b, ctx.itemMap) || b}`
          const bwr = bestPair.w / bestPair.g
          pairCards.push({
            label: `胜率最高两件套（≥${pairFloor} 局）`,
            itemIds: [a, b],
            title: nm,
            value: pct(bwr),
            sub: `${bestPair.w}胜 / ${bestPair.g}局`,
            tone: bwr >= 0.55 ? "green" : bwr <= 0.45 ? "red" : "accent",
            action: {
              drilldown: { title: `${role} 胜率王两件套 · ${nm}`, matches: bestPair.matches },
            },
          })
        }

        const blocks: PluginBlock[] = [
          ...(top3RoleHeroes.length
            ? [
                {
                  type: "heroTiles" as const,
                  title: `${role} · 最常用代表英雄`,
                  columns: 3 as const,
                  tiles: top3RoleHeroes.map(([hid, hs]) => {
                    const hnm = championName(ctx.champions, hid)
                    return {
                      championId: hid,
                      title: hnm,
                      value: `${hs.g} 局`,
                      sub: `胜率 ${pct(hs.w / hs.g)}`,
                      tone: wrTone(hs.w / hs.g),
                      action: {
                        drilldown: { title: `${role} · ${hnm}（${hs.g} 局）`, matches: hs.matches },
                      },
                    }
                  }),
                },
              ]
            : []),
          {
            type: "dualColumns",
            left: {
              title: "最爱出的前 3 件成装",
              subtitle: "已过滤鞋子/散件/消耗品，包含海斗守护者系列",
              blocks: [{ type: "rankList", rows: top3Items, emptyText: "暂无成装数据" }],
            },
            right: {
              title: "胜率王单件 & 两件套",
              subtitle: "点击直接翻看对应出装原局",
              blocks: [
                {
                  type: "itemPairGrid",
                  items: pairCards,
                  emptyText: "样本不足，暂无法统计胜率装备",
                },
              ],
            },
          },
        ]

        return {
          key: role,
          label: role,
          count: ms.length,
          summary: `${role} · ${ms.length} 局（占比 ${pct(ms.length / ctx.games.length, 0)}）· 胜率 ${pct(wr)}`,
          blocks,
        }
      })

    return {
      kicker: "玩法与出装 · 含守护者系列",
      headline: `说到底，你还是最偏爱「${favRole}」`,
      subtitle: "AP EZ、AP 女枪与无攻速纯丢子卡莎已归入丢子/远程法师；点击任意装备可查原局",
      blocks: [
        {
          type: "tabs",
          id: "role-builds",
          defaultKey: favRole,
          tabs,
        },
      ],
    }
  },
}
