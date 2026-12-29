/*
 * Copy of the VS Code extension's src/core/openQuestions.ts (aiup-navigator); keep the two identical.
 */
/*
 * The open questions file of the aiup-core skill `open-questions` (docs/open_questions.md),
 * ported from the AI Unified Process Studio (UC-059 / UC-060): reading and writing the
 * file, validating a question, the order and filters of the table, and the elements of
 * the specification a question can name.
 *
 * Self-contained on purpose — no imports — because the IntelliJ plugin bundles the same
 * file into its open questions editor (`bpmn-editor/src/open-questions/openQuestionsModel.ts`). Keep
 * the two copies identical.
 */

// ---------------------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------------------

export type Status = 'Open' | 'Answered' | 'Resolved' | 'Withdrawn';

export const STATUSES: readonly Status[] = ['Open', 'Answered', 'Resolved', 'Withdrawn'];

/**
 * One question (UC-059 BR-002). An optional field that is absent is the empty string.
 * Field lines the format does not know and text after the trailing fields are carried
 * along verbatim.
 */
export interface OpenQuestion {
  id: string;
  question: string;
  element: string;
  raisedBy: string;
  assignedTo: string;
  blocking: boolean;
  status: Status;
  assumed: string;
  description: string;
  answer: string;
  answeredBy: string;
  resolvedIn: string;
  withdrawn: string;
  extraFieldLines: string[];
  trailingText: string;
}

export function parseStatus(value: string): Status | undefined {
  const stripped = value.trim().toLowerCase();
  return STATUSES.find((status) => status.toLowerCase() === stripped);
}

/** UC-059 BR-004: the status changes the editor offers. Open → Answered is answering (UC-060). */
export function editorTransitions(status: Status): Status[] {
  switch (status) {
    case 'Open':
      return ['Withdrawn'];
    case 'Answered':
      return ['Resolved', 'Withdrawn', 'Open'];
    case 'Resolved':
      return [];
    case 'Withdrawn':
      return ['Open'];
  }
}

/** UC-060 BR-001: only Open and Answered questions can be answered. */
export function answerable(status: Status): boolean {
  return status === 'Open' || status === 'Answered';
}

export function statusRank(status: Status): number {
  return STATUSES.indexOf(status);
}

/** The numeric part of the id, 7 for `OQ-007`. */
export function idNumber(id: string): number {
  return Number.parseInt(id.substring(3), 10);
}

/** UC-059 A1: a new question raised by the given person — not blocking, Open. */
export function raisedQuestion(id: string, raisedBy: string, element = ''): OpenQuestion {
  return {
    id,
    question: '',
    element,
    raisedBy,
    assignedTo: '',
    blocking: false,
    status: 'Open',
    assumed: '',
    description: '',
    answer: '',
    answeredBy: '',
    resolvedIn: '',
    withdrawn: '',
    extraFieldLines: [],
    trailingText: '',
  };
}

/** BR-006: the highest id plus one, e.g. `OQ-008`. */
export function nextId(questions: readonly OpenQuestion[]): string {
  const highest = questions.reduce((max, question) => Math.max(max, idNumber(question.id)), 0);
  return `OQ-${String(highest + 1).padStart(3, '0')}`;
}

/**
 * UC-059 BR-004: the question with the new status. Back to Open drops Answer, Answered by
 * and Withdrawn; a withdrawn answered question keeps its answer; Resolved in and Withdrawn
 * only belong to their own status. Assumed stays in every status.
 */
export function withStatus(question: OpenQuestion, status: Status): OpenQuestion {
  const keepsAnswer = status !== 'Open';
  return {
    ...question,
    status,
    answer: keepsAnswer ? question.answer : '',
    answeredBy: keepsAnswer ? question.answeredBy : '',
    resolvedIn: status === 'Resolved' ? question.resolvedIn : '',
    withdrawn: status === 'Withdrawn' ? question.withdrawn : '',
  };
}

/** UC-060 step 6: answered by the given person — Answered, never Resolved (BR-003). */
export function answered(question: OpenQuestion, answer: string, answeredBy: string): OpenQuestion {
  return { ...question, status: 'Answered', answer, answeredBy, resolvedIn: '', withdrawn: '' };
}

