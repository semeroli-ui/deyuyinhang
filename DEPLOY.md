# 德育银行 · 部署说明

技术栈：Cloudflare Pages（静态前端 + Pages Functions API）+ D1 数据库。
仓库：<https://github.com/semeroli-ui/deyuyinhang>
线上：<https://dyyh.us.ci>（自定义域名）
默认域名：<https://deyuyinhang.pages.dev>（与自定义域名同一套系统，可继续使用）

> 当前线上实例已经建好：Pages 项目 `deyuyinhang`、D1 数据库 `deyuyinhang`
> （ID `bd2465e4-0f70-49d4-ab04-45fc39cd047c`，已写入 `wrangler.toml`），
> 表结构与 45 条内置规则已初始化，数据库为空 —— 打开站点注册的第一个账号即学校管理员。
>
> 当前 Pages 项目已连接 GitHub 仓库：**push 到 `main` 即自动构建发布**（构建日志在 Cloudflare 面板 Deployments 里看）。
> 如果想绕过构建直接上传，也可以在本地跑 `npx wrangler pages deploy . --project-name deyuyinhang --branch main`。

## 页面结构

| 路径 | 作用 | 说明 |
| --- | --- | --- |
| `/` | 落地页 | 产品介绍 + 教师/学生登录注册入口 |
| `/app` | 应用主体 | 按角色渲染学生端 / 教师端 / 学校管理 |
| `/api/*` | 接口 | `functions/api/[[route]].js` catch-all |
| `/app.html` | 同上 | Cloudflare Pages 会把 `/app.html` 308 跳到 `/app`，两个地址都能用 |

---

## 一、创建 D1 数据库并初始化

1. Cloudflare 控制台 → **Workers & Pages** → **D1 SQL 数据库** → **Create**
   - 名称：`deyuyinhang`
2. 进入数据库 → **Console（控制台）** → 把 `schema.sql` **全文**粘贴执行
3. 回到数据库概览，复制 **Database ID**（形如 `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`）

> `schema.sql` 只用块注释（`/* */`），因为 D1 控制台有时会把多行 SQL 压成一行，
> 行注释 `--` 会吞掉后面的语句，导致 `incomplete input` 报错。
>
> 重复执行是安全的：建表用 `CREATE TABLE IF NOT EXISTS`，内置规则用
> `INSERT ... WHERE NOT EXISTS` 去重，不会产生重复数据。

验证是否初始化成功（Console 里执行）：

```sql
SELECT COUNT(*) AS rule_count FROM rules;
```

应返回 `45`（21 条加分 + 24 条扣分，依据《七年级十班积分制班级公约（试行班规）》整理，详见文末「规则库」小节）。

---

## 二、创建 Pages 项目并连接 GitHub

1. 控制台 **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. 选择仓库 `semeroli-ui/deyuyinhang`，分支 `main`
3. 构建设置：
   - Framework preset：**None**
   - Build command：留空（**推荐**）。若面板强制填了 `npm run build` 也能通过 ——
     仓库里的 `package.json` 提供了空构建脚本，只是打印一句提示，不产生任何产物。
   - Build output directory：`/`
4. 先点 **Save and Deploy** 完成首次部署

> **构建报 `ENOENT: open '/opt/buildhome/repo/package.json'` 怎么修**：
> 说明构建命令是 `npm run build` 但仓库里没有 `package.json`。本仓库已补上
> 一个只有 `echo` 的 `package.json`，重新部署即可通过；更干净的做法是把
> Build command 清空（纯静态站不需要构建）。
>
> **构建成功但页面接口 500「未配置 D1」**：说明 `wrangler.toml` 里的
> `database_id` 不是本账号下真实存在的库。执行 `npx wrangler d1 list` 核对，
> 换成真实 ID 后重新部署。

首部署后站点已经能打开，但因为还没绑定数据库，接口会返回
「服务端未配置 D1 数据库绑定」（HTTP 500），这是预期现象，下一步即可修复。

