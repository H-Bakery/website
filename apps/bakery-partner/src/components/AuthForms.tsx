'use client'

import { FormEvent, useState } from 'react'

import {
  ApiError,
  ExternShell,
  errorMessage,
} from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { go } from '../lib/route'

interface Issued {
  data: { token: string; refreshToken: string; expiresIn: number }
}

function Form(props: {
  title: string
  intro?: string
  submitLabel: string
  fields: Array<{
    name: string
    label: string
    type: string
    autoComplete: string
  }>
  onSubmit: (values: Record<string, string>) => Promise<void>
  hint?: string
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await props.onSubmit(values)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ExternShell title="Bäckerei Heusser Partner">
      <form className="ex-card" onSubmit={submit} aria-label={props.title}>
        <h2>{props.title}</h2>
        {props.intro ? <p>{props.intro}</p> : null}
        {props.fields.map((f) => (
          <label key={f.name} className="ex-field">
            {f.label}
            <input
              name={f.name}
              type={f.type}
              autoComplete={f.autoComplete}
              required
              value={values[f.name] ?? ''}
              onChange={(e) =>
                setValues((v) => ({ ...v, [f.name]: e.target.value }))
              }
            />
          </label>
        ))}
        {props.hint ? <p className="ex-muted">{props.hint}</p> : null}
        {error ? (
          <p role="alert" className="ex-error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="ex-btn" disabled={busy}>
          {busy ? 'Bitte warten …' : props.submitLabel}
        </button>
      </form>
    </ExternShell>
  )
}

export function Login() {
  return (
    <Form
      title="Anmelden"
      intro="Bestellungen und Rechnungen Ihres Betriebs bei der Bäckerei Heusser."
      submitLabel="Anmelden"
      fields={[
        {
          name: 'login',
          label: 'E-Mail oder Benutzername',
          type: 'text',
          autoComplete: 'username',
        },
        {
          name: 'password',
          label: 'Passwort',
          type: 'password',
          autoComplete: 'current-password',
        },
      ]}
      hint="Noch keinen Zugang? Die Bäckerei schickt Ihnen einen Einladungslink."
      onSubmit={async (v) => {
        const res = await client.post<Issued>(
          '/partner/auth/login',
          { login: v['login'], password: v['password'] },
          { auth: false }
        )
        client.adopt(res.data)
        go('/')
      }}
    />
  )
}

export function Invite({ token }: { token: string }) {
  return (
    <Form
      title="Zugang einrichten"
      intro="Willkommen beim Partnerportal der Bäckerei Heusser. Bitte legen Sie ein Passwort fest."
      submitLabel="Passwort speichern und anmelden"
      fields={[
        {
          name: 'password',
          label: 'Neues Passwort (mindestens 8 Zeichen)',
          type: 'password',
          autoComplete: 'new-password',
        },
        {
          name: 'repeat',
          label: 'Passwort wiederholen',
          type: 'password',
          autoComplete: 'new-password',
        },
      ]}
      onSubmit={async (v) => {
        if (v['password'] !== v['repeat']) {
          throw new ApiError(
            0,
            'mismatch',
            'Die beiden Passwörter stimmen nicht überein.'
          )
        }
        const res = await client.post<Issued>(
          '/partner/auth/einladung',
          { token, password: v['password'] },
          { auth: false }
        )
        client.adopt(res.data)
        go('/')
      }}
    />
  )
}
