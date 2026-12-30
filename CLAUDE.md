# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

IntelliJ IDEA plugin (Kotlin, JVM 21) that adds gutter-icon navigation between `@UseCase`-annotated test methods
and their Markdown specs in AI Unified Process projects. Built with the JetBrains
`org.jetbrains.intellij.platform` Gradle plugin.

## Common commands

```bash
./gradlew build              # Compile + verify + assemble plugin zip (build/distributions/)
./gradlew runIde             # Launch a sandbox IDE with the plugin loaded
./gradlew buildPlugin        # Just the plugin zip (for "Install from disk")
./gradlew verifyPlugin       # Run JetBrains pluginVerifier against target IDE
./gradlew test               # Run unit tests (Platform test framework is wired in)
```

Target IDE platform is IntelliJ IDEA Community 2026.1 (`sinceBuild=261`, no `untilBuild` upper bound — the plugin
stays installable on newer IDE releases). Raising the minimum supported version requires updating both the dependency
in `build.gradle.kts` and `intellijPlatform.pluginConfiguration.ideaVersion`.

## Architecture

The plugin's Kotlin sources live in `src/main/kotlin/ai/unifiedprocess/tools/ij/`, registered as IntelliJ extensions in
`src/main/resources/META-INF/plugin.xml`.

- **`UseCaseIndex`** (object): all PSI/VFS lookups live here. Two design choices that propagate through the rest of the
  code:
    1. The `@UseCase` annotation is resolved by **short name** via `PsiShortNamesCache` (filtered to annotation types),
       not by FQN — so the plugin works in any project that defines an annotation called `UseCase`, regardless of
       package.
    2. Spec files are matched three ways: filename (`UC-002-*.md` or `UC-032_*.md`, `SUC-*/BUC-*` variants, each
       optionally behind a project prefix like `petclinic-UC-002-*.md`), content match against the regex
       `**Use Case ID:** UC-XXX`, **or** — as a fallback — the H1 title (`# UC-001: Kunde suchen`, the German spec
       style). Content match reads the file via `contentsToByteArray()` on every call — fine for typical AI Unified Process repos
       but a known scaling concern (see README "Notes").

- **`UseCaseToSpecLineMarkerProvider`** (UAST line marker): registered for the `UAST` meta-language, so one provider
  serves Java, Kotlin and every other language with a UAST implementation. It triggers only on the leaf whose text is
  the annotation's short name (e.g. the `UseCase` token in `@UseCase(...)`), per IntelliJ's contract that markers must
  anchor to leaves — and that leaf must have a reference parent, which is what tells the name token apart from a Kotlin
  string value reading `"UseCase"`; it must also lie in the annotation's name anchor, so `scenario = UseCase.MAIN` is
  not marked. Attributes are read as `UAnnotation` values via `UseCaseIndex`, never as
  `PsiLiteralExpression`: the Java model does not cover other languages.

- **`CommentToSpecLineMarkerProvider`** (line marker for every language, registered with `language=""`): links the
  markers the implementation carries instead of `@UseCase` (`// UC-XXX BR-YYY: …`, `-- UC-XXX BR-YYY: …`, Javadoc
  lines) to the spec. Anchors on the leaf inside a `PsiComment`, since doc and XML comments are composites. One marker
  per leaf, targeting every reference in its text; `UseCaseIndex.findSpecTargets` falls back to the spec file.

- **`SpecToUseCaseLineMarkerProvider`** (Markdown line marker): Markdown PSI is unstable across IDE versions, so this
  provider does **plain-text regex matching on leaf elements** rather than navigating the AST. Recognised sites:
  `**Use Case ID:** UC-XXX` lines, the H1 title, main-flow headings, alt-flow headings (`### A1: …` / `### 3a. …`),
  and business-rule sites (`### BR-XXX` headings or `- **BR-XXX:** …` bullets). The `isFirstMatchingLeafOnLine` helper
  walks `PsiTreeUtil.prevLeaf` back to the document line start to suppress duplicate markers when a regex match spans
  multiple PSI leaves on the same line — keep this guard if you add more Markdown patterns.

