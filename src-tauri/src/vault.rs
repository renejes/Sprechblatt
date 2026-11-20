use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookMeta {
    pub title: String,
    pub icon: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookSummary {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub path: String,
    pub note_count: usize,
    pub updated_at_ms: u128,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub notebook_id: String,
    pub title: String,
    pub preview: String,
    pub updated_at_ms: u128,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDocument {
    pub id: String,
    pub notebook_id: String,
    pub title: String,
    pub content: String,
    pub file_path: String,
    pub updated_at_ms: u128,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSnapshot {
    pub id: String,
    pub label: String,
    pub created_at: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteHistory {
    pub raw_transcript: String,
    pub snapshots: Vec<NoteSnapshot>,
}

pub fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in input.trim().chars() {
        let mapped = match ch {
            'ä' | 'Ä' => "ae".to_string(),
            'ö' | 'Ö' => "oe".to_string(),
            'ü' | 'Ü' => "ue".to_string(),
            'ß' => "ss".to_string(),
            c if c.is_ascii_alphanumeric() => c.to_ascii_lowercase().to_string(),
            _ => "-".to_string(),
        };
        if mapped == "-" {
            if !last_dash && !out.is_empty() {
                out.push('-');
                last_dash = true;
            }
        } else {
            out.push_str(&mapped);
            last_dash = false;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        format!("eintrag-{}", Local::now().format("%H%M%S"))
    } else {
        trimmed
    }
}

fn modified_ms(path: &Path) -> u128 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn extract_title_and_preview(content: &str, fallback_stem: &str) -> (String, String) {
    let mut title: Option<String> = None;
    let mut preview_lines: Vec<String> = Vec::new();
    let mut in_fence = false;

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence || trimmed.is_empty() {
            continue;
        }
        if title.is_none() && trimmed.starts_with("# ") {
            title = Some(trimmed.trim_start_matches("# ").trim().to_string());
            continue;
        }
        if !trimmed.starts_with('#') && !trimmed.starts_with('<') && preview_lines.len() < 2 {
            let clean = trimmed
                .trim_start_matches('>')
                .trim_start_matches('-')
                .trim_start_matches('*')
                .trim();
            if !clean.is_empty() {
                preview_lines.push(clean.to_string());
            }
        }
    }

    let resolved_title = title.unwrap_or_else(|| fallback_stem.replace('-', " "));
    let preview: String = preview_lines.join(" ").chars().take(120).collect();
    (resolved_title, preview)
}

pub fn ensure_vault_initialized(vault_root: &Path) -> Result<(), String> {
    fs::create_dir_all(vault_root)
        .map_err(|e| format!("Vault-Ordner konnte nicht erstellt werden: {e}"))?;

    let has_any_notebook = fs::read_dir(vault_root)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .any(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            entry.path().is_dir() && !name.starts_with('.') && !name.starts_with('_')
        });

    if !has_any_notebook {
        let nb_dir = vault_root.join("lern-labor");
        fs::create_dir_all(&nb_dir).map_err(|e| e.to_string())?;
        let meta = NotebookMeta {
            title: "Mein Lern-Labor".to_string(),
            icon: "book".to_string(),
            created_at: Local::now().to_rfc3339(),
        };
        let _ = fs::write(
            nb_dir.join("_notebook.json"),
            serde_json::to_string_pretty(&meta).unwrap_or_default(),
        );

        let welcome_md = r####"# Willkommen auf deinem Sprechblatt

Dieses Blatt funktioniert wie ein echtes Notizblatt, mit dem du sprechen kannst:

1. **Einsprechen:** Klicke unten auf das **Mikrofon** (oder drücke `⌘ + Shift + Leertaste`) und erkläre ein Thema frei in deinen eigenen Worten. Dein Text erscheint direkt hier auf dem Blatt.
2. **Aufbereiten lassen:** Klicke oben rechts auf **„Formatieren & Ergänzen“** (`⌘ + Enter`). Der **Cursor KI Agent** strukturiert deine Gedanken und ergänzt passende Visualisierungen.
3. **Gezielt mit der Maus markieren:** Markiere beliebige Sätze mit der Maus – direkt darüber erscheint eine kleine Leiste, mit der du nur diesen Abschnitt per Prompt umwandeln kannst (z. B. *„Mach daraus eine Tabelle“* oder *„Zeichne eine Skizze“*).

> [!merksatz] Die Feynman-Lernmethode
> Wer einen Sachverhalt frei aus dem Kopf laut ausspricht, entdeckt sofort echte Verständnis-Lücken. Sprechblatt bewahrt im Hintergrund immer deine **Original-Einsprache** (oben über *„Original & Verlauf“* einsehbar).

## Beispiel: Wie Lernen im Gedächtnis verankert wird

| Lernphase | Was du tust | Wirkung im Gehirn |
| :--- | :--- | :--- |
| **1. Frei einsprechen** | Thema ohne Spickzettel laut erklären | Aktiver Abruf statt passivem Wiederlesen |
| **2. KI-Strukturierung** | Struktur, Formeln & Skizzen prüfen | Mentale Modelle & Zusammenhänge schärfen |
| **3. Active Recall** | Aufklapp-Fragen am Blattende testen | Langzeitpotenzierung der Synapsen |

```mermaid
flowchart LR
    A["Frei aufs Blatt sprechen"] --> B["Rohtext auf dem Papier"]
    B --> C["Cursor KI Agent"]
    C --> D["Struktur, Tabellen & Skizzen"]
    D --> E["Nachhaltiges Verständnis"]
```

### Beispiel einer eingebetteten SVG-Konzeptskizze (Vergessenskurve mit Wiederholung)

```svg
<svg viewBox="0 0 680 230" xmlns="http://www.w3.org/2000/svg">
  <rect x="8" y="8" width="664" height="214" rx="14" fill="#faf8f3" stroke="#e5dfd3" />
  <line x1="60" y1="185" x2="630" y2="185" stroke="#78716c" stroke-width="2" />
  <line x1="60" y1="35" x2="60" y2="185" stroke="#78716c" stroke-width="2" />
  <text x="24" y="45" font-family="system-ui, sans-serif" font-size="12" fill="#57534e">100%</text>
  <text x="580" y="206" font-family="system-ui, sans-serif" font-size="12" fill="#57534e">Zeit (Tage)</text>
  <path d="M60,45 Q130,165 260,175" fill="none" stroke="#dc2626" stroke-width="2.5" stroke-dasharray="5,5" />
  <text x="150" y="162" font-family="system-ui, sans-serif" font-size="12" fill="#dc2626">Ohne Wiederholung</text>
  <path d="M60,45 Q110,120 180,130 L180,45 Q260,95 370,105 L370,45 Q490,72 615,78" fill="none" stroke="#059669" stroke-width="3" />
  <text x="415" y="64" font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="#059669">Mit aktivem Sprechen &amp; Recall</text>
</svg>
```

### Mathematische Zusammenhänge (LaTeX / KaTeX)

Die Gedächtnisstärke $R(t)$ nach Hermann Ebbinghaus lässt sich über die Stabilität $S$ modellieren:

$$R(t) = e^{-\frac{t}{S}}$$

### Interaktive Handskizze (Excalidraw – direkt mit der Maus bearbeitbar!)

```excalidraw
{"type":"excalidraw","version":2,"elements":[{"id":"rect-1","type":"rectangle","x":45,"y":45,"width":185,"height":74,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"#fef3c7","fillStyle":"solid","strokeWidth":2,"roughness":1,"opacity":100},{"id":"txt-1","type":"text","x":72,"y":70,"width":135,"height":25,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"text":"Eigene Worte","fontSize":18,"fontFamily":1,"textAlign":"center","verticalAlign":"middle"},{"id":"arr-1","type":"arrow","x":238,"y":82,"width":95,"height":0,"angle":0,"strokeColor":"#d97706","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":2,"roughness":1,"opacity":100,"points":[[0,0],[95,0]]},{"id":"rect-2","type":"rectangle","x":342,"y":45,"width":215,"height":74,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"#dcfce7","fillStyle":"solid","strokeWidth":2,"roughness":1,"opacity":100},{"id":"txt-2","type":"text","x":365,"y":70,"width":170,"height":25,"angle":0,"strokeColor":"#1e1e1e","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"text":"Tiefes Verständnis","fontSize":18,"fontFamily":1,"textAlign":"center","verticalAlign":"middle"}]}
```

<details>
<summary>Selbsttest-Frage: Warum ist freies Einsprechen effektiver als bloßes Markieren in Texten?</summary>

Weil das Gehirn beim freien Formulieren gezwungen ist, Konzepte aktiv aus dem Gedächtnis zu rekonstruieren (**Retrieval Practice**) und kausale Verbindungen selbst herzustellen, statt nur Wiedererkennung (*Illusion of Competence*) zu erleben.
</details>
"####;

        let note_path = nb_dir.join("willkommen-auf-deinem-sprechblatt.md");
        let _ = fs::write(&note_path, welcome_md.trim_start());

        let hist_dir = nb_dir
            .join("_history")
            .join("willkommen-auf-deinem-sprechblatt");
        let _ = fs::create_dir_all(&hist_dir);
        let _ = fs::write(
            hist_dir.join("raw-transcript.md"),
            "[Beispiel-Einsprache · 12:00]\nÄhm ja, heute möchte ich festhalten wie das Sprechblatt funktioniert: Also statt zu tippen rede ich einfach frei auf das Blatt drauf wie bei der Feynman-Methode, weil man beim Reden sofort merkt wo man noch Lücken hat, und die Vergessenskurve nach Ebbinghaus R von t ist e hoch minus t durch S flacht viel stärker ab wenn man aktiv abruft...\n",
        );
    }

    Ok(())
}

pub fn list_notebooks(vault_root: &Path) -> Result<Vec<NotebookSummary>, String> {
    ensure_vault_initialized(vault_root)?;
    let mut notebooks = Vec::new();

    for entry in fs::read_dir(vault_root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if !path.is_dir() || name.starts_with('.') || name.starts_with('_') {
            continue;
        }

        let meta_path = path.join("_notebook.json");
        let meta = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|s| serde_json::from_str::<NotebookMeta>(&s).ok());

        let title = meta
            .as_ref()
            .map(|m| m.title.clone())
            .unwrap_or_else(|| name.replace('-', " "));
        let icon = meta
            .as_ref()
            .map(|m| m.icon.clone())
            .unwrap_or_else(|| "book".to_string());

        let mut note_count = 0usize;
        let mut latest_ms = modified_ms(&path);
        if let Ok(children) = fs::read_dir(&path) {
            for child in children.flatten() {
                let cp = child.path();
                let cname = child.file_name().to_string_lossy().to_string();
                if cp.is_file() && cname.ends_with(".md") && !cname.starts_with('_') {
                    note_count += 1;
                    latest_ms = latest_ms.max(modified_ms(&cp));
                }
            }
        }

        notebooks.push(NotebookSummary {
            id: name,
            title,
            icon,
            path: path.to_string_lossy().to_string(),
            note_count,
            updated_at_ms: latest_ms,
        });
    }

    notebooks.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms));
    Ok(notebooks)
}

