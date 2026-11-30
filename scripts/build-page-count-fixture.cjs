/**
 * Build the committed page-count fixture from a measurement sweep.
 *
 * ## Why this is a script and not a hand-edited file
 *
 * `tests/fixtures/measured-page-counts.json` is the REAL page count of
 * every measured content shape. The estimator's accuracy test asserts
 * against it, so if the fixture is ever edited by hand — or left stale
 * while the templates change — the test would be measuring the wrong
 * thing and would still pass.
 *
 * The fixture therefore has exactly one source: the sweep's
 * `results.json`.
 *
 * ## Usage
 *
 *   node scripts/measure-page-counts.cjs --content=minimal --fresh
 *   node scripts/build-page-count-fixture.cjs
 *
 * The second command reads `output/pc-minimal/results.json` and writes
 * `tests/fixtures/measured-page-counts.json`.
 */
const fs = require('node:fs');
const path = require('node:path');

const RESULTS = path.resolve(
  process.argv[2] ?? 'output/pc-minimal/results.json'
);
const OUT = path.resolve(
  process.argv[3] ?? 'tests/fixtures/measured-page-counts.json'
);

if (!fs.existsSync(RESULTS)) {
  console.error(
    `No measurements found at ${RESULTS}.\n` +
      'Run: node scripts/measure-page-counts.cjs --content=minimal --fresh'
  );
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(RESULTS, 'utf8'));
const results = raw.results ?? [];
if (!results.length) {
  console.error(`${RESULTS} holds no results.`);
  process.exit(1);
}

/**
 * The expected shape: every template x setting x roles x bullets
 * combination. A missing combination means the sweep did not finish,
 * and a partial fixture would silently narrow the accuracy test.
 */
const byKey = new Map(results.map((r) => [
  `${r.template}|${r.setting}|${r.roles}|${r.bullets}`,
  r.pages
]));

const templates = [...new Set(results.map((r) => r.template))].sort();
const settings = [...new Set(results.map((r) => r.setting))].sort();
const roleCounts = [...new Set(results.map((r) => r.roles))].sort((a, b) => a - b);
const bulletCounts = [...new Set(results.map((r) => r.bullets))].sort((a, b) => a - b);

const missing = [];
for (const template of templates) {
  for (const setting of settings) {
    for (const roles of roleCounts) {
      for (const bullets of bulletCounts) {
        const key = `${template}|${setting}|${roles}|${bullets}`;
        if (!byKey.has(key)) missing.push(key);
      }
    }
  }
}

if (missing.length) {
  console.error(
    `The sweep is incomplete — ${missing.length} combinations are missing ` +
      `(first: ${missing.slice(0, 5).join(', ')}).\n` +
      'Re-run the sweep before building the fixture.'
  );
  process.exit(1);
}

const pages = {};
for (const key of [...byKey.keys()].sort()) {
  pages[key] = byKey.get(key);
}

const fixture = {
  _comment:
    'REAL measured page counts. Each value is the number of PDF pages produced by printing the ' +
    'measurement resume (app/dev/design-lab/measure) through the real template under real print ' +
    'CSS. Produced by scripts/measure-page-counts.cjs --content=minimal followed by ' +
    'scripts/build-page-count-fixture.cjs. Keys are template|setting|roles|bullets.',
  contentBase: raw.contentBase,
  pages
};

fs.writeFileSync(OUT, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
console.log(
  `OK: ${Object.keys(pages).length} measurements written to ${OUT}`
);
