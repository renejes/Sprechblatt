export type SttEngine = "apple_live" | "whisper_metal";

export type EnrichmentMode = "structure_only" | "enrich_and_correct";

export type SourceScope = "notebook" | "note";

export type SourceKind = "text" | "pdf" | "url";

export type GroundingMode =
  | "strict_sources"
  | "sources_plus_model"
  | "open_web";

export interface SourceItem {
  id: string;
  scope: SourceScope;
  noteId: string | null;
  kind: SourceKind;
  title: string;
  fileRelPath: string | null;
  originalPdfRelPath: string | null;
  url: string | null;
  pageCount: number | null;
  charCount: number;
  preview: string;
  createdAt: string;
  enabled: boolean;
}

export interface NoteSourcesBundle {
  notebookId: string;
  noteId: string;
  effectiveMode: GroundingMode;
  configuredMode: GroundingMode | null;
  sources: SourceItem[];
}

export interface EnabledElements {
  tables: boolean;
  mermaid: boolean;
  svgSketches: boolean;
  excalidraw: boolean;
  mathFormulas: boolean;
  callouts: boolean;
  activeRecallQuiz: boolean;
}

export interface AppSettings {
  vaultPath: string;
  sttEngine: SttEngine;
  sttLanguage: string;
  whisperModel: string;
  enrichmentMode: EnrichmentMode;
  cursorModel: string;
  cursorApiKey: string;
  nodePath: string;
  designPrompt: string;
  enabledElements: EnabledElements;
}

export interface NotebookSummary {
  id: string;
  title: string;
  icon: string;
  path: string;
  noteCount: number;
  updatedAtMs: number;
}

export interface NoteSummary {
  id: string;
  notebookId: string;
  title: string;
  preview: string;
  updatedAtMs: number;
}

export interface NoteDocument {
  id: string;
  notebookId: string;
  title: string;
  content: string;
  filePath: string;
  updatedAtMs: number;
}

export interface NoteSnapshot {
  id: string;
  label: string;
  createdAt: string;
  content: string;
}

export interface NoteHistory {
  rawTranscript: string;
  snapshots: NoteSnapshot[];
}

export interface WhisperModelInfo {
  id: string;
  name: string;
  sizeLabel: string;
  description: string;
  filename: string;
  url: string;
  installed: boolean;
  sizeBytes: number;
}

export interface SystemCapabilities {
  appleSpeechAvailable: boolean;
  appleSpeechLocale: string | null;
  whisperModels: WhisperModelInfo[];
}

export interface CursorAuthStatus {
  loggedIn: boolean;
  source: string;
  email: string | null;
  expiresAtMs: number | null;
  error: string | null;
}

export interface CursorModelItem {
  id: string;
  displayName: string;
  description: string;
}

export interface EnrichNoteResponse {
  note: NoteDocument;
  summary: string;
}

export interface TransformSelectionInput {
  notebookId: string;
  noteId: string;
  fullContent: string;
  selectedText: string;
  selectionStart?: number;
  selectionEnd?: number;
  userPrompt: string;
  mode?: EnrichmentMode;
}

export interface TransformSelectionResponse {
  note: NoteDocument;
  replacement: string;
}

export interface TranscriptPayload {
  text: string;
  isFinal: boolean;
  engine: string;
}

export interface AudioLevelPayload {
  rms: number;
}

export interface SttStatusPayload {
  status: string;
  message: string;
  engine: string;
}

export interface DownloadProgressPayload {
  modelId: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  done: boolean;
}

export interface AgentProgressEvent {
  stage: string;
  message: string;
  delta: string | null;
  loginUrl: string | null;
}

export type PaperBlock =
  | {
      kind: "prose";
      id: string;
      startOffset: number;
      endOffset: number;
      raw: string;
    }
  | {
      kind: "mermaid";
      id: string;
      startOffset: number;
      endOffset: number;
      raw: string;
      code: string;
    }
  | {
      kind: "svg";
      id: string;
      startOffset: number;
      endOffset: number;
      raw: string;
      code: string;
    }
  | {
      kind: "excalidraw";
      id: string;
      startOffset: number;
      endOffset: number;
      raw: string;
      code: string;
    };

export interface SelectionState {
  text: string;
  startOffset?: number;
  endOffset?: number;
  anchorRect: {
    top: number;
    left: number;
    width: number;
  };
}

export interface PdfExportResult {
  outputPath: string;
  pageCount: number;
}
