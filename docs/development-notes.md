# dsh-ui-polish

DSH 的界面细节打磨层：**宿主哪里漏画了，这里补上**。纯 CSS，不改结构、不碰数据、不接管席位。
和 `dsh-motion-layer`（动效）分开装 —— 想要零动效但留着毛玻璃，关掉那一个就行。

![推理强度滑杆：在模型选单里把 4 个单选项换成可拖动的档位滑杆](assets/slider-demo.png)

## 这一版修了什么

### 弹层菜单是"透明"的 → 补成毛玻璃

权限选择、模型选择、工作区选择、右键菜单……这些浮层背后的文字直接透上来（截图里能看到
工作区名和输入框文案穿过去）。**不是配色问题，是材质根本没画出来。**

顺着真机 DOM 查到的链条：

```
宿主 ui-primitives 的 MenuSurface
  <div role="menu" data-menu-material="translucent" class="_surface_..">
    <div aria-hidden="true" class="_material_.."></div>   ← 材质层
    <div class="_viewport_.." role="presentation">…</div>
  </div>

材质层本身是对的：
  background: rgba(248,249,250,.58);
  backdrop-filter: blur(40px) saturate(1.5);
  z-index: -1;

但父层 _surface_ 上有：
  isolation: isolate;        ← 就是它
```

`isolation: isolate` 会把这一层变成 **backdrop root**，子层的 `backdrop-filter` 于是只能采到
自己组内的东西——组内除了透明什么都没有，模糊直接失效；剩下的只有 58% 的淡色，
看起来就是"半透明菜单"。宿主的源码注释写着那套 `backing` 是
「给 macOS 让 Chromium 能模糊透明窗口」用的，Windows/Linux 上没有这层 backing，
问题就直接暴露出来了。

**修法**：把材质画在**浮层自己**身上（它挂在 `body` 下，backdrop 能正常采到页面），
再把那个失效的子材质层关掉，免得叠两层。底色用宿主自己的主题变量
`--dsw-alias-bg-layer-1`，所以浅色/深色自动跟随。

```css
[data-menu-material='translucent']{
  background-color: color-mix(in srgb, var(--dsw-alias-bg-layer-1,#fff) 76%, transparent);
  backdrop-filter: blur(40px) saturate(1.5);
  -webkit-backdrop-filter: blur(40px) saturate(1.5);
}
[data-menu-material='translucent'] > [aria-hidden='true']{
  background: none; backdrop-filter: none; -webkit-backdrop-filter: none;
}
```

只认 `data-menu-material="translucent"` 这一个契约属性：宿主哪天真修好了，整个文件删掉即可，
不会牵动别的样式。

### 顺带排查过、确认没问题的

| 表面 | 结论 |
| --- | --- |
| `role="dialog"[aria-modal]`（设置面板等） | 宿主自己画了实底 `rgb(255,255,255)`，**不动它**（乱加半透明会是回归） |
| `role="tooltip"`（如「收起侧边栏」） | 实底 `rgb(44,44,46)`，没问题 |
| 菜单项 hover | 宿主有 `rgba(38,49,72,.06)` + 圆角 + 过渡，没问题 |

## 模型选单：一次点击就看到滑杆，模型行进模型列表

宿主原本是两级菜单：`模型选单 → 推理等级 → Off / Low / High / Max`，选一次要点两下。
现在改成：

```
点输入框上的模型控件
   ↓（自动进等级页，一次点击）
┌───────────────────────────────┐
│            Max                │ ← 当前档位（居中、强调色）
│   DeepSeek-V41-Flash       ›  │ ← 模型名居中 + 箭头；点这行进模型列表
│ ●───────────────○            │ ← 推理等级滑杆（拖动/点击/键盘）
│ （选项行在 DOM 里但 display:none） │ ← 提交兜底与读屏锚点，看不见
└───────────────────────────────┘
```

对照参考图逐项核对过（`outputs/ui-polish/04-*`）：
当前档位那行是**克隆宿主单元格**后改造的——藏掉「模型」二字、居中、箭头调淡；
档位标题用强调色 15px/600；刻点数 = 档数（DSH 是 4 档，所以 4 个点）。
**选项行已隐藏**（用户要求滑杆替代列表，和参考实现一致）：只 `display:none`，
元素仍留在 DOM 里 —— `radio.click()` 是提交失败的兜底落点，读屏走滑杆自己的
`role=slider` + `aria-valuenow/valuetext`。
滑钮两端内缩一个半径（不探出轨道，几何上更稳）。

怎么做到的（都是真机上量出来的，改之前先看这几条）：

- **自动进等级页**：菜单打开时是 `[模型][推理等级]` 两行（按**位置**认，不认文字——
  界面语言会变）。检测到就点第二行进等级页，并用 `html.dshp-advancing` 把那一两帧压住，不闪。
- **每次打开只自动进一次**（`WeakSet`）：否则用户按 Esc 退回来会被立刻再推进去，
  永远看不到上一层，模型列表就进不去。
- **顶部那行模型是"克隆"出来的**：宿主单元格的类名是哈希的，克隆能 1:1 继承外观与 chevron；
  点它 = 往菜单派发一次 `Escape`（宿主在等级页把 Esc 当"返回上一层"，不是关闭）→
  下一帧点真正的模型行 → 打开模型列表。
- **Esc 必须派发到菜单元素**：派发到 `document` / `activeElement` 宿主都收不到（逐个试过）。
- **模型列表本身也是 `menuitemradio`**：所以"这是不是等级页"不能按"有几个单选"判断，
  要按**从哪一行进来的**判断（`reasoningPage` Map），否则会给模型列表也装上滑杆。
- React 不认识我们插的节点：离开等级页时滑杆与模型行都要自己收掉，否则会留在上一层的菜单里。

真机上量出来的关键约束：**宿主的 `menuitemradio` 一被点就关菜单**。所以滑杆是
**拖动只改视觉、松手才提交**——边拖边点不可能。

| 交互 | 行为 |
| --- | --- |
| 拖动 | 只更新填充/滑钮/刻点，并把「将要生效」的那一行点亮（`data-dshp-target`）；菜单不关 |
| 松手 | 位置变了才 `click()` 对应那一行 —— 状态仍由宿主管理，它自己应用并关菜单 |
| 原地松手 | 不提交、不关菜单（避免误触把菜单关掉） |
| 点击轨道 | 等同拖动（按下+抬起 = 选最接近的档） |
| 键盘 | 滑杆可 Tab 聚焦，`←/→/↑/↓` 换档、`Home/End` 到两端 |

几个刻意的设计：

- **档位名字从 DOM 里读**（`menuitemradio` 的文本），不写死 Off/Low/High/Max——换模型、换语言都跟着变。
- **不复制标签**：滑杆只画刻度（点的个数 = 档数），拖动时点亮对应档（`data-dshp-target`）；原来的选项行留在 DOM 里但被隐藏，两者说的是同一件事。
- **几何**：滑钮行程 = 轨道宽减一个滑钮直径，两端都留在轨道里；只写一个 `--dshp-t: 0~1`，算式交给 CSS，拖动时关过渡（跟手），松手回弹才用 160ms。
- **轨道颜色用「文字色的低透明度」**，不用 `bg-layer-2`：浅色主题里 `bg-layer-2` 就是白色，压在毛玻璃上等于没有轨道；用文字色深浅主题自动反相。
- **滑钮固定白色（`--dshp-knob:#fff`）**，不跟 `bg-layer-1`：深色主题里 `bg-layer-1`
  是深灰 `#232326`，钮和轨道（文字色反相后的浅色低透明）几乎同色，滑到哪都看不出来。
  用户要求深色下按钮也是白色。浅色主题里 `bg-layer-1` 本来就是白，此改动观感零变化。
- **"最高档特效"只认档位名叫 Max，不认列表最后一项**（紫渐变、粒子提速、绽放、档位名变紫）：
  真机有一批模型的顶档叫 **xHigh**（Off/Low/High/xHigh），它是顶档但不是 Max，
  以前按位置判定就跟着全套变紫。现在在 installSlider 里扫一遍 labels，
  命中 `/max|最大/i` 的下标记为 `maxIndex`（取最后一个命中，防行内描述文本误伤）；
  没有 Max 档时 `maxIndex = -1`，任何档位都不带特效。位置类逻辑（滑钮、填色铺满、End 键）不变。
