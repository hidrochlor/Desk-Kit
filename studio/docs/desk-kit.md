# Desk Kit: one source of truth for every site

Agreed with Victor, 22 Nov 2026. Replaces the first draft (which used a `staging` branch and Hostinger webhooks).

## Shape
- `hidrochlor/desk-kit` (this repo, clone at `C:\dev\desk-kit`, never deployed): `studio/`, `runtime/`, `theme-starter/`.
- One private repo per site = that site's `wp-content` (theme copy, runtime copy, uploads, desk-content). Hostinger pulls it.
- Studio = a junction `wp-content\plugins\desk-studio` -> `C:\dev\desk-kit\studio` (one Studio for all sites; `mklink /J`, no admin rights). The site repo's allow-list `.gitignore` never tracks it.
- Runtime = a copy in each site, upgraded on purpose ("Update runtime from kit"), so one change cannot break every site at once. Edit it only in the kit.
- Theme = a copy of `theme-starter`; from then on it belongs to the site.

## Kept as built (not changed by this plan)
- Branches: `main` -> staging, `live` -> live (Promote). Deploy, Go back (a new commit, never force), deploy.json check: as in CLAUDE.md > Deploy.
- No webhooks: Hostinger's "Connected with GitHub" pulls by itself.
- Content goes as files (`desk-content/`), see CLAUDE.md > Content as files.

## Checked
- Step 0: the helper gets the site's wp-content from WordPress (`DESK_CWD`), not from its own folder.
- Step 1: a plugin through a junction gets the right `plugin_dir_url` and its files answer 200. `__FILE__` is the REAL path (`C:\dev\...`), so Studio must never walk up from its own folder to find the site (it does not; the helper fallback and `start-helper.cmd` handle it).

## Steps
| # | Work | Status |
|---|---|---|
| 0 | Helper takes the site folder from WordPress | done |
| 1 | Junction test | done |
| 2 | Kit layout: studio/, runtime/ (0.13.0, no site schema), theme-starter/ | done |
| 3 | Push the kit; swap themadcopywriter's `plugins/desk-studio` for the junction | done |
| 4 | `desk new` (Node, `npm link` once; run in Local's site shell): junction Studio, copy runtime + theme-starter, activate | done (bin/desk.js) |
| 5 | Studio "Set up this site": write the standard design (theme-starter has no design.json; save Design's defaults to theme.json, design.json, _tokens.scss) and compile main.css (the starter has none); git init, GitHub repo via token in `%USERPROFILE%\.desk`, push main. Also: helper on port 7681 is shared; Studio must check the running helper serves THIS site's folder and restart it if not | done |
| 6 | Runtime version shown + "Update runtime from kit" (one commit) | done (Settings > Site) |

## Still to test on Hostinger
- Same repo on two Hostinger websites (main and live).
- A file deleted locally is NOT deleted on the server (tested 22 Nov 2026 on a temp site: Hostinger copies, never deletes). Fixed by Runtime 0.14 Desk_Deploy_Cleanup with the file list in deploy.json; checked on the temp site the same day (both test files 404 after one deploy and one page view, theme and runtime intact).
- Never upload media in live wp-admin (an untracked file with the same name blocks a pull).
