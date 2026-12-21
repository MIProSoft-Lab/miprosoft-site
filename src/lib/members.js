// The members of the group: one file each, data/people/<id>.yaml, edited in the
// CMS (Team members). Shared by the site and the scripts.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';

const DIR = 'data/people';

// The CMS writes the fields left empty as "", [] or empty maps: they are
// dropped, so they count as not set (e.g. they don't blank an ORCID value).
function filled(value) {
  if (Array.isArray(value)) {
    const list = value.map(filled).filter((v) => v !== undefined);
    return list.length ? list : undefined;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const entries = Object.entries(value).map(([k, v]) => [k, filled(v)]).filter(([, v]) => v !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  return value === '' || value == null ? undefined : value;
}

// In the order they are listed: by `order` (those without one last), then by name.
export function readMembers() {
  const dir = resolve(process.cwd(), DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.yaml$/.test(f))
    .map((f) => {
      const data = filled(parse(readFileSync(resolve(dir, f), 'utf8'))) ?? {};
      const orcid = String(data.orcid ?? '').trim();
      if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) throw new Error(`${DIR}/${f}: \`orcid\` must be an ORCID iD (0000-0000-0000-0000)`);
      return { ...data, orcid, id: f.replace(/\.yaml$/, '').normalize('NFC') };
    })
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)) || 0);
}
