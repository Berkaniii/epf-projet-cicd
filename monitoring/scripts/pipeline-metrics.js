const OWNER = "Berkaniii";
const REPO = "epf-projet-cicd";

async function fetchJson(url) {
  const headers = { "User-Agent": "epf-pipeline-metrics" };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Erreur API GitHub (${res.status}) sur ${url}`);
  }
  return res.json();
}

function percentile(sortedArr, p) {
  if (sortedArr.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sortedArr.length) - 1;
  return sortedArr[Math.max(0, idx)];
}

async function main() {
  // 1. Récupérer les 50 derniers runs du workflow CI
  const ciData = await fetchJson(
    `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/ci.yml/runs?per_page=50`
  );
  const runs = ciData.workflow_runs || [];

  const durations = [];
  let totalFinished = 0;
  let failedCount = 0;

  for (const run of runs) {
    if (!run.conclusion) continue; // ignore les runs en cours
    totalFinished++;
    if (run.conclusion === "failure") {
      failedCount++;
    }
    const start = new Date(run.created_at).getTime();
    const end = new Date(run.updated_at).getTime();
    const durationSec = Math.max(0, (end - start) / 1000);
    durations.push(durationSec);
  }

  durations.sort((a, b) => a - b);

  const median = percentile(durations, 50);
  const p95 = percentile(durations, 95);
  const failureRate = totalFinished > 0 ? ((failedCount / totalFinished) * 100).toFixed(1) : 0;

  // 2. Récupérer les runs réussis du workflow Release
  let releaseCount = 0;
  try {
    const relData = await fetchJson(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/release.yml/runs?per_page=50`
    );
    releaseCount = (relData.workflow_runs || []).filter(
      (r) => r.conclusion === "success"
    ).length;
  } catch {
    // Si le fichier s'appelle cd.yml ou n'a pas encore tourné
    releaseCount = 0;
  }

  console.log(`=== Métriques Pipeline (${OWNER}/${REPO}) ===`);
  console.log(`Runs CI analysés       : ${totalFinished}`);
  console.log(`Durée médiane (p50)    : ${median.toFixed(1)} s`);
  console.log(`Durée p95              : ${p95.toFixed(1)} s`);
  console.log(`Taux d'échec           : ${failureRate}% (${failedCount}/${totalFinished})`);
  console.log(`Versions publiées      : ${releaseCount}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});