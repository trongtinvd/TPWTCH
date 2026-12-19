// settings.js - user settings, kept in localStorage through Store. Settings.get('spellText'), Settings.set('spellText', 'nodes')
const Settings = (function () {
  const KEY = 'tpw_settings',
    DEFAULTS = {
      spellText: 'written',
    }; // spellText: how the inspectors show card text: 'written' | 'generated' | 'nodes' (js/view/spell-boxes.js). Other keys, set where
  // they are used (no default here = undefined): engineActions, engineAutoTurn, engineLogEvents, engineStops, engineStopsAvatar (the avatar turn's), stopsPortrait (the board),
  // engineAutoSwitch (Vs Self), lastGame (the start dialog), lastEngineBotMatch (Bot vs Bot)
  let cur = null;
  function load() {
    try {
      cur = Object.assign({}, DEFAULTS, JSON.parse(Store.get(KEY) || '{}'));
    } catch (e) {
      cur = Object.assign({}, DEFAULTS);
    }
    return cur;
  }
  return {
    get: k => (cur || load())[k],
    set(k, v) {
      (cur || load())[k] = v;
      Store.set(KEY, JSON.stringify(cur));
    },
  };
})();
