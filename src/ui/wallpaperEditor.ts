import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import type { ColorMode } from '../lib/config.js';
import type { Mode } from '../lib/mode.js';
import { inheritance, resolveWithOrigin } from '../lib/origin.js';
import { ArrangementView } from './arrangement.js';
import { systemColorMode } from './colorScheme.js';
import { freeTypeName } from './gtype.js';
import { ConfigStore } from './configStore.js';
import { MonitorModel } from './monitorModel.js';
import { MonitorTile } from './monitorTile.js';
import { ThumbnailCache } from './thumbnailCache.js';

export interface WallpaperEditorParams extends Partial<Gtk.Box.ConstructorProps> {
  /** Pack the Light/Dark toggle above the arrangement (default true). When false, place
   *  `modeToggle` yourself, e.g. as a header bar title widget. */
  inlineToggle?: boolean;
  /** Initial `edit-mode`; default the system color-scheme. */
  edit_mode?: ColorMode;
}

function isColorMode(v: unknown): v is ColorMode {
  return v === 'light' || v === 'dark';
}

/**
 * Light/Dark mode toggle + to-scale monitor arrangement over the config file.
 * Property `edit-mode` ('light' | 'dark'): the block being edited; initially the system
 * color-scheme. Signal `entry-written` (colorMode, connector, file, fitMode) after each
 * write. Watches the config, monitors, and window focus only while realized (unrealize
 * runs on window close, before GC, so no JS vfunc runs during finalization).
 */
export const WallpaperEditor = GObject.registerClass(
  {
    GTypeName: freeTypeName('MuralWallpaperEditor'),
    Properties: {
      'edit-mode': GObject.ParamSpec.string(
        'edit-mode', 'Edit mode', 'Color-scheme block being edited: light or dark',
        GObject.ParamFlags.READWRITE, 'light',
      ),
    },
    Signals: {
      'entry-written': {
        param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING, GObject.TYPE_STRING, GObject.TYPE_STRING],
      },
    },
  },
  class extends Gtk.Box {
    declare private _editMode: ColorMode | undefined;
    /** The Light/Dark selector; packed inline unless `inlineToggle: false`. */
    readonly modeToggle: Adw.ToggleGroup;
    private readonly store = new ConfigStore();
    private readonly model = new MonitorModel();
    private readonly cache = new ThumbnailCache();
    private readonly arrangement: ArrangementView;
    private readonly tiles = new Map<string, MonitorTile>();
    private win: Gtk.Window | null = null;
    private rootSig = 0;
    private live = false;

    constructor(params: WallpaperEditorParams = {}) {
      const { inlineToggle = true, ...props } = params;
      super({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, ...props });

      this.modeToggle = new Adw.ToggleGroup({ halign: Gtk.Align.CENTER });
      this.modeToggle.add(new Adw.Toggle({
        name: 'light', label: 'Light', icon_name: 'weather-clear-symbolic',
        tooltip: 'Edit the wallpapers shown with the light style',
      }));
      this.modeToggle.add(new Adw.Toggle({
        name: 'dark', label: 'Dark', icon_name: 'weather-clear-night-symbolic',
        tooltip: 'Edit the wallpapers shown with the dark style',
      }));
      if (this._editMode === undefined) this._editMode = systemColorMode();
      this.modeToggle.set_active_name(this._editMode);
      this.modeToggle.connect('notify::active-name', () => {
        const name = this.modeToggle.get_active_name();
        if (isColorMode(name)) this.edit_mode = name;
      });
      if (inlineToggle) this.append(this.modeToggle);

      this.arrangement = new ArrangementView();
      this.append(this.arrangement);
      this.arrangement.connect('notify::width', () => this.placeTiles());
    }

    get edit_mode(): ColorMode {
      return this._editMode ?? 'light';
    }

    set edit_mode(v: string) {
      if (!isColorMode(v) || v === this._editMode) return;
      this._editMode = v;
      // Unset during construct-time property init (before the toggle exists).
      this.modeToggle?.set_active_name(v);
      this.notify('edit-mode');
      if (this.live) this.refresh();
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
          const colorMode = this.edit_mode;
          this.chooseFile((file) => this.write(colorMode, c, file, this.resolved(colorMode, c)?.mode ?? 'zoom'));
        });
        tile.onMode((c, m) => {
          const file = this.resolved(this.edit_mode, c)?.file;
          if (file) this.write(this.edit_mode, c, file, m); // nothing to attach a mode to otherwise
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
        const r = resolveWithOrigin(cfg, this.edit_mode, connector);
        tile.setEntry(r?.entry.file ?? null, r?.entry.mode ?? 'zoom', inheritance(r?.origin ?? null, this.edit_mode));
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
      this.emit('entry-written', colorMode, connector, file, fitMode);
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
