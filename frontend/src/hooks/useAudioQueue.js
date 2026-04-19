import { useRef, useCallback } from 'react'

export function useAudioQueue({ onStart, onEmpty }) {
  const queueRef = useRef([])
  const playingRef = useRef(false)
  const ctxRef = useRef(null)
  const sourceRef = useRef(null)

  function getCtx() {
    if (!ctxRef.current || ctxRef.current.state === 'closed') {
      ctxRef.current = new AudioContext()
    }
    if (ctxRef.current.state === 'suspended') ctxRef.current.resume()
    return ctxRef.current
  }

  async function playNext() {
    if (queueRef.current.length === 0) {
      playingRef.current = false
      sourceRef.current = null
      onEmpty()
      return
    }

    // Only fire onStart when transitioning from idle → playing, not between sentences
    const wasIdle = !playingRef.current
    playingRef.current = true
    if (wasIdle) onStart()

    const buf = queueRef.current.shift()
    const ctx = getCtx()

    let audioBuf
    try {
      audioBuf = await ctx.decodeAudioData(buf)
    } catch (e) {
      console.error('decodeAudioData failed, skipping chunk:', e)
      // Don't silently drop — keep playing remaining chunks
      playNext()
      return
    }

    const source = ctx.createBufferSource()
    source.buffer = audioBuf
    source.connect(ctx.destination)
    sourceRef.current = source

    source.onended = () => {
      sourceRef.current = null
      playNext()
    }

    source.start()
  }

  const enqueue = useCallback((b64wav) => {
    const bytes = Uint8Array.from(atob(b64wav), c => c.charCodeAt(0))
    queueRef.current.push(bytes.buffer.slice(0))
    if (!playingRef.current) playNext()
  }, [])

  const stopAll = useCallback(() => {
    queueRef.current = []
    if (sourceRef.current) {
      sourceRef.current.onended = null
      try { sourceRef.current.stop() } catch {}
      sourceRef.current = null
    }
    playingRef.current = false
  }, [])

  return { enqueue, stopAll }
}
