/**
 * 整本书（或单篇）打成一个 .zip 带走：
 *
 *   manifest.json          版本、导出时间、里面有什么
 *   book.json              书本身（章节顺序、每章的笔记）；单篇导出时没有
 *   articles/NN.json       每一章完整的记录：原文、译文、对轴时间、划线、笔记、题目、答案、解析、自己的作答
 *   audio/NN.<ext>         每一章的音频文件（项目里存着的那份）
 *
 * 导回来时：文章记录原样写回（id 冲突就换新 id），音频重新存进项目，audioUrl 指向新文件。
 *
 * zip 用「仅存储、不压缩」格式自己写 —— 音频本来就是压缩过的，再压没意义；
 * 这样不用加依赖，导出的文件用系统自带的解压也能打开。
 */

/* ---------- 最小 zip（store） ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipEntry { name: string; data: Uint8Array }

export function makeZip(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder()
  const d = new Date()
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const name = enc.encode(e.name)
    const crc = crc32(e.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true)          // 文件名是 UTF-8
    local.setUint16(8, 0, true)               // 不压缩
    local.setUint16(10, dosTime, true)
    local.setUint16(12, dosDate, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, e.data.length, true)
    local.setUint32(22, e.data.length, true)
    local.setUint16(26, name.length, true)
    parts.push(new Uint8Array(local.buffer), name, e.data)

    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true)
    cd.setUint16(4, 20, true)
    cd.setUint16(6, 20, true)
    cd.setUint16(8, 0x0800, true)
    cd.setUint16(12, dosTime, true)
    cd.setUint16(14, dosDate, true)
    cd.setUint32(16, crc, true)
    cd.setUint32(20, e.data.length, true)
    cd.setUint32(24, e.data.length, true)
    cd.setUint16(28, name.length, true)
    cd.setUint32(42, offset, true)
    central.push(new Uint8Array(cd.buffer), name)
    offset += 30 + name.length + e.data.length
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, cdSize, true)
  end.setUint32(16, offset, true)
  const all = [...parts, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0))
  let p = 0
  for (const a of all) { out.set(a, p); p += a.length }
  return out
}

/** 只读本模块写出的（不压缩的）zip */
export function readZip(buf: Uint8Array): ZipEntry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('不是 zip 文件')
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const out: ZipEntry[] = []
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录损坏')
    const method = dv.getUint16(p + 10, true)
    const size = dv.getUint32(p + 20, true)
    const nameLen = dv.getUint16(p + 28, true)
    const extraLen = dv.getUint16(p + 30, true)
    const commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    if (method !== 0) throw new Error('这个 zip 被重新压缩过，请用导出时的原文件')
    const lNameLen = dv.getUint16(local + 26, true)
    const lExtraLen = dv.getUint16(local + 28, true)
    const start = local + 30 + lNameLen + lExtraLen
    out.push({ name, data: buf.subarray(start, start + size) })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

/* ---------- 打包 / 解包 ---------- */

export const PACKAGE_KIND = 'languagebridge-package'

export interface PackageInput {
  book?: any
  articles: any[]
  /** 取某一篇的音频，没有返回 null */
  audioOf: (a: any) => Promise<Blob | null>
}

const extOf = (a: any, blob: Blob) => {
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(String(a.audioFileName || a.audioUrl || ''))?.[1]
  if (fromName) return fromName.toLowerCase()
  return /mpeg|mp3/.test(blob.type) ? 'mp3' : /wav/.test(blob.type) ? 'wav' : /mp4|m4a|aac/.test(blob.type) ? 'm4a' : 'bin'
}

export async function buildPackage(input: PackageInput): Promise<{ zip: Uint8Array; audioCount: number; missingAudio: string[] }> {
  const enc = new TextEncoder()
  const entries: ZipEntry[] = []
  const list: { file: string; title: string; audio?: string }[] = []
  const missingAudio: string[] = []
  let audioCount = 0
  for (let i = 0; i < input.articles.length; i++) {
    const a = input.articles[i]
    const no = String(i + 1).padStart(2, '0')
    let audio: string | undefined
    if (a.audioUrl || a.audioFileName) {
      const blob = await input.audioOf(a).catch(() => null)
      if (blob && blob.size) {
        audio = `audio/${no}.${extOf(a, blob)}`
        entries.push({ name: audio, data: new Uint8Array(await blob.arrayBuffer()) })
        audioCount++
      } else missingAudio.push(a.title)
    }
    // 只在本机有意义的东西不带：本地文件地址、blob 地址
    const rec = { ...a, audioUrl: undefined, partOfBook: undefined }
    entries.push({ name: `articles/${no}.json`, data: enc.encode(JSON.stringify(rec)) })
    list.push({ file: `articles/${no}.json`, title: a.title, audio })
  }
  if (input.book) entries.push({ name: 'book.json', data: enc.encode(JSON.stringify(input.book)) })
  const manifest = { kind: PACKAGE_KIND, version: 1, exportedAt: new Date().toISOString(), book: input.book?.title || null, articles: list }
  entries.unshift({ name: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) })
  return { zip: makeZip(entries), audioCount, missingAudio }
}

export interface UnpackedArticle { record: any; audio?: Blob; audioName?: string }

export function unpackPackage(buf: Uint8Array): { book: any | null; articles: UnpackedArticle[] } {
  const files = new Map(readZip(buf).map(e => [e.name, e.data]))
  const dec = new TextDecoder()
  const json = (n: string) => { const d = files.get(n); return d ? JSON.parse(dec.decode(d)) : null }
  const manifest = json('manifest.json')
  if (manifest?.kind !== PACKAGE_KIND) throw new Error('不是 LanguageBridge 导出的包')
  const articles: UnpackedArticle[] = manifest.articles.map((m: any) => {
    const d = m.audio ? files.get(m.audio) : undefined
    return {
      record: json(m.file),
      audio: d ? new Blob([d.slice()]) : undefined,
      audioName: m.audio ? m.audio.split('/').pop() : undefined
    }
  }).filter((x: UnpackedArticle) => x.record)
  return { book: json('book.json'), articles }
}
