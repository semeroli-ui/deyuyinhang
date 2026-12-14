// =============================================================
// 德育银行 · Cloudflare Pages Functions 后端（catch-all 路由）
// 路由前缀：/api/*
// 依赖绑定：env.DB（D1）
// 可选变量：ADMIN_USERNAME（应急指定管理员）
// =============================================================

const SESSION_DAYS = 7;
const MAX_LOGIN_FAILURES = 8;        // 单 IP + 账号维度
const MAX_ACCOUNT_FAILURES = 20;     // 账号全局维度，阈值放宽以免被恶意锁死
const LOGIN_LOCK_SECONDS = 900;
const MAX_PAGE_SIZE = 200;

/* ---------------- 统一响应 ---------------- */
function ok(data = null, message = "ok", status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, message, timestamp: Date.now() }),
    { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }
  );
}
function fail(code, message, status = 400, details = null) {
  return new Response(
    JSON.stringify({ success: false, error: { code, message, details }, timestamp: Date.now() }),
    { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }
  );
}

class ApiError extends Error {
  constructor(code, message, status = 400, details = null) {
    super(message);
    this.code = code; this.status = status; this.details = details;
  }
}
const bad = (msg, details) => { throw new ApiError("INVALID_INPUT", msg, 400, details); };
const forbidden = (msg = "没有权限执行此操作") => { throw new ApiError("FORBIDDEN", msg, 403); };
const notFound = (msg = "数据不存在") => { throw new ApiError("NOT_FOUND", msg, 404); };

/* ---------------- 密码哈希（PBKDF2-SHA256，100000 轮） ---------------- */
async function hashPassword(password, saltB64) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256
  );
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
function randomB64(len) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a));
}
// 会话 token 只以 SHA-256 摘要入库；数据库泄露也无法直接拿去冒用
async function tokenHash(token) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------------- 通用工具 ---------------- */
async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}
function clientIP(request) {
  // 只信任 Cloudflare 注入的 CF-Connecting-IP；X-Forwarded-For 可由客户端伪造，
  // 用作限流依据会让攻击者随意换 key 绕过锁定。
  return request.headers.get("CF-Connecting-IP") || "unknown";
}
function text(value, max, label) {
  const s = typeof value === "string" ? value.trim() : "";
  if (label && !s) bad(`请填写${label}`);
  if (max && s.length > max) bad(`${label || "该字段"}最多 ${max} 个字符`);
  return s;
}
function int(value, min, max, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) bad(`${label}必须是整数`);
  if (n < min || n > max) bad(`${label}需在 ${min}~${max} 之间`);
  return n;
}
// 北京时间（UTC+8）的年月 / 年月日，写入流水用于统计，避免 D1 时区问题
function bjParts(ts = Date.now()) {
  const iso = new Date(ts + 8 * 3600 * 1000).toISOString();
  return { ym: iso.slice(0, 7), ymd: iso.slice(0, 10) };
}
function monthRange(month) {
  // month: YYYY-MM，返回该月首日与次月首日的 UTC 秒
  const [y, m] = month.split("-").map(Number);
  const start = Date.UTC(y, m - 1, 1) / 1000 - 8 * 3600;
  const end = Date.UTC(y, m, 1) / 1000 - 8 * 3600;
  return { start, end };
}
function validMonth(v) {
  const s = String(v || "").trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) bad("月份格式应为 YYYY-MM");
  return s;
}
function csvCell(v) {
  let s = v === null || v === undefined ? "" : String(v);
  // CSV 公式注入防护：以 = + - @ / 制表 / 回车开头的文本，Excel 会当公式执行。
  // 合法数字（含正负金额）不处理，避免把 "-5" 变成文本。
  if (/^[=+\-@\t\r\/]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s.trim())) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ---------------- 登录限流 ---------------- */
