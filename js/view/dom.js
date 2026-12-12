// dom.js - small DOM helpers shared by every page: elements, buttons, modal popups, a confirm box, a file to download
function mkEl(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function mkBtn(text, fn, cls) {
  const b = mkEl('button', 'abtn' + (cls ? ' ' + cls : ''));
  b.textContent = text;
  b.onclick = fn;
  return b;
}
function modal(fill, onCancel) {
  // fill(box, close, cancel). Left or right click on the empty backdrop, or Esc, cancels.
  const bd = mkEl('div', 'modal-bd'),
    box = mkEl('div', 'modal');
  bd.appendChild(box);
  document.body.appendChild(bd);
  let done = false;
  const onKey = e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      cancel();
    }
  };
  const close = () => {
    if (done) return;
    done = true;
    bd.remove();
    removeEventListener('keydown', onKey, true);
  };
  const cancel = () => {
    if (done) return;
    close();
    if (onCancel) onCancel();
  };
  addEventListener('keydown', onKey, true);
  bd.addEventListener('pointerdown', e => {
    if (e.target === bd) cancel();
  }); // fires for every mouse button
  bd.addEventListener('contextmenu', e => e.preventDefault());
  fill(box, close, cancel);
  return close;
}
// a text file to download (Export in the replays list)
function saveFile(name, text, type) {
  const a = mkEl('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
const confirmBox = (msg, yes = 'Discard', no = 'Cancel') =>
  new Promise(res =>
    modal(
      (box, close) => {
        box.appendChild(mkEl('p', 'mmsg')).textContent = msg;
        const row = mkEl('div', 'mrow');
        row.append(
          mkBtn(
            yes,
            () => {
              close();
              res(true);
            },
            'c-atk'
          ),
          mkBtn(no, () => {
            close();
            res(false);
          })
        );
        box.appendChild(row);
      },
      () => res(false)
    )
  );
