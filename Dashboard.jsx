import { useState, useCallback, useRef, useEffect } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, ReferenceLine, AreaChart, Area, BarChart, Bar, Cell,
} from "recharts";

// ─────────────────────────────────────────────
// CSV Parser
// ─────────────────────────────────────────────
function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const headers = lines[0].split(sep).map(h => h.trim().replace(/^"|"$/g, ""));
  const rows = lines.slice(1).map(line => {
    const vals = line.split(sep).map(v => v.trim().replace(/^"|"$/g, ""));
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ""; });
    return obj;
  });
  return { headers, rows };
}

// ─────────────────────────────────────────────
// Core computation
// ─────────────────────────────────────────────
function computePortfolio(rows, strategies, weights, dateCol) {
  const rawWeights = weights.map(w => parseFloat(w) || 0);
  if (strategies.length === 0) return [];
  let cumPnl = 0;
  const cumulatives = Object.fromEntries(strategies.map(s => [s, 0]));
  return rows.map((row, idx) => {
    const dateVal = dateCol ? row[dateCol] : null;
    let portfolioDailyReturn = 0;
    const strategyReturns = {};
    strategies.forEach((s, i) => {
      const w = rawWeights[i];
      const r = parseFloat(row[s]) || 0;
      strategyReturns[s] = r;
      portfolioDailyReturn += r * w;
    });
    cumPnl += portfolioDailyReturn;
    strategies.forEach(s => { cumulatives[s] += strategyReturns[s]; });
    const entry = {
      date: dateVal || idx + 1,
      portfolio: parseFloat(cumPnl.toFixed(6)),
      dailyReturn: parseFloat(portfolioDailyReturn.toFixed(6)),
    };
    strategies.forEach(s => { entry["cum_" + s] = parseFloat(cumulatives[s].toFixed(6)); });
    return entry;
  });
}

function computeStats(data) {
  if (!data || data.length === 0) return null;
  const dailyReturns = data.map(d => d.dailyReturn);
  const n = dailyReturns.length;
  const mean = dailyReturns.reduce((s, v) => s + v, 0) / n;
  const variance = dailyReturns.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(n - 1, 1);
  const std = Math.sqrt(variance);
  const annualReturn = mean * 252;
  const annualVol = std * Math.sqrt(252);
  const sharpe = annualVol === 0 ? 0 : annualReturn / annualVol;
  const downside = dailyReturns.filter(r => r < 0);
  const downsideVar = downside.reduce((s, v) => s + v * v, 0) / Math.max(downside.length - 1, 1);
  const downsideStd = Math.sqrt(downsideVar);
  const sortino = downsideStd === 0 ? 0 : (annualReturn / (downsideStd * Math.sqrt(252)));
  let peak = 0, maxDD = 0, cumForDD = 0;
  const ddSeries = [];
  let ddEvents = [], inDD = false, ddStart = 0, ddMin = 0, ddLen = 0;
  for (let i = 0; i < n; i++) {
    cumForDD += dailyReturns[i];
    if (cumForDD > peak) peak = cumForDD;
    const dd = cumForDD - peak;
    ddSeries.push(dd);
    if (dd < maxDD) maxDD = dd;
    if (dd < 0) {
      if (!inDD) { inDD = true; ddStart = i; ddMin = dd; ddLen = 1; }
      else { ddLen++; if (dd < ddMin) ddMin = dd; }
    } else {
      if (inDD) { ddEvents.push({ depth: ddMin, duration: ddLen, recovery: i - ddStart }); inDD = false; }
    }
  }
  if (inDD) ddEvents.push({ depth: ddMin, duration: ddLen, recovery: null });
  const avgDD = ddEvents.length > 0 ? ddEvents.reduce((s, e) => s + Math.abs(e.depth), 0) / ddEvents.length : 0;
  const validRecovery = ddEvents.filter(e => e.recovery !== null);
  const avgRecovery = validRecovery.length > 0 ? validRecovery.reduce((s, e) => s + e.recovery, 0) / validRecovery.length : 0;
  const calmar = maxDD !== 0 ? annualReturn / Math.abs(maxDD) : 0;
  let monthlyReturns = null;
  if (data[0] && data[0].date && typeof data[0].date === "string") {
    const byMonth = {};
    data.forEach(d => {
      const p = new Date(d.date);
      if (!isNaN(p)) {
        const key = p.getFullYear() + "-" + String(p.getMonth() + 1).padStart(2, "0");
        byMonth[key] = (byMonth[key] || 0) + d.dailyReturn;
      }
    });
    monthlyReturns = Object.values(byMonth);
  }
  const sorted = [...dailyReturns].sort((a, b) => a - b);
  const var95 = sorted[Math.floor(0.05 * n)] || 0;
  const tailRet = sorted.filter(r => r <= var95);
  const cvar95 = tailRet.length > 0 ? tailRet.reduce((s, v) => s + v, 0) / tailRet.length : 0;
  const positive = dailyReturns.filter(r => r > 0).length;
  const negative = dailyReturns.filter(r => r < 0).length;
  const sumPos = dailyReturns.filter(r => r > 0).reduce((s, v) => s + v, 0);
  const sumNeg = dailyReturns.filter(r => r < 0).reduce((s, v) => s + v, 0);
  const totalReturn = data[data.length - 1] ? data[data.length - 1].portfolio : 0;
  const bestDay = Math.max(...dailyReturns);
  const worstDay = Math.min(...dailyReturns);
  const bestDayIdx = dailyReturns.indexOf(bestDay);
  const worstDayIdx = dailyReturns.indexOf(worstDay);
  const p95best = sorted[Math.floor(0.95 * n)] || 0;
  const p5worst = sorted[Math.floor(0.05 * n)] || 0;
  return {
    totalReturn: (totalReturn * 100).toFixed(2),
    annualReturn: (annualReturn * 100).toFixed(2),
    annualVol: (annualVol * 100).toFixed(2),
    sharpe: sharpe.toFixed(2),
    sortino: sortino.toFixed(2),
    maxDD: (maxDD * 100).toFixed(2),
    calmar: calmar.toFixed(2),
    avgDD: (-avgDD * 100).toFixed(2),
    avgRecovery: avgRecovery.toFixed(1),
    returnOverAvgDD: (avgDD !== 0 ? annualReturn / avgDD : 0).toFixed(2),
    bestDay: (bestDay * 100).toFixed(2),
    worstDay: (worstDay * 100).toFixed(2),
    bestDayDate: data[bestDayIdx] ? data[bestDayIdx].date : "-",
    worstDayDate: data[worstDayIdx] ? data[worstDayIdx].date : "-",
    sumPos: (sumPos * 100).toFixed(2),
    sumNeg: (sumNeg * 100).toFixed(2),
    positiveDays: positive,
    negativeDays: negative,
    p95best: (p95best * 100).toFixed(2),
    p5worst: (p5worst * 100).toFixed(2),
    var95: (var95 * 100).toFixed(2),
    cvar95: (cvar95 * 100).toFixed(2),
    returnOverCvar: (cvar95 !== 0 ? annualReturn / Math.abs(cvar95) : 0).toFixed(2),
    hitRate: ((positive / n) * 100).toFixed(1),
    days: n,
    bestMonth: monthlyReturns ? (Math.max(...monthlyReturns) * 100).toFixed(2) : null,
    worstMonth: monthlyReturns ? (Math.min(...monthlyReturns) * 100).toFixed(2) : null,
    positiveMonths: monthlyReturns ? monthlyReturns.filter(r => r > 0).length : null,
    negativeMonths: monthlyReturns ? monthlyReturns.filter(r => r < 0).length : null,
    ddSeries,
  };
}

