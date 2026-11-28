import type Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import type { ColorMode } from '../lib/config.js';
import type { Mode } from '../lib/mode.js';
import { inheritance, resolveWithOrigin } from '../lib/origin.js';
import { ArrangementView } from './arrangement.js';
import { systemColorMode } from './colorScheme.js';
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
 * Light/Dark mode toggle + to-scale monitor arrangement over the config file.
 * Property `mode` ('light' | 'dark', notify, bindable): the block being edited; initially
 * the system color-scheme. Property `show-mode-toggle` (default true): show the built-in
 * toggle; set false when the host drives `mode` (e.g. bind its own `newModeToggle(editor)`).
 * Signal `entry-written` (colorMode, connector, file, fitMode) after each write.
 * Watches the config, monitors, and window focus only while realized (unrealize runs on
 * window close, before GC, so no JS vfunc runs during finalization).
 * Property backing fields are `declare`d: construct-time setters run inside super(), and a
 * defined field would reset them afterwards under [[Define]] class-field semantics.
 */
export const WallpaperEditor = GObject.registerClass(
  {
    GTypeName: freeTypeName('MuralWallpaperEditor'),
    Properties: {
      'mode': GObject.ParamSpec.string(
        'mode', 'Mode', 'Color-scheme block being edited: light or dark',
        GObject.ParamFlags.READWRITE, 'light',
      ),
      'show-mode-toggle': GObject.ParamSpec.boolean(
        'show-mode-toggle', 'Show mode toggle', 'Show the built-in Light/Dark toggle',
        GObject.ParamFlags.READWRITE, true,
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
    private readonly tiles = new Map<string, MonitorTile>();
    private win: Gtk.Window | null = null;
    private rootSig = 0;
    private live = false;

    constructor(params: WallpaperEditorParams = {}) {
      // GJS rejects an undefined property value, so `{ mode: undefined }` means unset.
      const props = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
      super({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, ...props });
      if (this._mode === undefined) this._mode = systemColorMode();

      this.toggle = newModeToggle(this);
      this.toggle.set_visible(this.show_mode_toggle);
      this.append(this.toggle);

      this.arrangement = new ArrangementView();
      this.append(this.arrangement);
      this.arrangement.connect('notify::width', () => this.placeTiles());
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

    vfunc_realize(): void {
      super.vfunc_realize();
      const root = this.get_root();
      this.win = root instanceof Gtk.Window ? root : null;
      // Re-read on focus: covers edits missed while the watcher was off.
      this.rootSig = this.win?.connect('notify::is-active', () => {
        if (this.win?.is_active) this.refresh();
      }) ?? 0;
      this.live = true;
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
      super.vfunc_unrealize();
    }

    private rebuildAndRefresh(): void {
      this.tiles.clear();
      for (const { connector, label } of this.model.connectors()) {
        const tile = new MonitorTile(connector, label, this.cache);
        tile.onPick((c) => {
          const colorMode = this.mode;
          this.chooseFile((file) => this.write(colorMode, c, file, this.resolved(colorMode, c)?.mode ?? 'zoom'));
        });
        tile.onMode((c, m) => {
          const file = this.resolved(this.mode, c)?.file;
          if (file) this.write(this.mode, c, file, m); // nothing to attach a mode to otherwise
        });
        this.tiles.set(connector, tile);
      }
      this.refresh();
    }

    private resolved(colorMode: ColorMode, connector: string) {
      return resolveWithOrigin(this.store.read(), colorMode, connector)?.entry ?? null;
    }

    private refresh(): void {
      const cfg = this.store.read();
      for (const [connector, tile] of this.tiles) {
        const r = resolveWithOrigin(cfg, this.mode, connector);
        tile.setEntry(r?.entry.file ?? null, r?.entry.mode ?? 'zoom', inheritance(r?.origin ?? null, this.mode));
      }
      this.placeTiles();
    }

    private placeTiles(): void {
      const w = this.arrangement.get_width() || 560; // 0 before first allocation -> fallback
      // Fit to width; cap the height so a tall (portrait) arrangement stays reasonable.
      this.arrangement.render(this.model.arrange(w, 280), this.tiles);
    }

    private write(colorMode: ColorMode, connector: string, file: string, fitMode: Mode): void {
      this.store.setMonitor(colorMode, connector, file, fitMode);
      // signal_emit_by_name: @girs 5.x types emit() with the parent class's signals only.
      GObject.signal_emit_by_name(this, 'entry-written', colorMode, connector, file, fitMode);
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
