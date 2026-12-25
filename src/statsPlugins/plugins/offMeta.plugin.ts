import type { RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import {
  CHAMP_ASHE,
  CHAMP_TRUNDLE,
  classifyOffMeta,
  OFFMETA_RULE_LABELS,
} from "../shared/hexMeta"
import { isOwnerParticipant, pct, sameSide, wrTone } from "../shared/matchUtils"

export const offMetaPlugin: StatsPluginDefinition = {
  id: "hex.off-meta",
  title: "奇葩数据（整活出装）",
  description: "AP 寒冰、AP 巨魔、非坦克心之钢等奇葩玩法的自己胜率与其他人胜率",
  category: "fun",
  defaultEnabled: true,
  order: 70,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    let selfTotal = 0
    let selfWins = 0
    const selfMatches: RecentGame[] = []
    let othersTotal = 0
    let othersWins = 0
    let mateTotal = 0
    let enemyTotal = 0
    const othersMatches: RecentGame[] = []

    const ashe = {
      apRaw: [] as RecentGame[],
      apNoCd: [] as RecentGame[],
      apValid: [] as RecentGame[],
      ad: 0,
    }
    const trundle = {
      apRaw: [] as RecentGame[],
      apTerrain: [] as RecentGame[],
      nonApTerrain: [] as RecentGame[],
    }
    const byRule = new Map<
      string,
      { self: number; mate: number; enemy: number; matches: RecentGame[] }
    >()

    const pushUnique = (arr: RecentGame[], g: RecentGame) => {
      if (!arr.length || arr[arr.length - 1].gameId !== g.gameId) arr.push(g)
    }

    for (const g of ctx.games) {
      const parts = g.matchParticipants?.length
        ? g.matchParticipants
        : [{ ...g, participantId: 0, puuid: ctx.ownerPuuid, gameName: "", tagLine: "", summonerName: ctx.ownerLabel, isOwner: true }]
      for (const p of parts) {
        const res = classifyOffMeta(
          p.championId,
          p.itemIds,
          p.augmentIds,
          p.magicDamageDealtToChampions || 0,
          p.physicalDamageDealtToChampions || 0,
          ctx.champions,
          ctx.itemMap,
        )
        const isSelf = isOwnerParticipant(p, ctx.ownerPuuid)
        const isMate = !isSelf && sameSide(g, p)

        if (res.asheTag === "ap_raw") pushUnique(ashe.apRaw, g)
        else if (res.asheTag === "ap_archmage_no_cd") pushUnique(ashe.apNoCd, g)
        else if (res.asheTag === "ap_archmage_cd") pushUnique(ashe.apValid, g)
        else if (res.asheTag === "ad") ashe.ad += 1

        if (res.trundleTag === "ap_raw") pushUnique(trundle.apRaw, g)
        else if (res.trundleTag === "ap_terrain") pushUnique(trundle.apTerrain, g)
        else if (res.trundleTag === "non_ap_terrain") pushUnique(trundle.nonApTerrain, g)

        if (!res.isOffMeta) continue
        if (isSelf) {
          selfTotal += 1
          if (p.win) selfWins += 1
          pushUnique(selfMatches, g)
        } else {
          othersTotal += 1
          if (p.win) othersWins += 1
          if (isMate) mateTotal += 1
          else enemyTotal += 1
          pushUnique(othersMatches, g)
        }

        for (const rkey of res.rules) {
          const entry = byRule.get(rkey) || { self: 0, mate: 0, enemy: 0, matches: [] }
          if (isSelf) entry.self += 1
          else if (isMate) entry.mate += 1
          else entry.enemy += 1
          pushUnique(entry.matches, g)
          byRule.set(rkey, entry)
        }
      }
    }

    const otherRuleRows: RankRow[] = [
      "malphite_ap",
      "lucian_ap",
      "nasus_ap",
      "twitch_ap",
      "non_tank_heartsteel",
    ]
      .map((rkey) => {
        const meta = OFFMETA_RULE_LABELS[rkey]
        const st = byRule.get(rkey) || { self: 0, mate: 0, enemy: 0, matches: [] }
        const total = st.self + st.mate + st.enemy
        return {
          championId: meta.championId,
          itemId: rkey === "non_tank_heartsteel" ? 3084 : undefined,
          title: meta.label,
          subtitle: `己 ${st.self} · 友 ${st.mate} · 敌 ${st.enemy}`,
          value: `${total} 次`,
          tone: total > 0 ? ("purple" as const) : ("default" as const),
          action: st.matches.length
            ? { drilldown: { title: `奇葩数据 · ${meta.label}`, matches: st.matches } }
            : undefined,
        }
      })

    const selfWr = selfTotal ? selfWins / selfTotal : null
    const othersWr = othersTotal ? othersWins / othersTotal : null

    return {
      kicker: "奇葩数据",
      headline: `撞见 ${othersTotal} 次整活出装，你自己也手痒整了 ${selfTotal} 把`,
      subtitle: "点击任意卡片查看当初是谁在嚎哭深渊搞科研",
      blocks: [
        {
          type: "metrics",
          columns: 2,
          items: [
            {
              label: "自己整活胜率",
              value: selfWr !== null ? pct(selfWr) : "—",
              sub: `共 ${selfTotal} 次（赢 ${selfWins} 次）`,
              tone: selfWr !== null ? wrTone(selfWr) : "default",
              action: selfMatches.length
                ? { drilldown: { title: "自己整活的对局记录", matches: selfMatches } }
                : undefined,
            },
            {
              label: "其他人胜率",
              value: othersWr !== null ? pct(othersWr) : "—",
              sub: `共 ${othersTotal} 次（队友 ${mateTotal} · 对面 ${enemyTotal}）`,
              tone: othersWr !== null ? wrTone(othersWr) : "default",
              action: othersMatches.length
                ? { drilldown: { title: "其他人整活的对局记录", matches: othersMatches } }
                : undefined,
            },
          ],
        },
        {
          type: "dualColumns",
          left: {
            title: "AP 寒冰细分",
            subtitle: `共见 ${ashe.apRaw.length + ashe.apNoCd.length + ashe.apValid.length} 把 AP · ${ashe.ad} 把 AD`,
            championId: CHAMP_ASHE,
            tone: "purple",
            blocks: [
              {
                type: "metrics",
                columns: 3,
                items: [
                  {
                    label: "无大法师硬出 AP",
                    value: `${ashe.apRaw.length}`,
                    tone: "red",
                    action: ashe.apRaw.length
                      ? { drilldown: { title: "无大法师硬出 AP 寒冰", matches: ashe.apRaw } }
                      : undefined,
                  },
                  {
                    label: "仅大法师缺 CD",
                    value: `${ashe.apNoCd.length}`,
                    tone: "amber",
                    action: ashe.apNoCd.length
                      ? { drilldown: { title: "仅大法师缺 CD 的 AP 寒冰", matches: ashe.apNoCd } }
                      : undefined,
                  },
                  {
                    label: "大法师 + CD 成型",
                    value: `${ashe.apValid.length}`,
                    tone: "green",
                    action: ashe.apValid.length
                      ? { drilldown: { title: "大法师+CD 成型 AP 寒冰", matches: ashe.apValid } }
                      : undefined,
                  },
                ],
              },
            ],
          },
          right: {
            title: "AP 巨魔细分",
            subtitle: `按是否带地形专家海克斯细分`,
            championId: CHAMP_TRUNDLE,
            tone: "blue",
            blocks: [
              {
                type: "metrics",
                columns: 3,
                items: [
                  {
                    label: "硬出 AP",
                    value: `${trundle.apRaw.length}`,
                    tone: "red",
                    action: trundle.apRaw.length
                      ? { drilldown: { title: "无地形专家硬出 AP 巨魔", matches: trundle.apRaw } }
                      : undefined,
                  },
                  {
                    label: "地形专家 AP",
                    value: `${trundle.apTerrain.length}`,
                    tone: "green",
                    action: trundle.apTerrain.length
                      ? { drilldown: { title: "地形专家 AP 巨魔", matches: trundle.apTerrain } }
                      : undefined,
                  },
                  {
                    label: "地形专家没出 AP",
                    value: `${trundle.nonApTerrain.length}`,
                    tone: "default",
                    action: trundle.nonApTerrain.length
                      ? { drilldown: { title: "地形专家未出 AP 巨魔", matches: trundle.nonApTerrain } }
                      : undefined,
                  },
                ],
              },
            ],
          },
        },
        {
          type: "rankList",
          title: "其余奇葩出装（含除坦克外所有英雄出心之钢）",
          rows: otherRuleRows,
        },
      ],
    }
  },
}
