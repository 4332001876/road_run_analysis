// 一个刚好够用的假页面：能挂事件、能读写 innerHTML。点击按“在当前 HTML 里找到带 data-act 的标签”来模拟。
import assert from 'node:assert/strict';

export function fakePage() {
  const listeners = {};
  const root = {
    innerHTML: '',
    addEventListener: (type, fn) => (listeners[type] = fn),
    querySelector: () => null,
  };
  const window = {};
  const document = { getElementById: (id) => (id === 'app' ? root : null) };
  /** 在当前页面里找到第一个匹配 pattern 的标签并“点”它。 */
  const click = (pattern) => {
    const tag = root.innerHTML.match(pattern);
    assert.ok(tag, `页面上找不到 ${pattern}`);
    const dataset = {};
    for (const m of tag[0].matchAll(/data-([\w-]+)="([^"]*)"/g)) dataset[m[1]] = m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
    listeners.click({ target: { closest: () => ({ dataset, disabled: false }) } });
  };
  return { root, window, document, click, listeners };
}

/** 等到 cond() 为真（轮询事件循环），超时报错。 */
export async function until(cond, ms = 20000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('等待超时');
    await new Promise((r) => setTimeout(r, 5));
  }
}
