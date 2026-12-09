<template>
  <!--
    播放 / 暂停图标，自己画的，几何上精确居中（不用图标字体：字形自带左右留白，放进圆按钮总是偏一点）。
    · 暂停：两根竖条，以 12 为轴左右对称
    · 播放：三角形按「重心」居中——三角形的重心在底边到尖的 1/3 处，按包围盒居中看起来会往左偏。
      底边 x=8.5、尖 x=19，重心 x = 8.5 + 10.5/3 = 12；上下 5.5 ~ 18.5，中线 y=12
  -->
  <svg class="play-icon" viewBox="0 0 24 24" :width="size" :height="size" aria-hidden="true">
    <g v-if="playing" fill="currentColor">
      <rect x="6.5" y="5.5" width="4" height="13" rx="1.2" />
      <rect x="13.5" y="5.5" width="4" height="13" rx="1.2" />
    </g>
    <path v-else fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"
      d="M8.5 5.5 L19 12 L8.5 18.5 Z" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ playing?: boolean; size?: number | string }>(), { playing: false, size: 24 })
</script>

<style scoped>
.play-icon { display: block; flex: none; }
</style>
