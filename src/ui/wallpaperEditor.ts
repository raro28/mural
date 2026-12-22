import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {
  blockFor, normalizeDefault, setMonitorEntry, type ColorMode, type Config, type ConfigV2,
} from '../lib/config.js';
import { clearDefault, hasDefault, hasMonitorEntry, removeMonitorEntry, setDefault } from '../lib/edit.js';
import type { Mode } from '../lib/mode.js';
import { inheritance, modeChangeEntry, removalItem, resolveWithOrigin, type Origin } from '../lib/origin.js';
import { ArrangementView, NAT_W } from './arrangement.js';
import { systemColorMode } from './colorScheme.js';
import { DefaultRow } from './defaultRow.js';
import { freeTypeName } from './gtype.js';
import { newModeToggle } from './modeToggle.js';
import { ConfigStore } from './configStore.js';
import { MonitorModel } from './monitorModel.js';
import { MonitorTile } from './monitorTile.js';
import { ThumbnailCache } from './thumbnailCache.js';

export interface WallpaperEditorParams extends Partial<Gtk.Box.ConstructorProps> {
  /** Initial `mode`; default the system color-scheme. */
  mode?: ColorMode;
  /** Initial `show-mode-toggle`; default true. */
  show_mode_toggle?: boolean;
}

function isColorMode(v: unknown): v is ColorMode {
  return v === 'light' || v === 'dark';
}

/**
 * Light/Dark mode toggle + to-scale monitor arrangement + Default Wallpaper row over the
 * config file.
 * Property `mode` ('light' | 'dark', notify, bindable): the block being edited; initially
 * the system color-scheme. Property `show-mode-toggle` (default true): show the built-in
 * toggle; set false when the host drives `mode` (e.g. bind its own `newModeToggle(editor)`).
 * Property `config-error` (read-only string, notify): why config.json cannot be edited (it
 * has content (not 0 bytes) that cannot be read or parsed as a JSON object), else null; a
 * banner shows it and writes are refused.
 * Signal `entry-written` (colorMode, connector, file, fitMode) after each write; connector ''
 * is the block's default, file and fitMode '' mean the entry was removed.
 * Holds tiles and watches the config, monitors, and window focus only while realized
 * (unrealize runs on window close, before GC, so no JS vfunc runs during finalization).
 * Writable-property backing fields are `declare`d: construct-time setters run inside
 * super(), and a defined field would reset them afterwards under [[Define]] semantics.
 */
