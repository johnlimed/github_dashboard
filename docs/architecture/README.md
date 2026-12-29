# Architecture

## Overview

The same page runs in the desktop app and in a browser. It asks for a few commands (`src/backend.ts`), which Rust answers in the app and a local server answers in the web version.

```mermaid
flowchart LR
  you([You]) --> page
  you -->|enter the code, choose repos| web[github.com]
  subgraph app[Runboard, on your computer]
    page["Page<br/>src/app.js, src/sign-in.js"] --> logic["Load repos, work out results<br/>src/dashboard.ts, github.ts, summary.ts, graph.js"]
    page -->|commands| rust["Rust side<br/>src-tauri/src/lib.rs"]
    logic -->|"github_get (src/backend.ts)"| rust
    rust --> auth["Sign-in<br/>auth.rs"]
    rust --> api["Requests<br/>api.rs"]
    rust --> tray["Menu bar or tray icon<br/>tray.rs"]
    auth --> store["Login store<br/>store.rs"]
  end
  store --> os[(Keychain, Credential Manager<br/>or Secret Service)]
  auth --> web
  api -->|read only| rest[(GitHub REST API)]
```

- `src/` is the page and all the logic about runs. `github.ts` is given a function that sends requests, so tests pass their own.
- `src-tauri/src/` holds what the page must not or cannot do. `store.rs` is an interface, so tests keep logins in memory.
- `github-app.json` names Runboard’s registration on GitHub. It is public.

## The web version

```mermaid
flowchart LR
  you([You]) --> page
  subgraph computer[Your computer]
    page["Same page, in a browser<br/>build/"] -->|"POST /command/…"| http["Local server<br/>server/app.ts"]
    http --> auth["Sign-in<br/>server/auth.ts"]
    http --> api["Requests<br/>server/api.ts"]
    auth --> file[("Login file<br/>server/login.ts")]
    auth --> gh["gh or GITHUB_TOKEN,<br/>when you choose it"]
  end
  auth --> web[github.com]
  api -->|read only| rest[(GitHub REST API)]
```

`server/main.ts` connects the parts. With this computer’s own login the page lists every repo it can read; with Runboard’s sign-in, the chosen ones.

## Sign-in

This is the app. The web version does the same with `server/auth.ts` in place of Rust, and the page asks again if approval takes longer than a browser waits.

```mermaid
sequenceDiagram
  actor You
  participant P as Page
  participant R as Rust side
  participant G as github.com
  You->>P: Sign in with GitHub
  P->>R: start_sign_in
  R->>G: ask for a code
  G-->>P: code, shown to you
  You->>G: enter the code and approve
  P->>R: finish_sign_in
  loop until approved, refused, cancelled or run out
    R->>G: approved yet?
  end
  G-->>R: login (8 hours) and refresh token (6 months)
  R->>R: save in the password store
  Note over R,G: Later, shortly before the login runs out, the refresh token gets a new pair
```

If GitHub refuses the refresh, the login is deleted and the sign-in page returns. If GitHub cannot be reached, the login is kept.

## A refresh

```mermaid
sequenceDiagram
  participant P as Page
  participant R as Rust side
  participant G as GitHub REST API
  loop every minute, also with the window closed
    P->>R: github_get: chosen repos
    par 8 repos at a time
      P->>R: github_get: runs and active workflows
      R->>G: with the login and If-None-Match
      G-->>P: new data, or 304 unchanged
    end
    P->>P: redraw only if something changed
    P->>R: show_status for the menu bar or tray
  end
```

A repo that cannot be read is listed with its reason; the others still show.

## Access

- The page never receives the login. `api.rs` and `server/api.ts` refuse any request but the few kinds the dashboard makes, and only `https://github.com/` links are opened.
- The local server listens on 127.0.0.1 only, refuses other host names, and takes commands only as JSON, which another website cannot send it.
- The page loads nothing from outside the app (content security policy in `tauri.conf.json` and `server/app.ts`), and text from GitHub is only ever set as text.
- GitHub limits Runboard to reading Actions on the repos each person chose.

## Checks and releases

```mermaid
flowchart LR
  push[Push] --> check["check.yml<br/>types, lint, tests, then a build on Mac, Windows and Linux"]
  hand[Started by hand] --> release["release.yml"] --> draft[Draft release with all downloads] -->|published by hand| people([People install it])
```