---

## 三、绑定 D1 数据库

Pages 项目 → **Settings** → **Functions** → **D1 database bindings** → **Add**：

| 项目 | 值 |
| --- | --- |
| Variable name | `DB` |
| D1 database | `deyuyinhang` |

保存后 **Deployments → 最新一次部署 → Retry deployment**（或重新 push 一次），
绑定才会生效。

验证：打开 `https://<项目名>.pages.dev/api/me`，应返回
`{"success":false,"error":{"code":"UNAUTHORIZED",...}}` —— 说明数据库已连通。

---

## 四、注册管理员

1. 打开站点首页 → 教师 → 「注册教师账号」
2. **第一个注册的账号会自动成为学校管理员**（数据库为空时）
3. 后续注册的账号都是普通教师

如果首位管理员账号丢失，可二选一恢复：

**方式 A：改数据库（推荐）**

```sql
SELECT id, username, name, role, datetime(created_at, 'unixepoch', 'localtime') AS created
FROM users ORDER BY id;
```

把目标账号提升为管理员：

```sql
UPDATE users SET role = 'admin' WHERE username = '你的用户名';
```

**方式 B：环境变量（不改库）**

Pages 项目 → **Settings** → **Variables and Secrets** → 添加 `ADMIN_USERNAME` = 你的用户名，
然后重新部署。该用户名即拥有管理员权限（与数据库 `role` 同时生效）。

> 安全约束：不能取消自己的管理员权限，系统至少保留一位管理员。

---

## 五、开始使用

1. 教师登录 → 首页若没有班级会引导「创建我的第一个班级」
2. 创建后在「学生名单」看到 6 位**班级口令**（如 `U6BCAX`）
3. 粘贴名单导入学生（支持从 Excel 复制「学号 + 姓名」两列）
   - 没有学号的自动按 `01、02……` 编号
   - 初始密码统一为 `123456`，可单个重置
4. 把口令发给学生：首页选「学生」→ 输入 班级口令 + 学号 + 密码
   - **学生首次登录会强制修改初始密码**：改密前会一直停留在「我的」页，
     改名、兑换、查看存折等接口一律返回 403；改完密码立即解锁全部功能
   - 教师「重置密码」后同样会再次触发强制改密，且不再回显明文密码
5. 教师在「加分台」点选学生、选事由、提交；「德育商城」上架奖品后学生即可申请兑换

### 年级主任（可选）

一个年级有多个班时，管理员可以把某位教师设为**年级主任**，让他管理本年级所有班级：

1. 管理员登录 → 左侧「学校管理」→「教师账号」
2. 找到该教师 → 点「设为年级主任」→ 选择负责的年级 → 保存
3. 该教师侧栏会显示「X年级 · 年级主任」并多出「年级概览」；
   班级下拉里出现本年级所有班级，可直接切换并做加分、名单、审批、商城、报告等操作

年级取自班级的「年级」字段（创建/编辑班级时填写），所以要先建好班级并填年级，
下拉里才会出现该年级。年级主任**不能跨年级操作**，取消授权后立即恢复为普通教师权限；
所有授权变更都写入操作日志（`admin.grade`）。学校管理员本身已能查看全校班级，无需再设。

### 任课教师共同管理（可选，最多 6 个班）

任课教师是**独立注册的身份**，不新增角色：注册时仍是普通教师账号，只是标记为「任课教师」，
再由班主任或管理员把 TA 加入所教班级。这样一位老师可以同时参与多个班，帮班主任分担加减分记录。

**设置流程（三种入口，任选其一）**

1. 任课教师在首页点「注册教师账号」→ 身份选「任课教师」→ 填姓名 / 用户名 / 密码注册。
   注册成功会提示「请联系班主任或管理员把你加入所教班级」；此时登录会看到引导页，
   把**注册用户名**报给班主任或管理员即可。
