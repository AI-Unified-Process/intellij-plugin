package ai.unifiedprocess.tools.ij

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.execution.configurations.GeneralCommandLine
import com.intellij.execution.util.ExecUtil
import com.intellij.ide.util.PropertiesComponent
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.runReadActionBlocking
import com.intellij.openapi.application.WriteAction
import com.intellij.openapi.command.WriteCommandAction
import com.intellij.openapi.editor.Document
import com.intellij.openapi.editor.event.DocumentEvent
import com.intellij.openapi.editor.event.DocumentListener
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorManagerListener
import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.FileEditorState
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.guessProjectDir
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.vfs.VfsUtil
import com.intellij.openapi.vfs.VfsUtilCore
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.vfs.VirtualFileManager
import com.intellij.openapi.vfs.VirtualFileVisitor
import com.intellij.openapi.vfs.newvfs.BulkFileListener
import com.intellij.openapi.vfs.newvfs.events.VFileEvent
import com.intellij.psi.search.FilenameIndex
import com.intellij.psi.search.GlobalSearchScope
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBLabel
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import com.intellij.util.Alarm
import com.intellij.util.ui.JBUI
import com.intellij.util.ui.UIUtil
import java.awt.Color
import java.beans.PropertyChangeListener
import java.util.concurrent.CopyOnWriteArraySet
import javax.swing.JComponent

/**
 * Opens `open_questions.md` — the log of open questions of the aiup-core skill
 * `open-questions` — in the open questions editor of the AI Unified Process Studio
 * (UC-059 / UC-060): a filterable table of the questions next to a detail editor, placed
 * before the Markdown editor so both are available as editor tabs. Needs the IDE's
 * embedded browser (JCEF); without it the file opens in the Markdown editor only.
 */
class OpenQuestionsEditorProvider : FileEditorProvider, DumbAware {

    override fun accept(project: Project, file: VirtualFile): Boolean =
        file.name.equals(FILE_NAME, ignoreCase = true) && JBCefApp.isSupported()

    override fun createEditor(project: Project, file: VirtualFile): FileEditor = OpenQuestionsFileEditor(project, file)

    override fun getEditorTypeId(): String = EDITOR_TYPE_ID

    override fun getPolicy(): FileEditorPolicy = FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR

    companion object {
        const val FILE_NAME = "open_questions.md"
        const val EDITOR_TYPE_ID = "aiup-open-questions-editor"

        /** The default location of the aiup-core skill `open-questions`. */
        const val DEFAULT_PATH = "docs/open_questions.md"

        /** UC-059 A2: the introduction of the template of the aiup-core skill `open-questions`. */
        val TEMPLATE = """
            |# Open Questions
            |
            |Questions about the specification that the specification does not answer yet. A question is `Resolved` only when
            |the answer is in the specification itself; **Resolved in** names where. Resolved and withdrawn questions stay as
            |history.
            |""".trimMargin()

        /** The detail editor next to (`horizontal`) or below (`vertical`) the table, remembered app-wide. */
        private const val LAYOUT_KEY = "aiup.openQuestions.layout"

        private val LAYOUTS = setOf("horizontal", "vertical")

        private val layoutListeners = CopyOnWriteArraySet<(String) -> Unit>()

        fun layout(): String =
            PropertiesComponent.getInstance().getValue(LAYOUT_KEY)?.takeIf { it in LAYOUTS } ?: "horizontal"

        /** Remembers the layout and shows it in every open questions editor that is open. */
        fun setLayout(layout: String) {
            if (layout !in LAYOUTS) return
            PropertiesComponent.getInstance().setValue(LAYOUT_KEY, layout)
            layoutListeners.forEach { it(layout) }
        }

        fun addLayoutListener(listener: (String) -> Unit, parent: com.intellij.openapi.Disposable) {
            layoutListeners += listener
            Disposer.register(parent) { layoutListeners -= listener }
        }
    }
}

/**
 * Opening `open_questions.md` always shows the editor: the IDE would otherwise reopen the
 * tab used last for the file, which is often the Markdown text.
 */
class OpenQuestionsEditorSelector : FileEditorManagerListener {

    override fun fileOpened(source: FileEditorManager, file: VirtualFile) {
        if (!file.name.equals(OpenQuestionsEditorProvider.FILE_NAME, ignoreCase = true)) return
        ApplicationManager.getApplication().invokeLater({
            source.setSelectedEditor(file, OpenQuestionsEditorProvider.EDITOR_TYPE_ID)
        }, source.project.disposed)
    }
}

