package ai.unifiedprocess.tools.ij

import com.intellij.openapi.project.Project
import com.intellij.openapi.roots.ProjectFileIndex
import com.intellij.openapi.util.TextRange
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.psi.PsiElement
import com.intellij.psi.PsiFile
import com.intellij.psi.PsiManager
import com.intellij.psi.PsiNameIdentifierOwner
import com.intellij.psi.search.GlobalSearchScope
import com.intellij.psi.search.PsiSearchHelper
import com.intellij.psi.search.TextOccurenceProcessor
import com.intellij.psi.search.UsageSearchContext
import com.intellij.psi.util.PsiTreeUtil
import java.util.concurrent.ConcurrentLinkedQueue
import org.jetbrains.uast.UAnnotation
import org.jetbrains.uast.UExpression

/**
 * Helpers to find architecture decision records (ADRs) and the architecture tests that check them.
 *
 * Convention (written by the aiup-core skills `architecture-decision` and `architecture-test`):
 *  - An ADR is a Markdown file with its ID at the start of the file name
 *    (`ADR-003-views-call-services.md`) or of the H1 title (`# ADR-003: …`).
 *  - An architecture test names its ADRs in `@ArchitectureDecision("ADR-003")` or
 *    `@ArchitectureDecision({"ADR-003", "ADR-007"})`. The annotation sits on a field (ArchUnit rules
 *    are usually constants), a method or a class, and is recognised by its short name.
 */
object ArchitectureDecisionIndex {

    /** Short name of the annotation the host project declares. */
    const val ANNOTATION_NAME = "ArchitectureDecision"

    /** File name (without extension) of an ADR. */
    private val DECISION_FILE_NAME = Regex("""^(ADR-\d+)(?!\d)""")

    /** The H1 title of a Markdown file. */
    private val H1_TITLE = Regex("""^#[ \t]+\S.*$""", RegexOption.MULTILINE)

    /** H1 title that declares the ADR ID, e.g. `# ADR-003: Views call services`. */
    private val DECISION_TITLE = Regex("""^#[ \t]+(ADR-\d+)(?!\d)""")

    /** An `@ArchitectureDecision` annotation: its name token and the element it is written on. */
    data class ArchitectureTest(val nameToken: PsiElement, val annotation: UAnnotation, val element: PsiElement)

    /** The ID of the ADR a Markdown file holds, or null for any other file. */
    fun findDeclaredDecisionId(nameWithoutExtension: String, content: String): String? =
        DECISION_FILE_NAME.find(nameWithoutExtension)?.groupValues?.get(1)
            ?: H1_TITLE.find(content)?.let { DECISION_TITLE.find(it.value) }?.groupValues?.get(1)

    fun decisionIdOf(file: PsiFile): String? {
        // A Markdown file has an HTML tree too, whose elements would add every site a second time.
        if (file.language != file.viewProvider.baseLanguage) return null
        val virtualFile = file.virtualFile?.takeIf { it.extension == "md" } ?: return null
        return findDeclaredDecisionId(virtualFile.nameWithoutExtension, file.text)
    }

    /** The range of the H1 title line, which stands for the ADR in both directions. */
    fun titleRange(file: PsiFile): TextRange? =
        H1_TITLE.find(file.text)?.range?.let { TextRange(it.first, it.last + 1) }

    fun findDecisionFiles(project: Project, decisionId: String): List<PsiFile> {
        val result = mutableListOf<VirtualFile>()
        ProjectFileIndex.getInstance(project).iterateContent { file ->
            if (!file.isDirectory && file.extension == "md" && holdsDecision(file, decisionId)) result.add(file)
            true
        }
        return result.mapNotNull(PsiManager.getInstance(project)::findFile)
    }

    private fun holdsDecision(file: VirtualFile, decisionId: String): Boolean {
        DECISION_FILE_NAME.find(file.nameWithoutExtension)?.let { return it.groupValues[1] == decisionId }
        return try {
            val content = String(file.contentsToByteArray(), Charsets.UTF_8)
            findDeclaredDecisionId(file.nameWithoutExtension, content) == decisionId
        } catch (e: java.io.IOException) {
            false
        }
    }

    /** The title of every ADR with the ID, or the file when it has none. */
    fun findDecisionTargets(project: Project, decisionId: String): List<PsiElement> =
        findDecisionFiles(project, decisionId).map { file ->
            titleRange(file)?.let { file.findElementAt(it.startOffset) } ?: file
        }

    /** The values of an `@ArchitectureDecision` annotation, one expression per ADR ID. */
    fun decisionExpressions(annotation: UAnnotation): List<UExpression> =
        annotation.attributeValues.flatMap { flatten(it.expression) }

    // Kotlin wraps the values of a vararg once more than those of an array.
    private fun flatten(value: UExpression): List<UExpression> {
        val elements = UseCaseIndex.arrayElements(value)
        return if (elements.singleOrNull() === value) elements else elements.flatMap(::flatten)
    }

    fun decisionIds(annotation: UAnnotation): List<String> =
        decisionExpressions(annotation).mapNotNull { it.evaluate() as? String }.distinct()

    /**
     * The architecture tests that carry the ID. The word index narrows the search to the files that
     * name the annotation, and reading the annotation where it is written finds it on a field, a
     * method or a class alike, in every language UAST covers.
     */
    fun findArchitectureTests(project: Project, decisionId: String): List<ArchitectureTest> {
        // The search may process files concurrently.
        val found = ConcurrentLinkedQueue<ArchitectureTest>()
        val collector = TextOccurenceProcessor { element, _ ->
            UseCaseIndex.annotationAtName(element, ANNOTATION_NAME)
                ?.takeIf { decisionId in decisionIds(it) }
                ?.let { found += ArchitectureTest(element, it, annotatedElement(element)) }
            true
        }
        PsiSearchHelper.getInstance(project).processElementsWithWord(
            collector,
            GlobalSearchScope.projectScope(project),
            ANNOTATION_NAME,
            UsageSearchContext.IN_CODE,
            true,
        )
        return found.distinctBy { it.nameToken }.sortedWith(
            compareBy({ it.nameToken.containingFile.virtualFile?.path.orEmpty() }, { it.nameToken.textRange.startOffset }),
        )
    }

    /** The declaration an annotation is written on: a field, property, method, function or class. */
    private fun annotatedElement(nameToken: PsiElement): PsiElement =
        PsiTreeUtil.getParentOfType(nameToken, PsiNameIdentifierOwner::class.java) ?: nameToken
}
