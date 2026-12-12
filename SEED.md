# SEED.md — Mural

Authoritative record of what Mural is and what has been decided. **Read this first.**
Holds current truth only — when something changes, rewrite in place (see CLAUDE.md → Document
hygiene).

## What Mural is

A standalone **GTK4 / libadwaita** desktop app (GJS, TypeScript) that edits per-monitor
wallpaper assignments by writing `~/.config/per-monitor-wallpaper/config.json`. It shows a
to-scale arrangement of the connected monitors; you pick a wallpaper and a fit-mode per
monitor, separately for the light and the dark style, and it writes the config. App-id
`dev.muy.Mural`.

Mural is **not** a GNOME Shell extension and never runs inside gnome-shell. It is an ordinary
GTK client: **GDK** for monitor geometry, **Glycin/Gdk** for thumbnail decode, plain file I/O
for the config. It is coupled to nothing but the config **schema** (below).

Its editor widgets also ship as a **kit** (`src/kit/index.ts`) that another GJS GTK4 program
bundles from source (e.g. a GNOME Shell extension's prefs window).

## Why it exists — the decoupling

The `per-monitor-wallpaper@ekthor` GNOME Shell extension
([github.com/raro28/per-monitor-wallpaper](https://github.com/raro28/per-monitor-wallpaper)) is the **reader**: it
runs inside gnome-shell and paints each monitor its own wallpaper from the config. Painting per-monitor backgrounds
is irreducibly shell-side, so the reader must stay a shell extension.

The editing GUI only needs GDK + Glycin + file I/O — nothing shell-specific. Mural is that GUI
as an independent app: separate repo, separate version, separate package, depending only on
the config schema. The extension is reader-only (its bundled prefs were removed in its 2.2.0).

**End state:** two repos joined only by `config.json` — the extension (reader, shell-bound)
and Mural (writer, standalone).

## The contract — `config.json` (the only coupling)

```json
{ "light": { "default": "/day.jpg",   "monitors": { "DP-1": { "file": "/l.jpg", "mode": "zoom" } } },
  "dark":  { "default": "/night.jpg", "monitors": { "DP-1": { "file": "/l-dark.jpg" } } } }
```

- One block per color mode. The reader paints `dark` when `org.gnome.desktop.interface
  color-scheme` is `prefer-dark`, else `light`.
- Each block: `default` (path string or `{file, mode}`) and `monitors`, keyed by **mutter
  connector names** (`DP-1`, `HDMI-1`, `eDP-1`). GDK exposes the same connector names via
  `Gdk.Monitor.get_connector()`.
- `mode`: `zoom` (cover/crop, default), `fill` (stretch), `fit` (letterbox), `center`.
- Per monitor, active mode M, other mode O: `M.monitors[c]` → `M.default` →
  `O.monitors[c]` → `O.default` → unset.
- No version field: the shape is v2 when a `light` or `dark` key is present. The legacy flat
  shape (`{ "default", "monitors" }`) is still read and serves both modes. Once a `light` or
  `dark` key exists, top-level `default`/`monitors` are ignored.
- Writers write v2 only. `setMonitorEntry(cfg, mode, connector, file, fitMode)` returns
  `toV2(cfg)` with that one entry set; `toV2` copies a legacy config into both blocks.
  Mural's other edits are in its own `src/lib/edit.ts`, outside the shared copy: the reader
  writes nothing, so they are not part of the contract. `setDefault(cfg, mode, file,
  fitMode)` sets `<mode>.default` to `{file, mode}`, `clearDefault(cfg, mode)` deletes it,
  `removeMonitorEntry(cfg, mode, connector)` deletes `<mode>.monitors[connector]` (an
  emptied `monitors` stays `{}`). Each returns `toV2(cfg)` with that one change; the other
  block and unknown keys are kept.
- Parsing is tolerant: invalid JSON, a non-object block, `monitors` or entry reads as unset.
- Mural writes only when `config.json` is missing, is 0 bytes, or holds a JSON object. A 0-byte
  file is an empty config because a write replaces nothing. A file it cannot read, or that is
  not valid UTF-8 JSON holding an object, is left untouched; the editor reports it
  (`config-error`, a banner) and refuses edits until the file is fixed or removed. That
  includes a file with a UTF-8 BOM (the reader does not accept one) and a whitespace-only
  file.

`src/lib/config.ts` and `src/lib/mode.ts` (+ tests) are **byte-identical copies** of
[per-monitor-wallpaper](https://github.com/raro28/per-monitor-wallpaper)'s
[`src/lib/{config,mode}.ts`](https://github.com/raro28/per-monitor-wallpaper/tree/main/src/lib), currently from its
commit `715e3bf`. Change them there first, then re-copy.

Mural is one writer of this file among possibly several (and the user may edit it by hand), so
writes must be **tolerant read-modify-write** — never clobber keys Mural doesn't own.

## Decisions locked

- **Shape:** standalone Adwaita app, plus the embeddable kit. No second extension.
- **Scope:** to-scale arrangement; per-monitor wallpaper pick and fit-mode, per color mode;
  WYSIWYG thumbnail; tiles mark an inherited (fallback) entry; a tile with no image (`Not
  set`) has no fit-mode chip, since a mode needs a file to attach to. Mural edits
  `<mode>.monitors[connector]` and `<mode>.default`: a "Default Wallpaper" `Adw.ActionRow`
  below the arrangement (GNOME 51 idiom: a row, not a tab) sets, re-fits and clears the
  edited block's default; "Use Default" in a tile's fit-mode menu removes that tile's own
  entry so it inherits again. Folder browse, presets, shuffle deferred.
- **Light/Dark editing:** an `Adw.ToggleGroup` (Light/Dark) selects the edited block; it
  starts on the system `color-scheme`. A tile shows `resolveEntry` for the edited mode; when
  that is not the edited mode's own `monitors` entry, the thumbnail is dimmed and an OSD badge
  names the source (`Default`, `From Light`/`From Dark`, `Light default`/`Dark default`,
  `Not set`).
- **Config semantics:** immediate write per change (tolerant RMW) + live-watch to reload on
  external edits. No Save button.
- **Code reuse:** `lib/config` + `lib/mode` are verbatim copies from the extension (above); no
  shared package. `lib/layout`, `lib/origin` and `src/ui/*` are Mural's. **Trigger to
  revisit:** if the shared `config`/`mode` files grow in complexity, extract a shared package.
- **App shell:** `Adw.Application` + `Adw.ApplicationWindow` with a `HeaderBar` (Light/Dark
  toggle as title widget, "Open Display Settings" at the start); `WallpaperEditor` as content;
  non-resizable.
- **Kit:** consumed as an npm git dependency (`github:raro28/mural#<ref>`), bundled from the
  TS sources by the consumer's esbuild. Mural's own window uses the same `WallpaperEditor`.
  The kit must not assume an `Adw.Application` or a main window, and must tolerate being
  bundled more than once into one process (unique GTypeNames).
- **Release artifact:** a **prebuilt** esbuild bundle. CI produces a release tarball
  (`mural.js` + `dev.muy.Mural.desktop` + icon + metainfo + man page + `bin/mural` launcher,
  which runs `gjs -m /usr/share/mural/mural.js`).
  - Runtime needs: `gjs`, GTK 4, libadwaita, the Glycin typelibs (`Gly`, `GlyGtk4`) and
    image loaders.
  - Mural 2.0.0 writes only the v2 shape, which
    [per-monitor-wallpaper](https://github.com/raro28/per-monitor-wallpaper) reads from 3.0.0 on; older readers do
    not read it.
- **Name:** Mural. Repo + binary `mural`, display name "Mural".
- **App-id / desktop / metainfo:** `dev.muy.Mural` (namespace `dev.muy.*`, domain muy.dev).
- **Host / target:** Fedora 45, GNOME 51.2, GTK 4.24, libadwaita 1.10, gjs 1.90.
- **Distribution:** GitHub release tarball. Flatpak possible later, not committed.
- **Visibility:** public repo (github.com/raro28/mural).

## Future (desirable, deferred)

- **Edit-then-Save** model (dirty-state + explicit commit) as an alternative to immediate write.
- Wallpaper-folder browse, saved presets, shuffle/random.

## Status

2.1.0 released (light/dark config v2 + kit; Default Wallpaper row, "Use Default"). It needs
[per-monitor-wallpaper](https://github.com/raro28/per-monitor-wallpaper) >= 3.0.0 to paint the config it writes.
