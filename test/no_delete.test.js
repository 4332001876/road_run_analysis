import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 约定：跑测试、构建、跑检查脚本都不删东西，产物只进 tmp/（检查脚本）或 dist/（构建）。
// 这里用静态检查把它钉住：只读源码文本，不执行、不写任何文件。

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const self = path.basename(fileURLToPath(import.meta.url));

function jsFiles(dir) {
  const out = [];
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(rel));
    else if (/\.m?js$/.test(e.name)) out.push(rel);
  }
  return out;
}

const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const DESTRUCTIVE = ['rm', 'rmSync', 'rmdir', 'rmdirSync', 'unlink', 'unlinkSync', 'rename', 'renameSync', 'truncate', 'truncateSync'];
const WRITING = ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'mkdir', 'mkdirSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync', 'createWriteStream'];

/** 文件里用到了 names 中的哪些接口（按独立的标识符匹配，注释里提到也算）。 */
function uses(text, names) {
  return names.filter((name) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])|\\.${name}\\s*\\(`).test(text));
}

test('测试代码不写也不删任何文件，也不启动外部程序', () => {
  const files = jsFiles('test').filter((f) => path.basename(f) !== self);
  assert.ok(files.length >= 10, '应当扫到全部测试文件');
  for (const f of files) {
    const text = read(f);
    assert.deepEqual(uses(text, DESTRUCTIVE), [], `${f} 里出现了删除/改名类的文件操作`);
    assert.deepEqual(uses(text, WRITING), [], `${f} 里出现了写文件的操作`);
    assert.equal(/child_process|\bexecSync\b|\bspawn(?:Sync)?\b/.test(text), false, `${f} 里启动了外部程序`);
  }
});

test('页面源码不接触文件系统', () => {
  for (const f of jsFiles('src')) assert.equal(/from 'node:|require\(/.test(read(f)), false, `${f} 不应引用 Node 模块`);
});

test('构建脚本只写 dist 下的成品，不删东西', () => {
  const text = read('build.mjs');
  assert.deepEqual(uses(text, DESTRUCTIVE), []);
  assert.deepEqual(uses(text, WRITING).sort(), ['mkdirSync', 'writeFileSync']);
  assert.equal((text.match(/writeFileSync\(/g) || []).length, 1, '只有一处写文件');
  assert.match(text, /writeFileSync\(OUT_FILE,/);
  assert.match(text, /OUT_FILE = path\.join\(ROOT, 'dist', /);
});

test('检查脚本只往 tmp 里写，不删东西', () => {
  for (const f of jsFiles('scripts')) {
    const text = read(f);
    assert.deepEqual(uses(text, DESTRUCTIVE), [], f);
    for (const call of text.match(/writeFileSync\([^\n]*/g) || []) assert.match(call, /writeFileSync\(path\.join\(OUT,/, `${f}: 只能写到 tmp/explore → ${call}`);
    if (/writeFileSync\(/.test(text)) assert.match(text, /const OUT = path\.join\(ROOT, 'tmp', /, `${f} 的输出目录应当在 tmp 下`);
  }
});

test('这份检查本身认得出违规写法', () => {
  assert.deepEqual(uses("import { rmSync } from 'node:fs'; rmSync(dir)", DESTRUCTIVE), ['rmSync']);
  assert.deepEqual(uses('await fs.unlink(file)', DESTRUCTIVE), ['unlink']);
  assert.deepEqual(uses('const form = confirm(); transform(x); term.rmx()', DESTRUCTIVE), []);
  assert.deepEqual(uses("writeFileSync('a', 'b')", WRITING), ['writeFileSync']);
});
