# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Scope restriction (user instruction)

Do all work inside this `codementor` folder only. Do not read, write, or run anything outside it, and do not access anything else on the machine, without asking the user for permission first.

## What this is

CodeMentor is a VS Code extension (TypeScript, bundled with esbuild) that acts as a Java tutor. It compiles/runs the student's `.java` file with local `javac`/`java`, then explains the error through three progressive hint levels instead of giving the fix. It needs a JDK on `PATH`. Gemini is optional; without an API key it falls back to an offline rule-based provider.

## Commands

```bash
npm run compile        # check-types + eslint + esbuild (dev bundle -> dist/extension.js)
npm run check-types    # tsc --noEmit
npm run lint           # eslint src
npm run watch          # esbuild + tsc watchers
npm run package        # production bundle (used by vscode:prepublish)
npm run vscode:package # build the .vsix (vsce package --no-dependencies)
npm test               # pretest (tsc -> out/, esbuild, lint) then vscode-test
npx vscode-test --grep "<test name>"   # run a single test (mocha grep)
```

- Tests (`src/test/*.test.ts`) are compiled by `tsc` into `out/test/` and run by `@vscode/test-cli` inside a downloaded Electron VS Code instance (config: `.vscode-test.mjs`). They need network access on first run, and `.vscode-test/` is a cache of that instance.
- Fixture Java programs for the tests are in `src/test/fixtures/`.
- To try the extension live, press F5 in VS Code (the "Run Extension" launch config).
- `dist/`, `out/`, `.vscode-test/` and `*.vsix` are build output. Don't edit them.

## Architecture

The entry point is `src/extension.ts`. `activate()` creates a `DiagnosticService`, registers the sidebar webview (`TutorViewProvider`), builds a `SecretManager`, and calls `registerCommands`. It returns a `CodeMentorApi` object, which the integration tests use to reach internals.

The main flow is in `src/commands/explainError.ts`:
1. Save the document if dirty. Then cancel any in-flight run. A module-level `activeSequence` counter plus a `CancellationTokenSource` and `AbortController` discard stale results.
2. `java/javaRunner.ts` runs `javac -Xlint:all` into a temp dir with a timeout. If that succeeds and `main()` exists, it runs the program (10s timeout, 1MB output cap). `java/diagnosticParser.ts` turns compiler output and stack traces into `JavaDiagnostic[]` (`java/types.ts`). `java/diagnosticService.ts` publishes them as editor squiggles.
3. `context/contextBuilder.ts` takes ±15 lines around the error, capped at 6000 chars.
4. `ai/secretManager.ts` handles the privacy consent prompt and the API key, stored in VS Code `SecretStorage`. `createAiProvider` in `ai/index.ts` returns `GeminiAiProvider` when a key exists, otherwise `fallbackProvider`.
5. `ai/promptBuilder.ts` builds the prompt, which enforces the no-spoilers rules. `ai/responseParser.ts` validates the model's JSON against the types in `ai/schema.ts`.
6. `tutor/tutorSession.ts` is a module-level singleton holding the current file, diagnostic, response and hint level (1→3). `giveHint.ts` advances it and `tryAgain.ts` resets it.
7. `ui/tutorViewProvider.ts` renders the result in the sidebar webview. The webview client code is plain JS/CSS in `media/main.js` and `media/main.css`, not part of the esbuild bundle. It uses nonce-based CSP and sanitizes text.

Design rules that must hold:
- The AI layer sits behind the `AiProvider` interface (`ai/aiProvider.ts`), so providers can be swapped. If the Gemini call fails, fall back to `fallbackProvider` rather than failing the command.
- Never auto-fix the student's code. Hints must stay progressive: conceptual, then directional, then concrete guidance.
- `vscode` is an esbuild external. Everything else is bundled into a single `dist/extension.js`.

Background docs: `docs/ARCHITECTURE.md` (design and data flow), `docs/AUDIT.md`, `Implementation_plan.md`, `vsstart.md` (test and run walkthrough).
