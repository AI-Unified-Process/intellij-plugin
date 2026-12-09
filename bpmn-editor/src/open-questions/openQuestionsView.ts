/*
 * The open questions editor of the AI Unified Process Studio (UC-059 / UC-060) for the
 * IDE: a table of the questions with filters next to a detail editor of the selected
 * one. The text document holds the Markdown; every edit writes the whole file through
 * `OpenQuestionsDocument.write`, which keeps every unchanged question exactly as it was
 * read. The text editor of the IDE is the studio's "Markdown" tab.
 *
 * Shared by the VS Code extension (webview/openQuestionsEditor.ts) and the IntelliJ
 * plugin (bpmn-editor/src/open-questions/), which differ only in how messages travel.
 * Keep the copies identical.
 *
 * The table and the detail editor sit side by side or stacked; the choice is the IDE's, remembered for
 * every open questions editor, so it arrives with init and as setLayout and leaves as layout.
 *
 * Messages in: init {text, readOnly, user, files, layout?, theme?}, setText {text}, setFiles {files},
 * setLayout {layout}.
 * Messages out: ready, changed {text}, open {path, line}, openAsText, layout {layout}.
 */
import {
  answerable,
  answered,
  answerLines,
  answerParagraph,
  blockingErrors,
  columnOrder,
  CONFIRMED,
  counts,
  DEFAULT_FILTER,
  defaultOrder,
  describeProblem,
  editorTransitions,
  Errors,
  FieldKey,
  Filter,
  isValidElement,
  knownPeople,
  matches,
  matchName,
  nextId,
  OpenQuestion,
  OpenQuestionsDocument,
  Problem,
  raisedQuestion,
  SortColumn,
  SpecFile,
  SpecificationElements,
  Status,
  STATUSES,
  today,
  validate,
  withStatus,
} from './openQuestionsModel';

export type Inbound =
  | {
      type: 'init';
      text: string;
      readOnly: boolean;
      user: string;
      files: SpecFile[];
      layout?: Layout;
      theme?: Record<string, string>;
    }
  | { type: 'setText'; text: string }
  | { type: 'setFiles'; files: SpecFile[] }
  | { type: 'setLayout'; layout: Layout };

export type Outbound =
  | { type: 'ready' }
  | { type: 'changed'; text: string }
  | { type: 'open'; path: string; line: number }
  | { type: 'openAsText' }
  | { type: 'layout'; layout: Layout };

/** The detail editor next to the table, or below it. */
export type Layout = 'horizontal' | 'vertical';

export interface Host {
  send(message: Outbound): void;
}

const SEND_DELAY_MS = 250;

const COLUMNS: { key: SortColumn; label: string }[] = [
  { key: 'id', label: 'ID' },
  { key: 'element', label: 'Element' },
  { key: 'question', label: 'Question' },
  { key: 'blocking', label: 'Blocking' },
  { key: 'status', label: 'Status' },
  { key: 'raisedBy', label: 'Raised by' },
  { key: 'assignedTo', label: 'Assigned to' },
];

/**
 * The column widths in pixels; the question column takes the rest until the user drags a column edge,
 * then every column keeps its width and the table scrolls sideways when it is wider than the list.
 */
const DEFAULT_WIDTHS: Partial<Record<SortColumn, number>> = {
  id: 80,
  element: 200,
  blocking: 80,
  status: 100,
  raisedBy: 170,
  assignedTo: 120,
};
const MIN_WIDTH = 40;
/** The least the question column gets of the default widths: the list scrolls sideways before it gets less. */
const MIN_QUESTION_WIDTH = 240;
const WIDTHS_KEY = 'aiup.openQuestions.columnWidths';

function storedWidths(): Partial<Record<SortColumn, number>> | undefined {
  try {
    const stored = JSON.parse(window.localStorage.getItem(WIDTHS_KEY) ?? 'null');
    return stored && COLUMNS.every((column) => typeof stored[column.key] === 'number') ? stored : undefined;
  } catch {
    return undefined;
  }
}

function storeWidths(widths: Partial<Record<SortColumn, number>> | undefined): void {
  try {
    if (widths) window.localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths));
    else window.localStorage.removeItem(WIDTHS_KEY);
  } catch {
    // no storage in this page: the widths last as long as the editor
  }
}

type Attributes = Record<string, string | boolean | number | undefined | ((event: Event) => void)>;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: (Node | string | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') element.addEventListener(name.substring(2), value);
    else if (name === 'value') (element as HTMLInputElement).value = String(value);
    else if (name === 'checked') (element as HTMLInputElement).checked = Boolean(value);
    else element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) if (child !== undefined && child !== false) element.append(child);
  return element;
}

