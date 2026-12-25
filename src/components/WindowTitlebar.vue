<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { Copy, Minus, Square, X } from "lucide-vue-next"

const props = defineProps<{
  title?: string
  connected?: boolean
  summonerLabel?: string
}>()

const isMaximized = ref(false)
let unlistenResize: (() => void) | null = null
let resizeDebounceTimer: number | null = null
let disposed = false

async function syncMaximized() {
  try {
    const win = getCurrentWindow()
    isMaximized.value = await win.isMaximized()
    document.documentElement.dataset.windowMaximized = isMaximized.value ? "true" : "false"
  } catch {
    // 非 Tauri 浏览器预览模式忽略
  }
}

async function minimizeWindow() {
  try {
    await getCurrentWindow().minimize()
  } catch {
    // ignore
  }
}

async function toggleMaximizeWindow() {
  try {
    const win = getCurrentWindow()
    await win.toggleMaximize()
    await syncMaximized()
  } catch {
    // ignore
  }
}

async function closeWindow() {
  try {
    await getCurrentWindow().close()
  } catch {
    // ignore
  }
}

onMounted(async () => {
  disposed = false
  await syncMaximized()
  if (disposed) return
  try {
    const win = getCurrentWindow()
    const unlisten = await win.onResized(() => {
      if (resizeDebounceTimer !== null) window.clearTimeout(resizeDebounceTimer)
      resizeDebounceTimer = window.setTimeout(() => {
        resizeDebounceTimer = null
        if (!disposed) void syncMaximized()
      }, 80)
    })
    if (disposed) {
      unlisten()
      return
    }
    unlistenResize = unlisten
  } catch {
    // ignore
  }
})

onUnmounted(() => {
  disposed = true
  if (resizeDebounceTimer !== null) {
    window.clearTimeout(resizeDebounceTimer)
    resizeDebounceTimer = null
  }
  unlistenResize?.()
  unlistenResize = null
})
</script>

<template>
  <header class="window-titlebar" data-tauri-drag-region @dblclick="toggleMaximizeWindow">
    <div class="titlebar-left" data-tauri-drag-region>
      <strong class="titlebar-title" data-tauri-drag-region>{{ props.title || "国服战绩分析" }}</strong>
      <template v-if="props.summonerLabel">
        <span class="titlebar-sep" data-tauri-drag-region>/</span>
        <span class="titlebar-sub" data-tauri-drag-region>{{ props.summonerLabel }}</span>
      </template>
    </div>

    <div class="titlebar-spacer" data-tauri-drag-region />

    <div class="titlebar-controls" @dblclick.stop>
      <button
        type="button"
        class="win-btn"
        aria-label="最小化"
        title="最小化"
        @click="minimizeWindow"
      >
        <Minus :size="14" />
      </button>
      <button
        type="button"
        class="win-btn"
        :aria-label="isMaximized ? '还原' : '最大化'"
        :title="isMaximized ? '还原' : '最大化'"
        @click="toggleMaximizeWindow"
      >
        <Copy v-if="isMaximized" :size="12" class="restore-icon" />
        <Square v-else :size="12" />
      </button>
      <button
        type="button"
        class="win-btn win-close"
        aria-label="关闭"
        title="关闭"
        @click="closeWindow"
      >
        <X :size="15" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.window-titlebar {
  position: relative;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 36px;
  flex: 0 0 36px;
  padding-left: 14px;
  background: transparent;
  color: #20333a;
  user-select: none;
  -webkit-user-select: none;
}

.titlebar-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: 100%;
}

.titlebar-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.01em;
  white-space: nowrap;
}

.titlebar-sep {
  opacity: 0.4;
  font-size: 12px;
  font-weight: 500;
}

.titlebar-sub {
  font-size: 12.5px;
  font-weight: 500;
  opacity: 0.82;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 300px;
}

.titlebar-spacer {
  flex: 1;
  height: 100%;
  min-width: 24px;
}

.titlebar-controls {
  display: inline-flex;
  align-items: stretch;
  height: 100%;
}

.win-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 100%;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  opacity: 0.72;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, opacity 0.14s ease;
}

.win-btn:hover {
  opacity: 1;
  background: rgba(128, 145, 170, 0.14);
}

.win-btn.win-close:hover {
  background: #e53945;
  color: #ffffff;
  opacity: 1;
}

.restore-icon {
  transform: scaleX(-1);
}
</style>
