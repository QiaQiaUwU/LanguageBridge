<template>
  <UiDialog :open="open" title="练习设置" width="820px" @close="emit('close')">
    <!-- 照 TypeWords 的 SettingDialog：左边分类，右边一项一行（标题 + 说明 + 开关），改了立刻生效，没有保存按钮 -->
    <div class="tsd">
      <nav class="tsd-tabs">
        <button v-for="t in TABS" :key="t.key" class="tsd-tab" :class="{ on: tab === t.key }" @click="tab = t.key">{{ t.label }}</button>
      </nav>

      <div class="tsd-body">
        <template v-if="tab === 'word'">
          <Item title="上一个单词">
            <Switch :v="s.showNearWord" @t="set('showNearWord', $event)" />
          </Item>
          <Item title="自动切换">
            <Switch :v="s.autoNextWord" @t="set('autoNextWord', $event)" />
          </Item>
          <Item v-if="!s.autoNextWord" title="完成后朗读例句">
            <Switch :v="s.readSentenceAfterTyped !== false" @t="set('readSentenceAfterTyped', $event)" />
          </Item>
          <Item v-else title="切换等待">
            <input class="tsd-range" type="range" min="0" max="1500" step="50" :value="s.waitTimeForChangeWord" @input="set('waitTimeForChangeWord', num($event))" />
            <span class="tsd-val">{{ s.waitTimeForChangeWord }}</span>
          </Item>
          <Item title="输错清空">
            <Switch :v="s.inputWrongClear" @t="set('inputWrongClear', $event)" />
          </Item>
          <Item title="跟写遍数">
            <div class="tsd-radios">
              <label v-for="n in [1, 2, 3, 5]" :key="n"><input type="radio" :checked="s.repeatCount === n" @change="set('repeatCount', n)" /> {{ n }}</label>
              <label><input type="radio" :checked="s.repeatCount === 100" @change="set('repeatCount', 100)" /> 自定义</label>
              <input v-if="s.repeatCount === 100" class="tsd-num" type="number" min="1" max="20" :value="s.repeatCustomCount" @change="set('repeatCustomCount', num($event) || 3)" />
            </div>
          </Item>
          <Item title="跟打例句">
            <Switch :v="s.practiceSentence" @t="set('practiceSentence', $event)" />
          </Item>
          <Item title="单词提示">
            <Switch :v="s.allowWordTip" @t="set('allowWordTip', $event)" />
          </Item>
          <Item title="忽略大小写">
            <Switch :v="s.ignoreCase" @t="set('ignoreCase', $event)" />
          </Item>
          <Item title="英美拼法互认">
            <Switch :v="s.allowSpellVariant !== false" @t="set('allowSpellVariant', $event)" />
          </Item>
          <Item title="忽略标点">
            <Switch :v="s.ignoreSymbol" @t="set('ignoreSymbol', $event)" />
          </Item>
          <Item title="自测方式">
            <select class="tsd-sel" :value="s.identifyMethod" @change="set('identifyMethod', ($event.target as HTMLSelectElement).value as any)">
              <option value="self">自评</option>
              <option value="choice">选择题</option>
            </select>
          </Item>
          <Item title="词源与相关词">
            <Switch :v="s.showEtymologyAndRelWords" @t="set('showEtymologyAndRelWords', $event)" />
          </Item>
          <Item title="单词字号">
            <input class="tsd-range" type="range" min="28" max="96" step="2" :value="s.fontSize.wordForeign" @input="set('fontSize', { ...s.fontSize, wordForeign: num($event) })" />
            <span class="tsd-val">{{ s.fontSize.wordForeign }}</span>
          </Item>
        </template>

        <template v-else-if="tab === 'flow'">
          <Item title="每组词数">
            <input class="tsd-num" type="number" min="2" max="20" :value="s.groupSize" @change="set('groupSize', clamp(num($event), 2, 20, 7))" />
          </Item>
          <Item title="每模块组数">
            <input class="tsd-num" type="number" min="1" max="8" :value="s.moduleGroups || 3" @change="set('moduleGroups', clamp(num($event), 1, 8, 3))" />
          </Item>
          <Item title="模块检测">
            <Switch :v="s.moduleCheck !== false" @t="set('moduleCheck', $event)" />
          </Item>
          <Item title="例句练习">
            <Switch :v="s.exampleCheck !== false" @t="set('exampleCheck', $event)" />
          </Item>
          <Item v-if="s.exampleCheck !== false" title="例句数">
            <input class="tsd-num" type="number" min="1" max="10" :value="s.exampleCount || 4" @change="set('exampleCount', clamp(num($event), 1, 10, 4))" />
          </Item>
          <Item title="错词回炉">
            <Switch :v="s.retryWrong !== false" @t="set('retryWrong', $event)" />
          </Item>
          <Item title="配套课文">
            <Switch :v="(s.scenarioEvery ?? 0) > 0" @t="set('scenarioEvery', $event ? 30 : 0)" />
          </Item>
          <Item title="复习比">
            <input class="tsd-num" type="number" min="0" max="10" :value="s.wordReviewRatio" @change="set('wordReviewRatio', clamp(num($event), 0, 10, 3))" />
          </Item>
          <Item title="忽略简单词">
            <Switch :v="s.ignoreSimpleWord" @t="set('ignoreSimpleWord', $event)" />
          </Item>
          <Item title="自动标注">
            <Switch :v="s.autoMarkStatus" @t="set('autoMarkStatus', $event)" />
          </Item>
          <Item v-if="s.autoMarkStatus" title="认识即掌握">
            <Switch :v="s.autoMasterKnown !== false" @t="set('autoMasterKnown', $event)" />
          </Item>
        </template>

        <template v-else>
          <Item title="自动发音">
            <Switch :v="s.wordSound" @t="set('wordSound', $event)" />
          </Item>
          <Item title="口音">
            <select class="tsd-sel" :value="s.soundType" @change="set('soundType', ($event.target as HTMLSelectElement).value as any)">
              <option value="us">美音</option>
              <option value="uk">英音</option>
            </select>
          </Item>
          <Item title="单词语速">
            <input class="tsd-range" type="range" min="0.5" max="1.5" step="0.05" :value="s.wordSoundSpeed" @input="set('wordSoundSpeed', num($event))" />
            <span class="tsd-val">{{ Number(s.wordSoundSpeed).toFixed(2) }}</span>
          </Item>
          <Item title="例句语速">
            <input class="tsd-range" type="range" min="0.5" max="1.5" step="0.05" :value="s.sentenceSoundSpeed" @input="set('sentenceSoundSpeed', num($event))" />
            <span class="tsd-val">{{ Number(s.sentenceSoundSpeed).toFixed(2) }}</span>
          </Item>
          <Item title="新词朗读例句">
            <Switch :v="s.autoPlayFirstSentence" @t="set('autoPlayFirstSentence', $event)" />
          </Item>
          <Item title="发音人">
            <select class="tsd-sel" :value="s.ttsVoice" @change="set('ttsVoice', ($event.target as HTMLSelectElement).value)">
              <option value="">跟随系统</option>
              <option v-for="v in voices" :key="v.name" :value="v.name">{{ v.name }}</option>
            </select>
          </Item>
          <Item title="键盘音">
            <Switch :v="s.keyboardSound" @t="set('keyboardSound', $event)" />
          </Item>
          <Item v-if="s.keyboardSound" title="键盘音量">
            <input class="tsd-range" type="range" min="0" max="100" :value="s.keyboardSoundVolume" @input="set('keyboardSoundVolume', num($event))" />
            <span class="tsd-val">{{ s.keyboardSoundVolume }}</span>
          </Item>
          <Item title="提示音">
            <Switch :v="s.effectSound" @t="set('effectSound', $event)" />
          </Item>
          <Item v-if="s.effectSound" title="提示音音量">
            <input class="tsd-range" type="range" min="0" max="100" :value="s.effectSoundVolume" @input="set('effectSoundVolume', num($event))" />
            <span class="tsd-val">{{ s.effectSoundVolume }}</span>
          </Item>
        </template>
      </div>
    </div>
  </UiDialog>