export class OpenQuestionsEditor {
  private document = OpenQuestionsDocument.empty();
  private questions: OpenQuestion[] = [];
  /** The questions as first read from the file, to tell edits from errors that were already there (BR-005). */
  private readonly saved = new Map<string, OpenQuestion>();
  /** UC-060: questions answered in this editor may go from Open to Answered. */
  private readonly answeredHere = new Set<string>();
  private elements = SpecificationElements.none();
  private filter: Filter = { ...DEFAULT_FILTER, statuses: [...DEFAULT_FILTER.statuses] };
  private sort: { column: SortColumn; ascending: boolean } | undefined;
  /** Every column's width once the user resized one, else undefined: the defaults. */
  private columnWidths = storedWidths();
  /** Set while a column edge is dragged, so the click that ends the drag does not sort. */
  private resizing = false;
  private selectedId: string | undefined;
  private readOnly = true;
  private layout: Layout = 'horizontal';
  private user = '';
  private lastText: string | undefined;
  private problems: Problem[] | undefined;
  private sendTimer: number | undefined;
  /** The question whose answer field is open (UC-060 step 5). */
  private answeringId: string | undefined;

  private readonly toolbar = h('div', { class: 'toolbar' });
  private readonly table = h('table', { class: 'questions' });
  private readonly detail = h('div', { class: 'detail' });
  private readonly main = h('div', { class: 'main' }, h('div', { class: 'list' }, this.table), this.detail);
  private readonly unreadable = h('div', { class: 'unreadable', hidden: true });

  constructor(
    private readonly root: HTMLElement,
    private readonly host: Host,
  ) {
    root.append(this.toolbar, this.main, this.unreadable);
    root.addEventListener('keydown', (event) => this.onKey(event));
  }

  start(): void {
    this.host.send({ type: 'ready' });
  }

  receive(message: Inbound): void {
    switch (message.type) {
      case 'init':
        this.readOnly = message.readOnly;
        this.applyLayout(message.layout ?? 'horizontal');
        this.user = message.user;
        if (message.theme) {
          for (const [name, value] of Object.entries(message.theme)) document.documentElement.style.setProperty(name, value);
        }
        this.elements = SpecificationElements.read(message.files);
        this.load(message.text, true);
        break;
      case 'setText':
        if (message.text !== this.lastText) this.load(message.text, false);
        break;
      case 'setLayout':
        this.applyLayout(message.layout);
        this.renderToolbar();
        break;
      case 'setFiles':
        this.elements = SpecificationElements.read(message.files);
        this.render();
        break;
    }
  }

  // -------------------------------------------------------------------------------------
  // Document
  // -------------------------------------------------------------------------------------

  private load(text: string, first: boolean): void {
    this.lastText = text;
    const result = OpenQuestionsDocument.parse(text);
    if (!result.ok) {
      // A7: never edit a file that is not read completely, nothing may get lost
      this.problems = result.problems;
      this.render();
      return;
    }
    this.problems = undefined;
    this.document = result.document;
    this.questions = result.document.questions();
    for (const question of this.questions) {
      if (first || !this.saved.has(question.id)) this.saved.set(question.id, question);
    }
    if (this.selectedId && !this.questions.some((question) => question.id === this.selectedId)) {
      this.selectedId = undefined;
    }
    this.render();
  }

  private update(question: OpenQuestion, options: { detail?: boolean } = {}): void {
    this.questions = this.questions.map((candidate) => (candidate.id === question.id ? question : candidate));
    this.changed();
    if (options.detail) this.renderDetail();
    else {
      this.refreshStatusControls();
      this.refreshValidation();
    }
    this.renderToolbar();
    this.renderTable();
  }

  private changed(): void {
    window.clearTimeout(this.sendTimer);
    this.sendTimer = window.setTimeout(() => this.flush(), SEND_DELAY_MS);
  }

  private flush(): void {
    window.clearTimeout(this.sendTimer);
    this.sendTimer = undefined;
    const text = this.document.write(this.questions);
    if (text === this.lastText) return;
    this.lastText = text;
    this.host.send({ type: 'changed', text });
  }

  private applyLayout(layout: Layout): void {
    this.layout = layout;
    this.main.classList.toggle('vertical', layout === 'vertical');
    this.main.classList.toggle('horizontal', layout === 'horizontal');
  }

