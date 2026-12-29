package ai.unifiedprocess.tools.ij

import com.intellij.codeInsight.daemon.GutterMark
import com.intellij.find.usages.api.PsiUsage
import com.intellij.find.usages.api.SearchTarget
import com.intellij.find.usages.api.UsageSearchParameters
import com.intellij.openapi.project.Project
import com.intellij.psi.search.GlobalSearchScope
import com.intellij.psi.search.SearchScope
import com.intellij.testFramework.fixtures.BasePlatformTestCase

/**
 * Strips the `<html>...</html>` wrapper that some tooltip producers add so
 * tests can assert against the plain text the user actually sees.
 */
internal fun List<GutterMark>.tooltips(): List<String> = mapNotNull { it.tooltipText }
    .map { it.removePrefix("<html>").removeSuffix("</html>").trim() }

/**
 * Base class for the plugin's tests. Adds a project-local `UseCase` annotation
 * to mimic the convention contract from real consumer projects. Individual
 * tests skip [addUseCaseAnnotation] when they want to assert behavior in a
 * project that has *no* annotation (e.g. the setup-activity probe).
 */
abstract class UnifiedProcessTestBase : BasePlatformTestCase() {

    protected open val withUseCaseAnnotation: Boolean get() = true

    override fun setUp() {
        super.setUp()
        if (withUseCaseAnnotation) {
            addUseCaseAnnotation()
        }
    }

    protected fun addUseCaseAnnotation(packageName: String = "ai.unifiedprocess.tools") {
        val pkgPath = if (packageName.isEmpty()) "" else packageName.replace('.', '/') + "/"
        val pkgDecl = if (packageName.isEmpty()) "" else "package $packageName;\n\n"
        val source = pkgDecl +
            """
            import java.lang.annotation.ElementType;
            import java.lang.annotation.Retention;
            import java.lang.annotation.RetentionPolicy;
            import java.lang.annotation.Target;

            @Retention(RetentionPolicy.RUNTIME)
            @Target({ElementType.METHOD, ElementType.TYPE})
            public @interface UseCase {
                String id();
                String scenario() default "";
                String[] businessRules() default {};
            }
            """.trimIndent()
        myFixture.addFileToProject("${pkgPath}UseCase.java", source)
    }

    /** Find Usages of [symbol], each as `file name:text in the usage range`. */
    protected fun usagesOf(symbol: UseCaseRelatedSymbol): List<String> {
        val testProject = project
        val parameters = object : UsageSearchParameters {
            override val target: SearchTarget = symbol
            override val searchScope: SearchScope = GlobalSearchScope.projectScope(testProject)
            override fun areValid(): Boolean = true
            override fun getProject(): Project = testProject
        }
        return UseCaseUsageSearcher().collectSearchRequests(parameters)
            .flatMap { it.findAll() }
            .map { usage ->
                val psiUsage = usage as PsiUsage
                "${psiUsage.file.name}:${psiUsage.file.text.substring(psiUsage.range.startOffset, psiUsage.range.endOffset)}"
            }
    }
}
