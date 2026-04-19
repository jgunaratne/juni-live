import styles from './OrbButton.module.css'

const MicIcon = () => (
  <svg viewBox="0 0 24 24" className={styles.icon} xmlns="http://www.w3.org/2000/svg">
    <path d="M12 1a4 4 0 0 1 4 4v7a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm-6 10a6 6 0 0 0 12 0h2a8 8 0 0 1-7 7.93V22h-2v-3.07A8 8 0 0 1 4 11h2z" />
  </svg>
)

const MicOffIcon = () => (
  <svg viewBox="0 0 24 24" className={styles.icon} xmlns="http://www.w3.org/2000/svg">
    <path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3 3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z" />
  </svg>
)

const isOff = state => state === 'idle'

export default function OrbButton({ state, statusText, onClick }) {
  return (
    <div className={styles.area}>
      <button
        className={`${styles.orb} ${styles[state]}`}
        onClick={onClick}
        disabled={state === 'processing'}
        aria-label={isOff(state) ? 'Start listening' : 'Stop listening'}
      >
        {isOff(state) ? <MicOffIcon /> : <MicIcon />}
      </button>
      <p className={`${styles.status} ${state !== 'idle' ? styles.active : ''}`}>
        {statusText}
      </p>
    </div>
  )
}
