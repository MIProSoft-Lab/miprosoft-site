#!/usr/bin/env node
// Writes public/admin/config.yml, the configuration of the content editor
// (Sveltia CMS, https://sveltiacms.app) served at /admin/. It is generated so it
// follows the site: languages and repository from site.config.yaml, members
// (for authors and instructors) from their ORCID records, and one field per
// interface text from content/translations/<default language>.yaml.
//
// Runs before `npm run dev` and `npm run build`; run it by hand with
// `npm run cms:config` after changing members, languages or translation keys.

import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { parse, stringify } from 'yaml';
import { group, workKey } from '../src/lib/data.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const readJson = (path) => read(path).then(JSON.parse).catch(() => null);

const config = parse(await read('site.config.yaml')) ?? {};
const languages = config.languages?.length ? config.languages : ['en'];
const defaultLang = languages[0];
if (!config.cms?.repo) throw new Error('Set cms.repo (owner/repository) in site.config.yaml');

// Members as options for authors and instructors: "Name" -> id.
const people = await Promise.all(
  (config.members ?? []).map(async (m) => {
    const person = (await readJson(`data/orcid/${String(m.orcid).trim()}.json`))?.person;
    const own = parse(await read(`data/people/${m.id}.yaml`).catch(() => '')) ?? {};
    return { label: own.profile?.name || person?.name || m.id, value: m.id };
  }),
);

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
const languageOptions = [...new Set([...languages, 'en', 'ca', 'es'])].map((l) => ({ label: languageNames.of(l), value: l }));

// ---------- Interface texts ----------

const TEMPLATE_HINTS = {
  citations: 'Number of citations. {n} is replaced by the number.',
  reviews: 'Number of peer reviews. {n} is replaced by the number.',
  showing: '{n} and {total} are replaced by numbers.',
  jifTooltip: '{year} is replaced by the year.',
  jcrTooltip: '{year} is replaced by the year.',
  'news.notTranslated': '{language} is replaced by the name of the language the post is shown in.',
  'courses.ects': '{n} is replaced by the number of credits.',
  'courses.hours': '{n} is replaced by the number of hours.',
};

// "hIndex" -> "H index", "oaStatus" -> "Oa status"
const human = (key) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])(?=[a-z])/g, (m, c) => ` ${c.toLowerCase()}`);

function textFields(obj, path = []) {
  return Object.entries(obj).map(([key, value]) => {
    const id = [...path, key].join('.');
    const hint = TEMPLATE_HINTS[id];
    const base = { name: key, label: human(key), i18n: true, required: false, ...(hint ? { hint } : {}) };
    if (value && typeof value === 'object' && ('one' in value || 'other' in value)) {
      return {
        ...base,
        widget: 'object',
        fields: [
          { name: 'one', label: 'Exactly one', widget: 'string', i18n: true, required: false },
          { name: 'other', label: 'Any other number', widget: 'string', i18n: true, required: false },
        ],
      };
    }
    if (value && typeof value === 'object') {
      return { ...base, widget: 'object', collapsed: true, fields: textFields(value, [...path, key]) };
    }
    return { ...base, widget: String(value ?? '').length > 70 ? 'text' : 'string' };
  });
}

const texts = parse(await read(`content/translations/${defaultLang}.yaml`)) ?? {};

// ---------- Collections ----------

