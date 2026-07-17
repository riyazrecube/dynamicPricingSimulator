export function isActiveJob(job, now = new Date(), lookbackDays = 14) {
  const validStatus = job.status === "published" || job.status === "open";
  const cutoff = now.getTime() - lookbackDays * 86_400_000;
  return validStatus && !job.isSpam && !job.isFilled && !job.isTest && !job.isDuplicate
    && new Date(job.createdAt).getTime() >= cutoff && job.visible !== false;
}

export function isAvailableFreelancer(freelancer, now = new Date(), activeDays = 30) {
  const cutoff = now.getTime() - activeDays * 86_400_000;
  return new Date(freelancer.lastActiveAt).getTime() >= cutoff
    && freelancer.profileCompletion >= 0.7
    && freelancer.available === true
    && freelancer.capacity > 0
    && freelancer.eligible !== false;
}

export function aggregateMarket(jobs, freelancers, applications, now = new Date()) {
  const active = jobs.filter(job => isActiveJob(job, now));
  const available = freelancers.filter(person => isAvailableFreelancer(person, now));
  const activeIds = new Set(active.map(job => job.id));
  const qualifiedApplications = applications.filter(app => activeIds.has(app.jobId) && app.qualified);
  return {
    activeJobs: active.length,
    availableFreelancers: available.length,
    applicationsPerJob: qualifiedApplications.length / Math.max(active.length, 1),
  };
}
