import { useState, useRef, useCallback, useEffect } from 'react'
import Header from './components/Header'
import Chat from './components/Chat'
import OrbButton from './components/OrbButton'
import Webcam from './components/Webcam'
import { useAudioQueue } from './hooks/useAudioQueue'
import { useVAD } from './hooks/useVAD'
import styles from './App.module.css'

const THEME_KEY = 'juni-live-theme'

function getInitialTheme() {
  const savedTheme = window.localStorage.getItem(THEME_KEY)
  if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export default function App() {
  const [messages, setMessages] = useState([])
  const [orbState, setOrbState] = useState('idle') // idle | listening | speech | processing | speaking
  const [statusText, setStatusText] = useState('Tap to start listening')
  const [theme, setTheme] = useState(getInitialTheme)

  const isBusyRef = useRef(false)   // true while an utterance is being processed
  const micOnRef = useRef(false)    // true while mic toggle is active
  const webcamRef = useRef(null)
  const vadRef = useRef(null)       // populated after useVAD initialises

  useEffect(() => {
    document.body.dataset.theme = theme
    window.localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  const { enqueue, stopAll } = useAudioQueue({
    onStart: () => {
      vadRef.current?.pause()       // stop mic pickup while Juni speaks
      setOrbState('speaking')
      setStatusText('Speaking…')
    },
    onEmpty: () => {
      isBusyRef.current = false
      if (micOnRef.current) {
        vadRef.current?.resume()    // resume listening after playback ends
        setOrbState('listening')
        setStatusText('Listening…')
      } else {
        setOrbState('idle')
        setStatusText('Tap to start listening')
      }
    },
  })

  const handleUtterance = useCallback(async (blob) => {
    if (isBusyRef.current) return  // drop utterance if still processing previous
    isBusyRef.current = true

    setOrbState('processing')
    setStatusText('Transcribing…')

    const formData = new FormData()
    formData.append('audio', blob, 'recording.webm')
    const frame = webcamRef.current?.captureFrame()
    if (frame) formData.append('image', frame)

    try {
      const resp = await fetch('/api/voice', { method: 'POST', body: formData })
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let currentStreamId = null

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop()

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const payload = line.slice(6).trim()
          if (!payload || payload === '[DONE]') continue
          try {
            const event = JSON.parse(payload)

            if (event.type === 'transcript') {
              currentStreamId = null
              setMessages(prev => [...prev, { role: 'user', text: event.text, id: crypto.randomUUID() }])
              setStatusText('Thinking…')

            } else if (event.type === 'token') {
              if (!currentStreamId) {
                currentStreamId = crypto.randomUUID()
                const id = currentStreamId
                setMessages(prev => [...prev, { role: 'assistant', text: '', id, streaming: true }])
                setStatusText('Responding…')
              }
              const id = currentStreamId
              setMessages(prev => prev.map(m => m.id === id ? { ...m, text: m.text + event.text } : m))

            } else if (event.type === 'audio') {
              if (currentStreamId) {
                const id = currentStreamId
                setMessages(prev => prev.map(m => m.id === id ? { ...m, streaming: false } : m))
                currentStreamId = null
              }
              setStatusText('Synthesizing…')
              enqueue(event.data)

            } else if (event.type === 'error') {
              setMessages(prev => [...prev, { role: 'error', text: event.text, id: crypto.randomUUID() }])
            }
          } catch { /* skip malformed SSE events */ }
        }
      }
    } catch (err) {
      setMessages(prev => [...prev, { role: 'error', text: `Connection error: ${err.message}`, id: crypto.randomUUID() }])
      isBusyRef.current = false
    }

    setMessages(prev => prev.map(m => ({ ...m, streaming: false })))
    // isBusyRef is cleared in useAudioQueue onEmpty once audio finishes
  }, [enqueue])

  const vad = vadRef.current = useVAD({
    onSpeechStart: () => {
      if (!isBusyRef.current) {
        setOrbState('speech')
        setStatusText('Heard you…')
      }
    },
    onSpeechEnd: () => {
      if (!isBusyRef.current) {
        setOrbState('processing')
        setStatusText('Transcribing…')
      }
    },
    onUtterance: handleUtterance,
  })

  const toggleMic = useCallback(async () => {
    if (micOnRef.current) {
      micOnRef.current = false
      vad.stop()
      stopAll()
      isBusyRef.current = false
      setOrbState('idle')
      setStatusText('Tap to start listening')
    } else {
      const ok = await vad.start()
      if (ok) {
        micOnRef.current = true
        setOrbState('listening')
        setStatusText('Listening…')
      } else {
        setMessages(prev => [...prev, { role: 'error', text: 'Microphone access denied.', id: crypto.randomUUID() }])
      }
    }
  }, [vad, stopAll])

  const handleReset = useCallback(async () => {
    micOnRef.current = false
    vad.stop()
    stopAll()
    isBusyRef.current = false
    await fetch('/api/reset', { method: 'POST' })
    setMessages([])
    setOrbState('idle')
    setStatusText('Tap to start listening')
  }, [vad, stopAll])

  const toggleTheme = useCallback(() => {
    setTheme(currentTheme => currentTheme === 'dark' ? 'light' : 'dark')
  }, [])

  return (
    <div className={styles.app}>
      <Header onReset={handleReset} onToggleTheme={toggleTheme} theme={theme} />
      <Chat messages={messages} />
      <Webcam ref={webcamRef} />
      <OrbButton
        state={orbState}
        statusText={statusText}
        onClick={toggleMic}
      />
    </div>
  )
}
