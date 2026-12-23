/**
 * meaning.ts — what headlines mean, in numbers, in any language (Dec 6, 2026)
 *
 * The joining pass (pipeline/join-meaning.ts) asks for the meaning of the
 * headlines of the day's biggest stories, to find one event told as two stories
 * in two languages. The meaning model is LaBSE (Google, Apache 2.0), which puts
 * a headline in any of 109 languages at 768 numbers, one event's headlines near
 * each other whatever their languages. On 3,456 of WorldPulse's own reports
 * from the night of Dec 5 it told one event's stories in two languages from two
 * events' better than five other models (meaning-core.ts has the details).
 *
 * Made on our own server, with nothing sent anywhere:
 *   - the model's files are downloaded once from Hugging Face at fixed
 *     revisions, each checked against its SHA-256, into the models folder
 *     (/app/models/meaning, 1.9 GB): the model in full precision, its numbers
 *     split into a file of their own as it downloads (onnx-split.ts), which
 *     the runtime maps from the disk instead of holding in memory;
 *   - the model runs in a process of its own (meaning-worker.ts) for the pass
 *     and stops after it, so its memory (about 550 MB, and pages of the
 *     numbers' file the system can drop) is the server's again within a
 *     minute or two; not started when the scraper's own memory leaves less
 *     than 900 MB under its ceiling;
 *   - each headline's numbers are kept 3 days in Redis (772 bytes: 8 bits a
 *     number), so a pass computes only the headlines that are new since the
 *     last (a headline takes about 15 ms).
 */

import { fork, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, promises as fs, readFileSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { redis } from './redis'
import { MEANING_DIMS, decodeMeaning, encodeMeaning } from './meaning-core'
import { splitOnnxModel, type SplitResult } from './onnx-split'

interface ModelFile {
  repo: string
  revision: string
  file: string
  /** its name in the models folder (for the model: its graph; its numbers are this name and .data) */
  local: string
  bytes: number
  sha256: string
}

/**
 * The model (Xenova's ONNX copy of LaBSE, in full precision: its 8-bit copies lose too much, onnx-split.ts), its
 * vocabulary, and sentence-transformers' last layer for it
 */
export const MEANING_FILES: Readonly<Record<'model' | 'vocab' | 'dense', ModelFile>> = {
  model: {
    repo: 'Xenova/LaBSE',
    revision: '147002d501fc76ecd313c631999ea796520fea74',
    file: 'onnx/model.onnx',
    local: 'labse-147002d-model.onnx',
    bytes: 1_881_589_973,
    sha256: '339cd9a1832a80c8f78eeb27ba1fdf4b3eaa7415e19458651f1659c38bf1de9a',
  },
  vocab: {
    repo: 'Xenova/LaBSE',
    revision: '147002d501fc76ecd313c631999ea796520fea74',
    file: 'vocab.txt',
    local: 'labse-147002d-vocab.txt',
    bytes: 5_220_781,
    sha256: '7453247caa2cf23116c1da332bec0cc1c9ef896b7803591a62ad2007b7a33c33',
  },
  dense: {
    repo: 'sentence-transformers/LaBSE',
    revision: '836121a0533e5664b21c7aacc5d22951f2b8b25b',
    file: '2_Dense/model.safetensors',
    local: 'labse-836121a-dense.safetensors',
    bytes: 2_362_528,
    sha256: 'f866c945fa2147ce4940c8ead0b4b20af4217e0f4664bd35f41c2a0967c4fe77',
  },
}

/** In the Redis keys and the pass's record: a change of model or files starts a new cache */
export const MEANING_MODEL = 'labse-147002d-f32'

/** How long a headline's numbers are kept */
const CACHE_TTL_S = 3 * 24 * 60 * 60
/** Headlines sent to the model at a time */
const CHUNK = 256
/** The most the model's process takes (measured Dec 6: 550 MB of its own after 300 headlines, 750 MB with the pages of its numbers) */
export const WORKER_PEAK_MB = 900
/** After a failed download, wait this long before trying again */
const RETRY_MS = 60 * 60_000

export function meaningDir(): string {
  return process.env.MEANING_DIR
    || path.join(process.env.FINGERPRINT_DIR || path.join(process.cwd(), '.cache', 'fingerprint'), 'meaning')
}

function fileUrl(f: ModelFile): string {
  return `https://huggingface.co/${f.repo}/resolve/${f.revision}/${f.file}`
}

async function download(f: ModelFile): Promise<Readable> {
  const res = await fetch(fileUrl(f), { signal: AbortSignal.timeout(f.bytes > 50_000_000 ? 30 * 60_000 : 2 * 60_000) })
  if (!res.ok || !res.body) throw new Error(`downloading ${f.file}: HTTP ${res.status}`)
  return Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0])
}

