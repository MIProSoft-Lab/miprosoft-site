# miprosoft-site

A multilingual research group website for GitHub Pages that keeps itself up to
date from [ORCID](https://orcid.org), styled after the UIB's visual identity:
a home page with latest news and latest publications; multilingual news; a team page with members and collaborators, and a page per member;
and three menus: Research (research lines, publications, projects), Teaching
(supervised bachelor's, master's and PhD theses), Transfer (specialised
consulting, products); plus a Specialised training page with the courses.

Every Monday (and on every push) a GitHub Action:

1. Downloads the public ORCID record of every member into `data/orcid/<orcid>.json`
2. Enriches each unique article **once**, however many members list it, and
   stores the result in `data/works.json`: authors, venues and abstracts come
   from Crossref, SISTEDES and Semantic Scholar, and citations and open access
   from OpenAlex
3. Commits the data if anything changed
4. Builds the site in every configured language
5. Deploys to GitHub Pages

## Layout

| Path | What |
| --- | --- |
| `site.config.yaml` | Group name, description and institution, languages, profile sections, features |
| `data/people/<id>.yaml` | **Members**: their name and ORCID iD, and what ORCID lacks: name variants, title, teaching, talks…, plus per-member overrides (selected works, hidden items) (*CMS*) |
| `data/overrides.yaml` | Corrections to works (by DOI) applied for every member |
| `content/news/<slug>/index.yaml` | News posts, every language in one file, with their images beside it (*CMS*) |
| `content/courses/<slug>.yaml` | Courses taught by members of the group, current and past (*CMS*) |
| `content/training-topics/<slug>.yaml` | The broad themes of in-company training, which group the courses (*CMS*) |
| `content/tools/<slug>/index.yaml` | Tools the group has developed (the *Products* of the Transfer menu), with their images beside it: each is listed as a card and has a page of its own (*CMS*) |
| `content/projects/<slug>.yaml` | Research projects (*CMS*) |
| `content/consulting/<slug>.yaml` | Specialised consulting services (*CMS*) |
| `content/research-lines/<slug>.yaml` | Research lines (*CMS*) |
| `content/publication-lines.yaml` | The research lines of each publication (*CMS*) |
| `content/theses/<slug>.yaml` | PhD, master's and bachelor's theses supervised by members (*CMS*) |
| `content/collaborators/<slug>.yaml` | Collaborators shown on the team page (*CMS*) |
| `content/translations/<lang>.yaml` | Interface texts: menus, labels, buttons (*CMS*) |
| `data/jcr.yaml` | Journal Impact Factors: corrections by hand, and ISSNs the works lack |
| `data/orcid/<orcid>.json` | *Fetched.* One ORCID record per member, with references to their works |
| `data/jcr.json` | *Fetched.* Journal Impact Factors, from the Clarivate Journals API |
| `data/works.json` | *Fetched.* One entry per article (by DOI, or handle for SISTEDES), shared by all members |

Pages (the group's name, at the top left, leads to the home page; it is not in
the menu). In the menus, a page that has no content is hidden, and so is a menu
with none:

- `/<lang>/`: home page: latest news and latest publications
- `/<lang>/news/` and `/<lang>/news/<slug>/`: news, with filters by category,
  tag and research line (`?category=`, `?tag=`, `?line=`)
- `/<lang>/team/`: members (principal investigators first) and collaborators
- `/<lang>/team/<id>/`: a member's profile. Its publications (journal
  articles, conference papers, books and chapters only) and its master's and
  bachelor's theses show the last 3 years, the current one included; earlier
  ones are behind an "Earlier years" button (`profileWorkGroups` and
  `profileRecentYears` in `src/lib/data.js`). PhD theses and courses are all shown
- Research (`/<lang>/research/` goes to the first page):
  - `/<lang>/research/lines/`: research lines, each with a summary
  - `/<lang>/research/lines/<slug>/`: a research line's own page: its
    description, researchers and, for every page with items linked to it, its
    featured items and a "More" button to that page filtered by the line (see below)
  - `/<lang>/research/publications/`: the group's publications, each paper once,
    with filters by year range (`?from=2020&to=2026`), open access (`?oa=1`) and
    research line
  - `/<lang>/research/projects/`: research projects
