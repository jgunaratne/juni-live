import { useEffect, useRef, useImperativeHandle, forwardRef, useState } from 'react'
import styles from './Webcam.module.css'

const Webcam = forwardRef(function Webcam(_, ref) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let stream
    navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } })
      .then(s => {
        stream = s
        videoRef.current.srcObject = s
        setReady(true)
      })
      .catch(() => setError('Camera unavailable'))

    return () => stream?.getTracks().forEach(t => t.stop())
  }, [])

  useImperativeHandle(ref, () => ({
    captureFrame() {
      if (!ready || !videoRef.current) return null
      const video = videoRef.current
      const canvas = canvasRef.current
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d').drawImage(video, 0, 0)
      return canvas.toDataURL('image/jpeg', 0.8).split(',')[1] // base64 only
    }
  }))

  return (
    <div className={styles.container}>
      {error
        ? <div className={styles.error}>{error}</div>
        : <video ref={videoRef} autoPlay playsInline muted className={styles.video} />
      }
      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </div>
  )
})

export default Webcam
