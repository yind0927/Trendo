// Vercel serverless — 下一次财报日期
// GET /api/earnings?sym=NVDA        → { date, error? }
// GET /api/earnings?syms=NVDA,AMD   → { results: { NVDA: { date, error? } } }（一次最多 15 个）
//
// 来源：Finnhub 财报日历 → Yahoo calendarEvents。Finnhub 免费额度每分钟 60 次、与行情轮询
// 共用，持仓多时很容易撞 429，所以：
// ① 查到的结果（含「确实没有」）存 Redis 一天，当天再问不走上游；
// ② **「没查到」与「查询失败」分开**：失败带 error、不缓存，否则一次限流会被当成
//    「这只票没有财报」存上一天（旧版就是这么让日历整块变空的）；
// ③ 上游失败但存档里的日期还没过，就先返回存档。

const KEY = "trendo:earnings_v1";
const DAY = 86400000;
const etDay = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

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
async function yahoo(sym, today) {
  const r = await fetch(
    `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=calendarEvents`,
    { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
  const d = (await r.json()).quoteSummary?.result?.[0]?.calendarEvents?.earnings?.earningsDate || [];
  return d.map(x => etDay(x.raw * 1000)).filter(x => x >= today).sort()[0] || null;
}

export default async function handler(req, res) {
  const single = !req.query.syms;
  const syms = [...new Set(String(req.query.syms || req.query.sym || "").toUpperCase().split(",")
    .map(s => s.trim()).filter(s => /^[A-Z0-9.\-]{1,10}$/.test(s)))].slice(0, 15);
  if (!syms.length) return res.status(400).json({ error: "Missing sym" });

  const now = Date.now(), today = etDay(now), to = etDay(now + 365 * DAY);
  const token = process.env.FINNHUB_API_KEY;
  const [stored] = await kv([["HMGET", KEY, ...syms]]);
  const results = {}, writes = [];
  let limited = false;          // 撞上限流后这一批不再打 Finnhub

  const one = async (sym, raw) => {
    let old = null; try { old = raw ? JSON.parse(raw) : null; } catch (_) {}
    const oldOk = old && old.d && old.d >= today;
    if (old && now - old.at < DAY && (oldOk || !old.d)) { results[sym] = { date: old.d || null }; return; }
    const errs = []; let date = null, sure = false;
    if (!token) errs.push("未配置 FINNHUB_API_KEY");
    else if (limited) errs.push("Finnhub HTTP 429");
    else try { date = await finnhub(sym, today, to, token); sure = true; }
    catch (e) { if (e.status === 429) limited = true; errs.push(e.status ? e.message : `Finnhub ${e.name === "TimeoutError" ? "超时" : e.message}`); }
    if (!date) try { date = await yahoo(sym, today); if (date) sure = true; }
    catch (e) { errs.push(e.name === "TimeoutError" ? "Yahoo 超时" : e.message); }
    if (sure) { results[sym] = { date }; writes.push(["HSET", KEY, sym, JSON.stringify({ d: date, at: now })]); }
    else if (oldOk) results[sym] = { date: old.d };
    else results[sym] = { date: null, error: errs.join("；") || "上游没有返回数据" };
  };
  const queue = syms.map((s, i) => [s, Array.isArray(stored) ? stored[i] : null]);
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(...queue.shift()); }));
  await kv(writes);

  const failed = Object.values(results).some(r => r.error);
  res.setHeader("Cache-Control", failed ? "no-store" : "s-maxage=3600");
  return res.status(200).json(single ? results[syms[0]] : { results });
}
