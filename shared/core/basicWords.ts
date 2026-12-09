/**
 * 基础词：to、and、you、man、walk 这种人人都会的词。
 *
 * 2026-11-21 用户截图：听力原文里 to / MAN / and / you 满篇都是荧光，笔记里也冒出一串 to、and ——
 * 一个都没亲手划过。来路有三条，叠在一起就满屏了：
 *   1. 一键划线：跟读模式点一句话想从这句开始放，点到的那个词被顺手划上、收进生词
 *   2. 打开一章时把「收藏过的词」自动划上：收藏的口径是词库里 status = unknown，
 *      而练习里错两次的词也会被标成 unknown（听写错了个 to 就算）
 *   3. 同一个词在别处出现也染上：划了一个 to，整篇的 to 全亮
 * 这里给一张基础词表：这些词不自动划、不当作别处自动划线的来源、不跟着别处染色、点一下也不一键划。
 * 真想划还是可以：拖选、双击照样弹色板。
 */

const LIST = `
a an the this that these those some any no every each either neither all both half
i me my mine myself you your yours yourself yourselves he him his himself she her hers herself it its itself
we us our ours ourselves they them their theirs themselves one ones someone something anyone anything
everyone everything nobody nothing somebody anybody everybody
who whom whose which what when where why how whatever whoever
be am is are was were been being have has had having do does did done doing
will would shall should can could may might must ought need dare let
not no yes ok okay oh well so too very just also only even still yet already quite really
and or but nor if then than because as since though although while until unless whether
to of in on at by for from with about into onto over under up down out off through
across along around after before behind below above between among against during without within
near next past per via upon toward towards like
there here now then today tonight tomorrow yesterday always never often sometimes usually soon again ever
more most less least much many few little lot lots other another such same own enough
mr mrs ms miss sir madam
man men woman women boy boys girl girls child children kid kids baby people person family friend friends
mother father mum mom dad parent parents brother sister son daughter wife husband
day days week weeks month months year years time times morning afternoon evening night hour hours minute minutes
home house room school work job way thing things place places part side end name number world life
water food money book books car bus train shop street road city town country door window table
go goes went gone going come comes came coming get gets got getting give gives gave given
make makes made take takes took taken see sees saw seen look looks looked looking watch
know knows knew known think thinks thought say says said tell tells told ask asks asked
want wants wanted like likes liked love loves loved need needs needed try tries tried
use used using find found put puts keep kept leave left call called work worked
walk walks walked walking run runs ran running sit sat stand stood eat ate eaten drink drank
play played read write wrote written open opened close closed buy bought pay paid
help helped start started stop stopped live lived feel felt hear heard talk talked
good better best bad worse worst big bigger small little old new young long short high low
great nice fine sure right wrong first last next early late easy hard full free
two three four five six seven eight nine ten hundred thousand
`

const BASIC = new Set(LIST.split(/\s+/).filter(Boolean))

/** 去掉常见词尾再查一遍：walked → walk、children 已在表里 */
function stems(w: string): string[] {
  const out = [w]
  if (/'s$/.test(w)) out.push(w.slice(0, -2))
  if (/ies$/.test(w)) out.push(w.slice(0, -3) + 'y')
  if (/es$/.test(w)) out.push(w.slice(0, -2))
  if (/s$/.test(w)) out.push(w.slice(0, -1))
  if (/ed$/.test(w)) out.push(w.slice(0, -2), w.slice(0, -1))
  if (/ing$/.test(w)) out.push(w.slice(0, -3), w.slice(0, -3) + 'e')
  return out
}

/** 是不是基础词（只看单个词；词组、句子一律不算） */
export function isBasicWord(text: string): boolean {
  const w = String(text || '').trim().toLowerCase().replace(/[’]/g, "'")
  if (!w || /\s/.test(w)) return false
  if (w.length <= 2) return true
  return stems(w).some(s => BASIC.has(s))
}