- **`SpecToImplementationLineMarkerProvider`** (Markdown line marker): the reverse of the comment markers. A second
  icon on the ID line (or an ID-bearing H1 when there is none), rule and alt-flow sites, built in
  `collectSlowLineMarkers` because it searches. `UseCaseIndex.findImplementationMarkers` finds the comments through the
  word index (`UsageSearchContext.IN_COMMENTS`), excludes test sources, and also feeds `UseCaseUsageSearcher`;
  `UseCaseDeclarationProvider` declares the symbols on the comment references so Find Usages starts there too.

- **ADR navigation** (`ArchitectureDecisionIndex`, `DecisionLineMarkerProviders.kt`, `DecisionFindUsages.kt`): links
  `@ArchitectureDecision("ADR-XXX")` on architecture tests with the H1 title of the ADR, by gutter icon and Find Usages.
  The annotation usually sits on a field, so the tests are found through the word index and `UseCaseIndex.annotationAtName`
  instead of a method search. A Markdown file also has an HTML tree whose line markers are merged in; `decisionIdOf`
  answers for the Markdown tree only, otherwise the title gets two markers.

- **BPMN editor** (`BpmnFileEditor.kt`): `BpmnEditorProvider` opens `*.bpmn` files (mapped to the XML file type
  in `plugin.xml`) in a JCEF browser, placed before the text editor; `BpmnEditorSelector` selects that
  Diagram tab whenever a `.bpmn` file is opened (the IDE would otherwise restore the tab used last). The page is the bpmn-js modeler + properties
  panel from the AI Unified Process Studio (`../studio/src/main/frontend/bpmn-editor.ts`), kept in `bpmn-editor/`
  and bundled by esbuild (`bpmn-editor/build.mjs`, Gradle task `buildBpmnEditor`) into one self-contained
  `/bpmn-editor/editor.html` resource. The IDE replaces the `/*AIUP_BRIDGE*/` placeholder with a `JBCefJSQuery`
  function (`window.aiupBpmnSend`); the page sends `ready` / `changed:<xml>`, the IDE calls
  `window.aiupBpmn.setXml/init`. Diagram edits replace the document text in a write command; document edits are
  pushed back debounced. The editor toolbar's SVG/PNG export asks the page (`exportSvg`/`exportPng`), which answers
  `svg:<svg>` / `png:<base64>` / `export-failed:<message>`. Its Zoom In/Out/Fit actions call `window.aiupBpmn.zoom('in'|'out'|'fit')`, since the
  Ctrl/Cmd+wheel and pinch zoom of bpmn-js do not reliably reach the JCEF page. The Properties Panel toggle calls
  `window.aiupBpmn.showProperties(visible)` (also passed as the third `init` argument) and is remembered app-wide in
  `PropertiesComponent`. An activity whose name starts with a Use Case ID
  (`UC-004 Find Owners`, pattern `ACTIVITY_USE_CASE_REF`, handed to the page in `init`) gets an "Open use case"
  context pad entry (a click in the read-only viewer); the page sends `open-use-case:<id>` and the IDE opens the spec. Keep the bpmn-js versions in `bpmn-editor/package.json`
  in line with the studio.

- **Open questions editor** (`OpenQuestionsFileEditor.kt`): `OpenQuestionsEditorProvider` opens files named
  `open_questions.md` in a JCEF browser, placed before the Markdown editor; `OpenQuestionsEditorSelector` selects it
  on opening, `OpenQuestionsAction` (Tools menu) finds or creates `docs/open_questions.md`. The page is the open
  questions editor of the studio (UC-059 / UC-060), shared with the VS Code extension: `bpmn-editor/src/open-questions/`
  holds `openQuestionsModel.ts` (a copy of the VS Code `src/core/openQuestions.ts`, tested there with vitest),
  `openQuestionsView.ts` and `editor.css` (copies of the VS Code `webview/` files) and the entry `main.ts`; keep
  the copies identical. `build.mjs` bundles them into `/bpmn-editor/open-questions.html`. Messages are JSON: the IDE
  calls `window.aiupOpenQuestions.receive({type: 'init' | 'setText' | 'setFiles', …})`, the page answers through
  `window.aiupOpenQuestionsSend` with `ready`, `changed {text}`, `open {path, line}` (path is a VFS URL) and
  `openAsText` and `layout {layout}` (`horizontal` | `vertical`: the toolbar switch; remembered app-wide in
  `PropertiesComponent` and pushed to every open editor as `setLayout`). `init` carries the layout, the document, read-only, Git's `user.name`, every Markdown file below the folder of
  the open questions file (refreshed on VFS changes as `setFiles`) and the IDE theme as `--oq-*` CSS variables.
  Page edits replace the document text in a write command; document edits are pushed back debounced.

