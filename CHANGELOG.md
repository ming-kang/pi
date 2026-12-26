# Changelog

This file records `@astralyn/pi` releases beginning with the first Fork-owned release, `0.81.1-1`. Earlier history belongs to upstream Pi and is not maintained here.

## [Unreleased]

## [1.12.0] - 2026-12-26

### Changed

- Background task completions no longer follow `steeringMode`. During a run, all ready completions (agents, `bash`, `powershell` and extension tasks) reach the model together before its next request, up to 8 completions / 96 KiB per batch, and `steeringMode` only paces steering messages. Completions that were ready when a run was aborted wait for the next prompt. See [Tasks](docs/bundled/tasks.md).
- Adopted upstream v1.12.0:
  - After a Radius sign-in, `/login` explains what the Radius MCP server adds, and once you accept, says which `mcp.json` entry it added or updated.
  - Expired sign-ins and sign-in errors of the Google AI Ultra plan say "Please sign in again" instead of naming `/login`.

### Fixed

- Completions that settle during a run started by another background completion now join that run instead of waiting for it to end.
- Adopted upstream v1.12.0 fixes:
  - A `bash` or `powershell` timeout, and the run time it reports for a shell that had already exited, count from when the shell starts instead of after the setup that follows.
  - Updated `semver` to `7.8.6`, which fixes a moderate ReDoS in version range parsing ([GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)).

## [1.11.0] - 2026-12-23

### Added

