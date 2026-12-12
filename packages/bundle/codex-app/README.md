---
description: "A standalone DSH Web daemon for an existing Codex app-server over a Unix socket."
kind: "package-bundle"
---

# @deepseek-ai/dsh-codex-app

English | [中文](README.zh.md)

## Summary

The `codex` profile turns the DSH Web application into a client of an existing Codex app-server. Chats opened in either frontend share Codex thread IDs, project membership and persisted turns. A DSH browser login grants access to the local Codex connection through the owner's account.

## Table of Contents

- [Run from the fork](#run-from-the-fork)
- [Run alongside app-server](#run-alongside-app-server)
- [Protocol and ownership](#protocol-and-ownership)
- [Maintenance](#maintenance)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

## Run from the fork

Use Node and pnpm versions supported by the DSH checkout. Build the checkout once.

```sh
git clone --branch codex-app-server https://github.com/peigongdsd/deepseek-harness.git
cd deepseek-harness
pnpm install --frozen-lockfile
pnpm run build:artifacts
```

## Run alongside app-server

The frontend runs as an independent daemon. It opens the Unix WebSocket named by `CODEX_UNIX_SOCKET` for each authenticated browser tab. It never spawns Codex or invokes ACP. This example assumes an existing app-server and a dedicated DSH state directory.

```sh
export CODEX_UNIX_SOCKET=/run/codex-app-server/app-server.sock
export DSH_HOME="$HOME/.local/state/dsh-codex"
node apps/cli/lib/bin.js codex --no-open --host 127.0.0.1 --port 3081
```

Open the authenticated URL printed at startup. Keep that URL private. An owner can read the account's projects and conversations, submit turns and answer approval prompts. The profile is opt-in. When it is running, DSH forwards the owner's requests, including submitted text, paths, images and answers, to the configured local app-server. Codex handles model requests and tool execution according to its own settings. Stopping the frontend closes the browser connections and leaves Codex and its history in place.

For systemd, adapt [the system unit](deploy/dsh-codex.service) to the installed Node executable, the built checkout, and the service user and socket of your app-server. The example binds to loopback, keeps DSH state separate from the ordinary Web profile, and writes the startup URL to `/var/lib/dsh-codex/startup.log` inside a private directory. Validate the rendered unit with `systemd-analyze verify` before installing it.

DSH's native module loader depends on the Node build. The browser test below passed with stock Node 24.22.3 for Linux x64. Some Nix builds of the same version report `node-addon-require-builtin unsupported` with `Unsupported/no-getter` during startup. If you see this error, test the daemon with the stock binary and use its absolute path in `ExecStart`.

The example follows a host where `codex-app-server.service` uses `PrivateTmp=yes` and the socket is a symlink into that private directory. `JoinsNamespaceOf` and `PrivateTmp=yes` give the frontend the same view of the socket as Codex. Use a system service under the same Unix identity. A user service can see the symlink but miss its target. If the server uses the ordinary host temporary directory, omit both directives. `PartOf` propagates app-server restarts to this frontend.

To run a separate development server instead, select a socket in your private runtime directory. Set a separate `CODEX_HOME` on the server if you want a fresh history. Run the following lines in separate terminals from the built checkout.

```sh
codex app-server --listen "unix://$XDG_RUNTIME_DIR/codex-frontend.sock"
CODEX_UNIX_SOCKET="$XDG_RUNTIME_DIR/codex-frontend.sock" node apps/cli/lib/bin.js codex --no-open
```

For a single-owner deployment behind an authenticated HTTPS proxy, set `DSH_CODEX_TRUSTED_SOCKET` to an absolute path such as `/run/dsh-codex/http.sock`. Use a service-owned directory with mode `0750` and the service’s primary group shared only with the proxy. This replaces the TCP listener and launch token. Every client of the `0660` socket has owner access. Protect all routes including WebSocket upgrades, preserve Host and Origin, and set `--public-url`, `--trusted-host` and `--no-open`. Keep `CODEX_UNIX_SOCKET` pointed at the separate app-server socket.

## Protocol and ownership

The compatibility target is the protocol emitted by `codex-cli 0.177.3`. The public [Codex app-server guide](https://developers.openai.com/codex/app-server/) describes the lifecycle. The installed binary's experimental schema defines additional contracts used here, including project membership, sections and settings. Upgrading Codex can change those contracts.

| Operation | How the client handles it |
| --- | --- |
| Connect | The browser opens an authenticated same-origin WebSocket. The host forwards its upgrade to the configured Unix socket. Each tab sends its own `initialize` request with `experimentalApi`, waits for the reply, then sends `initialized`. |
| Projects and sections | The sidebar uses `project/list` and `threadSection/list` and respects section membership and explicit project IDs. For unassigned chats it matches the exact working directory to a project root. The project with the fewest roots wins, with ties resolved in server order. Unmatched chats stay in Chats. The sidebar folds empty copies with the same name and ordered roots. Each `thread/list` filter keeps its own cursor. New chats carry the selected project, working directory and workspace roots. |
| Threads and history | `thread/start`, `thread/resume` and `thread/turns/list` supply live state and persisted turns. A turn and its items retain their IDs across a reload. The reducer reconciles overlapping pages, item deltas and terminal notifications. Legacy threads can supply inline history. |
| Model and mode | `config/read` supplies the effective project defaults. `model/list` supplies the provider's model names, reasoning levels, image support and service tiers. Permission profiles and collaboration modes come from their own catalogs. An existing thread changes through `thread/settings/update`. |
| Conversation | `turn/start` sends text, images and selected skills. Active turns use `turn/steer` with the expected turn ID or `turn/interrupt`. The transcript renders public messages, reasoning summaries, command output, plans, changes and tool calls. Codex reports token usage. |
| Plan mode | Choose Plan in the composer or type `/plan` followed by the task. The shared Plan chip or `/plan off` returns to Default. Codex supplies the mode presets and persists the mode on the thread. |
| Queue and steer | During a turn, Enter adds to the native thread queue and Ctrl/Cmd+Enter steers. The composer menu can swap the two. The DSH queue panel lists, starts and removes server submissions. The server owns pending messages across reloads. |
| Subagents | The shared agent rows open Codex child threads. The catalog queries children by parent ID, including agents started outside the loaded history page. Use Parent chat to return. The read-only composer follows Codex's direct-input flag. |
| Questions | `item/tool/requestUserInput` opens the shared paged question card. Each answer retains its question ID and the exact option label Codex sent. Secret free text uses a password field. |
| Thread actions | The sidebar can search, archive and restore chats. The thread menu can rename, fork, compact, move between projects or sections, or start an inline review of uncommitted changes. |
| Requests from Codex | Command and file approvals, additional permissions, user questions and MCP elicitations return a result on the originating WebSocket using the server's request ID. Pending prompts in another thread remain reachable from the sidebar. Unknown callbacks receive a method error. |
| Disconnect | The client rejects outstanding calls and reconnects with backoff. It reloads the selected thread from Codex. A mutation with an unknown outcome requires checking the visible server state before another submission. |
| Account | The sidebar reads the server's account state and supports the device-code sign-in flow when the server requests OpenAI authentication. The server retains its provider credentials. |

The browser holds transient selection, open groups and unsent drafts. Codex owns durable chat data and agent execution. The DSH host supplies its Web session, origin checks and socket lifetime. The transport forwards WebSocket bytes in both directions with backpressure and closes them when the DSH peer is revoked. The socket path is set by the host operator. Client-supplied endpoints, authentication cookies and DSH access tokens are never forwarded upstream.

## Maintenance

The presentations for the model trigger, Plan chip, question card, queue panel, send/stop button, subagent rows and read-only composer live in `@deepseek-ai/dsh-client-ui-primitives`. Both profiles use them. Keep protocol-specific operations in the Codex bundle and DSH session operations in the original plugins. A component change needs coverage in both profiles.

The host entry point and `src/tunnel.ts` own the transport. The browser RPC client owns the handshake, bidirectional request IDs and reconnect boundary. The navigation and workspace stores own catalog queries, subscriptions and mutations. Components consume their state through ordinary DSH slots. The CLI and bundle registry select the profile. Its Web module configuration names the browser entry points and loads their declared dependencies, so DSH workspace initialization and shortcuts stay with the DSH chat profile.

The checked-in wire types are generated from Codex's TypeScript export. The generator follows the declaration dependencies of the selected native methods, notifications and server requests. The generated code carries OpenAI's Apache-2.0 license in `CODEX-LICENSE`. To change the compatibility target, regenerate with the intended binary, review the method and type changes, and run the protocol tests.

```sh
node packages/bundle/codex-app/scripts/generate-protocol.mjs
DSH_TEST_CODEX_BIN="$(command -v codex)" pnpm exec vitest run packages/bundle/codex-app/tests packages/util/official-bundles/tests
```

The opt-in native test starts an isolated Codex home and a loopback Responses provider. It sends a turn through the same WebSocket transport as the browser, changes the model, and checks the restored thread on a second connection. Other tests exercise reconciliation, request direction, disconnection and socket revocation.

The built-profile browser smoke starts its own DSH and Codex instances, creates a project through Chromium and exercises model selection, effort, Plan mode, a question round trip, reload, child navigation, queueing, steering and interruption. It uses a local Responses fixture and makes no paid model calls. Install the Playwright Chromium build or set `DSH_TEST_CHROMIUM` to an existing Chromium executable. On hosts with multiple Node builds, `DSH_TEST_NODE_BIN` selects the runtime used to boot DSH.

```sh
DSH_TEST_CODEX_BIN="$(command -v codex)" pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/codex-profile.e2e.ts
```

## Model Experience

### User input and collaboration

#### What the model sees

The profile passes messages, selected skills and images to Codex through `turn/start` or `turn/steer`. Codex supplies model instructions, applies the chosen collaboration mode and handles answers to tool requests.

#### Token effect

The profile adds no fixed prompt. Input cost depends on the submitted content and the context assembled by Codex.

#### KV Cache effect

The browser sends no cache keys. Cache reuse depends on Codex and the model provider.

## Known Limitations and Deferred Work

- The profile requires an app-server with the experimental methods listed above. The DSH daemon needs access to the server's Unix socket.
- Desktop OS integration, realtime voice, external credential callbacks and client-executed dynamic tools are unavailable in this profile.
- OpenAI user-verification challenges can be declined here. Completing one requires a capable client.

### Dev Note

For a failed socket upgrade, check the resolved socket from the frontend service's own filesystem namespace. A working path in an interactive shell can still be a dangling link for the daemon.
