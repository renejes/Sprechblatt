use crate::settings::{SettingsState, SttEngine};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperModelInfo {
    pub id: String,
    pub name: String,
    pub size_label: String,
    pub description: String,
    pub filename: String,
    pub url: String,
    pub installed: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptPayload {
    pub text: String,
    pub is_final: bool,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevelPayload {
    pub rms: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttStatusPayload {
    pub status: String,
    pub message: String,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    pub model_id: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub done: bool,
}

#[derive(Debug, Deserialize)]
struct HelperEvent {
    #[serde(rename = "type")]
    event_type: String,
    status: Option<String>,
    text: Option<String>,
    #[serde(rename = "isFinal")]
    is_final: Option<bool>,
    rms: Option<f32>,
    message: Option<String>,
    locale: Option<String>,
    available: Option<bool>,
}

enum ActiveSession {
    AppleHelper {
        stop_tx: Mutex<Option<std::process::ChildStdin>>,
    },
    WhisperThread {
        stop_flag: Arc<AtomicBool>,
        done_rx: Mutex<Option<mpsc::Receiver<()>>>,
    },
}

pub struct SttManager {
    active: Mutex<Option<ActiveSession>>,
    cached_whisper: Arc<Mutex<Option<(String, Arc<WhisperContext>)>>>,
}

impl SttManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
            cached_whisper: Arc::new(Mutex::new(None)),
        }
    }

    pub fn is_recording(&self) -> bool {
        self.active.lock().unwrap().is_some()
    }

    pub fn stop(&self) -> Result<(), String> {
        let session_opt = self.active.lock().unwrap().take();
        if let Some(session) = session_opt {
            match session {
                ActiveSession::AppleHelper { stop_tx } => {
                    if let Some(mut stdin) = stop_tx.into_inner().unwrap_or(None) {
                        let _ = writeln!(stdin, "stop");
                        let _ = stdin.flush();
                    }
                }
                ActiveSession::WhisperThread { stop_flag, done_rx } => {
                    stop_flag.store(true, Ordering::SeqCst);
                    if let Some(rx) = done_rx.into_inner().unwrap_or(None) {
                        let _ = rx.recv_timeout(Duration::from_secs(12));
                    }
                }
            }
        }
        Ok(())
    }

    pub fn start(&self, app: AppHandle, settings: &SettingsState) -> Result<(), String> {
        if self.is_recording() {
            return Ok(());
        }

        let cfg = settings.get();
        match cfg.stt_engine {
            SttEngine::AppleLive => self.start_apple_live(app, &cfg.stt_language),
            SttEngine::WhisperMetal => {
                self.start_whisper_metal(app, &cfg.whisper_model, &cfg.stt_language)
            }
        }
    }

    pub fn resolve_apple_helper(app: &AppHandle) -> Option<PathBuf> {
        let mut candidates = Vec::new();
        if let Ok(res_dir) = app.path().resource_dir() {
            candidates.push(res_dir.join("bin/sprechblatt-speech-helper"));
            candidates.push(res_dir.join("sprechblatt-speech-helper"));
        }
        let manifest_bin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("bin")
            .join("sprechblatt-speech-helper");
        candidates.push(manifest_bin);

        candidates.into_iter().find(|p| p.exists())
    }

    pub fn check_apple_availability(app: &AppHandle, locale: &str) -> (bool, Option<String>) {
        let Some(helper_path) = Self::resolve_apple_helper(app) else {
            return (false, None);
        };
        let output = Command::new(helper_path)
            .args(["check", locale])
            .output()
            .ok();
        if let Some(out) = output {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                if let Ok(ev) = serde_json::from_str::<HelperEvent>(line) {
                    if ev.event_type == "availability" {
                        return (ev.available.unwrap_or(false), ev.locale);
                    }
                }
            }
        }
        (false, None)
    }

    fn start_apple_live(&self, app: AppHandle, locale: &str) -> Result<(), String> {
        let helper_path = Self::resolve_apple_helper(&app).ok_or_else(|| {
            "Apple SpeechAnalyzer Helper-Binary wurde nicht gefunden.".to_string()
        })?;

        let mut child = Command::new(helper_path)
            .args(["listen", locale])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("SpeechAnalyzer konnte nicht gestartet werden: {e}"))?;

        let stdin = child.stdin.take();
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Kein stdout vom SpeechAnalyzer.".to_string())?;

        *self.active.lock().unwrap() = Some(ActiveSession::AppleHelper {
            stop_tx: Mutex::new(stdin),
        });

        let app_clone = app.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().flatten() {
                if line.trim().is_empty() {
                    continue;
                }
                if let Ok(ev) = serde_json::from_str::<HelperEvent>(&line) {
                    match ev.event_type.as_str() {
                        "transcript" => {
                            if let Some(text) = ev.text {
                                let _ = app_clone.emit(
                                    "stt:transcript",
                                    TranscriptPayload {
                                        text,
                                        is_final: ev.is_final.unwrap_or(false),
                                        engine: "apple_live".to_string(),
                                    },
                                );
                            }
                        }
                        "level" => {
                            let _ = app_clone.emit(
                                "stt:level",
                                AudioLevelPayload {
                                    rms: ev.rms.unwrap_or(0.0),
                                },
                            );
                        }
                        "status" => {
                            let _ = app_clone.emit(
                                "stt:status",
                                SttStatusPayload {
                                    status: ev.status.unwrap_or_else(|| "listening".to_string()),
                                    message: ev.message.unwrap_or_default(),
                                    engine: "apple_live".to_string(),
                                },
                            );
                        }
                        "error" => {
                            let _ = app_clone.emit(
                                "stt:status",
                                SttStatusPayload {
                                    status: "error".to_string(),
                                    message: ev
                                        .message
                                        .unwrap_or_else(|| "Spracherkennungs-Fehler".to_string()),
                                    engine: "apple_live".to_string(),
                                },
                            );
                        }
                        "stopped" => {
                            let _ = app_clone.emit(
                                "stt:status",
                                SttStatusPayload {
                                    status: "stopped".to_string(),
                                    message: "Aufnahme beendet".to_string(),
                                    engine: "apple_live".to_string(),
                                },
                            );
                        }
                        _ => {}
                    }
                }
            }
            let _ = child.wait();
        });

        Ok(())
    }

    fn get_or_load_whisper(&self, model_id: &str) -> Result<Arc<WhisperContext>, String> {
        let mut cache = self.cached_whisper.lock().unwrap();
        if let Some((loaded_id, ctx)) = cache.as_ref() {
            if loaded_id == model_id {
                return Ok(ctx.clone());
            }
        }

        let catalog = whisper_catalog();
        let entry = catalog
            .into_iter()
            .find(|m| m.id == model_id)
            .ok_or_else(|| format!("Unbekanntes Whisper-Modell: {model_id}"))?;

        let path = SettingsState::models_dir().join(&entry.filename);
        if !path.exists() {
            return Err(format!(
                "Whisper-Modell '{}' ist noch nicht heruntergeladen. Bitte lade es in den Einstellungen herunter oder nutze Apple SpeechAnalyzer Live.",
                entry.name
            ));
        }

        let mut params = WhisperContextParameters::default();
        params.use_gpu(true);

        let ctx = WhisperContext::new_with_params(path.to_string_lossy().as_ref(), params)
            .map_err(|e| format!("Whisper Metal konnte nicht initialisiert werden: {e}"))?;
        let arc_ctx = Arc::new(ctx);
        *cache = Some((model_id.to_string(), arc_ctx.clone()));
        Ok(arc_ctx)
    }

    fn start_whisper_metal(
        &self,
        app: AppHandle,
        model_id: &str,
        locale: &str,
    ) -> Result<(), String> {
        let _ = app.emit(
            "stt:status",
            SttStatusPayload {
                status: "preparing".to_string(),
                message: "Whisper Metal GPU-Modell wird bereitgestellt…".to_string(),
                engine: "whisper_metal".to_string(),
            },
        );

        let whisper_ctx = self.get_or_load_whisper(model_id)?;
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_flag_worker = stop_flag.clone();
        let (done_tx, done_rx) = mpsc::channel::<()>();
        let lang_code = if locale == "auto" {
            None
        } else {
            Some(
                locale
                    .split(['-', '_'])
                    .next()
                    .unwrap_or("de")
                    .to_lowercase(),
            )
        };

        *self.active.lock().unwrap() = Some(ActiveSession::WhisperThread {
            stop_flag,
            done_rx: Mutex::new(Some(done_rx)),
        });

        std::thread::spawn(move || {
            let host = cpal::default_host();
            let Some(device) = host.default_input_device() else {
                let _ = app.emit(
                    "stt:status",
                    SttStatusPayload {
                        status: "error".to_string(),
                        message: "Kein Standard-Mikrofon gefunden.".to_string(),
                        engine: "whisper_metal".to_string(),
                    },
                );
                let _ = done_tx.send(());
                return;
            };

            let Ok(supported_cfg) = device.default_input_config() else {
                let _ = app.emit(
                    "stt:status",
                    SttStatusPayload {
                        status: "error".to_string(),
                        message: "Audio-Konfiguration des Mikrofons fehlgeschlagen.".to_string(),
                        engine: "whisper_metal".to_string(),
                    },
                );
                let _ = done_tx.send(());
                return;
            };

            let sample_rate = supported_cfg.sample_rate() as usize;
            let channels = supported_cfg.channels() as usize;
            let sample_format = supported_cfg.sample_format();
            let config: cpal::StreamConfig = supported_cfg.into();

            let pcm_mono_raw: Arc<Mutex<Vec<f32>>> = Arc::new(Mutex::new(Vec::with_capacity(
                sample_rate * 30,
            )));
            let pcm_writer = pcm_mono_raw.clone();
            let app_meter = app.clone();
            let last_meter = Arc::new(Mutex::new(Instant::now() - Duration::from_millis(200)));

            let push_mono = move |mono_samples: &[f32]| {
                if mono_samples.is_empty() {
                    return;
                }
                let mut sum_sq = 0.0f32;
                for &s in mono_samples {
                    sum_sq += s * s;
                }
                let rms = (sum_sq / mono_samples.len() as f32).sqrt();

                if let Ok(mut ts) = last_meter.lock() {
                    if ts.elapsed() >= Duration::from_millis(75) {
                        *ts = Instant::now();
                        let _ = app_meter.emit("stt:level", AudioLevelPayload { rms });
                    }
                }

                if let Ok(mut buf) = pcm_writer.lock() {
                    buf.extend_from_slice(mono_samples);
                }
            };

            let err_fn = |err| {
                eprintln!("cpal input stream error: {err}");
            };

            let stream_res = match sample_format {
                cpal::SampleFormat::F32 => {
                    let cb = push_mono.clone();
                    device.build_input_stream(
                        config,
                        move |data: &[f32], _| {
                            let mono = downmix_f32(data, channels);
                            cb(&mono);
                        },
                        err_fn,
                        None,
                    )
                }
                cpal::SampleFormat::I16 => {
                    let cb = push_mono.clone();
                    device.build_input_stream(
                        config,
                        move |data: &[i16], _| {
                            let floats: Vec<f32> =
                                data.iter().map(|&x| x as f32 / 32768.0).collect();
                            let mono = downmix_f32(&floats, channels);
                            cb(&mono);
                        },
                        err_fn,
                        None,
                    )
                }
                cpal::SampleFormat::U16 => {
                    let cb = push_mono.clone();
                    device.build_input_stream(
                        config,
                        move |data: &[u16], _| {
                            let floats: Vec<f32> = data
                                .iter()
                                .map(|&x| (x as f32 - 32768.0) / 32768.0)
                                .collect();
                            let mono = downmix_f32(&floats, channels);
                            cb(&mono);
                        },
                        err_fn,
                        None,
                    )
                }
                _ => {
                    let _ = app.emit(
                        "stt:status",
                        SttStatusPayload {
                            status: "error".to_string(),
                            message: "Nicht unterstütztes Mikrofon-Sample-Format.".to_string(),
                            engine: "whisper_metal".to_string(),
                        },
                    );
                    let _ = done_tx.send(());
                    return;
                }
            };

            let Ok(stream) = stream_res else {
                let _ = app.emit(
                    "stt:status",
                    SttStatusPayload {
                        status: "error".to_string(),
                        message: "Mikrofon-Stream konnte nicht geöffnet werden.".to_string(),
                        engine: "whisper_metal".to_string(),
                    },
                );
                let _ = done_tx.send(());
                return;
            };

            if stream.play().is_err() {
                let _ = app.emit(
                    "stt:status",
                    SttStatusPayload {
                        status: "error".to_string(),
                        message: "Mikrofon-Aufnahme konnte nicht starten.".to_string(),
                        engine: "whisper_metal".to_string(),
                    },
                );
                let _ = done_tx.send(());
                return;
            }

            let _ = app.emit(
                "stt:status",
                SttStatusPayload {
                    status: "listening".to_string(),
                    message: "Hört zu (Whisper Metal GPU)…".to_string(),
                    engine: "whisper_metal".to_string(),
                },
            );

            // Pause-based VAD chunking loop so sentences appear continuously while speaking
            let min_speech_samples = sample_rate * 2; // >= 2.0s buffered
            let silence_window_samples = (sample_rate * 9) / 10; // ~0.9s trailing silence
            let max_chunk_samples = sample_rate * 18; // force flush every 18s continuous speech

            while !stop_flag_worker.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(220));

                let maybe_chunk: Option<Vec<f32>> = {
                    let mut buf = pcm_mono_raw.lock().unwrap();
                    if buf.len() >= max_chunk_samples {
                        Some(std::mem::take(&mut *buf))
                    } else if buf.len() >= min_speech_samples + silence_window_samples {
                        let tail = &buf[buf.len() - silence_window_samples..];
                        let tail_rms = rms_slice(tail);
                        let body_rms = rms_slice(&buf[..buf.len() - silence_window_samples]);
                        if body_rms > 0.012 && tail_rms < 0.007 {
                            Some(std::mem::take(&mut *buf))
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                };

                if let Some(raw_chunk) = maybe_chunk {
                    let resampled = resample_to_16k(&raw_chunk, sample_rate);
                    if let Some(text) = transcribe_whisper_chunk(&whisper_ctx, &resampled, lang_code.as_deref()) {
                        let _ = app.emit(
                            "stt:transcript",
                            TranscriptPayload {
                                text,
                                is_final: true,
                                engine: "whisper_metal".to_string(),
                            },
                        );
                    }
                }
            }

            drop(stream);

            // Final flush on stop
            let remaining: Vec<f32> = {
                let mut buf = pcm_mono_raw.lock().unwrap();
                std::mem::take(&mut *buf)
            };

            if remaining.len() > sample_rate / 3 && rms_slice(&remaining) > 0.006 {
                let _ = app.emit(
                    "stt:status",
                    SttStatusPayload {
                        status: "transcribing".to_string(),
                        message: "Letzter Satz wird mit Whisper Metal verarbeitet…".to_string(),
                        engine: "whisper_metal".to_string(),
                    },
                );
                let resampled = resample_to_16k(&remaining, sample_rate);
                if let Some(text) =
                    transcribe_whisper_chunk(&whisper_ctx, &resampled, lang_code.as_deref())
                {
                    let _ = app.emit(
                        "stt:transcript",
                        TranscriptPayload {
                            text,
                            is_final: true,
                            engine: "whisper_metal".to_string(),
                        },
                    );
                }
            }

            let _ = app.emit(
                "stt:status",
                SttStatusPayload {
                    status: "stopped".to_string(),
                    message: "Aufnahme beendet".to_string(),
                    engine: "whisper_metal".to_string(),
                },
            );
            let _ = done_tx.send(());
        });

        Ok(())
    }
}

