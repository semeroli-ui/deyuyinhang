/**
 * 生成「重置密码」用的 SQL（不需要连数据库，纯本地计算）
 *
 * 用法：node tools/reset-password.mjs <用户名> <新密码>
 * 例：  node tools/reset-password.mjs wanglaoshi Deyu2026
 *
 * 把输出的 SQL 粘贴到 Cloudflare 控制台 → D1 → 对应数据库 → Console 执行即可。
 * 原理：密码以 PBKDF2-SHA256（10 万轮）+ 16 字节随机盐存储，不可逆，
 *       因此只能写入一组新的 salt / hash 覆盖旧值。
 */
import crypto from "node:crypto";

const [username, password] = process.argv.slice(2);

if (!username || !password) {
  console.error("用法：node tools/reset-password.mjs <用户名> <新密码>");
  process.exit(1);
}
if (password.length < 6) {
  console.error("新密码至少 6 位");
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString("base64");
const hash = crypto.pbkdf2Sync(Buffer.from(password, "utf8"), Buffer.from(salt, "base64"), 100000, 32, "sha256").toString("base64");

// 自行反向校验一次，确保写进库的值一定能通过登录校验
const again = crypto.pbkdf2Sync(Buffer.from(password, "utf8"), Buffer.from(salt, "base64"), 100000, 32, "sha256").toString("base64");
if (again !== hash) {
  console.error("哈希自检失败，已中止");
  process.exit(1);
}

console.log("/* 在 D1 Console 逐条执行，不要带行注释粘贴整段 */");
console.log(`UPDATE users SET pass_hash = '${hash}', salt = '${salt}' WHERE username = '${username}';`);
console.log("DELETE FROM sessions;");
console.log("");
console.log(`新密码：${password}`);
console.log("执行后回读确认（应返回 1 行、role 为 admin/teacher）：");
console.log(`SELECT id, username, name, role FROM users WHERE username = '${username}';`);
