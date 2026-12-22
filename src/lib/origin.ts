import {
  blockFor, entryForConnector, normalizeDefault, type ColorMode, type Config, type Entry,
} from './config.js';

/** Which fallback step supplied a monitor's entry, relative to the edited mode. */
export type Origin = 'monitor' | 'default' | 'other-monitor' | 'other-default';

export interface Resolved {
  entry: Entry;
  origin: Origin;
}

/** Marker for a tile whose entry is not explicit for the edited mode. */
export interface Inheritance {
  badge: string;
  tooltip: string;
}

const TITLE: Record<ColorMode, string> = { light: 'Light', dark: 'Dark' };

/** resolveEntry plus the step that matched; same order: monitors[c] -> default, active
 *  mode first, then the other mode. */
export function resolveWithOrigin(cfg: Config, mode: ColorMode, connector: string): Resolved | null {
  const other: ColorMode = mode === 'dark' ? 'light' : 'dark';
  const steps: [ColorMode, Origin, Origin][] = [
    [mode, 'monitor', 'default'],
    [other, 'other-monitor', 'other-default'],
  ];
  for (const [m, monitorOrigin, defaultOrigin] of steps) {
    const block = blockFor(cfg, m);
    const e = entryForConnector(block, connector);
    if (e) return { entry: e, origin: monitorOrigin };
    const d = normalizeDefault(block);
    if (d) return { entry: d, origin: defaultOrigin };
  }
  return null;
}

/** The item a tile's menu offers to remove the monitor's own entry. */
export type RemovalItem = 'use-default' | 'inherit';

/** The removal item for a monitor in the edited mode: null unless it has its own entry;
 *  'use-default' when the block's default resolves (the monitor falls back to it), else
 *  'inherit'. */
export function removalItem(cfg: Config, mode: ColorMode, connector: string): RemovalItem | null {
  if (resolveWithOrigin(cfg, mode, connector)?.origin !== 'monitor') return null;
  return normalizeDefault(blockFor(cfg, mode)) ? 'use-default' : 'inherit';
}

/** The entry a tile's fit-mode change rewrites: the monitor's resolved entry when its origin
 *  is still `shown`, the origin the tile displays; else null (the tile is stale). */
export function modeChangeEntry(cfg: Config, mode: ColorMode, connector: string, shown: Origin | null): Entry | null {
  const r = resolveWithOrigin(cfg, mode, connector);
  return r !== null && r.origin === shown ? r.entry : null;
}

/** Badge + tooltip for a tile in the edited mode; null when the entry is explicit. */
export function inheritance(origin: Origin | null, mode: ColorMode): Inheritance | null {
  const other = TITLE[mode === 'dark' ? 'light' : 'dark'];
  const set = `Click to set this monitor's ${TITLE[mode]} wallpaper.`;
  switch (origin) {
    case 'monitor':
      return null;
    case 'default':
      return { badge: 'Default', tooltip: `Inherited from the ${TITLE[mode]} default. ${set}` };
    case 'other-monitor':
      return { badge: `From ${other}`, tooltip: `Inherited from this monitor's ${other} wallpaper. ${set}` };
    case 'other-default':
      return { badge: `${other} default`, tooltip: `Inherited from the ${other} default. ${set}` };
    default:
      return { badge: 'Not set', tooltip: `No wallpaper resolves for this monitor. ${set}` };
  }
}
