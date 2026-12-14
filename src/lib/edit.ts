// Mural's block edits beyond the shared contract (config.ts): a block's default and the
// removal of a monitor entry. Each returns a new v2 config (legacy input converted with
// toV2); keys Mural does not own and the other mode's block are kept.
import { toV2, type ColorMode, type Config, type ConfigV2, type MonitorEntry } from './config.js';
import type { Mode } from './mode.js';

/** <mode>.default = {file, mode: fitMode}. */
export function setDefault(cfg: Config, mode: ColorMode, file: string, fitMode: Mode): ConfigV2 {
  const v2 = toV2(cfg);
  return { ...v2, [mode]: { ...v2[mode], default: { file, mode: fitMode } } };
}

/** <mode> has a `default` key of its own (legacy input: the flat `default`). */
export function hasDefault(cfg: Config, mode: ColorMode): boolean {
  const block = toV2(cfg)[mode];
  return block !== undefined && Object.hasOwn(block, 'default');
}

/** <mode>.monitors has an own `connector` key (legacy input: the flat `monitors`). */
export function hasMonitorEntry(cfg: Config, mode: ColorMode, connector: string): boolean {
  const mons: unknown = toV2(cfg)[mode]?.monitors;
  return mons !== null && typeof mons === 'object' && !Array.isArray(mons) && Object.hasOwn(mons, connector);
}

/** <mode>.default removed; the block is otherwise kept. */
export function clearDefault(cfg: Config, mode: ColorMode): ConfigV2 {
  const v2 = toV2(cfg);
  const block = v2[mode];
  if (block === undefined || !Object.hasOwn(block, 'default')) return v2;
  const out = { ...block };
  delete out.default;
  return { ...v2, [mode]: out };
}

/** <mode>.monitors[connector] removed, so that monitor inherits again. An emptied
 *  `monitors` stays as {}. */
export function removeMonitorEntry(cfg: Config, mode: ColorMode, connector: string): ConfigV2 {
  const v2 = toV2(cfg);
  const block = v2[mode];
  const mons: unknown = block?.monitors;
  if (mons === null || typeof mons !== 'object' || Array.isArray(mons) || !Object.hasOwn(mons, connector)) return v2;
  // fromEntries defines own keys, so a JSON `__proto__` connector stays data.
  const monitors: Record<string, MonitorEntry> = Object.fromEntries(
    Object.entries(mons as Record<string, MonitorEntry>).filter(([c]) => c !== connector),
  );
  return { ...v2, [mode]: { ...block, monitors } };
}
