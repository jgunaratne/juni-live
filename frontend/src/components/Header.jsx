import VoicePicker from './VoicePicker'
import styles from './Header.module.css'

export default function Header({ onReset, onToggleTheme, theme }) {
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>
        Juni <span className={styles.accent}>Live</span>
      </h1>
      <div className={styles.actions}>
        <VoicePicker />
        <button className={styles.themeBtn} onClick={onToggleTheme}>
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
        <button className={styles.resetBtn} onClick={onReset}>
          New conversation
        </button>
      </div>
    </header>
  )
}