pub fn create_notebook(vault_root: &Path, title: &str) -> Result<NotebookSummary, String> {
    ensure_vault_initialized(vault_root)?;
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return Err("Bitte gib einen Namen für das Notizbuch an.".to_string());
    }

    let base_slug = slugify(clean_title);
    let mut slug = base_slug.clone();
    let mut idx = 2;
    while vault_root.join(&slug).exists() {
        slug = format!("{base_slug}-{idx}");
        idx += 1;
    }

    let nb_dir = vault_root.join(&slug);
    fs::create_dir_all(&nb_dir).map_err(|e| format!("Notizbuch konnte nicht erstellt werden: {e}"))?;

    let meta = NotebookMeta {
        title: clean_title.to_string(),
        icon: "book".to_string(),
        created_at: Local::now().to_rfc3339(),
    };
    let _ = fs::write(
        nb_dir.join("_notebook.json"),
        serde_json::to_string_pretty(&meta).unwrap_or_default(),
    );

    Ok(NotebookSummary {
        id: slug,
        title: clean_title.to_string(),
        icon: "book".to_string(),
        path: nb_dir.to_string_lossy().to_string(),
        note_count: 0,
        updated_at_ms: modified_ms(&nb_dir),
    })
}

pub fn delete_notebook(vault_root: &Path, notebook_id: &str) -> Result<(), String> {
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    if nb_dir.exists() {
        fs::remove_dir_all(&nb_dir)
            .map_err(|e| format!("Notizbuch konnte nicht gelöscht werden: {e}"))?;
    }
    Ok(())
}

