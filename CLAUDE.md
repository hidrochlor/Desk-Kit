# Desk Studio: project notes for Claude Code

Read this first. It replaces the chat history from the session that built this.

**Selection:** when Victor says "this", "here" or "the selected element", read `plugins/desk-studio/.selection.md` first. It names the element (class and which copy), its markup file and line, and its SCSS rule line, from his last click on the canvas or in the Structure panel.

## What this is
Desk Studio is Victor's personal, local-only WordPress plugin: a visual studio inside WP admin. He uses it to rebuild his site themadcopywriter.com. It is never deployed.

Parts:
- Live canvas: an iframe of the site (`?desk-preview=1`, admin bar hidden), with drag grips. The canvas bar sits at the very bottom, under the code panes: width icons (left), insert buttons section/div/heading/paragraph/image/link (centre), reload, save all, deploy (cloud icon, placeholder, disabled) (right). No page name.
- Three bottom code panes: HTML, Styles (SCSS), Script.
- A Claude Code terminal on the right (xterm.js to a local Node helper that runs the real `claude` CLI; no API key).
- Left rail: Structure and Components (side panels); Templates and Artefacts (full-screen views). Bottom: toggle editors, toggle Claude, Settings (design tokens modal), exit.

## Repos and deploy
- This repo (`hidrochlor/Desk-Studio`) = the plugin `wp-content/plugins/desk-studio`. Not deployed.
- Site repo (`hidrochlor/TheMadCopywriter`, main) is rooted at `wp-content`. It tracks only `themes/desk-theme/` and `plugins/desk-runtime/`. Hostinger auto-deploys it to `public_html/staging/wp-content`.
- NEVER point deploys at the live site or push to live without Victor saying so.
- Local site: Local by Flywheel, themadcopywriter.local, PHP 8.2, WP 7.1.x, Windows 11.
- Never commit `helper/node_modules/` or `helper/.token`.
- The two repos are nested on disk: this folder has its own `.git` inside the site repo's folder, and the site repo's `.gitignore` excludes it. Run git for Studio inside `plugins/desk-studio`, for the site inside `wp-content`. Check which repo you are in before committing.
- Workflow: all work is done with Claude Code in VS Code, editing these files directly (Claude Desktop and zips are no longer used). Victor commits and syncs from VS Code's Source Control.
- Line endings are LF (`.gitattributes`); `.cmd` files stay CRLF.
- Full design and phase plan: `docs/build-plan.md`. How-to for Victor: `docs/guide.md` (keep it up to date when a feature changes).

## Rules
- Block theme: `parts/`, `templates/`, `theme.json`. Native Gutenberg blocks with BEM class names.
- A part named `x` = `parts/x.html` + `styles/components/_x.scss` + `assets/js/components/x.js`.
- SCSS is compiled by scssphp (vendored) into `assets/css/main.css` from `_tokens.scss` + all `styles/components/_*.scss`. Compiled CSS is committed because the live server cannot compile.
- Never overwrite the user's `_tokens.scss` (Design settings write it). Studio only replaces the block between its `desk-design:start/end` markers; a file without markers keeps its lines and gets the block appended.
- Settings > Design: one Name box per color/font. The code name (slug, `$color-x`) is shown beside it, derived from the Name for new rows and fixed once saved.
- Local only: the plugin refuses to run on non-local hosts (`Desk_Studio_Guard`).

## Code layout
PHP (`src/`), one class per file, autoloaded by `class-studio-loader.php` (`Desk_Studio_Foo_Bar` -> `class-studio-foo-bar.php`). `Desk_Studio_Services` builds things lazily. Main classes: Plugin, Page, Files, Components, Templates, Compiler, Design, Build_Api, Selection, Guard.
- REST namespace `desk-studio/v1`: tree, file (GET/PUT with mtime 409 conflict check), mtimes (POST paths -> mtimes), components (GET with `used`, POST create, POST components/rename, POST components/delete), templates, compile, design, state, helper, selection (POST: writes `.selection.md`, not tracked).
- `state` = md5 of editable file path:mtime. `main.css` is excluded.

JS (`assets/js/`), one class per file under `window.DeskStudio`, loaded in dependency order by `Desk_Studio_Page`: Api, Layout, BlockParser (+LineCounter), BlockSync, BlockMarkers, ScssLocator, ScssHints, StructureTree, FileTree, NewDialog, PartStore, TemplateList, EditorPane, EditorPanels, FileView, BlockInserter, ElementMarkup, BlockActions, PropsPanel, Canvas (+CanvasResizer), CanvasPicker, SidePanels, ViewScreens, Watcher, DesignPanel, Terminal, app.js (class `Studio` wires everything).

