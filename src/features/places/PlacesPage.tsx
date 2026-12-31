import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useGymPlaces } from '../../hooks/useGymPlaces'
import { formatGymNumberList, newGymPlaceId, parseBarWeight, parseGymNumberList, placeEquipmentLabel } from '../../lib/gymPlaceModel'
import { MAX_GYM_PLACES } from '../../lib/gymPlaceConstants'
import { deleteGymPlace, saveGymPlace } from '../../lib/gymPlaces'
import { EQUIPMENT_OPTIONS } from '../../lib/exerciseMetadata'
import { toErrorMessage } from '../../lib/errors'
import type { GymPlace } from '../../types'
import './places.css'

const DEFAULT_PLATES = '25, 20, 15, 10, 5, 2.5, 1.25'

export default function PlacesPage() {
  const id = useId()
  const { places, loading, error: loadError, selectedId, setSelectedId, reload } = useGymPlaces()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [equipment, setEquipment] = useState<string[]>([])
  const [platesText, setPlatesText] = useState(DEFAULT_PLATES)
  const [barText, setBarText] = useState('20')
  const [dumbbellsText, setDumbbellsText] = useState('')
  const [formError, setFormError] = useState('')
  const [actionError, setActionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setEquipment([])
    setPlatesText(DEFAULT_PLATES)
    setBarText('20')
    setDumbbellsText('')
    setFormError('')
  }

  const startEdit = (place: GymPlace) => {
    setEditingId(place.id)
    setName(place.name)
    setEquipment([...place.equipment])
    setPlatesText(formatGymNumberList(place.plates))
    setBarText(place.barKg === null ? '' : String(place.barKg))
    setDumbbellsText(formatGymNumberList(place.dumbbellsKg))
    setFormError('')
    setActionError('')
  }

  const toggleEquipment = (option: string) => {
    setEquipment(current => current.includes(option)
      ? current.filter(item => item !== option)
      : [...current, option])
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError('')
    setActionError('')
    const plates = parseGymNumberList(platesText, { label: 'plates', maxItems: 50 })
    if (!plates.ok) { setFormError(plates.error); return }
    const bar = parseBarWeight(barText)
    if (!bar.ok) { setFormError(bar.error); return }
    const dumbbells = parseGymNumberList(dumbbellsText, { label: 'dumbbell weights', maxItems: 100 })
    if (!dumbbells.ok) { setFormError(dumbbells.error); return }
    if (!editingId && places.length >= MAX_GYM_PLACES) {
      setFormError(`You can save up to ${MAX_GYM_PLACES} gym places.`)
      return
    }
    setSaving(true)
    try {
      await saveGymPlace({
        id: editingId ?? newGymPlaceId(),
        name,
        equipment,
        plates: plates.values,
        barKg: bar.value,
        dumbbellsKg: dumbbells.values,
      })
      resetForm()
      await reload()
    } catch (e: unknown) {
      setFormError(toErrorMessage(e, 'Could not save that gym place. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (place: GymPlace) => {
    if (confirmDeleteId !== place.id) {
      setConfirmDeleteId(place.id)
      return
    }
    setDeletingId(place.id)
    setActionError('')
    try {
      await deleteGymPlace(place.id)
      if (editingId === place.id) resetForm()
      if (selectedId === place.id) setSelectedId('')
      setConfirmDeleteId(null)
      await reload()
    } catch (e: unknown) {
      setActionError(toErrorMessage(e, 'Could not delete that gym place. Please try again.'))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="places-page">
      <Link to="/tools" className="places-back"><Icon name="arrow-left" size={17} /> Back to calculators</Link>

      <section className="places-hero" aria-labelledby={`${id}-title`}>
        <p className="places-kicker">Your gyms, your kit</p>
        <h1 id={`${id}-title`} className="places-title">Gym places</h1>
        <p className="places-lede">
          Save the equipment, plates, bar and dumbbells at each place you train. Pick one to filter exercises and
          power the plate calculator. Everything syncs to your account and works offline.
        </p>
      </section>

      <div className="places-grid">
        <section className="places-card" aria-labelledby={`${id}-form`}>
          <h2 id={`${id}-form`} className="places-card-title">
            <Icon name={editingId ? 'edit' : 'plus'} size={17} /> {editingId ? 'Edit place' : 'Add a place'}
          </h2>
          <form className="places-form" onSubmit={event => void submit(event)}>
            <label className="places-field" htmlFor={`${id}-name`}>
              <span className="places-field-label">Name</span>
              <input
                id={`${id}-name`}
                value={name}
                onChange={event => setName(event.target.value)}
                maxLength={60}
                placeholder="e.g. Home garage or City gym"
                required
                autoComplete="off"
              />
            </label>

            <fieldset className="places-equipment">
              <legend className="places-field-label">Equipment available</legend>
              <div className="places-equipment-grid">
                {EQUIPMENT_OPTIONS.map(option => (
                  <label key={option} className="places-check">
                    <input
                      type="checkbox"
                      checked={equipment.includes(option)}
                      onChange={() => toggleEquipment(option)}
                    />
                    <span>{option.charAt(0).toUpperCase() + option.slice(1)}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="places-field-row">
              <label className="places-field" htmlFor={`${id}-plates`}>
                <span className="places-field-label">Plates per side (kg)</span>
                <input
                  id={`${id}-plates`}
                  value={platesText}
                  onChange={event => setPlatesText(event.target.value)}
                  placeholder={DEFAULT_PLATES}
                  autoComplete="off"
                />
              </label>
              <label className="places-field" htmlFor={`${id}-bar`}>
                <span className="places-field-label">Bar weight (kg)</span>
                <input
                  id={`${id}-bar`}
                  inputMode="decimal"
                  value={barText}
                  onChange={event => setBarText(event.target.value)}
                  placeholder="20"
                  autoComplete="off"
                />
              </label>
            </div>

            <label className="places-field" htmlFor={`${id}-dumbbells`}>
              <span className="places-field-label">Dumbbell weights (kg, optional)</span>
              <input
                id={`${id}-dumbbells`}
                value={dumbbellsText}
                onChange={event => setDumbbellsText(event.target.value)}
                placeholder="5, 7.5, 10, 15, 20"
                autoComplete="off"
              />
            </label>

            {formError && <p className="places-error" role="alert"><Icon name="alert" size={15} /> {formError}</p>}

            <div className="places-form-actions">
              <button type="submit" className="places-primary-btn" disabled={saving}>
                <Icon name={saving ? 'refresh' : 'check'} size={16} />
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save place'}
              </button>
              {editingId && (
                <button type="button" className="places-secondary-btn" onClick={resetForm} disabled={saving}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="places-card" aria-labelledby={`${id}-list`}>
          <div className="places-list-head">
            <h2 id={`${id}-list`} className="places-card-title"><Icon name="workout" size={17} /> Saved places</h2>
            <span className="places-count">{places.length} of {MAX_GYM_PLACES}</span>
          </div>
          {loadError && <p className="places-error" role="alert"><Icon name="alert" size={15} /> {loadError}</p>}
          {actionError && <p className="places-error" role="alert"><Icon name="alert" size={15} /> {actionError}</p>}
          {loading && <p className="places-muted" role="status">Loading your gym places…</p>}
          {!loading && places.length === 0 && (
            <p className="places-empty">No saved places yet. Add one to filter exercises and set up the plate calculator.</p>
          )}
          <ul className="places-list">
            {places.map(place => (
              <li key={place.id} className={place.id === selectedId ? 'places-item is-selected' : 'places-item'}>
                <div className="places-item-head">
                  <div>
                    <strong>{place.name}</strong>
                    {place.pending && <span className="places-pending">Waiting to sync</span>}
                    <p className="places-item-meta">
                      {placeEquipmentLabel(place)}
                      {place.barKg !== null ? ` · ${place.barKg} kg bar` : ''}
                      {place.plates.length > 0 ? ` · ${place.plates.length} plate sizes` : ''}
                    </p>
                  </div>
                  <div className="places-item-actions">
                    <button
                      type="button"
                      className="places-link-btn"
                      onClick={() => setSelectedId(place.id === selectedId ? '' : place.id)}
                      aria-pressed={place.id === selectedId}
                    >
                      {place.id === selectedId ? 'Selected' : 'Use'}
                    </button>
                    <button type="button" className="places-link-btn" onClick={() => startEdit(place)}>Edit</button>
                    <button
                      type="button"
                      className="places-link-btn places-link-btn--danger"
                      onClick={() => void remove(place)}
                      disabled={deletingId === place.id}
                    >
                      {deletingId === place.id ? 'Deleting…' : confirmDeleteId === place.id ? 'Confirm delete' : 'Delete'}
                    </button>
                  </div>
                </div>
                {place.id === selectedId && (
                  <p className="places-selected-note">Used for the plate calculator and exercise filters on this device.</p>
                )}
              </li>
            ))}
          </ul>
          {places.length > 0 && (
            <p className="places-note">
              Choose “All places” in filters to clear the selection. Exercises without equipment details stay visible
              unless you turn on strict filtering.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
