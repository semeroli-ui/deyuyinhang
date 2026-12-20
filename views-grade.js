/* =============================================================
   德育银行 · 年级主任视图（负责年级下所有班级）
   角色仍是 teacher，权限由后端 grade_scope 判定
   ============================================================= */
(function () {
  const D = window.DYH;
  const { esc, fmt, icon, api } = D;

  D.views["teacher:grade"] = async function () {
    const d = await api("grade/overview");
    D.setTop("年级概览", `${d.grade} · ${d.classes} 个班级 · ${d.students} 名学生`,
      `<span class="chip gold">${icon("shield")} 年级主任</span>`);

    document.getElementById("content").innerHTML = `
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card kpi"><div class="label"><span class="dot"></span>年级班级</div>
          <div class="value">${d.classes}<small>个</small></div><div class="foot">${esc(d.grade)}</div></div>
        <div class="card kpi"><div class="label"><span class="dot" style="background:var(--in)"></span>学生总数</div>
          <div class="value">${d.students}<small>人</small></div>
          <div class="foot">人均 ${d.students ? Math.round(d.total_balance / d.students) : 0} 枚</div></div>
        <div class="card kpi"><div class="label"><span class="dot" style="background:var(--gold)"></span>德育币总量</div>
          <div class="value">${fmt.num(d.total_balance)}<small>枚</small></div>
          <div class="foot">本月 ${d.month_count} 笔记录</div></div>
        <div class="card kpi accent"><div class="label"><span class="dot" style="background:var(--out)"></span>待审批</div>
          <div class="value">${d.pending}<small>个</small></div>
          <div class="foot">全年级兑换申请</div></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>${esc(d.grade)} · 各班情况</h3><div class="spacer"></div>
          <span class="hint">点「进入」切换到该班级</span></div>
        <div class="table-wrap"><table class="tbl rsp">
          <thead><tr><th>班级</th><th>班主任</th><th style="text-align:right">学生</th>
            <th style="text-align:right">总余额</th><th style="text-align:right">本月记录</th>
            <th style="text-align:right">待审批</th><th></th></tr></thead>
          <tbody>${d.class_list.length ? d.class_list.map((c) => `
            <tr><td class="lead"><b>${esc(c.name)}</b></td>
              <td class="td-muted" data-label="班主任">${esc(c.owner_name || "—")}</td>
              <td style="text-align:right" class="mono" data-label="学生">${c.students}</td>
              <td style="text-align:right" class="mono" data-label="总余额"><b>${fmt.num(c.total_balance)}</b></td>
              <td style="text-align:right" class="mono td-muted" data-label="本月记录">${c.month_count}</td>
              <td style="text-align:right" class="mono" data-label="待审批">${c.pending ? `<span class="chip">${c.pending}</span>` : "—"}</td>
              <td style="text-align:right" class="acts"><button class="btn btn-sm" data-act="grade-open-class" data-id="${c.id}">进入</button></td>
            </tr>`).join("") : `<tr><td colspan="7">${D.empty("🏫", "本年级还没有班级")}</td></tr>`}</tbody>
        </table></div>
      </div>
      <div class="notice brand" style="margin-top:16px">${icon("info")}
        <div>作为<b>${esc(d.grade)}年级主任</b>，你可以查看和运营本年级所有班级（加减分、名单、审批、商城、报告），
          并可在左上角切换班级；其它年级的班级仍由各自的班主任管理。</div></div>`;
  };

  D.actions["grade-open-class"] = async (el) => {
    if (!D.state.classes.some((c) => String(c.id) === el.dataset.id)) {
      D.state.classes = await api("classes");
    }
    D.state.classId = Number(el.dataset.id);
    localStorage.setItem("dyh.class", String(D.state.classId));
    D.badges = {};
    D.go("home");
    D.refreshBadges();
  };
})();
