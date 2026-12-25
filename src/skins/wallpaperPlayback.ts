export interface DynamicWallpaperPlaybackState {
  pauseOnInactive: boolean
  windowFocused: boolean
  pageHidden: boolean
  windowMinimized?: boolean
}

/**
 * 判断动态壁纸（视频/背景动效）当前是否应暂停以节省 CPU/GPU 资源。
 * - 窗口被最小化或页面不可见时始终暂停；
 * - 开启「使用其他软件时暂停动态壁纸」且应用失去前台焦点时暂停。
 */
export function shouldPauseDynamicWallpaper(state: DynamicWallpaperPlaybackState): boolean {
  if (state.pageHidden || state.windowMinimized) return true
  return state.pauseOnInactive && !state.windowFocused
}
