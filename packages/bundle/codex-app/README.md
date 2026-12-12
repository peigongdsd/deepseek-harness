# Codex profile

The `codex` profile turns the DSH Web application into a client of an existing Codex app-server. Chats opened in either frontend share Codex thread IDs, project membership and persisted turns. A DSH browser login grants access to the local Codex connection through the owner's account.

## Run from the fork

Use Node and pnpm versions supported by the DSH checkout. Build the checkout once.

```sh
git clone --branch codex-app-server https://github.com/peigongdsd/deepseek-harness.git
cd deepseek-harness
pnpm install --frozen-lockfile
pnpm run build:artifacts
```

Point the profile at the absolute path of the app-server's Unix WebSocket. Run DSH under a user with access to that socket. Open the authenticated URL DSH prints.

```sh
DSH_CODEX_SOCKET=/path/to/app-server.sock pnpm dsh codex --no-open
```

To start a separate server, choose a socket in your private runtime directory. Run the first command in one terminal and the second in another. Codex reads its usual configuration and credentials from `CODEX_HOME`. Set a separate `CODEX_HOME` on the server to isolate its projects and history.

```sh
codex app-server --listen "unix://$XDG_RUNTIME_DIR/codex-frontend.sock"
DSH_CODEX_SOCKET="$XDG_RUNTIME_DIR/codex-frontend.sock" pnpm dsh codex --no-open
```

## Protocol and ownership

The compatibility target is the protocol emitted by `codex-cli 0.175.0`. The public [Codex app-server guide](https://developers.openai.com/codex/app-server/) describes the lifecycle. The installed binary's experimental schema defines additional contracts used here, including project membership, sections and settings. Upgrading Codex can change those contracts.

| Operation | How the client handles it |
| --- | --- |
| Connect | The browser opens an authenticated same-origin WebSocket. The host forwards its upgrade to the configured Unix socket. Each tab sends its own `initialize` request with `experimentalApi`, waits for the reply, then sends `initialized`. |
| Projects and sections | `project/list` and `threadSection/list` supply the sidebar. Each group pages `thread/list` using its own filter and cursor. An explicit null project selects unassigned chats. Server IDs survive renames and projects with identical paths. New chats carry the selected project, working directory and workspace roots. |
| Threads and history | `thread/start`, `thread/resume` and `thread/turns/list` supply live state and persisted turns. A turn and its items retain their IDs across a reload. The reducer reconciles overlapping pages, item deltas and terminal notifications. Legacy threads can supply inline history. |
| Model and mode | `config/read` supplies the effective project defaults. `model/list` supplies the provider's model names, reasoning levels, image support and service tiers. Permission profiles and collaboration modes come from their own catalogs. An existing thread changes through `thread/settings/update`. |
| Conversation | `turn/start` sends text, images and selected skills. Active turns use `turn/steer` with the expected turn ID or `turn/interrupt`. The transcript renders public messages, reasoning summaries, command output, plans, changes and tool calls. Codex reports token usage. |
| Thread actions | The sidebar can search, archive and restore chats. The thread menu can rename, fork, compact, move between projects or sections, or start an inline review of uncommitted changes. |
| Requests from Codex | Command and file approvals, additional permissions, user questions and MCP elicitations return a result on the originating WebSocket using the server's request ID. Pending prompts in another thread remain reachable from the sidebar. Unknown callbacks receive a method error. |
| Disconnect | The client rejects outstanding calls and reconnects with backoff. It reloads the selected thread from Codex. A mutation with an unknown outcome requires checking the visible server state before another submission. |
| Account | The sidebar reads the server's account state and supports the device-code sign-in flow when the server requests OpenAI authentication. The server retains its provider credentials. |

The browser holds transient selection, open groups and unsent drafts. Codex owns durable chat data and agent execution. The DSH host supplies its Web session, origin checks and socket lifetime. The transport forwards WebSocket bytes in both directions with backpressure and closes them when the DSH peer is revoked. The socket path is set by the host operator. Client-supplied endpoints, authentication cookies and DSH access tokens are never forwarded upstream.

The Web profile covers the interactive workspace. Desktop-only OS integration, realtime voice, external credential callbacks and client-executed dynamic tools have no implementation in this profile. OpenAI user-verification challenges can be declined here and require a capable client to complete.

## Maintenance

The host entry point and `src/tunnel.ts` own the transport. The browser RPC client owns the handshake, bidirectional request IDs and reconnect boundary. The navigation and workspace stores own catalog queries, subscriptions and mutations. Components consume their state through ordinary DSH slots. The CLI and bundle registry select the profile. Its Web module configuration names the browser entry points and loads their declared dependencies, so DSH workspace initialization and shortcuts stay with the DSH chat profile.

The checked-in wire types are generated from Codex's TypeScript export. The generator follows the declaration dependencies of the selected native methods, notifications and server requests. The generated code carries OpenAI's Apache-2.0 license in `CODEX-LICENSE`. To change the compatibility target, regenerate with the intended binary, review the method and type changes, and run the protocol tests.

```sh
node packages/bundle/codex-app/scripts/generate-protocol.mjs
DSH_TEST_CODEX_BIN="$(command -v codex)" pnpm exec vitest run packages/bundle/codex-app/tests packages/util/official-bundles/tests
```

The opt-in native test starts an isolated Codex home and a loopback Responses provider. It sends a turn through the same WebSocket transport as the browser, changes the model, and checks the restored thread on a second connection. Other tests exercise reconciliation, request direction, disconnection and socket revocation.
