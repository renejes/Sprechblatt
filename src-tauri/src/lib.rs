pub mod agent;
pub mod pdf;
pub mod settings;
pub mod sources;
pub mod stt;
pub mod vault;

use agent::{CursorAuthStatus, CursorModelItem};
use pdf::PdfExportResult;
use serde::{Deserialize, Serialize};
use settings::{AppSettings, EnrichmentMode, SettingsState};
use sources::{GroundingMode, NoteSourcesBundle, SourceScope};
use std::path::PathBuf;
use stt::{SttManager, WhisperModelInfo};
use tauri::{AppHandle, State};
use vault::{NoteDocument, NoteHistory, NoteSummary, NotebookSummary};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichNoteResponse {
    pub note: NoteDocument,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransformSelectionResponse {
    pub note: NoteDocument,
    pub replacement: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransformSelectionInput {
    pub notebook_id: String,
    pub note_id: String,
    pub full_content: String,
    pub selected_text: String,
    pub selection_start: Option<usize>,
    pub selection_end: Option<usize>,
    pub user_prompt: String,
    pub mode: Option<EnrichmentMode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemCapabilities {
    pub apple_speech_available: bool,
    pub apple_speech_locale: Option<String>,
    pub whisper_models: Vec<WhisperModelInfo>,
}

#[tauri::command]
fn get_settings(state: State<'_, SettingsState>) -> AppSettings {
    state.get()
}

#[tauri::command]
fn update_settings(
    state: State<'_, SettingsState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let updated = state.update(settings)?;
    vault::ensure_vault_initialized(&PathBuf::from(&updated.vault_path))?;
    Ok(updated)
}

#[tauri::command]
fn get_system_capabilities(
    app: AppHandle,
    state: State<'_, SettingsState>,
) -> SystemCapabilities {
    let cfg = state.get();
    let (avail, locale) = SttManager::check_apple_availability(&app, &cfg.stt_language);
    SystemCapabilities {
        apple_speech_available: avail,
        apple_speech_locale: locale,
        whisper_models: stt::whisper_catalog(),
    }
}

#[tauri::command]
fn list_notebooks(state: State<'_, SettingsState>) -> Result<Vec<NotebookSummary>, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::list_notebooks(&vault_root)
}

#[tauri::command]
fn create_notebook(
    state: State<'_, SettingsState>,
    title: String,
) -> Result<NotebookSummary, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::create_notebook(&vault_root, &title)
}

#[tauri::command]
fn delete_notebook(state: State<'_, SettingsState>, notebook_id: String) -> Result<(), String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::delete_notebook(&vault_root, &notebook_id)
}

#[tauri::command]
fn list_notes(
    state: State<'_, SettingsState>,
    notebook_id: String,
) -> Result<Vec<NoteSummary>, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::list_notes(&vault_root, &notebook_id)
}

#[tauri::command]
fn create_note(
    state: State<'_, SettingsState>,
    notebook_id: String,
    title: String,
) -> Result<NoteDocument, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::create_note(&vault_root, &notebook_id, &title)
}

#[tauri::command]
fn read_note(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
) -> Result<NoteDocument, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::read_note(&vault_root, &notebook_id, &note_id)
}

#[tauri::command]
fn read_notebook_notes(
    state: State<'_, SettingsState>,
    notebook_id: String,
) -> Result<Vec<NoteDocument>, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    let summaries = vault::list_notes(&vault_root, &notebook_id)?;
    let mut docs = Vec::with_capacity(summaries.len());
    for summary in summaries {
        if let Ok(doc) = vault::read_note(&vault_root, &notebook_id, &summary.id) {
            docs.push(doc);
        }
    }
    Ok(docs)
}

#[tauri::command]
async fn export_html_to_pdf(
    app: AppHandle,
    html: String,
    output_path: String,
    footer_title: String,
    skip_first_footer: bool,
) -> Result<PdfExportResult, String> {
    pdf::export_html_to_pdf(app, html, output_path, footer_title, skip_first_footer).await
}

