package ai.unifiedprocess.tools.ij

import com.intellij.codeInsight.daemon.LineMarkerInfo
import com.intellij.codeInsight.navigation.NavigationGutterIconRenderer
import com.intellij.codeInsight.navigation.impl.PsiTargetPresentationRenderer
import com.intellij.psi.PsiElement
import com.intellij.psi.PsiFile

/** Find Usages in both directions, and the spec to test popup, for tests written in Kotlin. */
class KotlinUseCaseTest : UnifiedProcessTestBase() {

    private val spec = """
        # Greeting

        **Use Case ID:** UC-001

        ## Main Success Scenario

        ### A1: Missing name

        ### BR-001: Be polite
    """.trimIndent()

    fun testDeclarationOnEachAttribute() {
        val test = addKotlinTest("""@UseCase(id = "UC-001", scenario = "A1: Missing name", businessRules = ["BR-001"])""")

        assertEquals(listOf(UseCaseSymbol(project, "UC-001") to "UC-001"), declarationsAt(test, "UC-001"))
        assertEquals(
            listOf(ScenarioSymbol(project, "UC-001", "A1") to "A1: Missing name"),
            declarationsAt(test, "A1: Missing"),
        )
        assertEquals(listOf(BusinessRuleSymbol(project, "UC-001", "BR-001") to "BR-001"), declarationsAt(test, "BR-001"))
    }

    fun testDeclarationOnRawString() {
        val test = addKotlinTest("@UseCase(id = $RAW" + "UC-001$RAW)")

        assertEquals(listOf(UseCaseSymbol(project, "UC-001") to "UC-001"), declarationsAt(test, "UC-001"))
    }

    fun testUsagesPointAtTheKotlinSource() {
        addKotlinTest("""@UseCase(id = "UC-001", scenario = "A1: Missing name", businessRules = ["BR-001"])""")

        assertContainsElements(usagesOf(UseCaseSymbol(project, "UC-001")), "GreetTest.kt:UC-001")
        assertContainsElements(usagesOf(ScenarioSymbol(project, "UC-001", "A1")), "GreetTest.kt:A1: Missing name")
        assertContainsElements(usagesOf(BusinessRuleSymbol(project, "UC-001", "BR-001")), "GreetTest.kt:BR-001")
    }

    fun testUsageOfImplicitMainScenarioPointsAtTheAnnotationName() {
        addKotlinTest("""@UseCase(id = "UC-001")""")

        assertContainsElements(usagesOf(ScenarioSymbol(project, "UC-001", null)), "GreetTest.kt:UseCase")
    }

    fun testUsagesInRawStringsExcludeTheQuotes() {
        addKotlinTest("@UseCase(id = $RAW" + "UC-001$RAW, businessRules = [$RAW" + "BR-001$RAW])")

        assertContainsElements(usagesOf(UseCaseSymbol(project, "UC-001")), "GreetTest.kt:UC-001")
        assertContainsElements(usagesOf(BusinessRuleSymbol(project, "UC-001", "BR-001")), "GreetTest.kt:BR-001")
    }

    fun testSpecPopupShowsTheScenario() {
        addKotlinTest("""@UseCase(id = "UC-001", scenario = "A1: Missing name")""")

        assertEquals(listOf("greet — A1: Missing name"), popupTexts("Go to test methods for UC-001"))
    }

    fun testSpecPopupShowsTheScenarioOfARawString() {
        addKotlinTest("@UseCase(id = \"UC-001\", scenario = $RAW" + "A1: Missing name$RAW)")

        assertEquals(listOf("greet — A1: Missing name"), popupTexts("Go to test methods for A1"))
    }

    private fun addKotlinTest(annotation: String): PsiFile = myFixture.addFileToProject(
        "src/test/kotlin/example/GreetTest.kt",
        """
        package example

        import ai.unifiedprocess.tools.UseCase

        class GreetTest {
            $annotation
            fun greet() {}
        }
        """.trimIndent(),
    )

    /** What Alt+F7 finds: the platform offers the leaf at the caret and each of its ancestors. */
    private fun declarationsAt(file: PsiFile, text: String): List<Pair<Any, String>> {
        val offset = file.text.indexOf(text)
        val provider = UseCaseDeclarationProvider()
        return generateSequence(file.findElementAt(offset)) { it.parent.takeIf { parent -> parent !is PsiFile } }
            .flatMap { provider.getDeclarations(it, offset - it.textRange.startOffset) }
            .map { it.symbol to it.rangeInDeclaringElement.substring(it.declaringElement.text) }
            .toList()
    }

    private fun popupTexts(tooltip: String): List<String> {
        val file = myFixture.addFileToProject("docs/UC-001-greeting.md", spec)
        myFixture.configureFromExistingVirtualFile(file.virtualFile)
        val gutters = myFixture.findAllGutters()
        val gutter = gutters.firstOrNull { listOf(it).tooltips() == listOf(tooltip) }
            ?: throw AssertionError("expected gutter '$tooltip', got ${gutters.tooltips()}")
        val markerInfo = (gutter as LineMarkerInfo.LineMarkerGutterIconRenderer<*>).lineMarkerInfo
        val targets: List<PsiElement> = (markerInfo.navigationHandler as NavigationGutterIconRenderer).targetElements
        val renderer: PsiTargetPresentationRenderer<PsiElement> = SpecToUseCaseLineMarkerProvider.TestMethodRenderer
        return targets.map { renderer.getElementText(it) }
    }

    private companion object {
        const val RAW = "\"\"\""
    }
}
