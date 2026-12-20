/* =============================================================
   德育银行 · 学校管理员视图
   ============================================================= */
(function () {
  const D = window.DYH;
  const { esc, fmt, icon, api } = D;

  /* ---------------- 全校概览 ---------------- */
  D.views["admin:school"] = async function () {
    const d = await api("school/overview");
    D.setTop("全校概览", `共 ${d.classes} 个班级 · ${d.students} 名学生`,
      `<button class="btn" data-act="go" data-view="accounts">${icon("shield")}教师账号</button>`);

    document.getElementById("content").innerHTML = `
      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card kpi"><div class="label"><span class="dot"></span>全校德育币</div>
          <div class="value">${fmt.num(d.total_balance)}<small>枚</small></div>
          <div class="foot">人均 ${d.students ? Math.round(d.total_balance / d.students) : 0} 枚</div></div>
        <div class="card kpi"><div class="label"><span class="dot" style="background:var(--in)"></span>今日发放</div>
          <div class="value" style="color:var(--in)">+${fmt.num(d.today_in)}<small>枚</small></div>
          <div class="foot">${d.today_count} 笔记录</div></div>
        <div class="card kpi"><div class="label"><span class="dot" style="background:var(--gold)"></span>学生覆盖</div>
          <div class="value">${d.students}<small>人</small></div>
          <div class="foot">分布在 ${d.classes} 个班级</div></div>
        <div class="card kpi accent"><div class="label"><span class="dot" style="background:var(--out)"></span>待审批</div>
          <div class="value">${d.pending}<small>个</small></div>
          <div class="foot">${d.users} 位教师使用</div></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>班级概览</h3><div class="spacer"></div><span class="hint">按总余额排序</span></div>
        <div class="table-wrap"><table class="tbl rsp">
          <thead><tr><th>班级</th><th>班主任</th><th style="text-align:right">学生</th><th style="text-align:right">总余额</th><th style="text-align:right">本月记录</th><th></th></tr></thead>
          <tbody>${d.class_list.length ? d.class_list.map((c) => `
            <tr><td class="lead"><b>${esc(c.name)}</b><div class="td-muted">${esc(c.grade || "")}</div><span class="only-rsp">${esc(c.grade || "")}</span></td>
              <td class="td-muted" data-label="班主任">${esc(c.owner_name || "—")}</td>
              <td style="text-align:right" class="mono" data-label="学生">${c.students}</td>
              <td style="text-align:right" class="mono" data-label="总余额"><b>${fmt.num(c.total_balance)}</b></td>
              <td style="text-align:right" class="mono td-muted" data-label="本月记录">${c.month_count}</td>
              <td style="text-align:right" class="acts"><button class="btn btn-sm" data-act="admin-open-class" data-id="${c.id}">进入</button></td>
            </tr>`).join("") : `<tr><td colspan="6">${D.empty("🏫", "还没有班级")}</td></tr>`}</tbody>
        </table></div>
      </div>
      <div class="notice brand" style="margin-top:16px">${icon("info")}
        <div>管理员可以查看并进入所有班级，但日常加减分仍建议由班主任操作，保证记录人和责任清晰。</div></div>`;
  };
  D.actions["admin-open-class"] = async (el) => {
    if (!D.state.classes.some((c) => String(c.id) === el.dataset.id)) {
      // 管理员班级列表来自 classes 接口，通常已包含全部班级
      D.state.classes = await api("classes");
    }
    D.state.classId = Number(el.dataset.id);
    localStorage.setItem("dyh.class", String(D.state.classId));
    D.go("home");
  };

  /* ---------------- 教师账号 ---------------- */
  D.views["admin:accounts"] = async function () {
    const users = await api("admin/users");
    D.setTop("教师账号", `${users.length} 个账号 · 管理员可调整权限`, "");
    document.getElementById("content").innerHTML = `
      <div class="card">
        <div class="card-head"><h3>账号列表</h3><div class="spacer"></div><span class="hint">新教师请自行在首页注册</span></div>
        <div class="table-wrap"><table class="tbl rsp">
          <thead><tr><th>姓名</th><th>用户名</th><th>角色</th><th>身份</th><th>年级主任</th><th style="text-align:right">班级</th><th style="text-align:right">共同管理</th><th style="text-align:right">学生</th><th>注册时间</th><th></th></tr></thead>
          <tbody>${users.map((u) => `
            <tr>
              <td class="lead"><b>${esc(u.name)}</b><span class="only-rsp">${esc(u.username)}</span></td>
              <td class="mono td-muted rsp-hide">${esc(u.username)}</td>
              <td data-label="角色"><span class="chip ${u.role === "admin" ? "gold" : ""}">${u.role === "admin" ? "学校管理员" : "教师"}</span></td>
              <td data-label="身份"><span class="chip ${u.teacher_kind === "subject" ? "brand" : ""}">${u.role === "admin" ? "—" : u.teacher_kind === "subject" ? "任课教师" : "班主任"}</span></td>
              <td data-label="年级主任">${u.grade_scope ? `<span class="chip gold">${esc(u.grade_scope)} 年级</span>` : `<span class="td-muted">—</span>`}</td>
              <td style="text-align:right" data-label="班级" class="mono">${u.class_count}</td>
              <td style="text-align:right" data-label="共同管理"><span class="mono">${u.shared_count}/6</span>
                ${u.shared_classes ? `<div class="td-muted" style="font-size:11px;max-width:180px;white-space:normal">${esc(u.shared_classes)}</div>` : ""}</td>
              <td style="text-align:right" data-label="学生" class="mono">${u.student_count}</td>
              <td data-label="注册" class="td-muted">${esc(fmt.time(u.created_at))}</td>
              <td style="text-align:right" class="acts">${String(u.id) === String(D.state.me.profile.id)
                ? `<span class="chip">当前账号</span>`
                : `<div class="row wrap" style="gap:6px;justify-content:flex-end">
                    ${u.role === "admin" ? "" : `
                    <button class="btn btn-sm btn-ghost" data-act="teacher-kind" data-id="${u.id}" data-name="${esc(u.name)}" data-kind="${u.teacher_kind}">${u.teacher_kind === "subject" ? "改为班主任" : "设为任课教师"}</button>
                    <button class="btn btn-sm btn-ghost" data-act="classes-set" data-id="${u.id}" data-name="${esc(u.name)}" data-ids="${esc(u.shared_ids || "")}" ${u.teacher_kind === "subject" ? "" : "disabled"}>分配班级</button>
                    <button class="btn btn-sm btn-ghost" data-act="grade-set" data-id="${u.id}" data-name="${esc(u.name)}" data-grade="${esc(u.grade_scope || "")}">${u.grade_scope ? "调整年级" : "设为年级主任"}</button>`}
                    <button class="btn btn-sm btn-ghost" data-act="role-toggle" data-id="${u.id}" data-role="${u.role}">${u.role === "admin" ? "取消管理员" : "设为管理员"}</button>
                  </div>`}</td>
            </tr>`).join("")}</tbody>
        </table></div>
      </div>
      <div class="card card-pad" style="margin-top:14px;font-size:12px;color:var(--muted);line-height:1.9">
        <b style="color:var(--ink-2)">权限说明</b>：班主任只能管理自己创建的班级；<b>任课教师</b>由班主任在「共同管理」里按用户名添加，
        或由管理员在此「分配班级」，<b>每人最多 6 个班</b>，可加减分、看名单、审批兑换、管理商城与报告，但不能删班、改班级信息或换口令；
        <b>年级主任</b>可管理所负责年级下的所有班级；
        学校管理员可以查看全校所有班级数据、调整账号权限、查看操作日志。
        系统至少保留一位管理员，且不能取消自己的管理员权限。年级取自班级的「年级」字段，年级主任不能跨年级操作。
        把身份改回班主任会同时清空该账号的共同管理班级。
      </div>`;
  };
  D.actions["role-toggle"] = async (el) => {
    const next = el.dataset.role === "admin" ? "teacher" : "admin";
    const ok = await D.confirm(next === "admin" ? "设为学校管理员" : "取消管理员权限",
      next === "admin" ? "该账号将可以查看全校所有班级数据。" : "该账号将只能管理自己的班级。", "确认");
    if (!ok) return;
    try {
      await api(`admin/users/${el.dataset.id}/role`, { method: "POST", body: { role: next } });
      D.toast("权限已更新", "ok"); D.renderPage("accounts");
    } catch (e) { D.toast(e.message, "err"); }
  };

  /* ---------------- 设置 / 取消任课教师身份 ---------------- */
  D.actions["teacher-kind"] = async (el) => {
    const next = el.dataset.kind === "subject" ? "homeroom" : "subject";
    const ok = await D.confirm(next === "subject" ? "设为任课教师" : "改为班主任",
      next === "subject"
        ? `「${esc(el.dataset.name)}」将可以被分配到最多 6 个班共同管理，注册时选错身份可在这里改。`
        : `「${esc(el.dataset.name)}」将恢复为班主任身份，已分配的共同管理班级会被清空。`, "确认");
    if (!ok) return;
    try {
      await api(`admin/users/${el.dataset.id}/kind`, { method: "POST", body: { teacher_kind: next } });
      D.toast("身份已更新", "ok"); D.renderPage("accounts");
    } catch (e) { D.toast(e.message, "err"); }
  };

  /* ---------------- 管理员一次性分配最多 6 个班 ---------------- */
  D.actions["classes-set"] = async (el) => {
    const uid = el.dataset.id, name = el.dataset.name || "";
    const ids = String(el.dataset.ids || "").split(",").filter(Boolean).map(Number);
    let classes = [];
    try { classes = await api("classes"); } catch (e) { D.toast(e.message, "err"); return; }
    if (!classes.length) return D.toast("还没有班级，请先创建班级", "err");
    D.modal({
      title: "分配共同管理班级",
      body: `<p style="font-size:13px;color:var(--ink-2);line-height:1.8;margin-bottom:8px">
          为 <b>${esc(name)}</b> 勾选所教班级，保存后立即生效；<b>最多 6 个</b>，取消全部勾选即收回全部共同管理权限。</p>
        <form data-form="classes-scope" data-id="${uid}">
          <div style="display:grid;gap:8px;max-height:320px;overflow:auto;margin:10px 0" id="class-pick">
            ${classes.map((c) => `<label style="display:flex;gap:8px;align-items:center;font-size:13px;padding:9px 10px;border:1px solid var(--line, #e5e9e3);border-radius:8px;cursor:pointer">
              <input type="checkbox" name="cid" value="${c.id}" ${ids.some((v) => v === Number(c.id)) ? "checked" : ""}>
              <b>${esc(c.name)}</b><span style="color:var(--muted);font-size:11px">${esc(c.grade || "未填年级")} · ${esc(c.owner_name || "")}</span>
            </label>`).join("")}
          </div>
          <div class="hint" id="pick-count" style="margin-bottom:10px">已选 ${ids.length} / 6 个班</div>
          <button class="btn btn-primary" type="submit" data-submit>保存分配</button>
        </form>`,
      footer: null,
    });
    const form = document.querySelector('[data-form="classes-scope"]');
    const count = document.getElementById("pick-count");
    form.addEventListener("change", (e) => {
      const on = form.querySelectorAll('input[name="cid"]:checked');
      if (on.length > 6 && e.target && e.target.name === "cid" && e.target.checked) {
        e.target.checked = false;
        D.toast("每位任课教师最多 6 个班", "err");
      }
      count.textContent = `已选 ${form.querySelectorAll('input[name="cid"]:checked').length} / 6 个班`;
    });
  };
  D.forms["classes-scope"] = async (f) => {
    const ids = [...f.querySelectorAll('input[name="cid"]:checked')].map((b) => Number(b.value));
    if (ids.length > 6) return D.toast("每位任课教师最多 6 个班", "err");
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api(`admin/users/${f.dataset.id}/classes`, { method: "POST", body: { class_ids: ids } });
      D.closeModal(); D.toast("班级分配已保存", "ok"); D.renderPage("accounts");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };

  /* ---------------- 指定年级主任 ---------------- */
  D.actions["grade-set"] = async (el) => {
    const uid = el.dataset.id, name = el.dataset.name || "", current = el.dataset.grade || "";
    let grades = [];
    try {
      const cs = await api("classes");
      grades = [...new Set(cs.map((c) => String(c.grade || "").trim()).filter(Boolean))];
    } catch (e) { D.toast(e.message, "err"); return; }
    if (!grades.length) return D.toast("还没有填写年级的班级，请先创建班级并填写年级", "err");
    D.modal({
      title: "设置年级主任",
      body: `<p style="font-size:13px;color:var(--ink-2);line-height:1.8;margin-bottom:12px">
          为 <b>${esc(name)}</b> 指定负责年级后，该账号可查看和运营本年级<b>所有班级</b>（含其他班主任创建的班级）。</p>
        <form data-form="grade-scope" data-id="${uid}">
          <label class="field"><span>负责年级</span>
            <select class="input" name="grade">
              <option value="">不担任年级主任（仅管理自己的班级）</option>
              ${grades.map((g) => `<option value="${esc(g)}" ${g === current ? "selected" : ""}>${esc(g)}</option>`).join("")}
            </select></label>
          <div class="notice" style="margin:8px 0 14px">${icon("info")}
            <div>年级取自各班级的「年级」字段；如需新增年级，先创建班级并填写年级。</div></div>
          <button class="btn btn-primary" type="submit" data-submit>保存</button>
        </form>`,
      footer: null,
    });
  };
  D.forms["grade-scope"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api(`admin/users/${f.dataset.id}/grade`, { method: "POST", body: { grade: f.grade.value } });
      D.closeModal();
      D.toast("年级主任权限已更新", "ok");
      D.renderPage("accounts");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };

  /* ---------------- 操作日志 ---------------- */
  D.views["admin:audit"] = async function () {
    const rows = await api("admin/audit?limit=120");
    const label = {
      "register": "注册账号", "class.create": "创建班级", "class.delete": "删除班级", "class.rotate": "更换口令",
      "student.import": "导入名单", "student.delete": "删除学生", "student.reset": "重置密码",
      "points.award": "加分", "points.deduct": "扣分", "points.revert": "撤销记录",
      "redeem.approve": "通过兑换", "password.change": "修改密码", "admin.role": "调整权限",
      "admin.grade": "设置年级主任", "admin.reset": "清空数据",
      "class.teacher.add": "添加任课教师", "class.teacher.remove": "移除任课教师",
      "admin.teacher.kind": "调整教师身份", "admin.teacher.classes": "分配共同管理班级",
    };
    D.setTop("操作日志", "关键操作留痕，便于追溯", "");
    document.getElementById("content").innerHTML = `
      <div class="card">
        <div class="card-head"><h3>最近 120 条</h3><div class="spacer"></div><span class="hint">按时间倒序</span></div>
        <div class="table-wrap"><table class="tbl rsp">
          <thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>说明</th><th>IP</th></tr></thead>
          <tbody>${rows.length ? rows.map((r) => `
            <tr><td class="td-muted rsp-hide" style="white-space:nowrap">${esc(fmt.time(r.created_at))}</td>
              <td data-label="操作人">${esc(r.actor_name || "—")}</td>
              <td class="lead"><span class="chip">${esc(label[r.action] || r.action)}</span><span class="only-rsp">${esc(fmt.time(r.created_at))}</span></td>
              <td class="wide" data-label="说明">${esc(r.detail || "—")}</td>
              <td data-label="IP" class="mono td-muted">${esc(r.ip || "—")}</td></tr>`).join("") : `<tr><td colspan="5">${D.empty("🗂️", "还没有操作记录")}</td></tr>`}</tbody>
        </table></div>
      </div>`;
  };
})();
