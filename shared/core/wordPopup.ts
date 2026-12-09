import { reactive, type Directive } from 'vue'
import type { WordItem } from '@/shared/types/WordItem'

/**
 * 单词小窗口：在哪都能打开词汇宇宙同款的单词详解（详情 + 词族笔记，WordUniversePopup.vue，App.vue 里挂一个）。
 *
 * 入口：词汇中心、各个单词表、阅读笔记的划线词汇里长按单词（v-word-popup），
 * 阅读笔记详情里的「词汇宇宙」按钮。这样阅读、词汇中心、词汇宇宙几个模块就连起来了。
 */
export const wordPopup = reactive({
  /** 正在看的词；空 = 关着 */
  word: ''
})

export function openWordPopup(word: string) {
  const w = String(word || '').trim()
  if (w) wordPopup.word = w
}
export function closeWordPopup() {
  wordPopup.word = ''
}

/* ---------- 长按单词 ---------- */

const HOLD_MS = 500

/**
 * v-word-popup="单词"：长按 500ms 打开小窗口。
 * 长按松手后那一下 click 吞掉（不然会接着触发原来的点击：选中卡片、跳到句子……）；
 * 按住时手指或鼠标挪开超过 8px 就算拖动，不触发。右键菜单在长按期间也拦掉（触屏长按会弹）。
 */
export const vWordPopup: Directive<HTMLElement, string> = {
  mounted(el, binding) {
    let timer: ReturnType<typeof setTimeout> | null = null
    let fired = false
    let x0 = 0
    let y0 = 0
    const clear = () => { if (timer) { clearTimeout(timer); timer = null } }
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      fired = false
      x0 = e.clientX
      y0 = e.clientY
      clear()
      timer = setTimeout(() => {
        timer = null
        fired = true
        openWordPopup((el as any).__wordPopup ?? binding.value)
      }, HOLD_MS)
    }
    const move = (e: PointerEvent) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) clear() }
    const click = (e: MouseEvent) => {
      if (!fired) return
      fired = false
      e.preventDefault()
      e.stopPropagation()
    }
    const menu = (e: Event) => { if (fired || timer) e.preventDefault() }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', clear)
    el.addEventListener('pointerleave', clear)
    el.addEventListener('pointercancel', clear)
    el.addEventListener('click', click, true)
    el.addEventListener('contextmenu', menu)
    ;(el as any).__wordPopup = binding.value
    ;(el as any).__wordPopupOff = () => {
      clear()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', clear)
      el.removeEventListener('pointerleave', clear)
      el.removeEventListener('pointercancel', clear)
      el.removeEventListener('click', click, true)
      el.removeEventListener('contextmenu', menu)
    }
    el.classList.add('word-popup-target')
  },
  updated(el, binding) { (el as any).__wordPopup = binding.value },
  unmounted(el) { (el as any).__wordPopupOff?.() }
}

/* ---------- 构词：缺就让 AI 补 ---------- */

/** 补过的就不再补（这一次打开应用里），失败的也不反复重试 */
const tried = new Set<string>()

/** 这个词该不该拆：单个英文词才拆（短语、带空格的不拆） */
export function canHaveMorphemes(w: Pick<WordItem, 'word'>): boolean {
  return /^[A-Za-z][A-Za-z-]{2,}$/.test(w.word.trim())
}

/**
 * 打开详解时，词根词缀或构词逻辑缺着，就用设置 → AI 补全里的同一个补全（只重跑词根词缀这一项；
 * 词族也没有就一起补），补完写回词库和释义库。原地改 word 对象（词库里的那个），界面跟着更新。
 * 返回补没补成。
 */
export async function ensureMorphology(w: WordItem): Promise<boolean> {
  if (!canHaveMorphemes(w)) return false
  const hasParts = !!(w.morphemes?.prefix?.form || w.morphemes?.root?.form || w.morphemes?.suffix?.form)
  if (hasParts && w.formation) return false
  const key = w.word.toLowerCase()
  if (tried.has(key)) return false
  const { isAiConfigured } = await import('./aiSettings')
  if (!isAiConfigured()) return false
  tried.add(key)
  const { enrichWordsWithAi } = await import('./aiEnrich')
  const { persistEnriched } = await import('./enrichPersist')
  const redo: ('morphemes' | 'family')[] = ['morphemes']
  if (!w.word_family?.length) redo.push('family')
  const changed = await enrichWordsWithAi([w], undefined, { redo })
  if (!changed.length) return false
  await persistEnriched(changed)
  return true
}
