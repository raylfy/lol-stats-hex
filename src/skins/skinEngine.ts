import { computed, ref } from "vue"
import {
  deleteCustomSkin as deleteCustomSkinApi,
  listCustomSkins as listCustomSkinsApi,
  registerWallpaperFile as registerWallpaperFileApi,
  saveCustomSkin as saveCustomSkinApi,
} from "../api"
import { applyTheme } from "../theme"
import { DARK_MODE_ENABLED_KEY, readBooleanSetting } from "../toolSettings"
import { BUILTIN_SKINS } from "./builtinSkins"
import type { SkinPackManifest, WallpaperConfig } from "./types"
export { shouldPauseDynamicWallpaper } from "./wallpaperPlayback"

const ACTIVE_SKIN_KEY = "lol-stats.appearance.skin-id.v1"
const WALLPAPER_CONFIG_KEY = "lol-stats.appearance.wallpaper.v1"
const STYLE_EL_ID = "lol-stats-skin-runtime"

const DEFAULT_WALLPAPER_CONFIG: WallpaperConfig = {
  enabled: false,
  sourceType: "none",
  filePath: "",
  mediaUrl: "",
  playableKind: "image",
  opacity: 0.62,
  blurPx: 2,
  surfaceGlass: 0.8,
  scrim: 0.34,
  pauseOnInactive: true,
  customWorkshopDir: "",
}

function loadSavedSkinId(): string {
  try {
    return localStorage.getItem(ACTIVE_SKIN_KEY) || "obsidian-prism-dark"
  } catch {
    return "obsidian-prism-dark"
  }
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

const SAFE_CSS_COLOR_RE =
  /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[\d.\s%,/-]+\)|transparent|inherit|currentcolor|[a-z]{3,24})$/i
const SAFE_CSS_LENGTH_RE = /^\d+(?:\.\d+)?(?:px|rem|em|%)$/i
const BUILTIN_SKIN_ID_SET = new Set(BUILTIN_SKINS.map((s) => s.id))

function sanitizeCssColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 80) return fallback
  if (/[;{}<>\\]|url\(|expression\(|@import/i.test(trimmed)) return fallback
  return SAFE_CSS_COLOR_RE.test(trimmed) ? trimmed : fallback
}

function sanitizeCssLength(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback
  const trimmed = value.trim()
  return SAFE_CSS_LENGTH_RE.test(trimmed) ? trimmed : fallback
}

function sanitizeCustomCss(raw: unknown): string {
  if (typeof raw !== "string") return ""
  const trimmed = raw.trim()
  if (!trimmed) return ""
  return trimmed
    .slice(0, 16_384)
    .replace(/<\/style/gi, "/* blocked */")
    .replace(/@import\b[^;]*;?/gi, "/* blocked-import */")
    .replace(/url\s*\([^)]*\)/gi, "none")
    .replace(/expression\s*\([^)]*\)/gi, "none")
    .replace(/(?:behavior|-moz-binding)\s*:[^;{}]+;?/gi, "")
}

function loadSavedWallpaperConfig(): WallpaperConfig {
  try {
    const raw = localStorage.getItem(WALLPAPER_CONFIG_KEY)
    if (!raw) return { ...DEFAULT_WALLPAPER_CONFIG }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_WALLPAPER_CONFIG }
    const sourceType =
      parsed.sourceType === "steam" || parsed.sourceType === "local" ? parsed.sourceType : "none"
    return {
      ...DEFAULT_WALLPAPER_CONFIG,
      enabled: Boolean(parsed.enabled),
      sourceType,
      steamId: typeof parsed.steamId === "string" ? parsed.steamId : undefined,
      title: typeof parsed.title === "string" ? parsed.title : undefined,
      filePath: typeof parsed.filePath === "string" ? parsed.filePath : "",
      playableKind: parsed.playableKind === "video" ? "video" : "image",
      opacity: clampNumber(parsed.opacity, DEFAULT_WALLPAPER_CONFIG.opacity, 0, 1),
      blurPx: Math.round(clampNumber(parsed.blurPx, DEFAULT_WALLPAPER_CONFIG.blurPx, 0, 32)),
      surfaceGlass: clampNumber(parsed.surfaceGlass, DEFAULT_WALLPAPER_CONFIG.surfaceGlass, 0.2, 1),
      scrim: clampNumber(parsed.scrim, DEFAULT_WALLPAPER_CONFIG.scrim, 0, 1),
      pauseOnInactive:
        parsed.pauseOnInactive === undefined
          ? DEFAULT_WALLPAPER_CONFIG.pauseOnInactive
          : Boolean(parsed.pauseOnInactive),
      customWorkshopDir: typeof parsed.customWorkshopDir === "string" ? parsed.customWorkshopDir : "",
      // mediaUrl 含会话 token，启动后通过 registerWallpaperFile 重新签发
      mediaUrl: "",
    }
  } catch {
    return { ...DEFAULT_WALLPAPER_CONFIG }
  }
}

function persistSkinId(id: string) {
  try {
    localStorage.setItem(ACTIVE_SKIN_KEY, id)
  } catch {
    // 忽略存储异常
  }
}

let wallpaperPersistTimer: number | null = null
let lastInjectedCssKey = ""
let lastInjectedSkinRef: SkinPackManifest | null = null

function persistWallpaperConfig(cfg: WallpaperConfig, debounce = false) {
  const write = () => {
    wallpaperPersistTimer = null
    try {
      localStorage.setItem(
        WALLPAPER_CONFIG_KEY,
        JSON.stringify({ ...cfg, mediaUrl: "" }),
      )
    } catch {
      // 忽略存储异常
    }
  }
  if (wallpaperPersistTimer !== null) {
    window.clearTimeout(wallpaperPersistTimer)
    wallpaperPersistTimer = null
  }
  if (debounce) {
    wallpaperPersistTimer = window.setTimeout(write, 200)
  } else {
    write()
  }
}

export const activeSkinId = ref<string>(loadSavedSkinId())
export const customSkins = ref<SkinPackManifest[]>([])
export const wallpaperConfig = ref<WallpaperConfig>(loadSavedWallpaperConfig())

export const allSkins = computed<SkinPackManifest[]>(() => [
  ...BUILTIN_SKINS,
  ...customSkins.value,
])

export const activeSkin = computed<SkinPackManifest>(
  () => allSkins.value.find((s) => s.id === activeSkinId.value) || BUILTIN_SKINS[0],
)