pub fn safe_notebook_dir(vault_root: &Path, notebook_id: &str) -> Result<PathBuf, String> {
    if notebook_id.contains("..") || notebook_id.contains('/') || notebook_id.contains('\\') {
        return Err("Ungültige Notizbuch-ID.".to_string());
    }
    Ok(vault_root.join(notebook_id))
}

pub fn safe_note_path(vault_root: &Path, notebook_id: &str, note_id: &str) -> Result<PathBuf, String> {
    if note_id.contains("..") || note_id.contains('/') || note_id.contains('\\') {
        return Err("Ungültige Notiz-ID.".to_string());
    }
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let filename = if note_id.ends_with(".md") {
        note_id.to_string()
    } else {
        format!("{note_id}.md")
    };
    Ok(nb_dir.join(filename))
}

pub fn list_notes(vault_root: &Path, notebook_id: &str) -> Result<Vec<NoteSummary>, String> {
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    if !nb_dir.exists() {
        return Ok(Vec::new());
    }

    let mut notes = Vec::new();
    for entry in fs::read_dir(&nb_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let fname = entry.file_name().to_string_lossy().to_string();
        if !path.is_file() || !fname.ends_with(".md") || fname.starts_with('_') {
            continue;
        }
        let stem = fname.trim_end_matches(".md").to_string();
        let content = fs::read_to_string(&path).unwrap_or_default();
        let (title, preview) = extract_title_and_preview(&content, &stem);
        notes.push(NoteSummary {
            id: stem,
            notebook_id: notebook_id.to_string(),
            title,
            preview,
            updated_at_ms: modified_ms(&path),
        });
    }

    notes.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms));
    Ok(notes)
}

