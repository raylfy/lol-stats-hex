import { championName } from "../../utils"
import type { LeaderboardSection, StatsPluginDefinition } from "../types"
import { itemNameOf } from "../shared/hexMeta"
import { collectSquadAnalysis, fmtDuration, pct, wrTone } from "../shared/matchUtils"

export const squadFunBoardsPlugin: StatsPluginDefinition = {
  id: "hex.squad-fun-boards",
  title: "车队趣味大赏",
  description: "顺风车乘客榜、鞋柜与赤脚大仙、超级耐活王（场均存活）、峡谷七宗最（场均击杀）、峡谷华尔街、吵架与狗运、神射手与走位（排除坦克）、蓝红方玄学、按烂键盘排行",
  category: "squad",
  tabGroup: "squad",
  defaultEnabled: true,
  order: 130,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const sq = collectSquadAnalysis(ctx)
    const list = sq.squadList

    const favHeroOf = (mid: string) => {
      const entries = Object.entries(sq.memberHero[mid] || {})
      entries.sort((a, b) => b[1].games - a[1].games || b[1].wins - a[1].wins)
      return entries[0] ? Number(entries[0][0]) : undefined
    }
    const memberHeroMap = new Map<string, number | undefined>(
      list.map((m) => [m.name, favHeroOf(m.mid)]),
    )
    const pctBar = (val: number, max: number) =>
      max > 0 ? Math.max(10, Math.min(100, Math.round((val / max) * 100))) : 0

    const leechSorted = [...list]
      .filter((x) => x.dmgWinGames > 0)
      .sort((a, b) => b.leechCount - a.leechCount || b.leechRate - a.leechRate)
    const maxLeech = leechSorted[0]?.leechCount || 1
    const maxNoBoot = Math.max(...list.map((x) => x.noBootRate), 0.01)
    const maxAvgLife = Math.max(...list.map((x) => x.avgLife), 1)
    const maxGodlike = Math.max(...list.map((x) => x.godlikeGames), 1)
    const maxPenta = Math.max(...list.map((x) => x.pentas), 1)
    const maxAvgKills = Math.max(...list.map((x) => x.avgKills), 1)
    const maxAvgBdmg = Math.max(...list.map((x) => x.avgBdmg), 1)
    const maxAvgAssists = Math.max(...list.map((x) => x.avgAssists), 1)
    const maxExecs = Math.max(...list.map((x) => x.execs), 1)
    const maxAvgDead = Math.max(...list.map((x) => x.avgDead), 1)
    const maxAvgGold = Math.max(...list.map((x) => x.avgGold), 1)
    const maxAvgPings = Math.max(...list.map((x) => x.avgPings), 1)
    const maxSdhp = Math.max(...list.map((x) => x.sdhp), 1)
    const maxAvgShit = Math.max(...list.map((x) => x.avgShit), 1)
    const maxAvgSdog = Math.max(...list.map((x) => x.avgSdog), 1)
    const maxAvgCasts = Math.max(...list.map((x) => x.avgCasts), 1)

    const boards: LeaderboardSection[] = [
      {
        id: "squad-leech",
        title: "🚗 车队顺风车乘客榜",
        joke: "拿输出英雄赢局里伤害倒数第一或伤占 <12% 的次数（点名字翻原局）",
        fullWidth: true,
        rows: leechSorted.map((m, idx) => ({
          rank: idx + 1,
          name: m.name,
          championId: m.leechMatches[0]?.championId || memberHeroMap.get(m.name),
          value: `${m.leechCount} 局`,
          sub: `躺赢率 ${pct(m.leechRate, 0)} (${m.dmgWinGames}局输出胜)`,
          barPct: pctBar(m.leechCount, maxLeech),
          tone: idx === 0 ? "amber" : "default",
          action: m.leechMatches.length
            ? {
                drilldown: {
                  title: `${m.name} · 输出位躺赢局（${m.leechMatches.length} 局）`,
                  matches: m.leechMatches,
                },
              }
            : undefined,
        })),
        emptyText: "暂无输出位赢局样本",
      },
      {
        id: "fav-boots",
        title: "👟 哥几个最爱穿的鞋",
        joke: "每人的本命战靴一览",
        rows: list.map((m, idx) => ({
          rank: idx + 1,
          name: m.name,
          championId: memberHeroMap.get(m.name),
          itemId: m.favBoot?.id,
          value: m.favBoot ? itemNameOf(m.favBoot.id, ctx.itemMap) || `鞋#${m.favBoot.id}` : "基本不穿鞋",
          sub: m.favBoot ? `${m.favBoot.count}局(${pct(m.favBoot.rate, 0)})` : undefined,
          barPct: m.favBoot ? Math.max(12, Math.round(m.favBoot.rate * 100)) : 0,
        })),
      },
      {
        id: "barefoot",
        title: "🦶 赤脚大仙榜（买鞋最少）",
        joke: "不穿鞋照样跑，移速全靠信念（点名字看局）",
        rows: [...list]
          .sort((a, b) => b.noBootRate - a.noBootRate || b.noBootGames - a.noBootGames)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.noBootMatches[0]?.championId || memberHeroMap.get(m.name),
            value: `光脚 ${pct(m.noBootRate, 0)}`,
            sub: `${m.noBootGames}/${m.games}局`,
            barPct: pctBar(m.noBootRate, maxNoBoot),
            action: m.noBootMatches.length
              ? { drilldown: { title: `${m.name} · 没买鞋的对局`, matches: m.noBootMatches } }
              : undefined,
          })),
      },
      {
        id: "longest-life",
        title: "🐢 超级耐活王（场均最长存活）",
        joke: "按场均单局最长连续存活时间排座次，手里揣着五千块就是不回家买装备",
        fullWidth: true,
        rows: [...list]
          .sort((a, b) => b.avgLife - a.avgLife)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.maxLifeHero || memberHeroMap.get(m.name),
            value: `场均 ${fmtDuration(Math.round(m.avgLife))}`,
            sub: `最高${fmtDuration(m.maxLife)}${m.maxLifeHero ? ` · ${championName(ctx.champions, m.maxLifeHero)}` : ""}`,
            barPct: pctBar(m.avgLife, maxAvgLife),
            tone: idx === 0 ? "green" : "default",
            action: m.maxLifeMatch ? { match: m.maxLifeMatch } : undefined,
          })),
      },
      {
        id: "godlike",
        title: "🔥 超神收割机",
        joke: "单局 8 连杀超神次数最多",
        rows: [...list]
          .sort((a, b) => b.godlikeGames - a.godlikeGames)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.godlikeMatches[0]?.championId || memberHeroMap.get(m.name),
            value: `${m.godlikeGames} 局`,
            barPct: pctBar(m.godlikeGames, maxGodlike),
            action: m.godlikeMatches.length
              ? { drilldown: { title: `${m.name} · 超神对局`, matches: m.godlikeMatches } }
              : undefined,
          })),
      },
      {
        id: "penta",
        title: "⚡ 五杀大魔王",
        joke: "队友四杀他抢头，自己五杀喊大哥",
        rows: [...list]
          .sort((a, b) => b.pentas - a.pentas)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.pentaMatches[0]?.championId || memberHeroMap.get(m.name),
            value: `${m.pentas} 次`,
            barPct: pctBar(m.pentas, maxPenta),
            action: m.pentaMatches.length
              ? { drilldown: { title: `${m.name} · 五杀对局`, matches: m.pentaMatches } }
              : undefined,
          })),
      },
      {
        id: "avg-kills",
        title: "🔪 峡谷收割机（场均击杀）",
        joke: "人头全往他兜里钻，K 头手法炉火纯青",
        rows: [...list]
          .sort((a, b) => b.avgKills - a.avgKills)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.maxKillsMatch?.championId || memberHeroMap.get(m.name),
            value: `场均 ${m.avgKills.toFixed(1)} 杀`,
            sub: `最高${m.maxKills}杀`,
            barPct: pctBar(m.avgKills, maxAvgKills),
            action: m.maxKillsMatch ? { match: m.maxKillsMatch } : undefined,
          })),
      },
      {
        id: "tower",
        title: "🏗️ 最强推塔王",
        joke: "你们打你们的，我先拆为敬（场均建筑伤害）",
        rows: [...list]
          .sort((a, b) => b.avgBdmg - a.avgBdmg)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.bdmgMaxMatch?.championId || memberHeroMap.get(m.name),
            value: Math.round(m.avgBdmg).toLocaleString(),
            sub: `最高${m.bdmgMax.toLocaleString()}`,
            barPct: pctBar(m.avgBdmg, maxAvgBdmg),
            action: m.bdmgMaxMatch ? { match: m.bdmgMaxMatch } : undefined,
          })),
      },
      {
        id: "assists",
        title: "💼 超级打工人（助攻最多）",
        joke: "人头全给兄弟，脏活累活我全包",
        rows: [...list]
          .sort((a, b) => b.avgAssists - a.avgAssists)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.maxAssistMatch?.championId || memberHeroMap.get(m.name),
            value: `场均 ${m.avgAssists.toFixed(1)}`,
            sub: `共${m.assists}`,
            barPct: pctBar(m.avgAssists, maxAvgAssists),
            action: m.maxAssistMatch ? { match: m.maxAssistMatch } : undefined,
          })),
      },
      {
        id: "execs",
        title: "🗼 战术送塔大师",
        joke: "宁愿给塔都不给对面赏金（被塔/兵击杀）",
        rows: [...list]
          .sort((a, b) => b.execs - a.execs)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.execMatches[0]?.championId || memberHeroMap.get(m.name),
            value: `${m.execs} 次`,
            barPct: pctBar(m.execs, maxExecs),
            action: m.execMatches.length
              ? { drilldown: { title: `${m.name} · 送塔/处决对局`, matches: m.execMatches } }
              : undefined,
          })),
      },
      {
        id: "dead-time",
        title: "📺 泉水 VIP · 黑白屏时长王",
        joke: "别人玩英雄联盟，他在玩泉水倒计时模拟器",
        fullWidth: true,
        rows: [...list]
          .sort((a, b) => b.avgDead - a.avgDead)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.maxDeadMatch?.championId || memberHeroMap.get(m.name),
            value: fmtDuration(Math.round(m.avgDead)),
            sub: `累计 ${(m.deadSum / 3600).toFixed(1)} 小时`,
            barPct: pctBar(m.avgDead, maxAvgDead),
            action: m.maxDeadMatch ? { match: m.maxDeadMatch } : undefined,
          })),
      },
      {
        id: "rich",
        title: "💰 峡谷大富翁",
        joke: "不管输赢，兜里必须是最鼓的（场均金币）",
        rows: [...list]
          .sort((a, b) => b.avgGold - a.avgGold)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.goldMaxMatch?.championId || memberHeroMap.get(m.name),
            value: Math.round(m.avgGold).toLocaleString(),
            sub: `最高${m.goldMax.toLocaleString()}`,
            barPct: pctBar(m.avgGold, maxAvgGold),
            action: m.goldMaxMatch ? { match: m.goldMaxMatch } : undefined,
          })),
      },
      {
        id: "finance",
        title: "🧾 最懂理财之人",
        joke: "赚多少花多少，绝不带钱进结算（场均剩钱最少）",
        rows: [...list]
          .filter((x) => x.spendDen > 0)
          .sort((a, b) => a.avgUnspent - b.avgUnspent)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: memberHeroMap.get(m.name),
            value: `剩 ${Math.round(m.avgUnspent)} 金`,
            sub: `花掉${pct(m.spendRate, 1)}`,
            barPct: Math.max(12, Math.round(m.spendRate * 100)),
          })),
        emptyText: "暂无金币花费数据",
      },
      {
        id: "loud",
        title: "📢 峡谷大喇叭（最吵）",
        joke: "局内各种信号狂点不停（场均发信号）",
        rows: [...list]
          .sort((a, b) => b.avgPings - a.avgPings)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.maxPingMatch?.championId || memberHeroMap.get(m.name),
            value: `场均 ${m.avgPings.toFixed(1)}`,
            sub: `问号${m.qpings}次`,
            barPct: pctBar(m.avgPings, maxAvgPings),
            action: m.maxPingMatch ? { match: m.maxPingMatch } : undefined,
          })),
      },
      {
        id: "lucky-hp",
        title: "🍀 天选狗运王（个位数锁血）",
        joke: "血条都看不见了居然还没死（1~9 血存活）",
        rows: [...list]
          .sort((a, b) => b.sdhp - a.sdhp)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.sdhpMatches[0]?.championId || memberHeroMap.get(m.name),
            value: `${m.sdhp} 次`,
            barPct: pctBar(m.sdhp, maxSdhp),
            action: m.sdhpMatches.length
              ? { drilldown: { title: `${m.name} · 丝血逃生局`, matches: m.sdhpMatches } }
              : undefined,
          })),
      },
      {
        id: "sharpshooter",
        title: "🎯 神射手（技能命中最多）",
        joke: "指哪打哪，非指向性技能当锁定放（场均命中）",
        rows: [...list]
          .sort((a, b) => b.avgShit - a.avgShit)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: memberHeroMap.get(m.name),
            value: `场均 ${m.avgShit.toFixed(1)}`,
            sub: `共${m.shit.toLocaleString()}发`,
            barPct: pctBar(m.avgShit, maxAvgShit),
          })),
      },
      {
        id: "dodge",
        title: "🕺 走位艺术家（躲技能最多）",
        joke: "仅计输出与软辅（排除坦克），人在弹幕中过，片叶不沾身",
        rows: [...list]
          .filter((x) => x.sdogN > 0)
          .sort((a, b) => b.avgSdog - a.avgSdog)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: memberHeroMap.get(m.name),
            value: `场均 ${m.avgSdog.toFixed(1)}`,
            sub: `共${m.sdog.toLocaleString()}次(${m.sdogN}局)`,
            barPct: pctBar(m.avgSdog, maxAvgSdog),
          })),
        emptyText: "暂无非坦克局走位数据",
      },
      {
        id: "keyboard",
        title: "⌨️ 按烂键盘排行榜",
        joke: "把 Q/W/E/R 和召唤师技能全算上，看看谁的机械轴最先寿终正寝",
        fullWidth: true,
        rows: [...list]
          .sort((a, b) => b.avgCasts - a.avgCasts)
          .map((m, idx) => ({
            rank: idx + 1,
            name: m.name,
            championId: m.maxCastMatch?.championId || memberHeroMap.get(m.name),
            value: `场均 ${Math.round(m.avgCasts)} 次`,
            sub: `累计${(m.casts / 10000).toFixed(1)}万 · 最高${m.maxCast}`,
            barPct: pctBar(m.avgCasts, maxAvgCasts),
            action: m.maxCastMatch ? { match: m.maxCastMatch } : undefined,
          })),
      },
    ]

    const blueMs = ctx.games.filter((g) => g.teamId === 100)
    const redMs = ctx.games.filter((g) => g.teamId === 200)
    const blueW = blueMs.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const redW = redMs.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const blueWr = blueMs.length ? blueW / blueMs.length : 0
    const redWr = redMs.length ? redW / redMs.length : 0
    const sideJoke =
      Math.abs(blueWr - redWr) < 0.015
        ? "蓝红两头一样能打，你根本不挑视角，纯纯实力说话。"
        : blueWr > redWr
          ? `蓝色方胜率比红色方高出 ${((blueWr - redWr) * 100).toFixed(1)}%，果然往上走位拉扯更顺手！`
          : `反常识！你红色方居然比蓝色方高 ${((redWr - blueWr) * 100).toFixed(1)}%，天生反手战神。`

    return {
      kicker: "车队趣味大赏 · 8 项整活排行",
      headline: "鞋柜、耐活王、七宗最、华尔街与操作怪全记录",
      subtitle: "车队成员严格按你手动输入的开黑好友统计；点击单局纪录直接打开详细战绩",
      blocks: [
        {
          type: "sideVs",
          joke: sideJoke,
          blue: {
            label: "🔵 蓝色方（左下往上推）",
            value: blueMs.length ? pct(blueWr) : "—",
            sub: `打了 ${blueMs.length} 局 · 赢 ${blueW} 负 ${blueMs.length - blueW}`,
            tone: blueMs.length ? wrTone(blueWr) : "default",
            action: blueMs.length
              ? { drilldown: { title: "蓝色方全部对局", matches: blueMs } }
              : undefined,
          },
          red: {
            label: "🔴 红色方（右上往下压）",
            value: redMs.length ? pct(redWr) : "—",
            sub: `打了 ${redMs.length} 局 · 赢 ${redW} 负 ${redMs.length - redW}`,
            tone: redMs.length ? wrTone(redWr) : "default",
            action: redMs.length
              ? { drilldown: { title: "红色方全部对局", matches: redMs } }
              : undefined,
          },
        },
        {
          type: "leaderboards",
          columns: 2,
          boards,
        },
      ],
    }
  },
}
