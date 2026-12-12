// node site/way-logic.test.mjs — the page's pure logic on made-up series, plus the shipped
// data checked against facts known independently of this build. Exit 1 on any failure.
//   test/plant.sh   # mutates a copy of the logic; each mutant must FAIL this suite
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const L = await import(process.env.LOGIC ? pathToFileURL(process.env.LOGIC).href : './way-logic.js');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

// --- the pieces ------------------------------------------------------------------------
eq('hash is stable', L.hash('2026-11-02'), L.hash('2026-11-02'));
ok('hash differs by day', L.hash('2026-11-02') !== L.hash('2026-11-03'));
ok('rng stays in [0,1)', Array.from({ length: 2000 }, L.rng(1)).every((x) => x >= 0 && x < 1));
eq('months count across years', [L.monthKey('2007-11', 0), L.monthKey('2007-11', 2), L.monthKey('2007-11', 14), L.monthKey('1948-01', 11)],
  ['2007-11', '2008-01', '2009-01', '1948-12']);
eq('month labels', [L.monthLabel('2008-03'), L.monthLabel('2008-12', true)], ['March 2008', 'Dec 2008']);
eq('change sd of a steady +1/month line is 0', L.changeSd([...Array(40).keys()]), 0);
{
  // alternating 12-month changes of +12 and -12 around a zigzag: sd 12
  const v = Array.from({ length: 60 }, (_, i) => (Math.floor(i / 12) % 2 ? 12 : 0));
  ok('change sd of a +/-12 year zigzag is 12', Math.abs(L.changeSd(v) - 12) < 1e-9, L.changeSd(v));
}

// a made-up series: a sine wave, so every month has a known answer
const sine = (id, n = 400, gap = null) => ({ id, name: id, unit: '%', fmt: '{}%', dp: 1, start: '1950-01',
  v: Array.from({ length: n }, (_, i) => (gap && i >= gap[0] && i < gap[1] ? null : Math.round(1000 * (5 + 3 * Math.sin(i / 9))) / 1000)) });
const s = sine('S');
const q = L.questions([s])[0];
ok('questions start after a full chart', q.every(([t]) => t >= L.HIST - 1) && q[0][0] < L.HIST + 5, q[0]);
ok('questions leave the answer year inside the data', q.every(([t]) => t + L.H < s.v.length));
ok('questions skip near-flat years', q.every(([, z]) => z >= L.MIN_Z));
{
  const sd = L.changeSd(s.v);
  const flat = [];
  for (let t = L.HIST - 1; t + L.H < s.v.length; t++) if (Math.abs(s.v[t + L.H] - s.v[t]) / sd < L.MIN_Z) flat.push(t);
  ok('the sine has near-flat years to skip', flat.length > 0);
  ok('and every other month is asked', q.length === s.v.length - L.H - (L.HIST - 1) - flat.length, `${q.length}`);
}
{
  const g = sine('G', 400, [150, 200]);
  const qg = L.questions([g])[0].map(([t]) => t);
  ok('no question whose answer month is missing', qg.every((t) => g.v[t + L.H] != null && g.v[t] != null));
  ok('no question whose chart is mostly missing', !qg.some((t) => t >= 200 && t < 200 + 40), qg.filter((t) => t >= 200 && t < 260).slice(0, 3));
}
eq('up is the answer year being higher', [L.isUp({ v: [1, ...Array(11).fill(0), 2] }, 0), L.isUp({ v: [2, ...Array(11).fill(0), 1] }, 0)], [true, false]);
eq('a pick is right or wrong', [L.isRight({ v: [1, ...Array(11).fill(0), 2] }, 0, 1), L.isRight({ v: [1, ...Array(11).fill(0), 2] }, 0, 0)], [true, false]);

// formats
const pct = { unit: '%', fmt: '{}%', dp: 1 }, oil = { unit: '$ a barrel', fmt: '${}', dp: 2 }, pts = { unit: 'points', fmt: '{} pts', dp: 2 };
eq('values format by template', [L.fmt(pct, 5.1), L.fmt(oil, 1234.5), L.fmt(pts, -0.44)], ['5.1%', '$1,234.50', '-0.44 pts']);
eq('rates move in points, levels in percent', [L.isRate(pct), L.isRate(pts), L.isRate(oil)], [true, true, false]);
const yr = (a, b) => [a, ...Array(11).fill(null), b];
eq('a rate change', L.change({ ...pct, v: yr(5.1, 8.7) }, 0), 'up 3.6 points');
eq('a one-point change is singular', L.change({ ...pct, v: yr(5, 4) }, 0), 'down 1.0 point');
eq('a level change', L.change({ ...oil, v: yr(74.12, 133.37) }, 0), 'up 80%');
eq('a small level change keeps a decimal', L.change({ ...oil, v: yr(100, 100.5) }, 0), 'up 0.5%');
// change()'s two formats are all boundaries, and none of the four cases above sits on one.
const idx = { unit: '%', fmt: '{}%', dp: 0 };   // dp 0 is real: one shipped series has it
eq('a rate at exactly 0.1 keeps the series dp, not two places', L.change({ ...pct, v: yr(0, 0.1) }, 0), 'up 0.1 points');
eq('under 0.1 a rate gets two places', L.change({ ...pct, v: yr(5, 5.05) }, 0), 'up 0.05 points');
eq('a rate that did not move is down, not up', L.change({ ...pct, v: yr(5, 5) }, 0), 'down 0.00 points');
eq('a two-place rate keeps both places', L.change({ ...pts, v: yr(1, 3.5) }, 0), 'up 2.50 points');
eq('a dp-0 rate falls back to one place', L.change({ ...idx, v: yr(1, 3.5) }, 0), 'up 2.5 points');
eq('a level that did not move is down, not up', L.change({ ...oil, v: yr(100, 100) }, 0), 'down 0.0%');
eq('a level between 1% and 2% is rounded whole', L.change({ ...oil, v: yr(3, 3.05) }, 0), 'up 2%');
// The one boundary here with no test: `p < 1` vs `p <= 1`. p = |100*(b/a - 1)| can never be
// exactly 1 in doubles — b/a lands in [1,2) so the subtraction is exact (Sterbenz), and no
// double q has q - 1 === 0.01 (1 + 0.01 rounds to a q whose q - 1 is 0.010000000000000009).
// Swept 2,521,752 pairs, including every value in both shipped series: no exact hit. That
// mutant is equivalent, and is accepted in projects/mutation-audit/pins.json rather than
// pinned by a test that cannot be written (2026-11-22).
eq('the verdict names the answer month', L.verdict({ ...pct, start: '2008-03', v: yr(5.1, 8.7) }, 0), 'By March 2009 it was 8.7%, up 3.6 points from 5.1%.');

