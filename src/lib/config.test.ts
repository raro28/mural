import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseConfig, isV2, modeFromColorScheme, blockFor, normalizeDefault, entryForConnector,
  resolveEntry, connectorsOf, toV2, setMonitorEntry, type Config,
} from './config.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const V2 = {
  light: { default: '/day.jpg', monitors: { 'DP-1': { file: '/l.jpg', mode: 'fit' } } },
  dark: { default: { file: '/night.jpg', mode: 'center' }, monitors: { 'DP-1': { file: '/l-dark.jpg' } } },
};
const LEGACY = { default: '/d.jpg', monitors: { 'DP-1': { file: '/a.jpg', mode: 'fill' } } };

test('parseConfig: valid object', () => {
  assert.deepEqual(parseConfig('{"default":"/a.jpg"}'), { default: '/a.jpg' });
  assert.deepEqual(parseConfig(JSON.stringify(V2)), V2);
});
test('parseConfig: invalid JSON -> {}', () => {
  assert.deepEqual(parseConfig('not json'), {});
});
test('parseConfig: non-object JSON -> {}', () => {
  assert.deepEqual(parseConfig('[1,2]'), {});
  assert.deepEqual(parseConfig('"x"'), {});
  assert.deepEqual(parseConfig('null'), {});
});

test('isV2: detected by a light or dark key', () => {
  assert.equal(isV2(V2), true);
  assert.equal(isV2({ light: {} }), true);
  assert.equal(isV2({ dark: null } as any), true);
  assert.equal(isV2(LEGACY), false);
  assert.equal(isV2({}), false);
});

test('modeFromColorScheme: prefer-dark -> dark, else light', () => {
  assert.equal(modeFromColorScheme('prefer-dark'), 'dark');
  assert.equal(modeFromColorScheme('prefer-light'), 'light');
  assert.equal(modeFromColorScheme('default'), 'light');
  assert.equal(modeFromColorScheme(''), 'light');
  assert.equal(modeFromColorScheme(null), 'light');
  assert.equal(modeFromColorScheme(undefined), 'light');
});

test('blockFor: v2 picks the mode block; legacy serves the flat config to both', () => {
  assert.equal(blockFor(V2, 'light'), V2.light);
  assert.equal(blockFor(V2, 'dark'), V2.dark);
  assert.equal(blockFor(LEGACY, 'light'), LEGACY);
  assert.equal(blockFor(LEGACY, 'dark'), LEGACY);
});
test('blockFor: missing or malformed block -> {}', () => {
  assert.deepEqual(blockFor({ light: {} }, 'dark'), {});
  for (const bad of [null, 'x', 3, [1], true])
    assert.deepEqual(blockFor({ light: bad } as any, 'light'), {});
});

test('normalizeDefault: bare string -> mode zoom', () => {
  assert.deepEqual(normalizeDefault({ default: '/d.jpg' }), { file: '/d.jpg', mode: 'zoom' });
});
test('normalizeDefault: object with/without mode', () => {
  assert.deepEqual(normalizeDefault({ default: { file: '/d.jpg', mode: 'fit' } }), { file: '/d.jpg', mode: 'fit' });
  assert.deepEqual(normalizeDefault({ default: { file: '/d.jpg' } }), { file: '/d.jpg', mode: 'zoom' });
  assert.deepEqual(normalizeDefault({ default: { file: '/d.jpg', mode: 'bogus' } }), { file: '/d.jpg', mode: 'zoom' });
});
test('normalizeDefault: missing/invalid -> null', () => {
  assert.equal(normalizeDefault({}), null);
  assert.equal(normalizeDefault({ default: { mode: 'fit' } as any }), null);
  assert.equal(normalizeDefault({ default: null } as any), null);
  assert.equal(normalizeDefault({ default: ['/d.jpg'] } as any), null);
});
test('normalizeDefault: empty-string file -> null', () => {
  assert.equal(normalizeDefault({ default: '' }), null);
  assert.equal(normalizeDefault({ default: { file: '', mode: 'fit' } }), null);
});