Helper (`helper/server.js`): Node, node-pty, ws, 127.0.0.1:7681, token + .local origin check. `/` = pty running claude in wp-content. `/watch` = pushes `{"t":"changed"}` on file changes (ignores `main.css`). Studio starts it itself: Settings > Claude (Start / Stop, "Start automatically when Studio opens" = WP option `desk_studio_helper_autostart`), or the terminal's Start button. `Desk_Studio_Helper` launches `helper/run-hidden.cmd <node.exe>` hidden via PowerShell `Start-Process` (independent of PHP), logs to `helper/helper.log`, waits until the port answers; Stop = `taskkill /T` on the pid in `.token` (or whoever listens on the port). Status = the port answers, not just `.token` existing. Starts are serialised (`flock` on `helper/.start-lock`) and never launch a second helper while the port answers; a listener that writes no `.token` within 5 s is treated as an orphan, killed, and replaced. Windows tools (where, netstat, taskkill, powershell) are called by full System32 path. The helper writes `.token` only once listening, rewrites it if it goes missing, removes it on exit only if it is its own, and stops itself 60 s after its last WebSocket client (terminal or /watch) closes (`DESK_IDLE_MS`). Local's PHP gives it almost no environment, so `server.js` rebuilds APPDATA, PATH (from the registry) etc. at start. `start-helper.cmd` still works by hand. Restart the helper (Stop, Start) after changing `server.js`.

## Behaviours to keep
- Typing never autosaves: Ctrl+S (from anywhere; the canvas forwards it) or the save icon saves every changed file. Structure actions (insert, move, rename, delete) DO save the file they change at once, so the canvas shows them (Victor asked for this). Style saves swap the stylesheet without reloading the canvas; other saves reload it.
- Each editor pane keeps one buffer per file it opened (CodeMirror Doc: text, undo history, unsaved state; `EditorPane.buffers`). Switching files never asks to discard. The save icon shows a dot while any buffer has unsaved changes (`EditorPane.onChanges`). Structure reads parts and the template from the HTML pane's buffer when there is one (`Studio.textOf`).
- Structure panel shows the open TEMPLATE as a tree (section > div > heading). It starts collapsed and does not change when other files open.
  - Rows read `<tag> Name`; the name comes from the BEM class (`hero__title` -> "Title", `site__main` -> "Main"), or the block name when there is no class.
  - Sections are the top level: the `<main>` wrapper is not shown (`SKIPPED_TAGS`). A part shows as its outer element (`<section> Hero`) with its contents nested under it. Parts' outer group uses `tagName: section`.
  - Only the selected row is purple; parts are not tinted.
  - Header and footer are hidden here; they open only from the Templates view.
  - Clicking a row highlights it, opens its file, puts the HTML pane on its line and the Styles pane on its rule (`ScssLocator`, BEM `&__x` nesting aware).
