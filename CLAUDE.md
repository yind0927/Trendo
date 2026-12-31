# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## 如何使用本文件 / How This File Works

每次在此目录开启新的 Claude Code 对话，本文件会被自动读取作为上下文起点。
**开新对话前请确保本文件已更新到最新状态。**

---

## 项目概览

**Trendo** — 个人摆动交易仪表盘（Swing Trading Dashboard）。
- 中英文混合界面，面向中文用户
- Vercel 静态部署 + Serverless API，无构建步骤
- 所有源码在 `project/` 目录下
- GitHub 仓库：`https://github.com/yind0927/Trendo`

## 部署流程

```
git add <files>
git commit -m "描述"
git push -u origin main   # Vercel 自动触发部署，约30秒
```

本地预览：`cd project && vercel dev`（需安装 Vercel CLI）

版本标签：`git tag v7.5 -m "说明" && git push origin v7.5`

### ⚠️ 缓存破坏（每次改 desk.js / data.js 必做）

`index.html` 用 `?v=N` 查询串引用脚本：`<script src="desk.js?v=21">`。浏览器 HTTP 缓存和
Vercel CDN 边缘缓存按 URL 缓存，URL 不变就会一直返回旧 `desk.js`（即使逻辑已修复，用户清缓存
也未必命中这些层 → 旧代码继续跑，表现为 last 更新但 prevClose 卡在旧值）。**改动 JS 后，三处版本号
必须同步 +1**：
1. `index.html` 两个 `<script src="...?v=N">`
2. `sw.js` 顶部 `const CACHE = "trendo-vN"`
3. `sw.js` 的 `PRECACHE` 数组里 `/desk.js?v=N`、`/data.js?v=N`

`vercel.json` 已给 `/`、`/index.html`、`/sw.js` 设 `must-revalidate`，保证新版本号能被拉到。

---

## 文件结构

```
project/
  index.html      — 所有 CSS + HTML 结构（单文件，含内联 <style>）
  desk.js         — 所有渲染逻辑和交互（单 IIFE，约 1.7 万行）
  data.js         — 全局数据数组和配置（window.* 变量）
  sw.js           — Service Worker（PWA 自动更新）
  manifest.json   — PWA manifest
  api/
    quote.js           — 实时价格（每symbol并发 Finnhub实时last + Yahoo chart可靠prevClose，Yahoo query1→query2 失败重试 → Polygon日线序列兜底（非/prev：收盘后/prev返回当天bar会压平涨跌）；**prevClose来源链：Yahoo indicators.quote[0].close原始（未调整）收盘序列 + 开盘时段感知选bar——开盘中且今日bar未生成→bars[-1]（昨收），其余所有情况（今日bar已存在、或休市=盘前/周末）→bars[-2]，因为休市时last本身就是最近完成交易日的收盘价，涨跌必须参照其前一交易日（券商盘前/周末显示上一交易日涨跌）；Finnhub d.pc和Yahoo meta.previousClose均不用于prevClose：d.pc可能滞后数日；meta.previousClose被公司行动（分拆/特别股息）调整偏离券商值（INTC +8.82%虚高案例）**）
    history.js         — 历史日线数据（Yahoo Finance）
    holdings.js        — ETF 成分股静态数据（top 20，手动维护）
    earnings.js        — 财报日期（Finnhub → Yahoo 降级）
    feargreed.js       — CNN 恐慌贪婪指数代理。返回 `{score, rating, prevScore, history}`——`history` 是
                         `{"YYYY-MM-DD": 分数}` 的日频序列（约一年），供「建议走向」逐日回放；它一直躺在
                         CNN 那个 `graphdata` 端点的响应里（`fear_and_greed_historical.data`），v799 前被整个
                         丢掉了。日期按**美东**转（v594 的教训）。上游改结构时 `history` 退化为 null，不连累
                         另外三个字段。曾挂过 `?mode=rates` FRED 宏观利率分支，因 FRED 从 Vercel egress
                         不可达（连续三版都超时）已整块删除，不要再往这里加
    news.js            — 个股新闻
    stock-analysis.js  — 个股 AI 分析
    data.js            — 跨设备云同步（Upstash Redis）；**同一函数里还承载模拟仓存档的读写（`?archive=`/`?archives=`，v898）**；POST 时按blob是否含挂单维护 `trendo:order_keys` 注册表；**冲突判定用服务端单调版本号 `rev`、不是时钟**（v839）：客户端载荷带 `_baseRev`，与云端 `rev` 不等→409 不写；不带 `_baseRev` 的老客户端退回按 `savedAt` 拦旧盖新（v837）；跨天首次写入前把旧快照 LPUSH 进 `trendo:snap:<key>`（留 10 份/90 天），`?snaps=1` 列目录、`?snap=N` 取回
    order-check.js     — 模拟仓挂单后台成交 worker（扫描 `trendo:order_keys` → 读用户blob → 镜像客户端成交逻辑（市价/限价、部分/全部平仓、CC结算、calcTradingDays）→ **写回前重新 GET 一次，只覆盖 simHoldings/simClosed/simPending/simClosePending 四个字段并 `rev++`**（v839：此前整块写回函数开头读到的 data，期间别的设备推的期权/持仓记录会被几十秒前的旧副本抹掉，而且绕过 POST 闸门、还把 savedAt 刷新成"现在"）；客户端 visibilitychange 时按 rev 拉取接收成交结果
    market-summary.js  — 市场日报 AI 简报（Claude Sonnet 5.5，effort medium，含新闻+市场数据）
    holdings-brief.js  — 持仓分析 AI 简报（Claude Sonnet 5.5，effort medium，含个股新闻+市场环境）
    drawdown-context.js — 历史回撤情景分析（VOO/QQQ 近15年单日大跌后续走势统计 + Claude Sonnet 5.5 解读）
```

---

## 全局数据（data.js → window.*）

```js
window.HOLDINGS          // 真实现持仓 []
window.CLOSED_POSITIONS  // 真实已平仓 []
window.SIM_HOLDINGS      // 模拟现持仓 []
window.SIM_CLOSED        // 模拟已平仓 []
window.SIM_PENDING       // 模拟挂单队列 []
window.REAL_OPTIONS      // 期权仓位 []（CSP/CC 卖方，手动记录模型）— Options 页唯一数据源
                         //   模拟期权（SIM_OPTIONS）已整体删除：全局变量、localStorage
                         //   键、云同步字段、服务端种子数据全部移除，不要再加回来
window.SIM_TOMBSTONES    // 删除墓碑 []（防止云同步把刚删的模拟仓/挂单捞回来）
window.CYCLE_CHECK       // 周期系统分析 { items, log, history, confirmedPhase, confirmedAt }
window.MODEL_PICKS       // 模型选股 []
window.WATCHLIST         // 自选股 []
window.ERROR_TAGS        // 错误标签（Analytics）
window.EVENTS            // 事件记录（Analytics）
window.progressBucket    // 双轴状态判断（见下）
window.isNearStopPick    // 「近止损」筛选口径：回撤 ≥ NEAR_STOP_DD_PCT(5)%
```

### 持仓对象字段（Holding）

```js
{
  sym, name, kind,          // kind: "equity" | "etf" | "crypto"
  cost, last, prevClose,    // 入场价、最新价、昨收
  qty, size,                // 数量、占仓比% (cost*qty/notional*100)
  stop, target,             // 止损、止盈
  entry,                    // 入场日期 "YYYY-MM-DD"
  pnlDollar, pnlPct,        // 浮盈亏金额、浮盈亏百分比
  risk1R, rMult,            // 1R风险额、R倍数
  days,                     // 持仓天数
  earnings, holdEarn,       // 财报日期、是否持有过财报
  spark,                    // 价格历史数组（用于sparkline）
  // 注意：没有 status 字段。状态一律由 progressBucket(h) 实时算，不落盘。
  bx: {                     // BX趋势评分
    dailyBars,              // "0-5" 格式
    weekly, monthly,        // 周线/月线评分
    sector: { name, color, score, slope, slopeDir },
    overall: { score, slope, slopeDir }
  },
  setup, thesis,            // 交易计划描述
  journalNote,              // 日志备注
  cc,                       // Covered Call 权利金记录 [{ id, date, total(总额) }]
                            // ccNet(h)=累计权利金，ccAdjCost(h)=cost−ccNet/qty（h.cost 不变）
                            // 浮盈亏 pnlDollar/pnlPct 含权利金；全平时结入 pnlFinal；
                            // 部分平仓记录不带 cc（留在剩余仓位上）；R倍数/止损/**盈利保护**
                            // 仍基于原始成本 h.cost——权利金是另一笔独立收入，不在价格路径上
                            // 抽屉「入场成本」那一格显示 `$原始 → cc$调整后`：可编辑的必须是原始值，
                            // 否则一回车就把调整后的价写回 h.cost、把基准搞坏
}
```

### 已平仓额外字段

```js
{ ...holding, closedAt, closePrice, pnlFinal }
```

**日期一律按本地自然日解析**：`"YYYY-MM-DD"` 交给 `new Date()` 会按 UTC 解析，美洲负时区格式化时整体回退一天。`fmt.date()` 与 `parseLocalDate()` 都已逐字段解析，新写日期展示时别再直接 `new Date(isoDateString)`。

### 挂单对象字段（SIM_PENDING）

```js
{
  id,           // Date.now().toString(36) 唯一ID
  sym, name, kind, qty, stop, target,
  orderType,    // "market" | "limit"
  limitPrice,   // 限价单触发价（market时为null）
  entryDate,    // "YYYY-MM-DD"
  earnings,
  createdAt,    // ISO时间戳
  bx,           // 默认BX对象
}
```

---

## localStorage 键名

**新增键必须同步四处**：`saveLocalOnly()` + `loadFromStorage()` + `applyCloudData()` + `_buildSyncPayload()`
（会被 `applyCloudData` 整块替换的数组还要数进 `syncOnStartup()` 的 `localTotal`）

```
# 持仓与交易
trendo_v4_holdings / trendo_v4_closed / trendo_v4_notional
trendo_v4_sim_holdings / trendo_v4_sim_closed / trendo_v4_sim_notional
trendo_v4_sim_pending / trendo_v4_sim_close_pending
trendo_v4_sim_tombstones     → SIM_TOMBSTONES[]（删除墓碑，30天过期/上限200）
                               类型：rh 真实持仓 / rc 真实已平仓 / h 模拟持仓 / sc 模拟已平仓 /
                               o 挂单 / p 期权。**「撤回平仓」也算删除，同样要立墓碑**
trendo_v4_sim_epoch          → 模拟仓「纪元」（数字，存档并重置时换更大的）。云端 blob 同名字段 `simEpoch`，
                               **旧纪元的模拟仓数据一律不许覆盖/并回新纪元**，见「模拟仓存档」一节
trendo_v4_watchlist / trendo_v4_model_picks
trendo_v4_real_options
trendo_v4_cycle_check        → CYCLE_CHECK（周期系统分析：items/log/history/confirmedPhase）
trendo_v4_daily_pnl / trendo_v4_analysis_hist
trendo_v4_rev                → 云端版本号（服务端单调递增）。**冲突判定的主依据**，与设备时钟无关；
                               纯拉取时与 savedAt 一起采用云端的值，见 v839
trendo_v4_savedAt            → ISO时间戳（只用于展示与老客户端兜底；派生写入不推高它，见 v837；
                               **纯拉取也不再推高**——它曾让"只是打开过 app"的设备显得更新，v839）
trendo_v4_clock_skew         → 本机时钟相对云端的只增偏移（ms），nowStamp() 生成时间戳时加上
trendo_v4_dirty              → 「有改动还没被云端确认」的落盘标志（v845）。saveToStorage() 置位、
                               **只在 fetch 推送 200 时**清除；拉取分支据它决定是否把本地独有的
                               记录并回云端版本，否则离线记的那一笔会被整块覆盖抹掉
trendo_sync_key              → 云同步密钥

# 简报缓存（按北京 09:30 / 21:30 两档 slot，跨档失效）
trendo_brief_v1_market / trendo_brief_v1_holdings / trendo_drawdown_v2
trendo_brief_collapsed / trendo_holdings_brief_collapsed / trendo_drawdown_collapsed

# 折叠与视图状态（不进云同步）
trendo_cyc_open              → 周期系统分析展开状态
trendo_mkp_tr_open           → 阶段周期卡「阶段转换」展开状态（key 由 data-mkp-fold 拼出）
trendo_mkp_adv_open          → 周期分析卡「建议切换」展开状态（同上，wireMarketFolds 通用）
trendo_mkp_adv-rules_open    → 周期分析卡「全部状态与规则」展开状态（v804，与上面一条各自独立不联动）
                                （原 trendo_mkp_adv-defs_open「状态说明」小节的 key，v805 随该小节删除已作废）
trendo_holdings_view / trendo_sim_holdings_view / trendo_sim_tradelog_collapsed
trendo_last_page             → 上次打开的页（journal/watchlist 自动迁移为 inspirations）
trendo_mv_stats_v2           → 波动画像按 symbol 缓存的**统计值**（不是原始日线），按本地自然日失效、上限 12 个标的
                               （v1 存的是未按成立日裁剪的旧统计值，已作废并在脚本加载时一次性删除）
                               （`trendo_mv_recent`「最近分析过的代码」已随那排 chip 一并删除、不再写入，
                                 本地残留在脚本加载时一次性清掉——分析过的代码不保存）
trendo_rvw_* / trendo_mkp_*

# 峰值记录（回撤计算）
trendo_real_month_peak / trendo_real_closed_lifetime_peak
trendo_sim_month_peak / trendo_sim_closed_lifetime_peak

# 偏好与缓存
trendo_ui_theme / trendo_ui_density / trendo_ui_font / trendo_ui_hue / trendo_ui_tape
trendo_risk_pct / trendo_refresh_interval
trendo_earnings_cache_v1 / trendo_etf_dist_v1 / trendo_etf_dist_v2 / trendo_etf_dist_v3（v903 起用 v3：观察列表换了标的）
```

---

## 核心逻辑

### progressBucket(h) — 双轴状态判断

```js
// 亏损区（last < cost）：按接近止损程度分两档
lp = (cost - last) / (cost - stop)
lp < 0.50 → "Pullback"    // 回调 浅红色 oklch(0.76 0.13 18)
lp >= 0.50 → "Near Stop"  // 近止损 深红色 oklch(0.58 0.23 18)

// 盈利区：按目标完成度分四档
pp = (last - cost) / (target - cost)
pp < 0.25 → "Early"        // 初期 orange
pp < 0.60 → "Midway"       // 中期 warn/yellow
pp < 0.90 → "On Track"     // 进行中 accent/teal
pp >= 0.90 → "Near Target" // 近止盈 green
```

### recomputeHolding(h, notional)

每次价格更新后调用，重算 pnlDollar / pnlPct / risk1R / rMult / days。
注意：qty 由 size 反推（`qty = round(size/100 * notional / cost)`）。
`h.days` 由 `calcTradingDays(h.entry)` 实时更新（美股交易日，不含周末和10个美股假日）。

**重算时机**：`fetchPrices()` 只在报价**改变**价格时才重算，所以启动时（`loadFromStorage()` 之后）
与云同步落地时（`applyCloudData()`）各对全部持仓重算一次。启动那次**只改内存、不落盘**——
落盘会推高 `savedAt`，让本地旧数据压过更新的云端副本。

### 盈利保护（MFE Profit Protection，`recomputeHolding` 内，v806 重写，v807 改为只认收盘价）

填了入场 ATR（`h.entryATR`）的持仓才计算：
```js
settledClose = (非 crypto && !isUSMarketOpen()) ? last : 0      // 休市时 last 就是最近一根收盘
ppPeak   = max(ppPeak, peakPrice(日线收盘最高), settledClose, cost)   // 单调、落盘，只含收盘价
mfe      = ppPeak − cost
ppActive = mfe ≥ 2 × entryATR
ppPrice  = cost + PP_KEEP(0.6) × mfe          // 仅激活时存在；跌破 = last < ppPrice（跌破仍按实时价判）
ppBasis  = `close|${cost}|${entryATR}`        // 变了（加仓/编辑入场/改 ATR）→ ppPeak 从零重算
```
- **峰值只用收盘价（v807）**：盘中实时价不进峰值，盘中冲高又回落不会把保护价顶上去；
  crypto 没有「收盘」时段，完全只认日线收盘（`fetchPeakPrices` 按 `-USD` 拉，v807 前 crypto 被跳过、
  只能靠从来只有一个元素的 `spark`）。`h.spark` 不再参与峰值。
- **保护价由峰值推导，不再单独棘轮**（v806）。两者恒满足「入场价 + 60% MFE」，轴上保护价线恒在 60%。
- basis 带 `close|` 前缀：v807 升级时所有持仓按收盘价从零重算一次，**此前被盘中高点抬高过的保护价会回落**——
  这是有意的（v806 的「反推峰值、升级不降级」迁移已删除，因为它会把盘中高点永久保留下来）。
- 成本基准用 `h.cost`，不用 CC 调整后成本——与 R 倍数/止损同一口径。**记一笔权利金不会动这里的
  任何数**（`ppBasis` 只含 `h.cost` 与 `entryATR`，峰值不重置、保护价不移动、出场效率不变）。
  这是有意的：保护价量的是「价格涨上去之后回吐了多少」，权利金是另一笔独立收入、不在这条价格
  路径上。若改用调整后成本，峰值涨幅会凭空变大、保护价反而**下移**、出场效率被**抬高**——等于
  记一笔权利金就把「我拿住了峰值的百分之几」改掉了。有权利金时卡片上会出现一行 `.pp-cc-note`
  说明用的是哪个价，因为抽屉上方的「入场成本」这时显示的是调整后价，同一个词一屏里指两个数。
- **改了成本/止损之后要刷新这一块**：`refreshDrawerPP(h, isSim)` 是价格轮询（`syncDrawerLive`）与
  手动编辑（`wireDrawerEdits` 的 blur）共用的就地重渲染。改成本会让 `ppBasis` 变、峰值从零重算、
  保护价跟着变；blur 处理器早先没调它，卡片上会留着上一个成本算出的保护价——那是个止损信号。
- 抽屉峰值来源标注：等于日线最高 →「第N天收盘」；高于它（休市后的最新一根）→「最新收盘」；无日线 →「待日线数据」。

### fetchPrices()

- 每30秒执行一次
- 合并 `[...SIM_HOLDINGS, ...HOLDINGS, ...SIM_PENDING]` 的 symbol
- 调用 `/api/quote?stocks=...&crypto=...`，上限50个股票symbol
- 收到价格后：
  1. 更新已有持仓的 last/prevClose，调用 recomputeHolding
  2. **检查 SIM_PENDING**（仅美股开盘时段 `isUSMarketOpen()`）：市价单直接成交；限价单在 price ≤ limitPrice 时成交
  3. **检查 SIM_CLOSE_PENDING**（仅美股开盘时段）：市价单直接平仓；限价单在 price ≥ limitPrice 时平仓
  4. 成交的挂单从队列移除，结果写入持仓/已平仓

### isUSMarketOpen() / etNow()

按**美东挂钟** 9:30–16:00 判定，夏令时自动跟随，不维护偏移表。
固定 UTC 窗口的旧写法会把夏令时的盘后一小时、冬令时的盘前一小时误判为开盘。

```js
// etNow() 用 Intl.DateTimeFormat 取真实美东日期/星期/时分（hour 在午夜给 "24"，已归一到 0）
function isUSMarketOpen() {
  const et = etNow();                       // Intl 不可用时退回旧的 UTC 近似
  if (et.dow === 0 || et.dow === 6) return false;
  if (et.mins < 9 * 60 + 30 || et.mins >= 16 * 60) return false;
  if (usMarketHolidays(+et.date.slice(0, 4)).includes(et.date)) return false;
  return true;
}
```
`api/order-check.js` 里有同款门控，改动时两边要一起改。

### calcTradingDays(entryStr, endStr?)

计算美股交易日数（排除周末和10个美股假日）。
- 从入场日**次日**开始计算第1个交易日
- 结束日：若传入 `endStr` 用平仓日；否则用最后已收盘交易日（UTC 20:00前用昨天，之后用今天，再向前跳过周末/假日）
- 用于 `recomputeHolding`（开仓实时更新）、`drawerHTML`（抽屉展示）、`closePosition`（平仓记录）

### getLastTradingDayStr()

返回最近已收盘美股交易日的 `"YYYY-MM-DD"` 字符串。
- UTC 20:00 前（美东4pm前）：今天未收盘，取昨天
- 向前跳过周末和节假日
- **用于今日盈亏基准判断**：`h.entry >= getLastTradingDayStr()` 时用入场价（cost）作基准，否则用 prevClose

### groupTrades(closedArr)

将 `CLOSED_POSITIONS` 按 `sym + entry + cost` 分组，合并同一交易的多次减仓记录为一笔交易。
```js
// 返回数组，每项包含：
// pnlFinal: 所有减仓 pnlFinal 之和
// closedAt: 最晚的 closedAt
// qty:      所有减仓 qty 之和
// rMult:    totalPnl / (cost - stop) / totalQty 重新计算
// days:     calcTradingDays(entry, lastClosedAt)
```
**用于**：`renderBottom()` 胜率、Journal 统计栏、月份分组统计、`renderAnalytics()` 所有指标、`exitQualityHTML()` 出场效率。
P&L 日历仍使用原始 `CLOSED_POSITIONS`（每次平仓事件显示在对应日期）。

### closePosition(sym, closePrice, closeDate, closeQty)

- closeQty < pos.qty → 部分平仓：创建已平仓记录 + 减少现有qty + recompute
- closeQty >= pos.qty → 全部平仓：splice 出持仓，push 到 CLOSED_POSITIONS

---

## 页面结构（switchPage）

```
desk         → main + #desk-view（默认主页，持仓表格 + 持仓总结 6 卡）
sim          → #sim-view（模拟仓）
market       → #market-view（三轴模型 + VIX/VXN + FGI/RSI + **市场宽度（v847）** + 距下一状态 + 周期分析 + VOO和VIX周期(原「阶段周期」，v805更名) + 周期系统分析 + 板块轮动）
analytics    → #analytics-view（复盘概览 + 收益与盈亏 + 出场质量 + P&L日历/周几分布）
inspirations → #inspirations-view（子tab：复盘 Journal / 准备 Preparation；Preparation 内含 AI 分析 + 波动画像 + 自选列表）
options      → #options-view（只有实盘一个面板，`REAL_OPTIONS`）
```
旧的 `journal` / `watchlist` 两页已合并进 inspirations，`trendo_last_page` 里的旧值会自动迁移。

### 页面标题格式（v7.1 统一）

所有页面使用双语标题 `.page-title`：
```html
<div class="page-title">
  <span class="page-title-en">English</span>
  <span class="page-title-zh">中文</span>
</div>
```
CSS：`.page-title-en` 20px 700粗体，`.page-title-zh` 13px pill形状边框。
- **注意**：Journal 和 Preparation 使用 `journal-topbar` 作为布局容器（含 padding），不用 `page-header`。

### 手机端 Tab Bar

```
Dashboard / Simulation / Market / Analytics / Inspirations(💡) / Options(◎)
```

---

## 筛选器设计

每个表格有两组静态 HTML chips，通过 `style.display` 切换：

**真实持仓（#filters-open / #filters-closed）**
- Open tab: `data-filter` → all / equity / etf / crypto / risk / target
- `risk`（近止损）= `isNearStopPick(h)`：**从入场价回撤 ≥5%**（CC 权利金调整后成本为准），
  不是 `progressBucket` 的 Pullback+Near Stop——那个口径等于「所有在亏的」。
  筛选与计数共四处（真实/模拟 × 筛选/计数）+ Dashboard「总风险敞口」卡的 sub 都用同一个函数。
- `target`（近止盈）仍按 `progressBucket(h) === "Near Target"`
- Closed tab: `data-filter-closed` → all / profit / loss

**模拟仓（#sim-filters-open / #sim-filters-closed）**
- Open tab: `data-simfilter` → all / equity / etf / crypto / risk / target
- Closed tab: `data-simfilter-closed` → all / profit / loss

Closed tab 按 `pnlFinal ?? pnlDollar` 判断盈利/亏损。

**列的页签可见性**：`COLS` 上的 `closedHide`（仅持仓中出现，如止损/止盈）与 `openHide`（仅已平仓出现，如平仓日期）由 `visTableCols(isClosed)` 一处处理，现持仓与模拟仓两张表共用；新增这类列时记得同步 `COL_WEIGHT`（colgroup 宽度）与手机端 `.closed-tab` 的 `min-width`。

---

## 三轴市场模型（Market 页，v7.8）

取代旧版"单一 VIX 瀑布"作为主推荐。核心理念：**VIX 管"开多少(仓位)"，趋势管"哪个方向"，情绪极端(FGI/RSI)管"何时止盈/反向"**，三轴独立评分后合并，避免单指标在周期边界给出自相矛盾信号。

```js
// 轴A 方向（趋势）getDirectionAxis(price, ma50, ma200) → 决定 eligible（做多资格）
//   顺风: price > 50MA > 200MA          eligible=true
//   逆风: 50/200死叉 或 price < 200MA    eligible=false（无论 VIX 多低都禁新多仓）
//   中性: 均线间回调                      eligible=true
// 轴B 风险容量（VIX）getRiskAxis(vix) → posMax + 止损宽度（只管"多少"）
//   <15→100% · 15-20→75% · 20-30→50% · ≥30→25%
// 轴C 情绪（FGI+RSI）getSentimentAxis(fg, rsi, vixTrend) → tilt 倾斜
//   过热 FGI>75||RSI>72 → trim（减仓）   偏热 FGI≥60||RSI≥65 → hold
//   偏冷 FGI<40||RSI<45 → scale（小幅加） 极端恐惧 FGI<25&&RSI<38 → accumulate（分批进，等VIX回落）
// combineAxes(dir,risk,sent) → { id, headline, state, emoji, color, detail } 综合建议
//   headline 说「怎么做」（防守/止盈/兑现/布局/分批参与/保持持仓/正常配置，共 7 档——
//   旧文档这里漏过"兑现"，注意 trim 与 cooldown 是两个不同分支，别看错成一档）
//   state 说「为什么」（趋势逆风/极端过热/恐慌降温期/恐慌积累/情绪偏冷/情绪偏热/趋势顺风）
//   方向逆风=闸门（禁新仓）> 情绪过热=止盈倾斜 > 恐慌降温=兑现倾斜 > 加仓倾斜 > 正常进攻
```

- `buildAxes({price,ma50,ma200,vix,fg,rsi,vixTrend})` 在 `fetchMarketData` 中调用，结果传入 `renderMarket(data.axes)`。
- `mkAxesHTML(axes)` 渲染：综合建议横幅 + 三轴卡片（方向/风险容量/情绪）。
- `combined.id`（defense/trim/cooldown/accumulate/scale/hold/normal）是**稳定标识**，专供周期分析卡色带分段。
  `headline` 是给人读的文案、改过多版，拿它当分段键会让文案一改历史就碎成两段——别这么干。
- **颜色（v803）**：`trim`(止盈) 与 `cooldown`(兑现) 此前共用 `var(--orange)`，横幅/图例/色带里读不出区别——
  两者触发条件、紧迫程度都不同（止盈=情绪过热主动减仓，兑现=VIX 从恐慌回落后了结，更从容）。`cooldown`
  改用调色板里另一个未被 `combineAxes` 占用的色相 `var(--blue)`（`getSentimentAxis` 里同名的情绪轴状态
  一并改色，避免情绪轴卡片跟横幅对不上颜色），emoji 从 🟠 改 🔷（与 `scale`(分批参与) 的 🔵 也不再撞色）。
- **颜色（v804）**：`accumulate`(布局) 与 `normal`(正常配置) 此前同样共用 `var(--up)` + 🟢——同一个问题，
  只是这次没有直接体现在横幅/色带里（两者出现在色带上时颜色相同，读不出这段时间到底是「恐慌区主动
  买入」还是「顺风区默认基线」）。`normal` 当时改用 `var(--neutral)`（灰）+ emoji ⚪，语义上说得通——
  "正常配置"就是没有特殊信号、按计划走。`accumulate` 保持 `var(--up)` + 🟢 不变（它确实是一个主动买入
  的看多信号，绿色语义贴切）。
- **颜色（v805）**：用户指定「正常配置」改用**浅蓝色**——新增调色板 token `var(--skyblue)`（比既有
  `var(--blue)` 更淡更亮，两者拉开区分度；`var(--blue)` 已被 v803 的 `cooldown`(兑现) 占用，不能再借），
  取代 v804 的灰色方案；emoji 同步从 ⚪ 改为 🔹（与「兑现」的 🔷、「分批参与」的 🔵 都不撞形）。
  **颜色单一来源**：`combineAxes` 返回对象的 `color`/`emoji` 字段是唯一定义处，顶部综合建议横幅
  （`mkAxesHTML`）、周期分析卡的色带/图例/全部状态与规则（`mkAdviceHTML`）全部直接读同一个对象，
  因此"周期分析卡颜色需要和综合建议对齐"这条要求是**结构性保证**——只要改的是 `combineAxes` 本身，
  两处永远同步，不需要在第二个地方再维护一份映射。`getSentimentAxis` 里没有与 `normal` 直接对应的
  同名状态可同步（它是 `combineAxes` 的默认兜底分支，不来自某个单一的 `sent.tilt` 值）。
- **颜色与图标（v809，取代上面 v803–v805 的逐个修补）**：7 档状态色改为专用 token `--adv-defense / -trim /
  -cooldown / -accumulate / -scale / -hold / -normal`（`index.html` 顶部，暗/亮主题各一套），按 OKLab 距离选定，
  两两最小距离 0.108（旧配色 0.076，最近的一对正是分批参与(teal)/正常配置(skyblue)）。分批参与 v809 先改紫色、
  v810 按用户选择改为**深青绿**（185°，夹在布局绿与正常配置浅蓝之间＝温和买入，与浅蓝靠明度拉开，OKLab 距离 0.193/0.163），
  兑现改为靛蓝，保持持仓略偏黄。**不再借用 `--accent`**——它的色相随用户主题设置变，状态色不能跟着变。
  图标统一为同尺寸圆点 `advDot(color)`（`.adv-dot`），`emoji` 字段整体删除（emoji 形状不一、颜色与 token 对不上）。
  **情绪轴状态色 = 它在综合建议里对应那一档的颜色**（过热→止盈、降温→兑现、偏热→保持持仓、极端恐惧→布局、
  偏冷→分批参与、中性→正常配置）。新增状态或改色只改 `--adv-*` token 与 `combineAxes`/`ADVICE_RULES`/
  `getSentimentAxis` 里对应的 `var(--adv-x)` 引用。

### 市场宽度（`buildBreadth` / `mkBreadthHTML`，v847；v850 纯 RSP vs VOO；v851 全 EMA50；v852 六阶段）

位置：「结构与切换」分区内，排在「离下一阶段」之后（v863 对调）。**信息卡，未接入 `combineAxes`**（阶段没在真实长历史上验证过，不给决策权）。

- **只比较 RSP（等权）与 VOO（市值加权）**。曾掺入过 VOO-vs-EMA50 的 2×2、QQQE÷QQQ 行、60 日变化分位、迷你图，全部因口径混杂/不增加判断而删，别加回来。
- **用实时价（v853，推翻 v852 的「取已收盘」）**：VOO 用 `vooLive`，RSP 的报价并进 `fetchMarketData` 已有的 `/api/quote` 符号列表（不新增请求）。最后一根历史 bar 是今天盘中那根 → 用实时价替换它；开盘中但历史还没有今天那根 → 追加一点；休市或任一腿报价缺失 → 退回最近收盘并在页脚如实标注。比值 = RSP实时÷VOO实时 对调整后比值的 EMA50。Market 页其余部分（横幅/三轴/离触发还差多少/距下一状态）同为实时价，口径因此一致；仅两张回放卡只用已收盘。VOO 格与「离触发还差多少」的 EMA 基数仍有细微差（后者的 EMA 含历史里那根盘中 bar）。
- **数据来源**：零新增请求，取自 `fetchMarketData` 已发的 `/api/history`。VOO、RSP 各自的「距 50 日 EMA」用**裸收盘价**（与方向轴同一份 VOO 序列）；比值 RSP÷VOO 用分红调整后收盘（避免股息率差造成每年约 0.3 点漂移），缺失才退回裸价。
- **六个阶段，无状态、互斥、覆盖全部组合**（`BREADTH_STATES`）：VOO 上/下 × RSP 上/下 × 比值对 EMA50 的偏离（±`BREADTH_EDGE`=0.5% 死区）。
  - 两者都在上方：比值 >+0.5% **全面扩张** / ±0.5% 以内 **温和扩张** / <−0.5% **大票领涨**；
  - VOO 上、RSP 下：**宽度较差**；VOO 下、RSP 下：**全面收缩**；VOO 下、RSP 上：**宽度修复**（等权先于大盘企稳）。
  - 比值就是 RSP÷VOO，所以只有 VOO、RSP 两个独立维度，比值只在「两者都在上方」时细分。**死区只用在比值**；VOO、RSP 按正负号判上下，任一条线距自己均线 <0.5% 时卡上提示「阶段很容易翻面」（否则死区外加死区会出现无定义的格子）。
  - 阶段是此刻的快照，**不是依次发生的时间顺序**；「宽度修复」的严格含义（之前在收缩）需要历史记忆，这里用「RSP 先站上、VOO 还在下」近似。
- **阶段色带（v862）**：三格指标下方有一条 200 个已收盘交易日的六阶段回放（`buildBreadthHistory`，判定与 `breadthLeg` 同一套，`stageOf`），复用周期分析卡的 `.mkp-*` 色带/图例/折叠 DOM，颜色沿用 `BREADTH_STATES[].color`（没另做专用色；`--accent` 随主题色变，「温和扩张」与「全面扩张」可能偏近）。头部显示实时阶段，天数走 `heldOf`（实时≠回放末段时写「今日切换 · 待收盘确认」+ `.mkp-pending`）；「阶段转换」折叠默认收起（`trendo_mkp_breadth-tr_open`），短于 `BREADTH_MIN_SEG`(3) 日的段只计数不列。VOO/RSP 的上下边界没有死区，贴着均线时色带会碎——不平滑，次数印在摘要里。用今天的规则回放历史，不是当时屏幕上显示过的。零新增请求。
- 三格指标＝RSP / VOO / RSP÷VOO 各自距 50 日 EMA。「各种状态解析」折叠块默认折叠（key `trendo_mkp_breadth-rules_open`，`"1"` 才展开），6 行：条件 + 含义。
- 缺 RSP 数据时如实写「暂不可用」。数据不足 80 个对齐交易日不判定。**未用真实长历史验证过各阶段的前瞻意义**（环境连不上 Yahoo）。

### 距下一状态（`buildNextStates` / `mkNextStateHTML`，v808；v823 改为按概率排序）

位置：Market 页 FGI/RSI 指标行之后、「市场模型详情」折叠块之前。回答「离相邻哪一档最近、要变多少」。
- **算法**：对 VOO 价格（越 EMA50/EMA200）、EMA50（越 EMA200）、VIX（15/20/30/50）、FGI（25/40/60/75）、
  RSI（38/45/65/72）各沿两个方向找最近的阈值，把越线后的值**代回 `combineAxes`**，只保留会改变综合建议的那条。
  判定顺序因此天然正确（方向逆风时情绪阈值一条不列），不需要另维护一份规则。VIX 上行越线时同步抬高 `vix60Max`。
- **排序键 = `${NEXT_HORIZON}` 日内概率**（v823，取代此前的 σ 距离升序）。`nextProb` 把该序列切成**全部重叠的
  20 交易日窗口**，`P = 其中「窗口内任意一天达到过这段距离」的占比`，按 P 降序。价格与 VIX 按**相对**变动（乘性
  尺度），均线差与 FGI/RSI 按绝对点数（0–100 封顶）。窗口少于 `NEXT_MIN_WIN`(30) 不报概率、显示 `—` 并沉到最后，
  组内退回 σ 排序。**趋势因此进了排序**——这正是改它的原因：σ 距离方向盲，一条逆着漂移只差 0.5σ 的线会排在顺着漂移
  差 1.5σ 的线前面，而后者明显更可能先到。
  - **「窗口内任意一天」不是「第 20 天的终值」**（v824 修正）：列名写的是「20 日内」、注脚写的是「达到过」，而只看
    终值会把「第 10 天越过、第 20 天又回来」整个漏掉，系统性低估。实测同一条 RSI 线 19% → 27%。
- **两项同时（`nextProbJoint`，v824）**：7 档里「布局」的条件带「且」（VIX ≥ 30 **或** FGI < 25 **且** RSI < 38），
  而「每行只动一项」的规则会把这类状态**整个藏掉**——FGI 单独跌到 25 不够（RSI 还在 38 上方）、RSI 单独跌到 38 也
  不够，两条都因「不改变建议」被过滤，布局只剩 VIX→30 那条远得没概率的路。用户实测 FGI 28 / RSI 47.2 时正是如此。
  - **只在两条腿各自单独都不改变建议时才生成**（`run(a).id === now.id && run(b).id === now.id`）。任一条单独已经翻了
    状态的话，单项那边早列过了，再配第二条只是换个落点——不加这道闸，防守场景会冒出「EMA50 上穿 + RSI 跌破 72」
    这类组合噪声（首轮实测抓到）。
  - 概率要求**同一天两边都成立**，不是「窗口内各自分别达到过」；两条序列先按日期取交集逐日对齐（FGI 与 VOO 的
    交易日并不总是一一对应），所以 `ser` 的每一项都要带 `{v, d}`。
  - **脱离「或」条件天然就是「且」**：情绪偏冷 = `FGI<40 || RSI<45`，要回到正常配置必须两项同时抬上去——这类
    两项同时行是对的，不是噪声。
  - **刻意不用「正态 + 60 日漂移」的首次穿越公式**：VIX 右偏、FGI/RSI 均值回复且封顶，把 60 日漂移线性外推 20 天
    比原来那把 σ 尺子更糟。经验分布同时带着真实漂移与真实厚尾。
  - **两条如实写在卡片上的局限**：①**不看当前水位**，是无条件基准率——均值回复的指标停在极端位置时，真实回归概率
    高于基准率；②窗口互相重叠，独立样本远少于样本个数。
  - **概率按当前水位条件化**（v827）：只数「起点水位跟今天差不多」的窗口。FGI/RSI/VIX 三条做（`cond: true`，
    带宽 FGI/RSI ±5 点、VIX ±20%，样本不够按 1×→2×→3× 逐级放宽，仍不够才退回无条件并在 `title` 里如实标出）；
    **价格与均线差不做**——价格没有「正常水位」，按水位分组等于按年代分组。
  - **显示只分三档**（v828）：≥40% 较可能 / 10–40% 可能 / <10% 不太可能。重叠窗口的独立样本只有
    `窗口数 ÷ 20` 个，标准误约 ±14pp，两位数百分比是假精度。精确值、样本量、用的哪种口径全退到每行的 `title`。
    **最低档刻意不叫「基本不会」**：10% 的事在 20 个交易日里是 11 次碰上 1 次，把它说成「不会」等于帮读者把一个
    真实风险划掉；宁可对那些真正 0/380 的行说得保守，也不对 9% 的行说得太满。
  - **为什么是概率不是 σ 距离**（v825 复核结论）：①σ **方向盲**，而排序键必须含方向；②σ **没法表达「两项同时」**——两条腿的
    σ 相加没有意义，概率可以直接数「同一天两边都成立的窗口」；③σ 唯一的长处「不假设分布」已经由「现值 → 阈值」列承担
    （`28 → 25 −3` 比 `10×日波动` 更直接）；④两者并排会制造矛盾感（10× 排在 4.1× 前面像是排错了）。
    `nextSigma` 因此**只保留一个用途：概率打平时的排序兜底**——跨指标比 FGI 点数和美元没意义，σ 归一化后才可比。不显示、不删。
    警示高亮在概率列（≥30%）。全部取自已拉到的序列，无额外请求。
  - **注脚是两句、两行**（v825 回到 v816 之前的形态）：第一句说「只列会改变综合建议的阈值、被更高优先级挡住的不列」，
    第二句给概率口径 + 「不看当前水位的基准率，不是预测」+ 「需同时」的含义。更细的方法论局限（均值回复的指标停在
    极端位置时偏差方向、窗口互相重叠独立样本更少）移到概率列**表头的 `title`**——卡片上不再占行。
    **往这张卡加说明文字之前先想清楚**：它连着三版都在被要求压缩。
  - **无条件基准率的偏差方向是反的**（v826 发现、v827 修掉；合成 OU 序列 20 万天实测）：
    FGI/RSI/VIX 都是均值回复且封顶的，指标停在**低位**时——继续往下跌 3 点的真实概率 54.4% vs 基准率 80.7%
    （基准率**高估 26pp**），而往均值方向涨回 12 点的真实概率 92.2% vs 基准率 44.9%（基准率**低估 47pp**）。
    也就是说：**朝极端走的那几行被系统性高估、朝均值回的那几行被系统性低估**，而两者恰好会同时出现在同一张卡上，
    所以连排序都可能是反的。这是这张卡目前最大的已知缺陷，`title` 里如实写明。
  - **「顺势 / 逆势」标注已在 v827 删除，不要加回来**：它声称「近期漂移同向的，同等距离下更可能先到」，而合成 OU
    序列实测（**控制住水位后**）恰好相反——近 20 日在往下漂时再跌 6 点的概率 62.7%/71.6%，往上漂时反而 79.1%/83.0%。
    均值回复序列里「最近在跌」让继续跌更**难**，这个标签对 FGI/RSI/VIX 三条都是反的。水位条件化已经把它想表达的
    东西用对的方式接管了。
- 每行假设只有这一项在变。头部显示当前状态 + 已持续交易日 + 本窗口内同状态此前各段的中位时长（取自周期分析回放）；
  回放末段与实时状态不是同一档时改写「今日切换 · 待收盘确认」（v833，此前整块不显示，读者看不出是刚切换还是少了一块）；
  天数按**已收盘交易日**计，盘中那根未走完的今天不计入（v834）。
- **新增阈值时**：`combineAxes` / `getSentimentAxis` / `getDirectionAxis` 里加了新的切线，要同步加进
  `buildNextStates` 的 `cuts`，否则这张卡会漏掉那条切换。
- 下方 VOO 和 VIX周期卡里的「离触发还差多少」（`mkThresholdsHTML`）仍是**逐轴**口径，未改。

### 周期分析（`mkAdviceHTML`，v799 起，原名「建议走向」，v801 更名+改版+改位置，v804 新增全部状态与规则参考，v805 删除状态说明小节）—— 综合建议的逐日回放

`buildAdviceHistory(vooCloses, vooDates, vixByDate, fgByDate, ADVICE_SESSIONS)` 把 `combineAxes`
的输出**逐日重算一遍**，产出与 `buildPhaseHistory` 同构的 `{days, segs, transitions, current,
months, span, shortCount}`，因此直接复用阶段周期那套色带 DOM 与 CSS（`.mkp-bars`/`.mkp-ribbon`/
`.mkp-seg`/`.mkp-ticks`/`.mkp-legend`/`.mkp-fold`/`.mkp-tr`），零新增布局。

**模块名与位置（v801）**：卡片标题「建议走向 · Advice History」改为「**周期分析 · Cycle Analysis**」；
渲染顺序从"综合建议横幅正下方"移到**阶段周期卡正上方**（`renderMarket` 里 `mkAdviceHTML(advice)` 紧接在
`mkPhaseHTML(...)` 之前），VIX/VXN 等指标行退回综合建议横幅下方——两张回放色带卡（周期分析 + 阶段周期）
现在挨在一起，方便对照读。**注意**：Market 页另有一张同名相近的「周期系统分析 · CYCLE SYSTEM」卡
（`renderCycleCard`，人工季度判据清单，v760 起），跟这张自动回放的「周期分析」是两个完全不同的模块，
名字接近纯属用户指定命名、并非本意合并，改这两张卡时留意别认错。

**窗口 `ADVICE_SESSIONS = 200`（v800 收窄，v803 起阶段周期的 `PHASE_SESSIONS` 也改回 200 保持同步）**：
v800 当时的理由是这张卡最多 7 态、段数天生比阶段周期（只有 3 态）多得多（压力测试一年能碎到 147 段），
所以先把这张卡的窗口单独收窄、不强求两卡同窗口。v801 把两张卡挪到相邻位置后，"挨在一起却看不同
时间段"反而更容易读错；v803 用户明确要求两卡同窗口，于是把 `PHASE_SESSIONS`（阶段周期，定义在
`buildPhaseHistory` 上方）也改成 200，两个常量各自独立、但**约定保持同一个值**，改一个记得改另一个
（两处代码注释互相指了对方）。

**状态说明列表（`.mkp-advice-defs`，v800 新增，v801 改为可收起，v802 改为单行格式，v805 删除）**：
图例只有颜色+天数+占比，不解释"防守"/"止盈"这些标题本身是什么意思。此前的说明列表只列这段窗口里
实际出现过的状态，内容取自 `combineAxes` 返回的 `state`/`detail` 字段——**v805 起整块删除**：v804
新增的「全部状态与规则」覆盖了同样的信息（7 种状态全列，含判定条件，还比它多一层触发规则），两份
内容重复的清单没有必要都留着，用户明确要求删掉这块。`localStorage` key `trendo_mkp_adv-defs_open`
随之作废（`trendo_mkp_adv_open`/`trendo_mkp_adv-rules_open` 两个仍在用，见下）。**排查记录（对后续
折叠小节仍适用）**：这个环境的 Chromium 对未展开的 `<details>` 内容仍会正常参与布局
（`getBoundingClientRect()` 返回真实非零坐标、`getComputedStyle().display` 报 `block`），跟 v762
排查 GEX 收起态时记录的现象一致——判断"是否真的收起"必须量 `<details>` 元素本身，不能拿子元素的
坐标当证据。

**全部状态与规则（`.mkp-rule-*`，v804 新增）**：「状态说明」刻意只列窗口里出现过的状态（避免读一堆
跟当前无关的行），但这样就没有地方能查到"7 种状态到底各自是什么、什么条件会触发"这种完整参考。
新增 `ADVICE_RULES` 常量（与 `combineAxes` 函数体分开维护，一份是代码判断、一份是给人看的文字版，
**改 `combineAxes` 任何一条分支时要记得同步这张表**，两处脱节过一次就会互相矛盾），按优先级顺序
（即 `combineAxes` 的 `if` 判断顺序，方向逆风闸门在最前）列出全部 7 种状态各自的 `headline`/`state`/
`detail`/`color`/`emoji`，再加一个 `cond` 字段描述触发条件的文字版（如防守="方向轴逆风：50/200 日
均线死叉，或价格跌破 200 日均线"）。渲染在新增的 `<details data-mkp-fold="adv-rules">`「全部状态与
规则 · All States & Rules」折叠块里（默认收起，跟"建议切换"是各自独立的 `localStorage`
key：`trendo_mkp_adv-rules_open` / `trendo_mkp_adv_open`，互不联动——v800 起同时存在过的第三个
"状态说明" key `trendo_mkp_adv-defs_open` 已随该小节在 v805 一并删除），复用 `.mkp-advice-defs`/`.mkp-advice-def` 同一套单行
排版，只多一行 `.mkp-rule-cond` 触发条件、以及命中当前状态（`t.id === now.id`）时的高亮背景
（`.mkp-rule-now`）与「当前」徽章（`.mkp-rule-tag`）——展开后一眼就能看出现在处在 7 条规则里的哪一条、
以及它上下相邻的两条分别是什么条件。列表开头带一句判定顺序说明（"按下列顺序依次判定，第一条满足即
采用该结果——方向逆风是闸门，一票否决；其余按情绪信号从上到下排列优先级"），避免有人把这份列表读成
互斥并列条件（实际是短路判断，`normal` 是"以上条件均不满足"的兜底，不是它自己有一条独立触发规则）。

**头部文案与顶部「综合建议」横幅强制一致（v802）**：`mkAdviceHTML(ah, live)` 新增第二参数
`live`（调用处传 `axes.combined`，跟顶部横幅 `mkAxesHTML` 用的是**同一个对象**）。此前卡片头部
（`.mkp-now`/`.mkp-axis-now`）直接展示 `ah.current`——那是**纯粹用已收盘的历史 K 线回放**出来的
最后一段，而顶部横幅用的是**盘中实时价**（`vooLive`）算出的 `combined`；FGI 更是两个不同来源
（横幅用 `/api/feargreed` 的 `score` 今天读数，回放用 `history` 里逐日的历史值，History 端点甚至
可能压根不含"今天"这一天）——收盘前两者不同步是常态，此前卡片会显示一个跟顶部横幅文案对不上的
状态，读者会当成"两处算出了不一样的结论"。现在头部统一显示 `live`（有 `live` 就必然跟横幅逐字一致，
没有才退回 `ah.current` 兜底）；`live.id !== ah.current.id` 时追加 `.mkp-pending` 提示条（与阶段周期
卡的 `pending` 机制同一个模式：「按当前三轴规则已进入 X —— 下方色带只画已收盘的交易日，这一笔要等
收盘才计入」），如实说明色带暂时没画上这一天、不是算错了。**状态说明清单联动**：若 `live` 的状态
还没进过历史色带的统计（`defsSource` 用 `pendingMismatch` 判断，把 `live` 的定义插到清单最前面），
保证展开说明时头部正在显示的那句话一定能在清单里找到解释，不会出现"头部写了一个词、清单里却没有
这个词"的情况。Playwright 回归专门构造了 FGI 历史值(50/中性)与"今天"读数(90/过热)不同、且方向轴
全程顺风（不会被防守闸门短路）的数据集，验证头部与横幅逐字一致、pending 提示正确出现、状态说明
清单能对上头部——用的是共享数据集会被防守闸门短路掉的教训（第一版测试数据集末尾恰好跌破 EMA200，
combineAxes 的防守分支在检查情绪之前就短路返回，fg 怎么改都测不出差异，因此另起了一份独立数据集）。

**「已持续 N 个交易日」必须描述头部正在显示的那个状态（`heldOf`/`heldHTML`，v833）**——跨三张卡的不变量，
加新卡片时照这条来。v802 把头部改成显示 `live` 之后，天数那一格还在读 `ah.current.days.length`（已收盘回放
的末段），而 **FGI 历史是按前值补齐的、可能滞后数日**（`/api/feargreed` 的 `history` 不一定含今天），于是
回放末段仍是上一档、却把**上一档的天数**挂在了新状态的名字旁边——读成「今天才切换却已经持续了好几个交易日」
（实测 FGI 滞后 4 天时头部写「止盈 · 3 个交易日」，那 3 天是正常配置的）。FGI 滞后几天，这个数就虚高几天。
现在 `live` 与回放末段不同档时**不报数字**，改写「今日切换 · 待收盘确认」（`.mkp-held em`，警示色），
上一档的天数退到 `title` 里（信息不丢，但不会被读成新状态的寿命）；「距下一状态」卡同一口径（此前整块不显示）。
**VOO 和 VIX周期卡显式传 `live = null`**——它头部显示的是回放末段本身（live 差异由单独一条 `.mkp-pending`
承担），名字与天数同源，照旧报数字。

**回放只含已收盘的交易日（`isLiveSession`，v834）**：Yahoo 的 `interval=1d` **盘中就会给出今天这一根**，
close 填的是当时的实时价。两张回放卡此前把它当成一个走完的交易日，于是——①状态今天才刚切换也至少报
1 日，而那天还没走完（用户报的「周一盘中变成正常配置却显示已持续 3 个交易日」里就有一天是它）；
②`.mkp-pending` 写着「下方色带只画已收盘的交易日」，而色带其实画了今天，那句话是假的。
现在 `buildPhaseHistory`/`buildAdviceHistory` 都在窗口裁剪**之前**丢掉这一根：判据是
`日期 === etNow().date && et.mins < 16*60`（美东 16:00 之前，含盘前的占位 bar 一并丢），
16:00 之后它已定格、照常计入；周末/假日的最后一根是上一个交易日、日期对不上今天，不受影响。
`span.to` 因此恒为最后一个**已收盘**交易日，头部文案也改写为「**已收盘连续 N 日**」把口径摆在面上。
**顶部横幅与三轴卡不受影响**——它们的职责就是「现在」，用的是实时价与今天的 FGI 读数。
顺带删掉 `mkPhaseHTML` 的死参数 `settledDate`（与 v803 删掉的 `scope` 同类，从定义起就没被模板引用过）
与随之作废的 `benchDate`。

**这个天数回答的不是「我看到这个状态几天了」**（`heldOf` 的 `title` 对用户也这么写）：回放用**收盘价与
当天的 FGI 历史**重算，而盘中屏幕上显示的是**实时价 + 今天的 FGI 读数**——同一天两者可能落在不同档
（例如 RSI 盘中 44.6 落进情绪偏冷、收盘回到 46 就不是了；FGI 的盘中running值与当天终值同理）。
所以某一天「当时看到的那一档」与回放给那一天的判定不一致是**结构性的，不是算错**，也修不掉：
横幅的历史没有任何地方记录过（v799 刻意否决了攒快照，理由仍然成立）。**不要为了让这个数去迎合记忆
而改成攒快照**；要改的话是另立一个字段，而且得先想清楚断档怎么办。

**是回放不是攒快照**：三轴都是当日输入的纯函数，拿到那天的 VOO/VIX/FGI 就能重算。攒快照有两个
硬伤——只有上线之后才有数据，且用户不开 app 的那些天会断档，而那恰恰最该被回看。逐日 RSI 由
`calcRSISeries` 提供（**刻意逐点复刻 `calcRSI`，包括它"seed 后从 period+1 起步、跳过
closes[period]"那个跟教科书差一根 bar 的细节**——回放最后一格必须等于卡片上现在显示的 RSI）；
逐日 `vixTrend`/`vix60Max` 同样按各自原判据逐日算。

**三条如实写在卡片上的边界**：
1. 用**今天的规则**跑历史 → 是"当时若用现在的规则会给什么建议"，**不是当时页面上真的显示过什么**（三轴规则改过多版）。
2. 覆盖 = FGI 历史（约一年）∩ EMA200 预热（200 个交易日），按**实际跨度**报数，不笼统写"近一年"。
3. FGI/VIX 缺口用**前值**补（那是它们当天的真实状态，无 look-ahead）；序列开始之前没有前值可补，那些天不回放。FGI 历史整个拿不到 → `{unavailable:true}`，卡片明说缺什么，**绝不用今天的 FGI 回填历史**。

**抖动是如实呈现、不是消除**：`buildPhaseHistory` 顶部注释否决过"用综合状态画色带"（`19.8 → 20.2
→ 19.9` 一周三次转换）——那个判断针对的是用它**定义市场阶段的边界**，至今成立，阶段周期卡仍只由
方向轴定义。这张卡回答的是另一个问题（这条建议何时变成现在这样）。所以色带**逐日照画不平滑**，
只有转换列表按 `ADVICE_MIN_SEG`(3) 折叠短段，且把折叠掉的次数直接报在摘要行里。压力实测（FGI
精确地每天在 59/61 跳这种病态输入，200 天窗口）：147 段左右的量级、切换列表仍只列个位数到十几条，
图例的占比在色带碎掉时接管了"主要待在哪个状态"这个问题。

**与下一模块的间距**：卡片外层 `.mkt-card` 单独使用（不在 `.mkt-row` 的 grid 里）时本身不带
`margin-bottom`，此前紧跟着的 VIX/VXN 那一排是零间距贴着的——v800 补了 `.mkt-advice { margin-bottom:
20px }`，跟阶段周期卡（`.mkt-phase` 同款规则）保持一致的模块间距。
- VOO 价格/50MA/200MA/RSI 来自 `/api/history?symbols=VOO...&from=`（v7.8 起 `from` 改为 **400 天**以满足 200MA；v7.9 起方向轴与 RSI 基准统一为 VOO）。
- 旧 `MKT_REGIMES` 6 态保留为 `<details>` 折叠的"旧版参考手册"（`mkPlaybookHTML`），`mkStrategyHTML` 已删除。
- AI 简报：`_lastMktCtx.regime` 改为综合建议 headline，并新增 `direction/posMax/sentiment` 传入 `market-summary.js`（URL params `dir/posmax/senti`），prompt 增加三轴框架解释。

## 市场状态系统（Market 页，v7.1，旧版参考）

### MKT_REGIMES — 优先级顺序匹配（first match wins）

```js
const MKT_REGIMES = [
  { id: "panic",   regime: "抛售",  color: "#92400e",
    condition: v => v.vix > 50,
    cond: "VIX > 50",
    meaning: "极端抛售，市场失控", posSize: "0%", stopRule: "不适用" },

  { id: "defense", regime: "防守",  color: "#ef4444",
    condition: v => v.vix >= 30 || v.fg < 20,
    cond: "VIX >= 30 或 FGI < 20",
    meaning: "高波动或极度恐惧", posSize: "<= 25%", stopRule: "极紧 (-3%)" },

  { id: "caution", regime: "谨慎",  color: "#f97316",
    condition: v => v.vix >= 20 && (v.fg < 40 || v.vixTrend === "up"),
    cond: "VIX ≥ 20 且 (FGI < 40 或 VIX 均线上升)",
    meaning: "波动放大，方向不明", posSize: "50%", stopRule: "收紧 (-4%)" },

  { id: "hot",     regime: "偏热",  color: "#eab308",
    condition: v => v.vix < 20 && (v.rsi > 70 || v.fg > 70),
    cond: "VIX < 20 且 RSI > 70 或 FGI > 70",
    meaning: "低波动，但情绪过热", posSize: "75%", stopRule: "正常 (-6%)" },

  { id: "attack",  regime: "进攻",  color: "#22c55e",
    condition: v => v.vix < 12 && v.rsi >= 45 && v.rsi <= 70 && v.fg > 25,
    cond: "VIX < 12 且 RSI 45-70 且 FGI > 25",
    meaning: "低波动，动量健康", posSize: "100%", stopRule: "宽松 (-8%)" },

  { id: "steady",  regime: "稳健",  color: "#3b82f6",
    condition: () => true,           // 兜底
    cond: "VIX 12-20 · RSI/FGI 正常区间",
    meaning: "正常风险环境", posSize: "75%", stopRule: "正常 (-6%)" },
];
function getCurrentRegime(vix, fg, rsi) {
  return MKT_REGIMES.find(r => r.condition({ vix, fg, rsi }));
}
```

### 手册表格显示顺序（≠ 优先级顺序）

```js
const displayOrder = ["attack", "steady", "hot", "caution", "defense", "panic"];
// 进攻 → 稳健 → 偏热 → 谨慎 → 防守 → 抛售
```

### Market 页数据源

- **VIX / VXN**：`/api/history?sym=^VIX` + `/api/history?sym=^VXN`
- **F&G**：`/api/feargreed` → `{ score, rating, prevScore }`（含昨日值用于显示日变化）
- **VOO RSI**：`/api/history?sym=VOO` → `calcRSI(closes)` + `calcRSI(closes.slice(0,-1))` 得昨日RSI
- **板块ETF**：`XLK XLY XLV XLF XLB XLP XLE XLI COPX ITA` 各自 `/api/history`
- 板块得分：`calcEtfStats(closes, vooCloses)` → `{ score, scorePrev }`，昨日得分用于排名变化列
- **大盘指数**：`SPY QQQ DIA IWM` 通过 `/api/quote` 实时拉取，计算日涨跌幅传入市场简报

---

## AI 简报系统（v7.6）

### 两个简报模块

| 模块 | 位置 | API 文件 | 触发 |
|---|---|---|---|
| 市场日报 | Market页顶部 `#market-brief` | `api/market-summary.js` | 手动点击 |
| 持仓分析 | Dashboard持仓列表与动态之间 `#holdings-brief` | `api/holdings-brief.js` | 手动点击 |

### 缓存架构（两层）

```
localStorage（浏览器端）
  键：trendo_brief_v1_market / trendo_brief_v1_holdings / trendo_drawdown_v2
  有效期：按 `_slot` 字段（北京 09:30 / 21:30 两档，`_bjSlotKey()`），跨档自动失效
  作用：页面加载零延迟展示，无API调用

Redis（服务端，Upstash）
  键：trendo:market_brief_bj:<bjSlot>
  TTL：43200 秒（12 小时）
  作用：同一档内无论点多少次都返回同一份（连 updatedAt 都是第一次生成的时刻）
```

**两条重生成路径**：
- **展开卡片 → 立刻重生成**（`_briefExpandShouldFetch()`，60 秒内连点不重复发）。
  展开＝「我现在要读它」，所以卡片上的「更新时间」永远是你把它展开的那一刻。
- **卡片本来就是展开的、直接进 Market 页 → 每天最多一次**（`_briefStale()` 比较**本地自然日**）。
  这条路上用户没主动点任何东西，所以按天限一次，不是每次进页面都重生成。
三条刻意保留的边界：卡片收起时不检查（用户没在看，不为它调 Claude）；
无缓存时仍是「生成简报」按钮、不自动烧 API；过期时先渲染旧的再后台换新。
目前只有 Market 页市场日报接了这条规则，持仓分析与历史回撤仍是纯手动。

**「多久之前」标签**：时间戳写在 `data-brief-age` 上，由每 60 秒一次的 `_briefAgeTick()`
统一刷新全页所有简报卡——否则它只在渲染那一刻算一次，页面开着不动就永远不变。

### 触发逻辑

```
页面加载 → initMarketBriefCard() / initHoldingsBriefCard()
  ├─ localStorage有当日缓存 → 直接渲染，不调API
  └─ 无缓存 → 显示"生成简报/生成分析"按钮

用户点击生成/↻
  → fetchMarketBrief(force) / fetchHoldingsBrief(force)
    ├─ force=false → API先查Redis → 命中返回（不调Claude）
    │                             → 未命中调Claude → 存Redis
    └─ force=true  → 跳过Redis → 直接调Claude → 存Redis
  → 结果存localStorage（带_date）→ 渲染
```

### 数据传递（desk.js）

```js
let _lastMktCtx = null; // 全局，fetchMarketData()时赋值

// fetchMarketData完成后：
const mktCtx = { vix, fg, rsi, regime, vixTrend, indices };
_lastMktCtx = mktCtx;
fetchSectorData().then(sectors => {
  _lastMktCtx = { ...mktCtx, sectors };
  initMarketBriefCard(_lastMktCtx);
});

// fetchHoldingsBrief()里读取_lastMktCtx，编码为URL params传入API
// 持仓编码格式：sym:pnlPct:rMult:days:status:earningsDate:trimInfo（7字段）
// status 传的是 progressBucket(h) 的英文档位（Near Stop / Near Target …），
// 服务端 holdings-brief.js 的 statusMap 负责转中文；早先传的是从没人写入的 h.status，
// 恒为 "ok"，等于告诉 AI「每一笔都正常」
// trimInfo 格式："{pct}p{avgR}R"，如 "33p+1.5R" = 已减仓33%@平均+1.5R
// 无减仓时 trimInfo 为空字符串
```

### API 设计要点

**market-summary.js**
- 新闻源：Finnhub（主）→ Yahoo RSS（降级，周末/节假日时自动切换）
- 市场数据：idx（SPY/QQQ/DIA/IWM日涨跌）+ vix + fg + rsi + regime + sect
- 输出格式：【今日总结】【驱动因素】【板块与资金】【风险与机会】，≤300字

**holdings-brief.js**
- 个股新闻：Finnhub `company-news` 并行拉取每只持仓近4天（Promise.allSettled）
- 市场环境：接收idx/vix/fg/regime/sect URL params
- 输出格式：【持仓概览】【重点关注】【今日操作建议】，≤180字
- 分析重点：持仓时间效率、P&L vs 市场匹配度、个股催化剂、财报风险

### 共享渲染函数（desk.js）

```js
_briefAgeTag(updatedAt)          // 生成"X分钟前"标签HTML
_saveBrief(key, data)            // 存localStorage（带_date）
_loadBrief(key)                  // 读localStorage（跨日返回null）
_briefSummaryHTML(summary)       // 将【标题】转为带class的div
_renderMarketBrief(el, data, mktCtx)   // 渲染市场简报卡片
_renderHoldingsBrief(el, data)         // 渲染持仓分析卡片
initMarketBriefCard(mktCtx)      // 初始化：读缓存或显示生成按钮
initHoldingsBriefCard()          // 初始化：读缓存或显示生成按钮
```

### CSS 组件

```css
.brief-card        — 卡片容器（border-left: 3px solid var(--accent)）
.brief-badge       — AI徽章（var(--accent)背景）
.brief-gen-btn     — 生成按钮（outlined teal，悬停填充）
.brief-toggle      — 收起/展开箭头（15px，旋转动画）
.brief-refresh     — ↻ 刷新按钮（spinning动画类）
.brief-section-title — 【标题】样式（accent色，mono字体）
.mkt-module-sep    — 模块间分隔线（Market页）
```

---

## 模拟仓挂单系统（v7.x 新增）

新开仓弹窗在 sim 上下文显示"订单类型"选择器：
- **手动**：原有流程，直接填入场价
- **市价单**：跳过入场价，提交后进入 SIM_PENDING，下次 fetchPrices（开盘时段）以当时市价成交
- **限价单**：填写限价，开盘时段内 price ≤ limitPrice 时自动成交

挂单队列（`#sim-pending-section`）显示在模拟仓 **sim-overview 上方**（topbar 下方），保证手机端第一屏可见。

手机端开仓入口：
- `sim-new-pos-btn`（sim topbar 内，始终可见）
- 移动端 FAB 悬浮按钮：在 sim 页时自动切换为 sim 上下文（`currentPage === "sim"`），效果与 sim-new-pos-btn 一致；其他页面仍为真实仓开仓。

非 sim 上下文的平仓挂单走 `SIM_CLOSE_PENDING[]`，同样受 `isUSMarketOpen()` 门控。

### 后台成交（api/order-check.js）

挂单不再依赖页面打开：Vercel Cron 在开盘时段（UTC 13-20 时每分钟，函数内再做 13:30 门控）触发
`/api/order-check`，扫描 Redis 注册表 `trendo:order_keys`（由 `api/data.js` POST 时维护：blob 含挂单
即 SADD，否则 SREM），对每个 key 读取云端 blob、拉实时价（Finnhub→Yahoo 兜底，crypto 走 Polygon），
按客户端相同条件成交后写回 blob（savedAt 更新）。客户端在 `visibilitychange` 恢复可见时执行
pull-if-newer，接收后台成交结果；页面活跃时客户端 30 秒周期自己成交并推送覆盖，两边结果等价、
数组整体替换不会重复开仓。**注意：Vercel Hobby 计划 cron 仅支持每日级别调度，每分钟 cron 需
Pro 计划；Hobby 可改用外部定时器（如 cron-job.org）每分钟 GET /api/order-check 达到同样效果。**

### 模拟仓存档（v898）——把这一期整套存起来，以同样本金开始全新一期

入口（v899）：Sim 页子页签「存档 Archive」（与「模拟仓」「模型选股」并列，面板 `#sim-archive-panel`）：①「存档并重置模拟仓」②已有存档列表（查看 / 删除）。从「模拟仓」页签正常进入永远是当前这一期（重置后即全新）；存档随时可进、只读，横幅「返回存档列表」。v898 的顶部按钮与弹窗已删除。

- **存档内容**：当前 `SIM_CLOSED` 全部记录 + 存档时仍在持仓中的仓位按**上一个已收盘交易日的收盘价**（v899，`archPrevCloses` 取 `/api/history` 且 `getLastTradingDayStr()` 以内最后一根；拿不到或昨天还没入场则按入场价平、不盈不亏）平仓后的记录（`archBuildClose`，
  与 `closePosition` 整笔平仓同一套算法，标 `_arch:true`，平仓日=今天）+ 本金 + 汇总元信息（名称/起止/笔数/已实现/胜率…）。
  **挂单取消、不带入新一期**；模型选股不受影响；`spark` 剥掉控体积。存档里只有已平仓记录，所以分析复盘/月度回测/
  出场质量/交易日志原样可用。
- **存储**：独立 Redis key（`api/data.js` 的 `?archive=` / `?archives=`，**不新增 serverless 函数**）——
  `trendo:arch:<key>:<id>` 存正文，`trendo:archidx:<key>`（hash）存目录。写一次不再改，不进 `rev`/CAS，不被同步合并碰到。
  **先上传、读回核对条数，确认云端真的有了才动本地**；失败时本地一个字不动。
- **重置靠「纪元」`simEpoch`**（不是逐条立墓碑——墓碑只有 200 条上限，而且挡不住旧设备整块推回来）：
  - 重置时 `simEpoch = max(Date.now(), simEpoch+1)`，随 `_buildSyncPayload` 推上云端。
  - `applyCloudData`：云端纪元 > 本机 → 整块采用云端（它就是新一期）；云端纪元 < 本机 → 本机刚重置、还没推上去，
    **模拟仓保留本机的**。结果记在 `_simRel`（same/cloudAhead/localAhead）。
  - `_mergeLocalOnly` 与「本地较新」分支的打捞：**只在纪元相同（`_simRel==="same"`）时才合并模拟仓**，否则就是复活旧一期。
  - 服务端 POST：带来的 `simEpoch` < 云端 → 模拟仓五个字段（四个数组 + `simNotional`）保留云端的、响应带 `simStripped`
    （旧 JS 没有纪元，按 0 算，同样被拦）；客户端见到 `simStripped` 会重新拉取。纪元变大的推送放行，且不受「记录数不许变少」闸门限制。
  - 后台 worker 本来就在锁里重新 GET 后只改四个字段，天然保留 `simEpoch`，无需改。
- **查看存档 = 临时换内存数组**：`enterArchiveView` 把 `SIM_HOLDINGS/CLOSED/PENDING/CLOSE_PENDING`、`simNotional` 暂存进
  `stash`，换成存档内容，整页复用现有渲染（所以所有分析天然齐全）；`exitArchiveView` 原样换回。期间 `_archView` 非空：
  `saveLocalOnly`/`saveToStorage`/`saveDerived`/`syncPush`/`_syncFlush` **全部直接返回**（存档内容绝不能落盘/推送；
  `saveToStorage` 会 toast「存档是只读的」）；`simMonthlyPeakDrawdown` 改用存档专属的 localStorage key；
  `_histMonthCache` 里 `#sim-` 开头的缓存进出时清掉；`applyCloudData` 开头与 `switchPage` 离开 sim 页时自动退出。
  只读样式靠 `#sim-view.arch-mode` / `body.sim-arch-mode`（隐藏新建/存档/撤回/删除/FAB/挂单区）。
- **已知边界**：另一台设备在存档**之后、拉取之前**新记的模拟仓内容会被丢弃（它属于旧纪元）；存档第一期不提供「恢复为当前」；
  存档删除不可撤销。测试 `arch898.mjs`（真实 UI + 真实 `api/data.js` + 内存 Redis，49 项）。

### 补回放 `catchUpPendingOrders()` 的四条硬约束（v822）

1. **`/api/history` 必须分批**（`HIST_CHUNK = 25`）。服务端对单次请求做 `.slice(0, 50)` 截断，
   而这里是把所有待回放挂单的 symbol 拼成一次请求——挂单一多（>50），排在后面的就被**静默
   截掉**，拿不到日线 → 永远不成交也永远不清理。`fetchPeakPrices()` 是同一个坑（`PEAK_CHUNK`），
   持仓 >50 时后面那些拿不到收盘峰值、盈利保护永远不激活。**以后往 `/api/history` 发请求，
   先想清楚 symbol 数会不会越过 50。**
2. **孤儿挂单要清掉，不是 `continue`**。symbol 已经有持仓了 = 这笔单早就成交过（或被同步捞了
   回来）。盘中的实时成交路径会顺手清掉这种单，但**休市时那条路径根本不跑**——「已经买入了、
   队列还在显示、第二天换台电脑打开还在」就是这么来的。
3. **清理也是一次状态变更**：要计入 `filled`，走跟成交同一条收尾路径（`saveToStorage()` +
   `renderSimPending()`）。只从内存 splice 掉的话，页面不重画、也不落盘，下次打开又读回来。
4. **`kind` 不能想当然**。平仓挂单早先不存 `kind`，而 `_histYahooSym` 靠它给 crypto 加 `-USD`
   后缀——没有就按裸 symbol 查，crypto 的平仓单永远拿不到数据。现在建单时存 `pos.kind`，
   回放时 `kindOf()` 再从持仓上兜一层底。

### 云同步打捞是**对称**的（v822）

`syncOnStartup()` 的「本地较新」分支把云端的持仓捞回本地之后，**必须回头收一遍本地队列**：
- 本地挂单的 symbol 现在已经开仓了 → 清掉（否则成为永久孤儿）
- 本地平仓单对应的持仓已经不在了 → 清掉

真实路径：手机上开盘成交了 S00（建仓、挂单移除、推云端），电脑上本地那份还停在「S00 挂单中、
无持仓」但 `savedAt` 更新 → 走「本地较新」分支 → 云端持仓 S00 被捞回，可本地那笔挂单没人管，
这台电脑从此同时有「S00 持仓」和「S00 挂单」。

### 旧快照不许覆盖云端（v837）——「手机端这几天的更新，电脑一打开就没了」的根因

症状：几天只用手机，记了很多东西；之后在电脑上打开网页，内容整个回退到电脑上次看到的样子，
手机这几天的记录全没了。

根因有两层，**都在于 `savedAt` 被启动过程自己推高了**：

1. `syncOnStartup()` 原来是在 `await syncPull()` **之后**才去读 `trendo_v4_savedAt`。而这一趟
   网络往返期间，启动过程里一堆**派生写入**会落盘、把时间戳推到「现在」：
   `fetchAllEarnings()`（财报日期回填，24h 缓存过期必重拉）、`fetchPeakPrices()`（历史最高价，
   每天一次）、`loadFromStorage()` 末尾的 `_tid` 补号、上次停在期权页时 `renderOptions()` 里的
   `_optMigrate()`/`settleExpiredOptions()`（这条是**同步**执行的，必然赶在 await 之前落地）。
   时间戳一被推高，判定就成了「本地较新」→ 转而 `syncPush()` 把几天前的旧快照整块推上云端。
   POST 是**整块覆盖、不是字段合并**，所以手机那几天的记录在 Redis 里被一次写没。
2. 服务端对此毫无防备：`api/data.js` 的 POST 无条件 `SET`。

三道修复，缺一不可：

- **判定基准提前冻结**：`_syncBaseAt` 在 `loadFromStorage()` **最开头**取一次（早于它自己的
  `_tid` 补号），`syncOnStartup()` 首次运行用它、并且在 `await` **之前**取定；之后的
  visibilitychange 复查才读实时值。
- **派生写入不再推高时间戳**：新增 `saveDerived()`（= `saveLocalOnly(false)` + 安排推送）。
  财报日期、历史最高价、`_tid`、期权 `realized` 自愈、分析正文回填一律走它——这些东西每台设备
  自己都能算出来，不该被当作「这台设备有更新的记录」。**判据：这个字段是不是从已有数据/公开
  行情推出来的？是 → `saveDerived()`；是用户或成交产生的新事实 → `saveToStorage()`。**
- **服务端闸门（最后一道）**：POST 若 `body.savedAt` 严格早于云端现存快照 → `409
  { stale, cloudSavedAt }`，**一个字都不写**。客户端任何一条现在或将来的路径上的「旧盖新」都
  会在这里被拦下。`sendBeacon` 读不到 409，但它同样写不进去，这正是目的。

409 之后客户端分两种情形（判据 `_dirtySinceSync`：启动同步**落定之后**有没有真改动，派生写入
不置位）：**没有真改动** → 本机就是过期副本，拉云端下来；**有真改动** → 本地内容 = 启动时对齐过
的云端 + 用户刚做的改动，先把 `savedAt` 抬到云端之上再重推一次（`_forcingPush` 防递归），
否则用户刚敲进去的东西会被静默丢掉。

**时钟追平**：`savedAt` 取自各设备自己的墙上时钟，只要有一台偏慢，它的改动就永远「看起来更旧」、
永远被 409 拒收。`nowStamp()`/`noteCloudStamp()` 维护一个只增不减的偏移（`trendo_v4_clock_skew`）：
每看到更新的云端时间戳就把差额记下来（+1 秒余量），此后本机生成的时间戳一律加上它。

**云端历史（留档与回滚）**：`api/data.js` 在**跨北京自然日的第一次写入前**把**被覆盖的那一份**
（= 更新**前**的内容，它存在的意义就是「万一这次写入是错的，能回到上一版」）LPUSH 进
`trendo:snap:<key>`（`LTRIM` 保留 **5 份**，90 天过期，留档时剥掉 `analysisHistory[]._fullData`
控体积，并打上 `_snapAt` = 被覆盖的时刻）。**按天去重用北京自然日、不是 UTC**——用户在北京时区
读这份列表，按 UTC 分天会把北京的晚上切到前一天，同一个晚上的两次写入各留一份、白天的改动反而
被合并掉。`GET ?snaps=1` 回目录（`savedAt` + `snapAt` + 各数组条数），`GET ?snap=N` 回完整快照。
同步面板「云端历史」（按钮「历史云端记录」）列目录并一键恢复，**时间一律按北京时间渲染**；恢复走
`saveToStorage()`，于是它成为云端最新版本、其他设备下次打开就会拉到。

**删一份历史**（v841）：`DELETE /api/data?key=&snap=N&at=<savedAt>`。两条必须记住的约束——
①Redis 没有「按下标删除」，用 `LSET` 写哨兵 + `LREM` 删掉它（标准做法，顺带断言哨兵不残留）；
②**位置索引会整体后移**：期间只要有一次新留档 LPUSH，第 1 份就变成第 2 份，所以请求必须带上
这一份自己的 `savedAt` 作护栏（不符 → 409、一个字不删），而客户端**删完一定要重新拉目录**，
不能只把那一行从 DOM 里摘掉。交互：手机端左滑露出删除（`.sp-snap-item` 外层 `overflow:hidden`
+ 删除按钮垫底 + `.sp-snap-row` 平移，横向位移须大于纵向否则吃掉面板的纵向滚动），鼠标设备
改为悬停把行推开（`@media (hover:hover) and (pointer:fine)`）——左滑在桌面上不存在。

### 冲突判定用 `rev`，不用时钟（v839）——「电脑改好的期权记录，平板打开就没了」

v837 修的是「启动过程自己推高 savedAt」。但还剩一个更根本的问题：**`savedAt` 压根不适合
当冲突判定的依据**，它回答的是「谁最后碰过这份数据」，不是「谁有新内容」：

1. **纯拉取也会刷新它**——`applyCloudData()` 末尾的 `saveLocalOnly()` 把 `savedAt` 写成本机
   「现在」。于是一台只是**打开过一次 app**、内容还是旧的平板，时间戳就比真正做了修改的
   那台更新。
2. **它取自各设备自己的墙上时钟**。平板快 15 分钟（很常见），它的旧快照就"合法"地更新。
3. 服务端的 409 闸门只拦**严格更旧**的写入，上面两种情况在它眼里都是正当的新写入。

两个设备的复现脚本实测（`devices.mjs` S9）：电脑新增一笔期权 → 云端 2 笔；平板（时钟快
30 分钟、本地只有旧的那 1 笔）打开 → 页面显示 1 笔，**并把云端也改成 1 笔**。与用户描述逐字
吻合。并发编辑（S10）同样会丢一边。

**改为服务端维护的单调版本号 `rev`**（乐观并发 / compare-and-set）：

- blob 里存 `rev`；客户端载荷带 `_baseRev` = 它这份内容所基于的云端版本。
- 服务端：`_baseRev === 云端 rev` → 接受并 `rev++`；不等 → `409 {stale, rev, cloudSavedAt}`，
  **一个字都不写**。判定与任何时钟无关。不带 `_baseRev` 的老客户端（缓存里还是旧 JS）
  退回 v837 的 savedAt 闸门。
- 客户端 `trendo_v4_rev` 落盘；`adoptCloudVersion(data)` 在每次拉取后**采用云端的 `rev` 与
  `savedAt`**（不再盖成"现在"）——于是"只拉取过"的设备永远不会显得更新。
- `syncOnStartup()` 判定改为：`云端 rev > 本地 rev` → 拉；相等 → 同一基版本，只在本地有未推送
  的真改动时才推；云端没有 `rev`（老 blob）→ 退回按 `savedAt` 比，首次推送后自动带上 rev。

**409 之后要合并，不能二选一**：此前「有真改动」就抬高时间戳强推（丢掉另一台的改动），
「没真改动」就整块接受云端（丢掉本地的）。现在先 `_localOnlySnapshot()` 记下本地集合，
套用云端版本，再 `_mergeLocalOnly()` 把**本地独有的记录**并回去，然后基于新 rev 重推一次。
- 只合并**按 id/复合键可判重、语义是追加**的集合：`REAL_OPTIONS`(id)、`HOLDINGS`(`tradeIdOf`)、
  `CLOSED_POSITIONS`(`tradeIdOf|closedAt`)、`WATCHLIST`(sym)、`MODEL_PICKS`(id)。
- **`notional`/周期清单这类单值字段不合并**——没有「并集」这种正确答案，仍是云端那份说了算。
- **期权记录也立墓碑了**（`tombAdd("p", id)`，两个删除入口都加了）：否则并集会把刚删掉的那笔
  从云端副本里救回来。`applyCloudData` 的 `realOptions` 也按墓碑过滤。

### 还有一条会丢数据的路：本地有「从未推上云端」的改动（v845）

v839/v840 修的都是「旧快照覆盖新内容」。但反方向还剩一条——**这台设备自己的改动从来没
成功推上去**，而期间别的设备把 `rev` 推高了：

1. 用户记了一笔 → `saveToStorage()` → 推送失败（离线 / 服务端 5xx / pagehide 的
   `sendBeacon` **读不到 409**，所以 409 那条合并路径根本不会触发）。
2. 另一台设备写了云端，`rev` 前进。
3. 这台设备下次打开 → `云端 rev > 本地 rev` → 走拉取分支 → `applyCloudData()` **整块替换**
   → 那笔只在本地的记录从 localStorage 与内存里一起消失（`offline.mjs` 实测复现）。

**根因是 `_dirtySinceSync` 只活在本次会话里**，而丢数据恰好发生在跨会话。新增落盘的
`trendo_v4_dirty`（`markDirty`/`clearDirty`/`isDirty`）：`saveToStorage()` 置位（派生写入的
`saveDerived()` 不置），**只在 fetch 推送拿到 200 时清除**——`sendBeacon` 读不到响应，乐观
清除等于把这个保险丝拔掉；留着最多下次打开多发一次 POST（并集按 id 判重，幂等）。

拉取分支因此改为：**有未推送改动时走 409 那条已验证的路**——`_localOnlySnapshot()` →
`applyCloudData()` → `_mergeLocalOnly()` → 基于新 rev 重推。**顺序不能换**：
`applyCloudData` 会先吸收云端的墓碑，所以在另一台设备上删掉的记录不会被这台的旧副本
救回来。没有未推送改动时**保持 v840 的行为不变**（纯拉取时云端是权威，不做合并，避免
「删了再被救回来」的误伤）。

**仍然留着的一条已知边界**（不是 bug，是取舍）：
- **同一条记录在两台设备上各改一次**：`_mergeLocalOnly` 只并入「本地独有」的记录，同一个
  id 两边都有时云端那份胜，本地那次编辑会丢。要修得给每条记录加字段级版本或 `editedAt`
  比较，目前没做。`notional` 这类单值字段同理，没有「并集」这种正确答案。
  （周期清单原先也在这条里，v846 起按 items/log/history 各自并了，见下。）

### 「不同时间打开」的四个剩余缺口（v846）

v845 修的是**真实仓期权那一类**集合。把「所有写云端的路径 × 所有被 `applyCloudData` 整块
替换的集合」逐个对账之后，又查出四个同类缺口，全部复现后修掉（`stagger.mjs` / `race.mjs`）：

1. **模拟仓的四个集合没进合并**（最严重）：`simHoldings/simClosed/simPending/simClosePending`
   会被 `applyCloudData` 整块替换，却不在 `_localOnlySnapshot`/`_mergeLocalOnly` 里。于是
   「本地记了一笔模拟仓、没推上去，期间另一台写了云端」这条路上那笔被直接抹掉——跟期权
   记录踩的是同一个坑，只是换了个数组。现已并入，并带上各自的墓碑类型与两道防孤儿闸门
   （挂单的 symbol 已经有持仓 = 早就成交过，不许并回去；平仓挂单没有对应持仓同理，见 v822）。
2. **「撤回平仓」不立墓碑**：`restoreClosedPosition`/`simRestoreClosedPosition` 把已平仓记录
   删掉、放回持仓中，但没立 `"rc"`/`"sc"` 墓碑。另一台手里还有那条旧记录、且有未推送改动的
   设备一打开，合并就把它救回来，**同一笔交易同时出现在「持仓中」和「已平仓」两张表里**，
   还会被推回云端。现已立墓碑；另外在合并里加了一道「这笔交易现在是持仓中就不并已平仓记录」
   的闸门，兜住更早版本删掉、还没有墓碑的那些记录。新增墓碑类型 `"sc"`（模拟仓已平仓）。
3. **`MODEL_PICKS` 与 `CYCLE_CHECK` 没数进 `localTotal`**：两者都会被整块替换，所以都算
   「这台设备有数据」。漏掉它们，只用模型选股/周期清单、没有任何持仓的用户永远满足
   `localTotal === 0`，于是**每一次**拉取都会无视 `rev` 用云端快照盖掉本地（期权记录踩过
   一模一样的坑，见下面那条操作规约）。
4. **服务端 CAS 的「读 → 判 → 写」不是原子的**：`rev` 的比对与 `SET` 之间隔着一次网络往返。
   交错时序已复现（`A:GET → B:GET → B:SET → A:SET`）：两边各自读到同一个 `rev`、各自判定
   通过、后写的把先写的整块盖掉，而**先写的那一方收到的是 200**，于是它清掉了自己的未同步
   标志、那笔记录真的没了。现实来源不是「两台设备同时点」，而是**每分钟都在跑的
   `api/order-check` worker 撞上一台设备的推送**。修法是一把短锁 `trendo:lock:<key>`
   （`SET … NX EX 8`，最多重试几次），`api/data.js` 的 POST 与 `api/order-check.js` 的回写
   共用它；拿不到锁回 **503**（客户端 1.5 秒后自己重试一次，未同步标志全程留着），worker
   拿不到锁就这一轮让开（下一分钟还会扫）。
   **「拿不到锁」与「拿锁本身出错」要分开**：`SET NX` 明确回 null 才算被占着；这条命令报错
   或返回看不懂的东西时**照旧往下走**，退回加锁之前的行为——万一上游不支持带 NX/EX 的 SET，
   也只是回到今天的样子，不会把整个同步写入链路堵死。

**顺带堵掉一个测试陷阱**：这些套件此前 import 的是 `api/data.js` / `api/order-check.js` 的
**拷贝**（`data-api.mjs` / `order-check.mjs`），拷贝会过期——新加的锁在拷贝里压根不存在，
测试却一片绿。两个真文件本来就是 ESM（`export default`），直接
`import("/home/user/Trendo/project/api/data.js")` 即可，拷贝已全部删除。**不要再为了测试
复制 api 文件。**

### 三台设备：C 几天没开，一打开不许顶掉 A/B（v840）

v839 的 `rev` 闸门已经让**跑着新 JS 的** C 走对了路（`云端 rev > 本地 rev` → 拉取，
什么都不推）。剩下的唯一一条「C 顶掉 A/B」的路径是 **C 还在跑缓存里的旧 JS**：

- SW 的导航请求是「先给缓存里的 shell、再后台刷新」，所以 C 冷启动的**第一个会话跑的是旧
  desk.js**（之后 `reg.update()` → `controllerchange` → 自动重载才换成新代码）。
- 旧代码的载荷**不带 `_baseRev`**，于是服务端只能退回 `savedAt` 比较；而旧代码还会在**纯拉取**
  时把 `savedAt` 刷成"现在"，再配上偏快的时钟，那套判定必然放它过去 → 整块覆盖。

**修法（服务端两道，客户端一道）**：

1. **云端 blob 已经有 `rev` 时，不带 `_baseRev` 的推送一律 409**（`{needsRefresh:true}`，一个字
   不写）。它没法证明自己基于当前云端版本，而「证明不了就不许写」是这里唯一安全的默认。代价是
   那台设备这一次存不上——但它刚打开、本来也没有新内容，刷新拿到新 JS 就恢复正常。
2. **云端还是 v839 之前的老 blob（没有 `rev`）** 时才退回 `savedAt` 判，并补一道
   **「记录数不许变少」**闸门（`holdings/closed/simHoldings/simClosed/watchlist/realOptions/
   modelPicks` 任一变少就 409）。于是这个过渡窗口里整块抹除同样不可能发生；纯新增照常放行，
   第一次成功写入就把 `rev` 种上去、窗口自动关闭。
3. **真实持仓与已平仓记录也立墓碑了**（`tombAdd("rh"/"rc")`，与模拟仓持仓的 `"h"`、模拟仓
   已平仓的 `"sc"`（v846 新增）、挂单的 `"o"`、期权的 `"p"` 同一套）：否则 409 合并时，这台设备的旧副本会把另一台**刚删掉**的那笔从云端
   版本里救回来。墓碑只用在 `_mergeLocalOnly`（409 那条路），**不用在 `applyCloudData`**——
   纯拉取时云端那份在 CAS 下就是权威，在那里过滤只会多出「删了再按同样参数重开」的误伤风险。
   `tombDrop()` 处理那个风险的残余（`tradeIdOf` 优先用唯一的 `_tid`，所以重开的 key 本来就
   跟被删的不同，`tombDrop` 实际只对没有 `_tid` 的老记录有用）。

**这条取舍要记住**：宁可让一台旧 JS 的设备暂时存不上，也不让它抹掉另外两台已经写进来的记录。
数据丢失不可逆，存不上刷新一次就好。

**后台 worker 不许整块写回**：`api/order-check.js` 此前把函数开头读到的 `data` 整块 SET 回去
——期间任何设备推上来的新内容（期权记录是重灾区）都会被几十秒前的旧副本抹掉，而且这条路
**绕过 POST 闸门**、还把 `savedAt` 刷成"现在"，所以所有设备接着都会拉到这份被削掉的 blob。
改为写回前重新 `GET` 一次，只覆盖模拟仓那四个字段并 `rev++`。`worker.mjs` 直接驱动真实
handler、在"读 blob 之后、写回之前"注入另一台设备的写入来验证。

**演示模式不再写云端**：`_showDemoBanner()` 置 `_demoMode`，此后 `syncPush()` 一律空转——
演示数据经 `applyCloudData` 会落到 localStorage，再被推上去就会把用户真实的 blob 换成示例数据。

### 补录历史期权记录（v838）

卖出弹窗（`openOptionsSellModal`）同时承担「现在开一笔」与「把过去的一笔补进来」：

- `开仓日期` 默认今天、可往前选、`max` 为今天；`entryDTE` 走 `_optDTE(expiry, entryDate)`，
  起点是开仓日而不是今天，否则补录出来的入场 DTE 恒为 0。
- `开仓时标的价` 可选。开仓日就是今天时不填则自动取实时价；**补录过去的仓位不填就留空**——
  这个字段是独立 CC 正股盈亏与年化资金基数的来源，拿今天的价冒充当时的价会让两处都错。
- 手动记录模式**没有到期日 `min`**（预设单仍有：盘前计划的到期日必须在将来）。
- **到期日已过 → 必须选结算结果**（到期作废/买回平仓/被指派），确认时就把 `status`/`realized`/
  `closedAt` 定死。**不能让它以 `open` 落库**：`settleExpiredOptions()` 判 OTM 还是被指派用的是
  **今天的价**，对一笔几个月前到期的合约，那个判定是编的。三种 `realized` 的算法必须与
  `settleExpiredOptions()` 和 `_optMigrate()` 的自愈规则保持一致（到期作废与两种指派都保留
  100% 权利金、买回平仓扣买回价），否则自愈逻辑下次渲染就会把补录的数改掉。
- 被指派的 CSP 只落 `assignedStockSold:false` + 出仓价留空，正股那一笔之后在「正股」卡里补填；
  轮组关联（`linkedCspId`）仍靠既有的自动探测，所以**先补 CSP 再补 CC**。

---

## 波动画像（Inspirations → 准备 Preparation **最顶部**，v817；v818 上移并补交互）

回答「这只票平时一天能动多少」。输入代码 → 拉全部历史日线 → 日涨跌幅的频率分布。

**零新增 serverless 函数**：`api/` 已经顶着 Vercel Hobby 的 12 个上限，所以这个模块纯客户端算，
数据全部来自 `/api/history?symbols=SYM&from=1970-01-01`（`adjResults` 分红调整后收盘序列）。
**加新 API 之前先数 `api/` 里有几个文件。**

### 档位由标的自身的波动长出来，不是写死的 ±1/2/3/5%

```js
典型波动 unit = median(|日涨跌幅|)     // 用中位数不用标准差
五档边界     = unit × [1, 2, 3, 5]     // 常规/中等/显著/大幅/极端
```

- **为什么用中位数而不是标准差**：尾部恰恰是这张卡要测的东西，用一个被尾部污染的尺子去量尾部
  是循环论证。
- **为什么不写死百分比**：固定 ±1% 跨标的不可比——典型波动 0.87% 的 MAGS 有 55% 的日子落在
  ±1% 内，典型波动 1.99% 的 SMH 只有 30%，并排读会被当成「SMH 常规日更少」，其实只是尺子不对。
- 每行主标签是倍数（跨标的可比），绝对百分比是副标签（期权行权价/止损距离直接可用）。
- **边界用精确值分桶、只有显示时取整**。反过来（先取整再分桶）会让相邻两档重叠或漏掉，占比加不到 100%。

### 尺子固定在全历史，不随窗口变

两档窗口：**一个季度**（63 个交易日）/ **全部历史**。但 `unit` **一律由全历史算出**，季度视图沿用
同一把尺子——档位跟着窗口一起动的话，不管波动怎么变「常规」档永远占差不多的比例，
「这个季度动得比平时大吗」这个信号会被构造性地抹掉。头部的「典型波动」同时给两个数
（全历史 + 近一季度 + 相差百分比）。

### 三条口径

1. **日涨跌幅走 `adjResults`（分红调整后收盘价）**，缺失才退回裸价并在卡上标注。除息日的裸价会
   凭空掉一截、被记成一个下跌日。与月度 VOO 基准同一套口径。
2. **平盘日单列**，不并进涨跌任一侧，卡上给出平盘日自身占比。
   （早期的周几分布卡踩过这个坑：胜率分母排除平局、样本天数却包含它。）
   **刻意不写「两列之和是 X%」**：屏幕上那十个数字各自取整到 1 位小数，读者照着加一遍会得到
   一个跟 X 差 0.1 的数（独立审计实测 96.2 vs 96.1），那种自相矛盾比不给数更糟。
3. **「今日」单独一次性拉 `/api/quote`，不并进 `fetchPrices` 的 30 秒轮询**——往那里加 symbol
   会直接推高 serverless CPU。**标签由 `isUSMarketOpen()` 决定**：只有真的在盘中才写「今日」，
   盘前/盘后/周末拿到的 `changePct` 是最近一个收盘日相对它前一天的涨跌，那时候写「今日」是错的，
   改写「最近收盘」（头部与频率表徽章同步）。
4. **当天那一档的徽章带方向色**（v829）：行底色说「今天落在这一档」，徽章（`mvNowTag()`）说
   「今天是涨还是跌」——`.mv-now-tag.up/.down/.flat` 三套颜色，文案「今日上涨 +1.52%」。
   两者各管一件事、不重复编码，所以行底色**不**跟着方向变。平盘那档用 `mvAbs1` 不印正负号
   （`mvPct1(0)` 会印成 `+0.00%`，跟「平盘」自相矛盾）。

### 成立日起算（`MV_INCEPTION`，v829）

一个代码的价格历史比它**现在这只基金**更早时，从基金成立日起算。SMH 是实例：Yahoo 按代码给
一条连续序列，但 2011-12-20 之前那一段是 Semiconductor HOLDRS 信托（Merrill Lynch 的另一只
产品，VanEck 当天换股接管了这个代码）。混进来有两处后果——①「典型波动」这把尺子会被
2000–2002 年那段半导体行情定下来，而这张卡的用处（止损距离、安全垫、行权价）问的是这只
基金现在能动多少；②最大单日与极端档占比全部来自另一只产品。

- **没有自动判定的办法**：Yahoo 的 `meta.firstTradeDate` 给的是「这个代码」的首个交易日
  （SMH 就是 2000 年那个 HOLDRS 的日子），换壳当天又是连续交易、没有停牌缺口可以认。所以
  只能像 `api/holdings.js` 的成分股那样**手工维护一张小表**，但必须把结果写在卡片上
  （`.mv-inc`：成立日 + 丢掉多少个交易日 + 为什么），**不能静默砍数据**。
- **新增一条的标准**：这个代码当前这只基金的成立日，晚于 Yahoo 给出的最早一根日线。
- 裁剪用 `m.d > inc.date` 而**不是** `>=`：日涨跌幅的日期是**后**一天，成立日那一笔算的是
  「前一天收盘 → 成立日收盘」，前一天还是旧产品的价格，正是换壳的接缝，必须一起丢掉。
- 砍完剩下不足 30 笔就不砍、也不声称砍了（宁可照旧用全历史，也不给一张统计不住的卡）。
- 表里没有的代码**一个字都不改**，与 v829 之前的行为完全相同。

### 交互约定（v818）

- 模块在 Preparation 面板**第一个子元素**，与下方 AI 分析/自选列表之间用 `.insp-sep` 渐隐分隔线
  断开（间距 ≥40px），避免读成同一块内容的延续。
- 输入框**始终回填当前正在看的代码**——点 chip 或点「查看」之后焦点不在输入框上，不回填就会空掉，
  看不出现在展示的是哪一个；正在打字时保留光标位置不被重渲染冲掉。
- **不短路「已经在看这个代码了」**：再查一次走当天缓存、不发网络请求，而跨日后缓存失效时又能拉到
  新数据。加了短路就等于用户再也没办法刷新一张过期的卡（v818 自测时真的加过，被回归测出来）。
- chip **只有「现持仓」一排**，取 `HOLDINGS`（真实仓，不含模拟仓），**不设上限**，持有几只就列几只。
  标签定宽 40px，chips 套一层 `.mv-chips` —— 十几只在手机端会折成三四行，不加这层包裹的话
  换行后的 chip 会顶到标签正下方、跟第一行对不齐。
- **分析过的代码不保存**（v830）：此前还有一排「最近」（`trendo_mv_recent`，上限 8）。这个模块查一次
  就看完了，没有「回到上一次查的那个」这种需求，留一份历史记录只是多一个要同步、要清理的存储键；
  输入框本来就会回填当前正在看的代码，足够说明现在展示的是哪一个。
- 提交按钮文案是**「分析」/「分析中」**（v830，原为「查看」/「查询中」）；输入框占位文案是
  **「输入代码给出波动分布」**（v832，原为「输入代码看它的日波动分布… e.g. SMH」——举例代码由下方
  「现持仓」那排 chip 承担，占位里不必再举一个）。
- 加载态是**骨架屏**不是一行「加载中」，高度接近真实内容，出结果时不整页跳；提交按钮同时禁用并
  改文案。失败时给**重试按钮**，不用重新打一遍代码。
- 缓存**按最近使用淘汰**（写入前先 `delete` 再 `set`，让刚用过的排到末尾），不是按最早写入。
- **窗口（季度/全历史）是阅读偏好，换标的不重置**。连着看好几个标的的全历史时，每换一个就被
  打回「一个季度」没有道理。

crypto 裸 symbol 在 Yahoo 查不到时自动重试 `-USD`，并在头部标注实际取数用的代码。

## 模型选股（Sim 页子tab，v797 起有文档）

回答的问题是「按某个来源（AI/筛选器/别人推荐）每周挑一批股票，长期跟踪它跑不跑得赢 VOO」。
`window.MODEL_PICKS` 是一个**按周分批**的数组，`unshift()` 插入所以新批次在数组最前面：

```js
{
  id,       // "YYYY-Www" 周ID，mpIsoWeek() 生成，同一周重复录入会追加进同一批而不是新建
  weekOf,   // 入场交易日 "YYYY-MM-DD" = mpEntrySession()：下一个还没开盘的美股交易日
  pickedAt, // ISO 时间戳
  source,   // 来源备注（可选）
  picks: [{ sym, name, entryPrice, entryDate, checkpoints: {}, lastPx, lastDay }],
  bench: { sym: "VOO", entryPrice, entryDate, checkpoints: {} }, // 每批自己配一份 VOO 基准
}
```

**入场价**：不是录入当天的价格，而是**入场日开盘价**（`mpRefresh()` 异步从 `/api/history` 的
`openResults` 取，到了才回填，回填前 `entryPrice` 为 null、显示"等待开盘"）。**检查点**
`MP_CHECKPOINTS = [d5,d10,d20,d30,d40,d60]`，按**入场日之后第 N 个交易日**（不是自然日）算收益率，
`d10`÷5=2 周是 `MP_PRIMARY`（主口径）。一旦写入某个检查点就**永久冻结**，不会因为后续价格变化重算。

**分周与入场日（v807）**：`mpEntrySession()` = 美东今天若是交易日且还没到 9:30 就取今天，否则往后找下一个
交易日（跳过周末与 `usMarketHolidays`）；`mpThisWeek()` 按**这个入场日**算 ISO 周。v807 前按「美东今天」分周，
亚洲时区周一早上在美东还是周日 → 仍落在上周那个已锁定的批次 → 新一周不出输入框；同时周五收盘后录入会被按
周五那个已经发生过的开盘价定价（look-ahead）。锁定文案区分两种原因：已定价 →「已定价锁定」；未定价但不是
录入当天 →「只能在录入当天修改；入场价将取 X 开盘价」。

### 顶部六张卡片（`.mp-stat-grid`，v865 起改为「选股波动」）——六个持有期，不是六批股票

**v865（修订）**：顶部不再按持有期汇总，改为**每批一张卡**（新→旧）：大字=该批**自入场开盘价至今**的等权收益（用 `lastPx`，不是 2 周检查点；检查点只在下方明细）；顶部另有独立的「全部合计」分析卡 `.mp-total`（v866 版式：accent 描边、34px 大字、中位/最好/最差/上涨占比 + 涨跌占比条；v868 仅去掉渐变底改纯 `--bg-2`——v867 试过的精简版被否决，别再改回；所有批次所有个股等额买入的简单平均，VOO 按同样个数加权），与下方每批卡之间 22px、整块与批次明细之间 32px，下方为涨/跌数、最好/最差个股，VOO 对比只是卡片底部一行 `vs VOO ±pp`。核心问题是「每批选股表现如何」，不是持有期汇总；`mpStats()` 仅返回批数供样本不足警告使用。以下为 v797 时期按持有期汇总的旧描述，已不再渲染。

**这是最容易看错的地方**：六张卡对应 `MP_CHECKPOINTS` 的六个**持有期**（1/2/4/6/8/12 周），
**每一张都汇总全部已录入的批次**，不是「第一批」「第二批」……六批的意思。第 N 张卡回答的是
「所有已经**活过 N 周**的批次，平均比 VOO 多赚多少」——`mpStats()` 遍历 `MODEL_PICKS`，对每个
持有期分别把「已经走到这个检查点」的批次拎出来算平均超额收益（`mp-stat-val`）、批次胜率、以及
拆到个股层面的胜率/中位数/均值。**没走到该持有期的批次会被跳过、不计入分母**（不是当 0
处理），所以每张卡下方的"已走满 N 批"样本量本身就在变化——新录入的批次要过 1 周才会进第一张卡
的样本，过 12 周才会进最后一张。卡片自带一行说明（`.mp-stats-hint`）就是讲这件事，但读起来容易
被当成套话跳过。样本不足 `MP_MIN_N`(20) 批时顶部会有黄色警示，说明"同一周的选股一起涨跌，
它们不是彼此独立的证据"——20 批以内这些数字统计意义都很弱。

### 每批（周）的折叠卡头部——纯数字 `N 周`（v798）

批次列表（下方按周展开的 `<details class="mp-cohort">`）每一条的头部标签由 `mpHeadlineKey(c)`
决定该批**现在该用哪个持有期汇总展示**，标签只显示数字，不带任何后缀或 title：

```
一个检查点都没到（刚录入）→ "0 周"
只走到比主口径短的持有期  → "N 周"（N 是已完成的最长持有期）
已走到主口径(2周)及以上   → "2 周"
```

v797 曾给这三种状态分别加"已完成"/"不足 1 周"等说明文字（当时是为了跟 v797 之前"零数据
错误复用主口径 2 周文案"的 bug 划清界限），用户反馈"给出对应的几周就行，其他的不用写"，
v798 改为纯数字——零数据天然显示"0 周"，跟"1 周""2 周"本身就不会撞在一起，不需要额外文字
再区分一次。

**这不是"第一批/第二批/第三批"的批次序号**，纯粹是"这一批到今天为止能报出的最长持有期"，
同一批会随着时间推移从"0 周"→"1 周"→"2 周"（主口径，一旦命中就锁定显示主口径，不再随更
长周期到账而改变字面）逐步变化，跟它在列表里排第几、是第几批完全无关——刚录入的最新一批
显示"0 周"、上上周的老批次显示"2 周"是正常现象，不是乱序或 bug。

`hzGrid(c)`（展开后的六格明细）不受这个头部标签影响，六个持有期各自独立展示、`pending` 未到
的一律显示 `—`，那里没有这个歧义。

---

## CSS 设计规范

**色彩系统（oklch色空间）**
```css
--bg-0: oklch(0.14 0.012 250)    /* 页面背景 */
--up:   oklch(0.78 0.17 145)     /* 盈利绿 */
--down: oklch(0.70 0.19 25)      /* 亏损红 */
--accent: oklch(0.78 0.12 195)   /* 强调色 teal */
--warn: oklch(0.80 0.15 75)      /* 警告黄 */
--orange: oklch(0.75 0.17 50)    /* 橙色 Early状态 */
--ok: oklch(0.78 0.17 145)       /* 同 --up */
```

**状态颜色**
- Pullback（浅红）: `oklch(0.76 0.13 18)`
- Near Stop（深红）: `oklch(0.58 0.23 18)`

**密度模式**：`body[data-density="compact|medium"]`（默认宽松）
**字体模式**：`body[data-font="mono"]`
**永远用 CSS 变量，不用硬编码颜色值**

**两套主题（v961）**：偏好 `trendo_ui_theme` = `dark`（默认）/ `light` / `auto`，`body[data-theme]` 始终是解析后的 dark 或 light，切换只走 `applyTheme()`。
- 需要自定透明度时用通道变量 `oklch(var(--up-c) / .3)`（up/down/warn/danger/orange/ok/neutral/accent/ns/pb），**不要写死 `oklch(0.77 0.15 158 / .3)`**，那样浅色模式不会跟着变；JS 里的 `mkAlpha()` 已走通道。
- 悬停/细分隔的薄覆盖层用 `oklch(var(--ov-c) / .05)`；强调色底上的字用 `--on-accent`。
- 浅色 token 在 `body[data-theme="light"]{}`，元素级修正集中在主样式表最末一段。`:root` 里引用别的变量的 token（如 `--vix-panic`）在浅色块里必须重新声明。
- 色带、刻度条、图例圆点这类「面」在浅色下用亮一档的同色相（末段 `:is(.mkp-ribbon…)` 局部重定义变量），新增色带要加进那条选择器。
- 新模块两种主题都要看一遍。

**双语区块标题（`.sim-section-label`）**
```html
<div class="sim-section-label">
  <span class="ssl-zh">中文标题</span>
  <span class="ssl-en">English</span>
  <span class="ssl-rule"></span>          <!-- 分隔线，flex:1 -->
  <span class="ssl-meta">附加信息</span>  <!-- 可选 -->
</div>
```
Dashboard 和 Sim 页均使用此组件，替代旧版 §01/§02 样式标题。

---

## API 环境变量

```
ANTHROPIC_API_KEY    — Claude API（市场简报 + 持仓分析，大小写严格）
FINNHUB_API_KEY      — 实时行情（主要）+ 个股新闻
POLYGON_API_KEY      — 加密货币行情 + 股票备用
KV_REST_API_URL      — Upstash Redis URL（跨设备同步 + AI简报服务端缓存）
KV_REST_API_TOKEN    — Upstash Redis Token
```

---

## BX 评级 & RS 开仓评分系统（v200+）

### 入场评分总流程

```
用户填写 BX 三周期 → calcBXGrade → bxGrade (A+/A…Exit)
用户点击"计算RS" → computeEntryRS → calcRSScore → rsResult
rsAdjustGrade(bxGrade, rsResult) → finalGrade
renderEntryScorecard(bxGrade, rsResult) → 展示在开仓弹窗/抽屉实时评级
开仓保存时写入 h.bx: { entryBxGrade, entryFinalGrade, entryRsResult, entrySectorEtf }
```

### BX 三周期评分映射 `calcBXGrade(cur, wk, mo)`

BX 输入值：`-1`=看跌 / `0`=中性 / `1`=偏多 / `2`=强势

| Daily (cur) | Weekly (wk) | Monthly (mo) | 等级 |
|-------------|-------------|--------------|------|
| ≤−1（任意）  | 任意         | 任意          | Exit |
| 2           | 2           | ≥1           | A+   |
| 2           | 1           | 2            | A    |
| 2           | 1           | 1            | A−   |
| 2           | ≥1          | 0            | B+   |
| 2           | 0           | ≥1           | B    |
| 2           | ≤−1 或 mo≤−1 | —            | C    |
| 1           | 2           | ≥1           | B+   |
| 1           | 2           | 0            | B    |
| 1           | 1           | 2            | B    |
| 1           | 1           | 1            | B−   |
| 1           | 1 或 0      | 0 或 ≥1      | C+   |
| 0           | ≥1          | ≥−1          | B−   |
| 0           | 0           | ≥−1          | C+   |
| 其余                                       | C    |

### BX_GRADE_META — 等级元数据

```js
const BX_GRADE_META = {
  "A+":  { action: "积极开仓", pos: "满仓",   desc: "三时框架全面看涨" },
  "A":   { action: "积极开仓", pos: "满仓",   desc: "周月线强势对齐" },
  "A-":  { action: "可以开仓", pos: "75%",   desc: "日线领先，周月支持" },
  "B+":  { action: "可以开仓", pos: "75%",   desc: "日线领先，中线中性" },
  "B":   { action: "普通开仓", pos: "50%",   desc: "日线普通，周月线中等" },
  "B-":  { action: "普通开仓", pos: "50%",   desc: "三时框均比较普通" },
  "C+":  { action: "小仓进入", pos: "25%",   desc: "多时框整体较差" },
  "C":   { action: "暂缓",     pos: "不进场", desc: "多时框架不对齐" },
  "Hold":{ action: "持有现有", pos: "—",      desc: "日线→Bull，等待日线确认" },
  "Exit":{ action: "回避",     pos: "不进场", desc: "看跌信号，不宜开仓" },
};
```

等级排序（`GRADE_LADDER`）：`Exit < C < C+ < B- < B < B+ < A- < A < A+`

### RS 评分 `calcRSScore(rsData)` — 4 个维度（v208 后）

所有维度基于最近 **20 个交易日**（60 日日历区间获取数据保证足够 bar 数）。

| 维度 | 满分 | 评分规则 |
|------|------|---------|
| vs VOO（相对大盘） | 5 | >8pp=5 · >5pp=4 · >2pp=3 · >0pp=2 · >−3pp=1 · ≤−3pp=0 |
| vs 板块ETF | 5 | >5pp=5 · >3pp=4 · >1pp=3 · >0pp=2 · >−2pp=1 · ≤−2pp=0 |
| 板块ETF vs VOO | 5 | >5pp=5 · >2pp=4 · >0pp=3 · >−2pp=2 · >−5pp=1 · ≤−5pp=0 |
| 涨跌量比（20日量比） | 5 | >65%=5 · >55%=4 · ≥45%=3 · ≥35%=1 · <35%=0 |

- **有板块ETF时**：max = 20（4 维度全参与）
- **无板块ETF时**：max = 10（仅 vs VOO + 量比两维）
- 如无量比数据（API失败）：回退到旧 max 15 / 5

涨跌量比计算：`calcVolUpDownRatio(closes, volumes, 20)` — 涨日成交量 / (涨日+跌日成交量) × 100%，量比标签：>65% 积累 / >55% 偏多 / ≥45% 中性 / ≥35% 偏空 / <35% 派发。

### RS 调整等级 `rsAdjustGrade(grade, rsResult)`

```js
const norm = rsResult.score / rsResult.max * 10;  // 归一化到 0-10 分
const isDistrib = rsResult.volScore === 0;         // 派发（涨跌量比 <35%）；null=无数据不惩罚

// norm >= 7  + 非派发 → +1 级（强RS升档）
// norm >= 7  + 派发   → 不变（派发阻止升级）
// norm <= 0           → −2 级（极弱RS双降）
// 派发 + norm < 4     → −2 级（派发叠加弱RS，复合双降）
// 派发 + norm 4–6     → −1 级（派发叠加一般RS，触发降级）
// norm < 4  无派发    → −1 级（弱RS降档）
// 4 ≤ norm < 7 无派发 → 不变
// Hold / Exit 等级不受RS影响
```

### `computeEntryRS(sym, sectorEtf)` — 数据获取

- 调用 `/api/history?symbols=${sym},${etf},VOO&from=60daysAgo`
- API 返回 `{ results: { [sym]: { [date]: close } }, volumeResults: { [sym]: { [date]: vol } } }`
- 从 `volumeResults[sym]` 提取与 closes 对齐的成交量数组
- 返回 `{ stockRet, vooRet, sectRet, volRatio }`

### 数据持久化字段（写入 `h.bx`）

```js
h.bx.entryBxGrade    // 纯BX等级（未经RS调整）
h.bx.entryFinalGrade // 最终等级（RS调整后）
h.bx.entryRsResult   // 完整RS对象 { score, max, stockRet, vooRet, sectRet, vsVOO, vooScore,
                     //   vsSect, sectScore, sectVsVOO, sectBonusScore, hasSect,
                     //   volRatio, volScore }
h.bx.entrySectorEtf  // 板块ETF代码（如 "XLK"）
```

### 抽屉 BX 区块（`bxSectionHTML`）

两个 Tab：
- **入场评级**（`data-dsc-panel="entry"`）— 静态展示开仓时记录的 `entryFinalGrade` + RS 分解表
- **实时评级**（`data-dsc-panel="live"`）— 与开仓弹窗相同的实时 BX 表单 + "计算RS" 按钮

持仓列表中的等级 chip（`hc-grade-chip`）展示 `h.bx.entryFinalGrade`，无值时显示 `—`。

### 相关函数（均为顶层作用域，`desk.js`）

| 函数 | 作用 |
|------|------|
| `calcBXGrade(cur, wk, mo)` | 三周期 BX → 等级字符串 |
| `calcRSScore(rsData)` | RS 数据 → `{ score, max, …各维度 }` |
| `calcVolUpDownRatio(closes, volumes, days)` | 涨日量 / 总量 % |
| `rsAdjustGrade(grade, rsResult)` | 等级 + RS → 最终等级 |
| `computeEntryRS(sym, sectorEtf)` | 异步拉取历史价格+量，返回 RS 原始数据 |
| `renderEntryScorecard(bxGrade, rsResult, loading, el)` | 渲染开仓弹窗评分卡 |
| `bxSectionHTML(h)` | 抽屉 BX 区块 HTML（含入场/实时双 Tab） |

---

## ETF 成分股（api/holdings.js）

静态数据，每个ETF前20大持仓，手动维护。数据来源：StockAnalysis/iShares/Global X/VanEck。
最近更新：2026年5月。覆盖：VOO, XLK, XLY, XLV, XLF, XLB, XLP, XLE, XLI, COPX, ITA 等。
更新时需同步修改文件顶部的数据日期注释。

---

## 版本历史摘要

| 版本 | 主要内容 |
|------|---------|
| v1.0 | 初始版本，9栏持仓表格，BX Trend |
| v2.0 | 盈亏柱状图，BX对齐，orange Early状态 |
| v3.0 | 平仓/删除弹窗，持仓类型(equity/etf/crypto)，drawer状态徽章 |
| v4.0 | Analytics/Watchlist/Journal页，真实P&L，权益曲线，本地持久化 |
| v4.1 | 权益曲线网格线、悬停十字准星+工具提示 |
| v5.1 | 模拟仓（Simulation）页，完整纸上交易沙盒 |
| v5.2 | 正式上线，Polygon/Finnhub实时价格，实时行情滚动条 |
| v6.0 | Upstash Redis 跨设备同步，修复多次数据丢失 |
| v6.x | 移动端响应布局，PWA，FAB按钮，P&L日历，BX斜率，Market页(VIX/VXN/板块轮动) |
| v7.0 | progressBucket双轴重设计，ETF成分更新，VOO基准条，筛选重设计(ETF/近止损/近止盈)，部分平仓，已平仓盈亏筛选 |
| v7.1 | 模拟仓挂单系统（市价单/限价单），F&G/RSI昨日变化，板块排名日变化，统一双语页面标题(20px)，Watchlist→Preparation，6态市场状态系统(优先级匹配)，抛售/偏热更名，手册触发条件列 |
| v7.2 | 移除顶部时钟模块，修复响应式根因(body min-width)，新增769–1290px紧凑断点，导航选中改为下划线设计，搜索框简化，持仓数动态关联，市价单/限价单开盘时段门控(isUSMarketOpen)，美股交易日计算(calcTradingDays+usMarketHolidays)，持仓天数改为实时交易日，抽屉天数动态渲染，修复密码页闪屏，手机端挂单队列移至overview上方，FAB按当前页面切换开仓上下文，`.sim-section-label`双语区块标题(ssl-zh/ssl-en/ssl-rule/ssl-meta)，Sim页模拟分析/模拟仓持仓区块标题，Dashboard页持仓总结/持仓列表区块标题，Analytics权益曲线改用真实数据(histPnlLog+dailyPnlLog)，周/月/年切换，修复轴标签拉伸(SVG text→HTML)，修复悬浮tooltip日P&L误差，BX Bars与P&L日历同行排列，Dashboard页标题更新(持仓/持仓总结/持仓列表) |
| v7.5 | 密码页重设计（平台logo内联+玻璃质感输入框+Geist 800字标+页面入场动画），浮盈亏列移至止盈与状态之间，BX表单Score/Slope支持两位小数，页面切换淡入+上移动画(page-enter) |
| v7.6 | AI简报系统：Market页市场日报（Claude Sonnet 4.6，结构化4段式）+ Dashboard页持仓分析（含个股新闻+市场环境）。手动触发设计：页面加载读localStorage，跨日自动重置为生成按钮，Redis 2小时服务端缓存去重，↻强制重生成。徽章/边框颜色统一为accent teal。`_lastMktCtx`全局传递市场上下文。 |
| v7.7 | **多处 bug 修复与分析优化**：分批平仓记录合并（`groupTrades()`，按sym+entry+cost分组），胜率/Analytics指标/Journal统计/出场效率均按交易笔数而非记录数计算；exitQualityHTML按交易组计算峰值和实际盈亏，多批次显示"N次出场"标签。今日盈亏基准修复（`getLastTradingDayStr()`），周末/节假日后不再把开仓前涨跌计入。Auth token改为localStorage（后台切换不再要求重新输密码）。AI持仓简报增加第7字段trimInfo（已减仓比例和平均出场R），让AI分析考虑部分平仓。Market RSI数据源改为SPY。模拟仓NAV含已实现盈亏。已平仓抽屉展示减仓记录+支持出场价内联编辑（wireClosedDrawerEdits）。播报条速度60s→50s。 |
| v7.8 | **三轴市场模型**（取代单一VIX瀑布作主推荐）：轴A方向(SPY vs 50/200MA，决定做多资格)×轴B风险容量(VIX→仓位上限/止损)×轴C情绪(FGI/RSI→减仓/加仓倾斜)，`buildAxes/combineAxes/mkAxesHTML`，方向逆风为闸门、情绪过热触发止盈倾斜。SPY history `from` 延长至400天供200MA。旧6态手册折叠为`<details>`参考，删除`mkStrategyHTML`。AI简报传入dir/posmax/senti并在prompt加入三轴框架。**今日盈亏修复**：卡片%分母改为持仓昨收市值(非totalNotional)；`todayPnlOf(h)`统一卡片与逐股分解(`(last-prevClose)*qty`直算)；移除prevClose休市冻结(与last脱钩导致跨天涨跌被当单日，-23%虚高)。 |
| v8.0 | **Covered Call 权利金记录**：抽屉"交易计划"区新增权利金记录块（+记录权利金弹窗：每股权利金/股数/日期，可删除），`ccNet/ccAdjCost` 计算调整后成本，入场成本显示 `$原始 → $调整后`，表格成本列和卡片入场价带 `cc` 标记显示调整后成本（title 显示原始成本+累计权利金）。h.cost 保持纯净，R/止损不受影响。**抽屉滑动切换**：手机端在抽屉头部左右滑动切换持仓卡片（50px阈值，横向位移需大于纵向），头部显示 `X / Y` 位置计数器，真实仓/模拟仓、列表/卡片模式均支持。 |
| v7.9 | 综合建议6档加emoji(❌⚠️🔄⏫⏸️✅)。VIX风险轴止损放宽(充裕−10%/正常−8%/收缩·极小−5%)。市场模型详情三表用`table-layout:fixed`列对齐。**市场模型基准 SPY→VOO**(方向轴价格/50MA/200MA + RSI 统一为VOO)。**历史回撤参考**(`api/drawdown-context.js`)：VOO/QQQ近15年单日大跌分4档(普通−2~−3%/显著−3~−5%/急跌−5~−8%/崩跌≤−8%)，统计后续5/10/20/60交易日中位涨跌+胜率+p10尾部；当日跌幅自动匹配档位高亮，叠加Claude解读(历史规律/本次异同/操作建议)，含市场上下文(vix/dir/senti)。Redis按日缓存(统计`drawdown_stats`+解读`drawdown_ai`)，localStorage跨日重置。Market页`#drawdown-card`，手动触发，收起/展开。 |
| v8.2 | **今日盈亏彻底修复**：`prevClose` 不再持久化到 localStorage/Redis（`noMarket()` 在保存前剥离），页面加载和云同步时始终从 null 开始，由当次 API 调用填充，消除了跨会话累积的"幽灵旧收盘"问题。`api/quote.js` prevClose 来源改为 Yahoo `indicators.quote[0].close` 原始未调整序列（非 `meta.previousClose`，后者被 Yahoo 针对分拆/特别股息调整，ex-date 当天数值偏低导致虚高涨幅），用 `timestamp` 判断今日 bar 是否已收盘来选正确的 bar（收盘后取倒数第2，开盘前取倒数第1），开盘/非开盘均准确。移除 Finnhub d.pc（长期滞后）。缓存破坏：`desk.js?v=21`+`vercel.json` `must-revalidate` 保证新代码到达客户端。 |
| v200 | **BX/RS 开仓评级系统**：抽屉 BX 区块重设计为"入场评级/实时评级"双 Tab；`calcBXGrade` + `BX_GRADE_META`（10级，A+→Exit，建议仓位/操作描述）；`calcRSScore`（3维度×0-5分，最高15分）；`rsAdjustGrade`（RS归一化后±1~2级）；`renderEntryScorecard` 渲染开仓弹窗评分卡；所有函数从 `wireNewPositionModal` 闭包提升至顶层作用域，解决 `wireBX` 调用 ReferenceError 根因。 |
| v201 | 板块区块移至双 Tab 下方；Tab 重命名为"入场评级/实时评级"；持仓表格"BX Bars"列更名为"评级"（`data.js` COLS 同步更新）；旧持仓无评级时展示 `—`。 |
| v202 | 更新 BX_GRADE_META 描述语：B="日线普通，周月线中等"/B-="三时框均比较普通"/C+="多时框整体较差"；建议仓位"跳过"→"不进场"。 |
| v203 | 卡片模式无评级时展示 `—` chip（替换原 BX Bars 信息）。 |
| v205 | 卡片模式评级 chip 内联在盈亏行：彩色边框+浅色背景 pill，RS 分数 `score/max` 显示在旁边；CSS 新增 `.hc-grade-chip`/`.hc-grade-rs`/`.hc-grade-empty`。 |
| v206 | 修复模拟仓挂单 BX/RS 字段缺失：`SIM_PENDING.push` 时用 IIFE 即时计算 `entryBxGrade`/`entryFinalGrade`/`entryRsResult`/`entrySectorEtf` 写入 `bx` 对象；提交后重置 `_pendingRsResult`/`_pendingRsEtf`。 |
| v207 | 版本缓存破坏 bump（`desk.js?v=207`，`sw.js trendo-v207`）。 |
| v208 | **涨跌量比（20日量比）加入 RS 评分第4维度**：`/api/history.js` 新增 `volumeResults`（Yahoo 日线成交量）；`calcVolUpDownRatio(closes,volumes,20)` 计算涨日量占比；`calcRSScore` 增量比得分（0-5分，>65%=5/>55%=4/≥45%=3/≥35%=1/<35%=0）；新满分 max=20（有ETF）/10（无ETF），无量比数据时回退 15/5；评分卡（弹窗+抽屉入场评级）均展示"涨跌量比"明细行。 |
| v209 | **派发成交量降级机制**：`rsAdjustGrade` 新增三条派发规则（`volScore===0` 时）：①强RS（norm≥7）时禁止升级，维持原级；②一般RS（norm 4–6）时触发降1级；③弱RS（norm<4）时复合双降（原本只降1级）。`volScore===null`（无量数据）不受影响保持向后兼容。 |
| v227-v231 | **SPX 做市商 Gamma（GEX）大卡片**（Market页，VIX卡下方整行）：数据源历经 Yahoo期权(crumb认证被429限流)→Polygon期权(403无权限)→**CBOE免费延迟期权链**(cdn.cboe.com `_SPX.json`，唯一可行免费源)。指标：Net GEX(0-30DTE ±15%行权价，每1%波动对冲美元量)、**波段口径swing=剔0DTE**(0DTE收盘清零，对隔夜持仓无延续性；正Gamma但swing<0时卡片和综合建议均警示)、Gamma Flip、Call/Put Wall、DTE三桶、距离%、**仓位修正因子×0.4~×1.15**(乘轴B仓位上限)。卡片：价格结构条(Put Wall—Flip—现价—Call Wall，Flip左红右绿)、4个level pill、较昨日Δ+近N天分位(Redis `gex_hist_v1` 每日快照120天)、DTE分解、状态解读文案。`combineAxes` 负Gamma/临界/正但swing负时追加警示；AI市场简报gex参数7字段。注意：GEX绝对值随spot²和OI增长，固定阈值会过时，读数看分位和Flip距离；当前SPX~7450下正常正Gamma区间约+30B~+80B。手机端 `.mkt-row.mkt-row-full` 双class防被2列规则覆盖。 |
| v245-v252 | Journal页重设计（标签系统3类21个/归因摘要/BX天数chip）；持平(pnlFinal===0)三处统一badge设计（列表/卡片/Journal）+入场时机绩效模块（Analytics，按BX天数分段）。 |
| v253-v256 | **期权滚动策略模块**（Sim页，`SIM_OPTIONS`）：期权链数据源尝试 Yahoo(401 crumb被挡)→Nasdaq(500 Akamai挡Vercel IP)→CBOE延迟链(可用但15min延迟数值仍对不上券商)，最终 v256 定为**手动记录模型**：只有标的ETF现价实时（fetchPrices→`_optSpot`，`_optWatchSyms()`并入quote拉取），行权价/权利金/到期日/手数全部手动输入。CSP卖Put/CC备兑Call双策略；卖出弹窗实时算权利金收入/占用现金/盈亏平衡/年化；持仓卡：安全垫距离、到期预估(按现价OTM作废/ITM指派)、时间损耗进度条、手动记Mark算浮盈；到期自动结算(需live spot)；平仓buy-to-close手动填买回价；滚仓=平旧+预填开新；汇总条4格；已了结列表。云同步4处已补`simOptions`。`api/history.js`恢复原版(期权branch已删，**Yahoo UA必须保持短版**——v253换完整Chrome UA触发风控致VOO/VIX拉取失败)。Vercel Hobby限12个serverless函数(新增API前先数)。模态复用：sell/close/mark三模式(`_optModalMode`隐藏字段行)。 |
| v261-v266 | 期权模块完善：平仓/滚仓弹窗补价格+日期字段（`#opts-row-premium` 嵌套在 wrapper `#opts-row-qty-premium` 内，非sell模式要显示wrapper只藏qty列）；**预设单**（盘前 `status:"pending"` 只填 targetPremium，开盘后「记录成交」填实际权利金激活为open）；卡片系统重设计（`.opts-card-hd`头行 + `.opts-card-metrics` 4列grid + foot）；单位手→张；ETF chips扩至6个。 |
| v267-v269 | 顶部现价pills与chips同步为 DRAM/MAGS/SMH/GLD/IWM/QQQ 6个（`OPT_WATCH_SYMS`）；到期徽章"到期作废 OTM"→"到期OTM"；**入场Delta（可选手填）+ entryDTE（自动快照）**，已了结卡片新增指标行（`_optDoneMetaRow`：入场DTE/Delta/持仓天数/权利金捕获率/年化收益）；`.form-input` 补 `width:100%+box-sizing:border-box+min-width:0` 修手机端弹窗输入框溢出（浏览器input固有min-width撑破两列flex）。 |
| v270 | **Serverless CPU 优化**（期权模块上线后 Fluid Active CPU 涨5-6倍的修复）：①期权6个watch ETF只在Sim页面板可见时并入quote轮询，后台只拉 `_optLiveSyms()`（open + CSP被指派未出仓的标的，供到期结算/正股浮盈）——此前只要有open期权仓位就7×24每30秒多拉6个symbol，还可能把symbol数推过15的分块边界使invocation翻倍；②休市且无crypto持仓时价格轮询30s→10min（`tick()` 内 `effInterval`，pull-to-refresh/切回前台/下单仍 `lastPriceFetch=0` 立即刷新）。 |
| v271 | **Inspirations页（合并Journal+Preparation）+ Options期权专页**：Journal和Preparation两页合并为Inspirations（灵感，灯泡图标），内置子tab「复盘 Journal / 准备 Preparation」（`inspSubTab` 状态，`.page-subtab-bar` 组件）。新增Options期权专页（overlapping circles图标），子tab「实盘 Live / 模拟 Sim」（`currentOptMode`），SIM_OPTIONS迁出Sim页，与新增`REAL_OPTIONS`各在对应子tab渲染（`_activeOpts()`返回当前数组引用，`renderOptions()/wireOptions()`参数化，原名保留别名）。`_optLiveSyms()`扫描双数组。`REAL_OPTIONS`全局变量+localStorage(`trendo_v4_real_options`)+云同步(`realOptions`字段)。导航6 tabs: Dashboard/Sim/Market/Analytics/Inspirations/Options。`_optWatchSyms()`和现价pills仅在Options页可见时全量拉取。上次打开页 journal/watchlist 自动迁移为 inspirations。 |
| v500-v505 | 仓位计算器（BX+RS+ST综合评级自动联动风险%）；开仓表单市价单预估价+仓位计算器适配限价/市价；持仓抽屉入场价/持股数量可编辑并联动recompute；已平仓列表分批出场记录在完全平仓后自动合并为一行（`mergeClosedForDisplay()`，按sym+entry+cost分组，仅在持仓已脱离HOLDINGS时合并，保留原始分批记录供P&L日历/抽屉执行记录还原）；delete/restore按钮修复为按整笔交易组精确匹配；`.restore-btn`补齐与`.sim-restore-btn`一致的悬停显隐/警告色样式（此前完全无样式）。 |
| v506 | **设计 Token 与组件层更新**（参考 ETF CoTrade 视觉语言，仅改样式不改内容/结构）：`--up`/`--down`/`--ok`/`--danger` 色相向更克制的薄荷绿+珊瑚红收敛（145°→158°、饱和度降低），全站含硬编码字面量的同色派生值（BX评级色、状态徽章等）同步替换；`--line` 边框透明度 .6→.5，卡片描边更细；新增"teal短刻度线"标签组件——`.analytics-metric-label`（Analytics页）/`.sim-astat-label`（Sim页）/`.j-statsbar-label`（Inspirations统计栏）/`.mkt-card-label`（Market页）统一加 `::before` 刻度线+11px圆角卡片，四处结构一致的"指标tile"视觉签名统一。后续按页面（Dashboard总结区/Market三轴卡片等）适配为第二阶段。 |
| v507 | **Dashboard 总结卡片 + 持仓表格徽章系统适配新视觉语言**（第二阶段第一批，保留全部原有元素/数据）：`#overview` 4张卡片（总资产/总浮盈浮亏/今日盈亏/当前持仓数）+ 仓位分布卡新增双语大写标签（NAV·总资产/OPEN P&L·总浮盈浮亏/DAY P&L·今日盈亏/OPEN POSITIONS·当前持仓数/ALLOCATION·仓位分布）+ teal刻度线（`.ov-card-hd`包裹`.ov-tick`+`.label`，移除旧版label下划虚线避免与刻度线重复强调）；`--radius` 10px→12px 全局圆角统一（`.ov-card`/`.ov-pie`/`.panel`等引用该变量的容器自动生效）；持仓表格徽章描边化对齐参考图 CSP/CC 标签质感——`.status`（进度状态徽章）、`.bxg-val`（列表视图评级chip，此前仅纯色文字无背景/边框，现与卡片视图`.hc-grade-chip`观感一致）、`.pending-order-badge`（模拟仓挂单市价/限价标签）统一加 `currentColor` 半透明描边。 |
| v508 | **修复持仓表头与内容错位（第一步，未根治）**（真实仓+模拟仓通病）：`<thead>` 只为 `COLS` 生成表头 `<th>`，但每行 `<tbody>` 都多一个"操作"列 `<td>`（关闭/删除/撤回按钮），表头比数据行少一列。修法（与 v7.9 Market 页三表同款）：表头补一个空 `<th class="th-actions">`占位对齐操作列；`table.holdings`/`table.sim-holdings` 改 `table-layout:fixed`；新增 `<colgroup>`（`#holdings-colgroup`/`#sim-holdings-colgroup`）由 `colgroupHTML()` 按 `COL_WEIGHT` 权重表动态生成各列百分比宽度。**此版本本身仍有残留错位**，根因见 v509。 |
| v509 | **彻底修复表头错位真正根因**：`table.holdings`/`table.sim-holdings` 的 `tbody tr::before{content:"";position:absolute;...}` 一直被用来画悬停/选中时的左侧竖条高亮。问题在于——`<tr>` 是 `display:table-row`，浏览器的表格"匿名对象生成"（anonymous table object construction）发生在应用 `position:absolute` **之前**：只要 `content` 不是 `none`，哪怕定位成绝对定位，仍会被当成该行的一个匿名单元格参与列计数，正好吃掉第 0 列的位置，把这一行真正的 9 个 `<td>` 全部顶到右边一列，最后一个"操作"列则被挤出 colgroup 范围只剩 0 宽——这与 v508 截图看到的现象（整体右移、状态徽章消失在右侧）完全吻合。`table-layout:auto` 下这个 bug 一直存在但因自动列宽算法掩盖不明显，切到 `fixed`+`colgroup` 后被放大成肉眼可见的错位。修法：删除 `tr::before`，改用 `box-shadow: inset Npx 0 0 0 var(--accent)`（box-shadow 是纯绘制效果，不参与盒模型/表格列生成）实现同样的左侧高亮条。**排查方法记录**：本环境默认网络策略禁止访问任意外网 URL（含 Google Fonts），但 `file://` 本地文件 + Playwright（`/opt/pw-browsers/chromium`）不受此限制，可用于以后任何需要真机截图/量测的场景——`localStorage.setItem('trendo_auth_v1','1')` 跳过密码墙，写入 `trendo_v4_holdings`/`trendo_v4_sim_holdings` 等 key 注入测试数据，`getBoundingClientRect()` 对比表头与数据行各列坐标可精确定位此类像素级错位，比反复凭截图猜测快得多。 |
| v510 | **手机端持仓表格布局修复（第一步）**：v508 起表格改 `table-layout:fixed`+`width:100%`，桌面正常但手机端把全部 9 列压进 ~360px 视口导致文字重叠（如 `$63.$57.71.00`）。首版方案：仅手机端隐藏止损/止盈 + `min-width:560px` 横向滚动。v511 起改为桌面手机统一隐藏。 |
| v511 | **止损/止盈列全端隐藏 + 手机列间距加大 + 桌面状态徽章与操作按钮重叠修复**：①`data.js` 的 `COLS` 里 `stop`/`target` 改 `on:false`——桌面+手机列表视图均默认不显示止损止盈（数据仍在抽屉可编辑、level bar 可视），设置里列选择器仍可手动勾回；`visTableCols` 简化为 `c.on && !(isClosed && closedHide)`，移除 v510 的 `isMobileWidth`/`MOBILE_HIDE_COLS`/断点重渲染监听（列集不再随视口变化）。②手机端表格列内边距 `7px 8px`→`9px 14px`、`min-width` 560→640px，列间距更宽松（真实仓+模拟仓共用同一组 `td/th` padding + 首列 sticky 规则，删除 sim 重复规则）。③桌面状态徽章（如"近止损 · Near Stop"）此前宽于其列、溢出到操作列压住关闭/删除按钮——`progstatus` 列权重 `COL_WEIGHT` 140→165，且移除止损止盈后 `colgroupHTML` 把释放的宽度重新摊给各列，状态列变宽后徽章不再溢出（实测徽章右缘 1286px、首个操作按钮左缘 1346px，留 60px 间隙）。 |
| v537 | **修复同symbol多笔已平仓交易在抽屉/导航中互相覆盖**：真实仓+模拟仓的卡片点击、上下键导航、抽屉滑动切换、导航计数器、表格/卡片选中高亮，此前均只按 `sym` 匹配"当前选中交易"，导致同一股票存在两笔独立已平仓交易时点开第二笔仍显示第一笔数据。改为统一用 `sym+entry+cost` 复合键（`tradeKey()`）匹配，`selectedEntry/selectedCost`（+ Sim 对应）记录抽屉当前具体打开哪一笔；表格 `<tr>`/卡片 `div` 补 `data-entry`/`data-cost`；`_drawerNavList` 卡片视图分支改用 `mergeClosedForDisplay` 与列表视图口径一致。聚合计算（`groupTrades`/`mergeClosedForDisplay`/月度回测）本就按复合键分组，未受影响。 |
| v538-v539 | **Market 页综合建议文案改为状态标签型 + Inspirations 归因摘要精简 + 新增"策略失效"标签**：`combineAxes` 的 6 档 headline 从"加仓动作型"（❌禁止新多仓/⚠️止盈禁新仓/🔄分批建仓/⏫小幅加仓/⏸️持仓观望/✅正常进攻）改为纯文字状态标签（逆风区/过热区/恐慌区/偏冷区/偏热区/顺风区，后两档 v539 定稿为 `getSentimentAxis` 同名情绪标签而非另造"修复区/滞涨区"），标题只描述当前所处区间、不下达指令，颜色仍由 `combined.color` 内联样式驱动，不依赖 emoji；具体操作留在 detail 文案与三轴卡片里；优先级/GEX警示拼接逻辑不变。归因摘要 `.jts-sub` 删除"Insight ·"英文装饰前缀，只保留"N 笔已标注"。`JOURNAL_TAGS` 管理组新增 `mgmt_invalid`「策略失效」（红色 `var(--down)`）。 |
| v560 | **综合建议 headline 改回动作词 + 新增独立状态标签**：`combineAxes` 返回值新增 `state` 字段，`headline`（防守/止盈/布局/分批参与/保持持仓/正常配置）与 `state`（趋势逆风/极端过热/恐慌积累/情绪偏冷/情绪偏热/趋势顺风）分离展示——headline 说"怎么做"，state 说"为什么"；`detail` 精简为一句话（如"禁止新开多仓，保护已有仓位"），移除仓位上限/止损宽度的重复数字（已在下方风险容量轴卡片展示），GEX 警示仍无条件追加在句尾。`mkAxesHTML` 新增 `.mkt-combine-state`（`.mkt-combine-head` 改 `flex` 布局，headline+state 同行）。AI 市场简报 `_lastMktCtx.regime` 同步改为 `"${headline} · ${state}"` 传给 Claude。 |
| v561 | **GEX 警示从 detail 长句改为 state 短后缀**：`combineAxes` 删除拼在 `detail` 末尾的 GEX 长句（负Gamma/临界/正转负三种各一整句），改为 `gexTag` 短语（" · 负Gamma"/" · Gamma临界"/" · Gamma转弱"）直接拼进 `state`（如"趋势逆风 · 负Gamma"），与已有的状态副标题风格统一，detail 恢复成纯粹的一句话操作建议，不再有变长的风险附注。 |
| v562 | **综合建议标题放大 + 加对应色 emoji 圆点**：`combineAxes` 每档新增 `emoji` 字段（🔴防守/🟠止盈/🟢布局/🔵分批参与/🟡保持持仓/🟢正常配置，与既有 `color` 一一对应），`mkAxesHTML` 在 headline 前插入 `.mkt-combine-emoji`；`.mkt-combine-head` 字号 22px→30px（手机端 15px→20px），新增 `.mkt-combine-emoji`（22px/手机16px）与 `.mkt-combine-state` 字号手机端同步微调（11.5px）。 |
| v563 | 综合建议标题字号 30px→26px（手机端同步统一为 26px，此前手机端更小 20px）。 |
| v564 | 综合建议标题手机端字号改回 20px（桌面保持 26px）。 |
| v565 | **期权页汇总条重设计为"权利金总账"（Premium Ledger）卡片**（实盘/模拟仓共用 `_optSummaryHTML`，两个 tab 自动同步）：替换旧版"1个净盈亏数字+可选侧栏+4格网格"，改为参考截图的两段式布局——①卡片头部左侧 PREMIUM LEDGER 标签+标题+免责说明，右侧大号"净现金流"数字（`卖出总收取Σpremium*100*qty`−`买回总支出Σ仅closed的closePremium*100*qty`，含未结算/被指派未平仓仍在手的权利金——不同于下方"已结算"口径），中间三格算式行（01卖出总收取 − 02买回总支出 = 03净现金流，第三格按盈亏色调 `mkAlpha` 浅底高亮），底部两行圆点分色小结（Settled Premium P&L=已有的 `realizedPnl`；Open Premium P&L=已有的 `manualMark` 浮盈）；②6格指标网格（`opts-ws-grid-6`，3列2行/手机2列）：已实现期权收益(=realizedPnl)、Open P&L(期权浮盈+持股浮盈合并展示+拆分子项)、平均Delta(新增，settledPosns按qty加权`entryDelta`)、胜率(复用)、权利金保留率(新增聚合版，`settledPrem/settledGross`，此前只有单笔卡片版本)、占用资金(复用`totalOccupied`+新增占组合比例`/totalNotional或simNotional`)。新增字段全部来自现有 `_optFinalPnl`/`_optAnn`/`premium`/`entryDelta` 等既有数据，无需改动 SIM_OPTIONS/REAL_OPTIONS 数据模型。CSS 删除死代码 `.opts-pnl-hero*`/`.opts-pnl-side*`/`.opts-pnl-occ*`（旧侧栏样式，新设计不再需要），新增 `.opts-ledger-*` 系列类名，手机端 `@media(max-width:640px)` 补充堆叠布局。 |
| v566 | 占用资金去掉占组合比例（只留 `$金额` + `未平仓N张`）；`.opts-summary-block` 改为唯一的外层边框容器（`border+border-left accent+border-radius+overflow:hidden`），把 ledger 卡片和 6格网格包成一张连续卡片（内部用 `border-top` 分隔线区分两段），与下方持仓卡片列表之间 `margin-bottom` 10px→24px 拉开距离，使"计算模块"与"持仓模块"形成两个边界清晰的独立区块。 |
| v567 | **权利金计算模块拆为两张独立卡片 + CSP指派立即结算重构**：①`.opts-summary-block` 改回 `display:flex;gap:12px` 的两张独立卡片（ledger 卡 + 6格网格各自 `border+border-left accent+border-radius`），替代 v566 的单卡内部分隔线方案。②**CSP 被指派后期权腿立即计入已平仓**（不再等到手动"记录出仓"）：`_optFinalPnl` 简化为统一 `return pos.realized ?? 0`（删除 CSP+assigned 专属分支），`pos.realized` 在 `settleExpiredOptions` 指派时就已经是纯权利金（`premium*100*qty`），此后永不再被覆写——`openAssignedExitModal` 确认出仓时删除了原先把 `pos.realized` 覆写成"权利金+正股盈亏"合计的那一行，正股出仓盈亏改为只在 `_optPnlBreakdown`（已有独立计算，未改动）里展示，不再倒灌回期权侧的已实现值，避免出仓时重复计账；`_optAnn` 删除"未出仓CSP不算年化"的提前返回。`_optSummaryHTML` 的 `settledPosns` 从排除"仍持股未出仓的CSP"改为直接等于 `done`（liveAssigned 不再与 settledPosns 互斥，同一仓位可以"期权已结算+正股仍持有"同时成立），使 Realized Option P&L/胜率分母/平均Delta/权利金保留率都会立即纳入刚被指派的 CSP；胜率计算天然不受影响（仍按 status 精确过滤 expired/closed，指派状态继续不计入胜负）。③**持有正股卡片改为"正股"框架**：header 徽章从 `CSP`（紫色期权徽章）换成新增的 `.opts-badge-stock`（中性灰"正股"徽章），代号后不再跟着 `$60P` 这种期权式行权价+类型后缀，改为在旁边一个 muted 小标签展示"CSP指派 · $60P"仅作溯源说明；`+CC`/`记录出仓`按钮与联动计算（`ccPerShare`/`adjustedCost`/`totalCcPrem`）完全未改动。`_optDoneMetaRow` 新增 `assigned` 状态下的"权利金捕获 100%"展示（此前只有 expired/closed 有）。 |
| v568 | **持仓模块整体包成一张卡片**：`renderOptions()` 把待执行/持仓中/持有正股/已了结/月度明细全部包进新的 `.opts-positions-module`（`border+border-radius+overflow:hidden`，和计算模块的两张卡片同一视觉语言），取代此前"计算区块 margin-bottom 拉开距离、持仓区仍是裸列表"的方案，页面现在明确分成"计算"与"持仓"两个独立卡片模块。 |
| v569 | **权利金计算模块改用 Analytics 页同款卡片语言**：`_optSummaryHTML` 不再是"两张描边卡片"，改为套用 `.analytics-card`（Analytics 页复盘概览等模块同款：纯 `border:1px solid var(--line)`，不带颜色描边，标题用 `atitle()` 生成的小色块tick+中英文，与 Analytics 页视觉统一）——净现金流大数字、三格算式、已结算/持仓中分色小结、6格指标网格全部并入这一张卡片内部，取代 v567 的"两张独立描边卡片"方案；`.opts-ws-grid` 6格网格改为卡片内嵌的轻量分组（`border-radius:8px` 无外框），不再自带描边。持仓模块 `.opts-positions-module` 圆角同步为 12px 与 `.analytics-card` 对齐。删除死代码 `.opts-ledger-card`/`.opts-ledger-eyebrow`/`.opts-ledger-title` 相关 CSS。 |
| v570 | **6格指标网格拆成两个3格独立小组，行间用间距不用线**：原本 6 个 stat 用同一个 `grid-template-columns:repeat(3,1fr)` 连成一体，两行之间靠 `background:var(--line)` 的 1px 网格线分隔——视觉上是"一条线"而不是"两个独立模块"。改为 `.opts-ws-rows`（`flex-direction:column;gap:12px`）包两个独立的 `.opts-ws-grid.opts-ws-grid-6`（各自 3 格、各自圆角），行与行之间是真正的空白间隔。手机端同步修正：此前 `.opts-ws-grid-6` 沿用了 6 格网格的 `repeat(2,1fr)` 两列规则，3 格内容两列布局会在第二列多出一个空白格；改为单列 `1fr` 堆叠，不再有多余空格子。 |
| v571 | 计算模块与持仓模块之间的间隔 `.opts-summary-block` `margin-bottom` 24px→32px。两张卡片本就已各自独立描边（v568 起），但卡片底色 `--bg-1`(L .175) 与页面底色 `--bg-0`(L .14) 只差 0.035，加上描边极淡，24px 的空隙不足以让"两张卡"读出来，观感仍像"一条分隔线"；拉到 32px 后空白带够宽，模块边界才明确。 |
| v572 | **真正根因：外层 `#opts-real-panel`/`#opts-sim-panel` 一直带着 `background:var(--bg-1)`**——这是重构前"整页一个大面板"时代的遗留样式，包住了权利金计算模块和持仓模块之间的全部间隙，导致 v571 拉宽 margin 也没用：间隙本身画的是和卡片同色的 bg-1，不是页面深色 bg-0，视觉上永远像"一条描边线"而不是"镂空的间隔"。去掉这层外壳的 `background`/`border`/`border-radius`/`overflow`（只保留 `margin-top`），让间隙露出真正的页面底色，两个模块才读成两张独立浮起的卡片。 |
| v573 | 持仓模块与权利金计算模块顺序对调：`renderOptions()` 里 `positionsHTML` 拼在 `_optSummaryHTML(open, done)` 前面，`.opts-summary-block` 的 `margin-bottom:32px` 相应改为 `margin-top:32px`（间隙现在需要留在计算模块上方而不是下方）。 |
| v574 | 删除持仓模块顶部"持仓中 · Open · N"文案，直接从 CSP/CC 策略分组标签开始展示（待执行/持有正股/已了结等其他小节标签不受影响）。 |
| v575-v576 | VIX/VXN 分档词汇改为恐惧/贪婪语系（贪婪/中性/恐惧/恐慌/极恐），随后对调恐慌↔极恐顺序（VIX 30-50→恐慌，≥50→极恐），`getRiskAxis`/`MKT_ZONES`/`mkPlaybookHTML` 同步。 |
| v577-v580 | **月度回测（现持仓+模拟仓）与分析复盘重设计**：`renderMonthlyBacktest` 引入 `isCombinedMode`（持仓中+本月已平仓合并口径）与 `closedOnlyItems`（仅已平仓口径）双轨——盈亏总额/评级/行业用合并口径，交易分布/收益率细分仅已平仓口径（浮动结果不适合算胜率）；总览卡改 3×2（规模一排+表现一排），新增总投入金额/资金利用率（月度）或平均持仓天数（lifetime）。现持仓页删除"本周复盘"模块只留财报日历；模拟仓页删除财报日历模块（并入现持仓页 `renderEvents()`，含 real/sim 来源标签）；Analytics 顶部卡片同步加总投入金额+资金利用率。**Bug**：删除本周复盘时误删了内嵌的 `renderEvents()` 调用点，财报日历随之消失——修复为在 init 序列单独调用。 |
| v581 | Analytics「复盘概览」卡片重排为 5×2 双排分组（规模与收益：总投入金额/资金利用率/已实现盈亏/资金加权收益率/历史回撤；交易分布：已平仓笔数/总体胜率/盈利数量/亏损数量/持平数量），新增 `.sim-a-stats.cols-5`。 |
| v582 | Analytics 5×2 卡片手机端断点从 3 列改为 2 列（`cols-5` 移动端 `repeat(2,1fr)`），与其余模块的手机排版规范统一；清理一处重复 CSS 规则。 |
| v583-v584 | **财报日历彻底修复**：新增 `fetchAllEarnings()`，页面加载时为现持仓+模拟仓每个 symbol 批量调 `/api/earnings`，写回 `h.earnings` 并触发重渲染（此前 `earnings` 字段只在开仓弹窗手动点"自动获取"时写一次，当季过后永久过期，日历长期为空），按 symbol 缓存 24h 且过期日期强制重查。随后修复 `renderEvents()` 自身三个叠加 bug：①14 天硬窗口导致财报季刚过时全空——改为不设前向截止，按日期升序展示全部已知财报日；②`new Date("YYYY-MM-DD")` 按 UTC 解析，在美股负时区下 `setHours(0,0,0,0)` 回退一天，恰好今天的财报会被过滤掉——新增 `parseLocalDate()` 按本地日解析；③`renderEvents()` 全程只在 init 调用一次，云同步 `applyCloudData()` 替换 HOLDINGS/SIM_HOLDINGS 后从不重渲染——现已在 `applyCloudData()` 里补上 `renderEvents()+fetchAllEarnings()`。过期日期不再静默丢弃，改为底部提示"N 个持仓的财报日期已过期"。 |
| v585 | 月度回测「最佳 / 最差」改用合并口径（原来只从已平仓交易里选，会漏掉本月表现最极端、通常还拿在手上的那一只）；卡片标签加"持仓中/已平仓"状态 chip 标出数字是否还会变；空态文案同步调整。lifetime 的「分析复盘」不受影响，仍保持已平仓口径。 |
| v586 | 月度回测/分析复盘小节顺序重排为「组合层面（规模/表现/盈亏总额）→ 逐笔拆解（交易分布/收益率/最佳最差/评级分层表现/行业表现）」，用 `.simb-part` 分区卡片包裹两大块；小节标题统一为 `.simb-subtitle`（teal 刻度线+中英文+可选口径标签+可选说明），取代此前并存的两套写法；行业贡献→行业表现；盈亏总额从裸网格改为跟规模/表现一致的 tile+sub 写法。 |
| v587 | **月度回测新增历史月份**：此前只统计自然月当月，一进入新月上月记录就整个消失。新增 `historicalMonthsHTML()`，按 `entry` 日期把 sourceArr/otherArr 分桶为历史月份，倒序列在当月内容下方，每月一个 `<details>` 折叠块，默认收起只留标题行（月份+净盈亏色标+笔数），展开为当月同款两分区模板。「当月回撤」历史月份没有逐日峰值数据可回放，显示"—"。仅 desk/sim 两个按月切分模块生效，lifetime 分析复盘不需要。 |
| v588 | **月度回测接入 VOO 影子基准对比**：`资金加权收益率`（Σpnl/Σ成本）此前 sub 文案声称"可与大盘当月涨跌幅同层对比"但站不住脚——仓位入场时点参差不齐，直接比"整月涨跌幅"等于假设资金月初就全部到位。新增**逐笔配对影子基准**：给每笔仓位配一段跟它自己实际入场→出场时间完全一致的 VOO 涨跌幅（已平仓用真实 entry→真实 closedAt，不管哪个月平的都不冻结；持仓中用真实 entry→exitDate，当月模块传今天/历史模块传该月最后一个交易日），按金额加权聚合出 Alpha，替换 sub 文案为真实对比值。**历史月份新增"冻结"**：仍持仓中的部分点开时异步拉取该 symbol 在月末交易日的收盘价定格 pnl（不再用今天的实时价），已平仓的永远用真实 `pnlFinal`+真实 `closedAt`（不冻结——那已经是定论，冻结等于用虚构数字覆盖真实结果）。**架构**：`renderMonthlyBacktest` 拆成 `.simb-current-mount`（每次调用都重建，跟随实时行情）+`.simb-history-mount`（仅当 `monthlyEntitySignature`——sym+entry+qty/closedAt 的指纹——变化时才重建），避免 `fetchPrices()` 30 秒一次的价格轮询把用户刚展开的历史月份重新收起、把已经拉到的冻结结果也丢掉；历史月份改为点开才发请求（`wireHistoryMonths` 监听 `toggle`），结果按 `sectionSel:monthKey` 缓存至会话结束；当月基准按 `sectionSel` 缓存 20 分钟并发去重（`_curBenchCache`）。Playwright 回归：Alpha 数值 vs 手工验算一致、GOOG 冻结 pnl 精确匹配月末价计算、7 月开仓 9 月平仓的仓位正确用真实 9 月数据而非 7 月冻结、真实 30 秒价格 tick 后历史月份保持展开且不重复发请求、lifetime 分析复盘不受影响。 |
| v589 | **修复历史月份偶发"加载失败" + 跑赢基准改为独立 tile**：`api/history.js` 的 Yahoo 请求此前没有超时——同一批 symbol 里只要有一个慢/卡住，`Promise.all` 就会一直等，最终撞上 Vercel 函数级默认 10s 超时，整个请求失败（客户端看到"加载失败"），symbol 数少的月份侥幸跑得完就没事，这正好解释了"某个月失败、其他月都行"的现象。补上 `signal: AbortSignal.timeout(6000)`（单个 symbol 超时静默跳过，不拖累整批）+ `vercel.json` 给 `api/history.js` 单独设 `maxDuration:20` 留余量。「表现」排的"资金加权收益率"tile 此前 sub 塞了"VOO同期 +X% · Alpha +Ypp"整段文字，手机端窄列（v588 引入）装不下会折成 3-4 行，把同一网格行里的"综合盈亏"/"本月回撤"也一起撑高、底部留大片空白，跟其余卡片观感不协调。改为新增独立的"跑赢基准" tile（`alphaTileHTML()`），Alpha 数字单独一行、VOO 原始涨跌幅退到 sub；「表现」排从 `cols-3` 改回 base `.sim-a-stats`（4格，跟下方"交易分布"排同一套桌面4列/手机2×2响应式，复用模块里已验证过的模式，不用新造）。 |
| v590 | **`computeFrozenMonth` 加客户端重试 + 12s 超时**：v589 的服务端超时只解决了"一个慢 symbol 拖垮整批"，没覆盖部署边缘节点滞后/Yahoo 偶发限流这类瞬时失败——现在失败后自动重试一次（800ms 后），失败原因打到 console（`[月度回测] 历史价格拉取失败...`）方便下次复现时直接从 devtools 里定位。**月度回测/分析复盘手机端统一为 2 列**：`cols-3`（规模、盈亏总额两排，各 3 格）此前手机端仍强制 3 列，在 390px 下比 `cols-5`/表现排的 4→2 更挤；改为 `@media(max-width:768px)` 下也变 2 列（3 格自动排成 2+1），跟模块里其余行手机端全部 2 列的观感统一。 |
| v591 | **历史月份错误信息直接展示在卡片上 + 修复 crypto symbol 查询**：`computeFrozenMonth` 两次重试都失败后不再只显示"加载失败"四个字，改为返回 `{error, symbols}`，卡片上直接展示具体报错原因（HTTP 状态码/超时/响应缺 VOO）+ 实际请求的 symbol 列表——手机端不方便开开发者工具，用户不用连电脑，读一下卡片文字就能把关键信息反馈回来定位问题。顺带修复一个真实 bug：仍持仓中的仓位如果是 crypto（如 BTC），历史价格查询此前一直传裸 symbol（"BTC"），但 `/api/history` 代理的 Yahoo 接口只认 "-USD" 后缀（"BTC-USD"），裸 symbol 查不到任何数据——`computeEntryRS` 早就用同一映射处理过这个坑，`computeFrozenMonth` 之前漏了，新增 `_histYahooSym()` 补齐，crypto 仓位现在也能正确冻结在月末价，不会静默退化成用实时价占位。 |
| v592 | **修复历史月份"响应中没有 VOO 数据"的真正根因**：v591 加的诊断信息当场揪出真凶——某用户模拟仓 7 月仍持仓中的股票有 34 只，`symbols = [...openSyms, "VOO"]` 里 VOO 永远拼在最后，而 `/api/history` 服务端对单次请求的 symbol 数做了 `.slice(0, 30)` 截断，VOO 排第 35 位直接被截没，整个月因此被判定失败——这解释了"只有某个月失败、其他月都行"：失败与否只取决于那个月仍持仓中的 symbol 数量是否越过 30 这条线，跟月份本身、跟"八月是否已开盘"完全无关。修法：`computeFrozenMonth` 把 VOO 拆成独立一次请求（体积恒定 1 个 symbol，基本不会失败），股票列表单独一批；服务端上限 30→50 给活跃交易者的真实持仓规模留够余量。两批并行发出，互不拖累——股票批即使真的超过上限，最多是排到上限外的几个 symbol 拿不到冻结价、优雅降级为实时价占位，不会像之前那样让 VOO 被误伤进而拖垮整个月。 |
| v593 | **VOO 基准改回日历月涨跌幅**：v588 引入的"逐笔配对影子基准"（每笔仓位按自己实际入场→出场日配 VOO 涨跌幅，按金额加权聚合）数学上更精确，但已平仓仓位若拖到后续月份才平仓（按 v588 设计，用真实 closedAt 不冻结），会把那之后月份的 VOO 涨跌也混进"当月"的基准数字里——弃用户实测：7月一笔跨到9月才平仓的仓位，把"VOO同期"从真实的 7月涨跌幅 1.7% 拉到了 2.2%，跟外部数据源核对不上，直觉上像是算错了。改为纯粹的 VOO 日历月涨跌幅（该月第一个交易日收盘→月末最后交易日收盘，当月进行中则→今天收盘），不再依赖任何持仓数据，是固定的单一数字。新增 `closeOnOrAfter()`（`closeOnOrBefore` 的镜像，找月初1号之后最近的交易日）+ `vooCalendarPct()` 取代 `shadowBenchmarkPct()`；`fetchCurrentMonthBenchmark()` 因此不再需要持仓数据，缓存键从按 sectionSel 改为按 monthKey，desk/sim 共用同一份 VOO 数据、少发一次请求。代价（明确取舍）：不再是学术意义上跟"资金加权收益率"逐笔时间对齐的精确配对，只是常规的月度参照，两边入场时点不同带来的公平性问题重新出现——用户已知晓并接受，图的是直观、能跟外部数据核对。Playwright 回归：跨月平仓场景下"VOO同期"从旧算法的 2.2%（混入9月）改为新算法的 1.7%（纯7月，与独立手算的日历月涨跌幅 1.73% 一致）；当月（进行中）场景与单笔仓位历史场景也分别验证过与手算一致。 |
| v594 | **修复 `api/history.js` 交易日错标一天的根因**：用户连续报了3-7月共5个月的 VOO 涨跌幅都跟外部数据源对不上（偏差0.3~0.85个百分点，7月因为真实值接近0%还直接把符号搞反了），排查发现 `new Date(ts*1000).toISOString().slice(0,10)` 用 UTC 时区给 Yahoo 返回的原始时间戳转日期——但 VOO 是美股，K线应该按**美东时间**判定属于哪个交易日，UTC 硬转会在某些锚点时间下把交易日错标到前一天或后一天（用 Node 实测：一根标记美东晚8点的K线，UTC 转换会跨过 UTC 零点被错标为下一天）。这类"差一天"的误标，在大多数场景下无感（相邻两天价格通常接近），但恰好直接命中月度回测最依赖的"月初/月末第一个和最后一个交易日"这两个边界点，导致整月涨跌幅的计算基数就是错的。改用 `toLocaleDateString("en-CA", {timeZone:"America/New_York"})` 按交易所本地时区取日期（en-CA locale 天然输出 YYYY-MM-DD 格式），从数据源头修好，不需要改任何客户端逻辑——`computeEntryRS`（RS评分）等其他消费 `/api/history` 日期数据的调用点也一并受益。 |
| v595 | **VOO 月度涨跌幅改用分红调整后收盘价**：v594 修完时区错标后用户反馈数字仍未对上，猜测参考的"正确值"是含分红再投资的口径——排查发现 `api/history.js` 一直只拉 Yahoo `indicators.quote[0].close`（裸收盘价），从没读取 `indicators.adjclose[0].adjclose`（分红/拆股调整后收盘价），任何"月涨跌幅"只要用裸收盘价算，一旦区间内跨过除息日就会系统性偏低，这正是大家平时看到的"VOO 月度涨跌幅"报的都是含分红口径、对不上的根本原因。修法：Yahoo 请求 URL 加 `events=div,split` 参数换取 adjclose 数据，响应新增 `adjResults` 字段（跟原 `results` 并列返回，不影响任何现有调用方）；客户端 VOO 基准计算（`fetchCurrentMonthBenchmark`/`computeFrozenMonth`）改为优先读 `adjResults.VOO`，缺失时优雅退回裸收盘价，不会因为某天 Yahoo 没给 adjclose 就直接失败。**明确不动的部分**：仍持仓中股票用于冻结自己那笔仓位盈亏的价格（`stockBatch.results`）继续用裸收盘价——那是真实成交价，分红调整后的价格是往回倒推算出来的历史构造值，拿来算某一天"实际值多少钱"是错的，只有算涨跌幅（比率）才该用调整后口径。顺带把 `fetchCurrentMonthBenchmark` 里的"今天"日期也从 UTC 改成美东时区，跟 v594 的服务端修复保持一致。Playwright 回归：mock 裸收盘价走平（0%）+ adjclose 有涨幅的场景，App 正确显示 adjclose 算出来的百分比而不是裸收盘价的 0%；adjResults 为空时正确回退到裸收盘价，不报错。 |
| v596 | **修复"资金利用率"与"仓位分布·已投"对不上 + 模拟仓分批平仓未合并统计的问题**：Analytics 页「资金利用率」此前误用 `realCostBasis`（全部历史已平仓交易的成本累加，只增不减，做过10笔30%仓位的交易累加起来就是300%）作分子，跟 Dashboard「仓位分布·已投」（当前持仓的快照）完全不是同一个东西，永远对不上——改为用当前持仓（`HOLDINGS`）的成本基础，两个数字现在语义一致、数值也对得上。另一个问题：`groupTrades()`（按 sym+entry+cost 合并同一笔交易的多次减仓记录，避免分批平仓被错算成好几笔独立交易）此前只有 Analytics 页（`renderAnalytics`）自己调用了，**月度回测/分析复盘模块（`renderMonthlyBacktest`，desk 和 sim 共用）完全没有分组**——现持仓的月度回测、模拟仓的月度回测、模拟仓的分析复盘，三处的胜率/收益率/最佳最差/评级/行业统计此前都会把同一笔交易的多次减仓错算成多笔独立交易。修法：在 `renderMonthlyBacktest` 顶部按 mode 分辨"代表已平仓的是 sourceArr 还是 otherArr"，对那个数组统一过一遍 `groupTrades()`，历史月份区块（`historicalMonthsHTML`/`computeFrozenMonth`）通过参数传递自动一并受益；签名检测（`monthlyEntitySignature`，判断要不要重建历史月份区块）特意保留用未分组的原始数组，确保"同一笔交易又减了一次仓"这类变化不会被合并掉、检测不到。Playwright 回归：仓位分布已投与资金利用率两个数字对齐；同一笔交易分3次减仓（+50/+30/−20，净值+60应判定为1笔盈利交易）在现持仓 Analytics（本来就对）、模拟仓分析复盘、现持仓月度回测、模拟仓月度回测四处全部正确合并为1笔、胜率100%，不再是错误的"2胜1负、66.7%胜率"。 |
| v597 | Analytics 页上半部分（复盘概览/收益与盈亏）的 `.sim-astat` 卡片风格对齐「出场质量分析」模块的 `.eq-summary-card`——描边填充卡改成纯色填充（`--bg-2`，去掉描边）+ teal 短刻度线标签，跟页面下半部分已经在用的视觉语言统一；元素/排版（5×2 网格、4 列网格、tile 内容）完全不变，只换皮肤。作用域限定在 `#analytics-content .sim-astat`——`.sim-astat` 是全站共用组件（Sim 页/月度回测/Options 页 Premium Ledger 等到处都在用），不能改全局样式，只有 Analytics 页这两张卡片受影响。Playwright 回归：Analytics 页卡片背景色变为 `--bg-2`+标签带刻度线；Sim 页 `.sim-astat` 背景色保持 `--bg-1` 不受影响。 |
| v598 | **月度回测当月也改为默认折叠 + 修复历史月份"平仓后数值不更新"的真正 bug**：当月内容现在也包进跟历史月份同款的 `<details class="simb-current-details simb-month">` 折叠卡（复用同一套摘要行样式——月份名/净盈亏 chip/笔数），默认收起；`<details>` 元素本身懒创建一次、此后复用，内容（`curEl`）依旧每次价格轮询都整块重建，摘要行单独用 `updateCurSummary()` 逐字段更新，两者都不会重置用户手动展开的 `open` 状态。**排查"点开折叠框数值会变"的用户提问时发现的真 bug**：历史月份收起时的预览数字是同步实时算的（无网络请求，仍持仓中的部分用当下的 `pnlDollar`），点开后异步拉取月末冻结价重算，这两个数字本来就不是同一套口径，会不一样——这部分是设计如此，不是 bug。但深挖"过去的月份数值到底会不会变"时发现：`_histMonthCache` 只按 `sectionSel:monthKey` 存结果，跟里面具体是哪些仓位、状态如何完全无关——如果某个历史月份里"仍持仓中"的仓位后来真的平仓了，正确逻辑应该是从"月末价冻结估算"切换成真实 `pnlFinal`，但缓存不知道内容变了，会一直把平仓前算出的旧结果传出去，即使折叠状态下的实时预览已经正确更新成了真实盈亏。修法：在 `monthlyEntitySignature` 检测到持仓构成变化、要重建历史月份列表时，顺带把该 `sectionSel` 名下所有 `_histMonthCache` 缓存清掉，下次展开自动重新计算，宁可多算几次也不能让用户看到过期数字。Playwright 回归：真实 30 秒价格 tick 后当月折叠卡保持用户手动展开的状态不丢；构造"仍持仓中→展开缓存冻结值→仓位真实平仓（不刷新页面）→重新展开"的完整场景，修复前显示过期的冻结估算值，修复后正确显示平仓后的真实盈亏。 |
| v599 | **历史月份改为真正的定格快照，永久不再重算**：v598 的"缓存失效重算"改了一个更根本的设计问题——讨论后确认历史月份卡片该回答的问题是"该月结束时，这批仓位看起来怎么样"，是一份不该被后续事件改写的历史记录，不是"持续追踪最新状态"的实时视图；某笔仓位后来才平仓的真实结果，应该去「分析复盘/综合回测」看（那边本来就用真实 `pnlFinal`，v596 修完 `groupTrades()` 之后统计是准的），不该反过来篡改已经翻篇的月份卡片。撤销 v598 那段"账户构成变化时清空该 section 缓存"的逻辑——`_histMonthCache` 一旦算出来就永久有效，即使因为账户其他变动导致 `<details>` 节点列表重建，已经缓存过的月份重新展开时仍然直接读旧缓存，不会因为账户后续发生的事重新计算出不一样的数字，也顺带比 v598 更简单（少了一段容易出错的失效逻辑）。Playwright 回归：构造同一个"7月 GOOG 仍持仓中→展开冻结为 $0→GOOG 真实平仓 +$8990（不刷新页面）→重新展开"场景，"7月"卡片正确保持在 $0 不再跳变；同时验证「分析复盘」正确把 GOOG 计入 1 笔真实盈利——确认数据没有丢失，只是各自归位到对应的模块。 |
| v600 | **修复折叠标题行不看缓存、每次重建都现算实时预览的根本问题**：v599 修完"展开后是否会变"之后，用户追问"为什么折叠和展开的数值还是会变"——排查发现 `historicalMonthsHTML()` 的折叠标题行数字（`.simb-month-chip`）无论如何都用当下的 `h.pnlDollar` 现算一遍"实时预览"，完全不管 `_histMonthCache` 里是否已经有这个月定格好的真实结果。`histEl` 会因为账户里**任何**变动（哪怕跟这个月完全无关的新开仓/平仓）而整个重建、生成全新的 `<details>` 节点，标题行因此每次重建都被冲刷回一个新的"实时猜测"，跟已经缓存的定格值对不上——这才是"折叠态和展开态数值不一致"真正的根源：不是展开时算错了，是折叠时的标题行压根没去问缓存。修法：`historicalMonthsHTML()` 新增 `sectionSel` 参数，为每个月份先查 `_histMonthCache[sectionSel:key]`，命中就直接用缓存里的 `bucket.monthPnl`/`combinedItems.length`（不再带"≈"，因为已经是确认过的定格值），只有从未展开过的月份才现算实时预览。Playwright 回归：GOOG 仍持仓中且实时浮盈远高于冻结值的场景下，第一次展开前折叠显示"≈+$8,990"（诚实标注为估算）；展开后正确定格为"+$0"；折叠后触发一次跟7月完全无关的账户变动（8月新开一笔 MSFT）导致 `histEl` 重建，折叠标题行正确保持显示缓存的"+$0"，不再被重建冲刷回"≈+$8,990"。 |
| v601 | **期权页新增：CC 持仓卡展示正股浮盈**：此前只有"CSP被指派后持有正股"这条路径（`_optDonePosCard` 的 assigned-live 分支）会计算并展示正股浮盈（`equityPnl=(spot-strike)*shares`），标的的正股本身完全不出现在卡片上——用户手动记录的直接卖 CC（不经 CSP 指派，本来就自己持有正股）的 `_optOpenPosCard` 只展示期权腿指标（权利金/最大盈利/安全垫/时间损耗），完全看不到正股这部分的盈亏。修法：`_optOpenPosCard` 新增"正股浮盈(估)"行，`(spot - pos.underlyingAtEntry) * 100 * pos.qty`——`underlyingAtEntry` 是开 CC 仓/滚仓时 `optSpot(sym)` 抓取的现价快照（早已存在，此前只用于 `_optAnn` 年化收益的资金基数和 CC-assigned 结算分支），在这个手动记录模型里是唯一能拿到的成本基础代理。**仅对 `!pos.linkedCspId` 的直接 CC 生效**——若该 CC 挂在某笔已指派 CSP 名下（`linkedCspId` 关联），正股已经在父级"正股"卡（`_optDonePosCard` assigned-live 分支）里用真实指派价 `pos.strike` 算过一次浮盈并展示，这里跳过以避免同一批股票出现两个基于不同成本价、数字对不上的浮盈估算。样式复用 `.opts-mark-row` 布局，新增 `.opts-stock-tag` 标签（悬浮提示成本价来源为估算非真实成本）。 |
| v602 | **修复 CC 被行权后正股盈亏在结算卡/轮组卡里被重复计算的 bug**：用户追问"行权后的CC，正股的实际亏盈需要计算进去吧"，排查发现代码其实早就试图算了，但算了两遍——`settleExpiredOptions()` 在 CC 被指派（行权）时，把 `stockGain=(strike−underlyingAtEntry)×100×qty` 直接烧进了 `pos.realized`（"capture both components now"）；而 `_optPnlBreakdown()` 的 CC-assigned 分支又把 `pos.realized` 当作纯期权盈亏（`incomeLabel:"期权盈亏"`），再单独算一次同样的 `stockGain` 叠加上去当作"正股增益"——结算卡（`_optDonePosCard`）和轮组卡（`_optWheelGroupCard`，用 `cc.realized` 直接相加）显示的总盈亏因此把正股这部分数字算了两次，被行权的 CC 报出的总额系统性偏离真实值（正股涨了就虚高、跌了就虚低，且轮组卡里第二次用的还是不同基准 `csp.strike` 而非 `underlyingAtEntry`，两次数字连基准都对不上）。修法：让 `settleExpiredOptions()` 里 CC 分支的 `pos.realized` 也改为纯期权腿盈亏（`(premium−intrinsic)×100×qty`，不含正股部分），与旁边 CSP 分支的 `pos.realized=premium×100×qty`（早已是纯期权，正股单独在 `assignedExitPrice` 结算时算）保持同一套模式——正股盈亏只在下游 `_optPnlBreakdown`/`_optWheelGroupCard` 里各自按各自场景对的成本基准算一次，不再有第二个源头。`_optFinalPnl` 头部注释同步更新为"CSP 和 CC 的指派都只结算期权腿"。 |
| v603 | **修复 CC 行权后权利金被 intrinsic 错误扣减、导致总盈亏系统性偏低的 bug**：v602 只解决了"正股盈亏算两遍"，用户继续追问"权利金的计算和CC行权后已经确定的亏盈都要展示出来"，深挖 `settleExpiredOptions()` 发现 CC 分支从一开始就有第二个独立 bug——`pos.realized=(premium−intrinsic)×100×qty`，用 ITM 内在价值去扣减权利金。但实物指派（assignment）从不会从期权腿倒扣现金：期权卖方永远 100% 保留权利金，ITM 的"损失"完全体现在正股按行权价（而非市价）易手这一件事上，且这部分已经由 `stockGain=(strike−underlyingAtEntry)` 完整承担——`intrinsic` 用的是"行权价 vs 结算日市价"的差，跟 `stockGain` 用的"行权价 vs 建仓日市价"的差是两个不同维度的量，硬拼在一起会把总盈亏系统性拉低整整一个 intrinsic 的量（实测案例：权利金$2+正股$100→$105行权价的真实总收益应为$7/股，旧代码算出$2/股，只因为多减了一次$5的intrinsic）。修法：CC 分支的 `pos.realized` 改为 `premium×100×qty`（不扣intrinsic），与旁边 CSP 分支彻底对称一致；`_optPnlBreakdown` 的 CC-assigned 分支 `incomeLabel` 从"期权盈亏"更名为"期权收入"、`costLabel` 从"正股增益"更名为"正股盈亏"，与 CSP-assigned-已出仓分支的措辞完全对齐（现在两条分支在数学上和文案上都是同一套逻辑的镜像）。此修复同时连带修好了 `_optWheelGroupCard`（轮组卡）和 `_optAnn`（年化收益）里依赖 `cc.realized`/`_optFinalPnl` 的下游计算——它们此前都被同一个 intrinsic 误差污染。 |
| v604 | **CSP指派→卖CC→CC被行权 整条轮组链路的计算修正（正股盈亏单一归属 + 汇总纳入正股腿）**：用户报"整个链条计算不太对"。实测确认两个问题：①**同一批股票的盈亏被两张卡各算一次**——完整轮组里，父CSP卡按 `(assignedExitPrice−strike)` 算正股盈亏（CC被行权时 `settleExpiredOptions` 已把 CC 的行权价写进父级 `assignedExitPrice`，所以这一项已覆盖整个来回），而子CC卡又按 `(strike−underlyingAtEntry)` 再算一次同一批股票，基准还不一样。实测案例（CSP $100P 权利金$2 → 指派 → CC $105C 权利金$1.5，开CC时现价$102 → 被行权）：真实总额应为 200+150+500=**$850**，"合看"轮组卡正确显示 $850，但展开"分看"时两张子卡是 $700+$450=**$1150**，两个视图对不上。②**已结算的正股腿完全没进任何汇总**——`_optFinalPnl` 只返回纯期权腿（v602/v603 的正确设计），但汇总卡、月度明细、按标的分组全都直接用它，导致轮组里那 $500 正股收益在页面所有聚合数字里凭空消失，只有单张卡片上看得到。修法：新增 `_optOwnsStockLeg(pos)`/`_optStockPnl(pos)` 两个函数明确**正股腿单一归属规则**——CSP已出仓→归CSP（`assignedExitPrice−strike`，覆盖整个来回）；CC被行权且**无**在管父CSP（用户自己本来就持股的独立CC）→归CC（`strike−underlyingAtEntry`）；CC被行权但父CSP正在承担正股腿→归0（父级已算）；父CSP被删或未记出仓时**不让渡**，避免正股盈亏静默丢失。`_optPnlBreakdown` 两个 assigned 分支合并为一支、统一走该规则（归属方展示"正股盈亏"列，非归属方只展示"期权收入"）；`_optWheelGroupCard` 的 `stockPnl` 改用 `_optStockPnl(csp)+_optStockPnl(cc)`，使"合看"总额恒等于"分看"两张子卡之和（不再是两套各自硬编码的算法）；新增 `_optTotalPnl(pos)=期权腿+自己归属的正股腿`，`_optAnn`（年化）、月度明细、按标的分组均改用它；汇总卡新增"Settled Stock P&L · 已结算正股盈亏"分色行，首格指标由"Realized Option P&L · 已实现期权收益"改为"Realized P&L · 已实现总盈亏"并在 sub 拆出"期权 +$X · 正股 +$Y"（权利金总账的三格算式仍是纯权利金口径，不掺正股）。Playwright 回归：上述案例修复后"合看"$850 = "分看"$700+$150 = 汇总"期权+$350·正股+$500"=$850 三处完全一致；独立CC（无 `linkedCspId`）被行权仍正确保留自己的正股腿（+$300权利金+$500正股=+$800）；CSP指派后仍持股的实时卡不受影响；汇总的"已结算正股盈亏"正确只含已易手的股票、不含仍持有的浮盈。 |
| v605 | **旧版脏 `realized` 自动修复 + 核对脚本**（用户报"模拟仓已结算权利金 4680，但应该是 4528"）：v602/v603 修的是 `settleExpiredOptions()` 里**结算那一刻**的公式，但 `pos.realized` 是**写死存进 localStorage/Redis 的字段**——所有在修复之前就已经结算过的仓位，仍然带着旧公式算出的脏值（CC 指派旧公式 `=(premium−intrinsic)×100×qty + stockGain`，既多减了 intrinsic 又混进了正股腿），前端再怎么修都不会自己变回来，会长期污染「已结算权利金盈亏」及其所有下游聚合。关键观察：`realized` 的**四个写入分支全部只依赖 `premium`/`qty`/`closePremium`**，没有任何用户手输、不可重算的信息——它本质是个**缓存的派生值**，因此可以安全地无条件重算。修法：`_optMigrate()` 末尾新增自愈逻辑，对所有 `expired`/`closed`/`assigned` 仓位按当前规则重算 `realized`（到期作废与两种指派都保留 100% 权利金；买回平仓扣 `closePremium`），与存储值差 >0.005 才写回并 `saveToStorage()`——幂等，修一次之后每次渲染都是空跑。另新增 `tools/reconcile-options.js` 只读核对脚本（不随 Vercel 部署，放在 `project/` 外）：控制台粘贴即可 `console.table` 逐笔列出实盘/模拟仓每笔已结算期权的「存储值 vs 按当前规则应为 vs 差额」，直接点名是哪几笔对不上，并单独汇报已结算正股盈亏（v604 起已从权利金口径中分离）。Playwright 回归：构造一笔旧公式脏值仓位（存储 $304、应为 $152）注入后，核对脚本准确定位该笔并报出 $152 差额，打开期权页后存储值与页面「已结算权利金盈亏」双双自动修正。 |
| v606 | **期权页汇总卡主数字从「权利金净现金流」改为「综合已实现收益」**：v604 虽然已经把正股腿并进了统计，但卡片上最大、最显眼的英雄数字仍是 `netCashFlow`（纯权利金现金流，不含正股），三格算式也是"卖出总收取 − 买回总支出 = 净现金流"——用户一眼看到的仍然只是权利金那条腿。改为：卡片标题「权利金总账 Premium Ledger」→「收益总览 P&L Overview」；英雄数字改为 `realizedTotal`（TOTAL REALIZED P&L · 综合已实现收益）；主算式改为体现真实构成的 **01 期权权利金收益 + 02 正股结算收益 = 03 综合已实现**（正股为 0 时该格显示"—"并注明"暂无已易手的正股"）；原权利金现金流算式降为次级区块，加 `.opts-ledger-subhead` 小标题「权利金现金流 · Premium Cash Flow」并注明"含仍在持仓中的合约，与上方已实现口径不同"（它回答的是"实际到账多少现金"，与"已实现"口径确实不同，仍有保留价值）。因主算式已展示两条腿，删除与之重复的 `Settled Premium P&L`/`Settled Stock P&L` 两个圆点分色行（`Open Premium P&L` 保留）。6格网格首格由重复英雄数字的"Realized P&L · 已实现总盈亏"改为新增信息量的 **"Total P&L · 综合总收益"= 已实现 + 浮动**（sub 拆出两项），与第二格 Open P&L 形成"总—浮动"的递进。Playwright 回归：完整轮组（CSP权利金$200 + CC权利金$150 + 正股$500）+ 一笔带 mark 的持仓中CC（浮盈$80）场景下，英雄数字 +$850、主算式 $350+$500=$850、次级现金流 $550、综合总收益 +$930（=850+80）全部正确；桌面 1400px 与手机 390px 均无横向溢出，手机端两个算式正常纵向堆叠。 |
| v607 | **去掉"腿"这个术语 + 收益总览卡排版重做**：①**文案**——UI 里所有"两条腿/期权腿/正股腿"的说法（期权交易黑话，非交易者读不懂）统一改为"**两项来源**"「期权权利金收益」「正股结算收益」；顺带把 v606 那句偏口语的"这笔生意到目前真正落袋的钱"删掉，"未扣费用"改为更准确的"未扣手续费"，"含买回支出"改为"卖出收取扣掉买回支出"；两处仍在用"腿"的中文代码注释也一并对齐（`_optOwnsStockLeg`/`_optStockPnl` 的英文注释保留 stock leg 说法，那是给开发者看的标准术语）。②**排版**——v606 把两个结构完全相同的三格算式（`.opts-ledger-formula`）上下堆着，视觉重复且手机端要竖排成 6 格 + 4 个运算符，卡片被拉得极长；且第三格"综合已实现"与右上角英雄数字是同一个数，纯属重复。改为：主区块 `.opts-comp`「收益构成 · Composition」只放**两个来源卡片**（`.opts-comp-cell`，`--bg-2` 填充圆角，带色点+大数字+说明），合计值不再重复一遍（右上角英雄数字就是），下方新增**占比条** `.opts-comp-bar` + 图例（期权 41% · 正股 59%）直观展示收益来自哪一侧；权利金现金流从整块三格算式压缩为**单行** `.opts-cf-line`（pill标签 + 卖出总收取 − 买回总支出 = 净现金流 + 右侧灰色说明）。**占比条只在两项来源同为正时才画**——一盈一亏时占比无意义（谁占120%？），此时显示"两项来源一盈一亏，不适合按占比展示"；只有权利金无正股时显示"暂不足以计算占比"。删除随之失效的 `.opts-ledger-formula/-fcell/-fop/-fl/-fv/-fs/-subhead` 全部 CSS（含手机端两条规则）。Playwright 回归：三种场景（双正/一盈一亏/仅权利金）数值与占比条显隐均正确（41.2%/58.8% 分段宽度精确），桌面手机均无横向溢出，手机端卡片高度从 v606 的两组竖排算式显著缩短。 |
| v608 | **Analytics 盈亏日历顶部数字改为「当月至今浮盈亏」（现持仓，实时）**：此前顶部 `mPortfolio` 是把当月每天的 `histPnlLog`/`dailyPnlLog`（整个组合当天涨跌，含当时还持有、现已平仓的仓位）逐日累加，缺日志时直接显示"暂无数据"。改为新增 `monthToDateFloat(year, month)`：只看**现持仓**，算「当月开始 → 最新价」这一段区间的浮盈亏——本月之前就持有的，基准取 `histCache` 里**上月最后一个交易日的收盘价**（只统计本月产生的那段，不把之前几个月的浮盈混进来）；本月内新开的，基准取入场价 `h.cost`（区间天然就是"入场到现在"）。直接用 `h.last` 计算，而 `fetchPrices()` 每次轮询后在 analytics 页会 `renderAnalytics()`，所以是真正跟着价格动的实时值。副标签注明"当月至今浮盈亏 · 现持仓 N 只"（有 symbol 拿不到月初价时追加"M 只缺月初价"，不静默漏算）。**仅当月生效**——历史月份没有"现持仓的当月区间"这回事，仍走原来的每日累计口径并标注"当月每日组合涨跌累计"，W/L chip 不变。注意两者口径不同且不再相等（顶部只含现持仓的区间累计，格子仍是整个组合的单日涨跌），故各自加了说明文字避免混淆。Playwright 回归：持有至今的 AAA（6月入场 $70，7/31 收 $100，现价 $110，100股）+ 本月新开的 BBB（8/5 入场 $50，现价 $54，200股）场景下正确得 +$1,800——AAA 八月前的 +$3,000 浮盈被正确排除；把 AAA 价格改到 $115 后重渲染立即变成 +$2,300（验证实时性）；切到上一月正确回落为旧口径 +$3,000 并显示对应标签。 |
| v609 | **盈亏日历新增「周几分布 · By Weekday」**：日历卡片底部新增 `weekdayStatsHTML()`，把 `dailyPnlLog`+`histPnlLog`（与日历格子同源，histPnlLog 优先）按星期几分桶，展示周一到周五各自的**日均组合盈亏**（主数字，配相对强度条）、**胜率**、**样本天数 N**、**累计盈亏**。用**全部历史**而非当前显示的月份，以最大化样本量。**刻意的诚实设计**：N 直接摆在明面上而不是只给漂亮胜率；最小档 <20 天时脚注明确写"样本偏少，各档差异大多是随机波动，不足以当作规律——单日组合盈亏主要由当时持有什么决定，不是由星期几决定"，样本充足时也保留"仅为历史描述统计"的措辞。**关于期权到期日的参考价值：基本没有**——①样本量不够（一年交易也就每档约50天，胜率标准误约7pp，10pp 以内的差异全在噪声里，且5个星期几=5次假设检验，纯随机下约23%概率冒出一个"显著"结果）；②混杂严重，单日组合盈亏由持仓决定而非星期几，一只大牛股会把它恰好覆盖的星期几全部抬高；③学术上的"周一效应"在现代数据中已大幅衰减、普遍被视为数据挖掘产物；④真正决定到期日选择的是 DTE/theta 衰减曲线、月度期权(第三个周五)的流动性优势、窗口内的财报与 FOMC/CPI 事件风险——这些跟星期几无关。真要做期权到期日分析，应该用期权模块里**已经存在的 `entryDTE` 字段**按 DTE 分桶看自己的年化收益（"我的30-45DTE比7DTE年化更好吗"），那才是可执行的。手机端 5 列改 2 列。Playwright 回归：构造刻意植入"周一负/周三正"的14周合成日志，模块正确识别出周一 −$130/胜率8% 与周三 +$222/胜率100%，小样本警告在 N=14 时正确触发；桌面 1400px 与手机 390px 均无横向溢出。 |
| v610 | **周几分布标注统计范围**：用户问"现在的周几是所有的记录还是当月的"——这个模块统计的是**全部历史且不随上方 ‹ › 月份切换**，但它挂在一张按月切换的日历卡片里，标题没写范围，很容易被读成"当月"。标题行改为两段式：主标题旁加 `.cal-dow-scope` pill 明确写「全部历史 · 共 N 个交易日 · 起始日 → 结束日 · 不随上方月份切换」（起止日期从分桶时顺带收集的 `firstDate`/`lastDate` 得出），原说明文字下移为独立的 `.cal-dow-hd2` 一行。 |
| v611 | **盈亏日历卡片字号与间距整体放大**（用户反馈"字有点密而且偏小"）：周几分布模块此前把 8.5/9/9.5px 的文字挤在 1–5px 的间距里，是全站最密的一块。桌面端主数字 16→22px、周几标签 11→13.5px、胜率行 9.5→12px、累计行 9→11px、说明与脚注 9.5→11px，卡片内边距 9/11→14/15px、各元素间距普遍翻倍，网格间隙 8→10px；范围 pill 9→10px。日历格子本身同步放大：格高 72→80px、内边距加大、日期 11→12px、盈亏 11→12.5px、表头 9→10.5px、进出场 chip 8→9.5px。**手机端不再沿用旧的小字号**——此前 `.cal-dow-v` 被压到 14px、`.cal-pnl` 8.5px（几乎不可读），现改为周几主数字 19px、胜率 11px，日历格子因 7 列挤在 ~360px 内确实受限但也从 8.5/9px 提到 9.5/10px。桌面 1400px 与手机 390px 均无横向溢出。 |
| v612 | **周几分布卡片字体对齐全站规范 + 三个指标改为自解释**：①**字体**——此前把「胜率」「累计」这些中文标签也塞进了 `var(--f-mono)`，且主数字用 22px/800、没有 `letter-spacing`，与其他模块卡片（`.sim-astat`/`.opts-stat`/`.eq-summary`）的规范不一致。现统一为该规范：标签用 sans（10px、大写、`letter-spacing:.06em`、`--fg-2`），数字用 mono（主数字 18px/700/`-.02em`），sub 行 10px sans——`.cal-dow-h/-v/-s/-s2` 重构为 `.cal-dow-label/-value/-sub/-rows`。②**修一个会让人算不明白的口径问题**：`天数` 统计的是该星期几**全部**有记录的天数（含盈亏正好为 0 的平局日），而 `胜率` 的分母是 `胜+负`、**把平局排除了**——两个数字并排显示却不同分母，用户拿 14 天去反推 8% 必然对不上。现每格改为三行自解释结构「胜率 8% · 1胜 12负 1平 / 样本 14 天 / 累计 −$1,820」（平局数仅在存在时显示），每行带 `title` 说明，并在模块底部新增 `.cal-dow-legend` 四行图例逐个定义样本/累计/日均/胜率，其中"平局不计入分母"用 `--warn` 色标出。手机端 `.cal-dow-rd`（N胜N负明细）改为独占一行避免挤压。 |
| v613 | **移除 GEX/做市商Gamma 模块 + 期权持仓条改为价格轴 + 全站页尾标记**：①**GEX 整体删除**——`desk.js` 删 `gexState`/`gxRulesHTML`/`mkGexCardHTML` 三个函数（约156行）及 `renderMarket` 里的卡片行；`combineAxes`/`buildAxes` 去掉 `gex` 参数与拼在 `state` 后的 `gexTag` 后缀；`fetchMarketData` 不再请求 `?gex=1`、`_lastMktCtx` 去掉 `gex` 字段、AI简报不再传 `gex` param；`index.html` 删 `.mkt-gex-*`/`.gx-*` 全部 CSS（桌面56行+手机17行，含仅供 GEX 使用的 `.mkt-row-full`）；`api/feargreed.js` 从 268 行缩回 24 行的纯 F&G 代理（删除 CBOE 期权链拉取、gamma 计算、Redis `gex_v5`/`gex_hist_v1` 缓存与快照历史）；`api/market-summary.js` 删 GEX prompt 段落。②**期权持仓卡进度条：时间损耗 → 价格轴**——原 `.opts-prog-wrap` 展示 `elapsed/totalDays`（天数已由头部 DTE 徽章表达，重复），改为 `.opts-px-*` 发散式价格轴：**中心=入场时现价 `underlyingAtEntry`**，填充延伸至**现价**（上涨绿/下跌红），**行权价**以 `--warn` 竖线标在同一轴上，标尺 `cap = max(10%, |涨跌|×1.25, |行权价距|×1.15)` 保证两者都在轴内；下方标签行「入场 $X · ±Y% · 现价 $Z」。旧仓位无 `underlyingAtEntry` 时降级为"入场时现价未记录"文案，不画轴。③**页尾标记**——6 个页面容器（desk/sim/market/analytics/inspirations/options）末尾统一插入 `.page-end`（左右渐隐横线 + 「已到底部 · END OF PAGE」大写字），手机端 `padding-bottom: calc(96px + safe-area)` 避开固定底部 tab bar。Playwright 回归：Market 页无 Gamma 文案且无 JS 报错；价格轴三种场景（+8%/−6%/无入场价）填充与行权价刻度位置均与手算一致；6 个页面 × 桌面手机两档均正确渲染页尾标记且无横向溢出。 |
| v614 | **页尾去文案 + 期权进度条改按权利金 + 主页总结重排（仓位分布带金额）**：①**页尾**——`.page-end` 去掉「已到底部 · END OF PAGE」文字，只留一条左右渐隐的横线（`.page-end-txt` 及其手机端规则一并删除）。②**期权持仓进度条：价格轴 → 权利金捕获**（v613 的价格轴是对上一轮需求的误读，本轮澄清后替换）——`.opts-pb-*` 展示 `(卖出权利金 − 当前买回价) / 卖出权利金`，即"现在平仓能留下权利金的百分之几"：正值绿条 + 「已赚 $X / $Y」，负值（买回价高于卖出价）红条 + 「浮亏中」，`manualMark` 未记录时空条 + 「未记录现价」（这个模型里期权现价无法从标的推导，硬估会是假数据）。③**主页持仓总结 5 张卡 → 4 张**——「当前持仓数」只有一个数字却占满一格、第二行留大片空白，并入「总浮盈亏」的 sub 变成 `3 持仓 · 2W · 1L`，空出的位置让仓位分布卡整行铺开。④**仓位分布卡加金额**（本轮明确需求）——改用真实投入资金 `cost×qty` 计算（此前用用户手填的 `size` 占仓比，一旦并排显示金额，两者的偏差就会变成肉眼可见的矛盾）；每行展示 `板块 [笔数] ─进度条─ $金额 占比%`，新增现金行独立灰色样式、`未分类` 取代原先含义不清的 `其他`；**进度条基准从"最大板块"改为"总资产"**——原来 50% 的板块会画成满格，看起来比实际仓位重得多。⑤顺带修一个显示 bug：NAV 卡 sub 里 `fmt.signed()` 已自带正负号，外面又拼了一个 `+`，实际渲染成 `++$200 已`。⑥手机端 overview 从 2 列改 1 列——4 张卡时 DAY P&L 会孤零零占半格、旁边空一半。 |
| v615 | **主页持仓总结 4 张卡 → 6 张（新增总风险敞口 + 最佳/最差持仓）**：v614 把「持仓数」并掉后只剩 3 张常规卡 + 仓位分布(宽)，本轮加回 2 张、同时保持仓位分布"整行铺开"不变。**新卡①总风险敞口**——`Σ(cost−stop)×qty`，即所有止损同时触发时的最大损失金额 + 占NAV百分比，衡量"止损纪律"而非盈亏，与已有卡片完全不重复；`h.risk1R` 早已算好，纯聚合零新增字段；没有设止损或止损≥成本价的持仓单独计数为"N笔无止损"而非静默按0算。**新卡②最佳/最差持仓**——当前持仓里%浮盈最高与最低的各一行，点击直接跳转该持仓抽屉（复用现有 `openDrawer()`），比板块分布更直接回答"我现在最该看哪只"。**布局**：NAV 卡改为跨2列的"hero"（`#nav-card{grid-column:span 2}`），与新增的风险敞口卡凑满第一行3列；OPEN P&L/DAY P&L/最佳最差凑满第二行3列；仓位分布独占第三行整行——3列×2行恰好6个单元格零空缺，1025px+ 和 769-1024px 两个断点都需要同样的 `#nav-card`/`.ov-alloc` 覆写（此前 769-1024 断点漏掉了，改动时一并补上）；手机端单列堆叠时用同选择器把 NAV 的 `span 2` 显式重置为 `1/-1`，因为 ID 选择器优先级高于 `.overview > *` 通配符，不重置会在只有1列的网格里尝试跨2列生出一个幽灵列。Playwright 回归：4笔持仓(3有止损1无)算出总风险敞口−$2,220/3.7% of NAV/"1笔无止损"提示正确；构造中最优+20%最劣−10%的持仓，最佳/最差卡正确排序且点击后抽屉打开对应symbol；空仓状态两张新卡均优雅降级为"—"不报错；桌面/平板(900px)/手机三档 `main` 容器均无横向溢出（此前怀疑的900px溢出经排查是预置的off-canvas `#drawer`元素、与本次改动无关，在改动前的干净`main`分支上同样存在）。顺带修复 CLAUDE.md 版本历史表 v610–v614 此前因编辑顺序问题被重复追加两次的记录。 |
| v754 | **分析复盘结论改为「正确 / 错误 / 存疑」判定**（回答用户的"已平仓在亏、盈亏因子 0.89，为什么每笔期望还是 +1.9%"）：这不是 bug，是两套口径——**每笔期望**是各笔<收益率>的简单平均（每笔等权，回答"选股平均质量如何"），**已实现盈亏/盈亏因子**是<美元>金额（按仓位大小加权，回答"账户实际赚没赚"）；亏的那几笔下注更大时，两者符号就会相反。旧版把这两个数各自摆着、谁也不解释谁，读起来就像哪个算错了。现在 `verdict` 同时看 `moneyOk`(monthPnl>0) 与 `pickOk`(avgPct>0)：**两者一致为正 → 「正确」**（余量 <10pp 时降为「正确 · 脆弱」warn 色）；**一致为负 → 「错误」**，并按盈亏比 <1 与否指出先改止损纪律还是先改选股；**符号相反 → 「存疑」**，直接把病因说出来（"亏的那几笔下注更大。问题在仓位管理，不在选股。"，反向则是"靠少数重仓大赢家撑着"）。结论行右端新增 `.rvw-tag` 描边徽章（currentColor 描边 + 12% 填充，与 v507 状态徽章同质感，`margin-left:auto` 靠右），下方新增 `.rvw-scope` 一行明确"只统计**已平仓**交易，不含持仓中的浮动盈亏"——该模块确实只读 `SIM_CLOSED`（mode `"closed"`），此前没有任何地方写明。Playwright 回归（`verdict.js` 21 项）：三个分支各一组手算 fixture，其中"存疑"组刻意复刻用户处境（每笔期望 +5.5%、已实现 −$640、PF 0.47），断言徽章文案/颜色类/诊断点名"仓位管理"而非"选股"，桌面 1400px 与手机 390px 均无横向溢出。 |
| v755 | **出场质量分析：出场后走势的结论标签改为「正确 / 错误 / 持平」**（v753 那个标签原本写的是"走早了 · 20日后仍高 X%"，用户要求跟 v754 的复盘结论统一成对错判定）：判定的是**这个出场时点对不对**，不是这笔交易赚没赚——出场后第 N 个交易日收盘比出场均价**高 ≥3% → 「错误」**（走早了，趋势还在继续）+「N日后又涨 X%」；**低 ≥3% → 「正确」**（躲开了回落）+「N日后跌 X%」；**±3% 以内 → 「持平」**+「N日内 ±3% 以内」，这个幅度分不出对错、不硬下结论。锚点仍取**已知的最长期限**（5/10/20 里已走满的最后一档），它最能说明趋势有没有延续。徽章内部改为「加粗判定词 + 竖线分隔 + 数据」两段式（`.eq-after-verdict b` 带 `border-right`），先读结论再读依据；整个徽章加 `title` 说明该判定的完整依据与 ±3% 阈值的由来（`cursor:help`）。颜色沿用原有 `miss`/`good`/`flat` 三档。Playwright 回归（`eqafter.js` 14 项）：出场后 +8%/−8%/+0.4% 三组合成价格序列分别正确判为 错误/正确/持平 且各带对应数值；未走满期限时整行不显示的既有行为不受影响；桌面与手机端均无横向溢出。 |
| v756 | **出场后走势的判定标签在手机端收成小标签**：v755 的标签在 768px 以下走的还是 v753 留下的 `flex-basis:100%`+`text-align:center`——独占一整行、并且把「20日后又涨 8.0%」这个数字又重复了一遍，而同一行上方三个期限 cell （`5日/10日/20日`）本来就已经带着这个数字了。改为：判定词外的数字包进 `<i class="eq-av-detail">`，手机端 `display:none`，只留「错误 / 正确 / 持平」三个字的纯色描边小标签（9px、`padding:1px 6px`、去掉 `<b>` 的右侧竖线分隔，因为已经没有第二段内容要分隔），`margin-left:0` 让它跟在三个期限后面同一行，不再换行。完整依据仍在 `title` 里，桌面端不变。Playwright 回归（`eqafter.js` 18 项，新增 4 项手机端断言）：390px 下标签实测宽 33px / 行宽 338px（不到 10%）、与三个期限 cell 同一行、可见文字只剩「错误」、数字部分确认 `display:none`。 |
| v757 | **「出场后」这一行改为左对齐连排，右侧空白让给真正的新信息**：先量了一下才动手——`.eq-after-verdict` 一直带着 `margin-left:auto`，桌面 1400px 下三个百分比 cell 只排到 526px，徽章却被顶到 1223px，中间 **~700px 全是空白**，眼睛要横跨过去才读到结论；手机端 v756 收成纯判定词后右边也还空着。三处改动：①**去掉 `margin-left:auto`**，徽章紧跟第三个 cell（实测 526→534，8px 间距），放不下时 `flex-wrap` 自然换行。②**徽章里不再重复数字**——v755 写的是「错误 │ 20日后又涨 8.0%」，可「20日」和「+8.0%」上面格子里就有；改为只放**为什么**：「错误 │ 走早了」「正确 │ 躲开回落」「持平 │ 没走出方向」，手机端因此从 117px（会换行）缩到 87px，完整文字同一行放得下，v756 的 `.eq-av-detail{display:none}` 随之撤销。③**新增 `.eq-after-cmp`**「出场均价 $100.00 → 第20日 $108.00」接在徽章后面——绝对价格此前只在 cell 的 `title` 里，而三个百分比全是相对值、看不到实际价位，是纯增量信息，正好填掉那段空白（桌面排到 824px，行尾空白 700→544px）；手机端 `display:none`（放不下，仍在 tooltip 里）。Playwright 回归（`eqafter.js` 21 项，新增 3 项桌面断言）：绝对价格与手算一致、与徽章间距 8px、行尾空白收窄；手机端 390px 下徽章 87px 且与三个期限同一行不换行。 |
| v758 | **判定徽章＝判定词 + 对应数值，桌面与手机同一套文案**：v757 把徽章里的数字换成了解释词（走早了/躲开回落/没走出方向）以免跟左边的 cell 重复，但用户要的是结论旁边直接带着依据数字、且两端文案一致。改为 `错误 │ 20日 +8.0%`、`正确 │ 20日 −8.0%`、`持平 │ 20日 +0.4%`——数值取**锚点那一档**（5/10/20 里已走满的最后一档）的涨跌幅，`var(--f-mono)` 与 cell 同字体；与左边对应 cell 重复是**有意的**：不用回头对是哪一档。解释词退到 `title` 里（"走早了，趋势还在继续"等）。手机端不再做任何文案裁剪（v756 的 `.eq-av-detail{display:none}` 已在 v757 撤销，本版无按视口分支的文案）。实测宽度：手机 94px（253→347，行宽 364，同一行不换行）、桌面 102px，右侧 `.eq-after-cmp` 绝对价格对比不变。Playwright 回归（`eqafter.js` 21 项）：三组序列的徽章分别断言 `20日 +8.0%` / `20日 −8.0%` / `20日 +0.4%`，手机端断言整串文案（判定词+数值）与桌面一致。 |
| v759 | **「出场后」这一行删除全部悬停文案与问号光标**：三个 cell 的 `title`（绝对收盘价+出场均价）、判定徽章的 `title`（走早了/躲开回落/分不出对错的完整解释）、以及 `.eq-after-cell`/`.eq-after-verdict` 上的 `cursor:help` 全部移除，`v.tip` 字段一并从 `eqAfterExitHTML` 删掉。理由：手机端根本悬停不了，桌面端把一半文案藏在悬停里等于维护两套信息——页面上写什么就是什么。**信息没丢**：绝对价格已由 v757 的 `.eq-after-cmp`（出场均价 $X → 第N日 $Y）在桌面端明写；判定依据的涨跌幅已由 v758 写进徽章本身（错误│20日 +8.0%）。**唯一的取舍**：手机端 `.eq-after-cmp` 仍隐藏（187px 放不下），所以手机端现在看不到绝对价位，只有相对涨跌幅——此前那部分是靠 cell 的 tooltip 兜的，但手机上本来也点不出来。Playwright 回归（`eqafter.js` 22 项）：新增两条断言遍历该行所有节点，确认 `title` 属性 0 个、`cursor:help` 0 个。 |
| v760 | **Market 页新增「周期检查清单」（`#cycle-card`）+ 宽度背离自动项**：把 AI 资本开支周期的结构性判据做成一张季度级人工清单，**刻意不接入三轴模型、不产生交易信号**——三轴是日频自动、用来定仓位的，这些是季度级、需要人工判断的，混在一起低频信号会被日频噪声淹没。**10 条判据分三档**：T1 决定性（capex 指引下调 / 折旧年限被拉长 / 半导体订单掉头）、T2 同步（信用利差 / 债务融资占比 / 循环交易表外融资 / **宽度背离（自动）** / 利好失效）、T3 早但噪声大（IPO 窗口 / 新估值指标）。**交互设计针对"不懂怎么填"**：每条卡片自带「这条在测什么 / 去哪看 / 怎么判」三行，把专业判断降维成一个是非题；绝大多数项是**三态按钮**（未出现/观察中/已触发）而非输入框，唯一需要数字的「债务融资占比」给数字框 + 阈值印在旁边、系统自动判色（<25 绿 / 25–40 黄 / >40 红），用户不需要记阈值。**阶段判定用加权分而非计数**：lit 记该档权重（T1=3/T2=2/T3=1）、watch 记半分、**unset 不计分**——"没核实"和"核实了没发生"必须区分，否则空白清单会伪装成安全；`T1 任一 lit → 第6阶段` 是硬规则覆盖分数，否则 ≥6→第5 / ≥3→第4 / ≥1→第3。判定规则整段印在卡片上，不做黑箱。**首次打开预填 2026-09-17 联网核实到的基线**（capex 仍在上修 $6,970亿；信用利差 2–4年 30→40bp、20年+ 118bp、HY项目债+208bp；BIS 确认 SPV 表外结构；SpaceX $135定价→峰值$225.64→7月低点$110.85；债务融资占比 33%），未核实的项一律留 unset。每条独立带更新日期与自己的复核周期（T1/债务 90天、利差 30天、事件项不过期），过期显示「已 N 天未复核」。`CYCLE_CHECK.log` 每次改动留痕（上限 200 条），卡片底部折叠展示——趋势比快照有意义。**宽度背离零新增 API**：`fetchMarketData` 已有的 660 天 history 请求里加上 `RSP,QQQE,QQQ`，`cycRatioChg()` 算 **RSP/VOO** 与 QQQE/QQQ 的 60 交易日比值变化（用 VOO 不用 SPY——全站基准 v7.9 起已统一为 VOO，引入 SPY 等于第二套基准；两者跟踪同一指数，仅费率差 ~0.06pp/年，对检测背离可忽略），任一腿 ≤−3% 记 lit、≤−1% 记 watch，数据不足显示「数据不足」且不计分。新增 localStorage `trendo_v4_cycle_check` + 云同步四处。Playwright 回归（`cycle.js` 31 项）：比值 −5%/−2% 与手算一致、基线预填正确、得分 8→第5阶段、点亮 T1 后跳第6阶段且留痕、填 45% 自动判红、备注落盘、等权跑赢时不误报、缺数据优雅降级、桌面手机均无横向溢出。 |
| v761 | **周期检查清单打分重做 + 证据完整度三档门控**（用户问"打分是不是太苛刻"，穷举 59,049 种组合实测后发现**恰恰相反：太松，松到没有区分度**）。**先承认方法论错误**：v760 的阈值是倒推的——先有了「第5阶段」的判断，再挑能让基线落进第5阶段的分数线。**实测出的三个缺陷**：①`T1 任一 lit → 第6阶段` 把三条性质不同的判据一视同仁——**折旧年限被拉长是金融化(第4阶段)的会计手法**，现实中超大厂早已把服务器折旧从 3 年拉到 6 年、此后周期又跑了数年，v760 却会据此直接判「周期已结束」；②watch 半权太重——十条全「观察中」=10.5 分=第5阶段，但「处处有苗头」≠「正在派发」；③**分数没有分母**——8 分永远显示第5阶段，不管基于 6 条还是 10 条证据。合计后果：**70.4% 的可能状态判第6阶段、95.8% 落在第5–6**。**v761 修法**：`depreciation` 从 T1 降到 T2；terminal override 只留 `capex_guide`（真正的终点），`semi_orders` 改为 `lead`（至少第5阶段的下限）；watch 权重 1/2→1/3；**比例 = 已触发权重 ÷ 已核实项满分**（未填既不进分子也不进分母），阈值定在比例上（≥60%第5 / ≥35%第4 / ≥15%第3）。实测新分布：第3 18.7% · 第4 23.9% · 第5 23.2% · 第6 33.3%（第6 那 33.3% 恰是「capex_guide 亮」占全组合的 1/3，按设计就该如此）。**证据完整度三档门控（用户指定）**：≥70% High confidence 允许阶段升降；60–69% Provisional **显示评分但保留上次确认的阶段**并标「证据不足，待确认」；<60% Low confidence 评分仅供参考、不切换阶段。这要求**阶段变成有状态的**——新增 `CYCLE_CHECK.confirmedPhase`/`confirmedAt`（四处存储同步），只在高可信（或 terminal 触发）时写入，`cycleConfirm()` 在每次渲染前尝试确认并把阶段变更写进 `log`。**terminal 凌驾于门控之上**（本版明确的设计判断）：capex 指引下调是直接观测到的事实，不该因为「别的项没填」被压住不报。被门控压住时新增 `.cyc-raw` 一行如实摆出「本次读数」并说明为何没跳档——不采信，但不隐瞒。卡片新增 `.cyc-conf` 完整度区块（进度条+档位徽章+门控说明），得分改显示「比例% + N/M 分」。**对当前基线的影响（重要）**：v760 报「第5阶段·派发」，v761 报「暂不判定」——完整度恰好 60%（12/20）落在 Provisional 且从未高可信确认过；若把 4 条未核实的补完，全「未出现」→第4阶段(38%)、全「观察中」→第4阶段(52%)、全「已触发」→第5阶段(78%)。**即此前口头判断的「正处在第5阶段」在只核实 6/10 条时是过度自信的**，真实区间跨第4–5阶段。Playwright 回归（`cycle2.js` 30 项，取代测 v760 规则的 `cycle.js`）：三档门控各一组、Provisional 保留上次确认值不跳档、高可信下第3→第4 升档并留痕、terminal 在 25% 完整度下仍报第6阶段、折旧单亮不再误判第6、手机端无溢出。 |
| v762 | **接入 FRED 宏观利率 + 模块更名「周期系统分析」+ 收起形态**：①**FRED**——`api/feargreed.js` 新增 `?mode=rates` 分支（`fredgraph.csv` 免 API key，用户在浏览器实测可下载后才动手），拉 4 条序列：`DFII10` 10年期实际利率、`BAMLH0A0HYM2` 高收益债利差、`BAMLC0A0CM` 投资级债利差、`T10Y2Y` 10−2 年曲线，各带 3 个月（≈63 交易日）变化；CSV 解析跳过 FRED 用 "." 表示的假日占位；`Promise.allSettled` 单条失败不拖累整批，全失败才 502；服务端缓存 6h（日频数据）。客户端并入 `fetchMarketData` 已有的 allSettled，零新增函数。**刻意不计入评分**——FRED 给的是广谱 IG/HY 利差，而清单里那条问的是 AI/数据中心专属利差（超大厂债、项目债），拿广谱数据去打那一格的分既答非所问、又跟手填项重复计分；改为独立的 `.cyc-macro`「宏观背景 · 不计入评分」四格条，实际利率与信用利差按「走高＝对风险资产不利」着红、曲线不做风险着色，脚注点明这是 AI capex（约三分之一靠举债）的融资成本通道。②**更名**「周期检查清单 · CYCLE CHECKLIST」→「**周期系统分析 · CYCLE SYSTEM**」。③**收起形态**——整卡改为 `<details class="cyc-card" data-cyc-fold>`，**默认收起**，摘要行只留「模块名 + 阶段 + 完整度%」三段；展开状态存 `localStorage.trendo_cyc_open`，跨会话与跨页面切换都记住。实测收起 52px / 展开 2909px——这是季度级模块，平时不该占着 Market 页的纵向空间。**排查记录**：Chromium 用内部 slot 的 `content-visibility` 隐藏 `<details>` 内容，**子元素仍有布局盒**（`getBoundingClientRect().height` 非 0、`offsetParent` 非 null），判断「收起是否真的省了空间」必须量 `<details>` 本身的高度，不能量子元素。Playwright 回归（`cycle2.js` 44 项，新增 14 项）：默认收起且卡片高度≈摘要行、点击展开、状态落盘、跨页切回保持展开、宏观 4 格数值与 mock 一致、标注不计入评分、**宏观数据不改变完整度与比例**。 |
| v763 | **宏观利率拉取失败不再静默 + 宏观触发「去复核哪一条」+ 选项可再次点击清空**：①用户报「新的利率信息没有展示」——客户端渲染链路经 Playwright 验证是好的（mock 数据能正常出 4 格），问题只可能出在服务端拿不到 FRED，而 `cycMacroHTML()` 在 `_cycMacro` 为空时直接 `return ""`，整块凭空消失、不留任何线索。按 v591 的惯例改为**把原因摆在卡片上**：`api/feargreed.js` 的 `?mode=rates` 分支为每条序列记下失败原因（HTTP 状态码/超时/返回空），全失败时 502 的 `error` 带出 `DFII10: HTTP 403 | BAMLH0A0HYM2: timeout` 这样的明细；客户端 `_cycMacro` 从「有数据或 null」改为「有数据或 `{err}`」（区分 fulfilled-但无 series 与请求本身失败两种），`.cyc-macro-err` 红条直接印出原因+端点路径，并注明该模块不参与评分、失败不影响阶段判定。手机端开不了 devtools，读一句话就能把关键信息反馈回来。②**宏观数据该怎么用（本版明确的设计判断）**：仍然**不计入评分**——FRED 给的是广谱 IG/HY 利差，清单里那条问的是 AI/数据中心专属利差，拿广谱数据打那一格的分既答非所问又与手填项重复计分。但利率确实是这轮 capex（约三分之一靠举债）的融资成本通道，放着当背景板也浪费。改为做成**复核触发器**：`CYC_MACRO_TRIG` 三条阈值（HY 3 个月走阔 ≥50bp / IG ≥25bp / 10 年实际利率 ≥40bp），命中时宏观条下方点亮 `⚑ 建议复核：<对应的手填项>` 并写出依据——只提示「该去看哪一条」，不代填、不改分。这样宏观既进入了系统（驱动人工复核的节奏），又不污染打分口径。③**三态按钮再次点击已选中的那一档 → 清空回「未填」**：`wireCycleCard` 里原本的 `if (rec.state === st) return;` 改为 `next = rec.state === st ? "unset" : st`，同时把 `rec.at` 清为 null（没核实就不该有复核日期）。这条是必须的——`unset`（没核实，不进分母）与 `clear`（核实了、没发生，进分母不进分子）在评分里是两件事，手滑点错之后必须有路回到 unset，否则完整度会被一次误触永久推高。卡片说明行同步写明。Playwright 回归（`cycle3.js` 34 项）：清空后完整度 12/20→10/20、比例 5.7/10=57% 与手算一致、留痕 `lit→unset`、三按钮全部取消高亮、再选别的档可正常切换且完整度回到 60%；宏观三种状态（平稳不点亮/触发点亮并点名两条手填项/502 带原因/网络层失败）各一组，且三种情况下完整度与比例均不变；桌面手机均无横向溢出。 |
| v764 | **修好 FRED 超时的真正原因：4 次请求 → 1 次合并请求 + 备用端点**：v763 加的诊断当场报出真凶——四条序列**全部 6s 超时**（`The operation was aborted due to timeout` ×4），不是 403、不是格式问题，就是慢。`fredgraph.csv` 是个动态渲染端点，单次就不快，v762 还给它发了 4 次并发请求。修法三层：①**合并请求**——`fredgraph.csv` 支持 `id=A,B,C,D` 一次返回 `DATE,A,B,C,D` 宽表，新增 `parseFredWide()` 按列解析（每列各自跳过 FRED 的 "." 假日占位，所以四条序列的日期对齐互不影响），请求数 4→1；②**超时放宽 6s→12s**，并给 `api/feargreed.js` 在 `vercel.json` 里单独设 `maxDuration:20`（此前吃 Vercel 默认的 10s，12s 的超时本身就会被函数级超时先砍掉）——照抄 v589 给 `api/history.js` 的同款处理；③**备用端点**——合并请求失败、或宽表里缺某几列时，缺的那几条各自走 `https://fred.stlouisfed.org/data/<ID>.txt`（静态得多的纯文本表，新增 `parseFredTxt()` 解析「元数据行 → 空行 → DATE/VALUE 空白分隔表」格式），8s 超时、`Promise.allSettled` 互不拖累。部分成功时响应带 `warn` 字段列出哪几条降级了，线索不丢。**本版只改服务端**（`api/feargreed.js` + `vercel.json`），`desk.js`/`index.html` 未动，故不需要缓存破坏 bump。两个解析器用合成数据单测通过（"." 占位跳过、多列日期各自对齐）。 |
| v765 | **FRED 从 Vercel 连不上 → Yahoo 代理兜底 + 时间预算修正**：v764 之后错误信息从「四条全超时」变成 `Unexpected token 'A', "An error o"...`——那是 **Vercel 自己的纯文本函数超时错误页**，说明函数被平台杀掉了，连 502 JSON 都没发出去。直接原因是时间预算：12s 合并请求 + 8s 备用端点串行 = 恰好等于 `maxDuration:20`，必然撞线。但连着两版都超时也说明**更可能是 FRED 从 Vercel egress 整个不可达**，而不只是慢。**①时间预算**——`maxDuration` 20→30，上游超时改为合并 6s + 备用 5s + 代理 6s = 封顶 17s，明显小于 30s，保证任何情况下都能自己返回 JSON 而不是被平台杀掉（这是关键：函数被杀时客户端拿到的是 HTML/文本，连诊断信息都没有）。**②Yahoo 代理兜底**——FRED 两条路都不通时，改用全站已验证可达的 Yahoo chart 端点凑一组方向同源的代理指标：`^TNX` 10年名义利率、`HYG/IEF` 与 `LQD/IEF` 比值（按日期取交集逐日对齐后相除，交易日错位不会把不同天的价格相比）、`^TNX−^IRX` 10年−3月曲线。**口径差异如实写在卡片上**（名义利率非实际利率、比值不是 OAS、曲线是 10年−3月而非 10年−2年），响应带 `source: "yahoo-proxy"` 驱动这段说明；**代理口径下 `CYC_MACRO_TRIG` 复核提示整个关闭**——那三条阈值（HY +50bp 等）是按真实 OAS 定的，套到 ETF 比值上没有意义，宁可不提示也不给假信号。**③极性着色**——服务端每条序列新增 `pol` 字段（`up-bad`/`down-bad`/`none`），客户端据此着色：FRED 的利差走高＝坏，但代理的「债券/国债比值」相反，比值**走低**才是利差走阔；阈值也按量纲分开（百分比 0.02 / 无量纲比值 0.005）。宏观数据依然**不计入评分**，完整度与比例不受影响。Playwright 回归（`cycle4.js` 26 项）：FRED 正常与代理两种 source 各一组，重点断言极性反转（HY 比值 −0.031 着红、IG 比值 +0.022 着绿）、比值不带 % 且按 3 位小数、四条口径差异说明齐全、代理下复核提示不点亮、两种模式完整度/比例均为 60%/47% 不变；`cycle2.js` 44 项与 `cycle3.js` 34 项全部保持通过。 |
| v766 | **删除宏观背景条 + 重做 2026-09-17 核实基线并可一键载入**：①**宏观背景条整块删除**——它刻意不计入评分、只是背景板，却连着 v763–v765 三版都在跟 FRED 的超时/不可达纠缠；一个不影响任何判定的模块不值得继续维护降级链路。`desk.js` 删 `_cycMacro`/`CYC_MACRO_TRIG`/`cycMacroHTML` 与 `fetchMarketData` 里的第 4 个 allSettled 请求；`index.html` 删 `.cyc-macro-*` 全部 CSS；`api/feargreed.js` 从 208 行缩回 29 行的纯 F&G 代理（`?mode=rates` 分支、FRED 解析、Yahoo 代理兜底全删）；`vercel.json` 去掉该函数的 `maxDuration`。②**基线改为单一数据源 `CYCLE_BASELINE`**——原先基线散在 `CYCLE_ITEMS` 的 `base`/`init`/`initVal` 三个字段里，且 `cycleSeed()` 只在「这台设备第一次打开」时生效，已经存过数据的用户永远吃不到更新。现把整轮读数收进 `CYCLE_BASELINE`（日期 + 每条的 state/value/note），`cycleSeed()` 与新增的 `cycleApplyBaseline()` 共用它；核实说明改为渲染在卡片的 `.cyc-base` 段落（多行可读），**不再塞进用户自己的单行备注框**，一键载入也不覆盖用户备注。③**新增「载入核实基线」按钮**（`.cyc-apply`，带 confirm）：一次覆盖除自动项外的 9 条并逐条写 `log`，状态没变的项不产生噪音留痕，之后可逐条改回。④**2026-09-17 联网核实的完整读数**（取代 v760 只核实 6/10 条的版本）：capex 指引**未出现**（Alphabet 195–205B / Amazon ~220B / Meta 125–145B / MSFT ~190B 全线上修，2027 预估合计约 9,345 亿）；半导体订单**未出现**（CoWoS 排到 52–78 周、HBM 2026 售罄、26–27 年产能 85%+ 锁定、Broadcom AI backlog 730 亿）——**两条 T1 都是反向**；折旧年限**观察中**（2020–24 全是拉长、各增净利 4–5%，但 2025 年 Amazon 主动 6→5 年缩短，最新边际动作方向相反）；信用利差**已触发**且较上季恶化（Oracle CDS 75bp→218bp 七年新高、2026 年发债 1,820 亿 +1300%、Apollo 9/16 示警）；债务融资占比**33%**（沿用高盛口径；仅公募债交叉验算约 25%，SPV 与私募信贷在其之上，不自行编造中值）；循环/表外**已触发**（BIS 确认 SPV 结构）；**利好失效新增为已触发**（本轮最大变化：Alphabet 云收入 +82% 超预期仍当日跌逾 7%、Meta 财报次日跌 10%，但 MSFT +8%/AMZN +10% 仍被奖励，是分化不是全面失效）；IPO 窗口**已触发**（SpaceX 较峰值腰斩、OpenAI 推迟至 2027）；新估值指标**未出现**（专门检索未见「算力调整后收入」类新造口径进入主流卖方；最接近的是拿 RPO／可取消 backlog 当 capex 正当性论据，但 RPO 本身是既有 GAAP 披露）。**判定结果：完整度 20/20 = 100%（High confidence），比例 10.3/20 = 52% → 第 4 阶段·金融化**；宽度背离那一条无论 lit/clear，比例在 42–52% 之间、都不越过第 5 阶段的 60% 线，**结论不依赖任何单一条目**。相较 v761 的「暂不判定」（当时只核实 6/10、完整度恰好 60% 卡在 Provisional），补完后落点明确落在第 4 阶段——**此前口头说的「第 5 阶段·派发」确实是过度自信**。Playwright 回归（新增 `cycle5.js` 46 项）：9 条状态与手算逐条对齐、比例/完整度/阶段与手算一致、宽度背离点亮后仍第 4 阶段、一键载入正确覆盖旧状态并留痕且不动用户备注、宏观条确认为 0 格；`cycle2.js` 43 项与 `cycle3.js` 21 项按新基线更新算式后全过（`cycle4.js` 随代理兜底一并删除）。 |
| v767 | **对照另一模型的评分表做结构性校正：采纳 2 条、驳回 3 条、修掉一个显示自相矛盾**。**采纳①「利好失效」已触发→观察中**——v766 那条的备注原文写的是「是分化不是全面失效」，却打了 lit，**备注与分数自相矛盾**。这条测的是买盘衰竭，需要系统性；Alphabet 云收入 +82% 超预期仍跌逾 7%、Meta 次日跌 10% 是事实，但 MSFT +8%/AMZN +10% 同期被奖励，说明市场在区分谁的 capex 讲得通，不是拒绝所有好消息。要升 lit 须四家一起 beat 一起跌。**采纳②新增第 11 条「AI 投入产出比转弱」（T2）**——这是对方最有价值的一条，指出原 10 条测了投入(capex)、融资(债务/表外)、成本(利差)、市场行为(宽度/利好/IPO)，**唯独没有一条在问「钱有没有回来」**，而整轮周期的合理性最终只取决于这个比值、且它先转弱 capex 指引才会跟着下调。基线记**观察中**：Google Cloud +82% 跟得上约 +80% 的 capex 增速、AWS +37% 明显慢于投入，同时 Alphabet 上市以来首次季度 FCF 转负——产出仍高增谈不上「跟不上」，但比值在变薄。**驳回①信用利差降级**：对方理由是「还不是全面信用事件」，但本条判据写的是「利差是否较上季明显走扩」，Oracle CDS 75→218bp 在任何口径下都满足；按「须发生信用事件」的标准会让这条失去「信用领先股票」的全部意义。**驳回②IPO 窗口降级**：对方把条目改名为「IPO/SPAC 窗口**火热**」，极性因此翻转（降温=降级），而本条叫「IPO 窗口**状态**」、判据是「有没有大型 IPO 破发或发行人主动推迟」——对方自己举的 Holtec 推迟恰是触发条件；测的是「市场能否消化叙事顶点的最大供给」，SpaceX 腰斩+OpenAI 推迟+Holtec 推迟 = 消化不了。**驳回③新增「债务融资强度」**：对方同时提议「AI CapEx/FCF 升级已触发」与「债务融资强度新增已触发」，两条引同一事实（约 $220B 发债），而表里「AI capex 债务融资占比」就是它——加进去等于一个事实拿两份权重，正是 v761 重做打分时要消除的结构性错误；且该条是数字项，>40% 才算触发，$220B÷capex 约 $720B ≈ 30% 仍在 25–40% 观察区间，**定性判断不能越过条目自己定的阈值**。**核实并并入备注的新证据**：Crux AI（Blackstone+Alphabet 合资，10 家银行 $22B 贷款买 Google 自家 TPU，以芯片与客户合同作抵押，Bloomberg 9/16）是 `circular` 这条的教科书级实例（多头读作「贷款人愿按项目融资口径放款」，结构事实本身无争议）；Broadcom 比对方引的更强——Q3 FY26 营收 +86%、AI 半导体 **+221%** 至 $16.7B、Q4 指引 +93%、FY28 AI 收入指引 $230B **且产能已锁定**。**顺带修一个显示自相矛盾**：新算出的比例 34.85% 被 `toFixed(0)` 四舍五入显示成「35%」，而同卡片的规则行写着「≥35% 第 4 阶段」却报第 3 阶段——`pct()` 改为 `Math.floor`（完整度同理：69.6% 会显示 70% 但按 <70% 判 Provisional），**显示值永不高于实际值**。新增 `.cyc-edge` 临界提示：比例距任一分档线 ≤2pp 时如实标出「比例 34.8% 距 35% 线只有 0.2pp，任何一条判据改一档都可能让阶段翻面」。**判定结果变化（重要）**：满分 20→22，比例 **7.7/22 = 34.8% → 第 3 阶段·机构化**（v766 为 8.3/20 = 41.7% 第 4 阶段）；且 **v766「结论不依赖任何单一条目」的说法不再成立**——宽度背离若点亮则 9.7/22 = 43.9% 升回第 4 阶段，这条现在是决定性的，已由临界提示明示。Playwright 回归（`cycle5.js` 51 项）：11 条状态逐条对齐、34%/43% 两种分档与手算一致、临界提示含 34.8% 与 0.2pp、43.9% 时不再标临界、一键载入留痕改为 `unset→watch`；`cycle2.js` 43 项与 `cycle3.js` 20 项按 22 分制更新算式后全过。 |
| v768 | **第 12 条判据「算力单价转跌」+ 去掉卡片竖色条、间距拉开 + 阶段定义可收起块**。**①新增第 12 条（T2）「算力单价转跌（最新一代）」**——这是整张表里唯一一条测**产出物价格**的判据：产能过剩最先体现在租金上，比财报、比 capex 指引都早，而前 11 条测的全是投入、融资、成本与市场行为，没有一条问「这东西现在卖多少钱」。判据刻意限定在**最新一代**：老一代降价是技术换代的正常折旧，不是信号。基线记**观察中**且两代走势相反——H100 租金腰斩至约 $3.38/小时（AWS 2025-06 一次性下调 44%，市场跟随），而最新一代 B200 仍是溢价、现货折扣自 5 月起明显收窄（供给偏紧而非过剩）；备注顺带点出 H100 租金腰斩本身就是「6 年折旧年限偏长」的市场侧佐证（与 `depreciation` 条目测的是会计政策、来源与事实都不同，不构成重复计分）。满分 22→24，比例 8.33/24 = 34.7%，**仍是第 3 阶段·机构化**且仍在临界（宽度背离点亮则 10.33/24 = 43% 回到第 4 阶段，该条依旧是决定性的）。**②去掉每张卡片左侧的竖色条**——状态已由右上角的彩色徽章表达，3px 色条是重复强调；`.cyc-item` 回到四边等宽 1px 描边 + `--bg-2` 填充，圆角 10→12px 与 `.analytics-card` 对齐；`.cyc-base`（核实说明）的 `border-left` 竖线同属「竖着的颜色条」，一并改为 `border-top` 分隔线。**卡片间距 10→20px**，让每条判据自己成块，不再读成一串连排的行（`.cyc-list` gap，内边距同步 11/13→14/15px）。**③新增「阶段定义 · PHASE DEFINITIONS」折叠块**（`CYCLE_PHASE_DEFS` + `details.cyc-defs`，默认收起）：六个阶段（替代/起步/机构化/金融化/派发/认知）各给「这一阶段是什么意思」+「**清单在那一阶段会长什么样**」两行——后者是关键，它把抽象的阶段名翻译成这张表自己的读数（如第 4 阶段＝「比例 35–60%：信用利差、债务占比、循环交易几条同时亮，但 T1 仍然干净」），使结论可被反推验证而不是一个没有刻度的数字；**当前所处的那一阶段自动高亮并标「当前」**，随判定结果实时跟随。实测收起 40px（手机 62px）、展开 530px（手机 790px）。Playwright 回归（`cycle5.js` 60 项，新增 7 项）：12 条状态逐条对齐、34%/43% 两种分档与手算一致、左边框与上边框同宽（色条确认去除）、`.cyc-base` 竖线宽度为 0、卡片间距实测统一 20px、阶段定义默认收起且当前阶段高亮正确跟随（第 3→第 4）；新增 `v768ui.js` 12 项（桌面 1400px + 手机 390px 各一组）验证展开高度、6 条定义齐全、无横向溢出、无 JS 报错；`cycle2.js` 43 项与 `cycle3.js` 20 项按 24 分制更新算式后全过。 |
| v769 | **档位按「决定性」单轴重定义 + 10 分制 + 收起态显示得分 + 把完整度的定义写在卡片上**（回答用户的「可信度如何定义的？」）。**①完整度到底是什么**——`conf = 已核实项的权重和 ÷ 全部项的权重和`，它**只回答「这张表填了多少」，不判断填得对不对、也不判断新不新**：一条半年前填的和今天刚核实的在这个数字里完全一样。此前这个定义只存在于代码里，卡片上只有一个百分比和「High confidence · 高可信」的档位名——`confidence` 这个词把它能做的事说大了。新增 `.cyc-conf-def` 一段把公式与这条局限直接印在完整度区块下方，并点明「每条自带复核周期，过期会在该条下方标『已 N 天未复核』，需要人自己去看」。**②档位重定义（本版核心）**——旧 T1/T2/T3 把**两条不同的轴压成了一条**：T1 定义为「决定性」，而 T3 定义为「早但噪声大」（那是**时序**轴）。后果是 12 条里 8 条挤在 T2（16/24 权重），分档几乎不做功，得分基本等于「有几条 T2 亮了」——与 v761 判定「没有区分度」是同一类毛病。现在权重只表达**决定性**：`决定性 3`（capex 指引 / 半导体订单）· `结构性 2`（信用利差 / 债务占比 / 循环交易 / AI投入产出比 / 算力单价——钱从哪来、产出值多少，不易被情绪解释）· `行为性 1`（折旧年限 / 宽度背离 / 利好失效 / IPO 窗口 / 新估值指标——真实，但都能用情绪解释掉）。分布从 **2/8/2 变为 2/5/5**，满分 24→21。**时序改为独立标签**（领先/同步/终点，`when` 字段 + `.cyc-when` chip）**不进分数**——它说的是「什么时候能看到」而不是「有多重要」，混进权重会让早而弱的信号被系统性低估。**③10 分制**——`得分 = 已触发权重 ÷ 已核实满分 × 10`，分档线改写为 ≥6.0 / ≥3.5 / ≥1.5。**固定分母的意义**：v766→v768 每加一条判据，显示的分数就换一套尺子（20→22→24），前后版本无法直接比；现在增删判据只改分子的算法，读数始终在同一把尺子上。主数字由「已触发比例 34%」改为「已触发得分 3.6 / 10」，副行写出 `已触发权重 7.7 ÷ 已核实满分 21`，临界提示同步改为分制（「距 3.5 分线只有 0.15 分」）。`sc10()` 向下取整到 0.1，沿用 v767 「显示值永不高于实际」的原则。**④收起态改为显示已触发得分**（`.cyc-sum-score`，按阶段色），完整度退为次要小标签「证据 100%」——门控信息不丢，但第一眼看到的是决策相关的那个数。**⑤判定结果变化（必须明说）**：重新分档后 **7.67/21 = 3.6/10 → 第 4 阶段·金融化**（v768 为 8.33/24 = 3.47 → 第 3 阶段）。档位是先按「决定性」这条原则定下来、再看结果的，不是倒推——这一点与 v760 的方法论错误相对照。**副作用是好的**：宽度背离从 2 分降到 1 分后，它点亮与否都是第 4 阶段（v768 时它是决定性的、单独决定第 3/第 4），阶段不再挂在一条噪声大的 60 日自动比值上；但 3.65 距 3.5 线仅 0.15 分，临界提示仍会亮，系统如实承认这仍是个边界读数。Playwright 回归（新增 `v769.js` 24 项）：10 分制主数字/副行/分档线、2/5/5 分布、徽章中文档位+权重、时序标签 7 领先/4 同步/1 终点、capex 标「终点」、完整度定义三要点上卡片、宽度背离点亮后仍第 4 阶段、收起态显示 3.6/10 且完整度降为次要标签、手机端一致；`cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 按新口径更新后全过（cycle2 的 Provisional 场景因新权重需补两条 clear 才落回 60–69% 区间）。 |
| v770 | **档位徽章改回 T1/T2/T3、删除时序标签 + 穷举复验新权重 + 过期项拉低完整度 + 得分走向**。**①徽章与标签**（按要求）——`.cyc-tier` 从「决定性 3 / 结构性 2 / 行为性 1」改回简洁的 `T1/T2/T3`（含义移到 `title` 与规则行，`cursor:help`），`when` 字段与 `.cyc-when` 时序 chip（领先/同步/终点）**整条删除**。v769 定下的**权重分配不变**（T1 决定性 3 分 ×2 · T2 结构性 2 分 ×5 · T3 行为性 1 分 ×5，满分 21），只是不再把「决定性」三个字印在每张卡上。**②穷举复验（改权重就得重验，v761 立的规矩）**——`enum769.js` 跑完 3¹² = 531,441 种状态组合：新权重下阶段分布为 **第3 20.6% · 第4 22.5% · 第5 22.9% · 第6 33.3%**，与 v768 旧权重 2/8/2 的 18.7/24.6/23.0/33.3 几乎一致，**10 分制分档线 6.0/3.5/1.5 无需调整**（第 6 阶段那 33.3% 恒等于「capex_guide 亮」占全组合的 1/3，按设计如此）。顺带量出得分分位 p25=3.49 / p50=4.44 / p75=5.40——**p25 几乎正压在第 4 阶段的 3.5 线上**，这解释了为什么当前读数 3.65 会贴着分档线，是量表的结构特征而非偶然。**③过期项在完整度里按半权**——这是回答「可信度如何定义」时自己点出的那道缝：此前一条半年前填的和今天刚核实的完全同权，「完整度」这个数对不起它的名字。新增 `cycStaleOf(it)`（按每条自己的 `days` 周期；`days:0` 的事件型判据永不过期），过期项 `wDone += w/2`。**刻意只打折完整度、不打折得分**——`maxV`（得分的分母）保持满权：过期不代表那条的事实变了，只代表没人再去看过，不该连带改掉打分口径；这条取舍直接写在 `.cyc-conf-def` 里。同时新增顶部 `.cyc-stale-sum`「⏱ N 条已过复核周期」汇总（此前只有每条自己的「已 N 天未复核」，收起状态下完全看不见），收起态摘要行也加 `.cyc-sum-stale`「N 条待复核」小标签。**④得分走向 `.cyc-hist`（本版最实质的补充）**——v760 就写过「趋势比快照有意义」并加了逐条文字变更记录，但**从来没有一条可比的得分序列**，等于看不出方向；而这正是周期模块唯一真正有用的东西。新增 `CYCLE_CHECK.history[]`（四处存储同步 + `data.js` 默认值）与 `cycleSnapshot(p)`：每天最多一条，同日内得分变化 ≥0.05 或阶段/完整度变了才覆盖，上限 60 条——`renderCycleCard()` 会被 30 秒一次的价格轮询调用，这两道闸是防止记录被刷爆的关键。`cycHistHTML()` 渲染折叠块：顶部一行走向摘要（`2026-06-30 → 2026-09-17：2.1 → 3.6 分 · 上行 +1.55 分（更接近周期尾声）`，**上行着风险色**因为得分升高意味着更接近尾声），下方逐条日期+进度条+得分+阶段；不足两条时如实说明「还只有 N 个读数」而不是画一条假趋势线。Playwright 回归（新增 `v770.js` 24 项）：徽章 T1/T2/T3 且仍是 2/5/5、时序 chip 归零、档位含义留在 title；构造两条过期（信用利差 90 天前 / capex 200 天前）实测完整度 18.5/21 = 88%、得分分母未打折仍 /21、顶部与收起态双处提示、两条各自标记；首次渲染写入 1 条快照且含得分与阶段、注入两条历史后走向摘要的起止与幅度（+1.55）均正确、同日不重复写跨日追加；手机端无溢出。`cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 全过（v769 里测徽章样式与时序标签的 5 项迁至 v770.js）。 |
| v771 | **新增「距下一阶段 · WHAT WOULD CHANGE IT」——把这张表从描述变成监视清单**。此前卡片只告诉你现在在第几阶段，等于给了结论却没给下一步；现在 `cycNextSteps(p)`/`cycNextHTML(p)` 算出**最少需要哪几条改变状态才会跨线**，两个方向都算。**①上行**：到下一档还差多少分 + 最少需要点亮哪几条（贪心按单条增益从大到小取，`clear→lit` 得满权、`watch→lit` 得 2w/3）。**②下行**：距下面那条线只差多少 + 最少需要哪几条回落（`lit→watch` 掉 2w/3、`watch→clear` 掉 w/3）——当前读数 3.65 距 3.5 线只有 0.15 分，**下行其实才是更相关的方向**，此前卡片完全没表达这件事。**③两条硬规则单列**（`.cyc-next-hard`）：capex 指引下调 → 直接判第 6 阶段、不看分数也不受完整度门控；半导体订单掉头 → 阶段下限直接抬到第 5 阶段。它们完全绕开分数，攒再多 T2/T3 也不如这两条里的任何一条——已点亮的不再重复提示。**④自动项带标记**：宽度背离进入清单时标「自动项」，提醒它不是手动能改的。**⑤首测抓到一个真 bug**：下行那行原本写「要掉回第 4 阶段（3.5 分线）」——但 3.5 是**当前所处**那一档的门槛，跌破它落到的是**再下一档**，正确文案应是「掉回第 3 阶段」。`CYCLE_RATIO_CUT` 里 `dnCut[1]` 是当前档的编号而非跌落后的编号，直接用就会把方向说反；修为取 `asc` 里比 `dnCut` 更低的那一条（没有则落到第 2 阶段「尚无足够信号」），并把文案改为明确的「越过 X 分线 / 跌破 X 分线」。**⑥明确边界**：底部注明算的是**最少条数**（先挑单条影响最大的）、不是唯一路径；**「未填」的判据不参与这个计算**——它们一改会同时动分子和分母，不是单纯的加减分，混进来会让「还差多少分」这个数失真。Playwright 回归（新增 `v771.js` 25 项）：默认基线上行 2.35 分/最少 2 条（capex+半导体）、下行 0.15 分/最少 1 条（信用利差→观察中）且目标档位与「跌破 3.5 分线」文案正确；构造只剩三条轻权重判据的场景逼出宽度背离，验证「自动项」标记；高分场景（15/21 = 7.1 分、第 5 阶段）不再显示上行行（往上只能靠硬规则）且下行正确写「跌破 6.0 分线 → 第 4 阶段」；capex 点亮后（第 6 阶段）硬规则不再重复提示它、未点亮的半导体订单仍提示；手机端无溢出。`cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 / `v770.js` 24 全过。 |
| v772 | **算力单价 → 10年期实际利率（计入评分）+ 数字项阈值泛化**（用户：「还是使用利率作为评分并且删掉算力价格，认为环境利率还是有因素」）。**①先纠正我自己之前的一个混淆**：v763/v766 反对把利率计入评分，理由是「FRED 给的是广谱 IG/HY 利差，会与 `credit_spread` 重复计分」——那个反对针对的是**信用利差**、至今仍成立；但**无风险实际利率**是另一回事：`credit_spread` 测的是**信用溢价**（市场要为「借给 AI 这个行业」额外收多少，如 Oracle CDS 75→218bp），实际利率测的是**资金本身的价格**，即使信用零风险也要付，它抬高的是**所有**长久期 capex 的门槛收益率。两者不重叠，此前我把它们混为一谈了。**②新增 T2 数字项「10年期实际利率（融资成本门槛）」**：`cuts:[1.5, 2.5]`、`step:0.05`、单位 %，阈值 <1.5% 未出现 · 1.5–2.5% 观察中 · >2.5% 已触发（参照系：这轮 AI capex 的投资决策大多在实际利率 1.5–2% 时做出，2.5% 以上长回本期项目的净现值明显承压）。基线 **2.15% → 观察中**。`warn` 明确写「别填名义利率（^TNX）」——名义利率含通胀预期、跟资金真实成本不是一回事。**数据源用手填而非自动拉取**：FRED 从 Vercel 不可达已由 v763–v766 连续三版验证，而这本来就是季度级人工清单，手填与 `debt_ratio` 同一套交互。**③删除「算力单价转跌」并说明代价**：它是 v768 加的、整张表**唯一一条测产出物价格**的判据，删掉等于重开那个缺口；缓解因素是 `ai_roi`（投入产出比）仍盖着产出侧的一半，缺口不是全空。**④数字项阈值泛化**（本版的结构性改动）：`cycNumState(v)` 原本把债务融资占比的 25/40 写死在函数里，现在有两条量纲完全不同的数字判据，必须由条目自带 `cuts:[watchMin, litMin]`；五个调用点全部补传条目，输入框的 `step`/`min`/`max`/单位/阈值刻度也一并改为条目驱动（此前 `<25 / 25–40 / >40` 是硬编码在 HTML 里的）。**⑤满分与判定均未变**：换出换入同为 T2、同为观察中，满分仍 21、得分仍 **3.6/10 → 第 4 阶段·金融化**、仍在临界（距 3.5 线 0.15 分）。**但这一条现在是实打实的承重条目**——实测把利率改到 1.2% 得分掉到 3.3 → **压回第 3 阶段**，改到 2.9% 升到 4.2；也就是说利率环境单独一条就能在当前位置翻动判定，这正是用户希望它被计入的理由。Playwright 回归（新增 `v772.js` 27 项）：12 条不变、算力单价确认删除、利率条 T2/2.15%/观察中/刻度 `<1.5 1.5–2.5 >2.5`/步长 0.05、核实说明写明与信用利差不重叠、债务融资占比的 25/40 与步长 1 不受泛化影响、满分 21 与得分 3.6 不变、三档阈值实测（1.2%→未出现→3.3→第3阶段 / 2.9%→已触发→4.2）且状态变化写进变更记录、手机端无溢出。`cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 / `v770.js` 24 / `v771.js` 25 全过（v770/v771 的种子把数字项只给 `state` 不给 `value` 会被判「未填」，已各补一个数值——这与 v770 自测时踩到的是同一个陷阱）。 |
| v773 | **利率判据改为美联储政策利率 + 全模块文案统一到 10 分制**（用户：「这里说的利率是美联储加息降息的利率，并且现在文案和计算是不是相同的按照 10 分来的，因为有些地方还在使用百分制」）。**①利率条重做**——v772 我实现的是 10 年期 TIPS 实际利率，用户要的是**联邦基金利率目标区间**。两者都在测「钱本身多贵」，但政策利率更贴这轮 capex 的实际融资路径：超大厂发债、SPV 项目融资、私募信贷的定价全都锚在它上面，而且它是**可被人为调整**的那一个——加息降息是决策，实际利率是市场的结果。`real_rate` → `fed_rate`，`cuts` 1.5/2.5 → **3/4.5**（3% 附近是 FOMC 点阵图的长期中性估计），`step` 0.05 → **0.25**（美联储调息的最小单位），填**目标区间上限**（3.75–4.00% 就填 4.00）。基线 **4.00 → 观察中**——与 v772 同为 T2 观察中，故满分仍 21、得分仍 **3.6/10 → 第 4 阶段·金融化**、仍在临界（距 3.5 线 0.15 分）。**方向不进评分、但写进备注**：同样是 4%，处在加息通道里比降息通道里对 capex 的压制更强，而「方向」没法用一个阈值表达，硬塞进打分会把两件事混成一个数——改为在 `warn` 与基线备注里明确点出当前是**加息**通道（本轮以抑制通胀为首要目标、就业端未恶化），读卡片时一并看。**这一条仍是承重条目**：实测降到 2.5% 得分掉到 3.3 → 压回第 3 阶段，升到 5.0% 得分 4.2。**②全模块百分制残留审计**——v769 把总分改成 10 分制时，只改了计算与主要渲染，`CYCLE_PHASE_DEFS` 的四条「清单长相」文案（v768 写的）还停留在旧口径：「比例 <15% / 15–35% / 35–60% / ≥60%」，与卡片上「得分 ≥6.0 / ≥3.5 / ≥1.5」的规则行对不上，读者拿百分比去对分数必然对不上号。改为 **得分 <1.5 / 1.5–3.5 / 3.5–6.0 / ≥6.0**；两处代码注释（`只看比例` / `比例贴着某条分档线（±2pp）`）同步改为得分与 ±0.2 分。**明确保留百分比的地方**（不是遗漏，是量纲本来就是百分比）：**证据完整度**及其门控线 `≥70% / 60–69% / <60%`（它算的确实是「填了多少」的比例）、两个数字判据自身的单位（债务融资占比 %、政策利率 %）、宽度背离的「跌超 3%/1%」比值变化、以及基线备注里引用的真实世界百分比。Playwright 回归（新增 `v773.js` 41 项）：条目名/T2/刻度 `<3 3–4.5 >4.5`/步长 0.25/基线 4.00→观察中、说明写明填上限与方向另看备注、满分 21 与得分 3.6 不变、四条阶段定义均为 10 分制且全卡片不再出现「比例 N%」式文案、2.5%→第 3 阶段与 5.0%→4.2 两档实测、手机端无溢出；`cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 / `v770.js` 24 / `v771.js` 25 全过（四个套件的种子把 `real_rate` 改名并按新阈值调整了数值）。 |
| v774 | **修复模拟仓「删除后复活」+ 开盘判定改按美东挂钟**（用户报：删除仓位刷新后还在 / 休市挂的单开盘用 PWA 打开没成交）。**①删除复活的真正根因**——`simDeletePosition` 与挂单取消只是把条目从数组里 splice 掉，**没有留下任何「它被删过」的痕迹**；而 `syncOnStartup()` 在「本地更新」分支有一段**打捞逻辑**，会把「云端有、本地没有」的 `simHoldings`/`simPending`/`simClosePending` 补回本地（设计目的是救另一台设备刚建的单，不让盲推覆盖掉）。对打捞逻辑来说，「刚被删掉」和「另一台设备新建的」长得**一模一样**，于是每次同步都把刚删的东西捞回来，**并且接着 `saveLocalOnly()`+`syncPush()` 写回云端固化**——所以删了也回来、再删还回来。Playwright 先复现：删除 BBB → 触发一次 `visibilitychange` → `SIM_HOLDINGS` 从 `[AAA]` 变回 `[AAA,BBB]`；取消挂单 DDD 同样复活。**修法：删除墓碑** `SIM_TOMBSTONES`（`data.js` 新增全局 + `trendo_v4_sim_tombstones` + 四处存储同步 + 云同步字段 `simTombstones`）——删除/取消时记下 key（持仓用 `tradeIdOf`、挂单用 `order.id`），打捞与**整块覆盖两条路径**都按墓碑跳过；墓碑**双向合并**（吸收云端的，也推自己的），所以在任一台设备上删除都是终态；30 天过期 + 上限 200，过期后不再拦截以免挡住恰好复用同一 key 的新数据。**②自测抓到我自己写的一个数据丢失 bug**：最初我「顺手」给**成交**的挂单也立了墓碑（想着更严密），结果第 5 项测试报错——当云端 `savedAt` 更新触发整块覆盖、把本地刚成交的仓位抹掉时，原本挂单会被恢复、下一个 tick 重新成交而自愈；立了墓碑挂单就永远回不来，**仓位真的没了**。已撤销，并把这条取舍写进代码注释（成交本身已有证据——仓位就在 `SIM_HOLDINGS` 里，打捞靠 `openSyms` 就能跳过）。**墓碑只给用户主动删除/取消用**。**③开盘判定 `isUSMarketOpen()` 固定 UTC 窗口的错误**——旧版写死 `13:30–21:00 UTC` 并注释「EDT+EST 都覆盖」，覆盖是覆盖了但**太宽**：夏令时下 21:00 UTC = 美东 **17:00**，于是 16:00–17:00 的**盘后一小时被当成开盘，市价单会按盘后价成交**；冬令时下 13:30 UTC = 美东 **8:30**，盘前一小时同理。新增 `etNow()` 用 `Intl.DateTimeFormat` 取真实的美东星期/时分（`hour` 在午夜会给 "24"，已归一到 0），判定改为美东挂钟 **9:30–16:00**，夏令时切换自动跟随、不需要维护偏移表；`Intl` 不可用时退回旧的 UTC 近似而非整个失效。`api/order-check.js` 的同款门控一并修正。**④关于「挂单没成交」**：客户端成交链路本身经 Playwright 验证是好的（假时钟置于周一美东 10:00，20 个市价单全部成交、队列清空；反复切前台不回滚）。真正的缺口有两个——(a) `api/order-check.js` 这个后台成交 worker **从来没有被 `vercel.json` 里的任何 cron 引用过**（Hobby 计划不支持每分钟 cron），所以不打开页面就不会成交，这一点 v774 未改，需要外部定时器（cron-job.org 每分钟 GET `/api/order-check`）或 Pro 计划；(b) 盘后/盘前误判为开盘，已由 ③ 修好。Playwright 回归（新增 `v774.js` 29 项）：删除/取消在云端较旧与较新两条路径下都不复活、墓碑写入与推送、云端墓碑被吸收、5 单正常成交且成交**不**立墓碑、云端整块覆盖后能自愈回 5 持仓/0 挂单、开盘判定五档实测（夏令时盘中成交/夏令时 16:30 盘后不成交且徽章显示休市/冬令时 8:35 盘前不成交/冬令时盘中成交/感恩节不成交）、30 天前的墓碑被清掉、手机端无溢出。`cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 / `v770.js` 24 / `v771.js` 25 / `v773.js` 43 全过（`v772.js` 在 v773 把 `real_rate` 改名为 `fed_rate` 时就已失效，本版删除——它测的内容已被 `v773.js` 完全覆盖）。 |
| v775 | **修复「休市刷新后挂单从队列消失，但那笔成交根本不该发生」**（用户补充的关键线索：PWA 打开并刷新，休市的挂单列表就没有了，以为成交了、其实没有）。v774 验证过的是**开盘时段的实时成交**，而这个问题出在另一条路径——`catchUpPendingOrders()`（v7xx 加的「补回放」：把 app 没开着时错过的整个交易日，用日线 open/low/high 补成交）。**根因：它只比较日期，完全不看下单的时刻。** 一笔周五 18:00（收盘后）下的市价单，`entryDate` 是周五，而周五那根日线已经收完、满足 `d < today`，于是被回放成**按周五 09:30 的开盘价成交**——用的是下单前好几个小时就已经定死的价格，`entry` 日期也写成周五。用户看到的就是：刷新一下，挂单从队列里消失了。**修法**：新增 `gateOf(order)`/`eligible(order, 日期)`，用订单自带的 `createdAt`（带时刻的 ISO）经 `etNow()` 换算成美东日期+分钟，一个交易日 D 只有在**订单已经存在、且 D 还没开盘**时才可回放——`下单日 < D`，或 `下单日 === D 且下单时刻 < 美东 9:30`（盘前下的单仍可吃当天开盘价）；开仓单与平仓单两处 `filter(s => s.d >= od)` 全部换成 `filter(s => eligible(order, s.d))`。**老订单没有 `createdAt` 时保守处理**：当天一律不回放，只认之后的交易日——宁可晚一天成交，也不按一个下单前就已确定的价格记一笔。**没有回避的代价**：这类单现在要等到下一个交易日真正走完才会补上（周五晚下的单，周一收盘后才回填为周一开盘价），在此之前它就该留在队列里——这是正确行为，队列里「休市 · 开盘后成交」的提示本来就是这个意思。Playwright 先复现再修（`repro3.js` 四个休市场景，修复前周五/周三收盘后下的单在刷新时被回填成当天开盘价、队列清空）；新增 `v775.js` 17 项：收盘后下单不回填当天且留在队列、下一交易日走完后按**周一** $70 而非周五 $60 成交且 `entry` 记为周一、盘前 08:00 下单仍可吃当天 $40 开盘价、无 `createdAt` 的老订单保守不回填、限价单三档（收盘后不吃当天 low / 未触及继续挂着 / 触及后按 min(开盘,限价) 成交）、平仓挂单同样门控且下一交易日按 $70 平仓、开盘时段实时成交仍按实时价 $66 成交不受影响。`v774.js` 29 / `cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 / `v770.js` 24 / `v771.js` 25 / `v773.js` 43 全过。 |
| v776 | **盈利保护加「回撤45%」刻度 + 出场判定徽章对齐效率 chip + Analytics 顶部两张卡片建立层级**（三条用户需求）。**①盈利保护进度条新增第二道刻度**——原来轴上只有一条实心的保护价线（`入场价 + 60% MFE`，即回撤 40% 就该走）。新增 `.pp-axis-dd-line` 细虚线标在 **55%**（保留 55% 峰值盈利＝**回撤 45%**）+ 下方一行 `.pp-axis-dd-note`「回撤45% $X」，跌破时刻度与文案同时着 `--down` 并追加「已跌破」。**做成虚线+灰标签、跟实心的保护价线分主次**：保护价那条是触发线，这条只是「已经跌过头多少」的参考，不该抢注意力。实测入场 100 / MFE 40 → 刻度 55%、保护价线 60%、标注 $122.00。**②出场质量「出场后」那一行**：(a) 判定徽章（错误/正确/持平）从 v755 的**描边方角 + 内部竖线分隔**改为与行首「出场效率」chip（`.eq-eff-chip`）**完全同一套标签语言**——pill 圆角 10px、`padding:2px 8px`、10px/600、mono、填充底色（`--down-dim`/`--up-dim`/`--bg-3`）、无描边、无内部竖线。两者都是这一行的结论标签，此前一个描边方角一个填充圆角，并排看像两套控件；实测六项样式属性（圆角/内边距/字号/字重/字体族/描边宽度）与效率 chip 逐项一致。(b) **删除 `.eq-after-cmp`**「出场均价 $X → 第N日 $Y」——三个 cell 的百分比已经表达了同一件事，绝对价位在这一行里没有被用来做任何判断，只是让行更长（v757 加它是为了填右侧空白，v759 之后那个理由已不成立）。`eq-after-cmp` 的全部 CSS（含手机端 `display:none`）一并删除。**③Analytics 顶部两张卡片的信息层级**——问题与 v586 给月度回测修的是同一类：一张卡里 10 个 tile 全是同一字号同一样式，没有任何东西告诉你先看哪个。**关键发现：`rheroStat()` 函数与 `.rhero-row/.rhero-stat/.rhero-value` 全套 CSS 早就写好了（注释里连设计意图都写明了「竖线分隔的 KPI 条统一展示头条数字」），但从来没有被接进 HTML** —— 本版把它接上。卡片1「复盘概览」：头条 4 项（已实现盈亏 / 资金加权收益率 / 总体胜率 / 历史回撤 —— 赚没赚·回报率·准不准·最大回撤），下方 `.simb-subtitle`「明细 · Breakdown」+ 6 格 `cols-3`（总投入金额/资金利用率/已平仓笔数/盈利/亏损/持平）。卡片2「收益与盈亏」：头条 4 项（盈亏因子 / 平均收益率 / 中位数收益率 / 平均持仓 —— 每笔交易的质量），下方「盈亏构成 · Composition」4 格 + 「最佳 / 最差」。**头条数字不在下方明细里重复出现**。同时把卡片里并存的两套小节标题写法（`.simb-overview-row-label` 纯文字 / `.rrow-group`+`.simb-title`）统一成全站的 `.simb-subtitle`（teal 刻度线 + 中英双语 + 可选说明），与月度回测一致。**自测抓到一个「断言通过但设计没达成」**：首版接上后头条 19px、明细 tile 18px，`hero > tile` 的断言过了，但 1px 差距等于没有层级；`.rhero-value` 改为 **26px**（手机 21px）、`.rhero-row` 补 `border-bottom` 成为独立的一条带，断言同步改为要求差距 ≥6px。Playwright 回归（新增 `v776.js` 36 项）：刻度位置/价格/虚线/跌破着红各一组、判定徽章六项样式与效率 chip 逐项比对 + 确认页面不再出现「出场均价」、两张卡片头条项目与字号差、旧两套小节标题清零、头条不重复、手机端 390px 头条 2 列且无溢出。`v775.js` 17 / `v774.js` 29 / `cycle2.js` 43 / `cycle3.js` 21 / `cycle5.js` 60 / `v768ui.js` 12 / `v769.js` 20 / `v770.js` 24 / `v771.js` 25 / `v773.js` 43 全过；`eqafter.js` 的 3 条断言测的是已删除的 `.eq-after-cmp`（绝对价格与手算一致 / 与徽章间距 / 行尾空白收窄），改为「确认它确实不在了」后 20 项全过——该套件其余项测的是判定逻辑本身（错误/正确/持平三档与 ±3% 阈值），仍然有效，不删。 |
| v777 | **修正 v776 那条刻度：45% 是「捕获峰值的 45%」，不是「回吐 45%」——与出场质量同一套算法，并把设计做实**（用户：「应该是到峰值的 45% 的地方，也就是说和出场质量分析那里是相同的计算，并且现在设计不太强调」）。**①算法改对**——v776 我理解成「回吐 45% 峰值盈利」（保留 55%），刻度落在 55%。用户要的是**捕获峰值的 45%**，也就是 `exitQualityHTML` 里的 `efficiency = min(实际, 峰值) ÷ 峰值`。刻度改为 **45%**、价格 `cost + 0.45×MFE`。**这条轴本来就是出场效率**：0% = 入场成本、100% = 历史峰值，填充到现价的位置就是 `实际盈亏 ÷ 峰值盈亏`——跟出场质量那个 efficiency 是同一个算式，此前只是没把这层关系说出来。**②查出 45% 不是随便挑的数**：`exitQualityHTML` 的分档是 `efficiency > 70 ? high : efficiency >= 45 ? mid : low`——**45% 正是「低效出场」的分界线**。所以这条刻度的含义很明确：现价跌到它左边，这笔一旦出场就会被出场质量评为 low。文案据此改为「低效线 45% · $X」。**③设计做实**（v776 的细虚线 + 灰字太弱，读不出来那是条界线）——三件一起做：(a) `.pp-axis-lowzone` 把 0–45% **整段染成低效区**（`--down` 12%，跌入后加深到 26%）；(b) `.pp-axis-eff-line` 实心 2px 竖线（跌入后转纯 `--down`），轨道高度 6→8px 让染色读得出来；(c) 轴下新增 `.pp-axis-eff-row`：**当前效率 chip**「现在出场 75% 效率」（`.pp-eff-chip`，与 `.eq-eff-chip` **完全同一套样式与同一套分档**，实测 radius/padding/字号/字重/字体族/底色六项逐项相同）+ 低效线价格标签，跌入时整行转红并追加「已跌入」。**新增的「当前效率」本身是增量信息**——此前这张卡片从没说过「现在出场能拿到峰值的百分之几」，而这正是盈利保护要回答的问题。Playwright 回归（`v776.js` 扩到 46 项）：低效线与染色区实测均落在轨道 45%（按 `getBoundingClientRect` 反算）、保护价线仍 60%、价格 $118.00 = 100+0.45×40、当前效率 (130−100)/40 = 75% 归 high 档、跌到 $115 时 37.5%→38%（与出场质量同用 `Math.round`）归 low 档且三处同时强调、chip 六项样式与 `.eq-eff-chip` 逐项一致。**自测抓到两个我自己的测试 bug**（非产品）：`'pp-axis-lowzone'.includes('on')` 因为 `lowz-on-e` 含子串恒为真，改用 `classList.contains`；以及把 37.5% 的期望写成 37（`Math.round` 得 38）。`eqafter.js` 20 / `v775.js` 17 / `v774.js` 29 / `cycle5.js` 60 / `v773.js` 43 全过。 || v778 | **周期系统分析：收起态给出逐档明细 + 全模块文案去版本号、改写为专业表述**。①**收起态**——此前收起只剩一行「模块名 + 阶段 + 得分 + 证据%」（约 52px），等于把结论压成一个没有上下文的数字：「3.6 分」本身不说明任何事，三档全是轻权重的行为性信号、和 T1 已经亮了一条是完全不同的处境。新增 `cycDigestHTML(p)` 渲染在 `<summary>` 内的三张维度卡（T1 决定性 / T2 结构性 / T3 行为性），每张给出：每条权重、状态分段条（已触发红 / 观察中黄 / 未出现绿 / 未填灰，按条数占比分段）、逐状态计数、以及**该档对总分的贡献**「贡献 X / 已核实 Y 分」——三档贡献之和就是总分的分子，读者可以自己把 3.6 分拆回来源。下方脚注带临界提示与得分走向。`cyclePhase()` 因此新增 `tiers` 逐档明细（原 `cnt` 的 `[lit, 总数]` 不够用），`[open]` 时整块 `display:none`——展开后下方有完整清单，留着就是重复信息。实测收起态 52→193px（手机 830px 单列），展开态 4730px 不变。②**去版本号**——用户可见文案里唯一一处是「利好失效」基线备注结尾的「（vNNN 曾误记已触发…vNNN 更正）」，已删；模块内 9 处开发者注释的 `vNNN` 标号也一并去掉，**理由本身全部保留**（如「早期版本的三个缺陷」「若分母是判据满分，每加一条判据显示的分数就换一把尺子」），去掉的只是对读者毫无意义的版本编号。顺带修掉 5 处**渲染进 HTML 却写成 markdown 星号**的强调（`**上限**`/`**方向是加息**` 等），它们此前在卡片上原样显示成星号，现改为 `<b>`。③**文案专业化**——规则行重排为「评分 / 权重按决定性划分 / 阶段分档 / 完整度门控」四段带小标题的结构（原先是一整段连排）；完整度定义、过期汇总、适用范围、距下一阶段说明、得分走向空态、临界提示、一键载入说明全部从口语（「别把它当成一个稳的结论」「还只有 N 个读数」）改为书面表述（「不宜当作稳定结论」「当前仅有 N 个读数」）；阶段定义的行标签「清单长相」→「清单形态」。**判定结果与算法完全未变**：满分仍 21、得分仍 3.6/10 → 第 4 阶段·金融化、完整度 100%、仍在临界（距 3.5 线 0.15 分）——本版只动展示与文案。Playwright 回归（新增 `v778.js` 40 项）：三档卡的权重/计数/分段条宽度（T2 已触发段 2/5=40%）/贡献值均与手算一致（T1 0/6 · T2 6/10 · T3 1.7/5，合计 7.67÷21×10=3.6）、收起可见与展开隐藏、收起高度 193px、全文遍历确认 0 处 `vNNN` 与 0 处未渲染星号、7 项新文案断言、手机端单列且无横向溢出；`cycle2` 43 / `cycle3` 21 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `v770` 24 / `v771` 25 / `v773` 43 / `v774` 29 / `v775` 18 / `v776` 46 / `eqafter` 20 全过（cycle3/v769/v770 共 8 条断言是按旧措辞逐字匹配的，已按新文案更新——所测的实质内容仍在卡片上，只是换了说法）。 |
| v779 | **收起态逐档摘要改版：三张大卡片 → 一行一维度**。v778 那版把三档画成三张等宽大卡，主体是一条**按条数比例**分段的进度条——它既不是得分也不是状态，只是「五条里有两条」，占了最大面积却信息量最低，配上「贡献 6 / 已核实 10 分」这种工程口径的措辞，整体读起来是空的。改为**每档一行**（`.cyc-dim` 由 grid 卡片改为 flex 行）：左侧 T 徽章 + <b>维度名称</b>（决定性 / 结构性 / 行为性）+ 副标题写明这一档到底在测什么（capex 指引与半导体订单 / 融资结构、资金成本与投入产出 / 会计手法与市场行为，此前只有抽象的三个词）；右侧三段固定宽度对齐——**逐条状态点**（一条判据一个圆点，红已触发 / 黄观察中 / 绿未出现 / 空心未填，`title` 带「判据名：状态」），**状态词徽章**（干净 / 初现 / 承压 / 全面触发 / 未核实），**该档得分**「6/10」。状态词刻意按 `该档已得分 ÷ 该档已核实满分` 分档而不是按条数——一条 T1 亮起和三条 T3 亮起在条数上都是「有几条」，在含义上完全不是一回事。`cyclePhase()` 的 `tiers` 新增 `items[]`（逐条 `{zh, st}`）供状态点使用。手机端：隐藏副标题保证「名称 + 状态 + 得分」同一行，状态点换到第二行整行铺开。实测收起态 243px（v778 为 193px、原始单行约 52px），展开态 4730px 不变，桌面手机均无横向溢出。**算法与判定结果仍未变**：满分 21、3.6/10 → 第 4 阶段·金融化、完整度 100%、距 3.5 线 0.15 分。Playwright（`v778.js` 扩到 45 项）：点数 = 判据条数 2/5/5、T2 两红三黄、点上 title 含判据名与状态、三档状态词与得分（0/6 干净 · 6/10 承压 · 1.7/5 承压）逐项对手算、三档之和 7.67÷21×10 = 3.6 与总分一致、手机端副标题隐藏且状态点确实换行。 |
| v780 | **收起态改为逐条列出全部 12 条判据**（用户：「12 个维度每个都写出来并且给出对应的未出现这几个标签，因为是收起的，考虑如何精简化设计」）。v779 把 12 条压成三档、每档只给一个聚合状态词，等于又回到「看不见具体是谁亮了」；现在 **12 条判据一条一个 chip 全部列出**，每条自带 T 档位 + 判据名 + 状态标签（未出现 / 观察中 / 已触发 / 未填），收起状态下不展开就能看清这 3.6 分具体由哪几条构成。**为收起态做的精简**：①`CYCLE_ITEMS` 每条新增 `short` 短名（「AI capex 债务融资占比」→「债务融资占比」、「宽度背离（等权 vs 市值加权）」→「宽度背离」等），完整名退到 `title`；②chip 结构压到三段（`i` 档位 9px mono / `b` 名称 11.5px 带 ellipsis / `u` 状态 pill 9.5px），单条高约 26px；③桌面 4 列 × 3 行、手机 2 列 × 6 行的紧凑网格；④**按档位排序**（2×T1 → 5×T2 → 5×T3），阅读顺序与权重一致，不需要再画分组标题；⑤v779 的三档得分压成标题行右侧一行小计「T1 0/6 · T2 6/10 · T3 1.7/5」——档位信息不丢，但只占一行。脚注保留临界提示与得分走向。实测收起态桌面 227px / 手机 360px（v779 为 243px，v778 三张大卡为 193px 但只有三个聚合数），展开态 4730px 不变，两档均无横向溢出。**算法与判定结果仍未变**：满分 21、3.6/10 → 第 4 阶段·金融化、完整度 100%、距 3.5 线 0.15 分。Playwright（`v778.js` 扩到 50 项）：12 条逐条断言状态（3 已触发 / 5 观察中 / 4 未出现，与展开后的清单同源）、档位排序、短名与 `title` 完整名对应、小计文案与手算一致且三档之和即总分分子、桌面 3 行与手机 6 行的实测行数、收起高度上限。 |
| v781 | **Market 页今日简报的时间戳「从来不变」**（用户报）。查下来是两件事叠在一起，都不是 bug、但合起来让这个时间失去意义：①**「X 分钟前」只在渲染那一刻算一次**——`_briefAgeTag` 是纯字符串，而三张简报卡都只在进入对应页面时渲染一次，页面开着不动，标签就永远停在当时那个数；②**服务端按「北京 09:30 / 21:30」两档缓存**（Redis `trendo:market_brief_bj:<slot>`，TTL 12h），同一档内无论点多少次都返回**同一份**，连 `updatedAt` 都是第一次生成的那个时刻——所以只要不点 ↻ 强制刷新，时间戳在半天之内根本不可能变。**修法**：(a) 时间戳写进 `data-brief-age`，新增每 60 秒跑一次的 `_briefAgeTick()` 统一刷新页面上所有简报卡的「多久之前」（市场日报 / 持仓分析 / 历史回撤三张共用同一套，`_briefAgeLbl` 顺带补齐「天前」档）；(b) 新增 `BRIEF_STALE_MIN = 30`：**进入 Market 页时、以及手动展开卡片时**各检查一次，缓存超过 30 分钟就带 `force=1` 重新生成——时间戳因此跟着「你实际查看的时刻」走，这正是用户要的。**刻意保留的三条边界**：收起状态下不检查（用户没在看，不为它调一次 Claude）；无缓存时仍是「生成简报」按钮、不自动烧 API；过期时**先渲染旧的再后台换新**，网络慢时至少有东西可读。`.brief-age` 从内联样式提为 class。**为什么是 30 分钟**：服务端 12 小时一档是为控 Claude 调用成本，而 `fetchMarketData()` 只在**切到 Market 页**时触发，所以这条规则的上限就是「每 30 分钟最多重生成一次」，改这个数只需动一个常量。Playwright 回归（新增 `v781.js` 25 项）：标签随时间推进而变（不再卡在渲染时刻）、95 分钟旧缓存进页面自动 force 重生成且时间戳变「刚刚」、12 分钟新鲜缓存完全不发请求、收起时 0 次调用且展开后恰好触发 1 次、展开但新鲜时仍 0 次、无缓存时保持手动按钮、手机端同样生效且无横向溢出。 |
| v782 | **阶段周期卡的「阶段转换」改为可收起/展开**（用户要求）。这一节是全年窗口内的历次阶段切换记录，转换多的时候能排到七八行，夹在「色带 + 图例」和「离触发还差多少」之间把卡片拉得很长，而它本身是回看性质的——平时不需要一直摊开。改为 `<details class="mkp-fold" data-mkp-fold="tr">`，**默认收起**，`summary` 直接复用原来的 `.mkp-sub` 排版（中英标题不变），只在前面多一个 `.mkp-fold-arrow` 箭头（展开时 rotate 90°）。**收起态仍要能读出结论**：右侧 `.mkp-filtered` 从单纯的「N 次」扩成「**N 次 · 最近 YYYY-MM-DD**」，不展开也知道有没有新转换、上一次是什么时候；本窗口内没有转换时写「本窗口内无转换」（展开后仍是原有的空态文案，不是空白列表）。**展开状态存 `localStorage.trendo_mkp_tr_open`**——`renderMarket()` 每次进 Market 页都整块重建 DOM，不落盘的话切走再回来就会弹回默认值；新增 `wireMarketFolds(el)` 在渲染后接上 `toggle` 监听，key 由 `data-mkp-fold` 拼出（`trendo_mkp_<name>_open`），以后卡片里再加可折叠小节直接复用这一套，不用再写一遍。CSS 去掉浏览器默认三角（`list-style:none` + `::-webkit-details-marker`），并让收起时 `summary` 不留下边距——下一节自己的 `margin-top` 已经够了。实测收起 34px、展开 150px（3 次转换），手机端同样可点开且无横向溢出。卡片其余部分（色带、VIX 带、图例、离触发还差多少、底部说明）一行未动。Playwright 回归（新增 `v782.js` 28 项）：默认收起且只剩摘要行、摘要含次数与最近日期、点击展开后行数与摘要次数一致、箭头旋转、状态双向落盘、**切到别的页再回来仍保持展开**（覆盖 DOM 重建这条路径）、无转换时的摘要与空态、手机端可点开。 |
| v783 | **「近止损」筛选改为「从入场价回撤 ≥5%」**（用户要求）。此前的口径是 `progressBucket ∈ {Pullback, Near Stop}`，而 **Pullback 覆盖「低于入场价、但还没走到止损一半」的全部情形**——一只只跌了 0.3% 的票也会被收进来，筛出来的列表基本等于「所有在亏的」，跟 chip 上写的「近止损」不是一回事。新增 `window.isNearStopPick(h)`（`data.js`，与 `progressBucket` 同源、同样用 CC 权利金调整后的成本作入场参考）+ `window.NEAR_STOP_DD_PCT = 5`，现持仓与模拟仓的**筛选与计数四处**全部改用它，chip 加 `title` 写明阈值（此前是个隐藏规则）。**顺带修掉一处同屏打架**：Dashboard「总风险敞口」卡的 sub「N 笔近止损」本来按 `progressBucket === "Near Stop"` 算，与 chip 计数是**两个都叫「近止损」却不同口径的数字**，现已统一为 `isNearStopPick`。**明确的取舍（已告知用户）**：止损设得很紧的仓位（如止损距入场仅 3%）可能已经走到止损的 80%、状态徽章显示「近止损」，但回撤不足 5% 因而**不进这个筛选**——徽章描述「位置」（离止损多近，按比例），筛选描述「程度」（跌了多少，按百分比），两者分工不同；要让它们完全一致，把筛选改成 `isNearStopPick(h) || progressBucket(h) === "Near Stop"` 即可（一行）。Playwright 回归（新增 `v783.js` 24 项）：构造 −0.3% / −4.9% / −5.0% / −8% / 盈利 / CC 调整后仅 −4.35% 六种仓位，现持仓与模拟仓均只筛出 −5.0% 与 −8% 两笔且计数一致、边界 −5.0% 取 ≥ 含在内、CC 权利金压低成本后不再达线、「近止盈」筛选与状态徽章均不受影响（FFF 徽章仍是「近止损」但不在筛选内，即上述取舍的实测）、手机端一致无溢出；`v782` 27 / `v781` 25 / `v778` 49 / `v776` 46 / `v775` 18 / `v774` 29 全过。 |
| v784 | **修复「期权页编辑完没保存下来」的真正根因 + 简报改每天一次 + 清掉一个死字段（连带一个真 bug）**。**① 期权编辑被云端悄悄回滚——根因不在期权模块**：Playwright 先复现，发现编辑**确实**写进了 localStorage（`closePremium` 与 `editedAt` 都对），但切一次后台再回前台就被打回原值。查到 `syncOnStartup()` 里那条给全新设备做首次引导的兜底分支：`localTotal === 0 → 无视时间戳直接拉云端`，而 **`localTotal` 只数了股票相关的五个数组**（HOLDINGS / SIM_HOLDINGS / CLOSED_POSITIONS / SIM_PENDING / SIM_CLOSE_PENDING）。于是「只记了期权、没有任何股票持仓」的用户**永远**满足 `localTotal === 0`，每一次 `visibilitychange` 拉取都会用云端旧快照整块盖掉本地——实测连云端 `savedAt` 更旧的情况也照盖不误。同一个盲区还罩着 `SIM_CLOSED` / `WATCHLIST`，即「只有模拟已平仓记录」或「只有自选股」的设备同样中招。修法：把所有会被 `applyCloudData` 整块替换的集合都数进 `localTotal`。**② 顺带堵上推送窗口**：`saveToStorage` 的 `syncPush` 有 2 秒去抖，此前只有 `pagehide` 会提前 flush——但**手机 PWA 切到别的 app 只触发 `visibilitychange`，不一定触发 `pagehide`**，「改完立刻切后台」这条路上的改动根本没进云端。抽出 `_syncFlush()`（sendBeacon），`visibilitychange` 进入隐藏时也调用。**③ 简报自动更新 30 分钟 → 每天一次**（用户要求）：`BRIEF_STALE_MIN` 删除，改为 `_briefStale` 比较**本地自然日**（`toLocaleDateString("sv-SE")`）——同一天内不再重复生成，跨天才带 `force=1`。三条边界不变（收起不检查 / 无缓存保持手动按钮 / 先渲染旧的再后台换新）。**④ 死字段 `h.status` 清理，挖出一个真 bug**：`COLS` 里只有 `progstatus`、从来没有 `status` 列，所以 `desk.js` 的 `case "status"` 分支与 `statusClass()` 是走不到的死代码，`window.STATUS_LABEL` 也无人使用——全部删除。但**同一个字段还被 AI 持仓简报用着**：`sym:pnlPct:rMult:days:status:...` 的第 5 段传的就是 `h.status`，而这个字段**从来没有任何代码写入过**，于是恒为 `"ok"` → 服务端 `statusMap` 渲染成「正常」——**AI 一直被告知每一笔持仓都正常**，近止损和近止盈在它眼里没有区别。改为传真实的 `progressBucket(h)`，服务端 `statusMap` 补上六个档位的中文映射（旧取值保留，老缓存不受影响）。**⑤ CLAUDE.md 与代码对齐**（它是每次开新对话的上下文起点，错的上下文会直接让下一轮做错）：`isUSMarketOpen()` 代码块仍是 v774 之前那个把盘后当开盘的固定 UTC 窗口、`feargreed.js` 仍写着早已删除的 `?mode=rates`、`desk.js` 行数 3800→约 1.7 万、页面结构与 Tab Bar 仍列着已合并的 journal/watchlist、localStorage 键名少了约 20 个且简报缓存写成 `_date` 跨日（实为 `_slot` 北京双档）、Redis 键与 TTL 写错、`combineAxes` 少了 `state`/`emoji`、Holding 字段表仍列着 `status`——逐条更正，并新增两条操作规约：「新增会被云同步整块替换的数组时必须同步 `localTotal`」与云同步时序说明。Playwright 回归（新增 `v784.js` 37 项）：编辑期权 → 切后台 → 回前台三种时序（云端更旧/更新/去抖没到期）下改动全部保住且 `realized` 正确重算为 520、推给云端的也是改后的值；`localTotal` 口径与 `_syncFlush` 接入点的源码断言；简报同日 45 分钟/5 分钟均不重生成、26 小时前（跨天）恰好重生成 1 次；死字段清理与 AI 简报改传档位逐项核对。**自测抓到两个我自己的测试 bug**：`file://` 下页面内 `fetch('desk.js')` 被 CORS 挡掉返回空串，空串上跑 `!/.../` 断言会**假通过**（已改为 Node 侧读盘）；以及场景 5 漏了 `/api/history` mock，`fetchMarketData` 中途失败导致简报根本没初始化、每档都「0 次」假通过。 |
| v785 | **期权页删除模拟子tab + 今日简报展开即刷新 + 周期基线按今天日期载入**（三条用户要求）。**① 期权页只剩实盘**：删掉 `.page-subtab-bar` 与 `#opts-sim-panel`/`#sim-opts-inner`、子tab 切换逻辑、`currentOptMode` 变量，`_activeOpts()` 固定返回 `REAL_OPTIONS`，`renderOptions`/`wireOptions` 的容器 id 写死为 `real-opts-inner`。`_optLiveSyms`/`_optMigrate`/到期结算/轮组回溯等 7 处 `[...SIM_OPTIONS, ...REAL_OPTIONS]` 全部改为只扫实盘——看不见的仓位不该继续拉实时价（v270 的 serverless CPU 教训），也不该在后台被静默结算。**数据不删**：`SIM_OPTIONS` 数组、`trendo_v4_sim_options` 与云同步字段 `simOptions` 原样保留，历史记录还在，只是没有入口了——真要清掉需要一次明确的删除动作，不能顺手做掉。**② 简报「更新时间」跟着展开那一刻走**：新增 `_briefExpandShouldFetch()`，**展开卡片就重新生成**（60 秒内反复收起/展开不重复调用）；卡片本来就展开、直接进 Market 页的那条路仍按 `_briefStale()` 每天最多一次（这条路上用户没主动点任何东西）。收起时一律不调用。**③ 周期系统分析：基线按今天日期载入**。`cycleApplyBaseline()` 的 `rec.at` 从基线自己的调研日期（2026-09-17）改为 `cycToday()`——这个字段回答的是「最后一次有人确认过它」，点按钮就是你今天做的确认动作；读数的出处仍写在每条下方的 `.cyc-base` 里，两者是两回事。按钮文案改为「按今天日期载入基线 · YYYY-MM-DD」，说明里写明**会把复核日期全部记为今天、完整度因此回到 100%、过期提示清零**，并明确点破「按钮本身不会去核实任何东西，只有在你确认这些读数当下仍然成立时才点它」——否则它会被当成「自动更新」，而那正好会把这张表最有价值的东西（过期提醒）变成摆设。确认弹窗同步改写；条数不再写死，按 `CYCLE_BASELINE.items` 实际长度算。顺带把 `cycToday()` 从美东时区改为**本地自然日**：这是季度级人工调研，跟美股交易时段无关，用美东日期会让用户在自己的晚上看到「昨天」。Playwright 回归（新增 `v785.js` 38 项）：期权页桌面/手机两档均确认子tab与模拟面板不在 DOM、只渲染实盘卡片、模拟数据仍在存储与内存里、源码层确认 `currentOptMode` 已删且 `_optLiveSyms` 只扫实盘；简报四种时序（收起不发/展开发一次且时间戳变「刚刚」/60秒内连点不重复/展开态当天进页面不发、跨天发一次）；周期卡按钮文案带今天日期、载入后 11 条复核日期全为今天、过期提示清零、完整度回 100%、留痕。 |
| v786 | **模拟期权数据整体删除**（用户：「期权页模拟的信息都可以删除」）。v785 只拆了 UI、把数据留着；本版按要求把它删干净：`window.SIM_OPTIONS` 全局变量（`data.js`）、`saveLocalOnly`/`loadFromStorage` 里的 `trendo_v4_sim_options` 读写、`_buildSyncPayload` 与 `applyCloudData` 里的 `simOptions` 字段、`syncOnStartup` 的 `localTotal` 计数、以及 `api/data.js` 的种子数据全部移除。**云端那份怎么消失的**：同步 POST 是**整块覆盖**而不是字段合并，所以载荷里不再带 `simOptions` 之后，下一次推送就会把云端 blob 里的这个字段一并替换掉；本地残留则由脚本加载时的一次性 `localStorage.removeItem("trendo_v4_sim_options")` 清掉。顺带把卖出弹窗里 14 处 `simOptionsSym`/`simOptionsStrat` 改名为 `optSellSym`/`optSellStrat`（期权页已经没有「模拟」这回事，留着这个名字会误导），并删掉声明后从未使用的 `simOptionsVisible`。**这是不可逆的**：模拟期权的历史记录不再存在于本地、云端与代码任何一处。Playwright 回归（新增 `v786.js` 21 项）：带着残留数据打开后 localStorage 键被删、`window.SIM_OPTIONS` 已 undefined、实盘期权与卡片不受影响、推送载荷确认不含 `simOptions` 且仍带 `realOptions`；源码层全站清零（含注释外的所有引用、改名后的变量、`localTotal` 只数实盘）；全新设备从**仍带旧 `simOptions` 的云端 blob** 引导时正确无视该字段、不写回本地且无报错。（测试踩到与 v784 同一个坑：切后台走 `navigator.sendBeacon`，Playwright 的 route 拦不到，需在页面里替换它才能断言载荷。） |
| v787 | **周期系统分析：基线「已载入」状态 + 清单按重要程度排序**（两条用户要求）。**①已载入状态**——此前那个「按今天日期载入基线」按钮是个纯动作，点完页面上没有任何地方说明「现在这张表跟基线一不一致」，用户只能自己逐条回忆有没有改过。新增 `cycBaselineStatus()`：逐条比对当前状态与基线推导出的状态（数字项**连数值一起比**——政策利率填 3.00 与 4.00 同为「观察中」，但那不是同一份读数），返回相同/不同条数与最近一次复核日期。按钮旁渲染 `.cyc-apply-state`——全部一致时显示绿色「✓ 已载入 · 复核日期 YYYY-MM-DD」，否则黄色「N/11 条与基线不同」。**不比备注**：备注是用户自己的，载入基线本来就不覆盖它。**按钮不禁用**（已载入时再点仍有意义——把复核日期重新记为今天，完整度回 100%、过期提示清零），改为按钮文案变为「重新按今天日期确认」+ 转灰描边，确认框也换成「只改日期、不改状态」的说法；说明文字分两种情形：已载入时点明「再点只改复核日期」，不一致时点明「既可能是你自己改过，也可能是基线本身更新了」。**②清单按档位排序**——`.cyc-list` 一直按 `CYCLE_ITEMS` 的**声明顺序**渲染（capex(T1) → 折旧(T3) → 半导体(T1) → …），而收起态摘要早就按 `sort((a,b) => a.tier - b.tier)` 排过，两处同一份清单顺序不同；且声明顺序里一条 T3 夹在两条 T1 中间，读下来完全看不出权重梯度。现改为 T1 → T2 → T3 三组，每组带 `.cyc-group` 标题（档位徽章 + 决定性/结构性/行为性 + 该档在测什么 + 「权重 N 分 · M 条」），与收起态摘要同序。Playwright 回归（新增 `v787.js` 42 项）：默认种子下显示「已载入 · 2026-09-17」且按钮转灰改文案；改一条状态 → 「1/11 条与基线不同」，再改一个数字项数值（状态不变）→ 「2/11」；点载入后回到已载入且复核日期为今天、恢复动作写进变更记录；已载入时再点确认框说明「不改变任何状态」、复核日期更新为今天且**不产生留痕噪音**；三个分组顺序与权重文案、12 条判据排序 T1,T1,T2×5,T3×5、每条都落在自己分组下、折旧年限（声明顺序第 2）被正确推到 T3 组；桌面 1400px 与手机 390px 均无横向溢出。 |
| v788 | **已平仓表格新增「平仓日期」列（现持仓 + 模拟仓）+ 修掉 `fmt.date` 的差一天**（用户：「已平仓表格模块也给出平仓的日期」）。**①新增列**——已平仓页签此前能**按**平仓时间排序（`CLOSED_SORTS` 里一直有「平仓时间」、切过去的默认排序就是它），却**看不到**这个日期，只能开抽屉一笔笔看。`COLS` 新增 `{ id:"closedAt", label:"平仓日期", openHide:true }`，插在「数量」与「盈亏」之间；`openHide` 是 `closedHide` 的另一侧（止损止盈在已平仓没意义，平仓日期在持仓中同样没意义），`visTableCols` 一处改动同时覆盖现持仓与模拟仓两张表。排序**零新增代码**：`CLOSED_KEYFN.closedAt` 早就存在，点表头直接生效。分批出场的合并行取最后一次出场日（`mergeClosedForDisplay` 的既有口径），`title` 补「入场 → 平仓 · N 天」整段区间；没有 `closedAt` 的脏记录降级为 `—` 而不是报错。卡片视图同步（同一个模块的另一种视图，信息缺口是同一个）：已平仓卡片的天数行前缀「Sep 20 平仓 · 」，持仓中不变。设置里的列选择器给 `openHide`/`closedHide` 的列各加一个「(仅已平仓)」「(仅持仓中)」小标注，否则勾了没反应会让人以为坏了。手机端已平仓页签 `min-width` 640→730px（`.closed-tab` 类由`renderTable`/`renderSimTable` 切换），多出来的那一列不至于被挤窄。**②顺带修掉一个存在已久的差一天 bug**：`fmt.date` 一直是 `new Date(iso)` 直解，而 `"YYYY-MM-DD"` 会被按 **UTC** 解析，再用本地时区格式化时，美洲负时区整体回退一天——**入场 09-20 的仓位一直显示成 "Sep 19"**（Node 实测确认）。这与 v584 在财报日历上踩的是同一个坑，改为逐字段解析本地自然日，与 `parseLocalDate` 同一套口径。`fmt.date` 的 **11 个调用点全部受益**：抽屉的入场/平仓日期、执行记录、Journal 出场日期、分享卡片的区间、以及本版新增的这一列。Playwright 回归（新增 `v788.js` 54 项，整套在 `TZ=America/New_York` 下跑）：先在 Node 侧确认旧写法确实报 Sep 19，再断言页面显示 Sep 20；持仓中页签无此列且列集不变、已平仓页签列序正确；分批两次出场取 09-18、无 closedAt 降级为 `—` 且不挂 title、title 含完整区间与天数；默认降序 + 点表头翻升降各一次；卡片视图三种记录的文案；列选择器标注与取消勾选后该列消失；手机端 390px 两个页签的 min-width 实测 730/640px 且页面无横向溢出。 |
| v789 | **卡片模式：日期挪到卡片上方，开仓/平仓同一坑位同一样式**（用户：「把出场日期放在卡片的上方…和正在持仓的相同展示」）。v788 把平仓日期加进卡片时图省事塞进了中段 `hc-days` 的文字前缀（「Sep 20 平仓 · 54天」），读起来像临时补丁，且持仓中卡片完全没有对应的日期展示、两种状态不对称。改为在卡片最上方——`.tk .meta`（股票代码/名称所在的头部区块）新增一行 `.hc-meta-date`，**开仓与平仓复用同一个坑位、同一套 CSS**：持仓中显示「入场 Aug 03」，已平仓显示「平仓 Sep 20」，无 closedAt 的旧记录留空、不报错。`hc-days` 相应改回只显示纯天数（如「54天」「28天 · 2次出场」），不再带日期前缀。**这是本版唯一改动**——列表视图（v788 新增的「平仓日期」表格列）与排序逻辑均未受影响。Playwright 回归（新增 `v789.js` 26 项）：持仓中/已平仓两种状态下日期文案、位置（确认在 `hc-top` 内而非 `hc-pnl-row` 中段）、class 一致性、无日期时留空、现持仓与模拟仓两张表、手机端 390px 均验证；`v788.js` 的 2 处旧断言按新结构更新（原断言的是「日期塞进 hc-days」这个被本版替换掉的设计，不是回归）；`closedsort.js` 25 项、`v787.js` 42 项保持通过。 |
| v790 | **卡片模式：已平仓也按日期分组、加小节标题——复用持仓中早就有的那一套**（用户配图指出「是这种样式，日期在卡片的上方」，图中「Aug 28」是卡片外面、独立于卡片的一行小节标题，不是 v789 加在卡片内部的那行）。排查发现这个分组机制在持仓中页签**早就存在**——`renderHoldingsCards`/`renderSimHoldingsCards`一直会把持仓按 `entry` 日期分组、组间插入 `.hc-date-hdr`（如「Aug 28」），组按日期降序排列——只是「已平仓」分支从来是一串不分组的裸卡片，两个页签用了两套不同的展示逻辑。提炼出共用的 `dateGroupedCardsHTML(rows, dateOf, cardHTML)`，持仓中继续按 `entry` 分组，**已平仓现在按 `closedAt` 分组**，同一天平仓的多笔合并在同一个日期标题下；无 `closedAt` 的旧记录归入「—」组，不报错。现持仓与模拟仓两处调用点都替换为这个共用函数，四份几乎相同的分组代码消成一份。**v789 加在卡片内部的「入场/平仓 日期」那一行原样保留**——两层信息并存：卡片外的分组标题回答「这一批是哪天的」，卡片内的日期行回答「这一笔具体是哪天的」，同一天分组里有多笔时后者仍有区分度。**自测抓到一个真冲突**：已平仓页签自带排序下拉（收益率/R倍数/持仓天数…），如果不分青红皂白一律按 closedAt 分组，选「按收益率排序」时会被日期分组打断——组间顺序仍按日期降序，用户要的「整段按收益率排名」被悄悄拆碎在各个日期小组里。修法：分组只在 `sortKey`（现持仓）/`simSortKey`（模拟仓）**等于 "closedAt"**（默认排序，也是切到已平仓页签落地时的状态）才生效；选了其他排序字段就退回不分组的整段列表，原有的「按此字段整体排名」如实兑现。持仓中页签的分组则保持无条件生效——它此前就是这样、且没有暴露排序控件与之冲突。Playwright 回归（新增 `v790.js` 24 项）：持仓中分组不受影响、已平仓默认排序下正确按 closedAt 分组（同日合并/无日期归入「—」/最新日期组在最上面）、卡片内部的 `.hc-meta-date` 保留、**切到「盈亏金额」排序后分组让路、整段按金额排名**、现持仓与模拟仓、手机端 390px 均验证；`v789.js` 26 / `v788.js` 56 / `closedsort.js` 25 / `v787.js` 42 保持通过（`closedsort.js` 首轮测出分组与排序冲突，修完后转绿）。 |
| v791 | **卡片模式：删除卡片内部的入场/平仓日期行**（用户：「现持仓和模拟仓卡片里的入场日期可以删除，因为上方写了已经」）。v789 把日期加进卡片内部（`.tk .meta` 里的 `.hc-meta-date`，「入场 Aug 28」/「平仓 Sep 20」），v790 又在卡片外面补了按日期分组的小节标题（`.hc-date-hdr`，同样写「Aug 28」）——两处显示同一个日期，v790 之后卡片内部那行就是纯冗余。整块删除 `holdingCard()` 里的 `.hc-meta-date`（JS 与配套 CSS），`.meta` 恢复成只有代码+名称两行。**分组标题（v790）与排序让路规则不受影响**——日期依旧只在卡片外显示一次。Playwright 回归（新增 `v791.js` 20 项）：源码层确认 `hc-meta-date` 在 desk.js/index.html 中彻底清零、`dateGroupedCardsHTML` 分组函数仍在；持仓中与已平仓两种状态下卡片外的分组标题（Aug 28/Sep 20）保持显示、卡片内部确认无日期行、`.meta` 只剩 `sym`/`nm` 两个子元素；现持仓与模拟仓、手机端 390px 均验证。`v788.js`/`v790.js` 里断言「卡片内部保留日期」的旧用例已按新设计改为断言「卡片内部不再重复日期」，`v789.js` 整份测的是本版删除的功能，作废不再纳入回归（历史记录保留在仓库里）。 |
| v792 | **抽屉开着时跟随行情实时刷新**（用户问「盈利保护是价格跌破保护价时展示，价格重回之上应该消失吧」）。**先确认：逻辑本来就是这样的**——`isBreach` 在 `ppBlockHTML()` 里每次渲染都按 `h.last < h.ppPrice` 现算，不是一次性锁死的状态；关掉抽屉重开，「已触及」会自己回到「已激活」、⚠️提示消失、保护价标签从 ▼ 翻回 ▲、轴填充回 safe 色——Playwright 实测确认。**但确实有个真 bug**：`fetchPrices()` 只重渲染表格/总结/月度/Analytics，**从不碰打开着的抽屉**，所以抽屉是「打开那一刻的快照」——实测价格从 115 涨到 130 后，表格已经是 $130.00，抽屉里仍然停在 $115.00、仍然挂着「已跌破保护价」的警告。盈利保护受影响最明显，因为它的提示本来就该随价格来去，卡住之后看起来像个撤不掉的警告。**修法**：新增 `syncDrawerLive()` + `_drawerLive`（在 `openDrawer`/`openSimDrawer` 记下当前这笔、`closeDrawer` 清空；已平仓不记——没有实时价这回事），在 `fetchPrices()` 的重渲染块末尾调用。**只就地更新跟价格有关的几块**（现价/涨幅/盈亏/R/level bar/`#pp-block-wrap` 整块重渲染），**不整块重建抽屉**——`openDrawer()` 会重建 innerHTML 并重新 wire，30 秒一次那么干会把用户正在编辑的输入框、BX 的入场/实时页签、滚动位置全冲掉。复用的是抽屉编辑里早已存在、重复了三处的那段 hero+levelBar 就地更新写法。**正在输入 ATR 时跳过 PP 块重渲染**（`document.activeElement?.id !== "drawer-pp-atr"`），否则光标和没填完的数字会被冲掉。Playwright 回归（新增 `v792.js` 31 项）：现持仓抽屉开着不动、价格 115→130 后徽章回「已激活」、⚠️消失、标签 ▼→▲、填充 breach→safe、效率 chip 重算为 75%、现价与涨幅同步；**再跌回 115 提示重新出现**（双向跟随，不是一次性）；模拟仓同样生效；正在输入的 ATR「7.7」与光标都保住而其余部分照常更新；已平仓抽屉无 PP 块且跑一次轮询不报错；手机端一致无溢出。**测试踩到的坑**：Playwright 按「后注册优先」匹配 route，catch-all `**/api/**` 必须先注册，否则会吃掉 `**/api/quote*`——首轮因此误判「表格也没更新」，差点把结论写反。 |
| v793 | **市场日报改为「每天北京 07:30 定时抓取 + 手动 ↻ 无上限」，展开不再触发生成**（用户明确要求这套新规则，取代 v781/v784/v785 那三条客户端自发触发逻辑）。此前有三条路径会调用 Claude 生成一次：展开卡片（60秒内去重）、进 Market 页时若缓存跨自然日（每天一次）、手动 ↻（无限制）——前两条现已**整体删除**：`_briefExpandShouldFetch`/`_briefLastExpandFetch`/`_briefStale` 三个函数全部去掉，展开/收起卡片和进入 Market 页都只是「查看」，不再产生任何请求；只剩两条真正会调用 Claude 的路径：①`vercel.json` 的 Cron（改期），②手动 ↻（本来就是每次强制重生成，天然无上限，未改）。**缓存槽从「北京 09:30/21:30 两档」改为「北京 07:30 为界、一天一槽」**——与新 cron 时刻对齐：新增 `_briefSlotKey()`（07:30 之前仍算「昨天」那个槽，避免 cron 还没跑就被判过期），`_saveBrief`/`_loadBrief` 加 `slotFn` 参数（默认仍是旧的 `_bjSlotKey`，供持仓分析卡片继续用两档缓存，未改）；服务端 `api/market-summary.js` 的 `bjSlotKey()` 同步改为按 07:30 锚定，Redis TTL 43200→93600 秒（~26h，留够跨日边界的余量）。`vercel.json` 的 cron 从 `30 1 * * *`（UTC，=北京 09:30）改为 `30 23 * * *`（UTC 23:30 = 北京次日 07:30，北京无夏令时，偏移恒定）。**「展示的对应时间就是这个」如何达成**：客户端不再自己驱动更新，`initMarketBriefCard` 改为——本地有缓存就先原样渲染（新增 `_loadBriefRaw`，不做槽位匹配，哪怕是隔天的旧数据也先摆出来不空一下）；若缓存的槽位不是当前槽，才发一次 **非强制**（`force` 不设）的探测请求——这次请求命中 Redis 就直接返回 cron 生成的最新版（不烧 Claude），只有 Redis 也没有（cron 还没跑过/失败）时才会退化成现场生成一次，作为合理兜底；时间戳因此天然等于 cron 实际生成的那一刻。**手动刷新无上限**：`.brief-refresh` 点击一直是 `fetchMarketBrief(true, mktCtx)`，跟之前一样没有任何去重/冷却，确认符合要求、未作改动。缓存破坏 v792→v793。Playwright 回归（新增 `v793.js` 17 项）：无缓存只显示生成按钮且不自动调用；有缓存先渲染（不管是否要后台换新）；缓存跨槽时恰好发 1 次非强制请求且换新成功；展开/收起卡片确认 0 次新请求；连点 4 次 ↻ 确认各自触发 1 次 `force=1` 请求（无上限）；`vercel.json`/`market-summary.js` 源码层确认新 cron 时间与 07:30 锚点逻辑；`desk.js` 源码层确认三个旧触发函数已彻底删除。`v781.js`（测的正是被本版删除的「展开即重新生成」「跨天自动重生成」两条旧路径）按预期在场景 1/2/4/5 转红——**整套作废退出回归集**，不再修补（历史记录保留在仓库里，与 v791 对 v789.js 的处理同例）；其余全部无关套件（v784/v785/v792/v790/v791/closedsort/verdict/eqafter/cycle5/v787/v788/v783/v776/v778）复跑全绿，确认无连带回归。 |
| v794 | **周期系统分析：新增第 12 条「AI 资本开支参与广度」替换掉「新估值指标」，档位从 T3(1分) 升为 T2(2分)**（用户讨论后明确要求，并追问"重要程度和计算方式是否要更新"）。**①为什么选它替换、又为什么升档**——`new_metric`（新估值指标）自 v766 起一直是"未出现"，边际价值最低，是 12 条里最适合让位的一条；新条目测的是"头部四五家之外还有没有新买家愿意加码"，这是**可核查的事实**（谁在真金白银投钱），不是能被情绪解释掉的行为信号，因此归入 **T2 结构性**而非沿用被替换条目的 T3——这是本版的核心判断，不是简单同位替换。权重分布因此从 2/5/5（满分21）变为 **2/6/4（满分22）**。**②改权重必须重验**（v761 立的规矩，`enum794.js` 穷举 3¹²=531,441 种组合复核）：新分布下阶段占比与得分分位数几乎不变（第4阶段 22.5%→23.2%，p50 4.44→4.39），**现有 6.0/3.5/1.5 分档线无需调整**。**③条目设计**：`capex_breadth`，三行结构「测什么/去哪看/怎么判」——去哪看指向二线云厂商/neocloud（CoreWeave、Nebius）财报与融资渠道、主权财富基金 AI 基建配置比例、企业级 IT capex 调查；`warn` 明确"靠借头部的钱买头部芯片"这类关联融资算退场信号、不算广度扩大，避免跟 `circular` 那条的判据混淆。**④联网核实的基线（观察中）**：两条相反证据并存——主权财富基金对基建的平均配置从 2022 年约 5% 升到 2025 年约 9%、海湾主权基金是最积极的追加者，广度确实在扩大；但二线云厂商几乎全靠举债扩张、没有头部厂商的现金流护垫，且头部四五家 2026 年资本开支合计约 6,600–6,900 亿美元，仍是其余所有参与者总和的数量级压制——广度在扩、根基却脆弱，故记观察中。**⑤代入当前完整基线**：得分从 3.6/10 变为 **3.7/10**（8.333÷22），仍是**第 4 阶段·金融化**，结论未变。**⑥意外验证到一个已有机制按预期工作**：`cycleSeed()` 本就设计成"逐条补齐"而非"整表补齐一次"（v766 起的设计，为的是老用户也能吃到新增判据）——本版新增条目后测试证实，已经存过数据的老用户设备打开后会自动补上这一条为基线状态，不需要额外写迁移代码。Playwright 回归（新增 `v794.js` 20 项）：12 条判据数不变、参与广度出现且档位 T2、旧条目彻底消失、核实说明含主权基金与二线厂商两组证据、基线默认「观察中」、T1/T2/T3 计数精确为 2/6/4、分档线源码层确认未被误改、完整度 100%、手机端一致。规模较大的两个存量套件因硬编码了旧权重下的具体分值被订正（非退役，逻辑本身仍有效，只是数字随新权重变了）：`v769.js`（10 分制主数字 3.6→3.7、分布 2/5/5→2/6/4、宽度背离场景 4.1→4.2 等 6 处）、`v771.js`（距下一阶段的分差 2.35→2.21 分 / 0.15→0.29 分、tiny 场景补上 `capex_breadth` 的显式 unset 避免被 `cycleSeed()` 自动补位抢走贪心候选、高分场景 7.1→7.2 等）；`v787.js` 两处分组标题的条数文案（"5 条"→"6/4 条"）与排序断言同步更新。全部改动均先跑真实页面核对新数值再回填进断言，未凭手算数字直接下笔。`cycle2` 43 / `cycle3` 21 / `cycle5` 60 / `v768ui` 12 / `v770` 24 / `v773` 43 / `v776` 46 / `v778` 50 / `v781`(已作废) / `v782` 28 / `v783` 24 / `v784` 37 / `v785` 38 / `v786` 21 / `v788` 56 / `v790` 24 / `v791` 20 / `v792` 31 / `v793` 17 / `closedsort` 25 / `verdict` 21 / `eqafter` 22 / `v774` 29 / `v775` 18 全部复跑绿灯。 |
| v795 | **周期系统分析得分走向：区分「标尺调整」与「证据变化」**（用户追问"分数这么越来越多了呢？"，复盘发现这套评分历史上历次分数变化混杂了两类完全不同的原因——真正的证据变化几乎没怎么推动过分数，推动分数的主要是权重结构本身在变：v768→v769 同一批 12 条判据状态一个字没改，仅因把档位从"2/8/2"重分配成"2/5/5"，判定就从第3阶段跳到第4阶段；这次的 v793→v794（new_metric T3→capex_breadth T2）同理，3.6→3.7 也是纯权重再分配。`.cyc-hist` 走向曲线此前把这两类变化画在同一条线上，回看历史容易把"重新称重"误读成"周期风险在上升"）。**修法**：`cyclePhase()` 新增返回 `wAll`——12 条判据**不论填没填**的权重总和，只在新增/删除判据或给已有判据重新分档时才会变，判据状态本身变化不会碰它，是这张表的"量尺签名"；`cycleSnapshot(p)` 把 `wa: p.wAll`一并存进每条历史快照。`cycHistFlag()` 逐条比对相邻快照的 `wa`，不同就标记这一步发生过"标尺调整"；`cycHistHTML()` 据此在对应行加 `⚖ 标尺调整` 标签（title 写出"满分从 X 变为 Y"），窗口内若含任意一次标尺调整，顶部走向摘要下方追加黄色 caveat 提示"这段区间发生过评分口径调整，走向不能整段归因于证据变化"。**老记录兼容**：v795 之前存的快照没有 `wa` 字段，`cycHistFlag()` 对缺字段的相邻对一律不判定（宁可漏报也不误报），不会把历史数据错误地标成"标尺调整"。**判定结果与算法完全未变**：这次纯粹是给已有的得分走向面板加一层归因标注，不影响当前 3.7/10、第4阶段·金融化 的判定。Playwright 回归（新增 `v795.js` 16 项）：wa 相同的相邻快照不标记、wa 不同的恰好标记 1 处且 title 含"满分从 21 变为 22"、caveat 仅在窗口含标尺调整时出现、老记录缺 wa 字段不误报（含"一侧有 wa 一侧没有"的边界）、三条混合场景里证据变化行不标记而标尺调整行标记、手机端一致无溢出、源码层确认当前 2/6/4 结构下 wAll=22。`cycle2` 43 / `cycle3` 21 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `v770` 24 / `v771` 25 / `v773` 43 / `v794` 20 复跑全绿——`wAll` 是新增返回字段，不影响任何既有断言。 |
| v796 | **现持仓/模拟仓抽屉：键盘上下键 + 手机端左右滑动改为按「屏幕上实际显示的顺序」导航**（用户：「现在键盘和手机端的滑动是按照时间来排序的应该是，更新为按照表格顺序来交互」）。**根因**——`_drawerNavList()` 一直有"列表视图走 `<tr>` DOM 顺序"的正确逻辑，但**卡片视图（手机端默认）完全没有对应分支**：找不到 `<tr>` 就直接退回 `mode:"data"`，用 `HOLDINGS`/`SIM_HOLDINGS`/`mergeClosedForDisplay(...)` 的**原始数组顺序**——那基本等价于"插入顺序＝时间顺序"，跟卡片视图实际显示的顺序（持仓中固定按 `entry` 日期降序分组，已平仓页签选了非默认排序时按该字段整体排名）根本不是一回事。键盘处理函数（`document.addEventListener("keydown", ...)`）里还平行维护着一份几乎一样但**独立写死走原始数组**的分支（注释"Card mode — navigate through the data array directly"），跟 `_drawerNavList()` 是两套逻辑、这次修的时候都要照到。**修法**：①`_drawerNavList()` 新增卡片 DOM 兜底——`<tr>` 找不到时改查 `${cardSel} .hc-card`（`cardSel` 为 `#holdings-cards`/`#sim-holdings-cards`），这些卡片自带 `data-sym`/`data-entry`/`data-cost`，DOM 顺序就是排序/筛选/日期分组后真正显示的顺序；只有真的两者都查不到（理论上不该发生）才落到原始数组的 `mode:"data"` 兜底。②键盘上下键的处理**整段重写为直接调用 `_drawerNavList(isSim)`**，删掉了此前那份重复且用错顺序的独立分支——现在列表/卡片两种视图、真实仓/模拟仓，键盘、滑动、抽屉计数器（`updateDrawerNavCounter`）三处消费方全部走同一份顺序判定，不会再出现"滑动对了、键盘错了"这类分叉。`wireDrawerSwipe()`/`updateDrawerNavCounter()` 本身不用改——它们早就是通用地读 `nav.trs`，之前只是 `_drawerNavList()` 喂给它们的卡片视图数据顺序不对，这次把喂料源头修对，两个消费方自动跟着修好。Playwright 回归（新增 `v796.js` 14 项）：故意乱序插入持仓（AAA 09-01 最早 → BBB 09-20 最新 → CCC 09-10 中间，插入顺序 AAA,BBB,CCC），验证卡片按入场日期降序显示为 BBB,CCC,AAA；键盘 ArrowDown 从 BBB 依次到 CCC→AAA→回绕 BBB（而不是插入顺序会给出的 BBB→AAA→CCC），ArrowUp 反向验证；手机端触摸滑动（`Touch`+`TouchEvent` 合成事件）同样按 BBB→CCC 走；模拟仓复现同一场景；源码层确认键盘处理已改为复用 `_drawerNavList()`、旧的独立数组分支已删除。`v792` 31 / `v790` 24 / `v791` 20 / `closedsort` 25 / `v788` 56 全过（`v789.js` 1 项预期失败——测的是 v791 已删除的功能，与本次改动无关，早在 v791 就已作废退出回归集）。 |
| v797 | **模型选股：修复批次头部"N周"标签把"真的走满 N 周"和"一个检查点都没到"显示成同一句话的 bug + 补上此前完全没有文档的这块功能**（用户：「每周卡片是不是有bug…最早那周标签写的2周，然后第二批写的是1周已完成，第三批写的2周，这里是啥意思？」）。**①先解释顶部六张卡片**（用户第一问）：那六张卡是 `MP_CHECKPOINTS` 的**六个持有期**（1/2/4/6/8/12 周），不是六批股票；每张卡都汇总**全部**已录批次里"活过这个持有期"的那些，回答"选出来的股票拿 N 周平均比 VOO 多赚多少"——代码里其实已经有 `.mp-stats-hint` 说明这件事，只是容易被当套话跳过，本版把这段解释也写进了 CLAUDE.md 的新增「模型选股」小节。**②真 bug（用户第二问）**——`mpHeadlineKey(c)` 决定每批折叠卡头部该显示哪个持有期：批次一个检查点都没走完（刚录入当天，`done.length === 0`）时，旧代码 `return MP_PRIMARY` 把"2 周"当占位符返回，跟"真的已经走满 2 周（主口径）"命中的是**同一个返回值**，两种状态在头部标签上显示成完全相同的"2 周"文本，唯一的区别只在下面的等权/VOO/超额三个数字是不是全是"—"——用户口中"最早那周 2周、第二批 1周已完成、第三批又是 2周"正是这个现象：第三批（最新录入、还没等到第一个检查点）被误显示成跟第一批（真的完成了2周）一样的"2周"。**修法**：`mpHeadlineKey` 零数据时改返回 `null`，调用方新增第三个分支——`hk == null` 时显示**"不足 1 周"**（`title`："还没有任何持有期走满，最短的 1 周检查点也还没到"），彻底跟"2 周"（真完成）、"N 周 已完成"（部分完成）区分开，三种状态三句不同的话。`hzGrid()`（展开后的六格明细）不受影响，那里每个持有期本来就独立判断、未到就显示 `—`，没有这个歧义。Playwright 回归（新增 `v797.js` 17 项）：构造三种真实场景（真走满2周/只走满1周/零检查点）验证三句标签互不相同、`title` 各自正确、零数据批次三个数字全"—"而真完成批次有真实数字、手机端一致无溢出、空态不受影响、源码层确认旧的"零数据借用主口径"回退已删除。这是 `MODEL_PICKS` 功能自 CLAUDE.md 建档以来第一次被记录在案，本版顺带把整套机制（数据结构/入场价来源/检查点冻结规则/六卡与批次头两层展示的关系）写进了新增的「模型选股」章节。 |
| v798 | **模型选股批次头部标签进一步简化：只给周数，去掉 v797 加的说明文字**（用户对 v797 的直接反馈：「标签的话还是就给出对应的几周就行，其他的不用写」）。v797 为了把"真的走满 N 周"和"一个检查点都没到"两种此前撞在一起的状态区分开，加了三套不同措辞（`"2 周"`/`"N 周 已完成"`/`"不足 1 周"`）+ 对应 `title` 说明——问题解决了，但读起来比需要的啰嗦。改法更简单：`hWeeks` 零数据时不再是 `null`（此前用来触发"不足 1 周"文案），改为 `0`，标签统一渲染成纯 `${hWeeks} 周`，不带后缀也不带 `title`。**三态区分依然成立、且更直接**——"0 周"/"1 周"/"2 周" 三个数字本身互不相同，不需要额外文字再解释一遍状态，v797 要解决的"零数据 vs 真完成显示成同一句话"的问题不会走回头路。CLAUDE.md「模型选股」章节的头部标签小节同步改写。Playwright 回归（新增 `v798.js` 20 项，取代 `v797.js`）：三种场景标签分别为 "0 周"/"1 周"/"2 周" 且互不相同、三者均不带 `title`、零数据批次三个指标仍全 "—"、真完成批次有真实数字、手机端 390px 一致无溢出、空态不受影响、源码层确认 v797 的三套措辞与 `null` 占位符已彻底删除。`v795.js` 16 / `v796.js` 14 保持通过。 |
| v799 | **Market 页新增「建议走向」卡片（`mkAdviceHTML`）——综合建议的逐日回放色带**（用户讨论后选定做成独立模块，而不是并进阶段周期卡）。**①关键发现：不用攒快照，数据一直都在**——我最初设想的是"每天存一条慢慢攒"，那方案有两个硬伤（只有上线后才有数据、用户不开 app 的那些天断档）。查下来发现 `combineAxes` 的每个输入都能逐日重算：方向轴/风险容量轴本来就在 `buildPhaseHistory` 里逐日算了，RSI、`vixTrend`、`vix60Max` 都是 VOO/VIX 历史的派生值（此前只是**只算了最新一天**），**唯一看似缺口的 FGI 其实也在手上**——`api/feargreed.js` 请求的 CNN 端点叫 `graphdata`，它本来就是给官网那条一年期曲线供数的，响应里一直带着 `fear_and_greed_historical.data`，而代理只取了今天和昨天两个数、把整段历史丢掉了。所以零新数据源、零新 serverless 函数（Hobby 那 12 个的限制不受影响）、零额外请求。**②新增 `calcRSISeries`**（与 `calcEMASeries` 对 `calcEMA` 同样的关系）：**刻意逐点复刻 `calcRSI`，包括它"seed 之后从 period+1 起步、跳过 `closes[period]` 那根 bar"这个跟教科书 RSI 差一根 bar 的细节**——回放的最后一格必须等于卡片上现在显示的 RSI，两套数字对不上是用户看得见的 bug，跟教科书差一根 bar 是看不见的、而且全站一致。测试逐点比对 55 个采样点确认零偏差。**③`combineAxes` 新增稳定 `id`**（defense/trim/cooldown/accumulate/scale/hold/normal）供色带分段——`headline` 是给人读的文案、v538→v560 之间改过好几版，拿它当分段键会让文案一改历史就碎成两段。**④刻意不做的三件事，都如实印在卡片上**：用**今天的规则**跑历史，所以它是"当时若用现在这套规则会给什么建议"、**不是当时页面上真的显示过什么**；覆盖范围 = FGI 历史（约一年）∩ EMA200 预热（200 个交易日），按**实际跨度**报数而不是笼统写"近一年"；FGI/VIX 缺口用**前值**补（那是它们当天的真实状态，不引入 look-ahead），序列开始之前没有前值可补的那些天直接不回放，FGI 整个拿不到就明说"无法回放"并列出缺什么——**绝不用今天的 FGI 回填历史**，那会造出一条看着完整、实则虚构的线。**⑤关于抖动（`buildPhaseHistory` 顶部注释早就否决过"用综合状态画色带"）**：那个否决针对的是用它**定义市场阶段的边界**，至今成立，所以阶段周期卡仍然只由方向轴定义；这张卡回答的是另一个问题——这条建议是什么时候变成现在这样的，抖动因此是要如实呈现的属性、不是要消除的东西。色带**逐日照画不做平滑**，只有转换列表按 `ADVICE_MIN_SEG`(3) 折叠短段，且把折叠掉的次数直接报在摘要行（"146 次切换 · 135 次短于 3 日未列出"）。外网在本环境不可达、拿不到真实数据实测碎片化程度，所以改为**把实际次数印在卡片上让真实数据自己回答**。**压力实测**（病态构造：方向/风险轴全程不动，只让 FGI 精确地每天在 59/61 之间跳、且价格震荡把 RSI 压在中性区使 FGI 成为唯一翻转来源）：201 个交易日 → 147 段、146 次切换，而切换列表仍只列 11 条、卡片高度 302px 没被撑爆，图例的占比（保持持仓 64% · 正常配置 20% · 分批参与 16%）在色带碎成条纹时接管了"主要待在哪个状态"这个问题——最坏情况下卡片依然可读。**⑥复用**：与 `buildPhaseHistory` 同构的返回结构，因此直接套用 `.mkp-bars`/`.mkp-ribbon`/`.mkp-seg`/`.mkp-ticks`/`.mkp-legend`/`.mkp-fold`/`.mkp-tr` 整套 CSS，零新增布局；折叠状态走 `wireMarketFolds` 已有的通用机制（`data-mkp-fold="adv"` → `trendo_mkp_adv_open`），不用再写一遍。图例顺带带上每态天数与占比——色带看得出形状、看不出占比，而占比恰恰是最容易被问到的。Playwright 回归（新增 `v799.js` 54 项）：`calcRSISeries` 逐点一致性、色带分段/各段天数之和 = 头部总数/不超过 252 天窗口、图例占比合计 100%、**回放确实用当天 FGI 而非今天的值回填**（今天传 fg=50，早期 FGI=80 的那段仍正确回放出"止盈"）、切换列表不含短于 3 日的段且每条都指名翻转的轴、折叠状态落盘且跨页重建后保持、FGI 缺失时优雅降级且不连累综合建议横幅与阶段周期色带、手机端 390px 无溢出、抖动压力测试 7 项、源码层接线。`v782` 27 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 复跑全绿。**顺带订正一个与本版无关的陈旧套件**：`cycle5.js` 跑出 7 项红灯，用 `git stash` 对照确认**改动前同样是 53/7**——是 v794 把 `new_metric`(T3/1分/未出现) 换成 `capex_breadth`(T2/2分/观察中)、满分 21→22、得分 3.6→3.7 时只更新了 `v769`/`v771`/`v787`、漏掉了 cycle5，产品是对的、断言过期了。按新口径订正（权重和 7.67→8.33、分母 21→22、3.6→3.7、宽度背离点亮 4.1→4.2），另有一条连带变化值得记下：**换权重后得分 3.79 距 3.5 线 0.29 分，已超过 ±0.2 的临界阈值，因此不再标临界提示**——v769 起那个"阶段贴着分档线"的状态在 v794 就已经解除了，只是没人注意到。订正后 60/0，与 v794 记录的项数一致。 |
| v800 | **建议走向卡：加状态说明列表 + 窗口 252→200 个交易日 + 补齐与下方模块的间距**（用户反馈：「每个状态是啥意思不太懂，并且可以使用200个交易日的来展示，不然信息太多手机端的也太密，这里和下方模块的间隔给出」）。**①状态说明**——v799 的图例只有颜色圆点+天数+占比，"防守""止盈""兑现"这些标题此前只在色带 hover 的 `title` 里才有解释，手机端根本摸不到。新增 `.mkp-advice-defs`：`buildAdviceHistory` 的 `day` 对象里补一个 `detail` 字段（取自 `combineAxes` 返回值，跟横幅、色带 tooltip 用的是同一份措辞，不是另造文案），渲染时按 tally 分组、**只列这段窗口里实际出现过的状态**（不是把全部 7 种可能状态列一遍——没出现过的跟当前无关，列出来只增加要读的行数），每条给「名称 + state（为什么）+ detail（怎么做）」三段。**②窗口收窄**——`ADVICE_SESSIONS` 252→200，不再跟阶段周期同窗口：那张卡只有 3 态、段落天生少，这张卡最多 7 态、压力测试一年能碎到 147 段，窗口越长手机端色带/图例/说明列表就越密；200 个交易日（约 10 个月）是"看得出走向"与"手机端读得下去"之间的折中。空态提示与底部 `.mkp-note` 同步改为报出 `${ADVICE_SESSIONS}` 个交易日（约几个月），不再是写死的数字。**③模块间距**——查出真根因：`.mkt-card` 单独使用（不在 `.mkt-row` 的 grid 里）时本身不带 `margin-bottom`，阶段周期卡是因为额外有 `.mkt-phase{margin-bottom:20px}` 这条规则才有间隔，v799 加这张卡时漏了对应的 `.mkt-advice` 规则，导致卡片跟下方 VIX/VXN 那一排是零间距贴着的。补上 `.mkt-advice{margin-bottom:20px}`，与阶段周期同款。**④手机端排版**——`.mkp-advice-def` 桌面端是「圆点+名称+state+detail」一行三列固定宽度对齐，手机端改用 `grid-template-areas` 纵向堆叠（名称一行，state/detail 各自一行），横向挤在 390px 里三段会互相重叠。Playwright 回归（新增 `v800.js`，在 `v799.js` 基础上订正窗口断言并新增场景 10/11，共 62 项）：窗口确认不超过 200 个交易日、说明列表条数与图例状态数一致（只列出现过的）、内容与 `combineAxes` 的 `state`/`detail` 逐字核对、与下方模块间距 ≥15px（实测 20px）、手机端「为什么」文字换行不与名称同行挤压、手机端无横向溢出；`v782` 27 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 / `cycle5` 60 复跑全绿。 |
| v801 | **「建议走向」更名为「周期分析 · Cycle Analysis」+ 状态说明改为可收起 + 移到阶段周期正上方**（用户三条要求）。**①更名**——卡片标题从"建议走向 · Advice History"改为"周期分析 · Cycle Analysis"。**注意**：Market 页另有一张人工季度判据清单叫「周期系统分析 · CYCLE SYSTEM」（`renderCycleCard`，v760 起），跟这张自动回放的卡片名字很接近但是两个完全不同的模块——这是用户指定的命名，已在 CLAUDE.md 里特别标注，避免以后改错卡。**②状态说明改为可收起**——v800 新增的 `.mkp-advice-defs`（"是什么/为什么/怎么做"三段列表）此前是常驻展示，收进 `<details class="mkp-fold" data-mkp-fold="adv-defs">`，**默认收起**，折叠时只留「N 种状态」摘要行；跟卡片里原有的"建议切换" fold（`data-mkp-fold="adv"`）是两个**各自独立**的折叠小节，各自的 `localStorage` key（`trendo_mkp_adv-defs_open` / `trendo_mkp_adv_open`）互不联动，展开一个不会带动另一个。展开后的列表排版同步对齐——从裸列表改为套用"建议切换"的 `.mkp-trs` 同款带边框盒子（`border+radius+overflow:hidden`，逐行 `border-top` 分隔+隔行浅底色），两个折叠小节现在是同一套排版语言，不再是常驻列表和带框列表拼在一起的两套样式。**③位置**——`renderMarket` 里 `mkAdviceHTML(advice)` 从"综合建议横幅正下方"挪到紧邻在 `mkPhaseHTML(...)` **之前**，VIX/VXN 指标行退回综合建议横幅下方；两张回放色带卡（周期分析+阶段周期）现在挨在一起，方便对照着读同一段时间窗口。**排查记录**：确认新 fold 默认关闭态下量出的子元素坐标属实——这个环境的 Chromium 对未展开的 `<details>` 内容仍正常参与布局（`getBoundingClientRect()` 非零、`getComputedStyle().display` 报 `block`），跟 v762 记录的现象一致，判断"是否真的收起"必须量 `<details>` 元素本身、不能拿子元素坐标当证据；本版测试因此复用 `localStorage` 落盘状态与 `.open` 属性做真正的收起判定，不依赖子元素坐标。Playwright 回归（新增 `v801.js`，在 `v800.js` 基础上更新标题断言+新增场景 12/13，共 69 项）：卡片标题含「周期分析」、新 fold 默认收起且摘要行写明状态种数、展开后独立落盘且不联动「建议切换」fold、`mkt-advice` 与 `mkt-phase` 在 DOM 中紧邻相接（中间无其他模块）；`v782` 27 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 / `cycle5` 60 复跑全绿。`v800.js` 里断言旧标题「建议走向」与旧 `.mkp-filtered` 单选择器（现在页面里有两个同类节点，需要按所属的 details 区分）的 3 处断言已按新结构更新，其余逻辑不变、不作废——所以延续为 `v801.js`，不单独留一份旧套件。 |
| v802 | **周期分析卡：头部文案强制与顶部「综合建议」横幅一致 + 状态说明改为单行格式**（用户两条要求：「这里的状态和顶部的状态逻辑和文案这些需要完全能对上」+「状态的展开详解可以把文案做成一排的格式」）。**①头部对齐横幅**——排查发现此前卡片头部（`.mkp-now`/`.mkp-axis-now`）直接展示 `ah.current`，那是**纯粹用已收盘的历史 K 线回放**出来的最后一段；而顶部横幅用的是**盘中实时价**（`vooLive`）算出的 `axes.combined`，FGI 更是两个不同来源（横幅用 `/api/feargreed` 的 `score` 今天读数，回放用 `history` 里逐日的历史值，且 History 端点可能压根不含"今天"）——收盘前两者不同步是常态，此前卡片会显示一句跟顶部横幅文案对不上的状态，读者会当成"两处算出了不一样的结论"，而不是"同一套规则、只是数据时点不同"。修法：`mkAdviceHTML(ah, live)` 新增第二参数，调用处传 `axes.combined`（跟横幅同一个对象），头部统一显示 `live`（没有才退回 `ah.current` 兜底），保证文案逐字一致；`live.id !== ah.current.id` 时追加 `.mkp-pending` 提示条，跟阶段周期卡的 `pending` 机制同一个模式（"按当前三轴规则已进入 X —— 下方色带只画已收盘的交易日，这一笔要等收盘才计入"），如实说明色带暂时没画上这一天、不是算错了。**状态说明清单联动**：若 `live` 的状态还没进过历史色带的统计，把它的定义插到清单最前面（`defsSource`），保证展开说明时头部正在显示的那句话一定能在清单里找到解释。**②单行格式**——`.mkp-advice-def` 从"圆点+名称+state+detail"三列/三行的分栏布局，改为单行连续文字「圆点 + `<b>名称</b>` · 为什么 — 怎么做」，`display:grid` 改 `display:flex`，桌面/手机同一套排版，文字多就自然折行；手机端此前专门写的 `grid-template-areas` 纵向堆叠规则整段删除，不需要再维护两套布局。**自测抓到一个真陷阱**：第一版验证头部对齐的测试沿用了全套件共享的合成数据集，结果末尾恰好跌破 EMA200（方向轴=防守），而 `combineAxes` 的防守分支在检查情绪之前就直接短路返回——同一份数据把 FGI 从 50 改到 90，头部文案纹丝不动，一度误判"改动没生效"；排查后发现是数据集选错了（防守是最高优先级闸门），另起一份方向轴全程顺风的独立小数据集才测出真实差异。Playwright 回归（`v802.js`，在 `v801.js` 基础上重写场景 10/11 并新增场景 14/15，共 74 项）：单行格式断言（`名称 · 为什么 — 怎么做`正则匹配）、桌面手机同一套 `display:flex` 不再切换网格、FGI 历史值与今天读数刻意不同时头部与横幅逐字一致、pending 提示正确出现、状态说明清单能对上头部正在显示的状态；`v782` 27 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 / `cycle5` 60 复跑全绿。 |
| v803 | **「兑现」与「止盈」颜色区分 + 阶段周期卡窗口同步改为 200 个交易日 + 一并修掉一个死参数**（用户两条要求：「综合建议模块的状态是否有兑现这个状态？并且兑现和止盈需要做颜色区分」+「阶段周期模块也使用200个交易日，并且计算逻辑这些都一起更新」）。**①「兑现」确实存在**——`combineAxes` 的 `sent.tilt === "cooldown"` 分支，headline 是"兑现"，测的是"VIX 从 60 日内的高点(>30)回落到 <20"这种恐慌降温后了结利润的场景，跟"止盈"（`sent.tilt === "trim"`，FGI/RSI 过热触发的主动减仓）是两个不同分支、不同触发条件、不同紧迫程度，但此前两者的 `color` 字段都写的 `var(--orange)`——横幅、色带、图例、周期分析卡的状态说明四处都读不出区别，读者只能靠文字辨认。改 `cooldown` 为调色板里另一个未被 `combineAxes` 占用的色相 `var(--blue)`（`getSentimentAxis` 里同名的情绪轴状态一并改色，否则第三张"情绪"轴卡片会跟横幅对不上颜色），emoji 从 🟠 改 🔷（原先跟"分批参与"的 🔵 也很像，现在形状也区分开）。**②阶段周期卡窗口改回 200**——v800 曾把周期分析卡的窗口从 252 单独收窄到 200、不强求跟阶段周期同窗口，理由是周期分析最多 7 态、段数天生更碎；但 v801 把两张卡挪到相邻位置后，"挨在一起却看不同时间段"反而更容易读错。`buildPhaseHistory` 上方的 `PHASE_SESSIONS` 常量同步改成 200（两个常量独立定义、约定保持同一个值，代码注释互相指向对方，改一个记得改另一个）。**③顺带查出并修掉一个死参数**——`mkPhaseHTML(ph, axes, scope, pending, settledDate)` 的第三个参数 `scope`（`fetchMarketData` 里算出的"近一年"/"近 N 个交易日"文案）**从函数定义起就从未在模板里被引用过**，调用方每次都在算一个永远不会显示的字符串，卡片头部的 `.mkp-scope` 一直只显示裸交易日数（`${total} 个交易日`），从没显示过起止日期。既然要顺手更新这块的计算逻辑，一并修了：改用 `buildPhaseHistory` 早就在返回的 `ph.span.from/to`，跟周期分析卡 `.mkp-scope` 的格式（`YYYY-MM-DD → YYYY-MM-DD · N 个交易日`）统一，`scope` 参数与 `fetchMarketData` 里的死代码 `phaseScope` 变量一并删除。Playwright 回归（新增 `v803.js` 19 项）：源码层确认 `trim` 仍是 orange、`cooldown` 的两处定义（`combineAxes`+`getSentimentAxis`）都改成 blue 且互不相同、emoji 与 `scale` 不再撞色；两个 CSS token 在当前主题下渲染值确实不同；阶段周期与周期分析两卡在同一份数据下算出同样长的窗口（≤200）且源码确认 `PHASE_SESSIONS = 200`；阶段周期卡头部显示真实起止日期而非"近一年"、死代码 `phaseScope`/`scope` 参数确认已清除、调用点同步更新；手机端两张卡新头部文案均无横向溢出、无 JS 报错。`v782` 27（阶段周期卡"阶段转换"折叠机制不受影响）/ `v802` 74 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 / `cycle5` 60 复跑全绿。 |
| v804 | **「正常配置」与「布局」颜色区分 + 周期分析卡新增「全部状态与规则」参考**（用户两条要求：「正常配置和布局颜色给出区分」+「在这里给出每个阶段的定义和规则可以」）。**①颜色区分**——排查 `combineAxes` 全部 7 档颜色时发现 `accumulate`(布局) 与 `normal`(正常配置) 同样共用 `var(--up)` + 🟢，跟 v803 刚修过的"止盈/兑现"是同一类问题，只是没有那么显眼（不会同时出现在同一句话里，但两者出现在色带/图例上时颜色相同，读不出这段时间到底是"恐慌区主动买入"还是"顺风区默认基线"）。改 `normal` 为调色板里唯一还没被 `combineAxes` 占用的中性色 `var(--neutral)`（灰）+ emoji ⚪——语义上也贴切，"正常配置"本来就是没有特殊信号、按计划走，用中性色比再借一个方向色更不容易和其余 6 个状态混淆；`accumulate` 保留 `var(--up)` + 🟢（它是恐慌区主动买入的看多信号，绿色语义没问题）。`normal` 是 `combineAxes` 的默认兜底分支（不对应 `getSentimentAxis` 里任何一个单一 `id`），因此这次不需要像 v803 的 `cooldown` 那样再同步改一遍情绪轴卡片。**②新增「全部状态与规则」**——「状态说明」（v800）刻意只列窗口里出现过的状态，没有地方能查到 7 种状态完整的判定条件。新增 `ADVICE_RULES` 常量（与 `combineAxes` 函数体分开维护，一份判断逻辑一份人读文案，**改 `combineAxes` 任何一条分支时要同步这张表**，代码注释里已互相提醒），按优先级顺序列出全部 7 条，每条比"状态说明"多一个 `cond` 字段（触发条件的文字版，如防守="方向轴逆风：50/200 日均线死叉，或价格跌破 200 日均线"）。渲染为第三个独立折叠块 `<details data-mkp-fold="adv-rules">`「全部状态与规则 · All States & Rules」（默认收起，`localStorage` key `trendo_mkp_adv-rules_open`，与"状态说明""建议切换"各自独立互不联动），复用 `.mkp-advice-defs`/`.mkp-advice-def` 同一套单行排版，命中当前状态（`t.id === now.id`）的那一行加高亮背景 `.mkp-rule-now` + 「当前」徽章 `.mkp-rule-tag`，一眼能看出现在落在 7 条规则里的哪一条。列表开头带判定顺序说明，防止被读成互斥并列条件（实际是短路判断，方向逆风一票否决，其余按情绪信号优先级从上到下，"正常配置"是"以上都不满足"的兜底而非独立触发条件）。Playwright 回归（新增 `v804.js` 26 项）：源码层确认两处颜色/emoji 不再重复、`--up`/`--neutral` 渲染值确实不同、规则列表 7 条且顺序=优先级顺序、每条都带触发条件文字、当前状态高亮且徽章仅出现一次、独立折叠状态落盘且跨页保持、与另两个小节互不联动、手机端可展开且无横向溢出无报错。`v782` 27 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 / `cycle5` 60 / `v803` 19 / `v802` 74 复跑全绿；`v801.js`（其场景 10/11 测的 `.mkp-advice-def-name/-state/-detail` 选择器在 v802 改为单行格式 `.mkp-advice-def-line` 时已被替换，属于 v802 引入时就该退役、本次核查时才发现仍留在回归列表里的旧套件）确认与本次改动无关，其现行有效版本是 `v802.js`，后续回归改以 `v802.js` 为准、不再运行 `v801.js`。 |
| v805 | **周期分析卡颜色与综合建议对齐（结构性核实）+「正常配置」改浅蓝色 + 删除「状态说明」小节 + 「阶段周期」更名「VOO 和 VIX周期」**（用户四条要求）。**①颜色对齐**——核实结论：`combineAxes` 返回对象的 `color`/`emoji` 字段是**唯一**定义来源，顶部综合建议横幅（`mkAxesHTML`）与周期分析卡的色带/图例/全部状态与规则（`mkAdviceHTML`）全部直接读同一个对象，因此"颜色对齐"是**结构性保证**——本版没有另建一份映射表去同步，只是在改 `normal` 颜色时确认了这一点仍然成立。**②「正常配置」改浅蓝色**——v804 当时用的是中性灰 `var(--neutral)`，用户这次明确要浅蓝色：新增调色板 token `var(--skyblue)`（`oklch(0.82 0.08 225)`，比既有 `var(--blue)` 更淡更亮，两者拉开区分度——`var(--blue)` 已被 v803 的 `cooldown`(兑现) 占用，不能复用），`combineAxes` 与 `ADVICE_RULES` 参考表两处同步改色，emoji 同步从 ⚪ 改为 🔹（与"兑现"的 🔷、"分批参与"的 🔵 都不撞形）。**③删除「状态说明」**——v800 新增、v801 改可收起、v802 改单行格式的那个折叠小节（`data-mkp-fold="adv-defs"`，只列窗口内出现过的状态）整块删除：v804 新增的「全部状态与规则」已经覆盖同样的信息（7 种状态全列，还多一层判定条件），两份重复清单没必要都留，用户明确要求删掉。`localStorage` key `trendo_mkp_adv-defs_open` 随之作废；`pendingMismatch`/`live`/`tallyList` 等底层变量仍在用（头部对齐、legend、"全部状态与规则"高亮都要用），只删了这一段渲染与它专属的 `defsSource`/`defsMeta` 计算。**④「阶段周期」更名**——卡片标题 `atitle("阶段周期", "Market Cycle")` 两处（空数据兜底 + 正常渲染）改为 `atitle("VOO 和 VIX周期", "VOO & VIX Cycle")`；`.mkt-phase`/`mkPhaseHTML`/`PHASE_SESSIONS`/`buildPhaseHistory` 等内部函数名/类名/常量名保留不变（它们是代码架构的内部标识，不是用户可见文案，重命名它们只会增加改动面而不产生任何用户可见收益）。Playwright 回归（新增 `v805.js` 19 项）：源码层确认 `normal` 与 `ADVICE_RULES` 参考表两处颜色/emoji 同步为 `var(--skyblue)`/🔹；`--skyblue` 与 `--up`/`--blue` 渲染值均不同；周期分析卡头部圆点有渲染颜色（对齐关系已由源码单一来源保证，此处只做存在性检查）；DOM 层确认 `adv-defs` 折叠块与"状态说明"字样均已消失，"全部状态与规则"和"建议切换"仍在，源码层确认 `trendo_mkp_adv-defs_open` 引用清零；阶段周期卡标题含新中英文、不再出现旧标题；手机端同样验证，无横向溢出无报错。`v782` 27 / `v793` 17 / `v795` 16 / `v796` 14 / `v798` 20 / `v787` 42 / `v792` 32 / `v794` 20 / `cycle5` 60 / `v803` 19 复跑全绿。**两套件确认作废退出回归集**：`v804.js`（场景1"正常配置改 var(--neutral)"与场景5"状态说明不受联动影响"，测的正是本版改掉的两处，2/26 转红，其余 24 项仍反映未变的逻辑）；`v802.js`（场景10"状态说明单行格式"与场景12"状态说明可收起"，测的是本版删除的整块小节，5/74 转红并在场景 12 尝试点击已不存在的元素而崩溃，其余 69 项——包括核心的头部/横幅文案一致性逻辑——仍然有效），后续回归改以 `v805.js` 为准，`v801.js`/`v804.js`/`v802.js` 三套历史记录保留在仓库里、不再运行。 |
| v806 | **盈利保护计算审计与修正 + 评级追踪行顺序 + 启动时重算派生字段**（用户：「验证抽屉里的盈利保护价格模块的整体计算逻辑是否正确」「实时评级每次更新的时候，等级变化的 icon 放在等级和做多做空后方，顺序为 等级 做多做空 等级变化」）。**①盈利保护审计结论：公式本身（入场价 + 60% MFE、2×ATR 激活、跌破即触发、轴=出场效率、45% 低效线）正确，但有三处实现 bug**：(a) **峰值与保护价会脱节**——MFE 每次现算、`ppPrice` 却单独只升不降；`last`（盘中实时价）计入 MFE，盘中冲高后回落，或 crypto（`fetchPeakPrices` 跳过 crypto、只靠短 `spark` 窗口）旧高点滚出窗口，显示的峰值缩回而保护价留在原位——卡片上「峰值 $130 · 保护价 $124」不满足它自己写的「入场价 + 60% MFE」，轴上保护价线也跑到 80%；(b) **改成本（加仓/编辑入场）不重算**——摊低成本后棘轮留着旧成本下算出的保护价；(c) **改 ATR 不重新判定激活**——`ppActive` 一旦为 true 永久锁住，把 ATR 调大后仍显示「已激活」。**修法**：保护峰值改为单调、落盘的 `h.ppPeak`，`mfe`/`ppActive`/`ppPrice` 全部由它推导（`ppPrice = cost + PP_KEEP×mfe`，不再单独棘轮，两者恒满足 60% 关系）；新增 `h.ppBasis = cost|ATR`，变了就从零重算；旧数据（有 `ppPrice` 无 `ppBasis`）首次按 `cost + (ppPrice−cost)/0.6` 反推峰值，**升级不降低已有保护价**。抽屉峰值来源标注新增「含实时高点」。清空 ATR 时一并清 `ppPeak`/`ppBasis`。**②顺带修掉的两个相关问题**：`fetchPeakPrices` 峰值未变时不更新 `peakPriceAt`，每次启动都重新下载整段历史——改为成功拉取即打时间戳，峰值变了顺手 `recomputeHolding`；**派生字段只在报价改变价格时才重算**，启动后与云同步落地后显示的是落盘时的旧值（本版的迁移与跨设备改成本都会被这条挡住）——`loadFromStorage()` 之后与 `applyCloudData()` 里对全部持仓重算一次，启动那次**只改内存、不落盘**（落盘会推高 `savedAt`，让本地旧数据压过更新的云端副本）。**③评级追踪行**：`bxHistoryBodyHTML` 行内顺序由「日期·等级·变化·做多做空·RS」改为「日期·等级·**做多/做空**·**等级变化**·RS」；两者此前都用 ▲/▼、挨在一起分不清，现在做多/做空为「▲ 多 / ▼ 空」小标签、等级变化改用 ↑/↓/–（`title` 写「较上次 X 升/降 N 级」）；做多/做空槽位固定 34px、未填时留同宽空位，等级变化列上下对齐；入场行补显示入场时的 `bx.entryST`（实时面板的 ST 按钮只改 `_lastLiveST`、不写 `entryST`，所以它确实是入场值）；背景色改用 `--up-dim`/`--down-dim` token 取代硬编码 oklch。Playwright 回归（新增 `v806.js`）：基本公式 100/ATR5/峰值130→保护价118、线在 60%；盘中 140→回落 125 峰值与保护价保持 140/124 且满足 60%、标「含实时高点」；成本 100→90 重算为 114（非旧 124）；ATR 5→25 转「待激活」、改回 5 重新激活；旧数据升级保持 124；清空 ATR 清掉全部字段；评级追踪行顺序/文案/↑↓–/悬停说明/列对齐/槽位等宽，桌面与手机；启动重算不推高 `savedAt`。测试踩到的坑：对未聚焦的 input 调 `.blur()` 不会触发 blur 事件，ATR 编辑须先 `focus()`；验证「启动不落盘」时要排除两个既有的合法保存来源（一次性 `_tid` 迁移、报价驱动的保存），否则会误判。`v792` / `v776` / `v805` / `v796` / `v790` / `v788` / `v783` / `v774` / `v775` 复跑全绿。`v784.js` 有 1 项红灯（「26 小时前生成（跨天）：force 重生成」）——`git stash` 对照确认**改动前同样失败**：它断言的是 v793 已刻意删除的跨天自动重生成，属过期断言，与本版无关。|
| v807 | **盈利保护峰值只用收盘价 + 模型选股新一周不出输入框 + 周期分析「建议切换」手机端排版**（用户三条）。**①收盘价峰值**——`recomputeHolding` 里 `last` 只在美股休市时（此时它就是最近一根收盘）计入峰值，盘中实时价不再抬高保护价；crypto 只认日线收盘，`fetchPeakPrices` 不再跳过 crypto、按 `_histYahooSym`（`-USD`）拉取；`h.spark` 退出峰值计算（它只存过入场价一个元素）。`ppBasis` 加 `close|` 前缀强制全部持仓按新口径重算一次，并删掉 v806 的「从旧保护价反推峰值、升级不降级」迁移——那会把盘中高点永久保留下来，与本次要求相反；**被盘中高点抬高过的保护价会因此回落**，这是有意的。抽屉文案：「峰值价格」→「收盘峰值」，来源「第N天收盘 / 最新收盘 / 待日线数据」，删除「含实时高点」。**②模型选股**——`mpThisWeek()` 按美东今天分周：亚洲周一早上美东仍是周日，落在上周已锁定批次，输入框整块不渲染。新增 `mpEntrySession()`（下一个未开盘的交易日，跳过周末/假日），分周与 `weekOf` 都按它算，顺带修掉周五收盘后录入会用周五开盘价定价的 look-ahead；删 `mpToday`。说明文字写明入场日（「入场价自动取下一个未开盘交易日 09/28（周一）的开盘价」），锁定原因区分「已定价」与「不是录入当天」。**③建议切换手机端**——折叠标题行在 390px 下把「建议切换」折成两行、摘要也断成两截：标题 `white-space:nowrap`，手机端摘要 `.mkp-filtered` 整条换到下一行并与标题文字对齐（阶段周期卡「阶段转换」同一套 summary，一并受益）；桌面端「正常配置 → 分批参与」在 112px 列里折行，周期分析卡该列放宽到 168px 并 `nowrap`。Playwright 回归（新增 `v807.js` 20 项，`page.clock.setFixedTime` 固定时钟）：盘中 last=140 峰值仍 130/保护价 118、收盘后计入为 140/124、旧盘中峰值 145 被重置为 130、crypto 请求 BTC-USD 且收盘后实时价也不计入；模型选股美东周日→W40 且出输入框、周一盘前→当天、周五收盘后→下周一 W41、感恩节次日跳到周五、已定价锁定与非录入当天两种锁定文案；排版实测手机端标题单行、摘要在下一行、状态名不折行、桌面同样不折行、两档无横向溢出。`v806.js` 场景 2（盘中冲高计入峰值）与场景 5（反推峰值不降级）测的正是本版删除的行为，已从套件中移除，basis 断言改为 `close|` 前缀，34 项全绿；`v805`/`v792`/`v776`/`v796`/`v790`/`v788`/`v783`/`v774`/`v775`/`v798`/`v782`/`v803` 复跑全绿。 |
| v808 | **Market 页新增「距下一状态 · Next State」卡**（用户讨论后选定，放在「市场模型详情」上方）。顶部横幅与三轴卡只说「现在是什么」；页面上原有的「离触发还差多少」埋在 VOO 和 VIX周期卡里、用指标语言而非结论语言，且不看判定顺序（方向逆风时照样把 FGI 离 60 多近标黄，而那根本改变不了「防守」）。新增 `buildNextStates(axes, {vixTrend, vix60Max, sig})`：对 VOO 价格/EMA50/VIX/FGI/RSI 五个输入沿两个方向找最近阈值，把越线值代回 `combineAxes`，**只保留会改变综合建议的那条**；距离换算为 `|距离| ÷ 过去 60 日日变动标准差`（`nextSigma`，数据全部来自 `fetchMarketData` 已拉到的序列），按倍数升序列最多 4 行，<1× 标黄。头部：当前状态 + 已持续交易日 + 本窗口此前同状态中位时长（来自周期分析回放）。手机端改为三行堆叠、倍数带「日波动」单位。Playwright 回归（新增 `v808.js` 16 项）：位置在 FGI/RSI 行与市场模型详情之间、头部与横幅一致、每行目标都不是当前状态、按倍数升序、跌破 EMA50（只转中性）不列、FGI 倍数与独立手算的 60 日标准差一致；防守场景只剩均线条件、FGI/RSI/VIX 一条不列；手机端表头隐藏、单位显示、无溢出。`v807`/`v805`/`v803`/`v782`/`v792` 复跑全绿；`v799.js` 5 项红灯与改动前一致（断言的是后续版本改掉的旧标题与 252 窗口，属过期断言）。 |
| v809 | **综合建议 7 档状态色与图标统一规范，运用到全局 + 距下一状态只列最近两条**（用户：「正常配置的icon和颜色需要规范相同设计」「分批参与和正常配置因为颜色比较接近，需要规范设计并且运用到全局」「展示最接近的两个切换状态就可以」）。**①颜色**：新增专用 token `--adv-*`（暗/亮主题各一套），7 档按 OKLab 距离重新选色——两两最小距离 0.076→0.108（暗）/0.112（亮），旧配色里最接近的一对正是分批参与(`--accent` teal 195°)与正常配置(`--skyblue` 225°)，分批参与改紫 315°、兑现改靛蓝 262°、正常配置保留浅蓝 220°、保持持仓略偏黄 95°。顺带修掉一个隐患：分批参与此前借用 `--accent`，而它的色相随用户在设置里改的主题色变，状态色会跟着漂。**②图标**：emoji（🔴🟠🔷🟢🔵🟡🔹，形状不一，🔹 与 🔷 是菱形、其余是圆，且 emoji 颜色是系统字体自带的、与 token 对不上）整体删除，`combineAxes`/`ADVICE_RULES` 去掉 `emoji` 字段，横幅与距下一状态卡改用同尺寸 CSS 圆点 `advDot()`，与周期分析色带/图例/规则列表本来就在用的圆点一致。**③全局**：情绪轴 6 个状态改用它在综合建议里对应那一档的颜色（此前「极端过热」红 vs 止盈橙、「偏热」橙 vs 保持持仓黄、「中性」黄 vs 正常配置浅蓝，情绪卡与横幅颜色对不上）。周期分析色带/图例/全部状态与规则、距下一状态卡都读 `combineAxes` 返回的 `color`，自动跟随。**④距下一状态**：`SHOW` 4→2。Playwright 回归（新增 `v809.js` 21 项）：7 档 `combineAxes`/`ADVICE_RULES` 两处都引用对应 `--adv-*`、emoji 字段与 `.emoji` 读取全站清零、情绪轴 6 态映射逐条核对、暗/亮主题下 token 均有定义且最小距离 ≥0.10、分批参与与正常配置色度差 0.19/0.21；`v808.js` 改为断言只列 2 行（14 项全绿）。`v805.js` 场景 1 与 `v803.js` 场景 1 断言的正是被本版替换的旧色值/emoji（`var(--skyblue)`/🔹、`var(--blue)`/🔷 等），按预期转红，退出回归集（其余场景仍通过）；`v807`/`v782` 复跑全绿。 |
| v810 | **分批参与状态色：紫 → 深青绿**（用户在紫/品红/深青绿/灰几个候选里选定深青绿）。`--adv-scale` 暗色 `oklch(0.66 0.12 185)`、亮色 `oklch(0.47 0.10 190)`。选它的理由：色相夹在布局(绿 155°)与正常配置(浅蓝 220°)之间，语义上正好是「偏向买入、比布局温和」；与正常配置主要靠明度拉开（0.66 vs 0.84），OKLab 距离暗 0.193 / 亮 0.163。7 档两两最小距离仍是防守/止盈 0.108/0.112 不变，离深青绿最近的是布局 0.134/0.127。纯 token 改动，`combineAxes`/情绪轴/色带/图例/距下一状态全部自动跟随。`v809.js` 把「色度差」断言改为完整 OKLab 距离 ≥0.15 并新增色相落在 180–195° 的断言（23 项全绿）；`v808.js` 14 项全绿；暗/亮两档截图确认色带与图例可区分、无 emoji、无溢出。 |
| v811 | **仓位分布：板块条按个股分段 + 代码 chip 带金额**（用户问「每个板块下方的代码，怎么设计才能知道每个代码大概投了多少」，讨论后选定 A+B 两个方案一起做）。**①先修一个既有问题**：板块下方的代码 chip 一直按 `HOLDINGS` 的**录入顺序**排，第一个代码不一定是仓位最大的那只——改为按投入金额降序，分段条与 chip 同序。**②A：chip 带金额**——`AAPL $18.4k`，新增 `fmt.usdK`（`$840 / $18.4k / $1.2M`，代码是标签、金额加粗才是要回答的问题）；`title` 仍给完整金额与占总资产比例。一个板块最多列 5 个，尾部合并成虚线边框的 `+3 只 $4.5k`——金额取被合并者之和，所以**各段之和恒等于板块总额**，不会出现 chip 加起来对不上板块金额的情况（否则持仓多的板块在手机上要占三四行）。**③B：板块条按个股切段**——`.alloc-fill` 从一整条改为 `display:flex` 的容器，内部每只一个 `.alloc-seg`（`flex: 金额`），段间 2px 缝。**外层宽度仍然是「板块占总资产」的比例、缝由内部 flex 扣掉**，所以跨板块横向比较条长不受影响（实测科技 48200/120000 → 条宽恰好 40.2%，段宽之和 326.1 略小于整条 332.05，差的正是 3 道缝）。段与 chip 用同一套颜色、透明度按序 1→0.86→0.72→0.58 递减，chip 前的小圆点取同一透明度，肉眼可一一对应。这条回答的是「这个板块是不是一只独大」——此前完全看不出来。**④手机端**：`.alloc-name`/`.alloc-amt`/`.alloc-pct` 三列在 390px 下占掉大半宽度，分段条只剩 112px、切几段后几乎看不见；三列各收窄一点后条回到 160px。**口径说明**：这张卡用的是**投入成本**（`cost×qty`）而非市值，所以 chip 上是「当初投进去多少」，跟持仓表的市值对不上是正常的（已与用户确认要的就是投入）。Playwright 回归（新增 `v811.js` 25 项）：刻意乱序录入（最大的 AAPL 放最后）验证按金额而非录入顺序排、四只金额逐个核对、7 只压成 5 段/5 chip 且合并金额 = C5+C6+C7、各段 title 金额之和 = 板块总额、两个板块的条宽百分比与手算一致、段宽之和略小于整条、透明度序列与 chip 圆点一一对应、现金行仍是整条无 chip、单只持仓时一段即整条无缝、手机端条宽 >140px 且无横向溢出。**测试踩到的坑**：代码与金额之间的空隙来自 `.alloc-sym-chip` 的 `flex gap`，`textContent` 里**没有空格**，直接按 `AAPL $18.4k` 断言会全红——改为分别取文本节点与 `<b>` 再拼。`v809` 23 / `v808` 14 / `v807` 21 / `v792` 32 / `v783` 24 / `v788` 55 / `v790` 25 复跑全绿。 |
| v812 | **仓位分布：代码 chip 全部列出 + 板块条回到单条实心**（用户：「chips的话直接都列出来可以 / 分段的可以删除，使用老版本的样式」）。v811 的两个设计按要求各撤掉一半：①**去掉 5 个的上限**——`ALLOC_SYM_MAX` 与 `allocSegs()`（尾部合并成「+N 只」）整个删除，一个板块有几只就列几个 chip，每个仍带紧凑金额、仍按投入金额降序（v811 修掉「按录入顺序排」那部分保留）。②**分段条删除**——`.alloc-fill` 回到 v811 之前的单条实心（`width` = 板块占总资产比例、`background` = 板块色），`.alloc-fill-split`/`.alloc-seg` 的 JS 与 CSS 一并清除；chip 前的小圆点此前透明度按段序 1→0.86→0.72→0.58 递减（用来与分段一一对应），分段没了这个递减失去对照物、chip 一多尾部还会淡到看不清，改为统一的板块色实心点。③**手机端列宽还原**——v811 曾把板块名/金额/占比三列各收窄一点给分段条让路（条 112→160px），分段删掉后这条理由不成立，`@media(max-width:768px)` 那组覆写一并撤销，回到原列宽（条 112px）。Playwright 回归（新增 `v812.js` 24 项，取代 `v811.js`）：7 只的板块确认列满 7 个 chip 且金额逐个降序、全页无「+N 只」、chip 金额之和 = 板块总额、每行 chip 数 = 该板块笔数、页面无 `alloc-fill-split`/`alloc-seg` 元素且 `.alloc-fill` 自带板块底色、两个板块条宽百分比仍与手算一致（40.2% / 12.3%）、圆点透明度全为 1 且同板块同色/跨板块不同色、现金行无 chip、单只持仓、手机端 7 只同样全列且无横向溢出。`v809` 23 / `v808` 14 / `v807` 21 / `v792` 32 / `v783` 24 / `v788` 55 / `v790` 25 复跑全绿。 |
| v813 | **仓位分布 chip 改全灰字 + 现持仓卡片删除峰值价格文案**（用户两条）。①**chip 全灰**——v811 刻意让金额比代码重一档（`--fg-1` 高亮 + 700 字重），但一行里十几个 chip 全带高亮金额时整块比它上方的板块金额还抢眼；`.alloc-sym-chip b` 的颜色改为与代码相同的 `--fg-3`，**字重 700 保留**，层级只靠字重不靠颜色。②**卡片峰值文案删除**——`holdingCard()` 价格行右端此前有 `.hc-peak-label`「$150.00 · 第5天 · +15.4%」（峰值价 · 入场后第几天 · 距现价），整条删除，价格行只剩「入 $100.00 → $130.00」。**顺带清掉一段死代码**：同一块里的 `peakTick`（进度条上的峰值刻度）**声明后从未被赋值**，`_tickLeft`/`_tickBg`/`_tooltip` 三个变量算完即弃，刻度实际上一直是空字符串——整段计算与 `.hc-prog-peak`/`.hc-peak-label` 两条 CSS 一并删除。**抽屉里的盈利保护模块未动**：「收盘峰值 $150.00 / +$50.00 · 第5天收盘」的 `peakSrcNote` 原样保留（用户说的是「卡片」，且那条还兼着「待日线数据」的缺数据提示）。Playwright 回归（新增 `v813.js` 24 项）：chip 金额与代码同色且等于 `--fg-3`、确认不再是 `--fg-1`、字重仍 700；带峰值数据（峰值 $150/第 5 天）的卡片上 `.hc-peak-label`/`.hc-prog-peak` 均为 0 个、全页卡片无「第N天」与 $150.00、价格行精确为「入 $100.00 → $130.00」、PP 徽章不受影响；点开抽屉确认盈利保护块仍显示收盘峰值与「第5天收盘」；源码层确认 `peakLabelText`/`peakTick`/两条 CSS 清零而 `peakSrcNote` 仍在；手机端 390px 同样验证且无横向溢出。`v812` 24 / `v809` 23 / `v808` 14 / `v807` 21 / `v806` 34 / `v792` 32 / `v783` 24 / `v788` 55 / `v790` 25 复跑全绿。 |
| v814 | **交互层升级：toast 取代全部 27 个原生 `alert()` + 校验聚焦出错字段 + 键盘焦点环**（用户：「更新平台的交互细节，并且继续升级」）。**①先量再改**：全站 27 处 `alert()`、0 个 toast、`:focus-visible` 只有 1 个选择器、18 处 `outline:none`——原生 alert 阻塞主线程、样式不受控，手机 PWA 里还会把来源域名顶在弹窗标题上，而这 27 处**绝大多数是表单校验**（「请填写入场价」），本来就不该用一个要点确定的模态打断正在填表的人。**②新增 `toast(msg, kind)`**（`desk.js` 顶部，`error/warn/ok/info` 四档，对应 `--down/--warn/--up/--accent`）：非阻塞、点击可关、按档位 2.6–4.2 秒自动消失、最多同时 4 条、`z-index:10000` 压过模态（校验提示本来就是从弹窗里发出来的）；手机端横向铺满并停在 `calc(100px + safe-area)`，**避开底部那个悬浮 tab bar**。**③`formErr(msg, sel)`**：toast + 把出错的那一格标红（`.field-err`，一次短促横向抖动，`prefers-reduced-motion` 下不抖）并 `focus()`——只给一句提示的话，填了十几格的人还得自己回头找是哪一个；21 处校验调用点据此把焦点指到**当前真正缺的那一格**（缺代号→代号、代号填了→数量、止损填了→止盈、价格关系不成立→越界的那一侧）。顺带把唯一一句英文校验 `Invalid price levels: stop < entry < target` 中文化。**④测试挖出一个真问题：我们自己的校验一直跑不到**——`#new-position-form`/`#add-to-form`/`#cc-form` 上有 5 个字段带 `required`，浏览器原生校验跑在 `submit` 事件**之前**，空字段时直接被原生气泡拦下，JS 里那套更丰富的规则（止损<入场<止盈、重复持仓、市价/限价分支）根本没机会执行。三个表单加 `novalidate` 把校验交回 JS，`required` 属性保留（对读屏软件仍有意义）。**⑤再挖出一个交互问题：旧校验提示会堆着**——逐个补字段会连着触发好几条（先缺代号、再缺数量、再缺止损），实测屏幕上同时挂着 3 条，而前两条描述的字段都已经改好了、留着只会误导。`formErr` 改为**新的校验提示替换掉旧的**（一般性 `toast` 不受影响，仍可叠）。去重也从「800ms 时间窗」改为**按状态**判定（屏上已有同一句话就重新计时）——时间窗要挑一个阈值，而点击间隔本来就不确定，按状态既确定又正好是本意。**⑥键盘焦点环**：全局 `:focus-visible` 规则放在**样式表末尾** + `!important`，压过 18 处分散的 `outline:none`（它们特异性各不相同，最高到 `.form-row input:focus`，逐个改成 `:focus:not(:focus-visible)` 是大得多也更易改漏的 diff）；**刻意排除 `input/textarea/select`**——它们本来就有 accent 描边+辉光的焦点态，再套一圈是重复强调，且按规范 `:focus-visible` 对文本框**鼠标点击也会命中**，加上去等于改掉既有的点击观感，而缺口本来只在按钮/页签/chip 这类 Tab 过去毫无反馈的元素上。**⑦顺带**：同步密钥复制按钮的 `navigator.clipboard` 此前没有失败分支（不安全上下文/权限被拒时静默失败，人以为复制到了），补 `.catch` 出 toast。Playwright 回归（新增 `v814.js` 30 项）：源码层确认 `alert()` 清零、三个表单带 `novalidate`、焦点环规则排在全部 `outline:none` 之后；开仓表单四段递进校验逐段断言文案/焦点/标红字段且全程 0 次原生弹窗；连点 3 次只留当前那一条、点击可关、4.2 秒自动消失、z-index 压过模态、error 档取 `--down`；Tab 到按钮有 2px 焦点环而输入框不叠加；手机端 390px toast 横向铺满 366px、底边不越过 tab bar 顶边、无横向溢出。`v813` 24 / `v812` 24 / `v809` 23 / `v808` 14 / `v807` 21 / `v806` 34 / `v792` 32 / `v790` 25 / `v788` 55 / `v786` 21 / `v783` 24 复跑全绿；`v785.js` 4 项红灯经 `git stash` 对照确认**改动前同样失败**（断言的是 v793 已刻意删除的「展开即重新生成」），属过期套件、与本版无关。 |
| v815 | **周期系统分析「距下一阶段」→「各阶段距离」：第 2–6 五档全列**（用户：「Market页的下一阶段把五个阶段都给出来呢」）。早期版本只算**上下相邻的两档**（往上要多少、往下只差多少），看不出整个梯子的形状——离更远的那几档到底是「再亮一条就到」还是「全点满也到不了」，而这恰恰决定了这张表值不值得继续盯。现在按得分从高到低列出 **第 6 / 第 5 / 第 4 / 第 3 / 第 2** 五档，每档各自算最少需要动哪几条判据；相邻那两档算出来的数与早期版本**逐字一致**（是超集，不是换算法）。新增 `CYCLE_LADDER` 常量（四个分数档的下沿）；每档标出自己的**分数区间**（`≥6.0 / 3.5–6.0 / 1.5–3.5 / <1.5 分`）——五档并列时没有它读不出各档的宽窄。第 6 阶段单列为 `termOnly`：它**只由硬规则触达**（capex 指引下调），分数再高也到不了；第 5 阶段除了分数线还有一条硬规则入口（半导体订单掉头抬下限），渲染为该行下方的「⚑ 另一条路」——实测基线下这条捷径只要 1 条，比分数路径的 2 条更短，如实并列给出。**测试中挖出一个早期版本就存在的自相矛盾**：`terminal`/`lead` 两条硬规则完全绕开分数，命中时**阶段会跑到得分所在档之上**，而早期版本只有一个「当前档」的概念，于是 capex 点亮（第 6 阶段、得分仅 5.1）时会算出「要掉回第 5 阶段、只差 4.85 分、**最少需要 0 条**」——分数其实早就在它下面了。修法：把「**当前阶段**」（`curN`，含硬规则）与「**得分所在档**」（`scoreN`，纯按 ratio）分开，距离一律相对 `scoreN` 算，`curN` 只是一个标记；两者不同时，得分那一档单独标 `.atscore`「得分所在」并写明「阶段之所以不是这一档，是因为硬规则绕开了分数」。**顺带修掉一处取整口径不一致**：卡片内写的是 `(ratio*10).toFixed(1)`（四舍五入 → 3.8），而头部得分用 `sc10()` 向下取整（3.7），同一张卡上两个数对不上——改为同样走 `sc10()`，沿用「显示值永不高于实际」的原则。两处硬规则文案此前是「判据名+说明」直接连写（「超大厂 capex 指引下调任意一家真的下调」读成一句跑板的话），改为 `<b>名称</b>：说明`。Playwright 回归（新增 `v815.js` 30 项，取代 `v771.js`）：五档全列且按 6→2 排序、只有一行带徽章、当前档底色独立、卡内得分与头部逐字一致；相邻两档数值（↑2.21 分/2 条、↓0.29 分/1 条）与早期版本一致；新增的远端档（↓第 2：2.29 分/6 条）、第 6 阶段硬规则文案、四档分数区间；高分场景下够不着的那档如实说「把剩下所有能动的都动到底也不够」且不再把硬规则说成「另一条路」；capex 点亮场景专门断言**不再出现「最少需要这 0 条」**、得分所在档单独标记、第 5 阶段正确算成「往上还差 0.85 分」；手机端 390px 五档齐全无溢出。`v814` 30（顺带订正我自己两条写死了旧选择器的断言）/ `v813` 24 / `v812` 24 / `v809` 23 / `v808` 14 / `v807` 21 / `v787` 42 / `cycle5` 60 / `v768ui` 12 / `v769` 20 复跑全绿。**`v795`(1) / `v794`(1) / `cycle2`(2) / `cycle3`(3) / `v770`(6) / `v773`(5) 的红灯经 `git stash` 逐一对照确认改动前后完全相同**——全部是 v794 把满分 21→22、得分 3.6→3.7 之后没跟着更新的旧数字（与 v799 在 `cycle5.js` 上发现的是同一批遗漏），与本版无关；本版只订正了其中被本次改名直接打到的那一条（v773 的「用分线不用比例」→「用分制不用比例」，所测的实质未变）。 |
| v816 | **距下一状态：全部切换都列出，不再折叠**（用户：「下一状态的切换没有给出呢，现在展示还是三个未给出，这里都可以给出」）。v809 曾按当时的要求把 `SHOW` 从 4 收到 2，其余折成一句「另有 N 条更远的切换未列出」——但**被折掉的恰恰是「要变多少才会翻到那一档」的答案，而这张卡存在的理由就是回答这个**；行本身早就按日波动倍数升序，远的自然沉到下面，不列出来并不会让它更好读。删除 `SHOW` 与 `.nx-more` 那一行（含其 CSS）。**刻意没做的事**：没有给远端的行加视觉降权（如 ≥10× 转灰）——那要新引入一条阈值，而用户明确说的是「都可以给出」，再把它们弱化回去等于半途收回；近/远的区分本来就有——升序排列 + `<1×` 标黄这两层已经在做这件事。**判定与筛选逻辑一行未动**：仍然只列「会改变综合建议」的阈值，方向逆风时 FGI/RSI/VIX 照样一条不列（全量列出不等于不看判定顺序）。实测合成数据集下从 2 条变为 5 条全列（0.5× 止盈 / 1.4× 正常配置 / 27× 防守 / 33× 止盈 / 246× 防守），卡片高度桌面 386px、手机 580px，两档均无横向溢出。Playwright 回归（新增 `v816.js` 18 项，取代 `v808.js`）：5 条全列且 `.nx-more` 归零、全卡无「未列出」字样、仍按倍数升序、此前被折掉的那 3 条各自带完整条件与倍数（不是只报个数）、各行条件互不重复且目标都不是当前状态、最近一条 <1× 标黄而最远一条不标、注脚仍说明倍数口径、桌面卡片高度上限、防守场景只剩均线类条件且 FGI/RSI/VIX 一条不列、手机端 390px 同样 5 条全列无溢出。`v815` 30 / `v814` 30 / `v813` 24 / `v812` 24 / `v809` 23 / `v807` 21 / `v787` 42 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `v792` 32 复跑全绿；`v805.js` 5 项红灯经 `git stash` 对照确认改动前后完全相同（该套件在 v809 换状态色时即已退役），与本版无关。 |
| v817 | **新增「波动画像 · Move Profile」**（Inspirations → 准备 Preparation）：输入代码 → 全部历史日线 → 日涨跌幅频率分布，回答「这只票平时一天能动多少」。**零新增 serverless 函数**——`api/` 已顶着 Vercel Hobby 的 12 个上限，全部数据取自已有的 `/api/history`（`adjResults`），纯客户端算。**档位不写死**：五档边界 = 该标的自身典型波动（日涨跌幅绝对值的**中位数**，不用标准差——尾部正是要测的东西，用被尾部污染的尺子量尾部是循环论证）的 1×/2×/3×/5×，主标签给倍数（跨标的可比）、副标签给绝对百分比（期权行权价/止损距离直接可用）。固定 ±1/2/3/5% 的老做法跨标的不可比：典型波动 0.87% 的 MAGS 有 55% 的日子落在 ±1% 内，1.99% 的 SMH 只有 30%，并排读会被当成「SMH 常规日更少」。**尺子固定在全历史、不随窗口变**（两档窗口：一个季度 63 日 / 全部历史）——档位跟着窗口动的话，不管波动怎么变「常规」档都会占差不多的比例，「这个季度动得比平时大吗」会被构造性抹掉；头部「典型波动」同时给全历史值、季度值与相差百分比。**三条口径**：①日涨跌幅走 `adjResults` 分红调整后收盘价（裸价在除息日凭空掉一截会被记成下跌日），缺失才降级并在卡上标注；②平盘日单列、不并进涨跌任一侧，两列之和因此小于 100%，卡上写明差多少（早期周几分布卡踩过「胜率分母排除平局、样本天数却包含它」这个坑）；③「今日」单独一次性拉 `/api/quote`，**不并进 30 秒轮询**（往 `fetchPrices` 加 symbol 会直接推高 serverless CPU），休市时标签改为「最近收盘」。**「怎么用」三句带真实数字**：止损设在 1× 以内 → 本窗口有 X% 的日子单日就会跌穿；安全垫挡 3 个典型波动需留 Y%；今日落在哪一档、这个量级占 Z%——纯描述统计容易做成打开一次就再不点，这段是把分布翻译成能做决定的东西。缓存**存统计值不存原始日线**（几十年 bar 会撑爆 localStorage，统计值只有几 KB），按本地自然日失效、上限 12 个标的；`trendo_mv_recent` 记最近查过的 8 个，持仓/自选一键带入。crypto 裸 symbol 查不到时自动重试 `-USD` 并标注实际取数代码。样本不足（上市不久）与取不到数据时如实写出天数与原因，不静默留白。Playwright 回归（新增 `v817.js` 91 项）：合成序列（10 天一轮、中位绝对涨跌恰为 1.00%、刻意不让任何值落在档位边界上）验证五档边界 = 1×/2×/3×/5×、下跌侧 20/10/10/10/0% 与上涨侧 30/10/0/0/10% 逐档对手算、两列合计 100%、平均涨跌幅与最大单日；两窗口档位边界逐字相同；adjClose 场景（裸价每 10 天掉 3%、调整后价全程只涨）确认 0 个下跌日而非 10%；平盘日场景确认计数与「两列之和 80.0%」说明；今日 +1.52% 落在「中等 1–2×」且恰好一行高亮；缓存三次查询只发两次请求、跨日失效、体积 <20KB；crypto 两次请求 `BTC,BTC-USD`；手机端 390px 五档齐全、统计格 2 列、无横向溢出。**自测抓到两个我自己的 fixture bug**：第一版 cycle 的 |涨跌| 中位数算成 1.00 实为 1.25（排序后第 5/6 位取错），以及 `file://` 下必然出现的 ServiceWorker 注册失败被当成产品报错（harness 产物，已过滤）。 |
| v818 | **波动画像上移到 Preparation 顶部 + 独立重算验证计算逻辑 + 交互细节**（用户三条）。**①位置与间隔**——模块从「AI 分析/评分规则之后」移到 Preparation 面板**第一个子元素**，与下方模块之间新增 `.insp-sep` 渐隐分隔线（桌面上下 28/24px、手机 20/18px，实测两模块间距 ≥40px），避免读成同一块内容的延续。**②计算逻辑独立重算验证**（`audit.js`，不复用 `desk.js` 任何代码）：固定种子生成 800 天肥尾序列（含 31 个平盘日、最大单日 ±11%），在 Node 侧独立实现中位数/分桶/占比/均值，与页面显示的每一个数字逐项对撞——**26 项里 25 项完全一致**，唯一不一致的那项揪出一个真缺陷：平盘日说明声称「两列之和因此是 96.1%」，而屏幕上那十个百分比各自取整到 1 位小数后加起来是 **96.2%**，读者照着加一遍就会跟这句话对不上（与 v815 的取整口径不一致是同一类问题）。修法是**不再声称一个读者会自己加出来的和**，改为给平盘日自身占比 + 一句「上面两列只统计涨跌日，加起来因此不到 100%——差的就是这些平盘日」。审计同时查出另外三处：`mvUseHTML` 里 `share()` 声明后从未使用（删除）；缓存淘汰按「最早写入」而非「最近使用」（写入前先 `delete` 再 `set`）；**「今日」标签只要拿到 `changePct` 就写「今日」，但盘前/盘后/周末那个值其实是最近一个收盘日相对前一天的涨跌**——改为由 `isUSMarketOpen()` 决定，休市时头部与频率表徽章同步改写「最近收盘」。**③交互**：输入框始终回填当前正在看的代码（点 chip / 点「查看」之后焦点不在框上，此前会空掉，看不出展示的是哪一个），正在打字时保留光标；Esc 清空；chip 三行跨行去重（一个代码只出现在最具体的那一行，顺序改为持仓 > 自选 > 最近）；加载态改**骨架屏**（高度接近真实内容，出结果不整页跳）+ 提交按钮禁用并改文案「查询中」；失败给**重试按钮**，不用重打代码；头部展示公司名（来自那次一次性报价）；窗口按钮补 `aria-pressed`，且**换标的时不再重置窗口**（它是阅读偏好，不是某个标的的属性）；`prefers-reduced-motion` 下骨架不闪。**自测抓到一个我自己引入的真回归**：为「已经在看这个代码了」加的短路 `return` 会让跨日后缓存失效时再也刷不出新数据——等于用户没有任何办法刷新一张过期的卡，已撤销并在代码注释里写明为什么不能加。Playwright：`v817.js` 扩为 `v818.js` 共 **138 项**（新增场景 14 固定时钟验证盘中/盘后/周末三种「今日 vs 最近收盘」、15 位置与间隔几何实测、16 交互七项、17 chip 去重分行、18 骨架屏与重试）；`audit.js` 独立对撞 27 项全绿；17 个存量套件 472 项复跑全绿。 |
| v820 | **波动画像 chips 只留「现持仓」与「最近」两排**（用户：「Chips给出现持仓的代码，并且删除自选的那一排」）。①**删除「自选」那一排**——只在 `WATCHLIST` 里、既没持有也没查过的代码不再出现在 chip 里。②**「现持仓」= `HOLDINGS`**（真实仓），不含 `SIM_HOLDINGS`——CLAUDE.md 的全局数据表里 `window.HOLDINGS` 就注释为「真实现持仓」，「现持仓」在这个代码库里有明确所指。③**取消 8 个的上限**，持有几只就列几只（此前 `take()` 一律 `slice(0,8)`，持仓多的用户看不到后面几只）；「最近」仍限 `MV_RECENT_MAX`(8)，它本来就是一个近期列表。④**排版跟着改**：取消上限后十几只在手机端会折成三四行，chips 因此套一层 `.mv-chips`，`.mv-chiprow` 改 `align-items:flex-start`，否则换行后的 chip 会顶到标签正下方、跟第一行对不齐；标签再定宽 40px，让「现持仓」(3 字) 与「最近」(2 字) 两排的 chip 起点对齐（实测桌面 435/435、手机 86/86）。Playwright（`v819.js`→`v820.js` 共 **151 项**）：场景 17 重写为 11 只真实持仓 + 2 只模拟仓 + 自选 + 最近的混合数据，断言只剩「现持仓\|最近」两排、11 只全部列出不再截到 8、模拟仓与纯自选代码均不出现、同时在三处出现的 SMH 只出现一次且「最近」排里被去掉、两排 chip 起点对齐、换行 chip 不顶到标签下方、手机端 390px 无横向溢出；源码层确认 `chipRow("自选"` 已删、现持仓只取 `HOLDINGS`。`audit.js` 独立对撞 27 项与 17 个存量套件 472 项复跑全绿。 |
| v821 | **CC 权利金：抽屉「入场成本」显示原始值却挂着「CC调整后」标签 + 改成本后保护价不刷新**（用户：「现持仓增加权利金过后，卡片和抽屉里的入场价好像没有实时更新？并且这里会不会影响盈利保护的定义呢？」）。**①先复现再下结论**——卡片与表格其实是**好的**（`$100.00` → `cc$95.00`），因为 `openDrawer()` 内部本身就会调 `renderTable()`；我最初从读码推测的「CC 处理器漏了 renderTable」并不成立。真正错的是抽屉：那一格渲染成 `cc$100.00`，标签写「CC调整后」，`title` 写「原始成本 $100.00」——**标签、数值、title 三者互相矛盾**，所以看起来就像记完权利金入场价没更新。根因是这一格既是显示也是**可编辑输入框**（`data-pos-field="cost"`），可编辑的数必须是原始 `h.cost`，否则一回车就把调整后的价写回成本、把基准搞坏；早先的写法为了保住这一点，只给原始数挂了个 cc 标签了事。修法按 v8.0 本来就写下的设计补齐：`$原始 → cc$调整后`，原始那半仍可编辑（带虚线下划线），调整后那半 `.cc-adj` 压一档字重与颜色、不可编辑，`title` 三段齐全。**②权利金不影响盈利保护，实测确认**：`ppBasis` 只含 `h.cost` 与 `entryATR`，记一笔 $500 权利金后峰值 $140、保护价 $124、轴左端 $100、出场效率 75%、`mfe` 40 一个数都没动。这是有意的——保护价量的是「价格涨上去之后回吐了多少」，权利金是另一笔独立收入、不在价格路径上；若改用调整后成本（$95），`mfe` 会从 40 变 45、保护价反而**下移**到 $122、出场效率被**抬高**，等于记一笔权利金就把「我拿住了峰值的百分之几」改掉了。但抽屉上方这时显示的入场成本是 $95，同一个词一屏里指两个数，所以有权利金时在卡片上加一行 `.pp-cc-note` 明说本模块按原始入场价计算、与 R 倍数/止损同一口径。**③回归测试顺带挖出一个改动前就有的 bug**（`git stash` 对照确认）：改完入场成本后，抽屉里的**保护价仍停在旧值**（内存已是 $120、显示还是 $124）——`wireDrawerEdits` 的 blur 是逐字段就地更新、不整块重建抽屉，而 PP 块只在 `syncDrawerLive`（价格轮询）里被重渲染过。保护价是止损信号，显示错数字是有代价的。把 `syncDrawerLive` 里那段抽成 `refreshDrawerPP(h, isSim)`，blur 处理器一并调用，同时补上 `.cc-adj` 的同步。Playwright（新增 `v821.js` 70 项）：记录前后抽屉那一格的标签/数值/title/可编辑值逐项断言且 title 的原始成本与可编辑数值一致；盈利保护 12 项断言记录前后**逐个数完全相同**（含内存里的 `ppBasis`/`ppPrice`/`mfe`）；口径说明只在有权利金时出现且写出具体价格；卡片与表格两种视图同步；删除权利金后完全回退且保护价全程未变；改成本 100→90 后写回的是 90（不是把 95 当成本）、`ppBasis` 变为 `close|90|5`、保护价刷新为 $120、轴左端与说明里的价都跟着走、调整后变 $85；手机端 390px 两段齐全无溢出；源码层 8 项。18 个存量套件复跑全绿。 |
| v822 | **模拟仓挂单队列：五个叠在一起的 bug**（用户：「挂单很多的话，当天开盘挂单买入的确实已经买入，但是队列还在展示，并且挂单平仓的没有执行，用手机打开的，第二天休市用电脑打开就还在」）。逐条复现确认，不凭读码下结论——顺带排除掉一个我自己读错的：`renderSimPending()` 在队列空时只把区块 `display:none`、不清 `innerHTML`，所以拿 `textContent` 量「队列还在不在」会假阳性，必须量 `getComputedStyle().display`。**①孤儿挂单永不清理**——`catchUpPendingOrders` 的建仓分支遇到「这个 symbol 已经有持仓」时只是 `continue`，而盘中的实时成交路径是 `executed.push(order.id)` 清掉的。**休市时实时路径根本不跑**，所以队列里那张卡永远在，换设备、隔天都还在，与用户描述逐字吻合。改为跟实时路径一样清理。**②挂单多时 symbol 被静默截断**——这里把所有待回放挂单的 symbol 拼成**一次** `/api/history`，而服务端 `.slice(0, 50)`；实测 60 笔挂单，后 10 笔拿不到日线 → `hit` 恒为 undefined → 既不成交也不清理。改为 `HIST_CHUNK = 25` 分批并行，全部批次都失败才放弃（部分失败只是那几批下次重试，不整批放弃）。这与月度回测里 VOO 被排到第 35 位截没是同一个坑（v592）。**③孤儿平仓单删了不落盘**——close 分支发现「对应持仓已不在」时从内存 splice 掉，却**没有计入 `filled`**，于是不重渲染也不 `saveToStorage()`，下次打开又从 localStorage 读回来，看起来就是「平仓挂单一直没执行」。**④crypto 平仓单查错代码**——`SIM_CLOSE_PENDING.push` 从来不存 `kind`，而 `_histYahooSym` 靠它给 crypto 加 `-USD`；裸 `BTC` 在 Yahoo 查不到任何数据，所以 crypto 的平仓单永远挂着。建单时改存 `pos.kind`，回放时 `kindOf()` 再从持仓兜底（老数据同样修好）。**⑤云同步打捞不对称**——`syncOnStartup` 的「本地较新」分支把云端持仓捞回本地后，没人回头看本地挂单还该不该在。真实路径：手机成交 S00 并推云端，电脑本地仍是「S00 挂单中、无持仓」但 `savedAt` 更新 → 走打捞分支 → 云端持仓被捞回，本地那笔挂单原样留着 → 这台电脑同时有持仓和挂单，就是 ① 那个永久孤儿的**来源**。补上：捞完持仓后按同一套规则清掉已开仓 symbol 的本地挂单、以及没有对应持仓的平仓单。**⑥连带修掉 `fetchPeakPrices` 的同款截断**——它也是一次请求所有持仓 symbol。这本是潜伏 bug，但修完 ① ② 之后 60 笔挂单会变成 60 个持仓，正好把它踩响：后 10 个拿不到日线收盘峰值 → `h.peakPrice` 恒空 → **盈利保护永远不激活且毫无提示**。同样改为 `PEAK_CHUNK = 25` 分批。Playwright（新增 `v822.js` 57 项）：4 笔孤儿单在休市时全部自愈且落盘、持仓不被重复建仓；60 笔挂单实测分 3 批（25/25/10）、并集覆盖全部 60 个 symbol、全部成交；crypto 平仓单确认查的是 `BTC-USD` 而不是裸 `BTC`；建单写入 `pos.kind` 的源码断言；双设备场景（本地挂单 + 云端持仓）下挂单被清掉；无对应持仓的平仓单被清掉**且落盘**；**未触及的限价单必须原样留着**（别把该留的清掉了）；第一批请求 500 时成功的那批照常成交、失败的留队列重试且订单总数不丢；60 个持仓全部拿到收盘峰值且盈利保护全部激活。21 个存量套件复跑全绿。 |
| v823 | **距下一状态：排序键从「σ 距离」改为「20 日内历史基准概率」**（用户：「下个状态的定义好像不太对，就是要按照可能性的趋势来排序可以」）。**①原定义错在哪**——`日波动倍数 = |距离| ÷ 60 日日变动标准差` 是**方向盲**的：一条逆着指标近期漂移、只差 0.5σ 的线会排在顺着漂移、差 1.5σ 的线前面，而后者明显更可能先到。趋势压根没进排序。**②新排序键**：`nextWindows` 把该序列切成**全部重叠的 20 交易日变动样本**，`P = 其中「变动在所需方向上达到过这段距离」的占比`，按 P 降序。价格与 VIX 按**相对**变动（乘性尺度，VIX 从 15 涨 5 点和从 40 涨 5 点是两件事），均线差与 FGI/RSI 按绝对点数（0–100 封顶）。趋势因此天然进了排序，还不用假设任何分布。**③刻意不用「正态 + 60 日漂移」的首次穿越公式**：VIX 右偏严重、FGI/RSI 均值回复且封顶，把 60 日漂移线性外推 20 天比原来那把 σ 尺子更糟；经验分布同时带着真实漂移与真实厚尾（VIX 的 8σ 有它自己的基准发生率，不是 Φ(−8)）。**④两条如实写在卡片上的局限**：它**不看当前水位**，是无条件基准率——均值回复的指标停在极端位置时真实回归概率高于基准率；窗口互相重叠，独立样本远少于样本个数。注脚同时写明它是**基准率、不是预测**，也不是天数估计。**⑤σ 保留为第二把尺**（方向盲，只说「多容易被一两天的正常波动越过」），警示高亮从 σ 列移到概率列（≥30%）；窗口少于 `NEXT_MIN_WIN`(30) 不报概率，显示 `—` 并沉到最后、组内退回 σ 排序。**⑥新增顺势/逆势标注**让排序可读——但**只在该指标近 20 日净变动超过 H 日变动自身标准差的一半时才标**：自测截图里 FGI 在 ±9 点之间振荡、净变动只有 −2 点，拿它说「更可能先到」就是个假信号，这类噪声标注正是这套面板一贯拒绝的东西（参照周几分布卡的小样本警告）；它只解释排序、**不参与排序**。**⑦顺带修掉一处注意力引反**：`顺势` 徽章初版用 `--warn`，结果一条 `<0.1%` 概率的 VIX 行因为那两个字成了整行最扎眼的东西；改为两档只靠字重/明度分、不借警示色（与 v813「层级只靠字重不靠颜色」同一条原则）。**实测翻转**（合成数据集，FGI 全程下行）：`FGI 跌破 40`(10σ, 43%) 排到 `RSI 跌破 45`(4.1σ, 23%) 之前、`FGI 涨破 60`(13σ, 18%) 排到 `VOO 跌破 EMA200`(10σ, <0.1%) 之前——σ 更远却更可能。**判定与筛选逻辑一行未动**：仍只列会改变综合建议的阈值，方向逆风时 FGI/RSI/VIX 照样一条不列。Playwright（新增 `v823.js` 59 项，取代 `v816.js`）：概率降序且显示顺序确实已不是 σ 升序、两处具体翻转、**概率与 Node 侧独立重算逐项一致**（FGI 两侧 43%/18% 与 230 个窗口、VOO 相对变动口径 <0.1%，不复用 desk.js 任何代码）、噪声量级内不标方向而单调下行数据集正确标出且概率打平时退回 σ 升序、σ 列不再高亮而概率 ≥30% 高亮、注脚五项、样本不足只让 FGI 行报「—」并沉底、防守场景判定顺序仍生效、手机端概率升到第一行右侧而现值与 σ 共用下一行、无横向溢出。**测试踩到的坑**：第一版数据集用平滑上行价格，RSI 冲到 81 → `combineAxes` 在情绪之前就短路成「止盈」，FGI 怎么改都测不出差异（与 v802 踩的防守闸门短路同一类），改用高频正弦把 RSI 压回中性区才测得出；另外 `/api/quote` 不 mock `^VIX` 时 `vix` 默认为 0（`fetchMarketData` 里 `let vix = 0`，v816 的 fixture 也有这个缺口），会让 VIX 行算在错误的现值上。`v815` 30 / `v814` 36 / `v813` 23 / `v812` 26 / `v809` 23 / `v807` 21 / `v806` 34 / `v792` 33 / `v790` 25 / `v788` 55 / `v787` 42 / `v786` 21 / `v783` 24 / `v782` 27 / `v775` 18 / `v774` 29 / `v820` 152 / `v821` 71 / `v822` 57 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `audit` 27 复跑全绿（24 套件 925 项）。`v816.js` 两项断言（σ 列 `<1×` 标黄、注脚的倍数口径原文）测的正是本版改掉的东西，其仍然有效的四条（无「未列出」、条件不重复、每行带完整条件、目标不是当前状态）已迁入 `v823.js`，该套件退出回归集。 |
| v824 | **距下一状态：补上「两项同时」路径 + 概率改为「窗口内任意一天」 + 卡片精简**（用户：「恐慌贪婪指数是 28、VOO RSI 47.2，理解的是应该更靠近布局，但现在展示都是正常配置和保持持仓在上方，布局却没啥概率，是就是这么计算还是啥意思呢？」）。**①先复现再下结论**：构造 FGI 28 / RSI 47.1 的数据集，页面如实再现用户看到的三行——`保持持仓 19%` / `正常配置 <0.1%` / `布局 <0.1%（VIX 涨破 30）`。**②根因是真设计漏洞，不是算错**：布局的条件是 `VIX ≥ 30` **或** `FGI < 25 且 RSI < 38`——它是 7 档里**唯一一个条件带「且」的**；而这张卡的规则是「每行只假设这一项在变」，于是 FGI 单独跌到 25 不够（RSI 还在 38 上方）、RSI 单独跌到 38 也不够（FGI 还在 25 上方），**两条都因为「不改变建议」被过滤掉**，布局只剩下 VIX→30 那条 15 点开外、概率 <0.1% 的路。用户的直觉是对的：FGI 28 离它那一半条件只差 3 点，而卡片把这件事整个藏掉了。**③新增 `nextProbJoint`**：对每个档位再找一次最可能的两项组合，概率要求**同一天两边都成立**（不是「窗口内各自分别达到过」——后者会把「FGI 第 5 天跌够、RSI 第 18 天才跌够、那时 FGI 早回去了」也算成命中，实测宽松口径 36% vs 同日口径 35%）；两条序列先**按日期取交集逐日对齐**（FGI 与 VOO 的交易日不总是一一对应），`ser` 因此每项都改带 `{v, d}`。修复后布局以 **35% 排到第一行**，带「需同时」标。**④首轮实测抓到我自己的组合噪声**：没有限制时防守场景冒出「EMA50 上穿 + RSI 跌破 72」「+ RSI 跌破 65」——而 EMA50 上穿**单独就已经**改变了状态，再配一条只是换个落点。正确的闸门是**两条腿各自单独都不改变建议**（`run(a).id === now.id && run(b).id === now.id`），那才是被逐项规则藏掉的路径；加上后防守场景 0 条组合。**顺带确认一类组合是对的、不是噪声**：RSI 已低于 45 时，要**脱离**「情绪偏冷」（`FGI<40 || RSI<45`）必须两项同时抬上去——脱离一个「或」条件天然就是「且」。**⑤顺带修掉 v823 的一个口径 bug**：列名写「20日内」、注脚写「达到过」，实现却只看**第 20 天的终值**，把「第 10 天越过、第 20 天又回来」整个漏掉、系统性低估。改为窗口内任意一天命中即算（`nextProb`），同一条 RSI 线从 19% 变 27%。**⑥按用户要求精简**：删掉「日波动倍数」整列（概率已经同时包含距离与方向，再并排一个方向盲的倍数是重复信息；`nextSigma` 保留在代码里做排序兜底），5 列→4 列；注脚从 6 句 300+ 字压到 4 句 219 字。Playwright（新增 `v824.js` 53 项，取代 `v823.js`）：用户读数逐行复现且布局置顶、**联合概率与 Node 侧独立重算一致**（35%、230 个对齐窗口，含独立实现 RSI 并用页面值反向校验同一条序列）、同日口径严于宽松口径、单项新口径与独算一致且高于旧终值口径、「需同时」仅一行且悬停说明点明同一天、两项的现值→阈值都写出、组合行不标顺逆势、RSI 已 <38 时布局不再重复生成组合行而「脱离或条件」的组合行正确出现、防守场景 0 条组合且 FGI/RSI/VIX 一条不列、顺逆势噪声闸门（自 v823 迁入）、4 列与注脚长度、手机端。`v815` 30 / `v814` 36 / `v813` 23 / `v812` 26 / `v809` 23 / `v807` 21 / `v806` 34 / `v792` 33 / `v790` 25 / `v788` 55 / `v787` 42 / `v786` 21 / `v783` 24 / `v782` 27 / `v775` 18 / `v774` 29 / `v820` 152 / `v821` 71 / `v822` 57 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `audit` 27 复跑全绿。`v823.js` 读已删除的 `.nx-z` 时崩溃（本版删 σ 列的预期后果），其仍有效的断言已迁入 `v824.js`，退出回归集。 |
| v825 | **距下一状态：σ 与概率二选一的复核 + 注脚回到老版本的两句形态**（用户：「日波动倍数和概率哪个用在这里更合适？状态下的注释还是太多了，使用老版本的那种设计可以」）。**①结论是概率，σ 不该显示**（v824 已删列，本版补上判断依据并写进 CLAUDE.md）：σ **方向盲**而排序键必须含方向（正是 v823 要解决的问题）；σ **没法表达「两项同时」**——两条腿的 σ 相加没有任何意义，而概率可以直接数「同一天两边都成立的窗口」；σ 唯一的长处「不假设分布」已经由「现值 → 阈值」列承担，`28 → 25 −3` 比 `10×日波动` 更直接；两者并排还会制造矛盾感（10× 排在 4.1× 前面看起来像排错了）。`nextSigma` 因此**只保留一个用途：概率打平时的排序兜底**——跨指标直接比 FGI 点数与美元没意义，σ 归一化后才可比，所以不显示、也不删。**②注脚压回两句**：v823 堆到 6 句 300+ 字、v824 压到 4 句 219 字仍被指太多，本版改回 v816 之前那种「两句、两行」的结构——第一句「只列会改变综合建议的阈值，被更高优先级条件挡住的线不列（例如方向逆风时情绪指标怎么变都仍是防守）」与老版本逐字同构，第二句给概率口径 + 「不看当前水位的基准率，不是预测」+ 「需同时」的含义，实测 142 字、渲染两行，卡片高 437→421px。**③砍掉的不是丢掉**：更细的两条方法论局限（均值回复的指标停在极端位置时真实概率高于基准率、窗口互相重叠独立样本远少于样本个数）移到概率列**表头的 `title`**；「不看当前水位」那条**刻意留在卡面上**——用户当前正处在 FGI 28 贴着 25 线的位置，这条恰恰最吃紧，藏起来等于在最需要它的时候看不到。顺/逆势的解释本来就在每行自己的 `title` 里，不受影响。Playwright（`v824.js` → `v825.js` 共 56 项）：注脚长度 <160 且**正则断言恰为两句**、两句各自的内容、表头 title 仍带两条方法论局限（确认没丢）、其余 v824 的 53 项全部延续。`v815` 30 / `v814` 36 / `v813` 23 / `v812` 26 / `v809` 23 / `v807` 21 / `v806` 34 / `v792` 33 / `v790` 25 / `v788` 55 / `v787` 42 / `v786` 21 / `v783` 24 / `v782` 27 / `v775` 18 / `v774` 29 / `v820` 152 / `v821` 71 / `v822` 57 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `audit` 27 复跑全绿。 |
| v826 | **订正 v825 那条方向性说反的局限说明**（用户：「这个概率还是不太懂咋计算的，是不是可以拿来作为实际使用呢？」——解释算法时自查发现的）。v825 在概率列表头的 `title` 里写「均值回复的指标停在极端位置时，真实概率比它更高」，**这句话有一半场景是反的**。用合成 OU 序列（均值回复、封顶 0–100、20 万天）实测：指标停在低位(<30)时，**继续往下**跌 3 点的真实概率 54.4% 而无条件基准率 80.7%（基准率**高估 26pp**）、跌 6 点 33.9% vs 68.4%（高估 35pp）；而**往均值方向**涨回 12 点的真实概率 92.2% vs 基准率 44.9%（基准率**低估 47pp**）。偏差方向取决于阈值朝哪边，不能笼统说"更高"。用户当时正处在 FGI 28（贴着 25 线）的位置，卡上「布局 35%」是朝极端走的那一侧、真实概率应当**低于** 35%，而「正常配置 <0.1%」是朝均值回的那一侧、真实概率应当**远高于** <0.1%——**两条偏差相反且同时出现在一张卡上，所以连排序都可能是反的**。`title` 改为写明两个方向的偏差相反，并补上「这个数本身误差也很大」。**只改这一句文案与文档，算法与排序未动**——真正的修法（按当前水位做条件基准率）是一次设计变更，需要先定方案（条件化只适用于 FGI/RSI/VIX 这类有界均值回复序列，价格不适用；且分窗口后样本会从 230 个掉到几十个）。Playwright（`v825.js` → `v826.js` 共 58 项）：新增两项断言——title 写明两个方向偏差相反、确认不再有「真实概率比它更高」那句错话；其余 56 项延续。`v822` 57 / `v821` 71 / `v820` 152 / `v815` 30 / `v814` 36 / `v813` 23 / `v812` 26 / `v809` 23 / `v807` 21 / `v806` 34 / `v792` 33 / `v788` 55 / `v783` 24 / `v782` 27 复跑全绿。 |
| v827 | **概率改为按当前水位条件化 + 四档粗显示 + 删掉方向说反的「顺势/逆势」**（用户追问「那最早的那个日均波动方案呢？」后，用决定性实验定方案并由用户选定）。**①先做实验再下结论**：同一批情形预测「哪一档先被碰到」，三档均值回复速度各一组（样本约 500，标准误 2.1pp）——σ 距离 65.9/66.7/67.2%、无条件概率 66.7/66.9/67.6%、**条件概率 70.3/73.0/72.6%**。结论对我自己不好看：**σ 与无条件概率没有可测差别**（0.3–0.8pp 全在噪声里），也就是 v823 把 σ 换成概率在准确度上什么都没换来；换来的只是「能表达两项同时」与「看得懂的单位」。**只有按水位条件化真的有改善**（+5pp，三档速度下都稳定）。**②条件化**：`nextProb`/`nextProbJoint` 新增 `lvl` 参数，只数「起点水位跟今天差不多」的窗口；FGI/RSI/VIX 三条做（带宽 ±5 点 / ±20%，1×→2×→3× 逐级放宽，仍不够才退回无条件），**价格与均线差刻意不做**（价格没有「正常水位」，按水位分组等于按年代分组）。三种口径在每行 `title` 里各自说清楚，退回无条件那行还写明「会高估朝极端走的方向、低估朝均值回的方向」。实测排序确实翻了：用户那组读数下，往均值回弹的「RSI 涨破 65」（条件 97.2% vs 无条件 27.4%，差 69.8pp）升到第一，往极端走的「布局」退到第二——正是 v826 预言的方向。**③四档粗显示**：`35%` 这种两位数精度撑不起来（重叠窗口的独立样本只有 `窗口数÷20` 个，标准误约 ±14pp），改为 ≥40% 较可能 / 15–40% 可能 / 3–15% 不太可能 / <3% 基本不会，用词 + 明度梯度，不再用 mono 数字；精确值、样本量、口径全退到 `title`。**④删除「顺势/逆势」**：实现前先验证它的前提，结果是反的——控制住水位后，近 20 日在往下漂时再跌 6 点的概率 62.7%/71.6%，往上漂时反而 79.1%/83.0%，均值回复序列里「最近在跌」让继续跌更**难**，这个标签对 FGI/RSI/VIX 三条全是反的。JS 与 CSS 一并清零，**不要加回来**。Playwright（新增 `v827.js` 53 项，取代 `v826.js`）：条件化后排序确实变了且仍按可能性降序、**每行概率与 Node 侧独立条件化重算逐项一致**（97.2% / 0% / 34.8%，连样本量 71/43/230 都对上，不复用 desk.js 任何代码）、条件与无条件差 69.8pp 确认不是走过场、三种口径的 title 各自正确、可能性列不再出现任何数字、四档有视觉梯度、`.nx-dir` 全站清零、注脚仍是两句两行、防守场景与组合闸门不受影响、手机端。**自测抓到一个我自己的断言 bug**：「表格里不再出现百分比」是错的——「现值 → 阈值」列本来就有 `−4.0%` 这种价格百分比，已收窄到只断言可能性那一列。`v822` 57 / `v821` 71 / `v820` 152 / `v815` 30 / `v814` 36 / `v813` 23 / `v812` 26 / `v809` 23 / `v807` 21 / `v806` 34 / `v792` 33 / `v790` 25 / `v788` 55 / `v787` 42 / `v786` 21 / `v783` 24 / `v782` 27 / `v775` 18 / `v774` 29 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `audit` 27 复跑全绿。 |
| v828 | **粗档由四档改为三档**（用户：「分成三档的话呢可以」）。`BANDS` 从「≥40 较可能 / 15–40 可能 / 3–15 不太可能 / <3 基本不会」改为 **「≥40% 较可能 / 10–40% 可能 / <10% 不太可能」**。**最低档刻意不叫「基本不会」**：合并后那一档会一直盖到 10%，而 10% 的事在 20 个交易日里是 11 次碰上 1 次，把它说成「不会」等于帮读者把一个真实风险划掉——宁可对那些真正 0/380 的行说得保守一点，也不对 9% 的行说得太满。CSS 的 `.nx-p.no` 随第四档一并删除（`.none` 保留给样本不足的 `—`），`.lo` 直接接到 `--fg-3`，三档的明度梯度反而比四档更分得开。表头 `title` 与注脚同步改为三档，并写明最低档为何不叫「基本不会」。Playwright（`v827.js` → `v828.js` 共 55 项）：新增两项断言——全卡确认不再出现「基本不会」、title 写明最低档的命名理由；其余 53 项延续（每行概率仍与 Node 侧独立条件化重算逐项一致）。`v822` 57 / `v821` 71 / `v820` 152 / `v815` 30 / `v814` 36 / `v813` 23 / `v812` 26 / `v809` 23 / `v807` 21 / `v806` 34 / `v792` 33 / `v790` 25 / `v788` 55 / `v787` 42 / `v786` 21 / `v783` 24 / `v782` 27 / `v775` 18 / `v774` 29 / `cycle5` 60 / `v768ui` 12 / `v769` 20 / `audit` 27 复跑全绿。 |
| v829 | **波动画像：SMH 按成立日起算 + 当天那一档带涨/跌颜色标签**（用户两条）。**①成立日起算**——SMH 的卡片此前从 2000 年算起，而那一段根本不是这只基金：VanEck 2011-12-20 换股接管了这个代码，此前是 Merrill Lynch 的 Semiconductor HOLDRS 信托（已联网核实）。Yahoo 按**代码**给一条连续序列，于是「典型波动」这把尺子被 2000–2002 年那段半导体行情定了下来，最大单日与极端档占比也全部来自另一只产品——而这张卡的用处（止损距离、安全垫、行权价）问的是这只基金**现在**能动多少。**没有自动判定的办法**：`meta.firstTradeDate` 给的是这个代码的首个交易日（对 SMH 就是 2000 年那个 HOLDRS 的日子），换壳当天又是连续交易、没有停牌缺口可以认，所以只能像 `api/holdings.js` 的成分股那样手工维护一张小表 `MV_INCEPTION`——**但结果必须写在卡片上**（`.mv-inc`：成立日 + 丢掉多少个交易日 + 为什么），不静默砍数据。只收录了 SMH 一条（唯一核实过的），没有顺手把同批 HOLDRS 转换的 OIH/BBH/RTH 一起编进去。裁剪用 `m.d > inc.date` 而不是 `>=`：日涨跌幅的日期是**后**一天，成立日那一笔算的是「前一天收盘 → 成立日收盘」，前一天还是旧产品的价格，正是换壳的接缝；砍完不足 30 笔就不砍、也不声称砍了。统计缓存 key `trendo_mv_stats_v1 → v2`（v1 存的是未裁剪的旧统计值，当天打开会直接命中、看不到修正），v1 在脚本加载时一次性删除。**②涨跌颜色标签**——频率表里「今天落在哪一档」此前只靠整行底色标出来，那只说了「是这一档」、没说今天是涨还是跌，而方向是读这张表时第一个要知道的（跌 2× 和涨 2× 对持仓的意思完全相反）。新增 `mvNowTag()`：`.mv-now-tag.up/.down/.flat` 三套颜色 + 文案「今日上涨 +1.52%」；**行底色继续表示「在这一档」、方向交给徽章，两者各管一件事不重复编码**（实测涨与跌两次渲染的行底色逐字相同）。平盘那档用 `mvAbs1` 不印正负号——`mvPct1(0)` 会印成 `+0.00%`，跟「平盘」自相矛盾。**本环境拿不到真实数据**：Yahoo 与 stockanalysis 均被代理策略拒绝（`connect_rejected` 403），成立日由联网检索核实、分布由合成序列验证。Playwright 回归（`v820.js` → `v829.js` 共 199 项，新增场景 19/20/21）：合成 SMH（2008-01-01 起 |日涨跌|≈4% 的 HOLDRS 段 + 换壳当天一个 +30% 接缝 + 之后 300 天中位 1.00%）验证——卡片明写成立日与原因、**丢掉的笔数 1,449 与 Node 侧独立重算一致**、全历史窗口 N=300 且起始日是 2011-12-21（2008 年那段完全不在窗口里）、典型波动 = 1.00% 而不是被前段拉高的值、最大单日是 +6.00%/−4.00% 而那个 +30% 接缝不在其中；未登记的代码窗口仍从数据第一天起、不显示那一行；涨/跌/平三种报价下徽章的类名、文案、实际渲染色（对 `--up`/`--down` token 逐字比对）、所属档位、行底色不随方向变、手机端文案不裁剪且无横向溢出。23 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v830 | **波动画像：按钮文案改「分析」+ 不再保存分析过的代码**（用户两条）。①提交按钮 「查看」→**「分析」**，加载态「查询中」→「分析中」。②**删除「最近」那一排 chip**：`MV_RECENT_MAX`/`mvRecent()`/`mvPushRecent()` 与 `trendo_mv_recent` 这个 localStorage 键全部移除，本地残留在脚本加载时一次性 `removeItem` 清掉。**为什么该删**：这个模块查一次就看完了，没有「回到上一次查的那个」这种需求，留一份历史记录只是多一个要同步、要清理的存储键；而输入框本来就会回填当前正在看的代码（v818），「现在展示的是哪一个」这件事已经有人回答了。chips 因此只剩「现持仓」一排，跨排去重的 `seen`/`take` 随之简化为一次 `new Set(HOLDINGS.map(...))`。Playwright 回归（`v829.js` → `v830.js` 共 207 项）：场景 11 改为断言分析完 `trendo_mv_recent` **仍为 null**（统计值缓存 `trendo_mv_stats_v2` 与跨日失效不受影响）；场景 17 重写——11 只真实持仓 + 2 只模拟仓 + 自选 + 一份**旧的 `trendo_mv_recent` 残留**，断言页面上只有一排 chip、11 只全列、残留里的 QQQ/VOO 不再出现在 chip 里、该键被清掉、换行 chip 不顶到标签下方、手机端同样一排无溢出；场景 16/18 的按钮文案断言同步改为「分析」/「分析中」；源码层 6 项确认三个函数/常量清零、不再写入该键、`chipRow("最近"` 已删。23 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v831 | **波动画像空态文案精简**（用户：「空状态的文案更新为输入一个代码，分析波动信息」）。`.mv-empty` 从「输入一个代码，看它自己平时一天能动多少。档位不是写死的百分比，而是按这只票的典型波动长出来的。」改为**「输入一个代码，分析波动信息。」**——那句关于档位口径的解释在**出结果之后**的卡片底部 `.mv-note` 里本来就完整写着，空态重复一遍只是让第一屏变长。本版只动这一行文案。Playwright（`v830.js` → `v831.js` 共 207 项）：场景 1 的空态断言从「含『典型波动』」改为逐字匹配新文案；其余 206 项延续。23 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v832 | **波动画像输入框占位文案精简**（用户：「输入框里的文案就是输入代码给出波动分布」）。`#mv-input` 的 `placeholder` 从「输入代码看它的日波动分布… e.g. SMH」改为**「输入代码给出波动分布」**——举例代码（SMH）由下方「现持仓」那排 chip 承担，而那排 chip 给的是用户自己真的持有的代码，比占位里硬写一个固定例子更有用。本版只动这一行文案。Playwright（`v831.js` → `v832.js` 共 208 项）：场景 1 新增一项逐字断言 `placeholder`；其余 207 项延续。23 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v833 | **修掉「今天才切换的周期却显示已经持续了好几个交易日」**（用户报）。**根因不是分段算错，是两个数不同源**：v802 把周期分析卡的头部改成显示 `live`（盘中实时价 + 今天的 FGI 读数，与顶部综合建议横幅同一个对象）之后，旁边那一格天数仍在读 `ah.current.days.length`——**已收盘回放的末段**；而回放的 FGI 是按**前值补齐**的（`/api/feargreed` 的 `history` 不一定含今天，可能滞后数日），于是末段还是上一档，页面就把**上一档的天数**挂在了新状态的名字旁边。`git stash` 对照复现：FGI 历史滞后 4 天时头部写「**止盈 · 3 个交易日**」，而那 3 天是「正常配置」的——FGI 滞后几天，这个数就虚高几天。分段逻辑（`segs` 按 `id` 聚合）本身没问题，`buildPhaseHistory`/`buildAdviceHistory` 一行未动。**修法**：抽出共用的 `heldOf(hist, live)` + `heldHTML(h)`，立下不变量「**这个天数必须描述头部正在显示的那个状态**」。`live` 与回放末段不同档时**不报数字**，改写「今日切换 · 待收盘确认」（新增 `.mkp-held em`，警示色 + `cursor:help`），上一档的天数退到 `title`（信息不丢，但不会被读成新状态的寿命）；同档时照旧报数字，`title` 补上该段的起止日期。**运用到全局的三处**：①周期分析卡（bug 本体）；②「距下一状态」卡——此前不同档时整块不显示，读者看不出是「刚切换」还是「这张卡少了一块」，现在同一套文案与 `title`；③**VOO 和 VIX周期卡显式传 `live = null`**——它头部显示的是回放末段本身（live 差异由单独一条 `.mkp-pending` 承担），名字与天数同源，不受影响，但走同一个渲染函数、把这条口径写在调用点上。Playwright 回归（新增 `v833.js` 42 项）：构造方向轴全程顺风（不被防守闸门短路，v802 的教训）、RSI 压在中性区使 FGI 成为唯一翻转来源的独立数据集——FGI 历史滞后 4 天时头部确认不再出现「个交易日」、`title` 点名上一档且其天数 = 色带末段的天数（实测 3 天，即此前被误读的那个数）、pending 提示仍在、两张卡的 `title` 天数一致；FGI 不滞后时两张卡报同一个天数且无「今日切换」文案；FGI 历史含今天、今天才翻档时正确报「1 个交易日」而不是好几天；手机端 390px 文案不裁剪、无溢出；源码层 7 项（含两张回放卡都走 `heldHTML`、`heldOf(ph, null)` 显式传参）。23 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v834 | **回放只含已收盘的交易日：盘中那根未走完的「今天」不再算一个交易日**（用户：「上周五还是分批参与，这周一正在开盘的时候变成了正常配置，但是已持续展示的为三个交易日」）。v833 只修了「live 与回放末段不同档」那条路；这次是**两档 id 恰好相同时仍然偏大**的另一半。**查到的真因**：`/api/history` 代理的 Yahoo `interval=1d` **盘中就会给出今天这一根**，close 填的是当时的实时价（`api/history.js` 不做任何过滤），而两张回放卡把它当成一个走完的交易日——所以「3 日」里有一天就是今天这根未收盘的；同时 `.mkp-pending` 写着「下方色带只画已收盘的交易日」，而色带其实画了今天，**那句话是假的**。新增 `isLiveSession(dateStr)`（`日期 === etNow().date && et.mins < 16*60`，美东 16:00 之前含盘前的占位 bar 一并算未收盘），`buildPhaseHistory`/`buildAdviceHistory` 都在**窗口裁剪之前**丢掉这一根；16:00 之后它已定格、照常计入，周末/假日的最后一根日期对不上今天、不受影响。`span.to` 因此恒为最后一个已收盘交易日，头部文案改写为「**已收盘连续 N 日**」把口径摆在面上。**顶部横幅与三轴卡一行未动**——它们的职责就是「现在」。**剩下那部分差异是结构性的、修不掉，改为写在 `title` 里**：回放用**收盘价与当天的 FGI 历史**重算，而盘中屏幕上显示的是**实时价 + 今天的 FGI 读数**，同一天两者可能落在不同档（RSI 盘中 44.6 落进情绪偏冷、收盘回到 46 就不是了），所以「上周五当时看到的那一档」与回放给周五的判定不一致**不是算错**；横幅的历史没有任何地方记录过（v799 刻意否决了攒快照，理由仍成立），**不要为了迎合记忆改成攒快照**。**顺带**：①`mkNextStateHTML` 里 v833 手写的那份 `title` 改为复用 `heldOf()`——两处措辞已经脱节（回归测出来的），现在三张卡同一个口径同一份文案；②删掉 `mkPhaseHTML` 的死参数 `settledDate`（与 v803 删掉的 `scope` 同类，从定义起就没被模板引用过）与随之作废的 `benchDate`、`pending.settled`。Playwright 回归（新增 `v834.js` 37 项，`page.clock.setFixedTime` 固定美东时钟）：**复现用户场景**——最后一根日线就是今天、周五及更早为分批参与、今天 FGI 回到 50，盘中（美东周一 10:00）头部确认不报任何天数而写「今日切换 · 待收盘确认」、窗口止于 10-02 而不是今天、`title` 点名上一档并写明今天那根不计入；**同一份数据收盘后（17:00）正确报「已收盘连续 1 日」**、窗口推进到 10-05、pending 消失；全程同一档的数据集下盘中 2 日 → 收盘后 3 日（恰好差 1）而两档窗口都顶到 200 根上限、色带末段天数与头部同源；周六打开时最后一根（周五）**不被误丢**；盘前 08:00 同样不计入；手机端 390px 文案不裁剪无溢出；源码层 7 项。`v833.js` 的 5 项红灯全部是它自己写死的旧措辞（`持续了 N 个交易日` → `连续 N 个已收盘交易日`）与写死的版本号，订正后 39/39——它测的是「最后一根不是今天」那条路，与 v834 的固定时钟场景互补，继续保留。23 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v835 | **各阶段距离：判据改为不可拆的单元，窄屏一条一行**（用户：「周期系统分析模块的各阶段距离的文案在手机端展示不太对」）。先在 390px 实测再动手——判据此前是 `join(" · ")` 拼出来的连排文字，手机端内容宽只剩约 310px，于是**在判据名中间断行**：「半导体 / 订单 · backlog 掉头」「AI capex 债 / 务融资占比」「美联储政策 / 利率（加息/降息）」全被折断，第 2 阶段那行六条挤成四行后 `·` 分隔也看不出边界，分不清哪个名字配哪个状态。**修法**：每条判据包进 `.cyc-next-it`（`display:inline-flex`），名称 + `→状态` + 可选「自动项」成为一个**不可拆的单元**，行只在条与条之间断——这一条在**任何宽度**下都成立，桌面端 1400px 的长行同样不再中途断名。分隔符从文本 `join` 改为画在**后一条**的 `::before` 上，所以它永远跟着下一条走、不会被孤零零留在行尾（换行时读作项目符号）。**≤560px 再进一步**改成 `display:flex` 一条一行并关掉分隔符；断点刻意不取全站的 768px——名称不被折断已由 inline-flex 保证，561–768px 连排只要 2–3 行，一条一行纯属白占纵向空间（实测 768px 下 2 行 vs 一条一行的 8 行）。Playwright 回归（新增 `v835.js` 32 项）：390px 下第 2 阶段六条**各占一行**（六个不同的行位置）、每条名称只占 1 行、「→状态」与名称同行、用户会读到的三个长名称逐个断言完整、无一条越过行右边界；360px 同样成立；561px 确认回到 `inline-flex`、六条只占 3 行、除第一条外都带 `·`；桌面 1400px 条数与配对不变；源码层 6 项。**自测抓到一个假通过**：改动前 `.cyc-next-it` 根本不存在，空数组上的 `every()` 恒为真，那几条「没有一条被折断」会假通过——改用 `all()` 强制要求列表非空后，`git stash` 对照确认改动前 15 项红灯、改动后 0 项。顺带确认 769/900px 的横向溢出改动前后完全相同（v615 记录过的预置 off-canvas `#drawer`，与本版无关）。26 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v839 | **跨设备同步的冲突判定从时钟改为服务端版本号 `rev`，并补上 409 合并、期权墓碑、后台 worker 字段级写回**（用户：「期权页在电脑上已经更新好的记录，从平板端刷新网页进去后记录又消失了」）。先搭了两设备复现环境（`devices.mjs`：两个浏览器上下文 + **真实** `api/data.js` 共享一份内存 Redis；`worker.mjs`：直接驱动**真实** `api/order-check.js`），改动前 10 个场景里 4 个丢数据，根因三条：①**纯拉取也会把 `savedAt` 写成本机「现在」**（`applyCloudData` 末尾的 `saveLocalOnly`），于是一台只是打开过 app、内容还是旧的平板就显得比真正做了修改的那台更新；②`savedAt` 取自各设备自己的墙上时钟，平板快 30 分钟时它的旧快照会被服务端当成正当的新写入（v837 的闸门只拦**严格更旧**的）——S9 精确复现用户症状：电脑 2 笔 → 平板打开后页面与云端双双变回 1 笔；③`api/order-check.js` 把函数开头读到的 blob **整块**写回，期间别的设备推的期权记录被几十秒前的旧副本抹掉，而且绕过 POST 闸门、还把 `savedAt` 刷成"现在"，所有设备随后都拉到这份被削掉的 blob。修法：**服务端维护单调 `rev`，客户端带 `_baseRev` 做乐观并发**（不等即 409、一个字不写；老客户端退回 savedAt 闸门），`trendo_v4_rev` 落盘、`adoptCloudVersion()` 拉取后采用云端的 rev 与 savedAt、`syncOnStartup` 判定改为比 rev；**409 改为合并**（`_localOnlySnapshot`/`_mergeLocalOnly` 把本地独有的记录并回云端版本再基于新 rev 重推，只对 id 可判重的追加型集合生效，单值字段仍云端优先）；**期权删除补墓碑**（`tombAdd("p",id)` 两个入口 + `applyCloudData` 按墓碑过滤），否则合并会把刚删的救回来；**worker 写回前重新 GET、只覆盖模拟仓四个字段并 `rev++`**；顺带**演示模式不再向云端写入**（示例数据经 `applyCloudData` 会落盘，再推上去会把真实 blob 换成示例数据）。回归：`devices.mjs` 34 项（S1 基准/S2 纯拉取不推高时间戳/S3 期权页自愈写入/S4 关页面 sendBeacon/S5 rev 管线含 409 拒收与老客户端兜底/S6 删除是终态/S7 两台同时在线/S8 全新设备/S9 用户症状/S10 并发编辑两笔都留下）、`worker.mjs` 15 项（竞态注入后两笔期权都在、挂单正常成交、rev 递增、源码层确认不碰 realOptions/holdings/closed/cycleCheck/analysisHistory/modelPicks）；改动前 `devices.mjs` 6 项红、`worker.mjs` 5 项红。`v838` 56 / `v837` 30 / `api837` 21 / 六页冒烟 18 复跑全绿。 |
| v840 | **三台设备：C 几天没开、一打开不许顶掉 A/B** + **云端历史改名/5 份/北京时间** + **手机端期权开仓弹窗删掉「开仓时标的价」**（用户三条）。**①三设备**——先把场景做进 `devices.mjs` 再下结论（S11 三台真实上下文 + S12/S13 直打真实 handler）：v839 的 `rev` 闸门对**跑着新 JS** 的 C 已经是对的（S11 在修改前就通过：C 的本地 rev 落后 → 拉取、不推，之后 A 继续改仍写得进去）。真正剩下的那条路径是 **C 还在跑缓存里的旧 JS**——SW 的导航请求「先给缓存 shell 再后台刷新」，所以 C 冷启动的第一个会话必然跑旧 `desk.js`，而旧代码的载荷**不带 `_baseRev`**、还会在纯拉取时把 `savedAt` 刷成"现在"，配上偏快的时钟，`savedAt` 那套判定必然放它过去。S12 修改前实测：云端 3 笔期权 + 1 笔持仓被一份五天前的旧快照**整块覆盖成 1 笔期权 + 0 持仓**（200 接收、rev 还前进了），与用户描述逐字吻合。修法：**云端 blob 已有 `rev` 时，不带 `_baseRev` 的推送一律 409**（`needsRefresh`，一个字不写）；**云端还是无 rev 的老 blob** 时才退回 `savedAt` 判，并补一道「七个 id 可判重集合任一**变少**就拒收」的闸门（纯新增照常放行，第一次成功写入就种上 `rev`、窗口自动关闭）。另补**真实持仓/已平仓的删除墓碑**（`"rh"`/`"rc"`，与模拟仓 `"h"`、挂单 `"o"`、期权 `"p"` 同一套）：否则 409 合并会把另一台刚删掉的那笔从云端版本里救回来；墓碑**只用在 `_mergeLocalOnly`、不用在 `applyCloudData`**（纯拉取时云端那份在 CAS 下就是权威，在那里过滤只会多出「删了再重开」的误伤风险）。**取舍**：宁可让旧 JS 的设备暂时存不上（刷新即恢复），也不让它抹掉另外两台已写入的记录。**②云端历史**——「云端历史快照」→「**云端历史**」、按钮「查看历史快照」→「**历史云端记录**」、`SNAP_KEEP` 10→**5**；**按天去重改用北京自然日**（按 UTC 会把北京的晚上切到前一天：同一个晚上的两次写入各留一份、白天的改动反而被合并掉），目录与列表的时间**一律按北京时间渲染**（原来标的是 UTC）。**留的是哪一份：更新前的那一份**——LPUSH 的是 `prev`（被这次写入覆盖掉的内容），它存在的意义就是「万一这次写入是错的，能回到上一版」；新增 `_snapAt` 记下被覆盖的时刻，列表里一并显示（`savedAt` = 那份内容自己最后被改动的时刻，`snapAt` = 它被覆盖的时刻，两个不是一回事）。**③手机端**（≤768px）隐藏 `#opts-row-underlying`——它是选填字段，不填时「开仓日就是今天」会自动取实时价、补录过去的留空，与填了空值完全等价，所以隐藏不丢任何能力；开仓日期因此占满整行（实测 356px = 外层行宽）。回归：`devices.mjs` 扩到 62 项（S11 三设备含最坏组合「C 时钟偏快 30 分钟 + 五天前的 rev」、S12 旧 JS 拒收、S13 过渡窗口不许变少、S14 云端历史 5 份/北京分天/留的是更新前那份），修改前 18 项红；新增 `v840.js` 39 项（面板文案、目录按北京渲染两个「UTC 日期与北京日期不同」的时间戳、手机端字段消失且开仓日期占满、桌面端不受影响、源码层 10 项）与 `deltomb.js` 9 项（真实持仓/已平仓删除功能不变 + 墓碑落盘 + 重开不被旧墓碑挡掉）；`worker.mjs` 15 / `api837.mjs` 21（LTRIM 断言按 5 份更新）/ `v838.js` 56 / `v837.js` 30 / 六页冒烟 18 复跑全绿。 |
| v841 | **云端历史支持左滑删除 + 手机端期权弹窗不再撑出屏幕**（用户两条）。**①删除**——服务端新增 `DELETE /api/data?key=&snap=N&at=<savedAt>`：Redis 没有「按下标删除」，用 `LSET` 写哨兵再 `LREM`；**位置索引会整体后移**（期间一次新留档 LPUSH 就让第 1 份变第 2 份），所以请求必带这一份自己的 `savedAt` 作护栏，不符即 409、一个字不删，而客户端**删完必须重新拉目录**、不能只把那行从 DOM 摘掉（否则后续点「删除」会打到错位的下标）。交互：手机端左滑（`.sp-snap-item` 外层 `overflow:hidden` + 删除按钮垫底 + `.sp-snap-row` 平移；阈值 `SNAP_DEL_W/2`，横向位移须大于纵向、`touch-action:pan-y`，否则把同步面板的纵向滚动吃掉；滑开一条自动收起其他；已滑开时第一次点行只用来收起、不触发「恢复」），**鼠标设备改为悬停把行推开**（`@media (hover:hover) and (pointer:fine)`）——左滑在桌面上不存在，不给它留个点不到的按钮。**②弹窗撑出屏幕的真因是 iOS 特有的，Chromium 复现不出来**：先在 390/360px 量过——弹窗 `scrollWidth === clientWidth`、无一个元素越过右缘，所以不是布局算错。真因两层：(a) **iOS Safari 聚焦 `font-size < 16px` 的输入框会自动放大整页**（`.form-input` 是 12.5px），放大后页面就比屏幕宽、要手动捏回去，而日期那一格点一下必然聚焦 → 最明显；(b) 日期输入内部 shadow DOM 自带按内容算出的最小宽度，外层 `width:100%` 管不住它，而装它的 `.form-row` 是 flex 项、默认 `min-width:auto`，于是整行从里面被顶出容器。修法：手机端把弹窗里所有输入框提到 16px（不用 `maximum-scale`，那会连带禁掉用户自己的缩放）、给 `.modal .form-row` 与 `::-webkit-date-and-time-value`/`::-webkit-datetime-edit` 放开 `min-width`、并把「行权价+到期日」「数量+权利金」「结算字段」这类两列行在 ≤480px 改为纵向堆叠（16px 字号下一个带日历图标的日期控件在半栏里放不下）。**桌面端逐项未变**（先用 `git stash` 量过基线：字号 14px、到期日 422、弹窗 480，改动后完全相同）。回归：新增 `v841.js` 63 项（左滑阈值/回弹/只开一条/滑动不发请求、DELETE 带 at 护栏且删完重拉目录、**索引前移后再删仍打对那一份**、409 不误删并提示、桌面悬停露出、390/360 两档无横向溢出 + 日期 16px + `min-width:0` + 两列堆叠、桌面基线逐项一致、源码层 10 项）；`devices.mjs` 扩到 74 项（S15 真实 handler + 内存 Redis：删中间那份后其余顺序不变、哨兵不残留、at 不符 409、越界 400、不存在 404、删历史不动主 blob 与 rev）；`v840` 39 / `deltomb` 9 / `v838` 56 / `v837` 30 / `api837` 21 / `worker` 15 / 六页冒烟 18 复跑全绿。**自测抓到我自己两个假断言**：`getComputedStyle(el).flexDirection` 对非 flex 元素也返回 `"row"`（初始值），拿它断言「桌面仍是两列并排」永远为真——实测 `#opts-row-strike-expiry` 在卖出模式下其实是 `display:block`（JS 把 `style.display` 设成 `""`、把 HTML 里的内联 `display:flex` 擦掉了），两列本来就是上下堆的；以及「到期日只占半栏」这个期望压根没先量基线。 |
| v845 | **补掉最后一条丢数据的路：本地未推送的改动会被拉取整块覆盖**（用户问「多个设备的记录覆盖问题到底有没有更新好」，复核时实测发现的）。先把三套同步复现跑一遍确认 v839/v840 的修复仍然成立（`devices.mjs` 74 / `worker.mjs` 15 / `api837.mjs` 21 全绿），然后专门查了一条我不确定的路径并**复现出真的丢数据**：`syncOnStartup` 的拉取分支（`云端 rev > 本地 rev`）直接 `applyCloudData()` **整块替换**，而 `_mergeLocalOnly` 此前**只挂在 409 那条路上**。于是——用户记了一笔 → 推送失败（离线 / 5xx / pagehide 的 `sendBeacon` 读不到 409，409 合并路径压根不触发）→ 另一台设备写云端把 `rev` 推高 → 这台下次打开，那笔只在本地的记录从 localStorage 与内存里一起消失。`offline.mjs` 用**真实 UI + 真实 `api/data.js`** 三阶段复现（A 在 POST 返回 503 时记一笔 → B 写云端 rev=7 → A 带着自己那份 localStorage 重开）：改动前关键断言红，记录确实没了。**根因是 `_dirtySinceSync` 只活在本次会话里**，而丢数据发生在跨会话。新增落盘的 `trendo_v4_dirty`：`saveToStorage()` 置位（`saveDerived()` 不置），**只在 fetch 推送拿到 200 时清除**——`sendBeacon` 读不到响应，乐观清除等于把保险丝拔了，留着最多下次打开多发一次幂等 POST。拉取分支改为「有未推送改动时走 409 那条已验证的路」：`_localOnlySnapshot()` → `applyCloudData()` → `_mergeLocalOnly()` → 基于新 rev 重推（实测 `POST → 200 baseRev 7`，云端变成 `[CLOUD1, 本地那笔]`、rev 8）。**顺序刻意不换**：`applyCloudData` 先吸收云端墓碑，所以另一台删掉的记录不会被这台的旧副本救回来；**没有未推送改动时保持 v840 的行为不变**（纯拉取时云端是权威，不合并，避免「删了再被救回来」的误伤）。**两条仍然留着的边界已写进文档**：同一条记录在两台设备上各改一次时云端那份胜（`_mergeLocalOnly` 只并入本地独有的记录）；`notional`/周期清单这类单值字段不合并。Playwright/Node 回归：新增 `offline.mjs` 8 项（A 本地记下且留下标志、推送失败时云端确实没有、重开后云端那笔拉到本地、**本地那笔仍在**、它最终也进了云端、B 那笔没被覆盖、标志在 200 后被清掉），`git stash` 对照确认改动前 3 项红。**自测抓到我自己两个 fixture bug**：①第一版把 dirty 标志直接 seed 进 localStorage，等于预设结论——改为完整走真实流程（UI 记一笔 + POST 503）；②脚本里留了一段重复的云端初始化，把阶段 1 污染成「A 先拉到了 CLOUD1」，于是 `myId` 取到的是 CLOUD1、关键断言变成恒真，而 `rev` 相等让启动同步走了「什么都不做」分支——新代码根本没被执行到。清掉之后 8/8。`devices.mjs` 74 / `worker.mjs` 15 / `api837.mjs` 21 / `v844` 62 / `v843` 56 / `v842` 48 / `v841` 63 / `v840` 39 / `v838` 56 / `v837` 30 / `deltomb` 9 / 六页冒烟 18 复跑全绿。 |
| v846 | **「多个设备不同时间打开会不会被覆盖」的专项审计：查出四个同类缺口 + 关掉服务端 CAS 的并发窗口**（用户追问「是不是确定不会被覆盖」）。按「所有写云端的路径 × 所有被 `applyCloudData` 整块替换的集合」逐个对账，先写测试复现再改——`stagger.mjs` 首轮 31/5 红，`race.mjs` 把并发窗口打出来。**①模拟仓四个集合没进合并**（`simHoldings/simClosed/simPending/simClosePending` 不在 `_localOnlySnapshot`/`_mergeLocalOnly` 里）：「本地记了一笔模拟仓没推上去、期间另一台写了云端」那笔被整块抹掉，与 v845 修的期权记录是同一个坑换了个数组；并入时带上各自墓碑类型与两道防孤儿闸门（挂单 symbol 已有持仓=早就成交过、平仓挂单无对应持仓，见 v822）。**②「撤回平仓」不立墓碑**：`restoreClosedPosition`/`simRestoreClosedPosition` 删掉已平仓记录却没立 `"rc"`/`"sc"`，另一台有未推送改动的陈旧设备一打开就把它救回来，**同一笔交易同时出现在持仓中与已平仓**、还推回云端；除补墓碑外，合并里另加「这笔交易现在是持仓中就不并已平仓记录」兜住更早版本删掉、没有墓碑的记录。新增墓碑类型 `"sc"`。**③`MODEL_PICKS`/`CYCLE_CHECK` 没数进 `localTotal`**：两者都被整块替换，漏掉它们等于让「只用模型选股/周期清单、没有任何持仓」的用户永远满足 `localTotal === 0`，于是每一次拉取都无视 `rev` 用云端盖掉本地（期权记录踩过同一个坑）。顺带把周期清单从「单值字段、云端优先」改为**按 items/log/history 各自并集**（items 是按判据 id 的映射、log/history 只追加，清空一条判据存的是 `state:"unset"` 而不是删 key，所以并集不会把谁救回来）。**④服务端 CAS 的「读→判→写」不是原子的**：`rev` 比对与 `SET` 之间隔着一次网络往返，交错时序已复现（`A:GET → B:GET → B:SET → A:SET` 之后 B 那笔消失、**而 B 收到的是 200**，于是它清掉未同步标志、记录真的没了）。现实来源不是两台设备同时点，而是**每分钟跑的 `api/order-check` worker 撞上一台设备的推送**。加一把短锁 `trendo:lock:<key>`（`SET … NX EX 8`，重试几次），`api/data.js` 的 POST 与 worker 的回写共用；拿不到锁回 503（客户端 1.5 秒后自己重试一次，未同步标志全程留着），worker 让开这一轮。**「拿不到锁」与「拿锁本身出错」分开处理**：`SET NX` 明确回 null 才算被占着，这条命令报错或返回看不懂的东西时照旧往下走，退回加锁之前的行为——万一上游不支持带 NX/EX 的 SET，也只是回到今天的样子，不会把整个写入链路堵死。**顺带堵掉一个测试陷阱**：这些套件此前 import 的是 `api/data.js`/`api/order-check.js` 的**拷贝**（`data-api.mjs`/`order-check.mjs`），拷贝已经过期——新加的锁在里面压根不存在，测试却一片绿；两个真文件本来就是 ESM，已全部改为直接 import 真文件并删掉拷贝。回归：新增 `stagger.mjs` 36 项（三台轮流各记一笔 union 单调不减、开着不动的页面之后才编辑撞 409 后合并、模拟仓/模型选股/周期清单各自的未推送记录、撤回平仓 vs 合并、已成交挂单不许被并回来，外加一项「真实保存会把 16 个键全部落盘并置 dirty」作为后面用磁盘状态当 seed 的依据）与 `race.mjs` 19 项；`devices.mjs` 74 / `offline.mjs` 8 / `api837.mjs` 21 / `worker.mjs` 15 复跑全绿。 |
| v847 | **Market 页新增「市场宽度 · Breadth」卡（RSP ÷ VOO）**（用户在讨论「还能加什么维度」→「怎么设计宽度」→「哪个最适合当定义」之后选定先做 A）。**为什么是这一个**：真正的宽度要拉 500 只，`/api/history` 单次上限 50 且会推高 CPU、被 Yahoo 限流，做不了；三个替代里 RSP÷VOO 是唯一**覆盖全部 500 只、无抽样偏差、历史十几年**的（行业参与度只有 13 个样本；成分抽样有幸存者偏差且偏大盘股），也是唯一能被真正回放检验的。**设计**：价格趋势 × 宽度趋势的 2×2（宽幅上涨/窄幅上涨/大票领跌/全面走弱），只用 EMA50 一条线、不另造阈值；四个指标格（20日、60日、距50日均线、60日变化分位）+ 200 日迷你图（比值 + 50 日均线虚线）+ QQQE÷QQQ 第二条腿；比值走分红调整后收盘；距均线 <0.3% 提示「状态很容易翻面」；卡底明写「它衡量集中度，不等于上涨家数」。**刻意未接入综合建议**，也**零新增请求**（RSP/QQQE/QQQ 本来就在那次 history 里）。**自测抓到一个小瑕疵**：比值几乎持平时会显示「−0.00%」，读起来像有方向——四舍五入到 0.00 的值改为不带符号也不着色。Playwright（新增 `v847.js` 49 项）：四种状态各一组合成数据，**20日/60日/距均线/分位全部与 Node 侧独立重算逐项一致**，QQQE 行同样对上；位置在 FGI/RSI 行之后、距下一状态之前且间距 20px；贴近分界提示的出现/不出现；缺 RSP 时降级且其余模块照常；裸价有分红漂移时仍按调整后价算；手机端 390px 指标 2 列、无越界无溢出；无 JS 报错。`smoke` 18 / `v844` 62 / `v843` 56 / `v842` 48 复跑全绿。**这个环境访问不了 Yahoo，所以没有用真实 RSP/VOO 数据验证过背离信号本身有没有用**——这是接入综合建议之前必须先做的事。 |
| v848 | **市场宽度卡：加「全部状态与说明」折叠块**（用户：「现在的数值是否靠谱？在这里给出所有的状态并且不太懂每个状态的定义是啥」）。4 种状态各给 条件/含义/留意，统一用「平均一只股票 vs 权重股」解释；命中当前状态高亮；另附 5 条指标说明；首次默认展开、之后记住选择。**测试抓到一个真 bug**：状态键 `"10"`/`"11"` 在 JS 对象里按整数排序，`Object.values` 让「窄幅上涨」排到「宽幅上涨」前面，改为显式 `BREADTH_ORDER`。Playwright（`v847.js` 扩到 63 项）：四种状态全部列出且顺序固定、三段齐全、只高亮当前一条且「当前」徽章仅一个、首次展开/收起落盘/重进仍收起/再展开、含义文案统一、手机端说明改上下排且无越界。 |
| v849 | **市场宽度卡：「全部状态与说明」更名「各种状态解析」、默认折叠、精简文案**（用户要求）。每种状态删掉「留意」一段，只留 条件 + 含义（单条去空白后最长 69 字，v848 时三段合计更长）；唯一要紧的那条提醒并进「窄幅上涨」的含义；指标说明 5 条 → 4 条且各压成一句，「指标说明」小标题去掉。默认折叠改为只有存储值为 `"1"` 才展开（v848 是只要不是 `"0"` 就展开）。Playwright（`v847.js` 67 项）：标题、顺序、两段结构、字数上限、默认折叠且不写存储、折叠一行/展开后高度、展开收起落盘与重进、手机端。**测试自己的一个小坑**：我把「≤100 字」断言写在含模板缩进空白的 `textContent` 上，量出 155，其实是空白——改为去空白后再量（实测 69）。 |
| v850 | **市场宽度卡口径统一为纯 RSP vs VOO 并精简**（用户：「口径不太对，都是用 RSP 和 VOO 的对比，并精炼为最核心的元素」）。删除 VOO-vs-EMA50 价格趋势、QQQE÷QQQ 行、60日变化分位；状态 4→2（等权领先/大票领先，仅比值对 50 日均线）；指标 4 格＝RSP 60日 / VOO 60日 / 比值60日 / 距50日均线；文案与折叠块同步精简。测试 `v850.js` 50 项（四场景数值与独立重算一致）。 |
| v851 | **市场宽度卡全部统一为 50 日 EMA 口径、删除图表**。三格＝RSP/VOO/比值各自距 50 日 EMA；删 60 日涨幅与迷你图；卡底标数据截止日。`v850.js` 46 项（与独立 EMA 重算一致）。 |
| v852 | **市场宽度卡六阶段**（全面扩张/温和扩张/大票领涨/宽度较差/全面收缩/宽度修复，见「市场宽度」小节）。取最近已收盘交易日；VOO、RSP 用裸收盘价对 EMA50，比值用调整后。收盘后与「离触发还差多少」的 VOO vs EMA50 一致。测试 `v851.js` 57 项（六场景与独立重算一致、盘中不计今天）。 |
| v853 | **市场宽度卡改用实时价 + 状态文案去掉「平均一只股票」**。RSP 报价并入既有 quote 请求；盘中替换/追加最后一点，休市或缺报价退回最近收盘并标注。desc/mean 改为明确 RSP=标普500等权、VOO=市值加权的说法（「平均个股」不准确：等权指数里每只权重相同，不是平均股票的涨跌）。`v853.js` 63 项（六阶段 + 实时价三格与独立重算一致 + 缺 RSP 报价降级）。 |
| v854 | **Market 页按属性分成六个区**，用同一个 `.sim-section-label` 分区标题（`sec()`，`.mkt-sec`，区间 50px（第一区 20px） / 区内模块 20px）：今日简报 · 当前状态（综合建议 + VIX/VXN + FGI/RSI，实时价）· 结构与切换（市场宽度 + 距下一状态 + 模型详情）· 周期分析（周期分析 + VOO和VIX周期，已收盘）· 现阶段分析（历史回撤 + 周期系统分析）· 板块信息（板块轮动）。取代原来零散的 `.mkt-module-sep` 分隔线。新增模块请放进对应分区。`v854.js` 71 项。 |
| v855 | 市场宽度死区 0.3%→0.5%（比值日波动约 0.3%，0.3% 太容易翻面）；Market 分区间距 36→56px。各模块左右边缘实测与页面内容区逐个对齐（桌面/手机）。 |
| v856 | Market 分区更名：周期回放→周期分析 / Cycle Analysis，长期参照→现阶段分析 / Current Phase，资金流向→板块信息 / Sectors；区间距 50px，第一区 20px。 |
| v857 | 宽度卡「宽度恶化」→「宽度较差」；各种状态解析顶部新增判定顺序说明（①VOO ②RSP ③仅两者都在上方才看比值 ±0.5% 三档），三档条件改为带括号的白话（高于/不超过/低于 EMA 0.5%）；第一个分区上边距 20→6px。 |
| v858 | 宽度卡「宽度变差」→「宽度较差」；各种状态解析字号对齐其他折叠块（标题/含义 11px、条件 10px）。 |
| v859 | Market 顶部再收紧：页面标题行下边距 20→4px、第一个分区上边距 0；「当前状态」英文改 Now。 |
| v860 | 宽度卡「各种状态解析」每个状态下新增**市值倾向**一行（`BREADTH_STATES[].cap`，超大/大型/中型/小型/微型，✓ 适合 · ○ 小仓 · ✗ 回避；无倾向的空位统一用 ○）。页面上不写市值数值（v861 删除），只标超大/大型/中型/小型/微型；折叠块底部写明「经验假设，未回测，不是信号」。RSP÷VOO 实际只含大型股，测不到小盘，小/微型的倾向是推断，待加 IWM÷VOO 后再佐证。`v860.js` 73 项。 |
| v861 | 宽度卡「各种状态解析」精简：市值倾向图例删掉所有市值数值，只留「✓ 适合 · ○ 小仓 · ✗ 回避。经验假设，未回测，非信号。」；判定顺序说明压成两句。`v861.js` 79 项。 |
| v862 | **市场宽度卡新增阶段色带**（用户讨论后选定：200 日窗口、要「阶段转换」折叠、颜色沿用现有阶段色）。`buildBreadthHistory` 逐日回放六阶段，`breadthReplayHTML` 渲染色带/图例/转换列表，头部与 `heldOf` 口径一致。测试 `v862.js` 62 项（六场景段数/图例天数/末段天数与独立重算一致、待确认、手机端）。未用真实 RSP/VOO 历史验证过各阶段的前瞻意义。 |
| v863 | **Market 页「结构与切换」统一外壳 + 顺序对调 + 改名**（用户三条）。①市场宽度卡不再自带一套 `.mkb-card`/`.mkt-card-label`/`.mkb-state`/`.mkb-note`，改用与周期分析卡同一套：`.mkt-card` + `atitle("市场宽度","Breadth")` + `.mkp-head`（圆点+阶段名+已收盘连续N日+起止日期+右侧注记）+ `.mkp-note`；贴近分界提示改用 `.mkp-pending.mkb-edge`（与「待收盘确认」的 `.mkp-pending` 同样式，但加 `.mkb-edge` 以便区分——不要拿 `.mkp-pending` 判断「是否待确认」时漏掉这个修饰类）。回放不再有第二个头部，held/scope 并进卡片头部。②「距下一状态 · Next State」更名为「**离下一阶段 · Next Stage**」，头部/空态/注脚同用 `.mkp-head`/`.mkp-empty`/`.mkp-note`，删掉 `.nx-head/.nx-now/.nx-held/.nx-empty/.nx-note` 及 `.mkt-next` 额外外边距。③分区内顺序：离下一阶段在前、市场宽度在后（分区副标题同步）。Market 页其余模块的标题早已统一用 `atitle`（`.analytics-card-title`），指标小卡（VIX/FGI 等）保留 `.mkt-card-label` 是有意的（小 tile）。测试 `v863.js` 70 项（含外壳 padding/gap/圆角/外边距与周期分析卡逐项一致、旧类名清零、顺序相邻）。 |
| v864 | **多设备：已成交的出场挂单仍留在队列里 / 被卖掉的持仓复活 / 入场重复**（用户：「入场的已买入，第二天用另一台设备打开，入场都对，出场的却还在挂单队列里，其实已经成交」）。**结论：不是挂单太多，也不是纯粹的同步丢失，是 `_mergeLocalOnly` 的一个漏洞，加一个启动时序竞态。** 复现脚本 `closeq.mjs`（真实 UI + 真实 `api/data.js`）逐字再现了现象。**根因①（用户这次看到的）**：B 带着「未推送改动」标志（`trendo_v4_dirty`）打开 → 走拉取分支的合并路径 → `_mergeLocalOnly` 里 `add(SIM_HOLDINGS, snap.simHoldings)` **没有排除「云端已经平掉的交易」**：B 手里那份是平仓前的旧副本，被当成「B 独有的新记录」救了回来；紧接着它的平仓挂单过了「对应持仓还在」那道闸（`SIM_HOLDINGS.some(sym)`）也被并回——结果队列里一排已成交的出场单、持仓表里一排复活的持仓，并且**被推回云端**。入场挂单为什么看起来是对的：同一个闸反过来，云端已经有该 symbol 的持仓，本地入场单被丢掉——两个方向的闸共用「持仓是否存在」，复活了持仓之后一边正确一边出错。复活的持仓会在下一次价格轮询/补回放里被**第二次卖出**，已平仓记录重复（`closeq.mjs` V4 实测）。**根因②（时序竞态）**：启动时 `syncOnStartup()` 与 `catchUpPendingOrders()` 同时起跑；云端响应慢于日线时，B 先拿旧队列在本地把入场/出场都再成交一遍（新生成的 `_tid`），本地因此变 dirty，随后云端版本回来走合并——同一笔入场成了两笔（`closeq.mjs` V5 实测 `XXX,YYY,XXX,YYY`）。**修法**：①`_mergeLocalOnly` 的持仓并入先排除「云端已平仓」的 `tradeIdOf`（模拟仓与真实仓都改；部分平仓时剩余仓位仍在云端持仓里，`have` 先拦，不受影响）；②新增 `_syncInflight`，`catchUpPendingOrders()` 开头先等启动同步落地（最多 8 秒，离线照旧回放）；③`fetchPrices` 的实时成交路径也在 `_syncSettled` 之前不成交（`_fillOk`）。**没做**：给已成交的出场单立墓碑——v774 记过同类教训，立了墓碑后若云端被旧快照整块回滚，持仓会回来而出场单永远回不来，用户的卖出意图就丢了。**已知残余**：同一 symbol 在 A 平仓后又重新买入时，B 手里旧的出场单仍会按 symbol 对上新仓位（出场单只按 symbol 关联持仓）——需要给出场单存 `_tid` 才能根治，目前没做。测试 `closeq.mjs` 7 项（V1 干净 / V2 dirty / V3 干净+日线 / V4 dirty+日线 / V5 云端慢 1.5s），修复前 V2 与 V5 红、V4 出现重复已平仓。 |
| v844 | **期权页所有模块左右对齐同一条线**（用户：「手机端期权顶部就是每个标的和选项按钮的宽度和下方的模块相同，就是该页每个模块两侧有相同的边际」）。**先量再改**：390px 下实测 `#options-view` 的内容区是 12–378，下方四个模块（持仓 / 收益总览 / 策略参考 / 成分分布）与页面标题全都恰好落在 12–378，而顶部那一排现价 pill 与两个按钮落在 **26–364**——因为 `.opts-controls` 自己还带着 `padding: 12px 14px 0`，叠在页面边距之上，于是同一页上出现两条相差 14px 的对齐线。**修法是删掉那 14px、只留顶部的 12px**（`padding: 12px 0 0`）：页面左右边距本来就由 `#options-view` 一处给（手机 12px / 桌面 32px），这一排不该再加第二层。**桌面端一并修了**（288 → 与模块同为 288）——这是同一条规则造成的同一个缺陷，只改手机端等于留着两个值要维护、而桌面那条错位也没人想要；桌面的「按钮靠右」不受影响（`justify-content:space-between` 照旧，实测右缘 1368 = 内容区右缘，按钮宽 69.8px 没被拉满）。Playwright 回归（新增 `v844.js` 62 项）：320/360/390/430 四档各一组，逐项断言控制行撑满内容区、现价那排与第一个 pill 的左缘 = 内容区左缘、按钮那排左右都对齐且按钮本身撑满整行、**与下方四个模块逐个比对左右缘**、页面标题同线、控制行左右内边距确为 0、页面与视图均无横向溢出；桌面 1400px 断言同样对齐且按钮仍在右侧、不与现价那排重叠、宽度未被拉满；空仓状态（只有控制行 + 空态文案）同样对齐；源码层 4 项。`git stash` 对照确认改动前 43 项红灯。`v843` 56 / `v842` 48 / `v841` 63 / `v840` 39 / `v838` 56 / `deltomb` 9 / 六页冒烟 18 复跑全绿。 |
| v843 | **日期输入的空状态与有值状态尺寸恒等**（用户：「到期日选项框空状态的大小不太对，需要和开仓日期也就是有日期的状态同样的大小」）。v842 的 `appearance:none` 修掉了 iOS 上「框跑到屏幕外」，但带来第二个后果：**空值的日期框会比有值的矮**——高度来自内部 shadow DOM 的内容，而空框里那层在 iOS 上是空的（没值，原生占位也随 `appearance:none` 一起没了），内容盒塌成 0。期权卖出弹窗正好把两种状态并排摆着：`expIn.value = prefill.expiry || ""`（到期日默认空）挨着 `openIn.value = prefill.entryDate || todayStr`（开仓日期默认今天）。**修法是一条高度地板**：`.form-row > input[type="date"].form-input { min-height: calc(1.375em + 22px) }`，外加 `::-webkit-date-and-time-value` 与 `::-webkit-datetime-edit` 各一条 `min-height:1.375em`（内部那层真的不存在时也兜得住）。两个数都是算出来的不是猜的：1.375em = 日期控件在 normal 行高下内容盒的实测高度（16px 字号 → 22px），22px = `.form-row input` 的上下内边距 10px×2 + 边框 1px×2（`box-sizing:border-box` 下 min-height 量的是边框盒）。于是手机 16px 与桌面 14px 各自算出自己的高度，**有值时地板恰好等于自然高度、一个像素都不改**，只在空值塌下去时接住。**两条刻意的边界**：①**不设 `line-height`**——第一版设了 1.25，那会把有值的那格一起改矮（量过：地板 42 < 自然 44），等于用「都变矮」冒充「一样高」；②地板**只给 `.form-row` 的直接子元素**，分享卡的分批录入（`.poster-leg`）用 `.form-input` 自己的 7px 内边距，套上这个值会把那一排从 34px 拔到 40px。**Chromium 下空框本来就不塌**（实测空与有值同为 44px），所以这组规则在本地是空跑——跟 v842 同一类，别因为「看不出区别」就删。Playwright 回归（新增 `v843.js` 56 项）：320/360/390/430 四档各一组，断言到期日默认确实为空、与开仓日期等高、各自撑满自己那一栏、字号内边距一致、`appearance` 仍为 none、**填上日期后尺寸不跳、清空后仍等高**、空状态有高度地板、弹窗与页面均无横向溢出；桌面 1400px 基线逐项未动（字号 14px / 高 42px / 到期日 422px / 开仓日期 205px / 弹窗 480px）；加仓与权利金两个弹窗的日期框同样空满等高，而 `.poster-leg` 确认没套上地板、仍是 34px 的矮排；源码层 6 项（地板的作用域、两条内部规则、确认没有 `line-height`、v842 的 `appearance:none` 仍在、三处缓存版本同步）。`v842` 48（把写死 v842 的版本断言改为版本无关）/ `v841` 63 / `v840` 39 / `v838` 56 / `deltomb` 9 / 六页冒烟 18 复跑全绿。 |
| v842 | **期权弹窗的日期框在 iOS 上仍被撑出屏幕：补上 `appearance:none` 这一条**（用户：「开仓日期和到期日期的选项框太宽了在屏幕之外」）。v841 已经处理了字号（16px 防 iOS 聚焦缩放）与 `.form-row` 的 `min-width:auto`，但**漏了最关键的那条**：iOS Safari 的日期输入**宽度来自内部 shadow DOM 的内容**，只要 `appearance` 还是 auto，`width:100%` 就压不住它——这是 iOS 上有记录的老问题，唯一可靠的修法就是 `appearance:none` 把它从原生控件变成普通盒子。我上一版刻意跳过了这条（怕丢掉原生外观），这次**先在 Chromium 量了代价再下手**：设与不设 `appearance:none`，宽 326 / 高 45 / 日历图标 / 右内边距逐项相同，截图确认图标仍在、值仍可改——代价为零。整组规则（`appearance:none` + `display:block` + `width/max-width/min-width` + `::-webkit-date-and-time-value{width:100%}` + `::-webkit-datetime-edit{padding:0;min-width:0}`）提到**全局**而不是 `.modal` 作用域，这样平仓/财报/CC 那几个弹窗的日期框一并受益。另加一条**兜底**：手机端 `.modal { overflow-x:hidden }`——弹窗本来就因 `overflow-y:auto` 是滚动容器，表单里没有任何内容需要横向滚动，所以就算将来还有哪个控件算出超宽也跑不出屏幕；**这是兜底不是修法**，注释里写明了。**先排除了布局算错**：320/360/375/390/430 五档在 Chromium 下量过，弹窗 `scrollWidth === clientWidth`、没有一个元素越过右缘、ETF chip 那排（`flex-shrink:0`，本来是溢出风险）在 320px 下仍是 260/286 装得下——所以问题只可能在 iOS 的控件自身。回归：新增 `v842.js` 48 项（五档宽度 × 每个日期控件都 ≤ 它所在那一格的宽度、右缘在屏幕内、`appearance:none`/`display:block`/`border-box`、弹窗与页面无横向溢出、兜底仅手机端生效；桌面基线 fs 14px / 到期日 422 / 弹窗 480 逐项未变且不加兜底；日期仍可写值、高度未塌、图标内边距保留；源码层 5 项）；`v841` 63（两条源码层断言随规则提到全局与版本号改动更新）/ `v840` 39 / `v838` 56 / `deltomb` 9 / 六页冒烟 18 复跑全绿。 |
| v838 | **期权补录历史记录：开仓日期可选过去、到期日不再卡在今天之后、已到期的必须给出结算结果**（v837 之前那次覆盖把期权记录也抹掉了，需要手工补回来，而原来的弹窗**压根录不进一笔已经结束的交易**）。三处缺口：①卖出弹窗**没有开仓日期这一格**，`entryDate` 写死 `new Date()`；②`expIn.min = 今天`，几个月前就到期的合约连到期日都填不进去；③`entryDTE` 与 `underlyingAtEntry` 都按「现在」取，补录出来的数是错的。修法：新增 `开仓日期`（默认今天、可往前选、`max` 为今天，不能选将来）与 `开仓时标的价`（可选，开仓日就是今天时仍自动取实时价；补录过去的仓位**不填就留空**，不拿今天的价冒充几个月前的——它是独立 CC 正股盈亏与年化资金基数的来源）；`_optDTE(expiry, fromStr)` 新增起点参数，补录时按「开仓→到期」算入场 DTE；手动记录模式去掉到期日的 `min`（预设单仍保留，盘前计划的到期日必须在将来）；平仓/成交/编辑共用的 `#opts-close-date` 统一为「无 min、max 为今天」。**最要紧的一条**：到期日已过时弹窗出现「结算结果」三选（到期作废/买回平仓/被指派，默认到期作废，买回平仓另出买回价格格），确认时直接把 `status`/`realized`/`closedAt` 定下来——**绝不能让它以 `open` 落库**，因为 `settleExpiredOptions()` 会拿**今天的价**去判当时是 OTM 还是被指派，几个月前到期的仓位这么判出来的结果基本是编的。三种 `realized` 写法与 `settleExpiredOptions`/`_optMigrate` 的自愈规则逐字一致（到期作废与两种指派都保留 100% 权利金、买回平仓扣买回价），所以下次渲染时自愈逻辑是空跑、不会改掉补录的数。另加两条日期校验（开仓日期不晚于今天、到期日不早于开仓日期）。Playwright 回归（新增 `v838.js` 56 项，`page.clock.setFixedTime` 固定 2026-10-10）：三种结算结果各补一笔并逐字段核对（`status`/`entryDate`/`realized`/`entryDTE`/`underlyingAtEntry`/`closedAt`）、被指派的 CSP 正确留下 `assignedStockSold:false` 待补正股出仓价、**不点任何结算按钮也绝不会存成 open** 且重渲染后数值不被自愈改掉、仍在进行中的仓位（到期日在将来）照旧存为 open 且 DTE 按开仓日算、两条日期校验、今天开仓时标的价仍自动取实时价而补录过去的留空、平仓弹窗日期可往前不可往后、手机端 390px 四个新输入框无溢出。改动前该套件在第一项断言处直接崩溃（`#opts-open-date` 不存在）。 |
| v837 | **修掉「手机端这几天的更新被电脑端一打开就覆盖」的跨设备同步数据丢失**（根因与三道修复详见「旧快照不许覆盖云端」一节）：①`syncOnStartup()` 原来在 `await syncPull()` **之后**才读 `trendo_v4_savedAt`，而这趟往返期间启动过程的派生写入（财报回填/历史最高价/`_tid` 补号/上次停在期权页时 `renderOptions()` 里同步执行的 `_optMigrate`+`settleExpiredOptions`）会把时间戳推到「现在」→ 判成「本地较新」→ 把几天前的旧快照整块 POST 覆盖云端（POST 是整块替换不是字段合并）。改为 `_syncBaseAt` 在 `loadFromStorage()` 最开头冻结、并在 await **之前**取定。②新增 `saveDerived()`（落盘但不动 `savedAt`），财报日期/历史最高价/`_tid`/期权 `realized` 自愈/分析正文回填全部改走它——派生字段每台设备自己都能算，不该被当作「这台设备有更新的记录」。③**服务端闸门**：`api/data.js` POST 若 `body.savedAt` 严格早于云端现存快照则 409 `{stale,cloudSavedAt}` 且一个字不写，拦下任何现在或将来的客户端「旧盖新」路径（`sendBeacon` 读不到 409 但同样写不进去）；客户端收 409 后按 `_dirtySinceSync` 分流——无真改动→拉云端，有真改动→抬时间戳重推一次（不丢用户刚敲的东西）。④`nowStamp()`/`noteCloudStamp()` + `trendo_v4_clock_skew` 只增偏移，解决「某台设备时钟偏慢→改动永远推不上去」。⑤**快照留档与回滚**：跨天首次写入前把被覆盖那份 LPUSH 进 `trendo:snap:<key>`（10 份/90 天，剥掉 `_fullData` 控体积），同步面板新增「云端历史快照」可列目录（时间戳+各数组条数）并一键恢复。Playwright 回归：复现脚本先确认旧代码确实把 5 天前的 `DESK1` 推上云端并把手机端 5 笔抹掉，修复后同场景（含云端慢 400ms / 快 0ms / 上次停在期权页三种时序）全部正确拉取云端且绝不推旧快照；本地确实较新时仍正常推送（没反向压住同步）；派生写入后 `savedAt` 保持原值；时钟偏慢设备的下一次真改动能产出高于云端的时间戳；409 两条分支各自正确；快照面板列目录/恢复/回推云端；`api/data.js` 以 stub 掉的 Upstash 单独测 21 项（拒收不写、相等接收、跨天留档、`_fullData` 剥离、LTRIM 10、目录/越界、demo key 不受影响）。 |
| v836 | **手机端抽屉头部收紧 + 顺带修掉 levelbar「现价」标签贴边被切**（用户：「手机端的抽屉上半部分占的比例稍微大了点…但是不要让上方的部分文字和元素重叠变得格式不对」）。**先量再改**：390×844 实测头部 349px = 屏高 **41.4%**、可滑动的正文只剩 495px；360×780 更糟，375px = **48.1%**，接近半屏。拆开看是 `drawer-top` 75 + `hero-price` 80 + `levelbar` 56 + `drawer-actions` 41，再加 3 个 14px 的 flex gap、26px 内边距，以及 **levelbar 自带的 `margin:12px 0 4px`**（与 gap 叠加，上下各多出一截空白）。**只动间距与字号，不挪任何元素**：头部 `padding` 14/12 → 12/10、`gap` 14 → 9、`.drawer-top` 行间距 10 → 8、手机端 `.levelbar` 外边距归零（间距统一交给 gap 一处管）、`.hero-price` gap `10px 12px` → `7px 8px`、价格 34px → **26px**、`.hero-r`/`.hero-date` 各降半档。结果：三档机型头部统一 **299px**——390px 41.4%→**35.4%**（正文 495→545），360px 48.1%→**38.3%**（正文 405→481，+19%），430px 37.4%→32.1%。**刻意没动的两处**：①`levelbar` 盒子高度 56px 与它内部 `top:18px / top:37px` 的两级标签分层——那是专门防止止损/成本/止盈三个标签互相压住的，动它就把重叠放回来；②`.drawer-actions` 按钮 41px——已经低于触摸目标的 44px 建议值，不能再缩。**`!important` 的坑**：`.hero-price .p` 在样式表后段被一条「big numerals glow」设成 `34px !important`，第一版不带 `!important` 的覆写**字号纹丝不动**（实测 `.p` 盒高 49px 没变），改动注释里写明了。**列间距 8px 不是随手调的**：360px 下 pct+pnl+R+date 实测 302px、容器 332px，10px 间距时总宽正好 332 卡在边界上、日期被挤到第三行；8px 时合计 326 回到同一行（更长的日期仍会折行，那是正常回退、不压字）。**顺带修掉一个改动前就存在的缺陷**（`git stash` 逐像素对照确认与本次改动无关）：`levelbar` 的止损/止盈标签早就按「只向内长」锚定过，但**现价那个标记是浮动的**——仓位贴着止损时（正是最该看清现价的时候）居中的标签会越过轨道端点被抽屉内边距切掉，360px 下实测左侧切掉 25px、只剩「价 \$1,104.55」。`levelBar()` 按位置给它挂 `edge-l`/`edge-r`（<18% / >82%），套用与止损/止盈同一条规则，节点位置一点不动。Playwright 回归（新增 `v836.js` 38 项）：三档机型的头部高度/占比/正文高度、**头部四块首尾相接不重叠**、**四个标签两两不做矩形相交**、无标签越过内边距、手机 26px 与桌面 34px 两档字号、现价贴止损/贴止盈/在中段三种位置的 edge 类与 spill 方向、桌面 1400px 不受影响；源码层 7 项。**自测抓到我自己的两个测试 bug**：①重叠检查只比横向，把刻意错开一层的「止损 ∩ 成本」误报成重叠——必须判矩形相交；②360px 那组 fixture 的日期长（231d · since Nov 18）会多占一行，阈值要按这个 fixture 定（321px/41.2%），不能拿短日期的 299px 去卡。`git stash` 对照确认改动前 12 项红灯。27 个存量套件 + `audit.js` 独立对撞 27 项复跑全绿。 |
| v868 | 模型选股「全部合计」卡恢复 v866 版式，仅去掉渐变底（纯 `--bg-2`）。 |
| v867 | **模型选股数值审计 + 合计卡精简 + 简报去北京时间文案**。审计 `mpRefresh` 发现两处真问题并修：①**基准不一致**——入场价是日0**原始开盘价**，而检查点/最新价取**复权收盘**（adjclose 相对最新一根缩放），两个口径相除：入场后到检查点之间的分红被算进或漏掉、检查点之后的分红还会把已冻结的数压低。改为把后续价格换算到「日0美元」：`adj_n ÷ f0`，`f0 = adj_0 ÷ raw_0`（日0当天自己的复权系数；日0当天除息已体现在当天开盘价里，不重复计）。无复权序列时用原始收盘。②**盘中把未收盘的价格永久冻结为检查点**——Yahoo 日线盘中给出今天这一根，若恰好是第 N 个交易日就会被写成检查点并永不重算；现用 `isLiveSession` 跳过未收盘那根。已冻结的旧检查点不重算（原则不变）。顶部卡片/合计的数字用独立计算复核全部一致。Market 页「今日简报」分区去掉「北京 07:30 更新」文案（只剩「AI 日报」）。`v867.js` 24 项：合成序列（含一次除息、无复权序列的标的、未定价标的、已冻结批次）逐项与手算一致，老代码对照 10 项红。 |
| v866 | 模型选股「全部合计」改为独立分析卡 `.mp-total`，与每批卡/下方明细拉开间距（22/32px）。 |
| v865 | **模型选股顶部改为「每批表现」**：每批一张卡，大字=该批等权收益，附涨跌数与最好/最差，VOO 对比缩为底部一行。 |
| v869 | **开仓弹窗改宽版两栏 + 全站数字输入弹数字键盘**。`#new-position-modal`（现持仓/模拟仓共用）加 `.modal-wide`（820px），表单拆成四个 `.np-sec` 卡片：基本信息 | 价格计划（跨两行）/ 仓位 / 评分整行；用 grid 定位而非列包装，手机端按 DOM 顺序单栏（基本→价格→仓位→评分）。所有 `<input type=number>`（HTML 与 desk.js 里拼出来的）补 `inputmode`：step=1 用 `numeric`，其余 `decimal`——iOS 对 type=number 默认弹的是带标点的全键盘；**需要输入负数的框不能用 decimal（数字键盘没有负号）**，目前没有这种框。 |
| v870-v871 | 抽屉「权利金记录」列表按日期排序，v871 起为旧→新（同日按 id；v870 曾是新→旧），只改显示顺序、不动 `h.cc` 存储顺序。 |
| v872 | **跨设备：编辑「已有记录」会被丢（权利金记录、期权现价等）**（用户：「电脑端做好更新后台关闭，手机端打开，挂单列表有，抽屉权利金记录和期权浮盈记录消失，电脑再打开也没了；是不是必须有个设备在运行才能更新？」）。**不需要，也不是时序问题——是合并只救「新增」不救「修改」。** 409 合并与「有未推送改动时拉取」两条路径，都只把**本地独有的记录**（id 云端没有的）并回去；而给已有持仓记权利金（`h.cc.push`）、给已有期权记现价（`manualMark`）、改止损止盈、add-to 追加建仓……改的都是**云端本来就有的 id**，并集规则下「云端那份胜」，编辑被整个丢掉，toast 还写「已合并」。触发条件：这台设备最后一次拉取之后，**云端 rev 被别人推高**（手机打开时的派生写入、**成交 worker 每次成交都 rev++**）——于是这台的下一次推送带着旧 `_baseRev` 被 409，或 pagehide 的 beacon 被服务端拒收而读不到响应；下次打开又走「云端更新」分支，本地编辑被覆盖，推上云端的也就没有它们（挂单是新 id，所以幸存——与用户看到的「挂单在、记录没」逐字吻合）。`editlost.mjs` 复现：本机基于 rev 5 记了权利金 + 期权现价、云端 rev 7，启动后云端与本地都没有这两笔。**修法：三方合并。** 新增落盘基线 `trendo_v4_syncbase`（持仓/已平仓/模拟仓/模拟已平仓/期权 五个集合上一次与云端对齐时的样子；拉取落地、推送 200、「同基版本且无改动」三处刷新）；`_localOnlySnapshot()` 在套用云端**之前**把基线一并取走，`_mergeLocalOnly()` 先做 `_mergeEdits`：逐记录逐字段判断——我没改 → 留云端的；**只有我改了 → 取我的**；两边都改 → 数组（权利金、建仓记录）按条目并集、其余云端胜。行情/派生字段（`last/prevClose/pnl*/days/spark/ppPeak…/size`）与 `_` 开头字段不参与（各设备自己重算）。**没有基线时（升级后第一次）退回旧行为**，下一次对齐起就有。**仍留着的边界**：两台设备**同时改同一个标量字段**（如都改了止损）云端胜；删除权利金这类「数组删条目」在两边都改过同一数组时会被并集救回。`stagger/offline/devices/race/worker` 套件复跑见下。 |

| v873 | **权利金记录在另一台设备上变成两笔（已删的旧笔被并回来）**（用户：「用手机端打开电脑端更新过后的就又加上去，有重复记录」）。根因是 `applyCloudData` 里一段更早的「cc 按 id 并集」：每次拉取都把「本地有、云端没有」的权利金并回云端版本——可那笔常常是**另一台设备刚删掉的**（删了错记的、重记一笔，云端只剩新笔，手机本地还留着旧笔 → 并集 = 两笔，还会被推回云端）。修法：用 v872 的基线判断，上次对齐时云端就有的那笔不算「本地独有」，不再并回；`_unionArr` 同样新增基线参数（`_mergeEdits` 两边都改了同一数组时，对方删掉的条目不救回）。无基线（升级后第一次）仍按旧行为。`dup.mjs` 复现（干净/有未推送改动两种路径），旧代码 3 项红，修后 6/6；`editlost`/`editlost2`/`offline`/`race`/`worker`/`api837`/`devices` 复跑全绿。 |
| v874 | **Inspirations 页：「准备 Preparation」在前、「复盘 Journal」在后 + 子页签交互**（用户：「复盘和准备顺序对调，更新这页的交互细节」）。页签按钮顺序对调，默认进入准备（最左即默认）。**交互**：①记住上次停留的页签（`trendo_insp_tab`，不进云同步）与复盘筛选（`trendo_journal_filter`）；②切换逻辑收进一个 `setInspSubTab()`（此前页签点击、`switchPage`、启动三处各写一份）；③tablist 的 ARIA（`role=tab`/`aria-selected`/roving `tabindex`）+ ← → Home End 键盘切换且焦点跟随；④切换时若页面已滚过页签行则回到页签行（两个面板高度差很大，停在原滚动位置会落在新面板中间）；⑤新面板 `.insp-panel-in` 轻微淡入上移，`prefers-reduced-motion` 下不动；⑥`:focus-visible` 焦点环。**顺带修一个真 bug**：复盘筛选芯片在 feed 之外、不随重渲染重建，而 `renderJournal` 每次都对它们 `addEventListener`，渲染 N 次就叠 N 个点击监听，每点一下重渲染 N 次——改为 `onclick`。`insp.mjs` 34 项（桌面+手机：顺序、默认、aria、键盘、滚动复位、记忆、无溢出、无报错）。 |
| v875 | **波动画像「最大单日」改显示完整日期**（用户：「波动画像模块给出最大波动日的详细日期」）。此前用 `fmt.date` 只印「Mar 16」——全历史窗口跨几十年，看不出是哪一年。改为 `mvFullDate()`：`YYYY-MM-DD 周X`（星期逐字段按本地自然日取，不用 `new Date("YYYY-MM-DD")` 以免按 UTC 解析差一天）；两个日期在窄屏可换行（`.mv-stat-pair` 加 `flex-wrap`）。涨跌幅数值与取数窗口未动。`maxday.mjs` 12 项（合成序列：2020-03-16 周一 −12% / 2021-01-06 周三 +9%，桌面+手机、不越出卡片、无溢出）。 |
| v876 | **波动画像「最大单日」只给日期、不带星期**（用户）。`mvFullDate()` 改为只返回 `YYYY-MM-DD`（v875 曾附「周X」）。**顺带核对分档口径（结论：无需改动）**：`mvProfile(moves, unit)` 的 `unit` 一律由全历史传入，季度与全历史两个窗口用**同一把尺子**（`MV_BANDS` 的 0–1×/1–2×/2–3×/3–5×/≥5× 典型波动），所以分类完全相同，季度视图里分布右移才表示近期波动变大。「常规」档＝|涨跌|<1×中位数，按定义约占一半交易日，是刻度零点而不是「正常范围」的承诺。期权引用建议：尾部频率用全历史（季度仅约 63 个样本，大幅/极端档几乎为空），季度只用来判断当前波动环境（与全历史的偏离）；且这是单日分布，多日 DTE 需另看，隐含波动率才是市场对未来的定价。 |
| v877 | **模拟仓挂单「重复出场/重复入场」的系统性修复**（用户：「有些会出场两次重复出场，可能是跨设备…一直有新问题，彻底检索并更改所有问题」）。**根因**：成交用随机 `newTradeId()`，同一张挂单被手机、电脑、后台 worker 各成交一次就成了互不相关的两笔交易；合并按 `tid|closedAt` 判重，同日两次出场会撞键（丢一笔或误判重复）；`_mergeLocalOnly` 在交易仍持仓时丢掉部分出场记录；`_syncSettled` 只拦启动第一次，之后每次切回前台的成交都与拉取赛跑；worker 在旧副本上算成交；价格没到的孤儿挂单永不清理。**修法＝成交幂等**：入场持仓 `_tid="o:<挂单id>"`、出场记录 `_xid="x:<挂单id>"`，另存 `_in`（买入股数）、`_fat`/`_xat`（成交时间）；成交前先查证据（已有该 `_tid`/`_xid` 就不再成交）；`normalizeLedger`（出场去重、按 `_xat` 顺序把 Σ出场股数夹在 `_in` 以内、由此推剩余数量、卖空的持仓移除、老仓位补 `_in` 但不改 qty、只自动清理「指纹完全相同且无出场」的开仓孪生）与 `normalizeQueues`（已成交/孤儿/重复挂单清掉）在加载、拉取落地、合并后、`fetchPrices` 前都跑；成交等待在途同步（`_syncActive`）；已平仓墓碑与合并键改用 `exitKey`（`tid|_xid`，老记录退回 `closedAt`）；`api/order-check.js` 重写为「拿锁→重新 GET→在新数据上成交→只写四个模拟仓字段+rev++」。老数据里已有的孪生持仓不自动删，`#sim-dup-banner` 横幅提示、确认后清理，清理前备份进 `trendo_v4_heal_backup`（留 3 份）。**已知边界**：指纹不同的同 symbol 持仓都保留；缓存着旧 JS 的设备刷新前仍可能产生随机 tid 的成交。回归：随机多设备测试 `chaos.mjs`（不变量 I1–I7，旧代码 seeds 10–25 有 14/16 违规，新代码 seeds 30–45 为 15/16 通过，唯一一次失败为 seed 33 的 I7（取消的买单云端残留），单独重跑通过，疑为高负载下的时序偶发）、定向 `dupfix.mjs` S1–S7、`worker.mjs` 15 项。 |
| v878 | **抽屉「执行记录」入场行的股数＝最初买入总数，减仓/平仓不影响**（用户：「入场那里应该是最开始入场的数量，中间有平仓和加仓不会影响总数」）。有 `h.entries` 账本的持仓本来就对（入场行取账本里 open 那一笔，加仓另起一行）；问题出在**没有账本的老持仓**——兜底行直接写 `h.qty`（剩余股数），减仓后入场行就跟着变小（买 100 减 40 显示成 60）。改为 `_in`（买入股数）优先，没有则 `剩余 + Σ减仓股数`，已平仓则取全部出场记录股数之和。只改显示，不动 `h.qty` 与账本。验证：买入 100、减仓 40 → 入场行 100 股、减仓行 40 股。 |
| v879 | **「VOO 和 VIX周期」卡新增 VXN 色带，同一套逻辑与设计**（用户）。阶段色带下方原有 VIX 一条逐日色带，现在再加一条 VXN：每交易日一格、缺口沿用前值、与 VIX/阶段色带同一 flex 基准逐列对齐；分档用与 VIX 相同的五档词汇（贪婪/中性/恐惧/恐慌/极恐）与 `--vix-*` 色阶，阈值取 VXN 自己的量级 **20/27/40/65**（与 `MKT_ZONES.vxn` 一致，`getVxnAxis`/`VXN_EDGES`）。图例新增 VXN 一组（<20 / 20–27 / 27–40 / ≥40），「离触发还差多少」新增一行「VXN vs 最近边界」。VXN 历史本来就在 `fetchMarketData` 的那次 `/api/history` 里，零新增请求；**只做展示，不参与综合建议与回放判定**。测试 `v879.js` 10 项（桌面+手机：三条色带、VXN 与 VIX 格数相同且颜色随值变、离触发含 VXN、图例含 VXN、无报错）。 |
| v880 | **VXN 分档改为 20/26/40/55，周期卡图例给出 VOO / VIX / VXN 各档含义**（用户）。依据：VXN 常态约为 VIX 的 1.2–1.3 倍，前三条线按此缩放（15→20、20→26、30→40）；最高档不能再乘 1.3——危机里两者倍数收窄（2025 年 4 月 VIX≈50 时 VXN 只有 50 多，65 永远到不了），故 50→55。`VXN_EDGES`、`getVxnAxis`、`MKT_ZONES.vxn` 同步。图例改为三组各带组名：VOO「做多 价>50MA>200MA / 中性 均线之间 / 做空 死叉或破200MA」、VIX「贪婪 <15 … 极恐 ≥50」、VXN「贪婪 <20 … 极恐 ≥55」。VXN 仍只展示，不进 `combineAxes`；这组阈值是按倍数与记忆中的历史极值估的，未用真实历史分位校准。 |
| v881 | **VIX / VXN 五档颜色统一到 Market 全局**（用户）。五档（贪婪/中性/恐惧/恐慌/极恐）此前在 Market 页有两套色：周期色带与风险容量轴用 `--vix-calm/normal/warn/high/panic`，而 VIX/VXN 指标卡的区间条与徽章（`MKT_ZONES.vix/vxn`）、「市场模型详情」风险容量表（`axisB`）用的是 `--up/--accent/--orange/--down/深红`，同一档在不同模块颜色对不上。现 `MKT_ZONES.vix/vxn` 与 `axisB` 全部改用 `--vix-*` 五个 token（贪婪=绿、中性=蓝、恐惧=黄、恐慌=橙、极恐=深红），与色带、图例、风险容量轴一致；以后改色只改 `index.html` 里这五个 token。FGI/RSI 的分档色不动（它们对应情绪轴的 `--adv-*` 体系）。 |
| v882 | **补上 v881 漏改的顶部 VIX / VXN 指标卡颜色**（用户：「顶部的模块卡片的颜色好像没有对齐」）。v881 的替换脚本匹配的是 `color: var(--up)`，而源码里是 `color: "var(--up)"`（带引号），所以 `MKT_ZONES.vix/vxn` 实际只有「极恐」一档被改（还因此写成了不带引号的非法字面量，另行修过），其余四档仍是旧色；`axisB` 那边匹配对了。现 `MKT_ZONES.vix/vxn` 五档全部改用 `--vix-*`，顶部 VIX/VXN 卡的数值、区间条、徽章与色带、图例、风险容量轴一致。**教训：批量替换后要 grep 验证替换数量，不能只看没报错。** |
| v883 | **情绪/VOO 的「偏冷」统一为中性蓝，「极端过热」统一为同一红**（用户）。FGI 偏冷、RSI 偏弱、情绪轴「偏冷」、手册 axisC 偏冷改用 `var(--vix-normal)`（与 VIX/VXN 中性同蓝）；情绪轴「极端过热」由 `--adv-trim`（橙）改 `var(--down)`，与 FGI/RSI 的极端过热/超买及手册一致。**注意：情绪轴状态色不再恒等于综合建议对应档**（分批参与仍是深青绿、止盈仍是橙），这两处是用户指定的有意偏离。 |
| v884 | **模型选股入场价固定取当周周一开盘价，与周几录入无关**（用户）。`mpEntrySession()` 改为：先定位所属一周（周六/周日录入算即将开始的下一周），再取该周第一个交易日（周一休市顺延）；批次 id（ISO 周）、`weekOf`、入场价（`mpRefresh` 取 `weekOf` 当天开盘价）全部据此。**有意的取舍**：周三录入时周一已开盘，入场价是已知历史价（look-ahead），这是用户指定的约定；录入后 `mpRefresh` 立即定价、批次随即锁定。v807 的「下一个未开盘交易日」规则作废。 |
| v885 | **Market 页红色统一为浅红 `--down`**（用户）。此前页面上同时有三种红：`--down`、`--adv-defense`（防守）、`--vix-panic`（VIX/VXN 极恐，深红 oklch(0.55 0.21 18)）。`--adv-defense` 与 `--vix-panic` 现在都直接引用 `var(--down)`，暗/亮主题随 `--down` 自动切换；以后改红色只改 `--down`。 |
| v886 | **Market 页红色改用专用 token `--mkt-red`（比 `--down` 稍深、不到深红）**（用户：v885 的浅红太浅）。暗色 `oklch(0.62 0.20 24)`，亮色 `oklch(0.56 0.19 25)`；`--adv-defense`、`--vix-panic` 及 Market 页里 FGI 极端过热、RSI 超买、情绪轴极端过热、方向轴做空等 10 处原 `var(--down)` 改引用它。全站盈亏红（`--down`）不动。以后调 Market 红色只改 `--mkt-red`。 |
| v887 | **出场质量分析：新增「出场对错」汇总（金额 + 盈亏×对错 2×2 + 点击筛选），判定统一锚在出场后第 20 个交易日**（用户讨论后选定做金额、2×2、筛选三块，期限固定 20 日）。**①判定收成一处**：新增 `eqVerdict(h, records)`，逐笔徽章与顶部汇总共用——此前徽章锚在「已走满的最长一档（5/10/20）」，汇总若另算一套口径会出现「徽章写错误、汇总算待定」的对不上。现在**只看第 20 日**：≥+5% 错误 / ≤−5% 正确 / 之间持平；**20 日没走满一律「待定」**（徽章写「待定 │ 第N日 ±x%」，新增 `.eq-after-verdict.pend` 描边样式），不拿 5/10 日的涨跌下结论——短期噪声会让同一笔几天后翻面。5/10/20 三格仍并排给出作参考。**②汇总块**（`verdictHTML`，三格效率卡与效率分档之后、排序栏之前）：筛选 chip（全部/正确/错误/持平/待定，带计数）；三格金额——**躲开的回落** = Σ正确笔 (出场价−第20日价)×卖出股数，**少赚的涨幅** = Σ错误笔 (第20日价−出场价)×卖出股数，**出场净效果** = 躲开 − 少赚（比例相同时金额才能说明错的代价），各带平均幅度；**盈亏×对错 2×2**（止盈得当/止盈太早/止损得当/止损后又涨回），方格比例＝占该行（盈利/亏损出场）的比例、向下取整，盈亏为 0 与持平/待定不在方格内。已判定 <20 笔（正确+错误）时注脚如实写「样本偏少，比例大多是随机波动」，待定笔数单列、不进分母。汇总统计覆盖**全部有出场后数据的交易**（`trades`），包括「持仓期间价格从未超过成本」的 pureLossRows——那类单恰恰是「止损后又涨回」最集中的地方，不能被效率口径漏掉。**③点击筛选**：chip 与 2×2 方格共用 `_eqSetFilter(key, isSim)`（再点一次取消，真实仓/模拟仓各一份状态 `_eqFilterBy`），列表只显示匹配的笔；筛选激活时 pureLossRows 以紧凑行（代码/日期/亏损·未曾浮盈 chip + 出场明细 + 出场后一行）展示而不是底部那串灰字，底部「不计入效率统计」脚注隐藏；无匹配时提示「再点一次已高亮的项取消筛选」。`eqAfterExitHTML` 去掉未用的 `totalQty` 参数。**未做（已告知）**：±3% 固定阈值未按标的波动调整（改了新旧数字没法比，单独讨论）；趋势（近 N 笔 vs 历史）留作第二步；出场方式（止损/止盈/手动）维度需先确认数据字段。Playwright（`v888.js` 39 项，桌面 1400 + 手机 390）：合成 6 笔（止盈太早/止盈得当/止损后又涨回·纯亏损单/止损得当/持平/待定）——chip 计数、三格金额（+$2,100 / −$2,000 / +$100 与手算一致）、2×2 各 1 笔 50%、待定徽章文案、5 行列表 + 纯亏损单在底部、点方格筛出 LA 紧凑行且高亮 `aria-pressed`、再点取消、四个 chip 各自筛选结果、样本偏少注脚、无横向溢出、手机端方格在视口内、无页面报错。 |
| v888 | **现持仓出场质量分析算漏交易：`/api/history` 单次请求被服务端截断到 50 个代码 + 当日进出整笔被丢 + 没有任何漏算提示**（用户：「现持仓的出场质量分析好像算漏了些，计算可能有bug」）。**根因①（主因）**：`fetchAndBuildHistory()`（真实仓的历史价格加载，Analytics 页进入时触发）把所有已平仓+持仓的**不同代码拼成一次请求**，而 `api/history.js` 对单次请求 `.slice(0, 50)`——已平仓交易的标的一多（>50 个不同代码），排在后面的静默拿不到日线，`exitQualityHTML` 里 `if (!prices) continue` 把它们整笔跳过，**出场效率、v887 的对错汇总、盈亏日历全部少了这些交易**，且页面不报任何信息；之后每进一次 Analytics 页才补下一批 50 个，所以数字会「越看越多」。与 v592（月度回测 VOO 被截）、v822（补回放/峰值）是**同一个坑的第三处**，那两处修了这里漏了。改为 25 个一批并行（`HCHUNK`），一批失败只影响那一批。**根因②**：`datesInRange`（入场之后、出场当天为止的日线）为空时整笔 `continue`——**当日进出**的交易日线里没有任何一根落在区间里，算不出峰值，但出场对错只需要出场**之后**的价格，不该一起丢。现在先进 `trades`（汇总口径）再判区间，空区间的进 `noPeakRows`：不计入效率统计，但出场对错照判，筛选时以紧凑行展示（标签「当日进出」，与「未曾浮盈」并列），卡底一行列出这些交易与盈亏。**③透明度**：新增 `missing`——拿不到历史价格（无数据/拉取失败）或记录缺入场/平仓日期/成本的整笔，卡底黄字列出「N 笔没法分析、未计入任何一项：AAA（无历史价格）…」，加载中不加「刷新重试」后缀。此前「167 笔有效记录」会被读成「全部交易」，漏了多少无从知道。模拟仓走的是 `fetchSimHistory`（本来就 20 个一批、失败标空），不受①影响；②③模拟仓同样受益。Playwright（`v889.js` 18 项，桌面 1400 + 手机 390）：60 个不同代码 + 1 笔当日进出 + 1 个没有数据的代码——历史请求分 25/25/12 三批且服务端 50 上限 mock 生效、全部 61 笔进汇总（错误 60 / 正确 1）、当日进出的 SAME 在卡底列出且筛「正确」时作为紧凑行出现、GHOST 在「没法分析」里点名、无溢出无报错；`git stash` 对照改动前 14 项红（60 个代码只有前 50 个被分析）。 |
| v889 | **出场对错的四个计算 bug**（用户：「出场对错那里是不是也有计算bug」；截图里 62+59+45+38=204 ≠ 全部 207 是线头）。①**「全部」与四个分项对不上**：刚平仓、出场日之后一根日线都没有的交易，`eqVerdict` 返回 null，既不进 正确/错误/持平 也不进 待定，却算在「全部」里——少的 3 笔就是它们。现在它们记为**待定**（`elapsed=0`，逐笔行仍不显示「出场后」），出场价无效的另设 `noVerdict` 并在注脚说明，**恒有 全部 = 正确+错误+持平+待定（+判不了）**。②**多次减仓被平均成一个出场价**：原来把各笔出场价按股数加权平均后，去比「**最后一次**出场之后」第 20 日的价格——早出的几笔用错了时间点（它们自己的 20 日是另一天）。改为**逐笔各自对照自己出场日之后的第 N 个交易日**，美元变动逐笔求和、除以出场总额；任何一笔没走满 20 日整笔待定；5/10/20 三格同口径。③**`closePrice` 缺失按 0 加权**：均价被拉低，凭空出现一个几十到上百个点的「错误」；改为缺失退回 `last`（与 `eqLegsHTML` 同一口径），无效价的腿剔除。④**盘中那根未走完的今天被当成第 20 个交易日**：histCache 里 Yahoo 盘中就给出今天这一根（与 v834 周期回放同一个坑），判定会随盘中价翻面；现在 `isLiveSession` 的 bar 不进 `after`。**已知局限（未改）**：真实仓的 histCache 每个会话只拉一次，待定的单子在不刷新页面时不会自己走满，需重开 Analytics 页所在的会话；±3% 阈值仍是固定值，未按标的波动调整。Playwright（`v890.js` 18 项，桌面 1400 + 手机 390；固定盘中时钟）：四种交易（两笔减仓、刚平仓、缺 closePrice、盘中第 20 根）——全部=分项之和、两笔减仓逐笔合计 −550+650=+100/12000 = +0.8% 持平、缺价退回 last 得 +9.1% 错误且无巨大假数、刚平仓待定且无「出场后」行、盘中那根不算 → 「待定 第19日」；`git stash` 对照改动前 10 项红。`v888.js` 39 / `v889.js` 18 复跑全绿。 |
| v890 | **周期系统分析：按 2026-10-30 最新财报重做核实基线**（用户：大部分云厂商已公布最新财报，按上次相同的维度与标准重新评分并给出定论）。`CYCLE_BASELINE` 日期 2026-09-17→2026-10-30，11 条手填项逐条重写备注。**状态变化三条**：①capex 指引 未出现→**观察中**（MSFT 把 FY27 capex 指引从约 1,750 亿下调到约 1,700 亿，理由是第三方算力交付推迟、Azure +48%；其余三家维持或上调——字面下调但为供给侧排期，点亮会直接判第 6 阶段，故不点亮，备注写明下一季再降或第二家以需求为由下调就点亮）；②AI 投入产出比 观察中→**未出现**（GCP 63→82→103%、AWS 37→39%、Azure 48%，连续两季加速；Alphabet/Amazon 自由现金流为负属融资问题，由债务占比与信用利差承担、不重复计分）；③capex 参与广度 观察中→**已触发**（CoreWeave/Nebius 10 月跌三成以上、无非 AI 收入者基本发不出债，投入重新集中回头部）。其余维持：半导体订单未出现（TSMC 上调全年增速至约 44%、需求仍大于供给）、信用利差已触发且恶化（Oracle CDS 218→288bp 纪录）、债务占比 33%、循环交易已触发（Nvidia 1,050 亿担保等）、利好失效观察中、政策利率 4.00（10–2 投票、两票主张加息）、IPO 窗口已触发、折旧年限观察中。**得分 3.7→4.5/10（宽度背离若点亮 5.0），仍为第 4 阶段·金融化**；离第 5 阶段 6.0 线仍远，最近的跳档路径是 capex 指引这条硬规则。只改数据与文案、不改算法。 |
| v891 | **周期系统分析：复核订正 + 新基线自动套用到已有设备**（用户：「继续验证，没问题就直接在平台更新」）。①**复核订正一条**：v890 写「本季未见新的折旧年限调整」是漏查——MSFT 7/29 已宣布自 FY2027 起把数据中心与办公楼折旧年限 15→25 年，并因此把更多租约划为经营租赁、日历 2026 capex 口径从约 1,900 亿「降」到约 1,750 亿。判据问的就是「有没有哪家又把年限往后拉」，折旧年限 观察中→**已触发**；capex 指引备注补上「1,750 亿本身已是改口径后的数」与「市场读作 Google/MSFT 推迟上调」，状态仍为观察中。得分 4.5→**4.8/10**（宽度背离点亮 5.3），仍为第 4 阶段。②**自动套用**：此前新基线只对全新设备生效，老设备要手动点「载入基线」。`cycleSeed()` 现在对已有数据的每条判据检查 `rec.base`，与 `CYCLE_BASELINE.date` 不同就套用一次（写变更记录、不动备注、`at` 取基线日期），并打上 `rec.base`；`cycleApplyBaseline()` 与新设备种子同样打标。**标记打在每条判据上而不是 CYCLE_CHECK 顶层**——云同步只按 items/log/history 合并，顶层附加字段会丢，丢了就会反复套用、把用户之后的手动修改覆盖掉。每条每轮只套用一次，之后的手动修改不再被覆盖。测试 `cyc891.js`（桌面+手机：老设备自动升级到新状态、备注保留、写入 5 条变更记录、手动改后重载不被覆盖、无溢出无报错）。 |
| v892 | **周期系统分析：IPO 窗口条目口径修正 + Anthropic 递交 S-1 后重新判定**（用户：「Anthropic 马上要 IPO，现在 IPO 的打分是不是有点存疑」）。**①机制缺陷**：`ipo_window` 设成 `days:0`（事件型、永不过期），于是 7 月 SpaceX 的回撤一直挂着「已触发」，之后再没复核过——这条的复核周期改为 90 天，`how` 补上反方向（巨型发行按计划定价且首月守住发行价＝窗口仍开着），新增 `warn`「看最近一季，不是看历史上发生过什么」。**②重新判定 已触发→观察中**：Anthropic 10/26 递交 S-1（ANT，最早 11 月中旬，媒体估算 1.5–2 万亿，S-1 未给价格区间），发行人在推进而非推迟；但 SpaceX 回到发行价附近（约 $145）、Cerebras 回落到发行价、Figma 破发、OpenAI 仍倾向 2027、全年 IPO 数同比少约 12%。最关键的那笔尚未定价，结论等 Anthropic 的定价与首月表现。**③同日订正的基线需要能再次自动套用**：`CYCLE_BASELINE` 新增 `rev`，`rec.base` 改存 `cycBaseTag()`＝`日期#rev`，同一天内订正时递增 rev 即可让已套用过的设备再吃一次。得分 4.8→**4.5/10**（宽度背离点亮 5.0），仍为第 4 阶段。测试 `cyc892.js`（老设备自动升级、IPO 改为观察中、标记为 `2026-10-30#2`、手动修改重载不被覆盖、桌面手机无溢出无报错）。 |
| v893 | **离下一阶段：排序改为「先按屏幕上显示的那一档，同档内按 σ 距离，最后才看精确概率」**（用户：「距下一阶段的排序计算好像有点问题，现在可能更接近布局不过写的是正常」）。**原因不是算错而是排序键与显示精度不一致**：卡上只显示三档（≥40% 较可能 / 10–40% 可能 / <10% 不太可能），但排序用的是精确概率；同在「可能」档里，重叠窗口的独立样本只有几个、误差约 ±14pp，「28%」排在「26%」前面纯属噪声，结果是 FGI/RSI 各差 3 点、2 点的「布局」被差 12 点、5 点的「正常配置」压在下面，读起来就是「更接近布局却写成正常」。现在 `bandRank`（与 `BANDS` 同阈值）→ `z`（σ 距离，两项同时为两腿之和）→ 精确概率 → 首腿绝对距离。**不改概率本身**，档与档之间仍按概率分先后（较可能永远在可能之前），只改同档内的次序。若以后改 `BANDS` 的阈值，`buildNextStates` 里的 `bandRank` 要同步。测试 `nx893.js`（FGI 28 / RSI 40.1 夹具：布局排在正常配置前，两者同为「可能」档）。 |
| v894 | **Market 页 VOO RSI 改用实时价（与顶部 VOO 现价同口径）**（用户：「VOO RSI 好像不太对需要验证」）。**先验证公式**：`calcRSI` 与教科书 Wilder RSI（前 14 个涨跌幅 SMA 作种子、之后 RMA 平滑）在 200 组随机序列上逐值一致（唯一不一致是全平盘序列的 0/0，无意义）——公式没错。**偏差来源是数据时点**：RSI 用的是 `/api/history` 的最后一根 bar，而该接口服务端缓存 30 分钟，盘中那根要么是半小时前的价、要么还没生成；顶部 VOO、方向轴、宽度用的都是实时价，券商/TradingView 的 RSI 也是实时价，所以盘中会对不上。**修法**：开盘中把今天那根（`isLiveSession`）替换/追加为 `vooLive` 再算；昨日 RSI 只用已收盘 bar；休市时仍用历史最后一根，行为不变。周期分析回放与「离下一阶段」的 RSI 序列仍只含已收盘 bar（与 v834 同口径）。测试 `rsi894.js`（盘中 live 价与最后一根相差 6 时页面 RSI 与独立重算一致 19.7；休市 44.8）。 |
| v896 | **周期系统分析回到整数阶段（撤销 v895 的小数阶段）+ Market 页 VOO RSI 精确到两位小数**（用户：「周期系统分析回到老版本」「这里说的是 Market 页的状态，VOO RSI 使用详细的小数点来定义现在的状态和阶段」）。v895 的 `cycPos` 小数阶段整块撤销，周期系统分析回到「第 N 阶段」。真正要小数的是 Market 页的 RSI：`calcRSI`/`calcRSISeries` 原来 `toFixed(1)` 取整到一位，而综合建议用 `rsi < 45`、`rsi >= 65` 这类阈值判档——44.96 会被舍成 45.0 而判到「正常配置」，实际仍在「情绪偏冷」。现返回两位小数（判定用这个值），RSI 指标卡、三轴卡 `RSI x.xx`、「离触发还差多少」、「离下一阶段」的现值/阈值/差值都显示两位。周期分析回放与离下一阶段用的 RSI 序列同为两位，保持「回放最后一格 = 卡片 RSI」。测试 `rsi896.js`（盘中 19.72、休市 44.80 与独立重算一致）。 |
| v897 | **期权页：已结算记录可「撤回」到持仓中 + 持仓中新增「提前行权」**（用户）。①撤回：已了结卡片（到期OTM/已平仓/被指派）与「持有正股」卡新增「撤回」按钮，确认后 `status=open`，清除 `closedAt/closePremium/realized/settleSpot/assigned*`（置 null 而非 delete，三方合并按字段比较看得出）；若是行权的 CC，会把当时写进父 CSP 的出仓记录一并还原（仅当价格与日期都对得上）；到期日已过的合约打 `noAutoSettle`，`settleExpiredOptions()` 跳过它，避免立刻又按今天的价自动结算——需用户自己改到期日或重新选结算结果。②提前行权：持仓中卡片新增按钮，输入行权日期（开仓日~今天），`status=assigned`、`earlyAssigned=true`、`realized`＝100% 权利金（与 `_optMigrate` 自愈规则一致）；CSP 持有正股（`assignedStockSold=false`，之后「记录出仓」），CC 若有关联 CSP 则把行权价写入父 CSP 出仓。测试 `opt897.js`（桌面+手机）。 |
| v898 | **模拟仓存档：把这一期整套存起来，以同样本金开始全新一期**（用户讨论后选定：模型选股不管；存档时持仓按现价平掉；本金沿用；存档要带齐分析复盘/出场质量等全部元素；新的挂单和开仓从新一期开始）。详细设计见「模拟仓存档」一节。要点：①存档放独立云端 key（`api/data.js` 新增 `?archive=`，不新增函数），先上传、读回核对、再动本地；②重置用**纪元 `simEpoch`** 防复活——旧设备/旧 JS 推上来的旧一期模拟仓内容被服务端与合并逻辑一律丢弃；③查看存档=临时换内存数组、整页只读复用现有渲染，期间所有落盘与推送被 `_archView` 拦住。入口 Sim 页「存档 Archives」。测试 `arch898.mjs` 49 项（存档内容/目录/平仓盈亏、查看期间本地存储零变化与零推送、退出原样换回、B 设备带旧状态打开不复活、旧 JS 推送被 `simStripped`、上传失败本地不动、手机端无溢出），`devices` 74 / `race` 19 / `worker` 15 / `api837` 21 等同步套件复跑全绿。 |
| v899 | **模拟仓存档改为 Sim 页子页签，存档平仓价改用上一交易日收盘价**（用户：存档应是模型选股旁边的 tab，点进去是历史；正常进模拟仓是全新的；存档里没平的持仓按昨天收盘价平）。`data-sim-tab="archive"` + `#sim-archive-panel`，`setSimSubTab` 处理；离开查看态时自动退出存档视图。测试 `arch898.mjs` 改为走 tab 流程（平仓价 123=上一交易日收盘而非现价 120）。 |
| v900 | 模拟仓为空（存档重置后的新一期）时也显示总览卡（本金等），不再整页只剩一张空表；挂单/开仓流程未变。 |
| v901 | 存档目录里的结束日期＝存档当天（v899 曾写成最后一笔平仓日，会比存档日早一天）；平仓价仍是上一交易日收盘。新一期交易流程验证：重置后市价/限价/手动开仓、开盘时段成交、UI 平仓全部可用（`trade899.mjs` 8 项）。 |
| v902 | 存档页签版式：区块上方留白、标题与分隔线拉开；存档卡片右上角与「正在查看存档」横幅的结束日期统一取存档当天（旧存档也按 `createdAt` 显示，不再露出最后平仓日）。 |
| v903 | **期权：同标的多批已行权 CSP 的「正股池」——分批做、合并做都有** + **期权观察标的改为 SMH SOXL IWM GLD QQQ TQQQ（删 MAGS）**（用户）。①持有正股里同标的有 ≥2 批已行权未出仓的 CSP 时，先显示一张「正股池」汇总卡（总股数、加权均价、调整成本只扣 CC 权利金、正股浮盈、CSP 权利金/CC 累计），每批带勾选框；「合并卖 CC」把所选批次合成一笔 CC（张数锁定为所选批次合计，`linkedCspIds`＝所选批 id、`linkedCspId` 仍存第一批以兼容旧逻辑），「合并出仓」用同一个出仓价把所选批次一起出仓；池子下折叠「分批明细」仍保留每批自己的卡片，每批照旧能单独 `+ CC` / 单独出仓——**分批与合并两种做法并存**。已被未了结 CC 覆盖的批次不能再被合并 CC 选中（防止同一批股票被两张 CC 覆盖）。②**合并 CC 必须整批整批覆盖，不拆分某一批的股数**：行权时所有关联批次一起记为出仓（`_optSettleParents`，到期自动结算、提前行权、撤回三处都走它），盈亏仍按每批各自 `出仓价−本批行权价` 归属，合计等于按加权均价算的结果，汇总页数字不变；CC 权利金在单批卡片上按各批张数分摊（`_optCcShare`）。已了结的轮组卡里，合并 CC 与第一批配对，其余批次显示为独立卡片，总额不重复。不新增存储字段（池子是派生视图），云同步无需改动。③观察列表 `OPT_WATCH_SYMS`、卖出弹窗 chip、`ETF_DIST_THRESHOLDS`（TQQQ 与 SOXL 同档）、`ETF_DIST_NAMES` 同步；ETF 分布缓存键 v2→v3（同日旧缓存里没有 TQQQ）。Market 板块轮动里的 MAGS 不动（那是另一个列表）。测试 `pool903.mjs`（20 项）、`pool903b.mjs`（14 项）：加权均价 $48.80、合并 CC 5 张锁定、权利金分摊、行权两批同价出仓、汇总正股收益 3,100、分批 CC 只关联单批、合并出仓、桌面手机无报错。注：本次环境里旧回归套件已不在，未能复跑。 |
| v904 | **模拟仓页新增「仓位分布」卡（与 Dashboard 同一套逻辑与设计）**。`pieCard(list, baseNotional)` 参数化（默认仍是 `HOLDINGS` + `totalNotional`），模拟仓总览 `renderSimOverview` 末尾追加 `pieCard(SIM_HOLDINGS, simNotional)`，`#sim-overview > .ov-alloc` 跨整行。口径同 Dashboard：按投入成本 `cost×qty` 分板块、占比分母是模拟本金、现金单列、代码 chip 全列并按金额降序。 |
| v905 | **仓位分布卡（Dashboard + 模拟仓共用）间距与精致度升级**：头部下加发丝线、板块行之间发丝分隔且行距加大（上下 11px）、板块名加粗、笔数改圆角小药丸、轨道 5→8px、金额/占比等宽数字、代码 chip 改圆角胶囊带底色、现金行条弱化；手机端列宽同步收紧。只改 CSS，内容与口径不变。 |
| v906 | **仓位分布卡收细 + 与上方指标卡拉开层级**（用户：v905 太粗了，要的是模块与模块之间的排版）。轨道 8→5px、板块名/金额回到常规字重、行距 11→8px、chip 与头部数字缩小、分隔线更淡；仓位分布卡与上方四张指标卡之间多留 8px（`#sim-overview > .ov-alloc` 与 `.overview > .ov-alloc` 的 `margin-top`），读成独立一块而不是第五张卡。只改 CSS。 |
| v907 | **模型选股：每只票可就地更正代码，入场价仍取当周周一开盘价**（用户：录入时有一批里的代码写错了）。每只票名字旁加 ✎，点开变成输入框（Enter/失焦确认、Esc 取消、手机 16px 防 iOS 缩放）；`mpRenamePick` 把该票的入场价/检查点/最新价清零，交给既有 `mpRefresh` 按该批 `weekOf`（当周周一）的开盘价重新定价。已定价、已锁定的批次也能改；**不留任何「更正自」痕迹**（v907 首版曾加，用户要求去掉，别加回来）；同批已有该代码则拒绝。已知边界：云同步按批次 id 合并，两台设备同时改同一批时云端那份胜。测试 `mp907.js` 需用 http 静态服务（`file://` 下 `fetch('/api/…')` 不会被 Playwright route 拦到）。 |
| v908 | 模型选股更正代码后不再显示「更正自」标签与记录（见 v907）。 |
| v909 | **Inspirations 新增「AI 简报」页签：跟踪市场简报推荐的标的是否靠谱；页签行改为与 Sim 页同一套位置/样式**（用户）。①页签行从 `.page-topbar` 内右侧移到标题下方独立一行（`.page-subtab-bar`，`margin:0 0 14px`，与 Sim 页完全一致），三个页签：准备 / 复盘 / AI 简报（`trendo_insp_tab` 可存 `brief`；`setInspSubTab` 改为面板映射表，渲染收进 `renderInspActive()`）。②**记录在服务端、不依赖 app 打开**：`api/market-summary.js` 的 prompt 在正文后要求输出 `@@PICKS@@` + JSON 数组（sym / dir=long|avoid / why=catalyst|rotation|earnings|technical / etf=板块ETF白名单 / note，最多 6 个），服务端拆出后校验（代码 1-5 位大写字母、去重），随简报缓存返回 `picks`，并 `HSETNX trendo:brief_picks <简报日>`——**每个简报日只记第一份有标的的，手动重生成不改写**（否则「当时推荐了什么」被事后覆盖）。同一文件新增 `?picks=1` 读取模式（HGETALL），**不新增 serverless 函数**（Hobby 上限 12）。③**客户端全是派生值**（不落盘、不进云同步，无需四处同步）：`bpEntryDay(at)` = 简报生成后第一个美股开盘日（ET 9:30 前且是交易日则当天，否则下一个交易日，**不用模型选股的「当周周一」规则**，那会引入事后已知价格）；`bpSeries` 沿用模型选股的复权口径（入场价取原始开盘价、后续 adj_n/f0）；N 日 = 入场日之后第 N 个已收盘交易日（排除 `isLiveSession`）；超额 = 减去同期 VOO，简报标了板块 ETF 的另算对板块 ETF 超额；**跳空** = 入场开盘价相对简报前最后收盘，长期为正说明在追已涨完的票。历史请求 25 个一批（服务端截断 50 的坑）。④**统计口径**：回避类按相反方向计分（跑输才算对）；同一代码+方向再次出现标「重复」、不进统计（窗口重叠不是独立样本）；`/api/history` 查不到数据的代码标「代码无数据」（防 AI 编代码）、不进统计；独立标的 <30 个时黄色警示；按期限 × 方向（均值/命中率/样本）与按理由类型两张汇总 + 逐日折叠明细（展开状态 `_bpOpen` 跨重渲染保留）。卡底如实写明：没有「未被推荐的票」作对照、简报不再提某只票不代表看空。⑤AI 的备注文本一律 `bpEsc` 转义后再进 innerHTML。测试 `bp909.js`（桌面+手机：三个页签与 Sim 同位置同间距、独立/重复/无数据统计、转义、记住页签、无溢出无报错）。 |
| v910 | **AI 简报页签更名「AI 总结 AI Summary」+ 打开时今天的直接生成**（用户）。页签文案改名（`data-insp-tab="brief"` 标识不变）。`bpLoad` 读到记录后，若**当前简报日（`_briefSlotKey()`）没有记录**（cron 没跑，或那天的简报是上线前生成、没带标的清单），就带 `force=1&cron=1`（有 `_lastMktCtx` 则一并带 vix/fg/rsi/regime）直接生成一次再重读，期间面板显示「正在生成今天的 AI 总结…」；`force` 才能绕过 Redis 里没有标的的旧简报。**每个会话最多试一次**（`_bp.genTried`），AI 没给出标的也不会反复烧 API；服务端 `HSETNX` 仍只记第一份有标的的。注意这次生成会同时刷新 Market 页那份今日简报的服务端缓存。测试 `bp909.js` 沿用。 |
| v911 | **AI 总结页签：每天固定 3 做多 + 3 做空，更名「AI 总结 AI Briefing」**（用户）。提示词改为固定输出 6 个标的（3 个 `dir=long` 取自「机会」方向、3 个 `dir=short` 取自「风险/领跌」方向），服务端校验后**每个方向最多取 3 个**（多给截掉、不足不补），所以每天是 0–6 个、通常正好 6 个。「回避」统一改称「做空」：新方向值 `short`，服务端与客户端都把旧记录里的 `avoid` 当 `short` 读（不迁移存量数据）；计分仍是「之后跑输才算对」。标的来自当天那一次 Claude 生成，没有筛选器/基本面参与；代码真实性靠历史行情接口事后校验。注意 Market 页简报卡读的是浏览器本地缓存，强制生成后需点 ↻ 才与标的清单同一份。 |
| v912 | **AI 总结页签：逻辑审计修了 5 处 + 设计升级（多空差、最新一期、刷新）**（用户：「验证有没有逻辑问题，并继续更新设计」）。**审计查出的问题**：①**跳空的参照价不对**——取的是「入场日的前一根」，而盘中生成（比如在页签里直接生成）时那一根是简报生成**之后**才收的盘；改为 `bpRefLimit(at)`：美东 16:00 之后生成 → 当天收盘已知，否则只到前一天。②**行情拉取失败被误标成「代码无数据」**——某一批 `/api/history` 失败时，那批的代码全被当成 AI 编的代码；现在区分 `fail`（行情失败，不进统计、徽章如实写）与 `bad`（拉到了但没这个代码）。③**「每个会话试一次」不够**——AI 总给不出标的时每次开 app 都会强制生成一次、烧一次 API；改为落盘 `trendo_bp_gen`＝当前简报日，**每个简报日每台设备只试一次**。④**样本警告口径不对**——旧版按「独立标的 <30」判断，但 6 个标的一天就产生，20 日窗口还没走完；改为按**多空差已走满 5/20 日的天数**（`BP_MIN_DAYS=20`）报，并写明相邻几天窗口重叠、独立样本比天数还少。⑤**每 30 秒价格轮询都会整块重写 DOM**——内容没变就不动（`_bp.sig`），避免闪烁和冲掉选区。另：历史请求起点从入场前 7 天放宽到 10 天，防止长假后找不到参照收盘。**设计升级**：①**多空差**成为主指标——当天做多组平均收益 − 做空组平均收益，两边同日同口径，大盘涨跌在差里抵消，回答「AI 分不分得开赢家和输家」，而不是「那天大盘涨还是跌」；只用首次出现的标的；顶部卡片改为 多空差·5日 / 多空差·20日 / 单只命中率·5日 / 已记录天数，按期限表加「多空差」汇总行，逐日摘要显示当天 5 日多空差。②**「最新一期」区块**——打开页签最想看的是今天推荐了什么、现在怎么样：做多/做空两列，每只带理由类型、板块 ETF、备注与至今收益（未开盘/行情失败/无数据如实标出）；逐日明细内做多排在做空前。③右上「更新于 HH:MM」+ ↻ 手动刷新（重新读取记录与行情，不调 Claude）。④跳空说明拆成做多/做空两个平均值（做多长期为正、做空长期为负＝在追已走完的一段）。测试 `bp912.js`（28 项，桌面+手机，固定时钟）：多空差 6.28 与 Node 侧独立重算一致、20 日未走完显示 —、跳空参照上周五收盘、盘中生成的那期用前一日收盘而非入场前一根、重复/无数据/avoid→做空、行情全失败标「行情失败」、刷新后内容没变则 DOM 不重建、今天没记录时强制生成恰好 1 次且重开不再生成、无溢出无报错。 |
| v913 | **AI 总结页签：逐日记录手机端改横滑**（用户：「手机端逐日记录排版很紧」）。≤768px 时表格给足 640px 最小宽度、单元格不换行、容器横向滚动（`touch` 惯性 + `overscroll-behavior-x:contain`），代码列 `position:sticky` 钉在左侧（带右侧阴影），上方一行「← 左右滑动查看全部期限 →」提示；桌面不变。重复行淡化改为只淡化单元格内容（整行 opacity 会让钉住的列透出后面滚过的内容）。测试 `bp913.js`（390px 可横滑/代码列滑动后位置不变/期限列≥48px/页面无溢出；1400px 无提示无横滑；无报错）。 |
| v914 | **AI 总结逐日记录：横滑表格改为逐只卡片，删除「跳空」**（用户：横滑也奇怪、跳空有没有必要）。每只标的一张卡片：代码+多空徽章+理由+至今收益，备注一行，下方 1/5/10/20 日四个等宽小格（收益 + 超额），手机与桌面同一版式，不再有横滑/固定列/滑动提示。**跳空**（入场开盘 vs 简报前收盘）整列与汇总说明一并删除：它只能说明简报是否追涨，不影响多空差/命中率，却占一列、需解释，去掉后 `gap` 字段不再计算（`bpSeries` 里的 `prev` 仍保留作参照收盘）。v913 的横滑 CSS 已清除。 |
| v916 | **AI 总结「最新一期」回到 v914 设计**（用户：「还是用上个版本的设计」）。撤销 v915 的翻期切换（‹ ›、位置计数、本期 5 日多空差一行、列头计数、每只 5 日小行），「最新一期」恢复为 v914 的单标题 + 做多/做空两列；顶部四张汇总卡与逐日记录卡片本来就没动，保持现状。缓存版本直接升到 v916（跳过 v915 的回退号，避免已缓存 v915 的设备不更新）。 |
| v917 | **AI 总结页签：删除「按期限」汇总表，逐日记录摘要只留日期+周几**（用户）。删掉「按期限 · 超额(pp) · 命中率 · 样本」整块（`hzTbl`），「按理由类型」保留；逐日记录卡片收起时只显示 `YYYY-MM-DD 周X`（去掉右侧「5日多空差」），展开后的逐只卡片不变；顶部四张汇总卡与最新一期不动。 |
| v918 | **AI 总结：「1 日」一直空着的 bug**（用户：昨天给的标的收盘一天了，1 日还没数据）。`bpSeries` 把 N 日算成「入场日之后第 N 个交易日」（`fut[N]`），所以 1 日要等入场**次日**收盘；而用户的口径是「开盘买入、当天收盘＝1 日」。改为 `fut[N-1]`（入场日当天收盘＝1 日、5 日＝第 5 个交易日收盘，全部期限同步前移一天），注脚同步。 |
| v919 | **AI 总结逐日记录摘要加「最佳表现」**（用户）。收起行右侧显示当天标的里至今表现最好的一只与百分比（做空按相反方向计分，跳过重复/无数据/行情失败的）；全部没有至今收益时不显示。 |
| v920 | **AI 总结逐只卡片只留标的本身涨幅**（用户）。去掉每只的超额（对 VOO/板块 ETF）、理由·板块标签、AI 备注，只留代码、多空徽章、至今与 1/5/10/20 日涨幅；注脚同步。入场价口径未变：简报生成后第一个美股开盘日的**开盘价**。 |
| v921 | **AI 总结逐只卡片显示入场价（入场日开盘价）以便核对**（用户：AMD 平台 −1.7% 而行情软件 −0.17%）。排查：取数与换算无误（`/api/history` 的 open/close 按美东日期对齐，`bpSeries` 以入场日开盘价为基准）；差异来自**基准不同**——平台是「入场日开盘→收盘」，行情软件的日涨跌是「前收→收盘」，开盘跳空越大两者差越大。本环境连不上 Yahoo，未能用真实数据逐笔核对。 |
| v922 | **AI 总结涨幅改用市场标准口径（前收→收盘）**（用户）。基准由「入场日开盘价」改为「入场日前一个交易日收盘价」，所以 1 日＝行情软件的当日涨跌；卡片显示「前收 $x（日期）」，没有前收时退回开盘价。多空差/命中率同步用新口径；**v909–v921 里「入场价取开盘价」的说明作废**。 |
| v923 | **AI 总结逐日摘要「最佳」数字与卡片对不上**：做空标的此前显示按方向取反的值（跌 3% 显示 +3.00%），卡片里是 −3.0%，且小数位也不同。现排名仍按方向计分，但显示该股自己的涨跌幅（同值同 1 位小数），做空加「（空）」标记。 |
| v924 | **AI 总结：逐日记录同一日期重复出现 + 摘要同时给最佳多/最佳空**。多个简报日（周六/周日/周一各一份）会落在同一个入场日，原先各自一张卡、日期重复；现按入场日合并（同代码+方向只留最早一份）。收起行右侧改为「多 SYM +x% · 空 SYM −y%」，各取本方向表现最好的一只，显示该股自己的涨跌幅。 |
| v925 | **AI 总结：同日合并后每个入场日固定只留 3 多 3 空**（v924 合并多份简报后标的会超过 6 个）。按简报先后顺序取，每方向前 3 个，后来的简报补不进来。 |
| v926 | **分析复盘判定头手机端排版**：横排四项（笔数·已实现·胜率·盈亏因子）在 390px 下会在「胜率 60% ·」后折行，留下悬空分隔点，判定徽章还被顶到折行那一行右端。手机端改为 2×2 指标格（标签在上、数字在下），分隔点隐藏，徽章独占首行；第一项文案改为「已平仓 N 笔」使四项都是「标签+数字」结构。桌面不变（月度回测与现持仓共用同一模板，一并受益）。 |
| v927 | **微交互与动效第一批（只动 opacity/transform，不改布局与配色）**：①桌面（`hover:hover`+`pointer:fine`）补按压反馈——chip/tab/btn 按下 scale(.96)、卡片悬停上浮 1px、按下 .99（手机端 v7 起已有）；②所有 `<details>` 展开内容 `fold-in` 淡入下移 4px（.2s）；③抽屉实时价变化时 `.hero-price .p` 闪一下涨绿/跌红（`.val-flash-up/down`，.9s，`syncDrawerLive` 里触发）；全部在 `prefers-reduced-motion` 下关闭。 |
| v929 | **撤回 v928 顶部卡片填充风格（回到 v927 样式）+ 抽屉里可改持仓类型**：用户觉得填充色块奇怪，整体 revert。新增：持仓中抽屉头部「名称 · Equity」改为下拉框（Equity/ETF/Crypto），改后立即 `saveToStorage()` 并重渲染表格与总览，toast 提示；真实仓（`wireDrawerEdits`）与模拟仓（`wireSimDrawerEdits`）各接一份；已平仓抽屉仍只读显示。注意 `kind` 影响筛选分类与 crypto 的 `-USD` 行情代码；挂单（`SIM_PENDING`）里的 kind 不在此处改，需撤单重下。 |
| v930 | **Dashboard 顶部卡片改为模拟仓总览同款样式 + 按压动效去卡顿**：①`#overview .ov-card` 对齐 Sim 页 `.sim-card`——平 `--bg-1` 底 + 细描边，去掉青色短线（`.ov-tick`）、右上光晕、NAV 渐变底与渐变字，尺寸与网格布局不变（作用域限定 `#overview`）。②按压卡顿处理：卡片（`.hc-card/.journal-card/.wl-card`）不再用 scale / 悬停上浮（大卡片缩放要重绘整块文字，是卡的来源之一，v927 加的悬停 translateY 一并删除），改成按下 opacity .88、松手 .12s 回弹；小控件缩放 .97 且按下瞬时（`transition-duration:.05s`）；全局给按钮/卡片/行加 `touch-action: manipulation` 去掉触屏点击延迟。 |
| v931 | **页签切换与抽屉弹出的入场微动效**（用户）。①页签内容淡入：`tabSwap(panel)` 给面板内除 `.panel-head` 外的子元素加 `.tab-swap`（opacity + 6px 上移，.22s），接在现持仓/模拟仓的「持仓中/已平仓」页签点击处；Sim 页子页签（模型选股/存档/模拟仓）靠 CSS 动画在 `display` 由无变有时自动触发。②抽屉弹出：`drawerIn()` 在两个 `openDrawer` 里给 `#drawer` 临时加 `.drawer-in`（600ms 后移除，避免之后切换滑动类时动画重播），头部与正文依次上浮淡入（延迟 .08s/.14s，`backwards` 填充）；左右滑动切换的 `swipe-*` 动画不受影响。全部只用 opacity/transform、结束后不留 transform（不形成 containing block），`prefers-reduced-motion` 下关闭。页面级切换原本就有 `.page-enter`。 |
| v932 | **抽屉弹出动效只留抽屉本身的滑入，去掉内容区（头部/正文）的依次上浮淡入**（用户：「抽屉动效说的是抽屉本身模块的动效，其中的内容区动效可以删除」）。删除 `drawerIn()` 及两处调用、`.drawer.drawer-in` 与 `@keyframes drawer-part-in` 及 reduced-motion 里对应选择器；页签内容淡入（`tabSwap`）与左右滑动切换动画不受影响。缓存 v932。 |
| v933 | **手动平仓的默认日期改按美东日历，修出场质量「出场后第 N 日」与实际平仓日差一天**（用户：模拟仓出场质量的日期没对齐）。平仓弹窗默认日期、日期上限与 `closePosition` 的兜底日期原来用 `new Date().toISOString().slice(0,10)`（UTC 日期），而 `/api/history` 的交易日是美东日期、`eqVerdict` 用 `日期 > 平仓日` 取「出场后」的交易日：北京早上（≈美东前一天晚间、UTC 已跨日）手动平仓会记成「第二天」，于是第二天那根日线被当成出场前、少算一个交易日。改为 `etNow().date`。挂单自动成交发生在美股开盘时段（UTC 日期与美东相同），不受影响；**已记下的旧平仓日期不会回改**。缓存 v933。 |
| v934-v935 | 出场后「待定」徽章：v934 曾改成「2/20个交易日 · 11-27 +2.7%」，用户嫌文案多，v935 撤回为「待定 第N日 ±x%」。其中「第N日」数的是**交易日**（休市/节假日/盘中未收盘那天不计），平仓 11-24 后隔着感恩节只走 2 天是正常的，不是日期没对齐。缓存 v935。 |
| v936 | **模型选股：标的拆股/合股后收益算错**（用户：选股里有拆股的标的，计算方式需要调整）。Yahoo 返回的 OHLC 会随拆股整体回溯调整，而 `entryPrice` 与已冻结的检查点是拆股前口径写下的，拆股后新取的价格是新口径，一除就差整个拆股比例（2 拆 1 → −50%）。`mpRefresh` 每次取到日线，就拿当前口径下入场日开盘价与已存入场价比，差出 2% 以上即判定口径变了，把入场价、各检查点、最新价按同一比例（`k = 新开盘 ÷ 旧入场价`）换到当前口径，已有收益率不变；之后新增的检查点天然用新口径。分红仍由 `f0` 处理。限制：只在批次还有未走满检查点时才会刷新，全部走满（d60）后的批次不再拉取，之后发生的拆股不会再校正。缓存 v936。 |
| v937 | **AI 总结顶部卡片改为「做多 / 做空各自的表现」**（用户）。顶部先并排两块：做多、做空，各给「至今平均」大字 + 1/5/10/20 日平均涨幅与方向胜率（做多涨、做空跌；做空的平均涨幅越负越好、颜色按方向对错着色）+ 样本只数，用标的自己的涨跌幅（与逐日卡片同口径）；下方一排保留多空差·5日、多空差·20日、已记录天数；原「单只命中率」卡并入两块里。逐日记录收起行的「多 / 空 最佳」确认口径：取已收盘的最新一根（`last`，前收→最新收盘，不含盘中未收盘的今天），做多取涨最多的一只、做空取跌最多的一只。 |
| v938 | **市场日报 AI 简报（同时是 AI 总结页签的标的来源）升级为 Claude Sonnet 5.5**（用户）。`api/market-summary.js`：模型 `claude-sonnet-5-5`、`output_config.effort="low"`、`max_tokens` 1600→4000（新模型默认带思考，思考 token 计入上限）；取文本改为按类型找 `text` 块（开思考后 `content[0]` 可能是 thinking 块，原写法会取到空串）；加 `fallbacks:"default"` + beta 头 `server-side-fallback-2026-07-01` 并处理 `stop_reason=="refusal"`。价格 $2/$10 每百万 token（4.6 为 $3/$15），估算每次约 $0.02。只改服务端，无缓存版本号变更；持仓分析/回撤解读未动。**未实测**：本环境无 API 密钥，上线后第一次生成请留意简报与标的清单是否正常。 |
| v939 | **三个 AI 接口统一为 Claude Sonnet 5.5 + effort medium**（用户：推理用 medium，持仓分析和历史回撤也升级）。`market-summary.js` effort low→medium；`holdings-brief.js`、`drawdown-context.js` 由 4.6 升到 `claude-sonnet-5-5`，`max_tokens` 900→3000、500→3000（思考 token 计入上限），同样加 `fallbacks:"default"` + beta 头，取文本改按 `text` 块找，拒答时分别返回 502 / 空解读。超时仍 30 秒：medium 比 low 慢，若手机端出现「AI request failed … timeout」需放宽。只改服务端，无缓存版本变更，**未实测**。 |
| v940 | **访问密码重设为 `Trendo`**（用户要求）。只改 `index.html` 里的 `PW_HASH`（SHA-256）与注释；之前注释里的默认密码已与实际哈希脱节。已登录的设备因 `trendo_auth_v1` 仍无需重输。缓存 v940。 |
| v941 | **出场质量「出场对错」判定阈值 ±3% → ±5%**（用户：出场质量都按 5% 为基准）。`EQ_VERDICT_PCT` 一处常量，逐笔徽章、顶部汇总、金额、盈亏×对错 2×2、筛选共用同一判定，所以全部同步；卡头注脚「±5% 为界」自动跟随。出场效率 70%/45% 分档不是这个口径，未动。**已记下的结果会按新阈值重新判**（判定是实时算的、不落盘），个别原本 3–5% 的「错误/正确」会变「持平」。缓存 v941。 |
| v942 | **周期分析「暂时无法回放」：FGI 接口加兜底 + 失败原因写清楚**（用户报）。卡片只在 FGI/VIX/VOO 历史缺失时才出现这句话；本环境连不上 CNN 与线上站点，**线上究竟是哪一项失败未能实证**，最可能是 CNN 拒绝请求。①`api/feargreed.js`：完整浏览器请求头、默认地址失败或无历史时再试 `/graphdata/<起始日>`；每次成功把读数+日频历史合并存 Redis `trendo:fgi_last`（留 800 天），上游全失败时返回存档（`stale`/`asOf`/`error`），无存档才 502；`maxDuration` 20。②`api/history.js`：query1 失败换 query2 重试（404 不重试）；有 symbol 缺失时只缓存 60 秒，不再把一次偶发失败固定住半小时。③客户端：空态按 `why` 写明缺哪份数据及上游报错；**FGI 缺失时此前静默按 50 计算、看起来像真的中性**，现在页面顶部提示、FGI 卡与情绪轴显示「暂缺」、离下一阶段/离触发不列 FGI、AI 简报不传 fg；存档读数超过 4 天不当现值；回放的 FGI 前值最多补 5 个交易日。④`api/market-summary.js` 定时生成时的 CNN 地址拼错（`feargreed`→`fearandgreed`），FGI 一直没传进去，已改。测试：真实 handler + 浏览器 11 项（正常/存档/全挂/VIX 缺）。 |
| v943 | **VIX 历史取不到导致周期分析仍无法回放**（v942 上线后空态点名是 VIX）。`api/history.js` 改为逐级尝试：Yahoo query1 → query2（起止日期写法）→ 指数再试 `range=` 写法（`/api/quote` 用它取得到 ^VIX）→ **CBOE 官方历史 CSV**（`cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv`，VXN 同理）；HTTP 200 但没有收盘价也算失败继续往下。响应新增 `errors: {symbol: 每一步原因}`，周期分析空态直接显示。`maxDuration` 30。Yahoo 为何只对 ^VIX 历史失败未能实证（本环境连不上）。 |
| v944 | **全站交互与设计细节统一 + 三个百分比/符号 bug**（用户：「继续更新平台里的交互细节和设计」；先用模拟数据把六页×桌面/手机全部截图量过再改）。**修的 bug**：①AI 持仓分析传给 Claude 的盈亏小了 100 倍（`h.pnlPct` 存的是**小数**，服务端按百分数读，+13.6% 被当成 +0.1%）——**新用 `h.pnlPct` 时记得它是小数**；②模拟仓「交易记录」持仓中的百分比同样错 100 倍；③出场质量「损耗」为负时显示 `−$-301`，现为 `$0`；历史回撤 0 显示 `-0.0%`；总资产曲线区间窄时三条刻度都写 `$125k`，现按刻度间距定小数位并挪到左侧。**弹窗**：`syncMarqueeState` 成为两套弹窗（`.open` 类 / 期权模块内联 display）的统一状态入口（`wireModalA11y` 用 MutationObserver 监听）：打开时背景锁滚动、焦点进弹窗（不落到输入框，手机不弹键盘）、Tab 不出弹窗、关闭后焦点还原；Esc 一次只关最上层（此前关不掉弹窗、反而关掉后面的抽屉）；弹窗开着时 `/ n ↑ ↓` 快捷键不响应。**导航**：换页回到顶部（此前沿用上一页滚动位置），再点当前页 = 回顶部；悬浮「+」向下滚时收起、回滑出现，期权页点它直接开「卖出期权」。**Market 页**：再次进入保留旧内容、后台换新（简报卡与板块区节点原样接回），刷新失败提示并保留旧结果；首次加载用骨架屏，失败给重试按钮。**手机端**：总览改为 总资产整行 + 2×2 + 仓位分布整行；持仓列表只留 代码/评级/最新价(下方入场价)/浮盈亏（已平仓：代码/平仓价/日期/盈亏），不再横滑（`PHONE_COLS`/`isPhone()`，跨断点自动重渲染），行尾操作列去掉（触屏上本来透明却点得到，操作在抽屉与卡片视图里）；期权 6 格指标 2 列；评级绩效表去中位数列；灵感页各模块与其他页左右对齐；小按钮触控高度 ≥32px。**统一**：去掉 `.panel` 四角括线；第一个分区紧跟标题（`.mkt-sec:first-of-type` 命中的是标题行 div、从没生效过）；模拟仓出场质量不再重复标题；财报日历同一只票的实盘/模拟合成一行。启动画面 2.1 秒缩到 1.2 秒；股票图标加载成功后才盖住代码缩写（此前先露白方块）。未用真实行情验证。 |
| v945 | **启动页改为平台布局线框 + 停留 2 秒 + 清掉写死在 HTML 里的旧版示例表**（用户：刷新刚加载时背景会露出老版本设计图）。根因：`index.html` 的 `#thead-row`/`#tbody` 里一直留着早期设计稿的静态示例持仓（META/BTC/NVDA… 13 列旧布局），`desk.js` 没跑完前就露在外面，v944 把启动画面缩到 1.2 秒后更明显。现表头/表体为空壳，由 `renderTable()` 填；**不要再往 `index.html` 里写示例数据**。启动页＝`.sk-wire` 线框（桌面侧栏/平板/手机三种排法，尺寸照真实 Dashboard 量出）+ 居中品牌标，主题、强调色、侧栏收起状态在脚本前先应用。退场条件：至少 2 秒（1.7s + 0.3s 淡出）**且** `desk.js` 末尾调了 `window._trReady()`；脚本加载失败时 10 秒兜底退场。 |
| v946 | 密码页图标由旧的渐变折线图标换成现行 TRENDO 品牌标（与启动页、侧栏、`logo.svg` 同一图形），去掉图标光晕。 |
| v947 | **启动页简化为品牌标 + 加载条，不设固定时长**（用户）。删掉 v945 的布局线框、副标题与 2 秒下限；`desk.js` 末尾调 `_trReady()` 即淡出（仅留 0.4 秒下限防一闪而过，脚本加载失败仍 10 秒兜底）。用户给的参考时长是约 2.5 秒，若以后要固定时长用这个数。 |
| v948 | **修手机端模拟仓页首屏点不动（模拟仓/模型选股/存档页签等）**（用户报，v944 引入）。v944 用 `::after{inset:-11px}` 给「编辑模拟本金」按钮扩大触控区，但该按钮行内写着 `all:unset`，把 `position:relative` 冲回 static，伪元素改以整屏为参照、透明地盖住首屏所有点击。改 `position:relative !important`。**教训：用绝对定位伪元素扩触控区前，先确认宿主真的是定位元素；改完用 `elementFromPoint` 逐个量可点元素有没有被盖住。** |
| v949 | **周期系统分析：按 2026-12-29 联网核实重做基线**（用户）。`CYCLE_BASELINE` 日期 2026-10-30→2026-12-29、rev 归 1，11 条备注全部重写，只改数据不改算法。**状态变化一条**：IPO 窗口 观察中→未出现（按上一轮写死的标准：Anthropic 定价高于区间、查到的首月收盘未破发；SpaceX 回到发行价上方）。**数值变化两条**：债务融资占比 33→36（高盛）、政策利率 4.00→4.25（12/9 加息，2027 点阵图中位 4.6%，再加两次到 4.75 就会越过 4.5 触发线）。其余状态维持，其中信用利差明显恶化（Oracle CDS 288→最高约 420bp）、neocloud 融资出现停工案例。**得分**：宽度背离 未出现 4.3 / 观察中 4.5 / 已触发 4.8，均为第 4 阶段·金融化。网页正文在本环境打不开，读数来自检索摘要、多为二手来源。下次复核点：1 月底–2 月初四家超大厂财报（capex 指引、云收入、折旧年限）。 |
| v950 | **周期系统分析：得分走向重做 + 变更记录修正 + 同卡数字对齐**（用户：核对分数趋势和记录的逻辑）。**查出的问题**：①走向把不同口径（v769/v794 改过权重与判据）的每日快照连成一条线，而规则文字又写「不同时间可以直接比较」；②头部得分向下取整、走向四舍五入，同一个分数差 0.1；③收起态与展开态的「首次读数」取的不是同一条；④「T1 0/2」是条数、「T1 1/6」是得分，标签一样；⑤数字项在同档内变化（债务 33→36、利率 4.00→4.25）不留痕，状态显示成英文 `watch → clear`，日期按 UTC 会差一天，多设备各自套用基线留下重复记录，合并后顺序乱；⑥宽度背离没数据时分母少一条，照样被写进快照和已确认阶段。**现在**：`cycTrend(p)` 用**当前口径**重算整段——人工判据按 `CYCLE_ROUNDS` 各轮读数从核实日起生效，宽度背离按日线逐日回看，最新一轮之后的手动改动按变更记录（`src:"me"`）倒推，最后一点恒等于头部得分；`cycHistHTML` 画台阶线并逐轮列出是哪几条动了、各值多少分。得分全卡统一 `fx10`（四舍五入两位；穷举确认不会误越分档线）。变更记录走 `cycLogChg`（状态或数值变了都记，带来源与数值），`cycTidy()` 去重排序。每日快照只作「当时存档的读数」，权重口径不同的标「旧口径」。套用基线/存档改走 `saveDerived()`。**09-17 那轮的折旧年限补记为已触发**（MSFT 7/29 公告当时漏查），否则走向会多出一段假的上升。**换新基线时，把被替换的那一轮按同样格式追加进 `CYCLE_ROUNDS`**，否则走向会缺一段。 |
| v951 | **周期系统分析：变更记录从 2026-09-17 首轮核实起给全 +「得分走向」更名「得分趋势 Score Trend」**（用户）。`cycLogRows(p)` 由 `CYCLE_ROUNDS` + `CYCLE_BASELINE` 推出每一轮的基线变更（日期＝核实日，不再是「这台设备哪天打开的」，各设备一致），本机日志只补手动改动、阶段确认与推不出来的条目；早于首轮的不显示。轮次可带 `fix:[[id,from,to]]` 记补录（09-17 折旧年限 → 10-30 补记）。 |
| v952 | **手机端总览字号收小 + 模拟仓三个页签切换不再跳动、对齐**（用户）。①手机端 Dashboard 总览：总资产 38→28px、其余大数字 22→19px（≤380px 为 18）、说明 11→10px、最佳/最差 13–14→12px；模拟仓总览同步 26→19px。②页签跳动的原因：「New Sim Position」在存档页签被 `display:none`，标题行矮一截、整排页签上移 46px（桌面 4px）；选中项加粗又让各页签宽度变化；三页首个元素起点分别差 14–24px。现手机端撤掉该按钮（悬浮「+」做同一件事），桌面只隐形不撤位；页签字重恒定；三页都以同一个 `.sim-section-label` 起头（概览 / 本周选股 / 存档当前一期），存档内容改用卡片外壳；切换只淡入不位移。**新增模拟仓页签时第一个元素用 `.sim-section-label`。** |
| v953 | **财报日历空白修复 + 灵感页三个页签与模拟仓同一套版式**（用户）。①财报：查出四处问题——(a) 每只持仓各发一次请求、与行情轮询共用 Finnhub 每分钟 60 次额度，撞 429 后退到 Yahoo（要 crumb，拿不到）→ 返回 null，而 null 被 CDN 与浏览器当成「没有财报」缓存一天；(b) 缓存里有日期但持仓没带 `earnings` 字段时从不回填；(c) 上游不保证升序却取第一条；(d) 全失败时不重渲染，一直写「正在更新」。现 `api/earnings.js` 支持 `?syms=`（≤15），结果存 Redis `trendo:earnings_v1` 一天，**失败带 `error` 且不缓存**；客户端缓存键换 `trendo_earnings_cache_v2`，每次先把缓存日期落到持仓，失败原因写在模块里 + 重试按钮 + 65 秒后自动再试（最多 3 轮）；ETF/加密不查。线上究竟是哪一步失败未能实证（本环境连不上）。②灵感页：三个面板都以 `.sim-section-label` 起头、同宽同边线（去掉准备/AI 总结的 960px 居中），切换只淡入；`.bp-sec`/`.bp-head`/`.insp-sep`/`.insp-block` 删除，改用同一组件。 |
| v954 | **财报日历改为整张日历一次拉回**（用户：很多仍写着拿不到）。逐只问 Finnhub 与行情轮询抢每分钟 60 次额度，持仓一多必撞 429，合并请求也没减少上游次数。`api/earnings.js` 现在先取 Alpha Vantage `EARNINGS_CALENDAR`（一次请求返回未来 3 个月全部公司；默认用官方文档示例的 `demo` key，可设 `ALPHAVANTAGE_API_KEY`），失败再用 Finnhub 按周拉整张表（14 次），存 Redis `trendo:earncal_v1` 一天；表里没有的才逐只补问。整张表完整而没有该代码 = 「下次日期未公布」，不再算失败。Yahoo quoteSummary 要 crumb、恒 401，已删。模块底部分两行写「下次日期未公布」与「查询失败（原因）+ 重试」。缓存键升 `trendo_earnings_cache_v3` / `trendo:earnings_v2`。Alpha Vantage 在线上能否取到未能实证。灵感页「多空表现」英文改 History Performance。 |
| v955 | **全页面走查：对齐、触控、文案与交互统一**（用户：继续更新交互和设计细节）。①数值/文案：Analytics「平均持仓」大字原是盈亏持仓天数之比（1.1x），与标签对不上，改为平均天数，下方写盈利单/亏损单各多少天；总资产曲线涨跌 <0.1% 时显示两位小数（不再「-0.0%」配 -$50）；「按 bx.sector 汇总」改「按板块汇总」；板块状态去掉 emoji。②手机端：「持仓列表」标题与其他分区标题同一条左线（删掉旧的 21px 缩进规则）；「离触发还差多少」数值靠右；期权两个按钮并排；周几分布/AI 总结奇数张卡最后一张铺满；挂单撤销、立即检查、折叠箭头触控区 ≥34px；挂单标题、市场模型详情改用统一组件；交易记录日期不折行。③交互：子页签键盘操作（← → Home End）与 ARIA 抽成 `wireSubTabs`，模拟仓与灵感页共用；模拟仓滚动后切页签回到页签行。 |
| v956 | **全平台计算审计**（用户）。**①日期统一走美东交易日历**：新增 `currentSessionStr()`（现价 `last` 所属的交易日，美东 9:30 起算今天）、`getLastTradingDayStr()`（最近已收盘，16:00 起）、`todayET()`（记账默认日期）、`isTradingDay`/`_dayShift`；原来用本机日期配固定 UTC 20:00，北京清晨会多算一天、冬令时早一小时；`toISOString().slice(0,10)` 的记账日期全部改 `todayET()`，**以后别再用 UTC 日期**。**②今日盈亏**：本交易日开的仓/加的仓按买入价算（`_todayBase`），不再把买进之前的涨跌算进来；日历与每日记录用 `portfolioDayPnl()`（含今天平掉的），记在交易日上，周末/假日不再重复记一天；平仓当天按成交价而非收盘价。**③R 倍数**：止损上移到成本之上时沿用上移前的 1R（`h.r0`），此前盈利单会变负 R；没设止损的 R 为 `null`（显示 —），不进 R 分布与平均 R；`fmt.rMult(null)` 返回 —。**④减仓后再加仓**：剩余成本 = 全部买入 − 已卖出带走的成本，此前已实现+浮动对不上实际；合并记录的成本按股数加权，撤回/删除按交易 id 取整组（`tradeRecordsOf`/`restoredFrom`）。**已存在的老持仓成本不自动改**，下次加仓或删记录时才重算。**⑤** 已平仓改出场价不再丢掉权利金；删减仓记录会把股数还给没有账本的老持仓。**⑥挂单成交的入场日 = 成交日**（客户端与 worker），此前是下单日。**⑦期权到期结算用到期日收盘价**（`_optExpiryClose`，拿不到就先不结算），不再用打开页面时的现价。**⑧VOO 月涨跌幅起点改为上月最后交易日收盘**；历史月份持仓分批取价。**⑨历史回撤的峰值由平仓记录累加得出**（`lifetimePeak`），不再因设备而异。**⑩总资产曲线**：去掉假日、北京时间下标签与月末错位、第一个月变动基准错误；「本周」改「近5日」。**⑪`api/quote.js` 盘中判定改美东挂钟**；加密货币某分钟无成交时不再返回 0。 |
| v957 | **演示模式退不出来、还会覆盖真实记录**（用户问「Demo 如何刷新回到正常」时查出）。旧版进入演示会把示例数据写进 localStorage；示例持仓没有 `last`，刷新后 `renderTape` 报错、整个启动中断；`_syncFlush` 没拦演示模式，切后台/关页面会把示例数据推上云端盖掉真实记录。现在：①演示期间 `Storage.prototype.setItem/removeItem` 置空（本地存储只读）、不推不拉，顶部横条带「退出演示」（= 刷新）；进入前先把未推送的改动送出去。②`_hasDemo` 按 代码+入场日+成本 识别示例记录（`_DEMO_RECS` 与 `api/data.js` 的 `DEMO_BLOB` 要同步改）：本机被污染而云端干净 → 启动时自动恢复；云端也被污染 → `_demoRepair` 弹窗让用户选（这台设备的记录 / 云端历史 / 只删示例），选之前不推不拉。③服务端拒收「云端原本没有、突然带着示例记录」的推送（409）。④顺带修「历史云端记录 → 恢复」：此前带着快照的旧 rev 推送，被 409 后又把要丢掉的内容合并回来，现用云端当前 rev（`_replaceAll`）。⑤没有现价的持仓先用成本顶上。 |
| v958 | **默认页改为现持仓 + 总览卡片重排与手机端精简**（用户）。`trendo_last_page` 改存 sessionStorage：重新打开一律进现持仓，同一窗口内刷新仍留在原页。总览顺序：总资产 → 今日盈亏 → 总浮盈亏 → 总风险敞口 → 最佳/最差 → 仓位分布。手机端每张卡只留中文标签 + 数字 + 一行说明（`.lb-en`/`.m-hide` 仅桌面显示：英文名、胜负笔数、盈均/亏均、0 笔近止损），间距与说明字号略加大。 |
| v959 | **等待动画全站统一 + 细节走查**（用户问为什么只有 Market 页是线框图）。只有 Market 与波动画像用骨架线框，其他模块各写各的（转圈/纯文字）；现全部改用 `loaderHTML(text, big)`＝启动页同一条加载条 + 一句说明，骨架与转圈的 CSS 已删，**新模块要等网络时用它**。走查修复：月度回测只有一笔时最佳/最差重复显示同一只 → 「唯一一笔」（`bestWorstHTML`，三处共用）；真实仓资金利用率误写「模拟仓 $Xk 基准」；没有数据的胜率/收益率不再着红绿；回撤 0 不显示「-0.0%」；期权现价没有日期时不留孤立的 @；策略手册手机端改逐条排版、不横滑、去 emoji；手机端单数个指标卡最后一张铺满；市场宽度三格手机端并排。 |
| v960 | 手机端总览卡片恢复英文名：中文在前、小号灰色英文在后（`.lb-en`，与分区标题同一写法），内边距加到 16px；次要拆分仍只在桌面显示。桌面不变。 |
| v961 | **浅色模式（冷灰白底）**（用户选定）。页面浅灰 → 卡片纯白 → 小格更浅的灰；涨跌/VIX 五档/建议七档/持仓状态同色相、明度压到白底可读；约 80 行写死的颜色改为通道变量，深色模式逐像素对比基本不变。设置里主题三档（深色/浅色/跟随系统），手机端顶栏新增设置按钮。规则见「CSS 设计规范」。 |
| v962 | **AI 内容、持仓卡片、板块轮动的细节**（用户：继续更新设计）。①三张 AI 简报共用的 `_briefSummaryHTML` 识别 `**加粗**`、`- ` 列表与 `#` 标题（此前原样显示符号）；手机端标题中英文上下两行、时间不折行。②持仓卡片：状态改成与评级 chip 同类的胶囊，平仓/删除按钮移到右下角与价格同行，头部少一行。③板块轮动卡片统一白底/深底，状态只由徽章表达（删 `.sect-up` 等整片染色）。④月度季节性分上下半年两张表，手机不再横滑；回撤表次数左对齐，手机端胜率只写数字（表下有说明）。⑤抽屉 ATR 去掉浮点尾数；按钮去 emoji。 |
| v963 | **持仓卡片撤回 v962 的改动 + 板块卡片加回淡色**（用户）。持仓卡片恢复老版本：状态为 88px 宽块、平仓/删除在其下方，**别再收窄**。板块卡片按状态（`--st` 通道变量）往卡片底色里混 6% 状态色 + 同色淡边框，比 v961 的整片染色轻。 |
| v964 | 深色模式「近止损」徽章的字与圆点调亮（新 token `--ns-text`，底色与边框仍用 `--ns-c`），浅色不变。 |
| v965 | **平仓提示与撤回 + 平板布局 + 空状态**（用户：继续更新交互细节）。①手动平仓/减仓后弹提示「AAPL 已平仓 · +$967」，整笔平掉且此前没减过仓的带「撤回」（7 秒，`closedToast`；减过仓的不给，因为通用撤回会连之前的减仓一起还原）；模拟仓挂平仓单也有提示。`toast(msg, kind, {label, fn})` 可带一个动作。②平板 769–960px：顶栏此前溢出，同步/设置/开仓按钮在屏幕外点不到，现搜索框与 THESIS 标在此宽度隐藏；模拟仓筛选按钮不再逐字竖排。③空状态：列表写明「还没有持仓 + 开仓按钮」或「没有符合筛选条件的…」（`emptyListHTML`）；0 不带正号、不着色（`fmt.sign(0)` 返回空串，`signed/pct` 同）；没有持仓时行情条隐藏；总资产走平时曲线刻度不再跑到图外盖住别的卡片。④手机端表格 colspan 多算一列、右侧留 8px 空边；期权指标标签中英文分两行。 |

---

## 常见操作模式

**添加功能后必须调用：**
- `renderTable()` + `renderOverview()` — 真实仓
- `renderSimTable()` + `renderSimOverview()` — 模拟仓
- `saveToStorage()` — 持久化

**修改持仓价格后：**
`recomputeHolding(h, notional)` → `saveToStorage()` → render

**新增 localStorage 键：**
同步更新 `saveLocalOnly()` + `loadFromStorage()` + `applyCloudData()` + `_buildSyncPayload()`（4处）

**改任何同步相关的东西之前**，五个套件都要跑（都是真实 UI / 真实 `api/` 文件 + 内存 Redis）：
- `devices.mjs`（15 个场景：时钟偏快、纯拉取、并发编辑、删除终态、全新设备、sendBeacon
  兜底、三台设备、旧 JS 客户端、云端历史）
- `stagger.mjs`（**「不同时间打开」专项**：三台轮流各记一笔、开着不动的页面之后才编辑、
  模拟仓/模型选股/周期清单各自的未推送记录、撤回平仓 vs 合并、已成交挂单不许被并回来）
- `offline.mjs`（本地有未推送改动时的拉取合并）
- `race.mjs`（服务端那把短锁：真交错时序、重试、锁被占着、上游不支持 `SET NX` 时的退化）
- `worker.mjs`（直接驱动真实 `api/order-check.js`，注入读写之间的竞态）

**判定依据是 `rev` 不是时间戳**，别再往判定里加时钟比较。**`trendo_v4_dirty` 只能在 fetch
推送拿到 200 时清除**——`sendBeacon` 读不到响应，乐观清除会让「离线记的那一笔」在下次打开
时被整块覆盖掉。**测试一律 import `project/api/` 下的真文件**，不要复制一份出来测（拷贝会
过期，而过期的拷贝会让新代码一行都没被执行、测试照样全绿）。

**新增一个会被云同步整块替换的数组：**
除上面四处外，**还必须把它加进 `syncOnStartup()` 的 `localTotal`**。那里有一条
`localTotal === 0 → 无视时间戳直接拉云端` 的兜底分支，用来给全新设备做首次引导；
漏数一个集合，就等于让「只有这类数据」的用户每次切回前台都被云端旧快照覆盖。
（期权记录就踩过这个坑：编辑完切一次后台回来就回滚了。）

**抽屉里跟价格有关的东西：**
`fetchPrices()` 不会整块重建抽屉（那会冲掉正在编辑的输入框、BX 页签、滚动位置），
只调 `syncDrawerLive()` 就地更新现价/涨幅/盈亏/R/level bar/盈利保护块。
**新增随价格变化的抽屉内容时，记得在 `syncDrawerLive()` 里补一处**，否则它会停在
抽屉打开那一刻——盈利保护的「已跌破」提示就是这么卡住过的。
**由 `h.cost` 等字段派生、又显示在抽屉里的东西，还要在 `wireDrawerEdits` 的 blur 里补一处**：
那个处理器是逐字段就地更新、不整块重建抽屉，漏了就会显示上一个成本算出来的值。
盈利保护块与 CC 调整后成本都踩过这个坑。

**云同步的时序：**
`saveToStorage()` → `saveLocalOnly()`（顺带 bump `trendo_v4_savedAt`）+ 2 秒去抖的 `syncPush()`；
切后台（`visibilitychange` hidden）与页面关闭（`pagehide`）都会调 `_syncFlush()` 用 sendBeacon
立刻推送——手机 PWA 切到别的 app 只触发前者，只靠 `pagehide` 兜不住。

**手机端弹窗里的输入框：**
iOS Safari 聚焦 `font-size < 16px` 的输入框会**自动放大整页**，放大之后页面比屏幕宽、要手动
捏回去——表现就是「弹窗撑出了屏幕」，日期那一格最明显（点它必然聚焦）。`@media (max-width:768px)`
里已经把 `.modal input/select/textarea/.form-input` 统一提到 16px，**新增弹窗输入框时别再往下调**；
另一条路（viewport 加 `maximum-scale`）会连带禁掉用户自己的双指缩放，不要用。
日期输入还有第二层、而且更顽固：**iOS Safari 的日期输入自己算宽度**（宽度来自内部 shadow DOM
的内容），`appearance` 还是 auto 时 `width:100%` 压根压不住它，于是那一格被从里面撑到容器之外。
唯一可靠的修法是 `input[type="date"].form-input { -webkit-appearance:none; appearance:none;
display:block; width:100%; max-width:100%; min-width:0 }` 再加上
`::-webkit-date-and-time-value { width:100%; min-width:0 }` 与
`::-webkit-datetime-edit{padding:0;min-width:0}`（已在全局，不在 `.modal` 作用域内）。
**Chromium 实测这组规则不改变任何渲染**（宽高与日历图标都一样），所以别因为「本地看不出区别」
就删掉它——它是给 iOS 用的。装它的 `.form-row` 是 flex 项、默认 `min-width:auto`，同样要放开；
「行权价+到期日」「数量+权利金」这类两列行在 ≤480px 改为纵向堆叠；手机端 `.modal` 另有一条
`overflow-x:hidden` 作为**兜底**（不是修法：表单没有任何内容需要横向滚动）。
`appearance:none` 之后还有第二个后果：**空值的日期框会比有值的矮**——高度来自内部 shadow DOM
的内容，而空框里那层在 iOS 上是空的（没值、原生占位也被 `appearance:none` 去掉了），内容盒塌成 0。
「到期日」默认空、「开仓日期」默认今天，两格并排一眼就看得出来。修法是给它一条**高度地板**：
`.form-row > input[type="date"].form-input { min-height: calc(1.375em + 22px) }`，并给
`::-webkit-date-and-time-value` 与 `::-webkit-datetime-edit` 各加 `min-height:1.375em`。
1.375em 是日期控件在 normal 行高下内容盒的实测高度（16px 字号 → 22px），22px = `.form-row input`
的上下内边距 10px×2 + 边框 1px×2，所以手机 16px 与桌面 14px 各自算出自己的高度，**有值时它恰好
等于自然高度、什么都不改**，只在空值塌下去时接住。两条刻意的边界：①**不设 `line-height`**——那会
把有值那格一起改矮；②地板**只给 `.form-row` 的直接子元素**，分享卡分批录入（`.poster-leg`）用的是
`.form-input` 自己的 7px 内边距，套上这个值会把那一排拔高 6px。Chromium 下空框本来就不塌，这组
规则同样是「本地看不出区别」的那一类，别删。
**量 flex 方向别用 `getComputedStyle(el).flexDirection`**：它对非 flex 元素也返回 `"row"`（初始值），
拿它断言「是不是两列并排」是假断言；要么量实际盒宽，要么先看 `display`。

**给用户反馈（不要再用 alert）：**
`toast(msg, "error"|"warn"|"ok"|"info")` 非阻塞提示；表单校验用
`formErr(msg, "#那个输入框")`——它会替换掉屏幕上已有的校验提示、把该字段标红并聚焦。
**表单如果带 `required`，原生校验会跑在 submit 之前把 JS 校验整个挡掉**，需要自己那套
规则时给 `<form>` 加 `novalidate`（`new-position-form`/`add-to-form`/`cc-form` 已加）。

**页面的左右边距只由页面容器一处给：**
`#options-view` / `#sim-view` / `#analytics-view` 等每个视图容器自己带左右 padding（手机 12px /
桌面 32px），里面的模块一律铺满、**不要再加自己的左右内边距**——加了就等于叠两层，那一块会比同页
其他模块各往里缩，同一页上出现两条对齐线（期权页顶部那排现价 pill 与按钮就这么缩了 14px）。
判断方法：`getBoundingClientRect()` 量各模块的 `left`/`right`，应当逐个等于
`容器 left + paddingLeft` 与 `容器 right − paddingRight`。卡片内部的 padding 不受这条约束。

**修改 HTML 筛选器：**
同步更新 desk.js 里的 filter 逻辑和 counter setCount 调用

**修改 MKT_REGIMES：**
- 数组顺序 = 优先级顺序（panic 最高，steady 兜底）
- 显示顺序由 `mkPlaybookHTML` 里的 `displayOrder` 数组单独控制

**包含 Unicode 表情的字符串替换：**
Edit 工具对 emoji 字符串匹配可能失败，用 Python 脚本替代：
```python
import sys
with open('project/desk.js', encoding='utf-8') as f: c = f.read()
c = c.replace('旧字符串', '新字符串')
with open('project/desk.js', 'w', encoding='utf-8') as f: f.write(c)
print("Done")
```
