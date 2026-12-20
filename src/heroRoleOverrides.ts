import { ref } from "vue"
import type { PlayerRole } from "./roleClassifier"

export type HeroRoleOverride =
  | "mage"
  | "adc"
  | "fighterAssassin"
  | "tank"
  | "bruiser"
  | "support"

export interface HeroRoleOption {
  key: HeroRoleOverride
  label: string
  color: string
}

export const HERO_ROLE_OPTIONS: readonly HeroRoleOption[] = [
  { key: "mage", label: "法师", color: "#2f78d6" },
  { key: "adc", label: "ADC", color: "#d08a20" },
  { key: "fighterAssassin", label: "战刺", color: "#d44b7a" },
  { key: "tank", label: "坦克", color: "#8b5cf6" },
  { key: "bruiser", label: "半肉战士", color: "#d34f4f" },
  { key: "support", label: "辅助", color: "#1d8a72" },
]

export const HERO_ROLE_LABEL_MAP: Record<HeroRoleOverride, string> = {
  mage: "法师",
  adc: "ADC",
  fighterAssassin: "战刺",
  tank: "坦克",
  bruiser: "半肉战士",
  support: "辅助",
}

const VALID_ROLES = new Set<string>(HERO_ROLE_OPTIONS.map((o) => o.key))
const STORAGE_KEY = "lol-stats.hero-role-overrides.v1"

function loadOverrides(): Record<number, HeroRoleOverride> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return {}
    const out: Record<number, HeroRoleOverride> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const id = Number(k)
      if (Number.isInteger(id) && id > 0 && typeof v === "string" && VALID_ROLES.has(v)) {
        out[id] = v as HeroRoleOverride
      }
    }
    return out
  } catch {
    return {}
  }
}

function persistOverrides(map: Record<number, HeroRoleOverride>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // 忽略本地存储写入异常
  }
}

export const heroRoleOverrides = ref<Record<number, HeroRoleOverride>>(loadOverrides())
export const heroRoleOverridesVersion = ref(0)

export function getHeroRoleOverride(championId: number): HeroRoleOverride | undefined {
  // 读取响应式 ref，确保在 Vue computed 中使用时可自动追踪更新
  void heroRoleOverridesVersion.value
  return heroRoleOverrides.value[championId]
}

export function setHeroRoleOverride(championId: number, role: HeroRoleOverride | "" | null) {
  if (!Number.isInteger(championId) || championId <= 0) return
  const next = { ...heroRoleOverrides.value }
  if (!role) {
    delete next[championId]
  } else {
    next[championId] = role
  }
  heroRoleOverrides.value = next
  heroRoleOverridesVersion.value += 1
  persistOverrides(next)
}

export function clearAllHeroRoleOverrides() {
  heroRoleOverrides.value = {}
  heroRoleOverridesVersion.value += 1
  persistOverrides({})
}

/** 将 PlayerRole（含细分子类）归并到数据统计 6 大英雄定位标签 */
export function normalizePlayerRoleToCategory(role: PlayerRole, rawLabel?: string): string {
  switch (role) {
    case "mage":
      return "法师"
    case "adc":
      return "ADC"
    case "fighter":
    case "assassin":
    case "pureAssassin":
    case "fighterAssassin":
      return "战刺"
    case "tank":
      return "坦克"
    case "bruiser":
      return "半肉战士"
    case "support":
      return "辅助"
    case "utilityCarry":
      return "法师"
    default: {
      if (rawLabel && ["法师", "ADC", "战刺", "坦克", "半肉战士", "辅助"].includes(rawLabel)) {
        return rawLabel
      }
      return "战刺"
    }
  }
}