// --- the day's ten ---------------------------------------------------------------------
const many = Array.from({ length: 12 }, (_, i) => ({ ...sine('S' + i), v: sine('x').v.map((x, j) => x + Math.sin((j + 7 * i) / 5)) }));
const qs = L.questions(many);
const day = L.roundsFor(many, '2026-11-02', qs);
eq('ten rounds', day.length, 10);
eq('the same day gives the same ten', L.roundsFor(many, '2026-11-02', qs), day);
ok('another day gives another ten', JSON.stringify(L.roundsFor(many, '2026-11-03', qs)) !== JSON.stringify(day));
eq('no series twice in a day', new Set(day.map(([si]) => si)).size, 10);
{
  const zs = day.map(([si, t]) => qs[si].find((x) => x[0] === t)[1]);
  ok('every round is an askable question', zs.every((z) => z >= L.MIN_Z));
  ok('round 1 moves more than round 10', zs[0] > zs[9], zs.map((z) => z.toFixed(2)).join(' '));
}
eq('more rounds than series repeats a series rather than stopping', L.roundsFor(many.slice(0, 3), 'x', L.questions(many.slice(0, 3))).length, 10);

{
  // Small pools cannot meet every band, so the search widens: the shipped data never does in
  // two years, so this is the only place the widening is pinned. 60 of these 600 rounds sit
  // outside their band, which is the widening at work.
  const { createHash } = await import('node:crypto');
  const out = [];
  let wide = 0;
  for (const k of [1, 2, 3]) {
    const p = many.slice(0, k), pq = L.questions(p);
    for (let d = 0; d < 20; d++) {
      const r = L.roundsFor(p, 'w' + d, pq);
      out.push(r);
      r.forEach(([si, t], j) => { const z = pq[si].find((x) => x[0] === t)[1]; if (z < L.BANDS[j][0] || z > L.BANDS[j][1]) wide++; });
    }
  }
  eq('small pools widen their bands', wide, 60);
  eq('small pools deal the same tens (hash)', createHash('sha256').update(JSON.stringify(out)).digest('hex'), 'c24cad3909a909c17f5c455096a92dc0cae5fed8e04b123eb1f231981154e906');
}
eq('more than ten rounds keep the last band', L.roundsFor(many, 'x', qs, 12).length, 12);
eq('the bands, a landslide first', L.BANDS, [[2, 99], [1.5, 3], [1.2, 2.2], [1, 1.8], [0.8, 1.5], [0.6, 1.2], [0.5, 1], [0.4, 0.8], [0.3, 0.6], [0.15, 0.45]]);
eq('rng is mulberry32', L.rng(1)(), 0.6270739405881613);
eq('a pool with nothing to ask deals nothing, and stops', L.roundsFor([{ v: [] }], 'x', [[]]), []);
{
  // a straight line: every move is infinitely many sds, so only the filling rule decides
  const lin = (nulls) => ({ v: Array.from({ length: 200 }, (_, i) => (i < nulls ? null : i)) });
  eq('the first question is the first full chart, at exactly MIN_FILLED months', [0, 24, 25].map((k) => L.questions([lin(k)])[0][0][0]), [L.HIST - 1, L.HIST - 1, L.HIST]);
  eq('month 0 counts toward the chart', L.questions([{ v: lin(0).v.map((x, i) => (i >= 1 && i <= 24 ? null : x)) }])[0][0][0], L.HIST - 1);
  eq('MIN_FILLED is 96 of 120', [L.MIN_FILLED, L.HIST], [96, 120]);
}
eq('a lower pick on a fall is right', [L.isRight({ v: [2, ...Array(11).fill(0), 1] }, 0, 0), L.isRight({ v: [2, ...Array(11).fill(0), 1] }, 0, 1)], [true, false]);

