# Runboard

A small dashboard for the GitHub Actions of all your repos. It runs on your own computer and only reads.

## Use it

Needs the [GitHub CLI](https://cli.github.com), signed in once with `gh auth login`.

### As a Mac app

Needs Node 24 or newer and Apple’s command line tools (`xcode-select --install`) to build, not to run.

```sh
npm run app     # makes dist/Runboard.app
```

Drag it to Applications. After a change to the code, quit it, build and drag again. Closing the window leaves an icon in the menu bar that shows how many repos are failing; Cmd-Q quits.

### In a browser

```sh
npm start       # then open http://localhost:4747
```

There is nothing to install for this but Node. `PORT` changes the port. To use a token instead of `gh`, set `GITHUB_TOKEN`; a fine-grained one needs read access to Actions and Metadata.

## What it shows

- **Repos**, failing ones first. Pick one to see only its runs.
- **Latest runs**, the 60 newest, as a graph: a line for each repo, a point for each run. A branch’s line joins its repo’s line at the next older run there. That shows the order of runs, not where the branch was made in git.
- **Workflows**, with each one’s latest result and its last 12 runs. Click anything to open it on GitHub.
- It refreshes every minute while it can be seen, and the tab title counts failing repos.

How a result is chosen:

- The default branch decides, so a broken feature branch does not turn a repo red. A workflow that has not run there uses its other branches.
- A cancelled or skipped run does not hide the result before it.
- Archived repos, and deleted or disabled workflows, are left out.
- Only a repo’s 50 newest runs are read, so a workflow that last ran before those is missing.
- Eight repos get a line colour each; any after that are grey.

## Decisions

- **On your computer, not hosted.** It shows private repos; run locally it needs no sign-in page and stores no token. There is no deploy.
- **The Mac app is a small Swift shell around the same page and server**, with Node copied inside. That makes it about 130 MB, but there is one version of the code. Go and Rust would be smaller and mean rewriting the server; Electron would add a whole browser.
- **The app is signed for the Mac that builds it only.** Another Mac would block it at first, as there is no Apple developer account behind it.
- **Dark only.** The line colours are chosen for that background.
- **No build step for the page and server, and no runtime packages.** Node runs the TypeScript directly, and the page is plain JavaScript, type-checked. The packages listed are for checks only.

## Work on it

`npm install`, then `npm run check` runs types, lint and tests. GitHub runs those on every push and also builds the Mac app. How it is built: [docs/architecture](docs/architecture/README.md).
