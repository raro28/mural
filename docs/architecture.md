# Architecture

File-by-file layout of `src/`.

- `src/lib/` — pure, no `gi://`: `config` + `mode` + their tests (byte-identical copies of
  [per-monitor-wallpaper](https://github.com/raro28/per-monitor-wallpaper)'s `src/lib/` at
  its commit `715e3bf`), `origin` (resolved entry + which fallback step supplied it, badge
  text, the tile menu's removal item, the entry a tile's fit-mode change rewrites), `layout`
  (to-scale arrangement), `configFile` (missing vs unusable `config.json`; the text to write,
  or a refusal), `edit` (Mural-only block edits:
  `setDefault`, `clearDefault`, `removeMonitorEntry`, each returning `toV2(cfg)` with that one
  change, an emptied `monitors` kept as `{}`; and `hasDefault`, `hasMonitorEntry`, which the
  editor checks before a removal).
- `src/ui/` — GTK units: `configStore` (tolerant RMW of `config.json`, refused while the
  file is unusable, + directory watch),
  `monitorModel` (`Gdk.Display.get_monitors()`; `Gdk.Monitor.get_connector()` gives the mutter
  connector names), `thumbnailCache` (Glycin decode, Gdk
  fallback), `monitorTile` (tile; its fit-mode menu holds "Use Default" or
  "Inherit"), `defaultRow`
  (`DefaultRow`, the Default Wallpaper `Adw.ActionRow`), `arrangement`, `wallpaperEditor`
  (Light/Dark toggle + arrangement + Default Wallpaper row + pick/write), `modeToggle`
  (`newModeToggle`), `colorScheme` (system mode), `gtype` (`freeTypeName`).
- `src/kit/index.ts` — the kit's public surface ([kit.md](kit.md)).
- `src/mural.ts` — app entry: non-resizable `Adw.Application` window around one `WallpaperEditor`
  (`show_mode_toggle: false`); `newModeToggle(editor)` is the header title widget, "Open
  Display Settings" sits at the header's start.