// --- the fixed rules, on the end screen ---------------------------------------------------
{
  // four rounds with known answers: [year before, at t, a year later]
  const mk = (a, b, c) => ({ v: [a, ...Array(11).fill(null), b, ...Array(11).fill(null), c] });
  const R = [mk(1, 2, 3), mk(3, 2, 1), mk(1, 2, 1), mk(null, 2, 3), mk(2, 2, 1)];
  const rounds = R.map((_, i) => [i, 12]);
  eq('last year: up, down, up, missing, flat', R.map((s) => L.lastYearUp(s, 12)), [true, false, true, null, null]);
  // answers: up, down, down, up, down. same way: right, right, wrong, no pick, no pick
  eq('rule scores on five known rounds', L.ruleScores(R, rounds), { up: 2, down: 3, same: 2 });
  eq('rule scores of no rounds', L.ruleScores(R, []), { up: 0, down: 0, same: 0 });
  const r = { up: 6, down: 4, same: 7 };
  eq('rules line names every rule', L.rulesLine(5, r), 'On these ten, "always higher" got 6, "always lower" 4, and "same way as the year before" 7. The best of them beat you by 2.');
  eq('a tie with the best', L.rulesLine(7, r).split('. ').pop(), 'You tied the best of them.');
  eq('beating them', L.rulesLine(8, r).split('. ').pop(), 'You beat all three.');
  eq('the best can be "always lower"', L.rulesLine(8, { up: 1, down: 9, same: 3 }).split('. ').pop(), 'The best of them beat you by 1.');

  // the month at t missing, the year before 0: `null > 0` is false, which read as "lower"
  eq('last year: a missing month picks nothing', [L.lastYearUp(mk(0, null, 1), 12), L.lastYearUp(mk(5, null, 1), 12)], [null, null]);
  eq('a missing month is no same-way pick', L.ruleScores([mk(0, null, 1)], [[0, 12]]).same, 0);
}

// --- the record across days ---------------------------------------------------------------
{
  const mk = (a, b, c) => ({ v: [a, ...Array(11).fill(null), b, ...Array(11).fill(null), c] });
  // answers up, down, down, up, down; rules: up 2, down 3, same 2 -> best 3
  const R = [mk(1, 2, 3), mk(3, 2, 1), mk(1, 2, 1), mk(null, 2, 3), mk(2, 2, 1)];
  const rounds = R.map((_, i) => [i, 12]);
  eq('day result: all right', L.dayResult(R, rounds, [1, 0, 0, 1, 0]), { score: 5, best: 3 });
  eq('day result: picks in round order', L.dayResult(R, rounds, [1, 0, 1, 0, 0]), { score: 3, best: 3 });
  eq('day result: the best can be "same way"', L.dayResult([mk(1, 2, 3), mk(3, 2, 1)], [[0, 12], [1, 12]], [0, 0]),
    { score: 1, best: 2 });
  const res = [{ score: 7, best: 6 }, { score: 5, best: 5 }, { score: 4, best: 8 }, { score: 7, best: 7 }, { score: 10, best: 6 }];
  const rec = L.record(res);
  eq('record counts days', rec.n, 5);
  eq('record mean', rec.mean, 6.6);
  eq('record beat and tied', [rec.beat, rec.tied], [2, 2]);
  eq('record histogram, 0..10', rec.hist, [0, 0, 0, 0, 1, 1, 0, 2, 0, 0, 1]);
  eq('record of nothing', L.record([]), { n: 0, mean: 0, beat: 0, tied: 0, hist: Array(11).fill(0) });
  eq('record line', L.recordLine(rec), 'Your record: 5 days, 6.6 right on average. You beat every fixed rule on 2 days and tied the best on 2 days.');
  eq('record line, one day', L.recordLine(L.record([{ score: 3, best: 3 }])), 'Your record: 1 day, 3.0 right on average. You beat every fixed rule on 0 days and tied the best on 1 day.');
}

// --- days, share, streak ---------------------------------------------------------------
eq('the first day is a past day', L.pastDay(L.FIRST_DAY, '2026-11-05'), L.FIRST_DAY);
eq('the first day can be the missed one', L.missedDay('2026-11-04', (d) => d === '2026-11-03'), L.FIRST_DAY);
eq('day key pads', L.dayKey(new Date(2026, 0, 5, 12)), '2026-01-05');
eq('prev day crosses a month', L.prevDay('2026-12-01'), '2026-11-30');
eq('a past day is honoured', L.pastDay('2026-11-03', '2026-11-05'), '2026-11-03');
eq('today is not a past day', L.pastDay('2026-11-05', '2026-11-05'), null);
eq('before the first day is not', L.pastDay('2026-11-01', '2026-11-05'), null);
eq('an impossible date is not', L.pastDay('2026-11-31', '2026-12-05'), null);
eq('missed day skips played days', L.missedDay('2026-11-05', (d) => d === '2026-11-04'), '2026-11-03');
eq('share text', L.shareText('2026-11-02', [true, false, true]), 'Which Way Next? 2026-11-02: 2/3\n🟩🟥🟩');
{
  const m = [true, true, false, true, true, true, false, true, true, false];   // 7 right
  const line = (r, mk = m) => L.shareText('2026-11-02', mk, r).split('\n')[2];
  eq('share: beaten rules name the best', line({ up: 3, down: 7 - 1, same: 4 }), 'Beat every fixed rule; the best, "always lower", got 6.');
  eq('share: a tie with the best', line({ up: 7, down: 3, same: 5 }), 'Tied the best fixed rule, "always higher", at 7.');
  eq('share: the best can be "same way"', line({ up: 4, down: 6, same: 9 }), 'The best fixed rule, "same way as the year before", got 9.');
  eq('share: tied rules name the first', line({ up: 5, down: 5, same: 2 }, m.map(() => false)), 'The best fixed rule, "always higher", got 5.');
  eq('share: the head is unchanged', L.shareText('2026-11-02', m, { up: 1, down: 9, same: 1 }).split('\n').slice(0, 2).join('\n'), 'Which Way Next? 2026-11-02: 7/10\n🟩🟩🟥🟩🟩🟩🟥🟩🟩🟥');
}
eq('streak counts back from today', L.streak(['2026-11-01', '2026-11-02', '2026-11-03'], '2026-11-03'), 3);
eq('streak survives not yet playing today', L.streak(['2026-11-01', '2026-11-02'], '2026-11-03'), 2);
eq('streak breaks on a gap', L.streak(['2026-11-01', '2026-11-03'], '2026-11-03'), 1);
eq('points skip gaps', L.points({ v: [1, null, 3, 4] }, -2, 9), [[0, 1], [2, 3], [3, 4]]);
// lo and hi are clamped INTO the series, never out of it: the gaps test above runs off both
// ends, where a swapped clamp reads undefined and drops the point anyway, so it sees nothing.
eq('points keep to the window', L.points({ v: [1, 2, 3, 4, 5] }, 1, 3), [[1, 2], [2, 3], [3, 4]]);

