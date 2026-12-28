// VoiceType - Main Library
mod audio;
mod api;
mod autostart;
mod hotkey;

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, State};
use audio::AudioManager;

pub struct AppState {
    pub audio_manager: Arc<Mutex<AudioManager>>,
    pub level_bits: Arc<AtomicU32>,
}

// History of previously corrected sentences (oldest first).
// Used as context so LLM correction stays coherent across sentences.
static HISTORY: std::sync::OnceLock<Mutex<Vec<String>>> = std::sync::OnceLock::new();

fn history() -> &'static Mutex<Vec<String>> {
    HISTORY.get_or_init(|| Mutex::new(Vec::new()))
}

fn get_context() -> Vec<String> {
    history().lock().map(|h| h.clone()).unwrap_or_default()
}

fn push_history(text: &str) {
    if text.trim().is_empty() { return; }
    let limit = get_config().map(|c| c.context_sentences).unwrap_or(5).clamp(1, 15);
    if let Ok(mut h) = history().lock() {
        h.push(text.trim().to_string());
        while h.len() > limit { h.remove(0); }
        eprintln!("[History] kept {} sentences (limit: {})", h.len(), limit);
    }
}

fn resolve_stt_key(config: &AppConfig) -> Result<String, String> {
    match config.stt_provider.as_str() {
        "openai" => {
            if config.openai_api_key.trim().is_empty() {
                Err("請先設定 OpenAI API Key".to_string())
            } else {
                Ok(config.openai_api_key.trim().to_string())
            }
        }
        _ => {
            if config.groq_api_key.trim().is_empty() {
                Err("請先設定 Groq API Key".to_string())
            } else {
                Ok(config.groq_api_key.trim().to_string())
            }
        }
    }
}

fn resolve_llm_params(config: &AppConfig) -> (String, String) {
    match config.llm_provider.as_str() {
        "openai" => (config.openai_api_key.trim().to_string(), String::new()),
        "lmstudio" => (String::new(), config.lmstudio_url.trim().to_string()),
        "ollama" => (String::new(), config.ollama_url.trim().to_string()),
        _ => (config.groq_api_key.trim().to_string(), String::new()),
    }
}

/// Correct text with conversation context, then record result into history.
fn correct_with_history(client: &api::AiClient, config: &AppConfig, text: &str, use_context: bool) -> String {
    if text.trim().is_empty() { return text.to_string(); }
    let ctx = if use_context { get_context() } else { Vec::new() };
    let (llm_key, llm_url) = resolve_llm_params(config);

    // Cloud LLM requires an API key; if missing, skip LLM and keep transcribed text
    if matches!(config.llm_provider.as_str(), "groq" | "openai") && llm_key.is_empty() {
        eprintln!("[Correct] Missing API key for {}, skipping correction", config.llm_provider);
        push_history(text);
        return text.to_string();
    }

    let result = match client.correct_with_context(
        text,
        &ctx,
        &config.llm_provider,
        &config.llm_model,
        &llm_key,
        &llm_url,
    ) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[Correct] failed: {}, using original", e);
            text.to_string()
        }
    };
    push_history(&result);
    result
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub groq_api_key: String,
    pub openai_api_key: String,
    pub stt_provider: String,
    pub stt_model: String,
    pub llm_provider: String,
    pub llm_model: String,
    pub lmstudio_url: String,
    pub ollama_url: String,
    pub auto_correct: bool,
    pub auto_start: bool,
    pub hotkey: String,
    pub context_sentences: usize,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            groq_api_key: String::new(),
            openai_api_key: String::new(),
            stt_provider: "groq".to_string(),
            stt_model: "whisper-large-v3-turbo".to_string(),
            llm_provider: "groq".to_string(),
            llm_model: "llama-3.1-8b-instant".to_string(),
            lmstudio_url: "http://localhost:1234/v1".to_string(),
            ollama_url: "http://localhost:11434/v1".to_string(),
            auto_correct: true,
            auto_start: false,
            hotkey: "F9".to_string(),
            context_sentences: 5,
        }
    }
}

fn legacy_config_path() -> Option<std::path::PathBuf> {
    std::env::current_exe().ok()
        .and_then(|e| e.parent().map(|d| d.join("voicetype-config.json")))
}

