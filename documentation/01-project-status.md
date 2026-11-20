# 01 – Projektstatus & Technische Architektur (`sprechblatt`)

**Stand:** 20. November 2026  
**Projektpfad:** `/Users/renejesser/Desktop/programming/sprechblatt`  
**GitHub-Repository:** [`https://github.com/renejes/Sprechblatt`](https://github.com/renejes/Sprechblatt)  
**Zielplattform:** macOS Desktop (Apple Silicon / macOS 26+), architektonisch vorbereitet für spätere Portierung auf iPadOS (Tauri v2 Mobile).

---

## 1. Produktvision & Kernkonzept

**Sprechblatt** ist eine sprachgesteuerte Lern-App nach dem Prinzip der **Feynman-Methode**: Statt Gedanken beim Lernen mühsam abzutippen, spricht man frei auf ein digitales „Blatt Papier“ ein.

1. **Freies Einsprechen (Lokales STT):** Ein Klick auf das Mikrofon (`⌘ + Shift + Space`) transkribiert das Gesprochene komplett lokal und kostenlos auf dem Mac direkt auf das Blatt Papier.
2. **Strukturieren & Visualisieren per Cursor KI Agent:** Erst per aktivem Klick auf **„Formatieren & Ergänzen“** (`⌘ + Shift + F`, bewusst *kein* Sprach-Trigger, um Fehlauslösungen beim Reden zu verhindern) überarbeitet ein lokaler Cursor Agent über das persönliche Cursor-Abo den Rohtext zu einem hochwertigen Lernblatt – inklusive Tabellen, Mermaid-Flowdiagrammen, SVG-Konzeptskizzen, interaktiven Excalidraw-Handskizzen, LaTeX-Formeln, Merksatz-Boxen und aufklappbaren Active-Recall-Selbsttestfragen.
3. **Gezielte Bereichs-Aufbereitung per Maus-Markierung:** Markiert man mit der Maus einen beliebigen Abschnitt auf dem Blatt (oder wählt an einem visuellen Block *„KI-Prompt“*), erscheint direkt darüber ein schwebendes Prompt-Pop-over, das ausschließlich diesen markierten Bereich transformiert.
4. **Persönlicher Design-Prompt & Modulare Baustein-Schalter (`enabledElements`):** In den Einstellungen (sowie per Schnell-Dropdown *„Bausteine (x/7)“* direkt oben in der Arbeitsleiste) lässt sich jeder KI-Baustein einzeln an- und ausschalten (`tables`, `mermaid`, `svgSketches`, `excalidraw`, `callouts`, `mathFormulas`, `activeRecallQuiz` – standardmäßig ist `excalidraw` ausgeschaltet). Der Cursor KI Agent erhält nur freigeschaltete Bausteine und ein explizites Verbot für abgeschaltete Elemente. Zusätzlich gibt ein frei definierbarer **Design-Prompt** Stil, Struktur und Tonfall vor.
5. **Quellen & Grounding (Notizbuch- & Blatt-Ebene):** Über das Slide-Over **„Quellen & Grounding“** (`SourcesDrawer.tsx`, `src-tauri/src/sources.rs`) lassen sich Lernquellen sowohl fürs ganze **Modul-Notizbuch** (z. B. komplette PDF-Studienbriefe, pro Blatt per Checkbox aktivierbar) als auch für ein einzelnes **Notizblatt** (z. B. 3–6 kopierte Online-Kapitel als Rohtext oder Weblinks) hinterlegen. PDFs werden lokal über Apples `PDFKit` (`sprechblatt-speech-helper extract-pdf`) seitenweise mit Seitenzahlen (`## Seite X`) in `<notebook>/_sources/files/` extrahiert, sodass der Agent sie blitzschnell per `grep`/`read` durchsuchen kann. Pro Blatt ist das Grounding-Verhalten umschaltbar zwischen **„Strikt nur Quellen“** (`webSearch` gesperrt), **„Quellen + Modell/Web“** (Skript-Vorrang + markierte Transfer-Beispiele) und **„Offen (Modell + Web)“** (Modellwissen + aktive Internet-Recherche). Herkunftshinweise (`[Quelle: Kapitel 3, S. 14]` vs. `[Ergänzung · Transfer]`) werden auf dem gerenderten Blatt als dezente Badges dargestellt.
6. **Notizbuch-Startbildschirm & Burgunder-Design:** Beim Öffnen startet die App auf einer klaren Notizbuch-Übersicht (`NotebookHome.tsx`) in kühlem Schiefer-/Weiß-Look mit **Burgunder / Weinrot (`#7F1D3A`)** als Fokusfarbe.
7. **Verlustfreie Historie:** Jede eingesprochene Passage wird unverändert in einer separaten `raw-transcript.md` protokolliert; vor jeder KI-Operation wird automatisch ein wiederherstellbarer Snapshot gespeichert.

---

## 2. Verzeichnis- & Modulstruktur

```text
sprechblatt/
├── README.md                              # Öffentliches GitHub-README
├── package.json                           # Frontend- & @cursor/sdk-Abhängigkeiten + Build-Skripte
├── tsconfig.json                          # Strikte TypeScript-Konfiguration
├── vite.config.ts                         # Vite-Konfiguration für Tauri v2 (Port 1420)
├── index.html                             # App-Einstiegspunkt
├── public/
│   └── app-icon.svg                       # Vektor-Vorlage für alle generierten Tauri/macOS/iOS-Icons
├── documentation/
│   └── 01-project-status.md               # Diese Architektur- & Übergabe-Dokumentation
├── agent-bridge/
│   └── runner.mjs                         # Node-ESM-Sidecar für @cursor/sdk (Auth, Modelle, Enrich, Selection)
├── src/                                   # React 19 + TypeScript Frontend
│   ├── main.tsx                           # Einstiegspunkt inkl. KaTeX- & Excalidraw-Stylesheets
│   ├── App.tsx                            # Haupt-Orchestrierung (Sidebar, Topbar, Mikrofon-Dock, Shortcuts, Events)
│   ├── api.ts                             # Typisierte Wrapper um Tauri invoke() & listen()
│   ├── types.ts                           # Zentrale TypeScript-Typen & Diskriminierte Unions
│   ├── styles.css                         # Taktiles „Blatt Papier“-Designsystem
│   ├── utils/
│   │   └── markdownBlocks.ts              # Verlustfreier Markdown-Block-Parser mit exakten UTF-16-Offsets & Callouts
│   └── components/
│       ├── PaperSurface.tsx               # Das „Blatt Papier“ (Lernblatt-Ansicht, Inline-Edit, Rohtext-Modus, Maus-Selektion)
│       ├── SelectionPromptPopover.tsx     # Schwebendes KI-Prompt-Menü über markierten Textbereichen
│       ├── MermaidBlock.tsx               # Live-Rendering & Code-Editor für ```mermaid Blöcke
│       ├── SvgSketchBlock.tsx             # Sanitized Inline-Rendering & Editor für ```svg Konzeptskizzen
│       ├── ExcalidrawBlock.tsx            # Interaktive @excalidraw/excalidraw Zeichenfläche für ```excalidraw Blöcke
│       ├── SourcesDrawer.tsx              # Quellen- & Grounding-Verwaltung (SRH-Kapitel-Rohtext, PDF-Studienbriefe, Weblinks)
│       ├── HistoryDrawer.tsx              # Slide-Over für Original-Einsprache (raw-transcript.md) & Snapshots
│       ├── NotebookHome.tsx               # Notizbuch-Startbildschirm beim Öffnen der App
│       └── SettingsModal.tsx              # Einstellungen (Cursor-Abo-Login, Design-Prompt, Bausteine, STT-Wahl, Vault)
└── src-tauri/                             # Tauri v2 / Rust Backend
    ├── Cargo.toml                         # Rust-Crates (tauri 2, whisper-rs + metal, cpal, reqwest, tokio, chrono)
    ├── build.rs                           # Kompiliert automatisch swift-speech-helper/main.swift -> bin/sprechblatt-speech-helper
    ├── tauri.conf.json                    # Tauri-App- & Bundle-Konfiguration (macOS Overlay-Titlebar, Ressourcen)
    ├── Info.plist                         # macOS Berechtigungstexte (Mikrofon & Spracherkennung)
    ├── capabilities/
    │   └── default.json                   # Tauri v2 Capabilities (core, dialog, shell:allow-open)
    ├── swift-speech-helper/
    │   └── main.swift                     # Nativer macOS 26 SpeechAnalyzer + Apple PDFKit Seiten-Textextraktor
    └── src/
        ├── main.rs                        # Binär-Einstiegspunkt
        ├── lib.rs                         # Alle #[tauri::command]-Handler & UTF-16-zu-UTF-8-Selection-Splicing
        ├── settings.rs                    # Persistente Einstellungen (~/Library/Application Support/com.sprechblatt.app/settings.json)
        ├── sources.rs                     # Quellen-Manifest, Notizbuch-/Blatt-Quellen, PDF/URL-Indexierung & Grounding-Modi
        ├── vault.rs                       # Dateibasierte Notizbücher, .md-Notizen, raw-transcript.md & JSON-Snapshots
        ├── stt.rs                         # SttManager (AppleLive Subprozess + WhisperMetal via cpal/whisper-rs + Modell-Downloader)
        └── agent.rs                       # Rust-Anbindung an agent-bridge/runner.mjs inkl. Streaming-Events
```

---

## 3. Detaillierte Subsystem-Architektur

### 3.1 Datenhaltung & Notizbuch-Format (`src-tauri/src/vault.rs`)

* **Standard-Speicherort (`vaultPath`):** `~/Documents/Sprechblatt` (über den Ordner-Dialog in den Einstellungen jederzeit änderbar, z. B. auf einen iCloud-Drive- oder Git-Ordner).
* **Struktur auf der Festplatte:**
  ```text
  <vaultPath>/
  └── <notebook-slug>/
      ├── _notebook.json                           # Anzeigename, Icon, Erstelldatum
      ├── <notiz-slug>.md                          # Reine Markdown-Datei (direkt vom Cursor Agent bearbeitbar!)
      ├── _sources/
      │   ├── manifest.json                        # Notizbuch- & Blatt-Quellen (PDF, Rohtext, URL)
      │   ├── files/                               # Kopierte PDFs + seitenweise extrahierte .md-Texte für schnelles grep/read
      │   └── notes/<notiz-slug>.json              # Aktiver Grounding-Modus & abgewählte Quellen pro Blatt
      └── _history/
          └── <notiz-slug>/
              ├── raw-transcript.md                # Chronologisches Protokoll aller eingesprochenen Sätze
              └── <YYYYMMDD-HHMMSS-mmm>__<tag>.json # Automatische Snapshots vor jeder KI-Änderung
  ```
* **Warum reines Markdown (`.md`) als Single Source of Truth?**
  1. Der lokale Cursor Agent kann mit seinen nativen Datei-Tools (`read`, `edit`, `glob`, `grep`, `ls`) direkt im Notizbuch-Ordner arbeiten und auch Nachbar-Notizen im selben Notizbuch querlesen, um Begriffe konsistent zu halten.
  2. Keinerlei Datenverlust durch HTML-/Rich-Text-Konvertierungen: Alle Spezialeinbettungen sind reguläre Markdown-Konstrukte.

### 3.2 Unterstützte Spezialelemente im Markdown-Blatt

| Element | Syntax in `.md` | Frontend-Komponente | Besonderheit |
| :--- | :--- | :--- | :--- |
| **Tabellen** | GFM `\| A \| B \|` | `PaperSurface` (`remark-gfm`) | Direkt gestylt wie Lehrbuch-Tabellen |
| **Formeln** | `$...$` und `$$...$$` | `PaperSurface` (`remark-math` + `rehype-katex`) | Schnelles clientseitiges KaTeX-Rendering |
| **Callout-Boxen** | `> [!merksatz] Titel`, `[!hinweis]`, `[!achtung]` | `preprocessCallouts()` in `markdownBlocks.ts` | Semantische Farb-Boxen (Bernstein / Blau / Rot) |
| **Active Recall** | `<details><summary>Frage</summary>Antwort</details>` | `PaperSurface` (`rehype-raw`) | Aufklappbare Selbsttest-Karten |
| **Mermaid** | ```` ```mermaid ```` | `MermaidBlock.tsx` | Live-SVG-Diagramm + umschaltbarer Code-Editor |
| **SVG-Skizzen** | ```` ```svg ```` | `SvgSketchBlock.tsx` | Sanitized Inline-SVG + Code-Editor |
| **Excalidraw** | ```` ```excalidraw ```` | `ExcalidrawBlock.tsx` | Nutzt `restoreElements()` (hydriert auch kompaktes KI-JSON) und speichert Maus-Änderungen debounced zurück in den Markdown-Block |

### 3.3 Hybride lokale Spracherkennung (`src-tauri/src/stt.rs` + `main.swift`)

Beide Engines emittieren identische Tauri-Events an das Frontend (`stt:transcript`, `stt:level`, `stt:status`):

1. **`apple_live` (macOS 26 `SpeechAnalyzer` + `SpeechTranscriber`):**
   * Implementiert in `src-tauri/swift-speech-helper/main.swift` und automatisch durch `src-tauri/build.rs` nach `src-tauri/bin/sprechblatt-speech-helper` kompiliert.
   * Verwendet `SpeechTranscriber(locale: resolvedLocale, preset: .progressiveTranscription)` und installiert bei Bedarf fehlende Sprachpakete über `AssetInventory`.
   * Liefert während des Sprechens laufend vorläufige Ergebnisse (`isFinal: false` -> wird im Frontend kursiv in der Live-Einsprache-Zeile angezeigt) sowie abgeschlossene Sätze (`isFinal: true` -> wird fest in die Notiz und in `raw-transcript.md` geschrieben).
   * Beim Stoppen sendet Rust `"stop\n"` auf `stdin`, woraufhin Swift `analyzer.finalizeAndFinishThroughEndOfInput()` aufruft, damit letzte Wörter nicht abgeschnitten werden.

2. **`whisper_metal` (`cpal` + `whisper-rs` `0.16` mit `metal`-Feature):**
   * Nimmt Mikrofon-Audio in einem eigenen Worker-Thread über `cpal` auf (`f32`, `i16`, `u16`), mischt auf Mono herunter und resampelt auf `16 kHz`.
   * Nutzt eine pausenbasierte Segmentierung (~0,9 s Stille nach mindestens 2 s Sprache oder spätestens nach 18 s Dauerrede), sodass Sätze schon während des Redens fortlaufend auf dem Blatt erscheinen.
   * Modelle werden unter `~/Library/Application Support/com.sprechblatt.app/whisper-models/` gespeichert und können direkt in den Einstellungen von Hugging Face (`ggerganov/whisper.cpp`) mit Live-Fortschrittsbalken (`whisper:download-progress`) geladen werden (`large-v3-turbo-q5_0` empfohlen).

### 3.4 Cursor KI Agent Integration (`agent-bridge/runner.mjs` & `src-tauri/src/agent.rs`)

* **Warum `@cursor/sdk` über `agent-bridge/runner.mjs`?**
  * Unterstützt nativ `Cursor.auth.login()` (1-Klick-Browser-Anmeldung, speichert ein 90-Tage-Token unter `~/.cursor/sdk/auth.json` und rechnet direkt gegen den Inklusiv-Pool des persönlichen Cursor-Abos ab; alternativ wird auch ein manueller `CURSOR_API_KEY` unterstützt).
  * **Modellauswahl (`cursorModel`):** In `SettingsModal.tsx` sind sowohl alle im Cursor-Abo-Inklusivpool enthaltenen Modelle (`composer-2.5`, `grok-4.7`, `grok-4.6`, `grok-4.5`, `auto`) als auch Drittanbieter-Modelle (`claude-sonnet-4.5`, `claude-opus-4.6`, `gpt-5.4`, `gemini-2.5-pro`) vorselektierbar. Sobald der Account angemeldet ist, ruft `Cursor.models.list()` dynamisch alle für den Account freigeschalteten Modell-IDs ab; zusätzlich lässt sich jederzeit ein freies Modell-Kürzel eintragen.
  * Erlaubt präzises, vom Grounding-Modus abhängiges Tool-Sandboxing pro Lauf:
    * **`enrich-note` (Ganzes Blatt):** Startet `Agent.create` mit `local: { cwd: notebookDir }`. Im Modus `strict_sources` werden `webSearch` (und sofern keine URL-Quelle aktiv ist auch `webFetch`) technisch über `disallowedTools` deaktiviert, sodass keinerlei externes Internetwissen einfließen kann. In `sources_plus_model` und `open_web` bleiben `webSearch` und `webFetch` aktiv.
    * **`transform-selection` (Markierter Bereich):** Startet `Agent.create` mit Lese-/Such-Tools (`read`, `glob`, `grep`, `ls` sowie je nach Grounding-Modus `webSearch`/`webFetch`) und gibt den neuen Baustein in `<replacement>...</replacement>`-Tags zurück. Rust (`splice_markdown_selection` in `lib.rs`) rechnet die JS-UTF-16-Offsets exakt in UTF-8-Byte-Indizes um und ersetzt deterministisch nur den markierten Bereich.
  * **Wichtiger SDK-Hinweis (bereits berücksichtigt):** `AgentOptions.systemPrompt` wird bewusst *nicht* gesetzt, da dieser Parameter laut `@cursor/sdk`-Typdefinition serverseitig pro Account freigeschaltet sein muss (`InvalidArgument` bei normalen Accounts). Stattdessen fließen Modus (`structure_only` vs. `enrich_and_correct`), `grounding`, `enabledElements` sowie der benutzerdefinierte **`designPrompt`** strukturiert in den User-Prompt von `agent.send(...)` ein.

### 3.5 Quellen & Grounding (`src-tauri/src/sources.rs` & `src/components/SourcesDrawer.tsx`)

* **Zweistufige Quellen-Hierarchie:**
  * **Notizbuch-Quellen (`scope: "notebook"`):** Gelten modulweit für alle Notizblätter eines Notizbuchs (z. B. ein 90-seitiger PDF-Studienbrief) und können auf jedem Blatt individuell per Checkbox an- oder abgewählt werden (`disabledSourceIds` in `_sources/notes/<note-slug>.json`).
  * **Blatt-Quellen (`scope: "note"`):** Gehören gezielt zu einer einzelnen Lerneinheit (z. B. 3–6 per Copy & Paste eingefügte Online-Kapitel über den Schnell-Workflow *„Speichern & nächstes Kapitel“*). Beim Löschen einer Notiz räumt `cleanup_deleted_note_sources()` ihre Blatt-Quellen automatisch mit auf.
* **Drei Quellentypen:**
  * `text`: Direkt als Markdown in `_sources/files/<id>.md` abgelegt und jederzeit im `SourcesDrawer` einsehbar und editierbar.
  * `pdf`: Original-PDF wird nach `_sources/files/<id>.pdf` kopiert und über `sprechblatt-speech-helper extract-pdf` (Apples natives `PDFKit`) seitenweise mit `## Seite 1`, `## Seite 2` … nach `_sources/files/<id>.extracted.md` extrahiert.
  * `url`: Öffentlicher Weblink; speichert nach Möglichkeit direkt einen bereinigten Text-Snapshot (`_sources/files/<id>.url.md`) und übergibt zusätzlich die Live-URL für `webFetch`.
* **Drei Grounding-Modi (`GroundingMode`) & Herkunfts-Badges:**
  * `strict_sources` (*Strikt nur Quellen*), `sources_plus_model` (*Quellen primär + Modell/Web für Beispiele*) und `open_web` (*Offen: Modellwissen + Web-Recherche*, automatischer Fallback wenn 0 Quellen aktiv sind).
  * Inline-Code-Tags der Form `` `[Quelle: ...]` `` bzw. `` `[Ergänzung ...]` `` / `` `[Web-Recherche ...]` `` werden in `PaperSurface.tsx` als dezente Weinrot- bzw. Schiefer-Badges (`.source-cite-badge`) gerendert.

---

## 4. Übersicht aller Tauri-Commands & Events

### Commands (`invoke`)
* **Einstellungen & System:** `get_settings`, `update_settings`, `get_system_capabilities`
* **Notizbücher & Notizen:** `list_notebooks`, `create_notebook`, `delete_notebook`, `list_notes`, `create_note`, `read_note`, `save_note`, `delete_note`
* **Original-Transkript & Historie:** `append_raw_transcript`, `get_note_history`, `restore_snapshot`
* **Quellen & Grounding:** `get_note_sources`, `add_text_source`, `update_text_source`, `add_pdf_source`, `add_url_source`, `read_source_content`, `toggle_source_for_note`, `set_note_grounding_mode`, `delete_source`
* **Spracherkennung & Whisper-Modelle:** `start_recording`, `stop_recording`, `list_whisper_models`, `download_whisper_model`, `delete_whisper_model`
* **Cursor KI Agent:** `cursor_auth_status`, `cursor_login`, `cursor_logout`, `cursor_list_models`, `enrich_note`, `transform_selection`

### Backend-zu-Frontend Events (`listen`)
* `stt:transcript` -> `{ text, isFinal, engine }`
* `stt:level` -> `{ rms }`
* `stt:status` -> `{ status, message, engine }`
* `whisper:download-progress` -> `{ modelId, downloadedBytes, totalBytes, percent, done }`
* `agent:progress` -> `{ stage, message, delta, loginUrl }`

---

## 5. Build, Entwicklung & Lokale Pfade

* **Entwicklungsstart (macOS App + Vite HMR):**
  ```bash
  cd /Users/renejesser/Desktop/programming/sprechblatt
  npm run dev:app
  ```
* **Produktions-Build (`.app` / `.dmg`):**
  ```bash
  npm run build:app
  ```
* **Einzelne Checks:**
  * TypeScript & Frontend-Bundle: `npm run build`
  * Rust Backend Check: `~/.cargo/bin/cargo check --manifest-path src-tauri/Cargo.toml`
  * Swift SpeechAnalyzer Check: `./src-tauri/bin/sprechblatt-speech-helper check de-DE`
* **Laufzeitdaten auf dem Mac:**
  * App-Settings: `~/Library/Application Support/com.sprechblatt.app/settings.json`
  * Whisper-GGML-Modelle: `~/Library/Application Support/com.sprechblatt.app/whisper-models/`
  * Cursor-SDK-Login-Token: `~/.cursor/sdk/auth.json`
  * Standard-Notizbücher: `~/Documents/Sprechblatt/`

---

## 6. Bekannte Grenzen & Nächste sinnvolle Ausbauschritte (Roadmap)

*(Ausführliche Konzepte zu zukünftigen Lern-Features wie mündlichem Prüfungsmodus, Folien/PDF-Besprechung, Lernstatus-Ampel und Anki-/PDF-Export liegen in [`02-future-learning-ideas.md`](02-future-learning-ideas.md).)*

1. **Praxis-Feinschliff beim Diktieren:**
   * *Bereits umgesetzt:* Cursor-genaues Einfügen im `Rohtext`-Modus, im geöffneten Inline-Abschnittseditor (mit wanderndem Schreibcursor) sowie über eine setzbare Mikrofon-Einfügemarke zwischen Blöcken auf dem gerenderten `Lernblatt` (mit Fallback am Blattende).
   * *Offen für später:* Optionales Speichern der Original-Audiodatei (`.m4a`/`.wav`) pro Lerneinheit zum späteren Nachhören einzelner Stellen.
2. **Design-Prompt pro Notizbuch:**
   * Aktuell gilt `designPrompt` global in `AppSettings`. Als nächster Schritt könnte `_notebook.json` ein optionales Feld `designPromptOverride` erhalten (z. B. anderer Stil für „Medizin“ als für „Informatik“).
3. **Export & Teilen:**
   * PDF-/HTML-Export des fertig gerenderten Lernblatts inkl. eingebetteter SVGs, Mermaid-Grafiken und Excalidraw-Skizzen.
   * Anki-Karteikarten-Export aus den generierten `<details>`-Active-Recall-Fragen.
4. **Spätere iPadOS-Portierung (`tauri ios init`):**
   * **STT auf iPadOS 26:** Der Swift-Code aus `swift-speech-helper/main.swift` (`SpeechAnalyzer` + `SpeechTranscriber`) nutzt APIs, die ab `iPadOS 26.0` identisch verfügbar sind, und kann dort als natives Tauri-Mobile-Plugin eingebunden werden.
   * **Cursor Agent auf iPadOS:** Da iPadOS keine lokalen Node-/CLI-Subprozesse erlaubt, wird `src-tauri/src/agent.rs` für `#[cfg(target_os = "ios")]` gegen die [Cursor Cloud Agents REST API](https://cursor.com/docs/cloud-agent/api/endpoints) (`https://api.cursor.com/v1/agents`) oder einen Companion-Mac im lokalen Netz implementiert.
   * **Sync:** Ablage des `Sprechblatt`-Vaults in `iCloud Drive` synchronisiert die `.md`-Notizbücher automatisch zwischen Mac und iPad.
