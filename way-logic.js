// Which Way Next? — the page's pure logic. No DOM; imported by app.js and the test.

export const ROUNDS = 10;
export const H = 12;      // the question: this many months after the chart ends
export const HIST = 120;  // months of chart shown before the question month
// Size of the year's move, in standard deviations of that series' 12-month changes, for
// each round of a day: a landslide first, a near-flat year last.
export const BANDS = [
  [2, 99], [1.5, 3], [1.2, 2.2], [1, 1.8], [0.8, 1.5], [0.6, 1.2], [0.5, 1], [0.4, 0.8], [0.3, 0.6], [0.15, 0.45],
];
export const MIN_Z = 0.15;     // a smaller move is a coin toss, never asked
export const MIN_FILLED = 96;  // of the HIST months, at least this many must have a value

// FNV-1a: a date string to a 32-bit seed.
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// mulberry32: small, fast, and the same sequence in every browser.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Month i of a series that starts at "YYYY-MM", as "YYYY-MM".
export function monthKey(start, i) {
  const m = Number(start.slice(5, 7)) - 1 + i;
  const y = Number(start.slice(0, 4)) + Math.floor(m / 12);
  return `${y}-${String(((m % 12) + 12) % 12 + 1).padStart(2, '0')}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthLabel(key, short = false) {
  const m = MONTHS[Number(key.slice(5, 7)) - 1];
  return `${short ? m.slice(0, 3) : m} ${key.slice(0, 4)}`;
}

// Standard deviation of a series' 12-month changes: the yardstick a move is measured in.
export function changeSd(v) {
  const d = [];
  for (let i = H; i < v.length; i++) if (v[i] != null && v[i - H] != null) d.push(v[i] - v[i - H]);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  return Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
}

// Every askable question, per series: [t, z] with the chart's months [t-HIST+1, t] mostly
// filled, both ends present, and a move of at least MIN_Z.
export function questions(series) {
  return series.map((s) => {
    const v = s.v, sd = changeSd(v), out = [];
    let filled = 0;
    for (let t = 0; t + H < v.length; t++) {
      if (v[t] != null) filled++;
      if (t - HIST >= 0 && v[t - HIST] != null) filled--;
      if (t < HIST - 1 || v[t] == null || v[t + H] == null || filled < MIN_FILLED) continue;
      const z = Math.abs(v[t + H] - v[t]) / sd;
      if (z >= MIN_Z) out.push([t, z]);
    }
    return out;
  });
}

// The day's ten: each is [seriesIndex, t]. No series twice in a day, while there are
// series left. A band nothing fits widens until one does.
export function roundsFor(series, seedStr, qs = questions(series), n = ROUNDS) {
  const r = rng(hash(seedStr));
  const used = new Set(), out = [];
  for (let k = 0; k < n; k++) {
    let [lo, hi] = BANDS[Math.min(k, BANDS.length - 1)];
    let got = null;
    for (let widen = 0; !got && widen < 6; widen++) {
      for (let tries = 0; tries < 400 && !got; tries++) {
        const si = Math.floor(r() * series.length);
        if (used.has(si) && used.size < series.length) continue;
        const q = qs[si];
        if (!q.length) continue;
        const [t, z] = q[Math.floor(r() * q.length)];
        if (z >= lo && z <= hi) got = [si, t];
      }
      lo /= 2; hi *= 2;
    }
    if (!got) break;
    used.add(got[0]);
    out.push(got);
  }
  return out;
}

// pick: 1 = higher, 0 = lower. Ties are never asked (MIN_Z > 0).
export function isUp(s, t) { return s.v[t + H] > s.v[t]; }
export function isRight(s, t, pick) { return (isUp(s, t) ? 1 : 0) === pick; }

// The fixed rules every series was vetted against (build.py --stats), scored on a day's
// rounds: "always higher", "always lower", and "the same way as the year before the chart
// ends". That last one picks nothing when either end of the year before is missing (a null
// current value once read as "lower": null > 0 is false) or the year was flat, and a round
// it does not pick is a round it does not get.
export function lastYearUp(s, t) {
  const p = s.v[t - H];
  return p == null || s.v[t] == null || p === s.v[t] ? null : s.v[t] > p;
}
export function ruleScores(series, rounds) {
  let up = 0, same = 0;
  for (const [si, t] of rounds) {
    const u = isUp(series[si], t);
    if (u) up++;
    if (lastYearUp(series[si], t) === u) same++;
  }
  return { up, down: rounds.length - up, same };
}
export function rulesLine(score, r) {
  const best = Math.max(r.up, r.down, r.same);
  const vs = score > best ? 'You beat all three.' : score === best ? 'You tied the best of them.'
    : `The best of them beat you by ${best - score}.`;
  return `On these ten, "always higher" got ${r.up}, "always lower" ${r.down}, and "same way as the year before" ${r.same}. ${vs}`;
}

// The end screen's record: every daily ten finished in this browser, scored again from its
// stored picks against the series list that day was dealt from, so nothing new is stored and
// days played before the record existed count too. best is the day's best fixed rule.
export function dayResult(series, rounds, picks) {
  let score = 0;
  rounds.forEach(([si, t], k) => { if (isRight(series[si], t, picks[k])) score++; });
  const r = ruleScores(series, rounds);
  return { score, best: Math.max(r.up, r.down, r.same) };
}
export function record(results) {
  const hist = Array(ROUNDS + 1).fill(0);
  let sum = 0, beat = 0, tied = 0;
  for (const { score, best } of results) {
    hist[score]++; sum += score;
    if (score > best) beat++; else if (score === best) tied++;
  }
  const n = results.length;
  return { n, mean: n ? sum / n : 0, beat, tied, hist };
}
export function recordLine(rec) {
  const days = (k) => `${k} day${k === 1 ? '' : 's'}`;
  return `Your record: ${days(rec.n)}, ${rec.mean.toFixed(1)} right on average. `
    + `You beat every fixed rule on ${days(rec.beat)} and tied the best on ${days(rec.tied)}.`;
}

// A rate (unit % or points) moves in points; a level (dollars, yen, an index) in percent.
export const isRate = (s) => s.unit.startsWith('%') || s.unit === 'points';

export function fmt(s, x) {
  const n = x.toLocaleString('en-US', { minimumFractionDigits: s.dp, maximumFractionDigits: s.dp });
  return s.fmt.replace('{}', n);
}

export function change(s, t) {
  const a = s.v[t], b = s.v[t + H];
  if (isRate(s)) {
    const d = Math.abs(b - a);
    return `${b > a ? 'up' : 'down'} ${d.toFixed(d < 0.1 ? 2 : s.dp || 1)} ${d === 1 ? 'point' : 'points'}`;
  }
  const p = Math.abs(100 * (b / a - 1));
  return `${b > a ? 'up' : 'down'} ${p < 1 ? p.toFixed(1) : Math.round(p)}%`;
}

export function verdict(s, t) {
  const end = monthLabel(monthKey(s.start, t + H));
  return `By ${end} it was ${fmt(s, s.v[t + H])}, ${change(s, t)} from ${fmt(s, s.v[t])}.`;
}

// How often this series was higher a year later, over every month of its record with both
// ends present: the base rate "always higher" plays against. A flat year counts as not higher,
// as it does in isUp. Shown after the answer, so it never leaks the round being asked.
export function baseRate(s) {
  let up = 0, n = 0, first = -1;
  for (let i = 0; i + H < s.v.length; i++) {
    if (s.v[i] == null || s.v[i + H] == null) continue;
    if (first < 0) first = i;
    n++; if (s.v[i + H] > s.v[i]) up++;
  }
  return { up, n, since: n ? monthKey(s.start, first).slice(0, 4) : null };
}
export function baseLine(s) {
  const b = baseRate(s);
  return b.n ? `Since ${b.since}, it was higher a year later in ${Math.round(100 * b.up / b.n)}% of months.` : '';
}

// Where a player can check the round at its source, once it is answered (never before: FRED's
// graph prints the last month's value, which is the answer). FRED's graph over exactly the
// chart's months, with the same arithmetic build.py does: a `yoy` series as its 12-month change,
// a weekly one averaged by month. SEAICE is NSIDC's, whose page takes no dates.
export const SOURCE_PAGES = { SEAICE: 'https://nsidc.org/data/g02135' };
export const YOY = ['CPIAUCSL'];
export const WEEKLY = ['MORTGAGE30US'];
export function sourceUrl(s, t) {
  if (SOURCE_PAGES[s.id]) return SOURCE_PAGES[s.id];
  const d = (i) => `${monthKey(s.start, i)}-01`;
  return `https://fred.stlouisfed.org/graph/?id=${s.id}&cosd=${d(t - HIST + 1)}&coed=${d(t + H)}` +
    (YOY.includes(s.id) ? '&transformation=pc1' : '') + (WEEKLY.includes(s.id) ? '&fq=Monthly&fam=avg' : '');
}
export const sourceName = (s) => SOURCE_PAGES[s.id] ? 'NSIDC' : 'FRED';

