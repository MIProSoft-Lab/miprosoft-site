import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { parseLooseDate } from './format.js';
import { articleKey, orcidFile } from './articles.js';
import { readMembers } from './members.js';
import { readEntries } from './content.js';
import { authorMatcher } from './authors.js';
import { warn } from './warn.js';

const file = (path) => resolve(process.cwd(), path);
const read = (path) => readFileSync(file(path), 'utf8');
const readYaml = (path) => (existsSync(file(path)) ? parse(read(path)) ?? {} : {});
const readJson = (path, fallback) => (existsSync(file(path)) ? JSON.parse(read(path)) : fallback);

export const config = readYaml('site.config.yaml');
export const languages = config.languages?.length ? config.languages : ['en'];
export const defaultLang = languages[0];
// GoatCounter counting address (analytics.goatcounter in site.config.yaml), or null.
export const goatcounter = config.analytics?.goatcounter || null;

const WORK_GROUPS = {
  journal: ['journal-article', 'review', 'journal-issue', 'magazine-article', 'newspaper-article', 'letter'],
  conference: ['conference-paper', 'conference-abstract', 'conference-poster', 'conference-output', 'conference-presentation', 'conference-proceedings'],
  preprint: ['preprint', 'working-paper', 'report', 'research-technique'],
  book: ['book', 'book-chapter', 'edited-book', 'book-review', 'encyclopedia-entry', 'dictionary-entry'],
  thesis: ['dissertation-thesis', 'supervised-student-publication'],
  data: ['data-set', 'software', 'data-management-plan', 'physical-object'],
};
export const workGroupOrder = [...Object.keys(WORK_GROUPS), 'other'];
const groupOf = (w) => {
  // Preprint servers are often registered in ORCID as journal articles.
  if (/rxiv/i.test(w.venue ?? '') || /^10\.1101\//.test(w.doi ?? '')) return 'preprint';
  return Object.keys(WORK_GROUPS).find((g) => WORK_GROUPS[g].includes(w.type)) ?? 'other';
};

const squash = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s);
const normTitle = (s) => (s ?? '').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();

// ---------- Works ----------

// What was fetched about each article (data/works.json), shared by all members.
const articles = readJson('data/works.json', {});

// An ORCID work reference plus its article data. ORCID wins for what the member
// entered (venue, date); the article fills the rest.
function withArticle(ref) {
  const { metadataFetched, venue, date, ...article } = articles[articleKey(ref)] ?? {};
  return { ...article, ...ref, venue: ref.venue ?? venue ?? null, date: ref.date ?? date ?? null };
}

function openAccessOf(w) {
  if (w.openAccess !== undefined && w.openAccess !== null) return w.openAccess || null;
  // SISTEDES (JISBD, JCIS…) publishes everything under CC licences, free for authors.
  if (/hdl\.handle\.net\/11705\//.test(w.url ?? '') && /^CC/i.test(w.license ?? '')) {
    return { status: 'diamond', license: w.license };
  }
  // CEUR-WS is an open-access publisher with no fees (CC BY 4.0).
  if (/ceur/i.test(`${w.venue} ${w.url}`)) return { status: 'diamond', license: 'cc-by' };
  return null;
}

function cleanWork(w) {
  const doiUrl = w.doi ? `https://doi.org/${w.doi}` : null;
  const sameAsDoi = (u) => u && doiUrl && u.toLowerCase() === doiUrl.toLowerCase();
  return {
    ...w,
    title: squash(w.title),
    venue: squash(w.venue),
    // Some sources use U+2010 (‐) instead of an ASCII hyphen in names.
    authors: w.authors?.map((a) => a.replace(/‐/g, '-')),
    url: doiUrl ?? w.url,
    openAccessUrl: sameAsDoi(w.openAccessUrl) ? null : w.openAccessUrl,
    openAccess: openAccessOf(w),
  };
}