/**
 * Tools | Open Questions: opens the open questions of the project; without a file yet,
 * offers to create it at the default location from the template of the aiup-core skill.
 */
class OpenQuestionsAction : DumbAwareAction() {

    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(event: AnActionEvent) {
        event.presentation.isEnabledAndVisible = event.project != null
    }

    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        val found = runReadActionBlocking {
            FilenameIndex.getVirtualFilesByName(OpenQuestionsEditorProvider.FILE_NAME, GlobalSearchScope.projectScope(project))
                .sortedBy { it.path }
        }
        when (found.size) {
            0 -> create(project)
            1 -> open(project, found.first())
            else -> JBPopupFactory.getInstance()
                .createPopupChooserBuilder(found)
                .setTitle("Open Questions")
                .setRenderer { list, file, _, isSelected, _ ->
                    JBLabel(file.presentableUrl).apply {
                        isOpaque = true
                        border = JBUI.Borders.empty(2, 8)
                        background = if (isSelected) list.selectionBackground else list.background
                        foreground = if (isSelected) list.selectionForeground else list.foreground
                    }
                }
                .setItemChosenCallback { open(project, it) }
                .createPopup()
                .showCenteredInCurrentWindow(project)
        }
    }

    private fun create(project: Project) {
        val base = project.guessProjectDir() ?: return
        val answer = Messages.showYesNoDialog(
            project,
            "There are no open questions yet. Create ${OpenQuestionsEditorProvider.DEFAULT_PATH}?",
            "Open Questions",
            Messages.getQuestionIcon(),
        )
        if (answer != Messages.YES) return
        val file = WriteAction.compute<VirtualFile, java.io.IOException> {
            val docs = VfsUtil.createDirectoryIfMissing(base, OpenQuestionsEditorProvider.DEFAULT_PATH.substringBeforeLast('/'))
            val created = docs.createChildData(this, OpenQuestionsEditorProvider.FILE_NAME)
            VfsUtil.saveText(created, OpenQuestionsEditorProvider.TEMPLATE)
            created
        }
        open(project, file)
    }

    private fun open(project: Project, file: VirtualFile) {
        FileEditorManager.getInstance(project).openFile(file, true)
        FileEditorManager.getInstance(project).setSelectedEditor(file, OpenQuestionsEditorProvider.EDITOR_TYPE_ID)
    }
}

/**
 * The editor page and the Markdown tab share the IDE document: an edit in the page
 * replaces the document text in an undoable command — every unchanged question keeps its
 * exact text —, an edit of the text is read back (debounced). Opening a file reads it
 * unchanged, so it is never marked modified until the user edits it. The elements a
 * question can name come from the Markdown files next to the open questions file
 * (`docs/`): use cases, requirements, glossary and entity model.
 */