const tmpName = (file: string) => `${file}.${process.pid}.${Date.now()}.tmp`

/** Download a file, checking its size and SHA-256 as it comes, and put it in place only when both are right */
async function fetchChecked(f: ModelFile, dest: string): Promise<void> {
  const tmp = tmpName(dest)
  const hash = createHash('sha256')
  let bytes = 0
  const count = new Transform({
    transform(chunk: Buffer, _enc, done) {
      hash.update(chunk)
      bytes += chunk.length
      done(null, chunk)
    },
  })
  try {
    await pipeline(await download(f), count, createWriteStream(tmp))
    if (bytes !== f.bytes || hash.digest('hex') !== f.sha256) throw new Error(`${f.file} failed its checksum (${bytes} bytes)`)
    await fs.rename(tmp, dest)
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => undefined)
  }
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

async function sizeOf(file: string): Promise<number | null> {
  return (await fs.stat(file).catch(() => null))?.size ?? null
}

/** The model's graph, its numbers (.data) and what the split wrote (.json: sizes and checksums) */
function modelPaths(dir: string): { graph: string; data: string; record: string } {
  const graph = path.join(dir, MEANING_FILES.model.local)
  return { graph, data: `${graph}.data`, record: graph.replace(/\.onnx$/, '.json') }
}

/** Whether the split model in the folder is the pinned file's, as split (its numbers read again: 1.9 GB, once a start) */
async function splitModelOk(dir: string): Promise<boolean> {
  const p = modelPaths(dir)
  let rec: SplitResult
  try {
    rec = JSON.parse(await fs.readFile(p.record, 'utf8')) as SplitResult
  } catch {
    return false
  }
  const m = MEANING_FILES.model
  return rec.sourceSha256 === m.sha256 && rec.sourceBytes === m.bytes
    && await sizeOf(p.graph) === rec.graphBytes && await sizeOf(p.data) === rec.dataBytes
    && await sha256Of(p.graph) === rec.graphSha256 && await sha256Of(p.data) === rec.dataSha256
}

/** Download the model and split it as it comes; in place only when the download is the pinned file */
async function fetchSplit(dir: string): Promise<void> {
  const p = modelPaths(dir)
  const m = MEANING_FILES.model
  const tmpGraph = tmpName(p.graph)
  const tmpData = tmpName(p.data)
  try {
    for (const f of [p.record, p.graph, p.data]) await fs.rm(f, { force: true })
    // the graph names its numbers' file by the name it will have
    const rec = await splitOnnxModel(await download(m), tmpGraph, tmpData, path.basename(p.data))
    if (rec.sourceBytes !== m.bytes || rec.sourceSha256 !== m.sha256) {
      throw new Error(`${m.file} failed its checksum (${rec.sourceBytes} bytes)`)
    }
    await fs.rename(tmpData, p.data)
    await fs.rename(tmpGraph, p.graph)
    await fs.writeFile(p.record, JSON.stringify(rec, null, 1))
  } finally {
    await fs.rm(tmpGraph, { force: true }).catch(() => undefined)
    await fs.rm(tmpData, { force: true }).catch(() => undefined)
  }
}

/** The files checked since this start */
let checked = false
let failedAt = 0

/** The model's files in the models folder, downloaded and checked; throws when they can't be had */
export async function ensureMeaningFiles(): Promise<string> {
  const dir = meaningDir()
  if (checked) return dir
  if (failedAt && Date.now() - failedAt < RETRY_MS) throw new Error('the model download failed less than an hour ago')
  // tests never download 1.9 GB
  if (process.env.VITEST && !process.env.MEANING_ALLOW_DOWNLOAD) throw new Error('no model download in tests')
  try {
    await fs.mkdir(dir, { recursive: true })
    for (const f of [MEANING_FILES.vocab, MEANING_FILES.dense]) {
      const file = path.join(dir, f.local)
      if (await sizeOf(file) === f.bytes && await sha256Of(file) === f.sha256) continue
      await fs.rm(file, { force: true })
      await fetchChecked(f, file)
    }
    if (!(await splitModelOk(dir))) await fetchSplit(dir)
    checked = true
    return dir
  } catch (err) {
    failedAt = Date.now()
    throw err
  }
}

// ─── Room for the model ─────────────────────────────────────────────────────

