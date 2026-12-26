# Studio

Studio is a CAD app for mechanical engineers where an agent designs the part with you. You
describe a bracket, an enclosure or a sheet-metal part. The agent writes it as code with
[text-to-cad](https://github.com/earthtojake/text-to-cad), and the 3D model, drawings, strength
check and versions sit beside the chat. You can also edit the model by hand.

text-to-cad is the `text-to-cad/` submodule, and as it updates, Studio updates. Studio is MIT
licensed.

- **Download for Mac or Windows:** [texttocad.studio](https://texttocad.studio)
- **Build and run it from source:** [STUDIO.md](STUDIO.md)
- **The rules every change keeps:** [Studio's laws](AGENTS.md#studios-laws)

## How the code is organized

Studio is three codebases, kept apart so that each one's updates merge in cleanly and it stays
plain whose code is whose:

- **T3 Code**, the app Studio is built on, merged in from
  [pingdotgg/t3code](https://github.com/pingdotgg/t3code). Studio changes as little of it as it
  can. Where it has to, the change is the smallest hook that calls Studio's own code, and every T3
  Code file Studio changes or removes is listed in
  [`scripts/studio-t3-edits.txt`](scripts/studio-t3-edits.txt). CI fails when the list and the code
  disagree.
- **Studio's own code**, in folders of its own:
  - `apps/web/src/components/workbench`: the CAD workspace beside the chat (the model view, edit
    mode, drawings, versions, the Toolbox, Home).
  - `apps/server/src/studio`: projects, examples, Sync and backups, and how Claude and Codex run
    inside Studio.
  - `apps/desktop/src/studio`: the Mac and Windows app's start: Studio's own folder, its own CAD
    tools and engine, and what it hides of T3 Code.
  - `studio-job-skills/` and `studio-plugins/`: the job skills (`$fdm`, `$cnc` and the rest) and
    Studio's own plugins.
  - `studio-sample/`: the example projects.
  - `infra/usage`: the receiver for the anonymous usage counts below.
  - `scripts/studio-*`: building, checking and releasing the app.
- **text-to-cad**, Jake's CAD tools, as the `text-to-cad/` submodule. It points at `studio-base`
  on [Studio's fork](https://github.com/amywork777/text-to-cad-upstream): Jake's releases with
  Studio's changes on top, such as edit mode and the viewer's look. The fork lists the files of
  Jake's that those changes touch in `scripts/studio-jake-edits.txt`.

The app ships its own copy of the CAD tools at that version. It never uses or changes a
text-to-cad installed on the same computer, and keeps all of the tools' data in its own folder,
`~/.text-to-cad-studio`.

[STUDIO.md](STUDIO.md#text-to-cad-studio) says where each kind of change goes.

## Usage data

The app counts which features get used, anonymously, so we can see what works: chats started,
turns finished (provider, model, token counts, how long), projects made from a starter, and CAD
actions such as opening a model, a hand edit, changing a size or comparing versions. It never
sends your prompts, file names or designs. It works the way text-to-cad's own counts do: it is on
once the first launch has told you, nothing counted before that is sent, and **Turn off** on that notice or
**Settings → About → Share usage data** turns it off and deletes what was sent. A no you gave before stays a no. Setting `DO_NOT_TRACK=1` turns it off for the whole machine, and a
CI run (`CI` set) sends nothing. Counts go under a random install id to Studio's own receiver,
[`infra/usage`](infra/usage/README.md), which refuses anything outside this list and keeps the
rest in Studio's own database, not an analytics service; a build sends nothing unless it was made with the receiver's address, so a copy
you build yourself sends nothing. [`StudioAnalytics.ts`](apps/server/src/telemetry/StudioAnalytics.ts)
sends them, and this is every event it can send (tests fail when the code, the receiver and this
list differ):

- `client.connected`, `client.thread.started` (with the kind of AI it starts with: Claude, Codex and
  the rest), `client.turn.requested`
- `provider.turn.completed`
- `provider.turn.failed`: a turn that failed, with the kind of AI and why, as one word from Studio's
  own list (a usage limit, not signed in, the service down, a lost connection and the like), never
  the AI's own message
- `chatgpt.auth.started`, `chatgpt.auth.completed`, `chatgpt.transfer.started`,
  `chatgpt.transfer.completed`
- `claude.signed_in`: Claude went from signed out to signed in (a launch that finds it already
  signed in is not counted)
- `studio.updated`: a launch of another release than the one that ran last, with both versions
- `studio.skill.used`: a skill or job a message asked for, from a Toolbox tile, a job menu or typed
  by name (`$fdm`), named from Studio's own list of jobs and text-to-cad's skills, so a skill you
  added yourself is never named
- `studio.project.created` (by its starter, and whether it was made, imported, restored from a
  backup or copied), `studio.project.trashed`, `studio.project.restored`, `studio.project.deleted`
- `studio.sync.sent` (sent, nothing new to send, or failed), `studio.sync.restored` (a backup
  brought back, or failed), `studio.github.connected`
- `cad.model.opened`, `cad.hand_edit`, `cad.size.changed`, `cad.size.added`,
  `cad.versions.compared`, `cad.version.restored`
- `cad.action.failed`: one of those the CAD tools refused or could not do, named by which it was

At most 30 of any one event are sent in an hour, and a model counts as opened once each launch,
however often its view opens it again, so the counts say how much was used, not how busy a view
was.

With each batch go the app's version, the platform (Mac or Windows), the chip type and the mode
(desktop app or browser), and each event has a random id of its own and the time it was counted.
The receiver adds the country the request came from and keeps no address. What an event may carry
beside its name is listed in [`infra/usage/src/events.mjs`](infra/usage/src/events.mjs).

Apart from these counts and its check for a newer Studio (on GitHub), the app makes a few plain
downloads, and no id goes with any of them: the list of AI models from
[T3 Code](https://github.com/pingdotgg/t3code) on GitHub (at most once an hour),
[LiteLLM](https://github.com/BerriAI/litellm)'s price table on GitHub (it prices the code tools'
usage page), and from Google the icon of a public site that an answer links to or the preview
opens, which tells Google that site's name and never the page.
When you ask the agent for a bought part, the words it searches go to Jake's [step.parts](https://www.step.parts) service.

## Studio Pro

Studio works with your own Claude or Codex sign-in for free. Studio Pro (Starter at $20 a month, or Pro
at $60 a month) includes the AI instead, so you don't pay for a Claude subscription too:
choose **Upgrade** on the welcome screen or in Settings → AI agents → Claude, pay in your browser, and
Studio signs in by itself. Claude is the model it starts on, and GPT-6.2 Astra is in the same model
list. With Pro on, your chats (with any pictures or drawings you attach) go through Studio Pro's
server, [`infra/pro`](infra/pro/README.md), and OpenRouter to the model you chose. The server keeps
only how much AI each account used and what it cost, never what was said. Each plan buys
its price in AI a month (Starter $20, Pro $60), refilled a week's share every Monday (about $4.62 and
$13.85); past it, Claude asks you to wait for Monday or sign in with your own Claude.
Past the week's AI, **Add AI** buys more ($10, $25 or $50, used only once the week's runs out), or **use your own API key** (Anthropic or OpenRouter) in the upgrade dialog for no Studio limit, billed by that provider and never through Studio's server. **Stop using it** in the same places puts Claude back on your own sign-in.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a change request. Changes to the CAD tools go
to [text-to-cad](https://github.com/earthtojake/text-to-cad); changes to the app come here.

## Credits

Studio is built on [text-to-cad](https://github.com/earthtojake/text-to-cad) and
[T3 Code](https://github.com/pingdotgg/t3code).
