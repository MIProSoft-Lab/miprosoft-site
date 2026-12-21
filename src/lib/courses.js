// What the Courses page and a course's own page share: the facts shown next to
// a course, and where its "More information" button leads.
import { localize } from './content.js';
import { strings } from './i18n.js';
import { formatRange } from './format.js';
import { courseUrl } from './paths.js';

const languageName = (code, lang) => {
  try {
    const name = new Intl.DisplayNames([lang], { type: 'language' }).of(code);
    return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
  } catch { return code; }
};

// The course's texts in this language (or the default one where missing).
export const courseText = (course, lang) => localize(course.entry, lang);

// When the course is taught: its dates, or "On demand" for courses without them
// that are taught when asked for.
export const courseDates = (course, lang) =>
  course.start || course.end ? formatRange(course.start, course.end, lang) : course.onDemand ? strings(lang).courses.onDemand : '';

export function courseFormat(course, lang) {
  return strings(lang).courses.formats[course.format] ?? course.format ?? '';
}
export function courseWorkload(course, lang) {
  const c = strings(lang).courses;
  return course.ects ? c.ects(course.ects) : course.hours ? c.hours(course.hours) : '';
}

// How many editions it has had, the latest included: its number, if given, or
// those listed. A course without dates (on demand) has no latest one to count.
export const editionCount = (course) =>
  Math.max(course.edition ?? 0, course.editions.length + (course.start || course.end ? 1 : 0));

// [label, value] pairs, in this order; empty ones are left out.
export function courseFacts(course, text, lang) {
  const c = strings(lang).courses;
  return [
    [c.dates, courseDates(course, lang)],
    [c.editions, editionCount(course) || ''],
    [c.schedule, text.schedule],
    [c.format, courseFormat(course, lang)],
    [c.languages, course.languages.map((l) => languageName(l, lang)).join(', ')],
    [c.workload, courseWorkload(course, lang)],
    [c.institution, text.institution],
  ].filter(([, value]) => value);
}

// The course's own page on this site (only courses with page text have one).
export const coursePageUrl = (course, lang) => courseUrl(course, lang);

// Where "More information" leads: the course's own page if it has one, or
// else its external link (or nowhere).
export const courseMoreInfo = (course, lang) => (course.hasPage ? coursePageUrl(course, lang) : course.url || '');
