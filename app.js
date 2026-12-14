/* =============================================================
   德育银行 · 启动与路由
   ============================================================= */
(function () {
  const D = window.DYH;
  const S = D.state;

  const STUDENT_VIEWS = ["home", "store", "rank", "me"];

  function currentRoute() {
    const raw = (location.hash || "").replace(/^#\/?/, "").split("?")[0];
    return raw || "home";
  }

  function route() {
    let view = currentRoute();
    // 仍在使用初始密码的学生，锁在「我的」页直到改密完成
    if (S.mustChange) {
      view = "me";
      if (location.hash !== "#/me") location.hash = "#/me";
    }
    if (S.role === "student" && STUDENT_VIEWS.indexOf(view) === -1) view = "home";
    if (view === "grade" && !S.gradeScope) view = "home";
    if (!D.resolveView(view)) view = "home";
    // 学生选课时无需班级，其余页面若没有班级，视图内部会给出引导
    D.renderPage(view);
  }

  async function boot() {
    S.token = localStorage.getItem("dyh.token") || "";
    if (!S.token) { location.replace("index.html"); return; }

    let me;
    try {
      me = await D.api("me");
    } catch (e) {
      // 401 时 api 已跳转；其他错误给出可重试的提示
      document.getElementById("app").innerHTML = `
        <div style="min-height:100vh;display:grid;place-items:center;padding:24px">
          <div class="card card-pad" style="max-width:420px;text-align:center">
            <div style="font-size:30px">🏦</div>
            <h2 style="font-size:17px;margin:10px 0 6px">暂时连不上服务器</h2>
            <p style="font-size:13px;color:var(--muted);line-height:1.8">${D.esc(e.message)}</p>
            <button class="btn btn-primary" data-act="reload-page" style="margin-top:14px">重新加载</button>
            <button class="btn btn-ghost" data-act="logout" style="margin-top:8px">回到登录页</button>
          </div>
        </div>`;
      return;
    }

    S.me = me;
    S.role = me.role;
    S.gradeScope = me.role === "student" ? "" : (me.grade_scope || "");
    S.teacherKind = me.role === "admin" ? "homeroom" : (me.teacher_kind === "subject" ? "subject" : "homeroom");
    S.sharedClasses = Array.isArray(me.shared_classes) ? me.shared_classes : [];
    S.mustChange = me.role === "student" && !!me.must_change;

    if (me.role !== "student") {
      try {
        S.classes = await D.api("classes");
      } catch (e) { S.classes = []; }
      const saved = Number(localStorage.getItem("dyh.class") || 0);
      const hit = S.classes.find((c) => Number(c.id) === saved);
      S.classId = hit ? hit.id : (S.classes[0] ? S.classes[0].id : null);
      if (S.classId) localStorage.setItem("dyh.class", String(S.classId));
    }

    D.renderShell();
    S.booted = true;
    if (S.mustChange) D.toast("首次登录，请先修改初始密码后再使用其它功能");
    route();
    D.refreshBadges();

    window.addEventListener("hashchange", route);

    // 页面回到前台时静默刷新角标，避免长时间挂着看到旧数据
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) D.refreshBadges();
    });
  }

  // 暴露给调试
  D.route = route;
  D.boot = boot;

  boot();
})();