2. 班主任：进入班级 → 左侧「配置与管理」→「共同管理」→「添加任课教师」→ 填对方用户名。
3. 管理员：左侧「学校管理」→「教师账号」→ 找到该账号 →「分配班级」→ 勾选班级（最多 6 个）→ 保存。
   若对方注册时选错身份，可用「设为任课教师 / 改为班主任」切换；改回班主任会清空已分配班级。

**权限边界**

| 能力 | 任课教师 |
| --- | --- |
| 切换已分配班级、加减分、撤销流水 | ✅ 流水里记录的是任课教师本人姓名 |
| 学生名单、流水明细、兑换审批、德育商城、月度报告、CSV 导出 | ✅ |
| 新建本班自定义规则 | ✅ |
| 删除班级、修改班级信息、更换班级口令、添加/移除共同管理教师 | ❌ 仅班主任 / 年级主任 / 管理员 |
| 访问未分配的班级 | ❌ 403；班级列表也看不到 |

上限 `MAX_SHARED_CLASSES = 6` 在 `functions/api/[[route]].js` 顶部，**同时约束班主任逐个添加
与管理员批量分配**（批量提交 7 个班直接 400）。上限只算「被分配共同管理」的班级，
不含自己创建的班级。数据存在 `class_teachers(class_id, user_id)` 关联表，
`users.teacher_kind` 存注册身份；两者由 `ensureSchema()` 自动迁移，老库升级无需手工建表。
删班时会自动清理该班的授权记录，授权变更写入操作日志
（`class.teacher.add` / `class.teacher.remove` / `admin.teacher.kind` / `admin.teacher.classes`）。

---

## 六、本地开发与调试

```bash
# 首次：初始化本地数据库
npx wrangler d1 execute deyuyinhang --local --file=schema.sql

# 启动本地服务（http://127.0.0.1:8788）
npx wrangler pages dev . --port 8788

# 想用一份干净的数据做演示，可以指定独立目录
npx wrangler d1 execute deyuyinhang --local --persist-to .wrangler/demo --file=schema.sql
npx wrangler pages dev . --port 8790 --persist-to .wrangler/demo

# 接口自测（服务运行中，另开终端）
node tools/check-api.mjs http://127.0.0.1:8788
node tools/check-subject-teachers.mjs http://127.0.0.1:8788
```

`tools/check-api.mjs` 覆盖 46 项：注册登录、建班导入、批量加减分、扣分不为负、
撤销回滚、学生端权限隔离、**首次登录强制改密**、商城兑换审批、库存扣减、
统计排行、CSV 导出、管理员权限、规则库公约模板、坏 JSON 容错等。
`tools/check-subject-teachers.mjs` 是任课教师专项 33 项：身份注册、按用户名添加、
6 班上限、跨班越权、管理员批量分配、身份切换清空、移除授权等。

---

## 七、常见问题

**接口返回 500「服务端未配置 D1 数据库绑定」**
→ 没绑定 D1，或绑定后没重新部署。见第三节。

**忘记密码了（管理员也一样）**
→ 密码只存 PBKDF2 哈希，**查不出来，只能重置**。重置不需要登录网站：

```bash
# 1) 本地生成一组新的盐与哈希（不连数据库）
node tools/reset-password.mjs 你的用户名 新密码
#    不确定用户名就先在 D1 Console 执行：
#    SELECT id, username, name, role FROM users;
```

2. 把输出里的两条 SQL 粘到 **D1 → Console** 执行（`UPDATE` + `DELETE FROM sessions`），
   控制台有时会把多行压成一行，建议**一条一条执行**。
3. 用新密码登录 → 左下角头像 / 钥匙图标 → 「账号设置」改成自己记得住的密码。

> 重置只改密码，不影响该账号已有的班级、学生与流水数据。

