# AI Unified Process Navigator

IntelliJ plugin to navigate between `@UseCase`-annotated test methods — Java, Kotlin, or any JVM
language the IDE reads through UAST — and their Markdown specs in
[AI Unified Process](https://unifiedprocess.ai) projects — with a live activity diagram of the
Use Case spec you are editing.

![AI Unified Process Diagram tool window rendering the activity diagram of a Use Case spec](docs/ai-unified-process-diagram-tool-window.png)

## Setup

The plugin requires the host project to define an annotation type named `UseCase`. It is looked up by short name, so
any package works — and either language will do, since the lookup goes through the IDE's short-name index. The canonical
shape is:

```java
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface UseCase {
    String id();

    String scenario() default "Main Success Scenario";

    String[] businessRules() default {};
}
```

or the same thing as a Kotlin `annotation class`:

```kotlin
@Target(AnnotationTarget.FUNCTION)
@Retention(AnnotationRetention.RUNTIME)
@MustBeDocumented
annotation class UseCase(
    val id: String,
    val scenario: String = "Main Success Scenario",
    val businessRules: Array<String> = [],
)
```

Architecture tests link to architecture decision records (ADRs) through an annotation named `ArchitectureDecision`,
which the aiup-core skill `/architecture-test` creates in this shape. It is also looked up by short name:

```java
@Target({ElementType.TYPE, ElementType.FIELD, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface ArchitectureDecision {
    String[] value();
}
```

When the plugin opens a project that contains Markdown Use Case specs but no `UseCase` annotation type, it shows a
one-time balloon notification with a **Create `UseCase.java`** action: pick a source root and the file is scaffolded for
you.

## Features

### Activity diagram tool window

The **AI Unified Process Diagram** tool window (right-hand side) shows a live PlantUML activity diagram of the Use Case
spec in the selected editor: the main flow forms the numbered spine, and every Alternative
Flow branches at the step its trigger references (e.g. `(Schritt 3)` / `(step 3)`) and rejoins the flow
after its own steps. The diagram updates as you type (debounced) and is rendered entirely in-process with
the MIT-licensed PlantUML build and the Smetana layout engine — no Graphviz installation, no external
rendering service, the spec content never leaves the IDE.

Both English and German spec styles are recognised: `## Main Success Scenario` / `## Hauptszenario` /
`## Hauptablauf` for the main flow, and `## Alternative Flows` / `## Alternativszenarien` /
`## Alternativabläufe` for the alternative flows. Flow headings may carry a label (`### A1: …`, branching
at the step the `**Trigger:**` references) or a step code in the German style (`### 3a. Keine Treffer
gefunden`, branching directly at step 3). Sub-bullets under a numbered step are treated as detail and
kept out of the step's diagram node.

### BPMN editor

`*.bpmn` files (BPMN 2.0 process models) open in the same bpmn-js modeler the AI Unified Process Studio uses:
palette and canvas next to the properties panel of the selected element. Elements the palette does not show — user,
service and script tasks, typed events, subprocesses and every other BPMN element — come from the searchable
"Create element" menu (the palette's "…" entry, key N) or, attached to the selected element, from "Append element"
in its context pad (key A). The diagram is the first editor tab,
the XML is still available in the **Text** tab; both edit the same document, so an edit in the diagram is an
ordinary, undoable change of the file, and an edit of the XML is picked up by the diagram. Opening a file
imports it unchanged — it is only rewritten once you edit the diagram. Read-only files open in the navigable
viewer without palette and properties panel. The editor runs in the IDE's embedded browser (JCEF) from files
bundled with the plugin — nothing is loaded from the network; without JCEF, `.bpmn` files open as XML only.

The editor toolbar zooms the diagram in and out and fits it into the editor, and it exports the shown diagram,
unsaved edits included, as **SVG** or as **PNG** (twice the size, on white), as in the studio.

An activity whose name starts with a Use Case ID — `UC-004 Find Owners by Last Name`, `UC-001: Kunde suchen`,
or the `SUC-`/`BUC-` variants — links to its spec: select it and click **Open use case** in its context pad (in
the read-only viewer, click the activity). If several specs match, a chooser opens.

In the Markdown preview, ` ```bpmn ` code fences holding BPMN 2.0 XML are shown as read-only diagrams instead of
code; a fence that cannot be displayed shows the cause. The Markdown source is not touched.

### Open questions editor

`open_questions.md`, the log of open questions about the specification that the aiup-core skill `open-questions` keeps,
opens in the open questions editor of the AI Unified Process Studio instead of as raw Markdown:

- a **table** of the questions (ID, Element, Question, Blocking, Status, Raised by, Assigned to), blocking and Open
  questions first; a click on a column header sorts by it, the third click returns to the default order
- **filters** for status (Open by default, several or all), blocking, use case (its steps, alternative flows, business
  rules and the requirements its `**Requirements:**` line links), assignee and a full-text search
- a **detail editor** for the selected question: question, element, status, blocking, assignee, description and
  assumption. **New Question** takes the next free `OQ-XXX` id and your Git `user.name` with today's date as
  *Raised by*
- **answering** (*Answer*, *Confirm Assumption*): the answer is kept as one paragraph, *Answered by* is set to you
  and today, the status becomes *Answered* — never *Resolved*, which is set once the answer is in the specification
- the status changes the skill allows (Open → Withdrawn, Answered → Resolved / Withdrawn / Open, Withdrawn → Open),
  with the fields each status asks for; reopening asks before it drops the answer and the reason
- the **element** field offers every use case, step, alternative flow, business rule, requirement, glossary term
  and entity found in the Markdown files next to `open_questions.md` (normally `docs/`), warns about one the
  specification does not hold, and **Open** jumps to it
- the **layout switch** in the toolbar puts the detail editor next to the table or below it; the choice applies to
  every open questions editor and is remembered
- invalid input is marked in the field and in the table; an error that was already in the file only shows as a
  warning until you change that input

The Markdown stays available in the text editor; both edit the same document, and every question you leave
untouched is written back character for character, so a commit only shows the questions you changed. A file the
editor cannot read completely (a `## ` heading without an `OQ-` id, a duplicate id, an unknown status) is not
edited: the editor lists the sections and offers the text editor.

**Tools | Open Questions** opens the file, and offers to create `docs/open_questions.md` from the skill's
template when there is none.

### Gutter icons

In test code (Java, Kotlin, or any other language with a UAST implementation):

* `@UseCase(id = "UC-XXX")` jumps to the matching spec file, landing on the scenario heading and any business
  rule headings referenced via `businessRules = {...}` (`[...]` in Kotlin).

In code comments of any language (the markers the implementation carries instead of `@UseCase`):

* `// UC-XXX BR-YYY: …`, `-- UC-XXX BR-YYY: …` or a Javadoc line `UC-XXX BR-YYY: …` jumps to that business rule in
  the spec, `UC-XXX A1` or `UC-XXX 3a` to that alternative flow, and a plain `UC-XXX` to the spec file. A rule or flow
  the spec does not declare falls back to the spec file. `UC-007 / UC-008 BR-001` names BR-001 of both Use Cases; a
  comment with several references offers a chooser. `.sql` files need an IDE that parses SQL (the Database Tools and
  SQL plugin); as plain text they have no comments to anchor on.

In Markdown specs:

* `**Use Case ID:** UC-XXX` jumps to all test methods annotated with that ID.
* `# Title` (H1) jumps to the test class(es) containing those methods.
* `## Main Success Scenario` / `## Hauptszenario` / `## Hauptablauf` jumps to test methods with no `scenario`
  attribute (or one of those labels as the `scenario` value).
* `### A1: ...` or `### 3a. ...` (alternative-flow headings coded as `<Letter><Digits>` or `<Step><letter>`) jumps to
  test methods whose `scenario` starts with that code.
* `### BR-XXX` business rule headings — or `- **BR-XXX:** …` bullet items — jump to test methods
  that reference that rule via `businessRules = {"BR-XXX"}`, scoped to the Use Case declared by the spec file
  (rule ids are unique only within a UC).

A second icon on the same lines jumps to the implementation, the code comments that carry a matching marker (test
sources excluded, they link through `@UseCase`):

* `### BR-XXX` / `- **BR-XXX:** …` jumps to the `UC-XXX BR-XXX` markers of that Use Case, `### A1: ...` / `### 3a. ...`
  to the `UC-XXX A1` / `UC-XXX 3a` markers.
* `**Use Case ID:** UC-XXX` — or the H1 title `# UC-XXX: …` when the spec has no such line — jumps to every marker
  of the Use Case.

Between architecture tests and ADRs:

* `@ArchitectureDecision("ADR-XXX")` jumps to that ADR. The annotation may sit on a field, as ArchUnit rules usually
  are, on a method or on a class, and may name several ADRs (`{"ADR-003", "ADR-007"}`), which offers a chooser.
* The H1 title of an ADR jumps to the architecture tests that carry its ID.

### Find Usages (Alt+F7)

Find Usages is wired in both directions, mirroring the gutter icons:

* On a `@UseCase` annotation or its `id` literal — finds spec leaves (scenario heading + BR headings).
* On a string inside `businessRules = {...}` — finds the matching `### BR-XXX` heading in the spec.
* On `**Use Case ID:** UC-XXX`, the H1 title, `## Main Success Scenario`, `### A1: ...`, and `### BR-XXX` lines —
  finds the corresponding test methods or test classes, and the Use Case markers in code comments.
* On a marker in a code comment (`// UC-XXX BR-YYY: …`) — finds the spec line, the tests, and the other markers.
* On an ID inside `@ArchitectureDecision(...)` or on the H1 title of an ADR — finds the ADR and all its architecture
  tests.

### Inspection

* **Use Case ID has no matching spec** — flags `@UseCase(id = "UC-XXX")` whose ID has no spec file in the project.

## Conventions used

The plugin works with the Markdown conventions from the AI Unified Process PetClinic example:

```markdown
# View Veterinarians

**Use Case ID:** UC-002

## Main Success Scenario

### A1: No Veterinarians Found

### BR-001: Lazy Loading
```

and with the German AI Unified Process spec style, which declares the ID in the title and codes alternative flows by step:

```markdown
# UC-001: Kunde suchen

## Hauptablauf

## Alternativabläufe

### 3a. Keine Treffer gefunden

## Geschäftsregeln

- **BR-001:** Inaktive Kunden werden standardmässig nicht angezeigt.
```

Use Case IDs may be plain `UC-XXX` or the `SUC-XXX` / `BUC-XXX` variants (System / Business Use Case). Spec files are
matched three ways:

* **By file name** — the ID at the start of the name (`UC-002-view-veterinarians.md`,
  `UC-032_Kundeninformationen_bearbeiten.md`, `SUC-001-*.md`, `BUC-001-*.md`) or after an arbitrary project prefix
  (`petclinic-UC-002-*.md`, `*-SUC-*.md`, `*-BUC-*.md`).
* **By body line** — a `**Use Case ID:** UC-XXX` declaration anywhere in the file.
* **By title** — an H1 starting with the ID, e.g. `# UC-001: Kunde suchen` (used when no body line exists).

An ADR is a Markdown file with its ID at the start of the file name (`ADR-003-views-call-services.md`) or, when the name
has none, of the H1 title (`# ADR-003: Views call services`).

See [Setup](#setup) above for the matching annotation shapes.

## Build

```bash
./gradlew build
```

The plugin zip will be in `build/distributions/`. The build downloads Node.js (via the
`com.github.node-gradle.node` plugin) to bundle the BPMN editor in `bpmn-editor/` with esbuild; no local Node
installation is needed.

## Try it locally

```bash
./gradlew runIde
```

This launches a sandbox IntelliJ with the plugin installed. Open your `aiup-petclinic` project in it.

## Install in your IDE

* `./gradlew buildPlugin`
* In IntelliJ: `Settings` -> `Plugins` -> gear icon -> `Install Plugin from Disk...`
* Pick the zip file from `build/distributions/`.

## Compatibility

Targets IntelliJ IDEA 2026.1 and later (build 261+, no upper bound). Adjust `sinceBuild` / `untilBuild` and the
platform dependency in `build.gradle.kts` if you need a different range. Requires the bundled Markdown plugin.

## Notes

* The spec lookup scans Markdown files in the project. For very large projects you may want to add an index later. For
  typical AI Unified Process repos the scan is fast enough because the spec folder is small.
* If you rename the annotation, the lookup still works as long as it is called `UseCase` and is an annotation type.
