/* =============================================================
   德育银行 · 学生端视图
   ============================================================= */
(function () {
  const D = window.DYH;
  const { esc, fmt, icon, api } = D;

  const LEVELS = [
    { min: 0, name: "存折新手", color: "#9fc4bb" },
    { min: 20, name: "铜牌储户", color: "#c98a4b" },
    { min: 60, name: "银牌储户", color: "#b9c4c8" },
    { min: 120, name: "金牌储户", color: "#e0b64a" },
    { min: 240, name: "德育之星", color: "#f0d17a" },
  ];
  function levelOf(balance) {
    let cur = LEVELS[0], next = LEVELS[1];
    for (let i = 0; i < LEVELS.length; i++) {
      if (balance >= LEVELS[i].min) { cur = LEVELS[i]; next = LEVELS[i + 1] || null; }
    }
    return { cur, next };
  }
  function initials(name) { return esc((name || "?").slice(-1)); }

  /* ---------------- 我的银行 ---------------- */
  D.views["student:home"] = async function () {
    const S = D.state;
    const id = S.me.profile.id;
    const month = D.thisMonth();
    const [st, txPage] = await Promise.all([
      api(`students/${id}`),
      api(`transactions?student_id=${id}&page_size=8`),
    ]);
    const report = await api(`report?student_id=${id}&month=${st.month}`);

    const lv = levelOf(st.balance);
    const nextGap = lv.next ? Math.max(0, lv.next.min - st.balance) : 0;
    const progress = lv.next ? Math.min(100, Math.round((st.balance - lv.cur.min) / (lv.next.min - lv.cur.min) * 100)) : 100;

    // 本月每日净增
    const byDay = {};
    (report.items || []).forEach((t) => {
      byDay[t.ymd] = byDay[t.ymd] || { v: 0, c: 0 };
      byDay[t.ymd].v += t.kind === "in" ? t.amount : -t.amount;
      byDay[t.ymd].c++;
    });
    // 固定展示最近 14 天，没有记录的日子补 0，曲线才不会只剩一个点
    const points = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() + 8 * 3600 * 1000 - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      points.push({ l: `${d.getUTCMonth() + 1}/${d.getUTCDate()}`, v: byDay[key] ? byDay[key].v : 0 });
    }

    const now = new Date(Date.now() + 8 * 3600 * 1000);
    const dim = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();

    D.setTop("我的银行", `${st.class_name} · 学号 ${st.student_no}`,
      `<button class="btn btn-gold" data-act="go" data-view="store">${icon("gift")}去商城兑换</button>`);

    document.getElementById("content").innerHTML = `
      <div class="grid grid-23">
        <div style="display:flex;flex-direction:column;gap:16px">
          <section class="passbook">
            <div class="pb-top">
              <div class="avatar" style="width:40px;height:40px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.2);font-size:15px">${esc(st.name.slice(0, 1))}</div>
              <div>
                <div class="t">DEYU BANK · 德育存折</div>
                <div class="n">${esc(st.name)}　<span style="font-weight:400;font-size:12px;color:#b6d4cc">${esc(st.class_name)}</span></div>
              </div>
              <div class="spacer"></div>
              <span class="level-badge"><i></i>${esc(lv.cur.name)}</span>
            </div>
            <div class="pb-balance"><b>${fmt.num(st.balance)}</b><span>枚德育币</span></div>
            <div class="pb-meta">
              <div>累计存入<b>${st.total_in ? "+" + fmt.num(st.total_in) : "0"}</b></div>
              <div>累计支出<b>${st.total_out ? "−" + fmt.num(st.total_out) : "0"}</b></div>
              <div>班级排名<b>第 ${st.rank} 名</b></div>
              <div>本月获得<b>${st.month_in ? "+" + fmt.num(st.month_in) : "0"}</b></div>
            </div>
            ${lv.next ? `<div style="margin-top:16px;position:relative">
              <div style="height:5px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden">
                <div style="height:100%;width:${progress}%;background:linear-gradient(90deg,#c68a20,#f0d17a);border-radius:3px"></div>
              </div>
              <div style="font-size:11px;color:#9fc4bb;margin-top:6px">再存 ${nextGap} 枚，就能升级为「${esc(lv.next.name)}」</div>
            </div>` : `<div style="margin-top:16px;font-size:11.5px;color:#f0d17a">已是最高等级，继续保持！</div>`}
          </section>

          <div class="card">
            <div class="card-head"><h3>最近动态</h3><div class="spacer"></div>
              <span class="hint">共 ${txPage.total} 笔记录</span></div>
            <div class="card-body" style="padding-top:6px;padding-bottom:8px">
              ${(txPage.items || []).length ? txPage.items.map((t) => `
                <div class="rank-row">
                  <div class="rank-no" style="${t.kind === "in" ? "" : "background:var(--out-soft);color:var(--out)"}">${t.kind === "in" ? "存" : "支"}</div>
                  <div class="rank-name">
                    <b>${esc(t.reason || t.rule_name || (t.kind === "in" ? "加分" : "支出"))}</b>
                    <span>${esc(fmt.time(t.created_at))} · ${esc(t.operator_name || "系统")}${t.category ? " · " + esc(t.category) : ""}</span>
                  </div>
                  <div class="rank-score ${t.kind === "in" ? "in" : ""}" style="${t.kind === "out" ? "color:var(--out)" : ""}">
                    ${t.kind === "in" ? "+" : "−"}${t.amount}
                  </div>
                </div>`).join("") : D.empty("📖", "还没有记录，好好表现等老师加分吧")}
            </div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-head"><h3>本月成长曲线</h3><div class="spacer"></div><span class="hint">${esc(D.fmt.monthLabel(st.month))}</span></div>
            <div class="card-body" style="padding-bottom:10px">
              ${points.length ? D.chart.area(points, { height: 132 }) : `<div style="height:132px;display:grid;place-items:center;color:var(--muted);font-size:12.5px">本月还没有记录</div>`}
            </div>
            <div class="card-body" style="padding-top:0;display:flex;gap:18px">
              <div><div style="font-size:11px;color:var(--muted)">本月存入</div><div class="mono" style="font-size:16px;color:var(--in);font-weight:600">${st.month_in ? "+" + fmt.num(st.month_in) : "0"}</div></div>
              <div><div style="font-size:11px;color:var(--muted)">本月支出</div><div class="mono" style="font-size:16px;color:var(--out);font-weight:600">${st.month_out ? "−" + fmt.num(st.month_out) : "0"}</div></div>
              <div><div style="font-size:11px;color:var(--muted)">本月笔数</div><div class="mono" style="font-size:16px;font-weight:600">${st.month_count}</div></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>本月加分构成</h3></div>
            <div class="card-body">
              ${D.chart.donut(st.categories || [], "本月获得", "+" + fmt.num(st.month_in))}
            </div>
          </div>

          <div class="card card-pad" style="background:linear-gradient(150deg,#fffdf9,#f7f2e4)">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              ${icon("spark")}<h3 style="font-size:13.5px">本月小结</h3>
            </div>
            <p style="font-size:12.5px;line-height:1.9;color:var(--ink-2)">
              你在 ${esc(st.class_name)} 的 ${st.peers} 位同学中排第 <b class="mono">${st.rank}</b> 名，
              本月共获得 <b class="mono" style="color:var(--in)">${st.month_in}</b> 枚德育币，
              受到老师 <b class="mono">${st.month_count}</b> 次记录。
              ${st.rank <= 3 ? "继续保持，你是大家的榜样！" : "再加把劲，离前三名不远了。"}
            </p>
            <div style="margin-top:12px;font-size:11.5px;color:var(--muted)">统计截至 ${esc(fmt.monthLabel(st.month))}，共 ${st.peers} 名学生</div>
          </div>
        </div>
      </div>`;
  };

  /* ---------------- 德育商城 ---------------- */
  D.views["student:store"] = async function () {
    const S = D.state;
    const id = S.me.profile.id;
    const [items, reds, st] = await Promise.all([
      api("items"),
      api("redemptions"),
      api(`students/${id}`),
    ]);
    const balance = st.balance;
    const pendingCount = reds.filter((r) => r.status === "pending").length;

    D.setTop("德育商城", `余额 ${fmt.num(balance)} 枚 · 用平时的好表现换喜欢的东西`,
      `<span class="chip gold">${icon("wallet")} ${fmt.num(balance)} 枚</span>`);

    const statusText = { pending: "待审批", approved: "已通过", rejected: "已驳回" };

    document.getElementById("content").innerHTML = `
      ${pendingCount ? `<div class="notice" style="margin-bottom:16px">${icon("clock")}
        <div>你有 <b>${pendingCount}</b> 个兑换申请正在等待老师审批，通过后才会扣除德育币。</div></div>` : ""}
      <div class="items">
        ${items.length ? items.map((it) => {
          const lack = balance < it.cost;
          const soldOut = it.stock !== -1 && it.stock <= 0;
          return `<div class="item ${soldOut ? "off" : ""}">
            ${it.stock !== -1 && it.stock <= 3 && it.stock > 0 ? `<span class="item-tag">仅剩 ${it.stock}</span>` : ""}
            ${soldOut ? `<span class="item-tag">已兑完</span>` : ""}
            <div class="item-ico">${esc(it.icon || "🎁")}</div>
            <h4>${esc(it.name)}</h4>
            <div class="desc">${esc(it.description || "老师准备的小奖励")}</div>
            <div class="price">${it.cost}<small>枚</small></div>
            <div class="item-foot">
              <span class="stock">${it.stock === -1 ? "不限量" : "库存 " + it.stock}</span>
              <div class="spacer"></div>
              <button class="btn btn-sm ${lack || soldOut ? "" : "btn-primary"}" data-act="redeem" data-id="${it.id}"
                ${lack || soldOut ? "disabled" : ""}>${soldOut ? "已兑完" : lack ? "还差 " + (it.cost - balance) : "兑换"}</button>
            </div>
          </div>`;
        }).join("") : D.empty("🛍️", "老师还没有上架商品，先去攒德育币吧")}
      </div>

      <div class="card" style="margin-top:20px">
        <div class="card-head"><h3>我的兑换记录</h3><div class="spacer"></div><span class="hint">最近 50 条</span></div>
        <div class="card-body" style="padding-top:6px;padding-bottom:8px">
          ${reds.length ? reds.map((r) => `
            <div class="rank-row">
              <div class="rank-no" style="background:var(--gold-soft);color:#8a5d0c">🎁</div>
              <div class="rank-name"><b>${esc(r.item_name)}</b>
                <span>${esc(fmt.time(r.created_at))}${r.note ? " · 老师留言：" + esc(r.note) : ""}</span></div>
              <span class="chip ${r.status}">${statusText[r.status] || r.status}</span>
              <div class="rank-score" style="color:var(--muted);font-size:13px">−${r.cost}</div>
            </div>`).join("") : D.empty("🎫", "还没有兑换过东西")}
        </div>
      </div>`;
  };

  D.actions.redeem = async (el) => {
    const id = el.dataset.id;
    const ok = await D.confirm("确认兑换", "点击确认后会提交给老师审批，审批通过才扣除德育币。若不想兑换可以随时等老师驳回。", "提交申请");
    if (!ok) return;
    // 同一件商品的重复点击/失败重试沿用同一个幂等键，换商品才生成新的
    if (!D.state.redeemRequestId || D.state.redeemItemId !== id) {
      D.state.redeemRequestId = D.uid();
      D.state.redeemItemId = id;
    }
    D.busy(el, true);
    try {
      await api("redemptions", { method: "POST", body: { item_id: Number(id), request_id: D.state.redeemRequestId } });
      D.state.redeemRequestId = null;
      D.state.redeemItemId = null;
      D.toast("申请已提交，等待老师审批", "ok");
      D.renderPage("store");
    } catch (e) { D.toast(e.message, "err"); D.busy(el, false); }
  };

  /* ---------------- 排行榜 ---------------- */
  D.views["student:rank"] = async function () {
    const S = D.state;
    const ym = S.rankScope === "all" ? "all" : D.thisMonth();
    const data = await api(`leaderboard?class_id=${S.me.profile.class_id}&ym=${ym}`);
    const items = data.items || [];
    const mine = items.find((r) => r.id === S.me.profile.id);

    D.setTop("排行榜", `${S.me.class_name} · ${ym === "all" ? "累计余额" : "本月净增"}`,
      `<div class="row" style="gap:4px;background:var(--paper-2);padding:3px;border-radius:10px">
        <button class="btn btn-sm ${ym !== "all" ? "btn-primary" : "btn-ghost"}" data-act="rank-scope" data-scope="month">本月</button>
        <button class="btn btn-sm ${ym === "all" ? "btn-primary" : "btn-ghost"}" data-act="rank-scope" data-scope="all">累计</button>
      </div>`);

    const medal = (i) => (i === 0 ? "top1" : i === 1 ? "top2" : i === 2 ? "top3" : "");
    document.getElementById("content").innerHTML = `
      ${mine ? `<div class="card card-pad" style="margin-bottom:16px;background:linear-gradient(150deg,#fffdf9,#f6efdd)">
        <div class="row"><div class="avatar" style="background:var(--brand);color:#fff;width:36px;height:36px">${esc(mine.name.slice(0, 1))}</div>
          <div><div style="font-size:13.5px;font-weight:700">${esc(mine.name)}（我）</div>
            <div style="font-size:11.5px;color:var(--muted)">当前排名第 ${items.indexOf(mine) + 1} 名</div></div>
          <div class="spacer"></div>
          <div class="mono" style="font-size:20px;font-weight:600;color:var(--brand)">${fmt.num(mine.score)}</div>
        </div></div>` : ""}
      <div class="card">
        <div class="card-head"><h3>${ym === "all" ? "德育币余额榜" : "本月表现榜"}</h3><div class="spacer"></div>
          <span class="hint">${ym === "all" ? "按存折余额排序" : esc(D.fmt.monthLabel(ym)) + " 按净增排序"}</span></div>
        <div class="card-body" style="padding-top:6px;padding-bottom:10px">
          ${items.length ? items.map((r, i) => `
            <div class="rank-row">
              <div class="rank-no ${medal(i)}">${i < 3 ? ["壹", "贰", "叁"][i] : i + 1}</div>
              <div class="rank-name"><b>${esc(r.name)}</b><span>学号 ${esc(r.student_no)}</span></div>
              <div class="rank-score in">${fmt.num(r.score)}</div>
            </div>`).join("") : D.empty("🌱", "本月还没有同学有记录")}
        </div>
      </div>`;
  };
  D.actions["rank-scope"] = (el) => { D.state.rankScope = el.dataset.scope; D.renderPage("rank"); };

  /* ---------------- 我的 ---------------- */
  D.views["student:me"] = async function () {
    const S = D.state;
    const st = await api(`students/${S.me.profile.id}`);
    D.setTop("我的", "账号资料与安全设置", "");
    document.getElementById("content").innerHTML = `
      ${S.mustChange ? `<div class="notice" style="margin-bottom:14px;border-left:3px solid var(--gold);background:#fdf4e3">
        ${icon("info")}<div><b>请先修改初始密码</b><br>为了账户安全，改好密码后才能兑换奖品、修改资料。初始密码统一是 <b>123456</b>。</div></div>` : ""}
      <div class="grid grid-2" style="align-items:start">
        <div class="card card-pad">
          <div class="row" style="gap:14px;margin-bottom:16px">
            <div class="avatar" style="width:52px;height:52px;font-size:20px;background:var(--brand-soft);color:var(--brand);border:none">${esc(st.name.slice(0, 1))}</div>
            <div><div style="font-size:17px;font-weight:700">${esc(st.name)}</div>
              <div style="font-size:12px;color:var(--muted)">${esc(st.class_name)} · 学号 ${esc(st.student_no)}</div></div>
          </div>
          <table class="tbl">
            <tr><td class="td-muted">当前余额</td><td class="mono" style="font-weight:600">${fmt.num(st.balance)} 枚</td></tr>
            <tr><td class="td-muted">累计存入</td><td class="mono" style="color:var(--in)">+${fmt.num(st.total_in)}</td></tr>
            <tr><td class="td-muted">累计支出</td><td class="mono" style="color:var(--out)">−${fmt.num(st.total_out)}</td></tr>
            <tr><td class="td-muted">班级排名</td><td class="mono">第 ${st.rank} 名</td></tr>
            <tr><td class="td-muted">所在班级</td><td>${esc(st.class_name)}（口令 ${esc(st.class_code)}）</td></tr>
          </table>
          <button class="btn btn-block" style="margin-top:16px" data-act="logout">${icon("logout")}退出登录</button>
        </div>
        <div class="card">
          <div class="card-head"><h3>修改登录密码</h3></div>
          <div class="card-body">
            <form data-form="student-pwd">
              <label class="field"><span>原密码</span><input class="input" type="password" name="old_password" autocomplete="current-password" required></label>
              <label class="field"><span>新密码</span><input class="input" type="password" name="new_password" placeholder="至少 4 位" autocomplete="new-password" required></label>
              <label class="field"><span>确认新密码</span><input class="input" type="password" name="confirm" autocomplete="new-password" required></label>
              <button class="btn btn-primary btn-block" data-submit>保存新密码</button>
            </form>
            <div class="notice" style="margin-top:14px">${icon("info")}<div>初始密码为 <b>123456</b>，建议第一次登录后就改成自己记得住的密码。忘记密码请找老师重置。</div></div>
          </div>
        </div>
      </div>`;
  };

  D.forms["student-pwd"] = async (f) => {
    const oldPwd = f.old_password.value.trim();
    const newPwd = f.new_password.value.trim();
    if (newPwd !== f.confirm.value.trim()) return D.toast("两次输入的新密码不一致", "err");
    const btn = f.querySelector("[data-submit]");
    D.busy(btn, true);
    try {
      await api("me/password", { method: "POST", body: { old_password: oldPwd, new_password: newPwd } });
      const wasLocked = D.state.mustChange;
      D.state.mustChange = false;
      D.toast(wasLocked ? "密码已修改，现在可以正常使用啦" : "密码已修改", "ok");
      f.reset();
      if (wasLocked) D.go("home");
    } catch (e) { D.toast(e.message, "err"); }
    finally { D.busy(btn, false); }
  };

  /* 通用跳转 */
  D.actions.go = (el) => D.go(el.dataset.view);
})();
