/* =============================================================
   德育银行 · 教师端视图（工作台 / 加分台 / 流水 / 审批 / 商城 / 名单 / 规则 / 报告）
   ============================================================= */
(function () {
  const D = window.DYH;
  const { esc, fmt, icon, api } = D;

  function needClass(title, sub) {
    if (D.state.classId) return false;
    D.setTop(title || "工作台", "");
    D.requireClass();
    return true;
  }
  function cls() { return D.currentClass(); }
  function classOptionsHtml(selected) {
    return D.state.classes.map((c) => `<option value="${c.id}" ${String(c.id) === String(selected) ? "selected" : ""}>${esc(c.name)}${c.grade ? "（" + esc(c.grade) + "）" : ""}</option>`).join("");
  }

  /* ======================= 工作台 ======================= */
  D.views["teacher:home"] = async function () {
    if (needClass("工作台")) return;
    const cid = D.state.classId;
    const st = await api("stats?class_id=" + cid);
    D.badges = D.badges || {}; D.badges.pending = st.pending;
    D.setTop("工作台", `${st.class.name} · 口令 ${st.class.code}`,
      `<button class="btn" data-act="go" data-view="students">${icon("users")}学生名单</button>
       <button class="btn btn-primary" data-act="go" data-view="award">${icon("plus")}去加分</button>`);

    const days = {};
    (st.daily || []).forEach((d) => { days[d.ymd] = d.net; });
    const points = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() + 8 * 3600 * 1000 - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      points.push({ l: `${d.getUTCMonth() + 1}/${d.getUTCDate()}`, v: days[key] || 0 });
    }
    const avg = st.students ? Math.round(st.total_balance / st.students) : 0;

    document.getElementById("content").innerHTML = `
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card kpi"><div class="label"><span class="dot"></span>班级总余额</div>
          <div class="value">${fmt.num(st.total_balance)}<small>枚</small></div>
          <div class="foot">人均 ${avg} 枚 · ${st.students} 名学生</div></div>
        <div class="card kpi"><div class="label"><span class="dot" style="background:var(--in)"></span>今日发放</div>
          <div class="value" style="color:var(--in)">+${fmt.num(st.today_in)}<small>枚</small></div>
          <div class="foot">今日 ${st.today_count} 笔记录，扣分 ${st.today_out} 枚</div></div>
        <div class="card kpi"><div class="label"><span class="dot" style="background:var(--gold)"></span>本月累计</div>
          <div class="value">+${fmt.num(st.month_in)}<small>枚</small></div>
          <div class="foot">${st.month_count} 笔 · 兑换支出 ${st.month_out} 枚</div></div>
        <div class="card kpi accent"><div class="label"><span class="dot" style="background:var(--out)"></span>待审批兑换</div>
          <div class="value">${st.pending}<small>个</small></div>
          <div class="foot">${st.pending ? `<a href="#/review" style="color:var(--out);font-weight:600">立即处理 →</a>` : "暂无待处理"}</div></div>
      </div>

      <div class="grid grid-32" style="margin-bottom:16px">
        <div class="card">
          <div class="card-head"><h3>近 14 天净增趋势</h3><div class="spacer"></div>
            <span class="hint">加分 − 扣分，单位：枚</span></div>
          <div class="card-body">${D.chart.area(points, { height: 168 })}</div>
        </div>
        <div class="card">
          <div class="card-head"><h3>本月加分构成</h3></div>
          <div class="card-body">${D.chart.donut(st.categories || [], "本月发放", "+" + fmt.num(st.month_in))}</div>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3>余额榜</h3><div class="spacer"></div>
            <span class="hint"><a href="#/report" style="color:var(--brand)">查看全员报告 →</a></span></div>
          <div class="card-body" style="padding-top:8px">
            ${(st.top || []).length ? st.top.map((s, i) => `
              <div class="rank-row">
                <div class="rank-no ${i === 0 ? "top1" : i === 1 ? "top2" : i === 2 ? "top3" : ""}">${i + 1}</div>
                <div class="rank-name"><b>${esc(s.name)}</b><span>学号 ${esc(s.student_no)}</span></div>
                <div class="rank-score in">${fmt.num(s.balance)}</div>
              </div>`).join("") : D.empty("👥", "班里还没有学生，先去导入名单")}
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>最近流水</h3><div class="spacer"></div>
            <span class="hint"><a href="#/ledger" style="color:var(--brand)">全部记录 →</a></span></div>
          <div class="card-body" style="padding-top:10px">
            <div class="table-wrap"><table class="tbl rsp">
              <thead><tr><th>学生</th><th>事由</th><th style="text-align:right">变动</th></tr></thead>
              <tbody>${(st.recent || []).length ? st.recent.map((t) => `
                <tr><td class="lead"><span>${esc(t.student_name || "—")}</span><div class="td-muted">${esc(fmt.time(t.created_at))}</div><span class="only-rsp">${esc(fmt.time(t.created_at))}</span></td>
                  <td class="wide" data-label="事由">${esc(t.reason || t.rule_name || "—")}</td>
                  <td style="text-align:right" data-label="变动" class="mono ${t.kind === "in" ? "amount-in" : "amount-out"}">${t.kind === "in" ? "+" : "−"}${t.amount}</td></tr>
              `).join("") : `<tr><td colspan="3">${D.empty("📝", "还没有流水记录")}</td></tr>`}</tbody>
            </table></div>
          </div>
        </div>
      </div>

      <div class="card card-pad" style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <div style="font-size:12.5px;color:var(--muted)">快捷操作</div>
        <button class="btn btn-sm" data-act="go" data-view="award">批量加分</button>
        <button class="btn btn-sm" data-act="go" data-view="review">兑换审批${st.pending ? `（${st.pending}）` : ""}</button>
        <button class="btn btn-sm" data-act="go" data-view="students">导入名单</button>
        <button class="btn btn-sm" data-act="go" data-view="shop">上架奖品</button>
        <button class="btn btn-sm" data-act="go" data-view="report">月度报告</button>
      </div>`;
    D.refreshBadges();
  };

  /* ======================= 加分台 ======================= */
  D.views["teacher:award"] = async function () {
    if (needClass("加分台")) return;
    const cid = D.state.classId;
    const [students, rules] = await Promise.all([
      api(`classes/${cid}/students`),
      api(`rules?class_id=${cid}`),
    ]);
    D.state.awardSel = D.state.awardSel && D.state.awardKind ? D.state.awardSel : new Set();
    // 学生若已被删除，清出选择集
    const valid = new Set(students.map((s) => s.id));
    [...D.state.awardSel].forEach((id) => { if (!valid.has(id)) D.state.awardSel.delete(id); });
    D.state.awardRules = rules;
    if (!D.state.awardKind) D.state.awardKind = "add";
    const kindRules = rules.filter((r) => r.kind === D.state.awardKind);
    if (D.state.awardRuleId && !kindRules.some((r) => r.id === D.state.awardRuleId)) D.state.awardRuleId = null;
    const activeRule = kindRules.find((r) => r.id === D.state.awardRuleId) || null;

    D.setTop("加分台", "点选学生 → 选事由 → 提交，支持整班批量操作",
      `<button class="btn" data-act="award-none">清空选择</button>
       <button class="btn" data-act="award-all">全选 ${students.length} 人</button>`);

    document.getElementById("content").innerHTML = `
      <div class="grid grid-23" style="align-items:start">
        <div>
          <div class="card">
            <div class="card-head"><h3>选择学生</h3><div class="spacer"></div>
              <span class="hint" id="sel-count">已选 ${D.state.awardSel.size} 人</span></div>
            <div class="card-body">
              <div style="position:relative;margin-bottom:12px">
                <input class="input" id="award-search" placeholder="搜索姓名或学号" style="padding-left:34px">
                <span style="position:absolute;left:10px;top:9px;color:var(--muted)">${icon("search")}</span>
              </div>
              ${students.length ? `<div class="picker" id="picker">
                ${students.map((s) => `
                  <button class="pick ${D.state.awardSel.has(s.id) ? "on" : ""}" data-act="award-pick" data-id="${s.id}" data-name="${esc(s.name)}" data-no="${esc(s.student_no)}">
                    <span class="ini">${esc(s.name.slice(-1))}</span>
                    <span class="nm"><b>${esc(s.name)}</b><span>${esc(s.student_no)}</span></span>
                    <span class="bal">${s.balance}</span>
                  </button>`).join("")}
              </div>` : D.empty("👥", "班里还没有学生，先去导入名单",
                `<button class="btn btn-primary" data-act="go" data-view="students">去导入名单</button>`)}
            </div>
          </div>
        </div>

        <div style="position:sticky;top:88px;display:flex;flex-direction:column;gap:14px">
          <div class="card">
            <div class="card-head"><h3>选择事由</h3><div class="spacer"></div>
              <div class="row" style="gap:3px;background:var(--paper-2);padding:3px;border-radius:9px">
                <button class="btn btn-sm ${D.state.awardKind === "add" ? "btn-primary" : "btn-ghost"}" data-act="award-kind" data-kind="add">加分</button>
                <button class="btn btn-sm ${D.state.awardKind === "sub" ? "btn-primary" : "btn-ghost"}" data-act="award-kind" data-kind="sub">扣分</button>
              </div>
            </div>
            <div class="card-body">
              <div class="rules" id="rule-list">
                ${kindRules.length ? kindRules.map((r) => `
                  <button class="rule-btn ${r.kind === "sub" ? "sub" : ""} ${r.id === D.state.awardRuleId ? "on" : ""}"
                    data-act="award-rule" data-id="${r.id}" data-points="${r.points}" data-name="${esc(r.name)}">
                    <span>${esc(r.icon)}</span><span>${esc(r.name)}</span>
                    <span class="pt">${r.kind === "sub" ? "−" : "+"}${r.points}</span>
                  </button>`).join("") : `<div style="font-size:12px;color:var(--muted)">还没有${D.state.awardKind === "add" ? "加分" : "扣分"}规则，去规则库添加</div>`}
              </div>
              <div style="margin-top:14px" class="row">
                <label class="field" style="flex:1;margin:0"><span>本次分值</span>
                  <input class="input" id="award-points" type="number" min="1" max="100" value="${activeRule ? activeRule.points : 2}" ${activeRule ? "" : ""}></label>
                <label class="field" style="flex:2;margin:0"><span>补充说明（可选）</span>
                  <input class="input" id="award-reason" maxlength="60" placeholder="${activeRule ? esc(activeRule.name) : "如：帮助同学补习"}"></label>
              </div>
            </div>
            <div class="card-body" style="padding-top:0">
              <button class="btn ${D.state.awardKind === "add" ? "btn-primary" : "btn-danger"} btn-block" data-act="award-submit" style="height:40px">
                为 <b id="submit-count">${D.state.awardSel.size}</b> 名学生${D.state.awardKind === "add" ? "加" : "扣"} <b id="submit-points">${activeRule ? activeRule.points : 2}</b> 分
              </button>
              <div style="font-size:11px;color:var(--muted);margin-top:8px;text-align:center">
                ${D.state.awardKind === "add" ? "提交后立即到账，学生端刷新即可看到" : "扣分不会让余额变成负数，最多扣到 0"}
              </div>
            </div>
          </div>
        </div>
      </div>`;

    // 表单内容一变就换新的幂等键，避免「改了分值重试」被误判成重复提交
    const content = document.getElementById("content");
    if (content) content.oninput = () => { D.state.awardRequestId = null; };

    // 搜索过滤
    const search = document.getElementById("award-search");
    if (search) search.addEventListener("input", () => {
      const kw = search.value.trim().toLowerCase();
      document.querySelectorAll("#picker .pick").forEach((el) => {
        const hit = !kw || (el.dataset.name + "").toLowerCase().includes(kw) || (el.dataset.no + "").toLowerCase().includes(kw);
        el.style.display = hit ? "" : "none";
      });
    });
    // 分值联动按钮文字
    const pts = document.getElementById("award-points");
    if (pts) pts.addEventListener("input", () => {
      const v = Math.max(1, Math.min(100, Number(pts.value) || 1));
      document.getElementById("submit-points").textContent = v;
    });
  };

  D.actions["award-pick"] = (el) => {
    D.state.awardRequestId = null;
    const id = Number(el.dataset.id);
    if (D.state.awardSel.has(id)) { D.state.awardSel.delete(id); el.classList.remove("on"); }
    else { D.state.awardSel.add(id); el.classList.add("on"); }
    document.getElementById("sel-count").textContent = `已选 ${D.state.awardSel.size} 人`;
    document.getElementById("submit-count").textContent = D.state.awardSel.size;
  };
  D.actions["award-all"] = () => {
    D.state.awardRequestId = null;
    document.querySelectorAll("#picker .pick").forEach((el) => {
      if (el.style.display === "none") return;
      D.state.awardSel.add(Number(el.dataset.id));
      el.classList.add("on");
    });
    document.getElementById("sel-count").textContent = `已选 ${D.state.awardSel.size} 人`;
    document.getElementById("submit-count").textContent = D.state.awardSel.size;
  };
  D.actions["award-none"] = () => {
    D.state.awardRequestId = null;
    D.state.awardSel.clear();
    document.querySelectorAll("#picker .pick").forEach((el) => el.classList.remove("on"));
    document.getElementById("sel-count").textContent = "已选 0 人";
    document.getElementById("submit-count").textContent = "0";
  };
  D.actions["award-kind"] = (el) => {
    D.state.awardRequestId = null;
    D.state.awardKind = el.dataset.kind;
    D.state.awardRuleId = null;
    D.renderPage("award");
  };
  D.actions["award-rule"] = (el) => {
    D.state.awardRequestId = null;
    D.state.awardRuleId = Number(el.dataset.id);
    document.querySelectorAll("#rule-list .rule-btn").forEach((b) => b.classList.toggle("on", b === el));
    const p = document.getElementById("award-points");
    if (p) { p.value = el.dataset.points; document.getElementById("submit-points").textContent = el.dataset.points; }
    const r = document.getElementById("award-reason");
    if (r) r.placeholder = el.dataset.name;
  };
  D.actions["award-submit"] = async (el) => {
    if (!D.state.awardSel.size) return D.toast("请先点选学生", "err");
    const points = Math.max(1, Math.min(100, Number(document.getElementById("award-points").value) || 1));
    const reason = document.getElementById("award-reason").value.trim();
    const kind = D.state.awardKind;
    if (kind === "sub") {
      const ok = await D.confirm("确认扣分", `将为选中的 ${D.state.awardSel.size} 名学生每人扣 ${points} 分，余额不足时只扣到 0 为止。`, "确认扣分");
      if (!ok) return;
    }
    D.busy(el, true);
    if (!D.state.awardRequestId) D.state.awardRequestId = D.uid();
    try {
      const r = await api("transactions", {
        method: "POST",
        body: {
          class_id: D.state.classId,
          student_ids: [...D.state.awardSel],
          rule_id: D.state.awardRuleId || null,
          amount: points,
          kind,
          reason,
          request_id: D.state.awardRequestId,
        },
      });
      D.state.awardRequestId = null;
      D.toast(r.duplicate ? "该笔提交已记录，未重复记账" : (r.affected !== undefined ? `已为 ${r.affected} 名学生记录` : "已记录"), "ok");
      D.state.awardSel.clear();
      D.renderPage("award");
      D.refreshBadges();
    } catch (e) { D.toast(e.message, "err"); D.busy(el, false); }
  };

  /* ======================= 流水 ======================= */
  D.views["teacher:ledger"] = async function () {
    if (needClass("流水明细")) return;
    const cid = D.state.classId;
    const f = (D.state.ledgerFilter = D.state.ledgerFilter || { kind: "", ym: "", student: "", page: 1 });
    const students = await api(`classes/${cid}/students`);
    const qs = [`class_id=${cid}`, `page=${f.page}`, "page_size=30"];
    if (f.kind) qs.push("kind=" + f.kind);
    if (f.ym) qs.push("ym=" + f.ym);
    if (f.student) qs.push("student_id=" + f.student);
    const data = await api("transactions?" + qs.join("&"));
    const pages = Math.max(1, Math.ceil(data.total / data.page_size));

    D.setTop("流水明细", `${cls().name} · 共 ${data.total} 笔记录`,
      `<button class="btn" data-act="export-csv">${icon("download")}导出 CSV</button>`);

    document.getElementById("content").innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-body row wrap" style="gap:10px">
          <select class="select" id="flt-kind" style="width:130px">
            <option value="">全部类型</option>
            <option value="in" ${f.kind === "in" ? "selected" : ""}>存入 / 加分</option>
            <option value="out" ${f.kind === "out" ? "selected" : ""}>支出 / 扣分</option>
          </select>
          <select class="select" id="flt-month" style="width:150px">
            <option value="">全部月份</option>
            ${D.monthOptions(8).map((m) => `<option value="${m}" ${f.ym === m ? "selected" : ""}>${D.fmt.monthLabel(m)}</option>`).join("")}
          </select>
          <select class="select" id="flt-student" style="width:180px">
            <option value="">全班学生</option>
            ${students.map((s) => `<option value="${s.id}" ${String(f.student) === String(s.id) ? "selected" : ""}>${esc(s.name)}（${esc(s.student_no)}）</option>`).join("")}
          </select>
          <button class="btn btn-ghost btn-sm" data-act="ledger-reset">重置筛选</button>
          <div class="spacer"></div>
          <span class="chip">第 ${data.page} / ${pages} 页</span>
        </div>
      </div>
      <div class="card">
        <div class="table-wrap"><table class="tbl rsp">
          <thead><tr><th>学生</th><th>事由</th><th>分类</th><th>操作人</th><th style="text-align:right">变动</th><th style="text-align:right">余额</th><th></th></tr></thead>
          <tbody>
            ${data.items.length ? data.items.map((t) => `
              <tr>
                <td class="lead"><b>${esc(t.student_name || "—")}</b><div class="td-muted">${esc(t.student_no || "")}</div><span class="only-rsp">学号 ${esc(t.student_no || "—")}</span></td>
                <td class="wide" data-label="事由">${esc(t.reason || t.rule_name || "—")}<div class="td-muted">${esc(fmt.time(t.created_at))}</div></td>
                <td data-label="分类"><span class="chip">${esc(t.category || "其他")}</span></td>
                <td data-label="操作人" class="td-muted">${esc(t.operator_name || "—")}</td>
                <td style="text-align:right" data-label="变动" class="mono ${t.kind === "in" ? "amount-in" : "amount-out"}">${t.kind === "in" ? "+" : "−"}${t.amount}</td>
                <td style="text-align:right" data-label="余额" class="mono td-muted">${t.balance_after}</td>
                <td style="text-align:right" class="acts"><button class="btn btn-sm btn-ghost" data-act="ledger-revert" data-id="${t.id}" title="撤销这笔记录">撤销</button></td>
              </tr>`).join("") : `<tr><td colspan="7">${D.empty("📝", "没有符合条件的记录")}</td></tr>`}
          </tbody>
        </table></div>
        ${pages > 1 ? `<div class="card-pad row" style="justify-content:center;gap:8px;border-top:1px solid var(--line)">
          <button class="btn btn-sm" data-act="ledger-page" data-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>上一页</button>
          <span style="font-size:12px;color:var(--muted)">${data.page} / ${pages}</span>
          <button class="btn btn-sm" data-act="ledger-page" data-page="${data.page + 1}" ${data.page >= pages ? "disabled" : ""}>下一页</button>
        </div>` : ""}
      </div>`;

    const bind = (id, key) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", () => { f[key] = el.value; f.page = 1; D.renderPage("ledger"); });
    };
    bind("flt-kind", "kind"); bind("flt-month", "ym"); bind("flt-student", "student");
  };
  D.actions["ledger-reset"] = () => { D.state.ledgerFilter = { kind: "", ym: "", student: "", page: 1 }; D.renderPage("ledger"); };
  D.actions["ledger-page"] = (el) => { D.state.ledgerFilter.page = Number(el.dataset.page); D.renderPage("ledger"); };
  D.actions["ledger-revert"] = async (el) => {
    const ok = await D.confirm("撤销这笔记录", "撤销后会把该笔德育币加回/扣回学生账户，记录本身删除。此操作会记入操作日志。", "确认撤销");
    if (!ok) return;
    try { await api("transactions/" + el.dataset.id, { method: "DELETE" }); D.toast("已撤销", "ok"); D.renderPage("ledger"); }
    catch (e) { D.toast(e.message, "err"); }
  };
  D.actions["export-csv"] = async (el) => {
    const f = D.state.ledgerFilter || {};
    const url = `/api/transactions/export?class_id=${D.state.classId}${f.ym ? "&ym=" + f.ym : ""}`;
    D.busy(el, true);
    try {
      const res = await fetch(url, { headers: { Authorization: "Bearer " + D.state.token } });
      if (!res.ok) throw new Error("导出失败，请重试");
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${cls().name}-德育流水${f.ym ? "-" + f.ym : ""}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    } catch (e) { D.toast(e.message, "err"); }
    finally { D.busy(el, false); }
  };

  /* ======================= 兑换审批 ======================= */
  D.views["teacher:review"] = async function () {
    if (needClass("兑换审批")) return;
    const cid = D.state.classId;
    const rows = await api(`redemptions?class_id=${cid}`);
    const pending = rows.filter((r) => r.status === "pending");
    const done = rows.filter((r) => r.status !== "pending").slice(0, 12);
    const statusText = { pending: "待审批", approved: "已通过", rejected: "已驳回" };
    D.setTop("兑换审批", `待处理 ${pending.length} 个 · 通过后自动扣币并减库存`, "");

    const rowHtml = (r, actionable) => `
      <div class="rank-row">
        <div class="rank-no" style="background:var(--gold-soft);color:#8a5d0c;font-size:15px">${esc((r.item_name || "礼").slice(0, 1))}</div>
        <div class="rank-name"><b>${esc(r.student_name || "—")} 兑换 ${esc(r.item_name)}</b>
          <span>${esc(fmt.time(r.created_at))} · 消耗 ${r.cost} 枚${r.note ? " · " + esc(r.note) : ""}</span></div>
        ${actionable
          ? `<button class="btn btn-sm btn-primary" data-act="review-ok" data-id="${r.id}">通过</button>
             <button class="btn btn-sm btn-danger" data-act="review-no" data-id="${r.id}">驳回</button>`
          : `<span class="chip ${r.status}">${statusText[r.status]}</span>`}
        <div class="rank-score" style="color:var(--muted);font-size:12.5px">−${r.cost}</div>
      </div>`;

    document.getElementById("content").innerHTML = `
      <div class="card" style="margin-bottom:16px">
        <div class="card-head"><h3>待审批</h3><div class="spacer"></div><span class="hint">通过时若余额不足会自动拦截</span></div>
        <div class="card-body" style="padding-top:6px;padding-bottom:8px">
          ${pending.length ? pending.map((r) => rowHtml(r, true)).join("") : D.empty("✅", "全部处理完了，辛苦老师")}
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3>最近处理记录</h3></div>
        <div class="card-body" style="padding-top:6px;padding-bottom:8px">
          ${done.length ? done.map((r) => rowHtml(r, false)).join("") : D.empty("🗂️", "还没有处理记录")}
        </div>
      </div>`;
    D.refreshBadges();
  };
  D.actions["review-ok"] = async (el) => {
    D.busy(el, true);
    try { await api("redemptions/" + el.dataset.id + "/review", { method: "POST", body: { action: "approve" } }); D.toast("已通过，已扣除德育币", "ok"); D.renderPage("review"); }
    catch (e) { D.toast(e.message, "err"); D.busy(el, false); }
  };
  D.actions["review-no"] = (el) => {
    D.state.reviewId = el.dataset.id;
    D.modal({
      title: "驳回兑换申请",
      body: `<form data-form="review-reject">
        <label class="field"><span>给学生的说明（可选）</span>
          <input class="input" name="note" maxlength="60" placeholder="如：本周奖品已兑完，下周再来">
          <div class="tip">学生会看到这条留言，写一句鼓励的话效果更好。</div></label>
        <div class="row" style="justify-content:flex-end;margin-top:6px">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-danger" data-submit>确认驳回</button></div>
      </form>`,
      footer: null,
    });
  };
  D.forms["review-reject"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api("redemptions/" + D.state.reviewId + "/review", { method: "POST", body: { action: "reject", note: f.note.value.trim() } });
      D.closeModal(); D.toast("已驳回", "ok"); D.renderPage("review");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };

  /* ======================= 德育商城（教师） ======================= */
  D.views["teacher:shop"] = async function () {
    if (needClass("德育商城")) return;
    const items = await api("items?class_id=" + D.state.classId);
    D.setTop("德育商城", "设置学生能用德育币兑换的奖品",
      `<button class="btn btn-primary" data-act="item-add">${icon("plus")}上架新奖品</button>`);
    document.getElementById("content").innerHTML = `
      ${items.length ? `<div class="items">${items.map((it) => `
        <div class="item">
          ${it.stock === -1 ? "" : it.stock <= 0 ? `<span class="item-tag">已兑完</span>` : `<span class="item-tag" style="background:var(--brand-soft);color:var(--brand)">库存 ${it.stock}</span>`}
          <div class="item-ico">${esc(it.icon)}</div>
          <h4>${esc(it.name)}</h4>
          <div class="desc">${esc(it.description || "—")}</div>
          <div class="price">${it.cost}<small>枚</small></div>
          <div class="item-foot">
            <button class="btn btn-sm" data-act="item-edit" data-id="${it.id}">编辑</button>
            <button class="btn btn-sm btn-danger" data-act="item-del" data-id="${it.id}">下架</button>

          </div>
        </div>`).join("")}</div>`
        : `<div class="card card-pad">${D.empty("🎁", "还没有上架奖品，学生有币也没处花",
          `<button class="btn btn-primary" data-act="item-add">上架第一个奖品</button>`)}</div>`}
      <div class="notice brand" style="margin-top:18px">${icon("info")}
        <div>建议设置「免作业卡」「换座位卡」「图书借阅优先」这类不花钱但很受欢迎的奖励，比发实物更能调动积极性。</div></div>`;
  };
  D.actions["item-add"] = () => openItemModal(null);
  D.actions["item-edit"] = async (el) => {
    const items = await api("items?class_id=" + D.state.classId);
    openItemModal(items.find((i) => String(i.id) === el.dataset.id));
  };
  D.actions["item-del"] = async (el) => {
    const ok = await D.confirm("下架奖品", "下架后学生端将看不到这个奖品，已提交的兑换申请不会受影响。", "确认下架");
    if (!ok) return;
    try { await api("items/" + el.dataset.id, { method: "DELETE" }); D.toast("已下架", "ok"); D.renderPage("shop"); }
    catch (e) { D.toast(e.message, "err"); }
  };
  function openItemModal(item) {
    const icons = ["🎁", "📚", "✏️", "🍬", "🎫", "🏅", "🎨", "⚽", "🪁", "🍭", "🎟️", "🧩"];
    D.modal({
      title: item ? "编辑奖品" : "上架新奖品",
      body: `<form data-form="item-save">
        <input type="hidden" name="id" value="${item ? item.id : ""}">
        <label class="field"><span>奖品名称</span>
          <input class="input" name="name" maxlength="30" required value="${esc(item ? item.name : "")}" placeholder="如：免作业卡（一次）"></label>
        <div class="row" style="gap:10px">
          <label class="field" style="flex:1"><span>所需德育币</span>
            <input class="input" name="cost" type="number" min="1" max="9999" required value="${item ? item.cost : 10}"></label>
          <label class="field" style="flex:1"><span>库存（-1 不限量）</span>
            <input class="input" name="stock" type="number" min="-1" max="9999" value="${item ? item.stock : -1}"></label>
        </div>
        <label class="field"><span>图标</span>
          <div class="row wrap" style="gap:6px" id="icon-pick">
            ${icons.map((ic) => `<button type="button" class="btn btn-sm ${item && item.icon === ic ? "btn-primary" : ""}" data-act="pick-icon" data-icon="${ic}" style="font-size:17px;width:40px;padding:0">${ic}</button>`).join("")}
          </div>
          <input type="hidden" name="icon" value="${item ? esc(item.icon) : "🎁"}"></label>
        <label class="field"><span>说明（可选）</span>
          <input class="input" name="description" maxlength="80" value="${esc(item ? item.description || "" : "")}" placeholder="如：凭此卡可免写一次作业"></label>
        <div class="row" style="justify-content:flex-end;margin-top:4px">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-primary" data-submit>${item ? "保存" : "上架"}</button></div>
      </form>`,
      footer: null,
    });
  }
  D.actions["pick-icon"] = (el) => {
    document.querySelectorAll("#icon-pick .btn").forEach((b) => { b.classList.remove("btn-primary"); b.classList.add("btn-sm"); });
    el.classList.add("btn-primary");
    el.closest("form").icon.value = el.dataset.icon;
  };
  D.forms["item-save"] = async (f) => {
    const id = f.id.value;
    const body = {
      class_id: D.state.classId,
      name: f.name.value.trim(),
      cost: Number(f.cost.value),
      stock: f.stock.value === "" ? -1 : Number(f.stock.value),
      icon: f.icon.value || "🎁",
      description: f.description.value.trim(),
    };
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      if (id) await api("items/" + id, { method: "PATCH", body });
      else await api("items", { method: "POST", body });
      D.closeModal(); D.toast(id ? "已保存" : "已上架", "ok"); D.renderPage("shop");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };

  /* ======================= 学生名单 ======================= */
  D.views["teacher:students"] = async function () {
    if (needClass("学生名单")) return;
    const c = cls();
    const students = await api(`classes/${D.state.classId}/students`);
    const myUid = D.state.me && D.state.me.profile ? Number(D.state.me.profile.id) : 0;
    const canEditClass = D.state.role === "admin" || Number(c.owner_id) === myUid
      || (!!D.state.gradeScope && String(c.grade || "").replace(/\s+/g, "") === String(D.state.gradeScope).replace(/\s+/g, ""));
    D.setTop("学生名单", `${c.name} · ${students.length} 人 · 班级口令 ${c.code}`,
      `<button class="btn" data-act="class-new">${icon("plus")}新建班级</button>
       <button class="btn btn-primary" data-act="students-import">${icon("users")}批量导入</button>`);

    const codeBox = `<div class="card card-pad" style="margin-bottom:14px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <div><div style="font-size:11px;color:var(--muted)">班级登录口令</div>
        <div class="mono" style="font-size:24px;font-weight:600;letter-spacing:.22em;color:var(--brand)">${esc(c.code)}</div></div>
      <div style="font-size:11.5px;color:var(--muted);line-height:1.8;max-width:420px">
        学生打开首页 → 选「学生登录」→ 输入 <b>班级口令 + 学号 + 密码</b>。<br>
        初始密码统一为 <b>123456</b>，建议提醒学生登录后自行修改。
      </div>
      <div class="spacer"></div>
      ${canEditClass ? `<button class="btn btn-sm" data-act="class-rotate">更换口令</button>
      <button class="btn btn-sm" data-act="class-edit">修改班级信息</button>` : ""}
    </div>`;

    document.getElementById("content").innerHTML = `
      ${codeBox}
      <div class="card">
        <div class="card-head"><h3>学生列表</h3><div class="spacer"></div>
          <span class="hint">按学号排序</span></div>
        ${students.length ? `<div class="table-wrap"><table class="tbl rsp">
          <thead><tr><th>学号</th><th>姓名</th><th style="text-align:right">余额</th><th style="text-align:right">累计存入</th><th style="text-align:right">累计支出</th><th></th></tr></thead>
          <tbody>${students.map((s) => `
            <tr>
              <td class="mono rsp-hide">${esc(s.student_no)}</td>
              <td class="lead"><b>${esc(s.name)}</b><span class="only-rsp">学号 ${esc(s.student_no)}</span></td>
              <td style="text-align:right" data-label="余额" class="mono"><b>${fmt.num(s.balance)}</b></td>
              <td style="text-align:right" data-label="累计" class="mono only-rsp">存 ${s.total_in ? "+" + fmt.num(s.total_in) : "0"} · 支 ${s.total_out ? "−" + fmt.num(s.total_out) : "0"}</td>
              <td style="text-align:right" data-label="累计存入" class="mono amount-in rsp-hide">${s.total_in ? "+" + fmt.num(s.total_in) : "0"}</td>
              <td style="text-align:right" data-label="累计支出" class="mono amount-out rsp-hide">${s.total_out ? "−" + fmt.num(s.total_out) : "0"}</td>
              <td style="text-align:right;white-space:nowrap" class="acts">
                <button class="btn btn-sm btn-ghost" data-act="student-edit" data-id="${s.id}" data-name="${esc(s.name)}" data-no="${esc(s.student_no)}">编辑</button>
                <button class="btn btn-sm btn-ghost" data-act="student-reset" data-id="${s.id}" data-name="${esc(s.name)}">重置密码</button>
                <button class="btn btn-sm btn-ghost" style="color:var(--out)" data-act="student-del" data-id="${s.id}" data-name="${esc(s.name)}">删除</button>
              </td>
            </tr>`).join("")}</tbody>
        </table></div>` : D.empty("👥", "还没有导入学生名单",
          `<button class="btn btn-primary" data-act="students-import">粘贴名单导入</button>`)}
      </div>
      <div class="card card-pad" style="margin-top:14px;font-size:12px;color:var(--muted);line-height:1.9">
        <b style="color:var(--ink-2)">导入格式</b>：每行一个学生，支持「学号 姓名」「姓名」两种写法，
        也可以直接从 Excel 复制两列粘贴进来。没有学号的会自动按顺序编号 01、02……
      </div>`;

    // 班级卡片列表
    const classesCard = document.createElement("div");
    classesCard.className = "card";
    classesCard.style.marginTop = "16px";
    classesCard.innerHTML = `<div class="card-head"><h3>${D.state.teacherKind === "subject" && D.state.role !== "admin" ? "可管理的班级" : "我的班级"}</h3><div class="spacer"></div>
      <span class="hint">${D.state.classes.length} 个班级</span></div>
      <div class="card-body" style="padding-top:10px;padding-bottom:10px">
        ${D.state.classes.map((k) => `<div class="rank-row">
          <div class="rank-no" style="background:var(--brand-soft);color:var(--brand)">${esc(k.name.slice(0, 1))}</div>
          <div class="rank-name"><b>${esc(k.name)}</b><span>${esc(k.grade || "未填写年级")} · ${k.student_count} 名学生 · 口令 ${esc(k.code)}</span></div>
          ${String(k.id) === String(D.state.classId) ? `<span class="chip brand">当前</span>` : `<button class="btn btn-sm" data-act="switch-to" data-id="${k.id}">切换</button>`}
          ${D.state.classes.length > 1 && canEditClass && (D.state.role === "admin" || Number(k.owner_id) === myUid)
            ? `<button class="btn btn-sm btn-ghost" style="color:var(--out)" data-act="class-del" data-id="${k.id}" data-name="${esc(k.name)}">删除</button>` : ""}
        </div>`).join("")}
      </div>`;
    document.getElementById("content").appendChild(classesCard);
  };

  D.actions["switch-to"] = (el) => {
    D.state.classId = Number(el.dataset.id);
    localStorage.setItem("dyh.class", String(D.state.classId));
    D.badges = {};
    D.renderPage("students");
  };
  D.actions["students-import"] = () => {
    D.modal({
      title: "批量导入学生名单",
      width: "560px",
      body: `<form data-form="students-import">
        <label class="field"><span>粘贴名单</span>
          <textarea class="textarea" name="raw" required placeholder="01 张三&#10;02 李四&#10;03 王五&#10;（也可从 Excel 复制「学号 + 姓名」两列直接粘贴）"></textarea>
          <div class="tip">每行一名学生，重号会自动跳过；导入后初始密码为 123456。</div></label>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-primary" data-submit>开始导入</button></div>
      </form>`,
      footer: null,
    });
  };
  D.forms["students-import"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      const r = await api(`classes/${D.state.classId}/students`, { method: "POST", body: { raw: f.raw.value } });
      D.closeModal();
      D.toast(`导入了 ${r.added} 名学生${r.skipped ? `，跳过 ${r.skipped} 个重号` : ""}`, "ok");
      D.renderPage("students");
      D.state.classes = await api("classes");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };
  D.actions["student-reset"] = async (el) => {
    const ok = await D.confirm("重置密码", `将把「${esc(el.dataset.name)}」的密码重置为 <b>123456</b>，该生已登录的设备会立即退出。`, "确认重置");
    if (!ok) return;
    try { await api(`students/${el.dataset.id}/reset`, { method: "POST", body: {} }); D.toast("密码已重置为 123456", "ok"); }
    catch (e) { D.toast(e.message, "err"); }
  };
  D.actions["student-edit"] = (el) => {
    D.modal({
      title: "修改学生信息",
      body: `<form data-form="student-save">
        <input type="hidden" name="id" value="${el.dataset.id}">
        <label class="field"><span>姓名</span><input class="input" name="name" maxlength="20" required value="${esc(el.dataset.name)}"></label>
        <label class="field"><span>学号</span><input class="input" name="no" maxlength="20" required value="${esc(el.dataset.no)}"></label>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-primary" data-submit>保存</button></div>
      </form>`,
      footer: null,
    });
  };
  D.forms["student-save"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api("students/" + f.id.value, { method: "PATCH", body: { name: f.name.value.trim(), student_no: f.no.value.trim() } });
      D.closeModal(); D.toast("已保存", "ok"); D.renderPage("students");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };
  D.actions["student-del"] = async (el) => {
    const ok = await D.confirm("删除学生", `将从班级移除「${esc(el.dataset.name)}」，该生的流水记录也会一并删除，且不可恢复。`, "确认删除");
    if (!ok) return;
    try {
      await api("students/" + el.dataset.id, { method: "DELETE" });
      D.state.awardSel = D.state.awardSel || new Set();
      D.state.awardSel.delete(Number(el.dataset.id));
      D.toast("已删除", "ok"); D.renderPage("students");
    } catch (e) { D.toast(e.message, "err"); }
  };

  /* 班级 */
  D.actions["class-new"] = () => {
    D.modal({
      title: "新建班级",
      body: `<form data-form="class-save">
        <label class="field"><span>班级名称</span>
          <input class="input" name="name" maxlength="30" required placeholder="如：三年二班"></label>
        <label class="field"><span>年级（可选）</span>
          <input class="input" name="grade" maxlength="20" placeholder="如：三年级"></label>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-primary" data-submit>创建</button></div>
      </form>`,
      footer: null,
    });
  };
  D.actions["class-edit"] = () => {
    const c = cls();
    D.modal({
      title: "修改班级信息",
      body: `<form data-form="class-update">
        <label class="field"><span>班级名称</span>
          <input class="input" name="name" maxlength="30" required value="${esc(c.name)}"></label>
        <label class="field"><span>年级</span>
          <input class="input" name="grade" maxlength="20" value="${esc(c.grade || "")}"></label>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-primary" data-submit>保存</button></div>
      </form>`,
      footer: null,
    });
  };
  D.forms["class-save"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      const c = await api("classes", { method: "POST", body: { name: f.name.value.trim(), grade: f.grade.value.trim() } });
      D.state.classes = await api("classes");
      D.state.classId = c.id;
      localStorage.setItem("dyh.class", String(c.id));
      D.closeModal();
      D.toast(`班级已创建，口令 ${c.code}`, "ok");
      D.renderPage("home");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };
  D.forms["class-update"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api("classes/" + D.state.classId, { method: "PATCH", body: { name: f.name.value.trim(), grade: f.grade.value.trim() } });
      D.state.classes = await api("classes");
      D.closeModal(); D.toast("已更新", "ok"); D.renderPage("students");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };
  D.actions["class-rotate"] = async () => {
    const ok = await D.confirm("更换班级口令", "更换后旧口令立即失效，需要把新口令重新发给学生。", "确认更换");
    if (!ok) return;
    try {
      const r = await api(`classes/${D.state.classId}/rotate-code`, { method: "POST" });
      D.state.classes = await api("classes");
      D.toast("新口令：" + r.code, "ok"); D.renderPage("students");
    } catch (e) { D.toast(e.message, "err"); }
  };
  D.actions["class-del"] = async (el) => {
    const ok = await D.confirm("删除班级", `将删除「${esc(el.dataset.name)}」及其全部学生、流水、商品数据，不可恢复。`, "确认删除");
    if (!ok) return;
    try {
      await api("classes/" + el.dataset.id, { method: "DELETE" });
      D.state.classes = await api("classes");
      if (String(D.state.classId) === el.dataset.id) {
        D.state.classId = D.state.classes[0] ? D.state.classes[0].id : null;
        localStorage.setItem("dyh.class", String(D.state.classId || ""));
      }
      D.toast("班级已删除", "ok"); D.renderPage("students");
    } catch (e) { D.toast(e.message, "err"); }
  };

  /* ======================= 规则库 ======================= */
  D.views["teacher:rules"] = async function () {
    if (needClass("规则库")) return;
    const rules = await api("rules?class_id=" + D.state.classId);
    const adds = rules.filter((r) => r.kind === "add");
    const subs = rules.filter((r) => r.kind === "sub");
    D.setTop("规则库", "内置《七年级十班积分制班级公约》规则，本班规则可自行增删",
      `<button class="btn btn-primary" data-act="rule-add" data-kind="add">${icon("plus")}添加规则</button>`);

    const group = (list, kind) => list.map((r) => `
      <div class="rank-row">
        <div class="rank-no" style="background:${kind === "add" ? "var(--in-soft);color:var(--in)" : "var(--out-soft);color:var(--out)"};font-size:15px">${esc(r.icon)}</div>
        <div class="rank-name"><b>${esc(r.name)}</b>
          <span>${esc(r.category)}${r.is_system ? " · 内置模板" : " · 本班自定义"}</span></div>
        <div class="rank-score ${kind === "add" ? "in" : ""}" style="${kind === "sub" ? "color:var(--out)" : ""}">${kind === "add" ? "+" : "−"}${r.points}</div>
        ${r.is_system ? "" : `<button class="btn btn-sm btn-ghost" data-act="rule-edit" data-id="${r.id}" data-kind="${kind}">编辑</button>
          <button class="btn btn-sm btn-ghost" style="color:var(--out)" data-act="rule-del" data-id="${r.id}" data-name="${esc(r.name)}">删除</button>`}
      </div>`).join("");

    document.getElementById("content").innerHTML = `
      <div class="grid grid-2" style="align-items:start">
        <div class="card">
          <div class="card-head"><h3>加分项</h3><div class="spacer"></div><span class="hint">${adds.length} 条</span></div>
          <div class="card-body" style="padding-top:6px;padding-bottom:8px">
            ${adds.length ? group(adds, "add") : D.empty("⭐", "还没有加分规则")}
            <button class="btn btn-sm btn-block" style="margin-top:10px" data-act="rule-add" data-kind="add">添加加分规则</button>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>扣分项</h3><div class="spacer"></div><span class="hint">${subs.length} 条</span></div>
          <div class="card-body" style="padding-top:6px;padding-bottom:8px">
            ${subs.length ? group(subs, "sub") : D.empty("⚠️", "还没有扣分规则")}
            <button class="btn btn-sm btn-block" style="margin-top:10px" data-act="rule-add" data-kind="sub">添加扣分规则</button>
          </div>
        </div>
      </div>
      <div class="notice" style="margin-top:16px">${icon("info")}
        <div>内置模板按《七年级十班积分制班级公约（试行班规）》整理，全校通用、不可删除，共 45 条（加分 21 条、扣分 24 条）。公约中「+2-3 分 / 次」等区间取基准值，教师在加分台按实际调整「本次分值」即可；本班自定义规则只在当前班级生效。扣分建议只用于反复提醒无效的情况，并且一定要跟学生说明原因。</div></div>`;
  };
  D.actions["rule-add"] = (el) => openRuleModal(null, el.dataset.kind || "add");
  D.actions["rule-edit"] = async (el) => {
    const rules = await api("rules?class_id=" + D.state.classId);
    openRuleModal(rules.find((r) => String(r.id) === el.dataset.id), el.dataset.kind);
  };
  D.actions["rule-del"] = async (el) => {
    const ok = await D.confirm("删除规则", `确认删除「${esc(el.dataset.name)}」？已产生的流水记录不受影响。`, "确认删除");
    if (!ok) return;
    try { await api("rules/" + el.dataset.id, { method: "DELETE" }); D.toast("已删除", "ok"); D.renderPage("rules"); }
    catch (e) { D.toast(e.message, "err"); }
  };
  function openRuleModal(rule, kind) {
    const cats = ["学习", "品德", "纪律", "劳动", "健体", "美育", "公益", "文明", "成长"];
    const icons = ["⭐", "🤝", "📖", "🏃", "🎨", "🌱", "❤️", "⏰", "📕", "⚠️", "🧹", "💎"];
    D.modal({
      title: rule ? "编辑规则" : (kind === "sub" ? "添加扣分规则" : "添加加分规则"),
      body: `<form data-form="rule-save">
        <input type="hidden" name="id" value="${rule ? rule.id : ""}">
        <input type="hidden" name="kind" value="${kind}">
        <label class="field"><span>规则名称</span>
          <input class="input" name="name" maxlength="30" required value="${esc(rule ? rule.name : "")}" placeholder="${kind === "sub" ? "如：上课说话" : "如：帮助同学打扫卫生"}"></label>
        <div class="row" style="gap:10px">
          <label class="field" style="flex:1"><span>分值</span>
            <input class="input" name="points" type="number" min="1" max="100" required value="${rule ? rule.points : kind === "sub" ? 2 : 2}"></label>
          <label class="field" style="flex:1"><span>分类</span>
            <select class="select" name="category">
              ${cats.map((c) => `<option ${rule && rule.category === c ? "selected" : ""}>${c}</option>`).join("")}
            </select></label>
        </div>
        <label class="field"><span>图标</span>
          <div class="row wrap" style="gap:6px" id="rule-icon-pick">
            ${icons.map((ic) => `<button type="button" class="btn btn-sm ${rule && rule.icon === ic ? "btn-primary" : ""}" data-act="pick-rule-icon" data-icon="${ic}" style="width:38px;padding:0;font-size:16px">${ic}</button>`).join("")}
          </div>
          <input type="hidden" name="icon" value="${rule ? esc(rule.icon) : kind === "sub" ? "⚠️" : "⭐"}"></label>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-act="modal-close">取消</button>
          <button class="btn btn-primary" data-submit>保存</button></div>
      </form>`,
      footer: null,
    });
  }
  D.actions["pick-rule-icon"] = (el) => {
    document.querySelectorAll("#rule-icon-pick .btn").forEach((b) => b.classList.remove("btn-primary"));
    el.classList.add("btn-primary");
    el.closest("form").icon.value = el.dataset.icon;
  };
  D.forms["rule-save"] = async (f) => {
    const id = f.id.value;
    const body = {
      class_id: D.state.classId,
      name: f.name.value.trim(),
      points: Number(f.points.value),
      kind: f.kind.value,
      category: f.category.value,
      icon: f.icon.value,
    };
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      if (id) await api("rules/" + id, { method: "PATCH", body });
      else await api("rules", { method: "POST", body });
      D.closeModal(); D.toast("规则已保存", "ok"); D.renderPage("rules");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };

  /* ======================= 月度报告 ======================= */
  D.views["teacher:report"] = async function () {
    if (needClass("月度报告")) return;
    const cid = D.state.classId;
    const month = D.state.reportMonth || D.thisMonth();
    const sid = D.state.reportStudent || "";
    const students = await api(`classes/${cid}/students`);

    D.setTop("月度报告", `${cls().name} · ${D.fmt.monthLabel(month)}`,
      `<select class="select" id="rp-month" style="width:150px">${D.monthOptions(10).map((m) => `<option value="${m}" ${m === month ? "selected" : ""}>${D.fmt.monthLabel(m)}</option>`).join("")}</select>
       <button class="btn" data-act="print">${icon("print")}打印</button>`);

    const target = document.getElementById("content");
    let html = "";
    if (sid) {
      const r = await api(`report?student_id=${sid}&month=${month}`);
      const st = r.student;
      const byDay = {};
      (r.items || []).forEach((t) => { byDay[t.ymd] = (byDay[t.ymd] || 0) + (t.kind === "in" ? t.amount : -t.amount); });
      const points = Object.keys(byDay).sort().map((d) => ({ l: D.fmt.day(d), v: byDay[d] }));
      html = `
        <div class="card card-pad" style="margin-bottom:14px">
          <div class="row" style="gap:14px">
            <button class="btn btn-sm" data-act="report-class">← 返回班级报告</button>
            <div class="spacer"></div>
            <span class="chip gold">${esc(D.fmt.monthLabel(month))}</span>
          </div>
          <div class="row" style="gap:16px;margin-top:16px;flex-wrap:wrap">
            <div class="avatar" style="width:52px;height:52px;font-size:20px;background:var(--brand-soft);color:var(--brand);border:none">${esc(st.name.slice(0, 1))}</div>
            <div><div style="font-size:18px;font-weight:700">${esc(st.name)}</div>
              <div style="font-size:12px;color:var(--muted)">学号 ${esc(st.student_no)} · ${esc(r.class_name)}</div></div>
            <div class="spacer"></div>
            <div style="text-align:right"><div style="font-size:11px;color:var(--muted)">本月净增</div>
              <div class="mono" style="font-size:26px;font-weight:600;color:${r.month_in - r.month_out >= 0 ? "var(--in)" : "var(--out)"}">${r.month_in - r.month_out >= 0 ? "+" : ""}${r.month_in - r.month_out}</div></div>
            <div style="text-align:right"><div style="font-size:11px;color:var(--muted)">班级排名</div>
              <div class="mono" style="font-size:26px;font-weight:600">${r.rank}<span style="font-size:12px;color:var(--muted)"> / ${r.peers}</span></div></div>
          </div>
        </div>
        <div class="grid grid-32">
          <div class="card">
            <div class="card-head"><h3>每日净增</h3><div class="spacer"></div><span class="hint">${esc(D.fmt.monthLabel(month))}</span></div>
            <div class="card-body">${points.length ? D.chart.area(points, { height: 160 }) : `<div style="height:160px;display:grid;place-items:center;color:var(--muted);font-size:12.5px">本月没有记录</div>`}</div>
          </div>
          <div class="card">
            <div class="card-head"><h3>加分构成</h3></div>
            <div class="card-body">${D.chart.donut(r.categories || [], "本月获得", "+" + r.month_in)}</div>
          </div>
        </div>
        <div class="card" style="margin-top:14px">
          <div class="card-head"><h3>本月明细（${r.month_count} 笔）</h3><div class="spacer"></div>
            <span class="hint">存入 +${r.month_in} · 支出 −${r.month_out}</span></div>
          <div class="table-wrap"><table class="tbl rsp">
            <thead><tr><th>时间</th><th>事由</th><th>分类</th><th>老师</th><th style="text-align:right">变动</th></tr></thead>
            <tbody>${(r.items || []).length ? r.items.map((t) => `
              <tr><td class="td-muted rsp-hide">${esc(fmt.time(t.created_at))}</td>
                <td class="lead"><span>${esc(t.reason || t.rule_name || "—")}</span><span class="only-rsp">${esc(fmt.time(t.created_at))}</span></td>
                <td data-label="分类"><span class="chip">${esc(t.category || "其他")}</span></td><td data-label="老师" class="td-muted">${esc(t.operator_name || "—")}</td>
                <td style="text-align:right" data-label="变动" class="mono ${t.kind === "in" ? "amount-in" : "amount-out"}">${t.kind === "in" ? "+" : "−"}${t.amount}</td></tr>
            `).join("") : `<tr><td colspan="5">${D.empty("📄", "本月没有记录")}</td></tr>`}</tbody>
          </table></div>
          <div class="card-pad" style="border-top:1px solid var(--line);display:flex;align-items:flex-end;gap:20px">
            <div style="flex:1;font-size:12.5px;color:var(--ink-2);line-height:2">
              <b>本月小结</b>：${esc(st.name)} 本月共获得 <b class="mono">${r.month_in}</b> 枚德育币，
              ${r.month_out ? `支出 <b class="mono">${r.month_out}</b> 枚，` : ""}在班里排第 <b class="mono">${r.rank}</b> 名。
              ${r.rank <= 3 ? "表现突出，值得表扬。" : "继续努力，会有更大进步。"}
            </div>
            <div style="text-align:center;font-size:11.5px;color:var(--muted);min-width:150px">
              班主任签字<div style="border-bottom:1px solid var(--line-2);height:34px;margin-top:6px"></div></div>
          </div>
        </div>`;
    } else {
      const r = await api(`report?class_id=${cid}&month=${month}`);
      const points = (r.daily || []).map((d) => ({ l: D.fmt.day(d.ymd), v: d.net }));
      html = `
        <div class="grid grid-4" style="margin-bottom:16px">
          <div class="card kpi"><div class="label">本月发放</div><div class="value" style="color:var(--in)">+${fmt.num(r.month_in)}<small>枚</small></div><div class="foot">${r.month_count} 笔记录</div></div>
          <div class="card kpi"><div class="label">本月支出</div><div class="value" style="color:var(--out)">−${fmt.num(r.month_out)}<small>枚</small></div><div class="foot">含扣分与兑换</div></div>
          <div class="card kpi"><div class="label">参与学生</div><div class="value">${r.active_students}<small>/ ${r.students.length} 人</small></div><div class="foot">覆盖率 ${r.students.length ? Math.round(r.active_students / r.students.length * 100) : 0}%</div></div>
          <div class="card kpi accent"><div class="label">人均净增</div>
            <div class="value">${r.students.length ? Math.round((r.month_in - r.month_out) / r.students.length) : 0}<small>枚</small></div>
            <div class="foot">本月共 ${r.students.length} 名学生</div></div>
        </div>
        <div class="grid grid-32" style="margin-bottom:16px">
          <div class="card"><div class="card-head"><h3>每日净增</h3><div class="spacer"></div><span class="hint">${esc(D.fmt.monthLabel(month))}</span></div>
            <div class="card-body">${points.length ? D.chart.area(points, { height: 170 }) : `<div style="height:170px;display:grid;place-items:center;color:var(--muted);font-size:12.5px">本月还没有记录</div>`}</div></div>
          <div class="card"><div class="card-head"><h3>加分构成</h3></div>
            <div class="card-body">${D.chart.donut(r.categories || [], "本月发放", "+" + fmt.num(r.month_in))}</div></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>学生月度排行</h3><div class="spacer"></div><span class="hint">点击查看个人报告</span></div>
          <div class="table-wrap"><table class="tbl rsp">
            <thead><tr><th>#</th><th>学号</th><th>姓名</th><th style="text-align:right">存入</th><th style="text-align:right">支出</th><th style="text-align:right">净增</th><th style="text-align:right">笔数</th><th></th></tr></thead>
            <tbody>${r.students.map((s, i) => `
              <tr>
                <td class="td-muted rsp-hide">${i + 1}</td>
                <td class="mono td-muted rsp-hide">${esc(s.student_no)}</td>
                <td class="lead"><b>${esc(s.name)}</b><span class="only-rsp">第 ${i + 1} 名 · 学号 ${esc(s.student_no)}</span></td>
                <td style="text-align:right" data-label="存入" class="mono amount-in">+${s.in_sum}</td>
                <td style="text-align:right" data-label="支出" class="mono ${s.out_sum ? "amount-out" : "td-muted"}">${s.out_sum ? "−" + s.out_sum : "—"}</td>
                <td style="text-align:right" data-label="净增" class="mono"><b>${s.net > 0 ? "+" + s.net : s.net}</b></td>
                <td style="text-align:right" data-label="笔数" class="mono td-muted">${s.cnt}</td>
                <td style="text-align:right" class="acts"><button class="btn btn-sm btn-ghost" data-act="report-student" data-id="${s.id}">查看</button></td>
              </tr>`).join("")}</tbody>
          </table></div>
        </div>
        <div class="card card-pad" style="margin-top:14px;font-size:12px;color:var(--muted);line-height:1.9">
          <b style="color:var(--ink-2)">给班主任的建议</b>：覆盖率低于 60% 时，说明有一部分学生本月没有被记录过，
          可以多关注这些孩子的小进步；同时留意「加分集中在少数人」的情况，避免德育币变成少数人的游戏。
        </div>`;
    }
    target.innerHTML = html;

    const sel = document.getElementById("rp-month");
    if (sel) sel.addEventListener("change", () => { D.state.reportMonth = sel.value; D.renderPage("report"); });
  };
  D.actions["report-student"] = (el) => { D.state.reportStudent = Number(el.dataset.id); D.renderPage("report"); };
  D.actions["report-class"] = () => { D.state.reportStudent = ""; D.renderPage("report"); };
  D.actions.print = () => window.print();
})();