- **xHigh/ultra 必须进 `LEVEL_WORDS` 档位词表**：兜底判据 `allLevelWords`（读不到宿主 pane 时）
  要求整页 radio 全是档位名，漏了 xHigh 会把这类模型的等级页整个判失败、滑杆不装。
- **Max 时顶部档位名变紫的规则必须走 `.dshp-levelPage:has(.dshp-sliderMax) .dshp-levelLabel`**：
  档位名在 `.dshp-head` 灰框里，与滑杆是兄弟节点，`--dshp-accent2` 得同时声明在
  `.dshp-levelPage` 这一层（自定义属性只向下继承）。以前写成 `.dshp-sliderMax .dshp-levelLabel`
  是后代选择器，永远匹配不到 —— 实测滑到 Max 时档位名仍是蓝 `#3b82f6`。
- React 重建菜单会冲掉滑杆，所以有个 `MutationObserver` 盯着补回去（幂等）。

## 配置（`cordis.patch.yml` 的 config）

| key | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | `false` = 整层不注入 |
| `glass` | `true` | 浮层毛玻璃开关 |
| `tintAlpha` | `0.76` | 底色不透明度。**想更透就调小**（0.6 很透、0.9 接近实底） |
| `blurPx` | `40` | 背景模糊半径，宿主自己用的也是 40 |
| `slider` | `true` | 推理等级滑杆开关 |

运行时（DevTools，立即生效，不用刷新）：

```js
dshUiPolish.setTint(0.6)    // 调浓淡
dshUiPolish.off()           // 关掉，界面立刻回到宿主原样
dshUiPolish.on()            // 回来
dshUiPolish.setSlider(false) // 只要毛玻璃、不要滑杆
```

无障碍：系统开「减少透明」（`prefers-reduced-transparency`）或浏览器不支持
`backdrop-filter` 时，自动把底加厚到 96%（不至于只剩半透明看不清）；
`forced-colors: active` 下交给系统配色，不自己画材质。

## 装 / 卸

```powershell
# dsh CLI 在你本机安装位置下的 bin\dsh.cmd，按实际路径改
$dsh = '<DSH_INSTALL_DIR>\resources\runtime\cli\bin\dsh.cmd'
& $dsh plugin --profile desktop add "file:."
# 卸
& $dsh plugin --profile desktop remove dsh-ui-polish
```

装完刷新一次窗口（Ctrl+R）。**改过源码之后**：pnpm 对 `file:` 依赖是**拷贝**进 profile 的，
要先 `remove` 再 `add`，然后刷新。

## 验证

```powershell
node test/glass.browser.test.mjs       # 真 Chromium，16 条断言
node test/slider.browser.test.mjs      # 真 Chromium，滑杆 21 条断言
node test/live-verify.mjs "<带 token 的 dsh web URL>"   # 真机
```

真机脚本怎么起隔离实例写在它自己的头注释里（拷一份 sessions/storages/index 到临时
`DSH_HOME`，装 base + web-app + 本插件，`--port 19899 --no-open`）。

## 继续加东西之前

1. **先量，再改。** 这类"看起来是配色问题"的现象，八成是布局/层叠/材质没生效。
   在真机 `getComputedStyle` 里把 `background-color` / `backdrop-filter` /
   `isolation` / `z-index` 打出来，比猜快得多。
2. **只认契约属性**（`data-*`、`role`），别认哈希类名（`_surface_ri079_1` 里的哈希会变）。
3. **不要碰已经画好的表面**：对话框有实底就别再叠半透明，那是回归。
4. 新规则都挂在 `html.dshp-css` 下；卸载 = 摘掉样式表，界面回到原样。

## 踩坑 #1（最贵的一条）：白屏的真正根因是 focusin 自动武装

**现象**：装上本插件后 App 白屏，`documentElement` 为 null，控制台报
`Minified React error #200` + `slot entry crashed in settings.onboarding`。

**真正的链条**（真机时间轴量出来的）：

    0.5s  页面正常，355 个节点
    0.6s  启动引导页(settings.onboarding)自动聚焦某个元素
          -> focusin 触发 -> arm() 立刻跑 scan()
          -> 我们在 React 渲染到一半时改它的 DOM
          -> React 抛 #200（挂载容器丢失）
          -> document 被换掉 -> 整页全白

**为什么难查**：apply() 外面裹多少层 try/catch 都没用——这不是抛异常，
是「监听器抢跑」。try/catch 只能拦前者，拦不住后者。

**修法**：arm() 只由 pointerdown / keydown 武装（真人操作才会来，
那时 React 早已挂载完毕）。**绝不**用 focusin——它会被自动聚焦误触发。

**附带的两个真 bug**（同一轮定位出来的）：

- 等级页判断 `reasoningPage.get(menu) === true` 只在插件自己点过菜单时才为
  true，宿主自动切页时从没写过，导致滑杆永远装不上。改成按档位名认
  （`looksLikeLevelPage`）。
- `documentElement.classList.add("dshp-slider")` 躲在
  `else if (!stopMenus)` 里，stopMenus 一非空整段被跳过，类名和监听器
  一起没了。改成无条件加。

**改完 client.js 记得手动同步副本**：`pnpm add` 不会更新已安装的文件链接
内容，必须 Copy-Item 到
`~/.dsh/profiles/desktop/node_modules/dsh-ui-polish/lib/client.js`。
## 踩坑 #2：`<html>` 上的类名和滑杆元素撞了

**现象**：启动正常（640 节点），但**第一次点击就白屏**。
控制台只报 `Cannot read properties of null (reading 'hasAttribute')`。

**根因**：滑杆启用时代码做了
`document.documentElement.classList.add("dshp-slider")`，
而样式表里有一条 `.dshp-slider{ width:100%; padding:10px 12px 6px;
cursor:pointer; touch-action:none; user-select:none; box-sizing:border-box }`
——那是给滑杆**元素**写的，却同时命中了 `<html>`。

`touch-action:none` 挂在根元素上会禁用整页的默认指针行为，
`user-select:none`、`cursor:pointer` 同理。宿主 React 随后在重建
DOM 时炸掉（`SidebarFragment` 读到 `documentElement` 为 null），整页变白。

**修法**：根元素上的标记类改名成 `dshp-sliderOn`，与滑杆元素类
`.dshp-slider` 彻底分开。**教训：给 `<html>` 加类名时，先确认它不会命中
已有规则。**

**顺带修掉的**：`enhanceModelMenu` 里
`if (!modelRow) { var head = buildModelRow(menu); ... }`
——`var head` 覆盖了灰框容器变量，还把行插到菜单顶部，
真机上表现为"灰框外多浮一条重复模型名"。已改为只往 head 里补。

## 排查方法（留给下一次）

- **别靠猜，做单一变量对照**。每改一处就重跑同一个探针，记录数字。
- **注意硬链接**：`profiles/<name>/node_modules/<pkg>` 里的文件可能是
  源码的硬链接。往里写"实验版"会直接改到源码——我因此污染过一次源码，
  还差点把"重复插桩日志"误读成"插件被加载两次"。
  验证方法：`Copy-Item` 报 "cannot overwrite with itself" 就是同一个文件。
- **时间轴采样**比读代码快：每 300ms 记一次
  `document.documentElement` 是否存在 + 节点数，一眼看出崩在哪一刻。
- **抓第一条错误**：`addInitScript` 里挂 `window.onerror` +
  包装 `console.error`，比事后看宿主日志准。
## 踩坑 #3：菜单比该在的位置高出一截

**现象**：滑杆页弹出后浮在上方，和触发器之间空一大块（实测间隙 45px，
宿主自己的间距是 8px）。

**根因**：宿主是拿「增强**之前**」的高度算的 `top`，而它的 `ResizeObserver`
对这个浮层不生效——实测把面板撑高 60px，`style.top` 纹丝不动。
我们随后把 4 行档位藏掉、换成滑杆，菜单矮了，于是底部多出一块空洞。

