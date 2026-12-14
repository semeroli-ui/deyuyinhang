-- ============================================================
-- 德育银行 · 数据库结构（Cloudflare D1 / SQLite）
-- 执行方式：Cloudflare 控制台 → D1 → 你的库 → Console → 粘贴执行
-- 全部使用块注释，避免 D1 控制台压行后行注释吞掉语句
-- ============================================================

/* ---------- 1. 教师 / 管理员账号 ---------- */
CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  pass_hash   TEXT NOT NULL,
  salt        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'teacher',   /* teacher | admin */
  grade_scope TEXT,                             /* 非空 = 该年级的年级主任，可管理本年级所有班级 */
  school      TEXT,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

/* ---------- 2. 登录会话 ---------- */
CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,       /* 存 SHA-256(token)，不存明文 */
  user_id     INTEGER NOT NULL,
  role        TEXT NOT NULL,          /* teacher | student */
  student_id  INTEGER,
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);

/* ---------- 3. 班级 ---------- */
CREATE TABLE IF NOT EXISTS classes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id    INTEGER NOT NULL,
  name        TEXT NOT NULL,
  grade       TEXT,
  school      TEXT,
  code        TEXT NOT NULL UNIQUE,   /* 班级口令，学生登录用 */
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_classes_owner ON classes(owner_id);

/* ---------- 4. 学生 ---------- */
CREATE TABLE IF NOT EXISTS students (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id    INTEGER NOT NULL,
  student_no  TEXT NOT NULL,          /* 学号，班内唯一 */
  name        TEXT NOT NULL,
  pass_hash   TEXT NOT NULL,
  salt        TEXT NOT NULL,
  balance     INTEGER NOT NULL DEFAULT 0,
  total_in    INTEGER NOT NULL DEFAULT 0,
  total_out   INTEGER NOT NULL DEFAULT 0,
  must_change INTEGER NOT NULL DEFAULT 0,  /* 1 = 使用初始密码，必须先改密 */
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (class_id, student_no)
);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);

/* ---------- 5. 德育规则库（class_id 为 NULL 表示全校通用模板）---------- */
CREATE TABLE IF NOT EXISTS rules (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id    INTEGER,
  name        TEXT NOT NULL,
  points      INTEGER NOT NULL,       /* 正数；扣分项 kind='sub' */
  kind        TEXT NOT NULL DEFAULT 'add',   /* add | sub */
  category    TEXT NOT NULL DEFAULT '成长',
  icon        TEXT NOT NULL DEFAULT '⭐',
  sort        INTEGER NOT NULL DEFAULT 0,
  is_system   INTEGER NOT NULL DEFAULT 0,    /* 1 = 内置模板，不可删除 */
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_rules_class ON rules(class_id);

/* ---------- 6. 存取流水 ---------- */
CREATE TABLE IF NOT EXISTS transactions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id      INTEGER NOT NULL,
  student_id    INTEGER NOT NULL,
  operator_id   INTEGER,
  operator_name TEXT,
  rule_id       INTEGER,
  rule_name     TEXT,
  amount        INTEGER NOT NULL,     /* 恒为正数 */
  kind          TEXT NOT NULL,        /* in = 存入(加分)  out = 支出(扣分/兑换) */
  category      TEXT,
  reason        TEXT,
  balance_after INTEGER NOT NULL,
  ym            TEXT NOT NULL,        /* 2026-12，按北京时间预计算 */
  ymd           TEXT NOT NULL,        /* 2026-12-07 */
  created_at    INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_tx_student ON transactions(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_class ON transactions(class_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_class_ym ON transactions(class_id, ym);

/* ---------- 7. 德育商城商品 ---------- */
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id    INTEGER NOT NULL,
  name        TEXT NOT NULL,
  cost        INTEGER NOT NULL,       /* 需要多少德育币 */
  stock       INTEGER NOT NULL DEFAULT -1,  /* -1 = 不限量 */
  icon        TEXT NOT NULL DEFAULT '🎁',
  description TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_items_class ON items(class_id);

/* ---------- 8. 兑换申请 ---------- */
CREATE TABLE IF NOT EXISTS redemptions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id       INTEGER NOT NULL,
  student_id     INTEGER NOT NULL,
  item_id        INTEGER,
  item_name      TEXT NOT NULL,
  cost           INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',  /* pending | approved | rejected */
  note           TEXT,
  reviewer_id    INTEGER,
  reviewer_name  TEXT,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_red_class ON redemptions(class_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_red_student ON redemptions(student_id, created_at DESC);

/* ---------- 9. 审计日志 ---------- */
CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id   INTEGER,
  actor_name TEXT,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     TEXT,
  ip         TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at DESC);

/* ---------- 10. 登录/注册限流 ---------- */
CREATE TABLE IF NOT EXISTS login_attempts (
  key          TEXT PRIMARY KEY,
  failures     INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

/* ---------- 幂等键：防止双击/重试重复加分或重复提交兑换 ---------- */
CREATE TABLE IF NOT EXISTS idempotency (
  key         TEXT PRIMARY KEY,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

/* ============================================================
   内置德育规则模板（15 条，全校可用，教师可另建本班规则）
   ============================================================ */
INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '主动帮助同学', 2, 'add', '品德', '🤝', 10, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '主动帮助同学');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '拾金不昧 / 诚实守信', 5, 'add', '品德', '💎', 11, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '拾金不昧 / 诚实守信');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '课堂表现优秀', 2, 'add', '学习', '🙋', 20, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '课堂表现优秀');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '作业认真完成', 1, 'add', '学习', '📖', 21, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '作业认真完成');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '学习成绩进步', 3, 'add', '学习', '📈', 22, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '学习成绩进步');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '值日认真负责', 2, 'add', '劳动', '🧹', 30, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '值日认真负责');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '参加志愿服务', 5, 'add', '公益', '❤️', 31, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '参加志愿服务');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '文明礼貌用语', 1, 'add', '文明', '😊', 40, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '文明礼貌用语');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '爱护公物与环境', 2, 'add', '文明', '🌱', 41, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '爱护公物与环境');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '体育比赛 / 锻炼表现', 3, 'add', '健体', '🏃', 50, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '体育比赛 / 锻炼表现');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '艺术活动参与', 2, 'add', '美育', '🎨', 51, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '艺术活动参与');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '迟到 / 早退', 1, 'sub', '纪律', '⏰', 60, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '迟到 / 早退');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '未完成作业', 2, 'sub', '学习', '📕', 61, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '未完成作业');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '课堂违纪', 2, 'sub', '纪律', '🔇', 62, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '课堂违纪');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '与同学发生冲突', 3, 'sub', '文明', '⚠️', 63, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '与同学发生冲突');
