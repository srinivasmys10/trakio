import Icon from '../../components/Icon'

interface ExerciseCountPickerProps {
  idPrefix:  string
  value:     number
  onChange:  (count: number) => void
  disabled?: boolean
  label?:    string
}

export const MIN_BUILD_EXERCISES = 1
export const MAX_BUILD_EXERCISES = 20

/** Asks the user how many exercises the builder should add. */
export default function ExerciseCountPicker({
  idPrefix, value, onChange, disabled = false, label = 'How many exercises?',
}: ExerciseCountPickerProps) {
  const clamp = (n: number) => Math.min(MAX_BUILD_EXERCISES, Math.max(MIN_BUILD_EXERCISES, n))
  const inputId = `${idPrefix}-count`

  return (
    <div className="builder-count-row">
      <label htmlFor={inputId} className="builder-label builder-count-label">{label}</label>
      <div className="builder-count-control">
        <button
          type="button"
          onClick={() => onChange(clamp(value - 1))}
          disabled={disabled || value <= MIN_BUILD_EXERCISES}
          aria-label="Decrease number of exercises"
          className="builder-stepper-btn"
        ><Icon name="minus" size={16} /></button>
        <input
          id={inputId}
          type="number"
          min={MIN_BUILD_EXERCISES}
          max={MAX_BUILD_EXERCISES}
          value={value}
          disabled={disabled}
          onChange={e => {
            const next = Number(e.target.value)
            if (Number.isFinite(next)) onChange(clamp(Math.trunc(next)))
          }}
          className="builder-count-input"
        />
        <button
          type="button"
          onClick={() => onChange(clamp(value + 1))}
          disabled={disabled || value >= MAX_BUILD_EXERCISES}
          aria-label="Increase number of exercises"
          className="builder-stepper-btn"
        ><Icon name="plus" size={16} /></button>
      </div>
    </div>
  )
}
