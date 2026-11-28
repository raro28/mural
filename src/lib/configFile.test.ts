import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configState, monitorEntryText } from './configFile.js';

test('configState: no file -> empty config, writable', () => {
  assert.deepEqual(configState(null), { config: {}, error: null });
});

test('configState: a JSON object -> parsed config', () => {
  const text = '{ "light": { "default": "/l.jpg" }, "foreign": 1 }';
  assert.deepEqual(configState(text), { config: { light: { default: '/l.jpg' }, foreign: 1 }, error: null });
  assert.deepEqual(configState('{}'), { config: {}, error: null });
});

test('configState: a leading UTF-8 BOM is ignored', () => {
  assert.deepEqual(configState('﻿{ "light": { "default": "/l.jpg" } }'), { config: { light: { default: '/l.jpg' } }, error: null });
  assert.deepEqual(configState('﻿{}'), { config: {}, error: null });
  assert.deepEqual(configState('﻿[]'), { config: null, error: 'config.json does not hold a JSON object' });
  assert.deepEqual(configState('﻿{'), { config: null, error: 'config.json is not valid JSON' });
  assert.deepEqual(configState('{﻿}'), { config: null, error: 'config.json is not valid JSON' }, 'only a leading BOM');
});

test('configState: a file with no content (0 bytes, or a BOM only) -> empty config, writable', () => {
  assert.deepEqual(configState(''), { config: {}, error: null });
  assert.deepEqual(configState('﻿'), { config: {}, error: null });
});

test('configState: invalid JSON -> error, no config', () => {
  for (const text of ['  \n', '﻿ \n', '{', '{ "light": { "monitors": { "A": {}, } } }', 'light'])
    assert.deepEqual(configState(text), { config: null, error: 'config.json is not valid JSON' }, JSON.stringify(text));
});

test('configState: JSON that is not an object -> error, no config', () => {
  for (const text of ['null', '[]', '[{"light":{}}]', '"x"', '3', 'true'])
    assert.deepEqual(configState(text), { config: null, error: 'config.json does not hold a JSON object' }, text);
});

test('monitorEntryText: missing file -> v2 with the one entry (empty config copied to both blocks)', () => {
  const text = monitorEntryText(configState(null), 'dark', 'DP-1', '/a.jpg', 'fit');
  assert.deepEqual(JSON.parse(text!), { light: {}, dark: { monitors: { 'DP-1': { file: '/a.jpg', mode: 'fit' } } } });
  assert.ok(text!.endsWith('}\n'));
});

test('monitorEntryText: keeps keys Mural does not own', () => {
  const state = configState('{ "version": 9, "light": { "note": "x", "default": "/l.jpg" } }');
  const out = JSON.parse(monitorEntryText(state, 'light', 'A', '/1.jpg', 'zoom')!);
  assert.deepEqual(out, { version: 9, light: { note: 'x', default: '/l.jpg', monitors: { A: { file: '/1.jpg', mode: 'zoom' } } } });
});

test('monitorEntryText: an empty file and a BOM-prefixed object are written as v2', () => {
  const empty = JSON.parse(monitorEntryText(configState(''), 'light', 'A', '/1.jpg', 'zoom')!);
  assert.deepEqual(empty, { light: { monitors: { A: { file: '/1.jpg', mode: 'zoom' } } }, dark: {} });
  const bom = monitorEntryText(configState('﻿{ "foreign": 1, "light": {} }'), 'dark', 'A', '/1.jpg', 'fit')!;
  assert.deepEqual(JSON.parse(bom), { foreign: 1, light: {}, dark: { monitors: { A: { file: '/1.jpg', mode: 'fit' } } } });
  assert.ok(!bom.includes('﻿'));
});

test('monitorEntryText: an unusable file refuses the write', () => {
  for (const text of ['{', '[]', 'null', ' ', '﻿[]'])
    assert.equal(monitorEntryText(configState(text), 'light', 'A', '/1.jpg', 'zoom'), null, text);
});