test('entryForConnector: explicit entry, mode normalized', () => {
  const c = { monitors: { 'DP-1': { file: '/a.jpg', mode: 'center' } } };
  assert.deepEqual(entryForConnector(c, 'DP-1'), { file: '/a.jpg', mode: 'center' });
  assert.deepEqual(entryForConnector({ monitors: { 'DP-1': { file: '/a.jpg' } } }, 'DP-1'), { file: '/a.jpg', mode: 'zoom' });
});
test('entryForConnector: no entry/file -> null', () => {
  assert.equal(entryForConnector({}, 'DP-1'), null);
  assert.equal(entryForConnector({ monitors: { 'DP-1': {} } }, 'DP-1'), null);
});
test('entryForConnector: empty-string file -> null', () => {
  assert.equal(entryForConnector({ monitors: { 'DP-1': { file: '', mode: 'fit' } } }, 'DP-1'), null);
});
test('entryForConnector: malformed monitors/entry -> null', () => {
  assert.equal(entryForConnector({ monitors: null } as any, 'DP-1'), null);
  assert.equal(entryForConnector({ monitors: 'DP-1' } as any, '0'), null);
  assert.equal(entryForConnector({ monitors: { 'DP-1': '/a.jpg' } } as any, 'DP-1'), null);
  assert.equal(entryForConnector({ monitors: { 'DP-1': null } } as any, 'DP-1'), null);
  assert.equal(entryForConnector({ monitors: { 'DP-1': { file: 7 } } } as any, 'DP-1'), null);
  assert.equal(entryForConnector({ monitors: {} }, 'constructor'), null);
});

test('resolveEntry: step 1, active monitors[connector]', () => {
  assert.deepEqual(resolveEntry(V2, 'light', 'DP-1'), { file: '/l.jpg', mode: 'fit' });
  assert.deepEqual(resolveEntry(V2, 'dark', 'DP-1'), { file: '/l-dark.jpg', mode: 'zoom' });
});
test('resolveEntry: step 2, active default', () => {
  assert.deepEqual(resolveEntry(V2, 'light', 'HDMI-1'), { file: '/day.jpg', mode: 'zoom' });
  assert.deepEqual(resolveEntry(V2, 'dark', 'HDMI-1'), { file: '/night.jpg', mode: 'center' });
  assert.deepEqual(resolveEntry(V2, 'dark', null), { file: '/night.jpg', mode: 'center' });
});
test('resolveEntry: step 3, other monitors[connector]', () => {
  const cfg = { light: { monitors: { 'DP-1': { file: '/l.jpg' } } }, dark: { default: '/night.jpg' } };
  assert.deepEqual(resolveEntry(cfg, 'dark', 'DP-1'), { file: '/night.jpg', mode: 'zoom' }); // step 2 wins
  assert.deepEqual(resolveEntry({ light: cfg.light, dark: {} }, 'dark', 'DP-1'), { file: '/l.jpg', mode: 'zoom' });
  assert.deepEqual(resolveEntry({ light: cfg.light }, 'dark', 'DP-1'), { file: '/l.jpg', mode: 'zoom' });
});
test('resolveEntry: step 3 beats step 4 (other monitors before other default)', () => {
  const cfg = { light: { default: '/day.jpg', monitors: { 'DP-1': { file: '/l.jpg' } } } };
  assert.deepEqual(resolveEntry(cfg, 'dark', 'DP-1'), { file: '/l.jpg', mode: 'zoom' });
});
test('resolveEntry: step 4, other default', () => {
  const cfg = { light: { default: '/day.jpg' }, dark: { monitors: { 'DP-1': { file: '/x.jpg' } } } };
  assert.deepEqual(resolveEntry(cfg, 'dark', 'HDMI-1'), { file: '/day.jpg', mode: 'zoom' });
  assert.deepEqual(resolveEntry(cfg, 'dark', null), { file: '/day.jpg', mode: 'zoom' });
  assert.deepEqual(resolveEntry(cfg, 'light', 'DP-1'), { file: '/day.jpg', mode: 'zoom' }); // step 2
});
test('resolveEntry: step 5, nothing -> null', () => {
  assert.equal(resolveEntry({}, 'light', 'DP-1'), null);
  assert.equal(resolveEntry({ light: {}, dark: {} }, 'dark', 'DP-1'), null);
  assert.equal(resolveEntry({ light: { monitors: { 'DP-1': { file: '/l.jpg' } } } }, 'dark', 'HDMI-1'), null);
});
test('resolveEntry: invalid entries fall through to the next step', () => {
  const cfg = {
    light: { default: '', monitors: { 'DP-1': { file: '' } } },
    dark: { default: { mode: 'fit' }, monitors: { 'DP-1': { file: '/d.jpg', mode: 'bogus' } } },
  } as any;
  assert.deepEqual(resolveEntry(cfg, 'light', 'DP-1'), { file: '/d.jpg', mode: 'zoom' });
});
test('resolveEntry: malformed blocks tolerated', () => {
  const cfg = { light: 'x', dark: { default: '/night.jpg' } } as any;
  assert.deepEqual(resolveEntry(cfg, 'light', 'DP-1'), { file: '/night.jpg', mode: 'zoom' });
  assert.equal(resolveEntry({ light: null, dark: [1] } as any, 'dark', 'DP-1'), null);
});
test('resolveEntry: mixed shape, top-level flat keys ignored once light or dark exists', () => {
  const flat = { default: '/flat.jpg', monitors: { 'DP-1': { file: '/f.jpg' } } };
  for (const mode of ['light', 'dark'] as const) {
    const cfg = { light: { default: '/l.jpg' }, ...flat } as any;
    assert.deepEqual(resolveEntry(cfg, mode, 'DP-1'), { file: '/l.jpg', mode: 'zoom' });
    assert.equal(resolveEntry({ dark: null, ...flat } as any, mode, 'DP-1'), null);
    assert.equal(resolveEntry({ light: 'x', default: '/flat.jpg' } as any, mode, null), null);
  }
});
test('resolveEntry: legacy config resolves identically in both modes', () => {
  for (const mode of ['light', 'dark'] as const) {
    assert.deepEqual(resolveEntry(LEGACY, mode, 'DP-1'), { file: '/a.jpg', mode: 'fill' });
    assert.deepEqual(resolveEntry(LEGACY, mode, 'HDMI-1'), { file: '/d.jpg', mode: 'zoom' });
    assert.deepEqual(resolveEntry(LEGACY, mode, null), { file: '/d.jpg', mode: 'zoom' });
  }
});

