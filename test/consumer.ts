// Kit consumer fixture: type-checked by `tsc -p tsconfig.consumer.json` (npm run check) with
// a consumer's compiler settings, importing the package entries the way a dependent does.
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {
  WallpaperEditor, clearDefault, newModeToggle, removeMonitorEntry, setDefault, type ColorMode,
} from 'mural';
import { parseConfig, resolveEntry } from 'mural/config';
import { modeToStyle } from 'mural/mode';

const group = new Adw.PreferencesGroup();
const editor = new WallpaperEditor();
group.add(editor);
GObject.signal_connect(editor, 'entry-written',
  (_e: WallpaperEditor, mode: ColorMode, connector: string, file: string, fit: string) => {
    void [mode, connector, file, fit];
  });
editor.connect('notify::config-error', () => void editor.config_error);

const hostToggle = newModeToggle();
const hosted = new WallpaperEditor({ mode: 'dark', show_mode_toggle: false });
hosted.bind_property('mode', hostToggle, 'active-name',
  GObject.BindingFlags.BIDIRECTIONAL | GObject.BindingFlags.SYNC_CREATE);

const e = resolveEntry(parseConfig('{}'), 'light', 'DP-1');
if (e) void modeToStyle(e.mode);

const cfg = removeMonitorEntry(clearDefault(setDefault({}, 'dark', '/d.jpg', 'fit'), 'light'), 'dark', 'DP-1');
void cfg.dark?.default;
