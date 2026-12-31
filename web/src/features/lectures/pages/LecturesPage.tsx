import { Link } from 'react-router'
import { MonitorUpIcon, RefreshCwIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { LectureList, LecturesEmpty, LecturesError, LecturesSkeleton } from '@/features/lectures/components/LectureList'
import { useLectures } from '@/features/lectures/useLectures'

// /lectures: lista wykładów użytkownika z ręcznym odświeżaniem.

export function LecturesPage() {
  const { state, reload, updateInList, removeFromList } = useLectures()

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold">Nagrania</h1>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={reload} disabled={state.status === 'loading'}>
            <RefreshCwIcon className="size-4" />
            Odśwież
          </Button>
          <Button size="sm" className="gap-2" asChild>
            <Link to="/record">
              <MonitorUpIcon className="size-4" />
              Nowe nagranie
            </Link>
          </Button>
        </div>
      </div>

      {state.status === 'loading' && <LecturesSkeleton />}
      {state.status === 'error' && <LecturesError message={state.message} />}
      {state.status === 'ok' && state.lectures.length === 0 && <LecturesEmpty />}
      {state.status === 'ok' && state.lectures.length > 0 && (
        <LectureList lectures={state.lectures} onUpdated={updateInList} onDeleted={removeFromList} />
      )}
    </>
  )
}