const memberSelect = (name, label, hint) => ({
  name, label, widget: 'select', multiple: true, required: false, options: people, hint,
});
const guestList = (name, label) => ({
  name, label, widget: 'list', required: false, hint: 'People who are not members of the group.',
  field: { name: 'name', label: 'Name', widget: 'string' },
});
// "Courses are listed by this number, lowest first."
const orderField = (hint) => ({ name: 'order', label: 'Order', widget: 'number', value_type: 'int', required: false, hint });
// A list of { label, url }; `i18n`: a list per language, so the texts can be translated.
const linksField = ({ hint, example, i18n = false }) => ({
  name: 'links', label: 'Links', widget: 'list', ...(i18n ? { i18n: true } : {}), required: false, label_singular: 'Link',
  hint,
  summary: '{{label}} · {{url}}',
  fields: [
    { name: 'label', label: 'Text', widget: 'string', required: false, hint: `E.g. "${example}". If empty, the site name is shown.` },
    { name: 'url', label: 'URL', widget: 'string', pattern: ['^(https?://|mailto:)', 'A full address starting with https:// (or mailto:)'] },
  ],
});
// Options of a select from interface texts, e.g. texts.courses.types: { master: "Master's", … }.
const optionsFrom = (labels) => Object.entries(labels ?? {}).map(([value, label]) => ({ label, value }));
// A collection of entries in content/<name>/<slug>.yaml, every language in one file.
const folderCollection = ({ name, label, label_singular, description, ...rest }) => ({
  name, label, label_singular, description,
  folder: `content/${name}`,
  extension: 'yaml',
  format: 'yaml',
  create: true,
  i18n: true,
  ...rest,
});

// The group's publications, as options for the publications a post is about:
// "2026 · Title (Venue)" -> its key (DOI, handle or title; see workKey).
const publicationOptions = group.works.map((w) => ({
  label: [w.date?.year, w.title].filter(Boolean).join(' · ') + (w.venue ? ` (${w.venue})` : ''),
  value: workKey(w),
}));
// Several entries of another collection, by slug.
const relatedField = (collection, label, field, hint, display = [`{{${field}}}`]) => ({
  name: collection, label, widget: 'relation', collection, multiple: true, required: false,
  search_fields: [field], value_field: '{{slug}}', display_fields: display, hint,
});

// The research lines an entry belongs to: it is listed on their pages.
const linesField = (what) => ({
  name: 'lines', label: 'Research lines', widget: 'relation', collection: 'research-lines', multiple: true, required: false,
  search_fields: ['title'], value_field: '{{slug}}', display_fields: ['title'],
  hint: `The research lines ${what} belongs to. It is listed on their pages (Research › Research lines).`,
});

const news = {
  name: 'news',
  label: 'News',
  label_singular: 'Post',
  description: 'News posts. The latest three are shown on the home page.',
  folder: 'content/news',
  path: '{{slug}}/index',
  extension: 'yaml',
  format: 'yaml',
  // Images are kept in each post's folder.
  media_folder: '',
  public_folder: '',
  create: true,
  i18n: true,
  summary: '{{date}} · {{title}}',
  sortable_fields: ['date', 'title'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string', i18n: true },
    { name: 'date', label: 'Date', widget: 'datetime', type: 'date' },
    {
      name: 'categories', label: 'Categories', widget: 'select', multiple: true, required: false,
      hint: 'The sections of the website the news is about; one or more. The news page can be filtered by them.',
      options: ['team', 'research', 'teaching', 'transfer', 'training'].map((value) => ({ label: texts.nav?.[value] ?? value, value })),
    },
    {
      name: 'tags', label: 'Tags', widget: 'list', required: false,
      hint: 'Free words or short phrases, separated by commas, e.g. "Machine learning, ISO 21500". They are the same in every language; the news page can be filtered by them. Reuse the spelling of tags already in use, so they group together.',
    },
    memberSelect('authors', 'Authors', 'Group members; they link to their profiles.'),
    guestList('guestAuthors', 'Other authors'),
    { name: 'image', label: 'Cover image', widget: 'image', required: false },
    { name: 'imageAlt', label: 'Cover image description', widget: 'string', i18n: true, required: false, hint: 'What the picture shows, for people who cannot see it.' },
    { name: 'summary', label: 'Summary', widget: 'text', i18n: true, required: false, hint: 'One or two sentences for the cards. If empty, the start of the text is used.' },
    { name: 'body', label: 'Text', widget: 'markdown', i18n: true, hint: 'An image followed by a line in italics shows the italics as its caption. A code block with the language “cite” holding a DOI of one of the group’s publications (e.g. doi:10.1002/cae.21990), or a BibTeX entry, shows a box to cite it in IEEE, APA, Chicago, BibTeX and RIS.' },
    // What the post is about: listed under "Related" at its end, and each of
    // them links back to the post.
    {
      name: 'publications', label: 'Related publications', widget: 'select', multiple: true, required: false,
      hint: 'The group’s publications the post is about. They are listed at the end of the post, and each one links back to it in the publication lists.',
      options: publicationOptions,
    },
    relatedField('tools', 'Related products', 'title', 'Products the post is about. Their pages show the post under “In the news”.'),
    relatedField('theses', 'Related theses', 'title', 'Theses the post is about. They link back to the post on the Theses page and on profiles.', ['{{year}} · {{student}} · {{title}}']),
    relatedField('courses', 'Related courses', 'title', 'Courses the post is about. Their pages show the post under “In the news”.'),
    linesField('the post'),
    // Web pages elsewhere about the same thing, e.g. the UIB's official news.
    // Per language, so each version can link the page in its own language.
    linksField({
      i18n: true,
      example: 'UIB news: …',
      hint: 'Web pages about the same news, e.g. the official UIB news article. Listed under “Related” at the end of the post. Each language can have its own (e.g. the UIB article in Catalan); a language with none shows the English ones.',
    }),
    // The post's own publications on the group's social networks.
    { name: 'linkedin', label: 'LinkedIn post', widget: 'string', type: 'url', required: false, hint: 'Link to the LinkedIn post about this news (“Copy link to post” on LinkedIn). The post shows a button to see it and comment there.' },
    { name: 'instagram', label: 'Instagram post', widget: 'string', type: 'url', required: false, hint: 'Link to the Instagram post about this news (“Copy link” on Instagram). The post shows a button to see it there.' },
  ],
};

