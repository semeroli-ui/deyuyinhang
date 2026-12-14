/**
 * 任课教师共同管理专项回归（本地）
 * 用法：先启动 `npx wrangler pages dev . --port 8788`，再 `node tools/check-subject-teachers.mjs`
 */
const BASE = (process.argv[2] || "http://127.0.0.1:8788") + "/api/";
const { execSync } = await import("node:child_process");
let pass = 0, fail = 0;
const fails = [];
const stamp = Date.now().toString().slice(-7);
const homeroom = "h" + stamp, subject = "s" + stamp, pwd = "Dyh" + stamp + "x";

async function call(path, opts) {
  opts = opts || {};
  const headers = {};
  if (opts.body) headers["content-type"] = "application/json";
  if (opts.token) headers.Authorization = "Bearer " + opts.token;
  const res = await fetch(BASE + path, {
    method: opts.method || "GET", headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let j = null;
  try { j = await res.json(); } catch (e) { /* ignore */ }
  return { status: res.status, body: j };
}
function check(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS  " + name); }
  else { fail++; fails.push(name + (extra !== undefined ? " -> " + JSON.stringify(extra) : "")); console.log("  FAIL  " + name + (extra !== undefined ? " -> " + JSON.stringify(extra) : "")); }
}
const msg = (r) => (r.body && ((r.body.error && r.body.error.message) || r.body.message)) || "";

(async () => {
  console.log("\n[1] 注册与身份");
  const hr = await call("auth/register", { method: "POST", body: { username: homeroom, name: "班主任", password: pwd } });
  const sr = await call("auth/register", { method: "POST", body: { username: subject, name: "李老师", password: pwd, teacher_kind: "subject" } });
  check("register homeroom", hr.body && hr.body.success, hr.body);
  check("register subject", sr.body && sr.body.success && sr.body.data.user.teacher_kind === "subject", sr.body);
  if (!hr.body.success || !sr.body.success) return;
  const ht = hr.body.data.token, st = sr.body.data.token;
  const uid = sr.body.data.user.id;

  const me = await call("me", { token: st });
  check("me reports subject kind", me.body.data.teacher_kind === "subject" && me.body.data.shared_class_count === 0, me.body.data);
  const empty = await call("classes", { token: st });
  check("subject sees no class before assignment", empty.body.data.length === 0, empty.body.data.length);

  console.log("\n[2] 班主任添加任课教师");
  const cls = [];
  for (let i = 1; i <= 7; i++) {
    const c = await call("classes", { method: "POST", token: ht, body: { name: `${stamp}班${i}`, grade: "七年级" } });
    if (!c.body.success) { check("create class " + i, false, c.body); break; }
    cls.push(c.body.data.id);
  }
  check("created 7 classes", cls.length === 7, cls.length);
  const add1 = await call(`classes/${cls[0]}/teachers`, { method: "POST", token: ht, body: { username: subject } });
  check("homeroom adds subject teacher", add1.body.success, add1.body);
  const dup = await call(`classes/${cls[0]}/teachers`, { method: "POST", token: ht, body: { username: subject } });
  check("duplicate assignment rejected", dup.status === 400, dup.body);
  const wrongKind = await call(`classes/${cls[0]}/teachers`, { method: "POST", token: ht, body: { username: homeroom } });
  check("homeroom identity cannot be assigned", wrongKind.status === 400, wrongKind.body);
  const noUser = await call(`classes/${cls[0]}/teachers`, { method: "POST", token: ht, body: { username: "nobody" + stamp } });
  check("unknown username rejected", noUser.status === 404, noUser.body);
  const list = await call(`classes/${cls[0]}/teachers`, { token: ht });
  check("teachers list has 1", list.body.data.length === 1 && list.body.data[0].shared_count === 1, list.body.data);

  console.log("\n[3] 任课教师可加减分、不可改班级归属");
  const imp = await call(`classes/${cls[0]}/students`, { method: "POST", token: ht, body: { raw: "01 Zhang San" } });
  check("import student", imp.body.success && imp.body.data.added === 1, imp.body);
  const roster = await call(`classes/${cls[0]}/students`, { token: st });
  check("subject reads roster", roster.body.success && roster.body.data.length === 1, roster.body.data);
  const sid = roster.body.data[0].id;
  const rules = await call(`rules?class_id=${cls[0]}`, { token: st });
  const addRule = rules.body.data.find((r) => r.kind === "add");
  const award = await call("transactions", { method: "POST", token: st,
    body: { class_id: cls[0], student_ids: [sid], rule_id: addRule.id, kind: "add" } });
  check("subject awards points", award.body.success && award.body.data.affected === 1, award.body);
  const ledger = await call(`transactions?class_id=${cls[0]}`, { token: st });
  check("ledger shows subject as operator", ledger.body.data.items && ledger.body.data.items[0].operator_name === "李老师",
    ledger.body.data.items && ledger.body.data.items[0]);
  const other = await call("transactions", { method: "POST", token: st,
    body: { class_id: cls[1], student_ids: [sid], kind: "add" } });
  check("subject cannot touch unassigned class", other.status === 403, other.body);
  const patch = await call(`classes/${cls[0]}`, { method: "PATCH", token: st, body: { name: "Hacked", grade: "七年级" } });
  check("subject cannot edit class info", patch.status === 403, patch.body);
  const del = await call(`classes/${cls[0]}`, { method: "DELETE", token: st });
  check("subject cannot delete class", del.status === 403, del.body);
  const rotate = await call(`classes/${cls[0]}/rotate-code`, { method: "POST", token: st });
  check("subject cannot rotate code", rotate.status === 403, rotate.body);
  const selfAdd = await call(`classes/${cls[0]}/teachers`, { method: "POST", token: st, body: { username: subject } });
  check("subject cannot manage assignments", selfAdd.status === 403, selfAdd.body);

  console.log("\n[4] 6 班上限（班主任逐个添加）");
  let added = 1;
  for (let i = 1; i < 7; i++) {
    const r = await call(`classes/${cls[i]}/teachers`, { method: "POST", token: ht, body: { username: subject } });
    if (r.body.success) added++;
    else if (i < 6) check("add class " + (i + 1), false, r.body);
  }
  check("exactly 6 classes assigned", added === 6, added);
  const seventh = await call(`classes/${cls[6]}/teachers`, { method: "POST", token: ht, body: { username: subject } });
  check("7th class rejected", seventh.status === 400 && /6/.test(msg(seventh)), seventh.body);
  const six = await call("classes", { token: st });
  check("subject sees 6 classes", six.body.data.length === 6, six.body.data.length);

  console.log("\n[5] 管理员分配与身份切换");
  // 本地测试库把班主任账号临时提为管理员，用于验证 admin/users/:id/classes
  execSync(`npx wrangler d1 execute deyuyinhang --local --command "UPDATE users SET role='admin' WHERE username='${homeroom}'"`,
    { cwd: process.cwd(), stdio: "ignore" });
  const login = await call("auth/login", { method: "POST", body: { role: "teacher", username: homeroom, password: pwd } });
  const at = login.body.data.token;
  check("admin login", login.body.success && login.body.data.user.role === "admin", login.body.data.user);
  const over = await call(`admin/users/${uid}/classes`, { method: "POST", token: at, body: { class_ids: cls } });
  check("admin rejects 7 classes", over.status === 400 && /6/.test(msg(over)), over.body);
  const sixSet = await call(`admin/users/${uid}/classes`, { method: "POST", token: at, body: { class_ids: cls.slice(0, 6) } });
  check("admin assigns 6 classes", sixSet.body.success && sixSet.body.data.class_ids.length === 6, sixSet.body);
  const users = await call("admin/users", { token: at });
  const row = users.body.data.find((u) => u.id === uid);
  check("admin list shows shared count", row && row.shared_count === 6 && !!row.shared_classes, row);
  const kind = await call(`admin/users/${uid}/kind`, { method: "POST", token: at, body: { teacher_kind: "homeroom" } });
  check("switch kind back to homeroom", kind.body.success, kind.body);
  const after = await call("classes", { token: st });
  check("shared classes cleared", after.body.data.length === 0, after.body.data.length);
  const reAdd = await call(`classes/${cls[0]}/teachers`, { method: "POST", token: ht, body: { username: subject } });
  check("homeroom cannot be assigned again", reAdd.status === 400, reAdd.body);

  console.log("\n[6] 移除授权");
  const back = await call(`admin/users/${uid}/kind`, { method: "POST", token: at, body: { teacher_kind: "subject" } });
  await call(`admin/users/${uid}/classes`, { method: "POST", token: at, body: { class_ids: [cls[0], cls[1]] } });
  const before = await call("classes", { token: st });
  check("two classes before removal", before.body.data.length === 2, before.body.data.length);
  const rm = await call(`classes/${cls[0]}/teachers/${uid}`, { method: "DELETE", token: ht });
  check("remove shared teacher", rm.body.success, rm.body);
  const afterRm = await call("classes", { token: st });
  check("one class after removal", afterRm.body.data.length === 1, afterRm.body.data.length);
  const gone = await call(`classes/${cls[0]}/students`, { token: st });
  check("removed class no longer accessible", gone.status === 403, gone.body);

  console.log("\nresult: " + pass + " pass / " + fail + " fail");
  if (fails.length) console.log(fails.join("\n"));
  process.exit(fail ? 1 : 0);
})();
