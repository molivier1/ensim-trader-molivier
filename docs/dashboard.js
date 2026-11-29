"use strict";

const ROOT = "https://raw.githubusercontent.com/exofri/ensim-trade-center/refs/heads/main/";
// Bot commits do not trigger a Pages build. Read tracking files directly from
// the repository on Pages; retain local files for local development.
const TRACKING_ROOT = location.hostname === "molivier1.github.io"
  ? "https://raw.githubusercontent.com/molivier1/ensim-trader-molivier/main/docs/data/"
  : "data/";
const URLS = {
  market: ROOT + "docs/data/market.json",
  holdings: ROOT + "traders/molivier/holdings.json",
  ranking: ROOT + "docs/data/leaderboard.json",
  rankingHistory: TRACKING_ROOT + "ranking_history.json",
  history: TRACKING_ROOT + "portfolio_history.json",
  decisions: TRACKING_ROOT + "decision_log.json",
  config: TRACKING_ROOT + "strategy.json",
};
const BASELINES = [
  { key: "random_trader", label: "Trader aléatoire", color: "#b7752e" },
  { key: "random_buyer", label: "Acheteur aléatoire", color: "#527f6c" },
  { key: "random_seller", label: "Vendeur aléatoire", color: "#8b6ba4" },
];
const $ = id => document.getElementById(id);
const number = value => Number.isFinite(value) ? value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : "—";
function axisNumber(value, step) {
  const digits = step > 0 ? Math.min(6, Math.max(0, 1 - Math.floor(Math.log10(step)))) : 2;
  return value.toLocaleString("fr-FR", { maximumFractionDigits: digits });
}
const percent = value => Number.isFinite(value) ? number(value) + " %" : "—";
const date = (value, short = false) => {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return "—";
  return parsed.toLocaleString("fr-FR", short
    ? { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }
    : { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
function axisDate(value, spanMs) {
  if (spanMs >= 2 * 24 * 60 * 60 * 1000) return date(value, true);
  return new Date(value).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
let state = {};
let selectedProduct = "A";
let decisionPage = 1;
const DECISIONS_PER_PAGE = 15;
const DECISION_PRODUCTS = ["A", "B", "C"];
const PERFORMANCE_SELECTION_KEY = "ensim-performance-participants";
let selectedParticipants = loadPerformanceSelection();
const chartViews = Object.fromEntries(["price-chart", "performance-chart"].map(id => [id, { span: 1, end: 1 }]));

function loadPerformanceSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(PERFORMANCE_SELECTION_KEY));
    if (Array.isArray(saved) && saved.every(id => typeof id === "string")) return new Set(saved);
  } catch (_) { /* Storage can be unavailable in private browsing. */ }
  return new Set(["molivier", ...BASELINES.map(item => item.key)]);
}

function savePerformanceSelection() {
  try { localStorage.setItem(PERFORMANCE_SELECTION_KEY, JSON.stringify([...selectedParticipants])); }
  catch (_) { /* Selection remains usable without persistent storage. */ }
}

function participantLabel(participant) {
  return BASELINES.find(item => item.key === participant.id)?.label || participant.name || participant.id;
}

function participantColor(id) {
  if (id === "molivier") return "#315c86";
  const baseline = BASELINES.find(item => item.key === id);
  if (baseline) return baseline.color;
  const hash = [...id].reduce((value, letter) => (value * 31 + letter.charCodeAt(0)) >>> 0, 0);
  return `hsl(${Math.round(hash * 137.508 % 360)}, 55%, 37%)`;
}

function chartControls(id, start, end, total) {
  const count = end - start;
  $(id + "-view").textContent = total ? `${start + 1}–${end} / ${total}` : "Aucune donnée";
  $(id + "-prev").disabled = start <= 0;
  $(id + "-next").disabled = end >= total;
  $(id + "-in").disabled = count <= 2;
  $(id + "-out").disabled = total === 0 || count >= total;
  $(id + "-reset").disabled = total === 0 || (start === 0 && end === total);
}

function visiblePoints(id, points) {
  const view = chartViews[id], total = points.length;
  if (!total) { chartControls(id, 0, 0, 0); return { visible: [], start: 0, end: 0 }; }
  const count = Math.min(total, Math.max(2, Math.ceil(total * view.span)));
  const end = Math.min(total, Math.max(count, Math.round(total * view.end)));
  const start = end - count;
  view.span = count / total;
  view.end = end / total;
  chartControls(id, start, end, total);
  return { visible: points.slice(start, end), start, end };
}

function changeChartView(id, action) {
  const view = chartViews[id];
  if (action === "in") view.span = Math.max(0.001, view.span / 2);
  if (action === "out") view.span = Math.min(1, view.span * 2);
  if (action === "prev") view.end -= view.span / 2;
  if (action === "next") view.end += view.span / 2;
  if (action === "reset") { view.span = 1; view.end = 1; }
  view.end = Math.min(1, Math.max(view.span, view.end));
  if (id === "price-chart") renderPrices(); else renderPerformance();
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function tableRow(body, values) {
  const row = element("tr");
  values.forEach(value => row.append(element("td", value)));
  body.append(row);
  return row;
}
function emptyTable(id, columns, message) {
  const body = $(id);
  body.replaceChildren();
  const row = element("tr");
  const cell = element("td", message, "muted");
  cell.colSpan = columns;
  row.append(cell);
  body.append(row);
}
function emptyChart(id, message) {
  $(id).replaceChildren(element("p", message, "empty"));
  if (chartViews[id]) chartControls(id, 0, 0, 0);
}
function legend(id, series) {
  $(id).replaceChildren();
  series.forEach(item => {
    const entry = element("span");
    const swatch = element("i");
    if (item.dashed) {
      swatch.style.background = "none";
      swatch.style.borderTop = `2px dashed ${item.color}`;
    } else swatch.style.background = item.color;
    entry.append(swatch, document.createTextNode(item.label));
    $(id).append(entry);
  });
}
function svgNode(tag, attributes = {}, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
  if (text !== undefined) node.textContent = text;
  return node;
}
function chart(id, points, series, title, unit = "") {
  const all = points.filter(point => Number.isFinite(Date.parse(point.timestamp)));
  const { visible: valid } = visiblePoints(id, all);
  const values = valid.flatMap(point => series.map(s => point[s.key])).filter(Number.isFinite);
  if (!values.length || !valid.length) {
    emptyChart(id, "Aucune observation disponible sur cette période.");
    return;
  }
  const width = Math.max(300, Math.min(1000, $(id).clientWidth));
  const height = 275;
  const left = 65, right = width - 20, top = 14, bottom = height - 35;
  const start = Date.parse(valid[0].timestamp), end = Date.parse(valid.at(-1).timestamp);
  let low = Math.min(...values), high = Math.max(...values);
  const padding = (high - low || Math.abs(high) || 1) * 0.1;
  low -= padding; high += padding;
  const x = timestamp => end === start ? (left + right) / 2 : left + (Date.parse(timestamp) - start) / (end - start) * (right - left);
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": title });
  svg.append(svgNode("title", {}, title));
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    svg.append(svgNode("line", { x1: left, x2: right, y1: y(value), y2: y(value), stroke: "#e4e9ed" }));
    svg.append(svgNode("text", { x: left - 9, y: y(value) + 4, "text-anchor": "end", fill: "#596774", "font-size": 11 }, axisNumber(value, (high - low) / 4) + unit));
  }
  const dateLabels = valid.length === 1 ? [[valid[0].timestamp, "middle"]] : valid.length === 2 ? [[valid[0].timestamp, "start"], [valid[1].timestamp, "end"]] : [[valid[0].timestamp, "start"], [valid[Math.floor(valid.length / 2)].timestamp, "middle"], [valid.at(-1).timestamp, "end"]];
  dateLabels.forEach(([timestamp, anchor]) => svg.append(svgNode("text", { x: x(timestamp), y: height - 10, "text-anchor": anchor, fill: "#596774", "font-size": 11 }, axisDate(timestamp, end - start))));
  series.forEach(item => {
    let path = "", active = false;
    valid.forEach(point => {
      if (!Number.isFinite(point[item.key])) { active = false; return; }
      path += `${active ? "L" : "M"}${x(point.timestamp).toFixed(2)},${y(point[item.key]).toFixed(2)} `;
      active = true;
    });
    const line = svgNode("path", { d: path, fill: "none", stroke: item.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": item.dashed ? "6 4" : "none" });
    line.append(svgNode("title", {}, item.label));
    svg.append(line);
    const last = valid.at(-1);
    if (Number.isFinite(last[item.key])) svg.append(svgNode("circle", { cx: x(last.timestamp), cy: y(last[item.key]), r: 3, fill: item.color }));
  });
  $(id).replaceChildren(svg);
  if (id === "performance-chart") addPerformanceTooltip(svg, valid, series, x, y, { left, right, top, bottom });
}

// Solve a four-variable least-squares system with partial pivoting.
function solveSystem(matrix, vector) {
  const rows = matrix.map((row, index) => [...row, vector[index]]);
  for (let column = 0; column < 4; column++) {
    let pivot = column;
    for (let row = column + 1; row < 4; row++) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    if (Math.abs(rows[pivot][column]) < 1e-10) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const divisor = rows[column][column];
    for (let j = column; j < 5; j++) rows[column][j] /= divisor;
    for (let row = 0; row < 4; row++) if (row !== column) {
      const factor = rows[row][column];
      for (let j = column; j < 5; j++) rows[row][j] -= factor * rows[column][j];
    }
  }
  return rows.map(row => row[4]);
}

// Fit a sinusoid plus a linear trend in tick space, selecting the period
// that best fits the latest observations. This is not the market's model.
function fitCycle(prices, window = 240, minObservations = 160, scale = "linear") {
  const observed = prices.slice(-window);
  if (scale === "log" && observed.some(price => !Number.isFinite(price) || price <= 0)) return null;
  const recent = scale === "log" ? observed.map(Math.log) : observed;
  const n = recent.length;
  if (n < minObservations) return null;
  let best = null;
  for (let period = 12; period <= Math.min(160, Math.floor(n * 0.6)); period++) {
    const features = i => [1, i / (n - 1), Math.sin(2 * Math.PI * i / period), Math.cos(2 * Math.PI * i / period)];
    const matrix = Array.from({ length: 4 }, () => Array(4).fill(0));
    const vector = Array(4).fill(0);
    recent.forEach((price, i) => {
      const f = features(i);
      for (let j = 0; j < 4; j++) {
        vector[j] += f[j] * price;
        for (let k = 0; k < 4; k++) matrix[j][k] += f[j] * f[k];
      }
    });
    const coefficients = solveSystem(matrix, vector);
    if (!coefficients) continue;
    const predictLinear = i => features(i).reduce((sum, value, j) => sum + value * coefficients[j], 0);
    const predict = i => scale === "log" ? Math.exp(predictLinear(i)) : predictLinear(i);
    const error = recent.reduce((sum, price, i) => sum + (price - predictLinear(i)) ** 2, 0);
    if (!best || error < best.error) best = { period, error, predict, coefficients };
  }
  return best ? { ...best, observations: n, current: observed.at(-1), scale } : null;
}

function cycleProjection(prices, horizon = 20, fitted = null, scale = "linear") {
  const fit = fitted ?? fitCycle(prices, 240, 160, scale);
  if (!fit) return null;
  const n = fit.observations, anchor = fit.predict(n - 1);
  return { period: fit.period, scale: fit.scale, values: Array.from({ length: horizon }, (_, i) =>
    fit.scale === "log" ? fit.predict(n + i) : Math.max(0.01, fit.current + fit.predict(n + i) - anchor)) };
}

function validCycleConfig(product) {
  const config = state.config, prefix = product.toLowerCase();
  return config?.[`${prefix}_mode`] === "cycle"
    && Number.isInteger(config[`${prefix}_target_units`]) && config[`${prefix}_target_units`] > 0
    && Number.isFinite(config[`${prefix}_threshold_fraction`]) && config[`${prefix}_threshold_fraction`] > 0 && config[`${prefix}_threshold_fraction`] < 1
    && (config[`${prefix}_cycle_scale`] === undefined || ["linear", "log"].includes(config[`${prefix}_cycle_scale`]))
    && Number.isInteger(config[`${prefix}_cycle_window`]) && Number.isInteger(config[`${prefix}_cycle_min_observations`])
    && config[`${prefix}_cycle_min_observations`] >= 160 && config[`${prefix}_cycle_window`] >= config[`${prefix}_cycle_min_observations`];
}

function cycleThresholds(prices, product) {
  const config = state.config;
  if (!validCycleConfig(product)) return null;
  const prefix = product.toLowerCase(), fraction = config[`${prefix}_threshold_fraction`];
  const scale = config[`${prefix}_cycle_scale`] ?? "linear";
  const fit = fitCycle(prices, config[`${prefix}_cycle_window`], config[`${prefix}_cycle_min_observations`], scale);
  if (!fit) return null;
  const c = fit.coefficients, rate = c[1] / (fit.observations - 1);
  let center = c[0] + c[1], amplitude = Math.hypot(c[2], c[3]);
  const mean = prices.slice(-fit.observations).reduce((sum, price) => sum + price, 0) / fit.observations;
  if (amplitude < (scale === "log" ? 0.0001 : Math.max(Math.abs(mean) * 0.0001, 1e-8))) return null;
  if (scale === "log") {
    const lower = Math.exp(center - amplitude), upper = Math.exp(center + amplitude);
    center = (lower + upper) / 2;
    amplitude = (upper - lower) / 2;
  }
  return { low: center - fraction * amplitude,
    high: center + fraction * amplitude,
    slope: scale === "log" ? center * Math.expm1(rate) : rate,
    rate, scale, observations: fit.observations, fit };
}

function cycleThresholdAt(model, offset) {
  if (model.scale === "log") {
    const factor = Math.exp(model.rate * offset);
    return { low: model.low * factor, high: model.high * factor };
  }
  return { low: model.low + model.slope * offset, high: model.high + model.slope * offset };
}

// Keep projections on a tick axis: the market does not promise a future time.
function priceChart(points, projection, series, title, thresholdModel = null) {
  const historic = points.map((point, i) => ({ ...point, tickIndex: i }));
  if (projection && historic.length) historic.at(-1).forecast = historic.at(-1).price;
  const fixedThresholds = Number.isFinite(state.config?.a_entry_price) && Number.isFinite(state.config?.a_exit_price);
  const future = projection ? projection.values.map((forecast, i) => ({
    forecast, futureTick: i + 1, tick: historic.at(-1).tick + i + 1, tickIndex: historic.length + i,
    ...(selectedProduct === "A" && fixedThresholds ? { low: state.config.a_entry_price, high: state.config.a_exit_price } : {}),
    ...(thresholdModel ? cycleThresholdAt(thresholdModel, i + 1) : {}),
  })) : [];
  const all = [...historic, ...future];
  const { visible: pointsInView, start, end } = visiblePoints("price-chart", all);
  if (pointsInView.length < 2) { emptyChart("price-chart", "Au moins deux observations sont nécessaires pour afficher une courbe."); return; }
  const width = Math.max(300, Math.min(1000, $("price-chart").clientWidth));
  const height = 275, left = 65, right = width - 20, top = 20, bottom = height - 35;
  const x = i => left + (i - start) / (end - start - 1) * (right - left);
  const drawnSeries = projection ? [...series, { key: "forecast", color: "#a45e35", dashed: true }] : series;
  const allValues = pointsInView.flatMap(point => drawnSeries.map(item => point[item.key])).filter(Number.isFinite);
  if (!allValues.length) { emptyChart("price-chart", "Aucune valeur disponible sur cette période."); return; }
  let low = Math.min(...allValues), high = Math.max(...allValues);
  const padding = (high - low || Math.abs(high) || 1) * 0.1;
  low = Math.max(0, low - padding); high += padding;
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": title });
  svg.append(svgNode("title", {}, title));
  const boundaryIndex = historic.length - 1;
  if (projection && end - 1 > boundaryIndex) {
    const startShade = x(Math.max(start, boundaryIndex));
    svg.append(svgNode("rect", { x: startShade, y: top, width: right - startShade, height: bottom - top, fill: "#eef3f7" }));
    if (boundaryIndex >= start) svg.append(svgNode("line", { x1: x(boundaryIndex), x2: x(boundaryIndex), y1: top, y2: bottom, stroke: "#687987", "stroke-dasharray": "4 4" }));
    svg.append(svgNode("text", { x: (startShade + right) / 2, y: top + 13, "text-anchor": "middle", fill: "#596774", "font-size": 10 }, "Estimations"));
  }
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    svg.append(svgNode("line", { x1: left, x2: right, y1: y(value), y2: y(value), stroke: "#e4e9ed" }));
    svg.append(svgNode("text", { x: left - 9, y: y(value) + 4, "text-anchor": "end", fill: "#596774", "font-size": 11 }, axisNumber(value, (high - low) / 4)));
  }
  const mid = Math.floor((pointsInView.length - 1) / 2);
  const datedPoints = pointsInView.filter(point => point.timestamp);
  const dateSpan = datedPoints.length > 1 ? Date.parse(datedPoints.at(-1).timestamp) - Date.parse(datedPoints[0].timestamp) : 0;
  const labels = pointsInView.length === 2 ? [[0, "start"], [1, "end"]] : [[0, "start"], [mid, "middle"], [pointsInView.length - 1, "end"]];
  labels.forEach(([i, anchor]) => {
    const point = pointsInView[i];
    const label = point.futureTick ? `+${point.futureTick} ticks` : axisDate(point.timestamp, dateSpan);
    svg.append(svgNode("text", { x: x(start + i), y: height - 10, "text-anchor": anchor, fill: "#596774", "font-size": 11 }, label));
  });
  drawnSeries.forEach(item => {
    let path = "", active = false;
    pointsInView.forEach((point, i) => {
      if (!Number.isFinite(point[item.key])) { active = false; return; }
      path += `${active ? "L" : "M"}${x(start + i).toFixed(2)},${y(point[item.key]).toFixed(2)} `;
      active = true;
    });
    svg.append(svgNode("path", { d: path, fill: "none", stroke: item.color, "stroke-width": item.key === "forecast" ? 2.5 : 2, "stroke-linejoin": "round", "stroke-dasharray": item.dashed ? "6 4" : "none" }));
  });
  $("price-chart").replaceChildren(svg);
  addPriceTooltip(svg, pointsInView, i => x(start + i), y, { left, right, top, bottom });
}

function addPriceTooltip(svg, points, x, y, { left, right, top, bottom }) {
  const container = $("price-chart");
  const product = selectedProduct;
  const timestampFormat = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const tooltip = element("div", undefined, "chart-tooltip");
  tooltip.id = "price-chart-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  const tick = element("div");
  const timestamp = element("div", undefined, "chart-tooltip-date");
  const price = element("strong");
  tooltip.append(tick, timestamp, price);
  container.append(tooltip);

  const marker = svgNode("g", { visibility: "hidden", "pointer-events": "none", "aria-hidden": "true" });
  const guide = svgNode("line", { y1: top, y2: bottom, stroke: "#687987", "stroke-dasharray": "3 3" });
  const dot = svgNode("circle", { r: 4, fill: "white", "stroke-width": 2 });
  marker.append(guide, dot);
  const target = svgNode("rect", {
    x: left, y: top, width: right - left, height: bottom - top,
    fill: "transparent", class: "chart-hover-target", tabindex: 0,
    "aria-label": `Explorer les ticks de ${product} avec les flèches gauche et droite`,
    "aria-describedby": tooltip.id,
  });
  svg.append(target, marker);
  let selected = Math.max(0, points.findLastIndex(point => Number.isFinite(point.price)));

  function hide() {
    tooltip.hidden = true;
    marker.setAttribute("visibility", "hidden");
  }

  function show(index) {
    selected = Math.max(0, Math.min(points.length - 1, index));
    const point = points[selected];
    const estimated = Boolean(point.futureTick);
    const value = estimated ? point.forecast : point.price;
    if (!Number.isFinite(value)) { hide(); return; }
    const matrix = svg.getScreenCTM();
    if (!matrix) { hide(); return; }
    tick.textContent = `Tick n°${point.tick}`;
    timestamp.textContent = estimated
      ? `Projection · +${point.futureTick} tick${point.futureTick > 1 ? "s" : ""}`
      : timestampFormat.format(new Date(point.timestamp));
    price.textContent = `${estimated ? "Estimation" : "Prix"} ${product} : ${value.toLocaleString("fr-FR", { maximumFractionDigits: 4 })}`;
    guide.setAttribute("x1", x(selected));
    guide.setAttribute("x2", x(selected));
    dot.setAttribute("cx", x(selected));
    dot.setAttribute("cy", y(value));
    dot.setAttribute("stroke", estimated ? "#a45e35" : "#315c86");
    marker.setAttribute("visibility", "visible");
    tooltip.hidden = false;

    const position = svg.createSVGPoint();
    position.x = x(selected);
    position.y = y(value);
    const screen = position.matrixTransform(matrix);
    const bounds = container.getBoundingClientRect();
    const pointX = screen.x - bounds.left, pointY = screen.y - bounds.top;
    const tooltipWidth = tooltip.offsetWidth, tooltipHeight = tooltip.offsetHeight;
    const preferredLeft = pointX + 12 + tooltipWidth <= bounds.width - 8
      ? pointX + 12 : pointX - tooltipWidth - 12;
    tooltip.style.left = Math.max(8, Math.min(preferredLeft, bounds.width - tooltipWidth - 8)) + "px";
    tooltip.style.top = Math.max(8, Math.min(pointY - tooltipHeight - 12, bounds.height - tooltipHeight - 8)) + "px";
  }

  function pointAtPointer(event) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const pointer = svg.createSVGPoint();
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const position = pointer.matrixTransform(matrix.inverse());
    show(Math.round((position.x - left) / (right - left) * (points.length - 1)));
  }

  target.addEventListener("pointermove", pointAtPointer);
  target.addEventListener("pointerdown", pointAtPointer);
  target.addEventListener("pointerleave", hide);
  target.addEventListener("pointercancel", hide);
  target.addEventListener("focus", () => show(selected));
  target.addEventListener("blur", hide);
  target.addEventListener("keydown", event => {
    if (event.key === "Escape") hide();
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      show(selected + (event.key === "ArrowLeft" ? -1 : 1));
    }
  });
}

