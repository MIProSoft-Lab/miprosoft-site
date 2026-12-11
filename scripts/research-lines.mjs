#!/usr/bin/env node
// Review the research lines: what is tagged with each one, and what is tagged
// with none. Prints Markdown, so it reads in a terminal and can be saved to a
// file (`npm run lines -- > lines.md`).
//
//   npm run lines                       every line, then everything untagged
//   npm run lines -- --line <slug>      one line only
//   npm run lines -- --untagged         only what has no line
//   npm run lines -- --details          with abstracts and summaries: material
//                                       to write a line's description
//
// Tags: publications in content/publication-lines.yaml, theses, tools,
// courses and news posts in their own entries (`lines`). Items a line
// features (its `featured`) are marked ★, and listed first.

import { group, researchLines, lineItems, lineFeatured, theses, tools, courses, languages } from '../src/lib/data.js';
import { readEntries, localize } from '../src/lib/content.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};
if (flag('help')) {
  console.log('Usage: npm run lines -- [--line <slug>] [--untagged] [--details]');
  process.exit(0);
}
const details = flag('details');
const onlyLine = option('line');
if (onlyLine && !researchLines.some((l) => l.id === onlyLine)) {
  console.error(`No research line "${onlyLine}". Lines: ${researchLines.map((l) => l.id).join(', ')}`);
  process.exit(1);
}

const lang = languages[0];
const text = (entry) => localize(entry, lang);
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const quote = (s) => (s ? `  > ${clean(s)}` : null);

// News posts are read here (lib/news.js needs Astro), with their `lines`.
const news = readEntries('content/news', { bundles: true })
  .map((entry) => ({ entry, id: entry.slug, date: String(entry.base.date ?? '').slice(0, 10), lines: [].concat(entry.base.lines ?? []) }))
  .sort((a, b) => b.date.localeCompare(a.date));

// One line of the report per item: "- 2026 · Title · where [slug]", with its
// research lines when listing untagged or several-line items.
const describe = {
  publications: (w) => [
    `- ${[w.date?.year, clean(w.title), clean(w.venue)].filter(Boolean).join(' · ')}`,
    details && quote(w.abstract || w.tldr),
  ],
  theses: (x) => [`- ${[x.year, x.title, x.student].filter(Boolean).join(' · ')} [${x.id}]`],
  tools: (x) => [`- ${text(x.entry).title} [${x.id}]`, details && quote(text(x.entry).summary)],
  courses: (x) => [`- ${text(x.entry).title} [${x.id}]`, details && quote(text(x.entry).summary)],
  news: (x) => [`- ${[x.date, text(x.entry).title].filter(Boolean).join(' · ')} [${x.id}]`, details && quote(text(x.entry).summary)],
};
const titles = { publications: 'Publications', theses: 'Theses', tools: 'Tools', courses: 'Courses', news: 'News posts' };
const singular = { publications: 'publication', theses: 'thesis', tools: 'tool', courses: 'course', news: 'news post' };
const count = (kind, n) => `${n} ${n === 1 ? singular[kind] : titles[kind].toLowerCase()}`;
const otherLines = (item, current) => {
  const others = (item.lines ?? []).filter((l) => l !== current);
  return others.length ? `  (also: ${others.join(', ')})` : '';
};

function section(kind, items, current, featured = []) {
  if (!items.length) return [];
  const sorted = [...items.filter((x) => featured.includes(x)), ...items.filter((x) => !featured.includes(x))];
  return [
    `### ${titles[kind]} (${items.length}${featured.length ? `, ${featured.length} featured` : ''})`,
    '',
    ...sorted.flatMap((x) => {
      const [first, ...rest] = describe[kind](x);
      const line = (featured.includes(x) ? first.replace(/^- /, '- ★ ') : first) + (current ? otherLines(x, current) : '');
      return [line, ...rest].filter(Boolean);
    }),
    '',
  ];
}

const out = [];
const all = { publications: group.works, theses, tools, courses, news };

if (!flag('untagged')) {
  for (const line of researchLines.filter((l) => !onlyLine || l.id === onlyLine)) {
    const items = { ...lineItems(line), news: news.filter((x) => x.lines.includes(line.id)) };
    const counts = Object.entries(items).filter(([, v]) => v.length).map(([k, v]) => count(k, v.length));
    const t = text(line.entry);
    out.push(`## ${t.title} [${line.id}]`, '', counts.join(' · ') || 'Nothing tagged yet.', '');
    if (details && t.summary) out.push(`Summary: ${clean(t.summary)}`, '');
    if (line.members.length) out.push(`Researchers: ${line.members.map((p) => p.name).join(', ')}`, '');
    const featured = lineFeatured(line);
    for (const kind of Object.keys(items)) out.push(...section(kind, items[kind], line.id, featured[kind]));
  }
}

if (!onlyLine) {
  const untagged = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.filter((x) => !x.lines?.length)]));
  const total = Object.values(untagged).reduce((n, v) => n + v.length, 0);
  out.push(`## Not in any research line (${total})`, '');
  if (!total) out.push('Everything is tagged.', '');
  for (const kind of Object.keys(untagged)) out.push(...section(kind, untagged[kind]));
}

console.log(out.join('\n').trimEnd());
