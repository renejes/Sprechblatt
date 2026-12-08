use crate::stt::SttManager;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfExportResult {
    pub output_path: String,
    pub page_count: usize,
}

#[derive(Debug, Deserialize)]
struct PdfRenderHelperOut {
    #[serde(rename = "type")]
    event_type: String,
    message: Option<String>,
    #[serde(rename = "pageCount")]
    page_count: Option<usize>,
}

pub async fn export_html_to_pdf(
    app: AppHandle,
    html: String,
    output_path: String,
    footer_title: String,
    skip_first_footer: bool,
) -> Result<PdfExportResult, String> {
    let bin = SttManager::resolve_apple_helper(&app).ok_or_else(|| {
        "Lokaler macOS PDF-Helper (sprechblatt-speech-helper) wurde nicht gefunden.".to_string()
    })?;

    let trimmed_out = output_path.trim();
    if trimmed_out.is_empty() {
        return Err("Kein gültiger Speicherpfad für die PDF-Datei angegeben.".to_string());
    }

    let final_output = if trimmed_out.to_lowercase().ends_with(".pdf") {
        PathBuf::from(trimmed_out)
    } else {
        PathBuf::from(format!("{trimmed_out}.pdf"))
    };

    tokio::task::spawn_blocking(move || {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp_html = std::env::temp_dir().join(format!(
            "sprechblatt-export-{}-{nonce}.html",
            std::process::id()
        ));

        fs::write(&temp_html, html.as_bytes())
            .map_err(|e| format!("Temporäre Export-Vorlage konnte nicht geschrieben werden: {e}"))?;

        let mut cmd = Command::new(&bin);
        cmd.arg("render-pdf")
            .arg(&temp_html)
            .arg(&final_output)
            .arg("--title")
            .arg(&footer_title);
        if skip_first_footer {
            cmd.arg("--skip-first-footer");
        }

        let output = cmd.output();
        let _ = fs::remove_file(&temp_html);

        let output = output.map_err(|e| format!("PDF-Export konnte nicht gestartet werden: {e}"))?;
        let stdout_str = String::from_utf8_lossy(&output.stdout);
        let stderr_str = String::from_utf8_lossy(&output.stderr);

        for line in stdout_str.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(parsed) = serde_json::from_str::<PdfRenderHelperOut>(trimmed) {
                if parsed.event_type == "pdf-rendered" {
                    return Ok(PdfExportResult {
                        output_path: final_output.to_string_lossy().to_string(),
                        page_count: parsed.page_count.unwrap_or(1),
                    });
                } else if parsed.event_type == "error" {
                    return Err(parsed
                        .message
                        .unwrap_or_else(|| "PDF-Export fehlgeschlagen.".to_string()));
                }
            }
        }

        if !output.status.success() {
            let detail = stderr_str.trim();
            return Err(if detail.is_empty() {
                "PDF-Export wurde mit einem Fehler abgebrochen.".to_string()
            } else {
                format!("PDF-Export fehlgeschlagen: {detail}")
            });
        }

        if final_output.exists() {
            return Ok(PdfExportResult {
                output_path: final_output.to_string_lossy().to_string(),
                page_count: 1,
            });
        }

        Err("PDF-Datei konnte nicht erzeugt werden.".to_string())
    })
    .await
    .map_err(|e| format!("Interner Export-Fehler: {e}"))?
}

pub fn open_exported_pdf(path: &str) -> Result<(), String> {
    let target = PathBuf::from(path);
    if !target.exists() {
        return Err("Die exportierte PDF-Datei wurde nicht gefunden.".to_string());
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    if ext.as_deref() != Some("pdf") {
        return Err("Nur PDF-Dateien können über diese Aktion geöffnet werden.".to_string());
    }

    Command::new("open")
        .arg(&target)
        .spawn()
        .map_err(|e| format!("PDF konnte nicht geöffnet werden: {e}"))?;
    Ok(())
}
