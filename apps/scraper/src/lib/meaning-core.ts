/**
 * meaning-core.ts — the parts of the meaning model that are plain code (Dec 6, 2026)
 *
 * The meaning model is LaBSE (Google, Apache 2.0): it turns a headline in any of
 * 109 languages into 768 numbers, so that two headlines about one event come out
 * close whatever their languages ("Fuego en un túnel en China" and "Tunnel fire
 * in China"). It runs in a process of its own (meaning-worker.ts, started by
 * meaning.ts); this file holds what that process does around the model, kept
 * apart so the tests can check it without the model:
 *
 *   - its word pieces: the cased BERT tokenizer LaBSE was trained with (clean
 *     the text, split on spaces and punctuation, then the longest known pieces;
 *     a word it can't spell is one [UNK]), with [CLS] first and [SEP] last, at
 *     most 64 pieces (headlines are short; the tests check these ids against
 *     the reference tokenizer's for 3,456 of WorldPulse's headlines);
 *   - its last layer: the first piece's numbers through a 768 × 768 layer and
 *     tanh, then scaled to length 1 (sentence-transformers' Dense and Normalize);
 *   - batches of headlines of about the same length (less padding to compute).
 */

import { splitWords } from './fingerprint'

/** Numbers per headline */
export const MEANING_DIMS = 768
/** Word pieces read per headline, [CLS] and [SEP] included */
export const MEANING_MAX_TOKENS = 64
/** A longer word is one unknown piece (the tokenizer's max_input_chars_per_word) */
const MAX_WORD_CHARS = 100

const RE_CONTROL = /\p{C}/u
const RE_SPACE = /\s/u

function isChinese(cp: number): boolean {
  return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2a6df) ||
    (cp >= 0x2a700 && cp <= 0x2b73f) || (cp >= 0x2b740 && cp <= 0x2b81f) || (cp >= 0x2b920 && cp <= 0x2ceaf) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f)
}

/**
 * The text as LaBSE's tokenizer cleans it (BertNormalizer with no lower-casing and no accent stripping):
 * control characters out, every kind of space one space, Chinese characters spaced out
 */
export function labseClean(text: string): string {
  let out = ''
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d) { out += ' '; continue }
    if (cp === 0 || cp === 0xfffd || RE_CONTROL.test(ch)) continue
    if (RE_SPACE.test(ch)) { out += ' '; continue }
    if (isChinese(cp)) { out += ' ' + ch + ' '; continue }
    out += ch
  }
  return out
}

export interface LabseVocab {
  ids: Map<string, number>
  unk: number
  cls: number
  sep: number
}

/** vocab.txt: one piece per line, its id the line's number */
export function labseVocab(text: string): LabseVocab {
  const ids = new Map<string, number>()
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const t = (lines[i] ?? '').replace(/\r$/, '')
    if (t && !ids.has(t)) ids.set(t, i)
  }
  const special = (t: string): number => {
    const id = ids.get(t)
    if (id === undefined) throw new Error(`the vocabulary has no ${t}`)
    return id
  }
  return { ids, unk: special('[UNK]'), cls: special('[CLS]'), sep: special('[SEP]') }
}

/** A word's pieces: the longest known piece first, "##" before the pieces after the first; [UNK] when one can't be found */
function wordPieces(vocab: LabseVocab, word: string): number[] {
  const chars = Array.from(word)
  if (chars.length > MAX_WORD_CHARS) return [vocab.unk]
  const pieces: number[] = []
  let start = 0
  while (start < chars.length) {
    let end = chars.length
    let found = -1
    while (start < end) {
      const id = vocab.ids.get((start > 0 ? '##' : '') + chars.slice(start, end).join(''))
      if (id !== undefined) { found = id; break }
      end--
    }
    if (found < 0) return [vocab.unk]
    pieces.push(found)
    start = end
  }
  return pieces
}

/** A headline's word-piece ids as the model reads them: [CLS], at most 62 pieces, [SEP] */
export function labseTokenIds(vocab: LabseVocab, text: string, max = MEANING_MAX_TOKENS): number[] {
  const out = [vocab.cls]
  outer: for (const word of splitWords(labseClean(text))) {
    for (const id of wordPieces(vocab, word)) {
      if (out.length >= max - 1) break outer
      out.push(id)
    }
  }
  out.push(vocab.sep)
  return out
}

// ─── The last layer ─────────────────────────────────────────────────────────

export interface DenseLayer {
  /** 768 × 768, row by row (a row per output number) */
  weight: Float32Array
  bias: Float32Array
}

