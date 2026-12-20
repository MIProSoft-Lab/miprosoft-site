// Where things are on the site, so every link to them is built in one place.
// Each function returns a full path, with the site's base and the language.
import { thesisPageOf } from './data.js';

const base = () => import.meta.env.BASE_URL.replace(/\/?$/, '/');

// A course: its own page if it has page text, or else its card on the
// Specialised training page.
export const courseUrl = (course, lang) => `${base()}${lang}/training/${course.hasPage ? `${course.id}/` : `#${course.id}`}`;

// A thesis: its entry on the Teaching page of its type.
export const thesisUrl = (thesis, lang) => `${base()}${lang}/teaching/${thesisPageOf(thesis)}/#thesis-${thesis.id}`;

// A tool (a product of the Transfer menu): its own page.
export const toolUrl = (tool, lang) => `${base()}${lang}/transfer/products/${tool.id}/`;
