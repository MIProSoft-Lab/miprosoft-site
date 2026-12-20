// After a filter changes what a timeline list shows (publications, theses):
// each group counts and shows only the entries the filters keep (hiding a
// group left empty), and the year is shown again on the first entry on screen
// of each year. An entry a filter leaves out has a data-out-* attribute (line,
// year, oa); in "Selected" mode only .selected entries show. When nothing is
// left, the page's .filters-empty message (if any) shows.
const OUT = ['data-out-line', 'data-out-year', 'data-out-oa'];
const isOut = (el) => OUT.some((a) => el.hasAttribute(a));
export function refreshLists() {
  let shown = 0;
  for (const list of document.querySelectorAll('.publications')) {
    const selectedOnly = list.dataset.mode === 'selected';
    for (const group of list.querySelectorAll('.pub-group')) {
      const kept = [...group.querySelectorAll('.pub')].filter((li) => !isOut(li));
      shown += kept.length;
      group.toggleAttribute('data-out-group', kept.length === 0);
      group.classList.toggle('has-selected', kept.some((li) => li.classList.contains('selected')));
      const count = group.querySelector(':scope > h3 .count');
      if (count) count.textContent = String(kept.length);
      let previous = null;
      for (const li of kept) {
        if (selectedOnly && !li.classList.contains('selected')) continue;
        li.querySelector('.pub-year')?.classList.toggle('repeat', previous !== null && previous === li.dataset.year);
        previous = li.dataset.year;
      }
    }
  }
  // A block marked data-hide-empty (e.g. the open proposals) goes when a filter empties it.
  for (const block of document.querySelectorAll('[data-hide-empty]')) {
    block.toggleAttribute('data-out-group', ![...block.querySelectorAll('.pub')].some((li) => !isOut(li)));
  }
  const empty = document.querySelector('.filters-empty');
  if (empty) empty.hidden = shown > 0;
}