export function parseSkinManifest(rawJson: string): SkinPackManifest {
  const parsed = JSON.parse(rawJson.trim())
  if (!parsed || typeof parsed !== "object") {
    throw new Error("皮肤包根节点必须是 JSON 对象")
  }
  const base = parsed.mode === "light" ? BUILTIN_SKINS[2] : BUILTIN_SKINS[1]
  const rawId = String(parsed.id || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
  let id = rawId.length >= 2 ? rawId : `custom-${Date.now()}`
  if (BUILTIN_SKIN_ID_SET.has(id)) {
    id = `custom-${id}`.slice(0, 64)
  }
  const name = String(parsed.name || id).trim().slice(0, 80) || id
  const mode: "light" | "dark" = parsed.mode === "light" ? "light" : "dark"
  const rawTokens =
    parsed.tokens && typeof parsed.tokens === "object"
      ? (parsed.tokens as Record<string, unknown>)
      : {}
  const tokens = {
    bg: sanitizeCssColor(rawTokens.bg, base.tokens.bg),
    sidebar: sanitizeCssColor(rawTokens.sidebar, base.tokens.sidebar),
    surface: sanitizeCssColor(rawTokens.surface, base.tokens.surface),
    surfaceMuted: sanitizeCssColor(rawTokens.surfaceMuted, base.tokens.surfaceMuted),
    surfaceHover: sanitizeCssColor(rawTokens.surfaceHover, base.tokens.surfaceHover),
    border: sanitizeCssColor(rawTokens.border, base.tokens.border),
    borderStrong: sanitizeCssColor(rawTokens.borderStrong, base.tokens.borderStrong),
    text: sanitizeCssColor(rawTokens.text, base.tokens.text),
    textSecondary: sanitizeCssColor(rawTokens.textSecondary, base.tokens.textSecondary),
    textMuted: sanitizeCssColor(rawTokens.textMuted, base.tokens.textMuted),
    accent: sanitizeCssColor(rawTokens.accent, base.tokens.accent),
    accentHover: sanitizeCssColor(rawTokens.accentHover, base.tokens.accentHover),
    accentFg: sanitizeCssColor(rawTokens.accentFg, base.tokens.accentFg),
    prismA: sanitizeCssColor(rawTokens.prismA, base.tokens.prismA),
    prismB: sanitizeCssColor(rawTokens.prismB, base.tokens.prismB),
    prismC: sanitizeCssColor(rawTokens.prismC, base.tokens.prismC),
    prismD: sanitizeCssColor(rawTokens.prismD, base.tokens.prismD),
    radius: sanitizeCssLength(rawTokens.radius, base.tokens.radius),
    blurPx: Math.round(clampNumber(rawTokens.blurPx, base.tokens.blurPx, 0, 32)),
  }
  const rawEffects =
    parsed.effects && typeof parsed.effects === "object"
      ? (parsed.effects as Record<string, unknown>)
      : {}
  const effects = {
    ambientAura:
      rawEffects.ambientAura === undefined ? base.effects.ambientAura : Boolean(rawEffects.ambientAura),
    prismRim:
      rawEffects.prismRim === undefined ? base.effects.prismRim : Boolean(rawEffects.prismRim),
    clickRipple:
      rawEffects.clickRipple === undefined ? base.effects.clickRipple : Boolean(rawEffects.clickRipple),
    cardSheen:
      rawEffects.cardSheen === undefined ? base.effects.cardSheen : Boolean(rawEffects.cardSheen),
  }
  const previewColors: [string, string, string, string] =
    Array.isArray(parsed.previewColors) && parsed.previewColors.length >= 4
      ? [
          sanitizeCssColor(parsed.previewColors[0], tokens.bg),
          sanitizeCssColor(parsed.previewColors[1], tokens.surface),
          sanitizeCssColor(parsed.previewColors[2], tokens.accent),
          sanitizeCssColor(parsed.previewColors[3], tokens.prismB),
        ]
      : [tokens.bg, tokens.surface, tokens.accent, tokens.prismB]

  return {
    id,
    name,
    author: String(parsed.author || "自定义作者").trim().slice(0, 64),
    version: String(parsed.version || "1.0.0").trim().slice(0, 32),
    description: String(parsed.description || "自定义皮肤包").trim().slice(0, 240),
    mode,
    builtin: false,
    previewColors,
    tokens,
    effects,
    customCss: sanitizeCustomCss(parsed.customCss),
  }
}

function hexToRgbTuple(color: string, fallback: string): string {
  const c = color.trim()
  const m = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(c)
  if (!m) return fallback
  let hex = m[1]
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((x) => x + x)
      .join("")
  }
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  return `${r}, ${g}, ${b}`
}

function applyDynamicSurfaceVars(skin: SkinPackManifest, wp: WallpaperConfig) {
  const t = skin.tokens
  const hasWp = wp.enabled && Boolean(wp.mediaUrl)
  const surfaceGlass = clampNumber(wp.surfaceGlass, DEFAULT_WALLPAPER_CONFIG.surfaceGlass, 0.2, 1)
  const opacity = clampNumber(wp.opacity, DEFAULT_WALLPAPER_CONFIG.opacity, 0, 1)
  const glassAlpha = hasWp ? Math.max(0.45, Math.min(0.96, surfaceGlass)) : 1
  const sidebarAlpha = hasWp ? Math.max(0.42, Math.min(0.95, surfaceGlass - 0.04)) : 1
  const mutedAlpha = hasWp ? Math.max(0.38, Math.min(0.92, surfaceGlass - 0.08)) : 1

  const bgRgb = hexToRgbTuple(t.bg, skin.mode === "dark" ? "11, 11, 14" : "244, 247, 251")
  const sideRgb = hexToRgbTuple(t.sidebar, skin.mode === "dark" ? "9, 9, 11" : "232, 238, 246")
  const surfRgb = hexToRgbTuple(t.surface, skin.mode === "dark" ? "20, 20, 24" : "255, 255, 255")
  const mutedRgb = hexToRgbTuple(t.surfaceMuted, skin.mode === "dark" ? "26, 27, 34" : "238, 243, 250")

  const surfaceBg = hasWp ? `rgba(${surfRgb}, ${glassAlpha.toFixed(2)})` : t.surface
  const sidebarBg = hasWp ? `rgba(${sideRgb}, ${sidebarAlpha.toFixed(2)})` : t.sidebar
  const mutedBg = hasWp ? `rgba(${mutedRgb}, ${mutedAlpha.toFixed(2)})` : t.surfaceMuted
  const appBg = hasWp ? `rgba(${bgRgb}, ${Math.max(0.08, 1 - opacity).toFixed(2)})` : t.bg
  const titlebarBg = hasWp
    ? `rgba(${sideRgb}, ${Math.max(0.24, Math.min(0.62, (1 - opacity) * 0.85 + 0.18)).toFixed(2)})`
    : t.bg
  const stickyBg = `rgba(${surfRgb}, ${hasWp ? Math.min(0.92, glassAlpha + 0.08).toFixed(2) : "0.94"})`
  const rowAlpha = hasWp ? glassAlpha.toFixed(2) : "0.96"

  const root = document.documentElement.style
  root.setProperty("--lol-skin-surface", surfaceBg)
  root.setProperty("--lol-skin-sidebar", sidebarBg)
  root.setProperty("--lol-skin-muted", mutedBg)
  root.setProperty("--lol-skin-app-bg", appBg)
  root.setProperty("--lol-skin-titlebar-bg", titlebarBg)
  root.setProperty("--lol-skin-sticky-bg", stickyBg)
  root.setProperty("--lol-skin-row-alpha", rowAlpha)
  root.setProperty("--lol-skin-blur", hasWp ? `${t.blurPx}px` : "0px")
}