- Teaching: supervised theses, one page per type (also listed on each
  supervisor's profile, under "Supervised theses"):
  - `/<lang>/teaching/bachelor-theses/`, `/<lang>/teaching/master-theses/`,
    `/<lang>/teaching/phd-theses/`
    A thesis's `status` is `open` (a proposal open to candidates: listed first,
    in a box of its own, and not on profiles), `ongoing`, `defended` (the
    default) or `hidden` (kept in its file but shown nowhere).
- Transfer:
  - `/<lang>/transfer/consulting/`: specialised consulting services
  - `/<lang>/transfer/products/`: the tools the group has developed, and
    `/<lang>/transfer/products/<slug>/`: a tool's own page (text, pictures, guides, links)
- `/<lang>/training/`: Specialised training, one page: a box with the logo of
  Project Management UIB and an introduction (`content/pages/training/index.yaml`,
  under **Pages** in the CMS, with the logo next to it), the themes we offer
  in-company training on (`content/training-topics/<slug>.yaml`), each with the
  courses that name it as their `topic`, and the
  courses: only the active ones (`active: true`) at first, the others when
  its status filter is set to all courses (`?inactive=1`), labelled as inactive
  - `/<lang>/training/<slug>/`: a course's own page, if it has page text

The other list pages have a filter by research line (`?line=<slug>`). Every page
shows its filters in the same panel, `src/components/FilterPanel.astro`: one
drop-down per filter, with a single choice or several (`?line=a&line=b`: either
of them). To add a filter, add it to the page's list of filters (they are
described in `src/lib/filters.js`) and the attribute it reads to the entries.

The old addresses (`/research/theses/`, `/research/tools/`,
`/teaching/courses/`, `/tools/<slug>/`…) redirect to the new ones.

Members' names in author lists link to their profiles.

## Editing content

