# Sprechblatt

**Sprechblatt** ist eine macOS-Lern-App (gebaut mit **Tauri v2**, **Rust** und **React/TypeScript**), bei der du nicht tippst, sondern frei auf ein digitales „Blatt Papier“ einsprichst. Anschließend strukturiert und ergänzt ein lokaler **Cursor KI Agent** (über dein bestehendes Cursor-Abo) deine Gedanken mit Tabellen, Flowcharts, Konzeptskizzen, Formeln und Selbsttest-Fragen.

---

## Highlights

* **Frei aufs Blatt sprechen (100 % lokales Speech-to-Text):**
  * **Apple `SpeechAnalyzer` Live (`macOS 26+`):** Wort-für-Wort-Echtzeit-Streaming direkt auf dem Gerät ohne zusätzlichen Modell-Download.
  * **Whisper Metal GPU (`whisper-rs`):** In Rust integriertes `whisper.cpp` mit Apple-Silicon-Metal-Beschleunigung und eingebautem Modell-Downloader (`Whisper Large v3 Turbo`) – besonders stark bei deutschen Sätzen mit vielen englischen Fachbegriffen.
* **KI-Aufbereitung über dein Cursor-Abo (`@cursor/sdk`):**
  * 1-Klick-Anmeldung im Browser über `Cursor.auth.login` – nutzt direkt den Inklusiv-Pool deines persönlichen Cursor-Abos.
  * Freie **Modellauswahl** in den Einstellungen: Im Cursor-Abo-Pool enthaltene Modelle wie **`composer-2.5`**, **`grok-4.7`**, **`grok-4.6`**, **`grok-4.5`** und **`auto`**, Drittanbieter-Modelle (Claude, GPT, Gemini), automatischer Live-Abruf deiner Account-Modelle (`Cursor.models.list()`) sowie Eingabe eigener Modell-Kürzel.
  * Zwei wählbare Aufbereitungs-Modi: **„Nur strukturieren“** (strikt bei den eigenen Worten bleiben) vs. **„Strukturieren & ergänzen“** (Lücken füllen, Korrekturen markieren, Selbsttest-Fragen ergänzen).
  * Eigener **Design-Prompt** in den Einstellungen (inkl. Vorlagen wie *Cornell-Lernblatt*, *Visuell & skizzenreich*, *Knapp & klausurfokussiert*, *Feynman*), um Stil, Aufbau und Diagramm-Präferenzen individuell festzulegen.
* **Reiches, interaktives Lernblatt auf reiner Markdown-Basis:**
  * **Markdown-Tabellen** & **LaTeX/KaTeX-Formeln** (`$...$` & `$$...$$`)
  * **Mermaid-Diagramme** (Flowcharts, Sequenzdiagramme, Mindmaps)
  * **KI-generierte SVG-Konzeptskizzen**
  * **Interaktive Excalidraw-Handskizzen** (vom Agenten generiert und direkt auf dem Blatt mit der Maus weiterbearbeitbar)
  * **Merksatz- & Hinweis-Boxen** (`[!merksatz]`, `[!hinweis]`, `[!achtung]`) sowie aufklappbare **Active-Recall-Karten** (`<details>`)
* **Gezielte Bereichs-Prompts per Maus-Markierung:**
  * Markiere beliebige Sätze oder Blöcke auf dem Blatt und gib per Pop-over einen gezielten Prompt nur für diesen Ausschnitt an (z. B. *„Mach daraus eine Vergleichstabelle“* oder *„Ergänze eine SVG-Skizze“*).
* **Notizbücher & verlustfreie Original-Einsprache:**
  * Offene Ordnerstruktur mit `.md`-Dateien (standardmäßig unter `~/Documents/Sprechblatt`, ideal für iCloud Drive oder Git).
  * Jede eingesprochene Passage bleibt im Hintergrund unverändert als **Original-Einsprache** erhalten; vor jeder KI-Aufbereitung wird automatisch ein wiederherstellbarer Snapshot gespeichert.

---

## Architektur im Überblick

```mermaid
flowchart LR
    Mic["Mikrofon"] --> STT["Lokales STT<br/>(Apple SpeechAnalyzer / Whisper Metal)"]
    STT -->|"Live-Text"| Paper["Blatt-Papier-Editor<br/>(React + TypeScript)"]
    Paper <-->|".md + _history"| Vault[("Lokale Notizbücher")]
    Paper -->|"Formatieren & Ergänzen<br/>oder Bereichs-Prompt"| Tauri["Tauri v2 Rust Core"]
    Tauri <-->|"@cursor/sdk"| Agent["Cursor KI Agent"]
    Agent <-->|"Liest & editiert"| Vault
```

Weiterführende technische Details zum Aufbau aller Module befinden sich in [`documentation/01-project-status.md`](documentation/01-project-status.md).

---

## Voraussetzungen

* **macOS 26+** auf Apple Silicon (empfohlen für Apple `SpeechAnalyzer` Live & Metal-GPU-Beschleunigung; Basis-Build ab macOS 15+)
* **Xcode Command Line Tools** (`swiftc` & `clang`) sowie **CMake** (`brew install cmake`, wird für `whisper-rs` benötigt)
* **Rust Toolchain** (`rustup` / `cargo`)
* **Node.js >= 22.13** (wird sowohl für Vite als auch für `@cursor/sdk` verwendet)
* Ein aktives **Cursor-Abo** (Anmeldung direkt in den App-Einstellungen per Browser-Login oder optionalem `CURSOR_API_KEY`)

---

## Installation & Start

```bash
# 1. Abhängigkeiten installieren
npm install

# 2. macOS-App im Entwicklungsmodus starten
npm run dev:app
```

Für einen fertigen macOS-Release-Build (`.app` / `.dmg`):

```bash
npm run build:app
```

---

## Tastenkürzel

| Aktion | Tastenkürzel |
| :--- | :--- |
| Mikrofon starten / stoppen | `⌘ + Shift + Leertaste` |
| Ganzes Blatt „Formatieren & Ergänzen“ | `⌘ + Shift + F` |
| Inline-Abschnitt speichern | `⌘ + Enter` |
| Inline-Bearbeitung abbrechen | `Esc` |

---

## Lizenz

Privates / persönliches Projekt – Lizenz nach Bedarf ergänzen.
