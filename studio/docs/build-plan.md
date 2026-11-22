# Desk Studio — Build Plan

Victor · 18 Nov 2026, updated 19 Nov 2026 · Personal project, single user

## 1. What we are building

A visual website builder that runs inside WordPress on your own laptop. It writes normal WordPress blocks and plain BEM-style CSS, so the finished site does not depend on the builder. Claude Code sits inside it as a terminal. A Deploy button sends the finished design to your Hostinger site.

## 2. Key ideas in plain words

- **Block theme:** a WordPress theme made of block templates (plain HTML files with block markers). The design lives in files, not in the database.
- **BEM:** a naming style for CSS classes, e.g. `.card`, `.card__title`, `.card--dark`.
- **Git:** a version history for your project. Every deploy is a saved version you can go back to.
- **Local (by Flywheel):** runs WordPress on your laptop with one click, straight on Windows.
- **Terminal (xterm.js):** the same terminal component VS Code uses, so it will look familiar.

## 3. Two places, two jobs

**Your laptop (Local):** Studio plugin, Runtime plugin and the theme. This is the workshop. It has the editors, canvas, Claude terminal and Deploy button. The Studio pmaklugin never goes online.

**Hostinger (live site):** the theme, the Runtime plugin and the laptop's uploads. Uploads made on the server must stay untouched; Phase 0 tests this. It receives files, never sends anything back.

## 4. Where the files live

One private GitHub repository per website, matching the site's wp-content folder. Hostinger copies it to the live site. An allow-list in .gitignore tracks only the folders below.

- `themes/desk-theme/` — the block theme
  - `templates/` and `parts/` — page layouts, header, footer (block HTML)
  - `styles/` — SCSS source
  - `assets/css/` — compiled CSS (committed, because the server cannot compile SCSS)
  - `assets/js/` — scripts
  - `theme.json` — fonts, colors, spacing
- `plugins/desk-runtime/` — the Runtime plugin
  - `schema/` — post type and field definitions (JSON)
  - PHP code that registers them, allows cleaned SVG uploads and switches off the live Site Editor
- `uploads/` — the laptop's media (decided 21 Nov 2026: images in theme files point at uploads; Runtime's `Desk_Image_Addresses` gives them each server's address and builds their sizes from the files, since the server's database has no entry for them)
- **Never tracked:** `plugins/desk-studio/`, any other plugin, credentials, and the local `CLAUDE.md` (anything tracked deploys and would be public)

Studio has its own private repository, `hidrochlor/Desk-Studio`. On disk it sits inside the site folder at `plugins/desk-studio/` with its own `.git`. The site repository ignores it, so the two never mix. In VS Code, Source Control lists both. Commit each change in the repository it belongs to.

## 5. Local on your laptop

- Local (by Flywheel) runs WordPress straight on Windows with one click. No Docker, no WSL.
- Each site lives in a normal Windows folder: `Local Sites/<site>/app/public/wp-content`. That `wp-content` folder is the Git repository.
- Claude Code runs on Windows in Studio's embedded terminal, started inside `wp-content`. This works. A one-line `wp-content/CLAUDE.md` (not tracked) loads Studio's notes into it.
- Git is set up with the personal GitHub account `hidrochlor`. The student account is not used for this site.
- Local cannot test the Hostinger deploy. That test waits until the Hostinger plan is renewed.

## 6. Running another website with Local

- Each website is its own Local site, with its own database, its own `wp-content` repository and its own Hostinger Git connection.
- Studio has its own repository, shared by every site.
- **Now (one site):** Studio is an ordinary folder inside this site, `plugins/desk-studio/`. Nothing to do until a second site exists.
- **When the second site is added:** move Studio out to one shared folder, e.g. `C:\Users\Mclittle\Dev\desk-studio`, and link it into each site's plugins folder with a directory junction (a Windows folder shortcut that programs treat as the real folder; no admin rights needed):
  `mklink /J "<site>\app\public\wp-content\plugins\desk-studio" "C:\Users\Mclittle\Dev\desk-studio"`
  Update Studio once and every site gets it. VS Code then opens the shared folder for Studio work.