fn downmix_f32(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    let mut out = Vec::with_capacity(interleaved.len() / channels);
    for frame in interleaved.chunks(channels) {
        let sum: f32 = frame.iter().copied().sum();
        out.push(sum / frame.len() as f32);
    }
    out
}

fn rms_slice(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f32 = samples.iter().map(|&s| s * s).sum();
    (sum_sq / samples.len() as f32).sqrt()
}

fn resample_to_16k(mono: &[f32], input_rate: usize) -> Vec<f32> {
    if input_rate == 16_000 || mono.is_empty() {
        return mono.to_vec();
    }
    let ratio = input_rate as f64 / 16_000.0;
    let out_len = (mono.len() as f64 / ratio) as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let start = (i as f64 * ratio) as usize;
        let end = (((i + 1) as f64 * ratio) as usize).min(mono.len()).max(start + 1);
        let slice = &mono[start..end.min(mono.len())];
        if !slice.is_empty() {
            let avg: f32 = slice.iter().copied().sum::<f32>() / slice.len() as f32;
            out.push(avg);
        }
    }
    out
}

fn transcribe_whisper_chunk(
    ctx: &WhisperContext,
    samples_16k: &[f32],
    lang: Option<&str>,
) -> Option<String> {
    let mut state = ctx.create_state().ok()?;
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(6) as i32)
        .unwrap_or(4);
    params.set_n_threads(threads);
    params.set_language(lang);
    params.set_translate(false);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_suppress_blank(true);
    params.set_no_speech_thold(0.5);

    if state.full(params, samples_16k).is_err() {
        return None;
    }

    let mut combined = String::new();
    for segment in state.as_iter() {
        if let Ok(seg) = segment.to_str_lossy() {
            let trimmed = seg.trim();
            if !trimmed.is_empty() && !is_whisper_hallucination(trimmed) {
                if !combined.is_empty() {
                    combined.push(' ');
                }
                combined.push_str(trimmed);
            }
        }
    }

    let clean = combined.trim().to_string();
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn is_whisper_hallucination(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    matches!(
        lower.as_str(),
        "[musik]"
            | "[applaus]"
            | "[stille]"
            | "(musik)"
            | "untertitel der amara.org-community"
            | "vielen dank fürs zuschauen."
            | "danke fürs zuschauen!"
            | "thank you."
    )
}