const courses = folderCollection({
  name: 'courses',
  label: 'Courses',
  label_singular: 'Course',
  description: 'Courses taught by members of the group, current and past. They are listed on the Specialised training page: the active ones first, the rest only when the status filter is set to all courses. The titles of the in-company courses are also its list of topics.',
  summary: '{{title}}',
  sortable_fields: ['start', 'order', 'title'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string', i18n: true },
    orderField('Courses are listed newest first, by date; this number (lowest first) only orders courses that start in the same month.'),
    {
      name: 'type', label: 'Type', widget: 'select', required: false,
      hint: 'In-company courses also give their title to the list of topics of the Specialised training page.',
      options: optionsFrom(texts.courses?.types),
    },
    { name: 'active', label: 'Active', widget: 'boolean', required: false, hint: 'Currently offered: shown on the Specialised training page. Inactive courses are only shown there when the status filter is set to all courses, labelled as inactive.' },
    { name: 'summary', label: 'Description', widget: 'text', i18n: true, required: false },
    memberSelect('instructors', 'Instructors', 'Group members; they link to their profiles.'),
    guestList('guestInstructors', 'Other instructors'),
    { name: 'start', label: 'Start', widget: 'string', required: false, pattern: ['^\\d{4}(-\\d{2})?$', 'A year or year-month, e.g. 2027 or 2027-02'] },
    { name: 'end', label: 'End', widget: 'string', required: false, pattern: ['^\\d{4}(-\\d{2})?$', 'A year or year-month, e.g. 2027 or 2027-06'] },
    { name: 'onDemand', label: 'On demand', widget: 'boolean', required: false, hint: 'For courses without dates that are taught when someone asks for them, e.g. in-house for a company. Shown as “On demand” instead of the dates.' },
    { name: 'schedule', label: 'Schedule', widget: 'string', i18n: true, required: false, hint: 'Free text, e.g. "Tuesdays and Thursdays, 16:00–18:00".' },
    {
      name: 'format', label: 'Format', widget: 'select', required: false,
      options: optionsFrom(texts.courses?.formats),
    },
    { name: 'languages', label: 'Taught in', widget: 'select', multiple: true, required: false, options: languageOptions },
    { name: 'ects', label: 'ECTS credits', widget: 'number', value_type: 'float', required: false },
    { name: 'hours', label: 'Hours', widget: 'number', value_type: 'int', required: false, hint: 'Shown when there are no ECTS credits.' },
    { name: 'institution', label: 'Institution', widget: 'string', i18n: true, required: false },
    { name: 'url', label: 'Link', widget: 'string', required: false, hint: 'The official information or enrolment page. Shown as a button on the course’s own page if it has one; otherwise “More information” leads here.' },
    { name: 'body', label: 'Page text', widget: 'markdown', i18n: true, required: false, hint: 'Optional. With text here the course gets a page of its own on this site (programme, teaching staff, prices…), and “More information” leads to it instead of the link above.' },
    linesField('the course'),
  ],
});

