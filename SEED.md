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
(github.com/raro28/per-monitor-wallpaper) is the **reader**: it runs inside gnome-shell and
paints each monitor its own wallpaper from the config. Painting per-monitor backgrounds is
irreducibly shell-side, so the reader must stay a shell extension.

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
- Parsing is tolerant: invalid JSON, a non-object block, `monitors` or entry reads as unset.
- Mural writes only when `config.json` is missing, has no content (0 bytes, or a UTF-8 BOM
  only), or holds a JSON object (a leading UTF-8 BOM is ignored; the next write drops it). An
  empty file is an empty config because a write replaces nothing; the reader paints nothing
  from it either way. A file it cannot read, or that is not valid UTF-8 JSON holding an
  object (whitespace-only included), is left untouched; the editor reports it (`config-error`,
  a banner) and refuses edits until the file is fixed or removed.

`src/lib/config.ts` and `src/lib/mode.ts` (+ tests) are **byte-identical copies** of
per-monitor-wallpaper's `src/lib/{config,mode}.ts`, currently from its commit `715e3bf`.
Change them there first, then re-copy.

Mural is one writer of this file among possibly several (and the user may edit it by hand), so
writes must be **tolerant read-modify-write** — never clobber keys Mural doesn't own.

## Decisions locked

- **Shape:** standalone Adwaita app, plus the embeddable kit. No second extension.
- **Scope:** to-scale arrangement; per-monitor wallpaper pick and fit-mode, per color mode;
  WYSIWYG thumbnail; tiles mark an inherited (fallback) entry; a tile with no image (`Not
  set`) has no fit-mode chip, since a mode needs a file to attach to. Mural edits
  `<mode>.monitors[connector]` only; editing a block's `default` and clearing an entry are
  not provided. Folder browse, presets, shuffle deferred.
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
- **Packaging:** ship a **prebuilt** esbuild bundle. The mural repo's CI produces a release
  tarball (`mural.js` + `dev.muy.Mural.desktop` + icon + metainfo + man page + `mural`
  launcher).
  - Install layout: `/usr/bin/mural` → `exec gjs -m /usr/share/mural/mural.js`; desktop, icon
    (`hicolor/scalable/apps/dev.muy.Mural.svg`), metainfo under standard dirs.
  - `Requires`: `gjs`, `gtk4`, `libadwaita`, glycin loaders, GI typelibs.
  - **Release order:** Mural 2.0.0 requires per-monitor-wallpaper >= 3.0.0 (it writes only
    the v2 shape, which older readers do not read). Release per-monitor-wallpaper 3.0.0
    first. WIP: the Mural spec's `Requires`/`Conflicts` on
    `gnome-shell-extension-per-monitor-wallpaper` are set in rpm-specs later.
- **RPM `.spec` location:** the spec lives in the **rpm-specs repo**
  (`~/Projects/rpm-specs/apps/mural/mural.spec`), built in COPR raro28/wdm (chroots
  fedora-44 and fedora-45). It consumes the release tarball as `Source0`, installs the files,
  and `%check`s with `desktop-file-validate` + `appstreamcli validate`. The spec stays thin;
  `rpmlint` 0/0 gate.
- **Name:** Mural. Repo + binary `mural`, display name "Mural".
- **App-id / desktop / metainfo:** `dev.muy.Mural` (namespace `dev.muy.*`, domain muy.dev).
- **Host / target:** Fedora 45, GNOME 51.1, GTK 4.24, libadwaita 1.10, gjs 1.90.
- **Distribution:** RPM (`.spec` per the operator's rpm-specs conventions). Flatpak possible
  later, not committed.
- **Visibility:** public repo (github.com/raro28/mural).

## Future (desirable, deferred)

- **Edit-then-Save** model (dirty-state + explicit commit) as an alternative to immediate write.
- Wallpaper-folder browse, saved presets, shuffle/random.
- Editing a block's `default`; clearing a monitor entry.

## Status

1.0.2 released (flat config). 2.0.0 (light/dark config v2 + kit) is WIP on `feat/light-dark`
until merged and tagged; it ships after per-monitor-wallpaper 3.0.0 (Packaging → Release
order).
