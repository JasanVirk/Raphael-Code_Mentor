# Change Log

All notable changes to the "codementor" extension will be documented in this file.

## [Unreleased]

### Added
- Tutor style selector (Hint / Explain / Guided), **Explain More** and **Show Solution** (confirmation required; never edits code).
- Settings: `codementor.enableAI`, `codementor.model`, `codementor.excludePatterns`.
- Compiler warnings from successful builds are shown in the editor.

### Fixed
- Default Gemini model is now `gemini-2.5-flash` (the old default was retired); API key is sent in a header.
- First compiler *error* (not warning) is used for tutoring; unparsed `javac` failures are no longer reported as success.
- Output over 1MB is reported as an output limit, not a timeout; program stdin is closed so `Scanner` programs end.
- More reliable `main` class detection in multi-class files.
- AI consent is only requested when an API key exists.
- Hint level advances only after a hint is produced; the previous hint is passed to the AI.
- Examples that copy the student's code are dropped outside solution mode.
- Sidebar buttons were blocked by the Content Security Policy and now work.

## [0.0.1] - 2026-11-11

### Initial Release of CodeMentor

An AI-powered Java coding tutor implemented as a VS Code extension that explains compilation and runtime errors progressively rather than giving away direct code fixes.

#### Features
- **Progressive Hinting System**: 3-tier hint levels (Conceptual Nudge → Directional Pointer → Concrete Socratic Guidance).
- **Compiler Diagnostic Engine**: Accurate `javac` diagnostic parsing with caret column positioning, Windows path support, and editor red squiggle integration via `DiagnosticCollection`.
- **Runtime Execution & Guardrails**: Safe sandbox execution of Java programs with a 10-second infinite loop timeout guard and 1MB stdout/stderr buffer cap.
- **AI Tutor Engine**:
  - Integration with Google Gemini (`gemini-2.5-flash`) via structured JSON schema enforcement.
  - Offline heuristic `FallbackProvider` for key compiler errors and standard runtime exceptions (`NullPointerException`, `ArithmeticException`, `ArrayIndexOutOfBoundsException`, `ClassCastException`, etc.).
  - Prompt injection protection with fenced delimiter isolation.
- **Interactive Sidebar Webview**:
  - Dedicated Activity Bar view with CSP nonces and strict XSS protection.
  - Clickable line chips that navigate directly to the error location in the active editor.
  - Collapsible runtime stack trace viewer.
  - "Get Another Hint" and "Try Again" re-analysis flow.
- **Secure Key Storage & Privacy**:
  - Encrypted Gemini API key storage using VS Code `SecretStorage`.
  - Non-modal privacy consent before external AI requests.
- **Automated Test Suite**: 46 unit, compiler, runtime, AI tutor, and end-to-end integration tests.
