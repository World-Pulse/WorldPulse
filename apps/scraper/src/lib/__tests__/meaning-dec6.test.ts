/**
 * The meaning model's plain code (Dec 6, 2026; lib/meaning-core.ts, lib/meaning.ts): its word pieces against the
 * reference tokenizer's, its last layer, the 8-bit copies kept in Redis, and the numbers from Redis without the model.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'

const store = new Map<string, Buffer>()
vi.mock('../redis', () => ({
  redis: {
    mgetBuffer: vi.fn(async (...keys: string[]) => keys.map(k => store.get(k) ?? null)),
    pipeline: vi.fn(() => {
      const ops: Array<[string, Buffer]> = []
      const p = { setex: (k: string, _ttl: number, v: Buffer) => { ops.push([k, v]); return p }, exec: async () => { for (const [k, v] of ops) store.set(k, v); return [] } }
      return p
    }),
  },
}))

const core = await import('../meaning-core')
const meaning = await import('../meaning')
const { labseClean, labseTokenIds, parseDense, poolFirstPiece, batchesByLength, encodeMeaning, decodeMeaning, meaningSimilarity, MEANING_DIMS } = core

interface Fixture { vocab: Record<string, number>; headlines: Array<{ lang: string; text: string; ids: number[] }> }
const fixture: Fixture = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'labse-tokens.json'), 'utf8'))
const vocab = {
  ids: new Map(Object.entries(fixture.vocab)),
  unk: fixture.vocab['[UNK]']!,
  cls: fixture.vocab['[CLS]']!,
  sep: fixture.vocab['[SEP]']!,
}

function unit(seed: number): Float32Array {
  const v = new Float32Array(MEANING_DIMS)
  let x = seed
  for (let i = 0; i < MEANING_DIMS; i++) { x = (x * 1103515245 + 12345) % 2 ** 31; v[i] = x / 2 ** 31 - 0.5 }
  const n = Math.hypot(...v)
  return v.map(a => a / n)
}

describe('word pieces (the reference tokenizer: Hugging Face tokenizers, LaBSE tokenizer.json)', () => {
  it('gives the reference ids for headlines in 41 languages and the hard cases', () => {
    expect(fixture.headlines.length).toBeGreaterThanOrEqual(80)
    const langs = new Set(fixture.headlines.map(h => h.lang))
    expect(langs.size).toBeGreaterThanOrEqual(40)
    const wrong = fixture.headlines.filter(h => JSON.stringify(labseTokenIds(vocab, h.text)) !== JSON.stringify(h.ids))
    expect(wrong.map(h => h.text)).toEqual([])
  })

  it('reads at most 64 pieces, [CLS] first and [SEP] last; a word over 100 characters is one unknown piece', () => {
    const long = fixture.headlines.find(h => h.text.startsWith('word0 word1'))!
    const ids = labseTokenIds(vocab, long.text)
    expect(ids).toHaveLength(64)
    expect(ids[0]).toBe(vocab.cls)
    expect(ids[63]).toBe(vocab.sep)
    const huge = fixture.headlines.find(h => h.text.startsWith('Pneumonoultra'))!
    expect(labseTokenIds(vocab, huge.text)[1]).toBe(vocab.unk)
  })

  it('cleans as BERT does without lower-casing: spaces of every kind one space, control and zero-width characters out, Chinese characters spaced', () => {
    expect(labseClean('A b c\td\r\ne')).toBe('A b c d  e')
    expect(labseClean('x​y﻿z\u0085w')).toBe('xyzw')
    expect(labseClean('火災で')).toBe(' 火  災 で')
    expect(labseClean('Éthiopie')).toBe('Éthiopie')
  })
})

describe('the last layer (sentence-transformers LaBSE 2_Dense: 768 × 768, tanh, then length 1)', () => {
  function safetensors(weight: Float32Array, bias: Float32Array, shape = [MEANING_DIMS, MEANING_DIMS]): Buffer {
    const header = JSON.stringify({
      'linear.bias': { dtype: 'F32', shape: [MEANING_DIMS], data_offsets: [0, bias.byteLength] },
      'linear.weight': { dtype: 'F32', shape, data_offsets: [bias.byteLength, bias.byteLength + weight.byteLength] },
    })
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length))
    return Buffer.concat([len, Buffer.from(header), Buffer.from(bias.buffer), Buffer.from(weight.buffer)])
  }

  it('reads the layer and applies it to the first piece', () => {
    const weight = new Float32Array(MEANING_DIMS * MEANING_DIMS)
    for (let i = 0; i < MEANING_DIMS; i++) weight[i * MEANING_DIMS + i] = 2           // 2 × the input
    const bias = new Float32Array(MEANING_DIMS).fill(0.1)
    const dense = parseDense(safetensors(weight, bias))
    const hidden = new Float32Array(3 * MEANING_DIMS)
    for (let i = 0; i < MEANING_DIMS; i++) hidden[MEANING_DIMS + i] = i % 2 ? 0.5 : -0.25   // the second row
    const v = poolFirstPiece(hidden, MEANING_DIMS, dense)
    const expected = Array.from({ length: MEANING_DIMS }, (_, i) => Math.tanh(2 * (i % 2 ? 0.5 : -0.25) + 0.1))
    const n = Math.hypot(...expected)
    expect(v[0]).toBeCloseTo(expected[0]! / n, 6)
    expect(v[1]).toBeCloseTo(expected[1]! / n, 6)
    expect(meaningSimilarity(v, v)).toBeCloseTo(1, 6)
  })

  it('turns down a file of another shape', () => {
    expect(() => parseDense(safetensors(new Float32Array(16), new Float32Array(MEANING_DIMS), [4, 4]))).toThrow(/expected shape/)
    expect(() => parseDense(Buffer.alloc(4))).toThrow()
  })
})

describe('headlines in batches of about one length, and the numbers kept in Redis', () => {
  it('batches by length, shortest first, each headline once', () => {
    const b = batchesByLength([9, 3, 7, 3, 12], 2)
    expect(b).toEqual([[1, 3], [2, 0], [4]])
  })

  it('keeps 772 bytes a headline and gives back nearly the same numbers', () => {
    const v = unit(7)
    const buf = encodeMeaning(v)
    expect(buf).toHaveLength(772)
    const back = decodeMeaning(buf)!
    expect(meaningSimilarity(v, back)).toBeGreaterThan(0.9999)
    expect(decodeMeaning(buf.subarray(0, 100))).toBeNull()
    expect(decodeMeaning(null)).toBeNull()
    expect(decodeMeaning(Buffer.alloc(772))).toBeNull()
  })
})

describe('the model files and the room it needs', () => {
  it('pins each file to a revision, a size and a SHA-256', () => {
    for (const f of Object.values(meaning.MEANING_FILES)) {
      expect(f.revision).toMatch(/^[0-9a-f]{40}$/)
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(f.bytes).toBeGreaterThan(1_000_000)
    }
    expect(meaning.MEANING_FILES.model.file).toBe('onnx/model.onnx')
  })

  it('starts the model only with 900 MB to spare under the ceiling', () => {
    expect(meaning.roomForModel(400, 2400)).toBe(true)
    expect(meaning.roomForModel(1500, 2400)).toBe(true)
    expect(meaning.roomForModel(1501, 2400)).toBe(false)
    expect(meaning.roomForModel(3000, null)).toBe(true)
  })
})

describe('headlineMeanings: Redis first, the model for the rest', () => {
  beforeEach(() => { store.clear(); meaning.resetMeaningFiles() })

  it('gives the numbers Redis has, once a headline, and says why the others have none (no model in tests)', async () => {
    const known = unit(3)
    const { createHash } = await import('node:crypto')
    const key = `meaning:${meaning.MEANING_MODEL}:${createHash('sha256').update('Tunnel fire in China').digest('hex').slice(0, 24)}`
    store.set(key, encodeMeaning(known))
    const run = await meaning.headlineMeanings(['Tunnel fire in China', '  Tunnel fire in China ', '', 'Fuego en un túnel en China'])
    expect(run.distinct).toBe(2)
    expect(run.cached).toBe(1)
    expect(run.computed).toBe(0)
    expect(meaningSimilarity(run.vectors[0]!, known)).toBeGreaterThan(0.9999)
    expect(meaningSimilarity(run.vectors[1]!, known)).toBeGreaterThan(0.9999)
    expect(run.vectors[2]).toBeNull()
    expect(run.vectors[3]).toBeNull()
    expect(run.skipped).toBeTruthy()
  })

  it('runs nothing when Redis has every headline', async () => {
    const { createHash } = await import('node:crypto')
    for (const t of ['a', 'b']) store.set(`meaning:${meaning.MEANING_MODEL}:${createHash('sha256').update(t).digest('hex').slice(0, 24)}`, encodeMeaning(unit(t.charCodeAt(0))))
    const run = await meaning.headlineMeanings(['a', 'b'])
    expect(run.cached).toBe(2)
    expect(run.skipped).toBeNull()
    expect(run.vectors.every(Boolean)).toBe(true)
  })
})
