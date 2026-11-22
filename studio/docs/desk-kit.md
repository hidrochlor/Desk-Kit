# Desk Kit: one source of truth for every site

## Shape
- `hidrochlor/desk-kit` (clone at `C:\dev\desk-kit`, never deployed): `studio/`, `runtime/`, `theme-starter/`.
- One private repo per site = that site's `wp-content` (theme copy, runtime copy, uploads, desk-content). Hostinger pulls it ("Connected with GitHub", no webhooks; a push lands in about 20 s).
- Branches: `main` -> staging, `live` -> live (Promote). One repo can feed both websites.
- **Studio**: a junction `wp-content\plugins\desk-studio` -> `C:\dev\desk-kit\studio`, shared by all sites. Never tracked by the site repo.
- **Runtime**: a copy per site, upgraded on purpose (Settings > Site > "Update runtime from kit"), so one change cannot break every site. Edit it only in the kit.
- **Theme**: a copy of `theme-starter`; after that it belongs to the site.
- New site: `desk new` in Local's site shell, then Studio "Set up this site" (design files, main.css, git, GitHub repo, push).

## Rules that bite
- Through the junction, `__FILE__` is the real path (`C:\dev\...`). Studio must never walk up from its own folder to find the site; the site folder comes from WordPress (`DESK_CWD`).
- The helper on port 7681 is shared: Studio checks it serves THIS site's folder and restarts it if not.
- Hostinger copies, never deletes. Removed files are cleaned by Runtime `Desk_Deploy_Cleanup` using the file list in deploy.json.
- Studio's images live in `uploads/desk/` (laptop only); the site repo tracks only that folder, so a deploy never writes into WordPress's upload folders on a server. (A deploy that brought a new `uploads/2026/11` replaced that server folder whole, wiping server-made sizes.)
- Hostinger's CDN resizes and recompresses JPEGs, so served sizes look odd when checking. Not a bug.

## Checked
- Move to `uploads/desk/` on themadcopywriter, then a deploy: worked (22 Nov 2026).

## Not tested yet
- A new upload lands in `uploads/desk/...`; WebP sizes and rename still work.
- Upload an image on staging, then deploy: that upload and its sizes survive. Until this passes, keep uploading on the laptop only.