function computeMonthlyMatrix(data) {
  if (!data || data.length === 0) return null;
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const byYearMonth = {};
  data.forEach(d => {
    const p = new Date(d.date);
    if (isNaN(p)) return;
    const y = p.getFullYear(), m = p.getMonth();
    if (!byYearMonth[y]) byYearMonth[y] = {};
    byYearMonth[y][m] = (byYearMonth[y][m] || 0) + d.dailyReturn;
  });
  const years = Object.keys(byYearMonth).map(Number).sort();
  if (years.length === 0) return null;
  const allVals = [];
  years.forEach(y => Object.values(byYearMonth[y]).forEach(v => allVals.push(v * 100)));
  const absMax = Math.max(...allVals.map(Math.abs)) || 1;
  const rows = MONTHS.map((mon, mi) => {
    const values = years.map(y => {
      const v = byYearMonth[y] && byYearMonth[y][mi] !== undefined ? byYearMonth[y][mi] : null;
      return v !== null ? parseFloat((v * 100).toFixed(2)) : null;
    });
    const valid = values.filter(v => v !== null);
    const overall = valid.length > 0 ? parseFloat((valid.reduce((s, v) => s + v, 0) / valid.length).toFixed(2)) : null;
    return { month: mon, values, overall };
  });
  return { years, rows, absMax };
}

function computeYearlyStats(data) {
  if (!data || data.length === 0) return null;
  const byYear = {};
  data.forEach(d => {
    const p = new Date(d.date);
    if (isNaN(p)) return;
    const y = p.getFullYear();
    if (!byYear[y]) byYear[y] = [];
    byYear[y].push(d.dailyReturn);
  });
  const years = Object.keys(byYear).map(Number).sort();
  if (years.length === 0) return null;
  const yearStats = years.map(y => {
    const ret = byYear[y];
    const n = ret.length;
    const mean = ret.reduce((s, v) => s + v, 0) / n;
    const variance = ret.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(n - 1, 1);
    const std = Math.sqrt(variance);
    const ann = mean * 252;
    const vol = std * Math.sqrt(252);
    const sharpe = vol === 0 ? 0 : ann / vol;
    let peak = 0, maxDD = 0, c = 0;
    for (const r of ret) { c += r; if (c > peak) peak = c; const dd = c - peak; if (dd < maxDD) maxDD = dd; }
    const total = ret.reduce((s, v) => s + v, 0);
    const pos = ret.filter(r => r > 0).length;
    const sorted = [...ret].sort((a, b) => a - b);
    const var95 = sorted[Math.floor(0.05 * n)] || 0;
    const tail = sorted.filter(r => r <= var95);
    const cvar = tail.length > 0 ? tail.reduce((s, v) => s + v, 0) / tail.length : 0;
    const calmar = maxDD !== 0 ? ann / Math.abs(maxDD) : 0;
    return {
      year: y,
      annualReturn: parseFloat((ann * 100).toFixed(2)),
      totalReturn: parseFloat((total * 100).toFixed(2)),
      vol: parseFloat((vol * 100).toFixed(2)),
      sharpe: parseFloat(sharpe.toFixed(2)),
      maxDD: parseFloat((maxDD * 100).toFixed(2)),
      calmar: parseFloat(calmar.toFixed(2)),
      hitRate: parseFloat(((pos / n) * 100).toFixed(1)),
      days: n,
    };
  });
  return { years, yearStats };
}

// ─────────────────────────────────────────────
// Heatmap color
// ─────────────────────────────────────────────
function heatBg(value, absMax, invert) {
  if (value === null || value === undefined || absMax === 0) return "";
  const intensity = Math.min(Math.abs(value) / absMax, 1) * 0.5 + 0.1;
  const isGood = invert ? value < 0 : value >= 0;
  return isGood
    ? "rgba(102,166,154," + intensity.toFixed(3) + ")"
    : "rgba(205,112,112," + intensity.toFixed(3) + ")";
}