**修法**：`realignMenu()` —— 增强完成后派发一次 `window` 的 `resize`，
宿主自己会用新高度重算（实测间隙立刻回到 8px）。**不猜任何间距数字**。
离开等级页时清掉标记，下次重开重新对齐。

## 踩坑 #4：鼠标划过轨道就改档位

用户要求「要滑钮到那一档才变」。两处联动都补上 `ev.buttons & 1` 判断——
只有真的按住才联动，划过不动。

## 踩坑 #5：点灰框不进模型列表

**根因**：宿主在 **pointerdown** 那一刻就把菜单关掉了（实测：只按下不松，
菜单已经没了），元素随即被移除 → `click` 永远不会派发。
另外宿主的 Esc 是「**关菜单**」而不是「退回上一层」，菜单 DOM 里根本没有返回按钮，
所以旧版「派发 Esc 再等两行」永远等不到。

**修法**：灰框改挂 `pointerdown`（捕获阶段，赶在菜单被关之前）＋ `click` 兜底，
内部去重；`openModelList` 改成「关掉菜单 → 重新打开 → 点第一行（模型）」。
`wantModelsUntil` 让「自动进等级页」在这期间让路。
## 踩坑 #6：悬停就改标签 —— 别用布尔量记"是否在拖"

**现象**（用户原话）：滑钮没动，但鼠标一移动，上面的档位名就跟着变。

**根因**：判断"是否正在拖"用了模块级布尔量 `trackPointerDown`，
它在 `pointerdown` 置 true、`pointerup/cancel` 置 false。
只要**漏掉一次 up**（指针移出窗口、宿主 pointer capture、组件被重建），
它就永久卡在 `true`，之后鼠标**只是划过**轨道也会改标签。

顺带一提，之前试过用 `ev.buttons & 1`，同样不行：宿主 pointer capture 之后
`buttons` 会报 0，反过来导致**拖动时标签不更新**。

**修法**：按 `pointerId` 精确跟踪 —— 按下时记住 `pointerId` 和轨道元素，
只有同一个 id 的 `pointermove` 才联动，`up`/`cancel` 立刻清空。
两处联动（`healSlider` 的 `syncLabel`、`installPointerBridge` 的 `onPointer`）
都改成这套。真机验证：纯悬停扫过整条轨道，标签变化次数 **0**。

## 踩坑 #7：Esc 露出旧版菜单

宿主的 Esc 是「**退回上一层**」而不是「关闭菜单」。在滑杆页按一次 Esc，
会退回宿主的原生两行菜单（模型 / 推理等级）——用户看到的就是
"旧版模型选择器又冒出来了"。
修法：滑杆自己接管 Esc，先 `preventDefault`，再补发一次 Esc 确保整个菜单关掉。

## 踩坑 #8：模型列表页顶着档位名

模型列表页不该显示推理档位。除了不装 head，还要把宿主可能残留的
`.dshp-levelLabel` 一并收掉。

## 踩坑 #9：松手提交会闪一下

提交后宿主会关菜单，而旧代码又用 `reopenAfterCommit()` 把它重开，
中间有约 65ms 的空窗（真机逐帧量到：菜单消失 → 重开 → 补齐），肉眼可见。
修法：**提交后不再重开**，菜单自然收起；要再调就再点一次触发器。
`reopenAfterCommit` 已成死代码，一并删除。
## 踩坑 #10：选完一档菜单就收起 / 连续换档会坏

**用户要求**：滑动选完之后菜单要留在原地，不要收起、也不要闪。

**第一次尝试失败**：提交后等菜单关闭再点触发器重开。第一次换档没问题，
但**第二次换档时菜单整个消失了**——因为提交后菜单还没关完，
这时候点触发器会被宿主当成 toggle，直接把菜单关掉。

**正确做法**：`reopenAndSettle()` 里先确认"菜单确实已经关掉了"（`sawClosed`），
再点触发器重开，并且两次点击之间留 120ms 间隔。重开之后等滑杆被增强器装回来
（菜单是分帧长出来的），再调 `applyPicked()` 把档位停回用户选的那一档。

**另一个坑**：曾经用一个 `keepOpenUntil` 同时表达"保持菜单打开"和"别自动推进"，
结果重开的菜单停在宿主的原生两行页，滑杆永远不出现——因为自动推进正是把它
带到等级页的那一步。后来拆成两个独立的标记：`pickedUntil`（优先显示用户选的档）
和自动推进互不干涉。

## 踩坑 #11：刻点渐变不生效

`transition` 写在 `.dshp-sliderDot` 上、渐变靠 `::after` 的 `opacity` 做，
但基类声明的是 `background-color` 过渡，实际变化的是伪元素的透明度。
把 `transition: opacity 260ms ...` 写到 `::after` 上即可，两个刻点之间就是平滑过渡。
## 踩坑 #12：模型列表顶部的档位清不掉

**现象**：进模型列表页，顶部还挂着蓝色的档位名（"Low"/"High"）。

**为什么之前的清理代码没生效**：`enhanceModelMenu` 里明明有清理分支，
但 `MutationObserver` 只监听 `addedNodes`——它检查新增节点里有没有 `[role='menu']`。
宿主从滑杆页切到模型列表页时**复用同一个菜单节点**，只替换内部内容，
所以 addedNodes 里全是列表项、没有菜单元素，`maybe` 永远是 false，
扫描根本不触发，清理代码自然没机会跑。

**修法**：观察器同时监听"变动是否发生在某个菜单内部"
（`record.target.closest("[role='menu']")`）。这样切页也能触发扫描。

**另外加了一道兜底**：`scan()` 扫完之后，任何**不在等级页**的菜单
（没有 `dshp-levelPage` 类）都要把滑杆、head、档位标记、模型行全部清掉。
两道保险，任一条路径漏掉都能自愈。

**验证**：连续三轮"打开→进列表→关闭"，列表页的 label / 档位文字 / 滑杆 / head 全部为 0。
## 踩坑 #13：选完会闪 —— 别再"关掉再重开"，直接调宿主的 select()

**用户要求**：选完强度后菜单要留在原地，不要闪。

**之前为什么一定闪**：宿主的 `chooseEffort` 内部是这样的（从 ModelSelect 组件源码挖出来的）：

```js
const close = () => { setOpen(false); setPane("root"); ... };
const closeAfterSelection = () => { setSelectionFocus(true); close(true); };
const chooseEffort = (effort) => {
  if (effectiveEffort === effort) { closeAfterSelection(); return; }  // 同一档 → 关
  submit({ ..., reasoningEffort: effort });                           // 不同档 → 提交
};
```

**点宿主的 radio 必然走 closeAfterSelection → 菜单关闭**，
我们再去重开就是"关→开"，那一瞬间的闪烁无法消除。

**正解**：根本不点它。ModelSelect 的 props 上有 `select`（组件自己的提交函数），
直接调用它只应用档位、不碰 open 状态。实测菜单全程不关。

```js
// 从菜单节点的 React fiber 往上找 ModelSelect，调它的 props.select()
const f = findModelSelectFiber(menu);
const cur = readHostSelection(f);          // { provider, model }
f.memoizedProps.select({ provider: cur.provider, model: cur.model, reasoningEffort: id });
```

**两个容易踩的细节**：

1. **当前选择藏在 `hook.memoizedState.current` 里**（useSyncExternalStore 的 snapshot），
   不是 `memoizedState` 本身。直接读 `memoizedState.provider` 会拿到 undefined，
   于是 submitEffort 失败、退回点 radio、菜单就被关掉。
2. **档位 id 要从宿主的 `state.groups` 里读**（`model.reasoning.efforts[].id`），
   不要按标签文字猜——标签会被本地化，id 不会。
   兜底才用标签小写。

**提交后宿主会重渲染，把档位名冲掉**（真机现象：滑杆位置对了、刻点对了、
顶部还显示上一档）。所以 commit 之后用 setInterval 盯 2.5 秒，
发现标签/位置不是用户选的那一档就写回去。

## 滑杆手感：从"跳格子"改成连续跟手