</template>

<script setup lang="ts">
import { reactive, ref, defineComponent, h } from 'vue'
import UiDialog from '@/src/components/ui/UiDialog.vue'
import { getStudySettings, saveStudySettings, type StudySettings } from '@/shared/core/studySettings'
import { listTtsVoices } from '@/shared/core/audio'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const TABS = [
  { key: 'word', label: '单词设置' },
  { key: 'flow', label: '流程设置' },
  { key: 'sound', label: '音效设置' }
] as const
const tab = ref<'word' | 'flow' | 'sound'>('word')

/** 界面上的一份响应式副本；改动同时写回设置（原地改，练习中立刻生效） */
const s = reactive<StudySettings>({ ...getStudySettings(), fontSize: { ...getStudySettings().fontSize } })
function set<K extends keyof StudySettings>(k: K, v: StudySettings[K]) {
  ;(s as any)[k] = v
  saveStudySettings({ [k]: v } as Partial<StudySettings>)
}
const num = (e: Event) => Number((e.target as HTMLInputElement).value)
const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) && v > 0 || lo === 0 && v === 0 ? Math.max(lo, Math.min(hi, v)) : d)

const voices = ref<SpeechSynthesisVoice[]>(listTtsVoices(v => { voices.value = v }))

/** 一行设置：左边标题和说明，右边控件 */
const Item = defineComponent({
  props: { title: String, desc: String },
  setup(p, { slots }) {
    return () => h('div', { class: 'tsd-item' }, [
      h('div', { class: 'tsd-main' }, [h('span', { class: 'tsd-title' }, p.title), h('div', { class: 'tsd-ctl' }, slots.default?.())]),
      p.desc ? h('div', { class: 'tsd-desc' }, p.desc) : null
    ])
  }
})

