<template>
  <!--
    单词小窗口：词汇宇宙同款的单词详解（详情 + 词族笔记）。长按单词就打开（v-word-popup），
    右上角的星图按钮去词汇宇宙里看这个词在星图里的位置。App.vue 里挂一个，全应用共用。
  -->
  <UiDialog :open="!!wordPopup.word" :title="item?.word || wordPopup.word" width="760px" @close="closeWordPopup">
    <template #tools>
      <div v-if="item" class="seg wup-seg">
        <button :class="{ on: tab === 'detail' }" @click="tab = 'detail'">详情</button>
        <button :class="{ on: tab === 'note' }" @click="tab = 'note'">笔记</button>
      </div>
      <button class="ui-icon-btn" title="在词汇宇宙里看" @click="openInUniverse(item?.word || wordPopup.word)"><i class="ri-planet-line"></i></button>
    </template>
    <div class="wup-body">
      <span v-if="loading" class="ui-spin"></span>
      <template v-else-if="item">
        <WordDetailModal
          v-if="tab === 'detail'"
          :key="item.id"
          :word="item"
          inline
          @close="closeWordPopup"
          @search="openWordPopup"
          @filter-family="openInUniverse"
          @open-morpheme="openMorpheme"
        />
        <FamilyNotePanel v-else :words="wordStore.words" :word="item" @pick="openWordPopup" />
      </template>
      <EmptyState v-else />
    </div>
  </UiDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useWordStore } from '@/shared/stores/wordStore'
import { wordPopup, openWordPopup, closeWordPopup } from '@/shared/core/wordPopup'
import WordDetailModal from '@/apps/word-core/components/WordDetailModal.vue'
import FamilyNotePanel from '@/apps/study/components/FamilyNotePanel.vue'

const router = useRouter()
const wordStore = useWordStore()
const tab = ref<'detail' | 'note'>('detail')
const loading = ref(false)

/** 按原词找；找不到试试去掉常见词尾（划线划的可能是 contributed、innovations） */
function find(word: string) {
  const low = word.toLowerCase()
  const all = wordStore.words
  const hit = all.find(w => w.word.toLowerCase() === low)
  if (hit) return hit
  for (const s of [low.replace(/ies$/, 'y'), low.replace(/(es|s)$/, ''), low.replace(/ed$/, ''), low.replace(/ed$/, 'e'), low.replace(/ing$/, ''), low.replace(/ing$/, 'e')]) {
    if (s === low) continue
    const h = all.find(w => w.word.toLowerCase() === s)
    if (h) return h
  }
  return null
}
const item = computed(() => (wordPopup.word ? find(wordPopup.word) : null))

watch(() => wordPopup.word, async w => {
  if (!w) return
  tab.value = 'detail'
  if (!wordStore.words.length) {
    loading.value = true
    try { await wordStore.loadWords() } finally { loading.value = false }
  }
  // 词根词缀、构词逻辑缺着的，WordDetailModal 打开时自己会补
})

function openInUniverse(word?: string) {
  const w = String(word || '').trim()
  closeWordPopup()
  router.push(w ? { path: '/universe', query: { word: w } } : '/universe')
}
function openMorpheme(form: string) {
  closeWordPopup()
  router.push({ path: '/universe', query: { morpheme: form } })
}
</script>

<style scoped>
.wup-seg { margin-right: auto; }
.wup-body { min-height: 240px; max-height: 72vh; overflow-y: auto; display: flex; flex-direction: column; }
.wup-body > .ui-spin { margin: var(--space-xl) auto; }
</style>