/** The container's memory ceiling in MB (docker-compose.prod.yml mem_limit), null when there is none */
export function memoryCeilingMb(): number | null {
  for (const file of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const raw = readFileSync(file, 'utf8').trim()
      if (raw === 'max') return null
      const bytes = Number(raw)
      // cgroup v1 writes a huge number for "no limit"
      if (Number.isFinite(bytes) && bytes > 0 && bytes < 2 ** 50) return Math.round(bytes / 1_048_576)
    } catch {
      // not this cgroup version
    }
  }
  return null
}

/** Whether the model's process fits: the scraper's memory and the model's under the ceiling */
export function roomForModel(rssMb: number, ceilingMb: number | null): boolean {
  return ceilingMb === null ? true : rssMb + WORKER_PEAK_MB <= ceilingMb
}

// ─── The model's process ────────────────────────────────────────────────────

type WorkerMessage =
  | { type: 'ready'; ms: number }
  | { type: 'failed'; error: string }
  | { type: 'vectors'; id: number; vectors: Float32Array }
  | { type: 'error'; id: number; error: string }

class ModelProcess {
  private nextId = 1
  private waiting = new Map<number, { resolve: (v: Float32Array) => void; reject: (e: Error) => void }>()
  private gone: Error | null = null

  private constructor(private child: ChildProcess) {
    child.on('message', (raw: unknown) => {
      const msg = raw as WorkerMessage
      if (msg?.type === 'vectors' || msg?.type === 'error') {
        const w = this.waiting.get(msg.id)
        if (!w) return
        this.waiting.delete(msg.id)
        if (msg.type === 'vectors') w.resolve(msg.vectors)
        else w.reject(new Error(msg.error))
      }
    })
    child.on('exit', (code, signal) => {
      this.gone = new Error(`the model's process stopped (${signal ?? code})`)
      for (const w of this.waiting.values()) w.reject(this.gone)
      this.waiting.clear()
    })
  }

  /** Start it and wait until the model is loaded (at most 5 minutes) */
  static start(dir: string): Promise<{ proc: ModelProcess; loadMs: number }> {
    const script = path.join(__dirname, 'meaning-worker.js')
    if (!existsSync(script)) return Promise.reject(new Error('no meaning-worker.js next to meaning.js (not built)'))
    const child = fork(script, [dir, MEANING_FILES.model.local, MEANING_FILES.vocab.local, MEANING_FILES.dense.local], {
      serialization: 'advanced',
      // the scraper's own heap limit isn't the model's: its heap holds the vocabulary (about 100 MB)
      execArgv: ['--max-old-space-size=384'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })
    // the reader comes first: the model gets the processors it leaves
    try { if (child.pid) os.setPriority(child.pid, 10) } catch { /* not allowed here */ }
    const proc = new ModelProcess(child)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { proc.stop(); reject(new Error("the model's process didn't load in 5 minutes")) }, 5 * 60_000)
      const onMessage = (raw: unknown) => {
        const msg = raw as WorkerMessage
        if (msg?.type === 'ready') { cleanup(); resolve({ proc, loadMs: msg.ms }) }
        if (msg?.type === 'failed') { cleanup(); proc.stop(); reject(new Error(`the model didn't load: ${msg.error}`)) }
      }
      const onExit = (code: number | null, signal: string | null) => { cleanup(); reject(new Error(`the model's process stopped while loading (${signal ?? code})`)) }
      const cleanup = () => { clearTimeout(timer); child.off('message', onMessage); child.off('exit', onExit) }
      child.on('message', onMessage)
      child.on('exit', onExit)
    })
  }

  embed(texts: string[]): Promise<Float32Array> {
    if (this.gone) return Promise.reject(this.gone)
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error("the model's process took over 10 minutes"))
      }, 10 * 60_000)
      this.waiting.set(id, {
        resolve: v => { clearTimeout(timer); resolve(v) },
        reject: e => { clearTimeout(timer); reject(e) },
      })
      this.child.send({ id, texts }, err => {
        if (err) { this.waiting.delete(id); clearTimeout(timer); reject(err) }
      })
    })
  }

  /** It exits when the scraper stops listening; stopped outright if still there 10 s later */
  stop(): void {
    try { if (this.child.connected) this.child.disconnect() } catch { /* already gone */ }
    const kill = setTimeout(() => { try { this.child.kill('SIGKILL') } catch { /* gone */ } }, 10_000)
    kill.unref?.()
    this.child.once('exit', () => clearTimeout(kill))
  }
}

// ─── Headlines in, numbers out ──────────────────────────────────────────────

