/**
 * onnx-split.ts — a model file as two: its graph, and its numbers in a file the runtime maps from disk (Dec 6, 2026)
 *
 * LaBSE in full (32-bit) precision is a 1.88 GB file, 1.54 GB of it the table of the model's 501,153 word pieces.
 * Read as one file, the runtime holds all of it in memory (2.4 GB while it runs). With its numbers in a second
 * file ("external data"), the runtime maps that file instead: the operating system reads the pages it uses (a
 * headline uses a few dozen word pieces) and can drop them again, and the process itself holds about 520 MB
 * (measured Dec 6). The 8-bit copies of LaBSE (471 MB) take as much and their meanings are poor copies of the
 * model's (0.84 alike, at best, to the full model's on WorldPulse's headlines; the full model finds a third more
 * pairs of one event's reports in two languages at the same number of wrong pairs).
 *
 * Nobody publishes LaBSE that way, so it is done here while the file downloads: the file is read as it comes
 * (it never sits whole in memory or on disk), each table's numbers written to the data file at a 4 KB boundary,
 * and the graph written with each table pointing there (ONNX's external_data: location, offset, length), as the
 * onnx package's save_as_external_data does (tables under 1 KB stay in the graph).
 *
 * Reads the ONNX protobuf by its wire format: ModelProto's graph (field 7), GraphProto's initializers (field 5),
 * TensorProto's raw_data (field 9); every other field is copied as it is.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'

/** Tables with fewer bytes stay in the graph */
const MIN_EXTERNAL_BYTES = 1024
const ALIGN = 4096

function varint(n: number): Buffer {
  const out: number[] = []
  let v = n
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80)
    v = Math.floor(v / 0x80)
  }
  out.push(v)
  return Buffer.from(out)
}

function field(num: number, wire: number, payload?: Buffer): Buffer {
  const key = varint(num * 8 + wire)
  return payload === undefined ? key : Buffer.concat([key, varint(payload.length), payload])
}

/** A protobuf stream read as it comes */
class Reader {
  private buf: Buffer = Buffer.alloc(0)
  private off = 0
  private ended = false
  /** bytes read so far */
  pos = 0

  constructor(private it: AsyncIterator<Uint8Array>, private onChunk: (c: Buffer) => void) {}

  /** whether n bytes can be read */
  private async fill(n: number): Promise<boolean> {
    while (this.buf.length - this.off < n && !this.ended) {
      const r = await this.it.next()
      if (r.done) { this.ended = true; break }
      const c = Buffer.from(r.value.buffer, r.value.byteOffset, r.value.byteLength)
      if (c.length === 0) continue
      this.onChunk(c)
      this.buf = this.off < this.buf.length ? Buffer.concat([this.buf.subarray(this.off), c]) : c
      this.off = 0
    }
    return this.buf.length - this.off >= n
  }

  async atEnd(): Promise<boolean> {
    return !(await this.fill(1))
  }

  async varint(): Promise<number> {
    let value = 0
    let scale = 1
    for (let i = 0; i < 10; i++) {
      if (!(await this.fill(1))) throw new Error('the model file ends inside a number')
      const b = this.buf[this.off++]!
      this.pos++
      value += (b & 0x7f) * scale
      if (!(b & 0x80)) {
        if (!Number.isSafeInteger(value)) throw new Error('a number in the model file is too big')
        return value
      }
      scale *= 0x80
    }
    throw new Error('a number in the model file is too long')
  }

  async bytes(n: number): Promise<Buffer> {
    if (!(await this.fill(n))) throw new Error('the model file ends early')
    const out = Buffer.from(this.buf.subarray(this.off, this.off + n))
    this.off += n
    this.pos += n
    return out
  }

  /** n bytes to `write`, as they come */
  async pipe(n: number, write: (b: Buffer) => Promise<void>): Promise<void> {
    let left = n
    while (left > 0) {
      if (this.buf.length - this.off === 0 && !(await this.fill(1))) throw new Error('the model file ends inside a table')
      const take = Math.min(left, this.buf.length - this.off)
      await write(this.buf.subarray(this.off, this.off + take))
      this.off += take
      this.pos += take
      left -= take
    }
  }

