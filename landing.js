/* =============================================================
   德育银行 · 落地页交互（登录 / 注册）
   ============================================================= */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.prototype.slice.call(document.querySelectorAll(s));
  const forms = { teacher: $("#form-teacher"), student: $("#form-student"), register: $("#form-register") };
  const titles = {
    teacher: ["登录德育银行", "老师用账号，学生用班级口令 + 学号"],
    student: ["查看我的存折", "输入班主任发的班级口令和你自己的学号"],
    register: ["创建教师账号", "班主任带自己的班，任课教师可被分配到最多 6 个班"],
  };

  function setErr(key, msg) {
    const el = $("#err-" + key);
    if (el) el.textContent = msg || "";
  }

  function showForm(key) {
    Object.keys(forms).forEach((k) => { if (forms[k]) forms[k].style.display = k === key ? "" : "none"; });
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === key));
    const [h, p] = titles[key];
    $("#auth-title").textContent = h;
    $("#auth-sub").textContent = p;
    $$(".err").forEach((e) => (e.textContent = ""));
    const first = forms[key] && forms[key].querySelector("input");
    if (first) setTimeout(() => first.focus(), 80);
  }

  $$(".tab").forEach((t) => t.addEventListener("click", () => showForm(t.dataset.tab)));
  $("#to-register").addEventListener("click", () => showForm("register"));
  $("#to-login").addEventListener("click", () => showForm("teacher"));
  $$("[data-tab]").forEach((a) => a.addEventListener("click", () => {
    showForm(a.dataset.tab);
    setTimeout(() => $("#auth").scrollIntoView({ behavior: "smooth", block: "center" }), 100);
  }));

  function setBusy(form, on) {
    const btn = form.querySelector("[data-submit]");
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = "请稍候…"; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || "登录"; btn.disabled = false; }
  }

  async function post(path, body) {
    const res = await fetch("/api/" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    let j = null;
    try { j = await res.json(); } catch (e) { /* ignore */ }
    if (!j) throw new Error("服务暂时不可用（" + res.status + "），请稍后再试");
    if (!j.success) throw new Error((j.error && j.error.message) || "操作失败");
    return j;
  }

  function enter(token, user) {
    localStorage.setItem("dyh.token", token);
    localStorage.setItem("dyh.user", JSON.stringify(user));
    if (user && user.role !== "student") localStorage.removeItem("dyh.class");
    location.href = "app.html";
  }

  forms.teacher.addEventListener("submit", async (e) => {
    e.preventDefault();
    setErr("teacher", "");
    const fd = new FormData(forms.teacher);
    const username = String(fd.get("username") || "").trim();
    const password = String(fd.get("password") || "");
    if (!username) return setErr("teacher", "请输入用户名");
    if (password.length < 6) return setErr("teacher", "密码至少 6 位");
    setBusy(forms.teacher, true);
    try {
      const j = await post("auth/login", { role: "teacher", username, password });
      enter(j.data.token, j.data.user);
    } catch (err) {
      setErr("teacher", err.message);
      setBusy(forms.teacher, false);
    }
  });

  forms.student.addEventListener("submit", async (e) => {
    e.preventDefault();
    setErr("student", "");
    const fd = new FormData(forms.student);
    const code = String(fd.get("code") || "").trim().toUpperCase();
    const no = String(fd.get("no") || "").trim();
    const password = String(fd.get("password") || "");
    if (!code || !no || !password) return setErr("student", "请把三项都填上");
    setBusy(forms.student, true);
    try {
      const j = await post("auth/login", { role: "student", code, no, password });
      enter(j.data.token, j.data.user);
    } catch (err) {
      setErr("student", err.message);
      setBusy(forms.student, false);
    }
  });

  forms.register.addEventListener("submit", async (e) => {
    e.preventDefault();
    setErr("register", "");
    const fd = new FormData(forms.register);
    const name = String(fd.get("name") || "").trim();
    const username = String(fd.get("username") || "").trim();
    const password = String(fd.get("password") || "");
    const school = String(fd.get("school") || "").trim();
    const teacherKind = String(fd.get("teacher_kind") || "homeroom") === "subject" ? "subject" : "homeroom";
    if (!name) return setErr("register", "请填写姓名");
    if (!/^[A-Za-z0-9_.\u4e00-\u9fa5]{3,30}$/.test(username)) return setErr("register", "用户名需 3 位以上，只能用字母、数字、下划线或中文");
    if (password.length < 6) return setErr("register", "密码至少 6 位");
    setBusy(forms.register, true);
    try {
      const j = await post("auth/register", { name, username, password, school, teacher_kind: teacherKind });
      enter(j.data.token, j.data.user);
    } catch (err) {
      setErr("register", err.message);
      setBusy(forms.register, false);
    }
  });

  // 已登录则直接进入应用（令牌失效时静默停留本页）
  const token = localStorage.getItem("dyh.token");
  if (token) {
    fetch("/api/me", { headers: { Authorization: "Bearer " + token } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.success) location.replace("app.html"); })
      .catch(() => {});
  }

  // 锚点 #auth 滚动
  if (location.hash === "#auth") setTimeout(() => $("#auth").scrollIntoView({ block: "center" }), 60);
})();
