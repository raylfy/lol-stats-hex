import type { ChampionSummaryItem, GameAssetEntry } from "../../types"
import { getHeroRoleOverride } from "../../heroRoleOverrides"
import type { HexVersionFilter } from "../types"

export const HEX_VERSION_ORDER = ["1.0", "2.0", "3.0", "4.0"] as const
export type HexVersionCode = (typeof HEX_VERSION_ORDER)[number]

export interface HexVersionMeta {
  code: HexVersionCode
  label: string
  theme: string
  startDate: string
  endDate: string
  startTs: number
}

export const HEX_VERSION_META: Record<HexVersionCode, HexVersionMeta> = {
  "1.0": {
    code: "1.0",
    label: "海斗 1.0",
    theme: "初版上线",
    startDate: "2025-10-23",
    endDate: "2026-02-03",
    startTs: Date.parse("2025-10-23T00:00:00+08:00"),
  },
  "2.0": {
    code: "2.0",
    label: "海斗 2.0",
    theme: "套装羁绊",
    startDate: "2026-02-04",
    endDate: "2026-06-10",
    startTs: Date.parse("2026-02-04T00:00:00+08:00"),
  },
  "3.0": {
    code: "3.0",
    label: "海斗 3.0",
    theme: "符文大洗牌",
    startDate: "2026-06-11",
    endDate: "2026-10-21",
    startTs: Date.parse("2026-06-11T00:00:00+08:00"),
  },
  "4.0": {
    code: "4.0",
    label: "海斗 4.0",
    theme: "巨星之路",
    startDate: "2026-10-22",
    endDate: "至今",
    startTs: Date.parse("2026-10-22T00:00:00+08:00"),
  },
}

export function classifyHexVersion(
  gameCreationMs: number,
  gameVersion?: string | null,
): HexVersionCode {
  if (typeof gameVersion === "string" && gameVersion.trim()) {
    const match = /^(\d+)\.(\d+)/.exec(gameVersion.trim())
    if (match) {
      const major = Number(match[1])
      const minor = Number(match[2])
      if (Number.isFinite(major) && Number.isFinite(minor)) {
        if (major >= 17 && major < 25) return "4.0"
        if (major === 16 || major === 26) {
          if (minor >= 21) return "4.0"
          if (minor >= 12) return "3.0"
          if (minor >= 3) return "2.0"
          return "1.0"
        }
        if (major === 15 || major === 25) return "1.0"
      }
    }
  }
  if (gameCreationMs >= HEX_VERSION_META["4.0"].startTs) return "4.0"
  if (gameCreationMs >= HEX_VERSION_META["3.0"].startTs) return "3.0"
  if (gameCreationMs >= HEX_VERSION_META["2.0"].startTs) return "2.0"
  return "1.0"
}

export function hexVersionLabel(v: HexVersionFilter): string {
  if (v === "all") return "全部版本"
  return HEX_VERSION_META[v].label
}

export const ROLES_6 = [
  "战刺",
  "进场法师 / 法刺",
  "丢子 / 远程法师",
  "ADC",
  "坦克 / 硬辅",
  "软辅",
] as const

export type HexRole6 = (typeof ROLES_6)[number]

