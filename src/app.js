import { DEFAULT_CONFIG, explainRecommendation, recommend } from "./pricing.js";
import { SCENARIOS, applyScenario, createMarket, mulberry32, runExperiment, simulateStep, toCsv } from "./simulation.js";

const app = document.querySelector("#app");
const deepCopy = (value) => JSON.parse(JSON.stringify(value));
const money = (value) => new Intl.NumberFormat("en-HK", { style: "currency", currency: "HKD", maximumFractionDigits: 2 }).format(value);
const pct = (value, digits = 0) => `${(value * 100).toFixed(digits)}%`;
const fmt = (value, digits = 2) => Number(value).toFixed(digits);
const titleCase = (value) => value.toLowerCase().replaceAll("_", " ").replace(/(^|\s)\S/g, c => c.toUpperCase());

const taxonomy = [
  { name: "Technology", pressure: 1.38, children: ["Web Development", "Mobile Development", "Data & AI", "Cybersecurity"] },
  { name: "Design", pressure: 1.18, children: ["Product Design", "Brand Identity", "Motion Design"] },
  { name: "Legal", pressure: 1.26, children: ["Commercial Law", "Compliance", "Contract Review"] },
  { name: "Education", pressure: 1.09, children: ["Language Tutoring", "STEM Tutoring", "Curriculum Design"] },
  { name: "Operations", pressure: 1.22, children: ["Project Management", "Virtual Assistance", "Customer Operations"] },
];

const state = {
  page: "dashboard",
  scenario: "balanced",
  market: applyScenario(createMarket({ urgency:"normal" }), "balanced"),
  config: deepCopy(DEFAULT_CONFIG),
  history: [],
  running: false,
  speed: 1,
  seed: 42,
  hour: 0,
  dynamic: true,
  sensitivity: "medium",
  selectedMarket: "React Native",
  audits: [],
  experiment: null,
  timer: null,
};

const navItems = [
  ["dashboard", "⌁", "Marketplace Dashboard"],
  ["post-job", "+", "Post a Test Job"],
  ["explorer", "◫", "Market Explorer"],
  ["experiments", "⇄", "Experiment Comparison"],
  ["configuration", "⚙", "Configuration"],
];

function calculate() {
  return recommend(state.market.baseRate, state.market, state.market.urgency, state.config);
}

function logAudit(type, result = calculate()) {
  state.audits.unshift({ time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    type, rate: result.recommendedRate, multiplier: result.marketMultiplier, reasons: result.reasonCodes });
  state.audits = state.audits.slice(0, 80);
}

function shell(content) {
  const current = navItems.find(([key]) => key === state.page)?.[2] || "Pricing Lab";
  return `<div class="shell">
    <aside class="sidebar">
      <div class="brand"><span class="brand-mark">SP</span><span>Slasher Pro</span></div>
      <nav class="nav" aria-label="Main navigation">${navItems.map(([key, icon, label]) => `<button data-nav="${key}" class="${state.page === key ? "active" : ""}"><span class="nav-icon">${icon}</span>${label}</button>`).join("")}</nav>
      <div class="sidebar-foot"><strong>Recommendation mode</strong>Model v1.0 · conservative guardrails active</div>
    </aside>
    <main class="main">
      <header class="topbar"><div class="breadcrumbs">Pricing Lab&nbsp; / &nbsp;<strong>${current}</strong></div><div class="top-actions"><span class="status-pill"><span class="dot"></span> Engine online</span><button class="btn btn-sm" data-action="download-audit">↓ Audit JSON</button></div></header>
      <div class="content">${content}</div>
    </main>
  </div>`;
}

function hero(eyebrow, title, subtitle, actions = "") {
  return `<div class="hero-row"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="subtitle">${subtitle}</p></div>${actions ? `<div class="toolbar">${actions}</div>` : ""}</div>`;
}

function metric(label, value, note, accent = false) {
  return `<article class="card metric"><div class="metric-label"><span>${label}</span></div><div class="metric-value">${value}</div><div class="metric-note">${note}</div>${accent ? '<span class="metric-accent"></span>' : ""}</article>`;
}

