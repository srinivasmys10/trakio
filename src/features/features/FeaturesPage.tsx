import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import Icon from '../../components/Icon'
import { CHANGELOG } from '../../data/changelog'
import { formatDateMedium, localISO } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import {
  loadFeatureRequests, subscribeFeatureRequestAdded, type FeatureRequest,
} from '../../lib/featureRequests'
import RequestFeatureDialog from './RequestFeatureDialog'
import './features.css'

type Tab = 'requests' | 'changelog'

const TABS: readonly (readonly [Tab, string])[] = [
  ['requests', 'Feature requests'],
  ['changelog', 'Changelog'],
]

function requestDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return formatDateMedium(localISO(date))
}

export default function FeaturesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const toast = useToast()
  const baseId = useId()
  const tab: Tab = searchParams.get('tab') === 'changelog' ? 'changelog' : 'requests'

  const [requests, setRequests] = useState<FeatureRequest[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const loadIdRef = useRef(0)

  const setTab = useCallback((next: Tab) => {
    setSearchParams(prev => {
      const params = new URLSearchParams(prev)
      if (next === 'requests') params.delete('tab')
      else params.set('tab', next)
      return params
    }, { replace: true })
  }, [setSearchParams])

  const load = useCallback(async () => {
    const loadId = ++loadIdRef.current
    setLoading(true)
    setError(null)
    try {
      const page = await loadFeatureRequests()
      if (loadIdRef.current === loadId) {
        setRequests(page.items)
        setNextCursor(page.nextCursor)
      }
    } catch (e: unknown) {
      if (loadIdRef.current === loadId) {
        setError(toErrorMessage(e, 'Could not load feature requests. Please try again.'))
      }
    } finally {
      if (loadIdRef.current === loadId) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    return () => { loadIdRef.current += 1 }
  }, [load])

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return
    const loadId = loadIdRef.current
    setLoadingMore(true)
    setError(null)
    try {
      const page = await loadFeatureRequests(nextCursor)
      if (loadIdRef.current !== loadId) return
      setRequests(current => [
        ...(current ?? []),
        ...page.items.filter(item => !(current ?? []).some(existing => existing.id === item.id)),
      ])
      setNextCursor(page.nextCursor)
    } catch (e: unknown) {
      if (loadIdRef.current === loadId) {
        setError(toErrorMessage(e, 'Could not load more feature requests. Please try again.'))
      }
    } finally {
      if (loadIdRef.current === loadId) setLoadingMore(false)
    }
  }, [nextCursor, loadingMore])

  // A request sent from Settings while this page is already open.
  useEffect(() => subscribeFeatureRequestAdded(request => {
    setRequests(current => [request, ...(current ?? []).filter(item => item.id !== request.id)])
    setLoading(false)
    setError(null)
  }), [])

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: Tab) => {
    const index = TABS.findIndex(([id]) => id === current)
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = TABS.length - 1
    if (next === null) return
    event.preventDefault()
    const nextTab = TABS[next][0]
    setTab(nextTab)
    document.getElementById(`${baseId}-tab-${nextTab}`)?.focus()
  }

  const handleSubmitted = (request: FeatureRequest) => {
    setDialogOpen(false)
    setRequests(current => [request, ...(current ?? []).filter(item => item.id !== request.id)])
    setLoading(false)
    setError(null)
    toast({
      title: 'Feature request sent',
      description: 'It now appears here for everyone to see.',
      tone: 'success',
    })
  }

  return (
    <div className="ft-page">
      <section className="ft-hero" aria-labelledby={`${baseId}-title`}>
        <p className="ft-kicker">What’s new &amp; what’s next</p>
        <h2 id={`${baseId}-title`} className="ft-hero__title">Feature requests &amp; changelog</h2>
        <p className="ft-lede">
          Ask for something you want in Trakio, and catch up on every change shipped between releases.
        </p>
      </section>

      <div className="ft-tabs" role="tablist" aria-label="Features sections">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            id={`${baseId}-tab-${id}`}
            type="button"
            role="tab"
            className="ft-tab"
            aria-selected={tab === id}
            aria-controls={`${baseId}-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => onTabKeyDown(event, id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'requests' ? (
        <section
          id={`${baseId}-panel-requests`}
          className="ft-panel"
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-requests`}
          tabIndex={0}
        >
          <div className="ft-panel__head">
            <div>
              <h2 className="ft-panel__title">Feature requests</h2>
              <p className="ft-panel__hint">Everyone signed in sees the same requests. Newest first.</p>
            </div>
            <button
              type="button"
              className="ft-btn ft-btn--primary"
              onClick={() => setDialogOpen(true)}
            >
              <Icon name="spark" size={17} /> Request a feature
            </button>
          </div>

          {error ? (
            <div className="ft-error" role="alert">
              <span>{error}</span>
              <button type="button" className="ft-link-btn" onClick={() => { void load() }}>
                Try again
              </button>
            </div>
          ) : null}

          {loading && requests === null ? (
            <div className="ft-state" role="status">Loading feature requests…</div>
          ) : requests !== null && requests.length > 0 ? (
            <>
              <ul className="ft-request-list">
                {requests.map(request => (
                  <li key={request.id} className="ft-request">
                    <p className="ft-request__body">{request.body}</p>
                    <div className="ft-request__meta">
                      <time dateTime={request.createdAt}>{requestDate(request.createdAt)}</time>
                      {request.mine ? <span className="ft-chip">You</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
              {nextCursor ? (
                <div className="ft-more">
                  <button
                    type="button"
                    className="ft-btn"
                    disabled={loadingMore}
                    onClick={() => { void loadMore() }}
                  >
                    {loadingMore ? 'Loading older requests…' : 'Load older requests'}
                  </button>
                </div>
              ) : null}
            </>
          ) : !error ? (
            <div className="ft-state">
              <span className="ft-state__icon" aria-hidden="true"><Icon name="spark" size={26} /></span>
              <strong>No feature requests yet</strong>
              Be the first to suggest something for Trakio.
              <br />
              <button type="button" className="ft-btn ft-btn--primary" onClick={() => setDialogOpen(true)}>
                Request a feature
              </button>
            </div>
          ) : null}
        </section>
      ) : (
        <section
          id={`${baseId}-panel-changelog`}
          className="ft-panel"
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-changelog`}
          tabIndex={0}
        >
          <div className="ft-panel__head">
            <div>
              <h2 className="ft-panel__title">Changelog</h2>
              <p className="ft-panel__hint">Every release and what changed since the one before.</p>
            </div>
          </div>

          {CHANGELOG.length === 0 ? (
            <div className="ft-state">No releases have been recorded yet.</div>
          ) : (
            <ol className="ft-releases">
              {CHANGELOG.map((release, index) => (
                <li key={`${release.version}-${release.date ?? 'undated'}-${index}`} className="ft-release">
                  <div className="ft-release__head">
                    <h3 className="ft-release__version">v{release.version}</h3>
                    {release.date ? (
                      <time className="ft-release__date" dateTime={release.date}>
                        {formatDateMedium(release.date)}
                      </time>
                    ) : null}
                  </div>
                  <ul className="ft-release__changes">
                    {release.changes.map((change, changeIndex) => (
                      <li key={changeIndex}>{change}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      <RequestFeatureDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSubmitted={handleSubmitted}
      />
    </div>
  )
}
