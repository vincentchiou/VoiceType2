import { useState, useEffect, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Mic, Square, Settings, History, Trash2, ArrowLeft, Sparkles, RefreshCw } from 'lucide-react'

type SttProvider = 'groq' | 'openai'
type LlmProvider = 'groq' | 'openai' | 'lmstudio' | 'ollama'

interface AppConfig {
  groq_api_key: string
  openai_api_key: string
  stt_provider: SttProvider
  stt_model: string
  llm_provider: LlmProvider
  llm_model: string
  lmstudio_url: string
  ollama_url: string
  auto_correct: boolean
  auto_start: boolean
  hotkey: string
  context_sentences: number
}

const DEFAULT_CONFIG: AppConfig = {
  groq_api_key: '',
  openai_api_key: '',
  stt_provider: 'groq',
  stt_model: 'whisper-large-v3-turbo',
  llm_provider: 'groq',
  llm_model: 'llama-3.1-8b-instant',
  lmstudio_url: 'http://localhost:1234/v1',
  ollama_url: 'http://localhost:11434/v1',
  auto_correct: true,
  auto_start: false,
  hotkey: 'F9',
  context_sentences: 5,
}

const STT_MODELS: Record<SttProvider, string[]> = {
  groq: ['whisper-large-v3-turbo', 'whisper-large-v3'],
  openai: ['whisper-1', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe'],
}

const PRESET_LLM_MODELS: Record<LlmProvider, string[]> = {
  groq: [
    'llama-3.1-8b-instant',
    'llama-3.3-70b-versatile',
    'qwen/qwen3-32b',
    'meta-llama/llama-4-scout-17b-16e-instruct',
  ],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1-nano'],
  lmstudio: ['local-model'],
  ollama: ['qwen2.5:7b', 'qwen2.5:14b', 'llama3.1:8b', 'gemma3:12b'],
}

const LLM_PROVIDER_LABELS: Record<LlmProvider, string> = {
  groq: 'Groq (雲端)',
  openai: 'OpenAI (雲端)',
  lmstudio: 'LM Studio (本地)',
  ollama: 'Ollama (本地)',
}

function hasRequiredSttKey(cfg: AppConfig): boolean {
  if (cfg.stt_provider === 'openai') return !!cfg.openai_api_key.trim()
  return !!cfg.groq_api_key.trim()
}

function App() {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG)
  const [isRecording, setIsRecording] = useState(false)
  const [status, setStatus] = useState('載入中...')
  const [showSettings, setShowSettings] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [historyList, setHistoryList] = useState<string[]>([])

  // Settings form states
  const [groqKeyInput, setGroqKeyInput] = useState('')
  const [openaiKeyInput, setOpenaiKeyInput] = useState('')
  const [sttProviderInput, setSttProviderInput] = useState<SttProvider>('groq')
  const [sttModelInput, setSttModelInput] = useState('whisper-large-v3-turbo')
  const [llmProviderInput, setLlmProviderInput] = useState<LlmProvider>('groq')
  const [llmModelInput, setLlmModelInput] = useState('llama-3.1-8b-instant')
  const [lmstudioUrlInput, setLmstudioUrlInput] = useState('http://localhost:1234/v1')
  const [ollamaUrlInput, setOllamaUrlInput] = useState('http://localhost:11434/v1')
  const [autoCorrectInput, setAutoCorrectInput] = useState(true)
  const [autoStartInput, setAutoStartInput] = useState(false)
  const [hotkeyInput, setHotkeyInput] = useState('F9')
  const [contextSentencesInput, setContextSentencesInput] = useState(5)

  const [fetchedModels, setFetchedModels] = useState<Record<LlmProvider, string[]>>({
    groq: [],
    openai: [],
    lmstudio: [],
    ollama: [],
  })
  const [fetchingModels, setFetchingModels] = useState(false)
  const [modelFetchHint, setModelFetchHint] = useState('')
  const [customModelMode, setCustomModelMode] = useState(false)
  const [waveBars, setWaveBars] = useState<number[]>([0.18, 0.25, 0.32, 0.4, 0.48, 0.4, 0.32, 0.25, 0.18])

  const isRecordingRef = useRef(false)
  const processingRef = useRef(false)

  useEffect(() => {
    if (!isRecording) {
      setWaveBars([0.18, 0.25, 0.32, 0.4, 0.48, 0.4, 0.32, 0.25, 0.18])
      return
    }
    let cancelled = false
    const timer = window.setInterval(async () => {
      try {
        const lvl = await invoke<number>('get_audio_level')
        if (cancelled) return
        const base = Math.max(0.14, Math.min(1, lvl))
        const weights = [0.42, 0.62, 0.8, 0.94, 1.0, 0.94, 0.8, 0.62, 0.42]
        setWaveBars(
          weights.map((w) => {
            const jitter = 0.82 + Math.random() * 0.36
            return Math.max(0.14, Math.min(1, base * w * jitter))
          })
        )
      } catch {
        // ignore polling error
      }
    }, 65)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [isRecording])

  const syncFormFromConfig = useCallback((cfg: AppConfig) => {
    setGroqKeyInput(cfg.groq_api_key)
    setOpenaiKeyInput(cfg.openai_api_key)
    setSttProviderInput(cfg.stt_provider)
    setSttModelInput(cfg.stt_model)
    setLlmProviderInput(cfg.llm_provider)
    setLlmModelInput(cfg.llm_model)
    setLmstudioUrlInput(cfg.lmstudio_url)
    setOllamaUrlInput(cfg.ollama_url)
    setAutoCorrectInput(cfg.auto_correct)
    setAutoStartInput(cfg.auto_start)
    setHotkeyInput(cfg.hotkey)
    setContextSentencesInput(cfg.context_sentences)
    setModelFetchHint('')
    setCustomModelMode(false)
  }, [])

  const refreshHistory = useCallback(async () => {
    try {
      const list = await invoke<string[]>('get_history_command')
      setHistoryList(list || [])
    } catch {
      setHistoryList([])
    }
  }, [])

  const startRec = useCallback(async () => {
    if (isRecordingRef.current || processingRef.current) return
    try {
      await invoke('start_recording')
      isRecordingRef.current = true
      setIsRecording(true)
      setStatus('錄音中... 請說話')
    } catch (err) {
      setStatus(`錯誤: ${err}`)
    }
  }, [])

  const stopRec = useCallback(async () => {
    if (!isRecordingRef.current || processingRef.current) return
    try {
      processingRef.current = true
      setIsRecording(false)
      isRecordingRef.current = false
      setStatus('處理中...')
      const result = await invoke<{ audio_path: string; duration: number }>('stop_recording')
      setStatus(`轉錄與校正中 (${result.duration}秒)...`)
      const text = await invoke<string>('transcribe', { audioPath: result.audio_path })
      setStatus(`完成！已貼上: ${text.substring(0, 26)}${text.length > 26 ? '...' : ''}`)
      refreshHistory()
    } catch (err) {
      setStatus(`錯誤: ${err}`)
    } finally {
      processingRef.current = false
    }
  }, [refreshHistory])

  useEffect(() => {
    invoke<AppConfig>('get_config_command').then((cfg) => {
      const sttProv: SttProvider = cfg.stt_provider === 'openai' ? 'openai' : 'groq'
      const llmProv: LlmProvider =
        cfg.llm_provider === 'openai' || cfg.llm_provider === 'lmstudio' || cfg.llm_provider === 'ollama'
          ? cfg.llm_provider
          : 'groq'

      const activeCfg: AppConfig = {
        groq_api_key: cfg.groq_api_key || '',
        openai_api_key: cfg.openai_api_key || '',
        stt_provider: sttProv,
        stt_model: cfg.stt_model || STT_MODELS[sttProv][0],
        llm_provider: llmProv,
        llm_model: cfg.llm_model || PRESET_LLM_MODELS[llmProv][0],
        lmstudio_url: cfg.lmstudio_url || 'http://localhost:1234/v1',
        ollama_url: cfg.ollama_url || 'http://localhost:11434/v1',
        auto_correct: cfg.auto_correct ?? true,
        auto_start: cfg.auto_start ?? false,
        hotkey: cfg.hotkey || 'F9',
        context_sentences: cfg.context_sentences || 5,
      }
      setConfig(activeCfg)
      syncFormFromConfig(activeCfg)

      invoke<boolean>('get_autostart').then(setAutoStartInput).catch(() => {})
      if (!hasRequiredSttKey(activeCfg)) {
        setShowSettings(true)
        setStatus(`請先設定 ${activeCfg.stt_provider === 'openai' ? 'OpenAI' : 'Groq'} API Key`)
      } else {
        setStatus(`就緒 — 按住 ${activeCfg.hotkey} 開始錄音`)
      }
      refreshHistory()
    }).catch((err) => {
      setStatus(`錯誤: ${err}`)
      setShowSettings(true)
    })

    const p1 = listen<boolean>('recording-state', (event) => {
      if (event.payload) {
        isRecordingRef.current = true
        setIsRecording(true)
        setStatus('錄音中... 請說話')
      } else {
        isRecordingRef.current = false
        setIsRecording(false)
        setStatus('處理中...')
      }
    })

    const p2 = listen<string>('status', (event) => {
      setStatus(event.payload)
      if (event.payload.startsWith('完成')) {
        isRecordingRef.current = false
        processingRef.current = false
        setIsRecording(false)
        refreshHistory()
      }
      if (event.payload.startsWith('錯誤')) {
        isRecordingRef.current = false
        processingRef.current = false
        setIsRecording(false)
      }
    })

    const p3 = listen<boolean>('hotkey-event', (event) => {
      if (event.payload) startRec()
      else stopRec()
    })

    return () => { p1.then(fn => fn()); p2.then(fn => fn()); p3.then(fn => fn()) }
  }, [startRec, stopRec, refreshHistory, syncFormFromConfig])

  const handleButton = async () => {
    if (isRecordingRef.current) await stopRec()
    else await startRec()
  }

  const handleSttProviderChange = (next: SttProvider) => {
    setSttProviderInput(next)
    if (!STT_MODELS[next].includes(sttModelInput)) {
      setSttModelInput(STT_MODELS[next][0])
    }
  }

  const handleLlmProviderChange = (next: LlmProvider) => {
    setLlmProviderInput(next)
    setModelFetchHint('')
    setCustomModelMode(false)
    const candidates = fetchedModels[next].length > 0 ? fetchedModels[next] : PRESET_LLM_MODELS[next]
    setLlmModelInput(candidates[0] || '')
  }

  const handleFetchModels = async () => {
    setFetchingModels(true)
    setModelFetchHint('正在偵測模型列表...')
    try {
      const apiKey =
        llmProviderInput === 'groq'
          ? groqKeyInput.trim()
          : llmProviderInput === 'openai'
          ? openaiKeyInput.trim()
          : ''
      const baseUrl =
        llmProviderInput === 'lmstudio'
          ? lmstudioUrlInput.trim()
          : llmProviderInput === 'ollama'
          ? ollamaUrlInput.trim()
          : ''

      if ((llmProviderInput === 'groq' || llmProviderInput === 'openai') && !apiKey) {
        setModelFetchHint(`請先輸入 ${llmProviderInput === 'openai' ? 'OpenAI' : 'Groq'} API Key`)
        setFetchingModels(false)
        return
      }

      const list = await invoke<string[]>('fetch_models_command', {
        provider: llmProviderInput,
        apiKey,
        baseUrl,
      })

      if (list.length === 0) {
        setModelFetchHint('連線成功，但目前沒有可用的模型')
      } else {
        setFetchedModels((prev) => ({ ...prev, [llmProviderInput]: list }))
        if (!list.includes(llmModelInput)) {
          setLlmModelInput(list[0])
        }
        setCustomModelMode(false)
        setModelFetchHint(`已取得 ${list.length} 個模型`)
      }
    } catch (err) {
      setModelFetchHint(`${err}`)
    } finally {
      setFetchingModels(false)
    }
  }

  const saveSettings = async () => {
    try {
      const newConfig: AppConfig = {
        groq_api_key: groqKeyInput.trim(),
        openai_api_key: openaiKeyInput.trim(),
        stt_provider: sttProviderInput,
        stt_model: sttModelInput.trim() || STT_MODELS[sttProviderInput][0],
        llm_provider: llmProviderInput,
        llm_model: llmModelInput.trim() || PRESET_LLM_MODELS[llmProviderInput][0],
        lmstudio_url: lmstudioUrlInput.trim() || 'http://localhost:1234/v1',
        ollama_url: ollamaUrlInput.trim() || 'http://localhost:11434/v1',
        auto_correct: autoCorrectInput,
        auto_start: autoStartInput,
        hotkey: hotkeyInput,
        context_sentences: Number(contextSentencesInput) || 5,
      }
      await invoke('set_config', { config: newConfig })
      setConfig(newConfig)
      setShowSettings(false)
      setStatus(
        hasRequiredSttKey(newConfig)
          ? `就緒 — 按住 ${newConfig.hotkey} 開始錄音`
          : `請先設定 ${newConfig.stt_provider === 'openai' ? 'OpenAI' : 'Groq'} API Key`
      )
    } catch (err) {
      setStatus(`儲存失敗: ${err}`)
    }
  }

  const clearHistory = async () => {
    try {
      await invoke('clear_history_command')
      setHistoryList([])
    } catch (err) {
      console.error(err)
    }
  }

  const isError = status.startsWith('錯誤') || status.startsWith('儲存失敗')
  const isDone = status.startsWith('完成')

  const statusBoxStyle: React.CSSProperties = isRecording
    ? { background: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c' }
    : isError
    ? { background: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c' }
    : isDone
    ? { background: '#f0fdf4', border: '1px solid #86efac', color: '#15803d' }
    : { background: '#f8fafc', border: '1px solid #cbd5e1', color: '#0f172a' }

  const shellStyle: React.CSSProperties = {
    minHeight: '100vh',
    padding: '12px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }

  const cardStyle: React.CSSProperties = {
    width: '100%',
    maxWidth: '396px',
    maxHeight: 'calc(100vh - 24px)',
    overflowY: 'auto',
    background: '#ffffff',
    borderRadius: '20px',
    border: '1px solid rgba(226, 232, 240, 0.9)',
    boxShadow: '0 12px 32px rgba(30, 41, 59, 0.08), 0 2px 6px rgba(30, 41, 59, 0.04)',
    padding: '16px 18px 18px 18px',
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '7px 10px',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    fontSize: '12.5px',
    color: '#0f172a',
    background: '#ffffff',
  }

  const labelStyle: React.CSSProperties = {
    display: 'block',
    marginBottom: '4px',
    fontWeight: 600,
    fontSize: '12px',
    color: '#0f172a',
  }

  const authorBanner = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '6px',
        background: 'linear-gradient(90deg, #eef2ff 0%, #e0f2fe 100%)',
        border: '1px solid #c7d2fe',
        borderRadius: '10px',
        padding: '6px 12px',
        marginBottom: '12px',
        fontSize: '12.5px',
        fontWeight: 700,
        color: '#312e81',
        letterSpacing: '0.3px',
      }}
    >
      <Sparkles size={14} color="#4f46e5" />
      <span>製作套件：邱文盛</span>
    </div>
  )

  // 畫面 1：設定介面
  if (showSettings) {
    const needGroqKey = sttProviderInput === 'groq' || llmProviderInput === 'groq'
    const needOpenaiKey = sttProviderInput === 'openai' || llmProviderInput === 'openai'
    const baseModelList =
      fetchedModels[llmProviderInput].length > 0
        ? fetchedModels[llmProviderInput]
        : PRESET_LLM_MODELS[llmProviderInput]
    const modelOptions =
      llmModelInput && !baseModelList.includes(llmModelInput)
        ? [llmModelInput, ...baseModelList]
        : baseModelList

    return (
      <div style={shellStyle}>
        <div style={cardStyle}>
          {authorBanner}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
            <h2 style={{ color: '#1e1b4b', margin: 0, fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Settings size={17} color="#4f46e5" />
              <span>偏好設定</span>
            </h2>
            <span style={{ fontSize: '11px', fontWeight: 700, background: '#ede9fe', color: '#5b21b6', padding: '2px 8px', borderRadius: '999px' }}>
              v1.0.5
            </span>
          </div>

          {/* 語音辨識 (STT) 引擎 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
            <div>
              <label style={labelStyle}>語音辨識 (STT)</label>
              <select
                value={sttProviderInput}
                onChange={(e) => handleSttProviderChange(e.target.value as SttProvider)}
                style={inputStyle}
              >
                <option value="groq">Groq Whisper</option>
                <option value="openai">OpenAI Whisper</option>
              </select>
            </div>
            <div>
              <label style={labelStyle}>STT 模型</label>
              <select
                value={sttModelInput}
                onChange={(e) => setSttModelInput(e.target.value)}
                style={inputStyle}
              >
                {STT_MODELS[sttProviderInput].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>

          {/* 文字校正 (LLM) 供應商與模型 */}
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>AI 文字校正引擎 (LLM)</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#334155', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoCorrectInput}
                  onChange={(e) => setAutoCorrectInput(e.target.checked)}
                  style={{ accentColor: '#4f46e5' }}
                />
                <span>啟用校正</span>
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
              <div>
                <select
                  value={llmProviderInput}
                  onChange={(e) => handleLlmProviderChange(e.target.value as LlmProvider)}
                  style={inputStyle}
                  disabled={!autoCorrectInput}
                >
                  <option value="groq">Groq (雲端)</option>
                  <option value="openai">OpenAI (雲端)</option>
                  <option value="lmstudio">LM Studio (本地)</option>
                  <option value="ollama">Ollama (本地)</option>
                </select>
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button
                  type="button"
                  onClick={handleFetchModels}
                  disabled={!autoCorrectInput || fetchingModels}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    background: '#eef2ff',
                    border: '1px solid #c7d2fe',
                    borderRadius: '8px',
                    color: '#3730a3',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: fetchingModels ? 'wait' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                  }}
                >
                  <RefreshCw size={12} />
                  <span>{fetchingModels ? '偵測中...' : '偵測模型'}</span>
                </button>
              </div>
            </div>

            {/* 模型選擇 / 自訂 */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155' }}>選擇校正模型</span>
                <button
                  type="button"
                  onClick={() => setCustomModelMode((v) => !v)}
                  style={{ background: 'none', border: 'none', color: '#4f46e5', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                >
                  {customModelMode ? '改用下拉選單' : '手動輸入名稱'}
                </button>
              </div>
              {customModelMode ? (
                <input
                  type="text"
                  value={llmModelInput}
                  onChange={(e) => setLlmModelInput(e.target.value)}
                  style={inputStyle}
                  placeholder="輸入模型 ID（例如 qwen2.5:7b）"
                  disabled={!autoCorrectInput}
                />
              ) : (
                <select
                  value={llmModelInput}
                  onChange={(e) => setLlmModelInput(e.target.value)}
                  style={inputStyle}
                  disabled={!autoCorrectInput}
                >
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              )}
              {modelFetchHint && (
                <p style={{ fontSize: '11px', color: modelFetchHint.includes('失敗') || modelFetchHint.includes('無法') || modelFetchHint.includes('請先') ? '#dc2626' : '#4f46e5', marginTop: '4px' }}>
                  {modelFetchHint}
                </p>
              )}
            </div>

            {/* 本地端點設定 (LM Studio / Ollama) */}
            {llmProviderInput === 'lmstudio' && (
              <div style={{ marginTop: '8px' }}>
                <label style={labelStyle}>LM Studio 伺服器位址</label>
                <input
                  type="text"
                  value={lmstudioUrlInput}
                  onChange={(e) => setLmstudioUrlInput(e.target.value)}
                  style={inputStyle}
                  placeholder="http://localhost:1234/v1"
                />
              </div>
            )}
            {llmProviderInput === 'ollama' && (
              <div style={{ marginTop: '8px' }}>
                <label style={labelStyle}>Ollama 伺服器位址</label>
                <input
                  type="text"
                  value={ollamaUrlInput}
                  onChange={(e) => setOllamaUrlInput(e.target.value)}
                  style={inputStyle}
                  placeholder="http://localhost:11434/v1"
                />
              </div>
            )}
          </div>

          {/* API Keys (依所選引擎動態顯示) */}
          {needGroqKey && (
            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>Groq API Key（https://console.groq.com）</label>
              <input
                type="password"
                value={groqKeyInput}
                onChange={(e) => setGroqKeyInput(e.target.value)}
                style={inputStyle}
                placeholder="gsk_..."
              />
            </div>
          )}

          {needOpenaiKey && (
            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>OpenAI API Key（https://platform.openai.com）</label>
              <input
                type="password"
                value={openaiKeyInput}
                onChange={(e) => setOpenaiKeyInput(e.target.value)}
                style={inputStyle}
                placeholder="sk-..."
              />
            </div>
          )}

          {/* 快捷鍵與上下文記憶 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
            <div>
              <label style={labelStyle}>自訂快捷鍵</label>
              <select
                value={hotkeyInput}
                onChange={(e) => setHotkeyInput(e.target.value)}
                style={inputStyle}
              >
                <option value="F9">F9（預設）</option>
                <option value="F8">F8</option>
                <option value="F7">F7</option>
                <option value="F10">F10</option>
                <option value="F11">F11</option>
                <option value="F12">F12</option>
                <option value="ScrollLock">ScrollLock</option>
                <option value="Pause">Pause</option>
              </select>
            </div>

            <div>
              <label style={labelStyle}>上下文記憶句數</label>
              <select
                value={contextSentencesInput}
                onChange={(e) => setContextSentencesInput(Number(e.target.value))}
                style={inputStyle}
              >
                <option value={1}>1 句（極速）</option>
                <option value={3}>3 句</option>
                <option value={5}>5 句（推薦）</option>
                <option value={8}>8 句</option>
                <option value={10}>10 句（深層）</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <input
              type="checkbox"
              id="autostart-chk"
              checked={autoStartInput}
              onChange={(e) => setAutoStartInput(e.target.checked)}
              style={{ width: '15px', height: '15px', accentColor: '#4f46e5', cursor: 'pointer' }}
            />
            <label htmlFor="autostart-chk" style={{ fontWeight: 600, fontSize: '12.5px', color: '#0f172a', cursor: 'pointer' }}>
              Windows 開機自動啟動
            </label>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => setShowSettings(false)}
              style={{
                flex: 1,
                padding: '9px',
                background: '#e2e8f0',
                color: '#1e293b',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
              }}
            >
              <ArrowLeft size={15} />
              <span>返回</span>
            </button>
            <button
              onClick={saveSettings}
              style={{
                flex: 2,
                padding: '9px',
                background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                fontSize: '13.5px',
                cursor: 'pointer',
                fontWeight: 700,
              }}
            >
              儲存設定
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 畫面 2：歷程紀錄介面
  if (showHistory) {
    return (
      <div style={shellStyle}>
        <div style={cardStyle}>
          {authorBanner}
          <h2 style={{ color: '#1e1b4b', textAlign: 'center', margin: '0 0 4px 0', fontSize: '17px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            <History size={18} color="#4f46e5" />
            <span>連續上下文歷史紀錄</span>
          </h2>
          <p style={{ color: '#475569', fontSize: '12px', marginBottom: '12px', textAlign: 'center' }}>
            AI 校正時會參考下列前文維持同音字與術語連貫
          </p>
          <div style={{ maxHeight: '260px', overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 12px', background: '#f8fafc' }}>
            {historyList.length === 0 ? (
              <p style={{ color: '#64748b', textAlign: 'center', padding: '24px 0', fontSize: '13px' }}>
                尚無對話記憶紀錄
              </p>
            ) : (
              historyList.map((item, index) => (
                <div key={index} style={{ padding: '7px 0', borderBottom: index < historyList.length - 1 ? '1px dashed #cbd5e1' : 'none', fontSize: '13px', color: '#0f172a', lineHeight: 1.5 }}>
                  <span style={{ fontWeight: 700, color: '#4f46e5', marginRight: '6px' }}>{index + 1}.</span>
                  <span>{item}</span>
                </div>
              ))
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px', marginTop: '14px' }}>
            <button
              onClick={() => setShowHistory(false)}
              style={{ flex: 1, padding: '10px', background: '#e2e8f0', color: '#1e293b', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '13.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
            >
              <ArrowLeft size={15} />
              <span>返回</span>
            </button>
            <button
              onClick={clearHistory}
              style={{ flex: 1, padding: '10px', background: '#dc2626', color: '#ffffff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '13.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
            >
              <Trash2 size={15} />
              <span>清空記憶</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 畫面 3：主打字視窗
  return (
    <div style={shellStyle}>
      <div style={{ ...cardStyle, textAlign: 'center' }}>
        {authorBanner}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <span style={{ fontSize: '11.5px', fontWeight: 700, background: '#ede9fe', color: '#5b21b6', padding: '3px 10px', borderRadius: '999px' }}>
            v1.0.5 正式版
          </span>
          <button
            onClick={() => { refreshHistory(); setShowHistory(true) }}
            style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              color: '#1e293b',
              fontSize: '12px',
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: '8px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <History size={13} color="#4f46e5" />
            <span>歷史紀錄 ({historyList.length})</span>
          </button>
        </div>

        <h1 style={{ color: '#1e1b4b', fontSize: '26px', fontWeight: 800, margin: '0 0 3px 0', letterSpacing: '-0.3px' }}>
          VoiceType 2
        </h1>
        <p style={{ color: '#475569', fontSize: '12.5px', fontWeight: 500, marginBottom: '8px' }}>
          全域 AI 繁體中文語音輸入工具
        </p>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '999px', padding: '3px 10px', fontSize: '11px', color: '#475569', marginBottom: '16px' }}>
          <span>STT: {config.stt_provider === 'openai' ? 'OpenAI' : 'Groq'}</span>
          <span>•</span>
          <span>
            {config.auto_correct
              ? `LLM: ${LLM_PROVIDER_LABELS[config.llm_provider]} (${config.llm_model})`
              : 'LLM: 已停用'}
          </span>
        </div>

        <button
          onClick={handleButton}
          className={isRecording ? 'mic-btn-recording' : 'mic-btn-idle'}
          style={{
            width: '92px',
            height: '92px',
            borderRadius: '50%',
            border: isRecording ? '4px solid #fecaca' : '4px solid #e0e7ff',
            background: isRecording
              ? 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'
              : 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
            color: '#ffffff',
            cursor: 'pointer',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: isRecording
              ? '0 8px 20px rgba(220, 38, 38, 0.35)'
              : '0 8px 20px rgba(79, 70, 229, 0.3)',
          }}
        >
          {isRecording ? <Square size={32} fill="#ffffff" /> : <Mic size={36} />}
        </button>

        {/* 即時語音聲頻波形動畫 */}
        <div
          style={{
            height: '30px',
            marginTop: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            opacity: isRecording ? 1 : 0,
            transition: 'opacity 0.2s ease',
            pointerEvents: 'none',
          }}
          aria-hidden={!isRecording}
        >
          {waveBars.map((val, idx) => (
            <span
              key={idx}
              style={{
                width: '4px',
                height: `${Math.round(val * 26)}px`,
                borderRadius: '999px',
                background: 'linear-gradient(180deg, #ef4444 0%, #f97316 100%)',
                transition: 'height 0.08s ease-out',
              }}
            />
          ))}
        </div>

        <div
          style={{
            ...statusBoxStyle,
            marginTop: '10px',
            padding: '9px 12px',
            borderRadius: '10px',
            fontWeight: 600,
            fontSize: '13px',
            lineHeight: 1.4,
            wordBreak: 'break-word',
          }}
        >
          {status}
        </div>

        <div style={{ marginTop: '12px', fontSize: '12.5px', color: '#334155', fontWeight: 500 }}>
          按住{' '}
          <kbd
            style={{
              display: 'inline-block',
              fontWeight: 700,
              color: '#0f172a',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              boxShadow: '0 2px 0 #cbd5e1',
              padding: '2px 8px',
              borderRadius: '6px',
              fontFamily: 'monospace',
              margin: '0 2px',
            }}
          >
            {config.hotkey || 'F9'}
          </kbd>{' '}
          說話，鬆開自動輸入
        </div>

        <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #f1f5f9' }}>
          <button
            onClick={() => {
              syncFormFromConfig(config)
              setShowSettings(true)
            }}
            style={{
              width: '100%',
              padding: '9px 12px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              color: '#1e293b',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <Settings size={15} color="#4f46e5" />
            <span>偏好設定（API Key・模型・快捷鍵）</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export default App
