// main.js - console hook and bootstrap: reads the card files, then opens the main menu. Games run in their own client frames
// (client.html, js/screens/engine-vs.js); this page holds the menu, the deck editor, the Card Builder and the game manager.
window.cardGame = {
  selfTest, // cardGame.selfTest('combat') runs the suites whose name starts with "combat"
  get game() {
    return typeof EngineVs !== 'undefined' && EngineVs.manager ? EngineVs.manager.host.state : null; // the running game's state
  },
};
// the cards and the stages are files (cards/*.json, stages/*.json): the menu opens once they, the type vocabularies (config/types/, the type tree hasType
// reads) and the greedy bot's weights (config/bots/greedy.json; its built-in defaults if the file cannot be read) are read
Promise.all([EngineCards.load(), EngineStages.load(), TypeVocab.load(), GreedyBot.load()])
  // the art files (card-view.js): loading, not waited for (owner 2026-12-15): a card shows its placeholder until its file is there
  .then(() => void CardArt.preload(EngineCards.all().map(c => c.art)))
  .then(() => {
    MenuUI.show();
    const bad = EngineCards.errors.concat(EngineDecks.pool().errors, EngineStages.errors);
    if (!bad.length) return;
    console.error('[cards] ' + bad.join('\n'));
    confirmBox(
      location.protocol === 'file:'
        ? 'The cards could not be read: a page opened by double-click may not read files. Open the game through a web server (python -m http.server in the project folder).'
        : 'Cards that could not be read (the others still work): ' + bad.slice(0, 6).join('; '),
      'OK',
      'Close'
    );
  });
