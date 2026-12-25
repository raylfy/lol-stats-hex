<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { getCurrentWindow } from "@tauri-apps/api/window"
import {
  activeSkin,
  shouldPauseDynamicWallpaper,
  wallpaperConfig,
} from "../skins/skinEngine"

interface Ripple {
  id: number
  x: number
  y: number
}

const MAX_RIPPLES = 8
const ripples = ref<Ripple[]>([])
const videoRef = ref<HTMLVideoElement | null>(null)
const cursorGlowRef = ref<HTMLElement | null>(null)
const videoFailed = ref(false)
const windowFocused = ref(typeof document === "undefined" ? true : document.hasFocus())
const pageHidden = ref(typeof document === "undefined" ? false : document.hidden)
const windowMinimized = ref(false)
let rippleSeq = 1
const rippleTimers = new Map<number, number>()
let pointerRaf = 0
let latestPointerX = -999
let latestPointerY = -999
let disposed = false
let hasNativeFocusListener = false
let unlistenFocus: (() => void) | null = null

const hasWallpaper = computed(
  () => wallpaperConfig.value.enabled && Boolean(wallpaperConfig.value.mediaUrl),
)
const isVideoWallpaper = computed(
  () => hasWallpaper.value && wallpaperConfig.value.playableKind === "video" && !videoFailed.value,
)
const isWallpaperPaused = computed(() =>
  shouldPauseDynamicWallpaper({
    pauseOnInactive: wallpaperConfig.value.pauseOnInactive,
    windowFocused: windowFocused.value,
    pageHidden: pageHidden.value,
    windowMinimized: windowMinimized.value,
  }),
)
const showAmbientAura = computed(() => Boolean(activeSkin.value.effects.ambientAura))
const showClickRipple = computed(() => Boolean(activeSkin.value.effects.clickRipple))

watch(
  () => wallpaperConfig.value.mediaUrl,
  () => {
    videoFailed.value = false
  },
)

const mediaStyle = computed(() => ({
  opacity: String(wallpaperConfig.value.opacity),
  filter: wallpaperConfig.value.blurPx > 0 ? `blur(${wallpaperConfig.value.blurPx}px) scale(1.03)` : "none",
}))

const scrimStyle = computed(() => {
  const isDark = activeSkin.value.mode === "dark"
  const alpha = wallpaperConfig.value.scrim
  return {
    background: isDark
      ? `radial-gradient(circle at 50% 25%, rgba(8,10,16,${(alpha * 0.65).toFixed(2)}), rgba(6,8,12,${Math.min(0.92, alpha + 0.18).toFixed(2)}))`
      : `radial-gradient(circle at 50% 25%, rgba(248,251,255,${(alpha * 0.72).toFixed(2)}), rgba(236,243,252,${Math.min(0.9, alpha + 0.14).toFixed(2)}))`,
  }
})

function flushPointerGlow() {
  pointerRaf = 0
  const el = cursorGlowRef.value
  if (!el) return
  if (latestPointerX > 0) {
    el.style.opacity = "1"
    el.style.transform = `translate3d(${latestPointerX - 220}px, ${latestPointerY - 220}px, 0)`
  } else {
    el.style.opacity = "0"
  }
}

function onPointerMove(e: PointerEvent) {
  if (!showAmbientAura.value || isWallpaperPaused.value) return
  latestPointerX = e.clientX
  latestPointerY = e.clientY
  if (!pointerRaf) {
    pointerRaf = window.requestAnimationFrame(flushPointerGlow)
  }
}

function onPointerDown(e: PointerEvent) {
  if (!showClickRipple.value || e.button !== 0) return
  const id = rippleSeq++
  if (ripples.value.length >= MAX_RIPPLES) {
    const oldest = ripples.value.shift()
    if (oldest) {
      const oldTimer = rippleTimers.get(oldest.id)
      if (oldTimer !== undefined) {
        window.clearTimeout(oldTimer)
        rippleTimers.delete(oldest.id)
      }
    }
  }
  ripples.value.push({ id, x: e.clientX, y: e.clientY })
  const timer = window.setTimeout(() => {
    rippleTimers.delete(id)
    ripples.value = ripples.value.filter((r) => r.id !== id)
  }, 520)
  rippleTimers.set(id, timer)
}

function hideCursorGlow() {
  if (pointerRaf) {
    window.cancelAnimationFrame(pointerRaf)
    pointerRaf = 0
  }
  latestPointerX = -999
  latestPointerY = -999
  if (cursorGlowRef.value) {
    cursorGlowRef.value.style.opacity = "0"
  }
}

function syncVideoPlayback() {
  const video = videoRef.value
  if (!video) return
  if (!isVideoWallpaper.value || isWallpaperPaused.value) {
    if (!video.paused) {
      video.pause()
    }
    return
  }
  if (video.paused) {
    void video.play().catch(() => {})
  }
}

function onVideoPlay() {
  if (isWallpaperPaused.value && videoRef.value && !videoRef.value.paused) {
    videoRef.value.pause()
  }
}

function onVisibilityChange() {
  pageHidden.value = document.hidden
  if (!document.hidden) {
    windowMinimized.value = false
  }
}

function onWindowBlur() {
  if (hasNativeFocusListener) return
  windowFocused.value = false
}

function onWindowFocus() {
  if (hasNativeFocusListener) return
  windowFocused.value = true
}

function onVideoError() {
  videoFailed.value = true
}

watch(
  [
    isWallpaperPaused,
    isVideoWallpaper,
    () => wallpaperConfig.value.mediaUrl,
    videoRef,
  ],
  () => {
    if (isWallpaperPaused.value) {
      hideCursorGlow()
    }
    syncVideoPlayback()
  },
  { flush: "post" },
)