export function sameQuestion(a: OpenQuestion, b: OpenQuestion): boolean {
  return (
    a.id === b.id &&
    a.question === b.question &&
    a.element === b.element &&
    a.raisedBy === b.raisedBy &&
    a.assignedTo === b.assignedTo &&
    a.blocking === b.blocking &&
    a.status === b.status &&
    a.assumed === b.assumed &&
    a.description === b.description &&
    a.answer === b.answer &&
    a.answeredBy === b.answeredBy &&
    a.resolvedIn === b.resolvedIn &&
    a.withdrawn === b.withdrawn &&
    a.trailingText === b.trailingText &&
    a.extraFieldLines.length === b.extraFieldLines.length &&
    a.extraFieldLines.every((line, index) => line === b.extraFieldLines[index])
  );
}

// ---------------------------------------------------------------------------------------
// Reading and writing the file (UC-059 BR-002)
// ---------------------------------------------------------------------------------------

/** UC-059 A2: the introduction of the template of the aiup-core skill `open-questions`. */
export const TEMPLATE = `# Open Questions

Questions about the specification that the specification does not answer yet. A question is \`Resolved\` only when
the answer is in the specification itself; **Resolved in** names where. Resolved and withdrawn questions stay as
history.
`;

export type ProblemReason = 'headingInvalid' | 'duplicateId' | 'statusMissing' | 'statusInvalid' | 'blockingInvalid';

/** A7: a section that cannot be read, with its 1-based line. */
export interface Problem {
  line: number;
  reason: ProblemReason;
  value: string;
}

export function describeProblem(problem: Problem): string {
  switch (problem.reason) {
    case 'headingInvalid':
      return `Line ${problem.line}: the heading "${problem.value}" has no id of the form "## OQ-001: <question>".`;
    case 'duplicateId':
      return `Line ${problem.line}: the id ${problem.value} is used twice.`;
    case 'statusMissing':
      return `Line ${problem.line}: ${problem.value} has no **Status:** line.`;
    case 'statusInvalid':
      return `Line ${problem.line}: the status "${problem.value}" is none of Open, Answered, Resolved, Withdrawn.`;
    case 'blockingInvalid':
      return `Line ${problem.line}: **Blocking:** is "${problem.value}", not Yes or No.`;
  }
}

/** BR-002: a question section; the id has three digits and may grow beyond. */
const HEADING = /^##[ \t]+(OQ-\d{3,}):(.*)$/;
/** Any level-two heading; one without an id is unreadable (A7). */
const SECTION_START = /^##[ \t]/;
/** A field line, e.g. `**Raised by:** /use-case-implement, 2026-10-29`. */
const FIELD = /^\*\*([^*:]+):\*\*[ \t]?(.*)$/;

const ELEMENT = 'Element';
const RAISED_BY = 'Raised by';
const ASSIGNED_TO = 'Assigned to';
const BLOCKING = 'Blocking';
const STATUS = 'Status';
const ASSUMED = 'Assumed';
const ANSWER = 'Answer';
const ANSWERED_BY = 'Answered by';
const RESOLVED_IN = 'Resolved in';
const WITHDRAWN = 'Withdrawn';
const LEADING_FIELDS = [ELEMENT, RAISED_BY, BLOCKING, STATUS, ASSIGNED_TO, ASSUMED];
const TRAILING_FIELDS = [ANSWER, ANSWERED_BY, RESOLVED_IN, WITHDRAWN];
/** BR-002: a field line ends with two spaces, a Markdown line break. */
const FIELD_LINE_END = '  \n';

interface Section {
  question: OpenQuestion;
  raw: string;
}

export type ParseResult = { ok: true; document: OpenQuestionsDocument } | { ok: false; problems: Problem[] };

const isBlank = (value: string): boolean => value.trim() === '';
const stripCarriageReturn = (line: string): string => (line.endsWith('\r') ? line.slice(0, -1) : line);

/**
 * The open questions file: the introduction before the first question and one section
 * per question with the exact text it was read from. A question the editor did not change
 * is written back exactly as it was read, line breaks included.
 */
export class OpenQuestionsDocument {
  private constructor(
    readonly preamble: string,
    private readonly sections: Map<string, Section>,
  ) {}

  /** UC-059 A2: no questions yet — they are written below the introduction of the template. */
  static empty(): OpenQuestionsDocument {
    return new OpenQuestionsDocument(TEMPLATE, new Map());
  }

  /** The questions in the order of the file. */
  questions(): OpenQuestion[] {
    return [...this.sections.values()].map((section) => section.question);
  }

