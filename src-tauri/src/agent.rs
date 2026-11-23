use crate::settings::{AppSettings, EnrichmentMode};
use crate::sources::AgentGroundingContext;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorAuthStatus {
    pub logged_in: bool,
    pub source: String,
    pub email: Option<String>,
    pub expires_at_ms: Option<u64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorModelItem {
    pub id: String,
    pub display_name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProgressEvent {
    pub stage: String,
    pub message: String,
    pub delta: Option<String>,
    pub login_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RunnerLine {
    #[serde(rename = "type")]
    line_type: String,
    #[serde(rename = "loggedIn")]
    logged_in: Option<bool>,
    source: Option<String>,
    email: Option<String>,
    #[serde(rename = "expiresAtMs")]
    expires_at_ms: Option<u64>,
    error: Option<String>,
    message: Option<String>,
    text: Option<String>,
    url: Option<String>,
    summary: Option<String>,
    replacement: Option<String>,
    models: Option<Vec<RunnerModel>>,
}

#[derive(Debug, Deserialize)]
struct RunnerModel {
    id: String,
    #[serde(rename = "displayName")]
    display_name: String,
    description: String,
}

fn resolve_node_binary(settings: &AppSettings) -> Result<PathBuf, String> {
    if !settings.node_path.trim().is_empty() {
        let custom = PathBuf::from(settings.node_path.trim());
        if custom.exists() {
            return Ok(custom);
        }
    }

    let candidates = [
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        "/usr/bin/node",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Ok(p);
        }
    }

    if let Some(home) = dirs::home_dir() {
        let nvm_dir = home.join(".nvm/versions/node");
        if let Ok(entries) = std::fs::read_dir(nvm_dir) {
            for entry in entries.flatten() {
                let candidate = entry.path().join("bin/node");
                if candidate.exists() {
                    return Ok(candidate);
                }
            }
        }
    }

    Err("Node.js (>= 22.13) wurde nicht gefunden. Bitte installiere Node über Homebrew oder trage den Pfad in den Einstellungen ein.".to_string())
}

fn resolve_runner_script(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled_candidates = [
            res_dir.join("agent-bridge/runner.mjs"),
            res_dir.join("resources/agent-bridge/runner.mjs"),
        ];
        for candidate in bundled_candidates {
            if candidate.exists() {
                return Ok(candidate);
            }
        }
    }

    let dev_script = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("agent-bridge")
        .join("runner.mjs");

    if dev_script.exists() {
        return Ok(dev_script);
    }

    Err("Cursor SDK Runner (agent-bridge/runner.mjs) wurde nicht gefunden.".to_string())
}

async fn run_bridge_command(
    app: &AppHandle,
    settings: &AppSettings,
    subcommand: &str,
    stdin_payload: Option<serde_json::Value>,
    stream_events: bool,
) -> Result<Vec<RunnerLine>, String> {
    let node_bin = resolve_node_binary(settings)?;
    let script_path = resolve_runner_script(app)?;
    let script_dir = script_path.parent().unwrap_or_else(|| Path::new("."));
    let script_root = if script_dir.join("node_modules").exists() {
        script_dir
    } else {
        script_dir.parent().unwrap_or(script_dir)
    };

    let mut cmd = Command::new(node_bin);
    cmd.arg(&script_path)
        .arg(subcommand)
        .current_dir(script_root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if !settings.cursor_api_key.trim().is_empty() {
        cmd.env("CURSOR_API_KEY", settings.cursor_api_key.trim());
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Cursor Agent Bridge konnte nicht gestartet werden: {e}"))?;

    if let Some(payload) = stdin_payload {
        if let Some(mut stdin) = child.stdin.take() {
            let bytes = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
            stdin
                .write_all(&bytes)
                .await
                .map_err(|e| format!("Fehler beim Senden an Cursor Bridge: {e}"))?;
            let _ = stdin.shutdown().await;
        }
    } else {
        drop(child.stdin.take());
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Kein stdout von Cursor Bridge.".to_string())?;
    let mut reader = BufReader::new(stdout).lines();
    let mut parsed_lines = Vec::new();
    let mut last_error: Option<String> = None;

    while let Ok(Some(line)) = reader.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(item) = serde_json::from_str::<RunnerLine>(trimmed) {
            if stream_events {
                match item.line_type.as_str() {
                    "status" => {
                        let _ = app.emit(
                            "agent:progress",
                            AgentProgressEvent {
                                stage: "status".to_string(),
                                message: item.message.clone().unwrap_or_default(),
                                delta: None,
                                login_url: None,
                            },
                        );
                    }
                    "assistant-delta" => {
                        let _ = app.emit(
                            "agent:progress",
                            AgentProgressEvent {
                                stage: "streaming".to_string(),
                                message: "Cursor KI Agent formuliert…".to_string(),
                                delta: item.text.clone(),
                                login_url: None,
                            },
                        );
                    }
                    "login-url" => {
                        let _ = app.emit(
                            "agent:progress",
                            AgentProgressEvent {
                                stage: "login-url".to_string(),
                                message: "Bitte Anmeldung im Browser bestätigen…".to_string(),
                                delta: None,
                                login_url: item.url.clone(),
                            },
                        );
                    }
                    _ => {}
                }
            }
            if item.line_type == "error" {
                last_error = item.message.clone().or_else(|| item.error.clone());
            }
            parsed_lines.push(item);
        }
    }

    let output = child
        .wait_with_output()
        .await
        .map_err(|e| format!("Cursor Bridge Prozessfehler: {e}"))?;

    if !output.status.success() {
        if let Some(err_msg) = last_error {
            return Err(err_msg);
        }
        let stderr_str = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr_str.is_empty() {
            "Cursor KI Agent hat den Vorgang mit einem Fehler beendet.".to_string()
        } else {
            stderr_str
        });
    }

    Ok(parsed_lines)
}

pub async fn check_auth_status(
    app: &AppHandle,
    settings: &AppSettings,
) -> Result<CursorAuthStatus, String> {
    let lines = run_bridge_command(app, settings, "auth-status", None, false).await?;
    for l in lines {
        if l.line_type == "auth-status" {
            return Ok(CursorAuthStatus {
                logged_in: l.logged_in.unwrap_or(false),
                source: l.source.unwrap_or_else(|| "none".to_string()),
                email: l.email,
                expires_at_ms: l.expires_at_ms,
                error: l.error,
            });
        }
    }
    Ok(CursorAuthStatus {
        logged_in: false,
        source: "none".to_string(),
        email: None,
        expires_at_ms: None,
        error: None,
    })
}

pub async fn login_cursor(
    app: &AppHandle,
    settings: &AppSettings,
) -> Result<CursorAuthStatus, String> {
    let lines = run_bridge_command(app, settings, "login", None, true).await?;
    for l in lines {
        if l.line_type == "login-success" {
            return Ok(CursorAuthStatus {
                logged_in: true,
                source: "sdk-login".to_string(),
                email: l.email,
                expires_at_ms: l.expires_at_ms,
                error: None,
            });
        }
    }
    check_auth_status(app, settings).await
}

pub async fn logout_cursor(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let _ = run_bridge_command(app, settings, "logout", None, false).await?;
    Ok(())
}

pub async fn list_models(
    app: &AppHandle,
    settings: &AppSettings,
) -> Result<Vec<CursorModelItem>, String> {
    let payload = serde_json::json!({
        "apiKey": settings.cursor_api_key,
    });
    let lines = run_bridge_command(app, settings, "models", Some(payload), false).await?;
    for l in lines {
        if l.line_type == "models" {
            if let Some(models) = l.models {
                return Ok(models
                    .into_iter()
                    .map(|m| CursorModelItem {
                        id: m.id,
                        display_name: m.display_name,
                        description: m.description,
                    })
                    .collect());
            }
        }
    }
    Ok(Vec::new())
}

pub async fn enrich_note_with_agent(
    app: &AppHandle,
    settings: &AppSettings,
    notebook_dir: &Path,
    note_file_name: &str,
    mode: EnrichmentMode,
    grounding: &AgentGroundingContext,
) -> Result<String, String> {
    let mode_str = match mode {
        EnrichmentMode::StructureOnly => "structure_only",
        EnrichmentMode::EnrichAndCorrect => "enrich_and_correct",
    };

    let payload = serde_json::json!({
        "notebookDir": notebook_dir.to_string_lossy(),
        "noteFileName": note_file_name,
        "mode": mode_str,
        "modelId": settings.cursor_model,
        "apiKey": settings.cursor_api_key,
        "designPrompt": settings.design_prompt,
        "enabledElements": settings.enabled_elements,
        "grounding": grounding,
    });

    let lines = run_bridge_command(app, settings, "enrich-note", Some(payload), true).await?;
    for l in lines.into_iter().rev() {
        if l.line_type == "done" {
            return Ok(l.summary.unwrap_or_else(|| "Notiz wurde aufbereitet.".to_string()));
        }
    }
    Ok("Notiz wurde aufbereitet.".to_string())
}

pub async fn transform_selection_with_agent(
    app: &AppHandle,
    settings: &AppSettings,
    notebook_dir: &Path,
    note_file_name: &str,
    selected_text: &str,
    user_prompt: &str,
    full_note_content: &str,
    mode: EnrichmentMode,
    grounding: &AgentGroundingContext,
) -> Result<String, String> {
    let mode_str = match mode {
        EnrichmentMode::StructureOnly => "structure_only",
        EnrichmentMode::EnrichAndCorrect => "enrich_and_correct",
    };

    let payload = serde_json::json!({
        "notebookDir": notebook_dir.to_string_lossy(),
        "noteFileName": note_file_name,
        "selectedText": selected_text,
        "userPrompt": user_prompt,
        "fullNoteContent": full_note_content,
        "mode": mode_str,
        "modelId": settings.cursor_model,
        "apiKey": settings.cursor_api_key,
        "designPrompt": settings.design_prompt,
        "enabledElements": settings.enabled_elements,
        "grounding": grounding,
    });

    let lines =
        run_bridge_command(app, settings, "transform-selection", Some(payload), true).await?;
    for l in lines.into_iter().rev() {
        if l.line_type == "selection-done" {
            if let Some(rep) = l.replacement {
                return Ok(rep);
            }
        }
    }
    Err("Keine Ersatz-Ausgabe vom Cursor KI Agent erhalten.".to_string())
}