pub fn whisper_catalog() -> Vec<WhisperModelInfo> {
    let models_dir = SettingsState::models_dir();
    let specs = vec![
        (
            "large-v3-turbo-q5_0",
            "Whisper Large v3 Turbo (Q5_0 · Empfohlen)",
            "~547 MB",
            "Beste Balance aus Geschwindigkeit (Metal GPU) und höchster Genauigkeit bei Deutsch + englischen Fachbegriffen.",
            "ggml-large-v3-turbo-q5_0.bin",
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
        ),
        (
            "large-v3-turbo",
            "Whisper Large v3 Turbo (Full Precision)",
            "~1,5 GB",
            "Unquantisiertes Originalmodell für maximale Präzision auf Apple Silicon Macs mit >= 16 GB RAM.",
            "ggml-large-v3-turbo.bin",
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
        ),
        (
            "small",
            "Whisper Small (Kompakt)",
            "~466 MB",
            "Kompaktes mehrsprachiges Modell für schnelle Tests.",
            "ggml-small.bin",
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        ),
    ];

    specs
        .into_iter()
        .map(|(id, name, size_label, desc, filename, url)| {
            let path = models_dir.join(filename);
            let meta = fs::metadata(&path).ok();
            WhisperModelInfo {
                id: id.to_string(),
                name: name.to_string(),
                size_label: size_label.to_string(),
                description: desc.to_string(),
                filename: filename.to_string(),
                url: url.to_string(),
                installed: meta.is_some(),
                size_bytes: meta.map(|m| m.len()).unwrap_or(0),
            }
        })
        .collect()
}

