/**
 * meaning-worker.ts — the meaning model (LaBSE) in a process of its own (Dec 6, 2026)
 *
 * Started by meaning.ts for a joining pass and stopped when the pass is done:
 * the model takes about 600 MB while it runs and 900 MB while it loads, and a
 * process of its own gives all of it back to the server when it exits (one that
 * stays up keeps much of what it once used). It reads the model's files from
 * the folder it is given (meaning.ts has checked them), runs on 2 of the
 * server's 4 processors, and sends back 768 numbers per headline.
 *
 * Messages: { id, texts } in; { id, vectors } back, vectors holding texts.length
 * × 768 numbers in order, or { id, error }. It exits when the scraper stops
 * listening (the pass is done, or the scraper stopped).
 */

import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import {
  MEANING_DIMS, batchesByLength, labseTokenIds, labseVocab, parseDense, poolFirstPiece,
  type DenseLayer, type LabseVocab,
} from './meaning-core'

/** What this file needs of onnxruntime-node */
interface OrtTensor { data: Float32Array }
interface OrtSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>
  release(): Promise<void>
}
interface Ort {
  Tensor: new (type: 'int64', data: BigInt64Array, dims: number[]) => unknown
  InferenceSession: { create(file: string, options: Record<string, unknown>): Promise<OrtSession> }
}

const BATCH = 16

interface Loaded { ort: Ort; session: OrtSession; vocab: LabseVocab; dense: DenseLayer }

async function load(dir: string, files: { model: string; vocab: string; dense: string }): Promise<Loaded> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ort = require('onnxruntime-node') as Ort
  const [vocabText, denseBuf] = await Promise.all([
    fs.readFile(path.join(dir, files.vocab), 'utf8'),
    fs.readFile(path.join(dir, files.dense)),
  ])
  const session = await ort.InferenceSession.create(path.join(dir, files.model), {
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
    // no arena kept for the model's working memory: about 70 MB less while it runs, as fast (measured Dec 6)
    enableCpuMemArena: false,
    enableMemPattern: false,
  })
  return { ort, session, vocab: labseVocab(vocabText), dense: parseDense(denseBuf) }
}

async function embed(m: Loaded, texts: string[]): Promise<Float32Array> {
  const ids = texts.map(t => labseTokenIds(m.vocab, t))
  const out = new Float32Array(texts.length * MEANING_DIMS)
  for (const batch of batchesByLength(ids.map(x => x.length), BATCH)) {
    const len = Math.max(...batch.map(i => ids[i]!.length))
    const inputIds = new BigInt64Array(batch.length * len)
    const mask = new BigInt64Array(batch.length * len)
    batch.forEach((i, row) => ids[i]!.forEach((id, col) => {
      inputIds[row * len + col] = BigInt(id)
      mask[row * len + col] = 1n
    }))
    const tensor = (data: BigInt64Array) => new m.ort.Tensor('int64', data, [batch.length, len])
    const res = await m.session.run({
      input_ids: tensor(inputIds),
      attention_mask: tensor(mask),
      token_type_ids: tensor(new BigInt64Array(batch.length * len)),
    })
    const hidden = res.last_hidden_state?.data
    if (!hidden) throw new Error('the model gave no last_hidden_state')
    batch.forEach((i, row) => out.set(poolFirstPiece(hidden, row * len * MEANING_DIMS, m.dense), i * MEANING_DIMS))
  }
  return out
}

async function main(): Promise<void> {
  const [dir, model, vocab, dense] = process.argv.slice(2)
  if (!process.send || !dir || !model || !vocab || !dense) {
    process.exitCode = 2
    return
  }
  const send = (msg: unknown) => { try { process.send?.(msg) } catch { /* the scraper stopped listening */ } }
  process.on('disconnect', () => process.exit(0))
  const started = Date.now()
  let loaded: Loaded
  try {
    loaded = await load(dir, { model, vocab, dense })
  } catch (err) {
    send({ type: 'failed', error: String((err as Error)?.message ?? err).slice(0, 300) })
    process.exit(1)
  }
  send({ type: 'ready', ms: Date.now() - started })
  // one request at a time, in order
  let queue = Promise.resolve()
  process.on('message', (msg: { id?: number; texts?: unknown }) => {
    queue = queue.then(async () => {
      const id = msg?.id
      const texts = Array.isArray(msg?.texts) ? msg.texts.map(t => String(t ?? '')) : null
      if (typeof id !== 'number' || !texts) return
      try {
        send({ type: 'vectors', id, vectors: await embed(loaded, texts) })
      } catch (err) {
        send({ type: 'error', id, error: String((err as Error)?.message ?? err).slice(0, 300) })
      }
    })
  })
}

void main()