  /** Side by side or stacked; the IDE remembers the choice for every open questions editor. */
  private layoutSwitch(): HTMLElement {
    const option = (layout: Layout, title: string, icon: string): HTMLButtonElement => {
      const active = this.layout === layout;
      const button = h('button', {
        class: `icon${active ? ' active' : ''}`,
        title,
        'aria-label': title,
        'aria-pressed': String(active),
        onclick: () => {
          if (this.layout === layout) return;
          this.applyLayout(layout);
          this.renderToolbar();
          this.host.send({ type: 'layout', layout });
        },
      });
      button.innerHTML = icon;
      return button;
    };
    return h(
      'span',
      { class: 'layout-switch', role: 'group', 'aria-label': 'Layout' },
      option('horizontal', 'Detail editor next to the table', LAYOUT_ICONS.horizontal),
      option('vertical', 'Detail editor below the table', LAYOUT_ICONS.vertical),
    );
  }

  private selected(): OpenQuestion | undefined {
    return this.questions.find((question) => question.id === this.selectedId);
  }

  private errors(question: OpenQuestion): Errors {
    return validate(question, this.saved.get(question.id)?.status, this.answeredHere.has(question.id));
  }

  private blocking(question: OpenQuestion): Errors {
    return blockingErrors(question, this.saved.get(question.id), this.answeredHere.has(question.id));
  }

  private people(): string[] {
    return knownPeople(this.questions, this.user);
  }

  private attribution(): string {
    return `${this.user || 'unknown'}, ${today()}`;
  }

  // -------------------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------------------

  /** UC-059 A1: a new question with the next id, raised by the user today, not blocking, Open. */
  private newQuestion(): void {
    if (this.readOnly) return;
    const question = raisedQuestion(nextId(this.questions), this.attribution(), this.filter.useCase);
    this.questions = [...this.questions, question];
    this.selectedId = question.id;
    this.changed();
    this.render();
    this.detail.querySelector<HTMLInputElement>('[data-field="question"]')?.focus();
  }

  private select(id: string): void {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.answeringId = undefined;
    this.renderTable();
    this.renderDetail();
  }

  /** BR-004 / A5: a status change; back to Open drops the answer and the reason after a confirmation. */
  private async changeStatus(question: OpenQuestion, status: Status): Promise<void> {
    if (status === question.status) return;
    if (status === 'Open' && (question.answer.trim() || question.withdrawn.trim())) {
      const confirmed = await this.confirm(
        'Reopen the question?',
        'Reopening removes the reason it was withdrawn and its answer with Answered by. Only the Git history keeps them.',
        'Reopen',
      );
      if (!confirmed) {
        this.renderDetail();
        return;
      }
    }
    if (status === 'Open') this.answeredHere.delete(question.id);
    this.update(withStatus(question, status), { detail: true });
  }

  /** UC-060 step 5 / A2: opens the answer field; an answer there already is replaced only after a confirmation. */
  private async startAnswer(question: OpenQuestion): Promise<void> {
    if (question.answer.trim() && !(await this.confirmReplace(question))) return;
    this.answeringId = question.id;
    this.renderDetail();
    this.detail.querySelector<HTMLTextAreaElement>('[data-field="answer"]')?.focus();
  }

  /** UC-060 A1: confirms the default the question assumed. */
  private async confirmAssumption(question: OpenQuestion): Promise<void> {
    if (question.answer.trim() && !(await this.confirmReplace(question))) return;
    this.answeredHere.add(question.id);
    this.answeringId = undefined;
    this.update(answered(question, CONFIRMED, this.attribution()), { detail: true });
  }

  private confirmReplace(question: OpenQuestion): Promise<boolean> {
    return this.confirm(
      'Replace the answer?',
      `The question already has an answer${question.answeredBy ? ` by ${question.answeredBy}` : ''}:\n\n${question.answer}`,
      'Replace',
    );
  }

  private open(element: string): void {
    const location = this.elements.locate(element);
    if (!location) return;
    this.flush();
    this.host.send({ type: 'open', path: location.path, line: location.line });
  }