/** sentence-transformers/LaBSE's 2_Dense/model.safetensors: linear.weight [768, 768] and linear.bias [768], float32 */
export function parseDense(buf: Buffer): DenseLayer {
  if (buf.length < 8) throw new Error('the dense layer file is empty')
  const headerLen = Number(buf.readBigUInt64LE(0))
  if (headerLen <= 0 || headerLen > 100_000 || 8 + headerLen > buf.length) throw new Error('the dense layer file has an unreadable header')
  const header = JSON.parse(buf.toString('utf8', 8, 8 + headerLen)) as Record<string, { dtype?: string; shape?: number[]; data_offsets?: number[] }>
  const base = 8 + headerLen
  const read = (name: string, shape: number[]): Float32Array => {
    const t = header[name]
    const [s, e] = t?.data_offsets ?? []
    if (!t || t.dtype !== 'F32' || JSON.stringify(t.shape) !== JSON.stringify(shape) || s === undefined || e === undefined ||
        e - s !== shape.reduce((a, b) => a * b, 4) || base + e > buf.length) {
      throw new Error(`the dense layer file's ${name} is not the expected shape`)
    }
    // copied into an aligned array (a Buffer's offset into its memory need not be a multiple of 4)
    const out = new Float32Array((e - s) / 4)
    Buffer.from(out.buffer).set(buf.subarray(base + s, base + e))
    return out
  }
  return { weight: read('linear.weight', [MEANING_DIMS, MEANING_DIMS]), bias: read('linear.bias', [MEANING_DIMS]) }
}

/** The headline's numbers: its first piece's (offset into the model's output) through the layer and tanh, scaled to length 1 */
export function poolFirstPiece(hidden: Float32Array, offset: number, dense: DenseLayer): Float32Array {
  const out = new Float32Array(MEANING_DIMS)
  const { weight, bias } = dense
  let norm = 0
  for (let o = 0; o < MEANING_DIMS; o++) {
    let s = bias[o] ?? 0
    const row = o * MEANING_DIMS
    for (let i = 0; i < MEANING_DIMS; i++) s += (weight[row + i] ?? 0) * (hidden[offset + i] ?? 0)
    const t = Math.tanh(s)
    out[o] = t
    norm += t * t
  }
  norm = Math.sqrt(norm) || 1
  for (let o = 0; o < MEANING_DIMS; o++) out[o] = (out[o] ?? 0) / norm
  return out
}

/** Headlines in batches of up to `size`, each of about one length (indexes into the list, shortest first) */
export function batchesByLength(lengths: readonly number[], size = 16): number[][] {
  const order = lengths.map((_, i) => i).sort((a, b) => (lengths[a] ?? 0) - (lengths[b] ?? 0) || a - b)
  const out: number[][] = []
  for (let i = 0; i < order.length; i += size) out.push(order.slice(i, i + size))
  return out
}

// ─── Kept in Redis: 8 bits a number ─────────────────────────────────────────

/** A headline's numbers as 772 bytes: a scale (float32) and 768 numbers of 8 bits */
export function encodeMeaning(v: Float32Array): Buffer {
  let max = 0
  for (let i = 0; i < MEANING_DIMS; i++) max = Math.max(max, Math.abs(v[i] ?? 0))
  const scale = max / 127 || 1
  const buf = Buffer.alloc(4 + MEANING_DIMS)
  buf.writeFloatLE(scale, 0)
  for (let i = 0; i < MEANING_DIMS; i++) buf.writeInt8(Math.max(-127, Math.min(127, Math.round((v[i] ?? 0) / scale))), 4 + i)
  return buf
}

/** encodeMeaning's bytes back to numbers of length 1; null when they aren't 772 bytes */
export function decodeMeaning(buf: Buffer | null | undefined): Float32Array | null {
  if (!buf || buf.length !== 4 + MEANING_DIMS) return null
  const scale = buf.readFloatLE(0)
  if (!Number.isFinite(scale) || scale <= 0) return null
  const v = new Float32Array(MEANING_DIMS)
  let norm = 0
  for (let i = 0; i < MEANING_DIMS; i++) {
    const x = buf.readInt8(4 + i) * scale
    v[i] = x
    norm += x * x
  }
  norm = Math.sqrt(norm)
  if (!norm) return null
  for (let i = 0; i < MEANING_DIMS; i++) v[i] = (v[i] ?? 0) / norm
  return v
}

/** 1 = same meaning (the numbers have length 1) */
export function meaningSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) dot += (a[i] ?? 0) * (b[i] ?? 0)
  return dot
}
