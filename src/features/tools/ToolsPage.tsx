import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import {
  buildWarmupRamp, calculateBmi, calculateDots, calculateRpeLoad,
  calculateWilks, estimateOneRepMax, formatCalculatorNumber, type LiftingSex,
} from '../../lib/calculators'
import { useGymPlaces } from '../../hooks/useGymPlaces'
import { calculatePlatesForPlace, warmupIncrementForPlace } from '../../lib/gymPlaces'
import { useUnits } from '../../hooks/useUnits'
import { displayWeight, lengthUnit, toCm, toKg, weightUnit } from '../../lib/units'
import './tools.css'

function toNumber(value: string): number {
  if (!value.trim()) return Number.NaN
  return Number(value)
}

function Field({
  id, label, value, onChange, unit, min, max, step, inputMode = 'decimal', disabled = false,
}: {
  id: string
  label: string
  value: string
  onChange: (next: string) => void
  unit?: string
  min?: number
  max?: number
  step?: number | string
  inputMode?: 'decimal' | 'numeric'
  disabled?: boolean
}) {
  return (
    <label className="tool-field" htmlFor={id}>
      <span className="tool-field-label">{label}</span>
      <span className="tool-field-control">
        <input
          id={id}
          type="number"
          value={value}
          onChange={event => onChange(event.target.value)}
          inputMode={inputMode}
          min={min}
          max={max}
          step={step}
          autoComplete="off"
          disabled={disabled}
        />
        {unit && <span className="tool-field-unit">{unit}</span>}
      </span>
    </label>
  )
}

function ResultLine({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="tool-result">
      <span className="tool-result-label">{label}</span>
      <strong className="tool-result-value">{value}</strong>
      {hint && <span className="tool-result-hint">{hint}</span>}
    </div>
  )
}

function ErrorLine({ message }: { message: string }) {
  return (
    <p className="tool-error" role="alert">
      <Icon name="alert" size={15} /> {message}
    </p>
  )
}

