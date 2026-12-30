// Vercel serverless — 下一次财报日期
// GET /api/earnings?sym=NVDA        → { date, error? }
// GET /api/earnings?syms=NVDA,AMD   → { results: { NVDA: { date, error? } } }（一次最多 15 个）
//
// 主来源是**整张日历一次拉回**：Alpha Vantage 的 EARNINGS_CALENDAR 一次请求返回未来 3 个月
// 全部公司；拿不到再用 Finnhub 按周拉整张表。存 Redis 一天，与持仓只数无关。
// 按代码逐只问 Finnhub 只作补缺——它每分钟 60 次、与行情轮询共用，持仓一多必撞 429。
// **「没查到」与「查询失败」分开**：整张表完整而里面没有 = 还没公布（date:null）；
// 表不完整又没查到才算失败，带 error、不缓存。

const KEY = "trendo:earnings_v2", CAL = "trendo:earncal_v1";
const DAY = 86400000;
const etDay = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const why = (src, e) => `${src} ${e.name === "TimeoutError" ? "超时" : e.message}`;

async function kv(cmds) {
  const url = process.env.KV_REST_API_URL, token = process.env.KV_REST_API_TOKEN;
  if (!url || !token || !cmds.length) return [];
  try {
    const r = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds), signal: AbortSignal.timeout(2000),
    });
    return (await r.json()).map(x => x?.result ?? null);
  } catch (_) { return []; }
}

// 都返回最近一个 >= today 的日期，没有则 null；请求失败抛错
async function finnhub(sym, today, to, token) {
  const r = await fetch(
    `https://finnhub.io/api/v1/calendar/earnings?from=${today}&to=${to}&symbol=${encodeURIComponent(sym)}&token=${token}`,
    { signal: AbortSignal.timeout(4000) });
  if (!r.ok) { const e = new Error(`Finnhub HTTP ${r.status}`); e.status = r.status; throw e; }
  const list = (await r.json()).earningsCalendar;
  if (!Array.isArray(list)) throw new Error("Finnhub 返回格式异常");
  // 上游不保证按日期升序，不能直接取第一条
  return list.filter(e => e.symbol === sym && e.date >= today).map(e => e.date).sort()[0] || null;
}
// 整张表：{ m: {代码: 最近一次日期}, full: 是否完整 }
async function calAlpha(today) {
  const key = process.env.ALPHAVANTAGE_API_KEY || "demo";   // demo 就是官方文档里这个接口的示例写法
  const r = await fetch(`https://www.alphavantage.co/query?function=EARNINGS_CALENDAR&horizon=3month&apikey=${key}`,
    { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const lines = (await r.text()).split(/\r?\n/);
  if (!/^symbol,/i.test(lines[0]) || lines.length < 500) throw new Error("返回的不是日历");
  const m = {};
  for (const l of lines.slice(1)) {
    const sym = l.slice(0, l.indexOf(",")), d = /,(\d{4}-\d\d-\d\d),/.exec(l)?.[1];   // 公司名里可能有逗号
    if (sym && d && d >= today && (!m[sym] || d < m[sym])) m[sym] = d;
  }
  return { m, full: true };
}
async function calFinnhub(now, token) {
  const m = {}, weeks = Array.from({ length: 14 }, (_, i) => i); let full = true, ok = 0, err = null;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (weeks.length && err?.message !== "HTTP 429") {
      const i = weeks.shift();
      try {
        const r = await fetch(`https://finnhub.io/api/v1/calendar/earnings?from=${etDay(now + i * 7 * DAY)}&to=${etDay(now + (i * 7 + 6) * DAY)}&token=${token}`,
          { signal: AbortSignal.timeout(6000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const list = (await r.json()).earningsCalendar || [];
        if (list.length >= 1500) full = false;              // 单次上限，可能被截断
        ok++;
        for (const e of list) if (e.symbol && e.date && (!m[e.symbol] || e.date < m[e.symbol])) m[e.symbol] = e.date;
      } catch (e) { err = e; full = false; }
    }
  }));
  if (!ok) throw err || new Error("没有数据");
  return { m, full };
}

export default async function handler(req, res) {
  const single = !req.query.syms;
  const syms = [...new Set(String(req.query.syms || req.query.sym || "").toUpperCase().split(",")
    .map(s => s.trim()).filter(s => /^[A-Z0-9.\-]{1,10}$/.test(s)))].slice(0, 15);
  if (!syms.length) return res.status(400).json({ error: "Missing sym" });

  const now = Date.now(), today = etDay(now), to = etDay(now + 365 * DAY);
  const token = process.env.FINNHUB_API_KEY;
  const parse = s => { try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
  const [stored, calRaw] = await kv([["HMGET", KEY, ...syms], ["GET", CAL]]);
  const saved = Object.fromEntries(syms.map((s, i) => [s, parse(Array.isArray(stored) ? stored[i] : null)]));
  const results = {}, writes = [], errs = [];
  const good = o => o && o.d && o.d >= today;
  for (const s of syms) {
    const o = saved[s];
    if (o && now - o.at < DAY && (good(o) || !o.d)) results[s] = { date: o.d || null };
  }
  let todo = syms.filter(s => !results[s]);

  if (todo.length) {
    let cal = parse(calRaw);
    if (!cal || now - cal.at > (cal.full ? DAY : DAY / 24)) {
      let next = null;
      try { next = await calAlpha(today); } catch (e) { errs.push(why("Alpha Vantage", e)); }
      if (!next && token) try { next = await calFinnhub(now, token); } catch (e) { errs.push(why("Finnhub", e)); }
      if (next) { cal = { ...next, at: now }; writes.push(["SET", CAL, JSON.stringify(cal), "EX", 14 * 86400]); }
      else if (cal) cal.full = false;                       // 旧表里的日期还能用，但「没有」不算数
    }
    const put = (s, d) => { results[s] = { date: d }; writes.push(["HSET", KEY, s, JSON.stringify({ d, at: now })]); };
    const inCal = s => cal && [s, s.replace(".", "-"), s.replace("-", ".")].map(k => cal.m[k]).find(d => d && d >= today);
    for (const s of todo) { const d = inCal(s); if (d) put(s, d); }
    todo = todo.filter(s => !results[s]);

    // 表里没有的再逐只问一次；撞上限流就停
    let stop = !token;
    const queue = [...todo];
    await Promise.all([0, 1, 2].map(async () => {
      while (queue.length) {
        const s = queue.shift(); let sure = false, d = null;
        if (!stop) try { d = await finnhub(s, today, to, token); sure = true; }
        catch (e) { if (e.status === 429) stop = true; errs.push(e.status ? e.message : why("Finnhub", e)); }
        if (d || sure || cal?.full) put(s, d);
        else if (good(saved[s])) results[s] = { date: saved[s].d };
        else results[s] = { date: null, error: [...new Set(errs)].join("；") || "上游没有返回数据" };
      }
    }));
  }
  await kv(writes);

  const failed = Object.values(results).some(r => r.error);
  res.setHeader("Cache-Control", failed ? "no-store" : "s-maxage=3600");
  return res.status(200).json(single ? results[syms[0]] : { results });
}
