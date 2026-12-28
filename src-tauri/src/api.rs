// VoiceType - Multi-Provider API module (Groq, OpenAI, LM Studio, Ollama)
use reqwest::blocking::multipart;
use serde::Deserialize;

pub struct AiClient {
    client: reqwest::blocking::Client,
}

#[derive(Deserialize)]
struct WhisperResponse {
    text: String,
}

#[derive(serde::Serialize)]
struct ChatRequest {
    model: String,
    messages: Vec<ChatMessage>,
    temperature: f32,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct ChatMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    choices: Vec<ChatChoice>,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Deserialize)]
struct OpenAiModelsResponse {
    data: Vec<OpenAiModelItem>,
}

#[derive(Deserialize)]
struct OpenAiModelItem {
    id: String,
}

#[derive(Deserialize)]
struct OllamaTagsResponse {
    models: Vec<OllamaModelItem>,
}

#[derive(Deserialize)]
struct OllamaModelItem {
    name: String,
}

/// Normalize an OpenAI-compatible base URL so it ends with `/v1`.
fn normalize_v1_url(raw: &str, default_url: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    let base = if trimmed.is_empty() { default_url } else { trimmed };
    if base.ends_with("/v1") {
        base.to_string()
    } else {
        format!("{}/v1", base)
    }
}

/// Strip trailing `/v1` to get the Ollama root URL for `/api/tags`.
fn ollama_root_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    let base = if trimmed.is_empty() {
        "http://localhost:11434"
    } else {
        trimmed
    };
    base.strip_suffix("/v1").unwrap_or(base).to_string()
}

