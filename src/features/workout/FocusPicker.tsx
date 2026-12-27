import { BUILD_FOCUSES, type BuildFocusId } from '../../lib/workoutBuilder'
import Icon, { type IconName } from '../../components/Icon'

interface FocusPickerProps {
  onPick:   (focus: BuildFocusId) => void
  disabled?: boolean
}

/** Focus buttons shared by the day and week builders. Selecting one builds immediately. */
export default function FocusPicker({ onPick, disabled = false }: FocusPickerProps) {
  return (
    <div role="group" aria-label="Workout focus" className="builder-focus-grid">
      {BUILD_FOCUSES.map(focus => (
        <button
          key={focus.id}
          type="button"
          onClick={() => onPick(focus.id)}
          disabled={disabled}
          className="builder-focus-btn"
        >
          <Icon name={focus.icon as IconName} size={17} /> {focus.label}
        </button>
      ))}
    </div>
  )
}