- **Code change needed first:** the helper finds the site folder by walking up from its own location (`helper/server.js`, `WORKDIR`). Through a junction that points at the shared folder, not the site. WordPress must pass the site's `wp-content` path to the helper instead. The PHP side already uses WordPress's `WP_CONTENT_DIR` and needs no change.
- Run one site at a time: there is one helper on port 7681.
- A new site: create it in Local, copy in the starter theme and Runtime plugin, add the Studio junction, run `git init`, push to a new private repository.
- Run one site at a time to keep this laptop fast.
- Git is for version history and deploying. It does not install Studio.

## 7. How Claude connects

- Studio opens an embedded terminal running the real `claude` command on your laptop.
- First time only: type `/login`, sign in in your browser. This is the same as VS Code's terminal.
- Studio writes a small "currently selected" note (e.g. selected class and file) so Claude knows what you are looking at.
- Optional: Hostinger's official Claude Code plugin, installed from inside that terminal, for logs, DNS and staging.

**Rules:** do not run the VS Code Claude extension at the same time (logins can clash). Do not build our own sign-in screen. Re-check Anthropic's current terms before relying on this, since they changed during 2026.

## 8. Deploy flow

1. Click Deploy in Studio.
2. Studio compiles SCSS to CSS.
3. Studio shows the list of changed files. You confirm.
4. Studio saves a version and pushes it to your private GitHub repository.
5. Hostinger watches the repository and copies the tracked folders to the live site.
6. Studio can open the live site so you can check it.

**Undo:** go back to the previous version and deploy again.

Built (Phase 2): the cloud icon opens the Deploy panel. **Files** tab: checks (saved, styles, GitHub, PHP syntax, sizes), the changed files, a message, Deploy to staging, then Studio watches staging until the new version shows; Promote to live (type `live`); go back (a new commit that undoes the newest deploy). What goes is set by switches in Settings > Deploy (theme, Runtime, pages, posts, Content hub items on; uploads off). Pages, posts and items travel as files in `desk-content/` and Runtime on the server reads them in after the deploy (see section 12).

**Safety:** GitHub login stays on your laptop, never in the project files. Take a Hostinger backup before the first deploy, and run the first deploys on a throwaway test site.

## 9. What is files and what is content

- **Files (change by deploy):** layouts, templates, colors, fonts, post type and field definitions, SVG rules, scripts.
- **Database (edit live, no deploy):** pages, posts and other entries, images, numbers.
- **Visitor dark mode:** done in the theme with CSS and a small script. Studio does not need to know.
- **Site Editor on the live site:** switched off by the theme. Otherwise live edits stored in the database quietly override deployed files.

## 10. Post types, pages and templates

A post type is a kind of content: Page, Post, or your own, such as Portfolio. The definition of the type (name, fields, web address) is a file and deploys. The entries inside it (each portfolio item, each page) are content in the database. You create those on the live site, so they do not travel.

- **Single template:** how one entry looks, e.g. `single-portfolio.html`.
- **Archive template:** the list of all entries, e.g. `archive-portfolio.html`. It appears at an address like `/portfolio/` once the post type is registered with an archive.
- **Query Loop block:** the block that builds that list and links each item to its own page.
- **Other templates:** `page.html` for pages, `home.html` for the blog list, `404.html`, and `page-about.html` for one special page.
- All of these are files. Studio lists them in the file tree, they carry BEM classes, and they deploy.

Decided (21 Nov 2026): entries made on the laptop go with the deploy as files in `desk-content/` (switches in Settings > Deploy); Runtime on the server reads them in. Blog posts, comments and form entries made on the server are never touched.

## 11. SVG uploads

WordPress blocks SVG uploads by default because an SVG can hide a script. The Runtime plugin allows SVG for administrators only and cleans every upload, removing scripts and external links, before saving it. Keep the cleaning step.

## 12. Content and uploads

- **Design files and the laptop's uploads deploy; content does not.** Posts and listings stay where they were made. Photos added on the live site stay there; photos added on your laptop are sent with each deploy (files only: they do not appear in the server's Media Library).
- **Design images** (logo, icons, hero background) are picked from Media like any image; they reach the server with the uploads folder. Runtime rewrites their address (`themadcopywriter.local` -> the server, `/staging/` included) and builds srcset from the size files.
- **Same file name on both sides:** a photo uploaded on the server with the same month folder and name as one from the laptop gets overwritten by the deploy (or, depending on how Hostinger pulls, the deploy stops on it). Check the deploy log after the first push with uploads.
- **Live edits never reach Studio.** Studio sends one way. To test with real data, copy the live database and uploads down to Local as a separate step, added later.
- **Risk: a deploy could delete uploads.** Some Git deploys only add and overwrite files. Others make the live folder match the repository exactly, which deletes anything not in it. Tested on the staging copy on 19 Nov 2026: the deploy added the theme and the Runtime plugin and left uploads and other plugins in place. Repeat this on the live site, with a fresh backup, before the real rebuild.

