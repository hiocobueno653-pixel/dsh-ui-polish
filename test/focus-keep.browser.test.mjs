/**
 * 真浏览器验证：clearOurNodes 摘节点前必须把焦点从将被移除的节点里挪走。
 *
 * 背景（用户录屏）：点「模型」行 → 进模型列表时闪一下宿主原生「模型 / 推理等级 /
 * 智能体团队协作」两行页（"旧的模型选择器样式"）。
 * 根因：document.activeElement 是我们 focus 的 .dshp-slider；clearOurNodes 一
 * 把它 remove，焦点掉到 body → 宿主 onBlur 看到 relatedTarget === null →
 * close()（setOpen(false) + setPane(ROOT_PANE)）→ 再 show() 时从 ROOT 页开始 →
 * 闪出原生两行页。修法：摘之前 menu.focus()（tabindex -1，仍在 menuRef 里）。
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
const CONSTS = (source.match(/^\t\tvar [A-Za-z_$][\w$]*[^\n]*$/gm) || [])
  .filter(l => !/^var (module|exports) /.test(l)).join('\n');
const SRC = CONSTS + '\n' + grabFunction('clearOurNodes') + '\nreturn clearOurNodes;';

const CHROME = process.env.DSHP_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME });
let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || detail === undefined ? '' : ' — ' + detail));
  if (!ok) failures++;
};

const page = await browser.newPage();
await page.setContent(`<!doctype html><html><body>
  <div role="menu" id="menu" class="dshp-levelPage">
    <div class="dshp-head"><div class="dshp-levelLabel">High</div></div>
    <div class="dshp-slider" tabindex="0" id="slider">slider</div>
    <button role="menuitemradio">High</button>
  </div>
</body></html>`);

const r = await page.evaluate(src => {
  const clearOurNodes = new Function(src)();
  const menu = document.querySelector('#menu');
  const slider = document.querySelector('#slider');
  slider.focus();
  const before = document.activeElement === slider;
  clearOurNodes(menu);
  return {
    before,
    after: document.activeElement === menu ? 'menu' : (document.activeElement === document.body ? 'body' : document.activeElement.tagName),
    tabindex: menu.getAttribute('tabindex'),
    sliderGone: !document.querySelector('.dshp-slider'),
    cls: menu.classList.contains('dshp-levelPage'),
  };
}, SRC);

check('前置：焦点在将被移除的滑杆上', r.before, JSON.stringify(r));
check('★ 摘完后焦点仍在 menu 里（不是 body）', r.after === 'menu', JSON.stringify(r));
check('滑杆/灰框/levelPage 类照样被清掉', r.sliderGone && !r.cls, JSON.stringify(r));
check('menu 被赋了 tabindex=-1（可被 focus）', r.tabindex === '-1', String(r.tabindex));

await browser.close();
console.log('');
console.log(failures ? '失败 ' + failures + ' 项' : '全部通过：clearOurNodes 摘节点不会让焦点掉到 body（不触发宿主 onBlur close）');
process.exit(failures ? 1 : 0);
