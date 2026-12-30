package ai.unifiedprocess.tools.ij

import com.intellij.find.usages.api.PsiUsage
import com.intellij.find.usages.api.SearchTarget
import com.intellij.find.usages.api.Usage
import com.intellij.find.usages.api.UsageHandler
import com.intellij.find.usages.api.UsageSearchParameters
import com.intellij.find.usages.api.UsageSearcher
import com.intellij.model.Pointer
import com.intellij.model.Symbol
import com.intellij.model.psi.PsiSymbolDeclaration
import com.intellij.model.psi.PsiSymbolDeclarationProvider
import com.intellij.openapi.project.Project
import com.intellij.platform.backend.presentation.TargetPresentation
import com.intellij.psi.PsiElement
import com.intellij.psi.PsiLanguageInjectionHost
import com.intellij.util.Query
import org.jetbrains.uast.UAnnotation
import org.jetbrains.uast.UExpression
import org.jetbrains.uast.getParentOfType
import org.jetbrains.uast.toUElementOfType

/** An ADR, declared at its H1 title and at every `@ArchitectureDecision` value that names it. */
class ArchitectureDecisionSymbol(val project: Project, val decisionId: String) : Symbol, SearchTarget {
    override fun createPointer(): Pointer<ArchitectureDecisionSymbol> = Pointer.hardPointer(this)
    override fun presentation(): TargetPresentation = TargetPresentation.builder(decisionId).presentation()
    override val usageHandler: UsageHandler = UsageHandler.createEmptyUsageHandler(decisionId)

    override fun equals(other: Any?): Boolean =
        this === other ||
            (other is ArchitectureDecisionSymbol && other.decisionId == decisionId && other.project == project)

    override fun hashCode(): Int = decisionId.hashCode()
    override fun toString(): String = "ArchitectureDecisionSymbol($decisionId)"
}

/** Declares [ArchitectureDecisionSymbol] so that Alt+F7 finds a target at the sites it names. */
class ArchitectureDecisionDeclarationProvider : PsiSymbolDeclarationProvider {

    override fun getDeclarations(element: PsiElement, offsetInElement: Int): Collection<PsiSymbolDeclaration> =
        listOfNotNull(annotationDeclaration(element) ?: titleDeclaration(element))

    private fun annotationDeclaration(element: PsiElement): PsiSymbolDeclaration? {
        // The whole string and no other element, as in UseCaseDeclarationProvider.
        if (element !is PsiLanguageInjectionHost) return null
        val literal = element.toUElementOfType<UExpression>() ?: return null
        if (literal.sourcePsi !== element) return null
        val decisionId = literal.evaluate() as? String ?: return null
        val annotation = literal.getParentOfType<UAnnotation>() ?: return null
        if (!UseCaseIndex.hasShortName(annotation, ArchitectureDecisionIndex.ANNOTATION_NAME)) return null
        val range = UseCaseIndex.rangeInsideQuotes(element) ?: return null
        return SimpleDeclaration(element, range, ArchitectureDecisionSymbol(element.project, decisionId))
    }

    private fun titleDeclaration(element: PsiElement): PsiSymbolDeclaration? {
        if (element.firstChild != null) return null
        val file = element.containingFile ?: return null
        val decisionId = ArchitectureDecisionIndex.decisionIdOf(file) ?: return null
        val leafOnTitle = ArchitectureDecisionIndex.titleRange(file)?.intersection(element.textRange) ?: return null
        if (leafOnTitle.isEmpty) return null
        val range = leafOnTitle.shiftLeft(element.textRange.startOffset)
        return SimpleDeclaration(element, range, ArchitectureDecisionSymbol(element.project, decisionId))
    }
}

/** Lists the ADR title and every `@ArchitectureDecision` value with the ID. */
class ArchitectureDecisionUsageSearcher : UsageSearcher {

    override fun collectSearchRequests(parameters: UsageSearchParameters): Collection<Query<out Usage>> {
        val target = parameters.target as? ArchitectureDecisionSymbol ?: return emptyList()
        val project = parameters.project
        return listOf(ReadActionUsageQuery { collectUsages(project, target.decisionId) })
    }

    // Explicit no-op overrides for the plugin verifier, see UseCaseUsageSearcher.
    override fun collectSearchRequest(parameters: UsageSearchParameters): Query<out Usage>? = null
    override fun collectImmediateResults(parameters: UsageSearchParameters): Collection<Usage> = emptyList()

    private fun collectUsages(project: Project, decisionId: String): List<Usage> {
        val values = ArchitectureDecisionIndex.findArchitectureTests(project, decisionId)
            .flatMap { ArchitectureDecisionIndex.decisionExpressions(it.annotation) }
            .filter { it.evaluate() == decisionId }
            .mapNotNull { it.sourcePsi }
            .map { value ->
                // A constant has no quotes to skip.
                val range = UseCaseIndex.rangeInsideQuotes(value)?.shiftRight(value.textRange.startOffset)
                PsiUsage.textUsage(value.containingFile, range ?: value.textRange)
            }
        val titles = ArchitectureDecisionIndex.findDecisionFiles(project, decisionId).mapNotNull { file ->
            ArchitectureDecisionIndex.titleRange(file)?.let { PsiUsage.textUsage(file, it) }
        }
        return values + titles
    }
}
