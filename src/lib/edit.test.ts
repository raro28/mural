import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEntry, type Config } from './config.js';
import { clearDefault, hasDefault, hasMonitorEntry, removeMonitorEntry, setDefault } from './edit.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const V2 = {
  version: 9,
  light: { note: 'x', default: '/day.jpg', monitors: { 'DP-1': { file: '/l.jpg', mode: 'fit' }, 'HDMI-1': { file: '/h.jpg' } } },
  dark: { default: { file: '/night.jpg', mode: 'center' }, monitors: { 'DP-1': { file: '/l-dark.jpg' } } },
};
const LEGACY = { default: '/d.jpg', monitors: { 'DP-1': { file: '/a.jpg', mode: 'fill' } } };

function snapshot(v: unknown): unknown {
  return JSON.parse(JSON.stringify(v));
}

test('setDefault: sets <mode>.default to {file, mode}; other keys and the other mode kept', () => {
  const before = snapshot(V2);
  const out = setDefault(V2, 'light', '/new.jpg', 'fill');
  assert.deepEqual(out, { ...V2, light: { ...V2.light, default: { file: '/new.jpg', mode: 'fill' } } });
  assert.deepEqual(V2, before, 'input not mutated');
  assert.deepEqual(out.dark, V2.dark);
});

test('setDefault: replaces a bare-string default and creates a missing block', () => {
  assert.deepEqual(setDefault({ light: { default: '/a.jpg' } }, 'light', '/b.jpg', 'zoom'),
    { light: { default: { file: '/b.jpg', mode: 'zoom' } } });
  assert.deepEqual(setDefault({ light: {} }, 'dark', '/b.jpg', 'center'),
    { light: {}, dark: { default: { file: '/b.jpg', mode: 'center' } } });
  assert.deepEqual(setDefault({}, 'dark', '/b.jpg', 'fit'),
    { light: {}, dark: { default: { file: '/b.jpg', mode: 'fit' } } });
});

test('setDefault: legacy input converted to v2, the other mode keeps the legacy block', () => {
  const out = setDefault(LEGACY, 'dark', '/n.jpg', 'fit');
  assert.deepEqual(out, { light: LEGACY, dark: { ...LEGACY, default: { file: '/n.jpg', mode: 'fit' } } });
  assert.deepEqual(resolveEntry(out, 'light', 'X'), { file: '/d.jpg', mode: 'zoom' });
  assert.deepEqual(resolveEntry(out, 'dark', 'X'), { file: '/n.jpg', mode: 'fit' });
});

test('setDefault: a non-object block becomes a block with the default', () => {
  assert.deepEqual(setDefault({ light: 3, dark: {} } as any, 'light', '/b.jpg', 'zoom'),
    { light: { default: { file: '/b.jpg', mode: 'zoom' } }, dark: {} });
});

test('clearDefault: removes <mode>.default only', () => {
  const before = snapshot(V2);
  const out = clearDefault(V2, 'dark');
  assert.deepEqual(out, { ...V2, dark: { monitors: V2.dark.monitors } });
  assert.deepEqual(V2, before, 'input not mutated');
  assert.deepEqual(out.light, V2.light);
  assert.equal(Object.hasOwn(out.dark!, 'default'), false);
});

test('clearDefault: the mode then resolves to the other mode', () => {
  const out = clearDefault(V2, 'light');
  assert.deepEqual(resolveEntry(out, 'light', 'X'), { file: '/night.jpg', mode: 'center' });
});

test('clearDefault: legacy input converted, the other mode keeps its default', () => {
  const out = clearDefault(LEGACY, 'light');
  assert.deepEqual(out, { light: { monitors: LEGACY.monitors }, dark: LEGACY });
  assert.deepEqual(resolveEntry(out, 'dark', 'X'), { file: '/d.jpg', mode: 'zoom' });
});

test('clearDefault: nothing to clear -> v2 with the block unchanged', () => {
  assert.deepEqual(clearDefault({ light: { monitors: {} } }, 'light'), { light: { monitors: {} } });
  assert.deepEqual(clearDefault({}, 'dark'), { light: {}, dark: {} });
  assert.deepEqual(clearDefault({ light: {} }, 'dark'), { light: {} });
});

