# 德育银行 · 部署说明

技术栈：Cloudflare Pages（静态前端 + Pages Functions API）+ D1 数据库。
仓库：<https://github.com/semeroli-ui/deyuyinhang>
线上：<https://deyuyinhang.pages.dev>

> 当前线上实例已经建好：Pages 项目 `deyuyinhang`、D1 数据库 `deyuyinhang`
> （ID `bd2465e4-0f70-49d4-ab04-45fc39cd047c`，已写入 `wrangler.toml`），
> 表结构与 15 条内置规则已初始化，数据库为空 —— 打开站点注册的第一个账号即学校管理员。
>
> 本项目是用 `wrangler pages deploy` 直接上传部署的（Direct Upload），
> 所以 **push 到 GitHub 不会自动发布**。两种做法二选一：
> - 需要自动部署：在 Pages 项目 → Settings → Build → 连接 Git 仓库（新项目更简单）；
> - 继续手动发布：改完代码在本地跑 `npx wrangler pages deploy . --project-name deyuyinhang --branch main`。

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

应返回 `15`。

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
5. 教师在「加分台」点选学生、选事由、提交；「德育商城」上架奖品后学生即可申请兑换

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
```

`tools/check-api.mjs` 覆盖 39 项：注册登录、建班导入、批量加减分、扣分不为负、
撤销回滚、学生端权限隔离、商城兑换审批、库存扣减、统计排行、CSV 导出、
管理员权限、坏 JSON 容错等。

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

## 八、数据结构升级须知

以后若新增字段 / 表，需要手动在 D1 Console 执行增量 SQL —— 本项目不会自动迁移。
顺序永远是：**先升级数据库 → 后部署代码**，否则新代码查询新字段会返回 500。

建议每次升级都写成幂等语句（`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` 之外的
字段请先判断再 ALTER），并在本文件追加记录。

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