async function attemptRow(env, key) {
  return env.DB.prepare("SELECT failures, locked_until, window_start FROM login_attempts WHERE key = ?").bind(key).first();
}
async function saveAttempt(env, key, failures, lockedUntil, windowStart) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, failures, locked_until, window_start, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET failures = excluded.failures,
       locked_until = excluded.locked_until, window_start = excluded.window_start, updated_at = excluded.updated_at`
  ).bind(key, failures, lockedUntil, windowStart, now).run();
}
async function lockRemaining(env, key) {
  const row = await attemptRow(env, key);
  if (!row) return 0;
  const now = Math.floor(Date.now() / 1000);
  return row.locked_until > now ? row.locked_until - now : 0;
}
async function recordFailure(env, key, maxFailures = MAX_LOGIN_FAILURES) {
  const now = Math.floor(Date.now() / 1000);
  const row = await attemptRow(env, key);
  const inWindow = row && row.window_start > now - LOGIN_LOCK_SECONDS;
  const failures = inWindow ? row.failures + 1 : 1;
  // 窗口起点只在窗口过期时重置，否则低频尝试会被无限累积后误封
  const windowStart = inWindow ? row.window_start : now;
  const lockedUntil = failures >= maxFailures ? now + LOGIN_LOCK_SECONDS : 0;
  await saveAttempt(env, key, failures, lockedUntil, windowStart);
  return lockedUntil ? LOGIN_LOCK_SECONDS : 0;
}
async function clearFailures(env, keys) {
  for (const key of keys) await env.DB.prepare("DELETE FROM login_attempts WHERE key = ?").bind(key).run();
}
async function registerLimit(env, ip) {
  const now = Math.floor(Date.now() / 1000);
  const key = "reg:" + ip;
  const row = await attemptRow(env, key);
  const inWindow = row && row.window_start > now - 3600;
  if (inWindow && row.failures >= 10) return 3600 - (now - row.window_start);
  await saveAttempt(env, key, inWindow ? row.failures + 1 : 1, 0, inWindow ? row.window_start : now);
  return 0;
}
async function cleanupSessions(env) {
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= unixepoch()").run();
  await env.DB.prepare("DELETE FROM login_attempts WHERE updated_at < unixepoch() - 86400").run();
  try { await env.DB.prepare("DELETE FROM idempotency WHERE created_at < unixepoch() - 86400").run(); } catch { /* 表尚未建立 */ }
}

/* 自动迁移：线上库可能早于本次安全更新创建，首次请求时补齐新列/新表。
   每条语句独立 try，已存在时静默跳过，不影响正常请求。 */
let schemaChecked = false;

/* 内置规则库：依据《七年级十班积分制班级公约（试行班规）》整理。
   每条 = [名称, 分值, 类型, 分类, 图标, 排序]；分值为公约基准值，
   公约中「+2-3 分 / 次」这类区间由教师在加分台按实际调整「本次分值」。
   分类沿用规则库下拉的 9 类，方便教师自建本班规则时保持一致。 */
const CONVENTION_RULES = [
  ["课堂积极发言受表扬", 1, "add", "学习", "🙋", 10],
  ["作业优秀被展示表扬", 1, "add", "学习", "📖", 11],
  ["主动帮助同学·调解矛盾", 2, "add", "品德", "🤝", 12],
  ["参与活动为班级争荣誉", 3, "add", "成长", "🏆", 13],
  ["值日认真受表扬", 1, "add", "劳动", "🧹", 14],
  ["优秀宿舍", 1, "add", "劳动", "🏠", 15],
  ["上报安全隐患/不良行为", 1, "add", "纪律", "🔎", 16],
  ["拾金不昧·诚实守信", 2, "add", "品德", "💎", 17],
  ["主动承担额外劳动", 1, "add", "公益", "❤️", 18],
  ["听写默写练习全对", 2, "add", "学习", "✍️", 19],
  ["月考考核及格", 1, "add", "学习", "📈", 20],
  ["月考考核优秀", 3, "add", "学习", "📈", 21],
  ["月考年级前200名", 5, "add", "学习", "📈", 22],
  ["月考年级前100名", 8, "add", "学习", "📈", 23],
  ["月考年级前30名", 10, "add", "学习", "📈", 24],
  ["统考总分及格", 5, "add", "学习", "🏅", 25],
  ["统考考核优秀", 8, "add", "学习", "🏅", 26],
  ["统考年级前200名", 10, "add", "学习", "🏅", 27],
  ["统考年级前100名", 15, "add", "学习", "🏅", 28],
  ["统考年级前30名", 20, "add", "学习", "🏅", 29],
  ["统考年级前10名", 30, "add", "学习", "🏅", 30],
  ["早读上课迟到", 2, "sub", "纪律", "⏰", 110],
  ["上课讲话/传纸条/做小动作", 2, "sub", "纪律", "🔇", 111],
  ["自习课交谈打闹扰乱秩序", 3, "sub", "纪律", "🔇", 112],
  ["上课睡觉·不参与学习", 2, "sub", "纪律", "😴", 113],
  ["作业迟交", 1, "sub", "学习", "📕", 114],
  ["敷衍不完成作业", 2, "sub", "学习", "📕", 115],
  ["考试作弊/传递答案", 50, "sub", "纪律", "⚠️", 116],
  ["提前收拾书本离开/喧哗", 1, "sub", "纪律", "⏰", 117],
  ["桌面抽屉脏乱", 1, "sub", "劳动", "🧹", 118],
  ["值日不到位·卫生死角", 2, "sub", "劳动", "🧹", 119],
  ["乱扔垃圾·随地吐痰", 2, "sub", "文明", "🌱", 120],
  ["带电子产品/玩具入校", 10, "sub", "纪律", "📱", 121],
  ["违规带入零食饮料", 2, "sub", "纪律", "🍪", 122],
  ["乱涂乱画·踩踏桌椅", 5, "sub", "文明", "⚠️", 123],
  ["宿舍内务扣分", 2, "sub", "劳动", "🏠", 124],
  ["课间追逐打闹·走廊推搡", 3, "sub", "纪律", "⚠️", 125],
  ["起侮辱外号·言语欺凌", 5, "sub", "文明", "⚠️", 126],
  ["吵架打架", 10, "sub", "文明", "⚠️", 127],
  ["擅自翻动拿取他人物品", 3, "sub", "品德", "⚠️", 128],
  ["借物拒不归还", 2, "sub", "品德", "⚠️", 129],
  ["餐桌浪费·喧哗被通报", 5, "sub", "文明", "🍚", 130],
  ["仪容仪表不规范", 2, "sub", "文明", "👔", 131],
  ["对师长言语失礼", 5, "sub", "品德", "⚠️", 132],
  ["传播谣言·泄露隐私", 5, "sub", "品德", "⚠️", 133],
];

/* 升级前的 15 条通用模板，仅这些名字会被下线，教师自建的班级规则不受影响。 */
const LEGACY_RULE_NAMES = [
  "主动帮助同学", "拾金不昧 / 诚实守信", "课堂表现优秀", "作业认真完成", "学习成绩进步",
  "值日认真负责", "参加志愿服务", "文明礼貌用语", "爱护公物与环境", "体育比赛 / 锻炼表现",
  "艺术活动参与", "迟到 / 早退", "未完成作业", "课堂违纪", "与同学发生冲突",
];

/* 任课教师最多可被分配共同管理的班级数（不含自己创建的班级）。 */
const MAX_SHARED_CLASSES = 6;

let rulesChecked = false;
async function ensureConventionRules(env) {
  if (rulesChecked) return;
  const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM rules WHERE class_id IS NULL AND is_system = 1").first();
  const sentinel = await env.DB.prepare("SELECT 1 FROM rules WHERE class_id IS NULL AND is_system = 1 AND name = ?")
    .bind(CONVENTION_RULES[0][0]).first();
  if (sentinel && total.n === CONVENTION_RULES.length) { rulesChecked = true; return; }
  if (!sentinel) {
    for (const n of LEGACY_RULE_NAMES) {
      await env.DB.prepare("DELETE FROM rules WHERE class_id IS NULL AND is_system = 1 AND name = ?").bind(n).run();
    }
  }
  for (const [name, points, kind, category, icon, sort] of CONVENTION_RULES) {
    await env.DB.prepare(
      "INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system) " +
      "SELECT NULL, ?, ?, ?, ?, ?, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = ?)"
    ).bind(name, points, kind, category, icon, sort, name).run();
  }
  rulesChecked = true;
}

async function ensureSchema(env) {
  if (schemaChecked) return;
  const ddl = [
    "ALTER TABLE students ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS idempotency (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL DEFAULT (unixepoch()))",
    // 年级主任负责的年级；空/NULL 表示普通教师。用 TRIM 比较，避免填写时多打空格导致不匹配。
    "ALTER TABLE users ADD COLUMN grade_scope TEXT",
    // 注册身份：homeroom=班主任，subject=任课教师（可被分配到多个班共同管理）
    "ALTER TABLE users ADD COLUMN teacher_kind TEXT NOT NULL DEFAULT 'homeroom'",
    "CREATE TABLE IF NOT EXISTS class_teachers (class_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY (class_id, user_id))",
    "CREATE INDEX IF NOT EXISTS idx_class_teachers_user ON class_teachers(user_id)",
  ];
  for (const sql of ddl) {
    try { await env.DB.prepare(sql).run(); } catch { /* 列/表已存在 */ }
  }
  // 规则库升级：把旧的 15 条通用模板替换为班级公约内置规则（幂等）。
  try { await ensureConventionRules(env); } catch (e) { console.error("ensureConventionRules failed", e && e.message); }
  schemaChecked = true;
}

/* ---------------- 鉴权 ---------------- */
function bearer(request) {
  const h = request.headers.get("Authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}
async function auth(env, request) {
  const token = bearer(request);
  if (!token) return null;
  const hash = await tokenHash(token);
  // 新会话存摘要；兼容升级前写入的明文 token，避免更新后把在线用户全部踢下线
  let row = await env.DB.prepare(
    "SELECT role, user_id, student_id FROM sessions WHERE token = ? AND expires_at > unixepoch()"
  ).bind(hash).first();
  let legacy = false;
  if (!row) {
    row = await env.DB.prepare(
      "SELECT role, user_id, student_id FROM sessions WHERE token = ? AND expires_at > unixepoch()"
    ).bind(token).first();
    legacy = !!row;
  }
  if (!row) return null;
  if (legacy) {
    try { await env.DB.prepare("UPDATE sessions SET token = ? WHERE token = ?").bind(hash, token).run(); } catch { /* 并发升级，忽略 */ }
  }
  if (row.role === "student") {
    const st = await env.DB.prepare("SELECT id, name, class_id, must_change FROM students WHERE id = ?").bind(row.student_id).first();
    if (!st) return null;
    return { role: "student", id: st.id, studentId: st.id, classId: st.class_id, name: st.name,
      mustChange: !!st.must_change, token };
  }
  const u = await env.DB.prepare("SELECT id, name, username, role, grade_scope, teacher_kind FROM users WHERE id = ?").bind(row.user_id).first();
  if (!u) return null;
  // 任课教师被授权共同管理的班级；与 canManageClass 共用，避免「看得见却点不动」
  const shared = (await env.DB.prepare("SELECT class_id FROM class_teachers WHERE user_id = ?").bind(u.id).all()).results;
  // ADMIN_USERNAME 是应急指定管理员；与登录返回值保持一致，避免出现「界面显示管理员却处处 403」
  const isAdmin = u.role === "admin"
    || (env.ADMIN_USERNAME && String(u.username).toLowerCase() === String(env.ADMIN_USERNAME).trim().toLowerCase());
  return { role: isAdmin ? "admin" : "teacher", id: u.id, name: u.name, username: u.username,
    gradeScope: normGrade(u.grade_scope), teacherKind: u.teacher_kind === "subject" ? "subject" : "homeroom",
    sharedClasses: shared.map((r) => Number(r.class_id)), token };
}
function requireTeacher(sess) {
  if (!sess || sess.role === "student") forbidden("仅教师可使用此功能");
  return sess;
}
function requireAdmin(sess) {
  if (!sess || sess.role !== "admin") forbidden("需要学校管理员权限");
  return sess;
}
function requirePasswordChanged(sess) {
  if (sess && sess.role === "student" && sess.mustChange) {
    throw new ApiError("PASSWORD_CHANGE_REQUIRED", "请先修改初始密码，再使用此功能", 403);
  }
}

/* ---------------- 班级权限 ---------------- */
// 年级名归一化：去掉首尾与中间空白，避免「三年级 」与「三 年级」被当成两个年级
function normGrade(v) { return String(v === null || v === undefined ? "" : v).replace(/\s+/g, ""); }
function gradeMatch(a, b) { const x = normGrade(a); return !!x && x === normGrade(b); }

async function getClass(env, id) {
  const cls = await env.DB.prepare("SELECT * FROM classes WHERE id = ?").bind(id).first();
  if (!cls) notFound("班级不存在");
  return cls;
}
// 教师可管理：自己创建的班级、所负责年级下的所有班级、或被授权共同管理的班级
function canManageClass(sess, cls) {
  if (sess.role === "admin") return true;
  if (cls.owner_id === sess.id) return true;
  if (sess.sharedClasses && sess.sharedClasses.some((id) => Number(id) === Number(cls.id))) return true;
  return !!sess.gradeScope && gradeMatch(cls.grade, sess.gradeScope);
}
// 班级归属级权限：改班级信息 / 删班 / 换口令 / 分配任课教师，
// 不含「仅被授权共同管理」的任课教师，避免共享账号改掉班级归属。
function canOwnClass(sess, cls) {
  if (sess.role === "admin") return true;
  if (cls.owner_id === sess.id) return true;
  return !!sess.gradeScope && gradeMatch(cls.grade, sess.gradeScope);
}
async function classAccess(env, sess, classId) {
  const cls = await getClass(env, classId);
  if (sess.role === "student") {
    if (cls.id !== sess.classId) forbidden("只能访问自己所在的班级");
    return cls;
  }
  if (!canManageClass(sess, cls)) forbidden("只能管理自己、所负责年级或共同管理的班级");
  return cls;
}
async function assertClassOwner(env, sess, classId) {
  // 必须先排除学生：学生 id 与 users.id 是两张表的独立自增，
  // 若只比较 owner_id === sess.id，学生 id 恰好等于班主任 id 时会被误判为班级所有者。
  requireTeacher(sess);
  const cls = await getClass(env, classId);
  if (!canManageClass(sess, cls)) forbidden("只有班主任、年级主任或共同管理教师可以操作该班级");
  return cls;
}
async function assertClassOwnerStrict(env, sess, classId) {
  requireTeacher(sess);
  const cls = await getClass(env, classId);
  if (!canOwnClass(sess, cls)) forbidden("只有班主任、年级主任或学校管理员可以设置班级");
  return cls;
}

/* ---------------- 审计 ---------------- */
async function audit(env, sess, action, target, detail, ip) {
  try {
    await env.DB.prepare(
      "INSERT INTO audit_logs (actor_id, actor_name, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(sess ? sess.id : null, sess ? sess.name : "匿名", action, target || "", detail || "", ip || "").run();
  } catch (e) {
    // 审计失败不影响主流程，但必须留痕，否则安全事件会静默丢失
    console.error("audit failed", action, e && e.message);
  }
}

/* ---------------- 业务小工具 ---------------- */
function genCode(len = 6) {
  // 去掉易混淆的 0/O/1/I
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => chars[b % chars.length]).join("");
}
async function uniqueClassCode(env) {
  for (let i = 0; i < 8; i++) {
    const code = genCode(6);
    const hit = await env.DB.prepare("SELECT id FROM classes WHERE code = ?").bind(code).first();
    if (!hit) return code;
  }
  throw new ApiError("SERVER", "班级口令生成失败，请重试", 500);
}
async function getStudent(env, id) {
  const st = await env.DB.prepare(
    `SELECT s.*, c.name AS class_name, c.code AS class_code, c.owner_id
     FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
  ).bind(id).first();
  if (!st) notFound("学生不存在");
  return st;
}
function studentOut(row) {
  return {
    id: row.id, class_id: row.class_id, student_no: row.student_no, name: row.name,
    balance: row.balance, total_in: row.total_in, total_out: row.total_out,
    must_change: row.must_change ? 1 : 0, created_at: row.created_at,
  };
}