const ROLE_GROUPS: Record<HexRole6, number[]> = {
  "战刺": [
    2, 5, 6, 11, 19, 23, 24, 35, 39, 41, 48, 56, 58, 59, 62, 64, 75, 77, 80,
    82, 83, 86, 91, 92, 102, 106, 107, 114, 120, 121, 122, 126, 141, 150, 157,
    164, 200, 233, 234, 238, 240, 246, 254, 266, 420, 421, 555, 777, 799, 875,
    895, 904, 950,
  ],
  "进场法师 / 法刺": [
    1, 7, 8, 9, 13, 28, 38, 50, 55, 60, 68, 69, 76, 79, 84, 85, 103, 105, 127,
    131, 245, 517, 518, 711, 805, 876, 887, 893,
  ],
  "丢子 / 远程法师": [
    4, 17, 25, 30, 34, 45, 61, 63, 74, 90, 99, 101, 112, 115, 134, 136, 142,
    143, 161, 163, 268, 800, 910,
  ],
  ADC: [
    10, 15, 18, 21, 22, 29, 42, 51, 67, 81, 96, 104, 110, 119, 133, 145, 166,
    202, 203, 221, 222, 235, 236, 360, 429, 498, 523, 804, 901,
  ],
  "坦克 / 硬辅": [
    3, 12, 14, 20, 27, 31, 32, 33, 36, 44, 53, 54, 57, 72, 78, 89, 98, 111,
    113, 154, 201, 223, 412, 497, 516, 526, 897,
  ],
  "软辅": [16, 26, 37, 40, 43, 117, 147, 267, 350, 427, 432, 888, 902],
}

const HERO_ROLE_MAP = new Map<number, HexRole6>()
for (const role of ROLES_6) {
  for (const id of ROLE_GROUPS[role]) HERO_ROLE_MAP.set(id, role)
}

export const CHAMP_MF = 21
export const CHAMP_ASHE = 22
export const CHAMP_TWITCH = 29
export const CHAMP_TRUNDLE = 48
export const CHAMP_MALPHITE = 54
export const CHAMP_NASUS = 75
export const CHAMP_EZREAL = 81
export const CHAMP_KAISA = 145
export const CHAMP_LUCIAN = 236

const KAISA_PURE_POKE_ITEMS = new Set([
  "卢登的回声",
  "卢登的伙伴",
  "视界专注",
  "黯炎火炬",
  "残疫",
  "兰德里的折磨",
  "风暴狂涌",
  "帝国指令",
])

const ATTACK_SPEED_ITEMS = new Set([
  "纳什之牙",
  "鬼索的狂暴之刃",
  "海妖杀手",
  "破败王者之刃",
  "界弓",
  "智慧末刃",
  "幻影之舞",
  "卢安娜的飓风",
  "斯塔缇克电刃",
  "疾射火炮",
  "育恩塔尔荒野箭",
  "纳沃利烁刃",
  "猎魔人弩箭",
  "花晓之剑",
  "灵风",
  "三相之力",
  "电震涡流剑",
  "狂战士胫甲",
  "收割者的过路费",
  "混响之刃",
  "断筋者",
])

const AP_COMPLETED_NAMES = new Set([
  "黯炎火炬",
  "兰德里的折磨",
  "卢登的回声",
  "卢登的伙伴",
  "残疫",
  "影焰",
  "灭世者的死亡之帽",
  "风暴狂涌",
  "视界专注",
  "星界驱驰",
  "瑞莱的冰晶节杖",
  "巫妖之祸",
  "纳什之牙",
  "虚空之杖",
  "蜕生",
  "中娅沙漏",
  "女妖面纱",
  "莫雷洛秘典",
  "裂隙制造者",
  "海克斯科技火箭腰带",
  "时光之杖",
  "大天使之杖",
  "炽天使之拥",
  "帝国指令",
  "海克斯科技枪刃",
  "冥火之拥",
  "放血者的诅咒",
  "暗夜收割者",
  "恶魔之拥",
  "破碎王后之冕",
  "永霜",
  "梅贾的窃魂卷",
  "榨血睥睨",
  "歌之权冠",
  "双生面具",
  "符文阔剑",
  "魔王之冕",
  "血术师之盔",
  "爆鸣",
  "闪电杖",
  "爆炸之球",
  "激发之匣",
  "月华咒刃",
  "毁坏仪式",
  "黄昏与黎明",
  "困惑",
  "花晓之剑",
  "流水法杖",
  "炽热香炉",
  "月石再生器",
  "海力亚的回响",
  "黎明核心",
  "舒瑞娅的战歌",
])