const researchLines = folderCollection({
  name: 'research-lines',
  label: 'Research lines',
  label_singular: 'Research line',
  description: 'The research lines shown on the Research page. Each one has a page of its own listing the publications, theses, tools, courses and news posts that name it in their “Research lines”.',
  summary: '{{title}}',
  sortable_fields: ['order', 'title'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string', i18n: true },
    orderField('Research lines are listed by this number, lowest first.'),
    { name: 'summary', label: 'Summary', widget: 'text', i18n: true, required: false, hint: 'One or two sentences, shown under the title.' },
    { name: 'description', label: 'Description', widget: 'markdown', i18n: true, required: false, hint: 'Topics, projects, results… Optional. A code block with the language “cite” holding a DOI of one of the group’s publications (e.g. doi:10.1002/cae.21990), or a BibTeX entry, shows a box to cite it in IEEE, APA, Chicago, BibTeX and RIS.' },
    memberSelect('members', 'Researchers', 'Group members working on this line; they link to their profiles.'),
    // At most five of each type, among those tagged with the line (the build
    // checks both), shown first on its page.
    {
      name: 'featured', label: 'Featured', widget: 'object', required: false, collapsed: true,
      hint: 'Up to five of each type that best represent the line, shown first on its page, before the full lists. Each must be tagged with this line (publications under Publications, the rest in their own entries).',
      fields: [
        { name: 'publications', label: 'Publications', widget: 'select', multiple: true, required: false, max: 5, options: publicationOptions },
        ...[['theses', 'Theses', ['{{year}} · {{student}} · {{title}}']], ['tools', 'Products', ['{{title}}']], ['courses', 'Courses', ['{{title}}']]].map(([collection, label, display]) => ({
          name: collection, label, widget: 'relation', collection, multiple: true, required: false, max: 5,
          search_fields: ['title'], value_field: '{{slug}}', display_fields: display,
        })),
      ],
    },
  ],
});

const theses = folderCollection({
  name: 'theses',
  label: 'Theses',
  label_singular: 'Thesis',
  description: 'PhD theses, master’s theses (TFM) and bachelor’s theses (TFG) supervised by members, and proposals open to candidates. Each type has its page under Teaching (Bachelor’s theses, Master’s theses, PhD theses), with the open proposals first; theses in progress and defended are also listed on the supervisors’ profiles.',
  summary: '{{status}} · {{year}} · {{student}} · {{title}}',
  sortable_fields: ['status', 'year', 'title', 'student'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string', hint: 'In the language the thesis is written in.' },
    { name: 'student', label: 'Student', widget: 'string', required: false, hint: 'Empty for an open proposal.' },
    {
      name: 'type', label: 'Type', widget: 'select', default: 'phd',
      options: optionsFrom(texts.research?.thesisTypes),
    },
    {
      name: 'status', label: 'Status', widget: 'select', default: 'defended',
      hint: 'Open proposal: shown first on its page, for students to apply; when a student takes it, change it to In progress and add the student. Hidden: not shown anywhere on the website, without deleting it.',
      options: [
        { label: 'Open proposal', value: 'open' },
        { label: 'In progress', value: 'ongoing' },
        { label: 'Defended', value: 'defended' },
        { label: 'Hidden', value: 'hidden' },
      ],
    },
    { name: 'description', label: 'Description', widget: 'text', i18n: true, required: false, hint: 'What the thesis is about, in a few lines. Shown under its title; above all for open proposals.' },
    { name: 'year', label: 'Year', widget: 'number', value_type: 'int', required: false, hint: 'Year of the defence (or of the start, if in progress).' },
    memberSelect('supervisors', 'Supervisors', 'Group members; they link to their profiles, and the thesis is listed on them.'),
    guestList('guestSupervisors', 'Other supervisors'),
    memberSelect('support', 'With the support of', 'Group members who helped without being supervisors; they link to their profiles, and the thesis is listed on them.'),
    guestList('guestSupport', 'Others who supported it'),
    { name: 'degree', label: 'Degree or programme', widget: 'string', i18n: true, required: false, hint: 'E.g. "Doctoral Programme in Information and Communication Technologies".' },
    { name: 'institution', label: 'University', widget: 'string', i18n: true, required: false },
    { name: 'url', label: 'Link', widget: 'string', required: false, hint: 'The thesis in a repository, e.g. UIB’s or TDX.' },
    { name: 'applyUrl', label: 'Application link', widget: 'string', required: false, pattern: ['^https?://', 'A full address starting with https://'], hint: 'Optional, for an open proposal: its page on the university’s official tool, where students apply. Shown as a button while the status is Open proposal.' },
    {
      name: 'tool', label: 'Product', widget: 'relation', collection: 'tools', search_fields: ['title'], value_field: '{{slug}}', display_fields: ['title'], required: false,
      hint: 'The product the thesis developed, if it is one of the Products. The thesis then links to it.',
    },
    linesField('the thesis'),
  ],
});

