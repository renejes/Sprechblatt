use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SttEngine {
    AppleLive,
    WhisperMetal,
}

impl Default for SttEngine {
    fn default() -> Self {
        Self::AppleLive
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EnrichmentMode {
    StructureOnly,
    EnrichAndCorrect,
}

impl Default for EnrichmentMode {
    fn default() -> Self {
        Self::EnrichAndCorrect
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnabledElements {
    pub tables: bool,
    pub mermaid: bool,
    pub svg_sketches: bool,
    pub excalidraw: bool,
    pub math_formulas: bool,
    pub callouts: bool,
    pub active_recall_quiz: bool,
}

impl Default for EnabledElements {
    fn default() -> Self {
        Self {
            tables: true,
            mermaid: true,
            svg_sketches: true,
            excalidraw: false,
            math_formulas: true,
            callouts: true,
            active_recall_quiz: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub vault_path: String,
    pub stt_engine: SttEngine,
    pub stt_language: String,
    pub whisper_model: String,
    pub enrichment_mode: EnrichmentMode,
    pub cursor_model: String,
    pub cursor_api_key: String,
    pub node_path: String,
    #[serde(default)]
    pub design_prompt: String,
    #[serde(default)]
    pub enabled_elements: EnabledElements,
}

impl Default for AppSettings {
    fn default() -> Self {
        let default_vault = dirs::document_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Sprechblatt");

        Self {
            vault_path: default_vault.to_string_lossy().to_string(),
            stt_engine: SttEngine::AppleLive,
            stt_language: "de-DE".to_string(),
            whisper_model: "large-v3-turbo-q5_0".to_string(),
            enrichment_mode: EnrichmentMode::EnrichAndCorrect,
            cursor_model: "composer-2.5".to_string(),
            cursor_api_key: String::new(),
            node_path: String::new(),
            design_prompt: String::new(),
            enabled_elements: EnabledElements::default(),
        }
    }
}

pub struct SettingsState {
    pub inner: Mutex<AppSettings>,
    pub file_path: PathBuf,
}

impl SettingsState {
    pub fn load() -> Self {
        let app_data = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("com.sprechblatt.app");
        let _ = fs::create_dir_all(&app_data);
        let file_path = app_data.join("settings.json");

        let settings = if file_path.exists() {
            fs::read_to_string(&file_path)
                .ok()
                .and_then(|s| serde_json::from_str::<AppSettings>(&s).ok())
                .unwrap_or_default()
        } else {
            let def = AppSettings::default();
            if let Ok(serialized) = serde_json::to_string_pretty(&def) {
                let _ = fs::write(&file_path, serialized);
            }
            def
        };

        Self {
            inner: Mutex::new(settings),
            file_path,
        }
    }

    pub fn get(&self) -> AppSettings {
        self.inner.lock().unwrap().clone()
    }

    pub fn update(&self, next: AppSettings) -> Result<AppSettings, String> {
        let serialized =
            serde_json::to_string_pretty(&next).map_err(|e| format!("JSON-Fehler: {e}"))?;
        if let Some(parent) = self.file_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Ordner-Fehler: {e}"))?;
        }
        fs::write(&self.file_path, serialized).map_err(|e| format!("Speicher-Fehler: {e}"))?;
        let mut guard = self.inner.lock().unwrap();
        *guard = next.clone();
        Ok(next)
    }

    pub fn models_dir() -> PathBuf {
        let dir = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("com.sprechblatt.app")
            .join("whisper-models");
        let _ = fs::create_dir_all(&dir);
        dir
    }
}