  private onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest('.detail, .toolbar, .dialog')) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = this.visibleQuestions();
    if (rows.length === 0) return;
    const index = rows.findIndex((question) => question.id === this.selectedId);
    const next = event.key === 'ArrowDown' ? Math.min(rows.length - 1, index + 1) : Math.max(0, index - 1);
    this.select(rows[next].id);
    this.table.querySelector('tr.selected')?.scrollIntoView({ block: 'nearest' });
    event.preventDefault();
  }

  /** An in-page confirmation; the IDE's embedded browsers must not open modal browser dialogs. */
  private confirm(title: string, text: string, action: string): Promise<boolean> {
    return new Promise((resolve) => {
      const close = (result: boolean): void => {
        overlay.remove();
        resolve(result);
      };
      const overlay = h(
        'div',
        { class: 'overlay' },
        h(
          'div',
          { class: 'dialog', role: 'dialog' },
          h('h3', {}, title),
          h('p', {}, text),
          h(
            'div',
            { class: 'buttons' },
            h('button', { class: 'secondary', onclick: () => close(false) }, 'Cancel'),
            h('button', { class: 'primary', onclick: () => close(true) }, action),
          ),
        ),
      );
      overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') close(false);
      });
      this.root.append(overlay);
      overlay.querySelector<HTMLButtonElement>('.primary')?.focus();
    });
  }

  // -------------------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------------------

  private render(): void {
    const broken = this.problems !== undefined;
    this.main.hidden = broken;
    this.toolbar.hidden = broken;
    this.unreadable.hidden = !broken;
    if (broken) {
      this.renderUnreadable();
      return;
    }
    this.renderToolbar();
    this.renderTable();
    this.renderDetail();
  }

  /** A7: the sections that cannot be read, and the way to the text editor. */
  private renderUnreadable(): void {
    this.unreadable.replaceChildren(
      h('h2', {}, 'This file cannot be read as open questions'),
      h(
        'p',
        {},
        'The editor only opens a file it reads completely, so that nothing gets lost. Fix these sections in the text editor; the editor shows the questions again as soon as they can be read.',
      ),
      h('ul', {}, ...(this.problems ?? []).map((problem) => h('li', {}, describeProblem(problem)))),
      h('button', { class: 'primary', onclick: () => this.host.send({ type: 'openAsText' }) }, 'Open in Text Editor'),
    );
  }

  private renderToolbar(): void {
    const { open, blocking } = counts(this.questions);
    const invalid = this.questions.filter((question) => Object.keys(this.blocking(question)).length > 0).length;
    const statusChip = (status: Status | 'All'): HTMLButtonElement => {
      const all = status === 'All';
      const active = all ? this.filter.statuses.length === 0 : this.filter.statuses.includes(status as Status);
      return h(
        'button',
        {
          class: `chip${active ? ' active' : ''}`,
          'aria-pressed': String(active),
          onclick: () => {
            if (all) this.filter.statuses = [];
            else if (active) this.filter.statuses = this.filter.statuses.filter((s) => s !== status);
            else this.filter.statuses = [...this.filter.statuses, status as Status];
            this.renderToolbar();
            this.renderTable();
          },
        },
        status,
      );
    };
    const people = this.people();
    const assigned = h(
      'select',
      {
        title: 'Assigned to',
        onchange: (event) => {
          this.filter.assignedTo = (event.target as HTMLSelectElement).value;
          this.renderTable();
        },
      },
      h('option', { value: '' }, 'Anyone'),
      this.user && h('option', { value: this.user }, `Me (${this.user})`),
      ...people.filter((name) => name !== this.user).map((name) => h('option', { value: name }, name)),
    );
    assigned.value = this.filter.assignedTo;
    const blockingFilter = h(
      'select',
      {
        title: 'Blocking',
        onchange: (event) => {
          this.filter.blocking = (event.target as HTMLSelectElement).value as Filter['blocking'];
          this.renderTable();
        },
      },
      h('option', { value: 'all' }, 'Blocking: any'),
      h('option', { value: 'yes' }, 'Blocking only'),
      h('option', { value: 'no' }, 'Not blocking'),
    );
    blockingFilter.value = this.filter.blocking;
    const useCase = h(
      'select',
      {
        title: 'Element: the questions of a use case, its parts and the requirements it links',
        onchange: (event) => {
          this.filter.useCase = (event.target as HTMLSelectElement).value;
          this.renderTable();
        },
      },
      h('option', { value: '' }, 'All elements'),
      ...[...this.elements.useCaseIds]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((id) => h('option', { value: id }, this.elements.display(id))),
    );
    useCase.value = this.filter.useCase;
    const search = h('input', {
      type: 'search',
      placeholder: 'Search question, description, answer',
      value: this.filter.search,
      oninput: (event) => {
        this.filter.search = (event.target as HTMLInputElement).value;
        this.renderTable();
      },
    });
    const focused = document.activeElement === this.toolbar.querySelector('input[type="search"]');
    this.toolbar.replaceChildren(
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'title' }, 'Open Questions'),
        h('span', { class: 'counts' }, `${open} open`, blocking > 0 && h('span', { class: 'blocking' }, ` · ${blocking} blocking`)),
        invalid > 0 && h('span', { class: 'invalid-count', title: 'The skills may not read these questions reliably.' }, `${invalid} with errors`),
        this.readOnly && h('span', { class: 'readonly' }, 'Read-only'),
        h('span', { class: 'spacer' }),
        this.layoutSwitch(),
        !this.readOnly && h('button', { class: 'primary', onclick: () => this.newQuestion() }, 'New Question'),
      ),
      h(
        'div',
        { class: 'row filters' },
        h('span', { class: 'chips' }, ...STATUSES.map(statusChip), statusChip('All')),
        blockingFilter,
        useCase,
        assigned,
        search,
      ),
    );
    if (focused) {
      const input = this.toolbar.querySelector<HTMLInputElement>('input[type="search"]')!;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  /** BR-003: the questions the filters let through, and the selected one even if they do not. */
  private visibleQuestions(): OpenQuestion[] {
    const order = this.sort ? columnOrder(this.sort.column, this.sort.ascending) : defaultOrder;
    return this.questions
      .filter((question) => question.id === this.selectedId || matches(question, this.filter, this.elements))
      .sort(order);
  }

  private renderTable(): void {
    const header = h(
      'tr',
      {},
      ...COLUMNS.map((column) => {
        const sorted = this.sort?.column === column.key;
        const arrow = sorted ? (this.sort!.ascending ? ' ▲' : ' ▼') : '';
        return h(
          'th',
          {
            class: `col-${column.key}`,
            title: 'Sort ascending, descending, or back to the default order',
            onclick: () => {
              if (this.resizing) return;
              // BR-003: the third click returns to the default order
              if (!sorted) this.sort = { column: column.key, ascending: true };
              else if (this.sort!.ascending) this.sort = { column: column.key, ascending: false };
              else this.sort = undefined;
              this.renderTable();
            },
          },
          h('span', { class: 'label' }, column.label + arrow),
          h('span', {
            class: 'resize-handle',
            title: 'Drag to resize the column, double-click for the default widths',
            onmousedown: (event) => this.startResize(event as MouseEvent, column.key),
            ondblclick: (event) => {
              event.stopPropagation();
              this.columnWidths = undefined;
              storeWidths(undefined);
              this.renderTable();
            },
          }),
        );
      }),
    );
    const rows = this.visibleQuestions().map((question) => {
      const errors = this.errors(question);
      const messages = Object.entries(errors).map(([key, message]) => `${FIELD_LABELS[key as FieldKey]}: ${message}`);
      return h(
        'tr',
        {
          class: [
            question.id === this.selectedId ? 'selected' : '',
            messages.length > 0 ? 'invalid' : '',
            `status-${question.status.toLowerCase()}`,
          ].join(' '),
          title: messages.join('\n') || undefined,
          onclick: () => this.select(question.id),
        },
        h('td', { class: 'col-id' }, messages.length > 0 ? h('span', { class: 'error-dot' }, '●') : '', question.id),
        h(
          'td',
          { class: 'col-element', title: [question.element, this.elements.display(question.element)].filter(Boolean).join('\n') },
          question.element,
        ),
        h('td', { class: 'col-question' }, question.question),
        h('td', { class: 'col-blocking' }, question.blocking ? h('span', { class: 'badge blocking' }, 'Yes') : 'No'),
        h('td', { class: 'col-status' }, h('span', { class: `badge status ${question.status.toLowerCase()}` }, question.status)),
        h('td', { class: 'col-raisedBy', title: question.raisedBy }, question.raisedBy),
        h('td', { class: 'col-assignedTo', title: question.assignedTo }, question.assignedTo),
      );
    });
    const empty =
      this.questions.length === 0
        ? h('tr', {}, h('td', { class: 'empty', colspan: COLUMNS.length }, 'There are no open questions.'))
        : rows.length === 0
          ? h('tr', {}, h('td', { class: 'empty', colspan: COLUMNS.length }, 'No question matches the filters.'))
          : undefined;
    this.table.replaceChildren(this.columnGroup(), h('thead', {}, header), h('tbody', { tabindex: 0 }, ...rows, empty));
  }

  /** The column widths: the table lays out by them, not by the length of the cells. */
  private columnGroup(): HTMLTableColElement {
    const widths = this.columnWidths ?? DEFAULT_WIDTHS;
    const fixed = COLUMNS.reduce((sum, column) => sum + (widths[column.key] ?? 0), 0);
    this.table.style.width = this.columnWidths ? `${fixed}px` : '';
    this.table.style.minWidth = this.columnWidths ? '' : `${fixed + MIN_QUESTION_WIDTH}px`;
    return h(
      'colgroup',
      {},
      ...COLUMNS.map((column) => {
        const col = h('col', { 'data-column': column.key });
        const width = widths[column.key];
        if (width !== undefined) col.style.width = `${width}px`;
        return col;
      }),
    );
  }

  private startResize(event: MouseEvent, key: SortColumn): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    // from now on every column keeps the width it has
    const headers = Array.from(this.table.querySelectorAll<HTMLTableCellElement>('thead th'));
    const widths: Partial<Record<SortColumn, number>> = {};
    COLUMNS.forEach((column, index) => (widths[column.key] = Math.round(headers[index].getBoundingClientRect().width)));
    this.columnWidths = widths;
    const columns = this.columnGroup();
    this.table.querySelector('colgroup')!.replaceWith(columns);
    const col = columns.querySelector<HTMLTableColElement>(`col[data-column="${key}"]`)!;
    const startX = event.clientX;
    const startWidth = widths[key]!;
    this.resizing = true;
    document.body.classList.add('resizing-column');
    const move = (moved: MouseEvent) => {
      widths[key] = Math.max(MIN_WIDTH, Math.round(startWidth + moved.clientX - startX));
      col.style.width = `${widths[key]}px`;
      this.table.style.width = `${COLUMNS.reduce((sum, column) => sum + widths[column.key]!, 0)}px`;
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing-column');
      storeWidths(widths);
      // the click that follows the mouseup must not sort
      setTimeout(() => (this.resizing = false));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  private renderDetail(): void {
    const question = this.selected();
    if (!question) {
      this.detail.replaceChildren(h('div', { class: 'placeholder' }, 'Select a question in the table.'));
      return;
    }
    const readOnly = this.readOnly;
    const id = question.id;
    const current = (): OpenQuestion => this.questions.find((candidate) => candidate.id === id)!;
    const text = (field: 'question' | 'assumed' | 'description' | 'resolvedIn' | 'withdrawn', multiline: boolean, attributes: Attributes = {}) => {
      const handler = (event: Event): void => {
        let value = (event.target as HTMLInputElement).value;
        // the question is the heading of its section
        if (field === 'question') value = value.replace(/\s*[\r\n]+\s*/g, ' ');
        this.update({ ...current(), [field]: value });
      };
      const common = { 'data-field': field, value: question[field], disabled: readOnly, oninput: handler, ...attributes };
      return multiline ? h('textarea', { rows: 4, ...common }) : h('input', { type: 'text', ...common });
    };
    // a text area that grows with its text, so the whole text is visible
    const area = (field: 'question' | 'assumed' | 'description', attributes: Attributes = {}): HTMLTextAreaElement => {
      const control = text(field, true, { 'data-autogrow': true, ...attributes }) as HTMLTextAreaElement;
      control.addEventListener('input', () => fitToText(control));
      return control;
    };
    const questionArea = area('question', { rows: 2, placeholder: 'The question in one line' });
    // the question is one line: Enter does not break it
    questionArea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') event.preventDefault();
    });

    // BR-007: the element with the elements of the specification offered
    const elementList = h(
      'datalist',
      { id: 'oq-elements' },
      ...this.elements.elements.map((element) => h('option', { value: element }, this.elements.display(element))),
    );
    const element = h('input', {
      type: 'text',
      list: 'oq-elements',
      'data-field': 'element',
      value: question.element,
      disabled: readOnly,
      oninput: (event) => {
        this.update({ ...current(), element: (event.target as HTMLInputElement).value });
        this.refreshElementHint();
      },
    });
    const openElement = h(
      'button',
      {
        class: 'secondary',
        'data-open-element': true,
        title: 'Open the element in the specification',
        onclick: () => this.open(current().element),
      },
      'Open',
    );

    // BR-014: the person who should answer
    const peopleList = h('datalist', { id: 'oq-people' }, ...this.people().map((name) => h('option', { value: name })));
    const assignedTo = h('input', {
      type: 'text',
      list: 'oq-people',
      value: question.assignedTo,
      disabled: readOnly,
      placeholder: 'Nobody',
      oninput: (event) => this.update({ ...current(), assignedTo: (event.target as HTMLInputElement).value.trim() }),
      onchange: (event) => {
        const input = event.target as HTMLInputElement;
        const name = matchName(input.value, this.people());
        input.value = name;
        this.update({ ...current(), assignedTo: name });
      },
    });

    const blocking = h('input', {
      type: 'checkbox',
      checked: question.blocking,
      disabled: readOnly,
      onchange: (event) => this.update({ ...current(), blocking: (event.target as HTMLInputElement).checked }),
    });

    const status = this.statusSelect(question);

    const statusFields: HTMLElement[] = [];
    if (question.status === 'Resolved') {
      statusFields.push(
        field('Resolved in', 'resolvedIn', text('resolvedIn', false, { list: 'oq-elements', placeholder: 'UC-003 BR-002' }), 'The elements of the specification that now hold the answer, comma-separated.'),
      );
    }
    if (question.status === 'Withdrawn') {
      statusFields.push(
        field('Withdrawn', 'withdrawn', text('withdrawn', true, { rows: 2 }), 'Why the question no longer applies; for a duplicate, the id of the other question.'),
      );
    }

    this.detail.replaceChildren(
      elementList,
      peopleList,
      this.detailHeader(question),
      field('Question', 'question', questionArea),
      field('Element', 'element', h('div', { class: 'with-button' }, element, openElement), undefined, h('div', { class: 'hint element-hint' })),
      h(
        'div',
        { class: 'pair' },
        field('Status', 'status', status),
        h('label', { class: 'field checkbox' }, blocking, h('span', {}, 'Blocking'), h('span', { class: 'help' }, 'The element cannot be implemented or tested without the answer.')),
      ),
      h(
        'div',
        { class: 'pair' },
        field('Raised by', 'raisedBy', h('input', { type: 'text', value: question.raisedBy, disabled: true })),
        field('Assigned to', undefined, assignedTo),
      ),
      field('Description', undefined, area('description', { rows: 8, placeholder: 'What the specification says, the readings seen, why it matters' })),
      field('Assumed', undefined, area('assumed', { rows: 4, placeholder: 'The reading the specification or the code uses until someone answers' })),
      ...statusFields,
      this.answerSection(question),
    );
    this.detail.querySelectorAll<HTMLTextAreaElement>('textarea[data-autogrow]').forEach(fitToText);
    this.refreshValidation();
    this.refreshElementHint();
  }

  private detailHeader(question: OpenQuestion): HTMLElement {
    return h(
      'div',
      { class: 'detail-header' },
      h('span', { class: 'id' }, question.id),
      h('span', { class: `badge status ${question.status.toLowerCase()}` }, question.status),
      question.blocking && h('span', { class: 'badge blocking' }, 'Blocking'),
    );
  }

  /** BR-004: the status and the changes the table allows. */
  private statusSelect(question: OpenQuestion): HTMLSelectElement {
    const id = question.id;
    const choices = [question.status, ...editorTransitions(question.status)];
    const status = h(
      'select',
      {
        'data-field': 'status',
        disabled: this.readOnly || choices.length === 1,
        onchange: (event) => {
          const current = this.questions.find((candidate) => candidate.id === id)!;
          void this.changeStatus(current, (event.target as HTMLSelectElement).value as Status);
        },
      },
      ...choices.map((choice) => h('option', { value: choice }, choice)),
    );
    status.value = question.status;
    return status;
  }

  /** Answering or Blocking changed the status or the badges without a new detail editor. */
  private refreshStatusControls(): void {
    const question = this.selected();
    if (!question) return;
    this.detail.querySelector('.detail-header')?.replaceWith(this.detailHeader(question));
    const select = this.detail.querySelector<HTMLSelectElement>('select[data-field="status"]');
    if (select && select !== document.activeElement && select.value !== question.status) {
      select.replaceWith(this.statusSelect(question));
    }
  }

  /** UC-060: the answer, the assumption above it, and answering. */
  private answerSection(question: OpenQuestion): HTMLElement {
    const section = h('section', { class: 'answer' }, h('h3', {}, 'Answer'));
    if (question.assumed.trim()) {
      section.append(h('div', { class: 'assumed' }, h('strong', {}, 'Assumed: '), question.assumed));
    }
    const canAnswer = !this.readOnly && answerable(question.status);
    if (this.answeringId === question.id && canAnswer) {
      const id = question.id;
      const area = h('textarea', {
        rows: 4,
        'data-field': 'answer',
        value: answerLines(question.answer),
        placeholder: 'The answer as given; one paragraph, inline formatting allowed',
        oninput: (event) => {
          const value = answerParagraph((event.target as HTMLTextAreaElement).value);
          const current = this.questions.find((candidate) => candidate.id === id)!;
          this.answeredHere.add(id);
          this.update(answered(current, value, this.attribution()));
          this.refreshAnsweredBy();
        },
        onblur: (event) => {
          // a paragraph break or a pasted block shows as the line it is saved as
          const area = event.target as HTMLTextAreaElement;
          const current = this.questions.find((candidate) => candidate.id === id);
          if (current) area.value = answerLines(current.answer);
        },
      });
      section.append(
        field('Answer', 'answer', area, 'One paragraph: line breaks are kept, lists, headings and quotes become plain lines.'),
        h('div', { class: 'answered-by' }, `Answered by: ${question.answeredBy}`),
      );
    } else if (question.answer.trim() || question.answeredBy.trim()) {
      section.append(
        h('div', { class: 'answer-text', 'data-field': 'answer' }, question.answer),
        h('div', { class: 'answered-by' }, `Answered by: ${question.answeredBy}`),
        h('div', { class: 'error', 'data-error': 'answer' }),
        h('div', { class: 'error', 'data-error': 'answeredBy' }),
      );
    } else {
      section.append(h('div', { class: 'placeholder small' }, 'Not answered yet.'), h('div', { class: 'error', 'data-error': 'answer' }));
    }
    if (canAnswer && this.answeringId !== question.id) {
      section.append(
        h(
          'div',
          { class: 'buttons' },
          h('button', { class: 'primary', onclick: () => void this.startAnswer(this.selected()!) }, question.answer.trim() ? 'Change Answer' : 'Answer'),
          question.assumed.trim() && h('button', { class: 'secondary', onclick: () => void this.confirmAssumption(this.selected()!) }, 'Confirm Assumption'),
        ),
      );
    }
    if (question.status === 'Answered') {
      section.append(
        h(
          'p',
          { class: 'hint' },
          'Next: put the answer into the specification — in the element\'s file or with /use-case-spec, /requirements or /entity-model — and then set the status to Resolved.',
        ),
      );
    }
    return section;
  }

  private refreshAnsweredBy(): void {
    const question = this.selected();
    const label = this.detail.querySelector('.answered-by');
    if (question && label) label.textContent = `Answered by: ${question.answeredBy}`;
  }

  /** A9: every invalid input is marked with its message. Errors already in the file are only warnings. */
  private refreshValidation(): void {
    const question = this.selected();
    if (!question) return;
    const errors = this.errors(question);
    const blocking = this.blocking(question);
    this.detail.querySelectorAll<HTMLElement>('[data-error]').forEach((slot) => {
      const key = slot.dataset.error as FieldKey;
      const message = errors[key];
      slot.textContent = message ?? '';
      slot.classList.toggle('inherited', message !== undefined && !(key in blocking));
      slot.hidden = message === undefined;
      slot.closest('.field')?.classList.toggle('invalid', message !== undefined);
    });
  }

  /** BR-007: an element in a valid form that the specification does not hold is only a warning. */
  private refreshElementHint(): void {
    const question = this.selected();
    const hint = this.detail.querySelector<HTMLElement>('.element-hint');
    const open = this.detail.querySelector<HTMLButtonElement>('[data-open-element]');
    if (!question || !hint || !open) return;
    const value = question.element.trim();
    const resolves = this.elements.resolves(value);
    open.disabled = !this.elements.locate(value);
    if (resolves) {
      hint.textContent = this.elements.labelOf(value);
      hint.className = 'hint element-hint';
    } else if (value && isValidElement(value) && this.elements.elements.length > 0) {
      hint.textContent = 'The specification holds no such element.';
      hint.className = 'hint element-hint warning';
    } else {
      hint.textContent = '';
      hint.className = 'hint element-hint';
    }
  }
}

