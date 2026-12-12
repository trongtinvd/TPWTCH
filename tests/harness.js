// harness.js - the test registry and the helpers every suite shares (no THREE, no DOM).
// A suite file (tests/suites/*.js) registers one or more named suites with Tests.add(name, fn). Tests.run(filter) runs them (all, or only
// the suites whose name equals / starts with one of the filter words) and returns the result lines ('PASS ...' / 'FAIL ...').
// Run one area:  node tests/run.js --only combat      (several: --only combat,stack)      browser: cardGame.selfTest('combat')
// List the suites: node tests/run.js --list
const Tests = (function () {
  const suites = [],
    out = []; // the result lines of the current run (shared by every helper below; cleared by run)
  const check = (name, ok, detail) =>
    out.push((ok ? 'PASS ' : 'FAIL ') + name + (!ok && detail !== undefined ? '  | ' + detail : ''));
  const eq = (name, got, want) =>
    check(
      name,
      JSON.stringify(got) === JSON.stringify(want),
      'expected ' + JSON.stringify(want) + ', got ' + JSON.stringify(got)
    );
  const xfail = (name, ok) =>
    out.push(ok ? 'FAIL (known bug looks fixed: turn into a normal check) ' + name : 'XFAIL (known bug) ' + name);
  // helpers a suite file destructures:  const { check, eq } = Tests.ctx;
  const ctx = { out, check, eq, xfail };

  const wanted = (name, want) => !want.length || want.some(w => name === w || name.startsWith(w));
  return {
    ctx,
    suites,
    add: (name, fn) => suites.push({ name, fn }),
    names: () => suites.map(s => s.name),
    run(only) {
      const want = []
        .concat(only || [])
        .flatMap(x => String(x).split(','))
        .map(x => x.trim())
        .filter(Boolean);
      out.length = 0;
      let n = 0;
      for (const s of suites) {
        if (!wanted(s.name, want)) continue;
        n++;
        try {
          s.fn();
        } catch (e) {
          out.push('FAIL suite "' + s.name + '" threw  | ' + ((e && e.stack) || e)); // one broken suite never hides the others
        }
      }
      if (!n && want.length)
        out.push('FAIL no suite matches "' + want.join(',') + '"  | suites: ' + suites.map(s => s.name).join(', '));
      out.push(
        '---- ' +
          out.filter(l => l.startsWith('PASS')).length +
          ' passed, ' +
          out.filter(l => l.startsWith('FAIL')).length +
          ' failed, ' +
          out.filter(l => l.startsWith('XFAIL')).length +
          ' known bug(s) documented' +
          (want.length ? ' (only: ' + want.join(', ') + ', ' + n + ' suites)' : '')
      );
      console.log(out.join('\n'));
      return out.slice();
    },
  };
})();