// ─────────────────────────────────────────────
// Shared styles
// ─────────────────────────────────────────────
const TH = { padding: "7px 10px", fontSize: 12, background: "#f0f4ff", border: "1px solid #ddd", whiteSpace: "nowrap", textAlign: "left" };
const ROW_TH = { padding: "6px 10px", fontSize: 12, background: "#f9fbff", border: "1px solid #ddd", textAlign: "left", fontWeight: 600, color: "#333", whiteSpace: "nowrap" };
const TD_BASE = { padding: "5px 8px", fontSize: 12, border: "1px solid #e8e8e8", textAlign: "center", fontWeight: 600, color: "#111" };

const STRATEGY_COLORS = [
  "#1f77b4","#ff7f0e","#2ca02c","#d62728","#9467bd",
  "#8c564b","#e377c2","#7f7f7f","#bcbd22","#17becf",
];

// ─────────────────────────────────────────────
// Small atoms
// ─────────────────────────────────────────────
function SectionTitle({ children }) {
  return (
    <h3 style={{ margin: "22px 0 10px", fontSize: 15, fontWeight: 700, color: "#1a1a2e", borderBottom: "2px solid #007acc", paddingBottom: 5 }}>
      {children}
    </h3>
  );
}

function StatTableRow({ label, value, color }) {
  return (
    <tr>
      <td style={{ padding: "6px 10px", fontSize: 12, color: "#444", borderBottom: "1px solid #f0f0f0", width: "58%" }}>{label}</td>
      <td style={{ padding: "6px 10px", fontSize: 12, fontWeight: 600, color: color || "#222", textAlign: "right", borderBottom: "1px solid #f0f0f0" }}>{value}</td>
    </tr>
  );
}

function WeightSlider({ name, weight, color, onChange }) {
  const sliderMax = Math.max(weight * 2, 10);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderBottom: "1px solid #eee" }}>
      <div style={{ width: 9, height: 9, borderRadius: "50%", background: color, flexShrink: 0 }} />
      <div style={{ flex: 1, fontSize: 11, color: "#333", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={name}>{name}</div>
      <input type="range" min={0} max={sliderMax} step={0.01}
        value={weight}
        onChange={e => onChange(parseFloat(e.target.value) || 0)}
        style={{ width: 80, accentColor: color, cursor: "pointer" }} />
      <input type="number" min={0} step={0.01} value={weight}
        onChange={e => onChange(Math.max(0, parseFloat(e.target.value) || 0))}
        style={{ width: 52, border: "1px solid #ccc", borderRadius: 3, fontSize: 11, textAlign: "center", padding: "2px 3px", color: "#333" }} />
    </div>
  );
}

const Tooltip12 = ({ active, payload, label, pct }) => {
  if (!active || !payload || !payload.length) return null;
  return (
    <div style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 5, padding: "7px 11px", fontSize: 11, boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }}>
      <div style={{ color: "#888", marginBottom: 3, fontWeight: 600 }}>{label}</div>
      {payload.map(p => (
        <div key={p.dataKey} style={{ color: p.color || "#333", marginBottom: 1 }}>
          {p.name}: <strong>{pct ? (p.value * 100).toFixed(3) + "%" : p.value}</strong>
        </div>
      ))}
    </div>
  );
};