const AP_COMPONENT_NAMES = new Set([
  "遗失的章节",
  "爆裂魔杖",
  "无用大棒",
  "恶魔法典",
  "幽魂面具",
  "命定灰烬",
  "海克斯科技发电机",
  "枯萎珠宝",
  "湮灭宝珠",
  "黑暗封印",
])

export const NON_COMPLETED_IDS = new Set([
  0, 1001, 1004, 1006, 1011, 1018, 1026, 1027, 1028, 1029, 1031, 1033, 1035,
  1036, 1037, 1038, 1039, 1042, 1043, 1052, 1053, 1054, 1055, 1056, 1057, 1058,
  1082, 1083, 1104, 1111, 2001, 2002, 2003, 2007, 2010, 2015, 2031, 2033, 2049,
  2050, 2052, 2055, 2056, 2138, 2139, 2140, 2145, 2146, 2150, 2151, 2152, 2403,
  2420, 2421, 2422, 3006, 3008, 3009, 3010, 3020, 3047, 3111, 3117, 3158, 3172,
  3174, 3175, 3176, 3340, 3348, 3349, 3363, 3364, 3398, 3399, 3400, 3513, 3850,
  3851, 3853, 3854, 3855, 3857, 3858, 3859, 3860, 3862, 3863, 3864, 3866, 3867,
  3901, 3902, 3903, 4641, 6029, 6677, 6700, 6702, 7050, 220008, 220009, 220010,
  220011, 220012, 220013, 221011, 221026, 221031, 221043, 221053, 221057,
  221058, 222022, 223006, 223008, 223009, 223020, 223047, 223057, 223067,
  223105, 223111, 223158,
])

/** 海斗守护者系列（纳入成装出装统计） */
export const GUARDIAN_ITEM_IDS = new Set([
  2051, 3112, 3177, 3184, 222051, 223112, 223177, 223184, 223185,
])

export const EXTRA_COMPLETED_IDS = new Set([
  2051, 2530, 3001, 3002, 3011, 3013, 3040, 3042, 3112, 3121, 3177, 3184, 3193,
  4014, 4635, 4636, 4637, 4644, 6035, 6630, 6632, 6656, 6667, 6671, 6691, 6693,
  6701, 7001, 8001, 222051, 222530, 223001, 223011, 223040, 223042, 223112,
  223121, 223177, 223184, 223185, 223193, 224636, 224637, 224644, 226035,
  226632, 226656, 226667, 226671, 226691, 228003, 228004, 228005, 228006,
  228008, 322530, 323002, 323040, 323042, 323121, 443080, 664403,
])

export const PEN_ITEMS_8 = [
  { id: 3036, label: "大穿", full: "多米尼克领主的致意" },
  { id: 3033, label: "重伤穿甲", full: "凡性的提醒" },
  { id: 3302, label: "界弓", full: "界弓" },
  { id: 6695, label: "巨蛇之牙", full: "巨蛇之牙" },
  { id: 3135, label: "大法穿", full: "虚空之杖" },
  { id: 3137, label: "蜕生", full: "蜕生" },
  { id: 8010, label: "放血者", full: "放血者的诅咒" },
  { id: 3071, label: "黑切", full: "黑色切割者" },
  { id: 8020, label: "深渊面具", full: "深渊面具" },
] as const

const EXCLUDE_ITEM_KEYWORDS = [
  "靴",
  "鞋",
  "胫甲",
  "足具",
  "药水",
  "合剂",
  "饼干",
  "守卫",
  "魄罗",
  "回城",
  "任务",
  "兑换券",
  "骰子",
  "眼石",
  "占位",
  "镀层",
  "赏金",
  "防线",
  "城防",
  "防御工事",
  "过载",
  "永远前进",
  "碎裂的护臂",
  "探索者的护臂",
]

