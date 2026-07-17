import { clamp, recommend } from "./pricing.js";

export const SCENARIOS = {
  balanced: { label: "Balanced market", jobs: 20, freelancers: 20, apps: 5, parent: 1.15, description: "Demand and supply stay aligned." },
  demand_spike: { label: "Demand spike", jobs: 48, freelancers: 20, apps: 2.4, parent: 1.35, description: "Jobs more than double while supply holds." },
  supply_shortage: { label: "Supply shortage", jobs: 26, freelancers: 10, apps: 2.2, parent: 1.4, description: "Available freelancers fall by half." },
  high_supply: { label: "High supply", jobs: 18, freelancers: 42, apps: 8, parent: 1.05, description: "Supply expands without a wage reduction." },
  new_niche: { label: "New niche category", jobs: 4, freelancers: 1, apps: 1, parent: 1.28, description: "Extreme raw pressure is pulled toward the parent." },
  platform_growth: { label: "Platform growth", jobs: 200, freelancers: 180, apps: 4.6, parent: 1.2, description: "Both sides scale and confidence rises." },
  spam_attack: { label: "Spam demand attack", jobs: 20, freelancers: 20, apps: 5, parent: 1.15, spamJobs: 80, description: "Invalid jobs are excluded from demand." },
};

export function mulberry32(seed) {
  let value = seed >>> 0;
  return function random() {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createMarket(overrides = {}) {
  return {
    categoryId: "react_native", categoryName: "React Native", parentName: "Mobile Development",
    activeJobs: 20, availableFreelancers: 16, applicationsPerJob: 2.5,
    completedMatches: 9, parentPressure: 1.3, previousMultiplier: 1,
    equilibriumJobs: 20, equilibriumFreelancers: 16, baselineApplications: 2.5,
    baseRate: 150, urgency: "within_3_days", ...overrides,
  };
}

export function applyScenario(market, scenarioKey) {
  const scenario = SCENARIOS[scenarioKey] || SCENARIOS.balanced;
  return { ...market, activeJobs: scenario.jobs, availableFreelancers: scenario.freelancers,
    applicationsPerJob: scenario.apps, parentPressure: scenario.parent, previousMultiplier: 1,
    equilibriumJobs: scenario.jobs, equilibriumFreelancers: scenario.freelancers,
    baselineApplications: scenario.apps, urgency: "normal" };
}

export function simulateStep(market, { config, random = Math.random, dynamic = true, sensitivity = "medium" } = {}) {
  const result = recommend(market.baseRate, market, market.urgency, config);
  const strength = { weak: 0.8, medium: 2, strong: 3.2 }[sensitivity] || 2;
  const offeredRate = dynamic ? result.recommendedRate : market.baseRate;
  const premium = offeredRate / market.baseRate - 1;
  const equilibriumJobs = Math.max(market.equilibriumJobs ?? market.activeJobs, 0);
  const equilibriumSupply = Math.max(market.equilibriumFreelancers ?? market.availableFreelancers, 1);
  const baselineApplications = market.baselineApplications ?? market.applicationsPerJob;
  const simulatedApps = clamp(
    baselineApplications
      * (1 + strength * premium)
      * (market.availableFreelancers / equilibriumSupply)
      * Math.pow(Math.max(equilibriumJobs, 1) / Math.max(market.activeJobs, 1), 0.25),
    0.2, 12,
  );
  const fillProbability = clamp(0.1 + 0.12 * simulatedApps, 0.05, 0.9);
  const baselineFillProbability = clamp(0.1 + 0.12 * baselineApplications, 0.05, 0.9);
  const newJobs = random() < baselineFillProbability ? 1 : 0;
  const filledJobs = Math.min(market.activeJobs, random() < fillProbability ? 1 : 0);
  const projectedJobs = market.activeJobs + newJobs - filledJobs;
  const jobGap = equilibriumJobs - projectedJobs;
  const jobCorrection = random() < Math.min(Math.abs(jobGap) * 0.12, 0.75) ? Math.sign(jobGap) : 0;
  const nextJobs = Math.max(0, projectedJobs + jobCorrection);

  // A matched freelancer becomes temporarily unavailable, while another worker
  // returns or enters at the market's baseline completion rate. Mean reversion
  // keeps a preset centered on its declared supply level instead of creating an
  // artificial, permanent supply drain.
  const returningFreelancer = random() < baselineFillProbability ? 1 : 0;
  const projectedSupply = market.availableFreelancers + returningFreelancer - filledJobs;
  const supplyGap = equilibriumSupply - projectedSupply;
  const supplyCorrection = random() < Math.min(Math.abs(supplyGap) * 0.12, 0.75) ? Math.sign(supplyGap) : 0;
  const nextSupply = Math.max(1, projectedSupply + supplyCorrection);
  return {
    market: { ...market, activeJobs: nextJobs, availableFreelancers: nextSupply,
      applicationsPerJob: simulatedApps, completedMatches: market.completedMatches + filledJobs,
      previousMultiplier: result.marketMultiplier },
    result, filledJobs, newJobs, fillProbability, offeredRate,
  };
}

export function runExperiment(initial, { hours = 72, seed = 42, config, sensitivity = "medium" } = {}) {
  const runPolicy = (dynamic) => {
    let market = { ...initial, baselineFreelancers: initial.availableFreelancers };
    const random = mulberry32(seed);
    const history = [];
    let filled = 0;
    for (let hour = 0; hour <= hours; hour += 1) {
      const step = simulateStep(market, { config, random, dynamic, sensitivity });
      filled += step.filledJobs;
      market = step.market;
      history.push({ hour, jobs: market.activeJobs, supply: market.availableFreelancers,
        apps: market.applicationsPerJob, rate: step.offeredRate, pressure: step.result.adjustedPressure,
        multiplier: dynamic ? step.result.marketMultiplier : 1, filled: step.filledJobs });
    }
    const avg = (key) => history.reduce((sum, row) => sum + row[key], 0) / history.length;
    const avgRate = avg("rate");
    const variance = history.reduce((sum, row) => sum + (row.rate - avgRate) ** 2, 0) / history.length;
    return { dynamic, history, metrics: { fillRate: filled / Math.max(filled + market.activeJobs, 1),
      timeToHire: filled ? hours / filled : hours, applications: avg("apps"), averageRate: avgRate,
      earnings: filled * avgRate * 8, volatility: Math.sqrt(variance), filled } };
  };
  return { control: runPolicy(false), treatment: runPolicy(true), seed, hours, sensitivity };
}

export function toCsv(experiment) {
  const header = "policy,hour,active_jobs,available_freelancers,applications_per_job,rate,adjusted_pressure,multiplier,filled";
  const rows = [header];
  for (const [name, run] of [["static", experiment.control], ["dynamic", experiment.treatment]]) {
    for (const h of run.history) rows.push([name, h.hour, h.jobs, h.supply, h.apps.toFixed(3), h.rate.toFixed(2), h.pressure.toFixed(3), h.multiplier.toFixed(3), h.filled].join(","));
  }
  return rows.join("\n");
}
