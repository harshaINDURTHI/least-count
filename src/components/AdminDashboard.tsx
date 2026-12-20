import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { AppThemeSettings } from '../lib/appTheme'

const tables = [
  { id: 'profiles', label: 'Users', keys: ['id'], canCreate: false, canDelete: false },
  { id: 'rooms', label: 'Rooms', keys: ['id'], canCreate: true, canDelete: true },
  { id: 'room_players', label: 'Players', keys: ['room_id', 'user_id'], canCreate: true, canDelete: true },
  { id: 'hands', label: 'Hands', keys: ['room_id', 'user_id'], canCreate: true, canDelete: true },
  { id: 'room_secrets', label: 'Decks', keys: ['room_id'], canCreate: true, canDelete: true },
  { id: 'scores', label: 'Scores', keys: ['room_id', 'user_id'], canCreate: true, canDelete: true },
  { id: 'coin_ledger', label: 'Coin ledger', keys: ['id'], canCreate: true, canDelete: true },
] as const

type TableId = (typeof tables)[number]['id']
type Row = Record<string, unknown>

export default function AdminDashboard({ me, appTheme, onAppThemeChange, onExit }: {
  me: string
  appTheme: AppThemeSettings
  onAppThemeChange: (theme: AppThemeSettings) => void
  onExit: () => void
}) {
  const [active, setActive] = useState<TableId>('profiles')
  const [rows, setRows] = useState<Row[]>([])
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Row | null>(null)
  const [creating, setCreating] = useState(false)
  const [json, setJson] = useState('{}')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteUsername, setInviteUsername] = useState('')
  const [appBackground, setAppBackground] = useState(appTheme.background)
  const [appAccent, setAppAccent] = useState(appTheme.accent)
  const [themeBusy, setThemeBusy] = useState(false)

  const config = tables.find(table => table.id === active) ?? tables[0]

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const result = active === 'profiles'
      ? await supabase.rpc('admin_list_users', { p_limit: 100, p_offset: offset })
      : await supabase.from(active).select('*').order(config.keys[0], { ascending: false }).range(offset, offset + 99)
    const { data, error: loadError } = result
    if (loadError) {
      setError(loadError.message)
      setRows([])
    } else {
      setRows((data ?? []) as Row[])
    }
    setLoading(false)
  }, [active, config.keys, offset])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    setAppBackground(appTheme.background)
    setAppAccent(appTheme.accent)
  }, [appTheme])

  const saveAppTheme = async () => {
    setThemeBusy(true)
    setError('')
    setNotice('')
    const theme = { background: appBackground, accent: appAccent }
    try {
      const { error: saveError } = await supabase
        .from('app_settings')
        .update({ app_background: theme.background, app_accent: theme.accent })
        .eq('id', true)
      if (saveError) {
        setError(saveError.message)
        return
      }
      onAppThemeChange(theme)
      setNotice('Shared app theme updated for all players.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The shared theme could not be saved.')
    } finally {
      setThemeBusy(false)
    }
  }

  const visibleRows = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return rows
    return rows.filter(row => JSON.stringify(row).toLowerCase().includes(normalized))
  }, [query, rows])

  const beginCreate = () => {
    setEditing(null)
    setCreating(true)
    setJson('{}')
    setError('')
    setNotice('')
  }

  const beginEdit = (row: Row) => {
    setEditing(row)
    setCreating(false)
    setJson(JSON.stringify(row, null, 2))
    setError('')
    setNotice('')
  }

  const save = async () => {
    let value: unknown
    try {
      value = JSON.parse(json)
    } catch {
      setError('Enter valid JSON before saving.')
      return
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      setError('A record must be a JSON object.')
      return
    }
    const record = { ...(value as Row) }
    if (active === 'profiles') {
      delete record.id
      delete record.email
      delete record.is_disabled
    }
    setBusy(true)
    setError('')
    const request = creating
      ? await supabase.from(active).insert(record)
      : await supabase.from(active).update(record).match(Object.fromEntries(config.keys.map(key => [key, editing?.[key]])))
    setBusy(false)
    if (request.error) {
      setError(request.error.message)
      return
    }
    setEditing(null)
    setCreating(false)
    setNotice(creating ? 'Record created.' : 'Record updated.')
    await load()
  }

  const remove = async (row: Row) => {
    const label = config.keys.map(key => `${key}: ${String(row[key])}`).join(', ')
    if (!window.confirm(`Permanently delete this ${config.label.toLowerCase()} record?\n${label}`)) return
    setBusy(true)
    setError('')
    const { error: deleteError } = await supabase
      .from(active)
      .delete()
      .match(Object.fromEntries(config.keys.map(key => [key, row[key]])))
    setBusy(false)
    if (deleteError) {
      setError(deleteError.message)
      return
    }
    setNotice('Record deleted.')
    await load()
  }

  const setAccountAccess = async (row: Row, action: 'disable' | 'enable') => {
    if (row.id === me && action === 'disable') {
      setError('You cannot disable your own admin account.')
      return
    }
    const username = String(row.username ?? row.id)
    if (!window.confirm(`${action === 'disable' ? 'Disable' : 'Re-enable'} ${username}'s account?`)) return
    setBusy(true)
    setError('')
    const { error: accessError } = await supabase.functions.invoke('admin-users', {
      body: { action, userId: row.id },
    })
    setBusy(false)
    if (accessError) {
      setError(accessError.message)
      return
    }
    setNotice(`Account ${action === 'disable' ? 'disabled' : 're-enabled'}.`)
    await load()
  }

  const invite = async () => {
    setBusy(true)
    setError('')
    const { error: inviteError } = await supabase.functions.invoke('admin-users', {
      body: { action: 'invite', email: inviteEmail, username: inviteUsername },
    })
    setBusy(false)
    if (inviteError) {
      setError(inviteError.message)
      return
    }
    setInviteOpen(false)
    setInviteEmail('')
    setInviteUsername('')
    setNotice('Invitation sent. Their profile is created; they can sign in after accepting the email.')
  }

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <div>
          <p className="admin-eyebrow">LEAST COUNT · HOST TOOLS</p>
          <h1>Room management</h1>
        </div>
        <div className="admin-top-actions">
          <button onClick={onExit}>Back to app</button>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </header>

      <section className="admin-content">
        <section className="app-theme-settings" aria-labelledby="app-theme-title">
          <div className="app-theme-copy">
            <h2 id="app-theme-title">Application theme</h2>
            <p className="admin-muted">Choose the shared background and accent colors. Text and panels adapt for readability.</p>
          </div>
          <div className="app-theme-controls">
            <label className="theme-color-control">
              <span>Main background</span>
              <input aria-label="Application background color" type="color" value={appBackground} onChange={event => setAppBackground(event.target.value)} />
              <code>{appBackground}</code>
            </label>
            <label className="theme-color-control">
              <span>Accent</span>
              <input aria-label="Application accent color" type="color" value={appAccent} onChange={event => setAppAccent(event.target.value)} />
              <code>{appAccent}</code>
            </label>
            <button
              className="gold"
              disabled={themeBusy || (appBackground === appTheme.background && appAccent === appTheme.accent)}
              onClick={() => void saveAppTheme()}
            >
              {themeBusy ? 'Saving…' : 'Apply to everyone'}
            </button>
          </div>
        </section>

        <div className="admin-heading">
          <div>
            <h2>Players and game records</h2>
            <p className="admin-muted">Manage the people, rooms, and scores behind your tables.</p>
          </div>
          {active === 'profiles' && <button className="gold" onClick={() => { setInviteOpen(true); setError('') }}>Invite user</button>}
        </div>

        <nav className="admin-tabs" aria-label="Database tables">
          {tables.map(table => (
            <button
              key={table.id}
              className={active === table.id ? 'active' : ''}
              aria-pressed={active === table.id}
              onClick={() => { setActive(table.id); setOffset(0); setQuery(''); setNotice('') }}
            >
              {table.label}
            </button>
          ))}
        </nav>

        <div className="admin-toolbar">
          <input aria-label={`Search ${config.label}`} placeholder={`Search ${config.label.toLowerCase()}`} value={query} onChange={event => setQuery(event.target.value)} />
          <span>{visibleRows.length}{rows.length === 100 ? '+' : ''} records shown</span>
          {config.canCreate && <button className="gold" onClick={beginCreate}>Add record</button>}
        </div>

        {error && <p className="admin-alert error" role="alert">{error}</p>}
        {notice && <p className="admin-alert success" role="status">{notice}</p>}

        <div className="admin-table-wrap" aria-busy={loading}>
          {loading ? <p className="admin-empty" role="status">Loading {config.label.toLowerCase()}…</p> : visibleRows.length === 0 ? <p className="admin-empty">No {config.label.toLowerCase()} found on this page.</p> : (
            <table className="admin-table">
              <thead><tr><th scope="col">Record</th><th scope="col">Details</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {visibleRows.map((row, index) => {
                  const title = String(row.username ?? row.code ?? row.reason ?? config.keys.map(key => row[key]).join(' · '))
                  const subtitle = config.keys.map(key => `${key}: ${String(row[key] ?? '')}`).join(' · ')
                  return (
                    <tr key={config.keys.map(key => String(row[key])).join(':') || index}>
                      <td><strong>{title}</strong><small>{subtitle}</small></td>
                      <td><details><summary>View JSON</summary><pre>{JSON.stringify(row, null, 2)}</pre></details></td>
                      <td>{active === 'profiles' ? <span className={`admin-badge ${row.is_disabled ? 'disabled' : 'enabled'}`}>{row.is_disabled ? 'Disabled' : 'Active'}</span> : <span className="admin-muted">{String(row.status ?? '—')}</span>}</td>
                      <td className="admin-row-actions">
                        <button onClick={() => beginEdit(row)}>Edit</button>
                        {active === 'profiles' && <button disabled={busy || row.id === me} onClick={() => void setAccountAccess(row, row.is_disabled ? 'enable' : 'disable')}>{row.is_disabled ? 'Re-enable' : 'Disable'}</button>}
                        {config.canDelete && <button className="danger" disabled={busy} onClick={() => void remove(row)}>Delete</button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="admin-pagination">
          <span>Records {rows.length ? offset + 1 : 0}–{offset + rows.length}</span>
          <div>
            <button disabled={busy || loading || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 100))}>Previous</button>
            <button disabled={busy || loading || rows.length < 100} onClick={() => setOffset(value => value + 100)}>Next</button>
          </div>
        </div>
        <p className="admin-footnote">For safety, user accounts are disabled instead of permanently deleted. Search filters the current page.</p>
      </section>

      {(editing || creating) && (
        <div className="admin-modal-backdrop" role="presentation">
          <section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="record-editor-title">
            <h2 id="record-editor-title">{creating ? `Create ${config.label.toLowerCase()} record` : `Edit ${config.label.toLowerCase()} record`}</h2>
            <p className="admin-muted">Edit the record as JSON. Primary key fields: {config.keys.join(', ')}.</p>
            {active === 'profiles' && <p className="admin-muted">Email and account access are managed separately and cannot be changed here.</p>}
            <textarea spellCheck={false} aria-label="Record JSON" value={json} onChange={event => setJson(event.target.value)} />
            <div className="admin-modal-actions">
              <button onClick={() => { setEditing(null); setCreating(false) }}>Cancel</button>
              <button className="gold" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </section>
        </div>
      )}

      {inviteOpen && (
        <div className="admin-modal-backdrop" role="presentation">
          <section className="admin-modal invite-modal" role="dialog" aria-modal="true" aria-labelledby="invite-title">
            <h2 id="invite-title">Invite a player</h2>
            <p className="admin-muted">They’ll receive an email invitation to create their account.</p>
            <label>Email<input type="email" autoComplete="email" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} /></label>
            <label>Player name<input value={inviteUsername} onChange={event => setInviteUsername(event.target.value)} /></label>
            <div className="admin-modal-actions">
              <button onClick={() => setInviteOpen(false)}>Cancel</button>
              <button className="gold" disabled={busy || !inviteEmail.trim() || !inviteUsername.trim()} onClick={() => void invite()}>{busy ? 'Sending…' : 'Send invitation'}</button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}
