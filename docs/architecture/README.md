# Architecture

## Overview

```mermaid
flowchart LR
  you([You]) --> page
  you --> app
  subgraph computer[Your computer]
    app["Mac app<br/>mac/"] -->|shows in its window| page
    app -->|"starts, stops, counts failing repos"| server
    page["Page<br/>public/"] -->|/api/dashboard| server["Local server<br/>src/server.ts"]
    server --> dashboard["Load all repos<br/>src/dashboard.ts"]
    dashboard --> summary["Work out results<br/>src/summary.ts, no outside calls"]
    dashboard --> client["GitHub client<br/>src/github.ts"]
    client --> token["Token<br/>src/token.ts"]
    token --> gh[gh CLI or GITHUB_TOKEN]
  end
  client -->|read only| api[(GitHub REST API)]
```

`src/types.ts` holds the shared types and the `GitHub` interface, which tests replace with their own. `src/main.ts` connects the parts. `public/graph.js` works out the lines of the run graph, apart from the drawing in `public/app.js`.

## The Mac app

`mac/main.swift` starts the rest: `ServerProcess.swift` runs the server, `MainWindow.swift` shows the page and `StatusItem.swift` is the menu bar icon.

```mermaid
sequenceDiagram
  participant A as Mac app
  participant S as Server (bundled Node)
  A->>S: start on any free port, holding its input open
  S-->>A: prints its address
  A->>A: load the page in the window
  loop every minute, and on waking
    A->>S: GET /api/dashboard
    S-->>A: results, counted for the menu bar
  end
  Note over A,S: When the app quits or crashes the input closes and the server stops
```

`scripts/build-app.sh` compiles the Swift, makes the icon and copies in Node, `src/` and `public/`.

## A refresh

```mermaid
sequenceDiagram
  participant P as Page
  participant S as Local server
  participant G as GitHub
  loop every minute while visible, or on Refresh
    P->>S: GET /api/dashboard
    S->>G: list repos
    par 8 repos at a time
      S->>G: runs and active workflows (If-None-Match)
      G-->>S: new data, or 304 unchanged
    end
    S-->>P: results
    P->>P: redraw only if something changed
  end
```

A repo that cannot be read is listed with its reason; the others still show.

## Access

The server listens on 127.0.0.1 only and refuses requests with any other host name, so other computers and other websites cannot read it. The token stays in the server’s memory: never sent to the page, saved or logged. The app’s window stays on the local page; only links to github.com are passed on, to the browser.

## Checks

`.github/workflows/check.yml` runs types, lint and tests on every push, and builds the Mac app on a Mac runner. Nothing is deployed.
