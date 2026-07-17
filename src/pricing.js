export const DEFAULT_CONFIG = Object.freeze({
  targetApplications: 5,
  targetJobs: 20,
  targetFreelancers: 20,
  applicationFactorMin: 0.75,
  applicationFactorMax: 1.5,
  smoothingWeight: 0.25,
  totalCap: 1.15,
  pressureBands: [1.2, 1.5, 2.0],
  pressureMultipliers: [1.0, 1.03, 1.07, 1.1],
  confidenceBands: [0.3, 0.6],
  confidenceCaps: [1.0, 1.05, 1.1],
  urgency: {
    flexible: 1,
    normal: 1,
    within_7_days: 1.02,
    within_3_days: 1.04,
    immediate: 1.06,
  },
});

export function clamp(value, low, high) {
  return Math.max(low, Math.min(value, high));
}

export function validateMarket(market) {
  const numeric = [
    "activeJobs", "availableFreelancers", "applicationsPerJob",
    "completedMatches", "parentPressure", "previousMultiplier", "baseRate",
  ];
  for (const field of numeric) {
    if (!Number.isFinite(Number(market[field]))) throw new TypeError(`${field} must be a finite number`);
  }
  if (market.activeJobs < 0 || market.availableFreelancers < 0 || market.applicationsPerJob < 0 || market.baseRate <= 0) {
    throw new RangeError("Jobs, supply and applications cannot be negative, and base rate must be positive");
  }
}

export function confidenceScore(jobs, freelancers, config = DEFAULT_CONFIG) {
  const jobConfidence = Math.min(jobs / config.targetJobs, 1);
  const supplyConfidence = Math.min(freelancers / config.targetFreelancers, 1);
  return 0.5 * jobConfidence + 0.5 * supplyConfidence;
}

export function marketStatus(pressure, config = DEFAULT_CONFIG) {
  const [elevated, high, severe] = config.pressureBands;
  if (pressure < elevated) return { key: "balanced", label: "Balanced" };
  if (pressure < high) return { key: "elevated_demand", label: "Elevated demand" };
  if (pressure < severe) return { key: "high_demand", label: "High demand" };
  return { key: "severe_shortage", label: "Severe shortage" };
}

export function pressureMultiplier(pressure, config = DEFAULT_CONFIG) {
  const [a, b, c] = config.pressureBands;
  const [m0, m1, m2, m3] = config.pressureMultipliers;
  if (pressure < a) return m0;
  if (pressure < b) return m1;
  if (pressure < c) return m2;
  return m3;
}

export function confidenceCap(confidence, config = DEFAULT_CONFIG) {
  if (confidence < config.confidenceBands[0]) return config.confidenceCaps[0];
  if (confidence < config.confidenceBands[1]) return config.confidenceCaps[1];
  return config.confidenceCaps[2];
}

export function recommend(baseRate, market, urgency = "normal", config = DEFAULT_CONFIG) {
  const input = { ...market, baseRate };
  validateMarket(input);
  const demandSupplyRatio = market.activeJobs / Math.max(market.availableFreelancers, 1);
  const applicationFactor = clamp(
    config.targetApplications / Math.max(market.applicationsPerJob, 1),
    config.applicationFactorMin,
    config.applicationFactorMax,
  );
  const rawPressure = demandSupplyRatio * applicationFactor;
  const confidence = confidenceScore(market.activeJobs, market.availableFreelancers, config);
  const adjustedPressure = confidence * rawPressure + (1 - confidence) * market.parentPressure;
  const cap = confidenceCap(confidence, config);
  const rawMarketMultiplier = Math.min(pressureMultiplier(adjustedPressure, config), cap);
  const publishedMultiplier = config.smoothingWeight * rawMarketMultiplier
    + (1 - config.smoothingWeight) * market.previousMultiplier;
  const urgencyMultiplier = config.urgency[urgency] ?? 1;
  const recommendedRate = Math.min(baseRate * publishedMultiplier * urgencyMultiplier, baseRate * config.totalCap);
  const status = marketStatus(adjustedPressure, config);
  const reasonCodes = [];
  if (market.activeJobs > market.availableFreelancers) reasonCodes.push("JOBS_EXCEED_AVAILABLE_FREELANCERS");
  if (market.applicationsPerJob < config.targetApplications) reasonCodes.push("APPLICATIONS_BELOW_TARGET");
  if (urgencyMultiplier > 1) reasonCodes.push("URGENT_START");
  if (confidence < config.confidenceBands[0]) reasonCodes.push("LOW_CONFIDENCE_PARENT_FALLBACK");
  if (rawMarketMultiplier === cap && pressureMultiplier(adjustedPressure, config) > cap) reasonCodes.push("CONFIDENCE_CAP_APPLIED");
  if (!reasonCodes.length) reasonCodes.push("MARKET_BALANCED");
  return {
    demandSupplyRatio, applicationFactor, rawPressure, confidence, adjustedPressure,
    confidenceCap: cap, rawMarketMultiplier, marketMultiplier: publishedMultiplier,
    urgencyMultiplier, recommendedRate, marketState: status.key, marketStatus: status.label,
    reasonCodes,
  };
}

export function explainRecommendation(result, marketName = "this market") {
  const clauses = [];
  if (result.reasonCodes.includes("APPLICATIONS_BELOW_TARGET")) clauses.push("qualified applications are below target");
  if (result.reasonCodes.includes("JOBS_EXCEED_AVAILABLE_FREELANCERS")) clauses.push("available freelancer capacity is limited");
  if (result.reasonCodes.includes("URGENT_START")) clauses.push("the role has an accelerated start date");
  if (!clauses.length) return `${marketName} is currently balanced, so the base rate remains appropriate.`;
  return `${marketName} is priced slightly higher because ${clauses.join(" and ")}. Guardrails and smoothing keep the recommendation bounded.`;
}
