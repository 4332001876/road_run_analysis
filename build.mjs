// 把 src/ 下的 ES 模块、样式和页面模板打成一个不依赖任何外部文件的 HTML。
//
//   node build.mjs          → 写出 dist/路跑能力分析.html
//   import { bundle } ...   → 只在内存里生成（测试用，不写文件）
//
// 没有用第三方打包器：源码只使用 `import { a, b as c } from './x.js'` 和具名 export，
// 这里把每个模块改写成一个函数，按依赖顺序注册。遇到不认识的 import/export 写法会直接报错。
// （做法和 simple_hex_wargame/build.mjs 相同。）

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const ENTRY = 'ui/main.js';
export const OUT_FILE = path.join(ROOT, 'dist', '路跑能力分析.html');

function names(list) {
  return list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);
      if (!m) throw new Error(`看不懂的导入/导出项: "${s}"`);
      return { from: m[1], to: m[2] || m[1] };
    });
}

function transform(id, code) {
  const deps = [];
  const exported = [];
  const resolve = (spec) => {
    if (!spec.startsWith('.')) throw new Error(`${id}: 只支持相对路径导入，遇到 "${spec}"`);
    const dep = path.posix.normalize(path.posix.join(path.posix.dirname(id), spec));
    deps.push(dep);
    return dep;
  };

  let out = code.replace(/\r\n/g, '\n');
  out = out.replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?[ \t]*$/gm, (_, list, spec) => {
    const dep = resolve(spec);
    const parts = names(list).map((n) => (n.from === n.to ? n.from : `${n.from}: ${n.to}`));
    return `const { ${parts.join(', ')} } = __req(${JSON.stringify(dep)});`;
  });
  out = out.replace(/^export\s*\{([^}]*)\}\s*from\s*'([^']+)';?[ \t]*$/gm, (_, list, spec) => {
    const dep = resolve(spec);
    const lines = names(list).map((n) => `exports.${n.to} = __m.${n.from};`);
    return `{ const __m = __req(${JSON.stringify(dep)}); ${lines.join(' ')} }`;
  });
  out = out.replace(/^export\s*\{([^}]*)\};?[ \t]*$/gm, (_, list) => {
    for (const n of names(list)) exported.push(n);
    return '';
  });
  out = out.replace(/^export\s+((?:async\s+)?function\*?|const|let|class)\s+([\w$]+)/gm, (_, kind, name) => {
    exported.push({ from: name, to: name });
    return `${kind} ${name}`;
  });

  const left = out.match(/^(?:import|export)\b.*$/m);
  if (left) throw new Error(`${id}: 打包脚本不支持这种写法 → ${left[0]}`);

  const tail = exported.map((n) => `exports.${n.to} = ${n.from};`).join('\n');
  return { deps, code: `${out}\n${tail}\n` };
}

/** 从入口出发收集全部模块，返回按依赖顺序排好的 [{ id, code }]。 */
export function collectModules(entry = ENTRY) {
  const done = new Map();
  const order = [];
  const visiting = new Set();
  const visit = (id) => {
    if (done.has(id)) return;
    if (visiting.has(id)) throw new Error(`循环依赖: ${id}`);
    visiting.add(id);
    const mod = transform(id, readFileSync(path.join(SRC, id), 'utf8'));
    for (const dep of mod.deps) visit(dep);
    visiting.delete(id);
    done.set(id, mod);
    order.push({ id, code: mod.code });
  };
  visit(entry);
  return order;
}

export function bundleScript(entry = ENTRY) {
  const mods = collectModules(entry);
  const parts = [
    '(function () {',
    "'use strict';",
    'const __defs = {};',
    'const __cache = {};',
    'function __req(id) {',
    '  if (__cache[id]) return __cache[id];',
    '  const exports = (__cache[id] = {});',
    '  __defs[id](exports);',
    '  return exports;',
    '}',
  ];
  for (const m of mods) {
    parts.push(`// ---- ${m.id} ----`);
    parts.push(`__defs[${JSON.stringify(m.id)}] = function (exports) {`);
    parts.push(m.code);
    parts.push('};');
  }
  parts.push(`__req(${JSON.stringify(entry)});`);
  parts.push('})();');
  return { js: parts.join('\n'), modules: mods.map((m) => m.id) };
}

/** 生成完整的单文件 HTML（只在内存里）。 */
export function bundle() {
  const { js, modules } = bundleScript();
  const css = readFileSync(path.join(SRC, 'ui', 'style.css'), 'utf8').replace(/\r\n/g, '\n');
  const template = readFileSync(path.join(SRC, 'ui', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  if (!template.includes('/*__STYLE__*/') || !template.includes('/*__SCRIPT__*/')) {
    throw new Error('index.html 里缺少 /*__STYLE__*/ 或 /*__SCRIPT__*/ 占位符');
  }
  const safeJs = js.replace(/<\/(script)/gi, '<\\/$1');
  const safeCss = css.replace(/<\/(style)/gi, '<\\/$1');
  const html = template.replace('/*__STYLE__*/', () => safeCss).replace('/*__SCRIPT__*/', () => safeJs);
  return { html, js, modules };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { html, modules } = bundle();
  mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, html, 'utf8');
  const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`已生成 ${path.relative(ROOT, OUT_FILE)}（${modules.length} 个模块，${kb} KB）`);
}
