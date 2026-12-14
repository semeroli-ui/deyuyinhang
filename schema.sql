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
  teacher_kind TEXT NOT NULL DEFAULT 'homeroom', /* homeroom=班主任 | subject=任课教师（可被分配到多个班） */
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

/* ---------- 3b. 任课教师与班级的授权关系（最多 6 个班/教师） ---------- */
CREATE TABLE IF NOT EXISTS class_teachers (
  class_id    INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (class_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_class_teachers_user ON class_teachers(user_id);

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
   内置德育规则模板（45 条，全校通用，教师可另建本班规则）
   依据《七年级十班积分制班级公约（试行班规）》整理；分值为公约基准值，
   区间分值由教师在加分台调整「本次分值」。
   与 functions/api/[[route]].js 中 CONVENTION_RULES 保持一致。
   ============================================================ */

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '课堂积极发言受表扬', 1, 'add', '学习', '🙋', 10, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '课堂积极发言受表扬');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '作业优秀被展示表扬', 1, 'add', '学习', '📖', 11, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '作业优秀被展示表扬');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '主动帮助同学·调解矛盾', 2, 'add', '品德', '🤝', 12, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '主动帮助同学·调解矛盾');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '参与活动为班级争荣誉', 3, 'add', '成长', '🏆', 13, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '参与活动为班级争荣誉');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '值日认真受表扬', 1, 'add', '劳动', '🧹', 14, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '值日认真受表扬');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '优秀宿舍', 1, 'add', '劳动', '🏠', 15, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '优秀宿舍');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '上报安全隐患/不良行为', 1, 'add', '纪律', '🔎', 16, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '上报安全隐患/不良行为');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '拾金不昧·诚实守信', 2, 'add', '品德', '💎', 17, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '拾金不昧·诚实守信');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '主动承担额外劳动', 1, 'add', '公益', '❤️', 18, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '主动承担额外劳动');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '听写默写练习全对', 2, 'add', '学习', '✍️', 19, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '听写默写练习全对');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '月考考核及格', 1, 'add', '学习', '📈', 20, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '月考考核及格');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '月考考核优秀', 3, 'add', '学习', '📈', 21, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '月考考核优秀');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '月考年级前200名', 5, 'add', '学习', '📈', 22, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '月考年级前200名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '月考年级前100名', 8, 'add', '学习', '📈', 23, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '月考年级前100名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '月考年级前30名', 10, 'add', '学习', '📈', 24, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '月考年级前30名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '统考总分及格', 5, 'add', '学习', '🏅', 25, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '统考总分及格');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '统考考核优秀', 8, 'add', '学习', '🏅', 26, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '统考考核优秀');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '统考年级前200名', 10, 'add', '学习', '🏅', 27, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '统考年级前200名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '统考年级前100名', 15, 'add', '学习', '🏅', 28, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '统考年级前100名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '统考年级前30名', 20, 'add', '学习', '🏅', 29, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '统考年级前30名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '统考年级前10名', 30, 'add', '学习', '🏅', 30, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '统考年级前10名');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '早读上课迟到', 2, 'sub', '纪律', '⏰', 110, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '早读上课迟到');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '上课讲话/传纸条/做小动作', 2, 'sub', '纪律', '🔇', 111, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '上课讲话/传纸条/做小动作');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '自习课交谈打闹扰乱秩序', 3, 'sub', '纪律', '🔇', 112, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '自习课交谈打闹扰乱秩序');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '上课睡觉·不参与学习', 2, 'sub', '纪律', '😴', 113, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '上课睡觉·不参与学习');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '作业迟交', 1, 'sub', '学习', '📕', 114, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '作业迟交');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '敷衍不完成作业', 2, 'sub', '学习', '📕', 115, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '敷衍不完成作业');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '考试作弊/传递答案', 50, 'sub', '纪律', '⚠️', 116, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '考试作弊/传递答案');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '提前收拾书本离开/喧哗', 1, 'sub', '纪律', '⏰', 117, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '提前收拾书本离开/喧哗');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '桌面抽屉脏乱', 1, 'sub', '劳动', '🧹', 118, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '桌面抽屉脏乱');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '值日不到位·卫生死角', 2, 'sub', '劳动', '🧹', 119, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '值日不到位·卫生死角');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '乱扔垃圾·随地吐痰', 2, 'sub', '文明', '🌱', 120, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '乱扔垃圾·随地吐痰');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '带电子产品/玩具入校', 10, 'sub', '纪律', '📱', 121, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '带电子产品/玩具入校');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '违规带入零食饮料', 2, 'sub', '纪律', '🍪', 122, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '违规带入零食饮料');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '乱涂乱画·踩踏桌椅', 5, 'sub', '文明', '⚠️', 123, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '乱涂乱画·踩踏桌椅');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '宿舍内务扣分', 2, 'sub', '劳动', '🏠', 124, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '宿舍内务扣分');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '课间追逐打闹·走廊推搡', 3, 'sub', '纪律', '⚠️', 125, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '课间追逐打闹·走廊推搡');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '起侮辱外号·言语欺凌', 5, 'sub', '文明', '⚠️', 126, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '起侮辱外号·言语欺凌');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '吵架打架', 10, 'sub', '文明', '⚠️', 127, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '吵架打架');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '擅自翻动拿取他人物品', 3, 'sub', '品德', '⚠️', 128, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '擅自翻动拿取他人物品');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '借物拒不归还', 2, 'sub', '品德', '⚠️', 129, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '借物拒不归还');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '餐桌浪费·喧哗被通报', 5, 'sub', '文明', '🍚', 130, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '餐桌浪费·喧哗被通报');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '仪容仪表不规范', 2, 'sub', '文明', '👔', 131, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '仪容仪表不规范');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '对师长言语失礼', 5, 'sub', '品德', '⚠️', 132, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '对师长言语失礼');

INSERT INTO rules (class_id, name, points, kind, category, icon, sort, is_system)
SELECT NULL, '传播谣言·泄露隐私', 5, 'sub', '品德', '⚠️', 133, 1
WHERE NOT EXISTS (SELECT 1 FROM rules WHERE class_id IS NULL AND name = '传播谣言·泄露隐私');
