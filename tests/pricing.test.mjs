import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG, recommend } from "../src/pricing.js";
import { aggregateMarket, isActiveJob, isAvailableFreelancer } from "../src/aggregation.js";
import { applyScenario, createMarket, mulberry32, runExperiment, simulateStep } from "../src/simulation.js";

const market = (overrides={}) => createMarket({ urgency:"normal", ...overrides });

test("balanced market produces multiplier near 1.00", () => {
  const result = recommend(150, market({activeJobs:20,availableFreelancers:20,applicationsPerJob:5,parentPressure:1,previousMultiplier:1}), "normal");
  assert.equal(result.marketMultiplier, 1);
});

test("demand spike and supply shortage raise pressure", () => {
  const balanced = recommend(150, market({activeJobs:20,availableFreelancers:20,applicationsPerJob:5}), "normal");
  const spike = recommend(150, market({activeJobs:50,availableFreelancers:20,applicationsPerJob:2}), "normal");
  const shortage = recommend(150, market({activeJobs:20,availableFreelancers:8,applicationsPerJob:2}), "normal");
  assert.ok(spike.adjustedPressure > balanced.adjustedPressure);
  assert.ok(shortage.adjustedPressure > balanced.adjustedPressure);
  assert.ok(spike.marketMultiplier > balanced.marketMultiplier);
});

test("confidence below 0.30 prevents category-specific surge", () => {
  const result = recommend(150, market({activeJobs:2,availableFreelancers:1,applicationsPerJob:.2,parentPressure:2.5}), "normal");
  assert.ok(result.confidence < .3);
  assert.equal(result.rawMarketMultiplier, 1);
});

test("niche category pressure is blended toward parent", () => {
  const result = recommend(150, market({activeJobs:4,availableFreelancers:2,applicationsPerJob:1,parentPressure:1.25}), "normal");
  assert.ok(result.adjustedPressure < result.rawPressure);
  assert.ok(result.adjustedPressure > 1.25);
});

test("market and total multipliers respect hard caps", () => {
  const result = recommend(150, market({activeJobs:200,availableFreelancers:1,applicationsPerJob:.1,parentPressure:3,previousMultiplier:1.1}), "immediate");
  assert.ok(result.marketMultiplier <= 1.1);
  assert.ok(result.recommendedRate <= 150 * 1.15);
});

test("smoothing prevents a large one-step multiplier jump", () => {
  const result = recommend(150, market({activeJobs:100,availableFreelancers:10,applicationsPerJob:1,parentPressure:3,previousMultiplier:1}), "normal");
  assert.equal(result.rawMarketMultiplier, 1.1);
  assert.ok(result.marketMultiplier < 1.03);
});

test("invalid market input is rejected", () => {
  assert.throws(() => recommend(0, market(), "normal"), RangeError);
  assert.throws(() => recommend(150, market({activeJobs:-1}), "normal"), RangeError);
});

test("filled, expired and spam jobs do not count as active demand", () => {
  const now = new Date("2026-07-16T12:00:00Z");
  const valid = {id:1,status:"open",createdAt:"2026-07-15T12:00:00Z"};
  assert.equal(isActiveJob(valid,now),true);
  assert.equal(isActiveJob({...valid,isFilled:true},now),false);
  assert.equal(isActiveJob({...valid,isSpam:true},now),false);
  assert.equal(isActiveJob({...valid,createdAt:"2026-06-01T00:00:00Z"},now),false);
});

test("inactive freelancers do not count as available supply", () => {
  const now = new Date("2026-07-16T12:00:00Z");
  const valid = {lastActiveAt:"2026-07-10T12:00:00Z",profileCompletion:.8,available:true,capacity:1};
  assert.equal(isAvailableFreelancer(valid,now),true);
  assert.equal(isAvailableFreelancer({...valid,lastActiveAt:"2026-05-01T00:00:00Z"},now),false);
  assert.equal(isAvailableFreelancer({...valid,profileCompletion:.6},now),false);
});

test("aggregation counts only eligible marketplace records", () => {
  const now = new Date("2026-07-16T12:00:00Z");
  const jobs = [{id:"a",status:"open",createdAt:"2026-07-15T00:00:00Z"},{id:"b",status:"open",createdAt:"2026-07-15T00:00:00Z",isSpam:true}];
  const freelancers = [{lastActiveAt:"2026-07-10T00:00:00Z",profileCompletion:.9,available:true,capacity:1}];
  const applications = [{jobId:"a",qualified:true},{jobId:"b",qualified:true}];
  assert.deepEqual(aggregateMarket(jobs,freelancers,applications,now),{activeJobs:1,availableFreelancers:1,applicationsPerJob:1});
});

test("identical seeds reproduce identical simulation runs", () => {
  const initial = applyScenario(createMarket(),"demand_spike");
  const a = runExperiment(initial,{hours:24,seed:99,config:DEFAULT_CONFIG});
  const b = runExperiment(initial,{hours:24,seed:99,config:DEFAULT_CONFIG});
  assert.deepEqual(a,b);
});

test("balanced scenario remains centered instead of accumulating scarcity", () => {
  let current = applyScenario(createMarket({urgency:"normal"}),"balanced");
  const random = mulberry32(42);
  const multipliers = [];
  for (let hour = 0; hour < 240; hour += 1) {
    const step = simulateStep(current,{random,dynamic:true,sensitivity:"medium",config:DEFAULT_CONFIG});
    current = step.market;
    multipliers.push(step.result.marketMultiplier);
  }
  const averageMultiplier = multipliers.reduce((sum,value)=>sum+value,0)/multipliers.length;
  assert.ok(Math.abs(current.activeJobs-20) <= 4, `jobs drifted to ${current.activeJobs}`);
  assert.ok(Math.abs(current.availableFreelancers-20) <= 4, `supply drifted to ${current.availableFreelancers}`);
  assert.ok(averageMultiplier < 1.02, `average multiplier rose to ${averageMultiplier}`);
});

test("balanced preset starts at the base rate with no urgency premium", () => {
  const balanced = applyScenario(createMarket(),"balanced");
  const result = recommend(balanced.baseRate,balanced,balanced.urgency,DEFAULT_CONFIG);
  assert.equal(balanced.urgency,"normal");
  assert.equal(result.recommendedRate,balanced.baseRate);
});
