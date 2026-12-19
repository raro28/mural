import { parseConfig, setMonitorEntry, type ColorMode, type Config, type ConfigV2 } from './config.js';
import type { Mode } from './mode.js';

/** A config file's content: a config to edit, or why the file must not be overwritten. */
export type ConfigState = { config: Config; error: null } | { config: null; error: string };

/** State for the config file's text; null = no file (an empty config). A 0-byte file is an
 *  empty config too: a write replaces nothing. Any other file must hold a JSON object:
 *  anything else (a UTF-8 BOM included, which the reader does not accept) is reported and
 *  left alone, since a write would replace content Mural cannot read. */
export function configState(text: string | null): ConfigState {
  if (text === null || text === '') return { config: {}, error: null };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { config: null, error: 'config.json is not valid JSON' };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return { config: null, error: 'config.json does not hold a JSON object' };
  return { config: parseConfig(text), error: null };
}

/** The file text with <mode>.monitors[connector] set (v2 shape, other keys kept), or null
 *  when the state refuses writes. */
export function monitorEntryText(
  state: ConfigState, mode: ColorMode, connector: string, file: string, fitMode: Mode,
): string | null {
  return editedText(state, (cfg) => setMonitorEntry(cfg, mode, connector, file, fitMode));
}

/** The file text of `edit(config)`, or null when the state refuses writes or `edit` returns
 *  null (nothing to change). */
export function editedText(state: ConfigState, edit: (cfg: Config) => ConfigV2 | null): string | null {
  if (state.config === null) return null;
  const out = edit(state.config);
  return out === null ? null : JSON.stringify(out, null, 2) + '\n';
}