// ─────────────────────────────────────────────
// TAB: Overview
// ─────────────────────────────────────────────
function OverviewTab({ data, strategies, visibleStrategies }) {
  const ddData = (() => {
    let peak = 0, cum = 0;
    return data.map(d => {
      cum += d.dailyReturn;
      if (cum > peak) peak = cum;
      return { ...d, drawdown: parseFloat((cum - peak).toFixed(6)) };
    });
  })();

  return (
    <div>
      <SectionTitle>Cumulative PnL</SectionTitle>
      <ResponsiveContainer width="100%" height={380}>
        <LineChart data={data} margin={{ top: 8, right: 20, left: 10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#999" }} tickLine={false} interval="preserveStartEnd" />
          <YAxis tickFormatter={v => (v * 100).toFixed(1) + "%"} tick={{ fontSize: 10, fill: "#999" }} tickLine={false} axisLine={false} />
          <Tooltip content={<Tooltip12 pct />} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <ReferenceLine y={0} stroke="#ccc" strokeDasharray="3 3" />
          <Line dataKey="portfolio" name="Portfolio" stroke="#1a1a2e" strokeWidth={2.5} dot={false} />
          {strategies.filter(s => visibleStrategies[s]).map((s, i) => (
            <Line key={s} dataKey={"cum_" + s} name={s}
              stroke={STRATEGY_COLORS[i % STRATEGY_COLORS.length]}
              strokeWidth={1.5} dot={false} strokeDasharray="5 3" opacity={0.8} />
          ))}
        </LineChart>
      </ResponsiveContainer>

      <SectionTitle>Drawdown</SectionTitle>
      <ResponsiveContainer width="100%" height={200}>
        <AreaChart data={ddData} margin={{ top: 4, right: 20, left: 10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#999" }} tickLine={false} interval="preserveStartEnd" />
          <YAxis tickFormatter={v => (v * 100).toFixed(1) + "%"} tick={{ fontSize: 10, fill: "#999" }} tickLine={false} axisLine={false} />
          <Tooltip content={<Tooltip12 pct />} />
          <ReferenceLine y={0} stroke="#ccc" />
          <Area dataKey="drawdown" name="Drawdown" stroke="#a23c3c" fill="rgba(162,60,60,0.1)" strokeWidth={1.5} dot={false} />
        </AreaChart>
      </ResponsiveContainer>

      <SectionTitle>Daily Returns</SectionTitle>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 4, right: 20, left: 10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#999" }} tickLine={false} interval="preserveStartEnd" />
          <YAxis tickFormatter={v => (v * 100).toFixed(2) + "%"} tick={{ fontSize: 10, fill: "#999" }} tickLine={false} axisLine={false} />
          <Tooltip content={<Tooltip12 pct />} />
          <ReferenceLine y={0} stroke="#ccc" />
          <Bar dataKey="dailyReturn" name="Daily Return" radius={[1, 1, 0, 0]}>
            {data.map((entry, i) => (
              <Cell key={i} fill={entry.dailyReturn >= 0 ? "#0c6c5d" : "#a23c3c"} opacity={0.8} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─────────────────────────────────────────────
// TAB: Analysis
// ─────────────────────────────────────────────
function AnalysisTab({ stats, strategies, weights, data }) {
  if (!stats) return <div style={{ color: "#888", padding: 20 }}>No data</div>;
  const pos = v => parseFloat(v) >= 0 ? "#0c6c5d" : "#a23c3c";
  const neg = v => parseFloat(v) <= 0 ? "#a23c3c" : "#0c6c5d";

  const summaryRows = [
    ["Annual Return (%)", stats.annualReturn + "%", pos(stats.annualReturn)],
    ["Annualised Volatility (%)", stats.annualVol + "%", "#555"],
    ["Sharpe Ratio", stats.sharpe, pos(stats.sharpe)],
    ["Sortino Ratio", stats.sortino, pos(stats.sortino)],
    ["Max Drawdown (%)", stats.maxDD + "%", neg(stats.maxDD)],
    ["Calmar Ratio", stats.calmar, pos(stats.calmar)],
    ["Best Month Return (%)", stats.bestMonth !== null ? stats.bestMonth + "%" : "–", "#0c6c5d"],
    ["Worst Month Return (%)", stats.worstMonth !== null ? stats.worstMonth + "%" : "–", "#a23c3c"],
    ["Positive Months", stats.positiveMonths !== null ? stats.positiveMonths : "–", "#0c6c5d"],
    ["Negative Months", stats.negativeMonths !== null ? stats.negativeMonths : "–", "#a23c3c"],
    ["Average Drawdown (%)", stats.avgDD + "%", "#a23c3c"],
    ["Avg Drawdown Recovery (days)", stats.avgRecovery, "#555"],
    ["Return Over Avg Drawdown", stats.returnOverAvgDD, pos(stats.returnOverAvgDD)],
    ["Best Day Return (%)", stats.bestDay + "%", "#0c6c5d"],
    ["Best Day Date", stats.bestDayDate, "#555"],
    ["Worst Day Return (%)", stats.worstDay + "%", "#a23c3c"],
    ["Worst Day Date", stats.worstDayDate, "#555"],
    ["Sum Positive Days (%)", stats.sumPos + "%", "#0c6c5d"],
    ["Sum Negative Days (%)", stats.sumNeg + "%", "#a23c3c"],
    ["Positive Days", stats.positiveDays, "#0c6c5d"],
    ["Negative Days", stats.negativeDays, "#a23c3c"],
    ["Percentile 95 Best Day (%)", stats.p95best + "%", "#0c6c5d"],
    ["Percentile 5 Worst Day (%)", stats.p5worst + "%", "#a23c3c"],
    ["Value at Risk 95 (%)", stats.var95 + "%", "#a23c3c"],
    ["Conditional VaR 95 (%)", stats.cvar95 + "%", "#a23c3c"],
    ["Return Over CVaR", stats.returnOverCvar, pos(stats.returnOverCvar)],
    ["Hit Rate (%)", stats.hitRate + "%", parseFloat(stats.hitRate) >= 50 ? "#0c6c5d" : "#a23c3c"],
    ["Trading Days", stats.days, "#555"],
  ];

  // Distribution histogram
  const returns = data.map(d => d.dailyReturn * 100);
  const rMin = Math.min(...returns), rMax = Math.max(...returns);
  const bins = 40, binSize = (rMax - rMin) / bins || 0.001;
  const histData = Array.from({ length: bins }, (_, i) => ({
    x: parseFloat((rMin + i * binSize).toFixed(3)), count: 0,
  }));
  returns.forEach(r => {
    const idx = Math.min(Math.floor((r - rMin) / binSize), bins - 1);
    histData[idx].count++;
  });

  return (
    <div>
      <SectionTitle>Summary Statistics</SectionTitle>
      <table style={{ borderCollapse: "collapse", width: "100%", border: "1px solid #ddd" }}>
        <thead>
          <tr>
            <th style={{ ...TH, width: "58%" }}>Metric</th>
            <th style={{ ...TH, textAlign: "right" }}>Value</th>
          </tr>
        </thead>
        <tbody>
          {summaryRows.map(([label, value, color]) => (
            <StatTableRow key={label} label={label} value={value} color={color} />
          ))}
        </tbody>
      </table>

      <SectionTitle>Daily Return Distribution</SectionTitle>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={histData} margin={{ top: 4, right: 20, left: 10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="x" tickFormatter={v => v.toFixed(2) + "%"} tick={{ fontSize: 10, fill: "#999" }} tickLine={false} />
          <YAxis tick={{ fontSize: 10, fill: "#999" }} tickLine={false} axisLine={false} />
          <Tooltip formatter={(v) => [v, "Days"]} labelFormatter={l => "Return ≈ " + parseFloat(l).toFixed(3) + "%"}
            contentStyle={{ fontSize: 11, border: "1px solid #ddd", borderRadius: 4 }} />
          <ReferenceLine x={0} stroke="#aaa" strokeDasharray="3 3" />
          <Bar dataKey="count" name="Days" fill="#007acc" opacity={0.75} radius={[2, 2, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>

      <SectionTitle>Weight Allocation</SectionTitle>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        {strategies.map((s, i) => {
          const total = weights.reduce((a, b) => a + (parseFloat(b) || 0), 0) || 1;
          const rawW = parseFloat(weights[i]) || 0;
          const pct = (rawW / total * 100).toFixed(1);
          return (
            <div key={s} style={{
              background: "#f7f9fc", border: "2px solid " + STRATEGY_COLORS[i % STRATEGY_COLORS.length],
              borderRadius: 6, padding: "5px 12px", fontSize: 12
            }}>
              <span style={{ color: STRATEGY_COLORS[i % STRATEGY_COLORS.length], fontWeight: 700 }}>{s}</span>
              <span style={{ color: "#666", marginLeft: 6 }}>w={rawW} ({pct}%)</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// TAB: Annual Analysis
// ─────────────────────────────────────────────
function AnnualTab({ data }) {
  const monthly = computeMonthlyMatrix(data);
  const yearly = computeYearlyStats(data);

  if (!monthly && !yearly) {
    return <div style={{ color: "#888", padding: 20, fontSize: 13 }}>No date column detected. Annual analysis requires a date column in the CSV.</div>;
  }

  const cellStyle = (value, absMax, invert) => ({
    ...TD_BASE,
    backgroundColor: heatBg(value, absMax, invert),
  });

  return (
    <div>
      {monthly && (
        <>
          <SectionTitle>Monthly Returns (%)</SectionTitle>
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 400 }}>
              <thead>
                <tr>
                  <th style={TH}>Month</th>
                  {monthly.years.map(y => <th key={y} style={TH}>{y}</th>)}
                  <th style={{ ...TH, background: "#e8edf5" }}>Overall</th>
                </tr>
              </thead>
              <tbody>
                {monthly.rows.map(row => (
                  <tr key={row.month}>
                    <th style={ROW_TH}>{row.month}</th>
                    {row.values.map((v, i) => (
                      <td key={i} style={v !== null ? cellStyle(v, monthly.absMax, false) : { ...TD_BASE, color: "#bbb", background: "" }}>
                        {v !== null ? v.toFixed(2) + "%" : "–"}
                      </td>
                    ))}
                    <td style={row.overall !== null ? cellStyle(row.overall, monthly.absMax, false) : { ...TD_BASE, color: "#bbb", background: "" }}>
                      {row.overall !== null ? row.overall.toFixed(2) + "%" : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {yearly && (
        <>
          <SectionTitle>Annual Returns</SectionTitle>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={yearly.yearStats} margin={{ top: 4, right: 20, left: 10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="year" tick={{ fontSize: 11, fill: "#999" }} tickLine={false} />
              <YAxis tickFormatter={v => v + "%"} tick={{ fontSize: 10, fill: "#999" }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => [v.toFixed(2) + "%", "Annual Return"]}
                contentStyle={{ fontSize: 11, border: "1px solid #ddd", borderRadius: 4 }} />
              <ReferenceLine y={0} stroke="#ccc" />
              <Bar dataKey="annualReturn" name="Annual Return" radius={[3, 3, 0, 0]}>
                {yearly.yearStats.map((entry, i) => (
                  <Cell key={i} fill={entry.annualReturn >= 0 ? "#0c6c5d" : "#a23c3c"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>

          <SectionTitle>Yearly Summary Metrics</SectionTitle>
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 400 }}>
              <thead>
                <tr>
                  <th style={TH}>Metric</th>
                  {yearly.years.map(y => <th key={y} style={TH}>{y}</th>)}
                </tr>
              </thead>
              <tbody>
                {[
                  { key: "annualReturn", label: "Annual Return (%)", invert: false, fmt: v => v.toFixed(2) + "%" },
                  { key: "totalReturn", label: "Total Return (%)", invert: false, fmt: v => v.toFixed(2) + "%" },
                  { key: "vol", label: "Volatility (%)", invert: true, fmt: v => v.toFixed(2) + "%" },
                  { key: "sharpe", label: "Sharpe Ratio", invert: false, fmt: v => v.toFixed(2) },
                  { key: "maxDD", label: "Max Drawdown (%)", invert: true, fmt: v => v.toFixed(2) + "%" },
                  { key: "calmar", label: "Calmar Ratio", invert: false, fmt: v => v.toFixed(2) },
                  { key: "hitRate", label: "Hit Rate (%)", invert: false, fmt: v => v.toFixed(1) + "%" },
                  { key: "days", label: "Trading Days", invert: false, fmt: v => v },
                ].map(({ key, label, invert, fmt }) => {
                  const allVals = yearly.yearStats.map(ys => ys[key]).filter(v => typeof v === "number");
                  const absMax = allVals.length > 0 ? Math.max(...allVals.map(Math.abs)) : 1;
                  return (
                    <tr key={key}>
                      <th style={ROW_TH}>{label}</th>
                      {yearly.yearStats.map((ys, i) => {
                        const v = ys[key];
                        return (
                          <td key={i} style={typeof v === "number" ? cellStyle(v, absMax, invert) : TD_BASE}>
                            {typeof v === "number" ? fmt(v) : "–"}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// TAB: Rolling
// ─────────────────────────────────────────────
function RollingTab({ data }) {
  if (!data || data.length === 0) return <div style={{ color: "#888", padding: 20 }}>No data</div>;

  const WINDOWS = [{ months: 3, days: 63 }, { months: 6, days: 126 }];
  const METRICS = [
    { key: "return", label: "Rolling Return (%)",
      fn: (slice) => slice.reduce((s, r) => s + r, 0) * 100,
      fmt: v => v.toFixed(2) + "%" },
    { key: "sharpe", label: "Rolling Sharpe",
      fn: (slice) => {
        const n = slice.length, mean = slice.reduce((s, v) => s + v, 0) / n;
        const std = Math.sqrt(slice.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(n - 1, 1));
        return std === 0 ? 0 : (mean * 252) / (std * Math.sqrt(252));
      },
      fmt: v => v.toFixed(3) },
    { key: "vol", label: "Rolling Volatility (%)",
      fn: (slice) => {
        const n = slice.length, mean = slice.reduce((s, v) => s + v, 0) / n;
        const std = Math.sqrt(slice.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(n - 1, 1));
        return std * Math.sqrt(252) * 100;
      },
      fmt: v => v.toFixed(2) + "%" },
    { key: "maxDD", label: "Rolling Max Drawdown (%)",
      fn: (slice) => {
        let peak = 0, maxDD = 0, c = 0;
        for (const r of slice) { c += r; if (c > peak) peak = c; const dd = c - peak; if (dd < maxDD) maxDD = dd; }
        return maxDD * 100;
      },
      fmt: v => v.toFixed(2) + "%" },
  ];

  return (
    <div>
      {WINDOWS.map(w => {
        if (w.days > data.length) return (
          <div key={w.months} style={{ color: "#aaa", fontSize: 13, margin: "16px 0" }}>
            Not enough data for {w.months}-month rolling window (need {w.days} days, have {data.length})
          </div>
        );
        return (
          <div key={w.months}>
            <SectionTitle>{w.months}-Month Rolling Metrics</SectionTitle>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              {METRICS.map(metric => {
                const rollingData = [];
                for (let i = w.days - 1; i < data.length; i++) {
                  const slice = data.slice(i - w.days + 1, i + 1).map(d => d.dailyReturn);
                  rollingData.push({ date: data[i].date, value: parseFloat(metric.fn(slice).toFixed(4)) });
                }
                const vals = rollingData.map(d => d.value);
                const lineColor = metric.key === "maxDD" ? "#a23c3c" : metric.key === "vol" ? "#e07000" : "#007acc";
                return (
                  <div key={metric.key} style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 8, padding: "12px 14px", boxShadow: "0 1px 3px rgba(0,0,0,0.07)" }}>
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: "#1a1a2e" }}>{metric.label} ({w.months}M)</div>
                    <ResponsiveContainer width="100%" height={200}>
                      <LineChart data={rollingData} margin={{ top: 4, right: 10, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 9, fill: "#bbb" }} tickLine={false} interval="preserveStartEnd" />
                        <YAxis tick={{ fontSize: 9, fill: "#bbb" }} tickLine={false} axisLine={false}
                          tickFormatter={v => metric.fmt(v)} />
                        <Tooltip formatter={(v) => [metric.fmt(v), metric.label]}
                          contentStyle={{ fontSize: 11, border: "1px solid #ddd", borderRadius: 4 }}
                          labelStyle={{ color: "#888", fontSize: 10 }} />
                        <ReferenceLine y={0} stroke="#ddd" />
                        <Line dataKey="value" stroke={lineColor} strokeWidth={1.5} dot={false} name={metric.label} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────
// TAB: Data
// ─────────────────────────────────────────────
function DataTab({ csvData, dateCol, strategies }) {
  const [page, setPage] = useState(0);
  const pageSize = 25;
  if (!csvData) return null;
  const total = csvData.rows.length;
  const pageRows = csvData.rows.slice(page * pageSize, (page + 1) * pageSize);
  const cols = csvData.headers;
  const totalPages = Math.ceil(total / pageSize);

  return (
    <div>
      <SectionTitle>Raw Data</SectionTitle>
      <div style={{ fontSize: 12, color: "#888", marginBottom: 8 }}>
        {total} rows · {cols.length} columns
        {dateCol && <span style={{ marginLeft: 10, color: "#2ca02c" }}>📅 {dateCol}</span>}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12 }}>
          <thead>
            <tr>
              {cols.map(c => (
                <th key={c} style={{
                  ...TH,
                  color: strategies.includes(c) ? "#1f77b4" : c === dateCol ? "#2ca02c" : "#333"
                }}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, ri) => (
              <tr key={ri} style={{ background: ri % 2 === 0 ? "#fff" : "#fafafa" }}>
                {cols.map(c => {
                  const v = row[c];
                  const num = parseFloat(v);
                  const isRet = !isNaN(num) && strategies.includes(c);
                  return (
                    <td key={c} style={{
                      padding: "5px 10px", border: "1px solid #eee",
                      color: isRet ? (num >= 0 ? "#0c6c5d" : "#a23c3c") : "#333",
                      fontWeight: isRet ? 600 : 400, whiteSpace: "nowrap"
                    }}>
                      {isRet ? (num * 100).toFixed(4) + "%" : v}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center" }}>
        <button onClick={() => setPage(0)} disabled={page === 0}
          style={{ padding: "4px 10px", fontSize: 12, cursor: page === 0 ? "default" : "pointer", border: "1px solid #ddd", borderRadius: 4, background: page === 0 ? "#f5f5f5" : "#fff", color: page === 0 ? "#bbb" : "#333" }}>
          «
        </button>
        <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
          style={{ padding: "4px 10px", fontSize: 12, cursor: page === 0 ? "default" : "pointer", border: "1px solid #ddd", borderRadius: 4, background: page === 0 ? "#f5f5f5" : "#fff", color: page === 0 ? "#bbb" : "#333" }}>
          ‹ Prev
        </button>
        <span style={{ fontSize: 12, color: "#666" }}>Page {page + 1} of {totalPages}</span>
        <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}
          style={{ padding: "4px 10px", fontSize: 12, cursor: page >= totalPages - 1 ? "default" : "pointer", border: "1px solid #ddd", borderRadius: 4, background: page >= totalPages - 1 ? "#f5f5f5" : "#fff", color: page >= totalPages - 1 ? "#bbb" : "#333" }}>
          Next ›
        </button>
        <button onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1}
          style={{ padding: "4px 10px", fontSize: 12, cursor: page >= totalPages - 1 ? "default" : "pointer", border: "1px solid #ddd", borderRadius: 4, background: page >= totalPages - 1 ? "#f5f5f5" : "#fff", color: page >= totalPages - 1 ? "#bbb" : "#333" }}>
          »
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// MAIN APP
// ─────────────────────────────────────────────
export default function App() {
  const [csvData, setCsvData] = useState(null);
  const [dateCol, setDateCol] = useState(null);
  const [strategies, setStrategies] = useState([]);
  const [weights, setWeights] = useState([]);
  const [chartData, setChartData] = useState([]);
  const [stats, setStats] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [dragging, setDragging] = useState(false);
  const [visibleStrategies, setVisibleStrategies] = useState({});
  const fileRef = useRef();

  const handleFile = useCallback((file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const parsed = parseCSV(e.target.result);
      if (!parsed) return;
      const dateCandidates = ["date","Date","DATE","timestamp","Timestamp","day","Day","datetime","DateTime"];
      const foundDate = parsed.headers.find(h => dateCandidates.includes(h)) || null;
      const strats = parsed.headers.filter(h => h !== foundDate);
      setCsvData(parsed);
      setDateCol(foundDate);
      setStrategies(strats);
      setWeights(strats.map(() => parseFloat((100 / strats.length).toFixed(4))));
      setVisibleStrategies(Object.fromEntries(strats.map(s => [s, true])));
      setActiveTab("overview");
    };
    reader.readAsText(file);
  }, []);

  useEffect(() => {
    if (!csvData || strategies.length === 0) return;
    const data = computePortfolio(csvData.rows, strategies, weights, dateCol);
    setChartData(data);
    setStats(computeStats(data));
  }, [csvData, strategies, weights, dateCol]);

  const setWeight = (i, val) => setWeights(prev => { const n = [...prev]; n[i] = val; return n; });

  const equalizeWeights = () => setWeights(strategies.map(() => parseFloat((100 / strategies.length).toFixed(4))));
  const toggleStrategy = s => setVisibleStrategies(prev => ({ ...prev, [s]: !prev[s] }));
  const reset = () => { setCsvData(null); setStrategies([]); setWeights([]); setChartData([]); setStats(null); };

  const TABS = [
    { id: "overview", label: "Overview" },
    { id: "analysis", label: "Analysis" },
    { id: "annual", label: "Annual Analysis" },
    { id: "rolling", label: "Rolling" },
    { id: "data", label: "Data" },
  ];

  // ── Drop zone ──
  if (!csvData) {
    return (
      <div style={{ fontFamily: "Arial, sans-serif", margin: 24 }}>
        <h1 style={{ marginBottom: 4, color: "#1a1a2e", fontSize: 24 }}>Portfolio Blender</h1>
        <p style={{ color: "#888", marginTop: 4, fontSize: 13 }}>Upload a CSV with daily return columns per strategy</p>
        <div
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]); }}
          onClick={() => fileRef.current && fileRef.current.click()}
          style={{
            border: "2px dashed " + (dragging ? "#007acc" : "#ccc"),
            borderRadius: 10, padding: "56px 40px", textAlign: "center",
            cursor: "pointer", background: dragging ? "#f0f8ff" : "#fafafa",
            transition: "all 0.2s", maxWidth: 520,
          }}>
          <div style={{ fontSize: 44, marginBottom: 12 }}>📊</div>
          <div style={{ fontSize: 16, color: "#333", fontWeight: 600, marginBottom: 6 }}>Drop your CSV file here</div>
          <div style={{ fontSize: 12, color: "#999", lineHeight: 1.7 }}>
            Expected format: optional <code style={{ background: "#eee", padding: "1px 5px", borderRadius: 3 }}>date</code> column + one column per strategy<br />
            Values = daily returns (e.g. <code style={{ background: "#eee", padding: "1px 5px", borderRadius: 3 }}>0.0123</code> = 1.23%)
          </div>
          <div style={{ marginTop: 18, display: "inline-block", padding: "8px 20px", background: "#007acc", color: "#fff", borderRadius: 6, fontSize: 13, fontWeight: 600 }}>
            Browse file
          </div>
          <input ref={fileRef} type="file" accept=".csv,.tsv,.txt" style={{ display: "none" }} onChange={e => handleFile(e.target.files[0])} />
        </div>
        <div style={{ marginTop: 16, fontSize: 12, color: "#aaa" }}>
          Example: <code>date,strategy_A,strategy_B</code><br />
          <code>2024-01-02,0.0123,-0.0045</code>
        </div>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "Arial, sans-serif" }}>
      {/* ── Top bar ── */}
      <div style={{ background: "#1a1a2e", color: "#fff", padding: "10px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div>
          <span style={{ fontWeight: 700, fontSize: 17 }}>Portfolio Blender</span>
          <span style={{ marginLeft: 10, fontSize: 11, color: "#888" }}>{csvData.rows.length} rows · {strategies.length} strategies</span>
        </div>
        {stats && (
          <div style={{ display: "flex", gap: 18, marginLeft: 16, flexWrap: "wrap" }}>
            {[
              ["Return", stats.totalReturn + "%", parseFloat(stats.totalReturn) >= 0 ? "#4fd1b8" : "#ff8080"],
              ["Ann. Return", stats.annualReturn + "%", parseFloat(stats.annualReturn) >= 0 ? "#4fd1b8" : "#ff8080"],
              ["Sharpe", stats.sharpe, parseFloat(stats.sharpe) >= 1 ? "#4fd1b8" : "#ffd166"],
              ["Max DD", stats.maxDD + "%", "#ff8080"],
              ["Vol", stats.annualVol + "%", "#ffd166"],
              ["Hit Rate", stats.hitRate + "%", parseFloat(stats.hitRate) >= 50 ? "#4fd1b8" : "#ff8080"],
            ].map(([lbl, val, col]) => (
              <div key={lbl} style={{ textAlign: "center", minWidth: 56 }}>
                <div style={{ fontSize: 9, color: "#777", textTransform: "uppercase", letterSpacing: "0.06em" }}>{lbl}</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: col }}>{val}</div>
              </div>
            ))}
          </div>
        )}
        <button onClick={reset} style={{ marginLeft: "auto", background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.2)", color: "#ccc", borderRadius: 5, padding: "5px 12px", cursor: "pointer", fontSize: 12 }}>
          ✕ Reset
        </button>
      </div>

      {/* ── Body ── */}
      <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", minHeight: "calc(100vh - 48px)" }}>

        {/* ── Sidebar ── */}
        <div style={{ background: "#f7f9fc", borderRight: "1px solid #e0e4ea", padding: "16px 12px", overflowY: "auto" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#999", textTransform: "uppercase", letterSpacing: "0.09em", marginBottom: 10 }}>Strategy Weights</div>

          {/* Weight bar */}
          <div style={{ height: 7, borderRadius: 4, overflow: "hidden", display: "flex", marginBottom: 4 }}>
            {strategies.map((s, i) => {
              const wSum = weights.reduce((a, b) => a + (parseFloat(b) || 0), 0) || 1;
              const w = (parseFloat(weights[i]) || 0) / wSum * 100;
              return <div key={s} style={{ width: w + "%", background: STRATEGY_COLORS[i % STRATEGY_COLORS.length], transition: "width 0.2s" }} />;
            })}
          </div>
          <div style={{ fontSize: 11, color: "#888", textAlign: "right", marginBottom: 10 }}>
            Σ = {weights.reduce((s, w) => s + (parseFloat(w) || 0), 0).toFixed(2)}
          </div>

          {strategies.map((s, i) => (
            <WeightSlider key={s} name={s} weight={weights[i]} color={STRATEGY_COLORS[i % STRATEGY_COLORS.length]} onChange={v => setWeight(i, v)} />
          ))}

          <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
            <button onClick={equalizeWeights} style={{ flex: 1, background: "#e8f4fd", border: "1px solid #a0c8e8", color: "#007acc", borderRadius: 4, padding: "5px 0", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>Equal</button>
            <button onClick={() => setWeights(strategies.map(() => 0))} style={{ flex: 1, background: "#fff0f0", border: "1px solid #e0b0b0", color: "#a23c3c", borderRadius: 4, padding: "5px 0", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>Zero</button>
          </div>

          <div style={{ marginTop: 16, fontSize: 10, fontWeight: 700, color: "#999", textTransform: "uppercase", letterSpacing: "0.09em", marginBottom: 8 }}>Show on Overview</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {strategies.map((s, i) => (
              <button key={s} onClick={() => toggleStrategy(s)} style={{
                fontSize: 11, padding: "3px 7px", borderRadius: 4, cursor: "pointer",
                background: visibleStrategies[s] ? STRATEGY_COLORS[i % STRATEGY_COLORS.length] + "20" : "#f0f0f0",
                border: "1px solid " + (visibleStrategies[s] ? STRATEGY_COLORS[i % STRATEGY_COLORS.length] : "#ddd"),
                color: visibleStrategies[s] ? STRATEGY_COLORS[i % STRATEGY_COLORS.length] : "#aaa",
              }}>{s}</button>
            ))}
          </div>

          {dateCol
            ? <div style={{ marginTop: 14, fontSize: 11, color: "#aaa" }}>📅 date: <span style={{ color: "#2ca02c", fontWeight: 600 }}>{dateCol}</span></div>
            : <div style={{ marginTop: 14, fontSize: 11, color: "#cc8800", background: "#fffbe0", border: "1px solid #e0d060", borderRadius: 4, padding: "5px 8px" }}>⚠ No date column. Annual & rolling tabs disabled.</div>
          }
        </div>

        {/* ── Main content ── */}
        <div style={{ padding: "20px 24px", background: "#fff", overflowY: "auto" }}>
          {/* Tab bar */}
          <div style={{ display: "flex", flexWrap: "wrap", borderBottom: "2px solid #ddd", marginBottom: 20 }}>
            {TABS.map(tab => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
                background: activeTab === tab.id ? "#007acc" : "#e8f4fd",
                border: "none", padding: "11px 22px", cursor: "pointer",
                fontSize: 13, borderRadius: "4px 4px 0 0", marginRight: 3, marginBottom: -2,
                color: activeTab === tab.id ? "#fff" : "#333",
                fontWeight: activeTab === tab.id ? 600 : 400,
                borderBottom: activeTab === tab.id ? "2px solid #007acc" : "none",
              }}>
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === "overview" && <OverviewTab data={chartData} strategies={strategies} visibleStrategies={visibleStrategies} />}
          {activeTab === "analysis" && <AnalysisTab stats={stats} strategies={strategies} weights={weights} data={chartData} />}
          {activeTab === "annual" && <AnnualTab data={chartData} />}
          {activeTab === "rolling" && <RollingTab data={chartData} />}
          {activeTab === "data" && <DataTab csvData={csvData} dateCol={dateCol} strategies={strategies} />}
        </div>
      </div>
    </div>
  );
}
