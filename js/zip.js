// Minimal store-only zip, so the browser can hand over a whole MPF machine folder.
const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = (b) => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

/** files: { path: text } -> Uint8Array */
export function zip(files) {
  const enc = new TextEncoder(), chunks = [], central = [];
  let offset = 0;
  const header = (size, fields) => {
    const v = new DataView(new ArrayBuffer(size));
    for (const [at, bytes, value] of fields) bytes === 4 ? v.setUint32(at, value, true) : v.setUint16(at, value, true);
    return new Uint8Array(v.buffer);
  };
  const date = 0x21; // 1980-01-01, so the same machine always gives the same zip
  for (const [path, text] of Object.entries(files)) {
    const name = enc.encode(path), data = enc.encode(text), crc = crc32(data);
    const local = header(30, [[0, 4, 0x04034b50], [4, 2, 20], [12, 2, date], [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, name.length]]);
    central.push(header(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [14, 2, date], [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, name.length], [42, 4, offset]]), name);
    chunks.push(local, name, data);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0), n = Object.keys(files).length;
  const all = [...chunks, ...central, header(22, [[0, 4, 0x06054b50], [8, 2, n], [10, 2, n], [12, 4, size], [16, 4, offset]])];
  const out = new Uint8Array(all.reduce((t, c) => t + c.length, 0));
  let at = 0;
  for (const c of all) { out.set(c, at); at += c.length; }
  return out;
}
