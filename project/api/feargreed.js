// Vercel serverless — CNN Fear & Greed Index proxy (avoids browser CORS).
//
// 上游是 CNN 官网自用的非公开接口，随时可能拒绝或变慢。三层兜底：
// ① 完整浏览器请求头 + 两种地址各试一次；② 每次成功都把读数与日频历史存进 Redis；
// ③ 上游全失败时返回存档（带 stale / asOf / error，由页面如实标注），没有存档才报 502。

const BASE = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  "Origin": "https://www.cnn.com",
  "Referer": "https://www.cnn.com/markets/fear-and-greed",
};
const KEY = "trendo:fgi_last";
const KEEP_DAYS = 800;

async function kv(cmd) {
  const url = process.env.KV_REST_API_URL, token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  try {
    const r = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([cmd]),
      signal: AbortSignal.timeout(2000),
    });
    const [{ result }] = await r.json();
    return result ?? null;
  } catch (_) { return null; }
}

// 日期按美东转，不用 UTC：FGI 是美股交易日的读数，回放要与 VOO/VIX 逐日对齐，
// 与 api/history.js 的交易日口径保持一致。
function parseHistory(data) {
  const out = {};
  for (const p of data?.fear_and_greed_historical?.data || []) {
    if (typeof p?.x !== "number" || typeof p?.y !== "number") continue;
    out[new Date(p.x).toLocaleDateString("en-CA", { timeZone: "America/New_York" })] = Math.round(p.y);
  }
  return out;
}

async function pull(url) {
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  if (typeof data?.fear_and_greed?.score !== "number") throw new Error("unexpected format");
  return data;
}

export default async function handler(req, res) {
  // 带起始日期的地址是同一份数据的另一条路径，默认地址失败或没带历史时用它再试
  const yearAgo = new Date(Date.now() - 370 * 86400000).toISOString().slice(0, 10);
  const errs = [];
  let fg = null, history = {};
  for (const url of [BASE, `${BASE}/${yearAgo}`]) {
    try {
      const data = await pull(url);
      fg = fg || data.fear_and_greed;
      history = parseHistory(data);
      if (Object.keys(history).length > 30) break;
      errs.push("no history");
    } catch (e) { errs.push(e?.message || "failed"); }
  }

  let saved = null;
  try { saved = JSON.parse(await kv(["GET", KEY]) || "null"); } catch (_) {}
  // 新值覆盖旧值；上游缺历史或哪天缩短了窗口，已经存过的日子不会丢
  const merged = { ...(saved?.history || {}), ...history };
  const days = Object.keys(merged).sort().slice(-KEEP_DAYS);
  const all = days.length ? Object.fromEntries(days.map(d => [d, merged[d]])) : null;

  if (fg) {
    const body = {
      score: Math.round(fg.score), rating: fg.rating,
      prevScore: fg.previous_close != null ? Math.round(fg.previous_close) : null,
      history: all,
    };
    await kv(["SET", KEY, JSON.stringify({ ...body, asOf: new Date().toISOString() })]);
    if (!all) body.error = errs.join(" | ");
    res.setHeader("Cache-Control", all ? "s-maxage=1800, stale-while-revalidate=3600" : "s-maxage=60");
    return res.json(body);
  }
  const error = `CNN ${errs.join(" | ")}`;
  if (saved?.score != null) {
    res.setHeader("Cache-Control", "s-maxage=120");
    return res.json({ ...saved, prevScore: null, history: all, stale: true, error });
  }
  res.setHeader("Cache-Control", "no-store");
  res.status(502).json({ error });
}
