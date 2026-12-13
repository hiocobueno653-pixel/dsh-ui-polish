/**
 * 真浏览器验证：档位 id 必须按**名字**对齐，不能按序号硬减 offset。
 *
 * 0.3.0 起 DeepSeek 官方渠道会隐藏 "off" 档（OFF_HIDDEN_PROVIDERS），
 * 宿主渲染的 radio 列表就比 reasoning.efforts 少一项：
 *   efforts = [off, low, high, max]
 *   radios  = [Low, High, Max]
 * 旧实现用 `offset = radios.length - efforts.length` 硬减，整体错位 —
 * 拖到 Max 提交的其实是 Low 的 id（真机现象：滑杆动了，档位没变）。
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
const SRC = [
  grabFunction('labelOf'),
  grabFunction('readHostSelection'),
  grabFunction('findModelSelectFiber'),
  grabFunction('effortIdOf'),
].join('\n');

const CHROME = process.env.DSHP_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME });
let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || detail === undefined ? '' : ' — ' + detail));
  if (!ok) failures++;
};

const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
const r = await page.evaluate(src => {
  const root = { closest: () => null };
  const fn = new Function('root', src + '\nreturn effortIdOf;')(root);
  const mk = (name) => ({ textContent: name });
  const radios = ['Low', 'High', 'Max'].map(mk);
  const cur = {
    provider: 'deepseek-official', model: 'deepseek-flash',
    groups: [{ id: 'deepseek-official', models: [{ id: 'deepseek-flash', reasoning: { efforts: [
      { id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' },
    ] } }] }],
  };
  const out = {
    low: fn(radios, 0, null, cur),
    high: fn(radios, 1, null, cur),
    max: fn(radios, 2, null, cur),
  };
  /* 没有 hidden off 的普通模型：同样要按名字对上。 */
  const radios2 = ['Default', 'Low', 'High', 'xHigh'].map(mk);
  const cur2 = {
    provider: 'p', model: 'm',
    groups: [{ id: 'p', models: [{ id: 'm', reasoning: { efforts: [
      { id: 'provider-default', name: 'Default' }, { id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'xhigh', name: 'xHigh' },
    ] } }] }],
  };
  out.default = fn(radios2, 0, null, cur2);
  out.xhigh = fn(radios2, 3, null, cur2);
  return out;
}, SRC);

check('隐藏 off 档后：Low → low', r.low === 'low', String(r.low));
check('隐藏 off 档后：High → high', r.high === 'high', String(r.high));
check('★ 隐藏 off 档后：Max → max（旧实现会给 low）', r.max === 'max', String(r.max));
check('普通模型：Default / xHigh 也按名字对上', r.default === 'provider-default' && r.xhigh === 'xhigh', JSON.stringify(r));

await browser.close();
console.log('');
console.log(failures ? '失败 ' + failures + ' 项' : '全部通过：档位 id 按名字对齐，隐藏档位不再错位');
process.exit(failures ? 1 : 0);
