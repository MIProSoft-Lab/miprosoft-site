// "Earlier years" buttons at the end of a timeline list (publications, theses
// on a profile): the list's entries before the recent years carry data-older
// and stay hidden until the button, which controls the list, opens them.
export function setupOlder() {
  for (const button of document.querySelectorAll('.older-toggle:not([data-ready])')) {
    button.dataset.ready = '';
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      document.getElementById(button.getAttribute('aria-controls'))?.classList.toggle('show-older', open);
    });
  }
}