之前拖动时每帧都做整数吸附（`Math.round`），4 个档位只有 4 个位置，
看起来一格一格跳，很硬。现在拆成两条：

- **拖动中**：用连续比例 `fracAt()` 直接写 `--dshp-t`，滑钮跟手平滑移动；
  只有跨到新档位时才更新文字与刻点。
- **松手时**：`Math.round` 吸附到最近档位，用 CSS 过渡平滑回弹
  （`260ms cubic-bezier(.22,.61,.36,1)`，比原来的 180ms 更柔）。
## 踩坑 #14：连续换档会漏提交 —— index 从不更新

**现象**：连续拖动换档时，偶尔"拖了但没生效"，或拖回原档反而提交了。

**根因**：滑杆里有个 `var index = checkedIndex(radios)` 表示"当前生效的档位"，
但**它初始化之后就再也没更新过**。而 `endDrag` 是靠
`if (target !== index)` 来决定要不要提交的——拿第一次的档位一直比，
于是：

- 拖到新档 → 提交，但 index 还是旧值
- 再拖回旧档 → `target === index` 成立 → 不提交，宿主状态没变，界面和实际不一致

**修法**：提交后立刻 `index = target`（键盘换档同理），
另外给滑杆暴露 `__dshpSyncIndex(i)`，让增强器每次重新装上滑杆时
把 index 对齐到宿主的真实 checked 状态。两处一起保证 index 永远是真的。
## 踩坑 #15：拖动卡顿/跳动（三个独立原因）

**① 坐标系不一致（最主要）**

`fracAt()` 用整条轨道宽归一化 `(clientX - left) / width`，
而 CSS 里滑钮的位移是 `travel * t`（travel = 轨道宽 − 22）。
两套坐标系不一样，越靠两端偏差越大——实测偏差曲线是
起点 +22px、中点 0、终点 −43px，看起来就是"滑钮跟不上手指"。

改成按**滑钮可用区间**归一化：`(clientX - left - 11) / (width - 22)`，
与 CSS 的 travel 对齐。

**② 滑钮位移多加了半径**

CSS 里写 `translate: calc(11px + travel * t)`，
但滑钮本身 `left:0`、宽 22px，它的中心天然就在 +11px 处，
再加 11px 就整体偏右半个直径。实测偏差**恒定 11px**（正是半径），
改成 `translate: calc(travel * t)` 后归零。

**③ 每帧读布局（性能）**

拖动时 `fracAt()` 每次调 `getBoundingClientRect()`，
加上 `syncLabelsTo` 里的 `void label.offsetWidth`（强制重排），
实测 21 次 pointermove 触发 159 次布局读取（7.57 次/移动），
帧间隔 p95 到 33ms、54 帧里 19 帧掉帧。

修法：
- 轨道几何**按下时量一次**存进 `geo`，整个拖动过程复用（`ResizeObserver` 变化时作废）
- 去掉 `void label.offsetWidth`，改用 WAAPI（`element.animate`）重启动画
- 滑钮/填充的位移改用 `transform` / `translate`（合成层），不再用 `left` / `width`

**验证**：拖动全程与手指偏差 **0px**、回跳 **0 次**；
按下瞬间不再吸附跳动（原来跳 63px，现在 0px）。
## 踩坑 #16：滑钮跟不上手指（scale 与 transform 的叠加）

**现象**：拖动时滑钮总是"慢半拍"，越往两端偏差越大（实测线性到 23px）。

**根因**：滑钮同时用了两个属性：

```css
.dshp-sliderKnob{
  scale: 1;                              /* 独立属性 */
  transform: translateX(var(--dshp-x));  /* 位移 */
}
```

**独立的 `scale` 属性以元素中心为基准缩放，会把 `translateX` 的位移一起放大。**
拖动时 `--dshp-k:1.12`，于是 194px 的位移被放大成 217px —— 多走的正是偏差。

最小复现（位移 100px、元素宽 22）：

| 写法 | 元素中心 |
|---|---|
| `transform:translateX(100px); scale:1.12` | **123**（多 12px） |
| `transform:translateX(100px) scale(1.12)` | **111** ✓ |

**修法**：把缩放并进 `transform`，用变量控制倍数：

```css
.dshp-sliderKnob{ --dshp-k:1; transform:translateX(var(--dshp-x,0px)) scale(var(--dshp-k)); }
.dshp-sliderActive .dshp-sliderKnob{ --dshp-k:1.12; }
```

刻点的 `scale:1.25` 同理，也改成 `--dshp-dk` 变量 + `transform:scale()`。

**另一个坑**：量滑钮宽度必须用 `offsetWidth`，不能用 `getBoundingClientRect().width`——
拖动时它有 scale，后者会返回放大后的 24.6px，导致 travel 算错。

## 踩坑 #17：未松开时文字闪一下 / 不动

**现象**：滑到对应档位、还没松手时，顶部档位名闪一下；有时干脆一直不变。

**根因**：三个写入源在抢同一个标签：

1. `syncLabelsTo`（拖动逻辑）—— 跟着滑钮写正确的档位
2. `syncLabel`（healSlider 的桥）—— 也写正确档位
3. **`enhanceModelMenu`（scan 调用）** —— 它从**宿主状态**读档位，
   而拖动中宿主还是旧档位，于是每次都把标签重置回去

第 3 个是元凶：`scan` 会被 MutationObserver 反复触发，每触发一次就把标签压回旧值。
用拦截 `textContent` setter 抓调用栈才定位到。

**修法**：
- `enhanceModelMenu` 里判断滑杆是否处于 `dshp-sliderActive`（拖动中），是则跳过写标签
- `commit` 的守护定时器不再闭包捕获旧的 `i`，改读 `pickedIndex`（拖动会同步更新）
- 用户再次开始拖动时，守护定时器立刻停表

## 动效统一

用户要求"变化都要有动效，不要硬切"。补齐了：

| 元素 | 过渡 |
|---|---|
| 档位名 | `color/opacity 220ms` + WAAPI 轻微回弹（**从 opacity 0.55 开始，不是 0**） |
| 刻点 | `background-color/transform 280ms`（回弹曲线） |
| 行高亮 | `background-color 240ms` |
| 滑钮 | `transform 260ms`（弹簧曲线） |
| 填充 | `transform 260ms`（同上） |

**关键点**：文字动效不能从 `opacity:0` 开始——那样配合其它写入源就会"闪"。
改成 0.55 起步的轻微回弹，既看得出变化又不刺眼。

**还有一条**：`measure()` 被连续几帧调用时，**只在值真的变化时才写 CSS 变量**。
重复写同一个值会反复重启 CSS 过渡，滑钮要 600ms 以上才到位（实测从 600ms 降到 300ms）。

## 踩坑 #19：选完一档后 3 秒内再次滑动，按钮闪烁

「重开菜单顶住宿主默认档」靠一个 3 秒窗口（`pickedIndex` + `pickedUntil`）。
窗口没关就再次拖动时，三个写入源全在跟手指抢位置：

1. `pointermove` 跨档会把 `pickedIndex` 写成手指所在档（守护标签要用），
   而宿主 aria-checked 还在旧档 → 扫描轮一比"不符"就调 `applyPicked`，
   `paint` 把连续位置**吸附到最近刻度**，顺带把内部 `index` 改脏
   （松手时 target === index → 提交被跳过，宿主永远停在旧档 —— fx J 复现过）；
2. 守护表也在按上一档写 `--dshp-t`；
3. `measure()` 被 ResizeObserver 触发时按 `preview`（整数刻度）重写 `--dshp-x`，
   行程一变就吸附。

**修法**：① `pointerdown` 整扇关窗（`pickedIndex=null`、`pickedUntil=0`）并掐掉守护表；
② 扫描轮的 `applyPicked` 加 `isDragging` 护栏（防热更新前旧版滑杆）；
③ `measure()` 拖动中按连续位置（读 `--dshp-t`）重算 px，非拖动才用 preview。
原地松手（没提交）按当前档续窗，保住"重开顶住默认档"的原始语义。

踩坑 #20：手势"没提交就结束"的两条路径（pointercancel / lostpointercapture）