function makeChart(data, series, { yMin, yMax } = {}) {
  if (!data.length) return '<div class="empty">Run the simulation to build a history.</div>';
  const width = 760, height = 260, left = 44, right = 18, top = 18, bottom = 32;
  const values = data.flatMap(row => series.map(s => Number(row[s.key])));
  const min = yMin ?? Math.min(...values) * .94;
  const max = yMax ?? Math.max(...values) * 1.06;
  const x = i => left + (i / Math.max(data.length - 1, 1)) * (width - left - right);
  const y = v => top + (1 - (v - min) / Math.max(max - min, .0001)) * (height - top - bottom);
  const path = key => data.map((row, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(row[key]).toFixed(1)}`).join(" ");
  const ticks = [0, .25, .5, .75, 1].map(t => ({ y: top + t * (height - top - bottom), value: max - t * (max - min) }));
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Time series chart">
    <defs><linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a7b68" stop-opacity=".18"/><stop offset="1" stop-color="#2a7b68" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(t => `<line class="gridline" x1="${left}" x2="${width-right}" y1="${t.y}" y2="${t.y}"/><text x="${left-8}" y="${t.y+3}" text-anchor="end">${fmt(t.value, max > 20 ? 0 : 2)}</text>`).join("")}
    <text x="${left}" y="${height-7}">0h</text><text x="${width-right}" y="${height-7}" text-anchor="end">${data.at(-1).hour ?? data.length-1}h</text>
    ${series.map((s, i) => `<path class="${i ? "line-secondary" : "line"}" d="${path(s.key)}"/>`).join("")}
    ${series.map((s, i) => `<circle class="dot-mark" style="stroke:${i ? "var(--orange)" : "var(--teal)"}" cx="${x(data.length-1)}" cy="${y(data.at(-1)[s.key])}" r="4"/>`).join("")}
  </svg><div class="legend">${series.map((s,i) => `<span><i class="${i ? "orange" : ""}"></i>${s.label}</span>`).join("")}</div>`;
}

function controlPanel() {
  const m = state.market;
  const range = (name, label, min, max, step, value, suffix = "") => `<label class="field"><span class="field-line"><span>${label}</span><strong>${value}${suffix}</strong></span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-market="${name}" /></label>`;
  return `<section class="card card-pad"><div class="card-head"><div><h3>Market controls</h3><p>Change the aggregate category state.</p></div><button class="btn btn-sm" data-action="reset">Reset</button></div>
    <div class="controls">
      <label class="field"><span class="field-line"><span>Scenario preset</span></span><select data-scenario>${Object.entries(SCENARIOS).map(([key,s]) => `<option value="${key}" ${state.scenario===key?"selected":""}>${s.label}</option>`).join("")}</select></label>
      ${range("activeJobs", "Active jobs", 0, 250, 1, m.activeJobs)}
      ${range("availableFreelancers", "Available freelancers", 0, 250, 1, m.availableFreelancers)}
      ${range("applicationsPerJob", "Applications per job", .2, 12, .1, fmt(m.applicationsPerJob,1))}
      <label class="field"><span class="field-line"><span>Completed matches</span></span><input type="number" min="0" step="1" value="${m.completedMatches}" data-market="completedMatches" /></label>
      ${range("parentPressure", "Parent pressure", .5, 3, .01, fmt(m.parentPressure,2))}
      ${range("baseRate", "Base hourly rate", 50, 600, 5, m.baseRate, " HKD")}
      <label class="field"><span class="field-line"><span>Urgency</span></span><select data-market="urgency">${Object.keys(state.config.urgency).map(u => `<option value="${u}" ${m.urgency===u?"selected":""}>${titleCase(u)}</option>`).join("")}</select></label>
      <label class="field"><span class="field-line"><span>Random seed</span></span><input type="number" min="1" step="1" value="${state.seed}" data-seed /></label>
      <label class="field"><span class="field-line"><span>Price response assumption</span></span><select data-sensitivity><option value="weak" ${state.sensitivity==="weak"?"selected":""}>Weak</option><option value="medium" ${state.sensitivity==="medium"?"selected":""}>Medium</option><option value="strong" ${state.sensitivity==="strong"?"selected":""}>Strong</option></select></label>
      <label class="switch"><input type="checkbox" data-dynamic ${state.dynamic?"checked":""}/> Dynamic recommendation</label>
    </div>
  </section>`;
}

function dashboardPage() {
  const r = calculate();
  const simulatedFillProbability = Math.max(.05, Math.min(.9, .1 + .12 * state.market.applicationsPerJob));
  const estimatedTimeToHire = 1 / simulatedFillProbability;
  const history = state.history.length ? state.history : [{ hour:0, pressure:r.adjustedPressure, rate:r.recommendedRate, jobs:state.market.activeJobs, supply:state.market.availableFreelancers, multiplier:r.marketMultiplier }];
  return shell(`${hero("Live synthetic market", "Marketplace dashboard", "Control a category-level market and see how a bounded, explainable recommendation responds.", `<button class="btn ${state.running ? "" : "btn-dark"}" data-action="toggle-run">${state.running ? "❚❚ Pause" : "▶ Run simulation"}</button><button class="btn" data-action="step">Step +1h</button>`)}
    <section class="grid grid-4">
      ${metric("Recommended hourly rate", money(r.recommendedRate), `${money(state.market.baseRate)} base · ${titleCase(state.market.urgency)}`, true)}
      ${metric("Adjusted pressure", fmt(r.adjustedPressure,3), r.marketStatus)}
      ${metric("Market multiplier", `×${fmt(r.marketMultiplier,3)}`, `Raw ×${fmt(r.rawMarketMultiplier,2)} · smoothed`)}
      ${metric("Confidence", pct(r.confidence), `Category cap ×${fmt(r.confidenceCap,2)}`)}
    </section>
    <div class="layout" style="margin-top:20px">${controlPanel()}<div class="grid">
      <section class="card card-pad"><div class="card-head"><div><h3>Market trajectory</h3><p>Adjusted pressure and market multiplier across simulated hours.</p></div><div class="toolbar"><select data-speed aria-label="Simulation speed"><option value="1" ${state.speed===1?"selected":""}>1× speed</option><option value="2" ${state.speed===2?"selected":""}>2× speed</option><option value="4" ${state.speed===4?"selected":""}>4× speed</option></select></div></div><div class="chart-wrap">${makeChart(history,[{key:"pressure",label:"Adjusted pressure"},{key:"multiplier",label:"Market multiplier"}])}</div></section>
      <section class="card card-pad"><div class="card-head"><div><h3>Marketplace balance</h3><p>Active jobs and available qualified freelancers.</p></div></div><div class="chart-wrap">${makeChart(history,[{key:"jobs",label:"Active jobs"},{key:"supply",label:"Available freelancers"}],{yMin:0})}</div></section>
      <section class="grid grid-3">${metric("Demand / supply", fmt(r.demandSupplyRatio,2), `${state.market.activeJobs} jobs / ${state.market.availableFreelancers} freelancers`)}${metric("Estimated fill rate", pct(simulatedFillProbability), "Synthetic response assumption")}${metric("Estimated time to hire", `${fmt(estimatedTimeToHire,1)}h`, `${fmt(state.market.applicationsPerJob,1)} applications per job`)}</section>
      <div class="explanation"><div class="explanation-icon">i</div><div><h3>Why this changed</h3><p>${explainRecommendation(r, state.market.categoryName)}</p><div class="reason-row">${r.reasonCodes.map(code=>`<span class="reason">${code}</span>`).join("")}</div></div></div>
    </div></div>`);
}

function postJobPage() {
  const r = calculate();
  const low = Math.round(r.recommendedRate * .97), high = Math.round(r.recommendedRate * 1.03);
  return shell(`${hero("Client experience", "Post a test job", "See the exact recommendation and explanation a client could receive. Recommendations remain optional.")}
    <div class="grid grid-2">
      <section class="card card-pad"><div class="card-head"><div><h2>Job details</h2><p>No job is published from this simulator.</p></div></div><div class="controls">
        <label class="field"><span class="field-line"><span>Job title</span></span><input type="text" value="Senior React Native developer" /></label>
        <label class="field"><span class="field-line"><span>Category</span></span><select><option>Technology / Mobile Development / React Native</option><option>Technology / Web Development</option><option>Design / Product Design</option><option>Legal / Contract Review</option></select></label>
        <div class="grid grid-2"><label class="field"><span class="field-line"><span>Base hourly rate</span></span><input type="number" min="1" value="${state.market.baseRate}" data-market="baseRate" /></label><label class="field"><span class="field-line"><span>Start date</span></span><select data-market="urgency">${Object.keys(state.config.urgency).map(u=>`<option value="${u}" ${state.market.urgency===u?"selected":""}>${titleCase(u)}</option>`).join("")}</select></label></div>
        <label class="field"><span class="field-line"><span>Scope summary</span></span><input type="text" value="Ship a production-ready mobile feature and support release." /></label>
        <button class="btn btn-dark" data-action="generate">Generate recommendation</button>
      </div></section>
      <section class="card card-pad"><div class="card-head"><div><h2>Recommended range</h2><p>Based on current category conditions</p></div><span class="badge">${r.marketStatus}</span></div><div class="result-rate">HKD ${low}–${high}<span> / hour</span></div><div class="range-band"><span class="range-marker"></span></div><div style="display:flex;justify-content:space-between;color:var(--muted);font-size:10px"><span>${money(state.market.baseRate)} base</span><span>${money(r.recommendedRate)} midpoint</span><span>15% hard cap</span></div>
        <div class="explanation"><div class="explanation-icon">i</div><div><h3>Current freelancer availability: ${r.adjustedPressure >= 1.5 ? "Limited" : "Healthy"}</h3><p>${explainRecommendation(r, state.market.categoryName)}</p></div></div>
        <div class="formula" style="margin-top:18px">${money(state.market.baseRate)} × <strong>${fmt(r.marketMultiplier,3)}</strong> market × <strong>${fmt(r.urgencyMultiplier,2)}</strong> urgency = <strong>${money(r.recommendedRate)}</strong></div>
        <div class="toolbar" style="margin-top:18px"><button class="btn btn-primary" data-action="accept">Use recommended midpoint</button><button class="btn" data-action="override">Keep base rate</button></div>
      </section>
    </div>`);
}

function explorerPage() {
  const r = calculate();
  const selectedParent = taxonomy.find(t => t.children.includes(state.selectedMarket)) || taxonomy[0];
  const pressurePos = Math.min(100, Math.max(0, r.adjustedPressure / 2.5 * 100));
  return shell(`${hero("Hierarchy & fallback", "Market explorer", "Inspect how subcategory pressure is blended with its parent when data is sparse.")}
    <div class="layout"><section class="card card-pad"><div class="card-head"><div><h3>Category hierarchy</h3><p>Select a market to inspect.</p></div></div><ul class="tree">${taxonomy.map(parent=>`<li><strong>${parent.name}</strong><span>${fmt(parent.pressure,2)}</span></li>${parent.children.map(child=>`<li class="child ${state.selectedMarket===child?"selected":""}" data-market-select="${child}"><span>${child}</span><span>${child==="Mobile Development"?"1.30":"—"}</span></li>`).join("")}`).join("")}</ul></section>
    <div class="grid"><section class="card card-pad"><div class="card-head"><div><p class="eyebrow">${selectedParent.name} / ${state.selectedMarket}</p><h2>${state.selectedMarket}</h2></div><span class="badge">${r.marketStatus}</span></div>
      <div class="grid grid-3">${metric("Raw pressure",fmt(r.rawPressure,3),"Local market signal")}${metric("Parent pressure",fmt(state.market.parentPressure,2),selectedParent.name)}${metric("Blended pressure",fmt(r.adjustedPressure,3),`${pct(r.confidence)} local weight`,true)}</div>
      <div class="pressure-track"><span class="pressure-pin" style="left:${pressurePos}%"></span></div>
      <div class="formula">Adjusted pressure = <strong>${pct(r.confidence)}</strong> × ${fmt(r.rawPressure,3)} local + <strong>${pct(1-r.confidence)}</strong> × ${fmt(state.market.parentPressure,2)} parent = <strong>${fmt(r.adjustedPressure,3)}</strong></div>
    </section>
    <section class="card card-pad"><div class="card-head"><div><h3>Fallback logic</h3><p>Confidence determines how much a subcategory can diverge.</p></div></div><table><thead><tr><th>Confidence</th><th>Category weight</th><th class="numeric">Maximum multiplier</th></tr></thead><tbody><tr><td>Below 30%</td><td>Mostly parent-backed</td><td class="numeric">1.00</td></tr><tr><td>30–60%</td><td>Partial local signal</td><td class="numeric">1.05</td></tr><tr><td>60% or above</td><td>Strong local signal</td><td class="numeric">1.10</td></tr></tbody></table></section></div></div>`);
}

function comparisonRows(exp) {
  const rows = [
    ["Job fill rate", pct(exp.control.metrics.fillRate,1), pct(exp.treatment.metrics.fillRate,1), exp.treatment.metrics.fillRate-exp.control.metrics.fillRate, "pct"],
    ["Time to hire", `${fmt(exp.control.metrics.timeToHire,1)}h`, `${fmt(exp.treatment.metrics.timeToHire,1)}h`, exp.control.metrics.timeToHire-exp.treatment.metrics.timeToHire, "hours"],
    ["Applications / job", fmt(exp.control.metrics.applications,2), fmt(exp.treatment.metrics.applications,2), exp.treatment.metrics.applications-exp.control.metrics.applications, "num"],
    ["Average client rate", money(exp.control.metrics.averageRate), money(exp.treatment.metrics.averageRate), exp.treatment.metrics.averageRate-exp.control.metrics.averageRate, "money"],
    ["Freelancer earnings", money(exp.control.metrics.earnings), money(exp.treatment.metrics.earnings), exp.treatment.metrics.earnings-exp.control.metrics.earnings, "money"],
    ["Rate volatility", money(exp.control.metrics.volatility), money(exp.treatment.metrics.volatility), exp.treatment.metrics.volatility-exp.control.metrics.volatility, "money"],
  ];
  return rows.map(([label,c,t,d,type])=>`<tr><td>${label}</td><td class="numeric">${c}</td><td class="numeric">${t}</td><td class="numeric ${d>=0?"delta-up":"delta-down"}">${d>=0?"+":""}${type==="pct"?pct(d,1):type==="money"?money(d):fmt(d,2)}</td></tr>`).join("");
}

function experimentsPage() {
  const exp = state.experiment || runExperiment(applyScenario(createMarket(), state.scenario), { seed:state.seed, config:state.config, sensitivity:state.sensitivity });
  state.experiment = exp;
  const chartData = exp.control.history.map((row,i)=>({hour:row.hour,staticRate:row.rate,dynamicRate:exp.treatment.history[i].rate}));
  return shell(`${hero("Policy experiment", "Static vs dynamic", "Run both policies against identical synthetic conditions and the same deterministic random seed.", `<button class="btn btn-dark" data-action="run-experiment">↻ Run experiment</button><button class="btn" data-action="download-csv">↓ CSV</button><button class="btn" data-action="download-experiment">↓ JSON</button>`)}
    <div class="synthetic">These results are synthetic simulation outputs for sensitivity testing. They are not predictions of actual Slasher Pro business performance.</div>
    <section class="card card-pad" style="margin-top:18px"><div class="card-head"><div><h3>Experiment setup</h3><p>Both policies receive the same event stream.</p></div></div><div class="config-grid"><label class="field"><span class="field-line"><span>Scenario</span></span><select data-scenario>${Object.entries(SCENARIOS).map(([k,s])=>`<option value="${k}" ${state.scenario===k?"selected":""}>${s.label}</option>`).join("")}</select></label><label class="field"><span class="field-line"><span>Random seed</span></span><input type="number" data-seed value="${state.seed}" /></label><label class="field"><span class="field-line"><span>Price response</span></span><select data-sensitivity><option value="weak" ${state.sensitivity==="weak"?"selected":""}>Weak</option><option value="medium" ${state.sensitivity==="medium"?"selected":""}>Medium</option><option value="strong" ${state.sensitivity==="strong"?"selected":""}>Strong</option></select></label></div></section>
    <div class="grid grid-2" style="margin-top:18px"><section class="card card-pad"><div class="card-head"><div><h3>Rate trajectory</h3><p>72 simulated hours · seed ${state.seed}</p></div></div>${makeChart(chartData,[{key:"dynamicRate",label:"Dynamic rate"},{key:"staticRate",label:"Static rate"}])}</section><section class="card card-pad"><div class="card-head"><div><h3>Outcome comparison</h3><p>Treatment delta against static control.</p></div></div><div class="table-wrap"><table><thead><tr><th>Metric</th><th class="numeric">Static</th><th class="numeric">Dynamic</th><th class="numeric">Delta</th></tr></thead><tbody>${comparisonRows(exp)}</tbody></table></div></section></div>`);
}

function configurationPage() {
  const c = state.config;
  const input = (key,label,value,step=.01) => `<label class="field"><span class="field-line"><span>${label}</span></span><input type="number" step="${step}" data-config="${key}" value="${value}" /></label>`;
  return shell(`${hero("Model controls", "Configuration", "Tune business parameters without changing pricing-engine code.", `<button class="btn" data-action="reset-config">Reset defaults</button><button class="btn btn-dark" data-action="save-config">Save configuration</button>`)}
    <div class="grid grid-2"><section class="card card-pad"><div class="config-section"><div class="card-head"><div><h3>Targets & smoothing</h3><p>Evidence targets and update behavior.</p></div></div><div class="config-grid">${input("targetApplications","Target applications / job",c.targetApplications,.1)}${input("targetJobs","Target active jobs",c.targetJobs,1)}${input("targetFreelancers","Target freelancers",c.targetFreelancers,1)}${input("smoothingWeight","New signal weight",c.smoothingWeight,.05)}</div></div>
      <div class="config-section"><div class="card-head"><div><h3>Guardrails</h3><p>Hard launch limits.</p></div></div><div class="config-grid">${input("totalCap","Total recommendation cap",c.totalCap,.01)}${input("applicationFactorMin","Application factor floor",c.applicationFactorMin,.05)}${input("applicationFactorMax","Application factor cap",c.applicationFactorMax,.05)}</div></div>
      <div class="synthetic">Launch policy: no downward market adjustment, category-specific surge disabled below 30% confidence, total increase capped at 15%.</div></section>
      <section class="card card-pad"><div class="card-head"><div><h3>Audit log</h3><p>Recent recommendation and configuration events.</p></div><button class="btn btn-sm" data-action="clear-audit">Clear</button></div><div class="audit">${state.audits.length?state.audits.map(a=>`<div class="audit-row"><time>${a.time}</time><span>${titleCase(a.type)}</span><strong>${money(a.rate)}</strong></div>`).join(""):'<div class="empty">No events logged yet.</div>'}</div></section></div>`);
}

function render() {
  const pages = { dashboard:dashboardPage, "post-job":postJobPage, explorer:explorerPage, experiments:experimentsPage, configuration:configurationPage };
  app.innerHTML = pages[state.page]();
}

function recordHistory(result) {
  state.history.push({ hour:state.hour, pressure:result.adjustedPressure, multiplier:result.marketMultiplier,
    rate:result.recommendedRate, jobs:state.market.activeJobs, supply:state.market.availableFreelancers });
  state.history = state.history.slice(-96);
}

function stepSimulation() {
  const random = state._random || (state._random = mulberry32(state.seed));
  const step = simulateStep(state.market, { config:state.config, random, dynamic:state.dynamic, sensitivity:state.sensitivity });
  state.market = step.market;
  state.hour += 1;
  recordHistory(step.result);
  logAudit("simulation_step", step.result);
}

function startTimer() {
  clearInterval(state.timer);
  if (!state.running) return;
  state.timer = setInterval(() => { stepSimulation(); if (state.page === "dashboard") render(); }, 1200 / state.speed);
}

function toast(message) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div"); el.className="toast"; el.textContent=message; document.body.append(el);
  setTimeout(()=>el.remove(),2200);
}

