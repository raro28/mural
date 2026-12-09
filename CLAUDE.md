# Claude Code Instructions — Mural

## What Mural is

A standalone **GTK4 / libadwaita** desktop app (GJS, TypeScript) that edits per-monitor
wallpaper assignments by writing `~/.config/per-monitor-wallpaper/config.json`. It shows a
to-scale arrangement of the connected monitors; you pick a wallpaper and a fit-mode per
monitor, for the light and the dark style. App-id `dev.muy.Mural`. Its editor widgets also ship
as a kit (`src/kit/index.ts`) for embedding in another GJS GTK4 program.

Mural is **not** a GNOME Shell extension and never runs inside gnome-shell. It is an ordinary
GTK client: GDK for monitor geometry, Glycin/Gdk for thumbnails, plain file I/O for the config.
It is coupled to nothing but the config **schema** (v2: `light`/`dark` blocks; see `SEED.md`).

**Read `SEED.md` first** — it is the authoritative record of what Mural is, why it exists, the
full config contract, the decisions locked, and the open design questions.

Target host: **Fedora 45, GNOME 51.1, GTK 4.24, libadwaita 1.10, gjs 1.90** (re-derive:
`rpm -E %fedora`, `rpm -q gnome-shell gtk4 libadwaita gjs`).

## Chat format

These rules bind your replies and any document you write or edit, equally.

- Only hard verified facts. Analytically verify any claim before stating it.
- No assumptions, no hypotheticals. If one is unavoidable, mark it visibly as such.
- Verify against the code and a real run on this host — not prior knowledge or stale docs.
- No silent scope: report what you ran, what passed, and what you skipped.
- Not chatty. State facts directly — no narrative framing, preamble, or filler.
- Avoid antithesis prose ("not X, but Y"; "it isn't this, it's that"). State the fact once.

## Verify, don't assert — applied to this repo

"Verified" means reproduced on this host, not "the build passed".

- GUI behavior requires a **real GTK / Wayland session**. A green type-check / lint / build
  proves the bundle compiles, nothing more. Verify the app by running it and observing: on
  this host, or (without opening windows on the operator's desktop) as a Wayland client of a
  nested `gnome-shell --headless --virtual-monitor WxH` on a private `dbus-run-session` with a
  throwaway `HOME` and `XDG_RUNTIME_DIR`, taking screenshots over
  `org.gnome.Shell.Screenshot`. Screenshot and `Eval` need unsafe mode in the nested shell
  (a test-only extension that sets `global.context.unsafe_mode = true`).
- Pure logic (`src/lib/*`: config, configFile, edit, mode, layout, origin) is **node-testable**.
  Keep it pure and test it.

## Architecture

- `src/lib/` — pure, no `gi://`: `config` + `mode` (verbatim copies from
  per-monitor-wallpaper; see SEED), `origin` (resolved entry + which fallback step supplied
  it, badge text), `layout` (to-scale arrangement), `configFile` (missing vs unusable
  `config.json`; the text to write, or a refusal), `edit` (Mural-only block edits:
  `setDefault`, `clearDefault`, `removeMonitorEntry`; see SEED).
- `src/ui/` — GTK units: `configStore` (tolerant RMW of `config.json`, refused while the
  file is unusable, + directory watch),
  `monitorModel` (`Gdk.Display.get_monitors()`), `thumbnailCache` (Glycin decode, Gdk
  fallback), `monitorTile` (tile; its fit-mode menu holds "Use Default"), `defaultRow`
  (`DefaultRow`, the Default Wallpaper `Adw.ActionRow`), `arrangement`, `wallpaperEditor`
  (Light/Dark toggle + arrangement + Default Wallpaper row + pick/write), `modeToggle`
  (`newModeToggle`), `colorScheme` (system mode), `gtype` (`freeTypeName`).
- `src/kit/index.ts` — the kit's public surface (below).
- `src/mural.ts` — app entry: `Adw.Application` window around one `WallpaperEditor`
  (`show_mode_toggle: false`); `newModeToggle(editor)` is the header title widget.

```sh
npm ci
npm run check    # tsc --noEmit; tsc -p tsconfig.consumer.json (test/consumer.ts: the kit
                 # imported by package name, with user-theme-sync's compiler settings)
npm run lint     # eslint src
npm test         # esbuild src/lib/*.test.ts -> node --test
npm run build    # esbuild src/mural.ts -> dist/mural.js (ESM, gi://* external)
```

CI: `.github/workflows/ci.yml` runs those four on pull requests and pushes to `main`;
`release.yml` runs them on `v*` tags, then `scripts/package.sh` builds the release tarball
(`mural.js`, `bin/mural` launcher, desktop file, icon, metainfo, man page).

## Kit (library use)

Consumers add `"mural": "github:raro28/mural#<ref>"` and bundle with esbuild (`gi://*`
external). `package.json` `exports`: `.` → `src/kit/index.ts`; `./config`, `./mode` → the pure
libs (no `gi://`, safe inside gnome-shell). No `prepare` script, so the git install needs no
devDeps. Requires the Glycin typelibs (`gi://Gly`, `gi://GlyGtk4`) at runtime.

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
- A tile's fit-mode menu has "Use Default" (action `tile.use-default`, `hidden-when`
  `action-disabled`; enabled only on a tile with its own entry for the edited mode): it
  removes `<mode>.monitors[connector]`.
- `newModeToggle(editor?)` returns the same Light/Dark `Adw.ToggleGroup` (names `light` /
  `dark`), bound both ways to `editor.mode` when given.
- Signal `entry-written(colorMode, connector, file, fitMode)` after each write: `connector`
  `''` is the block's `default`; `file` and `fitMode` `''` mean the entry or default was
  removed. Not emitted when the write is refused (`config-error`). Connect with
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
  `@girs` devDeps match user-theme-sync's (`^5.6.0`); `npm run check` compiles
  `test/consumer.ts` against the package entries with that consumer's compiler settings.
  Custom signals go through `GObject.signal_connect` / `GObject.signal_emit_by_name`.

## Document hygiene

Docs (`SEED.md`, `CLAUDE.md`, README, design notes) hold **current truth or explicitly-marked
WIP only** — never "we said X, now Y" history. When something changes, rewrite in place.
`SEED.md` is the authoritative decisions record; keep it current with reality.

Specs and plans under `docs/superpowers/` **are committed** in this repo.

## Working conventions

- **Operator decides scope.** No "while I'm here" additions — any feature, dependency, or
  refactor beyond the task goes in only when asked. Suggest with rationale + cost; never assume.
- **No embedded scripts:** do not embed one language inside another via heredocs or inline
  strings. Extract logic to a named file and invoke it. Single-line invocations are fine.
- **Propagate fixes:** when fixing a defect, grep the tree for the same pattern. Local
  correctness is not global correctness.
- **Style:** terse and factual in code, comments, and commits. Match the surrounding file's
  brevity and idiom. Keep edits minimal.

## Environment

An **`rtk` hook** rewrites shell commands. When you need raw, unfiltered output (a valid
applyable diff, exact `ls`/`find` results), run it via `rtk proxy <cmd>`.

## Git

- Commit or push only when explicitly asked.
- Default branch `main`; feature work on `feat/*` branches. Conventional Commits with a scope.
- Post-merge cleanup only for branches you created or were asked to merge: prove the branch tip
  is an ancestor of `main`, then delete with `git branch -d` (safe), never `-D`.