// --- the shipped data, against facts known apart from this build -----------------------
const S = JSON.parse(readFileSync(new URL('./data/series.json', import.meta.url))).series;
const val = (id, key) => { const s = S.find((x) => x.id === id); const i = (Number(key.slice(0, 4)) - Number(s.start.slice(0, 4))) * 12 + Number(key.slice(5)) - Number(s.start.slice(5)); return s.v[i]; };
eq('unemployment peaked at 14.8% in April 2020', val('UNRATE', '2020-04'), 14.8);
eq('and was 10.0% in October 2009', val('UNRATE', '2009-10'), 10);
eq('fed funds was 19.1% in June 1981 (Volcker)', Math.round(val('FEDFUNDS', '1981-06') * 10) / 10, 19.1);
eq('oil averaged $133.37 in July 2008', val('MCOILWTICO', '2008-07'), 133.37);
eq('inflation was 9.0% (seasonally adjusted) in June 2022', Math.round(val('CPIAUCSL', '2022-06') * 10) / 10, 9);
eq('sentiment hit its record low of 50.0 in June 2022', val('UMCSENT', '2022-06'), 50);
eq('Arctic sea ice averaged 3.57M km² in September 2012 (NSIDC record low)', Math.round(val('SEAICE', '2012-09') * 100) / 100, 3.57);
{
  const sep = S.find((x) => x.id === 'SEAICE').v.map((v, i) => [v, i]).filter(([v], i) => v !== null && (i + 10) % 12 === 8);
  eq('and September 2012 is the lowest September on record', val('SEAICE', '2012-09'), Math.min(...sep.map(([v]) => v)));
}
eq('sea ice is missing for December 1987 (the satellite gap), not zero', val('SEAICE', '1987-12'), null);
eq('15 series', S.length, 15);
// lastYearUp compares s.v[t] with s.v[t-H] only AFTER a `===` guard rules out a tie, so
// `>` and `>=` there are the same function — but only while the values are numbers. One
// string in the column ("0" vs 0) ties under `>=` and not under `===`, and the guard
// would miss it. That is an assumption about the DATA, so the data is what asserts it.
ok('every series value is a number or null (what makes the lastYearUp tie-guard total)',
   S.every((x) => x.v.every((v) => v === null || typeof v === 'number')),
   S.map((x) => [x.id, x.v.find((v) => v !== null && typeof v !== 'number')])
    .filter(([, v]) => v !== undefined).map(([id, v]) => `${id}:${JSON.stringify(v)}`).join(' '));
ok('every series has a template and a name', S.every((s) => s.fmt.includes('{}') && s.name && s.unit));
{
  const QS = L.questions(S);
  ok('every series has questions to ask', QS.every((q) => q.length > 100), QS.map((q) => q.length).join(' '));
  const R = L.roundsFor(S, '2026-11-02', QS);
  eq('the shipped day has ten rounds from ten series', [R.length, new Set(R.map(([si]) => si)).size], [10, 10]);
  // real moves are fat-tailed, so every band is reachable: a round outside its band means
  // the picker widened, or ignored the band
  let inBand = 0, n = 0;
  for (let d = 0; d < 30; d++) {
    L.roundsFor(S, 'day' + d, QS).forEach(([si, t], k) => { n++; const z = QS[si].find((x) => x[0] === t)[1]; if (z >= L.BANDS[k][0] && z <= L.BANDS[k][1]) inBand++; });
  }
  eq('every shipped round falls in its band', inBand, n);
}