const BOOT_CANON_MAP: Record<number, number> = {
  1001: 1001,
  1111: 1001,
  2422: 1001,
  771001: 1001,
  3006: 3006,
  223006: 3006,
  773006: 3006,
  3008: 3008,
  223008: 3008,
  3009: 3009,
  223009: 3009,
  773009: 3009,
  3010: 3010,
  3020: 3020,
  223020: 3020,
  773020: 3020,
  3047: 3047,
  223047: 3047,
  773047: 3047,
  3111: 3111,
  223111: 3111,
  773111: 3111,
  3117: 3117,
  773117: 3117,
  3158: 3158,
  223158: 3158,
  773158: 3158,
  3172: 3172,
  3174: 3174,
  3175: 3175,
  3176: 3176,
}

const DIRECT_ITEM_CANON: Record<number, number> = {
  223084: 3084,
  323084: 3084,
  773084: 3084,
  222051: 2051,
  223112: 3112,
  223177: 3177,
  223184: 3184,
  4010: 8010,
  228010: 8010,
  224010: 8010,
  328010: 8010,
  778010: 8010,
  223036: 3036,
  323036: 3036,
  773036: 3036,
  223033: 3033,
  323033: 3033,
  773033: 3033,
  223302: 3302,
  323302: 3302,
  773302: 3302,
  226695: 6695,
  326695: 6695,
  776695: 6695,
  223135: 3135,
  323135: 3135,
  773135: 3135,
  223137: 3137,
  323137: 3137,
  773137: 3137,
  223071: 3071,
  323071: 3071,
  773071: 3071,
  228020: 8020,
  328020: 8020,
  778020: 8020,
  323003: 3003,
  223040: 3040,
  323040: 3040,
  773040: 3040,
  323004: 3004,
  223042: 3042,
  323042: 3042,
  773042: 3042,
  222530: 2530,
  322530: 2530,
  223121: 3121,
  323121: 3121,
}

export const HEARTSTEEL_IDS = new Set([3084, 223084, 323084, 773084])
export const AUG_ARCHMAGE = 2087
export const AUG_TERRAIN = 2129
export const ASHE_CD_AUGS = new Set([
  1388, 30, 1030, 2018, 1373, 1349, 68, 1068, 3055, 151, 1151, 103, 1103, 150,
  1150, 45, 1045,
])

export const EXCLUDED_RETIRED_AUGMENTS = new Set(["3176"])

export function isExcludedRetiredAugment(
  augmentId: number | string,
  augmentMap?: Record<number, GameAssetEntry>,
): boolean {
  const s = String(augmentId || "")
  if (EXCLUDED_RETIRED_AUGMENTS.has(s)) return true
  const name = augmentMap?.[Number(augmentId)]?.name || ""
  return name.includes("五杀摇滚")
}

export function itemNameOf(
  itemId: number,
  itemMap: Record<number, GameAssetEntry>,
): string {
  return (itemMap[itemId]?.name || "").trim()
}

export function isBootItem(
  itemId: number,
  itemMap: Record<number, GameAssetEntry>,
): boolean {
  if (!itemId) return false
  if (itemId in BOOT_CANON_MAP) return true
  const name = itemNameOf(itemId, itemMap)
  return (
    name.includes("靴") ||
    name.includes("鞋") ||
    name.includes("胫甲") ||
    name.includes("足具") ||
    name.includes("永远前进")
  )
}

export function canonicalBootId(
  itemId: number,
  itemMap: Record<number, GameAssetEntry>,
): number {
  if (!itemId) return 0
  if (itemId in BOOT_CANON_MAP) return BOOT_CANON_MAP[itemId]
  return isBootItem(itemId, itemMap) ? itemId : 0
}

export function extractBootId(
  itemIds: number[],
  itemMap: Record<number, GameAssetEntry>,
): number {
  let picked = 0
  for (const id of (itemIds || []).slice(0, 6)) {
    const canon = canonicalBootId(id, itemMap)
    if (!canon) continue
    if (canon !== 1001) return canon
    picked = canon
  }
  return picked
}