pub fn create_note(
    vault_root: &Path,
    notebook_id: &str,
    title: &str,
) -> Result<NoteDocument, String> {
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    fs::create_dir_all(&nb_dir).map_err(|e| e.to_string())?;

    let clean_title = if title.trim().is_empty() {
        format!("Lerneinheit vom {}", Local::now().format("%d.%m.%Y %H:%M"))
    } else {
        title.trim().to_string()
    };

    let base_slug = slugify(&clean_title);
    let mut slug = base_slug.clone();
    let mut idx = 2;
    while nb_dir.join(format!("{slug}.md")).exists() {
        slug = format!("{base_slug}-{idx}");
        idx += 1;
    }

    let file_path = nb_dir.join(format!("{slug}.md"));
    let initial_content = format!("# {clean_title}\n\n");
    fs::write(&file_path, &initial_content)
        .map_err(|e| format!("Notiz konnte nicht angelegt werden: {e}"))?;

    Ok(NoteDocument {
        id: slug,
        notebook_id: notebook_id.to_string(),
        title: clean_title,
        content: initial_content,
        file_path: file_path.to_string_lossy().to_string(),
        updated_at_ms: modified_ms(&file_path),
    })
}

pub fn read_note(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
) -> Result<NoteDocument, String> {
    let path = safe_note_path(vault_root, notebook_id, note_id)?;
    if !path.exists() {
        return Err("Notiz wurde nicht gefunden.".to_string());
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let stem = note_id.trim_end_matches(".md");
    let (title, _) = extract_title_and_preview(&content, stem);
    Ok(NoteDocument {
        id: stem.to_string(),
        notebook_id: notebook_id.to_string(),
        title,
        content,
        file_path: path.to_string_lossy().to_string(),
        updated_at_ms: modified_ms(&path),
    })
}

pub fn save_note(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    content: &str,
) -> Result<NoteDocument, String> {
    let path = safe_note_path(vault_root, notebook_id, note_id)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&path, content).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    read_note(vault_root, notebook_id, note_id)
}

