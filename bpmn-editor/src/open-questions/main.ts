import './editor.css';
import { Inbound, OpenQuestionsEditor } from './openQuestionsView';

/*
 * The open questions editor page of the plugin: the view shared with the VS Code
 * extension (webview/openQuestionsView.ts there), with messages travelling as JSON.
 *
 * Bridge: the IDE calls window.aiupOpenQuestions.receive(message) with the inbound
 * messages of the view; the page answers through window.aiupOpenQuestionsSend (injected
 * by the IDE) with the outbound messages as JSON strings.
 */

declare global {
  interface Window {
    aiupOpenQuestionsSend?: (message: string) => void;
    aiupOpenQuestions: { receive(message: Inbound): void };
  }
}

const editor = new OpenQuestionsEditor(document.getElementById('root')!, {
  send: (message) => window.aiupOpenQuestionsSend?.(JSON.stringify(message)),
});
window.aiupOpenQuestions = { receive: (message) => editor.receive(message) };
editor.start();