  /**
   * Reads the questions with their fields (BR-002). An empty or blank text holds no
   * questions and gets the template's introduction (A2).
   */
  static parse(markdown: string): ParseResult {
    if (isBlank(markdown)) return { ok: true, document: OpenQuestionsDocument.empty() };
    const problems: Problem[] = [];
    const lines = markdown.split('\n');
    const starts: number[] = [];
    lines.forEach((line, index) => {
      if (SECTION_START.test(stripCarriageReturn(line))) starts.push(index);
    });
    const offsets: number[] = [];
    let offset = 0;
    for (const line of lines) {
      offsets.push(offset);
      offset += line.length + 1;
    }
    const preambleEnd = starts.length === 0 ? markdown.length : offsets[starts[0]];
    const sections = new Map<string, Section>();
    const seen = new Set<string>();
    starts.forEach((start, position) => {
      const hasNext = position + 1 < starts.length;
      const end = hasNext ? starts[position + 1] : lines.length;
      const raw = markdown.substring(offsets[start], hasNext ? offsets[end] : markdown.length);
      const heading = HEADING.exec(stripCarriageReturn(lines[start]));
      if (!heading) {
        problems.push({ line: start + 1, reason: 'headingInvalid', value: lines[start].trim() });
        return;
      }
      const id = heading[1];
      if (seen.has(id)) {
        problems.push({ line: start + 1, reason: 'duplicateId', value: id });
        return;
      }
      seen.add(id);
      const question = parseSection(id, heading[2].replace(/^[ \t]+/, '').trimEnd(), lines, start, end, problems);
      if (question) sections.set(id, { question, raw });
    });
    if (problems.length > 0) return { ok: false, problems };
    return { ok: true, document: new OpenQuestionsDocument(markdown.substring(0, preambleEnd), sections) };
  }

  /**
   * The Markdown of the given questions in the order of their ids (BR-002). A question
   * that equals its state as read is written exactly as it was read.
   */
  write(questions: readonly OpenQuestion[]): string {
    let markdown = this.preamble;
    const sorted = [...questions].sort((a, b) => idNumber(a.id) - idNumber(b.id));
    for (const question of sorted) {
      if (markdown.length > 0) {
        while (!markdown.endsWith('\n\n')) markdown += '\n';
      }
      const section = this.sections.get(question.id);
      markdown += section && sameQuestion(section.question, question) ? section.raw : formatQuestion(question);
    }
    return markdown;
  }
}

function parseSection(
  id: string,
  title: string,
  lines: string[],
  start: number,
  end: number,
  problems: Problem[],
): OpenQuestion | undefined {
  const reader = new SectionReader();
  for (let index = start + 1; index < end; index++) reader.read(stripCarriageReturn(lines[index]));
  const fields = reader.fields;
  const status = fields.get(STATUS);
  if (status === undefined) {
    problems.push({ line: start + 1, reason: 'statusMissing', value: id });
    return undefined;
  }
  const parsedStatus = parseStatus(status);
  if (!parsedStatus) {
    problems.push({ line: start + 1, reason: 'statusInvalid', value: status.trim() });
    return undefined;
  }
  const value = (label: string): string => (fields.get(label) ?? '').trimEnd();
  const blocking = value(BLOCKING).trim();
  if (blocking.toLowerCase() !== 'yes' && blocking.toLowerCase() !== 'no') {
    problems.push({ line: start + 1, reason: 'blockingInvalid', value: blocking });
    return undefined;
  }
  return {
    id,
    question: title,
    element: value(ELEMENT).trim(),
    raisedBy: value(RAISED_BY).trim(),
    assignedTo: value(ASSIGNED_TO).trim(),
    blocking: blocking.toLowerCase() === 'yes',
    status: parsedStatus,
    assumed: value(ASSUMED),
    description: reader.description.join('\n'),
    answer: value(ANSWER),
    answeredBy: value(ANSWERED_BY).trim(),
    resolvedIn: value(RESOLVED_IN).trim(),
    withdrawn: value(WITHDRAWN),
    extraFieldLines: reader.extraFieldLines,
    trailingText: reader.trailing.join('\n'),
  };
}

/** Reads the lines of one section into its fields, description and trailing text. */
class SectionReader {
  readonly fields = new Map<string, string>();
  readonly extraFieldLines: string[] = [];
  readonly description: string[] = [];
  readonly trailing: string[] = [];
  /** The field the next wrapped line continues; undefined after a blank line or text. */
  private current: string | undefined;
  private afterTrailingField = false;
  private inLeadingBlock = false;
  private blankSinceField = false;
  private pendingBlanks = 0;