function buildSkinCss(skin: SkinPackManifest, hasWp: boolean): string {
  const t = skin.tokens
  const surfaceBg = "var(--lol-skin-surface)"
  const sidebarBg = "var(--lol-skin-sidebar)"
  const mutedBg = "var(--lol-skin-muted)"
  const appBg = "var(--lol-skin-app-bg)"
  const titlebarBg = "var(--lol-skin-titlebar-bg)"
  const stickyBg = "var(--lol-skin-sticky-bg)"
  const sheen = skin.effects.cardSheen
    ? `inset 0 1px 0 ${skin.mode === "dark" ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.92)"}`
    : "none"
  const cardShadow =
    skin.mode === "dark"
      ? `${sheen}, 0 10px 28px -10px rgba(0,0,0,0.68)`
      : `${sheen}, 0 8px 24px -10px rgba(15,23,42,0.12)`

  const isDark = skin.mode === "dark"

  // 如果是原版玉青且没开壁纸，只保留极简变量，完全不干预原版任何样式
  if (skin.id === "jade-classic" && !hasWp) {
    return `:root { --lol-skin-radius: 14px; --lol-skin-accent: #1f6f62; --lol-skin-muted: #edf5f3; --lol-skin-border-strong: rgba(31, 111, 98, 0.36); --lol-prism-a: ${t.prismA}; --lol-prism-b: ${t.prismB}; --lol-prism-c: ${t.prismC}; --lol-prism-d: ${t.prismD}; }`
  }

  const isJadeWithWp = skin.id === "jade-classic" && hasWp

  const baseVars = `
:root {
  --lol-skin-bg: ${t.bg};
  --lol-skin-hover: ${t.surfaceHover};
  --lol-skin-border: ${t.border};
  --lol-skin-border-strong: ${t.borderStrong};
  --lol-skin-text: ${t.text};
  --lol-skin-text-2: ${t.textSecondary};
  --lol-skin-text-muted: ${t.textMuted};
  --lol-skin-accent: ${t.accent};
  --lol-skin-accent-hover: ${t.accentHover};
  --lol-skin-accent-fg: ${t.accentFg};
  --lol-prism-a: ${t.prismA};
  --lol-prism-b: ${t.prismB};
  --lol-prism-c: ${t.prismC};
  --lol-prism-d: ${t.prismD};
  --lol-skin-radius: ${t.radius};
}
`

  if (isJadeWithWp) {
    return `${baseVars}
html[data-has-wallpaper="true"],
html[data-has-wallpaper="true"] body,
html[data-has-wallpaper="true"] .app-shell {
  background: transparent !important;
}
html[data-has-wallpaper="true"] .sidebar,
html[data-has-wallpaper="true"] .side-nav {
  background: ${sidebarBg} !important;
  backdrop-filter: blur(${t.blurPx}px) saturate(1.25);
}
html[data-has-wallpaper="true"] .window-titlebar {
  background: ${titlebarBg} !important;
  backdrop-filter: blur(${Math.max(12, t.blurPx)}px) saturate(1.2);
}
html[data-has-wallpaper="true"] .panel,
html[data-has-wallpaper="true"] .studio-section,
html[data-has-wallpaper="true"] .metric,
html[data-has-wallpaper="true"] .plugin-card,
html[data-has-wallpaper="true"] .fun-stats-panel,
html[data-has-wallpaper="true"] .record-topbar,
html[data-has-wallpaper="true"] .sticky-version-bar {
  background: ${surfaceBg} !important;
  backdrop-filter: blur(${t.blurPx}px) saturate(1.2);
}
`
  }

  const prismRimCss = skin.effects.prismRim
    ? `
html[data-lol-skin="${skin.id}"] .plugin-card,
html[data-lol-skin="${skin.id}"] .studio-section,
html[data-lol-skin="${skin.id}"] .panel.profile-panel,
html[data-lol-skin="${skin.id}"] .panel.role-bar-panel,
html[data-lol-skin="${skin.id}"] .panel.table-panel,
html[data-lol-skin="${skin.id}"] .skin-card.active {
  position: relative;
}
html[data-lol-skin="${skin.id}"] .plugin-card:hover,
html[data-lol-skin="${skin.id}"] .pb-metric.clickable:hover,
html[data-lol-skin="${skin.id}"] .pb-rank-row.clickable:hover,
html[data-lol-skin="${skin.id}"] .pb-hero-tile.clickable:hover,
html[data-lol-skin="${skin.id}"] .role-bar-clickable:hover,
html[data-lol-skin="${skin.id}"] .skin-card:hover {
  border-color: ${t.borderStrong} !important;
  box-shadow: 0 0 0 1px ${t.borderStrong}, 0 8px 26px -8px color-mix(in srgb, ${t.prismA} 36%, transparent), 0 0 18px -6px color-mix(in srgb, ${t.prismB} 28%, transparent) !important;
}
html[data-lol-skin="${skin.id}"] .plugin-card .card-accent-bar {
  height: 3px !important;
  background: linear-gradient(90deg, ${t.prismA}, ${t.prismB} 38%, ${t.prismC} 72%, ${t.prismD}) !important;
}
`
    : ""

  const winRowBg = isDark
    ? `linear-gradient(90deg, rgba(59, 130, 246, 0.2) 0%, rgba(37, 99, 235, 0.1) 42%, ${surfaceBg} 100%)`
    : `linear-gradient(90deg, rgba(235, 245, 255, var(--lol-skin-row-alpha, 0.96)) 0%, rgba(242, 248, 255, var(--lol-skin-row-alpha, 0.96)) 100%)`
  const loseRowBg = isDark
    ? `linear-gradient(90deg, rgba(239, 68, 68, 0.2) 0%, rgba(185, 28, 28, 0.1) 42%, ${surfaceBg} 100%)`
    : `linear-gradient(90deg, rgba(255, 240, 241, var(--lol-skin-row-alpha, 0.96)) 0%, rgba(255, 245, 246, var(--lol-skin-row-alpha, 0.96)) 100%)`
  const modalWinRowBg = isDark
    ? `linear-gradient(90deg, color-mix(in srgb, #3b82f6 24%, ${t.surface}) 0%, color-mix(in srgb, #2563eb 10%, ${t.surface}) 45%, ${t.surface} 100%)`
    : `#eef6ff`
  const modalLoseRowBg = isDark
    ? `linear-gradient(90deg, color-mix(in srgb, #ef4444 24%, ${t.surface}) 0%, color-mix(in srgb, #dc2626 10%, ${t.surface}) 45%, ${t.surface} 100%)`
    : `#fff1f1`
  const winRowBorder = isDark ? "rgba(96, 165, 250, 0.28)" : "#c9ddf8"
  const loseRowBorder = isDark ? "rgba(248, 113, 113, 0.28)" : "#f1cdcd"
  const winLeftAccent = isDark ? "#5298ff" : "#2f78d6"
  const loseLeftAccent = isDark ? "#ee6468" : "#ca4b4b"

  const darkRecordExtras = isDark
    ? `
html[data-lol-skin="${skin.id}"] .record-row.win .queue-name { color: #82baff !important; }
html[data-lol-skin="${skin.id}"] .record-row.lose .queue-name { color: #f78c8c !important; }
html[data-lol-skin="${skin.id}"] .stat-share b { color: #54d69c !important; }
html[data-lol-skin="${skin.id}"] .stat-cell strong.leader,
html[data-lol-skin="${skin.id}"] .stat-share.leader,
html[data-lol-skin="${skin.id}"] .stat-share.leader b,
html[data-lol-skin="${skin.id}"] .detail-row .stat-cell strong.leader,
html[data-lol-skin="${skin.id}"] .detail-row .stat-cell strong.leader em {
  color: #ff7e7e !important;
}
html[data-lol-skin="${skin.id}"] .score-cell {
  background: rgba(255, 255, 255, 0.06) !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .score-excellent,
html[data-lol-skin="${skin.id}"] .profile-tier-apex,
html[data-lol-skin="${skin.id}"] .profile-excellent,
html[data-lol-skin="${skin.id}"] .tag-strong,
html[data-lol-skin="${skin.id}"] .tag-band-excellent {
  color: #ffe399 !important;
  border: 1px solid rgba(245, 196, 72, 0.52) !important;
  background: linear-gradient(135deg, rgba(245, 185, 52, 0.28), rgba(217, 138, 18, 0.22) 50%, rgba(245, 196, 72, 0.26)) !important;
  box-shadow: inset 0 0 0 1px rgba(255, 226, 145, 0.16), 0 0 14px rgba(245, 185, 52, 0.18) !important;
}
html[data-lol-skin="${skin.id}"] .score-good,
html[data-lol-skin="${skin.id}"] .profile-tier-steady,
html[data-lol-skin="${skin.id}"] .profile-good,
html[data-lol-skin="${skin.id}"] .tag-team,
html[data-lol-skin="${skin.id}"] .tag-band-normal {
  color: #82ebb9 !important;
  background: rgba(34, 168, 114, 0.22) !important;
  border: 1px solid rgba(72, 208, 148, 0.34) !important;
}
html[data-lol-skin="${skin.id}"] .score-average,
html[data-lol-skin="${skin.id}"] .profile-tier-normal,
html[data-lol-skin="${skin.id}"] .profile-average,
html[data-lol-skin="${skin.id}"] .tag-band-low {
  color: #93c5fd !important;
  background: rgba(59, 130, 246, 0.22) !important;
  border: 1px solid rgba(96, 165, 250, 0.34) !important;
}
html[data-lol-skin="${skin.id}"] .score-poor,
html[data-lol-skin="${skin.id}"] .profile-tier-big-pit,
html[data-lol-skin="${skin.id}"] .profile-poor,
html[data-lol-skin="${skin.id}"] .tag-danger,
html[data-lol-skin="${skin.id}"] .tag-band-disaster {
  color: #fca5a5 !important;
  background: rgba(224, 78, 88, 0.22) !important;
  border: 1px solid rgba(248, 113, 113, 0.36) !important;
}
html[data-lol-skin="${skin.id}"] .profile-tier-small-pit,
html[data-lol-skin="${skin.id}"] .tag-warn {
  color: #fcd381 !important;
  background: rgba(234, 168, 48, 0.22) !important;
  border: 1px solid rgba(245, 190, 88, 0.36) !important;
}
html[data-lol-skin="${skin.id}"] .tag-neutral {
  color: #cbd5e1 !important;
  background: rgba(148, 163, 184, 0.18) !important;
  border: 1px solid rgba(148, 163, 184, 0.3) !important;
}
html[data-lol-skin="${skin.id}"] .profile-empty {
  color: ${t.textMuted} !important;
  background: ${t.surfaceMuted} !important;
  border: 1px solid ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] .metric-elo {
  background: linear-gradient(135deg, color-mix(in srgb, ${t.prismB} 16%, ${surfaceBg}), ${surfaceBg}) !important;
  border-color: color-mix(in srgb, ${t.prismB} 38%, ${t.border}) !important;
}
html[data-lol-skin="${skin.id}"] .metric-elo strong {
  color: ${t.accentHover} !important;
}
html[data-lol-skin="${skin.id}"] .metric-action {
  background: color-mix(in srgb, ${t.accent} 18%, transparent) !important;
  border-color: color-mix(in srgb, ${t.accent} 38%, transparent) !important;
  color: ${t.accentHover} !important;
}
html[data-lol-skin="${skin.id}"] .asset-tag.augment-prismatic { color: #d8b4fe !important; }
html[data-lol-skin="${skin.id}"] .asset-tag.augment-gold { color: #fde047 !important; }
html[data-lol-skin="${skin.id}"] .asset-tag.augment-silver { color: #cbd5e1 !important; }
html[data-lol-skin="${skin.id}"] .asset-tag.augment-bronze { color: #fdba74 !important; }
html[data-lol-skin="${skin.id}"] .text-grid .augment-tag {
  background: rgba(255, 255, 255, 0.08) !important;
  border-color: rgba(255, 255, 255, 0.14) !important;
  color: #d9e2f2 !important;
}
html[data-lol-skin="${skin.id}"] .text-grid .augment-prismatic {
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.3), rgba(236, 72, 153, 0.24)) !important;
  border-color: rgba(196, 132, 252, 0.52) !important;
  color: #f3d8ff !important;
}
html[data-lol-skin="${skin.id}"] .text-grid .augment-gold {
  background: rgba(234, 179, 8, 0.22) !important;
  border-color: rgba(250, 204, 21, 0.46) !important;
  color: #fde68a !important;
}
html[data-lol-skin="${skin.id}"] .text-grid .augment-silver {
  background: rgba(148, 163, 184, 0.2) !important;
  border-color: rgba(186, 200, 216, 0.4) !important;
  color: #e2e8f0 !important;
}
html[data-lol-skin="${skin.id}"] .text-grid .augment-bronze {
  background: rgba(194, 118, 66, 0.24) !important;
  border-color: rgba(217, 146, 94, 0.44) !important;
  color: #f6c9a3 !important;
}
html[data-lol-skin="${skin.id}"] .team-header.win,
html[data-lol-skin="${skin.id}"] .match-detail-team-header.win {
  color: #93c5fd !important;
  background: rgba(56, 130, 232, 0.18) !important;
}
html[data-lol-skin="${skin.id}"] .team-header.lose,
html[data-lol-skin="${skin.id}"] .match-detail-team-header.lose {
  color: #fca5a5 !important;
  background: rgba(224, 78, 88, 0.18) !important;
}
html[data-lol-skin="${skin.id}"] .detail-rank-tag {
  background: rgba(234, 179, 8, 0.2) !important;
  border-color: rgba(250, 204, 21, 0.4) !important;
  color: #fde68a !important;
}
html[data-lol-skin="${skin.id}"] .detail-level-tag {
  background: rgba(34, 168, 114, 0.2) !important;
  border-color: rgba(72, 208, 148, 0.36) !important;
  color: #86efac !important;
}
html[data-lol-skin="${skin.id}"] .detail-rank-tag.detail-rank-unranked {
  background: rgba(148, 163, 184, 0.16) !important;
  border-color: rgba(148, 163, 184, 0.28) !important;
  color: ${t.textMuted} !important;
}
html[data-lol-skin="${skin.id}"] .game-title-popover-chip {
  background: rgba(102, 157, 246, 0.14) !important;
  border-color: rgba(102, 157, 246, 0.28) !important;
  color: #b7d3ff !important;
}
html[data-lol-skin="${skin.id}"] .game-title-popover-chip.fact {
  background: rgba(234, 179, 8, 0.16) !important;
  border-color: rgba(250, 204, 21, 0.34) !important;
  color: #fde68a !important;
}
html[data-lol-skin="${skin.id}"] .game-title-popover-score.score-excellent { color: #facc15 !important; }
html[data-lol-skin="${skin.id}"] .game-title-popover-score.score-good { color: #54d69c !important; }
html[data-lol-skin="${skin.id}"] .game-title-popover-score.score-average { color: #7bb2ff !important; }
html[data-lol-skin="${skin.id}"] .game-title-popover-score.score-poor { color: #f47670 !important; }
html[data-lol-skin="${skin.id}"] .rank-card.unavailable strong { color: #f5be58 !important; }
html[data-lol-skin="${skin.id}"] .archive-btn.danger,
html[data-lol-skin="${skin.id}"] .archive-confirm-btn.danger,
html[data-lol-skin="${skin.id}"] .studio-btn.danger {
  background: rgba(224, 78, 88, 0.16) !important;
  border-color: rgba(248, 113, 113, 0.38) !important;
  color: #fca5a5 !important;
}
html[data-lol-skin="${skin.id}"] .archive-btn.danger.solid {
  background: #c73c3c !important;
  border-color: #c73c3c !important;
  color: #ffffff !important;
}
html[data-lol-skin="${skin.id}"] .self-tag,
html[data-lol-skin="${skin.id}"] .ro-count {
  background: color-mix(in srgb, ${t.accent} 22%, ${t.surfaceMuted}) !important;
  color: ${t.accentHover} !important;
}
html[data-lol-skin="${skin.id}"] .manual-tag {
  background: color-mix(in srgb, ${t.prismB} 22%, ${t.surfaceMuted}) !important;
  color: #d8b4fe !important;
}
html[data-lol-skin="${skin.id}"] .player-chip.clickable.archived {
  border-color: rgba(72, 208, 148, 0.48) !important;
  color: #7ee8b8 !important;
}
`
    : ""

  return `${baseVars}
html[data-lol-skin="${skin.id}"] {
  color-scheme: ${skin.mode};
}
html[data-lol-skin="${skin.id}"],
html[data-lol-skin="${skin.id}"] body,
html[data-lol-skin="${skin.id}"] #app {
  background: ${hasWp ? "transparent" : t.bg} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .app-frame {
  border: 0;
}
html[data-lol-skin="${skin.id}"] .window-titlebar {
  background: ${titlebarBg} !important;
  border-bottom: 1px solid color-mix(in srgb, ${t.border} ${hasWp ? "35%" : "65%"}, transparent) !important;
  color: ${t.text} !important;
  backdrop-filter: blur(${hasWp ? Math.max(12, t.blurPx) : 0}px) saturate(1.25);
}
html[data-lol-skin="${skin.id}"] .titlebar-sub {
  color: ${t.textSecondary} !important;
}
html[data-lol-skin="${skin.id}"] .win-btn:hover {
  background: ${t.surfaceHover} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .win-btn.win-close:hover {
  background: #e53945 !important;
  color: #ffffff !important;
}
html[data-lol-skin="${skin.id}"] .app-shell {
  background: ${appBg} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .sidebar {
  background: ${sidebarBg} !important;
  border-right-color: ${t.border} !important;
  backdrop-filter: blur(${t.blurPx}px) saturate(1.3);
}
html[data-lol-skin="${skin.id}"] .side-nav {
  background: transparent !important;
}
html[data-lol-skin="${skin.id}"] .side-nav button,
html[data-lol-skin="${skin.id}"] .settings-entry,
html[data-lol-skin="${skin.id}"] .theme-entry {
  color: ${t.textSecondary} !important;
  background: transparent !important;
}
html[data-lol-skin="${skin.id}"] .side-nav .nav-history button {
  background: ${t.surfaceMuted} !important;
  color: ${t.textSecondary} !important;
}
html[data-lol-skin="${skin.id}"] .side-nav button:hover,
html[data-lol-skin="${skin.id}"] .settings-entry:hover,
html[data-lol-skin="${skin.id}"] .theme-entry:hover {
  background: ${t.surfaceHover} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .side-nav button.active,
html[data-lol-skin="${skin.id}"] .settings-entry.active {
  background: color-mix(in srgb, ${t.accent} 20%, ${t.surfaceMuted}) !important;
  color: ${t.text} !important;
  box-shadow: inset 0 0 0 1px ${t.borderStrong}, 0 0 12px -4px color-mix(in srgb, ${t.accent} 55%, transparent);
}
html[data-lol-skin="${skin.id}"] .app-version {
  color: ${t.textMuted} !important;
}
html[data-lol-skin="${skin.id}"] .brand-mark,
html[data-lol-skin="${skin.id}"] .brand strong,
html[data-lol-skin="${skin.id}"] .page-header h2,
html[data-lol-skin="${skin.id}"] .section-title,
html[data-lol-skin="${skin.id}"] .card-title,
html[data-lol-skin="${skin.id}"] .settings-section-title strong,
html[data-lol-skin="${skin.id}"] .settings-range > span b,
html[data-lol-skin="${skin.id}"] .archive-subtitle,
html[data-lol-skin="${skin.id}"] .empty-title,
html[data-lol-skin="${skin.id}"] .empty-records strong,
html[data-lol-skin="${skin.id}"] .empty-filter strong,
html[data-lol-skin="${skin.id}"] .candidate-title strong,
html[data-lol-skin="${skin.id}"] .candidate-item strong,
html[data-lol-skin="${skin.id}"] .progress-ring strong,
html[data-lol-skin="${skin.id}"] .release-notes-modal header strong,
html[data-lol-skin="${skin.id}"] .update-modal header strong,
html[data-lol-skin="${skin.id}"] .game-title-popover-heading strong,
html[data-lol-skin="${skin.id}"] .game-title-popover-main-title strong,
html[data-lol-skin="${skin.id}"] .drill-head h3,
html[data-lol-skin="${skin.id}"] .fh-info strong,
html[data-lol-skin="${skin.id}"] .archive-confirm-dialog h3,
html[data-lol-skin="${skin.id}"] .toast-content strong,
html[data-lol-skin="${skin.id}"] .ability-item div b,
html[data-lol-skin="${skin.id}"] .ability-item footer b,
html[data-lol-skin="${skin.id}"] .ability-item header strong,
html[data-lol-skin="${skin.id}"] .kda-total,
html[data-lol-skin="${skin.id}"] .asset-meta strong {
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .eyebrow,
html[data-lol-skin="${skin.id}"] .card-sub,
html[data-lol-skin="${skin.id}"] .settings-section-title span,
html[data-lol-skin="${skin.id}"] .settings-page label > span,
html[data-lol-skin="${skin.id}"] .settings-log-status,
html[data-lol-skin="${skin.id}"] .archive-path,
html[data-lol-skin="${skin.id}"] .astat span,
html[data-lol-skin="${skin.id}"] .profile-info span,
html[data-lol-skin="${skin.id}"] .ro-info span,
html[data-lol-skin="${skin.id}"] .pb-metric-label,
html[data-lol-skin="${skin.id}"] .pb-metric-sub,
html[data-lol-skin="${skin.id}"] .pb-rank-sub,
html[data-lol-skin="${skin.id}"] .pb-subhead span,
html[data-lol-skin="${skin.id}"] .pb-lb-head span,
html[data-lol-skin="${skin.id}"] .card-foot,
html[data-lol-skin="${skin.id}"] .hist-head span,
html[data-lol-skin="${skin.id}"] .hist-sub,
html[data-lol-skin="${skin.id}"] .match-summary span,
html[data-lol-skin="${skin.id}"] .rank-card span,
html[data-lol-skin="${skin.id}"] .time-cell span,
html[data-lol-skin="${skin.id}"] .kda-cell span,
html[data-lol-skin="${skin.id}"] .stat-cell span,
html[data-lol-skin="${skin.id}"] .stat-cell em,
html[data-lol-skin="${skin.id}"] .detail-row .stat-cell strong em,
html[data-lol-skin="${skin.id}"] .overview-meta span,
html[data-lol-skin="${skin.id}"] .match-detail-toolbar-main span,
html[data-lol-skin="${skin.id}"] .queue-picker span,
html[data-lol-skin="${skin.id}"] .empty-panel,
html[data-lol-skin="${skin.id}"] .empty-records,
html[data-lol-skin="${skin.id}"] .empty-filter,
html[data-lol-skin="${skin.id}"] .stats-filter-label,
html[data-lol-skin="${skin.id}"] .role-filter-label,
html[data-lol-skin="${skin.id}"] .stats-date-trigger span,
html[data-lol-skin="${skin.id}"] .stats-depth-control span,
html[data-lol-skin="${skin.id}"] .stats-date-menu label span,
html[data-lol-skin="${skin.id}"] .history-title,
html[data-lol-skin="${skin.id}"] .candidate-title span,
html[data-lol-skin="${skin.id}"] .candidate-item em,
html[data-lol-skin="${skin.id}"] .game-title-popover-heading span,
html[data-lol-skin="${skin.id}"] .game-title-popover-label,
html[data-lol-skin="${skin.id}"] .game-title-popover-footer,
html[data-lol-skin="${skin.id}"] .game-title-popover-empty,
html[data-lol-skin="${skin.id}"] .drill-head p,
html[data-lol-skin="${skin.id}"] .fh-info span,
html[data-lol-skin="${skin.id}"] .archive-confirm-dialog p,
html[data-lol-skin="${skin.id}"] .toast-content span,
html[data-lol-skin="${skin.id}"] .metric span,
html[data-lol-skin="${skin.id}"] .metric small,
html[data-lol-skin="${skin.id}"] .profile-heading span,
html[data-lol-skin="${skin.id}"] .stats-owner-heading span,
html[data-lol-skin="${skin.id}"] .ability-item div span,
html[data-lol-skin="${skin.id}"] .ability-item footer span,
html[data-lol-skin="${skin.id}"] .role-bar-tip,
html[data-lol-skin="${skin.id}"] .role-bar-meta span,
html[data-lol-skin="${skin.id}"] .table-sort,
html[data-lol-skin="${skin.id}"] .table-empty,
html[data-lol-skin="${skin.id}"] .kda-detail,
html[data-lol-skin="${skin.id}"] .champion-role,
html[data-lol-skin="${skin.id}"] .asset-meta small,
html[data-lol-skin="${skin.id}"] .detail-header span,
html[data-lol-skin="${skin.id}"] .detail-load-more,
html[data-lol-skin="${skin.id}"] .detail-load-complete {
  color: ${t.textMuted} !important;
}
html[data-lol-skin="${skin.id}"] .panel,
html[data-lol-skin="${skin.id}"] .studio-section,
html[data-lol-skin="${skin.id}"] .metric,
html[data-lol-skin="${skin.id}"] .plugin-card,
html[data-lol-skin="${skin.id}"] .fun-stats-panel,
html[data-lol-skin="${skin.id}"] .match-summary > div,
html[data-lol-skin="${skin.id}"] .match-card,
html[data-lol-skin="${skin.id}"] .match-item,
html[data-lol-skin="${skin.id}"] .live-card,
html[data-lol-skin="${skin.id}"] .team-average-card,
html[data-lol-skin="${skin.id}"] .overview-panel,
html[data-lol-skin="${skin.id}"] .overview-card,
html[data-lol-skin="${skin.id}"] .team-block,
html[data-lol-skin="${skin.id}"] .match-detail-team,
html[data-lol-skin="${skin.id}"] .queue-picker button,
html[data-lol-skin="${skin.id}"] .candidate-panel,
html[data-lol-skin="${skin.id}"] .skin-card {
  background: ${surfaceBg} !important;
  border-color: ${t.border} !important;
  color: ${t.text} !important;
  border-radius: ${t.radius};
  box-shadow: ${cardShadow} !important;
  backdrop-filter: blur(${t.blurPx}px) saturate(1.25);
}
/* 设置页保持扁平直接展示，不做圆角卡片包裹 */
html[data-lol-skin="${skin.id}"] .settings-page .settings-section {
  background: transparent !important;
  border: 0 !important;
  border-top: 1px solid ${t.border} !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .settings-page .settings-section:first-of-type {
  border-top: 0 !important;
  padding-top: 4px;
}
html[data-lol-skin="${skin.id}"] .settings-page .archive-block {
  border-top-color: ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] .rank-card {
  background: ${surfaceBg} !important;
  border-top-color: ${t.border} !important;
  border-right-color: ${t.border} !important;
  border-bottom-color: ${t.border} !important;
  color: ${t.text} !important;
  border-radius: ${t.radius};
  box-shadow: ${cardShadow} !important;
  backdrop-filter: blur(${t.blurPx}px) saturate(1.25);
}
html[data-lol-skin="${skin.id}"] .record-row {
  background: ${surfaceBg} !important;
  border-top-color: ${t.border} !important;
  border-right-color: ${t.border} !important;
  border-bottom-color: ${t.border} !important;
  color: ${t.text} !important;
  box-shadow: ${cardShadow} !important;
}
html[data-lol-skin="${skin.id}"] .record-row.win,
html[data-lol-skin="${skin.id}"] .detail-row.win,
html[data-lol-skin="${skin.id}"] .chart-row.win,
html[data-lol-skin="${skin.id}"] .recent-game.win {
  background: ${winRowBg} !important;
  border-top-color: ${winRowBorder} !important;
  border-right-color: ${winRowBorder} !important;
  border-bottom-color: ${winRowBorder} !important;
  border-left-color: ${winLeftAccent} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .record-row.lose,
html[data-lol-skin="${skin.id}"] .detail-row.lose,
html[data-lol-skin="${skin.id}"] .chart-row.lose,
html[data-lol-skin="${skin.id}"] .recent-game.loss {
  background: ${loseRowBg} !important;
  border-top-color: ${loseRowBorder} !important;
  border-right-color: ${loseRowBorder} !important;
  border-bottom-color: ${loseRowBorder} !important;
  border-left-color: ${loseLeftAccent} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .record-row.interactive:hover,
html[data-lol-skin="${skin.id}"] .detail-row:hover,
html[data-lol-skin="${skin.id}"] .chart-row:hover {
  filter: ${isDark ? "brightness(1.12)" : "saturate(1.04) brightness(0.985)"};
}
html[data-lol-skin="${skin.id}"] .drill-backdrop,
html[data-lol-skin="${skin.id}"] .match-detail-overlay,
html[data-lol-skin="${skin.id}"] .archive-confirm-backdrop {
  background: rgba(6, 9, 15, ${isDark ? "0.72" : "0.46"}) !important;
}
html[data-lol-skin="${skin.id}"] .drill-dialog,
html[data-lol-skin="${skin.id}"] .match-detail-modal,
html[data-lol-skin="${skin.id}"] .archive-confirm-dialog,
html[data-lol-skin="${skin.id}"] .release-notes-modal,
html[data-lol-skin="${skin.id}"] .update-modal,
html[data-lol-skin="${skin.id}"] .game-title-popover,
html[data-lol-skin="${skin.id}"] .icon-picker-panel {
  background: ${t.surface} !important;
  border-color: ${t.borderStrong} !important;
  color: ${t.text} !important;
  box-shadow: 0 22px 60px rgba(0, 0, 0, ${isDark ? "0.82" : "0.24"}) !important;
}
html[data-lol-skin="${skin.id}"] .toast-card {
  background: ${t.surface} !important;
  border-top-color: ${t.borderStrong} !important;
  border-right-color: ${t.borderStrong} !important;
  border-bottom-color: ${t.borderStrong} !important;
  color: ${t.text} !important;
  box-shadow: 0 18px 44px rgba(0, 0, 0, ${isDark ? "0.72" : "0.2"}) !important;
}
html[data-lol-skin="${skin.id}"] .drill-head,
html[data-lol-skin="${skin.id}"] .match-detail-toolbar {
  background: ${t.surfaceMuted} !important;
  border-bottom-color: ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] .drill-body,
html[data-lol-skin="${skin.id}"] .match-detail-body {
  background: ${t.bg} !important;
}
html[data-lol-skin="${skin.id}"] .drill-dialog .record-row.win,
html[data-lol-skin="${skin.id}"] .match-detail-modal .record-row.win {
  background: ${modalWinRowBg} !important;
}
html[data-lol-skin="${skin.id}"] .drill-dialog .record-row.lose,
html[data-lol-skin="${skin.id}"] .match-detail-modal .record-row.lose {
  background: ${modalLoseRowBg} !important;
}
html[data-lol-skin="${skin.id}"] .friend-hero-card {
  background: ${t.surfaceMuted} !important;
  border-color: ${t.border} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .friend-hero-card:hover {
  border-color: ${t.accent} !important;
  background: ${t.surfaceHover} !important;
}
html[data-lol-skin="${skin.id}"] .overview-toolbar,
html[data-lol-skin="${skin.id}"] .game-title-popover-header,
html[data-lol-skin="${skin.id}"] .game-title-popover-footer {
  background: transparent !important;
  border-color: ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] .progress-overlay {
  background: ${isDark ? "rgba(8, 10, 15, 0.72)" : "rgba(238, 244, 242, 0.72)"} !important;
}
html[data-lol-skin="${skin.id}"] .progress-ring {
  background:
    radial-gradient(circle at center, ${t.surface} 0 58%, transparent 59%),
    conic-gradient(${t.accent} var(--progress), ${t.surfaceMuted} 0deg) !important;
}
html[data-lol-skin="${skin.id}"] .record-topbar,
html[data-lol-skin="${skin.id}"] .sticky-version-bar {
  background: ${stickyBg} !important;
  border-color: ${t.border} !important;
  backdrop-filter: blur(${Math.max(14, t.blurPx)}px) saturate(1.35) !important;
  box-shadow: 0 8px 24px -10px rgba(0, 0, 0, ${isDark ? "0.6" : "0.14"}) !important;
}
html[data-lol-skin="${skin.id}"] .card-head {
  background: linear-gradient(180deg, color-mix(in srgb, ${t.accent} ${isDark ? "10%" : "6%"}, transparent) 0%, transparent 100%) !important;
  border-bottom-color: ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] .card-kicker {
  background: color-mix(in srgb, ${t.accent} 18%, ${t.surfaceMuted}) !important;
  color: ${t.accentHover} !important;
  border: 1px solid color-mix(in srgb, ${t.accent} 32%, transparent);
}
html[data-lol-skin="${skin.id}"] .pb-metric,
html[data-lol-skin="${skin.id}"] .pb-rank-row,
html[data-lol-skin="${skin.id}"] .pb-dual-col,
html[data-lol-skin="${skin.id}"] .pb-lb-box,
html[data-lol-skin="${skin.id}"] .pb-lb-row,
html[data-lol-skin="${skin.id}"] .pb-hero-tile,
html[data-lol-skin="${skin.id}"] .pb-pair-card,
html[data-lol-skin="${skin.id}"] .pb-side-box,
html[data-lol-skin="${skin.id}"] .hist-wrap,
html[data-lol-skin="${skin.id}"] .astat,
html[data-lol-skin="${skin.id}"] .profile-row,
html[data-lol-skin="${skin.id}"] .ro-card,
html[data-lol-skin="${skin.id}"] .mgr-item,
html[data-lol-skin="${skin.id}"] .profile-tags,
html[data-lol-skin="${skin.id}"] .ability-item,
html[data-lol-skin="${skin.id}"] .role-bar-row,
html[data-lol-skin="${skin.id}"] .usage-champion-chip,
html[data-lol-skin="${skin.id}"] .stats-role-filter-bar,
html[data-lol-skin="${skin.id}"] .fun-group,
html[data-lol-skin="${skin.id}"] .fun-role-quickbar,
html[data-lol-skin="${skin.id}"] .fun-row,
html[data-lol-skin="${skin.id}"] .equipment-result,
html[data-lol-skin="${skin.id}"] .augment-result,
html[data-lol-skin="${skin.id}"] .picker-trigger,
html[data-lol-skin="${skin.id}"] .picker-option,
html[data-lol-skin="${skin.id}"] .archive-auto-note,
html[data-lol-skin="${skin.id}"] .pb-tab-summary,
html[data-lol-skin="${skin.id}"] .pb-side-joke,
html[data-lol-skin="${skin.id}"] .pb-empty,
html[data-lol-skin="${skin.id}"] .archive-empty,
html[data-lol-skin="${skin.id}"] .ro-empty,
html[data-lol-skin="${skin.id}"] .plugin-manager,
html[data-lol-skin="${skin.id}"] .player-chip,
html[data-lol-skin="${skin.id}"] .load-more-sentinel,
html[data-lol-skin="${skin.id}"] .loading-pill,
html[data-lol-skin="${skin.id}"] .stats-filter-tag,
html[data-lol-skin="${skin.id}"] .candidate-item,
html[data-lol-skin="${skin.id}"] .active-skin-pill,
html[data-lol-skin="${skin.id}"] .wp-slider,
html[data-lol-skin="${skin.id}"] .wp-tile,
html[data-lol-skin="${skin.id}"] .recent-empty {
  background: ${mutedBg} !important;
  border-color: ${t.border} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .ro-card.customized {
  border-color: ${t.accent} !important;
  background: color-mix(in srgb, ${t.accent} 14%, ${t.surfaceMuted}) !important;
}
html[data-lol-skin="${skin.id}"] .role-bar-track {
  background: ${isDark ? "rgba(255, 255, 255, 0.08)" : "#eaf1ef"} !important;
}
html[data-lol-skin="${skin.id}"] .role-bar-clickable.active {
  border-color: var(--role-color) !important;
  background: color-mix(in srgb, var(--role-color) ${isDark ? "18%" : "10%"}, ${t.surfaceMuted}) !important;
}
html[data-lol-skin="${skin.id}"] .pb-rank-title-line strong,
html[data-lol-skin="${skin.id}"] .pb-subhead strong,
html[data-lol-skin="${skin.id}"] .pb-lb-head strong,
html[data-lol-skin="${skin.id}"] .pb-lb-name,
html[data-lol-skin="${skin.id}"] .pb-hero-tile strong,
html[data-lol-skin="${skin.id}"] .pb-pair-info strong,
html[data-lol-skin="${skin.id}"] .hist-head strong,
html[data-lol-skin="${skin.id}"] .hist-val,
html[data-lol-skin="${skin.id}"] .hist-label,
html[data-lol-skin="${skin.id}"] .astat strong,
html[data-lol-skin="${skin.id}"] .profile-info strong,
html[data-lol-skin="${skin.id}"] .ro-info strong,
html[data-lol-skin="${skin.id}"] .role-bar-head strong,
html[data-lol-skin="${skin.id}"] .metric strong,
html[data-lol-skin="${skin.id}"] .match-summary strong,
html[data-lol-skin="${skin.id}"] .rank-card strong,
html[data-lol-skin="${skin.id}"] .time-cell strong,
html[data-lol-skin="${skin.id}"] .time-cell em,
html[data-lol-skin="${skin.id}"] .kda-cell strong,
html[data-lol-skin="${skin.id}"] .stat-cell strong,
html[data-lol-skin="${skin.id}"] .detail-row .stat-cell strong,
html[data-lol-skin="${skin.id}"] .detail-player-name,
html[data-lol-skin="${skin.id}"] .champion-cell > span,
html[data-lol-skin="${skin.id}"] .chart-bar b,
html[data-lol-skin="${skin.id}"] .stats-date-trigger strong,
html[data-lol-skin="${skin.id}"] .stats-owner-heading strong,
html[data-lol-skin="${skin.id}"] .history-open strong,
html[data-lol-skin="${skin.id}"] .recent-kda strong,
html[data-lol-skin="${skin.id}"] .tone-default {
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .tone-accent { color: ${t.accent} !important; }
html[data-lol-skin="${skin.id}"] .tone-green { color: ${isDark ? "#54d69c" : "#148357"} !important; }
html[data-lol-skin="${skin.id}"] .tone-red { color: ${isDark ? "#f47670" : "#c73c3c"} !important; }
html[data-lol-skin="${skin.id}"] .tone-amber { color: ${isDark ? "#f5be58" : "#c77714"} !important; }
html[data-lol-skin="${skin.id}"] .tone-purple { color: ${isDark ? "#b798ff" : "#6d35d1"} !important; }
html[data-lol-skin="${skin.id}"] .tone-blue { color: ${isDark ? "#7bb2ff" : "#2663c7"} !important; }

html[data-lol-skin="${skin.id}"] .record-tabs button,
html[data-lol-skin="${skin.id}"] .queue-tabs button,
html[data-lol-skin="${skin.id}"] .drill-tabs button,
html[data-lol-skin="${skin.id}"] .v-pill,
html[data-lol-skin="${skin.id}"] .c-pill,
html[data-lol-skin="${skin.id}"] .pb-pill,
html[data-lol-skin="${skin.id}"] .role-filter-pill,
html[data-lol-skin="${skin.id}"] .stats-filter-clear,
html[data-lol-skin="${skin.id}"] .fun-role-chip,
html[data-lol-skin="${skin.id}"] .ro-pills button,
html[data-lol-skin="${skin.id}"] .ro-reset-btn,
html[data-lol-skin="${skin.id}"] .tool-tabs button,
html[data-lol-skin="${skin.id}"] .stats-table-tabs button,
html[data-lol-skin="${skin.id}"] .augment-rarity-filters button,
html[data-lol-skin="${skin.id}"] .archive-btn,
html[data-lol-skin="${skin.id}"] .studio-btn,
html[data-lol-skin="${skin.id}"] .wp-kind-pills button,
html[data-lol-skin="${skin.id}"] .mgr-btn,
html[data-lol-skin="${skin.id}"] .refresh-tab,
html[data-lol-skin="${skin.id}"] .hidden-rating-button,
html[data-lol-skin="${skin.id}"] .data-filter-button,
html[data-lol-skin="${skin.id}"] .chart-metric-tabs button,
html[data-lol-skin="${skin.id}"] .overview-actions .ability-toggle,
html[data-lol-skin="${skin.id}"] .overview-actions .chart-toggle,
html[data-lol-skin="${skin.id}"] .match-detail-close,
html[data-lol-skin="${skin.id}"] .drill-close,
html[data-lol-skin="${skin.id}"] .drill-back,
html[data-lol-skin="${skin.id}"] .archive-confirm-btn,
html[data-lol-skin="${skin.id}"] .detail-header button,
html[data-lol-skin="${skin.id}"] .fun-stats-entry button,
html[data-lol-skin="${skin.id}"] .return-search,
html[data-lol-skin="${skin.id}"] .history-open,
html[data-lol-skin="${skin.id}"] .settings-actions button:last-child,
html[data-lol-skin="${skin.id}"] .release-notes-secondary {
  background: ${t.surfaceMuted} !important;
  border-color: ${t.border} !important;
  color: ${t.textSecondary} !important;
}
html[data-lol-skin="${skin.id}"] .record-tabs button.active,
html[data-lol-skin="${skin.id}"] .queue-tabs button.active,
html[data-lol-skin="${skin.id}"] .drill-tabs button.active,
html[data-lol-skin="${skin.id}"] .v-pill.active,
html[data-lol-skin="${skin.id}"] .c-pill.active,
html[data-lol-skin="${skin.id}"] .pb-pill.active,
html[data-lol-skin="${skin.id}"] .role-filter-pill.active,
html[data-lol-skin="${skin.id}"] .fun-role-chip.active,
html[data-lol-skin="${skin.id}"] .ro-pills button.active,
html[data-lol-skin="${skin.id}"] .tool-tabs button.active,
html[data-lol-skin="${skin.id}"] .stats-table-tabs button.active,
html[data-lol-skin="${skin.id}"] .chart-metric-tabs button.active,
html[data-lol-skin="${skin.id}"] .wp-kind-pills button.active,
html[data-lol-skin="${skin.id}"] .archive-btn.primary,
html[data-lol-skin="${skin.id}"] .archive-confirm-btn.primary,
html[data-lol-skin="${skin.id}"] .studio-btn.primary,
html[data-lol-skin="${skin.id}"] .share-action,
html[data-lol-skin="${skin.id}"] .settings-actions button:first-child,
html[data-lol-skin="${skin.id}"] .overview-meta strong,
html[data-lol-skin="${skin.id}"] .overview-actions button:not(.ability-toggle):not(.chart-toggle),
html[data-lol-skin="${skin.id}"] .match-detail-analyze,
html[data-lol-skin="${skin.id}"] .match-detail-tab,
html[data-lol-skin="${skin.id}"] .search-box button,
html[data-lol-skin="${skin.id}"] .release-notes-primary,
html[data-lol-skin="${skin.id}"] .primary-action,
html[data-lol-skin="${skin.id}"] .mgr-btn.active {
  background: linear-gradient(135deg, ${t.accent}, color-mix(in srgb, ${t.prismB} 55%, ${t.accent})) !important;
  border-color: transparent !important;
  color: ${t.accentFg} !important;
  box-shadow: 0 4px 14px -3px color-mix(in srgb, ${t.accent} 58%, transparent) !important;
}
/* 复合输入容器与独立输入框统一色调，避免外白内黑 */
html[data-lol-skin="${skin.id}"] .search-box,
html[data-lol-skin="${skin.id}"] .champion-search,
html[data-lol-skin="${skin.id}"] .picker-search,
html[data-lol-skin="${skin.id}"] .friends-box,
html[data-lol-skin="${skin.id}"] .ro-search,
html[data-lol-skin="${skin.id}"] .wp-search,
html[data-lol-skin="${skin.id}"] .stats-depth-control,
html[data-lol-skin="${skin.id}"] .stats-toggle,
html[data-lol-skin="${skin.id}"] .stats-date-trigger,
html[data-lol-skin="${skin.id}"] .settings-mode-options {
  background: ${t.surfaceMuted} !important;
  border-color: ${t.border} !important;
  color: ${t.text} !important;
  box-shadow: none !important;
}
html[data-lol-skin="${skin.id}"] input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
html[data-lol-skin="${skin.id}"] select,
html[data-lol-skin="${skin.id}"] textarea {
  background: ${t.surfaceMuted} !important;
  border-color: ${t.border} !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] select option {
  background: ${t.surface};
  color: ${t.text};
}
html[data-lol-skin="${skin.id}"] .search-box input,
html[data-lol-skin="${skin.id}"] .search-box select,
html[data-lol-skin="${skin.id}"] .champion-search input,
html[data-lol-skin="${skin.id}"] .picker-search input,
html[data-lol-skin="${skin.id}"] .friends-box input,
html[data-lol-skin="${skin.id}"] .ro-search input,
html[data-lol-skin="${skin.id}"] .wp-search input,
html[data-lol-skin="${skin.id}"] .stats-depth-control input {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  color: ${t.text} !important;
}
html[data-lol-skin="${skin.id}"] .search-box .server-select {
  border-right: 1px solid ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] input::placeholder,
html[data-lol-skin="${skin.id}"] textarea::placeholder {
  color: ${t.textMuted} !important;
}
html[data-lol-skin="${skin.id}"] input[type="checkbox"],
html[data-lol-skin="${skin.id}"] input[type="radio"],
html[data-lol-skin="${skin.id}"] input[type="range"] {
  background: transparent !important;
  accent-color: ${t.accent} !important;
}
html[data-lol-skin="${skin.id}"] .pb-role-popover,
html[data-lol-skin="${skin.id}"] .hidden-rating-menu,
html[data-lol-skin="${skin.id}"] .stats-depth-menu,
html[data-lol-skin="${skin.id}"] .stats-date-menu,
html[data-lol-skin="${skin.id}"] .drawer-card {
  background: ${t.surface} !important;
  border-color: ${t.borderStrong} !important;
  color: ${t.text} !important;
  box-shadow: 0 18px 42px -12px rgba(0,0,0,${isDark ? "0.78" : "0.22"}) !important;
}
html[data-lol-skin="${skin.id}"] .hidden-rating-menu button,
html[data-lol-skin="${skin.id}"] .stats-depth-menu button,
html[data-lol-skin="${skin.id}"] .stats-date-actions button,
html[data-lol-skin="${skin.id}"] .pb-role-check {
  color: ${t.text} !important;
  background: transparent !important;
}
html[data-lol-skin="${skin.id}"] .hidden-rating-menu button:hover,
html[data-lol-skin="${skin.id}"] .stats-depth-menu button:hover,
html[data-lol-skin="${skin.id}"] .stats-date-actions button:hover,
html[data-lol-skin="${skin.id}"] .pb-role-check.checked {
  background: color-mix(in srgb, ${t.accent} 18%, ${t.surfaceMuted}) !important;
  color: ${t.accentHover} !important;
}
html[data-lol-skin="${skin.id}"] table,
html[data-lol-skin="${skin.id}"] th,
html[data-lol-skin="${skin.id}"] td {
  color: ${t.text} !important;
  border-color: ${t.border} !important;
}
html[data-lol-skin="${skin.id}"] thead th {
  background: ${t.surfaceMuted} !important;
  color: ${t.textSecondary} !important;
}
html[data-lol-skin="${skin.id}"] tbody tr:hover,
html[data-lol-skin="${skin.id}"] .champion-row:hover td,
html[data-lol-skin="${skin.id}"] .stats-entry-row:hover td,
html[data-lol-skin="${skin.id}"] .detail-load-more:hover {
  background: ${t.surfaceHover} !important;
}
/* 滚动条全站（含月度横向滚动条）与当前皮肤风格对齐 */
html[data-lol-skin="${skin.id}"] ::-webkit-scrollbar {
  width: 7px;
  height: 7px;
}
html[data-lol-skin="${skin.id}"] ::-webkit-scrollbar-track {
  background: color-mix(in srgb, ${t.surfaceMuted} 65%, transparent);
  border-radius: 999px;
}
html[data-lol-skin="${skin.id}"] ::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, ${t.accent} ${isDark ? "44%" : "36%"}, ${t.borderStrong});
  border-radius: 999px;
  border: 1px solid transparent;
  background-clip: padding-box;
}
html[data-lol-skin="${skin.id}"] ::-webkit-scrollbar-thumb:hover {
  background: linear-gradient(90deg, ${t.prismA}, ${t.prismB});
}
html[data-lol-skin="${skin.id}"] .pb-pills.scrollable::-webkit-scrollbar {
  height: 6px;
}
html[data-lol-skin="${skin.id}"] .pb-pills.scrollable::-webkit-scrollbar-track {
  background: color-mix(in srgb, ${t.surfaceMuted} 80%, transparent);
  border-radius: 999px;
}
html[data-lol-skin="${skin.id}"] .pb-pills.scrollable::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, ${t.accent} ${isDark ? "52%" : "42%"}, ${t.borderStrong});
  border-radius: 999px;
}
html[data-lol-skin="${skin.id}"] .pb-pills.scrollable::-webkit-scrollbar-thumb:hover {
  background: linear-gradient(90deg, ${t.prismA}, ${t.prismB});
}
${darkRecordExtras}
${prismRimCss}
${skin.customCss || ""}
`
}

