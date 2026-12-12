// back-nav.js - the browser Back button. It never leaves the page: an open popup is cancelled; in the deck editor it does what its
// Exit button does; in a game or a replay the client in front handles it (leave / surrender, asks first); in the main menu nothing.
const BackNav = (function () {
  const TRAP = { tpwBack: 1 };
  function back() {
    if (document.querySelector('.modal-bd')) {
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); // the popup's own Escape = Cancel
      return 'popup';
    }
    const de = document.getElementById('deckEditor');
    if (de && !de.hidden) {
      const b = de.querySelector('.de-exit button');
      if (b) b.click();
      return 'editor';
    }
    if (typeof EngineVs !== 'undefined' && EngineVs.isOpen()) {
      EngineVs.back(); // the client in front asks before leaving a running game
      return 'board';
    }
    return 'menu';
  }
  if (history.pushState) {
    if (!(history.state && history.state.tpwBack)) history.pushState(TRAP, ''); // one entry to step back into
    addEventListener('popstate', () => {
      history.pushState(TRAP, ''); // stay on the page, ready for the next Back
      back();
    });
  }
  return { back };
})();