// --- the days already served keep their ten (2026-11-11) ---------------------------------
// Arctic sea ice went live at 2026-11-05 03:22 UTC and re-dealt every day, 11-02..11-04
// included. Those three play series-1.json again, the list they were dealt from: git
// 63fa9a92, live until then. 11-04 had run its whole course everywhere east of UTC-3 by then,
// so its first deal is the one most players got. Pinned by series and month, read with this
// way-logic.js and both files byte-identical to the live site (11-05 onward) and to git
// (series-1). A change to the data must add a series-N.json row to SERIES_FILES first.
{
  const { createHash } = await import('node:crypto');
  const file = (f) => readFileSync(new URL('./' + f, import.meta.url));
  eq('series-1.json is the list first shipped', createHash('sha256').update(file('data/series-1.json')).digest('hex'),
    'bd1b859b1cce1899f50874ecc08961303c7de314eedd54664bafb055271eb8ec');
  // series-2.json is series.json as served 11-05..12-03 (git 73e3e985), frozen before the
  // 2026-12-02 refetch added Oct/Nov 2026; 12-04 is the first day not begun anywhere on Earth.
  eq('series-2.json is the list served 11-05..12-03', createHash('sha256').update(file('data/series-2.json')).digest('hex'),
    '3e184b15f5d241fa2a07443aea59090af1dc85afa159649477939e691ea3c668');
  eq('days play the list they were dealt from', ['2026-11-02', '2026-11-04', '2026-11-05', '2026-12-03', '2026-12-04', '2027-01-01', 'practice-x', '', 'day3'].map(L.seriesFile),
    ['data/series-1.json', 'data/series-1.json', 'data/series-2.json', 'data/series-2.json', 'data/series.json', 'data/series.json', 'data/series.json', 'data/series.json', 'data/series.json']);
  // A ?day= is whatever the URL says. Junk that merely CONTAINS a date must not be dealt a
  // frozen list: without the anchors '12026-11-01' and '2026-11-01 extra' both sort below
  // 2026-11-05 and would be served series-1.json, a list that never dealt them.
  eq('a date with junk around it is not a dealt day', ['12026-11-01', '2026-11-01 extra'].map(L.seriesFile),
    ['data/series.json', 'data/series.json']);
  const lists = {};
  const deal = (d) => { const f = L.seriesFile(d); const s = (lists[f] ??= JSON.parse(file(f)).series); return L.roundsFor(s, d, L.questions(s)).map(([si, t]) => `${s[si].id}@${t}`); };
  const SERVED = {
    '2026-11-02': ["MCOILWTICO@258","UMCSENT@824","FEDFUNDS@554","BAA10YM@755","EXJPUS@522","HOUST@300","CPIAUCSL@661","PSAVERT@344","EXUSEU@144","T10Y2YM@558"],
    '2026-11-03': ["TB3MS@1061","T10Y2YM@140","UMCSENT@864","FEDFUNDS@273","MCOILWTICO@248","MORTGAGE30US@282","HOUST@148","CPIAUCSL@452","PSAVERT@325","EXUSEU@193"],
    '2026-11-04': ["T10Y2YM@334","FEDFUNDS@305","MCOILWTICO@471","GS10@246","HOUST@386","UNRATE@417","CPIAUCSL@586","EXJPUS@390","PSAVERT@258","BAA10YM@590"],
    '2026-11-05': ["SEAICE@154","HOUST@736","T10Y2YM@527","EXUSEU@219","BAA10YM@539","UNRATE@511","TB3MS@392","PSAVERT@262","CPIAUCSL@664","FEDFUNDS@578"],
    '2026-11-06': ["T10Y2YM@368","EXUSEU@150","UMCSENT@570","GS10@698","SEAICE@376","HOUST@467","FEDFUNDS@158","BAA10YM@708","PSAVERT@258","UNRATE@685"],
    '2026-11-07': ["SEAICE@347","UNRATE@407","MCOILWTICO@398","HOUST@576","FEDFUNDS@235","GS10@182","EXUSEU@228","UMCSENT@453","CPIAUCSL@543","T10Y2YM@154"],
    '2026-11-08': ["BAA10YM@342","FEDFUNDS@292","PSAVERT@635","HOUST@369","TB3MS@514","GS10@364","MORTGAGE30US@240","EXUSEU@286","UMCSENT@644","EXJPUS@460"],
    '2026-11-09': ["GS10@349","UMCSENT@572","CPIAUCSL@293","HOUST@538","T10Y2YM@383","UNRATE@350","SEAICE@177","EXUSEU@144","EXJPUS@289","MORTGAGE30US@649"],
    '2026-11-10': ["FEDFUNDS@318","HOUST@590","UNRATE@147","EXUSEU@148","MORTGAGE30US@352","BAA10YM@500","GS10@774","PSAVERT@372","TB3MS@711","CPIAUCSL@200"],
    '2026-11-11': ["MCOILWTICO@341","BAA10YM@361","TB3MS@649","EXUSEU@268","GS10@805","SEAICE@287","T10Y2YM@470","MORTGAGE30US@246","UNRATE@745","PSAVERT@611"],
  };
  for (const [d, want] of Object.entries(SERVED)) eq(`${d}: the ten served`, deal(d), want);
  // Served days go stale every midnight, so two years from launch are hashed: a change that
  // re-deals any of them has to be a new SERIES_FILES row, and move this hash on purpose.
  const h = createHash('sha256');
  for (let d = '2026-11-02', k = 0; k < 731; k++) { h.update(d + JSON.stringify(deal(d))); const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10); }
  eq('two years of tens from launch, unchanged', h.digest('hex'), 'c114629011f3fba3f3ac7b0fd0f39149b555a8541a3157594cfed00afb6a6b36');
  // The two-year hash moves with every refetch, so it cannot say the move spared served days.
  // This one never moves: 11-02..12-03 as dealt before the 12-02 refetch (computed from git 73e3e985).
  const hs = createHash('sha256');
  for (let d = '2026-11-02'; d <= '2026-12-03';) { hs.update(d + JSON.stringify(deal(d))); const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10); }
  eq('every day served before the 12-02 refetch keeps its ten', hs.digest('hex'), 'ab640444820790c5421c9a5c831a268afb5cb2a7d0af5eeb0729722378719e12');
}

// --- every earlier ten (pastDays) -------------------------------------------------------
{
  const P = L.pastDays('2026-11-05', { '2026-11-03': 7, '2026-11-02': 0, '2026-11-05': 9 });
  eq('earlier days: yesterday back to the first, newest first, today left out', P.map((d) => d.day), ['2026-11-04', '2026-11-03', '2026-11-02']);
  eq('earlier days: a played day keeps its score, a 0 included; unplayed is null', P.map((d) => d.score), [null, 7, 0]);
  eq('earlier days: short labels, no leading zero', P.map((d) => d.label), ['Nov 4', 'Nov 3', 'Nov 2']);
  eq('earlier days: across a month end', L.pastDays('2026-12-02', {}).slice(0, 3).map((d) => [d.day, d.label]),
    [['2026-12-01', 'Dec 1'], ['2026-11-30', 'Nov 30'], ['2026-11-29', 'Nov 29']]);
  eq('earlier days: 30 days from 11-02 to 12-01', L.pastDays('2026-12-02', {}).length, 30);
  eq('earlier days: none on the first day', L.pastDays(L.FIRST_DAY, {}), []);
  eq('earlier days summary', L.pastSummary(P), 'Every earlier ten (3 days, 2 played)');
  eq('earlier days summary, one day', L.pastSummary(L.pastDays('2026-11-03', {})), 'Every earlier ten (1 day, 0 played)');
}