export const WallpaperEditor = GObject.registerClass(
  {
    GTypeName: freeTypeName('MuralWallpaperEditor'),
    Properties: {
      'mode': GObject.ParamSpec.string(
        'mode', 'Mode', 'Color-scheme block being edited: light or dark',
        GObject.ParamFlags.READWRITE | GObject.ParamFlags.EXPLICIT_NOTIFY, 'light',
      ),
      'show-mode-toggle': GObject.ParamSpec.boolean(
        'show-mode-toggle', 'Show mode toggle', 'Show the built-in Light/Dark toggle',
        GObject.ParamFlags.READWRITE | GObject.ParamFlags.EXPLICIT_NOTIFY, true,
      ),
      'config-error': GObject.ParamSpec.string(
        'config-error', 'Config error', 'Why config.json cannot be edited, or null',
        GObject.ParamFlags.READABLE | GObject.ParamFlags.EXPLICIT_NOTIFY, null,
      ),
    },
    Signals: {
      'entry-written': {
        param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING, GObject.TYPE_STRING, GObject.TYPE_STRING],
      },
    },
  },
  class extends Gtk.Box {
    declare private _mode: ColorMode | undefined;
    declare private _showModeToggle: boolean | undefined;
    declare private toggle: Adw.ToggleGroup | undefined;
    private readonly store = new ConfigStore();
    private readonly model = new MonitorModel();
    private readonly cache = new ThumbnailCache();
    private readonly arrangement: ArrangementView;
    private readonly banner: Adw.Banner;
    private readonly defaults: Gtk.ListBox;
    private readonly defaultRow: DefaultRow;
    private readonly tiles = new Map<string, MonitorTile>();
    private readonly shown = new Map<string, Origin | null>(); // each tile's origin at the last refresh
    private _configError: string | null = null; // backs `config-error`; set only after construction
    private win: Gtk.Window | null = null;
    private rootSig = 0;
    private live = false;

    constructor(params: WallpaperEditorParams = {}) {
      // GJS rejects an undefined property value, so `{ mode: undefined }` means unset.
      const props = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
      super({ orientation: Gtk.Orientation.VERTICAL, ...props });
      if (this._mode === undefined) this._mode = systemColorMode();

      // Shown while config.json exists but cannot be read or parsed; editing is off then.
      this.banner = new Adw.Banner({ use_markup: false });
      this.append(this.banner);

      // No box `spacing`: an unrevealed banner is still a visible child and would take one.
      // The toggle carries the gap below it instead, and a hidden toggle takes none.
      this.toggle = newModeToggle(this);
      this.toggle.set_margin_bottom(12);
      this.toggle.set_visible(this.show_mode_toggle);
      this.append(this.toggle);

      this.arrangement = new ArrangementView();
      this.append(this.arrangement);

      // The edited block's default, below the arrangement and as wide as it (at most NAT_W).
      this.defaultRow = new DefaultRow(this.cache);
      this.defaults = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'] });
      this.defaults.append(this.defaultRow);
      this.append(new Adw.Clamp({
        maximum_size: NAT_W,
        tightening_threshold: NAT_W,
        margin_top: 12,
        child: this.defaults,
      }));
    }

    get mode(): ColorMode {
      return this._mode ?? 'light';
    }

    set mode(v: string) {
      if (!isColorMode(v) || v === this._mode) return;
      this._mode = v;
      this.notify('mode');
      if (this.live) this.refresh();
    }

    get show_mode_toggle(): boolean {
      return this._showModeToggle ?? true;
    }

    set show_mode_toggle(v: boolean) {
      if (v === this.show_mode_toggle) return;
      this._showModeToggle = v;
      this.toggle?.set_visible(v); // unset while construct-time properties are applied
      this.notify('show-mode-toggle');
    }

    get config_error(): string | null {
      return this._configError;
    }

    vfunc_realize(): void {
      super.vfunc_realize();
      const root = this.get_root();
      this.win = root instanceof Gtk.Window ? root : null;
      // Re-read on focus: covers edits missed while the watcher was off.
      this.rootSig = this.win?.connect('notify::is-active', () => {
        if (this.win?.is_active) this.refresh();
      }) ?? 0;
      this.live = true;
      this.defaultRow.onPick(() => {
        const colorMode = this.mode;
        this.chooseFile((file) => this.setDefaultEntry(colorMode, file, this.ownDefault(colorMode)?.mode ?? 'zoom'));
      });
      this.defaultRow.onMode((m) => {
        const file = this.ownDefault(this.mode)?.file;
        if (file) this.setDefaultEntry(this.mode, file, m);
      });
      this.defaultRow.onClear(() => {
        const colorMode = this.mode;
        this.apply(colorMode, '', '', '', (cfg) => (hasDefault(cfg, colorMode) ? clearDefault(cfg, colorMode) : null));
      });
      this.defaultRow.start();
      this.store.watch(() => this.refresh());
      this.model.onChanged(() => this.rebuildAndRefresh());
      this.rebuildAndRefresh();
    }

    vfunc_unrealize(): void {
      this.store.stop();
      this.model.destroy();
      if (this.win && this.rootSig) this.win.disconnect(this.rootSig);
      this.win = null;
      this.rootSig = 0;
      this.live = false;
      this.defaultRow.teardown(); // its handlers and callbacks hold closures over the row and this editor
      this.dropTiles(); // tiles hold closures over this editor; drop them so both can be collected
      super.vfunc_unrealize();
    }

    private dropTiles(): void {
      this.arrangement.setContent([], new Map());
      for (const tile of this.tiles.values()) tile.teardown();
      this.tiles.clear();
      this.shown.clear();
    }

    private rebuildAndRefresh(): void {
      this.dropTiles();
      for (const { connector, label } of this.model.connectors()) {
        const tile = new MonitorTile(connector, label, this.cache);
        tile.onPick((c) => {
          const colorMode = this.mode;
          this.chooseFile((file) => this.write(colorMode, c, file, this.resolved(colorMode, c)?.mode ?? 'zoom'));
        });
        tile.onMode((c, m) => {
          // Rewrites only the entry the tile shows: a stale tile (its origin changed in the file
          // since the last refresh) writes nothing and is refreshed.
          const e = modeChangeEntry(this.store.read().config ?? {}, this.mode, c, this.shown.get(c) ?? null);
          if (e) this.write(this.mode, c, e.file, m);
          else this.refresh();
        });
        tile.onUseDefault((c) => {
          const colorMode = this.mode;
          this.apply(colorMode, c, '', '', (cfg) => (
            hasMonitorEntry(cfg, colorMode, c) ? removeMonitorEntry(cfg, colorMode, c) : null));
        });
        this.tiles.set(connector, tile);
      }
      this.refresh();
    }

    private resolved(colorMode: ColorMode, connector: string) {
      return resolveWithOrigin(this.store.read().config ?? {}, colorMode, connector)?.entry ?? null;
    }

    /** The block's own default (not a fallback), or null. */
    private ownDefault(colorMode: ColorMode) {
      return normalizeDefault(blockFor(this.store.read().config ?? {}, colorMode));
    }

    private refresh(): void {
      const { config, error } = this.store.read();
      if (error !== this._configError) {
        this._configError = error;
        this.banner.set_title(error ? `${error}. Fix or remove the file to edit wallpapers.` : '');
        this.banner.set_revealed(error !== null);
        this.notify('config-error');
      }
      // An unusable file paints nothing in the reader either: tiles show it as unset.
      const cfg = config ?? {};
      this.arrangement.set_sensitive(error === null);
      for (const [connector, tile] of this.tiles) {
        const r = resolveWithOrigin(cfg, this.mode, connector);
        this.shown.set(connector, r?.origin ?? null);
        tile.setEntry(r?.entry.file ?? null, r?.entry.mode ?? 'zoom', inheritance(r?.origin ?? null, this.mode),
          removalItem(cfg, this.mode, connector));
      }
      this.arrangement.setContent(this.model.geoms(), this.tiles);
      this.defaults.set_sensitive(error === null);
      const widest = Math.max(0, ...this.model.geoms().map((g) => g.geometry.width));
      this.defaultRow.setEntry(normalizeDefault(blockFor(cfg, this.mode)), widest);
    }

    private write(colorMode: ColorMode, connector: string, file: string, fitMode: Mode): void {
      this.apply(colorMode, connector, file, fitMode, (cfg) => setMonitorEntry(cfg, colorMode, connector, file, fitMode));
    }

    private setDefaultEntry(colorMode: ColorMode, file: string, fitMode: Mode): void {
      this.apply(colorMode, '', file, fitMode, (cfg) => setDefault(cfg, colorMode, file, fitMode));
    }

    /** Write `edit(config)`, then emit `entry-written` for the edited slot: `connector` ''
     *  is the block's default; `file` and `fitMode` '' mean the entry was removed. `edit`
     *  returns null when there is nothing to change (a removal whose entry is already gone). */
    private apply(
      colorMode: ColorMode, connector: string, file: string, fitMode: Mode | '',
      edit: (cfg: Config) => ConfigV2 | null,
    ): void {
      // Nothing written while config.json cannot be read or parsed (refresh shows why) or when
      // `edit` returns null.
      if (this.store.edit(edit)) {
        // signal_emit_by_name: @girs 5.x types emit() with the parent class's signals only.
        GObject.signal_emit_by_name(this, 'entry-written', colorMode, connector, file, fitMode);
      }
      this.refresh();
    }

    private chooseFile(onChosen: (file: string) => void): void {
      const dialog = new Gtk.FileDialog({ title: 'Choose an image' });
      const filter = new Gtk.FileFilter();
      filter.add_mime_type('image/*');
      filter.set_name('Images');
      const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype });
      filters.append(filter);
      dialog.set_filters(filters);
      const root = this.get_root();
      dialog.open(root instanceof Gtk.Window ? root : null, null, (_d, res) => {
        try {
          const path = dialog.open_finish(res)?.get_path();
          if (path) onChosen(path);
        } catch {
          /* user cancelled */
        }
      });
    }
  },
);
export type WallpaperEditor = InstanceType<typeof WallpaperEditor>;
