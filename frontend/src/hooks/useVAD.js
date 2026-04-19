import { useRef, useCallback } from 'react'

const SPEECH_THRESHOLD = 10  // RMS 0–100, raise if background noise triggers it
const SILENCE_MS = 2200      // ms of silence before treating utterance as done

export function useVAD({ onUtterance, onSpeechStart, onSpeechEnd }) {
  const streamRef = useRef(null)
  const recorderRef = useRef(null)
  const audioCtxRef = useRef(null)
  const rafRef = useRef(null)
  const chunksRef = useRef([])
  const activeRef = useRef(false)
  const pausedRef = useRef(false)

  function cycle(stream) {
    if (!activeRef.current || pausedRef.current) return

    chunksRef.current = []
    const recorder = new MediaRecorder(stream)
    recorderRef.current = recorder
    recorder.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data) }
    recorder.start(100)

    const audioCtx = new AudioContext()
    audioCtxRef.current = audioCtx
    const source = audioCtx.createMediaStreamSource(stream)
    const analyser = audioCtx.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    const data = new Uint8Array(analyser.frequencyBinCount)

    let speechStarted = false
    let silenceStart = null

    function tick() {
      if (!activeRef.current) return

      // While paused keep the rAF loop dead — cycle() will restart when resumed
      if (pausedRef.current) return

      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128
        sum += v * v
      }
      const rms = Math.sqrt(sum / data.length) * 100

      if (rms > SPEECH_THRESHOLD) {
        if (!speechStarted) { speechStarted = true; onSpeechStart?.() }
        silenceStart = null
      } else if (speechStarted) {
        if (!silenceStart) silenceStart = Date.now()
        else if (Date.now() - silenceStart > SILENCE_MS) {
          cancelAnimationFrame(rafRef.current)
          audioCtx.close()
          recorder.onstop = () => {
            const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
            onSpeechEnd?.()
            if (blob.size > 2000) onUtterance(blob)
            cycle(stream)
          }
          recorder.stop()
          return
        }
      }

      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
  }

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      activeRef.current = true
      pausedRef.current = false
      cycle(stream)
      return true
    } catch {
      return false
    }
  }, [])

  const stop = useCallback(() => {
    activeRef.current = false
    pausedRef.current = false
    cancelAnimationFrame(rafRef.current)
    recorderRef.current?.stop()
    audioCtxRef.current?.close()
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }, [])

  // Call before playing audio — stops the recorder and discards any captured chunks
  // so playback audio picked up by the mic is never processed as user speech
  const pause = useCallback(() => {
    if (!activeRef.current) return
    pausedRef.current = true
    cancelAnimationFrame(rafRef.current)
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    audioCtxRef.current?.close()
    chunksRef.current = []
  }, [])

  // Call when audio playback ends — starts a fresh listening cycle
  const resume = useCallback(() => {
    if (!activeRef.current) return
    pausedRef.current = false
    if (streamRef.current) cycle(streamRef.current)
  }, [])

  return { start, stop, pause, resume }
}
