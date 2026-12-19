import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import type { Entry } from '../lib/config.js';
import type { Mode } from '../lib/mode.js';
import { freeTypeName } from './gtype.js';
import { LABELS, MODES, ThumbnailArea } from './monitorTile.js';
import type { ThumbnailCache } from './thumbnailCache.js';

const THUMB_W = 64;
const THUMB_H = 40;

/**
 * "Default Wallpaper" row for one block's `default`: thumbnail prefix (empty backdrop when
 * unset), fit-mode dropdown and clear button suffixes (hidden when unset). Activating the
 * row picks an image. Handlers are connected by start() and dropped by teardown(): their
 * closures capture this row, and GC cannot collect a cycle through a native signal.
 */
export const DefaultRow = GObject.registerClass(
  { GTypeName: freeTypeName('MuralDefaultRow') },
  class extends Adw.ActionRow {
    private cache: ThumbnailCache;
    private area: InstanceType<typeof ThumbnailArea>;
    private fit: Gtk.DropDown;
    private clear: Gtk.Button;
    private sigs: [GObject.Object, number][] = [];
    private syncing = false; // set_selected from setEntry writes nothing
    private pickCb: (() => void) | null = null;
    private modeCb: ((m: Mode) => void) | null = null;
    private clearCb: (() => void) | null = null;

    constructor(cache: ThumbnailCache) {
      super({
        title: 'Default Wallpaper',
        subtitle: 'Used by monitors without their own picture',
        activatable: true,
        use_markup: false,
      });
      this.cache = cache;

      this.area = new ThumbnailArea();
      this.area.set_size_request(THUMB_W, THUMB_H);
      this.area.set_valign(Gtk.Align.CENTER);
      this.add_prefix(this.area);

      this.fit = Gtk.DropDown.new_from_strings(MODES.map((m) => LABELS[m]));
      this.fit.set_valign(Gtk.Align.CENTER);
      this.fit.update_property([Gtk.AccessibleProperty.DESCRIPTION], ['Fit Mode']);
      this.add_suffix(this.fit);

      this.clear = new Gtk.Button({
        icon_name: 'edit-clear-symbolic',
        tooltip_text: 'Remove Default Wallpaper',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
      });
      this.add_suffix(this.clear);
      this.setEntry(null, 0);
    }

    /** Show a block's default (null = unset). The thumbnail stands for a monitor
     *  `monitorWidth` px wide (0 = unknown), which scales 'center'. */
    setEntry(entry: Entry | null, monitorWidth: number): void {
      if (monitorWidth > 0) this.area.setRenderScale(THUMB_W / monitorWidth);
      this.area.setContent(entry ? this.cache.texture(entry.file) : null, entry?.mode ?? 'zoom');
      this.syncing = true;
      this.fit.set_selected(MODES.indexOf(entry?.mode ?? 'zoom'));
      this.syncing = false;
      this.fit.set_visible(entry !== null);
      this.clear.set_visible(entry !== null);
    }

    /** Connect the handlers; they call the callbacks set with onPick/onMode/onClear. */
    start(): void {
      this.disconnectAll();
      this.sigs = [
        [this, this.connect('activated', () => this.pickCb?.())],
        [this.fit, this.fit.connect('notify::selected', () => {
          const m = MODES[this.fit.get_selected()];
          if (!this.syncing && m) this.modeCb?.(m);
        })],
        [this.clear, this.clear.connect('clicked', () => this.clearCb?.())],
      ];
    }

    /** Disconnect the handlers and drop the callbacks. */
    teardown(): void {
      this.disconnectAll();
      this.pickCb = null;
      this.modeCb = null;
      this.clearCb = null;
    }

    private disconnectAll(): void {
      for (const [obj, id] of this.sigs) obj.disconnect(id);
      this.sigs = [];
    }

    onPick(cb: () => void): void { this.pickCb = cb; }
    onMode(cb: (m: Mode) => void): void { this.modeCb = cb; }
    onClear(cb: () => void): void { this.clearCb = cb; }
  },
);
export type DefaultRow = InstanceType<typeof DefaultRow>;
