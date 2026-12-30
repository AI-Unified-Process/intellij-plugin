package ai.unifiedprocess.tools.ij

import com.intellij.codeInsight.daemon.GutterMark
import com.intellij.codeInsight.daemon.LineMarkerInfo
import com.intellij.codeInsight.navigation.NavigationGutterIconRenderer
import com.intellij.codeInsight.navigation.impl.PsiTargetPresentationRenderer
import com.intellij.find.usages.api.PsiUsage
import com.intellij.find.usages.api.SearchTarget
import com.intellij.find.usages.api.UsageSearchParameters
import com.intellij.openapi.project.Project
import com.intellij.psi.PsiElement
import com.intellij.psi.PsiFile
import com.intellij.psi.search.GlobalSearchScope
import com.intellij.psi.search.SearchScope

/** Navigation between ADRs and the architecture tests marked `@ArchitectureDecision`. */
class ArchitectureDecisionTest : UnifiedProcessTestBase() {

    override fun setUp() {
        super.setUp()
        // The shape the aiup-core skill `architecture-test` writes.
        myFixture.addFileToProject(
            "example/ArchitectureDecision.java",
            """
            package example;

            import java.lang.annotation.*;

            @Target({ElementType.TYPE, ElementType.FIELD, ElementType.METHOD})
            @Retention(RetentionPolicy.RUNTIME)
            @Documented
            public @interface ArchitectureDecision {
                String[] value();
            }
            """.trimIndent(),
        )
        addDecision("ADR-003-views-call-services.md", "# ADR-003: Views call services")
        addDecision("ADR-007-features-are-independent.md", "# Features are independent")
    }

    fun testGuttersOnFieldMethodAndClass() {
        configure(addJavaTest())

        assertEquals(
            listOf("Go to decision ADR-007", "Go to decision ADR-003", "Go to decision ADR-003, ADR-007"),
            myFixture.findAllGutters().tooltips(),
        )
        assertEquals(
            listOf("ADR-003-views-call-services.md", "ADR-007-features-are-independent.md"),
            targetsOf("Go to decision ADR-003, ADR-007").map { it.containingFile.name },
        )
    }

    fun testNoGutterForAnUnknownDecision() {
        val file = myFixture.addFileToProject(
            "src/test/java/example/UnknownTest.java",
            """
            package example;

            class UnknownTest {
                @ArchitectureDecision("ADR-030")
                static final Object rule = null;
            }
            """.trimIndent(),
        )
        configure(file)

        assertEmpty(myFixture.findAllGutters().tooltips())
    }

    fun testDecisionTitleLinksToTheTests() {
        addJavaTest()
        configure(decision("ADR-003-views-call-services.md"))

        assertEquals(listOf("Go to architecture tests for ADR-003"), myFixture.findAllGutters().tooltips())
        assertEquals(
            listOf("views_do_not_call_repositories (ArchitectureTest)", "verifiesModules (ArchitectureTest)"),
            popupTexts("Go to architecture tests for ADR-003"),
        )
    }

    fun testDecisionIdFromTheFileName() {
        addJavaTest()
        configure(decision("ADR-007-features-are-independent.md"))

        assertEquals(
            listOf("ArchitectureTest (ArchitectureTest.java)", "verifiesModules (ArchitectureTest)"),
            popupTexts("Go to architecture tests for ADR-007"),
        )
    }

    fun testDecisionIdFromTheTitleOnly() {
        addJavaTest("ADR-012")
        configure(addDecision("names-say-the-role.md", "\n# ADR-012: Names say the role"))

        assertEquals(listOf("Go to architecture tests for ADR-012"), myFixture.findAllGutters().tooltips())
    }

    fun testFileThatMentionsADecisionIsNoDecision() {
        addJavaTest()
        configure(addDecision("README.md", "# Decisions\n\nSee ADR-003.\n\n# ADR-003"))

        assertEmpty(myFixture.findAllGutters().tooltips())
    }

    fun testKotlinTest() {
        val file = addKotlinTest()
        configure(file)
        assertEquals(
            listOf("Go to decision ADR-003", "Go to decision ADR-003, ADR-007", "Go to decision ADR-007"),
            myFixture.findAllGutters().tooltips(),
        )

        configure(decision("ADR-007-features-are-independent.md"))
        assertEquals(
            listOf("twoDecisions (KotlinArchitectureTest)", "verifiesModules (KotlinArchitectureTest)"),
            popupTexts("Go to architecture tests for ADR-007"),
        )
    }

