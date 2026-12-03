package ai.unifiedprocess.tools.ij

import com.intellij.ui.jcef.JBCefApp

class OpenQuestionsFileEditorTest : UnifiedProcessTestBase() {

    override val withUseCaseAnnotation: Boolean get() = false

    fun `test only the open questions file opens in the editor`() {
        val provider = OpenQuestionsEditorProvider()
        val questions = myFixture.addFileToProject("docs/open_questions.md", OpenQuestionsEditorProvider.TEMPLATE)
        val other = myFixture.addFileToProject("docs/requirements.md", "# Requirements\n")
        assertEquals(JBCefApp.isSupported(), provider.accept(project, questions.virtualFile))
        assertFalse(provider.accept(project, other.virtualFile))
    }

    fun `test the template is the introduction of the aiup-core skill`() {
        assertTrue(OpenQuestionsEditorProvider.TEMPLATE.startsWith("# Open Questions\n\n"))
        assertTrue(OpenQuestionsEditorProvider.TEMPLATE.endsWith("history.\n"))
    }

    fun `test jsonForScript keeps the text from closing the script and escapes line separators`() {
        assertEquals("{\"text\":\"\\u003c/script>\\u2028\\u2029\"}", jsonForScript("{\"text\":\"</script>\u2028\u2029\"}"))
    }
}
