// After a filter changes what a timeline list shows (publications, theses):
// each group counts and shows only the entries the research line filter keeps
// (hiding a group left empty), and the year is shown again on the first entry
// on screen of each year. An entry the line filter leaves out has the
// data-out-line attribute; in "Selected" mode only .selected entries show.
export function refreshLists() {
  for (const list of document.querySelectorAll('.publications')) {
    const selectedOnly = list.dataset.mode === 'selected';
    for (const group of list.querySelectorAll('.pub-group')) {
      const kept = [...group.querySelectorAll('.pub')].filter((li) => !li.hasAttribute('data-out-line'));
      group.toggleAttribute('data-out-line', kept.length === 0);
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
}
