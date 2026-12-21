import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { BookOpenIcon, Loader2Icon, PencilIcon, PlusIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { updateLecture, type Lecture } from '@/features/lectures/api'
import { LectureStatusBadge } from '@/features/lectures/components/LectureMeta'
import { formatDate } from '@/features/lectures/format'

// Nagłówek /lectures/:id: tytuł, przedmiot i edycja w miejscu (PATCH /lectures/:id).
// Enter zapisuje, Escape anuluje. Pusty przedmiot go usuwa.

export function LectureHeader({ lecture, onChange }: { lecture: Lecture; onChange: (lecture: Lecture) => void }) {
  const [editing, setEditing] = useState<null | 'title' | 'subject'>(null)

  if (editing) {
    return (
      <EditForm
        lecture={lecture}
        focus={editing}
        onCancel={() => setEditing(null)}
        onSaved={(updated) => {
          onChange(updated)
          setEditing(null)
        }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="group flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold break-words">{lecture.title}</h1>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground"
          aria-label="Edytuj tytuł i przedmiot"
          onClick={() => setEditing('title')}
        >
          <PencilIcon className="size-4" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
        {lecture.subject ? (
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/15"
            onClick={() => setEditing('subject')}
          >
            <BookOpenIcon className="size-3.5" />
            {lecture.subject}
          </button>
        ) : (
          <button
            type="button"
            className="flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 hover:border-foreground/40 hover:text-foreground"
            onClick={() => setEditing('subject')}
          >
            <PlusIcon className="size-3.5" />
            Dodaj przedmiot
          </button>
        )}
        <span>{formatDate(lecture.createdAt)}</span>
        <LectureStatusBadge lecture={lecture} />
      </div>
    </div>
  )
}

function EditForm({
  lecture,
  focus,
  onSaved,
  onCancel,
}: {
  lecture: Lecture
  focus: 'title' | 'subject'
  onSaved: (lecture: Lecture) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(lecture.title)
  const [subject, setSubject] = useState(lecture.subject ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const trimmedTitle = title.trim()

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!trimmedTitle || saving) return
    const nextSubject = subject.trim() || null
    if (trimmedTitle === lecture.title && nextSubject === lecture.subject) return onCancel()
    setSaving(true)
    setError(null)
    try {
      onSaved(await updateLecture(lecture.id, { title: trimmedTitle, subject: nextSubject }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać')
      setSaving(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !saving) onCancel()
  }

  return (
    <form onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} className="flex flex-col gap-3">
      <input
        aria-label="Tytuł"
        value={title}
        maxLength={200}
        autoFocus={focus === 'title'}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setTitle(event.target.value)}
        className="w-full rounded-md border border-input bg-transparent px-2 py-1 -ml-2 text-2xl font-semibold outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <BookOpenIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Przedmiot"
            value={subject}
            maxLength={100}
            placeholder="Przedmiot, np. Analiza matematyczna"
            autoFocus={focus === 'subject'}
            onChange={(event) => setSubject(event.target.value)}
            className="h-9 w-full rounded-md border border-input bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm" className="gap-2" disabled={!trimmedTitle || saving}>
            {saving && <Loader2Icon className="size-4 animate-spin" />}
            Zapisz
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
            Anuluj
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