/** Two panes side by side, and one above the other. */
const LAYOUT_ICONS: Record<Layout, string> = {
  horizontal:
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="none" stroke="currentColor"/><line x1="9.5" y1="2.5" x2="9.5" y2="13.5" stroke="currentColor"/></svg>',
  vertical:
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="none" stroke="currentColor"/><line x1="1.5" y1="8.5" x2="14.5" y2="8.5" stroke="currentColor"/></svg>',
};

const FIELD_LABELS: Record<FieldKey, string> = {
  question: 'Question',
  element: 'Element',
  raisedBy: 'Raised by',
  status: 'Status',
  answer: 'Answer',
  answeredBy: 'Answered by',
  resolvedIn: 'Resolved in',
  withdrawn: 'Withdrawn',
};

/** Grows a text area to its text, never below the height of its rows. */
function fitToText(area: HTMLTextAreaElement): void {
  // not laid out yet (a hidden pane): keep the height of its rows
  if (!area.isConnected || area.scrollHeight === 0) return;
  area.style.height = 'auto';
  area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
}

function field(label: string, key: FieldKey | undefined, control: HTMLElement, help?: string, extra?: HTMLElement): HTMLElement {
  return h(
    'div',
    { class: 'field' },
    h('label', {}, label),
    control,
    extra,
    help ? h('div', { class: 'help' }, help) : undefined,
    key ? h('div', { class: 'error', 'data-error': key, hidden: true }) : undefined,
  );
}