// ORCID often holds the same work several times, and members share works.
// Merge works with the same title and year, or the same DOI, keeping the most
// complete record, filling its gaps from the others, and joining their members.
function dedupeWorks(works) {
  const byTitle = (w) => `${normTitle(w.title)}|${w.date?.year ?? ''}`;
  const score = (w) =>
    (w.doi ? 8 : 0) + (w.authors?.length ? 4 : 0) + (w.url && !/publons\.com/.test(w.url) ? 2 : 0) +
    (w.selected ? 16 : 0) + (w.venue?.length ?? 0) / 1000;
  const mergeBy = (list, key) => {
    const groups = new Map();
    list.forEach((w, i) => {
      const k = key(w) ?? `#${i}`;
      groups.set(k, [...(groups.get(k) ?? []), w]);
    });
    return [...groups.values()].map((dups) => {
      const [best, ...rest] = dups.sort((a, b) => score(b) - score(a));
      const merged = { ...best };
      for (const other of rest) {
        for (const [k, val] of Object.entries(other)) if (merged[k] == null || merged[k] === '') merged[k] = val;
      }
      merged.members = [...new Set(dups.flatMap((w) => w.members ?? []))];
      return merged;
    });
  };
  // By DOI, or by SISTEDES handle for works without one (articleKey).
  return mergeBy(mergeBy(works, byTitle), (w) => articleKey(w));
}

const byDateDesc = (a, b) =>
  (b.date?.year ?? 0) * 100 + (b.date?.month ?? 0) - ((a.date?.year ?? 0) * 100 + (a.date?.month ?? 0));

// ---------- Journal Impact Factors ----------

// data/jcr.json (from the Clarivate API, scripts/fetch-jcr.mjs) with
// data/jcr.yaml (entered by hand) taking precedence year by year.
function loadJournals() {
  const fetched = readJson('data/jcr.json', {}).journals ?? [];
  const manual = readYaml('data/jcr.yaml').journals ?? [];
  const journals = [];
  for (const j of [...fetched, ...manual]) {
    const issn = (j.issn ?? []).map((s) => String(s).toUpperCase());
    const same = journals.find((o) => o.issn.some((s) => issn.includes(s)) || normTitle(o.title) === normTitle(j.title));
    if (same) {
      same.issn = [...new Set([...same.issn, ...issn])];
      same.jif = { ...same.jif, ...j.jif };
    } else {
      journals.push({ title: j.title, issn, jif: { ...j.jif } });
    }
  }
  return journals;
}
const journals = loadJournals();

// Quartile and percentile follow from the rank ("12/131") the way JCR computes them.
function withRankStats(m) {
  const [pos, total] = String(m.rank ?? '').split('/').map(Number);
  if (!(pos > 0 && total >= pos)) return m;
  return {
    quartile: `Q${Math.ceil((pos / total) * 4)}`,
    percentile: Math.round(((total - pos + 0.5) / total) * 1000) / 10,
    ...m,
  };
}

// The JCR data of the publication year, or the latest available year otherwise.
// Some journals have a category rank but no JIF.
function impactFactorOf(w) {
  if (w.jif !== undefined) return w.jif;
  const issn = (w.issn ?? []).map((s) => s.toUpperCase());
  const journal =
    journals.find((j) => j.issn.some((s) => issn.includes(s))) ??
    journals.find((j) => w.venue && normTitle(j.title) === normTitle(w.venue));
  const years = Object.keys(journal?.jif ?? {}).filter((y) => journal.jif[y]?.value != null || journal.jif[y]?.rank).map(Number);
  if (!years.length) return null;
  const year = years.includes(w.date?.year) ? w.date.year : Math.max(...years);
  return { year, ...withRankStats(journal.jif[year]) };
}

// ---------- Members ----------

const shortLabel = (s) => s.replace(/\s+(author id|profile)$/i, '');
const globalOverrides = readYaml('data/overrides.yaml');
const sameDoi = (o, w) => o.doi && w.doi && String(o.doi).toLowerCase() === w.doi;