- Click-to-select (`CanvasPicker`) is always on, no toggle: hovering the canvas outlines the element of the deepest Structure row under the mouse; a click does exactly what clicking that row does, and writes the selection note. Matching is by PLACE, not class (works before Auto-BEM): a place = child indexes from `.wp-site-blocks` (style/script ignored); a row key is the same list, with one extra step for a template-part's wrapper element (`StructureTree.resolvePath` / `pathOf`). Structure row clicks outline the element on the canvas too. The canvas never follows links (a link click used to reload the canvas). In `<main>` every click is swallowed; in header and footer only links are stopped, so menu toggles work. Header and footer are not selectable (not in Structure).
- Templates and Artefacts are full-screen views (`ViewScreens`), not popups, and do not leave Studio. Each has its own editor (`FileView`, file tabs when there are several). They never touch the canvas, Structure or bottom panes. Close with X, Esc, the same rail icon, or Structure/Components.
  - Templates view = a canvas board (`TemplateList`, REST `templates/board`, `Desk_Studio_Template_Board`) left, code editor right. Plain cards (icon, label, file name), no live previews. Groups: Header and footer; Pages (index, page, 404 + any template of no post type); Blog (archive, single); one group per post type from `plugins/desk-runtime/schema/post-types/*.json` with a "has archive" / "no archive" pill (archive card only when it has one). Click a card = its code in the view's editor. "Edit with Studio" = close the view, canvas + Structure switch to that template (`Studio.editInStudio`, panes empty). A dashed card = template not created yet: click creates it with starter content by kind (`Desk_Studio_Templates::starter`: archive = query title + query loop, 404 = heading, else post title + content). No "+ New template" button any more. Cards have rename (pencil, `NewDialog` with `value`/`submit`) and delete (trash, confirm) icons on hover; REST `templates/delete|rename|page`. Home (`index`) cannot be renamed or deleted; archive/single and index/page/404 cannot be renamed (WordPress picks them by name). Deleting never touches pages/posts in WordPress.
  - Real pages = a FIXED set (`Desk_Studio_Templates::PAGES`: about, contact, privacy-policy, terms-and-conditions), added from the + on the Pages group: makes `page-{slug}.html` and, if missing, the local WP page (published, empty) so the canvas can show it. Anything else is a post type.
  - Nothing site-specific is baked in: no post types ship with the theme/Runtime (the old portfolio schema and templates were removed). Post types come only from the Content hub.
  - Content hub (planned, next): new rail icon "Content", full-screen view. Victor DESIGNS post types and fields there; he does not write posts (Gutenberg does that). Fields are used INSIDE Gutenberg via Block Bindings (bind a heading/paragraph/image/button to a field, edit the value in the block), NOT a meta box. Planned field types: text, long text, number, URL, email, image, select, toggle, date.
  - Artefacts view: file tree on the left, the clicked file's code on the right.