/// 設定檔存放於 %APPDATA%\VoiceType（任何安裝位置皆可寫入，升級／重裝不遺失）
fn get_config_path() -> std::path::PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.to_path_buf())))
        .unwrap_or_default();
    let dir = base.join("VoiceType");
    let _ = std::fs::create_dir_all(&dir);
    let p = dir.join("voicetype-config.json");
    // 舊版相容：若新位置沒有、但 exe 旁有舊設定檔，自動搬移
    if !p.exists() {
        if let Some(old) = legacy_config_path() {
            if old.exists() { let _ = std::fs::copy(&old, &p); }
        }
    }
    p
}

fn get_config() -> Result<AppConfig, String> {
    let p = get_config_path();
    if !p.exists() { return Ok(AppConfig::default()); }
    let c = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
    serde_json::from_str(&c).map_err(|e| e.to_string())
}

fn save_config(config: &AppConfig) -> Result<(), String> {
    let c = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(get_config_path(), c).map_err(|e| e.to_string())
}

#[tauri::command]
fn start_recording(state: State<'_, AppState>) -> Result<String, String> {
    eprintln!("[Cmd] start_recording");
    let manager = state.audio_manager.lock().map_err(|e| e.to_string())?;
    manager.start_recording(None)
}

#[tauri::command]
fn stop_recording(state: State<'_, AppState>) -> Result<audio::StopRecordingResult, String> {
    eprintln!("[Cmd] stop_recording");
    let manager = state.audio_manager.lock().map_err(|e| e.to_string())?;
    manager.stop_recording()
}

#[tauri::command]
async fn transcribe(audio_path: String) -> Result<String, String> {
    eprintln!("[Cmd] transcribe: {}", audio_path);
    let config = get_config()?;
    let stt_key = resolve_stt_key(&config)?;
    let stt_provider = config.stt_provider.clone();
    let stt_model = config.stt_model.clone();

    let client = api::AiClient::new();
    let text = tokio::task::spawn_blocking(move || {
        client.transcribe(std::path::Path::new(&audio_path), &stt_provider, &stt_model, &stt_key)
    })
    .await
    .map_err(|e| e.to_string())??;

    let final_text = if config.auto_correct && !text.trim().is_empty() {
        let client2 = api::AiClient::new();
        let cfg2 = config.clone();
        let t = text.clone();
        tokio::task::spawn_blocking(move || correct_with_history(&client2, &cfg2, &t, true))
            .await
            .map_err(|e| e.to_string())?
    } else {
        text
    };

    // 每句結尾加一個空格，連續貼上時句子之間有分隔
    let paste_text = format!("{} ", final_text.trim_end());
    {
        let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        cb.set_text(&paste_text).map_err(|e| e.to_string())?;
    }
    std::thread::sleep(std::time::Duration::from_millis(300));
    hotkey::simulate_paste()?;
    Ok(final_text)
}

