// card-files.js - DEV ONLY: the Card Builder's Save. In a browser that can write files (Chrome, Edge on a PC, on localhost or https)
// the cards folder of the project is picked once and remembered; Save then writes cards/<id>.json there, and cards/index.json for a
// new card. Anywhere else (a phone, Firefox) the files are downloaded, to be put in the cards folder by hand.
const CardFiles = (function () {
  const DB = 'tpw_cardFiles';
  let dir = null; // the folder handle
  const canWrite = () => typeof window.showDirectoryPicker === 'function';
  // a folder handle cannot go in localStorage: one entry in IndexedDB
  const store = (mode, run) =>
    new Promise((res, rej) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('h');
      open.onerror = () => rej(open.error);
      open.onsuccess = () => {
        const r = run(open.result.transaction('h', mode).objectStore('h'));
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      };
    });
  // the cards folder itself, or the project folder that holds it; null = neither
  async function cardsIn(h) {
    const has = d =>
      d.getFileHandle('index.json').then(
        () => true,
        () => false
      );
    if (h.name === 'cards' && (await has(h))) return h;
    const sub = await h.getDirectoryHandle('cards').catch(() => null);
    return sub && (await has(sub)) ? sub : null;
  }
  // the folder to write to, asked for when it is not known yet (called from a click: the browser wants one). null = cancelled
  async function folder(pickAgain) {
    if (!dir && !pickAgain) dir = await store('readonly', s => s.get('cards')).catch(() => null);
    if (dir && !pickAgain && (await dir.requestPermission({ mode: 'readwrite' })) === 'granted') return dir;
    let h;
    try {
      h = await window.showDirectoryPicker({ id: 'tpw-cards', mode: 'readwrite' });
    } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
    const c = await cardsIn(h);
    if (!c) throw new Error('"' + h.name + '" is not the project folder or its cards folder (no cards/index.json)');
    dir = c;
    await store('readwrite', s => s.put(c, 'cards')).catch(() => {});
    return dir;
  }
  async function write(d, name, text) {
    const w = await (await d.getFileHandle(name, { create: true })).createWritable();
    await w.write(text);
    await w.close();
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // save one card: 'saved', 'downloaded' or null (the folder was not picked)
  async function save(card) {
    const file = card.id + '.json',
      text = NodeCatalog.cardJson(card);
    if (!canWrite()) {
      download(file, text);
      if (!EngineCards.ids().includes(card.id))
        download('index.json', EngineCards.indexJson(EngineCards.ids().concat(card.id)));
      return 'downloaded';
    }
    const d = await folder();
    if (!d) return null;
    // the list on disk, not the one in memory: cards may have been added since the page opened
    const list = JSON.parse(await (await (await d.getFileHandle('index.json')).getFile()).text()).cards;
    await write(d, file, text);
    if (!list.includes(card.id)) await write(d, 'index.json', EngineCards.indexJson(list.concat(card.id)));
    return 'saved';
  }
  return { save, download, canWrite, pick: () => folder(true) };
})();