#19 关窗之后补上的一个同类漏洞：`pointerdown` 把 3 秒窗口整扇关掉了，
于是**任何没有提交就结束的手势**都必须重新续窗，否则下一轮扫描一看
`settled`（`Date.now() >= pickedUntil` 成立）就拿还没落地的宿主 `aria-checked`
回写位置 —— 真机上宿主往返要几百毫秒，滑杆先被拽回旧档、宿主再落地又被拽回来，
还是同一种来回弹。

覆盖到全部结束路径才干净：`pointerup` 跨档提交（`commit` 内续窗）、
`pointerup` 原地松手（`endDrag` else 分支 `renewPickedWindow()`）、
`pointercancel`（系统取消，以前只复位类名、忘了续窗 —— 这次补上，并顺带
`geo = null` 作废这次手势的测量）。后两者合并成一个
`endGestureWithoutCommit()`，并挂了 **`lostpointercapture`**：按下时我们
`setPointerCapture` 了，宿主 React 中途把我们摘下时浏览器只发这一个事件 ——
以前没接，`dragging` 和按压/抓握类名会永远留着（滑钮卡放大态、光标卡抓握、
滑杆签名重装被类名护栏挡住、扫描轮一直误判"用户正拖着"）。它开头有
`if (!dragging) return` 守卫：正常 pointerup 之后浏览器会补发一个迟到的
lostpointercapture，守卫让它空转、不重复续窗（fx J-4 测的就是这一段）。
各处统一走 `renewPickedWindow()`，窗口逻辑只有一份，不会再漏。

测试 `fx J-3`：拖到 Max 提交后立刻再按住 0.6 处并派发 `pointercancel`，
紧跟一轮 `enhanceMenu` 扫描，断言滑杆仍在 Max（`--dshp-t≈1`、`aria-valuenow=3`）
且宿主落地后位置一致。修复前实测 `tAfterCancel=0.333、valuenow=1`（被拽回旧档）。
`fx J-4` 走被抢走那条：拖起来后只派发 `lostpointercapture`，断言类名全部摘掉、
滑杆回当前档，并且**迟到的第二个同类事件空转**（位置与读数不再动一下）。

## 踩坑 #18：换模型复用同一菜单节点 —— 滑杆闭包留在旧档位集

宿主换模型时**不重建菜单 DOM**，React 只改行里的文字。我们那份"已接线"的滑杆于是
继续留着旧闭包：`labels` / `maxIndex` / 刻点个数全是上一个模型的。最坏的两种：

- 上一个模型有 Max、这一个顶档是 xHigh（行数一样）：`maxIndex` 仍指着最后一项，
  xHigh 跟着变紫 —— 正是「只有 Max 是紫色」要防的；
- 行数不同（有的模型只有 3 档）：刻点数、位置换算、End 键落点全错位。

**修法**：给每份滑杆记一个档位集合签名 `dataset.dshpSig`（行数 + 每行文字，`\u0000` 连接）。
扫描轮里签名不符且**用户没在拖/按**时拆掉重装，让 `installSlider` 重新读当前档位。
两个细节：

- 没记过签名的滑杆（热更新前旧版本装的）不拆，只补签名——实例身份要保住，
  交接与守护闭包挂在它身上（滑块测试「一好一坏：保留接好线的那条」就是守这条）。
- 测试用 `I-4` 块直接改写行文字再扫描一轮，验证重装后不残留紫色。

## 填充物的质感：材质层与 `scaleX` 的三次打架