  /** A field whose key has been read, as it was (key and value) */
  async copy(num: number, wire: number): Promise<Buffer> {
    switch (wire) {
      case 0: return Buffer.concat([varint(num * 8), varint(await this.varint())])
      case 1: return Buffer.concat([varint(num * 8 + 1), await this.bytes(8)])
      case 2: return field(num, 2, await this.bytes(await this.varint()))
      case 5: return Buffer.concat([varint(num * 8 + 5), await this.bytes(4)])
      default: throw new Error(`the model file has a field of wire type ${wire}`)
    }
  }
}

export interface SplitResult {
  /** what was read: its size and SHA-256 */
  sourceBytes: number
  sourceSha256: string
  /** the graph written, and the data file */
  graphBytes: number
  graphSha256: string
  dataBytes: number
  dataSha256: string
  tables: number
}

/**
 * Read an ONNX model as it comes and write it as a graph (graphPath) and a data file (dataPath, named `dataName`
 * in the graph: the runtime looks for it next to the graph). The files are written as given; the caller checks
 * the source's SHA-256 before putting them in place.
 */
export async function splitOnnxModel(source: AsyncIterable<Uint8Array>, graphPath: string, dataPath: string,
  dataName: string): Promise<SplitResult> {
  const sourceHash = createHash('sha256')
  let sourceBytes = 0
  const reader = new Reader(source[Symbol.asyncIterator](), c => { sourceHash.update(c); sourceBytes += c.length })
  const data = await fs.open(dataPath, 'w')
  const dataHash = createHash('sha256')
  let dataPos = 0
  let tables = 0
  const write = async (b: Buffer) => {
    let done = 0
    while (done < b.length) {
      const { bytesWritten } = await data.write(b, done, b.length - done, dataPos)
      done += bytesWritten
      dataPos += bytesWritten
    }
    dataHash.update(b)
  }

  const tensor = async (len: number): Promise<Buffer> => {
    const end = reader.pos + len
    const parts: Buffer[] = []
    let external: { offset: number; length: number } | null = null
    while (reader.pos < end) {
      const key = await reader.varint()
      const num = Math.floor(key / 8)
      const wire = key % 8
      if (num === 13 || num === 14) throw new Error('the model file already has external data')
      if (num === 9 && wire === 2) {
        const n = await reader.varint()
        if (n < MIN_EXTERNAL_BYTES) { parts.push(field(9, 2, await reader.bytes(n))); continue }
        const offset = Math.ceil(dataPos / ALIGN) * ALIGN
        if (offset > dataPos) await write(Buffer.alloc(offset - dataPos))
        await reader.pipe(n, write)
        external = { offset, length: n }
        tables++
        continue
      }
      parts.push(await reader.copy(num, wire))
    }
    if (reader.pos !== end) throw new Error('a table in the model file runs past its end')
    if (external) {
      for (const [k, v] of [['location', dataName], ['offset', String(external.offset)], ['length', String(external.length)]] as const) {
        parts.push(field(13, 2, Buffer.concat([field(1, 2, Buffer.from(k)), field(2, 2, Buffer.from(v))])))
      }
      parts.push(field(14, 0), varint(1))   // data_location: EXTERNAL
    }
    return Buffer.concat(parts)
  }

  const graph = async (len: number): Promise<Buffer> => {
    const end = reader.pos + len
    const parts: Buffer[] = []
    while (reader.pos < end) {
      const key = await reader.varint()
      const num = Math.floor(key / 8)
      const wire = key % 8
      if (num === 5 && wire === 2) parts.push(field(5, 2, await tensor(await reader.varint())))
      else parts.push(await reader.copy(num, wire))
    }
    if (reader.pos !== end) throw new Error("the model file's graph runs past its end")
    return Buffer.concat(parts)
  }

  try {
    const parts: Buffer[] = []
    let graphs = 0
    while (!(await reader.atEnd())) {
      const key = await reader.varint()
      const num = Math.floor(key / 8)
      const wire = key % 8
      if (num === 7 && wire === 2) { parts.push(field(7, 2, await graph(await reader.varint()))); graphs++ }
      else parts.push(await reader.copy(num, wire))
    }
    if (graphs !== 1) throw new Error(`the model file has ${graphs} graphs`)
    const model = Buffer.concat(parts)
    await fs.writeFile(graphPath, model)
    return {
      sourceBytes,
      sourceSha256: sourceHash.digest('hex'),
      graphBytes: model.length,
      graphSha256: createHash('sha256').update(model).digest('hex'),
      dataBytes: dataPos,
      dataSha256: dataHash.digest('hex'),
      tables,
    }
  } finally {
    await data.close()
  }
}