// --- a day left part-way says "resume", not "play" (2026-12-01) ---------------------------
{
  const P = L.pastDays('2026-11-06', { '2026-11-03': 7 }, { '2026-11-05': 4, '2026-11-03': 3, '2026-11-02': 10 });
  eq('unfinished: counted only where started and not finished', P.map((d) => d.started), [4, 0, 0, 0]);
  eq('unfinished: a finished day keeps its score over a stale count', P[2].score, 7);
  eq('unfinished: chips', P.map((d) => L.dayChip(d).text), ['resume 4/10', 'play', '7/10', 'play']);
  eq('unfinished: aria', L.dayChip(P[0]).aria, '2026-11-05: unfinished, 4 of 10 answered');
  eq('unfinished: aria, played and not', [L.dayChip(P[2]).aria, L.dayChip(P[1]).aria], ['2026-11-03: 7 of 10 right', '2026-11-04: not played']);
  eq('unfinished: a 0/10 day is played, not unplayed', L.dayChip(L.pastDays('2026-11-03', { '2026-11-02': 0 })[0]).text, '0/10');
  eq('unfinished: summary names them', L.pastSummary(P), 'Every earlier ten (4 days, 1 played, 1 unfinished)');
  eq('unfinished: summary without any is unchanged', L.pastSummary(L.pastDays('2026-11-04', { '2026-11-02': 5 })), 'Every earlier ten (2 days, 1 played)');
  eq('unfinished: no third argument is the old behaviour', L.pastDays('2026-11-04', {}).map((d) => d.started), [0, 0]);
  eq('missed link: yesterday, untouched', L.missedText('2026-11-05', '2026-11-06', 0), "Missed yesterday? Play yesterday's ten");
  eq('missed link: yesterday, part-way', L.missedText('2026-11-05', '2026-11-06', 4), "Finish yesterday's ten (4 of 10 done)");
  eq('missed link: older, part-way', L.missedText('2026-11-03', '2026-11-06', 9), 'Finish the ten from 2026-11-03 (9 of 10 done)');
  eq('missed link: older, untouched', L.missedText('2026-11-03', '2026-11-06', 0), 'Play the ten from 2026-11-03');
  // Both ends of "part-way" (bin/mutwatch, 2026-12-02): the suite only ever asked 0, 4 and 9,
  // so `answered > 0` survived becoming `> 1` and `answered < ROUNDS` survived becoming
  // `<= ROUNDS`. One answered is still part-way; all ten answered is not -- that day is
  // finished and its link goes back to "play", however the caller counts.
  eq('missed link: one answered is still part-way', L.missedText('2026-11-05', '2026-11-06', 1), "Finish yesterday's ten (1 of 10 done)");
  eq('missed link: one answered, older day', L.missedText('2026-11-03', '2026-11-06', 1), 'Finish the ten from 2026-11-03 (1 of 10 done)');
  eq('missed link: all ten answered is not part-way', L.missedText('2026-11-05', '2026-11-06', L.ROUNDS), "Missed yesterday? Play yesterday's ten");
  eq('missed link: all ten answered, older day', L.missedText('2026-11-03', '2026-11-06', L.ROUNDS), 'Play the ten from 2026-11-03');
  // Same edge one line up, in pastDays: a day with a single answer resumes at 1. The suite's
  // counts were 4, 3 and 10, so `started[d] > 0` survived becoming `> 1`.
  {
    const Q = L.pastDays('2026-11-06', {}, { '2026-11-05': 1, '2026-11-04': 9, '2026-11-03': 10 });
    eq('unfinished: a single answer still resumes', Q.map((d) => d.started), [1, 9, 0, 0]);
    eq('unfinished: chip for a single answer', L.dayChip(Q[0]).text, 'resume 1/10');
    eq('unfinished: aria for a single answer', L.dayChip(Q[0]).aria, '2026-11-05: unfinished, 1 of 10 answered');
    eq('unfinished: summary counts it', L.pastSummary(Q), 'Every earlier ten (4 days, 0 played, 2 unfinished)');
  }
}

