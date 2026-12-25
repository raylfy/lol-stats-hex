export interface SkinPackTokens {
  bg: string
  sidebar: string
  surface: string
  surfaceMuted: string
  surfaceHover: string
  border: string
  borderStrong: string
  text: string
  textSecondary: string
  textMuted: string
  accent: string
  accentHover: string
  accentFg: string
  prismA: string
  prismB: string
  prismC: string
  prismD: string
  radius: string
  blurPx: number
}

export interface SkinPackEffects {
  prismRim?: boolean
  clickRipple?: boolean
  ambientAura?: boolean
  cardSheen?: boolean
}

export interface SkinPackManifest {
  id: string
  name: string
  author: string
  version: string
  description: string
  mode: "light" | "dark"
  builtin?: boolean
  previewColors: [string, string, string, string]
  tokens: SkinPackTokens
  effects: SkinPackEffects
  customCss?: string
}

export interface WallpaperConfig {
  enabled: boolean
  sourceType: "none" | "steam" | "local"
  steamId?: string
  title?: string
  filePath: string
  mediaUrl: string
  playableKind: "video" | "image"
  opacity: number
  blurPx: number
  surfaceGlass: number
  scrim: number
  /** 切换到其他软件或窗口失焦/最小化时自动暂停动态壁纸以节省资源 */
  pauseOnInactive: boolean
  customWorkshopDir: string
}
