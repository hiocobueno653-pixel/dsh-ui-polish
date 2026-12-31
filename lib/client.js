/** dsh-ui-polish 浏览器半（手写 __ModuleLoader__ 工厂，无构建链，无 JSX）。
 *
 *  一句话：**宿主漏画的地方，补一层材质**。不改结构、不碰数据、不接管任何席位。
 *
 *  ## 这一版修的是什么
 *
 *  弹层菜单（权限选择、模型选择、工作区选择、右键菜单…）看起来是"透明的"，
 *  背后的工作区名和输入框文字直接透上来。查下来不是配色问题，是**材质没画出来**：
 *
 *  宿主 ui-primitives 的 MenuSurface 结构是
 *      <div role="menu" data-menu-material="translucent" class="_surface_.. _list_..">
 *        <div aria-hidden="true" class="_material_.."></div>   ← 材质层
 *        <div class="_viewport_.." role="presentation">…</div>
 *      </div>
 *  材质层的规则本身是对的：
 *      background: rgba(248,249,250,.58); backdrop-filter: blur(40px) saturate(1.5); z-index:-1
 *  但**父层 `_surface_` 上有 `isolation: isolate`**。isolation 会把这一层变成
 *  "backdrop root"，于是子层的 backdrop-filter 只能采到自己组内——组内除了透明什么都没有，
 *  模糊就失效了；只剩 58% 的淡色，看起来就是透明菜单。
 *  （宿主的源码注释写着这套 backing 是给 macOS"让 Chromium 能模糊透明窗口"用的，
 *    但 Windows/Linux 上并没有那层 backing，于是问题直接暴露。）
 *
 *  ## 修法
 *
 *  把材质画在**浮层自己**身上：它挂在 body 下，backdrop 能正常采到页面，
 *  模糊立刻生效；再把那个失效的子材质层关掉，免得叠两次。
 *  底色取宿主自己的主题变量（`--dsw-alias-bg-layer-1`），所以浅色/深色自动跟随。
 *
 *  只认 `data-menu-material="translucent"` 这一个契约属性——宿主哪天真修好了，
 *  这份样式可以直接删，不需要动别的。
 */