/* ===================================================================
   主入口
   =================================================================== */
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const seg = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const path = seg.join("/");
  const method = request.method;
  const q = url.searchParams;
  const ip = clientIP(request);

  // 预检
  if (method === "OPTIONS") return new Response(null, { status: 204 });
  if (!env.DB) return fail("NO_DB", "服务端未配置 D1 数据库绑定", 500);
  try { await ensureSchema(env); } catch (e) { console.error("ensureSchema failed", e && e.message); }

  try {
    /* ============ 认证相关（无需登录） ============ */
    if (path === "auth/register" && method === "POST") {
      const body = await readJson(request);
      const username = text(body.username, 30, "用户名");
      const name = text(body.name, 20, "姓名") || username;
      const school = text(body.school, 40);
      const password = typeof body.password === "string" ? body.password : "";
      if (!/^[A-Za-z0-9_.\u4e00-\u9fa5]{3,30}$/.test(username)) bad("用户名需 3~30 位，可用字母、数字、下划线或中文");
      if (password.length < 6) bad("密码至少 6 位");
      if (password.length > 128) bad("密码最多 128 位");
      const wait = await registerLimit(env, ip);
      if (wait) throw new ApiError("RATE_LIMIT", `注册过于频繁，请 ${Math.ceil(wait / 60)} 分钟后再试`, 429);

      const exists = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(username).first();
      if (exists) bad("该用户名已被注册");

      const salt = randomB64(16);
      const hash = await hashPassword(password, salt);
      const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
      // 系统第一个账号自动成为学校管理员
      const role = (total && total.n > 0) ? "teacher" : "admin";
      // 注册时可选身份：班主任（默认）/ 任课教师；首位管理员固定为班主任身份
      const teacherKind = role === "admin" ? "homeroom" : (body.teacher_kind === "subject" ? "subject" : "homeroom");
      const res = await env.DB.prepare(
        "INSERT INTO users (username, name, pass_hash, salt, role, school, teacher_kind) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(username, name, hash, salt, role, school, teacherKind).run();

      const uid = res.meta.last_row_id;
      const token = randomB64(32);
      const th = await tokenHash(token);
      await env.DB.prepare(
        "INSERT INTO sessions (token, user_id, role, expires_at) VALUES (?, ?, 'teacher', unixepoch() + ?)"
      ).bind(th, uid, SESSION_DAYS * 86400).run();
      await audit(env, { id: uid, name }, "register", "user:" + uid,
        `注册账号，角色 ${role}，身份 ${teacherKind === "subject" ? "任课教师" : "班主任"}`, ip);
      return ok({ token, user: { id: uid, username, name, role, school, teacher_kind: teacherKind } },
        role === "admin" ? "注册成功，你是首位注册用户，已自动获得学校管理员权限"
          : teacherKind === "subject" ? "注册成功，请联系班主任或管理员把你加入所教班级" : "注册成功");
    }

    if (path === "auth/login" && method === "POST") {
      const body = await readJson(request);
      const role = body.role === "student" ? "student" : "teacher";
      const password = typeof body.password === "string" ? body.password : "";
      const keyBase = `login:${ip}:${role}:`;

      if (role === "teacher") {
        const username = text(body.username, 30, "用户名");
        const key = keyBase + username.toLowerCase();
        // 账号全局维度：即使攻击者换 IP，同一账号连续失败也会锁定
        const acctKey = "login:acct:teacher:" + username.toLowerCase();
        for (const k of [key, acctKey]) {
          const wait = await lockRemaining(env, k);
          if (wait) throw new ApiError("RATE_LIMIT", `尝试次数过多，请 ${Math.ceil(wait / 60)} 分钟后再试`, 429);
        }
        const deny = async () => {
          await recordFailure(env, key);
          await recordFailure(env, acctKey, MAX_ACCOUNT_FAILURES);
          throw new ApiError("BAD_CREDENTIALS", "用户名或密码错误", 401);
        };
        const u = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
        if (!u) await deny();
        const hash = await hashPassword(password, u.salt);
        if (!safeEqual(hash, u.pass_hash)) await deny();
        await clearFailures(env, [key, acctKey]);
        const token = randomB64(32);
        const th = await tokenHash(token);
        await env.DB.prepare(
          "INSERT INTO sessions (token, user_id, role, expires_at) VALUES (?, ?, 'teacher', unixepoch() + ?)"
        ).bind(th, u.id, SESSION_DAYS * 86400).run();
        await cleanupSessions(env);
        const isAdmin = u.role === "admin"
          || (env.ADMIN_USERNAME && String(u.username).toLowerCase() === String(env.ADMIN_USERNAME).trim().toLowerCase());
        return ok({
          token,
          user: { id: u.id, username: u.username, name: u.name, role: isAdmin ? "admin" : "teacher",
            school: u.school || "", grade_scope: normGrade(u.grade_scope),
            teacher_kind: u.teacher_kind === "subject" ? "subject" : "homeroom" },
        }, "登录成功");
      }

      // 学生登录：班级口令 + 学号 + 密码
      const code = text(body.code, 12, "班级口令").toUpperCase();
      const no = text(body.no, 20, "学号");
      const key = keyBase + code + ":" + no;
      const acctKey = "login:acct:student:" + code + ":" + no;
      for (const k of [key, acctKey]) {
        const wait = await lockRemaining(env, k);
        if (wait) throw new ApiError("RATE_LIMIT", `尝试次数过多，请 ${Math.ceil(wait / 60)} 分钟后再试`, 429);
      }
      const deny = async () => {
        await recordFailure(env, key);
        await recordFailure(env, acctKey, MAX_ACCOUNT_FAILURES);
        throw new ApiError("BAD_CREDENTIALS", "班级口令、学号或密码错误", 401);
      };
      const cls = await env.DB.prepare("SELECT id, name, school FROM classes WHERE code = ?").bind(code).first();
      if (!cls) await deny();
      const st = await env.DB.prepare("SELECT * FROM students WHERE class_id = ? AND student_no = ?").bind(cls.id, no).first();
      if (!st) await deny();
      const hash = await hashPassword(password, st.salt);
      if (!safeEqual(hash, st.pass_hash)) await deny();
      await clearFailures(env, [key, acctKey]);
      const token = randomB64(32);
      const th = await tokenHash(token);
      await env.DB.prepare(
        "INSERT INTO sessions (token, user_id, role, student_id, expires_at) VALUES (?, ?, 'student', ?, unixepoch() + ?)"
      ).bind(th, st.id, st.id, SESSION_DAYS * 86400).run();
      await cleanupSessions(env);
      return ok({
        token,
        user: { id: st.id, name: st.name, role: "student", student_no: st.student_no,
          class_id: cls.id, class_name: cls.name, must_change: st.must_change ? 1 : 0 },
      }, "登录成功");
    }

    /* ============ 以下接口均需登录 ============ */
    const sess = await auth(env, request);
    if (!sess) return fail("UNAUTHORIZED", "未登录或登录已过期，请重新登录", 401);

    if (path === "auth/logout" && method === "POST") {
      const th = await tokenHash(sess.token);
      await env.DB.prepare("DELETE FROM sessions WHERE token IN (?, ?)").bind(th, sess.token).run();
      return ok({}, "已退出登录");
    }

    if (path === "me" && method === "GET") {
      if (sess.role === "student") {
        const st = await getStudent(env, sess.id);
        const rank = await env.DB.prepare(
          "SELECT COUNT(*) + 1 AS r FROM students WHERE class_id = ? AND balance > ?"
        ).bind(st.class_id, st.balance).first();
        return ok({
          role: "student", profile: studentOut(st),
          class_name: st.class_name, class_code: st.class_code, school: "",
          rank: rank ? rank.r : 1, must_change: st.must_change ? 1 : 0,
        });
      }
      const u = await env.DB.prepare("SELECT id, username, name, role, school, created_at, grade_scope, teacher_kind FROM users WHERE id = ?").bind(sess.id).first();
      return ok({ role: sess.role, grade_scope: sess.gradeScope || "",
        teacher_kind: sess.role === "admin" ? "admin" : sess.teacherKind,
        shared_class_count: (sess.sharedClasses || []).length,
        shared_classes: sess.sharedClasses || [], profile: u });
    }

    if (path === "me/password" && method === "POST") {
      const body = await readJson(request);
      const oldPwd = typeof body.old_password === "string" ? body.old_password : "";
      const newPwd = typeof body.new_password === "string" ? body.new_password : "";
      const min = sess.role === "student" ? 4 : 6;
      if (newPwd.length < min) bad(`新密码至少 ${min} 位`);
      if (newPwd.length > 128) bad("新密码最多 128 位");
      const table = sess.role === "student" ? "students" : "users";
      const row = await env.DB.prepare(`SELECT pass_hash, salt FROM ${table} WHERE id = ?`).bind(sess.id).first();
      if (!row) notFound("账号不存在");
      const hash = await hashPassword(oldPwd, row.salt);
      if (!safeEqual(hash, row.pass_hash)) bad("原密码不正确");
      const salt = randomB64(16);
      const newHash = await hashPassword(newPwd, salt);
      // 学生改掉初始密码后解除「必须先改密」限制
      await env.DB.prepare(sess.role === "student"
        ? `UPDATE ${table} SET pass_hash = ?, salt = ?, must_change = 0 WHERE id = ?`
        : `UPDATE ${table} SET pass_hash = ?, salt = ? WHERE id = ?`
      ).bind(newHash, salt, sess.id).run();
      // 其它设备上的会话立即失效（会话表里存的是摘要，比较时也要用摘要）
      const th = await tokenHash(sess.token);
      if (sess.role === "student") {
        await env.DB.prepare("DELETE FROM sessions WHERE student_id = ? AND token != ?").bind(sess.id, th).run();
      } else {
        await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token != ?").bind(sess.id, th).run();
      }
      await audit(env, sess, "password.change", table + ":" + sess.id, "", ip);
      return ok({}, "密码已修改");
    }

    /* ===================== 班级 ===================== */
    if (path === "classes" && method === "GET") {
      if (sess.role === "student") forbidden("学生账号无需查看班级列表");
      const base = `SELECT c.*, u.name AS owner_name,
               (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count,
               (SELECT COALESCE(SUM(s.balance), 0) FROM students s WHERE s.class_id = c.id) AS total_balance
             FROM classes c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.id DESC`;
      // 列表与操作权限用同一个 canManageClass 判定，避免「看得见却点不动」或反之
      const all = (await env.DB.prepare(base).all()).results;
      return ok(sess.role === "admin" ? all : all.filter((c) => canManageClass(sess, c)));
    }

    if (path === "classes" && method === "POST") {
      requireTeacher(sess);
      const body = await readJson(request);
      const name = text(body.name, 30, "班级名称");
      const grade = text(body.grade, 20);
      const school = text(body.school, 40) || (sess.role === "admin" ? "" : "");
      const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM classes WHERE owner_id = ?").bind(sess.id).first();
      if (sess.role === "teacher" && count.n >= 12) bad("单个账号最多创建 12 个班级");
      const code = await uniqueClassCode(env);
      const res = await env.DB.prepare(
        "INSERT INTO classes (owner_id, name, grade, school, code) VALUES (?, ?, ?, ?, ?)"
      ).bind(sess.id, name, grade, school, code).run();
      await audit(env, sess, "class.create", "class:" + res.meta.last_row_id, name, ip);
      return ok({ id: res.meta.last_row_id, name, grade, school, code, student_count: 0, total_balance: 0 }, "班级已创建");
    }

    if (seg[0] === "classes" && seg[1]) {
      const classId = int(seg[1], 1, 1e9, "班级 ID");

      if (seg.length === 2 && method === "PATCH") {
        await assertClassOwnerStrict(env, sess, classId);
        const body = await readJson(request);
        const name = text(body.name, 30, "班级名称");
        const grade = text(body.grade, 20);
        await env.DB.prepare("UPDATE classes SET name = ?, grade = ? WHERE id = ?").bind(name, grade, classId).run();
        return ok({}, "班级信息已更新");
      }

      if (seg.length === 2 && method === "DELETE") {
        await assertClassOwnerStrict(env, sess, classId);
        const st = await env.DB.prepare("SELECT COUNT(*) AS n FROM students WHERE class_id = ?").bind(classId).first();
        if (st.n > 0) bad("班级内还有学生，请先清空学生名单");
        await env.DB.prepare("DELETE FROM items WHERE class_id = ?").bind(classId).run();
        await env.DB.prepare("DELETE FROM rules WHERE class_id = ?").bind(classId).run();
        await env.DB.prepare("DELETE FROM redemptions WHERE class_id = ?").bind(classId).run();
        await env.DB.prepare("DELETE FROM transactions WHERE class_id = ?").bind(classId).run();
        await env.DB.prepare("DELETE FROM class_teachers WHERE class_id = ?").bind(classId).run();
        await env.DB.prepare("DELETE FROM classes WHERE id = ?").bind(classId).run();
        await audit(env, sess, "class.delete", "class:" + classId, "", ip);
        return ok({}, "班级已删除");
      }

      if (seg[2] === "rotate-code" && method === "POST") {
        await assertClassOwnerStrict(env, sess, classId);
        const code = await uniqueClassCode(env);
        await env.DB.prepare("UPDATE classes SET code = ? WHERE id = ?").bind(code, classId).run();
        await audit(env, sess, "class.rotate", "class:" + classId, "", ip);
        return ok({ code }, "班级口令已更换，请重新告知学生");
      }

      /* ----- 任课教师共同管理：班主任 / 年级主任 / 管理员分配 ----- */
      if (seg[2] === "teachers" && seg.length === 3 && method === "GET") {
        await classAccess(env, sess, classId);
        const rows = (await env.DB.prepare(
          `SELECT u.id, u.name, u.username,
             (SELECT COUNT(*) FROM class_teachers x WHERE x.user_id = u.id) AS shared_count
           FROM class_teachers ct JOIN users u ON u.id = ct.user_id
           WHERE ct.class_id = ? ORDER BY u.id`
        ).bind(classId).all()).results;
        return ok(rows);
      }

      if (seg[2] === "teachers" && seg.length === 3 && method === "POST") {
        const cls = await assertClassOwnerStrict(env, sess, classId);
        const body = await readJson(request);
        const username = text(body.username, 30, "用户名").toLowerCase();
        const u = await env.DB.prepare("SELECT id, name, username, role, teacher_kind FROM users WHERE lower(username) = ?").bind(username).first();
        if (!u) notFound("找不到该用户名，请先让这位老师在首页注册并选择「任课教师」");
        if (u.role === "admin") bad("学校管理员已可查看全校班级，无需分配");
        if (u.teacher_kind !== "subject") bad("该账号注册身份为班主任，请管理员在「教师账号」里先改为任课教师身份");
        if (Number(u.id) === Number(cls.owner_id)) bad("该账号已是本班班主任，无需重复添加");
        const dup = await env.DB.prepare("SELECT 1 FROM class_teachers WHERE class_id = ? AND user_id = ?").bind(classId, u.id).first();
        if (dup) bad("该教师已在共同管理名单中");
        const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM class_teachers WHERE user_id = ?").bind(u.id).first();
        if (cnt.n >= MAX_SHARED_CLASSES) bad(`每位任课教师最多共同管理 ${MAX_SHARED_CLASSES} 个班级`);
        await env.DB.prepare("INSERT INTO class_teachers (class_id, user_id) VALUES (?, ?)").bind(classId, u.id).run();
        await audit(env, sess, "class.teacher.add", "class:" + classId, `添加任课教师 ${u.name}（${u.username}）`, ip);
        return ok({ id: u.id, name: u.name, username: u.username, shared_count: cnt.n + 1 }, `已添加 ${u.name} 共同管理本班`);
      }

      if (seg[2] === "teachers" && seg[3] && seg.length === 4 && method === "DELETE") {
        await assertClassOwnerStrict(env, sess, classId);
        const uid = int(seg[3], 1, 1e9, "用户 ID");
        const row = await env.DB.prepare(
          "SELECT u.name FROM class_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.class_id = ? AND ct.user_id = ?"
        ).bind(classId, uid).first();
        if (!row) notFound("该教师不在共同管理名单中");
        await env.DB.prepare("DELETE FROM class_teachers WHERE class_id = ? AND user_id = ?").bind(classId, uid).run();
        await audit(env, sess, "class.teacher.remove", "class:" + classId, `移除任课教师 ${row.name}`, ip);
        return ok({}, "已移除共同管理权限，该教师的其它班级不受影响");
      }

      if (seg[2] === "students" && seg.length === 3 && method === "GET") {
        await classAccess(env, sess, classId);
        const { results } = await env.DB.prepare(
          `SELECT id, class_id, student_no, name, balance, total_in, total_out, created_at
           FROM students WHERE class_id = ? ORDER BY student_no + 0, student_no`
        ).bind(classId).all();
        return ok(results);
      }

      // 批量导入学生名单
      if (seg[2] === "students" && seg.length === 3 && method === "POST") {
        const cls = await assertClassOwner(env, sess, classId);
        const body = await readJson(request);
        const raw = typeof body.raw === "string" ? body.raw : "";
        if (!raw.trim()) bad("请粘贴学生名单");
        if (raw.length > 20000) bad("名单内容过长，请分批导入");

        const parsed = [];
        const seen = new Set();
        for (const line of raw.split(/\r?\n/)) {
          const t = line.trim();
          if (!t) continue;
          let no = "", name = "";
          const parts = t.split(/[\t,，;；|]+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
          if (parts.length >= 2) {
            no = parts[0]; name = parts.slice(1).join(" ");
          } else {
            const sp = t.split(/\s+/);
            if (sp.length >= 2 && /^[0-9A-Za-z-]{1,20}$/.test(sp[0])) { no = sp[0]; name = sp.slice(1).join(" "); }
            else name = t;
          }
          if (!name) continue;
          if (name.length > 20) name = name.slice(0, 20);
          if (!no) no = String(parsed.length + 1).padStart(2, "0");
          if (seen.has(no)) continue;
          seen.add(no);
          parsed.push({ no, name });
          if (parsed.length >= 300) break;
        }
        if (!parsed.length) bad("没有识别到有效姓名");

        const existing = (await env.DB.prepare("SELECT student_no FROM students WHERE class_id = ?").bind(classId).all()).results;
        const existSet = new Set(existing.map((r) => r.student_no));
        const salt = randomB64(16);
        const defaultHash = await hashPassword("123456", salt);
        const stmts = [];
        let added = 0, skipped = 0;
        for (const p of parsed) {
          if (existSet.has(p.no)) { skipped++; continue; }
          stmts.push(env.DB.prepare(
            "INSERT INTO students (class_id, student_no, name, pass_hash, salt, must_change) VALUES (?, ?, ?, ?, ?, 1)"
          ).bind(classId, p.no, p.name, defaultHash, salt));
          added++;
        }
        if (stmts.length) {
          for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
        }
        await audit(env, sess, "student.import", "class:" + classId, `新增 ${added} 人，跳过 ${skipped} 人`, ip);
        return ok({ added, skipped, total: parsed.length }, `已导入 ${added} 名学生${skipped ? `，跳过重号 ${skipped} 名` : ""}`);
      }

      if (seg[2] === "online" && method === "GET") {
        await classAccess(env, sess, classId);
        return ok({ online: 0 });
      }
    }

    /* ===================== 学生 ===================== */
    if (seg[0] === "students" && seg[1]) {
      const sid = int(seg[1], 1, 1e9, "学生 ID");

      if (seg.length === 2 && method === "GET") {
        if (sess.role === "student" && sess.id !== sid) forbidden("只能查看自己的账户");
        const st = await getStudent(env, sid);
        if (sess.role !== "student") await classAccess(env, sess, st.class_id);
        const rank = await env.DB.prepare("SELECT COUNT(*) + 1 AS r FROM students WHERE class_id = ? AND balance > ?")
          .bind(st.class_id, st.balance).first();
        const month = bjParts().ym;
        const m = await env.DB.prepare(
          `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END), 0) AS min,
                  COALESCE(SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END), 0) AS mout,
                  COUNT(*) AS cnt
           FROM transactions WHERE student_id = ? AND ym = ?`
        ).bind(sid, month).first();
        const cat = (await env.DB.prepare(
          `SELECT category, SUM(amount) AS total FROM transactions
           WHERE student_id = ? AND ym = ? AND kind = 'in' GROUP BY category ORDER BY total DESC`
        ).bind(sid, month).all()).results;
        const peers = await env.DB.prepare("SELECT COUNT(*) AS n FROM students WHERE class_id = ?").bind(st.class_id).first();
        return ok({
          ...studentOut(st), class_name: st.class_name, class_code: st.class_code,
          rank: rank ? rank.r : 1, peers: peers ? peers.n : 1,
          month, month_in: m.min, month_out: m.mout, month_count: m.cnt, categories: cat,
        });
      }

      if (seg.length === 2 && method === "PATCH") {
        const st = await getStudent(env, sid);
        if (sess.role === "student") {
          if (sess.id !== sid) forbidden("只能修改自己的资料");
          requirePasswordChanged(sess);
          const body = await readJson(request);
          const name = text(body.name, 20, "姓名");
          await env.DB.prepare("UPDATE students SET name = ? WHERE id = ?").bind(name, sid).run();
          return ok({}, "姓名已更新");
        }
        await classAccess(env, sess, st.class_id);
        const body = await readJson(request);
        const name = text(body.name, 20, "姓名");
        const no = text(body.student_no, 20, "学号");
        const dup = await env.DB.prepare("SELECT id FROM students WHERE class_id = ? AND student_no = ? AND id != ?")
          .bind(st.class_id, no, sid).first();
        if (dup) bad("该学号在班级内已存在");
        await env.DB.prepare("UPDATE students SET name = ?, student_no = ? WHERE id = ?").bind(name, no, sid).run();
        return ok({}, "学生信息已更新");
      }

      if (seg.length === 2 && method === "DELETE") {
        const st = await getStudent(env, sid);
        await assertClassOwner(env, sess, st.class_id);
        await env.DB.prepare("DELETE FROM transactions WHERE student_id = ?").bind(sid).run();
        await env.DB.prepare("DELETE FROM redemptions WHERE student_id = ?").bind(sid).run();
        await env.DB.prepare("DELETE FROM sessions WHERE student_id = ?").bind(sid).run();
        await env.DB.prepare("DELETE FROM students WHERE id = ?").bind(sid).run();
        await audit(env, sess, "student.delete", "student:" + sid, st.name, ip);
        return ok({}, "学生已移出班级");
      }

      if (seg[2] === "reset" && method === "POST") {
        const st = await getStudent(env, sid);
        await assertClassOwner(env, sess, st.class_id);
        const body = await readJson(request);
        const pwd = text(body.password, 32) || "123456";
        if (pwd.length < 4) bad("密码至少 4 位");
        const salt = randomB64(16);
        const hash = await hashPassword(pwd, salt);
        await env.DB.prepare("UPDATE students SET pass_hash = ?, salt = ?, must_change = 1 WHERE id = ?").bind(hash, salt, sid).run();
        await env.DB.prepare("DELETE FROM sessions WHERE student_id = ?").bind(sid).run();
        await audit(env, sess, "student.reset", "student:" + sid, st.name, ip);
        return ok({}, "密码已重置，学生下次登录需先修改密码");
      }
    }

    /* ===================== 规则库 ===================== */
    if (path === "rules" && method === "GET") {
      const classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      if (classId) await classAccess(env, sess, classId);
      else if (sess.role === "student") forbidden("学生账号请指定班级");
      const rows = await env.DB.prepare(
        `SELECT * FROM rules WHERE class_id IS NULL OR class_id = ? ORDER BY kind DESC, sort, id`
      ).bind(classId || 0).all();
      return ok(rows.results);
    }

    if (path === "rules" && method === "POST") {
      requireTeacher(sess);
      const body = await readJson(request);
      const classId = int(body.class_id, 1, 1e9, "班级 ID");
      await assertClassOwner(env, sess, classId);
      const name = text(body.name, 30, "规则名称");
      const points = int(body.points, 1, 100, "分值");
      const kind = body.kind === "sub" ? "sub" : "add";
      const category = text(body.category, 10) || "成长";
      const icon = text(body.icon, 4) || (kind === "add" ? "⭐" : "⚠️");
      const res = await env.DB.prepare(
        "INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system) VALUES (?, ?, ?, ?, ?, ?, 100, 0)"
      ).bind(classId, name, points, kind, category, icon).run();
      return ok({ id: res.meta.last_row_id }, "规则已添加");
    }

    if (seg[0] === "rules" && seg[1]) {
      const rid = int(seg[1], 1, 1e9, "规则 ID");
      const rule = await env.DB.prepare("SELECT * FROM rules WHERE id = ?").bind(rid).first();
      if (!rule) notFound("规则不存在");
      if (rule.class_id === null) forbidden("内置模板不可修改，可另建本班规则");
      await assertClassOwner(env, sess, rule.class_id);

      if (method === "PATCH") {
        const body = await readJson(request);
        const name = text(body.name, 30, "规则名称");
        const points = int(body.points, 1, 100, "分值");
        const kind = body.kind === "sub" ? "sub" : "add";
        const category = text(body.category, 10) || rule.category;
        const icon = text(body.icon, 4) || rule.icon;
        await env.DB.prepare("UPDATE rules SET name = ?, points = ?, kind = ?, category = ?, icon = ? WHERE id = ?")
          .bind(name, points, kind, category, icon, rid).run();
        return ok({}, "规则已更新");
      }
      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM rules WHERE id = ?").bind(rid).run();
        return ok({}, "规则已删除");
      }
    }

    /* ===================== 存取流水 ===================== */
    if (path === "transactions" && method === "POST") {
      requireTeacher(sess);
      const body = await readJson(request);
      const classId = int(body.class_id, 1, 1e9, "班级 ID");
      const cls = await assertClassOwner(env, sess, classId);
      const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
      if (requestId && !/^[A-Za-z0-9._:-]{8,80}$/.test(requestId)) bad("请求标识格式不正确");
      const ids = Array.isArray(body.student_ids) ? body.student_ids.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0) : [];
      if (!ids.length) bad("请至少选择一名学生");
      if (ids.length > 200) bad("单次最多操作 200 名学生");
      const reason = text(body.reason, 100);

      let kind = body.kind === "sub" ? "sub" : "add";
      let amount = 0, ruleName = "", category = "其他", ruleId = null;
      if (body.rule_id) {
        ruleId = int(body.rule_id, 1, 1e9, "规则 ID");
        const rule = await env.DB.prepare("SELECT * FROM rules WHERE id = ?").bind(ruleId).first();
        if (!rule || (rule.class_id !== null && rule.class_id !== classId)) notFound("规则不存在");
        amount = rule.points;
        kind = rule.kind === "sub" ? "sub" : "add";
        ruleName = rule.name;
        category = rule.category;
      }
      // 允许教师在规则默认分值上临时改数
      if (body.amount !== undefined && body.amount !== null && body.amount !== "") {
        amount = int(body.amount, 1, 100, "分值");
      }
      if (!amount) amount = int(body.amount, 1, 100, "分值");

      const placeholders = ids.map(() => "?").join(",");
      const rows = (await env.DB.prepare(
        `SELECT id, balance FROM students WHERE class_id = ? AND id IN (${placeholders})`
      ).bind(classId, ...ids).all()).results;
      if (!rows.length) notFound("未找到可操作的学生");

      const { ym, ymd } = bjParts();
      const note = reason || (kind === "sub" ? (ruleName || "扣分") : (ruleName || "加分"));
      const stmts = [];
      let affected = 0;
      for (const row of rows) {
        const before = row.balance;
        const delta = kind === "sub" ? -Math.min(amount, Math.max(0, before)) : amount;
        if (delta === 0 && kind === "sub") continue; // 余额已为 0，扣不动
        const after = before + delta;
        stmts.push(env.DB.prepare(
          `UPDATE students SET balance = ?, total_in = total_in + ?, total_out = total_out + ? WHERE id = ?`
        ).bind(after, delta > 0 ? delta : 0, delta < 0 ? -delta : 0, row.id));
        stmts.push(env.DB.prepare(
          `INSERT INTO transactions (class_id, student_id, operator_id, operator_name, rule_id, rule_name, amount, kind, category, reason, balance_after, ym, ymd)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(classId, row.id, sess.id, sess.name, ruleId, ruleName, Math.abs(delta), kind === "sub" ? "out" : "in", category, note, after, ym, ymd));
        affected++;
      }
      if (!stmts.length) bad("这些学生余额已为 0，无法继续扣分");
      // 所有校验通过后才占用幂等键；写入失败则释放，避免把一次失败请求永久挡住
      if (requestId) {
        const claimed = await env.DB.prepare("INSERT OR IGNORE INTO idempotency (key) VALUES (?)").bind("tx:" + requestId).run();
        if (claimed && claimed.meta && claimed.meta.changes === 0) {
          return ok({ affected: 0, duplicate: true, amount, kind }, "该笔提交已记录，未重复记账");
        }
      }
      try {
        for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
      } catch (e) {
        if (requestId) await env.DB.prepare("DELETE FROM idempotency WHERE key = ?").bind("tx:" + requestId).run();
        throw e;
      }
      await audit(env, sess, kind === "sub" ? "points.deduct" : "points.award", "class:" + cls.id,
        `${note} × ${affected} 人（每人 ${amount}）`, ip);
      return ok({ affected, amount, kind }, `已为 ${affected} 名学生${kind === "sub" ? "扣" : "加"} ${amount} 德育币`);
    }

    if (path === "transactions" && method === "GET") {
      const page = Math.max(1, Number(q.get("page")) || 1);
      const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(q.get("page_size")) || 30));
      const studentId = q.get("student_id") ? int(q.get("student_id"), 1, 1e9, "学生 ID") : null;
      const classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      const kind = q.get("kind");
      let scopeClass = classId;

      if (sess.role === "student") {
        if (studentId && studentId !== sess.id) forbidden("只能查看自己的流水");
        if (classId && classId !== sess.classId) forbidden("只能查看本班数据");
        scopeClass = sess.classId;
      } else if (classId) {
        await classAccess(env, sess, classId);
      } else if (studentId) {
        const st = await getStudent(env, studentId);
        await classAccess(env, sess, st.class_id);
        scopeClass = st.class_id;
      }

      const conds = [];
      const args = [];
      if (studentId) { conds.push("t.student_id = ?"); args.push(studentId); }
      if (scopeClass) { conds.push("t.class_id = ?"); args.push(scopeClass); }
      if (kind === "in" || kind === "out") { conds.push("t.kind = ?"); args.push(kind); }
      if (q.get("ym")) { conds.push("t.ym = ?"); args.push(validMonth(q.get("ym"))); }
      if (q.get("category")) { conds.push("t.category = ?"); args.push(text(q.get("category"), 10)); }
      if (!conds.length) bad("请指定班级或学生");

      const where = "WHERE " + conds.join(" AND ");
      const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM transactions t ${where}`).bind(...args).first();
      const rows = await env.DB.prepare(
        `SELECT t.*, s.name AS student_name, s.student_no
         FROM transactions t LEFT JOIN students s ON s.id = t.student_id
         ${where} ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`
      ).bind(...args, size, (page - 1) * size).all();
      return ok({ items: rows.results, total: total.n, page, page_size: size });
    }

    if (seg[0] === "transactions" && seg[1] && method === "DELETE") {
      requireTeacher(sess);
      const id = int(seg[1], 1, 1e9, "流水 ID");
      const tx = await env.DB.prepare("SELECT * FROM transactions WHERE id = ?").bind(id).first();
      if (!tx) notFound("记录不存在");
      await assertClassOwner(env, sess, tx.class_id);
      const delta = tx.kind === "in" ? -tx.amount : tx.amount;
      await env.DB.batch([
        env.DB.prepare("UPDATE students SET balance = MAX(0, balance + ?), total_in = MAX(0, total_in - ?), total_out = MAX(0, total_out - ?) WHERE id = ?")
          .bind(delta, tx.kind === "in" ? tx.amount : 0, tx.kind === "out" ? tx.amount : 0, tx.student_id),
        env.DB.prepare("DELETE FROM transactions WHERE id = ?").bind(id),
      ]);
      await audit(env, sess, "points.revert", "tx:" + id, `${tx.rule_name || tx.category} ${tx.amount}`, ip);
      return ok({}, "该笔记录已撤销，相应德育币已回滚");
    }

    if (path === "transactions/export" && method === "GET") {
      requireTeacher(sess);
      const classId = int(q.get("class_id"), 1, 1e9, "班级 ID");
      const cls = await classAccess(env, sess, classId);
      const ym = q.get("ym") ? validMonth(q.get("ym")) : null;
      const rows = (await env.DB.prepare(
        `SELECT t.*, s.name AS student_name, s.student_no FROM transactions t
         LEFT JOIN students s ON s.id = t.student_id
         WHERE t.class_id = ?${ym ? " AND t.ym = ?" : ""} ORDER BY t.created_at DESC`
      ).bind(classId, ...(ym ? [ym] : [])).all()).results;
      const head = ["时间", "学号", "姓名", "类型", "事由", "分类", "变动", "变动后余额", "操作人"];
      const lines = [head.join(",")];
      for (const r of rows) {
        const d = new Date(r.created_at * 1000 + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 16);
        lines.push([
          d, r.student_no, r.student_name, r.kind === "in" ? "存入" : "支出",
          r.reason, r.category, (r.kind === "in" ? "+" : "-") + r.amount, r.balance_after, r.operator_name,
        ].map(csvCell).join(","));
      }
      const filename = `${cls.name}-德育流水-${ym || "全部"}.csv`;
      return new Response("\uFEFF" + lines.join("\r\n"), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        },
      });
    }

    /* ===================== 商城商品 ===================== */
    if (path === "items" && method === "GET") {
      let classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      if (sess.role === "student") {
        if (classId && classId !== sess.classId) forbidden("只能查看本班商城");
        classId = sess.classId;
      } else if (classId) {
        await classAccess(env, sess, classId);
      } else bad("请指定班级");
      const rows = await env.DB.prepare(
        "SELECT * FROM items WHERE class_id = ? AND enabled = 1 ORDER BY cost, id"
      ).bind(classId).all();
      return ok(rows.results);
    }

    if (path === "items" && method === "POST") {
      requireTeacher(sess);
      const body = await readJson(request);
      const classId = int(body.class_id, 1, 1e9, "班级 ID");
      await assertClassOwner(env, sess, classId);
      const name = text(body.name, 30, "商品名称");
      const cost = int(body.cost, 1, 9999, "所需德育币");
      const stock = body.stock === undefined || body.stock === "" ? -1 : int(body.stock, -1, 9999, "库存");
      const icon = text(body.icon, 4) || "🎁";
      const description = text(body.description, 80);
      const res = await env.DB.prepare(
        "INSERT INTO items (class_id, name, cost, stock, icon, description) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(classId, name, cost, stock, icon, description).run();
      return ok({ id: res.meta.last_row_id }, "商品已上架");
    }

    if (seg[0] === "items" && seg[1]) {
      const iid = int(seg[1], 1, 1e9, "商品 ID");
      const item = await env.DB.prepare("SELECT * FROM items WHERE id = ?").bind(iid).first();
      if (!item) notFound("商品不存在");
      await assertClassOwner(env, sess, item.class_id);

      if (method === "PATCH") {
        const body = await readJson(request);
        const name = text(body.name, 30) || item.name;
        const cost = body.cost === undefined ? item.cost : int(body.cost, 1, 9999, "所需德育币");
        const stock = body.stock === undefined ? item.stock : int(body.stock, -1, 9999, "库存");
        const icon = text(body.icon, 4) || item.icon;
        const description = body.description === undefined ? item.description : text(body.description, 80);
        const enabled = body.enabled === undefined ? item.enabled : (body.enabled ? 1 : 0);
        await env.DB.prepare(
          "UPDATE items SET name = ?, cost = ?, stock = ?, icon = ?, description = ?, enabled = ? WHERE id = ?"
        ).bind(name, cost, stock, icon, description, enabled, iid).run();
        return ok({}, "商品已更新");
      }
      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM items WHERE id = ?").bind(iid).run();
        return ok({}, "商品已下架");
      }
    }

    /* ===================== 兑换 ===================== */
    if (path === "redemptions" && method === "POST") {
      if (sess.role !== "student") bad("请用学生账号兑换");
      requirePasswordChanged(sess);
      const body = await readJson(request);
      const itemId = int(body.item_id, 1, 1e9, "商品 ID");
      const item = await env.DB.prepare("SELECT * FROM items WHERE id = ? AND enabled = 1").bind(itemId).first();
      if (!item) notFound("商品已下架");
      if (item.class_id !== sess.classId) forbidden("只能兑换本班商品");
      if (item.stock !== -1 && item.stock <= 0) bad("该商品已兑完");
      const st = await getStudent(env, sess.id);
      if (st.balance < item.cost) bad(`德育币不足，还需 ${item.cost - st.balance} 枚`);
      const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
      if (requestId) {
        if (!/^[A-Za-z0-9._:-]{8,80}$/.test(requestId)) bad("请求标识格式不正确");
        const claimed = await env.DB.prepare("INSERT OR IGNORE INTO idempotency (key) VALUES (?)").bind("redeem:" + requestId).run();
        if (claimed && claimed.meta && claimed.meta.changes === 0) {
          return ok({ duplicate: true }, "该申请已提交，请勿重复点击");
        }
      }
      // 把「待审批 ≤ 3」放进同一条 SQL 的 WHERE，避免并发时一起越过检查
      const res = await env.DB.prepare(
        `INSERT INTO redemptions (class_id, student_id, item_id, item_name, cost)
         SELECT ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM redemptions WHERE student_id = ? AND status = 'pending') < 3`
      ).bind(sess.classId, sess.id, item.id, item.name, item.cost, sess.id).run();
      if (res && res.meta && res.meta.changes === 0) {
        if (requestId) await env.DB.prepare("DELETE FROM idempotency WHERE key = ?").bind("redeem:" + requestId).run();
        bad("你还有 3 个兑换申请待审批，请等待老师处理");
      }
      return ok({ id: res.meta.last_row_id }, "兑换申请已提交，等待老师审批");
    }

    if (path === "redemptions" && method === "GET") {
      if (sess.role === "student") {
        const rows = await env.DB.prepare(
          "SELECT * FROM redemptions WHERE student_id = ? ORDER BY created_at DESC LIMIT 50"
        ).bind(sess.id).all();
        return ok(rows.results);
      }
      const classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      if (!classId) bad("请指定班级");
      await classAccess(env, sess, classId);
      const status = q.get("status");
      const conds = ["r.class_id = ?"];
      const args = [classId];
      if (status === "pending" || status === "approved" || status === "rejected") {
        conds.push("r.status = ?"); args.push(status);
      }
      const rows = await env.DB.prepare(
        `SELECT r.*, s.name AS student_name, s.student_no FROM redemptions r
         LEFT JOIN students s ON s.id = r.student_id
         WHERE ${conds.join(" AND ")} ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 200`
      ).bind(...args).all();
      return ok(rows.results);
    }

    if (seg[0] === "redemptions" && seg[1] && seg[2] === "review" && method === "POST") {
      requireTeacher(sess);
      const rid = int(seg[1], 1, 1e9, "申请 ID");
      const row = await env.DB.prepare("SELECT * FROM redemptions WHERE id = ?").bind(rid).first();
      if (!row) notFound("申请不存在");
      await assertClassOwner(env, sess, row.class_id);
      if (row.status !== "pending") bad("该申请已处理");
      const body = await readJson(request);
      const action = body.action === "reject" ? "reject" : "approve";
      const note = text(body.note, 80);

      if (action === "reject") {
        await env.DB.prepare(
          "UPDATE redemptions SET status = 'rejected', note = ?, reviewer_id = ?, reviewer_name = ?, reviewed_at = unixepoch() WHERE id = ?"
        ).bind(note, sess.id, sess.name, rid).run();
        return ok({}, "已驳回该申请");
      }

      const st = await getStudent(env, row.student_id);
      if (st.balance < row.cost) bad(`该学生当前余额 ${st.balance} 枚，不足以兑换（需要 ${row.cost} 枚）`);
      const item = row.item_id ? await env.DB.prepare("SELECT * FROM items WHERE id = ?").bind(row.item_id).first() : null;
      if (item && item.stock !== -1 && item.stock <= 0) bad("商品已兑完，请先补充库存或驳回");
      const after = st.balance - row.cost;
      const { ym, ymd } = bjParts();
      // 先用条件 UPDATE 原子「占位」：并发的第二个请求 changes=0，不会重复扣币/扣库存
      const claim = await env.DB.prepare(
        "UPDATE redemptions SET status = 'approved', note = ?, reviewer_id = ?, reviewer_name = ?, reviewed_at = unixepoch() WHERE id = ? AND status = 'pending'"
      ).bind(note, sess.id, sess.name, rid).run();
      if (claim && claim.meta && claim.meta.changes === 0) bad("该申请已处理");
      const stmts = [
        env.DB.prepare("UPDATE students SET balance = ?, total_out = total_out + ? WHERE id = ?")
          .bind(after, row.cost, st.id),
        env.DB.prepare(
          `INSERT INTO transactions (class_id, student_id, operator_id, operator_name, rule_id, rule_name, amount, kind, category, reason, balance_after, ym, ymd)
           VALUES (?, ?, ?, ?, NULL, ?, ?, 'out', '兑换', ?, ?, ?, ?)`
        ).bind(row.class_id, st.id, sess.id, sess.name, row.item_name, row.cost, `兑换「${row.item_name}」`, after, ym, ymd),
      ];
      if (item && item.stock !== -1) {
        stmts.push(env.DB.prepare("UPDATE items SET stock = MAX(0, stock - 1) WHERE id = ?").bind(item.id));
      }
      try {
        await env.DB.batch(stmts);
      } catch (e) {
        // 扣币失败要把申请退回待审批，避免出现「已通过但没扣币」
        await env.DB.prepare(
          "UPDATE redemptions SET status = 'pending', note = '', reviewer_id = NULL, reviewer_name = NULL, reviewed_at = NULL WHERE id = ?"
        ).bind(rid).run();
        throw e;
      }
      await audit(env, sess, "redeem.approve", "redemption:" + rid, `${st.name} 兑换 ${row.item_name} -${row.cost}`, ip);
      return ok({ balance: after }, "已通过兑换申请");
    }

    /* ===================== 统计 / 排行 ===================== */
    if (path === "stats" && method === "GET") {
      const classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      if (sess.role === "student") forbidden("学生账号请使用个人接口");
      if (!classId) {
        requireAdmin(sess);
        return ok(await schoolStats(env));
      }
      const cls = await classAccess(env, sess, classId);
      return ok(await classStats(env, cls));
    }

    if (path === "school/overview" && method === "GET") {
      requireAdmin(sess);
      return ok(await schoolStats(env));
    }

    if (path === "leaderboard" && method === "GET") {
      let classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      const scope = q.get("scope") === "school" ? "school" : "class";
      const ym = q.get("ym") && q.get("ym") !== "all" ? validMonth(q.get("ym")) : null;

      if (sess.role === "student") {
        classId = sess.classId;
      } else if (scope === "school") {
        requireAdmin(sess);
      } else if (classId) {
        await classAccess(env, sess, classId);
      } else bad("请指定班级");

      if (scope === "school") {
        const col = ym ? "m.total" : "s.balance";
        const join = ym
          ? `LEFT JOIN (SELECT student_id, SUM(CASE WHEN kind='in' THEN amount ELSE -amount END) AS total
                        FROM transactions WHERE ym = ? GROUP BY student_id) m ON m.student_id = s.id`
          : "";
        const rows = await env.DB.prepare(
          `SELECT s.id, s.name, s.student_no, s.class_id, c.name AS class_name,
                  ${ym ? "COALESCE(m.total, 0)" : "s.balance"} AS score
           FROM students s JOIN classes c ON c.id = s.class_id ${join}
           ${ym ? "WHERE m.total > 0" : ""}
           ORDER BY score DESC, s.id LIMIT 30`
        ).bind(...(ym ? [ym] : [])).all();
        return ok({ scope: "school", ym, items: rows.results });
      }

      const rows = ym
        ? (await env.DB.prepare(
            `SELECT s.id, s.name, s.student_no, SUM(CASE WHEN t.kind = 'in' THEN t.amount ELSE -t.amount END) AS score
             FROM students s JOIN transactions t ON t.student_id = s.id AND t.ym = ?
             WHERE s.class_id = ? GROUP BY s.id ORDER BY score DESC, s.id LIMIT 50`
          ).bind(ym, classId).all()).results
        : (await env.DB.prepare(
            `SELECT id, name, student_no, balance AS score FROM students WHERE class_id = ? ORDER BY balance DESC, id LIMIT 50`
          ).bind(classId).all()).results;
      return ok({ scope: "class", class_id: classId, ym, items: rows });
    }

    if (path === "report" && method === "GET") {
      const month = q.get("month") ? validMonth(q.get("month")) : bjParts().ym;
      const studentId = q.get("student_id") ? int(q.get("student_id"), 1, 1e9, "学生 ID") : null;
      if (sess.role === "student") {
        if (studentId && studentId !== sess.id) forbidden("只能查看自己的报告");
        return ok(await studentReport(env, sess.id, month));
      }
      if (studentId) {
        const st = await getStudent(env, studentId);
        await classAccess(env, sess, st.class_id);
        return ok(await studentReport(env, studentId, month));
      }
      const classId = q.get("class_id") ? int(q.get("class_id"), 1, 1e9, "班级 ID") : null;
      if (!classId) bad("请指定学生或班级");
      const cls = await classAccess(env, sess, classId);
      return ok(await classReport(env, cls, month));
    }

    /* ===================== 年级主任 ===================== */
    if (path === "grade/overview" && method === "GET") {
      requireTeacher(sess);
      if (!sess.gradeScope) forbidden("当前账号未被指定为年级主任");
      return ok(await gradeStats(env, sess.gradeScope));
    }

    /* ===================== 管理员 ===================== */
    if (path === "admin/users" && method === "GET") {
      requireAdmin(sess);
      const rows = (await env.DB.prepare(
        `SELECT u.id, u.username, u.name, u.school, u.created_at, u.grade_scope, u.teacher_kind,
           CASE WHEN u.role = 'admin' OR u.username = ? THEN 'admin' ELSE 'teacher' END AS role,
           (SELECT COUNT(*) FROM classes c WHERE c.owner_id = u.id) AS class_count,
           (SELECT COUNT(*) FROM students s WHERE s.class_id IN (SELECT id FROM classes c WHERE c.owner_id = u.id)) AS student_count,
           (SELECT COUNT(*) FROM class_teachers ct WHERE ct.user_id = u.id) AS shared_count,
           (SELECT GROUP_CONCAT(c.name) FROM class_teachers ct JOIN classes c ON c.id = ct.class_id WHERE ct.user_id = u.id) AS shared_classes,
           (SELECT GROUP_CONCAT(ct.class_id) FROM class_teachers ct WHERE ct.user_id = u.id) AS shared_ids
         FROM users u ORDER BY u.id`
      ).bind(env.ADMIN_USERNAME || "\u0000").all()).results;
      return ok(rows);
    }

    if (seg[0] === "admin" && seg[1] === "users" && seg[2] && seg[3] === "role" && method === "POST") {
      requireAdmin(sess);
      const uid = int(seg[2], 1, 1e9, "用户 ID");
      const body = await readJson(request);
      const role = body.role === "admin" ? "admin" : "teacher";
      if (uid === sess.id && role !== "admin") bad("不能取消自己的管理员权限");
      const admins = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
      const target = await env.DB.prepare("SELECT role FROM users WHERE id = ?").bind(uid).first();
      if (!target) notFound("用户不存在");
      if (target.role === "admin" && role !== "admin" && admins.n <= 1) bad("系统至少保留一位管理员");
      await env.DB.prepare("UPDATE users SET role = ? WHERE id = ?").bind(role, uid).run();
      await audit(env, sess, "admin.role", "user:" + uid, role, ip);
      return ok({}, role === "admin" ? "已设为学校管理员" : "已取消管理员权限");
    }

    // 设置 / 取消年级主任：grade 为空表示取消，非空时必须已存在该年级的班级
    if (seg[0] === "admin" && seg[1] === "users" && seg[2] && seg[3] === "grade" && method === "POST") {
      requireAdmin(sess);
      const uid = int(seg[2], 1, 1e9, "用户 ID");
      const body = await readJson(request);
      const grade = normGrade(text(body.grade, 20));
      const target = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?").bind(uid).first();
      if (!target) notFound("用户不存在");
      if (target.role === "admin") bad("学校管理员已可查看全校班级，无需再设为年级主任");
      if (grade) {
        const gs = (await env.DB.prepare("SELECT DISTINCT grade FROM classes").all()).results;
        if (!gs.some((g) => gradeMatch(g.grade, grade))) bad("该年级下还没有班级，请先创建班级并填写年级");
      }
      await env.DB.prepare("UPDATE users SET grade_scope = ? WHERE id = ?").bind(grade || null, uid).run();
      await audit(env, sess, "admin.grade", "user:" + uid, grade ? `设为 ${grade} 年级主任` : "取消年级主任", ip);
      return ok({}, grade ? `已设为 ${grade} 年级主任` : "已取消年级主任");
    }

    /* ===================== 任课教师身份与班级分配（管理员） ===================== */
    if (seg[0] === "admin" && seg[1] === "users" && seg[2] && seg[3] === "kind" && method === "POST") {
      requireAdmin(sess);
      const uid = int(seg[2], 1, 1e9, "用户 ID");
      const body = await readJson(request);
      const kind = body.teacher_kind === "subject" ? "subject" : "homeroom";
      const target = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?").bind(uid).first();
      if (!target) notFound("用户不存在");
      if (target.role === "admin") bad("学校管理员无需设置任课教师身份");
      await env.DB.prepare("UPDATE users SET teacher_kind = ? WHERE id = ?").bind(kind, uid).run();
      // 改回班主任时清掉共同管理授权，避免残留其它班级权限
      if (kind === "homeroom") await env.DB.prepare("DELETE FROM class_teachers WHERE user_id = ?").bind(uid).run();
      await audit(env, sess, "admin.teacher.kind", "user:" + uid,
        kind === "subject" ? "设为任课教师" : "设为班主任（清空共同管理班级）", ip);
      return ok({}, kind === "subject" ? "已设为任课教师，现在可以分配班级" : "已设为班主任，共同管理班级已清空");
    }

    // 一次性设置该任课教师共同管理的班级（全量替换，最多 MAX_SHARED_CLASSES 个）
    if (seg[0] === "admin" && seg[1] === "users" && seg[2] && seg[3] === "classes" && method === "POST") {
      requireAdmin(sess);
      const uid = int(seg[2], 1, 1e9, "用户 ID");
      const body = await readJson(request);
      const target = await env.DB.prepare("SELECT id, name, role, teacher_kind FROM users WHERE id = ?").bind(uid).first();
      if (!target) notFound("用户不存在");
      if (target.role === "admin") bad("学校管理员已可查看全校班级，无需分配");
      if (target.teacher_kind !== "subject") bad("请先把该账号身份改为任课教师");
      const ids = Array.isArray(body.class_ids)
        ? [...new Set(body.class_ids.map(Number))].filter((v) => Number.isInteger(v) && v > 0) : [];
      if (ids.length > MAX_SHARED_CLASSES) bad(`每位任课教师最多共同管理 ${MAX_SHARED_CLASSES} 个班级`);
      if (ids.length) {
        const ph = ids.map(() => "?").join(",");
        const found = (await env.DB.prepare(`SELECT id FROM classes WHERE id IN (${ph})`).bind(...ids).all()).results;
        if (found.length !== ids.length) bad("部分班级不存在，请刷新后重试");
      }
      await env.DB.prepare("DELETE FROM class_teachers WHERE user_id = ?").bind(uid).run();
      for (const cid of ids) {
        await env.DB.prepare("INSERT INTO class_teachers (class_id, user_id) VALUES (?, ?)").bind(cid, uid).run();
      }
      await audit(env, sess, "admin.teacher.classes", "user:" + uid, `分配 ${ids.length} 个共同管理班级`, ip);
      return ok({ class_ids: ids }, `已为 ${target.name} 分配 ${ids.length} 个班级`);
    }

    if (path === "admin/audit" && method === "GET") {
      requireAdmin(sess);
      const limit = Math.min(200, Math.max(1, Number(q.get("limit")) || 50));
      const rows = await env.DB.prepare(
        "SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT ?"
      ).bind(limit).all();
      return ok(rows.results);
    }

    if (path === "admin/reset-stats" && method === "POST") {
      requireAdmin(sess);
      const body = await readJson(request);
      if (body.confirm !== "RESET") bad("请输入 RESET 确认重置");
      await env.DB.batch([
        env.DB.prepare("UPDATE students SET balance = 0, total_in = 0, total_out = 0"),
        env.DB.prepare("DELETE FROM transactions"),
        env.DB.prepare("DELETE FROM redemptions"),
      ]);
      await audit(env, sess, "admin.reset", "all", "清空全校积分与流水", ip);
      return ok({}, "已清空全校积分与流水");
    }

    return fail("NOT_FOUND", "接口不存在：" + path, 404);
  } catch (e) {
    if (e instanceof ApiError) return fail(e.code, e.message, e.status, e.details);
    console.error("api error", path, e && e.stack);
    return fail("SERVER_ERROR", "服务器暂时无法处理该请求，请稍后再试", 500);
  }
}

