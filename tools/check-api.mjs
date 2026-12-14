/**
 * Local end-to-end API check. Start `npx wrangler pages dev .` first.
 * Usage: node tools/check-api.mjs [baseUrl]
 */
const BASE = (process.argv[2] || "http://127.0.0.1:8788") + "/api/";
let token = "";
let pass = 0, fail = 0;
const fails = [];

async function call(path, opts) {
  opts = opts || {};
  const headers = {};
  if (opts.body) headers["content-type"] = "application/json";
  const tk = opts.token === null ? "" : (opts.token || token);
  if (tk) headers.Authorization = "Bearer " + tk;
  const res = await fetch(BASE + path, {
    method: opts.method || "GET",
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let j = null;
  const copy = res.clone();
  try { j = await copy.json(); } catch (e) { /* not json */ }
  return { status: res.status, body: j, res };
}
function check(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS  " + name); }
  else {
    fail++;
    fails.push(name + (extra !== undefined ? " -> " + JSON.stringify(extra) : ""));
    console.log("  FAIL  " + name + (extra !== undefined ? " -> " + JSON.stringify(extra) : ""));
  }
}

const stamp = Date.now().toString().slice(-7);
const user = "t" + stamp;
const pwd = "Dyh" + stamp + "x";
const R = {};

(async () => {
  console.log("\n[1] auth");
  const reg = await call("auth/register", { method: "POST", token: null, body: { username: user, name: "Teacher Wang", password: pwd, school: "Demo School" } });
  check("register ok", reg.body && reg.body.success, reg.body);
  if (!reg.body || !reg.body.success) return;
  token = reg.body.data.token;
  check("first account is admin", reg.body.data.user.role === "admin", reg.body.data.user);
  R.teacher = reg.body.data.user;

  const bad = await call("auth/login", { method: "POST", token: null, body: { role: "teacher", username: user, password: "nope" + stamp } });
  check("wrong password rejected", bad.status === 401, bad.body);

  const login = await call("auth/login", { method: "POST", token: null, body: { role: "teacher", username: user, password: pwd } });
  check("teacher login ok", login.body.success, login.body);
  token = login.body.data.token;

  const reg2 = await call("auth/register", { method: "POST", token: null, body: { username: user + "b", name: "Teacher Li", password: pwd } });
  check("second account is teacher", reg2.body.data.user.role === "teacher", reg2.body.data.user);

  console.log("\n[2] class and roster");
  const cls = await call("classes", { method: "POST", body: { name: "Class 3-2", grade: "Grade 3" } });
  check("create class", cls.body.success && cls.body.data.code.length === 6, cls.body);
  const cid = cls.body.data.id;
  R.code = cls.body.data.code;

  const imp = await call("classes/" + cid + "/students", { method: "POST", body: { raw: "01 Zhang San\n02 Li Si\n03 Wang Wu\n04 Zhao Liu\n05 Sun Qi" } });
  check("import 5 students", imp.body.data.added === 5, imp.body);

  const dup = await call("classes/" + cid + "/students", { method: "POST", body: { raw: "01 Zhang San\n06 Zhou Ba" } });
  check("duplicate no skipped", dup.body.data.added === 1 && dup.body.data.skipped === 1, dup.body);

  const list = await call("classes/" + cid + "/students");
  check("roster has 6", list.body.data.length === 6, list.body.data && list.body.data.length);
  const s1 = list.body.data[0], s2 = list.body.data[1], s3 = list.body.data[2];

  console.log("\n[3] rules and points");
  const rules = await call("rules?class_id=" + cid);
  const sys = rules.body.data.filter((r) => r.is_system);
  check("45 built-in convention rules", sys.length === 45, sys.length);
  const cheat = sys.find((r) => r.name === "考试作弊/传递答案");
  check("convention heavy deduct rule", !!cheat && cheat.points === 50 && cheat.kind === "sub", cheat);
  const top = sys.find((r) => r.name === "统考年级前10名");
  check("convention top award rule", !!top && top.points === 30 && top.kind === "add", top);
  check("legacy templates removed", !sys.some((r) => r.name === "主动帮助同学"), sys.length);
  const addRule = rules.body.data.find((r) => r.kind === "add");
  const subRule = rules.body.data.find((r) => r.kind === "sub");

  const award = await call("transactions", { method: "POST", body: { class_id: cid, student_ids: [s1.id, s2.id, s3.id], rule_id: addRule.id, amount: 3, kind: "add", reason: "helped clean" } });
  check("batch award 3 students", award.body.success && award.body.data.affected === 3, award.body);

  const one = await call("students/" + s1.id);
  check("balance is 3", one.body.data.balance === 3, one.body.data.balance);

  const ded = await call("transactions", { method: "POST", body: { class_id: cid, student_ids: [s1.id], rule_id: subRule.id, kind: "sub" } });
  check("deduct ok", ded.body.success, ded.body);
  const two = await call("students/" + s1.id);
  check("balance after deduct", two.body.data.balance === 3 - subRule.points, { got: two.body.data.balance, points: subRule.points });

  const over = await call("transactions", { method: "POST", body: { class_id: cid, student_ids: [s1.id], rule_id: subRule.id, amount: 100, kind: "sub" } });
  const three = await call("students/" + s1.id);
  check("balance never negative", three.body.data.balance === 0, { status: over.status, got: three.body.data.balance });

  const ledger = await call("transactions?class_id=" + cid + "&page_size=50");
  check("ledger query", ledger.body.data.items.length === 5, ledger.body.data && ledger.body.data.total);
  const first = ledger.body.data.items[0];
  const rev = await call("transactions/" + first.id, { method: "DELETE" });
  const four = await call("students/" + s1.id);
  check("revert restores balance", rev.body.success && four.body.data.balance === first.amount, { got: four.body.data.balance, amount: first.amount });

  console.log("\n[4] student side");
  const sl = await call("auth/login", { method: "POST", token: null, body: { role: "student", code: R.code, no: s2.student_no, password: "123456" } });
  check("student login", sl.body.success, sl.body);
  const st = sl.body.data.token;
  const blocked = await call("students/" + s2.id, { method: "PATCH", token: st, body: { name: "Hacked" } });
  check("initial password blocks profile edit", blocked.status === 403, blocked.body);
  const pwdChange = await call("me/password", { method: "POST", token: st, body: { old_password: "123456", new_password: "stu" + stamp } });
  check("student changes initial password", pwdChange.body.success, pwdChange.body);
  const me = await call("me", { token: st });
  check("student me has rank", me.body.data.rank >= 1, me.body.data.rank);
  const rep = await call("report?student_id=" + s2.id, { token: st });
  check("student report", rep.body.success && rep.body.data.month_in > 0, rep.body.data && rep.body.data.month_in);
  const deny1 = await call("students/" + s1.id, { token: st });
  check("cannot read peer account", deny1.status === 403, deny1.body);
  const deny2 = await call("classes", { token: st });
  check("student cannot list classes", deny2.status === 403, deny2.body);

  console.log("\n[5] shop and redemption");
  const item = await call("items", { method: "POST", body: { class_id: cid, name: "No-homework pass", cost: 2, stock: 3, icon: "T" } });
  check("create item", item.body.success, item.body);
  const shop = await call("items", { token: st });
  check("student sees item", shop.body.data.length === 1, shop.body.data.length);
  const rd = await call("redemptions", { method: "POST", token: st, body: { item_id: item.body.data.id } });
  check("student redeems", rd.body.success, rd.body);
  const pend = await call("redemptions?class_id=" + cid + "&status=pending");
  check("teacher sees pending", pend.body.data.length === 1, pend.body.data.length);
  const rv = await call("redemptions/" + pend.body.data[0].id + "/review", { method: "POST", body: { action: "approve" } });
  check("approve ok", rv.body.success, rv.body);
  const s2b = await call("students/" + s2.id);
  check("balance after redeem", s2b.body.data.balance === 1, s2b.body.data.balance);
  const shop2 = await call("items?class_id=" + cid);
  check("stock decreased", shop2.body.data[0].stock === 2, shop2.body.data[0].stock);

  console.log("\n[6] stats / board / export");
  const stats = await call("stats?class_id=" + cid);
  check("class stats", stats.body.success && stats.body.data.students === 6, stats.body.data && stats.body.data.students);
  const board = await call("leaderboard?class_id=" + cid);
  check("class leaderboard", board.body.data.items.length === 6, board.body.data.items.length);
  const school = await call("school/overview");
  check("school overview", school.body.success && school.body.data.classes >= 1, school.body.data && school.body.data.classes);
  const exp = await call("transactions/export?class_id=" + cid);
  const csv = await exp.res.text();
  check("csv export", exp.status === 200 && csv.includes("Zhang San"), csv.slice(0, 40));
  const crep = await call("report?class_id=" + cid);
  check("class report", crep.body.success && crep.body.data.students.length === 6, crep.body.data && crep.body.data.students.length);

  console.log("\n[7] admin and safety");
  const meTeacher = await call("me");
  check("me has teacher_kind", ["admin", "homeroom"].includes(meTeacher.body.data.teacher_kind) && meTeacher.body.data.shared_class_count === 0, meTeacher.body.data);
  const coteachers = await call("classes/" + cid + "/teachers");
  check("colleagues endpoint", Array.isArray(coteachers.body.data), coteachers.body);
  const users = await call("admin/users");
  check("admin lists users", users.body.data.length >= 2, users.body.data && users.body.data.length);
  const logs = await call("admin/audit?limit=20");
  check("audit logs exist", logs.body.data.length > 0, logs.body.data && logs.body.data.length);
  const t2 = await call("admin/users", { token: reg2.body.data.token });
  check("teacher has no admin", t2.status === 403, t2.body);
  const nah = await fetch(BASE + "auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{oops" });
  check("bad json handled", nah.status === 400 || nah.status === 401, nah.status);

  console.log("\n[8] cleanup");
  const del = await call("students/" + s3.id, { method: "DELETE" });
  check("delete student", del.body.success, del.body);

  console.log("\nresult: " + pass + " pass / " + fail + " fail");
  if (fail) { console.log("failed:"); fails.forEach((f) => console.log(" - " + f)); process.exitCode = 1; }
})().catch((e) => { console.error("script error:", e); process.exitCode = 1; });