**返回 401「未登录或登录已过期」**
→ 会话 7 天到期，重新登录即可。修改密码会让其它设备的会话立即失效。
  数据库中只保存 token 的 SHA-256 摘要，即使库泄露也无法直接冒用会话；
  升级前已存在的明文会话会在下次请求时自动转为摘要存储，不会被强制下线。

**学生登录提示「班级口令、学号或密码错误」**
→ 口令区分大小写但输入时会自动转大写；学号以教师在名单里的为准（`01` 和 `1` 不是同一个）。

**导入名单后学生数是 0**
→ 检查每行是否有姓名；纯空行会跳过，超过 20 字的姓名会被截断。
重号（同一学号已存在）会被跳过，接口返回的 `skipped` 就是跳过数量。

**扣分扣不动**
→ 余额已经为 0 时扣分不会继续，避免出现负余额。

**月度报告是空的**
→ 报告按**北京时间**的月份统计；如果刚过零点写入的记录落在上个月，切换月份下拉框即可。

**修改了 `styles.css` 但线上没变化**
→ Pages 有缓存，强制刷新（Ctrl/Cmd + Shift + R），或重新部署。

---

## 八、数据结构升级与安全机制

### 自动迁移

后端在首次请求时执行 `ensureSchema(env)`，自动补齐新版本新增的列和表
（例如 `students.must_change`、`idempotency`），**线上升级不需要手动执行 SQL**。
迁移语句都是幂等写法，重复执行不会报错，旧数据也不会被清空。

因此升级顺序就是普通的「push 代码 → 等 Pages 自动构建」，无需先改数据库。
只有全新搭建一套环境时，才需要按第一节执行完整 `schema.sql` 初始化。

### 已内置的安全机制

| 机制 | 说明 |
| --- | --- |
| 密码存储 | PBKDF2-SHA256 10 万轮 + 16 字节随机盐，只存哈希，无法反查明文 |
| 会话 token | 数据库只存 `SHA-256(token)`；升级前的明文会话自动兼容并逐步转为摘要 |
| 学生初始密码 | 批量导入 / 重置密码后标记 `must_change=1`，首次登录强制改密，改密前接口一律 403 |
| 越权防护 | `assertClassOwner()` 先要求教师角色；学生与教师 ID 碰撞也不会放行 |
| 登录限流 | 单 IP 8 次 / 账号全局 20 次失败锁定 15 分钟；只信任 `CF-Connecting-IP`，不接受可伪造的 XFF |
| 幂等与并发 | 加分、兑换申请带 `request_id` 去重；兑换审批用条件 UPDATE 原子占位，双击不会重复扣币 |
| 导出安全 | CSV 对 `= + - @` 等危险前缀前置单引号，防止 Excel 公式注入 |
| 响应头 | HSTS、CSP（禁内联脚本）、X-Frame-Options、X-Content-Type-Options、Referrer-Policy、Permissions-Policy |
| 年级主任 | `users.grade_scope` 限定负责年级；班级列表与写操作共用 `canManageClass()` 判定，杜绝「看得见却点不动」或跨年级越权 |
| 共同管理 | `class_teachers` 授权表 + `canManageClass()` 统一判定；改班级设置 / 删班 / 换口令 / 增删任课教师用 `assertClassOwnerStrict()` 二次收紧，共享账号无法改班级归属 |
| 审计 | 登录、加减分、兑换、删除、授权变更等操作写 `audit_logs`；写日志失败会在控制台留痕 |

> 账号维度阈值放宽到 20 次，是为了避免攻击者用故意输错密码来恶意锁死他人账号。
> 如需更严格，可调整 `functions/api/[[route]].js` 中的 `MAX_ACCOUNT_FAILURES`；
> 对应地也要同步更新 `MAX_LOGIN_FAILURES` 与相关测试。

### 三端适配