/* ===================================================================
   统计实现
   =================================================================== */
async function classStats(env, cls) {
  const { ym, ymd } = bjParts();
  const base = await env.DB.prepare(
    `SELECT COUNT(*) AS students, COALESCE(SUM(balance), 0) AS total_balance,
            COALESCE(SUM(total_in), 0) AS total_in, COALESCE(SUM(total_out), 0) AS total_out
     FROM students WHERE class_id = ?`
  ).bind(cls.id).first();
  const today = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END), 0) AS in_sum,
            COALESCE(SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END), 0) AS out_sum, COUNT(*) AS cnt
     FROM transactions WHERE class_id = ? AND ymd = ?`
  ).bind(cls.id, ymd).first();
  const month = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END), 0) AS in_sum,
            COALESCE(SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END), 0) AS out_sum, COUNT(*) AS cnt
     FROM transactions WHERE class_id = ? AND ym = ?`
  ).bind(cls.id, ym).first();
  const pending = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM redemptions WHERE class_id = ? AND status = 'pending'"
  ).bind(cls.id).first();
  const top = (await env.DB.prepare(
    "SELECT id, name, student_no, balance FROM students WHERE class_id = ? ORDER BY balance DESC, id LIMIT 6"
  ).bind(cls.id).all()).results;
  const recent = (await env.DB.prepare(
    `SELECT t.*, s.name AS student_name FROM transactions t
     LEFT JOIN students s ON s.id = t.student_id
     WHERE t.class_id = ? ORDER BY t.created_at DESC, t.id DESC LIMIT 8`
  ).bind(cls.id).all()).results;
  const cats = (await env.DB.prepare(
    `SELECT category, SUM(amount) AS total, COUNT(*) AS cnt FROM transactions
     WHERE class_id = ? AND ym = ? AND kind = 'in' GROUP BY category ORDER BY total DESC`
  ).bind(cls.id, ym).all()).results;
  const days = (await env.DB.prepare(
    `SELECT ymd, SUM(CASE WHEN kind = 'in' THEN amount ELSE -amount END) AS net, COUNT(*) AS cnt
     FROM transactions WHERE class_id = ? AND created_at >= unixepoch() - 13 * 86400
     GROUP BY ymd ORDER BY ymd`
  ).bind(cls.id).all()).results;
  return {
    class: { id: cls.id, name: cls.name, grade: cls.grade, code: cls.code },
    students: base.students, total_balance: base.total_balance, total_in: base.total_in, total_out: base.total_out,
    today_in: today.in_sum, today_out: today.out_sum, today_count: today.cnt,
    month_in: month.in_sum, month_out: month.out_sum, month_count: month.cnt,
    pending: pending.n, top, recent, categories: cats, daily: days, ym,
  };
}

