package ai.unifiedprocess.tools.ij

import com.intellij.codeInsight.daemon.LineMarkerInfo
import com.intellij.codeInsight.daemon.LineMarkerProvider
import com.intellij.codeInsight.navigation.NavigationGutterIconBuilder
import com.intellij.codeInsight.navigation.impl.PsiTargetPresentationRenderer
import com.intellij.icons.AllIcons
import com.intellij.openapi.editor.markup.GutterIconRenderer
import com.intellij.psi.PsiElement
import com.intellij.psi.PsiNameIdentifierOwner
import com.intellij.psi.PsiNamedElement
import com.intellij.psi.util.PsiTreeUtil
import java.util.function.Supplier

/**
 * Adds a gutter icon next to `@ArchitectureDecision("ADR-XXX")` on architecture tests that jumps to
 * the ADR(s) it names. Registered for the UAST meta-language, like [UseCaseToSpecLineMarkerProvider].
 */
class ArchitectureTestToDecisionLineMarkerProvider : LineMarkerProvider {

    override fun getLineMarkerInfo(element: PsiElement): LineMarkerInfo<*>? {
        val annotation = UseCaseIndex.annotationAtName(element, ArchitectureDecisionIndex.ANNOTATION_NAME)
            ?: return null
        val resolved = ArchitectureDecisionIndex.decisionIds(annotation)
            .associateWith { ArchitectureDecisionIndex.findDecisionTargets(element.project, it) }
            .filterValues { it.isNotEmpty() }
        if (resolved.isEmpty()) return null

        val labels = resolved.keys.joinToString(", ")
        return NavigationGutterIconBuilder
            .create(AllIcons.FileTypes.Text)
            .setTargets(resolved.values.flatten().distinct())
            .setTooltipText("Go to decision $labels")
            .setPopupTitle("Decision $labels")
            .setTargetRenderer(Supplier { SpecTargetRenderer })
            .setAlignment(GutterIconRenderer.Alignment.LEFT)
            .createLineMarkerInfo(element)
    }
}

/**
 * Adds a gutter icon next to the H1 title of an ADR that jumps to the architecture tests carrying
 * its ID. Built in [collectSlowLineMarkers] because it runs a project search.
 */
class DecisionToArchitectureTestLineMarkerProvider : LineMarkerProvider {

    override fun getLineMarkerInfo(element: PsiElement): LineMarkerInfo<*>? = null

    override fun collectSlowLineMarkers(
        elements: MutableList<out PsiElement>,
        result: MutableCollection<in LineMarkerInfo<*>>,
    ) {
        val file = elements.firstOrNull()?.containingFile ?: return
        val decisionId = ArchitectureDecisionIndex.decisionIdOf(file) ?: return
        val titleStart = ArchitectureDecisionIndex.titleRange(file)?.startOffset ?: return
        elements
            .firstOrNull { it.firstChild == null && it.textRange.startOffset == titleStart }
            ?.let { markerFor(it, decisionId) }
            ?.let(result::add)
    }

    private fun markerFor(element: PsiElement, decisionId: String): LineMarkerInfo<*>? {
        val tests = ArchitectureDecisionIndex.findArchitectureTests(element.project, decisionId)
        if (tests.isEmpty()) return null

        return NavigationGutterIconBuilder
            .create(AllIcons.Nodes.Method)
            .setTargets(tests.map { it.element })
            .setTargetRenderer(Supplier { ArchitectureTestRenderer })
            .setTooltipText("Go to architecture tests for $decisionId")
            .setPopupTitle("Architecture tests for $decisionId")
            .setAlignment(GutterIconRenderer.Alignment.LEFT)
            .createLineMarkerInfo(element)
    }

    /** Shows a rule by its name, which says the rule in words, with its class as the container. */
    internal object ArchitectureTestRenderer : PsiTargetPresentationRenderer<PsiElement>() {
        override fun getElementText(element: PsiElement): String =
            (element as? PsiNamedElement)?.name ?: super.getElementText(element)

        override fun getContainerText(element: PsiElement): String? =
            PsiTreeUtil.getParentOfType(element, PsiNameIdentifierOwner::class.java)?.name
                ?: element.containingFile?.name
    }
}
