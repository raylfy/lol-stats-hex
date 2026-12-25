import assert from "node:assert/strict"
import Module from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(scriptDir, "..")
const virtualFilename = path.join(rootDir, ".scoring-verification.cjs")

const bundle = await build({
  absWorkingDir: rootDir,
  stdin: {
    contents: [
      'export { calculateOfficialRating, calculateOutputRating, globalRatingTitle } from "./src/scoring.ts"',
      'export { buildChampionProfiles, buildPlayerProfile } from "./src/playerProfile.ts"',
      'export { buildGameTitleSet, titleRuleNames } from "./src/titles.ts"',
      'export { setHeroRoleOverride, clearAllHeroRoleOverrides } from "./src/heroRoleOverrides.ts"',
      'export { classifyHexVersion, countApItems } from "./src/statsPlugins/shared/hexMeta.ts"',
      'export { canonicalAugmentId } from "./src/statsPlugins/shared/baseline.ts"',
      'export { shouldPauseDynamicWallpaper } from "./src/skins/wallpaperPlayback.ts"',
      'export { computeFriendOutperformsFavHeroes } from "./src/statsPlugins/plugins/friendHeroOutperform.plugin.ts"',
    ].join("\n"),
    resolveDir: rootDir,
    sourcefile: "scoring-verification.ts",
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
})

const verificationModule = new Module(virtualFilename)
verificationModule.filename = virtualFilename
verificationModule.paths = Module._nodeModulePaths(rootDir)
verificationModule._compile(bundle.outputFiles[0].text, virtualFilename)

const {
  buildChampionProfiles,
  buildPlayerProfile,
  calculateOfficialRating,
  calculateOutputRating,
  buildGameTitleSet,
  titleRuleNames,
  globalRatingTitle,
  setHeroRoleOverride,
  clearAllHeroRoleOverrides,
  classifyHexVersion,
  countApItems,
  canonicalAugmentId,
  shouldPauseDynamicWallpaper,
  computeFriendOutperformsFavHeroes,
} = verificationModule.exports

function sampleGame(loserTowerKills, loserFirstTowerTimeSeconds, overrides = {}) {
  return {
    gameId: 1,
    championId: 1,
    queueId: 2400,
    gameMode: "KIWI",
    win: true,
    teamId: 100,
    spell1Id: 0,
    spell2Id: 0,
    itemIds: [],
    perkIds: [],
    augmentIds: [],
    teamDamageLeader: false,
    gameDamageLeader: false,
    teamMitigationLeader: false,
    teamHealingLeader: false,
    teamDamageConversionLeader: false,
    teamGoldLeader: false,
    kills: 1,
    deaths: 1,
    assists: 4,
    teamKills: 5,
    teamDeaths: 5,
    gameKills: 10,
    gameDeaths: 10,
    teamTowerKills: 2,
    gameTowerKills: 2 + loserTowerKills,
    loserFirstTowerTimeSeconds,
    teamPlayerCount: 5,
    gamePlayerCount: 10,
    teamPuuids: [],
    teamComposition: [],
    gameComposition: [],
    kda: 5,
    cs: 20,
    goldEarned: 20,
    damageToChampions: 20,
    teamDamageToChampions: 100,
    gameDamageToChampions: 200,
    damageSelfMitigated: 10,
    totalDamageTaken: 10,
    teamDamageSelfMitigated: 50,
    teamTotalDamageTaken: 50,
    totalHeal: 0,
    totalHealsOnTeammates: 0,
    totalDamageShieldedOnTeammates: 0,
    teamTotalHeal: 0,
    teamGoldEarned: 100,
    gameGoldEarned: 200,
    enemyChampionImmobilizations: 0,
    teamEnemyChampionImmobilizations: 0,
    immobilizeAndKillWithAlly: 0,
    teamImmobilizeAndKillWithAlly: 0,
    timeCCingOthers: 0,
    gameCreation: 0,
    gameDuration: 16 * 60,
    ...overrides,
  }
}

function adjustment(loserTowerKills, loserFirstTowerTimeSeconds, overrides) {
  return calculateOutputRating(
    sampleGame(loserTowerKills, loserFirstTowerTimeSeconds, overrides),
    {},
  ).contextAdjustment
}

assert.equal(adjustment(0).active, true)
assert.equal(adjustment(0).maxKdaWeight, 35)
assert.equal(adjustment(1, 12 * 60).active, false)
assert.equal(adjustment(1, 12 * 60).maxKdaWeight, 0)
assert.equal(adjustment(1, 14 * 60).active, true)
assert.equal(adjustment(1, 14 * 60).maxKdaWeight, 17.5)
assert.equal(adjustment(1, 16 * 60).maxKdaWeight, 35)
assert.equal(adjustment(1).active, false)

// 碾压 KDA 只对胜方开放：败方仍可触发其他碾压校准，但不能获得 KDA 评分小项。
const stompCarryContext = { champions: { 1: { roles: ["Marksman"] } } }
const winnerStompRating = calculateOutputRating(
  sampleGame(0, undefined, { gameId: 3 }),
  stompCarryContext,
)
assert.equal(winnerStompRating.contextAdjustment.maxKdaWeight, 35)
assert.ok(winnerStompRating.contextAdjustment.kdaWeight > 0)
assert.ok(Object.hasOwn(winnerStompRating.parts, "kda"))

const loserStompRating = calculateOutputRating(
  sampleGame(0, undefined, {
    gameId: 4,
    win: false,
    teamTowerKills: 0,
    gameTowerKills: 2,
  }),
  stompCarryContext,
)
assert.equal(loserStompRating.contextAdjustment.active, true)
assert.equal(loserStompRating.contextAdjustment.towerKdaWeight, 35)
assert.equal(loserStompRating.contextAdjustment.maxKdaWeight, 0)
assert.equal(loserStompRating.contextAdjustment.kdaWeight, 0)
assert.equal(loserStompRating.contextAdjustment.kdaPoints, 0)
assert.equal(Object.hasOwn(loserStompRating.parts, "kda"), false)

const longZeroTowerAdjustment = adjustment(0, undefined, { gameDuration: 17 * 60 })
assert.equal(longZeroTowerAdjustment.active, true)
assert.equal(longZeroTowerAdjustment.loserTowerKills, 0)
assert.equal(longZeroTowerAdjustment.towerKdaWeight, 35)
assert.match(longZeroTowerAdjustment.reason, /超过16分钟零塔例外/)
const longOneTowerAdjustment = adjustment(1, 15 * 60, { gameDuration: 17 * 60 })
assert.equal(longOneTowerAdjustment.active, false)
assert.equal(longOneTowerAdjustment.reason, "对局时长超过16分钟")

const twoTowerGame = adjustment(2, 15 * 60, {
  teamKills: 20,
  teamDeaths: 2,
  gameKills: 22,
  gameDeaths: 22,
  teamDamageToChampions: 150,
  gameDamageToChampions: 200,
})
assert.equal(twoTowerGame.active, false)
assert.match(twoTowerGame.reason, /2/)

const baseline = {
  id: 1,
  slug: "test-support",
  name: "Test Support",
  damageToChampions: 16_000,
  damageTaken: 18_000,
  selfMitigatedDamage: 12_000,
  allyHealing: 10_000,
  allyShielding: 8_000,
  crowdControlDurationSeconds: 100,
  gameDurationSeconds: 16 * 60,
  sourceDataDate: "2026-08-30",
}
const baselines = new Map([[1, baseline]])
const supportContext = { champions: { 1: { roles: ["Support"] } } }
const outputContext = { champions: { 1: { roles: ["Marksman"] } } }
const formalGame = sampleGame(2, 15 * 60, { gameDuration: 20 * 60 })

const supportBaseRating = calculateOutputRating(formalGame, supportContext)
const supportOfficialRating = calculateOfficialRating(formalGame, supportContext, baselines)
assert.notEqual(supportOfficialRating.score, supportBaseRating.score)
assert.equal(Object.hasOwn(supportOfficialRating.parts, "globalBaseline"), true)
assert.equal(Object.hasOwn(supportOfficialRating.parts, "killQuality"), false)
assert.equal(Object.hasOwn(supportOfficialRating.parts, "effectiveDamage"), false)

const supportRatingTitle = globalRatingTitle(formalGame, supportContext, baselines, "test")
assert.equal((supportRatingTitle.match(/^全服得分 /gm) || []).length, 1)
assert.match(supportRatingTitle, /^全服得分 \d+(?:\.\d+)?\/25分$/m)
assert.doesNotMatch(
  supportRatingTitle,
  /综合完成度|被替换小项|分池来源|计分曲线|同英雄基准|动态采用|全服分均时长折算|分支指标/,
)

const outputBaseRating = calculateOutputRating(formalGame, outputContext)
const outputOfficialRating = calculateOfficialRating(formalGame, outputContext, baselines)
assert.strictEqual(outputOfficialRating, outputBaseRating)

// 国服称号使用独立的英雄全服证据，不改变非辅助正式评分。
const nationalBaseline = {
  ...baseline,
  name: "测试英雄称号",
  averageKda: 3,
  averageKills: 10,
  averageDeaths: 10,
  averageAssists: 20,
  participationRatePercent: 65,
  damageSharePercent: 20,
  damageGoldConversionRatePercent: 200,
  goldEarned: 16_000,
  cs: 35,
}
const nationalBaselines = new Map([[1, nationalBaseline]])
const nationalContext = {
  champions: {
    1: { name: "疾风剑豪", title: "亚索", alias: "Yasuo", roles: ["Marksman"] },
  },
}
const nationalGame = sampleGame(2, 15 * 60, {
  win: true,
  kills: 30,
  deaths: 2,
  assists: 30,
  teamKills: 40,
  teamDeaths: 10,
  kda: 30,
  teamDamageLeader: true,
  gameDamageLeader: true,
  damageToChampions: 50_000,
  teamDamageToChampions: 100_000,
  goldEarned: 20_000,
  teamGoldEarned: 100_000,
  damageSelfMitigated: 2_000,
  totalDamageTaken: 5_000,
  teamDamageSelfMitigated: 10_000,
  teamTotalDamageTaken: 50_000,
  enemyChampionImmobilizations: 8,
  teamEnemyChampionImmobilizations: 20,
  gameDuration: 16 * 60,
})
const nationalRating = calculateOfficialRating(nationalGame, nationalContext, nationalBaselines)
assert.ok(nationalRating.score >= 90)
const nationalTitles = buildGameTitleSet(nationalGame, nationalRating, {
  ratingContext: nationalContext,
  globalBaselines: nationalBaselines,
})
assert.equal(nationalTitles.titles.includes("国服最强亚索"), true)
assert.equal(nationalTitles.titles.includes(nationalRating.label), true)
assert.equal(nationalTitles.details.some((detail) => detail.name === nationalRating.label && detail.category === "评分"), true)
assert.equal(titleRuleNames().includes("区区！？"), false)

// 国服输出称号额外要求至少 1.40 的修正伤转；只堆伤害占比而伤转不足时不能命中。
const lowConversionNationalGame = {
  ...nationalGame,
  goldEarned: 37_000,
  teamGoldEarned: 100_000,
}
const lowConversionNationalRating = calculateOfficialRating(
  lowConversionNationalGame,
  nationalContext,
  nationalBaselines,
)
const lowConversionNationalTitles = buildGameTitleSet(lowConversionNationalGame, lowConversionNationalRating, {
  ratingContext: nationalContext,
  globalBaselines: nationalBaselines,
})
assert.ok(lowConversionNationalRating.score >= 90)
assert.ok(lowConversionNationalRating.metrics.effectiveDamageConversion < 1.4)
assert.equal(lowConversionNationalTitles.titles.includes("国服最强亚索"), false)

// 普通称号明确位于 60 分以下；60 分及以上不能命中这两个称号。
const belowSixtyGame = sampleGame(2, 15 * 60, {
  gameId: 2,
  gameDuration: 12 * 60,
})
const belowSixtyRating = {
  ...calculateOfficialRating(belowSixtyGame, {}),
  score: 59,
  metrics: {
    ...calculateOfficialRating(belowSixtyGame, {}).metrics,
    damageShare: 0.2,
    effectiveDamageConversion: 1,
    killParticipation: 0.6,
    deathShare: 0.2,
  },
}
const belowSixtyTitles = buildGameTitleSet(belowSixtyGame, belowSixtyRating)
assert.equal(belowSixtyTitles.titles.includes("一般人机"), true)
assert.equal(belowSixtyTitles.titles.includes("小泯一把"), true)
const atSixtyTitles = buildGameTitleSet(belowSixtyGame, { ...belowSixtyRating, score: 60 })
assert.equal(atSixtyTitles.titles.includes("一般人机"), false)
assert.equal(atSixtyTitles.titles.includes("小泯一把"), false)

// 低分调侃/错位称号的分界统一为 60 分以下；60 分及以上不能命中。
const tankContext = { champions: { 1: { roles: ["Tank"] } } }
const tankGame = sampleGame(0, undefined, {
  win: true,
  deaths: 15,
  gameDeaths: 30,
  itemIds: [],
})
const tankBaseRating = calculateOfficialRating(tankGame, tankContext)
const tankLowRating = {
  ...tankBaseRating,
  score: 59,
  metrics: {
    ...tankBaseRating.metrics,
    mitigationShare: 0.34,
    killParticipation: 0.6,
    deathShare: 0.3,
  },
}
const tankLowTitles = buildGameTitleSet(tankGame, tankLowRating, { ratingContext: tankContext })
assert.equal(tankLowTitles.titles.includes("自转的陀螺"), true)
assert.equal(tankLowTitles.titles.includes("发癫了？"), true)
assert.equal(tankLowTitles.titles.includes("泉水指挥官"), true)
const tankAtSixtyTitles = buildGameTitleSet(tankGame, { ...tankLowRating, score: 60 }, { ratingContext: tankContext })
assert.equal(tankAtSixtyTitles.titles.includes("自转的陀螺"), false)
assert.equal(tankAtSixtyTitles.titles.includes("发癫了？"), false)
assert.equal(tankAtSixtyTitles.titles.includes("泉水指挥官"), false)

const profileOptions = { timeWeighted: false, globalBaselines: baselines }
const playerProfile = buildPlayerProfile([formalGame], supportContext, profileOptions)
const championProfile = buildChampionProfiles([formalGame], supportContext, profileOptions)[0]
assert.equal(playerProfile.overallScore, supportOfficialRating.score)
assert.equal(championProfile.averageScore, supportOfficialRating.score)

// 英雄定位覆写应立即失效评分缓存，而非继续返回旧角色结果。
clearAllHeroRoleOverrides()
const roleOverrideGame = sampleGame(2, 15 * 60, { gameId: 9001, championId: 1, gameDuration: 20 * 60 })
const beforeOverride = calculateOutputRating(roleOverrideGame, outputContext)
assert.equal(beforeOverride.role.role, "adc")
setHeroRoleOverride(1, "tank")
const afterOverride = calculateOutputRating(roleOverrideGame, outputContext)
assert.equal(afterOverride.role.role, "tank")
clearAllHeroRoleOverrides()
const afterClear = calculateOutputRating(roleOverrideGame, outputContext)
assert.equal(afterClear.role.role, "adc")

// 耀光不应被计为 AP 装备；真实 AP 成装与散件应正确计数。
const apItemMap = {
  3057: { id: 3057, name: "耀光", iconPath: "" },
  3089: { id: 3089, name: "灭世者的死亡之帽", iconPath: "" },
  1082: { id: 1082, name: "黑暗封印", iconPath: "" },
}
assert.deepEqual(countApItems([3057], apItemMap), { completed: 0, total: 0 })
assert.deepEqual(countApItems([3089, 1082], apItemMap), { completed: 1, total: 2 })

// 版本识别应优先使用 gameVersion 字段，而不是仅凭本地时间戳。
assert.equal(classifyHexVersion(Date.parse("2026-01-01T00:00:00+08:00"), "16.21.654.123"), "4.0")
assert.equal(classifyHexVersion(Date.parse("2026-11-01T00:00:00+08:00"), "16.5.1"), "2.0")

// 历史旧海克斯 ID 应按中文名归一到现役池 ID，避免误报绝版。
const mockHexBaseline = {
  live_augments: ["1030"],
  live_augments_meta: {
    "1030": { name: "尤里卡", rarity: "Prismatic" },
  },
  aug_wr: { "1030": [0.55, 1000] },
  heroes: {},
}
const mockAugmentMap = {
  30: { id: 30, name: "尤里卡", iconPath: "" },
  9999: { id: 9999, name: "真绝版海克斯", iconPath: "" },
}
assert.equal(canonicalAugmentId(30, mockAugmentMap, mockHexBaseline), 1030)
assert.equal(canonicalAugmentId(9999, mockAugmentMap, mockHexBaseline), 9999)

// 动态壁纸失焦/隐藏自动暂停判定
assert.equal(
  shouldPauseDynamicWallpaper({ pauseOnInactive: true, windowFocused: false, pageHidden: false }),
  true,
)
assert.equal(
  shouldPauseDynamicWallpaper({ pauseOnInactive: true, windowFocused: true, pageHidden: false }),
  false,
)
assert.equal(
  shouldPauseDynamicWallpaper({ pauseOnInactive: false, windowFocused: false, pageHidden: false }),
  false,
)
assert.equal(
  shouldPauseDynamicWallpaper({ pauseOnInactive: false, windowFocused: true, pageHidden: true }),
  true,
)
assert.equal(
  shouldPauseDynamicWallpaper({
    pauseOnInactive: false,
    windowFocused: true,
    pageHidden: false,
    windowMinimized: true,
  }),
  true,
)

// 开黑「谁爱玩的英雄在朋友手里（>5 局）胜率更高」规则校验
const squadMembers = ["__self__", "friend-a", "friend-b"]
const squadNames = { __self__: "小明（你）", "friend-a": "小红", "friend-b": "小刚" }
const squadHeroStats = {
  __self__: {
    157: { games: 16, wins: 7, matches: [] }, // 亚索 43.75%（第1爱玩）
    22: { games: 10, wins: 5, matches: [] }, // 艾希 50%（第2爱玩）
    64: { games: 8, wins: 4, matches: [] }, // 盲僧 50%（第3爱玩）
  },
  "friend-a": {
    157: { games: 6, wins: 5, matches: [] }, // >5 局，83.3% > 43.75%（入榜）
    22: { games: 5, wins: 5, matches: [] }, // 刚好 5 局（不满足 >5，必须排除）
    64: { games: 8, wins: 4, matches: [] }, // 50% 平局（必须排除）
  },
  "friend-b": {
    157: { games: 8, wins: 6, matches: [] }, // >5 局，75% > 43.75%（第二高朋友）
  },
}
const outperformRes = computeFriendOutperformsFavHeroes(squadMembers, squadNames, squadHeroStats)
assert.equal(outperformRes.usedFallbackOwnerFloor, false)
// 亚索同时产生 2 条反差记录（按胜率领先降序）：__self__ -> friend-a (+39.6%) 与 friend-b -> friend-a (+8.3%)；
// 艾希（朋友刚好 5 局）与盲僧（胜率打平）均被严格排除。
assert.equal(outperformRes.entries.length, 2)
assert.equal(outperformRes.entries[0].ownerMid, "__self__")
assert.equal(outperformRes.entries[0].championId, 157)
assert.equal(outperformRes.entries[0].ownerFavRank, 1)
assert.equal(outperformRes.entries[0].friendMid, "friend-a")
assert.equal(outperformRes.entries[0].friendGames, 6)
assert.equal(outperformRes.entries[0].otherHigherFriendCount, 1)
assert.ok(outperformRes.entries[0].lead > 0.39)
assert.equal(outperformRes.entries[1].ownerMid, "friend-b")
assert.equal(outperformRes.entries[1].friendMid, "friend-a")
assert.ok(outperformRes.entries[0].lead > outperformRes.entries[1].lead)
assert.equal(outperformRes.byOwner.__self__.length, 1)
assert.equal(outperformRes.byOwner["friend-a"].length, 0)

// 样本较少时原主人门槛自动放宽至 >=3 局，但朋友仍死守严格 >5 局
const smallOwnerStats = {
  __self__: {
    99: { games: 4, wins: 1, matches: [] },
    81: { games: 4, wins: 1, matches: [] },
  },
  "friend-a": {
    99: { games: 6, wins: 5, matches: [] }, // >5 局，应命中
    81: { games: 5, wins: 5, matches: [] }, // 5 局，不应命中
  },
}
const fallbackOutperform = computeFriendOutperformsFavHeroes(
  ["__self__", "friend-a"],
  squadNames,
  smallOwnerStats,
)
assert.equal(fallbackOutperform.usedFallbackOwnerFloor, true)
assert.equal(fallbackOutperform.ownerMinGamesUsed, 3)
assert.equal(fallbackOutperform.entries.length, 1)
assert.equal(fallbackOutperform.entries[0].championId, 99)

console.log("Scoring verification passed")