private class OpenQuestionsFileEditor(
    private val project: Project,
    private val file: VirtualFile,
) : UserDataHolderBase(), FileEditor {

    private val document: Document? = FileDocumentManager.getInstance().getDocument(file)

    private val readOnly = document == null || !document.isWritable

    private val browser = JBCefBrowser.createBuilder().build()

    private val query = JBCefJSQuery.create(browser as JBCefBrowserBase)

    private val textAlarm = Alarm(Alarm.ThreadToUse.SWING_THREAD, this)

    private val filesAlarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, this)

    private val gson = Gson()

    private val component: JComponent

    /** The text the page shows, so neither side echoes a change back to its origin. */
    private var syncedText: String? = null

    private var applyingPageEdit = false

    init {
        Disposer.register(this, browser)
        Disposer.register(this, query)
        val html = javaClass.getResource(EDITOR_PAGE)?.readText()
        component = if (html == null) {
            JBLabel("The open questions editor is missing from the plugin distribution.").apply {
                border = JBUI.Borders.empty(8)
            }
        } else {
            query.addHandler { message ->
                ApplicationManager.getApplication().invokeLater({ onMessage(message) }) { browser.isDisposed }
                null
            }
            val bridge = "window.aiupOpenQuestionsSend = function(message) { ${query.inject("message")} };"
            browser.loadHTML(html.replace(BRIDGE_PLACEHOLDER, bridge))
            browser.component
        }
        document?.addDocumentListener(object : DocumentListener {
            override fun documentChanged(event: DocumentEvent) {
                if (applyingPageEdit) return
                textAlarm.cancelAllRequests()
                textAlarm.addRequest(::pushDocument, TEXT_SYNC_DELAY_MS)
            }
        }, this)
        OpenQuestionsEditorProvider.addLayoutListener({ layout ->
            ApplicationManager.getApplication().invokeLater({
                if (syncedText == null) return@invokeLater
                send(JsonObject().apply {
                    addProperty("type", "setLayout")
                    addProperty("layout", layout)
                })
            }) { browser.isDisposed }
        }, this)
        project.messageBus.connect(this).subscribe(VirtualFileManager.VFS_CHANGES, object : BulkFileListener {
            override fun after(events: List<VFileEvent>) {
                val root = file.parent ?: return
                if (events.any { event -> event.path.endsWith(".md", ignoreCase = true) && event.path.startsWith(root.path + "/") && event.path != file.path }) {
                    filesAlarm.cancelAllRequests()
                    filesAlarm.addRequest(::pushFiles, FILES_SYNC_DELAY_MS)
                }
            }
        })
    }

    private fun onMessage(message: String) {
        val json = runCatching { JsonParser.parseString(message).asJsonObject }.getOrNull() ?: return
        when (json.get("type")?.asString) {
            "ready" -> ApplicationManager.getApplication().executeOnPooledThread {
                val files = specFiles()
                val user = userName()
                ApplicationManager.getApplication().invokeLater({
                    syncedText = document?.text.orEmpty()
                    val init = JsonObject().apply {
                        addProperty("type", "init")
                        addProperty("text", syncedText)
                        addProperty("readOnly", readOnly)
                        addProperty("user", user)
                        add("files", gson.toJsonTree(files))
                        addProperty("layout", OpenQuestionsEditorProvider.layout())
                        add("theme", gson.toJsonTree(theme()))
                    }
                    send(init)
                }) { browser.isDisposed }
            }

            "changed" -> applyPageEdit(json.get("text").asString)
            "open" -> openLocation(json.get("path").asString, json.get("line").asInt)
            "layout" -> OpenQuestionsEditorProvider.setLayout(json.get("layout").asString)
            "openAsText" -> FileEditorManager.getInstance(project).setSelectedEditor(file, TEXT_EDITOR_TYPE_ID)
        }
    }

    private data class SpecFile(val path: String, val text: String)

    /** The Markdown files next to the open questions file; unsaved documents win over the disk. */
    private fun specFiles(): List<SpecFile> = runReadActionBlocking {
        val root = file.parent ?: return@runReadActionBlocking emptyList()
        val files = mutableListOf<SpecFile>()
        VfsUtilCore.visitChildrenRecursively(root, object : VirtualFileVisitor<Unit>() {
            override fun visitFile(candidate: VirtualFile): Boolean {
                if (candidate.isDirectory) return candidate.name !in SKIPPED_DIRECTORIES
                if (candidate.extension.equals("md", ignoreCase = true) && candidate != file) {
                    val text = FileDocumentManager.getInstance().getCachedDocument(candidate)?.text
                        ?: runCatching { VfsUtilCore.loadText(candidate) }.getOrNull()
                    if (text != null) files += SpecFile(candidate.url, text)
                }
                return true
            }
        })
        files
    }

    private fun pushFiles() {
        val files = specFiles()
        ApplicationManager.getApplication().invokeLater({
            if (syncedText == null) return@invokeLater
            send(JsonObject().apply {
                addProperty("type", "setFiles")
                add("files", gson.toJsonTree(files))
            })
        }) { browser.isDisposed }
    }

    /** UC-059 A6: opens the file of the element at its line. */
    private fun openLocation(url: String, line: Int) {
        val target = VirtualFileManager.getInstance().findFileByUrl(url) ?: run {
            NotificationGroupManager.getInstance().getNotificationGroup(NOTIFICATION_GROUP)
                .createNotification("The file of the element no longer exists.", NotificationType.WARNING)
                .notify(project)
            return
        }
        OpenFileDescriptor(project, target, maxOf(0, line), 0).navigate(true)
    }

    /** UC-059 A1 / UC-060: the person who raises or answers — Git's user.name, else the account name. */
    private fun userName(): String {
        val directory = file.parent?.toNioPath()?.toFile()
        val git = runCatching {
            val output = ExecUtil.execAndGetOutput(
                GeneralCommandLine("git", "config", "user.name").withWorkDirectory(directory),
                3000,
            )
            if (output.exitCode == 0) output.stdout.trim() else ""
        }.getOrDefault("")
        return git.ifEmpty { System.getProperty("user.name").orEmpty() }
    }

    /** The colours and font of the IDE theme, as the --oq-* variables of the page's stylesheet. */
    private fun theme(): Map<String, String> {
        val font = UIUtil.getLabelFont()
        return mapOf(
            "--oq-bg" to css(UIUtil.getPanelBackground()),
            "--oq-fg" to css(UIUtil.getLabelForeground()),
            "--oq-muted" to css(UIUtil.getContextHelpForeground()),
            "--oq-border" to css(JBColor.border()),
            "--oq-input-bg" to css(UIUtil.getTextFieldBackground()),
            "--oq-input-fg" to css(UIUtil.getTextFieldForeground()),
            "--oq-input-border" to css(JBColor.border()),
            "--oq-focus" to css(JBUI.CurrentTheme.Focus.focusColor()),
            "--oq-accent" to css(JBUI.CurrentTheme.Button.defaultButtonColorStart()),
            "--oq-accent-fg" to css(JBUI.CurrentTheme.Button.defaultButtonForeground()),
            "--oq-secondary-bg" to css(JBUI.CurrentTheme.Button.buttonColorStart()),
            "--oq-secondary-fg" to css(UIUtil.getLabelForeground()),
            "--oq-hover" to css(JBUI.CurrentTheme.List.Hover.background(true)),
            "--oq-selected" to css(JBUI.CurrentTheme.List.Selection.background(false)),
            "--oq-error" to css(JBUI.CurrentTheme.Label.errorForeground()),
            "--oq-warning" to css(JBUI.CurrentTheme.Label.warningForeground()),
            "--oq-font" to "'${font.family}', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
            "--oq-font-size" to "${font.size}px",
        )
    }

    private fun css(color: Color): String = "rgba(${color.red}, ${color.green}, ${color.blue}, ${color.alpha / 255.0})"

    private fun applyPageEdit(text: String) {
        val document = document ?: return
        syncedText = text
        if (!document.isWritable || document.text == text) return
        WriteCommandAction.runWriteCommandAction(project, "Edit Open Questions", null, {
            applyingPageEdit = true
            try {
                document.setText(text)
            } finally {
                applyingPageEdit = false
            }
        })
    }

    private fun pushDocument() {
        val text = document?.text ?: return
        // before the page is ready it reads the document itself
        if (syncedText == null || text == syncedText) return
        syncedText = text
        send(JsonObject().apply {
            addProperty("type", "setText")
            addProperty("text", text)
        })
    }

    private fun send(message: JsonObject) {
        if (browser.isDisposed) return
        browser.cefBrowser.executeJavaScript(
            "window.aiupOpenQuestions.receive(${jsonForScript(gson.toJson(message))});",
            browser.cefBrowser.url,
            0,
        )
    }

    override fun getComponent(): JComponent = component

    override fun getPreferredFocusedComponent(): JComponent = component

    override fun getName(): String = "Questions"

    override fun setState(state: FileEditorState) = Unit

    override fun isModified(): Boolean = false

    override fun isValid(): Boolean = file.isValid

    override fun addPropertyChangeListener(listener: PropertyChangeListener) = Unit

    override fun removePropertyChangeListener(listener: PropertyChangeListener) = Unit

    override fun getFile(): VirtualFile = file

    override fun dispose() = Unit

    private companion object {
        const val EDITOR_PAGE = "/bpmn-editor/open-questions.html"
        const val BRIDGE_PLACEHOLDER = "/*AIUP_BRIDGE*/"
        const val NOTIFICATION_GROUP = "AI Unified Process"
        const val TEXT_EDITOR_TYPE_ID = "text-editor"
        const val TEXT_SYNC_DELAY_MS = 300
        const val FILES_SYNC_DELAY_MS = 1000
        val SKIPPED_DIRECTORIES = setOf("node_modules", "target", "build", "dist", "out", ".git")
    }
}

/**
 * JSON as a JavaScript expression in an executed script: `<` cannot close a script
 * element, and the line separators JavaScript sources before ES2019 reject are escaped.
 */
internal fun jsonForScript(json: String): String =
    json.replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
