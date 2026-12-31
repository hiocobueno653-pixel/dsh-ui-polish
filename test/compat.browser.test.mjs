/**
 * 0.4.1 兼容回归：
 *   A. triggerCaption / Team 后缀 / 嵌套 label 不被插件改写；
 *   B. 滑杆页右上角 Team 开关：读宿主投影、走 remote.agentTeams、锁定/子代理隐藏；
 *   C. Esc 焦点在非 React 节点时由插件补一次回退，再补一次关闭，单击即关。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.DSHP_PLAYWRIGHT || 'playwright');
const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const CHROME = process.env.DSHP_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME });
let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || detail === undefined ? '' : ' - ' + detail));
  if (!ok) failures++;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const MODEL = 'DeepSeek V4.1 Flash · routing group';
const LEVELS = ['Default', 'Low', 'High', 'Max'];
const PAGE = `<!doctype html><html><head><style>
  :root{--dsw-alias-state-business-primary:#3b82f6;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-layer-2:#ececf0;--dsw-alias-label-primary:#111;--dsw-alias-label-secondary:#666;--dsw-alias-label-tertiary:#888}
  body{margin:24px;font:14px system-ui}
  [data-slot='conversation.input.model'] button{display:flex;align-items:center;gap:4px;border:0;background:none;font:inherit}
  [role='menuitemradio'],[role='menuitem']{display:flex;width:220px;padding:8px 10px;border:0;background:none;border-radius:8px;cursor:pointer;font:inherit;text-align:left}
</style></head><body>
  <div data-slot="conversation.input.model"><button type="button" title="${MODEL} · Max · Team" aria-label="选择模型，当前 ${MODEL}，推理等级 Max">
    <span class="_triggerLabel_"><span data-provider-id="magpie" data-model-id="group/deepseek-v4.1-flash"><span data-slot="conversation.input.model.label">${MODEL}</span></span></span>
    <span class="_triggerCaption_">Max</span><svg class="_chevron_" width="14" height="14"></svg>
  </button></div>
  <div id="menu" role="menu" data-menu-material="translucent" class="_menu_" style="width:240px">
    <div aria-hidden="true" class="_material_"></div>
    <div class="_groups_">${LEVELS.map((l, i) => `<button type="button" role="menuitemradio" aria-checked="${i === 3}" class="_option_"><span class="optionCopy"><span class="modelName">${l}</span></span></button>`).join('')}</div>
  </div>
</body></html>`;
async function boot(page, ctxSource) {
  await page.setContent(PAGE);
  await page.evaluate(({ source, ctxSource }) => {
    window.__ModuleLoader__ = { _mods: {}, load(m) { this._mods[m.id] = m; } };
    (0, eval)(source);
    function ModelSelect() {}
    window.__ModelSelect = ModelSelect;
    const menu = document.getElementById('menu');
    window.__paneState = { kind: 'effort' };
    window.__hook = { memoizedState: window.__paneState, next: null };
    window.__fiber = { type: ModelSelect, memoizedProps: { sessionId: 'session-test', locked: false, directory: { getSnapshot: () => ({ pending: null }) }, t: k => k === 'trigger.team' ? 'Team' : k }, memoizedState: window.__hook, return: null };
    menu['__reactFiber$test'] = window.__fiber;
    const ctx = { config: { enabled: true, glass: false, slider: true, fx: false } };
    if (ctxSource) new Function('ctx', ctxSource)(ctx);
    window.__plugin = window.__ModuleLoader__._mods['dsh-ui-polish'].factory();
    window.__plugin.apply(ctx);
  }, { source, ctxSource });
}

console.log('A. 0.4.1 触发器文案、Team 后缀与紧凑卡片');
{
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await boot(page, null);
  await page.evaluate(() => { window.dshUiPolish.enhanceMenu(document.getElementById('menu')); document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  await wait(350);
  const info = await page.evaluate(() => {
    const b = document.querySelector("[data-slot='conversation.input.model'] button");
    const lab = b.querySelector("[class*='triggerLabel']");
    const cap = b.querySelector("[class*='triggerCaption']");
    const tag = b.querySelector('.dshp-selectEffort');
    const menu = document.getElementById('menu');
    const menuRect = menu.getBoundingClientRect();
    const menuCss = getComputedStyle(menu);
    const triggerRect = b.getBoundingClientRect();
    const triggerCss = getComputedStyle(b);
    const trackRect = document.querySelector('.dshp-sliderTrack')?.getBoundingClientRect();
    const levelCss = getComputedStyle(document.querySelector('.dshp-levelLabel'));
    return {
      modelRow: document.querySelector('.dshp-modelName')?.textContent,
      level: document.querySelector('.dshp-levelLabel')?.textContent,
      levelFont: levelCss.fontSize,
      slider: !!document.querySelector('.dshp-slider'),
      mode: b.getAttribute('data-dshp-mode'), tag: tag?.textContent,
      hostLabel: lab?.textContent, hostChildren: lab?.children.length,
      labelDisplay: lab && getComputedStyle(lab).display,
      capDisplay: cap && getComputedStyle(cap).display,
      capText: cap?.textContent, title: b.getAttribute('title'),
      menu: { w: menuRect.width, h: menuRect.height, radius: menuCss.borderRadius, padding: menuCss.padding },
      trigger: { w: triggerRect.width, h: triggerRect.height, radius: triggerCss.borderRadius, bg: triggerCss.backgroundColor },
      track: trackRect && { h: trackRect.height, w: trackRect.width },
      teamSwitch: !!document.querySelector('.dshp-teamSwitch'),
    };
  });
  check('滑杆页装上滑杆', info.slider && info.level === 'Max', JSON.stringify(info));
  check('★ Team 后缀不会污染模型名', info.modelRow === MODEL, String(info.modelRow));
  check('★ 滑杆页不再注入「选择强度」覆盖层', info.mode === null && !info.tag, JSON.stringify(info));
  check('★ 不改写宿主嵌套 label / caption 与 title', info.hostLabel === MODEL && info.hostChildren === 1 && info.capText === 'Max' && info.labelDisplay !== 'none' && info.capDisplay !== 'none' && info.title === MODEL + ' · Max · Team', JSON.stringify({ label: info.hostLabel, children: info.hostChildren, cap: info.capText, labelDisplay: info.labelDisplay, capDisplay: info.capDisplay, title: info.title }));
  check('★ 悬浮卡片 310×110 / 圆角 16px / 无内边距', Math.abs(info.menu.w - 310) < 0.5 && Math.abs(info.menu.h - 110) < 0.5 && info.menu.radius === '16px' && info.menu.padding === '0px', JSON.stringify(info.menu));
  check('★ 收起态触发器为固定 200px 浅灰胶囊', Math.abs(info.trigger.w - 200) < 0.5 && info.trigger.h === 30 && info.trigger.radius === '999px' && !/rgba\(0, 0, 0, 0\)/.test(info.trigger.bg), JSON.stringify(info.trigger));
  check('★ 强度标题 18px，滑杆轨道 22px', info.levelFont === '18px' && !!info.track && Math.abs(info.track.h - 22) < 0.5, JSON.stringify({ levelFont: info.levelFont, track: info.track }));
  check('没有 Team 服务时不显示开关', info.teamSwitch === false, String(info.teamSwitch));
  check('无页面报错', errors.length === 0, errors.join('|'));
  await page.close();
}

console.log('B. 滑杆页 Team 开关');
{
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const ctxSource = [
    "window.__teamState = { enabled: false };",
    "window.__selectionState = { lastUsed: null };",
    "window.__teamCalls = []; window.__defaultCalls = []; window.__isSubagent = false; window.__failTeam = false; window.__failDefault = false;",
    "const state = window.__teamState;",
    "const texts = { 'mode.label': '开启智能体团队协作', 'mode.description': '通过共享任务板协调多个智能体。', 'mode.failed': '无法确认智能体团队协作设置已保存，请重试：{message}', 'mode.defaultFailed': '本次会话已切换，无法确认新会话的默认值是否已保存', 'disable.title': '确认关闭智能体团队协作？', 'disable.description': '对话过程中关闭智能体团队协作，将停止共享任务工具和团队协调指令。', 'disable.warning': '关闭后可能影响缓存复用、增加后续 token 用量与开销。', 'disable.cancel': '取消', 'disable.confirm': '确认关闭', 'disable.close': '关闭' };",
    "const scope = {",
    "  effect(fn) { window.__disposeTeam = fn(); },",
    "  locale: { bind(ns) { return key => texts[key] || key; } },",
    "  sessions: {",
    "    subagentAddress() { return window.__isSubagent ? { id: 'child' } : undefined; },",
    "    list: { getSnapshot: () => ({ byId: {} }) },",
    "    binding: () => ({ session: { projections: { faceOf(key) { return { getSnapshot: () => key === 'agentTeam' ? { enabled: state.enabled } : key === 'modelSelection' ? window.__selectionState : undefined }; } } } }),",
    "  },",
    "  remote: { agentTeams: { setEnabled(sid, enabled) { if (window.__failTeam) return Promise.reject(new Error('boom')); window.__teamCalls.push([sid, enabled]); state.enabled = enabled; return Promise.resolve({ ok: true }); } } },",
    "  get(name) { return name === 'configForms' ? { get: () => ({ set: (k, v) => { window.__defaultCalls.push([k, v]); return Promise.resolve(!window.__failDefault); } }) } : undefined; },",
    "};",
    "ctx.inject = (deps, cb) => { window.__deps = deps; cb(scope); };",
  ].join('');
  await boot(page, ctxSource);
  await page.evaluate(() => { window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  await wait(200);
  const initial = await page.evaluate(() => { const t = document.querySelector('.dshp-teamSwitch'); return { deps: window.__deps, role: t?.getAttribute('role'), checked: t?.getAttribute('aria-checked'), text: t?.textContent, disabled: t?.disabled, aria: t?.getAttribute('aria-label'), title: t?.getAttribute('title') }; });
  check('Team 开关挂在滑杆页右上角', initial.role === 'switch' && initial.checked === 'false' && initial.text === 'Team' && initial.aria === '开启智能体团队协作' && initial.title === '通过共享任务板协调多个智能体。', JSON.stringify(initial));
  check('依赖声明包含 sessions / remote / remote:agentTeams / locale', JSON.stringify(initial.deps) === JSON.stringify(['sessions', 'remote', 'remote:agentTeams', 'locale']), JSON.stringify(initial.deps));
  await page.focus('.dshp-teamSwitch');
  await page.evaluate(() => window.dshUiPolish.enhanceMenu(document.getElementById('menu')));
  const focusKept = await page.evaluate(() => document.activeElement && document.activeElement.className);
  check('★ 增强扫描不会把焦点从 Team 开关抢回滑杆', String(focusKept).includes('dshp-teamSwitch'), String(focusKept));
  /* 用键盘 Enter 切换：旧实现会在 busy 时 disabled 掉持焦点的按钮，焦点掉到 body，
     真机上宿主的 onBlur 会顺手把菜单关掉。 */
  await page.keyboard.press('Enter');
  await wait(250);
  const on = await page.evaluate(() => { const t = document.querySelector('.dshp-teamSwitch'); return { checked: t?.getAttribute('aria-checked'), on: t?.classList.contains('dshp-teamOn'), busy: t?.getAttribute('aria-busy'), state: window.__teamState.enabled, calls: window.__teamCalls, defaults: window.__defaultCalls, active: document.activeElement && document.activeElement.className }; });
  check('★ 打开 Team：状态与宿主投影一致', on.checked === 'true' && on.on && on.state === true && on.busy === null, JSON.stringify(on));
  check('★ 键盘切换后焦点留在 Team 开关（不会触发宿主 onBlur 关菜单）', String(on.active).includes('dshp-teamSwitch'), String(on.active));
  check('★ 走宿主 remote.agentTeams.setEnabled 并保存默认值', JSON.stringify(on.calls) === JSON.stringify([['session-test', true]]) && JSON.stringify(on.defaults) === JSON.stringify([['defaultEnabled', true]]), JSON.stringify({ calls: on.calls, defaults: on.defaults }));
  await page.click('.dshp-teamSwitch');
  await wait(250);
  const off = await page.evaluate(() => { const t = document.querySelector('.dshp-teamSwitch'); return { checked: t?.getAttribute('aria-checked'), on: t?.classList.contains('dshp-teamOn'), state: window.__teamState.enabled, calls: window.__teamCalls, defaults: window.__defaultCalls }; });
  check('★ 关闭 Team 同样生效', off.checked === 'false' && !off.on && off.state === false && JSON.stringify(off.calls) === JSON.stringify([['session-test', true], ['session-test', false]]), JSON.stringify(off));
  /* 已使用过的会话：关闭前必须先确认，取消不能调用 remote。 */
  await page.evaluate(() => { window.__teamState.enabled = true; window.__selectionState.lastUsed = { provider: 'p', model: 'm' }; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  await wait(80);
  await page.click('.dshp-teamSwitch');
  await wait(120);
  const confirmOpen = await page.evaluate(() => { const d = document.querySelector('.dshp-confirmDialog'); const t = document.querySelector('.dshp-teamSwitch'); return { dialog: !!d, role: d?.getAttribute('role'), modal: d?.getAttribute('aria-modal'), title: document.querySelector('.dshp-confirmTitle')?.textContent, calls: window.__teamCalls.length, state: window.__teamState.enabled, checked: t?.getAttribute('aria-checked'), active: document.activeElement && document.activeElement.className }; });
  check('★ 已使用会话关闭 Team 先弹宿主确认，不直接调用 setEnabled', confirmOpen.dialog && confirmOpen.role === 'dialog' && confirmOpen.modal === 'true' && /确认关闭/.test(confirmOpen.title || '') && confirmOpen.calls === 2 && confirmOpen.state === true && confirmOpen.checked === 'true', JSON.stringify(confirmOpen));
  check('确认弹窗初始焦点在取消', String(confirmOpen.active).includes('dshp-confirmCancel'), String(confirmOpen.active));
  await page.click('.dshp-confirmCancel');
  await wait(80);
  const cancelled = await page.evaluate(() => ({ dialog: !!document.querySelector('.dshp-confirmDialog'), calls: window.__teamCalls.length, state: window.__teamState.enabled, checked: document.querySelector('.dshp-teamSwitch')?.getAttribute('aria-checked') }));
  check('取消确认不调用 setEnabled，开关保持开启', !cancelled.dialog && cancelled.calls === 2 && cancelled.state === true && cancelled.checked === 'true', JSON.stringify(cancelled));
  await page.click('.dshp-teamSwitch');
  await wait(100);
  await page.click('.dshp-confirmOk');
  await wait(350);
  const confirmed = await page.evaluate(() => ({ dialog: !!document.querySelector('.dshp-confirmDialog'), calls: window.__teamCalls, state: window.__teamState.enabled, checked: document.querySelector('.dshp-teamSwitch')?.getAttribute('aria-checked'), busy: document.querySelector('.dshp-teamSwitch')?.getAttribute('aria-busy') }));
  check('★ 确认后才调用 setEnabled(false) 并同步开关', !confirmed.dialog && confirmed.state === false && confirmed.checked === 'false' && confirmed.busy === null && JSON.stringify(confirmed.calls[confirmed.calls.length - 1]) === JSON.stringify(['session-test', false]), JSON.stringify(confirmed));

  /* 失败反馈：remote 拒绝时保持旧状态，可再次操作，并出现 role=alert 提示。 */
  await page.evaluate(() => { window.__failTeam = true; window.__selectionState.lastUsed = null; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  await page.click('.dshp-teamSwitch');
  await wait(200);
  const failed = await page.evaluate(() => ({ checked: document.querySelector('.dshp-teamSwitch')?.getAttribute('aria-checked'), busy: document.querySelector('.dshp-teamSwitch')?.getAttribute('aria-busy'), state: window.__teamState.enabled, toast: document.querySelector('.dshp-teamToast')?.textContent, calls: window.__teamCalls.length }));
  check('★ setEnabled 失败时回滚、恢复可操作并弹错误提示', failed.checked === 'false' && failed.busy === null && failed.state === false && failed.calls === 3 && /boom/.test(failed.toast || ''), JSON.stringify(failed));

  /* 默认值保存失败：会话切换成功，但要给出 warning 提示。 */
  await page.evaluate(() => { window.__failTeam = false; window.__failDefault = true; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  await page.click('.dshp-teamSwitch');
  await wait(300);
  const warned = await page.evaluate(() => ({ checked: document.querySelector('.dshp-teamSwitch')?.getAttribute('aria-checked'), state: window.__teamState.enabled, toast: document.querySelector('.dshp-teamToast')?.textContent }));
  check('默认值保存失败时给出提示', warned.checked === 'true' && warned.state === true && /默认值/.test(warned.toast || ''), JSON.stringify(warned));
  await page.evaluate(() => { window.__failDefault = false; window.__teamState.enabled = false; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  await page.evaluate(() => { window.__fiber.memoizedProps.locked = true; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  check('模型选择锁定（如提交中）时开关禁用', await page.evaluate(() => document.querySelector('.dshp-teamSwitch')?.disabled === true));
  await page.evaluate(() => { window.__fiber.memoizedProps.locked = false; window.__isSubagent = true; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  check('子代理会话不显示 Team 开关', await page.evaluate(() => !document.querySelector('.dshp-teamSwitch')));
  await page.evaluate(() => { window.__isSubagent = false; window.dshUiPolish.enhanceMenu(document.getElementById('menu')); });
  check('回到根会话开关恢复显示', await page.evaluate(() => !!document.querySelector('.dshp-teamSwitch')));
  await page.evaluate(() => { window.dshUiPolish.setSlider(false); });
  check('关闭滑杆后 Team 开关被清理', await page.evaluate(() => !document.querySelector('.dshp-teamSwitch') && !document.querySelector('.dshp-selectEffort')));
  check('无页面报错', errors.length === 0, errors.join('|'));
  await page.close();
}

console.log('C. Esc 焦点在非 React 节点时单击关闭');
{
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.setContent(`<!doctype html><html><body style="margin:24px">
    <div id="menu" role="menu" style="width:240px"><div class="groups">${LEVELS.map(l => `<button type="button" role="menuitemradio">${l}</button>`).join('')}</div></div>
  </body></html>`);
  await page.evaluate(source => {
    window.__ModuleLoader__ = { _mods: {}, load(m) { this._mods[m.id] = m; } };
    (0, eval)(source);
    function ModelSelect() {}
    const menu = document.getElementById('menu');
    window.__paneState = { kind: 'effort' };
    window.__hook = { memoizedState: window.__paneState, next: null };
    menu['__reactFiber$test'] = { type: ModelSelect, memoizedProps: {}, memoizedState: window.__hook, return: null };
    window.__closed = false; window.__backCount = 0;
    menu.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (window.__paneState.kind === 'effort') {
        window.__paneState.kind = 'root'; window.__backCount++;
        menu.querySelector('.groups').innerHTML = '<button type="button" role="menuitem">模型</button><button type="button" role="menuitem">推理等级</button>';
      } else {
        window.__closed = true; menu.remove();
      }
    });
    const mod = window.__ModuleLoader__._mods['dsh-ui-polish'].factory();
    mod.apply({ config: { enabled: true, glass: false, slider: true, fx: false } });
  }, source);
  await page.keyboard.press('Escape');
  await wait(700);
  const res = await page.evaluate(() => ({ closed: window.__closed, back: window.__backCount, menu: !!document.getElementById('menu'), pane: window.__paneState.kind }));
  check('★ 真实 Esc 先回 root，再由插件补一次关闭（焦点不在 React 节点）', res.closed && res.back === 1 && !res.menu && res.pane === 'root', JSON.stringify(res));
  check('无页面报错', errors.length === 0, errors.join('|'));
  await page.close();
}

await browser.close();
console.log(failures === 0 ? '\n全部通过：0.4.1 触发器、Team 开关与 Esc 兜底' : '\n失败 ' + failures + ' 项');
process.exit(failures ? 1 : 0);