export function canonicalItemId(itemId: number): number {
  return DIRECT_ITEM_CANON[itemId] ?? itemId
}

export function isCompletedItem(
  itemId: number,
  itemMap: Record<number, GameAssetEntry>,
): boolean {
  if (!itemId || itemId <= 0) return false
  const canon = canonicalItemId(itemId)
  if (NON_COMPLETED_IDS.has(itemId) || NON_COMPLETED_IDS.has(canon)) return false
  if (isBootItem(itemId, itemMap) || (canon !== itemId && isBootItem(canon, itemMap))) return false
  const entry = itemMap[itemId] || itemMap[canon]
  const name = (entry?.name || "").trim()
  if (name) {
    if (name.startsWith("#") || name.startsWith("Item_") || name.includes("<")) {
      return false
    }
    if (EXCLUDE_ITEM_KEYWORDS.some((kw) => name.includes(kw))) return false
  }
  if (
    EXTRA_COMPLETED_IDS.has(itemId) ||
    EXTRA_COMPLETED_IDS.has(canon) ||
    GUARDIAN_ITEM_IDS.has(itemId) ||
    GUARDIAN_ITEM_IDS.has(canon)
  ) {
    return true
  }
  const price = entry?.priceTotal || entry?.price || 0
  if (String(itemId).startsWith("77") && price < 2200) return false
  return price >= 2000
}

export function extractCompletedItems(
  itemIds: number[],
  itemMap: Record<number, GameAssetEntry>,
): number[] {
  const seen = new Set<number>()
  const result: number[] = []
  for (const raw of (itemIds || []).slice(0, 6)) {
    if (!isCompletedItem(raw, itemMap)) continue
    const canon = canonicalItemId(raw)
    if (!seen.has(canon)) {
      seen.add(canon)
      result.push(canon)
    }
  }
  return result
}

export function countApItems(
  itemIds: number[],
  itemMap: Record<number, GameAssetEntry>,
): { completed: number; total: number } {
  let completed = 0
  let total = 0
  for (const id of (itemIds || []).slice(0, 6)) {
    if (!id) continue
    const name = itemNameOf(id, itemMap)
    if (AP_COMPLETED_NAMES.has(name)) {
      completed += 1
      total += 1
    } else if (AP_COMPONENT_NAMES.has(name)) {
      total += 1
    }
  }
  return { completed, total }
}

export function isApBuild(
  itemIds: number[],
  magicDmg: number,
  physDmg: number,
  itemMap: Record<number, GameAssetEntry>,
  strictItems = false,
): boolean {
  const { completed, total } = countApItems(itemIds, itemMap)
  if (completed >= 2) return true
  if (strictItems) {
    return completed >= 1 && (total >= 2 || (magicDmg > physDmg * 1.4 && magicDmg > 6000))
  }
  if (completed >= 1 && (magicDmg > physDmg * 0.9 || total >= 2)) return true
  return total >= 2 && magicDmg > physDmg * 1.15
}

export function baseHeroRole(
  championId: number,
  champions: Record<number, ChampionSummaryItem>,
): HexRole6 {
  const custom = getHeroRoleOverride(championId)
  if (custom) {
    if (custom === "adc") return "ADC"
    if (custom === "tank") return "坦克 / 硬辅"
    if (custom === "support") return "软辅"
    if (custom === "fighterAssassin" || custom === "bruiser") return "战刺"
    if (custom === "mage") {
      const mapped = HERO_ROLE_MAP.get(championId)
      return mapped === "进场法师 / 法刺" ? "进场法师 / 法刺" : "丢子 / 远程法师"
    }
  }
  const mapped = HERO_ROLE_MAP.get(championId)
  if (mapped) return mapped
  const roles = (champions[championId]?.roles || []).map((r) => r.toLowerCase())
  const primary = roles[0] || ""
  if (primary === "marksman") return "ADC"
  if (primary === "tank") return "坦克 / 硬辅"
  if (primary === "support") return roles.includes("tank") ? "坦克 / 硬辅" : "软辅"
  if (primary === "mage") {
    return roles.includes("assassin") || roles.includes("fighter")
      ? "进场法师 / 法刺"
      : "丢子 / 远程法师"
  }
  if (primary === "fighter" || primary === "assassin") {
    return roles.includes("mage") && primary === "assassin"
      ? "进场法师 / 法刺"
      : "战刺"
  }
  return "战刺"
}

