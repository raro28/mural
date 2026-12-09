import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { newModeToggle } from './ui/modeToggle.js';
import { WallpaperEditor } from './ui/wallpaperEditor.js';

// GJS provides console globally; absent from lib ES2022, so declare what we use.
declare const console: { error(...args: unknown[]): void };

function buildWindow(app: Adw.Application): Adw.ApplicationWindow {
  const window = new Adw.ApplicationWindow({
    application: app,
    title: 'Mural',
    resizable: false,
    default_width: 600,
  });

  // margin_bottom: the gap the 600 px window leaves beside the arrangement (NAT_W 560).
  const editor = new WallpaperEditor({ show_mode_toggle: false, margin_bottom: 20 });

  const header = new Adw.HeaderBar();
  header.set_title_widget(newModeToggle(editor));
  // Open Display Settings (only if gnome-control-center is present).
  if (GLib.find_program_in_path('gnome-control-center')) {
    const btn = new Gtk.Button({ label: 'Open Display Settings' });
    btn.add_css_class('flat');
    btn.connect('clicked', () => {
      try {
        Gio.Subprocess.new(['gnome-control-center', 'display'], Gio.SubprocessFlags.NONE);
      } catch (e) {
        console.error(`Mural: launch display settings failed: ${e}`);
      }
    });
    header.pack_start(btn);
  }

  const toolbar = new Adw.ToolbarView();
  toolbar.add_top_bar(header);
  toolbar.set_content(editor);
  window.set_content(toolbar);
  return window;
}

const app = new Adw.Application({
  application_id: 'dev.muy.Mural',
  flags: Gio.ApplicationFlags.DEFAULT_FLAGS,
});

let window: Adw.ApplicationWindow | null = null;
app.connect('activate', () => {
  if (!window) window = buildWindow(app);
  window.present();
});

app.run([]);