// 年级主任视角的本年级统计；与 canManageClass 用同一套年级归一化规则
async function gradeStats(env, grade) {
  const { ym } = bjParts();
  const all = (await env.DB.prepare(
    `SELECT c.id, c.name, c.grade, u.name AS owner_name,
       (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS students,
       (SELECT COALESCE(SUM(s.balance), 0) FROM students s WHERE s.class_id = c.id) AS total_balance,
       (SELECT COUNT(*) FROM transactions t WHERE t.class_id = c.id AND t.ym = ?) AS month_count,
       (SELECT COUNT(*) FROM redemptions r WHERE r.class_id = c.id AND r.status = 'pending') AS pending
     FROM classes c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.id`
  ).bind(ym).all()).results;
  const list = all.filter((c) => gradeMatch(c.grade, grade));
  const sum = (k) => list.reduce((s, c) => s + Number(c[k] || 0), 0);
  return {
    grade, ym, classes: list.length, students: sum("students"),
    total_balance: sum("total_balance"), month_count: sum("month_count"),
    pending: sum("pending"), class_list: list,
  };
}

async function schoolStats(env) {
  const { ym, ymd } = bjParts();
  const totals = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM users) AS users,
            (SELECT COUNT(*) FROM classes) AS classes,
            (SELECT COUNT(*) FROM students) AS students,
            (SELECT COALESCE(SUM(balance), 0) FROM students) AS total_balance`
  ).first();
  const today = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END), 0) AS in_sum
     FROM transactions WHERE ymd = ?`
  ).bind(ymd).first();
  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM redemptions WHERE status = 'pending'").first();
  const classes = (await env.DB.prepare(
    `SELECT c.id, c.name, c.grade, u.name AS owner_name,
       (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS students,
       (SELECT COALESCE(SUM(s.balance), 0) FROM students s WHERE s.class_id = c.id) AS total_balance,
       (SELECT COUNT(*) FROM transactions t WHERE t.class_id = c.id AND t.ym = ?) AS month_count
     FROM classes c LEFT JOIN users u ON u.id = c.owner_id
     ORDER BY total_balance DESC LIMIT 60`
  ).bind(ym).all()).results;
  return {
    users: totals.users, classes: totals.classes, students: totals.students,
    total_balance: totals.total_balance, today_count: today.cnt, today_in: today.in_sum,
    pending: pending.n, class_list: classes, ym,
  };
}

