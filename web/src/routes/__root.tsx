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