export function applyActiveAppearance() {
  const skin = activeSkin.value
  const wp = wallpaperConfig.value
  const hasWp = wp.enabled && Boolean(wp.mediaUrl)
  const root = document.documentElement

  root.dataset.lolSkin = skin.id
  root.dataset.skinMode = skin.mode
  root.dataset.hasWallpaper = hasWp ? "true" : "false"
  applyDynamicSurfaceVars(skin, wp)

  // 原版玉青遵循原版 darkreader 开关；自带原生深/浅皮肤包时关闭 darkreader 避免二次反色
  if (skin.id === "jade-classic") {
    applyTheme(readBooleanSetting(DARK_MODE_ENABLED_KEY))
  } else {
    applyTheme(false)
  }

  let el = document.getElementById(STYLE_EL_ID) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement("style")
    el.id = STYLE_EL_ID
    document.head.appendChild(el)
  }
  const cssKey = `${skin.id}|${hasWp ? 1 : 0}`
  if (el.textContent && lastInjectedCssKey === cssKey && lastInjectedSkinRef === skin) {
    return
  }
  lastInjectedCssKey = cssKey
  lastInjectedSkinRef = skin
  el.textContent = buildSkinCss(skin, hasWp)
}

export function selectSkin(id: string) {
  activeSkinId.value = id
  persistSkinId(id)
  applyActiveAppearance()
}

