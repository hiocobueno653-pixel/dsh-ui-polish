/**
 * 静态回归：导航遮挡必须同时挂属性（data-dshp-veil），不能只靠 class。
 *
 * 用户截图：偶尔出现宿主原生档位列表（Off / Minimal / Medium / Xhigh / Max）无滑杆。
 * 根因：veilMenu 把 dshp-navBusy 加在主机的 classList 上；React 从两行页切到档位页时
 * 会用 className 属性整串覆写，把 dshp-navBusy 抹掉 → 遮挡失效 → 原生列表露出，
 * 直到下一次 scanBurst 装好滑杆。补救：另挂 data-dshp-veil 属性 + CSS 属性选择器遮挡
 * （React 不碰自己没声明的属性），unveilMenu 时摘掉。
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
const defaultsSrc = (/var DEFAULTS = \{[\s\S]*?\};/.exec(source) || [''])[0];
const cssText = new Function(defaultsSrc + '\n' + grabFunction('readConfig') + '\n' + grabFunction('buildCss') + '\nreturn buildCss(readConfig({}));')();

let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || detail === undefined ? '' : ' — ' + detail));
  if (!ok) failures++;
};

check('★ CSS 有属性遮罩规则 [data-dshp-veil]', cssText.includes('[data-dshp-veil]{opacity:0!important;pointer-events:none}'), '');
const veiled = grabFunction('veilMenu');
const unveiled = grabFunction('unveilMenu');
check('veilMenu 挂 data-dshp-veil 属性', /setAttribute\("data-dshp-veil",\s*"1"\)/.test(veiled), '');
check('unveilMenu 摘 data-dshp-veil 属性', /removeAttribute\("data-dshp-veil"\)/.test(unveiled), '');
check('isModelSurface 把 data-dshp-veil 也当导航中', /hasAttribute\("data-dshp-veil"\)/.test(grabFunction('isModelSurface')), '');

const CHROME = process.env.DSHP_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME });
const page = await browser.newPage();
await page.setContent(`<!doctype html><html><head><style>${cssText}</style></head><body>
  <div role="menu" data-model-menu="" data-dshp-veil="1" id="m">x</div>
  <div role="menu" data-model-menu="" id="n">y</div>
</body></html>`);
const r = await page.evaluate(() => ({
  veiledOp: getComputedStyle(document.querySelector('#m')).opacity,
  normalOp: getComputedStyle(document.querySelector('#n')).opacity,
}));
check('★ 属性遮罩生效（opacity 0）', r.veiledOp === '0', JSON.stringify(r));
check('没挂属性的菜单不受影响', r.normalOp !== '0', JSON.stringify(r));
await browser.close();
console.log('');
console.log(failures ? '失败 ' + failures + ' 项' : '全部通过：导航遮罩走属性，React 覆写 className 也抹不掉');
process.exit(failures ? 1 : 0);
