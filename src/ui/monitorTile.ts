import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import Gsk from 'gi://Gsk';
import Graphene from 'gi://Graphene';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { normalizeMode, type Mode } from '../lib/mode.js';
import type { Inheritance, RemovalItem } from '../lib/origin.js';
import { freeTypeName } from './gtype.js';
import type { ThumbnailCache } from './thumbnailCache.js';

export const MODES: Mode[] = ['zoom', 'fill', 'fit', 'center'];
export const LABELS: Record<Mode, string> = { zoom: 'Zoom', fill: 'Fill', fit: 'Fit', center: 'Center' };

// Childless leaf painter: draws the (optional) texture with a rounded clip via
// Gtk.Snapshot. No children -> no manual size-allocate needed.
export const ThumbnailArea = GObject.registerClass(
  { GTypeName: freeTypeName('MuralThumbnailArea') },
  class extends Gtk.Widget {
    texture: Gdk.Texture | null = null;
    mode: Mode = 'zoom';
    renderScale = 1; // monitor-px -> tile-px (from the arrangement); used by 'center'

    setContent(t: Gdk.Texture | null, mode: Mode): void {
      this.texture = t;
      this.mode = mode;
      this.queue_draw();
    }

    setRenderScale(scale: number): void {
      if (scale > 0 && scale !== this.renderScale) {
        this.renderScale = scale;
        this.queue_draw();
      }
    }

    vfunc_snapshot(snapshot: Gtk.Snapshot): void {
      const w = this.get_width();
      const h = this.get_height();
      if (w <= 0 || h <= 0) return;
      const rect = new Graphene.Rect().init(0, 0, w, h);
      const rounded = new Gsk.RoundedRect();
      rounded.init_from_rect(rect, 8);
      snapshot.push_rounded_clip(rounded);
      // Backdrop shows through the letterbox bars for fit/center.
      const bg = new Gdk.RGBA();
      bg.parse('rgba(127,127,127,0.25)');
      snapshot.append_color(bg, rect);
      if (this.texture) {
        snapshot.append_scaled_texture(this.texture, Gsk.ScalingFilter.TRILINEAR, this.destRect(w, h));
      }
      snapshot.pop();
    }

    // Texture destination reproducing the fit-mode. Overflow (zoom/center) is
    // cropped by the rounded clip; gaps (fit/center) reveal the backdrop.
    private destRect(w: number, h: number): Graphene.Rect {
      const tw = this.texture!.get_width();
      const th = this.texture!.get_height();
      let dw: number;
      let dh: number;
      if (this.mode === 'fill') {
        dw = w; // stretch to fill
        dh = h;
      } else if (this.mode === 'center') {
        dw = tw * this.renderScale; // native size at the tile's scale
        dh = th * this.renderScale;
      } else {
        const scale =
          this.mode === 'fit'
            ? Math.min(w / tw, h / th) // contain (letterbox)
            : Math.max(w / tw, h / th); // zoom: cover (crop)
        dw = tw * scale;
        dh = th * scale;
      }
      return new Graphene.Rect().init((w - dw) / 2, (h - dh) / 2, dw, dh);
    }
  },
);