参考实现 [qjcnmd/dsh-reasoning-slider](https://github.com/qjcnmd/dsh-reasoning-slider)
的填色是「实心色 + 1px inset 白高光 + 10 段紫渐变 + 一层流动颗粒（`.rsm-energy`）」。
把这套搬过来时，撞上本插件的一个既有决定：**填色的右端用 `scaleX` 缩出来**
（为了和滑钮同走合成器，见上面「填充跑到滑钮前面」那条）。

它的填色是改 `width`，所以图层里的 1px 始终是 1px。我们这条被横向拉过：

1. **inset 阴影会被拉粗** —— 实测 2px 高光在 `sx≈0.34` 时视觉上仍是 2px（纵向不受影响），
   但在**横向**的圆头上会被压成一道发虚的浅色光晕，看着不是干净的边。
2. **颗粒会被横向压扁** —— 同一组周期，窄填色里挤成一片、宽填色里散成满屏。
3. **反缩放后的层会溢出填色** —— 这一条最坑：`1/sx` 让布局宽 = 轨道宽/sx，
   宽档位下是"正好"，窄档位下能到轨道宽的 3 倍。

**修法**：边光（`.dshp-sliderBevel`）与颗粒（`.dshp-sliderMesh`）都吃
`transform: scaleX(1/sx)`，把像素厚度还原成恒定值；填色本体加 `overflow:hidden`，
把反缩放溢出的部分裁掉。两个坑记在这：

- `1/sx` 必须夹下限（`max(.02, sx)`）：`sx=0`（填色收到底）时 `1/0` 是无穷大，
  浏览器会把这个 transform 当无效值丢掉，边光反而整条消失。
- 反缩放系数由 JS 在 `writeFill()` 里算好写成**内联** `transform`（`writeBevel`），
  不在样式表里用 `calc(1 / var(--dshp-sx))`：整张样式表被撤掉（`slider:false` /
  `enabled:false`）时，这些空盒子要什么都不画，不能留下一条边光。

颗粒用 `background-position` 动画（参考同款）。这里是有意的例外：关键帧
`dshpFlow` 那种纯合成的约束只管 DOM 粒子，颗粒层是 20px 高的小条上重绘，
代价比再起一层 DOM 粒子小得多，而且位移与 `--dshp-fillW` 无关，拖动时不会跟着手指跳。

回归在 `test/fx.browser.test.mjs` 的 L 组：三个宽度下验反缩放系数 = `1/sx`、
材质层盖满填色且不越出轨道；Max 时验 10 段色阶都在（不是退化成一整块）。
**注意别用 `getBoundingClientRect()` 直接比材质层与填色的宽度** —— 它给的是
未被裁剪的布局盒，比填色宽得多，看起来像"漏出去了"，其实是 `overflow:hidden` 正常工作。

## 踩坑 #20：`box-shadow` 是整条替换，状态规则会静默吃掉立体感

滑钮的立体感靠一条 `box-shadow` 里的三段：`inset` 顶部高光 + 接触阴影 + 抬起阴影。
`box-shadow` **不叠加**，后写的规则整条换掉前一条 —— 于是：

- `.dshp-sliderMax .dshp-sliderKnob` 为了加紫晕整条重写了阴影，把内高光吃掉了；
- `.dshp-sliderPressed/.dshp-sliderActive` 同理。

结果是**滑到 Max 时滑钮从"有立体感的球"变成"一张纯白圆片"**。这种回归很难当场发现：
浅色主题下白圆片看着也说得过去，只有和别的状态对照才看得出。

**修法**：外部阴影抽成变量 `--dshp-knobShadow`，状态规则只改这个变量，
内高光由基础规则的 `box-shadow:inset …, var(--dshp-knobShadow)` 统一提供。
加一条"内高光永远存在"的回归（`test/fx.browser.test.mjs` M 组，三个状态各验一次）。

同一组里还留了两条当时的判断：

- **刻点不能加 `inset` 阴影**：刻点只有 5px，1px 内阴影会把中心留成 3px 的洞，
  3 倍放大下亮起的点是一枚**同心圆环**而不是实心点。对比度交给 `background`
  的两档颜色（`accent 38%` / `white 62%`），形状交给 `transform`。
- 写断言时别拿 `document.querySelector('.dshp-sliderDot')` 当"暗点"：
  它是第一个点，当前档在 Low 时它正好是**亮着**的（`dots.on === dots.off` 的
  假失败就是这么来的）。用 `:not(.dshp-sliderDotOn)` 选，并且要在推滑杆**之前**读 ——
  推到 Max 之后所有点都亮着。

## 踩坑 #21：深色主题下"凹槽"是画在空气里的

轨道的凹槽靠两道 `inset` 内阴影（上沿一道黑、下沿一道白）。两道都写死了强度：

```css
inset 0 1px 2px rgba(0,0,0,.07), inset 0 -1px 1px rgba(255,255,255,.08)
```

浅色主题里轨道是浅灰，7% 的黑压上去刚好；**深色主题里轨道本身已经是深灰**
（底色是 `label-primary 13%`，深色下 label-primary 是浅色 → 轨道是深灰），
7% 的黑在深灰上几乎是零差别 —— 深色下轨道就是一块平灰板，凹槽没画出来。

**修法**：宿主在 `:root` 上设 `color-scheme`（`dsh-client-ui-theme` 的
"Project a snapshot onto the document: set root color-scheme"），所以直接用
`light-dark()` 取两套强度：

```css
--dshp-grooveTop:rgba(0,0,0,.07);                                   /* 兜底 */
--dshp-grooveTop:light-dark(rgba(0,0,0,.07), rgba(0,0,0,.5));       /* 生效 */
--dshp-grooveBottom:rgba(255,255,255,.08);
--dshp-grooveBottom:light-dark(rgba(255,255,255,.08), rgba(255,255,255,.2));
```

每个变量写两遍是有意的：不认 `light-dark()` 的浏览器把第二行当无效声明丢掉，
第一行的浅色版本自动生效，不需要 `@supports`。

两条测试坑：

- **自定义属性上的 `light-dark()` 不会被求值**：读 `--dshp-grooveTop` 拿到的是
  原文 `light-dark(rgba(0,0,0,.07),rgba(0,0,0,.5))`。要验效果必须读**已解析**的
  `getComputedStyle(track).boxShadow`。
- 解析 `box-shadow` 时，Chrome 对带 alpha 的 `color-mix` 会序列化成
  `color(srgb r g b / a)` 而不是 `rgba()`，只按 `rgba?\(` 匹配会漏段
  （实测只取到 1 段，另两段是 `color(...)`）。按顶层逗号切段 + 两种形态都取 alpha。

回归在 `test/fx.browser.test.mjs` 的 N 组：切 `color-scheme` 两遍，验深色的凹槽
明显更深（>2 倍）且浅色仍克制（≤0.12）。

## 配置语义：`fx:false` 只关「动」，不关材质

填充材质里有两类东西，一直混在一起说，容易讲错：

| 类别 | 具体 | `fx:false` 时 |
| --- | --- | --- |
| 静态材质 | 边光 `.dshp-sliderBevel`、竖向光泽 `::after` | **保留** |
| 动效 | 流动颗粒 `.dshp-sliderMesh`、粒子 `.dshp-p`、绽放、Max 紫渐变 | 撤掉 |

CSS 侧的真相是：材质规则写在 `sliderCss`（跟着 `slider` 开关），动效规则写在
`fxCss`（跟着 `slider && fx`）。DOM 侧 `bevel` 无条件创建、`mesh` 只在
`fx !== false` 时创建 —— 两者是**独立**的，所以"关掉特效"不会把填色退回平色纸。

O 组把这四件事各验一条，避免以后再靠记忆描述这个开关。

## DSH 升级到 0.2.1-rc.2 后的契约核对

宿主把模型选单拆成了独立包 `@deepseek-ai/dsh-client-ui-model-selection`，
但要靠的几处都没变（2026-10 核对）：

- slot 仍是 `conversation.input.model`；
- 档位页仍是 `role="menuitemradio"` + `aria-checked`，行内仍是
  `optionCopy > modelName`（`hasModelSelectMarkup` 的判据成立）；
- `pane` 状态取值仍是 `"root" | "model" | "effort"`（`paneOf` 扫描
  `memoizedState` 找这三个字符串的做法仍有效）；
- 模型页容器 `role="group"`、档位页容器 `role="menu"`（`looksLikeModelList`
  靠 `closest('[role=group]')` 判列表页，成立）；
- 新增搜索框（`role="searchbox"`），判据里已经覆盖；
- `data-menu-material` 仍在（毛玻璃那半没受影响）；
- 触发器仍自带 `IconChevronDownOutlineRegular`（类名含 `chevron`），插件
  「隐藏宿主箭头、自绘伪元素」的规则仍匹配；`triggerIcon` 排除项仍有效。

真机验证做不了：桌面端 UI 走 Electron 自定义 scheme（`--standard-schemes=dsh-app`），
`http://127.0.0.1:<port>` 直接请求返回 401；内置浏览器 provider 也起不来
（没有可 spawn 的 Electron 二进制）。所以结论只能靠"读宿主源码核对契约 +
Playwright 夹具"两层，交付时要如实说明这一点。

## DSH 2026-11 构建：档位行被包进滚动容器（滑杆下面又冒出列表）

**现象**（用户截图）：等级页顶部灰框和滑杆都正常，滑杆下面却还挂着
Default / Low / High / Max 四行原生单选项。

**根因**：宿主把档位页的选项包了一层滚动容器：

```html
<div role="menu" data-menu-material="translucent">   <!-- MenuSurface 根 -->
  <div aria-hidden="true" class="_material_.."></div>
  <div class="groups scrollable">                    <!-- ← 2026-11 新增的一层 -->
    <button role="menuitemradio" aria-checked="false">Default</button>
    …
  </div>
</div>
```

插件隐藏选项行用的是直接子级选择器 `.dshp-levelPage > [role='menuitemradio']`，
而选项现在是**孙级**，一条也匹配不上 —— 隐藏失效。滑杆本身照常插在
`radios[0].parentNode`（也就是这层 `.groups`）里，所以"滑杆在、列表也在"。

**修法**：改成后代选择器 `.dshp-levelPage [role='menuitemradio']`。
模型列表页不带 `.dshp-levelPage`，放宽后不会误伤列表。

**回归**：`test/level-hide.browser.test.mjs`（新宿主结构隐藏 / 老结构兼容 /
列表页不受影响）。把选择器改回 `>` 时第一条立刻 FAIL（实测 `display:flex`）。

**生效方式**：客户端包由 `@deepseek-ai/dsh-client-hmr` 每 500ms stat 一次
`client.js` 的 mtime/ctime/size，变化即 `rebuilt()` → SSE `rebuilt` 帧 →
页面热替换该插件。改完文件不需要重启 Host，刷新窗口只是兜底。

**这次没做的验证**：仍然没有真机页面证据（401 问题同上）。结论来自
宿主源码 + Playwright 夹具，交付时如实说明。

## 等级页冒滚动条、滑杆能被上下拖着走

**现象**（用户截图）：模型行 + 滑杆右侧出现一条滚动条，整块内容可以上下滚。

**成因**：宿主把选项行放在一层可滚容器里
（`MenuSurface > div.groups.scrollable > button[role=menuitemradio]`），
滑杆插在同一层。这一层是 flex 列里的**可收缩项**（`flex-shrink:1` + `min-height:0`），
面板一旦比内容矮一点就会被压短，滚动条随即出现，滑杆跟着滚动。

真机不信"看起来没溢出"，所以在夹具里把面板压到 70px 复现，量到两件事：

| 措施 | 不做时 | 做了之后 |
| --- | --- | --- |
| `flex:none` | `clientHeight` 被压到 0，滑杆整条消失 | 保住 36px，滑杆完整 |
| `overflow:clip`（不是 hidden） | `hidden` 只是"用户滚不动"，`scrollTop` 仍可被程序改到 36，`getBoundingClientRect().top` 跟着位移 36px | 该层不再是滚动容器，`scrollTop` 恒为 0 |

再加 `scrollbar-width:none` 去掉 overlay 滚动条的占位。

**认层方式**：`:has(> .dshp-slider)`，不依赖宿主的哈希类名；不支持 `:has` 的浏览器
会把整条规则丢掉，退回原行为。只锁"装着滑杆的那一层"，模型列表页不受影响。

**回归**：`test/level-fixed.browser.test.mjs`（锁滚动 / 不被压扁 / 面板够高时完整可见 /
列表页仍可滚）。把 `overflow:clip` 改回 `overflow:hidden` 时"改 scrollTop 不动"那条立刻 FAIL。

## DSH 0.3.0-rc.1 契约变化与修复（真机验证）

宿主从 0.2.x 升到 0.3.0-rc.1，模型选单改了四处，插件对应修了四处。这一轮不是在
夹具里猜的：起了一个临时 web profile（`dsh --profile webtest`）挂上插件，用
ego-browser 在真实 0.3.0 页面上点开菜单、进列表、拖滑杆，逐步验证。

| 宿主变化 | 旧插件表现 | 修法 |
| --- | --- | --- |
| `pane` 从字符串改成对象 `{kind: root / model / effort}` | `paneOf` 恒为 null，导航读不到"到站"，**点模型行进不去列表**（用户反馈） | `paneOf` 同时认字符串和 `{kind}` |
| 模型列表外壳 `role="group"`（列表本身才是 `role="menu"`） | 扫描只拿到内层，外壳上的 `.dshp-levelPage`/灰框没人清 → 列表顶部残留蓝色「High」 | `scanOnce` 末尾按外壳兜底清理 |
| `OFF_HIDDEN_PROVIDERS`：DeepSeek 官方隐藏 "off" 档 | radio 比 `reasoning.efforts` 少一项，按序号减 offset 整体错位 → 拖到 Max 实际提交 Low，**档位不变** | `effortIdOf` 改为按**档位名**对齐 `efforts[].name`，序号只做兜底 |
| Esc/导航事件更容易被重渲染吃掉 | 点灰框后菜单原地不动 | 新增 `setPaneOf()`：直接 `hook.queue.dispatch({kind:'model'})`；失败才退回 Esc + 点行 |

**真机结果**（web profile + ego-browser）：

- 点触发器 → 档位页 + 滑杆（`aria-valuenow` 正确）；
- 点顶部模型行 → 模型列表（搜索框 + 29 个模型、可滚动、无残留「High」）；
- 列表里选 DeepSeek-V4-Pro → 菜单自动回到档位页，触发器标题变成 `DeepSeek-V4-Pro · High`；
- 拖滑杆到最右 → 触发器标题 `DeepSeek-V4-Pro · Max`，宿主 `aria-checked` 跟到 Max，菜单不关；
- 把 `client.js` 换回 b721082 再跑同一条流程：点模型行后菜单停在档位页不动 —— 复现用户报的问题。

**回归**：新增 `test/pane.browser.test.mjs`（pane 两代形态 + `setPaneOf` dispatch）、
`test/effort-id.browser.test.mjs`（隐藏 off 档后按名字对齐）。

## 0.3.0-rc.2 点击卡顿：量出来的归因与优化

用户反馈"点击的时候有点卡"。在真机 web profile 上量了一轮（PerformanceObserver longtask +
CDP CPU profile + 给 getBoundingClientRect 数调用）：

- 点一次触发器 → 档位页 ready：约 58–69ms，其中有 66ms 的 longtask；
  `getBoundingClientRect` 19 次、累计 ~40ms self time（强同步布局）；
  `querySelectorAll` 19 次，`focus` 3–4 次（~25ms）。
- 菜单开着什么都不干时：`watchTimer` 每 150ms 全量 scan 一次
  （`p === "effort" → need = true`），1 秒内 qsa 从 33 涨到 88。

| 热点 | 修法 |
| --- | --- |
| `visibleMenu()` 每次 `querySelectorAll('[role=menu]')` 再逐个量矩形 | `lastVisibleMenu` 缓存：命中只量一个节点（**必须校验仍是 role=menu**） |
| `relabelTrigger()` 每轮对全部 role=menu 做 gbcr | 改用 `visibleMenu()` |
| `scanOnce` 自己再查一遍 role=menu | 用 `visibleMenu()` 的单菜单结果 |
| `watchTimer` 档位页常驻 `need=true` → 每 150ms 全量 scan | 只在结构不完整（没滑杆/没灰框）才扫；模型列表的 hook 兜底保留 |
| `installSlider` 的 `settle(6)` 每帧 `measure()`（offsetWidth 强制布局） | 宽度与上一帧相同（有 ResizeObserver 兜底）就提前收工；删掉多余的 rAF(measure) |

**踩到的坑（已修）**：缓存命中只查 `isConnected` + 矩形时，0.3.0 从档位页切模型列表
会把同一个 MenuSurface 根的 role 从 menu 改成 group（列表本身才是里面的 role=menu）。
缓存于是永远返回 group 根 → 看不到内层列表 → `hookModelPicks` 挂不上 → 选完模型
回不到滑杆页（真机复现，`hooked 50→0`）。给缓存命中加
`cached.getAttribute("role") === "menu"` 后恢复。

**实测（同环境）**：trigger→level 58→33ms；qsa 19→10；菜单开着 1 秒空闲的 qsa 88→10
（不再常驻扫描）；1 秒 idle 无 longtask。

## 流畅度 + 功耗：把常驻唤醒和重复布局继续压掉

上一轮（17c1065）把每次点击的重复布局读砍掉一半后，这一轮盯的是"平时也在耗"的部分：

| 常驻开销 | 改法 |
| --- | --- |
| `visibleMenu()` 每次缓存命中都要一次 `getBoundingClientRect`（一流程 40+ 次） | 10ms 内同帧结果复用（`lastVisibleMenuAt`），一帧最多量一次 |
| `watchTimer` 在菜单开着时永远每 150ms 醒一次 | 连续 4 个 tick 无事可做（need=false）就 `stopWatch()`；下次 DOM 变动 scanBurst 会再 startWatch |
| `sliderGuardTimer` 每次换档后 40ms×2.5s（60 次）空转 | 宿主 `aria-checked` 追到所选档后连验 2 拍即停表（`sliderGuardSettled`） |
| 主 MutationObserver 武装后永远挂在 body 上：聊天流式输出每秒几十次 DOM 变动，每条都过 `mutationTouchesMenu` | 菜单关闭后 `sleepMo()`（disconnect）；任何 pointerdown/keydown 的 `wakeMo()` 立即重挂 |

**修掉一个自己踩的坑**：观察器睡眠的第一次实现会在首次 pointerdown 的 rAF 扫描里就睡下去
（那次扫描跑在 click 之前、菜单还没长出来）→ 第一次点击菜单不会自动进滑杆页。
加 `moHadMenu`（见过菜单之后才允许睡）堵住。
另外 `setPaneOf("model"/"effort")` 成功后补 `nudgeMenu()`：哪怕观察器刚睡下去，60ms 的补扫
也会把模型项钩子 / 滑杆装回来，不再靠 watchTimer 碰巧还活着。

**验证**：真机流（点触发器→档位页→模型行→列表→换模型→回档位页→拖滑杆）全部正常；
在列表页停留 1.5s（watch 已停）后再选模型也正常。仍要跑：glass / level-hide / level-fixed /
pane / effort-id / freeze / slider / fx 全绿。

## 「进模型列表时闪一下旧的模型选择器」：blur → close() → pane 被打回 ROOT

用户录屏（30fps，111 帧）逐帧看：点模型行后，第 48–56 帧（≈0.3s）显示的是宿主原生的
「模型 / 推理等级 / 智能体团队协作」两行页（不是我们的滑杆页、也不是列表）——
就是用户说的「旧的模型选择器样式」。

真机 trace（MutationObserver + 5ms 采样，给 openModelList 各分支打日志）抓到：

```
openModelList entry → OM.body pane=root → setPane model ok → OM.body pane=null
→ OM !live branch → trigger.click() → enhance auto-advance click row1
→ OM.body pane=effort → setPane model ok → OM.body pane=model
```

`pane` 在 openModelList 第一帧就已经是 `root` —— 根因是 **blur**：
`openModelList` 开头的 `clearOurNodes(menu)` 把 `.dshp-slider`（此刻 document.activeElement）
remove 掉 → 焦点掉到 body → 宿主 React 的 onBlur 看到 `relatedTarget === null` →
`close()`（`setOpen(false)` + `setPane(ROOT_PANE)`）。于是后续 `trigger.click()` 的
`show()` 从 `ROOT_PANE` 起（还有 `enhanceModelMenu` 的 auto-advance 把 root 点成 effort），
中间那几帧原生两行页就露出来了（veilMenu 只 veil 了当时那个节点，React 又换了新节点）。

**修法**：`clearOurNodes` 在删节点前，若焦点在它要删的子树里，先把焦点挪到 menu 自身
（临时 `tabindex="-1"`，仍在 menuRef 里）→ onBlur 的 `menuRef.current.contains(relatedTarget)`
为真 → 直接 return，不 close。

**验证**：修后同一 trace 变成 `level page → 108ms 后 group SEARCH`（无 root 中间态）；
整条链路（开菜单→滑杆页→点模型行→列表→换模型→回滑杆页→拖滑杆）仍通；
新增 `test/focus-keep.browser.test.mjs`（断言 clearOurNodes 后 activeElement 仍是 menu）。

## 0.3.0-rc.4：「偶尔露出原生档位列表」—— React 重渲染抹掉了导航遮挡的 class

用户截图：`Deepseek-V4.1-Flash · Off` 时偶尔出现宿主的原生档位列表（Off / Minimal /
Medium / Xhigh / Max，带勾；没有滑杆、没有灰框）。

复现（webtest rc.4 + 每帧 rAF 采样，stress 脚本）：pick 模型之后的两帧里
`[data-model-menu]` 的 className 是 `_4xPJAW_surface _9r0rkG_menu`（无 dshp-levelPage、
无 dshp-navBusy）、opacity 1、5 个 menuitemradio 全部可见 → 原生档位列表。

原因：`afterModelPicked` 里 `setPaneOf(live, "effort")` 之前虽然 `veilMenu(live)` 给
menu 加了 `dshp-navBusy`，但 React 从两行页切到档位页时会用自己的 className prop
（`menu settingsMenu` → `menu`）**整串覆写 class 属性**，把我们的 class 抹掉 →
遮挡失效 → 要等下一次 scanBurst（≈ 60ms 的 nudge）才装好滑杆，中间就露出原生列表。

修法：`veilMenu` 除了加 class 再 `setAttribute("data-dshp-veil","1")`；CSS 增
`[data-dshp-veil]{opacity:0!important;pointer-events:none}`（React 不碰它没声明过的
属性，抹不掉）；`unveilMenu` 摘属性；`isModelSurface` 也把该属性当作"导航中"（不放残影）。

**验证**：同一条 stress —— 修前 BAD frames 2 帧；修后 0 帧。多模型来回切（3 档↔5 档）
仍无 BAD。新增 `test/veil-attr.browser.test.mjs`；全部旧测试仍绿。

## 0.4.1 适配（2026-12）

当前运行版本 `0.4.1-alpha.1`，`package.json` 声明 `engines.dsh: ^0.4.1-alpha.1`。

### 触发器契约：`triggerCaption` 与嵌套 label

- 宿主的档位元素从 `triggerEffort` 改名为 `triggerCaption`；title 在 Team 模式下变成
  `模型 · 档位 · Team`，不能再按“最后一段”猜档位。`splitTriggerTitle` 改为优先用 caption
  文本定位 title 中的档位段，模型名不再被 Team 后缀污染。
- `triggerLabel` 里面是宿主渲染的嵌套 span（带 `data-provider-id` / `data-model-id`），
  插件不再写它的 `textContent`（否则会拆掉 React 子树）。滑杆页给按钮打
  `data-dshp-mode="effort"`，CSS 藏起宿主 label/caption 并显示 `.dshp-selectEffort`
  「选择强度」节点；离开滑杆页只摘属性和节点。

### Team 开关（滑杆页右上角）

- 0.4.1 的根菜单新增 `conversation.input.model.options`，当前由 agent-team 插件贡献
  「智能体团队协作」行，点进去才是 Switch；旧插件自动推进到档位页会把这一行藏掉。
- 现在在滑杆页右上角直接画 `.dshp-teamSwitch`：
  - `ctx.inject(["sessions","remote","remote:agentTeams"], ...)` 拿服务；
  - 通过 `sessions.binding(sessionId).session.projections.faceOf("agentTeam")` 读状态；
  - 调用 `remote.agentTeams.setEnabled(sessionId, enabled)` 切换，并尽量同步
    `configForms.get("agent-team").set("defaultEnabled", enabled)`；
  - 没有 agent-team 服务或当前是子代理会话时不渲染开关；模型选择锁定/提交中时禁用。
- 关闭时读取 `modelSelection.lastUsed`：已使用过的会话先弹确认（文案走宿主 `agent-team` 词典）；
  取消不调用 remote，确认后才切换。remote 失败/默认值保存失败会回滚并提示。
- 切换中不要 `disabled=true`：禁用一个持有焦点的按钮会把焦点丢到 body，宿主 `onBlur`
  会立刻关菜单。改用 `aria-busy` + click 守卫，并在扫描时只把"掉出菜单或仍在隐藏 radio"
  的焦点挪回滑杆，不抢 Team 开关的焦点。
- `remote:agentTeams` 可能比页面晚就绪：桥接就绪后若菜单已经开着，会补跑一次
  `enhanceModelMenu` 把开关装上去。

### Esc：一次关闭的两段式（0.4.1 时序）

旧版在真实 Esc 后同时给焦点元素和菜单派发两个合成 Esc；0.4.1 里 React 还没提交
root 状态，第二次仍按旧 pane 处理，结果只退回 root 不关闭。另外，焦点落在插件自己
插入的非 React 节点（滑杆 / Team 开关 / 灰框）时，宿主的 React `onKeyDown` 收不到
真实 Esc。现在 `armEscClose` 按 `paneOf(menu)` 分阶段：仍在 effort/model 时每隔
90ms 最多补两次回退 Esc；到 root 后再只派发一次关闭 Esc，必要时 90ms 后补一次。

### 测试

- 旧夹具的 `triggerEffort` 更新为 `triggerCaption`，label 换成嵌套 span；
- 新增 `test/compat.browser.test.mjs` 覆盖：Team 后缀解析、宿主 label 保留、
  Team 开关状态/服务调用/锁定/子代理隐藏/清理、Esc 在非 React 焦点下关闭；
- `slider.browser.test.mjs` 的飞行交接等待从固定 30 帧改为至少 700ms，
  避免 120/144Hz 屏幕上 30 帧不足 300ms 导致的假失败。

## 紧凑悬浮卡片（2026-12）

按参考图把模型选择器收紧成一张 310×110、16px 圆角的悬浮卡片：

- `.dshp-levelPage` 固定 `width:min(310px,calc(100vw - 24px))`、`height:110px`、无内边距；
  头部 66px（顶部 12px 留白 + 18px 强度标题 + 4px 间距 + 20px 模型行 + 8px 底部空隙），
  底部 42px（8px + 22px 轨道 + 12px）；总高恰好 110px，展开/收起不会跳动。
- 强度标题用 18px/600，左右各留 68px 内边距，右上角 Team 开关不会挤压居中文字。
- Team 开关收成 30×16 轨道、12px 滑钮，位置 `top:10px;right:12px`，与 22px 高标题对齐。
- 收起态是 30px 高的浅灰胶囊，保留宿主渲染的模型名 + 档位 + 常驻箭头；不再把文案改成「选择强度」，
  所以移除了旧的 `data-dshp-mode` / `.dshp-selectEffort` 覆盖方案，只保留清理函数处理热更新残留。
- 触发器胶囊固定 `width:200px`（`max-width:100%` 仅用于极窄容器），长模型名在胶囊内省略显示、不改变控件长度；卡片内模型行也会 ellipsis。
- 滑杆轨道 22px，未选区用 `label-primary 10%` 的浅灰；圆点未选灰色、已选白色；
  Max 档仍由 fx 段叠加蓝紫渐变与紫晕，未改动原有拖动/吸附/提交逻辑。
- 浅色阴影用 `light-dark()` 提供冷暖两套，细边框取 `label-primary 10%`；强制配色媒体查询下仍交还系统配色。

真机验证：310×110（300px 视口时 276×110、无横向溢出），浅/深色 token 均正常；
长模型名 6 档时圆点动态生成 6 个；拖动、点击轨道、键盘换档、Team 键盘开关与 Esc 均通过。