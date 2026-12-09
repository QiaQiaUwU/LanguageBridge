<template>
  <div class="reading" :class="{ 'shadow-on': viewSubMode === 'shadow' && alignedCount > 0, 'exam-wide': !!article?.exam }">
    <div class="reader-wrap">

    <div v-if="article" class="article-view">
      <!-- 中英拨杆放顶栏右边（2026-12-02），和悬浮球上的是同一个开关（shared/core/readingLang） -->
      <Teleport v-if="pageActive && tocReady" to="#atb-end">
        <LangToggle />
      </Teleport>
      <!-- 返回放进顶栏（App.vue 的 #atb-start），正文里不再占一行 -->
      <Teleport v-if="pageActive && tocReady" to="#atb-start">
        <BackLink title="文章列表" @back="readerStore.selectArticle(null)" />
      </Teleport>

      <!-- 目录不再浮在正文上：送进导航栏，和索引共用那一栏 -->
      <Teleport v-if="pageActive && tocReady && article.chapters?.length && !currentBook" to="#nav-toc-slot">
      <div class="chapter-toc">
        <button class="bs-back" title="索引" @click="navToc.show = false">
          <i class="ri-arrow-left-s-line"></i><span class="bs-title">{{ article.title }}</span>
        </button>
        <div class="toc-scroll">
          <!-- 带层级的是大纲：按层缩进，有下级的能收起 -->
          <div
            v-for="ch in outlineRows"
            v-show="!ch.hidden"
            :key="ch.sentenceIndex"
            class="toc-row"
            :class="{ on: activeChapter === ch.sentenceIndex, 'ol-deep': ch.lv > 1 }"
            :style="{ '--ol': ch.lv - 1 }"
            :title="ch.title"
            role="button"
            @click="onOutlineClick(ch)"
          >
            <button v-if="ch.hasKids" class="ol-fold" :class="{ open: !ch.folded }" :title="ch.folded ? '展开' : '收起'" @click.stop="toggleOutlineFold(article.id, ch.sentenceIndex)"><i class="ri-arrow-right-s-line"></i></button>
            <span class="toc-text">{{ ch.title }}</span>
            <span v-if="article.lastChapter === ch.sentenceIndex" class="toc-mark" title="上次读到这里">🔖</span>
          </div>

          <button class="toc-add" title="添加章节" @click="showAppendPicker = true">＋</button>
        </div>
      </div>
      </Teleport>

      <!-- 书的章节列表：照 TypeWords book/[id].vue 的两栏布局，
           左列 w-80(20rem) 常驻可滚，右列正文。不是浮层目录。 -->
      <!-- 章节列表照 ArticleList.vue：顶部搜索框，每条是「序号. 标题」+ 副标题，
           右侧一个操作位。它是页内的一栏，本来就不需要折叠；我们这里做成浮层，
           所以补一个折叠钮。 -->
      <Teleport v-if="pageActive && tocReady && currentBook && bookChapters.length > 1" to="#nav-toc-slot">
      <aside class="book-side">
        <button class="bs-back" title="索引" @click="navToc.show = false">
          <i class="ri-arrow-left-s-line"></i><span class="bs-title">{{ currentBook?.title }}</span>
        </button>

        <div class="bs-body">
          <div class="bs-search">
            <SearchBox v-model="chapterSearch" />
          </div>

          <!-- 与文章列表同一套交互：点击打开；长按或右键进入编辑，拖动排序，✎ 编辑，× 移出，末尾 ＋ -->
          <div
            :ref="chManage.bindList"
            class="bs-list ui-manage"
            :class="{ editing: chManage.editing.value }"
          >
            <div
              v-for="(c, i) in sideRows"
              v-show="(!c.volHidden && ((!c.hidden && (!c.kindHidden || c.kindStart)) || c.setStart) || c.volStart) && (!c.pathHidden || c.pathHeads.some(h => !h.hidden))"
              :key="c.id"
              class="bs-slot ui-manage-item"
              :class="{ 'in-set': !!c.set }"
              v-bind="chManage.itemAttrs(i)"
            >
              <!-- 上级标题（Part1 › 必考题…）：从带标题层级的 Word 拆出来的书才有，一层层缩进、能收起 -->
              <button
                v-for="h in c.pathHeads"
                v-show="!h.hidden"
                :key="h.key"
                class="bs-set bs-path"
                :class="{ open: h.open, on: currentPathKeys.has(h.key) }"
                :style="{ '--pd': h.depth }"
                data-no-drag
                @click.stop="togglePath(h.key)"
              >
                <i class="ri-arrow-right-s-line"></i>
                <span class="bs-name">{{ h.title }}</span>
              </button>
              <!-- 一级：哪一册（剑雅20、剑雅19…）。合集书里才有 -->
              <button
                v-if="c.volStart"
                class="bs-set bs-vol"
                :class="{ open: !c.volHidden, on: c.vol === currentVol }"
                data-no-drag
                @click.stop="toggleVol(c.vol)"
              >
                <i class="ri-arrow-right-s-line"></i>
                <span class="bs-name">{{ c.vol }}</span>
              </button>
              <!-- 二级：套题（Test 1、Test 2…）。点开才列出它的模块 -->
              <button
                v-if="c.setStart && !c.volHidden"
                class="bs-set"
                :class="{ 'in-vol': !!c.vol, open: !c.hidden, on: c.set === currentSet?.name }"
                data-no-drag
                @click.stop="toggleSet(c.set)"
              >
                <i class="ri-arrow-right-s-line"></i>
                <span class="bs-name">{{ c.vol ? c.setShort : c.set }}</span>
              </button>
              <!-- 三级：这一套里的听力 / 阅读 / 写作 / 口语。点开才列出 Passage 1、Section 2… -->
              <button
                v-if="c.kindStart && !c.volHidden && !c.hidden"
                class="bs-set bs-kind"
                :class="{ 'in-vol': !!c.vol, open: !c.kindHidden, on: c.kindKey === currentKindKey }"
                data-no-drag
                @click.stop="toggleKind(c.kindKey)"
              >
                <i class="ri-arrow-right-s-line"></i>
                <i class="bs-kind-icon" :class="KIND_ICON[c.kind]"></i>
                <span class="bs-name">{{ c.kindName }}</span>
              </button>

              <input
                v-if="renamingChapter === c.idx"
                ref="chapterRenameInput"
                v-model="chapterRenameText"
                class="bs-rename"
                @keydown.enter="commitChapterRename(c.idx)"
                @keydown.esc="renamingChapter = -1"
                @blur="commitChapterRename(c.idx)"
              />
              <div
                v-else
                v-show="!c.hidden && !c.kindHidden && !c.volHidden && !c.pathHidden"
                class="bs-item"
                :style="c.pathDepth ? { '--pd': c.pathDepth } : undefined"
                :class="{ on: c.idx === bookIndex, 'in-vol-item': !!c.vol, 'in-path': !!c.pathDepth, tree: c.tree }"
                :title="c.title"
                role="button"
                @click="chManage.guardClick(() => gotoBookChapter(c.idx))"
              >
                <button
                  v-if="c.tree"
                  class="ol-fold"
                  :class="{ open: c.open, blank: !c.hasOutline }"
                  :title="c.open ? '收起' : '展开'"
                  data-no-drag
                  @click.stop="c.hasOutline && toggleChapterOpen(c.id)"
                ><i class="ri-arrow-right-s-line"></i></button>
                <span v-else class="bs-no"><template v-if="!c.set">{{ c.idx + 1 }}.</template></span>
                <span v-if="playingChapterIdx === c.idx" class="bs-speaker" title="正在播放">
                  <i class="ri-volume-up-line"></i>
                </span>
                <span class="bs-name">{{ c.set ? c.kindShort : c.title }}</span>
                <span v-if="!c.set && !c.tree" class="bs-cnt" title="句数">{{ c.sentences.length }}</span>
                <span class="bs-ops" data-no-drag>
                  <template v-if="chManage.editing.value">
                    <button
                      class="ui-icon-btn sm"
                      :class="{ on: chapterFlag(c.idx, 'pinned') }"
                      title="置顶"
                      @click.stop="toggleChapterFlag(c.idx, 'pinned')"
                    ><i :class="chapterFlag(c.idx, 'pinned') ? 'ri-pushpin-fill' : 'ri-pushpin-line'"></i></button>
                    <button class="ui-icon-btn sm" title="编辑" @click.stop="startChapterRename(c.idx, c.title)"><i class="ri-edit-line"></i></button>
                    <CloseButton small title="移出" @click="removeChapter(c.idx)" />
                  </template>
                  <StarToggle
                    v-else
                    small
                    :model-value="chapterFlag(c.idx, 'starred')"
                    @update:model-value="toggleChapterFlag(c.idx, 'starred')"
                  />
                </span>
              </div>

              <!-- 这一章的大纲：分层的书里每一章都能展开；别的书只在当前章下面列。点了跳过去 -->
              <div
                v-if="c.outline.length && !c.hidden && !c.volHidden && !c.pathHidden"
                class="bs-outline"
                :class="{ tree: c.tree }"
                data-no-drag
              >
                <div
                  v-for="o in c.outline"
                  v-show="!o.hidden"
                  :key="o.sentenceIndex"
                  class="ol-row"
                  :class="{ on: c.idx === bookIndex && activeChapter === o.sentenceIndex }"
                  :style="{ '--ol': c.pathDepth + o.lv }"
                  :title="o.title"
                  role="button"
                  @click="onTreeOutlineClick(c.idx, o)"
                >
                  <button
                    class="ol-fold"
                    :class="{ open: !o.folded, blank: !o.hasKids }"
                    :title="o.folded ? '展开' : '收起'"
                    @click.stop="o.hasKids && toggleOutlineFold(c.id, o.sentenceIndex)"
                  ><i class="ri-arrow-right-s-line"></i></button>
                  <span class="ol-text">{{ o.title }}</span>
                </div>
              </div>

              <button
                v-if="chManage.editing.value && !chapterSearch && i < shownChapters.length - 1"
                class="bs-join"
                title="与下一章合并"
                data-no-drag
                @click.stop="mergeChapters(c.idx, c.idx + 1)"
              ><i class="ri-link"></i></button>
            </div>
            <EmptyState v-if="!shownChapters.length" />

            <div class="bs-foot">
              <button v-if="chManage.editing.value" class="ghost-btn small" @click="chManage.exit()">完成</button>
              <button class="ui-icon-btn" title="添加章节" @click="showChapterPicker = true"><i class="ri-add-line"></i></button>
              <label class="ui-icon-btn" title="批量导入音频">
                <i class="ri-music-2-line"></i>
                <input type="file" accept="audio/*,video/*" multiple hidden @change="onBatchAudio" />
              </label>
            </div>
          </div>
        </div>
      </aside>
      </Teleport>

      <!-- 配对结果确认：猜错了可以改，也可以整条不要 -->
      <div v-if="showPairConfirm" class="picker-mask" @click.self="showPairConfirm = false">
        <div class="picker-box">
          <div class="picker-head">
            <strong>确认配对（{{ audioPairs.length }} 个）</strong>
            <button class="ghost-btn small" @click="showPairConfirm = false">取消</button>
          </div>
          <div class="picker-list">
            <div v-for="(p, i) in audioPairs" :key="i" class="pair-row">
              <span class="pi-title">{{ p.chapter.title }}</span>
              <span class="pair-arrow">←</span>
              <span class="pi-title">{{ p.file.name }}</span>
              <span class="pair-score" :class="{ weak: p.score < 0.5 }">{{ p.reason }}</span>
              <button class="tc-btn" title="不要这条" @click="audioPairs.splice(i, 1)">移除</button>
            </div>
          </div>
          <div class="picker-head">
            <span class="pi-cnt">{{ audioPairs.length }} 对</span>
            <button class="dark-btn small" :disabled="!audioPairs.length" @click="confirmBatchAudio">
              导入
            </button>
          </div>
        </div>
      </div>

      <!-- 选文章加进书里：只列没被别的书收走的 -->
      <div v-if="showChapterPicker" class="picker-mask" @click.self="showChapterPicker = false">
        <div class="picker-box">
          <div class="picker-head">
            <strong>添加章节到《{{ currentBook?.title }}》</strong>
            <button class="ghost-btn small" @click="showChapterPicker = false">关闭</button>
          </div>
          <input v-model="chapterPickSearch" class="picker-search" placeholder="搜索" />
          <div class="picker-list">
            <button
              v-for="a in pickableArticles"
              :key="a.id"
              class="picker-item"
              @click="addChapterFromArticle(a)"
            >
              <span class="pi-title">{{ a.title }}</span>
              <span class="pi-cnt">{{ a.sentences.length }} 句</span>
            </button>
            <p v-if="!pickableArticles.length" class="bs-empty">暂无</p>
          </div>
        </div>
      </div>

      <!-- 换套题 / 换章放进顶栏（App.vue 的 #atb-nav），和返回同一行；顶栏的标题这时让位，不重复 -->
      <Teleport v-if="pageActive && tocReady && (currentSet || (currentBook && bookChapters.length > 1))" to="#atb-nav">
      <!-- 套题书：一级换套题，二级换模块；普通的书还是上一章 / 下一章 -->
      <div v-if="currentSet" class="set-nav">
        <button class="ui-icon-btn" :disabled="setIndex <= 0" title="上一套" @click="gotoSet(setIndex - 1)"><i class="ri-arrow-left-s-line"></i></button>
        <select class="set-sel" :value="setIndex" @change="gotoSet(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="(st, i) in examSets" :key="st.name + i" :value="i">{{ st.name }}</option>
        </select>
        <button class="ui-icon-btn" :disabled="setIndex >= examSets.length - 1" title="下一套" @click="gotoSet(setIndex + 1)"><i class="ri-arrow-right-s-line"></i></button>
        <div class="set-mods">
          <div v-for="k in currentSet.kinds" :key="k.kind" class="set-kind">
            <button
              v-if="k.items.length === 1 && !k.items[0].no"
              class="set-mod named"
              :class="{ on: k.items[0].idx === bookIndex }"
              :title="k.items[0].title"
              @click="gotoBookChapter(k.items[0].idx)"
            ><i :class="KIND_ICON[k.kind]"></i>{{ k.name }}</button>
            <template v-else>
              <span class="set-kind-name"><i :class="KIND_ICON[k.kind]"></i>{{ k.name }}</span>
              <button
                v-for="m in k.items"
                :key="m.idx"
                class="set-mod"
                :class="{ on: m.idx === bookIndex }"
                :title="m.title"
                @click="gotoBookChapter(m.idx)"
              >{{ m.label || m.no }}</button>
            </template>
          </div>
        </div>
        <!-- 听力的题目 / 原文放顶栏：跟读、听写这些模式里原来的切换不显示，切不回题目 -->
        <div v-if="isListeningExam" class="seg set-view">
          <button class="seg-btn" :class="{ on: listenView === 'q' }" @click="showListenView('q')">题目</button>
          <button class="seg-btn" :class="{ on: listenView === 't' }" @click="showListenView('t')">原文</button>
          <button class="seg-btn" :class="{ on: listenView === 'both' }" :disabled="!hasScript" :title="hasScript ? '对照' : '缺原文'" @click="showListenView('both')">对照</button>
        </div>
      </div>

      <div v-else-if="currentBook && bookChapters.length > 1" class="book-nav">
        <button class="ui-icon-btn" :disabled="bookIndex <= 0" title="上一章" @click="gotoBookChapter(bookIndex - 1)"><i class="ri-arrow-left-s-line"></i></button>
        <select class="book-sel" :value="bookIndex" @change="gotoBookChapter(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="(c, i) in bookChapters" :key="c.id" :value="i">
            第 {{ i + 1 }} 章 · {{ c.title }}
          </option>
        </select>

        <button class="ui-icon-btn" :disabled="bookIndex >= bookChapters.length - 1" title="下一章" @click="gotoBookChapter(bookIndex + 1)"><i class="ri-arrow-right-s-line"></i></button>
        <span class="book-pos" title="第几章 / 共几章">{{ bookIndex + 1 }} / {{ bookChapters.length }}</span>
      </div>
      </Teleport>

      <div class="title-row">
        <input
          v-if="editingTitle"
          v-model="titleDraft"
          class="title-edit-input"
          @blur="saveTitle"
          @keyup.enter="saveTitle"
        />
        <h2 v-else class="article-title" @click="startEditTitle">{{ article.title }}</h2>
        <button v-if="!editingTitle" class="ui-icon-btn" title="编辑" @click="startEditTitle"><i class="ri-edit-line"></i></button>
        <BookmarkToggle :model-value="!!article.bookmarked" @update:model-value="toggleBookmark(article)" />
        <DoneToggle :model-value="!!article.completed" @update:model-value="toggleCompleted(article)" />
      </div>
      <p v-if="article.sentences.length" class="meta">共 {{ article.sentences.length }} 句 · {{ englishWordCount }} 词</p>

      <div class="toolbar">
        <!-- 听力：题目和原文分开看 -->
        <div v-if="isListeningExam && !viewInTopBar" class="seg">
          <button class="seg-btn" :class="{ on: listenView === 'q' }" @click="showListenView('q')">题目</button>
          <button class="seg-btn" :class="{ on: listenView === 't' }" @click="showListenView('t')">原文</button>
          <button class="seg-btn" :class="{ on: listenView === 'both' }" :disabled="!hasScript" :title="hasScript ? '对照' : '缺原文'" @click="showListenView('both')">对照</button>
        </div>
        <div v-if="(!isListeningExam || listenView !== 'q') && !writingSolo" class="seg">
          <button v-for="l in layouts" :key="l.value" class="seg-btn" :class="{ on: layout === l.value }" @click="layout = l.value">{{ l.label }}</button>
        </div>
        <!-- 答案全部收起 / 展开：只看题目练。每道题自己的箭头在小标题旁边 -->
        <button v-if="foldBodies.size && viewSubMode === 'read'" class="ui-icon-btn" :class="{ on: allFolded }" :title="allFolded ? '展开答案' : '收起答案'" @click="toggleFoldAll">
          <i :class="allFolded ? 'ri-expand-up-down-line' : 'ri-contract-up-down-line'"></i>
        </button>
        <!-- 「复述练习」按钮去掉了：跟读模式里把英文关掉就是复述，
             不该是两个并列的模式。 -->
        <!-- 看题目时用不到跟读、听写、导音频（只有题目、没有原文的也一样），收起来 -->
        <template v-if="!onQuestionsView && !writingSolo">
        <button class="ghost-btn" :class="{ on: viewSubMode === 'shadow' }" title="精听" @click="viewSubMode = viewSubMode === 'shadow' ? 'read' : 'shadow'">精听</button>
        <!-- 听写要听原声：有音频的文章才有。造句练习谁都能做（作文、词伙这种不会配音频） -->
        <button v-if="article.audioUrl || article.audioFileName" class="ghost-btn" title="逐句听写" @click="$router.push(`/dictation/article/${article.id}`)">听写</button>
        <button class="ghost-btn" title="造句练习" @click="$router.push(`/practice/article/${article.id}`)">造句</button>
        <!-- 导入音频/视频的入口原来只在右下角 AI 面板的动作列表里，找不到。放到顶栏。 -->
        <button class="ghost-btn" :class="{ on: viewSubMode === 'audioAlign' }" @click="viewSubMode = viewSubMode === 'audioAlign' ? 'read' : 'audioAlign'">音频 / 视频</button>
        </template>
      </div>

      <!--
        听力题目页的录音条：做题要边听边写，录音得在题目页上就能放。
        整段连续播放（不按句停），进度可拖，倍速可调；没导音频时给入口。
        吸顶，往下翻题目也一直在。
      -->
      <div v-if="isListeningExam && listenView !== 't'" class="exam-audio">
        <template v-if="audioObjectUrl">
          <button class="ea-play" :title="examPlaying ? '暂停' : '播放录音'" @click="toggleExamAudio">
            <PlayIcon :playing="examPlaying" :size="24" />
          </button>
          <button class="ea-btn" title="后退 5 秒" @click="nudgeExamAudio(-5)"><i class="ri-replay-5-line"></i></button>
          <span class="ea-time">{{ fmtClock(audioTime) }}</span>
          <input
            class="ea-track"
            type="range"
            min="0"
            :max="audioDuration || 0"
            step="0.1"
            :value="audioTime"
            :style="{ '--p': audioDuration ? (audioTime / audioDuration * 100) + '%' : '0%' }"
            @input="seekAudio(Number(($event.target as HTMLInputElement).value))"
          />
          <span class="ea-time">-{{ fmtClock(Math.max(0, audioDuration - audioTime)) }}</span>
          <button class="ea-btn" title="前进 5 秒" @click="nudgeExamAudio(5)"><i class="ri-forward-5-line"></i></button>
          <select class="ea-rate" :value="shadowRate" title="倍速" @change="setExamRate(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="r in [0.75, 0.9, 1, 1.1, 1.25]" :key="r" :value="r">{{ r }}×</option>
          </select>
          <!-- 六级整段音频挂在了这一节上：拆到 A / B / C -->
          <button v-if="cetSplitHere" class="ghost-btn small" :disabled="!!cetSplitting" title="整段音频拆到 Section A / B / C" @click="splitCetHere">{{ cetSplitting || '拆到 A/B/C' }}</button>
        </template>
        <template v-else>
          <i class="ri-headphone-line ea-none-icon"></i>
          <span class="ea-none">{{ cetSplitting || '暂无录音' }}</span>
          <!-- 六级整套听力是一个音频：导进来按原文对轴，拆成 Section A / B / C 各一段 -->
          <label v-if="isCetListening" class="ghost-btn small" :class="{ disabled: !!cetSplitting }" title="一个音频拆到 Section A / B / C">
            整套音频
            <input type="file" accept="audio/*,video/*" hidden :disabled="!!cetSplitting" @change="onCetFullAudio" />
          </label>
          <button class="ghost-btn small" @click="listenView = 't'; viewSubMode = 'audioAlign'">导入音频</button>
        </template>
      </div>

      <div v-if="article.needsCleanup" class="cleanup-banner">
        <span>口播转录稿，未整理</span>
      </div>

      <!--
        音频元素不在这里：它挂在页面最外层（shared/core/persistentAudio），切页面也不会被移除、不会停。
        对轴模式原来用的是浏览器自带的播放条，现在换成同一个元素的自制控制条。
      -->
      <div v-if="viewSubMode === 'audioAlign' && audioObjectUrl" class="exam-audio align-audio-player">
        <button class="ea-play" :title="examPlaying ? '暂停' : '播放'" @click="toggleExamAudio">
          <PlayIcon :playing="examPlaying" :size="24" />
        </button>
        <button class="ea-btn" title="后退 5 秒" @click="nudgeExamAudio(-5)"><i class="ri-replay-5-line"></i></button>
        <span class="ea-time">{{ fmtClock(audioTime) }}</span>
        <input
          class="ea-track"
          type="range"
          min="0"
          :max="audioDuration || 0"
          step="0.1"
          :value="audioTime"
          :style="{ '--p': audioDuration ? (audioTime / audioDuration * 100) + '%' : '0%' }"
          @input="seekAudio(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="ea-time">-{{ fmtClock(Math.max(0, audioDuration - audioTime)) }}</span>
        <button class="ea-btn" title="前进 5 秒" @click="nudgeExamAudio(5)"><i class="ri-forward-5-line"></i></button>
      </div>

      <!-- 复述面板已并入跟读模式：关掉英文即为复述 -->

      <!-- 跟读模式也能划线做笔记：这个 mouseup 原来只挂在阅读模式那边 -->
      <div v-if="viewSubMode === 'shadow'" class="shadow-panel" @mouseup="onTextSelected">
        <!-- 跟读现在不做识别也不打分，这条提示留着只会误导：
             它说的「没有自动打分」在任何浏览器上都成立。整条去掉。 -->
        <div v-if="alignedCount > 0" class="shadow-bar" :style="shadowBarStyle">
          <div class="sb-drag" title="拖动可以移动这个面板" @pointerdown="onBarDragStart"></div>
          <!-- 播放键居中，两侧留给次要控件，看起来才像个播放器 -->
          <div class="sb-row">
            <div class="sb-left">
              <!-- 循环方式：同级的几个选项排成一行，名称在 title 里 -->
              <div class="loop-seg">
                <button
                  v-for="m in loopModes"
                  :key="m.value"
                  class="loop-btn"
                  :class="{ on: loopMode === m.value }"
                  :title="m.label"
                  @click="loopMode = m.value"
                ><i :class="m.icon"></i></button>
              </div>
            </div>
            <div class="sb-play">
              <button class="ui-icon-btn" title="上一句" @click="jumpShadow(playingIdx - 1)"><i class="ri-arrow-left-s-line"></i></button>
              <button class="dark-btn small play-btn" :title="continuousOn ? '暂停' : '播放'" @click="toggleContinuous">
                <PlayIcon :playing="continuousOn" :size="18" />
              </button>
              <button class="ui-icon-btn" title="下一句" @click="jumpShadow(playingIdx + 1)"><i class="ri-arrow-right-s-line"></i></button>
            </div>
            <span class="sb-right">
              <label class="sb-item" title="点播放 = 一句原声 + 一段留白，留白里自动录音">
                <input v-model="shadowDrill" type="checkbox" /> 跟读
              </label>
              <label class="sb-item" title="句子下面出现输入框，自己把这句写出来">
                <input v-model="reciteMode" type="checkbox" /> 复述
              </label>
              <!-- 放什么：原声 / 自己的录音 / 原声接录音。
                   这儿原来是个「连听 N」按钮，一有录音就冒出来把别的控件挤掉，
                   而且它只会整篇拼一遍播，跟循环、速度、停顿都不搭。
                   挪进下拉之后，逐句播放和整篇循环都按这个来源走。 -->
              <select v-if="recCount" v-model="playSource" class="sl-pick" title="放什么">
                <option value="origin">原声</option>
                <option value="mine">我的录音</option>
                <option value="both">原声 → 我的</option>
              </select>
              <button v-if="recCount" class="ghost-btn small" title="逐句对比原声和自己读的时长" @click="showRecCompare = true">
                对比
              </button>
              <span class="sb-idx">{{ playingIdx >= 0 ? `${playingIdx + 1}/${article.sentences.length}` : '' }}</span>
            </span>
          </div>

          <!-- 有原声就按时间拖（能拖到一句话中间），没有就按句号拖 -->
          <input
            v-if="audioDuration > 0"
            class="sb-seek"
            type="range"
            min="0"
            :max="audioDuration"
            step="0.1"
            :value="audioTime"
            title="播放进度"
            @input="seekAudio(($event.target as HTMLInputElement).valueAsNumber)"
          />
          <input
            v-else-if="article.sentences.length > 1"
            class="sb-seek"
            type="range"
            min="1"
            :max="article.sentences.length"
            :value="(playingIdx >= 0 ? playingIdx : 0) + 1"
            title="播放进度"
            @input="jumpShadow(($event.target as HTMLInputElement).valueAsNumber - 1)"
          />

          <!-- 一行一条拉条：左边选调什么，右边一条通用的拉条。
               三条并排太占地方，竖排又太高，这样最省空间。 -->
          <div class="sb-slider">
            <select v-model="sliderTarget" class="sl-pick">
              <option value="volume">音量</option>
              <option value="rate">速度</option>
              <option value="gap">停顿</option>
            </select>
            <input
              class="sl-range"
              type="range"
              :min="sliderCfg.min"
              :max="sliderCfg.max"
              :step="sliderCfg.step"
              :value="sliderCfg.value"
              @input="onSliderInput(($event.target as HTMLInputElement).valueAsNumber)"
            />
            <span class="sl-val">{{ sliderCfg.text }}</span>
          </div>
        </div>

        <div
          class="shadow-item"
          v-for="(s, i) in article.sentences"
          :key="i"
          :class="{ playing: playingIdx === i }"
          @click="onShadowRowClick(i)"
          :ref="el => setShadowRowRef(el, i)"
        >
          <!-- 跟读模式原来只渲染英文，中英拨杆当然没反应——没有中文可显示 -->
          <div v-if="showEnglish" class="shadow-en">
            <!-- 用 ClickableSentence 而不是裸 span：跟读模式原来鼠标浮上去
                 没有释义，就是因为这里没走那个组件（它才带悬浮查词和标记） -->
            <ClickableSentence
              :text="s.en"
              :sent-idx="i"
              :marks="marksForSentence(i)"
              @token-click="onTokenClick"
              @token-hover="onTokenHover"
            />
            <button class="icon-btn" @click.stop="playSentenceSmart(i)">
              <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
            </button>
          </div>
          <p v-if="showChinese && s.zh" class="shadow-zh">{{ s.zh }}</p>


          <!-- 同上：控制条里的按钮各自 stop 过了，但按钮之间的空白没有 -->
          <div class="shadow-controls" @click.stop>
            <!-- 跟读就是录音，一个按钮：录下声音 + 同时识别打分。
                 之前拆成「开始跟读」和小麦克风两个，各做一半 ——
                 点前者只识别不录音（所以看不到音量波动），点后者只录音不打分。 -->
            <button
              v-if="shadowDrill"
              class="mic-btn"
              :class="{ on: recordingIdx === i }"
              :style="recordingIdx === i ? { '--lv': micLevel } : undefined"
              :title="recordingIdx === i ? '停止' : (hasRec[i] ? '重录' : '录音')"
              @click.stop="toggleRecord(i, s.en)"
            >
              <svg v-if="recordingIdx === i" viewBox="0 0 24 24" width="13" height="13">
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              </svg>
              <svg v-else viewBox="0 0 24 24" width="15" height="15">
                <path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/>
              </svg>
            </button>

            <!-- 一排竖条跟着说话跳动。每根对应一个频段，高低各自变化 -->
            <span v-if="recordingIdx === i" class="wave">
              <i
                v-for="(h, b) in micBands"
                :key="b"
                :style="{ transform: `scaleY(${(0.2 + h * 0.8 * waveShape[b]).toFixed(3)})` }"
              ></i>
            </span>
            <span v-if="recordingIdx === i" class="rec-hint">{{ recSeconds }}s</span>

            <!-- 录完就一行：多长、放一下、删掉。原声用句子右边那个喇叭，不重复放按钮 -->
            <template v-if="shadowDrill && hasRec[i] && recordingIdx !== i">
              <span class="rec-len">{{ recLen[i] ? recLen[i].toFixed(1) + 's' : '已录' }}</span>
              <button class="icon-btn" title="听我读的" @click.stop="playMine(i)">
                <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>
              </button>
              <!-- 原声接着自己的连着放。分两次点中间隔几秒，差别就听不出来了 -->
              <button class="icon-btn" :class="{ on: abIdx === i }" title="原声 → 我的，连着放" @click.stop="playBoth(i)">
                <svg viewBox="0 0 24 24" width="15" height="15">
                  <path fill="currentColor" d="M4 6h2v12H4zM8 5v14l8-7zM18 6h2v12h-2z"/>
                </svg>
              </button>
              <button class="icon-btn danger" title="删掉，重新录" @click.stop="dropRecording(i)">
                <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 7h12l-1 13H7L6 7zm3-3h6l1 2H8l1-2z"/></svg>
              </button>
            </template>

            <!-- 分数先不显示。本机 wav2vec2-base 对短录音的识别很糙，
                 拿它去比对算出来的分只会误导人。等识别质量能看了再放出来。 -->
          </div>

          <!-- 文字版就在录音下面。识别出来的话自动落这儿，也能自己改。
               只用一个箭头收放，不加多余文案。 -->
          <!-- 一直在，只是默认折起来。之前写成"有内容才显示"，
               等于没内容时压根找不到入口 -->
          <!-- 整块吞掉点击：这一行的 @click 是「跳到这句并播放」，
               而点输入框、点折叠箭头都会冒泡上去，本意是想打字，结果开始朗读 -->
          <div v-if="reciteMode" class="recite-wrap" @click.stop>
            <button class="recite-toggle" :title="reciteOpen[i] ? '收起' : '展开'" @click="toggleRecite(i)">
              {{ reciteOpen[i] ? '▾' : '▸' }}
              <span v-if="!reciteOpen[i]" class="recite-peek">{{ reciteDrafts[i] }}</span>
            </button>
            <template v-if="reciteOpen[i]">
              <textarea
                v-model="reciteDrafts[i]"
                class="recite-inline"
                rows="1"
                @input="autoGrow"
                @blur="saveReciteDrafts"
              ></textarea>
            </template>
          </div>
        </div>
      </div>

      <div
        v-else-if="viewSubMode === 'audioAlign'"
        class="align-panel"
        @dragover="onMediaDragOver"
        @dragleave="onMediaDragLeave"
        @drop="onMediaDrop"
      >
        <div v-if="!article.audioFileName" class="drop-zone" :class="{ active: dropActive, busy: videoBusy }">
          <div class="dz-main">{{ videoBusy ? videoProgress : '把视频 / 音频 / 字幕拖到这里' }}</div>
          <div class="dz-actions">
            <label class="ghost-btn" :class="{ disabled: videoBusy }">
              选择视频
              <input type="file" accept="video/*" hidden :disabled="videoBusy" @change="onPickVideo" />
            </label>
            <button class="ghost-btn" :disabled="alignLoading" @click="doPickAudio">
              {{ alignLoading ? '选择中…' : '选择音频' }}
            </button>
          </div>
        </div>
        <div class="align-audio-row" v-else>
          <span :class="article.audioUrl ? 'lib-status' : 'err-text'">{{ article.audioUrl ? '已存入项目' : '仅存在本浏览器' }}「{{ article.audioFileName }}」</span>
          <button class="ghost-btn small" @click="doPickAudio">换一个</button>
          <button class="ghost-btn small" @click="doClearAudio">取消关联</button>
        </div>
        <!-- 关联还在但读不到：以前这里什么都不显示，
             整个播放器和对轴列表凭空消失，看着像功能坏了 -->
        <div v-if="article.audioFileName && !audioObjectUrl" class="align-audio-row">
          <span class="err-text">读不到这个文件</span>
          <button class="ghost-btn small" @click="doPickAudio">重新选择</button>
        </div>
        <p v-if="alignMessage" class="err-text">{{ alignMessage }}</p>

        <div class="align-audio-row">
          <label class="ghost-btn">
            导入字幕
            <input type="file" accept=".srt,.vtt,.txt" hidden @change="onPickSubtitle" />
          </label>
          <!-- 手动标时间点时常需要放慢来听清 -->
          <label v-if="audioObjectUrl" class="sb-item">
            播放速度
            <select v-model.number="alignRate" class="sb-sel">
              <option :value="0.5">0.5x</option>
              <option :value="0.6">0.6x</option>
              <option :value="0.75">0.75x</option>
              <option :value="0.9">0.9x</option>
              <option :value="1">1.0x</option>
              <option :value="1.25">1.25x</option>
            </select>
          </label>
        </div>
        <div class="align-audio-row" v-if="audioObjectUrl">
          <button class="ghost-btn" :disabled="autoAligning" @click="doAutoAlign">
            {{ autoAligning ? '对轴中…' : '按长度估算' }}
          </button>
          <button class="dark-btn" :disabled="myAligning || !audioObjectUrl" @click="doForcedAlign">
            {{ myAligning ? myAlignText : '强制对齐' }}
          </button>
          <button class="ghost-btn" :disabled="myAligning || !audioObjectUrl" @click="doTranscribe">
            {{ myAligning ? '识别中…' : '语音识别对轴' }}
          </button>
        </div>
        <p v-if="subMessage" class="lib-status">{{ subMessage }}</p>

        <div v-if="audioObjectUrl" class="align-list">
          <p class="hint">已对轴 {{ alignedCount }}/{{ article.sentences.length }} 句</p>
          <div class="align-item" v-for="(s, i) in article.sentences" :key="i" :class="{ current: alignCursor === i, done: s.audioStart != null }">
            <span class="align-idx">{{ i + 1 }}</span>
            <span class="align-text">{{ s.en }}</span>
            <span v-if="s.audioStart != null" class="align-time" @click="jumpAudioTo(s.audioStart)">{{ s.audioStart.toFixed(1) }}s</span>
            <button class="ghost-btn small" @click="markSentenceStart(i)">标记开始</button>
          </div>
          <button class="ghost-btn small" @click="markLastSentenceEnd">标记结尾</button>
        </div>
      </div>

      <div v-else class="exam-wrap" :class="{ on: !!article.exam, writing: article.exam?.type === 'writing', listening: isListeningExam, 'show-script': listenView === 't', paired: listenView === 'both', solo: writingSolo }">
      <div class="content" :class="`layout-${layout}`" @mouseup="onTextSelected" @touchend="onTouchSelected">
        <!-- 写作：范文可以有多篇，一行排开；长按进入编辑 -->
        <div
          v-if="article.exam?.type === 'writing' && essayList.length"
          :ref="essayManage.bindList"
          class="essay-tabs ui-manage"
          :class="{ editing: essayManage.editing.value }"
        >
          <div v-for="(e, i) in essayList" :key="e.label" class="essay-tab ui-manage-item" v-bind="essayManage.itemAttrs(i)">
            <button class="chip" :class="{ on: i === essayIndex }" @click="essayManage.guardClick(() => pickEssay(i))">{{ e.label }}</button>
            <CloseButton v-if="essayManage.editing.value" small class="essay-del" title="删除" data-no-drag @click="dropEssay(i)" />
          </div>
          <button v-if="essayManage.editing.value" class="ghost-btn small" data-no-drag @click="essayManage.exit()">完成</button>
        </div>
        <template v-else-if="article.exam?.passageTitle">
          <h3 class="exam-passage-title">{{ article.exam.passageTitle }}</h3>
          <p v-if="article.exam.passageSub" class="exam-passage-sub">
            {{ article.exam.passageSub }}<span v-if="showChinese && article.exam.zh?.[article.exam.passageSub]" class="exam-passage-sub-zh">{{ article.exam.zh[article.exam.passageSub] }}</span>
          </p>
        </template>
        <!-- 默写的统计：英文打开、写过的才有 -->
        <div v-if="showEnglish && recallStats.done" class="recall-bar">
          <span class="rb-cnt" title="已写 / 可默写"><i class="ri-edit-line"></i>{{ recallStats.done }}/{{ recallStats.total }}</span>
          <span class="rb-ok" title="对"><i class="ri-check-line"></i>{{ recallStats.ok }}</span>
          <span v-if="recallStats.close" class="rb-close" title="拼写"><i class="ri-error-warning-line"></i>{{ recallStats.close }}</span>
          <span v-if="recallStats.wrong" class="rb-wrong" title="错"><i class="ri-close-line"></i>{{ recallStats.wrong }}</span>
          <button v-if="recallStats.close + recallStats.wrong" class="ghost-btn small" title="错题重做" @click="clearWrongRecall">重做</button>
          <button class="ghost-btn small" @click="clearAllRecall">清空</button>
        </div>
        <!--
          小标题（从带标题层级的 Word 导进来的）：三种版式都照样显示，不随中英开关隐藏，导航栏大纲点了跳到这里。
          能默写的句子（词伙这种）：关掉英文就是输入框，打开英文自动批改，见 RecallLine。
        -->
        <template v-if="layout === 'sentence'">
          <div
            class="sentence-row"
            @click="onListenRowClick($event, i)"
            :class="[secClass(s), evClass(i), { 'row-playing': rowPlaying(i), 'row-playable': rowPlayable(s), 'row-empty': !showEnglish && !(showChinese && s.zh) && !recallSet.has(i) && !s.head && !s.label, 'row-folded': hiddenRows.has(i) }]"
            :id="`sent-${i}`"
            v-for="(s, i) in article.sentences"
            :key="i"
          >
            <div v-if="s.head || s.label" class="sec-title">
              <!-- 小标题下面的正文（口语的答案）能收起，只看题目练 -->
              <FoldToggle v-if="foldBodies.has(i)" class="sec-fold" side="down" :folded="foldedHeads.has(i)" @update:folded="toggleFold(i)" />
              <ClickableSentence v-if="s.head && /[A-Za-z]{2}/.test(s.en)" tag="span" :text="s.en" :sent-idx="i" :marks="marksForSentence(i)" @token-click="onTokenClick" @token-hover="onTokenHover" />
              <template v-else>{{ s.en || s.zh }}</template>
              <!-- 范文小标题：限时默写（藏起范文，像考场一样写，交卷后 AI 打分） -->
              <button v-if="essaySet.has(i)" class="sec-act" title="限时默写" @click.stop="openWriting(i)"><i class="ri-timer-line"></i></button>
              <p v-if="showChinese && headZh(s)" class="sec-zh">{{ headZh(s) }}</p>
            </div>
            <template v-else>
              <div v-if="showEnglish && s.en" class="en"><button v-if="rowPlayable(s)" class="row-play" :class="{ on: rowPlaying(i) }" :title="rowPlaying(i) ? '暂停' : '从这句放'" @click.stop="playRow(i)"><i :class="rowPlaying(i) ? 'ri-pause-fill' : 'ri-play-fill'"></i></button><QTags v-if="qTagsAt(i).length" :tags="qTagsAt(i)" @pick="pickQTag" /><ClickableSentence :text="s.en" :sent-idx="i" :marks="marksForSentence(i)" @token-click="onTokenClick"
                @token-hover="onTokenHover" /></div>
              <p v-if="showChinese && s.zh" class="zh zh-clickable" @click="onZhSentenceClick(i, $event)"><ZhMarked :text="s.zh" :marks="zhMarksForSentence(i)" /></p>
              <RecallLine
                v-if="recallSet.has(i) && (!showEnglish || recallDrafts[i])"
                :answer="s.en"
                :draft="recallDrafts[i] || ''"
                :reveal="showEnglish"
                @update:draft="setRecallDraft(i, $event)"
              />
            </template>
          </div>
        </template>
        <template v-else-if="layout === 'split'">
          <div class="split-row" :class="[secClass(s), evClass(i), { 'row-folded': hiddenRows.has(i), 'row-playing': rowPlaying(i), 'row-playable': rowPlayable(s) }]" :id="`sent-${i}`" v-for="(s, i) in article.sentences" :key="i" @click="onListenRowClick($event, i)">
            <div v-if="s.head || s.label" class="sec-title">
              <FoldToggle v-if="foldBodies.has(i)" class="sec-fold" side="down" :folded="foldedHeads.has(i)" @update:folded="toggleFold(i)" />
              {{ s.en || s.zh }}
              <button v-if="essaySet.has(i)" class="sec-act" title="限时默写" @click.stop="openWriting(i)"><i class="ri-timer-line"></i></button>
              <p v-if="showChinese && headZh(s)" class="sec-zh">{{ headZh(s) }}</p>
            </div>
            <template v-else>
              <div v-if="showEnglish" class="en">
                <button v-if="rowPlayable(s)" class="row-play" :class="{ on: rowPlaying(i) }" :title="rowPlaying(i) ? '暂停' : '从这句放'" @click.stop="playRow(i)"><i :class="rowPlaying(i) ? 'ri-pause-fill' : 'ri-play-fill'"></i></button>
                <QTags v-if="qTagsAt(i).length" :tags="qTagsAt(i)" @pick="pickQTag" />
                <ClickableSentence :text="s.en" :sent-idx="i" :marks="marksForSentence(i)" @token-click="onTokenClick" @token-hover="onTokenHover" />
                <RecallLine v-if="recallSet.has(i) && recallDrafts[i]" :answer="s.en" :draft="recallDrafts[i]" reveal @update:draft="setRecallDraft(i, $event)" />
              </div>
              <div v-else-if="recallSet.has(i)" class="en">
                <RecallLine :answer="s.en" :draft="recallDrafts[i] || ''" :reveal="false" @update:draft="setRecallDraft(i, $event)" />
              </div>
              <p v-else class="en-placeholder"></p>
              <p v-if="showChinese && s.zh" class="zh zh-clickable" @click="onZhSentenceClick(i, $event)"><ZhMarked :text="s.zh" :marks="zhMarksForSentence(i)" /></p>
              <p v-else class="zh-placeholder"></p>
            </template>
          </div>
        </template>
        <template v-else>
          <!-- 按自然段排：一段英文、紧跟这段的中文，不再整篇堆成两大块 -->
          <template v-for="(para, pi) in paragraphs" :key="'p' + pi">
          <div
            v-if="para.length === 1 && (article.sentences[para[0]].head || article.sentences[para[0]].label)"
            class="para-pair"
            :class="[secClass(article.sentences[para[0]]), { 'row-folded': hiddenRows.has(para[0]) }]"
            :id="`sent-${para[0]}`"
          >
            <div class="sec-title">
              <FoldToggle v-if="foldBodies.has(para[0])" class="sec-fold" side="down" :folded="foldedHeads.has(para[0])" @update:folded="toggleFold(para[0])" />
              {{ article.sentences[para[0]].en || article.sentences[para[0]].zh }}
              <button v-if="essaySet.has(para[0])" class="sec-act" title="限时默写" @click.stop="openWriting(para[0])"><i class="ri-timer-line"></i></button>
              <p v-if="showChinese && headZh(article.sentences[para[0]])" class="sec-zh">{{ headZh(article.sentences[para[0]]) }}</p>
            </div>
          </div>
          <div v-else class="para-pair" :class="{ 'row-folded': para.every(i => hiddenRows.has(i)) }">
            <div v-if="showEnglish" class="block en">
              <template v-for="i in para" :key="i">
                <QTags v-if="qTagsAt(i).length" :tags="qTagsAt(i)" @pick="pickQTag" />
                <ClickableSentence
                  :class="evClass(i)"
                  :text="article.sentences[i].en + ' '"
                  :sent-idx="i"
                  :marks="marksForSentence(i)"
                  @token-click="onTokenClick"
                  @token-hover="onTokenHover"
                  tag="span"
                />
              </template>
            </div>
            <div v-if="showChinese" class="block zh">
              <span v-for="i in para" :key="'bz' + i" class="zh-clickable" @click="onZhSentenceClick(i, $event)"><ZhMarked :text="article.sentences[i].zh" :marks="zhMarksForSentence(i)" /></span>
            </div>
            <template v-for="i in para" :key="'rc' + i">
              <RecallLine
                v-if="recallSet.has(i) && (!showEnglish || recallDrafts[i])"
                :answer="article.sentences[i].en"
                :draft="recallDrafts[i] || ''"
                :reveal="showEnglish"
                @update:draft="setRecallDraft(i, $event)"
              />
            </template>
          </div>
          </template>
        </template>
      </div>
      <ExamPanel
        v-if="article.exam"
        ref="examPanelRef"
        v-model:reveal="examReveal"
        class="exam-side"
        :exam="article.exam"
        :explaining="examExplaining"
        :locatable="examLocatable"
        :answers="article.examAnswers || {}"
        :show-zh="showChinese"
        :essay="article.examEssay || ''"
        :translating="examTranslating"
        :ai-ready="aiReady"
        :tabulating="tabulatingGroup"
        @tabulate="tabulateExamGroup"
        @update="saveExamAnswers"
        @images="saveExamImages"
        @essay="saveExamEssay"
        @translate="translateExam(true)"
        @explain="aiExplainExam"
        @locate="locateQuestion"
        @mouseup="onExamSelected"
      >
        <template #t="{ text }">
          <ClickableSentence
            tag="span"
            class="exam-t"
            :data-exam-text="text"
            :text="text"
            :marks="examMarksFor(text)"
            @token-click="onExamTokenClick"
            @token-hover="onTokenHover"
          />
        </template>
      </ExamPanel>
      </div>

      <!--
        划线卡：荧光一行、画线一行（下面是线型），各管各的，同一段字上可以都有；最下面一行是操作。
        选中一段、点已有的标记，都是这一张。见 card / cardSetFill / cardSetLine。
      -->
      <div v-if="card && (markMenu || editMarkMenu)" class="mark-menu mark-card" :style="{ left: (markMenu || editMarkMenu)?.x + 'px', top: (markMenu || editMarkMenu)?.y + 'px' }" @mousedown.prevent @mouseleave="previewMark = null">
        <div class="mc-lane" :class="{ off: !card.fill && !card.fillId }">
          <b>荧光</b>
          <div class="mc-sws">
            <button
              v-for="c in HL_COLORS"
              :key="c.name"
              class="mc-sw mc-fill"
              :class="{ on: cardFill?.color === c.name }"
              :title="c.label"
              @mouseenter="previewCard('fill', c.name)"
              @click="cardSetFill(c.name)"
              @contextmenu.prevent="defaultHl = c.name"
            ><i :style="{ background: c.hex }"></i></button>
          </div>
          <button class="mc-clr" :class="{ vis: !!card.fillId }" :title="cardFill?.spread ? '去掉这处' : '去掉荧光'" @click="cardClear('fill')"><i class="ri-close-line"></i></button>
        </div>
        <div class="mc-lane" :class="{ off: !card.line }">
          <b>画线</b>
          <div class="mc-sws">
            <button
              v-for="c in HL_COLORS"
              :key="c.name"
              class="mc-sw mc-pen"
              :class="{ on: cardLine?.color === c.name }"
              :title="c.label"
              @mouseenter="previewCard('line', c.name, cardStyleNow)"
              @click="cardSetLine(cardStyleNow, c.name)"
              @contextmenu.prevent="defaultLineColor = c.name"
            ><span class="mm-ic mk-line" :class="[`mk-${cardStyleNow}`, `hl-${c.name}`]" :style="lineVars(cardStyleNow, c.name)"></span></button>
          </div>
          <button class="mc-clr" :class="{ vis: !!card.lineId }" title="去掉画线" @click="cardClear('line')"><i class="ri-close-line"></i></button>
        </div>
        <div class="mc-styles" :class="{ off: !card.line }">
          <button
            v-for="st in LINE_STYLES"
            :key="st.value"
            :class="{ on: cardStyleNow === st.value }"
            @mouseenter="previewCard('line', cardLineColorNow, st.value)"
            @click="cardSetLine(st.value, cardLineColorNow)"
            @contextmenu.prevent="setDefaultLineStyle(st.value)"
          ><span class="mm-ic mk-line" :class="[`mk-${st.value}`, `hl-${cardLineColorNow}`]" :style="lineVars(st.value, cardLineColorNow)"></span>{{ st.title }}</button>
        </div>
        <div class="mc-acts">
          <button @click="cardCopy"><i class="ri-file-copy-line"></i>复制</button>
          <button :disabled="!aiReady" :title="aiReady ? '' : '未配置 API Key'" @click="cardGrammar"><i class="ri-sparkling-2-line"></i>语法分析</button>
          <button v-if="cardFill?.pattern" @click="ungroupPattern(card.fillId || ''); closeFloatingMenus()"><i class="ri-scissors-cut-line"></i>拆开句型</button>
          <button v-if="cardFill" class="danger" @click="removeBookKey(card.fillId || ''); closeFloatingMenus()"><i class="ri-delete-bin-6-line"></i>全书去掉</button>
        </div>
      </div>

      <!-- 笔记里、题目里划重点：和正文同一张卡 —— 荧光一行、画线一行、线型，最下面清除 -->
      <div v-if="noteMarkMenu" class="mark-menu mark-card note-mark-menu" :style="{ left: noteMarkMenu.x + 'px', top: noteMarkMenu.y + 'px' }" @mousedown.prevent>
        <div class="mc-lane">
          <b>荧光</b>
          <div class="mc-sws">
            <button
              v-for="c in HL_COLORS"
              :key="c.name"
              class="mc-sw mc-fill"
              :class="{ on: !noteMarkStyle && noteMarkColor === c.name }"
              :title="c.label"
              @click="applyNoteMark(c.name, '')"
            ><i :style="{ background: c.hex }"></i></button>
          </div>
          <span></span>
        </div>
        <div class="mc-lane">
          <b>画线</b>
          <div class="mc-sws">
            <button
              v-for="c in HL_COLORS"
              :key="c.name"
              class="mc-sw mc-pen"
              :class="{ on: !!noteMarkStyle && noteMarkColor === c.name }"
              :title="c.label"
              @click="applyNoteMark(c.name, noteLineStyle)"
            ><span class="mm-ic mk-line" :class="[`mk-${noteLineStyle}`, `hl-${c.name}`]" :style="lineVars(noteLineStyle, c.name)"></span></button>
          </div>
          <span></span>
        </div>
        <div class="mc-styles">
          <button
            v-for="st in LINE_STYLES"
            :key="st.value"
            :class="{ on: noteLineStyle === st.value }"
            @click="applyNoteMark(noteMarkColor, st.value)"
          ><span class="mm-ic mk-line" :class="[`mk-${st.value}`, `hl-${noteMarkColor}`]" :style="lineVars(st.value, noteMarkColor)"></span>{{ st.title }}</button>
        </div>
        <div class="mc-acts">
          <button class="danger" @click="clearNoteMark"><i class="ri-eraser-line"></i>清除</button>
        </div>
      </div>

      <div v-if="markMenu || editMarkMenu || noteMarkMenu" class="menu-mask" @click="closeFloatingMenus"></div>

      <div v-if="sectionSplitPrompt" class="save-vocab-overlay" @click.self="sectionSplitPrompt = null">
        <div class="save-vocab-box section-split-box">
          <p class="svb-word">{{ sectionSplitPrompt.file.name }} · {{ sectionSplitPrompt.sections.length }} 章</p>
          <div class="section-chip-list">
            <span v-for="s in sectionSplitPrompt.sections" :key="s.title" class="section-chip">{{ s.title }}</span>
          </div>
          <div class="svb-actions">
            <button class="ghost-btn" @click="confirmWholeImport">整篇导入</button>
            <button class="dark-btn" @click="confirmSplitImport">拆成 {{ sectionSplitPrompt.sections.length }} 篇导入</button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="article && sidePanelOpen" class="side-panel">
      <div class="side-panel-body" data-own-scroll :style="sidePanelWidth ? { width: sidePanelWidth + 'px', maxWidth: 'none' } : {}">
        <div class="side-resizer" title="拖动调整宽度" @mousedown="onSideResizeDown"></div>
        <div class="side-resize-handle" title="拖动调整宽度" @mousedown="onSideResizeDown"></div>
        <div class="side-body-scroll">
          <section class="notes-box">
            <div v-if="chapterCount > 1 && !outlineNotes" class="notes-pager">
              <button class="ui-icon-btn" :disabled="chapterPage <= 0" @click="gotoNotePage(chapterPage - 1)" title="上一页"><i class="ri-arrow-left-s-line"></i></button>
              <!-- 选项要用 notePageTitles：书的章节在 bookChapters 里，
                   而这里原来读的是 article.chapters（旧模型的分章），
                   书里那个是空的 —— 分页器显示出来了却一个选项都没有。
                   另外必须走 gotoNotePage：直接 v-model 改值不会先存当前页，
                   用下拉切页编辑内容就丢了。 -->
              <select
                :value="chapterPage"
                class="np-sel"
                @change="gotoNotePage(Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="(t, i) in notePageTitles" :key="i" :value="i">
                  第 {{ i + 1 }}/{{ chapterCount }} 页 · {{ t }}
                </option>
              </select>
              <button class="ui-icon-btn" :disabled="chapterPage >= chapterCount - 1" @click="gotoNotePage(chapterPage + 1)" title="下一页"><i class="ri-arrow-right-s-line"></i></button>
            </div>
            <div
              ref="notesEditorEl"
              class="notes-area"
              contenteditable="true"
              data-placeholder="笔记"
              @input="onNotesInput"
              @blur="saveNotes"
              @paste="onNotesPaste"
              @mouseup="onNotesSelect"
              @click="onNotesAreaClick"
              @pointerdown="onNotesHoldStart"
              @pointermove="onNotesHoldMove"
              @pointerup="cancelNotesHold"
              @pointerleave="cancelNotesHold"
            ></div>

            <!-- 生词收进哪：一个按钮写着现在收进哪，点开往上弹出词书列表 -->
            <div class="vocab-target">
              <button class="vt-btn" :class="{ open: showVocabTargetPicker }" title="生词收进" @click="toggleVocabTargetPicker">
                <i class="ri-book-marked-line"></i>
                <span class="vt-name">{{ effectiveVocabBookName }}</span>
                <i class="ri-arrow-up-s-line vt-caret"></i>
              </button>
              <div v-if="showVocabTargetPicker" class="vt-mask" @click="showVocabTargetPicker = false"></div>
              <transition name="vt-pop">
                <div v-if="showVocabTargetPicker" class="vt-menu">
                  <div class="vt-list">
                    <button class="vt-opt" :class="{ on: !article.vocabBookId }" @click="onVocabTargetSelect('__auto__')">
                      <span class="vt-opt-name">自动</span><i v-if="!article.vocabBookId" class="ri-check-line"></i>
                    </button>
                    <button
                      v-for="g in topLevelVocabBooks"
                      :key="g.id"
                      class="vt-opt"
                      :class="{ on: article.vocabBookId === g.id }"
                      :title="g.name"
                      @click="onVocabTargetSelect(g.id)"
                    >
                      <span class="vt-opt-name">{{ g.name }}</span><i v-if="article.vocabBookId === g.id" class="ri-check-line"></i>
                    </button>
                  </div>
                  <div class="vt-foot">
                    <input
                      v-if="vocabTargetNewName !== null"
                      ref="vocabNewInput"
                      v-model="vocabTargetNewName"
                      class="vt-input"
                      placeholder="名称"
                      @keyup.enter="confirmVocabTargetNew"
                      @keyup.esc="vocabTargetNewName = null"
                    />
                    <button v-else class="ui-icon-btn" title="新建词书" @click="startVocabTargetNew">＋</button>
                  </div>
                </div>
              </transition>
            </div>
          </section>
        </div>
      </div>
    </div>


    <aside v-if="!article" class="article-list-view">
      <div class="search-row">
        <input v-model="articleSearch" class="list-search" placeholder="搜索" />
      </div>

      <div class="list-toolbar">
        <select v-model="groupFilter" class="list-select">
          <option value="all">全部分组（{{ readerStore.articles.filter(a => !a.partOfBook).length }}）</option>
          <option value="none">未分组（{{ ungroupedCount }}）</option>
          <option v-for="g in readerStore.groups" :key="g.id" :value="g.id">{{ g.name }}（{{ groupCount(g.id) }}）</option>
        </select>
        <button class="ghost-btn" @click="showGroupManager = true">管理分组</button>
        <button class="ghost-btn" v-if="!selectMode" @click="selectMode = true">选择</button>
        <button class="ghost-btn" :disabled="restoringFromBackend" :title="restoreMessage" @click="doRestoreFromBackend">
          {{ restoringFromBackend ? '恢复中…' : '从后端恢复' }}
        </button>
        <button class="dark-btn" title="新建 / 导入文章" @click="showImportPanel = true">＋</button>
      </div>
      <p v-if="restoreMessage" class="restore-message">{{ restoreMessage }}</p>
      <div v-if="showNewGroupInput" class="new-group-row">
        <input v-model="newGroupName" placeholder="分组名称" @keyup.enter="doCreateGroup" />
        <button class="ghost-btn small" @click="doCreateGroup">创建</button>
      </div>

      <div v-if="showImportPanel" class="append-mask" @click.self="showImportPanel = false">
      <div class="import-panel">
        <div class="ip-head">
          <span class="append-title">新建 / 导入文章</span>
          <CloseButton title="关闭" @click="showImportPanel = false" />
        </div>
        <textarea
          v-model="pasteText"
          class="paste-area"
          placeholder="正文"
        ></textarea>
        <div class="import-row">
          <input v-model="pasteTitle" class="title-input" placeholder="标题" />
          <select v-model="pasteGroupId" class="list-select">
            <option value="">不分组</option>
            <option v-for="g in readerStore.groups" :key="g.id" :value="g.id">{{ g.name }}</option>
          </select>
        </div>
        <div
          class="drop-zone"
          :class="{ active: fileDropActive, busy: importingFile }"
          @dragover.prevent="fileDropActive = true"
          @dragleave="fileDropActive = false"
          @drop.prevent="onFileDrop"
        >
          <div v-if="importingFile" class="dz-main">解析中…</div>
          <div class="dz-actions">
            <label class="file-btn">
              选择文件
              <input type="file" multiple :accept="SUPPORTED_ARTICLE_EXTS" hidden :disabled="importingFile" @change="onFilePick" />
            </label>
          </div>
        </div>
        <div class="import-row">
          <input v-model="urlInput" class="url-input" placeholder="网址" @keyup.enter="fetchUrl" />
          <button class="dark-btn" :disabled="fetchingUrl" @click="fetchUrl">{{ fetchingUrl ? '抓取中…' : '抓取' }}</button>
        </div>
        <p v-if="urlError" class="err-text">{{ urlError }}</p>
        <button class="start-btn" :disabled="!pasteText.trim()" @click="createFromPaste">导入</button>
      </div>
      </div>

      <div v-if="selectedIds.size" class="batch-bar">
        <span>已选 {{ selectedIds.size }} 篇</span>
        <select v-model="batchMoveTarget" class="list-select">
          <option value="">移动到</option>
          <option value="none">未分组</option>
          <option v-for="g in readerStore.groups" :key="g.id" :value="g.id">{{ g.name }}</option>
        </select>
        <button class="ghost-btn small" :disabled="!batchMoveTarget" @click="doBatchMove">移动</button>
        <button class="ghost-btn small" :disabled="batchCleaning" @click="doBatchCleanup(allSelectedTidied)">
          {{ batchCleaning ? `批量整理中 ${batchCleanProgress}…` : batchCleanLabel }}
        </button>
        <button v-if="batchCleaning" class="ghost-btn small danger" title="停止，已完成的部分保留" @click="unstickBatch">停止</button>
        <button class="ghost-btn small" :disabled="selectedIds.size < 2 || merging" @click="openMergeDialog">
          {{ merging ? '合并中…' : '合并成书' }}
        </button>
        <button class="ghost-btn small danger" @click="doBatchDelete">删除</button>
        <button class="ghost-btn small" @click="selectedIds.clear()">取消</button>
      </div>

      <div v-if="selectMode" class="select-mode-bar">
        <span>选择模式</span>
        <button class="ghost-btn small" @click="selectAll">全选（{{ filteredArticles.length }}）</button>
        <button class="ghost-btn small" @click="exitSelectMode">完成</button>
      </div>
      <div class="article-list" :class="{ selecting: selectMode }">
        <div
          class="article-row"
          v-for="a in filteredArticles"
          :key="a.id"
          :class="{
            sel: selectedIds.has(a.id),
            completed: a.completed,
            busy: cleaningOneId === a.id || !!taskFor(a.id)
          }"
          :draggable="!selectMode"
          @pointerdown="onRowPointerDown(a.id, $event); armDrag(a.id)"
          @pointerup="disarmDrag"
          @pointerleave="disarmDrag"
          @dragstart="onDragStart(a, $event)"
          @dragover.prevent="onDragOver(a, $event)"
          @dragleave="onDragLeave(a)"
          @drop.prevent="onDrop(a)"
          @dragend="onDragEnd"
        >
          <span v-if="dropHintId === a.id" class="drop-line" :class="dropMode"></span>
          <!-- 左侧红色书签：告诉你这一行现在可以拖了 -->
          <span v-if="dragReadyId === a.id || draggingId === a.id" class="drag-flag"></span>
          <div class="a-lead">
            <input
              v-if="selectMode"
              type="checkbox"
              :checked="selectedIds.has(a.id)"
              @click.stop="onRowClick(a.id, $event)"
            />
            <span v-else class="a-lead-ph"></span>
            <BookmarkToggle small :model-value="!!a.bookmarked" @update:model-value="toggleBookmark(a)" />
            <DoneToggle small :model-value="!!a.completed" @update:model-value="toggleCompleted(a)" />
          </div>
          <template v-if="editingListTitleId === a.id">
            <input
              v-model="editingListTitleDraft"
              class="a-title-edit"
              autofocus
              @click.stop
              @pointerdown.stop
              @blur="saveListTitle(a)"
              @keyup.enter="saveListTitle(a)"
              @keyup.esc="cancelListTitleEdit"
            />
            <button class="a-rename-confirm" @click.stop="saveListTitle(a)">✓</button>
            <CloseButton class="a-rename-cancel" @click="cancelListTitleEdit" small />
          </template>
          <span
            v-else
            class="a-title"
            :class="{ 'is-book': a.isBook }"
            @click="selectMode ? onRowClick(a.id, $event) : openBookOrArticle(a)"
          >{{ a.title }}<span v-if="a.isBook" class="book-badge">{{ a.chapterIds?.length || 0 }} 章</span></span>
          <button v-if="editingListTitleId !== a.id" class="a-rename" title="重命名" @click.stop="startListTitleEdit(a)">
            <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
          </button>
          <div class="a-tail">
            <span class="a-flag" :class="{ ghost: !a.needsCleanup }">{{ a.needsCleanup ? '待整理' : '' }}</span>
            <!-- 只显示属于这一篇的进度：以前用的是全局 aligningId，
                 多篇同时跑时进度会串到别的文章那一行 -->
            <span v-if="cleaningOneId === a.id || taskFor(a.id)" class="a-meta a-task" :title="taskFor(a.id)?.detail || cleanupProgress">
              <i class="ui-spin"></i>{{ taskFor(a.id)?.ratio != null ? pctOf(taskFor(a.id)!.ratio) : cleaningOneId === a.id ? cleanPct : '' }}
            </span>
            <!-- 书的章数已经在标题后面的徽章里了，这里不再重复；
                 它自己没有正文，显示句数恒为 0 更没意义 -->
            <span v-else-if="a.isBook"></span>
            <span v-else class="a-meta">{{ a.sentences.length }} 句</span>
            <button class="a-export" :title="a.isBook ? '导出整本' : '导出'" @click.stop="exportOne(a)">导出</button>
            <button
              v-if="cleaningOneId === a.id"
              class="a-cleanup stop"
              title="停止整理"
              @click.stop="stopCleanup"
            >停止</button>
            <button
              v-else
              class="a-cleanup"
              :disabled="!!cleaningOneId || cleanState(a).label === '已整理'"
              :title="cleanState(a).title"
              @click.stop="cleanupOne(a)"
            >{{ cleanState(a).label }}</button>
            <button
              v-if="(a.chapters?.length || 0) > 1"
              class="a-export"
              :disabled="merging"
              title="按章拆成独立文章，原书保留"
              @click.stop="splitBookBack(a)"
            >拆开</button>
            <button class="a-del" @click.stop="removeArticle(a.id)">删除</button>
          </div>
        </div>
        <!-- 列表末尾的新建书：把文章拖到这里也能直接建一本 -->
        <button
          v-if="filteredArticles.length"
          class="new-book-box"
          :class="{ hot: newBookHot }"
          title="新建书"
          @click="createEmptyBook()"
          @dragover.prevent="newBookHot = true"
          @dragleave="newBookHot = false"
          @drop.prevent="onDropToNewBook"
        >
          <i class="ri-add-line nb-plus"></i>
        </button>

        <EmptyState v-if="!filteredArticles.length" />
      </div>
    </aside>
    </div>
  </div>

    <div v-if="showGroupManager" class="append-mask" @click.self="showGroupManager = false">
      <div class="append-box">
        <div class="append-title">管理分组</div>
        <div class="append-list">
          <div v-for="g in readerStore.groups" :key="g.id" class="grp-row">
            <span class="grp-name">{{ g.name }}</span>
            <span class="grp-cnt">{{ groupCount(g.id) }} 篇</span>
            <button class="ghost-btn small" @click="renameGroupById(g.id, g.name)">改名</button>
            <button class="ghost-btn small danger" @click="deleteGroupById(g.id, g.name)">删除</button>
          </div>
          <p v-if="!readerStore.groups.length" class="append-empty">暂无</p>
        </div>
        <div class="merge-actions">
          <input v-model="newGroupName" class="list-search" placeholder="新分组名称" @keydown.enter="doCreateGroup" />
          <button class="ghost-btn small" :disabled="!newGroupName.trim()" @click="doCreateGroup">新建</button>
          <button class="ghost-btn small" @click="showGroupManager = false">关闭</button>
        </div>
      </div>
    </div>

    <div v-if="showMergeDialog" class="append-mask" @click.self="showMergeDialog = false">
      <div class="append-box">
        <div class="append-title">给这本书起个名字</div>
        <input
          v-model="mergeName"
          class="list-search"
          placeholder="书名"
          @keydown.enter="mergeIntoBook"
        />
        <div class="merge-actions">
          <button class="ghost-btn small" @click="showMergeDialog = false">取消</button>
          <button class="ghost-btn small" :disabled="!mergeName.trim() || merging" @click="mergeIntoBook">
            {{ merging ? '合并中…' : '确定' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 桌面版里 window.prompt 不可用，改名、新建书都要用这个输入框 -->
    <div v-if="confirmState" class="append-mask" @click.self="confirmDone(false)">
      <div class="append-box ask-box" role="alertdialog">
        <div class="append-title">{{ confirmState.title }}</div>
        <p v-if="confirmState.detail" class="confirm-detail">{{ confirmState.detail }}</p>
        <div class="ip-head">
          <button class="ghost-btn small" @click="confirmDone(false)">取消</button>
          <button class="dark-btn small danger-btn" @click="confirmDone(true)">{{ confirmState.ok }}</button>
        </div>
      </div>
    </div>

    <div v-if="askState" class="append-mask" @click.self="askCancel">
      <div class="append-box ask-box">
        <div class="append-title">{{ askState.title }}</div>
        <input ref="askInputRef" v-model="askState.value" class="title-input" @keyup.enter="askOk" @keyup.esc="askCancel" />
        <div class="ip-head">
          <button class="ghost-btn small" @click="askCancel">取消</button>
          <button class="dark-btn small" @click="askOk">确定</button>
        </div>
      </div>
    </div>

    <div v-if="showAppendPicker" class="append-mask" @click.self="showAppendPicker = false">
      <div class="append-box">
        <div class="ip-head">
          <span class="append-title">加到《{{ article?.title }}》末尾</span>
          <button class="ghost-btn small" @click="toggleAppendAll">
            {{ appendPicked.size === appendCandidates.length && appendCandidates.length ? '取消全选' : '全选' }}
          </button>
        </div>
        <div class="append-list">
          <label v-for="a in appendCandidates" :key="a.id" class="append-item">
            <input type="checkbox" :checked="appendPicked.has(a.id)" @change="toggleAppendPick(a.id)" />
            <span class="ai-title">{{ a.title }}</span>
            <span class="ai-meta">{{ a.sentences.length }} 句</span>
          </label>
          <EmptyState v-if="!appendCandidates.length" />
        </div>
        <div class="ip-head">
          <button class="ghost-btn small" @click="showAppendPicker = false">取消</button>
          <button class="dark-btn small" :disabled="!appendPicked.size || appending" @click="appendPickedChapters">
            {{ appending ? '添加中…' : `添加（${appendPicked.size}）` }}
          </button>
        </div>
      </div>
    </div>

    <!-- 录音对比。只列能客观量出来的：原声多长、我多长、快了还是慢了。
         不打分 —— 打分要能听懂我读的是什么，本机识别做不到。 -->
    <div v-if="showRecCompare" class="rc-mask" @click.self="showRecCompare = false">
      <div class="rc-card">
        <div class="rc-head">
          <h3>录音对比</h3>
          <CloseButton class="icon-btn" title="关闭" @click="showRecCompare = false" small />
        </div>
        <p class="rc-sum">{{ recCompareSummary || '这篇还没对过轴，只能看自己每句读了多久' }}</p>

        <ul class="rc-list">
          <li class="rc-row rc-hd">
            <span class="rc-no">#</span>
            <span class="rc-text">句子</span>
            <span class="rc-len">原声</span>
            <span class="rc-len">我的</span>
            <span class="rc-verdict">语速</span>
            <span class="rc-pad"></span>
          </li>
          <li v-for="r in recCompareRows" :key="r.idx" class="rc-row">
            <button class="rc-no rc-link" title="回到这一句" @click="gotoSentence(r.idx)">{{ r.idx + 1 }}</button>
            <span class="rc-text">{{ r.text }}</span>
            <span class="rc-len">{{ r.refLen != null ? r.refLen.toFixed(1) + 's' : '' }}</span>
            <span class="rc-len">{{ r.myLen.toFixed(1) }}s</span>
            <span class="rc-verdict" :class="{ off: r.ratio != null && (r.ratio > 1.1 || r.ratio < 0.9) }">{{ r.verdict }}</span>
            <button class="icon-btn" title="原声 → 我的，连着放" @click="playBoth(r.idx)">
              <svg viewBox="0 0 24 24" width="15" height="15">
                <path fill="currentColor" d="M4 6h2v12H4zM8 5v14l8-7zM18 6h2v12h-2z"/>
              </svg>
            </button>
          </li>
        </ul>
      </div>
    </div>

    <WordLookupPopover />
</template>

<script setup lang="ts">
// keep-alive 按名字认组件：切到别的页面时阅读助手不卸载，音频在后台接着播
defineOptions({ name: 'ReadingAssistant' })
import { readJson } from '@/shared/core/safeStorage'
import { ref, computed, onMounted, onBeforeUnmount, onActivated, onDeactivated, defineComponent, h, watch, nextTick, toRef } from 'vue'
import { useReaderStore } from './stores/readerStore'
import { persistentAudio } from '@/shared/core/persistentAudio'
import PlayIcon from '@/src/components/ui/PlayIcon.vue'
import { vocabTargetOf, ensureVocabTarget, relocateReadingVocab } from './readingVocab'
import { defaultHl, quickMark, defaultLineColor, defaultLineStyle } from '@/shared/core/highlightPref'
import ExamPanel from './components/ExamPanel.vue'
import RecallLine from './components/RecallLine.vue'
import { looksLikeExam, parseExamPaper, isUnspokenLine, examTexts, EXAM_PARSER_VERSION } from '@/shared/core/examPaper'
import { stripSiteNoise, titleKey } from '@/shared/core/sitePaste'
import { tidyImportedArticle, needsTidy, looksLikeHeading } from '@/shared/core/importTidy'
import { seriesOf, partOrder } from '@/shared/core/examLibrary'
import { paragraphStartsOf, groupParagraphs } from '@/shared/core/paragraphs'
import { useWordStore } from '@/shared/stores/wordStore'
import { playWord, playSentence } from '@/shared/core/audio'
import { detectBilingual, toEnglishOnlySentences, splitEnglishSentences, isNumberedHeading, isChineseOnly, toChineseOnlySentences, isStructuralLine } from '@/shared/core/textSplit'
import { askAi, AiError } from '@/shared/core/aiClient'
import { isAiConfigured } from '@/shared/core/aiSettings'
import { extractTextFromFile, extractImagesFromFile, extractDocxSections, extractPdfPages, renderPdfPages, stripHtml, SUPPORTED_ARTICLE_EXTS } from '@/shared/core/fileExtract'
import { splitExamBook, partToExam, partTitle, bookTag, partOfExam, figurePages, passageSentences, tidyPrompt, applyTidy, TIDY_SYSTEM, chapterGroup, sortSetChapters, essaysOf, switchEssay, removeEssay } from '@/shared/core/examBook'
import { readDocx, isFigure, IMG_MARK } from '@/shared/core/docxRead'
import { buildOutlineBook, isRecallable, judgeRecall, recallIndexes, upgradeSentences, restructureSentences, CHAPTER_LIMIT, type RowMap, type OutlineBook } from '@/shared/core/outlineBook'
import { findMergeTarget, hintsFrom, planChapters, mergeSentences, outlineOf, type MergeTarget } from '@/shared/core/outlineMerge'
import { remapArticle, remapMakeBankRefs, remapNoteHtml, remapKey, remapIndex } from '@/shared/core/sentenceRemap'
import { readingLang, readingRecall } from '@/shared/core/readingLang'
import { essaySections } from '@/shared/core/writingExam'
import { openWordPopup } from '@/shared/core/wordPopup'
import { MARK_STYLES, isFillMark, isAutoMark, type MarkStyle } from '@/shared/core/markStyle'
import { isBasicWord } from '@/shared/core/basicWords'
import { hlKey, isSpreadable, buildBookHlIndex, spreadHitsForSentence, patternPartsFor, patternKeyOf, type HlSource } from '@/shared/core/bookHighlight'
import { textToNoteHtml, cleanPastedHtml, tidyNotesDom } from '@/shared/core/notePaste'
import { isTableGroup, tabulatePrompt, parseTabulate } from '@/shared/core/examTable'
import { looksLikeCet, splitCetPaper, cetKey, looksLikeCetTranscript, parseCetTranscript, cetGroup, cetChapterTitle, organizeCetLibrary } from '@/shared/core/cetPaper'
import { EXPLAIN_SYSTEM, explainSentences, explainTargets, explainChunks, explainPrompt, parseExplain, applyExplain, evidenceMap, questionMark } from '@/shared/core/examExplain'
import { needsAiEnrich } from '@/shared/core/aiEnrich'
import { sectionRange } from '@/shared/core/sentenceMaking'
import { useRouter } from 'vue-router'
import { stripTranscriptNoise, aiReorganizeTranscript, aiTranslateLines, aiTranslateToEnglish, aiOutlineChapters, aiFixEnglish, analyzeTranscript } from '@/shared/core/transcriptClean'
import { similarityScore } from '@/shared/core/textSimilarity'
import type { Article, ArticleMark, ArticleChapter, ArticleSentence } from '@/shared/types/Article'
import type { WordItem } from '@/shared/types/WordItem'
import { setAgentSelectionContext, setArticleQuickActions, clearArticleQuickActions, setLastQuickActionResult, openAgentPanelWithPrefill, type ArticleQuickAction } from '@/shared/core/agentPanelState'
import { useAgentChatStore } from '@/shared/stores/agentChatStore'
import { readingSidePanelOpen as sidePanelOpen, readingArticleTitle } from '@/shared/core/readingPanelState'
import { openWordLookup, setCollectMarkHook, setCollectedResolver } from '@/shared/core/wordLookup'
import { alignJobs } from '@/shared/core/alignJob'
import { taskFor, startTask, updateTask, finishTask, failTask, endTask, tasks, tickTask, runTask } from '@/shared/core/taskCenter'
import { toast } from '@/shared/core/toast'
import { navToc } from '@/shared/core/navPanelState'
import { recoverFromAliasPorts } from '@/shared/core/legacyAudio'
import { useManageList, moveItem } from '@/shared/core/useManageList'
import WordLookupPopover from '@/apps/word-core/components/WordLookupPopover.vue'
import * as be from '@/shared/core/backendClient'
import { pickArticleAudioFile, getArticleAudio, getArticleAudioFile, clearArticleAudio, audioPickerSupported, saveArticleAudioBlob } from '@/shared/core/audioAlign'
import { uploadArticleAudio } from '@/shared/core/articleAudio'
import { parseSubtitles, alignCuesToSentences } from '@/shared/core/subtitles'

function splitIntoWordTokens(segment: string, onWordClick: (text: string, event: MouseEvent) => void) {
  const tokens = segment.split(/(\s+|[.,!?;:"'()])/g).filter(t => t !== '')
  return tokens.map(t => {
    if (!/^[A-Za-z']+$/.test(t)) return t
    return h('span', {
      class: 'word-token',
      onClick: (e: MouseEvent) => onWordClick(t, e),
      // 悬停查词：单击已被划词标记占用，所以查词走悬停，跟 TypeWords 的
      // WordLookupPopover 一致。停 350ms 才弹，鼠标划过不打扰。
      onMouseenter: (e: MouseEvent) => hoverLookup(t, e.currentTarget as HTMLElement),
      onMouseleave: cancelHoverLookup
    }, t)
  })
}

let hoverTimer: ReturnType<typeof setTimeout> | null = null

function cancelHoverLookup() {
  if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null }
}

function hoverLookup(word: string, el: HTMLElement) {
  cancelHoverLookup()
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    openWordLookup(word, el, async candidates => {
      for (const c of candidates) {
        const hit = wordStore.words.find(w => w.word.toLowerCase() === c.toLowerCase())
        if (hit) return hit
      }
      return null
    })
  }, 350)
}

type ShownMark = { start: number; end: number; id: string; color: string; style?: string }

/**
 * 波浪线的图：12×6 的一段正弦（SVG），横向平铺。
 * 原来用两层 radial-gradient 拼弧，在 125%、150% 这类缩放下两层各自取整，弧接不上，看着像虚线。一层 SVG 不会。
 * 线色从这个颜色的 .hl-* 上的 --hl-ln 实际算出来（自定义色也认），色值只在样式里那一处。
 */
const waveCache = new Map<string, string>()
function waveImage(color: string): string {
  const custom = color === 'custom' ? getComputedStyle(document.documentElement).getPropertyValue('--lb-custom-hl').trim() : ''
  const key = color + custom
  const hit = waveCache.get(key)
  if (hit) return hit
  const probe = (cls: string) => {
    const el = document.createElement('span')
    el.className = cls
    el.style.cssText = 'position:absolute;visibility:hidden;color:var(--hl-ln, currentColor)'
    document.body.appendChild(el)
    const c = getComputedStyle(el).color
    el.remove()
    return c
  }
  const c = probe(`hl-${color}`)
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='12' height='6'><path d='M0 3 Q3 0.6 6 3 T12 3' fill='none' stroke='${c}' stroke-width='2' stroke-linecap='round'/></svg>`
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  // 样式还没装上时取到的是字色：先不缓存，下次再算
  if (c !== probe('')) waveCache.set(key, url)
  return url
}
/** 画线 span 上要带的行内变量（只有波浪线要） */
function lineVars(style?: string, color?: string): Record<string, string> | undefined {
  return style === 'wave' && color ? { '--wave-img': waveImage(color) } : undefined
}

/** 按所有划线的起止点把句子切成段，每段记下盖住它的全部划线（荧光和画线可以叠在一起） */
function sliceOverlappingMarks(text: string, marksIn: ShownMark[]): { start: number; end: number; covers: ShownMark[] }[] {
  const marks = marksIn.filter(m => m.end > m.start)
  if (!marks.length) return [{ start: 0, end: text.length, covers: [] }]
  const points = new Set<number>([0, text.length])
  for (const m of marks) {
    points.add(Math.max(0, m.start))
    points.add(Math.min(text.length, m.end))
  }
  const sorted = [...points].sort((a, b) => a - b)
  const segments: { start: number; end: number; covers: ShownMark[] }[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const s = sorted[i]
    const e = sorted[i + 1]
    if (e <= s) continue
    const covers = marks.filter(m => m.start <= s && m.end >= e).sort((a, b) => (a.end - a.start) - (b.end - b.start))
    segments.push({ start: s, end: e, covers })
  }
  return segments
}

/**
 * 正文一句：单词可点、可悬停查词；划过线的段落里照样拆成单词。
 * 原来划线的一段整个是一个 span、里面没有单词：划了一整句以后，句子里的词点不了、查不了、也划不了（点哪儿都是整句的菜单）。
 * 现在荧光取盖住这段的最短那条（单词的荧光压在句子的荧光上面），画线另包一层，两种同时看得见；
 * 点一个词，打开的是盖住它的最短那条划线的菜单。
 */
const ClickableSentence = defineComponent({
  props: {
    text: { type: String, required: true },
    tag: { type: String, default: 'p' },
    sentIdx: { type: Number, default: -1 },
    marks: { type: Array as () => ShownMark[], default: () => [] }
  },
  emits: ['token-click', 'token-hover'],
  setup(props, { emit }) {
    return () => {
      const text = props.text
      const attrs = { 'data-sent-idx': props.sentIdx >= 0 ? props.sentIdx : undefined }
      try {
        const onWordClick = (t: string, event: MouseEvent) => emit('token-click', { text: t, isWord: true, markId: undefined, event })
        const children: any[] = []
        /**
         * 画线整条只包一层：同一条线盖住的几段（中间夹着单词的荧光）放进同一个外层 span。
         * 原来每一段各包一层、线也各画各的 —— 波浪线在每一段、每个单词的边上重新起头，接缝处高低不齐。
         */
        let group: { line: ShownMark; nodes: any[]; text: string } | null = null
        const flush = () => {
          if (!group) return
          const g = group
          const onLine = (e: MouseEvent) => { if (e.target === e.currentTarget) emit('token-click', { text: g.text, isWord: false, markId: g.line.id, event: e }) }
          // 右键整条线：出这条线的菜单（换颜色、线型、删除）。左键点里面的词是划那个词
          const onLineMenu = (e: MouseEvent) => {
            if (window.getSelection()?.toString().trim()) return
            e.preventDefault()
            emit('token-click', { text: g.text, isWord: false, markId: g.line.id, event: e })
          }
          children.push(h('span', { class: `mk-line mk-${g.line.style} hl-${g.line.color}`, style: lineVars(g.line.style, g.line.color), 'data-line-mark': g.line.id, onClick: onLine, onContextmenu: onLineMenu }, g.nodes))
          group = null
        }
        for (const seg of sliceOverlappingMarks(text, props.marks)) {
          const segText = text.slice(seg.start, seg.end)
          const line = seg.covers.find(m => m.style)
          if (group && group.line.id !== line?.id) flush()
          const out: any[] = []
          if (!seg.covers.length) {
            out.push(...splitIntoWordTokens(segText, onWordClick))
          } else {
            const top = seg.covers[0]
            const fill = seg.covers.find(m => !m.style)
            /**
             * 只盖着画线（没有荧光）的词：点它就是点这个词 —— 一键划线、查词、弹色板都照常。
             * 原来点句子线里的任何一个词都是打开整句的菜单，句子画了线以后里面的词就划不了。
             */
            const inMark = (t: string, event: MouseEvent) => emit('token-click', { text: t, isWord: true, markId: fill ? fill.id : undefined, event })
            const tokens = splitIntoWordTokens(segText, inMark)
            // 点在空格、标点上（不是单词）也算点了这条划线
            const onSelf = (e: MouseEvent) => { if (e.target === e.currentTarget) emit('token-click', { text: segText, isWord: false, markId: top.id, event: e }) }
            if (fill) out.push(h('span', { class: `reading-mark hl-${fill.color}`, onClick: onSelf }, tokens))
            else out.push(...tokens)
          }
          if (line) {
            if (!group) group = { line, nodes: [], text: '' }
            group.nodes.push(...out)
            group.text += segText
          } else children.push(...out)
        }
        flush()
        return h(props.tag, attrs, children)
      } catch (err) {
        console.error('ClickableSentence 渲染失败，退化成纯文本', err)
        return h(props.tag, attrs, text)
      }
    }
  }
})

/**
 * 解析模式里原文句子前面的 Q1、Q2：这句是哪几道题的出处。颜色跟着对错（没作答是主题色），
 * 点一下右边题目栏跳到那道题。
 */
const QTags = defineComponent({
  props: { tags: { type: Array as () => { no: number; mark: string }[], default: () => [] } },
  emits: ['pick'],
  setup(props, { emit }) {
    return () => h('span', { class: 'q-tags' }, props.tags.map(t =>
      h('button', {
        class: ['q-tag', t.mark],
        title: `第 ${t.no} 题的出处，点一下看题`,
        onClick: (e: MouseEvent) => { e.stopPropagation(); emit('pick', t.no) },
        onMouseup: (e: MouseEvent) => e.stopPropagation()
      }, `Q${t.no}`)
    ))
  }
})

const ZhMarked = defineComponent({
  props: {
    text: { type: String, required: true },
    marks: { type: Array as () => { id: string; color: string; zhText?: string; style?: string }[], default: () => [] }
  },
  setup(props) {
    return () => {
      const precise = props.marks.filter(m => m.zhText && props.text.includes(m.zhText!))
      /**
       * 定位不到就**不染色**。
       *
       * 原来是：只要这句有标记，就把整句中文糊上高亮。
       * 划词时如果记下了对应的中文（zhText）还好，可像「收进生词本」这类入口
       * 建的标记根本没有 zhText —— 结果收藏一个单词，整句译文全被点亮，
       * 看着像出了 bug。整句染色传达的信息也没有意义：它并不指向任何具体的词。
       */
      if (!precise.length) return props.text
      const found = precise
        .map(m => ({ idx: props.text.indexOf(m.zhText!), len: m.zhText!.length, color: m.color, style: m.style }))
        .filter(x => x.idx >= 0)
        .sort((a, b) => a.idx - b.idx)
      const segs: any[] = []
      let pos = 0
      for (const f of found) {
        if (f.idx < pos) continue // 跟前一段重叠就跳过，避免交叉高亮
        if (f.idx > pos) segs.push(props.text.slice(pos, f.idx))
        segs.push(h('span', { class: f.style ? `mk-line mk-${f.style} hl-${f.color}` : `reading-mark hl-${f.color}`, style: lineVars(f.style, f.color) }, props.text.slice(f.idx, f.idx + f.len)))
        pos = f.idx + f.len
      }
      if (pos < props.text.length) segs.push(props.text.slice(pos))
      return segs
    }
  }
})

const readerStore = useReaderStore()
// 报当前文章给 AI 助手用
const agentChat = useAgentChatStore()
const wordStore = useWordStore()

const aiReady = computed(() => isAiConfigured())

const SIDE_WIDTH_KEY = 'lb_side_panel_width'
const sidePanelWidth = ref<number | null>(null)
{
  const saved = Number(localStorage.getItem(SIDE_WIDTH_KEY))
  if (saved > 0) sidePanelWidth.value = saved
}
function onSideResizeDown(e: MouseEvent) {
  e.preventDefault()
  const startX = e.clientX
  const panelEl = (e.target as HTMLElement).closest('.side-panel-body') as HTMLElement | null
  const startWidth = sidePanelWidth.value ?? panelEl?.offsetWidth ?? 300
  const onMove = (ev: MouseEvent) => {
    sidePanelWidth.value = Math.min(860, Math.max(240, startWidth - (ev.clientX - startX)))
  }
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    if (sidePanelWidth.value) localStorage.setItem(SIDE_WIDTH_KEY, String(sidePanelWidth.value))
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

const pasteText = ref('')
const pasteTitle = ref('')
const urlInput = ref('')
const urlError = ref('')
const fetchingUrl = ref(false)
const importingFile = ref(false)
const batchMessage = ref('')
/** 页面不再自己画通知，统一交给右下角 CornerStack */
watch(batchMessage, v => {
  if (v) toast(v, /失败|出错|错误/.test(v) ? 'error' : 'info', 6000)
})

function splitToSentences(raw: string, titleForCleanup: string): { sentences: ArticleSentence[]; looksLikeRawTranscript: boolean } {
  // 纯中文稿：没有英文可配对，按中文句号断句，英文一栏留空等翻译。
  // 不这么判的话会掉进英文分句器，整篇被当成一两个超长句。
  if (isChineseOnly(raw)) {
    return { sentences: toChineseOnlySentences(raw), looksLikeRawTranscript: true }
  }

  const direct = detectBilingual(raw)
  if (direct && direct.filter(x => x.zh).length * 2 >= direct.length) {
    return { sentences: direct, looksLikeRawTranscript: false }
  }

  const { text: cleaned, looksLikeRawTranscript } = stripTranscriptNoise(raw, titleForCleanup)
  const bilingual = detectBilingual(cleaned)
  const sentences = bilingual || toEnglishOnlySentences(cleaned)
  const parsedClean = !!bilingual && sentences.filter(x => x.zh).length * 2 >= sentences.length
  return { sentences, looksLikeRawTranscript: looksLikeRawTranscript && !parsedClean }
}

function splitMarkdownSections(text: string): { title: string; text: string }[] | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const heads: { level: number; idx: number; title: string }[] = []
  lines.forEach((l, i) => {
    const m = /^(#{1,4})\s+(.+?)\s*$/.exec(l)
    if (m) heads.push({ level: m[1].length, idx: i, title: m[2].trim() })
  })
  if (heads.length < 3) return splitNumberedSections(lines)
  const byLevel = new Map<number, number>()
  for (const h of heads) byLevel.set(h.level, (byLevel.get(h.level) || 0) + 1)
  let level = 2, best = 0
  for (const [lv, n] of byLevel) if (n > best) { best = n; level = lv }
  const marks = heads.filter(h => h.level === level)
  if (marks.length < 3) return null

  const out: { title: string; text: string }[] = []
  marks.forEach((h, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].idx : lines.length
    const body = lines.slice(h.idx + 1, end).join('\n').trim()
    if (!body) return
    if (isTocTitle(h.title)) return
    out.push({ title: h.title, text: stripLeadingToc(body, marks.map(x => x.title)) })
  })
  return out.length >= 3 ? out : null
}

/**
 * 没有 # 标题时的兜底：按「编号 + 英文题目」切章。
 * Word/PDF 导出的资料书常常整篇都是 Normal 样式，一个标题层级都没有，
 * 但正文里的 `1. Some people believe that…` 就是天然的章节分界。
 */
function splitNumberedSections(lines: string[]): { title: string; text: string }[] | null {
  const marks: number[] = []
  lines.forEach((l, i) => { if (isNumberedHeading(l)) marks.push(i) })
  if (marks.length < 3) return null
  const out: { title: string; text: string }[] = []
  marks.forEach((idx, i) => {
    const end = i + 1 < marks.length ? marks[i + 1] : lines.length
    const body = lines.slice(idx + 1, end).join('\n').trim()
    if (!body) return
    out.push({ title: lines[idx].trim().replace(/\s+/g, ' ').slice(0, 80), text: body })
  })
  return out.length >= 3 ? out : null
}

function isTocTitle(t: string): boolean {
  return /^\s*(目录|目\s*录|contents?|table of contents|索引|章节列表)\s*$/i.test(t)
}

function stripLeadingToc(body: string, allTitles: string[]): string {
  const norm = (t: string) => t.replace(/[\s\u3000·，,.。:：/、\-—]+/g, '').toLowerCase()
  const titleSet = new Set(allTitles.map(norm).filter(Boolean))
  const lines = body.split('\n')
  let i = 0
  let hits = 0
  while (i < lines.length) {
    const raw = lines[i].trim()
    if (!raw) { i++; continue }
    const key = norm(raw.replace(/^[-*+>\d.、]+\s*/, '').replace(/\\$/, ''))
    if (!key) { i++; continue }
    const isEntry = titleSet.has(key) || [...titleSet].some(t => t && (key.includes(t) || t.includes(key)) && Math.abs(t.length - key.length) < 6)
    if (isEntry || isTocTitle(raw)) { hits++; i++; continue }
    break
  }
  return hits >= 3 ? lines.slice(i).join('\n').trim() : body
}

/**
 * 试题：正文照常分句，题目单独存结构。
 * 不走切章 —— 题号「1」「2」会被当成编号标题切出一串目录。
 */
function buildExamArticle(title: string, raw: string, source: string, sourceUrl?: string, groupId?: string): Article | null {
  const exam = parseExamPaper(raw, title)
  // 听力题目页可以没有原文（原文在另一页，导入后按标题自动配上）
  if (!exam || (!exam.passage.trim() && !(exam.type === 'listening' && exam.groups.length))) return null
  const finalTitle = title || exam.title || exam.passageTitle || '未命名试题'
  const now = new Date().toISOString()
  return {
    id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: finalTitle,
    rawEnglish: raw,
    sentences: exam.passage.trim() ? examSentences(exam.passage, finalTitle) : [],
    source,
    sourceUrl,
    notes: '',
    reciteDraft: '',
    needsCleanup: false,
    groupId: groupId || undefined,
    marks: [],
    exam,
    examAnswers: {},
    createdAt: now,
    updatedAt: now
  }
}

/**
 * 对轴时跳过标了 noAlign 的句子：只把要朗读的句子交给对齐，结果再按原下标放回。
 * 听力原文里夹的 Part 1、题组标题这些音频里没有，硬塞进去会把后面整段带偏。
 */
function alignSkipping(
  align: (s: string[], w: any[], d?: number, bi?: boolean) => any[],
  rateOf: (t: any[]) => number,
  sentences: ArticleSentence[],
  words: any[],
  dur: number | undefined
): { timings: any[]; rate: number } {
  const keep = sentences.map((_, i) => i).filter(i => !sentences[i].noAlign && sentences[i].en.trim())
  const got = align(keep.map(i => sentences[i].en), words, dur, looksBilingual(keep.map(i => sentences[i])))
  const timings: any[] = new Array(sentences.length).fill(undefined)
  keep.forEach((i, k) => { timings[i] = got[k] })
  return { timings, rate: rateOf(got) }
}

/** 试题正文分句：标出自然段，Part 1 这类不朗读的行对轴时跳过 */
function examSentences(passage: string, title: string): ArticleSentence[] {
  const one = (text: string): ArticleSentence[] => {
    const sentences = splitToSentences(text, title).sentences
    const starts = paragraphStartsOf(sentences, text)
    return sentences.map((s, i) => ({
      ...s,
      ...(starts.has(i) ? { para: true } : {}),
      ...(isUnspokenLine(s.en) ? { noAlign: true } : {})
    }))
  }
  /**
   * 正文里的小标题（没有句号的短行）单独成一句。
   * 原来分句器只认英文句号，小标题会跟下一段粘成一句：「Researchers are working to reduce these threats A Last year, …」
   * 下一段是中文（双语稿里这一行的译文）的不算小标题。
   */
  const paras = passage.split(/\n{2,}/)
  const out: ArticleSentence[] = []
  let buf: string[] = []
  const flush = () => { if (buf.length) { out.push(...one(buf.join('\n\n'))); buf = [] } }
  paras.forEach((p, i) => {
    const next = paras[i + 1] || ''
    if (looksLikeHeading(p) && !/[\u4e00-\u9fff]/.test(next.slice(0, 20))) {
      flush()
      out.push({ en: p.trim(), zh: '', para: true, ...(isUnspokenLine(p) ? { noAlign: true } : {}) })
    } else buf.push(p)
  })
  flush()
  return out
}

function buildArticle(title: string, raw: string, source: string, sourceUrl?: string, groupId?: string): Article {
  // 做题网站整页复制带进来的按钮、播放器、快捷键说明，先去掉
  raw = stripSiteNoise(raw)
  title = (title || '').trim()
  if (looksLikeExam(raw)) {
    const ex = buildExamArticle(title, raw, source, sourceUrl, groupId)
    if (ex) return tidyImportedArticle(ex).article
  }
  const finalTitle = title || '未命名文章'
  const secs = splitMarkdownSections(raw)
  const sentences: ArticleSentence[] = []
  const chapters: ArticleChapter[] = []
  let needsCleanup = false

  if (secs && secs.length >= 2) {
    for (const sec of secs) {
      chapters.push({ title: sec.title, sentenceIndex: sentences.length })
      const r = splitToSentences(sec.text, sec.title)
      sentences.push(...r.sentences)
      if (r.looksLikeRawTranscript) needsCleanup = true
    }
  } else {
    const r = splitToSentences(raw, finalTitle)
    sentences.push(...r.sentences)
    needsCleanup = r.looksLikeRawTranscript
  }

  const now = new Date().toISOString()
  return {
    id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: finalTitle,
    rawEnglish: raw,
    sentences,
    source,
    sourceUrl,
    notes: '',
    reciteDraft: '',
    needsCleanup,
    groupId: groupId || undefined,
    marks: [],
    chapters: chapters.length > 1 ? chapters : undefined,
    createdAt: now,
    updatedAt: now
  }
}

/** 导入一篇：保存后整理真题（同名的题目和原文合成一篇，收进《剑雅N》） */
async function saveImported(a: Article) {
  await readerStore.saveArticle(a)
  await organizeExamsQuietly()
}

/** 整理真题，有改动就在右下角说一声；当前打开的那篇被并掉了就跳到合并后的那篇 */
async function organizeExamsQuietly() {
  const openId = article.value?.id
  const openKey = titleKey(article.value?.title || '')
  const r = await readerStore.organizeExams()
  const parts: string[] = []
  if (r.merged.length) parts.push(`${r.merged.length} 个部分的题目和原文合成了一套（${r.merged.slice(0, 3).join('、')}${r.merged.length > 3 ? '…' : ''}）`)
  if (r.shelved.length) parts.push(`${r.shelved.length} 篇收进了真题书`)
  if (parts.length) batchMessage.value = `已整理：${parts.join('；')}`
  if (openId && !readerStore.articles.some(x => x.id === openId)) {
    const hit = readerStore.articles.find(x => !x.isBook && titleKey(x.title) === openKey && x.exam)
    if (hit) openArticle(hit.id)
  }
}

async function createFromPaste() {
  if (!pasteText.value.trim()) return
  // 四六级整套：一部分一章，存成一本书；听力原文并进已有的那本
  if ((looksLikeCetTranscript(pasteText.value) && await attachCetScript(pasteText.value)) ||
      (looksLikeCet(pasteText.value) && await saveCetBook(pasteText.value, pasteTitle.value, pasteGroupId.value))) {
    pasteText.value = ''
    pasteTitle.value = ''
    showImportPanel.value = false
    return
  }
  const a = buildArticle(pasteTitle.value, pasteText.value, 'paste', undefined, pasteGroupId.value)
  await saveImported(a)
  pasteText.value = ''
  pasteTitle.value = ''
  showImportPanel.value = false
}

const sectionSplitPrompt = ref<{ file: File; sections: { title: string; text: string }[] } | null>(null)

const fileDropActive = ref(false)

/** 拖文件进来 = 选文件，走同一条导入路径 */
async function onFileDrop(e: DragEvent) {
  fileDropActive.value = false
  const files = Array.from(e.dataTransfer?.files || [])
  if (!files.length) return
  await importFiles(files)
}

async function onFilePick(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  await importFiles(files)
}


async function importFiles(files: File[]) {
  importingFile.value = true
  urlError.value = ''
  batchMessage.value = ''
  let ok = 0
  const failMsgs: string[] = []
  try {
    for (const file of files) {
      try {
        // 本软件导出的包：原样导回（文章、音频、对轴、笔记、答案）
        if (/\.zip$/i.test(file.name)) {
          const n = await importPackageFile(file)
          batchMessage.value = `已从《${file.name}》导回 ${n} 篇`
          ok++
          continue
        }
        // 整本真题：拆成一本书，一个模块一章
        if (/\.pdf$/i.test(file.name) && await importExamBook(file)) { ok++; continue }
        if (/\.docx$/i.test(file.name) && await importExamDocx(file)) { ok++; continue }
        // 自己整理的资料（标题 1~6 分好了层）：按标题拆成一本书，章内的小标题当大纲
        if (/\.docx$/i.test(file.name) && await importOutlineDocx(file)) { ok++; continue }
        const text = await extractTextFromFile(file)
        if (/\.pdf$/i.test(file.name) && text.replace(/\s+/g, '').length < 200) throw new Error('PDF 无文字层')
        if (looksLikeCetTranscript(text) && await attachCetScript(text)) { ok++; continue }
        if (looksLikeCet(text) && await saveCetBook(text, '', pasteGroupId.value)) { ok++; continue }
        const a = buildArticle(file.name.replace(/\.[^.]+$/, ''), text, 'file', undefined, pasteGroupId.value)
        // 试题文件里的图（作文图表、听力地图）一并挂到题目栏
        if (a.exam) {
          const images = await extractImagesFromFile(file)
          if (images.length) a.exam = { ...a.exam, images }
        }
        await saveImported(a)
        ok++
      } catch (err) {
        failMsgs.push(`${file.name}：${err instanceof Error ? err.message : '解析失败'}`)
      }
    }
    if (files.length > 1) {
      batchMessage.value = `批量导入完成：成功 ${ok} 篇${failMsgs.length ? `，失败 ${failMsgs.length} 篇（${failMsgs.join('；')}）` : ''}`
    } else if (failMsgs.length) {
      urlError.value = failMsgs[0]
    }
  } finally {
    importingFile.value = false
  }
}

/**
 * 整本真题（剑雅这类）→ 一本书。
 * 每套的听力 4 段、阅读 3 篇、写作 2 题、口语各成一章；听力原文和书后答案归到对应的章。
 * 拆分、原文、答案都是规则做的；题目的版面（表格、分栏）导入后再交给 AI 整理。
 */
async function importExamBook(file: File): Promise<boolean> {
  const { pages, pdfPage } = await extractPdfPages(file)
  const sk = splitExamBook(pages)
  if (!sk) return false
  // 图片题、地图、图表：把原书那几页渲染成图挂在题目上。
  // 一张横页扫两页的扫描件，拆出来的页号和 PDF 的页号不一样，要换算
  const figs = new Set<number>()
  for (const p of sk.parts) for (const n of figurePages(p)) figs.add(n)
  const rendered = await renderPdfPages(file, [...new Set([...figs].map(n => pdfPage[n - 1]))])
  const images: Record<number, string> = {}
  for (const n of figs) if (rendered[pdfPage[n - 1]]) images[n] = rendered[pdfPage[n - 1]]
  await saveExamBook(sk, file.name.replace(/\.[^.]+$/, ''), {
    figuresOf: p => figurePages(p).map(n => images[n]).filter(Boolean),
    groupId: pasteGroupId.value || undefined
  })
  return true
}

/**
 * 整本真题的 Word 版（PDF 转出来的那种）。
 * 文字、表格、文本框按文档顺序读出来再拆；题目里的图（地图、图表、图片选项）是 Word 里真正的图片，
 * 原样挂到它所在的那个模块上。分隔线、项目符号这类小图不要。
 */
async function importExamDocx(file: File): Promise<boolean> {
  const doc = await readDocx(await file.arrayBuffer())
  const sk = splitExamBook([doc.lines])
  if (!sk) return false
  const urls = new Map<string, string>()
  const urlOf = (id: string): string => {
    if (urls.has(id)) return urls.get(id)!
    const img = doc.images[id]
    let bin = ''
    for (let i = 0; i < img.data.length; i += 0x8000) bin += String.fromCharCode(...img.data.subarray(i, i + 0x8000))
    const url = `data:${img.mime};base64,${btoa(bin)}`
    urls.set(id, url)
    return url
  }
  await saveExamBook(sk, file.name.replace(/\.[^.]+$/, ''), {
    figuresOf: p => [...new Set(p.figures || [])].filter(id => doc.images[id] && isFigure(doc.images[id])).slice(0, 8).map(urlOf),
    groupId: pasteGroupId.value || undefined
  })
  return true
}

/**
 * 带标题层级的 Word（雅思口语、作文这类自己整理的资料）→ 一本书。
 * 拆章、认词伙、配中英全是规则做的（shared/core/outlineBook.ts），不调 AI。
 * 只拆出一章的，存成一篇带大纲的文章。标题不够三个的不走这条路，回到普通导入。
 */
async function importOutlineDocx(file: File): Promise<boolean> {
  const doc = await readDocx(await file.arrayBuffer())
  const fileTitle = file.name.replace(/\.[^.]+$/, '')
  const lines = doc.lines.map((t, i) => ({ text: t.startsWith(IMG_MARK) ? '' : t, level: doc.heads[i] || 0 }))
  let book = buildOutlineBook(lines, fileTitle)
  if (!book) return false
  // 以前导过的同一份文档（改过再导）：并进原来那本，拆章照旧书的拆法
  const old = findMergeTarget(readerStore.articles, book)
  if (old?.target.isBook) book = buildOutlineBook(lines, fileTitle, CHAPTER_LIMIT, hintsFrom(old.chapters)) || book
  const now = new Date().toISOString()
  const stamp = Date.now().toString(36)
  const groupId = pasteGroupId.value || undefined
  const toArticle = (c: (typeof book.chapters)[number], i: number, partOfBook?: string): Article => ({
    id: `art-${stamp}-${i}`,
    title: c.title,
    rawEnglish: c.raw,
    sentences: c.sentences,
    source: 'file',
    notes: '',
    reciteDraft: '',
    needsCleanup: false,
    groupId,
    marks: [],
    chapters: c.outline.length ? c.outline : undefined,
    ...(c.path.length ? { tocPath: c.path } : {}),
    ...(partOfBook ? { partOfBook } : {}),
    createdAt: now,
    updatedAt: now
  })
  if (old) {
    await updateOutlineBook(old, book, toArticle)
    return true
  }
  if (book.chapters.length === 1) {
    await readerStore.saveArticle({ ...toArticle(book.chapters[0], 0), title: book.title })
    toast(`《${book.title}》${book.chapters[0].outline.length} 个小标题`, 'ok')
    return true
  }
  const bookId = `book-${stamp}`
  const chapters = book.chapters.map((c, i) => toArticle(c, i, bookId))
  for (const c of chapters) await readerStore.saveArticle(c)
  await readerStore.saveArticle({
    id: bookId,
    title: book.title,
    sentences: [],
    rawEnglish: '',
    source: 'file',
    notes: '',
    groupId,
    marks: [],
    isBook: true,
    chapterIds: chapters.map(c => c.id),
    lastLearnIndex: 0,
    createdAt: now,
    updatedAt: now
  } as Article)
  const phrases = chapters.reduce((k, c) => k + c.sentences.filter(isRecallable).length, 0)
  toast(`《${book.title}》${chapters.length} 章${phrases ? ` · ${phrases} 条可默写` : ''}`, 'ok')
  return true
}

/**
 * 同一份文档改过以后再导入：并进原来那本（shared/core/outlineMerge.ts）。
 * 学过的不动：旧句子一条不删、一个字不改，划线、默写、笔记、题库、书签都在；新文档多出来的行插到对应位置，
 * 旧句子没有中文、新文档里有的补上；新章插在它前一章后面，新文档里没有的旧章留着。
 */
async function updateOutlineBook(
  t: MergeTarget,
  book: OutlineBook,
  make: (c: OutlineBook['chapters'][number], i: number, partOfBook?: string) => Article
) {
  const isBook = !!t.target.isBook
  const plan = isBook ? planChapters(t.chapters, book.chapters) : { match: [t.target.id], order: [t.target.id] }
  const maps = new Map<string, RowMap>()
  const created = new Map<number, string>()
  let rows = 0
  let filled = 0
  for (let j = 0; j < book.chapters.length; j++) {
    const c = book.chapters[j]
    const id = plan.match[j]
    if (!id) {
      const a = make(c, j, t.target.id)
      await readerStore.saveArticle({ ...a, groupId: t.target.groupId })
      created.set(j, a.id)
      continue
    }
    const cur = readerStore.articles.find(x => x.id === id)
    const m = cur ? mergeSentences(cur.sentences, c.sentences) : null
    if (!cur || !m) continue
    rows += m.added
    filled += m.filled
    if (id === recallOwner) flushRecallDrafts()
    maps.set(id, m.map)
    const moved = remapArticle(cur, m.sentences, m.map)
    const outline = outlineOf(m.sentences)
    await readerStore.saveArticle({
      ...moved,
      chapters: outline.length ? outline : moved.chapters,
      rawEnglish: c.raw,
      notes: remapNoteHtml(cur.notes || '', id, m.map, true),
      ...(cur.chapterNotes ? { chapterNotes: cur.chapterNotes.map(h => remapNoteHtml(h || '', id, m.map, true)) } : {})
    })
    // 断句不同时补进来的整段中文：下次打开按句配回各句（restructureSentences）
    upgradedIds.delete(id)
  }
  let ids = [t.target.id]
  if (isBook) {
    ids = plan.order.map(x => (typeof x === 'number' ? created.get(x) : x)).filter(Boolean) as string[]
    const b = readerStore.articles.find(x => x.id === t.target.id)!
    // 笔记页按章存（第 k 页是第 k 章的）：插了新章要按 id 重排，和 mergeBookInto 一样
    const noteById = new Map<string, string>()
    ;(b.chapterIds || []).forEach((id, k) => { const n = b.chapterNotes?.[k]; if (n) noteById.set(id, n) })
    const reading = b.chapterIds?.[b.lastLearnIndex || 0]
    await readerStore.saveArticle({
      ...b,
      chapterIds: ids,
      ...(b.chapterNotes ? { chapterNotes: ids.map(id => noteById.get(id) || '') } : {}),
      lastLearnIndex: Math.max(0, reading ? ids.indexOf(reading) : 0)
    })
  }
  await remapStoredRefs(ids, maps, isBook ? t.target : null, t.target.id)
  const parts = [created.size ? `新增 ${created.size} 章` : '', rows ? `${rows} 句` : '', filled ? `补中文 ${filled} 处` : ''].filter(Boolean)
  toast(parts.length ? `《${t.target.title}》已更新 · ${parts.join(' · ')}` : `《${t.target.title}》无新内容`, 'ok')
}

/**
 * 四六级整套真题（shared/core/cetPaper）：写作、听力 A/B/C、选词填空、长篇阅读、仔细阅读两篇、翻译，一部分一章，存成一本书。
 * 拆不出来返回 false，调用方照普通文章导入。
 */
/**
 * 四六级收进「英语六级 / 英语四级」一本书（cetPaper.organizeCetLibrary）：
 * 一套一本的旧书搬进去、单独一篇的听力原文并进对应的听力、写作翻译的格式摆正、按年月套排好。
 * 打开阅读助手、导入四六级之后各跑一次；没有要动的什么都不做。
 */
let cetOrganizing = false
async function organizeCet(): Promise<boolean> {
  if (cetOrganizing) return false
  cetOrganizing = true
  try {
    const plan = organizeCetLibrary(readerStore.articles as any[])
    if (!plan.save.length && !plan.remove.length) return false
    for (const a of plan.save) await readerStore.saveArticle(a as Article)
    if (plan.remove.length) await readerStore.deleteArticles(plan.remove)
    const openId = article.value?.id || readerStore.currentId
    if (openId && plan.moved[openId]) openArticle(plan.moved[openId])
    if (plan.summary.length) toast(`已收进「${plan.save.find(x => x.isBook)?.title || '英语六级'}」：${plan.summary.length} 项`, 'ok')
    if (plan.realign.length) void realignCetScripts(plan.realign)
    return true
  } finally {
    cetOrganizing = false
  }
}

/**
 * 听力原文补上了录音里念的考试说明、题组说明之后，原来的句子时间作废：拿各节已经挂着的音频重新对轴（排队）。
 */
async function realignCetScripts(ids: string[]) {
  const { decodeTo16k } = await import('@/shared/core/w2v2Aligner')
  const { startAlignJob } = await import('@/shared/core/alignJob')
  let n = 0
  for (const id of ids) {
    const a = readerStore.articles.find(x => x.id === id)
    if (!a?.audioUrl) continue
    try {
      const res = await fetch(a.audioUrl)
      if (!res.ok) continue
      const pcm = await decodeTo16k(await res.blob())
      if (startAlignJob(a.id, pcm, a.title)) n++
    } catch (e) {
      console.warn('[四六级] 重新对轴失败：', a.title, e)
    }
  }
  if (n) toast(`${n} 节听力原文补上了考试说明，重新对轴中`, 'ok')
}

async function saveCetBook(raw: string, title: string, groupId?: string): Promise<boolean> {
  const r = splitCetPaper(raw, title.trim())
  const key = r ? cetKey(r.title) : ''
  if (!r || !key) return false
  const now = new Date().toISOString()
  const stamp = Date.now().toString(36)
  // 合集里已经有的部分不动（作答、解析、划线、原文、音频都在上面），只补没有的
  const have = new Set(readerStore.articles.filter(a => !a.isBook && cetGroup(a.title)?.key === key).map(a => cetGroup(a.title)!.part))
  const add = r.parts.filter(p => !have.has(p.name))
  for (const [i, p] of add.entries()) {
    await readerStore.saveArticle({
      id: `art-${stamp}-${i}`, title: cetChapterTitle(key, p.name), rawEnglish: p.exam.passage,
      sentences: p.exam.passage ? passageSentences(p.exam.passage).map(x => ({ ...x, zh: '' })) : [],
      source: 'file', notes: '', reciteDraft: '', needsCleanup: false, groupId, marks: [],
      exam: p.exam, examAnswers: {}, createdAt: now, updatedAt: now
    } as Article)
  }
  await organizeCet()
  const set = cetGroup(cetChapterTitle(key, '写作'))!.set
  toast(add.length ? `${set} · ${add.length} 部分` : `${set} 已存在`, 'ok')
  const first = readerStore.articles.find(a => cetGroup(a.title)?.key === key && !a.isBook)
  if (first) openArticle(first.id)
  return true
}

/**
 * 四六级听力原文：先存成一篇，再由 organizeCet 并进那一套的听力 Section A / B / C（并进去了这一篇就删掉）。
 * 那一套还没导进来：先留着这一篇，以后导入卷子时自动并进去。
 */
async function attachCetScript(raw: string): Promise<boolean> {
  const t = parseCetTranscript(raw)
  const key = t ? cetKey(t.title) : ''
  if (!t || !key) return false
  const now = new Date().toISOString()
  const id = `art-${Date.now().toString(36)}-script`
  const title = `听力原文 ${cetGroup(cetChapterTitle(key, '写作'))!.set}`
  await readerStore.saveArticle({
    id, title, rawEnglish: raw, sentences: passageSentences(raw).map(x => ({ ...x, zh: '' })),
    source: 'file', notes: '', reciteDraft: '', needsCleanup: false, marks: [], createdAt: now, updatedAt: now
  } as Article)
  await organizeCet()
  if (readerStore.articles.some(a => a.id === id)) toast(`${title}：未找到这一套的听力`, 'error')
  else {
    toast(`${title} · 已并入`, 'ok')
    const first = readerStore.articles.find(a => cetGroup(a.title)?.key === key && cetGroup(a.title)?.kind === 'listening')
    if (first) openArticle(first.id)
  }
  return true
}

/**
 * 拆好的骨架存成一本书。
 * old：以前整本当一篇导进来的那条文章 —— 原地变成书（id、分组、置顶、书签不变），
 * 已经翻过的句子按英文原句带到各章里，不用重翻。
 */
async function saveExamBook(
  sk: NonNullable<ReturnType<typeof splitExamBook>>,
  bookTitle: string,
  opts: { figuresOf?: (p: NonNullable<ReturnType<typeof splitExamBook>>['parts'][number]) => string[]; groupId?: string; old?: Article } = {}
) {
  const tag = bookTag(bookTitle)
  const now = new Date().toISOString()
  const stamp = Date.now().toString(36)
  const bookId = opts.old?.id || `book-${stamp}`
  const groupId = opts.old ? opts.old.groupId : opts.groupId
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const zhByEn = new Map((opts.old?.sentences || []).filter(x => x.zh).map(x => [norm(x.en), x.zh]))
  const chapters: Article[] = sk.parts.map((p, i) => {
    const exam = partToExam(p)
    const imgs = opts.figuresOf ? opts.figuresOf(p) : []
    if (imgs.length) exam.images = imgs
    const base: Article = {
      id: `art-${stamp}-${i}`,
      title: partTitle(p, tag),
      rawEnglish: exam.passage,
      sentences: passageSentences(exam.passage).map(x => ({ ...x, zh: zhByEn.get(norm(x.en)) || '' })),
      source: 'file',
      notes: '',
      reciteDraft: '',
      needsCleanup: false,
      groupId,
      marks: [],
      partOfBook: bookId,
      createdAt: now,
      updatedAt: now
    }
    return p.kind === 'speaking' ? base : { ...base, exam, examAnswers: {} }
  })
  for (const c of chapters) await readerStore.saveArticle(c)
  await readerStore.saveArticle({
    ...(opts.old || {}),
    id: bookId,
    title: bookTitle,
    sentences: [],
    rawEnglish: '',
    source: opts.old?.source || 'file',
    notes: opts.old?.notes || '',
    groupId,
    marks: [],
    chapters: undefined,
    exam: undefined,
    examAnswers: undefined,
    needsCleanup: false,
    isBook: true,
    chapterIds: chapters.map(c => c.id),
    lastLearnIndex: 0,
    createdAt: opts.old?.createdAt || now,
    updatedAt: now
  } as Article)
  toast(`《${bookTitle}》${sk.tests} 套 · ${chapters.length} 章`, 'ok')
  if (aiReady.value) tidyBook(bookId)
}

/**
 * 以前整本当一篇导进来的真题：从它存着的原始文字拆成一本书。
 * 旧的提取不带版面位置，分栏的地方不如重新导入 PDF 准，也没有配图；
 * 但套题、模块、听力原文、答案都能分出来，已有的译文保留。
 */
async function splitWholeBook(a: Article): Promise<boolean> {
  const raw = a.rawEnglish || ''
  if (a.isBook || a.partOfBook || a.exam?.src === 'book' || raw.length < 20000) return false
  if (!/READING PASSAGE\s+1/.test(raw) || !/(SECTION|PART)\s+1/.test(raw)) return false
  const sk = splitExamBook([raw.replace(/\r\n/g, '\n').split('\n')])
  if (!sk || sk.parts.length < 6) return false
  await saveExamBook(sk, a.title, { old: a })
  return true
}

/** 这本书是不是真题拆出来的（章节带原书位置） */
function isExamBook(a: Article): boolean {
  const byId = new Map(readerStore.articles.map(x => [x.id, x]))
  return !!a.isBook && (a.chapterIds || []).some(id => byId.get(id)?.exam?.src === 'book')
}

/**
 * AI 整理一章的题目。返回没被采用的原因（全部采用时为空）。
 * 听力原文不经过模型；阅读正文只有在没划线、没译文、没对过轴时才替换。
 */
async function tidyExamArticle(id: string): Promise<string> {
  const a = readerStore.articles.find(x => x.id === id)
  const part = a?.exam ? partOfExam(a.exam) : null
  if (!a?.exam || !part) return ''
  const reply = await askAi(tidyPrompt(part, a.exam), TIDY_SYSTEM, 8000, 180_000, true)
  const cur = readerStore.articles.find(x => x.id === id)
  if (!cur?.exam) return ''
  const r = applyTidy(cur.exam, part, reply)
  const exam = { ...r.exam, tidied: true }
  const passageChanged = exam.passage !== cur.exam.passage
  const untouched = !cur.marks?.length && !cur.sentences.some(x => x.zh || x.audioStart != null)
  if (passageChanged && !untouched) {
    exam.passage = cur.exam.passage
    exam.passageTitle = cur.exam.passageTitle
  }
  await readerStore.saveArticle({
    ...cur,
    exam,
    ...(passageChanged && untouched ? { sentences: passageSentences(exam.passage), rawEnglish: exam.passage } : {})
  })
  return r.rejected.join('；')
}

/**
 * 一章的译文：题目（说明、题干、选项、作文题干）和正文（听力原文、阅读文章、范文、口语题）。
 * 已经有译文的不重翻。
 */
async function translateChapter(id: string) {
  let cur = readerStore.articles.find(x => x.id === id)
  if (!cur) return
  if (cur.exam) {
    const todo = examTexts(cur.exam).filter(t => !cur!.exam!.zh?.[t])
    if (todo.length) {
      const zh: Record<string, string> = { ...(cur.exam.zh || {}) }
      for (let i = 0; i < todo.length; i += 30) {
        const slice = todo.slice(i, i + 30)
        const out = await aiTranslateLines(slice)
        slice.forEach((t, k) => { if (out[k]) zh[t] = out[k] })
      }
      cur = readerStore.articles.find(x => x.id === id)
      if (cur?.exam) await readerStore.saveArticle({ ...cur, exam: { ...cur.exam, zh } })
    }
  }
  cur = readerStore.articles.find(x => x.id === id)
  if (!cur) return
  const need = cur.sentences.map((_, i) => i).filter(i => !cur!.sentences[i].zh && !cur!.sentences[i].noAlign && /[A-Za-z]{2}/.test(cur!.sentences[i].en))
  if (!need.length) return
  const zhAt = new Map<number, string>()
  for (let i = 0; i < need.length; i += 25) {
    const slice = need.slice(i, i + 25)
    const out = await aiTranslateLines(slice.map(k => cur!.sentences[k].en))
    slice.forEach((k, j) => { if (out[j]) zhAt.set(k, out[j]) })
  }
  // 翻译期间句子可能被改过（切了范文、重排了正文）：英文还对得上才写回
  const now = readerStore.articles.find(x => x.id === id)
  if (!now) return
  await readerStore.saveArticle({
    ...now,
    sentences: now.sentences.map((x, k) => (zhAt.has(k) && !x.zh && x.en === cur!.sentences[k]?.en ? { ...x, zh: zhAt.get(k)! } : x))
  })
}

/** 这一章还有没有要整理的：题目没整理过，或者还缺译文 */
function chapterNeedsTidy(a?: Article): boolean {
  if (!a) return false
  const e = a.exam
  if (e?.part && (e.part.kind === 'listening' || e.part.kind === 'reading') && !e.tidied) return true
  if (e && examTexts(e).some(t => !e.zh?.[t])) return true
  // 有原文、还有能判断却没答案 / 解析的题
  if (e && aiReady.value && explainSentences(a.sentences).length && explainTargets(e, true).length) return true
  return a.sentences.some(x => !x.zh && !x.noAlign && /[A-Za-z]{2}/.test(x.en))
}

/** 一本真题排队整理：题目版面 → 题目译文 → 正文译文 */
async function tidyBook(bookId: string) {
  const book = readerStore.articles.find(a => a.id === bookId)
  const ids = (book?.chapterIds || []).filter(id => chapterNeedsTidy(readerStore.articles.find(a => a.id === id)))
  if (!book || !ids.length) return
  let stop = false
  await runTask(
    { id: `tidy:${bookId}`, kind: '整理', subject: book.title, cancel: () => { stop = true } },
    async ({ progress }) => {
      let done = 0
      for (let i = 0; i < ids.length && !stop; i++) {
        progress(readerStore.articles.find(a => a.id === ids[i])?.title || '', i / ids.length)
        try {
          const e0 = readerStore.articles.find(a => a.id === ids[i])?.exam
          const structural = !!e0?.part && (e0.part.kind === 'listening' || e0.part.kind === 'reading') && !e0.tidied
          const rejected = structural ? await tidyExamArticle(ids[i]) : ''
          if (!stop) await translateChapter(ids[i])
          // 原文在，能判断的题顺手把答案、解析、出处跑出来（书后已有答案的只写解析、找出处）
          if (!stop) await explainArticle(ids[i]).catch(e => console.warn('[试题] AI 解析失败：', e))
          if (!rejected) done++
        } catch (e) {
          // 没配好就不用往下试了
          if (e instanceof AiError && /API Key|模型名称/.test(e.message)) throw e
          console.warn('[试题] 整理失败：', e)
        }
      }
      return `${done} / ${ids.length}`
    },
    { cancelled: () => stop }
  )
}


async function confirmWholeImport() {
  if (!sectionSplitPrompt.value) return
  const { file, sections } = sectionSplitPrompt.value
  sectionSplitPrompt.value = null
  importingFile.value = true
  urlError.value = ''
  try {
    const baseTitle = file.name.replace(/\.[^.]+$/, '')
    const chapters: ArticleChapter[] = []
    const sentences: ArticleSentence[] = []
    let anyNeedsCleanup = false
    for (const s of sections) {
      chapters.push({ title: s.title, sentenceIndex: sentences.length })
      const { sentences: secSentences, looksLikeRawTranscript } = splitToSentences(s.text, s.title)
      sentences.push(...secSentences)
      if (looksLikeRawTranscript) anyNeedsCleanup = true
    }
    const now = new Date().toISOString()
    const a: Article = {
      id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: baseTitle,
      rawEnglish: sections.map(x => `## ${x.title}\n\n${x.text}`).join('\n\n'),
      sentences,
      source: 'file',
      notes: '',
      reciteDraft: '',
      needsCleanup: anyNeedsCleanup,
      groupId: pasteGroupId.value || undefined,
      marks: [],
      chapters,
      createdAt: now,
      updatedAt: now
    }
    await readerStore.saveArticle(a)
  } catch (err) {
    urlError.value = err instanceof Error ? err.message : '整篇导入失败'
  } finally {
    importingFile.value = false
  }
}

async function confirmSplitImport() {
  if (!sectionSplitPrompt.value) return
  const { file, sections } = sectionSplitPrompt.value
  sectionSplitPrompt.value = null
  importingFile.value = true
  batchMessage.value = ''
  try {
    const baseTitle = file.name.replace(/\.[^.]+$/, '')
    const group = await readerStore.createGroup(baseTitle)
    let ok = 0
    const failMsgs: string[] = []
    for (const s of sections) {
      try {
        const a = buildArticle(s.title, s.text, 'file', undefined, group.id)
        await readerStore.saveArticle(a)
        ok++
      } catch (err) {
        failMsgs.push(`${s.title}：${err instanceof Error ? err.message : '解析失败'}`)
      }
    }
    batchMessage.value = `按章节拆分完成：共 ${sections.length} 个章节，成功导入 ${ok} 篇，已归到新分组「${baseTitle}」${failMsgs.length ? `，失败 ${failMsgs.length} 篇（${failMsgs.join('；')}）` : ''}`
  } finally {
    importingFile.value = false
  }
}

async function fetchUrl() {
  if (!urlInput.value.trim()) return
  let parsedUrl: URL
  try {
    parsedUrl = new URL(urlInput.value)
  } catch {
    urlError.value = '请输入有效网址'
    return
  }
  fetchingUrl.value = true
  urlError.value = ''
  try {
    const proxy = `https://api.allorigins.win/raw?url=${encodeURIComponent(urlInput.value)}`
    const res = await fetch(proxy)
    if (!res.ok) throw new Error('抓取失败')
    const html = await res.text()
    const text = stripHtml(html)
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
    const a = buildArticle(titleMatch?.[1]?.trim() || parsedUrl.hostname, text, 'url', urlInput.value, pasteGroupId.value)
    await readerStore.saveArticle(a)
    urlInput.value = ''
  } catch {
    const jsRenderedDocHosts = ['docs.qq.com', 'shimo.im', 'feishu.cn', 'larksuite.com', 'notion.so', 'docs.google.com', 'yuque.com']
    if (jsRenderedDocHosts.some(h => parsedUrl.hostname.endsWith(h))) {
      urlError.value = '这类在线文档（腾讯文档/石墨/飞书/Notion/语雀等）内容要登录后由网页自己的脚本加载出来，这个工具只能抓静态网页原始内容，抓不到——只能手动复制文章内容用"粘贴导入"'
    } else {
      urlError.value = '抓取失败，该网站可能限制访问，可改用复制粘贴或文件导入'
    }
  } finally {
    fetchingUrl.value = false
  }
}

/** 点书就进它上次读到的那一章；普通文章照常打开 */
function openBookOrArticle(a: Article) {
  if (!a.isBook) { openArticle(a.id); return }
  const ids = a.chapterIds || []
  if (!ids.length) return
  const i = Math.min(Math.max(0, a.lastLearnIndex || 0), ids.length - 1)
  openArticle(ids[i])
}

function openArticle(id: string) {
  readerStore.selectArticle(id)
  nextTick(() => {
    const a = article.value
    /**
     * 打开的是书本身（它自己没有句子）就转到上次读到的那一章。
     * 书是个壳子，停在这儿只会看到"共 0 句"和空的章节下拉。
     * 兜在这里而不是在入口处，是因为搜索、恢复、书签好几个地方都会直接开一个 id。
     */
    if (a?.isBook && a.chapterIds?.length) {
      const i = Math.min(Math.max(0, a.lastLearnIndex || 0), a.chapterIds.length - 1)
      if (a.chapterIds[i] !== id) { openArticle(a.chapterIds[i]); return }
    }
    // 进书里的哪一章，就把进度记到书上
    const b = a?.partOfBook ? readerStore.articles.find(x => x.id === a.partOfBook) : null
    if (b) {
      const i = (b.chapterIds || []).indexOf(id)
      if (i >= 0 && b.lastLearnIndex !== i) readerStore.saveArticle({ ...b, lastLearnIndex: i })
    }
    // 有书签就回到上次读的那一章，没有才从头开始
    const mark = a?.lastChapter
    if (a && (a.chapters?.length || 0) > 1 && typeof mark === 'number' &&
        a.chapters!.some(c => c.sentenceIndex === mark)) {
      if (a.chapters!.some(c => c.level)) jumpToOutline(mark)
      else jumpToChapter(mark)
      return
    }
    const el = document.querySelector('.reader-split > .article-view')
    if (el) el.scrollTop = 0
  })
}
/*
 * 删除要确认（2026-12-02）：原来点「删除」直接删，书架上手一滑把整本雅思真题删了。
 * 删书连同书里的章一起删（原来只删书壳，章变成看不见的孤儿还占着地方）。删掉的进回收站：设置 › 数据管理里能恢复。
 */
const confirmState = ref<{ title: string; detail: string; ok: string } | null>(null)
let confirmResolve: ((v: boolean) => void) | null = null
function askConfirm(title: string, detail = '', ok = '删除'): Promise<boolean> {
  confirmState.value = { title, detail, ok }
  return new Promise(res => { confirmResolve = res })
}
function confirmDone(v: boolean) {
  confirmState.value = null
  confirmResolve?.(v)
  confirmResolve = null
}
/** 要删的 id：书连同它的章 */
function withChapters(ids: string[]): string[] {
  const out = new Set<string>()
  for (const id of ids) {
    out.add(id)
    const a = readerStore.articles.find(x => x.id === id)
    if (a?.isBook) for (const c of a.chapterIds || []) out.add(c)
  }
  return [...out]
}
async function removeArticle(id: string) {
  const a = readerStore.articles.find(x => x.id === id)
  if (!a) return
  const n = a.isBook ? (a.chapterIds || []).length : 0
  const ok = await askConfirm(`删除《${a.title}》？`, a.isBook ? `连同书里 ${n} 章 · 回收站可恢复` : '回收站可恢复')
  if (!ok) return
  await readerStore.deleteArticles(withChapters([id]))
}

const articleSearch = ref('')
const groupFilter = ref('all')
const showNewGroupInput = ref(false)
const newGroupName = ref('')
const showImportPanel = ref(false)
const pasteGroupId = ref('')
/**
 * 打开导入面板时，默认落到**当前正在看的那个分组**上。
 * 之前默认是空的，人在某个分组下点「新建/导入文章」，导进来的东西
 * 却掉到「未分组」里，还得手动再挪一次。
 * 已经手动选过分组就不覆盖（面板关掉重开才重新跟随）。
 */
watch(showImportPanel, open => {
  if (!open) return
  if (groupFilter.value !== 'all' && groupFilter.value !== 'book') {
    pasteGroupId.value = groupFilter.value
  }
})
const selectedIds = ref<Set<string>>(new Set())
const merging = ref(false)

const showGroupManager = ref(false)

/** 代替 window.prompt：桌面版（Electron）里 prompt 直接被禁用，点了没反应 */
const askState = ref<{ title: string; value: string } | null>(null)
const askInputRef = ref<HTMLInputElement | null>(null)
let askResolve: ((v: string | null) => void) | null = null
function askText(title: string, value = ''): Promise<string | null> {
  askState.value = { title, value }
  nextTick(() => askInputRef.value?.select())
  return new Promise(res => { askResolve = res })
}
function askOk() {
  const v = askState.value?.value ?? ''
  askState.value = null
  askResolve?.(v.trim() || null)
  askResolve = null
}
function askCancel() {
  askState.value = null
  askResolve?.(null)
  askResolve = null
}

async function renameGroupById(id: string, old: string) {
  const name = await askText('分组新名字', old)
  if (!name || name === old) return
  await readerStore.renameGroup(id, name)
}

async function deleteGroupById(id: string, name: string) {
  const n = groupCount(id)
  if (!confirm(`删除分组「${name}」？里面的 ${n} 篇文章不会被删，会变成未分组。`)) return
  await readerStore.deleteGroup(id)
  if (groupFilter.value === id) groupFilter.value = 'all'
}
const showAppendPicker = ref(false)

/** 当前文章所属的书（分组标了 isBook 才算书，普通收纳文件夹不算） */
/** 当前正在看的书：要么正打开着书本身，要么打开的是书里的某一章 */
const currentBook = computed(() => {
  const a = article.value
  if (!a) return null
  if (a.isBook) return a
  if (a.partOfBook) return readerStore.articles.find(x => x.id === a.partOfBook) || null
  return null
})

/** 书里的章节，按 order 排；order 里没有的排在后面 */
const bookChapters = computed(() => {
  const b = currentBook.value
  if (!b?.chapterIds?.length) return []
  const byId = new Map(readerStore.articles.map(a => [a.id, a]))
  return b.chapterIds.map(id => byId.get(id)).filter(Boolean) as Article[]
})

const bookIndex = computed(() =>
  bookChapters.value.findIndex(a => a.id === article.value?.id)
)

/**
 * 把某一章并进它上一章。
 *
 * 视频常常一篇被切成好几段导入，合并回去比重导一遍省事。
 * 句子接到上一章末尾，被并的那篇删掉，order 同步更新。
 */
async function mergeChapters(a: number, b2: number) {
  const list = bookChapters.value
  const b = currentBook.value
  if (!b || a < 0 || b2 >= list.length || a >= b2) return
  const prev = list[a]
  const cur = list[b2]
  if (!confirm(`把《${cur.title}》并进《${prev.title}》？合并后前者保留。`)) return

  const merged = {
    ...prev,
    sentences: [...prev.sentences, ...cur.sentences.map(x => ({ ...x }))],
    updatedAt: new Date().toISOString()
  }
  await readerStore.saveArticle(merged)
  await readerStore.deleteArticle(cur.id)
  await readerStore.saveArticle({
    ...b,
    chapterIds: (b.chapterIds || []).filter(id => id !== cur.id)
  })
  if (article.value?.id === cur.id) openArticle(prev.id)
  batchMessage.value = `已并入《${prev.title}》，共 ${merged.sentences.length} 句`
}

const chapterSearch = ref('')

/**
 * 章节搜索，逻辑照 ArticleList.vue 的 localList：
 * 按空格分词、任一词命中即可（比整串 includes 好用），
 * 纯数字直接把那一条捞出来，完整包含的排前面。
 */
const shownChapters = computed(() => {
  const all = bookChapters.value.map((c, idx) => ({ ...c, idx }))
  const key = chapterSearch.value.trim().toLowerCase()
  if (!key) return all

  const parts = key.split(' ').filter(Boolean)
  const res = all.filter(item => parts.some(w => item.title.toLowerCase().includes(w)))

  const d = Number(key)
  if (!isNaN(d) && d - 1 >= 0 && d - 1 < all.length && !res.includes(all[d - 1])) {
    res.push(all[d - 1])
  }

  return res.sort((a, b) => {
    const am = a.title.toLowerCase().includes(key)
    const bm = b.title.toLowerCase().includes(key)
    if (am && !bm) return -1
    if (!am && bm) return 1
    return 0
  })
})

/* ---------- 套题书的两级目录 ---------- */
const KIND_ICON: Record<string, string> = {
  listening: 'ri-headphone-line',
  reading: 'ri-book-open-line',
  writing: 'ri-quill-pen-line',
  speaking: 'ri-mic-line',
  translation: 'ri-translate-2'
}
const KIND_ORDER = ['listening', 'reading', 'writing', 'speaking']
/** 四六级按卷子顺序：写作、听力、阅读、翻译 */
const CET_KIND_ORDER = ['writing', 'listening', 'reading', 'translation']

/**
 * 章属于哪一套、哪个模块：雅思「剑17 Test 1 听力 Part 1」（examBook.chapterGroup），
 * 四六级「2025年12月六级 第1套 听力 Section A」（cetPaper.cetGroup）。label 是模块按钮上的字（A、B、C1）
 */
function partGroup(title: string): { set: string; kind: string; kindName: string; short: string; no: number; label?: string } | null {
  const g = chapterGroup(title)
  if (g) return g
  const c = cetGroup(title)
  return c ? { set: c.set, kind: c.kind, kindName: c.kindName, short: c.part, no: c.no, label: c.label } : null
}

interface SetItem { idx: number; title: string; kind: string; kindName: string; no: number; label?: string }
interface ExamSet { name: string; items: SetItem[]; kinds: { kind: string; name: string; items: SetItem[] }[] }

/**
 * 书里的套题：章节名是「剑17 Test 1 听力 Part 1」这种格式的，连续同一套的归成一组。
 * 只认连续的，这样目录的显示顺序和 chapterIds 一致，拖动排序不用另算。
 */
const examSets = computed<ExamSet[]>(() => {
  const sets: ExamSet[] = []
  let prev = ''
  bookChapters.value.forEach((c, idx) => {
    const g = partGroup(c.title)
    if (!g) { prev = ''; return }
    if (g.set !== prev) { sets.push({ name: g.set, items: [], kinds: [] }); prev = g.set }
    sets[sets.length - 1].items.push({ idx, title: c.title, kind: g.kind, kindName: g.kindName, no: g.no, label: g.label })
  })
  for (const st of sets) {
    for (const kind of st.items.some(x => x.kind === 'translation') ? CET_KIND_ORDER : KIND_ORDER) {
      const items = st.items.filter(x => x.kind === kind)
      if (items.length) st.kinds.push({ kind, name: items[0].kindName, items })
    }
  }
  return sets
})
const setIndex = computed(() => examSets.value.findIndex(st => st.items.some(x => x.idx === bookIndex.value)))
const currentSet = computed(() => (setIndex.value >= 0 ? examSets.value[setIndex.value] : null))

/** 换一套：尽量落在同一个模块上（正在做听力 Part 2，换过去还是听力 Part 2） */
function gotoSet(i: number) {
  const target = examSets.value[i]
  if (!target) return
  const here = currentSet.value?.items.find(x => x.idx === bookIndex.value)
  const same = here && target.items.find(x => x.kind === here.kind && x.no === here.no)
  gotoBookChapter((same || target.items[0]).idx)
}

/** 目录里展开着的册（合集书：剑雅19、剑雅20…）。当前这一册自动展开 */
const openVols = ref(new Set<string>())
function toggleVol(name: string) {
  const next = new Set(openVols.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  openVols.value = next
}
const currentVol = computed(() => seriesOf(article.value?.title || ''))

/** 目录里展开着大纲的章（按标题分层的书）。当前这一章自动展开 */
const openChapters = ref(new Set<string>())
function toggleChapterOpen(id: string) {
  const next = new Set(openChapters.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  openChapters.value = next
}

/** 目录里展开着的上级标题（键是从顶层到这一层的标题，\u0001 连接）。当前章所在的那几层自动展开 */
const openPaths = ref(new Set<string>())
function togglePath(key: string) {
  const next = new Set(openPaths.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openPaths.value = next
}
const currentPathKeys = computed(() => {
  const p = article.value?.tocPath || []
  return new Set(p.map((_, k) => p.slice(0, k + 1).join('\u0001')))
})

/** 目录里展开着的模块（某一套的听力 / 阅读…，键是「套\u0001模块」）。当前这一块自动展开 */
const openKinds = ref(new Set<string>())
function toggleKind(key: string) {
  const next = new Set(openKinds.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openKinds.value = next
}
const currentKindKey = computed(() => {
  const g = partGroup(article.value?.title || '')
  return g ? `${g.set}\u0001${g.kind}` : ''
})

/** 目录里展开着的套题。当前这一套自动展开（那个 watch 用到 article，放在它定义之后） */
const openSets = ref(new Set<string>())
function toggleSet(name: string) {
  const next = new Set(openSets.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  openSets.value = next
}

/**
 * 目录的每一行：在 shownChapters 上补出「属于哪一套、是不是这一套的第一行、现在收没收着」。
 * 顺序不变。搜索时、编辑时全部展开。
 */
const sideRows = computed(() => {
  const flat = !!chapterSearch.value.trim()
  const editing = chManage.editing.value
  // 一本书里有不止一册（剑雅19、剑雅20 合在一起）才多出「册」这一层
  const multiVol = !flat && new Set(shownChapters.value.map(c => seriesOf(c.title)).filter(Boolean)).size > 1
  // 从带标题层级的 Word 拆出来的书：按章节的上级标题（Part1 › 必考题）分组，逐层收起
  const pathOn = !flat && bookChapters.value.some(x => x.tocPath?.length)
  const keyOf = (path: string[], k: number) => path.slice(0, k + 1).join('\u0001')
  const closed = (path: string[], upto: number) => !editing && path.slice(0, upto).some((_, j) => !openPaths.value.has(keyOf(path, j)))
  let prevPath: string[] = []
  let prev = ''
  let prevVol = ''
  let prevKind = ''
  return shownChapters.value.map(c => {
    const path = pathOn ? c.tocPath || [] : []
    const pathHeads: { key: string; title: string; depth: number; open: boolean; hidden: boolean }[] = []
    let diverged = false
    path.forEach((t, k) => {
      if (!diverged && prevPath[k] === t) return
      diverged = true
      const key = keyOf(path, k)
      pathHeads.push({ key, title: t, depth: k, open: editing || openPaths.value.has(key), hidden: closed(path, k) })
    })
    prevPath = path
    const g = examSets.value.length ? partGroup(c.title) : null
    const set = !flat && g ? g.set : ''
    const setStart = !!set && set !== prev
    prev = set
    const vol = multiVol ? seriesOf(c.title) : ''
    const volStart = !!vol && vol !== prevVol
    prevVol = vol
    // 套题下面再分一层：听力 / 阅读 / 写作 / 口语
    const kindKey = set && g ? `${set}\u0001${g.kind}` : ''
    const kindStart = !!kindKey && kindKey !== prevKind
    prevKind = kindKey
    return {
      ...c,
      vol,
      volStart,
      volHidden: !!vol && !editing && !openVols.value.has(vol),
      setShort: set.replace(/^.*?(?=Test\s*\d)/i, '') || set,
      set,
      setStart,
      short: g?.short || c.title,
      kind: g?.kind || '',
      kindKey,
      kindStart,
      kindName: g?.kindName || '',
      kindHidden: !!kindKey && !editing && !openKinds.value.has(kindKey),
      // 模块那一层已经写了「阅读」，下面只留「Passage 1」
      kindShort: (g && g.short.replace(new RegExp(`^${g.kindName}\\s*`), '')) || g?.kindName || c.title,
      hidden: !!set && !editing && !openSets.value.has(set),
      pathHeads,
      pathDepth: path.length,
      pathHidden: closed(path, path.length),
      // 按标题分层的书：章节和它的大纲是一棵树，每一章都能展开看小标题
      tree: pathOn,
      hasOutline: !!c.chapters?.length,
      open: openChapters.value.has(c.id),
      outline: editing ? [] : pathOn ? (openChapters.value.has(c.id) ? outlineRowsOf(c) : []) : c.idx === bookIndex.value ? outlineRows.value : []
    }
  })
})

/* ---------- 写作：多篇范文 ---------- */
const essayList = computed(() => (article.value?.exam ? essaysOf(article.value.exam) : []))
/** 作文、翻译没有范文（四六级）：题目和自己写的框一栏排开，不留右边一大块空白 */
const writingSolo = computed(() => article.value?.exam?.type === 'writing' && !essayList.value.length && !article.value.sentences.some(x => x.en.trim()))
const essayIndex = computed(() => Math.min(essayList.value.length - 1, article.value?.exam?.essayIndex || 0))
const essayManage = useManageList({})
async function pickEssay(i: number) {
  const a = article.value
  if (!a?.exam || i === essayIndex.value) return
  await readerStore.saveArticle(switchEssay(a, i))
}
async function dropEssay(i: number) {
  const a = article.value
  if (!a?.exam) return
  await readerStore.saveArticle(removeEssay(a, i))
  if (essayList.value.length <= 1) essayManage.exit()
}

/**
 * 章节拖动排序：统一用 useManageList（Pointer Events），原生 draggable 在 button 上拖不动。
 * 列表显示顺序可能因置顶、搜索与 chapterIds 不同，所以按显示下标换回真实章节下标再移动。
 */
async function moveChapterTo(fromIdx: number, toIdx: number) {
  const book = currentBook.value
  if (!book || fromIdx === toIdx) return
  const ids = moveItem([...(book.chapterIds || [])], fromIdx, toIdx)
  await readerStore.saveArticle({ ...book, chapterIds: ids })
}

const chManage = useManageList({
  onMove: (from, to) => {
    if (chapterSearch.value) return
    const list = shownChapters.value
    const f = list[from]?.idx
    const t = list[to]?.idx
    if (f == null || t == null) return
    moveChapterTo(f, t)
  }
})

/**
 * 章节排序 / 置顶 / 收藏。
 *
 * 书就是文章的目录，文章列表有的这几样它也该有。
 * 顺序直接改书的 chapterIds —— 那本来就是一个有序数组，
 * 不用另存 sortIndex。
 */
async function moveChapter(idx: number, delta: number) {
  const book = currentBook.value
  if (!book) return
  const ids = [...(book.chapterIds || [])]
  const to = idx + delta
  if (to < 0 || to >= ids.length) return
  ;[ids[idx], ids[to]] = [ids[to], ids[idx]]
  await readerStore.saveArticle({ ...book, chapterIds: ids })
}

/**
 * 正在播的是第几章。
 * 只有音频真的在响时才算 —— 停下之后喇叭要跟着消失，
 * 否则会一直挂在那儿，看不出现在到底放没放。
 */
const audioPlaying = ref(false)
/** 正在放的是哪一篇（srcOwnerId 不是响应式的，跟着下面的轮询同步一份） */
const playingOwnerId = ref('')
/** 目录里🔊标在真正在放的那一章：原来只要有音频在放就标在眼前这一章上 */
const playingChapterIdx = computed(() =>
  audioPlaying.value && playingOwnerId.value ? bookChapters.value.findIndex(c => c.id === playingOwnerId.value) : -1
)

onMounted(() => {
  const tick = setInterval(() => {
    const el = audioEl.value
    audioPlaying.value = !!el && !el.paused && !el.ended && el.currentTime > 0
    playingOwnerId.value = srcOwnerId || article.value?.id || ''
  }, 500)
  onBeforeUnmount(() => clearInterval(tick))
})

function chapterFlag(idx: number, key: 'pinned' | 'starred'): boolean {
  return !!bookChapters.value[idx]?.[key]
}

async function toggleChapterFlag(idx: number, key: 'pinned' | 'starred') {
  const ch = bookChapters.value[idx]
  if (!ch) return
  await readerStore.saveArticle({ ...ch, [key]: !ch[key] })
}

/** 「添加章节」弹窗 */
const showChapterPicker = ref(false)
const chapterPickSearch = ref('')

/**
 * 能被加进这本书的文章。
 * 排除：书本身、已经属于任何一本书的章节、已经在这本书里的。
 */
const pickableArticles = computed(() => {
  const book = currentBook.value
  const already = new Set(book?.chapterIds || [])
  const q = chapterPickSearch.value.trim().toLowerCase()
  return readerStore.articles.filter(a => {
    if (a.isBook || a.partOfBook || already.has(a.id)) return false
    if (q && !a.title.toLowerCase().includes(q)) return false
    return true
  })
})

/**
 * 批量导入音频：先配对，列出来让用户确认，再排队跑对轴。
 *
 * 不直接落库 —— 配错了写进去比不配还糟。
 */
const audioPairs = ref<{ file: File; chapter: Article; score: number; reason: string }[]>([])
const showPairConfirm = ref(false)

async function onBatchAudio(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return

  const chapters = bookChapters.value
  if (!chapters.length) { batchMessage.value = '这本书还没有章节'; return }

  const { matchAudioToChapters } = await import('@/shared/core/audioAlign')
  const pairs = matchAudioToChapters(files.map(f => f.name), chapters.map(c => c.title))
  audioPairs.value = pairs.map(p => ({
    file: files[p.fileIndex],
    chapter: chapters[p.chapterIndex],
    score: p.score,
    reason: p.reason
  }))
  showPairConfirm.value = true
}

/** 确认之后：逐个存音频，然后排队跑对轴（并发由设置里的上限控制） */
async function confirmBatchAudio() {
  showPairConfirm.value = false
  const list = audioPairs.value
  audioPairs.value = []
  if (!list.length) return

  const { extractAudioFromVideo } = await import('@/shared/core/videoAudio')
  const { decodeTo16k } = await import('@/shared/core/w2v2Aligner')
  const { startAlignJob } = await import('@/shared/core/alignJob')

  let ok = 0
  const cetDone = new Set<string>()
  for (const item of list) {
    try {
      const isVideo = /^video\//.test(item.file.type)
      // 六级听力：下载来的是一整套的音频，不挂到配上的那一节，按 Section 拆开（2026-12-02）
      const cg = cetGroup(item.chapter.title)
      if (cg?.kind === 'listening') {
        if (cetDone.has(cg.key)) continue
        cetDone.add(cg.key)
        const blob = isVideo ? (await extractAudioFromVideo(item.file)).blob : item.file
        if (await splitCetAudio(cg.key, blob, item.file.name)) ok++
        continue
      }
      const blob = isVideo ? (await extractAudioFromVideo(item.file)).blob : item.file
      await storeArticleAudio(item.chapter.id, blob, item.file.name)
      const pcm = await decodeTo16k(blob)
      startAlignJob(item.chapter.id, pcm, item.chapter.title)
      ok++
    } catch (err) {
      batchMessage.value = `《${item.chapter.title}》导入失败：${err instanceof Error ? err.message : ''}`
    }
  }
  batchMessage.value = `已导入 ${ok} 个音频并排进对轴队列，进度看右下角`
}

/**
 * 一本书拖到另一本书上：合成一本。
 * 源书的章节（连同每章的笔记）接到目标书后面，套题章节按 册 → Test → 部分 排好，源书删掉。
 */
async function mergeBookInto(src: Article, target: Article) {
  const srcIds = (src.chapterIds || []).filter(id => readerStore.articles.some(x => x.id === id))
  if (!confirm(`把《${src.title}》的 ${srcIds.length} 章并进《${target.title}》？合并后《${src.title}》这本书会删掉（章节都在）。`)) return
  const noteById = new Map<string, string>()
  for (const b of [target, src]) (b.chapterIds || []).forEach((id, k) => { const n = b.chapterNotes?.[k]; if (n) noteById.set(id, n) })
  let ids = [...new Set([...(target.chapterIds || []), ...srcIds])]
  const byId = new Map(readerStore.articles.map(x => [x.id, x]))
  if (ids.every(id => seriesOf(byId.get(id)?.title || ''))) {
    ids = ids.sort((x, y) => partOrder(byId.get(x)!.title) - partOrder(byId.get(y)!.title))
  }
  const chapterNotes = ids.map(id => noteById.get(id) || '')
  await readerStore.saveArticle({ ...target, chapterIds: ids, chapterNotes })
  for (const id of srcIds) {
    const a = readerStore.articles.find(x => x.id === id)
    if (a) await attachArticleToBook(target, a)
  }
  await readerStore.deleteArticle(src.id)
  batchMessage.value = `《${src.title}》已并进《${target.title}》，现在共 ${ids.length} 章`
}

/**
 * 把一篇文章收进某本书。
 *
 * 除了打 partOfBook，还要把它的 groupId 改成**书所在的分组** ——
 * 原来只写 partOfBook，于是一篇「未分组」或属于别的分组的文章拖进
 * TeachingDione 下的书之后，自己还留在原分组：分组计数、按分组筛选、
 * 笔记页的分组过滤全都对不上，从书里移出来时它也会跑回原来那一组。
 *
 * 三个入口（目录里「+ 添加章节」、拖到书上、拖出来建新书）共用这一个函数，
 * 不再各写各的。
 */
async function attachArticleToBook(book: Article, a: Article) {
  await readerStore.saveArticle({ ...a, partOfBook: book.id, groupId: book.groupId })
}

async function addChapterFromArticle(a: Article) {
  const book = currentBook.value
  if (!book) return
  const ids = [...(book.chapterIds || []), a.id]
  await readerStore.saveArticle({ ...book, chapterIds: ids })
  await attachArticleToBook(book, a)
  batchMessage.value = `《${a.title}》已加入，成为第 ${ids.length} 章`
  chapterPickSearch.value = ''
}

/**
 * 章节改名 / 移出。
 *
 * 书说到底就是文章的目录，目录该有的操作它也得有：改名、移出、排序。
 * 改名改的是那篇文章自己的标题（章节本来就是一篇文章）。
 */
const renamingChapter = ref(-1)
const chapterRenameText = ref('')

async function startChapterRename(idx: number, current: string) {
  renamingChapter.value = idx
  chapterRenameText.value = current
  await nextTick()
  const el = document.querySelector('.bs-rename') as HTMLInputElement | null
  el?.focus()
  el?.select()
}

async function commitChapterRename(idx: number) {
  if (renamingChapter.value !== idx) return
  const name = chapterRenameText.value.trim()
  renamingChapter.value = -1
  const ch = bookChapters.value[idx]
  if (!ch || !name || name === ch.title) return
  const art = readerStore.articles.find(x => x.id === ch.id)
  if (art) await readerStore.saveArticle({ ...art, title: name })
}

/** 把这一章移出书。文章本身不删，回到列表里独立存在。 */
async function removeChapter(idx: number) {
  const book = currentBook.value
  const ch = bookChapters.value[idx]
  if (!book || !ch) return
  if (!confirm(`移出《${ch.title}》？`)) return

  const ids = (book.chapterIds || []).filter(id => id !== ch.id)
  await readerStore.saveArticle({ ...book, chapterIds: ids })

  const art = readerStore.articles.find(x => x.id === ch.id)
  if (art) await readerStore.saveArticle({ ...art, partOfBook: undefined })
  batchMessage.value = `已移出《${ch.title}》`
}

async function gotoBookChapter(i: number) {
  const list = bookChapters.value
  if (i < 0 || i >= list.length) return
  const b = currentBook.value
  if (b) await readerStore.saveArticle({ ...b, lastLearnIndex: i })
  // 点上一章 / 下一章：直接放新这一章的音频（从文章列表点开别的文章只是看，不换音频）
  openArticle(list[i].id)
  await nextTick()
  claimAudio()
  void autoplayWhenReady(list[i].id)
}

/**
 * 悬浮球上的「上一篇 / 下一篇」：以正在放的那篇为准（不是眼前看的这篇）。
 * 在书里就按章节走，不在书里就按文章列表的顺序走；换过去直接放。
 */
/** 歌单里放过的顺序（乱序时「上一篇」按这个往回退） */
const playHistory: string[] = []

async function stepPlayingArticle(d: number) {
  // 一本书就是一个歌单：以正在放的那篇所在的书为准。顺序：按章节；乱序：从这一轮没放过的里随机挑，上一篇按放过的顺序退回去
  const curId = srcOwnerId || article.value?.id || ''
  const cur = readerStore.articles.find(x => x.id === curId)
  if (!cur) return
  let list: Article[]
  if (cur.partOfBook) {
    const book = readerStore.articles.find(x => x.id === cur.partOfBook)
    const byId = new Map(readerStore.articles.map(x => [x.id, x]))
    list = (book?.chapterIds || []).map(id => byId.get(id)).filter(Boolean) as Article[]
  } else {
    list = readerStore.articles.filter(x => !x.isBook && !x.partOfBook)
  }
  const here = list.findIndex(x => x.id === curId)
  let next: Article | undefined
  if (loopMode.value === 'shuffle' && list.length > 1) {
    if (d < 0) {
      while (playHistory.length && playHistory[playHistory.length - 1] === curId) playHistory.pop()
      const back = playHistory.pop()
      next = back ? list.find(x => x.id === back) : undefined
    } else {
      const ids = new Set(list.map(x => x.id))
      shuffleBag = shuffleBag.filter(id => ids.has(id) && id !== curId)
      if (!shuffleBag.length) shuffleBag = list.filter(x => x.id !== curId).map(x => x.id)
      const pick = shuffleBag[Math.floor(Math.random() * shuffleBag.length)]
      shuffleBag = shuffleBag.filter(id => id !== pick)
      next = list.find(x => x.id === pick)
    }
  } else {
    // 顺序：到最后一篇再「下一篇」就回到第一篇，第一篇再「上一篇」到最后一篇，不提示
    next = list[((here + d) % list.length + list.length) % list.length]
  }
  if (!next) { subMessage.value = d > 0 ? '已经是最后一篇' : '已经是第一篇'; mlToastSafe(subMessage.value); return }
  if (d > 0) playHistory.push(curId)
  if (cur.partOfBook) {
    const book = readerStore.articles.find(x => x.id === cur.partOfBook)
    const k2 = list.findIndex(x => x.id === next!.id)
    if (book) await readerStore.saveArticle({ ...book, lastLearnIndex: k2 })
  }
  openArticle(next.id)
  await nextTick()
  claimAudio()
  void autoplayWhenReady(next.id)
}
function mlToastSafe(msg: string) {
  try { (window as any).mlToast?.(msg) } catch { /* 没有全局提示就算了 */ }
}
const showMergeDialog = ref(false)
const mergeName = ref('')

function openMergeDialog() {
  const picked = readerStore.articles.filter(a => selectedIds.value.has(a.id))
  if (picked.length < 2) return
  // 用第一篇的标题去掉序号部分当默认书名
  mergeName.value = picked[0].title.replace(/^[\d.]+[-_\s]*/, '').replace(/[-_].*$/, '').trim() || '新书'
  showMergeDialog.value = true
}
const appendCandidates = computed(() =>
  readerStore.articles.filter(a => a.id !== article.value?.id && a.sentences?.length)
)

/**
 * 把另一篇文章作为新章节追加到当前这本书末尾。
 * 句子接到后面，chapters 记下新章起始句号 —— 跟合并时同一套结构。
 */
const appendPicked = ref<Set<string>>(new Set())
const appending = ref(false)
function toggleAppendPick(id: string) {
  const s = new Set(appendPicked.value)
  s.has(id) ? s.delete(id) : s.add(id)
  appendPicked.value = s
}
function toggleAppendAll() {
  appendPicked.value = appendPicked.value.size === appendCandidates.value.length
    ? new Set()
    : new Set(appendCandidates.value.map(a => a.id))
}
watch(showAppendPicker, open => { if (open) appendPicked.value = new Set() })

/**
 * 一次加多篇：一次算完一次存。
 * 逐篇 await 会在每次保存后重新读这本书，读到的可能还是上一版，章起始句号就错位了。
 */
async function appendPickedChapters() {
  const book = article.value
  const picked = appendCandidates.value.filter(a => appendPicked.value.has(a.id) && a.sentences?.length)
  if (!book || !picked.length) return
  appending.value = true
  try {
    const sentences = [...book.sentences]
    const chapters = [...(book.chapters || [{ title: book.title, sentenceIndex: 0 }])]
    for (const a of picked) {
      chapters.push({ title: a.title, sentenceIndex: sentences.length })
      sentences.push(...a.sentences.map(x => ({ ...x })))
    }
    await readerStore.saveArticle({
      ...book,
      sentences,
      chapters,
      needsCleanup: sentences.some(x => !x.zh && x.en.trim()),
      updatedAt: new Date().toISOString()
    })
    batchMessage.value = `已加入 ${picked.length} 篇`
  } finally {
    appending.value = false
    showAppendPicker.value = false
  }
}

async function appendChapter(src: Article) {
  const book = article.value
  if (!book || !src.sentences?.length) return
  const sentences = [...book.sentences, ...src.sentences.map(x => ({ ...x }))]
  const chapters = [
    ...(book.chapters || [{ title: book.title, sentenceIndex: 0 }]),
    { title: src.title, sentenceIndex: book.sentences.length }
  ]
  await readerStore.saveArticle({
    ...book,
    sentences,
    chapters,
    needsCleanup: sentences.some(x => !x.zh && x.en.trim()),
    updatedAt: new Date().toISOString()
  })
  showAppendPicker.value = false
  batchMessage.value = `已把《${src.title}》作为新章节加到《${book.title}》末尾`
}

/**
 * 把选中的几篇合成一本书。
 *
 * 每篇原文变成新书的一章（章名沿用原标题），句子按顺序接起来，
 * chapters 里记下每章从第几句开始 —— 跟导入整本书时 buildArticle 产出的
 * 结构完全一致，所以左侧目录、跟读、笔记这些都能直接用。
 * 原文章保留不动，合并出来的是新的一篇。
 */
/**
 * 把一本合并出来的书拆回若干篇。
 * 按 chapters 的起止切片，每章还原成独立文章，书本身保留。
 */
async function splitBookBack(a: Article) {
  const chs = a.chapters || []
  if (chs.length < 2) {
    batchMessage.value = `《${a.title}》没有分章，拆不开`
    return
  }
  if (!confirm(`把《${a.title}》拆成 ${chs.length} 篇独立文章？原书保留。`)) return

  merging.value = true
  try {
    const now = new Date().toISOString()
    let ok = 0
    for (let i = 0; i < chs.length; i++) {
      const from = chs[i].sentenceIndex
      const to = i + 1 < chs.length ? chs[i + 1].sentenceIndex : a.sentences.length
      const part = a.sentences.slice(from, to)
      if (!part.length) continue
      await readerStore.saveArticle({
        id: `split-${Date.now().toString(36)}-${i}`,
        title: chs[i].title || `${a.title} ${i + 1}`,
        sentences: part.map(x => ({ ...x })),
        source: `拆自《${a.title}》`,
        groupId: a.groupId,
        createdAt: now,
        updatedAt: now,
        needsCleanup: part.some(x => !x.zh && x.en.trim())
      } as Article)
      ok++
    }
    batchMessage.value = `已拆出 ${ok} 篇，《${a.title}》仍然保留`
  } catch (e) {
    batchMessage.value = `拆分失败：${e instanceof Error ? e.message : '未知错误'}`
  } finally {
    merging.value = false
  }
}


/**
 * 合成一本书。
 *
 * 照 TypeWords 的模型来：它的 Dict.articles 是 Article[]，
 * **一本书 = 一组各自独立的文章**，每篇有自己的 title / text / sections，
 * 靠 Dict.lastLearnIndex 记读到第几篇。
 *
 * 我上一版是把所有句子首尾相接成一篇超长文章，等于把书拍扁成一卷 —— 翻不了页、
 * 每章的笔记和音频也没法各自独立。现在改成建一个分组当书，原文章归进去、
 * 内容一点不动，只记住顺序和读到第几章。
 */
/**
 * 合成一本书。
 *
 * 书是**文章列表里的一条**，不是新建分组 —— 分组是收纳文件夹，用户还得手动
 * 去删，而且书名会平白多出一个分组来。书本身不存正文，只按顺序引用章节；
 * 被收进书的文章打上 partOfBook，在列表里隐藏（它们已经在书里了）。
 */
async function mergeIntoBook() {
  const picked = readerStore.articles.filter(a => selectedIds.value.has(a.id))
  if (picked.length < 2) return

  const name = mergeName.value.trim()
  if (!name) return
  showMergeDialog.value = false

  merging.value = true
  try {
    const now = new Date().toISOString()
    const bookId = `book-${Date.now().toString(36)}`
    await readerStore.saveArticle({
      id: bookId,
      title: name,
      sentences: [],
      rawEnglish: '',
      source: `${picked.length} 篇合成`,
      notes: '',
      // 书留在原来的分组里 —— 分组是目录，书是目录下的一本，
      // 上一版我把 groupId 清了，书就跑到"未分组"去了。
      groupId: picked[0].groupId,
      isBook: true,
      chapterIds: picked.map(a => a.id),
      lastLearnIndex: 0,
      createdAt: now,
      updatedAt: now
    } as Article)

    for (const a of picked) {
      // 各章统一归到书所在的分组（书取的是第一篇的分组）——
      // 原来是各自保留 groupId，选中的几篇要是来自不同分组，合成一本书之后
      // 章节还散在各分组里。被 partOfBook 标记后它们不在列表里单独出现，
      // 但分组计数、筛选、导出仍然按 groupId 走。
      await readerStore.saveArticle({ ...a, partOfBook: bookId, groupId: picked[0].groupId })
    }
    selectedIds.value.clear()
    batchMessage.value = `《${name}》已建好：${picked.length} 章。各章仍是独立文章，已收进书里不再单独列出。`
  } catch (e) {
    batchMessage.value = `合并失败：${e instanceof Error ? e.message : '未知错误'}`
  } finally {
    merging.value = false
  }
}
const lastPickedId = ref('')
let dragSelecting = false
let dragAnchorIdx = -1

function onRowClick(id: string, e: MouseEvent) {
  const list = filteredArticles.value
  if (e.shiftKey && lastPickedId.value) {
    const a = list.findIndex(x => x.id === lastPickedId.value)
    const b = list.findIndex(x => x.id === id)
    if (a >= 0 && b >= 0) {
      const [lo, hi] = a < b ? [a, b] : [b, a]
      for (let i = lo; i <= hi; i++) selectedIds.value.add(list[i].id)
      return
    }
  }
  toggleSelect(id)
  lastPickedId.value = id
}

const listCollapsed = ref(localStorage.getItem('lb-reader-list-collapsed') === '1')
/** 导航栏里的目录槽要等整页挂上去才找得到 */
const tocReady = ref(false)
onMounted(() => { tocReady.value = true })
onBeforeUnmount(() => { navToc.has = false })
const activeChapter = ref<number | null>(null)
watch(listCollapsed, v => localStorage.setItem('lb-reader-list-collapsed', v ? '1' : '0'))

const selectMode = ref(false)
let pressTimer: ReturnType<typeof setTimeout> | null = null

function rowIndexAt(x: number, y: number): number {
  const el = document.elementFromPoint(x, y) as HTMLElement | null
  const row = el?.closest('.article-row') as HTMLElement | null
  if (!row || !row.parentElement) return -1
  return Array.prototype.indexOf.call(row.parentElement.children, row)
}

/** 这一次拖动开始前已经选中的，拖动过程中要保住 */
let dragBase = new Set<string>()

function beginDrag(id: string) {
  dragSelecting = true
  dragAnchorIdx = filteredArticles.value.findIndex(a => a.id === id)
  lastPickedId.value = id
  dragBase = new Set(selectedIds.value)
  selectedIds.value = new Set([...dragBase, id])
}

function onRowPointerDown(id: string, e: PointerEvent) {
  if ((e.target as HTMLElement).closest('input,button,select,textarea')) return

  if (selectMode.value) {
    e.preventDefault()
    /**
     * 原来这里每次按下都清空已选 —— 选好几篇之后再点一篇，
     * 前面选的全没了。选择模式下就该是勾选：点一下加一个，
     * 拖过去连着选，要清空有「取消」。
     */
    beginDrag(id)
    /**
     * 这里原来调了 setPointerCapture。指针捕获会把后续所有 pointermove
     * 都定向到按下的那一行，window 上的监听根本收不到 —— 拖过其他行时
     * onRowPointerMove 一次都不触发，表现就是「拖拽多选没反应」。
     * 拖选需要的恰恰是全局的移动事件，所以不能捕获。
     */
    return
  }

  /**
   * 不在选择模式时，长按什么也不做 —— 拖动就是移动文章。
   *
   * 之前长按会自动进多选，于是"想拖文章"和"想框选"抢同一个手势，
   * 怎么调阈值都别扭。选择模式顶部本来就有入口，去掉这个隐式入口之后：
   *   不在选择模式 → 拖动 = 移动文章 / 拖进书
   *   在选择模式   → 拖动 = 框选
   * 两条路各走各的，不会再打架。
   */
}

function onRowPointerMove(e: PointerEvent) {
  if (!dragSelecting || dragAnchorIdx < 0) return
  autoScrollBy(e.clientY)
  const idx = rowIndexAt(e.clientX, e.clientY)
  if (idx < 0) return
  const list = filteredArticles.value
  const [lo, hi] = dragAnchorIdx < idx ? [dragAnchorIdx, idx] : [idx, dragAnchorIdx]
  // 在「拖动前已选中的」基础上加，而不是整个覆盖。
  // 原来每次移动都重建集合，手一抖或者松开重拖，之前选的全没了。
  const next = new Set(dragBase)
  for (let i = lo; i <= hi && i < list.length; i++) next.add(list[i].id)
  selectedIds.value = next
}

/**
 * 拖到列表上下边缘时自动滚动，否则选到屏幕底就走不动了。
 * 距边缘越近滚得越快，最快 24px/帧。
 */
let autoScrollRaf = 0
let autoScrollSpeed = 0

function autoScrollBy(clientY: number) {
  const EDGE = 60
  const top = 90
  const bottom = window.innerHeight
  if (clientY > bottom - EDGE) {
    autoScrollSpeed = Math.min(24, (clientY - (bottom - EDGE)) / 2)
  } else if (clientY < top + EDGE) {
    autoScrollSpeed = -Math.min(24, (top + EDGE - clientY) / 2)
  } else {
    autoScrollSpeed = 0
  }
  if (autoScrollSpeed && !autoScrollRaf) {
    const step = () => {
      if (!dragSelecting || !autoScrollSpeed) {
        autoScrollRaf = 0
        return
      }
      const box = document.querySelector('.article-list-view') as HTMLElement | null
      const scroller = box && box.scrollHeight > box.clientHeight ? box : document.scrollingElement
      scroller?.scrollBy(0, autoScrollSpeed)
      autoScrollRaf = requestAnimationFrame(step)
    }
    autoScrollRaf = requestAnimationFrame(step)
  }
}

function onRowPointerUp() {
  dragSelecting = false
  dragAnchorIdx = -1
  autoScrollSpeed = 0
  if (autoScrollRaf) { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = 0 }
  if (pressTimer) {
    clearTimeout(pressTimer)
    pressTimer = null
  }
}

onMounted(() => {
  window.addEventListener('pointerup', onRowPointerUp)
  window.addEventListener('pointermove', onRowPointerMove)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointerup', onRowPointerUp)
  window.removeEventListener('pointermove', onRowPointerMove)
})

function exitSelectMode() {
  selectMode.value = false
  selectedIds.value = new Set()
}
function selectAll() {
  selectedIds.value = new Set(filteredArticles.value.map(a => a.id))
}

const editingListTitleId = ref<string | null>(null)
const editingListTitleDraft = ref('')
function startListTitleEdit(a: Article) {
  editingListTitleId.value = a.id
  editingListTitleDraft.value = a.title
}
async function saveListTitle(a: Article) {
  const t = editingListTitleDraft.value.trim()
  editingListTitleId.value = null
  if (t && t !== a.title) {
    await readerStore.saveArticle({ ...a, title: t })
  }
}
function cancelListTitleEdit() {
  editingListTitleId.value = null
}
const batchMoveTarget = ref('')
const batchCleaning = ref(false)
const batchCleanProgress = ref('')

const filteredArticles = computed(() => {
  // 被收进书里的章节不单独列出 —— 它们从书里进去
  let list = readerStore.articles.filter(a => !a.partOfBook)
  if (groupFilter.value === 'none') list = list.filter(a => !a.groupId)
  else if (groupFilter.value !== 'all') list = list.filter(a => a.groupId === groupFilter.value)
  const q = articleSearch.value.trim().toLowerCase()
  if (q) {
    list = list.filter(a => {
      if (a.title.toLowerCase().includes(q)) return true
      return a.sentences.some(x =>
        (x.en && x.en.toLowerCase().includes(q)) || (x.zh && x.zh.includes(q))
      )
    })
  }
  /**
   * 置顶 > 手动排序 > 原顺序。
   * sortIndex 只有拖动过的文章才有，没有的排在后面并保持原来的相对次序，
   * 这样拖了一篇不会把整个列表打乱。
   */
  const idx = new Map(list.map((a, i) => [a.id, i]))
  return [...list].sort((a, b) => {
    const pin = Number(!!b.pinned) - Number(!!a.pinned)
    if (pin) return pin
    const mark = Number(!!b.bookmarked) - Number(!!a.bookmarked)
    if (mark) return mark
    const sa = a.sortIndex ?? Number.MAX_SAFE_INTEGER
    const sb = b.sortIndex ?? Number.MAX_SAFE_INTEGER
    if (sa !== sb) return sa - sb
    return (idx.get(a.id) ?? 0) - (idx.get(b.id) ?? 0)
  })
})
async function toggleBookmark(a: Article) {
  await readerStore.saveArticle({ ...a, bookmarked: !a.bookmarked })
}
async function toggleCompleted(a: Article) {
  await readerStore.saveArticle({ ...a, completed: !a.completed })
}
const ungroupedCount = computed(() => readerStore.articles.filter(a => !a.groupId && !a.partOfBook).length)
function groupCount(id: string) {
  // 书里的章节不算进分组计数 —— 列表里也不显示它们，数字得对得上
  return readerStore.articles.filter(a => a.groupId === id && !a.partOfBook).length
}

async function doCreateGroup() {
  if (!newGroupName.value.trim()) return
  const g = await readerStore.createGroup(newGroupName.value)
  pasteGroupId.value = g.id
  newGroupName.value = ''
  showNewGroupInput.value = false
}

function toggleSelect(id: string) {
  if (selectedIds.value.has(id)) selectedIds.value.delete(id)
  else selectedIds.value.add(id)
  selectedIds.value = new Set(selectedIds.value)
}

async function doBatchMove() {
  if (!batchMoveTarget.value) return
  const target = batchMoveTarget.value === 'none' ? undefined : batchMoveTarget.value
  await readerStore.moveArticlesToGroup([...selectedIds.value], target)
  // 换了文件夹，生词词表跟着挂过去
  relocateReadingVocab(wordStore, readerStore).catch(e => console.warn('[生词词表] 整理失败：', e))
  selectedIds.value = new Set()
  batchMoveTarget.value = ''
}

async function doBatchDelete() {
  const ids = [...selectedIds.value]
  if (!ids.length) return
  const books = ids.filter(id => readerStore.articles.find(x => x.id === id)?.isBook).length
  const all = withChapters(ids)
  const ok = await askConfirm(`删除选中的 ${ids.length} 项？`, `${books ? `其中 ${books} 本书，连同书里的章共 ${all.length} 篇 · ` : ''}回收站可恢复`)
  if (!ok) return
  await readerStore.deleteArticles(all)
  selectedIds.value = new Set()
}

/**
 * 导出：一本书连同所有章节、每章的音频、对轴、划线、笔记、题目答案打成一个 zip；
 * 单篇也一样带上音频。导出的 zip 拖回「导入」就能原样恢复。
 */
async function exportOne(a: any) {
  const { buildPackage } = await import('@/shared/core/bookPackage')
  const byId = new Map(readerStore.articles.map(x => [x.id, x]))
  const chapters = a.isBook ? (a.chapterIds || []).map((id: string) => byId.get(id)).filter(Boolean) : [a]
  batchMessage.value = `正在打包《${a.title}》…`
  try {
    const r = await buildPackage({
      book: a.isBook ? a : undefined,
      articles: chapters,
      audioOf: async (x: any) => {
        if (x.audioUrl) {
          const res = await fetch(x.audioUrl)
          return res.ok ? await res.blob() : null
        }
        const got = await getArticleAudio(x.id, false)
        return got.kind === 'ok' ? got.file : null
      }
    })
    const blob = new Blob([r.zip], { type: 'application/zip' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${String(a.title || 'article').replace(/[\\/:*?"<>|]/g, '_')}.zip`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    batchMessage.value = `已导出《${a.title}》：${chapters.length} 篇、${r.audioCount} 个音频` +
      (r.missingAudio.length ? `。这几篇的音频没取到（还没存进项目）：${r.missingAudio.join('、')}` : '')
  } catch (e) {
    batchMessage.value = `导出失败：${e instanceof Error ? e.message : String(e)}`
  }
}

/** 导回 exportOne 打的包：文章原样写回，音频重新存进项目 */
async function importPackageFile(file: File): Promise<number> {
  const { unpackPackage } = await import('@/shared/core/bookPackage')
  const pkg = unpackPackage(new Uint8Array(await file.arrayBuffer()))
  const taken = new Set(readerStore.articles.map(x => x.id))
  const newId = (old: string) => taken.has(old) ? `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : old
  const ids: string[] = []
  for (const u of pkg.articles) {
    const rec = { ...u.record, id: newId(u.record.id), groupId: pasteGroupId.value || u.record.groupId }
    taken.add(rec.id)
    if (u.audio) {
      const url = await uploadArticleAudio(u.audio, rec.audioFileName || u.audioName || 'audio.mp3')
      if (url) rec.audioUrl = url
    }
    await readerStore.saveArticle(rec)
    ids.push(rec.id)
  }
  if (pkg.book) {
    const book = { ...pkg.book, id: taken.has(pkg.book.id) ? 'bk-' + Date.now().toString(36) : pkg.book.id, chapterIds: ids, groupId: pasteGroupId.value || pkg.book.groupId }
    await readerStore.saveArticle(book)
    for (const id of ids) {
      const x = readerStore.articles.find(y => y.id === id)
      if (x) await readerStore.saveArticle({ ...x, partOfBook: book.id, groupId: book.groupId })
    }
  }
  return ids.length
}

const restoringFromBackend = ref(false)
const restoreMessage = ref('')

async function doRestoreFromBackend() {
  restoringFromBackend.value = true
  restoreMessage.value = ''
  try {
    const r = await readerStore.restoreFromBackend()
    if (!r.backendReachable) {
      restoreMessage.value = '连不上本地服务。用启动脚本把服务跑起来再试。'
    } else if (!r.articlesRestored && !r.groupsRestored) {
      restoreMessage.value = '后端没有比本地更多的文章，无需恢复。'
    } else {
      restoreMessage.value = `已恢复 ${r.articlesRestored} 篇文章、${r.groupsRestored} 个分组。`
    }
  } catch (e) {
    restoreMessage.value = '恢复失败：' + (e instanceof Error ? e.message : String(e))
  } finally {
    restoringFromBackend.value = false
  }
}

const allSelectedTidied = computed(() => {
  const sel = readerStore.articles.filter(a => selectedIds.value.has(a.id))
  return sel.length > 0 && sel.every(a => !articlePending(a))
})

/**
 * 这一篇 / 这本书还有没整理的部分吗。
 * 书原来一律显示「重新整理」，点下去每一章从头重跑（已经整理好、改过的章也跟着重来）。
 * 现在：书里还有没整理的章 → 「整理」，只跑那几章；全都整理过 → 「重新整理」，点了先问。
 */
function chapterPending(a?: Article): boolean {
  if (!a) return false
  return !!a.needsCleanup || chapterNeedsTidy(a)
}
function bookPendingIds(book: Article): string[] {
  const byId = new Map(readerStore.articles.map(x => [x.id, x]))
  return (book.chapterIds || []).filter(id => chapterPending(byId.get(id)))
}
/**
 * 试题只缺一部分（题目 / 正文译文、能判断的题的答案和解析）：整理只补缺的，不重排正文、不重修英文（2026-12-02）。
 * 原来不管缺什么，单篇「整理」都从修英文、重新断句跑一遍。
 */
function examGapOnly(a: Article): boolean {
  return !!a.exam && !a.isBook && !a.needsCleanup && chapterNeedsTidy(a)
}
function articlePending(a: Article): boolean {
  return a.isBook ? bookPendingIds(a).length > 0 : !!a.needsCleanup || examGapOnly(a)
}
function cleanState(a: Article): { label: string; title: string } {
  if (!a.isBook && examGapOnly(a)) return { label: '整理', title: '补全' }
  if (!a.isBook) return a.needsCleanup ? { label: '整理', title: 'AI 整理' } : { label: '重新整理', title: '重新整理' }
  const n = bookPendingIds(a).length
  if (n) return { label: '整理', title: `整理没整理过的 ${n} 章` }
  // 真题书的整理只补缺的，全都整理过时点了也不会做事
  return isExamBook(a) ? { label: '已整理', title: '每一章都整理过了' } : { label: '重新整理', title: '每一章重新整理' }
}
const batchCleanLabel = computed(() => (allSelectedTidied.value ? '重新整理' : '批量AI整理'))

const cleaningOneId = ref('')
const cleanupProgress = ref('')

/**
 * 中断整理。
 *
 * 整理是个几十上百次请求的长循环，误点一下就只能干等着 —— 之前没有任何出口。
 * 每一批开始前查一次这个标志，已经补好的内容都已落盘，停下不会丢。
 */
const cancelCleanup = ref(false)

function stopCleanup() {
  cancelCleanup.value = true
  cleanupProgress.value = '正在停…'
}
/**
 * 进度条宽度。
 * 参数化之后每一行用自己那条任务的 ratio ——
 * 原来读的是全局 alignProgress，一篇在跑所有行都跟着动。
 */
function pctOf(ratio?: number) {
  return `${Math.max(3, Math.round((ratio ?? 0) * 100))}%`
}

const cleanPct = computed(() => {
  const m = /^(\d+)\/(\d+)$/.exec(cleanupProgress.value)
  if (!m) return '8%'
  return `${Math.round((Number(m[1]) / Math.max(1, Number(m[2]))) * 100)}%`
})
/**
 * @param force 忽略「看起来已经整理好了」的判断，把整篇重新翻一遍。
 *   音频转译出来的稿子经常是格式合规但译文本身不准，这时候只有强制重译才有用。
 */
/**
 * 整理一本书：逐章跑，进度按「第几章/共几章」报。
 * 书本身没有正文，直接对它调 cleanupOne 什么也不会发生 —— 之前就是这样，
 * 所以长篇书籍点整理没反应。
 */
async function cleanupBook(book: Article) {
  const all = book.chapterIds || []
  if (!all.length) return
  if (cleaningOneId.value) return
  // 有没整理的章就只整理那几章；全都整理过才是「重新整理」，整本重跑之前先问一句
  const pending = bookPendingIds(book)
  if (!pending.length && !confirm(`《${book.title}》${all.length} 章都整理过了，全部重新整理？`)) return
  const ids = pending.length ? pending : all

  const byId = new Map(readerStore.articles.map(x => [x.id, x]))
  let done = 0
  for (const id of ids) {
    if (cancelCleanup.value) break
    const ch = byId.get(id)
    if (!ch) continue
    done++
    batchCleanProgress.value = `第 ${done}/${ids.length} 章`
    // 整理过、只是缺几句中文 / 题目中文的章：只补缺的，不走整套整理（那条路会先改英文、再重翻）
    if (pending.length && !ch.needsCleanup && !ch.exam?.part) {
      try { await translateChapter(id) } catch (e) {
        batchMessage.value = `《${ch.title}》补译文失败：${e instanceof Error ? e.message : e}`
        break
      }
      continue
    }
    await cleanupOne(ch)
    // cleanupOne 内部出错会写 batchMessage，这里不吞掉，让用户看到是哪一章
    if (batchMessage.value.includes('失败') || batchMessage.value.includes('中断')) break
  }
  batchCleanProgress.value = ''
  if (!batchMessage.value.includes('失败') && !batchMessage.value.includes('中断')) {
    batchMessage.value = pending.length ? `《${book.title}》整理了 ${ids.length} 章` : `《${book.title}》${ids.length} 章重新整理完成`
  }
}

/**
 * 修英文转写错误。
 *
 * 作为「重新整理」的第一步跑：中文是照着英文译的，英文里的错词
 * （self-taught 听成 selfish taught）不修掉，译文会跟着错一遍。
 * 提示词要求只改明显听错的词、不改写句子结构 —— 这些文本要跟音频逐句对齐，
 * 一润色跟读和对轴就全废了。
 */
const fixingEn = ref(false)
/** 上一次修英文的统计，用来在结果里说清楚到底发生了什么 */
let lastEnScan = 0
let lastEnOk = 0
let lastEnErr = 0
let lastEnErrMsg = ''

async function fixEnglish(a: Article) {
  if (fixingEn.value) return 0

  const sentences = a.sentences.map(x => ({ ...x }))
  const idx: number[] = []
  sentences.forEach((x, i) => { if (x.en.trim() && !isStructuralLine(x.en)) idx.push(i) })
  if (!idx.length) return 0

  fixingEn.value = true
  let fixed = 0
  let failed = 0
  /**
   * 分清「模型说没问题」和「压根没跑通」。
   * 之前两种情况都只让 fixed 停在 0，界面统一报「没发现要改的」——
   * 请求全挂了也是这句话，白白排查了两轮。
   */
  let okBatches = 0
  let errBatches = 0
  let lastErr = ''
  try {
    // 一批 5 句。10 句会整批超时（模型要逐句判断有没有听错，比翻译慢得多），
    // 批小一点单次更快，也更不容易被整批原样回吐。
    const BATCH = 5
    for (let k = 0; k < idx.length; k += BATCH) {
      if (cancelCleanup.value) break
      const slice = idx.slice(k, k + BATCH)
      cleanupProgress.value = `修英文 ${Math.min(k + BATCH, idx.length)}/${idx.length}`
      try {
        /**
         * 超时就把这批对半拆开重试，而不是直接判失败。
         *
         * 修英文比翻译慢得多（模型要逐句判断有没有听错），碰上响应慢的服务商，
         * 整批超时就全军覆没 —— 之前「3 批报错」全是这么来的。
         * 拆到只剩 1 句还超时，才认这一句跳过。
         */
        const fixSlice = async (part: number[], depth = 0): Promise<void> => {
          try {
            const got = await aiFixEnglish(part.map(i => sentences[i].en))
            part.forEach((i, j) => {
              const t = got[j]
              if (t && t !== sentences[i].en) { sentences[i].en = t; fixed++ }
            })
          } catch (e) {
            const timedOut = /超时/.test(e instanceof Error ? e.message : '')
            if (timedOut && part.length > 1 && depth < 3) {
              const mid = Math.ceil(part.length / 2)
              await fixSlice(part.slice(0, mid), depth + 1)
              await fixSlice(part.slice(mid), depth + 1)
              return
            }
            throw e
          }
        }

        let en: string[] | null = null
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await fixSlice(slice)
            en = null          // 结果已在 fixSlice 里就地写回
            break
          } catch (e) {
            if (attempt === 2) throw e
            await new Promise(r => setTimeout(r, attempt === 0 ? 1000 : 3000))
          }
        }
        failed = 0
        okBatches++
      } catch (e) {
        failed++
        errBatches++
        lastErr = e instanceof Error ? e.message : String(e)
        if (failed >= 3) break
      }
    }
    if (fixed) {
      await readerStore.saveArticle({ ...a, sentences })
      // 就地更新，后面补译文那一步要用修好的英文
      a.sentences = sentences
    }
    lastEnScan = idx.length
    lastEnOk = okBatches
    lastEnErr = errBatches
    lastEnErrMsg = lastErr
  } finally {
    fixingEn.value = false
  }
  return fixed
}

/**
 * 文章拖动排序 / 拖进书里当章节。
 *
 * 用原生 HTML5 拖拽，跟已有的 pointerdown 框选错开：选择模式下不允许拖，
 * 否则两套手势会互相抢事件。
 *
 * 落点分两种，鼠标在目标行的位置决定：
 *  - 悬在书的中间 → 收进这本书当新章节
 *  - 悬在上下边缘、或目标不是书 → 排到它前面 / 后面
 */
const draggingId = ref('')
const dropHintId = ref('')
const dropMode = ref<'before' | 'after' | 'into'>('before')

/** 列表末尾「新建一本书」的拖入高亮 */
const newBookHot = ref(false)

/**
 * 新建一本空书。
 * 书本身就是一条 isBook 的文章记录，没有正文，只按顺序引用章节。
 */
async function createEmptyBook(title?: string) {
  const name = (title || await askText('新书名字', '未命名的书') || '').trim()
  if (!name) return null
  const book: Article = {
    id: 'bk-' + Date.now().toString(36),
    title: name,
    source: 'book',
    rawEnglish: '',
    notes: '',
    sentences: [],
    isBook: true,
    chapterIds: [],
    lastLearnIndex: 0,
    groupId: groupFilter.value !== 'all' && groupFilter.value !== 'book' ? groupFilter.value : undefined,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  } as Article
  await readerStore.saveArticle(book)
  batchMessage.value = `已新建《${name}》，把文章拖进来就是章节`
  return book
}

/** 把拖过来的文章直接变成一本新书的第一章 */
async function onDropToNewBook() {
  newBookHot.value = false
  const srcId = draggingId.value
  onDragEnd()
  if (!srcId) return
  const src = readerStore.articles.find(x => x.id === srcId)
  if (!src) return
  if (src.isBook) { batchMessage.value = '书不能放进另一本书里'; return }

  const book = await createEmptyBook(src.title)
  if (!book) return
  await readerStore.saveArticle({ ...book, chapterIds: [src.id] })
  await attachArticleToBook(book, src)
  batchMessage.value = `已新建《${book.title}》，《${src.title}》成为第 1 章`
}

/**
 * 按住不动一小会儿就亮起左侧书签，表示"可以拖了"。
 *
 * 原生拖拽其实一按就能拖，但没有任何提示，用户不知道自己能不能拖 ——
 * 给一个明确的进入信号，手感才踏实。
 */
const dragReadyId = ref('')
let readyTimer: ReturnType<typeof setTimeout> | null = null

function armDrag(id: string) {
  if (readyTimer) clearTimeout(readyTimer)
  readyTimer = setTimeout(() => { dragReadyId.value = id }, 220)
}

function disarmDrag() {
  if (readyTimer) { clearTimeout(readyTimer); readyTimer = null }
  dragReadyId.value = ''
}

function onDragStart(a: Article, e: DragEvent) {
  /**
   * 拖拽一开始就把长按计时器掐掉。
   *
   * 长按 400ms 会进入多选模式，而多选模式下 draggable 是 false ——
   * 于是拖到 400ms 时拖拽被中途取消，表现就是「拖进书没反应」。
   */
  if (pressTimer) { clearTimeout(pressTimer); pressTimer = null }
  draggingId.value = a.id
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    // 有些浏览器不设 data 就不触发 drop
    e.dataTransfer.setData('text/plain', a.id)
  }
}

function onDragOver(a: Article, e: DragEvent) {
  if (!draggingId.value || a.id === draggingId.value) return
  const el = e.currentTarget as HTMLElement
  const r = el.getBoundingClientRect()
  const y = (e.clientY - r.top) / r.height

  // 书：中间 60% 算"放进去"，上下各 20% 算排序
  if (a.isBook && y > 0.2 && y < 0.8) dropMode.value = 'into'
  else dropMode.value = y < 0.5 ? 'before' : 'after'

  dropHintId.value = a.id
}

function onDragLeave(a: Article) {
  if (dropHintId.value === a.id) dropHintId.value = ''
}

function onDragEnd() {
  draggingId.value = ''
  dropHintId.value = ''
  disarmDrag()
}

async function onDrop(target: Article) {
  const srcId = draggingId.value
  const mode = dropMode.value
  onDragEnd()
  if (!srcId || srcId === target.id) return

  const src = readerStore.articles.find(x => x.id === srcId)
  if (!src) return

  // 收进书里当新章节
  if (mode === 'into' && target.isBook) {
    if (src.isBook) { await mergeBookInto(src, target); return }
    const ids = [...(target.chapterIds || [])]
    if (!ids.includes(src.id)) ids.push(src.id)
    await readerStore.saveArticle({ ...target, chapterIds: ids })
    await attachArticleToBook(target, src)
    batchMessage.value = `《${src.title}》已收进《${target.title}》，成为第 ${ids.length} 章`
    return
  }

  // 排序：按当前显示顺序重排，再把位置写回每一篇
  const list = filteredArticles.value.filter(x => x.id !== srcId)
  const at = list.findIndex(x => x.id === target.id)
  if (at < 0) return
  list.splice(mode === 'before' ? at : at + 1, 0, src)
  for (let i = 0; i < list.length; i++) {
    if (list[i].sortIndex !== i) {
      await readerStore.saveArticle({ ...list[i], sortIndex: i })
    }
  }
}

/**
 * 整理之后重新给标记定位。
 *
 * 之前是一律 `sentIdx: -1` —— 句子重排了，旧下标确实不能要，但直接清成 -1
 * 等于把所有笔记的跳转能力废掉：笔记里的链接写的是 data-sent-idx="-1"，
 * 点了什么都不会发生。整理一次，全篇笔记就都点不动了。
 *
 * 现在按标记的原文去新句子里找：完全包含就用那一句，找不到再退回 -1。
 */
function reanchorMarks(marks: Article['marks'], sentences: { en: string; zh: string }[]) {
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim()
  const lowered = sentences.map(x => norm(x.en))

  return (marks || []).map(m => {
    const text = norm(m.text || '')
    if (!text) return { ...m, sentIdx: -1, localStart: undefined, localEnd: undefined }

    let hit = lowered.findIndex(sent => sent.includes(text))
    // 整句找不到就用前几个词再找一次（整理可能改写了句尾）
    if (hit < 0) {
      const head = text.split(' ').slice(0, 4).join(' ')
      if (head.length >= 4) hit = lowered.findIndex(sent => sent.includes(head))
    }
    if (hit < 0) return { ...m, sentIdx: -1, localStart: undefined, localEnd: undefined }

    const local = lowered[hit].indexOf(text)
    return {
      ...m,
      sentIdx: hit,
      localStart: local >= 0 ? local : undefined,
      localEnd: local >= 0 ? local + text.length : undefined
    }
  })
}

/** 整理一篇；试题整理完正文后，能判断的题顺手跑出答案和解析 */
async function cleanupOne(a: Article, force = false) {
  if (!force && examGapOnly(a)) { await fillExamGaps(a.id); return }
  await cleanupArticle(a, force)
  const cur = readerStore.articles.find(x => x.id === a.id)
  if (!cur?.exam || cur.exam.src === 'book' || cur.isBook || cancelCleanup.value) return
  try {
    const got = await explainArticle(cur.id)
    if (got) batchMessage.value = `《${cur.title}》已生成 ${got} 题解析`
  } catch (e) {
    console.warn('[试题] AI 解析失败：', e)
  }
}
/** 试题只补缺的：题目、正文的译文，能判断的题的答案、解析、出处。已有的一样不动 */
async function fillExamGaps(id: string): Promise<{ explained: number }> {
  const a = readerStore.articles.find(x => x.id === id)
  if (!a?.exam) return { explained: 0 }
  let explained = 0
  await runTask({ id: `fill:${id}`, kind: '整理', subject: a.title }, async ({ progress }) => {
    progress('译文', 0.1)
    await translateChapter(id)
    progress('解析', 0.5)
    explained = await explainArticle(id)
    return explained ? `${explained} 题解析` : '完成'
  })
  return { explained }
}
async function cleanupArticle(a: Article, force = false) {
  if (cleaningOneId.value) return
  cancelCleanup.value = false
  // 整本真题：先拆成一本书；已经是真题书的走真题的整理（版面 + 译文），不走通用的文章整理
  if (await splitWholeBook(a)) return
  if (isExamBook(a)) { await tidyBook(a.id); return }
  // 真题里的一章：整理题目版面，再补译文
  if (a.exam?.src === 'book') {
    try {
      const rejected = a.exam.part ? await tidyExamArticle(a.id) : ''
      await translateChapter(a.id)
      const got = await explainArticle(a.id)
      if (got) toast(`已生成 ${got} 题解析`, 'ok')
      if (rejected) toast(`未采用：${rejected}`, 'error')
    } catch (e) {
      toast(e instanceof Error ? e.message : '整理失败', 'error')
    }
    return
  }
  // 书是章节的容器，没有自己的句子，得逐章处理
  if (a.isBook) { await cleanupBook(a); return }
  cleaningOneId.value = a.id
  cleanupProgress.value = ''
  /**
   * 登记到任务中心：整理动辄跑好几分钟，得让用户能看到它还活着、
   * 跑完了、还是挂了。失败和完成都会留一条等确认。
   */
  const taskId = 'clean:' + a.id
  startTask({
    id: taskId,
    kind: '整理',
    subject: a.title,
    detail: '准备…',
    cancel: () => {
      // 只置标志位不够 —— 正在等的那次请求回来之前界面毫无反馈，
      // 看起来就像"点了没用"。这里立刻把状态写出来。
      cancelCleanup.value = true
      updateTask(taskId, { detail: '正在停止…（等当前这批返回）' })
    }
  })
  try {
    /**
     * 第一步先修英文，再补中文。顺序不能反 ——
     * 译文是照着英文出的，英文的错词不先修掉，译文会跟着错一遍。
     */
    const enFixed = await fixEnglish(a)
    if (cancelCleanup.value) return
    /**
     * 不管改没改都要报。
     * 之前只在 enFixed > 0 时才提示，结果模型一句没改的时候界面毫无动静，
     * 根本分不清是「这一步没跑」还是「跑了但没改动」—— 白白多花了一轮排查。
     */
    if (enFixed) {
      batchMessage.value = `已修正 ${enFixed} 句英文，继续补译文…`
    } else if (lastEnErr && !lastEnOk) {
      // 一批都没成功 —— 这是故障，不是「没问题」
      batchMessage.value =
        `修英文全部失败（${lastEnErr} 批报错）：${lastEnErrMsg}。先继续补译文，英文没动。`
    } else if (lastEnErr) {
      batchMessage.value =
        `英文改了 0 句，其中 ${lastEnErr} 批报错、${lastEnOk} 批模型说无需修改。继续补译文…`
    } else {
      batchMessage.value = `英文 ${lastEnOk} 批全部返回「无需修改」，继续补译文…`
    }

    // 试题只整理正文，题目不进来
    const raw = a.exam ? a.exam.passage : (a.rawEnglish || a.sentences.map(x => x.en).join(' '))

    /**
     * 先判断这是什么稿子，再决定怎么处理。
     *
     * 之前这些判断散在四五个 if/return 里，谁写在前面谁说了算 ——
     * aiReorganizeTranscript 就是这么被挡成死代码的（混排稿永远走不到它）。
     * 现在分析结论是显式的，也会告诉用户走了哪条路，出问题好对症。
     */
    const analysis = analyzeTranscript(raw, a.sentences)
    cleanupProgress.value = ''
    batchMessage.value = `《${a.title}》：${analysis.reason}`

    /**
     * 中英混杂：交给专门处理这种稿子的重排（提炼英文 + 配对译文）。
     *
     * 失败就**回落到下面原有的处理路径**，不要直接报错走人 ——
     * 这条路是我新加的，它挂掉不该让整篇比以前更糟。
     * 原来的本地重排 + 补译文虽然不理想，至少是能跑通的。
     */
    if (analysis.kind === 'mixed') {
      cleanupProgress.value = '整理中英混排…'
      try {
        const sentences = await aiReorganizeTranscript(raw, (done, total) => {
          cleanupProgress.value = total > 1 ? `${done}/${total}` : ''
          updateTask(taskId, { detail: cleanupProgress.value || '整理中', ratio: total ? done / total : undefined })
          tickTask(taskId)
        }, () => cancelCleanup.value)
        if (sentences.length) {
          const remarks = reanchorMarks(a.marks, sentences)
          await readerStore.saveArticle({ ...a, sentences, marks: remarks, needsCleanup: false })
          batchMessage.value = `《${a.title}》整理完成：中英混排稿重新提炼为 ${sentences.length} 句对照`
          return
        }
      } catch (e) {
        console.warn('[整理] 混排重排失败，回落到常规处理', e)
        batchMessage.value =
          `《${a.title}》：混排重排没成功（${e instanceof Error ? e.message : ''}），改用常规整理继续`
      }
      cleanupProgress.value = ''
    }

    // 纯中文稿：整理 = 把英文补出来（跟补译方向相反）
    const zhOnly = analysis.kind === 'chinese' ||
      (a.sentences.length > 0 && a.sentences.every(x => !x.en.trim()) && a.sentences.some(x => x.zh.trim()))
    if (zhOnly) {
      const sentences = a.sentences.map(x => ({ ...x }))
      const gaps: number[] = []
      // 章节号这类结构行不送翻译：把「Part 3」翻成「第三部分」没有意义，
      // 章节名已经存在 chapters 里了。原样落到另一栏即可。
      sentences.forEach((x, i) => {
        if (x.en.trim() || !x.zh.trim()) return
        if (isStructuralLine(x.zh)) { x.en = x.zh; return }
        gaps.push(i)
      })
      const BATCH = 20
      let fixed = 0
      let failedBatches = 0
      for (let k = 0; k < gaps.length; k += BATCH) {
        const slice = gaps.slice(k, k + BATCH)
        if (cancelCleanup.value) break
        cleanupProgress.value = `${Math.min(k + BATCH, gaps.length)}/${gaps.length}`
        updateTask(taskId, { detail: cleanupProgress.value })
        try {
          /**
           * 单批失败先自己重试两次（退避 1s、3s）。
           *
           * 之前一批失败就直接跳过、连续 3 批失败就整篇中断 —— 而模型接口偶发
           * 超时是常事，结果就是前面译好了、后面原样没动，看着像"整理过但没变"。
           * 重试之后只有真正持续失败才会停。
           */
          let en: string[] | null = null
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              en = await aiTranslateToEnglish(slice.map(i => sentences[i].zh))
              break
            } catch (e) {
              if (attempt === 2) throw e
              if (cancelCleanup.value) throw e
              await new Promise(r => setTimeout(r, attempt === 0 ? 1000 : 3000))
            }
          }
          if (en) slice.forEach((i, j) => { if (en![j]) { sentences[i].en = en![j]; fixed++ } })
          failedBatches = 0
        } catch (err) {
          failedBatches++
          if (failedBatches >= 3) {
            batchMessage.value =
              `《${a.title}》翻译中断：连续 3 批失败。\n${err instanceof Error ? err.message : '未知错误'}\n` +
              `已译出 ${fixed} 句，进度已保存，可以再点一次接着译。`
            break
          }
        }
        if (fixed && fixed % 200 === 0) await readerStore.saveArticle({ ...a, sentences })
      }
      await readerStore.saveArticle({
        ...a,
        sentences,
        needsCleanup: sentences.some(x => !x.en.trim() && x.zh.trim())
      })
      if (!batchMessage.value) {
        batchMessage.value = `《${a.title}》这是纯中文稿，已译出英文 ${fixed}/${gaps.length} 句`
      }
      return
    }

    const lostChinese = !a.rawEnglish || !/[\u4e00-\u9fff]/.test(a.rawEnglish)
    if (lostChinese) {
      const sentences = a.sentences.map(x => ({ ...x }))
      const gaps: number[] = []
      sentences.forEach((x, i) => {
        if (x.zh || !x.en.trim()) return
        if (isStructuralLine(x.en)) { x.zh = x.en; return }
        gaps.push(i)
      })
      // 没有缺口就是「格式合规但译文可能不准」的情况 —— 用户点重新整理
      // 想要的就是重翻一遍。不再拒绝，也不要求按什么键。
      if (!gaps.length) force = true
      if (force) {
        // 强制重译：整篇重来。这一支是英→中，按「有英文原文」挑，
        // 结构行照旧跳过。
        gaps.length = 0
        sentences.forEach((x, i) => { if (x.en.trim() && !isStructuralLine(x.en)) gaps.push(i) })
      }
      const BATCH = 20
      let fixed = 0
      let failedBatches = 0
      for (let k = 0; k < gaps.length; k += BATCH) {
        const slice = gaps.slice(k, k + BATCH)
        if (cancelCleanup.value) break
        cleanupProgress.value = `${Math.min(k + BATCH, gaps.length)}/${gaps.length}`
        updateTask(taskId, { detail: cleanupProgress.value })
        try {
          // 同上：单批先退避重试两次，别让偶发超时把整篇腰斩
          let zh: string[] | null = null
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              zh = await aiTranslateLines(slice.map(i => sentences[i].en))
              break
            } catch (e) {
              if (attempt === 2) throw e
              if (cancelCleanup.value) throw e
              await new Promise(r => setTimeout(r, attempt === 0 ? 1000 : 3000))
            }
          }
          if (zh) slice.forEach((i, j) => { if (zh![j]) { sentences[i].zh = zh![j]; fixed++ } })
          failedBatches = 0
        } catch (err) {
          failedBatches++
          if (failedBatches >= 3) {
            batchMessage.value =
              `《${a.title}》补译中断：连续 3 批请求失败。\n` +
              `${err instanceof Error ? err.message : '未知错误'}\n` +
              `已补上 ${fixed} 句，进度已保存，可以再点一次接着补。`
            break
          }
        }
        if (fixed && fixed % 200 === 0) {
          await readerStore.saveArticle({ ...a, sentences })
        }
      }
      await readerStore.saveArticle({
        ...a,
        sentences,
        needsCleanup: sentences.some(x => !x.zh && x.en.trim())
      })
      if (!batchMessage.value) {
        batchMessage.value = `《${a.title}》补译完成：${gaps.length} 句缺译文，补上 ${fixed} 句`
      }
      return
    }

    // 到这里是 english / bilingual / book 三类：都走本地重排 + 补译文，
    // 差别只在要不要先切章
    let restructured = buildArticle(a.title, raw, a.source)

    /**
     * 本地规则分不出章的话，让 AI 只判断"哪几行是章节标题"，
     * 拿回行号后仍然由本地代码切分、断句、配对 —— AI 不碰正文。
     *
     * 分析判定为 book 时一定要试一次：这类稿子章节结构是重点，
     * 本地规则漏了就得让 AI 补上。
     */
    if (analysis.kind === 'book' || !restructured.chapters || restructured.chapters.length < 2) {
      cleanupProgress.value = '识别章节'
      try {
        const lines = raw.replace(/\r\n/g, '\n').split('\n')
        const outline = await aiOutlineChapters(lines)
        if (outline.length >= 2) {
          const withMarks = lines.map((l, i) =>
            outline.some(o => o.startLine === i) ? `## ${l.replace(/^#+\s*/, '')}` : l
          ).join('\n')
          const withChapters = buildArticle(a.title, withMarks, a.source)
          if ((withChapters.chapters?.length || 0) >= 2) restructured = withChapters
        }
      } catch (err) {
        console.warn('[整理] 章节识别失败，按无章节处理', err)
      }
      cleanupProgress.value = ''
    }
    const zhRate = restructured.sentences.filter(x => x.zh).length / Math.max(1, restructured.sentences.length)
    if (zhRate >= 0.5 || (restructured.chapters?.length || 0) > 1) {
      const sentences = [...restructured.sentences]
      const gaps: number[] = []
      sentences.forEach((x, i) => {
        if (x.zh || !x.en.trim()) return
        if (isStructuralLine(x.en)) { x.zh = x.en; return }
        gaps.push(i)
      })

      /**
       * 一句不缺 = 格式合规但译文可能是错的（音频转译的稿子最常见）。
       * 用户点「重新整理」要的就是重翻，之前这里直接 return 掉，
       * 报一句「结构完整，未调用 AI」，等于永远修不好那些烂译文。
       */
      if (!gaps.length) {
        sentences.forEach((x, i) => { if (x.en.trim() && !isStructuralLine(x.en)) gaps.push(i) })
      }

      let fixed = 0
      let structFailed = 0
      /**
       * 模型没回的行。
       * 之前 `if (zh![j])` 直接跳过，跑完也不说 —— 表现就是「重译 269/309」，
       * 剩下 40 句悄悄留着旧译文，用户只能自己发现。
       */
      const missed: number[] = []
      // 上限从 400 提到 4000：一本书动辄上千句，卡在 400 会静默什么都不做。
      // 真正的保护是上面的重试和中断提示，不是拒绝开工。
      if (gaps.length && gaps.length <= 4000) {
        const BATCH = 20
        for (let k = 0; k < gaps.length; k += BATCH) {
          const slice = gaps.slice(k, k + BATCH)
          if (cancelCleanup.value) break
        cleanupProgress.value = `${Math.min(k + BATCH, gaps.length)}/${gaps.length}`
        updateTask(taskId, { detail: cleanupProgress.value })
          /**
           * 这里原来是 catch { break } —— 一次失败就整篇停掉，而且不告诉用户。
           * 表现就是"整理过了，可前面变了后面一模一样"。
           * 现在单批退避重试两次，连续 3 批真失败才停，并且说清停在哪。
           */
          try {
            let zh: string[] | null = null
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                zh = await aiTranslateLines(slice.map(i => sentences[i].en))
                break
              } catch (e) {
                if (attempt === 2) throw e
                if (cancelCleanup.value) throw e
                await new Promise(r => setTimeout(r, attempt === 0 ? 1000 : 3000))
              }
            }
            if (zh) slice.forEach((i, j) => { if (zh![j]) { sentences[i].zh = zh![j]; fixed++ } })
            structFailed = 0
            // 模型偶尔会漏回几行，这些下标先记下来，整轮跑完再补一次
            if (zh) slice.forEach((i, j) => { if (!zh![j]) missed.push(i) })
          } catch (err) {
            structFailed++
            if (structFailed >= 3) {
              batchMessage.value =
                `《${a.title}》整理中断：连续 3 批失败（已译 ${fixed}/${gaps.length} 句）。` +
                `${err instanceof Error ? err.message : ''} 已保存进度，再点一次会接着译没译完的。`
              break
            }
          }
        }

        /**
         * 补跑没回的那些行。
         * 一次五句，批小一点模型更不容易再漏；补完还漏的就认了，
         * 但会在结果里说清楚，不再让用户自己去发现。
         */
        if (missed.length && !cancelCleanup.value) {
          const still: number[] = []
          for (let k = 0; k < missed.length; k += 5) {
            if (cancelCleanup.value) break
            const slice = missed.slice(k, k + 5)
            cleanupProgress.value = `补漏 ${Math.min(k + 5, missed.length)}/${missed.length}`
            updateTask(taskId, { detail: cleanupProgress.value })
            try {
              const zh = await aiTranslateLines(slice.map(i => sentences[i].en))
              slice.forEach((i, j) => {
                if (zh[j]) { sentences[i].zh = zh[j]; fixed++ }
                else still.push(i)
              })
            } catch {
              slice.forEach(i => still.push(i))
            }
          }
          missed.length = 0
          missed.push(...still)
        }
      }

      await readerStore.saveArticle({
        ...a,
        sentences,
        // 试题不分章
        chapters: a.exam ? undefined : restructured.chapters,
        marks: reanchorMarks(a.marks, sentences),
        needsCleanup: false
      })
      batchMessage.value =
        `《${a.title}》整理完成：${sentences.length} 句` +
        `${restructured.chapters?.length ? ` · ${restructured.chapters.length} 章` : ''}` +
        `${gaps.length > 4000 ? `，共 ${gaps.length} 句超过单次上限，建议先拆成几章再整理` : `，重译 ${fixed}/${gaps.length} 句`}` +
        `${lastEnScan ? `，英文${enFixed ? `改了 ${enFixed}/${lastEnScan} 句` : `扫了 ${lastEnScan} 句、没有需要改的`}` : ''}` +
        `${missed.length ? `。补跑之后仍有 ${missed.length} 句没译出来，再点一次整理会接着补` : ''}`
      return
    }

    const sentences = await aiReorganizeTranscript(raw, (done, total) => {
      cleanupProgress.value = total > 1 ? `${done}/${total}` : ''
    }, () => cancelCleanup.value)
    const remarks = reanchorMarks(a.marks, sentences)
    await readerStore.saveArticle({ ...a, sentences, marks: remarks, needsCleanup: false })
    batchMessage.value = `《${a.title}》整理完成，共 ${sentences.length} 句`
    finishTask(taskId, `共 ${sentences.length} 句`)
  } catch (e) {
    const msg = e instanceof Error ? e.message : '未知错误'
    batchMessage.value = `《${a.title}》整理失败：${msg}`
    failTask(taskId, msg)
  } finally {
    cleaningOneId.value = ''
    cleanupProgress.value = ''
    const t = tasks.find(x => x.id === taskId)
    if (cancelCleanup.value) {
      batchMessage.value = '已停止整理'
      cancelCleanup.value = false
      endTask(taskId)   // 用户主动停的，不用留痕
    } else if (t && t.status === 'running') {
      // 混排分支、纯中文分支成功后是提前 return 的，之前漏了收尾，任务一直停在「在跑」
      finishTask(taskId, '完成')
    }
  }
}

async function doBatchCleanup(force = false) {
  cancelCleanup.value = false
  try {
    await runBatchCleanup(force)
  } finally {
    batchCleaning.value = false
    cleaningOneId.value = ''
    cleanupProgress.value = ''
    if (cancelCleanup.value) {
      batchMessage.value = '已停止批量整理。已完成的部分保留，再点一次会接着处理剩下的。'
      cancelCleanup.value = false
    }
  }
}

async function runBatchCleanup(force = false) {
  const selected = readerStore.articles.filter(a => selectedIds.value.has(a.id))
  const needsAny = force
    ? selected
    : selected.filter(a => a.needsCleanup || a.sentences.some(s => !s.zh) || examGapOnly(a) || (isExamBook(a) && bookPendingIds(a).length > 0))
  if (!needsAny.length) {
    batchCleanProgress.value = ''
    batchMessage.value = `选中的 ${selected.length} 篇文章都已经整理+翻译完了，没有需要处理的`
    return
  }
  batchCleaning.value = true
  let done = 0
  let cleanedCount = 0
  let translatedCount = 0
  let explainedCount = 0
  const failedTitles: string[] = []
  for (const a0 of needsAny) {
    if (cancelCleanup.value) break
    batchCleanProgress.value = `${++done}/${needsAny.length}`
    cleaningOneId.value = a0.id
    cleanupProgress.value = ''
    try {
      /*
       * 试题、真题书只补缺的（译文、答案、解析），不走下面的重排 ——
       * 试题的 rawEnglish 连着题目，拿去重排会把题目混进正文（2026-12-02）。
       */
      if (isExamBook(a0)) { await tidyBook(a0.id); continue }
      if (a0.exam) {
        const r = await fillExamGaps(a0.id)
        if (r.explained) explainedCount++
        translatedCount++
        continue
      }
      let a = a0
      if (force || a.needsCleanup) {
        const raw = a.rawEnglish || a.sentences.map(x => x.en).join(' ')
        const sentences = await aiReorganizeTranscript(raw, (d, t) => {
          cleanupProgress.value = `${d}/${t}`
          batchCleanProgress.value = t > 1 ? `${done}/${needsAny.length}（本篇 ${d}/${t}）` : `${done}/${needsAny.length}`
        }, () => cancelCleanup.value)
        const remarks = reanchorMarks(a.marks, sentences)
        a = { ...a, sentences, marks: remarks, needsCleanup: false }
        await readerStore.saveArticle(a)
        cleanedCount++
      }
      const missing = a.sentences.map((s, i) => (!s.zh ? i : -1)).filter(i => i >= 0)
      if (missing.length) {
        const BATCH = 15
        for (let i = 0; i < missing.length; i += BATCH) {
          const idxBatch = missing.slice(i, i + BATCH)
          cleanupProgress.value = `${Math.min(i + BATCH, missing.length)}/${missing.length}`
          const enBatch = idxBatch.map(idx => a.sentences[idx].en)
          const prompt =
            '请把下面编号的英文句子逐句翻译为简洁自然的中文，严格按照"编号: 译文"的格式逐行输出，不要添加其他内容：\n' +
            enBatch.map((s, k) => `${k + 1}. ${s}`).join('\n')
          const result = await askAi(prompt)
          const lines = result.split('\n').filter(l => l.trim())
          for (const line of lines) {
            const m = line.match(/^(\d+)[.:、]\s*(.+)$/)
            if (m) {
              const k = parseInt(m[1], 10) - 1
              if (idxBatch[k] !== undefined) a.sentences[idxBatch[k]].zh = m[2].trim()
            }
          }
          await readerStore.saveArticle({ ...a })
        }
        translatedCount++
      }
    } catch (e) {
      /**
       * 原来这里是 catch {}，把异常全吞了。
       * 翻译一超时两个计数都停在 0，提示还写着「处理完成」——
       * 用户完全看不出发生过什么。
       */
      failedTitles.push(`《${a0.title}》：${e instanceof Error ? e.message : String(e)}`)
    }
  }
  batchCleaning.value = false
  batchMessage.value =
    `批量处理完成：整理了 ${cleanedCount} 篇、翻译了 ${translatedCount} 篇${explainedCount ? `、补解析 ${explainedCount} 篇` : ''}` +
    `（选中 ${selected.length} 篇，其中 ${selected.length - needsAny.length} 篇本来就是完整的）` +
    (failedTitles.length ? `\n${failedTitles.length} 篇失败：\n${failedTitles.slice(0, 5).join('\n')}` : '')
  selectedIds.value = new Set()
}

/**
 * 停止批量整理。
 *
 * 原来这里只是把 batchCleaning 置回 false —— 界面看着停了，后台循环还在跑，
 * 该发的请求一个不少。现在置中断标志，循环每篇/每批开头都会查。
 */
function unstickBatch() {
  cancelCleanup.value = true
  batchMessage.value = '正在停止…已经整理好的部分都会保留。'
}

const article = computed(() => readerStore.current)
const englishWordCount = computed(
  () => article.value?.sentences.reduce((n, s) => n + s.en.split(/\s+/).filter(Boolean).length, 0) || 0
)
const needsTranslation = computed(() => article.value?.sentences.some(s => !s.zh) ?? false)

type Layout = 'bilingual' | 'split' | 'sentence'
const layout = ref<Layout>((localStorage.getItem('lb-reader-layout') as Layout) || 'sentence')
/** 听力试题：看题目还是看原文 */
const listenView = ref<'q' | 't' | 'both'>('q')
/** 题目 / 原文 / 对照：在跟读、听写这些模式里切回题目，同时回到阅读模式（题目只在阅读模式里显示） */
function showListenView(v: 'q' | 't' | 'both') {
  if (v === 'both' && !hasScript.value) return
  listenView.value = v
  if (v !== 't' && viewSubMode.value !== 'read') viewSubMode.value = 'read'
  // 原文就是精听（2026-12-02）：对过轴的直接进精听，点哪句放哪句；切进来不自动开放，等用户点
  if (v === 't' && alignedCount.value > 0 && viewSubMode.value !== 'shadow') {
    shadowNoAutoplay = true
    viewSubMode.value = 'shadow'
  }
}

/*
 * 对照（和没对过轴时的原文）里点哪句放哪句（2026-12-02）：
 * 句首一个播放钮，点句子空白处也行；点单词照旧查词。放的时候这一句标出来、跟着滚。
 * 不走精听的跟读录音（那是精听里的开关），只是从这句连着往下放。
 */
function rowPlayable(s: { audioStart?: number }): boolean {
  return isListeningExam.value && s.audioStart != null
}
function rowPlaying(i: number): boolean {
  return isListeningExam.value && continuousOn.value && playingIdx.value === i
}
function playRow(i: number) {
  if (rowPlaying(i)) { stopContinuous(); return }
  continuousOn.value = true
  playFrom(i)
}
function onListenRowClick(e: MouseEvent, i: number) {
  const s = article.value?.sentences[i]
  if (!s || !rowPlayable(s)) return
  const t = e.target as HTMLElement
  // 点在单词、划线、Q 标签、按钮上：交给它们自己（查词、看题）
  if (t.closest('span, button, a, input, .q-tags')) return
  playRow(i)
}
/** 听力有没有原文：没有就不能对照 */
const hasScript = computed(() => !!article.value?.sentences.some(x => x.en.trim()))
/** 套题顶栏在：题目 / 原文 放顶栏，正文上面那组不再重复 */
const viewInTopBar = computed(() => !!(pageActive.value && tocReady.value && currentSet.value))
/** 页面是否在前台（keep-alive 切走时为 false：侧栏目录收起，音频照常播） */
const pageActive = ref(true)
onActivated(() => { pageActive.value = true })
onDeactivated(() => {
  pageActive.value = false
  // keep-alive 切走时 onBeforeUnmount 不会跑：笔记照样存一次，顶栏标题、快捷操作照样收起
  saveNotes()
  flushRecallDrafts()
  clearArticleQuickActions()
  readingArticleTitle.value = null
  sidePanelOpen.value = false
})
onActivated(() => {
  readingArticleTitle.value = article.value?.title || null
  setArticleQuickActions(articleQuickActionsComputed.value)
})
/** 正在看题目（听力的「题目」页，或者只有题目、没有正文的试题） */
const onQuestionsView = computed(() => {
  const a = article.value
  if (!a?.exam?.groups?.length) return false
  return (isListeningExam.value && listenView.value === 'q') || !a.sentences.some(x => x.en.trim())
})
const isListeningExam = computed(() => article.value?.exam?.type === 'listening')
watch(() => article.value?.id, () => { listenView.value = 'q' })
// 套题章节自动归位：一部分一部分加进书里的，按「册 → 套 → 模块 → 序号」排到该在的地方
watch(
  () => bookChapters.value.map(c => `${c.id}\u0001${c.title}`).join('\u0002'),
  async () => {
    const book = currentBook.value
    if (!book || !examSets.value.length) return
    const ids = sortSetChapters(bookChapters.value)
    if (ids.join() === (book.chapterIds || []).join() || ids.length !== (book.chapterIds || []).length) return
    await readerStore.saveArticle({ ...book, chapterIds: ids })
  }
)
// 有书的目录或章节目录时，导航栏多出「目录」那一面；换了一本书就翻到目录
watch(
  () => (article.value ? (currentBook.value && bookChapters.value.length > 1 ? currentBook.value.id : article.value.chapters?.length ? article.value.id : '') : ''),
  id => { navToc.has = !!id; if (id) navToc.show = true },
  { immediate: true }
)
watch(currentVol, v => {
  if (v && !openVols.value.has(v)) openVols.value = new Set([...openVols.value, v])
}, { immediate: true })
watch(() => article.value?.id, id => {
  if (id && !openChapters.value.has(id)) openChapters.value = new Set([...openChapters.value, id])
}, { immediate: true })
watch(currentPathKeys, keys => {
  if ([...keys].every(k => openPaths.value.has(k))) return
  openPaths.value = new Set([...openPaths.value, ...keys])
}, { immediate: true })
watch(() => currentSet.value?.name, name => {
  if (name && !openSets.value.has(name)) openSets.value = new Set([...openSets.value, name])
}, { immediate: true })
watch(currentKindKey, key => {
  if (key && !openKinds.value.has(key)) openKinds.value = new Set([...openKinds.value, key])
}, { immediate: true })
watch(layout, v => { if (!article.value?.exam) localStorage.setItem('lb-reader-layout', v) })
const layouts: { label: string; value: Layout }[] = [
  { label: '双语对照', value: 'bilingual' },
  { label: '左右分栏', value: 'split' },
  { label: '单句对照', value: 'sentence' }
]
/** 中英显示放在 shared/core/readingLang：悬浮球上的拨杆改的是同一份 */
const showEnglish = toRef(readingLang, 'en')
const showChinese = toRef(readingLang, 'zh')
watch(() => !!article.value && pageActive.value, v => { readingLang.active = v }, { immediate: true })

/* ---------- 默写：词伙这类句子，关掉英文就是输入框，打开英文自动批改 ---------- */
/** 这一篇里能默写的句子（试题不算：试题有自己的作答） */
const recallSet = computed(() => {
  const a = article.value
  return a && !a.exam ? recallIndexes(a.sentences) : new Set<number>()
})
/** 自己写的：句号 → 英文。随文章存（article.recallDrafts），换文章前先落盘 */
const recallDrafts = ref<Record<number, string>>({})
let recallTimer: ReturnType<typeof setTimeout> | null = null
let recallOwner = ''
function flushRecallDrafts() {
  if (recallTimer) { clearTimeout(recallTimer); recallTimer = null }
  const a = readerStore.articles.find(x => x.id === recallOwner)
  if (!a) return
  const clean = Object.fromEntries(Object.entries(recallDrafts.value).filter(([, v]) => v.trim()))
  if (JSON.stringify(clean) === JSON.stringify(a.recallDrafts || {})) return
  readerStore.saveArticle({ ...a, recallDrafts: clean })
}
watch(() => article.value?.id, id => {
  flushRecallDrafts()
  recallOwner = id || ''
  recallDrafts.value = { ...(article.value?.recallDrafts || {}) }
}, { immediate: true })
function setRecallDraft(i: number, v: string) {
  recallDrafts.value = { ...recallDrafts.value, [i]: v }
  if (recallTimer) clearTimeout(recallTimer)
  recallTimer = setTimeout(flushRecallDrafts, 600)
}
/** 写过的逐条判分 */
const recallJudged = computed(() => {
  const a = article.value
  const out: { i: number; zh: string; answer: string; typed: string; state: 'ok' | 'close' | 'wrong' }[] = []
  if (!a) return out
  for (const i of recallSet.value) {
    const typed = (recallDrafts.value[i] || '').trim()
    if (!typed) continue
    const r = judgeRecall(a.sentences[i].en, typed)
    out.push({ i, zh: a.sentences[i].zh, answer: a.sentences[i].en, typed, state: r.ok ? 'ok' : r.close ? 'close' : 'wrong' })
  }
  return out
})
const recallStats = computed(() => {
  const j = recallJudged.value
  return {
    total: recallSet.value.size,
    done: j.length,
    ok: j.filter(x => x.state === 'ok').length,
    close: j.filter(x => x.state === 'close').length,
    wrong: j.filter(x => x.state === 'wrong').length
  }
})
/**
 * 悬浮球上的「清空」只清正在看的那一小节（目录里高亮的那个小标题，到下一个同级小标题为止）；
 * 没有大纲的文章就是整篇。正文顶上统计条的「清空」挨着整篇的统计，清整篇。
 */
const currentRecallRange = computed<[number, number, string]>(() => {
  const a = article.value
  const si = activeChapter.value
  // 有层级大纲的才按小节（leveledOutline 定义在后面，这里 immediate 的 watch 会先跑，直接判断）
  if (!a || si == null || !a.chapters?.some(c => c.level)) return [0, a?.sentences.length || 0, '']
  const [from, to] = sectionRange(a, si)
  return [from, to, a.chapters?.find(c => c.sentenceIndex === si)?.title || '']
})
const sectionRecallDone = computed(() => {
  const [from, to] = currentRecallRange.value
  return recallJudged.value.filter(x => x.i >= from && x.i < to).length
})
/** 正在看的这一节写过就清这一节；这一节没写过（已经翻到下一节了）就清整篇，确认框写明是哪个 */
function clearSectionRecall() {
  if (!sectionRecallDone.value) { clearAllRecall(); return }
  const [from, to, title] = currentRecallRange.value
  if (!confirm(title ? `清空「${title}」的默写？` : '清空默写？')) return
  const next = { ...recallDrafts.value }
  for (const k of Object.keys(next)) if (+k >= from && +k < to) delete next[+k]
  recallDrafts.value = next
  flushRecallDrafts()
}
// 橡皮擦：这篇写过就一直在（原来只在当前这一节写过才出现，翻到下一节就不见了）
watch(() => [recallStats.value.done, sectionRecallDone.value, currentRecallRange.value[2]] as const, ([all, sec, title]) => {
  readingRecall.done = all
  readingRecall.label = sec && title ? `清空「${title}」的默写` : '清空整篇的默写'
}, { immediate: true })
readingRecall.clear = () => clearSectionRecall()

/** 重写错的：错的和拼错的清掉，关掉英文接着写 */
function clearWrongRecall() {
  const next = { ...recallDrafts.value }
  for (const x of recallJudged.value) if (x.state !== 'ok') delete next[x.i]
  recallDrafts.value = next
  flushRecallDrafts()
  showEnglish.value = false
  showChinese.value = true
}
function clearAllRecall() {
  if (!confirm('清空整篇的默写？')) return
  recallDrafts.value = {}
  flushRecallDrafts()
}
/**
 * 给 AI 助手的默写结果：中文、自己写的、标准答案、判定都给全，它才能真的批改、讲错因。
 * 只在英文打开（已经核对过）时报，没核对之前不剧透。
 */
const recallReport = computed(() => {
  if (!showEnglish.value || !recallJudged.value.length) return ''
  const st = recallStats.value
  const NAME = { ok: '对', close: '拼写错', wrong: '错' }
  const wrong = recallJudged.value.filter(x => x.state !== 'ok')
  const lines = wrong.slice(0, 40).map(x => `「${x.zh}」我写：${x.typed} ｜ 答案：${x.answer} ｜ ${NAME[x.state]}`)
  return `默写（看中文写英文）：写了 ${st.done}/${st.total} 条，对 ${st.ok}、拼写错 ${st.close}、错 ${st.wrong}` +
    (lines.length ? `。没写对的：\n${lines.join('\n')}${wrong.length > 40 ? `\n……另有 ${wrong.length - 40} 条` : ''}` : '')
})

/**
 * 按新规则补认已导入文章里的词伙（「a / b(中文)」「代替 x：英文」这类以前认不出的），不用重新导入。
 * 只对从带标题层级的 Word 拆出来的（有章内小标题或 tocPath）；书里的一章就整本一起升级（造句会用到别的章的词伙）。
 * 一行变一行，句号不动，划线、笔记、默写草稿不受影响。
 */
const upgradedIds = new Set<string>()
async function upgradeOutlineArticles() {
  const a = article.value
  if (!a || a.exam) return
  const book = a.partOfBook ? readerStore.articles.find(x => x.id === a.partOfBook) : null
  const ids = book?.chapterIds?.length ? book.chapterIds : [a.id]
  for (const id of ids) {
    if (upgradedIds.has(id)) continue
    upgradedIds.add(id)
    const x = readerStore.articles.find(y => y.id === id)
    if (!x || x.exam || !(x.tocPath?.length || x.sentences.some(s => s.head))) continue
    const up = upgradeSentences(x.sentences)
    if (up) await readerStore.saveArticle({ ...x, sentences: up })
  }
  await restructureOutlineArticles(ids)
}

/**
 * 会挪句号的重排（范文中文并回各句、配错的词伙拆开，见 restructureSentences），
 * 挪完把按句号存的东西一起挪：划线、默写、大纲、书签、题库、笔记链接、造句勾的小标题、范文默写草稿。
 * 有音频的文章不动（句子上挂着音频时间轴）。
 */
async function restructureOutlineArticles(ids: string[]) {
  // 打开文章时由 watch 调起：等这一轮初始化完（笔记、默写草稿这些变量在文件后面才声明）
  await nextTick()
  const maps = new Map<string, RowMap>()
  for (const id of ids) {
    const x = readerStore.articles.find(y => y.id === id)
    if (!x || x.exam || x.audioFileName || x.audioUrl || !(x.tocPath?.length || x.sentences.some(s => s.head))) continue
    if (x.sentences.some(s => s.audioStart != null)) continue
    const re = restructureSentences(x.sentences)
    if (!re) continue
    maps.set(id, re.map)
    if (id === recallOwner) flushRecallDrafts()
    const cur = readerStore.articles.find(y => y.id === id)!
    await readerStore.saveArticle({ ...remapArticle(cur, re.sentences, re.map), notes: remapNoteHtml(cur.notes || '', id, re.map, true), ...(cur.chapterNotes ? { chapterNotes: cur.chapterNotes.map(h => remapNoteHtml(h || '', id, re.map, true)) } : {}) })
  }
  if (!maps.size) return
  const a = article.value
  const book = a?.partOfBook ? readerStore.articles.find(x => x.id === a.partOfBook) || null : null
  await remapStoredRefs(ids, maps, book, book?.id || a?.id || '')
}

/**
 * 句号挪过以后（重排、再导入时插了新行），别处按句号存的跟着挪：别的章题库里的词伙位置、书上每章的笔记页、
 * 本机存的造句勾选和范文默写草稿、正文答案的收起状态；正在看的这一篇刷新编辑器里的笔记和默写。
 * 每一章自己身上的（划线、默写、大纲、书签、本章笔记）由调用方用 remapArticle 挪好再存。
 */
async function remapStoredRefs(ids: string[], maps: Map<string, RowMap>, bookIn: Article | null, bookKey: string) {
  if (!maps.size) return
  // 别的章：题库里指向挪过的章的词伙位置
  for (const id of ids) {
    const x = readerStore.articles.find(y => y.id === id)
    if (!x?.makeBank?.length) continue
    let bank = x.makeBank
    for (const [aid, map] of maps) if (aid !== id) bank = remapMakeBankRefs(bank, aid, map)!
    if (bank !== x.makeBank) await readerStore.saveArticle({ ...x, makeBank: bank })
  }
  // 书上的笔记：第 k 页是第 k 章的；带 data-art 的词条按 data-art 认（以前整本一份时并在第 0 页的也挪得到）
  const book = bookIn ? readerStore.articles.find(x => x.id === bookIn.id) || null : null
  if (book?.chapterNotes?.length) {
    const pages = book.chapterNotes.map((h, k) => {
      let html = h || ''
      for (const [aid, map] of maps) html = remapNoteHtml(html, aid, map, book.chapterIds?.[k] === aid)
      return html
    })
    if (pages.some((h, k) => h !== (book.chapterNotes![k] || ''))) await readerStore.saveArticle({ ...book, chapterNotes: pages })
  }
  // 存在本机的：造句勾的小标题、折叠，范文限时默写的草稿，正文答案收起了哪几题
  try {
    const pk = `lb-sm-picks:${bookKey}`
    const picks = JSON.parse(localStorage.getItem(pk) || 'null')
    if (Array.isArray(picks)) localStorage.setItem(pk, JSON.stringify(picks.map((k: string) => [...maps].reduce((v, [aid, m]) => remapKey(v, aid, m), k))))
    localStorage.removeItem(`lb-sm-fold:${bookKey}`)
    for (const [aid, map] of maps) {
      const pre = `lb-writing-draft:${aid}:`
      const keys = Object.keys(localStorage).filter(k => k.startsWith(pre))
      const vals = keys.map(k => [k, localStorage.getItem(k) || ''] as const)
      keys.forEach(k => localStorage.removeItem(k))
      for (const [k, v] of vals) localStorage.setItem(pre + remapIndex(Number(k.slice(pre.length)), map), v)
      const fk = foldKey(aid)
      const fold = JSON.parse(localStorage.getItem(fk) || 'null')
      if (Array.isArray(fold)) localStorage.setItem(fk, JSON.stringify(fold.map((n: number) => remapIndex(n, map))))
    }
  } catch { /* 本机存储读不了不影响正文 */ }
  // 正在看的这一篇：编辑器里的笔记、默写草稿、收起的答案换成挪过的
  recallDrafts.value = { ...(article.value?.recallDrafts || {}) }
  loadFold()
  notesDraft.value = ensureNotesHtml(readNotePage(chapterPage.value))
  if (notesEditorEl.value) notesEditorEl.value.innerHTML = notesDraft.value
}
/** 升级、重排跑完才能动划线（两边都整篇存，同时跑后存的会盖掉先存的） */
let outlineUpgrade: Promise<void> = Promise.resolve()
watch(() => article.value?.id, id => {
  if (!id) return
  outlineUpgrade = upgradeOutlineArticles().catch(e => console.warn('[词伙] 升级失败：', e))
}, { immediate: true })

/** 范文小标题（套模板范文这类）：旁边给「限时默写」入口 */
const essaySet = computed(() => new Set(article.value && !article.value.exam ? essaySections(article.value) : []))
const router = useRouter()
function openWriting(si: number) {
  if (article.value) router.push(`/writing/${article.value.id}/${si}`)
}

/** 正文里的小标题、小标签 */
onBeforeUnmount(flushRecallDrafts)

/* ---------- 正文答案收起：只看题目练（口语资料，一道题一个小标题，答案在下面） ---------- */
/** 每个小标题下面直接跟着的正文，到下一个小标题为止：小标题句号 → [起, 止)。没有正文的（上一层标题）不算 */
const foldBodies = computed(() => {
  const out = new Map<number, [number, number]>()
  const ss = article.value && !article.value.exam ? article.value.sentences : []
  let h = -1
  const close = (end: number) => { if (h >= 0 && end > h + 1) out.set(h, [h + 1, end]) }
  ss.forEach((x, i) => { if (x.head) { close(i); h = i } })
  close(ss.length)
  return out
})
/** 收起了哪几题，按文章记在本机（句号挪了由 remapStoredRefs 跟着挪） */
function foldKey(id: string) { return `lb-answer-fold:${id}` }
const foldedHeads = ref(new Set<number>())
function loadFold() {
  try {
    const v = JSON.parse(localStorage.getItem(foldKey(article.value?.id || '')) || '[]')
    foldedHeads.value = new Set(Array.isArray(v) ? v.filter((n: unknown) => typeof n === 'number') : [])
  } catch { foldedHeads.value = new Set() }
}
function saveFold(next: Set<number>) {
  foldedHeads.value = next
  if (!article.value) return
  try {
    if (next.size) localStorage.setItem(foldKey(article.value.id), JSON.stringify([...next]))
    else localStorage.removeItem(foldKey(article.value.id))
  } catch { /* 存不下不影响阅读 */ }
}
watch(() => article.value?.id, loadFold, { immediate: true })
const hiddenRows = computed(() => {
  const out = new Set<number>()
  for (const h of foldedHeads.value) {
    const r = foldBodies.value.get(h)
    if (r) for (let i = r[0]; i < r[1]; i++) out.add(i)
  }
  return out
})
function toggleFold(h: number) {
  const next = new Set(foldedHeads.value)
  if (next.has(h)) next.delete(h)
  else next.add(h)
  saveFold(next)
}
const allFolded = computed(() => foldBodies.value.size > 0 && [...foldBodies.value.keys()].every(h => foldedHeads.value.has(h)))
function toggleFoldAll() {
  saveFold(allFolded.value ? new Set() : new Set(foldBodies.value.keys()))
}
/** 跳到一句（笔记链接、学习页）：它在收起的答案里就先展开那一题 */
function unfoldAt(i: number) {
  for (const [h, [a, b]] of foldBodies.value) {
    if (i >= a && i < b && foldedHeads.value.has(h)) {
      const next = new Set(foldedHeads.value)
      next.delete(h)
      saveFold(next)
    }
  }
}
/** 英文题目的中文（Agent 补的）：和英文一样的、中文标题本身都不另显示 */
function headZh(s: ArticleSentence): string {
  const zh = (s.zh || '').trim()
  return s.head && zh && zh !== (s.en || '').trim() && /[A-Za-z]{2}/.test(s.en || '') ? zh : ''
}

function secClass(s: ArticleSentence) {
  if (s.head) return ['sec-row', `sec-h${Math.min(s.head, 3)}`]
  if (s.label) return ['sec-row', 'sec-label']
  // 只有中文的说明（题干变体、思路）：紧挨着排成一段，不一行一条分隔线
  if (!s.en?.trim() && s.zh?.trim()) return 'zh-note'
  return ''
}

const viewSubMode = ref<'read' | 'shadow' | 'audioAlign'>('read')
/*
 * 浏览器语音识别（speechRecognition）这条也一起退场了。
 * 跟读不再做识别，唯一用到 speechSupported 的那条提示是在说
 * 「不支持识别就没有自动打分」—— 打分已经没有了，留着是错的信息。
 */

const audioEl = ref<HTMLAudioElement | null>(persistentAudio())
const audioObjectUrl = ref('')
/** 换文章 / 换音频时把地址交给常驻的音频元素；同一个地址不重设（重设会从头放） */
/**
 * 正在放的音频属于哪一篇。放着的时候回文章列表、点开别的文章看，原来的音频不该被换掉：
 * 新文章的音频地址先记在 deferredSrc，等用户在这一篇里点播放（claimAudio）才真的换过来。
 */
let srcOwnerId = ''
let deferredSrc: string | null = null
/** audioObjectUrl 现在是哪一篇的音频地址（换文章时地址是异步读出来的，读到之前还是上一篇的） */
let audioUrlFor = ''
const audioBusyElsewhere = () => {
  const el = audioEl.value
  return !!el && !el.paused && !el.ended && !!srcOwnerId && srcOwnerId !== (article.value?.id || '')
}
watch(audioObjectUrl, u => {
  const el = audioEl.value
  if (!el) return
  if (audioBusyElsewhere()) { deferredSrc = u; return }
  deferredSrc = null
  srcOwnerId = article.value?.id || ''
  if (u) { if (el.getAttribute('src') !== u) el.src = u }
  else if (el.getAttribute('src')) { el.pause(); el.removeAttribute('src'); el.load() }
}, { immediate: true })
/** 在这一篇里要放音频了：别的文章还占着播放器的话，停掉它、换成这一篇的 */
function claimAudio() {
  const el = audioEl.value
  const id = article.value?.id || ''
  if (!el || !id || srcOwnerId === id) return
  if (contTimer) { clearTimeout(contTimer); contTimer = null }
  if (contWatcher) { el.removeEventListener('timeupdate', contWatcher); contWatcher = null }
  continuousOn.value = false
  el.pause()
  const u = deferredSrc ?? (audioUrlFor === id ? audioObjectUrl.value : '')
  deferredSrc = null
  srcOwnerId = id
  playingIdx.value = -1
  // 这一篇的地址还没读出来：先清空，等 loadArticleAudio 读到后由上面的 watch 装进来
  // （原来直接装了上一篇的地址，自动播放一看「就绪了」就放，放的是上一篇的音频，接着地址一换又停了）
  if (u) el.src = u
  else { el.removeAttribute('src'); el.load() }
}
/* 原来写在 <audio> 标签上的事件，改成在常驻元素上挂一次 */
{
  const el = audioEl.value!
  const onPlay = () => { examPlaying.value = true }
  const onStop = () => { examPlaying.value = false }
  const onTime = () => onAudioTimeUpdate()
  el.addEventListener('timeupdate', onTime)
  el.addEventListener('loadedmetadata', onTime)
  el.addEventListener('durationchange', onTime)
  el.addEventListener('play', onPlay)
  el.addEventListener('pause', onStop)
  el.addEventListener('ended', onStop)
  onBeforeUnmount(() => {
    el.removeEventListener('timeupdate', onTime)
    el.removeEventListener('loadedmetadata', onTime)
    el.removeEventListener('durationchange', onTime)
    el.removeEventListener('play', onPlay)
    el.removeEventListener('pause', onStop)
    el.removeEventListener('ended', onStop)
  })
}
const alignCursor = ref(0) // 正在对哪一句的轴
const alignLoading = ref(false)
const alignMessage = ref('')

const continuousOn = ref(false)
let contWatcher: (() => void) | null = null


/**
 * 桌面悬浮球的播放控制落到这里。
 * 主窗口收起时球上那几个键就是调这个 —— 复用页面里已有的逻辑，
 * 不另写一套播放器。
 */
onMounted(() => {
  ;(window as any).__lbMediaHandler = (a: { type: string; value?: number }) => {
    // 正在看别的文章、播放器还属于原来那篇：悬浮球只管原来那篇的播放，不按这一篇的句子跳
    const el0 = audioEl.value
    if (a.type === 'prevArticle' || a.type === 'nextArticle') { void stepPlayingArticle(a.type === 'nextArticle' ? 1 : -1); return }
    // 悬浮球上点标题：跳到正在放的那篇（在看别的文章、或者在别的页面时）
    if (a.type === 'gotoPlaying') {
      const id = srcOwnerId || article.value?.id
      if (id && id !== article.value?.id) openArticle(id)
      return
    }
    // 循环方式：不管眼前看的是哪篇都能改（原来看着别的文章时这一条被下面的分支吞掉，点了没反应）
    if (a.type === 'loop' && typeof (a as any).mode === 'string' &&
        ['none', 'sentence', 'article', 'list', 'shuffle'].includes((a as any).mode)) {
      loopMode.value = (a as any).mode
      return
    }
    if (el0 && srcOwnerId && srcOwnerId !== (article.value?.id || '')) {
      if (a.type === 'toggle') { if (el0.paused) el0.play().catch(() => {}); else el0.pause() }
      else if (a.type === 'prev' || a.type === 'next' || a.type === 'jump') {
        const owner = readerStore.articles.find(x => x.id === srcOwnerId)
        const ss = owner?.sentences || []
        const k = a.type === 'jump' ? (a.value ?? 0) : playingIdx.value + (a.type === 'next' ? 1 : -1)
        const t = ss[k]?.audioStart
        if (t != null) { el0.currentTime = t; playingIdx.value = k }
        else el0.currentTime = Math.max(0, el0.currentTime + (a.type === 'next' ? 5 : -5))
      }
      else if (a.type === 'rate' && typeof a.value === 'number') { shadowRate.value = a.value; el0.playbackRate = a.value }
      else if (a.type === 'seek' && typeof a.value === 'number') el0.currentTime = a.value
      return
    }
    if (a.type === 'toggle') { toggleContinuous(); return }
    if (a.type === 'prevArticle') { void stepPlayingArticle(-1); return }
    if (a.type === 'nextArticle') { void stepPlayingArticle(1); return }
    if (a.type === 'prev') { jumpShadow(playingIdx.value - 1); return }
    if (a.type === 'next') { jumpShadow(playingIdx.value + 1); return }
    if (a.type === 'rate' && typeof a.value === 'number') {
      shadowRate.value = a.value
      if (audioEl.value) audioEl.value.playbackRate = a.value
    }
    if (a.type === 'jump' && typeof a.value === 'number') { jumpShadow(a.value); return }
    if (a.type === 'seek' && typeof a.value === 'number') { seekAudio(a.value); return }
    if (a.type === 'loop' && typeof (a as any).mode === 'string' && loopModes.value.some(m => m.value === (a as any).mode)) {
      loopMode.value = (a as any).mode
    }
  }
  /** 悬浮球操作台要的全部状态：句子列表（滚动显示）、当前句、倍速、循环方式 */
  ;(window as any).__lbNowPlayingDetail = () => {
    // 播放器属于哪篇就显示哪篇（回文章列表、看别的文章时，操作台还是原来那篇）
    const owner = (srcOwnerId && readerStore.articles.find(x => x.id === srcOwnerId)) || article.value
    const ss = owner?.sentences || []
    return {
      title: owner?.title || '',
      lines: ss.map(x => ({ en: x.en, zh: x.zh || '' })),
      idx: playingIdx.value,
      rate: audioEl.value?.playbackRate || shadowRate.value,
      time: audioEl.value?.currentTime || 0,
      dur: audioEl.value && isFinite(audioEl.value.duration) ? audioEl.value.duration : 0,
      // 正在放的那篇所在的书（原来写的是眼前这篇的书：看着《雅思作文》时放剑雅听力，副标题就成了「雅思作文」）
      sub: (owner?.partOfBook && readerStore.articles.find(x => x.id === owner.partOfBook)?.title) || '',
      loop: loopMode.value,
      // 正在放的那篇在书里（歌单）就给全部五种，单篇只给前三种
      loops: [
        { value: 'none', label: '不循环', icon: 'ri-arrow-right-line' },
        { value: 'sentence', label: '单句循环', icon: 'ri-repeat-one-line' },
        { value: 'article', label: '本篇循环', icon: 'ri-repeat-2-line' },
        { value: 'list', label: '整本顺序', icon: 'ri-order-play-line' },
        { value: 'shuffle', label: '整本乱序', icon: 'ri-shuffle-line' }
      ].slice(0, owner?.partOfBook ? 5 : 3)
    }
  }
})
/**
 * Agent 的 cleanupArticle 落到这里：整理一篇（跟列表上的「整理 / 重新整理」按钮同一个函数）。
 * 原来 Agent 只能回一句「要在阅读助手里点重新整理，我这边不能替你跑」。
 * 不 await：整理是长任务，进度照旧在阅读助手里看、随时能停。
 */
onMounted(() => {
  ;(window as any).__lbCleanup = (id: string, force = false): 'started' | 'busy' | 'notfound' => {
    const a = readerStore.articles.find(x => x.id === id)
    if (!a) return 'notfound'
    if (cleaningOneId.value) return 'busy'
    void cleanupOne(a as any, force)
    return 'started'
  }
})
onBeforeUnmount(() => {
  if ((window as any).__lbCleanup) delete (window as any).__lbCleanup
  if ((window as any).__lbMediaHandler) delete (window as any).__lbMediaHandler
  if ((window as any).__lbNowPlayingDetail) delete (window as any).__lbNowPlayingDetail
})

/**
 * 一本书连着听：这一章放完自动打开下一章接着放。
 *
 * 每章是一篇独立文章、各有各的音频，所以"连播"不是拼接音频，
 * 而是切换当前文章再从第一句起播。切章要等音频真的加载好，
 * 不然 currentTime 会被重置。
 */
/**
 * 循环方式，四选一：
 *  none     放完就停
 *  sentence 单句反复（练跟读）
 *  article  这一篇放完从头再来
 *  list     整本书循环：一章接一章，最后一章完了回第一章
 * 一个下拉比三个复选框清楚，也不会出现互相矛盾的组合。
 */
type LoopMode = 'none' | 'sentence' | 'article' | 'list' | 'shuffle'
const loopMode = ref<LoopMode>((localStorage.getItem('lb-loop-mode') as LoopMode) || 'none')

/**
 * 播放源：放原声、放自己的录音、还是原声接着自己的。
 *
 * 只在录过音的文章上出现（播放条里那个下拉）。逐句播放和连续播放都按它走 ——
 * 「只听自己录的」于是就是「播放源选我的录音 + 循环方式选本篇循环」，
 * 不需要另做一个"连听"按钮。
 */
type PlaySource = 'origin' | 'mine' | 'both'
const playSource = ref<PlaySource>((localStorage.getItem('lb-play-source') as PlaySource) || 'origin')
watch(playSource, v => localStorage.setItem('lb-play-source', v))
watch(loopMode, v => localStorage.setItem('lb-loop-mode', v))

/** 兼容原有逻辑：单句循环 / 连章 由 loopMode 推导 */
/**
 * 这篇是不是「读一句英文、紧跟着读一句中文」的双语音频。
 *
 * 判据只看文本：绝大多数句子都配了中文译文，就按双语音频对齐。
 * 对齐用的是英文声学模型，中文那几秒在转写里是空白；不告诉对齐这件事，
 * 它会把中文当成句间停顿从中点劈开（见 forcedAlign 里的说明）。
 */
function looksBilingual(list: { en?: string; zh?: string }[]): boolean {
  const withEn = list.filter(x => String(x.en || '').trim())
  if (withEn.length < 3) return false
  const withZh = withEn.filter(x => String(x.zh || '').trim()).length
  return withZh / withEn.length >= 0.8
}

const shadowLoopOne = computed(() => loopMode.value === 'sentence')
const chainChapters = computed(() => loopMode.value === 'list' || loopMode.value === 'shuffle')
/** 循环方式的几个选项。整本、乱序只有在书里才有 */
const loopModes = computed(() => {
  const all: { value: LoopMode; label: string; icon: string }[] = [
    { value: 'none', label: '不循环', icon: 'ri-arrow-right-line' },
    { value: 'sentence', label: '单句循环', icon: 'ri-repeat-one-line' },
    { value: 'article', label: '本篇循环', icon: 'ri-repeat-2-line' },
    { value: 'list', label: '整本循环', icon: 'ri-order-play-line' },
    { value: 'shuffle', label: '乱序循环', icon: 'ri-shuffle-line' }
  ]
  return bookChapters.value.length > 1 ? all : all.slice(0, 3)
})
/** 乱序：这一轮还没放过的章。放空了再装满，保证一轮里每章各放一次 */
let shuffleBag: string[] = []

/**
 * 自动切章时置位：告诉那个"换文章就重置界面"的 watch 别把跟读模式踢掉。
 *
 * 切章会改变 article.id，而那个 watch 里有 viewSubMode = 'read' ——
 * 一跳章就退出跟读，音频元素跟着卸载，audioEl 变 null，
 * 于是等满 8 秒报「没有可播的音频」，循环就断在这里。
 */
let autoAdvancing = false

async function playNextChapter() {
  const chapters = bookChapters.value
  const here = bookIndex.value
  if (!chapters.length || here < 0) { stopContinuous(); return }
  const loop = chainChapters.value

  /**
   * 往后找下一章能放的。
   * 原来只看紧挨着的下一章，它没有音频（或者还没对轴）就停在那儿 ——
   * 一本书里只要有一章缺音频，「整本循环」就永远过不去。现在缺的跳过，接着找；
   * 整本循环时找到头再从第一章接着找，转满一圈都没有才停。
   */
  let order: number[] = []
  for (let k = 1; k <= chapters.length; k++) {
    const i = here + k
    if (i < chapters.length) order.push(i)
    else if (loop) order.push(i - chapters.length)
  }
  if (loopMode.value === 'shuffle') {
    // 袋子里是这一轮还没放过的；空了（或者书变了）就把除当前这章以外的全装回去
    const ids = new Set(chapters.map(c => c.id))
    shuffleBag = shuffleBag.filter(id => ids.has(id) && id !== chapters[here].id)
    if (!shuffleBag.length) shuffleBag = chapters.filter((_, i) => i !== here).map(c => c.id)
    const pool = shuffleBag.slice()
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
    order = pool.map(id => chapters.findIndex(c => c.id === id)).filter(i => i >= 0)
  }
  const playable = (c: Article) => !!(c.audioUrl || c.audioFileName) && c.sentences.some(x => x.audioStart != null)
  const skipped: string[] = []

  for (const i of order) {
    const next = chapters[i]
    shuffleBag = shuffleBag.filter(id => id !== next.id)
    if (!playable(next)) { skipped.push(next.title); continue }
    subMessage.value = loopMode.value === 'shuffle' ? `乱序：《${next.title}》` : i <= here ? `整本循环，回到《${next.title}》` : `接着放：《${next.title}》`

    autoAdvancing = true
    openArticle(next.id)
    // 切章后强制留在跟读界面
    await nextTick()
    viewSubMode.value = 'shadow'

    // 等这一章的音频就位再起播，最多等 12 秒（换章要重新读一次音频文件）
    for (let k = 0; k < 60; k++) {
      await new Promise(r => setTimeout(r, 200))
      // 等的时候用户自己点了暂停、或者换到别的文章去了：不再往下接
      if (article.value?.id !== next.id) { autoAdvancing = false; return }
      const el = audioEl.value
      if (el && el.readyState >= 2) {
        autoAdvancing = false
        continuousOn.value = true
        playFrom(0)
        return
      }
    }
    autoAdvancing = false
    // 记着有音频却读不出来（文件没了）：也跳过，接着找下一章
    skipped.push(next.title)
  }

  subMessage.value = skipped.length
    ? `后面没有能放的了，${skipped.length} 章没有音频或没对轴`
    : '这本书已经放完了'
  stopContinuous()
}

/** 跳到指定句并从那里继续连读 */
/**
 * 跟读开关。
 * 开着：点句子 = 放一遍原声 → 停 → 自动开录音。
 * 关着：点句子就是普通播放，一路放下去，不停也不录。
 */
/**
 * 两个独立开关。
 *
 *   都不开 —— 就是个播客播放器，句子下面什么都没有
 *   跟读   —— 出现录音按钮；点播放变成「一句原声 + 一段留白」，留白里自动录音
 *   复述   —— 出现输入框，自己把这句写出来
 *
 * 两个可以同时开。之前把录音、输入框、语音转文字混在一个「跟读」开关里，
 * 结果不想录音的人也被塞了一堆东西，而转文字质量又撑不起来。
 */
const shadowDrill = ref(localStorage.getItem('lb-shadow-drill') === '1')
watch(shadowDrill, v => localStorage.setItem('lb-shadow-drill', v ? '1' : '0'))

const reciteMode = ref(localStorage.getItem('lb-recite-mode') === '1')
watch(reciteMode, v => localStorage.setItem('lb-recite-mode', v ? '1' : '0'))

/**
 * 点句子。
 *
 * 跟读开关打开时：放完这一句就停下并自动开录音 ——
 * 原声和录音同时开的话，你得等它读完才能开口，
 * 「它读完我接着读」这个效果根本做不出来。
 * 关掉跟读时就是普通播放，一路放下去，不停不录。
 */
/** 点一句跟读：拖选完松手那一下也是 click，不能当成「从这句放」 */
function onShadowRowClick(i: number) {
  if (window.getSelection()?.toString().trim()) return
  jumpShadow(i)
}
function jumpShadow(i: number) {
  const list = article.value?.sentences || []
  const target = Math.max(0, Math.min(list.length - 1, i))
  /**
   * 已经在放这一句就什么都不做。
   *
   * 原来每点一下都重新起一遍：点两下就是两条 timeupdate 监听、两个定时器，
   * 各自到点又各自 playFrom，听感就是同一句被反复重放、越点越乱。
   */
  if (continuousOn.value && playingIdx.value === target) return
  continuousOn.value = true
  if (shadowDrill.value) playThenRecord(target)
  else playFrom(target)
}

/**
 * 跟读一句：先放原声，放完停下，自动开录音。
 *
 * 时间上限用「这句时长 + 10 秒」兜底：万一没检测到静音也不会一直录着。
 * 用户没出声的话，静音检测会在 1.6 秒后把它收掉。
 */
async function playThenRecord(idx: number) {
  claimAudio()
  const a = article.value
  const sent = a?.sentences[idx]
  const el = audioEl.value
  if (!a || !sent) return

  // 先把可能在录的收掉，避免原声被录进去
  if (recordingIdx.value !== null) await stopRecording(recordingIdx.value, '')

  playingIdx.value = idx
  scrollShadowIntoView(idx)

  if (el && sent.audioStart != null && sent.audioEnd != null) {
    await new Promise<void>(resolve => {
      const done = () => {
        if (el.currentTime >= (sent.audioEnd as number)) {
          el.removeEventListener('timeupdate', done)
          el.pause()
          resolve()
        }
      }
      el.playbackRate = shadowRate.value
      el.volume = shadowVolume.value
      el.currentTime = Math.max(0, (sent.audioStart as number) - 0.1)
      el.addEventListener('timeupdate', done)
      el.play().catch(() => { el.removeEventListener('timeupdate', done); resolve() })
      setTimeout(() => { el.removeEventListener('timeupdate', done); el.pause(); resolve() },
        ((sent.audioEnd as number) - (sent.audioStart as number)) * 1000 / shadowRate.value + 1200)
    })
  }

  // 原声停了再开录音，两边不重叠
  await new Promise(r => setTimeout(r, 200))
  await toggleRecord(idx, sent.en)

  // 兜底上限：这句时长 + 10 秒
  const cap = sent.audioEnd != null && sent.audioStart != null
    ? (sent.audioEnd - sent.audioStart) * 1000 + 10_000
    : 15_000
  setTimeout(() => { if (recordingIdx.value === idx) void stopRecording(idx, sent.en) }, cap)
}
const playingIdx = ref(-1)
/** 听力对照里连着放：正在放的那句滚到原文栏中间（精听有自己的滚动） */
watch(playingIdx, i => {
  if (i < 0 || viewSubMode.value !== 'read' || !isListeningExam.value || !continuousOn.value) return
  const el = document.getElementById(`sent-${i}`)
  if (el) scrollInBox(el, el.closest('.exam-wrap > .content') as HTMLElement | null)
})
/** 播放速度。跟音量一样，改了立刻作用到正在播的音频，并记住 */
const shadowRate = ref(Number(localStorage.getItem('lb-shadow-rate')) || 1)
watch(shadowRate, r => {
  if (audioEl.value) audioEl.value.playbackRate = r
  localStorage.setItem('lb-shadow-rate', String(r))
})

/** 对轴面板里的试听速度。手动标时间点时常要放慢才听得清。 */
const alignRate = ref(1)
watch(alignRate, r => {
  if (audioEl.value) audioEl.value.playbackRate = r
})
/**
 * 句间停顿，按句子时长的比例。
 * 0 = 不停（连续播放）；1.0 ≈ 留出和这句一样长的时间跟读；1.2 稍宽裕。
 * 之前是固定 1 秒 / 2 秒，语速慢的人根本跟不上。
 */
const shadowGapRatio = ref(Number(localStorage.getItem('lb-shadow-gap')) || 0)

/**
 * 面板位置。默认贴在底部居中，用户拖过之后记住坐标。
 * 文章长的时候面板固定在底部会压住正文，能挪开更实用。
 */
const barPos = ref<{ x: number; y: number } | null>(
  (() => {
    try {
      const v = readJson('lb-shadow-bar-pos', null as any)
      if (typeof v?.x === 'number' && typeof v?.y === 'number') return v
    } catch { /* 没存过就用默认位置 */ }
    return null
  })()
)

const shadowBarStyle = computed(() => {
  if (!barPos.value) {
    return {
      left: 'calc(var(--lb-nav-w, 178px) + 50%)',
      transform: 'translateX(-50%)',
      bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)'
    }
  }
  return { left: barPos.value.x + 'px', top: barPos.value.y + 'px', bottom: 'auto', transform: 'none' }
})

function onBarDragStart(e: PointerEvent) {
  const panel = (e.currentTarget as HTMLElement).parentElement
  if (!panel) return
  const r = panel.getBoundingClientRect()
  const offX = e.clientX - r.left
  const offY = e.clientY - r.top

  const move = (ev: PointerEvent) => {
    barPos.value = {
      x: Math.max(8, Math.min(window.innerWidth - r.width - 8, ev.clientX - offX)),
      y: Math.max(8, Math.min(window.innerHeight - r.height - 8, ev.clientY - offY))
    }
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    if (barPos.value) localStorage.setItem('lb-shadow-bar-pos', JSON.stringify(barPos.value))
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

/** 当前这条拉条在调什么 */
const sliderTarget = ref<'volume' | 'rate' | 'gap'>(
  (localStorage.getItem('lb-slider-target') as any) || 'volume'
)
watch(sliderTarget, v => localStorage.setItem('lb-slider-target', v))

/** 拉条的范围和显示文字，按当前选的项来 */
const sliderCfg = computed(() => {
  if (sliderTarget.value === 'rate') {
    return { min: 0.5, max: 1.5, step: 0.05, value: shadowRate.value, text: shadowRate.value.toFixed(2) + '×' }
  }
  if (sliderTarget.value === 'gap') {
    return {
      min: 0, max: 1.2, step: 0.1, value: shadowGapRatio.value,
      text: shadowGapRatio.value === 0 ? '不停' : shadowGapRatio.value.toFixed(1) + '×'
    }
  }
  return { min: 0, max: 1, step: 0.05, value: shadowVolume.value, text: Math.round(shadowVolume.value * 100) + '%' }
})

function onSliderInput(v: number) {
  if (sliderTarget.value === 'rate') shadowRate.value = v
  else if (sliderTarget.value === 'gap') shadowGapRatio.value = v
  else shadowVolume.value = v
}

/** 播放音量。改了立刻作用到正在播的音频上 */
const shadowVolume = ref(Number(localStorage.getItem('lb-shadow-vol') ?? '1'))
watch(shadowVolume, v => {
  if (audioEl.value) audioEl.value.volume = v
  localStorage.setItem('lb-shadow-vol', String(v))
})
watch(shadowGapRatio, v => localStorage.setItem('lb-shadow-gap', String(v)))
let contTimer: ReturnType<typeof setTimeout> | null = null
const shadowRows = new Map<number, HTMLElement>()
function setShadowRowRef(el: any, i: number) {
  if (el) shadowRows.set(i, el as HTMLElement)
  else shadowRows.delete(i)
}

/** 停止：回到未播放状态（切文章、出错时用） */
function stopContinuous() {
  continuousOn.value = false
  playingIdx.value = -1
  if (contTimer) { clearTimeout(contTimer); contTimer = null }
  if (audioEl.value && contWatcher) {
    audioEl.value.removeEventListener('timeupdate', contWatcher)
    contWatcher = null
  }
  if (audioEl.value) audioEl.value.pause()
}

function toggleContinuous() {
  if (continuousOn.value && srcOwnerId === (article.value?.id || '')) { pausePlayback(); return }
  claimAudio()

  /**
   * 从暂停的地方接着播，不要回到句首。
   *
   * 之前暂停时把 playingIdx 清成了 -1，再点播放 from 就变成 0 —— 整篇从头重放。
   * 而且 playFrom 会 seek 到句首，就算下标对也会跳回这句开头。
   * 所以只要音频还停在中途，就直接 play()，一个 seek 都不做。
   */
  const el = audioEl.value
  continuousOn.value = true
  if (el && el.currentTime > 0.05 && !el.ended) {
    el.playbackRate = shadowRate.value
    attachWatcher(playingIdx.value >= 0 ? playingIdx.value : 0)
    el.play().catch(() => stopContinuous())
    return
  }
  playFrom(playingIdx.value >= 0 ? playingIdx.value : 0)
}

/** 暂停：保留当前位置和句号，跟「停止」区分开 */
function pausePlayback() {
  continuousOn.value = false
  if (contTimer) { clearTimeout(contTimer); contTimer = null }
  audioEl.value?.pause()
}

/**
 * 播放。
 *
 * 默认**不切句**：从当前句一路放下去，高亮跟着时间走。
 * 之前每到句尾都 pause 一下再续播，而对轴总有误差，听感就是"一段一段"的 ——
 * 那种停顿只有练跟读时才需要，所以只在开了「单句循环」或设了「句间停顿」时才停。
 */
/**
 * 挂上进度监听。播放和「暂停后继续」共用，所以单独抽出来 ——
 * 之前继续播放那条路没有监听，高亮会停在原地不动。
 *
 * @param idx 当前在第几句
 */
/**
 * 跟读流程里正在录的是第几句。
 * -1 表示这次录音是用户自己点的，不是跟读流程带出来的 —— 那种情况录完就停，不往下走。
 */
let drillIdx = -1

/**
 * 这一篇放完了，按循环方式决定下一步。
 *
 * 连续播放（不在句尾停）时，进度监视只管更新高亮，从来不去看「是不是放到头了」——
 * 音频放完就静静地停在那里，本篇循环、整本循环都不会触发。
 * 「放完」原来只有跟读那条路（一句一句往下数，数到头）才会发现。
 */
let finishing = false
function finishArticle() {
  if (finishing) return
  finishing = true
  setTimeout(() => { finishing = false }, 800)
  const el = audioEl.value
  if (el && contWatcher) { el.removeEventListener('timeupdate', contWatcher); contWatcher = null }
  if (loopMode.value === 'article') { playFrom(0); return }
  // 一篇放完接下一篇（歌单）。正在看的就是在放的这篇：原来那套（会进跟读、接着连播）；
  // 正在看别的文章：按正在放的那篇所在的书走
  if (chainChapters.value) {
    if (srcOwnerId && srcOwnerId !== (article.value?.id || '')) void stepPlayingArticle(1)
    else void playNextChapter()
    return
  }
  stopContinuous()
}

function attachWatcher(idx: number) {
  const el = audioEl.value
  if (!el) return
  const arts = article.value?.sentences || []
  const s = arts[idx]

  if (contTimer) { clearTimeout(contTimer); contTimer = null }
  if (contWatcher) { el.removeEventListener('timeupdate', contWatcher); contWatcher = null }

  // 只有练跟读的两个开关才需要在句尾停
  /**
   * 跟读开着就一定要在句尾停。
   *
   * 原来只看 shadowGapRatio > 0，而它默认是 0 —— 于是跟读开关打开了，
   * 句子放完还是直接冲下一句，停顿拉条怎么调都没反应。
   */
  const pauseAtEnd = shadowDrill.value || shadowLoopOne.value || shadowGapRatio.value > 0
  let lastEnd = 0
  for (const x of arts) if (x.audioEnd != null && x.audioEnd > lastEnd) lastEnd = x.audioEnd
  // timeupdate 在结束那一刻不一定再来一次，ended 兜底
  if (!pauseAtEnd) el.addEventListener('ended', () => { if (continuousOn.value) finishArticle() }, { once: true })

  contWatcher = () => {
    if (!continuousOn.value) return
    const t = el.currentTime

    if (!pauseAtEnd) {
      // 放到头了：音频自己结束，或者已经过了最后一句的结尾
      // 不循环时让音频自己放到结束（最后一句后面可能还有片尾），循环时过了最后一句就接下一轮
      if (el.ended || (loopMode.value !== 'none' && lastEnd > 0 && t >= lastEnd + 0.4)) { finishArticle(); return }
      // 连续播放：只更新高亮，一个字都不碰播放
      let cur = -1
      for (let k = 0; k < arts.length; k++) {
        const a = arts[k].audioStart
        const b = arts[k].audioEnd
        if (a == null || b == null) continue
        if (t >= a && t < b) { cur = k; break }
      }
        if (cur >= 0 && cur !== playingIdx.value) {
        playingIdx.value = cur
        if (srcOwnerId === (article.value?.id || '')) scrollShadowIntoView(cur)
        // 把当前句子报给桌面悬浮球的控制台
        const g = window as any
        g.__lbNowTitle = article.value?.title || ''
        g.__lbNowLine = arts[cur]?.zh || arts[cur]?.en || ''
        g.__lbNextLine = arts[cur + 1]?.zh || arts[cur + 1]?.en || ''
      }
      return
    }

    // 跟读：真的播过这句才算读完，留 0.15 秒余量防边界抖动
    const endAt = (s?.audioEnd ?? 0) + 0.15
    if (t < endAt) return
    el.pause()
    if (contWatcher) { el.removeEventListener('timeupdate', contWatcher); contWatcher = null }

    /**
     * 留白时长 = 这句时长 × 「句间停顿」拉条的比例。
     * 拉满约等于再给你一句话的时间，够跟读一遍；拉到最左就是不停。
     */
    const dur = ((s?.audioEnd ?? 0) - (s?.audioStart ?? 0)) / shadowRate.value
    const gapMs = dur * shadowGapRatio.value * 1000

    /**
     * 跟读开着：留白期间自动开录音。
     *
     * 关键是 drillIdx —— 说完之后静音检测会把录音停掉，
     * 但"停录音"和"进下一句"是两回事：原来只停不走，
     * 用户还得手动再点一次，而再点又会重放原声，就卡在那儿了。
     * 记下这一句在跟读流程里，stopRecording 收尾时自己往下走。
     */
    if (shadowDrill.value) {
      drillIdx = idx
      void toggleRecord(idx, s?.en || '')

      /**
       * 什么时候进下一句：**等你说完**，不是等一个固定时长。
       *
       * 说完由静音检测判定（stopRecording 里会自动往下走）。
       * 这里的定时器只是兜底 —— 万一环境太吵一直判不出静音，
       * 也不能无限录下去。上限给得宽松：这句本身的时长 ×(1+停顿比例) 再加 4 秒，
       * 停顿拉条在这里的作用是「最多再多给你几成时间」。
       */
      const cap = dur * 1000 * (1 + shadowGapRatio.value) + 4000
      contTimer = setTimeout(() => {
        if (recordingIdx.value === idx) void stopRecording(idx, s?.en || '')
      }, cap)
      return
    }

    contTimer = setTimeout(() => {
      if (!continuousOn.value) return
      playFrom(shadowLoopOne.value ? idx : idx + 1)
    }, gapMs)
  }
  el.addEventListener('timeupdate', contWatcher)
}

/**
 * 从第 i 句开始播。
 *
 * 默认**不切句**：一路放下去，高亮跟着时间走。之前每到句尾都 pause 再续播，
 * 而对轴总有误差，听感就是"一段一段"的 —— 那种停顿只有练跟读才需要。
 */
function playFrom(i: number) {
  claimAudio()
  const arts = article.value?.sentences || []
  let idx = i
  while (idx < arts.length && arts[idx].audioStart == null) idx++
  if (idx >= arts.length || !audioEl.value) {
    if (idx >= arts.length && i > 0) { finishArticle(); return }
    stopContinuous()
    return
  }

  const s = arts[idx]
  playingIdx.value = idx
  scrollShadowIntoView(idx)

  const el = audioEl.value
  el.playbackRate = shadowRate.value
  el.volume = shadowVolume.value
  // 往前留 0.12 秒：seek 有精度误差，不留提前量第一个音容易被削掉
  el.currentTime = Math.max(0, (s.audioStart as number) - 0.12)
  el.play().catch(() => stopContinuous())

  attachWatcher(idx)
}

function scrollShadowIntoView(i: number) {
  const el = shadowRows.get(i)
  if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

/*
 * 切界面不停播放：阅读模式、回文章列表、看别的文章，原来在放的接着放，悬浮球照样能控制。
 * 进跟读：播放器换成这一篇的；原来正在放着，就接着放这一篇（从头）。
 * 进对轴：要拿当前播放位置打点，播放器换成这一篇的，但不自动放。
 */
/** 从听力的「原文」切进精听：换上这一篇的录音，但不自动开放 */
let shadowNoAutoplay = false
watch(viewSubMode, m => {
  if (m === 'audioAlign') { claimAudio(); return }
  // 进跟读就放这一篇（别的文章在放就换过来；这一篇已经在放就不动）
  if (m === 'shadow' && shadowNoAutoplay) { shadowNoAutoplay = false; claimAudio(); return }
  if (m === 'shadow' && !autoAdvancing) {
    const el = audioEl.value
    const mineAndPlaying = srcOwnerId === (article.value?.id || '') && el && !el.paused && !el.ended
    if (!mineAndPlaying) {
      const at = shadowResumeAt()
      claimAudio()
      void autoplayWhenReady(article.value?.id || '', at)
    }
  }
})

/*
 * 精听从哪一句接着放（2026-12-02）：原来每次从题目切到原文精听都从第一句重来。
 * 现在：录音已经是这一篇的、放到过某处（题目页的录音条也算）→ 从那个时间所在的句子接着放；
 * 否则从这一篇上次精听停下的那句；都没有才从头。
 */
const shadowResume = new Map<string, number>()
watch(playingIdx, i => { const id = article.value?.id; if (id && i >= 0) shadowResume.set(id, i) })
function shadowResumeAt(): number {
  const a = article.value
  if (!a) return 0
  const el = audioEl.value
  if (el && srcOwnerId === a.id && el.currentTime > 0.5) {
    let at = -1
    a.sentences.forEach((s, i) => { if (s.audioStart != null && s.audioStart <= el.currentTime + 0.05) at = i })
    if (at >= 0) return at
  }
  return shadowResume.get(a.id) ?? 0
}

/** 等这一篇的音频就位就从头放（最多等 12 秒）；等的时候换走了就算了 */
async function autoplayWhenReady(id: string, from = 0) {
  if (!id) return
  for (let k = 0; k < 60; k++) {
    await new Promise(r => setTimeout(r, 200))
    if (article.value?.id !== id) return
    const el = audioEl.value
    if (el && audioUrlFor === id && audioObjectUrl.value && el.getAttribute('src') === audioObjectUrl.value && el.readyState >= 2) {
      continuousOn.value = true
      playFrom(from)
      return
    }
  }
}
/**
 * 页面真的被卸载时（keep-alive 没生效、或者内存不够被丢掉），正在放的音频不停：
 * 把 <audio> 元素交给全局的「后台播放」接着放（元素从页面上拿掉之后照样能播，只要有人引用着它）。
 * App.vue 那边负责后台时的播放 / 暂停 / 倍速 / 拖动，回到阅读页一放页面里的音频，后台那份就自动停。
 */
onBeforeUnmount(() => {
  const el = audioEl.value
  if (el && !el.paused && !el.ended) {
    if (contTimer) { clearTimeout(contTimer); contTimer = null }
    if (contWatcher) { el.removeEventListener('timeupdate', contWatcher); contWatcher = null }
    ;(window as any).__lbBgAudio = { el, title: article.value?.title || '' }
    persistentAudio()                    // 确保还挂在页面上（拿掉就会停）
    return
  }
  stopContinuous()
})

/**
 * 取当前文章的音频文件（给需要 File 的地方用，比如上传去 MFA 对齐）。
 * 优先后端那份，其次才是历史遗留的 IndexedDB / 句柄。
 */
async function currentAudioFile(): Promise<File | null> {
  const a = article.value
  if (!a) return null
  if (a.audioUrl) {
    try {
      const res = await fetch(a.audioUrl)
      if (res.ok) {
        const blob = await res.blob()
        return new File([blob], a.audioFileName || 'audio.wav', { type: blob.type })
      }
    } catch { /* 取不到就往下走老路径 */ }
  }
  return await getArticleAudioFile(a.id)
}

/**
 * 关联的音频还在、但这次打开需要重新授权。
 * 只有这一种情况才显示「重新授权」按钮：文件根本没关联时不该出现。
 */
const audioNeedsPermission = ref(false)

async function loadArticleAudio(interactive = false) {
  const a = article.value
  if (!a) return
  alignMessage.value = ''
  audioNeedsPermission.value = false

  // 后端那份：直接用地址，不需要任何授权
  if (a.audioUrl) {
    if (audioObjectUrl.value.startsWith('blob:')) URL.revokeObjectURL(audioObjectUrl.value)
    audioUrlFor = a.id
    audioObjectUrl.value = a.audioUrl
    return
  }

  /**
   * 没有 audioUrl 的都是老数据（IndexedDB blob 或文件句柄）。
   * 读到之后**顺手搬到后端**并写回 audioUrl —— 一次性的，
   * 搬完这篇以后就走上面那条路，不用再管授权、也不怕源文件被删。
   * 句柄那种读不到就只能等用户点一次「重新授权」，那一下有手势才能要到权限。
   */
  const r = await getArticleAudio(a.id, interactive)
  if (audioObjectUrl.value.startsWith('blob:')) URL.revokeObjectURL(audioObjectUrl.value)

  if (r.kind === 'ok') {
    const url = await uploadArticleAudio(r.file, a.audioFileName || r.file.name)
    if (url) {
      await readerStore.saveArticle({ ...a, audioUrl: url })
      await clearArticleAudio(a.id)   // 后端已经有了，本地这份不用再占地方
      audioUrlFor = a.id
      audioObjectUrl.value = url
      return
    }
    audioUrlFor = a.id
    audioObjectUrl.value = URL.createObjectURL(r.file)
    return
  }

  audioObjectUrl.value = ''
  audioNeedsPermission.value = r.kind === 'need-permission'
}

/**
 * 用户点按钮触发 —— 带着手势去要权限，这时 requestPermission 才允许调用。
 * 要到之后立刻把文件内容转存进库里，这样只需要授权这最后一次。
 */
/**
 * 老数据里存的是文件句柄，要读它得先要权限，而**要权限必须有用户手势**。
 *
 * 不为这件事单独做一个按钮：那是个只会用到一次的东西，用完就成了界面上的垃圾。
 * 改成搭车 —— 用户点开「音频 / 视频」这个面板本身就是一次点击，
 * 在这个时机去要权限是合法的。要到之后立刻搬进 resources/media/，
 * 从此这篇再也不走句柄那条路，也就不会再触发第二次。
 */
watch(viewSubMode, async m => {
  if (m !== 'audioAlign') return
  if (!audioNeedsPermission.value) return
  await loadArticleAudio(true)
})

const videoBusy = ref(false)
const videoProgress = ref('')
const subMessage = ref('')

async function onPickVideo(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  await handleVideoFile(f)
}

/**
 * 从视频里抽音轨。
 *
 * 原来是把整个视频 POST 给本地服务、调 ffmpeg —— 而绝大多数人机器上没有
 * ffmpeg，一点就是「本机没装 ffmpeg」，等于这功能不存在。现在改成浏览器
 * 自己解码（decodeAudioData + OfflineAudioContext 重采样到 16kHz 单声道），
 * 不依赖任何外部程序，视频也不用上传。
 */
async function handleVideoFile(f: File | null | undefined) {
  if (!f || !article.value) return
  if (!/^video\//.test(f.type) && !/\.(mp4|webm|mkv|mov|m4v|avi)$/i.test(f.name)) {
    alignMessage.value = '这不像是视频文件'
    return
  }

  videoBusy.value = true
  alignMessage.value = ''
  try {
    /**
     * 先看看视频里有没有内嵌字幕轨 —— 有的话直接拿来对轴，比跑模型准得多，
     * 而且几秒钟就好。抽完音轨视频就丢了，所以必须在那之前取。
     */
    let embedded: { start: number; end: number; text: string }[] = []
    try {
      videoProgress.value = '找字幕轨…'
      const { extractEmbeddedSubtitles } = await import('@/shared/core/videoSubtitles')
      const tracks = await extractEmbeddedSubtitles(f, m => { videoProgress.value = m })
      // 有多条轨时优先英文
      const pick = tracks.find(t => /^en/i.test(t.language)) || tracks[0]
      if (pick?.cues.length) embedded = pick.cues
    } catch {
      /* 取不到就算了，后面还有别的对轴办法 */
    }

    const { extractAudioFromVideo } = await import('@/shared/core/videoAudio')
    const r = await extractAudioFromVideo(f, (stage, ratio) => {
      videoProgress.value = `${stage} ${Math.round(ratio * 100)}%`
    })
    // 抽出来的音轨也走后端，跟「选择音频」同一个去处
    await storeArticleAudio(article.value.id, r.blob, r.fileName)
    await loadArticleAudio()
    alignCursor.value = 0
    const mb = r.blob.size / 1048576
    let extra = ''
    if (embedded.length && article.value) {
      // 拿内嵌字幕直接对轴，不用再跑模型
      const timedWords: { word: string; start: number; end: number }[] = []
      for (const c of embedded) {
        const ws = (c.text.match(/[A-Za-z0-9']+/g) || [])
        if (!ws.length) continue
        const span = Math.max(0.001, (c.end - c.start) / ws.length)
        ws.forEach((w, k) => {
          timedWords.push({ word: w, start: c.start + k * span, end: c.start + (k + 1) * span })
        })
      }
      const { alignSentencesToTranscript, matchRate } = await import('@/shared/core/forcedAlign')
      // 不朗读的行（试题里的 Part 1、题组标题）不参与对轴，其余照常
      const { timings, rate } = alignSkipping(
        alignSentencesToTranscript, matchRate, article.value.sentences, timedWords, undefined
      )
      if (rate > 0.2) {
        const sentences = article.value.sentences.map((sent, i) => {
          const t = timings[i]
          return t ? { ...sent, audioStart: t.start, audioEnd: t.end, audioZhStart: t.zhStart } : sent
        })
        await readerStore.saveArticle({ ...article.value, sentences })
        extra = `，并用视频自带的 ${embedded.length} 条字幕自动对好了轴（命中率 ${(rate * 100).toFixed(0)}%）`
      }
    }

    subMessage.value =
      `已抽出音轨 ${Math.round(r.seconds / 60)} 分钟 / ${mb.toFixed(1)}MB，原视频没有保存` + extra +
      (mb > 150 ? '。这份偏大，浏览器存储吃紧的话建议先把长视频切段再导入。' : '')
  } catch (err) {
    alignMessage.value = '抽取失败：' + (err instanceof Error ? err.message : String(err))
  } finally {
    videoBusy.value = false
    videoProgress.value = ''
  }
}

/** 拖放到面板上 */
const dropActive = ref(false)

function onMediaDragOver(e: DragEvent) {
  e.preventDefault()
  dropActive.value = true
}

function onMediaDragLeave() {
  dropActive.value = false
}

async function onMediaDrop(e: DragEvent) {
  e.preventDefault()
  dropActive.value = false
  const f = e.dataTransfer?.files?.[0]
  if (!f || !article.value) return
  if (/^video\//.test(f.type) || /\.(mp4|webm|mkv|mov|m4v|avi)$/i.test(f.name)) {
    await handleVideoFile(f)
    return
  }
  if (/^audio\//.test(f.type) || /\.(mp3|m4a|wav|ogg|aac)$/i.test(f.name)) {
    const where = await storeArticleAudio(article.value.id, f, f.name)
    await loadArticleAudio()
    alignCursor.value = 0
    subMessage.value = where === 'project' ? `已存入项目「${f.name}」` : `后端没响应，「${f.name}」仅存在本浏览器`
    return
  }
  if (/\.(srt|vtt|txt)$/i.test(f.name)) {
    await applySubtitleFile(f)
    return
  }
  alignMessage.value = '拖进来的不是音频、视频或字幕文件'
}

async function onPickSubtitle(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  await applySubtitleFile(f)
}

/** 字幕对轴。选文件和拖放两条路都走这里。 */
async function applySubtitleFile(f: File | null | undefined) {
  if (!f || !article.value) return
  subMessage.value = ''
  try {
    const cues = parseSubtitles(await f.text())
    if (!cues.length) { subMessage.value = '没解析出字幕条目，确认是 .srt / .vtt 格式'; return }

    // 跟转写走同一套词级对齐：字幕断句和文章断句往往不一致
    // （一条字幕可能横跨两句，或者一句被切成三条），按条顺序凑必然错位。
    const timedWords: { word: string; start: number; end: number }[] = []
    for (const c of cues) {
      const ws = (c.text.match(/[A-Za-z0-9']+/g) || [])
      if (!ws.length) continue
      const span = Math.max(0.001, (c.end - c.start) / ws.length)
      ws.forEach((w, k) => {
        timedWords.push({ word: w, start: c.start + k * span, end: c.start + (k + 1) * span })
      })
    }
    const { alignSentencesToTranscript, matchRate } = await import('@/shared/core/forcedAlign')
    // 不朗读的行（试题里的 Part 1、题组标题）不参与对轴，其余照常
    const { timings, rate } = alignSkipping(
      alignSentencesToTranscript, matchRate, article.value.sentences, timedWords, undefined
    )
    if (rate < 0.15) {
      subMessage.value = `解析到 ${cues.length} 条字幕，但只对上 ${(rate * 100).toFixed(0)}% 的词，确认字幕和文章是同一篇`
      return
    }
    const sentences = article.value.sentences.map((sent, i) => {
      const t = timings[i]
      return t ? { ...sent, audioStart: t.start, audioEnd: t.end, audioZhStart: t.zhStart } : sent
    })
    await readerStore.saveArticle({ ...article.value, sentences })
    subMessage.value = `已对轴 ${sentences.length} 句，词级命中率 ${(rate * 100).toFixed(0)}%`
  } catch (err) {
    subMessage.value = '读取失败：' + (err instanceof Error ? err.message : String(err))
  }
}

const w2vBusy = ref(false)

/**
 * 当前这篇的对轴状态。
 *
 * w2vBusy / w2vProgress 是全局 ref —— 任何一篇在跑，所有文章的对轴面板
 * 都会显示「识别第 10/17 段」。进度是属于某一篇的，得按文章 id 取。
 */
const myAlignJob = computed(() => (article.value ? alignJobs[article.value.id] : undefined))
const myAligning = computed(() => !!myAlignJob.value?.running || w2vBusy.value)
const myAlignText = computed(() => myAlignJob.value?.msg || w2vProgress.value || '处理中…')
const w2vProgress = ref('')

/**
 * 在 Worker 里跑识别，返回带时间的词。
 *
 * 计算全在另一个线程，主线程只收进度 —— 所以对轴期间可以随便切页面，
 * 任务照跑。之前放在主线程，切到设置页就卡死、请求超时报"后端未连接"。
 */
/**
 * 起对轴任务。不 await —— 任务挂在模块级的 alignJob 上，
 * 页面切走再回来照样能看到进度，结果由 watch 接住。
 */
/**
 * 对轴任务池的进度。
 *
 * 现在可以同时跑几篇，所以不能再用一份全局状态 ——
 * 每篇的进度各归各的，页面上只显示"当前打开的这一篇"的。
 */
watch(
  () => Object.values(alignJobs).map(j => `${j.articleId}|${j.running}|${j.msg}|${j.ratio}`).join(','),
  () => {
    const mine = article.value ? alignJobs[article.value.id] : undefined
    if (mine?.running) {
      aligningId.value = mine.articleId
      alignProgress.value = { msg: mine.msg, ratio: mine.ratio }
      subMessage.value = mine.msg
    } else {
      aligningId.value = ''
      alignProgress.value = null
      w2vBusy.value = false
      asrBusy.value = false
    }
  }
)

/** 任何一篇报错都要说出来，标明是哪一篇 */
watch(
  () => Object.values(alignJobs).map(j => j.articleId + '|' + j.error).join(','),
  () => {
    for (const j of Object.values(alignJobs)) {
      if (!j.error) continue
      subMessage.value = `《${j.title}》对齐失败：${j.error}`
      j.error = ''
    }
  }
)

/** 任何一篇跑完，就把它的词级结果对到它自己的句子上 */
watch(
  () => Object.values(alignJobs).map(j => j.articleId + '|' + (j.result ? j.result.length : 0)).join(','),
  async () => {
    for (const job of Object.values(alignJobs)) {
      const words = job.result
      if (!words?.length) continue
      job.result = null

      // 六级整套听力：对完轴按 Section 拆
      if (job.articleId.startsWith('cetsplit:')) { await finishCetSplit(job.articleId, words); continue }

      const target = readerStore.articles.find(x => x.id === job.articleId)
      if (!target) continue

      const { alignSentencesToTranscript, matchRate } = await import('@/shared/core/forcedAlign')
      // 把音频真实时长一并传进去，末尾那段没识别出词的部分才不会被截掉
      const dur = audioEl.value?.duration
      // 不朗读的行（试题里的 Part 1、题组标题）不参与对轴，其余照常
      const { timings, rate } = alignSkipping(
        alignSentencesToTranscript, matchRate, target.sentences, words, Number.isFinite(dur) ? dur : undefined
      )
      const sentences = target.sentences.map((sent, i) => {
        const t = timings[i]
        return t ? { ...sent, audioStart: t.start, audioEnd: t.end, audioZhStart: t.zhStart } : sent
      })
      await readerStore.saveArticle({ ...target, sentences })

      const done = rate > 0.35
        ? `《${target.title}》对齐完成：识别 ${words.length} 个词，命中率 ${(rate * 100).toFixed(0)}%`
        : `《${target.title}》只对上 ${(rate * 100).toFixed(0)}% 的词——音频和文章可能不是同一篇`
      subMessage.value = done

      /**
       * 对完轴直接进跟读界面 —— 但只在"这篇正开着"的时候。
       * 后台跑的其他文章不该把当前界面抢走。
       */
      if (rate > 0.35 && article.value?.id === target.id) {
        viewSubMode.value = 'shadow'
      }
    }
  }
)

/* ------------------------------------------------------------------ */
/* 六级整套听力音频拆到 Section A / B / C（2026-12-02）                   */
/* 下载来的六级听力是一整个音频（三十来分钟），题目和原文却按 Section 分三章。 */
/* 导进来先把 A + B + C 的原文连起来跟整个音频对一次轴，再按每节第一句、    */
/* 最后一句的时间剪成三段，各挂到自己那一章，句子时间也跟着平移。          */
/* 每节开头的考试说明（Section B Directions…）算进那一节。                 */
/* ------------------------------------------------------------------ */
const cetSplitting = ref('')
const isCetListening = computed(() => cetGroup(article.value?.title || '')?.kind === 'listening')
const cetSplitCtx = new Map<string, { key: string; set: string; name: string; file: File; url: string; ids: string[]; duration: number }>()

function cetListenChapters(key: string): Article[] {
  return readerStore.articles
    .filter(a => !a.isBook && cetGroup(a.title)?.key === key && cetGroup(a.title)?.kind === 'listening')
    .sort((a, b) => cetGroup(a.title)!.no - cetGroup(b.title)!.no)
}

async function onCetFullAudio(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const g = cetGroup(article.value?.title || '')
  if (file && g) await splitCetAudio(g.key, file, file.name)
}

/**
 * 一套六级的整段听力音频 → 对轴 → 拆到 Section A / B / C。
 * url 给了就是已经存在后端的那个文件（整段被挂在某一节上的老情况），不用再传一次。
 * 这一套各节正在跑的对轴（拿整段音频去对一节的原文，对出来也是错的）先停掉。
 */
async function splitCetAudio(key: string, file: Blob, name: string, url = ''): Promise<boolean> {
  const chs = cetListenChapters(key)
  const set = cetGroup(cetChapterTitle(key, '写作'))!.set
  if (!chs.length || chs.some(c => !c.sentences.some(x => x.en.trim() && !x.noAlign))) { toast(`${set}：缺听力原文`, 'error'); return false }
  if (cetSplitting.value) { toast('上一套还在处理', 'error'); return false }
  const jobId = `cetsplit:${key}`
  try {
    const { startAlignJob, cancelAlignJob, alignJobs } = await import('@/shared/core/alignJob')
    if (alignJobs[jobId]?.running) { toast(`${set} 已在拆分`, 'error'); return false }
    for (const c of chs) if (alignJobs[c.id]?.running) cancelAlignJob(c.id)
    cetSplitting.value = '上传…'
    if (!url) url = (await uploadArticleAudio(file, name)) || ''
    if (!url) { toast('后端未连接', 'error'); return false }
    cetSplitting.value = '解码…'
    const { decodeTo16k } = await import('@/shared/core/w2v2Aligner')
    const pcm = await decodeTo16k(file, m => { cetSplitting.value = m })
    /*
     * 先按答题停顿数题切开（几秒钟的事），切完每一节单独对轴；
     * 数不出来（停顿太短、音频不是标准的整套）才退回下面「整段对轴再拆」（2026-12-02）。
     */
    const counts = chs.map(c => (c.exam?.groups || []).reduce((n, g) => n + (g.to - g.from + 1), 0))
    const { findCetCuts } = await import('@/shared/core/cetAudioSplit')
    const cuts = counts.every(n => n > 0) ? findCetCuts(pcm, counts) : null
    if (cuts) {
      cetSplitting.value = '切开…'
      const duration = pcm.length / 16000
      const srcName = url.split('/api/media/file/')[1] || ''
      for (const [k, c] of chs.entries()) {
        const start = cuts[k]
        const end = k + 1 < cuts.length ? cuts[k + 1] : duration
        const segUrl = await cutSegment(srcName, pcm, start, end)
        if (!segUrl) { toast(`${set}：保存 Section 音频失败`, 'error'); return false }
        const cur = readerStore.articles.find(a => a.id === c.id) || c
        const label = cetGroup(cur.title)?.label || String(k + 1)
        // 原来的句子时间是拿整段音频对的，作废；切好的这一段马上单独对轴
        const sentences = cur.sentences.map(({ audioStart, audioEnd, audioZhStart, ...rest }) => rest)
        await readerStore.saveArticle({ ...cur, audioUrl: segUrl, audioFileName: `${set} Section ${label}.${segUrl.split('.').pop()}`, sentences })
        startAlignJob(c.id, pcm.slice(Math.floor(start * 16000), Math.floor(end * 16000)), cur.title)
      }
      toast(`${set} 已拆成 ${chs.map(c => cetGroup(c.title)?.label).join(' / ')}，各节对轴中`, 'ok')
      if (article.value && chs.some(c => c.id === article.value!.id)) { audioUrlFor = ''; void loadArticleAudio(false) }
      return true
    }
    const asFile = file instanceof File ? file : new File([file], name)
    cetSplitCtx.set(jobId, { key, set, name, file: asFile, url, ids: chs.map(c => c.id), duration: pcm.length / 16000 })
    if (!startAlignJob(jobId, pcm, `${set} 听力整套`)) { cetSplitCtx.delete(jobId); return false }
    toast(`${set}：按停顿分不出各节，整段对轴后再拆，进度在右下角`, 'ok')
    return true
  } catch (err) {
    cetSplitCtx.delete(jobId)
    toast('整套音频失败：' + (err instanceof Error ? err.message : String(err)), 'error')
    return false
  } finally {
    cetSplitting.value = ''
  }
}

/**
 * 整段音频挂在了某一节上（批量导入音频按文件名配到了 Section A）、别的节没有：这一套要拆。
 * 判断：这一套的听力有的节有音频、有的没有，或者几节挂的是同一个文件。
 */
function cetNeedsSplit(key: string): Article | null {
  const chs = cetListenChapters(key)
  if (chs.length < 2) return null
  const withAudio = chs.filter(c => c.audioUrl)
  if (!withAudio.length) return null
  const same = new Set(withAudio.map(c => c.audioUrl)).size === 1
  return withAudio.length < chs.length || (same && withAudio.length > 1) ? withAudio[0] : null
}
const cetSplitHere = computed(() => {
  const g = cetGroup(article.value?.title || '')
  return g?.kind === 'listening' && !!article.value?.audioUrl && cetNeedsSplit(g.key)?.id === article.value?.id
})

/** 录音条上「拆到 A/B/C」：这一套用挂着的那个文件拆；别的套也是这样的，问一句一起拆（排队） */
async function splitCetHere() {
  const g = cetGroup(article.value?.title || '')
  if (!g) return
  const keys = [...new Set(readerStore.articles.filter(a => !a.isBook && cetGroup(a.title)?.kind === 'listening').map(a => cetGroup(a.title)!.key))]
  const others = keys.filter(k => k !== g.key && cetNeedsSplit(k))
  const todo = [g.key]
  if (others.length && await askConfirm(`还有 ${others.length} 套也是整段音频挂在一节上`, '一起拆？会排队依次对轴', '一起拆')) todo.push(...others)
  for (const k of todo) {
    const host = cetNeedsSplit(k)
    if (!host?.audioUrl) continue
    try {
      const res = await fetch(host.audioUrl)
      if (!res.ok) { toast(`${cetGroup(host.title)?.set}：音频取不到`, 'error'); continue }
      const blob = await res.blob()
      const ext = host.audioUrl.split('.').pop() || 'mp3'
      await splitCetAudio(k, blob, `full.${ext}`, host.audioUrl)
    } catch (err) {
      toast('拆分失败：' + (err instanceof Error ? err.message : String(err)), 'error')
    }
  }
}

/**
 * 剪一段另存：后端有 ffmpeg 原样剪（不重新编码），没有就用 16 kHz 单声道 PCM 在浏览器里剪成 wav。
 * 返回新文件的地址，失败返回 ''
 */
async function cutSegment(srcName: string, pcm16: Float32Array | null, start: number, end: number): Promise<string> {
  try {
    const res = await fetch('/api/media/cut', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: srcName, start, end }) })
    if (res.ok) return (await res.json()).url || ''
  } catch { /* 走浏览器 */ }
  if (!pcm16) return ''
  return (await uploadArticleAudio(pcmToWav(pcm16.subarray(Math.floor(start * 16000), Math.floor(end * 16000))), 'section.wav')) || ''
}

/** 16 kHz 单声道 PCM → wav（浏览器里剪的时候用，后端没有 ffmpeg） */
function pcmToWav(pcm: Float32Array, rate = 16000): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2)
  const v = new DataView(buf)
  const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) }
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true)
  return new Blob([buf], { type: 'audio/wav' })
}

async function finishCetSplit(jobId: string, words: any[]) {
  const ctx = cetSplitCtx.get(jobId)
  cetSplitCtx.delete(jobId)
  cetSplitting.value = ''
  if (!ctx) return
  const chs = ctx.ids.map(id => readerStore.articles.find(a => a.id === id)).filter(Boolean) as Article[]
  const all = chs.flatMap(c => c.sentences)
  const { alignSentencesToTranscript, matchRate } = await import('@/shared/core/forcedAlign')
  const { timings, rate } = alignSkipping(alignSentencesToTranscript, matchRate, all, words, ctx.duration)
  let off = 0
  const parts = chs.map(c => { const t = timings.slice(off, off + c.sentences.length); off += c.sentences.length; return { c, t } })
  const first = (t: any[]) => t.find(Boolean)?.start as number | undefined
  const last = (t: any[]) => [...t].reverse().find(Boolean)?.end as number | undefined
  if (rate < 0.35 || parts.some(p => first(p.t) == null || last(p.t) == null)) {
    toast(`${ctx.set}：原文和音频对不上（命中 ${(rate * 100).toFixed(0)}%）`, 'error')
    return
  }
  // 切点：上一节最后一句结束后 0.8 秒；下一节的考试说明归下一节
  const starts = parts.map((p, k) => (k === 0 ? 0 : Math.min(first(p.t)!, last(parts[k - 1].t)! + 0.8)))
  const ends = parts.map((_, k) => (k < parts.length - 1 ? starts[k + 1] : ctx.duration))
  const srcName = ctx.url.split('/api/media/file/')[1] || ''
  let pcm16: Float32Array | null = null
  for (const [k, p] of parts.entries()) {
    const start = starts[k]
    const end = ends[k]
    let url = await cutSegment(srcName, null, start, end)
    if (!url) {
      if (!pcm16) { const { decodeTo16k } = await import('@/shared/core/w2v2Aligner'); pcm16 = await decodeTo16k(ctx.file) }
      url = await cutSegment('', pcm16, start, end)
    }
    if (!url) { toast(`${ctx.set}：保存 Section 音频失败`, 'error'); return }
    const cur = readerStore.articles.find(a => a.id === p.c.id) || p.c
    const sentences = cur.sentences.map((s, i) => {
      const t = p.t[i]
      return t ? { ...s, audioStart: Math.max(0, t.start - start), audioEnd: Math.max(0, t.end - start), audioZhStart: t.zhStart != null ? t.zhStart - start : undefined } : s
    })
    const label = cetGroup(cur.title)?.label || String(k + 1)
    await readerStore.saveArticle({ ...cur, audioUrl: url, audioFileName: `${ctx.set} Section ${label}.${url.split('.').pop()}`, sentences })
  }
  toast(`${ctx.set} 听力已拆成 ${parts.map(p => cetGroup(p.c.title)?.label).join(' / ')} · 命中 ${(rate * 100).toFixed(0)}%`, 'ok')
  // 打开着的那一章换上新音频
  if (article.value && ctx.ids.includes(article.value.id)) { audioUrlFor = ''; void loadArticleAudio(false) }
}

async function startAlign(a: Article, pcm: Float32Array) {
  const { startAlignJob } = await import('@/shared/core/alignJob')
  if (!startAlignJob(a.id, pcm, a.title)) {
    // 现在只有"这一篇自己已经在跑/在排队"才会被拒，别的文章不影响
    subMessage.value = `《${a.title}》已经在对轴了`
    return false
  }
  const { runningCount, queuedCount } = await import('@/shared/core/alignJob')
  subMessage.value = queuedCount()
    ? `已加入队列：正在跑 ${runningCount()} 个，前面还排着 ${queuedCount()} 个`
    : '开始对轴，可以去看别的文章，进度在右下角'
  return true
}

/** 对轴进度：文章列表那一行画一条进度条，跟整理的进度条用不同颜色区分 */
const alignProgress = ref<{ msg: string; ratio: number } | null>(null)
/** 正在对轴的文章 id */
const aligningId = ref('')

/**
 * 声学强制对齐：本机跑 wav2vec2 CTC，拿逐帧概率和文本做 Viterbi 对齐。
 * 这是真正的 forced alignment（torchaudio 教程那套），不是按长度估的。
 * 模型地址可在设置里配；没配就提示，不静默失败。
 */
async function doForcedAlign() {
  const a = article.value
  if (!a) return
  // 新关联的音频存在后端（audioUrl），旧的 getArticleAudioFile 只查 IndexedDB，永远取不到
  const file = await currentAudioFile()
  if (!file) { subMessage.value = '未关联音频'; return }

  w2vBusy.value = true
  aligningId.value = a.id
  alignProgress.value = { msg: '准备…', ratio: 0 }
  subMessage.value = ''
  try {
    const { decodeTo16k } = await import('@/shared/core/w2v2Aligner')
    const pcm = await decodeTo16k(file, (m, r) => {
      w2vProgress.value = m
      alignProgress.value = { msg: m, ratio: r ?? 0 }
    })

    await startAlign(a, pcm)
  } catch (e) {
    subMessage.value = '强制对齐失败：' + (e instanceof Error ? e.message : String(e))
  } finally {
    w2vBusy.value = false
    w2vProgress.value = ''
    aligningId.value = ''
    alignProgress.value = null
  }
}

const autoAligning = ref(false)

/**
 * 一键自动对轴：按每句的音节数把音频时长分下去。
 * 不需要字幕，也不用手动点几百次「标记开始」。
 */
async function doAutoAlign() {
  const a = article.value
  if (!a || !audioEl.value) return
  const dur = audioEl.value.duration
  if (!dur || !isFinite(dur)) {
    alignMessage.value = '音频还没加载好，等它读出时长再试'
    return
  }
  autoAligning.value = true
  subMessage.value = ''
  try {
    const { autoAlign, looksReasonable } = await import('@/shared/core/autoAlign')
    const r = autoAlign(a.sentences, dur)
    if (!r.timings.length) {
      subMessage.value = '这篇没有可用的英文句子，对不了'
      return
    }
    const sentences = a.sentences.map((sent, i) => {
      const t = r.timings[i]
      return t ? { ...sent, audioStart: t.start, audioEnd: t.end, audioZhStart: t.zhStart } : sent
    })
    await readerStore.saveArticle({ ...a, sentences })
    alignCursor.value = 0
    subMessage.value =
      `已对轴 ${r.timings.length} 句（按音节数分配，语速 ${r.syllablesPerSecond.toFixed(1)} 音节/秒）。` +
      (looksReasonable(r.syllablesPerSecond)
        ? '个别句子偏差可以在下面手动微调。'
        : '语速看着不太对，确认这段音频和这篇文章是同一篇。')
  } catch (e) {
    subMessage.value = '自动对轴失败：' + (e instanceof Error ? e.message : String(e))
  } finally {
    autoAligning.value = false
  }
}

const asrBusy = ref(false)

/**
 * 语音识别对轴。
 *
 * 优先在浏览器里做：wav2vec2-base-960h 本身就是 CTC 语音识别模型，跟「强制对齐」
 * 用的是同一份模型、同一份缓存，第一次下过之后不再下载。所以这条**不需要装
 * whisper、也不需要启动后端**。
 * 只有浏览器这条走不通（模型下不到）时，才退回本机 whisper。
 */
async function doTranscribe() {
  const a = article.value
  if (!a) return
  asrBusy.value = true
  aligningId.value = a.id
  alignProgress.value = { msg: '准备…', ratio: 0 }
  subMessage.value = ''
  try {
    const file = await currentAudioFile()
    if (!file) throw new Error('未关联音频')

    const { decodeTo16k } = await import('@/shared/core/w2v2Aligner')
    const pcm = await decodeTo16k(file, (m, r) => { alignProgress.value = { msg: m, ratio: r ?? 0 } })

    await startAlign(a, pcm)
  } catch (e) {
    subMessage.value = '识别对轴失败：' + (e instanceof Error ? e.message : String(e))
  } finally {
    asrBusy.value = false
    aligningId.value = ''
    alignProgress.value = null
  }
}

async function doPickAudio() {
  if (!article.value) return
  if (!audioPickerSupported()) {
    alignMessage.value = '当前浏览器不支持选文件关联（需要 Chrome / Edge），试试换个浏览器'
    return
  }
  alignLoading.value = true
  try {
    /**
     * 选完直接把文件交给后端存下来，文章上只留一个 audioUrl。
     *
     * 原来存的是文件句柄 —— 指向你磁盘上那个文件，权限活不过重启、
     * 原文件一删就废。现在文件进了 data/media/，跟文章数据放在一起，
     * 源文件删掉也照样能播，也不用再授权。
     */
    const picked = await pickArticleAudioFile()
    if (picked) {
      const where = await storeArticleAudio(article.value.id, picked, picked.name)
      if (where === 'browser') alignMessage.value = '后端没响应，音频仅存在本浏览器'
      await loadArticleAudio()
      alignCursor.value = 0
    }
  } catch (e) {
    if (e instanceof Error && e.name !== 'AbortError') alignMessage.value = `关联失败：${e.message}`
  } finally {
    alignLoading.value = false
  }
}

async function doClearAudio() {
  if (!article.value) return
  await clearArticleAudio(article.value.id)
  await readerStore.saveArticle({ ...article.value, audioFileName: undefined, audioUrl: undefined, sentences: article.value.sentences.map(s => ({ ...s, audioStart: undefined, audioEnd: undefined })) })
  if (audioObjectUrl.value) URL.revokeObjectURL(audioObjectUrl.value)
  audioObjectUrl.value = ''
}

async function markSentenceStart(i: number) {
  if (!article.value || !audioEl.value) return
  const t = audioEl.value.currentTime
  const sentences = article.value.sentences.map((s, idx) => {
    if (idx === i) return { ...s, audioStart: t }
    if (idx === i - 1) return { ...s, audioEnd: t }
    return s
  })
  await readerStore.saveArticle({ ...article.value, sentences })
  alignCursor.value = Math.min(i + 1, article.value.sentences.length - 1)
}

async function markLastSentenceEnd() {
  if (!article.value || !audioEl.value) return
  const lastIdx = article.value.sentences.length - 1
  const sentences = article.value.sentences.map((s, idx) => (idx === lastIdx ? { ...s, audioEnd: audioEl.value!.duration } : s))
  await readerStore.saveArticle({ ...article.value, sentences })
}

function jumpAudioTo(t: number | undefined) {
  if (audioEl.value && t != null) {
    audioEl.value.currentTime = t
    safePlay(audioEl.value)
  }
}

const alignedCount = computed(() => article.value?.sentences.filter(s => s.audioStart != null).length || 0)

/**
 * play() 被紧接着的 pause() 打断时浏览器会抛 AbortError。
 * 这个 Promise 没人接就变成「未捕获的 Promise」弹到界面上，
 * 而且后续播放看起来像是坏掉了。切句、拖进度时非常容易触发，统一吞掉。
 */
function safePlay(el: HTMLMediaElement | null | undefined) {
  el?.play?.().catch(err => {
    if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') console.warn('播放失败：', err)
  })
}

/* 进度条：跟着原声的时间走，能拖到一句话中间 */
const audioTime = ref(0)
const audioDuration = ref(0)
/* ---------- 听力题目页的录音条 ---------- */
const examPlaying = ref(false)
function fmtClock(t: number) {
  const n = Math.max(0, Math.floor(t || 0))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}
/** 做题时整段连续放：不走逐句播放那套（那套放完一句会停） */
function toggleExamAudio() {
  claimAudio()
  const el = audioEl.value
  if (!el) return
  if (shadowStopTimer) { clearTimeout(shadowStopTimer); shadowStopTimer = null }
  if (el.paused) { el.playbackRate = shadowRate.value; el.play().catch(() => {}) }
  else el.pause()
}
function nudgeExamAudio(d: number) {
  const el = audioEl.value
  if (el) seekAudio(Math.max(0, Math.min((el.duration || 0), el.currentTime + d)))
}
function setExamRate(r: number) {
  shadowRate.value = r
  if (audioEl.value) audioEl.value.playbackRate = r
}

function onAudioTimeUpdate() {
  const el = audioEl.value
  if (!el) return
  audioTime.value = el.currentTime
  if (el.duration && isFinite(el.duration)) audioDuration.value = el.duration
}
function seekAudio(t: number) {
  const el = audioEl.value
  if (!el) return
  // 拖进度就别让「这一句放完自动停」的定时器把它掐了
  if (shadowStopTimer) { clearTimeout(shadowStopTimer); shadowStopTimer = null }
  el.currentTime = t
  audioTime.value = t
  safePlay(el)
}

let shadowStopTimer: ReturnType<typeof setTimeout> | null = null
function playSentenceSmart(i: number) {
  const s = article.value?.sentences[i]
  // 选了「我的录音」或「原声 → 我的」就交给 playBoth/playMine，它们已经处理好了顺序
  if (hasRec.value[i]) {
    if (playSource.value === 'mine') { void playMine(i); return }
    if (playSource.value === 'both') { void playBoth(i); return }
  }
  if (s?.audioStart != null && s.audioEnd != null && audioEl.value) {
    if (shadowStopTimer) clearTimeout(shadowStopTimer)
    audioEl.value.currentTime = s.audioStart
    safePlay(audioEl.value)
    const dur = Math.max(0, (s.audioEnd - s.audioStart) * 1000)
    shadowStopTimer = setTimeout(() => audioEl.value?.pause(), dur)
  } else {
    playSentence(s?.en || '')
  }
}

watch(() => article.value?.id, () => {
  alignCursor.value = 0
  loadArticleAudio()
}, { immediate: true })

const reciteDrafts = ref<string[]>([])
const legacyReciteDraft = ref('')
const showOriginal = ref(false)

function syncReciteDrafts(a: Article | null) {
  const n = a?.sentences.length || 0
  const saved = a?.reciteDrafts || []
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push(saved[i] || '')
  reciteDrafts.value = out
  legacyReciteDraft.value = (a?.reciteDraft || '').trim()
}

function saveReciteDrafts() {
  if (!article.value) return
  readerStore.saveArticle({ ...article.value, reciteDrafts: [...reciteDrafts.value] })
}

const reciteFilledCount = computed(() => reciteDrafts.value.filter(t => t.trim()).length)
const reciteJoined = computed(() => reciteDrafts.value.map(t => t.trim()).filter(Boolean).join(' '))

const reciteRecordingIdx = ref<number | null>(null)
/*
 * 这里原本还有 reciteRecognizer / reciteBaseText / reciteScoring /
 * reciteFeedback / shadowRecordingIdx 五个，都是打分那条链路的零件。
 * 链路拆掉之后它们只剩「声明」和「换文章时重置」两处引用，
 * 没有任何地方读它们的值。留着会让人以为打分还在，一起删掉。
 */
/**
 * 跟读打分整条链路已经拆掉了。
 *
 * 原来这里存 { text, score }：本机 wav2vec2 盲听几秒短录音转出文字，
 * 再跟原文比对算一个分。转写质量撑不起来（"SAMER ON MOUN'S ALL AT ONCE" 这种），
 * 算出来的分自然也是胡来的 —— 六千多分那次就是这么来的。
 * 转写去掉之后这个 ref 再没人写过，doneCount 恒为 0、
 * 「复盘跟读」按钮永远不出现、askShadowReview 永远进不去，全是死代码。
 *
 * 现在改成不打分：只给能客观量出来的东西 —— 原声这句多长、我读了多久、
 * 快了还是慢了，以及原声接着自己的连着听。见下面的「录音对比」。
 */

/** 实时听到的文字，显示在句子下面 */
const liveText = ref('')


/* ---------- 逐句录音 ---------- */

const recSupported = ref(false)
const recordingIdx = ref<number | null>(null)
const micLevel = ref(0)
/** 哪些句子已经有录音 */
const hasRec = ref<Record<number, boolean>>({})
const recCount = computed(() => Object.values(hasRec.value).filter(Boolean).length)


let recHandle: import('@/shared/core/voiceRecorder').RecordingHandle | null = null
let levelTimer: ReturnType<typeof setInterval> | null = null
/** 已经录了几秒，显示在按钮旁边，让人知道它确实在录 */
/**
 * 中间高两边低的包络。
 * 各条等权的话看着是柱状图；乘上这个包络才像一段声波。
 */
const waveShape = [0.45, 0.65, 0.85, 1, 1, 1, 0.85, 0.65, 0.45]

const recSeconds = ref(0)
let secTimer: ReturnType<typeof setInterval> | null = null
/** 识别到的最终文本，停止时用来打分 */
let heardText = ''
/** 声波竖条的实时高度 */
/**
 * 声波竖条。9 根就够 —— 16 根挤在 30px 高的行里每根只有 3px，
 * 区分不出高低，反而像一团噪点。
 */
const micBands = ref<number[]>(new Array(9).fill(0))

/** 每条录音多长（秒），显示在播放键左边 */
const recLen = ref<Record<number, number>>({})
/** 哪几句的文本框是展开的 */
const reciteOpen = ref<Record<number, boolean>>({})

/** 输入框跟着内容长高，不要一上来就占两行 */
function fitBox(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 120) + 'px'
}

function autoGrow(e: Event) {
  fitBox(e.target as HTMLTextAreaElement)
}

/**
 * 展开时重新量一次高度。
 *
 * autoGrow 只在 @input 时跑，而识别结果是程序填进去的、不触发 input；
 * 更麻烦的是 el.style.height 是写在元素上的内联样式，
 * Vue 在 v-for 里复用 DOM —— 上一句撑高的高度会原样留给下一句，
 * 于是一个只有一行字的框顶着三行的高度杵在那儿。
 */
async function fitReciteBox(i: number) {
  await nextTick()
  const row = shadowRows.get(i)
  fitBox(row?.querySelector('.recite-inline') as HTMLTextAreaElement | null)
}

/*
 * 复述行底下原本印着一句 `原文：xxx`，后来改成「看原文」按钮 —— 两版都是多余的：
 * 想看原文，用顶上那个中/英切换开关就行，不需要在每句底下再来一套。
 */
function toggleRecite(i: number) {
  const open = !reciteOpen.value[i]
  reciteOpen.value = { ...reciteOpen.value, [i]: open }
  if (open) void fitReciteBox(i)
}

onMounted(async () => {
  const { recordingSupported } = await import('@/shared/core/voiceRecorder')
  recSupported.value = recordingSupported()
})

/** 换文章时重新统计哪些句子录过 */
watch(() => article.value?.id, async () => {
  hasRec.value = {}
  /**
   * recLen 也要清。
   *
   * 它记的是「第 i 句录了几秒」，按下标存 —— 换一篇文章，下标含义就变了，
   * 不清的话上一篇第 3 句的时长会挂到这一篇第 3 句上。
   * 原来只清 hasRec，这个残留一直在，只是以前只用来显示一个小小的
   * 「2.3s」不容易察觉；录音对比表把它摆成一列之后就会明显读错。
   */
  recLen.value = {}
  const a = article.value
  if (!a) return
  const { recordedIndexes } = await import('@/shared/core/voiceRecorder')
  const list = await recordedIndexes(a.id, a.sentences.length)
  const map: Record<number, boolean> = {}
  for (const i of list) map[i] = true
  hasRec.value = map
})

/**
 * 跟读 = 录音 + 识别，一个动作做完。
 *
 * 之前拆成两个按钮各做一半：「开始跟读」只识别不录音，小麦克风只录音不打分，
 * 所以点跟读时既看不到音量波动，也留不下录音。现在合成一个：
 * 按下同时开录音和识别，再按一次停止，两边结果一起落地。
 *
 * @param idx 第几句
 * @param original 这句的原文，用来打分
 */
async function toggleRecord(idx: number, original = '') {
  const a = article.value
  if (!a) return

  // 正在录这一句 → 停下，存录音 + 出评分
  if (recordingIdx.value === idx) {
    await stopRecording(idx, original)
    return
  }

  // 正在录别的句子 → 先把那句收干净，避免两段录音重叠
  if (recordingIdx.value !== null) await stopRecording(recordingIdx.value, '')

  try {
    const { startRecording } = await import('@/shared/core/voiceRecorder')
    recHandle = await startRecording()
    recordingIdx.value = idx
    recSeconds.value = 0
    liveText.value = ''
    heardText = ''

    /**
     * 每 60ms 取一次：音量、各频段高度、以及安静了多久。
     * 说完话安静 1.6 秒就自动收 —— 参照通用做法（自由录音一般设 2.5 秒，
     * 跟读一句话的停顿短得多）。用户手动点停止当然也行。
     */
    levelTimer = setInterval(() => {
      if (!recHandle) return
      micLevel.value = recHandle.level()
      /**
       * 竖条做平滑：涨得快、落得慢。
       *
       * 直接把每帧的原始值贴上去，条子会高频抖动，看着毛躁。
       * 涨的时候跟手（取新值），落的时候按 0.72 衰减 ——
       * 这是音量表的常规做法，视觉上跟得住声音又不刺眼。
       */
      const raw = recHandle.bands(9)
      micBands.value = micBands.value.map((prev, k) => {
        const next = raw[k] ?? 0
        return next > prev ? next : prev * 0.72
      })
      if (recHandle.silentFor() > 1600) void stopRecording(idx, original)
    }, 100)
    secTimer = setInterval(() => { recSeconds.value++ }, 1000)

    /**
     * 录音期间**不**开浏览器语音识别。
     *
     * MediaRecorder 和 SpeechRecognition 抢同一个麦克风：识别把流拿走之后，
     * 我这边的 AnalyserNode 读到的就是一条直线 —— 既判不出"说完了"，
     * 也拿不到文字。这两个毛病其实是同一个原因。
     *
     * 改成录完之后用本机 wav2vec2 转写（跟音频对轴同一份模型，不额外下载），
     * 麦克风全程只有录音在用。代价是没有实时字幕，换来的是这两件事真的能用。
     */
  } catch (e) {
    recordingIdx.value = null
    subMessage.value = '打不开麦克风：' + (e instanceof Error ? e.message : String(e))
  }
}

/** 收尾：停录音、停识别、存起来、算分 */
async function stopRecording(idx: number, original: string) {
  const a = article.value
  const h = recHandle
  recHandle = null
  recordingIdx.value = null
  if (levelTimer) { clearInterval(levelTimer); levelTimer = null }
  if (secTimer) { clearInterval(secTimer); secTimer = null }
  micLevel.value = 0
  micBands.value = new Array(9).fill(0)

  /**
   * 收尾：存录音 → 本机转写 → 填文本框 → 打分。
   *
   * 转写用的是跟音频对轴同一份 wav2vec2，在录音停下之后才跑，
   * 全程只有一个东西用麦克风，不存在抢流的问题。
   */
  liveText.value = ''
  if (!h || !a) return

  const secs = recSeconds.value
  const blob = await h.stop()
  if (!blob.size) return

  const { saveRecording } = await import('@/shared/core/voiceRecorder')
  await saveRecording(a.id, idx, blob)          // 同一句再录就是覆盖
  hasRec.value = { ...hasRec.value, [idx]: true }
  recLen.value = { ...recLen.value, [idx]: secs }
  reciteOpen.value = { ...reciteOpen.value, [idx]: true }

  /**
   * 先跳下一句，转写放到后台继续。
   *
   * 原来这段在转写之后 —— 转写要跑好几秒模型，于是读完一句得干等，
   * 等模型出结果才跳，跟读的节奏全断在这儿。
   * 录音已经存好了，跳走不影响稍后把文字填回这一句。
   */
  if (drillIdx === idx) {
    drillIdx = -1
    if (contTimer) { clearTimeout(contTimer); contTimer = null }
    if (continuousOn.value) {
      // 留半拍再放下一句，紧接着放会显得急
      contTimer = setTimeout(() => {
        if (continuousOn.value) playFrom(shadowLoopOne.value ? idx : idx + 1)
      }, 300)
    }
  }

  /**
   * 不再做语音转文字。
   *
   * 试过两条路都不成：wav2vec2 是为强制对齐选的（已知原文只对时间轴），
   * 盲听几秒短录音出来的是 "SAMER ON MOUN'S ALL AT ONCE" 这种；
   * 换 Whisper 要从 CDN 下 75MB 模型，加载慢、还不一定下得来。
   *
   * 跟读要的本来就不是转文字 —— 是「听原声、自己读、回放对比」。
   * 录音留下来能回放就够了；想核对文字，复述模式的输入框自己写更准。
   */

}

/**
 * 原声 → 我的，连着放。
 *
 * 成熟的影子跟读工具都有这个（SpeechShadowing 叫 Play Both Audio）：
 * 分两次点，中间隔几秒，细微的语调差别就听不出来了；连着放才听得出。
 */
const abIdx = ref<number | null>(null)

async function playBoth(idx: number) {
  claimAudio()
  const a = article.value
  if (!a) return
  if (abIdx.value === idx) { abIdx.value = null; return }
  abIdx.value = idx

  const sent = a.sentences[idx]
  const el = audioEl.value

  // 先放原声这一句
  if (el && sent?.audioStart != null && sent.audioEnd != null) {
    await new Promise<void>(resolve => {
      const stop = () => {
        if (el.currentTime >= (sent.audioEnd as number)) {
          el.removeEventListener('timeupdate', stop)
          el.pause()
          resolve()
        }
      }
      el.playbackRate = shadowRate.value
      el.currentTime = Math.max(0, (sent.audioStart as number) - 0.1)
      el.addEventListener('timeupdate', stop)
      el.play().catch(() => { el.removeEventListener('timeupdate', stop); resolve() })
      // 兜底：万一 timeupdate 不触发，按时长的两倍收
      setTimeout(() => { el.removeEventListener('timeupdate', stop); resolve() },
        ((sent.audioEnd as number) - (sent.audioStart as number)) * 2000 + 800)
    })
  }
  if (abIdx.value !== idx) return   // 中途被取消了

  // 中间留半拍，不然两段黏在一起反而难分辨
  await new Promise(r => setTimeout(r, 350))
  if (abIdx.value !== idx) return

  await playMine(idx)
  abIdx.value = null
}

/** 听自己录的那一条 */
async function playMine(idx: number) {
  const a = article.value
  if (!a) return
  const { loadRecording } = await import('@/shared/core/voiceRecorder')
  const blob = await loadRecording(a.id, idx)
  if (!blob) { subMessage.value = '这句还没有录音'; return }
  const url = URL.createObjectURL(blob)
  const el = new Audio(url)
  el.onended = () => URL.revokeObjectURL(url)
  el.play().catch(() => URL.revokeObjectURL(url))
}

/** 删掉这句的录音 */
async function dropRecording(idx: number) {
  const a = article.value
  if (!a) return

  /**
   * 删录音等于"这一句不要了"，整条流程都得停：
   * 正在录就先收掉、跟读队列不再往下走、在转的也不用转了。
   * 原来只删数据不管流程，删完它还在那儿自顾自往下跑。
   */
  if (recordingIdx.value === idx) {
    const h = recHandle
    recHandle = null
    recordingIdx.value = null
    if (levelTimer) { clearInterval(levelTimer); levelTimer = null }
    if (secTimer) { clearInterval(secTimer); secTimer = null }
    micLevel.value = 0
    micBands.value = new Array(9).fill(0)
    h?.cancel()
  }
  if (drillIdx === idx) drillIdx = -1
  if (contTimer) { clearTimeout(contTimer); contTimer = null }
  continuousOn.value = false
  audioEl.value?.pause()

  const { deleteRecording } = await import('@/shared/core/voiceRecorder')
  await deleteRecording(a.id, idx)
  const next = { ...hasRec.value }
  delete next[idx]
  hasRec.value = next
  const lens = { ...recLen.value }
  delete lens[idx]
  recLen.value = lens
  subMessage.value = `第 ${idx + 1} 句的录音已删除`
}

/* ---------- 录音对比（不打分） ---------- */

const showRecCompare = ref(false)

/**
 * 录过音的句子，逐条列出可以客观量出来的东西。
 *
 * **不打分**。能量的只有时长：原声这句多长（要对过轴才有）、我读了多久、差多少。
 * 语速快慢是真信息，"你这句 72 分"不是 —— 后者需要能听懂我读了什么，
 * 而本机那个识别做不到（见上面 shadowResults 那段说明）。
 */
interface RecCompareRow {
  idx: number
  text: string
  /** 原声时长，秒。没对过轴就是 null */
  refLen: number | null
  /** 我的录音时长，秒 */
  myLen: number
  /** 我的 ÷ 原声。null 表示没法比 */
  ratio: number | null
  verdict: string
}

const recCompareRows = computed<RecCompareRow[]>(() => {
  const a = article.value
  if (!a) return []
  const out: RecCompareRow[] = []
  a.sentences.forEach((sent, i) => {
    if (!hasRec.value[i]) return
    const myLen = recLen.value[i] || 0
    const refLen = sent.audioStart != null && sent.audioEnd != null
      // 对过轴的话，本句区间就是原声长度；双语音频要去掉中文那段
      ? Math.max(0, (sent.audioZhStart ?? sent.audioEnd) - sent.audioStart)
      : null

    let ratio: number | null = null
    let verdict = '没有原声可比'
    if (refLen && refLen > 0.3 && myLen > 0.3) {
      ratio = myLen / refLen
      // 一成以内算持平 —— 停顿位置的差别本来就会带来几个点的浮动，
      // 卡得太死会让每句都显示"偏慢"，那就成噪音了
      if (ratio > 1.35) verdict = '慢不少'
      else if (ratio > 1.1) verdict = '偏慢'
      else if (ratio < 0.75) verdict = '快不少'
      else if (ratio < 0.9) verdict = '偏快'
      else verdict = '差不多'
    } else if (!refLen) {
      verdict = '这篇没对过轴'
    }
    out.push({ idx: i, text: sent.en, refLen, myLen, ratio, verdict })
  })
  return out
})

/** 有原声可比的那些句子里，我整体偏快还是偏慢 */
const recCompareSummary = computed(() => {
  const rows = recCompareRows.value.filter(r => r.ratio != null)
  if (!rows.length) return ''
  const avg = rows.reduce((n, r) => n + (r.ratio as number), 0) / rows.length
  const pct = Math.round(Math.abs(avg - 1) * 100)
  if (pct <= 10) return `${rows.length} 句可比，整体跟原声差不多`
  return `${rows.length} 句可比，整体比原声${avg > 1 ? '慢' : '快'} ${pct}%`
})

/** 跳到那一句并高亮，方便边看表边回去重录 */
function gotoSentence(i: number) {
  showRecCompare.value = false
  nextTick(() => {
    const row = shadowRows.get(i)
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}

/** 把这篇所有录音连起来听一遍 */
/*
 * 这里原来有 playAllRecordings：把整篇录音拼成一条 blob 播一遍。
 * 现在「只听自己录的」= 播放源选「我的录音」+ 循环方式选「本篇循环」，
 * 速度、停顿、单句循环这些也都能用上，不需要单独一个连听按钮。
 */

/**
 * 告诉查词弹窗：在这个页面收藏单词时顺带划一道线。
 * 离开页面必须注销 —— 否则在别的页面收藏会调进一个已经卸载的组件。
 */
const installMarkHook = () => {
  setCollectMarkHook((w, opts) => (opts?.remove ? unmarkWordByText(w, opts?.surface) : markWordByText(w, opts?.surface)))
  // 星标亮不亮：只看这本书里亲手划没划过（别的文章收过、词库里有的不算）
  setCollectedResolver(collectedInBook)
}
const uninstallMarkHook = () => { setCollectMarkHook(null); setCollectedResolver(null) }
onMounted(installMarkHook)
onBeforeUnmount(uninstallMarkHook)
/**
 * 这个页面是 keep-alive 的：切到别的页面时不卸载，只是停用。
 * 原来只在卸载时注销，于是在学习页点星收藏，调用的还是阅读助手的划线（划在一篇没打开的文章上）。
 * 停用时注销、回来再装上。
 */
onActivated(installMarkHook)
onDeactivated(uninstallMarkHook)

onBeforeUnmount(() => {
  recHandle?.cancel()
  if (levelTimer) clearInterval(levelTimer)
})

const editingTitle = ref(false)
const titleDraft = ref('')
function startEditTitle() {
  if (!article.value) return
  titleDraft.value = article.value.title
  editingTitle.value = true
}
async function saveTitle() {
  if (!article.value) return
  editingTitle.value = false
  const t = titleDraft.value.trim()
  if (t && t !== article.value.title) {
    await readerStore.saveArticle({ ...article.value, title: t })
  }
}

const cleaning = ref(false)
async function cleanupTranscript() {
  if (!article.value || !aiReady.value) return
  cleaning.value = true
  try {
    const sentences = await aiReorganizeTranscript(article.value.rawEnglish, undefined, () => cancelCleanup.value)
    const remarks = reanchorMarks(article.value.marks, sentences)
    await readerStore.saveArticle({ ...article.value, sentences, marks: remarks, needsCleanup: false })
    nextTick(migrateMarksToSentenceAnchor)
  } catch (e) {
    urlError.value = e instanceof AiError ? e.message : 'AI 整理失败，请稍后重试'
  } finally {
    cleaning.value = false
  }
}

const notesDraft = ref('')

/**
 * 当前这本书的章节列表。
 *
 * 这里原来只认旧模型（书 = 一个分组，靠 groupId 找同组文章）。
 * 而现在的书是 `isBook: true` + `chapterIds` —— 打开书里的章节时
 * groupId 那条路取不到东西，isBookMode 判成 false，笔记就落到章节
 * 自己的 notes 上，右侧笔记栏按另一套逻辑读，于是「右边没有同步记录」。
 *
 * 现在两种模型都认：先看新模型（自己是书 / 自己属于某本书），
 * 取不到再回退到按分组找。
 */
const bookArticles = computed(() => {
  const a = article.value
  if (!a) return []

  // 自己就是一本书
  if (a.isBook) {
    return (a.chapterIds || [])
      .map(id => readerStore.articles.find(x => x.id === id))
      .filter(Boolean) as Article[]
  }

  // 自己是某本书的章节
  if (a.partOfBook) {
    const book = readerStore.articles.find(x => x.id === a.partOfBook)
    if (book) {
      return (book.chapterIds || [])
        .map(id => readerStore.articles.find(x => x.id === id))
        .filter(Boolean) as Article[]
    }
  }

  // 旧模型：同一分组下的多篇文章算一本书
  const gid = a.groupId
  if (!gid) return []
  const list = readerStore.articlesOfGroup(gid)
  return list.length > 1 ? list : []
})

/** 笔记存在哪本书上：新模型存书的 id，旧模型存分组 id */
const bookNoteKey = computed(() => {
  const a = article.value
  if (!a) return ''
  if (a.isBook) return a.id
  if (a.partOfBook) return a.partOfBook
  return a.groupId || ''
})
const isBookMode = computed(() => bookArticles.value.length > 1)
const bookPage = computed(() => bookArticles.value.findIndex(a => a.id === article.value?.id))
/** 从一份 Word 按标题拆出来的书（章节带 tocPath）本来就是一篇：整本一份笔记，不按章分页 */
/**
 * 从一份 Word 按标题拆出来的书（章节带 tocPath）：一章一份笔记，跟着正在看的章走，不显示翻页（目录就是翻页）。
 * ~~整本一份笔记~~（2026-11-07 → 11-12 撤回：各章的笔记不通用；同一个词在别的章记过，打开这一章时把那一条带过来）。
 */
const outlineNotes = computed(() => isBookMode.value && bookArticles.value.some(a => a.tocPath?.length))
/** 笔记该翻到第几页：分章的书是这一章，整本一份的一直是第 0 页 */
const noteBookPage = computed(() => bookPage.value)

/** 章节带层级的是大纲（从带标题层级的 Word 导进来的），一道题一个小标题，不按它分笔记页 */
const leveledOutline = computed(() => !!article.value?.chapters?.some(c => c.level))
const chapterCount = computed(() =>
  isBookMode.value ? bookArticles.value.length : leveledOutline.value ? 1 : (article.value?.chapters?.length || 1)
)
/**
 * 笔记分页的标题，跟 chapterCount 的口径必须一致。
 *
 * 书模式下每一页对应一章（bookArticles），
 * 单篇多章模式下对应 article.chapters —— 原来模板里写死读 article.chapters，
 * 书里那个是空的，于是分页器有按钮却没有选项。
 */
const notePageTitles = computed<string[]>(() => {
  if (isBookMode.value) return bookArticles.value.map((a, i) => a.title || `第 ${i + 1} 章`)
  const chs = article.value?.chapters || []
  if (chs.length > 1 && !leveledOutline.value) return chs.map((c, i) => c.title || `第 ${i + 1} 节`)
  return [article.value?.title || '笔记']
})

const chapterPage = ref(0)
watch(noteBookPage, i => { if (isBookMode.value && i >= 0) chapterPage.value = i }, { immediate: true })

function readNotePage(i: number): string {
  const a = article.value
  if (!a) return ''
  if (isBookMode.value) return readerStore.getBookNote(bookNoteKey.value, i)
  if (chapterCount.value <= 1) return a.notes || ''
  return a.chapterNotes?.[i] ?? (i === 0 ? a.notes || '' : '')
}

function stashNotePage() {
  const a = article.value
  if (!a) return
  if (isBookMode.value) {
    readerStore.saveBookNote(bookNoteKey.value, chapterPage.value, notesDraft.value)
    return
  }
  if (chapterCount.value <= 1) return
  const arr = [...(a.chapterNotes || [])]
  while (arr.length < chapterCount.value) arr.push('')
  arr[chapterPage.value] = notesDraft.value
  a.chapterNotes = arr
}

function gotoNotePage(i: number) {
  if (i < 0 || i >= chapterCount.value) return
  stashNotePage()
  chapterPage.value = i
  notesDraft.value = readNotePage(i)
  if (notesEditorEl.value) {
    notesEditorEl.value.innerHTML = notesDraft.value
    if (tidyNotesDom(notesEditorEl.value)) notesDraft.value = notesEditorEl.value.innerHTML
  }
  if (isBookMode.value) {
    const target = bookArticles.value[i]
    if (target && target.id !== article.value?.id) readerStore.selectArticle(target.id)
    return
  }
  const ch = article.value?.chapters?.[i]
  if (ch) jumpToChapter(ch.sentenceIndex)
}

const generatingNotes = ref(false)
const notesEditorEl = ref<HTMLElement | null>(null)
function syncNotesEditorFromDraft() {
  nextTick(() => {
    if (notesEditorEl.value && notesEditorEl.value.innerHTML !== notesDraft.value) {
      notesEditorEl.value.innerHTML = notesDraft.value
      // 以前切坏的笔记：别的词条被装进了某个词的详情里，放回去；粘进来带的行内样式（橘色底、单词中间断行）去掉
      const fixed = repairVocabDom(notesEditorEl.value)
      if (tidyNotesDom(notesEditorEl.value) || fixed) { notesDraft.value = notesEditorEl.value.innerHTML; saveNotes() }
    }
  })
}

/**
 * 修以前切坏的笔记：详情块里装着别的词条（带 note-mark-link 的行、别的详情块）的，按原来的顺序挪到这块详情后面。
 * 嵌了好几层的一层层往外挪。改过返回 true。
 */
function repairVocabDom(root: HTMLElement): boolean {
  let changed = false
  for (let guard = 0; guard < 50; guard++) {
    const detail = Array.from(root.querySelectorAll<HTMLElement>('.note-word-detail'))
      .find(d => d.querySelector(':scope p .note-mark-link, :scope .note-word-detail, :scope p .note-expand-btn'))
    if (!detail) break
    // 详情里第一条混进来的词条，从它开始（连同后面所有兄弟）都挪出去
    const intruder = Array.from(detail.children).find(c =>
      (c.tagName === 'P' && c.querySelector('.note-mark-link, .note-expand-btn')) || c.classList.contains('note-word-detail')
    ) as HTMLElement | undefined
    if (!intruder) {
      // 混进来的词条嵌在更深一层：把那一层整个当作混入物
      const deep = detail.querySelector('p .note-mark-link, p .note-expand-btn')?.closest('p') as HTMLElement | null
      if (!deep) break
      let top: HTMLElement = deep
      while (top.parentElement && top.parentElement !== detail) top = top.parentElement
      detail.after(...[top, ...siblingsAfter(top)])
    } else {
      detail.after(...[intruder, ...siblingsAfter(intruder)])
    }
    changed = true
  }
  return changed
}
function siblingsAfter(el: Element): Element[] {
  const out: Element[] = []
  let n = el.nextElementSibling
  while (n) { out.push(n); n = n.nextElementSibling }
  return out
}
function onNotesInput(e: Event) {
  const before = notesDraft.value
  notesDraft.value = (e.target as HTMLElement).innerHTML
  dropMarksOfDeletedEntries(before, notesDraft.value)
  dropLinesOfDeletedEntries(before, notesDraft.value)
}

/** 笔记里删掉画线句子那一条 = 正文里那条线也去掉 */
function dropLinesOfDeletedEntries(before: string, after: string) {
  const a = article.value
  if (!a?.marks?.length || !before.includes('data-mark=')) return
  const ids = (h: string) => new Set([...h.matchAll(/data-mark="([^"]+)"/g)].map(m => m[1]))
  const now = ids(after)
  const gone = [...ids(before)].filter(id => !now.has(id))
  if (!gone.length) return
  const marks = a.marks.filter(m => !(m.style && gone.includes(m.id)))
  if (marks.length !== a.marks.length) readerStore.saveArticle({ ...a, marks })
}

/**
 * 粘贴：只留结构（段落、粗体、列表、表格），样式一律去掉；制表符分隔、Markdown 的表格排成表格。
 * 见 shared/core/notePaste.ts。认不出格式的纯文字交给浏览器默认粘贴。
 */
function onNotesPaste(e: ClipboardEvent) {
  const dt = e.clipboardData
  if (!dt || Array.from(dt.files || []).length) return
  const text = dt.getData('text/plain')
  const html = dt.getData('text/html')
  const fromText = text ? textToNoteHtml(text) : null
  // 剪贴板 HTML 里没有表格、纯文本却是表格（AI 对话里复制的 Markdown）：按纯文本排
  const out = html && (/<table/i.test(html) || !fromText) ? cleanPastedHtml(html) : fromText
  if (!out) return
  e.preventDefault()
  document.execCommand('insertHTML', false, out)
  const el = notesEditorEl.value
  if (el) { tidyNotesDom(el); notesDraft.value = el.innerHTML }
  saveNotes()
}

/**
 * 笔记里删掉一条划线词条 = 正文里那条荧光也去掉。
 * 原来两边各管各的：笔记里删了，正文照样亮着，只能再去正文里点开删一次（用户截图里删了笔记、划线句子还在）。
 * 只认这一篇的词条（data-art 是这一篇，或没写 data-art）；词条文字和划线原文一样、同一个原形、或者是截断的开头（「…」）都算。
 * 收藏词删掉后记进 autoMarkSkip，打开时不再自动划回来。
 */
function noteLinks(html: string): { key: string; idx: number; text: string }[] {
  const out: { key: string; idx: number; text: string }[] = []
  const id = article.value?.id || ''
  for (const m of html.matchAll(/<a\b([^>]*class="note-mark-link"[^>]*)>([\s\S]*?)<\/a>/g)) {
    const art = /data-art="([^"]*)"/.exec(m[1])?.[1]
    if (art && art !== id) continue
    const idx = Number(/data-sent-idx="(-?\d+)"/.exec(m[1])?.[1] ?? -1)
    const div = document.createElement('div')
    div.innerHTML = m[2]
    const text = (div.textContent || '').trim()
    if (text) out.push({ key: `${idx}|${text.toLowerCase()}`, idx, text })
  }
  return out
}
function dropMarksOfDeletedEntries(before: string, after: string) {
  const a = article.value
  if (!a?.marks?.length || !before.includes('note-mark-link')) return
  // 只认整条链接没了（这一句的链接条数变少）：改了链接里的字不算删
  const prev = noteLinks(before)
  const next = noteLinks(after)
  const gone: typeof prev = []
  for (const idx of new Set(prev.map(x => x.idx))) {
    const was = prev.filter(x => x.idx === idx)
    const now = next.filter(x => x.idx === idx)
    const lost = was.length - now.length
    if (lost <= 0) continue
    const nowKeys = new Set(now.map(x => x.key))
    gone.push(...was.filter(x => !nowKeys.has(x.key)).slice(0, lost))
  }
  if (!gone.length) return
  const same = (m: ArticleMark, g: { idx: number; text: string }) => {
    if (!isFillMark(m) || (g.idx >= 0 && m.sentIdx != null && m.sentIdx >= 0 && m.sentIdx !== g.idx)) return false
    const t = m.text.trim().toLowerCase()
    const w = g.text.toLowerCase()
    if (t === w) return true
    if (w.endsWith('…') && t.startsWith(w.slice(0, -1))) return true
    const base = collectedWordOf(m.text)
    return !!base && base === (collectedWordOf(g.text) || w)
  }
  const drop = (a.marks || []).filter(m => gone.some(g => same(m, g)))
  if (!drop.length) return
  const words = drop.map(m => collectedWordOf(m.text)).filter(Boolean)
  const skip = words.length ? [...new Set([...(a.autoMarkSkip || []), ...words])] : a.autoMarkSkip
  readerStore.saveArticle({ ...a, marks: a.marks.filter(m => !drop.includes(m)), ...(skip ? { autoMarkSkip: skip } : {}) })
}
/**
 * 笔记里长按划线的单词：打开单词小窗口（词汇宇宙同款详解，有词根词缀、构词逻辑、词族笔记）。
 * 笔记是 contenteditable 的 HTML，挂不了 v-word-popup，这里在整个笔记区上做。长按后松手那一下的 click 吞掉，不跳句子。
 */
let notesHold: ReturnType<typeof setTimeout> | null = null
let notesHoldFired = false
let notesHoldAt = [0, 0]
function onNotesHoldStart(e: PointerEvent) {
  const link = (e.target as HTMLElement).closest('.note-mark-link') as HTMLElement | null
  if (!link || e.button !== 0 || link.dataset.mark) return
  notesHoldFired = false
  notesHoldAt = [e.clientX, e.clientY]
  cancelNotesHold()
  notesHold = setTimeout(() => {
    notesHold = null
    notesHoldFired = true
    openWordPopup(link.textContent || '')
  }, 500)
}
function onNotesHoldMove(e: PointerEvent) {
  if (notesHold && Math.hypot(e.clientX - notesHoldAt[0], e.clientY - notesHoldAt[1]) > 8) cancelNotesHold()
}
function cancelNotesHold() {
  if (notesHold) { clearTimeout(notesHold); notesHold = null }
}

function onNotesAreaClick(e: MouseEvent) {
  if (notesHoldFired) { notesHoldFired = false; e.preventDefault(); return }
  // 详情里的「词汇宇宙」：打开单词小窗口
  const uni = (e.target as HTMLElement).closest('.note-universe-btn') as HTMLElement | null
  if (uni) { e.preventDefault(); openWordPopup(uni.dataset.word || ''); return }
  const link = (e.target as HTMLElement).closest('.note-mark-link') as HTMLElement | null
  if (link) {
    e.preventDefault()
    const idx = parseInt(link.dataset.sentIdx || '-1', 10)
    // 整本一份笔记时，词条可能是在别的章里划的：先换到那一章
    const k = link.dataset.art ? bookChapters.value.findIndex(c => c.id === link.dataset.art) : -1
    if (k >= 0 && k !== bookIndex.value) gotoBookChapter(k).then(() => { if (idx >= 0) onStudyJump(idx) })
    else if (idx >= 0) onStudyJump(idx)
    return
  }
  const expandBtn = (e.target as HTMLElement).closest('.note-expand-btn') as HTMLElement | null
  if (expandBtn) {
    e.preventDefault()
    toggleWordDetail(expandBtn)
  }
}
function saveNotes() {
  if (!article.value) return
  stashNotePage()
  readerStore.saveArticle({
    ...article.value,
    notes: chapterCount.value > 1 ? article.value.notes : notesDraft.value,
    chapterNotes: chapterCount.value > 1 ? article.value.chapterNotes : undefined
  })
}

function onStudyJump(sentenceIndex: number) {
  viewSubMode.value = 'read'
  layout.value = 'sentence'
  unfoldAt(sentenceIndex)
  nextTick(() => {
    const el = document.getElementById(`sent-${sentenceIndex}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('jump-flash')
      setTimeout(() => el.classList.remove('jump-flash'), 1600)
    }
  })
}


function markOrderKey(m: ArticleMark): number {
  if (m.sentIdx != null && m.sentIdx >= 0) {
    return (sentenceOffsets.value[m.sentIdx] ?? 0) + (m.localStart ?? 0)
  }
  return m.start
}

function sentenceTextAtOffset(globalStart: number): string {
  const offsets = sentenceOffsets.value
  const sentences = article.value?.sentences || []
  const idx = sentences.findIndex((s, i) => {
    const bStart = offsets[i] ?? 0
    return globalStart >= bStart && globalStart < bStart + s.en.length + 1
  })
  return idx >= 0 ? sentences[idx].en : ''
}

/**
 * 词汇区的起止位置。
 *
 * 原来用的是 /<div id="note-vocab-section">([\s\S]*?)<\/div>/ ——
 * 非贪婪匹配到**第一个** </div>。而展开过「详情」的词条里含
 * <div class="note-word-detail">…</div>，正则在那个内层 </div> 就截断了：
 * 解析时只看到截断处之前的词条，回写时又用新内容替换那一段，
 * 于是每存一个新词就把前面的词顶掉。
 *
 * 改成按 <div> 配平扫描，内层再嵌多少层都不会截错。
 */
const VOCAB_OPEN = '<div id="note-vocab-section">'

function findVocabSection(html: string): { start: number; inner: string; end: number } | null {
  const at = html.indexOf(VOCAB_OPEN)
  if (at < 0) return null
  let i = at + VOCAB_OPEN.length
  let depth = 1
  while (i < html.length && depth > 0) {
    const nextOpen = html.indexOf('<div', i)
    const nextClose = html.indexOf('</div>', i)
    if (nextClose < 0) return null
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth++
      i = nextOpen + 4
    } else {
      depth--
      if (depth === 0) return { start: at, inner: html.slice(at + VOCAB_OPEN.length, nextClose), end: nextClose + 6 }
      i = nextClose + 6
    }
  }
  return null
}

function getVocabEntries(html: string): NoteEntry[] {
  const sec = findVocabSection(html)
  /**
   * 包裹层没了也要能捞回旧词条。
   *
   * 笔记是 contenteditable —— 用户一旦在里面敲过字，浏览器会重排 HTML，
   * `<div id="note-vocab-section">` 这个包裹层可能被拆掉或挪位。
   * 找不到区块就返回空的话，下一次存词等于"没有旧词"，
   * 整段被新词覆盖 —— 这就是"只剩最新一个词"。
   *
   * 兜底：直接从全文里把带 note-mark-link 的段落捞出来当词条。
   */
  if (!sec) return looseVocabEntries(html)
  return scanVocabEntries(sec.inner, false)
}

/** 从全文里捞词条：包裹层丢失时的兜底 */
function looseVocabEntries(html: string): NoteEntry[] {
  return scanVocabEntries(html, true)
}

/** 从 from 处的 <div 开始按 <div> 配平，返回对应 </div> 之后的位置；配不平返回 -1 */
function balancedDivEnd(html: string, from: number): number {
  let i = from + 4
  let depth = 1
  while (i < html.length) {
    const o = html.indexOf('<div', i)
    const c = html.indexOf('</div>', i)
    if (c < 0) return -1
    if (o >= 0 && o < c) { depth++; i = o + 4 }
    else { depth--; i = c + 6; if (depth === 0) return i }
  }
  return -1
}

/**
 * 笔记里的一条：词条那一行（head）+ 下面跟着的所有东西（tail：展开的详情、自己写的知识点、粘的表格、语法分析）。
 *
 * ~~按 <p> 一行一行切，后面紧跟的详情块算它的~~（2026-11-21 改）：
 *   - 只认 `<p>` 开头：粘进来的 <div>、表格、带属性的 <p style=…> 在下次存词时整段丢掉，或者切成半截 —— 「渲染很奇怪」
 *   - 自己写的知识点不属于任何词条：新词按句号插进来，把它挤到别处 —— 「被前面的单词挤到下面去」
 * 现在用 DOM 按节点切：带 note-mark-link 的段落是一条的开头，到下一条开头之前的都归它，重排时整块跟着走。
 * 区块开头、第一条之前写的东西单独一块（head 为空），一直待在最前面。
 *
 * onlyLinked：包裹层丢了、从全文里捞词条时用 —— 只要词条行和紧跟的详情，别把整篇笔记都当成词条的下文。
 */
interface NoteEntry { sentIdx: number; entryHtml: string; head: string; tail: string; art: string }

const isEntryHead = (n: Node) => n.nodeType === 1 && (n as Element).tagName === 'P' && !!(n as Element).querySelector('.note-mark-link')
const nodeHtml = (n: Node) => (n.nodeType === 1 ? (n as Element).outerHTML : n.nodeType === 3 ? escapeHtml(n.textContent || '') : '')

function scanVocabEntries(html: string, onlyLinked: boolean): NoteEntry[] {
  const box = document.createElement('div')
  box.innerHTML = html
  const out: NoteEntry[] = []
  let cur: NoteEntry | null = null
  for (const n of Array.from(box.childNodes)) {
    if (isEntryHead(n)) {
      const link = (n as Element).querySelector('.note-mark-link') as HTMLElement
      cur = { sentIdx: Number(link.dataset.sentIdx ?? -1), head: (n as Element).outerHTML, tail: '', entryHtml: '', art: link.dataset.art || '' }
      out.push(cur)
      continue
    }
    if (n.nodeType === 3 && !(n.textContent || '').trim()) continue
    if (onlyLinked) {
      if (cur && !cur.tail && n.nodeType === 1 && (n as Element).classList.contains('note-word-detail')) cur.tail = nodeHtml(n)
      else cur = null
      continue
    }
    if (!cur) { cur = { sentIdx: -1, head: '', tail: '', entryHtml: '', art: '' }; out.push(cur) }
    cur.tail += nodeHtml(n)
  }
  for (const e of out) e.entryHtml = e.head + e.tail
  return out
}

/** 词条那一行链接上的字（单词，或者画线的整句） */
function entryWord(e: { head?: string; entryHtml: string }): string {
  const m = /class="note-mark-link"[^>]*>([\s\S]*?)<\/a>/.exec(e.head ?? e.entryHtml)
  return m ? m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim() : ''
}

/** 删掉满足条件的词条（连同下面跟着的东西） */
function dropNoteEntries(html: string, drop: (e: NoteEntry) => boolean): string {
  const entries = getVocabEntries(html)
  const keep = entries.filter(e => !e.head || !drop(e))
  return keep.length === entries.length ? html : setVocabEntries(html, keep)
}

/** 在某条下面接一段（语法分析挂在那句下面）。找不到那条返回 null */
function appendUnderEntry(html: string, find: (e: NoteEntry) => boolean, snippet: string): string | null {
  const entries = getVocabEntries(html)
  const k = entries.findIndex(e => !!e.head && find(e))
  if (k < 0) return null
  const e = entries[k]
  entries[k] = { ...e, tail: e.tail + snippet, entryHtml: e.head + e.tail + snippet }
  return setVocabEntries(html, entries)
}

function setVocabEntries(html: string, entries: { sentIdx: number; entryHtml: string; head?: string }[]): string {
  // 开头那块（第一条词条之前写的）留在最前面
  entries = [...entries.filter(e => e.head === ''), ...entries.filter(e => e.head !== '')]
  const section = `${VOCAB_OPEN}${entries.map(e => e.entryHtml).join('')}</div>`
  const sec = findVocabSection(html)
  if (sec) return html.slice(0, sec.start) + section + html.slice(sec.end)

  /**
   * 包裹层丢了：先把散落在全文里的旧词条摘掉，再把完整的一段放回去。
   * 不摘的话它们会和新区块并存，笔记里出现两份同样的词。
   */
  const loose = looseVocabEntries(html)
  if (loose.length) {
    const box = document.createElement('div')
    box.innerHTML = html
    for (const n of Array.from(box.children)) {
      if (isEntryHead(n)) {
        const next = n.nextElementSibling
        if (next?.classList.contains('note-word-detail')) next.remove()
        n.remove()
      }
    }
    return box.innerHTML.replace(/(<p>\s*<\/p>)+/g, '') + section
  }
  const header = entries.length ? '<p><strong>划线词汇</strong></p>' : ''
  return header + section + html
}

/**
 * 插入一条词条，按它在文章里出现的先后排。
 *
 * 之前只比句号，同一句里的几个词就按点击顺序堆着 ——
 * 笔记读起来跟原文对不上。现在同句内再比词在句中的位置。
 */
function insertVocabEntry(html: string, entryHtml: string, sentIdx: number, localStart = -1): string {
  const entries: { sentIdx: number; entryHtml: string; head?: string }[] = getVocabEntries(html)
  const posOf = (e: { sentIdx: number; entryHtml: string; head?: string }) => {
    const m = (e.head ?? e.entryHtml).match(/data-local-start="(\d+)"/)
    return m ? Number(m[1]) : -1
  }
  const tagged = entryHtml.includes('data-local-start')
    || localStart < 0
    ? entryHtml
    : entryHtml.replace('<p>', `<p data-local-start="${localStart}">`)

  /**
   * 整本一份的笔记里各章的词条混在一起，句号只在章内有意义：先按章的先后排，同一章里再比句号。
   * 原来只比句号，第 3 章第 2 句的词会插到第 1 章第 5 句前面。
   */
  const chapterOf = (h: string) => {
    const id = /data-art="([^"]*)"/.exec(h)?.[1]
    return id ? bookChapters.value.findIndex(c => c.id === id) : -1
  }
  const mine = chapterOf(tagged)
  let insertAt = entries.length
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    const k = chapterOf(e.entryHtml)
    if (mine >= 0 && k >= 0 && k !== mine) {
      if (k > mine) { insertAt = i; break }
      continue
    }
    if (e.sentIdx < 0 || sentIdx < 0) continue
    if (e.sentIdx > sentIdx) { insertAt = i; break }
    if (e.sentIdx === sentIdx && posOf(e) > localStart && localStart >= 0) { insertAt = i; break }
  }
  entries.splice(insertAt, 0, { sentIdx, entryHtml: tagged, head: tagged })
  return setVocabEntries(html, entries)
}

async function generateNotes() {
  if (!article.value) return
  const marks = (article.value.marks || [])
    .filter(m => isFillMark(m) && m.text && isVocabbable(m.text))
    .slice()
    .sort((a, b) => markOrderKey(a) - markOrderKey(b))
  if (!marks.length) {
    // 原来把一句操作指引写进笔记正文并存盘，笔记被污染；改成状态提示
    toast('无划线单词')
    return
  }
  generatingNotes.value = true
  try {
    const resolved: { mark: ArticleMark; entry: WordItem | null; genTarget: string }[] = []
    const needGenerate = new Set<string>()
    for (const m of marks) {
      const text = m.text.trim()
      const candidates = lookupCandidates(text)
      let entry: WordItem | null = null
      for (const cand of candidates) {
        entry = wordStore.words.find(w => w.word.toLowerCase() === cand.toLowerCase()) || null
        if (entry) break
      }
      const genTarget = candidates.length > 1 ? candidates[1] : text
      if (!entry || !hasRichEntry(entry) || needsAiEnrich(entry)) needGenerate.add(genTarget)
      resolved.push({ mark: m, entry, genTarget })
    }
    /**
     * 词库里没有的，先建一条最简条目再说。
     *
     * 原来 addWord 只写在 `if (needGenerate.size)` 里面 ——
     * 也就是只有触发了 AI 生成才会进词库。没配 AI、或这个词不需要生成时，
     * 它就只进笔记不进词库，于是"同步的单词表不全"。
     * 划线收藏的本意就是把词收起来，进不进得了词库不该取决于 AI 有没有跑。
     */
    for (const item of resolved) {
      if (item.entry) continue
      const target = (item.genTarget || item.mark.text).trim()
      if (!target || !/^[a-zA-Z][a-zA-Z'-]*$/.test(target)) continue

      const dup = wordStore.words.find(w => w.word.toLowerCase() === target.toLowerCase())
      if (dup) { item.entry = dup; continue }

      const now = new Date().toISOString()
      const basic: WordItem = {
        id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        word: target,
        phonetic: '',
        meanings: [{ chinese: '', partOfSpeech: '' }],
        level: 'IELTS',
        source: `阅读：${article.value.title}`,
        status: 'unmarked',
        createdAt: now,
        updatedAt: now
      }
      await wordStore.addWord(basic)
      item.entry = wordStore.words.find(w => w.id === basic.id) || basic
    }

    /**
     * 按词库的格式补（本地释义库 → AI 补全词库那几项，和设置 → AI 补全同一条路）。
     * 原来这里另有一段批量提示词，格式和词库不一样，补出来的没有词根词缀、词族、考纲、话题。
     */
    if (needGenerate.size) {
      const { completeLikeLibrary } = await import('@/shared/core/libraryFill')
      const todo = [...new Set(resolved.map(r => r.entry).filter((e): e is WordItem => !!e))]
      try { await completeLikeLibrary(todo) } catch (e) { console.warn('[笔记] 补词条失败：', e) }
      for (const item of resolved) if (item.entry) item.entry = wordStore.words.find(w => w.id === item.entry!.id) || item.entry
    }

    /**
     * 统计到词表：走 autoCollectMarkAsVocab，不要自己写 vocabBookId。
     *
     * vocabBookId 是「手动指定词表」用的字段，代码不该去改它。
     * 自动归属那套（文件夹 → 文章 两级词表）已经封在 autoCollectMarkAsVocab 里，
     * 我在两个地方各写了一遍并行实现，结果不同入口进来的词归属不一致。
     */
    for (const item of resolved) {
      if (item.entry) await autoCollectMarkAsVocab(item.entry.word)
    }

    const entries = resolved.map(({ mark, entry }) => {
      const displayText = entry?.word || mark.text
      const linkedWord = `<a href="#" class="note-mark-link" data-art="${article.value?.id || ''}" data-sent-idx="${mark.sentIdx ?? -1}">${escapeHtml(displayText)}</a>`
      // 详情的箭头紧跟在单词后面（不是行尾）：笔记栏窄的时候行尾的按钮会被挤到下一行，看着像下一个词的
      const expandBtn = `<button class="note-expand-btn" data-word="${escapeHtml(displayText)}" title="详情">▸</button>`
      const shortDef = entry?.meanings?.find(m => m.chinese)?.chinese || ''
      const entryHtml = `<p>• ${linkedWord}${expandBtn}${shortDef ? '：' + escapeHtml(shortDef) : ''}</p>`
      return { sentIdx: mark.sentIdx ?? -1, entryHtml }
    })
    /*
     * 词条行换成新生成的，下面自己写的东西原样跟着；画线的句子、开头写的、带了笔记的旧词条都留着。
     * 原来整块按划线重建，自己写的知识点、语法分析全没了。
     */
    const old = getVocabEntries(notesDraft.value)
    const used = new Set<number>()
    const merged: { sentIdx: number; entryHtml: string; head?: string }[] = entries.map(n => {
      const w = entryWord(n).toLowerCase()
      const k = old.findIndex((o, i) => !used.has(i) && !!o.head && o.sentIdx === n.sentIdx && entryWord(o).toLowerCase() === w)
      if (k < 0) return { ...n, head: n.entryHtml }
      used.add(k)
      return { sentIdx: n.sentIdx, head: n.entryHtml, entryHtml: n.entryHtml + old[k].tail }
    })
    let html = setVocabEntries(notesDraft.value, [...old.filter(o => o.head === ''), ...merged])
    old.forEach((o, i) => {
      if (used.has(i) || !o.head) return
      if (o.tail.trim() || o.head.includes('data-mark=')) html = insertVocabEntry(html, o.entryHtml, o.sentIdx)
    })
    notesDraft.value = html
    syncNotesEditorFromDraft()
    stashNotePage()
    await readerStore.saveArticle({
      ...article.value,
      notes: chapterCount.value > 1 ? article.value.notes : notesDraft.value,
      chapterNotes: chapterCount.value > 1 ? article.value.chapterNotes : undefined
    })
  } catch (e) {
    notesDraft.value = notesDraft.value + `<p>${escapeHtml(e instanceof AiError ? e.message : 'AI生成失败，请稍后重试')}</p>`
    syncNotesEditorFromDraft()
  } finally {
    generatingNotes.value = false
  }
}

const translating = ref(false)
const translateProgress = ref({ done: 0, total: 0 })
async function translateAll() {
  if (!article.value || !aiReady.value) return
  const a = article.value
  const missing = a.sentences.map((s, i) => (!s.zh ? i : -1)).filter(i => i >= 0)
  if (!missing.length) return
  translating.value = true
  translateProgress.value = { done: 0, total: missing.length }
  const BATCH = 15
  try {
    for (let i = 0; i < missing.length; i += BATCH) {
      const idxBatch = missing.slice(i, i + BATCH)
      const enBatch = idxBatch.map(idx => a.sentences[idx].en)
      const prompt =
        '请把下面编号的英文句子逐句翻译为简洁自然的中文，严格按照"编号: 译文"的格式逐行输出，不要添加其他内容：\n' +
        enBatch.map((s, k) => `${k + 1}. ${s}`).join('\n')
      const result = await askAi(prompt)
      const lines = result.split('\n').filter(l => l.trim())
      for (const line of lines) {
        const m = line.match(/^(\d+)[.:、]\s*(.+)$/)
        if (m) {
          const k = parseInt(m[1], 10) - 1
          if (idxBatch[k] !== undefined) a.sentences[idxBatch[k]].zh = m[2].trim()
        }
      }
      translateProgress.value.done = Math.min(missing.length, i + BATCH)
      await readerStore.saveArticle({ ...a })
    }
  } catch (e) {
    urlError.value = e instanceof AiError ? e.message : '翻译失败'
  } finally {
    translating.value = false
  }
}

/** 生词收进哪：书里的章节跟着书走（书的文件夹、书名词表），见 readingVocab.ts */
const vocabTarget = computed(() => (article.value ? vocabTargetOf(article.value, readerStore, wordStore) : null))
const effectiveVocabBookName = computed(() => {
  const t = vocabTarget.value
  if (!t) return ''
  return t.viaBook ? `${t.rootName} · ${t.listName}` : t.rootName
})

const topLevelVocabBooks = computed(() => wordStore.groups.filter(g => g.id.startsWith('book-') && !g.parentId))

async function ensureArticleGroup(): Promise<string | null> {
  if (!article.value) return null
  return ensureVocabTarget(vocabTargetOf(article.value, readerStore, wordStore), wordStore)
}

async function setVocabBookOverride(bookId: string | null) {
  if (!article.value) return
  await readerStore.saveArticle({ ...article.value, vocabBookId: bookId || undefined })
}

async function createVocabBookAndUse(name: string) {
  const trimmed = name.trim()
  if (!trimmed || !article.value) return
  const now = new Date().toISOString()
  const id = `book-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  await wordStore.createGroup({ id, name: trimmed, description: '', wordIds: [], createdAt: now, updatedAt: now })
  await setVocabBookOverride(id)
}

const showVocabTargetPicker = ref(false)
const vocabTargetNewName = ref<string | null>(null)
const vocabNewInput = ref<HTMLInputElement | null>(null)
function toggleVocabTargetPicker() {
  showVocabTargetPicker.value = !showVocabTargetPicker.value
  vocabTargetNewName.value = null
}
function startVocabTargetNew() {
  vocabTargetNewName.value = ''
  nextTick(() => vocabNewInput.value?.focus())
}

async function onVocabTargetSelect(value: string) {
  if (value === '__new__') {
    vocabTargetNewName.value = ''
    return
  }
  vocabTargetNewName.value = null
  await setVocabBookOverride(value === '__auto__' ? null : value)
  showVocabTargetPicker.value = false
}

async function confirmVocabTargetNew() {
  if (vocabTargetNewName.value == null) return
  if (!vocabTargetNewName.value.trim()) { vocabTargetNewName.value = null; return }
  await createVocabBookAndUse(vocabTargetNewName.value)
  vocabTargetNewName.value = null
  showVocabTargetPicker.value = false
}

async function autoCollectMarkAsVocab(text: string) {
  if (!article.value) return
  const trimmed = text.trim()
  if (!trimmed) return
  const isWholeSentence = article.value.sentences.some(s => s.en.trim() === trimmed)
  if (isWholeSentence) return
  if (trimmed.split(/\s+/).filter(Boolean).length > 8) return

  const candidates = lookupCandidates(trimmed)
  let existing: WordItem | undefined
  let matchedForm = trimmed
  for (const cand of candidates) {
    existing = wordStore.words.find(x => x.word.toLowerCase() === cand.toLowerCase())
    if (existing) { matchedForm = cand; break }
  }
  if (!existing) {
    /**
     * 新词进词库：先从本地释义库把整条信息带上（音标、释义、例句、考纲……），本地没有的才用快查的一个释义占位，
     * 等统一的 AI 补全（设置 → AI 补全，或者让 Agent 补）来补齐。
     */
    const meaning = /^[a-zA-Z' -]+$/.test(trimmed) ? await quickLookupMeaning(trimmed) : null
    if (meaning) matchedForm = meaning.matchedForm
    const now = new Date().toISOString()
    existing = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      word: matchedForm,
      phonetic: meaning?.phonetic || '',
      meanings: [{ chinese: meaning?.chinese || '', partOfSpeech: meaning?.pos || '' }],
      level: 'IELTS',
      source: `阅读：${article.value.title}`,
      status: 'unmarked',
      createdAt: now,
      updatedAt: now
    }
    try { const { enrichFromLocalOnly } = await import('@/shared/core/enrichment'); await enrichFromLocalOnly(existing) } catch { /* 没关联释义库 */ }
    await wordStore.addWord(existing)
  }
  const gid = await ensureArticleGroup()
  if (gid) {
    await wordStore.addWordToGroup(existing.id, gid)
    const chapterGroup = wordStore.groups.find(g => g.id === gid)
    if (chapterGroup?.parentId) await wordStore.addWordToGroup(existing.id, chapterGroup.parentId)
  }
}


/**
 * 展开详情要的词条：词库里有就用词库的；缺词库那几项（词根词缀、词族、考纲、话题、释义……）就按词库的格式补；
 * 词库里没有就建一条再补。补词条和设置 → AI 补全走同一条路（shared/core/libraryFill.ts），不另写提示词 ——
 * 原来这里有一段自己的提示词，格式和词库不一样，补出来的词没有词根词缀和词族。
 */
async function getOrGenerateRichWordEntry(word: string, _context?: string): Promise<WordItem | null> {
  const trimmed = word.trim()
  const candidates = lookupCandidates(trimmed)
  let existing: WordItem | undefined
  for (const cand of candidates) {
    existing = wordStore.words.find(w => w.word.toLowerCase() === cand.toLowerCase())
    if (existing) break
  }
  const { completeLikeLibrary } = await import('@/shared/core/libraryFill')
  if (existing) {
    if (!hasRichEntry(existing) || needsAiEnrich(existing)) await completeLikeLibrary([existing])
    return wordStore.words.find(w => w.id === existing!.id) || existing
  }
  // 词库里没有：按本地释义库认得的那个原形建（contributed → contribute）
  const { hasLocalExplanation } = await import('@/shared/core/enrichment')
  let target = trimmed
  for (const c of candidates) if (await hasLocalExplanation(c)) { target = c; break }
  const now = new Date().toISOString()
  await wordStore.addWord({
    id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, word: target, phonetic: '',
    meanings: [{ chinese: '', partOfSpeech: '' }], level: 'IELTS',
    source: article.value ? `阅读：${article.value.title}` : undefined, status: 'unmarked',
    createdAt: now, updatedAt: now
  } as WordItem)
  const added = wordStore.words.find(w => w.word.toLowerCase() === target.toLowerCase())
  if (!added) return null
  await completeLikeLibrary([added])
  return wordStore.words.find(w => w.id === added.id) || added
}


/**
 * 词条讲解，排成和词汇中心卡片一样的结构：音标、词性 + 释义、例句（英 / 中两行）、短语、近反义词、词源、记忆、讲解。
 * 原来每样一个 <p>「例句：… / …」平铺，看着是一坨字。
 */
function renderWordDetailHtml(w: WordItem, skipMeanings = false): string {
  const e = escapeHtml
  const parts: string[] = []
  if (w.phonetic) parts.push(`<div class="nd-ph">/${e(String(w.phonetic).replace(/^\/|\/$/g, ''))}/</div>`)
  if (!skipMeanings) {
    for (const m of w.meanings || []) if (m.chinese) parts.push(`<div class="nd-m">${m.partOfSpeech ? `<span class="nd-pos">${e(m.partOfSpeech)}</span>` : ''}${e(m.chinese)}</div>`)
  }
  const sec = (title: string, body: string) => body ? parts.push(`<div class="nd-k">${title}</div>${body}`) : 0
  sec('例句', (w.example_sentences || []).filter(x => x.en).map(x => `<div class="nd-ex"><div class="nd-en">${e(x.en)}</div>${x.zh ? `<div class="nd-zh">${e(x.zh)}</div>` : ''}</div>`).join(''))
  sec('短语', (w.common_phrases || []).filter(p => p.phrase_en).map(p => `<div class="nd-li"><b>${e(p.phrase_en)}</b>${p.phrase_zh ? ' ' + e(p.phrase_zh) : ''}</div>`).join(''))
  sec('近义词', (w.synonyms || []).filter(x => x.word).map(x => `<div class="nd-li"><b>${e(x.word)}</b>${x.difference ? ' ' + e(x.difference) : ''}</div>`).join(''))
  sec('反义词', (w.antonyms || []).filter(x => x.word).map(x => `<span class="nd-tag">${e(x.word)}</span>`).join(''))
  // 词根词缀和构词逻辑：这个词是怎么拼出来的
  const mp = w.morphemes
  const mParts = mp ? ([['前缀', mp.prefix], ['词根', mp.root], ['后缀', mp.suffix]] as const).filter(([, x]) => x?.form) : []
  sec('构词', (mParts.length ? `<div class="nd-p">${mParts.map(([k, x]) => `<span class="nd-tag">${k} <b>${e(x!.form)}</b>${x!.meaning ? ' ' + e(x!.meaning) : ''}</span>`).join(' ')}</div>` : '') +
    (w.formation ? `<div class="nd-p">${e(w.formation)}</div>` : ''))
  sec('词族', (w.word_family || []).filter(Boolean).map(x => `<span class="nd-tag">${e(String(x))}</span>`).join(''))
  const mo = w.morphology
  const forms = mo ? ([['复数', mo.plural], ['三单', mo.third_person], ['过去式', mo.past_tense], ['过去分词', mo.past_participle], ['现在分词', mo.present_participle], ['比较级', mo.comparative], ['最高级', mo.superlative]] as const).filter(([, v]) => v) : []
  sec('变形', forms.map(([k, v]) => `<span class="nd-tag">${k} ${e(String(v))}</span>`).join(''))
  if (w.etymology) sec('词源', `<div class="nd-p">${e(w.etymology)}</div>`)
  if (w.memory_tips) sec('记忆', `<div class="nd-p">${e(w.memory_tips)}</div>`)
  if (w.detailed_explanation) sec('讲解', `<div class="nd-p">${e(w.detailed_explanation)}</div>`)
  // 去词汇宇宙同款的详解（词族笔记、星图）
  if (parts.length && w.word) parts.push(`<div class="nd-p"><button class="note-universe-btn" data-word="${e(w.word)}" title="完整详解"><i class="ri-planet-line"></i> 词汇宇宙</button></div>`)
  return parts.join('') || '<div class="nd-p">暂无</div>'
}

/** 词库里已经有能看的讲解（例句、短语、近义词、词源、讲解任一样）：直接展开，不用等 AI */
function hasRichEntry(w?: WordItem | null): boolean {
  return !!w && !!(w.detailed_explanation || w.etymology || w.memory_tips || w.example_sentences?.length || w.common_phrases?.length || w.synonyms?.length ||
    w.morphemes?.root?.form || w.morphemes?.prefix?.form || w.morphemes?.suffix?.form || w.word_family?.length)
}
const detailInflight = new Set<string>()

/**
 * 笔记里编辑过之后，几条词常被浏览器挤进同一个 <p>（中间是 <br>）。
 * 「详情」是挂在这一行后面的，挤在一起时每个词找到的都是同一个「下一个元素」——点哪个词展开的都是第一次生成的那个。
 * 点之前先按 <br> 拆回一条一个 <p>，返回按钮所在的那一行。
 */
function splitVocabLine(btn: HTMLElement): HTMLElement | null {
  const p = btn.closest('p') as HTMLElement | null
  if (!p || p.querySelectorAll('.note-expand-btn').length <= 1) return p
  const groups: Node[][] = [[]]
  for (const n of Array.from(p.childNodes)) {
    if (n.nodeName === 'BR') groups.push([])
    else groups[groups.length - 1].push(n)
  }
  const lines = groups.filter(g => g.some(n => (n.textContent || '').trim())).map(g => {
    const q = document.createElement('p')
    g.forEach(n => q.appendChild(n))
    return q
  })
  if (lines.length <= 1) return p
  p.replaceWith(...lines)
  return lines.find(q => q.contains(btn)) || null
}

async function toggleWordDetail(btn: HTMLElement) {
  const word = btn.dataset.word || ''
  if (!word) return
  const editor = notesEditorEl.value
  if (editor && repairVocabDom(editor)) notesDraft.value = editor.innerHTML
  const line = splitVocabLine(btn)
  /**
   * 详情块按词认领：只认带这个词 data-word 的那块（不管在哪，挪到这一行后面）。
   * 紧跟着的那块要是没有 data-word（以前生成的，可能是别人的、也可能被切坏过），丢掉重新生成 ——
   * 词库里有讲解的是即时的，不再调 AI。
   */
  const next = line?.nextElementSibling as HTMLElement | null | undefined
  if (next?.classList.contains('note-word-detail') && !next.dataset.word) next.remove()
  const own = editor
    ? Array.from(editor.querySelectorAll<HTMLElement>('.note-word-detail')).find(d => d.dataset.word === word) || null
    : null
  if (own && line && line.nextElementSibling !== own) line.after(own)
  const existingDetail = own
  if (existingDetail) {
    const collapsed = existingDetail.classList.toggle('collapsed')
    btn.textContent = collapsed ? '▸' : '▾'
    /**
     * 展开时按词库里现在的词条重画：详情是第一次展开时生成的快照，之后词库补全了（词根词缀、词族……）笔记里还是旧的。
     * 缺词库那几项的，后台按词库的格式补，补完再画一次。
     */
    if (!collapsed) {
      const compact = !!line?.textContent?.includes('：')
      const now = lookupCandidates(word).map(c => wordStore.words.find(w => w.word.toLowerCase() === c.toLowerCase())).find(Boolean)
      if (now && hasRichEntry(now)) existingDetail.innerHTML = renderWordDetailHtml(now, compact)
      if (!now || needsAiEnrich(now)) {
        getOrGenerateRichWordEntry(word).then(fresh => {
          if (fresh && hasRichEntry(fresh) && existingDetail.isConnected) {
            existingDetail.innerHTML = renderWordDetailHtml(fresh, compact)
            if (notesEditorEl.value) notesDraft.value = notesEditorEl.value.innerHTML
            saveNotes()
          }
        }).catch(() => {})
      }
    }
    // 修复、挪位、展开收起都改了笔记：存下来，下次打开还是对的
    if (notesEditorEl.value) notesDraft.value = notesEditorEl.value.innerHTML
    saveNotes()
    return
  }
  if (detailInflight.has(word)) return
  btn.textContent = '…'
  const linkEl = line?.querySelector('.note-mark-link') as HTMLElement | null
  const sentIdx = linkEl ? parseInt(linkEl.dataset.sentIdx || '-1', 10) : -1
  const context = sentIdx >= 0 ? article.value?.sentences[sentIdx]?.en || '' : ''
  const hasCompactDef = (line?.textContent || '').includes('：')
  /**
   * 原来：一律先问国外词典站认不认这个词（没超时，国内常常一直挂着）再等 AI 生成，「查询中…」可能永远不结束，
   * 而且按钮被设成禁用、跟着笔记存了下去，下次也点不动。
   * 现在：词库里已有讲解就直接展开；没有才生成，最多等 40 秒；按钮不禁用，失败了复原成「详情 ▸」。
   */
  const known = lookupCandidates(word).map(c => wordStore.words.find(x => x.word.toLowerCase() === c.toLowerCase())).find(Boolean) as WordItem | undefined
  let entry: WordItem | null = hasRichEntry(known) ? known! : null
  if (!entry) {
    detailInflight.add(word)
    try {
      entry = await Promise.race([
        getOrGenerateRichWordEntry(word, context),
        new Promise<null>(r => setTimeout(() => r(null), 40000))
      ]) || known || null
    } catch { entry = known || null } finally { detailInflight.delete(word) }
  }
  if (!entry) {
    btn.textContent = '▸'
    toast(aiReady.value ? '未查到' : '未配置 API Key')
    return
  }
  btn.textContent = '▾'
  const detailEl = document.createElement('div')
  detailEl.className = 'note-word-detail'
  detailEl.dataset.word = word
  detailEl.innerHTML = renderWordDetailHtml(entry, hasCompactDef)
  line?.insertAdjacentElement('afterend', detailEl)
  if (notesEditorEl.value) notesDraft.value = notesEditorEl.value.innerHTML
  saveNotes()
}

const IRREGULAR_FORMS: Record<string, string> = {
  went: 'go', gone: 'go', goes: 'go',
  was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be',
  had: 'have', has: 'have',
  did: 'do', does: 'do', done: 'do',
  made: 'make', said: 'say', says: 'say',
  saw: 'see', seen: 'see',
  came: 'come',
  took: 'take', taken: 'take',
  got: 'get', gotten: 'get',
  knew: 'know', known: 'know',
  thought: 'think',
  gave: 'give', given: 'give',
  found: 'find',
  told: 'tell',
  became: 'become',
  left: 'leave',
  felt: 'feel',
  brought: 'bring',
  began: 'begin', begun: 'begin',
  kept: 'keep',
  held: 'hold',
  wrote: 'write', written: 'write',
  stood: 'stand',
  heard: 'hear',
  let: 'let',
  meant: 'mean',
  set: 'set',
  met: 'meet',
  ran: 'run',
  paid: 'pay',
  sat: 'sit',
  spoke: 'speak', spoken: 'speak',
  lay: 'lie', lain: 'lie',
  led: 'lead',
  read: 'read',
  grew: 'grow', grown: 'grow',
  lost: 'lose',
  fell: 'fall', fallen: 'fall',
  sent: 'send',
  built: 'build',
  understood: 'understand',
  drew: 'draw', drawn: 'draw',
  broke: 'break', broken: 'break',
  spent: 'spend',
  cut: 'cut',
  rose: 'rise', risen: 'rise',
  drove: 'drive', driven: 'drive',
  bought: 'buy',
  wore: 'wear', worn: 'wear',
  chose: 'choose', chosen: 'choose',
  caught: 'catch',
  taught: 'teach',
  flew: 'fly', flown: 'fly',
  threw: 'throw', thrown: 'throw',
  shot: 'shoot',
  hung: 'hang',
  slept: 'sleep',
  ate: 'eat', eaten: 'eat',
  hid: 'hide', hidden: 'hide',
  shook: 'shake', shaken: 'shake',
  forgot: 'forget', forgotten: 'forget',
  swam: 'swim', swum: 'swim',
  sang: 'sing', sung: 'sing',
  rang: 'ring', rung: 'ring',
  drank: 'drink', drunk: 'drink',
  sank: 'sink', sunk: 'sink',
  children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth',
  mice: 'mouse', geese: 'goose', people: 'person',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', further: 'far', farther: 'far',
  more: 'many', less: 'little'
}

function guessBaseForms(word: string): string[] {
  const w = word.toLowerCase()
  const c = new Set<string>()
  if (IRREGULAR_FORMS[w]) c.add(IRREGULAR_FORMS[w])
  if (/ies$/.test(w) && w.length > 4) c.add(w.slice(0, -3) + 'y') // cities -> city
  if (/[sxz]es$|[cs]hes$/.test(w)) c.add(w.slice(0, -2)) // watches -> watch
  if (/s$/.test(w) && !/ss$/.test(w) && w.length > 3) c.add(w.slice(0, -1)) // cats -> cat
  if (/ied$/.test(w) && w.length > 4) c.add(w.slice(0, -3) + 'y') // studied -> study
  if (/([^aeiou])\1ed$/.test(w)) c.add(w.slice(0, -3)) // stopped -> stop（双写辅音）
  if (/ed$/.test(w) && w.length > 3) { c.add(w.slice(0, -2)); c.add(w.slice(0, -1)) } // played->play, liked->like
  if (/([^aeiou])\1ing$/.test(w)) c.add(w.slice(0, -4)) // running -> run（双写辅音）
  if (/ing$/.test(w) && w.length > 5) { c.add(w.slice(0, -3)); c.add(w.slice(0, -3) + 'e') } // reading->read, making->make
  if (/ier$/.test(w) && w.length > 4) c.add(w.slice(0, -3) + 'y') // happier -> happy
  if (/iest$/.test(w) && w.length > 5) c.add(w.slice(0, -4) + 'y') // happiest -> happy
  if (/([^aeiou])\1er$/.test(w)) c.add(w.slice(0, -3)) // bigger -> big（双写辅音）
  if (/([^aeiou])\1est$/.test(w)) c.add(w.slice(0, -4)) // biggest -> big（双写辅音）
  if (/er$/.test(w) && w.length > 3) c.add(w.slice(0, -2)) // smaller -> small
  if (/est$/.test(w) && w.length > 4) c.add(w.slice(0, -3)) // smallest -> small
  c.delete(w)
  return [...c]
}

function lookupCandidates(text: string): string[] {
  const trimmed = text.trim()
  const words = trimmed.split(/\s+/).filter(Boolean)
  const candidates = [trimmed]
  if (words.length <= 1) {
    candidates.push(...guessBaseForms(trimmed))
  } else {
    for (const base of guessBaseForms(words[0])) {
      candidates.push([base, ...words.slice(1)].join(' '))
    }
  }
  return candidates
}

function isVocabbable(text: string): boolean {
  return /^[A-Za-z']+(\s[A-Za-z']+){0,3}$/.test(text.trim())
}

/**
 * 一个词形的中文释义。只有两处来源：本地（词库 + 关联的释义库）有就是有；本地没有，交给 AI 当场给一个。
 * ~~中间再问一遍国外词典站认不认这个词~~（2026-11-05 删：本地有释义就说明有这个词，没有就补，轮不到外网）。
 * dictionaryRecognized = 本地认这个词（几种词形都试时，优先用本地认的那个）
 */
async function quickLookupMeaningExact(word: string, context?: string): Promise<{ chinese: string; pos: string; phonetic: string; dictionaryRecognized: boolean } | null> {
  const local = wordStore.words.find(w => w.word.toLowerCase() === word.toLowerCase())
  const localChinese = local?.meanings?.find(m => m.chinese?.trim())
  if (localChinese) {
    return { chinese: localChinese.chinese, pos: localChinese.partOfSpeech || '', phonetic: local?.phonetic || '', dictionaryRecognized: true }
  }
  try {
    const { enrichFromLocalOnly } = await import('@/shared/core/enrichment')
    const tmp = { id: 'tmp', word, phonetic: '', meanings: [{ chinese: '', partOfSpeech: '' }] } as unknown as WordItem
    if (await enrichFromLocalOnly(tmp)) {
      const m = (tmp.meanings || []).find(x => x.chinese)
      if (m) return { chinese: m.chinese, pos: m.partOfSpeech || '', phonetic: tmp.phonetic || '', dictionaryRecognized: true }
    }
  } catch { /* 没关联释义库 */ }
  if (aiReady.value) {
    try {
      const prompt = context
        ? `这句话里出现了"${word}"："${context}"。只回答"${word}"在这句话里最贴切的中文释义，不超过6个字，不要解释、不要标点、不要引号。`
        : `只回答英语单词"${word}"最常用的中文释义，不超过6个字，不要解释、不要标点、不要引号。`
      const zh = (await askAi(prompt)).trim().replace(/^["'“”]|["'“”]$/g, '')
      if (zh && zh.length <= 20) return { chinese: zh, pos: '', phonetic: '', dictionaryRecognized: false }
    } catch { /* AI 没配好：没有释义也照样划 */ }
  }
  return null
}

async function quickLookupMeaning(word: string, context?: string): Promise<{ chinese: string; pos: string; phonetic: string; matchedForm: string } | null> {
  const candidates = lookupCandidates(word)
  const results: ({ chinese: string; pos: string; phonetic: string; dictionaryRecognized: boolean } | null)[] = []
  for (const cand of candidates) {
    results.push(await quickLookupMeaningExact(cand, context))
  }
  for (let i = 0; i < candidates.length; i++) {
    if (results[i]?.dictionaryRecognized && results[i]?.chinese) return { ...results[i]!, matchedForm: candidates[i] }
  }
  const fallbackOrder = candidates.length > 1 ? [1, 0] : [0]
  for (const i of fallbackOrder) {
    if (results[i]?.chinese) return { ...results[i]!, matchedForm: candidates[i] }
  }
  return null
}

const sentenceOffsets = computed(() => {
  const offsets: number[] = []
  let pos = 0
  for (const s of article.value?.sentences || []) {
    offsets.push(pos)
    pos += s.en.length + 1
  }
  return offsets
})

function offsetWithinEl(container: HTMLElement, node: Node, nodeOffset: number): number {
  try {
    const r = document.createRange()
    r.selectNodeContents(container)
    r.setEnd(node, nodeOffset)
    return r.toString().length
  } catch {
    return 0
  }
}

function globalOffsetOf(node: Node, nodeOffset: number): number | null {
  const el = (node.nodeType !== 1 ? node.parentElement : (node as HTMLElement)) || null
  const sentEl = el?.closest('[data-sent-idx]') as HTMLElement | null
  if (!sentEl) return null
  const sentIdx = parseInt(sentEl.dataset.sentIdx || '-1', 10)
  if (sentIdx < 0 || sentenceOffsets.value[sentIdx] === undefined) return null
  const within = offsetWithinEl(sentEl, node, nodeOffset)
  return sentenceOffsets.value[sentIdx] + within
}

function marksForSentence(i: number): ShownMark[] {
  // ~~没有划线就直接返回空~~：这一章一条都没划，别的章划过的也要跟着标（全书同色荧光）
  if (!article.value) return []
  const bStart = sentenceOffsets.value[i] ?? 0
  const text = article.value.sentences[i]?.en || ''
  const bEnd = bStart + text.length
  const out: ShownMark[] = []
  const ownMarks = article.value.marks || []
  for (const m of ownMarks) {
    // 跨句的画线：第一句从起点画到句尾，中间几句整句，最后一句画到终点
    if (m.style && m.sentIdx != null && m.sentIdx >= 0 && m.endSentIdx != null && m.endSentIdx > m.sentIdx) {
      if (i < m.sentIdx || i > m.endSentIdx) continue
      const s = i === m.sentIdx ? Math.max(0, m.localStart ?? 0) : 0
      const e = i === m.endSentIdx ? Math.min(text.length, m.endLocal ?? text.length) : text.length
      if (e > s) out.push({ start: s, end: e, id: m.id, color: m.color || 'mist', style: m.style })
      continue
    }
    if (m.sentIdx != null && m.sentIdx >= 0) {
      if (m.sentIdx !== i) continue
      let s = Math.max(0, m.localStart ?? 0)
      let e = Math.min(text.length, m.localEnd ?? 0)
      if (m.text && text.slice(s, e) !== m.text) {
        const foundIdx = text.indexOf(m.text)
        if (foundIdx >= 0) {
          s = foundIdx
          e = foundIdx + m.text.length
        }
      }
      if (e > s) out.push({ start: s, end: e, id: m.id, color: m.color || 'sand', style: m.style })
      continue
    }
    const s = Math.max(m.start, bStart)
    const e = Math.min(m.end, bEnd)
    if (e > s) out.push({ start: s - bStart, end: e - bStart, id: m.id, color: m.color || 'sand', style: m.style })
  }

  /**
   * 全书同色荧光（shared/core/bookHighlight.ts）：这本书里亲手涂过的单词、短语、句型，这一句里出现的也标上，颜色跟来源一样。
   * ~~只对单个单词、只在这一章~~（2026-12-06 用户：短语 one of 只标了一处，句型也要，整本书都要）。
   * 只影响显示，不写数据；画结构的线不跟着标。
   */
  const idx = bookHlIndex.value
  for (const x of out) {
    if (x.style) continue
    const m = ownMarks.find(k => k.id === x.id)
    // 同一个词几处颜色不一样时，按最后涂的那个颜色显示（句型那几段按句型的颜色）
    const src = m?.pattern ? idx.patterns.find(p => p.key === m.pattern) : (m ? idx.words.get(hlKey(m.text)) : undefined)
    if (src) x.color = src.color
  }
  const taken = out.filter(x => !x.style).map(x => [x.start, x.end] as [number, number])
  const skip = new Set(article.value.hlSkip || [])
  for (const hit of spreadHitsForSentence(text, i, idx, taken, skip)) {
    const id = `hl~${hit.key}@${i}:${hit.anchor}`
    spreadMarks.set(id, { key: hit.key, sentIdx: i, start: hit.anchor, text: hit.part != null ? hit.key : text.slice(hit.start, hit.end), source: hit.source, pattern: hit.part != null })
    out.push({ start: hit.start, end: hit.end, id, color: hit.color })
  }
  // 划线卡上悬停一个颜色 / 线型：先在原文上画出来看看（没点就不存）
  const pv = previewMark.value
  if (pv && i >= pv.sentIdx && i <= pv.endSentIdx) {
    const s = i === pv.sentIdx ? pv.localStart : 0
    const e = i === pv.endSentIdx ? pv.endLocal : text.length
    if (e > s) out.push({ start: s, end: e, id: PREVIEW_ID, color: pv.color, style: pv.style || undefined })
  }
  return out.sort((a, b) => a.start - b.start)
}
function zhMarksForSentence(i: number): { id: string; color: string; zhText?: string }[] {
  const bStart = sentenceOffsets.value[i] ?? 0
  const bEnd = bStart + (article.value?.sentences[i]?.en.length || 0)
  return (article.value?.marks || [])
    .filter(m => (m.sentIdx != null && m.sentIdx >= 0)
      ? m.sentIdx === i
      : (m.start < bEnd && m.end > bStart))
    .map(m => ({ id: m.id, color: m.color, zhText: m.zhText, style: m.style }))
}

function migrateMarksToSentenceAnchor() {
  const art = article.value
  if (!art?.marks?.length || !art.sentences?.length) return
  const offsets = sentenceOffsets.value
  let changed = false
  const migrated = art.marks.map(m => {
    if (m.sentIdx != null && m.sentIdx >= 0) return m // 已经是新格式
    let hitIdx = art.sentences.findIndex((s, i) => {
      const bStart = offsets[i] ?? 0
      return m.start >= bStart && m.start < bStart + s.en.length
    })
    let localStart: number, localEnd: number
    if (hitIdx >= 0) {
      const bStart = offsets[hitIdx] ?? 0
      localStart = Math.max(0, m.start - bStart)
      localEnd = Math.min(art.sentences[hitIdx].en.length, m.end - bStart)
    } else {
      const needle = (m.text || '').trim()
      if (!needle) return m
      hitIdx = art.sentences.findIndex(s => s.en.includes(needle))
      if (hitIdx < 0) return m // 实在找不到（比如整句被 AI 改写过）就先留着，不乱猜
      localStart = art.sentences[hitIdx].en.indexOf(needle)
      localEnd = localStart + needle.length
    }
    changed = true
    return { ...m, sentIdx: hitIdx, localStart, localEnd }
  })
  if (changed) {
    readerStore.saveArticle({ ...art, marks: migrated })
  }
}
watch(() => article.value?.id, () => { nextTick(migrateMarksToSentenceAnchor) }, { immediate: true })

/**
 * 以前按普通文章导进来的试题，打开时转成试题：
 * 正文重新分句，已有的译文按英文原句对回去，划线按原文重新定位，章节目录去掉。
 */
/**
 * 打开文章时：开头还带着网页公告、试卷名、答题说明，段首有题号，译文里有 AI 的批注 —— 就地修掉（只动这几处）。
 * 原来要让 Agent 一篇篇读、一篇篇改。
 */
async function tidyOpenedIfNeeded() {
  const a = article.value
  if (!a || a.isBook || !needsTidy(a)) return
  const r = tidyImportedArticle(a)
  if (!r.changes.length) return
  await readerStore.saveArticle({ ...r.article, marks: reanchorMarks(a.marks, r.article.sentences), updatedAt: new Date().toISOString() })
  toast(`《${r.article.title}》${r.changes.join('，')}`, 'info', 5000)
}

async function convertToExamIfNeeded() {
  const a = article.value
  if (!a || a.isBook || !a.rawEnglish) return
  // 从整本真题拆出来的：题目结构不是从 rawEnglish 解析的，不重排
  if (a.exam?.src === 'book') return
  // 以前整本当一篇导进来的真题：拆成书，转到它的第一章
  if (await splitWholeBook(a)) { openArticle(a.id); return }
  // 已经是试题且解析规则没变：不动。规则升级过（比如修了断行）：按新规则重排一次
  if (a.exam && (a.exam.v || 0) >= EXAM_PARSER_VERSION) return
  // 题目被 Agent / 手动改过（补了选项、改了空位）：不重排，免得改的冲掉
  if (a.exam?.edited) return
  if (!a.exam && !looksLikeExam(a.rawEnglish)) return
  const parsed = parseExamPaper(a.rawEnglish, a.title)
  const listeningOnly = !!parsed && !parsed.passage.trim() && parsed.type === 'listening' && parsed.groups.length > 0
  if (!parsed || (!parsed.passage.trim() && !listeningOnly)) return
  // 用户自己加的配图、已有的题目译文保留
  const exam = a.exam ? { ...parsed, images: a.exam.images, zh: a.exam.zh } : parsed
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const zhByEn = new Map(a.sentences.filter(s => s.zh).map(s => [norm(s.en), s.zh]))
  const sentences = (exam.passage.trim() ? examSentences(exam.passage, a.title) : [])
    .map(s => ({ ...s, zh: s.zh || zhByEn.get(norm(s.en)) || '' }))
  // 用户已经填过答案的不覆盖；网页答案栏解析出来的作为标准答案
  if (a.exam?.answerKey && !parsed.answerKey) exam.answerKey = a.exam.answerKey
  // 解析、出处、哪些答案是 AI 写的：重新解析题目时也留着（出处存的是句子原文，正文重新分句也找得回来）
  if (a.exam?.explain && !parsed.explain) exam.explain = a.exam.explain
  if (a.exam?.evidence) exam.evidence = a.exam.evidence
  if (a.exam?.aiKey && exam.answerKey === a.exam.answerKey) exam.aiKey = a.exam.aiKey
  await readerStore.saveArticle({
    ...a,
    sentences,
    chapters: undefined,
    marks: reanchorMarks(a.marks, sentences),
    exam,
    examAnswers: a.examAnswers || {},
    needsCleanup: false
  })
  if (listeningOnly) await organizeExamsQuietly()
}
// 两步串着跑：都会存这一篇，并排跑后存的会盖掉先存的
watch(() => article.value?.id, () => {
  convertToExamIfNeeded().catch(e => console.warn('[试题] 转换失败：', e))
    .then(() => tidyOpenedIfNeeded()).catch(e => console.warn('[整理开头] 失败：', e))
}, { immediate: true })

async function saveExamAnswers(v: Record<number, string>) {
  const a = article.value
  if (!a) return
  await readerStore.saveArticle({ ...a, examAnswers: v })
}
async function saveExamImages(images: string[]) {
  const a = article.value
  if (!a?.exam) return
  await readerStore.saveArticle({ ...a, exam: { ...a.exam, images } })
}
let essayTimer: ReturnType<typeof setTimeout> | null = null
function saveExamEssay(text: string) {
  // 边写边存，停笔半秒再落盘，别每敲一个字写一次库
  if (essayTimer) clearTimeout(essayTimer)
  const id = article.value?.id
  essayTimer = setTimeout(async () => {
    const a = readerStore.articles.find(x => x.id === id)
    if (a) await readerStore.saveArticle({ ...a, examEssay: text })
  }, 500)
}

/**
 * 翻译题目：题干、选项、说明、填空笔记一次送去，按原文存译文。
 * 打开试题时没译过就自动译一次（一两次请求）；之后缺的点「翻译题目」补。
 */
const examTranslating = ref(false)
const examAutoTried = new Set<string>()
async function translateExam(force = false) {
  const a = article.value
  if (!a?.exam || examTranslating.value || !aiReady.value) return
  if (!force && examAutoTried.has(a.id)) return
  examAutoTried.add(a.id)
  const todo = examTexts(a.exam).filter(t => !a.exam!.zh?.[t])
  if (!todo.length) return
  examTranslating.value = true
  try {
    const zh: Record<string, string> = { ...(a.exam.zh || {}) }
    for (let i = 0; i < todo.length; i += 30) {
      const slice = todo.slice(i, i + 30)
      const out = await aiTranslateLines(slice)
      slice.forEach((t, k) => { if (out[k]) zh[t] = out[k] })
    }
    const cur = readerStore.articles.find(x => x.id === a.id)
    if (cur?.exam) await readerStore.saveArticle({ ...cur, exam: { ...cur.exam, zh } })
  } catch (e) {
    batchMessage.value = '题目翻译失败：' + (e instanceof Error ? e.message : String(e))
  } finally {
    examTranslating.value = false
  }
}
watch(() => article.value?.exam && article.value.id, () => { translateExam(); autoTabulate() })

/* ------------------------------------------------------------------ */
/* 解析模式：AI 写答案和解析，原文里标出每题出处，两边互相跳（examExplain.ts） */
/* ------------------------------------------------------------------ */
const examPanelRef = ref<{ jumpTo: (no: number) => void } | null>(null)
/** 显示答案和解析：题目栏的眼睛和原文的 Q 标记共用。换一篇就收起，别一打开就剧透 */
const examReveal = ref(false)
/** 正在看的那道题：原文里它的出处句加深 */
const examFocusQ = ref(0)
watch(() => article.value?.id, () => { examReveal.value = false; examFocusQ.value = 0 })
const examEvidence = computed(() => {
  const a = article.value
  return a?.exam?.evidence && Object.keys(a.exam.evidence).length ? evidenceMap(a.exam, a.sentences) : null
})
const examLocatable = computed(() => [...(examEvidence.value?.byQ.keys() || [])])
function qTagsAt(i: number): { no: number; mark: string }[] {
  const a = article.value
  const nos = examReveal.value && a?.exam ? examEvidence.value?.bySent.get(i) : null
  if (!nos?.length) return []
  return nos.map(no => ({ no, mark: questionMark(a!.exam!, a!.examAnswers || {}, no) || (no === examFocusQ.value ? 'focus' : '') }))
}
function evClass(i: number): string {
  const nos = examReveal.value ? examEvidence.value?.bySent.get(i) : null
  if (!nos?.length) return ''
  return nos.includes(examFocusQ.value) ? 'ev-sent ev-focus' : 'ev-sent'
}
/** 题目那边点了「出处」或题号：原文滚到出处句（听力在只看题目时先切到对照） */
function locateQuestion(no: number) {
  const idx = examEvidence.value?.byQ.get(no)?.[0]
  if (idx == null) return
  examFocusQ.value = no
  if (!examReveal.value) examReveal.value = true
  if (isListeningExam.value && listenView.value === 'q') listenView.value = 'both'
  nextTick(() => {
    const el = (document.querySelector(`.exam-wrap > .content [data-sent-idx="${idx}"]`) || document.getElementById(`sent-${idx}`)) as HTMLElement | null
    if (el) scrollInBox(el, el.closest('.exam-wrap > .content') as HTMLElement | null)
  })
}
/**
 * 只滚原文那一栏自己：左右两栏各自滚动时用 scrollIntoView 会连整页一起滚，顶上的工具栏、录音条就被推走了。
 * 那一栏不能滚（窄屏上下叠）才退回整页滚。
 */
function scrollInBox(el: HTMLElement, box: HTMLElement | null) {
  if (box && box.scrollHeight > box.clientHeight + 4 && getComputedStyle(box).overflowY !== 'visible') {
    const r = el.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    box.scrollTo({ top: box.scrollTop + r.top - b.top - (box.clientHeight - Math.min(r.height, box.clientHeight)) / 2, behavior: 'smooth' })
  } else el.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
/** 原文里点了 Q 标记：题目栏跳到那道题 */
function pickQTag(no: number) {
  examFocusQ.value = no
  examPanelRef.value?.jumpTo(no)
}

const examExplaining = ref('')
/**
 * AI 写一篇试题的答案、解析、出处（examExplain.ts）。手动点「AI 解析」和「整理」都走这里。
 * 选项没复制下来的题跳过（判断不了）。返回写好了几题。
 */
async function explainArticle(id: string, opts: { all?: boolean; progress?: (done: number, total: number) => void } = {}): Promise<number> {
  const a = readerStore.articles.find(x => x.id === id)
  if (!a?.exam || a.exam.type === 'writing' || !aiReady.value) return 0
  const sents = explainSentences(a.sentences)
  if (!sents.length) return 0
  const nos = explainTargets(a.exam, true, !!opts.all)
  if (!nos.length) return 0
  let done = 0
  let got = 0
  opts.progress?.(0, nos.length)
  for (const c of explainChunks(a.exam, nos)) {
    const cur0 = readerStore.articles.find(x => x.id === id)
    if (!cur0?.exam) break
    const reply = await askAi(explainPrompt(cur0.exam, c, sents), EXPLAIN_SYSTEM, 6000, 180_000, true)
    const items = parseExplain(reply)
    // 等回复的时候用户可能又改了答案、划了线：拿最新的再并
    const cur = readerStore.articles.find(x => x.id === id)
    if (!cur?.exam) break
    const r = applyExplain(cur.exam, items, cur.sentences, new Set(c.nos))
    got += r.count
    await readerStore.saveArticle({ ...cur, exam: r.exam })
    done += c.nos.length
    opts.progress?.(done, nos.length)
  }
  return got
}
async function aiExplainExam() {
  const a = article.value
  if (!a?.exam || examExplaining.value || !aiReady.value) return
  if (!explainSentences(a.sentences).length) {
    batchMessage.value = a.exam.type === 'listening' ? '缺听力原文' : '缺正文'
    return
  }
  let all = false
  if (!explainTargets(a.exam, true).length) {
    if (!confirm('重新生成全部解析？')) return
    all = true
  }
  const id = a.id
  examExplaining.value = '…'
  try {
    const got = await explainArticle(id, { all, progress: (d, t) => { examExplaining.value = `${d}/${t}` } })
    if (article.value?.id === id && got) examReveal.value = true
    batchMessage.value = got ? `已生成 ${got} 题解析` : 'AI 解析为空'
  } catch (e) {
    batchMessage.value = 'AI 解析失败：' + (e instanceof AiError || e instanceof Error ? e.message : String(e))
  } finally {
    examExplaining.value = ''
  }
}

/**
 * 表格填空排成表格（examTable.ts）：模型只把笔记的第几行分到第几行第几列，不改任何字。
 * 打开有表格题的试题时自动排一次（每篇每个题组只试一次）；没配 AI 或没排成就照旧一行一行显示。
 */
const tabulatingGroup = ref<number | null>(null)
const tabulateTried = new Set<string>()
async function tabulateExamGroup(gi: number) {
  const a = article.value
  const g = a?.exam?.groups[gi]
  if (!a || !g || !aiReady.value || tabulatingGroup.value != null) return
  tabulatingGroup.value = gi
  try {
    const reply = await askAi(tabulatePrompt(g))
    const table = parseTabulate(g, reply)
    if (!table) { toast('表格整理失败'); return }
    const cur = readerStore.articles.find(x => x.id === a.id)
    if (!cur?.exam) return
    const groups = cur.exam.groups.map((x, k) => (k === gi ? { ...x, table } : x))
    await readerStore.saveArticle({ ...cur, exam: { ...cur.exam, groups } })
  } catch (e) {
    toast(e instanceof AiError ? e.message : '表格整理失败')
  } finally {
    tabulatingGroup.value = null
  }
}
async function autoTabulate() {
  const a = article.value
  if (!a?.exam || !aiReady.value) return
  for (let gi = 0; gi < a.exam.groups.length; gi++) {
    const g = a.exam.groups[gi]
    const key = `${a.id}:${gi}:${g.notes?.length || 0}`
    if (g.table?.n === g.notes?.length || !isTableGroup(g) || tabulateTried.has(key)) continue
    tabulateTried.add(key)
    if (article.value?.id !== a.id) return
    await tabulateExamGroup(gi)
  }
}

/**
 * 题目里的词：划过线的、收进这篇生词表的，在题目里也染上。
 * 题目文字不属于正文的任何一句，所以标记只用来显示，点了是查词。
 */
const examVocabWords = computed(() => {
  const a = article.value
  if (!a?.exam) return new Map<string, string>()
  const out = new Map<string, string>()
  // 基础词（to、and、you…）不跟着染：题目里的「AND/OR」不该亮
  for (const m of a.marks || []) {
    const t = (m.text || '').trim().toLowerCase()
    if (isFillMark(m) && /^[a-z][a-z'-]*$/.test(t) && !isBasicWord(t)) out.set(t, m.color)
  }
  const list = wordStore.groups.find(g => g.id === vocabTarget.value?.listId)
  if (list) {
    const ids = new Set(list.wordIds)
    for (const w of wordStore.words) if (ids.has(w.id) && !out.has(w.word.toLowerCase()) && !isBasicWord(w.word)) out.set(w.word.toLowerCase(), defaultHl.value)
  }
  return out
})
function examMarksFor(text: string) {
  const map = examVocabWords.value
  const own = (article.value?.examMarks || []).filter(m => m.text === text)
  const out: { start: number; end: number; id: string; color: string; style?: MarkStyle }[] =
    own.map(m => ({ start: m.start, end: m.end, id: 'xm:' + m.id, color: m.color, ...(m.style ? { style: m.style } : {}) }))
  if (!map.size) return out
  const re = /[A-Za-z][A-Za-z'-]*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const color = map.get(m[0].toLowerCase())
    if (color) out.push({ start: m.index, end: m.index + m[0].length, id: 'exam:' + m[0], color })
  }
  return out
}
function onExamTokenClick(payload: { text: string; isWord: boolean; markId?: string; event: MouseEvent }) {
  // 点题目上自己划的线（线本身、或右键）：出改颜色 / 线型 / 清除的菜单
  if (payload.markId?.startsWith('xm:') && !payload.isWord) {
    const id = payload.markId.slice(3)
    const m = article.value?.examMarks?.find(x => x.id === id)
    if (!m) return
    openExamMarkMenu({ text: m.text, start: m.start, end: m.end, markId: id }, payload.event.clientX, payload.event.clientY, payload.event.clientY)
    return
  }
  const word = (payload.text || '').trim()
  const el = payload.event?.target as HTMLElement | null
  if (!el || !/^[A-Za-z][A-Za-z'-]*$/.test(word)) return
  setAgentSelectionContext(word)
  hoverLookup(word, el)
}

/** 自然段：句子上有 para 标记就用；老文章没有，按原文的段落现算 */
const paragraphs = computed<number[][]>(() => {
  const a = article.value
  if (!a) return []
  return groupParagraphs(a.sentences, a.exam ? a.exam.passage : a.rawEnglish || '')
})

/* 试题默认单句对照，离开试题回到原来的版式；试题里切版式不改全局偏好 */
let layoutBeforeExam: Layout | null = null
watch(() => article.value?.id, () => {
  const isExam = !!article.value?.exam
  if (isExam && layoutBeforeExam == null) { layoutBeforeExam = layout.value; layout.value = 'sentence' }
  else if (!isExam && layoutBeforeExam != null) { layout.value = layoutBeforeExam; layoutBeforeExam = null }
}, { immediate: true })

const HL_COLORS = [
  { name: 'sand', hex: '#c9b287', label: '沙' },
  { name: 'sage', hex: '#9ab094', label: '青' },
  { name: 'mist', hex: '#94a8b8', label: '雾' },
  { name: 'rose', hex: '#c49e9e', label: '绯' },
  { name: 'lilac', hex: '#aaa0ba', label: '紫' },
  { name: 'clay', hex: '#c49480', label: '陶' }
]

const LINE_STYLES = MARK_STYLES.filter(x => x.value)
/** 选中的是句子（不是单词、三四个词的短语）：画线，不涂荧光 */
const selIsSentence = computed(() => !!pendingSel.value && !isVocabbable(pendingSel.value.text))

/*
 * 笔记里划重点：选中一段字 → 荧光或直线 / 双线 / 波浪线，颜色和正文同一套。
 * 包成 <mark class="nm …">，跨段落的选区按每段文字分别包；清除就是把选区里的 mark 拆掉。
 */
const noteMarkMenu = ref<{ x: number; y: number } | null>(null)
const noteMarkColor = ref(defaultHl.value)
const noteMarkStyle = ref<MarkStyle>('')
/** 笔记卡里画线那行用的线型：这次画的是线就用它，不然用正文上次画线的线型 */
const noteLineStyle = computed<MarkStyle>(() => noteMarkStyle.value || cardLineStyle.value)
let noteMarkRange: Range | null = null
/** 菜单这会儿是给题目用的：哪一行、行内哪一段（改已有的那条时带 markId） */
let examMarkTarget: { text: string; start: number; end: number; markId?: string } | null = null
function openExamMarkMenu(t: { text: string; start: number; end: number; markId?: string }, cx: number, top: number, bottom: number) {
  noteMarkRange = null
  examMarkTarget = t
  const m = t.markId ? article.value?.examMarks?.find(x => x.id === t.markId) : null
  if (m) { noteMarkColor.value = m.color; noteMarkStyle.value = (m.style || '') as MarkStyle }
  noteMarkMenu.value = placeMarkMenu(cx, top, bottom)
}
/**
 * 题目里选一段：在同一行题目里就弹色板（荧光、直线、双线、波浪线）。
 * 题目文字不是正文句子，原来 mouseup 只挂在正文上，题目里拖选什么都不出。
 */
function onExamSelected() {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return
  const range = sel.getRangeAt(0)
  const box = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest('.exam-t') as HTMLElement | null
  const host = box(range.startContainer)
  if (!host || host !== box(range.endContainer)) return
  const text = host.dataset.examText || ''
  const pre = document.createRange()
  pre.selectNodeContents(host)
  pre.setEnd(range.startContainer, range.startOffset)
  let start = pre.toString().length
  const picked = range.toString()
  // 页面上的字和原文对不上（多了空白）时按文字找
  if (text.slice(start, start + picked.length) !== picked) {
    const at = text.indexOf(picked.trim())
    if (at < 0) return
    start = at
  }
  const lead = picked.length - picked.trimStart().length
  const s0 = start + lead
  const e0 = s0 + picked.trim().length
  if (e0 <= s0) return
  const r = range.getBoundingClientRect()
  openExamMarkMenu({ text, start: s0, end: e0 }, r.left + r.width / 2, r.top, r.bottom)
}
async function saveExamMarks(next: NonNullable<Article['examMarks']>) {
  const a = article.value
  if (a) await readerStore.saveArticle({ ...a, examMarks: next })
}
function onNotesSelect() {
  const sel = window.getSelection()
  const el = notesEditorEl.value
  if (!sel || !el || sel.isCollapsed || !sel.toString().trim() || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return
  noteMarkRange = sel.getRangeAt(0).cloneRange()
  const r = noteMarkRange.getBoundingClientRect()
  noteMarkMenu.value = placeMarkMenu(r.left + r.width / 2, r.top, r.bottom)
  nextTick(() => {
    const m = document.querySelector('.note-mark-menu') as HTMLElement | null
    if (!m || !noteMarkMenu.value) return
    const w = m.getBoundingClientRect()
    noteMarkMenu.value = { x: Math.round(Math.min(Math.max(8, r.left + r.width / 2 - w.width / 2), window.innerWidth - w.width - 8)), y: Math.round(r.top - w.height - 8 >= 0 ? r.top - w.height - 8 : r.bottom + 8) }
  })
}
function textNodesIn(range: Range): Text[] {
  const root = range.commonAncestorContainer
  if (root.nodeType === 3) return [root as Text]
  const out: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (range.intersectsNode(n) && (n.textContent || '').trim()) out.push(n as Text)
  return out
}
function unwrapNoteMarks(range: Range) {
  const el = notesEditorEl.value
  if (!el) return
  for (const m of Array.from(el.querySelectorAll('mark.nm'))) if (range.intersectsNode(m)) m.replaceWith(...Array.from(m.childNodes))
}
function applyNoteMark(color: string, style: MarkStyle) {
  const range = noteMarkRange
  noteMarkColor.value = color
  noteMarkStyle.value = style
  if (examMarkTarget) {
    const t = examMarkTarget
    // 同一段上原来的（荧光叠线这种不同类的留着）换成新的
    const list = (article.value?.examMarks || []).filter(m =>
      m.id !== t.markId && !(m.text === t.text && m.start === t.start && m.end === t.end && !!m.style === !!style))
    list.push({ id: t.markId || `xm-${Date.now().toString(36)}`, text: t.text, start: t.start, end: t.end, color, ...(style ? { style } : {}), createdAt: new Date().toISOString() })
    void saveExamMarks(list)
    closeExamMarkMenu()
    return
  }
  if (!range) return
  unwrapNoteMarks(range)
  for (const t of textNodesIn(range)) {
    let node = t
    const s0 = node === range.startContainer ? range.startOffset : 0
    const e0 = node === range.endContainer ? range.endOffset : node.length
    if (e0 <= s0) continue
    if (e0 < node.length) node.splitText(e0)
    if (s0 > 0) node = node.splitText(s0)
    const mark = document.createElement('mark')
    mark.className = style ? `nm nm-line nm-${style} hl-${color}` : `nm nm-fill hl-${color}`
    node.replaceWith(mark)
    mark.append(node)
  }
  finishNoteMark()
}
function clearNoteMark() {
  if (examMarkTarget) {
    const t = examMarkTarget
    const list = (article.value?.examMarks || []).filter(m =>
      t.markId ? m.id !== t.markId : !(m.text === t.text && m.start < t.end && m.end > t.start))
    void saveExamMarks(list)
    closeExamMarkMenu()
    return
  }
  if (noteMarkRange) unwrapNoteMarks(noteMarkRange)
  finishNoteMark()
}
function closeExamMarkMenu() {
  examMarkTarget = null
  noteMarkMenu.value = null
  window.getSelection()?.removeAllRanges()
}
function finishNoteMark() {
  noteMarkMenu.value = null
  noteMarkRange = null
  window.getSelection()?.removeAllRanges()
  const el = notesEditorEl.value
  if (!el) return
  el.normalize()
  notesDraft.value = el.innerHTML
  saveNotes()
}

/** 编辑菜单正在改的那条划线 */
interface PendingSel { text: string; start: number; end: number; isSingleWord: boolean }
const markMenu = ref<{ x: number; y: number } | null>(null)
const editMarkMenu = ref<{ x: number; y: number; markId: string } | null>(null)
const pendingSelIsWord = ref(false)
const pendingSelDef = ref('')
const pendingSelBaseForm = ref('')
let pendingSelZhText: string | null = null // 从中文那侧点句子标记时，直接就知道对应的中文是什么，不用等AI猜
const pendingSel = ref<PendingSel | null>(null)

/*
 * 划线卡（2026-12-06 用户：长一点就不能当短语涂荧光；色板、线型挤在一起不好用，涂了荧光就画不了线）。
 * 一张卡管选中的这一段：荧光一行、画线一行，各管各的 —— 同一段字上可以既有荧光又有线，改一个不动另一个。
 *   - 长短都能涂荧光（一句之内），长短都能画线（可以跨句）；跨句时荧光那行是灰的。
 *   - 点颜色就划上，卡不关，接着可以加另一层、换颜色、换线型；悬停先在原文上画出来看。
 *   - 两行右边的 × 只去掉那一层。新划、点已有的标记，都是这一张卡。
 * 预览见对话里的「划线条预览」。
 */
interface CardRange { text: string; start: number; end: number }
interface MarkCard {
  /** 荧光那段（一句之内）；跨句、点在线的空白处时没有 */
  fill: CardRange | null
  /** 已有的荧光：真的划线 id，或全书跟着标出来的 hl~… */
  fillId: string | null
  /** 画线那段 */
  line: CardRange | null
  lineId: string | null
  /** 新划时带进 confirmMark 的查词结果（单词的释义、原形、中文） */
  word: { isWord: boolean; def: string; base: string; zh: string | null }
}
const card = ref<MarkCard | null>(null)
/** 这次画线用的颜色、线型：从设置里的默认开始，点过哪个就接着用哪个 */
const cardLineColor = ref(defaultLineColor.value)
const cardLineStyle = ref<MarkStyle>((defaultLineStyle.value || 'line') as MarkStyle)
const PREVIEW_ID = 'pv~'
const previewMark = ref<{ sentIdx: number; localStart: number; endSentIdx: number; endLocal: number; color: string; style: MarkStyle } | null>(null)

/** 全文里的位置 → 第几句、句内位置 */
function localOf(start: number, end: number) {
  const offs = sentenceOffsets.value
  const sents = article.value?.sentences || []
  let si = -1
  let ei = -1
  for (let k = 0; k < offs.length; k++) {
    if (offs[k] <= start) si = k
    if (offs[k] < end) ei = k
  }
  if (si < 0) return null
  return { si, s: start - offs[si], ei, e: Math.min(sents[ei]?.en.length ?? 0, end - offs[ei]) }
}
/** 一条划线的全文位置（markWordByText 划的没有记全文位置，按句号 + 句内位置算） */
function rangeOfMark(m: ArticleMark): CardRange | null {
  const offs = sentenceOffsets.value
  if (m.sentIdx != null && m.sentIdx >= 0 && offs[m.sentIdx] != null) {
    const start = offs[m.sentIdx] + (m.localStart ?? 0)
    const end = m.endSentIdx != null && m.endSentIdx > m.sentIdx ? offs[m.endSentIdx] + (m.endLocal ?? 0) : offs[m.sentIdx] + (m.localEnd ?? 0)
    return end > start ? { text: m.text, start, end } : null
  }
  return m.end > m.start ? { text: m.text, start: m.start, end: m.end } : null
}
/** 盖住这一段的那条线（没有就 null） */
function lineCovering(start: number, end: number): ArticleMark | null {
  for (const m of article.value?.marks || []) {
    if (!m.style) continue
    const r = rangeOfMark(m)
    if (r && r.start <= start && r.end >= end) return m
  }
  return null
}
const cardFill = computed(() => {
  const id = card.value?.fillId
  if (!id) return null
  if (isSpreadId(id)) {
    const sp = spreadMarks.get(id)
    return sp ? { id, color: sp.source.color, pattern: sp.pattern, spread: true } : null
  }
  const m = article.value?.marks?.find(x => x.id === id)
  if (!m) return null
  const src = m.pattern ? bookHlIndex.value.patterns.find(p => p.key === m.pattern) : bookHlIndex.value.words.get(hlKey(m.text))
  return { id, color: src?.color || m.color, pattern: !!m.group, spread: false }
})
const cardLine = computed(() => (card.value?.lineId ? article.value?.marks?.find(x => x.id === card.value!.lineId) || null : null))
const cardStyleNow = computed<MarkStyle>(() => (cardLine.value?.style as MarkStyle) || cardLineStyle.value)
const cardLineColorNow = computed(() => cardLine.value?.color || cardLineColor.value)

/** 选中一段之后开卡（拖选、点词、点中文那句都走这里）：这段上已经有的荧光 / 线直接接着改 */
function openCardForSelection(p: PendingSel) {
  const loc = localOf(p.start, p.end)
  const multi = !!loc && loc.ei > loc.si
  const same = (m: ArticleMark) => { const r = rangeOfMark(m); return !!r && r.start === p.start && r.end === p.end }
  const marks = article.value?.marks || []
  const range = { text: p.text, start: p.start, end: p.end }
  // 选的字在一条线里：画线那行就是那条线（换色、换线型、去掉），荧光那行涂选中的字
  const inLine = !multi ? lineCovering(p.start, p.end) : null
  card.value = {
    fill: multi ? null : range,
    fillId: marks.find(m => !m.style && same(m))?.id || null,
    line: inLine ? rangeOfMark(inLine) : range,
    lineId: inLine?.id || marks.find(m => !!m.style && same(m))?.id || null,
    word: { isWord: p.isSingleWord, def: '', base: '', zh: pendingSelZhText }
  }
}
/** 点已有的标记开卡：荧光、线一起拿出来 */
function openCardForMark(markId: string, target: HTMLElement | null) {
  const marks = article.value?.marks || []
  const real = marks.find(m => m.id === markId)
  if (real?.style) {
    // 点在线上（空格、标点、右键）：荧光那行涂点到的那个词，点在空白处就不能涂
    const word = target && /^[A-Za-z][A-Za-z'’-]*$/.test((target.textContent || '').trim()) && target.firstChild ? globalOffsetOf(target.firstChild, 0) : null
    const wt = (target?.textContent || '').trim()
    card.value = {
      fill: word != null ? { text: wt, start: word, end: word + wt.length } : null,
      fillId: null,
      line: rangeOfMark(real),
      lineId: real.id,
      word: { isWord: word != null, def: '', base: '', zh: null }
    }
    return
  }
  let fill: CardRange | null = real ? rangeOfMark(real) : null
  if (!real && isSpreadId(markId)) {
    const sp = spreadMarks.get(markId)
    const off = sp ? sentenceOffsets.value[sp.sentIdx] : undefined
    // 句型那几段不连着，没法在下面画一条线；单词 / 短语可以
    if (sp && off != null && !sp.pattern) fill = { text: sp.text, start: off + sp.start, end: off + sp.start + sp.text.length }
  }
  const line = fill ? lineCovering(fill.start, fill.end) : null
  card.value = {
    fill,
    fillId: markId,
    line: line ? rangeOfMark(line) : fill,
    lineId: line?.id || null,
    word: { isWord: false, def: '', base: '', zh: null }
  }
}
/** 卡上的操作会把菜单收掉（confirmMark、deleteMark 都会）：做完放回原处，卡不关 */
async function keepCard(fn: () => Promise<void> | void) {
  const pos = markMenu.value || editMarkMenu.value
  previewMark.value = null
  await fn()
  // 卡还在（没被关掉）就放回原处
  if (pos && card.value) {
    editMarkMenu.value = null
    markMenu.value = pos
  }
}
function feedPending(r: CardRange, c: MarkCard) {
  pendingSel.value = { text: r.text, start: r.start, end: r.end, isSingleWord: /^[A-Za-z']+$/.test(r.text) }
  pendingSelIsWord.value = c.word.isWord && pendingSel.value.isSingleWord
  pendingSelDef.value = c.word.def
  pendingSelBaseForm.value = c.word.base
  pendingSelZhText = c.word.zh
}
function cardSetFill(color: string) {
  const c = card.value
  if (!c || (!c.fill && !c.fillId)) return
  return keepCard(async () => {
    if (c.fillId) { await setMarkColor(c.fillId, color); return }
    const r = c.fill!
    feedPending(r, c)
    await confirmMark(color)
    const made = (article.value?.marks || []).find(m => !m.style && m.start === r.start && m.end === r.end)
    if (card.value) card.value = { ...card.value, fillId: made?.id || null }
  })
}
function cardSetLine(style: MarkStyle, color: string) {
  const c = card.value
  if (!c?.line || !style) return
  cardLineStyle.value = style
  cardLineColor.value = color
  return keepCard(async () => {
    const cur = cardLine.value
    if (cur) {
      if (cur.style !== style) await setMarkStyle(cur.id, style)
      if (cur.color !== color) await setMarkColor(cur.id, color)
      return
    }
    const r = c.line!
    feedPending(r, c)
    await confirmMark(color, false, style)
    const made = (article.value?.marks || []).find(m => !!m.style && m.start === r.start && m.end === r.end)
    if (card.value) card.value = { ...card.value, lineId: made?.id || null }
  })
}
/** 右键线型：设成默认线型 */
function setDefaultLineStyle(st: MarkStyle) {
  if (st) defaultLineStyle.value = st as 'line' | 'double' | 'wave'
}
/** × ：只去掉这一层（全书跟着标的那处只去掉这一处） */
function cardClear(which: 'fill' | 'line') {
  const c = card.value
  const id = which === 'fill' ? c?.fillId : c?.lineId
  if (!c || !id) return
  return keepCard(async () => {
    await deleteMark(id)
    if (card.value) card.value = which === 'fill' ? { ...card.value, fillId: null } : { ...card.value, lineId: null }
  })
}
/** 悬停预览：这一层还没划的时候，先在原文上画出来 */
function previewCard(which: 'fill' | 'line', color: string, style: MarkStyle = '') {
  const c = card.value
  const r = which === 'fill' ? (c?.fillId ? null : c?.fill) : (c?.lineId ? null : c?.line)
  const loc = r ? localOf(r.start, r.end) : null
  previewMark.value = loc ? { sentIdx: loc.si, localStart: loc.s, endSentIdx: loc.ei, endLocal: loc.e, color, style: which === 'fill' ? '' : style } : null
}
function cardCopy() {
  const c = card.value
  const t = c?.fill?.text || c?.line?.text || (c?.fillId ? spreadMarks.get(c.fillId)?.text : '')
  if (t) navigator.clipboard?.writeText(t).catch(() => {})
  closeFloatingMenus()
}
async function cardGrammar() {
  const c = card.value
  if (!c || !aiReady.value) return
  const id = c.fillId || c.lineId
  const r = c.fill || c.line
  if (id) { closeFloatingMenus(); await analyzeMarkGrammar(id); return }
  if (!r) return
  // 还没划的：先划上（单词荧光、句子画线）再分析，分析挂在笔记里这条下面
  feedPending(r, c)
  card.value = null
  markMenu.value = null
  await analyzeSentenceGrammar()
}

/**
 * 摆放标记菜单。
 *
 * 宽高原来是写死的（MENU_H = 140、按宽 200 算左移 100）。菜单实际比这矮或窄时，
 * 就会悬在离选中的词很远的地方 —— 这就是「弹框离单词太远」。
 * 这里先按估计值放一个初始位置，渲染出来之后再量真实尺寸重新贴紧（见 refineMarkMenu）。
 */
function placeMarkMenu(centerX: number, top: number, bottom: number): { x: number; y: number } {
  const GUESS_H = 120
  const GUESS_W = 200
  const MARGIN = 8
  const x = Math.min(Math.max(8, centerX - GUESS_W / 2), window.innerWidth - GUESS_W - 8)
  if (top - GUESS_H - MARGIN >= 0) return { x, y: top - GUESS_H - MARGIN }
  if (bottom + GUESS_H + MARGIN <= window.innerHeight) return { x, y: bottom + MARGIN }
  return { x, y: Math.max(8, Math.min(top, window.innerHeight - GUESS_H - 8)) }
}

/**
 * 渲染之后按真实尺寸贴紧选区。
 * 只能在 DOM 出来之后做 —— 之前所有位置都是拿估计值算的。
 */
async function refineMarkMenu(anchor: DOMRect, which: 'mark' | 'edit' = 'mark') {
  await nextTick()
  const el = document.querySelector('.mark-menu') as HTMLElement | null
  if (!el) return
  const r = el.getBoundingClientRect()
  const MARGIN = 8

  const centerX = anchor.left + anchor.width / 2
  const x = Math.min(Math.max(8, centerX - r.width / 2), window.innerWidth - r.width - 8)

  let y: number
  if (anchor.top - r.height - MARGIN >= 0) y = anchor.top - r.height - MARGIN
  else if (anchor.bottom + r.height + MARGIN <= window.innerHeight) y = anchor.bottom + MARGIN
  else y = Math.max(8, window.innerHeight - r.height - 8)

  const pos = { x: Math.round(x), y: Math.round(y) }
  // edit 菜单带着 markId，只更新坐标，别把它冲掉
  if (which === 'edit') {
    if (editMarkMenu.value) editMarkMenu.value = { ...editMarkMenu.value, ...pos }
  }
  else if (markMenu.value) markMenu.value = pos
}

// 设置里改了画线默认的颜色、线型：划线卡跟着换
watch(defaultLineColor, c => { cardLineColor.value = c })
watch(defaultLineStyle, st => { if (st) cardLineStyle.value = st as MarkStyle })

function showMenuForSelection() {
  const sel = window.getSelection()
  let text = sel?.toString().trim() || ''
  if (!sel || !text || sel.rangeCount === 0) return
  const range = sel.getRangeAt(0)
  let startG = globalOffsetOf(range.startContainer, range.startOffset)
  let endG = globalOffsetOf(range.endContainer, range.endOffset)
  /*
   * 起点、终点落在句子外面（中文那行、行间空白、播放按钮上）：收到选区碰到的第一句的开头、最后一句的结尾。
   * 原来这时拿选中的文字去全文里找，带上了中文就找不到，菜单不弹 —— 拖一整句经常划不上。
   */
  if (startG == null || endG == null) {
    const hit = Array.from(document.querySelectorAll<HTMLElement>('.content [data-sent-idx], .shadow-panel [data-sent-idx]'))
      .filter(el => range.intersectsNode(el))
      .map(el => Number(el.dataset.sentIdx))
      .filter(i => i >= 0 && sentenceOffsets.value[i] !== undefined)
    if (hit.length) {
      const first = Math.min(...hit)
      const last = Math.max(...hit)
      if (startG == null) startG = sentenceOffsets.value[first]
      if (endG == null) endG = sentenceOffsets.value[last] + (article.value?.sentences[last]?.en.length || 0)
    }
  }
  if (startG == null || endG == null) {
    const fullText = article.value?.sentences.map(s => s.en).join(' ') || ''
    const idx = fullText.indexOf(text)
    if (idx < 0) return
    startG = idx
    endG = idx + text.length
  }
  const start = Math.min(startG!, endG!)
  const end = Math.max(startG!, endG!)
  if (end <= start) return
  editMarkMenu.value = null
  // 跨句、带了中文的选区：文字按原文的起止重新取，只留英文
  const fullText = article.value?.sentences.map(s => s.en).join(' ') || ''
  const exact = fullText.slice(start, end).trim()
  if (exact && exact !== text && (/[\u4e00-\u9fff]/.test(text) || text.includes('\n'))) text = exact
  pendingSel.value = { text, start, end, isSingleWord: /^[A-Za-z']+$/.test(text) }
  pendingSelIsWord.value = pendingSel.value.isSingleWord
  pendingSelDef.value = ''
  pendingSelBaseForm.value = ''
  pendingSelZhText = null
  setAgentSelectionContext(text)
  openCardForSelection(pendingSel.value)
  const rect = range.getBoundingClientRect()
  markMenu.value = placeMarkMenu(rect.left + rect.width / 2, rect.top, rect.bottom)
  // 渲染后按真实尺寸再贴一次，别停在估算位置上
  refineMarkMenu(rect, 'mark')
  if (pendingSel.value.isSingleWord) {
    const wordAtLookup = text
    const context = sentenceTextAtOffset(start)
    quickLookupMeaning(wordAtLookup, context).then(meaning => {
      if (pendingSel.value?.text === wordAtLookup && meaning?.chinese) {
        pendingSelDef.value = meaning.chinese
        if (meaning.matchedForm.toLowerCase() !== wordAtLookup.toLowerCase()) pendingSelBaseForm.value = meaning.matchedForm
      }
      // 划线卡记着这次查到的释义：先画线再涂荧光时 pendingSel 已经清了，卡上的还在
      const c = card.value
      if (c?.fill?.text === wordAtLookup && meaning?.chinese) {
        card.value = { ...c, word: { ...c.word, def: meaning.chinese, base: meaning.matchedForm.toLowerCase() !== wordAtLookup.toLowerCase() ? meaning.matchedForm : '' } }
      }
    })
  }
}

function onTextSelected() {
  if (editMarkMenu.value) return // 刚点开编辑已有标记的菜单，不要被这次 mouseup 顶掉
  const sel = window.getSelection()
  if (!sel || !sel.toString().trim()) {
    if (markMenu.value) closeFloatingMenus()
    return
  }
  showMenuForSelection()
}

/**
 * 手机上长按选词不会产生 mouseup，划线菜单永远弹不出来。
 * 抬手后等系统把选区定下来（iOS/安卓都要一小会儿）再走同一套逻辑。
 */
function onTouchSelected() {
  setTimeout(() => {
    const sel = window.getSelection()
    if (sel && sel.toString().trim()) onTextSelected()
  }, 350)
}

/** 划过线的那一段：悬停也查词（单个单词才查，整句标记不弹） */
function onTokenHover(payload: { text: string; event: MouseEvent | null }) {
  const t = (payload.text || '').trim()
  if (!t || !payload.event) { cancelHoverLookup(); return }
  if (!/^[A-Za-z][A-Za-z'-]*$/.test(t)) return
  const el = payload.event.currentTarget as HTMLElement | null
  if (el) hoverLookup(t, el)
}

/**
 * 点在划线上：等一小会儿再出这条划线的菜单。
 * 在划过线的句子里拖选、双击选词时，松手那一下的 click 原来会立刻弹出整句的菜单、把选词菜单顶掉 ——
 * 句子划了线以后里面的词就再也划不了。现在有选区（拖选过）的不弹；双击的第二下取消第一下排着的菜单。
 */
let markClickTimer: ReturnType<typeof setTimeout> | null = null
function onTokenClick(payload: { text: string; isWord: boolean; markId?: string; event: MouseEvent }) {
  const { markId, event } = payload
  if (markClickTimer) { clearTimeout(markClickTimer); markClickTimer = null }
  if (markId === PREVIEW_ID) return
  if (markId) {
    if (window.getSelection()?.toString().trim() || event.detail > 1) return
    const target = event.target as HTMLElement
    markClickTimer = setTimeout(() => {
      markClickTimer = null
      if (window.getSelection()?.toString().trim()) return
      openEditMarkMenu(markId, payload.text, target, event)
    }, 240)
    return
  }
  onPlainTokenClick(event)
}

function openEditMarkMenu(markId: string, clickedText: string, target: HTMLElement, event: MouseEvent) {
    markMenu.value = null
    pendingSel.value = null
    pendingSelIsWord.value = false
    pendingSelDef.value = ''
    pendingSelZhText = null
    /**
     * 编辑菜单也贴着被点的那段标记，不再拿鼠标坐标硬摆。
     * 点在行尾时 clientX + 固定偏移会把菜单甩到很远的位置。
     */
    const hitRect = target?.getBoundingClientRect?.()
    openCardForMark(markId, target)
    editMarkMenu.value = hitRect
      ? { ...placeMarkMenu(hitRect.left + hitRect.width / 2, hitRect.top, hitRect.bottom), markId }
      : { x: Math.min(event.clientX, window.innerWidth - 190), y: event.clientY + 14, markId }
    if (hitRect) refineMarkMenu(hitRect, 'edit')
    const hitMarkText = article.value?.marks?.find(m => m.id === markId)?.text
    setAgentSelectionContext(hitMarkText || clickedText)
    /**
     * 划过线的单词点下去只出编辑菜单，看不到释义了。
     * 单个词的标记顺带把查词浮层也打开，跟没划线时一样。
     */
    const marked = (hitMarkText || clickedText || '').trim()
    if (/^[A-Za-z][A-Za-z'-]*$/.test(marked) && target) hoverLookup(marked, target)
}

function onPlainTokenClick(event: MouseEvent) {
  const el = event.target as HTMLElement
  /*
   * 跟读模式里点一句是「从这句放」，不是划线：原来点到的词顺手就被一键划线收进了生词（满篇的 to、MAN 就是这么来的）。
   * 跟读里只查词；要划线就拖选或双击。
   */
  if (el.closest('.shadow-panel')) {
    const w = (el.textContent || '').trim()
    if (/^[A-Za-z][A-Za-z'-]*$/.test(w)) hoverLookup(w, el)
    return
  }
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  nextTick(async () => {
    showMenuForSelection()
    /**
     * 一键划线（设置里开）：点一个词就用默认色划上、收进生词、进右边的划线词汇，不再先弹色板再另点星标。
     * 先等一下释义（快查，几百毫秒），右边那一条才带着中文。拖选短语仍然弹色板。
     */
    const p = pendingSel.value
    // 基础词不一键划：点 to、and 多半是点歪了，照常弹色板
    if (!quickMark.value || !p?.isSingleWord || isBasicWord(p.text)) return
    markMenu.value = null
    try {
      const m = await quickLookupMeaning(p.text, sentenceTextAtOffset(p.start))
      if (pendingSel.value === p && m?.chinese) {
        pendingSelDef.value = m.chinese
        if (m.matchedForm.toLowerCase() !== p.text.toLowerCase()) pendingSelBaseForm.value = m.matchedForm
      }
    } catch { /* 查不到释义也照样划 */ }
    if (pendingSel.value === p) await confirmMark(defaultHl.value)
  })
}

function escapeHtml(s: string): string {
  const div = document.createElement('div')
  div.textContent = s
  return div.innerHTML
}

function ensureNotesHtml(raw: string): string {
  if (!raw) return ''
  if (raw.includes('<')) return fixStaleExpand(raw)
  return `<p>${escapeHtml(raw).replace(/\n/g, '<br>')}</p>`
}
/**
 * 「详情」按钮查词时会临时改成「查询中…」并禁用。查到一半笔记被别的操作存了，
 * 这个中间状态就跟着存进了笔记 —— 再打开时按钮一直是禁用的「查询中…」，点不动（截图里 widespread 下面那条）。
 * 读笔记时把它复原成能点的「详情 ▸」。
 */
function fixStaleExpand(html: string): string {
  const fixed = html.replace(/\s*<button([^>]*class="note-expand-btn"[^>]*)>([^<]*)<\/button>/g, (_m, attrs: string, label: string) => {
    let a = attrs.replace(/\sdisabled(="[^"]*")?/g, '')
    if (!/\stitle=/.test(a)) a += ' title="详情"'
    // 旧写法「详情 ▸」「详情 ▾」换成箭头；查到一半存下来的「查询中…」「…」复原
    const lab = /▾/.test(label) ? '▾' : '▸'
    return `<button${a}>${lab}</button>`
  })
  /**
   * 以前箭头放在一行末尾（「• contribute：贡献；捐献 详情 ▸」），笔记栏一窄就被挤到下一行行首，
   * 看着像下一个词的、点错。读笔记时挪到单词后面：「• contribute▸：贡献；捐献」。
   * 一个 <p> 里挤了好几条（中间 <br>）的也逐条挪。
   */
  return fixed.replace(/<p>([\s\S]*?)<\/p>/g, (m, inner: string) => {
    if (!inner.includes('note-expand-btn') || !inner.includes('note-mark-link')) return m
    const moved = inner.replace(
      /(<a [^>]*class="note-mark-link"[^>]*>[\s\S]*?<\/a>)((?:(?!<a |<br|<button)[\s\S])*?)(<button[^>]*class="note-expand-btn"[^>]*>[^<]*<\/button>)/g,
      (_x, link: string, mid: string, btn: string) => link + btn + mid.replace(/\s+$/, '')
    )
    return `<p>${moved}</p>`
  })
}

/**
 * 默认高亮色。
 *
 * 划线时点哪个色块用哪个；不点、或从「收藏单词」这类入口进来的，用这里定的默认色。
 * 之前默认色是写死的 'mist'，想换得改代码。
 */
// 和设置页共用一份（highlightPref.ts）：设置里换了默认色，这里马上用新的


/**
 * 在译文里找这个词对应的中文。
 *
 * 有它，中文那侧才只染对应的那几个字。释义常写成「突然；忽然」这种，
 * 逐个去译文里找，命中哪个用哪个；都找不到就不染（不硬凑）。
 * 手动划线和「收藏」两条路共用这一个。
 */
function findZhForWord(word: string, zhSent: string): string {
  if (!word || !zhSent) return ''
  const entry = wordStore.words.find(x => x.word.toLowerCase() === word.toLowerCase())
  for (const m of entry?.meanings || []) {
    for (const piece of (m.chinese || '').split(/[；;，,、/]/)) {
      const t = piece.trim()
      if (t.length >= 2 && zhSent.includes(t)) return t
    }
  }
  return ''
}

/**
 * 笔记里那一条词条长什么样。
 *
 * 划线和「收进生词本」必须产出**同一种**条目 —— 收藏本来就是划线的快捷方式，
 * 只是只能整词、不能划短语。之前收藏那条只放了个光秃秃的词链接，
 * 没有释义也没有「详情」按钮，两边看着像两个功能。
 */
/** 画线句子在笔记里的一条：整句、带着和正文一样的线 */
function sentNoteLine(markId: string, text: string, sentIdx: number, localStart: number, style: string, color: string): string {
  const link = `<a href="#" class="note-mark-link" data-art="${article.value?.id || ''}" data-sent-idx="${sentIdx}" data-mark="${markId}"><span class="ns-line ns-${style} hl-${color}">${escapeHtml(text)}</span></a>`
  return `<p class="note-sent" data-local-start="${Math.max(0, localStart)}">${link}</p>`
}
/** 画线换了颜色、线型：笔记里那一条跟着换 */
function refreshSentNote(markId: string) {
  const m = article.value?.marks?.find(x => x.id === markId)
  if (!m?.style || !notesDraft.value.includes(`data-mark="${markId}"`)) return
  const box = document.createElement('div')
  box.innerHTML = notesDraft.value
  const span = box.querySelector(`[data-mark="${markId}"] .ns-line`)
  if (!span) return
  span.className = `ns-line ns-${m.style} hl-${m.color}`
  notesDraft.value = box.innerHTML
  syncNotesEditorFromDraft()
  saveNotes()
}
function vocabNoteLine(displayText: string, sentIdx: number, def = '', withExpand = true): string {
  const link = `<a href="#" class="note-mark-link" data-art="${article.value?.id || ''}" data-sent-idx="${sentIdx}">${escapeHtml(displayText)}</a>`
  const expand = withExpand ? `<button class="note-expand-btn" data-word="${escapeHtml(displayText)}" title="详情">▸</button>` : ''
  return def ? `<p>• ${link}${expand}：${escapeHtml(def)}</p>` : `<p>• ${link}${expand}</p>`
}

/**
 * 按词划线（不依赖当前选区）。
 *
 * 「收进生词本」是从查词弹窗点的，那时没有选区，走不了 confirmMark。
 * 这里自己到正文里找这个词第一次出现的位置，建一条标记 ——
 * 收藏完页面上能看见，笔记里也留一条，不再是点了没反应。
 */
/**
 * 取消划线：把标记和笔记里那一条一起去掉。
 *
 * 收藏之前是单向的，点了就没法反悔 —— 划错一个词只能自己去笔记里删。
 */
/**
 * 这本书里收藏过这个词没有（查词浮层的星标看它）：这本书哪一章亲手涂过它的荧光就算。
 * 原形、实际词形都认（arrive / arrives）。不在书里的单篇只看它自己。
 * ~~看词库里的 status~~（2026-12-06 用户：别的文章收过、词库里有的词在这本书里不算收藏过，
 * 星不该亮着、要先取消再收藏才能划线；应该没有星，直接点星就收藏、划上）。
 */
function wordKeysOf(text: string): Set<string> {
  const k = hlKey(text)
  return new Set([k, ...lookupCandidates(k).map(x => x.toLowerCase())])
}
function bookOrSelf(): Article[] {
  const list = bookHlArticles()
  return list.length ? list : (article.value ? [article.value] : [])
}
function sameWordAs(m: ArticleMark, want: Set<string>): boolean {
  if (!isFillMark(m) || m.group) return false
  for (const k of wordKeysOf(m.text)) if (want.has(k)) return true
  return false
}
function collectedInBook(word: string, surface = ''): boolean {
  const want = new Set([word, surface].filter(Boolean).map(hlKey))
  if (!want.size) return false
  return bookOrSelf().some(c => (c.marks || []).some(m => !isAutoMark(m) && sameWordAs(m, want)))
}

/**
 * 取消收藏（查词浮层再点一下星）：这本书里这个词的荧光都撤掉，这一章笔记里那条也删。
 * 词库：只有这本书里收进来的（来源是这本书的某一章）才改回未收藏，别处收的不动。
 */
async function unmarkWordByText(word: string, surface = '') {
  const a = article.value
  if (!a || !word) return
  const want = new Set([word, surface].filter(Boolean).map(hlKey))
  const gone = (a.marks || []).filter(m => sameWordAs(m, want))
  for (const c of bookOrSelf()) {
    if (c.id === a.id) continue
    const rest = (c.marks || []).filter(m => !sameWordAs(m, want))
    if (rest.length !== (c.marks || []).length) await readerStore.saveArticle({ ...c, marks: rest })
  }
  if (gone.length) {
    await readerStore.saveArticle({ ...a, marks: (a.marks || []).filter(m => !gone.includes(m)) })
    // 笔记里对应那条也删掉，不然笔记和正文对不上
    const texts = gone.map(m => m.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    const entries = getVocabEntries(notesDraft.value).filter(e => !texts.some(t => new RegExp(`>${t}</a>`, 'i').test(e.entryHtml)))
    notesDraft.value = setVocabEntries(notesDraft.value, entries)
    syncNotesEditorFromDraft()
    stashNotePage()
    await readerStore.saveArticle({
      ...article.value!,
      notes: chapterCount.value > 1 ? article.value!.notes : notesDraft.value,
      chapterNotes: chapterCount.value > 1 ? article.value!.chapterNotes : undefined
    })
  }
  const titles = new Set([a.title, currentBook.value?.title, ...bookChapters.value.map(c => c.title)].filter(Boolean).map(t => `阅读：${t}`))
  for (const w of wordStore.words) {
    if (w.status === 'unknown' && want.has(hlKey(w.word)) && titles.has((w.source || '').trim())) {
      try { await wordStore.updateWordFields(w.id, { status: 'unmarked' } as any) } catch { /* 不影响取消 */ }
    }
  }
}

/**
 * 按词划线。
 *
 * @param word 词典给的原形，比如 arrive
 * @param surface 你实际点的那个词形，比如 arrives。没有就只用原形找
 */
async function markWordByText(word: string, surface = '') {
  const a = article.value
  if (!a || !word) return
  const w = word.trim()
  if (!w) return

  // 这一章已经亲手划过就不重复划（自动划上的、别的章划的不算：点星就在这一章划上、记进这一章笔记）
  const want = new Set([w, surface].filter(Boolean).map(hlKey))
  if ((a.marks || []).some(m => !isAutoMark(m) && sameWordAs(m, want))) return

  /**
   * 原形和实际词形都要试。
   *
   * 收藏是从查词弹窗点的，那里给的是**原形**（arrive），
   * 而文章里写的是变形（arrives / arrived）—— 只按原形找就匹配不到，
   * 直接 return，表现就是"有的单词收藏不进去"。
   * 再退一步用前缀匹配兜住 -s/-ed/-ing 这类常见变化。
   */
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const tries = [surface.trim(), w].filter(Boolean).map(t => new RegExp(`\\b${esc(t)}\\b`, 'i'))
  if (w.length >= 4) tries.push(new RegExp(`\\b${esc(w)}(?:s|es|ed|d|ing)\\b`, 'i'))

  let sentIdx = -1
  let localStart = -1
  let hitLen = 0
  outer:
  for (const re of tries) {
    for (let i = 0; i < a.sentences.length; i++) {
      const hit = re.exec(a.sentences[i].en || '')
      // 命中的长度要按实际匹配到的词形算：原形 endure 命中 endures 时，
      // 按原形长度截就会划出半个词（endure|s），标记位置和文字都是错的
      if (hit) { sentIdx = i; localStart = hit.index; hitLen = hit[0].length; break outer }
    }
  }
  if (sentIdx < 0) {
    // 正文里没有、只在题目里出现的词：不造标记，但照样收进这篇的生词表
    if (a.exam) await autoCollectMarkAsVocab(w)
    return
  }

  const shown = a.sentences[sentIdx].en.slice(localStart, localStart + hitLen)

  /**
   * 找出这个词对应的中文，存进 zhText。
   *
   * 有它，中文那侧才只染对应的那几个字；没有的话要么整句糊上高亮（旧行为，很难看），
   * 要么干脆不染（我上一版，等于丢了功能）。
   * 释义可能是「突然；忽然」这种带分隔符的，逐个去译文里找，命中哪个用哪个。
   */
  const zhHit = findZhForWord(w, a.sentences[sentIdx].zh || '')

  const mark = {
    id: `mk-${Date.now().toString(36)}`,
    text: shown,
    sentIdx,
    localStart,
    localEnd: localStart + hitLen,
    start: 0,
    end: 0,
    color: defaultHl.value,
    note: '',
    zhText: zhHit || undefined,
    createdAt: new Date().toISOString()
  }
  // 打开时自动划上的同一个词换成这条亲手划的（不然同一处叠两条）
  await readerStore.saveArticle({ ...a, marks: [...(a.marks || []).filter(m => !(isAutoMark(m) && sameWordAs(m, want))), mark] })

  /**
   * 划线就当收藏：查词浮层的星标看的是词库里的 status，
   * 划过线却不改 status 的话，星星是灭的，看着像"划了但没收"。
   */
  const hit = wordStore.words.find(x => x.word.toLowerCase() === w.toLowerCase())
  if (hit && hit.status !== 'unknown') {
    try { await wordStore.updateWordFields(hit.id, { status: 'unknown' } as any) } catch { /* 不影响划线 */ }
  }

  // 释义从词库里取，跟手动划线拿到的是同一份
  const entry = wordStore.words.find(x => x.word.toLowerCase() === w.toLowerCase())
  const def = entry?.meanings?.find(m => m.chinese)?.chinese || ''

  /**
   * 统计到这篇文章的词表，走跟手动划线同一个函数。
   *
   * 项目里本来就有 autoCollectMarkAsVocab：它会自动建「文件夹 → 文章」两级词表，
   * 词进库、进文章表、进父级表一次做完。
   * 我上一版没找到它，自己写了套并行的 fileIntoVocabBook，
   * 结果两条入口进来的词归属不一致 —— 已经删掉，统一走这个。
   */
  await autoCollectMarkAsVocab(shown)
  notesDraft.value = insertVocabEntry(
    notesDraft.value,
    vocabNoteLine(entry?.word || shown, sentIdx, def, true),
    sentIdx
  )
  syncNotesEditorFromDraft()
  stashNotePage()
  await readerStore.saveArticle({
    ...article.value!,
    notes: chapterCount.value > 1 ? article.value!.notes : notesDraft.value,
    chapterNotes: chapterCount.value > 1 ? article.value!.chapterNotes : undefined
  })
}

async function confirmMark(color = defaultHl.value, skipNotesLine = false, style: MarkStyle = '') {
  if (!pendingSel.value || !article.value) return
  const { text, start, end } = pendingSel.value
  /**
   * 从中文那侧划的能直接知道对应中文；从英文那侧划的没有，
   * 之前就一直没有 zhText —— 于是中文栏怎么都不跟着高亮。
   * 这里补一次查找。
   */
  const knownZhText = pendingSelZhText
  const wasWord = pendingSelIsWord.value
  const wordDef = pendingSelDef.value
  const baseForm = pendingSelBaseForm.value
  markMenu.value = null
  pendingSel.value = null
  pendingSelIsWord.value = false
  pendingSelDef.value = ''
  pendingSelBaseForm.value = ''
  pendingSelZhText = null
  window.getSelection()?.removeAllRanges()

  // 同一段字上荧光和画线可以各有一条：找已有的只找同一类
  const existed = (article.value.marks || []).find(m => m.start === start && m.end === end && !!m.style === !!style)
  const markId = existed?.id || `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const offsets = sentenceOffsets.value
  const anchorIdx = (article.value.sentences || []).findIndex((s, i) => {
    const bStart = offsets[i] ?? 0
    return start >= bStart && start < bStart + s.en.length + 1
  })
  const anchorBStart = anchorIdx >= 0 ? (offsets[anchorIdx] ?? 0) : 0
  let localStart = anchorIdx >= 0 ? Math.max(0, start - anchorBStart) : 0
  let localEnd = anchorIdx >= 0
    ? Math.min(article.value.sentences[anchorIdx].en.length, end - anchorBStart)
    : 0
  // 画线跨了句：记下最后一句和终点（荧光不跨句）
  let endIdx = anchorIdx
  if (style && anchorIdx >= 0) {
    for (let k = anchorIdx + 1; k < offsets.length; k++) if (offsets[k] < end) endIdx = k; else break
  }
  const multi = endIdx > anchorIdx
  const endLocal = multi ? Math.min(article.value.sentences[endIdx].en.length, end - offsets[endIdx]) : undefined
  if (anchorIdx >= 0 && !multi) {
    const sentText = article.value.sentences[anchorIdx].en
    if (sentText.slice(localStart, localEnd) !== text) {
      const foundIdx = sentText.indexOf(text)
      if (foundIdx >= 0) {
        localStart = foundIdx
        localEnd = foundIdx + text.length
      }
    }
  }
  // 画线差不多盖住整句：中文整句也画上
  const anchorSent = anchorIdx >= 0 ? article.value.sentences[anchorIdx] : null
  const wholeZh = style && !multi && anchorSent?.zh && (localEnd - localStart) >= anchorSent.en.trim().length * 0.8 ? anchorSent.zh : ''
  const marks = existed
    ? (article.value.marks || []).map(m => (m.id === existed.id ? { ...m, color, ...(style ? { style } : {}) } : m))
    : [
        ...(article.value.marks || []),
        {
          id: markId, text, start, end, sentIdx: anchorIdx, localStart, localEnd, color, note: '',
          ...(style ? { style } : {}),
          ...(multi ? { endSentIdx: endIdx, endLocal } : {}),
          zhText: knownZhText
            || wholeZh
            || (anchorIdx >= 0 && !style ? findZhForWord(text, article.value.sentences[anchorIdx]?.zh || '') : '')
            || undefined,
          createdAt: new Date().toISOString()
        }
      ]
  await readerStore.saveArticle({ ...article.value, marks })
  /*
   * 句子画线：不收词，但记进笔记 —— 整句一条，样子和正文里的线一样，下面可以接着写这句的知识点、语法分析。
   * ~~画结构的线只画、不进笔记~~（2026-11-21 用户：句子划线也要直接记到右边笔记页）
   */
  if (style) {
    if (existed) refreshSentNote(existed.id)
    else if (!skipNotesLine && anchorIdx >= 0) {
      notesDraft.value = insertVocabEntry(notesDraft.value, sentNoteLine(markId, text, anchorIdx, localStart, style, color), anchorIdx, localStart)
      syncNotesEditorFromDraft()
      saveNotes()
    }
    return
  }

  /*
   * 句型：新涂的是 that / than / but also 这种连接词，同一句前面有同色的荧光 → 合成一个句型（so … that），
   * 全书里按句型标。连接词本身不收进生词，笔记里记一条句型。
   */
  if (!existed && anchorIdx >= 0 && !multi) {
    const cur = article.value!
    const fresh = (cur.marks || []).find(m => m.id === markId)
    const parts = fresh ? patternPartsFor(cur.marks || [], fresh, isAutoMark, cur.sentences[anchorIdx]?.en || '') : null
    if (parts) {
      const group = parts.find(p => p.group)?.group || `pg-${Date.now().toString(36)}`
      const key = patternKeyOf(parts.map(p => p.text))
      const ids = new Set(parts.map(p => p.id))
      const isNew = !parts.some(p => p.group)
      await readerStore.saveArticle({ ...cur, marks: (cur.marks || []).map(m => (ids.has(m.id) || m.group === group ? { ...m, group, pattern: key } : m)) })
      if (isNew && !skipNotesLine) {
        notesDraft.value = insertVocabEntry(notesDraft.value, vocabNoteLine(key, anchorIdx, '', false), anchorIdx)
        syncNotesEditorFromDraft()
        saveNotes()
      }
      toast(`组成句型「${key}」，这本书里同样的句型都标上了`, 'ok')
      return
    }
  }
  // 全书同一个词 / 短语：最后涂的颜色算数，别处涂过的跟着换
  if (isSpreadable(text)) await recolorBookKey(hlKey(text), color, false)

  if (!existed && !skipNotesLine) {
    notesDraft.value = insertVocabEntry(
      notesDraft.value,
      vocabNoteLine(baseForm || text, anchorIdx, wasWord ? wordDef : '', isVocabbable(text)),
      anchorIdx
    )
    syncNotesEditorFromDraft()
    saveNotes()
  }

  if (!existed && !knownZhText) findZhCounterpart(markId, text, start)
  if (!existed) {
    /**
     * 划线 = 收藏：选色划下去这一下就收进生词（星标亮），不用再去查词浮层里另点一次星。
     * 原来这条路只进词表、不改 status，星是灭的，看着像「划了但没收」。
     */
    // 收进生词只收单词和四个词以内的短语；长的（is an important part of 这种句型）只记笔记
    if (isVocabbable(text)) await autoCollectMarkAsVocab(text)
    if (wasWord) {
      const hit = lookupCandidates(baseForm || text).map(c => wordStore.words.find(x => x.word.toLowerCase() === c.toLowerCase())).find(Boolean)
      if (hit && hit.status !== 'unknown') { try { await wordStore.updateWordFields(hit.id, { status: 'unknown' } as any) } catch { /* 不影响划线 */ } }
    }
  }
}

function onZhSentenceClick(i: number, event: MouseEvent) {
  if (!article.value) return
  const sentence = article.value.sentences[i]
  const bStart = sentenceOffsets.value[i] ?? 0
  const bEnd = bStart + sentence.en.length
  editMarkMenu.value = null
  pendingSel.value = { text: sentence.en, start: bStart, end: bEnd, isSingleWord: false }
  pendingSelIsWord.value = false
  pendingSelDef.value = ''
  pendingSelZhText = sentence.zh || null
  setAgentSelectionContext(sentence.zh ? `${sentence.en}\n${sentence.zh}` : sentence.en)
  openCardForSelection(pendingSel.value)
  markMenu.value = placeMarkMenu(event.clientX, event.clientY - 4, event.clientY + 4)
}

async function findZhCounterpart(markId: string, enText: string, globalStart: number) {
  if (!aiReady.value || !article.value) return
  const offs = sentenceOffsets.value
  let sentIdx = 0
  for (let i = 0; i < offs.length; i++) {
    if (offs[i] <= globalStart) sentIdx = i
    else break
  }
  const sentence = article.value.sentences[sentIdx]
  if (!sentence?.zh) return
  try {
    const result = await askAi(
      `英文原句："${sentence.en}"\n对应中文译文："${sentence.zh}"\n英文原句里被标记的这一小段是："${enText}"\n请只回复中文译文里跟这一小段英文对应的那个具体片段（必须是中文译文里逐字存在的一段连续文字，不要加引号、不要解释、不要标点符号前后缀，找不到精确对应就回复"无"）。`
    )
    const zhSnippet = result.trim().replace(/^["「『]|["」』]$/g, '')
    if (zhSnippet && zhSnippet !== '无' && sentence.zh.includes(zhSnippet) && zhSnippet.length < sentence.zh.length) {
      const article2 = readerStore.current
      if (!article2) return
      const marks2 = (article2.marks || []).map(m => (m.id === markId ? { ...m, zhText: zhSnippet } : m))
      await readerStore.saveArticle({ ...article2, marks: marks2 })
    }
  } catch {
  }
}

async function analyzeSentenceGrammar() {
  if (!pendingSel.value || !article.value || !aiReady.value) return
  const text = pendingSel.value.text
  // 句子画线（菜单里选的颜色、设置里的线型）并记进笔记，分析挂在那句下面；单词照旧荧光
  if (selIsSentence.value) await confirmMark(cardLineColor.value, false, cardLineStyle.value)
  else await confirmMark(defaultHl.value)
  const justCreated = (article.value.marks || []).slice().reverse().find(m => m.text === text)
  await grammarNote(text, justCreated?.sentIdx ?? -1, justCreated?.id)
}

/** 已经划过线的：菜单里照样能复制、语法分析（原来点开已有的划线只有颜色和删除） */
function copyMarkText(id: string) {
  const t = article.value?.marks?.find(m => m.id === id)?.text || spreadMarks.get(id)?.text
  if (t) navigator.clipboard?.writeText(t).catch(() => {})
  editMarkMenu.value = null
}
async function analyzeMarkGrammar(id: string) {
  const m = article.value?.marks?.find(x => x.id === id)
  const sp = spreadMarks.get(id)
  editMarkMenu.value = null
  if (m?.text && aiReady.value) await grammarNote(m.text, m.sentIdx ?? -1, m.id)
  else if (sp && aiReady.value) await grammarNote(sp.text, sp.sentIdx)
}

/** 语法分析记进笔记：先写一行「分析中…」，AI 回来换成讲解 */
async function grammarNote(text: string, sentIdx: number, markId?: string) {
  if (!article.value) return
  /*
   * 笔记里有这句（画线的句子）或这个词的一条：分析挂在它下面。
   * 原来一律接在笔记最后，跟它讲的那句隔着一整页。
   */
  const lower = text.trim().toLowerCase()
  const isMine = (e: NoteEntry) => (markId && e.head.includes(`data-mark="${markId}"`)) || (e.sentIdx === sentIdx && entryWord(e).toLowerCase() === lower)
  const gid = `g${Date.now().toString(36)}`
  const loading = `<p class="note-grammar" data-gid="${gid}">语法分析中…</p>`
  const attached = appendUnderEntry(notesDraft.value, isMine, loading)
  if (attached != null) {
    notesDraft.value = attached
    syncNotesEditorFromDraft()
    saveNotes()
    let done = ''
    try {
      const result = await askAi(`请对下面这句英语的语法结构做简明讲解（句子成分、从句类型、特殊语法点等），用中文说明，2-4句话，不要客套话：\n\n${text}`)
      done = `<div class="note-grammar">${escapeHtml(result).replace(/\n/g, '<br>')}</div>`
    } catch (e) {
      done = `<p class="note-grammar">${escapeHtml(e instanceof AiError ? e.message : '分析失败')}</p>`
    }
    const box = document.createElement('div')
    box.innerHTML = notesDraft.value
    const slot = box.querySelector(`[data-gid="${gid}"]`)
    if (slot) { slot.outerHTML = done; notesDraft.value = box.innerHTML }
    else notesDraft.value = appendUnderEntry(notesDraft.value, isMine, done) ?? notesDraft.value + done
    syncNotesEditorFromDraft()
    saveNotes()
    return
  }
  const shownText = text.length > 40 ? text.slice(0, 40) + '…' : text
  const linkedText = `<a href="#" class="note-mark-link" data-art="${article.value?.id || ''}" data-sent-idx="${sentIdx}">${escapeHtml(shownText)}</a>`
  const loadingLine = `<p>• 语法分析：${linkedText}（分析中…）</p>`
  notesDraft.value = notesDraft.value + loadingLine
  syncNotesEditorFromDraft()
  saveNotes()
  try {
    const result = await askAi(`请对下面这句英语的语法结构做简明讲解（句子成分、从句类型、特殊语法点等），用中文说明，2-4句话，不要客套话：\n\n${text}`)
    const doneLine = `<p>• 语法分析：${linkedText}</p><div class="note-word-detail">${escapeHtml(result).replace(/\n/g, '<br>')}</div>`
    notesDraft.value = notesDraft.value.includes(loadingLine) ? notesDraft.value.replace(loadingLine, doneLine) : notesDraft.value + doneLine
  } catch (e) {
    const failLine = `<p>• 语法分析：${linkedText}（${escapeHtml(e instanceof AiError ? e.message : '分析失败，请稍后重试')}）</p>`
    notesDraft.value = notesDraft.value.includes(loadingLine) ? notesDraft.value.replace(loadingLine, failLine) : notesDraft.value + failLine
  }
  syncNotesEditorFromDraft()
  saveNotes()
}

/**
 * 收藏过的词（生词本里「不认识」的，查词浮层星标是亮的那些）：打开一章时在这一章里也划上、笔记里也记一条。
 * 原来只在点星的那一刻划一次 —— 换到别的章，星是亮的、正文没线、笔记没有，要先点掉再点一次才划得上。
 * 每个词在这一篇划第一次出现的地方；手动删掉的记在 autoMarkSkip，不再划回来。
 */
/*
 * 2026-11-21 改口径：~~词库里 status = unknown 的都算收藏~~ —— 练习里错两次的词也是 unknown（听写错个 to 就算），
 * 打开哪章都给划上，用户截图里 to / and / MAN 满篇荧光。现在只认阅读里来的：
 *   - 在阅读里收藏的（查词浮层点星、划线收进来的，词条来源写着「阅读…」）
 *   - 同一本书别的章亲手划过的（自动划上去的不算，不然一个误划会一章传一章）
 * 基础词一律不算。
 */
const collectedMap = computed(() => {
  const m = new Map<string, string>()
  const add = (raw: string) => {
    const t = (raw || '').trim()
    if (!t || !isVocabbable(t) || isBasicWord(t) || m.has(t.toLowerCase())) return
    m.set(t.toLowerCase(), t)
  }
  /*
   * 只认在这本书里收的（词条来源是「阅读：<这本书某一章的标题>」）。
   * ~~阅读里收的都算~~（2026-12-06 用户：荧光只在这本书之内跟着标，其他的书不触发）。
   */
  const titles = new Set([article.value?.title, currentBook.value?.title, ...bookChapters.value.map(c => c.title)].filter(Boolean).map(t => `阅读：${t}`))
  for (const w of wordStore.words) if (w.status === 'unknown' && titles.has((w.source || '').trim())) add(w.word)
  for (const c of bookChapters.value) {
    if (c.id === article.value?.id) continue
    for (const mk of c.marks || []) if (isFillMark(mk) && !isAutoMark(mk)) add(mk.text)
  }
  return m
})
/** 这段字对应的收藏词（按原形找：contributes → contribute），没有返回空 */
function collectedWordOf(text: string): string {
  for (const c of lookupCandidates(text || '')) {
    const w = collectedMap.value.get(c.toLowerCase())
    if (w) return w.toLowerCase()
  }
  return ''
}
/**
 * 清掉误划的线（每篇打开时一次）：
 *   - 基础词（to、and、MAN…）的荧光，没写过笔记的
 *   - 以前按老口径自动划上、现在已经不算学过的词（练习里错过的 walk 这种）
 * 笔记里对应的词条：下面没写东西的一起删，写过东西的留着。这一章生词分类里的这些词也拿掉。
 */
const purgedArticles = new Set<string>()
async function purgeStrayMarks(id: string) {
  const a = article.value
  // 词库还没载入时 collectedWordOf 全是空：这时不清，免得把真学过的词当误划删掉
  if (!a || a.id !== id || purgedArticles.has(id) || !a.marks?.length || !wordStore.words.length) return
  purgedArticles.add(id)
  const stray = a.marks.filter(m => isFillMark(m) && !m.group && !String(m.note || '').trim() && (
    isBasicWord(m.text) || (isAutoMark(m) && !collectedWordOf(m.text))
  ))
  if (!stray.length) return
  const gone = new Set(stray.map(m => m.text.trim().toLowerCase()))
  await readerStore.saveArticle({ ...a, marks: a.marks.filter(m => !stray.includes(m)) })
  const before = notesDraft.value
  notesDraft.value = dropNoteEntries(notesDraft.value, e => {
    const w = entryWord(e).toLowerCase()
    return gone.has(w) && !e.tail.trim() && (e.art === '' || e.art === id)
  })
  if (notesDraft.value !== before) { syncNotesEditorFromDraft(); saveNotes() }
  const t = vocabTarget.value
  if (t && t.listId !== t.rootId) {
    const list = wordStore.groups.find(g => g.id === t.listId)
    for (const w of wordStore.words) {
      if (list?.wordIds.includes(w.id) && gone.has(w.word.toLowerCase()) && isBasicWord(w.word)) {
        try { await wordStore.removeWordFromGroup(w.id, t.listId) } catch { /* 拿不掉不影响划线 */ }
      }
    }
  }
  toast(`已清除 ${stray.length} 处误划`)
}

/**
 * 全书同色荧光（shared/core/bookHighlight.ts）的来源：这本书各章亲手涂的荧光，当前这章用最新的数据。
 * 不在书里的单篇只看它自己。别的书一概不算。
 */
function bookHlArticles(): Article[] {
  const a = article.value
  if (!a || a.isBook) return []
  const list = bookChapters.value.map(c => (c.id === a.id ? a : c))
  if (!list.some(c => c.id === a.id)) list.push(a)
  return list
}
const bookHlIndex = computed(() => buildBookHlIndex(bookHlArticles(), isAutoMark))
/** 正文里跟着标出来的那几处（id 以 hl~ 开头，不是真的划线）：点了出菜单时要知道它是哪个词、来自哪一条 */
const spreadMarks = new Map<string, { key: string; sentIdx: number; start: number; text: string; source: HlSource; pattern: boolean }>()
const isSpreadId = (id?: string | null) => !!id && id.startsWith('hl~')

/** 全书里这个词（或句型）亲手涂的几处都换成同一个颜色：最后选的颜色算数 */
async function recolorBookKey(key: string, color: string, isPattern: boolean) {
  const now = new Date().toISOString()
  for (const c of bookHlArticles()) {
    const cur = c.id === article.value?.id ? article.value! : c
    let changed = false
    const marks = (cur.marks || []).map(m => {
      if (m.style) return m
      const hit = isPattern ? m.pattern === key : (!m.pattern && hlKey(m.text) === key)
      if (!hit || m.color === color) return m
      changed = true
      return { ...m, color, colorAt: now }
    })
    if (changed) await readerStore.saveArticle({ ...cur, marks })
  }
}

/** 跟着标出来的某一处：只在这一章去掉这一处（来源和别处不动） */
async function skipSpreadMark(id: string) {
  const sp = spreadMarks.get(id)
  const a = article.value
  editMarkMenu.value = null
  if (!sp || !a) return
  const k = `${sp.key}@${sp.sentIdx}:${sp.start}`
  await readerStore.saveArticle({ ...a, hlSkip: [...new Set([...(a.hlSkip || []), k])] })
}

/** 全书都去掉：这本书里这个词 / 句型涂的荧光（亲手的、自动划上的）一起删，笔记不动 */
async function removeBookKey(id: string) {
  const sp = spreadMarks.get(id)
  const real = article.value?.marks?.find(m => m.id === id)
  editMarkMenu.value = null
  const key = sp?.key || (real ? real.pattern || hlKey(real.text) : '')
  const isPattern = sp ? sp.pattern : !!real?.pattern
  if (!key) return
  const hits = (m: ArticleMark) => !m.style && (isPattern ? m.pattern === key : (!m.pattern && hlKey(m.text) === key))
  const list = bookHlArticles()
  const n = list.reduce((x, c) => x + ((c.id === article.value?.id ? article.value! : c).marks || []).filter(hits).length, 0)
  if (n > 1 && !confirm(`全书去掉「${key}」的荧光？共 ${n} 处涂过的会一起删掉（笔记不动）。`)) return
  for (const c of list) {
    const cur = c.id === article.value?.id ? article.value! : c
    if (!(cur.marks || []).some(hits)) continue
    await readerStore.saveArticle({ ...cur, marks: (cur.marks || []).filter(m => !hits(m)) })
  }
  toast(`已全书去掉「${key}」`)
}

/** 拆开句型：那几段变回各自单独的荧光（不再全书按句型标） */
async function ungroupPattern(id: string) {
  editMarkMenu.value = null
  const sp = spreadMarks.get(id)
  const artId = sp?.source.artId || article.value?.id
  const real = article.value?.marks?.find(m => m.id === id)
  const group = real?.group || (sp ? bookHlArticles().find(c => c.id === artId)?.marks?.find(m => m.id === sp.source.markId)?.group : '')
  const target = artId === article.value?.id ? article.value : bookHlArticles().find(c => c.id === artId)
  if (!group || !target) return
  await readerStore.saveArticle({
    ...target,
    marks: (target.marks || []).map(m => {
      if (m.group !== group) return m
      const { group: _g, pattern: _p, ...rest } = m
      return rest
    })
  })
}

let autoMarking = ''
async function syncCollectedMarks() {
  await outlineUpgrade
  await notesSplit
  await nextTick()
  if (article.value) await purgeStrayMarks(article.value.id)
  const a = article.value
  if (!a || a.isBook || !a.sentences?.length || autoMarking === a.id || !collectedMap.value.size) return
  autoMarking = a.id
  try {
    const done = new Set((a.autoMarkSkip || []).map(x => x.toLowerCase()))
    for (const m of a.marks || []) if (isFillMark(m)) done.add(collectedWordOf(m.text) || m.text.trim().toLowerCase())
    const phrases = [...collectedMap.value.keys()].filter(k => /\s/.test(k) && !done.has(k))
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const add: ArticleMark[] = []
    const make = (i: number, at: number, surface: string, w: string): ArticleMark => ({
      id: `mk-${Date.now().toString(36)}-${add.length}-${Math.random().toString(36).slice(2, 5)}`,
      text: surface, sentIdx: i, localStart: at, localEnd: at + surface.length, start: 0, end: 0,
      color: bookHlIndex.value.words.get(hlKey(surface))?.color || bookHlIndex.value.words.get(w)?.color || defaultHl.value,
      note: '', zhText: findZhForWord(w, a.sentences[i].zh || '') || undefined,
      auto: true, createdAt: new Date().toISOString()
    })
    a.sentences.forEach((s, i) => {
      const en = s.en || ''
      if (s.label || !/[A-Za-z]{2}/.test(en)) return
      for (const p of phrases) {
        if (done.has(p)) continue
        const hit = new RegExp(`\\b${esc(p)}\\b`, 'i').exec(en)
        if (hit) { done.add(p); add.push(make(i, hit.index, hit[0], p)) }
      }
      const tok = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g
      for (let t = tok.exec(en); t; t = tok.exec(en)) {
        const w = collectedWordOf(t[0])
        if (!w || done.has(w)) continue
        const at = t.index
        if (add.some(x => x.sentIdx === i && at < x.localEnd! && at + t![0].length > x.localStart!)) continue
        done.add(w)
        add.push(make(i, at, t[0], w))
      }
    })
    if (!add.length) return
    const cur = article.value
    if (!cur || cur.id !== a.id) return
    await readerStore.saveArticle({ ...cur, marks: [...(cur.marks || []), ...add] })
    // 笔记：这一章还没有这个词的词条才加；别的章记过的整条带过来（释义、展开过的详情都在），没有才新写一条
    const linkOf = (h: string) => (/class="note-mark-link"[^>]*>([^<]*)<\/a>/.exec(h)?.[1] || '').trim().toLowerCase()
    const elsewhere = new Map<string, string>()
    bookChapters.value.forEach((c, k) => {
      if (c.id === a.id) return
      for (const e of getVocabEntries(readNotePage(k))) {
        const w = collectedWordOf(linkOf(e.entryHtml)) || linkOf(e.entryHtml)
        if (w && !elsewhere.has(w)) elsewhere.set(w, e.entryHtml)
      }
    })
    const mine = new Set(getVocabEntries(notesDraft.value).map(e => collectedWordOf(linkOf(e.entryHtml)) || linkOf(e.entryHtml)))
    for (const m of add) {
      const w = collectedWordOf(m.text)
      if (!w || mine.has(w)) continue
      mine.add(w)
      const shown = collectedMap.value.get(w) || m.text
      const inherited = elsewhere.get(w)
      const line = inherited
        ? inherited
            .replace(/data-art="[^"]*"/, `data-art="${a.id}"`)
            .replace(/data-sent-idx="-?\d+"/, `data-sent-idx="${m.sentIdx}"`)
            .replace(/<p data-local-start="\d+">/, '<p>')
        : vocabNoteLine(shown, m.sentIdx!, wordStore.words.find(x => x.word.toLowerCase() === w)?.meanings?.find(x => x.chinese)?.chinese || '', true)
      notesDraft.value = insertVocabEntry(notesDraft.value, line, m.sentIdx!, m.localStart!)
    }
    syncNotesEditorFromDraft()
    saveNotes()
    // 收进这一章的生词分类
    for (const m of add) await autoCollectMarkAsVocab(collectedMap.value.get(collectedWordOf(m.text)) || m.text)
    toast(`已划线 ${add.length} 个学过的词`)
  } catch (e) {
    console.warn('[划线] 收藏词自动划线失败：', e)
  } finally {
    autoMarking = ''
  }
}

async function deleteMark(id: string) {
  if (!article.value) return
  if (isSpreadId(id)) return skipSpreadMark(id)
  const gone = article.value.marks?.find(m => m.id === id)
  // 句型的一段：同一组几段一起删
  const ids = new Set(gone?.group ? (article.value.marks || []).filter(m => m.group === gone.group).map(m => m.id) : [id])
  const marks = (article.value.marks || []).filter(m => !ids.has(m.id))
  // 收藏过的词是打开时自动划上的：在这一篇里删掉了就记下来，下次不再划回来
  const w = gone && isFillMark(gone) ? collectedWordOf(gone.text) : ''
  const skip = w ? [...new Set([...(article.value.autoMarkSkip || []), w])] : article.value.autoMarkSkip
  await readerStore.saveArticle({ ...article.value, marks, ...(skip ? { autoMarkSkip: skip } : {}) })
  editMarkMenu.value = null
  // 画线的句子：笔记里那条下面没写东西就一起删，写过就留着
  if (gone?.style && notesDraft.value.includes(`data-mark="${id}"`)) {
    const next = dropNoteEntries(notesDraft.value, e => e.head.includes(`data-mark="${id}"`) && !e.tail.trim())
    if (next !== notesDraft.value) { notesDraft.value = next; syncNotesEditorFromDraft(); saveNotes() }
  }
}

/**
 * 换样子：荧光 ↔ 直线 / 双线 / 波浪线。
 * 画线换成荧光就是划线收藏：进笔记、收进生词（和新划一条荧光一样）；荧光换成画线，笔记里那条留着不动。
 */
async function setMarkStyle(id: string, style: MarkStyle) {
  if (isSpreadId(id)) return
  const a = article.value
  const m = a?.marks?.find(x => x.id === id)
  if (!a || !m || (m.style || '') === style) return
  const { style: _old, ...rest } = m
  await readerStore.saveArticle({ ...a, marks: (a.marks || []).map(x => (x.id === id ? (style ? { ...rest, style } : rest) : x)) })
  if (style) refreshSentNote(id)
  if (style || !m.text) return
  const idx = m.sentIdx ?? -1
  const has = getVocabEntries(notesDraft.value).some(e => e.sentIdx === idx && e.entryHtml.includes(`>${escapeHtml(m.text)}</a>`))
  if (!has) {
    const entry = wordStore.words.find(x => x.word.toLowerCase() === m.text.toLowerCase())
    notesDraft.value = insertVocabEntry(notesDraft.value, vocabNoteLine(entry?.word || m.text, idx, entry?.meanings?.find(x => x.chinese)?.chinese || '', isVocabbable(m.text)), idx, m.localStart ?? -1)
    syncNotesEditorFromDraft()
    saveNotes()
  }
  await autoCollectMarkAsVocab(m.text)
}

async function setMarkColor(id: string, color: string) {
  if (!article.value) return
  // 跟着标出来的那一处：改的是全书这个词 / 句型的颜色
  if (isSpreadId(id)) {
    const sp = spreadMarks.get(id)
    if (sp) await recolorBookKey(sp.key, color, sp.pattern)
    return
  }
  const m = article.value.marks?.find(x => x.id === id)
  const now = new Date().toISOString()
  const marks = (article.value.marks || []).map(x => (x.id === id || (m?.group && x.group === m.group) ? { ...x, color, colorAt: now } : x))
  await readerStore.saveArticle({ ...article.value, marks })
  // 荧光：全书同一个词 / 句型跟着换成这个颜色（画线只改这一条）
  if (m && isFillMark(m)) await recolorBookKey(m.pattern || hlKey(m.text), color, !!m.pattern)
  refreshSentNote(id)
}

/** 记书签：读到哪一章就存哪一章，下次打开自动回到这里 */
let bookmarkTimer: ReturnType<typeof setTimeout> | null = null
function rememberChapter(sentenceIndex: number) {
  const a = article.value
  if (!a || (a.chapters?.length || 0) < 2) return
  if (a.lastChapter === sentenceIndex) return
  if (bookmarkTimer) clearTimeout(bookmarkTimer)
  // 翻章可能很快，攒一下再落盘
  bookmarkTimer = setTimeout(() => {
    bookmarkTimer = null
    if (article.value?.id === a.id) {
      readerStore.saveArticle({ ...article.value, lastChapter: sentenceIndex })
    }
  }, 800)
}

function jumpToChapter(sentenceIndex: number) {
  activeChapter.value = sentenceIndex
  rememberChapter(sentenceIndex)
  const idx = article.value?.chapters?.findIndex(c => c.sentenceIndex === sentenceIndex) ?? -1
  if (idx >= 0 && idx !== chapterPage.value) {
    stashNotePage()
    chapterPage.value = idx
    notesDraft.value = readNotePage(idx)
    if (notesEditorEl.value) notesEditorEl.value.innerHTML = notesDraft.value
  }
  onStudyJump(sentenceIndex)
}

/* ---------- 章内大纲（腾讯文档那种）：导航栏目录里当前这一章下面，带层级、能收起、点了跳 ---------- */
/** 收起着的大纲条目，键是「文章 id:句号」：目录里每一章的大纲都能单独收起 */
const outlineFold = ref(new Set<string>())
function toggleOutlineFold(articleId: string, si: number) {
  const k = `${articleId}:${si}`
  const next = new Set(outlineFold.value)
  if (next.has(k)) next.delete(k)
  else next.add(k)
  outlineFold.value = next
}
/** 一篇的大纲行：层级、有没有下级、是不是被上级收起了。没层级的旧章节就是平铺的一层 */
function outlineRowsOf(a: Pick<Article, 'id' | 'chapters'> | null | undefined) {
  const list = a?.chapters || []
  let hideBelow = Infinity
  return list.map((ch, k) => {
    const lv = ch.level || 1
    if (lv <= hideBelow) hideBelow = Infinity
    const hidden = lv > hideBelow
    const hasKids = (list[k + 1]?.level || 1) > lv
    const folded = hasKids && outlineFold.value.has(`${a!.id}:${ch.sentenceIndex}`)
    if (!hidden && folded) hideBelow = lv
    return { ...ch, lv, hasKids, folded, hidden }
  })
}
const outlineRows = computed(() => outlineRowsOf(article.value))
/** 跳到大纲里的一个小标题。不换版式（jumpToChapter 会切成单句对照、翻笔记页，那是旧的分章用的） */
function jumpToOutline(si: number) {
  activeChapter.value = si
  rememberChapter(si)
  if (viewSubMode.value !== 'read') viewSubMode.value = 'read'
  nextTick(() => {
    const el = document.getElementById(`sent-${si}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.classList.add('jump-flash')
    setTimeout(() => el.classList.remove('jump-flash'), 1600)
  })
}
function onOutlineClick(o: { sentenceIndex: number; level?: number }) {
  if (o.level) jumpToOutline(o.sentenceIndex)
  else jumpToChapter(o.sentenceIndex)
}
/** 目录里点别的章的小标题：先换到那一章，再跳 */
async function onTreeOutlineClick(idx: number, o: { sentenceIndex: number; level?: number }) {
  if (idx !== bookIndex.value) await gotoBookChapter(idx)
  onOutlineClick(o)
}
/** 滚动时高亮正在看的那一节：最后一个已经滚到顶部附近的小标题 */
let spyRaf = 0
function onOutlineScroll() {
  if (spyRaf || !leveledOutline.value) return
  spyRaf = requestAnimationFrame(() => {
    spyRaf = 0
    let cur: number | null = null
    for (const c of article.value?.chapters || []) {
      const el = document.getElementById(`sent-${c.sentenceIndex}`)
      if (!el) continue
      if (el.getBoundingClientRect().top <= 160) cur = c.sentenceIndex
      else break
    }
    if (cur != null && cur !== activeChapter.value) activeChapter.value = cur
  })
}
onMounted(() => document.addEventListener('scroll', onOutlineScroll, true))
onBeforeUnmount(() => document.removeEventListener('scroll', onOutlineScroll, true))

function closeFloatingMenus() {
  markMenu.value = null
  editMarkMenu.value = null
  card.value = null
  previewMark.value = null
  noteMarkMenu.value = null
  examMarkTarget = null
  pendingSel.value = null
  pendingSelIsWord.value = false
  pendingSelDef.value = ''
  pendingSelZhText = null
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') closeFloatingMenus()
}

onMounted(async () => {
  await wordStore.loadWords()
  await readerStore.loadArticles()
  organizeExamsQuietly().catch(e => console.warn('[真题整理] 失败：', e))
    .then(() => organizeCet()).catch(e => console.warn('[四六级整理] 失败：', e))
  window.addEventListener('keydown', onKeydown)
  // 旧版按章节开的生词词表、换过文件夹的词表，搬到该在的位置
  relocateReadingVocab(wordStore, readerStore).catch(e => console.warn('[生词词表] 整理失败：', e))
  unifyLegacyAudio().catch(e => console.warn('[音频] 搬迁失败：', e))
})

/**
 * 给一篇文章存音频 —— 所有入口（选择音频、拖进来、视频抽音轨、整本批量配音频、对轴时就地选）都走这里。
 *
 * 存进项目（后端 resources/media/）并核对过字节数，才往文章上记 audioUrl，返回 'project'。
 * 后端没响应时先把文件本身放在浏览器里、文章上不记 audioUrl，返回 'browser'；
 * 界面会写「仅存在本浏览器」，下次进阅读助手 unifyLegacyAudio 会再搬一次。
 *
 * 以前拖进来的、整本批量配的两条路只存浏览器，界面却同样写「已关联」，
 * 看不出哪些真的进了项目 —— 用户删掉原文件之后，换个端口就全读不到了。
 */
async function storeArticleAudio(articleId: string, blob: Blob, name: string): Promise<'project' | 'browser'> {
  const url = await uploadArticleAudio(blob, name)
  const cur = readerStore.articles.find(a => a.id === articleId)
  if (url) {
    if (cur) await readerStore.saveArticle({ ...cur, audioFileName: name, audioUrl: url })
    await clearArticleAudio(articleId)
    return 'project'
  }
  await saveArticleAudioBlob(articleId, blob, name)
  if (cur) await readerStore.saveArticle({ ...cur, audioFileName: name, audioUrl: undefined })
  return 'browser'
}

/**
 * 老方式关联的音频一次搬完（见 legacyAudio.ts）。每次进阅读助手跑一遍，没有要搬的就什么都不做。
 * 关联了文件名、却没有后端地址的文章，就是还没搬的。
 */
let legacyAudioRunning = false
async function unifyLegacyAudio() {
  if (legacyAudioRunning) return
  const pending = () => readerStore.articles.filter(a => a.audioFileName && !a.audioUrl && !a.isBook)
  if (!pending().length) return
  legacyAudioRunning = true
  let moved = 0
  try {
    const setUrl = async (id: string, url: string): Promise<boolean> => {
      const cur = readerStore.articles.find(a => a.id === id)
      if (!cur) return false
      if (!cur.audioUrl) await readerStore.saveArticle({ ...cur, audioUrl: url })
      return true
    }
    // ① 本端口名下的
    for (const a of pending()) {
      const r = await getArticleAudio(a.id, false)
      if (r.kind !== 'ok') continue
      const url = await uploadArticleAudio(r.file, a.audioFileName || r.file.name)
      if (!url) break   // 后端没起来：这次不搬
      if (await setUrl(a.id, url)) { await clearArticleAudio(a.id); moved++ }
    }
    // ② 别的端口名下的
    const rest = pending()
    const res = await recoverFromAliasPorts(rest.map(a => ({ id: a.id })), f => setUrl(f.id, f.url))
    moved += res.found.length
    const lost = pending().length
    if (moved) toast(lost ? `找回音频 ${moved} 篇 · 未找到 ${lost} 篇` : `找回音频 ${moved} 篇`, 'ok')
    if (moved && article.value?.audioUrl && !audioObjectUrl.value) await loadArticleAudio()
  } finally {
    legacyAudioRunning = false
  }
}
onBeforeUnmount(() => {
  // 离开阅读助手时把笔记存一次。光靠输入框的 @blur 不保险：
  // 直接点侧栏跳走时，失焦和卸载谁先发生并不确定
  saveNotes()
  window.removeEventListener('keydown', onKeydown)
  clearArticleQuickActions()
  readingArticleTitle.value = null
  sidePanelOpen.value = false
})

const mfaAligning = ref(false)

async function runMfaAutoAlign() {
  if (!article.value) return
  mfaAligning.value = true
  try {
    let file = await currentAudioFile()
    if (!file) {
      // 还没关联音频，就地让用户选一个，顺手存好
      const picked = await pickArticleAudioFile()
      if (!picked) { mfaAligning.value = false; return }
      await storeArticleAudio(article.value.id, picked, picked.name)
      file = picked
    }
    if (!file) throw new Error('没能读取到关联的音频文件')
    const uploaded = await be.beUploadAudio(article.value.id, file)
    if (!uploaded) throw new Error('上传音频到后端失败——确认后端启动了（backend/README.md 有步骤），且装好了 MFA/ffmpeg')
    const result = await be.beAlignAudio(article.value.id)
    if (!result) throw new Error('对齐没有返回结果')
    await readerStore.saveArticle({ ...article.value, sentences: result.sentences, audioFileName: uploaded.audioFileName })
    const hasNote = result.sentences.some((s: any) => s._alignNote)
    setLastQuickActionResult(
      !hasNote,
      hasNote ? '对齐完成，但有几句词对不上，检查一下音频和文本是否完全一致（详情在后端返回里）' : '对齐完成，跟读模式现在能放真人原声了'
    )
  } catch (e) {
    setLastQuickActionResult(false, e instanceof Error ? e.message : 'MFA自动对齐失败')
  } finally {
    mfaAligning.value = false
  }
}

const articleQuickActionsComputed = computed<ArticleQuickAction[]>(() => {
  if (!article.value) return []
  const actions: ArticleQuickAction[] = []
  actions.push({
    key: 'hardwords',
    label: '挑出这篇的难词',
    disabled: !aiReady.value,
    title: aiReady.value ? '先过一遍最可能拦住你的词' : '未配置 API Key',
    run: askHardWords
  })
  actions.push({
    key: 'notes',
    label: generatingNotes.value ? 'AI生成笔记中…' : 'AI生成学习笔记',
    disabled: generatingNotes.value || !aiReady.value,
    title: aiReady.value ? '' : '未配置 API Key',
    run: generateNotes
  })
  if (needsTranslation.value) {
    actions.push({
      key: 'translate',
      label: translating.value ? `AI翻译中 ${translateProgress.value.done}/${translateProgress.value.total}` : 'AI 翻译全文',
      disabled: translating.value || !aiReady.value,
      title: aiReady.value ? '' : '未配置 API Key',
      run: translateAll
    })
  }
  if (article.value.needsCleanup) {
    actions.push({
      key: 'cleanup',
      label: cleaning.value ? 'AI整理中…' : 'AI整理成清晰文章',
      disabled: cleaning.value || !aiReady.value,
      title: aiReady.value ? '' : '未配置 API Key',
      run: cleanupTranscript
    })
  }
  // 音频对轴（手动 / MFA）不放这儿：页面上「音频 / 视频」里本来就有，AI 面板放的是 AI 能做的事
  return actions
})

watch(articleQuickActionsComputed, actions => setArticleQuickActions(actions), { immediate: true })

/**
 * 把当前文章报给 AI 助手。
 *
 * 之前这个页面一处 setPageContext 都没有（只有词汇宇宙调了），
 * 所以问它"这篇讲了什么"它完全不知道你在读哪一篇。
 * 只报标题、进度和开头几句 —— 整篇塞进去每轮对话都要重发，太贵。
 */
function reportPageContext() {
    const a = article.value
    if (!a) { agentChat.setPageContext(''); return }

    const head = a.sentences.slice(0, 6).map(x => x.en).filter(Boolean).join(' ').slice(0, 400)
    const aligned = a.sentences.filter(x => x.audioStart != null).length
    const ex: any = (a as any).exam
    const book = (a as any).partOfBook ? readerStore.articles.find(x => x.id === (a as any).partOfBook) : null
    const qn = ex?.groups?.reduce((k: number, g: any) => k + g.to - g.from + 1, 0) || 0
    const parts = [
      // id 一起报：同名的有好几篇时，Agent 能直接用 id:xxx 指到这一篇
      `用户正在阅读助手里看《${a.title}》（id:${a.id}），共 ${a.sentences.length} 句`,
      book ? `在《${book.title}》这本书里` : '',
      ex ? `是${ex.type === 'listening' ? '听力' : ex.type === 'writing' ? '写作' : '阅读'}试题，${qn ? `${qn} 道题` : '还没有题目'}${ex.answerKey ? '，有答案' : ''}` : '',
      (a as any).marks?.length ? `划了 ${(a as any).marks.length} 处线` : '',
      aligned ? `其中 ${aligned} 句已对好音频轴` : '还没有对音频轴',
      viewSubMode.value === 'shadow' ? '当前在跟读界面' : '',
      head ? `开头是：${head}` : '',
      recallReport.value
    ].filter(Boolean)

    agentChat.setPageContext(parts.join('；'))
}
watch(
  () => [article.value?.id, article.value?.title, viewSubMode.value, article.value?.exam?.groups?.length, article.value?.sentences?.length, recallReport.value] as const,
  reportPageContext,
  { immediate: true }
)
// keep-alive：从别的页面回来时重新报一次（学习页离开时会把上下文清空）
onActivated(reportPageContext)

/**
 * 练之前：先要一份这篇里的难词。
 *
 * 参考成熟工具的做法（Victor AI 的 pre-lesson explanation、
 * Shadowfy 的 tap any word）—— 先把拦路的词过一遍，再开口顺得多。
 */
function askHardWords() {
  const a = article.value
  if (!a?.sentences.length) return
  const text = a.sentences.map(x => x.en).filter(Boolean).slice(0, 80).join(' ')
  setAgentSelectionContext(text)
  openAgentPanelWithPrefill(
    '这是我准备跟读的材料。请挑出其中最可能拦住我的 10 个词或短语，' +
    '每个给：读音要点（哪里容易读错）、在这句话里的意思、一个短例句。' +
    '已经很常见的词不用列。'
  )
}

/*
 * 这里原来有个 askShadowReview：把每句的「识别文本 + 得分」交给 AI 复盘。
 * 分数没了之后它就无米可炊 —— AI 听不到录音，光知道句号和时长给不出有用的点评，
 * 硬留着只会让人点了失望。整块删掉，对应的 Agent 按钮也撤了。
 */

/**
 * 只在**换文章**时重置界面状态，不是每次保存都重置。
 *
 * article 是 computed，而 saveArticle 现在整体替换数组元素（为了清掉旧字段），
 * 引用一变这个 watch 就触发 —— 于是导入音频、跑完对齐这些「保存一下」的操作
 * 都会把 viewSubMode 打回 'read'，界面自己跳回阅读模式。
 * 改成比 id：id 没变就只更新笔记草稿，其余状态一律不动。
 */
watch(() => article.value?.id, () => {
  const a = article.value
  /**
   * 笔记页要跟着当前打开的章节走。
   * 原来固定回到第 0 页 —— 打开第 3 章却显示第 1 章的笔记，
   * 看起来就像「笔记没同步」。
   */
  /**
   * 打开文章时把笔记读出来。
   *
   * 原来这里自己拼了一套读法：`a.chapters.length > 1 ? a.chapterNotes[0] : a.notes`。
   * 它**漏掉了书模式** —— 书里的笔记存在 getBookNote（书那条记录的 chapterNotes，
   * 旧模型存在分组的 bookNotes 上），根本不在当前这篇章节的 a.notes 里。
   * 于是打开书里任何一章，笔记面板都是空的，而正文里的划线还在，
   * 看起来就像「笔记丢了」。
   *
   * 现在直接用 readNotePage —— 它三种情况（书 / 单篇多章 / 单篇）都处理了，
   * 读和写走同一套口径。
   *
   * 旧注释说这里不能调 readNotePage 会撞暂时性死区，那是这个 watch 还在文件前部
   * 时的情况；它现在在文件末尾，readNotePage 和它依赖的 isBookMode / bookNoteKey
   * 都早就初始化好了。
   */
  chapterPage.value = isBookMode.value && noteBookPage.value >= 0 ? noteBookPage.value : 0
  notesDraft.value = ensureNotesHtml(readNotePage(chapterPage.value))
  syncNotesEditorFromDraft()
  readingArticleTitle.value = a?.title || null
  syncReciteDrafts(a || null)
  reciteRecordingIdx.value = null
  showOriginal.value = false
  // 自动切章时别把跟读模式踢掉，否则连播一跳章就断
  if (!autoAdvancing) viewSubMode.value = 'read'
  editingTitle.value = false
}, { immediate: true })

watch(() => article.value?.sentences.length, () => {
  // 原来写的是 viewSubMode === 'recite'，但复述是 reciteMode 这个开关，
  // 这个比较永远为 false，切文章时复述草稿不会同步
  if (reciteMode.value || reciteDrafts.value.length) syncReciteDrafts(article.value || null)
})

watch(sidePanelOpen, open => { if (open) syncNotesEditorFromDraft() })

/**
 * 书里的章节：笔记页定位到当前这一章。
 *
 * 放在文件末尾是因为它用到 isBookMode / bookPage / readNotePage，
 * 这些都声明在前面 —— 提前调用会撞上暂时性死区。
 */
/**
 * 选中的是书本身（壳子，自己没有句子）就转到上次读到的那一章。
 *
 * openArticle 里已经兜过一次，但学习记录、手机端等地方是直接
 * readerStore.selectArticle(id)，绕过了那里，落地就是「共 0 句」的空页。
 */
watch(
  () => article.value?.id,
  () => {
    const a = article.value
    if (a?.isBook && a.chapterIds?.length) {
      const i = Math.min(Math.max(0, a.lastLearnIndex || 0), a.chapterIds.length - 1)
      if (a.chapterIds[i] !== a.id) readerStore.selectArticle(a.chapterIds[i])
    }
  },
  { immediate: true }
)

/**
 * 11-07 起按标题拆的书整本一份笔记：各章划的词都并进了第 0 页（每条带 data-art）。
 * 现在一章一份：按 data-art 拆回各章；没写 data-art 的词条和自己写的文字留在第一章。拆过记 notesPerChapter，只拆一次。
 */
async function splitWholeBookNotes() {
  const b = currentBook.value
  if (!outlineNotes.value || !b || b.notesPerChapter) return
  const ids = b.chapterIds || []
  const first = ensureNotesHtml(b.chapterNotes?.[0] || '')
  const entries = getVocabEntries(first)
  const own = (e: { entryHtml: string }) => { const id = /data-art="([^"]*)"/.exec(e.entryHtml)?.[1]; const k = id ? ids.indexOf(id) : -1; return k < 0 ? 0 : k }
  const moved = entries.filter(e => own(e) > 0)
  const pages = ids.map((_, k) => (k === 0 ? '' : ensureNotesHtml(b.chapterNotes?.[k] || '')))
  if (moved.length) {
    pages[0] = setVocabEntries(first, entries.filter(e => own(e) === 0))
    for (let k = 1; k < ids.length; k++) {
      const mine = moved.filter(e => own(e) === k)
      if (mine.length) pages[k] = setVocabEntries(pages[k], [...getVocabEntries(pages[k]), ...mine])
    }
  } else pages[0] = first
  await readerStore.saveArticle({ ...b, chapterNotes: pages, notesPerChapter: true })
  if (article.value && bookPage.value >= 0) {
    chapterPage.value = bookPage.value
    notesDraft.value = ensureNotesHtml(readNotePage(bookPage.value))
    syncNotesEditorFromDraft()
  }
}
let notesSplit: Promise<void> = Promise.resolve()
watch(() => (outlineNotes.value ? currentBook.value?.id : ''), id => { if (id) notesSplit = splitWholeBookNotes().catch(e => console.warn('[笔记] 拆分失败：', e)) }, { immediate: true })

watch(
  () => [article.value?.id, isBookMode.value, noteBookPage.value] as const,
  () => {
    /**
     * 从「学习笔记」页点进来时，直接翻到那一章的笔记。
     * 用 sessionStorage 传是因为路由跳转不带参数，读完就清掉。
     */
    const want = sessionStorage.getItem('lb-open-note-page')
    if (want !== null) {
      sessionStorage.removeItem('lb-open-note-page')
      const n = Number(want)
      if (n >= 0 && n < chapterCount.value) {
        chapterPage.value = n
        notesDraft.value = ensureNotesHtml(readNotePage(n))
        syncNotesEditorFromDraft()
        sidePanelOpen.value = true
        return
      }
    }

    if (!isBookMode.value || noteBookPage.value < 0) return
    if (chapterPage.value === noteBookPage.value) {
      /**
       * 页号已经对上了也要读一次。
       *
       * 上面那个 watch 刚把 chapterPage 设成 bookPage，这里再比一次必然相等，
       * 于是直接 return —— **打开第 1 章时 bookPage 是 0、chapterPage 初始也是 0**，
       * 一路短路下来谁都没去读 getBookNote，笔记就一直是空的。
       */
      notesDraft.value = ensureNotesHtml(readNotePage(chapterPage.value))
      syncNotesEditorFromDraft()
      return
    }
    // 切到别的章之前，先把当前这页的草稿存住，不然翻一下就没了
    stashNotePage()
    chapterPage.value = noteBookPage.value
    notesDraft.value = ensureNotesHtml(readNotePage(noteBookPage.value))
    syncNotesEditorFromDraft()
  }
)
/**
 * 打开一章：把收藏过的词在这一章划上、记进笔记（syncCollectedMarks）。
 * 放在文件末尾：要等上面读笔记的几个 watch 先把这一章的笔记读进 notesDraft。
 */
watch(() => article.value?.id, id => { if (id) syncCollectedMarks() }, { immediate: true })
// 启动时词库可能比文章晚读完：收藏词从无到有时再补一次
watch(() => collectedMap.value.size > 0, has => { if (has) syncCollectedMarks() })

</script>

<style lang="scss" scoped>
.reading {
  max-width: 1100px;
  margin: 0 auto;
  padding: 20px 24px 60px;
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.article-list-view, .article-view {
  flex: 1;
  min-width: 0;
}

.article-view {
  background: var(--c-surface);
  border-radius: 14px;
  padding: 20px 24px 30px;
  transition: background 0.2s;
}

.article-list-view { }
.list-toolbar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }
.restore-message { font-size: 12.5px; color: #666; margin: -4px 0 12px; }
/* 搜索独占一行、居中；筛选和操作按钮另起一行。
   原来挤在同一行，搜索框被压得很窄。 */
.search-row {
  display: flex; justify-content: center;
  padding: 4px 0 12px;
}
.search-row .list-search {
  width: min(520px, 100%); max-width: none; flex: none;
  text-align: center;
}
.list-search {
  border: 1px solid var(--c-line); border-radius: 8px; padding: 9px 14px; font-size: 14px; outline: none; width: 220px;
  &:focus { border-color: #999; }
}
.list-select {
  border: 1px solid var(--c-line); border-radius: 8px; padding: 9px 12px; font-size: 13.5px; outline: none; background: #fff;
  &:focus { border-color: #999; }
}
.new-group-row { display: flex; gap: 8px; margin-bottom: 14px; }
.new-group-row input {
  border: 1px solid var(--c-line); border-radius: 8px; padding: 8px 12px; font-size: 13.5px; outline: none; width: 260px;
  &:focus { border-color: #999; }
}

.batch-bar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  background: #fafafa; border: 1px solid #eee; border-radius: 10px; padding: 10px 14px; margin-bottom: 14px; font-size: 13.5px; color: #555;
}
.ghost-btn.danger { color: #b05a4a; border-color: #ecd4cf; &:hover { background: #f9ece9; } }

.article-list { border: 1px solid #eee; border-radius: 12px; overflow: hidden; margin-bottom: 20px; }
/* 左侧书签：这一行进入可拖状态 */
.drag-flag {
  position: absolute; left: 0; top: 50%;
  width: 4px; height: 26px; margin-top: -13px;
  border-radius: 0 3px 3px 0;
  background: #c0392b;
  pointer-events: none;
  animation: flagIn .18s ease;
}
@keyframes flagIn {
  from { transform: scaleY(.2); opacity: 0; }
  to { transform: scaleY(1); opacity: 1; }
}

/* 拖拽落点提示：上下边缘是排序，整行高亮是"放进这本书" */
.drop-line { position: absolute; left: 0; right: 0; pointer-events: none; }
.drop-line.before { top: -1px; height: 2px; background: var(--c-accent); }
.drop-line.after { bottom: -1px; height: 2px; background: var(--c-accent); }
.drop-line.into {
  inset: 0; border: 2px dashed var(--c-accent); border-radius: 8px;
  background: color-mix(in srgb, var(--c-accent) 8%, transparent);
}

/* 列表末尾的新建书按钮 */
.new-book-box {
  width: 100%;
  display: flex; align-items: center; justify-content: center; gap: 8px;
  margin-top: 8px; padding: 14px;
  border: 1.5px dashed var(--c-line);
  border-radius: 10px;
  background: none; cursor: pointer;
  font-size: 13px; font-family: inherit;
  color: var(--c-text-2);
  &:hover, &.hot {
    border-color: var(--c-accent);
    color: var(--c-accent);
    background: color-mix(in srgb, var(--c-accent) 6%, transparent);
  }
}
.nb-plus { font-size: 16px; }

.article-row {
  /* drop-line 是绝对定位的，基础样式必须有 relative，
     否则提示线会以整个页面为参照跑到角落去 */
  position: relative;
  display: flex; align-items: center; gap: 10px; padding: 11px 16px;
  /* 高度固定成原来两行的高度，内容垂直居中；按钮多了横向裁掉，不再撑高。 */
  flex-wrap: nowrap; overflow: hidden;
  height: 64px; box-sizing: border-box;
  border-bottom: 1px solid var(--c-line);
  &:last-child { border-bottom: none; }
  &:hover { background: color-mix(in srgb, var(--c-accent) 5%, transparent); }
  &.sel { background: color-mix(in srgb, var(--c-accent) 11%, transparent); }
}
.back-to-list {
  border: none; background: none; cursor: pointer; padding: 4px 0;
  font-size: 13px; color: var(--c-text-2);
  transition: color .15s ease;
  &:hover { color: var(--c-accent); }
}
.a-lead {
  display: grid; grid-template-columns: 18px 20px 20px;
  align-items: center; gap: 8px; flex-shrink: 0;
}
.a-lead-ph { display: block; width: 18px; }
.a-tail {
  display: grid; grid-template-columns: 52px 56px 44px 62px 44px;
  align-items: center; gap: 8px; flex-shrink: 0;
}
.a-tail > * { justify-self: center; text-align: center; }
.article-list.selecting .article-row { user-select: none; }
.a-tail .a-meta { text-align: right; }
.a-flag.ghost { visibility: hidden; }
/* 书在列表里的样子：左边一条书脊，跟普通文章一眼能分开 */
.a-title.is-book {
  position: relative;
  padding-left: 14px;
  font-weight: 600;
  &::before {
    content: '';
    position: absolute; left: 0; top: 50%; transform: translateY(-50%);
    width: 5px; height: 1.5em; border-radius: 2px;
    background: linear-gradient(180deg, #b08968, #8a5a3b);
    box-shadow: inset -1px 0 0 rgba(255,255,255,.35);
  }
}
.book-badge {
  margin-left: 8px; padding: 1px 7px; border-radius: 999px;
  background: var(--c-surface-2); color: var(--c-text-2);
  font-size: 11.5px; font-weight: 400;
}
.a-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; color: var(--c-text); font-size: 14.5px; &:hover { color: #555; text-decoration: underline; } }
.a-title-edit {
  flex: 1; border: 1px solid #999; border-radius: 6px; padding: 4px 8px; font-size: 14.5px; outline: none;
}
.a-rename { border: none; background: none; color: #bbb; cursor: pointer; line-height: 0; padding: 2px; &:hover { color: #555; } }
.a-bookmark { border: none; background: none; color: #ddd; cursor: pointer; line-height: 0; padding: 2px; flex-shrink: 0; &:hover { color: #c9a35a; } &.on { color: #d9a441; } }
.a-completed { border: none; background: none; color: #ddd; cursor: pointer; line-height: 0; padding: 2px; flex-shrink: 0; &:hover { color: #6a9c5a; } &.on { color: #5a9d4a; } }
/* 正在整理 / 对轴的那一行：句数的位置换成一个小转圈加百分比，行高、列宽都不变 */
.a-task { display: inline-flex; align-items: center; justify-content: flex-end; gap: var(--space-2xs); color: var(--c-accent); font-variant-numeric: tabular-nums; }
.article-row.completed { background: #f4faf1; &:hover { background: #eef7e9; } }
.a-rename-confirm, .a-rename-cancel {
  border: none; background: none; cursor: pointer; font-size: 13px; padding: 2px 6px; border-radius: 4px;
}
.a-rename-confirm { color: #4a7d3a; &:hover { background: #eef4e8; } }
.a-rename-cancel { color: #b05a4a; &:hover { background: #f9ece9; } }
.select-mode-bar {
  display: flex; align-items: center; gap: 12px; background: #fdf6e8; border: 1px solid #f0e2bd; color: #8a6d2f;
  border-radius: 8px; padding: 8px 14px; margin-bottom: 10px; font-size: 13px;
}
.a-flag { font-size: 11px; color: #8a6d2f; background: #fdf6e8; border: 1px solid #f0e2bd; border-radius: 8px; padding: 2px 8px; }
.a-meta { color: #999; font-size: 12.5px; flex-shrink: 0; }
/* 按钮不许被压缩：没有 flex-shrink:0 时它们会被标题挤扁然后掉到第二行，
   这就是「合成书之后删除跑到下一行」的原因。 */
.a-del, .a-export, .a-cleanup, .a-rename, .a-meta {
  flex-shrink: 0;
  white-space: nowrap;
}
.a-del { border: none; background: none; color: #ccc; cursor: pointer; font-size: 13px; &:hover { color: #b05a4a; } }

.ip-head { display: flex; align-items: center; justify-content: space-between; }
.import-panel {
  width: min(680px, 92vw); max-height: 86vh; overflow: auto;
  background: var(--c-surface);
  box-shadow: 0 12px 40px rgba(0, 0, 0, .25);
  border: 1px solid #eee; border-radius: 12px; padding: 18px 20px; margin-bottom: 18px;
  h1 { font-size: 24px; color: #1a1a1a; }
  .sub { color: #888; margin: 6px 0 20px; font-size: 14px; }
}
.paste-area {
  width: 100%;
  min-height: 160px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  padding: 14px;
  font-size: 14px;
  resize: vertical;
  outline: none;
  margin-bottom: 10px;
  &:focus { border-color: #999; }
}
.title-input, .url-input {
  border: 1px solid var(--c-line);
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 14px;
  outline: none;
  &:focus { border-color: #999; }
}
.title-input { width: 100%; margin-bottom: 14px; }
.import-row { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.url-input { flex: 1; }
.file-btn {
  border: 1px solid var(--c-line);
  border-radius: 8px;
  padding: 9px 16px;
  font-size: 14px;
  cursor: pointer;
  background: color-mix(in srgb, var(--c-accent) 5%, var(--c-surface));
  &:hover { background: color-mix(in srgb, var(--c-accent) 13%, var(--c-surface)); border-color: color-mix(in srgb, var(--c-accent) 42%, transparent); }
}
.hint { color: #999; font-size: 12.5px; }
.batch-msg { color: #4a7d3a; font-size: 13px; margin-bottom: 10px; }
.err-text { color: #b05a4a; font-size: 13px; margin-bottom: 8px; }

/* 作文没有范文时工具条里什么都没有：不留空行 */
.confirm-detail { margin: 0; color: var(--c-text-2); font-size: var(--text-sm); }
.dark-btn.danger-btn { background: var(--c-danger); border-color: var(--c-danger); color: var(--c-text-on-accent); }
/* 听力原文里每句的播放钮、正在放的那句 */
.row-play {
  float: left; display: inline-flex; align-items: center; justify-content: center;
  width: 1.6em; height: 1.6em; margin: 0.1em var(--space-xs) 0 0; padding: 0;
  border: 1px solid var(--c-line); border-radius: var(--radius-full);
  background: var(--c-surface); color: var(--c-text-2); cursor: pointer;
  opacity: .55; transition: opacity var(--dur-fast), color var(--dur-fast), border-color var(--dur-fast);
}
.sentence-row:hover .row-play, .split-row:hover .row-play, .row-play.on { opacity: 1; }
.row-play:hover, .row-play.on { color: var(--c-accent); border-color: var(--c-accent); }
/* 有播放钮的行左边留出位置：钮和正在放的那句的竖线、出处句的绿线都不压在一起 */
.exam-wrap .sentence-row.row-playable, .exam-wrap .split-row.row-playable { padding-left: var(--space-sm); padding-right: var(--space-xs); }
.exam-wrap .sentence-row.row-playable.ev-sent, .exam-wrap .split-row.row-playable.ev-sent { margin-left: 0; }
.sentence-row.row-playing, .split-row.row-playing {
  background: var(--c-accent-soft); border-radius: var(--radius-sm);
  box-shadow: inset 3px 0 0 var(--c-accent);
}
.toolbar:empty { display: none; }
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}
.seg { display: inline-flex; background: var(--c-surface-2); border-radius: 10px; padding: 4px; }
.file-import-btn { display: inline-flex; align-items: center; }
.dark-btn {
  box-shadow: 0 1px 2px color-mix(in srgb, var(--c-accent) 22%, transparent);
  transition: background-color .15s ease, border-color .15s ease, box-shadow .15s ease, color .15s ease;
  border: none; background: var(--c-accent); color: #fff; border-radius: 8px; padding: 8px 16px; font-size: 13.5px; cursor: pointer;
  &:hover:not(:disabled) { background: color-mix(in srgb, var(--c-accent) 82%, #000); }
  &:disabled { opacity: 0.4; cursor: not-allowed; }
}

/* 章节列表宽度取自它的 3xl:w-80 = 20rem */
/* 书的目录：住在导航栏里（Teleport 到 #nav-toc-slot），占满那一栏剩下的高度 */
.book-side, .chapter-toc {
  flex: 1; min-height: 0;
  display: flex; flex-direction: column;
}
.bs-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* 回到索引：一行，左边箭头，后面是书名 */
.bs-back {
  display: flex; align-items: center; gap: var(--space-2xs);
  width: 100%; min-height: var(--hit); margin-bottom: var(--space-xs); padding: 0 var(--space-xs) 0 0;
  border: none; border-radius: var(--radius-md); background: none;
  font: inherit; color: var(--c-text); text-align: left; cursor: pointer;
  transition: background var(--dur-base);
  i { flex-shrink: 0; font-size: var(--icon); color: var(--c-text-3); }
  &:hover { background: var(--c-hover); }
}
.bs-title {
  flex: 1; min-width: 0;
  font-size: var(--text-sm); font-weight: 700;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* 搜索框对应它的 .search，列表 gap 1rem 那一档 */
.bs-search { padding: 0; }
.bs-list { flex: 1; overflow-y: auto; padding: var(--space-xs) 0; display: flex; flex-direction: column; gap: var(--space-2xs); }
/* 一级：套题 */
.bs-set {
  width: 100%; display: flex; align-items: center; gap: var(--space-xs);
  height: var(--hit); padding: 0 var(--space-xs);
  border: none; border-radius: var(--radius-md); background: none;
  font: inherit; font-size: var(--text-sm); font-weight: 600; color: var(--c-text-2);
  text-align: left; cursor: pointer;
  transition: background var(--dur-base), color var(--dur-base);
  i { flex-shrink: 0; font-size: var(--icon); color: var(--c-text-3); transition: transform var(--dur-slow) var(--ease-std); }
  &.open i { transform: rotate(90deg); }
  &:hover { background: var(--c-hover); color: var(--c-text); }
  &.on { color: var(--c-text); }
}
/* 听力题目页的录音条：吸顶，翻题目时一直在 */
.exam-audio {
  position: sticky; top: 0; z-index: 5;
  display: flex; align-items: center; gap: var(--space-sm);
  margin: 0 0 var(--space-md); padding: 8px 14px 8px 8px;
  border: 1px solid var(--c-line); border-radius: 28px;
  background: color-mix(in srgb, var(--c-surface) 92%, transparent);
  backdrop-filter: blur(10px);
  box-shadow: 0 2px 10px rgba(0, 0, 0, .06);
}
.ea-play {
  flex: none; width: 40px; height: 40px; padding: 0; border: none; border-radius: 50%;
  background: var(--c-accent); color: #fff; font-size: 22px; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
}
.ea-play i { display: block; line-height: 1; }
.ea-play:focus, .sb-play button:focus { outline: none; }
.ea-play:focus-visible, .sb-play button:focus-visible { box-shadow: 0 0 0 2px var(--c-surface), 0 0 0 4px var(--c-accent); }
.ea-btn { flex: none; border: none; background: none; color: var(--c-text-2); font-size: 18px; cursor: pointer; display: flex; padding: 4px; border-radius: 50%; }
.ea-btn:hover { color: var(--c-text); background: var(--c-surface-2); }
.ea-time { flex: none; font-size: 12px; color: var(--c-text-2); font-variant-numeric: tabular-nums; min-width: 38px; text-align: center; }
.ea-track {
  flex: 1; min-width: 60px; height: 4px; margin: 0; cursor: pointer;
  -webkit-appearance: none; appearance: none; border-radius: 2px;
  background: linear-gradient(to right, var(--c-accent) var(--p), var(--c-line) var(--p));
}
.ea-track::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--c-accent); border: 2px solid var(--c-surface); box-shadow: 0 0 0 1px var(--c-accent); }
.ea-rate { flex: none; border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-surface); color: var(--c-text-2); font-size: 12px; padding: 2px 6px; }
.ea-none-icon { color: var(--c-text-3); font-size: 18px; margin-left: 8px; }
.ea-none { flex: 1; color: var(--c-text-2); font-size: 13px; }

/*
 * 按标题分层的书：上级标题、章、章里的小标题是同一棵树（照腾讯文档的大纲）。
 * 每一层一个样子：同样的行高、字号、左边一列箭头（没有下级就空着），每深一层缩进一格；
 * 正在看的那一章、那一节用主题色。不显示序号和句数。
 */
.bs-set.bs-path,
.bs-item.tree,
.bs-outline.tree .ol-row {
  min-height: 32px; height: auto; gap: var(--space-2xs);
  padding: 0 var(--space-xs) 0 calc(var(--space-2xs) + var(--tree-d, 0) * var(--space-sm) * 1.5);
  border-radius: var(--radius-md);
  font-size: var(--text-sm); font-weight: 500; color: var(--c-text-2);
}
.bs-set.bs-path { --tree-d: var(--pd, 0); }
.bs-set.bs-path > i { width: 18px; }
.bs-set.bs-path.on { color: var(--c-text); font-weight: 600; }
.bs-item.tree { --tree-d: var(--pd, 0); margin-left: 0; background: none; }
.bs-item.tree:hover { background: var(--c-hover); }
.bs-item.tree.on { background: none; color: var(--c-accent); font-weight: 600; }
.bs-outline.tree { margin: 0; padding: 0; border: none; gap: var(--space-2xs); }
.bs-outline.tree .ol-row { --tree-d: var(--ol, 0); }
.bs-outline.tree .ol-row.on { background: var(--c-accent-soft); }
.bs-item.in-path:not(.tree) { margin-left: calc(var(--pd, 0) * var(--space-md)); }
/* 非分层的书：当前章的大纲挂在它下面，左边一条细线 */
.bs-outline {
  display: flex; flex-direction: column; gap: 1px;
  margin: 2px 0 6px var(--space-sm);
  padding-left: var(--space-2xs);
  border-left: 1px solid var(--c-line-soft);
}
.ol-row {
  display: flex; align-items: center; gap: var(--space-2xs);
  min-height: 28px; padding: 0 var(--space-xs) 0 calc(var(--ol, 0) * 14px);
  border-radius: var(--radius-md); cursor: pointer;
  font-size: var(--text-xs); color: var(--c-text-2);
  transition: background var(--dur-base), color var(--dur-base);
  &:hover { background: var(--c-hover); color: var(--c-text); }
  &.on { color: var(--c-accent); font-weight: 600; }
}
.ol-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 折叠箭头：一列固定宽，没有下级时留空位，同层的文字对齐 */
.ol-fold {
  flex-shrink: 0; width: 18px; height: 18px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  border: none; background: none; color: var(--c-text-3); cursor: pointer;
  i { font-size: var(--icon, 16px); transition: transform var(--dur-slow) var(--ease-std); }
  &.open i { transform: rotate(90deg); }
  &.blank { visibility: hidden; cursor: default; }
}
.chapter-toc .toc-row { padding-left: calc(0.75rem + var(--ol, 0) * 14px); }
.chapter-toc .toc-row.ol-deep { font-size: 0.88rem; }

/* 合集书：册在最外层，套题缩进一格 */
.bs-vol { font-size: var(--text-md, 14px); color: var(--c-text); }
.bs-set.in-vol { padding-left: calc(var(--space-xs) + var(--space-md)); font-weight: 500; }
.bs-slot.in-set .bs-item.in-vol-item { margin-left: calc(var(--space-sm) + var(--space-md)); }
/* 二级：这一套的模块，缩进一格，左边一条细线串起来 */
.bs-slot.in-set .bs-item,
.bs-slot.in-set .bs-rename {
  margin-left: var(--space-sm);
  border-left: 1px solid var(--c-line-soft);
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
}
.bs-slot.in-set .bs-item.on { border-left-color: var(--c-accent); }
.bs-slot.in-set .bs-no { width: var(--icon); font-size: var(--icon-sm); }
/* 三级：听力 / 阅读 / 写作 / 口语，比套题再缩进一格；它下面的章再缩一格 */
.bs-set.bs-kind { padding-left: calc(var(--space-xs) + var(--space-md)); font-weight: 500; }
.bs-set.bs-kind.in-vol { padding-left: calc(var(--space-xs) + var(--space-md) * 2); }
.bs-set.bs-kind .bs-kind-icon { transform: none; color: var(--c-text-3); }
.bs-set.bs-kind.on .bs-kind-icon { color: var(--c-accent); }
.bs-slot.in-set .bs-item { margin-left: calc(var(--space-sm) + var(--space-md)); }
.bs-slot.in-set .bs-item.in-vol-item { margin-left: calc(var(--space-sm) + var(--space-md) * 2); }
/* 每条外面套一层，用来放上下两个 + */
.bs-slot { position: relative; }
.bs-join {
  display: flex; align-items: center; justify-content: center;
  width: 22px; height: 16px; margin: 1px auto; padding: 0;
  border: 1px dashed var(--c-line); border-radius: var(--radius-full);
  background: var(--c-surface); color: var(--c-text-3);
  font-size: var(--text-2xs); cursor: pointer;
  &:hover { color: var(--c-accent); border-color: var(--c-accent); border-style: solid; }
}

/* 正在播放的章节标记 */
.bs-speaker {
  display: inline-flex; flex-shrink: 0; margin-right: 4px;
  color: var(--c-accent);
  animation: spk 1.6s ease-in-out infinite;
}
@keyframes spk {
  0%, 100% { opacity: 1; }
  50% { opacity: .45; }
}


.bs-foot {
  display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2xs);
  margin-top: var(--space-xs); padding-top: var(--space-xs); border-top: 1px solid var(--c-line-soft);
}
/* 选文章弹窗 */
.picker-mask {
  position: fixed; inset: 0; z-index: 3000;
  background: rgba(0, 0, 0, .35);
  display: flex; align-items: center; justify-content: center;
}
.picker-box {
  width: 460px; max-width: calc(100vw - 40px); max-height: 70vh;
  display: flex; flex-direction: column;
  background: var(--c-surface); border-radius: 12px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, .25);
  overflow: hidden;
}
.picker-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 14px; border-bottom: 1px solid var(--c-line);
}
.picker-search {
  margin: 10px 14px; padding: 7px 10px;
  border: 1px solid var(--c-line); border-radius: 8px;
  font-size: 13px; font-family: inherit;
}
.picker-list { flex: 1; overflow-y: auto; padding: 0 8px 10px; }
.pair-row {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: 8px; font-size: 12.5px;
  &:hover { background: var(--c-surface-2); }
}
.pair-arrow { flex-shrink: 0; color: var(--c-text-2); }
.pair-score {
  flex-shrink: 0; font-size: 11.5px; color: var(--c-success);
  &.weak { color: #b5843c; }
}
.picker-item {
  width: 100%; display: flex; align-items: center; gap: 10px;
  padding: 9px 10px; border: none; background: none; cursor: pointer;
  border-radius: 8px; font-size: 13px; font-family: inherit; text-align: left;
  color: var(--c-text);
  &:hover { background: var(--c-surface-2); }
}
.pi-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pi-cnt { flex-shrink: 0; color: var(--c-text-2); font-size: 12px; }

/* 章节改名输入框，跟 bs-item 同宽同高，切换时不跳动 */
.bs-rename {
  flex: 1; min-width: 0;
  padding: 6px 8px; border-radius: 8px;
  border: 1px solid var(--c-accent);
  font-size: 0.95rem; font-family: inherit;
  background: var(--c-surface); color: var(--c-text);
}
.bs-ops { display: inline-flex; align-items: center; gap: 0; margin-left: var(--space-2xs); flex-shrink: 0; }
/* 未收藏的星标平时隐藏，悬停才出现；已收藏常亮 */
.bs-ops .ui-star:not(.on) { opacity: 0; transition: opacity var(--dur-base); }
.bs-item:hover .bs-ops .ui-star { opacity: 1; }

.bs-item {
  display: flex; align-items: center; gap: var(--space-xs);
  min-height: var(--hit); padding: 0 var(--space-2xs) 0 var(--space-sm); border-radius: var(--radius-md);
  cursor: pointer; text-align: left; user-select: none;
  font-size: var(--text-sm); color: var(--c-text-2);
  transition: background var(--dur-base), color var(--dur-base);
  &:hover { background: var(--c-hover); color: var(--c-text); }
  &.on { background: var(--c-accent-soft); color: var(--c-accent); font-weight: 600; }
}
.bs-no { flex-shrink: 0; width: 1.6rem; color: var(--c-text-3); font-size: var(--text-xs); }
.bs-item.on .bs-no { color: inherit; }
.bs-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bs-cnt { flex-shrink: 0; color: var(--c-text-3); font-size: var(--text-2xs); }

/* 套题 / 模块切换：左边换套题，右边这一套的模块排成一行 */
/* 在顶栏里：一行，放不下的模块横向滚动 */
.set-nav {
  display: flex; align-items: center; gap: var(--space-xs);
  min-width: 0; height: 100%;
}
.set-view { flex: 0 0 auto; padding: 3px; margin-left: var(--space-xs); }
.set-view .seg-btn { padding: 2px var(--space-sm); font-size: var(--text-xs); }
.set-sel {
  height: var(--hit); padding: 0 var(--space-sm);
  border: none; border-radius: var(--radius-full);
  background: var(--c-surface-2); color: var(--c-text);
  font: inherit; font-size: var(--text-sm); font-weight: 600; cursor: pointer;
}
.set-mods {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-sm);
  margin-left: var(--space-sm); overflow-x: auto; scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
}
.set-kind {
  flex: 0 0 auto; display: inline-flex; align-items: center; gap: var(--space-2xs);
  padding: var(--space-2xs); border-radius: var(--radius-full); background: var(--c-surface-2);
}
.set-kind-name {
  display: inline-flex; align-items: center; gap: var(--space-2xs);
  padding: 0 var(--space-2xs) 0 var(--space-xs);
  font-size: var(--text-xs); color: var(--c-text-2); white-space: nowrap;
}
.set-mod {
  min-width: 26px; height: 26px; padding: 0 var(--space-xs);
  display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2xs);
  border: none; border-radius: var(--radius-full); background: none;
  font: inherit; font-size: var(--text-xs); color: var(--c-text-2); white-space: nowrap; cursor: pointer;
  transition: background var(--dur-base), color var(--dur-base), transform var(--dur-fast);
  &:hover { background: var(--c-hover); color: var(--c-text); }
  &:active { transform: scale(.92); }
  &.on { background: var(--c-accent); color: var(--c-text-on-accent); font-weight: 600; }
  &.named { padding: 0 var(--space-sm) 0 var(--space-xs); }
}
/* 范文切换 */
.essay-tabs {
  display: flex; align-items: center; gap: var(--space-xs);
  margin-bottom: var(--space-sm); overflow-x: auto; scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
}
.essay-tab { flex: 0 0 auto; display: inline-flex; align-items: center; }
.essay-del { color: var(--c-danger); }
.book-nav {
  display: flex; align-items: center; gap: var(--space-xs); min-width: 0;
}
.book-sel {
  flex: 1; min-width: 120px; max-width: 420px;
  padding: 6px 10px; border: 1px solid var(--c-line); border-radius: 8px;
  background: var(--c-surface); color: var(--c-text); font-size: 13.5px;
}
.book-pos { color: var(--c-text-2); font-size: 12.5px; }
.title-row { display: flex; align-items: center; gap: 8px; }
.title-edit-btn { border: none; background: none; cursor: pointer; color: #999; line-height: 0; &:hover { color: #333; } }
.title-bookmark-btn { border: none; background: none; cursor: pointer; color: #ddd; line-height: 0; &:hover { color: #c9a35a; } &.on { color: #d9a441; } }
.title-completed-btn { border: none; background: none; cursor: pointer; color: #ddd; line-height: 0; &:hover { color: #6a9c5a; } &.on { color: #5a9d4a; } }
.title-edit-input {
  font-size: 21px; font-weight: 700; color: #1a1a1a; border: none; border-bottom: 2px solid var(--c-accent); outline: none; padding: 0 2px; flex: 1; max-width: 480px;
}
.article-title { cursor: text; &:hover { color: #555; } }

.cleanup-banner {
  background: #fdf6e8;
  border: 1px solid #f0e2bd;
  color: #8a6d2f;
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin: 6px 0 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  span { flex: 1; }
}

.article-title { font-size: 21px; color: var(--c-text); margin-bottom: 2px; }
.meta { color: var(--c-text-2); font-size: 13px; margin-bottom: 18px; }

.content.layout-split { display: flex; flex-direction: column; gap: 0; }
.split-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  padding: 10px 0;
  border-bottom: 1px dashed #f2f2f2;
  align-items: start;
  &:last-child { border-bottom: none; }
}
.content .en { font-size: 15.5px; color: var(--c-text); line-height: 1.8; }
.content .zh { font-size: 14.5px; color: var(--c-text-2); line-height: 1.9; }
.en-placeholder, .zh-placeholder { margin: 0; }
.content.layout-bilingual .block.en { margin-bottom: 18px; }
.sentence-row { margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px dashed var(--c-line); }
/* 关掉英文后什么都不剩的行（没有译文、不能默写）：整行藏起来，不留一排空分隔线 */
.sentence-row.row-empty { display: none; }
/* 行距放开：标记高亮带内边距后，1.6 的行距会让上下行的高亮块贴在一起 */
.sentence-row .en { margin-bottom: 6px; line-height: 1.9; }
.sentence-row.jump-flash { animation: jumpFlash 1.6s ease; }

/* 章内小标题、小标签（带标题层级的 Word 导进来的）：三种版式都显示，大纲点了跳到这里 */
.sec-row { scroll-margin-top: 80px; }
.sentence-row.sec-row, .split-row.sec-row { display: block; border-bottom: none; padding-bottom: 0; }
.sentence-row.sec-row { margin-bottom: 8px; }
.sec-row.sec-h1, .sec-row.sec-h2, .sec-row.sec-h3 { margin-top: 26px; }
.sec-row:first-child { margin-top: 0; }
.sec-title { line-height: 1.6; color: var(--c-text); }
/* 小标题旁边的小按钮（范文的限时默写） */
.sec-act {
  display: inline-flex; align-items: center; justify-content: center; vertical-align: -3px;
  width: 26px; height: 26px; margin-left: var(--space-xs); padding: 0;
  border: none; border-radius: var(--radius-full); background: none;
  color: var(--c-text-3); cursor: pointer; font-size: 16px; font-weight: 400;
  transition: background var(--dur-base), color var(--dur-base);
}
.sec-act:hover { background: var(--c-hover); color: var(--c-accent); }
/* 答案收起：箭头挂在小标题左边，标题文字和正文仍然对齐；窄屏放回行内 */
.sec-fold { min-width: 26px; height: 26px; vertical-align: -5px; margin-right: var(--space-2xs); }
@media (min-width: 900px) { .sec-fold { margin-left: calc(-26px - var(--space-2xs)); } }
.content .sentence-row.row-folded, .content .split-row.row-folded, .content .para-pair.row-folded { display: none; }
/* 英文题目下面的中文：跟着中英拨杆，不加粗 */
.sec-title .sec-zh { margin: 2px 0 0; font-size: var(--text-sm); font-weight: 400; color: var(--c-text-2); line-height: 1.7; }
.sec-h1 .sec-title { font-size: 17px; font-weight: 700; }
.sec-h2 .sec-title { font-size: 15.5px; font-weight: 650; }
.sec-h3 .sec-title { font-size: 15px; font-weight: 600; color: var(--c-text-2); }
.sec-row.sec-label { margin-top: 12px; margin-bottom: 4px; }
.sec-label .sec-title { font-size: 12.5px; font-weight: 600; color: var(--c-text-3); letter-spacing: .02em; }
.para-pair.sec-row { margin-bottom: .6em; }
.sentence-row.zh-note, .split-row.zh-note { margin-bottom: 0; padding: 2px 0; border-bottom: none; }
.split-row.zh-note { display: block; }
.zh-note .zh { margin: 0; line-height: 1.8; }
.zh-note + .sentence-row:not(.zh-note):not(.sec-row) { margin-top: var(--space-sm); }
.zh-note + .split-row:not(.zh-note):not(.sec-row) { margin-top: var(--space-xs); }
.para-pair.sec-row.jump-flash { animation: jumpFlash 1.6s ease; }

/* 默写统计 */
.recall-bar {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px 14px;
  margin: 0 0 var(--space-sm); padding: 0;
  font-size: var(--text-sm); color: var(--c-text-2);
  i { font-size: 15px; vertical-align: -2px; margin-right: 2px; }
}
.rb-cnt { font-variant-numeric: tabular-nums; }
.rb-ok i { color: var(--c-success); }
.rb-close i { color: var(--c-warn); }
.rb-wrong i { color: var(--c-danger); }
.recall-bar .ghost-btn:first-of-type { margin-left: auto; }
.rb-cnt i { color: var(--c-text-3); }
@keyframes jumpFlash {
  0% { background: #fdf0d5; }
  100% { background: transparent; }
}

.recite-panel { padding: 6px 0; }
.recite-hint { color: #888; font-size: 13.5px; margin-bottom: 12px; }
.recite-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px; }
.recite-item {
  display: flex; gap: 10px;
  padding: 10px 12px;
  border: 1px solid #eee; border-radius: 10px; background: #fff;
}
.recite-idx {
  flex-shrink: 0; width: 22px; height: 22px; border-radius: 50%;
  background: var(--c-surface-2); color: #999;
  font-size: 11.5px; line-height: 22px; text-align: center;
}
.recite-body { flex: 1; min-width: 0; }
.recite-item-cn { color: #555; font-size: 14.5px; line-height: 1.75; margin-bottom: 6px; }
.recite-item-en { color: #1a1a1a; font-size: 14px; line-height: 1.7; margin-bottom: 6px; background: #fafafa; border-radius: 6px; padding: 6px 9px; }
.recite-item-input { display: flex; gap: 8px; align-items: flex-start; }
.recite-input {
  flex: 1; min-width: 0;
  min-height: 52px; border: 1px solid var(--c-line); border-radius: 8px;
  padding: 9px 11px; font-size: 14px; line-height: 1.6;
  resize: vertical; outline: none;
  &:focus { border-color: #999; }
}
.recite-progress { color: #999; font-size: 13px; align-self: center; margin-right: auto; }
.recite-legacy {
  margin-top: 16px; background: #fdfaf3; border: 1px dashed #e3d8c0; border-radius: 10px; padding: 12px 14px;
  h4 { font-size: 13px; color: #8a7a55; margin-bottom: 6px; }
  pre { white-space: pre-wrap; font-family: inherit; font-size: 13.5px; color: #6b6255; line-height: 1.7; }
}
.recite-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; align-items: center; }
.recite-feedback {
  margin-top: 16px;
  background: #fafafa;
  border-radius: 10px;
  padding: 14px 16px;
  h4 { font-size: 14px; color: #1a1a1a; margin-bottom: 8px; }
  pre { white-space: pre-wrap; font-family: inherit; font-size: 13.5px; color: #333; line-height: 1.7; }
}

.shadow-panel { padding-top: 4px; }


/* 拖放区。原来只有一个写着「拖入 / 选择视频」的按钮，可 <label> 不接受拖放，
   拖上去没有任何反应。这里给整个面板挂 drop 事件，并画出明确的落点。 */
.drop-zone {
  border: 2px dashed var(--c-line);
  border-radius: 12px;
  padding: 28px 20px;
  display: flex; flex-direction: column; align-items: center; gap: 14px;
  transition: border-color .15s ease, background-color .15s ease;
}
.drop-zone.active {
  border-color: var(--c-accent);
  background: color-mix(in srgb, var(--c-accent) 7%, transparent);
}
.drop-zone.busy { opacity: .75; }
.dz-main { font-size: 15px; color: var(--c-text-2); }
.dz-actions { display: flex; gap: 10px; }

.align-panel { padding-top: 4px; }
.align-audio-row { display: flex; align-items: center; gap: 10px; margin: 10px 0; }
.align-audio-player { width: 100%; margin: 12px 0; }
.align-list { margin-top: 16px; }
.align-item {
  display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px dashed #f0f0f0;
  &.current { background: #fafaf5; }
  &.done .align-idx { background: #e8f2e2; color: #4a7d3a; }
}
.align-idx {
  flex-shrink: 0; width: 22px; height: 22px; border-radius: 50%; background: #f0f0f0; color: #888;
  display: flex; align-items: center; justify-content: center; font-size: 11px;
}
.align-text { flex: 1; font-size: 13.5px; color: #333; }
.align-time { font-size: 11.5px; color: #8a6d2f; cursor: pointer; &:hover { text-decoration: underline; } }
.shadow-item {
  padding: 14px 0;
  border-bottom: 1px dashed #f0f0f0;
  &:last-child { border-bottom: none; }
}
.shadow-en {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15.5px;
  color: #1a1a1a;
  margin-bottom: 8px;
  .icon-btn { border: none; background: none; cursor: pointer; color: #555; line-height: 0; &:hover { color: #000; } }
}
.shadow-controls { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 13.5px; }
/* .shadow-score / .shadow-heard 是给分数和识别文本用的，两样都没了，样式一起删 */

/**
 * 划线卡（新划、改已有的、笔记里划都是这一张）：淡毛玻璃、无描边。
 * 荧光一行、画线一行，左边一个字的行名、中间六格、右边 ×（只去掉这一层）；下面线型三选一；最下面操作。
 * ~~深色底、三排白框格子、一个开关管荧光和线~~（2026-12-06 用户：挤、不好看，涂了荧光就画不了线）。
 */
.mark-menu {
  position: fixed;
  z-index: var(--z-overlay);
  width: 300px;
  box-sizing: border-box;
  padding: var(--space-sm) var(--space-sm) var(--space-xs);
  display: grid;
  gap: var(--space-xs);
  background: color-mix(in srgb, var(--c-surface) 84%, transparent);
  backdrop-filter: blur(16px) saturate(1.4);
  -webkit-backdrop-filter: blur(16px) saturate(1.4);
  border-radius: var(--radius-xl);
  box-shadow: var(--c-shadow);
  animation: mc-in var(--dur-enter) var(--ease-enter);
  button { font: inherit; color: inherit; border: none; background: none; cursor: pointer; }
  .mc-lane {
    display: grid; grid-template-columns: 3em minmax(0, 1fr) var(--hit); align-items: center; column-gap: var(--space-xs);
    > b { font-size: var(--text-xs); font-weight: 500; color: var(--c-text-2); }
    &.off > b, &.off .mc-sw { opacity: .35; pointer-events: none; }
  }
  .mc-sws { display: flex; justify-content: space-between; }
  .mc-sw {
    width: var(--hit); height: var(--hit); padding: 0; border-radius: var(--radius-md); display: grid; place-items: center;
    &:hover { background: var(--c-hover); }
    > i, > span { transition: transform var(--dur-base) var(--ease-enter); }
    &:hover > i, &:hover > span { transform: scale(1.15); }
  }
  .mc-fill > i { display: block; width: 18px; height: 18px; border-radius: 50%; }
  .mc-fill.on > i { box-shadow: 0 0 0 2px var(--c-surface), 0 0 0 3.5px var(--c-accent); }
  .mc-pen.on { background: var(--c-accent-soft); }
  .mc-clr {
    width: var(--hit); height: var(--hit); border-radius: var(--radius-md); color: var(--c-text-3); font-size: var(--icon);
    display: grid; place-items: center; visibility: hidden;
    &.vis { visibility: visible; }
    &:hover { background: var(--c-danger-soft); color: var(--c-danger); }
  }
  .mc-styles {
    display: flex; gap: 2px; padding: 2px; border-radius: var(--radius-lg); background: var(--c-surface-2);
    margin: 0 calc(var(--hit) + var(--space-xs)) 0 calc(3em + var(--space-xs));
    &.off { opacity: .35; pointer-events: none; }
    button {
      flex: 1; height: 28px; border-radius: var(--radius-md); font-size: var(--text-xs); color: var(--c-text-2);
      display: flex; align-items: center; justify-content: center; gap: 4px; white-space: nowrap;
      &:hover { color: var(--c-text); }
      &.on { background: var(--c-surface); color: var(--c-text); box-shadow: var(--c-shadow-sm); }
    }
  }
  .mc-acts {
    display: flex; flex-wrap: wrap; border-top: 1px solid var(--c-line-soft); padding-top: var(--space-2xs); margin-top: var(--space-2xs);
    button {
      flex: 1 0 auto; height: 30px; padding: 0 var(--space-xs); border-radius: var(--radius-md); font-size: var(--text-xs); color: var(--c-text-2);
      display: flex; align-items: center; justify-content: center; gap: 4px; white-space: nowrap;
      i { font-size: var(--icon-sm); }
      &:hover:not(:disabled) { background: var(--c-hover); color: var(--c-text); }
      &:disabled { opacity: .4; cursor: not-allowed; }
      &.danger:hover { background: var(--c-danger-soft); color: var(--c-danger); }
    }
  }
}
@keyframes mc-in { from { opacity: 0; transform: translateY(4px) scale(.97); } }
@media (max-width: 400px) { .mark-menu { width: calc(100vw - 16px); } }
.zh-clickable { cursor: pointer; &:hover { background: rgba(0,0,0,0.02); border-radius: 4px; } }
.menu-mask { position: fixed; inset: 0; z-index: 299; }

.side-panel { display: contents; }
.side-resizer {
  position: absolute; left: -3px; top: 0; bottom: 0; width: 7px;
  cursor: col-resize; z-index: 2;
  &:hover { background: color-mix(in srgb, var(--c-accent) 22%, transparent); }
}
.side-panel-body {
  position: fixed;
  right: 0;
  top: 44px;
  bottom: 0;
  width: clamp(300px, 26vw, 460px);
  background: var(--c-surface-2);
  border-left: 1px solid var(--c-line);
  box-shadow: -2px 0 12px rgba(0, 0, 0, 0.04);
  display: flex;
  flex-direction: column;
  z-index: 90;
}
.side-resize-handle {
  position: absolute; top: 0; right: -4px; bottom: 0; width: 8px; cursor: col-resize; z-index: 2;
  &:hover { background: color-mix(in srgb, var(--c-accent) 15%, transparent); }
}
.side-body-scroll { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 16px; overflow-y: auto; }
.mini-accordion {
  display: flex; align-items: center; justify-content: space-between; width: 100%;
  border: none; background: none; cursor: pointer; padding: 6px 2px; flex-shrink: 0;
  font-size: 13px; color: var(--c-text-2);
  &:hover { color: var(--c-text); }
}
.toc-list-inline { max-height: 160px; overflow-y: auto; margin-top: 4px; }
.toc-item {
  display: block; width: 100%; text-align: left; border: none; background: none; cursor: pointer;
  padding: 7px 8px; border-radius: 6px; font-size: 13.5px; color: var(--c-text-2);
  &:hover { background: color-mix(in srgb, var(--c-accent) 8%, transparent); }
}

.save-vocab-overlay {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.4); z-index: 350; display: flex; align-items: center; justify-content: center;
}
.save-vocab-box {
  background: #fff; border-radius: 12px; padding: 22px; width: min(360px, 90vw); box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
}
.svb-word { font-size: 16px; font-weight: 600; color: #1a1a1a; margin-bottom: 14px; }
.s-label { display: block; font-size: 12.5px; color: #666; margin-bottom: 6px; }
.svb-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
.section-split-box { width: min(440px, 90vw); }
.section-chip-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; max-height: 160px; overflow-y: auto; }
.section-chip { background: #f2ece0; border-radius: 6px; padding: 4px 10px; font-size: 12.5px; color: #5a4f3c; }

.notes-pager { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.np-btn {
  width: 26px; height: 26px; border-radius: 7px; cursor: pointer; font-size: 15px; line-height: 1;
  border: 1px solid var(--c-line); background: var(--c-surface); color: var(--c-text);
}
.np-btn:disabled { opacity: 0.35; cursor: default; }
.np-sel {
  flex: 1; min-width: 0; padding: 5px 8px; font-size: 12.5px; border-radius: 7px;
  border: 1px solid var(--c-line); background: var(--c-surface); color: inherit;
}
.notes-box { margin-top: 0; border-top: none; padding-top: 0; flex: 1; display: flex; flex-direction: column; min-height: 0; }
.notes-toolbar { display: flex; justify-content: flex-end; margin-bottom: 8px; flex-shrink: 0; }
.notes-ai-btn {
  border: 1px solid var(--c-line);
  background: var(--c-surface-2);
  color: var(--c-accent);
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  &:hover:not(:disabled) { background: color-mix(in srgb, var(--c-accent) 10%, var(--c-surface-2)); }
  &:disabled { opacity: 0.45; cursor: not-allowed; }
}
.notes-area {
  width: 100%; flex: 1; min-height: 160px; padding: 0; font-size: 13.5px; line-height: 1.7; outline: none; box-sizing: border-box; overflow-y: auto;
  &:empty::before { content: attr(data-placeholder); color: #999; pointer-events: none; }
}
/* 生词收进：平时一行字，点开往上弹出淡毛玻璃列表 */
.vocab-target { position: relative; flex-shrink: 0; margin-top: var(--space-xs); }
.vt-btn {
  display: inline-flex; align-items: center; gap: var(--space-2xs); max-width: 100%;
  padding: var(--space-2xs) var(--space-xs); border: none; border-radius: var(--radius-md);
  background: none; color: var(--c-text-3); font: inherit; font-size: var(--text-xs); cursor: pointer;
  transition: background var(--dur-base), color var(--dur-base);
  &:hover, &.open { background: var(--c-hover); color: var(--c-text-2); }
  i { flex-shrink: 0; font-size: var(--icon-sm, 14px); }
}
.vt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vt-caret { transition: transform var(--dur-slow) var(--ease-std); }
.vt-btn:not(.open) .vt-caret { transform: rotate(180deg); }
.vt-mask { position: fixed; inset: 0; z-index: var(--z-dropdown, 100); }
.vt-menu {
  position: absolute; left: 0; bottom: calc(100% + var(--space-2xs)); z-index: calc(var(--z-dropdown, 100) + 1);
  width: 240px; max-width: 100%; box-sizing: border-box;
  display: flex; flex-direction: column;
  padding: var(--space-2xs); border-radius: var(--radius-lg, 10px);
  background: color-mix(in srgb, var(--c-surface) 88%, transparent);
  backdrop-filter: blur(16px) saturate(1.2); -webkit-backdrop-filter: blur(16px) saturate(1.2);
  box-shadow: var(--c-shadow);
}
.vt-list { max-height: 260px; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; }
.vt-opt {
  display: flex; align-items: center; gap: var(--space-xs);
  min-height: 30px; padding: 0 var(--space-xs); border: none; border-radius: var(--radius-md);
  background: none; color: var(--c-text-2); font: inherit; font-size: var(--text-sm); text-align: left; cursor: pointer;
  &:hover { background: var(--c-hover); color: var(--c-text); }
  &.on { color: var(--c-accent); font-weight: 600; }
  i { flex-shrink: 0; }
}
.vt-opt-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vt-foot { display: flex; justify-content: flex-end; padding-top: var(--space-2xs); }
.vt-input {
  flex: 1; min-width: 0; padding: var(--space-2xs) var(--space-xs);
  border: none; border-bottom: 1px solid var(--c-accent); background: none;
  color: var(--c-text); font: inherit; font-size: var(--text-sm); outline: none;
}
.vt-pop-enter-active, .vt-pop-leave-active { transition: opacity var(--dur-base), transform var(--dur-base) var(--ease-std); }
.vt-pop-enter-from, .vt-pop-leave-to { opacity: 0; transform: translateY(4px); }
@media (max-width: 700px) {
  .reading { padding: 12px 14px 40px; flex-wrap: wrap; }
  .split-row { grid-template-columns: 1fr; gap: 4px; }
  .list-toolbar { flex-direction: column; align-items: stretch; }
  .list-search { width: auto; }
  .batch-bar { flex-direction: column; align-items: flex-start; }
  .article-row { flex-wrap: wrap; }
  .a-meta { order: 10; }
  .study-panel { width: 100%; }
  .save-vocab-box { width: calc(100vw - 32px); }
  .article-view { margin: 0; padding: 14px 14px 24px; }
  .side-panel-body { width: min(300px, 86vw); }
  .notes-area { min-height: 220px; }
}
.ghost-btn.disabled { opacity: 0.5; pointer-events: none; }

/* 跟读操作栏钉在窗口底部。
   文章长的时候滚到中间就够不着顶部的播放键了。
   同时给正文加一段下边距，栏不会压住最后几行字。 */
.shadow-bar {
  position: fixed;
  z-index: 60;
  display: flex; flex-direction: column; align-items: stretch; gap: 10px;
  /* 圆角从 999px（胶囊）改成 14px：里面现在是一列拉条，
     胶囊的大圆角会把两端的文字切掉。宽度也放到 420，数值不再挤出去。 */
  width: max-content; min-width: 460px;
  max-width: calc(100vw - var(--lb-nav-w, 178px) - 32px);
  padding: 8px 14px 10px; border-radius: 12px;
  background: var(--c-surface);
  border: 1px solid var(--c-line);
  box-shadow: 0 8px 28px rgba(0, 0, 0, .16);
}
/* 拖动手柄：整条顶部都能拖 */
.sb-drag {
  height: 14px; margin: -4px -6px 0; cursor: grab;
  display: flex; align-items: center; justify-content: center;
}
.sb-drag:active { cursor: grabbing; }
.sb-drag::before {
  content: ''; width: 38px; height: 4px; border-radius: 2px;
  background: var(--c-line);
}
/* 跟读模式下正文留出底栏的高度，最后几行才不会被盖住 */
.reading.shadow-on .content { padding-bottom: 96px; }
.sb-seek { width: 100%; accent-color: var(--c-accent); cursor: pointer; }
.sb-item {
  display: flex; align-items: center; gap: 6px;
  font-size: 13px; color: var(--c-text-2);
  flex-shrink: 0; white-space: nowrap;   /* 宁可挤别处，也不能把「跟读」两个字竖起来 */
}
.sb-item input { flex-shrink: 0; margin: 0; }
/* 控制条：播放键居中，两侧宽度相等，中间才是真的居中 */
.sb-row { display: flex; align-items: center; gap: 10px; flex-wrap: nowrap; }
.sb-left, .sb-right { flex: 1; min-width: 0; font-size: 12.5px; color: var(--c-text-2); }
/* 左侧三个控件横着排开。原来外层是个 label 又套了两个 label（HTML 不允许嵌套 label，
   点循环下拉会连带触发外层），而且没写 gap / nowrap，被挤到宽度不够时
   「跟读」两个字就竖起来了。 */
.sb-left { display: flex; align-items: center; gap: 12px; }
/* 跟读/复述放在播放键右边 —— 那侧地方宽裕，不会被挤到换行 */
/* 跟读/复述挪到播放键右边之后，这一侧要横向排开；
   text-align 是原来那条的，合并进来，别留两条 .sb-right */
.sb-right { display: flex; align-items: center; justify-content: flex-end; gap: 12px; text-align: right; }
.sb-idx { flex-shrink: 0; }
.sb-play { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.play-btn { min-width: 44px; font-size: 15px; display: inline-flex; align-items: center; justify-content: center; padding-left: 0; padding-right: 0; }
.sb-slider { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
/* 循环方式：一排小圆钮，选中的浮起来 */
.loop-seg {
  display: inline-flex; gap: var(--space-2xs); padding: var(--space-2xs);
  border-radius: var(--radius-full); background: var(--c-surface-2);
}
.loop-btn {
  width: 28px; height: 28px; padding: 0;
  display: inline-flex; align-items: center; justify-content: center;
  border: none; border-radius: var(--radius-full); background: none;
  color: var(--c-text-3); font-size: var(--icon-sm); cursor: pointer;
  transition: background var(--dur-base), color var(--dur-base), box-shadow var(--dur-base), transform var(--dur-fast);
  &:hover { color: var(--c-text); background: var(--c-hover); }
  &:active { transform: scale(.92); }
  &.on { background: var(--c-surface); color: var(--c-accent); box-shadow: var(--c-shadow-sm); }
}
.sl-pick {
  flex-shrink: 0; border: none; background: none; cursor: pointer;
  font-size: 12.5px; font-family: inherit; color: var(--c-text-2);
  padding: 2px 4px; border-radius: 6px;
  &:hover { background: var(--c-surface-2); }
}
.sl-range { flex: 1; min-width: 60px; accent-color: var(--c-accent); }
.sl-val { flex-shrink: 0; min-width: 3rem; text-align: right; color: var(--c-text-2); font-size: 12px; }

.sb-sel {
  padding: 4px 8px; border-radius: 7px; font-size: 12.5px;
  border: 1px solid var(--c-line); background: var(--c-surface); color: inherit;
}
/* 录音按钮：外圈半径跟着说话音量走 */
.mic-btn {
  position: relative;
  width: 30px; height: 30px; flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center;
  border: none; border-radius: 50%; cursor: pointer;
  background: var(--c-surface-2); color: var(--c-text-2);
  &:hover { color: var(--c-accent); }
  &.on { background: #c0392b; color: #fff; }
}
/* 声波竖条：每根一个频段，高度直接由实时数据给，不用 keyframes ——
   匀速动画看着是装饰，跟着声音走才是反馈 */
/**
 * 声波竖条。
 *
 * 用 transform: scaleY 而不是改 height —— 改 height 每帧都触发布局重排，
 * 同一行的按钮和文字会跟着微微抖动，手感发黏。transform 只走合成层，
 * 不影响周围任何元素。整块宽度也固定住，条数变化不会撑动布局。
 */
.wave {
  display: inline-flex; align-items: center; justify-content: center;
  gap: 3px; width: 44px; height: 22px; flex-shrink: 0;
}
.wave i {
  display: block; width: 3px; height: 100%;
  border-radius: 2px;
  background: #c0392b;
  transform-origin: center;
  transform: scaleY(.2);
  /* 平滑已经在数据层做了，这里只兜住采样间隔 */
  transition: transform .09s ease-out;
  will-change: transform;
}

/* 实时识别的文字：跟最终结果区分开，用虚线下划线表示"还在听" */
.live-text {
  font-size: 12.5px; color: var(--c-accent);
  border-bottom: 1px dashed currentColor; padding-bottom: 1px;
}

.rec-len { font-size: 12px; color: var(--c-text-2); }


/* 录音中的秒数。加录音时用了这个类却忘了写样式，全项扫描才发现 */
.rec-hint { font-size: 12px; color: #c0392b; flex-shrink: 0; }

/**
 * .icon-btn 的顶层样式。
 *
 * 本文件用了它 8 处（跟读那排的播放/连放/删除、对比面板里的按钮），
 * 但整个文件里只有 `.shadow-en .icon-btn` 那一份**嵌套**定义，
 * 以及下面这条 danger:hover —— 也就是说 .shadow-controls 和别处的
 * icon-btn 一直在吃浏览器默认的 button 样式（灰底 + 边框）。
 * WordCard.vue 里那份是 scoped 的，管不到这里。
 */
.icon-btn {
  border: none; background: none; padding: 2px; cursor: pointer;
  color: var(--c-text-2); line-height: 0;
  &:hover { color: var(--c-text); }
}
.icon-btn.danger:hover { color: var(--c-danger); }

.recite-wrap { margin-top: 6px; }
.recite-toggle {
  display: flex; align-items: center; gap: 6px; max-width: 100%;
  border: none; background: none; cursor: pointer; padding: 0;
  font-size: 12px; font-family: inherit; color: var(--c-text-2);
  &:hover { color: var(--c-accent); }
}
/* 收起时把内容露一行出来，不用展开也知道自己说了什么 */
.recite-peek {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12.5px;
}

.recite-inline {
  /* 一行起、跟着内容长。边框平时不画 —— 它多数时候只是承接识别结果，
     画个空框在那儿占视觉重量，聚焦时再显形就够了 */
  display: block; width: 100%; margin-top: 4px;
  padding: 4px 8px; border-radius: 6px;
  border: 1px solid transparent;
  font-size: 12.5px; font-family: inherit; line-height: 1.55;
  background: var(--c-surface-2); color: var(--c-text);
  resize: none; overflow: hidden;
  transition: border-color .15s ease, background-color .15s ease;
  &:hover { border-color: var(--c-line); }
  &:focus {
    outline: none;
    border-color: var(--c-accent);
    background: var(--c-surface);
  }
}

.shadow-zh {
  margin: 4px 0 0;
  font-size: 14px;
  line-height: 1.75;
  color: var(--c-text-2);
}

.shadow-item.playing {
  background: color-mix(in srgb, var(--c-accent) 10%, transparent);
  box-shadow: inset 3px 0 0 var(--c-accent);
  border-radius: 8px;
  /* 内边距要够，否则背景块紧贴文字，跟标记高亮的下边框叠在一起就"压住"了字。
     左边 3px 是 inset 阴影的宽度，再加 9px 才不会顶着首字母。 */
  padding: 8px 12px 8px 12px;
  margin: 0 -12px;
}
.shadow-item { padding: 6px 12px; margin: 0 -12px; line-height: 1.95; }


.append-mask {
  position: fixed; inset: 0; z-index: 3000;
  background: rgba(0, 0, 0, 0.45);
  display: flex; align-items: center; justify-content: center;
}
.append-box {
  width: min(460px, 88vw); max-height: 70vh;
  background: var(--c-surface); border-radius: 12px;
  padding: 18px; display: flex; flex-direction: column; gap: 12px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, .25);
}
.append-title { font-size: 15px; font-weight: 600; color: var(--c-text); }
.append-list { flex: 1; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
.append-item {
  display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
  padding: 9px 10px; border: none; background: none; border-radius: 8px;
  cursor: pointer; text-align: left; font-size: 14px;
  &:hover { background: var(--c-surface-2); }
}
.ai-title { color: var(--c-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-meta { flex-shrink: 0; color: var(--c-text-2); font-size: 12px; }
.append-empty { color: var(--c-text-2); font-size: 13px; margin: 8px 0; }
.merge-actions { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.grp-row {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: 8px;
  &:hover { background: var(--c-surface-2); }
}
.grp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.grp-cnt { flex-shrink: 0; color: var(--c-text-2); font-size: 12px; }
.toc-row { display: flex; align-items: center; gap: 6px; }
.toc-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.toc-mark { flex-shrink: 0; font-size: 12px; }
.toc-add {
  width: 100%; margin-top: 6px; padding: 7px 10px;
  border: 1px dashed var(--c-line); border-radius: 8px;
  background: none; color: var(--c-text-2); font-size: 13px; cursor: pointer;
  &:hover { color: var(--c-text); border-color: var(--c-text-2); }
}
</style>

<style>
/* 当前默认色加个圈，一眼看出收藏单词会用哪个 */
.color-dot.cur { box-shadow: 0 0 0 2px var(--c-surface), 0 0 0 3.5px var(--c-accent); }

/**
 * 自定义高亮色。
 *
 * 设置里选的颜色写进 --lb-custom-hl，这里用它上色。
 * 六个预设走各自的 .hl-xxx 类，自定义走这一条，两套互不干扰。
 */
.hl-custom {
  --hl-bg: var(--lb-custom-hl, #c9b287);
  --hl-ln: color-mix(in srgb, var(--lb-custom-hl, #c9b287) 70%, #000);
}

/* 每个颜色只定一对变量（底色、线色）：荧光用底色 + 下边线，画线用线色 —— 同一套颜色两种用法 */
.hl-sand { --hl-bg: #f3d98a; --hl-ln: #c9a227; }
.hl-sage { --hl-bg: #b8d4a8; --hl-ln: #6b9450; }
.hl-mist { --hl-bg: #a8c8dc; --hl-ln: #4a7fa0; }
.hl-rose { --hl-bg: #e8b0b0; --hl-ln: #c06868; }
.hl-lilac { --hl-bg: #c8b8e0; --hl-ln: #8868b8; }
.hl-clay { --hl-bg: #e0b088; --hl-ln: #b87038; }
.reading-mark { background: var(--hl-bg); border-bottom: 2px solid var(--hl-ln); border-radius: 2px; cursor: pointer; }
/*
 * 字下面画线：直线 / 双线 / 波浪线。
 * 用外层 span 的背景画，不用 text-decoration：Chromium 的波浪下划线在每个单词（每个 span）、每个空格处重新起头，
 * 高低接不上（2026-11-12 用户截图）。背景在整条线的 span 上连续铺，换行处也接着画。线色是这个颜色的 --hl-ln。
 */
.mk-line {
  /* 2026-11-21 加粗：直线 3px，双线两条 2px、间隔 3px（用户：线可以粗一点） */
  --ln-b: 2px;
  padding-bottom: 8px; cursor: pointer;
  background-image: linear-gradient(var(--hl-ln), var(--hl-ln));
  background-size: 100% 3px; background-position: 0 100%; background-repeat: no-repeat;
}
.mk-line.mk-double {
  background-image: linear-gradient(var(--hl-ln), var(--hl-ln)), linear-gradient(var(--hl-ln), var(--hl-ln));
  background-size: 100% var(--ln-b), 100% var(--ln-b);
  background-position: 0 100%, 0 calc(100% - 5px);
}
/* 波浪：一段正弦的 SVG（waveImage 按线色生成，行内变量 --wave-img），横向平铺 */
.mk-line.mk-wave {
  background-image: var(--wave-img);
  background-size: 14px 7px;
  background-position: 0 100%;
  background-repeat: repeat-x;
}
/* 划线菜单里的样子图标：一段只有线（或荧光）的短条，不带字。用 background-color，不用 background 简写（会把画线的背景图冲掉） */
.mark-menu .mm-ic { display: block; width: 20px; height: 9px; padding: 0; }
.mark-menu .mc-styles .mm-ic { width: 16px; height: 8px; }
.zh-marked { background: #fdf3e0; border-radius: 4px; padding: 2px 4px; margin: -2px -4px; }
.word-token { cursor: pointer; border-radius: 3px; padding: 0 1px; }
.word-token:hover { background: #fde9c8; }

.notes-area p { margin: 0 0 8px; }
/* 笔记里的内容：粘进来的表格、标题、列表；画线的句子；划的重点 */
.notes-area { overflow-wrap: break-word; word-break: normal; }
.notes-area h4 { margin: var(--space-sm) 0 var(--space-2xs); font-size: var(--text-sm); color: var(--c-text); }
.notes-area ul, .notes-area ol { margin: 0 0 8px; padding-left: 1.4em; }
.notes-area code { padding: 0 3px; border-radius: var(--radius-sm); background: var(--c-surface-2); font-size: 12px; }
.notes-area .note-table { max-width: 100%; overflow-x: auto; margin: 4px 0 10px; }
.notes-area table { border-collapse: collapse; font-size: 12px; line-height: 1.55; }
.notes-area th, .notes-area td { min-width: 6em; padding: 4px 6px; border: 1px solid var(--c-line); vertical-align: top; text-align: left; }
.notes-area th { background: var(--c-surface-2); font-weight: 600; color: var(--c-text); white-space: nowrap; }
.notes-area .note-sent { margin-top: 10px; line-height: 2.1; }
.notes-area .note-sent .note-mark-link { color: var(--c-text); text-decoration: none; }
.ns-line, .nm-line {
  text-decoration-line: underline; text-decoration-color: var(--hl-ln);
  text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-skip-ink: none;
}
.ns-double, .nm-double { text-decoration-style: double; }
.ns-wave, .nm-wave { text-decoration-style: wavy; text-decoration-thickness: 1.5px; }
.notes-area mark.nm { color: inherit; background: none; border-radius: 2px; }
.notes-area mark.nm-fill { background: var(--hl-bg); }
.notes-area .note-grammar { margin: 2px 0 10px 6px; padding-left: 10px; border-left: 2px solid var(--c-line); font-size: 12.5px; color: var(--c-text-2); }
.notes-area p:last-child { margin-bottom: 0; }
.notes-area strong { color: var(--c-text); }
.note-mark-link {
  color: var(--c-accent);
  text-decoration: underline;
  text-decoration-style: dotted;
  cursor: pointer;
}
.note-mark-link:hover { text-decoration-style: solid; }
.note-expand-btn {
  display: inline-flex; align-items: center; justify-content: center; vertical-align: 1px;
  min-width: 18px; height: 18px; margin: 0 1px; padding: 0 3px;
  border: none; border-radius: var(--radius-sm); background: none; cursor: pointer;
  color: var(--c-text-3); font-size: 11px; line-height: 1;
  transition: background var(--dur-base), color var(--dur-base);
}
.note-expand-btn:hover:not(:disabled) { background: var(--c-hover); color: var(--c-accent); }
.note-universe-btn {
  display: inline-flex; align-items: center; gap: 2px; padding: 0 var(--space-2xs);
  border: none; border-radius: var(--radius-sm); background: none; cursor: pointer;
  color: var(--c-text-3); font: inherit; font-size: var(--text-xs);
  transition: background var(--dur-base), color var(--dur-base);
}
.note-universe-btn:hover { background: var(--c-hover); color: var(--c-accent); }
.note-expand-btn:disabled { cursor: default; }
.note-word-detail {
  font-size: 12.5px; color: var(--c-text-2); margin: 2px 0 10px 6px; padding-left: 10px; border-left: 2px solid var(--c-line);
}
.note-word-detail p { margin: 0 0 4px; }
.note-word-detail p:last-child { margin-bottom: 0; }
.note-word-detail.collapsed { display: none; }
.note-word-detail .nd-ph { color: var(--c-text-2); margin-bottom: var(--space-2xs); }
.note-word-detail .nd-m { color: var(--c-text); margin-bottom: var(--space-2xs); }
.note-word-detail .nd-pos { display: inline-block; margin-right: var(--space-xs); padding: 0 var(--space-xs); border-radius: var(--radius-sm); background: var(--c-surface-2); color: var(--c-text-2); font-size: 11px; }
.note-word-detail .nd-k { margin: var(--space-xs) 0 var(--space-2xs); color: var(--c-text); font-weight: 600; }
.note-word-detail .nd-ex { margin-bottom: var(--space-2xs); }
.note-word-detail .nd-en { color: var(--c-text); }
.note-word-detail .nd-zh, .note-word-detail .nd-p, .note-word-detail .nd-li { color: var(--c-text-2); }
.note-word-detail .nd-tag { display: inline-block; margin: 0 var(--space-xs) var(--space-2xs) 0; padding: 0 var(--space-xs); border-radius: var(--radius-sm); background: var(--c-surface-2); }

.reader-wrap { position: relative; flex: 1; min-width: 0; }
.lb-toast {
  position: fixed; right: 20px; bottom: 20px; z-index: 200;
  max-width: min(460px, 80vw); padding: 11px 14px; border-radius: 10px;
  background: var(--c-text); color: var(--c-text-on-accent); font-size: 13px; line-height: 1.6;
  box-shadow: 0 6px 20px rgba(0,0,0,.18); cursor: pointer; white-space: pre-wrap;
}

/* 试题用满宽度：两栏并排时 1100 太窄，两边留一大片空白 */
.reading.exam-wide { max-width: none; padding-left: 16px; padding-right: 16px; }
.reading.exam-wide .article-view { padding-left: 16px; padding-right: 16px; }
.para-pair { margin-bottom: 1.2em; }
.para-pair .block { margin-bottom: 0.4em; }
/* 试题：左边正文、右边题目，各自滚动，像做题网站那样对照着看 */
.exam-wrap.on {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(360px, 1fr);
  gap: var(--space-xl);
  align-items: start;
}
.exam-wrap.on > .content,
.exam-wrap.on > .exam-side {
  max-height: calc(100vh - 140px);
  overflow-y: auto;
  padding-right: var(--space-sm);
}
.exam-wrap.on > .exam-side {
  position: sticky;
  top: var(--space-md);
  border-left: 1px solid var(--c-line-soft);
  padding-left: var(--space-lg);
}
.exam-passage-title { text-align: center; margin: 0 0 var(--space-lg); font-size: var(--text-lg); }
.exam-passage-sub {
  text-align: center; margin: calc(-1 * var(--space-sm)) 0 var(--space-lg);
  font-size: var(--text-sm); color: var(--c-text-2); font-style: italic;
}
.exam-passage-sub-zh { display: block; font-style: normal; color: var(--c-text-3); }
/* 作文：题目（题干、图、自己写）在左，范文在右 */
.exam-wrap.on.writing { grid-template-columns: minmax(360px, 1fr) minmax(0, 1.1fr); }
.exam-wrap.on.writing > .exam-side {
  order: -1;
  border-left: none;
  padding-left: 0;
  border-right: 1px solid var(--c-line-soft);
  padding-right: var(--space-lg);
}
/* 作文没有范文（四六级写作、翻译）：只有题目栏，居中一栏 */
.exam-wrap.on.writing.solo { grid-template-columns: minmax(0, 1fr); }
.exam-wrap.on.writing.solo > .content { display: none; }
.exam-wrap.on.writing.solo > .exam-side { width: 100%; max-width: 860px; margin: 0 auto; border-right: none; padding-right: 0; max-height: none; overflow: visible; position: static; }
/* 听力：题目和原文不并排，一次只看一样 */
.exam-wrap.on.listening { grid-template-columns: minmax(0, 1fr); }
.exam-wrap.on.listening > .exam-side { position: static; border-left: none; padding-left: 0; }
.exam-wrap.on.listening:not(.show-script) > .content,
.exam-wrap.on.listening.show-script > .exam-side { display: none; }
/* 听力对照：左边录音原文、右边题目，和阅读一样并排 */
.exam-wrap.on.listening.paired { grid-template-columns: minmax(0, 1.1fr) minmax(360px, 1fr); }
.exam-wrap.on.listening.paired > .content { display: block; }
.exam-wrap.on.listening.paired > .exam-side {
  display: block;
  position: sticky;
  top: var(--space-md);
  border-left: 1px solid var(--c-line-soft);
  padding-left: var(--space-lg);
}
/* 解析模式：原文里答案所在的句子 */
.exam-wrap .sentence-row.ev-sent,
.exam-wrap .split-row.ev-sent {
  margin-left: calc(-1 * var(--space-sm)); padding-left: var(--space-sm);
  border-left: 3px solid var(--c-success);
  background: var(--c-success-soft);
  border-radius: var(--radius-sm);
}
.exam-wrap span.ev-sent {
  background: var(--c-success-soft);
  border-radius: var(--radius-sm);
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
.exam-wrap .sentence-row.ev-focus,
.exam-wrap .split-row.ev-focus { border-left-color: var(--c-accent); background: var(--c-accent-soft); }
.exam-wrap span.ev-focus { background: var(--c-accent-soft); box-shadow: 0 2px 0 var(--c-accent); }
.q-tags { display: inline-flex; gap: var(--space-2xs); margin-right: var(--space-xs); vertical-align: 0.15em; }
/* 单句对照、左右分栏里句子是一整块：标记浮在句首，和句子同一行 */
.exam-wrap .en > .q-tags { float: left; margin-top: 0.3em; }
.q-tag {
  display: inline-flex; align-items: center;
  height: 1.45em; padding: 0 var(--space-2xs);
  border: none; border-radius: var(--radius-sm);
  background: var(--c-success); color: var(--c-text-on-accent);
  font: inherit; font-size: var(--text-xs); font-weight: 700; line-height: 1;
  cursor: pointer; user-select: none;
  transition: transform var(--dur-fast), filter var(--dur-fast);
}
.q-tag:hover { filter: brightness(1.1); transform: translateY(-0.1em); }
.q-tag.wrong { background: var(--c-danger); }
.q-tag.focus { background: var(--c-accent); }
@media (max-width: 900px) {
  .exam-wrap.on, .exam-wrap.on.listening.paired { grid-template-columns: 1fr; }
  .exam-wrap.on.listening.paired > .exam-side { position: static; border-left: none; padding-left: 0; }
  .exam-wrap.on.writing { grid-template-columns: 1fr; }
  .exam-wrap.on.writing > .exam-side { border-right: none; padding-right: 0; }
  .exam-wrap.on > .content, .exam-wrap.on > .exam-side { max-height: none; overflow: visible; }
  .exam-wrap.on > .exam-side { position: static; border-left: none; padding-left: 0; }
}
.toc-scroll {
  flex: 1; min-height: 0;
  overflow-y: auto;
  padding-top: var(--space-xs);
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}
.toc-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  border: none;
  border-radius: 0.5rem;
  background: transparent;
  color: var(--c-text-2);
  font-size: 0.95rem;
  line-height: 1.6;
  padding: 0.55rem 0.75rem;
  cursor: pointer;
  text-align: left;
  &:hover { background: var(--c-surface-2); color: var(--c-text); }
  &.on { background: var(--c-surface-2); color: var(--c-accent); font-weight: 600; }
}

@media (max-width: 1280px) {
}
@media (max-width: 860px) {
  .chapter-toc { display: none; }
}
.a-cleanup.stop { color: var(--c-danger); font-weight: 600; }
.a-cleanup, .a-export {
  border: none; background: none; color: #ccc; cursor: pointer; font-size: 13px;
  opacity: 0; transition: opacity .12s ease, color .12s ease; white-space: nowrap;
  &:disabled { cursor: default; color: #ddd; }
}
.article-row:hover .a-export { opacity: 1; }
.a-export:hover { color: var(--c-accent); }
.a-del { opacity: 0; transition: opacity .12s ease; }
.article-row:hover .a-del { opacity: 1; }
.article-row:hover .a-cleanup { opacity: 1; }
.a-cleanup:hover:not(:disabled) { color: var(--c-accent); }
.ghost-btn.disabled { opacity: 0.5; pointer-events: none; }





/* ---------- 录音对比面板 ---------- */
.rc-mask {
  position: fixed; inset: 0; z-index: 70;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .3);
  padding: 24px;
}
.rc-card {
  background: var(--c-surface); border-radius: 14px;
  width: min(720px, 100%); max-height: 80vh;
  display: flex; flex-direction: column;
  padding: 18px 20px;
  box-shadow: 0 16px 44px rgba(0, 0, 0, .2);
}
.rc-head { display: flex; align-items: center; justify-content: space-between; }
.rc-head h3 { margin: 0; font-size: 16px; }
.rc-sum { font-size: 13px; color: var(--c-text-2); margin: 6px 0 12px; }
.rc-list { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; }
.rc-row {
  display: flex; align-items: center; gap: 10px;
  padding: 7px 0; border-bottom: 1px solid var(--c-line);
  font-size: 13px;
}
.rc-hd { color: var(--c-text-2); font-size: 12px; border-bottom-width: 1px; }
.rc-no {
  width: 30px; flex-shrink: 0; text-align: center;
  color: var(--c-text-2); font-size: 12.5px;
  border: none; background: none; padding: 0;
}
.rc-link { cursor: pointer; &:hover { color: var(--c-accent); } }
.rc-text {
  flex: 1; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--c-text);
}
.rc-len { width: 52px; flex-shrink: 0; text-align: right; color: var(--c-text-2); }
.rc-verdict { width: 62px; flex-shrink: 0; text-align: right; color: var(--c-text-2); }
.rc-verdict.off { color: var(--c-accent); }
.rc-pad { width: 28px; flex-shrink: 0; }

/* ---------- 手机 / 横屏适配 ---------- */
@media (max-width: 600px) and (orientation: portrait) {
  .toolbar { gap: var(--space-xs); }
}
/* 手机横屏：保留左右两栏（覆盖上面 ≤900px 时改成上下叠的规则），压缩留白 */
@media (orientation: landscape) and (max-height: 540px) {
  .reading, .reading.exam-wide { padding: var(--space-2xs) var(--space-xs) var(--space-sm); gap: var(--space-xs); }
  .article-view, .reading.exam-wide .article-view { padding: var(--space-xs) var(--space-sm); border-radius: var(--radius-lg); }
  .article-title { font-size: var(--text-lg); }
  .toolbar {
    flex-wrap: nowrap; overflow-x: auto; gap: var(--space-xs); margin-bottom: var(--space-xs);
    -webkit-overflow-scrolling: touch; scrollbar-width: none;
    mask-image: linear-gradient(to right, black 92%, transparent); /* 遮罩只看透明度 */
  }
  .toolbar::-webkit-scrollbar { display: none; }
  .toolbar > * { flex-shrink: 0; }
  .exam-wrap.on, .exam-wrap.on.writing, .exam-wrap.on.listening.paired {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-sm);
    font-size: var(--text-sm);
  }
  .exam-wrap.on > .content,
  .exam-wrap.on > .exam-side {
    position: sticky; top: var(--space-2xs);
    max-height: calc(100vh - var(--space-sm));
    max-height: calc(100dvh - var(--space-sm));
    overflow-y: auto; overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }
  .exam-wrap.on > .exam-side { border-left: 1px solid var(--c-line-soft); padding-left: var(--space-sm); }
  .exam-wrap.on.writing > .exam-side { border-left: none; padding-left: 0; border-right: 1px solid var(--c-line-soft); padding-right: var(--space-sm); }
  .chapter-toc { display: none; }
  .exam-passage-title { margin-bottom: var(--space-xs); font-size: var(--text-base); }
}
/* 触屏没有悬停：靠 hover 才出现的删除 / 导出按钮常显 */
@media (hover: none) {
  .a-del, .a-export, .a-cleanup { opacity: 1; }
}
</style>
