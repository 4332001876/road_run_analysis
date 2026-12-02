// 读 zip：只解析中央目录，按需解压单个条目。只支持“存储”和“deflate”两种方式（手表导出用的就是这两种）。
// 解压用 DecompressionStream('deflate-raw')，浏览器和 Node 18+ 都有，所以这一层也能在 Node 里测。

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

function findEocd(view) {
  const min = Math.max(0, view.byteLength - 65557);
  for (let i = view.byteLength - 22; i >= min; i--) if (view.getUint32(i, true) === SIG_EOCD) return i;
  return -1;
}

const utf8 = new TextDecoder('utf-8');
// 不带 UTF-8 标志的文件名多半是 GBK（Windows 中文系统打的包）；解不了就按 latin1 显示
let gbk = null;
try {
  gbk = new TextDecoder('gbk');
} catch {
  gbk = null;
}

function decodeName(bytes, isUtf8) {
  if (isUtf8 || !gbk) return utf8.decode(bytes);
  if (bytes.every((b) => b < 0x80)) return utf8.decode(bytes);
  return gbk.decode(bytes);
}

/**
 * 列出 zip 里的文件。buf 为 ArrayBuffer / Uint8Array。
 * 返回 [{ name, size, compressedSize, method, offset }]（不含目录）。格式不对时抛错。
 */
export function listZip(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(view);
  if (eocd < 0) throw new Error('不是 zip 文件（找不到目录结尾）');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error('不支持 zip64');
  const out = [];
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== SIG_CEN) throw new Error('zip 目录损坏');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const name = decodeName(bytes.subarray(p + 46, p + 46 + nameLen), (flags & 0x800) !== 0);
    if (!name.endsWith('/')) out.push({ name, size, compressedSize, method, offset, encrypted: (flags & 1) !== 0 });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** 解压一个条目，返回 Uint8Array。 */
export async function readZipEntry(buf, entry) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.encrypted) throw new Error(`${entry.name}：加密的条目不支持`);
  const p = entry.offset;
  if (view.getUint32(p, true) !== SIG_LOC) throw new Error(`${entry.name}：本地文件头损坏`);
  const start = p + 30 + view.getUint16(p + 26, true) + view.getUint16(p + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data.slice();
  if (entry.method !== 8) throw new Error(`${entry.name}：不支持的压缩方式 ${entry.method}`);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 解压并按 UTF-8 解码成文本。 */
export async function readZipText(buf, entry) {
  return utf8.decode(await readZipEntry(buf, entry));
}