test('removeMonitorEntry: removes <mode>.monitors[connector] only', () => {
  const before = snapshot(V2);
  const out = removeMonitorEntry(V2, 'light', 'DP-1');
  assert.deepEqual(out, { ...V2, light: { ...V2.light, monitors: { 'HDMI-1': { file: '/h.jpg' } } } });
  assert.deepEqual(V2, before, 'input not mutated');
  assert.deepEqual(out.dark, V2.dark);
  assert.deepEqual(resolveEntry(out, 'light', 'DP-1'), { file: '/day.jpg', mode: 'zoom' });
});

test('removeMonitorEntry: the last entry leaves an empty monitors object', () => {
  assert.deepEqual(removeMonitorEntry(V2, 'dark', 'DP-1'), { ...V2, dark: { ...V2.dark, monitors: {} } });
});

test('removeMonitorEntry: legacy input converted, the other mode keeps the entry', () => {
  const out = removeMonitorEntry(LEGACY, 'dark', 'DP-1');
  assert.deepEqual(out, { light: LEGACY, dark: { default: '/d.jpg', monitors: {} } });
  assert.deepEqual(resolveEntry(out, 'dark', 'DP-1'), { file: '/d.jpg', mode: 'zoom' });
});

test('removeMonitorEntry: absent connector or monitors -> v2 with the block unchanged', () => {
  assert.deepEqual(removeMonitorEntry(V2, 'light', 'eDP-1'), V2);
  assert.deepEqual(removeMonitorEntry({ light: { default: '/a.jpg' } }, 'light', 'A'), { light: { default: '/a.jpg' } });
  assert.deepEqual(removeMonitorEntry({ light: { monitors: 3 } } as any, 'light', 'A'), { light: { monitors: 3 } });
  assert.deepEqual(removeMonitorEntry({}, 'light', 'A'), { light: {}, dark: {} });
});

test('removeMonitorEntry: an inherited key is not an entry; a __proto__ connector is data', () => {
  assert.deepEqual(removeMonitorEntry({ light: { monitors: {} } }, 'light', 'toString'), { light: { monitors: {} } });
  const cfg = JSON.parse('{"light":{"monitors":{"__proto__":{"file":"/p.jpg"},"A":{"file":"/a.jpg"}}}}') as Config;
  const out = removeMonitorEntry(cfg, 'light', '__proto__') as any;
  assert.deepEqual(Object.keys(out.light.monitors), ['A']);
  const kept = removeMonitorEntry(cfg, 'light', 'A') as any;
  assert.deepEqual(Object.keys(kept.light.monitors), ['__proto__']);
  assert.equal(Object.getPrototypeOf(kept.light.monitors), Object.prototype);
});

test('hasDefault: own <mode>.default only; legacy default serves both modes', () => {
  assert.equal(hasDefault(V2, 'light'), true);
  assert.equal(hasDefault(V2, 'dark'), true);
  assert.equal(hasDefault(clearDefault(V2, 'dark'), 'dark'), false);
  assert.equal(hasDefault({ light: { default: '/a.jpg' } }, 'dark'), false);
  assert.equal(hasDefault({}, 'light'), false);
  assert.equal(hasDefault({ light: 3 } as any, 'light'), false);
  assert.equal(hasDefault(LEGACY, 'light'), true);
  assert.equal(hasDefault(LEGACY, 'dark'), true);
});

test('hasMonitorEntry: own <mode>.monitors[connector] only; inherited keys are not entries', () => {
  assert.equal(hasMonitorEntry(V2, 'light', 'HDMI-1'), true);
  assert.equal(hasMonitorEntry(V2, 'dark', 'HDMI-1'), false);
  assert.equal(hasMonitorEntry(removeMonitorEntry(V2, 'light', 'DP-1'), 'light', 'DP-1'), false);
  assert.equal(hasMonitorEntry({ light: { monitors: {} } }, 'light', 'toString'), false);
  assert.equal(hasMonitorEntry({ light: { monitors: 3 } } as any, 'light', 'A'), false);
  assert.equal(hasMonitorEntry({}, 'light', 'A'), false);
  assert.equal(hasMonitorEntry(LEGACY, 'dark', 'DP-1'), true);
});