pub async fn download_whisper_model(app: AppHandle, model_id: String) -> Result<WhisperModelInfo, String> {
    let catalog = whisper_catalog();
    let entry = catalog
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| format!("Unbekanntes Modell: {model_id}"))?;

    let models_dir = SettingsState::models_dir();
    fs::create_dir_all(&models_dir).map_err(|e| e.to_string())?;
    let dest_path = models_dir.join(&entry.filename);
    let tmp_path = models_dir.join(format!("{}.part", entry.filename));

    let client = reqwest::Client::new();
    let resp = client
        .get(&entry.url)
        .send()
        .await
        .map_err(|e| format!("Download konnte nicht gestartet werden: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Server antwortete mit Status {}", resp.status()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let mut file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    let mut last_emit = Instant::now() - Duration::from_millis(200);

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Netzwerkfehler beim Download: {e}"))?;
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(120) {
            last_emit = Instant::now();
            let percent = if total_bytes > 0 {
                (downloaded as f64 / total_bytes as f64) * 100.0
            } else {
                0.0
            };
            let _ = app.emit(
                "whisper:download-progress",
                DownloadProgressPayload {
                    model_id: model_id.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent,
                    done: false,
                },
            );
        }
    }

    file.flush().map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, &dest_path).map_err(|e| e.to_string())?;

    let _ = app.emit(
        "whisper:download-progress",
        DownloadProgressPayload {
            model_id: model_id.clone(),
            downloaded_bytes: downloaded,
            total_bytes: downloaded,
            percent: 100.0,
            done: true,
        },
    );

    whisper_catalog()
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| "Modell nach Download nicht gefunden.".to_string())
}

pub fn delete_whisper_model(model_id: &str) -> Result<(), String> {
    let catalog = whisper_catalog();
    let entry = catalog
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| format!("Unbekanntes Modell: {model_id}"))?;
    let path = SettingsState::models_dir().join(&entry.filename);
    if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
