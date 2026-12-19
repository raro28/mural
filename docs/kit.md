# Kit (library use)

The embeddable widget kit (`src/kit/index.ts`): consumer setup, the `WallpaperEditor` API, teardown, and the embedding rules.

Consumers add `"mural": "github:raro28/mural#<ref>"` and bundle with esbuild (`gi://*`
external). `package.json` `exports`: `.` → `src/kit/index.ts`; `./config`, `./mode` → the pure
libs (no `gi://`, safe inside gnome-shell). No `prepare` script, so the git install needs no
devDeps. Requires the Glycin typelibs (`gi://Gly`, `gi://GlyGtk4`) at runtime.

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

Exports: everything from `lib/config`, `lib/configFile`, `lib/edit`, `lib/mode`,
`lib/origin`, `lib/layout`; `ConfigStore`, `MonitorModel`, `ThumbnailCache`, `MonitorTile`,
`ArrangementView`, `WallpaperEditor` (+ `WallpaperEditorParams`), `newModeToggle`,
`systemColorMode`, `freeTypeName`.

`WallpaperEditor` (a vertical `Gtk.Box`):
- `new WallpaperEditor({ mode?: 'light' | 'dark', show_mode_toggle?: boolean,
  ...Gtk.Box props })`; an `undefined` value counts as unset.
- Property `mode` (`'light' | 'dark'`, read/write, `notify::mode`, bindable): the edited
  block; default the system `color-scheme`. Other values are ignored. `notify` fires only
  when the value changes (`EXPLICIT_NOTIFY`, also on `show-mode-toggle` and `config-error`).
- Property `show-mode-toggle` (boolean, read/write, default `true`): shows the built-in
  Light/Dark toggle. Set `false` when the host drives `mode`, e.g.
  `editor.bind_property('mode', hostToggle, 'active-name', BIDIRECTIONAL | SYNC_CREATE)`.
- Property `config-error` (string or null, read-only, `notify::config-error`): set while
  `config.json` is not 0 bytes and cannot be read or parsed as a JSON object (a UTF-8 BOM
  makes it unparseable: the reader does not accept one). The editor then shows
  it in an `Adw.Banner`, makes the arrangement and the Default Wallpaper row insensitive,
  and writes nothing.
- Below the arrangement, in a `boxed-list` `Gtk.ListBox` clamped to the arrangement's width
  (`NAT_W`), the "Default Wallpaper" row (`DefaultRow`) for `<mode>.default`: thumbnail
  prefix (an empty backdrop when unset), fit-mode `Gtk.DropDown` and flat clear button
  (`edit-clear-symbolic`, "Remove Default Wallpaper") suffixes, both hidden when unset.
  Activating the row opens the tiles' file dialog and writes `{file, mode}` (the current
  default's fit-mode, else `zoom`); the dropdown rewrites the mode; clear removes the key.
- A tile's fit-mode menu has "Use Default" (action `tile.use-default`) and "Inherit"
  (action `tile.inherit`), both `hidden-when` `action-disabled`. On a tile with
  its own entry for the edited mode, `tile.use-default` is enabled when `<mode>.default`
  resolves, `tile.inherit` otherwise (`removalItem` in `lib/origin`); both are disabled on any
  other tile. Either removes `<mode>.monitors[connector]`.
- `newModeToggle(editor?)` returns the same Light/Dark `Adw.ToggleGroup` (names `light` /
  `dark`), bound both ways to `editor.mode` when given.
- Signal `entry-written(colorMode, connector, file, fitMode)` after each write: `connector`
  `''` is the block's `default`; `file` and `fitMode` `''` mean the entry or default was
  removed. Not emitted when the write is refused (`config-error`) or when the entry or
  default to remove is already gone from the file (nothing is written). Connect with
  `GObject.signal_connect(editor, 'entry-written', cb)`: @girs 5.x types `connect`/`emit`
  with the parent class's signals only.
- Starts its config/monitor/focus watchers, builds its tiles and connects the Default
  Wallpaper row's handlers (`DefaultRow.start()`) on realize; on unrealize stops the
  watchers, tears the tiles down (`MonitorTile.teardown()`: drops callbacks, click gesture,
  action group) and the row (`DefaultRow.teardown()`: disconnects its handlers, drops
  callbacks). The file dialog's parent is the widget's root window, if any.

Embed `WallpaperEditor`; it does its own teardown. `ArrangementView` and `MonitorTile` are
exported too, but used directly they need teardown before the window closes:
`view.setContent([], new Map())`, then `tile.teardown()` for each tile. Otherwise the tiles
stay parented to the finalized view and outlive the window; GTK warns "Finalizing
MuralArrangementView ... still has children left".

Embedding rules (keep them when changing `src/ui/`):
- **GTypeNames** go through `freeTypeName('MuralX')` (the name if free, else `MuralX_N`):
  registering a taken name throws, and several bundles may share a process (e.g.
  `org.gnome.Shell.Extensions`).
- **Class fields:** esbuild ignores `tsconfig.json` under `node_modules`, so consumers bundle
  these classes with their own field semantics (`[[Define]]` for ES2022 by default). Never
  declare a field that a GObject property or construct-time setter writes; use `declare`
  (see `_mode`, `_showModeToggle`). Mural's own tsconfig sets `useDefineForClassFields: false`.
- **No JS vfunc during finalization:** GJS blocks JS vfuncs/signals during GC; `unroot`
  runs there when a closed window is collected. Hook lifecycle on `realize`/`unrealize`.
- **No reference cycles through native signals:** a JS closure connected on a child that
  captures its owner keeps both alive after the window closes (GC cannot see through the
  native side). Disconnect or drop such closures on `unrealize`.
- No `Adw.Application`, main window, or global CSS provider assumed.
- **Consumer types:** consumers type-check these sources with their own `@girs`. Mural's
  `@girs` devDeps match [user-theme-sync](https://github.com/raro28/user-theme-sync)'s (`^5.6.0`); `npm run check`
  compiles `test/consumer.ts` against the package entries with that consumer's compiler settings.
  Custom signals go through `GObject.signal_connect` / `GObject.signal_emit_by_name`.
