import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEntry, type Config } from './config.js';
import { removeMonitorEntry } from './edit.js';
import { inheritance, modeChangeEntry, removalItem, resolveWithOrigin } from './origin.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const V2 = {
  light: { default: '/day.jpg', monitors: { 'DP-1': { file: '/l.jpg', mode: 'fit' } } },
  dark: { default: { file: '/night.jpg', mode: 'center' }, monitors: { 'DP-1': { file: '/l-dark.jpg' } } },
};
const LEGACY = { default: '/d.jpg', monitors: { 'DP-1': { file: '/a.jpg', mode: 'fill' } } };

test('resolveWithOrigin: each fallback step reports its origin', () => {
  assert.deepEqual(resolveWithOrigin(V2, 'light', 'DP-1'), { entry: { file: '/l.jpg', mode: 'fit' }, origin: 'monitor' });
  assert.deepEqual(resolveWithOrigin(V2, 'dark', 'HDMI-1'), { entry: { file: '/night.jpg', mode: 'center' }, origin: 'default' });
  const lightOnly = { light: { default: '/day.jpg', monitors: { 'DP-1': { file: '/l.jpg' } } } };
  assert.deepEqual(resolveWithOrigin(lightOnly, 'dark', 'DP-1'), { entry: { file: '/l.jpg', mode: 'zoom' }, origin: 'other-monitor' });
  assert.deepEqual(resolveWithOrigin(lightOnly, 'dark', 'HDMI-1'), { entry: { file: '/day.jpg', mode: 'zoom' }, origin: 'other-default' });
  assert.equal(resolveWithOrigin({ light: {}, dark: {} }, 'light', 'DP-1'), null);
});
test('resolveWithOrigin: legacy entries are explicit in both modes', () => {
  for (const mode of ['light', 'dark'] as const) {
    assert.equal(resolveWithOrigin(LEGACY, mode, 'DP-1')!.origin, 'monitor');
    assert.equal(resolveWithOrigin(LEGACY, mode, 'HDMI-1')!.origin, 'default');
  }
});
test('resolveWithOrigin: entry always equals resolveEntry', () => {
  const cfgs: Config[] = [
    V2, LEGACY, {}, { light: {}, dark: {} }, { default: '/flat.jpg', light: {} } as any,
    { light: { monitors: { 'DP-1': { file: '/l.jpg' } } }, dark: { default: '/night.jpg' } },
    { light: 'x', dark: { default: '/night.jpg' } } as any,
    { light: { default: '', monitors: { 'DP-1': { file: '' } } }, dark: { default: { mode: 'fit' }, monitors: { 'DP-1': { file: '/d.jpg' } } } } as any,
  ];
  for (const cfg of cfgs)
    for (const mode of ['light', 'dark'] as const)
      for (const c of ['DP-1', 'HDMI-1'])
        assert.deepEqual(resolveWithOrigin(cfg, mode, c)?.entry ?? null, resolveEntry(cfg, mode, c));
});

test('inheritance: explicit -> null; fallbacks name their source', () => {
  assert.equal(inheritance('monitor', 'light'), null);
  assert.equal(inheritance('default', 'light')!.badge, 'Default');
  assert.equal(inheritance('other-monitor', 'light')!.badge, 'From Dark');
  assert.equal(inheritance('other-default', 'dark')!.badge, 'Light default');
  assert.equal(inheritance(null, 'dark')!.badge, 'Not set');
  assert.match(inheritance('other-monitor', 'dark')!.tooltip, /Light wallpaper.*Dark wallpaper/);
});

const M = { monitors: { 'DP-1': { file: '/m.jpg', mode: 'fit' } } };
const OM = { monitors: { 'DP-1': { file: '/night-m.jpg' } } };
const DL = { file: '/day.jpg', mode: 'zoom' };
const DD = { file: '/night.jpg' };
// [config, edited mode, expected removal item for DP-1]
const REMOVAL: [string, any, 'light' | 'dark', string | null][] = [
  ['own default', { light: { default: DL, ...M } }, 'light', 'use-default'],
  ['own string default', { light: { default: '/day.jpg', ...M } }, 'light', 'use-default'],
  ['legacy default', { default: '/day.jpg', ...M }, 'dark', 'use-default'],
  ['no defaults', { light: M }, 'light', 'inherit'],
  ['other mode entry', { light: M, dark: OM }, 'light', 'inherit'],
  ['other mode default', { light: M, dark: { default: DD } }, 'light', 'inherit'],
  ['empty default', { light: { default: '', ...M }, dark: { default: DD } }, 'light', 'inherit'],
  ['file-less default', { light: { default: { mode: 'fit' }, ...M } }, 'light', 'inherit'],
  ['null default', { light: { default: null, ...M } }, 'light', 'inherit'],
  ['legacy, no default', M, 'light', 'inherit'],
  ['dark edited', { light: { default: DL }, dark: OM }, 'dark', 'inherit'],
  ['inherited', { light: { default: DL } }, 'light', null],
  ['from the other mode', { dark: OM }, 'light', null],
  ['nothing resolves', {}, 'light', null],
  ['entry without a file', { light: { default: DL, monitors: { 'DP-1': { mode: 'fit' } } } }, 'light', null],
];

test('removalItem: an own entry offers use-default when the block default resolves, else inherit', () => {
  for (const [name, cfg, mode, want] of REMOVAL) assert.equal(removalItem(cfg, mode, 'DP-1'), want, name);
});

test('removalItem: offered iff explicit; use-default iff the removal falls back to the block default', () => {
  for (const [name, cfg] of REMOVAL)
    for (const mode of ['light', 'dark'] as const)
      for (const c of ['DP-1', 'HDMI-1']) {
        const item = removalItem(cfg, mode, c);
        assert.equal(item !== null, resolveWithOrigin(cfg, mode, c)?.origin === 'monitor', `${name} ${mode} ${c}`);
        if (item === null) continue;
        const after = resolveWithOrigin(removeMonitorEntry(cfg, mode, c), mode, c)?.origin ?? null;
        assert.equal(item === 'use-default', after === 'default', `${name} ${mode} ${c}: after ${after}`);
      }
});

test('modeChangeEntry: the resolved entry while its origin is the one shown, else null', () => {
  const explicit = { light: { default: DL, ...M } };
  assert.deepEqual(modeChangeEntry(explicit, 'light', 'DP-1', 'monitor'), { file: '/m.jpg', mode: 'fit' });
  assert.deepEqual(modeChangeEntry({ light: { default: DL } }, 'light', 'DP-1', 'default'), DL);
  assert.deepEqual(modeChangeEntry({ dark: OM }, 'light', 'DP-1', 'other-monitor'), { file: '/night-m.jpg', mode: 'zoom' });
  // An explicit tile whose entry was removed externally: the fallback is not written.
  assert.equal(modeChangeEntry({ light: { default: DL } }, 'light', 'DP-1', 'monitor'), null);
  assert.equal(modeChangeEntry({ dark: OM }, 'light', 'DP-1', 'monitor'), null);
  assert.equal(modeChangeEntry({}, 'light', 'DP-1', 'monitor'), null);
  // An inherited tile that gained an own entry externally.
  assert.equal(modeChangeEntry(explicit, 'light', 'DP-1', 'default'), null);
  // A tile that showed nothing never writes.
  assert.equal(modeChangeEntry(explicit, 'light', 'DP-1', null), null);
});
