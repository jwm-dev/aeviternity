// Submit matched runs to workers for Aeviternity 5 treatments.
// Retains sterile, lifeless, and uneventful seeds and reports physical age alongside outcomes.
const { setTimeout: delay } = require('node:timers/promises');
const endpoint = process.argv[2] || 'http://127.0.0.1:18787';

async function get(path, options) {
  const r = await fetch(endpoint + '/api/' + path, options);
  if (!r.ok) throw Error('Study request failed ' + r.status);
  return r.json();
}

async function study() {
  const settings = { seed: 814, count: 20, ticks: 550 };
  const { id, total } = await get('study', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  console.error('Study', id, 'expects', total, 'results');
  let data;
  for (let i = 0; i < 240; i++) {
    await delay(2000);
    data = await get('studies/' + id);
    if (i % 5 === 0) console.error(data.done, '/', total);
    if (data.done === total) break;
  }
  if (data.done !== total) throw Error('Incomplete study ' + id);
  const byGroup = {};
  for (const r of data.results) {
    (byGroup[r.treatment] ??= []).push(r);
  }
  const median = (arr) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : null;
  };
  const summary = {};
  for (const [group, rows] of Object.entries(byGroup)) {
    summary[group] = {
      total: rows.length,
      applied: rows.filter((r) => r.applied).length,
      medianAgeGyr: Number(((median(rows.map((r) => r.year)) || 0) / 1e9).toFixed(2)),
      withLife: rows.filter((r) => r.everLived).length,
      withMantling: rows.filter((r) => r.mantle?.allEarned).length,
      deadCenter: rows.filter((r) => r.mantle?.deadCenter).length,
    };
  }
  console.log(JSON.stringify({ settings, id, summary, results: data.results }, null, 2));
}

study().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