const tools = folderCollection({
  name: 'tools',
  label: 'Products',
  label_singular: 'Product',
  description: 'Products (tools) the group has developed, listed under Transfer › Products. Each one is listed there, as a card with its summary, and has a page of its own with the full text.',
  path: '{{slug}}/index',
  // Images are kept in each tool's folder.
  media_folder: '',
  public_folder: '',
  summary: '{{title}}',
  sortable_fields: ['order', 'title'],
  fields: [
    { name: 'title', label: 'Name', widget: 'string', i18n: true },
    orderField('Products are listed by this number, lowest first.'),
    { name: 'summary', label: 'Summary', widget: 'text', i18n: true, required: false, hint: 'One or two sentences, shown on the card and at the top of the tool’s page.' },
    { name: 'image', label: 'Logo', widget: 'image', required: false, hint: 'Shown small, next to the name. Square works best.' },
    { name: 'body', label: 'Page text', widget: 'markdown', i18n: true, required: false, hint: 'The tool’s own page: what it does, pictures, guides, results… An image followed by a line in italics shows the italics as its caption. A code block with the language “cite” holding a DOI of one of the group’s publications (e.g. doi:10.1002/cae.21990), or a BibTeX entry, shows a box to cite it in IEEE, APA, Chicago, BibTeX and RIS.' },
    linksField({
      i18n: true,
      example: 'Try it',
      hint: 'Shown on the tool’s page, and the first one also on its card. The first one is shown as a button, e.g. the tool itself (unless it is a GitHub link: the code alone is never the button); then a demo, the code, a paper… Each language has its own list, so the texts can be translated; if a language has none, the default language’s are shown.',
    }),
    linesField('the tool'),
  ],
});

const projects = folderCollection({
  name: 'projects',
  label: 'Projects',
  label_singular: 'Project',
  description: 'Research projects of the group, finished and in progress. They are listed on Research › Projects, which appears in the menu once there is one.',
  summary: '{{acronym}} {{title}}',
  sortable_fields: ['start', 'order', 'title'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string', i18n: true },
    { name: 'acronym', label: 'Acronym', widget: 'string', required: false },
    orderField('Projects are listed newest first, by start date; this number (lowest first) only orders projects that start in the same month.'),
    { name: 'summary', label: 'Description', widget: 'text', i18n: true, required: false },
    { name: 'funder', label: 'Funded by', widget: 'string', i18n: true, required: false, hint: 'E.g. "Ministerio de Ciencia e Innovación, Plan Estatal de I+D+i".' },
    { name: 'reference', label: 'Reference', widget: 'string', required: false, hint: 'The grant number, e.g. PID2023-123456OB-I00.' },
    { name: 'start', label: 'Start', widget: 'string', required: false, pattern: ['^\\d{4}(-\\d{2})?$', 'A year or year-month, e.g. 2027 or 2027-02'] },
    { name: 'end', label: 'End', widget: 'string', required: false, pattern: ['^\\d{4}(-\\d{2})?$', 'A year or year-month, e.g. 2027 or 2027-06'] },
    memberSelect('pis', 'Principal investigators', 'Group members; they link to their profiles.'),
    guestList('guestPis', 'Other principal investigators'),
    memberSelect('researchers', 'Research team', 'Group members; they link to their profiles.'),
    guestList('guestResearchers', 'Other researchers'),
    { name: 'url', label: 'Link', widget: 'string', required: false, hint: 'The project’s website, shown as a button.' },
    linesField('the project'),
  ],
});

