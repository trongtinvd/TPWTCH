// engine-menu.js - the main menu's games (EngineMatch, js/game/engine-match.js): Vs Self / Vs Bot from the start
// dialog (menu.js), the Bot vs Bot panel (played headless in slices, then opened in the replay viewer) and the saved replays list
// (play, export, delete, open a replay file). Vs Self / Vs Bot are played on the 3D
// board (js/screens/engine-board.js in a client page per player, js/screens/engine-vs.js keeps the manager); replays and Bot vs Bot are shown on the plain table (js/screens/engine-table.js).
const EngineMenu = (function () {
  const deckOf = name => DeckStore.find(name) || builtinDecks()[0];
  // the start dialog's settings (menu.js). The avatar turn (owner 2026-12-18): life blank = each avatar's; the Debug section's
  // rule draw before the Value spell (drawPhase), Draw action for 0 AP (drawAction) and no strike back, all off by default
  const cfgOf = c => ({
    life: c.life === '' || c.life == null ? null : c.life,
    hand: c.startHand,
    drawPhase: c.dbgDraw || 0,
    drawAction: c.dbgDrawAction || 0,
    noStrikeBack: !!c.noStrikeBack,
  });
  // the stops you last set in a Vs Bot game (engine-board.js, in its client page: same storage); the bot keeps the defaults. Stops
  // saved before the avatar turn (engineStops: the old steps) are not read
  const stopsOf = mode => {
    const mine = mode === 'bot' && Settings.get('engineStopsAvatar');
    return mine ? { stops: [mine, Turn.STOPS_DEFAULT[1]] } : {};
  };
  const newSeed = () => (Date.now() % 1000000007) + 1;
  // Vs Self / Vs Bot with the start dialog's settings (MenuUI.last)
  function play(mode, c) {
    const bot = EngineMatch.BOT_KINDS.includes(c.bot) ? c.bot : 'greedy'; // owner 2026-12-22, G8: Greedy by default
    const make = () =>
      EngineMatch.create({
        mode,
        seed: newSeed(),
        date: Date.now(),
        decks: [deckOf(c.p1), deckOf(c.p2)],
        names: [c.name1 || 'Player', mode === 'bot' ? 'Bot' : c.name2 || 'Player 2'],
        shuffle: c.shuffle !== false,
        cfg: Object.assign(cfgOf(c), stopsOf(mode)),
        bots: mode === 'bot' ? [null, bot] : null,
        // a stage kept from before may be gone
        stage: mode === 'bot' && EngineStages.get(c.stage) ? c.stage : null,
      });
    EngineVs.open({ mode, make, bot }); // the manager here, a client page per player
  }
  const field = (box, label, el) => {
    const w = mkEl('label', 'mfield');
    w.appendChild(mkEl('span')).textContent = label;
    w.appendChild(el);
    box.appendChild(w);
    return el;
  };
  const check = (box, label, on) => {
    const w = mkEl('label', 'mcheck'),
      b = mkEl('input');
    b.type = 'checkbox';
    b.checked = !!on;
    w.append(b, document.createTextNode(' ' + label));
    box.appendChild(w);
    return b;
  };
  const input = (type, v) => {
    const i = mkEl('input', 'dctl');
    i.type = type;
    i.value = v;
    return i;
  };
  function deckSelect(v) {
    const s = mkEl('select', 'dctl');
    DeckStore.list().forEach(d => {
      const o = mkEl('option');
      o.value = d.name;
      o.textContent = d.name + ' (' + d.cards.length + ')';
      s.appendChild(o);
    });
    s.value = DeckStore.find(v) ? v : builtinDecks()[0].name;
    return s;
  }
  // the bot kinds (EngineMatch.BOT_KINDS): Greedy (B1, js/game/bot-greedy.js) or Random
  const BOT_NAMES = { greedy: 'Greedy', random: 'Random' };
  function botSelect(v) {
    const s = mkEl('select', 'dctl');
    EngineMatch.BOT_KINDS.forEach(k => {
      const o = mkEl('option');
      o.value = k;
      o.textContent = BOT_NAMES[k] || k;
      s.appendChild(o);
    });
    s.value = EngineMatch.BOT_KINDS.includes(v) ? v : 'greedy';
    return s;
  }
  // ---- Bot vs Bot: a bot on each seat (owner 2026-12-22, G8: Greedy or Random per seat)
  function botDialog() {
    const L = Object.assign(
      {
        p1: 'Full Pool',
        p2: 'Full Pool',
        b1: 'greedy',
        b2: 'greedy',
        seed: '',
        skip: false,
        shuffle: true,
        life: '',
        noStrikeBack: false,
        max: 3000,
      },
      Settings.get('lastEngineBotMatch') || {}
    );
    modal((box, close, cancel) => {
      box.appendChild(mkEl('h2')).textContent = 'Bot vs Bot';
      box.appendChild(mkEl('p', 'mmsg')).textContent = 'Two bots play, then the game opens in the replay viewer.';
      const s1 = field(box, 'Bot 1 deck', deckSelect(L.p1)),
        k1 = field(box, 'Bot 1', botSelect(L.b1)),
        s2 = field(box, 'Bot 2 deck', deckSelect(L.p2)),
        k2 = field(box, 'Bot 2', botSelect(L.b2)),
        sd = field(box, 'Seed (empty = random)', input('number', L.seed)),
        lf = field(box, 'Starting HP (blank: the avatar’s)', input('number', L.life)),
        mx = field(box, 'Stop after this many commands', input('number', L.max)),
        sh = check(box, 'Shuffle the decks at the start', L.shuffle),
        sb = check(box, 'No strike back (debug)', L.noStrikeBack),
        sk = check(box, 'Skip presentation (open the replay at the end)', L.skip),
        msg = mkEl('p', 'mmsg'),
        row = mkEl('div', 'mrow');
      box.appendChild(msg);
      let running = false;
      const go = () => {
        if (running) return;
        const c = {
          p1: s1.value,
          p2: s2.value,
          b1: k1.value,
          b2: k2.value,
          seed: sd.value,
          life: lf.value === '' ? '' : Math.max(0, Math.floor(+lf.value) || 0),
          max: Math.max(10, Math.floor(+mx.value) || 3000),
          shuffle: sh.checked,
          noStrikeBack: sb.checked,
          skip: sk.checked,
        };
        Settings.set('lastEngineBotMatch', c);
        const seed = c.seed !== '' && isFinite(+c.seed) ? Math.floor(+c.seed) : newSeed();
        const host = EngineMatch.create({
          mode: 'botbot',
          seed,
          date: Date.now(),
          decks: [deckOf(c.p1), deckOf(c.p2)],
          names: ['Bot 1', 'Bot 2'],
          shuffle: c.shuffle,
          cfg: { life: c.life === '' ? null : c.life, noStrikeBack: c.noStrikeBack },
          bots: [c.b1, c.b2],
        });
        const seats = [c.b1, c.b2].map((k, s) => EngineMatch.bot(k, seed * 2 + s + 1));
        running = true;
        // played in slices so the page stays responsive; the progress shows in the dialog
        const slice = () => {
          const t = Date.now();
          let stuck = false;
          // a greedy bot thinks in slices too (its decision goes on in the next slice)
          while (host.waitingFor() != null && host.rep.cmds.length < c.max && Date.now() - t < 40) {
            const b = seats[host.waitingFor()];
            if (!b.think(host, 40 - (Date.now() - t))) break;
            if (!b.send(host)) {
              stuck = true;
              break;
            }
          }
          msg.textContent = 'Playing… ' + host.rep.cmds.length + ' commands, turn ' + host.state.turn.n;
          if (!stuck && host.waitingFor() != null && host.rep.cmds.length < c.max) return void setTimeout(slice, 0);
          const rep = host.replay();
          rep.meta = Object.assign({}, rep.meta, {
            note: host.state.result ? '' : stuck ? 'stuck' : 'stopped at ' + c.max + ' commands',
          });
          EngineMatch.store.save(rep);
          close();
          EngineVs.open({ mode: 'watch', rep, at: c.skip ? rep.cmds.length : 0 }); // the 3D board (owner 2026-12-12)
        };
        slice();
      };
      row.append(
        mkBtn('Start', go, 'c-go'),
        mkBtn('Cancel', () => ((running = false), cancel()), 'c-pass')
      );
      box.appendChild(row);
    });
  }
  // ---- saved replays
  const KINDS = { bot: 'Vs Bot', self: 'Vs Self', botbot: 'Bot vs Bot', over: 'Take over' };
  function resultText(e) {
    if (!e.result) return 'unfinished';
    if (e.result.winner == null) return 'draw';
    return (e.names[e.result.winner] || 'Player ' + (e.result.winner + 1)) + ' won';
  }
  function watch(rep, close) {
    const why = Replay.bad(rep);
    if (why) return why;
    close();
    EngineVs.open({ mode: 'watch', rep, at: 0 }); // the 3D board (owner 2026-12-12); its Plain table button opens the dev table
    return null;
  }
  function replays() {
    modal((box, close, cancel) => {
      box.classList.add('erp-modal');
      box.appendChild(mkEl('h2')).textContent = 'Replays';
      const listEl = box.appendChild(mkEl('div', 'erp-list')),
        msg = box.appendChild(mkEl('p', 'mmsg'));
      const fill = () => {
        listEl.textContent = '';
        const all = EngineMatch.store.list();
        if (!all.length)
          listEl.appendChild(mkEl('p', 'mmsg')).textContent =
            'No saved replays yet: finished or left games are saved here (the newest ' + EngineMatch.store.MAX + ').';
        for (const e of all) {
          // one block per replay: what it was, the details, then its buttons on their own line (owner 2026-12-12: the buttons
          // stretched to the height of the wrapped text beside them)
          const r = mkEl('div', 'erp-row'),
            t = r.appendChild(mkEl('div', 'erp-txt')),
            acts = mkEl('div', 'erp-acts');
          // which bots played (owner 2026-12-22, G8): "Vs Bot (Greedy)", "Bot vs Bot (Greedy vs Random)"
          const bots = (e.bots || []).filter(Boolean).map(k => BOT_NAMES[k] || k);
          t.appendChild(mkEl('b')).textContent =
            (KINDS[e.kind] || e.kind || 'Replay') +
            (bots.length ? ' (' + bots.join(' vs ') + ')' : '') +
            ((e.names || []).filter(Boolean).length ? ' · ' + e.names.join(' vs ') : '');
          // a replay of the old rules (owner 2026-12-19, before the avatar update): marked, it cannot be played (Export / Delete
          // still work)
          const old = (e.version || 1) !== Replay.VERSION;
          t.appendChild(mkEl('span')).textContent =
            resultText(e) +
            ' · ' +
            e.cmds +
            ' commands' +
            (e.date ? ' · ' + new Date(e.date).toLocaleString() : '') +
            (old ? ' · made with the old rules' : '');
          r.appendChild(acts);
          const play = mkBtn(
            'Play',
            () => {
              const rep = EngineMatch.store.load(e.id);
              msg.textContent = rep ? watch(rep, close) || '' : 'This replay could not be read.';
            },
            'c-go'
          );
          if (old) {
            play.disabled = true;
            play.title = 'Made with the old rules (before the avatar update): it cannot be played any more';
          }
          acts.append(
            play,
            mkBtn('Export', () => {
              const rep = EngineMatch.store.load(e.id);
              if (rep)
                saveFile(
                  'tpwtch-' + e.kind + '-seed' + e.seed + '-' + e.cmds + '.json',
                  JSON.stringify(rep),
                  'application/json'
                );
            }),
            mkBtn('Delete', () => (EngineMatch.store.remove(e.id), fill()), 'c-atk')
          );
          listEl.appendChild(r);
        }
      };
      fill();
      const file = mkEl('input');
      file.type = 'file';
      file.accept = '.json,application/json';
      file.hidden = true;
      file.onchange = () => {
        const f = file.files && file.files[0];
        if (!f) return;
        f.text().then(txt => {
          let rep = null;
          try {
            rep = JSON.parse(txt);
          } catch (e) {
            msg.textContent = 'Not a JSON file.';
            return;
          }
          msg.textContent = watch(rep, close) || '';
        });
      };
      const row = mkEl('div', 'mrow');
      row.append(
        file,
        mkBtn('Open a replay file…', () => file.click()),
        mkBtn('Close', cancel, 'c-pass')
      );
      box.appendChild(row);
    });
  }
  return { play, botDialog, replays };
})();