test('connectorsOf: union across modes; legacy; malformed', () => {
  const cfg = { light: { monitors: { 'DP-1': {}, 'HDMI-1': {} } }, dark: { monitors: { 'DP-1': {}, 'eDP-1': {} } } };
  assert.deepEqual(connectorsOf(cfg).sort(), ['DP-1', 'HDMI-1', 'eDP-1']);
  assert.deepEqual(connectorsOf(LEGACY), ['DP-1']);
  assert.deepEqual(connectorsOf({ light: { monitors: 'ab' }, dark: 5 } as any), []);
});

test('toV2: legacy copied into both modes, no shared objects', () => {
  const out = toV2(LEGACY);
  assert.deepEqual(out, { light: LEGACY, dark: LEGACY });
  assert.notEqual(out.light, out.dark);
  assert.notEqual(out.light!.monitors, out.dark!.monitors);
  assert.notEqual(out.light!.monitors!['DP-1'], out.dark!.monitors!['DP-1']);
  assert.notEqual(out.light!.monitors, LEGACY.monitors);
  assert.deepEqual(toV2({}), { light: {}, dark: {} });
});
test('toV2: v2 kept, other keys preserved, malformed blocks become {}', () => {
  assert.deepEqual(toV2(V2), V2);
  assert.notEqual(toV2(V2).light, V2.light);
  assert.deepEqual(toV2({ light: { default: '/a.jpg' }, x: 1 } as any), { light: { default: '/a.jpg' }, x: 1 });
  assert.deepEqual(toV2({ light: 'x', dark: { default: '/n.jpg' } } as any), { light: {}, dark: { default: '/n.jpg' } });
  const nul = toV2({ dark: null } as any);
  assert.deepEqual(nul, { dark: {} });
  assert.equal(isV2(nul), true);
});
test('toV2: mixed shape drops the top-level flat keys', () => {
  const out = toV2({ light: 'x', default: '/flat.jpg' } as any);
  assert.deepEqual(out, { light: {} });
  assert.equal(isV2(out), true);
  assert.deepEqual(toV2({ dark: { default: '/n.jpg' }, default: '/flat.jpg', monitors: { 'DP-1': { file: '/f.jpg' } } } as any),
    { dark: { default: '/n.jpg' } });
});
test('toV2: own __proto__ keys kept as data', () => {
  const legacy = parseConfig('{"monitors":{"__proto__":{"file":"/p.jpg"},"DP-1":{"file":"/a.jpg"}}}');
  const out = toV2(legacy);
  for (const m of ['light', 'dark'] as const) {
    assert.deepEqual(Object.keys(out[m]!.monitors!), ['__proto__', 'DP-1']);
    assert.equal(Object.getPrototypeOf(out[m]!.monitors), Object.prototype);
    assert.deepEqual(resolveEntry(out, m, '__proto__'), { file: '/p.jpg', mode: 'zoom' });
  }
  assert.deepEqual(JSON.parse(JSON.stringify(out)).dark.monitors.__proto__, { file: '/p.jpg' });
  const v2 = toV2(parseConfig('{"light":{"__proto__":1,"default":"/d.jpg"},"__proto__":2}'));
  assert.equal(Object.hasOwn(v2, '__proto__'), true);
  assert.equal(Object.hasOwn(v2.light!, '__proto__'), true);
});