export function updateWallpaperConfig(patch: Partial<WallpaperConfig>) {
  const next: WallpaperConfig = {
    ...wallpaperConfig.value,
    ...patch,
  }
  next.opacity = clampNumber(next.opacity, DEFAULT_WALLPAPER_CONFIG.opacity, 0, 1)
  next.blurPx = Math.round(clampNumber(next.blurPx, DEFAULT_WALLPAPER_CONFIG.blurPx, 0, 32))
  next.surfaceGlass = clampNumber(next.surfaceGlass, DEFAULT_WALLPAPER_CONFIG.surfaceGlass, 0.2, 1)
  next.scrim = clampNumber(next.scrim, DEFAULT_WALLPAPER_CONFIG.scrim, 0, 1)
  next.pauseOnInactive = Boolean(next.pauseOnInactive)
  wallpaperConfig.value = next

  const patchKeys = Object.keys(patch)
  const isSliderOnly =
    patchKeys.length > 0 &&
    patchKeys.every((k) => k === "opacity" || k === "blurPx" || k === "surfaceGlass" || k === "scrim")
  const isPlaybackOnly = patchKeys.length > 0 && patchKeys.every((k) => k === "pauseOnInactive")
  persistWallpaperConfig(next, isSliderOnly)
  if (!isPlaybackOnly) {
    applyActiveAppearance()
  }
}