// Composite tile: thumbnail + fit-mode chip (its menu also holds "Use Default" or
// "Inherit") + inheritance badge. Gtk.Overlay positions the overlays via halign/valign, so
// no manual child allocation.
export const MonitorTile = GObject.registerClass(
  { GTypeName: freeTypeName('MuralMonitorTile') },
  class extends Gtk.Overlay {
    connector: string;
    private cache: ThumbnailCache;
    private area: InstanceType<typeof ThumbnailArea>;
    private chip: Gtk.MenuButton;
    private badge: Gtk.Label;
    private badgeBox: Gtk.Box;
    private click: Gtk.GestureClick;
    private useDefault: Gio.SimpleAction;
    private inherit: Gio.SimpleAction;
    private pickCb: ((c: string) => void) | null = null;
    private modeCb: ((c: string, m: Mode) => void) | null = null;
    private useDefaultCb: ((c: string) => void) | null = null;

    constructor(connector: string, label: string, cache: ThumbnailCache) {
      // GROUP: GTK exports no label or description for the default GENERIC role.
      super({ accessible_role: Gtk.AccessibleRole.GROUP });
      this.connector = connector;
      this.cache = cache;
      this.set_focusable(true);
      this.update_property([Gtk.AccessibleProperty.LABEL], [label]);

      this.area = new ThumbnailArea();
      this.area.set_hexpand(true);
      this.area.set_vexpand(true);
      this.set_child(this.area);

      // Body click -> pick image.
      this.click = new Gtk.GestureClick();
      this.click.connect('released', () => this.pickCb?.(this.connector));
      this.area.add_controller(this.click);

      // Fit-mode chip (bottom-left overlay).
      const modes = new Gio.Menu();
      for (const m of MODES) modes.append(LABELS[m], `tile.mode::${m}`);
      // Shown only while the action is enabled: on a tile with its own entry, labelled by
      // whether the edited block has a default to fall back to.
      const useDefault = Gio.MenuItem.new('Use Default', 'tile.use-default');
      useDefault.set_attribute_value('hidden-when', GLib.Variant.new_string('action-disabled'));
      const inherit = Gio.MenuItem.new('Inherit', 'tile.inherit');
      inherit.set_attribute_value('hidden-when', GLib.Variant.new_string('action-disabled'));
      const entry = new Gio.Menu();
      entry.append_item(useDefault);
      entry.append_item(inherit);
      const menu = new Gio.Menu();
      menu.append_section(null, modes);
      menu.append_section(null, entry);
      this.chip = new Gtk.MenuButton({
        label: LABELS.zoom,
        halign: Gtk.Align.START,
        valign: Gtk.Align.END,
      });
      this.chip.add_css_class('osd');
      this.chip.update_property([Gtk.AccessibleProperty.DESCRIPTION], ['Fit Mode']);
      this.chip.set_menu_model(menu);
      this.add_overlay(this.chip);

      // Inheritance badge (top-right overlay); hidden for an explicit entry.
      this.badge = new Gtk.Label({ css_classes: ['caption-heading'] });
      this.badgeBox = new Gtk.Box({
        css_classes: ['osd', 'toolbar'],
        halign: Gtk.Align.END,
        valign: Gtk.Align.START,
        margin_top: 6,
        margin_end: 6,
        visible: false,
      });
      this.badgeBox.append(this.badge);
      this.add_overlay(this.badgeBox);

      const group = new Gio.SimpleActionGroup();
      const action = new Gio.SimpleAction({ name: 'mode', parameter_type: GLib.VariantType.new('s') });
      action.connect('activate', (_a, param) => {
        if (param) this.modeCb?.(this.connector, normalizeMode(param.get_string()[0]));
      });
      group.add_action(action);
      this.useDefault = new Gio.SimpleAction({ name: 'use-default', enabled: false });
      this.useDefault.connect('activate', () => this.useDefaultCb?.(this.connector));
      group.add_action(this.useDefault);
      this.inherit = new Gio.SimpleAction({ name: 'inherit', enabled: false });
      this.inherit.connect('activate', () => this.useDefaultCb?.(this.connector));
      group.add_action(this.inherit);
      this.insert_action_group('tile', group);

    }

    /** Show an entry; `inherited` marks a fallback (dimmed thumbnail + badge), null = explicit.
     *  `removal`: the menu's removal item (`removalItem`); omitted, an explicit entry offers
     *  "Use Default". */
    setEntry(file: string | null, mode: Mode, inherited: Inheritance | null = null, removal?: RemovalItem | null): void {
      this.area.setContent(file ? this.cache.texture(file) : null, mode);
      this.area.set_opacity(inherited ? 0.55 : 1);
      this.chip.set_label(LABELS[mode]);
      // A fit-mode needs an image: with none resolved there is nothing to fit or to write.
      this.chip.set_visible(file !== null);
      // Removing the entry needs one: an inherited entry belongs to another block.
      const item = removal === undefined ? (file !== null && inherited === null ? 'use-default' : null) : removal;
      this.useDefault.set_enabled(item === 'use-default');
      this.inherit.set_enabled(item === 'inherit');
      this.badgeBox.set_visible(inherited !== null);
      this.badge.set_label(inherited?.badge ?? '');
      this.set_tooltip_text(inherited?.tooltip ?? null);
      this.update_property([Gtk.AccessibleProperty.DESCRIPTION], [inherited?.tooltip ?? '']);
    }

    /** Monitor-px -> tile-px scale (from the arrangement); used to render 'center' faithfully. */
    setRenderScale(scale: number): void {
      this.area.setRenderScale(scale);
    }

    /** Drop the callbacks, the click gesture and the action group: their JS closures capture
     *  this tile or its owner, and GC cannot collect a cycle through a native signal. */
    teardown(): void {
      this.pickCb = null;
      this.modeCb = null;
      this.useDefaultCb = null;
      this.area.remove_controller(this.click);
      this.insert_action_group('tile', null);
    }

    onPick(cb: (c: string) => void): void { this.pickCb = cb; }
    onMode(cb: (c: string, m: Mode) => void): void { this.modeCb = cb; }
    /** "Use Default" / "Inherit": remove this monitor's own entry for the edited mode. */
    onUseDefault(cb: (c: string) => void): void { this.useDefaultCb = cb; }
  },
);
export type MonitorTile = InstanceType<typeof MonitorTile>;
