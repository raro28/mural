import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEntry, type Config } from './config.js';
import { inheritance, resolveWithOrigin } from './origin.js';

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