function loadMember({ id, orcid: orcidId, pi = false, ...manual }) {
  const orcid = readJson(orcidFile(orcidId), { person: {}, works: [] });

  const itemOverride = new Map((manual.items ?? []).map((o) => [Number(o.putCode), o]));
  const applyItems = (list = []) =>
    list
      .map((it) => ({ ...it, ...(itemOverride.get(it.putCode) ?? {}) }))
      .filter((it) => !it.hide);

  // Group-wide corrections first, then this member's.
  const workOverride = (w) => ({
    ...(globalOverrides.works ?? []).find((o) => sameDoi(o, w)),
    ...(manual.works ?? []).find((o) => sameDoi(o, w) || (o.putCode && Number(o.putCode) === w.putCode)),
  });

  const allWorks = dedupeWorks(
    (orcid.works ?? [])
      .map((ref) => cleanWork({ ...withArticle(ref), ...workOverride(ref), members: [id] }))
      .filter((w) => !w.hide),
  ).map((w) => {
    const work = { ...w, group: groupOf(w) };
    if (work.group === 'journal') work.jif = impactFactorOf(work);
    return work;
  });

  // ORCID works of type "lecture-speech" are listed as talks, not publications.
  const talks = [
    ...allWorks
      .filter((w) => w.type === 'lecture-speech')
      .map((w) => ({ title: w.title, event: w.venue, date: w.date, url: w.url })),
    ...(manual.talks ?? []).map((t) => ({ ...t, date: parseLooseDate(t.date) })),
  ].sort(byDateDesc);

  const works = allWorks.filter((w) => w.type !== 'lecture-speech').sort(byDateDesc);

  const person = orcid.person ?? {};
  const profile = manual.profile ?? {};
  const nameVariants = manual.nameVariants?.length
    ? manual.nameVariants
    : [person.name, ...(person.otherNames ?? []), manual.name].filter(Boolean);

  const name = manual.name || person.name || id;
  const employment = applyItems(orcid.employment);

  return {
    id,
    name,
    // Principal investigator (`pi: true` in their file).
    pi: Boolean(pi),
    // "Antonio Crespi Tobeña" -> "AC": shown when there is no photo.
    initials: (person.givenNames && person.familyName
      ? [person.givenNames, person.familyName]
      : name.split(/\s+/)
    ).map((n) => n.trim().charAt(0).toUpperCase()).slice(0, 2).join(''),
    // Shown under the name when there is no title: the current (or latest) job.
    affiliation: employment[0] ?? null,
    orcidId: orcid.orcid ?? orcidId,
    lastModified: orcid.lastModified,
    sections: manual.sections ?? config.sections ?? [],
    collapsed: manual.collapsed ?? config.collapsed ?? [],
    profile: {
      name,
      title: profile.title,
      email: profile.email || person.emails?.[0] || '',
      location: profile.location,
      photo: profile.photo,
      links: [
        ...(person.links ?? []),
        ...(person.identifiers ?? []).filter((i) => i.url).map((i) => ({ label: i.type, url: i.url })),
        ...(profile.links ?? []),
      ]
        .map((l) => ({ ...l, label: shortLabel(l.label) }))
        .filter((l) => !(profile.hideLinks ?? []).some((h) => l.label.toLowerCase() === String(h).toLowerCase())),
      keywords: person.keywords ?? [],
    },
    about: manual.about ?? person.biography,
    nameVariants,
    familyName: person.familyName ?? '',
    givenNames: person.givenNames ?? '',
    employment,
    education: applyItems([...(orcid.education ?? []), ...(orcid.qualifications ?? [])]),
    distinctions: applyItems(orcid.distinctions),
    invitedPositions: applyItems(orcid.invitedPositions),
    memberships: applyItems(orcid.memberships),
    service: applyItems(orcid.service),
    funding: applyItems(orcid.funding),
    peerReview: orcid.peerReview ?? [],
    works,
    talks,
    teaching: manual.teaching ?? [],
    supervision: manual.supervision ?? [],
    software: manual.software ?? [],
    skills: manual.skills ?? [],
    languages: manual.languages ?? [],
  };
}