/** 开关：开 / 关两态，跟 TypeWords 一样带文字 */
const Switch = defineComponent({
  props: { v: Boolean },
  emits: ['t'],
  setup(p, { emit: e }) {
    return () => h('button', {
      class: ['tsd-switch', { on: p.v }], type: 'button', role: 'switch', 'aria-checked': p.v,
      onClick: () => e('t', !p.v)
    }, [h('span', { class: 'tsd-knob' }), h('span', { class: 'tsd-sw-text' }, p.v ? '开' : '关')])
  }
})
</script>

<style scoped lang="scss">
/* 版式照 TypeWords 的 SettingDialog：左边分类，右边一项一行 */
.tsd { display: flex; height: min(62vh, 620px); }
.tsd-tabs { width: 150px; flex-shrink: 0; display: flex; flex-direction: column; gap: var(--space-xs); padding-right: var(--space-sm); border-right: 1px solid var(--c-line-soft); }
.tsd-tab {
  text-align: left; border: none; background: none; cursor: pointer;
  padding: var(--space-sm); border-radius: var(--radius-lg); font-size: var(--text-base); color: var(--c-text-2);
  transition: background var(--dur-fast), color var(--dur-fast);
  &:hover { background: var(--c-hover); color: var(--c-text); }
  &.on { background: var(--c-accent); color: var(--c-text-on-accent); }
}
.tsd-body { flex: 1; overflow-y: auto; padding: 0 var(--space-xs) 0 var(--space-md); }
:deep(.tsd-item) { padding: var(--space-sm) 0; border-bottom: 1px dashed var(--c-line-soft); }
:deep(.tsd-main) { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md); }
:deep(.tsd-title) { font-size: var(--text-base); color: var(--c-text); }
:deep(.tsd-ctl) { display: flex; align-items: center; gap: var(--space-xs); flex-shrink: 0; }
:deep(.tsd-switch) {
  position: relative; width: 50px; height: 26px; border-radius: var(--radius-full); border: none;
  background: var(--c-surface-2); cursor: pointer; padding: 0; transition: background var(--dur-base);
  .tsd-knob { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: var(--radius-full); background: var(--c-surface); box-shadow: var(--c-shadow-sm); transition: left var(--dur-base); }
  .tsd-sw-text { position: absolute; top: 50%; transform: translateY(-50%); right: var(--space-xs); font-size: var(--text-2xs); color: var(--c-text-3); }
  &.on { background: var(--c-accent); .tsd-knob { left: 27px; } .tsd-sw-text { left: var(--space-xs); right: auto; color: var(--c-text-on-accent); } }
}
.tsd-radios { display: flex; align-items: center; gap: var(--space-sm); font-size: var(--text-sm); label { display: flex; align-items: center; gap: var(--space-2xs); cursor: pointer; } }
.tsd-num { width: 64px; padding: var(--space-2xs) var(--space-xs); border: 1px solid var(--c-line); border-radius: var(--radius-md); background: var(--c-surface); color: var(--c-text); }
.tsd-sel { padding: var(--space-2xs) var(--space-xs); border: 1px solid var(--c-line); border-radius: var(--radius-md); background: var(--c-surface); color: var(--c-text); max-width: 240px; }
.tsd-range { width: 160px; accent-color: var(--c-accent); }
.tsd-val { min-width: 3em; text-align: right; font-size: var(--text-sm); color: var(--c-text-2); font-variant-numeric: tabular-nums; }
</style>
