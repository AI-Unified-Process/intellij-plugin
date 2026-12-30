plugins {
    id("java")
    id("org.jetbrains.kotlin.jvm") version "2.3.21"
    id("org.jetbrains.intellij.platform") version "2.15.0"
    id("com.github.node-gradle.node") version "7.1.0"
}

group = "ai.unifiedprocess.tools"
version = "0.16.0"

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    intellijPlatform {
        intellijIdea("2026.1")

        // Bundled plugins we need
        bundledPlugin("com.intellij.java")
        bundledPlugin("org.intellij.plugins.markdown")
        // Not used by the plugin's own code, which reads annotations through UAST: this is what
        // gives the tests a Kotlin language to parse, and the sandbox IDE one to try it in.
        bundledPlugin("org.jetbrains.kotlin")

        pluginVerifier()
        zipSigner()
        testFramework(org.jetbrains.intellij.platform.gradle.TestFrameworkType.Platform)
    }

    // MIT-licensed PlantUML build with the embedded Smetana layout engine: the activity
    // diagram tool window renders in-process, no Graphviz and no external service needed.
    implementation("net.sourceforge.plantuml:plantuml-mit:1.2025.4")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.opentest4j:opentest4j:1.3.0")
}

tasks.test {
    useJUnit()
}

intellijPlatform {
    pluginConfiguration {
        ideaVersion {
            sinceBuild = "261"
            // No upper bound: keeps the plugin installable on 262+ without a re-release per IDE version.
            untilBuild = provider { null }
        }
        changeNotes = """
            <h3>Unreleased</h3>
            <ul>
                <li>Architecture tests link to the architecture decision records they check: a gutter icon on
                    <code>@ArchitectureDecision("ADR-003")</code>, on a field, method or class, opens the record, and
                    the icon on the title of the record lists its architecture tests. Find Usages works in both
                    directions, in Java and Kotlin.</li>
            </ul>
            <h3>0.16.0</h3>
            <ul>
                <li><code>@UseCase</code> works in Kotlin tests as it does in Java: gutter icons in both directions,
                    Find Usages and the check for a missing spec file. The annotation itself may be declared in Java
                    or Kotlin.</li>
            </ul>
            <h3>0.15.4</h3>
            <ul>
                <li>Activity diagram: a step that ends the use case ("Use case ends.", "Der Use Case endet.") is no
                    longer drawn as an activity; its branch leads to the end of the diagram instead of rejoining
                    the main flow.</li>
            </ul>
            <h3>0.15.3</h3>
            <ul>
                <li>Open questions editor: the table columns keep their widths, so a long element no longer
                    squeezes the other columns; long values end in an ellipsis with the whole text as tooltip.
                    Drag a column header's edge to resize it, double-click it for the default widths.</li>
            </ul>
            <h3>0.15.2</h3>
            <ul>
                <li>Open questions editor: Question, Description and Assumed are text areas that grow with their
                    text, so the whole text is visible.</li>
            </ul>
            <h3>0.15.1</h3>
            <ul>
                <li>Specs that declare their ID with the German label <code>**Use-Case-ID:** UC-XXX</code> are
                    recognised: navigation and Find Usages between code markers, tests and the rules, flows and
                    scenarios of such a spec work again.</li>
            </ul>
            <h3>0.15.0</h3>
            <ul>
                <li>Open questions editor: <code>open_questions.md</code> opens in the editor of the AI Unified
                    Process Studio instead of as raw Markdown. A table of the questions with filters for status,
                    blocking, use case, assignee and full text sits next to (or, with the layout switch, below) a
                    detail editor that records, answers, withdraws, reopens and resolves a question and offers every
                    element of the specification. Questions you leave untouched keep their exact text; the
                    Markdown stays available in its own tab. <b>Tools | Open Questions</b> opens the file or creates
                    it from the template.</li>
            </ul>
            <h3>0.14.0</h3>
            <ul>
                <li>The BPMN editor creates and appends any BPMN element: the palette's "…" entry (N) and the
                    context pad's "Append element" (A) open a searchable menu with every element, such as user,
                    service and script tasks, typed events and subprocesses — as in the AI Unified Process Studio.</li>
            </ul>
            <h3>0.13.1</h3>
            <ul>
                <li>Business rules are <code>BR-NNN</code> in every specification language; the German
                    <code>GR-NNN</code> prefix is no longer recognised.</li>
            </ul>
            <h3>0.13.0</h3>
            <ul>
                <li>Use Case markers in code comments (<code>// UC-002 BR-001: …</code>) link to the spec with a
                    gutter icon, in every language. Spec lines get a second icon back to the markers, and Find
                    Usages covers them in both directions.</li>
            </ul>
            <h3>0.12.0</h3>
            <ul>
                <li>BPMN editor: collapse the properties panel from the editor toolbar to give the diagram more
                    space.</li>
            </ul>
            <h3>0.11.0</h3>
            <ul>
                <li>BPMN editor: Zoom In, Zoom Out and Fit Diagram in the editor toolbar.</li>
            </ul>
            <h3>0.10.0</h3>
            <ul>
                <li>BPMN editor: an activity named after a use case (<code>UC-004 Find Owners</code>) opens its
                    specification from the new "Open use case" entry of its context pad, or by a click in the
                    read-only viewer.</li>
            </ul>
            <h3>0.9.1</h3>
            <ul>
                <li>BPMN files open on the Diagram tab instead of the tab used last.</li>
                <li>Fixed "Failed to execute 'scale' on 'SVGMatrix'" when a BPMN file was opened with the
                    Text tab selected: the diagram is now fitted once its tab is shown.</li>
            </ul>
            <h3>0.9.0</h3>
            <ul>
                <li>BPMN editor: <code>*.bpmn</code> process models open in the bpmn-js modeler of the
                    AI Unified Process Studio — palette, canvas, and properties panel — with the XML still
                    available in the Text tab. Both tabs edit the same document, so diagram edits are
                    regular, undoable file changes; read-only files open in a view-only diagram. The editor
                    runs in the IDE's embedded browser (JCEF) from files bundled with the plugin — nothing is
                    loaded from the network.</li>
                <li>Export the diagram, unsaved edits included, as SVG or PNG from the editor toolbar.</li>
                <li><code>```bpmn</code> fences in Markdown are shown as read-only BPMN diagrams in the
                    Markdown preview.</li>
            </ul>
            <h3>0.8.1</h3>
            <ul>
                <li>Use the full "AI Unified Process" name everywhere instead of the standalone "AIUP"
                    trademark: the tool window is now called "AI Unified Process Diagram", and the
                    notification group and inspection group appear as "AI Unified Process" in Settings.
                    The tool window keeps its behaviour; its saved position resets once because of the
                    rename.</li>
            </ul>
            <h3>0.8.0</h3>
            <ul>
                <li>Support the German AI Unified Process spec style end to end: the Use Case ID may be declared in the
                    H1 title (<code># UC-001: Kunde suchen</code>) instead of a <code>**Use Case ID:**</code>
                    line, spec file names may use underscores (<code>UC-032_Kundeninformationen_bearbeiten.md</code>),
                    and <code>## Hauptablauf</code> / <code>## Alternativabläufe</code> are recognised alongside
                    the English headings.</li>
                <li>AI Unified Process Diagram: step-coded alternative-flow headings like
                    <code>### 3a. Keine Treffer gefunden</code> branch directly at their step (no
                    <code>**Trigger:**</code> field needed); sub-bullets under a numbered step are treated as
                    detail and kept out of the step's diagram node.</li>
                <li>Business rules written as bold bullet items (<code>- **GR-008:** …</code>) get gutter
                    navigation and Find Usages, in addition to <code>### BR-XXX</code> headings; the
                    <code>scenario</code> attribute accepts <code>Hauptablauf</code> and step codes such as
                    <code>3a: Keine Treffer gefunden</code>.</li>
            </ul>
            <h3>0.7.0</h3>
            <ul>
                <li>Recognise more spec file name patterns: <code>SUC-*.md</code> and <code>BUC-*.md</code>
                    (System / Business Use Case), and all three ID forms behind an arbitrary project prefix
                    (<code>*-UC-*.md</code>, <code>*-SUC-*.md</code>, <code>*-BUC-*.md</code>). SUC-/BUC- IDs are
                    also accepted in the <code>**Use Case ID:**</code> body line, gutter navigation, Find Usages,
                    the spec inspection, and the AI Unified Process Diagram tool window.</li>
            </ul>
            <h3>0.6.2</h3>
            <ul>
                <li>Restructured the Marketplace description: the "AI Unified Process Diagram" tool window is now presented
                    as its own section instead of a bullet in the navigation list.</li>
            </ul>
            <h3>0.6.1</h3>
            <ul>
                <li>Compile with <code>jvm-default = no-compatibility</code> so Kotlin no longer generates
                    delegating bridge methods for inherited platform default methods; this removes all 4
                    deprecated-API usages and 20 experimental-API usages reported by the JetBrains plugin
                    verifier for 0.6.0.</li>
            </ul>
            <h3>0.6.0</h3>
            <ul>
                <li>New "AI Unified Process Diagram" tool window: shows a live PlantUML activity diagram of the Use Case spec
                    in the selected editor, generated from the Main Success Scenario and the Alternative Flows
                    and rendered in-process (MIT-licensed PlantUML with the Smetana engine — no Graphviz, no
                    external service).</li>
            </ul>
            <h3>0.5.1</h3>
            <ul>
                <li>Removed the <code>until-build</code> upper bound so the plugin remains compatible with IntelliJ IDEA 2026.2 (262) and later releases without requiring a re-release per IDE version.</li>
            </ul>
            <h3>0.5.0</h3>
            <ul>
                <li>Support extended Use Case ID formats: letter-suffixed IDs (e.g. <code>UC-015a</code>) and multi-segment IDs (e.g. <code>UC-LOGIN-001</code>) in gutter navigation, spec-file matching, and Find Usages.</li>
            </ul>
            <h3>0.4.3</h3>
            <ul>
                <li>Recognise <code>Hauptszenario</code> as the German equivalent of <code>Main Success Scenario</code>: gutter navigation, Find Usages, and the <code>scenario</code> attribute on <code>@UseCase</code> now accept either label.</li>
            </ul>
            <h3>0.4.2</h3>
            <ul>
                <li>Fixed two override-only API violations flagged by the JetBrains plugin verifier: <code>UseCaseUsageSearcher</code> now explicitly overrides <code>collectSearchRequest</code> and <code>collectImmediateResults</code>, preventing Kotlin from generating bridge methods that invoke the <code>@ApiStatus.OverrideOnly</code> defaults on <code>Searcher</code>.</li>
            </ul>
            <h3>0.4.1</h3>
            <ul>
                <li>Replaced the deprecated <code>ReadAction.compute</code> calls with <code>ReadAction.computeBlocking</code> for compatibility with the 2026.1 platform API.</li>
            </ul>
            <h3>0.4.0</h3>
            <ul>
                <li>"Create UseCase.java" action now prompts for a Java package (defaulting to a <code>src/test/java</code> source root) instead of a directory, and writes a matching <code>package</code> declaration into the generated file.</li>
            </ul>
            <h3>0.3.0</h3>
            <ul>
                <li>Detect projects that have Use Case specs but no <code>UseCase</code> annotation type and offer a one-time balloon with a "Create UseCase.java" action that scaffolds the annotation into a chosen source root.</li>
            </ul>
            <h3>0.2.0</h3>
            <ul>
                <li>Improved Find usage.</li>
            </ul>
            <h3>0.1.0</h3>
            <ul>
                <li>Initial release: gutter-icon navigation between <code>@UseCase</code>-annotated test methods and their Markdown specs.</li>
                <li>Find Usages support for <code>UC-XXX</code> identifiers via <code>UseCaseDeclarationProvider</code> and <code>UseCaseUsageSearcher</code>.</li>
                <li>Inspection: warns when a <code>@UseCase(id = "UC-XXX")</code> has no matching spec file.</li>
            </ul>
        """.trimIndent()
    }

    signing {
        certificateChain = providers.environmentVariable("CERTIFICATE_CHAIN")
        privateKey = providers.environmentVariable("PRIVATE_KEY")
        password = providers.environmentVariable("PRIVATE_KEY_PASSWORD")
    }

    pluginVerification {
        ides {
            recommended()
        }
    }

    publishing {
        token = providers.environmentVariable("PUBLISH_TOKEN")
        // channels = listOf("stable")  // uncomment + change to "eap"/"beta" for pre-releases
    }
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        // Inherit Java/Kotlin default methods instead of generating delegating bridge
        // methods in implementing classes — the bridges show up in the JetBrains plugin
        // verifier as deprecated/experimental API usages (e.g. the ToolWindowFactory
        // defaults) even though the source never references them.
        jvmDefault = org.jetbrains.kotlin.gradle.dsl.JvmDefaultMode.NO_COMPATIBILITY
    }
}

// The BPMN editor is the bpmn-js modeler of the AI Unified Process Studio, bundled by esbuild
// into one self-contained HTML page that the plugin loads into the IDE's embedded browser.
node {
    download = true
    version = "24.21.0"
    nodeProjectDir = file("bpmn-editor")
    npmInstallCommand = "ci"
}

val bpmnEditorOutput = layout.buildDirectory.dir("generated/bpmn-editor")

val buildBpmnEditor by tasks.registering(com.github.gradle.node.npm.task.NpmTask::class) {
    dependsOn(tasks.npmInstall)
    args = listOf("run", "build", "--", bpmnEditorOutput.get().file("bpmn-editor/editor.html").asFile.absolutePath)
    inputs.dir("bpmn-editor/src")
    inputs.files("bpmn-editor/build.mjs", "bpmn-editor/package.json", "bpmn-editor/package-lock.json")
    outputs.dir(bpmnEditorOutput)
}

sourceSets.main {
    resources.srcDir(buildBpmnEditor)
}

tasks {
    wrapper {
        gradleVersion = "9.4.1"
    }
}
