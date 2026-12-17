import { Navigate, useSearchParams } from 'react-router-dom'

// Settings is a window now (SettingsWindow, opened by ?settings=<section> on
// any page). /settings and its old ?tab= links land on the dashboard with the
// matching section open.
const OLD_TABS = {
  profile: 'profile',
  agency: 'agency',
  lists: 'lists',
  fields: 'fields',
  invoice: 'invoicing',
  danger: 'danger',
}

export default function Settings() {
  const [searchParams] = useSearchParams()
  const section = OLD_TABS[searchParams.get('tab')] ?? 'profile'
  return <Navigate to={`/dashboard?settings=${section}`} replace />
}