#[tauri::command]
fn open_exported_pdf(path: String) -> Result<(), String> {
    pdf::open_exported_pdf(&path)
}

#[tauri::command]
fn save_note(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    content: String,
) -> Result<NoteDocument, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::save_note(&vault_root, &notebook_id, &note_id, &content)
}

#[tauri::command]
fn delete_note(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
) -> Result<(), String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::delete_note(&vault_root, &notebook_id, &note_id)
}

#[tauri::command]
fn append_raw_transcript(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    spoken_chunk: String,
) -> Result<(), String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::append_raw_transcript(&vault_root, &notebook_id, &note_id, &spoken_chunk)
}

#[tauri::command]
fn get_note_history(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
) -> Result<NoteHistory, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::get_note_history(&vault_root, &notebook_id, &note_id)
}

#[tauri::command]
fn restore_snapshot(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    snapshot_id: String,
) -> Result<NoteDocument, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    vault::restore_snapshot(&vault_root, &notebook_id, &note_id, &snapshot_id)
}

#[tauri::command]
fn start_recording(
    app: AppHandle,
    stt_state: State<'_, SttManager>,
    settings_state: State<'_, SettingsState>,
) -> Result<(), String> {
    stt_state.start(app, &settings_state)
}

#[tauri::command]
fn stop_recording(stt_state: State<'_, SttManager>) -> Result<(), String> {
    stt_state.stop()
}

#[tauri::command]
fn list_whisper_models() -> Vec<WhisperModelInfo> {
    stt::whisper_catalog()
}

#[tauri::command]
async fn download_whisper_model(
    app: AppHandle,
    model_id: String,
) -> Result<WhisperModelInfo, String> {
    stt::download_whisper_model(app, model_id).await
}

#[tauri::command]
fn delete_whisper_model(model_id: String) -> Result<Vec<WhisperModelInfo>, String> {
    stt::delete_whisper_model(&model_id)?;
    Ok(stt::whisper_catalog())
}

#[tauri::command]
async fn cursor_auth_status(
    app: AppHandle,
    settings_state: State<'_, SettingsState>,
) -> Result<CursorAuthStatus, String> {
    let cfg = settings_state.get();
    agent::check_auth_status(&app, &cfg).await
}

#[tauri::command]
async fn cursor_login(
    app: AppHandle,
    settings_state: State<'_, SettingsState>,
) -> Result<CursorAuthStatus, String> {
    let cfg = settings_state.get();
    agent::login_cursor(&app, &cfg).await
}

#[tauri::command]
async fn cursor_logout(
    app: AppHandle,
    settings_state: State<'_, SettingsState>,
) -> Result<(), String> {
    let cfg = settings_state.get();
    agent::logout_cursor(&app, &cfg).await
}

#[tauri::command]
async fn cursor_list_models(
    app: AppHandle,
    settings_state: State<'_, SettingsState>,
) -> Result<Vec<CursorModelItem>, String> {
    let cfg = settings_state.get();
    agent::list_models(&app, &cfg).await
}

#[tauri::command]
fn get_note_sources(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::get_note_sources(&vault_root, &notebook_id, &note_id)
}

#[tauri::command]
fn add_text_source(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    scope: SourceScope,
    title: String,
    content: String,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::add_text_source(&vault_root, &notebook_id, &note_id, scope, &title, &content)
}

#[tauri::command]
fn update_text_source(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    source_id: String,
    title: String,
    content: String,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::update_text_source(
        &vault_root,
        &notebook_id,
        &note_id,
        &source_id,
        &title,
        &content,
    )
}

#[tauri::command]
fn add_pdf_source(
    app: AppHandle,
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    scope: SourceScope,
    pdf_path: String,
    custom_title: Option<String>,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::add_pdf_source(
        &app,
        &vault_root,
        &notebook_id,
        &note_id,
        scope,
        &pdf_path,
        custom_title.as_deref(),
    )
}

