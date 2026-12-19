# Architecture

File-by-file layout of `src/`.

- `src/lib/` — pure, no `gi://`: `config` + `mode` (verbatim copies from
  [per-monitor-wallpaper](https://github.com/raro28/per-monitor-wallpaper); see SEED), `origin` (resolved entry +
  which fallback step supplied it, badge text), `layout` (to-scale arrangement), `configFile` (missing vs unusable
  `config.json`; the text to write, or a refusal), `edit` (Mural-only block edits:
  `setDefault`, `clearDefault`, `removeMonitorEntry`, and `hasDefault`, `hasMonitorEntry`, which the
  editor checks before a removal; see SEED).
- `src/ui/` — GTK units: `configStore` (tolerant RMW of `config.json`, refused while the
  file is unusable, + directory watch),
  `monitorModel` (`Gdk.Display.get_monitors()`), `thumbnailCache` (Glycin decode, Gdk
  fallback), `monitorTile` (tile; its fit-mode menu holds "Use Default"), `defaultRow`
  (`DefaultRow`, the Default Wallpaper `Adw.ActionRow`), `arrangement`, `wallpaperEditor`
  (Light/Dark toggle + arrangement + Default Wallpaper row + pick/write), `modeToggle`
  (`newModeToggle`), `colorScheme` (system mode), `gtype` (`freeTypeName`).
- `src/kit/index.ts` — the kit's public surface ([kit.md](kit.md)).
- `src/mural.ts` — app entry: `Adw.Application` window around one `WallpaperEditor`
  (`show_mode_toggle: false`); `newModeToggle(editor)` is the header title widget.