function download(filename, content, type="application/json") {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement("a"); link.href=url; link.download=filename; link.click(); URL.revokeObjectURL(url);
}

app.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-nav]");
  if (nav) { state.page=nav.dataset.nav; render(); return; }
  const select = event.target.closest("[data-market-select]");
  if (select) { state.selectedMarket=select.dataset.marketSelect; render(); return; }
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  if (action === "toggle-run") { state.running=!state.running; startTimer(); render(); }
  if (action === "step") { stepSimulation(); render(); }
  if (action === "reset") { state.scenario="balanced"; state.market=applyScenario(createMarket({urgency:"normal"}),"balanced"); state.history=[]; state.hour=0; state.running=false; state._random=null; clearInterval(state.timer); logAudit("market_reset"); render(); }
  if (action === "generate") { logAudit("recommendation_generated"); render(); toast("Recommendation refreshed"); }
  if (action === "accept") { logAudit("recommendation_accepted"); toast("Recommended midpoint selected"); }
  if (action === "override") { logAudit("recommendation_overridden"); toast("Base rate retained"); }
  if (action === "run-experiment") { state.experiment=runExperiment(applyScenario(createMarket(),state.scenario),{seed:state.seed,config:state.config,sensitivity:state.sensitivity}); logAudit("experiment_run"); render(); toast("Experiment complete"); }
  if (action === "download-csv") download("slasher-pricing-experiment.csv",toCsv(state.experiment),"text/csv");
  if (action === "download-experiment") download("slasher-pricing-experiment.json",JSON.stringify(state.experiment,null,2));
  if (action === "download-audit") download("slasher-pricing-audit.json",JSON.stringify({modelVersion:"1.0",events:state.audits},null,2));
  if (action === "reset-config") { state.config=deepCopy(DEFAULT_CONFIG); state.experiment=null; render(); }
  if (action === "save-config") { logAudit("configuration_saved"); state.experiment=null; toast("Configuration saved locally"); render(); }
  if (action === "clear-audit") { state.audits=[]; render(); }
});

