import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { open as openExternal } from "@tauri-apps/plugin-shell";
import type {
  AgentProgressEvent,
  AppSettings,
  AudioLevelPayload,
  CursorAuthStatus,
  CursorModelItem,
  DownloadProgressPayload,
  EnrichNoteResponse,
  EnrichmentMode,
  GroundingMode,
  NoteDocument,
  NoteHistory,
  NoteSourcesBundle,
  NoteSummary,
  NotebookSummary,
  PdfExportResult,
  SourceScope,
  SttStatusPayload,
  SystemCapabilities,
  TranscriptPayload,
  TransformSelectionInput,
  TransformSelectionResponse,
  WhisperModelInfo,
} from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function updateSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>("update_settings", { settings });
}

export async function getSystemCapabilities(): Promise<SystemCapabilities> {
  return invoke<SystemCapabilities>("get_system_capabilities");
}

export async function listNotebooks(): Promise<NotebookSummary[]> {
  return invoke<NotebookSummary[]>("list_notebooks");
}

export async function createNotebook(title: string): Promise<NotebookSummary> {
  return invoke<NotebookSummary>("create_notebook", { title });
}

export async function deleteNotebook(notebookId: string): Promise<void> {
  return invoke<void>("delete_notebook", { notebookId });
}

export async function listNotes(notebookId: string): Promise<NoteSummary[]> {
  return invoke<NoteSummary[]>("list_notes", { notebookId });
}

export async function createNote(
  notebookId: string,
  title: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("create_note", { notebookId, title });
}

export async function readNote(
  notebookId: string,
  noteId: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("read_note", { notebookId, noteId });
}

export async function readNotebookNotes(
  notebookId: string
): Promise<NoteDocument[]> {
  return invoke<NoteDocument[]>("read_notebook_notes", { notebookId });
}

export async function pickPdfSavePath(
  suggestedFilename: string,
  title: string
): Promise<string | null> {
  const chosen = await saveDialog({
    defaultPath: suggestedFilename,
    filters: [{ name: "PDF-Dokument", extensions: ["pdf"] }],
    title,
  });
  return typeof chosen === "string" ? chosen : null;
}

export async function exportHtmlToPdf(params: {
  html: string;
  outputPath: string;
  footerTitle: string;
  skipFirstFooter: boolean;
}): Promise<PdfExportResult> {
  return invoke<PdfExportResult>("export_html_to_pdf", params);
}

export async function openExportedPdf(path: string): Promise<void> {
  return invoke<void>("open_exported_pdf", { path });
}

export async function saveNote(
  notebookId: string,
  noteId: string,
  content: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("save_note", { notebookId, noteId, content });
}

export async function deleteNote(
  notebookId: string,
  noteId: string
): Promise<void> {
  return invoke<void>("delete_note", { notebookId, noteId });
}

export async function appendRawTranscript(
  notebookId: string,
  noteId: string,
  spokenChunk: string
): Promise<void> {
  return invoke<void>("append_raw_transcript", {
    notebookId,
    noteId,
    spokenChunk,
  });
}

export async function getNoteHistory(
  notebookId: string,
  noteId: string
): Promise<NoteHistory> {
  return invoke<NoteHistory>("get_note_history", { notebookId, noteId });
}

export async function restoreSnapshot(
  notebookId: string,
  noteId: string,
  snapshotId: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("restore_snapshot", {
    notebookId,
    noteId,
    snapshotId,
  });
}

export async function getNoteSources(
  notebookId: string,
  noteId: string
): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("get_note_sources", { notebookId, noteId });
}

