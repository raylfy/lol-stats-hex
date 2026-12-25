<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue"
import {
  CloudDownload,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-vue-next"
import {
  deleteLocalProfile,
  exportLocalArchiveBackup,
  importLocalArchiveBackup,
  listLocalProfiles,
  localArchiveStatus,
  openArchiveDirectory,
  resetAndResyncLocalArchive,
  syncCurrentAccountArchive,
} from "../api"
import type { LocalArchiveStatus, LocalProfileSummary } from "../types"

const props = defineProps<{
  refreshToken?: number
}>()

const emit = defineEmits<{
  openOfflineProfile: [profile: LocalProfileSummary]
  imported: [message: string]
  deleted: [profile: LocalProfileSummary]
}>()

const loading = ref(false)
const syncing = ref(false)
const resetting = ref(false)
const confirmReset = ref(false)
const deletingKey = ref("")
const confirmDeleteKey = ref("")
const exporting = ref(false)
const restoring = ref(false)
const showRestoreInput = ref(false)
const restorePath = ref("")
const status = ref<LocalArchiveStatus | null>(null)
const profiles = ref<LocalProfileSummary[]>([])
const feedback = ref("")
const feedbackKind = ref<"ok" | "err">("ok")
let refreshSeq = 0

const archiveMutating = computed(
  () => syncing.value || resetting.value || restoring.value || Boolean(deletingKey.value),
)

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function profileLabel(p: LocalProfileSummary) {
  if (p.summoner.gameName && p.summoner.tagLine) {
    return `${p.summoner.gameName}#${p.summoner.tagLine}`
  }
  return p.summoner.displayName || p.puuid
}

async function refresh() {
  const seq = ++refreshSeq
  loading.value = true
  try {
    const [st, profs] = await Promise.all([localArchiveStatus(), listLocalProfiles()])
    if (seq !== refreshSeq) return
    status.value = st
    profiles.value = profs
  } catch (error) {
    if (seq !== refreshSeq) return
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (seq === refreshSeq) {
      loading.value = false
    }
  }
}

async function runSync() {
  if (archiveMutating.value) return
  syncing.value = true
  confirmReset.value = false
  feedback.value = ""
  try {
    const res = await syncCurrentAccountArchive()
    feedbackKind.value = "ok"
    const msg = `同步完成：${res.displayName} 新增 ${res.syncedGames} 局，累计已存 ${res.totalArchivedGames} 局`
    feedback.value = msg
    emit("imported", msg)
    await refresh()
  } catch (error) {
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    syncing.value = false
  }
}

async function runResetAndResync() {
  if (archiveMutating.value) return
  resetting.value = true
  confirmReset.value = false
  feedback.value = ""
  try {
    const res = await resetAndResyncLocalArchive()
    feedbackKind.value = "ok"
    const msg = `已清空旧存档并从客户端重新获取：${res.displayName} 共拉取 ${res.totalArchivedGames} 局`
    feedback.value = msg
    emit("imported", msg)
    await refresh()
  } catch (error) {
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    resetting.value = false
  }
}

async function runExportBackup() {
  if (exporting.value || archiveMutating.value) return
  exporting.value = true
  feedback.value = ""
  try {
    const res = await exportLocalArchiveBackup()
    feedbackKind.value = "ok"
    feedback.value = `备份已导出：共 ${res.matchCount} 局（${formatSize(res.sizeBytes)}）→ ${res.filePath}`
  } catch (error) {
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    exporting.value = false
  }
}

async function runRestoreBackup() {
  const path = restorePath.value.trim()
  if (!path || archiveMutating.value) return
  restoring.value = true
  feedback.value = ""
  try {
    const res = await importLocalArchiveBackup(path)
    feedbackKind.value = "ok"
    const msg = `备份恢复完成：写入 ${res.importedGames} 局，当前账号累计 ${res.totalArchivedGames} 局`
    feedback.value = msg
    restorePath.value = ""
    showRestoreInput.value = false
    emit("imported", msg)
    await refresh()
  } catch (error) {
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    restoring.value = false
  }
}

async function openFolder() {
  try {
    await openArchiveDirectory()
  } catch (error) {
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  }
}

function profileKey(p: LocalProfileSummary) {
  return `${p.sgpServerId}:${p.puuid}`
}

async function runDeleteProfile(p: LocalProfileSummary) {
  const key = profileKey(p)
  if (archiveMutating.value) return
  deletingKey.value = key
  confirmDeleteKey.value = ""
  feedback.value = ""
  try {
    const removedLinks = await deleteLocalProfile(p.puuid, p.sgpServerId)
    feedbackKind.value = "ok"
    feedback.value = `已删除存档「${profileLabel(p)}」（清理 ${removedLinks} 条对局索引）`
    emit("deleted", p)
    await refresh()
  } catch (error) {
    feedbackKind.value = "err"
    feedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    deletingKey.value = ""
  }
}

onMounted(() => {
  void refresh()
})

watch(
  () => props.refreshToken,
  () => {
    void refresh()
  },
)
</script>

<template>
  <section class="settings-section archive-section" aria-labelledby="local-archive-title">
    <div class="archive-head">
      <div class="settings-section-title">
        <span>仅存档本机登录角色 · 支持离线浏览</span>
        <strong id="local-archive-title">本地战绩存档</strong>
      </div>
      <div class="archive-head-actions">
        <button
          type="button"
          class="archive-btn primary"
          :disabled="syncing || resetting"
          @click="runSync"
        >
          <LoaderCircle v-if="syncing" class="spin" :size="14" />
          <CloudDownload v-else :size="14" />
          {{ syncing ? "同步中..." : "同步当前账号" }}
        </button>
        <button
          v-if="!confirmReset"
          type="button"
          class="archive-btn danger"
          :disabled="syncing || resetting"
          @click="confirmReset = true"
        >
          <Trash2 :size="14" />
          清空并重拉战绩
        </button>
        <template v-else>
          <button
            type="button"
            class="archive-btn danger solid"
            :disabled="resetting"
            @click="runResetAndResync"
          >
            <LoaderCircle v-if="resetting" class="spin" :size="14" />
            {{ resetting ? "重拉中..." : "确认清空并重拉" }}
          </button>
          <button type="button" class="archive-btn" :disabled="resetting" @click="confirmReset = false">
            取消
          </button>
        </template>
        <button type="button" class="archive-btn" :disabled="loading" @click="refresh">
          <LoaderCircle v-if="loading" class="spin" :size="14" />
          <RefreshCw v-else :size="14" />
          刷新
        </button>
      </div>
    </div>

    <div v-if="status" class="archive-stats">
      <div class="astat">
        <span><Database :size="13" /> 已存对局</span>
        <strong>{{ status.totalMatches.toLocaleString() }} 局</strong>
      </div>
      <div class="astat">
        <span><UserCheck :size="13" /> 已存角色</span>
        <strong>{{ status.profileCount }} 个</strong>
      </div>
      <div class="astat">
        <span><HardDrive :size="13" /> 存档体积</span>
        <strong>{{ formatSize(status.dbSizeBytes) }}</strong>
      </div>
      <div class="astat">
        <span>离线图标缓存</span>
        <strong>{{ status.cachedAssetsCount }} 个{{ status.hasStaticCache ? " · 就绪" : "" }}</strong>
      </div>
    </div>

    <div class="archive-block">
      <div class="archive-tools-row">
        <button type="button" class="archive-btn" :disabled="exporting" @click="runExportBackup">
          <LoaderCircle v-if="exporting" class="spin" :size="14" />
          <Download v-else :size="14" />
          {{ exporting ? "导出中..." : "导出备份" }}
        </button>
        <button
          type="button"
          class="archive-btn"
          @click="showRestoreInput = !showRestoreInput"
        >
          <Upload :size="14" />
          {{ showRestoreInput ? "收起恢复" : "恢复备份" }}
        </button>
        <button type="button" class="archive-btn" @click="openFolder">
          <FolderOpen :size="14" />
          打开存档目录
        </button>
      </div>

      <div v-if="showRestoreInput" class="restore-row">
        <input
          v-model="restorePath"
          type="text"
          placeholder="粘贴由本软件导出的 lol-stats-archive-*.json 备份路径"
          @keyup.enter="runRestoreBackup"
        />
        <button
          type="button"
          class="archive-btn primary"
          :disabled="restoring || !restorePath.trim()"
          @click="runRestoreBackup"
        >
          {{ restoring ? "恢复中..." : "确认恢复" }}
        </button>
      </div>

      <p v-if="status?.dbPath" class="archive-path">本机数据库：{{ status.dbPath }}</p>
      <p v-if="feedback" class="archive-feedback" :class="feedbackKind">{{ feedback }}</p>
    </div>

    <div class="archive-block">
      <div class="archive-subtitle">已存档角色</div>
      <div v-if="!profiles.length" class="archive-empty">
        暂无本地存档角色：启动游戏客户端后会自动保存你的本机账号，也可在他人战绩页点击右上角 ID 手动存档。
      </div>
      <div v-else class="profile-list">
        <div
          v-for="p in profiles"
          :key="profileKey(p)"
          class="profile-row"
        >
          <div class="profile-info">
            <strong>
              {{ profileLabel(p) }}
              <em v-if="p.isSelf" class="self-tag">本机角色</em>
              <em v-else class="manual-tag">手动存档</em>
            </strong>
            <span>{{ p.sgpServerId }} · 共 {{ p.totalGames.toLocaleString() }} 局（海斗 {{ p.hexGames.toLocaleString() }} 局）</span>
          </div>
          <div class="profile-actions">
            <button
              type="button"
              class="archive-btn primary"
              :disabled="deletingKey === profileKey(p)"
              @click="emit('openOfflineProfile', p)"
            >
              离线查看
            </button>
            <button
              v-if="confirmDeleteKey !== profileKey(p)"
              type="button"
              class="archive-btn danger"
              :disabled="Boolean(deletingKey)"
              @click="confirmDeleteKey = profileKey(p)"
            >
              <Trash2 :size="13" />
              删除
            </button>
            <template v-else>
              <button
                type="button"
                class="archive-btn danger solid"
                :disabled="deletingKey === profileKey(p)"
                @click="runDeleteProfile(p)"
              >
                <LoaderCircle v-if="deletingKey === profileKey(p)" class="spin" :size="13" />
                {{ deletingKey === profileKey(p) ? "删除中..." : "确认删除" }}
              </button>
              <button
                type="button"
                class="archive-btn"
                :disabled="deletingKey === profileKey(p)"
                @click="confirmDeleteKey = ''"
              >
                取消
              </button>
            </template>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.archive-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.archive-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.archive-head-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.archive-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.astat {
  padding: 9px 11px;
  border: 1px solid #dde4ec;
  border-radius: 7px;
  background: #f7faf9;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.astat span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #63747c;
}

.astat strong {
  font-size: 14px;
  color: #172033;
}

.archive-path {
  margin: 0;
  font-size: 11px;
  color: #788397;
  word-break: break-all;
}

.archive-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid #e4eaf0;
}