const consulting = folderCollection({
  name: 'consulting',
  label: 'Consulting',
  label_singular: 'Consulting service',
  description: 'Specialised consulting services the group offers to companies and institutions. They are listed on Transfer › Specialised consulting, which appears in the menu once there is one.',
  summary: '{{title}}',
  sortable_fields: ['order', 'title'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string', i18n: true },
    orderField('Services are listed by this number, lowest first.'),
    { name: 'summary', label: 'Summary', widget: 'text', i18n: true, required: false, hint: 'One or two sentences, shown under the title.' },
    { name: 'body', label: 'Description', widget: 'markdown', i18n: true, required: false, hint: 'Optional: what the service includes, who it is for, how to contact us…' },
    linesField('the service'),
  ],
});

const collaborators = folderCollection({
  name: 'collaborators',
  label: 'Collaborators',
  label_singular: 'Collaborator',
  description: 'People outside the group who work with it, shown on the team page after the members, each with a page listing the group’s publications, courses and theses they took part in. Group members are set in site.config.yaml.',
  slug: '{{name}}',
  identifier_field: 'name',
  summary: '{{name}}',
  sortable_fields: ['order', 'name'],
  fields: [
    { name: 'name', label: 'Name', widget: 'string' },
    { name: 'nameVariants', label: 'Name variants', widget: 'list', required: false, hint: 'Other ways their name is written in author lists (e.g. "Gilabert, J. M."), to find the group’s publications they co-authored. Their full name is always used.' },
    orderField('Collaborators are listed by this number, lowest first, then by name.'),
    { name: 'role', label: 'Position', widget: 'string', i18n: true, required: false, hint: 'E.g. "Associate professor".' },
    { name: 'institution', label: 'Institution', widget: 'string', i18n: true, required: false },
    { name: 'photo', label: 'Photo', widget: 'image', required: false, hint: 'Square works best. Without a photo, their initials are shown.' },
    linksField({ example: 'ORCID', hint: 'Shown on their card, e.g. ORCID, Google Scholar, their own web page.' }),
  ],
});

// Publications come from ORCID and have no entry of their own here, so their
// research lines are one list: a row per publication (content/publication-lines.yaml).
const publications = {
  name: 'publications',
  label: 'Publications',
  description: 'The group’s publications come from ORCID. Here you tag each one with its research lines, so it is listed on their pages.',
  files: [
    {
      name: 'lines',
      label: 'Research lines of publications',
      file: 'content/publication-lines.yaml',
      format: 'yaml',
      fields: [
        {
          name: 'publications', label: 'Publications', label_singular: 'Publication', widget: 'list', required: false,
          hint: 'One row per publication: choose the publication and its research lines. A publication without a row (or without lines) is not on any line’s page.',
          summary: '{{fields.publication}} → {{fields.lines}}',
          fields: [
            { name: 'publication', label: 'Publication', widget: 'select', options: publicationOptions },
            {
              name: 'lines', label: 'Research lines', widget: 'relation', collection: 'research-lines', multiple: true, required: false,
              search_fields: ['title'], value_field: '{{slug}}', display_fields: ['title'],
            },
          ],
        },
      ],
    },
  ],
};