onMounted(async () => {
  disposed = false
  window.addEventListener("pointermove", onPointerMove, { passive: true })
  window.addEventListener("pointerdown", onPointerDown, { passive: true })
  window.addEventListener("blur", onWindowBlur)
  window.addEventListener("focus", onWindowFocus)
  document.addEventListener("visibilitychange", onVisibilityChange)

  try {
    const win = getCurrentWindow()
    const [focused, minimized] = await Promise.all([
      win.isFocused().catch(() => document.hasFocus()),
      win.isMinimized().catch(() => document.hidden),
    ])
    if (disposed) return
    windowFocused.value = focused
    windowMinimized.value = minimized

    const unlisten = await win.onFocusChanged(({ payload: isFocused }) => {
      if (disposed) return
      windowFocused.value = isFocused
      if (isFocused) {
        windowMinimized.value = false
      }
    })
    if (disposed) {
      unlisten()
      return
    }
    hasNativeFocusListener = true
    unlistenFocus = unlisten
  } catch {
    // 非 Tauri 浏览器预览模式沿用 window focus/blur 与 visibilitychange
    windowFocused.value = document.hasFocus()
  }
  syncVideoPlayback()
})

onBeforeUnmount(() => {
  disposed = true
  hasNativeFocusListener = false
  unlistenFocus?.()
  unlistenFocus = null
  window.removeEventListener("pointermove", onPointerMove)
  window.removeEventListener("pointerdown", onPointerDown)
  window.removeEventListener("blur", onWindowBlur)
  window.removeEventListener("focus", onWindowFocus)
  document.removeEventListener("visibilitychange", onVisibilityChange)
  if (pointerRaf) {
    window.cancelAnimationFrame(pointerRaf)
    pointerRaf = 0
  }
  for (const timer of rippleTimers.values()) {
    window.clearTimeout(timer)
  }
  rippleTimers.clear()
})
</script>

<template>
  <!-- Wallpaper Backdrop (behind .app-shell) -->
  <div v-if="hasWallpaper" class="wp-backdrop" :class="{ 'is-paused': isWallpaperPaused }" aria-hidden="true">
    <video
      v-if="wallpaperConfig.playableKind === 'video' && !videoFailed"
      ref="videoRef"
      :key="wallpaperConfig.mediaUrl"
      class="wp-media"
      :src="wallpaperConfig.mediaUrl"
      :style="mediaStyle"
      :autoplay="!isWallpaperPaused"
      loop
      muted
      playsinline
      @loadeddata="syncVideoPlayback"
      @play="onVideoPlay"
      @error="onVideoError"
    />
    <img
      v-else-if="wallpaperConfig.playableKind !== 'video'"
      class="wp-media"
      :src="wallpaperConfig.mediaUrl"
      :style="mediaStyle"
      alt=""
    />
    <div class="wp-scrim" :style="scrimStyle" />
  </div>

  <!-- Obsidian Prism Ambient Aura -->
  <div v-if="showAmbientAura" class="prism-aura-layer" :class="{ 'is-paused': isWallpaperPaused }" aria-hidden="true">
    <div class="prism-orb orb-1" />
    <div class="prism-orb orb-2" />
    <div ref="cursorGlowRef" class="prism-cursor-glow" style="opacity: 0" />
  </div>

  <!-- Click Ripple Layer -->
  <div v-if="showClickRipple && ripples.length" class="prism-ripple-layer" aria-hidden="true">
    <span
      v-for="r in ripples"
      :key="r.id"
      class="prism-ripple"
      :style="{ left: `${r.x}px`, top: `${r.y}px` }"
    />
  </div>
</template>

<style scoped>
.wp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.wp-media {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.wp-scrim {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

.prism-aura-layer {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.wp-backdrop.is-paused *,
.prism-aura-layer.is-paused * {
  animation-play-state: paused !important;
}

.prism-orb {
  position: absolute;
  border-radius: 999px;
  filter: blur(88px);
  opacity: 0.19;
  will-change: transform;
}

.prism-orb.orb-1 {
  width: 460px;
  height: 460px;
  top: -150px;
  right: -90px;
  background: radial-gradient(circle, var(--lol-prism-a, #4285f4), var(--lol-prism-b, #9b72cb) 65%, transparent);
}

.prism-orb.orb-2 {
  width: 380px;
  height: 380px;
  bottom: -140px;
  left: 80px;
  background: radial-gradient(circle, var(--lol-prism-c, #ea4335), var(--lol-prism-d, #fbbc04) 65%, transparent);
  opacity: 0.13;
}

.prism-cursor-glow {
  position: fixed;
  top: 0;
  left: 0;
  width: 440px;
  height: 440px;
  border-radius: 999px;
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--lol-prism-a, #4285f4) 16%, transparent) 0%,
    color-mix(in srgb, var(--lol-prism-b, #9b72cb) 8%, transparent) 42%,
    transparent 70%
  );
  pointer-events: none;
  transition: transform 0.08s linear;
}

.prism-ripple-layer {
  position: fixed;
  inset: 0;
  z-index: 9998;
  pointer-events: none;
  overflow: hidden;
}

.prism-ripple {
  position: fixed;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top: -7px;
  border-radius: 999px;
  border: 1.5px solid var(--lol-prism-a, #669df6);
  box-shadow: 0 0 12px color-mix(in srgb, var(--lol-prism-b, #9b72cb) 60%, transparent);
  animation: prismRippleOut 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

@keyframes prismRippleOut {
  0% {
    transform: scale(0.8);
    opacity: 0.85;
  }
  100% {
    transform: scale(5.6);
    opacity: 0;
  }
}
</style>