app.addEventListener("input", (event) => {
  const marketKey = event.target.dataset.market;
  if (marketKey) {
    state.market[marketKey]=marketKey==="urgency"?event.target.value:Number(event.target.value);
    const equilibriumKey = { activeJobs:"equilibriumJobs", availableFreelancers:"equilibriumFreelancers", applicationsPerJob:"baselineApplications" }[marketKey];
    if (equilibriumKey) state.market[equilibriumKey] = state.market[marketKey];
    state.history=[]; logAudit("recommendation_generated"); render();
  }
  const configKey = event.target.dataset.config;
  if (configKey) state.config[configKey]=Number(event.target.value);
  if (event.target.matches("[data-seed]")) { state.seed=Number(event.target.value)||1; state.experiment=null; }
});

app.addEventListener("change", (event) => {
  if (event.target.matches("[data-scenario]")) { state.scenario=event.target.value; state.market=applyScenario(state.market,state.scenario); state.history=[]; state.hour=0; state.experiment=null; logAudit("scenario_changed"); render(); }
  if (event.target.matches("[data-speed]")) { state.speed=Number(event.target.value); startTimer(); render(); }
  if (event.target.matches("[data-dynamic]")) { state.dynamic=event.target.checked; render(); }
  if (event.target.matches("[data-sensitivity]")) { state.sensitivity=event.target.value; state.experiment=null; }
});

logAudit("application_started");
recordHistory(calculate());
render();