export async function reloadCustomSkins() {
  try {
    const entries = await listCustomSkinsApi()
    const parsed: SkinPackManifest[] = []
    for (const entry of entries) {
      try {
        parsed.push(parseSkinManifest(entry.rawJson))
      } catch {
        // 跳过损坏的皮肤 JSON
      }
    }
    customSkins.value = parsed
  } catch {
    // 非 Tauri 环境或首次初始化忽略
  }
}

export async function importCustomSkinJson(rawJson: string): Promise<SkinPackManifest> {
  // 先校验前端 schema，再写入本机 skins 目录
  const preview = parseSkinManifest(rawJson)
  const saved = await saveCustomSkinApi(JSON.stringify(preview, null, 2))
  const finalManifest = parseSkinManifest(saved.rawJson)
  await reloadCustomSkins()
  selectSkin(finalManifest.id)
  return finalManifest
}

export async function removeCustomSkin(id: string) {
  await deleteCustomSkinApi(id)
  if (activeSkinId.value === id) {
    selectSkin("jade-classic")
  }
  await reloadCustomSkins()
}

export async function initAppearanceRuntime() {
  await reloadCustomSkins()
  // 如果用户之前选择了 Steam / 本地壁纸，启动时向本机流媒体服务重新签发会话 URL
  const wp = wallpaperConfig.value
  if (wp.enabled && wp.filePath) {
    try {
      const reg = await registerWallpaperFileApi(wp.filePath)
      wallpaperConfig.value = {
        ...wallpaperConfig.value,
        mediaUrl: reg.mediaUrl,
        playableKind: reg.playableKind === "video" ? "video" : "image",
      }
    } catch {
      wallpaperConfig.value = { ...wallpaperConfig.value, mediaUrl: "" }
    }
  }
  applyActiveAppearance()
}