    fun testFindUsages() {
        val test = addJavaTest()
        addKotlinTest()

        val expected = listOf(
            "ADR-003-views-call-services.md:# ADR-003: Views call services",
            "ArchitectureTest.java:ADR-003",
            "ArchitectureTest.java:ADR-003",
            "KotlinArchitectureTest.kt:ADR-003",
            "KotlinArchitectureTest.kt:ADR-003",
        )
        assertEquals(expected, usagesOf(ArchitectureDecisionSymbol(project, "ADR-003")).sorted())

        val symbol = ArchitectureDecisionSymbol(project, "ADR-003")
        assertEquals(listOf(symbol to "ADR-003"), declarationsAt(test, "ADR-003"))
        assertEquals(listOf<Any>(symbol), declarationsAt(decision("ADR-003-views-call-services.md"), "Views").map { it.first })
    }

    private fun addDecision(name: String, title: String): PsiFile = myFixture.addFileToProject(
        "docs/architecture/decisions/$name",
        "$title\n\n**Status:** Accepted\n\n## Decision\n\nText.\n",
    )

    private fun decision(name: String): PsiFile =
        psiManager.findFile(myFixture.findFileInTempDir("docs/architecture/decisions/$name"))!!

    private fun addJavaTest(classDecision: String = "ADR-007"): PsiFile = myFixture.addFileToProject(
        "src/test/java/example/ArchitectureTest.java",
        """
        package example;

        @ArchitectureDecision("$classDecision")
        class ArchitectureTest {

            /** Not a marker: {@code @ArchitectureDecision("ADR-003")}. */
            @Deprecated
            @ArchitectureDecision("ADR-003")
            static final Object views_do_not_call_repositories = null;

            @ArchitectureDecision({"ADR-003", "ADR-007"})
            void verifiesModules() {}
        }
        """.trimIndent(),
    )

    private fun addKotlinTest(): PsiFile = myFixture.addFileToProject(
        "src/test/kotlin/example/KotlinArchitectureTest.kt",
        """
        package example

        class KotlinArchitectureTest {
            @ArchitectureDecision("ADR-003")
            val viewsDoNotCallRepositories: Any? = null

            @ArchitectureDecision("ADR-003", "ADR-007")
            val twoDecisions: Any? = null

            @ArchitectureDecision(value = ["ADR-007"])
            fun verifiesModules() {}
        }
        """.trimIndent(),
    )

    private fun configure(file: PsiFile) = myFixture.configureFromExistingVirtualFile(file.virtualFile)

    private fun gutter(tooltip: String): GutterMark {
        val gutters = myFixture.findAllGutters()
        return gutters.firstOrNull { listOf(it).tooltips() == listOf(tooltip) }
            ?: throw AssertionError("expected gutter '$tooltip', got ${gutters.tooltips()}")
    }

    private fun targetsOf(tooltip: String): List<PsiElement> {
        val markerInfo = (gutter(tooltip) as LineMarkerInfo.LineMarkerGutterIconRenderer<*>).lineMarkerInfo
        return (markerInfo.navigationHandler as NavigationGutterIconRenderer).targetElements
    }

    private fun popupTexts(tooltip: String): List<String> {
        val renderer: PsiTargetPresentationRenderer<PsiElement> =
            DecisionToArchitectureTestLineMarkerProvider.ArchitectureTestRenderer
        return targetsOf(tooltip).map { "${renderer.getElementText(it)} (${renderer.getContainerText(it)})" }
    }

    private fun declarationsAt(file: PsiFile, text: String): List<Pair<Any, String>> {
        // The Javadoc names the annotation first, so take the last mention.
        val at = file.text.lastIndexOf("(\"$text\")").let { if (it < 0) file.text.indexOf(text) else it + 2 }
        val provider = ArchitectureDecisionDeclarationProvider()
        return generateSequence(file.findElementAt(at)) { it.parent.takeIf { parent -> parent !is PsiFile } }
            .flatMap { provider.getDeclarations(it, at - it.textRange.startOffset) }
            .map { it.symbol to it.rangeInDeclaringElement.substring(it.declaringElement.text) }
            .toList()
    }

    private fun usagesOf(symbol: ArchitectureDecisionSymbol): List<String> {
        val testProject = project
        val parameters = object : UsageSearchParameters {
            override val target: SearchTarget = symbol
            override val searchScope: SearchScope = GlobalSearchScope.projectScope(testProject)
            override fun areValid(): Boolean = true
            override fun getProject(): Project = testProject
        }
        return ArchitectureDecisionUsageSearcher().collectSearchRequests(parameters)
            .flatMap { it.findAll() }
            .map { it as PsiUsage }
            .map { "${it.file.name}:${it.range.substring(it.file.text)}" }
    }
}