// --- the base rate shown under each answer ---------------------------------------------
{
  // starts 1990-12; month 0 has no value, so the record begins 1991-01. Three year-pairs:
  // 5 -> 6 up, 5 -> 5 flat (not higher, as in isUp), 5 -> 9 up; 2 of 3 rounds to 67%.
  const b = { id: 'B', name: 'B', unit: '%', fmt: '{}%', dp: 1, start: '1990-12',
    v: [null, 5, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 6, 5, 9] };
  eq('base rate skips a missing start and counts a flat year as not higher', L.baseRate(b), { up: 2, n: 3, since: '1991' });
  eq('base line rounds to the nearest percent', L.baseLine(b), 'Since 1991, it was higher a year later in 67% of months.');
  eq('a missing answer month is not a pair', L.baseRate({ ...b, v: [...b.v.slice(0, 15), null] }), { up: 1, n: 2, since: '1991' });
  eq('no pairs, no line', L.baseLine({ ...b, v: [1, 2, 3] }), '');
  // the frozen first list, counted independently (python over series-1.json, 2026-12-03):
  // unemployment was higher a year later in 324 of 932 months from 1948, and flat in 42 more
  const S1 = JSON.parse(readFileSync(new URL('./data/series-1.json', import.meta.url))).series;
  eq('unemployment base rate on the frozen list', L.baseRate(S1.find((x) => x.id === 'UNRATE')), { up: 324, n: 932, since: '1948' });
  eq('sentiment base rate skips its quarterly gaps', L.baseRate(S1.find((x) => x.id === 'UMCSENT')), { up: 329, n: 661, since: '1952' });
  // The `100 *` in baseLine was untested until 2026-12-03, and a 100 -> 101 mutant survived
  // the whole suite. Every case above rounds to the SAME percent through either constant:
  // 2 of 3 is 66.7 and 67.3, UNRATE's 324 of 932 is 34.8 and 35.1, UMCSENT's 329 of 661 is
  // 49.8 and 50.3. Picking readable ratios is exactly how a format constant goes unchecked,
  // so these two are picked for the opposite reason -- they are the ratios that split.
  // ratio(ups, downs): a series whose only year-pairs are the ones named. Length is H + k,
  // so the LAST pair ends on the last index -- which also pins baseRate's `i + H < length`.
  const ratio = (ups, downs) => ({ id: 'R', name: 'R', unit: '%', fmt: '{}%', dp: 1, start: '1990-01',
    v: [...Array(ups + downs).fill(5), ...Array(L.H - ups - downs).fill(null),
        ...Array(ups).fill(6), ...Array(downs).fill(4)] });
  eq('base rate: one month of two was higher', L.baseRate(ratio(1, 1)), { up: 1, n: 2, since: '1990' });
  eq('base line: 1 of 2 is 50%, not 51%', L.baseLine(ratio(1, 1)),
    'Since 1990, it was higher a year later in 50% of months.');
  eq('base line: every month higher is 100%, not 101%', L.baseLine(ratio(1, 0)),
    'Since 1990, it was higher a year later in 100% of months.');
}

{
  // year labels: a label centred on its tick must not run off either edge of the chart
  eq('a mid-chart label stays on its tick', L.labelX(200, 340), 200);
  eq('a label at the right edge moves in by half its width', L.labelX(332, 340), 325);
  eq('a label at the left edge moves in by half its width', L.labelX(9, 340), 15);
  eq('a label exactly half a width in stays put', [L.labelX(15, 340), L.labelX(325, 340)], [15, 325]);
  eq('half a label is wide enough for "2004" at 12px (28px measured)', L.LABEL_HW >= 14 && L.LABEL_HW <= 20, true);
}

{
  // the "?" goes to the roomier side of the dashed level line, never across it
  eq('a level near the bottom puts the "?" midway above it', L.qmarkY(180, 8, 200), 94 + L.QM_DY);
  eq('a level near the top puts the "?" midway below it', L.qmarkY(30, 8, 200), 115 + L.QM_DY);
  eq('a level just above the middle puts it below', L.qmarkY(103, 8, 200), 151.5 + L.QM_DY);
  eq('a level just below the middle puts it above', L.qmarkY(105, 8, 200), 56.5 + L.QM_DY);
  eq('a level exactly mid-band puts it above', L.qmarkY(104, 8, 200), 56 + L.QM_DY);
  eq('the baseline drops 12px to centre the 44px glyph', L.QM_DY, 12);
  // Every expectation above is written as `n + L.QM_DY`, so it moves WITH a mutant of the
  // constant and only the pin on the line above kills it. These two are literal, and sit at the
  // geometry app.js:155 really passes at 390px (top = pt - 6 = 8, bottom = Hh - pb = 236)
  // rather than the round 8/200 band, which is a hand-written near-copy of it.
  eq('at 390px a low level puts the "?" at a fixed y above the line', L.qmarkY(200, 8, 236), 116);
  eq('at 390px one pixel below the tie flips the "?" under the line', [L.qmarkY(122, 8, 236), L.qmarkY(121, 8, 236)], [77, 190.5]);
}