// Local calendar date, so "today's ten" turns over at the player's midnight.
export function dayKey(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// The first day a daily ten was served. ?day= plays any day from here up to yesterday.
export const FIRST_DAY = '2026-11-02';

// Which series file deals a day. A day's ten draws from the whole list, so a new series or a
// refreshed month re-deals every day, served ones included. That happened once: Arctic sea
// ice went live at 2026-11-05 03:22 UTC and re-dealt 11-02..11-04. So each list that served a
// day is kept as it was, and a day plays the list it was first dealt from. To change the data,
// copy series.json to the next series-N.json, add its row here with the first day it did NOT
// serve, then rebuild (the test's two-year hash fails until this table is right).
export const SERIES_FILES = [['2026-11-05', 'data/series-1.json'], ['2026-12-04', 'data/series-2.json']];
export const seriesFile = (key) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return 'data/series.json';
  const row = SERIES_FILES.find(([until]) => key < until);
  return row ? row[1] : 'data/series.json';
};

export function prevDay(key) {
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return dayKey(d);
}

export function pastDay(param, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(param || '')) return null;
  const d = new Date(param + 'T12:00:00');
  if (Number.isNaN(d.getTime()) || dayKey(d) !== param) return null;
  return param >= FIRST_DAY && param < today ? param : null;
}