export default function ToolsPage() {
  const id = useId()
  const units = useUnits()
  const unitsLabel = weightUnit(units)
  const lengthLabel = lengthUnit(units)
  const formatWeight = (kg: number) =>
    `${formatCalculatorNumber(displayWeight(kg, units), 2)} ${unitsLabel}`

  // 1RM
  const [ormWeight, setOrmWeight] = useState('100')
  const [ormReps, setOrmReps] = useState('5')
  const ormEstimate = estimateOneRepMax(toKg(toNumber(ormWeight), units), toNumber(ormReps))
  const ormResult = ormEstimate.ok
    ? { ok: true as const, value: formatWeight(ormEstimate.value) }
    : ormEstimate

  // Places selection powers plate + warm-up calculations.
  const { places, selectedId: placeId, selectedPlace, setSelectedId: setPlaceId } = useGymPlaces()

  // Plates
  const [plateTarget, setPlateTarget] = useState(units === 'imperial' ? '225' : '100')
  const [plateBar, setPlateBar] = useState(units === 'imperial' ? '45' : '20')
  const placeBarKg = selectedPlace?.barKg ?? null
  const effectivePlateBar = placeBarKg !== null
    ? String(Math.round(displayWeight(placeBarKg, units) * 100) / 100)
    : plateBar
  const plateResult = calculatePlatesForPlace(
    toKg(toNumber(plateTarget), units),
    selectedPlace,
    toKg(toNumber(effectivePlateBar), units),
  )

  // Warm-up
  const [warmWorking, setWarmWorking] = useState(units === 'imperial' ? '225' : '100')
  const warmBarKg = placeBarKg ?? toKg(units === 'imperial' ? 45 : 20, units)
  const warmResult = buildWarmupRamp(toKg(toNumber(warmWorking), units), {
    barKg: warmBarKg,
    incrementKg: warmupIncrementForPlace(selectedPlace),
  })

  // RPE
  const [rpeWeight, setRpeWeight] = useState('100')
  const [rpeReps, setRpeReps] = useState('5')
  const [rpeValue, setRpeValue] = useState('8')
  const [rpeTargetReps, setRpeTargetReps] = useState('8')
  const [rpeTarget, setRpeTarget] = useState('8')
  const rpeResult = calculateRpeLoad({
    weightKg: toKg(toNumber(rpeWeight), units),
    reps: toNumber(rpeReps),
    rpe: toNumber(rpeValue),
    targetReps: toNumber(rpeTargetReps),
    targetRpe: toNumber(rpeTarget),
  })

  // BMI
  const [bmiWeight, setBmiWeight] = useState(units === 'imperial' ? '160' : '70')
  const [bmiHeight, setBmiHeight] = useState(units === 'imperial' ? '69' : '175')
  const bmiResult = calculateBmi(toKg(toNumber(bmiWeight), units), toCm(toNumber(bmiHeight), units))

  // Strength score
  const [scoreTotal, setScoreTotal] = useState(units === 'imperial' ? '1100' : '500')
  const [scoreBody, setScoreBody] = useState(units === 'imperial' ? '176' : '80')
  const [scoreSex, setScoreSex] = useState<LiftingSex>('male')
  const scoreInput = {
    totalKg: toKg(toNumber(scoreTotal), units),
    bodyWeightKg: toKg(toNumber(scoreBody), units),
    sex: scoreSex,
  }
  const dotsResult = calculateDots(scoreInput)
  const wilksResult = calculateWilks(scoreInput)

  return (
    <div className="tools-page">
      <section className="tools-hero" aria-labelledby={`${id}-title`}>
        <p className="tools-kicker">Training maths, on device</p>
        <h2 id={`${id}-title`} className="tools-title">Calculators</h2>
        <p className="tools-lede">
          Quick estimates for planning sets and checking loads. Everything runs offline in your browser and nothing
          is saved or sent anywhere.
        </p>
      </section>

      <div className="tools-grid">
        <section className="tool-card" aria-labelledby={`${id}-orm`}>
          <h3 id={`${id}-orm`} className="tool-card-title"><Icon name="target" size={17} /> Estimated 1RM</h3>
          <p className="tool-card-desc">Epley estimate for 1–12 reps: weight × (1 + reps ÷ 30).</p>
          <div className="tool-fields">
            <Field id={`${id}-orm-weight`} label="Weight" value={ormWeight} onChange={setOrmWeight} unit={unitsLabel} min={0} />
            <Field id={`${id}-orm-reps`} label="Reps" value={ormReps} onChange={setOrmReps} min={1} max={12} step={1} inputMode="numeric" />
          </div>
          {ormResult.ok
            ? <ResultLine label="Estimated 1RM" value={ormResult.value} hint="Estimate only — not a tested max." />
            : <ErrorLine message={ormResult.error} />}
        </section>

        <section className="tool-card" aria-labelledby={`${id}-plates`}>
          <h3 id={`${id}-plates`} className="tool-card-title"><Icon name="workout" size={17} /> Barbell plates</h3>
          <p className="tool-card-desc">Greedy loading with your place’s plates and bar, or standard kg plates (25, 20, 15, 10, 5, 2.5, 1.25).</p>
          <div className="tool-fields">
            <label className="tool-field" htmlFor={`${id}-plate-place`}>
              <span className="tool-field-label">Gym place</span>
              <span className="tool-field-control">
                <select
                  id={`${id}-plate-place`}
                  value={placeId}
                  onChange={event => setPlaceId(event.target.value)}
                >
                  <option value="">Default kit</option>
                  {places.map(place => <option key={place.id} value={place.id}>{place.name}</option>)}
                </select>
              </span>
            </label>
            <Field id={`${id}-plate-target`} label="Target weight" value={plateTarget} onChange={setPlateTarget} unit={unitsLabel} min={0} />
            <Field
              id={`${id}-plate-bar`}
              label={placeBarKg !== null ? 'Bar weight (from place)' : 'Bar weight'}
              value={effectivePlateBar}
              onChange={setPlateBar}
              unit={unitsLabel}
              min={0}
              disabled={placeBarKg !== null}
            />
          </div>
          {selectedPlace && (
            <p className="tool-card-desc">
              Using {selectedPlace.name}
              {selectedPlace.plates.length > 0 ? ` · plates: ${selectedPlace.plates.join(', ')} kg per side` : ' · default plates'}
              {selectedPlace.barKg !== null ? ` · bar: ${selectedPlace.barKg} kg` : ''}
              {' '}· <Link to="/places">Manage places</Link>
            </p>
          )}
          {plateResult.ok ? (
            <>
              <ResultLine
                label="Plates per side"
                value={plateResult.value.perSide.length === 0
                  ? 'No plates'
                  : plateResult.value.perSide.map(p => `${p.count} × ${formatWeight(p.plateKg)}`).join(', ')}
              />
              <ResultLine
                label="Loaded total"
                value={formatWeight(plateResult.value.loadedKg)}
                hint={plateResult.value.remainderKg > 0.001
                  ? `${formatWeight(plateResult.value.remainderKg)} short of target`
                  : 'Matches the target'}
              />
            </>
          ) : <ErrorLine message={plateResult.error} />}
        </section>

        <section className="tool-card" aria-labelledby={`${id}-warmup`}>
          <h3 id={`${id}-warmup`} className="tool-card-title"><Icon name="repeat" size={17} /> Warm-up ramp</h3>
          <p className="tool-card-desc">40% × 10, 60% × 8, 80% × 5, rounded to 2.5 kg steps.</p>
          <div className="tool-fields">
            <Field id={`${id}-warm-working`} label="Working weight" value={warmWorking} onChange={setWarmWorking} unit={unitsLabel} min={0} />
          </div>
          {warmResult.ok ? (
            <ul className="tool-ramp">
              {warmResult.value.map(step => (
                <li key={`${step.percent}-${step.reps}`}>
                  <span>{step.percent}%</span>
                  <strong>{formatWeight(step.weightKg)}</strong>
                  <span>{step.reps} reps</span>
                </li>
              ))}
            </ul>
          ) : <ErrorLine message={warmResult.error} />}
        </section>

        <section className="tool-card" aria-labelledby={`${id}-rpe`}>
          <h3 id={`${id}-rpe`} className="tool-card-title"><Icon name="target" size={17} /> RPE load</h3>
          <p className="tool-card-desc">Uses reps in reserve (10 − RPE) inside the Epley estimate.</p>
          <div className="tool-fields">
            <Field id={`${id}-rpe-weight`} label="Weight lifted" value={rpeWeight} onChange={setRpeWeight} unit={unitsLabel} min={0} />
            <Field id={`${id}-rpe-reps`} label="Reps" value={rpeReps} onChange={setRpeReps} min={1} max={12} step={1} inputMode="numeric" />
            <Field id={`${id}-rpe-value`} label="RPE" value={rpeValue} onChange={setRpeValue} min={5} max={10} step={0.5} />
            <Field id={`${id}-rpe-target-reps`} label="Target reps" value={rpeTargetReps} onChange={setRpeTargetReps} min={1} max={12} step={1} inputMode="numeric" />
            <Field id={`${id}-rpe-target`} label="Target RPE" value={rpeTarget} onChange={setRpeTarget} min={5} max={10} step={0.5} />
          </div>
          {rpeResult.ok ? (
            <>
              <ResultLine label="Estimated 1RM" value={formatWeight(rpeResult.value.oneRepMaxKg)} />
              <ResultLine label="Target load" value={formatWeight(rpeResult.value.targetLoadKg)} />
            </>
          ) : <ErrorLine message={rpeResult.error} />}
        </section>

        <section className="tool-card" aria-labelledby={`${id}-bmi`}>
          <h3 id={`${id}-bmi`} className="tool-card-title"><Icon name="user" size={17} /> BMI</h3>
          <p className="tool-card-desc">A general screening number only — it does not account for muscle or body composition.</p>
          <div className="tool-fields">
            <Field id={`${id}-bmi-weight`} label="Weight" value={bmiWeight} onChange={setBmiWeight} unit={unitsLabel} min={0} />
            <Field id={`${id}-bmi-height`} label="Height" value={bmiHeight} onChange={setBmiHeight} unit={lengthLabel} min={0} />
          </div>
          {bmiResult.ok
            ? <ResultLine label="BMI" value={`${formatCalculatorNumber(bmiResult.value.bmi, 1)} · ${bmiResult.value.category}`} hint="Informational only, not medical advice." />
            : <ErrorLine message={bmiResult.error} />}
        </section>

        <section className="tool-card" aria-labelledby={`${id}-score`}>
          <h3 id={`${id}-score`} className="tool-card-title"><Icon name="flag" size={17} /> DOTS &amp; Wilks</h3>
          <p className="tool-card-desc">Relative strength scores for a powerlifting total. Informational only.</p>
          <div className="tool-fields">
            <Field id={`${id}-score-total`} label="Total" value={scoreTotal} onChange={setScoreTotal} unit={unitsLabel} min={0} />
            <Field id={`${id}-score-body`} label="Bodyweight" value={scoreBody} onChange={setScoreBody} unit={unitsLabel} min={0} />
            <label className="tool-field" htmlFor={`${id}-score-sex`}>
              <span className="tool-field-label">Sex</span>
              <span className="tool-field-control">
                <select
                  id={`${id}-score-sex`}
                  value={scoreSex}
                  onChange={event => setScoreSex(event.target.value as LiftingSex)}
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </span>
            </label>
          </div>
          {dotsResult.ok ? <ResultLine label="DOTS" value={formatCalculatorNumber(dotsResult.value.score)} /> : <ErrorLine message={dotsResult.error} />}
          {wilksResult.ok && <ResultLine label="Wilks (classic)" value={formatCalculatorNumber(wilksResult.value.score)} />}
        </section>
      </div>
    </div>
  )
}
