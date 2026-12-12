# Mural

A standalone GTK4 / libadwaita editor for per-monitor wallpapers. Mural shows a to-scale
arrangement of your monitors; pick a wallpaper and a fit-mode per monitor, separately for the
light and the dark style, and it writes `~/.config/per-monitor-wallpaper/config.json` — the
config consumed by the [`per-monitor-wallpaper`](https://github.com/raro28/per-monitor-wallpaper)
GNOME Shell extension (3.0.0 or later; or any reader of that format).

Mural is an ordinary GTK app that only reads monitor geometry and writes the config file. It
is not a shell extension. App-id `dev.muy.Mural`.

![Mural, light style](docs/screenshots/main-light.png)
![Mural, dark style](docs/screenshots/main-dark.png)

## Requires / Works with

| | Role | Required |
|---|---|---|
| gjs, GTK 4, libadwaita | runs the app | yes |
| Glycin (`gi://Gly`, `gi://GlyGtk4`) | decodes the thumbnails; also needed by the embedded kit | yes |
| [`per-monitor-wallpaper`](https://github.com/raro28/per-monitor-wallpaper) >= 3.0.0 | paints the config Mural >= 2.0.0 writes (`light`/`dark` blocks); earlier versions read only the flat shape. Any other reader of the format works | optional |
| `gnome-control-center` | the "Open Display Settings" button, shown only when it is installed | optional |
| [`user-theme-sync`](https://github.com/raro28/user-theme-sync) | embeds Mural's editor (kit) in its preferences; needs no Mural app at runtime | optional |

## Using it

- The **Light / Dark** toggle in the header bar selects which style you are editing. It starts
  on the current system style.
- Click a monitor to choose its image; once it shows one, the chip at its bottom-left sets the
  fit-mode (`Zoom`, `Fill`, `Fit`, `Center`). Every change is written immediately; edits made
  to the file by other programs show up live. If the file exists but cannot be read or is not
  a valid JSON object, Mural says so in a banner and changes nothing until it is fixed or
  removed. A 0-byte file counts as an empty config; a file with a UTF-8 BOM is refused like
  any other invalid JSON.
- A dimmed monitor with a badge has no image of its own for the edited style and shows what the
  reader falls back to: `Default` (this style's default), `From Light` / `From Dark` (this
  monitor's image in the other style), `Light default` / `Dark default`, or `Not set`.
- The **Default Wallpaper** row below the monitors holds the edited style's default, used by
  monitors without their own picture. Click it to choose the image; once set, its fit-mode
  dropdown and its clear button (Remove Default Wallpaper) appear.
- **Use Default**, in the fit-mode menu of a monitor with its own picture, removes that
  picture for the edited style, so the monitor inherits again.

## Config

```json
{
  "light": {
    "default": "/path/to/day.jpg",
    "monitors": { "DP-1": { "file": "/path/to/left.jpg", "mode": "zoom" } }
  },
  "dark": {
    "default": "/path/to/night.jpg",
    "monitors": { "DP-1": { "file": "/path/to/left-dark.jpg" } }
  }
}
```

- Keys under `monitors` are mutter connector names (`DP-1`, `HDMI-1`, `eDP-1`).
- Each monitor takes the first that is set: the active style's `monitors` entry, its
  `default`, the other style's `monitors` entry, the other style's `default`.
- A flat config (`{ "default", "monitors" }`, as written by Mural 1.x) is read as both styles.
  Mural writes the `light`/`dark` shape only; the first change converts a flat file by copying
  it into both blocks. Readers older than per-monitor-wallpaper 3.0.0 do not read that shape.

## Embedding (kit)

Another GJS GTK4 program (e.g. a GNOME Shell extension's prefs) can embed Mural's editor:

```json
"dependencies": { "mural": "github:raro28/mural#<ref>" }
```

```ts
import GObject from 'gi://GObject';
import { WallpaperEditor } from 'mural';
const editor = new WallpaperEditor();          // Light/Dark toggle + arrangement + Default Wallpaper row
group.add(editor);                             // e.g. an Adw.PreferencesGroup
// After every write: connector '' = the style's default; file and fit '' = the entry was removed.
GObject.signal_connect(editor, 'entry-written', (_e, mode, connector, file, fit) => { /* ... */ });

// Host-driven mode: hide the built-in toggle and bind your own.
const hosted = new WallpaperEditor({ show_mode_toggle: false });
hosted.bind_property('mode', hostToggle, 'active-name',
  GObject.BindingFlags.BIDIRECTIONAL | GObject.BindingFlags.SYNC_CREATE);
```

Embed `WallpaperEditor`: it tears down its tiles and its Default Wallpaper row itself when it
is unrealized (window close).
`ArrangementView` and `MonitorTile` are also exported, but used directly they need teardown
before the window closes: `view.setContent([], new Map())` and `tile.teardown()` for each
tile. Without it the tiles stay parented to the view and outlive the window.

Bundle with esbuild (`--external:gi://*`). `mural/config` and `mural/mode` expose the pure
config logic without any `gi://` import. API and embedding rules: [docs/kit.md](docs/kit.md).

## Build

```sh
npm ci && npm run check && npm run lint && npm test && npm run build   # -> dist/mural.js
gjs -m dist/mural.js
```

See `SEED.md` for the decisions record.