export function matchHeroRole(
  championId: number,
  itemIds: number[],
  magicDmg: number,
  physDmg: number,
  champions: Record<number, ChampionSummaryItem>,
  itemMap: Record<number, GameAssetEntry>,
): HexRole6 {
  const base = baseHeroRole(championId, champions)
  const names = new Set((itemIds || []).slice(0, 6).map((id) => itemNameOf(id, itemMap)).filter(Boolean))
  if (championId === CHAMP_EZREAL || championId === CHAMP_MF) {
    return isApBuild(itemIds, magicDmg, physDmg, itemMap, false)
      ? "丢子 / 远程法师"
      : base
  }
  if (championId === CHAMP_KAISA) {
    for (const poke of KAISA_PURE_POKE_ITEMS) {
      if (names.has(poke)) return "丢子 / 远程法师"
    }
    if (isApBuild(itemIds, magicDmg, physDmg, itemMap, false)) {
      let hasAs = false
      for (const asItem of ATTACK_SPEED_ITEMS) {
        if (names.has(asItem)) {
          hasAs = true
          break
        }
      }
      if (!hasAs) return "丢子 / 远程法师"
    }
    return base
  }
  return base
}

export function isDamageRole(role: HexRole6): boolean {
  return role !== "坦克 / 硬辅" && role !== "软辅"
}

export function isNonTankRole(role: HexRole6): boolean {
  return role !== "坦克 / 硬辅"
}

export type AsheTag = "ad" | "ap_raw" | "ap_archmage_no_cd" | "ap_archmage_cd" | null
export type TrundleTag = "normal" | "ap_raw" | "ap_terrain" | "non_ap_terrain" | null

export interface OffMetaCheckResult {
  rules: string[]
  isOffMeta: boolean
  asheTag: AsheTag
  trundleTag: TrundleTag
  heartsteelNonTank: boolean
}

export const OFFMETA_RULE_LABELS: Record<string, { label: string; championId?: number }> = {
  ashe_ap_raw: { label: "无大法师硬出 AP 寒冰", championId: CHAMP_ASHE },
  ashe_ap_no_cd: { label: "仅大法师缺 CD 的 AP 寒冰", championId: CHAMP_ASHE },
  trundle_ap_raw: { label: "无地形专家硬出 AP 巨魔", championId: CHAMP_TRUNDLE },
  malphite_ap: { label: "AP 石头人", championId: CHAMP_MALPHITE },
  lucian_ap: { label: "AP 卢锡安", championId: CHAMP_LUCIAN },
  nasus_ap: { label: "AP 狗头", championId: CHAMP_NASUS },
  twitch_ap: { label: "AP 老鼠", championId: CHAMP_TWITCH },
  non_tank_heartsteel: { label: "非坦克心之钢" },
}