#[tauri::command]
async fn add_url_source(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    scope: SourceScope,
    url: String,
    custom_title: Option<String>,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::add_url_source(
        &vault_root,
        &notebook_id,
        &note_id,
        scope,
        &url,
        custom_title.as_deref(),
    )
    .await
}

#[tauri::command]
fn read_source_content(
    state: State<'_, SettingsState>,
    notebook_id: String,
    source_id: String,
) -> Result<String, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::read_source_content(&vault_root, &notebook_id, &source_id)
}

#[tauri::command]
fn toggle_source_for_note(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    source_id: String,
    enabled: bool,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::toggle_source_for_note(&vault_root, &notebook_id, &note_id, &source_id, enabled)
}

#[tauri::command]
fn set_note_grounding_mode(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    mode: GroundingMode,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::set_note_grounding_mode(&vault_root, &notebook_id, &note_id, mode)
}

#[tauri::command]
fn delete_source(
    state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    source_id: String,
) -> Result<NoteSourcesBundle, String> {
    let vault_root = PathBuf::from(state.get().vault_path);
    sources::delete_source(&vault_root, &notebook_id, &note_id, &source_id)
}

#[tauri::command]
async fn enrich_note(
    app: AppHandle,
    settings_state: State<'_, SettingsState>,
    notebook_id: String,
    note_id: String,
    current_content: String,
    mode: Option<EnrichmentMode>,
) -> Result<EnrichNoteResponse, String> {
    let cfg = settings_state.get();
    let vault_root = PathBuf::from(&cfg.vault_path);

    // Save latest unsaved text first and snapshot it in _history/
    vault::save_note(&vault_root, &notebook_id, &note_id, &current_content)?;
    vault::create_snapshot(
        &vault_root,
        &notebook_id,
        &note_id,
        "Vor KI-Aufbereitung",
        &current_content,
    )?;

    let notebook_dir = vault::safe_notebook_dir(&vault_root, &notebook_id)?;
    let note_file_name = format!("{}.md", note_id.trim_end_matches(".md"));
    let chosen_mode = mode.unwrap_or_else(|| cfg.enrichment_mode.clone());
    let grounding = sources::resolve_grounding_payload_for_agent(&vault_root, &notebook_id, &note_id)?;

    let summary = agent::enrich_note_with_agent(
        &app,
        &cfg,
        &notebook_dir,
        &note_file_name,
        chosen_mode,
        &grounding,
    )
    .await?;

    let updated_note = vault::read_note(&vault_root, &notebook_id, &note_id)?;
    Ok(EnrichNoteResponse {
        note: updated_note,
        summary,
    })
}

#[tauri::command]
async fn transform_selection(
    app: AppHandle,
    settings_state: State<'_, SettingsState>,
    input: TransformSelectionInput,
) -> Result<TransformSelectionResponse, String> {
    let cfg = settings_state.get();
    let vault_root = PathBuf::from(&cfg.vault_path);

    vault::save_note(
        &vault_root,
        &input.notebook_id,
        &input.note_id,
        &input.full_content,
    )?;
    vault::create_snapshot(
        &vault_root,
        &input.notebook_id,
        &input.note_id,
        "Vor Bereichs-Prompt",
        &input.full_content,
    )?;

    let notebook_dir = vault::safe_notebook_dir(&vault_root, &input.notebook_id)?;
    let note_file_name = format!("{}.md", input.note_id.trim_end_matches(".md"));
    let chosen_mode = input.mode.unwrap_or_else(|| cfg.enrichment_mode.clone());
    let grounding = sources::resolve_grounding_payload_for_agent(
        &vault_root,
        &input.notebook_id,
        &input.note_id,
    )?;

    let replacement = agent::transform_selection_with_agent(
        &app,
        &cfg,
        &notebook_dir,
        &note_file_name,
        &input.selected_text,
        &input.user_prompt,
        &input.full_content,
        chosen_mode,
        &grounding,
    )
    .await?;

    // Splice replacement cleanly using character/byte offsets or exact substring match
    let updated_content = splice_markdown_selection(
        &input.full_content,
        &input.selected_text,
        input.selection_start,
        input.selection_end,
        &replacement,
    )?;

    let updated_note = vault::save_note(
        &vault_root,
        &input.notebook_id,
        &input.note_id,
        &updated_content,
    )?;

    Ok(TransformSelectionResponse {
        note: updated_note,
        replacement,
    })
}

