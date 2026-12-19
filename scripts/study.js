// Submit matched runs to the workers. A seed that never develops a mat
// stays in the report, but is excluded from the exposed-pair comparison.
const { setTimeout: delay } = require('node:timers/promises');
const endpoint = process.argv[2] || 'http://127.0.0.1:18787';
async function get(path, options) {
  const r = await fetch(endpoint + '/api/' + path, options);
  if (!r.ok) throw Error('Study request failed ' + r.status);
  return r.json();
}
async function study() {
  const settings = { seed: 814, count: 100, ticks: 210 };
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
  const index = new Map(data.results.map((row) => [row.seed + '/' + row.treatment, row]));
  if (index.size !== total) throw Error('Duplicate observation');
  const summary = {};
  for (const group of ['inlet', 'scramble']) {
    const rows = data.results.filter((r) => r.applied && r.treatment === group);
    const compared = rows.map((row) => [row, index.get(row.seed + '/control')]);
    summary[group] = {
      exposed: rows.length,
      changedColonyCounts: compared.filter(([a, b]) => a.mat !== b.mat).length,
      changedHouseholdCounts: compared.filter(([a, b]) => a.population !== b.population).length,
      withGardens: rows.filter((r) => r.gardens > 0).length,
      controlsWithGardens: compared.filter(([, b]) => b.gardens > 0).length,
    };
  }
  console.log(
    JSON.stringify(
      {
        settings,
        id,
        workers: [...new Set(data.results.map((r) => r.owner))],
        summary,
        results: data.results.sort((a, b) => a.seed - b.seed || a.treatment.localeCompare(b.treatment)),
      },
      null,
      2,
    ),
  );
}
study().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