  read(line: string): void {
    if (isBlank(line)) {
      this.blankSinceField = true;
      this.inLeadingBlock = false;
      this.pendingBlanks++;
      return;
    }
    const field = FIELD.exec(line);
    const label = field ? field[1].trim() : undefined;
    if (label !== undefined && (LEADING_FIELDS.includes(label) || TRAILING_FIELDS.includes(label))) {
      this.readField(label, field![2]);
    } else if (label !== undefined && this.inLeadingBlock) {
      // BR-002: a field the format does not know stays with the field lines
      this.extraFieldLines.push(line);
      this.current = undefined;
    } else if (this.current !== undefined && !this.blankSinceField && label === undefined) {
      // a field value wrapped over several lines
      this.fields.set(this.current, `${this.fields.get(this.current) ?? ''}\n${line}`);
    } else if (this.afterTrailingField) {
      // BR-002: text after the trailing fields that belongs to no field stays at the end
      this.addAfterPendingBlanks(this.trailing, line);
      this.current = undefined;
    } else {
      this.addAfterPendingBlanks(this.description, line);
      this.current = undefined;
      this.inLeadingBlock = false;
    }
  }

  private readField(label: string, value: string): void {
    this.fields.set(label, value);
    this.current = label;
    this.inLeadingBlock = LEADING_FIELDS.includes(label) && (this.inLeadingBlock || this.description.length === 0);
    this.afterTrailingField ||= TRAILING_FIELDS.includes(label);
    this.blankSinceField = false;
    this.pendingBlanks = 0;
  }

  /** Keeps the blank lines between two lines of text, not those before the first. */
  private addAfterPendingBlanks(target: string[], line: string): void {
    if (target.length > 0) for (let blank = 0; blank < this.pendingBlanks; blank++) target.push('');
    target.push(line);
    this.pendingBlanks = 0;
  }
}

/** BR-002: a question in the field order of the aiup-core skill. */
export function formatQuestion(question: OpenQuestion): string {
  let markdown = `## ${question.id}: ${question.question.trim()}\n\n`;
  const field = (label: string, value: string): string => `**${label}:** ${value}${FIELD_LINE_END}`;
  const optional = (label: string, value: string): string => (isBlank(value) ? '' : field(label, value.trim()));
  markdown += field(ELEMENT, question.element);
  markdown += field(RAISED_BY, question.raisedBy);
  markdown += field(BLOCKING, question.blocking ? 'Yes' : 'No');
  markdown += field(STATUS, question.status);
  // UC-059 BR-014: Assigned to follows Status, only written when set
  markdown += optional(ASSIGNED_TO, question.assignedTo);
  markdown += optional(ASSUMED, question.assumed);
  for (const line of question.extraFieldLines) markdown += `${line}\n`;
  const description = question.description.trim();
  if (description) markdown += `\n${description}\n`;
  const trailing =
    optional(ANSWER, question.answer) +
    optional(ANSWERED_BY, question.answeredBy) +
    optional(RESOLVED_IN, question.resolvedIn) +
    optional(WITHDRAWN, question.withdrawn);
  if (trailing) markdown += `\n${trailing}`;
  const trailingText = question.trailingText.trim();
  if (trailingText) markdown += `\n${trailingText}\n`;
  return markdown;
}

// ---------------------------------------------------------------------------------------
// Validation (UC-059 BR-005)
// ---------------------------------------------------------------------------------------

export type FieldKey = 'question' | 'element' | 'raisedBy' | 'status' | 'answer' | 'answeredBy' | 'resolvedIn' | 'withdrawn';

export type Errors = Partial<Record<FieldKey, string>>;

/** BR-002 / BR-005: a person or skill, a comma and an ISO date. */
export function isAttribution(value: string): boolean {
  const comma = value.lastIndexOf(',');
  if (comma <= 0 || isBlank(value.substring(0, comma))) return false;
  return isIsoDate(value.substring(comma + 1).trim());
}

/** BR-002: Answered by — attributions separated by semicolons, each with an optional remark in parentheses. */
export function isAttributionList(value: string): boolean {
  return value.split(';').every((attribution) => {
    const trimmed = attribution.trim();
    const open = trimmed.lastIndexOf('(');
    const withoutRemark = trimmed.endsWith(')') && open > trimmed.lastIndexOf(',') ? trimmed.substring(0, open) : trimmed;
    return isAttribution(withoutRemark);
  });
}

function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function today(): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const REQUIRED = 'Required.';

/**
 * BR-005: a one-line question, exactly one element in an allowed form (BR-007), Raised by
 * and Answered by as person or skill with an ISO date, the fields the status asks for, and
 * a status change the table of BR-004 allows. `base` is the status the question had when
 * it was read; `answeredHere` whether it was answered in the editor (UC-060).
 */