fn splice_markdown_selection(
    full_content: &str,
    selected_text: &str,
    selection_start: Option<usize>,
    selection_end: Option<usize>,
    replacement: &str,
) -> Result<String, String> {
    // JS string offsets are UTF-16 code units; convert UTF-16 indices to Rust UTF-8 byte offsets safely
    if let (Some(u16_start), Some(u16_end)) = (selection_start, selection_end) {
        if let (Some(byte_start), Some(byte_end)) = (
            utf16_offset_to_byte_idx(full_content, u16_start),
            utf16_offset_to_byte_idx(full_content, u16_end),
        ) {
            if byte_start <= byte_end && byte_end <= full_content.len() {
                let mut next = String::with_capacity(
                    full_content.len() - (byte_end - byte_start) + replacement.len(),
                );
                next.push_str(&full_content[..byte_start]);
                next.push_str(replacement);
                next.push_str(&full_content[byte_end..]);
                return Ok(next);
            }
        }
    }

    if let Some(pos) = full_content.find(selected_text) {
        let mut next =
            String::with_capacity(full_content.len() - selected_text.len() + replacement.len());
        next.push_str(&full_content[..pos]);
        next.push_str(replacement);
        next.push_str(&full_content[pos + selected_text.len()..]);
        return Ok(next);
    }

    let trimmed = selected_text.trim();
    if !trimmed.is_empty() {
        if let Some(pos) = full_content.find(trimmed) {
            let mut next =
                String::with_capacity(full_content.len() - trimmed.len() + replacement.len());
            next.push_str(&full_content[..pos]);
            next.push_str(replacement);
            next.push_str(&full_content[pos + trimmed.len()..]);
            return Ok(next);
        }
    }

    Err("Der markierte Textbereich konnte im Notiztext nicht eindeutig zugeordnet werden.".to_string())
}

fn utf16_offset_to_byte_idx(s: &str, target_u16: usize) -> Option<usize> {
    let mut seen_u16 = 0usize;
    for (byte_idx, ch) in s.char_indices() {
        if seen_u16 == target_u16 {
            return Some(byte_idx);
        }
        seen_u16 += ch.len_utf16();
        if seen_u16 > target_u16 {
            return None;
        }
    }
    if seen_u16 == target_u16 {
        Some(s.len())
    } else {
        None
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let settings_state = SettingsState::load();
    let _ = vault::ensure_vault_initialized(&PathBuf::from(settings_state.get().vault_path));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(settings_state)
        .manage(SttManager::new())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            get_system_capabilities,
            list_notebooks,
            create_notebook,
            delete_notebook,
            list_notes,
            create_note,
            read_note,
            read_notebook_notes,
            export_html_to_pdf,
            open_exported_pdf,
            save_note,
            delete_note,
            append_raw_transcript,
            get_note_history,
            restore_snapshot,
            get_note_sources,
            add_text_source,
            update_text_source,
            add_pdf_source,
            add_url_source,
            read_source_content,
            toggle_source_for_note,
            set_note_grounding_mode,
            delete_source,
            start_recording,
            stop_recording,
            list_whisper_models,
            download_whisper_model,
            delete_whisper_model,
            cursor_auth_status,
            cursor_login,
            cursor_logout,
            cursor_list_models,
            enrich_note,
            transform_selection,
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten von Sprechblatt");
}
