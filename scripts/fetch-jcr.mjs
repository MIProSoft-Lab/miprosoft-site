#!/usr/bin/env node
// Fetches Journal Impact Factors from the Clarivate Journals API for the
// journals of every member's works (data/orcid/*.json, with ISSNs from
// data/works.json), and writes data/jcr.json (same
// format as data/jcr.yaml, which takes precedence over it).
//
// Needs an API key with JCR access (https://developer.clarivate.com) in
// CLARIVATE_API_KEY; without one it does nothing.
//
// Usage: node scripts/fetch-jcr.mjs

import { readFile, writeFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { articleKey, orcidFile } from '../src/lib/articles.js';
import { readMembers } from '../src/lib/members.js';

const API = 'https://api.clarivate.com/apis/wos-journals/v1';
const apiKey = process.env.CLARIVATE_API_KEY ?? '';
if (!apiKey) {
  console.log('CLARIVATE_API_KEY not set: skipping JCR fetch (data/jcr.yaml is still used).');
  process.exit(0);
}

const root = new URL('..', import.meta.url);
const readJson = (path) => readFile(new URL(path, root), 'utf8').then(JSON.parse).catch(() => null);
const articles = (await readJson('data/works.json')) ?? {};
const works = [];
for (const m of readMembers()) {
  for (const ref of (await readJson(orcidFile(m.orcid)))?.works ?? []) {
    const article = articles[articleKey(ref)] ?? {};
    works.push({ ...ref, venue: ref.venue ?? article.venue, issn: article.issn, date: ref.date ?? article.date });
  }
}
const manual = parse(await readFile(new URL('data/jcr.yaml', root), 'utf8').catch(() => '')) ?? {};
const previous = (await readJson('data/jcr.json'))?.journals ?? [];

const normTitle = (s) => (s ?? '').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();

// Requests start at least this far apart, whatever runs in parallel, to keep
// under the API's per-second limit.
const INTERVAL = 350;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextSlot = 0;

async function get(path, retries = 3) {
  const slot = Math.max(Date.now(), nextSlot);
  nextSlot = slot + INTERVAL;
  await sleep(slot - Date.now());
  const res = await fetch(`${API}${path}`, {
    headers: { 'X-ApiKey': apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return null;
  if (res.status === 429 && retries > 0) {
    await sleep(2000);
    return get(path, retries - 1);
  }
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

// Journals to look up, with the years their works were published in.
const journals = [];
for (const w of works) {
  if (w.type !== 'journal-article' || !w.venue) continue;
  const issn = (w.issn ?? manual.journals?.find((j) => normTitle(j.title) === normTitle(w.venue))?.issn ?? []).map(String);
  if (!issn.length) continue;
  const same = journals.find((j) => j.issn.some((s) => issn.includes(s)));
  if (same) same.years.push(w.date?.year);
  else journals.push({ title: w.venue, issn, years: [w.date?.year] });
}

// JCR for year Y is released in June of Y+1, so the latest available year is
// the last or the one before. Fetch from the earliest publication year onwards.
const lastYear = new Date().getFullYear() - 1;

// The rank in the category with the best quartile, and the best position in it.
const position = (r) => {
  const [pos, total] = String(r.rank ?? '').split('/').map(Number);
  return pos > 0 && total > 0 ? pos / total : 1;
};
function bestRank(ranks = []) {
  return ranks
    .filter((r) => /^Q[1-4]$/.test(r.quartile))
    .sort((a, b) => a.quartile.localeCompare(b.quartile) || position(a) - position(b))[0];
}

// "COMPUTER SCIENCE, THEORY & METHODS" -> "Computer Science, Theory & Methods"
const titleCase = (s) =>
  s.toLowerCase().replace(/[a-z]+/g, (w, i) => (i && /^(and|of|the|in|for)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));

async function fetchJournal(j) {
  const old = previous.find((p) => p.issn?.some((s) => j.issn.includes(s)));
  const entry = { title: j.title, issn: j.issn, jif: { ...old?.jif } };
  try {
    // An ISSN can have several records, e.g. one per abbreviation the journal
    // has had, each with the reports of some years.
    const hits = (await get(`/journals?q=${encodeURIComponent(j.issn[0])}`))?.hits ?? [];
    if (!hits.length) {
      console.warn(`  Not in JCR: ${j.title} (${j.issn.join(', ')})`);
      return old;
    }
    entry.title = hits[0].name ?? j.title;
    const from = Math.min(...j.years.filter(Boolean), lastYear - 1);
    await Promise.all(hits.map(async ({ id }) => {
      const path = `/journals/${encodeURIComponent(id)}`;
      const years = ((await get(path))?.journalCitationReports ?? []).map((r) => r.year).filter((y) => y >= from);
      await Promise.all(years.map(async (year) => {
        const report = await get(`${path}/reports/year/${year}`);
        const jif = report?.metrics?.impactMetrics?.jif;
        const value = /\d/.test(jif ?? '') ? jif : null; // not "N/A"
        const rank = bestRank(report?.ranks?.jif);
        // Some journals have a category rank but no JIF.
        if (value == null && !rank) return;
        entry.jif[year] = {
          ...(value != null ? { value } : {}),
          ...(rank ? { quartile: rank.quartile, rank: rank.rank, category: titleCase(rank.category) } : {}),
        };
      }));
    }));
    console.log(`  ${entry.title}: ${Object.keys(entry.jif).join(', ') || 'no JIF'}`);
  } catch (err) {
    console.warn(`  JCR failed for ${j.title}: ${err.message}`);
  }
  return entry;
}

const out = (await Promise.all(journals.map(fetchJournal))).filter(Boolean);

await writeFile(new URL('data/jcr.json', root), JSON.stringify({ journals: out }, null, 2) + '\n');
console.log(`Wrote data/jcr.json: ${out.length} journals.`);
