import { championName } from "../../utils"
import { analyzePlayerRole } from "../../roleClassifier"
import { HERO_ROLE_OPTIONS, normalizePlayerRoleToCategory } from "../../heroRoleOverrides"
import type { StatsPluginDefinition } from "../types"
import {
  classifyHexVersion,
  HEX_VERSION_META,
  HEX_VERSION_ORDER,
} from "../shared/hexMeta"
import { dmgConversionOf, pct, wrTone } from "../shared/matchUtils"

export const versionOverviewPlugin: StatsPluginDefinition = {
  id: "hex.version-overview",
  title: "版本足迹与总览",
  description: "区分海斗 1.0 / 2.0 / 3.0 / 4.0 版本数据并一键切换全局筛选",
  category: "overview",
  defaultEnabled: true,
  order: 10,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.allGames.length) return null

    const byVersion = HEX_VERSION_ORDER.map((code) => {
      const ms = ctx.allGames.filter((g) => classifyHexVersion(g.gameCreation) === code)
      const wins = ms.reduce((s, g) => s + (g.win ? 1 : 0), 0)
      const wr = ms.length ? wins / ms.length : 0
      const meta = HEX_VERSION_META[code]
      const heroCount: Record<number, number> = {}
      for (const g of ms) heroCount[g.championId] = (heroCount[g.championId] || 0) + 1
      const topHeroId = Number(
        Object.entries(heroCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 0,
      )
      return {
        label: `${meta.label} · ${meta.theme}`,
        value: ms.length ? `${ms.length} 局 · ${pct(wr)}` : "0 局",
        sub: topHeroId
          ? `最常用 ${championName(ctx.champions, topHeroId)} · ${meta.startDate} ~ ${meta.endDate}`
          : `${meta.startDate} ~ ${meta.endDate}`,
        championId: topHeroId || undefined,
        tone: ms.length ? wrTone(wr) : ("default" as const),
        badge: ctx.versionFilter === code ? "当前查看" : undefined,
        active: ctx.versionFilter === code,
        action: { setVersion: code },
      }
    })

    const cur = ctx.games
    const curWins = cur.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const curWr = cur.length ? curWins / cur.length : 0
    const curHours = (cur.reduce((s, g) => s + g.gameDuration, 0) / 3600).toFixed(1)
    const kSum = cur.reduce((s, g) => s + g.kills, 0)
    const dSum = cur.reduce((s, g) => s + g.deaths, 0)
    const aSum = cur.reduce((s, g) => s + g.assists, 0)
    const kda = (kSum + aSum) / Math.max(1, dSum)

    const allRoleLabels = HERO_ROLE_OPTIONS.map((o) => o.label)
    const selectedRoleSet = new Set(
      ctx.avgConversionRoles.length ? ctx.avgConversionRoles : allRoleLabels,
    )
    const isAllRolesSelected = selectedRoleSet.size >= allRoleLabels.length
    const tvGames = isAllRolesSelected
      ? cur
      : cur.filter((g) => {
          const analysis = analyzePlayerRole(g, {
            champions: ctx.champions,
            items: ctx.itemMap,
          })
          return selectedRoleSet.has(
            normalizePlayerRoleToCategory(analysis.role, analysis.label),
          )
        })
    const tvs = tvGames
      .map(dmgConversionOf)
      .filter((v): v is number => v !== null && v > 0)
    const avgTv = tvs.length ? tvs.reduce((s, v) => s + v, 0) / tvs.length : 0

    const quadras = cur.filter((g) => (g.quadraKills || 0) > 0)
    const pentas = cur.filter((g) => (g.pentaKills || 0) > 0)
    const qTotal = cur.reduce((s, g) => s + (g.quadraKills || 0), 0)
    const pTotal = cur.reduce((s, g) => s + (g.pentaKills || 0), 0)

    const allWins = ctx.allGames.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const allWr = ctx.allGames.length ? allWins / ctx.allGames.length : 0
    const overallHeroCount: Record<number, number> = {}
    for (const g of ctx.allGames) {
      overallHeroCount[g.championId] = (overallHeroCount[g.championId] || 0) + 1
    }
    const overallTopHero = Number(
      Object.entries(overallHeroCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 0,
    )

    return {
      kicker: "版本足迹 · 全局前置筛选",
      headline: `从海斗 1.0 一路干到 4.0，当前共 ${cur.length.toLocaleString()} 局`,
      subtitle: "点击下方任意版本卡片可立即切换所有插件的统计口径（已自动过滤重开与挂机早投局）",
      blocks: [
        {
          type: "metrics",
          columns: 5,
          items: [
            {
              label: "全部版本总计",
              value: `${ctx.allGames.length} 局 · ${pct(allWr)}`,
              sub: `赢 ${allWins} 局 · 点击切回全量`,
              championId: overallTopHero || undefined,
              tone: wrTone(allWr),
              badge: ctx.versionFilter === "all" ? "当前查看" : undefined,
              active: ctx.versionFilter === "all",
              action: { setVersion: "all" },
            },
            ...byVersion,
          ],
        },
        {
          type: "metrics",
          columns: 4,
          items: [
            {
              label: "当前范围胜率",
              value: cur.length ? pct(curWr) : "—",
              sub: `赢 ${curWins} 负 ${cur.length - curWins} · 泡了 ${curHours} 小时`,
              tone: wrTone(curWr),
            },
            {
              label: "场均 KDA",
              value: kda.toFixed(2),
              sub: `${(kSum / Math.max(1, cur.length)).toFixed(1)} / ${(dSum / Math.max(1, cur.length)).toFixed(1)} / ${(aSum / Math.max(1, cur.length)).toFixed(1)}`,
            },
            {
              label: "平均伤转（点选定位）",
              value: avgTv ? pct(avgTv, 0) : "—",
              sub: isAllRolesSelected
                ? `全部定位 ${tvs.length} 局 · 伤害占比 / 经济占比`
                : `已选 ${[...selectedRoleSet].join("、")}（${tvs.length} 局）`,
              tone: "blue",
              badge: isAllRolesSelected ? "全部定位 ▾" : `${selectedRoleSet.size} 定位 ▾`,
              roleFilterMenu: true,
            },
            {
              label: "四杀 / 五杀（点看高光）",
              value: `${qTotal} / ${pTotal}`,
              sub: pentas.length
                ? "点击查看五杀名场面"
                : quadras.length
                  ? "点击查看四杀名场面"
                  : "下次团战把五杀收了",
              championId: (pentas[0] || quadras[0])?.championId,
              tone: "purple",
              action: pentas.length
                ? {
                    drilldown: {
                      title: `五杀名场面（共 ${pTotal} 次）`,
                      matches: pentas,
                    },
                  }
                : quadras.length
                  ? {
                      drilldown: {
                        title: `四杀名场面（共 ${qTotal} 次）`,
                        matches: quadras,
                      },
                    }
                  : undefined,
            },
          ],
        },
      ],
    }
  },
}