// Configs whose resolution toV2 must preserve. Built via JSON so `__proto__` is an own key.
const FIXTURES: string[] = [
  '{}', JSON.stringify(V2), JSON.stringify(LEGACY),
  '{"dark":null}', '{"light":"x","default":"/flat.jpg"}',
  '{"light":{"default":"/l.jpg"},"default":"/flat.jpg","monitors":{"DP-1":{"file":"/f.jpg"}}}',
  '{"dark":{"monitors":{"DP-1":{"file":"/d.jpg","mode":"constructor"}}},"monitors":{"HDMI-1":{"file":"/f.jpg"}}}',
  '{"light":[1],"dark":{"default":{"file":"/n.jpg","mode":"fit"},"monitors":"x"}}',
  '{"default":{"file":"/d.jpg","mode":"toString"},"monitors":{"DP-1":null,"HDMI-1":{"file":""}}}',
  '{"monitors":{"__proto__":{"file":"/p.jpg"},"eDP-1":{"file":"/e.jpg","mode":"center"}}}',
  '{"light":{"monitors":{"__proto__":{"file":"/p.jpg"}}},"dark":{"default":"/n.jpg"}}',
];
const CONNECTORS = ['DP-1', 'HDMI-1', 'eDP-1', '__proto__', 'constructor', null];
test('toV2: output is v2 and resolves as the input, in both modes, for every connector', () => {
  for (const text of FIXTURES) {
    const cfg = parseConfig(text);
    const out = toV2(cfg);
    const reread = parseConfig(JSON.stringify(out));
    assert.equal(isV2(out), true, text);
    for (const mode of ['light', 'dark'] as const)
      for (const c of CONNECTORS) {
        const want = resolveEntry(cfg, mode, c);
        assert.deepEqual(resolveEntry(out, mode, c), want, `${text} ${mode} ${c}`);
        assert.deepEqual(resolveEntry(reread, mode, c), want, `${text} ${mode} ${c} (JSON)`);
      }
    assert.deepEqual(toV2(out), out, `${text} idempotent`);
  }
});

test('setMonitorEntry: v2 input, sets only the target mode', () => {
  const out = setMonitorEntry(V2, 'dark', 'HDMI-1', '/h.jpg', 'fit');
  assert.deepEqual(out.dark!.monitors, { 'DP-1': { file: '/l-dark.jpg' }, 'HDMI-1': { file: '/h.jpg', mode: 'fit' } });
  assert.deepEqual(out.dark!.default, V2.dark.default); // preserved
  assert.deepEqual(out.light, V2.light); // other mode untouched
  assert.equal((V2.dark.monitors as any)['HDMI-1'], undefined); // input untouched
});
test('setMonitorEntry: legacy input converted to v2 in both modes', () => {
  const out = setMonitorEntry(LEGACY, 'light', 'DP-1', '/new.jpg', 'center');
  assert.deepEqual(out, {
    light: { default: '/d.jpg', monitors: { 'DP-1': { file: '/new.jpg', mode: 'center' } } },
    dark: LEGACY,
  });
  assert.deepEqual(LEGACY.monitors['DP-1'], { file: '/a.jpg', mode: 'fill' }); // input untouched
  assert.equal(isV2(out), true);
});
test('setMonitorEntry: missing or malformed target block/monitors', () => {
  assert.deepEqual(setMonitorEntry({ light: { default: '/a.jpg' } }, 'dark', 'DP-1', '/d.jpg', 'zoom'),
    { light: { default: '/a.jpg' }, dark: { monitors: { 'DP-1': { file: '/d.jpg', mode: 'zoom' } } } });
  assert.deepEqual(setMonitorEntry({ dark: { monitors: 'x', default: '/n.jpg' } } as any, 'dark', 'DP-1', '/d.jpg', 'zoom'),
    { dark: { default: '/n.jpg', monitors: { 'DP-1': { file: '/d.jpg', mode: 'zoom' } } } });
  assert.deepEqual(setMonitorEntry({}, 'light', 'DP-1', '/l.jpg', 'fill'),
    { light: { monitors: { 'DP-1': { file: '/l.jpg', mode: 'fill' } } }, dark: {} });
});
test('setMonitorEntry: output round-trips through JSON as v2', () => {
  const cfg: Config = parseConfig(JSON.stringify(setMonitorEntry(LEGACY, 'dark', 'DP-1', '/n.jpg', 'fit')));
  assert.deepEqual(resolveEntry(cfg, 'dark', 'DP-1'), { file: '/n.jpg', mode: 'fit' });
  assert.deepEqual(resolveEntry(cfg, 'light', 'DP-1'), { file: '/a.jpg', mode: 'fill' });
});