#[tauri::command]
async fn fetch_models_command(
    provider: String,
    api_key: String,
    base_url: String,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        let client = api::AiClient::new();
        client.fetch_models(&provider, &api_key, &base_url)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn get_audio_level(state: State<'_, AppState>) -> f32 {
    f32::from_bits(state.level_bits.load(Ordering::Relaxed))
}

#[tauri::command]
fn get_config_command() -> Result<AppConfig, String> { get_config() }

#[tauri::command]
fn set_config(config: AppConfig) -> Result<(), String> {
    // Apply auto-start setting to Windows Registry
    if let Err(e) = autostart::set_autostart(config.auto_start) {
        eprintln!("[Config] autostart apply failed: {}", e);
        return Err(e);
    }
    // Update active hotkey VK
    hotkey::set_hotkey_vk(hotkey::key_name_to_vk(&config.hotkey));
    save_config(&config)
}

#[tauri::command]
fn get_history_command() -> Vec<String> {
    get_context()
}

#[tauri::command]
fn clear_history_command() {
    if let Ok(mut h) = history().lock() {
        h.clear();
        eprintln!("[History] Cleared");
    }
}

#[tauri::command]
fn get_autostart() -> bool { autostart::get_autostart() }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    eprintln!("[VoiceType] Starting...");

    // Apply configured hotkey
    if let Ok(cfg) = get_config() {
        hotkey::set_hotkey_vk(hotkey::key_name_to_vk(&cfg.hotkey));
    }

    // Ensure registry auto-start matches saved config (e.g. exe moved after update)
    if let Ok(cfg) = get_config() {
        if cfg.auto_start {
            if let Err(e) = autostart::set_autostart(true) {
                eprintln!("[VoiceType] autostart ensure failed: {}", e);
            }
        }
    }

    let audio_manager = AudioManager::new().expect("Cannot create AudioManager");
    let level_bits = audio_manager.level_bits.clone();
    let audio_arc = Arc::new(Mutex::new(audio_manager));

    // Start keyboard hook and get the channel
    let rx = hotkey::start_hook();

    // Clone Arc for the hotkey processing thread
    let am = audio_arc.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState {
            audio_manager: audio_arc,
            level_bits,
        })
        .setup(move |app| {
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                eprintln!("[Pipeline] Hotkey listener started");
                let mut is_recording = false;

                for pressed in rx.iter() {
                    eprintln!("[Pipeline] Hotkey event: pressed={}", pressed);

                    if pressed && !is_recording {
                        let manager = am.lock().map_err(|e| e.to_string());
                        if let Ok(m) = manager {
                            match m.start_recording(None) {
                                Ok(id) => {
                                    eprintln!("[Pipeline] Recording started: {}", id);
                                    is_recording = true;
                                    let _ = app_handle.emit("recording-state", true);
                                }
                                Err(e) => {
                                    eprintln!("[Pipeline] Start failed: {}", e);
                                    let _ = app_handle.emit("status", format!("錯誤: {}", e));
                                }
                            }
                        }
                    } else if !pressed && is_recording {
                        let manager = am.lock().map_err(|e| e.to_string());
                        if let Ok(m) = manager {
                            match m.stop_recording() {
                                Ok(result) => {
                                    eprintln!("[Pipeline] Stopped: {}s, path: {}", result.duration, result.audio_path);
                                    is_recording = false;
                                    let _ = app_handle.emit("recording-state", false);
                                    let _ = app_handle.emit("status", format!("轉錄與校正中 ({}秒)...", result.duration));

                                    let path = result.audio_path;
                                    let config = match get_config() {
                                        Ok(c) => c,
                                        Err(e) => {
                                            eprintln!("[Pipeline] Config error: {}", e);
                                            let _ = app_handle.emit("status", format!("錯誤: {}", e));
                                            continue;
                                        }
                                    };
                                    let stt_key = match resolve_stt_key(&config) {
                                        Ok(k) => k,
                                        Err(e) => {
                                            eprintln!("[Pipeline] {}", e);
                                            let _ = app_handle.emit("status", format!("錯誤: {}", e));
                                            continue;
                                        }
                                    };

                                    let client = api::AiClient::new();
                                    let text = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                                        client.transcribe(
                                            std::path::Path::new(&path),
                                            &config.stt_provider,
                                            &config.stt_model,
                                            &stt_key,
                                        )
                                    })) {
                                        Ok(Ok(t)) => t,
                                        Ok(Err(e)) => {
                                            eprintln!("[Pipeline] Transcribe error: {}", e);
                                            let _ = app_handle.emit("status", format!("錯誤: {}", e));
                                            continue;
                                        }
                                        Err(_) => {
                                            eprintln!("[Pipeline] Transcribe panicked");
                                            let _ = app_handle.emit("status", "錯誤: 語音辨識發生例外");
                                            continue;
                                        }
                                    };
                                    eprintln!("[Pipeline] Transcribed: {}", text);

                                    let final_text = if config.auto_correct {
                                        let client2 = api::AiClient::new();
                                        match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                                            correct_with_history(&client2, &config, &text, true)
                                        })) {
                                            Ok(c) => c,
                                            Err(_) => { eprintln!("[Pipeline] Correct panicked"); text }
                                        }
                                    } else {
                                        text
                                    };

                                    let paste_text = format!("{} ", final_text.trim_end());
                                    if let Ok(mut cb) = arboard::Clipboard::new() {
                                        let _ = cb.set_text(&paste_text);
                                    }

                                    if let Err(e) = hotkey::simulate_paste() {
                                        eprintln!("[Pipeline] Paste error: {}", e);
                                        let _ = app_handle.emit("status", format!("錯誤: {}", e));
                                    } else {
                                        eprintln!("[Pipeline] Pasted!");
                                        let preview: String = final_text.chars().take(26).collect();
                                        let suffix = if final_text.chars().count() > 26 { "..." } else { "" };
                                        let _ = app_handle.emit("status", format!("完成！已貼上: {}{}", preview, suffix));
                                    }
                                }
                                Err(e) => {
                                    eprintln!("[Pipeline] Stop error: {}", e);
                                    is_recording = false;
                                    let _ = app_handle.emit("recording-state", false);
                                    let _ = app_handle.emit("status", format!("錯誤: {}", e));
                                }
                            }
                        }
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_recording,
            stop_recording,
            transcribe,
            get_audio_level,
            get_config_command,
            set_config,
            get_autostart,
            get_history_command,
            clear_history_command,
            fetch_models_command,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