.archive-subtitle {
  font-size: 12px;
  font-weight: 700;
  color: #2f434e;
}

.archive-empty {
  padding: 10px 12px;
  border-radius: 6px;
  background: #f8fafc;
  color: #788397;
  font-size: 12px;
}

.profile-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.profile-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid #e1e7ef;
  border-radius: 7px;
  background: #fff;
}

.profile-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.profile-info strong {
  font-size: 13px;
  color: #172033;
}

.profile-info span {
  font-size: 11px;
  color: #788397;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.self-tag,
.manual-tag {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #d9e9e5;
  color: #1f4f48;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
}

.manual-tag {
  background: #e5edfb;
  color: #27539c;
}

.profile-actions {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 6px;
}

.archive-tools-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.restore-row {
  display: flex;
  gap: 8px;
}

.restore-row input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid #cfd9e2;
  border-radius: 6px;
  background: #fff;
  font-size: 12px;
}

.archive-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border: 1px solid #cad6df;
  border-radius: 6px;
  background: #f5f9f8;
  color: #214e46;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.archive-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.archive-btn.primary {
  border-color: #2e7d6b;
  background: #1f4f48;
  color: #fff;
}

.archive-btn.danger {
  border-color: #e4b6b6;
  background: #fff5f5;
  color: #b83232;
}

.archive-btn.danger.solid {
  border-color: #c73c3c;
  background: #c73c3c;
  color: #ffffff;
}

.archive-feedback {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  word-break: break-all;
}

.archive-feedback.ok {
  color: #1b8a5a;
}

.archive-feedback.err {
  color: #c7433e;
}
</style>
