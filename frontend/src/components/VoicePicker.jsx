import { useState, useEffect, useCallback } from 'react'
import styles from './VoicePicker.module.css'

export default function VoicePicker() {
  const [voices, setVoices] = useState([])
  const [active, setActive] = useState(null)

  useEffect(() => {
    fetch('/api/voices')
      .then(r => r.json())
      .then(({ voices, active }) => { setVoices(voices); setActive(active) })
      .catch(() => {})
  }, [])

  const select = useCallback(async (name) => {
    setActive(name)
    await fetch('/api/set-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice: name }),
    })
  }, [])

  if (voices.length === 0) return null

  return (
    <div className={styles.picker}>
      {voices.map(name => (
        <button
          key={name}
          className={`${styles.pill} ${name === active ? styles.active : ''}`}
          onClick={() => select(name)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
