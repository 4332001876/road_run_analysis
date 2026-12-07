import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, collectModules, OUT_FILE } from '../build.mjs';
import { fakePage, until } from './helpers/page.js';
import { makeZip } from './helpers/zip.js';
import { syntheticExport } from './helpers/synth.js';

// 这里只在内存里打包，不写 dist，也不删任何东西。

const here = path.dirname(fileURLToPath(import.meta.url));
const built = bundle();

test('打包：从入口出发收齐所有模块，依赖排在使用者之前', () => {
  const ids = collectModules().map((m) => m.id);
  assert.equal(ids.at(-1), 'ui/main.js');
  for (const id of ['core/tcx.js', 'core/clean.js', 'core/hrmodel.js', 'core/analysis.js', 'core/form.js', 'core/zip.js', 'ui/view.js']) assert.ok(ids.includes(id), id);
  assert.ok(ids.indexOf('core/linalg.js') < ids.indexOf('core/hrmodel.js'));
  assert.ok(ids.indexOf('core/analysis.js') < ids.indexOf('core/report.js'));
});

test('打包：src 下每个 .js 都被打进去了（没有漏掉也没有死文件）', () => {
  const all = [];
  const walk = (dir, prefix) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name), prefix + e.name + '/');
      else if (e.name.endsWith('.js')) all.push(prefix + e.name);
    }
  };
  walk(path.join(here, '..', 'src'), '');
  assert.deepEqual([...built.modules].sort(), all.sort());
});

test('打包：产物是单个自足的 HTML', () => {
  const { html } = built;
  assert.match(html, /^<!doctype html>/);
  assert.equal(html.includes('/*__STYLE__*/'), false);
  assert.equal(html.includes('/*__SCRIPT__*/'), false);
  assert.equal(/<script[^>]+src=/.test(html), false, '不引用外部脚本');
  assert.equal(/<link[^>]+href=/.test(html), false, '不引用外部样式');
  assert.equal(/\bfetch\s*\(|XMLHttpRequest|https?:\/\/(?!www\.w3\.org)/.test(built.js), false, '不联网');
  assert.equal(/^\s*(?:import|export)\s*[{*]/m.test(built.js), false, '没有残留的模块语法');
  const inner = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  assert.equal(/<\/script/i.test(inner), false);
  // 有的编辑器/脚本存文件时会在开头塞一个 BOM（U+FEFF）。它落到 <style> 里会让第一条规则（:root，全部变量）整条失效
  assert.equal(html.includes('\uFEFF'), false, '源文件里不能带 BOM');
  new vm.Script(built.js);
});

test('产物冒烟：不开浏览器，把打包后的脚本跑起来，喂一个 zip 走完分析', async () => {
  const page = fakePage();
  const ctx = { window: page.window, document: page.document, console, setTimeout, TextDecoder, Blob, Response, DecompressionStream, Uint8Array, Float32Array, Float64Array };
  vm.runInNewContext(built.js, ctx);
  const app = page.window.__roadrun;
  assert.ok(app, '脚本应当把应用挂到 window.__roadrun');
  // 首页：一张能点的空画布，上面有一句请人把文件拖上来的话（认结构，不认整句）
  assert.match(page.root.innerHTML, /class="scroll-stage" data-act="pick"/);
  assert.match(page.root.innerHTML, /class="invite"><p class="ask">[^<]*拖到这里/);
  const files = syntheticExport(6).map((f) => ({ name: f.name, data: Buffer.from(f.text) }));
  const zip = new File([makeZip(files)], 'export.zip');
  page.listeners.change({ target: { id: 'file-input', files: [zip] } });
  await until(() => app.state.phase === 'ready' || app.state.phase === 'error');
  assert.equal(app.state.phase, 'ready', app.state.error);
  assert.match(page.root.innerHTML, /VDOT 跑力/);
  assert.match(page.root.innerHTML, /<svg class="chart"/);
});

test('dist 里如果已有构建产物，它应当和当前源码一致（提醒重新 build）', (t) => {
  if (!existsSync(OUT_FILE)) return t.skip('还没有执行过 node build.mjs');
  assert.equal(readFileSync(OUT_FILE, 'utf8'), built.html, 'dist 已过期，请重新运行 node build.mjs');
});
