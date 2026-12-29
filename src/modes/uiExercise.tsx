import { ModeModal } from './uiModal'
import { useState } from 'react'
import BodyDiagram from '../features/library/BodyDiagram'
import { deleteExercise, discardLibraryDraft, publishLibraryDraft, restoreExercise } from '../lib/exerciseLibrary'
import { hideExercise, unhideExercise } from '../lib/hiddenExercises'
import { toErrorMessage } from '../lib/errors'
import { useToast } from '../components/toastContext'
import { useMode } from './ModeContext'
import { type ModeExercise } from './data'
import { muscleName } from './muscles'

// ─── Exercise sheet ──────────────────────────────────────────────────────────

export function ExerciseDetailDialog({ exercise, onClose }: { exercise: ModeExercise | null; onClose: () => void }) {
  const { favourites, toggleFavourite } = useMode()
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  if (!exercise) return null
  const isFavourite = favourites.has(exercise.id)
  const isDraft = exercise.isDraft

  const publish = async () => {
    setPublishing(true)
    setPublishError(null)
    try {
      const published = await publishLibraryDraft(exercise.id)
      setConfirmPublish(false)
      onClose()
      toast({
        title: `Published “${published.name}”`,
        description: 'Everyone using trakio can now see it in the shared library.',
        tone: 'success',
      })
    } catch (e) {
      setPublishError(toErrorMessage(e, 'Could not publish this exercise.'))
    } finally {
      setPublishing(false)
    }
  }

  const discard = async () => {
    setDeleting(true)
    setPublishError(null)
    try {
      await discardLibraryDraft(exercise.id)
      onClose()
      toast({ title: `Discarded “${exercise.name}”`, description: 'The local draft was removed; the shared library was not changed.', tone: 'info' })
    } catch (e) {
      setPublishError(toErrorMessage(e, 'Could not discard this draft.'))
    } finally {
      setDeleting(false)
    }
  }

  // Only exercises you created can be deleted. Every library screen reloads on
  // its own; Undo puts the exercise back.
  const remove = async () => {
    setDeleting(true)
    try {
      await deleteExercise(exercise.id)
      onClose()
      toast({
        title: `Deleted “${exercise.name}”`,
        description: 'Removed from the library. Plans that already use it keep it.',
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            restoreExercise(exercise.id)
              .then(() => toast({ title: `Restored “${exercise.name}”`, tone: 'success' }))
              .catch(e => toast({ title: 'Could not restore that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
          },
        },
      })
    } catch (e) {
      toast({ title: 'Could not delete that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  // Exercises someone else created can be hidden from your library only.
  const hide = async () => {
    setDeleting(true)
    try {
      await hideExercise(exercise.id)
      onClose()
      toast({
        title: `Hid “${exercise.name}”`,
        description: 'Hidden from your library only. Others still see it.',
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            unhideExercise(exercise.id)
              .catch(e => toast({ title: 'Could not show that exercise again', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
          },
        },
      })
    } catch (e) {
      toast({ title: 'Could not hide that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }
  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next) onClose() }}
      eyebrow={exercise.typeLabel}
      title={exercise.name}
      description={exercise.muscleAreas.length ? exercise.muscleAreas.map(muscleName).join(' · ') : 'No impact areas tagged yet'}
      size="lg"
      footer={
        <>
          {isDraft ? (
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => void discard()}
              disabled={deleting || publishing}
              aria-label={`Discard draft ${exercise.name}`}
              data-testid="mode-draft-discard"
            >
              {deleting ? 'Discarding…' : 'Discard draft'}
            </button>
          ) : exercise.isOwner ? (
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => void remove()}
              disabled={deleting}
              aria-label={`Delete ${exercise.name} from the library`}
              data-testid="mode-exercise-delete"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          ) : (
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => void hide()}
              disabled={deleting}
              aria-label={`Hide ${exercise.name} from my library`}
              data-testid="mode-exercise-hide"
            >
              {deleting ? 'Hiding…' : 'Hide from my library'}
            </button>
          )}
          {isDraft && (
            <button
              type="button"
              className="md-btn"
              onClick={() => { setConfirmPublish(true); setPublishError(null) }}
              disabled={deleting || publishing}
              aria-haspopup="dialog"
              aria-expanded={confirmPublish}
              data-testid="mode-draft-publish-open"
            >
              Publish
            </button>
          )}
          <button
            type="button"
            className="md-btn md-btn--ghost"
            aria-pressed={isFavourite}
            onClick={() => toggleFavourite(exercise.id)}
          >
            {isFavourite ? '★ Favourite' : '☆ Add to favourites'}
          </button>
          <button type="button" className="md-btn" onClick={onClose}>Close</button>
        </>
      }
    >
      {isDraft && (
        <div className="md-draft-banner" role="note">
          <b>Local draft</b> — saved only on this device. Publish it to the shared library when you’re online; everyone will be able to see and plan it.
        </div>
      )}
      {confirmPublish && isDraft && (
        <div
          className="md-draft-confirm"
          role="alertdialog"
          aria-labelledby="md-draft-confirm-title"
          aria-describedby="md-draft-confirm-desc"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setConfirmPublish(false)
            }
          }}
        >
          <h3 id="md-draft-confirm-title" className="md-subtitle">Publish “{exercise.name}” to the shared library?</h3>
          <p id="md-draft-confirm-desc" className="md-note">
            This needs an internet connection. Once published, everyone using trakio can see and plan this exercise.
          </p>
          {publishError ? <p className="md-error" role="alert">⚠ {publishError}</p> : null}
          <div className="md-draft-confirm__actions">
            <button
              type="button"
              className="md-btn"
              onClick={() => void publish()}
              disabled={publishing}
              data-testid="mode-draft-publish-confirm"
            >
              {publishing ? 'Publishing…' : 'Yes, publish'}
            </button>
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => setConfirmPublish(false)}
              disabled={publishing}
            >
              Not now
            </button>
          </div>
        </div>
      )}
      <div className="md-detail">
        <div className="md-detail__figure">
          <BodyDiagram areas={exercise.muscleAreas} />
        </div>
        <div>
          <p className="md-detail__dose">
            Default {exercise.defaultSets} × {exercise.defaultReps}
          </p>
          <h3 className="md-subtitle">How to do it</h3>
          <ol className="md-steps">
            {exercise.steps.map((step, index) => (
              <li key={`${index}-${step.slice(0, 20)}`}>{step}</li>
            ))}
          </ol>
        </div>
      </div>
    </ModeModal>
  )
}

