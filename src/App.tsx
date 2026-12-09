import { useState, useEffect, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Mic, Square, Settings, History, Trash2, ArrowLeft, Sparkles } from 'lucide-react'

interface AppConfig {
  groq_api_key: string
  auto_correct: boolean
  auto_start: boolean
  hotkey: string
  context_sentences: number
}

function App() {
  const [config, setConfig] = useState<AppConfig>({
    groq_api_key: '',
    auto_correct: true,
    auto_start: false,
    hotkey: 'F9',
    context_sentences: 5,
  })
  const [isRecording, setIsRecording] = useState(false)
  const [status, setStatus] = useState('載入中...')
  const [showSettings, setShowSettings] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [historyList, setHistoryList] = useState<string[]>([])

  const [apiKeyInput, setApiKeyInput] = useState('')
  const [autoStartInput, setAutoStartInput] = useState(false)
  const [hotkeyInput, setHotkeyInput] = useState('F9')
  const [contextSentencesInput, setContextSentencesInput] = useState(5)

  const isRecordingRef = useRef(false)
  const processingRef = useRef(false)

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
      const activeCfg = {
        groq_api_key: cfg.groq_api_key || '',
        auto_correct: cfg.auto_correct ?? true,
        auto_start: cfg.auto_start ?? false,
        hotkey: cfg.hotkey || 'F9',
        context_sentences: cfg.context_sentences || 5,
      }
      setConfig(activeCfg)
      setApiKeyInput(activeCfg.groq_api_key)
      setAutoStartInput(activeCfg.auto_start)
      setHotkeyInput(activeCfg.hotkey)
      setContextSentencesInput(activeCfg.context_sentences)

      invoke<boolean>('get_autostart').then(setAutoStartInput).catch(() => {})
      if (!activeCfg.groq_api_key) {
        setShowSettings(true)
        setStatus('請先設定 Groq API Key')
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
  }, [startRec, stopRec, refreshHistory])

  const handleButton = async () => {
    if (isRecordingRef.current) await stopRec()
    else await startRec()
  }

  const saveSettings = async () => {
    try {
      const newConfig: AppConfig = {
        groq_api_key: apiKeyInput.trim(),
        auto_correct: config.auto_correct,
        auto_start: autoStartInput,
        hotkey: hotkeyInput,
        context_sentences: Number(contextSentencesInput) || 5,
      }
      await invoke('set_config', { config: newConfig })
      setConfig(newConfig)
      setShowSettings(false)
      setStatus(newConfig.groq_api_key ? `就緒 — 按住 ${newConfig.hotkey} 開始錄音` : '請先設定 Groq API Key')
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
    padding: '14px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }

  const cardStyle: React.CSSProperties = {
    width: '100%',
    maxWidth: '372px',
    background: '#ffffff',
    borderRadius: '20px',
    border: '1px solid rgba(226, 232, 240, 0.9)',
    boxShadow: '0 12px 32px rgba(30, 41, 59, 0.08), 0 2px 6px rgba(30, 41, 59, 0.04)',
    padding: '16px 20px 18px 20px',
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
    return (
      <div style={shellStyle}>
        <div style={cardStyle}>
          {authorBanner}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', borderBottom: '1px solid #f1f5f9', paddingBottom: '10px' }}>
            <h2 style={{ color: '#1e1b4b', margin: 0, fontSize: '17px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Settings size={18} color="#4f46e5" />
              <span>偏好設定</span>
            </h2>
            <span style={{ fontSize: '11px', fontWeight: 700, background: '#ede9fe', color: '#5b21b6', padding: '2px 8px', borderRadius: '999px' }}>
              v1.0.4
            </span>
          </div>

          <div style={{ marginBottom: '12px' }}>
            <label style={{ display: 'block', marginBottom: '5px', fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
              Groq API Key
            </label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 11px',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                fontSize: '13.5px',
                color: '#0f172a',
                background: '#ffffff',
              }}
              placeholder="gsk_..."
            />
            <p style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px' }}>
              免費申請：<span style={{ color: '#4f46e5', fontWeight: 600 }}>https://console.groq.com</span>
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
                自訂快捷鍵
              </label>
              <select
                value={hotkeyInput}
                onChange={(e) => setHotkeyInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  fontSize: '13px',
                  color: '#0f172a',
                  background: '#ffffff',
                }}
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
              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
                上下文記憶句數
              </label>
              <select
                value={contextSentencesInput}
                onChange={(e) => setContextSentencesInput(Number(e.target.value))}
                style={{
                  width: '100%',
                  padding: '8px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  fontSize: '13px',
                  color: '#0f172a',
                  background: '#ffffff',
                }}
              >
                <option value={1}>1 句（極速）</option>
                <option value={3}>3 句</option>
                <option value={5}>5 句（推薦）</option>
                <option value={8}>8 句</option>
                <option value={10}>10 句（深層）</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <input
              type="checkbox"
              id="autostart-chk"
              checked={autoStartInput}
              onChange={(e) => setAutoStartInput(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: '#4f46e5', cursor: 'pointer' }}
            />
            <label htmlFor="autostart-chk" style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a', cursor: 'pointer' }}>
              Windows 開機自動啟動
            </label>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => setShowSettings(false)}
              style={{
                flex: 1,
                padding: '10px',
                background: '#e2e8f0',
                color: '#1e293b',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '13.5px',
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
                padding: '10px',
                background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                fontSize: '14px',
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
          <div style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 12px', background: '#f8fafc' }}>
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
            v1.0.4 正式版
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
        <p style={{ color: '#475569', fontSize: '12.5px', fontWeight: 500, marginBottom: '18px' }}>
          全域 AI 繁體中文語音輸入工具
        </p>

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

        <div
          style={{
            ...statusBoxStyle,
            marginTop: '18px',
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
              setApiKeyInput(config.groq_api_key)
              setAutoStartInput(config.auto_start)
              setHotkeyInput(config.hotkey || 'F9')
              setContextSentencesInput(config.context_sentences || 5)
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
            <span>偏好設定（API Key・快捷鍵・開機啟動）</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export default App
