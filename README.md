# 德育银行 · 学生成长积分系统

面向中小学的德育积分应用：老师随手记录好人好事，学生拥有一本透明的「德育存折」，
用积分兑换奖励，月底一键生成班级成长报告。

- 纯静态前端 + Cloudflare Pages Functions，无需构建、没有 Node 服务常驻
- 数据存放在 Cloudflare D1（SQLite），无第三方依赖
- 三种角色：教师 / 学生 / 学校管理员

## 功能

**学生端**

- 我的银行：余额、累计存入/支出、班级排名、储蓄等级（存折新手 → 德育之星）
- 最近动态：每一笔记录都有事由、老师署名、变动后余额
- 德育商城：用德育币兑换免作业卡、换座位卡等奖励，提交后由老师审批
- 排行榜：本月净增榜 / 累计余额榜
- 我的：修改密码、班级口令查看

**教师端**

- 工作台：班级总余额、今日发放、本月累计、待审批；14 天趋势、加分构成、余额榜、最近流水
- 加分台：点选学生（支持搜索、全选）→ 选事由 → 提交；支持整班批量，扣分不会把余额扣成负数
- 流水明细：按类型 / 月份 / 学生筛选，可撤销误操作，导出 CSV
- 兑换审批：通过时自动扣币、减库存；驳回可留言
- 德育商城：自定义奖品、价格、库存、图标
- 学生名单：粘贴 Excel 名单批量导入，重置密码、编辑、删除，班级口令更换
- 规则库：15 条内置德育事由；本班可自定义加分 / 扣分规则
- 月度报告：班级发放/支出、覆盖率、人均净增、加分构成、学生排行；可打印，也可查看单个学生的报告

**学校管理员**

- 全校概览：班级数、学生数、总币量、今日发放、待审批
- 教师账号：查看注册情况，授予 / 取消管理员
- 操作日志：加分、扣分、撤销、导入、删除等关键操作留痕

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | 原生 HTML / CSS / JS，无框架无构建 |
| 后端 | Cloudflare Pages Functions（`functions/api/[[route]].js`） |
| 数据库 | Cloudflare D1（SQLite） |
| 认证 | PBKDF2-SHA256（10 万轮加盐）+ Bearer 会话（7 天） |
| 图表 | 手写 SVG（面积图 / 环形图），无第三方库 |

## 目录结构

```
deyuyinhang/
├── index.html              落地页 + 教师/学生登录注册
├── app.html                应用主体（单页，按角色渲染）
├── landing.css / landing.js
├── styles.css / core.js    设计系统、状态、请求、图表、路由
├── views-student.js        学生端页面
├── views-teacher.js        教师端页面
├── views-admin.js          学校管理员页面
├── app.js                  启动与路由
├── functions/api/[[route]].js   全部后端接口
├── schema.sql              D1 建表 + 15 条内置规则
├── wrangler.toml           本地调试 / 部署配置
├── _headers                安全响应头（CSP 等）
├── tools/gen-icons.mjs     纯 Node 生成 favicon / PWA 图标
├── tools/check-api.mjs     接口端到端检查
└── DEPLOY.md               部署步骤
```

## 本地运行

需要 Node 20+ 和 Cloudflare 账号（本地调试不需要登录 Cloudflare）。

```bash
npm install -g wrangler            # 或直接用 npx wrangler

# 初始化本地 D1（会建表并写入 15 条内置规则）
npx wrangler d1 execute deyuyinhang --local --file=schema.sql

# 启动（页面 http://127.0.0.1:8788，接口 /api/*）
npx wrangler pages dev . --port 8788
```

打开首页注册账号 —— **第一个注册的账号自动成为学校管理员**，
之后注册的都是普通教师。建班 → 导入名单 → 加分，即可跑通全流程。

接口自测（另开一个终端，服务需在运行）：

```bash
node tools/check-api.mjs http://127.0.0.1:8788
```

## 数据模型（概要）

| 表 | 用途 |
| --- | --- |
| `users` | 教师 / 管理员账号 |
| `sessions` | 登录会话（教师与学生共用） |
| `classes` | 班级，含 6 位登录口令 |
| `students` | 学生，含余额与累计存入/支出 |
| `rules` | 德育规则库，`class_id` 为空表示全校模板 |
| `transactions` | 存取流水，含 `ym/ymd` 便于按北京时间统计 |
| `items` / `redemptions` | 商城商品与兑换申请 |
| `audit_logs` | 关键操作留痕 |
| `login_attempts` | 登录 / 注册限流计数 |

## 安全约定

- 密码只存 PBKDF2 哈希与随机盐，比较用常量时间算法
- 所有 SQL 走 D1 参数化绑定，无字符串拼接
- 教师只能操作自己创建的班级；管理员可跨班，但加减分仍记操作人
- 学生只能读自己的账户、流水与报告；跨班访问返回 403
- 登录连续失败 8 次锁定 15 分钟；同一 IP 每小时最多注册 10 次
- 所有用户输入在渲染时转义，不使用 `innerHTML` 插入用户数据
- 生产环境不返回详细错误堆栈，仅记录到 Cloudflare 日志

## 图标

```bash
node tools/gen-icons.mjs
```

生成 `favicon.ico`、`favicon.svg` 配套 PNG、`apple-touch-icon.png`、`icon-192/512.png`。
改配色只需改脚本里的颜色常量后重跑。

## 部署

见 [DEPLOY.md](./DEPLOY.md)。

## License

MIT