{
  // the chart reading: which month a finger at fraction f reads, and what it says
  const r = (v) => ({ id: 'P', name: 'P', unit: '%', fmt: '{}%', dp: 1, start: '2000-01', v });
  const s = r(Array.from({ length: 200 }, (_, i) => i / 10));
  const span = L.HIST - 1 + L.H, t = 150;
  eq('reading: the left edge is the first month shown', L.probeIndex(s, t, false, 0), t - L.HIST + 1);
  eq('reading: the question month sits where the chart puts it', L.probeIndex(s, t, false, (L.HIST - 1) / span), t);
  eq('reading: before the answer, the right edge stops at the question month', L.probeIndex(s, t, false, 1), t);
  eq('reading: after the answer, the right edge is the answer month', L.probeIndex(s, t, true, 1), t + L.H);
  eq('reading: beyond the edges clamps', [L.probeIndex(s, t, true, -0.3), L.probeIndex(s, t, true, 1.4)], [t - L.HIST + 1, t + L.H]);
  eq('reading: the nearest month, not the one to the left or right',
    [L.probeIndex(s, t, false, 69.4 / span), L.probeIndex(s, t, false, 69.6 / span)], [100, 101]);
  const gap = s.v.slice(); gap[100] = null; gap[101] = null;
  eq('reading: a missing month reads the nearest shown, on either side',
    [L.probeIndex(r(gap), t, false, 69 / span), L.probeIndex(r(gap), t, false, 70 / span)], [99, 102]);
  eq('reading: a chart starting before the data starts at month 0', L.probeIndex(s, 50, false, 0), 0);
  eq('reading: an answer past the data end stops at the last month', L.probeIndex(r(s.v.slice(0, 155)), t, true, 1), 154);
  eq('reading: nothing to read is null', L.probeIndex(r(Array(200).fill(null)), t, true, 0.5), null);

  // The fallback that finds the nearest SHOWN month must not step off the chart, in either
  // direction, and must still reach a month at the very edge. Until 2026-12-06 the suite
  // covered only isolated one- and two-month gaps mid-chart, where the loop never walks as
  // far as lo or hi, so five mutations of its two bounds all survived (bin/mutwatch).
  // `at` builds a series that is `base` with the listed months blanked.
  const at = (...gaps) => { const v = s.v.slice(); for (const g of gaps) v[g] = null; return r(v); };
  const lo = t - L.HIST + 1, hi = t;                       // 31 and 150: the unanswered chart
  const blank = (...keep) => { const v = Array(200).fill(null); for (const k of keep) v[k] = k / 10; return r(v); };
  // reading past the LEFT edge: a missing first shown month reads the second, never the month
  // before the chart starts (which is in the data but not on screen)
  eq('reading: a missing first shown month reads forward, not off the chart',
    L.probeIndex(at(lo), t, false, 0), lo + 1);
  // reading past the RIGHT edge: before the answer this would hand over a month AFTER the
  // question month, which is the whole thing the cap exists to prevent
  eq('reading: a gap at the question month reads backward, never the month after it',
    L.probeIndex(at(hi, hi - 1), t, false, 1), hi - 2);
  // the nearest shown month may BE the edge itself: reachable only if the bounds are inclusive
  const edges = at(...Array.from({ length: 14 }, (_, i) => lo + 1 + i),
                   ...Array.from({ length: 10 }, (_, i) => hi - 10 + i));
  eq('reading: the first shown month is still reachable across a long gap above it',
    L.probeIndex(edges, t, false, 4 / span), lo);
  eq('reading: the question month is still reachable across a long gap below it',
    L.probeIndex(edges, t, false, (hi - 5 - lo) / span), hi);
  // and the search must span the whole chart: one month of data at the far end of an
  // otherwise empty chart is exactly hi - lo away from the other end
  eq('reading: a single month at the far end of an empty chart is still found',
    [L.probeIndex(blank(hi), t, false, 0), L.probeIndex(blank(lo), t, false, 1)], [hi, lo]);
  eq('reading text: the question month itself', L.probeText(s, t, t), 'July 2012: 15.0%');
  eq('reading text: a year before', L.probeText(s, t - 12, t), 'July 2011: 13.8%, a year before');
  eq('reading text: a year after', L.probeText(s, t + 12, t), 'July 2013: 16.2%, a year after');
  eq('reading text: months, singular and plural', [L.probeText(s, t - 1, t), L.probeText(s, t - 3, t)],
    ['June 2012: 14.9%, 1 month before', 'April 2012: 14.7%, 3 months before']);
  eq('reading text: whole years', L.probeText(s, t - 24, t), 'July 2010: 12.6%, 2 years before');
}

// the source link: FRED's graph over exactly the chart's months, opened only after answering
{
  const at = (id, start = '1950-01') => ({ id, start });
  // t = 150 from 1950-01 is 1962-07; the chart shows 1952-08 .. 1962-07, the answer is 1963-07
  eq('source: FRED graph over the chart window and the answer month',
    L.sourceUrl(at('UNRATE'), 150), 'https://fred.stlouisfed.org/graph/?id=UNRATE&cosd=1952-08-01&coed=1963-07-01');
  eq('source: the window crosses a year boundary from a mid-year start',
    L.sourceUrl(at('GS10', '1953-04'), 534), 'https://fred.stlouisfed.org/graph/?id=GS10&cosd=1987-11-01&coed=1998-10-01');
  // shipped round: 2026-12-07 round 1, inflation July 2022. FRED's page at this URL reads
  // "Jul 2023: 3.3" (checked 2026-12-07), the value the reveal gives.
  eq('source: inflation is FRED\'s 12-month change, as build.py computes it',
    L.sourceUrl(at('CPIAUCSL', '1948-01'), 894), 'https://fred.stlouisfed.org/graph/?id=CPIAUCSL&cosd=2012-08-01&coed=2023-07-01&transformation=pc1');
  eq('source: the weekly mortgage rate is averaged by month, as build.py does',
    L.sourceUrl(at('MORTGAGE30US', '1971-04'), 525), 'https://fred.stlouisfed.org/graph/?id=MORTGAGE30US&cosd=2005-02-01&coed=2016-01-01&fq=Monthly&fam=avg');
  eq('source: sea ice goes to NSIDC, named as such',
    [L.sourceUrl(at('SEAICE', '1978-11'), 189), L.sourceName(at('SEAICE')), L.sourceName(at('UNRATE'))],
    ['https://nsidc.org/data/g02135', 'NSIDC', 'FRED']);
  // the JS lists must agree with series.py, which is what build.py actually did to the data
  const py = readFileSync(new URL('../series.py', import.meta.url), 'utf8');
  const ids = (re) => [...py.matchAll(re)].map((m) => m[1]).sort();
  eq('source: YOY lists exactly the series.py series with yoy=True',
    [...L.YOY].sort(), ids(/id="(\w+)"[^\n]*yoy=True/g));
  eq('source: SOURCE_PAGES lists exactly the series.py series with a non-FRED src',
    Object.keys(L.SOURCE_PAGES).sort(), ids(/id="(\w+)"[^\n]*src="/g));
  const shipped = JSON.parse(readFileSync(new URL('./data/series.json', import.meta.url), 'utf8')).series;
  eq('source: every shipped series is one series.py names', shipped.every((x) => ids(/id="(\w+)"/g).includes(x.id)), true);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
