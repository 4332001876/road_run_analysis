// 拖到页面上的东西里有哪些文件。
// 拖进来的可以是文件，也可以是文件夹：文件夹要用浏览器的 webkitGetAsEntry 一层层走进去，
// 光看 dataTransfer.files 只能拿到一个读不出内容的“文件夹文件”。
// 注意：dataTransfer 只在 drop 事件处理的那一刻有效，所以条目和文件列表都要在这个函数一开始就同步取出来。

/** 把一个文件条目变成 File。 */
const fileOf = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));

/** 读出一个文件夹条目下的全部条目（浏览器一次最多给 100 个，要反复读到给空为止）。 */
async function childrenOf(dir) {
  const reader = dir.createReader();
  const out = [];
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return out;
    out.push(...batch);
  }
}

async function walk(entry, out) {
  if (entry.isFile) out.push(await fileOf(entry));
  else if (entry.isDirectory) for (const child of await childrenOf(entry)) await walk(child, out);
}

/**
 * dataTransfer 里的全部文件（Promise<File[]>）。没有拖进文件夹时就是 dataTransfer.files；
 * 有文件夹时把里面的文件都找出来（含子文件夹）。浏览器不支持 webkitGetAsEntry 时退回 dataTransfer.files。
 */
export function droppedFiles(dt) {
  const plain = Array.from((dt && dt.files) || []);
  const entries = [];
  for (const item of Array.from((dt && dt.items) || [])) {
    if (item.kind !== 'file' || typeof item.webkitGetAsEntry !== 'function') continue;
    const entry = item.webkitGetAsEntry();
    if (entry) entries.push(entry);
  }
  if (!entries.some((e) => e.isDirectory)) return Promise.resolve(plain);
  return (async () => {
    const out = [];
    for (const e of entries) await walk(e, out);
    return out;
  })();
}
