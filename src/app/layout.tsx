import type { Metadata, Viewport } from 'next'
import { caveat, garamond, spaceMono } from './fonts'
import './globals.css'

export const metadata: Metadata = {
  title: 'Eddie Wang',
  description: 'Computer Science student at the University of Waterloo, Software Lead at UW Orbital.',
  icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.png', type: 'image/png' }] },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#b98d5e',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${garamond.variable} ${caveat.variable} ${spaceMono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