impl AiClient {
    pub fn new() -> Self {
        let client = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(90))
            .build()
            .expect("Cannot create HTTP client");
        Self { client }
    }

    pub fn transcribe(
        &self,
        audio_path: &std::path::Path,
        stt_provider: &str,
        stt_model: &str,
        api_key: &str,
    ) -> Result<String, String> {
        eprintln!("[API] Transcribing ({}): {}", stt_provider, audio_path.display());
        let data = std::fs::read(audio_path).map_err(|e| format!("Read file failed: {}", e))?;
        let name = audio_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("audio.wav");

        let (endpoint, default_model) = match stt_provider {
            "openai" => (
                "https://api.openai.com/v1/audio/transcriptions",
                "whisper-1",
            ),
            _ => (
                "https://api.groq.com/openai/v1/audio/transcriptions",
                "whisper-large-v3-turbo",
            ),
        };

        let model = if stt_model.trim().is_empty() {
            default_model.to_string()
        } else {
            stt_model.trim().to_string()
        };

        let part = multipart::Part::bytes(data).file_name(name.to_string());
        let form = multipart::Form::new()
            .part("file", part)
            .text("model", model)
            .text("language", "zh".to_string())
            .text(
                "prompt",
                "以下是繁體中文的科技、AI、創客與教育領域對話（節目：科技教育聊聊天）。\
                 常見人名與單位：稻香國小邱文盛老師、佛光大學許惠美教授、S4A協會會長江昭漢、楊心國小鄭之婷。\
                 專有名詞：Arduino、Scratch、S4A、Micro:bit、ESP32、LLM、API、ChatGPT、Claude、Ollama、LM Studio、3D列印、雷射切割。"
                    .to_string(),
            );

        let resp = self
            .client
            .post(endpoint)
            .header("Authorization", format!("Bearer {}", api_key))
            .multipart(form)
            .send()
            .map_err(|e| format!("STT API request failed: {}", e))?;

        let status = resp.status();
        let body = resp.text().unwrap_or_default();
        eprintln!(
            "[API] Whisper response status: {}, body: {}",
            status,
            &body[..body.len().min(200)]
        );

        if !status.is_success() {
            return Err(format!("語音辨識 API 錯誤 ({}): {}", status, body));
        }

        let r: WhisperResponse =
            serde_json::from_str(&body).map_err(|e| format!("JSON parse error: {}", e))?;
        Ok(r.text)
    }

    /// Correct text using conversation context (previous sentences) and domain knowledge.
    pub fn correct_with_context(
        &self,
        text: &str,
        context: &[String],
        llm_provider: &str,
        llm_model: &str,
        api_key: &str,
        base_url: &str,
    ) -> Result<String, String> {
        eprintln!("[API] Correcting via {}: {}", llm_provider, text);

        let (endpoint, default_model, auth_token) = match llm_provider {
            "openai" => (
                "https://api.openai.com/v1/chat/completions".to_string(),
                "gpt-4o-mini",
                api_key.to_string(),
            ),
            "lmstudio" => {
                let v1 = normalize_v1_url(base_url, "http://localhost:1234/v1");
                let token = if api_key.trim().is_empty() {
                    "lm-studio".to_string()
                } else {
                    api_key.to_string()
                };
                (format!("{}/chat/completions", v1), "local-model", token)
            }
            "ollama" => {
                let v1 = normalize_v1_url(base_url, "http://localhost:11434/v1");
                let token = if api_key.trim().is_empty() {
                    "ollama".to_string()
                } else {
                    api_key.to_string()
                };
                (format!("{}/chat/completions", v1), "qwen2.5:7b", token)
            }
            _ => (
                "https://api.groq.com/openai/v1/chat/completions".to_string(),
                "llama-3.1-8b-instant",
                api_key.to_string(),
            ),
        };

        let model = if llm_model.trim().is_empty() {
            default_model.to_string()
        } else {
            llm_model.trim().to_string()
        };

        let system_prompt = "\
你是一位專業的台灣繁體中文語音轉文字校正與智慧整理專家，專精「科技、AI、創客（Maker）、教育」領域，並極度重視前後文語意連貫與專有名詞正確性。

【常見節目與成員專有名詞表（遇到同音或近似音務必修正為下列正確寫法，絕不可寫錯）】
- 節目名稱：科技教育聊聊天
- 成員與單位：
  1. 稻香國小邱文盛老師（或：邱文盛、邱文盛老師；不可誤植為丘文盛、邱文勝、邱文聖）
  2. 佛光大學許惠美教授（或：許惠美、許惠美教授；不可誤植為許慧美、許惠梅、徐惠美）
  3. S4A協會會長江昭漢（或：S4A協會、江昭漢、江昭漢會長；不可誤植為江招漢、江朝漢、江昭翰）
  4. 楊心國小鄭之婷（或：鄭之婷、鄭之婷老師；不可誤植為楊新國小、陽心國小、鄭芝婷、鄭志婷、鄭知婷）

【科技、AI、創客與教育領域關鍵字修正規範】
- AI 與軟體開發：AI、LLM、API、Prompt、Token、RAG、Agent、MCP、Groq、OpenAI、ChatGPT、GPT、Claude、Gemini、Whisper、Ollama、LM Studio、GGUF、Python、Rust、GitHub、Tauri、VS Code、ComfyUI、Stable Diffusion
- 創客與硬體實作：S4A（Scratch for Arduino）、Scratch、Arduino、ESP32、ESP8266、Raspberry Pi（樹莓派）、Micro:bit、mBlock、Blockly、感測器、伺服馬達、麵包板、杜邦線、焊錫、3D列印（PLA、STL、FDM）、雷射切割（雷切、Inkscape）、IoT（物聯網）、機電整合
- 教育與教學實務：108課綱、素養導向、STEAM、STEM、PBL、運算思維、創客教育、資訊科技、生活科技、教案、研習、公開觀課、探究與實作、生生用平板、學習歷程
- 上述專有名詞請依語境自動修正同音錯字並統一正確大小寫／術語，英文專有名詞保留原文不翻譯。

【核心校正原則】
1. 根據前文上下文修正：務必對照前文討論的主題、人名、工具與語境，判斷並修正同音異字與指代錯誤（如「再/在」「的/得/地」「他/她/它」「做/作」以及領域同音詞）。
2. 絕對繁體中文（台灣正體）：原文若有簡體字一律轉為台灣繁體，使用台灣慣用語法，嚴禁輸出任何簡體字。
3. 移除口語贅字與無意義語氣詞（如：那個、就是說、然後、嗯、啊、呃、的話），並補上正確適當的標點符號。
4. 長文智慧分段與條列：若內容包含多個重點、步驟或列舉事項，請主動進行邏輯分段與分類條列（1. 2. 3. 或 •）；若為簡短一兩句話，保持精煉自然。
5. 嚴格禁止額外輸出：保持發言原意，不捏造、不續寫、不評論。只輸出校正與排版後的最終文字，絕不輸出任何前言（如「以下是校正結果：」）、問候語或後記。";

        let user_content = if context.is_empty() {
            format!("【待校正語音原文】\n{}", text)
        } else {
            format!(
                "【前文上下文（已校正，請據此維持語意連貫並修正同音詞與專有名詞）】\n{}\n\n【待校正語音原文】\n{}",
                context.join("\n"),
                text
            )
        };

        let request = ChatRequest {
            model,
            messages: vec![
                ChatMessage {
                    role: "system".to_string(),
                    content: system_prompt.to_string(),
                },
                ChatMessage {
                    role: "user".to_string(),
                    content: user_content,
                },
            ],
            temperature: 0.2,
        };

        let resp = self
            .client
            .post(&endpoint)
            .header("Authorization", format!("Bearer {}", auth_token))
            .header("Content-Type", "application/json")
            .json(&request)
            .send()
            .map_err(|e| format!("LLM request failed: {}", e))?;

        let status = resp.status();
        let body = resp.text().unwrap_or_default();
        eprintln!("[API] LLM response status: {}", status);

        if !status.is_success() {
            eprintln!("[API] LLM error: {}", body);
            return Ok(text.to_string());
        }

        let r: ChatResponse =
            serde_json::from_str(&body).map_err(|e| format!("LLM JSON error: {}", e))?;

        Ok(r.choices
            .first()
            .map(|c| c.message.content.trim().to_string())
            .unwrap_or_else(|| text.to_string()))
    }

    /// Fetch available models from Groq, OpenAI, LM Studio, or Ollama.
    pub fn fetch_models(
        &self,
        provider: &str,
        api_key: &str,
        base_url: &str,
    ) -> Result<Vec<String>, String> {
        let short_client = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .map_err(|e| e.to_string())?;

        if provider == "ollama" {
            let root = ollama_root_url(base_url);
            let tags_url = format!("{}/api/tags", root);
            if let Ok(resp) = short_client.get(&tags_url).send() {
                if resp.status().is_success() {
                    if let Ok(tags) = resp.json::<OllamaTagsResponse>() {
                        let mut list: Vec<String> =
                            tags.models.into_iter().map(|m| m.name).collect();
                        list.sort();
                        return Ok(list);
                    }
                }
            }
        }

        let (models_url, auth_token) = match provider {
            "openai" => (
                "https://api.openai.com/v1/models".to_string(),
                api_key.to_string(),
            ),
            "lmstudio" => {
                let v1 = normalize_v1_url(base_url, "http://localhost:1234/v1");
                (format!("{}/models", v1), "lm-studio".to_string())
            }
            "ollama" => {
                let v1 = normalize_v1_url(base_url, "http://localhost:11434/v1");
                (format!("{}/models", v1), "ollama".to_string())
            }
            _ => (
                "https://api.groq.com/openai/v1/models".to_string(),
                api_key.to_string(),
            ),
        };

        let mut req = short_client.get(&models_url);
        if !auth_token.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", auth_token));
        }

        let resp = req
            .send()
            .map_err(|e| format!("無法連線至 {} ({})", provider, e))?;

        let status = resp.status();
        let body = resp.text().unwrap_or_default();
        if !status.is_success() {
            return Err(format!("取得模型列表失敗 ({}): {}", status, body));
        }

        let parsed: OpenAiModelsResponse =
            serde_json::from_str(&body).map_err(|e| format!("解析模型列表失敗: {}", e))?;

        let mut ids: Vec<String> = parsed.data.into_iter().map(|m| m.id).collect();
        if provider == "openai" {
            ids.retain(|id| {
                id.starts_with("gpt-")
                    || id.starts_with("o1")
                    || id.starts_with("o3")
                    || id.starts_with("o4")
                    || id.starts_with("chatgpt-")
            });
        } else if provider == "groq" {
            ids.retain(|id| !id.contains("whisper"));
        }
        ids.sort();
        ids.dedup();
        Ok(ids)
    }
}
