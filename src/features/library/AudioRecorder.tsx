import { useEffect, useId, useRef, useState } from 'react'
import { MAX_AUDIO_BYTES } from '../../lib/exerciseLibrary'
import { isBucketAudioUrl } from '../../lib/mappers'
import { supabaseUrl } from '../../lib/supabase'

type RecordState = 'idle' | 'requesting' | 'recording' | 'stopped' | 'error'

const MAX_RECORD_SECONDS = 90

interface AudioRecorderProps {
  existingUrl?: string | null
  onRecorded:  (blob: Blob) => void
  onClear:     () => void
}

export default function AudioRecorder({ existingUrl, onRecorded, onClear }: AudioRecorderProps) {
  const [state,    setState]    = useState<RecordState>('idle')
  const [elapsed,  setElapsed]  = useState(0)        // seconds
  const [errMsg,   setErrMsg]   = useState('')
  const [blobUrl,  setBlobUrl]  = useState<string | null>(null)

  const labelId     = useId()
  const mediaRef    = useRef<MediaRecorder | null>(null)
  const chunksRef   = useRef<Blob[]>([])
  const timerRef    = useRef<ReturnType<typeof setInterval> | null>(null)
  const canvasRef   = useRef<HTMLCanvasElement>(null)
  const animRef     = useRef<number>(0)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const streamRef   = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const blobUrlRef  = useRef<string | null>(null)
  const elapsedRef  = useRef(0)

  const safeExistingUrl = isBucketAudioUrl(existingUrl, supabaseUrl) ? existingUrl : null

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
      cancelAnimationFrame(animRef.current)
      streamRef.current?.getTracks().forEach(t => t.stop())
      audioCtxRef.current?.close().catch(() => {})
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
    }
  }, [])

  function stopTimer() {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
  }

  function closeAudioContext() {
    audioCtxRef.current?.close().catch(() => {})
    audioCtxRef.current = null
    analyserRef.current = null
  }

  function drawWaveform() {
    const analyser = analyserRef.current
    const canvas   = canvasRef.current
    if (!analyser || !canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const buf = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteTimeDomainData(buf)

    const W = canvas.width, H = canvas.height
    ctx.clearRect(0, 0, W, H)
    ctx.beginPath()
    // Theme-aware waveform stroke, re-read each frame so theme changes apply.
    ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue('--green').trim() || '#b9f94f'
    ctx.lineWidth   = 1.5

    const step = W / buf.length
    buf.forEach((v, i) => {
      const y = (v / 128) * (H / 2)
      if (i === 0) ctx.moveTo(0, y)
      else ctx.lineTo(i * step, y)
    })
    ctx.stroke()
    animRef.current = requestAnimationFrame(drawWaveform)
  }

  async function startRecording() {
    setState('requesting')
    setErrMsg('')
    chunksRef.current = []
    elapsedRef.current = 0

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      // Set up Web Audio analyser for waveform
      const audioCtx = new AudioContext()
      audioCtxRef.current = audioCtx
      const source   = audioCtx.createMediaStreamSource(stream)
      const analyser = audioCtx.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      analyserRef.current = analyser

      // Prefer webm/opus; fall back to whatever browser supports
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', '']
        .find(m => !m || MediaRecorder.isTypeSupported(m)) ?? ''

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {})
      mediaRef.current = recorder

      recorder.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data) }

      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        cancelAnimationFrame(animRef.current)
        stopTimer()
        closeAudioContext()

        const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' })
        if (blob.size === 0) {
          setState('error')
          setErrMsg('Recording was empty. Please try again.')
          return
        }
        if (blob.size > MAX_AUDIO_BYTES) {
          setState('error')
          setErrMsg('Recording is too large (max 5 MB). Try a shorter clip.')
          return
        }
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
        const url = URL.createObjectURL(blob)
        blobUrlRef.current = url
        setBlobUrl(url)
        setState('stopped')
        onRecorded(blob)
      }

      recorder.start(250) // collect in 250ms chunks
      setState('recording')
      setElapsed(0)
      elapsedRef.current = 0
      timerRef.current = setInterval(() => {
        elapsedRef.current += 1
        setElapsed(elapsedRef.current)
        if (elapsedRef.current >= MAX_RECORD_SECONDS) stopRecording()
      }, 1000)
      drawWaveform()

    } catch (err: unknown) {
      closeAudioContext()
      setErrMsg(friendlyMicError(err))
      setState('error')
    }
  }

  function stopRecording() {
    if (mediaRef.current && mediaRef.current.state !== 'inactive') {
      mediaRef.current.stop()
    }
  }

  function clearRecording() {
    cancelAnimationFrame(animRef.current)
    stopTimer()
    streamRef.current?.getTracks().forEach(t => t.stop())
    closeAudioContext()
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current)
      blobUrlRef.current = null
    }
    setBlobUrl(null)
    setState('idle')
    setElapsed(0)
    onClear()
  }

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

  const btnBase: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 6,
    minHeight: 44, padding: '9px 14px', borderRadius: 10, fontSize: 12, fontWeight: 700,
    cursor: 'pointer', border: 'none', fontFamily: 'inherit', transition: 'background 0.15s',
  }

  return (
    <div role="group" aria-labelledby={labelId}>
      <div id={labelId} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>
        Audio Demo / Cue
      </div>

      {/* Existing audio playback */}
      {safeExistingUrl && state === 'idle' && (
        <div style={{ marginBottom: 8 }}>
          <audio src={safeExistingUrl} controls style={{ width: '100%', height: 36 }} />
          <button type="button" onClick={clearRecording} style={{ ...btnBase, marginTop: 6, background: 'color-mix(in srgb, var(--red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', color: 'var(--red)' }}>
            <span aria-hidden="true" className="emoji">🗑</span> Remove recording
          </button>
        </div>
      )}

      {/* New blob playback */}
      {blobUrl && (
        <div style={{ marginBottom: 8 }}>
          <audio src={blobUrl} controls style={{ width: '100%', height: 36 }} />
          <button type="button" onClick={clearRecording} style={{ ...btnBase, marginTop: 6, background: 'color-mix(in srgb, var(--red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', color: 'var(--red)' }}>
            <span aria-hidden="true" className="emoji">🗑</span> Re-record
          </button>
        </div>
      )}

      {/* Recording controls */}
      {state === 'idle' && !safeExistingUrl && (
        <button type="button" onClick={() => void startRecording()} style={{ ...btnBase, background: 'color-mix(in srgb, var(--red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', color: 'var(--red)' }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', flexShrink: 0 }} />
          Record audio cue
        </button>
      )}

      {state === 'requesting' && (
        <div role="status" style={{ fontSize: 12, color: 'var(--text-muted)' }}>Requesting microphone…</div>
      )}

      {state === 'recording' && (
        <div style={{ background: 'color-mix(in srgb, var(--red) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 25%, transparent)', borderRadius: 22, padding: '10px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', animation: 'pulse-dot 1s ease infinite', flexShrink: 0 }} />
            <span role="status" aria-live="polite" style={{ fontSize: 12, fontWeight: 700, color: 'var(--red)' }}>
              Recording {fmt(elapsed)}
            </span>
            <button type="button" onClick={stopRecording} style={{ ...btnBase, marginLeft: 'auto', background: 'var(--red)', color: '#fff', minHeight: 44, padding: '7px 14px' }}>
              <span aria-hidden="true" className="emoji">■</span> Stop
            </button>
          </div>
          <canvas ref={canvasRef} aria-hidden="true" width={260} height={36} style={{ width: '100%', height: 36, display: 'block', borderRadius: 18, background: 'color-mix(in srgb, var(--green) 8%, transparent)' }} />
        </div>
      )}

      {state === 'error' && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--red)' }}>
          <div style={{ marginBottom: 8 }}><span aria-hidden="true" className="emoji">⚠</span> {errMsg}</div>
          <button
            type="button"
            onClick={() => { setState('idle'); setErrMsg('') }}
            style={{ ...btnBase, background: 'var(--bg-input)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
          >
            Try again
          </button>
        </div>
      )}
    </div>
  )
}

function friendlyMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
      return 'Microphone permission was denied. Allow microphone access and try again.'
    }
    if (err.name === 'NotFoundError') return 'No microphone was found on this device.'
    if (err.name === 'NotReadableError') return 'The microphone is in use by another app.'
  }
  return 'Could not access the microphone. Please try again.'
}
