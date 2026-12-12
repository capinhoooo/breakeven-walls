import { HeadContent, Outlet, Scripts, createRootRouteWithContext, useRouterState } from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'

import HeroUIProvider from '../providers/HeroUIProvider'
import LenisSmoothScrollProvider from '../providers/LenisSmoothScrollProvider'
import ErrorPage, { NotFoundPage } from '../components/ErrorPage'
import Navbar from '../components/layout/Navbar'
import Footer from '../components/layout/Footer'

import appCss from '../styles.css?url'

interface MyRouterContext {
  queryClient: QueryClient
}

const title = 'Break-Even Walls: where Solana holders wait to get their money back'
const description =
  'Every trade replayed to find each holder’s break-even. See the walls of supply waiting above price, how strongly holders sell there, and the proof on Solana.'

export const Route = createRootRouteWithContext<MyRouterContext>()({
  errorComponent: ({ error, reset }) => <ErrorPage error={error} reset={reset} />,
  notFoundComponent: NotFoundPage,
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title },
      { name: 'description', content: description },
      { name: 'theme-color', content: '#071d16' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    ],
  }),
  component: () => <Outlet />,
  shellComponent: RootDocument,
})

