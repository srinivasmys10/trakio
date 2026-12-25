import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { setRouterNavigateBack } from '../lib/native/navigation'

/** Routes native back / edge-swipe navigation through React Router once mounted. */
export default function NativeBackHandler() {
  const navigate = useNavigate()

  useEffect(() => {
    setRouterNavigateBack(() => navigate(-1))
    return () => setRouterNavigateBack(null)
  }, [navigate])

  return null
}
