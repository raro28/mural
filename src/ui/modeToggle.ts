import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

/** A Light/Dark Adw.ToggleGroup (toggle names 'light' / 'dark'). With `editor`, its
 *  `active-name` is bound both ways to the editor's `mode`, starting from the editor. */
export function newModeToggle(editor?: GObject.Object): Adw.ToggleGroup {
  const toggle = new Adw.ToggleGroup({ halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER });
  toggle.add(new Adw.Toggle({
    name: 'light', label: 'Light', icon_name: 'weather-clear-symbolic',
    tooltip: 'Edit the wallpapers shown with the light style',
  }));
  toggle.add(new Adw.Toggle({
    name: 'dark', label: 'Dark', icon_name: 'weather-clear-night-symbolic',
    tooltip: 'Edit the wallpapers shown with the dark style',
  }));
  editor?.bind_property('mode', toggle, 'active-name',
    GObject.BindingFlags.BIDIRECTIONAL | GObject.BindingFlags.SYNC_CREATE);
  return toggle;
}
