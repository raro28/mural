import Gio from 'gi://Gio';
import { modeFromColorScheme, type ColorMode } from '../lib/config.js';

const SCHEMA = 'org.gnome.desktop.interface';

/** The system's light/dark mode from `org.gnome.desktop.interface color-scheme` (the key
 *  the per-monitor-wallpaper reader follows); 'light' when the schema is absent. */
export function systemColorMode(): ColorMode {
  if (!Gio.SettingsSchemaSource.get_default()?.lookup(SCHEMA, true)) return 'light';
  return modeFromColorScheme(new Gio.Settings({ schema_id: SCHEMA }).get_string('color-scheme'));
}
