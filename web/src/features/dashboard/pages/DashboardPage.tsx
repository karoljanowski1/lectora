import { useEffect, useState } from 'react'

import { getMe, type MeResponse } from '@/features/dashboard/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type MeState =
  | { status: 'loading' }
  | { status: 'ok'; me: MeResponse }
  | { status: 'error'; message: string }

export function DashboardPage() {
  const [me, setMe] = useState<MeState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    getMe()
      .then((data) => !cancelled && setMe({ status: 'ok', me: data }))
      .catch((error: unknown) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message : 'Nieznany błąd'
        setMe({ status: 'error', message })
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <>
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <div className="grid auto-rows-min gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Połączenie z API</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {me.status === 'loading' && 'Łączenie z backendem…'}
            {me.status === 'ok' && (
              <>
                Backend rozpoznał cię jako{' '}
                <code className="font-mono text-foreground">{me.me.uid}</code>
              </>
            )}
            {me.status === 'error' && (
              <span className="text-destructive">Brak połączenia z API: {me.message}</span>
            )}
          </CardContent>
        </Card>
        <div className="min-h-32 rounded-xl border border-dashed bg-muted/50" />
      </div>
      <div className="min-h-[60vh] flex-1 rounded-xl border border-dashed bg-muted/50" />
    </>
  )
}
