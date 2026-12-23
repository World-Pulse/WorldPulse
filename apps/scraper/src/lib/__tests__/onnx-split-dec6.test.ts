/**
 * A model file as its graph and its numbers' file (Dec 6, 2026; lib/onnx-split.ts), on a small ONNX model written
 * here field by field and read in pieces of 7 bytes (so every number and table is cut somewhere).
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { splitOnnxModel } from '../onnx-split'

function varint(n: number): Buffer {
  const out: number[] = []
  while (n >= 0x80) { out.push((n % 0x80) | 0x80); n = Math.floor(n / 0x80) }
  out.push(n)
  return Buffer.from(out)
}
const tag = (num: number, wire: number) => varint(num * 8 + wire)
const bytesField = (num: number, b: Buffer) => Buffer.concat([tag(num, 2), varint(b.length), b])
const strField = (num: number, s: string) => bytesField(num, Buffer.from(s))
const intField = (num: number, n: number) => Buffer.concat([tag(num, 0), varint(n)])

function tensor(name: string, dims: number[], raw?: Buffer, floats?: number[]): Buffer {
  const parts = dims.map(d => intField(1, d))
  parts.push(intField(2, 1))                                 // FLOAT
  parts.push(strField(8, name))
  if (floats) {
    const packed = Buffer.alloc(floats.length * 4)
    floats.forEach((f, i) => packed.writeFloatLE(f, i * 4))
    parts.push(bytesField(4, packed))
  }
  if (raw) parts.push(bytesField(9, raw))
  return Buffer.concat(parts)
}

const big = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 37) % 256))
const big2 = Buffer.from(Array.from({ length: 1500 }, (_, i) => (i * 11) % 256))
const small = Buffer.from(Array.from({ length: 16 }, (_, i) => i))
const node = Buffer.concat([strField(1, 'input_ids'), strField(2, 'out'), strField(3, 'gather'), strField(4, 'Gather')])
const graph = Buffer.concat([
  bytesField(1, node),
  strField(2, 'main_graph'),
  bytesField(5, tensor('word_embeddings', [50, 100], big)),
  bytesField(5, tensor('bias', [4], small)),
  bytesField(5, tensor('scale', [2], undefined, [1.5, -2])),
  bytesField(5, tensor('dense', [15, 100], big2)),
  bytesField(11, strField(1, 'input_ids')),
  bytesField(12, strField(1, 'out')),
])
const model = Buffer.concat([intField(1, 8), strField(2, 'pytorch'), bytesField(7, graph), bytesField(8, intField(2, 14))])

async function* pieces(buf: Buffer, size = 7) {
  for (let i = 0; i < buf.length; i += size) yield buf.subarray(i, i + size)
}

/** The fields of a message: [number, wire, value] (value: a number, or the bytes) */
function fields(buf: Buffer): Array<[number, number, number | Buffer]> {
  const out: Array<[number, number, number | Buffer]> = []
  let i = 0
  const vi = () => { let v = 0, s = 1, b: number; do { b = buf[i++]!; v += (b & 0x7f) * s; s *= 0x80 } while (b & 0x80); return v }
  while (i < buf.length) {
    const key = vi()
    const num = Math.floor(key / 8), wire = key % 8
    if (wire === 0) out.push([num, wire, vi()])
    else if (wire === 2) { const n = vi(); out.push([num, wire, buf.subarray(i, i + n)]); i += n }
    else throw new Error('wire ' + wire)
  }
  return out
}

describe('splitOnnxModel', () => {
  it('moves each table of 1 KB or more to the data file at a 4 KB boundary, and points the graph there', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'split-'))
    const res = await splitOnnxModel(pieces(model), path.join(dir, 'm.onnx'), path.join(dir, 'm.onnx.data'), 'm.onnx.data')
    expect(res.sourceBytes).toBe(model.length)
    expect(res.sourceSha256).toBe(createHash('sha256').update(model).digest('hex'))
    expect(res.tables).toBe(2)
    const data = readFileSync(path.join(dir, 'm.onnx.data'))
    expect(res.dataBytes).toBe(data.length)
    expect(res.dataSha256).toBe(createHash('sha256').update(data).digest('hex'))
    const out = readFileSync(path.join(dir, 'm.onnx'))
    expect(res.graphBytes).toBe(out.length)

    const top = fields(out)
    // the model's own fields as they were, in their order
    expect(top.map(([n]) => n)).toEqual([1, 2, 7, 8])
    expect(top[0]![2]).toBe(8)
    const g = fields(top[2]![2] as Buffer)
    expect(g.map(([n]) => n)).toEqual([1, 2, 5, 5, 5, 5, 11, 12])
    expect(Buffer.compare(g[0]![2] as Buffer, node)).toBe(0)
    const tables = g.filter(([n]) => n === 5).map(([, , v]) => fields(v as Buffer))
    const ext = (t: Array<[number, number, number | Buffer]>) => Object.fromEntries(t.filter(([n]) => n === 13)
      .map(([, , v]) => fields(v as Buffer).map(([, , x]) => (x as Buffer).toString())))

    const [emb, bias, scale, dense] = tables
    // moved: no raw_data, its place in the data file, data_location EXTERNAL
    expect(emb!.some(([n]) => n === 9)).toBe(false)
    expect(ext(emb!)).toEqual({ location: 'm.onnx.data', offset: '0', length: '5000' })
    expect(emb!.find(([n]) => n === 14)?.[2]).toBe(1)
    expect(Buffer.compare(data.subarray(0, 5000), big)).toBe(0)
    expect(ext(dense!)).toEqual({ location: 'm.onnx.data', offset: '8192', length: '1500' })
    expect(Buffer.compare(data.subarray(8192, 8192 + 1500), big2)).toBe(0)
    expect(data.subarray(5000, 8192).every(b => b === 0)).toBe(true)
    // names and shapes kept
    expect((emb!.find(([n]) => n === 8)![2] as Buffer).toString()).toBe('word_embeddings')
    expect(emb!.filter(([n]) => n === 1).map(([, , v]) => v)).toEqual([50, 100])
    // small tables and float_data stay in the graph, as they were
    expect(Buffer.compare(bias!.find(([n]) => n === 9)![2] as Buffer, small)).toBe(0)
    expect(bias!.some(([n]) => n === 13 || n === 14)).toBe(false)
    expect((scale!.find(([n]) => n === 4)![2] as Buffer).readFloatLE(4)).toBe(-2)
  })

  it('turns down a file that ends early, or has no graph', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'split-'))
    await expect(splitOnnxModel(pieces(model.subarray(0, model.length - 40)), path.join(dir, 'a'), path.join(dir, 'a.data'), 'a.data')).rejects.toThrow()
    await expect(splitOnnxModel(pieces(Buffer.concat([intField(1, 8)])), path.join(dir, 'b'), path.join(dir, 'b.data'), 'b.data')).rejects.toThrow(/0 graphs/)
  })
})
