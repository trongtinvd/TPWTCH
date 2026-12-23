// engine-stages.js - the stages (owner 2026-12-23): a stage is extra spells for the boss fought on it. A boss with the spells a, b, c
// has a, b, c, x, y, z on a stage with x, y, z. One JSON file per stage, stages/<id>.json, listed in stages/index.json:
//   {id, name, activate: [..], trigger: [..], passive: [..]}   the spells are written like a card's; "me" in them = the boss's player
// A stage is no card: no frame, art, life or role spell (Value / Combat / Passing are the avatar's). join(avatar, stage) = the avatar
// with the stage's spells too, a character like any other: EngineMatch.create({stage}) plays it as the boss's avatar, so the rules
// engine, the replays (which hold their cards) and the bots know nothing of stages.
const EngineStages = (function () {
  const DIR = 'godot/stages/',
    LISTS = ['activate', 'trigger', 'passive'],
    KEYS = ['id', 'name', ...LISTS];
  const clone = x => JSON.parse(JSON.stringify(x));
  let stages = [],
    errors = [];
  function join(avatar, stage) {
    const c = clone(avatar);
    for (const l of LISTS) c[l] = (c[l] || []).concat(clone(stage[l] || []));
    c.id = avatar.id + '_on_' + stage.id;
    return NodeCatalog.importCard(c); // the pool's shape (a file leaves out empty parts)
  }
  // why this can't be a stage (null = it can). The spells are checked on a plain avatar
  function problem(s) {
    if (!s || typeof s !== 'object') return 'not a stage';
    if (typeof s.id !== 'string' || !/^\w+$/.test(s.id)) return 'it needs an id (letters, digits, _)';
    if (typeof s.name !== 'string' || !s.name) return 'it needs a name';
    const odd = Object.keys(s).find(k => !KEYS.includes(k));
    if (odd) return 'unknown field "' + odd + '"';
    for (const l of LISTS) {
      if (s[l] != null && !Array.isArray(s[l])) return l + ' must be a list';
      if ((s[l] || []).some(x => x && x.role !== undefined))
        return 'a role spell (Value, Combat, Passing) is the avatar’s';
    }
    const plain = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'character'), {
      id: 'plain',
      name: 'Plain',
    });
    for (const x of plain.trigger.concat(plain.activate))
      if (!x.effect.length) x.effect = [['gainAP', ['player', 'me'], ['value', 1]]];
    try {
      const bad = NodeCatalog.notReady(join(plain, s))[0];
      return bad ? bad.path.join('.') + ': ' + (bad.msg || bad.level) : null;
    } catch (e) {
      return e.message;
    }
  }
  // entries: [{file, stage} | {file, error}] (the page reads them, load(); the test runner gives them)
  function set(entries) {
    stages = [];
    errors = [];
    for (const x of entries) {
      const why =
        x.error || (x.stage && x.stage.id !== x.file && 'the file has the id "' + x.stage.id + '"') || problem(x.stage);
      if (why) errors.push('stages/' + x.file + '.json: ' + why);
      else stages.push(clone(x.stage));
    }
  }
  async function load() {
    const read = f =>
      fetch(DIR + f + '.json', { cache: 'no-cache' }).then(r =>
        r.ok ? r.json() : Promise.reject(new Error('not found (HTTP ' + r.status + ')'))
      );
    try {
      const ids = (await read('index')).stages;
      set(
        await Promise.all(
          ids.map(id =>
            read(id).then(
              stage => ({ file: id, stage }),
              e => ({ file: id, error: e.message })
            )
          )
        )
      );
    } catch (e) {
      set([{ file: 'index', error: e.message }]);
    }
  }
  return {
    set,
    load,
    join,
    problem,
    list: () => stages.map(s => ({ id: s.id, name: s.name })),
    get: id => {
      const s = stages.find(x => x.id === id);
      return s ? clone(s) : null;
    },
    get errors() {
      return errors.slice();
    },
  };
})();