export function classifyOffMeta(
  championId: number,
  itemIds: number[],
  augmentIds: number[],
  magicDmg: number,
  physDmg: number,
  champions: Record<number, ChampionSummaryItem>,
  itemMap: Record<number, GameAssetEntry>,
): OffMetaCheckResult {
  const role = baseHeroRole(championId, champions)
  const augSet = new Set((augmentIds || []).filter((a) => a > 0))
  const itemSet = new Set((itemIds || []).slice(0, 6).filter((i) => i > 0))
  const rules: string[] = []
  let asheTag: AsheTag = null
  let trundleTag: TrundleTag = null
  let heartsteelNonTank = false

  if (role !== "坦克 / 硬辅" && [...itemSet].some((i) => HEARTSTEEL_IDS.has(i))) {
    heartsteelNonTank = true
    rules.push("non_tank_heartsteel")
  }

  if (championId === CHAMP_ASHE) {
    if (isApBuild(itemIds, magicDmg, physDmg, itemMap, false)) {
      const hasArchmage = augSet.has(AUG_ARCHMAGE)
      const hasCd = [...augSet].some((a) => ASHE_CD_AUGS.has(a))
      if (hasArchmage && hasCd) {
        asheTag = "ap_archmage_cd"
      } else if (hasArchmage) {
        asheTag = "ap_archmage_no_cd"
        rules.push("ashe_ap_no_cd")
      } else {
        asheTag = "ap_raw"
        rules.push("ashe_ap_raw")
      }
    } else {
      asheTag = "ad"
    }
  } else if (championId === CHAMP_TRUNDLE) {
    const hasTerrain = augSet.has(AUG_TERRAIN)
    const ap = isApBuild(itemIds, magicDmg, physDmg, itemMap, true)
    if (ap && hasTerrain) trundleTag = "ap_terrain"
    else if (ap) {
      trundleTag = "ap_raw"
      rules.push("trundle_ap_raw")
    } else if (hasTerrain) trundleTag = "non_ap_terrain"
    else trundleTag = "normal"
  } else if (championId === CHAMP_MALPHITE) {
    if (isApBuild(itemIds, magicDmg, physDmg, itemMap, true)) rules.push("malphite_ap")
  } else if (championId === CHAMP_LUCIAN) {
    if (isApBuild(itemIds, magicDmg, physDmg, itemMap, false)) rules.push("lucian_ap")
  } else if (championId === CHAMP_NASUS) {
    if (isApBuild(itemIds, magicDmg, physDmg, itemMap, true)) rules.push("nasus_ap")
  } else if (championId === CHAMP_TWITCH) {
    if (isApBuild(itemIds, magicDmg, physDmg, itemMap, false)) rules.push("twitch_ap")
  }

  return {
    rules,
    isOffMeta: rules.length > 0,
    asheTag,
    trundleTag,
    heartsteelNonTank,
  }
}

export function parseManualFriends(raw: string): string[] {
  const cleaned = (raw || "").replace(/＃/g, "#")
  const seen = new Set<string>()
  const list: string[] = []
  for (const part of cleaned.split(/[,，;；\r\n]+/)) {
    const item = part.trim()
    if (!item) continue
    const key = item.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      list.push(item)
    }
  }
  return list
}

export function isManualFriendName(
  playerName: string,
  manualFriends: string[],
): boolean {
  if (!playerName || !manualFriends.length) return false
  const normP = playerName.trim().replace(/＃/g, "#").toLowerCase()
  const baseP = normP.split("#")[0]?.trim() || ""
  for (const fid of manualFriends) {
    const nf = fid.trim().replace(/＃/g, "#").toLowerCase()
    if (!nf) continue
    if (nf.includes("#")) {
      if (normP === nf) return true
    } else if (baseP === nf || normP === nf) {
      return true
    }
  }
  return false
}

export function maskRiotId(rawName: string): string {
  const s = (rawName || "").trim()
  if (!s) return "神秘玩家"
  const [name, tag = ""] = s.split("#", 2)
  const chars = Array.from(name)
  let maskedName: string
  if (chars.length <= 1) maskedName = `${name}***`
  else if (chars.length === 2) maskedName = `${chars[0]}***`
  else maskedName = `${chars.slice(0, 2).join("")}${"*".repeat(Math.max(3, Math.min(6, chars.length - 2)))}`
  if (tag) {
    const tChars = Array.from(tag)
    const maskedTag =
      tChars.length >= 2
        ? `${tChars.slice(0, 2).join("")}${"*".repeat(Math.max(2, tChars.length - 2))}`
        : "***"
    return `${maskedName} #${maskedTag}`
  }
  return maskedName
}
