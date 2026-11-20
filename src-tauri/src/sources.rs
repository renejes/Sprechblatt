use crate::stt::SttManager;
use crate::vault::{safe_notebook_dir, slugify};
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tauri::AppHandle;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceScope {
    Notebook,
    Note,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceKind {
    Text,
    Pdf,
    Url,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GroundingMode {
    StrictSources,
    SourcesPlusModel,
    OpenWeb,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceItem {
    pub id: String,
    pub scope: SourceScope,
    pub note_id: Option<String>,
    pub kind: SourceKind,
    pub title: String,
    pub file_rel_path: Option<String>,
    pub original_pdf_rel_path: Option<String>,
    pub url: Option<String>,
    pub page_count: Option<usize>,
    pub char_count: usize,
    pub preview: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceWithState {
    #[serde(flatten)]
    pub item: SourceItem,
    pub enabled: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourcesManifest {
    #[serde(default)]
    sources: Vec<SourceItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NoteGroundingSettings {
    #[serde(default)]
    grounding_mode: Option<GroundingMode>,
    #[serde(default)]
    disabled_source_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSourcesBundle {
    pub notebook_id: String,
    pub note_id: String,
    pub effective_mode: GroundingMode,
    pub configured_mode: Option<GroundingMode>,
    pub sources: Vec<SourceWithState>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSourceRef {
    pub id: String,
    pub scope: SourceScope,
    pub kind: SourceKind,
    pub title: String,
    pub file_rel_path: Option<String>,
    pub original_pdf_rel_path: Option<String>,
    pub url: Option<String>,
    pub page_count: Option<usize>,
    pub char_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentGroundingContext {
    pub effective_mode: GroundingMode,
    pub active_sources: Vec<AgentSourceRef>,
}

#[derive(Debug, Deserialize)]
struct PdfHelperOut {
    #[serde(rename = "type")]
    event_type: String,
    text: Option<String>,
    message: Option<String>,
    #[serde(rename = "pageCount")]
    page_count: Option<usize>,
}

fn clean_note_stem(note_id: &str) -> Result<String, String> {
    if note_id.contains("..") || note_id.contains('/') || note_id.contains('\\') {
        return Err("Ungültige Notiz-ID.".to_string());
    }
    Ok(note_id.trim_end_matches(".md").to_string())
}

fn sources_root_dir(vault_root: &Path, notebook_id: &str) -> Result<PathBuf, String> {
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let dir = nb_dir.join("_sources");
    fs::create_dir_all(dir.join("files")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("notes")).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn load_manifest(vault_root: &Path, notebook_id: &str) -> Result<SourcesManifest, String> {
    let dir = sources_root_dir(vault_root, notebook_id)?;
    let manifest_path = dir.join("manifest.json");
    if !manifest_path.exists() {
        return Ok(SourcesManifest::default());
    }
    let raw = fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?;
    Ok(serde_json::from_str::<SourcesManifest>(&raw).unwrap_or_default())
}

fn save_manifest(
    vault_root: &Path,
    notebook_id: &str,
    manifest: &SourcesManifest,
) -> Result<(), String> {
    let dir = sources_root_dir(vault_root, notebook_id)?;
    let manifest_path = dir.join("manifest.json");
    let json = serde_json::to_string_pretty(manifest).map_err(|e| e.to_string())?;
    fs::write(&manifest_path, json).map_err(|e| format!("Quellen-Manifest konnte nicht gespeichert werden: {e}"))
}

fn load_note_grounding(
    vault_root: &Path,
    notebook_id: &str,
    note_stem: &str,
) -> Result<NoteGroundingSettings, String> {
    let dir = sources_root_dir(vault_root, notebook_id)?;
    let cfg_path = dir.join("notes").join(format!("{note_stem}.json"));
    if !cfg_path.exists() {
        return Ok(NoteGroundingSettings::default());
    }
    let raw = fs::read_to_string(&cfg_path).map_err(|e| e.to_string())?;
    Ok(serde_json::from_str::<NoteGroundingSettings>(&raw).unwrap_or_default())
}

fn save_note_grounding(
    vault_root: &Path,
    notebook_id: &str,
    note_stem: &str,
    cfg: &NoteGroundingSettings,
) -> Result<(), String> {
    let dir = sources_root_dir(vault_root, notebook_id)?;
    let cfg_path = dir.join("notes").join(format!("{note_stem}.json"));
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&cfg_path, json).map_err(|e| e.to_string())
}

fn make_preview(text: &str) -> String {
    let collapsed: String = text
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with("## Seite ") && *l != "---")
        .collect::<Vec<_>>()
        .join(" ");
    let snippet: String = collapsed.chars().take(150).collect();
    if collapsed.chars().count() > 150 {
        format!("{snippet}…")
    } else {
        snippet
    }
}

fn generate_source_id(prefix: &str, title: &str) -> String {
    let ts = Local::now().format("%Y%m%d-%H%M%S-%3f");
    let slug: String = slugify(title).chars().take(36).collect();
    let trimmed = slug.trim_matches('-');
    if trimmed.is_empty() {
        format!("{prefix}-{ts}")
    } else {
        format!("{prefix}-{ts}-{trimmed}")
    }
}

fn compute_effective_mode(
    configured: Option<GroundingMode>,
    active_source_count: usize,
) -> GroundingMode {
    if active_source_count == 0 {
        // Without any active source attached, we always fall back to open model + web research
        return GroundingMode::OpenWeb;
    }
    match configured {
        Some(mode) => mode,
        None => GroundingMode::StrictSources,
    }
}

pub fn get_note_sources(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
) -> Result<NoteSourcesBundle, String> {
    let note_stem = clean_note_stem(note_id)?;
    let manifest = load_manifest(vault_root, notebook_id)?;
    let note_cfg = load_note_grounding(vault_root, notebook_id, &note_stem)?;

    let mut applicable = Vec::new();
    for src in manifest.sources {
        let belongs = match src.scope {
            SourceScope::Notebook => true,
            SourceScope::Note => src.note_id.as_deref() == Some(note_stem.as_str()),
        };
        if belongs {
            let enabled = !note_cfg.disabled_source_ids.iter().any(|d| d == &src.id);
            applicable.push(SourceWithState { item: src, enabled });
        }
    }

    let active_count = applicable.iter().filter(|s| s.enabled).count();
    let effective_mode = compute_effective_mode(note_cfg.grounding_mode, active_count);

    Ok(NoteSourcesBundle {
        notebook_id: notebook_id.to_string(),
        note_id: note_stem,
        effective_mode,
        configured_mode: note_cfg.grounding_mode,
        sources: applicable,
    })
}

pub fn resolve_grounding_payload_for_agent(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
) -> Result<AgentGroundingContext, String> {
    let bundle = get_note_sources(vault_root, notebook_id, note_id)?;
    let active_sources: Vec<AgentSourceRef> = bundle
        .sources
        .into_iter()
        .filter(|s| s.enabled)
        .map(|s| AgentSourceRef {
            id: s.item.id,
            scope: s.item.scope,
            kind: s.item.kind,
            title: s.item.title,
            file_rel_path: s.item.file_rel_path,
            original_pdf_rel_path: s.item.original_pdf_rel_path,
            url: s.item.url,
            page_count: s.item.page_count,
            char_count: s.item.char_count,
        })
        .collect();

    Ok(AgentGroundingContext {
        effective_mode: bundle.effective_mode,
        active_sources,
    })
}

fn auto_activate_grounding_if_previously_empty(
    vault_root: &Path,
    notebook_id: &str,
    note_stem: &str,
    had_active_sources_before: bool,
) {
    if !had_active_sources_before {
        if let Ok(mut cfg) = load_note_grounding(vault_root, notebook_id, note_stem) {
            if cfg.grounding_mode == Some(GroundingMode::OpenWeb) {
                cfg.grounding_mode = Some(GroundingMode::StrictSources);
                let _ = save_note_grounding(vault_root, notebook_id, note_stem, &cfg);
            }
        }
    }
}

pub fn add_text_source(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    scope: SourceScope,
    title: &str,
    content: &str,
) -> Result<NoteSourcesBundle, String> {
    let clean_body = content.trim();
    if clean_body.is_empty() {
        return Err("Bitte füge einen Quelltext ein.".to_string());
    }
    let note_stem = clean_note_stem(note_id)?;
    let before = get_note_sources(vault_root, notebook_id, &note_stem)?;
    let had_active = before.sources.iter().any(|s| s.enabled);

    let clean_title = if title.trim().is_empty() {
        format!("Kapitel / Text vom {}", Local::now().format("%d.%m. %H:%M"))
    } else {
        title.trim().to_string()
    };

    let src_id = generate_source_id("txt", &clean_title);
    let rel_path = format!("_sources/files/{src_id}.md");
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let abs_path = nb_dir.join(&rel_path);

    if let Some(parent) = abs_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let formatted = format!("# Quelle: {clean_title}\n\n{clean_body}\n");
    fs::write(&abs_path, &formatted).map_err(|e| format!("Quelle konnte nicht gespeichert werden: {e}"))?;

    let item = SourceItem {
        id: src_id,
        scope,
        note_id: match scope {
            SourceScope::Notebook => None,
            SourceScope::Note => Some(note_stem.clone()),
        },
        kind: SourceKind::Text,
        title: clean_title,
        file_rel_path: Some(rel_path),
        original_pdf_rel_path: None,
        url: None,
        page_count: None,
        char_count: clean_body.chars().count(),
        preview: make_preview(clean_body),
        created_at: Local::now().format("%d.%m.%Y %H:%M").to_string(),
    };

    let mut manifest = load_manifest(vault_root, notebook_id)?;
    manifest.sources.push(item);
    save_manifest(vault_root, notebook_id, &manifest)?;

    auto_activate_grounding_if_previously_empty(vault_root, notebook_id, &note_stem, had_active);
    get_note_sources(vault_root, notebook_id, &note_stem)
}

pub fn update_text_source(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    source_id: &str,
    title: &str,
    content: &str,
) -> Result<NoteSourcesBundle, String> {
    let clean_body = content.trim();
    if clean_body.is_empty() {
        return Err("Der Quelltext darf nicht leer sein.".to_string());
    }
    let note_stem = clean_note_stem(note_id)?;
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let mut manifest = load_manifest(vault_root, notebook_id)?;

    let target = manifest
        .sources
        .iter_mut()
        .find(|s| s.id == source_id)
        .ok_or_else(|| "Quelle wurde nicht gefunden.".to_string())?;

    if target.kind != SourceKind::Text {
        return Err("Nur Rohtext-Quellen können direkt als Text bearbeitet werden.".to_string());
    }

    let clean_title = if title.trim().is_empty() {
        target.title.clone()
    } else {
        title.trim().to_string()
    };

    let rel_path = target
        .file_rel_path
        .clone()
        .unwrap_or_else(|| format!("_sources/files/{}.md", target.id));
    let abs_path = nb_dir.join(&rel_path);
    let formatted = format!("# Quelle: {clean_title}\n\n{clean_body}\n");
    fs::write(&abs_path, &formatted).map_err(|e| e.to_string())?;

    target.title = clean_title;
    target.file_rel_path = Some(rel_path);
    target.char_count = clean_body.chars().count();
    target.preview = make_preview(clean_body);

    save_manifest(vault_root, notebook_id, &manifest)?;
    get_note_sources(vault_root, notebook_id, &note_stem)
}

fn extract_pdf_via_swift_helper(app: &AppHandle, pdf_path: &Path) -> Result<(String, usize), String> {
    let bin = SttManager::resolve_apple_helper(app).ok_or_else(|| {
        "Lokaler PDF/Speech-Helper wurde nicht gefunden.".to_string()
    })?;

    let output = Command::new(bin)
        .arg("extract-pdf")
        .arg(pdf_path)
        .output()
        .map_err(|e| format!("PDF-Extraktion fehlgeschlagen: {e}"))?;

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    for line in stdout_str.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(parsed) = serde_json::from_str::<PdfHelperOut>(trimmed) {
            if parsed.event_type == "pdf-extracted" {
                return Ok((
                    parsed.text.unwrap_or_default(),
                    parsed.page_count.unwrap_or(0),
                ));
            } else if parsed.event_type == "error" {
                return Err(parsed
                    .message
                    .unwrap_or_else(|| "PDF konnte nicht gelesen werden.".to_string()));
            }
        }
    }

    Err("PDF-Text konnte nicht extrahiert werden.".to_string())
}

pub fn add_pdf_source(
    app: &AppHandle,
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    scope: SourceScope,
    pdf_file_path: &str,
    custom_title: Option<&str>,
) -> Result<NoteSourcesBundle, String> {
    let src_pdf = PathBuf::from(pdf_file_path);
    if !src_pdf.exists() {
        return Err("Die ausgewählte PDF-Datei existiert nicht.".to_string());
    }

    let note_stem = clean_note_stem(note_id)?;
    let before = get_note_sources(vault_root, notebook_id, &note_stem)?;
    let had_active = before.sources.iter().any(|s| s.enabled);

    let default_name = src_pdf
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Studienbrief".to_string());

    let clean_title = custom_title
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_string())
        .unwrap_or(default_name);

    let src_id = generate_source_id("pdf", &clean_title);
    let pdf_rel_path = format!("_sources/files/{src_id}.pdf");
    let extracted_rel_path = format!("_sources/files/{src_id}.extracted.md");

    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let _ = sources_root_dir(vault_root, notebook_id)?;
    let dest_pdf_abs = nb_dir.join(&pdf_rel_path);
    let dest_md_abs = nb_dir.join(&extracted_rel_path);

    fs::copy(&src_pdf, &dest_pdf_abs)
        .map_err(|e| format!("PDF konnte nicht ins Notizbuch kopiert werden: {e}"))?;

    let (extracted_text, page_count) = extract_pdf_via_swift_helper(app, &dest_pdf_abs)?;
    let header = format!(
        "# PDF-Quelle: {clean_title}\nSeitenanzahl: {page_count}\nOriginal-PDF: `{pdf_rel_path}`\n\n{extracted_text}\n"
    );
    fs::write(&dest_md_abs, &header)
        .map_err(|e| format!("Extrahierter PDF-Text konnte nicht gespeichert werden: {e}"))?;

    let item = SourceItem {
        id: src_id,
        scope,
        note_id: match scope {
            SourceScope::Notebook => None,
            SourceScope::Note => Some(note_stem.clone()),
        },
        kind: SourceKind::Pdf,
        title: clean_title,
        file_rel_path: Some(extracted_rel_path),
        original_pdf_rel_path: Some(pdf_rel_path),
        url: None,
        page_count: Some(page_count),
        char_count: extracted_text.chars().count(),
        preview: make_preview(&extracted_text),
        created_at: Local::now().format("%d.%m.%Y %H:%M").to_string(),
    };

    let mut manifest = load_manifest(vault_root, notebook_id)?;
    manifest.sources.push(item);
    save_manifest(vault_root, notebook_id, &manifest)?;

    auto_activate_grounding_if_previously_empty(vault_root, notebook_id, &note_stem, had_active);
    get_note_sources(vault_root, notebook_id, &note_stem)
}

fn find_ascii_case_insensitive(haystack: &str, needle_lower: &str) -> Option<usize> {
    let h_bytes = haystack.as_bytes();
    let n_bytes = needle_lower.as_bytes();
    if n_bytes.is_empty() || h_bytes.len() < n_bytes.len() {
        return None;
    }
    h_bytes
        .windows(n_bytes.len())
        .position(|w| w.eq_ignore_ascii_case(n_bytes))
}

fn strip_html_to_readable_text(html: &str) -> (Option<String>, String) {
    // Extract <title> safely using ASCII case-insensitive byte offsets (valid UTF-8 boundaries for ASCII tags)
    let extracted_title = if let (Some(t_start), Some(t_end)) = (
        find_ascii_case_insensitive(html, "<title"),
        find_ascii_case_insensitive(html, "</title>"),
    ) {
        if t_start < t_end {
            if let Some(gt) = html[t_start..t_end].find('>') {
                let raw_t = html[t_start + gt + 1..t_end].trim();
                let decoded = raw_t
                    .replace("&amp;", "&")
                    .replace("&quot;", "\"")
                    .replace("&#39;", "'")
                    .replace("&ndash;", "–")
                    .replace("&mdash;", "—")
                    .replace("&nbsp;", " ");
                if decoded.is_empty() {
                    None
                } else {
                    Some(decoded)
                }
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    // Remove <script>...</script> and <style>...</style> blocks cleanly
    let mut cleaned = html.to_string();
    for tag in ["script", "style", "noscript", "svg"] {
        let open_pat = format!("<{tag}");
        let close_pat = format!("</{tag}>");
        while let Some(start) = find_ascii_case_insensitive(&cleaned, &open_pat) {
            if let Some(rel_end) = find_ascii_case_insensitive(&cleaned[start..], &close_pat) {
                let end = start + rel_end + close_pat.len();
                cleaned.replace_range(start..end, " ");
            } else {
                break;
            }
        }
    }

    // Strip remaining tags while preserving paragraph breaks on block elements
    let mut out = String::with_capacity(cleaned.len() / 2);
    let mut in_tag = false;
    let mut current_tag = String::new();

    for ch in cleaned.chars() {
        if ch == '<' {
            in_tag = true;
            current_tag.clear();
        } else if ch == '>' && in_tag {
            in_tag = false;
            let t = current_tag
                .trim_start_matches('/')
                .split_whitespace()
                .next()
                .unwrap_or("")
                .to_lowercase();
            if matches!(
                t.as_str(),
                "p" | "div" | "br" | "li" | "h1" | "h2" | "h3" | "h4" | "tr" | "section" | "article"
            ) {
                out.push('\n');
            } else {
                out.push(' ');
            }
        } else if in_tag {
            if current_tag.len() < 24 {
                current_tag.push(ch);
            }
        } else {
            out.push(ch);
        }
    }

    let decoded = out
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'");

    let lines: Vec<&str> = decoded
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect();

    (extracted_title, lines.join("\n"))
}

pub async fn add_url_source(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    scope: SourceScope,
    url: &str,
    custom_title: Option<&str>,
) -> Result<NoteSourcesBundle, String> {
    let clean_url = url.trim();
    if !clean_url.starts_with("http://") && !clean_url.starts_with("https://") {
        return Err("Bitte gib eine gültige URL mit https:// oder http:// ein.".to_string());
    }

    let note_stem = clean_note_stem(note_id)?;
    let before = get_note_sources(vault_root, notebook_id, &note_stem)?;
    let had_active = before.sources.iter().any(|s| s.enabled);

    // Best-effort fetch of public URL content for local caching & searchability
    let mut fetched_title: Option<String> = None;
    let mut fetched_body = String::new();

    if let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Sprechblatt/0.2")
        .build()
    {
        if let Ok(resp) = client.get(clean_url).send().await {
            if resp.status().is_success() {
                if let Ok(body_str) = resp.text().await {
                    let (t, text) = strip_html_to_readable_text(&body_str);
                    fetched_title = t;
                    // Cap cached web snapshot at 120k chars so huge pages stay snappy
                    fetched_body = text.chars().take(120_000).collect();
                }
            }
        }
    }

    let resolved_title = custom_title
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_string())
        .or(fetched_title)
        .unwrap_or_else(|| clean_url.to_string());

    let src_id = generate_source_id("url", &resolved_title);
    let mut file_rel_path: Option<String> = None;

    if !fetched_body.trim().is_empty() {
        let rel = format!("_sources/files/{src_id}.url.md");
        let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
        let _ = sources_root_dir(vault_root, notebook_id)?;
        let abs = nb_dir.join(&rel);
        let formatted = format!(
            "# Web-Quelle: {resolved_title}\nURL: {clean_url}\n\n{fetched_body}\n"
        );
        if fs::write(&abs, formatted).is_ok() {
            file_rel_path = Some(rel);
        }
    }

    let preview = if !fetched_body.trim().is_empty() {
        make_preview(&fetched_body)
    } else {
        format!("Live-Webquelle ({clean_url}) – wird vom KI-Agenten bei Bedarf abgerufen.")
    };

    let item = SourceItem {
        id: src_id,
        scope,
        note_id: match scope {
            SourceScope::Notebook => None,
            SourceScope::Note => Some(note_stem.clone()),
        },
        kind: SourceKind::Url,
        title: resolved_title,
        file_rel_path,
        original_pdf_rel_path: None,
        url: Some(clean_url.to_string()),
        page_count: None,
        char_count: fetched_body.chars().count(),
        preview,
        created_at: Local::now().format("%d.%m.%Y %H:%M").to_string(),
    };

    let mut manifest = load_manifest(vault_root, notebook_id)?;
    manifest.sources.push(item);
    save_manifest(vault_root, notebook_id, &manifest)?;

    auto_activate_grounding_if_previously_empty(vault_root, notebook_id, &note_stem, had_active);
    get_note_sources(vault_root, notebook_id, &note_stem)
}

pub fn read_source_content(
    vault_root: &Path,
    notebook_id: &str,
    source_id: &str,
) -> Result<String, String> {
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let manifest = load_manifest(vault_root, notebook_id)?;
    let src = manifest
        .sources
        .iter()
        .find(|s| s.id == source_id)
        .ok_or_else(|| "Quelle wurde nicht gefunden.".to_string())?;

    if let Some(rel) = &src.file_rel_path {
        let abs = nb_dir.join(rel);
        if abs.exists() {
            let raw = fs::read_to_string(&abs).map_err(|e| e.to_string())?;
            // For editable text sources, strip the leading `# Quelle: ...\n\n` wrapper cleanly
            if src.kind == SourceKind::Text {
                if let Some(rest) = raw.strip_prefix(&format!("# Quelle: {}\n\n", src.title)) {
                    return Ok(rest.trim_end().to_string());
                }
            }
            return Ok(raw);
        }
    }

    if let Some(u) = &src.url {
        return Ok(format!(
            "Öffentlicher Weblink: {u}\n\n(Kein lokaler Text-Cache gespeichert – der Cursor KI Agent ruft diese URL bei der Aufbereitung live über webFetch ab.)"
        ));
    }

    Ok(String::new())
}

pub fn toggle_source_for_note(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    source_id: &str,
    enabled: bool,
) -> Result<NoteSourcesBundle, String> {
    let note_stem = clean_note_stem(note_id)?;
    let mut cfg = load_note_grounding(vault_root, notebook_id, &note_stem)?;

    cfg.disabled_source_ids.retain(|id| id != source_id);
    if !enabled {
        cfg.disabled_source_ids.push(source_id.to_string());
    }

    save_note_grounding(vault_root, notebook_id, &note_stem, &cfg)?;
    get_note_sources(vault_root, notebook_id, &note_stem)
}

pub fn set_note_grounding_mode(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    mode: GroundingMode,
) -> Result<NoteSourcesBundle, String> {
    let note_stem = clean_note_stem(note_id)?;
    let mut cfg = load_note_grounding(vault_root, notebook_id, &note_stem)?;
    cfg.grounding_mode = Some(mode);
    save_note_grounding(vault_root, notebook_id, &note_stem, &cfg)?;
    get_note_sources(vault_root, notebook_id, &note_stem)
}

pub fn delete_source(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    source_id: &str,
) -> Result<NoteSourcesBundle, String> {
    let note_stem = clean_note_stem(note_id)?;
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let mut manifest = load_manifest(vault_root, notebook_id)?;

    if let Some(pos) = manifest.sources.iter().position(|s| s.id == source_id) {
        let removed = manifest.sources.remove(pos);
        if let Some(rel) = removed.file_rel_path {
            let _ = fs::remove_file(nb_dir.join(rel));
        }
        if let Some(pdf_rel) = removed.original_pdf_rel_path {
            let _ = fs::remove_file(nb_dir.join(pdf_rel));
        }
        save_manifest(vault_root, notebook_id, &manifest)?;
    }

    get_note_sources(vault_root, notebook_id, &note_stem)
}

pub fn cleanup_deleted_note_sources(vault_root: &Path, notebook_id: &str, note_id: &str) {
    let Ok(note_stem) = clean_note_stem(note_id) else {
        return;
    };
    let Ok(nb_dir) = safe_notebook_dir(vault_root, notebook_id) else {
        return;
    };
    if let Ok(mut manifest) = load_manifest(vault_root, notebook_id) {
        let mut changed = false;
        manifest.sources.retain(|src| {
            let remove = src.scope == SourceScope::Note
                && src.note_id.as_deref() == Some(note_stem.as_str());
            if remove {
                changed = true;
                if let Some(rel) = &src.file_rel_path {
                    let _ = fs::remove_file(nb_dir.join(rel));
                }
                if let Some(pdf_rel) = &src.original_pdf_rel_path {
                    let _ = fs::remove_file(nb_dir.join(pdf_rel));
                }
            }
            !remove
        });
        if changed {
            let _ = save_manifest(vault_root, notebook_id, &manifest);
        }
    }

    if let Ok(dir) = sources_root_dir(vault_root, notebook_id) {
        let _ = fs::remove_file(dir.join("notes").join(format!("{note_stem}.json")));
    }
}