export async function addTextSource(params: {
  notebookId: string;
  noteId: string;
  scope: SourceScope;
  title: string;
  content: string;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("add_text_source", params);
}

export async function updateTextSource(params: {
  notebookId: string;
  noteId: string;
  sourceId: string;
  title: string;
  content: string;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("update_text_source", params);
}

export async function addPdfSource(params: {
  notebookId: string;
  noteId: string;
  scope: SourceScope;
  pdfPath: string;
  customTitle?: string | null;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("add_pdf_source", {
    notebookId: params.notebookId,
    noteId: params.noteId,
    scope: params.scope,
    pdfPath: params.pdfPath,
    customTitle: params.customTitle ?? null,
  });
}

export async function addUrlSource(params: {
  notebookId: string;
  noteId: string;
  scope: SourceScope;
  url: string;
  customTitle?: string | null;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("add_url_source", {
    notebookId: params.notebookId,
    noteId: params.noteId,
    scope: params.scope,
    url: params.url,
    customTitle: params.customTitle ?? null,
  });
}

export async function readSourceContent(
  notebookId: string,
  sourceId: string
): Promise<string> {
  return invoke<string>("read_source_content", { notebookId, sourceId });
}

export async function toggleSourceForNote(params: {
  notebookId: string;
  noteId: string;
  sourceId: string;
  enabled: boolean;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("toggle_source_for_note", params);
}

export async function setNoteGroundingMode(params: {
  notebookId: string;
  noteId: string;
  mode: GroundingMode;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("set_note_grounding_mode", params);
}

export async function deleteSource(params: {
  notebookId: string;
  noteId: string;
  sourceId: string;
}): Promise<NoteSourcesBundle> {
  return invoke<NoteSourcesBundle>("delete_source", params);
}

export async function pickPdfFiles(): Promise<string[]> {
  const chosen = await openDialog({
    directory: false,
    multiple: true,
    filters: [{ name: "PDF-Dokumente", extensions: ["pdf"] }],
    title: "PDF-Studienbriefe oder Skripte auswählen",
  });
  if (!chosen) return [];
  return Array.isArray(chosen) ? chosen : [chosen];
}

export async function startRecording(): Promise<void> {
  return invoke<void>("start_recording");
}

export async function stopRecording(): Promise<void> {
  return invoke<void>("stop_recording");
}

export async function listWhisperModels(): Promise<WhisperModelInfo[]> {
  return invoke<WhisperModelInfo[]>("list_whisper_models");
}

export async function downloadWhisperModel(
  modelId: string
): Promise<WhisperModelInfo> {
  return invoke<WhisperModelInfo>("download_whisper_model", { modelId });
}

export async function deleteWhisperModel(
  modelId: string
): Promise<WhisperModelInfo[]> {
  return invoke<WhisperModelInfo[]>("delete_whisper_model", { modelId });
}

export async function getCursorAuthStatus(): Promise<CursorAuthStatus> {
  return invoke<CursorAuthStatus>("cursor_auth_status");
}

export async function loginCursor(): Promise<CursorAuthStatus> {
  return invoke<CursorAuthStatus>("cursor_login");
}

export async function logoutCursor(): Promise<void> {
  return invoke<void>("cursor_logout");
}

export async function listCursorModels(): Promise<CursorModelItem[]> {
  return invoke<CursorModelItem[]>("cursor_list_models");
}

export async function enrichNote(params: {
  notebookId: string;
  noteId: string;
  currentContent: string;
  mode?: EnrichmentMode;
}): Promise<EnrichNoteResponse> {
  return invoke<EnrichNoteResponse>("enrich_note", params);
}

export async function transformSelection(
  input: TransformSelectionInput
): Promise<TransformSelectionResponse> {
  return invoke<TransformSelectionResponse>("transform_selection", { input });
}

export async function pickVaultFolder(
  currentPath: string
): Promise<string | null> {
  const chosen = await openDialog({
    directory: true,
    multiple: false,
    defaultPath: currentPath || undefined,
    title: "Speicherort für deine Notizbücher wählen",
  });
  return typeof chosen === "string" ? chosen : null;
}

export async function openExternalUrl(url: string): Promise<void> {
  await openExternal(url);
}

export function onSttTranscript(
  handler: (payload: TranscriptPayload) => void
): Promise<UnlistenFn> {
  return listen<TranscriptPayload>("stt:transcript", (ev) => handler(ev.payload));
}

export function onSttLevel(
  handler: (payload: AudioLevelPayload) => void
): Promise<UnlistenFn> {
  return listen<AudioLevelPayload>("stt:level", (ev) => handler(ev.payload));
}

export function onSttStatus(
  handler: (payload: SttStatusPayload) => void
): Promise<UnlistenFn> {
  return listen<SttStatusPayload>("stt:status", (ev) => handler(ev.payload));
}

export function onWhisperDownloadProgress(
  handler: (payload: DownloadProgressPayload) => void
): Promise<UnlistenFn> {
  return listen<DownloadProgressPayload>("whisper:download-progress", (ev) =>
    handler(ev.payload)
  );
}

export function onAgentProgress(
  handler: (payload: AgentProgressEvent) => void
): Promise<UnlistenFn> {
  return listen<AgentProgressEvent>("agent:progress", (ev) => handler(ev.payload));
}
