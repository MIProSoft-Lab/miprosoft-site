// The filters of the list pages, for <FilterPanel>. Each filter is a drop-down:
//   name:     its name in the address (?name=value; a multiple one can repeat it)
//   attr:     the entries' attribute it reads, without "data-": its value is
//             one or more values separated by spaces (empty: none)
//   valuesOf: the same values, from an item of the page's list (for the counts)
//   label:    shown on its button
//   multiple: several options can be chosen: an entry shows if it has any of them
//   range:    'min' or 'max', for the two ends of a range of numbers
//   options:  [{ value, label, match }]. `match` is the value an entry must have
//             (by default, `value`; null for any)
//   none:     { label, match }: the option when nothing is chosen ("All" and any entry, by default)
import { researchLines } from './data.js';
import { localize } from './content.js';
import { strings } from './i18n.js';

// By research line: every page with entries tagged with lines.
export const lineFilter = (lang) => ({
  name: 'line',
  attr: 'lines',
  valuesOf: (x) => x.lines ?? [],
  label: strings(lang).filters.line,
  multiple: true,
  options: researchLines.map((line) => ({ value: line.id, label: localize(line.entry, lang).title })),
});

// By year: two drop-downs, the first and the last year of a range.
export function yearFilters(lang, items, yearOf) {
  const f = strings(lang).filters;
  const years = [...new Set(items.map(yearOf).filter(Boolean))].sort((a, b) => b - a);
  if (years.length < 2) return [];
  const options = years.map((y) => ({ value: String(y), label: String(y) }));
  const valuesOf = (x) => (yearOf(x) ? [String(yearOf(x))] : []);
  return [
    { name: 'from', attr: 'year', valuesOf, label: f.yearFrom, range: 'min', none: { label: f.anyYear }, options },
    { name: 'to', attr: 'year', valuesOf, label: f.yearTo, range: 'max', none: { label: f.anyYear }, options },
  ];
}
