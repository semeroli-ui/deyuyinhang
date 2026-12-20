/* =============================================================
   德育银行 · 前端核心（状态 / 请求 / 渲染骨架 / 通用组件）
   ============================================================= */
(function () {
  const DYH = (window.DYH = {
    state: { token: "", me: null, role: "", gradeScope: "", teacherKind: "homeroom", sharedClasses: [], classes: [], classId: null, view: "", booted: false },
    views: {},
    actions: {},
    forms: {},
    cache: {},
  });

  /* ---------------- 小工具 ---------------- */
  const esc = (s) =>
    String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  DYH.esc = esc;
  // 每次「提交动作」生成一次幂等键，失败重试时复用同一个，成功后再清空
  DYH.uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));

  DYH.fmt = {
    num: (n) => Number(n || 0).toLocaleString("zh-CN"),
    time(ts) {
      if (!ts) return "—";
      const d = new Date(ts * 1000);
      const bj = new Date(d.getTime() + 8 * 3600 * 1000);
      const now = new Date(Date.now() + 8 * 3600 * 1000);
      const hh = String(bj.getUTCHours()).padStart(2, "0");
      const mm = String(bj.getUTCMinutes()).padStart(2, "0");
      const sameDay = bj.getUTCFullYear() === now.getUTCFullYear() && bj.getUTCMonth() === now.getUTCMonth() && bj.getUTCDate() === now.getUTCDate();
      if (sameDay) return `今天 ${hh}:${mm}`;
      const md = `${bj.getUTCMonth() + 1}月${bj.getUTCDate()}日`;
      const sameYear = bj.getUTCFullYear() === now.getUTCFullYear();
      return `${sameYear ? "" : bj.getUTCFullYear() + "年"}${md} ${hh}:${mm}`;
    },
    day(ymd) {
      if (!ymd) return "";
      const p = ymd.split("-");
      return `${Number(p[1])}/${Number(p[2])}`;
    },
    monthLabel(ym) {
      if (!ym) return "";
      const p = ym.split("-");
      return `${p[0]} 年 ${Number(p[1])} 月`;
    },
  };

  DYH.icon = function (name, cls) {
    const paths = {
      wallet: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a2 2 0 0 1 2 2v1"/><path d="M3 8v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-1"/><path d="M21 10h-5a2.5 2.5 0 0 0 0 5h5z"/>',
      gift: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13"/><path d="M12 8S9.5 3 7 4.5 8 8 12 8s5.5-2 3.5-3.5S12 8 12 8z"/>',
      trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0z"/><path d="M8 5H5a3 3 0 0 0 3 5M16 5h3a3 3 0 0 1-3 5"/><path d="M12 14v3M9 21h6M10 17h4l.5 4h-5z"/>',
      user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
      users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6"/><path d="M18 14.5a6 6 0 0 1 3.5 5.5"/>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
      plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
      list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.4"/><circle cx="4.5" cy="12" r="1.4"/><circle cx="4.5" cy="18" r="1.4"/>',
      check: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
      book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z"/>',
      chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
      school: '<path d="M12 3l8 4H4z"/><path d="M5 7v9M9.7 7v9M14.3 7v9M19 7v9"/><path d="M3 16h18v5H3z"/>',
      shield: '<path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
      logout: '<path d="M15 17l5-5-5-5"/><path d="M20 12H9"/><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6"/>',
      menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
      close: '<path d="M6 6l12 12M18 6L6 18"/>',
      download: '<path d="M12 4v10M8 10l4 4 4-4"/><path d="M4 18v2h16v-2"/>',
      print: '<path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 16h10v4H7z"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
      key: '<circle cx="7.5" cy="12" r="3.5"/><path d="M11 12h9M17 12v3M20 12v2"/>',
      edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14.5 5.5l4 4"/>',
      trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
      arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
      spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
      refresh: '<path d="M20 11a8 8 0 1 0-2 6"/><path d="M20 5v6h-6"/>',
    };
    return `<svg class="${cls || ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.info}</svg>`;
  };

  /* ---------------- 请求 ---------------- */
  DYH.api = async function (path, opts) {
    opts = opts || {};
    const headers = Object.assign({}, opts.body ? { "content-type": "application/json" } : {});
    if (DYH.state.token) headers.Authorization = "Bearer " + DYH.state.token;
    let res;
    try {
      res = await fetch("/api/" + path, {
        method: opts.method || "GET",
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      throw new Error("网络连接失败，请检查网络后重试");
    }
    let payload = null;
    try { payload = await res.json(); } catch (e) { /* 非 JSON 响应 */ }
    if (res.status === 401) {
      DYH.logout(true);
      throw new Error("登录已过期，请重新登录");
    }
    if (!payload) throw new Error("服务异常（" + res.status + "），请稍后再试");
    if (!payload.success) {
      const err = new Error((payload.error && payload.error.message) || "操作失败");
      err.code = payload.error && payload.error.code;
      throw err;
    }
    return payload.data;
  };

  DYH.logout = function (silent) {
    if (!silent && DYH.state.token) {
      fetch("/api/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + DYH.state.token } }).catch(() => {});
    }
    localStorage.removeItem("dyh.token");
    localStorage.removeItem("dyh.user");
    localStorage.removeItem("dyh.class");
    location.replace("index.html");
  };

  /* ---------------- 提示 / 弹窗 ---------------- */
  DYH.toast = function (msg, type) {
    const box = document.getElementById("toasts");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast " + (type === "err" ? "err" : type === "ok" ? "ok" : "");
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.style.transition = "opacity .2s, transform .2s";
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      setTimeout(() => el.remove(), 220);
    }, type === "err" ? 3600 : 2400);
  };

  DYH.modal = function (opts) {
    const host = document.getElementById("modal-host");
    host.innerHTML = `<div class="modal-mask" data-act="modal-mask"><div class="modal" style="${opts.width ? "width:" + opts.width + ";max-width:92vw" : ""}">
      <div class="modal-head"><h3>${esc(opts.title || "")}</h3><div class="spacer"></div>
        <button class="btn-ghost icon-btn" style="color:var(--muted)" data-act="modal-close" aria-label="关闭">${DYH.icon("close")}</button>
      </div>
      <div class="modal-body">${opts.body || ""}</div>
      ${opts.footer === null ? "" : `<div class="modal-foot">${opts.footer || '<button class="btn" data-act="modal-close">关闭</button>'}</div>`}
    </div></div>`;
    const first = host.querySelector("input,textarea,select");
    if (first) setTimeout(() => first.focus(), 60);
    return host.firstElementChild;
  };
  DYH.closeModal = function () {
    const host = document.getElementById("modal-host");
    if (host) host.innerHTML = "";
  };
  DYH.confirm = function (title, text, okLabel) {
    return new Promise((resolve) => {
      DYH.modal({
        title,
        body: `<p style="font-size:13px;color:var(--ink-2);line-height:1.8">${text}</p>`,
        footer: `<button class="btn" data-act="modal-close">取消</button>
                 <button class="btn btn-danger" data-act="confirm-ok">${esc(okLabel || "确认")}</button>`,
      });
      DYH._confirmResolve = resolve;
    });
  };

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act]");
    if (!t) return;
    const act = t.dataset.act;
    if (act === "modal-close") { DYH.closeModal(); const r = DYH._confirmResolve; if (r) { DYH._confirmResolve = null; r(false); } return; }
    if (act === "modal-mask" && e.target === t) { DYH.closeModal(); const r = DYH._confirmResolve; if (r) { DYH._confirmResolve = null; r(false); } return; }
    if (act === "confirm-ok") { const r = DYH._confirmResolve; DYH._confirmResolve = null; DYH.closeModal(); if (r) r(true); return; }
    const fn = DYH.actions[act];
    if (fn) { e.preventDefault(); fn(t, e); }
  });

  document.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-form]");
    if (!f) return;
    e.preventDefault();
    const fn = DYH.forms[f.dataset.form];
    if (fn) fn(f, e);
  });

  DYH.busy = function (btn, on) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.innerHTML; btn.innerHTML = "处理中…"; btn.disabled = true; }
    else { btn.innerHTML = btn.dataset.label || btn.innerHTML; btn.disabled = false; }
  };

  /* ---------------- 图表（纯 SVG） ---------------- */
  const PALETTE = ["#16655a", "#3f8a7a", "#c68a20", "#b4442f", "#4a7fa8", "#8a7a5c", "#8d6a9e", "#5b8a3f"];
  DYH.palette = PALETTE;
  let uid = 0;

  DYH.chart = {
    area(points, opt) {
      opt = opt || {};
      const W = 680, H = opt.height || 150;
      const padL = 30, padR = 8, padT = 14, padB = 20;
      const vals = points.map((p) => p.v);
      const max = Math.max(1, ...vals) * 1.15;
      const min = Math.min(0, ...vals);
      const iw = W - padL - padR, ih = H - padT - padB;
      const n = points.length;
      const X = (i) => padL + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));
      const Y = (v) => padT + ih - ((v - min) / (max - min || 1)) * ih;
      const id = "g" + ++uid;
      const line = points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ");
      const area = n ? `${line} L${X(n - 1).toFixed(1)},${padT + ih} L${X(0).toFixed(1)},${padT + ih} Z` : "";
      const grid = [0, 0.5, 1].map((r) => {
        const y = padT + ih - r * ih;
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e9e3d5" stroke-dasharray="3 3"/>`;
      }).join("");
      if (n === 1) {
        const v = points[0].v, y = Y(v), col = opt.color || "#16655a";
        return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">
          ${grid}
          <rect x="${W / 2 - 10}" y="${y.toFixed(1)}" width="20" height="${Math.max(1, padT + ih - y).toFixed(1)}" rx="4" fill="${col}" opacity=".8"/>
          <text x="${W / 2}" y="${H - 4}" font-size="9.5" fill="#8a948f" text-anchor="middle">${esc(points[0].l)}</text>
          <text x="${W / 2}" y="${Math.max(12, y - 8).toFixed(1)}" font-size="10.5" font-weight="600" fill="${col}" text-anchor="middle">${v}</text>
        </svg></div>`;
      }
      const dots = points.map((p, i) => {
        const show = n <= 16 || i % Math.ceil(n / 12) === 0 || i === n - 1;
        return show ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.6" fill="#fff" stroke="${opt.color || "#16655a"}" stroke-width="1.8"/>` : "";
      }).join("");
      const labels = n <= 16 ? points.map((p, i) => `<text x="${X(i).toFixed(1)}" y="${H - 4}" font-size="9.5" fill="#8a948f" text-anchor="middle">${esc(p.l)}</text>`).join("") : "";
      const peak = points.reduce((a, p, i) => (p.v > (points[a] ? points[a].v : -1e9) ? i : a), 0);
      const peakLabel = n ? `<text x="${Math.min(W - padR - 18, Math.max(padL + 12, X(peak)))}" y="${Math.max(10, Y(points[peak].v) - 8)}" font-size="10.5" font-weight="600" fill="${opt.color || "#16655a"}" text-anchor="middle">${points[peak].v}</text>` : "";
      return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">
        <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${opt.color || "#16655a"}" stop-opacity=".22"/>
          <stop offset="100%" stop-color="${opt.color || "#16655a"}" stop-opacity="0"/>
        </linearGradient></defs>
        ${grid}
        ${area ? `<path d="${area}" fill="url(#${id})"/>` : ""}
        ${line ? `<path d="${line}" fill="none" stroke="${opt.color || "#16655a"}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : ""}
        ${dots}${labels}${peakLabel}
      </svg></div>`;
    },

    donut(items, centerLabel, centerValue) {
      const size = 132, r = 52, c = 2 * Math.PI * r, cx = size / 2;
      const total = items.reduce((s, it) => s + Number(it.total || 0), 0);
      let acc = 0;
      const segs = total > 0 ? items.map((it, i) => {
        const dash = (Number(it.total) / total) * c;
        const el = `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${PALETTE[i % PALETTE.length]}"
          stroke-width="15" stroke-dasharray="${Math.max(0, dash - 1.5).toFixed(2)} ${(c - Math.max(0, dash - 1.5)).toFixed(2)}"
          stroke-dashoffset="${(-acc).toFixed(2)}" transform="rotate(-90 ${cx} ${cx})" stroke-linecap="butt"/>`;
        acc += dash;
        return el;
      }).join("") : `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="#ece6d8" stroke-width="15"/>`;
      return `<div class="donut-wrap">
        <div style="position:relative;width:${size}px;height:${size}px;flex:none">
          <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${segs}</svg>
          <div class="donut-center" style="position:absolute;inset:0;display:grid;place-content:center;text-align:center">
            <b>${esc(centerValue)}</b><span>${esc(centerLabel)}</span>
          </div>
        </div>
        <div class="cat-list">${items.length ? items.slice(0, 6).map((it, i) =>
          `<div class="cat-row"><i style="background:${PALETTE[i % PALETTE.length]}"></i>
            <span>${esc(it.category || "其他")}</span>
            <b>${total > 0 ? Math.round((it.total / total) * 100) : 0}%</b></div>`).join("")
          : `<div style="font-size:12px;color:var(--muted)">本月还没有记录</div>`}</div>
      </div>`;
    },
  };

  /* ---------------- 页面骨架 ---------------- */
  const NAV = {
    student: [
      { group: "我的账户", items: [
        { id: "home", label: "我的银行", icon: "wallet" },
        { id: "store", label: "德育商城", icon: "gift" },
        { id: "rank", label: "排行榜", icon: "trophy" },
        { id: "me", label: "我的", icon: "user" },
      ] },
    ],
    teacher: [
      { group: "班级运营", items: [
        { id: "home", label: "工作台", icon: "grid" },
        { id: "award", label: "加分台", icon: "plus" },
        { id: "ledger", label: "流水明细", icon: "list" },
        { id: "review", label: "兑换审批", icon: "check", badgeKey: "pending" },
      ] },
      { group: "配置与管理", items: [
        { id: "shop", label: "德育商城", icon: "gift" },
        { id: "students", label: "学生名单", icon: "users" },
        { id: "colleagues", label: "共同管理", icon: "shield" },
        { id: "rules", label: "规则库", icon: "book" },
        { id: "report", label: "月度报告", icon: "chart" },
      ] },
    ],
  };
  NAV.admin = NAV.teacher.concat([{ group: "学校管理", items: [
    { id: "school", label: "全校概览", icon: "school" },
    { id: "accounts", label: "教师账号", icon: "shield" },
    { id: "audit", label: "操作日志", icon: "clock" },
  ] }]);

  DYH.nav = function (role) { return NAV[role] || NAV.teacher; };

  function navBadge(item) {
    if (!item.badgeKey) return "";
    const n = DYH.badges && DYH.badges[item.badgeKey];
    return n ? `<span class="nav-badge">${n > 99 ? "99+" : n}</span>` : "";
  }

  /* 侧栏班级下拉的选项：建班/改班后需要单独同步，避免整壳重绘 */
  DYH.classOptions = function () {
    const S = DYH.state;
    return S.classes.length
      ? S.classes.map((c) => `<option value="${c.id}" ${String(c.id) === String(S.classId) ? "selected" : ""}>${esc(c.name)}</option>`).join("")
      : `<option value="">暂无班级</option>`;
  };

  DYH.syncClassBox = function () {
    const html = DYH.classOptions();
    document.querySelectorAll('select[data-act="switch-class"]').forEach((sel) => {
      if (sel.innerHTML !== html) sel.innerHTML = html;
    });
  };

  DYH.renderShell = function () {
    const S = DYH.state;
    const role = S.role;
    const profile = S.me && S.me.profile ? S.me.profile : {};
    const displayName = role === "student" ? profile.name : (profile.name || profile.username || "老师");
    const gradeScope = S.gradeScope || "";
    const sub = role === "student" ? (S.me.class_name || "学生")
      : role === "admin" ? "学校管理员"
      : gradeScope ? `${gradeScope} · 年级主任`
      : S.teacherKind === "subject" ? `任课教师 · ${(S.sharedClasses || []).length}/6 班` : "班主任";
    const classOptions = DYH.classOptions();
    const groups = DYH.nav(role).slice();
    if (gradeScope && role !== "student") {
      groups.push({ group: "年级管理", items: [{ id: "grade", label: "年级概览", icon: "school" }] });
    }
    const groupHtml = groups.map((g) => `
      <div class="nav-group">${g.group}</div>
      ${g.items.map((it) => `<button class="nav-item" data-act="nav" data-view="${it.id}">
        ${DYH.icon(it.icon)}<span>${it.label}</span>${navBadge(it)}</button>`).join("")}
    `).join("");

    const shell = `
      <div class="app">
        <aside class="sidebar" id="sidebar">
          <div class="brand">
            <div class="brand-coin">德</div>
            <div class="brand-text"><b>德育银行</b><span>DEYU BANK</span></div>
          </div>
          ${role === "student" ? "" : `<div class="class-box">
            <label>当前班级</label>
            <select data-act="switch-class" aria-label="切换班级">${classOptions}</select>
          </div>`}
          <nav class="nav" id="nav">${groupHtml}</nav>
          <div class="side-foot">
            <div class="avatar">${esc((displayName || "?").slice(0, 1))}</div>
            <button class="who" data-act="account" title="账号设置" style="text-align:left;background:none;padding:0;border:none;cursor:pointer;color:inherit">
              <b>${esc(displayName)}</b><span>${esc(sub)}</span></button>
            <button class="icon-btn" data-act="account" title="账号设置" aria-label="账号设置">${DYH.icon("key")}</button>
            <button class="icon-btn" data-act="logout" title="退出登录" aria-label="退出登录">${DYH.icon("logout")}</button>
          </div>
        </aside>
        <div class="main">
          <header class="topbar">
            <div class="topbar-inner">
              <button class="btn-ghost icon-btn hamburger" style="color:var(--ink)" data-act="toggle-nav" aria-label="菜单">
                <span class="ico-menu">${DYH.icon("menu")}</span><span class="ico-close">${DYH.icon("close")}</span>
              </button>
              <div class="topbar-title"><h1 id="page-title">加载中</h1><div class="sub" id="page-sub"></div></div>
              <div class="spacer"></div>
              <div class="topbar-tools">
                ${role === "student" ? "" : `<div class="top-class"><select data-act="switch-class" aria-label="切换班级">${classOptions}</select></div>`}
                <div id="top-actions" class="row" style="gap:8px"></div>
              </div>
            </div>
          </header>
          <main class="content" id="content">
            <div class="card card-pad"><div class="skeleton" style="height:14px;width:120px"></div>
            <div class="skeleton" style="height:34px;width:60%;margin-top:14px"></div>
            <div class="skeleton" style="height:120px;margin-top:18px"></div></div>
          </main>
        </div>
      </div>
      ${role === "student"
        ? `<nav class="tabbar" id="tabbar">${DYH.nav("student")[0].items.map((it) =>
            `<a href="#/${it.id}" data-view="${it.id}">${DYH.icon(it.icon)}<span>${it.label}</span></a>`).join("")}</nav>`
        : `<nav class="tabbar quickbar" id="quickbar">${[
            { id: "home", label: "工作台", icon: "grid" },
            ...(role === "admin" ? [{ id: "school", label: "全校", icon: "school" }] : []),
            { id: "award", label: "加分台", icon: "plus" },
            { id: "review", label: "审批", icon: "check" },
            { id: "students", label: "名单", icon: "users" },
          ].map((it) => `<a href="#/${it.id}" data-view="${it.id}">${DYH.icon(it.icon)}<span>${it.label}</span></a>`).join("")}</nav>`}
    `;
    document.body.classList.add("role-" + role);
    document.getElementById("app").innerHTML = shell;
    window.addEventListener("resize", DYH.syncTopbarHeight);
    DYH.syncTopbarHeight();
  };

  // 手机端顶栏可能是两行，抽屉与遮罩的起点必须跟着实际高度走
  DYH.syncTopbarHeight = function () {
    const tb = document.querySelector(".topbar");
    if (tb) document.documentElement.style.setProperty("--topbar-h", Math.ceil(tb.getBoundingClientRect().height) + "px");
  };
  DYH.setTop = function (title, sub, actionsHtml) {
    const t = document.getElementById("page-title");
    const s = document.getElementById("page-sub");
    const a = document.getElementById("top-actions");
    if (t) t.textContent = title;
    if (s) s.textContent = sub || "";
    if (a) a.innerHTML = actionsHtml || "";
    DYH.syncTopbarHeight();
  };

  // 全校 / 年级级页面不显示「当前班级」选择（管理员、年级主任在那一页跟班级无关）
  const GLOBAL_VIEWS = ["school", "accounts", "audit", "grade"];
  DYH.markNav = function (view) {
    document.querySelectorAll(".nav-item").forEach((el) => el.classList.toggle("active", el.dataset.view === view));
    document.querySelectorAll(".tabbar a").forEach((el) => el.classList.toggle("active", el.dataset.view === view));
    document.body.classList.toggle("view-global", GLOBAL_VIEWS.indexOf(view) > -1);
    const sb = document.getElementById("sidebar");
    if (sb) sb.classList.remove("open");
    document.body.classList.remove("nav-open");
    const scrim = document.querySelector(".scrim");
    if (scrim) scrim.remove();
  };

  DYH.refreshBadges = async function () {
    if (DYH.state.role !== "teacher" && DYH.state.role !== "admin") return;
    if (!DYH.state.classId) return;
    try {
      const d = await DYH.api("stats?class_id=" + DYH.state.classId);
      DYH.badges = DYH.badges || {};
      DYH.badges.pending = d.pending;
      const el = document.querySelector('.nav-item[data-view="review"] .nav-badge');
      const item = document.querySelector('.nav-item[data-view="review"]');
      if (item) {
        if (d.pending > 0) {
          if (el) el.textContent = d.pending > 99 ? "99+" : d.pending;
          else item.insertAdjacentHTML("beforeend", `<span class="nav-badge">${d.pending}</span>`);
        } else if (el) el.remove();
      }
    } catch (e) { /* 忽略角标失败 */ }
  };

  /* 通用空状态 */
  DYH.empty = function (icon, text, actionHtml) {
    return `<div class="empty"><div class="ico">${icon || "📭"}</div><p>${esc(text)}</p>${actionHtml || ""}</div>`;
  };

  DYH.currentClass = function () {
    return DYH.state.classes.find((c) => String(c.id) === String(DYH.state.classId)) || null;
  };

  DYH.requireClass = function (content) {
    if (DYH.state.classId) return false;
    const isSubject = DYH.state.teacherKind === "subject" && DYH.state.role !== "admin";
    document.getElementById("content").innerHTML = `
      <div class="card card-pad" style="text-align:center;padding:48px 24px;max-width:560px;margin:0 auto">
        <div style="font-size:34px;margin-bottom:10px">🏦</div>
        <h2 style="font-size:18px;margin-bottom:8px">${isSubject ? "还没有被分配到班级" : "先建一个班级，再开始存德育币"}</h2>
        <p style="font-size:13px;color:var(--muted);line-height:1.9;margin-bottom:18px">
          ${isSubject
            ? "请把你的<b>注册用户名</b>告诉班主任或学校管理员，由 TA 在「共同管理」或「教师账号」里把你加入所教班级。<br>加入后刷新即可使用；一个任课教师账号最多共同管理 6 个班。"
            : "每个班级有独立的口令、名单、规则库和德育商城。<br>建好之后把「班级口令」发给学生，他们就能登录查看自己的存折。"}
        </p>
        ${isSubject
          ? `<button class="btn" data-act="reload-page">刷新页面</button>`
          : `<button class="btn btn-primary" data-act="class-new">创建我的第一个班级</button>`}
      </div>`;
    return true;
  };

  /* ---------------- 路由 ---------------- */
  DYH.go = function (view) {
    const target = "#/" + view;
    if (location.hash === target) DYH.renderPage(view);
    else location.hash = target;
  };

  // 视图按角色隔离：学生与教师都有「首页」，避免同名覆盖
  // 学校管理员复用教师的全部班级页面，再叠加学校管理页面
  DYH.resolveView = function (view) {
    const role = DYH.state.role;
    if (DYH.views[role + ":" + view]) return DYH.views[role + ":" + view];
    if (role === "admin" && DYH.views["teacher:" + view]) return DYH.views["teacher:" + view];
    return DYH.views[view] || null;
  };

  DYH.renderPage = function (view) {
    const S = DYH.state;
    S.view = view;
    DYH.markNav(view);
    DYH.syncClassBox();
    const fn = DYH.resolveView(view);
    const content = document.getElementById("content");
    if (content) content.setAttribute("aria-busy", "true");
    if (!fn) {
      DYH.setTop("页面不存在", "");
      content.innerHTML = DYH.empty("🧭", "这个页面不存在");
      return;
    }
    Promise.resolve()
      .then(() => fn())
      .catch((e) => {
        DYH.setTop("出错了", "");
        content.innerHTML = `<div class="card card-pad" style="max-width:520px;margin:0 auto;text-align:center">
          <div style="font-size:30px">😵</div>
          <p style="margin:10px 0 16px;color:var(--muted);font-size:13px">${esc(e.message || "加载失败")}</p>
          <button class="btn btn-primary" data-act="reload">重新加载</button></div>`;
        if (e.code !== "FORBIDDEN") console.error(e);
      })
      .finally(() => {
        if (content) content.removeAttribute("aria-busy");
      });
  };

  DYH.actions.reload = () => DYH.renderPage(DYH.state.view);
  DYH.actions["reload-page"] = () => location.reload();
  DYH.actions.nav = (el) => DYH.go(el.dataset.view);
  DYH.actions.logout = () => DYH.logout(false);

  /* 账号设置：教师 / 管理员改密码（学生有独立页面） */
  DYH.actions.account = () => {
    const S = DYH.state;
    if (!S.me) return;
    const p = S.me.profile || {};
    const isStudent = S.role === "student";
    if (isStudent) { DYH.go("me"); return; }
    DYH.modal({
      title: "账号设置",
      body: `<div class="row" style="gap:12px;margin-bottom:16px">
          <div class="avatar" style="width:44px;height:44px;font-size:17px;background:var(--brand-soft);color:var(--brand);border:none">${esc((p.name || p.username || "?").slice(0, 1))}</div>
          <div><div style="font-size:15px;font-weight:700">${esc(p.name || "")}</div>
            <div style="font-size:12px;color:var(--muted)">用户名 ${esc(p.username || "")} · ${S.role === "admin" ? "学校管理员" : S.gradeScope ? `${esc(S.gradeScope)} 年级主任` : S.teacherKind === "subject" ? "任课教师" : "班主任"}</div></div>
        </div>
        <form data-form="my-pwd">
          <label class="field"><span>当前密码</span>
            <input class="input" type="password" name="old_password" autocomplete="current-password" required></label>
          <div class="row" style="gap:10px">
            <label class="field" style="flex:1"><span>新密码</span>
              <input class="input" type="password" name="new_password" autocomplete="new-password" placeholder="至少 6 位" required></label>
            <label class="field" style="flex:1"><span>确认新密码</span>
              <input class="input" type="password" name="confirm" autocomplete="new-password" required></label>
          </div>
          <div class="notice" style="margin:8px 0 12px">${DYH.icon("info")}
            <div>修改后其它设备上的登录会立即失效，需要用新密码重新登录。</div></div>
          <div class="row" style="justify-content:space-between">
            <button type="button" class="btn btn-danger" data-act="logout">退出登录</button>
            <button class="btn btn-primary" data-submit>保存新密码</button>
          </div>
        </form>`,
      footer: null,
    });
  };

  DYH.forms["my-pwd"] = async (f) => {
    const oldPwd = f.old_password.value;
    const newPwd = f.new_password.value;
    if (newPwd !== f.confirm.value) return DYH.toast("两次输入的新密码不一致", "err");
    if (newPwd.length < 6) return DYH.toast("新密码至少 6 位", "err");
    const btn = f.querySelector("[data-submit]");
    DYH.busy(btn, true);
    try {
      await DYH.api("me/password", { method: "POST", body: { old_password: oldPwd, new_password: newPwd } });
      DYH.closeModal();
      DYH.toast("密码已修改，下次请用新密码登录", "ok");
    } catch (e) {
      DYH.toast(e.message, "err");
      DYH.busy(btn, false);
    }
  };
  DYH.closeNav = function () {
    const sb = document.getElementById("sidebar");
    if (sb) sb.classList.remove("open");
    document.body.classList.remove("nav-open");
    const scrim = document.querySelector(".scrim");
    if (scrim) scrim.remove();
  };
  DYH.actions["toggle-nav"] = () => {
    const sb = document.getElementById("sidebar");
    if (!sb) return;
    // 已展开时再点汉堡 = 关闭（图标此时显示 X）
    if (sb.classList.contains("open")) { DYH.closeNav(); return; }
    sb.classList.add("open");
    document.body.classList.add("nav-open");
    if (document.querySelector(".scrim")) return;
    const scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.dataset.act = "close-nav";
    // 遮罩必须挂在 .app 内：.app 的 position:relative + z-index:1 会创建层叠上下文，
    // 挂到 body 时 z-index:55 反而盖住侧栏的 60，菜单看得见却点不到。
    (document.querySelector(".app") || document.body).appendChild(scrim);
  };
  DYH.actions["close-nav"] = () => DYH.closeNav();
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") DYH.closeNav(); });
  function switchClass(el) {
    const next = Number(el.value) || null;
    if (String(next) === String(DYH.state.classId)) return;
    DYH.state.classId = next;
    localStorage.setItem("dyh.class", String(next || ""));
    DYH.badges = {};
    const v = (location.hash || "").replace("#/", "") || "home";
    DYH.renderPage(v);
    DYH.refreshBadges();
  }
  DYH.actions["switch-class"] = (el) => switchClass(el);
  // 原生 select 在手机/平板上常只触发 change，补一条委托；与 click 委托幂等，不会重复渲染
  document.addEventListener("change", (e) => {
    const sel = e.target.closest('select[data-act="switch-class"]');
    if (sel) switchClass(sel);
  });

  /* 时间范围快捷 */
  DYH.monthOptions = function (count) {
    const out = [];
    const now = new Date(Date.now() + 8 * 3600 * 1000);
    let y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
    for (let i = 0; i < (count || 6); i++) {
      out.push(`${y}-${String(m).padStart(2, "0")}`);
      m--; if (m === 0) { m = 12; y--; }
    }
    return out;
  };
  DYH.thisMonth = function () {
    const n = new Date(Date.now() + 8 * 3600 * 1000);
    return `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, "0")}`;
  };
})();
