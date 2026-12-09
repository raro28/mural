import Gdk from 'gi://Gdk';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import { computeArrangement, type Arrangement, type MonitorGeom } from '../lib/layout.js';
import { freeTypeName } from './gtype.js';
import type { MonitorTile } from './monitorTile.js';

const MIN_W = 240; // narrowest arrangement
export const NAT_W = 560; // natural width; wider allocations center the arrangement at this width
const MAX_H = 280; // height cap so a tall (portrait) arrangement stays reasonable

// Height-for-width: the height follows the allocated width, and each tile is allocated
// its placed rect directly (no size requests), so the view follows its parent's width.
const ArrangementLayout = GObject.registerClass(
  { GTypeName: freeTypeName('MuralArrangementLayout') },
  class extends Gtk.LayoutManager {
    vfunc_get_request_mode(): Gtk.SizeRequestMode {
      return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH;
    }

    vfunc_measure(widget: Gtk.Widget, orientation: Gtk.Orientation, forSize: number): [number, number, number, number] {
      if (orientation === Gtk.Orientation.HORIZONTAL) return [MIN_W, NAT_W, -1, -1];
      const view = widget as ArrangementView;
      // forSize -1 (width unknown): the heights at the minimum and natural widths.
      const min = Math.ceil(view.arrangementFor(forSize > 0 ? forSize : MIN_W).contentH);
      const nat = Math.ceil(view.arrangementFor(forSize > 0 ? forSize : NAT_W).contentH);
      return [min, nat, -1, -1];
    }

    vfunc_allocate(widget: Gtk.Widget, width: number): void {
      const view = widget as ArrangementView;
      const a = view.arrangementFor(width);
      for (const placed of a.tiles) {
        const tile = view.tiles.get(placed.connector);
        if (tile?.get_parent() !== widget) continue;
        tile.setRenderScale(a.scale); // for faithful 'center' thumbnail rendering
        tile.measure(Gtk.Orientation.HORIZONTAL, -1); // GTK requires a measure before allocate
        tile.size_allocate(new Gdk.Rectangle({
          x: Math.round(placed.rect.x),
          y: Math.round(placed.rect.y),
          width: Math.max(1, Math.round(placed.rect.width)),
          height: Math.max(1, Math.round(placed.rect.height)),
        }), -1);
      }
    }
  },
);

export const ArrangementView = GObject.registerClass(
  { GTypeName: freeTypeName('MuralArrangementView') },
  class extends Gtk.Widget {
    /** Tiles by connector; set with setContent(). */
    tiles = new Map<string, MonitorTile>();
    private geoms: MonitorGeom[] = [];

    constructor() {
      super({ hexpand: true, layout_manager: new ArrangementLayout() });
    }

    /** The arrangement for an allocated width: fitted to at most NAT_W, centered in `width`. */
    arrangementFor(width: number): Arrangement {
      const areaW = Math.min(width, NAT_W);
      const a = computeArrangement(this.geoms, areaW, MAX_H);
      const dx = (width - areaW) / 2;
      if (dx <= 0) return a;
      return { ...a, tiles: a.tiles.map((t) => ({ ...t, rect: { ...t.rect, x: t.rect.x + dx } })) };
    }

    /** Show these monitors with these tiles; children not in `tiles` are unparented. */
    setContent(geoms: MonitorGeom[], tiles: Map<string, MonitorTile>): void {
      const wanted = new Set<Gtk.Widget>(tiles.values());
      let child = this.get_first_child();
      while (child) {
        const next = child.get_next_sibling();
        if (!wanted.has(child)) child.unparent();
        child = next;
      }
      for (const tile of tiles.values()) if (tile.get_parent() !== this) tile.set_parent(this);
      this.geoms = geoms;
      this.tiles = tiles;
      this.queue_resize();
    }
  },
);
export type ArrangementView = InstanceType<typeof ArrangementView>;
