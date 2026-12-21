// News posts: content/news/<slug>/index.yaml (all languages, edited in
// the CMS at /admin/), with their images in the same folder.
import { warn } from './warn.js';
import { peopleOf, group, tools, theses, courses, researchLines, workKey, workAnchor as workAnchorOf, defaultLang, linksOf, hostOf } from './data.js';
import { readEntries, localize, toDate } from './content.js';
import { loc } from './i18n.js';
import { courseUrl, thesisUrl, toolUrl } from './paths.js';
import { imageOf as bundleImage, renderMarkdown } from './bundle.js';
import { postNetworks, socialIcons } from './social.js';

const imageOf = (slug, name) => bundleImage('news', slug, name);

// "**Bold** [link](url) text" -> "Bold link text", for summaries made from the body.
const plainText = (md = '') =>
  md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s.*$/gm, ' ')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, ' ')
    .replace(/[`*_~]+/g, '')
    .replace(/^\s*>\s?/gm, ' ')
    .replace(/[#|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function excerpt(md, max = 220) {
  const text = plainText(md);
  if (text.length <= max) return text;
  return text.slice(0, text.lastIndexOf(' ', max)).replace(/[,;:.]$/, '') + '…';
}

// What a post is about: the group's publications (by workKey), tools, theses,
// courses and research lines (by slug) it lists in `publications`, `tools`,
// `theses`, `courses` and `lines`. A reference to something that doesn't exist
// stops the build, except to a publication the group no longer has (e.g. of a
// member who left), which is skipped with a warning. Research lines are not in the post's "Related": the post is
// listed on their pages.
const relatedKinds = {
  publications: () => group.works.map(workKey),
  tools: () => tools.map((x) => x.id),
  theses: () => theses.map((x) => x.id),
  courses: () => courses.map((x) => x.id),
  lines: () => researchLines.map((x) => x.id),
};
function relatedOf(base, path) {
  const related = {};
  for (const [kind, ids] of Object.entries(relatedKinds)) {
    const wanted = [].concat(base[kind] ?? []).map((x) => String(x).trim()).filter(Boolean);
    // Publications are matched whatever their capitals (a DOI's don't matter).
    const fold = (x) => (kind === 'publications' ? x.toLowerCase() : x);
    const known = new Map(ids().map((id) => [fold(id), id]));
    const missing = wanted.filter((x) => !known.has(fold(x)));
    if (missing.length && kind === 'publications') warn(`${path}: publications not found, skipped: ${missing.join(', ')}`);
    else if (missing.length) throw new Error(`${path}: ${kind} not found: ${missing.join(', ')}`);
    related[kind] = wanted.filter((x) => known.has(fold(x))).map((x) => known.get(fold(x)));
  }
  return related;
}

// The post's own publications on social networks (`linkedin`, `instagram`):
// [{ network, url }]. A URL that isn't on that network stops the build.
function socialOf(base, path) {
  return Object.entries(postNetworks).flatMap(([network, hosts]) => {
    const url = String(base[network] ?? '').trim();
    if (!url) return [];
    let host;
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {}
    if (!host || !hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      throw new Error(`${path}: ${network} must be a link to a post on ${socialIcons[network].name}, not "${url}"`);
    }
    return [{ network, url }];
  });
}

// The categories a post can have (`categories`): the sections of the main
// menu, named as in it (nav.<category> in the interface texts). An unknown one
// stops the build.
export const newsCategories = ['team', 'research', 'teaching', 'transfer', 'training'];
function categoriesOf(base, path) {
  const wanted = [...new Set([].concat(base.categories ?? []).map((x) => String(x).trim()).filter(Boolean))];
  const unknown = wanted.filter((x) => !newsCategories.includes(x));
  if (unknown.length) throw new Error(`${path}: unknown categories: ${unknown.join(', ')} (use ${newsCategories.join(', ')})`);
  return newsCategories.filter((x) => wanted.includes(x));
}

// Its tags (`tags`): free text, the same in every language, to filter the
// news page by. Spaces are tidied; the same tag written with different
// capitals counts once (the first spelling found is kept).
const tidyTag = (x) => String(x).normalize('NFC').trim().replace(/\s+/g, ' ');
const tagsOf = (base) => [...new Map([].concat(base.tags ?? []).map(tidyTag).filter(Boolean).map((x) => [x.toLocaleLowerCase(), x])).values()];
// A tag as it goes in an address (?tag=…) and in data-tags: lower case, no spaces.
export const tagKey = (tag) => tag.toLocaleLowerCase().replace(/\s+/g, '-');

let cache;

// All posts, newest first. Cached for the build; in dev, read every time so
// new and edited posts show up on reload.
export async function getPosts() {
  if (cache && !import.meta.env.DEV) return cache;
  cache = readEntries('content/news', { bundles: true })
    .map((entry) => {
      const { base, slug, path } = entry;
      const date = toDate(base.date);
      if (!date) throw new Error(`${path}: add a date (e.g. date: 2026-11-02)`);
      if (base.image && !imageOf(slug, base.image)) throw new Error(`${path}: image "${base.image}" not found next to it`);
      return {
        entry,
        slug,
        date,
        categories: categoriesOf(base, path),
        tags: tagsOf(base),
        image: imageOf(slug, base.image),
        authors: peopleOf(base.authors, base.guestAuthors),
        related: relatedOf(base, path),
        social: socialOf(base, path),
      };
    })
    .sort((a, b) => b.date - a.date || a.slug.localeCompare(b.slug));
  return cache;
}

// A post in one language: that version if it exists, otherwise the default
// language's, with `translated: false`.
export function inLanguage(post, lang) {
  const text = localize(post.entry, lang);
  return {
    ...post,
    lang: text.lang,
    translated: text.translated,
    title: text.title,
    summary: text.summary || excerpt(text.body),
    imageAlt: text.imageAlt ?? '',
    body: text.body ?? '',
    links: linksOf(text.links),
  };
}

// The post's Markdown as HTML. Images next to the post are resized and
// converted like the cover image.
export const renderBody = (post, lang) => renderMarkdown(post.body, 'news', post.slug, lang);

// The posts about one thing, newest first: postsAbout('tools', 'record'),
// postsAbout('publications', workKey(w)).
export async function postsAbout(kind, id) {
  const key = kind === 'publications' ? String(id).toLowerCase() : id;
  return (await getPosts()).filter((p) => p.related[kind]?.includes(key));
}

// What a post is about, in one language, for its "Related" section:
// [{ kind, title, href, meta, summary, year, lang, external }], in the order publications, tools, theses,
// courses, then the web pages in its `links` (the post in `lang`, from inLanguage).
export function relatedItems(post, lang) {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  const home = `${base}${lang}/`;
  const r = post.related;
  const L = (x) => loc(x, lang, defaultLang);
  const items = [];
  for (const key of r.publications) {
    const w = group.works.find((x) => workKey(x) === key);
    items.push({
      kind: 'publication', title: w.title, href: `${home}research/publications/#${workAnchorOf(w)}`,
      meta: [w.venue, w.date?.year].filter(Boolean).join(' · '),
    });
  }
  for (const id of r.tools) {
    const x = tools.find((t) => t.id === id);
    const text = localize(x.entry, lang);
    items.push({ kind: 'tool', title: text.title, href: toolUrl(x, lang), meta: '', lang: text.translated ? undefined : text.lang });
  }
  for (const id of r.theses) {
    const x = theses.find((t) => t.id === id);
    items.push({
      kind: 'thesis', title: x.title, href: thesisUrl(x, lang), year: x.year,
      meta: [x.student, L(x.degree)].filter(Boolean).join(' · '),
    });
  }
  for (const id of r.courses) {
    const x = courses.find((c) => c.id === id);
    const text = localize(x.entry, lang);
    items.push({
      kind: 'course', title: text.title, lang: text.translated ? undefined : text.lang,
      href: courseUrl(x, lang),
      meta: L(text.institution) || '', summary: text.summary || '',
    });
  }
  for (const l of post.links ?? []) {
    const host = hostOf(l.url);
    items.push({ kind: 'link', title: l.label, href: l.url, meta: l.label === host ? '' : host, external: true });
  }
  return items;
}