News, research lines, theses, courses, tools, team members, collaborators and the interface texts can be edited without touching code, in
the content editor ([Sveltia CMS](https://sveltiacms.app)) at **`/admin/`** of
the site, e.g. `https://<site>/admin/`. It shows every language side by side
and commits each change to the repository, which rebuilds and publishes the
site (a couple of minutes).

Signing in:

- **On the published site**: "Sign In Using Access Token" with a GitHub
  [personal access token](https://github.com/settings/personal-access-tokens)
  that can read and write the repository's *Contents* (the sign-in dialog
  links to a pre-filled token page). Editors need write access to the repository.
- **"Sign In with GitHub"** (friendlier for non-technical editors) needs an OAuth
  client such as [Sveltia CMS Authenticator](https://github.com/sveltia/sveltia-cms-auth),
  a free Cloudflare Worker. Deploy it, then set `cms.authUrl` in
  `site.config.yaml`.
- **Locally**: run `npm run dev`, open `http://localhost:4321/admin/`
  in Chrome or Edge, click "Work with Local Repository" and pick this folder.
  Changes are written to the files; commit them with Git.

The editor has the site's look: UIB blue, the light blue tint, UIB sans and the
group's logo (`public/admin/logo.png`). The colours and fonts are CSS variables
in `public/admin/index.html`, and entry previews use `public/admin/preview.css`,
which follows the site's post pages.

The editor's configuration, `public/admin/config.yml`, is generated by
`scripts/cms-config.mjs` before every `npm run dev` and `npm run build`, from
`site.config.yaml` (languages, repository), the members (for authors and
instructors) and `content/translations/en.yaml` (one field per text). Run
`npm run cms:config` after changing any of them.

### Files

Every entry is one YAML file holding all the languages. The default language
(`en`) has all the fields; the others only the translated ones. A language that
is missing is shown in English, with a notice on news posts.

```yaml
# content/news/new-website/index.yaml
en:
  title: Our new website
  date: 2026-11-02
  categories: [research]     # team | research | teaching | transfer | training (one or more)
  tags: [Machine learning]   # free text, the same in every language
  authors: [antonio-crespi]  # member ids: linked to their profiles
  guestAuthors: [Jane Doe]   # anyone else
  image: cover.jpg           # optional, in the same folder
  imageAlt: What the picture shows
  summary: One or two sentences for the cards (optional).
  links:                     # optional: web pages about it, under "Related"
    - label: UIB news         # each language can have its own list
      url: https://www.uib.cat/…
  body: |
    The text, in Markdown. ![A picture](photo.jpg)
ca:
  title: El nostre nou web
  body: |
    …
```

Courses (`content/courses/<slug>.yaml`) work the same way: `title`, `summary`,
`schedule` and `institution` are translated; `order`, `type` (`master`,
`postgraduate`, `in-house`, `workshop`, `online`), `instructors`,
`guestInstructors`, `start`/`end` (`2027` or `2027-02`), `format` (`in-person`,
`online`, `hybrid`), `languages`, `ects`/`hours` and `url` are shared. These describe the latest edition (its
number, optional, is `edition`); the earlier ones are in `editions`, a list with
`start` and, optionally, `end`, `number`, `organisation`, `format`,
`ects`/`hours`, `instructors`, `guestInstructors` and `url`. `active`
(true or false) decides whether it is shown on the Specialised training page
at first; with no courses at all, the menu entry disappears.

Projects (`content/projects/<slug>.yaml`) have `title`, `summary` and `funder`
translated, and `acronym`, `reference`, `start`/`end`, `pis`/`guestPis`,
`researchers`/`guestResearchers`, `url` and `lines` shared. Consulting services
(`content/consulting/<slug>.yaml`) have a `title`, `summary` and `body`
(Markdown), and `order` and `lines`.

Interface texts (`content/translations/<lang>.yaml`) keep `{n}`, `{total}`,
`{year}` and `{language}` as placeholders for values, and `one`/`other` for
texts that depend on a number. A text left empty in Catalan or Spanish is shown
in English.

### Research lines

Each research line has a page with its featured items, and everything tagged
with it can be found through the filter by research line on the publications,
theses, tools, courses and news pages. Theses, tools,
courses and news posts are tagged in their own entries, with **Research lines**
(`lines: [project-management]`, by the line's slug). Publications come from
ORCID and have no entry of their own, so their tags are in
`content/publication-lines.yaml` (**Publications** in the CMS): one row per
publication, by its key (`doi:10.…`, `hdl:11705/…`), with its `lines`. Tool and
course pages show their lines at the top, linking to them. A tag naming a line
that doesn't exist stops the build. One naming a publication the group no longer
has (e.g. of a member who left) is skipped with a warning in the build's log, as
are those featured on a line's page or linked from a news post.

A research line can also **feature** up to five items of each type that best
represent it (`featured:` with `publications`, `theses`, `tools` and `courses`,
under **Featured** in the CMS). They are what its page shows, each type
followed by a "More" button to all of that type's items in the line (a type
with nothing featured shows only the button). They must be tagged with the line.

To review the classification, run `npm run lines`: every research line with
what is tagged with it, then everything that has no line. Options:
`--line <slug>` (one line), `--untagged` (only what has no line) and
`--details` (with abstracts and summaries, as material for a line's
description). It prints Markdown: `npm run lines -- --details > lines.md`.

The home page shows the three latest posts. The files under `content/` include a sample post, course, tool, collaborator,
two theses with placeholder text: replace or delete them.

## Publishing on the UIB's web hosting

Besides GitHub Pages, the site can be published on the UIB's [web hosting](https://blocs.uib.cat/blog/2012/05/28/servei-de-webhosting/):

1. Set `deploy.uib.host` and `deploy.uib.user` in `site.config.yaml`, as given in
   the UIBdigital request of the hosting (the password is asked for when
   publishing; with an SSH key, it isn't).
2. On the UIB network, or connected to its [VPN](https://tic.uib.cat/Servei/Cataleg_serveis/Xarxa-privada-virtual-VPN/)
   (the hosting only takes connections from there), run `npm run deploy:uib`.

`scripts/deploy-uib.sh` builds the site for that domain, shows how many files
change and which are deleted, asks, and copies only what changed into the
account's `www` folder with rsync over SSH. It never deletes `php-wrapper`, which
the hosting needs. `-- --dry-run` only shows what would change. It publishes the
working copy as it is, so pull and commit first.

## Adding a member

In the CMS, under **Team members**, create an entry with their name and ORCID iD
(and *Principal investigator*, if they are one: they get a badge and are listed
first). Publishing the change fetches their ORCID record and builds their page.

By hand, it is a file, `data/people/<id>.yaml`; the `id` is in the address of
their page, and is how news, courses and theses refer to them:

```yaml
name: Jane Doe
orcid: 0000-0000-0000-0000
pi: true                     # optional
order: 7                     # place in the list, lowest first
github: jane-doe             # optional, see "Checking ORCID records"
nameVariants: ["Doe, Jane"]  # how their name is written in author lists
profile:
  title: { en: Lecturer, ca: Professora, es: Profesora }  # else, their job in ORCID
  hideLinks: [Lens, Scopus]  # links of their ORCID record not to show
works:                       # corrections, on their profile only
  - doi: 10.1234/abcd
    hide: true               # or selected, notMine, title, venue
```

Then run `npm run fetch`: only the articles that are not already in
`data/works.json` are fetched. The rest of the fields (about, talks, teaching,
skills…) are described in the CMS, in `scripts/cms-config.mjs`. Empty fields
count as not set.

When a member is removed, the next fetch deletes their ORCID record and any
articles no remaining member lists. Take them out of the news, courses and theses
that name them too, or their `id` is shown there instead of their name.

## Checking ORCID records

Co-authors sometimes forget to add a shared paper to their ORCID. The
**Check ORCID records** action (`.github/workflows/orcid-check.yml`) runs after
every weekly update, and whenever the data or the members change, and finds
every member who appears in an article's author list but does not list the
article in ORCID.

- Members with a GitHub user (`github: <user>` in `data/people/<id>.yaml`) get **one
  issue** (label `orcid`) assigned to them, listing what is missing and how to
  add it. It is updated by every run (with a comment that mentions them when
  something new is missing) and closed automatically once everything is in
  their ORCID. They need access to the repository to be assigned; otherwise
  the issue only mentions them.
- Members without one only get a **warning** in the run's log and summary.

Authors are matched by each member's `nameVariants`, their ORCID name and
"other names", or by family name plus a known first name or initial
("A. L. Mesquida", "Jose-David Pérez"), ignoring accents, hyphens and
"Family, Given" order. Add spellings a member signs with to `nameVariants` in
`data/people/<id>.yaml`; if someone else with a similar name is matched, add
the article under `works:` there with `notMine: true`.

```sh
node scripts/check-orcid.mjs           # check the committed data, print what is missing
node scripts/check-orcid.mjs --strict  # exit with an error if anything is missing
GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=MIProSoft-Lab/miprosoft-site \
  node scripts/check-orcid.mjs --issues --dry-run   # preview the issues
```

## Fetching

Article metadata that rarely changes (authors, venue, pages, abstracts) is kept
from earlier runs and refetched only after `fetch.refreshDays` (30 by default).
Citations and open-access status are refreshed on every run, in batches.

```sh
npm run fetch                 # ORCID records + new or stale articles + citations
npm run fetch -- --refresh    # refetch all article metadata now
npm run fetch -- --no-enrich  # ORCID records only
```

Optional API keys (as environment variables locally, or repository secrets in
CI): `OPENALEX_API_KEY` and `SEMANTIC_SCHOLAR_API_KEY`. Without a key, both
APIs have tight shared rate limits.

## Local development

Requires Node >= 22.23 (Astro 7).

```sh
npm install
npm run fetch
npm run dev
```

## Journal Impact Factors

Journal articles show the JIF (Clarivate JCR) of their publication year, or the
latest available year. They come from the Clarivate Journals API:

```sh
node --env-file=.env scripts/fetch-jcr.mjs   # with CLARIVATE_API_KEY in .env
```

It writes `data/jcr.json` for the journals of all members. The GitHub Action
runs it too if the `CLARIVATE_API_KEY` repository secret is set; otherwise the
committed file is used. The key needs access to the Web of Science Journals API.

`data/jcr.yaml` is for corrections, which take precedence over the fetched
values, and for the ISSN of journals whose works have none.

## Style

Colours follow the UIB's visual identity: institutional blue (Pantone 300 C,
`#0065BD`), black, and the light blue tint `#E7EDF7`, with a dark theme that
follows the system (or the toggle in the top bar). Everything is in
`src/styles/site.css`, with the colours as variables at the top.

The site uses UIB sans, the University of the Balearic Islands' institutional
typeface, © 2014 Damià Rotger Miró ([ductilct.com](https://www.ductilct.com)).
