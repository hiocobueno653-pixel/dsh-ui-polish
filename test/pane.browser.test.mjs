/**
 * 真浏览器验证：paneOf 要认得 0.3.0-rc 的对象形态。
 *
 * 0.2.x 的 ModelSelect 用 `useState('root')`，pane 是字符串；
 * 0.3.0-rc 改成 `useState(ROOT_PANE)`，pane 是 `{ kind: 'root' | 'model' | 'effort' }`。
 * 插件原来只认字符串，升级后 paneOf 恒为 null —— 导航循环读不到"到站"，
 * 点了模型行也进不去列表（用户反馈）。
 *
 * 这里不搭 React：直接按 React 的 fiber 形状造一个假节点（`__reactFiber$xxx`
 * → return 链上挂一个名叫 ModelSelect 的函数组件），然后跑插件里**同一份源码**。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.DSHP_PLAYWRIGHT || 'playwright');

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
function grabFunction(name) {
  const start = source.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('找不到 ' + name);
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') { depth--; if (depth === 0) break; }
  }
  return source.slice(start, i + 1);
}
const SRC = grabFunction('findModelSelectFiber') + '\n' + grabFunction('paneOf') + '\n' + grabFunction('setPaneOf') + '\n';

const CHROME = process.env.DSHP_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME });
let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || detail === undefined ? '' : ' — ' + detail));
  if (!ok) failures++;
};

const page = await browser.newPage();
await page.setContent('<!doctype html><html><body><div id="menu" role="menu"></div></body></html>');
await page.evaluate(src => {
  window.__paneOf = new Function(src + 'return paneOf;')();
  window.__setPaneOf = new Function(src + 'return setPaneOf;')();
  /* 造 fiber：node.__reactFiber$t → … → 一个名叫 ModelSelect 的函数组件。 */
  window.__makeMenu = (hooks, dispatch) => {
    const el = document.createElement('div');
    el.setAttribute('role', 'menu');
    document.body.appendChild(el);
    function ModelSelect() {}
    let chain = null;
    for (let i = hooks.length - 1; i >= 0; i--) {
      chain = { memoizedState: hooks[i], next: chain, queue: dispatch ? { dispatch } : undefined };
    }
    el['__reactFiber$test'] = {
      type: { name: 'div' },
      return: { type: ModelSelect, memoizedState: chain, return: null },
    };
    return el;
  };
}, SRC);

console.log('paneOf 兼容两代宿主');
{
  const r = await page.evaluate(() => {
    const out = {};
    /* 0.3.0-rc：对象形态 */
    out.effortObj = window.__paneOf(window.__makeMenu([false, null, { kind: 'effort' }, { current: null }]));
    out.rootObj = window.__paneOf(window.__makeMenu([{ kind: 'root' }]));
    out.modelObj = window.__paneOf(window.__makeMenu([{ kind: 'model', pane: { id: 'x' } }]));
    /* 0.2.x：字符串形态 */
    out.effortStr = window.__paneOf(window.__makeMenu(['effort']));
    out.rootStr = window.__paneOf(window.__makeMenu([false, 'root']));
    /* 干扰项：hook 链上的其它对象不能被当成页状态 */
    out.noise = window.__paneOf(window.__makeMenu([{ kind: 'toast', text: 'x' }, { open: true }, null]));
    return out;
  });
  check('0.3.0 对象：{kind:effort} → effort', r.effortObj === 'effort', String(r.effortObj));
  check('0.3.0 对象：{kind:root} → root', r.rootObj === 'root', String(r.rootObj));
  check('0.3.0 对象：{kind:model} → model', r.modelObj === 'model', String(r.modelObj));
  check('0.2.x 字符串：effort / root 仍认', r.effortStr === 'effort' && r.rootStr === 'root', JSON.stringify(r));
  check('杂对象不会被误认成页状态', r.noise === null, String(r.noise));
}

console.log('setPaneOf：能直接把 pane 切到目标页');
{
  const r = await page.evaluate(() => {
    const got = [];
    const menu = window.__makeMenu([false, null, { kind: 'effort' }, { current: null }], (next) => got.push(next));
    const ok = window.__setPaneOf(menu, 'model');
    const missing = window.__setPaneOf(window.__makeMenu([{ kind: 'root' }]), 'model'); // 没有 dispatch
    return { ok, got, missing };
  });
  check('找到 pane hook 并 dispatch 了 {kind:model}', r.ok === true && r.got.length === 1 && r.got[0].kind === 'model', JSON.stringify(r));
  check('没有 dispatch（useReducer/context 之类）时安全返回 false', r.missing === false, String(r.missing));
}

await browser.close();
console.log('');
console.log(failures ? '失败 ' + failures + ' 项' : '全部通过：paneOf 同时支持字符串与对象两种 pane');
process.exit(failures ? 1 : 0);
