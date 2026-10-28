/* ============================================================================
 * AutoBackup —— DoL 存档自动备份（显式下载 / 隐式本地保存）
 *
 * 目标环境：Degrees of Lewdity 0.5.12.13 (SugarCube 2.36.1) + ModLoader
 * 依赖的引擎 API：Save.serialize / Save.deserialize / Config.saves.isAllowed
 *                 State / Time / Wikifier.wikifyEval
 *
 * 设计要点
 *  - 页面（Twee）只负责渲染，所有动作都走 window.DolAutoBackup.*
 *  - 配置唯一真源是存档变量 $abCfg（原版 <<checkbox>> / <<radiobutton>> 直接写它）
 *  - 隐式备份存放在独立的 IndexedDB（DoLAutoBackup），游戏存档列表里看不到；
 *    IndexedDB 不可用时退化为 localStorage
 *  - 任何异常都吞掉并记录，绝不让备份功能把游戏弄崩
 * ========================================================================== */
(function () {
	"use strict";

	var VERSION = "1.0.0";

	var CFG_VERSION = 1;

	/* 默认配置：值会被写进 $abCfg，checkbox / radiobutton 直接改它 */
	var DEFAULTS = {
		enabled: true,        // 总开关
		explicit: false,      // 显式备份：每次下载一个 .save 文件
		implicit: true,       // 隐式备份：后台写进本地数据库
		intervalMin: "15",    // 间隔（分钟）
		keep: "20",           // 隐式备份保留份数
		view: "main",         // main / list
		pendingId: 0,         // 待确认恢复的备份 id
		pendingDelete: 0,     // 待确认删除的备份 id
		confirmClear: false,  // 待确认清空
		lastAt: 0,            // 上次成功备份时间戳
		lastMode: "",         // 上次方式
		lastError: "",
	};

	var STORE = {
		dbName: "DoLAutoBackup",
		osName: "backups",
		lsKey: "dolAutoBackup.backups.v1",
		backend: "idb",       // idb / ls / none
	};

	var TICK_GUARD_MS = 5000;
	var AUTO_START_DELAY_MS = 4000;

	var cache = {
		list: null,           // null = 还没读过；[] = 读过但是空的
		loading: false,
		error: "",
		copyText: "",
	};

	var lastMessage = "";
	var lastTickAt = 0;
	var tickTimer = null;
	var booted = false;
	var dbPromise = null;

	/* ------------------------------------------------------------------ *
	 * 基础工具
	 * ------------------------------------------------------------------ */

	function log() {
		try {
			if (window.console && console.warn) {
				var args = Array.prototype.slice.call(arguments);
				args.unshift("[AutoBackup]");
				console.warn.apply(console, args);
			}
		} catch (e) { /* 忽略 */ }
	}

	function errText(e) {
		if (!e) return "未知错误";
		if (typeof e === "string") return e;
		if (e.message) return e.message;
		return String(e);
	}

	function pad2(n) {
		return n < 10 ? "0" + n : "" + n;
	}

	function fmtTime(ts) {
		if (!ts) return "从未";
		try {
			var d = new Date(ts);
			return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
				" " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
		} catch (e) {
			return "未知时间";
		}
	}

	function fmtSize(bytes) {
		var b = Number(bytes) || 0;
		if (b < 1024) return b + " B";
		if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
		return (b / 1024 / 1024).toFixed(1) + " MB";
	}

	function fileStamp(ts) {
		var d = new Date(ts || Date.now());
		return "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
			"-" + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
	}

	function stateVars() {
		try {
			if (typeof State !== "undefined" && State && State.variables) return State.variables;
		} catch (e) { /* 忽略 */ }
		return null;
	}

	/* ------------------------------------------------------------------ *
	 * 配置（$abCfg）
	 * ------------------------------------------------------------------ */

	function ensureConfig() {
		var vars = stateVars();
		if (!vars) return Object.assign({}, DEFAULTS);

		var cfg = vars.abCfg;
		if (!cfg || typeof cfg !== "object") {
			cfg = {};
			Object.keys(DEFAULTS).forEach(function (k) {
				cfg[k] = DEFAULTS[k];
			});
			cfg.schema = CFG_VERSION;
			vars.abCfg = cfg;
			return cfg;
		}

		/* 老存档 / 新版本字段补齐 */
		Object.keys(DEFAULTS).forEach(function (k) {
			if (typeof cfg[k] === "undefined" || cfg[k] === null) cfg[k] = DEFAULTS[k];
		});
		cfg.schema = CFG_VERSION;
		return cfg;
	}

	function cfgValue(key) {
		var cfg = ensureConfig();
		var v = cfg[key];
		return typeof v === "undefined" ? DEFAULTS[key] : v;
	}

	function intervalMs() {
		var m = Number(cfgValue("intervalMin"));
		if (!isFinite(m) || m < 1) m = 15;
		if (m > 720) m = 720;
		return m * 60 * 1000;
	}

	function keepCount() {
		var k = Number(cfgValue("keep"));
		if (!isFinite(k) || k < 1) k = 20;
		if (k > 200) k = 200;
		return k;
	}

	/* ------------------------------------------------------------------ *
	 * 存档读取
	 * ------------------------------------------------------------------ */

	function saveAllowed() {
		try {
			if (typeof Config !== "undefined" && Config && Config.saves &&
				typeof Config.saves.isAllowed === "function") {
				return !!Config.saves.isAllowed();
			}
		} catch (e) { /* 忽略 */ }
		return true;
	}

	function gameInfo() {
		var out = { days: null, passage: "", saveName: "" };
		try {
			if (typeof Time !== "undefined" && Time && isFinite(Time.days)) {
				out.days = Math.floor(Time.days);
			}
		} catch (e) { /* 忽略 */ }
		try {
			if (typeof State !== "undefined" && State && State.passage) out.passage = State.passage;
		} catch (e) { /* 忽略 */ }
		try {
			var vars = stateVars();
			if (vars && typeof vars.saveName === "string") out.saveName = vars.saveName;
		} catch (e) { /* 忽略 */ }
		return out;
	}

	/* 返回 { ok, text, reason } */
	function serializeSave() {
		try {
			if (typeof Save === "undefined" || !Save || typeof Save.serialize !== "function") {
				return { ok: false, text: "", reason: "游戏存档接口不可用" };
			}
			if (!saveAllowed()) {
				return { ok: false, text: "", reason: "当前段落禁止存档" };
			}
			var text = Save.serialize();
			if (!text || typeof text !== "string") {
				return { ok: false, text: "", reason: "存档内容为空" };
			}
			return { ok: true, text: text, reason: "" };
		} catch (e) {
			return { ok: false, text: "", reason: errText(e) };
		}
	}

	/* 能不能在“现在”做一次备份 */
	function canBackup() {
		try {
			if (typeof State === "undefined" || !State) return { ok: false, reason: "游戏尚未开始" };
			if (!State.active) return { ok: false, reason: "游戏尚未开始" };
			var p = State.passage || "";
			if (p === "Start" || p === "Start2" || p === "") return { ok: false, reason: "还在开始界面" };
			var vars = stateVars() || {};
			if (typeof vars.intro !== "undefined" && vars.intro === 0) return { ok: false, reason: "角色创建中" };
			if (vars.combat) return { ok: false, reason: "战斗中" };
			if (vars.dancing) return { ok: false, reason: "事件结算中" };
			if (vars.replayScene) return { ok: false, reason: "回放场景中" };
			if (!saveAllowed()) return { ok: false, reason: "当前段落禁止存档" };
			return { ok: true, reason: "" };
		} catch (e) {
			return { ok: false, reason: errText(e) };
		}
	}

	/* ------------------------------------------------------------------ *
	 * 下载（显式备份）
	 * ------------------------------------------------------------------ */

	function makeFileName(rec) {
		var day = rec && rec.days !== null && typeof rec.days !== "undefined" ? "-day" + rec.days : "";
		return "DoL-backup-" + fileStamp(rec && rec.ts ? rec.ts : Date.now()) + day + ".save";
	}

	/* 返回 saveAs / download / failed */
	function downloadText(text, name) {
		/* 1) 游戏自带的 saveAs（FileSaver），与游戏“导出存档”完全同一条路径 */
		try {
			if (typeof window.saveAs === "function") {
				window.saveAs(new Blob([text], { type: "text/plain;charset=UTF-8" }), name);
				return "saveAs";
			}
		} catch (e) {
			log("saveAs failed", e);
		}

		/* 2) 自己造 a[download]，Chrome / Edge / 安卓 Chrome 都可 */
		try {
			var blob = new Blob([text], { type: "text/plain;charset=UTF-8" });
			var url = (window.URL || window.webkitURL).createObjectURL(blob);
			var a = document.createElement("a");
			a.href = url;
			a.download = name;
			a.rel = "noopener";
			a.style.display = "none";
			document.body.appendChild(a);
			a.click();
			setTimeout(function () {
				try {
					document.body.removeChild(a);
					(window.URL || window.webkitURL).revokeObjectURL(url);
				} catch (e) { /* 忽略 */ }
			}, 40000);
			return "download";
		} catch (e) {
			log("anchor download failed", e);
		}

		return "failed";
	}

	/* ------------------------------------------------------------------ *
	 * 隐式备份存储层（IndexedDB，失败退 localStorage）
	 * ------------------------------------------------------------------ */

	function getDB() {
		if (dbPromise) return dbPromise;

		dbPromise = new Promise(function (resolve, reject) {
			if (typeof indexedDB === "undefined" || !indexedDB) {
				reject(new Error("indexedDB 不可用"));
				return;
			}
			var req;
			try {
				req = indexedDB.open(STORE.dbName, 1);
			} catch (e) {
				reject(e);
				return;
			}
			req.onupgradeneeded = function () {
				try {
					var db = req.result;
					if (!db.objectStoreNames.contains(STORE.osName)) {
						db.createObjectStore(STORE.osName, { keyPath: "id" });
					}
				} catch (e) { /* 忽略 */ }
			};
			req.onsuccess = function () { resolve(req.result); };
			req.onerror = function () { reject(req.error || new Error("indexedDB 打开失败")); };
			req.onblocked = function () { reject(new Error("indexedDB 被占用")); };
		}).catch(function (e) {
			dbPromise = null;
			throw e;
		});

		return dbPromise;
	}

	function idbAll() {
		return getDB().then(function (db) {
			return new Promise(function (resolve, reject) {
				var out = [];
				var tx;
				try {
					tx = db.transaction(STORE.osName, "readonly");
				} catch (e) {
					reject(e);
					return;
				}
				var req = tx.objectStore(STORE.osName).openCursor();
				req.onsuccess = function () {
					var cur = req.result;
					if (cur) {
						out.push(cur.value);
						cur.continue();
					}
				};
				tx.oncomplete = function () { resolve(out); };
				tx.onerror = function () { reject(tx.error || new Error("读取失败")); };
				tx.onabort = function () { reject(tx.error || new Error("读取被中断")); };
			});
		});
	}

	function idbPut(rec) {
		return getDB().then(function (db) {
			return new Promise(function (resolve, reject) {
				var tx;
				try {
					tx = db.transaction(STORE.osName, "readwrite");
				} catch (e) {
					reject(e);
					return;
				}
				tx.objectStore(STORE.osName).put(rec);
				tx.oncomplete = function () { resolve(true); };
				tx.onerror = function () { reject(tx.error || new Error("写入失败")); };
				tx.onabort = function () { reject(tx.error || new Error("写入被中断")); };
			});
		});
	}

	function idbDel(id) {
		return getDB().then(function (db) {
			return new Promise(function (resolve, reject) {
				var tx;
				try {
					tx = db.transaction(STORE.osName, "readwrite");
				} catch (e) {
					reject(e);
					return;
				}
				tx.objectStore(STORE.osName).delete(id);
				tx.oncomplete = function () { resolve(true); };
				tx.onerror = function () { reject(tx.error || new Error("删除失败")); };
			});
		});
	}

	function idbGet(id) {
		return getDB().then(function (db) {
			return new Promise(function (resolve, reject) {
				var tx;
				try {
					tx = db.transaction(STORE.osName, "readonly");
				} catch (e) {
					reject(e);
					return;
				}
				var req = tx.objectStore(STORE.osName).get(id);
				req.onsuccess = function () { resolve(req.result || null); };
				req.onerror = function () { reject(req.error || new Error("读取单条失败")); };
			});
		});
	}

	function idbClear() {
		return getDB().then(function (db) {
			return new Promise(function (resolve, reject) {
				var tx;
				try {
					tx = db.transaction(STORE.osName, "readwrite");
				} catch (e) {
					reject(e);
					return;
				}
				tx.objectStore(STORE.osName).clear();
				tx.oncomplete = function () { resolve(true); };
				tx.onerror = function () { reject(tx.error || new Error("清空失败")); };
			});
		});
	}

	/* --- localStorage 兜底（容量小，只留最新几份） --- */

	function lsRead() {
		try {
			var raw = window.localStorage.getItem(STORE.lsKey);
			if (!raw) return [];
			var arr = JSON.parse(raw);
			return Array.isArray(arr) ? arr : [];
		} catch (e) {
			return [];
		}
	}

	function lsWrite(arr) {
		try {
			window.localStorage.setItem(STORE.lsKey, JSON.stringify(arr));
			return true;
		} catch (e) {
			/* 超配额：从最旧的开始砍 */
			var list = arr.slice();
			while (list.length > 1) {
				list.pop();
				try {
					window.localStorage.setItem(STORE.lsKey, JSON.stringify(list));
					return true;
				} catch (e2) { /* 继续砍 */ }
			}
			return false;
		}
	}

	/* --- 统一存储 API --- */

	function storeAll() {
		if (STORE.backend === "none") return Promise.reject(new Error("浏览器存储不可用"));

		return idbAll().then(function (rows) {
			STORE.backend = "idb";
			if (cache.error) cache.error = "";
			return rows;
		}).catch(function (e) {
			log("indexedDB 不可用，改用 localStorage", e);
			STORE.backend = "ls";
			return lsRead();
		});
	}

	function storePut(rec) {
		if (STORE.backend === "none") return Promise.reject(new Error("浏览器存储不可用"));

		if (STORE.backend === "idb") {
			return idbPut(rec).catch(function (e) {
				log("indexedDB 写入失败，改用 localStorage", e);
				STORE.backend = "ls";
				return storePut(rec);
			});
		}
		var arr = lsRead().filter(function (r) { return r.id !== rec.id; });
		arr.push(rec);
		arr.sort(function (a, b) { return b.ts - a.ts; });
		lsWrite(arr.slice(0, Math.max(keepCount(), 3)));
		return Promise.resolve(true);
	}

	function storeDel(id) {
		if (STORE.backend === "idb") {
			return idbDel(id).catch(function (e) {
				log("indexedDB 删除失败", e);
			});
		}
		if (STORE.backend === "ls") {
			lsWrite(lsRead().filter(function (r) { return r.id !== id; }));
		}
		return Promise.resolve(true);
	}

	/* 只取单条（含存档文本），用于恢复/导出，避免把全部存档常驻内存 */
	function storeGet(id) {
		id = Number(id);
		if (STORE.backend === "idb") {
			return idbGet(id).catch(function (e) {
				log("indexedDB 读取单条失败", e);
				return null;
			});
		}
		var rows = lsRead();
		for (var i = 0; i < rows.length; i++) {
			if (Number(rows[i].id) === id) return Promise.resolve(rows[i]);
		}
		return Promise.resolve(null);
	}

	function storeClear() {
		if (STORE.backend === "idb") {
			return idbClear().catch(function (e) {
				log("indexedDB 清空失败", e);
			});
		}
		if (STORE.backend === "ls") lsWrite([]);
		return Promise.resolve(true);
	}

	/* ------------------------------------------------------------------ *
	 * 列表缓存
	 * ------------------------------------------------------------------ */

	function sortRows(rows) {
		return rows.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
	}

	function stripText(r) {
		if (!r) return r;
		var out = {};
		Object.keys(r).forEach(function (k) {
			if (k !== "text") out[k] = r[k];
		});
		out.hasText = !!r.text;
		return out;
	}

	function mergeRows(loaded) {
		loaded = Array.isArray(loaded) ? loaded : [];
		var known = {};
		loaded.forEach(function (r) { known[r.id] = true; });
		(cache.list || []).forEach(function (r) {
			if (!known[r.id]) loaded.push(r);
		});
		return sortRows(loaded);
	}

	function loadList() {
		if (cache.loading) return Promise.resolve(cache.list || []);
		cache.loading = true;
		return storeAll().then(function (rows) {
			cache.list = mergeRows((rows || []).map(stripText));
			cache.loading = false;
			return cache.list;
		}).catch(function (e) {
			cache.loading = false;
			cache.error = "读取备份失败：" + errText(e);
			if (!cache.list) cache.list = [];
			return cache.list;
		});
	}

	function ensureLoaded() {
		if (cache.list !== null) return Promise.resolve(cache.list);
		return loadList().then(function (rows) {
			rerender();
			return rows;
		});
	}

	function listRows() {
		if (cache.list === null) {
			loadList().then(function () { rerender(); });
			return [];
		}
		var cfg = ensureConfig();
		var pid = Number(cfg.pendingId) || 0;
		var pdel = Number(cfg.pendingDelete) || 0;
		return cache.list.map(function (r) {
			return {
				id: r.id,
				when: fmtTime(r.ts),
				days: (r.days === null || typeof r.days === "undefined") ? "?" : r.days,
				sizeText: fmtSize(r.size),
				mode: r.mode === "implicit" ? "隐式" : String(r.mode || "隐式"),
				pending: Number(r.id) === pid,
				pendingDelete: Number(r.id) === pdel,
			};
		});
	}

	function isLoading() {
		return cache.list === null || cache.loading;
	}

	/* ------------------------------------------------------------------ *
	 * 备份
	 * ------------------------------------------------------------------ */

	function rotate() {
		var keep = keepCount();
		if (!cache.list) return Promise.resolve();

		/* 以内存缓存为准（它刚被写入新记录），避免一次读取失败把界面列表清空 */
		var sorted = sortRows(cache.list);
		var doomed = sorted.slice(keep);
		cache.list = sorted.slice(0, keep);

		return doomed.reduce(function (p, r) {
			return p.then(function () { return storeDel(r.id); });
		}, Promise.resolve()).catch(function (e) {
			log("轮转失败", e);
		});
	}

	/* opts: { kind: "auto" | "manual" | "exportOnly", onlyImplicit: bool } */
	function runBackup(opts) {
		opts = opts || {};
		var cfg = ensureConfig();
		var check = canBackup();
		if (!check.ok) {
			lastMessage = "无法备份：" + check.reason;
			return Promise.resolve({ ok: false, reason: check.reason });
		}

		cfg.lastError = "";

		var ser = serializeSave();
		if (!ser.ok) {
			lastMessage = "无法备份：" + ser.reason;
			cfg.lastError = ser.reason;
			return Promise.resolve({ ok: false, reason: ser.reason });
		}

		var g = gameInfo();
		var rec = {
			id: Date.now(),
			ts: Date.now(),
			days: g.days,
			passage: g.passage,
			saveName: g.saveName,
			size: ser.text.length,
			app: VERSION,
		};

		var doExplicit = opts.exportOnly ? true : (opts.onlyImplicit ? false : !!cfg.explicit);
		var doImplicit = opts.exportOnly ? false : (opts.onlyExplicit ? false : !!cfg.implicit);

		if (!doExplicit && !doImplicit) {
			lastMessage = "显式备份与隐式备份都关着，没有做任何事";
			return Promise.resolve({ ok: false, reason: "两种方式都关闭" });
		}

		var done = [];

		var explicitFailed = false;

		if (doExplicit) {
			var how = downloadText(ser.text, makeFileName(rec));
			if (how === "failed") {
				explicitFailed = true;
				cache.copyText = ser.text;
				done.push("显式(失败)");
			} else {
				done.push("显式");
			}
		}

		var chain = Promise.resolve();

		if (doImplicit) {
			rec.mode = "implicit";
			rec.text = ser.text;
			cache.list = sortRows([rec].concat(cache.list || [])).slice(0, Math.max(keepCount(), 1));
			chain = storePut(Object.assign({}, rec)).then(function () {
				done.push("隐式");
				return rotate();
			}).catch(function (e) {
				cfg.lastError = "隐式备份写入失败：" + errText(e);
				lastMessage = cfg.lastError;
			});
		}

		return chain.then(function () {
			cfg.lastAt = Date.now();
			cfg.lastMode = done.join("+");
			if (explicitFailed && !cfg.lastError) {
				lastMessage = "下载被浏览器拒绝，已改为显示存档文本（复制后可手动保存）";
			} else {
				lastMessage = "已备份：" + (done.length ? done.join("、") : "无");
			}
			rerender();
			return { ok: true };
		});
	}

	/* ------------------------------------------------------------------ *
	 * 界面动作
	 * ------------------------------------------------------------------ */

	function setView(v) {
		var cfg = ensureConfig();
		cfg.view = v === "list" ? "list" : "main";
		cfg.pendingId = 0;
		cfg.pendingDelete = 0;
		cfg.confirmClear = false;
		scheduleRerender();
	}

	function status() {
		var cfg = ensureConfig();
		var rows = cache.list || [];
		var bytes = rows.reduce(function (a, r) { return a + (Number(r.size) || 0); }, 0);
		var backendText = STORE.backend === "idb" ? "本地数据库"
			: STORE.backend === "ls" ? "浏览器缓存(降级)"
				: "不可用";

		return {
			version: VERSION,
			lastText: cfg.lastAt ? fmtTime(cfg.lastAt) : "从未",
			lastMode: cfg.lastMode || "",
			enabled: !!cfg.enabled,
			count: rows.length,
			sizeText: fmtSize(bytes),
			backend: backendText,
			loading: isLoading(),
			message: lastMessage,
			error: cfg.lastError || cache.error || "",
			canNow: canBackup(),
		};
	}

	function rerender() {
		try {
			var host = document.getElementById("customOverlayContent");
			if (!host || !host.querySelector("[data-ab-page]")) return;

			var sc = window.SugarCube;
			var wikifier = (sc && sc.Wikifier) ? sc.Wikifier
				: (typeof Wikifier !== "undefined" ? Wikifier : null);
			if (!wikifier || typeof wikifier.wikifyEval !== "function") return;

			var frag = wikifier.wikifyEval("<<abPage>>");
			if (!frag) return;
			host.innerHTML = "";
			host.appendChild(frag);
		} catch (e) {
			log("重绘失败", e);
		}
	}

	function scheduleRerender() {
		setTimeout(rerender, 0);
	}

	/* ------------------------------------------------------------------ *
	 * 单份备份的操作
	 * ------------------------------------------------------------------ */

	function requestRestore(id) {
		var cfg = ensureConfig();
		cfg.pendingId = Number(id) || 0;
		cfg.pendingDelete = 0;
		scheduleRerender();
	}

	function closeOverlaySafe() {
		try {
			if (typeof window.closeOverlay === "function") {
				window.closeOverlay();
				return;
			}
		} catch (e) { /* 忽略 */ }
		try {
			var el = document.getElementById("customOverlay");
			if (el) el.classList.add("hidden");
		} catch (e) { /* 忽略 */ }
	}

	function confirmRestore(id) {
		var cfg = ensureConfig();
		cfg.pendingId = 0;

		storeGet(id).then(function (rec) {
			if (!rec || !rec.text) {
				lastMessage = "恢复失败：找不到这份备份的数据";
				scheduleRerender();
				return;
			}

			closeOverlaySafe();

			try {
				if (typeof Save === "undefined" || !Save || typeof Save.deserialize !== "function") {
					lastMessage = "恢复失败：游戏存档接口不可用";
					return;
				}
				var meta = Save.deserialize(rec.text);
				if (meta === null) {
					lastMessage = "恢复失败：备份数据无法解析";
					try {
						if (window.UI && UI.alert) UI.alert("恢复失败：这份备份的数据无法解析");
					} catch (e) { /* 忽略 */ }
				}
			} catch (e) {
				log("恢复异常", e);
				lastMessage = "恢复失败：" + errText(e);
			}
		}).catch(function (e) {
			lastMessage = "恢复失败：" + errText(e);
			scheduleRerender();
		});
	}

	function askDelete(id) {
		var cfg = ensureConfig();
		cfg.pendingDelete = Number(id) || 0;
		cfg.pendingId = 0;
		scheduleRerender();
	}

	function deleteOne(id) {
		var cfg = ensureConfig();
		cfg.pendingDelete = 0;
		id = Number(id);

		if (cache.list) {
			cache.list = cache.list.filter(function (r) { return Number(r.id) !== id; });
		}
		storeDel(id).then(function () {
			lastMessage = "已删除 1 份隐式备份";
			scheduleRerender();
		});
	}

	function exportOne(id) {
		storeGet(id).then(function (rec) {
			if (!rec || !rec.text) {
				lastMessage = "导出失败：找不到这份备份的数据";
				scheduleRerender();
				return;
			}
			var how = downloadText(rec.text, makeFileName(rec));
			lastMessage = how === "failed" ? "导出失败：浏览器拒绝了下载" : "已导出 .save 文件";
			scheduleRerender();
		}).catch(function (e) {
			lastMessage = "导出失败：" + errText(e);
			scheduleRerender();
		});
	}

	function askClear() {
		ensureConfig().confirmClear = true;
		scheduleRerender();
	}

	function clearAll(confirmFlag) {
		var cfg = ensureConfig();
		cfg.confirmClear = false;
		if (!confirmFlag) {
			scheduleRerender();
			return;
		}
		cache.list = [];
		storeClear().then(function () {
			lastMessage = "已清空全部隐式备份";
			scheduleRerender();
		});
	}

	function manualBackup() {
		ensureLoaded().then(function () { return runBackup({ kind: "manual" }); });
	}

	function manualExport() {
		ensureLoaded().then(function () { return runBackup({ kind: "manual", exportOnly: true }); });
	}

	function copySave() {
		var ser = serializeSave();
		if (!ser.ok) {
			lastMessage = "复制失败：" + ser.reason;
			scheduleRerender();
			return;
		}

		var done = function () {
			cache.copyText = "";
			lastMessage = "存档文本已复制到剪贴板";
			scheduleRerender();
		};
		var fallback = function () {
			cache.copyText = ser.text;
			lastMessage = "剪贴板不可用，已显示文本，请手动全选复制";
			scheduleRerender();
		};

		try {
			if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
				navigator.clipboard.writeText(ser.text).then(done).catch(fallback);
				return;
			}
		} catch (e) { /* 忽略 */ }
		fallback();
	}

	function copyFallbackText() {
		return cache.copyText || "";
	}

	/* ------------------------------------------------------------------ *
	 * 定时器
	 * ------------------------------------------------------------------ */

	function queueTick(delay, reason) {
		if (tickTimer) return;
		tickTimer = setTimeout(function () {
			tickTimer = null;
			tick(reason);
		}, Math.max(0, delay || 0));
	}

	function tick() {
		try {
			var now = Date.now();
			if (now - lastTickAt < TICK_GUARD_MS) return;
			lastTickAt = now;

			var cfg = ensureConfig();
			if (!cfg.enabled) return;
			if (!cfg.explicit && !cfg.implicit) return;

			var last = Number(cfg.lastAt) || 0;
			if (last && now - last < intervalMs()) return;

			var check = canBackup();
			if (!check.ok) return;

			runBackup({ kind: "auto" }).catch(function (e) { log("自动备份失败", e); });
		} catch (e) {
			log("tick 异常", e);
		}
	}

	/* ------------------------------------------------------------------ *
	 * 初始化
	 * ------------------------------------------------------------------ */

	function bindEvents() {
		try {
			if (window.jQuery) {
				jQuery(document).on(":passagedisplay", function () {
					queueTick(600, "passagedisplay");
				});
				jQuery(document).on(":storyready", function () {
					queueTick(AUTO_START_DELAY_MS, "storyready");
				});
			}
		} catch (e) {
			log("事件绑定失败", e);
		}

		try {
			document.addEventListener("visibilitychange", function () {
				if (!document.hidden) queueTick(800, "visible");
			});
		} catch (e) { /* 忽略 */ }

		/* 原版 checkbox / radiobutton 自己会写变量，这里只让页面其它文字跟着刷新 */
		try {
			if (window.jQuery) {
				jQuery(document).on("change",
					"#customOverlayContent .macro-checkbox, #customOverlayContent .macro-radiobutton",
					function () { scheduleRerender(); });
			}
		} catch (e) {
			log("监听设置变化失败", e);
		}

		try {
			setInterval(function () { tick(); }, 20000);
		} catch (e) { /* 忽略 */ }

		queueTick(AUTO_START_DELAY_MS, "boot");
	}

	function init() {
		if (booted) return;
		booted = true;
		try {
			ensureConfig();
			/* 预热列表，让第一次打开页面就能显示 */
			loadList().then(function () { rerender(); });
			bindEvents();
			log("已加载 v" + VERSION);
		} catch (e) {
			log("初始化失败", e);
		}
	}

	/* 兜底：确保进入游戏后再初始化一次（脚本加载时机可能早于引擎就绪） */
	function whenReady() {
		try {
			if (typeof State !== "undefined" && State && State.active) {
				init();
				return true;
			}
		} catch (e) { /* 忽略 */ }
		return false;
	}

	/* ------------------------------------------------------------------ *
	 * 对外 API（Twee 页面只调这里）
	 * ------------------------------------------------------------------ */

	window.DolAutoBackup = {
		version: VERSION,

		/* 页面用 */
		ensureConfig: ensureConfig,
		status: status,
		listRows: listRows,
		isLoading: isLoading,
		copyFallbackText: copyFallbackText,

		/* 页面上的链接/按钮 */
		manualBackup: manualBackup,
		manualExport: manualExport,
		copySave: copySave,
		setView: setView,
		requestRestore: requestRestore,
		confirmRestore: confirmRestore,
		askDelete: askDelete,
		deleteOne: deleteOne,
		exportOne: exportOne,
		askClear: askClear,
		clearAll: clearAll,
		rerender: scheduleRerender,

		/* 调试用 */
		debug: function () {
			return {
				version: VERSION,
				backend: STORE.backend,
				cacheCount: cache.list ? cache.list.length : null,
				cacheLoading: cache.loading,
				cacheError: cache.error,
				lastMessage: lastMessage,
				inGame: canBackup(),
				cfg: ensureConfig(),
			};
		},
	};

	/* ------------------------------------------------------------------ *
	 * 启动
	 * ------------------------------------------------------------------ */

	try {
		if (document.readyState === "complete" || document.readyState === "interactive") {
			setTimeout(init, 0);
		} else {
			document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 0); });
		}

		/* 引擎就绪后再补一次 */
		if (window.jQuery) {
			jQuery(document).one(":storyready", function () { setTimeout(init, 0); });
		}

		var poll = setInterval(function () {
			if (whenReady() || booted) {
				clearInterval(poll);
			}
		}, 3000);
		setTimeout(function () { clearInterval(poll); }, 120000);

		/* 引擎真正就绪后，确保配置对象已经落到存档变量里 */
		if (window.jQuery) {
			jQuery(document).one(":storyready", function () {
				setTimeout(function () {
					try {
						ensureConfig();
						loadList().then(function () { rerender(); });
					} catch (e) {
						log("storyready 初始化异常", e);
					}
				}, 0);
			});
		}
	} catch (e) {
		log("启动异常", e);
	}
})();
