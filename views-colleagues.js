/* =============================================================
   德育银行 · 任课教师共同管理视图
   班主任 / 年级主任 / 管理员把注册的任课教师加入本班，
   任课教师仍是 teacher 角色，权限由后端 class_teachers 判定。
   ============================================================= */
(function () {
  const D = window.DYH;
  const { esc, icon, api } = D;

  function canEdit(c) {
    const S = D.state;
    if (S.role === "admin") return true;
    const uid = S.me && S.me.profile ? Number(S.me.profile.id) : 0;
    if (Number(c.owner_id) === uid) return true;
    return !!S.gradeScope && String(c.grade || "").replace(/\s+/g, "") === String(S.gradeScope).replace(/\s+/g, "");
  }

  D.views["teacher:colleagues"] = async function () {
    if (!D.state.classId) {
      D.setTop("共同管理", "");
      D.requireClass();
      return;
    }
    const c = D.currentClass();
    const list = await api(`classes/${D.state.classId}/teachers`);
    const editable = canEdit(c);
    D.setTop("共同管理", `${c.name} · ${list.length} 位任课教师共同管理`,
      editable ? `<button class="btn btn-primary" data-act="colleague-add">${icon("plus")}添加任课教师</button>` : "");

    document.getElementById("content").innerHTML = `
      <div class="card">
        <div class="card-head"><h3>共同管理名单</h3><div class="spacer"></div>
          <span class="hint">每位任课教师最多 6 个班</span></div>
        <div class="card-body" style="padding-top:6px;padding-bottom:8px">
          ${list.length ? list.map((t) => `
            <div class="rank-row">
              <div class="rank-no" style="background:var(--brand-soft);color:var(--brand)">${esc((t.name || "师").slice(0, 1))}</div>
              <div class="rank-name"><b>${esc(t.name)}</b>
                <span>用户名 ${esc(t.username)} · 已共同管理 ${t.shared_count}/6 个班</span></div>
              ${editable ? `<button class="btn btn-sm btn-ghost" style="color:var(--out)" data-act="colleague-del" data-id="${t.id}" data-name="${esc(t.name)}">移除</button>` : ""}
            </div>`).join("") : D.empty("🤝", editable ? "还没有添加任课教师" : "本班暂无共同管理教师",
              editable ? `<button class="btn btn-primary" data-act="colleague-add">添加任课教师</button>` : "")}
        </div>
      </div>
      <div class="notice brand" style="margin-top:16px">${icon("info")}
        <div><b>${editable ? "添加方式" : "共同管理说明"}</b>：请任课教师先在首页注册，身份选择「任课教师」，
          然后把 TA 的<b>注册用户名</b>填进来。加入后 TA 在左上角即可切换到本班，
          可以加减分、看名单、审批兑换、管理商城与月度报告，帮班主任分担日常记录；
          <b>删除班级、修改班级信息、更换班级口令</b>仍只限班主任 / 年级主任 / 管理员。
          学校管理员也可以在「教师账号 → 分配班级」里一次性给一位任课教师分配最多 6 个班。</div></div>`;
  };

  D.actions["colleague-add"] = () => {
    D.modal({
      title: "添加任课教师",
      body: `<p style="font-size:13px;color:var(--ink-2);line-height:1.8;margin-bottom:12px">
          填写对方<b>注册时的用户名</b>。对方需先在首页注册并在「身份」里选择「任课教师」。</p>
        <form data-form="colleague-save">
          <label class="field"><span>用户名</span>
            <input class="input" name="username" maxlength="30" required placeholder="如：lishi"></label>
          <div class="notice" style="margin:8px 0 14px">${icon("info")}
            <div>一位任课教师最多共同管理 6 个班级；移除不会影响 TA 在其它班级的权限。</div></div>
          <button class="btn btn-primary" type="submit" data-submit>添加</button>
        </form>`,
      footer: null,
    });
  };

  D.forms["colleague-save"] = async (f) => {
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api(`classes/${D.state.classId}/teachers`, { method: "POST", body: { username: f.username.value.trim() } });
      D.closeModal();
      D.toast("已添加共同管理教师", "ok");
      D.renderPage("colleagues");
    } catch (e) { D.toast(e.message, "err"); D.busy(btn, false); }
  };

  D.actions["colleague-del"] = async (el) => {
    const ok = await D.confirm("移除共同管理",
      `确认将「${esc(el.dataset.name)}」从本班移除？该教师在其它班级的权限不受影响。`, "确认移除");
    if (!ok) return;
    try {
      await api(`classes/${D.state.classId}/teachers/${el.dataset.id}`, { method: "DELETE" });
      D.toast("已移除", "ok");
      D.renderPage("colleagues");
    } catch (e) { D.toast(e.message, "err"); }
  };
})();