- **BPMN Markdown fences** (`BpmnMarkdownPreview.kt`, `bpmn-editor/src/preview.ts`): a
  `MarkdownBrowserPreviewExtension` loads `/bpmn-editor/preview.js` into every Markdown preview. The script hides
  each `pre > code.language-bpmn` and inserts a rendering after it, re-inserting it after every incremental-DOM patch
  from a source-keyed cache. It deliberately does **not** use `CodeFenceGeneratingProvider` — that interface is
  `@ApiStatus.Internal` and fails the plugin verifier.

## Convention contract with consumer projects

The plugin assumes the host project follows this shape (from the `aiup-petclinic` example):

- Annotation type named `UseCase` — Java or Kotlin — with attributes `id: String`, `scenario: String`,
  `businessRules: String[]`. Tests carrying it may be written in any language the IDE exposes through UAST.
- Use Case IDs are `UC-XXX` or the `SUC-XXX` / `BUC-XXX` variants (System / Business Use Case).
- Markdown specs anywhere in the project content scope, identified by filename (`UC-XXX-*.md` or `UC-XXX_*.md`,
  `SUC-*`/`BUC-*` variants, optionally behind a project prefix such as `petclinic-UC-XXX-*.md`), a body line
  `**Use Case ID:** UC-XXX`, or an H1 title starting with the ID (`# UC-001: Kunde suchen`).
- Implementation code names what it realizes in comments: `// UC-XXX BR-YYY: …`, `-- UC-XXX BR-YYY: …`, `UC-XXX A1`,
  or a plain `UC-XXX`; a `/` list shares the qualifier (`UC-007 / UC-008 BR-001`).
- Business rules declared as Markdown headings of the form `### BR-XXX`, or as bold bullet items
  `- **BR-XXX:** …`.
- The main flow heading may be `Main Success Scenario` (English), `Hauptszenario` or `Hauptablauf` (German); the
  `scenario` attribute on `@UseCase` accepts all three labels (case-insensitive) as the main flow.
- Alternative flows are coded `A1`/`A2` (`### A1: …`, branching at the step the `**Trigger:**` references) or in the
  German step-coded style `3a`/`5a` (`### 3a. Keine Treffer gefunden`, branching directly at that step); the
  `scenario` attribute accepts either code as prefix (e.g. `scenario = "3a: Keine Treffer gefunden"`).

- Annotation type named `ArchitectureDecision` with `value: String[]` on a field, method or class (written by the
  aiup-core skill `architecture-test`). ADRs are Markdown files with `ADR-XXX` at the start of the file name or of the H1
  title.

The ADR patterns live in `ArchitectureDecisionIndex`. The ID/filename/heading patterns of the specs live centrally in `UseCaseIndex` (`USE_CASE_ID_LINE`, `USE_CASE_TITLE`, `ACTIVITY_USE_CASE_REF`,
`SPEC_FILE_NAME`, `MAIN_SCENARIO_HEADING`, `ALT_FLOW_HEADING`, `BUSINESS_RULE_SITE`, `SCENARIO_CODE`,
`USE_CASE_REFERENCE`);
`SpecToUseCaseLineMarkerProvider`, `UseCaseDeclarationProvider`, and `UseCaseUsageSearcher` reference those shared
values rather than defining their own copies — keep it that way when changing the patterns.

## Known inconsistency

`plugin.xml` registers extensions under `ai.unifiedprocess.tools.ij.*`, but the actual Kotlin classes live in package
`ai.unifiedprocess.tools.ij`. The plugin will fail to load until these are reconciled — pick one package and update both
sides.