export function missedDay(from, done) {
  for (let d = prevDay(from); d >= FIRST_DAY; d = prevDay(d)) if (!done(d)) return d;
  return null;
}

// Every earlier daily ten, newest first: the end screen lists them so a player can reach any
// day, not only the newest one they missed. scores maps a finished day to its score; a day
// absent from it is unplayed (score null). started maps a day left part-way to how many rounds
// were answered, so the list can say "resume" rather than "play" over a half-finished day.
export function pastDays(today, scores, started = {}) {
  const out = [];
  for (let d = prevDay(today); d >= FIRST_DAY; d = prevDay(d)) {
    const score = d in scores ? scores[d] : null;
    const done = score == null && started[d] > 0 && started[d] < ROUNDS ? started[d] : 0;
    out.push({ day: d, label: `${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${Number(d.slice(8))}`, score, started: done });
  }
  return out;
}
export function pastSummary(days) {
  const played = days.filter((d) => d.score != null).length;
  const part = days.filter((d) => d.started).length;
  return `Every earlier ten (${days.length} day${days.length === 1 ? '' : 's'}, ${played} played${part ? `, ${part} unfinished` : ''})`;
}
// The chip under a day's date, and what a screen reader hears for it.
export function dayChip(d) {
  if (d.score != null) return { text: `${d.score}/${ROUNDS}`, aria: `${d.day}: ${d.score} of ${ROUNDS} right` };
  if (d.started) return { text: `resume ${d.started}/${ROUNDS}`, aria: `${d.day}: unfinished, ${d.started} of ${ROUNDS} answered` };
  return { text: 'play', aria: `${d.day}: not played` };
}
// The link to the newest earlier day not finished; answered = rounds already given on it.
export function missedText(day, today, answered) {
  const y = day === prevDay(today);
  if (answered > 0 && answered < ROUNDS) return y ? `Finish yesterday's ten (${answered} of ${ROUNDS} done)` : `Finish the ten from ${day} (${answered} of ${ROUNDS} done)`;
  return y ? "Missed yesterday? Play yesterday's ten" : `Play the ten from ${day}`;
}