- The canvas and Structure show the home template at start, and another template after "Edit with Studio" in the Templates view. At start the bottom panes are EMPTY ("Click an element in Structure or on the canvas to edit it"; `openTemplate( t, false )`), because the template alone is only hidden part markers. Structure rows open parts/templates in the bottom panes.
- Components panel: placeholder for now. Plan: reusable pieces (e.g. a heading + intro + link, loops, variants) built once and reused in any section, each copy with its own text. To be designed together.
- Block markers (`<!-- wp:... -->`) are hidden in every HTML editor (`BlockMarkers`: collapsed, atomic CodeMirror marks; a marker alone on its line hides the line). Edits that would leave half a block (unbalanced markers) are refused with a status message. On save, `BlockSync` copies class/tag/heading-level changes from the HTML into the markers and removes leaf blocks whose HTML was deleted (`EditorPane.tidyBlocks`, undoable). Structure reads synced markers live.
- Naming workflow (Victor's): elements are inserted WITHOUT classes or styles. He builds the structure, names rows in Structure (stored as WordPress's `"metadata":{"name"}` in the hidden marker, never in the HTML), then clicks Auto-BEM on a section row: the section gets the block class (part slug, or its own name for an inline section) and every named element without a class gets `block__slug(name)` (flat BEM, copies share a class); empty nested rules are appended to the part's SCSS. Unnamed or already-classed elements are left alone, so re-running only adds new ones. Later elements get classes by hand (Class button). Row label = name, else class element, else type (Div, Section, Heading, Paragraph); the class shows dimmed beside it. New parts start as a bare `<section>` with no class and an EMPTY SCSS file. While the open part has no class at all, the Styles pane is locked (read-only overlay "Add a class to unlock CSS", `EditorPane.lock`, `Studio.updateStyleLock`); it unlocks once a class exists (Auto-BEM or #).
- Styles pane suggestions (`ScssHints`, CodeMirror show-hint bundled with WP): `&` -> the open part's BEM elements/modifiers, `.` at a selector start -> its classes, `$` -> SCSS vars from `styles/_tokens.scss`, `--` -> custom properties; otherwise WordPress's CSS property/value hints. WP opens the list on letters; ScssHints adds `& . $ -`; Ctrl+Space any time. Tokens reload after Design saves and disk changes.
- Insert buttons work from the selection (`BlockActions.insert`): section = a NEW PART (`POST components`: parts/x.html with a section + h2, `_x.scss`, `x.js`; name `section`, `section-2`... not clashing with parts or page classes) whose template-part goes in the template below the selected row's top-level section (or at the end of `<main>`); everything else goes INSIDE when the selection is a whole section (top row) or an empty div, otherwise RIGHT AFTER the selection. Heading level = same as a sibling heading, one below the nearest heading above, never h1. The link button adds a paragraph named "Link". Output follows WordPress's own serializer layout (blank line between siblings, first child right after the opening tag). Nothing selected: a status message, nothing inserted. The new block is selected and the HTML pane goes to it.
- Selected panel (`PropsPanel` under Structure, `#ds-props`; edits via `ElementMarkup` string edits + `BlockActions.updateElement`, saved at once): tag (group: div/section/article/aside/header/footer/nav; heading: h1-h6; markers follow on save via BlockSync), text (heading/paragraph/list-item inner HTML), link (text, href, new tab = target _blank + rel noreferrer noopener; for a paragraph that is only a link, and buttons), image (WP Media Library via `wp_enqueue_media`; sets src, alt, `wp-image-ID` class and marker `id` for srcset), aria-label. Fields apply on change/blur/Enter (Ctrl+Enter in Text). A part row edits its outer element.
- Selected Structure row has buttons: Name (F2 / double click), Class (not on part rows), Auto-BEM (top rows), Delete (Delete key in Structure or on the canvas).
- Deleting a part row: if no template/part uses it any more (`components` GET returns `used`), Studio asks to delete its three files (`POST components/delete`, refused while used, header/footer refused; rebuilds main.css). Naming a part row renames the part on the server (`POST components/rename`: files, BEM classes `x`/`x__*`/`x--*` in its HTML/SCSS/JS, `"slug"` in all templates and parts; header/footer refused); its open buffers are saved first and dropped after. Class on an element without one adds it to that element only; changing an existing class renames it (every copy, plus modifiers; for a block root also its `__elements`) in its file and in its part's SCSS (`.x` and nested `&__x`).
- Structure: rows drag and drop (top/bottom quarter = before/after, middle of a container = inside). Only within one file: a part's contents move inside that part; part rows and inline sections move in the template. Delete/Backspace on the focused tree deletes the selected element; arrows move/open/close. Clicking a row keeps keyboard focus in Structure. Each is one undo step in the HTML pane (Ctrl+Z, then save again to undo on disk).
- Panes the user closed stay closed. Insert buttons reveal the HTML pane.
- Left-rail tooltips are one word.
- Artefacts tree: all folders collapsed, generated files hidden.
- Never let the compile write `main.css` when the output is unchanged (it caused a refresh loop).
- Local's PHP on Windows has few workers and crashed (nginx 502) under request bursts. All Studio REST calls go through a queue in `Api` (max 2 at once), and disk checks use one `POST mtimes` request, reading only changed files. Keep new code from firing many requests at once.
- Settings modal has tabs Design and Site (`SiteSettings`, `Desk_Studio_Site_Settings`, REST `site-settings`). Site switches live in `plugins/desk-runtime/settings.json` (tracked, deploys), not the database. `svgUploads`: the Runtime plugin (`Desk_Settings`, `Desk_Svg`, `Desk_Svg_Sanitizer`) then lets administrators upload SVG and cleans every file with an allow-list (elements/attributes, no on*, href/url() only to #ids, DOCTYPE/ENTITY and .svgz refused). Keep the cleaning step.
- Panel widths are remembered in localStorage `deskStudioLayout`. A panel with no width resets all widths.

## Parked / ideas, not requested yet
- Block markup writer, still to do: a "Selected" panel to change class/tag/text without code; moves between a part and the page; Delete key on the canvas.
- Lean front-end output: WordPress still adds `wp-block-*` classes in the saved HTML. Stripping them on render (Runtime plugin filter) is an idea, not done: it deploys and could drop core styles.
- Header and footer are not selectable on the canvas (they are hidden from Structure).
- Header/footer builder settings; Google Fonts loading.
- Chat panel (stream-json) was tried and removed at Victor's request; old code is not in this repo.
- Repeat the live-site deploy later, with a backup first.
- Deploy button (plan phase 2) is not built; deploys are done from VS Code.
- Second site: move Studio to a shared folder and junction it into each site's plugins folder. First make WordPress pass the site's `wp-content` path to the helper; `WORKDIR` in `helper/server.js` walks up from its own folder, which breaks through a junction.

## How to work with Victor
- Direct and terse. Explain a situation in plain words before asking him to decide.
- OOP-style design, modular code.
- Avoid jargon; explain unfamiliar terms.
- Point out gaps proactively.
- End each step with a commit message in your notes (say "nothing to commit" if so). Commit to `main` only when he asks.