pub fn delete_note(vault_root: &Path, notebook_id: &str, note_id: &str) -> Result<(), String> {
    let path = safe_note_path(vault_root, notebook_id, note_id)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Löschen fehlgeschlagen: {e}"))?;
    }
    let hist = note_history_dir(vault_root, notebook_id, note_id)?;
    if hist.exists() {
        let _ = fs::remove_dir_all(hist);
    }
    crate::sources::cleanup_deleted_note_sources(vault_root, notebook_id, note_id);
    Ok(())
}

fn note_history_dir(vault_root: &Path, notebook_id: &str, note_id: &str) -> Result<PathBuf, String> {
    let nb_dir = safe_notebook_dir(vault_root, notebook_id)?;
    let stem = note_id.trim_end_matches(".md");
    let dir = nb_dir.join("_history").join(stem);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn append_raw_transcript(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    spoken_chunk: &str,
) -> Result<(), String> {
    let clean = spoken_chunk.trim();
    if clean.is_empty() {
        return Ok(());
    }
    let dir = note_history_dir(vault_root, notebook_id, note_id)?;
    let raw_file = dir.join("raw-transcript.md");
    let timestamp = Local::now().format("%d.%m.%Y %H:%M:%S");
    let mut existing = fs::read_to_string(&raw_file).unwrap_or_default();
    if !existing.is_empty() && !existing.ends_with('\n') {
        existing.push('\n');
    }
    existing.push_str(&format!("[Einsprache · {timestamp}]\n{clean}\n\n"));
    fs::write(&raw_file, existing).map_err(|e| e.to_string())
}

pub fn create_snapshot(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    label: &str,
    content: &str,
) -> Result<NoteSnapshot, String> {
    let dir = note_history_dir(vault_root, notebook_id, note_id)?;
    let now = Local::now();
    let ts_id = now.format("%Y%m%d-%H%M%S-%3f").to_string();
    let slug_label = slugify(label);
    let snap_id = format!("{ts_id}__{slug_label}");

    let payload = NoteSnapshot {
        id: snap_id.clone(),
        label: label.to_string(),
        created_at: now.format("%d.%m.%Y %H:%M:%S").to_string(),
        content: content.to_string(),
    };

    let file_path = dir.join(format!("{snap_id}.json"));
    let serialized = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    fs::write(&file_path, serialized).map_err(|e| e.to_string())?;
    Ok(payload)
}

pub fn get_note_history(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
) -> Result<NoteHistory, String> {
    let dir = note_history_dir(vault_root, notebook_id, note_id)?;
    let raw_transcript = fs::read_to_string(dir.join("raw-transcript.md")).unwrap_or_default();

    let mut snapshots = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) == Some("json") {
                if let Ok(raw) = fs::read_to_string(&p) {
                    if let Ok(snap) = serde_json::from_str::<NoteSnapshot>(&raw) {
                        snapshots.push(snap);
                    }
                }
            }
        }
    }

    snapshots.sort_by(|a, b| b.id.cmp(&a.id));
    Ok(NoteHistory {
        raw_transcript,
        snapshots,
    })
}

pub fn restore_snapshot(
    vault_root: &Path,
    notebook_id: &str,
    note_id: &str,
    snapshot_id: &str,
) -> Result<NoteDocument, String> {
    if snapshot_id.contains("..") || snapshot_id.contains('/') || snapshot_id.contains('\\') {
        return Err("Ungültige Snapshot-ID.".to_string());
    }
    let current = read_note(vault_root, notebook_id, note_id)?;
    let _ = create_snapshot(
        vault_root,
        notebook_id,
        note_id,
        "Vor Wiederherstellung",
        &current.content,
    );

    let dir = note_history_dir(vault_root, notebook_id, note_id)?;
    let snap_path = dir.join(format!("{snapshot_id}.json"));
    let raw = fs::read_to_string(&snap_path)
        .map_err(|_| "Snapshot konnte nicht gelesen werden.".to_string())?;
    let snap: NoteSnapshot = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    save_note(vault_root, notebook_id, note_id, &snap.content)
}