Protection, in order:

1. Test on a throwaway site with a dummy upload.
2. Back up the site and download the live uploads folder before the first real deploy.
3. If the test fails, aim Git at the theme folder only, and send the Runtime plugin another way: the SSH route with uploads excluded, or move its code into the theme.

## 13. Build order

| Phase | What | Done when | Status (21 Nov 2026) |
| --- | --- | --- | --- |
| 0 | Local WordPress, empty block theme and Runtime plugin, private GitHub repository, Hostinger Git connected to a throwaway test site | A one-line change on your laptop appears on the test site, and its uploads and other plugins are untouched | Done on staging; repeat on live (with a backup first) |
| 1 | Post types and fields, colors and fonts synced to `theme.json` | A new post type appears in the editor, with its single and archive templates | Done, and grown into the Content hub: make post types, design their fields, fill in items; fields reach blocks through Block Bindings. Nothing site-specific ships with the theme (the old `portfolio` schema was removed) |
| 2 | Deploy button in Studio (confirm list, push) | One click in Studio sends a change to staging; live only after a second confirm | Built: one Deploy (Git push to staging, arrival check, promote, go back) with switches for theme, Runtime, pages, posts, items, uploads. First files deploy reached the temp staging site; first deploy with content next |
| 3 | Local helper and embedded Claude terminal with selection note | You can ask Claude to edit a file from inside Studio | Done (Studio starts and stops the helper itself; selection note `.selection.md`) |
| 4 | Code editors, SCSS compile, class tree, live preview | The canvas follows the editors as you type; Ctrl+S writes the files | Done: live preview of unsaved work with no flash: SCSS swaps in place, HTML is patched in place, scripts reload behind the shown page |
| 5 | Canvas click-to-select and block markup writer | Clicking an element selects its class and code | Done: click-to-select by position, Structure insert/move/name/delete, Auto-BEM, Selected panel, SCSS suggestions |
| 6 | Header and footer builder | Header edited in Studio shows on the live site | Partly: header and footer parts, Menu tab (links written into the part, so menus deploy). Builder settings parked; mega menu cancelled |
| 7 | Templates view | Every template can be seen, made, renamed and edited from Studio | Done: board grouped by post type, real pages (about, contact, privacy, terms), launch into the canvas |
| 8 | Lean front-end output | The page carries your classes, not `wp-block-*` | Done, always on (Runtime): paragraphs, headings, groups, part wrappers and query loops carry only your classes; pages render pixel-identical |
| 9 | Components and loops | A piece built once is used many times with its own values, also once per post in a loop | Done: Components panel (make, edit, properties, insert copies), `<loop>` rows (post type, how many, order, empty text), values from post fields, Component block in Gutenberg. The cars archive is a loop of Car Card copies (pixel-identical to before) |

Phase 0 comes first to prove the riskiest link (laptop to Hostinger) before anything else is built.

## 14. To check before or during Phase 0

1. Answered on staging: the deploy folder can be set (public\_html/staging/wp-content), a deploy did not delete uploads or other plugins, and auto-deployment updates the site within seconds of a push. Still to repeat on the live site.
2. Is there a Staging option? If not, use a throwaway site (a free Hostinger subdomain) for the first deploys, never the real site.
3. Which Hostinger site is the real one? The screenshot showed a temporary address.
4. Block Bindings (linking fields to blocks) currently works only on a few blocks, as far as I know. Check the current WordPress documentation.
5. Anthropic's current rules on subscription use.

## 15. Not in version 1

- Using Studio on the live server
- Page content deployment (content stays on the live site)
- Other plugins on the live site (Studio and Runtime cover post types, fields and SVG)
- Multiple users or client access

## 16. Performance note

An i5-7200U will be tested by Local, a live preview, code editors and Claude together. Start with one editor pane open and add more only if it stays smooth.