export function validate(question: OpenQuestion, base?: Status, answeredHere = false): Errors {
  const errors: Errors = {};
  if (isBlank(question.question)) errors.question = REQUIRED;
  else if (/[\r\n]/.test(question.question)) errors.question = 'The question must fit on one line.';
  if (isBlank(question.element)) errors.element = REQUIRED;
  else if (!isValidElement(question.element))
    errors.element = 'Name exactly one element: UC-003, UC-003 step 4, UC-003 A2, UC-003 BR-002, FR-014, Glossary: Loan or Entity: BOOK.isbn.';
  if (!isAttribution(question.raisedBy)) errors.raisedBy = 'A person or skill, a comma and an ISO date (P. Meier, 2026-10-27).';
  const from = base ?? question.status;
  if (
    question.status !== from &&
    !editorTransitions(from).includes(question.status) &&
    !(question.status === 'Answered' && answeredHere)
  ) {
    errors.status = `A question cannot change from ${from} to ${question.status}.`;
  }
  const hasAnswer = question.status === 'Answered' || question.status === 'Resolved';
  if (hasAnswer && isBlank(question.answer)) errors.answer = REQUIRED;
  if ((hasAnswer || !isBlank(question.answeredBy)) && !isAttributionList(question.answeredBy))
    errors.answeredBy = 'A person, a comma and an ISO date; several separated by semicolons.';
  if (question.status === 'Resolved' && isBlank(question.resolvedIn)) errors.resolvedIn = REQUIRED;
  if (question.status === 'Withdrawn' && isBlank(question.withdrawn)) errors.withdrawn = REQUIRED;
  return errors;
}

/** The input an error is about; the status fields with the status. */
function input(question: OpenQuestion, key: FieldKey): string {
  switch (key) {
    case 'question':
      return question.question;
    case 'element':
      return question.element;
    case 'raisedBy':
      return question.raisedBy;
    case 'answeredBy':
      return question.answeredBy;
    case 'answer':
      return `${question.status}\u0000${question.answer}`;
    case 'resolvedIn':
      return `${question.status}\u0000${question.resolvedIn}`;
    case 'withdrawn':
      return `${question.status}\u0000${question.withdrawn}`;
    case 'status':
      return question.status;
  }
}

/**
 * BR-005 / A9: the errors of a question that the editor reports as blocking. A question
 * read invalid and not changed since is only marked; of a changed one, an error read from
 * the file in an input the user left unchanged is only marked too. A new question must be
 * valid as a whole.
 */
export function blockingErrors(question: OpenQuestion, saved: OpenQuestion | undefined, answeredHere: boolean): Errors {
  if (saved && sameQuestion(question, saved)) return {};
  const errors = validate(question, saved?.status, answeredHere);
  if (!saved) return errors;
  const savedErrors = validate(saved);
  const blocking: Errors = {};
  for (const key of Object.keys(errors) as FieldKey[]) {
    if (!(key in savedErrors) || input(question, key) !== input(saved, key)) blocking[key] = errors[key];
  }
  return blocking;
}

// ---------------------------------------------------------------------------------------
// Answers (UC-060 BR-004)
// ---------------------------------------------------------------------------------------

const BLOCK_MARKER = /^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d{1,9}[.)]\s+)/;

/**
 * BR-004: the answer as one paragraph — every line break is a Markdown line break with two
 * trailing spaces, blank lines are dropped, and a heading, list item or quote loses its
 * marker and stays as a plain line.
 */
export function answerParagraph(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/\r\n|\r|\n/)
    .map((line) => stripHardBreak(stripBlockMarkers(line).trimEnd()))
    .filter((line) => !isBlank(line))
    .join(FIELD_LINE_END);
}

/** The answer as the answer field shows it: one line per line break. */
export function answerLines(paragraph: string): string {
  return paragraph.split(FIELD_LINE_END).join('\n');
}

