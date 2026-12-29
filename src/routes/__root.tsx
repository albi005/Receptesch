import {
  createRootRoute,
  HeadContent,
  Link,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { AuthProvider } from '~/components/AuthProvider'
import { Navbar } from '~/components/Navbar'
import { TimerDock } from '~/components/TimerDock'
import { TimerProvider } from '~/components/TimerProvider'
import { getAuthStateFn } from '~/server/auth.functions'
import appCss from '~/styles.css?url'

export const Route = createRootRoute({
  loader: async () => {
    const auth = await getAuthStateFn()
    return { auth }
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Receptesch — Receptkönyv' },
      {
        name: 'description',
        content: 'Közösségi receptkönyv adag kalkulátorral, folyamatábrával, főzési időzítőkkel és MCP támogatással.',
      },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  notFoundComponent: NotFoundPage,
  component: RootComponent,
})

function RootComponent() {
  const { auth } = Route.useLoaderData()

  return (
    <RootDocument>
      <AuthProvider initialAuth={auth}>
        <TimerProvider>
          <div className="app-layout">
            <Navbar />
            <main className="main-container">
              <Outlet />
            </main>
            <TimerDock />
          </div>
        </TimerProvider>
      </AuthProvider>
    </RootDocument>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="hu">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function NotFoundPage() {
  return (
    <div className="state-box">
      <h2>Az oldal nem található (404)</h2>
      <Link to="/" className="btn btn-primary btn-sm">
        Vissza a főoldalra
      </Link>
    </div>
  )
}