function addPerformanceTooltip(svg, points, series, x, y, { left, right, top, bottom }) {
  const container = $("performance-chart"), candidates = [];
  points.forEach((point, pointIndex) => series.forEach(item => {
    const value = point[item.key];
    if (Number.isFinite(value)) candidates.push({ point, pointIndex, item, value, x: x(point.timestamp), y: y(value) });
  }));
  if (!candidates.length) return;
  const timestampFormat = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const tooltip = element("div", undefined, "chart-tooltip");
  tooltip.id = "performance-chart-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  const name = element("strong"), tick = element("div");
  const timestamp = element("div", undefined, "chart-tooltip-date"), amount = element("strong");
  tooltip.append(name, tick, timestamp, amount);
  container.append(tooltip);
  const marker = svgNode("g", { visibility: "hidden", "pointer-events": "none", "aria-hidden": "true" });
  const guide = svgNode("line", { y1: top, y2: bottom, stroke: "#687987", "stroke-dasharray": "3 3" });
  const dot = svgNode("circle", { r: 4, fill: "white", "stroke-width": 2 });
  marker.append(guide, dot);
  const target = svgNode("rect", {
    x: left, y: top, width: right - left, height: bottom - top, fill: "transparent",
    class: "chart-hover-target", tabindex: 0,
    "aria-label": "Explorer les portefeuilles : flèches gauche et droite pour les dates, haut et bas pour les participants",
    "aria-describedby": tooltip.id,
  });
  svg.append(target, marker);
  let selected = Math.max(0, candidates.findIndex(candidate => candidate.pointIndex === points.length - 1));

  function hide() {
    tooltip.hidden = true;
    marker.setAttribute("visibility", "hidden");
  }

  function show(index) {
    selected = index;
    const candidate = candidates[selected], matrix = svg.getScreenCTM();
    if (!candidate || !matrix) { hide(); return; }
    name.textContent = candidate.item.label;
    tick.textContent = Number.isInteger(candidate.point.tick) ? `Tick n°${candidate.point.tick}` : "Tick non disponible";
    timestamp.textContent = timestampFormat.format(new Date(candidate.point.timestamp));
    amount.textContent = `Portefeuille : ${candidate.value.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    tooltip.style.borderLeft = `3px solid ${candidate.item.color}`;
    guide.setAttribute("x1", candidate.x);
    guide.setAttribute("x2", candidate.x);
    dot.setAttribute("cx", candidate.x);
    dot.setAttribute("cy", candidate.y);
    dot.setAttribute("stroke", candidate.item.color);
    marker.setAttribute("visibility", "visible");
    tooltip.hidden = false;
    const position = svg.createSVGPoint();
    position.x = candidate.x;
    position.y = candidate.y;
    const screen = position.matrixTransform(matrix), bounds = container.getBoundingClientRect();
    const pointX = screen.x - bounds.left, pointY = screen.y - bounds.top;
    const tooltipWidth = tooltip.offsetWidth, tooltipHeight = tooltip.offsetHeight;
    const preferredLeft = pointX + 12 + tooltipWidth <= bounds.width - 8 ? pointX + 12 : pointX - tooltipWidth - 12;
    tooltip.style.left = Math.max(8, Math.min(preferredLeft, bounds.width - tooltipWidth - 8)) + "px";
    tooltip.style.top = Math.max(8, Math.min(pointY - tooltipHeight - 12, bounds.height - tooltipHeight - 8)) + "px";
  }

  function pointAtPointer(event) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const pointer = svg.createSVGPoint();
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const position = pointer.matrixTransform(matrix.inverse());
    let nearest = 0, distance = Infinity;
    candidates.forEach((candidate, index) => {
      const squared = (candidate.x - position.x) ** 2 + (candidate.y - position.y) ** 2;
      if (squared < distance) { distance = squared; nearest = index; }
    });
    show(nearest);
  }
  target.addEventListener("pointermove", pointAtPointer);
  target.addEventListener("pointerdown", pointAtPointer);
  target.addEventListener("pointerleave", hide);
  target.addEventListener("pointercancel", hide);
  target.addEventListener("focus", () => show(selected));
  target.addEventListener("blur", hide);
  target.addEventListener("keydown", event => {
    if (event.key === "Escape") { hide(); return; }
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    if (!horizontal && !vertical) return;
    event.preventDefault();
    const current = candidates[selected];
    const choices = candidates.filter(candidate => horizontal ? candidate.item.key === current.item.key : candidate.pointIndex === current.pointIndex);
    const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = choices[Math.max(0, Math.min(choices.length - 1, choices.indexOf(current) + direction))];
    show(candidates.indexOf(next));
  });
}

function indicator(rows, product, index = rows.length - 1, thresholdModels = {}) {
  const price = rows[index]?.[product];
  if (!state.config) return { price, low: null, high: null, zone: "Configuration indisponible" };
  if (product === "B" || product === "C") {
    const prefix = product.toLowerCase(), model = thresholdModels[product];
    if (state.config[`${prefix}_mode`] === "cycle") {
      if (!model || index < rows.length - model.observations) return { price, low: null, high: null, zone: "Cycle non estimable : conserver" };
      const offset = index - (rows.length - 1);
      const { low, high } = cycleThresholdAt(model, offset);
      const zone = price >= high ? "Zone haute : vendre toute la position" : price <= low
        ? `Zone basse : viser ${number(state.config[`${prefix}_target_units`])} unités au maximum` : "Entre les seuils : conserver";
      return { price, low, high, zone };
    }
    if (product === "C") return { price, low: null, high: null, zone: "Réduire la position sans acheter" };
    if (state.config.b_mode === "hold") return { price, low: null, high: null, zone: "Conserver sans achat ni vente" };
    return { price, low: null, high: null, zone: `Cible : ${number(state.config.b_target_weight * 100)} % du portefeuille` };
  }
  if (product !== "A") return { price, low: null, high: null, zone: "Aucune stratégie définie" };
  let low = state.config.a_entry_price, high = state.config.a_exit_price;
  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    const window = state.config.window;
    if (index + 1 < window) return { price, low: null, high: null, zone: "Historique insuffisant pour les seuils" };
    const prices = rows.slice(index + 1 - window, index + 1).map(row => row[product]).sort((a, b) => a - b);
    low = prices[Math.floor(state.config.entry_quantile * (window - 1))];
    high = prices[Math.floor(state.config.exit_quantile * (window - 1))];
  }
  const unitTarget = state.config.a_target_units;
  const targetLabel = Number.isFinite(unitTarget) ? `${number(unitTarget)} unités` : `${number(state.config.a_target_weight * 100)} %`;
  const excess = state.config.a_peak_timing && Number.isFinite(unitTarget) && state.holdings?.products?.A > unitTarget;
  const zone = low === high ? (state.config.a_peak_timing ? "Seuils confondus : attendre le pic pour alléger" : Number.isFinite(unitTarget) ? `Seuils confondus : alléger au-delà de ${targetLabel}` : "Conserver : seuils confondus") : price >= high ? (state.config.a_peak_timing ? "Zone haute : vente près du pic estimé" : "Zone haute : vendre") : excess ? "Excédent : vendre près du pic estimé" : price <= low ? `Zone basse : viser ${targetLabel}` : state.config.a_peak_timing ? `Au-delà de ${targetLabel} : attendre le pic estimé` : Number.isFinite(unitTarget) ? `Alléger au-delà de ${targetLabel}, sinon conserver` : "Conserver la position";
  return { price, low, high, zone };
}

function renderPrices() {
  const market = state.market;
  $("indicators").replaceChildren();
  if (!market) {
    emptyChart("price-chart", "Les prix du marché sont temporairement indisponibles.");
    emptyTable("indicators", 5, "Impossible de calculer les indicateurs sans les prix.");
    $("price-legend").replaceChildren();
    $("market-time").textContent = "";
    $("projection-note").textContent = "";
    return;
  }
  if (!market.products.includes(selectedProduct)) selectedProduct = market.products[0];
  const thresholdModels = Object.fromEntries(["B", "C"].map(product =>
    [product, cycleThresholds(market.history.map(row => row[product]), product)]));
  const selectedModel = thresholdModels[selectedProduct] ?? null;
  $("products").replaceChildren();
  market.products.forEach(product => {
    const button = element("button", product);
    button.type = "button";
    button.setAttribute("aria-pressed", String(product === selectedProduct));
    button.addEventListener("click", () => { selectedProduct = product; renderPrices(); });
    $("products").append(button);
    const item = indicator(market.history, product, market.history.length - 1, thresholdModels);
    tableRow($("indicators"), [product, number(item.price), number(item.low), number(item.high), item.zone]);
  });
  const points = market.history.map((row, index) => {
    const item = indicator(market.history, selectedProduct, index, thresholdModels);
    return { tick: Number.isInteger(row.t) ? row.t : index + 1, timestamp: row.timestamp, price: item.price, low: item.low, high: item.high };
  });
  const count = Number($("period").value);
  const series = [{ key: "price", label: "Prix " + selectedProduct, color: "#315c86" }];
  if (selectedProduct === "A") series.push({ key: "low", label: "Seuil bas A", color: "#657a65", dashed: true }, { key: "high", label: "Seuil haut A", color: "#b77b32", dashed: true });
  if (selectedModel) series.push({ key: "low", label: `Seuil bas ${selectedProduct} (modèle actuel)`, color: "#657a65", dashed: true }, { key: "high", label: `Seuil haut ${selectedProduct} (modèle actuel)`, color: "#b77b32", dashed: true });
  const requestedHorizon = Number($("projection-horizon").value);
  const horizon = Number.isFinite(requestedHorizon) && requestedHorizon >= 1 ? Math.min(200, Math.floor(requestedHorizon)) : 20;
  $("projection-horizon").value = String(horizon);
  const scale = state.config?.[`${selectedProduct.toLowerCase()}_cycle_scale`] ?? "linear";
  const projection = cycleProjection(market.history.map(row => row[selectedProduct]), horizon, selectedModel?.fit, scale);
  priceChart(count ? points.slice(-count) : points, projection, series, "Prix observés et cycle estimé du produit " + selectedProduct, selectedModel);
  legend("price-legend", projection ? [...series, { key: "forecast", label: `Estimation (+${projection.values.length} ticks)`, color: "#a45e35", dashed: true }] : series);
  $("projection-note").textContent = projection
    ? `Après la ligne verticale : estimation sur ${projection.values.length} ticks. Le modèle ajuste ${projection.scale === "log" ? "un cycle sur les logarithmes des prix, avec une tendance et une amplitude proportionnelles au prix" : "une sinusoïde et une tendance linéaire"} aux 240 derniers prix au maximum (cycle estimé : ${projection.period} ticks). Les ticks sont régulièrement espacés sur le graphique, sans estimer leur heure réelle. L’évolution et les sommets futurs restent incertains.`
    : "La projection nécessite au moins 160 observations. Les ticks sont régulièrement espacés sur le graphique.";
  if (selectedModel) $("projection-note").textContent += ` Les seuils ${selectedProduct} suivent la tendance du modèle actuel, à ±${number(state.config[`${selectedProduct.toLowerCase()}_threshold_fraction`] * 100)} % de son amplitude. Ils sont représentés sur les ${selectedModel.observations} derniers ticks utilisés pour l’ajustement ; leur prolongement futur est estimé.`;
  $("market-time").textContent = `Dernier prix : ${date(market.history.at(-1)?.timestamp)} (heure de Paris). ${market.history.length} observations. La zone de prix seule ne détermine pas la quantité à demander : celle-ci dépend du portefeuille.`;
}

function renderRanking() {
  $("comparison").replaceChildren();
  const participants = state.ranking?.leaderboard;
  if (!participants?.length) {
    emptyTable("comparison", 5, "Classement officiel indisponible ou vide.");
    return;
  }
  const active = new Set(participants.map(row => row.id));
  const removed = [...selectedParticipants].filter(id => !active.has(id));
  removed.forEach(id => selectedParticipants.delete(id));
  if (removed.length) savePerformanceSelection();
  participants.forEach((participant, index) => {
    const name = participantLabel(participant), color = participantColor(participant.id);
    const type = participant.id === "molivier" ? "Mon portefeuille" : participant.baseline ? "Référence" : "Participant";
    const row = tableRow($("comparison"), [String(index + 1), name, number(participant.total_value), type]);
    row.dataset.participant = participant.id;
    const choice = element("td", undefined, "comparison-select");
    const checkbox = element("input");
    checkbox.type = "checkbox";
    checkbox.id = `performance-choice-${index}`;
    checkbox.dataset.participant = participant.id;
    checkbox.checked = selectedParticipants.has(participant.id);
    checkbox.style.accentColor = color;
    checkbox.setAttribute("aria-label", `Afficher ${name} dans le graphique`);
    choice.append(checkbox);
    row.prepend(choice);
    const label = element("label", undefined, "participant-label");
    label.htmlFor = checkbox.id;
    const swatch = element("i");
    swatch.style.background = color;
    label.append(swatch, document.createTextNode(name));
    row.cells[2].replaceChildren(label);
    if (participant.id === "molivier") row.classList.add("ranking-self");
    if (participant.baseline) {
      row.classList.add("ranking-baseline");
      row.cells[4].replaceChildren(element("strong", "Référence"));
    }
  });
}

function renderPerformance() {
  const participants = state.ranking?.leaderboard;
  if (!participants) {
    emptyChart("performance-chart", "Le classement officiel est nécessaire pour sélectionner les participants.");
    $("performance-legend").replaceChildren();
    $("performance-note").textContent = "Classement temporairement indisponible.";
    return;
  }
  const series = participants.filter(row => selectedParticipants.has(row.id)).map(row => ({
    id: row.id, key: `participant:${row.id}`, label: participantLabel(row), color: participantColor(row.id),
  }));
  legend("performance-legend", series);
  if (!series.length) {
    emptyChart("performance-chart", "Coche un participant ou une baseline dans le classement pour afficher son portefeuille.");
    $("performance-note").textContent = "Les courbes affichent les valeurs réelles des portefeuilles, sans mise à l’échelle.";
    return;
  }
  const timeline = new Map();
  const marketPoints = (state.market?.history ?? []).filter(row => Number.isInteger(row.t) && row.t >= 0);
  const ticks = new Map(marketPoints.map(row => [Date.parse(row.timestamp), row.t]));
  const tickTimes = new Map(marketPoints.map(row => [row.t, Date.parse(row.timestamp)]));
  if (marketPoints.length && Number.isFinite(Date.parse(state.market?.generated_at))) ticks.set(Date.parse(state.market.generated_at), marketPoints.at(-1).t);
  function record(timestamp, values = {}, tick = null) {
    let instant = Date.parse(timestamp);
    if (!Number.isFinite(instant)) return;
    const tickNumber = Number.isInteger(tick) && tick >= 0 ? tick : ticks.get(instant);
    if (tickTimes.has(tickNumber)) instant = tickTimes.get(tickNumber);
    const point = timeline.get(instant) || { timestamp: new Date(instant).toISOString() };
    if (Number.isInteger(tickNumber) && tickNumber >= 0) point.tick = tickNumber;
    series.forEach(item => {
      if (Number.isFinite(values[item.id]) && values[item.id] >= 0) point[item.key] = values[item.id];
    });
    timeline.set(instant, point);
  }
  (state.rankingHistory?.snapshots ?? []).forEach(row => record(row.tick_timestamp || row.timestamp, row.values, row.tick));
  // Preserve explicit gaps if an official market tick has no recorded ranking.
  (state.market?.history ?? []).forEach(row => record(row.timestamp, {}, row.t));
  const latestRecorded = state.rankingHistory?.snapshots?.find(row => Date.parse(row.timestamp) === Date.parse(state.ranking.generated_at));
  record(latestRecorded?.tick_timestamp || state.ranking.generated_at, Object.fromEntries(participants.map(row => [row.id, row.total_value])), latestRecorded?.tick);
  const all = [...timeline.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const observed = point => series.some(item => Number.isFinite(point[item.key]));
  const start = all.findIndex(observed), end = all.findLastIndex(observed);
  const available = start >= 0 ? all.slice(start, end + 1) : [];
  const days = Number($("performance-period").value);
  const cutoff = available.length ? Date.parse(available.at(-1).timestamp) - days * 24 * 60 * 60 * 1000 : 0;
  const points = days > 0 ? available.filter(point => Date.parse(point.timestamp) >= cutoff) : available;
  const observations = points.filter(observed);
  if (!observations.length) {
    emptyChart("performance-chart", "Aucune valeur disponible pour les portefeuilles sélectionnés sur cette période.");
  } else {
    chart("performance-chart", points, series, "Évolution de la valeur réelle des portefeuilles sélectionnés");
  }
  $("performance-note").textContent = observations.length
    ? `Valeurs officielles du ${date(observations[0].timestamp)} au ${date(observations.at(-1).timestamp)} : ${observations.length} dates pour la sélection. Chaque portefeuille commence à sa première présence au classement. Les données absentes restent des interruptions de courbe.`
    : "Historique officiel des portefeuilles temporairement indisponible.";
}

function renderPortfolio() {
  const lastPrices = state.market?.history.at(-1);
  const holdings = state.holdings;
  let currentValue = null;
  $("portfolio-value").textContent = "—";
  $("cash").textContent = number(holdings?.money);
  $("assets-value").textContent = "—";
  $("holdings").replaceChildren();
  if (holdings && lastPrices) {
    const assets = state.market.products.reduce((sum, p) => sum + (holdings.products[p] ?? 0) * lastPrices[p], 0);
    currentValue = holdings.money + assets;
    $("portfolio-value").textContent = number(currentValue);
    $("assets-value").textContent = number(assets);
    state.market.products.forEach(p => {
      const units = holdings.products[p] ?? 0, value = units * lastPrices[p];
      tableRow($("holdings"), [p, number(units), number(value), currentValue > 0 ? percent(value / currentValue * 100) : "—"]);
    });
    tableRow($("holdings"), ["Cash", "—", number(holdings.money), currentValue > 0 ? percent(holdings.money / currentValue * 100) : "—"]);
  } else emptyTable("holdings", 4, "En attente du portefeuille et des prix officiels.");

  renderRanking();

  const snapshots = state.history?.snapshots ?? [];
  $("return").textContent = snapshots.length >= 2 && snapshots[0].total_value > 0
    ? percent((snapshots.at(-1).total_value / snapshots[0].total_value - 1) * 100) : "—";

  renderPerformance();
}

function renderDecisions() {
  const entries = state.decisions?.decisions ?? [];
  const productSelect = $("decision-product");
  const selected = productSelect.value;
  const options = [Object.assign(element("option", "A, B et C"), { value: "" }),
    ...DECISION_PRODUCTS.map(product => Object.assign(element("option", product), { value: product }))];
  productSelect.replaceChildren(...options);
  productSelect.value = DECISION_PRODUCTS.includes(selected) ? selected : "";
  const products = productSelect.value ? [productSelect.value] : DECISION_PRODUCTS;

  const table = $("decision-table"), head = $("decision-head");
  table.querySelectorAll("colgroup").forEach(group => group.remove());
  table.style.minWidth = products.length === 1 ? "0" : 128 + 250 * products.length + "px";
  const dateColumns = element("colgroup"), dateColumn = element("col");
  dateColumn.style.width = "128px";
  dateColumns.append(dateColumn);
  table.insertBefore(dateColumns, head);
  const groups = element("tr"), labels = element("tr");
  const dateHeader = element("th", "Date de calcul", "decision-date");
  dateHeader.rowSpan = 2;
  dateHeader.scope = "col";
  groups.append(dateHeader);
  products.forEach(product => {
    const columns = element("colgroup"), demandColumn = element("col");
    demandColumn.style.width = "72px";
    columns.append(demandColumn, element("col"));
    table.insertBefore(columns, head);
    const group = element("th", product, "decision-group-start");
    group.colSpan = 2;
    group.scope = "colgroup";
    groups.append(group);
    ["Demande", "Raison"].forEach((label, index) => {
      const header = element("th", label, index === 0 ? "decision-group-start" : "decision-reason");
      if (index === 0) header.append(element("small", "(unités)"));
      header.scope = "col";
      labels.append(header);
    });
  });
  head.replaceChildren(groups, labels);

  const filtered = entries.filter(entry => products.some(product => Number.isFinite(entry.signals[product])));
  filtered.sort((a, b) => {
    const byDate = (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0);
    return $("decision-sort").value === "date-asc" ? -byDate : byDate;
  });
  const pages = Math.max(1, Math.ceil(filtered.length / DECISIONS_PER_PAGE));
  decisionPage = Math.min(Math.max(1, decisionPage), pages);
  $("decision-prev").disabled = decisionPage <= 1;
  $("decision-next").disabled = decisionPage >= pages;
  $("decision-page").textContent = `${filtered.length} calcul${filtered.length === 1 ? "" : "s"} · Page ${decisionPage} / ${pages}`;
  $("decisions").replaceChildren();
  if (!filtered.length) {
    emptyTable("decisions", 1 + 2 * products.length, entries.length ? "Aucune décision pour ce produit." : "Aucune décision enregistrée.");
    return;
  }
  filtered.slice((decisionPage - 1) * DECISIONS_PER_PAGE, decisionPage * DECISIONS_PER_PAGE).forEach(entry => {
    const row = element("tr"), dateCell = element("th", undefined, "decision-date");
    dateCell.scope = "row";
    const parsed = new Date(entry.updated_at), timestamp = element("time");
    if (Number.isFinite(parsed.getTime())) {
      timestamp.dateTime = parsed.toISOString();
      timestamp.append(element("span", parsed.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" })),
        element("span", parsed.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit" }), "muted"));
    } else timestamp.textContent = "—";
    dateCell.append(timestamp);
    row.append(dateCell);
    products.forEach(product => {
      const signal = entry.signals[product], available = Number.isFinite(signal);
      const units = available ? signal * 100 : null;
      const quantity = available ? (units > 0 ? "+" : "") + number(units === 0 ? 0 : units) : "—";
      const demand = element("td", quantity, "decision-demand decision-group-start");
      if (available) demand.title = `Quantité demandée : ${quantity} unités`;
      const reason = available ? entry.reasons?.[product] ?? "Raison non disponible" : "—";
      row.append(demand, element("td", reason, "decision-reason"));
    });
    $("decisions").append(row);
  });
}

async function fetchJSON(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally { clearTimeout(timer); }
}

async function refresh() {
  if ($("refresh").disabled) return;
  $("refresh").disabled = true;
  const keys = Object.keys(URLS);
  const results = await Promise.allSettled(keys.map(key => fetchJSON(URLS[key])));
  state = Object.fromEntries(keys.map((key, index) => [key, results[index].status === "fulfilled" ? results[index].value : null]));
  const messages = [];
  const failed = key => results[keys.indexOf(key)];
  if (!Array.isArray(state.market?.products) || !state.market.products.length || !Array.isArray(state.market?.history) || !state.market.history.length || !state.market.history.every(row => row && Number.isFinite(Date.parse(row.timestamp)) && state.market.products.every(p => Number.isFinite(row[p]) && row[p] > 0))) {
    state.market = null;
    messages.push("Prix du marché indisponibles ou invalides.");
  }
  if (!state.holdings || !Number.isFinite(state.holdings.money) || !state.holdings.products || Object.values(state.holdings.products).some(value => !Number.isFinite(value) || value < 0)) {
    state.holdings = null;
    messages.push(failed("holdings").reason?.status === 404 ? "Ton portefeuille n’est pas encore disponible (404). Les prix et le classement restent consultables." : "Portefeuille indisponible : vérifier le flux officiel ou réessayer.");
  }
  if (!Array.isArray(state.ranking?.leaderboard) || !Number.isFinite(Date.parse(state.ranking?.generated_at)) || state.ranking.leaderboard.some(row => !row || typeof row.id !== "string" || !row.id || !Number.isFinite(row.total_value) || row.total_value < 0) || new Set(state.ranking.leaderboard.map(row => row.id)).size !== state.ranking.leaderboard.length) { state.ranking = null; messages.push("Classement officiel indisponible."); }
  if (!Array.isArray(state.rankingHistory?.snapshots) || state.rankingHistory.snapshots.some(row => !row || !Number.isFinite(Date.parse(row.timestamp)) || !row.values || typeof row.values !== "object" || Object.values(row.values).some(value => !Number.isFinite(value) || value < 0))) { state.rankingHistory = null; messages.push("Historique des participants indisponible."); }
  if (!Array.isArray(state.history?.snapshots) || state.history.snapshots.some(row => !row || !Number.isFinite(row.total_value) || row.total_value < 0 || !Number.isFinite(Date.parse(row.market_timestamp)))) { state.history = null; messages.push("Historique de suivi indisponible ou invalide."); }
  if (!Array.isArray(state.decisions?.decisions) || state.decisions.decisions.some(row => !row || !row.signals || Object.values(row.signals).some(value => !Number.isFinite(value)))) { state.decisions = null; messages.push("Journal des décisions indisponible."); }
  const fixedThresholds = Number.isFinite(state.config?.a_entry_price) && Number.isFinite(state.config?.a_exit_price) && state.config.a_entry_price > 0 && state.config.a_entry_price < state.config.a_exit_price;
  const rollingThresholds = Number.isInteger(state.config?.window) && state.config.window >= 2 && Number.isFinite(state.config.entry_quantile) && Number.isFinite(state.config.exit_quantile) && state.config.entry_quantile >= 0 && state.config.exit_quantile <= 1 && state.config.entry_quantile < state.config.exit_quantile;
  const validB = state.config?.b_mode === "hold" || validCycleConfig("B") || Number.isFinite(state.config?.b_target_weight);
  const validC = state.config?.c_mode === undefined || state.config.c_mode === "sell" || validCycleConfig("C");
  if (!(fixedThresholds || rollingThresholds) || !(Number.isFinite(state.config?.a_target_units) || Number.isFinite(state.config?.a_target_weight)) || !validB || !validC) { state.config = null; messages.push("Configuration des indicateurs indisponible."); }
  if (location.protocol === "file:") messages.push("Pour charger les fichiers de suivi, ouvrir cette page via un serveur local ou GitHub Pages.");
  $("status").textContent = messages.length ? messages.join("\n") : "Flux chargés. Les projections sont des estimations ; les autres valeurs proviennent des données disponibles.";
  $("status").classList.toggle("warning", messages.length > 0);
  renderPrices(); renderPortfolio(); renderDecisions();
  $("refreshed").textContent = "Consulté le " + date(new Date().toISOString());
  $("refresh").disabled = false;
}

$("market-source").href = URLS.market;
$("holdings-source").href = URLS.holdings;
$("ranking-source").href = URLS.ranking;
$("refresh").addEventListener("click", refresh);
$("period").addEventListener("change", renderPrices);
$("projection-horizon").addEventListener("change", renderPrices);
$("performance-period").addEventListener("change", () => {
  chartViews["performance-chart"].span = 1;
  chartViews["performance-chart"].end = 1;
  renderPerformance();
});
Object.keys(chartViews).forEach(id => ["in", "out", "prev", "next", "reset"].forEach(action => $(id + "-" + action).addEventListener("click", () => changeChartView(id, action))));
$("decision-product").addEventListener("change", () => { decisionPage = 1; renderDecisions(); });
$("decision-sort").addEventListener("change", () => { decisionPage = 1; renderDecisions(); });
$("decision-prev").addEventListener("click", () => { decisionPage--; renderDecisions(); });
$("decision-next").addEventListener("click", () => { decisionPage++; renderDecisions(); });
$("comparison").addEventListener("change", event => {
  const checkbox = event.target;
  if (checkbox.type !== "checkbox" || !checkbox.dataset.participant) return;
  if (checkbox.checked) selectedParticipants.add(checkbox.dataset.participant);
  else selectedParticipants.delete(checkbox.dataset.participant);
  savePerformanceSelection();
  chartViews["performance-chart"].span = 1;
  chartViews["performance-chart"].end = 1;
  renderPerformance();
});
refresh();
setInterval(refresh, 5 * 60 * 1000);
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { renderPrices(); renderPortfolio(); }, 150);
});