function stripBlockMarkers(line: string): string {
  const heading = line.trimStart().startsWith('#');
  let stripped = line;
  let marked = false;
  let match = BLOCK_MARKER.exec(stripped);
  while (match) {
    marked = true;
    stripped = stripped.substring(match[0].length);
    match = BLOCK_MARKER.exec(stripped);
  }
  return marked && heading ? stripped.replace(/\s+#+$/, '') : stripped;
}

function stripHardBreak(line: string): string {
  return line.endsWith('\\') && !line.endsWith('\\\\') ? line.slice(0, -1).trimEnd() : line;
}

/** UC-060 A1: the answer that confirms the default the question assumed. */
export const CONFIRMED = 'Confirmed';

// ---------------------------------------------------------------------------------------
// Elements (UC-059 BR-007)
// ---------------------------------------------------------------------------------------

const USE_CASE_ID = '[SB]?UC-[A-Za-z0-9_-]+';
const USE_CASE_ELEMENT = new RegExp(`^(${USE_CASE_ID})(?: step \\d+| A\\d+| BR-\\d+)?$`);
const REQUIREMENT_ELEMENT = /^(?:FR|NFR|C)-\d+$/;
const GLOSSARY_ELEMENT = /^Glossary: (\S.*)$/;
const ENTITY_ELEMENT = /^Entity: ([^.\s]+)(?:\.(\S+))?$/;

/** BR-007: whether the element is in one of the allowed forms. */
export function isValidElement(element: string): boolean {
  const value = element.trim();
  return (
    USE_CASE_ELEMENT.test(value) || REQUIREMENT_ELEMENT.test(value) || GLOSSARY_ELEMENT.test(value) || ENTITY_ELEMENT.test(value)
  );
}

/** The use case the element names or belongs to. */
export function elementUseCaseId(element: string): string | undefined {
  return USE_CASE_ELEMENT.exec(element.trim())?.[1];
}

/** A file of the specification as the host hands it over: a workspace-relative path and its text. */
export interface SpecFile {
  path: string;
  text: string;
}

/** Where an element is written: a file and a 0-based line. */
export interface ElementLocation {
  path: string;
  line: number;
}

/**
 * The elements of the specification a question can name (BR-007): the use cases with
 * their steps, alternative flows and business rules, the requirements, the glossary terms
 * and the entities with their attributes, with what each stands for and where it is
 * written (A6).
 */
export class SpecificationElements {
  readonly elements: string[] = [];
  readonly labels = new Map<string, string>();
  readonly locations = new Map<string, ElementLocation>();
  /** BR-003: the requirements each use case links on its `**Requirements:**` line. */
  readonly requirementsByUseCase = new Map<string, string[]>();
  readonly useCaseIds: string[] = [];

  static none(): SpecificationElements {
    return new SpecificationElements();
  }

  /** Reads the elements from the Markdown files of the specification, in path order. */
  static read(files: readonly SpecFile[]): SpecificationElements {
    const result = new SpecificationElements();
    const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
    for (const file of sorted) {
      if (USE_CASE_ID_LINE.test(file.text)) result.addUseCase(file);
    }
    const named = (test: (name: string) => boolean): SpecFile[] =>
      sorted.filter((file) => test(baseName(file.path).toLowerCase()));
    // as in the studio: use cases, requirements, glossary terms, entities
    named((name) => name.startsWith('requirements')).forEach((file) => result.addRequirements(file));
    named((name) => name === 'glossary.md').forEach((file) => result.addGlossary(file));
    named((name) => name.startsWith('entity_model') || name.startsWith('entity-model')).forEach((file) =>
      result.addEntities(file),
    );
    return result;
  }

  resolves(element: string): boolean {
    return this.locations.has(element.trim());
  }

  labelOf(element: string): string {
    return this.labels.get(element.trim()) ?? '';
  }

  /** An element with what it stands for, `UC-003 BR-002 – Loan limit`. */
  display(element: string): string {
    let label = this.labelOf(element).replace(/\s+/g, ' ').trim();
    if (!label) return element;
    if (label.length > 80) label = `${label.substring(0, 79).trim()}…`;
    return `${element} – ${label}`;
  }

  /**
   * A6: where the element is written; a part the specification does not hold leads to
   * its use case.
   */
  locate(element: string): ElementLocation | undefined {
    const value = element.trim();
    const found = this.locations.get(value);
    if (found) return found;
    const useCase = elementUseCaseId(value);
    if (useCase) return this.locations.get(useCase);
    const entity = ENTITY_ELEMENT.exec(value)?.[1];
    if (entity) return this.locations.get(`Entity: ${entity}`);
    return undefined;
  }

  /** BR-003: whether the element belongs to the use case — itself, its parts, or a requirement it links. */
  belongsTo(element: string, useCaseId: string): boolean {
    if (elementUseCaseId(element) === useCaseId) return true;
    return (this.requirementsByUseCase.get(useCaseId) ?? []).includes(element.trim());
  }

  private add(element: string, label: string, path: string, line: number): void {
    if (this.locations.has(element)) return;
    this.elements.push(element);
    this.locations.set(element, { path, line });
    const text = label.replace(/\*\*/g, '').replace(/`/g, '').trim();
    if (text) this.labels.set(element, text);
  }

  private addUseCase(file: SpecFile): void {
    const lines = file.text.split(/\r?\n/);
    const idLine = lines.findIndex((line) => USE_CASE_ID_LINE.test(line));
    const id = USE_CASE_ID_LINE.exec(lines[idLine])![1];
    if (this.useCaseIds.includes(id)) return;
    this.useCaseIds.push(id);
    const nameLine = lines.find((line) => /^\*\*Use Case Name:\*\*/.test(line));
    const title = /^#\s+(?:Use Case:\s*)?(.*)$/.exec(lines.find((line) => /^#\s/.test(line)) ?? '')?.[1] ?? '';
    const name = nameLine ? nameLine.replace(/^\*\*Use Case Name:\*\*/, '') : title;
    this.add(id, name, file.path, Math.max(0, lines.findIndex((line) => /^#\s/.test(line))));
    const requirementsLine = lines.find((line) => /^\*\*Requirements:\*\*/.test(line));
    this.requirementsByUseCase.set(id, requirementsLine ? [...requirementsLine.matchAll(REQUIREMENT_ID)].map((m) => m[0]) : []);
    let section = '';
    lines.forEach((line, index) => {
      const heading = /^##\s+(.*)$/.exec(line);
      if (heading) {
        section = heading[1].trim().toLowerCase();
        return;
      }
      if (MAIN_SCENARIO_LABELS.includes(section)) {
        const step = /^(\d+)\.\s+(.*)$/.exec(line);
        if (step) this.add(`${id} step ${step[1]}`, step[2], file.path, index);
      }
      const flow = /^#{3,6}\s+(A\d+)\b[:.]?\s*(.*)$/.exec(line);
      if (flow) this.add(`${id} ${flow[1]}`, flow[2], file.path, index);
      const rule = /^(?:#{3,6}\s+|\s*[-*]\s+\*\*)(BR-\d+)\b(?::\*\*)?:?\s*(.*)$/.exec(line);
      if (rule) this.add(`${id} ${rule[1]}`, rule[2].replace(/^\*\*\s*/, ''), file.path, index);
    });
  }

  private addRequirements(file: SpecFile): void {
    file.text.split(/\r?\n/).forEach((line, index) => {
      const row = /^\|\s*\**((?:FR|NFR|C)-\d+)\**\s*\|([^|]*)/.exec(line);
      const heading = /^#{2,6}\s+((?:FR|NFR|C)-\d+)\b[:.]?\s*(.*)$/.exec(line);
      const match = row ?? heading;
      if (match) this.add(match[1], match[2], file.path, index);
    });
  }

  /** The first cell of every table row below a table header, without emphasis. */
  private addGlossary(file: SpecFile): void {
    let inTable = false;
    file.text.split(/\r?\n/).forEach((line, index) => {
      const stripped = line.trim();
      const tableRow = stripped.startsWith('|');
      if (tableRow && inTable) {
        const term = (stripped.substring(1).split('|')[0] ?? '').trim().replace(/\*\*/g, '').replace(/`/g, '');
        if (term && !/^:?-+:?$/.test(term)) this.add(`Glossary: ${term}`, '', file.path, index);
      }
      inTable = tableRow;
    });
  }

  /** `### ENTITY` headings and the first cell of their attribute tables. */
  private addEntities(file: SpecFile): void {
    let entity: string | undefined;
    let inTable = false;
    file.text.split(/\r?\n/).forEach((line, index) => {
      const heading = /^#{2,6}\s+`?([A-Za-z_][A-Za-z0-9_]*)`?\s*$/.exec(line);
      if (heading) {
        entity = heading[1];
        this.add(`Entity: ${entity}`, '', file.path, index);
        inTable = false;
        return;
      }
      if (/^#/.test(line)) {
        entity = undefined;
        return;
      }
      const stripped = line.trim();
      const tableRow = stripped.startsWith('|');
      if (entity && tableRow && inTable) {
        const attribute = (stripped.substring(1).split('|')[0] ?? '').trim().replace(/\*\*/g, '').replace(/`/g, '');
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(attribute)) this.add(`Entity: ${entity}.${attribute}`, '', file.path, index);
      }
      inTable = tableRow;
    });
  }
}

const USE_CASE_ID_LINE = /\*\*Use Case ID:\*\*\s*([SB]?UC-[A-Za-z0-9_-]+)/;
const REQUIREMENT_ID = /\b(?:FR|NFR|C)-\d+\b/g;
const MAIN_SCENARIO_LABELS = ['main success scenario', 'hauptszenario', 'hauptablauf'];

function baseName(path: string): string {
  return path.substring(path.lastIndexOf('/') + 1);
}

// ---------------------------------------------------------------------------------------
// Order and filters of the table (UC-059 BR-003, BR-014)
// ---------------------------------------------------------------------------------------

/** BR-003: blocking first, then Open before Answered before Resolved before Withdrawn, then by id. */
export function defaultOrder(a: OpenQuestion, b: OpenQuestion): number {
  return (
    Number(b.blocking) - Number(a.blocking) ||
    statusRank(a.status) - statusRank(b.status) ||
    idNumber(a.id) - idNumber(b.id)
  );
}

export type SortColumn = 'id' | 'element' | 'question' | 'blocking' | 'status' | 'raisedBy' | 'assignedTo';

/** BR-003: a click on a column header sorts by it; ties keep the default order. */
export function columnOrder(column: SortColumn, ascending: boolean): (a: OpenQuestion, b: OpenQuestion) => number {
  const compare = (a: OpenQuestion, b: OpenQuestion): number => {
    switch (column) {
      case 'id':
        return idNumber(a.id) - idNumber(b.id);
      case 'blocking':
        return Number(b.blocking) - Number(a.blocking);
      case 'status':
        return statusRank(a.status) - statusRank(b.status);
      default:
        return a[column].toLowerCase().localeCompare(b[column].toLowerCase());
    }
  };
  return (a, b) => (ascending ? compare(a, b) : -compare(a, b)) || defaultOrder(a, b);
}

export interface Filter {
  /** The statuses shown; empty shows all. */
  statuses: Status[];
  blocking: 'all' | 'yes' | 'no';
  /** A use case id, or empty for every element. */
  useCase: string;
  /** A person, or empty for everybody. */
  assignedTo: string;
  search: string;
}

export const DEFAULT_FILTER: Filter = { statuses: ['Open'], blocking: 'all', useCase: '', assignedTo: '', search: '' };

/** BR-003 / BR-014: whether the question passes the filters. */
export function matches(question: OpenQuestion, filter: Filter, elements: SpecificationElements): boolean {
  if (filter.statuses.length > 0 && !filter.statuses.includes(question.status)) return false;
  if (filter.blocking === 'yes' && !question.blocking) return false;
  if (filter.blocking === 'no' && question.blocking) return false;
  if (filter.useCase && !elements.belongsTo(question.element, filter.useCase)) return false;
  if (filter.assignedTo && question.assignedTo.trim().toLowerCase() !== filter.assignedTo.trim().toLowerCase()) return false;
  const search = filter.search.trim().toLowerCase();
  if (search) {
    const text = `${question.question}\n${question.description}\n${question.answer}`.toLowerCase();
    if (!text.includes(search)) return false;
  }
  return true;
}

/**
 * BR-014: the offered name a typed one means, regardless of case — the same name, else the
 * only one starting with it, else the only one containing it; otherwise the typed name.
 */
export function matchName(typed: string, offered: readonly string[]): string {
  const value = typed.trim().toLowerCase();
  if (!value) return '';
  const same = offered.find((name) => name.toLowerCase() === value);
  if (same) return same;
  const starting = offered.filter((name) => name.toLowerCase().startsWith(value));
  if (starting.length === 1) return starting[0];
  const containing = offered.filter((name) => name.toLowerCase().includes(value));
  if (containing.length === 1) return containing[0];
  return typed.trim();
}

/** The person of an attribution, `P. Meier` of `P. Meier, 2026-10-27`; empty for a skill. */
export function attributedPerson(attribution: string): string {
  const comma = attribution.lastIndexOf(',');
  const person = (comma < 0 ? attribution : attribution.substring(0, comma)).replace(/\([^)]*\)\s*$/, '').trim();
  return person.startsWith('/') ? '' : person;
}

/** BR-014: the names a question can be assigned to — everybody named in the file, and the user. */
export function knownPeople(questions: readonly OpenQuestion[], user: string): string[] {
  const names = new Map<string, string>();
  const add = (name: string): void => {
    const trimmed = name.trim();
    if (trimmed && !names.has(trimmed.toLowerCase())) names.set(trimmed.toLowerCase(), trimmed);
  };
  add(user);
  for (const question of questions) {
    add(question.assignedTo);
    add(attributedPerson(question.raisedBy));
    question.answeredBy.split(';').forEach((attribution) => add(attributedPerson(attribution)));
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** The Open questions and the blocking ones among them, for the header (BR-003). */
export function counts(questions: readonly OpenQuestion[]): { open: number; blocking: number } {
  const open = questions.filter((question) => question.status === 'Open');
  return { open: open.length, blocking: open.filter((question) => question.blocking).length };
}
