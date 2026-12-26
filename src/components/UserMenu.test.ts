import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ToastProvider } from './Toast'
import UserMenu from './UserMenu'
import userMenuSource from './UserMenu.tsx?raw'

const user = { id: 'user-1', email: 'runner@example.com', provider: 'email' }

describe('UserMenu', () => {
  it('offers Request Feature in the dropdown and renders the request dialog', () => {
    const html = renderToString(
      createElement(ToastProvider, null,
        createElement(MemoryRouter, null,
          createElement(UserMenu, { user, onSignOut: async () => {} }),
        ),
      ),
    )
    expect(userMenuSource).toContain('Request Feature')
    expect(userMenuSource).toContain('openRequestFeature')
    expect(html).toContain('User menu')
    expect(html).toContain('Request a feature')
    expect(html).toContain('Submit request')
  })
})