async function studentReport(env, studentId, month) {
  const st = await getStudent(env, studentId);
  const sum = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END), 0) AS in_sum,
            COALESCE(SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END), 0) AS out_sum,
            COUNT(*) AS cnt
     FROM transactions WHERE student_id = ? AND ym = ?`
  ).bind(studentId, month).first();
  const cats = (await env.DB.prepare(
    `SELECT category, SUM(amount) AS total, COUNT(*) AS cnt FROM transactions
     WHERE student_id = ? AND ym = ? AND kind = 'in' GROUP BY category ORDER BY total DESC`
  ).bind(studentId, month).all()).results;
  const rules = (await env.DB.prepare(
    `SELECT rule_name, category, SUM(amount) AS total, COUNT(*) AS cnt FROM transactions
     WHERE student_id = ? AND ym = ? AND kind = 'in' GROUP BY rule_name ORDER BY total DESC LIMIT 6`
  ).bind(studentId, month).all()).results;
  const rank = await env.DB.prepare(
    `SELECT COUNT(*) + 1 AS r FROM students s2
     WHERE s2.class_id = ? AND (
       SELECT COALESCE(SUM(CASE WHEN t.kind = 'in' THEN t.amount ELSE -t.amount END), 0)
       FROM transactions t WHERE t.student_id = s2.id AND t.ym = ?)
     > (SELECT COALESCE(SUM(CASE WHEN t.kind = 'in' THEN t.amount ELSE -t.amount END), 0)
        FROM transactions t WHERE t.student_id = ? AND t.ym = ?)`
  ).bind(st.class_id, month, studentId, month).first();
  const peers = await env.DB.prepare("SELECT COUNT(*) AS n FROM students WHERE class_id = ?").bind(st.class_id).first();
  const list = (await env.DB.prepare(
    `SELECT t.*, t.reason FROM transactions t WHERE t.student_id = ? AND t.ym = ? ORDER BY t.created_at DESC LIMIT 100`
  ).bind(studentId, month).all()).results;
  return {
    student: studentOut(st), class_name: st.class_name, month,
    month_in: sum.in_sum, month_out: sum.out_sum, month_count: sum.cnt,
    categories: cats, top_rules: rules, rank: rank ? rank.r : peers.n, peers: peers.n, items: list,
  };
}

async function classReport(env, cls, month) {
  const sum = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END), 0) AS in_sum,
            COALESCE(SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END), 0) AS out_sum,
            COUNT(*) AS cnt
     FROM transactions WHERE class_id = ? AND ym = ?`
  ).bind(cls.id, month).first();
  const cats = (await env.DB.prepare(
    `SELECT category, SUM(amount) AS total, COUNT(*) AS cnt FROM transactions
     WHERE class_id = ? AND ym = ? AND kind = 'in' GROUP BY category ORDER BY total DESC`
  ).bind(cls.id, month).all()).results;
  const students = (await env.DB.prepare(
    `SELECT s.id, s.name, s.student_no,
       COALESCE(SUM(CASE WHEN t.kind = 'in' THEN t.amount ELSE 0 END), 0) AS in_sum,
       COALESCE(SUM(CASE WHEN t.kind = 'out' THEN t.amount ELSE 0 END), 0) AS out_sum,
       COALESCE(SUM(CASE WHEN t.kind = 'in' THEN t.amount ELSE -t.amount END), 0) AS net,
       COUNT(t.id) AS cnt
     FROM students s LEFT JOIN transactions t ON t.student_id = s.id AND t.ym = ?
     WHERE s.class_id = ? GROUP BY s.id ORDER BY net DESC, s.id`
  ).bind(month, cls.id).all()).results;
  const days = (await env.DB.prepare(
    `SELECT ymd, SUM(CASE WHEN kind = 'in' THEN amount ELSE -amount END) AS net, COUNT(*) AS cnt
     FROM transactions WHERE class_id = ? AND ym = ? GROUP BY ymd ORDER BY ymd`
  ).bind(cls.id, month).all()).results;
  return {
    class: { id: cls.id, name: cls.name, grade: cls.grade },
    month, month_in: sum.in_sum, month_out: sum.out_sum, month_count: sum.cnt,
    categories: cats, students, daily: days,
    active_students: students.filter((s) => s.cnt > 0).length,
  };
}
