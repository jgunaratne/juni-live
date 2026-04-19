import { useEffect, useRef } from 'react'
import styles from './Chat.module.css'

function Message({ role, text, streaming }) {
  return (
    <div className={`${styles.msg} ${styles[role]} ${streaming ? styles.streaming : ''}`}>
      {text}
    </div>
  )
}

export default function Chat({ messages }) {
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  return (
    <div className={styles.chat}>
      {messages.map(m => (
        <Message key={m.id} role={m.role} text={m.text} streaming={m.streaming} />
      ))}
      <div ref={bottomRef} />
    </div>
  )
}
