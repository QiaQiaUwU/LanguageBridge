<template>
  <div class="modal-overlay" :class="{ inline }" @click.self="!inline && emit('close')">
    <div class="modal-content">
      <div class="modal-header">
        <div class="word-info">
          <h2>{{ word.word }}</h2>
          <span class="phonetic">{{ word.phonetic || '' }}</span>
          <span v-if="word.level" class="level-badge">{{ word.level }}</span>
          <span v-if="word.source && word.source !== '英语词汇可视化学习系统'" class="source-badge">{{ word.source }}</span>
        </div>
        <div class="header-actions">
          <button class="edit-toggle-btn" @click="editing ? cancelEdit() : startEdit()">{{ editing ? '取消' : '编辑' }}</button>
          <CloseButton class="close-btn" @click="emit('close')" />
        </div>
      </div>

      <div class="tab-nav">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          :class="['tab-btn', { active: activeTab === tab.id }]"
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="modal-body" :key="activeTab">
        <div v-if="activeTab === 'basic'" class="tab-content">
          <div v-if="editing" class="detail-block edit-block">
            <h4 class="block-title">编辑</h4>
            <label class="edit-label">音标</label>
            <input v-model="editDraft.phonetic" class="edit-input" placeholder="音标" />
            <label class="edit-label">词性及释义</label>
            <div class="edit-meaning-row" v-for="(m, i) in editDraft.meanings" :key="i">
              <input v-model="m.partOfSpeech" class="edit-input pos-input" placeholder="词性" />
              <input v-model="m.chinese" class="edit-input" placeholder="中文释义" />
              <CloseButton class="edit-del-row" @click="editDraft.meanings.splice(i, 1)" small />
            </div>
            <button class="ghost-btn small" @click="editDraft.meanings.push({ chinese: '', partOfSpeech: '' })" title="添加释义">＋</button>
            <div class="edit-actions">
              <button class="dark-btn" @click="saveEdit">保存</button>
            </div>
          </div>

          <div v-if="!editing && word.phonetic" class="detail-block">
            <h4 class="block-title">发音</h4>
            <div class="pronunciation-row">
              <span class="pronunciation-text">{{ word.phonetic }}</span>
              <button
                :class="['speak-btn', { speaking: isSpeaking }]"
                @click="playAudio"
                title="播放发音"
              >
                {{ isSpeaking ? '||' : '>>' }}
              </button>
            </div>
          </div>

          <div v-if="!editing && word.meanings?.length" class="detail-block">
            <h4 class="block-title">词性及释义</h4>
            <div class="definitions-list">
              <div v-for="(meaning, idx) in word.meanings" :key="idx" class="definition-item">
                <span class="pos-tag">{{ meaning.partOfSpeech }}</span>
                <div class="definition-content">
                  <p class="definition-zh">{{ meaning.chinese }}</p>
                  <p v-if="meaning.english" class="definition-en">{{ meaning.english }}</p>
                </div>
              </div>
            </div>
          </div>

          <div v-if="hasMorphology" class="detail-block">
            <h4 class="block-title">形态变化</h4>
            <div class="morphology-grid">
              <div v-if="word.morphology?.plural" class="morph-item">
                <span class="morph-label">复数</span>
                <span class="morph-value">{{ word.morphology.plural }}</span>
              </div>
              <div v-if="word.morphology?.past_tense" class="morph-item">
                <span class="morph-label">过去式</span>
                <span class="morph-value">{{ word.morphology.past_tense }}</span>
              </div>
              <div v-if="word.morphology?.past_participle" class="morph-item">
                <span class="morph-label">过去分词</span>
                <span class="morph-value">{{ word.morphology.past_participle }}</span>
              </div>
              <div v-if="word.morphology?.present_participle" class="morph-item">
                <span class="morph-label">现在分词</span>
                <span class="morph-value">{{ word.morphology.present_participle }}</span>
              </div>
              <div v-if="word.morphology?.third_person" class="morph-item">
                <span class="morph-label">第三人称单数</span>
                <span class="morph-value">{{ word.morphology.third_person }}</span>
              </div>
              <div v-if="word.morphology?.comparative" class="morph-item">
                <span class="morph-label">比较级</span>
                <span class="morph-value">{{ word.morphology.comparative }}</span>
              </div>
              <div v-if="word.morphology?.superlative" class="morph-item">
                <span class="morph-label">最高级</span>
                <span class="morph-value">{{ word.morphology.superlative }}</span>
              </div>
            </div>
          </div>

          <div v-if="hasMorphemes || word.formation || filling" class="detail-block">
            <h4 class="block-title">词根词缀<span v-if="filling" class="ui-spin sm" title="补全中"></span></h4>
            <div class="morpheme-row">
              <template v-for="(part, key) in morphemeParts" :key="key">
                <span
                  v-if="part"
                  class="morpheme-part"
                  :class="[key, { clickable: true }]"
                  title="看这个词根的笔记"
                  @click="emit('open-morpheme', part.form)"
                >
                  <span class="mp-form">{{ part.form }}</span>
                  <span v-if="part.meaning" class="mp-meaning">{{ part.meaning }}</span>
                  <span class="mp-kind">{{ key === 'prefix' ? '前缀' : key === 'root' ? '词根' : '后缀' }}</span>
                </span>
              </template>
            </div>
            <!-- 构词逻辑：这几个零件怎么拼出现在的意思 -->
            <p v-if="word.formation" class="block-text formation">{{ word.formation }}</p>
          </div>

          <div v-if="word.etymology" class="detail-block">
            <h4 class="block-title">词源学</h4>
            <p class="block-text">{{ word.etymology }}</p>
          </div>

          <div v-if="word.memory_tips" class="detail-block highlight">
            <h4 class="block-title">记忆方法</h4>
            <p class="block-text">{{ word.memory_tips }}</p>
          </div>
        </div>

        <!-- 笔记：这个词所有的笔记一条一条列出来（AI 讲解、手写、练习笔记、阅读时划线写的） -->
        <div v-if="activeTab === 'notes'" class="tab-content">
          <div class="detail-block">
            <textarea v-model="noteDraft" class="wn-input" rows="3" placeholder="笔记"></textarea>
            <div class="wn-acts"><button class="dark-btn small" :disabled="!noteDraft.trim() || noteSaving" @click="addNote">保存</button></div>
          </div>
          <EmptyState v-if="!shownNotes.length" />
          <div v-for="n in shownNotes" :key="n.key" class="detail-block wn-item">
            <div class="wn-meta">
              <span class="wn-src">{{ n.source }}</span>
              <span v-if="n.articleTitle" class="wn-art">《{{ n.articleTitle }}》</span>
              <span class="wn-time">{{ fmtNoteTime(n.at) }}</span>
              <CloseButton v-if="n.deletable" small title="删除" @click="delNote(n.key)" />
            </div>
            <p class="block-text wn-text">{{ n.text }}</p>
          </div>
        </div>

        <div v-if="activeTab === 'usage'" class="tab-content">
          <div v-if="word.detailed_explanation" class="detail-block">
            <h4 class="block-title">详细解释</h4>
            <p class="block-text">{{ word.detailed_explanation }}</p>
          </div>

          <div v-if="word.common_phrases?.length" class="detail-block">
            <h4 class="block-title">常用短语</h4>
            <div class="phrases-list">
              <div v-for="(phrase, idx) in word.common_phrases" :key="idx" class="phrase-item">
                <div class="phrase-main">
                  <span class="phrase-en">{{ phrase.phrase_en }}</span>
                  <button class="speak-btn-sm" @click="speakText(phrase.phrase_en)">&gt;&gt;</button>
                </div>
                <span class="phrase-zh">{{ phrase.phrase_zh }}</span>
                <div v-if="phrase.example_en" class="phrase-example">
                  <p class="example-en">{{ phrase.example_en }}</p>
                  <p v-if="phrase.example_zh" class="example-zh">{{ phrase.example_zh }}</p>
                </div>
              </div>
            </div>
          </div>

          <div v-if="hasExamples" class="detail-block">
            <h4 class="block-title">例句</h4>
            <div class="examples-list">
              <template v-for="(meaning, mIdx) in word.meanings" :key="'m'+mIdx">
                <div v-for="(ex, idx) in (meaning.examples || [])" :key="'e'+idx" class="example-item">
                  <span class="example-num">{{ mIdx * 10 + idx + 1 }}</span>
                  <div class="example-content">
                    <p class="example-en">
                      {{ ex }}
                      <button class="speak-btn-sm" @click="speakText(ex)">&gt;&gt;</button>
                    </p>
                  </div>
                </div>
              </template>
              <div v-for="(sent, idx) in (word.example_sentences || [])" :key="'s'+idx" class="example-item">
                <span class="example-num">{{ idx + 1 }}</span>
                <div class="example-content">
                  <p class="example-en">
                    {{ sent.en }}
                    <button class="speak-btn-sm" @click="speakText(sent.en)">&gt;&gt;</button>
                  </p>
                  <p class="example-zh">{{ sent.zh }}</p>
                  <p v-if="sent.note" class="example-note">{{ sent.note }}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="activeTab === 'relations'" class="tab-content">
          <div v-if="word.word_family?.length" class="detail-block">
            <h4 class="block-title">同根词</h4>
            <div class="related-words">
              <span
                v-for="(w, idx) in word.word_family"
                :key="idx"
                class="related-word family"
              >
                <span @click="searchWord(w)">{{ w }}</span>
                <button class="mini-speak" @click.stop="speakText(w)" title="发音">
                  <svg viewBox="0 0 24 24" width="12" height="12"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
                </button>
              </span>
            </div>
          </div>

          <div v-if="hasSynonyms" class="detail-block">
            <h4 class="block-title">近义词</h4>
            <div class="synonyms-list">
              <div v-for="(syn, idx) in allSynonyms" :key="idx" class="synonym-item">
                <div class="synonym-header">
                  <span class="synonym-word" @click="searchWord(syn.word || syn)">{{ typeof syn === 'string' ? syn : syn.word }}</span>
                  <button class="speak-btn-sm" @click="speakText(typeof syn === 'string' ? syn : syn.word)" title="发音">
                    <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
                  </button>
                </div>
                <p v-if="typeof syn !== 'string' && syn.difference" class="synonym-difference">
                  <span class="diff-label">区别：</span>
                  {{ syn.difference }}
                </p>
              </div>
            </div>
          </div>

          <div v-if="word.antonyms?.length" class="detail-block">
            <h4 class="block-title">反义词</h4>
            <div class="related-words">
              <span
                v-for="(ant, idx) in word.antonyms"
                :key="idx"
                class="related-word antonym"
              >
                <span @click="searchWord(ant.word)">{{ ant.word }}</span>
                <button class="mini-speak" @click.stop="speakText(ant.word)" title="发音">
                  <svg viewBox="0 0 24 24" width="12" height="12"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
                </button>
                <span v-if="ant.note" class="word-note">({{ ant.note }})</span>
              </span>
            </div>
          </div>

          <div v-if="word.meanings?.some(m => m.synonyms?.length)" class="detail-block">
            <h4 class="block-title">释义中的近义词</h4>
            <div class="related-words">
              <template v-for="(meaning, idx) in word.meanings" :key="idx">
                <span v-for="syn in meaning.synonyms" :key="syn" class="related-word synonym">
                  <span @click="searchWord(syn)">{{ syn }}</span>
                  <button class="mini-speak" @click.stop="speakText(syn)" title="发音">
                    <svg viewBox="0 0 24 24" width="12" height="12"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
                  </button>
                </span>
              </template>
            </div>
          </div>
        </div>

        <div v-if="activeTab === 'learning'" class="tab-content">
          <div class="learning-stats">
            <div class="stat-card">
              <span class="stat-label">熟悉度</span>
              <div class="stat-bar">
                <div class="stat-fill" :style="{ width: word.learningRecord?.familiarity + '%' }"></div>
              </div>
              <span class="stat-value">{{ word.learningRecord?.familiarity || 0 }}%</span>
            </div>
            <div class="stat-card">
              <span class="stat-label">复习次数</span>
              <span class="stat-value large">{{ word.learningRecord?.reviewCount || 0 }}</span>
            </div>
            <div class="stat-card">
              <span class="stat-label">上次复习</span>
              <span class="stat-value">{{ formatDate(word.learningRecord?.lastReview) }}</span>
            </div>
            <div class="stat-card">
              <span class="stat-label">下次复习</span>
              <span class="stat-value">{{ formatDate(nextReviewDate) }}</span>
            </div>
          </div>

          <div v-if="word.tags?.length" class="detail-block">
            <h4 class="block-title">标签</h4>
            <div class="tag-list">
              <span v-for="tag in word.tags" :key="tag" class="tag-chip">{{ tag }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn secondary" @click="emit('close')">关闭</button>
        <button v-if="familySize > 1" class="btn secondary" @click="emit('filter-family', props.word.word)">
          筛出词族（{{ familySize }}）
        </button>
        <button class="btn" @click="playAudio">
          {{ isSpeaking ? '停止' : '发音' }}
        </button>
        <button class="btn primary" @click="markAsMemorized">
          {{ isMemorized ? '已掌握' : '标记为已掌握' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { realMorphemes } from '@/shared/core/wordFamily'
import { ensureMorphology } from '@/shared/core/wordPopup'
import { ref, computed, watch } from 'vue'
import { collectWordNotes, addWordNote, removeWordNote } from '@/shared/core/wordNotes'
import type { WordItem } from '@/shared/types/WordItem'
import { playWord, playSentence, stopAll } from '@/shared/core/audio'
import { useWordStore } from '@/shared/stores/wordStore'
import { nextReviewOf } from '@/shared/core/fsrs'

const wordStore = useWordStore()

const props = defineProps<{
  word: WordItem
  inline?: boolean
}>()

const emit = defineEmits<{
  close: []
  memorize: [id: string]
  search: [word: string]
  'filter-family': [word: string]
  /** 点拆词里的前缀 / 词根 / 后缀：去看这个词素的笔记 */
  'open-morpheme': [form: string]
}>()

const tabs = [
  { id: 'basic', label: '基础信息' },
  { id: 'usage', label: '用法示例' },
  { id: 'relations', label: '词汇关系' },
  { id: 'learning', label: '学习记录' },
  { id: 'notes', label: '笔记' },
]
const activeTab = ref('basic')

/* ---------- 笔记 ---------- */

/** 阅读助手的文章（划线上写的笔记在里面）；用到时才去加载，不拖慢打开详情 */
const readerArticles = ref<any[]>([])
async function loadReaderArticles() {
  try {
    const { useReaderStore } = await import('@/apps/reading-assistant/stores/readerStore')
    const rs: any = useReaderStore()
    if (!rs.articles?.length && typeof rs.loadArticles === 'function') await rs.loadArticles()
    readerArticles.value = rs.articles || []
  } catch { readerArticles.value = [] }
}
watch(activeTab, t => { if (t === 'notes') void loadReaderArticles() }, { immediate: true })
const liveWord = computed(() => wordStore.words.find(w => w.id === props.word.id) || props.word)
const shownNotes = computed(() => collectWordNotes(liveWord.value, readerArticles.value))
const noteDraft = ref('')
const noteSaving = ref(false)
async function addNote() {
  if (!noteDraft.value.trim()) return
  noteSaving.value = true
  try {
    await addWordNote(wordStore, props.word.word, { text: noteDraft.value, source: '手写' })
    noteDraft.value = ''
  } finally { noteSaving.value = false }
}
async function delNote(id: string) {
  if (!confirm('删除这条笔记？')) return
  await removeWordNote(wordStore, props.word.id, id)
}
function fmtNoteTime(at: string) {
  if (!at) return ''
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const editing = ref(false)
const editDraft = ref<{ phonetic: string; meanings: { chinese: string; partOfSpeech: string; english?: string }[] }>({
  phonetic: '',
  meanings: []
})
function startEdit() {
  editDraft.value = {
    phonetic: props.word.phonetic || '',
    meanings: (props.word.meanings?.length ? props.word.meanings : [{ chinese: '', partOfSpeech: '' }]).map(m => ({ ...m }))
  }
  editing.value = true
}
function cancelEdit() {
  editing.value = false
}
async function saveEdit() {
  const meanings = editDraft.value.meanings.filter(m => m.chinese.trim() || m.partOfSpeech.trim())
  await wordStore.updateWordFields(props.word.id, {
    phonetic: editDraft.value.phonetic.trim(),
    meanings: meanings.length ? meanings : [{ chinese: '', partOfSpeech: '' }]
  })
  editing.value = false
}

const isSpeaking = ref(false)
/**
 * 下次复习：读 FSRS 的卡片，没有卡片才回退到词条上那份。
 * 之前直接读 word.learningRecord.nextReview，那是听写那套固定间隔表写的，
 * 跟今日复习实际挑词用的 FSRS 排期不是一回事。
 */
const nextReviewDate = computed(() => nextReviewOf(props.word))

const isMemorized = computed(() => (props.word.learningRecord?.familiarity || 0) >= 80)

const hasMorphology = computed(() => {
  const m = props.word.morphology
  return m && Object.values(m).some(v => v)
})

const hasExamples = computed(() => {
  return (
    props.word.meanings?.some(m => m.examples?.length) ||
    (props.word.example_sentences?.length ?? 0) > 0
  )
})

const allSynonyms = computed(() => {
  const syns: any[] = []
  if (props.word.synonyms) {
    syns.push(...props.word.synonyms)
  }
  props.word.meanings?.forEach(m => {
    if (m.synonyms) {
      syns.push(...m.synonyms)
    }
  })
  return syns
})

const hasSynonyms = computed(() => allSynonyms.value.length > 0)

function playAudio() {
  if (isSpeaking.value) {
    stopAudio()
    return
  }
  isSpeaking.value = true
  playWord(props.word.word).finally(() => { isSpeaking.value = false })
}

function speakText(text: string) {
  if (/^[a-zA-Z'-]+$/.test(text.trim())) {
    playWord(text.trim())
  } else {
    playSentence(text)
  }
}

function stopAudio() {
  stopAll()
  isSpeaking.value = false
}

function markAsMemorized() {
  emit('memorize', props.word.id)
}

const morphemeParts = computed(() => ({
  prefix: realMorphemes(props.word)?.prefix,
  root: realMorphemes(props.word)?.root,
  suffix: realMorphemes(props.word)?.suffix
}))
/**
 * 词根词缀或构词逻辑缺着：打开就让 AI 补（只补这一项，同一个词只补一次，补完写回词库）。
 * 词汇宇宙、词汇中心、单词小窗口用的都是这个组件，所以哪里打开都会补。
 */
const filling = ref(false)
watch(() => props.word.id, async () => {
  filling.value = true
  try { await ensureMorphology(props.word) } catch (e) { console.warn('[单词详解] 补全构词失败：', e) } finally { filling.value = false }
}, { immediate: true })

const hasMorphemes = computed(() =>
  !!(morphemeParts.value.prefix || morphemeParts.value.root || morphemeParts.value.suffix)
)

const familySize = computed(() => {
  const set = new Set<string>([props.word.word.toLowerCase()])
  for (const w of props.word.word_family || []) set.add(String(w).toLowerCase())
  for (const w of props.word.synonyms || []) set.add(String(w.word || w).toLowerCase())
  for (const w of props.word.antonyms || []) set.add(String(w.word).toLowerCase())
  return set.size
})

function searchWord(word: string) {
  emit('search', word)
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return '暂无'
  const date = new Date(dateStr)
  return isNaN(date.getTime()) ? dateStr : date.toLocaleDateString('zh-CN')
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.modal-content {
  background-color: white;
  border-radius: 8px;
  max-width: 640px;
  width: 100%;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
}

.modal-overlay.inline {
  position: static;
  background-color: transparent;
  padding: 0;
  display: block;
  height: 100%;
  z-index: auto;
}
.modal-overlay.inline .modal-content {
  background-color: var(--c-surface);
  max-width: none;
  max-height: none;
  height: 100%;
  border-radius: 0;
  box-shadow: none;
}
.modal-overlay.inline .modal-body { min-height: 0; }

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 20px 24px;
  border-bottom: 1px solid var(--c-line);
}

.word-info {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
}

.word-info h2 {
  font-size: 26px;
  font-weight: 700;
  color: var(--c-text);
  margin: 0;
}

.phonetic {
  color: var(--c-text-2);
  font-size: 14px;
}

.level-badge {
  background-color: #fff3e0;
  color: #e65100;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
}

.source-badge {
  background-color: #e3f2fd;
  color: #1565c0;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 12px;
}

.header-actions { display: flex; align-items: center; gap: 4px; }
.edit-toggle-btn {
  background: none; border: 1px solid var(--c-line); color: var(--c-text-2); cursor: pointer; padding: 5px 12px; border-radius: 6px; font-size: 12.5px;
  &:hover { background: color-mix(in srgb, var(--c-accent) 13%, var(--c-surface)); border-color: color-mix(in srgb, var(--c-accent) 42%, transparent); }
}
.close-btn {
  background: none;
  border: none;
  font-size: 24px;
  color: var(--c-text-2);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  transition: all 0.2s;
}

.edit-block { background: var(--c-surface-2); border-radius: 10px; padding: 14px 16px; }
.edit-label { display: block; font-size: 12px; color: var(--c-text-2); margin: 10px 0 5px; &:first-of-type { margin-top: 0; } }
.edit-input {
  width: 100%; border: 1px solid var(--c-line); border-radius: 7px; padding: 8px 10px; font-size: 13.5px; outline: none; margin-bottom: 6px;
  &:focus { border-color: #999; }
}
.edit-meaning-row { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
.edit-meaning-row .edit-input { margin-bottom: 0; }
.pos-input { max-width: 80px; flex-shrink: 0; }
.edit-del-row { border: none; background: none; color: #ccc; cursor: pointer; font-size: 16px; flex-shrink: 0; &:hover { color: var(--c-danger); } }
.edit-actions { margin-top: 14px; display: flex; justify-content: flex-end; }
.dark-btn {
  box-shadow: 0 1px 2px color-mix(in srgb, var(--c-accent) 22%, transparent);
  transition: background-color .15s ease, border-color .15s ease, box-shadow .15s ease, color .15s ease; border: none; background: var(--c-accent); color: var(--c-text-on-accent); cursor: pointer; padding: 8px 20px; border-radius: 7px; font-size: 13px; &:hover { background: color-mix(in srgb, var(--c-accent) 82%, #000); } }

.close-btn:hover {
  color: var(--c-text);
  background: color-mix(in srgb, var(--c-accent) 13%, var(--c-surface));
}

.tab-nav {
  display: flex;
  gap: 4px;
  padding: 0 24px;
  background: color-mix(in srgb, var(--c-accent) 13%, var(--c-surface));
  border-bottom: 1px solid var(--c-line);
}

.tab-btn {
  padding: 10px 16px;
  border: none;
  background: none;
  font-size: 13px;
  color: var(--c-text-2);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: all 0.2s;
}

.tab-btn:hover {
  color: var(--c-text);
}

.tab-btn.active {
  color: #3a86ff;
  border-bottom-color: #3a86ff;
  font-weight: 500;
}

.modal-body {
  flex: 1;
  padding: 20px 24px;
  overflow-y: auto;
}

.tab-content {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.wn-input { width: 100%; box-sizing: border-box; padding: var(--space-xs) var(--space-sm); border: 1px solid var(--c-line); border-radius: var(--radius-md); background: var(--c-surface); color: var(--c-text); resize: vertical; font: inherit; }
.wn-acts { display: flex; justify-content: flex-end; margin-top: var(--space-xs); }
.wn-meta { display: flex; align-items: center; gap: var(--space-xs); font-size: var(--text-xs); color: var(--c-text-2); margin-bottom: var(--space-2xs); }
.wn-src { padding: 1px var(--space-xs); border-radius: var(--radius-sm); background: var(--c-surface-2); color: var(--c-text); }
.wn-time { margin-left: auto; }
.wn-text { white-space: pre-wrap; }
.detail-block {
  background: var(--c-surface-2);
  border-radius: 8px;
  padding: 16px;
}

.detail-block.highlight {
  background: #fff8e1;
  border-left: 3px solid #ffc107;
}

.block-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--c-text-2);
  margin: 0 0 12px 0;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.pronunciation-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.pronunciation-text {
  font-size: 16px;
  color: var(--c-text);
  font-style: italic;
}

.speak-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--c-line);
  background: color-mix(in srgb, var(--c-accent) 5%, var(--c-surface));
  cursor: pointer;
  font-size: 12px;
  color: var(--c-text);
  transition: all 0.2s;
}

.speak-btn:hover {
  background: var(--c-surface-2);
}

.speak-btn.speaking {
  background: #3a86ff;
  color: white;
  border-color: #3a86ff;
}

.speak-btn-sm {
  padding: 3px 6px;
  border: 1px solid var(--c-line);
  background: color-mix(in srgb, var(--c-accent) 5%, var(--c-surface));
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
  color: var(--c-text-2);
  margin-left: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.speak-btn-sm:hover {
  background: var(--c-surface-2);
}

.definitions-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.definition-item {
  display: flex;
  gap: 12px;
}

.pos-tag {
  flex-shrink: 0;
  background: #e3f2fd;
  color: #1565c0;
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
}

.definition-content {
  flex: 1;
}

.definition-zh {
  font-size: 15px;
  color: var(--c-text);
  margin: 0 0 4px 0;
  line-height: 1.5;
}

.definition-en {
  font-size: 13px;
  color: var(--c-text-2);
  font-style: italic;
  margin: 0;
}

.morphology-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 10px;
}

.morph-item {
  background: white;
  padding: 10px 12px;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.morph-label {
  font-size: 11px;
  color: var(--c-text-2);
}

.morph-value {
  font-size: 14px;
  color: var(--c-text);
  font-weight: 500;
}

.block-text {
  font-size: 14px;
  color: var(--c-text);
  line-height: 1.6;
  margin: 0;
}

.phrases-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.phrase-item {
  padding-bottom: 12px;
  border-bottom: 1px dashed var(--c-line);
}

.phrase-item:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.phrase-main {
  display: flex;
  align-items: center;
  margin-bottom: 4px;
}

.phrase-en {
  font-size: 15px;
  color: var(--c-text);
  font-weight: 500;
}

.phrase-zh {
  font-size: 13px;
  color: var(--c-text-2);
  margin-left: 4px;
}

.phrase-example {
  margin-top: 8px;
  padding: 8px 12px;
  background: var(--c-surface-2);
  border-radius: 6px;
  font-size: 13px;
}

.example-en {
  color: var(--c-text);
}

.example-zh {
  color: var(--c-text-2);
  margin-top: 4px;
}

.examples-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.example-item {
  display: flex;
  gap: 12px;
  padding: 12px;
  background: white;
  border-radius: 8px;
}

.example-num {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  background: #3a86ff;
  color: white;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
}

.example-content {
  flex: 1;
}

.example-en {
  font-size: 14px;
  color: var(--c-text);
  line-height: 1.5;
  margin: 0;
}

.example-zh {
  font-size: 13px;
  color: var(--c-text-2);
  margin: 4px 0 0 0;
}

.example-note {
  font-size: 12px;
  color: var(--c-text-2);
  margin: 4px 0 0 0;
  font-style: italic;
}

.related-words {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.related-word {
  padding: 6px 10px 6px 14px;
  border-radius: 20px;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.mini-speak {
  border: none;
  background: rgba(0, 0, 0, 0.08);
  border-radius: 50%;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: inherit;
  flex-shrink: 0;
  padding: 0;
}
.mini-speak:hover {
  background: rgba(0, 0, 0, 0.18);
}

.related-word.family {
  background: #e8f5e9;
  color: #2e7d32;
  border: 1px solid #a5d6a7;
}

.related-word.family:hover {
  background: #c8e6c9;
}

.related-word.synonym {
  background: #e3f2fd;
  color: #1565c0;
  border: 1px solid #90caf9;
}

.related-word.synonym:hover {
  background: #bbdefb;
}

.related-word.antonym {
  background: #fce4ec;
  color: #c62828;
  border: 1px solid #f48fb1;
}

.related-word.antonym:hover {
  background: #f8bbd0;
}

.word-note {
  font-size: 11px;
  opacity: 0.8;
  margin-left: 4px;
}

.synonyms-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.synonym-item {
  padding: 10px 14px;
  background: white;
  border-radius: 8px;
}

.synonym-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.synonym-word {
  font-size: 15px;
  color: #1565c0;
  font-weight: 500;
  cursor: pointer;
}

.synonym-word:hover {
  text-decoration: underline;
}

.synonym-difference {
  margin: 6px 0 0 0;
  font-size: 13px;
  color: var(--c-text-2);
}

.diff-label {
  color: var(--c-text-2);
}

.learning-stats {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}

.stat-card {
  background: var(--c-surface-2);
  padding: 14px;
  border-radius: 8px;
  text-align: center;
}

.stat-label {
  font-size: 12px;
  color: var(--c-text-2);
  display: block;
  margin-bottom: 6px;
}

.stat-value {
  font-size: 18px;
  font-weight: 600;
  color: var(--c-text);
}

.stat-value.large {
  font-size: 24px;
}

.stat-bar {
  height: 6px;
  background: #e0e0e0;
  border-radius: 3px;
  margin-bottom: 6px;
  overflow: hidden;
}

.stat-fill {
  height: 100%;
  background: linear-gradient(90deg, #4caf50, #8bc34a);
  border-radius: 3px;
  transition: width 0.3s;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.tag-chip {
  padding: 4px 12px;
  background: var(--c-surface-2);
  border-radius: 12px;
  font-size: 12px;
  color: var(--c-text-2);
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 24px;
  border-top: 1px solid var(--c-line);
  background-color: var(--c-surface-2);
}

.btn {
  padding: 8px 16px;
  border: 1px solid var(--c-line);
  background: color-mix(in srgb, var(--c-accent) 5%, var(--c-surface));
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}

.btn:hover {
  background: color-mix(in srgb, var(--c-accent) 13%, var(--c-surface));
}

.btn.primary {
  background-color: #3a86ff;
  color: white;
  border-color: #3a86ff;
}

.btn.primary:hover {
  background-color: #2a6fd6;
}

.btn.secondary {
  background: color-mix(in srgb, var(--c-accent) 13%, var(--c-surface));
  color: var(--c-text-2);
}

@media (max-width: 480px) {
  .modal-content {
    margin: 0;
    max-height: 100vh;
    border-radius: 0;
  }

  .tab-nav {
    overflow-x: auto;
    padding: 0 16px;
  }

  .tab-btn {
    padding: 10px 12px;
    font-size: 12px;
    white-space: nowrap;
  }

  .learning-stats {
    grid-template-columns: 1fr;
  }
}

.morpheme-row { display: flex; gap: 10px; flex-wrap: wrap; }
.block-text.formation { margin-top: var(--space-xs); }
.block-title .ui-spin.sm { width: 12px; height: 12px; margin-left: var(--space-xs); vertical-align: -1px; }
.morpheme-part.clickable { cursor: pointer; }
.morpheme-part.clickable:hover { background: var(--c-surface-2); }
.morpheme-part {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 12px;
  border-radius: 9px;
  background: var(--c-surface-2);
  min-width: 76px;
}
.mp-form { font-size: 15px; font-weight: 600; font-family: ui-monospace, Menlo, Consolas, monospace; }
.mp-meaning { font-size: 12.5px; color: var(--c-text-2); }
.mp-kind { font-size: 11px; color: var(--c-text-2); }
.morpheme-part.root .mp-form { color: var(--c-accent); }
</style>
