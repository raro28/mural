import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configState, editedText, monitorEntryText } from './configFile.js';
import { clearDefault, removeMonitorEntry, setDefault } from './edit.js';

test('configState: no file -> empty config, writable', () => {
  assert.deepEqual(configState(null), { config: {}, error: null });
});

test('configState: a JSON object -> parsed config', () => {
  const text = '{ "light": { "default": "/l.jpg" }, "foreign": 1 }';
  assert.deepEqual(configState(text), { config: { light: { default: '/l.jpg' }, foreign: 1 }, error: null });
  assert.deepEqual(configState('{}'), { config: {}, error: null });
});

test('configState: a 0-byte file -> empty config, writable', () => {
  assert.deepEqual(configState(''), { config: {}, error: null });
});

test('configState: a BOM-prefixed file is not valid JSON (the reader does not accept a BOM)', () => {
  for (const text of ['\uFEFF', '\uFEFF{}', '\uFEFF{ "light": { "default": "/l.jpg" } }'])
    assert.deepEqual(configState(text), { config: null, error: 'config.json is not valid JSON' }, JSON.stringify(text));
});

test('configState: invalid JSON -> error, no config', () => {
  for (const text of ['  \n', '{', '{ "light": { "monitors": { "A": {}, } } }', 'light'])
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

test('monitorEntryText: a 0-byte file is written as v2', () => {
  const out = JSON.parse(monitorEntryText(configState(''), 'light', 'A', '/1.jpg', 'zoom')!);
  assert.deepEqual(out, { light: { monitors: { A: { file: '/1.jpg', mode: 'zoom' } } }, dark: {} });
});

test('monitorEntryText: an unusable file refuses the write', () => {
  for (const text of ['{', '[]', 'null', ' ', '\uFEFF', '\uFEFF{}'])
    assert.equal(monitorEntryText(configState(text), 'light', 'A', '/1.jpg', 'zoom'), null, text);
});

test('editedText: the edit applied to the state config, as the file text', () => {
  const state = configState('{ "x": 1, "light": { "default": "/l.jpg", "monitors": { "A": { "file": "/a.jpg" } } } }');
  assert.deepEqual(JSON.parse(editedText(state, (c) => setDefault(c, 'dark', '/d.jpg', 'fit'))!),
    { x: 1, light: { default: '/l.jpg', monitors: { A: { file: '/a.jpg' } } }, dark: { default: { file: '/d.jpg', mode: 'fit' } } });
  assert.deepEqual(JSON.parse(editedText(state, (c) => clearDefault(c, 'light'))!),
    { x: 1, light: { monitors: { A: { file: '/a.jpg' } } } });
  const text = editedText(state, (c) => removeMonitorEntry(c, 'light', 'A'));
  assert.deepEqual(JSON.parse(text!), { x: 1, light: { default: '/l.jpg', monitors: {} } });
  assert.ok(text!.endsWith('}\n'));
});

test('editedText: an edit that returns null writes nothing', () => {
  assert.equal(editedText(configState('{ "default": "/d.jpg" }'), () => null), null);
  assert.equal(editedText(configState(null), () => null), null);
});

test('editedText: an unusable file refuses the edit', () => {
  for (const text of ['{', '[]', 'null', ' ', '\uFEFF{}'])
    assert.equal(editedText(configState(text), (c) => setDefault(c, 'light', '/1.jpg', 'zoom')), null, text);
});
