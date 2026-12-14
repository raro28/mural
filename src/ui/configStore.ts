import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { setMonitorEntry, type ColorMode, type Config, type ConfigV2 } from '../lib/config.js';
import { configState, editedText, type ConfigState } from '../lib/configFile.js';
import type { Mode } from '../lib/mode.js';

declare const TextDecoder: new (encoding?: string, options?: { fatal?: boolean }) => { decode(input?: Uint8Array): string };
declare const TextEncoder: new () => { encode(input: string): Uint8Array };

export class ConfigStore {
  private readonly configDir: string;
  private readonly configPath: string;
  private monitor: Gio.FileMonitor | null = null;

  constructor() {
    this.configDir = GLib.build_filenamev([GLib.get_user_config_dir(), 'per-monitor-wallpaper']);
    this.configPath = GLib.build_filenamev([this.configDir, 'config.json']);
    GLib.mkdir_with_parents(this.configDir, 0o755);
  }

  /** The config, or an error when config.json exists but cannot be read or parsed. */
  read(): ConfigState {
    let bytes: Uint8Array;
    try {
      bytes = GLib.file_get_contents(this.configPath)[1];
    } catch (e) {
      if (e instanceof GLib.Error && e.matches(GLib.file_error_quark(), GLib.FileError.NOENT))
        return configState(null);
      const msg = String((e as Error).message ?? e); // "Failed to open file “…”: <reason>"
      const i = msg.lastIndexOf(': ');
      return { config: null, error: `config.json cannot be read (${i < 0 ? msg : msg.slice(i + 2)})` };
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { config: null, error: 'config.json is not valid UTF-8' };
    }
    return configState(text);
  }

  /** Set <colorMode>.monitors[connector]; always writes the v2 shape. Returns false, writing
   *  nothing, when read() reports an error. */
  setMonitor(colorMode: ColorMode, connector: string, file: string, fitMode: Mode): boolean {
    return this.edit((cfg) => setMonitorEntry(cfg, colorMode, connector, file, fitMode));
  }

  /** Write `edit(config)` (tolerant read-modify-write). Returns false, writing nothing, when
   *  read() reports an error or `edit` returns null. */
  edit(edit: (cfg: Config) => ConfigV2 | null): boolean {
    const text = editedText(this.read(), edit);
    if (text === null) return false;
    // replace_contents (no etag, no backup): a regular file is replaced atomically (temp file
    // + rename, mode kept); a symlinked or hard-linked file is rewritten in place.
    Gio.File.new_for_path(this.configPath).replace_contents(
      new TextEncoder().encode(text),
      null,
      false,
      Gio.FileCreateFlags.NONE,
      null,
    );
    return true;
  }

  watch(onChange: () => void): void {
    this.stop();
    const dir = Gio.File.new_for_path(this.configDir);
    this.monitor = dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
    this.monitor.connect('changed', (_m, f, other) => {
      const p = f ? f.get_path() : null;
      const op = other ? other.get_path() : null;
      if (p === this.configPath || op === this.configPath) onChange();
    });
  }

  stop(): void {
    if (this.monitor) {
      this.monitor.cancel();
      this.monitor = null;
    }
  }
}