- Adopted upstream v1.11.0:
  - **Decision and image models in `models.json`**: declare them with `"type": "classifier"` or `"type": "image"` on any provider, and adjust built-in ones with `classifierModelOverrides` and `imageModelOverrides`. `/provider` keeps editing chat models and leaves these entries as written. See [Declare decision and image models](docs/models.md#declare-decision-and-image-models).
  - **New models**: Claude Opus 5.6 and Claude Sonnet 5.6 on `anthropic`, Cloudflare's Clef 2 decision model on `cloudflare-workers-ai`, and Gemini Helium, now the Google AI Ultra plan's default.
  - The `markdown.showLinkUrls` setting ("Show link URLs" in `/settings`) prints link targets next to clickable links.
  - Pi warns when Radius switches a model from membership to pay-as-you-go credits, and the native footer labels the session cost `(sub)` or `(payg)`. The bundled statusline does not show the Radius label yet.
  - The Radius browser sign-in also takes a pasted redirect URL and falls back to a free port when its callback port is taken.
  - `ToolDefinition.directCallError(name, loadout)` lets an active tool explain a direct call of a tool the turn does not have, and `ModelRuntime.dispose()` stops a runtime's refreshes and waits for its credential writes. See [Tool Exposure](docs/extensions.md#tool-exposure).

### Changed

- Adopted upstream v1.11.0:
  - `@` file completion inserts selected files and folders as plain paths, without the `@`.
  - File tools use paths as given: they keep a leading `@` (`@types/global.d.ts`) and Unicode spaces, and `read`, `edit`, `ls`, `grep` and `find` try common misspellings only when the path names nothing. Extension and resource paths keep Unicode spaces too.
  - Without a session or saved model, Radius uses the model it recommends for your account.
  - A direct call of a tool only codemode scripts can reach now says to call it from a script, and image results of `read` name the file.
  - The `powershell` tool sets `POWERSHELL_TELEMETRY_OPTOUT=1` unless it is already set, which shortens each `pwsh` start.
- Updated `minimatch` to `11.0.13`, matching upstream.

### Fixed

- Adopted upstream v1.11.0 fixes:
  - Long transcripts no longer pin a core while a message streams, and the editor stays fast with long prompts (in a 1,000-line prompt, Up takes 0.5 ms instead of 365 ms). Its undo history is capped at 1,000 steps.
  - The `powershell` and `bash` tools on Windows no longer look up their shell before every command, saving about 100 to 250 ms each time.
  - The chat now says at the top when earlier messages were compacted in the open session.
  - `Ctrl+G` in fullscreen mode prints the full transcript while the external editor is open instead of one line.
  - Markdown links to existing file paths open as `file://` links; links the terminal cannot open render as plain text with their target.
  - An OAuth login is no longer lost when Pi exits during a token refresh after `/new`, `/resume` or `/fork`, and checking a provider's auth no longer refreshes expired tokens.
  - Signing in to or refreshing one provider no longer affects which models of another are shown, and a cancelled catalog refresh no longer leaves removed models selectable.
  - Radius credentials are no longer sent to a gateway other than the one that issued them.
  - Claude Opus 5.6 and Sonnet 5.6 accept tools whose schema has keywords outside JSON Schema, and Gemini models without a version in their ID get thinking levels, tool call IDs and strict tools.
  - `models.json` override `headers` win over headers of an extension's model definition, and custom models on llama.cpp's API always use its own client.
  - Theme changes reach editors and dialogs that were hidden at the time, fullscreen keeps its scroll position when the terminal width changes, thinking level selectors no longer show misleading token budgets, and fuzzy model search ranks `opus55` correctly.
  - The startup update check for git packages over ssh no longer draws a passphrase prompt over the TUI.

## [1.10.0] - 2026-12-12

### Breaking Changes

- Adopted upstream v1.10.0: the `codemode` tool's `reachesTools` now returns no tools, because its scripts wait for tools still arriving through pending namespaces. Extensions that register tools late from a `tool_call` handler should declare the namespace with `pi.registerPendingNamespace()` instead.

### Added

- Adopted upstream v1.10.0:
  - **GPT-6.3 Astra** (`gpt-6.3-astra`) on the `openai` and `openai-codex` providers. It rejects reasoning effort `none` and `minimal`, so thinking level `off` is unavailable.
  - **llama.cpp thinking levels from the chat template**: models whose template reports effort levels offer exactly those in `/thinking` (Qwen3.8: `low`, `medium`, `xhigh`), and a level turns thinking on even where the server sets `reasoning = off`. See [Thinking levels](docs/llama-cpp.md#thinking-levels).
  - `pi.registerPendingNamespace(namespace, ready)` and `pi.getPendingNamespaces()` declare a tool namespace whose tools are still coming. Codemode lists it as connecting, and scripts may call its tools before they are registered; the call waits up to a minute. See [extensions](docs/extensions.md#piregisterpendingnamespacenamespace-ready--pigetpendingnamespaces).

### Changed

- Adopted upstream v1.10.0:
  - Codemode scripts no longer wait for every MCP server they might reach before starting. A server with `codemode` or `deferred` tools that is connecting without tools is a pending namespace, listed in the `codemode` section as connecting, and only calls and lookups that name it wait for it.
  - The one-time Pi to Radius intro no longer plays on startup, and `/radius` no longer plays it.
  - Regular-mode rendering of long transcripts reuses unchanged rows above the screen: a frame of a 50,000-line transcript takes about 8 ms instead of 57 ms and holds about 40 MB less. Wrapping, truncation and overlay compositing of non-ASCII text such as Greek and Cyrillic skip `Intl.Segmenter` and are several times faster.

### Fixed

- Adopted upstream v1.10.0 fixes:
  - After a model switch, the system prompt's `model` section seen by extensions (`before_agent_start`, `ctx.getSystemPrompt()`, `ctx.getSystemPromptOptions()`) names the new model instead of the one from the last reload.
  - The cache miss notice no longer blames a model switch after cache warming on providers whose served model ID differs from the configured one (e.g. GitHub Copilot `claude-opus-5.5` served as `claude-opus-5-5`).
  - The same `AGENTS.md` is no longer added to the system prompt twice when reached through a symlink or, on Windows, in different casing. Extension discovery loads a symlinked extension file once, and file edits share one queue for a new file named in different casing on Windows.
  - Qwen Token Plan models with a thinking toggle (qwen3.8, DeepSeek V4, Kimi K3.1) no longer turn thinking level `off` into `low`, and toggle-only qwen3.6/qwen3.7 models cap thinking with `thinking_budget`.

## [1.9.1] - 2026-12-11

### Added

- Adopted upstream v1.9.1:
  - **Radius memberships**: Radius extends Pi, starting with Inference. Read the [Radius announcement](https://earendil.com/posts/radius/).

### Changed

- Adopted upstream v1.9.1:
  - The system prompt now names the model it is sent to in a `model` section, which follows model switches. Without it, Qwen4 35B A3B skipped reasoning on about half of its agent turns.
  - Radius now defaults to `deepseek-v4.1-flash`; the `balanced` virtual model was retired.

### Fixed

- Adopted upstream v1.9.1 fixes:
  - The exported session header (`/export`, `/share`, `--export`) now counts the same token and cost usage as `/session`: tool results, cache warming, compactions and branch summaries, not only assistant replies.
  - Resizing and redrawing long transcripts no longer repeatedly falls back to `Intl.Segmenter` to measure framed lines and other non-ASCII text.
  - `pi update` on Bun global installs preserves a launcher edited to run Pi on Bun (`#!/usr/bin/env bun`) instead of resetting it to Node.
  - Pi no longer hangs on exit, `/reload`, or disabling an MCP server when a stdio server's launcher exits and leaves a process holding its output open; closing now gives up after about 2.5 seconds.
  - MCP servers started through a wrapper (`cmd /c x.bat`, `npx`) and their child processes no longer remain running on Windows when Pi exits without closing them, for example after a crash or repeated SIGTERM during shutdown.
- Improved bundled extensions:
  - `/provider` coalesces view rebuilds during large model imports, and override pages now follow catalog refreshes instead of retaining stale built-in values.
  - Statusline caches unchanged session usage between paints and retains live and settled TPS for virtual models routed to physical models.
  - Agent resume reads and parses the source transcript once, supports cancellation during preflight, and reports output-length truncation explicitly while preserving the partial report.

## [1.9.0] - 2026-12-10

### Added

- Adopted upstream v1.9.0:
  - **Google AI Ultra plan sign-in**: `/login google-ai-ultra` gives Gemini 4 Hydrogen, Neon, Carbon and Gemini 3.5 Flash-Lite on the plan's monthly allowance, reusing upstream Pi's Google-approved OAuth client. See [Google AI Ultra plan](docs/subscriptions.md#google-ai-ultra-plan).
  - **Codemode `api()` lookup and a shorter description**: scripts look up namespaces and tools with `api()`, and the tools scripts can call, MCP servers included, are listed in a `codemode` system prompt section. See [Find tools](docs/codemode.md#find-tools).
  - **Ranked and labelled models**: `/model` and `/scoped-models` show labels such as `preset`, `hf cache` and `draft for <preset>`, match them in search, rank similar matches, and list llama.cpp's loaded models and presets above cache copies and draft models. Extension providers can set `label` and `rank`. See [Manage models](docs/llama-cpp.md#manage-models) and [custom providers](docs/custom-provider.md#supply-and-refresh-models).
  - `pi.getAllTools()` now reports each tool's `outputSchema`.

### Changed

- Adopted upstream v1.9.0:
  - The `codemode` description is about a third as long and stable across sessions; callable tools move to a `codemode` system prompt section. `codemode.inlineBudget` now defaults to `0` (was `3000`), while `codemode.mode: "only"` still lists hidden tools with declarations and guidelines.
  - Codemode tool descriptions only mention script result resolution for tools that resolve to values, and scripts accepting a tool name with different case or punctuation (`tools.Bash`) call the matching tool instead of failing with "Did you mean".
  - `/model` and `/llama` order llama.cpp entries by origin and rank duplicate cache or draft entries below presets; `--list-models` sorts by rank within each provider, and fuzzy `--model` lookups prefer lower-ranked duplicates last.

### Fixed

- `/provider` now shows the same built-in catalog as `/model`: models that arrive through the refreshed remote catalog appear in Built-in models and can be overridden, instead of only the catalog bundled with this build. Opening a built-in provider quietly rechecks its catalog, the Built-in models page gains an `alt+r` refresh that force-pulls the latest catalog and announces new models, overlay-only models are marked `new` and show their name and context/output metadata, overrides for models no longer in the catalog stay visible as `not in catalog`, and the provider list shows runtime model counts.
- Updated `minimatch` to `11.0.10` for GHSA-3924-r96c-gp9w, and the development-only nested `cross-spawn` copy to `6.0.10` for GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, and GHSA-w3gc-668g-rf8f.
- Adopted upstream v1.9.0 fixes:
  - Codemode namespace-filtered `searchTools()` no longer ranks every tool in a namespace merely because the namespace text matched.
  - MCP `direct` tools whose parameter names providers reject (such as `$vectorSearch`) are reached through codemode instead of making every request fail, and `/mcp` explains the problem.
  - llama.cpp catalogs configured only through `LLAMA_BASE_URL`/`LLAMA_API_KEY` refresh correctly at startup and after `/login`.
  - Exported `ProviderModelConfig` types now include `samplingParamsByThinkingLevel` and classifier `compat`, sharing one definition with `pi.registerProvider()`.
  - Invalid `keybindings.json` files now produce startup and `/reload` warnings instead of being ignored silently.
  - `pi update` no longer installs or reports a separate project copy when a project package entry with `autoload: false` only filters a user package.
  - Stdio MCP wrapper/helper processes no longer outlive a server that exits on its own, and the MCP OAuth callback server answers malformed request targets with 400 instead of throwing.

## [1.8.0] - 2026-12-03

### Added

- **Agent resume**: The bundled `Agent` tool now accepts an optional `resume` parameter (full Agent ID or unique prefix, with or without `agent-`) to continue a finished or cancelled Agent from its saved `transcript.jsonl` as a new immutable Task. Resumed runs keep the source transcript immutable, support concurrent forks, wait briefly when the target is `stopping` (such as right after `tasks kill`), reuse `sessionId` via an in-process lease on sequential same-model continuations to preserve prompt-cache affinity, record incremental usage/edits/calls, surface `Resumed from` in `/tasks` Details and a compact `resumed` tag in the Transcript, and append an internal `Agent ID` tail line to foreground saved results.
- Adopted upstream v1.8.0:
  - **MCP `2026-07-28` stateless protocol**: Pi still initiates connections with `initialize`, automatically speaks `2026-07-28` (`server/discover` and `subscriptions/listen` tool-list updates) with servers that reject `initialize` (restarting stdio servers once when needed), and supports `"protocol": "2026-07-28"` in `mcp.json`. See [Protocol versions](docs/mcp.md#protocol-versions).
  - **`mcp.json` JSON Schema**: Added `schemas/mcp.schema.json` for editor validation and completion.
  - **`pi.appendUsage()`**: Extensions can record model usage not carried by the session's own messages (such as external subagent runs), counted in session stats, `/session`, and footer totals. See [`pi.appendUsage()`](docs/extensions.md#piappendusagerecord).
  - **Unloaded llama.cpp models in `/model`**: When the llama.cpp router autoloads models, `/model` lists models from the Hugging Face cache and `--models-dir` (not only presets) using their trained `context_length`, and `/login llama.cpp` waits for catalog refresh before printing guidance.
  - **OpenRouter `/images` and decision models**: Codemode image generation supports OpenRouter `POST /images` models (`openrouter-images`); OpenCode Zen/Go (`jev-1.14`, `gemini-decision-1`, `gpt-6-luna-decision`, plus image input on Zen's `jev-1.13`/`jev-1.13-free`) and Baseten (`bison-1`, `groundhog-1`, `elephant-1`, `mammoth-1`, `joey-1`) decision models are available for `models.classify()` and `ctx.modelRegistry.classify()`.
  - Added `SessionManager.getCustomSessionDir()` and the [Subscriptions](docs/subscriptions.md) documentation page.

### Changed

- Adopted upstream v1.8.0:
  - **Breaking API changes**:
    - `getShellConfig()` now returns `commandTransport: "env"` for Git Bash and other Windows `bash.exe` builds (except WSL launchers), passing commands via the new `SHELL_COMMAND_ENV_VAR` (`PI_BASH_COMMAND`) export instead of `argv`; adapted the bundled `shell-paths` extension accordingly.
    - `SessionManager.open(path)` without `sessionDir` now creates new sessions (`/new`, `/fork`, `/clone`) in the default directory of the session's cwd instead of the opened file's folder; `usesDefaultSessionDir()` now checks whether a custom session directory was given.
    - OpenRouter's chat-completions image API is renamed from `openrouter-images` to `openrouter-chat-images` (`openrouter-images` now refers to `POST /images`), with automatic migration for saved 1.7.0 catalogs.
  - Changed the `opencode` default model from `kimi-k2.7-code` to `kimi-k3.1-pro`.
  - Updated `cross-spawn` to `7.1.2` (GHSA-ghv9-86vm-4v8m) and `minimatch` to `11.0.9` (GHSA-cf2h-pxjq-68xw, GHSA-hqmv-qgp3-jx75, GHSA-c859-jr93-m5j4).

### Fixed

- Adopted upstream v1.8.0 fixes:
  - Terminal, keyboard, and UI: Graceful session cleanup and `terminal_lost` crash reporting when a terminal disappears without `SIGHUP` (such as Windows console host exit); GNU screen defaults to 256 colors even with inherited `COLORTERM`; shifted characters, `Shift+Backspace`, and `Shift+Delete` work in dialogs, search boxes, and `/tree` search under Kitty CSI-u and xterm `modifyOtherKeys`; prefilled dialogs start with cursor at the end and preserve undo/kill-ring history; quoted lists/HTML/LaTeX keep quote color; `@` file autocomplete handles queries starting with `-`; HTML export preserves `$` in costs and embedded scripts (`highlight.js`).
  - Sessions, `/tree`, and skills: Sessions opened with another working directory or from outside the session dir keep default storage semantics and resume hints, and opening a session no longer eagerly creates its directory; `/tree` branch summaries include a selected user/custom message and selecting a leaf user/custom message moves to its parent; same-tick concurrent `prompt()` calls queue instead of throwing; loaded skills copy `name`/`description` to avoid retaining whole `SKILL.md` buffers; WSL detection falls back to `/proc/version` when WSL env vars are absent.
  - Windows, providers, and codemode: Long (>8 KB) and newline-only bash commands no longer truncate silently under Git Bash; `pi auth print-api-key` / `print-bearer-token` resolve `--model` with env/`models.json` keys; codemode forwards session ID to `models.classify()`/`models.generateImages()` and allows `const`/`let` named `tools`/`console`; retries and replay fixes for OpenAI Codex WebSocket, Claude OpenRouter/Bifrost reasoning signatures, Google `MALFORMED_RESPONSE`, OpenCode Go body-limit compaction, Bedrock `Too many tokens`, gateway SSE errors, repeated OAuth `/login`, DeepSeek prompt updates, Groq optional tool arguments, and Gemini URL-safe base64 thought signatures.

## [1.7.0] - 2026-11-28

### Added

- **Tasks passive completion reconciliation**: Settled background tasks whose `task-completion` was never delivered before exit, `/reload`, `/fork`, or tree navigation are now reconciled passively ahead of the next user prompt using standard `task-completion` notifications (stripping expired temporary log paths while preserving trusted report artifacts, staying quiet and write-free while idle).
- Adopted upstream v1.7.0:
  - Terminal session resume via the [Program Resume Protocol (OSC 7577)](docs/terminal-setup.md#program-resume): when a compatible terminal sets `OSC7577_TOKEN`, interactive mode reports how to resume the current session (including `--agent-dir`, `--session-dir`, and restriction/resource flags as typed) and strips `OSC7577_TOKEN` from child processes.
  - Added `--agent-dir <dir>` as the CLI form of `PI_CODING_AGENT_DIR` (including for subcommands and resume commands).
  - Codemode `models.generateImages()` accepts an optional third argument `{ aspectRatio?, size? }`, and Radius image and classifier models are available in codemode and the built-in catalog. See [Generate images](docs/codemode.md#generate-images).

### Changed

- Increased the default `tasks.maxHistory` retention limit from `32` to `64` terminal tasks per cohort (64 foreground + 64 background).
- Adopted upstream v1.7.0:
  - **Breaking settings/API change:** Removed install/update telemetry support, the `enableInstallTelemetry` setting (`SettingsManager.getEnableInstallTelemetry()` / `setEnableInstallTelemetry()`), and `PI_TELEMETRY`.
  - GitHub Copilot prompt caching preserves the cache when changing thinking levels on supported Claude 5.x and GPT-6 models or changing tools on supported Claude 5.x models; Copilot Claude models support cache warming, and GPT-5.3 Codex and MAI-Code receive mid-conversation system messages.
  - Updated default models for `cloudflare-workers-ai` and `cloudflare-ai-gateway` to `@cf/zai-org/glm-5.3`, `ant-ling` to `Ling-3.1-flash` (keeping `thinkingFormat: "ant-ling"` as a deprecated alias for `"deepseek"`), and replaced retired `qwen4-max-preview` with `qwen4-max` on Qwen Token Plan Individual.

### Fixed

- Adopted upstream v1.7.0 fixes:
  - Terminal and UI: Windows console `Ctrl+Break` (`SIGBREAK`) now shuts down cleanly and restores the terminal; Kitty images in Konsole and regular mode no longer disappear or clear scrollback past the bottom of the screen; `app.message.followUp` (`Alt+Enter`) confirms an open autocomplete suggestion like `Enter` (inserting `/skill:name` without queuing for inline skill completions); `/llama` "Download model" respects arrow-key selection over typed `owner/repository` text; key hints in the extension editor, session rename, `/hotkeys`, settings submenu, `/config`, session selector, fullscreen copy setting, and running `!` commands follow configured keybindings.
  - Context and configuration: `!!` commands excluded from model context no longer count toward context token estimates; invalid `models.json` errors are surfaced as `createAgentSessionServices()` warning diagnostics across print, JSON, RPC, SDK, and interactive modes.
  - Providers and codemode: Amazon Bedrock Kimi K3.1 and GLM 5.3 honor the selected thinking level and Kimi K3/K3.1 disable replayed reasoning blocks (`compat.supportsReasoningReplay: false`); GitHub Copilot `openai-completions` models preserve reasoning state between turns; codemode image generation reports failed OpenRouter responses as errors and accounts for reasoning, `imageOutput` tokens, and OpenRouter image output pricing.

## [1.6.3] - 2026-11-26

### Added

- Adopted upstream v1.6.1:
  - Decision models in codemode: GitHub Copilot's `gpt-6-luna-decisions` and Radius decision models can be called through `models.classify()`, and classification results can include the provider's `responseId`. OpenRouter System One fills it with its generation ID and uses the billed cost when available. See [Use decision models](docs/models.md#use-decision-models).
  - `ctx.ui.select()`, `ctx.ui.confirm()`, and `ctx.ui.input()` accept `blockedKind`, so terminals with program status can show a dialog as a permission request, question, or authentication prompt. See [Program Status Kind](docs/extensions.md#program-status-kind).
  - Bash structured output adds `full_output_error`; `fullOutputError` is also exposed in tool details, `BashResult`, `BashExecutionMessage`, RPC, and the TUI when truncated output cannot be saved to a temp file.
  - `compat.supportsStrictMode` is available for `google-generative-ai` and `google-vertex` models whose Gemini 3+ IDs do not carry the version. See [Models configuration](docs/models-configuration.md#google-generative-ai).
- **Tasks completion coalescing**: Ready background task completions now coalesce into a single model turn when idle (and into one steering batch when `steeringMode` is `"all"`), up to 8 completions / 96 KiB per batch, preserving per-message persistence acknowledgement and retry semantics.
- **Tasks `read` & `list` improvements**: `tasks read` now includes task `facts` (such as exit code, directory, and edited files) and supports bounded line filtering (`filter` substring or `/regex/flags`, plus `contextLines` 0–5); `tasks list` supports `status` (`"all"`, `"active"`, `"finished"`) and `limit` filters. Task IDs use a compact `<kind>-<12 hex>` format with documented unique prefix lookup.
- **`/tasks` interactive panel enhancements**: Preserves safe ANSI SGR colors in log output while stripping unsafe escapes; adds backward/forward large-log paging (`[` / `]`), in-output search (`g`), persistent list filters (`a`), bulk stop all (`Shift+K`), clipboard copy (`c`), per-task token/cost Usage and passive Idle rows in Details, animated `stopping` markers, and clicking `task-completion` cards to open `/tasks` directly on that task.
- **RPC Tasks protocol & extension lifecycle events**: Added RPC commands `list_tasks`, `get_task`, `read_task`, `kill_task`, `detach_tasks`, and opt-in `subscribe_tasks` (`task_lifecycle` events), matching `RpcClient` methods, and the `pi.on("task_lifecycle", ...)` extension hook.
- **Configurable `tasks` settings**: Added `tasks.maxBackground`, `tasks.maxHistory`, `tasks.maxBackgroundOutputMb`, `tasks.backgroundOutputLimitAction` (`"fail"` or `"truncate"`), and `tasks.shutdownGraceMs` in `settings.json`.

### Changed

- Adopted upstream v1.6.1:
  - **Breaking settings/API change:** `showCacheMissNotices` is replaced by independent `notices.cacheMisses`, `notices.cacheWarming`, `notices.compactionCosts`, and `notices.reasoningDrops` settings under Notices in `/settings`. Existing values migrate to all four. `SettingsManager.getShowCacheMissNotices()` and `setShowCacheMissNotices()` are removed; use `getNotices()` and `setNotice()`.
  - `after_provider_response` now fires for HTTP error responses and each retried attempt on OpenAI, Azure OpenAI, Anthropic, and Google models, matching the existing behavior of OpenAI Codex, Mistral, Radius, and Amazon Bedrock.
  - The default Mistral model is `mistral-medium-latest` because Mistral retired Devstral.
  - Experimental first-time setup now shows the colored pi logo and asks only about analytics; the theme defaults to the terminal-following system theme.
- **Tasks hot-path performance**: Split `TasksContext.subscribe` events into `"lifecycle"` vs `"progress"` so high-frequency progress updates no longer wake completion delivery, quiescence checks, or statusline recalculation; replaced per-snapshot `structuredClone` with one-time field freezing; stopped `/tasks` polling when no active tasks remain and skipped redundant re-wraps when polled slices are unchanged.
- **Persistent report artifact restoration**: Restored `report` tasks whose `outputPath` resides inside the session's trusted artifact directory stay readable without cleanup ownership instead of being marked as expired managed logs, and restored tasks hydrate their persisted `usage`.

### Fixed

- Adopted upstream v1.6.1 fixes:
  - Terminal and UI: `ctx.ui.pasteToEditor()` and `setEditorText()` repaint when called outside terminal input handling; startup dialogs (project trust, missing session folder, first-time setup) report blocked program status with only the first title line; wide Mermaid diagrams explain the width they need; Wayland copies force `text/plain`; Tabby right-click paste is no longer duplicated; Markdown no longer breaks after an unclosed `$` before a number or exhausts the heap on huge bare URLs; rebuilt `!` output follows the current Ctrl+O expansion state.
  - Bash, files, and Windows: output ending in an overlong line followed by blank lines displays the end of that line instead of `(no output)`; full-output temp-file failures no longer crash the bash tool, `!` commands, external editor, or `/share` and now explain why the file is missing; Windows handles SIGHUP, waits for `taskkill` during exit cleanup, finds Git Bash outside Program Files through `git.exe` on `PATH`, and the inherited managed-installation updater refuses to rebuild a Windows installation when invoked from WSL.
  - Sessions, RPC, and MCP: sessions with very many post-compaction entries load without a stack overflow; `/tree` no longer duplicates prompts in editor history; RPC, session loading, and llama.cpp event parsing avoid quadratic rescanning of large lines; llama.cpp accepts lone CR and split CRLF events; MCP servers echoing string request IDs no longer time out, and large MCP Streamable HTTP events no longer stall pi.
  - Authentication and models: `/login` identifies stored `!command` keys that fail to resolve and saving the same command retries it; GitHub Copilot lists only decision models available to the account; fixes cover Gemini `xhigh` and prefixed Gemini 3+ behavior, Google safety-block reporting, Claude thinking `off` through Copilot and gateways, Codex GPT-6 thinking and WebSocket reasoning continuity, Bedrock behind `HTTPS_PROXY`, Workers AI tool-call serialization, Anthropic Draft 7 tuples, OpenAI Decisions cache usage, retryable temporary provider failures, false `request_too_large` compaction retries, quadratic extension-provider model lookup, and removal of retired models.
  - The `thinkingLevelMap` schema and documentation now correctly describe opt-in `xhigh` and `max` mappings.
- Fixed a `/tasks` inspector race where a task settling while an earlier log read was in flight could delay loading the final output until the next poll interval.
- Fixed `tasks kill` reading three separate snapshots per call, `TaskDelivery.agentEnded()`/`queueCleared()` racing ahead of `waitForPersistence()`, and documentation drift in `docs/bundled/tasks.md` and `docs/bundled/extensions/statusline.md`.

## [1.6.2] - 2026-11-23

### Added

- Inline `/skill` trigger in the interactive editor: typing `/skill` at any token boundary opens a skill picker (filterable via `/skill:query` or `/skill query`) where both `Enter` and `Tab` insert `/skill:name ` without submitting, and prompts expand and render multiple `/skill:name` invocations in a single message. References inside inline code or fenced code blocks stay literal.

## [1.6.1] - 2026-11-21

### Added

- `web_search` accepts an optional `domain` parameter that restricts results to one site, such as `docs.rs`; the call row shows it. Replies now include Devin's synthesized summary and the canonical results link when Devin produces them.

### Changed

- `code_search` matches Devin's current planner contract: up to six commands per round (was eight) with `ls` and `glob` alongside `rg`, `readfile`, and `tree`; each command result is capped at 50 lines (was 40) and each command now times out after 30 seconds. Structured tool calls from the stream are preferred over the text form, and the planner's reasoning travels in the thinking field instead of the message text.

## [1.6.0] - 2026-11-20

### Added

- Adopted upstream v1.6.0:
  - GPT-6.2 Astra and GPT-6.2 Sol on the `openai`, `azure`, and `openai-codex` providers; GPT-6.2 Sol is the new default for all three at the same price. Both reject reasoning effort `none` and `minimal`, so thinking level `off` is unavailable. Azure serves them with a 1.05M context window; Codex serves GPT-6.2 Sol with 500K and GPT-6.2 Astra with 272K. See [Providers](docs/providers.md).
  - `qwen4-max-preview`, `deepseek-v4.1-flash`, and `deepseek-v4.1-flash-1017` on the Qwen Token Plan Individual providers, plus per-plan key variables `QWEN_TOKEN_PLAN_TEAM_API_KEY`, `QWEN_TOKEN_PLAN_TEAM_CN_API_KEY`, `QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY`, and `QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY`; the shared `QWEN_TOKEN_PLAN_API_KEY` and `QWEN_TOKEN_PLAN_CN_API_KEY` still work.
  - A transcript notice when OpenAI drops reasoning items from a request, such as `OpenAI dropped 2 reasoning items: prefix_mismatch`. Like the Anthropic thinking notice it requires `showCacheMissNotices` and appears only when more items are dropped than in the previous response; both notices now name the reasons.

### Changed

- Adopted upstream v1.6.0:
  - **Breaking (extension API):** `render()` now returns `readonly string[]`, and `Container` returns the same cached array while its children are unchanged. Extensions that modify render output in place, including `super.render()` in a `Container` subclass or an embedded component's output, must copy it first.
  - Qwen Token Plan providers moved to the current gateways (`token-plan.maas.qwencloudapi.com` international, `token-plan.maas.qianwenaiapi.com` China) and are named "Qwen Token Plan Team" and "Qwen Token Plan Team CN". Provider IDs are unchanged and the old `aliyuncs.com` hosts still work. The retired `deepseek-v3.2` and `deepseek-v4-flash` were removed from the Team providers; use `deepseek-v4-flash-0731` or `deepseek-v4.1-flash`.
  - The find tool's path patterns are relative to the search directory, like grep's `glob`: `src/*.ts` no longer matches `pkg/src/a.ts`; use `**/src/*.ts` to match at any depth. Patterns without `/` still match file names at any depth.
  - The llama.cpp extension connects to `http://127.0.0.1:9931` by default, the current llama-server default port, instead of port 8080.
  - Anthropic message threads are on by default for any provider whose baseUrl is on api.anthropic.com, not only the `anthropic` provider.
  - The resume command printed on exit is on its own line after `To resume this session:`, so it can be selected with a triple-click.
  - `undici` updated to 8.12.4 for security advisories.

### Fixed

- Adopted upstream v1.6.0 fixes:
  - Problems found when replacing the session with `/new`, `/resume`, `/fork` or RPC `new_session`, `switch_session` and `fork` are now reported: in the chat in interactive mode and on stderr in print, JSON and RPC modes, each diagnostic once. `enabledModels` warnings are shown once at startup instead of over the TUI on every session switch, and an unreadable `CHANGELOG.md` no longer prints a warning over the TUI.
  - RPC `new_session`, `switch_session`, `fork` and `clone` no longer run extension `session_start` and `resources_discover` handlers twice; `AgentSession.reload()` emits `session_start` after `bindExtensions({})`; `--mode json` no longer drops events emitted by `session_start` handlers; `pi.events` handler errors report like other extension errors; and the model-fallback notice (`Could not restore model ...`) is reported in every mode at startup and after session switches.
  - Git and npm output no longer draws over the interactive TUI when packages install or refresh during `/reload`, `/new`, `/resume` and `/fork`; a failed install reports the end of the output, installs are announced on stderr before the TUI starts, and packages needing a typed password or passphrase fail with a credential-helper hint instead of prompting.
  - Fullscreen scrolling in long sessions is O(viewport) instead of re-rendering the whole transcript per wheel event, and very large self-rendered tool results (for example a multi-megabyte edit diff) no longer crash with `RangeError: Maximum call stack size exceeded`.
  - Search in `/login`, `/logout`, `/scoped-models` and `/resume` highlights the best match, cursor keys in a search field no longer move the highlight, `/resume` no longer selects an unrelated session while the list reloads, and Enter on a Tab path or slash-argument menu accepts the completion instead of submitting the prompt.
  - Exiting pi, `pi config` and the startup pickers waits up to one second for queued terminal output, so the shell no longer prints mouse and key reports as text; `kill -TSTP` from outside pi suspends like Ctrl+Z; fullscreen Kitty images survive full redraws, text after a multi-row inline image no longer draws over it, and Kitty and iTerm2 images no longer cover overlays.
  - The read tool no longer replays a stale "model does not support images" note to a vision model (the warning shows in the TUI only, also when collapsed), cancelling `read` while a file opens no longer crashes with `AbortError`, and the find tool handles `./` patterns and no longer matches through folders above the search path.
  - The bash tool shows the end of the line when output ends in one line longer than ~100KB instead of returning nothing; Esc during a tool batch gives pending calls an "Operation aborted" result; `/copy` and RPC `get_last_assistant_text` skip turns that ended without an answer; `pi.exec` reports 128 + signal for killed commands (143 SIGTERM, 137 SIGKILL).
  - Provider fixes: OpenAI-compatible providers other than OpenAI send system messages with the `system` role (fixes Groq Qwen 400s); the Codex WebSocket 60-minute limit retries on a fresh connection; Codex keeps its prompt cache across thinking-level changes and on GPT-6.2; Copilot Gemini and Kimi models honor the thinking level and report reasoning tokens; Copilot Responses models no longer fill omitted optional tool arguments; Mistral no longer receives strict tools unless `compat.supportsStrictMode` is set; tools with untyped schema nodes are sent non-strict; non-strict Anthropic schemas forbid extra arguments; socket-error provider failures (`ECONNRESET`, `EPIPE`, `ETIMEDOUT`, "Connection closed.") trigger automatic retries; llama.cpp decision classifiers send images.
  - MCP tools loaded by `tool_search` survive resume and `/reload`; the standalone binary resolves extension dependencies declared via `package.json` `main`/`exports`; `/share` no longer crashes when the GitHub CLI fails to start; `pi update` works on Windows managed installs with an older system Node.js; `/export` HTML renders clickable links in custom tool output; unscoped syntax-highlighted text stays readable across terminal themes.

## [1.5.9] - 2026-11-19

### Changed

- Task usage accounting now tracks billed tasks incrementally instead of scanning the entire session on every settlement.

### Fixed

- `/agent` reports a saved model reference with an empty provider or model ID, such as `/model` or `faux/`, as `[invalid]` instead of `[unavailable]`. See [Agent](docs/bundled/extensions/agent.md).
- An Agent whose final message has no text now fails with `Agent ended without a complete report.` instead of returning earlier narration as a completed report. See [Agent](docs/bundled/extensions/agent.md).
- `/provider` follows Anthropic model catalog pages based on unique model IDs, so duplicate entries no longer hide models on later pages or incorrectly mark complete catalogs as truncated.
- `/provider` no longer splits emoji or other multi-code-point characters when it shortens long model IDs and catalog URLs with a middle ellipsis.
- Tasks correctly mark saved output as truncated when prepending an error drops output bytes.
- Moving foreground tasks to the background now respects the same task history retention limit as starting tasks in the background.
- `/tasks` reads task logs only while the Output tab is visible.
- Run summaries now end with `Failed` instead of `Done` when the run's final turn ends with a provider error. A run that an automatic retry recovers still ends with `Done`, and an aborted run still ends with `Stopped`. See [Run summary](docs/bundled/extensions/run-summary.md).
- `models.json` no longer joins the values on either side of a comment, so `128/* k */000` is reported as a parse error with its line and column instead of loading as `128000`.
- `/provider` leaves `models.json` unchanged and reports a save error when duplicate keys prevent an in-place edit, instead of rewriting the file and dropping its comments.

## [1.5.8] - 2026-11-15

### Changed

- `statusline` live `TPS` now measures the cumulative average through the latest content delta and holds it between batches, instead of falling during each gap. The completed-response calculation is unchanged. See [Statusline](docs/bundled/extensions/statusline.md#line-2--context--speed-left--usage-right).

## [1.5.7] - 2026-11-14

### Changed

- The bundled `ice-cream-dark` and `ice-cream-light` themes rework their reading ladder.

### Fixed

- `/btw` keeps following the latest answer after shrinking content or resizing the terminal clamps a scrolled panel to its bottom, including after a boundary wheel or Down event that does not move the viewport.
- `statusline` `TPS` no longer reports speeds several times too high when a response carries reasoning tokens that never streamed, or when a gateway buffers the stream and flushes it at once. The settled value now divides provider output by the request duration and excludes the first-token wait only for the share of output that streamed. A response that cannot be measured shows no `TPS` instead of the previous response's value, and the live value no longer freezes at its last peak. See [Statusline](docs/bundled/extensions/statusline.md#line-2--context--speed-left--usage-right).

## [1.5.6] - 2026-11-13

### Added

- `statusline` now displays live and settled decode-only `TPS <n>` beside `CTX` for the latest main-session assistant response (excluding TTFT and tool execution time), colored across five 50 tok/s tiers (`thinkingLow` through `thinkingMax`) and cleared on model switches.
- `/btw` supports mouse-wheel scrolling in fullscreen mode isolated to the BTW panel without stealing editor focus or scrolling the main transcript.

### Changed

- `/btw` now grows up to half of the terminal height (capped safely on very short screens) and moves a simplified `scroll · ↓output · elapsed` summary into the top-right border while keeping the bottom border clean.

## [1.5.5] - 2026-11-13

### Added

- `/provider` setup runs through to the model list: after the API type and `baseUrl`, Enter on `apiKey` fetches the endpoint's models, ready to check and import. Escape on `apiKey` (a keyless local server) lands on Fetch models without sending a request. See [Adding a provider](docs/bundled/extensions/provider.md#adding-a-provider).
- `/provider` shows where a custom provider's requests go, such as `Requests go to https://gw.example/v1/messages`, and warns when `/v1` is doubled. A fetched model list does not prove the `baseUrl` shape is right, because discovery accepts both. See [Authentication](docs/bundled/extensions/provider.md#authentication).
- `/provider` deletes a model from the left column with `Ctrl+X` (`app.provider.removeEntry`) after a confirm, and resets a built-in model's overrides the same way. In Fetch models results, `Ctrl+A` (`app.provider.checkAll`) checks every listed model, following the filter.
- `/provider` marks the session's model `· in use`, heads an empty model list `MODELS · none yet`, and shows `Saved` in the title once edits are written.

### Changed

- `/provider` API Type pickers no longer present `openai-completions` as the usual choice. `anthropic-messages` and `openai-responses` now lead the list, a new provider's picker starts on the first entry, and each common tag names the route it calls (`OpenAI /v1/chat/completions`) instead of describing its popularity.
- `/provider` uses an 18-row body on tall terminals, so a model's page fits without scrolling; short terminals keep 14 rows. Leaving an editor returns the provider list to that provider's row.
- `/provider` Use built-in data lists candidates as `1.0M ctx · 131k out · img · think`, dims fields the model already has as `· already set`, counts what will be written (`Apply 2 fields`), and shows cost as the model page does (`0.6 / 2.5 / 0.15 / 0`).
- `/provider` compat pages describe the selected key, list keys with their full description, and open a choice on its current value. Every filter input is labeled `Search`, and footers list only the keys the selected row answers to.
- `/provider` token fields show a short form beside counts of 100,000 or more (`1048576 · 1.0M`).

### Fixed

- `/provider` confirmation questions wrap instead of being cut off, and a note beside a field no longer turns into `...` while the field is edited.
- `/provider` validates JSON compat fields against the active API's schema, preserves `/* ... */` block comments in `models.json`, writes backups atomically, and omits pending-deleted providers from listings.
- `cached-compaction` preserves prompt/tools on snapshots without a leading system message and avoids appending stale cards when another compaction extension overrides the summary.
- `tool-presentation` no longer shadows MCP fallback renderers for disconnected servers, and clearing pending tools no longer prematurely disposes rows still mounted in the transcript.
- `/config` preserves `skillInvocationOverrides` and `autoload: false` when toggling package resources and matches package overrides across resource patterns.
- `search` bounds HTTP/protobuf response and workspace file reads, repairs unquoted planner keys without altering string literals, and recovers from transient `rg` indexing failures.
- `SessionManager` excludes `.tasks-late.jsonl` sidecars from session discovery, `AgentSession.setModel()` schedules queued background completions, `SettingsManager` handles prototype-named extension namespaces safely, `question` defers pre-aborted dialog resolution, `statusline` uses `ModelRuntime.isUsingSubscription()` so subscription indicators match the native footer and `/btw`, and `schemas/keybindings.schema.json` includes current `/provider` bindings.

## [1.5.4] - 2026-11-10

### Added

- Adopted upstream v1.5.2: when a session's working directory no longer exists, interactive mode offers **Continue**, **Fork**, or **Cancel** at startup, in `/resume` and `/import`, and for `ctx.switchSession()`. **Fork** copies the session into the current directory with a new ID, leaving the original unchanged and avoiding the same prompt on the next resume. See [Session Storage](docs/sessions.md#session-storage).

### Fixed

- Adopted upstream v1.5.2 fixes:
  - A failed `/import` caused by a missing working directory no longer leaves a copied session behind, and retrying with **Continue** no longer creates a second copy with the same session ID.
  - Anthropic OAuth requests no longer report an outdated Claude Code version.

## [1.5.3] - 2026-11-10

### Added

- Adopted upstream v1.5.1:
  - `pi auth login <provider>` and `pi auth logout <provider>` manage credentials from the shell without starting a session; `--api-key` saves an API key and `--no-browser` uses device-code or copy-code sign-in. Logging in to Radius also configures the Radius MCP server. See [Credential commands](docs/usage.md#credential-commands).
  - Anthropic sessions use message threads: each request sends only the new messages and falls back to the full request when earlier context changed. On by default for `anthropic` on `api.anthropic.com`; set `compat.supportsMessageThreads` in `models.json` for gateways that forward the `thread` field, or to turn it off.
  - `pi.registerMarkdownTransformer()` takes `{ messageTypes }` to opt into `custom`, `summary`, and `changelog` Markdown, and the built-in Mermaid renderer draws diagrams in expanded branch and compaction summaries. See [Extensions](docs/extensions.md#piregistermarkdowntransformertransformer-options).
  - `pi update` lists each updated package with its npm version or git commit change and distinguishes unchanged, skipped, and warned updates; `PackageManager.update()` reports each change as a `result` progress event.
  - `ctx.ui.custom()` overlays honor `blocked` and report blocked program status until they call `done()`.
  - Claude Fable 5.2 on `anthropic`, the `qwen-token-plan-individual-cn` provider, GLM 5.3 for Qwen Token Plan Individual, and Microsoft-Decision-1 classification through GitHub Copilot, including codemode `models.classify()`.
  - `compat.promptCacheKeyMode`, `compat.requiresNonNullAssistantContent`, and `compat.requiresToolsWithToolHistory` for OpenAI-compatible endpoints. See [Models configuration](docs/models-configuration.md).
  - `ReadOperations.createReadStream` lets custom read backends stream large files.
  - Syntax highlighting for Dart, Nix, Groovy, and Gradle files.

### Changed

- Refined the model-facing descriptions and prompt guidance for `question`, `tasks`, and `deepwiki`: shorter capability snippets, less duplication between tool descriptions and parameter schemas, and clearer background-task completion and polling rules.
- Startup is faster: the `pi` command reuses compiled code through Node's compile cache (`NODE_DISABLE_COMPILE_CACHE=1` turns it off), and uncommon syntax-highlighting grammars load after the interactive UI is ready, so they are not loaded at startup in print and RPC modes.
- Adopted upstream v1.5.1:
  - **Breaking:** custom `GrepOperations.readFile` callbacks are no longer called; grep takes context lines from ripgrep. To search a remote system, override grep's `execute()`.
  - **Breaking:** OpenAI-compatible models omit `tools` instead of sending `"tools": []` when all tools are disabled. Set `compat.requiresToolsWithToolHistory: true` for proxies that require the field once the history has tool calls.
  - `cacheWarming` defaults to `"idle"`: eligible prompt caches stay warm for up to 30 minutes between runs when a refresh is expected to pay for itself. Set `"cacheWarming": "streaming"` for the previous behavior. Consecutive warms show as one `Cache warmed: $<total>` line.
  - Default models moved to newer models at the same or a lower price, including Claude Opus 5.5 for `anthropic` and `amazon-bedrock`, GPT-6.1 Sol for `azure`, and Gemini 4 Argon for `google` and `google-vertex`.
  - `/login` and `/logout` list the preferred partners Radius and OpenRouter first, marked with `✦`, then all other providers alphabetically. OpenAI Codex is shown as "OpenAI Codex" again.
  - Terminal Mermaid rendering supports more diagram types, including pie charts, author-defined styles, and clickable labels on terminals with hyperlink support.
  - `reload()` from the SDK or RPC throws while a response or compaction is running instead of replacing extensions under it.
- The find tool uses upstream's Windows path matching instead of this distribution's fallback: `src\**\*.ts` patterns work, `src/**/*.ts` also finds files directly in `src/`, and results no longer depend on the installed fd version.

### Fixed

- Restored syntax colors in saved and streaming `write` previews after deferred grammars load or the theme changes.
- Adopted upstream v1.5.1 fixes:
  - The read tool streams files and the edit tool computes its diff before writing, so neither runs out of memory on large files; edit also keeps the line endings of untouched lines in mixed CRLF/LF files.
  - grep `glob` patterns are relative to `path`, context lines come from ripgrep instead of reading every matched file, and `limit: 0` in find and ls means 1. Truncation no longer cuts an emoji or other non-BMP character in half.
  - The bash tool reports the shell's exit code when a background process kept the output open until the timeout, and the powershell tool no longer reports exit code 1 under Windows PowerShell 5.1 when a successful native command's stderr was redirected.
  - Ctrl+V pastes clipboard images and text on Windows and WSL; both Ctrl+V and Alt+V are default paste shortcuts there.
  - OAuth logins no longer fail with `invalid_grant` after Pi exits during a token refresh: exit waits for the refreshed token to be saved. RPC and print mode shutdown is no longer cut off by a stdin EOF or a single signal.
  - RPC mode honors an extension's `ctx.shutdown()` while idle.
  - MCP: a failed token refresh no longer breaks a sign-in in progress, `/mcp` sign-in no longer hangs on "Connecting…", `pi mcp list` sends provider login tokens, and stdio and Streamable HTTP transports handle large, oversized, and CR-only messages correctly.
  - Prompt template arguments keep apostrophes inside words and unmatched quotes as text.
  - Images in steering and follow-up messages are resized like images in idle prompts, and repeated image reads no longer abort Pi on macOS arm64.
  - `ctrl+o` expands the output of `!` and `!!` commands run while the agent is working, large pasted text survives editor switches and custom UI, and deleting a paste marker no longer corrupts later markers.
  - Ctrl+P switches to the only model in scope, the model selector keeps its selection when a background refresh arrives, and resuming after `/tree` keeps the live thinking level.
  - `/reload` and session switches remove every extension overlay, extension selection dialogs scroll within ten options, and `pi config` honors `keybindings.json`.
  - Extensions loaded through symlinked paths resolve their dependencies, and `tool_search`, `searchTools()`, and codemode read tool schemas behind local `$ref`s.
  - Provider fixes for Anthropic strict tools and `$defs`, OpenRouter output limits near a full context window, OpenCode Go Claude thinking signatures, Azure GPT-6 context windows and long-context pricing, Claude Sonnet 5 temperature, OpenAI Responses `session-id` headers, and dropped streams that were not retried.

## [1.5.2] - 2026-11-03

### Added

- `/provider` now edits built-in providers. The list shows the configured built-ins and finds the rest by search, `/provider <id>` completes built-in ids, and a built-in opens with its catalog values shown dimmed. `Built-in models` lists the provider's catalog and opens a model's page over the list; the page writes only what changes to its `modelOverrides` entry, and an overridden model also gets a row under `MODELS`. `Reset to built-in` clears one model and `Reset provider` the whole entry. See [Built-in providers](docs/bundled/extensions/provider.md#built-in-providers).
- `/provider` has `Advanced` pages for the models.json fields without a dedicated row: provider `name`, `headers`, `authHeader`, and provider-level `compat`, and model `headers`, `samplingParams`, `samplingParamsByThinkingLevel`, `promptCache`, `inputLimits`, and `cost.tiers`. Values are one-line JSON checked against the models.json schema, and on built-in models they write `modelOverrides`. See [Advanced fields](docs/bundled/extensions/provider.md#advanced-fields).
- `/provider` adds a provider in one Enter: Enter on a search with no match creates that id and opens it on the API Type picker with `openai-completions` highlighted, and Enter there opens `baseUrl` for editing, then moves on to `apiKey`, each showing its expected shape as a placeholder. API pickers describe the common protocols, and a new provider left with only an API type or name is not kept. See [Adding a provider](docs/bundled/extensions/provider.md#adding-a-provider).
- `/provider` lists only custom providers and configured built-ins, each built-in noting its credential source (`API key`, `OAuth`, `env DEEPSEEK_API_KEY`, ...). The other built-ins move to a dim `More built-in providers` row with its own search, and a main-list search still reaches them. See [Usage](docs/bundled/extensions/provider.md#usage).
- `/provider` renames the API Auth page to Authentication. On a built-in provider it leads with the credential Pi uses, masked (`API key ••••abcd · saved by /login`, `OAuth · <account> · expires <time>`, `from env DEEPSEEK_API_KEY`), takes a typed or pasted key and saves it as `/login` does, and offers `Log out` while `auth.json` holds a credential. Footer hints now name each row's action. See [Built-in providers](docs/bundled/extensions/provider.md#built-in-providers).
- `/provider` token fields accept `500k`, `1.5m`, and `500,000`.
- Added `ModelRuntime.describeCredential()`, a non-secret summary of a provider's stored or session credential: the last four characters of a long API key, or an OAuth login's expiry and account.

### Changed

- **Breaking (keybindings):** the Question dialog pages its details with `tui.editor.pageUp` / `tui.editor.pageDown` (Page Up / Page Down). Like upstream v1.5.0's focused lists, it receives those keys in fullscreen mode while it shows choices, so the transcript no longer needs its own paging actions. `app.question.pageUp` / `app.question.pageDown` and their Alt+Up / Alt+Down defaults are removed; move custom bindings to the editor actions.
- Built-in extensions load in upstream's order (`llama.cpp`, `codemode`, `tool-search`, `mcp`) followed by this distribution's, so tools and commands list in that order.
- `/provider` saves models.json edits in place, keeping comments, trailing commas, key order, and untouched formatting instead of rewriting the file as two-space JSON. Clearing a value removes its key and any parents it empties.
- `/provider` thinking levels offer exactly `Custom: <value>`, `Default`, and `Hidden` with the current one marked, and Custom edits its effort in place instead of opening another screen.
- `/provider` shows a model's four cost rates inline (`cost: 10 / 50 / 1 / 12.5`, `-` when unset) instead of input and output only; the sub-pane names each rate.

### Fixed

- `/provider` wraps long errors, such as a failed model fetch, instead of cutting off the status and server message, and the connection page drops its environment-key note as soon as an `apiKey` is set there.
- `/provider` rejects new provider ids containing spaces or starting with `/`, so a slash command typed into the open panel no longer creates a provider. An inner `/` is allowed, since `provider/model` references now match the longest known provider id.
- `/provider` no longer shows `Saving…` in the title for a new provider that is not written until it has a `baseUrl`.
- `/provider`'s Fetch models status no longer reads "1 models".

## [1.5.1] - 2026-11-02

### Fixed

- Restored themed Agent tool-call rows in `/tasks`: structured live activity data now shares one renderer with the Transcript, including running elapsed time and omitted-call counts, while the bounded plain-text display remains the fallback. The core Tasks API still stores data only and has no Theme or presenter callback dependency.

## [1.5.0] - 2026-11-02

### Added

- Entry renderers receive `outputPad`, the horizontal padding from the `outputPad` setting, as message renderers already do. The run summary and cached-compaction lines follow it instead of a fixed padding of 1.
- `AgentSession.shutdownTasks(graceMs?)` closes task admission, aborts the main agent and drains task executors in one call, and `AgentSession.withTaskNotificationsPaused(operation)` holds completion delivery for the duration of an async operation.
- Adopted upstream v1.5.0:
  - Extension packages can show their changelog after an update: on the next fresh launch Pi shows entries newer than the last seen version under "Extension Updates", read from `pi.changelogPath` or the package's `CHANGELOG.md`. `collapseChangelog` condenses them to one line per package. See [Show a changelog](docs/packages.md#show-a-changelog).
  - `pi update` can update Pi through a wrapper or another package manager: set `PI_SELF_UPDATE_COMMAND` or the global `selfUpdateCommand` setting, with `{packageName}`, `{version}` and `{installSpec}` filled from the newer npm release. See [Custom update command](docs/usage.md#custom-update-command).
  - GPT-6.1 Terra through OpenAI, Azure OpenAI Responses and OpenAI Codex, with tool search, mid-conversation thinking-level changes and thinking `off`; Codex offers a 500K context window.
  - `pi.exec()` accepts `maxBuffer` (stdout and stderr combined, default 256 MiB), and its result reports `truncated` when output exceeded it.
  - Tool render contexts and message and entry renderer options provide `keyText()` and `keyHint()`, which format the user's configured keybindings even when an extension resolves its own copy of the package.
  - `MarkdownTransformContext` carries the persisted session-entry `messageId` and ISO `timestamp` when rendering saved entries.
  - Inline `ctx.ui.custom()` components accept `blocked` to report that Pi is waiting for the user. See [TUI components](docs/tui.md).
  - Device-code login opens the verification page and copies the code on Enter; providers can turn either off with `openBrowserOnConfirm: false` or `copyCodeOnConfirm: false`.
  - `Usage.cost.totalFromProvider` distinguishes billed totals from catalog estimates, and pi-messages providers such as Radius record a concrete `responseModel`.

### Changed

- `AgentSession.tasks` is typed as the public `TasksContext`, the same capability extensions get as `ctx.tasks`. Use `session.shutdownTasks()` instead of `session.tasks.shutdown()`; a host can no longer enable background execution directly, only through `bindExtensions({ tasksEnabled })`.
- Every background request a host does not allow is rejected with the same message: "Background execution is not available in this host. Run with background: false or omit background. No work was started."
- `ExtensionContextActions.getTasks`, `getExtensionSettings`, `setExtensionSettings` and `getContextSnapshot` are required. A host that binds an `ExtensionRunner` itself must supply them; `AgentSession` already does.
- Tool renderers register row cleanup with `context.onDispose(cleanup)`. The shell no longer calls `context.state.dispose()`; a renderer that set it registers the same cleanup with `onDispose` instead. A cleanup that throws no longer interrupts disposal of the row or of the rows cleared after it.
- Background completion notifications are notifications only: the executor's label, outcome, duration, short ID, title and any error. Expanding one no longer repeats the input, facts, output and log path, so a background Agent's notification matches its settled foreground result; those details remain in `/tasks`. Saved messages from older formats show their first few lines.
- A running Agent's `/tasks` Output shows its published plain tool-call list instead of a separately styled one; the styled list remains in the Transcript's expanded row.
- **Breaking (extension API):** adopted upstream v1.5.0's tool argument validation on `@earendil-works/pi-schema`. TypeBox features outside JSON Schema (`Type.Refine()`, `Type.BigInt()`, `Type.Undefined()`, codecs, `Format.Set()` formats) no longer apply to tool arguments; plain JSON Schema tools, including MCP tools, get the same coercion as TypeBox tools. Validation failures list pi-schema's messages (`- path: missing`, `- limit: expected number, got string`), still followed by this distribution's field hints and bounded argument echo. See [Tool parameter schemas and TypeBox](docs/extensions.md#tool-parameter-schemas-and-typebox).
- Adopted upstream v1.5.0:
  - Extensions keep importing `Type`, `Static` and `TSchema` from `@earendil-works/pi-ai`, which Pi maps to pi-ai's compat entry plus its own TypeBox; `StringEnum` there stays a TypeBox schema. Built-in tool factories return `TypeBoxAgentTool`.
  - MCP OAuth sign-in uses Pi's Client ID Metadata Document when the authorization server supports it and registers a client otherwise. `oauth.clientRegistration` defaults to `auto`; `pi mcp add --oauth-client-registration` sets it. See [MCP](docs/mcp.md#authenticate-with-oauth).
  - `/model` and `/scoped-models` show a model's name next to its ID when the name adds words the ID lacks.
  - The default OpenAI model is `gpt-6.1-sol`, and the built-in catalog moves to models.dev v2: realtime and image-only models are no longer offered as chat models.
  - Large streamed tool calls are parsed once per delta, and tool rows and streamed answers reuse highlighting and rendered Markdown instead of repeating the work on every update.
  - Windows path comparisons are case-insensitive throughout, replacing this distribution's narrower fix for project trust and context files.
  - Updated `minimatch` to 11.0.3 against amplified glob patterns, `undici` to 8.12.3 and the Gondolin extension example to 0.14.0 for security advisories.

### Removed

- `ctx.ui.addTranscriptNote()` and `ExtensionTranscriptNoteOptions`. Append a custom entry with `pi.appendEntry()` and render it with `pi.registerEntryRenderer()` instead: the line is saved in place and needs no replay on resume or branch navigation. The run summary works this way.
- `TaskRuntimeOptions.backgroundAllowed`. A standalone `TaskRuntime` that must not run background work stays disabled (`enabled: false`); `createAgentSession({ backgroundAllowed: false })` is unchanged.
- `TaskExecution.present` and `TasksContext.presentOutput()`. Task executors declare data rather than UI: `/tasks` shows a running task's published `display`, and the Tasks API no longer depends on the interactive theme.
- Adopted upstream v1.5.0: the native OS `sandbox/` extension example and its dependency. Use the [Gondolin example](examples/extensions/gondolin/) or the [containerization guide](docs/containerization.md).

### Fixed

- An editor submit handler sees `kind: "command"` only for input Pi dispatches as a command. A slash name followed by a newline or tab, such as `/model\nexample`, is classified as a prompt, matching how it is submitted.
- `AgentSession.waitForQuiescence()` and the `session_quiescent` event now also resolve when input queued with `steer()` or `followUp()` on an idle session holds back a pending background completion. `isQuiescent` already reported `true`, but waiters stayed pending until some later event.
- Collapsed thinking with an empty hidden-thinking label renders nothing, including no blank rows before answers and tool calls (adapted from upstream v1.5.0's fix for hidden thinking).
- Adopted upstream v1.5.0 fixes:
  - Fixed a saved "Do not trust" decision being ignored for projects without trust-requiring resources; a saved decision in `trust.json` now takes precedence over auto-trust.
  - Fixed Windows paths differing only in casing loading `~/.agents/skills` twice, re-asking for saved project trust, hiding sessions from `--continue` and `/resume`, and stopping `pi remove` from matching local packages.
  - Fixed `pi.exec()` crashing on output larger than a string can hold, corrupting UTF-8 split across chunks, returning empty stderr when spawning failed, and never returning when a command ignored SIGTERM.
  - Fixed `Shift+Enter` queueing a follow-up in Apple Terminal setups that send `ESC` + Return, and Kitty-protocol F1–F12 shortcuts not being recognized.
  - Fixed the working status (OSC 7501) disappearing in Rex and iTerm2 during regular-mode runs.
  - Fixed compaction, branch summaries and bug-report summaries in SDK sessions passing a stored OAuth token as an explicit API key, and `/tree` branch summaries ignoring the thinking level, failed replies and context edits.
  - Fixed a redundant system prompt update when an extension reordered the same active tools.
  - Fixed failed session writes leaving entries in memory that were absent from disk, and slow session forking on filesystems where opening files is expensive.
  - Fixed a configured package that fails to install crashing startup; Pi now warns, skips it and retries on the next start or `/reload`. `pi -e` npm and git packages are refreshed instead of staying on their first download.
  - Fixed `pi install` and `pi remove` nesting `package-lock.json` entries through a symlinked agent directory, and printing npm audit and funding advice.
  - Fixed `pi update` on Windows stopping when another session held a git extension's files open, and `pi update --extensions` reporting success when npm's stale metadata left a package at its old version.
  - Fixed MCP sign-in accepting non-HTTP OAuth metadata URLs, `pi mcp login -l` and `logout -l` rejecting `-l`, and login dialogs opening non-web URLs or printing control characters.
  - Fixed `tool_search` and codemode `searchTools()` ranking tools below ones that only mention their name, and finding nothing for non-ASCII queries.
  - Fixed `/model` and `/resume` search matching scattered letters, and `tui.select.pageUp`/`pageDown` being ignored in autocomplete and selectors.
  - Fixed HTML export showing a blank page for very large sessions and omitting system messages.
  - Fixed aborting a bash command on macOS sometimes running the next command in a list, and tool output showing parameters of `ESC[<`, `ESC[=` and `ESC[>` control sequences as text.
  - Fixed the external editor failing silently; Pi reports the exit code or launch failure and keeps the prompt.
  - Fixed image paste, copy and browser sign-in failing silently from deep WSL directories, and startup from a deleted working directory crashing.
  - Fixed resized photos being sent as multi-megabyte PNGs when JPEG was smaller.
  - Fixed skill validation warnings being labeled `[Skill conflicts]`, the model-scope notice staying in the shell after fullscreen exits, and replacing an extension editor while a dialog was open hiding the dialog.
  - Fixed `grep` context lines offset by lone carriage returns, `--model <provider>/<id>` for provider IDs containing slashes, and automatic `fd`/`rg` downloads fetching x86-64 binaries on unsupported architectures.
  - Fixed codemode tool descriptions inlining entire union and multi-line types.
  - Fixed rendering of deeply nested blockquotes, display math wider than the content area, styled words at the wrap width, bare URLs followed by CJK text, Kitty images in padded boxes, fullscreen double-click selection, and terminal titles with control characters.
  - Fixed provider issues: OpenRouter cost totals and `~anthropic/claude-*-latest` thinking, OpenCode Zen and Go endpoints, Zhipu usage-limit retries, LiteLLM context overflow detection, Gemini `const` schemas, Claude system-message ordering and capped effort levels, Kimi K3.1 Pro settings, OpenCode DeepSeek V4.1 Flash cache retention, GPT-5.4/5.5 after tool calls from another model, Bedrock strict-tool limits, Orca terminal detection, and faux-provider cache-write accounting.

## [1.4.11] - 2026-11-01

### Changed

- Repository and release automation now use `package-lock.json` with npm 12. Published installations no longer pin transitive dependency resolutions through `npm-shrinkwrap.json`; direct dependencies remain exact and CI continues to install a reproducible tree with `npm ci`.

### Removed

- The `tasks` tool's `wait` action and its `waitMs` parameter, along with `TasksContext.wait()`/`waitAny()` and their types. Background completions already wake the model automatically, so the model now continues independent work or ends its turn instead of blocking. Steering no longer has wait-only interruption semantics. Saved `tasks wait` results in old sessions render as their saved text. Hosts that must outlast background work use `AgentSession.waitForQuiescence()`.

### Fixed

- Print and JSON mode now enable managed background execution, so their existing quiescence waits can outlast background work and print the completion turn; RPC mode enables the same execution and delivery path for clients using its quiescence APIs. Ordinary SDK sessions remain opt-in.
- `tasks read` honours `sinceBytes`, so a read continues from the `next sinceBytes` offset it reported. Previously only `wait` applied the offset and `read` silently ignored it.

## [1.4.10] - 2026-11-01

### Added

- `AgentSession.waitForQuiescence(signal?)`, `AgentSession.isQuiescent` and a `session_quiescent` session event report when no run, compaction, retry, unsettled background task or pending completion turn remains. Failed deliveries do not count, so the wait cannot deadlock on them.
- RPC: `get_state` reports `isQuiescent`, and `RpcClient.waitForQuiescence()` and `collectEventsUntilQuiescent()` wait for background completion turns that `waitForIdle()` and `collectEvents()` miss.
- `AgentSession.acknowledgeTaskDelivery(id)` tells the session that a direct SDK waiter consumed a background result, so the model is not notified about it again.
- Background outcomes of `TasksContext.execute()` carry `reason: "submitted" | "detached"`, so executors no longer re-derive how their caller was released.
- `TaskExecution.present` and `ctx.tasks.presentOutput(id, width, theme)` let an executor render its running task's Output in `/tasks` with its own styling. The presenter lives in memory with the running execution: it is never persisted, absent from snapshots and dropped at settlement, and a throwing presenter falls back to the default view.
- A saved session owns an artifacts directory beside its file (`<name>/` for `<name>.jsonl`). `SessionManager.getArtifactDir()`, also on `ctx.sessionManager`, returns it, or `undefined` for a session that is not persisted. `SessionManager.createAt(path, cwd, options?)` creates a persisted session at an exact path.
- In a saved session, each Agent keeps its complete report (`report.md`) and its child transcript (`transcript.jsonl`, a Pi session file linked to the main session through `parentSession`) in `<session>/agents/<task-id>/`. The `Full output:` path of an oversized report now stays valid after `pi -c` and Tasks retention. Details of a settled Agent show `Tool calls`, `Edited` (files changed through `edit` and `write`), `Report` and `Transcript`, and the report returned to the model ends with `Edited (edit/write): …` when the Agent changed files.

### Changed

- Print mode and `--mode json` wait for background tasks and the turns that deliver their results before printing the final response and exiting, instead of ending the process (and killing the work) after the prompt's own turn. A stderr line names the tasks being waited for. Ctrl+C (`SIGINT`) now cleans up like `SIGTERM` and exits 130; a second signal exits immediately.
- `/tasks` panel:
  - On wide terminals the list takes 40% of the width (34–60 columns). Pane titles and the reading or scroll state live in the borders.
  - The inspector opens with the selected task's full title in bold and a `Label · Status · Mode · runtime` line, separated from the content by a rule.
  - Details starts at the task ID instead of repeating source and status, and long values wrap within their column.
  - Output shows an executor's human-readable display in place of its model-facing result when it has one.
  - A settled report opens at its first line instead of its end, keeps the position you scroll to, and shows its scroll range in the bottom border when it overflows.
  - Only a log streams from its file. A report always shows what its executor published, so an oversized Agent report renders as Markdown from its beginning instead of as a tail preview, and Details labels its saved file `Full report`.
- `/tasks` in a narrow terminal: Escape returns from the inspector to the list and closes the panel only from the list. The footer names the action (`Esc back` or `Esc close`) and drops its lowest-priority hints first.
- `/tasks` notices appear only when an action did not do what was asked, as a toned warning (`!`) or error (`×`) that clears on the next input or after about four seconds. Successful stop and background requests no longer show a message, and a pending stop confirmation marks its target row with `stop?`.
- Agent in `/tasks` and the Transcript:
  - A finished Agent's Output shows only its final report, whatever its outcome; its tool calls no longer follow the report.
  - While an Agent runs, Output is a compact list of its tool calls with no heading: one `glyph tool target · duration` row per call with the tool names aligned (up to 8 characters), a `… N earlier tool calls` line for calls no longer retained, and one line holding the first line of a failed call's error. The expanded Transcript row uses the same columns.
  - Paths inside the Agent's working directory appear relative, with forward slashes; paths outside it stay absolute.
  - Tool-call durations read `42ms`, `6.2s`, then `1m 5s`.
  - A running Agent's tool calls are styled in `/tasks` Output as in the Transcript's expanded row (status-colored glyph, tool name, muted target, dim duration, error line), fitted to the pane width, with the running call's elapsed time. Both views share one renderer, so the Transcript's expanded row now also shows a failed call's error line.
  - Tool-call glyphs are the task status markers used elsewhere in `/tasks`: `×` for a failed call and `○` for a cancelled one instead of `✗` and `⊘`, and a running call shows the animated running-task spinner in the accent color instead of a dim `…`, which was also easy to confuse with the earlier-calls line. The plain fallback shows `›` for a running call.
  - Styled rows right-align durations in one column that ends at the longest row, so short and clipped targets no longer leave their durations at different positions.
- Background-task guidance tells the model to end its turn instead of waiting, because a finished task starts a new turn for it automatically. Agent guidance reserves `background: true` for when there is independent work to do meanwhile and points to the foreground otherwise. Agent and shell handoffs, the post-compaction reminder and the `tasks` prompt snippet no longer suggest `tasks wait`, `tasks` reserves `wait` for when the user asks to block on a task, and an expired wait, including one on a single task, says not to wait again. The default `tasks wait` window grows from 20 seconds to 4 minutes, the longest that keeps the next request inside a five-minute prompt cache; a wait still returns as soon as its task finishes.
- Background completion cards no longer end with "Preview of the saved result.", and a failed shell task's card and model notification state its error once instead of repeating it at the end of the output.
- Deleting a session from `/resume` also removes its artifacts directory and its `.tasks-late.jsonl` sidecar, which were previously left behind. The `trash` CLI receives every path in one call. Files that could not be removed are reported.
- `/tasks` Details no longer repeats a path when a Details row already names the saved output file.
- Concurrency lanes are namespaced by executor kind, so two executors can no longer share a lane by choosing the same key.
- **Breaking:** background work, submitted or detached, is admitted only while the `tasks` tool is active, because the model could otherwise start work it cannot read, wait for or stop. When `builtin:tasks` is disabled or the tool is deactivated, `background: true` and every detach path are rejected without starting anything; work admitted earlier keeps running and delivering.
- **Breaking (extension and SDK API):** a task's `mode` is `background` only once its caller has been released with a background outcome. A detach requested while the executor is still preparing waits for its acceptance, and a task answered inline stays `foreground` everywhere: `tasks list`, the statusline count, the `waitAny` cohort and saved records.
- **Breaking (extension and SDK API):** a terminal task snapshot's `display` comes only from its completion; the last progress display no longer survives settlement. In `/tasks`, `display` replaces the result as the human view instead of being appended to it.
- **Breaking (extension and SDK API):** `ctx.tasks.read()`, `tasks read`, and settled `tasks wait` and `waitAny` calls without `mode` read a report (`output: "report"`, such as an Agent's) from its start instead of its end, as its foreground result and completion notification already do. Logs, such as a shell command's output, still read from their end. An explicit `mode` selects the direction; `sinceBytes` anchors it, with `head` continuing forward from the offset and `tail` keeping the newest unread window.

### Removed

- **Breaking (SDK):** `session.tasks.markDelivered()` and the other delivery-ledger methods of `TaskRuntime` (`pendingNotifications()`, `claimNotification()`, `releaseNotification()`, `holdDelivery()`) are removed, along with `TaskDeliveryLedger`. Completion delivery is owned by the session; use `session.acknowledgeTaskDelivery(id)` after consuming a result directly.

### Fixed

- A standalone `TaskRuntime` with background enabled no longer keeps every settled background record forever and then rejects all background work once its retention limit is reached.
- A task moved to the background while its executor was still preparing, and then answered inline, is no longer reported and saved as a background task.
- Following a report's returned `next sinceBytes` now reads the next forward window instead of skipping to its tail. Continuation offsets use raw source bytes even when output is not valid UTF-8, and expanded `tasks read`/`wait` Transcript rows preserve the same end of the result that was read.
- Timed-out, interrupted and closed task waits release their runtime subscriptions instead of retaining one Promise reaction per observation until settlement.
- `/tasks` no longer polls a log that has no attached output file only to discard the published result it reads; the retention-limit error now names task pins and delivery leases instead of removed runtime claims.

## [1.4.9] - 2026-10-31

### Added

- Fullscreen mode now pins a one-line summary of the nearest user message above the viewport at the top of the transcript, on the user message background. Click the summary to scroll back to the original message; regular mode is unchanged.

### Changed

- User messages no longer have a blank background row above and below the text, and start with a `❯` marker; wrapped lines align under the first text column. In fullscreen mode the pinned summary takes over the message's first row in place as it scrolls out of view, with `↑` in the marker's column.

### Fixed

- On Windows, `read`, `write`, `edit`, `ls`, `grep`, and `find` now resolve paths under the bash mount table, such as `/tmp/...` and `/usr/...`, to the directories bash uses instead of the current drive root. The bundled [Shell paths](docs/bundled/extensions/shell-paths.md) extension reads the mounts from the configured shell.

## [1.4.8] - 2026-10-31

### Removed

- **Breaking (SDK):** `ResolvedResource.skillInvocationOverride` is removed. Package resolution no longer carries invocation policy; the resource loader applies `skillInvocationOverrides` to the loaded skills.

### Fixed

- `/agent` no longer flashes the editor when moving between its settings panel and the model or effort picker; every page now stays in one dialog.
- Skill invocation overrides now mean the same skill in loading and `pi config`:
  - Relative keys resolve against the settings file that declares them, so a project key no longer changes a global skill at the same relative path.
  - `pi config` recognizes `./`-prefixed keys and a file key that wins over its directory alias, and replaces every alias of a skill when it writes.
  - `pi config` edits a project package entry such as `npm:pkg` for a global `npm:pkg@1.0.0` by package identity instead of adding a duplicate entry. This applies to project overrides of every resource type.
- Skill invocation overrides now apply to skills loaded with `--skill` or provided by extensions, and are applied before an SDK `skillsOverride`, so its result is final.

## [1.4.7] - 2026-10-31

### Added

- `TaskReadOptions` is exported from the SDK and extension API as the named shape of `TasksContext.read()` options (`mode`, `bytes`, `sinceBytes`); the `read` options of `wait()` and `waitAny()` are subsets of it.
- `pi config` now cycles skills through On, User only, and Off, with project-local inheritance and explicit overrides. User-only skills stay available through `/skill:name` without being advertised to the model; the same policy is available through `skillInvocationOverrides` in global, project, and package settings.

### Changed

- Refined Agent delegation prompts to keep design and substantial coding in the main session while giving Agents clearer guidance for independent research, verification, bounded implementation, parallel writes, and self-contained final reports.
- **Breaking (extension and SDK API):** `TasksContext.wait()` and `waitAny()` now take an options object and return a typed result. `wait(id, { timeoutMs?, signal?, toolCallId?, read? })` returns `{ outcome, waitedMs, task, read? }`; `waitAny({ timeoutMs?, signal?, toolCallId?, read? })` returns `{ outcome, waitedMs, task?, read?, running }`. `outcome` is `settled`, `timed_out`, `interrupted`, or `closed`, plus `no_tasks` for an empty `waitAny` cohort. The runtime now owns the whole `tasks wait` delivery protocol: it holds delivery before the wait, reads, registers the persisted-result receipt for the given `toolCallId`, and then releases, and it applies steering interruption itself. `interruptSignal` parameters, `TasksContext.holdDelivery()`, `TasksSessionContext.waitInterruptSignal`, and `TasksSessionContext.prepareWait()` are removed; `TasksSessionContext` keeps only `stoppedByTreeNavigation()`. Hosts embedding a `TaskRuntime` can supply `TaskRuntimeOptions.waits` for the same behavior. `holdDelivery()` remains on `TaskRuntime` for host delivery code.
- **Breaking (SDK):** `TaskRuntime.pause()` is removed; delivery pausing has one owner, `session.pauseTaskNotifications()`. `TaskRuntime.pendingNotifications()` and `claimNotification()` no longer return nothing while delivery is paused.
- **Breaking (SDK):** `AgentSession.tasksStoppedByTreeNavigation()` is removed; use `session.tasks.session?.stoppedByTreeNavigation(targetId)`.
- DeepWiki's transport now reuses the shared layers instead of its own copies: requests go through the management HTTP retry helper, the body is read with the shared bounded reader, and the response envelope is validated with `@earendil-works/pi-mcp`'s JSON-RPC parser. Behavior is unchanged except for retries: DeepWiki now retries network failures and HTTP 408, 425, 429, 500, 502, 503, and 504 (it previously retried every 5xx and 429), retries immediately instead of waiting 1s then 2s, and no longer retries a connection that drops while the body is being read. The 45-second limit is now one budget for the whole call, retries included. Timeouts and caller cancellation still are not retried.
- The cached-compaction card is now a one-line footnote under the compaction summary, `From cache · CH 98.8% · ↓2.8k · 18s`, in the footer's `↑ ↓ R W CH` units, with the cache hit rate colored by how well the cache was reused. It no longer has its own title, labels only automatic compaction (`auto`), and expands with the summary (Ctrl+O) to show the reason and the prompt split into cached, written and uncached tokens.
- Shell tools called without an extension context now run as a foreground task, matching the session path: an already aborted signal rejects with the signal's reason, an invalid `timeout` is rejected before the command starts, and an output-capture failure cancels the command and reports its error.

### Fixed

- The `/tasks` footer now advertises the background key only when the task can move right now. It no longer offers it while every background slot is taken; pressing the key then still explains the limit.
- Entries an extension appends in a `session_compact` handler now appear after the compaction summary in the live transcript, as they already did after resuming the session. The cached-compaction card uses this and is saved with the compaction itself instead of on a later tick, so closing the session right after compacting no longer drops it.

## [1.4.6] - 2026-10-30

### Added

- Task executors can declare a concurrency lane (`{ key, limit }`). Work beyond the limit waits as a visible queued task that can be moved to the background or cancelled before it starts; Agent uses a four-slot lane, so a queued background Agent now returns its Task ID immediately instead of blocking the parent.

### Changed

- Running `tasks read` now returns a one-line Agent status, such as `Agent running · 3 tool calls · latest: bash npm test`, instead of the Tool-call list. Tool calls stay in `/tasks` Output as human-only display text, and the final report remains the only content the parent model receives from an Agent.
- **Breaking (extension API):** Task executors now declare their presentation as data: `label`, `input`, `facts`, and an `output` kind of `log` or `report`. These replace `command`, `cwd`, `info`, and `exitCode`. `TaskControl` gains `publish({ result, display?, usage? })`, `attachOutput`, and `cancel`. `TaskExecutionError` and `TaskCompletionSnapshot` are removed. The `/tasks` panel and completion cards render every executor the same way, and the shell reports its exit code as an `Exit` fact.
- A background Agent's completion now delivers its report from the beginning, whole when it fits the 48 KiB notification budget, as its foreground result would. Previously only an 8 KiB tail reached the model, which could drop the report's summary.
- Each task settlement now appends one version-3 `task-record` entry holding the terminal snapshot and its usage, replacing the separate `task-result` and `task-usage` entries. Completion message details are `{ version: 3, task }`. Older result records are not restored as history, but usage from released sessions still counts toward session totals.
- The `/tasks` panel now uses one row per task: a status glyph, the source such as Bash or Agent, the title, and right-aligned elapsed time. The inspector opens with a `Bash · Running · 12s` header beside its Output/Details tabs, and Details starts with Source, Task ID and Status. Enter opens the selected task. The stop question moves to the footer, so the list and output stay visible. Reopening the panel selects the newest task started since it last closed. Grouped help lists each key once, and single-letter keys display as typed (`k`, not `K`).
- Agent Output in `/tasks` updates as soon as the Agent publishes, rather than on the next one-second poll. Its Tool calls use the Transcript form, `✓ read README.md · 4ms`, instead of raw JSON arguments.
- Refined `/agent` into a compact, aligned Model/Effort panel with inline inheritance markers, requested-to-effective effort conversions, and an always-visible action that resets both overrides together. Agent now reuses the searchable native model and thinking pickers without changing the parent session or global defaults.

### Fixed

- Selection-only native pickers show working confirmation and cancellation hints without advertising unavailable global-default saving or main-session thinking controls.

## [1.4.5] - 2026-10-30

### Added

- Reintroduced lightweight delegation through the bundled `Agent` extension and tool. Independent calls run concurrently with one-line Transcript status, `/agent` model and thinking overrides stored in `settings.json`, and independent `/tasks` rows whose Output shows live activity or the final Markdown report and whose Details shows the full prompt and execution configuration.
- Agent workers use `read`, `bash`, `edit`, and `write`, with shell commands covering discovery and search. Reports longer than 24 KiB preserve their complete text in a managed temporary Markdown file and return a bash-style `Full output` path for `read` or `tasks read`.
- Restored global `extensionSettings` namespaces and the guarded `ctx.getExtensionSettings()` / `ctx.setExtensionSettings()` API, now used by Agent and covered for concurrent persistence and stale contexts.

### Fixed

- Agent startup now preserves project trust and trusted project execution settings. Cancellation during initialization or prompt preflight stops the worker before it can make model requests or file changes.
- Agent Transcript rows reserve room for status and `/tasks` guidance before truncating long labels, and their repaint clocks stop on handoff or disposal. `/agent` can repair malformed model and thinking fields without losing unrelated settings.
- Codemode's `searchTools()` now indexes namespace instructions consistently with `tool_search`. CLI built-ins and SDK factories share the upstream search implementation instead of maintaining a separate copy.

## [1.4.4] - 2026-10-28

### Changed

- Refined `/provider` into a quieter configuration workspace: the provider list is now pure navigation, editor actions are grouped into setup, models, and manage sections, detail panes have contextual titles, save state is visible in the title, and terminals narrower than 72 columns use a single-pane layout.

### Added

- Added interactive run summaries (`Worked for 1m 52s · Done 2026/10/28 13:14`) through the bundled `run-summary` extension. Continuous runs include tools, retries, steering, and queued follow-up work. Persisted run-boundary records restore notes after reload, resume, and branch navigation without entering model context or appearing as chat cards.

## [1.4.3] - 2026-10-27

### Changed

- Increased the `tasks wait` ceiling from 60 seconds to 10 minutes while retaining the 20-second default and steering/abort semantics. Wait limits now have one shared definition, tool guidance uses human-readable units, and duration displays omit zero components (`1m`, `1m 5s`, `1h`, `1h 5m`).
- Moved the complete Tasks management surface into the bundled `tasks` extension: the management tool, `/tasks` panel and command, status/detach controls, keybindings, completion cards, and tree confirmation. Core retains only execution, retention, journaling, usage accounting, and exactly-once delivery behind a small public `TasksContext.session` bridge.
- Collapsed thinking now shows up to three live preview lines while streaming and settles to `Thoughts`, with click-to-expand preserved. A custom `setHiddenThinkingLabel()` now labels active streaming blocks only; settled blocks use `Thoughts`.

## [1.4.2] - 2026-10-26

### Changed

- Refactored compact tool presentation around the upstream tool lifecycle with a bundled TUI-only shell. Native Box rendering is available by disabling `builtin:tool-presentation`; renderer ownership, explicit self shells, and HTML export remain unchanged.

## [1.4.1] - 2026-10-26

### Added

- Added the bundled [Cached compaction](docs/bundled/extensions/cached-compaction.md) extension. Manual and automatic compaction now summarize the prepared conversation directly so providers can reuse prompt cache and summaries can read complete tool output, with native overflow and failure fallbacks and a display-only usage card.

## [1.4.0] - 2026-10-25

### Added

- `tasks wait` can omit `taskId` to wait for the first task already running at call time, returning `no_tasks` immediately when none are active. A settled waitAny delivers only its winner through the persisted tool result; later completions still use ordinary notification delivery. See [Tasks](docs/bundled/tasks.md#management-tool).
- New steering input ends an active `tasks wait` with `interrupted` without cancelling the task, allowing user input or another task's completion to proceed promptly. Follow-up input does not interrupt waits.
- Successful compaction adds one request-local reminder of still-active background tasks to the next main-agent request, preventing duplicate work without persisting the reminder or starting a turn.
- Adopted upstream v1.4.0:
  - A generated [Models Configuration](docs/models-configuration.md) reference documents every provider, model, model override, input-limit, and compatibility field of `models.json`.
  - Codemode `models.classify()` accepts images for TypeSafe Jev and Cloudflare Clef models, and lists Jev 1.14 plus Clef Omni on Workers AI and OpenRouter. Provider-level `compat` applies to classifier models, including the System One `imageInput` and `sendImageOptInHeader` fields.
  - Codemode worker admission waits for a free worker instead of failing immediately, and `PI_CODEMODE_MAX_WORKERS` raises the process-wide worker limit.
  - Rex terminals are detected for OSC 8 hyperlinks, truecolor, and inline images.

### Changed

- Automatic task completion notifications now include an 8 KiB output tail in model context instead of 40 KiB; replay details and expanded cards retain the larger tail, with `tasks read` available for more output. Task tool descriptions and prompt guidance cover waitAny, interruption, and the four wait outcomes.
- Adopted upstream v1.4.0:
  - Compaction and branch summaries use the model's output limit instead of a fixed reserve-derived cap, so long reasoning no longer hits the summary token cap. `reserveTokens` (or this distribution's `triggerPercent`) now only controls when automatic compaction starts.
  - Provider attribution headers now come from pi-ai's client identity. `before_provider_headers` handlers no longer see the OpenRouter, NVIDIA NIM, and OpenCode attribution headers; returning `null` for one still removes it. Cloudflare requests send Pi's detailed `User-Agent`, and OpenCode sends `x-opencode-client` whenever attribution is enabled.
  - The default GitHub Copilot model is now `gpt-6.1-sol`; the default NVIDIA model is `nvidia/nemotron-3.5-super-vl-120b-a12b`; and the default Xiaomi models are `mimo-v2.6-pro`.
  - Grok 4.3 and Grok 4.5 on `xai` offer the `xhigh` thinking level. ChatGPT Business workspace usage-limit errors are not retried and explain how to raise the limit.

### Fixed

- Adopted upstream v1.4.0 fixes:
  - Fixed `models.schema.json` missing field descriptions, which left editors without hints.
  - Fixed `pi update` when `managed-install.json` starts with a UTF-8 BOM.
  - Fixed HTML export showing literal Markdown emphasis markers next to CJK punctuation, and an unclosed `$$` display-math block corrupting later tables.
  - Fixed terminal input modes and the alternate screen staying active when Pi exits without its normal teardown.
  - Fixed concurrent extension dialogs replacing one another and leaving the first promise pending; closing the visible dialog now restores the previous one.
  - Fixed clipboard-helper processes being suspended with Pi after Ctrl+Z on Linux, and pasting hanging afterward.
  - Fixed extensions failing to import `@earendil-works/pi-ai/models` through the extension loader.
  - Fixed `mcp.json` files with a UTF-8 BOM skipping all servers.
  - Fixed `/compact <instructions>` being ignored for a split turn prefix.
  - Fixed resumed sessions and `/tree` navigation leaving extension tools inactive when they registered after the transcript recorded its loadout.
  - Fixed recovery from a response cut off at the output limit leaving orphaned tool results that broke every later provider request.
  - Fixed `grep` honoring `RIPGREP_CONFIG_PATH` and silently changing a regex search to a literal one.
  - Fixed Windows shell discovery for Microsoft Store aliases, PowerShell outside `PATH`, and nonstandard Windows installations; legacy WSL `bash.exe` now receives commands over stdin.
  - Fixed GitHub Copilot sessions with large request bodies returning HTTP 413 instead of compacting and retrying.
  - Fixed `openai-codex` offering models that fail for ChatGPT accounts.
  - Fixed whitespace-only tool output causing OpenAI and Google request errors.
  - Fixed automatic retry for additional gateway failures, Codex proxy disconnects, and transient Vertex OAuth refresh failures.
  - Fixed OpenAI Responses prompt-cache loss after a deferred tool was removed.
  - Fixed Cloudflare Workers AI classifier pricing.
  - Fixed `@` file autocomplete for queries containing regex metacharacters.

## [1.3.1] - 2026-10-22

### Changed

- **Breaking**: removed the undocumented `ctx.getExtensionSettings()` / `ctx.setExtensionSettings()` extension API and the `extensionSettings` settings key. No bundled extension, documented example, or test outside its own suite used it; the `explore` extension that motivated it is no longer bundled.
- Removed the unused `ignoreConfig` option from `createGrepToolDefinition()`; no caller passed it since `code_search` was rebuilt on ripgrep directly.

## [1.3.0] - 2026-10-16

### Added

- Adopted upstream v1.3.0:
  - `sessionShareDestination` setting (`auto`, `gist`, or `radius`) chooses where `/share` uploads, and is also selectable in `/settings`. See [Settings](docs/settings.md#sessions).
  - Changing the thinking level mid-session on OpenAI GPT-6 with an API key preserves the prompt cache.
  - New [Run Pi with NVIDIA RTX and llama.cpp](docs/nvidia-rtx-llama-cpp.md) guide: convert an NVIDIA inference recipe into a llama.cpp router preset.

### Changed

- **Breaking**: the `kimi-coding` provider moved to OpenAI Chat Completions at `https://api.kimi.com/coding/v1`, so `models.json` base URL overrides for it must now include `/v1`. Kimi models accept tools added mid-conversation without invalidating the prompt cache.
- Switching models discards a previous model's thinking blocks instead of showing them to the new model as text.
- Resumed sessions keep the tools activated during the session; `--tools +name`/`-name` layers on top of the restored set, and only `--tools`, `--no-tools`, or `--no-builtin-tools` selects tools explicitly.
- The `@earendil-works/*` packages now pin each other to exact release versions, so a fresh install cannot mix incompatible internal packages.

### Fixed

- `/tasks` below its minimum size (60×14) rendered a three-line notice floating over the transcript while the panel still owned input, so the transcript looked active but would not scroll. The notice is now a centered dialog that covers the screen, and keys other than Escape no longer act on the hidden panel.
- Adopted upstream v1.3.0 fixes:
  - Stopping or timing out a codemode script no longer hangs on a non-interruptible built-in, and repeated timeouts no longer accumulate workers: at most two codemode workers stay alive across all sessions, and at capacity a new script fails immediately. See [Codemode](docs/codemode.md#limits).
  - `--model` now prefers the provider with credentials when several providers offer the model and reports the ambiguity otherwise; `--models` and `enabledModels` add a model offered by several providers for each, with a warning.
  - `read` line-range labels rendered garbage for numeric-string or null arguments in the TUI, session tree, and HTML exports.
  - Prompt templates no longer drop empty quoted arguments (`""`/`''`), which shifted positional arguments.
  - Tool-call parsing no longer drops fields on invalid `\u` escapes such as `\usepackage`, and malformed final tool-call JSON fails validation and shows the raw arguments instead of running partially.
  - Anthropic and Bedrock Claude 400 errors when an error tool result contains images; images are now sent after the turn's tool results.
  - OpenCode Go Gemini 404s (Zen and Go moved to `opencode.ai/inference` endpoints, with Google Generative AI support added) and MiniMax M2.7 "Model does not support this protocol".
  - Auto-retry now covers gateway "Unable to forward upstream stream" and "The service is temporarily unavailable" errors; the latter also broke first-attempt compaction.
  - Thinking no longer renders after the answer when a proxy such as LiteLLM sends reasoning and content in one chunk.
  - Gemini 4 Argon on Vertex failed with "Thinking budget is not supported"; the thinking level is now honored on the Gemini API.
  - Xiaomi MiMo 400 errors at `minimal` thinking; the models now expose only `off` and `high`.
  - `openai-codex/gpt-6.1-sol` uses the 500K context window instead of 272K.
  - Claude Haiku 5.5 and Opus 5 `off` thinking level.
  - An extension's `ctx.ui.custom({ overlay: true })` `done()` closed the topmost overlay instead of its own.

## [1.2.0] - 2026-10-13

### Added

- Adopted upstream v1.2.0:
  - With an OpenRouter key, Pi lists only the chat models that key may use, with the key's context size, max output, and prices; the list refreshes in the background and is saved for offline use, and a regional endpoint set as the `baseUrl` in `models.json` filters to its region. See [Providers](docs/providers.md#openrouter).
  - Published JSON schemas for `settings.json`, `models.json`, `keybindings.json`, and themes under `schemas/`; add `$schema` for editor validation and completion. See [Settings](docs/settings.md).
  - `PI_CLIPBOARD_OSC52=1` also sends copied text to the terminal with OSC 52 after the local clipboard write, so copies reach a remote client's clipboard when Pi cannot detect the remote session, such as a multiplexer attached from another machine. See [Pi Process Configuration](docs/environment-variables.md#pi-process-configuration).
  - Tool definitions can declare `reachesTools(input)` so a tool that reaches other tools says which ones a call may reach; the MCP extension uses it to wait for the servers a call needs and to recognize a replacement `codemode` or `tool_search`. Tool namespaces accept `aliases`, and MCP namespaces use the server name. See [Tool exposure](docs/extensions.md#tool-exposure).
  - Codemode declarations show input constraints (integer, minimum/maximum, pattern, default) and spell out MCP result types; codemode rows show elapsed and total time like bash rows. See [Codemode](docs/codemode.md).

### Changed

- **Breaking**: `before_agent_start` also fires for runs started by `pi.sendMessage(..., { triggerTurn: true })` while idle. `BeforeAgentStartEvent` is now a union on `messageType`: `"user"` events carry `prompt` and `images`, and `"custom"` events carry the starting `message` and no `prompt`. Handlers that should act only on user prompts must check `event.messageType === "user"`.
- **Breaking**: the session counts as busy while a run starts, including during `before_agent_start` handlers: `ctx.isIdle()` is false, `pi.sendMessage()` queues into the starting run instead of failing with "Agent is already processing", and `pi.sendUserMessage()` requires `deliverAs`.
- **Breaking**: themes are validated strictly: only documented top-level fields and color tokens are accepted, so define reusable colors under `vars` and remove unsupported metadata.
- **Breaking**: `pi mcp list --json` reports `resources: true` for servers that offer resources instead of `resources` and `resourceTemplates` counts.
- `showHardwareCursor` uses only the terminal cursor instead of also drawing Pi's reverse-video cursor.
- `serializeConversation()` (compaction, branch summaries, bug reports) omits thinking blocks.
- Removed the unpublished experimental server, client, and plugin stack (`src/experimental`, `src/cli/experimental`) and the `@earendil-works/pi-client`, `@earendil-works/pi-protocol`, `@earendil-works/pi-server`, `@earendil-works/pi-durable`, and `@earendil-works/chord` dependencies that only it used.
- Rewrote the `code_search` and `web_search` tool descriptions to state each tool's capability and what it returns, moving the routing rule into prompt guidelines, so neither description enumerates example scenarios.
- `code_search` runs ripgrep directly instead of through Pi's `grep` tool, so the search model's every include and exclude glob and smart case now apply, `.git` is no longer searched, and a search with more than 40 matching lines leads with its matches per file instead of an arbitrary first 40.
- `code_search`'s directory tree now lists exactly the files ripgrep would search, following every `.gitignore`, `.ignore`, and `.rgignore` and always skipping dependency and cache directories such as `node_modules`, instead of hiding a fixed list of names that included `build`, `dist`, and `vendor`, and marks directories with a trailing slash; a `tree` too large for one result is shown fewer levels deep instead of being cut off.
- `code_search`'s `readfile` states the file's length, says which line to continue from when it clips a read, and refuses binary files.
- `web_search` now tells the model the current month so queries for recent releases use the right year, and asks it to cite the results it relies on as markdown links.

### Fixed

- Adopted upstream v1.2.0 fixes:
  - Print mode (`-p`) exiting 0 without a warning when the final response was cut off at the model's output token limit; it now prints the partial text, writes a warning to stderr, and exits 1.
  - A symlinked `AGENTS.md` in a git worktree nested inside its main repo caused no project context file to load.
  - Key bindings that name a shifted symbol, such as `+` or `ctrl++`, did not match under the Kitty keyboard protocol or modifyOtherKeys.
  - Reading or writing `auth.json` on Windows failed with `EPERM` when the previous lock folder was still being deleted; Pi now retries briefly.
  - Mistral streams were aborted mid-generation after the request timeout; the timeout now applies only to waiting for response headers.
  - Anthropic requests failed when the provider rejected the strict tool set for grammar size, tool count, or union limits; Pi retries once with preferred tools non-strict.
  - Focused fullscreen overlays blocked mouse-wheel scrolling of the transcript, and fragmented terminal color replies leaked hex values into the prompt.
  - Codemode blocked the process for seconds to minutes after scripts with many `text()` calls, ignored a `// @options:` line that was not the script's first line, and failed under `node --watch` on Node 24 or 26.
  - MCP servers with resources registered no tools until every resource was listed, MCP tool calls failed on non-object structured content, and cancelled or timed-out calls were still sent after an OAuth refresh finished.
  - `~` was not expanded in `!pattern`, `+path`, and `-path` entries of the `extensions`, `skills`, `prompts`, and `themes` settings.
- `code_search` no longer reads or searches ignored files such as `.env` when the search model names them directly; ripgrep searches a path it is handed even when that path is ignored.
- The `/search` notice in a non-interactive session now reports the credential's source; it previously printed the literal text `$credential.source === "env" ? ENV_KEY : credentialPath()` and `$ENV_KEY`.

## [1.1.0] - 2026-10-08

### Added

- Added the bundled [Devin Search](docs/bundled/extensions/search.md) extension. `code_search` finds where behavior lives in the local repository: Devin's SWE-grep model plans `rg`, `readfile`, and `tree` commands that run locally, confined to the working directory, and returns files with line ranges. `web_search` returns titles, URLs, and query-relevant page excerpts. In the transcript each call is one line with its query and result count; expanding it lists the files and line ranges, or the result titles and sites. Sign in once with `/search` (browser sign-in or a pasted token); `SEARCH_KEY` covers headless runs.
- Adopted upstream v1.1.0:
  - Pi reports its state with OSC 7501 program status, so supporting terminals and agent dashboards see whether it is working, blocked on a dialog or login, done, or failed; `PI_PROGRAM_STATUS=1|0` overrides detection (see [Terminal setup](docs/terminal-setup.md#program-status)). `agent_settled` events carry `aborted`.
  - `--tools` accepts `+name` and `-name` entries, which change the default tool selection instead of replacing it, for example `pi -t +codemode`.
  - OpenAI's GPT-6 Luna is a classifier model through the Decisions API (`OPENAI_API_KEY`), and codemode's `models.classify()` takes `images` for classifiers that accept them. llama.cpp 0.6.0 or later decision models (Julia-1, Laya, Kev, lev, OpenJev) run natively as classifiers through `/v1/systemone`.
  - Claude Haiku 5.5 (`anthropic/claude-haiku-5-5`), with adaptive thinking up to `xhigh`/`max` effort.
  - The tool render context and `tool_execution_end` events carry `durationMs`, and the tool render context carries `outputPad`.

### Changed

- `outputPad` also applies to `!` command output, summary blocks, and the output of tools that render their own shell.
- `pi mcp login --timeout` limits the whole sign-in, not only the wait for the browser.

### Fixed

- Bash and PowerShell results keep `Took` after a session reloads, and the live `Took` no longer includes wall-clock steps; both show the recorded execution time.
- `pi update` keeps only the new release and the one it updated from, instead of every old release.
- `!` and RPC `bash` output no longer keeps fragments of color codes, such as a stray `m`, when a code was split across output chunks.
- Codemode output items no longer run together: with several text items each starts with a `==> text N/M <==` line, and `console` calls follow in one `<console_output>` block. The codemode description marks `searchTools()`, `describeTool()`, and `describeNamespace()` as async.
- `/mcp` opens at once and stays usable while servers enable, reconnect, or disable. MCP OAuth sign-ins cancel with Esc at every step, stop when the session ends, and time out each authorization-server request after 15 seconds; shutdown no longer waits to refresh an expiring token.
- Images are no longer dropped as "could not be resized" under `node --watch`.
- Clipboard paste works in Termux, and failed copies there name the Termux:API package.
- The fullscreen text selection no longer survives a session switch or transcript rebuild.
- OpenAI models on Bedrock honor the thinking level; Codex requests honor `originator` and `User-Agent` overrides in `models.json` headers; `server_busy` and Mistral `finish_reason: "error"` responses are retried.
- Output limits assume 3.5 characters per token instead of 4, which reduces context-limit failures.
- Session costs no longer undercount long prompts on models with prompt-length pricing tiers.
- Anthropic browser login falls back to a free loopback port when port 53692 is reserved or in use.
- Radius models disabled by an organization owner are no longer listed, and Markdown links are clickable in Herdr.

### Removed

- Removed the bundled MiniMax/DeepSeek `web_search` extension; Devin Search provides `web_search`.

## [1.0.5] - 2026-10-06

### Added

- `--tools` and `--exclude-tools` accept `*` patterns (for example `--tools read,bash,codemode,'mcp__radius__*'` keeps only one MCP server's tools), `--tools` keeps MCP tools unless an entry starts with `mcp__`, and `--no-mcp` disables the built-in MCP support for one run.
- Codemode `tools.read()` on an image file resolves to an image block that `image()` shows; the data is the base64 image the model would see and `note` the text that goes with it.

### Fixed

- Fixed syntax highlighting losing colors after the first line of multiline strings and comments in fenced code blocks.
- Fixed codemode scripts not receiving images from `read`.
- Fixed MCP OAuth sign-in failing with `invalid_redirect_uri` on servers with OpenID Connect client registration, such as `mcp.modem.dev`, by registering as a native client.
- Fixed MCP session shutdown returning while a server was still connecting, which left its transport open until the server answered or timed out.
- Fixed the system prompt rules and the skills hint naming tools hidden by `prepareLoadout`: hidden tools are left out of the tool list and rules, the skills hint names no tool when the file reader is hidden, and codemode shows each tool's prompt guidelines with its declaration.
- Fixed Bedrock requests that fail with `The pending stream has been canceled` after a stalled HTTP/2 connection not being retried automatically.
- Fixed codemode scripts that patch built-ins (for example `Array.prototype.toJSON = ...`) crashing pi and leaving the tool call unsettled; built-ins are now frozen before the script runs.
## [1.0.4] - 2026-10-05

### Added

- Adopted upstream v1.0.3: the `azure` provider now also serves Azure AI Foundry Chat Completions deployments (starting with `azure/deepseek-v4-pro`), and codemode `image()` saves each image to a temp file and names its path in the result, so a later turn can copy or move the file.

### Changed

- **Breaking:** The `azure` provider replaces `azure-openai-responses`. Rename the provider key in `auth.json`, `models.json`, and `settings.json` (`defaultProvider`, `enabledModels` patterns, and `modelThinkingLevels` keys); the `AZURE_OPENAI_*` environment variables are unchanged. Sessions that used the old provider fall back to another model when resumed, and their prompt cache is not reused.
- `Home`/`End` now always move the editor cursor to the line start/end; fullscreen transcript top/bottom moved to `Ctrl+Home`/`Ctrl+End`, which no longer move the editor cursor.
- Output files (the full text of truncated tool output, binary MCP resources, and codemode images) are now readable only by the user.

### Fixed

- Fixed subscription logins such as Sign in with ChatGPT failing with `refresh_token_invalidated` after a request was cancelled during an OAuth token refresh.
- Fixed codemode failing for the rest of a session after a pnpm global update removed the running install, and added a restart hint when errors occur after pi was updated or removed on disk.
- Fixed interactive sessions reporting a `read EIO` or `setRawMode EIO` crash (and asking to run /bug) when the terminal went away, e.g. after closing the window or resuming a suspended pi in a closed terminal.

## [1.0.3] - 2026-10-05

### Changed

- The task statusline now shows only active background work as `1 background task · /tasks to view` (pluralized for multiple tasks), with highlighted commands and muted descriptions. Foreground-only work and finished results no longer keep the task summary visible. The independent `Ctrl+B to run in background` hint appears after ten seconds only while a foreground task can move, including when no background tasks exist, and stays hidden while background slots are full.

## [1.0.2] - 2026-10-05

### Changed

- Multiline tool blocks now leave one blank line before the next tool in the interactive transcript. Single-line tools remain tightly stacked, and spacing follows expansion, streaming output, and terminal width.
- Background shell handoffs now tell the model how the work became background work: a command submitted with `background: true` still reports a handoff from an empty log, while a command moved mid-run reports that its execution continued unchanged, that the log already holds output, and that a supplied timeout is still measured from command startup. The transcript row reads `Running in the background` for submitted work and keeps `Moved to background` for detached work.
- The bash and PowerShell `background` parameter description now says that completion arrives as an automatic notification and that the result must not be polled.
- The tasks statusline names the foreground share of active work (`Tasks 2 foreground`, or `Tasks 3 active · 1 foreground` while background work runs) instead of folding every mode into one count.
- `/hotkeys` lists the task bindings in a Tasks section, and the `/tasks` panel help lists `Ctrl+B` (detach all eligible foreground work) next to `b` (detach only the selected task).
- DeepWiki and question results saved by older releases no longer get legacy rendering: DeepWiki `sectionTitles` and question errors without a structured message fall back to the generic summary.

### Fixed

- Clicking a footer hint while a transient confirmation owns that row now dismisses the confirmation and performs the action, instead of doing nothing until the next keypress.

## [1.0.1] - 2026-10-04

### Added

- Adopted upstream v1.0.2, including v1.0.1: `samplingParamsByThinkingLevel` in `models.json`, MCP project overrides for user-level servers, and `oauth.clientRegistration: "cimd"` for servers that accept Pi's Client ID Metadata Document.
- Added `pi.registerToolRenderer()` for calls to tools that are not registered, including MCP tools in resumed sessions, with the same renderer resolution in HTML exports.
- OAuth sign-in screens now copy their authorization URL with the configured `app.message.copy` key, and codemode can use Cloudflare's Clef and Clef Flash classifiers.

### Changed

- Anthropic tool additions and redefinitions are sent inline during a conversation, preserving the cached prefix when a tool changes under the same name.
- Fullscreen Pi logo and Armin easter eggs use the new 3D animation; the opencode/Kimi K2.5 Daxnuts easter egg has been removed.

### Fixed

- Fixed JPEG, GIF, and WebP images in Kitty-protocol terminals, kept tool image IDs stable across refreshes, and adopted the WezTerm fix for images collapsing after scrolling.
- Fixed empty entries in `--models`, excessive codemode output crashing the process, and provider capacity errors ending a turn without retrying.
- Adopted provider fixes for Cloudflare Claude model IDs, ChatGPT login callback port conflicts, Bedrock long-context pricing and thinking signatures, Together DeepSeek thinking controls, and NVIDIA's retired default model.

## [1.0.0] - 2026-10-02

### Added

- Adopted upstream v1.0.0, including v0.99.2: leaner codemode prompts with recovery hints and `models.generateImages()` (see [Codemode](docs/codemode.md)), Radius in `/login`, Anthropic copy code login and workload identity federation, `quietStartup: "header"`, and `/reload` enabling tools newly added to `defaultTools`.
- MCP: server `description` and the `describeNamespace()` codemode helper, `oauth.clientName`, `oauth.authServerMetadataUrl`, and `"auth": { "provider": "<provider>" }` to authenticate HTTP servers with a `/login` token. OAuth checks the RFC 9207 `iss` parameter, stores credentials per server, and keeps granted scopes on step-up sign-in.

### Changed

- **Breaking:** MCP tool and namespace names replace `-` with `_` (`mcp__my-server__x` is now `mcp__my_server__x`), and server names that differ only in `-` and `_` are rejected. `codemode-deferred` is now an alias for `codemode`.
- **Breaking:** `--provider` without `--model` now fails instead of being ignored. Codemode scripts that probed for a tool with `typeof tools.name` must use `"name" in tools`.
- MCP servers with the default `codemode` exposure no longer block the first prompt and are no longer listed in the `codemode` description; they appear in an `mcp_servers` system prompt section, and scripts find their tools with `searchTools()`.
- Redesigned `/tasks` around one Active/Finished list including retained foreground results. Tab switches between two panes, Left/Right change Output/Details only within the inspector, and Escape closes from either pane. Focus uses the pane border; task selection and tab selection keep their own background and underline. Foreground/background labels stay in Details, leaving task summaries with status and elapsed time.
- Task search now locates a result and returns to the complete list. Stop confirmation waits for Enter or Escape and closes when its target finishes. Mouse scrolling preserves keyboard focus; completion and new work preserve task selection and browsed output. Narrow terminals use the same navigation rules.
- Added configurable task follow/top/bottom controls, selected-task backgrounding, stop confirmation and keyboard help, plus mouse selection and scrolling. The statusline counts foreground and background work; completion cards show duration, task titles and recorded exit codes.
- Interactive `/tree` lists the running tasks that leaving the current branch would stop and asks before cancelling them.
- Completion notifications keep the end of long output, where the outcome is, in both the saved card and the model-facing message.
- Foreground task results are saved once, in their tool result, instead of up to three more times in the `task-result` entry; restored history reads the output back from the tool result. Restored records drop log paths, which never outlive their runtime.

### Fixed

- Background tasks no longer block foreground commands: only background work counts toward the eight-task limit. Ctrl+B and the panel's background action move only as many tasks as there are free slots and say when the background is full.
- `tasks read` and `tasks wait` report the byte range they returned and the next `sinceBytes`, and a wait that skips output says how much. `bytes` now clamps to the 48KB the core actually returns.
- `/tasks` colors every output line, and no longer re-clones retained tasks on each output update or re-wraps output on each animation frame.
- Upstream fixes: deferred MCP tools survive resume and `/reload`, MCP sign-in no longer fails on empty optional OAuth fields, the system theme keeps pastel palette chroma, slash autocompletion works after leading whitespace, prompt submission no longer slows with session length, and the transcript retains much less memory per message.
- The `question` dialog keeps an over-long custom answer or note in the editor for shortening instead of clearing it, and clears its warning once a save succeeds. Cancelling the run while editing a note no longer reports the option that the note tentatively selected.
- An over-long `question` result no longer loses later decisions or its closing instruction: instead of cutting the whole result at 12,000 characters, it shortens long answers and notes evenly, keeping each one's start and end around a marker.
- Web search releases its elapsed-time refresh timer when a pending tool row is disposed.
- `tasks wait` preserves recorded shell exit codes and distinguishes a wait ending from execution timing out. Task previews show empty and unavailable output explicitly, and progress updates do not increase log polling.

### Removed

- **Breaking:** Removed the bundled `todo` tool, `/todos` command, task-list widget, and Todo example extension; saved session history remains readable.
- **Breaking:** Removed task report machinery left without a producer after the subagent and explore removals: `TaskExecution.format`, `TaskProjection`, `TaskItem`, `TaskItemReport`, `TaskControl.publishView`, `TaskViewData`, and the `ctx.tasks.views` registry (`TaskViewProvider`, `TaskViewRegistry`). Executors publish a plain text result. Completion details are now version 2 with one format; older completions show their saved text.
- Removed the dedicated renderers for legacy `bg create` results and `background-task` stall notifications; they show their saved text.

## [0.99.0] - 2026-09-30

### Fixed

- Updated the `brace-expansion` override to 5.0.12 to address CPU and stack-exhaustion denial of service in brace patterns.

### Added

- Adopted upstream v0.99.1: built-in MCP servers with OAuth and `/mcp`, codemode JavaScript tool orchestration, deferred tool search, virtual model routing, classifier and image-generation APIs, and GPT-6.1 Sol support.
- Added the terminal-derived `system` theme and combined theme styling with OKLCH/OKHSL colors. Existing ice-cream themes remain available.
- Extensions can read and replace their global configuration namespace through `ctx.getExtensionSettings()` and `ctx.setExtensionSettings()`, with shared locking and explicit save failures.

### Removed

- Removed the bundled `subagent` tool, Explorer/General profiles, `/agents` configuration UI, and `subagent.json` loading. Existing user files and saved transcripts are left untouched.

### Changed

- OpenAI supports ChatGPT sign-in; the legacy OpenAI Codex provider defaults to GPT-6.1 Sol. Built-in extensions can be configured with `builtin:<name>` entries and are disabled by `--no-extensions`.
- Shell tools return structured output for codemode, including non-zero exit codes; background handoffs return a task ID and status. RPC input responses report whether the input was handled, queued, or started.
- Virtual-model compaction uses physical model windows for the distribution's percentage budgets. Generic tool calls show complete arguments when expanded, preserving the native marker-and-rail presentation.
- Replaced Background with built-in Tasks: use `/tasks`, the `tasks` tool, and `ctx.tasks`. Bash, PowerShell, and extension-owned work share task supervision; viewing output no longer delays completion notifications, and task history excludes private tool details. SDK background opt-in is now `tasksEnabled`; the `executionRole` option is replaced by the executor-independent `backgroundAllowed` capability ceiling.
- `/tasks` lists ongoing foreground and background work only, with extension-owned information and output regions. A selected task's final result stays visible after settlement until another selection or panel close.

## [0.87.6] - 2026-09-29

### Fixed

- Bash and PowerShell result renderers keep their elapsed time when an extension replaces only the call renderer, and release their timers alongside an existing extension cleanup callback.
- The read preview now follows the shared tool style's folding policy without an additional hidden-result rule in its renderer.
- Grep call headers again show case-insensitive, literal, and context options (`-i`, `-F`, and `-C`) in both collapsed and expanded views.
- The Question dialog keeps choices in a compact list and shows the focused choice's full description, notes, and Markdown preview in an independently paged area. Wide terminals size the list to its labels, capped at half the usable width, and give the remaining width to details; narrow terminals stack the areas while keeping the focused choice visible. The question body no longer repeats its tab header. `Alt+↑` / `Alt+↓` page through details with a line-position indicator. The dialog stays within half the terminal (16 rows minimum), hints wrap between actions, and clipped note/custom-answer editors keep the cursor visible.
- `ctx.getContextSnapshot()` reads the provider attribution setting when its headers are transformed, like a real request, instead of when the snapshot was taken.

### Changed


- Tool calls in the transcript are compact blocks: a status dot and a rail, with no blank line between consecutive tools. `read`, `grep`, `find`, and `ls` show only their header until expanded, and a failed call always shows its error. Consecutive calls no longer merge into a collapsed group.
- The bash `Elapsed` and `Took` lines come from the renderer again. The shell no longer adds a `Running…` row.
- The `Ctrl+B` background hint moved from the tool row to the statusline, where the Background extension shows `Ctrl+B to background` once a foreground Bash or Subagent execution has run for ten seconds and can still move.
- The tool marker and rail are defined in one style module, and the background completion card uses the same frame.
- `isStaleExtensionContextError` recognizes the stale-context error by its opening words, and `STALE_EXTENSION_CONTEXT_MESSAGE` is no longer exported.
- Extension API: removed `toolGroup` from tool definitions, `toolGroupSummary` from the render context, and `detachHint` from `ToolExecutionOptions`.
- Centralized background completion tracking in the session's Background adapter, removing duplicate queue bookkeeping from the main session while preserving delivery, retry, and usage accounting behavior.

## [0.87.5] - 2026-09-28

### Fixed

- Tool validation hints no longer mix field requirements from alternative `anyOf` object shapes. Nullable single-shape fields still receive nested hints.
- `todo` update results now report the final status after automatic demotion, keeping summaries consistent with the saved task list.

### Changed

- The Todos widget's `+N more` counts only hidden unfinished tasks and omits the status breakdown in parentheses.
- `todo` capacity errors explain how to retry and list previously completed task IDs. Tool guidance now states that at most one task may be in progress, with none active while waiting or after completion.

## [0.87.4] - 2026-09-28

### Fixed

- `bg` lookup-failure listings and `bg list` now show the most recently finished tasks instead of the oldest: the service lists records in creation order, so the finished slice previously surfaced a session's first completions. The unknown-id listing also shares the `bg list` scope — foreground executions are counted, not shown — instead of mixing them into "Current tasks".
- An ambiguous `bg` id prefix now lists exactly the records the prefix matched, including records outside the current branch. The background service throws a typed `BackgroundLookupError` carrying the matched snapshots, instead of the tool re-running a copied prefix match over the visible listing and reporting a wrong count (down to "matches 0 tasks" with an empty list).
- `todo` capacity reclamation no longer removes a task that the same call created or updated, so a task can never appear in both `created`/`updated` and `evicted` of one result; when only such tasks could be reclaimed, the call is rejected instead.
- Tool argument validation hints now reach inside nullable (`anyOf`) fields, so an unknown or missing field in a nullable nested object is named like any other.

## [0.87.3] - 2026-09-28

### Changed

- **Breaking:** the `todo` tool takes one patch per call instead of an `action` discriminator: `{ create: [...] }` adds tasks (with an optional per-item `status`, so a task can be created directly as `in_progress`), `{ update: [{ id, ... }] }` edits tasks by id with blank or omitted fields kept, and `{ delete: [ids] }` removes ids; calling with `{}` lists every task. A call applies its groups in delete, update, create order, so a same-call delete frees capacity for the create. Result details moved to schema version 3 with a flat `change` record (`created`, `updated`, `deleted`, `absent`, `evicted`, `demotedId`); snapshots from v1/v2 sessions are ignored on restore. Deleting an absent id is now a recorded no-op, updating an unknown id fails with the current id list, and when a call would push the list past 20 tasks the oldest completed tasks are removed automatically — only a list with more than 20 open tasks rejects the call. The tool also opts into strict constrained sampling, so providers with JSON-schema mode constrain the arguments at generation time.
- The `subagent` tool accepts a working directory outside the parent working directory and runs it without the parent project's trust instead of rejecting it, so a sibling checkout no longer fails preflight (its `.pi` project settings are never loaded under the parent's trust conclusion). A missing `cwd` error now names the nearest existing parent directory, a single task written at the argument root (`{ agent, prompt, ... }` with no `tasks`) wraps into `tasks[0]`, and the tool opts into strict constrained sampling.
- The `question` tool normalizes the argument shapes models actually emit before validation: a lone question written flat at the root wraps into `questions[0]`, a root-level `question` string fills a `questions[0]` object that lost its own `question` field, and a stringified `questions` array parses back into an array. The tool opts into strict constrained sampling.
- `bg read`/`wait`/`kill` on an unknown or stale task id now fails with the session's current tasks listed inline (active first, then recent finishes) instead of a bare "unknown id, run list" pointer, and an ambiguous prefix lists exactly the tasks it matched. The tool opts into strict constrained sampling.
- Tool argument validation errors now name the legal fields next to each offending one (for example `tasks[0].prompt_extra is not a field; fields at tasks[0]: agent, prompt, description, cwd`) and bound the echoed arguments to about 2KB instead of reflecting a huge prompt whole into the context. This applies to every tool, including tools registered by third-party extensions.

## [0.87.2] - 2026-09-25

### Changed

- `/provider` Fetch Models now imports the metadata each catalog entry declares alongside its id and name: context window, output limit, image input, and reasoning support, read from the common field names (`context_window` / `context_length` / `max_model_len`, `max_output_tokens` / `max_tokens`, `input_modalities` or an explicit vision flag, and supported-effort or capability lists). Rows summarize what they declared before import, and the values land in the same editable fields the editor already manages. Only positive integers count, and disagreeing fields resolve to the smallest value so an overstated limit can never overflow a request.
- Fetch Models copes with Anthropic-compatible gateways that serve their catalog OpenAI-style only: a `401`, `403`, or `404` on the Anthropic path triggers one retry with `Authorization: Bearer`, at the same URL or with a trailing `/anthropic` removed. Anthropic catalogs also follow their `has_more` marker through `after_id` (up to five pages) instead of reporting the default 20-entry page as partial.
- **Breaking for extensions:** main-editor access moved to `ctx.ui.editorHost`, which is defined only where Pi renders the interactive editor. `ctx.ui.onEditorSubmit(handler)` is now `editorHost.onSubmit(handler)`, `ctx.ui.getEditorCursor()` is `editorHost.getCursor()`, and `ctx.ui.onTerminalInput(handler, { scope: "editor" })` is `editorHost.onInput(handler)`; `TerminalInputOptions` is removed and `EditorHost` is exported. Check for `editorHost` instead of calling methods that other modes only stubbed.
- The Background detach key (`app.backgroundTasks.detach`, default `ctrl+b`) is handled by the bundled background extension, and `BackgroundContext` exposes `detachForeground()`. Bundled extensions register their own configurable keybindings; `keybindings.json` overrides them as before.
- Extensions can import the SDK as `@earendil-works/pi-coding-agent` again, alongside `@astralyn/pi`, so upstream extensions and the shipped extension examples load unchanged.

### Fixed

- `/provider` Fetch Models honors a configured `Accept` header instead of silently resetting it to `application/json`, and `accept: null` now removes the header like any other configured header.

## [0.87.1] - 2026-09-23

### Added

- Adopted upstream v0.87.1: Claude Opus 5.5 through Anthropic with adaptive thinking and a 1M context window, GPT-6 Sol and GPT-6 Luna through OpenAI API keys and Codex subscriptions, and all three through GitHub Copilot.

### Changed

- Background completion delivery now follows the interactive prompt queueing path: a completion is steered into a running turn and lands right after that turn's current tool batch, instead of waiting for the session to become idle. An idle session still starts a completion turn. User preflight (input hooks, model and authentication checks, compaction) still holds delivery, so a user message is always the first thing a new run sees, and a `bg wait`/`bg read` still defers the announcement of the task it holds pinned.
- New xAI sessions default to Grok 4.7.
- Split-turn compaction summaries now separate the conversation from the instructions and use continuation-oriented wording, so a model no longer treats the retained later messages as content it must reconstruct ([#9908](https://github.com/earendil-works/pi/pull/9908)).
- Upgraded the seven `@earendil-works/*` dependencies to `0.87.1`. Inherited: image-only user messages no longer carry an empty text part that some OpenAI-compatible providers rejected ([#9797](https://github.com/earendil-works/pi/issues/9797)), and Anthropic OAuth requests report the current Claude Code version.

### Fixed

- A missing or invalid `--mode` value is reported as an error and pi exits with a nonzero status instead of silently ignoring it ([#9045](https://github.com/earendil-works/pi/issues/9045)).

## [0.87.0] - 2026-09-22

### Added

- Adopted upstream v0.87.0. Session model context is now projected from append-only history: a `context_edit` entry (`ContextEditEntry`) omits or replaces one earlier message for future model requests without changing raw history, usage, or the UI. `sessionManager.appendContextEdit()`, `buildSessionProjection()`, and retain-none compaction (`appendCompaction(summary, null, tokensBefore)`) are public; `/tree` and HTML export list the new entries as bookkeeping.
- Added actionable `turn_end` and `agent_before_settle` extension boundaries: handlers can append `custom`, `custom_message`, `context_edit`, and `compaction` entries in order and request one continuation. `TurnEndEvent` now carries `messageEntryId`, `toolResultEntryIds`, and `outcome`.
- Added the `context_with_system` extension event, which sees the full transcript including system messages after every `context` handler has run and Pi has restored the prompt and tool declarations.
- Added per-model image input limits: `inputLimits.images.resize` in `models.json` (deep-merged by `modelOverrides`) is applied to `@file` attachments, the `read` tool, and tool-result images once, before they enter history and after `before_agent_start` has selected the model.
- Crash diagnostics now name loaded extensions whose source files appear in the stack trace.

### Changed

- `SessionManager` is canonical for provider context. `agent.state.messages` is a refreshed inspection cache, and assigning it no longer replaces request history: restore with `SessionManager.inMemory(cwd, { id }, entries)`, navigate with `session.navigateTree()`, or append through `session.sessionManager` and call `session.refreshContext()`. `ctx.getContextSnapshot()` and BTW read the same projection.
- `context` handlers no longer see system messages; Pi replays the prompt and tool declarations after a handler changes the conversation, so filtering or slicing from a compaction summary cannot drop built-in tools ([#9789](https://github.com/earendil-works/pi/issues/9789), [#9822](https://github.com/earendil-works/pi/issues/9822)).
- Auto-retry and overflow/length recovery now persist `context_edit` omissions for the abandoned attempt instead of dropping it from agent state; compaction, token estimates, and `/session` context usage follow the edited projection.
- Runs requested from `agent_settled` handlers start after all settled handlers finish, and this distribution keeps Background completion delivery paused until those deferred runs have started.
- BTW's step and context limits moved from the removed `shouldStopAfterTurn` agent option to `finishTurn`.
- Upgraded the seven `@earendil-works/*` dependencies to `0.87.0`. Inherited: unknown OpenAI-compatible Chat Completions endpoints no longer receive strict tool schemas unless they advertise support ([#9816](https://github.com/earendil-works/pi/issues/9816)), and chord replicated state is mutated through `change()`/`replace()`.
- `ExtensionRunner.emit()` no longer accepts `turn_end`; hosts dispatch `turn_end` and `agent_before_settle` through `emitBoundary()`.

### Fixed

- `/bug` no longer offers uploads in offline mode; zip export still works ([#9841](https://github.com/earendil-works/pi/pull/9841)).
- Text files beginning with `GIF` are no longer misclassified as images by `read` and `@file` input ([#9755](https://github.com/earendil-works/pi/issues/9755)).
- Malformed prompt template frontmatter is reported as a resource warning instead of being silently ignored ([#9830](https://github.com/earendil-works/pi/pull/9830)).
- Idle prompt-cache warming stops instead of rebuilding an expired cache when its timer or an extension decision runs late.
- String context-edit replacements now produce text blocks for assistant and tool-result messages, newly appended or replaced input is no longer summarized before its first provider request, and stale assistant usage captured before a later edit or compaction is no longer reused.

## [0.86.1] - 2026-09-21

### Added

- Added the Meta (Muse subscription) provider: `/login meta` runs the device authorization flow and re-mints the Model API key about once a day, `META_API_KEY` remains available as an API key, and `muse-spark-1.3` is the default Meta model.

### Changed

- Upgraded the seven `@earendil-works/*` dependencies to `0.86.1`.

### Fixed

- `/bug` descriptions now preserve line breaks from pasted diagnostics, because the prompt uses the bracketed-paste aware editor.
- `/bug` hints no longer appear for user cancellations or retryable provider failures such as service unavailability, including retries that end in failure.
- Clipboard copy works again in containers and in WSL without WSLg: the OSC 52 fallback is restored when no display is available, WSL writes the Windows clipboard through PowerShell, and oversized payloads report the OSC 52 size limit instead of a generic failure.
- Inherited z.ai `Prompt too long` errors are recognized as context overflow, and inherited Cerebras models no longer advertise strict tool schemas that caused HTTP 400 errors when strict and non-strict tools were mixed.

## [0.86.0] - 2026-09-20

### Added

- Adopted upstream v0.86.0. Cost-aware prompt-cache warming (`cacheWarming`, default `streaming`), with `/session` diagnostics, transcript notices, the `cache_warming_decision` extension event, and per-model `promptCache` lifetimes in `models.json`.
- Added `/bug [description]`: a redacted diagnostics report with an optional transcript or model-written summary, uploaded to Radius or exported as a zip. Crashes are recorded in `~/.pi/agent/crashes.json`, announced once on the next start, and attached to the next report.
- Added transcript-backed system prompt and tool updates, so instruction and tool changes survive resume and branch navigation while preserving cached prefixes. Sessions persist them as `system` messages, and compaction entries carry a complete prompt/tool checkpoint.
- Added the public Radius model catalog for immediate and offline model selection, `ctx.modelRegistry.stream()` / `streamSimple()`, an unsubscribe function from `pi.on()`, `compat.allowedFallbackModels`, `retry.maxAgentDelayMs` (60s cap), and per-model `compaction.modelOverrides`.
- Added a new `usage` session entry for model-attributed usage that never enters context; session totals, the footer, and `/session` account for it once.

### Changed

- Providers now receive a normalized `TranscriptContext`: custom providers must read the prompt and tools with `getCurrentSystemPrompt()` and `getCurrentTools()` instead of `context.systemPrompt` / `context.tools`.
- `user_bash` now fails closed: a handler error or an invalid defined result aborts the command instead of falling back to local execution.
- Built-in `read`, `bash`, `powershell`, `edit`, and `write` tools use strict-prefer JSON-schema sampling by default, without `PI_EXPERIMENTAL`.
- `--resume` results now appear progressively and cancel outstanding transcript reads after selection; `--continue` stops at the newest matching session header.
- Replaced the optional native clipboard dependency with bundled command helpers and the TUI's native clipboard; `@mariozechner/clipboard` is no longer installed.
- Deferred the extension compiler and bundled virtual modules until a filesystem extension loads, and upgraded the seven `@earendil-works/*` dependencies plus chalk, grok-mermaid, ignore, minimatch, semver, typebox, and undici.
- Tool durations of at least one hour now render as hours, minutes, and seconds in the shared tool chrome.
- This distribution's `/provider` compat editor drops the removed `deferredToolsMode` and `supportsToolReferences` fields and exposes the mid-conversation system-message and tool-change fields plus `allowedFallbackModels`.
- `ctx.getContextSnapshot()` messages now begin with the transcript's `system` message, and `systemPrompt` is the prompt replayed from that transcript; BTW reuses the exact request prefix, including a prompt forced by `before_agent_start`.
- `compaction.triggerPercent` is now a conversion in front of upstream's `reserveTokens` rather than a separate policy: the trigger line is unchanged, `compaction.reserveTokens` works again — globally and per model — and takes precedence, and summary output limits follow upstream's reserve instead of a quarter of the trigger. `prepareCompaction()` takes two arguments again.
- Selector and timer lifecycles follow upstream again: the session and tree selectors no longer refresh relative timestamps while open, and countdown timers tick on an interval. Confirmation dialogs render their message through upstream's selector `description` option.

### Fixed

- Signal-terminated shell commands are now reported as failures instead of successes with partial output, in foreground and background execution alike.
- Fixed cancellation races that could start automatic compaction, leave stale retry state, or miss cancellation while waiting for summarization authentication; tree navigation during compaction now reports an error instead of replacing its progress UI.
- Fixed repeated Anthropic thinking-drop notices for the same blocks, extension tools registered without a parameter schema, direct RPC `steer`/`follow_up` bypassing extension `input` handlers, and fullscreen reserving a blank row for zero-row custom footers.
- Retired this distribution's trailing-tool-result compaction cut-point fix in favor of upstream's equivalent.

### Removed

- Removed the `kimi-deferred-tools.ts` example along with upstream's Kimi deferred-tool compat field.

## [0.85.3] - 2026-09-14

### Changed

- Adopted upstream's Node bundling strategy: CLI/RPC entrypoints now live under `dist/bundle/`, share chunks, and load jiti/Babel and OAuth implementations on demand. Chord is an exact production dependency for imports retained by those bundles; its version is unchanged.
- Replaced the bundle-size installation check with executable, external-extension, OAuth, Bedrock, and image-worker loading checks.

### Fixed

- Fixed bundled Bedrock requests failing to load the missing `bedrock-converse-stream.js` implementation.

### Removed

- Removed the unused distribution Extension API `ctx.getShellSettings()` and exported `ShellSettings` type.

## [0.85.2] - 2026-09-13

### Added

- Added an optional `description` per Subagent task, used as the worker label in `/bg` rows, live cards, and report headings (derived from the prompt when omitted). Background completion notifications now end with per-outcome next-step guidance — naming the unfinished workers to re-delegate after a partial failure, or warning not to restart cancelled work unless asked.
- Added worker descriptions, group progress, and settled-outcome counts to `/bg` Subagent group rows.
- Added the shell exit code to the `/bg` detail view for finished bash/powershell tasks.
- Long-running foreground tool cards advertise backgrounding after 10 seconds (`Press Ctrl+B to run in background, /bg to manage`); the hint hides when the detach key is unbound or the host runs without background execution.

### Changed

- Replaced the bundled `router` extension with `provider`, a minimalist `models.json` editor (`/provider`). A unified API Auth page edits `baseUrl`, `apiKey`, and the API type together with per-API URL-shape hints; models edit fields individually and can override `baseUrl` and API type per model, with inherited provider values shown dimmed; Fetch Models discovers remote catalogs with Pi-resolved auth; and the builtin catalog completes model fields on demand. `router.json` and `router-client.json` remain on disk unmigrated, and the Codex-shaped relay request profile no longer applies (requests use Pi's native API implementations).
- Added three new user-configurable keybindings for `/provider`: `app.provider.switchPaneLeft` and `app.provider.switchPaneRight` for pane switching, and `app.provider.removeEntry` for entry removal.
- Redesigned `/provider` with a fixed-height frame: the provider list and both editor columns scroll inside fixed windows with `(n/N)` position indicators (the `/model` selector convention) instead of resizing the dialog. Exactly one accent selection marker is shown at a time, in the pane holding keyboard focus. `Enter` activates action rows while `→` only moves focus, Fetch Models imports the highlighted row when nothing is checked, and a fruitless provider search prefills the new provider's id.
- Auto-compaction now triggers at a percentage of the context window (`compaction.triggerPercent`, default 85, clamped to 20–95) instead of a fixed 16384-token reserve, so large-window models compact at ~85% usage rather than ~98%. Upstream's `compaction.reserveTokens` setting no longer exists and is ignored when present; the previous 16384-token internal summary reserve remains an upper limit.
- Status line context usage now turns warning above 40% and error above 80% of the window (previously 70%/90%), ahead of the 85% default auto-compaction trigger.
- Simplified `/provider` persistence to write-through field merging: every save re-reads `models.json` under a cross-process lock and applies pending edits onto the freshest content, so unrelated external edits merge automatically and same-field races resolve last-writer-wins; the per-field conflict pane is removed. Esc on a model draft now discards it (asking first when the draft has fields), and the Fetch Models capability line and one-time save-format footer notice are gone.

### Fixed

- Fixed low compaction thresholds keeping the entire conversation because the default recent-message budget exceeded the trigger. Both automatic and manual compaction now adapt retention and summary output limits to the model's window and effective trigger percentage. Settings readers report the same clamped percentage used during execution.
- Fixed `/provider` losing edits during an in-flight save, overwriting unresolved model-import conflicts, and failing to update the active model after discovery. Added save recovery, corrected provider deletion, paste and compat editing, and improved built-in matching and catalog-format handling.
- Fixed `/bg` spinners advancing only once per second. Animation now refreshes independently of output polling and pending log reads, and stops when no tasks or workers are running or the panel closes.
- Fixed foreground shell traffic evicting completed background tasks and Subagent groups from `/bg`. Foreground shell history now has an independent quota during execution and session restoration; completed foreground Subagent groups also remain visible in Finished.
- Fixed BTW drafts surviving successful tree navigation or reload and becoming main-conversation input after the panel closed. Cancelled navigation keeps the side conversation and its draft.
- Fixed `/bg` browsing jumping as long logs roll forward. Each row keeps its bounded output snapshot across selection changes and pending reads until downward scrolling resumes following; task status and terminal diagnostics continue updating.
- Hardened `/bg` against tiny terminals (a resize notice replaces the layout below the minimum dimensions) and stale kill confirmations (a pending confirmation auto-cancels after 5 seconds instead of capturing input).

## [0.85.1] - 2026-09-08

### Added

- Added `/btw [question]` for temporary, multi-turn side conversations above the editor. It preserves the main request prefix and cache affinity, denies tool execution, and cancels independently. BTW questions and answers stay in memory and never enter Session JSONL or `/tree`; close, reload, and session navigation discard them.
- Exposed stable `ctx.getContextSnapshot()`, synchronous `ctx.ui.onEditorSubmit()` before main/compaction queues, and editor-scoped terminal input for extensions. BTW controls use configurable `app.btw.*` bindings.
- Added inherited GPT-6 Astra support for OpenAI API keys and Codex subscriptions, plus the refreshed OpenRouter MAI-Image-2.6 and MAI-Image-2.6 Flash image catalog.
- Added inherited five-times-faster Alt-wheel scrolling in fullscreen mode and documentation for running this distribution with a custom Docker Sandboxes kit.
- Added session-owned Background execution for native `bash` and Windows `powershell` with `background: true`, plus a top-level `subagent.background` flag for whole invocation groups. Interactive Ctrl+B moves all eligible current foreground executions to the background without restarting commands/workers or resetting shell timeouts. Workers retain foreground shell access but cannot create background work: both their prompt and trusted execution-role checks enforce the restriction.
- Exposed `ctx.background` supervision, snapshots, bounded reads/waits, cancellation, subscriptions, and history pins through the public Extension API. SDK sessions keep background execution disabled by default; interactive mode enables it, while embeddings can explicitly opt in and own host lifecycle. Built-in print, JSON, and RPC modes still reject background startup. See [Background](docs/bundled/tasks.md) and [SDK](docs/sdk.md#background-execution).
- Added explicit `session.retryBackgroundNotifications()` recovery for failed completion delivery, retaining inspectable results without infinite timer retries. Late settlements from executors that ignore cancellation are quarantined on the originating session (latest 32 bounded in-memory records and a persisted `.background-late.jsonl` audit sidecar), excluded from active totals rather than automatically reconciled.
- Added independent persisted usage settlement for managed executions, including accrued worker retries, failures, cancellations, and provider-supplied compaction usage; missing provider usage is not fabricated. Session totals and footers count the ledger without requiring a panel visit or result read and without double-counting foreground results; Statusline keeps its active-branch scope and parent context/cache-hit semantics.

### Removed

- Removed `bg create` and the extension-owned shell registry. Start work with the native shell or Subagent tool; `bg` now only lists, reads, waits for, and kills existing tasks/groups. The old interactive-prompt stall watchdog and its automatic `waiting for input` notifications were not ported; stored legacy results and notifications remain renderable.
- Removed Ctrl+B from the default cursor-left bindings to reserve it for `app.backgroundTasks.detach`; cursor-left defaults to Left. Emacs-style configs can disable/rebind detach before restoring Ctrl+B.

### Changed

- Followed upstream Pi `v0.85.1`, updating the exact `@earendil-works` dependency pins to `0.85.1`.
- Moved direct Chord, Client, Protocol, and Server dependencies used only by experimental source code to development dependencies. Stable installations retain AI, Agent core, and TUI as direct runtime dependencies; Agent core still brings its own Chord dependency.
- Moved experimental server/client commands to the source development entrypoint (`npm run dev`). The `client` and `experimental/plugin` subpaths now resolve only under the `source` condition in a checkout; their implementations are excluded from the build and npm package. The local SDK and stdio RPC entrypoint remain supported, with installed-package checks for the stable/experimental boundary.
- Improved `/bg` with explicit configurable list/preview focus, independent pane scrolling and paging, retained per-row preview positions, visible ranges and shell following/browsing state, and sticky diagnostics. Navigation and closing remain observation-only; stopping a worker still targets its whole group.
- Redesigned the `/bg` panel as a fullscreen overlay in Pi's standard selector frame (horizontal rules, accent title, `→` accent selection). The list groups Running (newest started first) above Finished (newest ended first) and shows only marker, label, and runtime/age; status, id, highlighted command, directory, log path, and diagnostics moved to an aligned detail table above the scrollable output region. Worker Prompt/Outcome render as Markdown, stopping requires a `y` confirmation, and transcripts shorten log paths to file names in collapsed rows.
- Unified execution status markers across `/bg`, background notifications and completion cards, and Subagent results via a shared status-marker vocabulary (spinner/`›` running, `✓` completed, red `×` failed, yellow `×` timeout, yellow `○` cancelled/stopping/partial — Subagent aborted now uses `○` instead of `■` — muted `○` queued, `!` waiting on input).
- Changed interactive Background completion cards to read self-contained structured snapshots with explicit shell identity, commands, independent diagnostics/output, worker reports and source truncation flags. The same snapshot produces bounded model prose, with a report allowance for every worker. Completion details use version 1; retained task results use version 2. Earlier result records are not migrated/restored, and text-only completion cards use bounded plain details.
- Unified `/bg` around foreground/background shell tasks and Subagent groups, with side-by-side list/detail at wide widths and drill-down detail on narrow terminals. Individual workers can be inspected, but wait/stop operates on the whole group. Handoff transcript rows remain historical snapshots; group completion is delivered once at a safe idle boundary after queued user work rather than steering into an active run.
- Background work is runtime-local, not a daemon: reload, session replacement/fork, and shutdown cancel and clean up owned executions, and tree navigation cancels work outside the destination branch. Managed logs are ephemeral until record eviction or runtime shutdown; `/bg` restores bounded terminal branch history without resuming live execution or replaying accounting/completion events. No automatic background timeout is added; supplied shell timeouts remain unchanged across handoff.
- Updated bundled `/router` to a Codex 0.153.4 normal API-key Responses/SSE request profile with scoped identity, user-task turn state, final SDK-header cleanup, and HTTP retries for 5xx/network errors (not 429); the public pi-ai adapter still owns streaming, and outer retries/compaction remain Pi behavior. Added local coverage; official-binary comparison and target-gateway compatibility remain unverified.
- Expanded router version-1 configuration and UI with OpenAI/Codex catalog selection, model context/output metadata, capability and Codex request settings, and all seven Pi thinking mappings. Existing explicit mappings are preserved and omissions now follow Pi semantics; newly added models default to low/medium/high only. Catalog imports preserve configured models, and output-token metadata remains local rather than a server generation cap.
- Rewrote the model-facing bash/powershell, Subagent and bg guidance around the foreground/background choice: foreground blocks until results, background returns a task reference immediately and completion is delivered automatically as a notification, with bg read/wait/kill to inspect, await or stop. Handoff results state the automatic delivery, and the shell description no longer restates the subagent background restriction already enforced by the execution-role rejection.
- Scoped `/bg` and `bg list` to backgrounded work: settled foreground executions leave the panel's Finished section and model-facing listings (their results already live inline in the transcript) with a counted omission note, running foreground executions stay listed with an `fg` tag, and the status bar counts background tasks only. A selected panel row never disappears when its foreground execution settles; it leaves once the selection moves away.
- Reworked `/bg` Subagent worker presentation: groups list one compact line per worker (marker, label, status and task description) instead of a wrapping everything-line, and worker detail shows model and usage on separate rows that wrap rather than truncate.

### Fixed

- Fixed inherited model and thinking selectors ignoring configured save shortcuts; added `app.thinking.save` (default Ctrl+S) and made selector hints reflect configured keys.
- Fixed inherited autocomplete and settings lists changing selection and recentering on mouse hover.
- Fixed inherited GPT-5.6+ Responses long-cache requests to send `prompt_cache_options.ttl: "30m"` instead of `prompt_cache_retention: "24h"`.
- Adopted upstream's deterministic footer debounce tests and added source-entry checks on native Windows.
- Fixed queued `nextTurn` context being lost when a background completion turn fails before or partway through persistence; only saved context is removed from the queue.
- Fixed a full old branch history preventing `/bg` history restoration on another branch, and off-branch undelivered completions being evicted as ordinary history. Restored records now share the same bounded retention policy as live records.
- Fixed Subagent calls starting unmanaged foreground workers through a closed Background host during runtime shutdown.
- Fixed fast shell failures losing partial output when completion wins the background handoff race. Shell results and diagnostics now remain separate until the native foreground error boundary.
- Fixed background completion delivery being permanently suppressed after a single failure: a failed delivery now warns through the extension error channel and the next user prompt retries it automatically, while SDK hosts keep the explicit `session.retryBackgroundNotifications()`. A completion stays pending rather than failing when no model is selected.
- Fixed `/tree` navigation permanently suppressing an undelivered completion after returning to its branch; pending completions revive when the branch becomes current again.
- Fixed background completion turns postponing extension `nextTurn` context to a later user prompt; queued context now rides along in the completion turn.
- Fixed `bg list` always appending "0 more records not shown.", unknown or ambiguous `bg` task ids lacking the list recovery hint, and a `bg wait` interrupted by host shutdown claiming the execution continues.
- Fixed completion cards toggling on Shift/Ctrl/Alt clicks and on the second click of a double-click; only unmodified single primary clicks expand. Ctrl+B now falls through to other bindings when nothing can be detached instead of reporting a no-op.
- Fixed HTML export rendering historical `bg wait` calls as live waiting rows with armed refresh timers, and removed the wait renderer's never-wired live output-delta probe.
- Fixed command `Output:` lines, report headings/fences, error-wrapper examples and literal truncation notices being mistaken for completion metadata. Cards now consume explicit fields and remain replayable after task eviction or log expiry.
- Fixed bundled router function tools omitting Codex's explicit `strict: false`, header-only Authorization being rejected before Responses requests, and `/router reload` retaining removed relay headers and stale credentials. Tool schemas and credential validation remain with the public pi-ai adapter.
- Fixed router session identities exceeding the 64-character prompt-cache key limit by hashing long or unsafe ids consistently across wire metadata. Serialized installation identity initialization across processes and atomically published complete JSON without replacing corrupt existing identities.
- Fixed custom-rendered transcript messages not expanding on fullscreen left-click. Message-local toggling now uses the public TUI mouse region, preserves child mouse handlers and keyboard expansion, and leaves static fallback messages alone. Background completion cards now reuse the native status-dot/title/continuation-rail presentation while retaining their separate completion identity and structured expanded details.

## [0.85.0] - 2026-09-04

### Added

- Added inherited `SessionManager.inMemory()` support for restoring externally managed session entries through the SDK.
- Added inherited persistent Claude thinking effort: supported Anthropic transports preserve per-turn effort and recover safely from signed-thinking mismatches.
- Added inherited OpenAI-compatible `vllmPriority` and `supportsMaxOutputTokens` model settings for vLLM scheduler priority and OpenAI Responses output-token limits.
- Added inherited LaTeX rendering for relational algebra join symbols.
- Added an inherited clickable "Jump to latest message" label with the `tui.altScreen.bottom` shortcut on the scrolled-up fullscreen transcript.
- Added inherited click-to-expand tool results and the theme schema's scrollbar and search-match (`searchMatchBg`/`searchMatchText`) colors.

### Changed

- Followed upstream Pi `v0.85.0`, updating the exact `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, `@earendil-works/pi-tui`, `@earendil-works/pi-client`, and `@earendil-works/pi-protocol` runtime dependencies to `0.85.0`; added exact `@earendil-works/chord` and `@earendil-works/pi-server` `0.85.0` dependencies and the `./experimental/plugin` package export for the new experimental Chord-based server/client/plugin runtime. The experimental durable server is POSIX-only upstream and its tests skip on native Windows.
- Adopted the upstream renderer extraction: fork rendering now layers on `src/core/tools/renderers/`.
- Moved the inherited streaming working indicator into the default editor border and matched its default spinner and label to the thinking-level border color; custom editors retain the standalone indicator unless they opt in to embedding it.
- Reduced inherited fullscreen transcript search latency on large transcripts by caching unchanged search results, indexing ASCII runs, and limiting highlight work to visible matches.

### Fixed

- Fixed inherited managed `fd` and ripgrep downloads on Linux musl systems, and fixed those downloads requiring the GitHub Releases API.
- Removed the unavailable inherited Grok Build 0.1 model from `/model`.
- Fixed inherited provider streams emitting incompatible event sequences and custom tool-call deltas.
- Restored the inherited client compatibility entry point, published in this distribution as `@astralyn/pi/client`.
- Fixed the inherited Qwen Token Plan Individual catalog to include Qwen3.8 Flash.
- Fixed inherited OpenAI Codex SSE parsing to process terminal events that are not followed by a blank line.
- Fixed inherited GitHub Copilot Claude Fable 5 requests so selected reasoning levels are sent.
- Fixed inherited Baseten GLM-5.2 models incorrectly advertising image input support.
- Fixed skills being unavailable when Bash is the only enabled tool.
- Fixed concurrent session shares overwriting one another.
- Fixed image orientation detection skipping EXIF data after non-EXIF APP1 segments.
- Fixed imported sessions overwriting an existing session with the same filename.
- Fixed session forks losing their compaction boundary, and fixed in-memory session forks before an active turn settled.
- Fixed inherited Fireworks GLM models using the wrong API adapter.
- Fixed inherited `NO_PROXY` matching for root domains and subdomains.
- Fixed `bash`, `edit`, `find`, `grep`, `ls`, `read`, and `write` tools ignoring `ctx.cwd`.
- Fixed inherited terminal startup under restricted seccomp policies that reject the `SIGWINCH` self-signal, and fixed inherited Zed terminal image capability detection.
- Fixed drag selection continuing over the fullscreen editor.
- Fixed branch summaries failing when reasoning consumes the previous 2048-token output cap.
- Fixed the write tool reporting UTF-16 code-unit counts as byte counts by removing the misleading count.
- Fixed proxied plain-HTTP provider requests hanging after a tool call by tunneling them with CONNECT.
- Fixed RPC `abort` reporting success without cancelling an in-progress manual compaction.

## [0.84.16] - 2026-09-04

### Changed

- Shipped the `pi` executable entrypoints (`dist/cli.js`, `dist/rpc-entry.js`, and the image-resize worker) as self-contained esbuild single-file bundles on top of the unchanged `tsc` SDK output, so startup reads one file instead of hundreds of small modules. This fixes slow first launches on native Windows, where real-time antivirus scanning charged every module file on a cold start; SDK consumers and user-extension loading are unchanged.
- Confined the Subagent expanded Activity state color to the two-column status marker (`›` running, `×` failed) and kept the call text itself in the quiet tool-output color, so a running call no longer flashes a whole accent-colored command line on every refresh; succeeded rows stay marker-free and aligned.
- Background-task completion and stall notifications now steer into the current run at the next turn boundary instead of queueing behind it as follow-ups, so a task that finishes while the agent keeps working reaches the model promptly rather than after the whole run settles; idle wake-ups are unchanged.

## [0.84.15] - 2026-09-01

### Changed

- Redesigned the bundled Subagent expanded transcript around one fixed per-task `#N Profile · model · effort · tokens · tool calls · time` header followed by indented Prompt, a three-call Activity tail, and a state-colored Outcome. The redundant Batch line, turns, cwd, aggregate cost, and separate Error/Report sections are gone; completed tasks retain their Activity tail, running tasks keep retry and compaction diagnostics under Outcome, and the collapsed flow and tool/result contracts are unchanged.

### Fixed

- Counted usage-bearing tool results, compaction summaries, and branch summaries in the bundled Statusline totals while keeping `CH` tied to the latest assistant request.
- Kept every Subagent task ordinal visible in ultra-narrow collapsed cards by falling back to one width-truncated row per task, and stopped scheduling refresh timers for queued, static, settled, or disposed views.
- Fixed `web_search` re-enabling itself over an explicit `/tools` or SDK-host disable whenever credentials were present. DeepSeek now requires a valid structured search-result block (including a valid empty result), discards text-only or malformed synthesis, and only terminal search failures become protocol-level tool errors; one successful provider still survives the other's failure.
- Bounded DeepWiki transport responses to 8 MiB and every model-facing action to 120,000 characters, kept oversized and aborted calls out of its cache, checked cancellation before cache hits, and rejected non-positive, fractional, non-finite, or blank page references.
- Serialized `question` tool calls so blocking dialogs cannot overlap, rejected whitespace-only visible fields, mapped only validation/UI failures to protocol-level errors, and added a focus-aware vertical viewport plus scrolling Review answers for short terminals.
- Bounded `/router` model-catalog response bodies and non-OK response text before parsing or displaying relay-controlled content.

## [0.84.14] - 2026-09-01

### Changed

- Simplified `web_search` tool metadata so its capability description, session-wide routing guidance, and conditional result instructions live in their canonical prompt layers.
- Reworked dual-provider result fusion to use reciprocal-rank scoring, preserving high-ranked unique results from both engines instead of allowing the first provider to fill the output cap.
- Reworded search-result trust labels: provider overlap is now described as `found by MiniMax & DeepSeek`, and generated analysis is explicitly labeled `DeepSeek Search Synthesis`, avoiding claims of independent verification or authority.

### Removed

- Removed the `allowed_domains` and `blocked_domains` parameters from `web_search`, together with provider-specific query rewriting and local URL filtering.

### Fixed

- Scoped `web_search` citation guidance to successful tool results instead of injecting it into every session through `promptGuidelines`. Result payloads now ask naturally for relevant URL citations only when structured sources exist, without requiring a `Sources:` heading or Markdown link format.
- Preserved caller cancellation across concurrent searches, fixed URL normalization around trailing path/query slashes, upgraded fallback URL titles during deduplication, and restored the warning renderer for disabled results.
- Added strict local bounds and Markdown-safe formatting for provider-controlled titles, URLs, snippets, synthesis, related searches, and errors; oversized or malformed source responses no longer flow unbounded into the model context.

## [0.84.13] - 2026-09-01

### Added

- Added a bundled `web_search` extension: a Pi-native tool for querying live web information through MiniMax and DeepSeek search engines. When both engines are configured, searches run concurrently and results are fused — URLs normalized (tracking parameters and fragments stripped), duplicates merged, and hits verified by both engines ranked first. The model-facing payload is Markdown containing up to 12 verified sources (snippets bounded to 200 characters each, dual-engine hits tagged), a DeepSeek synthesis section when available, and up to 8 related searches, followed by a requirement to cite a `Sources:` section. Optional `allowed_domains`/`blocked_domains` filters apply both in the upstream query and as a local post-filter on result URLs (subdomains included); when both are supplied, `allowed_domains` wins.
- Engine failures are independent: if one engine errors, the other's results are still returned, and the tool errors only when every configured engine fails. Requests time out after 60 seconds (MiniMax) or 90 seconds (DeepSeek), and upstream error bodies are truncated to 200 characters. MiniMax search uses the Coding Plan Search endpoint (`POST /v1/coding_plan/search`), which requires a Coding Plan key; DeepSeek search goes through the Anthropic-compatible endpoint with the server-side `web_search_20250305` tool.
- Keys resolve per provider through the runtime's canonical auth chain (`ModelRuntime.getAuth`: runtime API key → `auth.json` → `models.json` → environment), with a direct `auth.json` fallback (provider IDs `minimax-cn`, `minimax`, `deepseek`, including command-configured keys such as `"!op read ..."`) and then the `MINIMAX_CN_API_KEY`, `MINIMAX_API_KEY`, and `DEEPSEEK_API_KEY` environment variables. The MiniMax CN account is preferred and selects the `api.minimaxi.com` search host; the global account uses `api.minimax.io`, overridable via `MINIMAX_API_HOST`. Configure with `/login minimax-cn` or `/login deepseek`.
- When no key is configured, `web_search` is removed from the model's tool set and system prompt entirely — the model never sees or calls it. This is re-evaluated on every session start (`startup`, `/new`, `/reload`, resume, fork), so a mid-session `/login` takes effect from the next session onward. The tool stays registered: it remains listed in `/tools` (where it can be force-enabled, in which case calls fail with the disabled message), and historical sessions render normally.
- Presentation is Pi-native: the call line shows the query and active domain filters, in-flight renders show the engine label with elapsed time past 2s, the collapsed result shows hit count, engines, duration, and a top-domain preview, and expanding renders the result sections from `details` — without the model-facing agent directives — falling back to the raw payload for legacy entries.

## [0.84.12] - 2026-08-31

### Upstream sync: Pi v0.84.4

- Added between-turn compaction: Pi now checks the compaction threshold after tools finish and their results are appended, and compacts inside the same agent run before starting the next assistant response. This replaces the Fork's own mid-turn compaction patch, which is retired along with its fail-closed stop, its stale-usage context estimate, and the `timing` field previously carried on `session_before_compact`. The Fork's cut-point fix is kept, and now also protects this new path from becoming a no-op after a large tool batch.
- Added terminal capability overrides for OSC 8 hyperlinks, the inline image protocol, and truecolor, configurable through `terminal.hyperlinks`, `terminal.images`, and `terminal.trueColor` or the matching `PI_HYPERLINKS`, `PI_IMAGE_PROTOCOL`, and `PI_TRUE_COLOR` environment variables, for terminals where auto-detection fails behind a proxy or multiplexer.
- Added the `fullscreenCopyOnSelect` setting, on by default. Disabling it keeps a fullscreen selection highlighted and routes Ctrl+X to that selection instead of the last assistant message.
- Added the `ui_prompt_start` and `ui_prompt_end` extension events, fired around blocking `ctx.ui` prompts so host integrations can report "waiting for user" rather than "running", with nested prompts coalesced into one span.
- Added the RPC `clear_queue` command, which removes queued steering and follow-up messages and returns their text so a client can restore them in its editor.
- Changed llama.cpp handling to auto-load the configured preset on first use and to report loading state more accurately.
- Fixed summarization persisting a truncated summary when generation hit the token cap: a length stop no longer becomes a session checkpoint, for compaction, turn-prefix, and branch summaries alike.
- Fixed a custom message appended during tool execution being ordered ahead of the tool results it followed.
- Fixed toggling thinking-block visibility rebuilding the transcript, which discarded the output of a still-running bash tool.
- Fixed session files with an unterminated final line failing to parse.
- Fixed process-tree cleanup on Windows depending on `PATH` to find `taskkill`; it now uses the System32 absolute path and tolerates a failed spawn.

### Fixed

- Fixed a `bg wait` losing its task's completion when the turn was interrupted in the same tick the task settled. Delivery was claimed on the waiter's behalf by the task's own finalization, so an abort arriving after that claim discarded the result while the `<background-task>` notification stayed suppressed — the finished task's status was never reported anywhere. Delivery is now claimed only by whoever actually delivers, and the last waiter to leave without delivering sends the notification itself. A related leak is gone too: each `bg wait` left an abort listener attached to the turn's signal, so a turn with many waits tripped Node's max-listeners warning.
- Fixed `/bg` task rows and `<background-task>` notification summaries overflowing the terminal width for commands containing wide characters. The label was truncated by code-point count rather than display width, so a CJK command produced a row roughly twice its intended width; it now uses the same width-aware truncation as the rest of the TUI. An invalid `bg` timeout is also reported with the same wording as the built-in bash tool, which owns the rule.

## [0.84.11] - 2026-08-26

### Changed

- Increased the bundled Subagent maximum concurrency limit from 5 to 6 active workers.
- Redesigned the bundled Subagent collapsed view around a compact flow grid: each task renders as one status-marked cell — a breathing dot-to-star bloom spinner while running, a static muted `○` while queued, and `✓`/`×`/`■` when settled — showing only its ordinal and profile, cells wrap at their boundaries with uniform widths so continuation rows stay column-aligned, and the call header settles on a quiet `● Subagent` title. Batch elapsed time and aggregate cost moved into a `── Batch` summary line at the top of the expanded view; activity summaries, per-run durations, failure details, and retry countdowns are no longer echoed in collapsed rows. Live refresh runs at the spinner cadence while a task is running and the card is collapsed, falling back to a one-second cadence when expanded or settled, and switching between the two takes effect immediately when the card is expanded or collapsed.
## [0.84.10] - 2026-08-24

### Upstream sync: Pi v0.84.3

- Added the optional Windows `powershell` tool and its Extension API/SDK types, `session_compact_failed` lifecycle events, compaction and branch-summary billing notices, and `toolcall_start` ID/name metadata for JSON and RPC clients.
- Changed model and thinking selection to remain session-scoped unless explicitly saved, added per-model thinking defaults, and added OpenAI-compatible thinking-budget controls for vLLM, Qwen/SGLang, and llama.cpp. Updated inherited model catalogs and compatibility metadata for xAI, Z.AI, Qwen Token Plan, DeepSeek, Google, Bedrock, Azure OpenAI, GitHub Copilot, Kimi, and related providers.
- Updated Windows and WSL keybinding defaults, nested skill discovery, deterministic package glob behavior, non-downgrading npm package update checks, and llama.cpp loading/sleeping model handling.
- Fixed dash-prefixed prompts through the `--` delimiter, UTF-8 BOM parsing in user configuration and frontmatter, compaction usage accounting and threshold checks, and related provider/model compatibility issues.

## [0.84.9] - 2026-08-23

### Changed

- Redesigned the bundled Subagent transcript around stable `#N` task rows. Collapsed running and settled cards now keep every task in input order on one terminal-width-aware line, show direct states or activities instead of prompt excerpts, move elapsed time and settled aggregate cost into the native title, and drop the redundant progress/outcome lines. Expanded sections remove the repeated prompt-head summary and verbose metric labels, show the complete original Prompt during execution as well as after settlement, and reveal a terminal task's Error/Report immediately while sibling tasks continue.

## [0.84.8] - 2026-08-22

### Changed

- Rewrote the bundled Todo extension's model-facing copy along the split Pi's built-in tools use: the tool description now carries mechanism only (what each action does, input bounds, the single-`in_progress` rule, and that ids are never reused), while when-to-use policy moved into four single-clause `promptGuidelines` bullets matching the register of the system prompt's `Guidelines` section.
- Applied that same split to the remaining bundled extensions that register tools. `deepwiki` lost the two `promptGuidelines` bullets that documented `page` and `repoName` syntax already stated on those parameters, and a hardcoded repository suggestion that was reaching every session in every project; `question` lost the when-to-use paragraph its first guideline already carried, plus seven per-field authoring rules duplicated from `QuestionParams`; `bg` lost the two policy sentences its guidelines already carried and now backticks its own name; `subagent` promoted "do not delegate a task you can finish with one or two direct tool calls" out of the description, where the model only saw it after deciding to call the tool, into the guideline that previously restated the profile list. Descriptions that repeat their own parameter schema were trimmed to the rule models most often break, following `edit`, which states the `oldText` uniqueness rule in both places and nothing else twice. No behavior changed.

### Fixed

- Fixed an interrupted `bg wait` silently dropping its task's completion: the wait held a delivery claim that was never released on abort, so the `<background-task>` notification was suppressed and the finished task's result was lost. The claim is now released when the turn aborts.
- Fixed a replayed unfinished `bg wait` row refreshing once a second forever from a bogus elapsed anchor; the live row now requires the wait to have actually started, not just to be partial.
- Fixed auto-compaction aborting a run instead of compacting when the tool results trailing the last assistant message exceeded `compaction.keepRecentTokens` on their own: tool results are not valid cut points, so no cut point existed at or after the entry that crossed the budget and the search silently fell back to "keep everything", leaving nothing to summarize. The cut now lands on the last valid cut point. Subagent workers hit this reliably because their whole session is a single turn — one prompt followed only by assistant and tool result entries — which leaves the fewest possible cut points; the run ended with `Stopped before the next provider request because auto-compaction did not produce a safe context`.
- Subagent runs now report auto-compaction in their activity log — in progress, the before/after context sizes on success, and the reason on failure — so a worker blocked by compaction can be diagnosed from its panel. Previously the session's compaction events were dropped by the subagent adapter, so the warning its error message points at was never rendered.
- Fixed the bundled Todo extension repeating the headline's ID list as the only detail line when a `delete` call was expanded; a settled deletion now names each removed task's ID and subject, and an unsettled one adds no detail line at all.
- Fixed Todo's collapsed call preview letting an empty subject consume one of its two preview slots while streaming arguments are still arriving.
- Todo's capacity error now names its remedy (`delete completed or obsolete tasks first`), because completed tasks keep counting against the 20-task limit.
- Hardened Todo against tampered input: every session-history field read during branch replay is now guarded, and created IDs are derived from the validated before/after states instead of re-reading the tool arguments after validation.
- Fixed the bundled DeepWiki extension's `action` enum describing `contents` as reading the full generated wiki, which is the usage the `page` parameter on the same schema tells the model to avoid.

## [0.84.7] - 2026-08-21

### Fixed

- Fixed `/agents` flashing the main editor for one frame between nested TUI pages by keeping profile, settings, model, and thinking navigation inside one custom UI lifecycle.
- Fixed `/router` flashing the main editor between nested menus, prompts, confirmations, catalog loading, and model selection by keeping its complete TUI flow inside one custom UI lifecycle.
- Fixed an uncaught TUI crash when the Background tool received an incomplete streaming argument frame by keeping its call renderer valid until the action and create command are available.

## [0.84.6] - 2026-08-15

### Added

- Added `wait` and `list` actions to the bundled Background extension's new single `bg` tool: `wait` blocks (bounded, default 20s / max 60s) for a task's completion and delivers it inline with the output delta since a given byte offset — the followUp notification is suppressed so the completion is delivered exactly once — and `list` enumerates known tasks (running first, five most recent finished) for the model.
- Added an optional `description` label to Background task creation, shown in `/bg`, task listings, and the completion notification.
- Added a stall watchdog to the bundled Background extension (Claude Code CC-1175 design): a task whose output stops growing for 45s with a prompt-looking tail (`(y/n)`, `Press Enter`, …) is flagged `waiting for input`, sends a one-shot notification with remediation advice (kill and re-run with piped input or a non-interactive flag), marks the task in `/bg` and the footer statusline, and never fires twice or on merely-slow tasks.
- Background task output files are now created exclusively (`wx`), so creation can never truncate an existing file or a symlink target.
- Added a live pending line to the bundled Background extension's `bg wait` transcript row: while the wait is open it refreshes once per second with elapsed/wait-window and the new-output delta since the wait began (e.g. `bg wait bg-3f · waiting 12s/20s · +3.2KB new output`), then settles with the result row.
- Added single-line scrolling (`↑`/`↓`) to the `/bg` output view alongside paging, and a `── finished ──` separator between running and finished tasks in the `/bg` list.

### Changed

- Merged the bundled Background extension's `bg_bash`, `bg_logs`, and `bg_kill` tools into one `bg` tool with an `action` parameter (`create`/`read`/`wait`/`kill`/`list`), rewrote the model-facing copy around the full task lifecycle (including the do-not-append-`&` and never-sleep-poll rules), and made every task's output readable with the built-in read tool via its plain output file.
- Added optional `ctx.getShellSettings()` for extensions, exposing the session's `shellPath` and `shellCommandPrefix` exactly as the built-in bash tool uses them (older hosts without it fall back to disk settings); the `ShellSettings` type is exported from the package root.
- The `/bg` task list now adapts its visible rows to short terminal windows (down from 10), and the output view only re-reads a task's output file when its byte count actually changed — finished tasks are read once; fully-settled menus stop redrawing entirely.
- A collapsed Background completion notification now shows the output file's name instead of its full path (the full path and tail remain available when expanded).
- The Background footer segment now reports stalled tasks separately (`bg 2 running · 1 waiting for input · 2 done`), so the counts add up.
- `/bg` kill feedback now reads `stopping <id>…` and expires once the task settles; any keypress also clears it.
- Restructured the bundled Subagent extension internals into a pure per-run state machine with dedicated cancellation scopes, a loop-free two-pass details budget, and shared model-selection and choice helpers for `/agents`; the tool schema, `subagent.json` format, `/agents` interaction contract, and public result shapes are unchanged.

### Fixed

- Fixed the bundled Subagent extension missing tasks that were still queued at the concurrency gate during session shutdown (a queued task could start after the shutdown snapshot and keep running), worker runs not settling when aborted while worker resources were still loading, the live activity line clearing while parallel tools were still running, and progress updates being swallowed when only usage cost or the context watermark changed.
- Fixed the bundled Background extension building its shell configuration from disk instead of the current session's settings, which could diverge from the built-in bash tool on SDK hosts using a custom agent directory or in-memory settings, and rejecting over-limit `bg_bash` timeouts synchronously instead of failing the started task asynchronously.
- Fixed Background completion notifications embedding XML-illegal characters (lone surrogates, U+FFFE/U+FFFF, control characters) by filtering all notification fields through a dedicated XML 1.0 character filter, and the `/bg` output view no longer renders an empty resume hint when `pageDown` is unbound.

## [0.84.5] - 2026-08-14

### Added

- Added `ExtensionContext.modelRuntime`, exposing the parent session's canonical model/authentication runtime for nested SDK sessions without provider or credential mirroring.
- Added the bundled Background extension: `bg_bash` runs shell commands in the background with automatic completion notifications (queued while streaming, waking the agent when idle), `bg_logs` reads bounded output slices, and `bg_kill` stops a single task. `/bg` opens an inline task menu (like `/model`) with an Enter-to-open live output view, and running counts surface in the footer as `bg N running · M done`. Background tasks inherit the session's `PI_*` variables like the built-in bash tool.
- Added inherited fullscreen transcript search with `Ctrl+Shift+F`, configurable search-match theme colors, next/previous navigation, host-clipboard selection copy, and unbound single-line transcript scrolling actions.
- Added `defaultTools` for selecting startup built-ins, `fullscreenExitOutput` for choosing transcript or resume-hint output, and `--use-theme <name[/name]>` for a per-run initial theme.
- Added experimental strict JSON-schema constrained sampling for the default `read`, `bash`, `edit`, and `write` tools under `PI_EXPERIMENTAL=1`, plus `expandPromptTemplates` for extension `pi.sendUserMessage()` calls.
- Added inherited `createGatewayBindingFetch()` for tokenless Cloudflare AI Gateway bindings, `AssistantMessage.endTurn`, tool-call namespaces, and OpenAI Responses `additional_tools` compatibility.

### Changed

- Followed upstream Pi `v0.84.2`, updating the exact `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, `@earendil-works/pi-tui`, `@earendil-works/pi-client`, and `@earendil-works/pi-protocol` runtime dependencies to `0.84.2`.
- Replaced the inherited Mistral SDK transport with a native Chat Completions HTTP stream, changed inherited Kimi Coding requests to use Pi's runtime user agent, and enabled message-anchored OpenAI Responses `additional_tools` where supported.
- Redesigned the bundled Subagent around one required `tasks` array: one item launches one worker and multiple items run concurrently through the session-wide five-worker gate, with Explorer as the default and results kept in input order. Calls now preflight the whole batch before launch, task-retry backoff releases its concurrency slot, and partial batches have an explicit aggregate status.
- Reduced Subagent profiles to the two built-ins, Explorer and General. Explorer retains prompt-constrained read-only Bash for Git inspection; `/agents` now configures only these profiles and saves each model, thinking, or inherit selection immediately without a draft or Apply step.
- Simplified the Subagent transcript: running collapsed cards show a progress header plus one row per task, settled collapsed cards show the aggregate outcome plus one status row per task, and settled expanded cards show each original Prompt and final Report. Streaming assistant tails and inferred activity phases were removed.
- Stale or invalid `subagent.json` files (pre-redesign formats, unknown profiles, malformed JSON) are reset to an empty inheriting config on load instead of failing the tool call or `/agents`.

### Fixed

- Fixed managed `fd`/`rg` downloads blocking TUI startup with hidden diagnostics, and fixed concurrent startup/model-selector catalog refreshes cancelling and restarting one another.
- Fixed JSON and RPC `message_update` events dropping cumulative usage, `pi.sendMessage(..., { triggerTurn: false })` steering an active run instead of only recording its message, and custom system prompts concatenating the working-directory line with later prompt content.
- Fixed inherited provider behavior across GitHub Copilot, DeepSeek, Amazon Bedrock, Google Generative AI, Vertex AI, and OpenAI Responses, plus fullscreen search, mouse selection/link activation, overlay scrolling, split `Alt+Enter`, idle repainting, and LaTeX parsing.

### Breaking Changes

- Removed the Subagent single/parallel parameter modes, caller-supplied task descriptions, dynamic user/project profile files, and compatibility parsing for old tool or configuration shapes. The tool now accepts only `{ tasks: [{ prompt, agent?, cwd? }] }`, and `subagent.json` accepts only `explorer` and `general` profile keys.

## [0.84.4] - 2026-08-11

### Added

- Added `npm run diff:upstream -- --target v<version>`, which classifies an upstream release diff against the deviation ledger for synchronization triage: changes touching registered deviations, adoption candidates the fork has not touched, and removed upstream paths.

### Changed

- Redesigned the bundled Subagent `/agents` command around an alphabetized, title-cased profile picker and a unified model-search/thinking editor; model and thinking changes now commit together, while lowercase profile identifiers and inheritance semantics remain unchanged.
- Slimmed the deviation ledger schema to category, intent, and optional covering tests, dropping the constant verification-status field. The `diff:upstream` report now folds directory-registered paths into single annotated lines, and `maintainers/upstream.md` documents what each category means and how to treat it during synchronization.
- Reworked the bundled Todo UI into a width-responsive one-line widget that shows subjects only, hides when no unfinished work remains, and leaves full subject-and-description output to `/todos`; completion timers and visibility caches were removed.

### Fixed

- Fixed `/agents` placing model-facing Profile guidance in the dialog title; concise human-facing descriptions now render in full and wrap below the selected Profile.

### Breaking Changes

- Replaced the bundled Todo tool with a smaller v2 protocol: `create` now accepts one ordered `items` array for both single and batch creation, while only `update`, `list`, and batch-ID `delete` remain. Dependencies, active-form/owner/metadata fields, tombstones, filtering, pagination, `get`, and `clear` were removed; subjects and descriptions can no longer be cleared to empty strings, and current lists are capped at 20 tasks. Tool-result `details` now use `{ schemaVersion, change, state }`; historical v1 snapshots are intentionally not restored.

### Removed

- Removed the unused `SelectOption` object form from the Extension API select dialog; `ui.select()` takes plain string options again. The bundled extensions already render rich choices through their own dialogs, and the startup, RPC, and selector paths return to upstream behavior.

## [0.84.3] - 2026-08-10

### Added

- Added `maintainers/deltas.json`, a per-path deviation ledger covering every modified or dropped upstream file with category, intent, covering tests, and verification status. `npm run diff:upstream` annotates its report from the ledger and `--check` now fails on unregistered deviations and stale entries.

### Changed

- Changed the default interactive TUI mode from `regular` to `fullscreen`. The regular inline mode remains available through `tuiMode` in settings or `--tui-mode regular`.
- Extracted automatic compaction (mid-turn, post-run, and pre-prompt threshold checks, overflow compact-and-retry recovery, and the fail-closed stop) from `AgentSession` into a dedicated `CompactionController`. Behavior is unchanged; manual `/compact` stays in `AgentSession`.
- Centralized distribution deltas behind `config.ts` constants: the `@astralyn/pi` package name (extension loader aliases and the first-time-setup guard), the disabled upstream install-telemetry endpoint, and the update-notification changelog hint. The internal telemetry helper regains its upstream name; the provider-attribution behavior and settings UI wording are unchanged.

### Removed

- Removed the coalescing terminal render patch (atomic write batching for IME stability and scrollback preservation across content-driven full redraws). Fullscreen mode renders in the alternate screen and does not need it; regular mode returns to upstream rendering behavior, including IME candidate-window movement and scroll-to-bottom on full redraws.
- Removed the `rendersOwnProgress` and `renderRefreshIntervalMs` tool definition fields and the `cancelHint`/`subtitle` select dialog options from the Extension API. The generic `Running… (Ns)` row now only covers bash; time-driven tool renderers self-schedule repaints through `context.state` timers and `context.invalidate()`, and the bundled DeepWiki tool shows its own query elapsed time.

## [0.84.2] - 2026-08-09

### Removed

- Removed the bundled rewind extension, including per-edit backups, the `/rewind` settings command, and `/tree` work-tree restoration. Existing `~/.pi/agent/rewind/` data is no longer read and can be removed manually; historical `pi-rewind-snapshot` session entries remain inert.
- Removed the bundled Biu extension, including the `/biu` workflow command, `biu://` path resolution for the core file tools, and the SPEC approval gate. Existing `~/.pi/agent/biu/` workspace data is no longer read and can be removed manually; historical `biu-mode` session entries stay inert and `biu-kickoff` messages fall back to the default custom-message rendering.

## [0.84.1] - 2026-08-07

### Added

- Added `pi auth check` for provider/model credential preflight with optional JSON output and credential emission; the existing `pi auth print-api-key` and `pi auth print-bearer-token` commands now share the unified `pi auth` parser while keeping case-insensitive `--min-expiry` duration units.
- Added inherited Qwen Token Plan Individual as a built-in provider with its documented subscription model catalog and the shared international `QWEN_TOKEN_PLAN_API_KEY`.
- Added `terminate` support to blocked extension `tool_call` events so all-terminating batches can skip the automatic follow-up model call.
- Added the inherited coding-agent harness factory (`src/server/create-harness.ts`) composing built-in tool prompt contributions for server-side embedding.
- Added inherited fullscreen double-click word, triple-click paragraph, and granularity-aware drag selection, unbound half-page transcript scrolling actions, and right-click clipboard paste on Windows.

### Changed

- Followed upstream Pi `v0.84.1`, updating the exact `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, `@earendil-works/pi-tui`, `@earendil-works/pi-client`, and `@earendil-works/pi-protocol` runtime dependencies to `0.84.1`.
- Changed the scrollback-preservation window to live entirely in the coalescing terminal: the viewport top is read through pi-tui's public `captureRenderState()` instead of a private field, and the user-input half of the window is observed on the shared terminal's input path instead of per-renderer TUI listeners.
- Softened the inherited bash tool's `PI_*` environment guideline to reduce unnecessary inspection commands, and reduced worst-case automatic terminal theme detection delay from 200 ms to 100 ms.

### Fixed

- Fixed inherited extension TUI method wrappers recursing indefinitely when delegating to the original method.
- Fixed inherited `Agent.reset()` clearing transcript and runtime state during active runs; it now rejects until the agent is idle.
- Fixed inherited LaTeX relation, multiplication, and named-operator spacing, matrix composition with stacked fractions, operator limits, and adjacent matrices, and reduced fullscreen mouse event volume under tmux, Zellij, and GNU Screen.

## [0.84.0] - 2026-08-07

### Added

- Added inherited fullscreen TUI mode with a sticky editor/footer, independently scrollable transcript, runtime mode switching, draggable configurable scrollbars, stacked notifications, fullscreen navigation bindings, and opt-in `Ctrl+P`/`Ctrl+N` prompt-history navigation.
- Added inherited Mermaid diagrams and terminal-friendly Unicode LaTeX rendering for interactive Markdown, plus chainable display-only `pi.registerMarkdownTransformer()` extension hooks.
- Added per-directory `AGENTS.override.md` context files, arbitrary OpenAI-compatible `samplingParams`, opt-in vLLM thinking-token budgets, finish-reason inference for compatible streams, and built-in Baseten provider support.
- Added experimental remote-session APIs through the new `@astralyn/pi/client` export, backed by the exact `@earendil-works/pi-client` and `@earendil-works/pi-protocol` dependencies, plus `CredentialSynchronizationError` for committed credential changes whose local model-state synchronization fails.
- Added the bundled TUI-only Biu extension: `/biu` toggles a simple development workflow (plan → optional decompose → execute → archive) whose state lives in the frontmatter of private workspace Markdown files addressed through the `biu://` scheme; inside the mode, `/biu` opens a compact menu with continue, deterministic archiving, and exit. Each turn injects the stage playbook together with a read-only workspace snapshot.
- Added a user approval gate for the Biu SPEC: marking `biu://SPEC.md` as `ready` opens a confirmation dialog, and declining blocks the write and returns the feedback to the model as the tool result, mirroring Plan Mode's approve/reject loop.
- Added the `execution: direct|tasks` frontmatter field to the Biu SPEC: the plan stage records the agreed execution path before approval, and the execute stage loads a single-purpose playbook (direct implementation, decomposition, or an undecided fallback for older SPECs) instead of re-asking how to proceed.

### Changed

- Followed upstream Pi `v0.84.0`, updating the exact `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, and `@earendil-works/pi-tui` runtime dependencies to `0.84.0`; added exact `@earendil-works/pi-client` and `@earendil-works/pi-protocol` `0.84.0` dependencies, Mermaid rendering, and Undici 8.9.0.
- Changed tool call chrome so multi-line call previews continue the dim `│` rail from the status dot: args, blank lines, and the result now read as one connected block instead of an indented island above a lone rail.

### Breaking Changes

- Changed JSON and RPC `message_update` events to carry only `assistantMessageEvent` deltas. The cumulative `message` and `assistantMessageEvent.partial` fields were removed; clients must assemble deltas between `message_start` and the authoritative `message_end`.
- Renamed the inherited pi-ai `ModelsStreamTransforms` interface to `ModelsRequestTransforms`, reflecting that header transforms apply to all authenticated provider requests.
- Changed model/provider extension contracts: `ModelRegistry.refresh()` now accepts `ModelsRefreshOptions` and returns `ModelsRefreshResult`; returned provider headers preserve `null` deletion markers; `ModelRuntime.setRuntimeApiKey()` accepts auth cancellation options; OAuth `refreshToken` receives an `AbortSignal`; and native provider refreshes publish through `context.stored` and generation-checked `context.publish()`.
- Adopted pi-agent-core's v4 lane-based session APIs and promoted v2 `AgentHarness` APIs to the default export, replacing the inherited legacy experimental and repository contracts.

### Fixed

- Fixed credential and catalog concurrency stalls: OAuth refreshes release storage locks, forced availability refreshes can bypass stalled passes, concurrent stores avoid lock convoys and lost updates, and login, `/model`, and `/scoped-models` use cached state without waiting indefinitely for remote catalogs.
- Fixed Windows file-tool paths from Git Bash, MSYS, Cygwin, and WSL, path-containing `find` globs, and root-level `find` result relativization.
- Fixed manual and automatic compaction races, queued prompts during `/compact`, truncated responses that should compact and retry, and credential-resolved GitHub Copilot endpoints in compaction and extension model calls.
- Fixed oversized tool-result images bypassing resizing, malformed package manifests crashing startup, symlinked session discovery, Git package dependency recovery, and transient management HTTP requests lacking bounded retries.
- Fixed fullscreen terminal shutdown, image rendering and transcript performance, copy feedback, settings search input, editor navigation, and custom-editor autocomplete limits.
- Fixed inherited provider and transport behavior across Anthropic, Google, OpenAI Codex, GitHub Copilot, Fireworks, Groq, Bedrock, and OpenAI-compatible gateways, plus terminal width, color, image, mouse, and Windows keyboard handling.
- Updated Undici to 8.9.0 and pinned `brace-expansion` 5.0.9 to address their published security advisories, including GHSA-rgw5-rvv9-x895.
- Fixed extension confirm dialogs folding the message into the accent-bold title; the message now renders as a muted subtitle under the title.
- Fixed Router allowing the active session model or its relay to be disabled or removed, leaving stale model state; catalog selection now keeps the current model selected and removal asks the user to switch models first.
- Fixed partial Router thinking maps omitting `xhigh` and `max` at runtime while the UI reported them enabled; omitted levels now inherit the five-level GPT Gateway defaults while explicit `null` choices remain hidden.
- Fixed Biu archiving leaving the cycle half-moved when a file move failed mid-archive: already-moved files now roll back, and an incomplete rollback reports where the recovery data is instead of failing silently.
- Fixed Biu archive rollback failing on Windows when the state write failed after all files were moved: the fresh empty tasks/ directory no longer blocks the move-back, because it is recreated only after the state reset succeeds.
- Fixed Biu refusing to lose leftover cycle files: when biu.json is missing but SPEC.md or task files are still present, a fresh workspace is no longer created over them.
- Fixed Biu accepting hand-edited `biu.json` files with dependency cycles or self-dependencies, and new tasks accepting non-ready initial statuses despite the ready-by-default contract.
- Fixed the Biu task id schema permitting longer ids than the `TASK-` plus 1-80 format, and Biu Mode in a directory without a cycle now starts a fresh workspace instead of reporting a state error.
- Fixed Biu tool calls failing through API adapters that materialize optional flat-schema fields: arguments are now projected to the selected action, and task creation tolerates a semantically neutral required `status: "ready"` while still rejecting other initial statuses.
- Fixed Biu opening a blocking, information-poor selector in RPC mode; the workflow is now explicitly interactive-TUI-only and stays inactive without overwriting the branch flag in RPC, JSON, and print sessions.

## [0.83.0] - 2026-07-30

### Added

- Added `pi auth print-api-key` and `pi auth print-bearer-token` for exporting a model provider's configured credential to external clients; OAuth bearer tokens refresh through the normal auth path and support a configurable minimum remaining lifetime.
- Exposed the active session's read-only scoped model list as `ctx.scopedModels` for extensions.
- Added inherited per-request `fetch` injection for supported text and image provider transports, plus the inherited `"pending"` stop reason for partial streaming messages and raw provider stop reasons across Anthropic, Amazon Bedrock, Google, Mistral, and OpenAI adapters.
- Added inherited manual redirect URL and authorization-code entry to OpenRouter login for remote and headless environments, and Claude Opus 5 support through GitHub Copilot with adaptive thinking and a 1M context window.

### Changed

- Followed upstream Pi `v0.83.0`, updating the exact `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, and `@earendil-works/pi-tui` runtime dependencies to `0.83.0` and TypeBox to `1.3.7`.
- TypeBox 1.3.7 removes deprecated APIs including `Type.Base`, `Type.Awaited`, `Type.Promise`, `Type.AsyncIterator`, `Type.Iterator`, `Type.Options`, and `Value.Mutate`; extensions using them must migrate to supported APIs.
- Changed inherited OAuth resolution to refresh tokens with less than five minutes of validity remaining instead of waiting until expiration.
- Consolidated maintainer and public documentation, streamlined package link and navigation validation (`scripts/check-docs.mjs`), and simplified upstream synchronization around a recorded baseline manifest (`maintainers/upstream.json`) and worktree classifier (`scripts/diff-upstream.mjs`).

### Fixed

- Fixed startup resource listings omitting file-backed system prompts, duplicate project context in nested Git worktrees (including drive-letter case differences on Windows), and extension resource reloads losing package provenance metadata.
- Fixed concurrent user Bash cancellation, RPC Bash bypassing `user_bash` extension handlers, active responses surviving session replacement or committed tree navigation, and duplicate interactive subscriptions during startup session switches.
- Fixed filtered model selection retaining a stale row, failed Git installs leaving partial checkouts, llama.cpp streaming usage remaining disabled, and uppercase credential-expiry units being interpreted incorrectly.
- Fixed inherited Qwen Token Plan reasoning controls, Z.AI output-limit parameters, configured Amazon Bedrock profile precedence, narrow-terminal image fallbacks, and OpenAI-compatible function arguments accompanied by empty custom payloads.
- Fixed quoted external-editor commands whose executable or arguments contain spaces, path-segment `find` globs on Windows, and project trust misclassifying operating-system home skills when `HOME` points elsewhere or losing decisions when Windows path casing changes.

### Removed

- Removed the existing bundled Plan Mode implementation, its legacy extension example, tests, and user documentation ahead of a replacement design.

## [0.82.7] - 2026-07-28

### Added

- Added shell-wide delayed progress for native tool calls: default-shell tools still running after two seconds show a live `Running… (Ns)` row, while tools with purpose-built progress UI can opt out.
- Added `renderRefreshIntervalMs` for extension tools that need their call/result renderers rebuilt while a result is partial. It is independent of `rendersOwnProgress`, which only suppresses the generic `Running…` row, and refresh is bounded and lifecycle-safe.

### Changed

- Reworked native tool presentation so the dim `│` rail continues through every result line, empty lines retain the rail, collapsed-line hints share one counted and keybinding-aware format, and `grep`/`ls` join `read`/`find` in the collapsed `explore` group. Built-in calls now use consistent path links, flags, limits, and honest truncation; Bash reports hidden command lines, and `edit` shows Diff statistics with a bounded ten-line collapsed preview.
- Improved bundled tool transcripts: Todo batch calls preview subjects and expand every bounded item; Subagent failures use separate wrapped reason lines with sentence-aware excerpts and consistent expanded sections; Question calls reveal full prompts on expand and preserve partial cancelled/clarification answers; Plan calls render expanded Markdown with clearer decision hierarchy; and DeepWiki uses normalized, subdued one-line summaries with an inline expand hint.
- Reworked plan mode into read-only exploration: it now activates `grep`/`find`/`ls`, permits only the read-only `explorer` subagent profile, and keeps Bash available under a prompt-enforced (not sandboxed) read-only contract; `edit` and `write` remain disabled.
- Plan files now live per project under `<agentDir>/plans/<project>/` with timestamped names; `/plan` opens a TUI panel to exit or paste a saved plan path, while existing legacy plan paths remain usable.
- Compact-then-execute plan kickoffs now appear as a collapsed plan card showing the title and saved path; expand it to view the full kickoff Markdown.
- Standardized compact interactive key hints on the first configured binding with readable special-key labels and `key action • key action` phrasing in the extension selector and Question dialogs.
- Documentation checks now validate same-page and cross-page Markdown fragments, and upstream delta checks reject stale distribution-owned registrations.

### Fixed

- Fixed the router replaying relay-supplied generic `item_*` IDs into later stateless requests, where strict Codex gateways reject a reasoning item unless its ID begins with `rs_`. The relay now omits recognized ResponseItem variants' optional top-level identity IDs while retaining required semantic reference IDs, `call_id`, and encrypted reasoning content, matching Codex CLI 0.145's default non-Azure `store: false` request behavior.
- Fixed nested foreground/background theme styling losing the outer color after an inner reset, and fixed manual `!!` command headers losing their dim border color after the first output update.
- Fixed Todo batch headlines saying `1 tasks`, fixed shell-wide and Subagent duration rollover from showing raw 60–89 second values or impossible `1m 60s` timestamps, and stopped collapsed Question schema errors from dumping the full validator report and received arguments.
- Fixed silent Subagent elapsed clocks and retry countdowns freezing between progress updates. Single and parallel cards now refresh once per second without a duplicate generic progress row; provider/task retry countdowns share bounded deadline metadata, show `Retrying now…` at zero, and abort cleanly during backoff or SDK initialization.
- Fixed other time-driven TUI lifecycle defects: deadline-based dialog countdowns no longer drift across event-loop stalls or sleep; `/resume` relative ages refresh while open; `/tree` label timestamps reclassify at local midnight; Armin rain no longer redraws forever on empty columns; and selector/animation timers are disposed on close, replacement, chat rebuild, or shutdown.
- Corrected bundled-extension inventories and usage guidance to reflect the shipped plan, subagent, and todo workflows; repaired the RPC type link and clarified that activating `bash` is not a read-only tool configuration.
- Updated the packaged `brace-expansion` dependency to 5.0.8 to address GHSA-mh99-v99m-4gvg.

## [0.82.6] - 2026-07-27

### Added

- The bundled `todo` tool now supports atomic `create_many` planning batches (up to 20 tasks) with stable batch keys and intra-batch dependencies, paged/searchable/unblocked `list` queries, and bounded nested JSON metadata. Task snapshots are schema-versioned and defensively replayed, so malformed latest history falls back to the last valid snapshot. `clear` now requires `confirm: true` plus the current `expectedCount`; an active task that gains an unresolved dependency automatically returns to `pending`.

- Select dialogs can now carry a second layer of information: `ctx.ui.select()` accepts `{ label, description }` options, rendering the description as a muted line under the label so the action and its trade-off can be scanned separately, and takes `subtitle` (a muted line under the title, for context that is not itself a choice) and `cancelHint` (wording for the dismiss hint, for dialogs where `Esc` is not destructive). Plain `string[]` options still work, and `select()` still resolves to the chosen label. RPC clients receive labels only, so the wire protocol is unchanged. See [extensions](docs/extensions.md).

### Changed

- Returned bash output decoding to the reviewed upstream UTF-8-only streaming `TextDecoder`, removing the distribution-specific OEM-code-page fallback and per-line buffering. Legacy Windows console programs that emit non-UTF-8 bytes now follow upstream behavior and may render replacement characters.

- Collapsed `todo` groups now summarize completed operations — created IDs, status updates, list counts, deletion, and clearing — instead of hiding their results; failed rows include a sanitized 120-character reason, and `ctrl+o` still reveals full calls and results.

- Redesigned the `exit_plan` approval dialog and tool row. The three choices now separate the decision from its trade-off (`Start executing` / *keep full context*) instead of burying it in a parenthetical, the dialog subtitle reports current context usage — the fact the compact-or-not decision actually turns on — and the dismiss hint reads "keep planning" rather than "cancel", matching what `Esc` has always done. The tool row no longer echoes the plan: a collapsed call shows `exit_plan <title>` (plan body on `ctrl+o`) instead of the whole markdown document escaped onto one line, and the result shows where the plan landed plus what happens next, instead of the mode-precedence text written for the model.
- The plan-mode footer marker now reads `Plan Mode` in the theme's accent color rather than a `plan` tag in warning yellow — plan mode is a working mode, not a warning state.
- Consecutive `todo` calls now collapse into one grouped run like `read`/`find`'s `explore` group, and each call renders as a single headline (`todo create <subject>`, `todo update #2 in_progress`) instead of a raw argument dump. `ctrl+o` expands the group back to full calls, where the headline is followed by the parameters the result never echoes (`description`, `activeForm`, dependency edges). See [tool presentation](docs/bundled/tool-presentation.md).
- Redesigned the subagent transcript around a deep-trimmed collapsed card and a report-cover-sheet expanded view. Collapsed: a running single delegation folds to at most three lines — the intent line now carries tool uses, the `ctx:` watermark, cost, and elapsed time — and a settled card ends with one `tok · tool uses · ctx · $ · duration` metrics line; parallel batches drop the cross-run activity digest, gain stable dim ordinals on run rows (matching the expanded section numbers, immune to active-first reordering), and settle to a `tok · $ · duration` footer. Live lines never quote token totals, which are cache-inflated mid-run. Expanded (`ctrl+o`): each run renders a status line (`✓ Completed · model · thinking`), a metrics line, a fixed two-line `Prompt` preview with honest continuation notes (`… continues, N more lines · capped at 1KB`), an `Activity · last n of N` digest whose successful rows are quiet one-liners (glyphs only for failures and the in-flight row, durations only at ten seconds or longer), a `Working` tail of the last three live lines while streaming, and the full `Report` (or `Error`, with `Report · partial` for salvaged output) rendered as Markdown — replacing the full prompt echo, the glyphed activity dump, and the trailing metadata line. The bundled subagent feature was subsequently removed.
- The subagent tool now accepts an absolute task `cwd` that stays inside the parent working directory — models routinely echo the parent cwd back verbatim — instead of failing the task over path style; escapes are still rejected.

### Fixed

- Fixed the `router` relay rejecting multi-turn GPT conversations on Codex-adapted gateways with `input[i].status: unknown_parameter`. pi-ai replays history per the OpenAI Platform schema — assistant messages carry a hardcoded `status: "completed"`, reasoning items are replayed verbatim from `output_item.done` (which includes `status`), and `output_text` blocks carry `annotations: []` — but Codex CLI's `ResponseItem` serialization emits none of these, so gateways that validate against the Codex schema 400. The relay payload reshape now strips `status` from exactly the item types whose Codex serialization has no such field (`message`, `reasoning`, `function_call`, `function_call_output`, `custom_tool_call_output` — it is required on `local_shell_call`/`tool_search_output` and optional elsewhere, so those keep it), drops `annotations` from `output_text` content, and deletes the pi-specific `prompt_cache_options` request field alongside the other Platform-only fields.
- Fixed the subagent live tail freezing into a lone `…` once a worker streamed more than 1KB of text: bounded details now keep the newest `liveText` via tail-bounding instead of head-bounding, and the renderer skips truncation-notice lines outright, in both the collapsed tail line and the expanded `Working` section.
- Fixed the expanded parallel batch trailer quoting the cache-inflated aggregate token total while runs were still in flight; the trailer now omits `tok` until the batch settles, matching every other live line.
- Fixed the subagent card sitting empty while first-use model-runtime creation or task resolution stalled: the tool now paints `Initializing…` before its first await.
- Transcript excerpt scrubbing now also covers `boundText`'s minimal `[Output truncated.]` notice, and a worker running with `thinking: off` no longer renders a bare `off` segment in expanded batch metrics.

## [0.82.5] - 2026-07-26

### Added

- Added digit quick-select to the `question` tool dialog: pressing `1`–`9` jumps to the numbered option — selecting it in single-select, toggling it in multi-select — and the custom-answer row's number opens its input. See [question](docs/bundled/extensions/question.md).
- Added reverse dependency edges to the `todo` tool: `addBlocks`/`removeBlocks` on `update` let one call mark the tasks that must wait for the current one, with the same existence, tombstone, and cycle validation as `addBlockedBy`.

### Changed

- Gave the built-in `explorer` subagent profile read-only shell access: `bash` joins its toolset for inspection commands (`git log`/`blame`/`diff`, `wc`, `head`), with the system prompt pinning it to read-only use — no redirect (`>`, `>>`) or heredoc writes, no temp files, no git commands that write (add, commit, checkout, restore, stash, clean), no installs, no network. Explorer also skips loading `AGENTS.md`/`CLAUDE.md` project instructions, which read-only exploration doesn't need — the parent interprets its results. The bundled subagent feature was subsequently removed.
- Rewrote the subagent tool's model-facing guidance. The description now leads with why to delegate — keeping intermediate tool output (file dumps, search results) out of the parent's context — states explicitly that reports are not shown to the user and must be relayed, names the task and concurrency limits (8 per call, 5 concurrent), advises direct tools for directed lookups and delegation for investigations that would clearly take more than ~3 searches, distinguishes lookup briefings (hand over the exact command) from investigation briefings (hand over the question), suggests bounding answer length, and carries an example explorer briefing. The `general` profile description now states when to choose it over `explorer`, workers are told only their final message is returned and to quote code only when the exact text is load-bearing, and the briefing `prompt` limit rose from 20,000 to 50,000 characters to leave room for pasted context. The bundled subagent feature was subsequently removed.
- Tightened `question` tool validation: option previews on multi-select questions are now rejected with an explicit `preview_multiselect` error instead of being silently dropped, reserved-label and duplicate checks compare case-insensitively and ignore surrounding whitespace, the unused `Next` label is no longer reserved, and length/count checks that duplicated the JSON schema (already enforced before the tool executes) were removed. Preview markdown rendering is also memoized, so editor keystrokes no longer re-parse previews.
- Tightened `todo` tool validation and model-facing output: parameters that do not apply to the chosen action are rejected with guidance instead of being silently ignored (`blockedBy` on `update` now points at `addBlockedBy`/`removeBlockedBy`), `create` requires a `description` stating what done means, id parameters must be positive integers at the schema level, an empty string clears `description`/`activeForm`/`owner`, a deletion cannot be combined with other edits and reports which pending dependents became fully unblocked, `list` lines show only unresolved blockers plus the task's owner, and the truncation notice no longer suggests a status filter that is already applied. The tool description was restructured into sectioned guidance (when to use, status workflow, examples) with explicit blocked-task handling: create a task for the blocker and link it with `addBlockedBy` instead of faking completion.

### Fixed

- Fixed a parallel subagent batch being reported as a failed tool call when only some of its tasks failed. The result is now an error only when no task completed; partial batches surface per-task status in the report sections instead of pushing the parent to retry work that already succeeded.
- Fixed the `todo` extension's stale-context guard being unreachable: lifecycle replay accessed `ctx.sessionManager` before entering its try block, so the error it meant to swallow after a session replacement raced ahead of the guard. The condition is now detected with the new `isStaleExtensionContextError` predicate (exported alongside `STALE_EXTENSION_CONTEXT_MESSAGE` from the extension API) instead of message-text matching.
- Fixed the `question` tool ignoring turn aborts: the dialog now closes when the tool call is cancelled and resolves with the answers given so far, instead of lingering until the next interaction.
- Fixed cancelling the `question` dialog discarding answers already given; the model-facing result now lists them as partial answers, matching the `Chat about this` flow.
- Fixed `question` dialog interaction papercuts: `Tab` on an unselected single-select option no longer silently commits it when the note editor is cancelled (`Esc` restores the previous selection), and Enter on the `Type something.` row of a multi-select question opens the custom-answer input instead of warning that nothing is selected.
- Fixed tool output expanded with `ctrl+o` losing its top lines (for example an expanded subagent card's header, task, and activity sections) when the expansion pushed the transcript past the screen height. The scrollback-preserving full-redraw rewrite introduced in 0.82.4 repainted only the bottom screenful, so lines newly pushed above the viewport were never written anywhere.
- Scoped the 0.82.4 scrollback-preserving redraw rewrite to the window where it matters: from `agent_start` until the user's next input after the run settles, so streaming markdown reflow can no longer yank a scrolled-up reader while text is arriving — including the run's trailing reflow frames. Within that window, redraws that grow the transcript repaint the visible rows in place and scroll the extra lines in at the bottom row, pushing exactly the right rows — already bearing the new content — into scrollback, and explicit toggles (`ctrl+o`/`ctrl+t`) exempt their own frame. Everywhere else — idle sessions, toggles, mode switches — full redraws keep upstream's wipe-and-replay, leaving scrollback as the clean current transcript with no stale seams or per-toggle residue.

## [0.82.4] - 2026-07-26

### Added

- Added a bundled `plan` extension: `/plan` (or `--plan`) enters a read-only planning mode that disables `edit`, `write`, `bash`, and `subagent`, interviews via the `question` tool, and exits through a user-approved `exit_plan` tool call. Approval saves the plan to `<agentDir>/plans/<sessionId>/NN-<slug>.md` and either continues in place or compacts the context first, restarting execution with the plan embedded in the kickoff message.
- Added subagent recovery from transient provider failures: the worker session's auto-retry backoff is now visible in the run status (`Retrying (n/m) in Xs…`), and a failure that produced no turns or tool uses — such as a preflight auth throw, which bypasses session-level retry entirely — is rerun at the task level with exponential backoff. Runs with partial work behind them are never rerun. The bundled subagent feature was subsequently removed.

### Changed

- Reworked the subagent transcript views. Call headers drop the mode wording: a single delegation renders as `General Agent · <description>` with the profile name title-cased for display (`code-reviewer` → `Code Reviewer`), and a batch renders as `Multi-Agent · N tasks`. While running, the collapsed view leads with a tool-derived intent line (`Applying changes`, `Verifying changes`, `Exploring code` — now also covering inspection commands like `git status` and `rg`, `Investigating a failure`) over the raw tool summary, and shows live elapsed time plus a `ctx:` context watermark that tracks the worker's latest request size. Completed excerpts cut at sentence boundaries, and the expanded activity history grows from 4 to 12 entries.
- Retired the subagent renderer's own `●` status dots in favor of the tool shell's call-level dot: `›` now marks the current position (the running task in a batch, the running tool elsewhere), `○`/`✓`/`×`/`■` cover queued and terminal states, and progress headers omit zero counts. Expanded batches gain a numbered contents list matched to `──` section headers, activity rows show durations of a second or longer and color failed result excerpts, the expanded view keeps the streaming tail visible while a run is in flight, and run metadata names the working directory when it differs from the parent's.
- Raised the subagent concurrency gate from three to five workers, and re-headed parallel result sections as `### <description> (<agent>) — <status>` so repeated profile names stay distinguishable.
- Removed the subagent `chain` mode along with `{previous}` substitution: later steps had to be written before earlier results existed, so chains could only hand off blindly. Sequential work is now driven by the parent, which reads each report before writing the next single-mode briefing and can adapt or stop between steps. The bundled subagent feature was subsequently removed.
- Changed mid-turn auto-compaction to distinguish an extension's voluntary `session_before_compact` cancel from a failure: a cancel now lets the run continue (skipping further mid-turn checks for that run) instead of failing closed, and the event carries a new `timing` field (`"manual" | "midTurn" | "postRun" | "prePrompt"`) so extensions can tell the contexts apart. The "nothing to compact" error now includes the same remediation guidance as the retained-context warning. See [Compaction](docs/compaction.md).

### Fixed

- Fixed auto-compaction to also check the context before continuing a run with queued steering or follow-up messages; previously a turn without tool results skipped the mid-turn check and long follow-up chains could only recover via overflow.
- Fixed the IME candidate window jumping between the caret and the end of the input line while typing with a CJK input method in Windows Terminal and other terminals that anchor the candidate window to the hardware cursor. Each TUI render pass is now flushed to stdout as one atomic write instead of separate frame, cursor-reposition, and cursor-visibility writes, so the terminal never observes the intermediate cursor position (upstream [#6289](https://github.com/earendil-works/pi/issues/6289), [#5200](https://github.com/earendil-works/pi/issues/5200)).
- Fixed the terminal viewport jumping to the top of the buffer when scrolling up through history while a response is streaming, most visibly in Windows Terminal. Content-driven full redraws (triggered whenever a line above the viewport changes during streaming markdown reflow) previously cleared the terminal scrollback with `ESC[3J` and replayed the entire transcript; such frames are now rewritten to overwrite the visible screen in place (avoiding `ESC[2J`, which conhost implements by pushing the screen into scrollback), preserving scrollback, the reading position, and pre-session shell history without accumulating duplicate screen copies. Width-change redraws still clear scrollback since re-wrapped content invalidates it (upstream [#6502](https://github.com/earendil-works/pi/issues/6502), [#5576](https://github.com/earendil-works/pi/issues/5576), [#6050](https://github.com/earendil-works/pi/issues/6050)).
- Fixed the rewind extension's `/tree` restore semantics. Snapshots now anchor to the first user entry of a run (steering/follow-up messages no longer shift the anchor onto a mid-run message), and the restore target mirrors `/tree`'s leaf rules: user-message targets restore to the state before that turn, other targets to the state after it, and navigation is silent instead of rolling back the target turn's own edits when nothing was recorded afterwards. Also fixed resume/fork backup migration to link only retained frames (removing a race with over-cap blob pruning), made restore-side change detection immune to mtime-preserving content swaps, deduplicated case-insensitive tracking keys on Windows, and taught the storage menu's "remove all" to keep backups recently written by other running sessions.
- Fixed subagent working-directory resolution under a symlinked parent directory (macOS `/tmp`, Windows junctions): the containment check compared the real parent path against the unresolved candidate, so every call — including the default inherit-cwd case — was rejected as an escape. Traversal and symlink escapes are still blocked.
- Fixed the subagent tool staying broken for the rest of the session after a transient `ModelRuntime` creation failure; the rejected promise is no longer cached, so the next invocation retries.
- Fixed subagent progress updates firing after the tool result had settled (a throttled emitter leaked its timer), and skipped redundant progress serialization when consecutive events change nothing user-visible.

## [0.82.3] - 2026-07-26

### Added

- Exposed the `outputPad` setting to custom message renderers. See [Extensions](docs/extensions.md) ([#7045](https://github.com/earendil-works/pi/pull/7045) by [@xl0](https://github.com/xl0)).

### Changed

- Changed pi.dev model catalog refreshes to revalidate with `If-None-Match`, so unchanged provider catalogs answer with an empty `304` instead of a full download.
- Reworked the package documentation as distribution-owned `@astralyn/pi` user and API guidance, with dedicated bundled-feature pages, standalone examples, complete navigation, and automated checks for broken package links or monorepo-only paths. Repository architecture, upstream synchronization, development, and release procedures now live separately under `maintainers/` and are excluded from npm packages.

### Fixed

- Fixed unavailable scoped models being hidden from `/models`, allowing them to be removed without editing settings manually ([#6949](https://github.com/earendil-works/pi/issues/6949), [#7032](https://github.com/earendil-works/pi/pull/7032) by [@christianklotz](https://github.com/christianklotz)).
- Fixed startup context file discovery to skip directories that match context file names such as `AGENTS.md`, which produced `EISDIR` warnings ([#7106](https://github.com/earendil-works/pi/pull/7106) by [@mrexodia](https://github.com/mrexodia)).
- Fixed the llama.cpp extension to persist its model catalog, so llama.cpp models stay listed before the first successful refresh. See [llama.cpp](docs/llama-cpp.md) ([#7072](https://github.com/earendil-works/pi/pull/7072) by [@davidbrai](https://github.com/davidbrai)).

## [0.82.2] - 2026-07-26

### Fixed

- Fixed auto-compaction during long tool loops: Pi now checks the completed tool batch before the next provider request and continues the same run with rebuilt compacted context when successful. Cancellation, compaction failure, an unavailable cut point, or unsafe retained context now fails closed with an explicit error/aborted boundary before queued-message polling or another provider request.

### Changed

- Converted the source repository to the standalone `@astralyn/pi` package. AI, Agent core, and TUI now resolve from exact upstream npm dependencies, matching the runtime shipped to users without maintaining unrelated source workspaces.

## [0.82.1] - 2026-07-25

### Fixed

- Fixed bash execution to rewrite CMD-style `nul` redirects such as `2>nul` to `/dev/null`, preventing models that emit CMD syntax from creating a literal `nul` file — a reserved Windows name that Explorer cannot delete and that breaks `git add .` and `git clone`.
- Fixed CJK mojibake in bash output from Windows console programs: when output is not valid UTF-8, it is re-decoded with the system OEM code page (GBK, Big5, Shift_JIS, EUC-KR, and others), so cmd.exe builtins, Windows PowerShell — including `-NoProfile` — and classic tools such as `ipconfig` now display correctly.

## [0.82.0] - 2026-07-24

### New Features

- **Constrained tool sampling** — Tools can prefer or require strict JSON Schema sampling or use OpenAI Lark/regex grammars, with model capability metadata preventing unsupported requests.
- **OpenRouter and Kimi Code sign-in** — Use `/login` to authorize OpenRouter or a Kimi Code subscription without manually configuring API keys. See [OpenRouter](docs/providers.md#openrouter).
- **Session-aware, streaming bash integrations** — Bash tools receive current session/model metadata, while direct RPC bash commands stream correlated output. See [Bash Tool Session Environment](docs/environment-variables.md#shell-tool-session-environment) and [RPC bash events](docs/rpc.md#bash_execution_update).

### Added

- Added collapsed tool grouping for consecutive `read`/`find` tool calls.
- Added inherited `Tool.constrainedSampling` with strict JSON Schema (`prefer`/`require`) and OpenAI Lark/regex grammar variants across OpenAI, Anthropic, Amazon Bedrock, Google Gemini, and Mistral.
- Added inherited `supportsGrammarTools` and `supportsStrictTools` compatibility flags, expanded `supportsStrictMode` coverage, and generated model capability metadata to gate constrained sampling.
- Added inherited Kimi Code subscription OAuth login for the Kimi For Coding provider, including device authorization and automatic token refresh ([#6935](https://github.com/earendil-works/pi/pull/6935) by [@zaycruz](https://github.com/zaycruz)).
- Added inherited OpenRouter OAuth PKCE login through `/login`, minting a user-controlled API key. See [OpenRouter](docs/providers.md#openrouter) ([#6927](https://github.com/earendil-works/pi/pull/6927) by [@rsaryev](https://github.com/rsaryev)).
- Exposed `PI_SESSION_ID`, `PI_SESSION_FILE`, `PI_PROVIDER`, `PI_MODEL`, and `PI_REASONING_LEVEL` to commands run by built-in and factory-created bash tools. See [Bash Tool Session Environment](docs/environment-variables.md#shell-tool-session-environment).
- Added streaming `bash_execution_update` events for direct RPC bash commands, correlated with request IDs. See [RPC bash events](docs/rpc.md#bash_execution_update) ([#6971](https://github.com/earendil-works/pi/pull/6971) by [@ananthakumaran](https://github.com/ananthakumaran)).

### Changed

- Changed Fork versioning to follow upstream minor lines with Fork-owned patch releases and `pi-v<version>` Git tags.
- Subagent delegation now exposes the trusted session agent catalog to the model, provides clearer task briefings and empty-result guidance, and strengthens the built-in general and explorer worker prompts.
- Collapsed Subagent views now summarize activity by tool purpose and show live per-run tool and token progress for parallel work.
- Bash call previews now preserve the raw command instead of summarizing command names; running duration appears after two seconds and is omitted after completion.
- Changed inherited generated model catalogs to expose only provider-verified reasoning effort levels from models.dev ([#6928](https://github.com/earendil-works/pi/pull/6928) by [@davidbrai](https://github.com/davidbrai)).

### Fixed

- Fixed compaction and branch summaries for providers whose authentication resolves entirely to request headers ([#5871](https://github.com/earendil-works/pi/issues/5871)).
- Fixed inherited DNS lookup failures such as `getaddrinfo`, `ENOTFOUND`, and `EAI_AGAIN` to trigger automatic assistant retries ([#6946](https://github.com/earendil-works/pi/pull/6946) by [@christianklotz](https://github.com/christianklotz)).
- Fixed inherited OpenRouter Anthropic cache breakpoints to advance through tool results and enabled cache control for `~anthropic/*-latest` aliases ([#6941](https://github.com/earendil-works/pi/pull/6941) by [@mteam88](https://github.com/mteam88)).
- Fixed inherited OpenAI Codex WebSocket sessions to retry once without a missing previous-response continuation after `previous_response_not_found` errors ([#6955](https://github.com/earendil-works/pi/pull/6955) by [@davidbrai](https://github.com/davidbrai)).
- Fixed TUI debug and crash logs to respect custom agent directories instead of always writing under `~/.pi/agent` ([#6958](https://github.com/earendil-works/pi/pull/6958) by [@davidbrai](https://github.com/davidbrai)).
- Fixed slow Ctrl+G external-editor startup when the system temporary directory contains many entries ([#6903](https://github.com/earendil-works/pi/pull/6903) by [@christianklotz](https://github.com/christianklotz)).
- Fixed startup resource display to preserve relative paths for sibling npm extensions loaded by a package ([#6964](https://github.com/earendil-works/pi/pull/6964) by [@davidbrai](https://github.com/davidbrai)).
- Fixed compaction and branch-summary requests to use fresh routing session IDs with prompt caching disabled where supported ([#6618](https://github.com/earendil-works/pi/pull/6618) by [@tmustier](https://github.com/tmustier)).
- Fixed explicit self-updates when `PI_SKIP_VERSION_CHECK` is set ([#6977](https://github.com/earendil-works/pi/issues/6977)).
- Fixed scoped model IDs containing brackets to resolve as literal exact matches before glob matching ([#6210](https://github.com/earendil-works/pi/issues/6210)).
- Fixed inherited OpenAI and Anthropic provider retry waits to honor abort signals and configured delay limits ([#6980](https://github.com/earendil-works/pi/pull/6980) by [@petrroll](https://github.com/petrroll)).
- Fixed fresh installs from preferring bundled model catalogs over newer remote catalogs because package file mtimes were newer ([#7016](https://github.com/earendil-works/pi/pull/7016) by [@davidbrai](https://github.com/davidbrai)).
- Fixed inherited editor scroll indicators overflowing narrow terminals ([#7015](https://github.com/earendil-works/pi/pull/7015) by [@christianklotz](https://github.com/christianklotz)).
- Fixed llama.cpp models to use the loaded context window as their output token limit instead of capping it at 16K ([#7034](https://github.com/earendil-works/pi/pull/7034) by [@christianklotz](https://github.com/christianklotz)).
- Updated the packaged `protobufjs` dependency to 7.6.5 to address GHSA-j3f2-48v5-ccww ([#7005](https://github.com/earendil-works/pi/issues/7005)).
- Fixed `/copy` on Wayland to fall back to X11 or OSC 52 when `wl-copy` fails ([#7009](https://github.com/earendil-works/pi/pull/7009) by [@rkfshakti](https://github.com/rkfshakti)).
- Fixed `/model` to reload updated `models.json` configuration when opening the model picker ([#6999](https://github.com/earendil-works/pi/issues/6999)).

## [0.81.1-2] - 2026-07-23

### Changed

- Refined bash tool-call presentation: long safe multi-command chains collapse to a concise command summary, while expanded calls retain the complete command.
- Added Fork repository metadata to the published package for npm provenance validation.

## [0.81.1-1] - 2026-07-22

### Added

- Bundled the `deepwiki`, `question`, `todo`, `rewind`, `router`, and `statusline` extensions as hidden built-ins.
- Bundled the `ice-cream-dark` and `ice-cream-light` themes.

### Changed

- Unified native tool transcript presentation around `●` calls and `│` results, with bounded generic output in collapsed view.
- Published the coding-agent distribution as `@astralyn/pi` with numeric prerelease versions such as `0.81.1-1`.
- Switched version checks and self-update metadata to the npm registry for `@astralyn/pi`.
- Removed install/update telemetry requests to `pi.dev`; the legacy `enableInstallTelemetry` setting now controls only optional provider attribution headers.
- Moved built-in `router` and `rewind` data to `~/.pi/agent/router.json` and `~/.pi/agent/rewind/`; the archived `pi-config` paths are no longer used.