// With the fixed rules' scores (ruleScores) a third line says how hard the day was:
// a bare "6/10" cannot tell a friend whether always-lower got 9 or 3.
export const RULE_NAMES = { up: '"always higher"', down: '"always lower"', same: '"same way as the year before"' };
export function shareText(day, marks, r) {
  const score = marks.filter(Boolean).length;
  const head = `Which Way Next? ${day}: ${score}/${marks.length}\n${marks.map((m) => (m ? '🟩' : '🟥')).join('')}`;
  if (!r) return head;
  const k = ['up', 'down', 'same'].reduce((a, b) => (r[b] > r[a] ? b : a));
  const best = r[k], name = RULE_NAMES[k];
  const line = score > best ? `Beat every fixed rule; the best, ${name}, got ${best}.`
    : score === best ? `Tied the best fixed rule, ${name}, at ${best}.`
    : `The best fixed rule, ${name}, got ${best}.`;
  return `${head}\n${line}`;
}

export function streak(days, today) {
  const have = new Set(days);
  const d = new Date(today + 'T12:00:00');
  if (!have.has(today)) d.setDate(d.getDate() - 1);
  let n = 0;
  while (have.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// The chart's points: [i, value] for months lo..hi with a value, gaps skipped.
export function points(s, lo, hi) {
  const out = [];
  for (let i = Math.max(0, lo); i <= Math.min(hi, s.v.length - 1); i++) if (s.v[i] != null) out.push([i, s.v[i]]);
  return out;
}

// Where a year label centred on a tick at x sits so all of it stays inside a chart 0..W wide.
// The window starts and ends in the question's month, so a January question (and the three
// months either side of a January at either end) put a tick near an edge: until 2026-12-05 the
// label was centred there regardless, and 3 of that day's 10 charts showed "200" or "994".
// hw is half the label's width; the label moves only as far as it must, so it stays by its tick.
export const LABEL_HW = 15;  // "2004" at 12px tabular is 28px wide; 1px to spare each side
export function labelX(x, W, hw = LABEL_HW) {
  return Math.min(Math.max(x, hw), W - hw);
}

// Where the "?" sits (its baseline) in the shaded year before you answer. Until 2026-12-08 it
// was always at the band's middle, so when the question month's value sat mid-range the dashed
// level line ran straight through it (4 of that day's 10 charts, round 10 worst: fed funds 1971).
// It now goes to the middle of whichever side of the level line has more room; ties go above.
// QM_DY drops the baseline so the 44px glyph's ink is centred on that middle.
export const QM_DY = 12;
export function qmarkY(level, top, bottom) {
  return (level - top >= bottom - level ? (top + level) / 2 : (level + bottom) / 2) + QM_DY;
}

// Which month a finger or pointer at fraction f (0 = left edge of the plot, 1 = right) reads,
// for the chart of question t. Until 2026-12-06 only the range's top and bottom were labelled,
// so no other month could be read: not even the one a year before, which is what "same way as
// the year before" bets on. Before the answer, the reading stops at the question month, so it
// never gives away the year being asked about. A missing month reads the nearest one shown.
export function probeIndex(s, t, answered, f) {
  // months outside the data read as missing (undefined), so no clamp to the data is needed
  const lo = t - HIST + 1, hi = answered ? t + H : t;
  const want = Math.min(Math.max(Math.round(lo + f * (HIST - 1 + H)), lo), hi);
  for (let d = 0; d <= hi - lo; d++) {
    if (want - d >= lo && s.v[want - d] != null) return want - d;
    if (want + d <= hi && s.v[want + d] != null) return want + d;
  }
  return null;
}

// What the reading says: the month, its value, and how far it is from the question month.
export function probeText(s, i, t) {
  const n = Math.abs(i - t), d = n === 12 ? 'a year' : n % 12 === 0 ? `${n / 12} years` : `${n} month${n === 1 ? '' : 's'}`;
  return `${monthLabel(monthKey(s.start, i))}: ${fmt(s, s.v[i])}` + (i === t ? '' : `, ${d} ${i < t ? 'before' : 'after'}`);
}