export interface MeaningRun {
  /** numbers per headline asked for, in order; null when a headline has none (empty, or the model wasn't run) */
  vectors: Array<Float32Array | null>
  /** different headlines among those asked for */
  distinct: number
  /** of those, found in Redis */
  cached: number
  /** of those, computed now */
  computed: number
  /** loading the model, and computing */
  loadMs: number
  computeMs: number
  /** why none were computed when some were needed: no room, no model, or an error */
  skipped: string | null
}

/** The texts' numbers for a pass: from Redis, or computed (and kept) by a model process started for this call */
export type MeaningSource = (texts: string[]) => Promise<MeaningRun>

function cacheKey(text: string): string {
  return `meaning:${MEANING_MODEL}:${createHash('sha256').update(text).digest('hex').slice(0, 24)}`
}

async function fromCache(keys: string[]): Promise<Array<Buffer | null>> {
  const out: Array<Buffer | null> = []
  for (let i = 0; i < keys.length; i += 500) {
    const part = keys.slice(i, i + 500)
    try {
      out.push(...await redis.mgetBuffer(...part))
    } catch {
      out.push(...part.map(() => null))
    }
  }
  return out
}

async function toCache(entries: Array<[string, Float32Array]>): Promise<void> {
  for (let i = 0; i < entries.length; i += 500) {
    const p = redis.pipeline()
    for (const [key, v] of entries.slice(i, i + 500)) p.setex(key, CACHE_TTL_S, encodeMeaning(v))
    await p.exec().catch(() => undefined)
  }
}

export interface MeaningStatus { at: string | null; ok: boolean; error: string | null }
let status: MeaningStatus = { at: null, ok: false, error: null }
export function meaningStatus(): MeaningStatus { return { ...status } }

/**
 * The meaning of each text (headlines; empty ones get null): what Redis has, and the rest from the model, started
 * for this call and stopped at its end. When the model can't run (no room under the memory ceiling, no files, an
 * error), the texts Redis had keep their numbers and `skipped` says why the others have none.
 */
export const headlineMeanings: MeaningSource = async (texts) => {
  const clean = texts.map(t => String(t ?? '').trim())
  const distinct = [...new Set(clean.filter(Boolean))]
  const keys = distinct.map(cacheKey)
  const found = new Map<string, Float32Array>()
  const cachedBufs = await fromCache(keys)
  distinct.forEach((t, i) => {
    const v = decodeMeaning(cachedBufs[i])
    if (v) found.set(t, v)
  })
  const cached = found.size
  const missing = distinct.filter(t => !found.has(t))
  let skipped: string | null = null
  let loadMs = 0
  let computeMs = 0
  let computed = 0
  if (missing.length > 0) {
    const rssMb = Math.round(process.memoryUsage().rss / 1_048_576)
    const ceiling = memoryCeilingMb()
    if (!roomForModel(rssMb, ceiling)) {
      skipped = `no room: the scraper takes ${rssMb} MB of ${ceiling} MB`
    } else {
      let proc: ModelProcess | null = null
      try {
        const dir = await ensureMeaningFiles()
        const started = await ModelProcess.start(dir)
        proc = started.proc
        loadMs = started.loadMs
        const t0 = Date.now()
        for (let i = 0; i < missing.length; i += CHUNK) {
          const part = missing.slice(i, i + CHUNK)
          const flat = await proc.embed(part)
          if (flat.length !== part.length * MEANING_DIMS) throw new Error("the model's process sent the wrong number of numbers")
          const fresh: Array<[string, Float32Array]> = []
          part.forEach((t, k) => {
            const v = flat.slice(k * MEANING_DIMS, (k + 1) * MEANING_DIMS)
            found.set(t, v)
            fresh.push([cacheKey(t), v])
          })
          computed += part.length
          await toCache(fresh)
        }
        computeMs = Date.now() - t0
        status = { at: new Date().toISOString(), ok: true, error: null }
      } catch (err) {
        skipped = String((err as Error)?.message ?? err).slice(0, 200)
        status = { at: new Date().toISOString(), ok: false, error: skipped }
      } finally {
        proc?.stop()
      }
    }
  }
  return {
    vectors: clean.map(t => (t ? found.get(t) ?? null : null)),
    distinct: distinct.length,
    cached,
    computed,
    loadMs,
    computeMs,
    skipped,
  }
}

/** For tests: forget that the files were checked */
export function resetMeaningFiles(): void {
  checked = false
  failedAt = 0
  status = { at: null, ok: false, error: null }
}
