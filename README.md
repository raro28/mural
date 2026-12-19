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

## Install

From [COPR](https://copr.fedorainfracloud.org/coprs/raro28/wdm/) (Fedora 45 x86_64):

```sh
sudo dnf copr enable raro28/wdm
sudo dnf install mural
```

To build from source, see [Build](#build).

## Using it

- The **Light / Dark** toggle in the header bar selects which style you are editing. It starts
  on the current system style.
- Click a monitor to choose its image; once it shows one, the chip at its bottom-left sets the
  fit-mode (`Zoom`, `Fill`, `Fit`, `Center`). Every change is written immediately; edits made
  to the file by other programs show up live.
- The **Default Wallpaper** row below the monitors holds the edited style's default, used by
  monitors without their own picture. Click it to choose the image; once set, its fit-mode
  dropdown and its clear button (Remove Default Wallpaper) appear.
- **Use Default**, in the fit-mode menu of a monitor with its own picture, removes that
  picture for the edited style, so the monitor inherits again. While the edited style has no
  default wallpaper, the same item reads **Inherit**.
- A monitor without its own picture for the edited style shows the inherited one dimmed, with
  a badge naming its source: `Default`, `From Light`/`From Dark`, `Light default`/`Dark
  default`, or `Not set` (no picture and no fit-mode chip).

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
- Mural writes the `light`/`dark` shape only; the first change converts a flat file by copying
  it into both blocks. Keys Mural does not own are kept.
- A missing or 0-byte file is an empty config. A file Mural cannot read, or that is not UTF-8
  JSON holding an object (a UTF-8 BOM or whitespace only included), is left untouched: a
  banner names the problem and editing is off until the file is fixed or removed.

Fit-mode meanings, the active block, fallback order, the legacy flat shape and tolerant
parsing: [config contract](https://github.com/raro28/per-monitor-wallpaper/blob/main/docs/config-contract.md).

## Embedding (kit)

Another GJS GTK4 program (e.g. a GNOME Shell extension's prefs) can embed Mural's editor: add
`"mural": "github:raro28/mural#<ref>"` as a dependency and bundle with esbuild
(`--external:gi://*`). API and embedding rules: [docs/kit.md](docs/kit.md).

## Build

```sh
npm ci && npm run check && npm run lint && npm test && npm run build   # -> dist/mural.js
gjs -m dist/mural.js
```

## License

[GPL-3.0-or-later](LICENSE)
