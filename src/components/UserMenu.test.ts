import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ToastProvider } from './Toast'
import UserMenu from './UserMenu'
import userMenuSource from './UserMenu.tsx?raw'

const user = { id: 'user-1', email: 'runner@example.com', provider: 'email' }

describe('UserMenu', () => {
  it('keeps account actions only and no longer offers or renders feature requests', () => {
    const html = renderToString(
      createElement(ToastProvider, null,
        createElement(MemoryRouter, null,
          createElement(UserMenu, { user, onSignOut: async () => {} }),
        ),
      ),
    )
    expect(userMenuSource).not.toContain('Request Feature')
    expect(userMenuSource).not.toContain('RequestFeatureDialog')
    expect(userMenuSource).not.toContain('openRequestFeature')
    expect(userMenuSource).toContain('signOutRef.current?.focus()')
    expect(userMenuSource).toContain('Sign out')
    expect(html).toContain('User menu')
    expect(html).not.toContain('Request a feature')
    expect(html).not.toContain('Submit request')
  })
})
