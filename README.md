# Runboard

The GitHub Actions of all your repos in one place. It only reads. There are two versions with the same page:

- **The app**, for Mac, Windows and Linux.
- **The web version**, which runs on your own computer with `npm start` and opens in your browser.

## Install the app

Get it from [Releases](https://github.com/johnlimed/github_dashboard/releases): the `.dmg` for a Mac, the `-setup.exe` for Windows, the `.AppImage` or `.deb` for Linux.

The downloads are not signed with a paid certificate, so your computer warns you the first time:

- **Mac:** open Runboard once, then go to System Settings, Privacy & Security, and choose Open Anyway. After an update, macOS may also ask whether Runboard can use its saved login.
- **Windows:** choose More info, then Run anyway.

Then sign in: Runboard shows a code, you enter it on GitHub, and you choose which repos it can see.

## Run the web version

Needs Node 24 or newer.

```sh
npm install     # once
npm start       # then open http://localhost:4747
```

Sign in with a code as in the app. If the [GitHub CLI](https://cli.github.com) is signed in on this computer, or `GITHUB_TOKEN` is set, you can choose **Use this computer’s GitHub login** instead. That needs no code and shows every repo you can read. `PORT` changes the port.

## What it shows

- **Repos**, failing ones first. Pick one to see only its runs.
- **Latest runs**, the 60 newest, as a graph: a line for each repo, a point for each run. A branch’s line joins its repo’s line at the next older run there. That shows the order of runs, not where the branch was made in git.
- **Workflows**, with each one’s latest result and its last 12 runs. Click anything to open it on GitHub.

It refreshes every minute. Closing the app’s window leaves an icon in the menu bar or tray that says how many repos are failing. In a browser, the tab’s title says it, and a hidden tab waits until you come back.

How a result is chosen:

- The default branch decides, so a broken feature branch does not turn a repo red. A workflow that has not run there uses its other branches.
- A cancelled or skipped run does not hide the result before it.
- Archived repos, and deleted or disabled workflows, are left out.
- Only a repo’s 50 newest runs are read, so a workflow that last ran before those is missing.
- Eight repos get a line colour each; any after that are grey.

## Privacy

Runboard talks only to GitHub. It has no server and collects nothing. It can read the Actions runs and names of the repos you choose, not their code. The app keeps your login in your computer’s own password store. The web version keeps it in `~/.config/runboard/login.json`, which only your user can read; with this computer’s own login it saves only that you chose it. Sign out deletes either one. To take its access away completely, remove Runboard under Settings, Applications on GitHub.

## Connect it to GitHub (once, for whoever publishes it)

Sign-in needs Runboard registered as a GitHub App. It is free.

1. Open [github.com/settings/apps/new](https://github.com/settings/apps/new). Give it a name and this repo’s address as the homepage.
2. Tick **Enable Device Flow** and leave **Expire user authorization tokens** ticked.
3. Under Webhook, untick **Active**.
4. Under Repository permissions, set **Actions** to **Read-only**. Metadata is added by itself.
5. Under “Where can this GitHub App be installed?”, choose **Any account**. Create it.
6. Put its Client ID, and the last part of its public link (`github.com/apps/…`), in `github-app.json`. Both are public. Do not make a client secret; Runboard does not use one.

## Release

Raise the version in `package.json`, push, then run the **Release** workflow under Actions. It builds every download into a draft release. Try it, then publish the draft.

## Work on it

The web version needs only Node. The app also needs [Rust](https://rustup.rs) and [Tauri’s system packages](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm start       # the web version
npm run dev     # opens the app
npm run app     # builds it, in src-tauri/target/release/bundle
npm run check   # what GitHub checks on every push
```

How it is built: [docs/architecture](docs/architecture/README.md).

## Decisions

- **Tauri** uses the web view each system already has, so downloads stay small, and one version of the code covers all three. It replaced a Mac-only Swift app that carried Node inside.
- **A GitHub App, not an OAuth app.** An OAuth app could only read private runs with full access to private repos. A GitHub App asks for read-only Actions, on the repos each person chooses.
- **Sign-in by code (device flow)** needs no server and no secret in the download.
- **Two versions, one page.** The page asks for the same few commands in both. Rust answers them in the app, and a small Node server does in the web version, so the sign-in rules exist twice (`src-tauri/src/auth.rs` and `server/auth.ts`) and change together.
- **The web version is not hosted.** It would then need a server that holds other people’s logins.
- **The page never holds the login.** Rust or the local server adds it to each request, and only sends the few kinds of request the dashboard makes.
- **Dark only.** The line colours are chosen for that background.
