// The filter panel of a list page (FilterPanel.astro). Each filter reads an
// attribute of the entries (data-lines, data-year…); the entries left out get
// data-out, and the timeline lists are refreshed after each change.
import { refreshLists } from './lists.js';

export function setupFilters() {
  const panel = document.querySelector('[data-filter-panel]');
  if (!panel) return;

  const filters = [...panel.querySelectorAll('.filter')].map((root) => ({
    root,
    name: root.dataset.filter,
    attr: `data-${root.dataset.attr}`,
    range: root.dataset.range,
    toggle: root.querySelector('.filter-toggle'),
    value: root.querySelector('.filter-value-text'),
    more: root.querySelector('.filter-more'), // "+2": how many more are chosen
    menu: root.querySelector('.filter-menu'),
    inputs: [...root.querySelectorAll('input')],
  }));
  const entries = [...document.querySelectorAll([...new Set(filters.map((f) => `[${f.attr}]`))].join(','))];
  const status = panel.querySelector('[role="status"]');
  const clear = panel.querySelector('.filter-clear');
  const active = panel.querySelector('.filter-active');
  const empty = document.querySelector('.filters-empty');

  // ---------- What matches ----------

  const none = (f) => f.inputs[0]; // the option for "nothing chosen"
  const chosen = (f) => f.inputs.filter((i) => i !== none(f) && i.checked);
  const valuesOf = (el, f) => (el.getAttribute(f.attr) ?? '').split(' ').filter(Boolean);
  const accepts = (input, values) => input.dataset.match === undefined || values.includes(input.dataset.match);

  // The years chosen in the two ends of a range; given backwards, it is read the right way round.
  const rangeOf = (attr) => {
    const end = (side) => {
      const f = filters.find((x) => x.attr === attr && x.range === side);
      return f && chosen(f).length ? Number(chosen(f)[0].value) : null;
    };
    const [min, max] = [end('min'), end('max')];
    return min !== null && max !== null && min > max ? [max, min] : [min, max];
  };
  const matches = (el, f) => {
    const values = valuesOf(el, f);
    if (f.range) {
      const [min, max] = rangeOf(f.attr);
      if (min === null && max === null) return true;
      return values.some((v) => (min === null || Number(v) >= min) && (max === null || Number(v) <= max));
    }
    const picked = chosen(f);
    return (picked.length ? picked : [none(f)]).some((i) => accepts(i, values));
  };

  // ---------- Showing it ----------

  const update = () => {
    let shown = 0;
    // The filters each entry fails, to count what every option would show.
    const failed = new Map(entries.map((el) => [el, filters.filter((f) => !matches(el, f))]));
    for (const [el, fails] of failed) {
      el.toggleAttribute('data-out', fails.length > 0);
      if (!fails.length) shown += 1;
    }
    for (const f of filters) {
      const picked = chosen(f);
      const text = (input) => input.parentElement.querySelector('.filter-option-label').textContent;
      f.value.textContent = text(picked[0] ?? none(f));
      f.more.textContent = picked.length > 1 ? `+${picked.length - 1}` : '';
      f.root.classList.toggle('is-active', picked.length > 0);
      if (f.range) continue;
      const others = entries.filter((el) => failed.get(el).every((x) => x === f));
      for (const input of f.inputs) {
        const n = others.filter((el) => accepts(input, valuesOf(el, f))).length;
        input.parentElement.querySelector('.filter-option-count').textContent = String(n);
        input.parentElement.classList.toggle('is-empty', n === 0);
      }
    }
    status.textContent = status.dataset.text.replace('{n}', shown).replace('{total}', entries.length);
    const inUse = filters.filter((f) => chosen(f).length > 0).length;
    active.textContent = String(inUse);
    active.hidden = clear.hidden = inUse === 0;
    if (empty) empty.hidden = shown > 0;
    refreshLists();
  };

  const save = () => {
    const url = new URL(location.href);
    for (const f of filters) {
      url.searchParams.delete(f.name);
      for (const input of chosen(f)) url.searchParams.append(f.name, input.value);
    }
    history.replaceState(history.state, '', url);
  };

  // Chooses the options with these values (none: "All").
  const choose = (f, values) => {
    const wanted = f.inputs.filter((i) => i !== none(f) && values.includes(i.value));
    const multiple = f.inputs.some((i) => i.type === 'checkbox');
    const picked = multiple ? wanted : wanted.slice(0, 1);
    for (const input of f.inputs) input.checked = picked.length ? picked.includes(input) : input === none(f);
  };

  // ---------- The drop-downs ----------

  const setOpen = (f, open) => {
    f.toggle.setAttribute('aria-expanded', String(open));
    f.menu.hidden = !open;
    if (!open) return;
    for (const other of filters) if (other !== f) setOpen(other, false);
    // Near the right edge of the window, the menu opens towards the left.
    f.menu.classList.remove('to-left');
    f.menu.classList.toggle('to-left', f.menu.getBoundingClientRect().right > document.documentElement.clientWidth - 8);
  };
  const isOpen = (f) => !f.menu.hidden;

  for (const f of filters) {
    f.toggle.addEventListener('click', () => setOpen(f, !isOpen(f)));
    f.toggle.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown') return;
      e.preventDefault();
      setOpen(f, true);
      (f.inputs.find((i) => i.checked) ?? f.inputs[0]).focus();
    });
    f.menu.addEventListener('change', (e) => {
      // "All" clears the other options of a multiple filter, and comes back when none is left.
      choose(f, e.target === none(f) ? [] : f.inputs.filter((i) => i.checked).map((i) => i.value));
      update();
      save();
    });
    // Picking a single option with the pointer closes the menu; with the arrow
    // keys it stays open, since each step picks one. Enter closes any menu.
    let pointer = false;
    f.menu.addEventListener('pointerdown', () => { pointer = true; });
    f.menu.addEventListener('keydown', (e) => {
      pointer = false;
      if (e.key !== 'Enter') return;
      e.preventDefault();
      setOpen(f, false);
      f.toggle.focus();
    });
    f.menu.addEventListener('click', (e) => {
      if (!pointer || e.target.type !== 'radio') return;
      setOpen(f, false);
      f.toggle.focus({ preventScroll: true });
    });
    f.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !isOpen(f)) return;
      setOpen(f, false);
      f.toggle.focus();
    });
    f.root.addEventListener('focusout', (e) => {
      if (e.relatedTarget && !f.root.contains(e.relatedTarget)) setOpen(f, false);
    });
  }
  document.addEventListener('click', (e) => {
    for (const f of filters) if (isOpen(f) && !f.root.contains(e.target)) setOpen(f, false);
  });
  clear.addEventListener('click', () => {
    for (const f of filters) choose(f, []);
    update();
    save();
    panel.querySelector('.filter-panel-toggle').focus({ preventScroll: true }); // the button is gone
  });

  // ---------- Links to a filtered list, or to an entry ----------

  // A link to an entry the filters leave out (e.g. an inactive course) changes them to show it.
  const showTarget = () => {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* not encoded */ }
    const el = id && document.getElementById(id);
    if (!el || !entries.includes(el) || !el.hasAttribute('data-out')) return;
    for (const f of filters) {
      if (matches(el, f)) continue;
      choose(f, []);
      if (matches(el, f)) continue;
      const option = f.inputs.find((i) => i !== none(f) && accepts(i, valuesOf(el, f)));
      if (option) choose(f, [option.value]);
    }
    update();
    save();
    el.scrollIntoView();
  };

  const params = new URLSearchParams(location.search);
  for (const f of filters) choose(f, params.getAll(f.name));
  update();
  showTarget();
  addEventListener('hashchange', showTarget);
}
