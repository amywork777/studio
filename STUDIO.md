# text-to-cad Studio

T3 Code made into a hardware app: agents design parts with the text-to-cad plugin, and the CAD
view follows their work beside the thread. It lives in this repository, on `main`.
Studio's laws are at the top of [AGENTS.md](AGENTS.md).

Studio is three codebases, each kept where it can be told apart:

| Layer           | Where it lives                                                                                                                                                                                                                             | Whose                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| **T3 Code**     | This repository, merged from [pingdotgg/t3code](https://github.com/pingdotgg/t3code) (`upstream`)                                                                                                                                          | T3's. Studio changes only the files in `scripts/studio-t3-edits.txt` (law 10) |
| **Studio**      | Its own files and folders here: `apps/web/src/components/workbench`, `apps/server/src/studio`, `apps/desktop/src/studio`, `studio-job-skills/`, `studio-plugins/`, `studio-sample/`, `studio-licenses/`, `infra/usage`, `scripts/studio-*` | Studio's                                                                      |
| **text-to-cad** | The `text-to-cad/` submodule, pinned to `studio-base` on [amywork777/text-to-cad-upstream](https://github.com/amywork777/text-to-cad-upstream): Jake's releases with Studio's changes on top                                               | Jake's, with Studio's commits on `studio-base` (law 10)                       |

**Where a change goes.** Each is one review:

| The change                                  | Where                                                                                                        | Then                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| A Studio feature or screen                  | This repository, in Studio's own files                                                                       | Merged here                                                 |
| A change to the CAD tools only Studio wants | A PR into `studio-base` on the fork, in new files where it can be (law 10)                                   | The hourly pin moves Studio to it ([Releasing](#releasing)) |
| A change every text-to-cad user would want  | A PR to [earthtojake/text-to-cad](https://github.com/earthtojake/text-to-cad)                                | Comes in with his next release                              |
| One that needs T3 Code's own code to change | The smallest hook in T3's file that calls Studio's code, and the file added to `scripts/studio-t3-edits.txt` | Merged here                                                 |
| One every T3 Code user would want           | A PR to [pingdotgg/t3code](https://github.com/pingdotgg/t3code)                                              | Comes in with the next T3 merge                             |

T3 Code moves fast (well over a thousand commits a week), so merge `upstream` weekly; afterwards
`scripts/studio-t3-edits.sh --write` brings the list up to date, and its diff shows what changed.

The setup fetches it (`git submodule update --init text-to-cad`; not `--recurse-submodules`,
which trips on the vendored `.repos` tree's gitlinks). Set it up on a Mac with
`scripts/setup-studio.sh`, after Apple's command line tools and Node 24, and again after pulling.
It fetches the text-to-cad submodule at its pin, installs the packages (the repository's own vp, run through npx when
none is installed), fetches Electron, makes `text-to-cad/.venv` with uv (`uv sync --locked`,
Python 3.14, with the `fea` group) and adds what Studio's own skills' part scripts import
(`scripts/studio-python-requirements.txt`, which the app's Python gets too), runs `npm ci`, `npm run build:packages` and
`scripts/bundle/bundle.sh` in `text-to-cad/`, and checks for Claude Code; it changes no shell
settings. `scripts/run-studio.sh` starts it:
`TEXT_TO_CAD_DEV=1 vpr studio:desktop`, from this repository's `text-to-cad/` (`TEXT_TO_CAD_ROOT`
points at another checkout). The development plugin is built with `text-to-cad/.venv`'s Python,
since a Mac's own python3 can be too old for the CAD tools (Python 3.14). A change to the viewer needs its packages
built (`npm run build:packages` in `text-to-cad/`) before Studio starts.

**The Mac app.** `scripts/build-studio-app.sh [version]` builds
`release/Studio-<version>-arm64.dmg`, which needs nothing else on an Apple silicon Mac. Its first
screen installs Claude Code and signs in, so the person needs only their own Claude subscription.
Its last step checks the built app (`scripts/studio-app-check.py`): with the app's own Python and a
scratch home, it imports every package a skill's part script names in its header, rebuilds all five examples, compares each STEP with the one shipped and solves every
strength study, held to the answer the example ships with. Last, it fails if any of that wrote outside the CAD
tools' own folders in the scratch home, where a text-to-cad installed beside Studio keeps its data
(Jake's condition for Studio's own copy). Then `scripts/studio-app-open-check.mjs`
starts the app. Both run on a writable copy of the disk image's app, as a person's Applications
is, and the app's signature must still hold after them (`codesign --verify --deep --strict`): its
Python writes no `.pyc` into the app, whose seal a new file breaks (0.1.18). The build compiles
every module once (`unchecked-hash`, read without checking its source, which the seal holds), and
the app runs its Python with `PYTHONDONTWRITEBYTECODE=1` and `-B`. A build that fails is not offered for publishing. Building it needs Rust 1.95 or newer for the resource monitor (`RUSTUP_TOOLCHAIN=1.95` uses one
installed beside an older default) and about 7 GB free; the download is about 400 MB and the app 1.2
GB (from 0.1.4; 600 MB and 1.9 GB while the CAD tools went in twice). The disk image step reserves
its whole temporary image (about 2.3 GB) at once, so it fails with "No space left" while gigabytes
still show free. `build/studio-bundle` is read only to stage it: deleting it once the build logs
"Installing staged production dependencies" gives that step 1.5 GB. The build runs `vp run
build:desktop` in the checkout, which rewrites the `dist-electron` and server `dist` files a running
`vpr studio:desktop` watches, so that copy restarts once. Its scratch folders, the desktop build's
stage among them, are in `build/tmp`, not the system's temp folder, which macOS empties every night
at 3:35 of files no one has opened in three days: a build running then lost the bundle's empty files
and made an update zip short of the app's signature (2026-10-22). Publish a version as a release of
the public `amywork777/studio-download` (it holds only the downloads) with the asset
named `Studio-arm64.dmg`, as the script prints. The website, the guide page and that repository's
README link to `releases/latest/download/Studio-arm64.dmg`, so a new version changes no link.

**The website**, https://studio-for-mac.vercel.app, is one static page in `~/code/studio-site`, on
Amy's personal Vercel (`amy-zhous-projects-45e75853`); `vercel deploy --prod` there redeploys it.
Its screenshots are the sample project in a packaged app, driven over Chrome's debugging port
(`--remote-debugging-port`), since a plain browser can't draw Studio's 3D views.

- **What it carries** (`build/studio-bundle`):
  - the CAD tools with a Python of their own: uv's movable CPython 3.14, with the `cad` wheel
    (from text-to-cad 0.11.12 it holds the library, the server and cad-mcp) and its dependencies
    pinned to the checkout's `.venv`. They make STL and DXF, and draws part pictures,
    in that Python, so the Mac needs no Node or browser for them. It is no uv or pipx tool, and the
    app sets `CAD_UPDATE_CHECK=0` (`studioEngine.ts`), so text-to-cad never updates itself past
    Studio's pin;
  - the FEA solver, CalculiX, as `cad[calculix]`'s own `cad-ccx` package in that Python (about
    16 MB with its libraries), so a strength check needs nothing installed;
  - the `cad` wheel itself (`wheels/`, `CAD_UPDATE_FIND_LINKS`), with the wheels' install records
    removed, so an integration made on first use (KiCad's) installs Studio's text-to-cad again
    rather than the build machine's long-gone file;
  - their plugin, laid out by `scripts/studio-app-plugin.py` (`scripts/studio_cad_plugin.py`), with
    the app's Python left as `@@STUDIO_PYTHON@@`. Its skills' Setup sentence that installs cad
    (`uv tool install cad`) is rewritten to say the CAD tools are Studio's own, and the build stops
    on a skill that still says to install cad. On each start the app fills in its Python and writes
    Studio's own `cad` command (`cad`, `cad.cmd`) in `<home>/bin`, which runs that Python's
    `cad_server.cli`;
  - the plugin's page;
  - the examples, finished projects (`studio-sample/<id>/`), which the Library's Examples section
    shows and Make a copy to edit copies into a new project (`T3CODE_SAMPLES_DIR`);
  - the license notices kept as files (`licenses/`): T3 Code's, and on a Mac Electron's and
    Chromium's, which electron-builder takes out of a Mac app and leaves beside `Studio.exe` on
    Windows. The CAD tools' Python and its packages keep theirs where they are installed. Settings,
    About, View licenses shows the CAD tools' own (Python, text-to-cad, build123d, OCP, Open
    CASCADE, Netgen, CalculiX) from `third-party-licenses.config.json`, whose texts are in
    `studio-licenses/`: copies from those packages as installed, except OCP's license and Open
    CASCADE's exception, which their wheels leave out and which come from the projects' own
    repositories;
  - `studio.json`.
- **The build.** T3 Code's desktop build takes the bundle through `T3CODE_DESKTOP_STUDIO_BUNDLE`
  (`scripts/lib/studio-app.ts`). That gives it Studio's name, id, icon and copyright, and a plain
  DMG with no link schemes. The bundle goes in as a resource of its own and is kept out of
  `app.asar`, as T3 Code keeps its other staged resources: up to Mac 0.1.3 it was packed in both, so
  the app carried the CAD tools' Python twice. The name is also the `productName` in the app's
  package.json, which Electron starts the app under, so the app keeps its saved secrets in its own
  keychain item, "Studio Safe Storage". Under T3 Code's `t3code` it asked for T3 Code's item, and
  macOS wants the login password for that. Its package name, `text-to-cad-studio`, names the
  updater's download folder; under `t3code` the two apps' updaters shared one and emptied each
  other's downloads. By default it is signed ad hoc, without the hardened runtime, and has no update
  feed: macOS installs no update to an app signed ad hoc, so a new version is a new download.
- **Signed, it updates itself** (`STUDIO_SIGN=1`). The build signs with the Developer ID
  Application certificate in this Mac's keychain, under the hardened runtime with Studio's
  entitlements (`scripts/studio-app.entitlements.plist`: Electron compiles JavaScript as it goes,
  and the CAD tools' Python loads libraries signed by others), and Apple
  notarizes it. It skips T3 Code's passkey sign-in setup, which needs T3's own Apple profile. It
  carries a zip and Studio's update feed, the releases of `amywork777/studio-download`: T3 Code's
  updater checks 15 seconds after launch and every 4 hours. Studio downloads what those checks
  find straight away and installs it when the app quits (`checkThenDownload` and
  `setAutoInstallOnAppQuit` in `DesktopUpdates.ts`; T3 left both to a click), so nobody has to
  press anything. A Mac keeps Studio running with its window closed, and the usage counts showed
  Mac copies sitting on 0.1.10 for days while Windows ones updated, so closing a Mac's last
  window installs a downloaded update when no chat is working, and the app comes back with no
  window, as it was left (`installWithWindowsClosed`; the window reports its chats with
  `setChatsWorking`). The sidebar's update button then says "Restart to update", for installing it now;
  a check someone asks for still offers the download as a button. Releases up to 0.1.9 download only
  on a click, so reaching the first release with this takes the two clicks once. The button is at
  the foot of the sidebar while an update waits (`SidebarUpdatePill.tsx`). Under the hardened runtime without those
  entitlements, the bundled Python can't load its own library; with them it runs (checked
  2026-10-22, signed ad hoc with `--options runtime`).
  - **Once, on Amy's Mac:** join the Apple Developer Program; in Xcode, Settings, Accounts, Manage
    Certificates, add a Developer ID Application certificate; make an app-specific password at
    account.apple.com; then save it for notarization with
    `xcrun notarytool store-credentials studio-notary --apple-id <Apple ID> --team-id <Team ID>`
    (it asks for the password, which stays in the keychain).
  - **Each release:** `STUDIO_SIGN=1 APPLE_KEYCHAIN_PROFILE=studio-notary RUSTUP_TOOLCHAIN=1.95
    scripts/build-studio-app.sh <version>`, then the draft line it prints (Releasing): the DMG
    under its one name, and the zip, its blockmap and `latest-mac.yml` the updater reads. It needs
    about 10 GB free: the last release's files in `release/` and `build/studio-bundle` can go once
    it is published. 0.1.3 ran out on its last step (2026-10-22), which now moves the DMG and the
    zip out of the stage instead of copying them; its zip was made from the notarized DMG's app
    with `ditto -c -k --sequesterRsrc --keepParent`, as 0.1.2's was. 0.1.4 (2026-10-23) built
    whole from 8.6 GB free plus the 7.8 GB iOS simulator runtime Amy chose to delete.
  - The first signed version is still a download: a copy signed ad hoc has no feed to find it.
- **On each start**, the app's boot step (`apps/desktop/src/studio/studioAppBundle.ts`) points
  it at `Resources/studio`:
  - its own home, `~/.text-to-cad-studio`;
  - its own Electron profile, named by its id, `com.amywork777.studio`, apart from T3 Code's;
  - its name;
  - the plugin, copied into the home with this copy's paths filled in.
- **Gatekeeper.** Unsigned, the person chooses Open Anyway once (System Settings, Privacy and
  Security). The boot step then clears the download's quarantine from the bundled Python, so
  macOS doesn't stop each of its programs again.
- **FreeCAD for CNC CAM.** The cam skill plans with the person's FreeCAD 1.1+. A FreeCAD dragged
  into Applications from a browser's download is quarantined, and its first run waits on macOS's
  question about a downloaded app, which nobody answers while an agent works (0.1.19). So on a Mac,
  Studio's copy of the cam skill says to run `studio-install-freecad --check` before the first plan
  and, when Studio's FreeCAD is missing or a plan stalls on that question, to recommend
  `studio-install-freecad` (`scripts/studio_freecad.py`, which the boot step writes beside `cad`)
  and run it with the person's yes; never to recommend opening FreeCAD from Applications. It downloads FreeCAD's own
  release with Python (which marks nothing as quarantined), holds it to the release's SHA-256, the
  FreeCAD project's signing team and Gatekeeper, refuses a quarantined file rather than clearing it,
  and installs it in `<home>/tools/freecad`, linking `freecadcmd` into `<home>/bin`. cad looks on
  PATH before Applications, so the next plan uses it with no restart. Until then the boot step puts
  a stand-in `freecadcmd` there that exits at once saying FreeCAD is not installed for Studio, so a
  plan never falls through to a FreeCAD in Applications and waits on its question; the install
  replaces it. The install takes minutes, past an agent's command limit (Claude Code's is 120 s), so it runs
  detached, holding `install.lock` and writing how far it is in `install-status.json`, and each call
  (`studio-install-freecad`, then `--wait`) returns within 60 s saying how far it is, so the agent
  calls again until it is installed and plans in the same turn, whichever provider it is. Windows keeps the skill's own
  steps (FreeCAD's installer), and the command says so there.

**The Windows app.** The same script, run in Git Bash on Windows, builds the installer
`release/Studio-<version>-x64.exe`. `.github/workflows/studio-windows.yml` runs it on GitHub's
windows-latest (Run workflow with a version, or a push to an `amy/studio-windows…` branch), installs
the result there, checks the installed app the same way, and keeps the installer, its
blockmap and `latest.yml` as the run's artifact for three days (`gh run download`). Add it to the
version's draft with the `gh release upload` line the script prints, which adds
`Studio-Setup.exe`, the download's one name. Both apps' updaters read the latest release, so from
0.1.3 on every release carries `latest-mac.yml` and `latest.yml` together: a release with only one
leaves the other platform's updater with an error. The 0.1.3 installer is about 320 MB (482 MB while
the CAD tools went in twice) and installs, with no questions, in about four minutes to
`%LOCALAPPDATA%\Programs\text-to-cad-studio`: the one-click installer names the folder by the
package name. The CAD tools' 20,000 or so small files are most of those minutes; one archive
unpacked on the first start would cut them. Their deepest path is about 220 characters under a
short user name, so a long one comes near Windows's 260.

- **Unsigned for now.** Windows warns the first time it opens (More info, then Run anyway), and
  Smart App Control or a company's IT can block it outright. Unlike macOS, Windows installs updates
  to an unsigned app, so every Windows build carries Studio's feed (`latest.yml`), and a signed
  version later updates an unsigned one. Signing is Microsoft Trusted Signing in Amy's name: an
  Azure account, a Trusted Signing account, identity validation as an individual, a certificate
  profile, and an app registration whose secrets go in this repository's GitHub secrets under the
  `AZURE_*` names T3 Code's build reads; then `STUDIO_SIGN=1` signs it.
- **Where it differs from the Mac's.** uv's Windows CPython keeps `python.exe` at the top of its
  folder (`resources\studio\python\python.exe`), and the boot step writes paths into the plugin
  with forward slashes, quoted in the skills when they hold a space (a user folder like
  `C:\Users\Amy Zhou`). T3 Code's Windows payload check holds its own payload to 80 loose files,
  to keep its installer quick; Studio's build skips that budget, since the CAD tools' Python alone
  is about 20,000 files (the rest of the app is 55). Its icon is the brand kit's `favicon.ico`,
  which has every size Windows draws.
- **Installing packages.** This Mac's checkouts leave `apps/mobile` out (a sparse checkout), and
  pnpm then refuses to install over the mobile app's unused patches. GitHub's checkout includes it
  and installs only the desktop app's packages, as T3 Code's release does; locally, add
  `apps/mobile` to the sparse checkout and install with the same `--filter`s.

## Look

Text is set in the sans-serif face, and monospace is kept for code: a script, a command, a file's
contents. A label, a value with its unit or a callout is text, however technical. The lint
`t3code/studio-code-font` holds it over `components/workbench`.

## Releasing

Studio is one app with one number, `0.MINOR.PATCH`. Its minor moves when Jake's does, and the rest
are patches. It names the text-to-cad it includes beside that number and never builds its number
from his. There is one channel, Latest. The app reads both from `studio.json`, written by the build:
About and Report a problem name the text-to-cad, and saving a project writes it to
`.studio/engine.json`, so every Version records what made it. An update never rewrites a project.

Between releases, `.github/workflows/studio-pin.yml` runs `scripts/studio-pin-studio-base.sh`
every hour. When `studio-base` has moved past the pin, it keeps one review, `pin/studio-base`, that
moves only the pin, and merges it once every check on it has passed; a failed check leaves it open.
So a change to the CAD tools is one review, on the fork (where `studio-base-test.yml` runs Jake's
tests), and reaches `main` within the hour. It uses the bump's token.

1. **The bump.** `.github/workflows/studio-text-to-cad-bump.yml` runs
   `scripts/studio-bump-text-to-cad.sh` every six hours. When Jake's latest release is newer than
   the pin, it merges his tag into a copy of `studio-base` (`bump/<version>` on the fork, never
   rebased), runs his Test workflow once on each head, and keeps one draft review on Studio,
   `bump/text-to-cad`, with his notes, the test result and any new `docs/migrations/` file. That
   review also runs Studio CI and a Windows build. A later run merges in what moved and refreshes
   the result. A conflict opens the review listing its files: resolve it on `bump/<version>` and the
   next run carries on. It stops with a notice until Studio has the secret `STUDIO_BUMP_TOKEN`, a
   fine-grained token on Studio and the fork with Contents, Pull requests and Actions set to
   read and write. Actions must be on for the fork, and his workflow has not run there yet.
2. **Approve (Amy).** A patch: read it. A minor: read the migration guide and run a real project.
   Then fast-forward `studio-base` to `bump/<version>` and merge the review.
3. **Build.** Windows with Run workflow on `studio-windows.yml`, Mac with the signed build under
   Each release. Both check what they built, and either failing means no release:
   `scripts/studio-app-check.py` rebuilds all five examples and compares each STEP with the one
   shipped, then solves their studies, and `scripts/studio-app-open-check.mjs` starts the app on a
   scratch home and fails on a blank window or an error screen.
4. **Notes.** Write `release/notes.md`. The app shows the body's last 8 lines, last first, and
   ignores everything after `## Full changelog`, so keep at most 7 plain bullets with text-to-cad
   last. The title is the build's: `Studio 0.2.0 (text-to-cad 0.10.4)`.

   ```md
   - What an engineer notices, one line each.
   - Includes text-to-cad 0.10.4: an export tolerance now holds on faces with loose edges.

   ## Full changelog

   Jake's release link, source ids, SHA256SUMS.
   ```

5. **Draft.** Run the lines the builds print: `gh release create ... --draft` on the Mac, then
   `gh release upload` for the Windows files, so neither updater reads a release without its feed.
   Measure the update with `python3 scripts/studio-update-size.py <old>.blockmap <new>.blockmap`:
   the Mac's zip from 0.1.4 to 0.1.5 needs 330 of 487 MB. The first update after a DMG install is
   always whole.
6. **Try it (Amy).** Install the draft's download and open an example.
7. **Publish (Amy).** `gh release edit v<version> --repo amywork777/studio-download --draft=false
   --latest`, then tag this repository `v<version>` and the fork `studio-v<version>`.

**Rollback.** Stop the spread with `gh release edit v<good> --repo amywork777/studio-download
--latest`: the updater and the download links read the latest release. Nobody already on the bad
build goes down, so ship the next patch on the last good pin. A project goes back through its
Versions. Never delete a release, and never rewind `studio-base`.

## Run it

After `scripts/setup-studio.sh`, `scripts/run-studio.sh` opens the app. `vpr` is the repository's
own (`node_modules/.bin/vpr`, which setup installs; `run-studio.sh` puts it on the PATH):

```sh
TEXT_TO_CAD_DEV=1 vpr studio            # server and web
TEXT_TO_CAD_DEV=1 vpr studio:desktop    # the Electron app (what run-studio.sh runs)
TEXT_TO_CAD_DEV=1 node scripts/studio.ts start:desktop   # the Electron app, built first
```

`start:desktop` builds the app and opens it as a person uses it: one window, no DevTools, no Vite
server and no dev runner. The dev runner stops all of Studio when its processes pass half of RAM
(at most 16 GiB), and a large CAD job can pass that. Use it where Studio has no packaged app, as on
Linux, or for long work.

`scripts/studio.ts` reads the checkout as a plugin marketplace and turns its `text-to-cad` plugin on
at first start, brands the app from `brand/`, and keeps state in `~/.text-to-cad-studio` (never in
T3 Code's `~/.t3`). `TEXT_TO_CAD_ROOT` points at another checkout; `TEXT_TO_CAD_STUDIO_HOME` moves
the state and `STUDIO_PROJECTS_DIR` the project records (`~/studio-projects`, each project's
`project.json`). A new project's own folder goes in `~/Documents/Studio` (made when missing;
`STUDIO_NEW_PROJECTS_DIR` moves it), or the one New's Location or Settings' New projects folder
names. Existing projects keep their folders wherever they are, older ones in the state's `projects`. Every checkout's engine
takes port 3346, so a second checkout's Studio beside a running one also needs
`TEXT_TO_CAD_STUDIO_ENGINE_PORT` (another free port): without it the `text-to-cad` plugin's CAD
server fails to start, `port 3346 is held by another CAD engine`.

Studio's CAD engine keeps its own folders and port, so a CAD engine of the person's own (on
3245, Claude Code's or Codex's plugin) and Studio's never find or retire each other: the packaged
app's under `~/.text-to-cad-studio/cad` on 3345, a checkout's (`scripts/studio.ts`, every mode)
under `~/.text-to-cad-studio-dev/cad` on 3346 (`apps/desktop/src/studio/studioEngine.ts`). Only
the desktop app's boot and `scripts/studio.ts` set them: a headless server started another way (a
remote `npx t3`, say) runs `cad` with its own folders and port. The engine runs detached from the
agent that started it, so the packaged app stops its own engine and workers as it quits
(`stopStudioEngine`, `cad server stop` for its engine folder alone); its cache keeps the next start
quick.

## What it adds to T3 Code

Everything else is upstream T3 Code plus the fork's plugins (`FORK.md` on `main`).

- **Views the agent opens.** When the agent calls a plugin view's tool (`cad_open`), the view
  opens as a tab beside the thread with the call's arguments.
- **Follow the files.** When a run's file edit writes a file a view claims (a `.step`) and no view
  of that plugin is open, the file opens in one. Models a shell command builds arrive through the
  agent's own `cad_open` or `cad_show`. Open views refresh themselves, and a panel choice made
  during the run wins.
- **Bundled plugins.** `T3CODE_PLUGIN_MARKETPLACE` and `T3CODE_DEFAULT_PLUGINS`
  (`apps/server/src/plugins/BundledPlugins.ts`); a plugin the user uninstalls stays uninstalled.
- **A workbench, not a chat with a CAD tab.** `brand.json` `"layout": "workbench"` makes the right
  panel the main surface: the model or board viewer takes the window and the chat docks beside it
  at a width the user drags, one width for every thread, while the viewer absorbs a wider window
  (`apps/web/src/components/workbench`). With the engineering surfaces on, a thread opens on its
  project page, and the viewer comes forward when there is a model to show: the agent's `cad_open`
  (which `cad_show` asks for when no viewer is open), a model it writes, or a part the person
  opens. Without them a thread opens on its viewer the first time it shows, so the agent's
  `cad_show` has one to switch. One the user closes stays closed. With the room, the
  viewer's own findings show where it puts them: the verdict at the top of an FEA study, the
  findings in a CAM job, a board's checks. Studio lists none of its own.
- **The part stays in view.** Above the composer, what the viewer shows: its name, what it is
  (part, assembly, board, FEA study, CAM job), its units, its material and its last build. The
  viewer's own sync (`cad_sync`, relayed by the frame) says which model and its build; the
  viewer's routes, through `cad_http` once per revision, say the rest. Studio makes no call the
  plugin would count, and a fact the server does not hold is left out or said to be missing. A
  press brings the viewer back. The title block over the viewer also lists the part's checks, each
  opening its result, and a result on screen names the part it checked, a click away. Once that part is
  built again (by an agent's turn, or because a view showed it after its script was edited outside
  Studio: the view's sync names the new build, and the project's models are read again), the result
  says "Part changed since this check" there; the engineering interface, which keeps no title
  block, shows only that notice and the checked part, and only while it is due. A model a
  chat link or file chip names opens in the viewer, not as text.
- **Hardware starters.** A new thread offers hardware jobs from `brand.json` `starters` ("Route
  this board", "Post G-code for grbl"), each only while an enabled plugin has the skill it needs
  (`pcb`, `cam`). Without brand starters, it offers what the enabled plugins suggest
  (`interface.defaultPrompt`).
- **text-to-cad's look.** It's named Studio and wears text-to-cad's brand kit, not T3's: the CAD
  viewer's neutral palette (charcoal in dark), its animated mark on the loading splash, its mark
  beside the name, its favicons and dock icon (`brand/`, see its README). `T3CODE_BRAND_DIR` applies
  them (`apps/web/vite/brand.ts`) and `VITE_APP_BASE_NAME` names the app, its assistant messages and
  the desktop window. A theme the user picks keeps its own colors. T3's stage artwork gives way to
  its small stage pill. T3's own text keeps its words in T3's files: Studio's build sends it
  through `packages/shared/src/studioBrandCopy.ts`, which puts Studio's name in every "T3 Code"
  (the desktop's menus and dialogs too).
- **None of T3's own products.** A Studio user never sees T3 Code's products and services: the
  Issues page, T3 Connect (its relay and tunnels, T3 Chat, the phone app, guest links), SnapShots,
  the GitHub star prompt, prompt and thread links to app.t3.codes (Copy thread), triage, T3's docs,
  the `t3` command, and remote access: Studio runs on one machine, so Environments, Sharing &
  access, linked environments, pairing links and the guest and agent sign-in pages are hidden,
  while its window still signs in to its own server through the same pairing. One list decides
  (`components/workbench/hiddenT3Features.ts`, with `apps/desktop/src/studio/hiddenT3Features.ts`),
  and each T3 file that offers one asks it in a line: `/issues`, `/guest`, `/connect-agent` and a
  link to pair another computer open Home, their settings open General, and no sidebar, settings
  search, menu or link leads to them. `brandCopy.test.ts` fails on any English sentence of T3's
  that still names T3, a `t3` command or a `t3/` example outside them, so a T3 merge that brings
  one either hides its feature there or rewords it in `studioBrandCopy.ts`.

## Hardware first

For people who know hardware before code: `brand.json` `"focus": "hardware"`.

Its interface is a setting, Engineering, Engineering with code, or Code, Engineering by default, per
device. The switch is Settings, Appearance, Interface in the two code interfaces, and Settings,
Advanced, Interface in Engineering, where Appearance leaves the row out. The command palette has no
switch commands; searching settings for "interface" finds the switch in every interface. Engineering
puts every coding tool away (version control, editors, terminals, scripts, branches, pull requests,
diffs), names parts and documents rather than files ("Servo bracket", "Servo bracket drawing",
"Servo bracket STL", not `parts/servo_bracket.step`) on the project page, tabs, file chips in the
chat and the work log (`components/workbench/partNames.ts`), says what the agent's steps did to the
design ("FEA study on the L bracket", "Built the L bracket") instead of the command lines, and reads
like a shop drawing: a title block over the viewer with the part's type, units, material and build,
and documents the agent writes (plans, reports) opening beside the thread as documents with a title
block of their own. Engineering with code keeps those surfaces (the projects home, the project's
overview, the title block, documents) and brings every coding tool back in T3 Code's own words, with
Source beside the pinned Overview tab for the explorer. Code shows T3 Code's surfaces as they are.
`<html data-studio-focus>` (`hardware`, `both` or `code`) carries the choice for `brand/theme.css`.

Settings in Engineering leave out what a programmer sets (`CODE_SETTINGS_ROWS` in
`components/workbench/engineeringSettings.ts`): the code font, response
streaming, the rich text composer, the send shortcut, follow-up behaviour, glass opacity and
contrast, a project's Workspace and Checkouts. Hiding changes nothing stored: each keeps its value
and default, and Engineering with code and Code show them all (Settings, Advanced, Interface is
the way there). Plugins, Diagnostics and Interface (the switch above, `/settings/interface`) sit
together under one Advanced group in the settings sidebar (`ADVANCED_SETTINGS_SECTIONS`,
`studioInterface.ts`); their own settings URLs are unchanged, and the code interfaces list neither
Diagnostics nor Interface as a section.

Engineering's composer has the model picker beside Send, as every chat app has it (Amy, 11/05: an
easy way to set the model), opened by "/model" and the model shortcut too, one model a chat (no
side-by-side runs of several); it has no Thinking or Speed choice. The model new chats start on,
with its Thinking and Speed, is Settings, AI agents, New chats (`DefaultModelRow`, the one row that edits the default model, which
General shows under "New threads" in the code interfaces). It applies to chats started afterwards,
to a draft that has not picked a model, and, in Engineering, to the open chat's next turn
(`workbench/defaultModelFollow.ts`: the chat that was in front when Settings opened takes a chosen
model once, when it is next shown, through the picker's own provider-lock check, which toasts when
the chat's provider cannot change). A reset to Automatic is not applied to an open chat; it forgets
the remembered composer pick.

Engineering also has no pull requests or usage page: `/pull-requests` and `/usage` open Home (a
replaced history entry), and the usage shortcut does nothing. The code interfaces keep all of these
as they were.

- **The project's overview.** The Overview tab opens on it, in order of what matters (Amy,
  2026-11-26: a clear hierarchy, compact): one row of the project's own name, never a part's
  (`ProjectHeading.tsx`), with how its checks went beside it and its actions at the row's end
  (Export, Open part the one solid button, and ··· with Edit properties showing the drafting setup,
  Back up… and Show in Finder); then the lead part large with the project's key facts beside it as
  its hero (`ProjectFacts` in `ProjectStats.tsx`, `overviewStats.ts`: material, parts, and size where
  a check measured one, a printing check's `mesh.bbox_mm`; then chips for its drawing and parts list;
  nothing is said of what no run gave, law 4), its checks under them; then, quieter, what it is,
  its last build and last export (the newest zip in `exports/`) and Needs you (`ProjectAbout`).
  Properties change through Edit properties, each change asked of the agent as a CAD tool applies a
  property (`ProjectSetup`). How it stands, counted from the runs alone (failed,
  warnings, passed, or Not checked; the lead part's last build; Needs you, the chats waiting,
  `projectStatus.ts`). Under it the README's `## Open questions` as taps, the answer the part was
  built with first (`- <question> [<assumed> | <other>]`, `OpenQuestions.tsx`), each tap answering in
  the chat, then what the checks found open (what passed is in the badges). Then the lead part beside the
  README in its folder, what it is and its decisions (`- <what was decided> (<YYYY-MM-DD>,
  asked)`, or `by hand`; a decision written date first reads too), then every other section the
  README has as written, its links opening what they name, but its In this project, which the files
  below show (`readmeRows`). While a new project's only chat is on
  its first turn and the README has no words yet, the Overview shows Studio's loading bars;
  the words that end that wait then come in one by one, once, and later changes read as they are
  (`useReadmeWriteIn`, `WritingOverview`). A new project's Overview opens beside its first chat so
  this shows. The agent is told to keep it, and on a
  new project's first turn to name the project, set its setup and write the README before anything
  else, then to make a first draft in that same turn, listing what it assumed, and ask at most one
  question after it (Amy, 2026-10-29: three questions before any part was too many). Every question
  it asks puts the answer it recommends first, a failed check comes with the fix it would make, and
  a finished job offers the next one (`RECOMMEND` in `packages/shared/src/studioProjects.ts`). Below it, modules: the lead part large, what was built last (or, with no part yet, Start a part by hand), beside the README with its sections folded to their headings; then, in Engineering, everything in the project in one place, latest first, the
  way Google Drive shows a folder (`components/workbench/ProjectEverything.tsx`): every kind of file
  together (its chats are down the left), each marked by its kind's icon
  (`KIND_TINT`), filtered by type (CAD, Electronics, Analysis, Manufacturing, Documents,
  References), as a list (name, kind, how a part's checks went or where a file is) or as cards with
  pictures (a part's with its checks, drawing and manufacturing files); then the parts' versions,
  the project's folders and the brief's links. The sidebar's Overview opens it across the window, as
  a Drive folder opens; opening a chat or a file from it brings the chat back with the file beside
  it. Going between the panel's tabs, the Overview's included, never grows or shrinks the panel
  (`frontTab`): only leaving an Overview that opened across the window steps back, once. With code tools on, the page keeps a module per kind (CAD, Electronics, then Documents and
  each other kind of file) and its Files, References and Threads tabs. In Engineering its New starts
  new designs only. A module shows once it has something in it, folds away (remembered on this
  computer), and is read again whenever the thread's agent changes files. Checks are the results
  text-to-cad writes: 0.11's study folder (`cad step solve … --out studies/tip-load`), whose
  `result.json` is the answer and `result.glb` its picture, and from earlier versions
  `<name>.fea.json` (or a named study's `FEA/<name>.<study>.json`) and
  `<stem>.<process>.result.json` (`components/workbench/checkResults.ts`), named as an engineer says them (Strength, Vibration,
  Casting), a study that passes saying its safety factor; a drawing is the engineering drawing's
  `<part>_drawing.pdf`. Each opens with a click.
- **Trust before scripts run unasked.** The Overview gets listed parts ready before they are opened
  (`useReadAhead`), which runs their scripts, so only in a project the person trusts. What is made
  here (New, an example's copy, the agent) is trusted from the start; what comes from elsewhere
  (Import, a backup, a clone, a folder added) is not, and its Overview asks once
  (`TrustProjectNotice`). Until then a script runs only when its part is opened. The answer is one
  per folder's project on the server (`StudioProjectTrust.ts`, in its state folder, never in the
  project), changed in the project's ··· menu or its settings. No agent tool sets it. Getting parts
  ready also waits while the computer is on battery or busy (`studioMachineLoad.ts`).
- **Export, for the project** (Amy, 2026-11-25: one action for everything a supplier or a client
  gets, as Export, not a new name). The Overview's Export, beside Open part, has two groups:
  Everything, as one zip, what it holds as checkboxes, all on (STEP, STL, drawing PDFs, parts list,
  build guide, pictures, the verification receipt), over Export zip; then One kind, as its own zip,
  each kind alone, greyed where the project has none. Every row ends in how many files it holds
  (`ProjectExportMenu.tsx`). Each writes `exports/<project> [kind] <date>/` in the project's
  first folder and a zip beside it, never over an earlier one: each part's STEP and STL from its
  model as it is now, by the CAD tools' own export (the tab's Export, one at a time; a STEP that
  came in is copied as it is), the parts' drawing PDFs, the parts list, the build guide (work or
  assembly instructions) and the pictures, wherever the project has them, and `RECEIPT.md`: each
  part's build and checks as their runs saved them (a drawing check's out-of-tolerance and
  to-confirm sizes listed), a check run before the part changed as not checked, the parts no check
  ran on, then every file it holds and what it lacks, with the Toolbox job that makes each
  (`deliverables.ts`, `StudioDeliverables.ts`). No agent runs. Git is told to leave `exports/` out,
  so a Version never carries one, and the Overview does not list it; the toast's Show in Finder
  opens it.
- **Import.** Studio scans the folders picked on this computer (Documents, Desktop and Downloads to
  start) for CAD models, drawings, parts lists, datasheets, photos and notes, and proposes a project
  for each folder that holds models or drawings, imported where it is: the scan only reads them, and
  Studio then works in that folder, so changes the agent makes are made to the files there (the
  scan's first step says so, `ImportDialog.tsx`). Loose
  files are placed in a project (copied into its folder) or left out; copies and older versions are
  listed and stay put. Import is on Home (files or a folder, or a scan), takes files dropped
  anywhere on Home, and offers the CAD files new in the scanned folders since the last scan; a
  project deleted forever from Trash is offered again. Inside a project, Import beside New, or files
  dropped on its Overview, copy what is picked into the project's folder, never over a file there
  (`importIntoProject.ts`). The desktop app reads and copies (`apps/desktop/src/studio/`); what
  makes a project is decided in the web (`components/workbench/importPlan.ts`).
- **Usage data.** Nothing about its use goes to T3:
  `apps/server/src/telemetry/StudioAnalytics.ts` sends only Studio's own anonymous counts, to
  Studio's receiver (`infra/usage`), once the person chose Share. The README's "Usage data" section
  lists every count, and the plain downloads the app makes.
- **Design history.** A turn that changed files ends with one line of what it changed in the
  design, a chip per part and document (a part's script, model, drawing and studies are one
  entry); a part's chip opens what changed in it at that turn, anything else opens beside the
  thread. The work log's groups say which parts they updated ("3 steps, updated the L bracket").
  With code tools on, the turn keeps T3 Code's changed-files card and the project page keeps its
  Threads tab.
- **References under answers.** In the Engineering interface, a run's settled final answer lists
  what it rests on, each source with its number, icon, name, where in it and when the agent opened
  it: this turn, earlier in this chat, not opened, or own knowledge (the last two quiet, never a
  status color) (`workbench/references/`). The agent is told to number its claims and end with a
  `Sources:` block (`SOURCES` in `studioProjects.ts`, part of the project context that only the
  Claude and Codex adapters pass on, so another provider's answer cites nothing); `splitSources`
  reads the block back and takes it out of the text where the list shows. What counts as opened is
  read from the chat's tool items, not its rows, so a collapsed turn counts, and only from a call
  that completed: a Read as the work log counts one (any provider's, by `path`, `filePath` or
  `file_path`), the CAD viewer's `cad_open` and `cad_show`, a page the agent fetched, and what Codex
  reads through the shell (`cat`, `nl`, `head`, `tail` or `sed -n` on one file). A search's hits and
  Codex's inline views are not opened. An answer that cites nothing lists what its turn opened in
  the thread's folder. Each row opens what it names beside the chat (`references/openReference.ts`):
  a part's script, with a model of its name beside it, opens that part at the cited line, and in the
  workspace selects the feature whose statement holds the line in the design tree (AI mode shows no features, so the script opens at those lines in front); a document at
  its line or heading; a page as a link in the chat does. The part's view hears the ask in its host
  context (`studio/focus`: the script's path, a line and a number for each press, behind the
  `studioFocus` capability) and says it has taken it, however it went, and whether a feature held
  the line (`studio/notifications/focus-taken`, `{ nonce, found }`), so no ask outlives its view
  (`viewerFocus.ts`, `edit/useHostFocus.js`). Where none did (a constant, an import, a helper's
  line, a line moved since the part was read, a part whose build failed), Studio opens the script at
  that line in front (`openInPanel`), as AI mode does, so a press never does nothing
  (`PluginViewFrame.tsx`).
- **Documents from templates.** New offers them under Documents (as do the Overview's Documents
  and the quick find); each starts a document the agent writes into `docs/`: a
  PRD, the engineering requirements, an FMEA or a design review, each with its sections
  (`newTemplates.ts` `DOCUMENT_TEMPLATES`; general to any engineering, so a team's own formats,
  such as a client's PRD or an xRD, come in as templates), or one of the person's own templates, any
  file in the Templates folder beside Studio's projects (`<projects folder>/Templates`), which the
  agent follows section by section (`documentTemplates.ts`; Add a template copies one in). The
  agent fills each section from the project and writes what is not known as an open question.
- **Sizes** (Amy, 2026-10-22: "Variables > pushing and pulling hundreds of features"). A part's
  own sizes are the part's, at its Equations (Sizes under the lead part opens it). The Overview's
  Shared sizes, once a project has several parts, are the ones they share, as a CAD tool's global
  variables (`ProjectSizes.tsx`), with the parts that use them. Shared sizes live in `sizes.py` beside the parts, which import them by name (`from
  sizes import WALL`); a script's imports resolve from its own folder, so that is where the file
  goes, the folder holding most of the parts (`text-to-cad/skills/cad/references/edit-mode.md` tells
  the agent). A number changes where it is written, a click away, and every part that imports its
  file builds again; a formula (`2 * WALL`) changes where its sizes are. Add shared size appends
  one, and Use it in parts asks the agent to put it to work; the agent is told of each change in a
  hidden note, as of a restore. A project with several folders shows each folder's sizes under its
  name, since each folder's imports are its own, and Add shared size writes in the first folder with
  sizes, saying which. The CAD service reads the sizes from the source without running anything
  (`cad/edit/sizes.py`, `/api/v1/local/sizes`), so a CAD service started before them needs a restart to
  show them.
- **Versions and What changed.** Every chat turn's checkpoint is a version. The Overview's
  Versions lists a part's versions, newest first, each with when and which chat made it (and Now,
  for a hand edit since the last turn), and shows what changed between the one picked and the one
  before, or any earlier one: the part as one model (added green, removed red, unchanged
  see-through grey) or side by side, the named sizes of its script that changed, its volume and
  size, how its checks went at each, and the script's lines on request. The CAD service reads the
  versions with git and compares the solids in a process of its own
  (`text-to-cad/packages/cad/src/cad/edit/versions.py` and `solid_diff.py`, ported from
  Fixture's `diff_revision.py`; routes `/api/v1/local/versions` and `/api/v1/local/versions/compare`). It
  writes under the project folder's `.studio/compare/`, which git is told to leave out. A picked
  version that is not the newest has Restore this version, as Google Docs does, with no question
  first: the part's file and its script go back to how that version had them
  (`/api/v1/local/versions/restore`), what was on disk kept first as a version unless one already holds
  it (a commit under `refs/studio/kept/`, made with an index of its own, listed as what you had
  before restoring), and the agent hears of it with the next message, as a hand edit's note.
- **Home, the switcher and the chats.** In Engineering, Home is where you start and pick up where
  you left off, and Projects is every project (Amy, 2026-10-23: they showed the same, since Projects
  went to Home): a top bar with the mark and a search that opens the quick find, then the page leads
  with a large box under Describe your part: the Start box, the AI's way in (`StudioHome.tsx`; Amy,
  2026-11-25: prompt first, as Vizcom's home). Enter starts (Shift+Enter is a new line) with the
  words and what is attached: a file dropped on the box, Attach or Sketch each attach one, a chip in
  the box (a picture's thumbnail) with its Remove, so words can go with it (Amy, 2026-11-25).
  Start sends what was typed to a new
  project (made, with a first chat that sends it as its first message), or, with a project of yours
  chosen beside Attach (`ProjectPicker.tsx`, the project switcher's own control and list,
  `ProjectChoices.tsx`), to a new chat in that project. One line is enough. Files can come with the
  words or alone (a PRD, requirements, sketches, CAD or a whole folder: Attach, or dropped on the
  box) and Start then makes a new project from them, or, with a project chosen beside Attach, opens
  a new chat in that project with them. They go into the project's References (`brief/references/`),
  where the Overview lists them and every chat can read them, and the first message names them and
  asks the agent to read them all before anything else, then fill in the project's name, setup and
  README from them and ask only what they leave open (`startMessage` in `startProject.ts`). A
  project can start from files alone, named after the first; in the web app, without paths to copy,
  they go with the first message instead. There is no Ask mode and no Set up mode (Amy, 2026-10-26:
  one Start box); a question goes in the box or in a chat. Then the starred projects and the last
  four worked on, with All projects to the Projects page (`ProjectsHome.tsx`: every project, a box
  to find one, the folders in no project), and New and Import beside them to add one (on the
  Projects page Import shows only in Engineering): New is the same New and dialog as a project's
  toolbar (`StudioNew.tsx`), where Create makes a new project and hands the job to its first chat,
  the kind of project its work needs (an assembly a product, a circuit board a circuit board project, a
  robot description a robot, the rest a mechanical part: `projectKindFor`). There is one New: ⌘K's
  and the project switcher's New project open it, and Make a project on a folder in no project makes
  a mechanical part project of it at once, its brief filled in later. New's Part is New part, with
  no agent turn (`useNewPart.ts`, `newPart.ts`): on Home a project named "Untitled project" (then
  "Untitled project 2", past Trash's names too) with a starter part, `parts/part.py`, a CAD
  model of one block sketched from three named sizes as the cad skill writes its smallest part. Its
  Overview opens beside its new chat at once; the script is built by Studio's CAD service (edit
  mode's builds: the engine never builds a model because a view opened it), and the part opens in
  CAD mode by its document id once that build is done. In a project the same starter by the name
  given, the next name free in its folder. Start a part by hand is the same. A starter that can't be
  written, or a build that fails, leaves the project made, on its Overview, and says so, a failed
  build in its own words with Build again. Any change in CAD mode builds the part again from its
  script. Every project is pictured
  by its first assembly (else its first part or board; `useProjectCover.ts`), with Import, all in
  one column so the box and the tiles line up. A picture that came back empty (the CAD plugin still
  starting) is asked for again (`usePictures.ts`). A project with a chat waiting on the person (a
  question, an approval) comes first, says Needs you (on Home, in the switcher's list and in Cmd+K),
  and uses that chat when the project opens. A tile's right-click, or the … on its hover, is the
  project's menu, the switcher's own actions in its words (`ProjectMenu.tsx`). Selecting a project
  puts Overview in front and keeps its file tabs available. If no chat is waiting, Studio uses the
  chat last open on this device, the one last worked on, or a new chat. A part the person opens
  anywhere (the Overview, Cmd+K, a sample's copy, Import, New part) opens the same way, in CAD
  (`openPartInCad`). Projects are listed as a
  recents list orders them, the one opened last on this device first (or worked on, if that came
  later), and the starred ones (kept on this computer) apart at the top of Home and the switcher.
  The sidebar is one column (`StudioSidebar.tsx`, `StudioNavLinks.tsx`): Home on top (with how
  many chats wait on you), then Toolbox, then every project with its chats nested under it, and
  Feedback, Trash and Settings at its foot. Home lists the projects and the chats waiting on you;
  Toolbox opens the Toolbox's popup in a project and its page elsewhere (`toolboxOpen.ts`). On
  Settings the column shows its sections (T3's settings list inside Studio's frame,
  `StudioSidebarFrame`). Folding it (the panel button beside the window's controls, or its shortcut)
  hides it. The column is the same on every page: every project with
  its chats nested under it, as Claude lists folders and their sessions, so several projects can be
  worked on at once and their chats gone between in a click (`StudioSidebar.tsx`,
  `sidebarProjects.ts`). Projects order by work, never by opening, so a row stays under the pointer.
  Pressing a project folds or unfolds it and moves the person nowhere; its chat or Overview does. It
  stays as left on this device (`chatScope.ts`), and the project a chat opens in unfolds. Folded, it
  says Needs you or Working. Unfolded: Overview, New chat, then its chats, newest first, five and
  Show more, the open chat always among them. A right-click or the … on its hover is the project's
  menu (`useProjectMenu`). Folders in no project with a chat, and older chats in none, follow it.
  The project's switcher (`components/workbench/ProjectSwitcher.tsx`, also Cmd+O, which is the quick
  find on Home) is in the top bar beside the open chat, whose top is the project's own menu (Rename,
  Duplicate, a copy in a new folder made by the desktop app, Version history once it has a part,
  Back up, Show in Finder, and Move to Trash; T3's Remove project in Settings is hidden in
  Engineering). Like
  Claude's and Codex's sidebars, the panel button is a plain dark icon and the rows and their icons
  read dark, with the lists' labels quiet (`brand/theme.css`). T3 Code drew the button white for its
  stage artwork, which a fork's mark replaces, so on Studio's light sidebar it nearly vanished. The
  footer's Home icon is only in T3 Code's sidebar beside code tools, and its Settings only outside
  Studio's sidebar. Opening a chat from another project opens that project. What the project holds is
  on its Overview. The top bar names the project and the open chat; with the sidebar folded (T3 Code's
  toggle or its shortcut, and a part opening in CAD starts so, `workbench/sidebarFold.ts`) it leads
  with the mark. The panel's tabs are what was opened
  lately in the project, along its top as a browser's are (`brand/theme.css`), and the same beside
  each of the folder's chats, as a Chrome window's (`projectTabs.ts`): the Overview pinned first as
  its icon, then each file with its kind's colored icon (`FileKindIcon.tsx`) at its left and its
  close at its right, as Chrome's are, the one in front joined to the surface under it. The + at the
  strip's end opens New, the one way to add (`NewTabButton.tsx`); a panel with every tab closed shows the Overview, and a tab's
  menu has no Copy path in Engineering (the code interfaces keep it). A tab opens just right of
  the one in front (from the Overview, at the end), and closing the one in front goes back to the
  tab you were on before it, as a browser does: a drawing opened from its part and closed returns
  to the part, one opened from the Overview to the Overview (`rightPanelStore.ts`). The menu's
  Close others, Close to the right and Close all count the tabs shown, never the pinned Overview. The toolbar ends the
  tab row (`StudioPanelBar.tsx`, there is no row of its own): Hide CAD tools (Show CAD tools
  once hidden), where the viewer in front has its CAD tools (the one way between them), then Import and New,
  always there, as Home has them (`StudioNew.tsx`, which hosts New's dialog in Engineering), with
  the tabs keeping their scroller and Import dropping to its icon beside chat; a narrow window's
  panel sheet keeps it. Whatever writes into the chat (the Toolbox, Cmd+K, the viewer's Add
  to chat, the Overview) brings the chat back from a panel filling the window, as does a question or
  approval the agent waits on and a notification's Open chat (`useShowWaitingChat`), except a hand
  edit's note, which goes in quietly and leaves the keyboard in the view (`viewContext.ts`).
  Engineering with code keeps T3 Code's thread sidebar, with the projects listed in it.
- **Trash.** Move to Trash, in a project's menus (its tile's and the switcher's), is the one way
  to take a project out: its record moves to `<projects folder>/.trash/<id>/project.json` with
  when, and a toast says so with Undo. `studioProjects.list` returns `trashed` beside `projects`,
  so every client hides it the same way (T3 Code's command palette and thread sidebar too, in every
  interface, through `useTrashHiddenFolderKeys`): the project, its folders' chats and the folders
  themselves (not offered as in no project, nor to import) leave Home, Projects, Chats, the
  sidebar and ⌘K (`hiddenByTrash` in `components/workbench/trash/trash.ts`), and every project in
  Trash counts as none, so Home shows its start page. Trash, at the foot of the sidebar, lists them
  with Restore (back under the same id) and Delete forever, which asks first, deletes its folders'
  T3 projects with their chats (a folder another project holds is kept) and then the record.
  Studio never deletes files on disk: the work folders stay, and so does the project's own
  folder and history in the projects folder, so its id is never reused.
- **Back up.** A project is already a folder on the Mac with its versions in it; the project's
  menu backs it up somewhere else (`components/workbench/BackupDialog.tsx`). GitHub: a private
  repository the server makes for it, then each backup committed and sent whole by
  `apps/server/src/studio/StudioSync.ts`: `main`, every checkpoint and every kept version, so a
  plain push's nearly empty `main` is not all that survives. The token goes in a header for that
  one process (`githubGitAuth.ts`), never in argv or `.git/config`. Before anything leaves it adds
  the missing ignores (`tmp/`, `.studio/compare/`, `__pycache__/`, `.env*`) and stops, naming the
  file, on one over GitHub's 100 MiB in the project or in any version; versions go unchanged, so
  what an old checkpoint already holds under `tmp/` goes with it. Checkpoint refs are forced,
  `main` and kept refs never. Studio sends only to a repository it made, recorded in the folder's
  git config, so a folder with a repository of its own is left to it. Or a
  folder that syncs (a Google Drive, Dropbox or iCloud folder, or a drive): the desktop app copies
  each of the project's folders there, version history (`.git`) included, then only what changed,
  and never deletes from it (`backUp` in `apps/desktop/src/studio/studioImportFiles.ts`).
  Restore a backup, on Import's menu (`RestoreDialog.tsx`), is the way back, on this computer or a
  new one: `StudioSync.restore` brings the GitHub copy or the backup folder into a new project
  folder, every version with it, and it becomes a project as Import makes one. Only the work
  folder is in a backup, so Back up first writes the brief there (`.studio/brief.json`) and Restore
  reads it back. The chats stay behind. Not signed in to GitHub is said so, with Set up GitHub (Settings'
  Source control), never the GitHub tool's commands; a finished backup's toast opens it, on
  GitHub or in Finder. Where and when are remembered on this computer and shown under the
  menu (`useBackup.ts`).
- **Quick find.** In Engineering ⌘K finds a project, a part (with its picture), a document or a chat
  in any project (one in another project opens there; with nothing typed, the chats opened lately
  in every project lead, the open one left out, each saying Needs you or Working, so Cmd+K then
  Enter goes back to the chat before, whichever project it is in; then the open project's), or
  any job for the part on screen, with Home, New project, Take the tour, the Library (the examples,
  every document type and skill: what each makes and, where the servo bracket example has one, its
  example; `components/workbench/library/LibraryPage.tsx`), Settings and Trash
  (`components/workbench/StudioQuickFind.tsx`). Once something is typed it also finds the Library's
  examples and document types, each opening the page the Library opens. Engineering with code keeps
  T3 Code's command palette.
- **Getting around.** The top bar is a path, the project then the open chat, the project's name
  opening its Overview (`StudioWorkspaceBar.tsx`). The panel's tabs take Chrome's shortcuts:
  Ctrl+Tab and Ctrl+Shift+Tab go round them, Cmd+1 to 8 to one by its place and Cmd+9 to the last
  (`panelTabShortcuts.ts`, ahead of T3 Code's own Cmd+number), and a file opens in one tab
  however its path was written or whoever opened it (`sameFile.ts`), from a chat link or a part
  mentioned in the composer alike. Cmd+K outside a project opens on Recent (chats and files opened
  lately, as Drive's Recent does; files opened beside a chat are remembered, `recentFiles.ts`). In
  Engineering a document always reads as a document: rendered, with no source view, editor or
  file tree beside it (`FilePreviewPanel.tsx`), and a parts list as a table and a page as a page.
  A file with no viewer of its own (G-code, Gerbers, a schematic, a spreadsheet, a zip) gets a
  page saying what it is, with Open in its own app on this Mac ("Open the spreadsheet"; the
  desktop app opens documents, sheets, drawings and models only, never a script or an app), Show
  in Finder, and its text one press away, read only (`StudioFilePage.tsx`, `aboutFile.ts`); a
  check's result reads as a report. A document has no title block over it in Engineering (its
  first heading is its title), and the Overview's README is typed into where it reads, like a
  document (`ReadmeOverview.tsx`, `replaceReadmeText`). A file chip in the chat shows its kind's
  icon, says what the file is and where on hover, and offers Open and Show in Finder. Studio has
  one name for each thing and one way to do it: new UI reuses the component and the words that
  already exist (Home's New is the toolbar's; Home is "Home" everywhere; the chat says "AI
  agent", as Settings does).
- **Onboarding.** Setup speaks Studio's words and ends at signing in to Claude or Codex
  (`onboarding/WelcomePage.tsx`; Home brings in files). With no projects, Home's Start box offers three parts to try (a tap fills it in), and under it, Or
  start from, New part and Import a STEP (which opens the one Import menu: Files or a folder, Scan
  this computer), then the examples' cards
  (`StartChoices.tsx`, `homeLayout` in `homeStart.ts`). With projects, the examples sit in a Get
  started strip under Starred and Recent, folded away and kept so on this device if you like
  (`studio:get-started-folded`). The Toolbox page (the sidebar's Toolbox, outside a project) opens on Examples: every example Studio
  ships, each on a page of its own (`/library/examples/<id>`; the old `/examples` addresses
  redirect), view only: its picture (bundled in `library/pictures/examples/`), What it is from its
  README, what it shows, and Make a copy to edit, which makes a new project of yours ("Phone stand",
  then "Phone stand 2") and opens it, so the example never changes
  (`components/workbench/examples/`). The Library's and New's See the example open the servo
  bracket's page. The first workspace opened gives a five-step tour, once (`StudioTour.tsx`,
  `tourSteps.ts`): the project, its Overview, the tabs, the toolbar and the Toolbox. It waits for a
  quiet chat, so it never sits over a reply being written or a question.
- **Attach in a project.** A PRD, a data sheet or anything else but a picture goes in the project's
  References, as Home's box puts it there: a copy, never over a file there, and the original is not
  touched. The message links to it and the agent's standing context says where they live. A picture
  goes with its message, so the agent sees it, and a copy goes in References too, so a drawing
  check can show where on a sketch it read each size (Amy, 2026-11-25); the Brief's Attach files
  pictures in References only. On a remote
  project, or with no path on this computer, the file goes with the message and the agent files it
  by its standing context (`attachToReferences.ts`, `studioProjectContext`), with nothing written
  into the person's message.
- **A drawing read, and checked.** A PDF attached in a project (a drop on the chat, Attach, or
  Home's Start) also has its sheets drawn on this computer with pdf.js into `<name>-pages/` beside
  it: `page-01.png` and on, and `pages.json` with each sheet's size and every callout's words and
  box, so any agent reads a 29-sheet set or a scan as pages (`drawingPages.ts`, written by the
  desktop app only into a `-pages` folder). Check against the drawing (Evaluate, `$drawing-check`)
  has the agent write every dimension it reads into `checks/<part>.drawing-check.json`, flag each
  that does not add up, and measure each on the built model with a script. Studio grades it
  (`drawingCheck.ts`): a measured size held to its own limits, else the title block's tolerance
  for its printed decimals, fractions or angles, else the digit printed; the agent never says
  pass. It shows with the part's checks and opens as a report, each row at its place on the
  drawing, exported as Markdown or PDF beside it (Amy, 2026-11-25: a power user's drawings, where the
  numbers that disagree were the find). An inch drawing stays in inches throughout.
  Attaching never starts a check (Amy, 2026-11-26): the PDF sits in the chat box as its chip, the
  person adds a note, and Enter sends both. The agent then reads what it is, as its standing
  context and the drawing check's skill say: a dimensioned drawing of a part the project has, or
  one the note asks about, is checked as part of its answer; anything with no measurements (a
  datasheet, a spec sheet, a moodboard, notes) is a reference, with no check and nothing reported
  missing. The Toolbox's Check against the drawing is the way to ask for one outright.
- **Chats in no project.** Home's Ask, which made them, is gone (Amy, 2026-10-26: one Start
  box). The chats it made stay: they run in the folder that holds the Studio projects, registered
  as the workspace "No project", and Chats and the sidebar still list them under No project
  (`workbench/freeformChat.ts`). Nothing starts a new one now, so No project is a list of older
  chats that shows only while some remain.
- **One Import menu.** Files or a folder, and Scan this computer, are one component
  (`ImportMenu.tsx`) on Home's start page (the Import a STEP card opens it), Home's Your projects,
  the Projects page and the workspace toolbar, with the same items and names. In a workspace Files
  or a folder copies into that project; elsewhere it makes projects. Dropping files stays where it
  works (`ImportDropZone.tsx`, the Start box).
- **Invite codes.** A friend without ChatGPT uses Codex on Amy's OpenAI key: the first screen's
  Invite code row, under the Claude and Codex cards, so a friend never has to pick Codex (in
  Settings it is AI agents, Codex), paste the code
  (`CodexInviteCode.tsx`, `codexInvite.ts`). The dialog checks the code with Amy's invite server
  (`~/code/studio-invite`, studio-invite.vercel.app, deployed with the Vercel CLI, not on
  GitHub), puts the instance on Studio's own setup for as long as Codex is installed or found (only
  that setup installs Codex; a Codex already working stays where it is, so a failed install cannot
  sign it out), then saves it as an "existing" instance run from that Codex, with the server as its
  provider in launch arguments and the code as a sensitive variable. The row stays whatever is
  signed in. Stop using it puts the instance back on the setup it came from, kept in `beforeInvite`.
  Trap: Codex shows no models from a plain OpenAI model
  list, so the server answers the model list from Codex's own catalog (`npm run catalog` there).
- **The workspace reads like SolidWorks** (Amy, 2026-10-26: "SolidWorks names", as the tools now
  behave as SolidWorks' do; from 2026-10-23 it read in NX's words, "really similar to NX", which the
  command search still finds), its words a display layer over the machinery (`edit/nx.js`), with a
  toolbar laid out as Fusion's: tabs Features, Sketch and Evaluate (Assembly in an assembly, Drawing
  for the part's sheet) with Undo and Redo at the tab row's left, Solid's groups Create, Modify,
  Construct, Inspect and Select, each showing its most-used commands as buttons and the whole group
  in its title's menu; one Extrude (and Revolve, Swept Boss/Base, Lofted Boss/Base) whose Boss/Base
  or Cut switch opens the cut command with what was typed; dialogs with OK, Apply and Cancel at
  their foot (Enter is OK, Escape in the view cancels); a design tree numbering features as
  SolidWorks does (Boss-Extrude1, Fillet1, a renamed one by its name), a box on each to suppress it,
  Equations folded above it, and the Origin with its Front, Top and Right Planes; a row's menu in
  SolidWorks' words (Edit Feature, Edit Sketch, Suppress, Rename, Delete, Rollback, and Roll to End
  while rolled back) and the viewer's warning on the feature a failed build stopped in, told by the
  file, line and words the engine reports (the call into a helper, where the helper raised), and
  nothing marked otherwise, and no timeline along the bottom: the tree is the one history, with its
  rollback bar; the sketch tools as SolidWorks names them (Exit Sketch, Smart
  Dimension, Trim Entities). The script and the agent's notes keep their own names. On a part you
  and the agent both worked on, a purple dot marks what the agent made and a grey one what you
  made, on the design tree's rows; a part only one of you made has no dots, since they would tell
  no row from another, and a feature from before Studio kept track has neither (`cad/edit/authors.py`
  records it in the project's `.studio/authors.jsonl`, and only once a chat has run there), and nor
  does any in a repository with linked worktrees, whose checkouts' checkpoints share refs that do
  not say which checkout made them. S finds any button of the toolbar by name, SolidWorks' or
  another tool's ("edge blend" finds Fillet; `edit/CommandSearchBox.jsx`): it lists the viewer's
  commands only, ⌘K stays Studio's find, and AI mode leaves S to the viewer's strip. CAD mode reads
  the part once, quietly, after the model opens, so the full workspace opens on it at once
  (`useEditMode`). A pick in the workspace (a face or an edge on the model, a feature the person
  pressed in the design tree, a sketch picked on the model) with no command open
  offers a small bar beside it (`edit/EditSelectionBar.jsx`, `selectionBar.js`): Quick Edit and
  Edit (Edit Feature, or Edit Sketch; a face has none until the engine says which feature made it).
  A feature a command's OK selected is not a pick, or the bar would stand over the part all the
  while it is worked on. Quick Edit is the same box in both modes: AI mode opens it on any pick, as
  Jake's viewer does, and CAD mode, where a pick is mostly for a command, once the bar's Quick Edit
  asks for it (`useAsked`, the shell's `quickEditAsked`). There the bar gives way to the box; Escape,
  the box's X or a send puts it away, and a written note keeps it open whatever is picked. A feature goes as a
  `text-range` reference to its statement in its script (all its lines, where the engine read the
  statement whole), with a chip named as the design tree names it ("Hole (6)"), the chip's X letting
  go of the pick (`featureAsk.jsx`; the script's absolute path is the engine's `root` with the
  feature's `file`). A face's chip says the feature that made it, "Hole (6) · face 12", where the
  engine does (`cad/edit/face_features.py`: the first feature with a face on the same surface
  that overlaps it; `edit/faceChips.js`), on a part, while the model on screen is the one the engine
  read; any other face keeps its label. Marks drawn on a face go to the agent as shapes in that
  face's own coordinates, in the part's units (`kit/tools/annotate/faceShapes.js`: a mark on one
  face alone, flat on it and all of it over the part; any other stays with the picture and the faces
  it touches; a shape said as what it is on the face, so a rectangle drawn on a face slanted to the
  view is the polygon of its four corners there), as a text part after the references, in every way
  Quick Edit goes.
- **Edit a part in SolidCraft.** With CAD tools shown, a supported script-backed part opens
  directly in SolidCraft's own browser, timeline and modeling controls. Native edits regenerate
  immediately; validated source changes, exports and a hidden summary for the next agent turn
  follow in the background. Script changes from the agent or Versions reload the native history.
  A single prewarmed runtime stays alive across tabs; returning from Overview to the same part
  preserves its camera and undo history. Switching to another part imports that part's history.
  Hide CAD tools keeps the part in SolidCraft without its toolbars. Design, Assemble, Drawing and
  Render sit above the canvas; a part opens in the one its content or the agent's last work calls
  for. A part SolidCraft can't open, and any file it can't show, uses Studio's own viewer.
  The agent's skills and tools stay text-to-cad's own. `STUDIO_SOLIDCRAFT=1`, when Studio starts or
  its plugin is laid out, adds SolidCraft's: `studio-workspace-skills/`, a note in the drawing and
  render skills, and the three tools they call.
  The tools every view has (Select and what it picks, Draw, Measure, Hide panel, Display, Preview)
  are on the viewer's own strip at the top centre of the view, in SolidCraft too, where Draw is the
  viewer's drawing tools (`script-editor/src/ToolStrip.jsx`, `Markup.jsx`). The row above the view
  holds only the tools of that kind of file, and Search commands at its right end.
  The canvas stays in use while the script rebuilds the part. The new design is worked out in a
  second copy of SolidCraft in a worker (`script-editor/src/evaluator.ts`) and takes the old one's
  place between edits. An edit made meanwhile is joined to it (`mergeNative.ts`); where the two
  changed the same thing, both are kept and the person chooses.
  A script's motions play on the model from the viewer's play bar (`PlayBar.jsx`, `player.ts`) as
  SolidCraft poses that never change the part.
  Picking a face, an edge or a feature shows its sizes on the model (`QuickEdit.tsx`); clicking one
  and typing changes it there and in the script. One the script works out by a formula is shown but
  not changed here, because that would change some other size.
  A part that is still opening shows a picture of how it was last left (`lastPicture.ts`), kept only
  in Studio's own storage on this computer, for the last 40 parts.
- **The underlying Text2CAD workspace.** The viewer still provides its manual
  workspace, and the script stays its source: text-to-cad's own viewer is laid out as a CAD tool,
  with the toolbar across the top, the design tree docked at the left (the part's Equations, its
  features numbered as SolidWorks numbers them, and the selected feature's inputs, each with the
  formula behind it), and the feature's dimensions drawn on the
  model, each changed by a double-click. A change rewrites one number in the script, as it was
  written, and rebuilds every part that uses the file, so the model reloads as any rebuild does; a
  value made of several sizes asks which to change, and a file changed since it was read is refused.
  The view's own tools (Select, Measure, Section View, Exploded View) stay on its strip, in CAD mode
  as in AI, as SolidWorks keeps them on its Heads-up View toolbar, drawn in CAD mode in the
  toolbar's icons (`EFFECT_ICONS` in `xbf/edit/cadIcons.jsx`); the toolbar holds the modeling.
  The toolbar's Create and Modify groups (Hole, Pattern, Mirror; Fillet, Chamfer, Shell) open a
  dialog at the model view's top left, beside the design tree, as SolidWorks' PropertyManager does:
  what the command acts on (the edges or faces selected on the model, Select turned to them as it
  opens; for Mirror and Pattern, the feature picked in the design tree, or the whole body), its
  inputs in the part's units, and OK, Apply and Cancel at its foot. OK writes one line of build123d
  after the statement that makes the part's body, its faces and edges written as build123d's own
  selectors by where they are, never their numbers (the top face's outer edges:
  `tray.faces().sort_by(bd.Axis.Z)[-1].outer_wire().edges()`), and the line reads back as a new
  feature, selected, with its inputs to change like any other; a line that does not run, or picks
  something other than the selection, is not written. Undo takes a command's line back. A custom feature (`@feature` from `cad.build123d`, Onshape's FeatureScript for build123d) reads as one
  row by its own name, whatever it makes inside. Edit Feature opens its own dialog, built from its declared
  parameters (numbers with units, check boxes, choices, faces or edges picked on the model, in groups), the
  Features tab's Custom menu (and S) offers each feature the project declares, then Studio's standard
  ones (Bolt Circle, Vent Slots, Clearance Hole and Heat-set Insert Boss, sized from ISO 273 and
  CNC Kitchen's insert table, in `cad.build123d.standard_features`), and a value outside a
  parameter's bounds is refused in the feature's own words with that parameter marked
  ([Custom features and implicits](docs/internals/custom-features-and-implicits.md)). The agent
  hears of each change with the next message (a Hand edit note queued in the composer), never by a
  message of its own. Edit Feature reopens a feature's dialog, Suppress sets one aside, and the
  rollback bar (dragged in the design tree, or put under a feature by Rollback) shows the part as it was above a feature, new features going in there. An assembly
  places its parts, so its toolbar has Assembly and Evaluate only, and its part commands are found by S,
  dimmed: isolate a part (double-click it in the design tree, or Isolate to edit) and the part opens on its own,
  in a tab of its own when the assembly is a project file's tab (`studio/open-file`, a plugin view's
  request to open a file beside the thread). The engine is
  `text-to-cad/packages/cad/src/cad/edit/` (a tracer that runs the script with every number
  remembering where it is written, in a process of its own, behind the viewer's `/api/v1/local/edit/*`
  routes, and `commands.py`, which matches a selection to the part by its geometry and writes a
  command's line); the frame is `text-to-cad/packages/ui/src/renderers/xbf/edit/`. The CAD skill's
  `references/edit-mode.md` tells the agent how to write parts that edit well.
- **Hide CAD tools.** Hide CAD tools on Studio's bar (Show CAD tools
  once hidden; `workbench/CadToolsButton.tsx`) puts them away: the viewer's ai layout, text-to-cad's
  view exactly as it ships, where a selection opens Quick Edit. Either way a selection goes to the
  agent. One choice for the person, across projects, kept on this device (`studio:simple-view`,
  "1" hidden), shown where none was stored (`workbench/simpleView.ts`); New part and Start a part by
  hand show them. A double-click on a face with them hidden shows them; one on empty space hides
  nothing. The workspace stands
  over the view, one 150 ms fade (none with reduced motion), and the design tree is a column docked
  at the view's left: the canvas starts at its hairline, so the switch is a plain resize of the canvas
  and the camera stays where it was. The viewer says what its part allows (`studio/notifications/edit-state`, to
  a host offering `studioEditState`): a STEP with no part script has one layout, so no toggle shows,
  and a command, sketch or pick open, or a change saving, holds the toggle until it is finished or
  cancelled; a view that closes or opens another file forgets it (`workbench/viewerEditState.ts`). A
  viewer that never sends `edit-state` (one older than its Studio) hides the switch, which is fine
  while Studio and its viewer ship together. The part tabs run along the panel's bottom. The viewer
  takes the layout from its host context (`studio/editLayout`) and then shows no switch of its own;
  elsewhere its navbar keeps the switch, as Manual and AI. The viewer asks for a layout too, with
  `studio/request/edit-layout`, to a host offering `studioEditLayout` (`doubleClickLayout`): in AI a
  double-click on a face steps into CAD on its feature, a plain STEP with no part script or an
  assembly keeps Normal To, and in CAD a double-click on empty space with nothing open goes back to
  AI. In the full workspace, what a command uses is plain: a sketch is picked on the model or in the
  design tree and shaded in the selection blue with its name, an extrude is previewed in amber (a
  cut in red, starting into the part), and a command's dialog floats in a card of its own at the
  model view's top left, beside the design tree, with OK, Apply and Cancel at its foot. One
  generator draws every CAD icon of the workspace, the toolbar's, the design tree's
  and the sketch tools' (`packages/ui/scripts/nx-icons.py`, which writes
  `src/lib/nxIcons.generated.jsx`; a test fails when the committed module is not what it writes);
  chevrons, spinners, close, the amber warning and the sketch overlay's check and cross stay
  lucide's. What edit mode is busy with (reading the part, rolling back, rebuilding) shows with a
  spinner and a line along the toolbar's foot. A rollback step moves the bar at once and, the files
  unchanged, does not run the part again. A hole goes where its face is clicked (a slanted face
  too), a sketch can go on a plane at an Offset distance, a linear pattern takes its direction (X, Y
  or Z) from an edge picked on the model and a circular one its axis from a round face or a straight
  edge, an extrude can end Up To Surface or Up To Vertex, and a revolve and a drafted extrude are
  previewed as they will be made. In a sketch, Convert Entities brings the model's edges in, held On
  Edge so they follow the part as it changes.
- **SolidCraft runtime.** This editor uses the OCCT adapter from SolidCraft's
  `occt-naming-fix` branch. With the OCCT C API shim in `OCCT_CAPI_LIB_DIR`, build there with
  `cargo build --locked -j 2 -p solidcraft-cli -p solidcraft-kernel --bin solidcraft-cli --features solidcraft-kernel/backend-occt`.
  Copy `target/debug/solidcraft-cli` to `~/.local/share/studio/solidcraft-occt/` and on Mac put
  `libocct_capi.dylib` and its matching OCCT libraries in `lib/` beside it.
  Record the SolidCraft commit in `revision` beside the CLI. The editor's own look (Studio's font,
  the Browser's colour and blur, the menu icons) is the `studio-look` branch of
  `amywork777/solidcraft`. It adds that to `occt-naming-fix`, and three calls Studio makes: one
  draws a part from the CAD service's mesh while its design is worked out, one says where each
  part of an assembly stands, and one takes the assembly apart the way Studio does. Check it out beside Studio and
  run `scripts/studio-solidcraft-web.sh ~/Desktop/Code/solidcraft-studio-look` with the Rust target
  `wasm32-unknown-unknown` and the wasm-bindgen CLI version in SolidCraft's Cargo.lock
  (0.2.129 for this revision). Use a complete checkout including the vendored egui fonts
  and shaders and all files listed in the crates' package-inputs.txt. Restart Studio.
  The app-only MCP server (`scripts/studio_solidcraft.py`) checks the native CLI's OCCT
  route and serves the compressed local editor in bounded chunks. The native CLI compiles traced script operations into disposable native sketch and feature
  history. The web editor displays that history with SolidCraft's own browser, timeline and
  on-model dimension controls; Studio adds no Dimensions or Script panel. Source bindings map
  native numeric changes through hash-checked, validated source edits. Explicit sketch dimensions
  can share Python inputs across constraints, including values used inside loops and expressions
  the tracer can invert unambiguously. Acknowledgment restores derived native expressions against
  the exact saved document revision. A native Parameters dialog syncs after Apply and leaves the
  source unchanged on Cancel. Each transaction refreshes the target script's tracer context,
  including after switching parts. Native edits do not wait
  for OCCT export generation or replace the displayed native document. Background failures and
  unsupported geometry drift are logged; the native preview is retained. Sending an agent turn
  or exporting waits for supported native changes to reach the script, and fails rather than
  using stale source or exports.

  Supported writeback includes bounded line/circle/arc sketches and constraints, distance
  extrudes/cuts/joins, plain holes, fillets, chamfers, new sketch/extrude operations, full revolves,
  one-sided partial revolves of polygonal profiles wholly on one side of their axis, supported
  rectangular/circular patterns, bounded dependent hole/fillet/chamfer deletion/reordering, and single-body healed
  Delete Face when OCCT confirms the source result matches. Structural insertion currently needs
  a function returning a named body variable. New sketches can use offset planes or a uniquely
  matched planar source face. Ambiguous face matches, curved faces and changes to a face's normal
  require a new attachment. Curved partial revolves, symmetric/two-sided sweeps,
  arbitrary dependent history changes, lofts and sweeps do not round-trip. History changes preserve
  exclusive selector bundles and finishing aliases, and must match the native OCCT geometry before
  source is written. Shared selectors and arbitrary helper/control-flow dependencies are refused.
  Ambiguous topology, combined unsupported edits and stale source are refused. A bounded session
  journal supports exact structural undo/redo; agent edits invalidate it, and it is not saved
  across process restarts.

  Native drawing definitions persist in a sibling `.solidcraft.json` project document with
  source hashes and atomic revision checks. This metadata file owns no geometry. Source-owned native
  assemblies retain component histories, shared instances, placements, grounding and copies of existing
  definitions in executable Python. Rigid, revolute, slider, cylindrical, pin-slot, planar and
  ball frame joints and uniquely mapped planar face mates persist and follow source dimension
  changes. New component definitions can serialize multiple sketch/extrude joins and cuts with
  expressions that reference source-owned component parameters. Nested/imported definitions, picked
  cylindrical/edge attachments, existing `cad.mates` syntax and closed constraint loops remain
  unsupported. Specialty workspace state is not yet serialized. Existing regular
  same-stem STEP/STL/3MF exports regenerate after source changes; missing formats or differently
  named outputs are not created automatically. Explicit tab/project exports await the latest
  build and older file writers cannot overwrite newer generations.

  The OCCT CLI remains the build and validation route; the current WASM viewport uses SMLib.
  Native document caches are derived from the source, compiler and runtime identity. Three evaluated
  documents remain resident for part switches. Same-runtime native snapshots are disposable, bounded
  IndexedDB caches; source hashes, workspace revision, scope and runtime changes invalidate them.
  Desktop runtime assets use a narrowly scoped, content-versioned public asset protocol, while web
  clients retain scoped MCP delivery. On macOS Electron, the native editor defaults to its supported
  WebGL renderer to avoid a measured WebGPU first-paint stall; explicit renderer overrides remain
  available. WebGL uses 1× MSAA and lacks WebGPU compute/render capabilities. The kernel prewarms
  on authenticated app startup. The web
  client's sandbox permits WASM only through explicit plugin metadata; its origin remains opaque.

- **Setup, as a CAD tool shows it.** Under the project's name, its units, material (from a library
  of common grades, or any name typed), process and quantity. Picking a value sends the request
  to the chat ("Change the project's material to PETG."); the agent changes the project's
  `project.json`, which it is told about and may edit, says what the change means for the parts,
  and waits. A folder in no project yet is set up in place. What the project is for and must meet
  is the brief behind Brief.

- **Point, then ask.** What the viewer adds to the chat (Quick Edit's references, a picture of the
  view) lands in the composer, to read and edit before it goes. The viewer is then told the
  context was taken, so the next addition carries only what is new.
- **Mark up anything you can see.** One rule for every file, by what it is:

  | What it is                                       | Opens in           | Moving around                              | Marking up                 |
  | ------------------------------------------------ | ------------------ | ------------------------------------------ | -------------------------- |
  | 3D: parts, assemblies, meshes, results           | the CAD view       | orbit, zoom                                | Pencil, Shapes, Quick Edit |
  | Pages and pictures: every PDF, PNG/JPG/WebP, DXF | the CAD view, flat | scrolls like a PDF; pinch or ⌘-wheel zooms | Pencil, Shapes, Quick Edit |
  | Words: Markdown, parts lists, G-code             | a document         | scrolls                                    | none                       |

  Quick Edit sits on the right, beside what it marks, in every view and at every width; it docks
  at the bottom only on a phone. Pages and pictures are text-to-cad's picture renderer on the flat
  view a DXF uses: an upright page or a stack of them opens at its width with its top in view, a
  landscape sheet opens whole. Quick Edit sends the note with the view itself as a picture, marks
  and all, since nothing draws a PDF again from a snapshot.

- **The Toolbox.** Down the right of the workspace, in AI and in CAD, it is the one place for what
  a part can have done to it: Evaluate, Manufacture and Document, a tab each like SolidWorks'
  CommandManager (the tab left open is remembered on this device), three equal tiles of the
  group's icon (in its jobs' color) over its name, as the CAD toolbar's
  buttons are, each with a line on what it is
  for (`GROUP_PURPOSES`) over its sections, each tool a row (`ToolboxJobs.tsx`; Amy, 2026-11-26:
  clear how each tool works): its icon, its name over what it makes, its star and Run. A press on
  its name opens how it works under it: its example result (its Library cover, drawn from the
  examples' own files), what it works on, what you give it, what you get and what it needs, and
  what Run asks the AI agent, word for word, for the part in front.
  Manufacture keeps four sections, not one per process (3D printing, machining and molding, sheet
  metal and cutting, files and off-the-shelf parts), so no heading holds a lone tile that repeats
  it. Every job is a row like every other: within a tab
  nothing is folded away (Amy, 11/04: every skill weighs the same; 11/05: tabs, not one long list). It is
  a popup under the title bar's right button, the Toolbox's one way in (Amy, 11/18: one button, not
  one per group; the sidebar's Toolbox row and the chat's More tools open the same popup in a project,
  and the Toolbox page, with its Browse, elsewhere), opening on the tab used last: it takes none of the panel, so the model keeps all
  of it. The button opens it, with the panel if that is shut, and shuts it (`toolboxOpen.ts`), as
  do Escape and a press anywhere but the model; a press on the model leaves it open, so its tiles follow
  the part picked there (`ToolboxPopup.tsx`), and a Run shuts it as it starts the job. Every job the
  enabled skills can do is there whatever file is in front (Amy, 11/09: all of them at once, a
  board's too): one that does not fit that file keeps its row, dimmed as NX greys a command out,
  its Run dimmed and its line saying what it works on (`toolboxWorksOn`); with no file yet, every row does.
  Where the project holds nothing the job works on and New makes it (`toolboxStart`: a board's
  jobs in a project with no board, an assembly's in one with only parts), the dimmed tile still
  takes a press and opens New on that start (Amy, 11/09: New and the Toolbox linked where a job
  has nothing to work on yet). The jobs:
  simulations, fit, motion and mass; each way of making it (the project's own first: printing,
  CNC with G-code, sheet metal, cutting, molding, boards), buying standard parts and the files to
  export (STEP, STL and 3MF); drawings, instructions, pictures, reports and robot descriptions.
  Each job says in a line what it makes. A group's everyday sections come first and the rest
  after; Cmd+K finds any job too. Each group ends in What each makes…, which opens the library
  at that group's document types. Each job needs its text-to-cad skill
  (`components/workbench/hardwareActions.ts`) and sends the job, naming the part, to the chat, as
  New's Create does: each prompt asks for what it needs (the loads, the machine), so nothing waits
  on a second press. The composer's / menu offers Studio's own commands in plain words and the
  skills, not the agent's coding commands.
- **Each job is a skill of its own.** Every job of a text-to-cad skill that does more than one
  (CAD's checks and exports, and PCB's checks and files) is also a skill, named by its job's id,
  so it can be called in
  the chat (`$fdm`, `$export`, `$board-fab`) and has its own cover on the Toolbox page, on its menu's
  shelf with the cover of the document it makes (Amy, 11/09: more skills, each triggered on its
  own). Each only hands off: it asks for its job as the tile does and sends the agent to the
  text-to-cad skill that does it. A tile says what it needs before its first use, where every job
  behind it needs the same thing (`entryNeeds`: "Needs OrcaSlicer installed.", "Downloads its board
  tools on first use, about 100 MB."). Its files, `studio-job-skills/`, are written from the jobs
  (`components/workbench/jobSkills.ts`; `STUDIO_WRITE_JOB_SKILLS=1` on `jobSkills.test.ts` writes
  them again after a job changes) and join text-to-cad's skills where Studio lays out its plugin,
  in dev (`TEXT_TO_CAD_DEV=1`) and in the app (`scripts/studio_job_skills.py`), never inside
  `text-to-cad/`. A job skill can carry files beside its SKILL.md (a job's `files`): `$pmi` carries
  ISO 286-1's limits for holes and shafts c to u, IT4 to IT13, up to 500 mm (`isoFits.ts`, checked
  against two published tables) in the `fits.py` that reads them (a `.py`, which the formatter
  leaves as written), and its
  description has the agent take it up whenever a fit is asked for ("H7 on this bore"), on a
  drawing's `fit=` callout or as PMI, so every limit is read off the standard, never from memory.
  Fits have no tile of their own (Amy, 11/25): they are part of drawing and PMI work.
- **Three kinds, and work done on them.** What is designed is CAD, Electronics or Documents, and
  New offers those. FEA and CAM are not kinds of design but work done on one, for parts and boards
  alike, so what Evaluate, Manufacture and Document make (analysis, manufacturing files,
  drawings) belongs to the part it was made from, as a CAD system keeps a study or a toolpath with
  its part. Each kind has one icon wherever it shows: the sidebar, New, the Overview's modules and
  badges, the Toolbox, the quick find and the chat's change chips
  (`components/workbench/kinds.ts`), in one quiet grey on anything you act on: those screens hold
  one accent, the brand blue, and red, amber and green say how a check went. Where files of
  different formats sit together (tabs, file lists, Find, the chat's chips) a file's small mark
  takes a muted hue of its kind (`fileTint`), the icon alone. The CAD ribbon's, tree's and
  timeline's icons are solid pictures in the one blue on darker panels of their own
  (`--cad-ws-panel`), each command a silhouette of its own, and blue shows on the pressed
  command; the rollback bar is grey too, blue only while dragged or focused.
- **Start from a part.** A new thread offers jobs for the project's most recently used parts,
  boards and studies, each kind of job once (a making check, a strength, fit or mass check, a
  document, a way to make it), from the same jobs the Toolbox has;
  a pick goes into the composer to edit before sending (`starterJobs.ts`).
- **A checkout's working copy.** `TEXT_TO_CAD_DEV=1 vpr studio:desktop` runs the checkout's own
  CAD tools instead of the release, so branch work (FEA, CAM, KiCad) reaches Studio: the launcher
  lays out the development plugin as the app's is, its server and Studio's `cad` command on the
  checkout's `.venv` (`scripts/studio-dev-plugin.py`), and keeps its state in
  `~/.text-to-cad-studio-dev`. The checkout needs its `.venv` (`uv sync`, with the `fea` group),
  `npm ci` and `scripts/bundle/bundle.sh`.

A new T3 Code merges in cleanly because Studio adds files rather than editing T3's: an edit to an
upstream file is a seam of a line or a few. Keep it that way: new behaviour goes in new files, and a T3 string or style is changed through `brand/`,
not in place.

## Who the engineering interface is for (Amy, 2026-10-15)

Mechanical engineers who design in SolidWorks, Creo, NX, Fusion or Onshape today, or sketch and
hand the CAD to someone else. Studio is meant to replace that CAD, not sit beside it. What would
prove it: a real product made only in Studio and shipped; a handful of working engineers using it
for a week on their own parts; the same part done in SolidWorks and in Studio, compared.

- **What it owns.** Idea to first model, will-it-make checks, changes from feedback, and the
  documents a shop gets.
- **The unit is a product.** Its parts, assemblies, checks, documents and history together.
  Opening one shows the model with the chat docked, each part's checks, what changed lately and
  the open issues.
- **Steering.** Click a face and ask, mark up a picture, or say it. Exact values are said in chat
  ("make that hole 6.35"), not typed into a table. The code behind a part is there on request,
  one click away.
- **Trust.** A hand check beside every simulation, a source for every number and a list of the
  guesses, the assumptions up front, and a track record: test results logged against a revision,
  a supplier's notes and quotes, and photos of the made part come back in and are compared with
  the model.
- **A failed check.** The agent proposes the fix it recommends, with what it expects it to give,
  as a choice the engineer picks in one click, and waits; it does not change the part on its own.
- **People.** One engineer, a small team editing the same product, and suppliers who see the
  released files and send back notes.