export const members = readMembers().map(loadMember);
export const memberById = new Map(members.map((m) => [m.id, m]));
// Members as listed on the team page: principal investigators first,
// otherwise by their `order`.
export const team = [...members].sort((a, b) => b.pi - a.pi);

// ---------- Group ----------

// The group's publications: every member's works, once each, with the ids of
// the members who list them in `members`. Per-member choices (selected) are dropped.
// A publication's stable key, used by news posts to point at it: its DOI or
// Sistedes handle ("doi:10.…", "hdl:11705/…"), or else its title ("title:…").
export const workKey = (w) => articleKey(w) ?? `title:${normTitle(w.title)}`;
// The id of a publication's entry in the lists (pub-doi-10-1016-…), so other
// pages can link to it.
export const workAnchor = (w) => `pub-${workKey(w).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

const groupWorks = dedupeWorks(members.flatMap((m) => m.works.map(({ selected, ...w }) => w))).sort(byDateDesc);

export const group = {
  name: config.group?.name ?? '',
  fullName: config.group?.fullName ?? '',
  description: config.group?.description ?? '',
  institution: config.group?.institution ?? null,
  // Social networks with a URL, in a fixed order: [{ network, url }].
  social: ['linkedin', 'instagram']
    .map((network) => ({ network, url: String(config.group?.social?.[network] ?? '').trim() }))
    .filter((s) => s.url),
  works: groupWorks,
  lastModified: members.map((m) => m.lastModified).filter(Boolean).sort().at(-1) ?? null,
};

// ---------- Content edited in the CMS ----------

// Members (by id, linked to their profiles) and other people (by name), e.g.
// a course's instructors or a thesis's supervisors. Other people whose name is
// that of a collaborator get `collaborator`, to link to their card on the team page.
export const peopleOf = (ids, guests) => [
  ...(ids ?? []).map((id) => {
    const member = memberById.get(id);
    return member ? { id, name: member.name, member } : { name: id };
  }),
  ...(guests ?? []).filter(Boolean).map((name) => {
    const collaborator = collaboratorByName().get(normalizeName(name));
    return collaborator ? { name: collaborator.name, collaborator } : { name };
  }),
];
const normalizeName = (name) => String(name).normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
// Built on first use: peopleOf() is defined before the collaborators are loaded.
let collaboratorsByName;
const collaboratorByName = () => (collaboratorsByName ??= new Map(collaborators.map((c) => [normalizeName(c.name), c])));

// A field per language, for loc(): { en: 'Associate professor', ca: … }. For
// entries whose name or title is not translated, so localize() does not apply.
const perLanguage = (entry, key) => Object.fromEntries(languages.map((l) => [l, entry.data[l]?.[key] ?? '']));

export const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};
// [{ label, url }] from the CMS: entries without a URL are dropped, and a link
// without a label shows the site's name ("https://www.uib.es/…" -> "uib.es").
export const linksOf = (links) => (links ?? []).filter((l) => l?.url).map((l) => ({ url: l.url, label: l.label || hostOf(l.url) }));

const initialsOf = (name) => name.split(/\s+/).filter(Boolean).map((n) => n.charAt(0).toUpperCase()).slice(0, 2).join('');

// The entries of content/<dir>/ (all languages, edited in the CMS at /admin/),
// as `map` makes them from { entry, id, order, base }, listed by `order` (if
// they have one) and then by `name`, or by `sort` if given. Entries `map`
// returns nothing for are left out.
function loadCollection(dir, map, { sort, bundles = false, name = (x) => x.entry.base.title } = {}) {
  return readEntries(`content/${dir}`, { bundles })
    .map((entry) => map({ entry, id: entry.slug, order: Number(entry.base.order ?? 999), base: entry.base }))
    .filter(Boolean)
    .sort(sort ?? ((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(name(a) ?? '').localeCompare(String(name(b) ?? ''))));
}

// People outside the group who work with it. Each one has a page at
// /<lang>/team/collaborators/<id>/ with their contributions to the group (see
// below); their own works are not fetched, only those of the members.
// For author lists, "José María Gilabert Flor" is taken as given names
// "José María" and family names "Gilabert Flor" (the last two words, or the
// last one in a two-word name); `nameVariants` adds other spellings.
const splitName = (name) => {
  const words = name.split(/\s+/);
  const n = words.length >= 3 ? words.length - 2 : Math.max(words.length - 1, 1);
  return { givenNames: words.slice(0, n).join(' '), familyName: words.slice(n).join(' ') };
};
export const collaborators = loadCollection('collaborators', ({ entry, id, order, base: b }) => {
  const name = String(b.name ?? '').trim();
  if (!name) return null;
  return {
    entry,
    id,
    order,
    name,
    collaborator: true,
    nameVariants: [name, ...[].concat(b.nameVariants ?? []).map((v) => String(v).trim()).filter(Boolean)],
    ...splitName(name),
    initials: initialsOf(name),
    role: perLanguage(entry, 'role'),
    institution: perLanguage(entry, 'institution'),
    links: linksOf(b.links),
    profile: { photo: b.photo },
  };
}, { name: (c) => c.name });

// The group's research lines. Each one has its own page listing what is tagged
// with it: the publications, theses, tools, courses and news posts that name
// it in their `lines`. Its `featured` picks, per type, up to five of those that
// best represent it, shown first on its page (see lineFeatured):
//   featured:
//     publications: [doi:10.…]     # workKeys
//     courses: [project-management] # slugs, as theses and tools
export const featuredKinds = ['publications', 'theses', 'tools', 'courses'];
export const FEATURED_MAX = 5;
export const researchLines = loadCollection('research-lines', ({ entry, id, order, base: b }) => ({
  entry,
  id,
  order,
  members: peopleOf(b.members),
  featured: Object.fromEntries(featuredKinds.map((k) => [k, [].concat(b.featured?.[k] ?? []).map((x) => String(x).trim()).filter(Boolean)])),
}));

// The research lines an entry is tagged with (its `lines`), by slug. A line
// that doesn't exist stops the build.
const lineIds = new Set(researchLines.map((l) => l.id));
function linesOf(b, entry) {
  const ids = [...new Set([].concat(b.lines ?? []).map((x) => String(x).trim()).filter(Boolean))];
  const missing = ids.filter((x) => !lineIds.has(x));
  if (missing.length) throw new Error(`${entry.path}: research lines not found: ${missing.join(', ')}`);
  return ids;
}

// Publications come from ORCID, so their tags are kept apart, in
// content/publication-lines.yaml (edited in the CMS under Publications):
//   publications:
//     - publication: doi:10.1016/j.future.2026.108873   # its workKey
//       lines: [intelligent-systems-engineering]
// Each of the group's works gets `lines` (empty if untagged). A publication the
// group no longer has (e.g. of a member who left) is skipped, with a warning.
const PUBLICATION_LINES = 'content/publication-lines.yaml';
{
  const byKey = new Map(group.works.map((w) => [workKey(w).toLowerCase(), w]));
  for (const w of group.works) w.lines = [];
  for (const row of readYaml(PUBLICATION_LINES).publications ?? []) {
    const key = String(row?.publication ?? '').trim();
    if (!key) continue;
    const work = byKey.get(key.toLowerCase());
    if (!work) {
      warn(`${PUBLICATION_LINES}: publication not found, skipped: ${key}`);
      continue;
    }
    work.lines = [...new Set([...work.lines, ...linesOf(row, { path: `${PUBLICATION_LINES} (${key})` })])];
  }
}

// Courses taught by members of the group, current and past: newest first, by
// start (or end) date; courses without dates last. `order` (then the title)
// only decides between courses that start in the same month.
export const courseTypes = ['postgraduate', 'master', 'microcredential', 'in-house', 'workshop', 'online', 'other'];
// The groups of course types, in this order: on the profiles' "Specialised
// training" section, and in the type labels. Every type is in one group.
export const trainingPages = [
  { id: 'postgraduate', types: ['postgraduate', 'master'] },
  { id: 'microcredentials', types: ['microcredential'] },
  { id: 'in-company', types: ['in-house'] },
  { id: 'other', types: ['workshop', 'online', 'other'] },
];
// The broad themes the group offers in-company training on
// (content/training-topics/<slug>.yaml), by `order`: listed on the Specialised
// training page, each with the courses that name it as their `topic`.
export const trainingTopics = loadCollection('training-topics', ({ entry, id, order }) => ({ entry, id, order }));
function topicOf(b, entry) {
  const id = String(b.topic ?? '').trim();
  if (id && !trainingTopics.some((x) => x.id === id)) throw new Error(`${entry.path}: training topic not found: ${id}`);
  return id || null;
}
const monthsOf = (d) => (d ? d.year * 12 + (d.month ?? 1) : -Infinity);
// A course's previous editions (its `editions`), newest first. The course's own
// fields are those of its latest edition, whose number is `edition`.
const editionsOf = (b) => [].concat(b.editions ?? []).filter(Boolean).map((e) => ({
  number: e.number,
  start: parseLooseDate(e.start),
  end: parseLooseDate(e.end),
  format: e.format,
  ects: e.ects,
  hours: e.hours,
  organisation: e.organisation,
  url: e.url,
  instructors: peopleOf(e.instructors, e.guestInstructors),
}))
  .filter((e) => e.number || e.start || e.end)
  .sort((a, b) => monthsOf(b.start ?? b.end) - monthsOf(a.start ?? a.end) || (b.number ?? 0) - (a.number ?? 0));
export const courses = loadCollection('courses', ({ entry, id, order, base: b }) => ({
  entry,
  id,
  order,
  type: courseTypes.includes(b.type) ? b.type : 'other',
  topic: topicOf(b, entry),
  edition: b.edition,
  editions: editionsOf(b),
  start: parseLooseDate(b.start),
  end: parseLooseDate(b.end),
  format: b.format,
  languages: b.languages ?? [],
  ects: b.ects,
  hours: b.hours,
  url: b.url,
  // Taught when someone asks for it (e.g. in-house for a company), with no dates of its own.
  onDemand: Boolean(b.onDemand),
  // Currently offered: listed on the Specialised training page; the others
  // only show there when its status filter is set to all courses.
  active: Boolean(b.active),
  // Courses with page text get a page of their own (/<lang>/training/<slug>/).
  hasPage: languages.some((l) => String(entry.data[l]?.body ?? '').trim()),
  instructors: peopleOf(b.instructors, b.guestInstructors),
  lines: linesOf(b, entry),
}), {
  sort: (a, b) =>
    monthsOf(b.start ?? b.end) - monthsOf(a.start ?? a.end) || a.order - b.order ||
    String(a.entry.base.title ?? '').localeCompare(String(b.entry.base.title ?? '')),
});

// PhD, master's and bachelor's theses supervised by members, newest first (by
// year: of the defence, or of the start if ongoing; ongoing first within a year).
// Each has a `status`: `open` (a proposal open to candidates, with no student
// yet), `ongoing`, `defended` (the default) or `hidden` (kept in its file but
// shown nowhere). `theses` holds the ongoing and defended ones; the open
// proposals are in `thesisProposals`.
export const thesisTypes = ['phd', 'master', 'bachelor'];
const thesisStatuses = ['open', 'ongoing', 'defended', 'hidden'];
// The pages of the Teaching menu (/<lang>/teaching/<page>/), in its order: one
// per type of thesis.
export const thesisPages = [
  { id: 'bachelor-theses', type: 'bachelor' },
  { id: 'master-theses', type: 'master' },
  { id: 'phd-theses', type: 'phd' },
];
export const thesisPageOf = (thesis) => thesisPages.find((p) => p.type === thesis.type).id;
const allTheses = loadCollection('theses', ({ entry, id, base: b }) => {
  const title = String(b.title ?? '').trim();
  const status = thesisStatuses.includes(b.status) ? b.status : 'defended';
  if (!title || status === 'hidden') return null;
  return {
    entry,
    id,
    type: thesisTypes.includes(b.type) ? b.type : 'phd',
    title,
    student: String(b.student ?? '').trim(),
    year: b.year ? Number(b.year) : null,
    status,
    ongoing: status === 'ongoing',
    proposal: status === 'open',
    // What the thesis is about, translated: shown under its title (above all for proposals).
    description: perLanguage(entry, 'description'),
    // The title is in the thesis's own language; these are translated.
    degree: perLanguage(entry, 'degree'),
    institution: perLanguage(entry, 'institution'),
    supervisors: peopleOf(b.supervisors, b.guestSupervisors),
    // People who helped without being supervisors ("With the support of").
    support: peopleOf(b.support, b.guestSupport),
    url: b.url || '',
    // For an open proposal: its page on the university's official tool, to apply.
    applyUrl: status === 'open' ? String(b.applyUrl ?? '').trim() : '',
    // The slug of the tool the thesis developed (content/tools/<slug>/), if any.
    tool: b.tool || '',
    lines: linesOf(b, entry),
  };
}, { sort: (a, b) => (b.year ?? 0) - (a.year ?? 0) || b.ongoing - a.ongoing || a.title.localeCompare(b.title) });
export const theses = allTheses.filter((x) => !x.proposal);
// Open proposals, by title: shown first on the Teaching page of their type.
export const thesisProposals = allTheses.filter((x) => x.proposal).sort((a, b) => a.title.localeCompare(b.title));

// Each member's supervised (or supported) theses, for the "Theses" section of their profile.
for (const m of members) m.theses = theses.filter((x) => [...x.supervisors, ...x.support].some((p) => p.id === m.id));

// Each member's courses (as an instructor), for the "Courses" section of their profile.
for (const m of members) m.courses = courses.filter((c) => c.instructors.some((p) => p.id === m.id));

// Each collaborator's contributions to the group, for their page: the group's
// works they co-authored (as found in the members' ORCID records; members win
// over collaborators when an author matches both), and the courses and theses
// that name them.
{
  const personOf = authorMatcher([...members, ...collaborators]);
  const isThem = (c) => (p) => p.collaborator === c;
  for (const c of collaborators) {
    c.works = group.works.filter((w) => (w.authors ?? []).some((a) => personOf(a) === c));
    c.courses = courses.filter((x) => x.instructors.some(isThem(c)));
    c.theses = theses.filter((x) => [...x.supervisors, ...x.support].some(isThem(c)));
  }
}

// Tools the group has developed (the Products of the Transfer menu):
// content/tools/<slug>/index.yaml, with their images next to it. Each one is
// listed, as a card, on /<lang>/transfer/products/ and has a page of its own at
// /<lang>/transfer/products/<slug>/. Their links are per language (see ToolCard).
export const tools = loadCollection('tools', ({ entry, id, order, base: b }) => ({
  entry,
  id,
  order,
  image: b.image || '',
  lines: linesOf(b, entry),
}), { bundles: true });

// Research projects (content/projects/<slug>.yaml), newest first by start
// date; listed on /<lang>/research/projects/, which is only built when there is one.
export const projects = loadCollection('projects', ({ entry, id, order, base: b }) => ({
  entry,
  id,
  order,
  acronym: String(b.acronym ?? '').trim(),
  reference: String(b.reference ?? '').trim(),
  start: parseLooseDate(b.start),
  end: parseLooseDate(b.end),
  url: b.url || '',
  // Principal investigators first, then the rest of the team.
  pis: peopleOf(b.pis, b.guestPis),
  researchers: peopleOf(b.researchers, b.guestResearchers),
  lines: linesOf(b, entry),
}), {
  sort: (a, b) => monthsOf(b.start ?? b.end) - monthsOf(a.start ?? a.end) || a.order - b.order ||
    String(a.entry.base.title ?? '').localeCompare(String(b.entry.base.title ?? '')),
});

// The Specialised training page's own content (content/pages/training/index.yaml,
// with its logo next to it): an introduction (Markdown, per language) and the
// logo of Project Management UIB, shown at its top.
const trainingPageData = readYaml('content/pages/training/index.yaml');
export const trainingPage = {
  entry: { slug: 'training', path: 'content/pages/training/index.yaml', data: trainingPageData, base: trainingPageData[defaultLang] ?? {} },
  logo: trainingPageData[defaultLang]?.logo || '',
  logoDark: trainingPageData[defaultLang]?.logoDark || '', // for the dark theme, optional
};

// Specialised consulting services the group offers (content/consulting/<slug>.yaml),
// by `order`; listed on /<lang>/transfer/consulting/, which is only built when there is one.
export const consulting = loadCollection('consulting', ({ entry, id, order, base: b }) => ({
  entry,
  id,
  order,
  lines: linesOf(b, entry),
}));

// The pages of the Teaching menu that have content, in menu order: only these
// are built and listed in the navigation.
export const shownThesisPages = thesisPages.filter((p) => allTheses.some((x) => x.type === p.type));

// What is tagged with a research line, for its page (news posts are in
// lib/news.js: postsAbout('lines', id)).
export const lineItems = (line) => ({
  publications: group.works.filter((w) => w.lines.includes(line.id)),
  theses: theses.filter((x) => x.lines.includes(line.id)),
  tools: tools.filter((x) => x.lines.includes(line.id)),
  courses: courses.filter((x) => x.lines.includes(line.id)),
});
// A line's featured items, per type, in the order of its lists (newest first).
// Each must be tagged with the line, and there can be at most FEATURED_MAX of
// a type: otherwise the build stops. A publication the group no longer has is
// skipped, with a warning.
const idOf = { publications: (w) => workKey(w).toLowerCase(), theses: (x) => x.id, tools: (x) => x.id, courses: (x) => x.id };
export function lineFeatured(line) {
  const items = lineItems(line);
  return Object.fromEntries(featuredKinds.map((kind) => {
    const where = `${line.entry.path}: featured ${kind}`;
    let wanted = line.featured[kind];
    if (kind === 'publications') {
      wanted = wanted.map((x) => x.toLowerCase()).filter((x) => {
        const found = group.works.some((w) => idOf.publications(w) === x);
        if (!found) warn(`${where} not found, skipped: ${x}`);
        return found;
      });
    }
    if (wanted.length > FEATURED_MAX) throw new Error(`${where}: at most ${FEATURED_MAX}, not ${wanted.length}`);
    const missing = wanted.filter((x) => !items[kind].some((it) => idOf[kind](it) === x));
    if (missing.length) throw new Error(`${where} not tagged with this line: ${missing.join(', ')}`);
    return [kind, items[kind].filter((it) => wanted.includes(idOf[kind](it)))];
  }));
}
for (const line of researchLines) lineFeatured(line);

// The research lines of a publication, thesis, tool, course…, in their order.
export const linesFor = (item) => researchLines.filter((l) => (item.lines ?? []).includes(l.id));

// The kinds of publication listed on a member's profile (the rest, such as
// preprints and datasets, are only on the group's publications page), and how
// many years, the current one included, are shown before "Earlier years".
export const profileWorkGroups = ['journal', 'conference', 'book'];
export const profileRecentYears = 3;
export const profileWorks = (cv) => cv.works.filter((w) => profileWorkGroups.includes(w.group));

export function hasContent(cv, section) {
  if (section === 'theses') return cv.theses.length > 0;
  if (section === 'about') return Boolean(cv.about) || cv.profile.keywords.length > 0;
  if (section === 'publications') return profileWorks(cv).length > 0;
  return Array.isArray(cv[section]) && cv[section].length > 0;
}