window.__ModuleLoader__.load({
	id: "dsh-ui-polish",
	factory: function () {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		var NS = "ui-polish";
		var ROOT_CLASS = "dshp-css";

		var DEFAULTS = { enabled: true, glass: true, tintAlpha: 0.76, blurPx: 40, slider: true, fx: true };

		/* ==================================================================
		 *  推理等级滑杆
		 *
		 *  宿主把推理等级做成「模型选单 → 推理等级 → 4 个 menuitemradio」两级菜单，
		 *  选一次要点两下。这里在**等级页**上叠一条滑杆：
		 *    · 拖动 = 只改视觉（高亮将要生效的那一行），松手才提交；
		 *      因为宿主的 radio 一被点就关菜单，不能边拖边点。
		 *    · 提交 = click 对应的那个 radio —— 状态仍然由宿主管理，
		 *      我们只是换了个更好按的输入方式，不碰它的数据。
		 *    · 等级名字**从 DOM 里读**（不写死 Off/Low/High/Max），换语言/换模型都对。
		 *  键盘：滑杆可聚焦，←/→ 直接选中相邻档（等价于点那一行）。
		 * ================================================================== */
		var RADIO_SELECTOR = "[role='menuitemradio']";
		var SLIDER_CLASS = "dshp-slider";
		var MODEL_ROW_CLASS = "dshp-modelRow";
		var LEVEL_LABEL_CLASS = "dshp-levelLabel";
		var HEAD_CLASS = "dshp-head";
		var SELECT_EFFORT_CLASS = "dshp-selectEffort";
		var TEAM_SWITCH_CLASS = "dshp-teamSwitch";

		/**
		 * 把触发器 title 拆成「模型名 + 档位名」。
		 *
		 * ⚠️ 模型名自己就可能带「·」（真机：`hy3 · WorkBuddy`），
		 * 所以**不能**按第一个「·」切 —— 那样模型名会被截成 `hy3`，
		 * 档位名会被读成 `WorkBuddy`，正反两边都错（用户反馈「名称没变/不对」）。
		 * 判据：档位名优先取触发器上的 triggerCaption（旧版叫 triggerEffort）文字；
		 * 0.4.1 的 Team 模式会在 title 末尾再加一段「· Team」，所以不能盲取最后一段。
		 * 读不到 caption 文字时只在没有 caption 元素时退回最后一段档位词；
		 * 都不满足时整串就是模型名，档位读不到（返回 null，交给调用方保留原文案）。
		 */
		function triggerTextOf(el) {
			return String((el && el.textContent) || "").replace(/\s+/g, " ").trim();
		}
		function triggerCaptionEl(btn) {
			return btn && btn.querySelector
				? btn.querySelector("[class*='triggerCaption'],[class*='triggerEffort']")
				: null;
		}
		function splitTriggerTitle() {
			var out = { model: "", effort: null };
			if (typeof document === "undefined") return out;
			var btn = document.querySelector("[data-slot='conversation.input.model'] button");
			if (!btn) return out;
			var title = String(btn.getAttribute("title") || "").trim();
			if (!title) return out;
			var parts = title.split("·").map(function (s) { return s.trim(); }).filter(Boolean);
			if (parts.length >= 2) {
				var capEl = triggerCaptionEl(btn);
				var effNow = triggerTextOf(capEl);
				var idx = -1;
				if (effNow) {
					/* Team 模式 title 形如「模型 · 档位 · Team」：从右往左找
					   与 caption 完全一致的段，前面的都是模型名（模型名里自带的「·」也保留）。 */
					for (var ti = parts.length - 1; ti >= 1; ti--) {
						if (parts[ti] === effNow) { idx = ti; break; }
					}
				} else if (!capEl && LEVEL_WORDS.test(parts[parts.length - 1])) {
					/* 没有 caption 元素的旧宿主才能拿最后一段当档位词兜底；
					   当前宿主对没有推理档位的模型不渲染 caption，强行按词表猜会误伤模型名。 */
					idx = parts.length - 1;
				}
				if (idx > 0) {
					out.effort = parts[idx];
					out.model = parts.slice(0, idx).join(" · ");
					return out;
				}
			}
			out.model = title;
			return out;
		}
		/** 触发器中宿主自己渲染的模型标签（0.4.1 的嵌套 span，插件不再改写它）。 */
		function renderedModelName(btn) {
			if (!btn) return "";
			var lab = btn.querySelector("[class*='triggerLabel']");
			if (!lab) return "";
			var badged = lab.querySelector("[class*='badgedNameText']");
			return triggerTextOf(badged || lab);
		}
		/** 模型名：优先读宿主标签，读不到时从 title 解析（0.4.1 可能带 Team 后缀）。 */
		function modelName() {
			var got = splitTriggerTitle();
			if (got.model) return got.model;
			if (typeof document === "undefined") return "";
			var btn = document.querySelector("[data-slot='conversation.input.model'] button");
			if (!btn) return "";
			var rendered = renderedModelName(btn);
			if (rendered) return rendered;
			var aria = String(btn.getAttribute("aria-label") || "");
			var m = /当前\s*([^，,]+)/.exec(aria);
			return m ? m[1].trim() : "";
		}
		/* 每个菜单当前停在"推理等级页"还是"模型页"。两者都可能是 menuitemradio 列表，
		   所以必须按**来源**判断，不能按"有几个单选"判断。 */
		/* ⚠️ 必须是 WeakMap：菜单节点每次打开都会被宿主换掉，用 Map 会
		   把每一个用过的节点都攒在内存里（一次会话开几百次菜单就留着几百个
		   DOM 节点）。这里只 get/set，不遍历，WeakMap 语义完全够用。 */
		var reasoningPage = new WeakMap();
		/* 每次打开只自动进一次等级页：否则用户按 Esc 退回来会被立刻再推进去，
		   永远看不到上一层（模型列表就进不去了）。菜单每次打开都是新节点，
		   所以用 WeakSet 记录即可，不必手动清理。 */
		/* 推理档位名。模型列表页同样是 menuitemradio, 靠这个区分,
		   绝不把滑杆装到模型列表上。 */
		/* 档位名（关/低/中/高/最大 …）。
		   ⚠️ 一定要包含 default：当前宿主的第一档就叫「Default」
		   （真机截图：Default / Low / High / Max）。以前漏了它，
		   looksLikeLevelPage 认不出这是档位页 → 滑杆永远装不上，
		   菜单退回宿主原生列表（用户截图确认）。
		   这里宁可多列几个：认错大不了少装一次滑杆，认不出则功能整个失效。
		   ⚠️ 带 x 前缀的组合档（xHigh / xMedium）和 ultra 也必须收进来：
		   真机上有一批模型的档位就是 Off/Low/High/xHigh —— 漏了 xHigh，
		   走兜底判据（读不到宿主 pane）时 allLevelWords 整页判不过，
		   滑杆干脆不装，退化成宿主原生列表（实测确认）。
		   中文侧同理：极高 / 超高 是这批模型的常见译名。 */
		var LEVEL_WORDS = /^(off|default|standard|auto|auto.?adjust|adaptive|low|medium|balanced|high|max|maximum|minimal|none|x.?(?:high|medium|minimal|low)|ultra|关闭|默认|标准|自动|低|中|高|最大|极高|超高|关)$/i;
		function looksLikeLevelPage(radios) {
			for (var i = 0; i < radios.length; i++) {
				if (LEVEL_WORDS.test(labelOf(radios[i]))) return true;
			}
			return false;
		}
		/**
		 * 整页 radio **全部**是档位名才算档位页（严格版）。
		 *
		 * ⚠️ 宽松版「有一个像就算」会把模型列表误判成档位页 ——
		 * 真机目录里就有个模型名叫 auto，正好在档位词表里；
		 * 一旦判错，滑杆会装到列表上，导航还会在两个界面之间来回跳。
		 * 只在读不到宿主 pane 的兜底路径上用这个严格版。
		 */
		function allLevelWords(radios) {
			if (!radios || radios.length < 2) return false;
			for (var i = 0; i < radios.length; i++) {
				if (!LEVEL_WORDS.test(labelOf(radios[i]))) return false;
			}
			return true;
		}

		/** 直接子级里的 [role='menuitem']（不含子菜单/克隆进来的行要另判）。 */
		function menuRows(menu) {
			var out = [];
			for (var i = 0; i < menu.children.length; i++) {
				var c = menu.children[i];
				if (c.getAttribute && c.getAttribute("role") === "menuitem") out.push(c);
			}
			return out;
		}

		/**
		 * 「正在导航中」的锁：打开模型列表 / 回到滑杆页的过程中，
		 * 增强器不要把菜单又自动推进到别处。
		 *
		 * ⚠️ 为什么必须带超时：
		 * 这个 class 以前只被加、几乎不被清，宿主复用菜单节点时标记会永久残留，
		 * 自动推进从此永久失效 —— 表现就是「从模型列表退出后再打开，进的是原生两行页
		 * 而不是滑杆页」（真机确认）。但反过来，enhanceModelMenu 每轮扫描都无条件清它，
		 * 又会让抑制完全不生效 —— 菜单刚从档位页退回两行页就被立刻推回档位页，
		 * 用户看到的就是"闪一下"（真机确认）。
		 * 两个问题叠在一起，说明这个标记必须是**带时间窗的锁**：写入时记时间戳，
		 * 读取时发现过期就顺手解锁。这样导航期间抑制有效，导航结束后自动恢复。
		 */
		var ADVANCING_LOCK_MS = 1500;
		function markAdvancing(menu) {
			if (!menu) return;
			menu.classList.add("dshp-advancing");
			menu.dataset.dshpAdvancingAt = String(Date.now());
		}
		function clearAdvancing(menu) {
			if (!menu) return;
			menu.classList.remove("dshp-advancing");
			try { delete menu.dataset.dshpAdvancingAt; } catch (err) { /* 忽略 */ }
		}
		/** 导航锁是否仍然有效；过期就当场解锁（自愈，不依赖谁来清）。 */
		function advancingLocked(menu) {
			if (!menu || !menu.classList.contains("dshp-advancing")) return false;
			var at = parseInt(menu.dataset.dshpAdvancingAt || "0", 10);
			if (!at || (Date.now() - at) > ADVANCING_LOCK_MS) {
				clearAdvancing(menu);
				return false;
			}
			return true;
		}

		/* ==============================================================
		 *  导航遮挡（消闪）
		 *
		 *  进出模型列表要经过宿主的「两行页」中转：
		 *      档位页 --Esc--> 两行页 --点第一行--> 模型列表
		 *  这一两帧里，用户会看到两行页，而且**我们插的灰框/滑杆还挂在菜单上**
		 *  （React 不认识它们，重渲染时不会替我们收），看上去就是"闪一下"。
		 *
		 *  做法：导航一开始就把菜单整层 `opacity:0`（不改变布局、不影响焦点，
		 *  所以宿主不会判定"焦点离开"而关掉菜单），落地到模型列表或滑杆页再揭开。
		 *  opacity 而不是 display/visibility：后两者会让焦点掉到 body，
		 *  宿主立刻关菜单（真机踩过）。另有 700ms 兜底，任何异常路径都不会
		 *  留下一个看不见的菜单。
		 * ============================================================== */
		/* ==============================================================
		 *  用户按 Esc → 一次就关菜单
		 *
		 *  宿主的 Escape 是**两级**的（源码 onRootKeyDown）：
		 *      档位页/列表页 --Esc--> 两行页 --再按 Esc--> 关闭
		 *  而我们的自动推进会抢在中间：刚退回两行页，立刻又被推回档位页 ——
		 *  于是 Esc 永远关不掉菜单（真机验证：连按两次都不关）。
		 *
		 *  这里统一接管真正的 Esc（合成的带 __dshpSynthetic 标记，不参与）：
		 *    ① 临时压住**这个**菜单的自动推进，让它停在两行页；
		 *    ② 稍后补一次 Esc，把它真正关掉。
		 *  只对模型选单生效（靠 fiber 认），免得误伤宿主别的菜单。
		 * ============================================================== */
		var escCloseMenu = null;   /* 刚按 Esc 时开着的那个菜单 */
		var escCloseUntil = 0;     /* 压住自动推进的截止时间 */
		function makeEscEvent() {
			var esc = new KeyboardEvent("keydown", {
				key: "Escape", code: "Escape", keyCode: 27, which: 27,
				bubbles: true, cancelable: true, composed: true,
			});
			try { esc.__dshpSynthetic = true; } catch (err) { /* 忽略 */ }
			return esc;
		}
		/**
		 * 导航用的 Esc：**必须派在菜单子树里的元素上**。
		 *
		 * 宿主的按键处理是 React 合成事件（挂在 portal 容器上），原生事件从
		 * `document` / `body` 派发根本不经过它 —— 真机表现就是"发了 Esc 菜单纹丝不动"。
		 * 0.3.0 起菜单里可聚焦的行是 display:none 的，焦点会掉到 body，
		 * 所以这里逐个兜底：菜单本体 → 仍在菜单里的焦点元素 → 第一个档位行。
		 */
		function sendNavEsc(menu) {
			if (!menu || !menu.dispatchEvent) return;
			/* 只发**一次**：连发两次的话，第二次可能落在已经退回的两行页上，
			   宿主会把它当成"关闭菜单"（Escape 在 root 页就是关闭）。 */
			var target = menu.querySelector(RADIO_SELECTOR) || menu;
			try { target.dispatchEvent(makeEscEvent()); } catch (err) { /* 忽略 */ }
		}
		/* 每个菜单实例发过几次导航 Esc：0.3.0 里第一次可能被动画/重渲染吃掉，
		   允许隔 280ms 补发，最多 3 次（再多就会把菜单整个关掉）。 */
		var navEscCounts = new WeakMap();
		var navEscAt = 0;
		function armEscClose() {
			var raw = visibleMenu();
			if (!raw || !findModelSelectFiber(raw)) return;
			/* 列表页拿到的是里面的列表（role=menu，外壳是 group），其余页面拿到的就是外壳。
			   压制与补发都对着同一个跨页面复用的外壳做。 */
			var menu = (raw.closest && raw.closest("[role='group']")) || raw;
			escCloseMenu = menu;
			escCloseUntil = Date.now() + 1200;
			/* 0.4.1 实测两处坑：
			   ① 真实 Esc 先让宿主从 effort/model 退回 root；旧版同时派发两个合成 Esc，
			      React 还没提交 root，第二个仍按旧 pane 处理，结果只退回 root 不关闭。
			   ② 焦点在我们插入的非 React 节点（滑杆 / Team 开关 / 顶部灰框）上时，
			      宿主收不到真实 Esc（React 没有对应 fiber），需要我们先补一次回退。
			   所以按 pane 状态走：还没到 root → 间隔补发回退 Esc；到了 root → 只发一次关闭 Esc。 */
			var ticks = 0;
			var backTries = 0;
			var lastBackAt = 0;
			var sentClose = 0;
			function tick() {
				if (escCloseMenu !== menu) return;
				if (Date.now() > escCloseUntil) { escCloseMenu = null; return; }
				if (!menu.isConnected) { escCloseMenu = null; return; }
				var pane = paneOf(menu);
				if (pane === "effort" || pane === "model") {
					var now = Date.now();
					if (backTries < 2 && now - lastBackAt > 90) {
						backTries++; lastBackAt = now;
						try { menu.dispatchEvent(makeEscEvent()); } catch (err) { /* 忽略 */ }
					}
					if (++ticks < 44) setTimeout(tick, 25);
					else escCloseMenu = null;
					return;
				}
				/* root 页的 role=menu 就是同一块外壳；换页那一两帧可能暂时量不到，等它稳定。 */
				var live = visibleMenu();
				if (!live || live !== menu) {
					if (++ticks < 44) setTimeout(tick, 25);
					else escCloseMenu = null;
					return;
				}
				if (sentClose > 0) return;
				/* 必须派在 React 子树内（菜单在 portal 里），从 document 派发收不到。 */
				sentClose++;
				try { menu.dispatchEvent(makeEscEvent()); } catch (err) { /* 忽略 */ }
				setTimeout(function () {
					if (escCloseMenu !== menu) return;
					if (menu.isConnected && visibleMenu() === menu && Date.now() < escCloseUntil) {
						/* 偶尔被 React 的重渲染吃掉一次：root 页再补一次即可。 */
						try { menu.dispatchEvent(makeEscEvent()); } catch (err) { /* 忽略 */ }
					}
					/* 留给重渲染一点时间；真正关闭后 menu 会脱离文档，清理逻辑也会把指针清掉。 */
					setTimeout(function () { if (escCloseMenu === menu) escCloseMenu = null; }, 160);
				}, 90);
			}
			setTimeout(tick, 25);
		}
		/** 挂一次全局的 Esc 监听（幂等）。 */
		function installEscBridge() {
			if (typeof document === "undefined") return;
			/* 同 installPointerBridge：换掉上一份，保证压制逻辑来自**当前**实例。 */
			var prevEsc = document.__dshpEscHandler;
			if (prevEsc && typeof document.removeEventListener === "function") {
				try { document.removeEventListener("keydown", prevEsc, false); } catch (err) { /* 忽略 */ }
			}
			document.__dshpEscHandler = function (ev) {
				if (ev.key !== "Escape" || ev.__dshpSynthetic) return;
				armEscClose();
			};
			document.addEventListener("keydown", document.__dshpEscHandler, false);
		}

		/** 摘掉 pointer / Esc 两条 document 桥接（整层停用与 off() 用）。 */
		function removeBridges() {
			if (typeof document === "undefined") return;
			try {
				var b = document.__dshpBridgeHandler;
				if (b) {
					document.removeEventListener("pointerdown", b, false);
					document.removeEventListener("pointermove", b, false);
					document.__dshpBridgeHandler = null;
				}
				var e = document.__dshpEscHandler;
				if (e) {
					document.removeEventListener("keydown", e, false);
					document.__dshpEscHandler = null;
				}
			} catch (err) { /* 忽略 */ }
		}

		var veiledMenu = null;
		var veilTimer = null;
		function veilMenu(menu) {
			if (!menu || !menu.classList) return;
			if (veiledMenu && veiledMenu !== menu) unveilMenu();
			veiledMenu = menu;
			try { menu.classList.add("dshp-navBusy"); } catch (err) { /* 忽略 */ }
			/* ⚠️ React 重渲染会用 className 属性整串覆写主机的 class（例如两行页→档位页时
			   className 由 `menu settingsMenu` 变成 `menu`）—— dshp-navBusy 随之被抹掉，
			   遮挡失效，宿主的原生档位列表就露出来（用户截图：Off / Minimal / Medium /
			   Xhigh / Max，无滑杆）。React 不会碰它自己没声明过的属性，所以另挂一个
			   data-dshp-veil，CSS 用属性选择器遮挡，React 抹不掉。 */
			try { menu.setAttribute("data-dshp-veil", "1"); } catch (err) { /* 忽略 */ }
			if (veilTimer) clearTimeout(veilTimer);
			veilTimer = setTimeout(function () { unveilMenu(); }, 700);
		}
		function unveilMenu() {
			if (veilTimer) { clearTimeout(veilTimer); veilTimer = null; }
			if (veiledMenu) {
				try { veiledMenu.classList.remove("dshp-navBusy"); } catch (err) { /* 忽略 */ }
				try { veiledMenu.removeAttribute("data-dshp-veil"); } catch (err) { /* 忽略 */ }
				/* 揭开时重播一次入场淡入：自动进档位页的那几帧，入场动画是在
				   opacity:0 的遮罩下"空跑"完的 —— 不重播的话，用户揭开看到的
				   是硬切满不透明，正好丢掉用户要的淡入。摘类、强制重排、挂回，
				   animation 从头再来。 */
				try {
					var surf = (veiledMenu.closest && veiledMenu.closest("[data-menu-material]")) || veiledMenu;
					if (surf.classList.contains("dshp-menuIn")) {
						surf.classList.remove("dshp-menuIn");
						void surf.offsetWidth;
						surf.classList.add("dshp-menuIn");
					}
				} catch (err) { /* 忽略 */ }
				veiledMenu = null;
			}
		}
		/* ---------- 弹窗淡入淡出 ----------
		   入场由 CSS animation 负责（见 glassCss 的 dshpMenuIn）。
		   出场必须走「残影」：宿主是 React 直接卸载菜单节点，节点一离开文档，
		   CSS 过渡就没有载体 —— 动画还没跑元素先没了。所以在观察器看到
		   [role='menu'] 被移除的瞬间，克隆一份钉回原位置，让它把淡出跑完。
		   ⚠️ 残影会剥掉 role 与 id（见 spawnGhost），扫描找不到它；但克隆出来
		   的内部节点仍带着我们的滑杆/模型行 class，所以孤儿清理一律按
		   .dshp-ghost 跳过，免得把动画素材当残留拆了。 */
		var ghostEl = null;
		function spawnGhost(node) {
			if (!node || !node.cloneNode || typeof document === "undefined" || !document.body) return null;
			try {
				if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
			} catch (err) { /* 忽略 */ }
			var r = node.__dshpRect;
			if (!r || r.width <= 0 || r.height <= 0) return null;   /* 没量到过：不放残影 */
			if (ghostEl && ghostEl.parentNode) { try { ghostEl.remove(); } catch (err) { /* 忽略 */ } }
			var g = node.cloneNode(true);
			g.classList.add("dshp-ghost");
			/* 入场类必须摘掉：残影重新挂进文档时，dshp-menuIn 会重播淡入，
			   和 dshpMenuOut 撞在同 160ms 上（现在靠 CSS 后定义覆盖侥幸没事，
			   但别把正确性押在规则顺序上）。 */
			g.classList.remove("dshp-menuIn");
			/* 子树里也可能藏着 dshp-menuIn（认领发生在内层时），一起摘。 */
			var ins = g.querySelectorAll(".dshp-menuIn");
			for (var ii = 0; ii < ins.length; ii++) ins[ii].classList.remove("dshp-menuIn");
			g.setAttribute("aria-hidden", "true");
			/* ⚠️ 残影必须"去角色化"：它只是张会淡出的截图。留着 role=menu /
			   role=group（模型列表页的外壳就是 group），扫描与可见判断就会把
			   影子当成真菜单：滑杆朝影子装、导航朝影子走（ghost 存活 180ms，
			   足够骗过一轮 rAF 补扫）。data-menu-material 要留着 —— 毛玻璃
			   材质认的是这个属性，淡出期间背景质感才不断。 */
			g.removeAttribute("role");
			var roleless = g.querySelectorAll("[role='menu'],[role='group']");
			for (var ri = 0; ri < roleless.length; ri++) roleless[ri].removeAttribute("role");
			/* id 必须剥掉：同一瞬间文档里不能有两个 #xxx-menu（宿主用 id 关联 aria-controls）。 */
			g.removeAttribute("id");
			var withId = g.querySelectorAll("[id]");
			for (var i = 0; i < withId.length; i++) withId[i].removeAttribute("id");
			/* 宿主用内联 left/top 定位，克隆自带；按最后一次可见矩形再兜正一次。 */
			g.style.position = "fixed";
			g.style.left = r.left + "px";
			g.style.top = r.top + "px";
			/* 层级用内联钉死：CSS 里的 1099 要压过宿主菜单规则（1100）得靠
			   样式表顺序，别把正确性押在注入顺序上。内联永远赢，且仍低于
			   真菜单 —— 用户关完立刻重开时，影子不会盖住新菜单。 */
			g.style.zIndex = "1099";
			document.body.appendChild(g);
			ghostEl = g;
			setTimeout(function () {
				if (g.parentNode) { try { g.remove(); } catch (err) { /* 忽略 */ } }
				if (ghostEl === g) ghostEl = null;
			}, 180);
			return g;
		}
		/** 这批变动里有没有"某个我们见过的菜单被整个摘掉"（= 关闭）。 */
		function ghostClosedMenus(records) {
			for (var i = 0; i < records.length; i++) {
				var rn = records[i].removedNodes;
				if (!rn) continue;
				for (var j = 0; j < rn.length; j++) {
					var n = rn[j];
					if (!n || n.nodeType !== 1 || !n.classList) continue;
					if (n.classList.contains("dshp-ghost")) continue;
					/* 认 data-menu-material（MenuSurface 根节点的契约属性）：档位页/
					   两行页它是 role=menu，模型列表页它是 role=group，只认 role=menu
					   会漏掉列表页的关闭。
					   ⚠️ 两种形态都要兜住：宿主直接摘根节点，或者摘掉包着根的那层
					   portal 容器 —— 后者 rec.removedNodes 里没有根，得往里找一层。
					   ⚠️ 只发给模型菜单这一扇门（dshpModelMenu 标记由 enhanceModelMenu
					   按 aria-controls 认领）：权限菜单、右键菜单的关闭动效不归我们管，
					   给它们放残影等于替宿主改行为，超出本插件范围。 */
					var surf = null;
					if (isModelSurface(n)) surf = n;
					else if (n.querySelector) {
						var inner = n.querySelectorAll("[data-menu-material]");
						for (var q = 0; q < inner.length; q++) {
							if (isModelSurface(inner[q])) { surf = inner[q]; break; }
						}
					}
					if (surf) { spawnGhost(surf); return; }   /* 一次关闭只留一份 */
				}
			}
		}
		/** 这块 MenuSurface 是不是"我们给模型菜单放过淡入的那扇门"且量到过位置。 */
		function isModelSurface(n) {
			/* 遮罩期间（导航换页那几帧，真菜单被压成 opacity:0）整扇门关掉时，
			   不要放残影：残影的淡出从 opacity:1 起步，会把用户本来不该看到的
			   中间页"淡出来"——正是要消掉的那次闪。
			   ⚠️ 类可能打在本节点，也可能打在内层 [role=menu]（模型列表页的门
			   根是 group、被遮罩的是内层）——removedNodes 在回调那一刻仍带原 class，
			   所以往树里查一层能够到。 */
			if (n.classList && n.classList.contains("dshp-navBusy")) return false;
			try { if (n.querySelector && n.querySelector(".dshp-navBusy")) return false; } catch (err) { /* 忽略 */ }
			/* 属性版遮罩同样算「导航中」——React 重渲染可能已把 class 抹掉。 */
			try { if (n.hasAttribute && n.hasAttribute("data-dshp-veil")) return false; } catch (err) { /* 忽略 */ }
			try { if (n.querySelector && n.querySelector("[data-dshp-veil]")) return false; } catch (err) { /* 忽略 */ }
			return !!(n && n.dataset && n.dataset.dshpModelMenu === "1" &&
				n.hasAttribute && n.hasAttribute("data-menu-material") && n.__dshpRect);
		}
		/** 把我们插进菜单的节点立刻收干净（不等下一轮扫描）。 */
		function clearOurNodes(menu) {
			if (!menu || !menu.querySelectorAll) return;
			/* ⚠️ 焦点通常在我们 focus 的滑杆上。直接 remove 掉它 → 焦点掉到 body →
			   宿主的 onBlur 看到 relatedTarget === null → close()（setOpen(false) +
			   setPane(ROOT_PANE)）→ 下一次 show() 又从原生两行根页（模型 / 推理等级 /
			   智能体团队协作）开始 → 用户视频里那 ~0.3s「旧的模型选择器样式」闪回。
			   先把焦点挪到 menu 自身（tabindex -1，仍在 menuRef 里）→ onBlur 的
			   menuRef.contains(relatedTarget) 为真 → 直接 return，不会 close。 */
			try {
				var act = document.activeElement;
				if (act && act !== menu && menu.contains(act)) {
					if (!menu.hasAttribute("tabindex")) menu.setAttribute("tabindex", "-1");
					menu.focus({ preventScroll: true });
				}
			} catch (err) { /* 忽略 */ }
			var nodes = menu.querySelectorAll(
				"." + HEAD_CLASS + ",." + SLIDER_CLASS + ",." + LEVEL_LABEL_CLASS + ",." + MODEL_ROW_CLASS + ",." + TEAM_SWITCH_CLASS
			);
			for (var i = 0; i < nodes.length; i++) {
				try { nodes[i].remove(); } catch (err) { /* 忽略 */ }
			}
			try { menu.classList.remove("dshp-levelPage"); } catch (err) { /* 忽略 */ }
		}

		/**
		 * 导航循环的全局互斥锁 —— 卡死的主要来源。
		 *
		 * ⚠️ 为什么需要：openModelList 和 afterModelPicked 都是 rAF 循环
		 * （分别最多 240 / 300 帧，约 4s / 5s）。以前它们各自独立跑，而菜单节点的
		 * pointerdown 会同时触发 openModelList，模型项的点击又会调 afterModelPicked，
		 * 两个循环还能被各自的「菜单消失 → 重开触发器」分支**互相唤醒**。
		 * 一旦两个循环同时在跑，每帧都要走 hostPane()（找 React fiber +
		 * 遍历 hook 链，成本不低），主线程被占满 → 界面看起来就是"卡死"。
		 *
		 * 现在：同一时刻只允许一个导航循环。新请求到来时，
		 * 如果旧的还在跑就直接顶掉它（新的意图优先），保证任何时刻只有一条循环。
		 */
		var navLoopToken = 0;
		/** 开一个新导航循环，返回 token；旧循环的 token 会失效并自行退出。 */
		function beginNavLoop(maxFrames) {
			var token = ++navLoopToken;
			var tries = 0;
			return {
				token: token,
				/* 每 tick 返回 true = 继续，false = 退出循环 */
				tick: function (fn) {
					/* 被更新的循环顶掉了：本轮直接退出，不再做任何 DOM 操作。 */
					if (token !== navLoopToken) return false;
					if (++tries > maxFrames) return false;
					return fn() !== false;
				},
				done: function (cleanup) {
					/* 只有当前这个循环才有权收尾，避免旧循环把新循环的锁解掉。 */
					if (token !== navLoopToken) return;
					if (cleanup) cleanup();
				}
			};
		}

		/**
		 * 档位名守护表的句柄（模块级）。
		 *
		 * ⚠️ 为什么要提到模块级：这个表的闭包捕获了某个滑杆实例的 root/labels。
		 * 宿主重建菜单时会**再装一次滑杆**，如果句柄留在 installSlider 的局部作用域里，
		 * 新实例看不见旧实例的表 —— 于是每重建一次菜单就多留一个 2.5s / 40ms 的定时器，
		 * 它们各自在做 querySelector + 样式写。连续换几次档，页面上就挂着好几个，
		 * 主线程被占满，用户看到的就是"有时候会卡死"。
		 *
		 * 现在句柄全局唯一：新滑杆装上时先把上一个停掉，任何时刻最多一个表在跑。
		 */
		var sliderGuardTimer = null;
		var sliderGuardSettled = 0;
		function stopSliderGuard() {
			if (sliderGuardTimer) { clearInterval(sliderGuardTimer); sliderGuardTimer = null; }
			sliderGuardSettled = 0;
		}

		/**
		 * 滑杆的 ResizeObserver 句柄（模块级，全局唯一）。
		 *
		 * ⚠️ 带观察目标的 ResizeObserver 会被**文档强引用**，不 disconnect 就永远
		 * 拽着回调闭包（measure → track/root/radios/menu…），连已脱离文档的菜单
		 * 节点一起留住。以前它造出来连引用都不存，宿主每重建一次滑杆就泄漏一份
		 * ——和触发器观察器是同一类病，而且这条更频繁。
		 */
		var sliderRo = null;
		function stopSliderRo() {
			if (sliderRo) { try { sliderRo.disconnect(); } catch (err) { /* 忽略 */ } sliderRo = null; }
		}

		/**
		 * 「本轮扫描是我们自己造成的」标记 —— 卡死的根治点。
		 *
		 * ⚠️ 自触发循环的完整链条（用户反馈"还是会卡"）：
		 *   主 MutationObserver 监听 body 整棵子树 → 回调里判断"变动是否碰到菜单"
		 *   → 碰���就调 scanBurst() → scan() → enhanceModelMenu()。
		 *   而 enhanceModelMenu 每轮都会写 DOM：insertBefore(head)、appendChild(row)、
		 *   slider.focus({preventScroll:true})、classList.add('dshp-levelPage')……
		 *   这些全都发生在**菜单内部**，于是又满足 mutationTouchesMenu 的条件 →
		 *   再次 scanBurst → 再次 enhanceModelMenu → 再次写 DOM……
		 *   扫描自己喂自己，永远停不下来，界面就卡死了。
		 *
		 * 修法：扫描期间置位 selfScanning，让这一轮自己引发的变动被忽略；
		 * 扫描结束后再放行外部真正的变动。
		 */
		var selfScanning = false;

		/**
		 * 这批 DOM 变动里有没有"菜单出现了或消失了"，值得跑一轮 scan。
		 *
		 * 认三种情况（少一种就会漏）：
		 *   ① 菜单**新增**（刚打开）；
		 *   ② 菜单**内部**被替换 —— 宿主在档位页 / 模型列表页之间切换时
		 *      复用同一个菜单节点，只换里面的内容，addedNodes 里全是列表项、
		 *      没有 [role='menu']，只判断 ① 会漏；
		 *   ③ 菜单**被移除**（收起）—— 浮层节点被整个摘掉，这条记录里
		 *      addedNodes 为空、target 也不在任何菜单内部。
		 *      漏掉它 = 收起后触发器覆盖层没人清理 / 幽灵淡出没人收尾。
		 */
		function mutationTouchesMenu(rec) {
			var list = [rec.addedNodes, rec.removedNodes];
			for (var li = 0; li < list.length; li++) {
				var nodes = list[li];
				if (!nodes) continue;
				for (var i = 0; i < nodes.length; i++) {
					var n = nodes[i];
					if (!n || n.nodeType !== 1) continue;
					if ((n.matches && n.matches("[role='menu']")) ||
						(n.querySelector && n.querySelector("[role='menu']"))) return true;
				}
			}
			var tgt = rec.target;
			if (tgt && tgt.nodeType === 1 && tgt.closest && tgt.closest("[role='menu']")) return true;
			return false;
		}

		/**
		 * 造滑杆下面那一行：显示**当前模型名**（点它进模型列表）。
		 * 用户明确纠正过：这里保持模型名，不要改成别的文案。
		 */
		function buildModelRow(menu) {
			var name = modelName();
			if (!name) return null;
			var row = document.createElement("div");
			row.className = MODEL_ROW_CLASS;
			row.setAttribute("role", "presentation");
			var text = document.createElement("span");
			text.className = "dshp-modelName";
			text.textContent = name;
			var chev = document.createElement("span");
			chev.className = "dshp-modelChevron";
			chev.setAttribute("aria-hidden", "true");
			chev.textContent = "›";
			row.appendChild(text);
			row.appendChild(chev);
			return row;
		}

		/**
		 * 在模型列表里选了某个模型之后：
		 *   · 新模型**有**推理档位 → 重开菜单并推进到档位页（滑杆）
		 *   · 新模型**没有**推理档位 → 停在两行页，让用户再进列表
		 *
		 * 宿主"选中即关菜单"，所以要先点开触发器，再按 pane 一步步走到目标页。
		 */
		function afterModelPicked() {
			/* ⚠️ 换了模型，之前那次拖动留下的"优先显示"就不该再算数：
			   pickedUntil 有 3 秒窗口，期间滑杆会优先显示 pickedIndex —— 换模型后
			   那可能是旧模型的档位（档位数还不一样），滑杆会短暂显示错的档。
			   这里直接清掉，让滑杆以新模型的真实档位为准。 */
			pickedUntil = 0;
			pickedIndex = null;
			pickedModel = null;
			/* 重开触发器的重试表：宿主"选中即关"，但关菜单要等**异步**的
			   select() 返回（settleSelection → closeAfterSelection），
			   等待期间菜单还开着。所以这里不能只试一次：次数与间隔都设上限，
			   既扛得住慢往返，又不会把触发器点成开关来回来。 */
			var openTries = 0;
			var lastOpenTryAt = 0;
			/* 每个菜单实例只试一次"直接切 pane 到档位页"。 */
			var effortPaneSentForMenu = null;
			/* 与 openModelList 共用同一个导航锁：同一时刻只有一个循环在跑，
			   两个循环互相唤醒是"卡死"的另一个来源。
			   上限 900 帧 ≈ 15s：换模型要等宿主往返，比 5s 宽松得多。 */
			var nav = beginNavLoop(900);
			function step() {
				if (!nav.tick(body)) return;
				requestAnimationFrame(step);
			}
			function body() {
				var pane = hostPane();
				if (pane === "effort") return false;        /* 到了档位页，收工 */
				var live = visibleMenu();
				if (!live) {
					/* 菜单被宿主关掉了（选中即关）。要不要重新点开？
					   ⚠️ 只有新模型**有推理档位**，回流滑杆页才有意义（用户要的"自然过渡"）；
					   没有档位的模型，宿主关掉菜单本身就是终态 —— 再点开只会把模型列表
					   又弹一遍，白折腾一圈（用户反馈）。判据从常驻的触发器 fiber 读：
					   触发器与菜单由同一个 ModelSelect 渲染，菜单关了它还在。
					   读不到（null）时保持原行为（重开），宁可多一次流转也不误判退出。 */
					var trigger = document.querySelector("[data-slot='conversation.input.model'] button");
					var effs = trigger ? effortChoicesOf(trigger) : null;
					if (effs && effs.length === 0) return false;   /* 无档位 → 直接退出，不再弹列表 */
					/* 有档位：点触发器重新打开，新菜单会走自动推进回到滑杆页。 */
					var nowAt = Date.now();
					if (openTries < 4 && nowAt - lastOpenTryAt > 400) {
						openTries++; lastOpenTryAt = nowAt;
						if (trigger) { try { trigger.click(); } catch (err) { /* 忽略 */ } }
						/* 同 openModelList：新菜单同步出现，立刻遮住，别露一帧两行页。 */
						var fresh = visibleMenu();
						if (fresh) { veilMenu(fresh); clearOurNodes(fresh); }
					}
					return true;
				}

				/* 新模型没有推理档位：直接打开模型列表，跳过空的档位页（用户要求）。
				   有档位：点第二行进滑杆页。 */
				/* 0.3.0-rc 的模型列表外壳是 role="group"，pane 读不到时也要认得出来：
				   还在列表页就继续轮询等"选中即关"，别去点第一行（那会把列表再打一遍）。 */
				if (looksLikeModelList(live)) {
					markAdvancing(live);
					return true;
				}
				/* ⭐ 首选：直接把 pane 切回档位页。0.3.0 里"重开菜单→点第二行"
				   受选中即关、异步往返影响，容易卡在列表页；dispatch 最干脆。 */
				if (effortPaneSentForMenu !== live && (pane === "root" || pane === null)) {
					var effs0 = effortChoicesOf(live);
					effortPaneSentForMenu = live;
					if (effs0 && effs0.length) {
						veilMenu(live);
						markAdvancing(live);
						if (setPaneOf(live, "effort")) {
							/* 兜底：观察器刚睡下（model 选完那一刻可能正好 sleepMo）时，
							   靠 nudge 的 60ms 补扫把滑杆装回来，别等 watchTimer。 */
							if (typeof nudgeMenu === "function") nudgeMenu();
							return true;
						}
					}
				}
				var rows = menuRows(live);
				var onRoot = pane === "root" ||
					(pane === null && rows.length >= 2 && !live.querySelector(RADIO_SELECTOR));
				if (onRoot) {
					/* 消闪：从模型列表回流时同样要经过原生两行页。 */
					veilMenu(live);
					var effs = effortChoicesOf(live);
					markAdvancing(live);
					if (rows.length === 1) {
						/* ⚠️ 只有一行 = 这个模型没有推理档位（宿主根本没画那一格）。
						   直接进模型列表 —— 以前这里要等 1.5s 的导航锁过期后
						   才靠扫描补上，用户看到的是"菜单在两行页上卡一下"。 */
						rows[0].click();
						if (typeof nudgeMenu === "function") nudgeMenu();
					} else if (rows.length >= 2) {
						if (effs && effs.length === 0) {
							rows[0].click();              /* 没有档位 → 直接进模型列表 */
						} else {
							reasoningPage.set(live, true);
							rows[1].click();              /* 有档位 → 进滑杆页 */
						}
						if (typeof nudgeMenu === "function") nudgeMenu();
					}
					/* 一次点击就定了去向，不再继续轮询。 */
					return false;
				}
				if (pane === "model") {
					/* 还在模型列表：等宿主关菜单那一瞬，
					   上面「重开触发器」那一支会接手推进。 */
					markAdvancing(live);
					/* ⚠️ 必须**继续轮询**，不能 return false 退出：
					   宿主是「点中模型才关菜单」，而我们是挂在 pointerdown 上的，
					   这一帧菜单必然还开着（真机现象：选完模型就停在列表页，
					   永远等不到关菜单那一瞬，也就回不到滑杆页）。
					   继续轮询才能在下一次看到 live === null 时走「重开触发器」。 */
					return true;
				}
				/* pane 读不到时按 DOM 结构兜底（拿不到 fiber 的场景）。 */
				var radiosP = radiosOf(live);
				if (radiosP.length >= 2 && looksLikeLevelPage(radiosP)) return false;
				return true;
			}
			step();
		}

		/**
		 * 清理旧版「选择强度」覆盖层。
		 *
		 * 现在收起态按参考图保留宿主自己的「模型名 + 档位 + 箭头」胶囊，
		 * 不再把文案改成「选择强度」。这里只负责把热更新前遗留的 data-dshp-mode /
		 * .dshp-selectEffort 节点摘干净，避免旧样式残留。
		 */
		function relabelTrigger() {
			try {
				var btn = document.querySelector("[data-slot='conversation.input.model'] button");
				if (!btn) return;
				if (btn.hasAttribute("data-dshp-mode")) btn.removeAttribute("data-dshp-mode");
				var tag = btn.querySelector(":scope > ." + SELECT_EFFORT_CLASS);
				if (tag && tag.parentNode) tag.parentNode.removeChild(tag);
			} catch (err) { /* 忽略 */ }
		}

		/* ==================================================================
		 *  Team 开关（0.4.1 模型菜单新增的 conversation.input.model.options）
		 *
		 *  宿主把「智能体团队协作」放在根菜单第三行，点进去才是一个 Switch。
		 *  这里直接按在滑杆页右上角：状态从宿主 Session 投影读，切换走宿主
		 *  remote.agentTeams.setEnabled，并同步更新新会话默认值。
		 *  关闭时若会话已有使用记录（modelSelection.lastUsed !== null），
		 *  与宿主 TeamModePane 一样先弹出确认；取消不会调用 remote。
		 *  agent-team 插件不在、或当前是子代理会话时，开关不出现。
		 * ================================================================== */
		var teamBridge = null;
		var teamConfirm = null;
		function installTeamBridge(ctx) {
			if (!ctx || typeof ctx.inject !== "function") return;
			try {
				ctx.inject(["sessions", "remote", "remote:agentTeams", "locale"], function (scope) {
					try {
						scope.effect(function () {
							function projectionsOf(sessionId) {
								try {
									if (!sessionId || !scope.sessions) return null;
									if (typeof scope.sessions.subagentAddress === "function" && scope.sessions.subagentAddress(sessionId)) return null;
									var list = scope.sessions.list && scope.sessions.list.getSnapshot ? scope.sessions.list.getSnapshot() : null;
									var entry = list && list.byId ? list.byId[sessionId] : null;
									if (entry && entry.origin === "subagent") return null;
									var binding = scope.sessions.binding(sessionId);
									if (!binding || !binding.session || !binding.session.projections) return null;
									return binding.session.projections;
								} catch (err) { return null; }
							}
							function saveDefault(enabled) {
								try {
									var forms = typeof scope.get === "function" ? scope.get("configForms") : null;
									var form = forms && typeof forms.get === "function" ? forms.get("agent-team") : null;
									if (!form || typeof form.set !== "function") return Promise.resolve(false);
									try {
										return Promise.resolve(form.set("defaultEnabled", enabled)).then(function (saved) { return saved === false; }, function () { return true; });
									} catch (err) { return Promise.resolve(true); }
								} catch (err) { return Promise.resolve(false); }
							}
							var mine = {
								read: function (sessionId) {
									try {
										var projections = projectionsOf(sessionId);
										if (!projections) return null;
										var face = projections.faceOf("agentTeam");
										var mode = face && face.getSnapshot ? face.getSnapshot() : undefined;
										return mode && typeof mode.enabled === "boolean" ? mode : null;
									} catch (err) { return null; }
								},
								readSelection: function (sessionId) {
									try {
										var projections = projectionsOf(sessionId);
										if (!projections) return null;
										var face = projections.faceOf("modelSelection");
										var selection = face && face.getSnapshot ? face.getSnapshot() : undefined;
										return selection && typeof selection === "object" ? selection : null;
									} catch (err) { return null; }
								},
								text: function (key, fallback) {
									try {
										var locale = scope.locale || (typeof scope.get === "function" ? scope.get("locale") : null);
										if (locale && typeof locale.bind === "function") {
											var tr = locale.bind("agent-team");
											var value = tr(key);
											if (value && value !== key) return String(value);
										}
									} catch (err) { /* 忽略 */ }
									return fallback;
								},
								setEnabled: function (sessionId, enabled) {
									return Promise.resolve(scope.remote.agentTeams.setEnabled(sessionId, enabled)).then(function (res) {
										if (res && res.ok === false) {
											var e = res.error || {};
											throw new Error(e.message || e.code || "agentTeams.setEnabled failed");
										}
										return saveDefault(enabled).then(function (warning) { return { warning: warning }; });
									});
								}
							};
							teamBridge = mine;
							/* remote:agentTeams 可能比页面晚几百毫秒就绪；若菜单已经开着，立刻补装开关。 */
							try {
								var openMenu = visibleMenu();
								if (openMenu) enhanceModelMenu(openMenu);
							} catch (err) { /* 忽略 */ }
							return function () { closeTeamConfirm(false); if (teamBridge === mine) teamBridge = null; };
						});
					} catch (err) { /* 忽略 */ }
				});
			} catch (err) { /* 忽略 */ }
		}

		function teamText(key, fallback) {
			return teamBridge && typeof teamBridge.text === "function" ? teamBridge.text(key, fallback) : fallback;
		}

		function showTeamToast(text) {
			try {
				var old = document.querySelector(".dshp-teamToast");
				if (old && old.parentNode) old.parentNode.removeChild(old);
				var toast = document.createElement("div");
				toast.className = "dshp-teamToast";
				toast.setAttribute("role", "alert");
				toast.textContent = String(text || "");
				document.body.appendChild(toast);
				setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 3600);
			} catch (err) { /* 忽略 */ }
		}

		function closeTeamConfirm(restoreFocus) {
			if (!teamConfirm) return;
			var record = teamConfirm;
			teamConfirm = null;
			try { if (record.onKey) document.removeEventListener("keydown", record.onKey, true); } catch (err) { /* 忽略 */ }
			try { if (record.el && record.el.parentNode) record.el.parentNode.removeChild(record.el); } catch (err) { /* 忽略 */ }
			if (restoreFocus) {
				var focusTarget = record.prev && record.prev.isConnected ? record.prev : document.querySelector("[data-slot='conversation.input.model'] button");
				if (focusTarget) { try { focusTarget.focus({ preventScroll: true }); } catch (err) { /* 忽略 */ } }
			}
		}

		function openTeamConfirm(menu, btn, sessionId) {
			closeTeamConfirm(false);
			if (typeof document === "undefined" || !document.body) return;
			var titleText = teamText("disable.title", "确认关闭智能体团队协作？");
			var descText = teamText("disable.description", "对话过程中关闭智能体团队协作，将停止共享任务工具和团队协调指令。");
			var warnText = teamText("disable.warning", "关闭后可能影响缓存复用、增加后续 token 用量与开销，并影响当前任务的协作效果。");
			var cancelText = teamText("disable.cancel", "取消");
			var confirmText = teamText("disable.confirm", "确认关闭");
			var closeText = teamText("disable.close", "关闭");
			var overlay = document.createElement("div");
			overlay.className = "dshp-confirmOverlay";
			overlay.setAttribute("role", "presentation");
			var dialog = document.createElement("div");
			dialog.className = "dshp-confirmDialog";
			dialog.setAttribute("role", "dialog");
			dialog.setAttribute("aria-modal", "true");
			dialog.setAttribute("aria-labelledby", "dshp-team-confirm-title");
			var title = document.createElement("h2");
			title.className = "dshp-confirmTitle";
			title.id = "dshp-team-confirm-title";
			var icon = document.createElement("span");
			icon.className = "dshp-confirmIcon";
			icon.setAttribute("aria-hidden", "true");
			icon.textContent = "⚠";
			title.appendChild(icon);
			title.appendChild(document.createTextNode(titleText));
			var desc = document.createElement("p");
			desc.className = "dshp-confirmBody";
			desc.textContent = descText;
			var warn = document.createElement("p");
			warn.className = "dshp-confirmBody dshp-confirmWarn";
			warn.textContent = warnText;
			var error = document.createElement("p");
			error.className = "dshp-confirmError";
			error.setAttribute("role", "alert");
			error.hidden = true;
			var actions = document.createElement("div");
			actions.className = "dshp-confirmActions";
			var cancelBtn = document.createElement("button");
			cancelBtn.type = "button";
			cancelBtn.className = "dshp-confirmBtn dshp-confirmCancel";
			cancelBtn.textContent = cancelText;
			var okBtn = document.createElement("button");
			okBtn.type = "button";
			okBtn.className = "dshp-confirmBtn dshp-confirmOk";
			okBtn.textContent = confirmText;
			var closeBtn = document.createElement("button");
			closeBtn.type = "button";
			closeBtn.className = "dshp-confirmClose";
			closeBtn.setAttribute("aria-label", closeText);
			closeBtn.setAttribute("title", closeText);
			closeBtn.textContent = "×";
			actions.appendChild(cancelBtn);
			actions.appendChild(okBtn);
			dialog.appendChild(closeBtn);
			dialog.appendChild(title);
			dialog.appendChild(desc);
			dialog.appendChild(warn);
			dialog.appendChild(error);
			dialog.appendChild(actions);
			overlay.appendChild(dialog);
			document.body.appendChild(overlay);
			cancelBtn.focus({ preventScroll: true });

			function cancel() { closeTeamConfirm(true); }
			function onKey(ev) {
				if (ev.key === "Escape") {
					ev.preventDefault(); ev.stopPropagation();
					cancel();
					return;
				}
				if (ev.key === "Tab") {
					var order = [closeBtn, cancelBtn, okBtn].filter(function (b) { return !b.disabled; });
					if (!order.length) return;
					var idx = order.indexOf(document.activeElement);
					var next = ev.shiftKey ? (idx <= 0 ? order.length - 1 : idx - 1) : (idx === order.length - 1 || idx < 0 ? 0 : idx + 1);
					ev.preventDefault();
					order[next].focus();
				}
			}
			overlay.addEventListener("mousedown", function (ev) { if (ev.target === overlay) cancel(); });
			closeBtn.addEventListener("click", cancel);
			cancelBtn.addEventListener("click", cancel);
			okBtn.addEventListener("click", function () {
				if (okBtn.disabled) return;
				closeBtn.disabled = true; cancelBtn.disabled = true; okBtn.disabled = true;
				dialog.setAttribute("aria-busy", "true");
				error.hidden = true;
				function fail(err) {
					dialog.removeAttribute("aria-busy");
					closeBtn.disabled = false; cancelBtn.disabled = false; okBtn.disabled = false;
					error.textContent = teamText("mode.failed", "无法确认智能体团队协作设置已保存，请重试：{message}").replace("{message}", (err && err.message) || String(err));
					error.hidden = false;
				}
				try {
					Promise.resolve(teamBridge.setEnabled(sessionId, false)).then(function (res) {
						closeTeamConfirm(false);
						if (btn && btn.isConnected) settleTeamButton(btn, menu, sessionId, false);
						if (res && res.warning) showTeamToast(teamText("mode.defaultFailed", "本次会话已切换，无法确认新会话的默认值是否已保存"));
					}, fail);
				} catch (err) { fail(err); }
			});
			document.addEventListener("keydown", onKey, true);
			teamConfirm = { el: overlay, onKey: onKey, prev: btn };
		}

		/** 读 ModelSelect 的 sessionId / locked / t，并拿到当前会话的 Team 投影。 */
		function teamInfoForMenu(menu) {
			if (!teamBridge) return null;
			try {
				var f = findModelSelectFiber(menu);
				if (!f || !f.memoizedProps) return null;
				var props = f.memoizedProps;
				var sessionId = props.sessionId;
				if (!sessionId) return null;
				var state = teamBridge.read(sessionId);
				if (!state) return null;
				var selection = teamBridge.readSelection(sessionId);
				var label = "Team";
				try { if (typeof props.t === "function") { var text = props.t("trigger.team"); if (text) label = String(text); } } catch (err) { /* 忽略 */ }
				var busy = false;
				try {
					var dir = props.directory;
					var snap = dir && typeof dir.getSnapshot === "function" ? dir.getSnapshot() : null;
					busy = !!(snap && snap.pending !== null && snap.pending !== undefined);
				} catch (err) { /* 忽略 */ }
				return { sessionId: sessionId, state: state, label: label, locked: !!props.locked || busy || !selection, ariaLabel: teamText("mode.label", label), title: teamText("mode.description", label) };
			} catch (err) { return null; }
		}

		function applyTeamButtonState(btn, menu, on, busyLocked) {
			btn.setAttribute("aria-checked", on ? "true" : "false");
			btn.classList.toggle("dshp-teamOn", on);
			btn.removeAttribute("aria-busy");
			var f = findModelSelectFiber(menu);
			var locked = !!(f && f.memoizedProps && f.memoizedProps.locked);
			if (!locked) {
				try {
					var dir = f && f.memoizedProps && f.memoizedProps.directory;
					var snap = dir && dir.getSnapshot ? dir.getSnapshot() : null;
					locked = !!(snap && snap.pending !== null && snap.pending !== undefined);
				} catch (err) { /* 忽略 */ }
			}
			btn.disabled = locked || !!busyLocked;
		}

		function settleTeamButton(btn, menu, sessionId, expected) {
			var tries = 0;
			function tick() {
				if (!btn.isConnected) return;
				var st = teamBridge ? teamBridge.read(sessionId) : null;
				if (!st || st.enabled !== expected) {
					if (++tries < 30) { setTimeout(tick, 50); return; }
				}
				applyTeamButtonState(btn, menu, !!(st && st.enabled), false);
			}
			tick();
		}

		function toggleTeam(menu, btn, sessionId, next) {
			/* 不要在这里 disabled=true：禁用一个持有焦点的按钮会把焦点丢到 body，
			   宿主的 onBlur 会立刻把菜单关掉。用 aria-busy + click 守卫防重入即可。 */
			btn.setAttribute("aria-busy", "true");
			function fail(err) {
				if (!btn.isConnected) return;
				var st = teamBridge ? teamBridge.read(sessionId) : null;
				applyTeamButtonState(btn, menu, !!(st && st.enabled), false);
				showTeamToast(teamText("mode.failed", "无法确认智能体团队协作设置已保存，请重试：{message}").replace("{message}", (err && err.message) || String(err)));
			}
			try {
				Promise.resolve(teamBridge.setEnabled(sessionId, next)).then(function (res) {
					if (res && res.warning) showTeamToast(teamText("mode.defaultFailed", "本次会话已切换，无法确认新会话的默认值是否已保存"));
					settleTeamButton(btn, menu, sessionId, next);
				}, fail);
			} catch (err) { fail(err); }
		}

		/** 在滑杆页右上角同步/创建 Team 开关。 */
		function syncTeamSwitch(menu) {
			if (!menu || !menu.querySelectorAll) return;
			var btn = menu.querySelector(":scope > ." + TEAM_SWITCH_CLASS);
			var info = teamInfoForMenu(menu);
			if (!info) {
				if (btn) btn.remove();
				return;
			}
			if (btn && btn.hasAttribute("aria-busy")) return;
			if (!btn) {
				btn = document.createElement("button");
				btn.type = "button";
				btn.className = TEAM_SWITCH_CLASS;
				btn.setAttribute("role", "switch");
				btn.setAttribute("aria-checked", "false");
				var labelEl = document.createElement("span");
				labelEl.className = "dshp-teamLabel";
				labelEl.textContent = info.label;
				var track = document.createElement("span");
				track.className = "dshp-teamTrack";
				track.setAttribute("aria-hidden", "true");
				var thumb = document.createElement("span");
				thumb.className = "dshp-teamThumb";
				track.appendChild(thumb);
				btn.appendChild(labelEl);
				btn.appendChild(track);
				btn.addEventListener("click", function (ev) {
					ev.preventDefault();
					ev.stopPropagation();
					if (btn.disabled || btn.hasAttribute("aria-busy")) return;
					var f = findModelSelectFiber(menu);
					var sid = f && f.memoizedProps ? f.memoizedProps.sessionId : null;
					if (!sid || !teamBridge) return;
					var cur = teamBridge.read(sid);
					if (!cur) return;
					var next = !cur.enabled;
					if (!next) {
						var selection = teamBridge.readSelection(sid);
						if (selection && selection.lastUsed !== null && selection.lastUsed !== undefined) {
							openTeamConfirm(menu, btn, sid);
							return;
						}
					}
					toggleTeam(menu, btn, sid, next);
				});
				menu.appendChild(btn);
			}
			var on = !!(info.state && info.state.enabled);
			btn.setAttribute("aria-checked", on ? "true" : "false");
			btn.classList.toggle("dshp-teamOn", on);
			btn.disabled = !!info.locked;
			var lab = btn.querySelector(".dshp-teamLabel");
			if (lab && lab.textContent !== info.label) lab.textContent = info.label;
			if (btn.getAttribute("aria-label") !== info.ariaLabel) btn.setAttribute("aria-label", info.ariaLabel);
			if (btn.getAttribute("title") !== info.title) btn.setAttribute("title", info.title);
		}

		function openModelList(menu, ev) {
			if (ev) { ev.preventDefault(); ev.stopPropagation(); }
			var now = Date.now();
			if (now - lastOpenModelsAt < 600) return;
			lastOpenModelsAt = now;

			/* ⚠️ 消闪第一步：立刻把菜单藏起来、并收掉我们插的灰框/滑杆。
			   接下来要走「Esc 退回两行页 → 点第一行」这条中转路线，
			   中间那几帧既会露出宿主的原生两行页，又会把我们插的节点
			   留在页面上（React 不认识它们，重渲染时不会替我们收）。 */
			if (menu) { veilMenu(menu); clearOurNodes(menu); }

			/* 目标：把菜单带到「模型列表」页（pane === 'model'）。
			   做法：从当前 pane 出发，点宿主的菜单行进到那里——
			   档位页(effort) → 两行页(root) → 模型列表(model)。
			   每步都靠 hostPane() 确认位置，不再靠派发 Escape 猜。 */
			/* 这次导航只处理当前菜单实例：宿主关掉重开时会换成新节点。 */
			var intentMenu = null;
			var escapeSentForMenu = null;
			var modelClickSentForMenu = null;
			/* 每个菜单实例只尝试一次"直接切 pane"：成功就等下一帧确认，失败才走老路。 */
			var paneSentForMenu = null;
			/* 重开触发器的重试表（同 afterModelPicked：只试一次会漏掉
			   「菜单还没关就点了触发器 → 反而把它关掉」这种时序）。 */
			var openTries = 0;
			var lastOpenTryAt = 0;
			/* ⚠️ 走共享导航循环：同一时刻只会有一个循环在跑（卡死的根治点）。
			   上限 480 帧 ≈ 8s 兜底。 */
			var nav = beginNavLoop(480);
			function cleanup() { if (intentMenu) clearAdvancing(intentMenu); }
			function step() {
				if (!nav.tick(body)) return;
				requestAnimationFrame(step);
			}
			function body() {
				var pane = hostPane();
				/* 到了模型列表：解锁，让这一页之后还能被正常扫描/清理。 */
				if (pane === "model") {
					unveilMenu();          /* 落地了，揭开遮挡 */
					nav.done(cleanup);
					return false;
				}
				var live = visibleMenu();
				if (!live) {
					/* 菜单被宿主关掉了（Esc 是"关菜单"不是"退回上一层"）：
					   清掉本轮状态，重新点开触发器再来一次。 */
					unveilMenu();
					nav.done(cleanup);
					intentMenu = null;
					escapeSentForMenu = null;
					modelClickSentForMenu = null;
					var nowAt = Date.now();
					if (openTries < 4 && nowAt - lastOpenTryAt > 400) {
						openTries++; lastOpenTryAt = nowAt;
						var trigger = document.querySelector("[data-slot='conversation.input.model'] button");
						if (trigger) { try { trigger.click(); } catch (err) { /* 忽略 */ } }
						/* 宿主是离散事件同步渲染：菜单这一刻已经在了。
						   立刻遮住它，别让「两行页」露出来一帧。 */
						var fresh = visibleMenu();
						if (fresh) { veilMenu(fresh); clearOurNodes(fresh); }
					}
					return true;
				}
				if (intentMenu && intentMenu !== live) {
					clearAdvancing(intentMenu);
					escapeSentForMenu = null;
					modelClickSentForMenu = null;
				}
				intentMenu = live;
				/* ⚠️ 0.3.0-rc 起模型列表页的外壳是 role="group"（只有列表本身是
				   role="menu"），paneOf 走 fiber 偶尔读不到 → pane 为 null 时
				   这一段会一路空转到超时，表现就是"点了模型行进不去列表"。
				   所以加一条**结构判据**的到达确认：这一屏是模型列表就算到站。 */
				if (looksLikeModelList(live)) {
					unveilMenu();
					nav.done(cleanup);
					return false;
				}
				/* ⭐ 首选路径：直接把宿主的 pane 切到 model。
				   0.3.0 里"Esc 回两行页 → 点第一行"这条老路依赖焦点和合成事件，
				   实测会被重渲染吃掉（用户反馈"进不去模型列表"）。
				   pane 是 useState，dispatch 一下就到，没有中转、不会闪。 */
				if (paneSentForMenu !== live && (pane === "effort" || pane === "root" || pane === null)) {
					paneSentForMenu = live;
					veilMenu(live);
					markAdvancing(live);
					if (setPaneOf(live, "model")) {
						if (typeof nudgeMenu === "function") nudgeMenu();   /* 补扫把模型项的选中钩子挂上 */
						return true;
					}
				}

				var rows = menuRows(live);
				/* pane 读不到时按 DOM 兜底：radio 全是档位名 = 档位页，
				   两行 = [模型][推理等级]。两种结构都要认，只判断两行的话
				   档位页会静默卡住（真机 fiber 偶尔就读不到）。 */
				var radios2 = radiosOf(live);
				var onEffort = pane === "effort" ||
					(pane === null && !looksLikeModelList(live) && (radios2.length >= 2 &&
						(!!live.querySelector("." + SLIDER_CLASS) ||
							live.classList.contains("dshp-levelPage") ||
							allLevelWords(radios2))));
				var onRoot = pane === "root" ||
					(pane === null && !looksLikeModelList(live) && rows.length >= 2 &&
						!live.querySelector(RADIO_SELECTOR));

				if (onRoot) {
					/* 两行页：第一行是「模型」，点它进列表。
					   ⚠️ 这里以前还调了一次 effortChoicesOf()，结果**根本没被使用**，
					   而它要走 React fiber + 遍历 hook 链，是这条路径上最贵的一步。
					   每帧白跑一遍正是卡顿来源，已删掉。 */
					veilMenu(live);            /* 消闪：中转页不能露出来（顺带续期兜底表） */
					markAdvancing(live);
					if (modelClickSentForMenu !== live && rows.length >= 1) {
						modelClickSentForMenu = live;
						rows[0].click();      /* 第一行 = 模型 → 进列表 */
						if (typeof nudgeMenu === "function") nudgeMenu();
					}
					return true;
				}

				if (onEffort) {
					/* 档位页：宿主没有"返回"按钮，只能用 Esc 退回上一层。
					   ⚠️ 0.3.0 实测：openModelList 一进来就 clearOurNodes 摘掉了
					   滑杆，document.activeElement 掉到 body —— 再往 body/document
					   派 Esc，React 的 onRootKeyDown 收不到，菜单原地不动，
					   用户看到的就是「点模型行进不去列表」。改成直接派给菜单本体。 */
					markAdvancing(live);
					var sent = navEscCounts.get(live) || 0;
					var at = Date.now();
					if (sent < 3 && at - navEscAt > 280) {
						navEscCounts.set(live, sent + 1);
						navEscAt = at;
						sendNavEsc(live);
					}
					return true;
				}
				return true;
			}
			step();
		}

		/**
		 * 给模型列表页里的每一项挂监听：选中后触发 afterModelPicked。
		 * 只在"看起来像模型列表"时挂（不是等级页、没有滑杆）。
		 */
		function hookModelPicks(menu) {
			if (!menu || menu.classList.contains("dshp-levelPage")) return;
			if (menu.querySelector("." + SLIDER_CLASS)) return;
			/* ⚠️ 只给**模型选单**挂。别的菜单里同样可能有 menuitemradio
			   （单选设置项、列表选择器…），挂上后用户一点就会触发
			   "回流滑杆页"的导航：菜单被关了又开，看起来像灵异事件。 */
			if (!looksLikeModelList(menu) && paneOf(menu) !== "model") return;
			/* ⚠️ 必须是**模型列表页**才挂，不能见到 radio 就挂：
			   宿主的原生两行页（模型 / 推理等级）也是 role=menuitem，
			   给它挂上会让"点灰框进列表"刚打开就被弹回档位页（真机回归）。
			   模型列表的判据：里面的项是 menuitemradio（模型是单选项），
			   而两行页的项是 menuitem。 */
			/* ⚠️ 必须用**后代**查询，不能限定直接子级：宿主的模型项是包在
			   section[role='group']（MenuGroup）里的，:scope > 在真机上
			   一个都找不到 —— 于是"选完模型回流滑杆页"整条链路从未生效
			   （真机复现：列表里点模型毫无反应）。 */
			var items = menu.querySelectorAll("[role='menuitemradio']");
			if (items.length < 2) return;
			/* 再确认一次：这项项的文本不是推理档位名。 */
			var levelLike = 0;
			for (var q = 0; q < items.length; q++) {
				if (LEVEL_WORDS.test(labelOf(items[q]))) levelLike++;
			}
			if (levelLike === items.length) return;   /* 全是档位名 → 是等级页 */
			/* 明确停在档位页时也不挂（词表可能漏掉某个自定义档位名）。 */
			if (!looksLikeModelList(menu) && hostPane() === "effort") return;
			for (var i = 0; i < items.length; i++) {
				var el = items[i];
				if (el.dataset.dshpPickHooked === "1") continue;
				el.dataset.dshpPickHooked = "1";
				/* 用 pointerdown：宿主在这一刻就会开始关闭菜单。 */
				el.addEventListener("pointerdown", function () {
					setTimeout(afterModelPicked, 0);
				}, true);
			}
		}

		/**
		 * 菜单重开后，把滑杆停到用户刚选的那一档。
		 *
		 * ⚠️ 这里以前只有调用、没有定义（applyPicked 未定义 → ReferenceError 被
		 * 上层的 try/catch 吞掉），于是「装好后停到选中档」这步静默失败：
		 * 重开菜单时滑杆回到宿主默认值，看起来就是"选了没生效"。
		 * 现在实现为：复用滑杆自己暴露的 __dshpSyncIndex 钩子（幂等、不重排）。
		 */
		function applyPicked(menu, slider, radios, idx) {
			if (!slider || typeof slider.__dshpSyncIndex !== "function") return;
			try {
				var i = Math.max(0, Math.min(idx, radios.length - 1));
				slider.__dshpSyncIndex(i);
				/* 让顶部档位名和刻点也跟过去（paint 在钩子里已经做了）。 */
				pickedIndex = i;
			} catch (err) { /* 忽略 */ }
		}

		/**
		 * 当前模型的推理档位列表（从宿主 state 里读）。
		 * 返回 [] 表示这个模型**没有**推理强度可选——此时不该进档位页。
		 */
		function effortChoicesOf(menu) {
			try {
				var f = findModelSelectFiber(menu);
				if (!f) return null;
				var sel = readHostSelection(f);
				if (!sel || !sel.groups) return null;
				for (var gi = 0; gi < sel.groups.length; gi++) {
					var g = sel.groups[gi];
					if (!g || g.id !== sel.provider) continue;
					for (var mi = 0; mi < (g.models || []).length; mi++) {
						var mo = g.models[mi];
						if (!mo || mo.id !== sel.model) continue;
						var effs = mo.reasoning && mo.reasoning.efforts;
						return effs && effs.length ? effs : [];
					}
				}
			} catch (err) { /* 忽略 */ }
			return null;
		}

		/**
		 * 宿主当前停在哪一页——这是界面状态的**唯一真相**，别再用自建标记去猜。
		 *
		 * ModelSelect 里有 pane 状态，三个取值：
		 *   root   = 原生两行（模型 / 推理等级）
		 *   model  = 模型列表
		 *   effort = 推理档位页（我们要在这里装滑杆）
		 *
		 * 以前我们用 5 个自建标记去猜，它们互相覆盖、还会随复用的 DOM 残留，
		 * 导致流转时好时坏。现在一律读 pane。
		 * 取不到返回 null（表示"读不到，别做判断"）。
		 */
		 /**
		  * 当前**真正可见**的那个菜单。
		  *
		  * ⚠️ 不能用 document.querySelector("[role='menu']")：宿主文档里藏着
		  * 好几个 hidden 的 [role='menu']（设置引导、侧栏抽屉等），它们排在
		  * 浮层前面，querySelector 会先把它们挑出来 —— 于是 fiber 找不到
		  * ModelSelect、pane 永远读成 null，插件只好去猜，一猜就错
		  * （真机：模型列表里有个模型叫 auto，正好命中档位词表，列表页被
		  * 误判成档位页 → 反复按 Esc 往回退 → 两个界面来回跳）。
		  */
		/* 上一次找到的可见菜单。visibleMenu 被调得非常频繁（每次 scan、每次
		   watch tick、每次 relabelTrigger…），每次都 document.querySelectorAll
		   + 对每个候选 getBoundingClientRect，是点击卡顿的主要来源之一（实测
		   一次点击流程 19 次 gbcr / 39.7ms）。缓存命中时只量这一个节点。 */
		var lastVisibleMenu = null;
		var lastVisibleMenuAt = 0;
		function visibleMenu() {
			if (typeof document === "undefined") return null;
			var now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
			var cached = lastVisibleMenu;
			/* ⚠️ 缓存节点还必须**仍然**是 [role='menu']：0.3.0 的菜单从档位页
			   切到模型列表时，同一个 MenuSurface 根的 role 从 menu 变成 group
			   （列表本身才是里面那层 role=menu）。只查 isConnected+矩形，
			   缓存就会一直把 group 根当"可见菜单"返回 —— 看不到内层列表，
			   hookModelPicks 挂不上 → 选完模型回不到滑杆页（本轮真机复现）。 */
			if (cached && cached.isConnected && cached.getAttribute("role") === "menu") {
				/* 同一帧内（<10ms）刚量过 → 复用结果：一次点击流程里 visibleMenu
				   被调 40+ 次，每次 getBoundingClientRect 是优化后剩下的最大头。 */
				if (now - lastVisibleMenuAt < 10) return cached;
				var cr = cached.getBoundingClientRect();
				lastVisibleMenuAt = now;
				if (cr.width > 0 && cr.height > 0) return cached;
			}
			var all = document.querySelectorAll("[role='menu']");
			for (var i = 0; i < all.length; i++) {
				var r = all[i].getBoundingClientRect();
				if (r.width > 0 && r.height > 0) { lastVisibleMenu = all[i]; lastVisibleMenuAt = now; return all[i]; }
			}
			lastVisibleMenu = null;
			return null;
		}
		/**
		 * 这个菜单是不是"模型列表页"。
		 *
		 * 结构判据（来自宿主真实结构）：模型列表页的外壳是 role="group"，
		 * 真正的列表是里面单独一层 [role='menu']，分组是 section[role='group']。
		 * 档位页/两行页则是外壳自己带 role="menu"，没有 group 祖先。
		 * 有了它，「列表里有个模型叫 auto」这种命名撞车就不会再把列表页
		 * 误判成档位页。
		 */
		function looksLikeModelList(menu) {
			if (!menu) return false;
			try {
				if (menu.closest && menu.closest("[role='group']")) return true;
				if (menu.querySelector && menu.querySelector("[role='searchbox']")) return true;
			} catch (err) { /* 忽略 */ }
			return false;
		}
		/**
		 * 菜单里有没有**模型选单自己的标记**（档位行的 optionCopy/modelName，
		 * 或两行页单元格的 cellLabel/cellValue）。宿主别的菜单用的是另一套类名，
		 * 所以这可以当作"这是模型选单"的结构证据 —— 在读不到 fiber 的兜底路径上
		 * 用它，避免把别人的单选列表当成档位页装上滑杆。
		 */
		function hasModelSelectMarkup(menu) {
			if (!menu || !menu.querySelector) return false;
			try {
				return !!menu.querySelector(
					"[class*='optionCopy'], [class*='modelName'], [class*='cellLabel'], [class*='cellValue']"
				);
			} catch (err) { /* 忽略 */ }
			return false;
		}
		/**
		 * 从菜单节点往上找 ModelSelect 组件的 fiber。
		 *
		 * ⚠️ 必须放在**模块级**：以前它被关在 installSlider 里面，
		 * 而模块级的 hostPane()/effortChoicesOf() 都在调它 —— 作用域看不到，
		 * 直接抛 ReferenceError 被 try/catch 吞掉，于是 hostPane() **永远返回 null**，
		 * 整个插件从"读宿主 pane"退化成"靠 DOM 猜"，一猜就错
		 * （真机：模型列表里有个模型叫 auto，被当成档位页 → 界面来回跳）。
		 */
		function findModelSelectFiber(menu) {
			if (!menu) return null;
			var key = null, keys = Object.keys(menu);
			for (var ki = 0; ki < keys.length; ki++) {
				if (keys[ki].indexOf("__reactFiber$") === 0) { key = keys[ki]; break; }
			}
			if (!key) return null;
			var f = menu[key];
			for (var d = 0; f && d < 48; d++) {
				if (typeof f.type === "function" && /ModelSelect/.test(f.type.name || "")) return f;
				f = f.return;
			}
			return null;
		}
		/**
		 * 读宿主当前的「供应商 + 模型 + 档位」。
		 *
		 * ⚠️ 值藏在第一个 hook 的 memoizedState.current 里（useSyncExternalStore 的
		 * snapshot），不是 memoizedState 本身——直接读 memoizedState.provider 会拿到
		 * undefined，然后 submitEffort 失败、退回点 radio、菜单就被关掉（真机踩过）。
		 */
		function readHostSelection(f) {
			if (!f) return null;
			var h = f.memoizedState;
			for (var hi = 0; h && hi < 80; hi++) {
				var v = h.memoizedState;
				if (v && v.current && v.current.provider !== undefined) {
					return { provider: v.current.provider, model: v.current.model,
						reasoningEffort: v.current.reasoningEffort, groups: v.groups || null };
				}
				if (v && v.provider !== undefined) {
					return { provider: v.provider, model: v.model, reasoningEffort: v.reasoningEffort, groups: null };
				}
				h = h.next;
			}
			return null;
		}

		/** 当前菜单所属的「供应商+模型」键，用于判断 pickedIndex 是不是还属于这个模型。
		    读不到 fiber 时返回 null（调用方按"不匹配"处理，宁可不兑现刚滑的档）。 */
		function modelKeyOf(menu) {
			try {
				var sel = readHostSelection(findModelSelectFiber(menu));
				if (!sel || sel.provider === undefined) return null;
				return sel.provider + "\u0000" + sel.model;
			} catch (err) { return null; }
		}
		/** 读**指定**菜单所属 ModelSelect 的页状态；读不到返回 null。 */
		function paneOf(menu) {
			try {
				if (!menu) return null;
				var f = findModelSelectFiber(menu);
				if (!f) return null;
				var h = f.memoizedState;
				for (var i = 0; h && i < 80; i++) {
					var v = h.memoizedState;
					/* 0.2.x：pane 是字符串 "root" | "model" | "effort"。 */
					if (typeof v === "string" && (v === "root" || v === "model" || v === "effort")) return v;
					/* 0.3.0-rc：pane 改成对象 { kind: "root" | "model" | "effort", pane? }。
					   只认 kind 这三个值：hook 链上还有别的对象（快照、ref、toast…），
					   放宽成"有 kind 就算"会把它们认成页状态。 */
					if (v && typeof v === "object" && typeof v.kind === "string" &&
						(v.kind === "root" || v.kind === "model" || v.kind === "effort")) {
						return v.kind;
					}
					h = h.next;
				}
			} catch (err) { /* 忽略 */ }
			return null;
		}
		/**
		 * 直接把宿主的 pane 状态切到指定页（root / model / effort）。
		 *
		 * 这是"进模型列表"最稳的一条路：不用 Esc、不点中转页、不会闪，
		 * 也不怕宿主的动画/重渲染把事件吃掉。原理和读 pane 一样 ——
		 * ModelSelect 的 pane 是 useState，hook 上带着 queue.dispatch。
		 *
		 * ⚠️ 只在确认当前菜单属于 ModelSelect、且 hook 链上真找到 pane 状态时才调；
		 * 找不到就返回 false，调用方退回"Esc + 点行"的老路。宿主哪天把 pane 换成
		 * useReducer/context，插件也只是退回旧路径，不会坏。
		 */
		function setPaneOf(menu, kind) {
			try {
				if (!menu) return false;
				var f = findModelSelectFiber(menu);
				if (!f) return false;
				var h = f.memoizedState;
				for (var i = 0; h && i < 80; i++) {
					var v = h.memoizedState;
					var isPane = (typeof v === "string" && (v === "root" || v === "model" || v === "effort")) ||
						(v && typeof v === "object" && typeof v.kind === "string" &&
							(v.kind === "root" || v.kind === "model" || v.kind === "effort"));
					if (isPane && h.queue && typeof h.queue.dispatch === "function") {
						h.queue.dispatch({ kind: kind });
						return true;
					}
					h = h.next;
				}
			} catch (err) { /* 忽略 */ }
			return false;
		}
		/**
		 * 当前可见菜单停在哪一页。
		 * ⚠️ 需要针对"某个具体菜单"判断时（比如增强器手里那个），用 paneOf(menu)，
		 * 别用这个 —— 同时有别的菜单可见时，它读到的可能不是你要的那个。
		 */
		function hostPane() { return paneOf(visibleMenu()); }

		function radiosOf(menu) {
			return Array.prototype.slice.call(menu.querySelectorAll(RADIO_SELECTOR));
		}
		function checkedIndex(radios) {
			for (var i = 0; i < radios.length; i++) {
				if (radios[i].getAttribute("aria-checked") === "true") return i;
			}
			return 0;
		}
		function labelOf(el) {
			return String((el && el.textContent) || "").replace(/\s+/g, " ").trim();
		}
		/**
		 * 当前这一页「档位集合」的签名：行数 + 每行的文字。
		 *
		 * ⚠️ 为什么需要：宿主换模型时常常**复用同一个菜单节点**，React 只改行里的
		 * 文字、不换 DOM —— 我们那份"已接线"的滑杆于是继续留着旧闭包：
		 * labels / maxIndex / 刻点个数全是上一个模型的。最坏的两种：
		 *   · 上一个模型有 Max、这一个顶档是 xHigh（行数一样）：maxIndex 仍指着
		 *     最后一项，xHigh 跟着变紫 —— 正是用户要求「只有 Max 是紫色」要防的；
		 *   · 行数不同（Ling 3.0 只有 3 档）：刻点数、位置换算、End 键落点全错位。
		 * 签名变了就把滑杆拆掉重装，让 installSlider 重新读一遍当前档位。
		 * 拖动/按住时不拆：那是用户正在操作，位置归手势管。
		 * radios 由调用方传入本轮已经读到的那一份（扫描热路径上不再重复查 DOM）。
		 */
		function sliderSig(rs) {
			var out = [];
			for (var i = 0; i < rs.length; i++) out.push(labelOf(rs[i]));
			return out.join("\u0000");
		}

		/**
		 * 让宿主用**增强后的新高度**重算一次菜单位置。
		 *
		 * 宿主是拿"增强之前"的高度算的 top；它的 ResizeObserver 对这个浮层又不生效
		 * （实测把面板撑高 60px，style.top 也纹丝不动），于是菜单比该在的位置高出一截
		 * ——实测间隙 45px，而宿主自己的间距是 8px。
		 * 宿主在 window 上监听 resize 会重算，所以主动派发一次：
		 * 不用猜任何数字，位置交给宿主自己算。
		 */
		function realignMenu(menu) {
			if (!menu || menu.dataset.dshpRealign === "1") return;
			menu.dataset.dshpRealign = "1";
			var fire = function () {
				try { window.dispatchEvent(new Event("resize")); } catch (err) { /* 忽略 */ }
			};
			fire();
			/* 滑杆刚插入、字体还没落位，下一帧再补一次。 */
			if (typeof requestAnimationFrame === "function") requestAnimationFrame(fire);
		}

		/* ---------- 滑杆重建时的"飞行交接"（模块级状态，跨 installSlider 存活） ----------
		   用户反馈「点击切换档位时动画有时候很快」：换档提交后宿主要重渲染，
		   有时会把我们插的滑杆整个摘掉重建 —— 新节点挂 dshp-first（禁过渡）
		   直接落在目标档，旧节点那条 380ms 的滑行动画被拦腰砍成硬切。
		   是否砍得看 React 这次有没有重建节点，所以"有时候快、有时候顺"。
		   修法：老实例落笔时留下飞行信息（起点/终点/时刻/行程/所属模型），
		   新节点装上时认领（同一模型、600ms 内、位置确实还在半途）：
		   先"无过渡地"落在旧节点滑行到的视觉位置，再随 dshp-first 放开
		   把剩下的滑行补完 —— 动画连得上，不是瞬移后重放。 */
		var sliderFlight = null;
		var FLIGHT_DUR = 380;        /* 与 CSS 落位过渡同长（transform 380ms） */
		var FLIGHT_MAX_AGE = 600;
		/* from/to 都用 0~1 进度存：px 会随轨道重新测量而变，比例不会。 */
		/* dur 只在建滑杆补完段用到：那条 CSS 过渡比整段短（剩下的时间），
		   交接再被交接时按各自时长算进度才不会错位。默认整段 380ms。 */
		function recordFlight(from, to, key, dur) {
			sliderFlight = { from: from, to: to, key: key, dur: dur || FLIGHT_DUR, at: Date.now() };
		}
		/** 取走上一任滑杆留下的飞行信息；过期/跨模型返回 null（一次只许认领一份）。 */
		function takeFlight(myKey) {
			var f = sliderFlight;
			sliderFlight = null;
			if (!f) return null;
			var age = Date.now() - f.at;
			if (age > FLIGHT_MAX_AGE) return null;
			if (myKey !== null && f.key !== null && myKey !== f.key) return null;
			return f;
		}
		/** 飞行在"现在"的视觉位置（0~1）。每次调用都按已经过的时间重算：
		    交接期间新滑杆逐帧追这个值，放开过渡时它已经和真实滑行同步。
		    ease-out 近似（落位曲线前段快后段慢，线性会明显落后半档；
		    误差不超过半个滑钮，接棒看不出来）。 */
		function flightFrac(f) {
			if (!f) return 0;
			var age = Date.now() - f.at;
			var p = age / (f.dur || FLIGHT_DUR); if (p > 1) p = 1;
			var e = 1 - (1 - p) * (1 - p);
			return f.from + (f.to - f.from) * e;
		}

		/** 在一个"选项列表"菜单里装上滑杆；不是选项列表就什么都不做。 */
		function installSlider(menu) {
			if (!menu || !menu.querySelectorAll) return null;
			var radios = radiosOf(menu);
			if (radios.length < 2) return null;
			if (menu.querySelector(".dshp-slider")) return null;

			var labels = radios.map(labelOf);
			var index = checkedIndex(radios);
			/* 特效（紫色渐变、粒子提速、绽放、档位名变紫）只认「Max」这一档，
			   **不**认「列表最后一项」：很多模型的顶档叫 xHigh，那是顶档但不是 Max，
			   跟着变紫就是把「高档」当成「Max」（用户明确要求只有 Max 是紫色）。
			   档位名从 DOM 读（宿主可能换语言/换档位集合），判据用小写包含 "max"，
			   Maximum 也算；一页里没有 Max 档时 maxIndex = -1，任何档位都不带特效。
			   注意这只改「特效归属」：滑钮位置、填色铺满、End 键仍按位置算。 */
			var maxIndex = -1;
			for (var mi = 0; mi < labels.length; mi++) {
				/* 取**最后一个**命中，不 break：档位行文本里可能混进描述（labelOf 读的是
				   整行 textContent），低档行万一出现 "max" 会抢走特效；真 Max 一定在最上。 */
				if (/max|最大/i.test(labels[mi])) maxIndex = mi;
			}
			/* 提交换档后宿主重渲染有时会把滑杆整个重建：这时 aria-checked 可能
			   还是旧档（宿主的 select 是异步往返），新滑杆会先"闪回旧档"
			   —— 滑钮和档位名各闪一下，正是用户反馈的"切换动画有时很快/有时卡"。
			   3 秒窗口内、同一模型，以用户刚选的档位为准。 */
			if (Date.now() < pickedUntil && pickedIndex !== null &&
				pickedModel === modelKeyOf(menu)) {
				var pi = Math.max(0, Math.min(pickedIndex, radios.length - 1));
				if (pi !== index) index = pi;
			}
			var dragging = false;
			/* 这次按下有没有真的开始拖（用来区分"点击"和"拖动"）。 */
			var dragMoved = false;
			var preview = index;
			/* 装上时本来就在 Max 档 → 不算「进入」，不放绽放（否则每打开一次菜单
			   就爆一下，正是用户反复反馈的闪烁）。判据同 syncLabelsTo：认名字不认位置。 */
			var maxShown = maxIndex >= 0 && index === maxIndex;
			/* 用户有没有真的动过这条滑杆（按下或键盘）。换模型后把滑杆对齐到
			   真实档位是程序行为，不该被当成「滑到了 Max」。 */
			var userTouched = false;
			/* 这次档位变化是否由程序发起（见 __dshpSyncIndex）。 */
			var programSync = false;
			/* 这个滑杆接管守护表：先停掉上一个实例留下的（见 stopSliderGuard 注释）。 */
			var guardUntil = 0;
			stopSliderGuard();
			/* 同理接管尺寸观察器：新滑杆装上时先断掉上一个实例的（见 stopSliderRo）。 */
			stopSliderRo();
			function stopGuard() {
				stopSliderGuard();
				guardUntil = 0;
			}

			var root = document.createElement("div");
			root.className = "dshp-slider";

			/* 本实例的视觉起点：交接期间（滑杆刚被 React 重建、dshp-first 还没放开、
			   上一任的滑行还没落定）measure 不许把它追平到目标档，否则交接白做。 */
			var handover = null;
			var handoverPending = false;
			try {
				var hf = takeFlight(modelKeyOf(menu));
				if (hf && radios.length > 1) {
					var f0 = flightFrac(hf);
					var targetFrac0 = index / (radios.length - 1);
					/* 落点几乎重合（滑行已经完成）就不用交接；只在"还在半途"时接管。 */
					if (Math.abs(f0 - targetFrac0) > 0.02) {
						handover = hf;
						handoverPending = true;
						/* 把同一条飞行原样挂回去：万一本节点也被 React 连续重建，
						   下一任凭同一个绝对时刻继续接，不会把 380ms 重放一遍。 */
						sliderFlight = hf;
					}
				}
			} catch (err) { /* 忽略 */ }

			root.setAttribute("role", "slider");
			root.setAttribute("tabindex", "0");
			root.setAttribute("aria-label", "推理等级");
			root.setAttribute("aria-valuemin", "0");
			root.setAttribute("aria-valuemax", String(radios.length - 1));

			var track = document.createElement("div");
			track.className = "dshp-sliderTrack";
			/* 裁剪盒：填色条与粒子层关在这里，圆角由这层给（轨道本身不能开
			   overflow:hidden，否则焦点外圈会被一起裁掉）。
			   滑钮与刻点留在盒外 —— 绽放环比轨道高，不能被裁。 */
			var clip = document.createElement("div");
			clip.className = "dshp-sliderClip";
			var fill = document.createElement("div");
			fill.className = "dshp-sliderFill";
			/* 填色的「材质层」：上下沿各一道 1px 边光，让实心条有厚度。
			   它靠 1/sx 反缩放把像素厚度还原（见 .dshp-sliderBevel 注释），
			   样式撤掉时它只是个空盒子，不留痕迹。 */
			var bevel = document.createElement("div");
			bevel.className = "dshp-sliderBevel";
			fill.appendChild(bevel);
			/* 流动细颗粒（材质层，fx:false 时不建）：参考实现的 .rsm-energy。
			   和 bevel 一样靠 1/sx 反缩放保住"颗粒大小恒定"，见 .dshp-sliderMesh。 */
			var mesh = null;
			if (current.fx !== false) {
				mesh = document.createElement("div");
				mesh.className = "dshp-sliderMesh";
				fill.appendChild(mesh);
			}
			/* 粒子层：宽度 = 填色右端（--dshp-fillW），小点被关在里面。
			   它必须**不**随填色平移 —— 否则粒子会跟着手指跳（用户反馈过）。
			   落位时它的 width 过渡走主线程，极端情况下会慢滑钮一两帧，
			   但被切的是轨道末端那些已经淡到 14% 的小点，看不出来；
			   真正扎眼的实心填色条已经和滑钮同走合成器，不会再脱节。 */
			var pclip = document.createElement("div");
			pclip.className = "dshp-pclip";
			var dots = document.createElement("div");
			dots.className = "dshp-sliderDots";
			for (var d = 0; d < radios.length; d++) {
				var dot = document.createElement("span");
				dot.className = "dshp-sliderDot";
				dots.appendChild(dot);
			}
			var knob = document.createElement("div");
			knob.className = "dshp-sliderKnob";
			/* 填色里的流动粒子：纯 CSS 动画（transform + opacity），不跑 JS 循环。
			   ⚠️ 只沿水平方向：位移绑恒定的 --dshp-trackW，不用每帧被重写的
			   --dshp-fillW —— 否则拖动时粒子会跟着手指一起跳（用户反馈）。
			   ⚠️ 参数按序号铺（--y/--sz/--dur/--d 错开相位），不用 Math.random：
			   每次打开长得一样，测试才可复现。 */
			if (current.fx !== false) {
				for (var pi = 0; pi < 9; pi++) {
					var pp = document.createElement("span");
					pp.className = "dshp-p";
					/* top 落在 18%~83%：离上下边缘都远，不会贴着边被裁进裁出。 */
					pp.style.setProperty("--y", (18 + (pi * 37) % 65) + "%");
					/* 尺寸收到 1~2px：参考实现的流动颗粒就是"小亮片"，3~4px 的点在
					   20px 高的轨道上是一团白斑，会把填色糊平（实测 3 倍放大后像雪球）。 */
					pp.style.setProperty("--sz", (1 + (pi % 2)) + "px");
					/* 基准放慢到 3.4~5.05s（用户要求：非 max 档慢下来，
					   和 max 档的提速才拉得开对比；见 .dshp-sliderMax 的 55% 倍率）。 */
					pp.style.setProperty("--dur", (3.4 + (pi % 4) * 0.55) + "s");
					/* --d 用负延迟错开相位：视觉上像随机进出，而不是齐步走。 */
					pp.style.setProperty("--d", -(pi * 0.31) + "s");
					/* --o：远/中/近三档亮度，整条轨道上有明暗层次。上限收到 .72：
					   材质层（.dshp-sliderMesh）才是质感的底座，这里的粒子只是
					   沿程移动的那几颗点缀，比材质还亮就成了雪花屏。 */
					pp.style.setProperty("--o", (pi % 3 === 0 ? ".72" : (pi % 3 === 1 ? ".45" : ".26")));
					pp.style.opacity = "0";   /* 样式被撤掉时的兜底：不留白点 */
					pclip.appendChild(pp);
				}
			}
			/* 绽放用的两层小点环：挂在滑钮**里面**，跟着滑钮走，零定位开销。
			   平时 opacity:0 完全看不见；只有「拖进最高档」那一瞬间由
			   fireBurst() 用 WAAPI 推一遍才散开淡出。 */
			if (current.fx !== false) {
				for (var bi = 0; bi < 2; bi++) {
					var br = document.createElement("span");
					br.className = bi ? "dshp-burst2" : "dshp-burst";
					knob.appendChild(br);
				}
			}
			clip.appendChild(fill);
			clip.appendChild(pclip);
			track.appendChild(clip);
			track.appendChild(dots);
			track.appendChild(knob);
			root.appendChild(track);

			function pct(i) {
				return radios.length <= 1 ? 0 : i / (radios.length - 1);
			}
			/** 滑钮当前**视觉**位置（0~1）：交接期读 handover，否则读 --dshp-t。 */
			function curFrac() {
				if (handoverPending && handover) return flightFrac(handover);
				var v = parseFloat(root.style.getPropertyValue("--dshp-t"));
				return isFinite(v) ? v : pct(preview);
			}
			/** 吸附到第 i 档：位置 + 文字 + 刻点一起更新（带 CSS 过渡）。 */
			function paint(i) {
				var from = curFrac();
				preview = i;
				writePos(pct(i));
				syncLabelsTo(i);
				/* 落笔时记一次"飞行"：滑钮正从 from 滑向 to（380ms）。
				   如果这条滑行被 React 重建拦腰截断，新滑杆凭它把剩下的补完
				   （见模块级 takeFlight）。拖动中不记：那是跟手不是滑行。 */
				var to = pct(i);
				if (Math.abs(from - to) < 0.005) { sliderFlight = null; return; }
				if (!dragging && !handoverPending) {
					/* 时长必须跟真实过渡一致：交接补完段里 --dshp-dur 是剩余时长，
					   飞行若按 380ms 记，二次被重建时进度会算慢、钉回的位置落后，
					   再补完就成了"越接越慢"。没设变量时才是默认 380。 */
					var dh = parseInt(root.style.getPropertyValue("--dshp-dur"), 10);
					recordFlight(from, to, modelKeyOf(root.closest("[role='menu']") || menu),
						isFinite(dh) && dh > 0 ? dh : FLIGHT_DUR);
				}
			}
			function clear() {
				for (var k = 0; k < radios.length; k++) radios[k].removeAttribute("data-dshp-target");
			}
			/** 只同步「档位名 + 刻点 + 行高亮」，不碰 --dshp-t（那个由连续拖动负责）。 */
			function syncLabelsTo(i) {
				/* 特效开关全靠这一个类：paint()/拖动跨档/换模型对齐都会走这里，
				   所以不会有「已经不在 Max、紫渐变还在」的漏网路径。
				   ⚠️ 认名字（maxIndex）不认位置：xHigh 等顶档不是 Max，不该变紫。 */
				var isMax = maxIndex >= 0 && i === maxIndex;
				root.classList.toggle("dshp-sliderMax", isMax);
				/* 「进入」Max 档的那一瞬间绽放一次；离开再回来才会再放（不是循环）。 */
				if (isMax && !maxShown && userTouched && !programSync) fireBurst();
				maxShown = isMax;
				root.setAttribute("aria-valuenow", String(i));
				root.setAttribute("aria-valuetext", labels[i] || "");
				var label = menu.querySelector("." + LEVEL_LABEL_CLASS);
				if (label && labels[i] && label.textContent !== labels[i]) {
					label.textContent = labels[i];
					/* ⚠️ 动效不能从 opacity:0 开始：
					   拖动跨档时守护定时器会同时写文字，两者叠加看着就是"闪一下"。
					   改成轻微回弹（opacity 0.55→1 + 极小的纵向位移），
					   既看得出变化，又不会整块消失。
					   用 WAAPI 而不是「摘类→读 offsetWidth→加类」，避免强制同步布局。 */
					try {
						if (label.animate) {
							label.animate(
								[
									{ opacity: 0.55, transform: "translateY(2px) scale(0.97)" },
									{ opacity: 1, transform: "translateY(0) scale(1)" }
								],
								{ duration: 200, easing: "cubic-bezier(.2,.6,.2,1)" }
							);
						}
					} catch (err) { /* 忽略 */ }
				}
				for (var k = 0; k < radios.length; k++) {
					dots.children[k].classList.toggle("dshp-sliderDotOn", k <= i);
					radios[k].toggleAttribute("data-dshp-target", k === i);
				}
			}
			/**
			 * 提交：把用户选的档位真正应用下去，**并且让菜单保持打开**。
			 *
			 * 从宿主源码里挖到的机制：
			 *   const closeAfterSelection = () => { setSelectionFocus(true); close(true); };
			 *   const chooseEffort = (effort) => {
			 *     if (effectiveEffort === effort) { closeAfterSelection(); return; }
			 *     submit({ ...reasoningEffort: effort });   // 这条不关菜单
			 *   };
			 * 也就是说，**点宿主的 radio 会走 closeAfterSelection → 菜单必然关闭**，
			 * 我们再去重开就会"关→开"闪一下（用户反馈的闪烁）。
			 *
			 * 正解是根本不点它：直接调 props 上的 select()（React 组件自己的提交函数），
			 * 它只负责应用档位，不碰 open 状态。实测菜单全程不关、零报错。
			 */
			/**
			 * 续上「重开菜单顶住宿主默认档」的 3 秒窗口。
			 * ⚠️ pickedUntil 以前**从未被赋值**（恒为 0），wantIdx 的判断于是永远为假，
			 * 重开菜单时用户刚选的档位被宿主默认值顶掉 —— 表现就是"选完 High，一重开
			 * 又变回 Low"。按下会关窗（pointerdown），所以**每条结束手势的路径**都要续：
			 * 提交（commit）、原地松手、被系统取消（pointercancel）。漏一条，下一轮扫描
			 * settled 就成立，拿宿主尚未落地的 aria-checked 把滑杆拽回旧档，宿主往返
			 * 完成再拽回来 —— 同一种来回弹（fx J-3 复现过被取消那条）。
			 */
			function renewPickedWindow(i) {
				var at = (typeof i === "number") ? i : index;
				pickedIndex = at;
				pickedUntil = Date.now() + 3000;
				pickedModel = modelKeyOf(root.closest("[role='menu']"));
			}
			function commit(i) {
				clear();
				pickedIndex = i;
				renewPickedWindow(i);
				var ok = submitEffort(i);
				if (ok) {
					/* 宿主的 select() 会触发重渲染，把我们刚写的档位名冲掉
					   （真机现象：滑杆位置对了、刻点对了，但顶部显示的是上一档）。
					   这里持续盯 1.2 秒：只要发现标签不是用户选的那一档就写回去。
					   用 setInterval 而不是 rAF，因为要跨越宿主的重渲染时刻。 */
					/* ⚠️ 这个定时器只负责"宿主重渲染把我们的写入冲掉时补回去"。
					   以前它闭包捕获了 commit 时的 i，于是每 40ms 都把标签写回**那一档**，
					   和用户随后的拖动打架 —— 表现就是"文字不动"或"闪一下"。
					   现在改成读 pickedIndex（拖动会同步更新它），并在拖动时彻底停表。 */
					/* ⚠️ 而且只保留**一个**全局守护表：以前每 commit 一次就新起一个
					   2.5s / 40ms 的 setInterval，连续换档会叠出好几个，
					   每个都在做 querySelector + 样式写 —— 主线程被占满就是"卡死"。
					   现在新 commit 只是把同一个表的截止时间往后推。 */
					guardUntil = Date.now() + 2500;
					sliderGuardSettled = 0;
					if (!sliderGuardTimer && typeof setInterval === "function") {
						sliderGuardTimer = setInterval(function () {
							/* 用户又开始拖了：停表，把界面完全交给拖动逻辑。 */
							if (dragging || root.classList.contains("dshp-sliderPressed")) { stopGuard(); return; }
							if (Date.now() > guardUntil) { stopGuard(); return; }
							var menu = root.closest("[role='menu']");
							if (!menu) { stopGuard(); return; }
							/* 用当前"用户选中的档位"，不是闭包里的旧值。 */
							var cur = (typeof pickedIndex === "number" && pickedIndex >= 0) ? pickedIndex : i;
							var lb = menu.querySelector("." + LEVEL_LABEL_CLASS);
							var tx = labels[cur];
							if (lb && tx && lb.textContent !== tx) lb.textContent = tx;
							/* 位置变量要一起写（--dshp-t 与 --dshp-x 必须同步）。 */
							var sl = menu.querySelector("." + SLIDER_CLASS);
							if (sl) {
								var want = pct(cur);
								if (sl.style.getPropertyValue("--dshp-t") !== String(want)) {
									sl.style.setProperty("--dshp-t", String(want));
									sl.style.setProperty("--dshp-x", (travelPx * want) + "px");
									writeFill(travelPx * want);
								} else if (sl.style.getPropertyValue("--dshp-fillW") === "" ||
									parseFloat(sl.style.getPropertyValue("--dshp-fillW")) <= 0) {
									/* ⚠️ 位置没变时也必须保住填色：React 重渲染会重建 style（--dshp-fillW
									   丢失）或把它重置成 0，只盯着 --dshp-t 的话这一段没人补 ——
									   填色和滑钮短暂脱节，最右档就又露出灰边（"没填满"的残留来源）。 */
									writeFill(travelPx * want);
								}
							}
							/* 宿主的 aria-checked 已经追到我们提交的档 → 说明这趟往返落地、
							   界面一致 → 连验两拍就停表（省电：不用再空转 2.5 秒）。
							   还没追上（宿主的 select 是异步的）就继续守着。 */
							try {
								if (checkedIndex(radios) === cur) {
									if (++sliderGuardSettled >= 2) stopGuard();
								} else sliderGuardSettled = 0;
							} catch (err2) { /* 忽略 */ }
						}, 40);
					}
				} else {
					/* 拿不到 React 的 select 时的退路：点宿主的 radio。
					   这条路径会让宿主关掉菜单（它内部调 closeAfterSelection），
					   属于极端兜底——正常情况下永远走上面的 select()。 */
					var radio = radios[i];
					if (radio) { try { radio.click(); } catch (err) { /* 忽略 */ } }
				}
			}

			/**
			 * 直接调用 ModelSelect 的 select() 应用档位。
			 * 从菜单节点上的 React fiber 里取组件的 props 与当前选择。
			 * 返回 true 表示调用成功。
			 */
			function submitEffort(idx) {
				var menu = root.closest("[role='menu']");
				if (!menu) return false;
				try {
					var f = findModelSelectFiber(menu);
					if (!f || typeof f.memoizedProps.select !== "function") return false;
					var cur = readHostSelection(f);
					if (!cur) return false;
					var id = effortIdOf(radios, idx, f, cur);
					var sel = { provider: cur.provider, model: cur.model };
					if (id !== null) sel.reasoningEffort = id;
					f.memoizedProps.select(sel);
					return true;
				} catch (err) {
					return false;
				}
			}

			/**
			 * 第 idx 个档位对应的 effort id。
			 * 优先读宿主自己渲染出来的 radio 上的属性；读不到就按序号映射。
			 */
			function effortIdOf(radiosList, idx, fiber, cur) {
				var r = radiosList[idx];
				if (!r) return null;
				/* 首选：从宿主自己的 groups 里读这个模型的真实档位 id 列表。
				   比按标签猜可靠（标签可能被本地化，id 不会）。 */
				try {
					var sel = cur || readHostSelection(fiber || findModelSelectFiber(root.closest("[role='menu']")));
					var groups = sel && sel.groups;
					if (groups) {
						for (var gi = 0; gi < groups.length; gi++) {
							var g = groups[gi];
							if (!g || g.id !== sel.provider) continue;
							for (var mi = 0; mi < (g.models || []).length; mi++) {
								var mo = g.models[mi];
								if (!mo || mo.id !== sel.model) continue;
								var effs = mo.reasoning && mo.reasoning.efforts;
								if (effs && effs.length) {
									/* ⭐ 首选：按**档位名**对齐。
									   0.3.0 起 DeepSeek 官方渠道会把 "off" 档过滤掉
									   （OFF_HIDDEN_PROVIDERS），radio 列表比 efforts 少一项，
									   按序号硬减 offset 会整体错位 —— 拖到 Max 实际提交的是
									   Low 的 id（真机现象：滑杆动了，档位没变）。
									   宿主渲染的名字就是 efforts[].name，直接按名字找最稳。 */
									var want = labelOf(radiosList[idx]).trim();
									var byName = null;
									for (var ei = 0; ei < effs.length; ei++) {
										var en = String((effs[ei] && effs[ei].name) || "").trim();
										if (en && en === want) { byName = effs[ei]; break; }
									}
									if (!byName) {
										for (var ej = 0; ej < effs.length; ej++) {
											var en2 = String((effs[ej] && effs[ej].name) || "").trim();
											if (en2 && en2.toLowerCase() === want.toLowerCase()) { byName = effs[ej]; break; }
										}
									}
									if (byName && byName.id !== undefined) return byName.id;
									/* 名字对不上（本地化/自定义档位）→ 退回按序号对齐。 */
									var offset = radiosList.length - effs.length;
									var ii = idx - (offset > 0 ? offset : 0);
									if (ii >= 0 && ii < effs.length) return effs[ii].id;
									/* ⚠️ 选中行落在「provider 默认」区（ii<0）或超出档位列表 →
									   返回 null = 提交时不带 reasoningEffort（宿主自己就会应用
									   该模型的默认档）。绝不能落到下面的按标签猜：宿主渲染的
									   「Default」行 effort 本来就是 undefined，猜成字符串
									   "default" 提交出去，宿主直接报 model-unavailable:
									   does not support reasoning effort "default"（真机截图：
									   Ling 3.0 只有 low/xhigh/max 三档，第一行叫 Default）。 */
									return null;
								}
							}
						}
					}
				} catch (err) { /* 忽略 */ }
				/* 兜底：档位名小写（Off/Low/High/Max → off/low/high/max）。
				   ⚠️ 但宿主自己渲染的「Default」行没有对应的 effort id ——
				   把它猜成字符串 "default" 提交，宿主必拒（真机踩过）。 */
				var txt = labelOf(radios[idx]).trim();
				if (/^(default|provider default|provider默认|默认)$/i.test(txt)) return null;
				return txt.toLowerCase() || null;
			}

			/* 轨道几何缓存：拖动期间轨道不会动，量一次就够。
			   每帧都 getBoundingClientRect 会造成强制同步布局（实测 7.57 次/移动）。 */
			var geo = null;
			var travelPx = 0;
			/* 滑钮的**实测**宽度（offsetWidth）。写死角 22 会在真机上出错：
			   填色盖到「位置 + 22」而滑钮右缘在「位置 + 实际宽」，差多少就露多少灰边
			   （用户反馈：最右档时右边还是没填满）。 */
			var knobW = 22;
			function measureGeo() {
				var r = track.getBoundingClientRect();
				/* 行程用**布局宽度** offsetWidth：菜单若用 transform:scale 做打开动画，
				   getBoundingClientRect().width 量到的是缩放后的屏幕宽度（偏小），
				   而 transform 不改布局盒、ResizeObserver 不会补量 —— travel 就永久偏小，
				   最右档填色右端露一截缝，直到下次拖动重量才修好（用户截图）。
				   left 仍取屏幕坐标（指针命中要用），按下时动画早已结束，两者一致。 */
				var layoutW = track.offsetWidth || r.width;
				geo = layoutW > 0 ? { left: r.left, width: layoutW } : null;
				root.__dshpGeo = geo;      /* 供 pointerBridge / hover 标签联动复用 */
				/* 行程（px）算好给 CSS 用：calc() 不支持 var*var，
				   所以位移一律由 JS 算成 px 写进 --dshp-x。 */
				if (geo) {
					var kw2 = knob.offsetWidth || 22;   /* 同上：不能用 getBoundingClientRect */
					knobW = kw2;
					var want = Math.max(0, geo.width - kw2);
					/* ⚠️ 只在变化时写，并且**必须真的更新**：
					   菜单是分帧长出来的，早期量到的宽度偏小（实测 185.36 vs 应有 194），
					   如果这里不校正，滑钮走的距离就比手指少，越往右偏差越大。 */
					if (Math.abs(want - travelPx) > 0.5) {
						travelPx = want;
						root.style.setProperty("--dshp-travel", travelPx + "px");
						/* 粒子总行程 = 轨道宽度（恒定量，见 keyframes 注释）。 */
						root.style.setProperty("--dshp-trackW", (travelPx + (knobW || 22)) + "px");
						root.style.setProperty("--dshp-x", (travelPx * preview / Math.max(1, radios.length - 1)) + "px");
						writeFill(travelPx * preview / Math.max(1, radios.length - 1));
					}
				}
				return geo;
			}
			/** 把 0~1 的进度写成滑钮的像素位移（CSS 只做读取）。 */
			function writePos(f) {
				root.style.setProperty("--dshp-t", String(f));
				root.style.setProperty("--dshp-x", (travelPx * f) + "px");
				writeFill(travelPx * f);
			}
			/**
			 * 填色：右端写到滑钮**圆心**（= 滑钮左位置 + 半个钮宽）。
			 *
			 * ⚠️ 为什么是圆心而不是右缘（用户截图：最低档时蓝色从滑钮右肩露出来）：
			 *   滑钮是圆（直径 22 > 轨道高 20），圆在上下边缘处向内收，
			 *   而 scaleX 把填色条右端压成**直边**。填到右缘时，那条直边在
			 *   上下边缘处超出了圆的收边范围 → 蓝色从滑钮右肩探出来。
			 *   填到圆心：圆心处圆刚好盖满轨道高度，直边永远藏在钮最宽处底下，
			 *   任何档位都不露。这也是标准滑杆的填色几何。
			 *   最高档是例外：那里 x=行程，圆心在 full−11，若不补满会在右端留一截
			 *   空轨道（用户反馈过的「没填满」）——所以最右档吸附到整宽，
			 *   圆角由裁剪层负责，滑钮左半仍盖住那条圆头收边。
			 * 表达分两路：--dshp-fillW（px，给粒子裁剪层）与 --dshp-sx（0~1 缩放比，
			 * 给填色条的 scaleX）。填色走 scaleX 而不是 width，是为了和滑钮的
			 * translateX 同走合成器 —— 宿主重渲染饿主线程时两者一起被推后，
			 * 不会一个到位一个滞后（「填充跑到滑钮前面」的根治）。
			 */
			function writeBevel(sx) {
				if (!bevel) return;
				/* 反缩放 = 1/sx：填色被 scaleX(sx) 横向拉过，边光的像素厚度要除以同一个
				   系数才还原成恒定 1px（不夹下限的话 sx 很小时会算出巨大倍数）。 */
				var inv = String(1 / Math.max(sx, 0.02));
				bevel.style.transform = "scaleX(" + inv + ")";
				/* 颗粒层同理：不反缩放的话，窄填色里颗粒会被压成一团。 */
				if (mesh) mesh.style.transform = "scaleX(" + inv + ")";
			}
			function writeFill(x) {
				var kw = knobW || 22;
				var full = travelPx + kw;         /* = 轨道宽度 */
				if (full <= 0) {
					root.style.setProperty("--dshp-fillW", "0px");
					root.style.setProperty("--dshp-sx", "0");
					writeBevel(0);
					return;
				}
				var right = Math.min(x + kw / 2, full);   /* 圆心 */
				/* 位置已经在最右端：直接写满（浮点误差也不该露一条底色）。 */
				if (x >= travelPx - 0.5) right = full;
				root.style.setProperty("--dshp-fillW", right + "px");
				var sx = right / full;
				root.style.setProperty("--dshp-sx", String(sx));
				writeBevel(sx);
			}
			/**
			 * 连续的 0~1 位置（不做整数吸附）——拖动时用它，滑钮才跟手不跳。
			 *
			 * ⚠️ 必须按「滑钮可用区间」归一化，不能用整条轨道宽度：
			 *   滑钮直径 22px，它只能从 (left + 11) 走到 (right - 11)，
			 *   而 CSS 里的位移是 travel * t（travel = 轨道宽 - 22）。
			 *   用整宽算会让手指与滑钮越靠两端偏差越大（实测起点 +22px、终点 -43px）。
			 */
			function fracAt(clientX) {
				var g = geo || measureGeo();
				if (!g) return null;
				/* ⚠️ 用实测滑钮宽（knobW），不写死 22：与 measureGeo/writeFill 同一口径。
				   写死时一旦实际宽度不是 22，落点换算和滑钮行程就对不上。 */
				var kw = knobW || 22;
				var travel = g.width - kw;          /* 滑钮可移动距离 */
				if (travel <= 0) return 0;
				var t = (clientX - g.left - kw / 2) / travel;
				return t < 0 ? 0 : t > 1 ? 1 : t;
			}
			track.addEventListener("pointerdown", function (ev) {
				if (ev.button !== 0) return;
				dragging = true;
				dragMoved = false;
				/* 真人按下 = 用户动过滑杆。没有这行，syncLabelsTo 里的
				   userTouched 永远为 false，「进入最高档」的绽放一次都不会放。 */
				userTouched = true;
				/* ⚠️ 按下先关掉「重开菜单顶住宿主默认档」的 3 秒窗口（pickedUntil）。
				   这个窗口是**上一次提交**留下的，里面的 pickedIndex 还是旧档。
				   窗口没关就再次拖动时：拖动每跨一档 pickedIndex 跟手指走，
				   而宿主的 aria-checked 要等异步往返才落地 —— 扫描轮一看
				   「两者不符」就调 applyPicked 把滑杆 paint 吸附到刻度，
				   守护表同时也在按 pickedIndex 写位置 —— 滑钮在手指位置和
				   最近刻度之间来回弹：就是用户反馈的「选完一档再滑动时按钮闪烁」。
				   按下即关窗：窗口化的写入（applyPicked / 守护表 / settled 回写）
				   全部让路给手势；松手提交时按新档重新开窗。 */
				pickedIndex = null;
				pickedUntil = 0;   /* 整扇窗口关掉，不只是清值：pointermove 会把 pickedIndex
								    重新写成手指所在档，窗口若还开着，扫描轮照样会拿它
								    跟宿主的旧档比 → 吸附。关闭后 wantIdx 回落成宿主档，
								    applyPicked 自然不再触发。 */
				/* 守护表也在按上一档写标签与位置：用户既然重新上手，立刻停表
				   （它自己的循环里也查 dragging，这里是掐掉表本身，别再空跑）。 */
				if (sliderGuardTimer) stopGuard();
				try { track.setPointerCapture(ev.pointerId); } catch (err) { /* 老浏览器忽略 */ }
				/* ⚠️ 按下只"握起"，**不要**立刻 paint、也不要立刻切到拖动模式：
				   以前按下就 paintFrac + 关掉过渡，滑钮是**瞬移**到按下点的——
				   点一下看着很硬（用户反馈"点击动画太硬"）。
				   现在：按下只给按压反馈（滑钮微微放大），位置等松手时
				   带过渡滑过去；真开始拖了才在第一次 move 切到"跟手模式"。 */
				root.classList.add("dshp-sliderPressed");
				measureGeo();   /* 按下时量一次，整个拖动过程复用（避免每帧读布局） */
				ev.preventDefault();
			});
			track.addEventListener("pointermove", function (ev) {
				if (!dragging) return;
				var f = fracAt(ev.clientX);
				if (f === null) return;
				/* 真的在拖了：切到跟手模式 —— 过渡关掉，位置逐帧跟手指走。 */
				if (!dragMoved) {
					dragMoved = true;
					root.classList.remove("dshp-sliderPressed");
					root.classList.add("dshp-sliderActive");
				}
				/* 每帧只做一次位置写入（合成层属性），跨档时才更新文字与刻点。 */
				writePos(f);
				var idx = Math.round(f * (radios.length - 1));
				if (idx !== preview) {
					preview = idx;
					pickedIndex = idx;   /* 守护定时器读它，保持同步 */
					syncLabelsTo(idx);
				}
			});
			/* 进最高档那一次的「绽放」：两层环错开 130ms 向外散开并淡出，
		   滑钮同时散一圈紫白涟漪。
		   ⚠️ 滑钮自己的动效走 box-shadow，**不碰 transform**：它的 transform 归
		      位置过渡管（translateX），动画一旦接管就会和拖动/落位打架 ——
		      之前「拖动瞬移」「滑不到底」全是从这里来的（实测确认过）。 */
			function fireBurst() {
				if (current.fx === false) return;
				if (typeof knob.animate !== "function") return;
				try {
					if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
				} catch (err) { /* 忽略 */ }
				var rings = knob.children;
				for (var ri = 0; ri < rings.length; ri++) {
					try {
						rings[ri].animate([
							{ transform: "scale(.5)", opacity: 0 },
							{ transform: "scale(1.05)", opacity: .9, offset: .35 },
							{ transform: "scale(1.55)", opacity: 0 }],
							{ duration: 660, delay: ri * 130, easing: "cubic-bezier(.2,.6,.3,1)" });
					} catch (err) { /* 老浏览器：不放绽放也不影响选档 */ }
				}
				try {
					knob.animate([
						{ boxShadow: "0 1px 3px rgba(0,0,0,.28),0 0 0 1px rgba(0,0,0,.06),0 0 0 0 rgba(139,92,246,.6)" },
						{ boxShadow: "0 1px 3px rgba(0,0,0,.28),0 0 0 1px rgba(0,0,0,.06),0 0 14px 10px rgba(139,92,246,0)" }],
						{ duration: 640, easing: "cubic-bezier(.2,.7,.3,1)" });
				} catch (err) { /* 同上 */ }
			}
			function endDrag(ev) {
				if (!dragging) return;
				dragging = false;
				root.classList.remove("dshp-sliderActive");
				root.classList.remove("dshp-sliderPressed");
				try { track.releasePointerCapture(ev.pointerId); } catch (err) { /* 同上 */ }
				var f = ev && typeof ev.clientX === "number" ? fracAt(ev.clientX) : null;
				geo = null;   /* 下次按下重新量 */
				var target = f === null ? preview : Math.round(f * (radios.length - 1));
				/* ⚠️ index 是"当前生效的档位"，提交后必须跟着更新。
				   以前它初始化后就再没变过，导致连续拖动时
				   target !== index 的判断一直拿第一次的档位比，
				   于是"拖回原档"不提交、该提交的又漏掉，宿主状态和滑杆对不上。 */
				if (target !== index) {
					/* ⚠️ 顺序要紧：先 commit 再 paint。
					   以前是先 paint（启动 260ms 过渡）再 commit，
					   commit 会让宿主重渲染、把位置重置回旧档，
					   两者打架就是"点击切换会闪一下"（拖动时因为位置已经连续更新过，
					   所以看不出这个问题）。
					   改成先提交：等宿主状态落地后，再让位置平滑跟到目标档。 */
					index = target;      /* 立刻记为当前档，后续比较才正确 */
					commit(target);      /* 先真正应用 */
					paint(target);       /* 再让视觉平滑跟上（此时不会被打断） */
				} else {
					/* 原地松手（点在同一档、或没跨档的轻点）：没有提交，续窗。 */
					renewPickedWindow();
					paint(index);        /* 原地松手：平滑回位 */
				}
			}
			track.addEventListener("pointerup", endDrag);
			/* 手势结束、但没走到正常的"跨档提交"或"原地松手"时也要收尾。两种来源：
			   ① pointercancel：系统取消了这次手势（例如宿主抢走了指针）；
			   ② lostpointercapture：我们按下时 setPointerCapture 了，React 中途把我们
			      摘下/重排时浏览器只发这个 —— 不接就等于 dragging 与按压类名永远留着，
			      滑钮卡在放大态，扫描轮的 isDragging 护栏还会一直误判"用户正拖着"。
			   两者语义一致：不提交、按当前档续窗（见踩坑 #20）。
			   ⚠️ 正常 pointerup 里已 releasePointerCapture，浏览器随后补发一个
			      lostpointercapture —— dragging 已 false，靠下面的守卫空转，别重复续窗。 */
			function endGestureWithoutCommit() {
				if (!dragging) return;
				dragging = false;
				root.classList.remove("dshp-sliderActive");
				root.classList.remove("dshp-sliderPressed");
				geo = null;              /* 手势作废，下次按下重新量 */
				renewPickedWindow();     /* 没提交就结束的手势同样要续窗 */
				paint(index);
			}
			track.addEventListener("pointercancel", endGestureWithoutCommit);
			track.addEventListener("lostpointercapture", endGestureWithoutCommit);

			root.addEventListener("keydown", function (ev) {
				/* ⚠️ 关于 Esc：
				   宿主自己的 Esc 有两个层级——第一次「退回上一层」，再按才「关闭菜单」。
				   我们**不能** stopPropagation 拦掉它：那样宿主的关闭逻辑收不到事件，
				   菜单会永远关不掉（真机回归：Esc 完全失效、灰框也进不去列表，
				   因为 openModelList 正是靠派发 Escape 来切换的）。
				   正确做法：让事件照常冒泡给宿主，我们只在它「退回上一层」之后
				   补一次 Escape，确保一次按键就把菜单关干净。 */
				if (ev.key === "Escape") {
					/* 交给全局的 Esc 接管（armEscClose）：它会在宿主"退回上一层"
					   之后补一次 Esc，并顺带压住自动推进 —— 三者都在一处，
					   不再散在滑杆里各管一段。这里只放行，不拦事件。 */
					return;
				}
				var next = null;
				if (ev.key === "ArrowRight" || ev.key === "ArrowUp") next = Math.min(radios.length - 1, index + 1);
				else if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") next = Math.max(0, index - 1);
				else if (ev.key === "Home") next = 0;
				else if (ev.key === "End") next = radios.length - 1;
				if (next === null || next === index) return;
				ev.preventDefault();
				ev.stopPropagation();
				userTouched = true;   /* 键盘换档同样是用户操作，纳入绽放条件 */
				index = next;
				paint(next);
				commit(next);
			});
			/* 点滑杆本身（不是拖动）不该触发菜单里的其它行为 */
			root.addEventListener("click", function (ev) { ev.stopPropagation(); });

			/* 触发器现在保留宿主自己的「模型名 + 档位 + 箭头」，
			   这里只做旧版文案覆盖层的清理（热更新残留）。 */
			relabelTrigger();

			/* ⚠️ 初次定位不带走过渡：以前是先 paint（这时还没量到轨道宽度，
			   --dshp-x 是 0）再靠 measure 校正，于是每次打开菜单滑钮都先从
			   最左边滑过来一下 —— 用户看到的就是"滑杆不稳"。先挂 dshp-first
			   把过渡关掉，等定位/连续几帧的宽度校正做完再放开。 */
			root.classList.add("dshp-first");
			paint(index);
			radios[0].parentNode.insertBefore(root, radios[0]);
			/* 标记"这一页是等级页"：CSS 靠它把四个选项行收起来（与参考实现一致）。 */
			/* 行程用 px 变量驱动（ResizeObserver 量一次），这样滑钮的位移是纯合成，
			   不用每帧改 left/width 触发重排 —— 拖起来才跟手。 */
			function measure() {
				/* 同上：轨道宽度取 offsetWidth（布局宽度），免疫菜单的 transform 打开动画，
				   否则在动画中途装上会把 travel 量小、最右档右边留缝。 */
				var w = track.offsetWidth;
				if (w <= 0) return;
				/* ⚠️ 必须用 offsetWidth（布局宽度），不能用 getBoundingClientRect：
				   拖动时滑钮有 scale:1.12，getBoundingClientRect 会返回放大后的 24.6px，
				   于是 travel 变小、滑钮跟不上手指（实测偏差线性到 20px）。 */
				var kw = knob.offsetWidth || 22;
				knobW = kw;
				var want = Math.max(0, w - kw);
				/* ⚠️ 只在值真的变化时写：连续几帧重复写同一个值会**反复重启 CSS 过渡**，
				   滑钮要 600ms 以上才到位（测试实测）。 */
				var changed = Math.abs(want - travelPx) > 0.5;
				if (changed) {
					travelPx = want;
					root.style.setProperty("--dshp-travel", travelPx + "px");
					/* 同上：粒子行程绑恒定的轨道宽度。 */
					root.style.setProperty("--dshp-trackW", (travelPx + (knobW || 22)) + "px");
				}
				/* 交接期先落在「上一任滑行的当前位置」，dshp-first 还开着、
				   没有过渡 → 本节点第一帧就画在半途，不会先闪到最左或终点。 */
				/* ⚠️ 拖动中途被 ResizeObserver 触发时（宿主重渲染改了轨道宽度），
				   必须按**连续位置**（--dshp-t，手指说了算）重算，不能用 preview：
				   preview 是整数刻度，拿它写 --dshp-x 等于把跟手的滑钮吸附回刻度 ——
				   行程又变了必须重写 px（--dshp-x 是绝对像素），所以这里改的是
				   「用哪个比例」，不是「要不要写」。 */
				var fracNow;
				if (handoverPending) fracNow = flightFrac(handover);
				else if (dragging || root.classList.contains("dshp-sliderPressed") ||
					root.classList.contains("dshp-sliderActive")) {
					var tv = parseFloat(root.style.getPropertyValue("--dshp-t"));
					fracNow = isFinite(tv) ? tv : preview / Math.max(1, radios.length - 1);
				} else {
					fracNow = preview / Math.max(1, radios.length - 1);
				}
				var wantX = (travelPx * fracNow) + "px";
				/* 首次也要写（初始 --dshp-x 是空串，比较会误判为"相同"）。 */
				/* ⚠️ 行程（travel）变化时**也必须**重写填色比例：填色的分母就是
				   行程。以前只在 --dshp-x 变化时才写，于是"行程量到了、位置却没变"
				   的那一帧会留下安装时的旧比例（=1）—— 表现就是**滑钮在最左边、
				   填色却铺满整条轨道**（用户截图确认）。 */
				if (changed || root.style.getPropertyValue("--dshp-x") !== wantX) {
					root.style.setProperty("--dshp-x", wantX);
					writeFill(travelPx * fracNow);
				}
			}
			measure();
			/* 菜单是分帧长出来的：连续几帧各量一次，直到宽度稳定。
			   只在宽度变化时才真的写变量，避免反复重启过渡。 */
			(function settle(n) {
				if (n <= 0) return;
				if (typeof requestAnimationFrame !== "function") return;
				requestAnimationFrame(function () {
					var beforeW = travelPx;
					measure();
					/* 宽度已稳定（与上一帧相同）且有 ResizeObserver 兜底 → 提前收工。
					   以前不管稳没稳都连量 6 帧（每帧 offsetWidth 强制布局）——
					   一次安装就是 8 次 layout，点一下菜单的卡顿感有它一份。 */
					if (typeof ResizeObserver === "function" && travelPx === beforeW) return;
					settle(n - 1);
				});
			})(6);
			if (typeof ResizeObserver === "function") {
				/* 轨道尺寸变了就作废几何缓存（下次取用时重新量）。 */
				try {
					sliderRo = new ResizeObserver(function () { measure(); geo = null; });
					sliderRo.observe(track);
				} catch (err) { sliderRo = null; /* 不支持就算了，measure 仍在 */ }
			}
			/* 首帧宽度可能还是 0（菜单刚插进来），下一帧再量一次。 */
			if (typeof requestAnimationFrame === "function" && typeof ResizeObserver !== "function") requestAnimationFrame(measure);
			/* 放开过渡的时机：非交接是「两帧定位稳定」；交接则要等 measure 把本节点
			   钉到上一任滑行的实时位置之后，再在同一帧改投目标档 —— 剩余滑行交回
			   CSS 的 380ms 曲线（与其它换档完全一致），用户接得上，不重放、不加速、
			   不瞬移。dshp-first 期间 measure 每帧都会重新钉（flight 还在走）。 */
			function releaseHandover() {
				if (handoverPending) {
					/* 用户在这两帧里已经上手（按住/拖动）：位置归手势管，
					   交接直接作废，别用 paint 去抢跟手位置。 */
					if (dragging || root.classList.contains("dshp-sliderPressed") ||
						root.classList.contains("dshp-sliderActive")) {
						handoverPending = false; handover = null; sliderFlight = null;
						root.classList.remove("dshp-first");
						return;
					}
					var fNow = flightFrac(handover);
					/* 补完段用「这条飞行剩下的时间」：整段 380ms 重放会显得慢半拍，
					   剩余时长才和上一任的节奏连得上。下限 80ms：太短就成了瞬移。 */
					var rem = (handover.dur || FLIGHT_DUR) - (Date.now() - handover.at);
					/* 下限 80ms：再短就接近瞬移，接不上了。 */
					var seg = Math.max(80, rem);
					handoverPending = false;
					handover = null;
					sliderFlight = null;
					root.style.setProperty("--dshp-dur", seg + "ms");
					root.classList.remove("dshp-first");
					/* 上一帧 measure 已把 --dshp-x 钉在半途（这就是过渡的起点）；
					   这里补写 --dshp-t 对齐：curFrac/recordFlight 读的是 t，
					   不补的话起点会被记成安装 paint 写的终点值。 */
					writePos(fNow);
					paint(index);   /* 过渡刚放开：从半途滑向目标档 */
					/* 补完段（seg 毫秒）跑完立刻收回时长变量：
					   ⚠️ 不能再按满 380ms 去等 —— 那段里用户如果又换了一档，
					   会被这个"短时长"污染，表现就是用户反馈的"切换动画有时很快"。 */
					setTimeout(function () {
						try { root.style.removeProperty("--dshp-dur"); } catch (err) { /* 忽略 */ }
					}, seg + 40);
					return;
				}
				root.classList.remove("dshp-first");
			}
			if (typeof requestAnimationFrame === "function") {
				requestAnimationFrame(function () {
					requestAnimationFrame(releaseHandover);
				});
			} else {
				releaseHandover();
			}
			/* 给增强器一个把 index 对齐到宿主真实档位的钩子。 */
			root.__dshpSyncIndex = function (i) {
				if (typeof i !== "number" || i < 0) return;
				if (i === index) return;
				index = i;
				preview = i;
				/* 标记为程序对齐：这里的档位变化不是用户滑出来的，
				   不该触发「进入最高档」的绽放。 */
				programSync = true;
				try { paint(i); } finally { programSync = false; }
				maxShown = (maxIndex >= 0 && i === maxIndex);
			};
			root.dataset.dshpWired = "1";
			return root;
		}

		/** 菜单是 React 渲染的：被重建就把滑杆补回去。 */
		function installMenus() {
			if (typeof document === "undefined") return function () {};
			var mo = null;
			var moSleeping = false;
			/* 见过菜单之后才允许睡眠：首次 pointerdown 之后的 rAF 扫描如果
			   赶在 click 之前跑（菜单那时还没长出来），睡下去就看不到这第一次的菜单了。 */
			var moHadMenu = false;
			/* ⚠️ 触发器文案观察器也要存引用：它以前是"造出来就没人管"的，
			   claimMenus 顶掉旧实例时只断主观察器，这个每热更新一次就泄漏一个
			   （连同 relabelTrigger 闭包），正是"重建一次多留一个 → 越用越卡"的来源。 */
			var triggerMo = null;
			var armed = false;
			function scan() {
				/* 滑杆被关掉（window.dshUiPolish.setSlider(false)）之后，
				   任何**已经在队列里**的补扫都不许再动手 —— 否则关掉之后
				   还会替用户推一次菜单（真机/复刻都验证过：关掉后菜单自己进了档位页）。 */
				if (!sliderOn) return;
				/* ⚠️ 平时必须是零成本：App 启动时 DOM 会变动成千上万次，
				   这个回调每次都会被叫到。以前它每次都排两个 setTimeout、还全文档查询，
				   结果把渲染进程拖死、启动超时（真机上表现为"53 个条目没有激活"、
				   正在初始化的 locale 被判成 failed）。所以先做一次廉价判断，早退。 */
				/* ⚠️ 自触发保护：enhanceModelMenu 每轮都会写 DOM（插 head、移动焦点、
				   加 class），这些变动又会被主 observer 看到 → 再触发一轮扫描，
				   扫描自己喂自己就永远停不下来（真机反馈：还是会卡）。
				   这里直接挡掉重入，扫描期间不接受新的一轮。 */
				if (selfScanning) return;
				selfScanning = true;
				/* ⚠️ 卡死的根治办法：扫描期间把观察器**摘下来**。
				   enhanceModelMenu 每一轮都会写菜单内部（插 head、移焦点、加 class），
				   这些自写变动会被主 observer 看到 → 又触发一轮扫描 → 再写 → 死循环。
				   之前用「setTimeout 延后放行标志位」来挡，结果把**我们自己点击后
				   React 切到档位页**那一批变动也一起吞掉了 —— 那批正是要装滑杆的，
				   于是菜单永远停在原生 Default/Low/High/Max（真机回归）。
				   现在改成：扫描期间 disconnect + takeRecords() 丢掉自写记录，
				   扫描结束立刻重连并**同步**放行。外部真实变动（开/关菜单、
				   React 自己的重渲染）照常触发扫描，自己的写入一条都不会回流。 */
				if (mo) { try { mo.disconnect(); } catch (err) { /* 忽略 */ } }
				try {
					scanOnce();
				} catch (err) {
					/* 增强失败绝不能把标志卡住，否则整个插件彻底不动了。 */
				} finally {
					if (mo) {
						/* 丢掉扫描期间攒下的记录：它们全是这一轮自己写的。 */
						try { mo.takeRecords(); } catch (err) { /* 忽略 */ }
						attachMo();
					}
					selfScanning = false;
					/* 菜单不在 → 让主观察器睡：平常聊天 DOM 每秒几十次变动，
					   每条都要过 mutationTouchesMenu —— 白耗电。下次 pointerdown/keydown
					   会立刻叫醒它（菜单只可能由这样的交互打开）。
					   ⚠️ 必须**见过菜单之后**才睡（moHadMenu）：首次 pointerdown 的
					   rAF 扫描可能跑在 click 前面，那时菜单还没长出来 —— 一睡就漏掉
					   这第一次的菜单，用户第一次点只会看到宿主原生两行页。 */
					var visNow = visibleMenu();
					if (mo && visNow) moHadMenu = true;
					else if (mo && moHadMenu) sleepMo();
				}
			}
			/** 把观察器重新挂上（scan 期间会临时摘下，见那里的注释）。 */
			function attachMo() {
				if (!mo) return;
				var target = document.body || document.documentElement || null;
				if (!target) return;
				try { mo.observe(target, { childList: true, subtree: true }); moSleeping = false; } catch (err) { /* 忽略 */ }
			}
			/** 没菜单时断掉主观察器（省电）；wakeMo 会在下次 pointerdown/keydown 叫醒。 */
			function sleepMo() {
				if (!mo || moSleeping) return;
				try { mo.disconnect(); } catch (err) { /* 忽略 */ }
				moSleeping = true;
			}
			function wakeMo() { if (mo && moSleeping) attachMo(); }
			/** 真正干活的扫描。调用方（scan）已经处理好自触发保护。 */
			function scanOnce() {
				/* ⚠️ 启动时宿主里藏着好几个隐藏的 [role='menu']（设置引导、
				   侧栏抽屉等）。以前只要有 role=menu 就干活，结果在 React 渲染中途
				   去改/点它们 -> React #200（挂载容器丢失）-> 整页白掉（真机实测）。
				   所以：一要用户交互过，二只认**真的可见**的菜单。 */
				if (!userInteracted) return;
				/* 放在下面那句"没菜单就 return"之前：即使菜单已经关掉，
				   也要把旧版触发器覆盖层清干净。 */
				relabelTrigger();
				var menus = [];
				var vm0 = visibleMenu();      /* 带缓存：只量一个节点，不再遍历全部 [role=menu] */
				if (vm0) menus.push(vm0);
				var sliders = document.querySelectorAll("." + SLIDER_CLASS);
				if (!menus.length && !sliders.length) return;
				/* 先清孤儿：React 重建菜单时，我插的滑杆/模型行可能被留在菜单外面。
				   ⚠️ 跳过淡出残影（.dshp-ghost）里的克隆滑杆/模型行：残影已剥掉
				   role=menu，不跳过的话它会被当孤儿立刻删掉 —— 淡出时滑杆先没了，
				   只剩个空壳在淡。残影自己会在 180ms 后随整块一起被移除。 */
				var orphans = sliders;
				for (var k = 0; k < orphans.length; k++) {
					if (orphans[k].closest(".dshp-ghost")) continue;
					if (!orphans[k].closest("[role='menu']")) orphans[k].remove();
				}
				var strayRows = document.querySelectorAll("." + MODEL_ROW_CLASS);
				for (var r = 0; r < strayRows.length; r++) {
					if (strayRows[r].closest(".dshp-ghost")) continue;
					if (!strayRows[r].closest("[role='menu']")) strayRows[r].remove();
				}
				for (var i = 0; i < menus.length; i++) enhanceModelMenu(menus[i]);
				/* 模型列表页：给每个模型项挂"选中后流转"的钩子。
				   宿主"选中即关菜单"，用户要求选完如果新模型有推理档位，
				   要自然过渡到滑杆页——afterModelPicked 负责把它拉回来并推进。 */
				for (var i2 = 0; i2 < menus.length; i2++) {
					hookModelPicks(menus[i2]);
				}
				/* 兜底：扫完之后，**任何不在等级页**的菜单都不该留着档位标记。
				   模型列表页是另一套 DOM（带搜索框），如果宿主复用了同一个菜单节点、
				   而增强器那一轮没走到清理分支，档位就会残留在列表顶部（用户截图确认）。
				   这里无条件再清一遍，成本极低。 */
				for (var c2 = 0; c2 < menus.length; c2++) {
					var mm = menus[c2];
					if (mm.classList.contains("dshp-levelPage")) continue;
					var sl2 = mm.querySelectorAll("." + SLIDER_CLASS);
					for (var s2 = 0; s2 < sl2.length; s2++) sl2[s2].remove();
					var hd2 = mm.querySelectorAll("." + HEAD_CLASS);
					for (var h2 = 0; h2 < hd2.length; h2++) hd2[h2].remove();
					var lb2 = mm.querySelectorAll("." + LEVEL_LABEL_CLASS);
					for (var l2 = 0; l2 < lb2.length; l2++) lb2[l2].remove();
					var mr2 = mm.querySelectorAll("." + MODEL_ROW_CLASS);
					for (var m2 = 0; m2 < mr2.length; m2++) mr2[m2].remove();
					var ts2 = mm.querySelectorAll("." + TEAM_SWITCH_CLASS);
					for (var t2 = 0; t2 < ts2.length; t2++) ts2[t2].remove();
				}
				/* ⚠️ 0.3.0 起模型列表页的外壳是 role="group"（真正的列表是它里面
				   那一层 role="menu"），而扫描只拿得到内层列表 —— 上面那段清理
				   碰不到**外壳**上我们自己打的标记。真机表现：模型列表顶部还挂着
				   一行蓝色的「High」，列表也被 .dshp-levelPage 的样式挤成窄条。
				   这里对所有菜单外壳兜底：只要已经是模型列表（外壳是 group / 有搜索框），
				   就把我们的节点和类全部剥掉。 */
				var shells = document.querySelectorAll("[data-menu-material]");
				for (var q2 = 0; q2 < shells.length; q2++) {
					var sh = shells[q2];
					if (!sh.classList.contains("dshp-levelPage") && !sh.querySelector("." + HEAD_CLASS)) continue;
					var isList = sh.getAttribute("role") === "group" || !!sh.querySelector("[role='searchbox']");
					if (!isList) continue;
					clearOurNodes(sh);
				}
			}
			function scanBurst() {
				scan();
				/* 只有真的开着菜单时才补扫——没菜单时一次定时器都不排。
				   而且同一时刻只允许一个待执行的补扫，避免 DOM 连续变动时堆积。 */
				if (typeof document === "undefined" || !visibleMenu()) return;
				/* 菜单开着 = 自检开启：万一这一轮扫描被吞掉（时序竞态），
				   150ms 后还会自己回来把它装上。见 startWatch 的注释。 */
				startWatch();
				if (burstPending) return;
				burstPending = true;
				var run = function () { burstPending = false; scan(); };
				if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
				else if (typeof setTimeout === "function") setTimeout(run, 60);
			}
			/**
			 * 菜单开着时的低频自检（兜底，防时序竞态）。
			 *
			 * ⚠️ 为什么必须有：增强只跑在"观察到 DOM 变动"这一刻。可 mutation
			 * 回调是微任务、补扫是 rAF，两者谁先谁后没有保证；只要那一轮扫描
			 * 恰好落在"上一轮还没放行"的窗口里，它就被整个丢掉，而且不会再有
			 * 人来补 —— 表现就是菜单停在原生列表、滑杆完全不出现（真机回归）。
			 * 与其和时序搏斗，不如开菜单期间每 150ms 自检一次：装了就是幂等的
			 * 空转，没装就补上。菜单一关、连续几次没菜单就自行停表。
			 */
			var watchTimer = null;
			var watchMiss = 0;
			var watchPending = 0;
			var watchQuiet = 0;
			function startWatch() {
				if (watchTimer) return;
				watchTimer = setInterval(function () {
					if (typeof document === "undefined") return;
					var visible = visibleMenu();     /* 只调一次（每次都要量矩形） */
					if (!visible) {
						if (++watchMiss >= 4) stopWatch();
						return;
					}
					watchMiss = 0;
					/* 自检是兜底，不是常驻工作。每 150ms 全量扫描对模型列表页、
					   外来菜单纯属浪费；只在这几种情况下才值得跑一轮：
					   ① 有"看着像档位页但滑杆没接线"的菜单（安装竞态兜底）；
					   ② 上一轮发现过 ①（watchPending>0：连扫几帧确保落地后清零）；
					   ③ 停在档位页但我们的结构不完整（滑杆/灰框丢了 —— 真丢了的话
					      MutationObserver 也会立刻看到，这里只是最后一道网）；
					   ④ 停在模型列表页但还有模型项没挂上选中钩子。
					   ⚠️ 以前 ③ 写成"停在档位页就 need=true"，于是菜单开着的时候
					   每 150ms 全量 scan 一次（scanOnce→enhanceModelMenu…），
					   点一下之后一直有零星主线程占用 —— 用户反馈的"点击有点卡"。 */
					var need = false;
					var sl = visible.querySelector("." + SLIDER_CLASS);
					var pendingSl = !!(sl && sl.dataset.dshpWired !== "1");
					if (pendingSl || watchPending > 0) need = true;
					else {
						var p = paneOf(visible);
						if (p === "effort") {
							need = !sl || !visible.querySelector("." + HEAD_CLASS);
						} else if (p === "model") {
							var items = visible.querySelectorAll("[role='menuitemradio']");
							for (var wi = 0; wi < items.length; wi++) {
								if (items[wi].dataset.dshpPickHooked !== "1") { need = true; break; }
							}
						}
					}
					watchPending = pendingSl ? 3 : 0;
					if (!need) {
						/* 连续 4 个 tick（~600ms）没事可做 → 停表，别每 150ms 空转一次
						   （省电：菜单开着但已稳定时不该再唤醒主线程）。
						   下次 DOM 变动时 scanBurst 仍会 startWatch 重新拉起。 */
						if (++watchQuiet >= 4) stopWatch();
						return;
					}
					watchQuiet = 0;
					scan();
				}, 150);
			}
			function stopWatch() {
				if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
				watchMiss = 0;
				watchPending = 0;
				watchQuiet = 0;
			}
			/* 补扫表的句柄（全局唯一，新的补扫先停旧的）。 */
			var nudgeTimer = null;
			function stopNudge() {
				if (nudgeTimer) { clearInterval(nudgeTimer); nudgeTimer = null; }
			}
			/**
			 * 我们**主动点开档位页**之后的补扫。
			 *
			 * ⚠️ 为什么必须有这一步：那批菜单内容是"我们自己点击"引发的重渲染，
			 * 而扫描期间观察器是摘下来的（防自触发死循环），于是没人来扫它 ——
			 * 结果就是点了「推理等级」却停在原生列表上，滑杆不出现（真机回归）。
			 * 这里在点击后按 60ms 补扫，一旦装上"接好线"的滑杆就立刻停手，
			 * 最多 10 次 ≈ 600ms；菜单被关掉也立刻停手。成本极低、幂等。
			 */
			function nudge() {
				if (nudgeTimer) return;
				var left = 10;
				nudgeTimer = setInterval(function () {
					var sl = document.querySelector("." + SLIDER_CLASS);
					if (sl && sl.dataset.dshpWired === "1") { stopNudge(); return; }
					if (typeof document === "undefined" || !visibleMenu()) { stopNudge(); return; }
					scanBurst();
					if (--left <= 0) stopNudge();
				}, 60);
			}
			/* 暴露给工厂作用域：导航（自动推进 / 点灰框进列表 / 选完模型回流）成功后调用。 */
			nudgeMenu = function () { stopNudge(); nudge(); };
			/**
			 * 只在**用户第一次交互之后**才开始观察 DOM。
			 *
			 * 这是这次把 App 拖垮的根因修法：菜单只可能在点击/按键之后出现，
			 * 启动期间挂着一个 subtree 观察器毫无意义、却要在成千上万次 DOM 变动里
			 * 反复回调。现在启动期间的开销是**零**，第一次 pointerdown/keydown 才武装。
			 */
			function arm() {
				if (armed) return;
				armed = true;
				userInteracted = true;
				/* 触发器文案：宿主每次重渲染都会把它改回模型名，
				   所以挂一个 observer 盯着它，变了就矫正（比轮询省电）。 */
				try {
					var watchBtn = document.querySelector("[data-slot='conversation.input.model'] button");
					if (watchBtn && typeof MutationObserver === "function") {
						triggerMo = new MutationObserver(function () { relabelTrigger(); });
						triggerMo.observe(watchBtn, { childList: true, subtree: true, characterData: true });
					}
				} catch (err) { /* 忽略 */ }
				setTimeout(relabelTrigger, 0);
				/* 也许菜单已经开着（比如热更新后）——但要晚一帧, 让 React 先挂完它自己的事件。 */
				if (typeof requestAnimationFrame === "function") requestAnimationFrame(function () { scanBurst(); });
				else if (typeof setTimeout === "function") setTimeout(scanBurst, 80);
				if (typeof MutationObserver !== "function") return;
				mo = new MutationObserver(function (records) {
					/* 先看这批变动有没有可能长出菜单——没有就直接返回，不做全文档查询。 */
					var maybe = false;
					for (var i = 0; i < records.length && !maybe; i++) {
						var rec = records[i];
						if (mutationTouchesMenu(rec)) maybe = true;
					}
					/* 关闭那一轮：趁节点刚离开文档、矩形还有效，先放淡出残影。
					   放在 scanBurst 之前 —— 残影要抢在"下一帧什么都没了"之前挂上。 */
					if (maybe) { ghostClosedMenus(records); scanBurst(); }
				});
				attachMo();
				/* 观察器睡眠之后，靠这两条（气泡阶段，和 arm 同阶段）把它叫醒：
				   菜单只可能由 pointerdown / keydown 之后出现。 */
				document.addEventListener("pointerdown", wakeMo, false);
				document.addEventListener("keydown", wakeMo, false);
			}
			/* 捕获阶段(true)会抢在 React 前面跑。React 用 focusin 追踪焦点,
			   我们在它之前改 DOM, 它读到的就是被改过的状态 -> 真机直接白屏
			   (document 被换掉, SidebarRoot 报 documentElement 为 null)。
			   所以一律用冒泡阶段: 等 React 处理完我们再武装。 */
			document.addEventListener("pointerdown", arm, false);
			document.addEventListener("keydown", arm, false);
			/* ⚠️ 绝不靠 focusin 武装: 启动引导页会**自动聚焦**某个元素,
			   focusin 随之触发 -> arm() 立刻跑 scan() -> 我们在 React 渲染到一半时
			   改它的 DOM -> React 抛 #200(挂载容器丢失) -> document 被换掉 -> 全白。
			   真机时间轴: 0.5s 还正常(355 节点), 0.6s 就崩。
			   只认 pointerdown/keydown: 只有真人操作才会来, 那时 React 早已挂载完毕。 */
			/* 关掉时把武装监听也摘掉：只断观察器的话，监听还在，
			   armed 又已经是 true，重新打开时不会再挂新观察器 —— 状态会错乱。 */
			return function () {
				if (mo) mo.disconnect();
				if (triggerMo) { try { triggerMo.disconnect(); } catch (err) { /* 忽略 */ } triggerMo = null; }
				stopNudge(); stopWatch(); unveilMenu();
				stopSliderGuard(); stopSliderRo();
				document.removeEventListener("pointerdown", arm, false);
				document.removeEventListener("keydown", arm, false);
				document.removeEventListener("pointerdown", wakeMo, false);
				document.removeEventListener("keydown", wakeMo, false);
			};
		}

		/**
		 * 一个菜单的"当前页"同步：
		 *   · 等级页（有 ≥2 个 menuitemradio）：装滑杆 + 顶部那行模型
		 *   · 上一层（[模型][推理等级] 两行）：清掉自己加的东西，记住模型行，并**直接进等级页**
		 * 为什么要"直接进"：参考实现就是一次点击看到滑杆（用户截图 1 → 2）；
		 * 而模型列表通过顶部那行模型进（截图 3 的灰色行），不用退回去找。
		 */
		function enhanceModelMenu(menu) {
			if (!menu || menu.nodeType !== 1) return false;
			var radios = radiosOf(menu);

			/* ---------- 淡入淡出的"地基"，必须在任何提前 return 之前做完 ----------
			   1) 记 MenuSurface 根的最后一次可见矩形。关闭时 React 把根整个摘掉，
			      残影要钉回原位，而摘掉后再量只剩 0 —— 所以趁还挂在文档里先记下来。
			      模型列表页里 [role=menu] 是内层列表，根在它上面的 data-menu-material
			      外壳；档位页根自己就是 [role=menu]。closest 两种情况都能够到。 */
			var surf = (menu.closest && menu.closest("[data-menu-material]")) || menu;
			/* ⚠️ 入场动画（scale/translate）跑着的时候不重测：transform 会让
			   测出来的矩形偏 1~2px，残影会钉歪。动画跑完的静止值才是对的。 */
			try {
				if (!surf.getAnimations || surf.getAnimations().length === 0) {
					surf.__dshpRect = surf.getBoundingClientRect();
				}
			} catch (err) { /* 忽略 */ }
			/* 2) 入场淡入只发给"模型菜单"这一扇门。认领分两级：
			      · 首选：触发器按钮的 aria-controls 就是宿主给 MenuSurface 根的 id
			        （同一棵子树同时挂载，读得到）；
			      · 兜底：React 提交顺序不保证（按钮先挂、aria-controls 可能下一帧
			        才有），读不到就认「可交互 + 有档位词 + 不像模型列表」这一页 ——
			        结构判据与装滑杆同源，误伤别的菜单的概率极低。
			      dataset 防重（同一扇门只跑一次入场）；React 换节点自然重来。
			      ⚠️ 类必须在观察器回调（微任务）里加上——扫描就挂在那里，
			      所以菜单第一次被绘制前 opacity:0 已经生效，不会"先闪满再淡入"。 */
			if (!surf.dataset.dshpModelMenu) {
				var claim = false;
				try {
					var tb = document.querySelector("[data-slot='conversation.input.model'] button");
					var controls = tb && tb.getAttribute("aria-controls");
					claim = !!(controls && surf.id === controls);
				} catch (err) { /* 忽略 */ }
				if (!claim) {
					claim = radios.length >= 2 && !looksLikeModelList(menu) && hasModelSelectMarkup(menu);
				}
				if (claim) {
					surf.dataset.dshpModelMenu = "1";
					surf.classList.add("dshp-menuIn");
					/* 补记一次静止矩形：入场动画跑着的时候不测（见上），而菜单
					   挂在那儿不动就再没有扫描来补测 —— 于是矩形一直空着，
					   用户后来关闭时没有淡出残影。动画结束这一帧正好是静止值，
					   在这里兜住。监听挂在 surf 自己身上，节点卸载随之回收；
					   claim 每个节点只走一次，不会叠加。 */
					try {
						surf.addEventListener("animationend", function (ev) {
							if (ev.target !== surf || ev.animationName !== "dshpMenuIn") return;
							try { surf.__dshpRect = surf.getBoundingClientRect(); } catch (err) { /* 忽略 */ }
						}, false);
					} catch (err) { /* 忽略 */ }
				}
			}

			/* 只认「接好线」的滑杆：行程变量、档位联动都在 installSlider 尾部设置。
			   没接好的（旧实例装的、React 重建留下的半成品）直接换掉重装——否则新的
			   联动逻辑永远不会生效（真机上就是这么坏的）。
			   ⚠️ 必须清**所有**多余的：以前只处理第一个，若 React 把插进去的滑杆复制成
			   两份（第一份未接线），移除一份后 installSlider 仍因"已有滑杆"返回 null，
			   下面 slider.contains() 就抛 TypeError —— 整轮扫描被外层 catch 吞掉，
			   等级页只剩半套增强（灰框插了、滑杆没装）。保留第一份接好线的，其余全拆。 */
			var sliderNodes = menu.querySelectorAll("." + SLIDER_CLASS);
			var slider = null;
			for (var sn = 0; sn < sliderNodes.length; sn++) {
				if (!slider && sliderNodes[sn].dataset.dshpWired === "1") { slider = sliderNodes[sn]; continue; }
				try { sliderNodes[sn].remove(); } catch (err) { /* 忽略 */ }
			}
			/* 档位集合变了（换模型最常见）：拆掉旧的、下面重装。见 sliderSig。
			   ⚠️ 没记过签名的接好线滑杆不拆：那是热更新前旧版本装的，实例身份要保住
			   （交接与守护闭包挂在它身上），这一轮扫描顺手给它补上签名。 */
			if (slider && slider.dataset.dshpSig !== undefined &&
				!slider.classList.contains("dshp-sliderActive") &&
				!slider.classList.contains("dshp-sliderPressed")) {
				var sigNow = sliderSig(radios);
				if (slider.dataset.dshpSig !== sigNow) {
					try { slider.remove(); } catch (err) { /* 忽略 */ }
					slider = null;
				}
			}
			var modelRow = menu.querySelector("." + MODEL_ROW_CLASS);

			/* 不能只信 reasoningPage: 那个 Map 只有我们自己写过才是 true,
			   宿主从上一层直接切到等级页时从没写过, 于是这里恒为 false、
			   滑杆永远装不上(真机实测)。改成看内容——档位名认得出来就是等级页。 */
			/* ⚠️ 判据顺序要紧：先看**这是不是模型列表**，再看像不像档位页。
			   宿主的模型目录里可能真有模型叫 auto（真机就是），而 auto 正在
			   档位词表里 —— 只看词表的话，模型列表会被当成档位页，滑杆装到
			   列表上，导航还会在列表和两行页之间来回跳（用户截图确认）。
			   所以：模型列表结构（外层 role=group）一票否决；pane 读到 effort
			   就直接认。 */
			var paneHere = paneOf(menu);
			var isReasoning = reasoningPage.get(menu) === true ||
				paneHere === "effort" ||
				(radios.length >= 2 && !looksLikeModelList(menu) &&
					paneHere !== "model" && paneHere !== "root" &&
					hasModelSelectMarkup(menu) && allLevelWords(radios));
			if (radios.length >= 2 && isReasoning) {
			unveilMenu();   /* 落到滑杆页 = 导航结束，揭开遮挡 */
			clearAdvancing(menu);
				/* 顶部那一块：灰底圆角框里装「当前档位 + 模型名」，整块都是进模型列表的点击区。 */
				var head = menu.querySelector("." + HEAD_CLASS);
				if (!head) {
					head = document.createElement("div");
					head.className = HEAD_CLASS;
					head.setAttribute("role", "presentation");
					var label = document.createElement("div");
					label.className = LEVEL_LABEL_CLASS;
					head.appendChild(label);
					var row = buildModelRow(menu);
					if (row) head.appendChild(row);
					/* ⚠️ 监听挂在 head 上会**失效**：head 是我们插入的，宿主重渲染时
					   会被换成新节点，绑在旧节点上的监听一并丢失
					   （真机实测：openModelList 连入口都没进，灰框点了没反应）。
					   改成**事件委托**挂在 menu 上——menu 是宿主自己的稳定节点。 */
					if (!menu.dataset.dshpHeadHooked) {
						menu.dataset.dshpHeadHooked = "1";
						/* pointerdown：宿主在这一刻就开始关菜单，必须用捕获阶段抢先拿到。 */
						menu.addEventListener("pointerdown", function (ev) {
							var t = ev.target;
							var h = t && t.closest ? t.closest("." + HEAD_CLASS) : null;
							if (!h) return;
							openModelList(menu, ev);
						}, true);
						/* click 兜底（键盘激活等场景）。 */
						menu.addEventListener("click", function (ev) {
							var t = ev.target;
							var h = t && t.closest ? t.closest("." + HEAD_CLASS) : null;
							if (!h) return;
							openModelList(menu, ev);
						});
					}
					menu.insertBefore(head, menu.firstChild);
				}
				/* 用户刚滑过的那一档优先：重开菜单时别被宿主的默认值顶回去。
				   ⚠️ 还要比对模型键：换模型没经过 afterModelPicked 时（键盘 Enter
				   选中、宿主侧直接切换），旧模型的 pickedIndex 会套到新模型头上，
				   新模型档位数不同，滑杆内部 index 被钉死在错误位置。 */
				var wantIdx = (Date.now() < pickedUntil && pickedIndex !== null &&
					pickedModel === modelKeyOf(menu))
					? Math.max(0, Math.min(pickedIndex, radios.length - 1))
					: checkedIndex(radios);
				var labelEl = head.querySelector("." + LEVEL_LABEL_CLASS);
				var text = labelOf(radios[wantIdx]);
				/* ⚠️ 正在拖动时**绝不能**写标签：
				   拖动过程中宿主状态还是旧档位（我们还没提交），
				   而 scan 会被 MutationObserver 反复触发，每次都把标签重置回旧值
				   —— 表现就是"文字不动"或"闪一下"（真机抓栈确认是这里）。
				   拖动时标签归 syncLabelsTo 管，这里让路。 */
				var sliderEl = menu.querySelector("." + SLIDER_CLASS);
			var isDragging = !!(sliderEl &&
				(sliderEl.classList.contains("dshp-sliderActive") || sliderEl.classList.contains("dshp-sliderPressed")));
				if (!isDragging && labelEl && labelEl.textContent !== text) labelEl.textContent = text;
				/* React 会把我们插的节点搬家：跑到灰框外面的模型行是"野生"的，清掉。
				   用户看到的就是顶部多出一行重复的模型名。 */
				var strays = menu.querySelectorAll("." + MODEL_ROW_CLASS);
				for (var s = 0; s < strays.length; s++) {
					if (strays[s].parentNode !== head) strays[s].remove();
				}
				/* head 里没有模型行时才补（React 可能把它搬走）。
				   ⚠️ 这里以前写成 var head = buildModelRow(menu)：把 head 容器变量覆盖了，
				   还把行插到菜单顶部，结果灰框外面多浮一条重复的模型名（真机截图可见）。 */
				if (head && !head.querySelector("." + MODEL_ROW_CLASS)) {
					var rowEl = buildModelRow(menu);
					if (rowEl) head.appendChild(rowEl);
				}
				/* ⚠️ 必须把返回值接回来：不接的话 slider 还是 null，
				   installSlider 就不会被调用 —— 行程与档位联动全都接不上。
				   联动只在 installSlider 里接一次：装好（dshpWired=1）就一定全通。 */
				if (!slider) slider = installSlider(menu);
				/* 记档这一份滑杆是按哪套档位装的：下一轮签名不符就重装（见 sliderSig）。 */
				if (slider) slider.dataset.dshpSig = sliderSig(radios);
				/* 装好后把滑杆停到「用户选中的那一档」（而不是宿主的默认档）。
				   ⚠️ 用户正在拖/按住时不做：pointermove 跨档会把 pickedIndex 写成手指
				   所在档（守护标签要用），宿主的 aria-checked 还在旧档，一比"不符"，
				   applyPicked 就把连续位置吸附到刻度、还把内部 index 改脏（松手时
				   target === index → 提交被跳过，宿主永远停在旧档）。
				   按下已关窗，正常走不到这里；这层护栏防的是热更新前旧版滑杆
				   （它的 pointerdown 不会关窗）与竞态时序。 */
				if (!isDragging && slider && wantIdx !== checkedIndex(radios)) {
					try { applyPicked(menu, slider, radios, wantIdx); } catch (err) { /* 忽略 */ }
				}
				/* 让滑杆自己的 index 跟宿主真实状态保持一致：
				   index 是"当前生效的档位"，它错了后续的 target !== index 判断就会错
				   （连续拖动时表现为漏提交/重复提交）。 */
				/* ⚠️ 但**只在宿主状态稳定之后**才回写：宿主的 select() 是异步的
				   （真机要等一个往返），刚提交完那段时间它的 aria-checked 还是旧档。
				   这时候回写会把滑钮拽回旧档，下一轮扫描又用 applyPicked 拉回来 ——
				   滑钮在两个位置之间来回弹，用户看到的就是"滑动时有时会闪烁"
				   （真机反馈 + 复刻复现：读数序列出现 Max → Default 的回落）。
				   拖动中同理：跟手的位置不能被抢走。 */
				var settled = !isDragging && Date.now() >= pickedUntil;
				if (slider && slider.dataset.dshpWired === "1" && settled) {
					try {
						var hostIdx = checkedIndex(radios);
						if (typeof slider.__dshpSyncIndex === "function") slider.__dshpSyncIndex(hostIdx);
					} catch (err) { /* 忽略 */ }
				}
				/* ⚠️ 顺序要紧：宿主在子菜单打开时会把焦点放在某一档上。
				   如果先 display:none 把那一行藏了，焦点会掉到 body → 宿主判定
				   "焦点离开菜单"→ 立刻关掉菜单（真机上就是这么消失的）。
			   所以先把焦点挪到滑杆（还在菜单里），再隐藏。
			   ⚠️ 只在焦点掉出菜单时才补：滑杆自己已经有了就别再动 ——
			   每轮扫描都 focus() 会把焦点从用户正在操作的元素上抢走。 */
				/* slider 兜底判空：万一 installSlider 意外返回 null，
				   这里不拦一下就会抛 TypeError，把整轮扫描连同其它菜单一起吞掉。 */
				var activeEl = document.activeElement;
				var activeInMenu = !!(activeEl && menu.contains(activeEl));
				var activeOnHiddenRadio = !!(activeEl && activeInMenu && activeEl.getAttribute &&
					activeEl.getAttribute("role") === "menuitemradio");
				/* 焦点在菜单里的 Team 开关 / 菜单本体上时不要抢走；只有焦点掉出菜单或
				   还停在马上要被隐藏的宿主 radio 上时才挪到滑杆。 */
				if (slider && (!activeInMenu || activeOnHiddenRadio)) {
					try { slider.focus({ preventScroll: true }); } catch (err) { /* 老浏览器忽略 */ }
				}
				menu.classList.add("dshp-levelPage");
				syncTeamSwitch(menu);
				realignMenu(menu);
				return true;
			}

			/* 回到上一层（模型列表 / 两行页）：
			   我们插的节点 React 不认识，自己收干净。
			   （"本轮已推进"之类的标记已废弃——位置一律读 hostPane()。） */
			/* React 不认识我们插的节点，得自己收干净 */
			if (slider) slider.remove();
			if (modelRow) modelRow.remove();
			var teamSwitch = menu.querySelector("." + TEAM_SWITCH_CLASS);
			if (teamSwitch) teamSwitch.remove();
			var head = menu.querySelector("." + HEAD_CLASS);
			if (head) head.remove();     /* 里面装着档位标题与模型行 */
			/* 模型列表页不该出现推理档位（用户要求）。
			   宿主原生菜单里可能残留一行档位标题，一并收掉。 */
			var strayLabel = menu.querySelector("." + LEVEL_LABEL_CLASS);
			if (strayLabel) strayLabel.remove();
			menu.classList.remove("dshp-levelPage");
			/* ⚠️ 这里**不要**清导航锁（dshp-advancing）。
			   openModelList / afterModelPicked 正在导航途中时会写上它，
			   用来抑制自动推进；每轮扫描都清掉的话，菜单刚从档位页退回两行页
			   就会被立刻推回档位页 —— 用户看到的就是「闪一下」（真机确认）。
			   锁带 1.5s 时间窗，由 advancingLocked() 读到过期时自愈解锁，
			   所以既不会永久残留、也不会过早失效。 */
			delete menu.dataset.dshpRealign;   /* 下次重开要重新对齐 */
			/* 模型列表页也是 menuitemradio，别把滑杆装到那里去。 */
			/* 模型列表页是导航的目标页之一：到这里就算落地，揭开遮挡。 */
			if (radios.length >= 2) { unveilMenu(); return false; }

			var rows = menuRows(menu);
			/* 两行 = [模型][推理等级]。语言无关：按位置认，不认文字。 */
			/* 只在**这一轮打开**内去重：菜单被宿主复用时，WeakSet 会永久记住"已推进"，
			   导致从模型列表退出后再打开停在原生两行页（真机确认）。
			   改成看菜单上的标记，关闭时会被清掉，下次打开就能重新推进。 */
			/* 位置以宿主 pane 为准：只有 root（两行页）才需要从这里推进。
			   不再用 dshpAdvanced / wantModelsOnce 这些会互相打架的标记。 */
			var paneNow = paneOf(menu);
			if (paneNow !== null && paneNow !== "root") return false;
			/* ⚠️ 只有**确认这是模型选单**时才允许点它的行。
			   宿主里别的菜单（权限选单、命令面板、右键菜单…）同样是
			   role=menuitem 的列表，误点会把用户的设置直接改掉
			   （第二行会被当成「推理等级」点下去）。
			   认法两种：fiber 认得出 ModelSelect；或菜单里带宿主那套
			   单元格标记（cellLabel / cellValue）。 */
			if (paneNow === null &&
				!menu.querySelector("[class*='cellLabel'], [class*='cellValue']")) return false;
			/* ⚠️ 自动推进会真的去点宿主的菜单行。这一层由 MutationObserver 驱动，
			   启动期也会跑；如果在 React 渲染中途点下去，React 会报 #200
			   （挂载容器丢失）→ 整个页面白掉（真机实测，就是这么崩的）。
			   所以必须等用户真的交互过（arm 之后）才允许推进。 */
			if (!userInteracted) return false;
			/* ⚠️ 这里**不能**用 keepOpenUntil 挡：重开菜单后正是靠自动推进
			   才会从「原生两行」走到等级页，挡掉的话滑杆永远不会出现
			   （真机实测：第二次换档就是这么坏的）。 */
			if (rows.length >= 1 && !advancingLocked(menu) && !looksLikeModelList(menu)) {
				/* 用户刚按了 Esc：这一轮别推进，让他把菜单关掉（见 armEscClose）。 */
				if (escCloseMenu === menu && Date.now() < escCloseUntil) return false;
				/* 消闪：马上要经过宿主的原生两行页，先把它藏起来。 */
				veilMenu(menu);
				markAdvancing(menu);
				if (rows.length === 1) {
					/* ⚠️ 只有一行 = 宿主**没画**「推理等级」那一格，
					   也就是这个模型没有推理档位。用户要求：这种模型点开就
					   直接进模型列表，不要停在只有一行的页面上。 */
					rows[0].click();          /* 唯一一行 = 模型 → 进列表 */
				} else {
					/* 两行 = [模型][推理等级]。用户要求：没有推理档位的模型
					   不进空的档位页；有档位的直接进档位页（滑杆页）。 */
					var effs = effortChoicesOf(menu);
					if (effs && effs.length === 0) {
						rows[0].click();        /* 无档位 → 直接进模型列表 */
					} else {
						reasoningPage.set(menu, true);
						rows[1].click();        /* 有档位 → 进滑杆页 */
					}
				}
				/* ⚠️ 这次点击会让 React 重建菜单内容，而扫描期间观察器是
				   摘下来的 —— 不补扫的话滑杆装不上（真机回归）。 */
				if (typeof nudgeMenu === "function") nudgeMenu();
			}
			return false;
		}

		var stopMenus = null;
		var sliderOn = true;
		var burstPending = false;
		/* 「我们刚点开档位页，接着补扫几帧」的句柄；由 installMenus 装上。
		   导航成功后调用，保证 React 为这次点击重建的菜单内容一定被扫到。 */
		var nudgeMenu = null;
		/* 用户是否已经交互过。只有为 true 时才允许做"点宿主菜单行"这类副作用。 */
		var userInteracted = false;
		/* ⚠️ 这几个标记已废弃（重构前它们互相覆盖、还会随复用的 DOM 残留，
		   是"点灰框没反应""退出重开停原生页"的根源）。
		   界面位置现在一律读 hostPane()。 */
		/* 去重用：pointerdown 与随后的 click 只处理一次。 */
		var lastOpenModelsAt = 0;

		/* 当前按在轨道上的指针（pointerId + 轨道元素）。
		   用 null 表示"没有指针按着"，比布尔量更不容易卡住。 */
		/* 用户刚选的那一档在这段时间内优先显示（重开菜单时用）。 */
		var pickedUntil = 0;
		/* 用户最后一次滑到的档位（重开菜单时优先显示它）。 */
		var pickedIndex = null;
		/* ⚠️ pickedIndex 属于哪个模型（provider+model 键）。换模型不一定经过
		   afterModelPicked（键盘 Enter 选中、宿主侧直接切换都不会触发我们的
		   pointerdown 钩子），那时旧模型的档位序号会套到新模型头上 ——
		   新模型档位数不同，滑杆内部 index 被钉在错误位置，方向键"看似没反应"
		   （复刻页场景 14 抓到）。兑现前必须比对模型键。 */
		var pickedModel = null;
		var activePointerId = null;
		var activeTrack = null;

		/**
		 * 拖动期的"联络桥"：挂在 document 的**冒泡**阶段（不是捕获——捕获会抢在
		 * React 前面改 DOM，实测导致白屏，见下方安装处的注释）。
		 *
		 * 为什么不写在滑杆自己的监听里：菜单是分几帧长出来的，增强有时落在渲染完成之前，
		 * 留下"滑杆在、联动没接"的半成品（真机实测）。挂在 document 上就不挑安装时机。
		 * ⚠️ 但接好线（dshpWired=1）的滑杆会让路给它自己的 pointermove：
		 * 两边坐标系不同（这里整轨归一化，滑杆用 fracAt），双写会在轨道两端打架
		 * （见 onPointer 里的让路判断）。所以桥接只服务"没接好线"的窗口期。
		 */
		function installPointerBridge() {
			if (typeof document === "undefined") return;
			/* ⚠️ 每次安装都**换掉**上一份监听。以前用 document.__dshpBridge 一次性
			   标志防重装，结果热更新后新实例看到标志就跳过，监听永远留在旧闭包里
			   —— 新代码的行程变量、Esc 压制全都不会生效。 */
			var prevBridge = document.__dshpBridgeHandler;
			if (prevBridge && typeof document.removeEventListener === "function") {
				try { document.removeEventListener("pointerdown", prevBridge, false); } catch (err) { /* 忽略 */ }
				try { document.removeEventListener("pointermove", prevBridge, false); } catch (err) { /* 忽略 */ }
			}
			function onPointer(ev) {
				/* 只认「这一次指针**按在轨道上**」——按下时记住 pointerId，
				   只有同一个 pointerId 的 move 才联动；up/cancel 立刻忘掉。
				   ⚠️ 不要用模块级布尔量记状态：一旦漏掉一次 up（指针移出窗口、
				   宿主 pointer capture 等），它会永久卡在 true，
				   之后鼠标只是划过轨道标签就跟着变（真机现象）。 */
				var target = ev.target;
				if (!target || !target.closest) return;
				var track = target.closest(".dshp-sliderTrack");
				if (!track) return;
				/* ⚠️ 接好线的滑杆要让路：它自己的 pointermove 用 fracAt 坐标系
				   （(x−left−半滑钮)/travel）联动档位名，桥接这里用的是整轨归一化
				   （(x−left)/width）——两套公式在两端差约一个滑钮半径，落进错开带时
				   两边 round 出不同档位，桥接后写还会覆盖滑杆的值：
				   用户看到「Low」、松手提交的却是「Off」。桥接只兜底
				   「滑杆在、联动没接」的半成品（见本函数注释），那是它存在的理由。 */
				var slider = track.closest(".dshp-slider");
				if (slider && slider.dataset.dshpWired === "1") return;
				if (ev.type === "pointerdown") {
					if (ev.button !== 0) return;
					activePointerId = ev.pointerId;
					activeTrack = track;
				} else if (ev.type === "pointerup" || ev.type === "pointercancel") {
					activePointerId = null;
					activeTrack = null;
					return;
				} else {
					/* pointermove：必须是同一个指针、且仍然按在同一条轨道上 */
					if (activePointerId === null || ev.pointerId !== activePointerId) return;
					if (activeTrack !== track) return;
				}
				var menu = slider && slider.closest("[role='menu']");
				if (!menu) return;
				var rect = (slider && slider.__dshpGeo) ? slider.__dshpGeo : track.getBoundingClientRect();
				if (!rect || rect.width <= 0) return;   /* 轨道还没布局好：这次不算数 */
				var radios = radiosOf(menu);
				if (radios.length < 2) return;
				var t = (ev.clientX - rect.left) / rect.width;
				t = t < 0 ? 0 : t > 1 ? 1 : t;
				var i = Math.round(t * (radios.length - 1));
				var label = menu.querySelector("." + LEVEL_LABEL_CLASS);
				var text = labelOf(radios[i]);
				if (label && text && label.textContent !== text) label.textContent = text;
			}
			/* 同上: 捕获阶段会抢在 React 前面。这两条挂在 document 上、
			   每个 pointermove 都会跑, 捕获阶段等于给全应用的指针事件插了一道
			   前置钩子 —— 实测就是白屏的直接来源。改冒泡阶段。 */
			document.addEventListener("pointerdown", onPointer, false);
			document.addEventListener("pointermove", onPointer, false);
			document.__dshpBridgeHandler = onPointer;
		}

		/**
		 * 装上菜单增强，并**顶掉上一份实例**。
		 *
		 * 为什么需要这个：客户端 bundle 每次热更新/重载都会再跑一遍 apply()，
		 * 而旧闭包里的 MutationObserver 并不会自己停 —— 于是在同一个页面上会有两份
		 * 我的代码抢同一个菜单：旧的先给菜单插了滑杆，新的看到"已经有滑杆"就跳过，
		 * 结果新代码里的行程变量、档位联动、模型行全都不生效（真机上就是这么坏的）。
		 * 这里让新实例先停掉旧的，保证同一时刻只有一个增强器。
		 */
		function claimMenus() {
			try {
				if (typeof window !== "undefined" && typeof window.__dshpStopMenus === "function") {
					window.__dshpStopMenus();
				}
			} catch (err) { /* 旧实例停不掉也无所谓，下面还有 owner 判据 */ }
			stopMenus = installMenus();
			try {
				if (typeof window !== "undefined") {
					window.__dshpStopMenus = function () {
						if (stopMenus) { try { stopMenus(); } catch (err) { /* 忽略 */ } stopMenus = null; }
					};
				}
			} catch (err) { /* 忽略 */ }
		}

		/** 开/关滑杆：关掉时把已经装上的拆掉，界面回到宿主原样。 */
		function setSlider(on) {
			sliderOn = on !== false;
			if (typeof document === "undefined") return sliderOn;
			if (!sliderOn) {
				if (stopMenus) { try { stopMenus(); } catch (err) { /* 忽略 */ } stopMenus = null; }
				try {
					if (typeof window !== "undefined" && window.__dshpStopMenus) window.__dshpStopMenus = null;
				} catch (err) { /* 忽略 */ }
				stopSliderGuard();
				stopSliderRo();
				removeBridges();
				try { closeTeamConfirm(false); } catch (err) { /* 忽略 */ }
				var live = document.querySelectorAll(".dshp-slider");
				for (var i = 0; i < live.length; i++) {
					if (live[i].parentNode) live[i].parentNode.removeChild(live[i]);
				}
				/* ⚠️ 光摘滑杆不够：灰框/模型行/档位标签和 dshp-levelPage 类也要撤。
				   CSS 里 .dshp-levelPage 会把宿主的选项行 display:none 藏掉，
				   滑杆页开着时停用，留下的就是个"选项被藏、滑杆也没了"的空壳菜单。 */
				var heads = document.querySelectorAll("." + HEAD_CLASS + ",." + MODEL_ROW_CLASS + ",." + LEVEL_LABEL_CLASS + ",." + TEAM_SWITCH_CLASS);
				for (var hj = 0; hj < heads.length; hj++) {
					if (heads[hj].parentNode) heads[hj].parentNode.removeChild(heads[hj]);
				}
				var lvPages = document.querySelectorAll(".dshp-levelPage");
				for (var lj = 0; lj < lvPages.length; lj++) lvPages[lj].classList.remove("dshp-levelPage");
				try { relabelTrigger(); } catch (err) { /* 忽略 */ }
				var marked = document.querySelectorAll("[data-dshp-target]");
				for (var k = 0; k < marked.length; k++) marked[k].removeAttribute("data-dshp-target");
				document.documentElement.classList.remove("dshp-sliderOn");
			} else {
				/* class 必须无条件加。以前它躲在 else if (!stopMenus) 里,
				   stopMenus 一非空(插件重装、或文档被换过)整段就被跳过,
				   类名和监听器一起没了, 真机上表现为滑杆永远不出现。 */
				if (!stopMenus) claimMenus();
				installPointerBridge();
				installEscBridge();
				document.documentElement.classList.add("dshp-sliderOn");
			}
			/* ⚠️ DOM 拆装之外还要刷新样式表：配置 slider:false 时表里根本没有滑杆段，
			   运行时 setSlider(true) 只装 DOM 不补样式，会得到一条裸滑杆（轨道高 0、
			   档位行没隐藏）。反向关掉时把滑杆段撤掉，样式与 DOM 状态保持一致。 */
			try {
				ensure({ enabled: current.enabled, glass: current.glass, tintAlpha: current.tintAlpha, blurPx: current.blurPx, slider: sliderOn, fx: current.fx });
			} catch (err) { /* 忽略 */ }
			return sliderOn;
		}

		/** 读宿主半的 config；读不到就用默认值，任何异常都不该让界面挂掉。 */
		function readConfig(ctx) {
			var out = { enabled: DEFAULTS.enabled, glass: DEFAULTS.glass, tintAlpha: DEFAULTS.tintAlpha, blurPx: DEFAULTS.blurPx, slider: DEFAULTS.slider, fx: DEFAULTS.fx };
			var raw = null;
			try {
				raw = ctx && (ctx.config || ctx.options || (ctx.scope && ctx.scope.config));
			} catch (err) {
				return out;
			}
			if (!raw || typeof raw !== "object") return out;
			try {
				if (raw.enabled === false) out.enabled = false;
				if (raw.glass === false) out.glass = false;
				if (raw.slider === false) out.slider = false;
				if (raw.fx === false) out.fx = false;
				var alpha = Number(raw.tintAlpha);
				if (Number.isFinite(alpha) && alpha > 0 && alpha <= 1) out.tintAlpha = alpha;
				var blur = Number(raw.blurPx);
				if (Number.isFinite(blur) && blur >= 0 && blur <= 200) out.blurPx = blur;
			} catch (err) {
				/* 配置形态意外：保持默认。 */
			}
			return out;
		}

		/** 依配置生成样式文本（数字来自 config，方便自己调浓淡）。 */
		function buildCss(cfg) {
			var alpha = cfg.tintAlpha;
			var blur = cfg.blurPx;
			/* 模糊不可用（或系统要求减少透明）时，把底加厚——不然只剩半透明，字看不清。 */
			var opaque = Math.max(alpha, 0.96);
			/* ⚠️ 毛玻璃与滑杆是**两个独立开关**（glass / slider），样式表必须分别裁剪：
			   以前整张表都门控在 glass 上，于是 glass:false + slider:true 时
			   滑杆 DOM 照样被 setSlider 装上，却没有一行样式（轨道高 0、档位行没隐藏）。
			   缺省（undefined）一律视为开，保证只关其一时的输出与旧版逐字节一致。 */
			var glassCss = cfg.glass === false ? [] : [
				"/* ---- 浮层毛玻璃：材质画在浮层自己身上（见文件头注释的根因） ---- */",
				"[data-menu-material='translucent']{",
				"  background-color:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) " + alpha * 100 + "%,transparent);",
				"  backdrop-filter:blur(" + blur + "px) saturate(1.5);",
				"  -webkit-backdrop-filter:blur(" + blur + "px) saturate(1.5);",
				"}",
				"/* 子材质层失效（父层 isolation 切断了 backdrop 采样根），关掉免得叠两层 */",
				"[data-menu-material='translucent'] > [aria-hidden='true']{",
				"  background:none;backdrop-filter:none;-webkit-backdrop-filter:none;",
				"}",
				"@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){",
				"  [data-menu-material='translucent']{",
				"    background-color:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) " + opaque * 100 + "%,transparent);",
				"  }",
				"}",
				"@media (prefers-reduced-transparency:reduce){",
				"  [data-menu-material='translucent']{",
				"    background-color:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) " + opaque * 100 + "%,transparent);",
				"    backdrop-filter:none;-webkit-backdrop-filter:none;",
				"  }",
				"}",
				"@media (forced-colors:active){",
				"  [data-menu-material='translucent']{",
				"    background-color:Canvas;backdrop-filter:none;-webkit-backdrop-filter:none;",
				"  }",
				"}",
			];
			var sliderCss = cfg.slider === false ? [] : [
				"/* ---- 推理等级滑杆 ---- */",
				"/* 自动进等级页的那一两帧：把宿主的两行压住，避免闪一下。",
				"   ⚠️ 这里只留 min-height，**不要**加 visibility:hidden。",
				"   旧规则写的是 html.dshp-advancing，而 class 实际加在 [role='menu'] 上，",
				"   从未匹配过（死代码）；若改成能匹配的写法，一旦标记残留菜单就整个隐形，",
				"   比闪一下严重得多。压高度已经足够消掉那次跳动。 */",
				"[role='menu'].dshp-advancing{min-height:150px}",
				"/* 导航遮挡：进出模型列表时把整层藏起来，避开「两行页中转」那一两帧的闪。",
				"   用 opacity 而不是 display/visibility —— 布局与焦点都不受影响，",
				"   宿主不会因此判定焦点离开而关菜单。由 JS 在落地后立刻撤掉，",
				"   另有 700ms 兜底，任何异常路径都不会留下看不见的菜单。 */",
				"[role='menu'].dshp-navBusy{opacity:0!important;pointer-events:none}",
				"/* 同一遮罩的属性版：React 重渲染覆写 className 时 class 会被抹掉，属性不会。",
				"   两行页→档位页的切换正是这种时刻（className 从 `menu settingsMenu` 变成 `menu`），",
				"   只靠 class 的话那几帧会露出宿主的原生档位列表（Off/Minimal/Medium/Xhigh/Max）。 */",
				"[data-dshp-veil]{opacity:0!important;pointer-events:none}",
				/* ---- 弹窗淡入淡出（用户要求）----
				   入场：animation 而不是 transition —— 节点是 React 新建的，
				   没有"旧值→新值"可过渡。类在扫描里加（菜单可见之前的一帧内），
				   所以第一帧就是 opacity:0，不会先闪一下满不透明再淡入。
				   ⚠️ 只标模型菜单（dataset.dshpModelMenu 由 aria-controls 精确认领），
				   权限菜单/右键菜单不在动画范围内。
				   出场走「残影」：React 直接卸载节点，CSS 过渡没有载体 ——
				   动画还没跑元素先没了。关闭那帧克隆一份钉回原位跑淡出，见 spawnGhost。 */
				"@keyframes dshpMenuIn{",
				"  from{opacity:0;transform:scale(.97) translateY(4px)}",
				"  to{opacity:1;transform:none}",
				"}",
				"@keyframes dshpMenuOut{",
				"  from{opacity:1;transform:none}",
				"  to{opacity:0;transform:scale(.98) translateY(2px)}",
				"}",
				".dshp-menuIn{animation:dshpMenuIn 150ms cubic-bezier(.2,.7,.3,1)}",
				"/* 残影：去角色的静态截图（role 已在 JS 里剥掉，扫描看不见它），",
				"   层级压真菜单一头 —— 用户关完立刻重开时，影子不会盖住新菜单。",
				"   forwards 让它停在淡出终点，等 JS 180ms 后移除。 */",
				".dshp-ghost{",
				"  animation:dshpMenuOut 160ms cubic-bezier(.4,0,.7,.9) forwards;",
				"  pointer-events:none!important;z-index:1099;",
				"}",
				"@media (prefers-reduced-motion:reduce){",
				"  .dshp-menuIn,.dshp-ghost{animation:none}",
				"}",
				/* ---- 触发器小箭头：消掉「换档瞬间闪一下」----
				   根因在宿主：提交档位时它把 busy 置真，React 会**卸载箭头 svg、
				   换成 14px 的 StateDot 转圈**，回包后再换回来。这一卸载/重挂
				   我们改不动（是 React 的渲染），只能从视觉层根治：
				   把这两个会被换的 svg 都藏掉，箭头改由按钮自己的 ::after 常驻画出来
				   —— 伪元素从不参与挂载/卸载，所以画面里永远有同一只箭头，不会闪。
				   开合朝向继续跟随宿主的 aria-expanded，观感与原来一致。
				   ⚠️ :not([class*='triggerIcon']) —— 别把模型图标也藏了（宿主默认就不显示它，
				   但那是配置项，不能替用户关掉）。 */
				/* 触发器收起态：浅灰胶囊里保留宿主渲染的「模型名 + 档位 + 常驻箭头」。
				   0.4.1 的 label 是嵌套 span，不能写 textContent；只做样式覆盖。 */
				"[data-slot='conversation.input.model'] button{position:relative;box-sizing:border-box!important;display:inline-flex;align-items:center;gap:5px!important;height:30px!important;min-height:30px!important;width:200px!important;max-width:100%!important;padding:0 28px 0 12px!important;border-radius:999px!important;background-color:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 6%,transparent)!important;color:var(--dsw-alias-label-secondary,#555)!important;transition:background-color 160ms ease,color 160ms ease}",
				"@media (hover:hover){[data-slot='conversation.input.model'] button:hover:not(:disabled){background-color:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 9%,transparent)!important}}",
				"[data-slot='conversation.input.model'] button[aria-expanded='true']{background-color:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 8%,transparent)!important}",
				"[data-slot='conversation.input.model'] button > svg:not([class*='triggerIcon']){display:none!important}",
				"[data-slot='conversation.input.model'] button > [class*='teamIcon']{display:none!important}",
				"[data-slot='conversation.input.model'] button [class*='triggerLabel']{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:var(--dsw-alias-label-secondary,#555)}",
				"[data-slot='conversation.input.model'] button [class*='triggerCaption']{flex:none;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary,#666))!important}",
				/* 宿主在窄容器里会主动藏掉触发器文字（只留图标 + 箭头），此时不要保留 200px 空胶囊。 */
				"@media (max-width:400px){[data-slot='conversation.input.model'] button{width:auto!important;min-width:0!important}}",
				"[data-slot='conversation.input.model'] button::after{",
				"  content:'';position:absolute;right:11px;top:50%;",
				"  width:7px;height:7px;",
				"  border-right:1px solid var(--dsw-alias-label-tertiary,var(--dsw-alias-label-caption,#8a8a94));",
				"  border-bottom:1px solid var(--dsw-alias-label-tertiary,var(--dsw-alias-label-caption,#8a8a94));",
				/* 盒子里的「L」质心在右下 (1.5,1.5)，旋转 45° 后正好落在盒中心正下方
				   2.12px（225° 时对称地落在正上方）。所以补偿量用 calc 写死，
				   而不是拍一个百分比 —— 朝向翻转时上下留白才不会跳。 */
				"  transform:translateY(calc(-50% - 2.1px)) rotate(45deg);",
				"  transition:transform 120ms ease;",
				"  pointer-events:none;",
				"}",
				"[data-slot='conversation.input.model'] button[aria-expanded='true']::after{",
				"  transform:translateY(calc(-50% + 2.1px)) rotate(225deg);",
				"}",
				/* 宿主把按钮置灰（locked）时，常驻箭头跟着淡下来，别比文字还亮。 */
				"[data-slot='conversation.input.model'] button:disabled::after{opacity:.45}",
				"/* 系统要求减少动效时，箭头朝向直接切换，不转。 */",
				"@media (prefers-reduced-motion:reduce){",
				"  [data-slot='conversation.input.model'] button::after{transition:none}",
				"}",
				/* ---- 顶部一块：灰底圆角框装「当前档位 + 模型名」，整块可点进模型列表 ---- */
				".dshp-head{",
				"  /* 宽度按内容（模型名）收缩，水平居中；不是整宽 */",
				"  display:block;width:fit-content;max-width:calc(100% - 24px);margin:6px auto 2px;",
				"  padding:6px 12px 4px;border-radius:10px;cursor:pointer;",
				"  /* 平时和背景一样，只有悬停/按下才浮出灰底 */",
				"  background:transparent;",
				"  transition:background-color 140ms var(--dshm-ease,ease);",
				"}",
				"@media (hover:hover){",
				"  .dshp-head:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 8%,transparent)}",
				"}",
				".dshp-head:active{background:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 12%,transparent)}",
				".dshp-levelLabel{",
				"  padding:2px 0;text-align:center;font-size:15px;font-weight:600;line-height:20px;",
				"  color:var(--dsw-alias-state-business-primary,#3b82f6);",
				"}",
				"/* 模型那行沿用宿主单元格的结构，但去掉「模型」二字、居中；",
				"   它自己的悬停底色也去掉——整块的底色由 .dshp-head 统一给。 */",
				".dshp-modelRow{display:flex;align-items:center;justify-content:center;gap:3px;",
				"  padding:1px 0 2px;min-width:0;color:var(--dsw-alias-label-secondary,#666)}",
				".dshp-modelName{font-size:13px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
				".dshp-modelChevron{font-size:15px;line-height:18px;opacity:.5;translate:0 -1px}",
				/* ---- 滑杆页右上角的 Team 开关（0.4.1 的 conversation.input.model.options）---- */
				".dshp-teamSwitch{position:absolute;top:5px;right:8px;z-index:3;display:flex;align-items:center;gap:5px;height:26px;padding:0 4px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary,#666));font-family:inherit;font-size:12px;line-height:16px;cursor:pointer}",
				"@media (hover:hover){.dshp-teamSwitch:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 7%,transparent)}}",
				".dshp-teamSwitch:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#3b82f6));outline-offset:2px}",
				".dshp-teamSwitch:disabled,.dshp-teamSwitch[aria-busy='true']{opacity:.5;cursor:default}",
				".dshp-teamLabel{white-space:nowrap}",
				".dshp-teamTrack{position:relative;flex:none;width:36px;height:20px;border-radius:999px;background:var(--dsw-alias-border-l3,#d4d4d8);transition:background-color 160ms ease}",
				".dshp-teamThumb{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform 120ms ease,background-color 120ms ease}",
				".dshp-teamSwitch.dshp-teamOn .dshp-teamTrack,.dshp-teamSwitch[aria-checked='true'] .dshp-teamTrack{background:var(--dsw-alias-brand-primary,var(--dsw-alias-state-business-primary,#3b82f6))}",
				".dshp-teamSwitch.dshp-teamOn .dshp-teamThumb,.dshp-teamSwitch[aria-checked='true'] .dshp-teamThumb{transform:translateX(16px);background:var(--dsw-alias-label-primary-foreground,#fff)}",
				"@media (prefers-reduced-motion:reduce){.dshp-teamTrack,.dshp-teamThumb{transition:none}}",
				"@media (forced-colors:active){.dshp-teamTrack{border:1px solid ButtonText;background:Canvas}.dshp-teamThumb{background:ButtonText}}",
				/* 失败/默认值保存失败提示（复用宿主 Toast 的语义） */
				".dshp-teamToast{position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2100;max-width:min(420px,calc(100vw - 48px));padding:10px 14px;border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-label-primary,#111);color:var(--dsw-alias-bg-layer-1,#fff);font-size:13px;line-height:18px;box-shadow:var(--dsw-elevation-prominent,0 8px 24px rgba(0,0,0,.2))}",
				/* 关闭 Team 的确认弹窗：文案走宿主 agent-team 词典，样式对齐宿主 Modal */
				".dshp-confirmOverlay{position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.32));backdrop-filter:var(--dsw-mask-blur,none)}",
				".dshp-confirmDialog{position:relative;display:flex;flex-direction:column;gap:14px;width:min(380px,100%);padding:22px 24px 24px;border-radius:var(--dsw-radius-panel,16px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1,#fff));color:var(--dsw-alias-label-primary,#111);box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgba(0,0,0,.25))}",
				".dshp-confirmTitle{display:flex;align-items:flex-start;gap:8px;margin:0;padding-right:26px;font-size:16px;line-height:24px;font-weight:500}",
				".dshp-confirmIcon{flex:none;margin-top:1px;color:var(--dsw-alias-state-warn-primary,#d97706)}",
				".dshp-confirmBody{margin:0;font-size:14px;line-height:22px}",
				".dshp-confirmWarn{color:var(--dsw-alias-label-secondary,#666)}",
				".dshp-confirmError{margin:0;font-size:13px;line-height:18px;color:var(--dsw-alias-state-error-primary,#d33)}",
				".dshp-confirmActions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}",
				".dshp-confirmBtn{height:36px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md,8px);font-family:inherit;font-size:14px;line-height:22px;cursor:pointer}",
				".dshp-confirmCancel{background:transparent;color:var(--dsw-alias-label-primary,#111);box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3,#ccc)}",
				"@media (hover:hover){.dshp-confirmCancel:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}}",
				".dshp-confirmOk{background:var(--dsw-alias-button-primary-fill,#3b82f6);color:var(--dsw-alias-label-primary-foreground,#fff)}",
				"@media (hover:hover){.dshp-confirmOk:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#2563eb)}}",
				".dshp-confirmBtn:disabled{opacity:.4;cursor:not-allowed}",
				".dshp-confirmClose{position:absolute;top:12px;right:12px;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,#666);font-size:18px;line-height:1;cursor:pointer}",
				"@media (hover:hover){.dshp-confirmClose:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}}",
				".dshp-confirmClose:disabled{opacity:.4;cursor:not-allowed}",
				"/* 等级页只留「档位 + 模型行 + 滑杆」——参考实现滑杆下面没有列表。",
				"   隐藏而不是删除：选项行是提交失败的兜底落点（radio.click 才真正改档，",
				"   元素得在 DOM 里，但不必可见）。读屏走滑杆自己的 role=slider +",
				"   aria-valuenow/valuetext，不靠这几行 —— display:none 已把它们移出无障碍树。",
				"   ⚠️ 用**后代**选择器，不能写 `>`：宿主 2026-11 版把档位行包进了一层",
				"   滚动容器（MenuSurface > div.groups > button[role=menuitemradio]），",
				"   直接子级选择器一条也匹配不上 —— 滑杆下面那四行就又露出来了（用户截图）。",
				"   模型列表页不带 .dshp-levelPage，所以放宽到后代不会误伤列表。 */",
				".dshp-levelPage [role='menuitemradio']{display:none!important}",
				"/* 等级页不许上下滚 —— 整页内容只有「灰框 + 滑杆」，一旦能滚，滑杆就会被",
				"   拖着上下移动（用户反馈「这个是固定的，为什么你改后的能上下移动」）。",
				"   滚动来自宿主那一层包着选项行的容器（`overflow:hidden auto`），滑杆就插",
				"   在它里面；只要它比内容矮一点，滚动条就出现。这里把**装着滑杆的那一层**",
				"   彻底变成非滚动盒子：",
				"     · overflow:clip —— 不是滚动容器，滚动条没有、scrollTop 也改不动",
				"       （overflow:hidden 仍可被程序化滚动，实测 scrollTop 能改到 36）；",
				"     · flex:none —— 这一层是 flex 列里的可收缩项，不加就可能在矮面板里",
				"       被压成 0 高，滑杆整条消失（实测 clientHeight:0）；",
				"     · scrollbar-width:none —— 新版 Chromium 的 overlay 滚动条占位也去掉。",
				"   认层用 :has(> .dshp-slider)，不认宿主的哈希类名；不支持 :has 的浏览器",
				"   会把整条规则丢掉，行为退回现状，不会更坏。",
				"   ⚠️ 只锁这一层，别的滚动处（模型列表）不受影响：列表页不带 .dshp-levelPage。 */",
				".dshp-levelPage > :has(> .dshp-slider){flex:none;overflow:clip!important;scrollbar-width:none}",
				".dshp-levelPage > :has(> .dshp-slider)::-webkit-scrollbar{width:0;height:0}",
				/* --dshp-accent2 也要声明在这一层：顶部档位名在 .dshp-head 里，
				   不在滑杆子树内，够不到 .dshp-slider 上那份变量（自定义属性只向下
				   继承）。fx 段里「Max 时档位名变紫」的规则靠这条链拿颜色。 */
				".dshp-levelPage{padding-bottom:10px;--dshp-accent2:#8b5cf6}",
				".dshp-slider{",
				"  --dshp-accent:var(--dsw-alias-state-business-primary,#3b82f6);",
				/* 轨道底色别用 bg-layer-2：浅色主题里它就是白的，压在毛玻璃上等于没有轨道。
				   用「文字色的低透明度」——深浅主题自动反相，永远有对比。 */
				"  --dshp-track:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 13%,transparent);",
				"  --dshp-trackEdge:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 7%,transparent);",
				/* 凹槽的两道内阴影要**跟着主题走**：深色主题里轨道本身就是深灰，
				   写死的 rgba(0,0,0,.07) 压上去几乎没有差别（实测深色下轨道是一块
				   平灰板，"凹槽"这件事完全没画出来）。宿主在 :root 上设了
				   color-scheme（light/dark），所以用 light-dark() 直接取对应的强度。
				   ⚠️ 每个变量都写两遍：第二行才带 light-dark()，不支持的浏览器把它
				      当无效声明丢掉，第一行的浅色兜底自动生效（不需要 @supports）。 */
				"  --dshp-grooveTop:rgba(0,0,0,.07);",
				"  --dshp-grooveTop:light-dark(rgba(0,0,0,.07),rgba(0,0,0,.5));",
				"  --dshp-grooveBottom:rgba(255,255,255,.08);",
				"  --dshp-grooveBottom:light-dark(rgba(255,255,255,.08),rgba(255,255,255,.2));",
				/* 滑钮固定白色，**不**跟 bg-layer-1：深色主题里 bg-layer-1 是深灰，
				   钮和轨道（= 反相后的浅色低透明）几乎一个色，滑到哪都看不出来。
				   用户要求深色下也保持白色 —— 浅色主题里 bg-layer-1 本来就是白，
				   写死 #fff 对浅色观感零变化。强制颜色模式下由下面的
				   forced-colors 规则改成 Canvas。 */
				"  --dshp-knob:#fff;",
				"  /* 最高档的渐变终点（紫）：由蓝到紫，档位拉满时一眼看得出来。 */",
				"  --dshp-accent2:#8b5cf6;",
				"  box-sizing:border-box;width:100%;padding:10px 12px 6px;outline:none;",
				/* 不参与 flex 收缩：宿主把滑杆插在一条可伸缩的滚动容器里，
				   容器变矮时默认 flex-shrink:1 会把滑杆压扁（轨道被裁一截）。 */
				"  flex:none;",
				"  /* 光标：平时普通箭头；只有「按住 + 真的移动」同时成立才换成抓握拳头。 */",
				"  cursor:default;",
				"  touch-action:none;user-select:none;",
				"}",
				"/* 只有「按住 + 真的移动」同时成立才变抓握拳头：dshp-sliderActive 是在",
				"   pointermove 里第一次真正拖动时才加上的（dshp-sliderPressed 只表示按下、",
				"   还没动）。所以光标只绑 Active，不绑 Pressed —— 按下去不动仍是普通箭头。",
				"   cursor 可继承，写在 root 上就盖过滑钮与轨道。 */",
				".dshp-sliderActive{cursor:grabbing}",
				".dshp-slider:focus-visible .dshp-sliderTrack{",
				"  /* 焦点圈要能压在填色和轨道上都看得见：内圈一道白（把圈从蓝底上托起来），",
				"     外圈才是主题色。只有外圈时，圈落在深色主题的深底上几乎看不见。 */",
				"  box-shadow:inset 0 0 0 1px var(--dshp-trackEdge),inset 0 1px 2px var(--dshp-grooveTop),",
				"             0 0 0 2px color-mix(in srgb,#fff 72%,transparent),",
				"             0 0 0 4px color-mix(in srgb,var(--dshp-accent) 55%,transparent);",
				"}",
				".dshp-sliderTrack{",
				"  position:relative;height:20px;border-radius:999px;background:var(--dshp-track);",
				"  /* 轨道也做一点材质：口沿压一道内描边 + 上沿一道浅阴影＝「凹槽」。",
				"     底色是文字色 13% 的半透明，凹槽感只能靠阴影给（不能靠改底色，",
				"     那会连带改掉深色主题下轨道与玻璃底的对比）。",
				"     --dshp-grooveTop / -Bottom 是明暗两份强度（见上面的变量定义）。 */",
				"  box-shadow:inset 0 0 0 1px var(--dshp-trackEdge),inset 0 1px 2px var(--dshp-grooveTop),inset 0 -1px 1px var(--dshp-grooveBottom);",
				"  transition:box-shadow var(--dshm-dur-2,180ms) ease;",
				"}",
				"/* 裁剪盒：填色条与粒子层关在这里，圆角由这层给。轨道本身不能开",
				"   overflow:hidden —— 会把焦点外圈一起裁掉。 */",
				".dshp-sliderClip{",
				"  position:absolute;inset:0;border-radius:999px;overflow:hidden;",
				"}",
				"/* ⚠️ 填色条恒宽（整条轨道），右端由 scaleX 缩出来 —— 和滑钮一样是",
				"   transform（合成器属性），走同一条曲线、同一条流水线。",
				"   以前右端用 width 过渡表达：width 是布局属性，换档瞬间宿主 React 重渲染",
				"   抢占主线程时会被饿帧，滑钮（合成器）已经到位、填色（主线程）还停在",
				"   旧宽度 —— 从高档点回低档就是用户反馈的「填充跑到滑钮前面一瞬」。",
				"   现在两者同生同灭，原理上不可能再脱节。",
				"   比例换算：滑钮右缘 = t×行程 + 钮宽，缩放比 = (t×行程 + 钮宽) ÷ 轨道宽，",
				"   由 JS 写成 --dshp-sx（见 writeFill）；缩出来的右边缘永远垫在滑钮底下。 */",
				".dshp-sliderFill{",
				"  position:absolute;left:0;top:0;bottom:0;width:100%;border-radius:999px;",
				"  background:var(--dshp-accent);",
				"  /* ⚠️ 必须裁剪：材质层为了保厚度做了 1/sx 反缩放，反缩放后的层会比",
				"     填色自己的盒子宽得多（布局宽 = 轨道宽 / sx）。不裁的话，颗粒会",
				"     漏到右边那段还没填上的轨道上（实测可见，像掉在灰底上的白点）。 */",
				"  overflow:hidden;",
				"  transform-origin:0 50%;",
				"  transform:scaleX(var(--dshp-sx,0));",
				"  /* 落位动画：稍带回弹的缓动，和滑钮同一条曲线，两者不会脱节。",
				"     时长走 --dshp-dur（交接补完段由 JS 临时改短，见 releaseHandover），默认 380ms。 */",
				"  transition:transform var(--dshp-dur,380ms) cubic-bezier(.32,1.08,.5,1);",
				"}",
				"/* 填充物的「材质层」，两个伪元素各管一半 —— 都不吃 scaleX：",
				"   本层被 scaleX(--dshp-sx) 横向拉过，任何写死的像素厚度都会跟着变厚",
				"   （实测 2px 高光被拉到 4~5px，看着是一圈发虚的浅色光晕，",
				"   不是干净的边）。所以这里用 1/sx 反缩放，把像素厚度还原成恒定值；",
				"   反缩放写进 transform，仍是合成属性，不引入重排。 */",
				"/* 竖向光泽：上重下轻的渐变（横向怎么缩放都不变形）。 */",
				".dshp-sliderFill::after{",
				"  content:'';position:absolute;inset:0;border-radius:inherit;",
				"  /* 反缩放必须夹一个下限：sx=0（填色收到底）时 1/0 是无穷大。 */",
				"  transform:scaleX(calc(1 / max(.02,var(--dshp-sx,.02))));",
				"  transform-origin:0 50%;",
				"  /* 竖向光泽叠在填色上（reference 的材质观：实心色 + 上沿高光）。",
				"     reference 的 fill 只有一层 inset 白 12%；这里白高光由 .dshp-sliderBevel",
				"     画（1px 反缩放，任何宽度都恒定），本层负责整条向上的柔光。 */",
				"  background:linear-gradient(180deg,rgba(255,255,255,.34) 0%,",
				"    rgba(255,255,255,.12) 30%,rgba(255,255,255,0) 54%,",
				"    rgba(0,0,0,.09) 100%);",
				"  opacity:1;transition:opacity 420ms cubic-bezier(.4,0,.2,1);pointer-events:none;",
				"}",
				"/* 最高档换的是紫渐变材质：那套自己带高光和深端，再叠一层白光会发灰，",
				"   所以 Max 时把光泽层淡出（不是硬切），两套材质交接是渐变。 */",
				".dshp-sliderMax .dshp-sliderFill::after{opacity:0}",
				"/* 上下沿各一道 1px 的边光（同样反缩放）：这根实心条才有厚度，",
				"   而不是一张平色纸。左右两端不封口 —— 圆头由 border-radius 给。",
				"   ⚠️ 反缩放由 JS 写成**内联** transform（writeFill 里同一个 sx 顺带算出）：",
				"      写成内联就是为了与样式表解耦 —— 整张样式表被撤掉（slider:false /",
				"      enabled:false）时，这个空盒子什么都不画，也就不会留下一条边光。",
				"      下面这条只是兜底（内联缺失时也还能有正确的厚度）。 */",
				".dshp-sliderBevel{",
				"  position:absolute;left:0;right:0;top:0;bottom:0;border-radius:inherit;",
				"  transform:scaleX(calc(1 / max(.02,var(--dshp-sx,.02))));",
				"  transform-origin:0 50%;",
				"  box-shadow:inset 0 1px 1px rgba(255,255,255,.34),inset 0 -1px 1px rgba(0,0,0,.10);",
				"  pointer-events:none;",
				"}",
				"/* 粒子裁剪层：宽度 = 滑钮右缘（--dshp-fillW），小点被关在里面，",
				"   可见范围自动跟着滑钮走。它**不**随填色平移，否则粒子会跟着手指跳",
				"   （用户反馈过）。落位时它的 width 过渡走主线程，极端情况下慢滑钮一两帧，",
				"   但被切的是轨道末端已经淡到 14% 的小点，看不出来；扎眼的实心填色条",
				"   已经和滑钮同走合成器。 */",
				".dshp-pclip{",
				"  position:absolute;left:0;top:0;bottom:0;",
				"  width:var(--dshp-fillW,0px);overflow:hidden;",
				"  transition:width var(--dshp-dur,380ms) cubic-bezier(.32,1.08,.5,1);",
				"}",
				".dshp-sliderActive .dshp-pclip,",
				".dshp-sliderActive .dshp-sliderFill,",
				".dshp-sliderActive .dshp-sliderKnob{transition:none}",
				"/* 首次定位（刚装上滑杆）不带动画：位置还没量准，动了就是「从左边滑过来」。 */",
				".dshp-first .dshp-pclip,",
				".dshp-first .dshp-sliderFill,",
				".dshp-first .dshp-sliderKnob,",
				".dshp-first .dshp-sliderDot{transition:none}",
				"/* 拖动中提前升到合成层，避免每帧新建图层（属性名要与实际用的一致）。 */",
				".dshp-sliderActive .dshp-sliderKnob,",
				".dshp-sliderActive .dshp-sliderFill{will-change:transform}",
				"/* 刻点也和滑钮同心：内缩一个半径（11px）再减掉点半径（2.5px）。 */",
				".dshp-sliderDots{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 8.5px}",
				/* 刻点：用「叠加一层白」的方式做亮起，配合透明度渐变，
				   两个点之间的切换是平滑过渡而不是硬跳。
				   ⚠️ 别给刻点加 inset 阴影：刻点只有 5px，1px 内阴影会把中心留成
				      3px 的洞 —— 3 倍放大下亮起的点看着是一枚同心圆环，不是实心点。
				      对比度交给 background 的两档颜色，形状交给 transform。 */
				".dshp-sliderDot{",
				"  position:relative;width:5px;height:5px;border-radius:50%;",
				"  background:color-mix(in srgb,var(--dshp-accent) 38%,transparent);",
				"  /* 缩放走 transform（不用独立 scale：那会连带放大位移）。 */",
				"  --dshp-dk:1;",
				"  transform:scale(var(--dshp-dk));",
				"  transition:background-color 280ms cubic-bezier(.4,0,.2,1),",
				"             transform 280ms cubic-bezier(.34,1.4,.64,1);",
				"}",
				".dshp-sliderDot::after{",
				"  content:'';position:absolute;inset:0;border-radius:50%;",
				"  background:color-mix(in srgb,#fff 62%,transparent);",
				"  opacity:0;transition:opacity 260ms cubic-bezier(.4,0,.2,1);",
				"}",
				".dshp-sliderDotOn{background:color-mix(in srgb,#fff 62%,transparent)}",
				".dshp-sliderDotOn::after{opacity:1}",
				".dshp-sliderKnob{",
				"  position:absolute;top:50%;left:0;",
				"  width:22px;height:22px;margin-top:-11px;border-radius:50%;",
				"  background:var(--dshp-knob);",
				"  /* 滑钮的立体感分三段，**必须**都在同一个 box-shadow 里（box-shadow 不叠加，",
				"     后写的规则整条替换前一条 —— 早先 Max 档的紫晕就是这么把内高光吃掉的）：",
				"       ① inset 顶部高光 ② 接触阴影（贴地那圈，小而不透明）③ 抬起阴影（大而淡）",
				"     分离的 ②③ 比单层阴影更像「悬在轨道上」，而不是「贴着一张灰纸」。",
				"     --dshp-knobShadow 只装外部阴影，内高光由下面每条规则统一带上。 */",
				"  --dshp-knobShadow:0 1px 1px rgba(20,30,50,.16),0 2px 6px rgba(20,30,50,.14);",
				"  box-shadow:inset 0 1px 1px rgba(255,255,255,.95),var(--dshp-knobShadow);",
				"  /* ⚠️ 缩放必须写进 transform，不能用独立的 scale 属性：",
				"     独立 scale 以元素中心为基准缩放，会把 translateX 的位移一起放大",
				"     （实测 1.12 倍 → 走满行程时滑钮中心多偏 23px，看着就是跟不上手指）。",
				"     写进 transform 则是先平移后缩放，位置不受影响。",
				"     --dshp-k 是缩放倍数（拖动时 1.12，平时 1）。 */",
				"  --dshp-k:1;",
				"  transform:translateX(var(--dshp-x,0px)) scale(var(--dshp-k));",
				"  /* 点击切换时的过渡要更慢更柔（用户要求不要太快）；",
				"     拖动时被 .dshp-sliderActive 覆盖成 none，所以不影响跟手。 */",
				"  transition:transform var(--dshp-dur,380ms) cubic-bezier(.32,1.08,.5,1);",
				"  pointer-events:none;",
				"}",
				"/* 按住（还没开始拖）与拖动中同款反馈：滑钮微微放大、抬得更高；",
				"   按住时的放大是过渡过去的（此时过渡还开着），所以按下不突兀。",
				"   ⚠️ 只换 --dshp-knobShadow（外面的两段），内高光由基础规则统一提供 ——",
				"      这样加状态永远不会把内高光盖掉。 */",
				".dshp-sliderPressed .dshp-sliderKnob,",
				".dshp-sliderActive .dshp-sliderKnob{--dshp-k:1.12;--dshp-knobShadow:0 2px 3px rgba(20,30,50,.2),0 6px 16px rgba(20,30,50,.2)}",
				"/* 刻点被「越过」时轻轻弹一下（用变量，配合上面的 transition）。 */",
				".dshp-sliderDotOn{--dshp-dk:1.25}",
				"/* 档位名的变化反馈由 JS 的 WAAPI 驱动（见 syncLabelsTo），",
				"   这里只保证属性本身有过渡，避免宿主重渲染时硬切。 */",
				".dshp-levelLabel{",
				"  transition:color 220ms cubic-bezier(.4,0,.2,1),opacity 220ms cubic-bezier(.4,0,.2,1);",
				"}",
				"/* 拖动时把「将要生效」的那一行点亮——滑杆和列表说的是同一件事。",
				"   加上过渡，档位切换时高亮是渐变而不是硬切。 */",
				"[role='menuitemradio']{",
				"  transition:background-color 240ms cubic-bezier(.4,0,.2,1);",
				"}",
				"[role='menuitemradio'][data-dshp-target]{",
				"  background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3b82f6) 10%,transparent);",
				"}",
				"@media (prefers-reduced-motion:reduce){",
				"  .dshp-sliderFill,.dshp-sliderFill::after,.dshp-sliderKnob,.dshp-sliderDot,",
				"  [role='menuitemradio'],.dshp-levelLabel{transition:none}",
				"}",
				"@media (forced-colors:active){",
				"  .dshp-sliderTrack{border:1px solid CanvasText}",
				"  /* 系统配色接管：高光/内阴影/光泽层全部撤掉，只留一片 Highlight，",
				"     不然这些半透明白黑会糊在系统色上。 */",
				"  .dshp-sliderFill{background:Highlight;box-shadow:none}",
				"  .dshp-sliderKnob{background:Canvas;border:1px solid CanvasText}",
				"}",
				/* ---- 紧凑悬浮卡片：310×110、16px 圆角、细边框与柔和阴影 ---- */
				".dshp-levelPage{",
				"  box-sizing:border-box!important;",
				"  width:min(310px,calc(100vw - 24px))!important;min-width:0!important;max-width:min(310px,calc(100vw - 24px))!important;",
				"  height:110px!important;min-height:110px!important;max-height:110px!important;",
				"  padding:0!important;border-radius:16px!important;display:flex!important;flex-direction:column!important;",
				"  border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary,#111) 10%,transparent)!important;",
				"  background-clip:padding-box!important;overflow:hidden!important;",
				"  box-shadow:0 16px 40px -14px rgba(15,23,42,.20),0 4px 14px rgba(15,23,42,.08)!important;",
				"  box-shadow:0 16px 40px -14px light-dark(rgba(15,23,42,.20),rgba(0,0,0,.55)),0 4px 14px light-dark(rgba(15,23,42,.08),rgba(0,0,0,.35)),inset 0 1px 0 light-dark(rgba(255,255,255,.65),rgba(255,255,255,.08))!important;",
				"}",
				".dshp-levelPage .dshp-head{",
				"  box-sizing:border-box;width:100%!important;max-width:none!important;height:66px!important;",
				"  margin:0!important;padding:12px 16px 0!important;border-radius:0!important;",
				"  display:flex!important;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px!important;",
				"  background:transparent!important;flex:none;cursor:pointer;",
				"}",
				".dshp-levelPage .dshp-head:hover,.dshp-levelPage .dshp-head:active{background:transparent!important}",
				".dshp-levelPage .dshp-levelLabel{",
				"  box-sizing:border-box;width:100%;margin:0;padding:0 68px;",
				"  text-align:center;font-size:18px!important;line-height:22px!important;font-weight:600!important;letter-spacing:.1px;",
				"  color:var(--dsw-alias-state-business-primary,#3b82f6);",
				"  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
				"}",
				".dshp-levelPage .dshp-modelRow{",
				"  display:flex;align-items:center;justify-content:center;gap:3px;width:100%;height:20px;padding:0!important;min-width:0;",
				"  color:var(--dsw-alias-label-secondary,#666);font-size:13px;line-height:18px;",
				"}",
				".dshp-levelPage .dshp-modelName{min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:color 160ms ease}",
				".dshp-levelPage .dshp-modelRow:hover .dshp-modelName{color:var(--dsw-alias-label-primary,#333)}",
				".dshp-levelPage .dshp-modelChevron{flex:none;font-size:14px;line-height:18px;opacity:.55;translate:0 -1px;transition:transform 140ms ease}",
				".dshp-levelPage .dshp-head:hover .dshp-modelChevron{transform:translateX(2px)}",
				/* Team：右上角紧凑型开关，不挤占居中标题。 */
				".dshp-levelPage .dshp-teamSwitch{top:10px!important;right:12px!important;height:24px!important;gap:4px!important;padding:0 2px!important;border-radius:6px;font-size:11.5px!important;line-height:16px!important}",
				".dshp-levelPage .dshp-teamTrack{width:30px!important;height:16px!important}",
				".dshp-levelPage .dshp-teamThumb{top:2px!important;left:2px!important;width:12px!important;height:12px!important}",
				".dshp-levelPage .dshp-teamSwitch.dshp-teamOn .dshp-teamThumb,.dshp-levelPage .dshp-teamSwitch[aria-checked='true'] .dshp-teamThumb{transform:translateX(14px)!important}",
				/* 滑杆底部：宽幅胶囊、22px 高轨道、浅灰未选区。 */
				".dshp-levelPage > :has(> .dshp-slider){flex:none!important;height:42px!important;padding:0!important;margin:0!important;overflow:clip!important;display:block!important}",
				".dshp-levelPage .dshp-slider{",
				"  box-sizing:border-box;width:100%!important;height:42px!important;margin:0!important;padding:8px 14px 12px!important;flex:none;",
				"  --dshp-track:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 10%,transparent);",
				"  --dshp-trackEdge:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 5%,transparent);",
				"}",
				".dshp-levelPage .dshp-sliderTrack{height:22px!important;border-radius:999px!important}",
				".dshp-levelPage .dshp-sliderTrack{box-shadow:inset 0 0 0 1px var(--dshp-trackEdge),inset 0 1px 2px var(--dshp-grooveTop)!important}",
				/* 档位圆点：已选区白色、未选区中性灰，对齐浅灰轨道。 */
				".dshp-levelPage .dshp-sliderDot{background:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 26%,transparent)!important}",
				".dshp-levelPage .dshp-sliderDotOn{background:color-mix(in srgb,#fff 78%,transparent)!important}",
				/* 选中填色保持蓝色；Max 档由 fx 段切换为紫渐变。 */
				"@media (prefers-reduced-motion:reduce){.dshp-levelPage .dshp-modelName,.dshp-levelPage .dshp-modelChevron{transition:none}}",
			];
			/* 特效段单独成组：fx:false 或滑杆整段关掉时，一行都不注入。 */
			var fxCss = (cfg.slider === false || cfg.fx === false) ? [] : [
				"/* ---- 特效层（config: fx，默认开）：填色里的流动粒子 + 最高档渐变与绽放 ---- */",
				"/* 小点装在填色内部（见 fill 的 overflow:hidden）。",
				"   ⚠️ 只沿水平方向走：keyframes 里没有任何纵向位移，每个点的 top 固定，",
				"      所以永远不会「从上面/下面钻出来或消失」，只从左端淡入、滑钮处淡出。",
				"   ⚠️ 位移距离必须是**恒定量**：--dshp-trackW（轨道宽度）。",
				"      以前绑 --dshp-fillW（填色宽度），而它拖动时每帧都被重写，",
				"      于是所有粒子跟着手指一起跳 —— 用户反馈的「粒子会跟着动」。",
				"      填色没铺满时，粒子飘出填色就被 overflow:hidden 裁掉，",
				"      看着就是「从左流入、到滑钮处消失」，且完全不受拖动影响。",
				"   ⚠️ 动画只碰 transform + opacity（合成属性）。之前实测掉帧到 33ms 的元凶",
				"      是 background-position / width 这类要重绘或重排的，绝不能再碰",
				"      （粒子层 pclip 的 width 过渡是例外：它只做裁剪，见上面注释）。",
				"   ⚠️ 每个点的 --y/--sz/--dur/--d 都错开，但**亮度 --o 只有三档**：",
				"      同一条轨道上明暗有层次，看着才不像整齐的传送带。 */",
				".dshp-p{",
				"  position:absolute;top:var(--y,50%);left:0;",
				"  width:var(--sz,3px);height:var(--sz,3px);margin-top:calc(var(--sz,3px) / -2);",
				"  border-radius:50%;",
				"  /* --o 是每个点自己的基础亮度；右侧 opacity 由 keyframes 按相位演算。 */",
				"  background:rgba(255,255,255,var(--o,.85));",
				"  opacity:0;pointer-events:none;",
				"  animation:dshpFlow var(--dur,3.6s) linear infinite;",
				"  animation-delay:var(--d,0s);",
				"}",
				"/* 最高档 = 火力全开：粒子跑得明显更快（周期缩到约 55%）；",
				"   其它档位按上面的放慢基准走，对比才拉得开。 */",
				".dshp-sliderMax .dshp-p{animation-duration:calc(var(--dur,3.6s) * .55)}",
				"/* 入场小 → 中段饱满 → 出场收缩：等大的点滑过去像传送带，",
				"   有了大小呼吸才像活的（只动 transform，仍是合成层）。 */",
				"@keyframes dshpFlow{",
				"  0%{transform:translate3d(0,0,0) scale(.45);opacity:0}",
				"  20%{transform:translate3d(calc(var(--dshp-trackW,240px) * .2),0,0) scale(.78);opacity:calc(var(--o,.85) * .55)}",
				"  55%{transform:translate3d(calc(var(--dshp-trackW,240px) * .55),0,0) scale(1);opacity:var(--o,.85)}",
				"  100%{transform:translate3d(var(--dshp-trackW,240px),0,0) scale(.6);opacity:calc(var(--o,.85) * .14)}",
				"}",
				"/* 最高档：填色由蓝渐变到紫。background-image 不可过渡，",
				"   所以渐变单独画在 ::before 上，用 opacity 淡入淡出，切换才是渐变而不是硬切。",
				"   ⚠️ 层的透明度被回归用例盯着（Max 必须恰好是 1、非 Max 恰好是 0），",
				"      要调质感只改下面的 stops，别把 opacity 挪走。 */",
				".dshp-sliderFill::before{",
				"  content:'';position:absolute;inset:0;border-radius:inherit;",
				"  /* 10 段紫渐变，色阶与参考实现 dsh-reasoning-slider 的 .rsm-ultraGradient",
				"     一致（#88A3FE → #93A2FF → #A2A6FF → #ABA8FF → #B2A3FE → #AF99FE →",
				"     #9766E4 → #9766E4 → #714DC7 → #6752C9）：浅处是发白的薰衣草，",
				"     深处压到深紫，看着像一整块被打了光的材质，不是两段颜色硬拼。",
				"     ⚠️ 紫色必须在**滑钮底下之前**就到位：填色右缘恒等于滑钮圆心，",
				"        右端最后约 11px 永远被滑钮盖住 —— 紫堆到 100% 才出来等于没画。",
				"        所以参考的 10 段压进 0~72%，最后 28% 由深紫补到末端。 */",
				"  background:linear-gradient(90deg,",
				"    rgba(136,163,254,0) 0%,",
				"    rgba(147,162,255,.92) 8%,",
				"    rgba(162,166,255,.95) 16%,",
				"    rgba(171,168,255,.95) 24%,",
				"    rgba(178,163,254,.95) 32%,",
				"    rgba(175,153,254,.96) 40%,",
				"    rgba(151,102,228,.97) 48%,",
				"    rgba(151,102,228,.97) 52%,",
				"    rgba(113,77,199,.98) 62%,",
				"    rgba(103,82,201,1) 72%,",
				"    #6752C9 100%);",
				"  opacity:0;transition:opacity 420ms cubic-bezier(.4,0,.2,1);pointer-events:none;",
				"}",
				".dshp-sliderMax .dshp-sliderFill::before{opacity:1}",
				"/* 流动的细颗粒（参考实现的 .rsm-energy）：6 组极小的点按不同周期横移，",
				"   叠在一起像一层会流动的磨砂质感 —— 这是参考那套填充最讲究的一层。",
				"   ⚠️ 用 background-position 是有意的：它只重绘这 20px 高的小条，",
				"      代价远小于再起一层 DOM 粒子；而且位移与 --dshp-fillW 无关",
				"      （它是 background 自己的周期），拖动时不会跟着手指跳。",
				"   ⚠️ 颗粒层是**所有档位**都有的材质，不是 Max 档特效：参考里它在",
				"      .rsm-fill-max 下才显形的唯一原因是它衬的那条紫渐变只出现在顶档；",
				"      本插件把颗粒抽成独立材质层，非 Max 档也有（更贵的那条实心色才需要质感）。 */",
				".dshp-sliderMesh{",
				"  position:absolute;inset:0;border-radius:inherit;",
				"  transform:scaleX(calc(1 / max(.02,var(--dshp-sx,.02))));",
				"  transform-origin:0 50%;",
				"  background-repeat:repeat-x;",
				"  /* 参考实现用的是 62/78/94/70/86/108px 的周期 + 1px 实心点 + 1px 收边。",
				"     ⚠️ 收边必须很短（0.9px → 1.15px）：参考里那些点放大看是**硬边小亮片**，",
				"        早先按 1.6px 收边写成软边，3 倍放大后是一团模糊的光斑，完全不是那个质感。",
				"     ⚠️ 周期也收了一档（40~70px）：填色的 --dshp-sx 在窄档位只有 0.3~0.5，",
				"        颗粒会在视觉上被横向压缩，周期太大会显得稀。 */",
				"  background-size:40px 100%,50px 100%,60px 100%,45px 100%,55px 100%,70px 100%;",
				"  background-image:",
				"    radial-gradient(circle at 8% 26%,rgba(255,255,255,.9) 0 .55px,transparent .85px),",
				"    radial-gradient(circle at 24% 72%,rgba(226,215,255,.8) 0 .55px,transparent .85px),",
				"    radial-gradient(circle at 41% 35%,rgba(255,255,255,.9) 0 .55px,transparent .85px),",
				"    radial-gradient(circle at 59% 79%,rgba(231,211,255,.75) 0 .55px,transparent .85px),",
				"    radial-gradient(circle at 76% 21%,rgba(255,255,255,.86) 0 .55px,transparent .85px),",
				"    radial-gradient(circle at 92% 64%,rgba(242,222,255,.95) 0 .55px,transparent .85px);",
				"  opacity:.4;pointer-events:none;",
				"  animation:dshpMesh 1.1s linear infinite;",
				"  /* 上方更亮、下方略压暗：颗粒跟着填色的受光方向走，不是均匀铺满。 */",
				"  mask-image:linear-gradient(180deg,rgba(0,0,0,1) 0%,rgba(0,0,0,.5) 40%,rgba(0,0,0,.82) 100%);",
				"}",
				"@keyframes dshpMesh{",
				"  from{background-position:0 0,0 0,0 0,0 0,0 0,0 0}",
				"  to{background-position:-40px 0,-50px 0,-60px 0,-45px 0,-55px 0,-70px 0}",
				"}",
				"/* 最高档颗粒更亮、更快：和紫色材质的火力全开呼应（参考里同一招）。 */",
				".dshp-sliderMax .dshp-sliderMesh{opacity:.5;animation-duration:.98s}",
				"/* 绽放环挂在滑钮**里面**：滑钮走到哪它跟到哪，不需要 JS 做任何定位。",
				"   平时 opacity:0 完全看不见，只有 fireBurst() 用 WAAPI 推一遍才散开淡出。 */",
				".dshp-burst,.dshp-burst2{",
				"  position:absolute;top:50%;left:50%;border-radius:50%;",
				"  background-repeat:no-repeat;",
				"  opacity:0;pointer-events:none;",
				"}",
				".dshp-burst{",
				"  width:46px;height:46px;margin:-23px 0 0 -23px;",
				"  background-image:",
				"    radial-gradient(circle at 50% 6%,rgba(255,255,255,.95) 1.2px,transparent 1.5px),",
				"    radial-gradient(circle at 82% 18%,rgba(196,181,253,.9) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 96% 52%,rgba(255,255,255,.8) 1.2px,transparent 1.5px),",
				"    radial-gradient(circle at 80% 84%,rgba(167,139,250,.85) 1.1px,transparent 1.4px),",
				"    radial-gradient(circle at 48% 96%,rgba(255,255,255,.75) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 16% 82%,rgba(196,181,253,.7) 1.2px,transparent 1.5px),",
				"    radial-gradient(circle at 4% 48%,rgba(255,255,255,.8) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 20% 14%,rgba(167,139,250,.8) 1.1px,transparent 1.4px);",
				"}",
				"/* 第二层：更大一圈、点阵角度错开，两层叠着散才像「绽放」而不是一个圆环。 */",
				".dshp-burst2{",
				"  width:58px;height:58px;margin:-29px 0 0 -29px;",
				"  background-image:",
				"    radial-gradient(circle at 66% 8%,rgba(255,255,255,.85) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 94% 34%,rgba(167,139,250,.8) 1.2px,transparent 1.5px),",
				"    radial-gradient(circle at 88% 72%,rgba(255,255,255,.7) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 56% 95%,rgba(196,181,253,.8) 1.2px,transparent 1.5px),",
				"    radial-gradient(circle at 24% 90%,rgba(255,255,255,.75) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 6% 60%,rgba(167,139,250,.7) 1.1px,transparent 1.4px),",
				"    radial-gradient(circle at 12% 24%,rgba(255,255,255,.7) 1px,transparent 1.3px),",
				"    radial-gradient(circle at 42% 3%,rgba(196,181,253,.75) 1.1px,transparent 1.4px);",
				"}",
				"/* 最高档时滑钮带一点紫晕，和渐变终点呼应。 */",
				"/* 最高档时滑钮带一点紫晕，和渐变终点呼应。",
				"   同样只换外部阴影变量：早先这里整条重写 box-shadow，把内高光一起吃掉了 ——",
				"   滑到 Max 时滑钮会从「有立体感的球」变成「一张纯白圆片」。 */",
				".dshp-sliderMax .dshp-sliderKnob{",
				"  --dshp-knobShadow:0 1px 3px rgba(20,30,50,.28),0 3px 10px rgba(20,30,50,.16),",
				"                   0 0 12px color-mix(in srgb,var(--dshp-accent2) 55%,transparent);",
				"}",
				/* ⚠️ 档位名**不在**滑杆里面：它在顶部灰框 .dshp-head 里，而 head 与滑杆
				   是菜单的两个兄弟子节点。以前写 `.dshp-sliderMax .dshp-levelLabel`
				   是后代选择器，永远匹配不到（实测：滑到 Max 时标签仍是蓝 #3b82f6）。
				   改成从等级页这一层往下找 —— :has 的可用性早于本文件已在用的
				   color-mix，不会引入新的兼容要求。 */
				"/* 顶部档位名在 Max 档跟着变紫：状态色统一（选择器必须是兄弟可达的层级） */",
				".dshp-levelPage:has(.dshp-sliderMax) .dshp-levelLabel{color:var(--dshp-accent2)}",
				"/* 最高档时滑钮像个小光源：粒子染上淡紫，和右侧的紫色渐变连成一片。 */",
				".dshp-sliderMax .dshp-p{background:rgba(233,226,255,var(--o,.85))}",
				"/* 拖动中不逐个提亮（会把 --o 的层次抹平），而是加一圈柔和外发光。 */",
				".dshp-sliderActive .dshp-p{box-shadow:0 0 4px rgba(255,255,255,.55)}",
				"/* 刚装上那两帧（dshp-first，菜单正分帧长出来）不放粒子，避免跟着几何校正跳。 */",
				".dshp-first .dshp-p{animation:none;opacity:0}",
				"/* 用户要求减少动效时：粒子彻底静止（上面的 transition:none 管不到 @keyframes 动画）。",
				"   绽放本就有 JS 侧 matchMedia 检查，这里只补 CSS 粒子这一段。 */",
				"@media (prefers-reduced-motion:reduce){",
				"  .dshp-p{animation:none;opacity:0}",
				"  .dshp-burst,.dshp-burst2{display:none}",
				"}",
			];
			return glassCss.concat(sliderCss).concat(fxCss).join("\n");
		}

		var styleEl = null;
		var current = { enabled: DEFAULTS.enabled, glass: DEFAULTS.glass, tintAlpha: DEFAULTS.tintAlpha, blurPx: DEFAULTS.blurPx, slider: DEFAULTS.slider, fx: DEFAULTS.fx };

		function drop() {
			if (typeof document === "undefined") return;
			if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
			styleEl = null;
			document.documentElement.classList.remove(ROOT_CLASS);
		}

		function ensure(cfg) {
			if (typeof document === "undefined") return;
			current = cfg;
			var root = document.documentElement;
			root.setAttribute("data-dshp", cfg.enabled && cfg.glass ? "on" : "off");
			/* 整张表该撤下的唯一情况：毛玻璃与滑杆**两段都关**（或整层停用）。
			   只关其一时仍要注入——否则 slider 开着却没有它的样式。 */
			if (!cfg.enabled || (cfg.glass === false && cfg.slider === false)) {
				drop();
				return;
			}
			var css = buildCss(cfg);
			if (!styleEl) {
				styleEl = document.createElement("style");
				styleEl.setAttribute("data-plugin", NS);
				/* head 可能还没就绪（启动早期）：退回 documentElement，别抛。 */
				var host = document.head || document.documentElement;
				if (!host) return;
				host.appendChild(styleEl);
			}
			if (styleEl.textContent !== css) styleEl.textContent = css;
			root.classList.add(ROOT_CLASS);
		}

		/* ---------- cordis 客户端插件入口 ---------- */
		var inject = [];

		function apply(ctx) {
			/* ⚠️ 这一层是**纯锦上添花**：任何一步出问题都必须咽下去，
			   绝不能让插件的激活失败——宿主把"条目没激活"当致命错误，
			   整个 App 会弹"应用无法启动"，代价远大于少一层毛玻璃。 */
			var cfg;
			try { cfg = readConfig(ctx); } catch (err) { cfg = null; }
			if (!cfg) return;
			/* enabled:false = **整层**停用（配置注释承诺的行为）：样式、滑杆、
			   两条 document 桥接、导航观察器全部撤掉，界面回到宿主原样。
			   以前这里只撤毛玻璃，滑杆与观察器照常运行，排障/A-B 时是误导。 */
			if (!cfg.enabled) {
				try { setSlider(false); } catch (err) { /* 静默 */ }
				try { ensure(cfg); } catch (err) { /* 静默 */ }
				return;
			}
			try { ensure(cfg); } catch (err) { /* 注入失败：静默 */ }
			try { setSlider(cfg.slider !== false); } catch (err) { /* 同上 */ }
			try { installTeamBridge(ctx); } catch (err) { /* 宿主没提供团队服务时静默降级 */ }
		}

		exports.apply = apply;
		exports.inject = inject;

		/* 运行时开关：DevTools 里 dshUiPolish.setGlass(false) 立刻还原成宿主原样。 */
		if (typeof window !== "undefined") {
			try {
				window.dshUiPolish = {
					setGlass: function (on) {
						ensure({ enabled: true, glass: on !== false, tintAlpha: current.tintAlpha, blurPx: current.blurPx, slider: current.slider !== false, fx: current.fx });
						return on !== false;
					},
					setTint: function (next) {
						var alpha = Number(next);
						if (Number.isFinite(alpha) && alpha > 0 && alpha <= 1) current.tintAlpha = alpha;
						ensure({ enabled: true, glass: true, tintAlpha: current.tintAlpha, blurPx: current.blurPx, slider: current.slider !== false, fx: current.fx });
						return current.tintAlpha;
					},
					/* off/on = 整层开关（与 enabled:false 同义）：毛玻璃 + 滑杆 + 桥接全撤/全回。 */
					off: function () {
						try { setSlider(false); } catch (err) { /* 忽略 */ }
						return window.dshUiPolish.setGlass(false);
					},
					on: function () {
						var r = window.dshUiPolish.setGlass(true);
						try { setSlider(true); } catch (err) { /* 忽略 */ }
						return r;
					},
					/* 推理等级滑杆的开关 */
					setSlider: setSlider,
					/* 特效层开关（填色粒子 / 最高档渐变 / 绽放）：只重注入样式表，滑杆不重建。 */
					setFx: function (on) {
						current.fx = on !== false;
						try {
							ensure({ enabled: current.enabled, glass: current.glass !== false,
								tintAlpha: current.tintAlpha, blurPx: current.blurPx,
								slider: current.slider !== false, fx: current.fx });
						} catch (err) { /* 忽略 */ }
						return current.fx;
					},
					/* 排障/测试用：手动对一个菜单装滑杆，返回装了没有。 */
					enhanceMenu: function (menu) { return enhanceModelMenu(menu || document.querySelector("[role='menu']")); },
					version: "0.3.1",
				};
			} catch (err) {
				/* window 被冻结之类：不影响样式层。 */
			}
		}

		/* 仅供测试断言 */
		exports.__config = readConfig;
		exports.__css = buildCss;
		return module.exports;
	},
});
