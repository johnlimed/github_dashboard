# GitHub Dashboard

A small dashboard for the GitHub Actions of all your repos. It runs on your own computer and only reads.

## Use it

Needs Node 24 or newer and the [GitHub CLI](https://cli.github.com).

```sh
gh auth login   # once
npm start       # then open http://localhost:4747
```

There is nothing to install to run it. `PORT` changes the port. To use a token instead of `gh`, set `GITHUB_TOKEN`; a fine-grained one needs read access to Actions and Metadata.

## What it shows

- **Repos**, failing ones first, with each workflow’s latest result and its last 12 runs. Click anything to open it on GitHub.
- **Latest runs** across every repo.
- It refreshes every minute while its tab is visible, and the tab title counts failing repos.

How a result is chosen:

- The default branch decides, so a broken feature branch does not turn a repo red. A workflow that has not run there uses its other branches.
- A cancelled or skipped run does not hide the result before it.
- Archived repos, and deleted or disabled workflows, are left out.
- Only a repo’s 50 newest runs are read, so a workflow that last ran before those is missing.

## Decisions

- **On your computer, not hosted.** It shows private repos; run locally it needs no sign-in page and stores no token. There is no deploy.
- **No build step and no runtime packages.** Node runs the TypeScript directly, and the page is plain JavaScript, type-checked. The packages listed are for checks only.

## Work on it

`npm install`, then `npm run check` runs what GitHub runs on every push: types, lint and tests. How it is built: [docs/architecture](docs/architecture/README.md).