| 终端 | 宽度 | 布局 |
| --- | --- | --- |
| 网页端 | >1080px | 238px 常驻侧栏 + 四列卡片 |
| 平板 | 761–1080px | 200px 常驻窄侧栏 + 两列卡片，表格可横向滑动 |
| 手机 | ≤760px | 抽屉侧栏 + 顶栏班级切换 + 底部快捷栏，弹窗为底部抽屉 |

手机端用汉堡按钮展开左侧菜单，点击任一功能后抽屉自动收起；顶部下拉可直接切换班级，
不必每次打开抽屉。遮罩与侧栏同处 `.app` 层叠上下文（否则会出现「菜单看得见却点不动」）。
学生端在手机上一直使用底部四个 Tab。触控目标不小于 44px。

---

## 九、成本与限制

| 资源 | 免费额度（Cloudflare 免费版） | 本项目实际用量参考 |
| --- | --- | --- |
| Pages 构建 | 500 次/月 | push 一次构建一次 |
| Functions 请求 | 10 万次/天 | 一个 40 人班每天几十次 |
| D1 存储 | 5 GB | 40 人一学期流水约 2 MB |
| D1 读行数 | 500 万行/天 | 远低于额度 |

正常一所学校的用量落在免费额度内。

---

## 十、图标

```bash
node tools/gen-icons.mjs
```

纯 Node 生成，无第三方依赖。产出：

| 文件 | 用途 |
| --- | --- |
| `favicon.ico` | 地址栏、书签（内嵌 16/32/48） |
| `favicon.svg` | 现代浏览器高清图标 |
| `favicon-16/32/48.png` | 回退尺寸 |
| `apple-touch-icon.png` | iOS 添加到桌面 |
| `icon-192/512.png` | PWA / Android 主屏（`site.webmanifest`） |

---

## 十一、规则库（班级公约版）

内置规则依据 `七年级十班积分制班级公约（试行班规）` 整理，共 **45 条**：加分 21 条、扣分 24 条。

| 来源 | 落地位置 |
| --- | --- |
| 公约加分细则 12 组（月考、全县统考梯度拆成独立规则） | `schema.sql` 的 `INSERT INTO rules` + `CONVENTION_RULES` |
| 公约扣分细则 4 类（课堂纪律 / 卫生保健 / 行为习惯 / 日常守则） | 同上，`kind='sub'` |
| 公约的「+2-3 分 / 次」等区间 | 取公约基准值；教师在加分台调整「本次分值」 |
| 公约分类（卫生保健、行为习惯、日常守则等） | 映射到规则库的 9 类：学习、品德、纪律、劳动、健体、美育、公益、文明、成长 |

两套真源保持一致：`schema.sql` 用于全新初始化；`functions/api/[[route]].js` 里的
`CONVENTION_RULES` 常量用于线上已有 D1 的自动升级。请求入口的 `ensureSchema()` 会调用
`ensureConventionRules()`：

1. 检查内置模板数量与「课堂积极发言受表扬」哨兵规则；已是 45 条则直接跳过，常态只有 2 次查询。
2. 首次升级时按 `LEGACY_RULE_NAMES` 下线旧的 15 条通用模板（只删 `class_id IS NULL AND is_system=1`，教师自建的班级规则不受影响）。
3. 用 `INSERT ... WHERE NOT EXISTS` 补齐 45 条公约规则，幂等，可重复执行。

已产生的流水自带 `rule_name` / `category` 快照，删除旧模板不会让历史记录变成空白。
规则库页会显示「内置模板」，不可编辑或删除；需要按本班情况调整时，用「添加规则」建本班规则，
或在加分台点事由后修改「本次分值」。

> 公约里的「每月基础积分 100 分」「150 分优秀 / 85 分以下反思 / 70 分以下联系家长」
> 属于班级线下评价口径，系统的德育币余额从 0 开始累计、不设月度基础分；
> 可在「月度报告」页查看当月存取与分类占比，对照公约的评价档位使用。