// Pages with texts of their own, every language in one file.
const pages = {
  name: 'pages',
  label: 'Pages',
  description: 'Texts of some pages of the website.',
  i18n: true,
  files: [
    {
      name: 'training',
      label: 'Specialised training',
      file: 'content/pages/training/index.yaml',
      format: 'yaml',
      i18n: true,
      // The logo is kept next to the file.
      media_folder: '',
      public_folder: '',
      fields: [
        { name: 'title', label: 'Title', widget: 'string', i18n: true, hint: 'Only for the editor: the page’s title is the menu entry’s.' },
        { name: 'logo', label: 'Logo', widget: 'image', required: false, hint: 'The logo of Project Management UIB, shown at the top of the page. Best as an SVG with a transparent background.' },
        { name: 'logoDark', label: 'Logo for the dark theme', widget: 'image', required: false, hint: 'The same logo in white, with a transparent background. Without it, the logo is shown on a white box.' },
        { name: 'logoAlt', label: 'Logo description', widget: 'string', i18n: true, required: false, hint: 'For people who cannot see it, e.g. “Project Management UIB”.' },
        { name: 'intro', label: 'Introduction', widget: 'markdown', i18n: true, required: false, hint: 'Shown in a box at the top of the page, next to the logo.' },
      ],
    },
  ],
};

const translations = {
  name: 'translations',
  label: 'Translations',
  description: 'Texts of the website interface (menus, labels, buttons) in every language.',
  i18n: true,
  files: [
    {
      name: 'interface',
      label: 'Interface texts',
      file: 'content/translations/{{locale}}.yaml',
      format: 'yaml',
      i18n: true,
      fields: textFields(texts),
    },
  ],
};

// The published site, when building for GitHub Pages (the workflow sets these),
// for the editor's "view site" link; otherwise the editor uses its own origin.
const basePath = (process.env.BASE_PATH ?? '').replace(/\/$/, '');
const siteUrl = process.env.SITE_URL ? `${process.env.SITE_URL.replace(/\/$/, '')}${basePath}/` : null;
const groupName = typeof config.group?.name === 'object' ? config.group.name[defaultLang] : config.group?.name;

const cms = {
  // Branding, to match the site (the colours and fonts are in public/admin/index.html).
  app_title: groupName ? `${groupName} · Content editor` : 'Content editor',
  logo: { src: `${basePath}/admin/logo.png` },
  ...(siteUrl ? { site_url: siteUrl } : {}),
  backend: {
    name: 'github',
    repo: config.cms.repo,
    branch: config.cms.branch ?? 'main',
    // "Sign In with GitHub" needs an OAuth client (e.g. Sveltia CMS Authenticator,
    // https://github.com/sveltia/sveltia-cms-auth); until cms.authUrl is set,
    // only signing in with an access token is offered.
    ...(config.cms.authUrl ? { base_url: config.cms.authUrl } : { auth_methods: ['token'] }),
  },
  media_folder: '/public/media',
  public_folder: '/media',
  i18n: { structure: 'single_file', locales: languages, default_locale: defaultLang, initial_locales: 'all' },
  collections: [news, researchLines, publications, projects, theses, consulting, tools, courses, collaborators, pages, translations],
};

await mkdir(new URL('public/admin/fonts/', root), { recursive: true });
// The site's typeface, for the editor and its previews (not committed: copied here).
for (const weight of ['Regular', 'Italic', 'Bold', 'Light']) {
  await copyFile(new URL(`src/assets/fonts/UIBsans-${weight}.ttf`, root), new URL(`public/admin/fonts/UIBsans-${weight}.ttf`, root));
}
await writeFile(
  new URL('public/admin/config.yml', root),
  '# yaml-language-server: $schema=https://unpkg.com/@sveltia/cms/schema/sveltia-cms.json\n' +
    '# GENERATED by scripts/cms-config.mjs from site.config.yaml, the members and\n' +
    '# content/translations/: edit those (or the script) instead of this file.\n' +
    stringify(cms, { lineWidth: 0 }),
);
console.log(`Wrote public/admin/config.yml: ${languages.join(', ')}; ${people.length} members; ${JSON.stringify(texts).match(/":"/g)?.length ?? 0} interface texts.`);
