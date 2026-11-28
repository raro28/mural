import { normalizeMode, type Mode } from './mode.js';

export interface MonitorEntry {
  file?: string;
  mode?: string;
}

/** One color-scheme block; also the whole legacy (flat) config. */
export interface ModeConfig {
  monitors?: Record<string, MonitorEntry>;
  default?: string | { file: string; mode?: string };
}

/** Current config shape: one block per color scheme. */
export interface ConfigV2 {
  light?: ModeConfig;
  dark?: ModeConfig;
}

/** A parsed config: v2 when it has a `light` or `dark` key, else legacy flat. */
export type Config = ConfigV2 | ModeConfig;

export type ColorMode = 'light' | 'dark';

/** A fully-resolved wallpaper choice. */
export interface Entry {
  file: string;
  mode: Mode;
}

/** Tolerant parse: any invalid/non-object JSON yields an empty config. */
export function parseConfig(text: string): Config {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {};
  }
  return isObject(value) ? (value as Config) : {};
}

/** True when the config has the v2 shape (a `light` or `dark` key). */
export function isV2(cfg: Config): cfg is ConfigV2 {
  return 'light' in cfg || 'dark' in cfg;
}

/** Active color mode for an `org.gnome.desktop.interface color-scheme` value. */
export function modeFromColorScheme(scheme: string | null | undefined): ColorMode {
  return scheme === 'prefer-dark' ? 'dark' : 'light';
}

/** The block for a color mode; legacy configs serve the same block to both modes.
 *  A missing or non-object block yields {}. */
export function blockFor(cfg: Config, mode: ColorMode): ModeConfig {
  if (!isV2(cfg)) return cfg;
  const b: unknown = cfg[mode];
  return isObject(b) ? (b as ModeConfig) : {};
}

/** Resolve a block's default to {file, mode}; bare string -> mode zoom. */
export function normalizeDefault(block: ModeConfig): Entry | null {
  const d = block.default;
  if (typeof d === 'string') return d === '' ? null : { file: d, mode: 'zoom' };
  if (isObject(d) && typeof d.file === 'string' && d.file !== '')
    return { file: d.file, mode: normalizeMode(d.mode) };
  return null;
}

/** Resolve a block's explicit entry for a connector to {file, mode}, or null when unset. */
export function entryForConnector(block: ModeConfig, connector: string): Entry | null {
  const m: unknown = block.monitors;
  const e: unknown = isObject(m) && Object.hasOwn(m, connector) ? (m as Record<string, unknown>)[connector] : null;
  if (!isObject(e) || typeof e.file !== 'string' || e.file === '') return null;
  return { file: e.file, mode: normalizeMode(typeof e.mode === 'string' ? e.mode : undefined) };
}

/** Wallpaper for a monitor in the active mode. Order: active monitors[connector] ->
 *  active default -> other monitors[connector] -> other default -> null.
 *  A null connector (monitor absent from the config) skips the monitors steps. */
export function resolveEntry(cfg: Config, mode: ColorMode, connector: string | null): Entry | null {
  for (const m of [mode, otherMode(mode)]) {
    const block = blockFor(cfg, m);
    const entry = (connector !== null ? entryForConnector(block, connector) : null) ?? normalizeDefault(block);
    if (entry) return entry;
  }
  return null;
}

/** Every connector named under `monitors` in either mode. */
export function connectorsOf(cfg: Config): string[] {
  const out = new Set<string>();
  for (const m of ['light', 'dark'] as const) {
    const mons: unknown = blockFor(cfg, m).monitors;
    if (isObject(mons)) for (const c of Object.keys(mons)) out.add(c);
  }
  return [...out];
}

/** The config in v2 shape; the result always satisfies isV2 and resolves as the input.
 *  Legacy input is copied into both `light` and `dark`. v2 input keeps its other keys,
 *  drops top-level `default`/`monitors` (ignored once a block exists), and a non-object
 *  block becomes {}. */
export function toV2(cfg: Config): ConfigV2 {
  if (!isV2(cfg)) return { light: copyBlock(cfg), dark: copyBlock(cfg) };
  const out: ConfigV2 & ModeConfig = { ...cfg };
  delete out.default;
  delete out.monitors;
  for (const m of ['light', 'dark'] as const) {
    if (!(m in cfg)) continue;
    const b: unknown = cfg[m];
    out[m] = isObject(b) ? copyBlock(b as ModeConfig) : {};
  }
  return out;
}

/** Return a new v2 config with <mode>.monitors[connector] = {file, mode: fitMode};
 *  everything else preserved. Legacy input is converted with toV2 first. */
export function setMonitorEntry(
  cfg: Config, mode: ColorMode, connector: string, file: string, fitMode: Mode,
): ConfigV2 {
  const v2 = toV2(cfg);
  const block = v2[mode] ?? {};
  const mons: unknown = block.monitors;
  const monitors = isObject(mons) ? (mons as Record<string, MonitorEntry>) : {};
  return { ...v2, [mode]: { ...block, monitors: { ...monitors, [connector]: { file, mode: fitMode } } } };
}

function otherMode(mode: ColorMode): ColorMode {
  return mode === 'dark' ? 'light' : 'dark';
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Copy a block so the two modes of a converted legacy config share no objects.
 *  Spread and fromEntries define own keys, so a JSON `__proto__` connector is kept as data. */
function copyBlock(b: ModeConfig): ModeConfig {
  const out: ModeConfig = { ...b };
  if (isObject(b.monitors))
    out.monitors = Object.fromEntries(Object.entries(b.monitors).map(([c, e]) => [c, isObject(e) ? { ...e } : e]));
  if (isObject(b.default)) out.default = { ...b.default };
  return out;
}
