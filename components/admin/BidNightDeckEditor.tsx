'use client'

import { useState } from 'react'
import { orderSlides, type DeckComment, type DeckSettings } from '@/lib/bidNightDeck'
import type { PresentationRushee } from '@/components/admin/BidNightPresentation'

interface BidNightDeckEditorProps {
  rushees: PresentationRushee[]
  settings: DeckSettings
  loadComments: (rusheeId: string) => Promise<DeckComment[]>
  /** Rejects if the settings could not be saved. */
  onSave: (settings: DeckSettings) => Promise<void>
  onCancel: () => void
}

function toggle(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((existing) => existing !== id) : [...ids, id]
}

/** Order, hide and add slides before bid night. Nothing changes until Save. */
export default function BidNightDeckEditor({
  rushees,
  settings,
  loadComments,
  onSave,
  onCancel,
}: BidNightDeckEditorProps) {
  const [draft, setDraft] = useState(settings)
  const [openId, setOpenId] = useState<string | null>(null)
  const [comments, setComments] = useState<Record<string, DeckComment[] | 'error'>>({})
  const [dragId, setDragId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const slides = orderSlides(rushees, draft)
  const changed = JSON.stringify(draft) !== JSON.stringify(settings)

  function move(id: string, to: number) {
    setDraft((d) => {
      const order = orderSlides(rushees, d).map((s) => s.id).filter((existing) => existing !== id)
      order.splice(to, 0, id)
      return { ...d, slideOrder: order }
    })
  }

  function addSlide() {
    const id = crypto.randomUUID()
    setDraft((d) => ({
      ...d,
      customSlides: [...d.customSlides, { id, title: '', body: '' }],
      slideOrder: [id, ...orderSlides(rushees, d).map((s) => s.id)],
    }))
    setOpenId(id)
  }

  function editSlide(id: string, change: { title?: string; body?: string }) {
    setDraft((d) => ({ ...d, customSlides: d.customSlides.map((s) => (s.id === id ? { ...s, ...change } : s)) }))
  }

  function removeSlide(id: string) {
    setDraft((d) => ({
      ...d,
      customSlides: d.customSlides.filter((s) => s.id !== id),
      slideOrder: d.slideOrder.filter((existing) => existing !== id),
    }))
  }

  async function toggleOpen(id: string, isRushee: boolean) {
    if (openId === id) return setOpenId(null)
    setOpenId(id)
    if (!isRushee || Array.isArray(comments[id])) return
    try {
      const result = await loadComments(id)
      setComments((prev) => ({ ...prev, [id]: result }))
    } catch (loadError) {
      console.error('Error loading comments:', loadError)
      setComments((prev) => ({ ...prev, [id]: 'error' }))
    }
  }

  async function save() {
    if (draft.customSlides.some((s) => !s.title.trim())) {
      setError('Give every custom slide a title, or remove it.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave(draft)
    } catch (saveError) {
      console.error('Error saving deck:', saveError)
      setError(`Not saved: ${saveError instanceof Error ? saveError.message : 'please try again.'}`)
      setSaving(false)
    }
  }

  function cancel() {
    if (!changed || confirm('Leave without saving your changes?')) onCancel()
  }

  return (
    <div className="min-h-screen bg-canvas px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <div className="sticky top-0 z-40 rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="section-title">Edit deck</h1>
              <p className="text-sm text-ink-muted">
                Drag slides or use the arrows to reorder them. Open a rushee to hide comments.
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={addSlide} className="btn btn-secondary">Add slide</button>
              <button onClick={cancel} disabled={saving} className="btn btn-secondary">Cancel</button>
              <button onClick={save} disabled={saving || !changed} className="btn btn-primary">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
          {error && <p role="alert" className="alert alert-negative mt-3">{error}</p>}
        </div>

        <ol className="mt-4 space-y-2">
          {slides.map((slide, i) => {
            const isRushee = slide.kind === 'rushee'
            const title = isRushee ? slide.rushee.name : slide.title || 'Untitled slide'
            const hidden = draft.hiddenRusheeIds.includes(slide.id)
            const open = openId === slide.id
            const slideComments = comments[slide.id]

            return (
              <li
                key={slide.id}
                onDragOver={(e) => dragId && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (dragId && dragId !== slide.id) move(dragId, i)
                  setDragId(null)
                }}
                className={`rounded-xl border border-line bg-surface ${dragId === slide.id ? 'opacity-50' : ''}`}
              >
                <div
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', slide.id)
                    setDragId(slide.id)
                  }}
                  onDragEnd={() => setDragId(null)}
                  className="flex cursor-grab items-center gap-3 p-3"
                >
                  <span className="w-7 text-right text-sm tabular-nums text-ink-subtle">{i + 1}</span>
                  <div className={`min-w-0 flex-1 ${hidden ? 'opacity-50' : ''}`}>
                    <p className="truncate font-semibold text-ink">{title}</p>
                    <p className="truncate text-sm text-ink-subtle">
                      {isRushee ? `${slide.rushee.major} • ${slide.rushee.year}` : 'Custom slide'}
                      {hidden && ' • Hidden'}
                    </p>
                  </div>
                  <button
                    onClick={() => move(slide.id, i - 1)}
                    disabled={i === 0}
                    aria-label={`Move ${title} up`}
                    className="btn btn-ghost btn-sm"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => move(slide.id, i + 1)}
                    disabled={i === slides.length - 1}
                    aria-label={`Move ${title} down`}
                    className="btn btn-ghost btn-sm"
                  >
                    ↓
                  </button>
                  <button
                    onClick={() => toggleOpen(slide.id, isRushee)}
                    aria-expanded={open}
                    className="btn btn-secondary btn-sm"
                  >
                    {isRushee ? 'Comments' : 'Edit'}
                  </button>
                  {isRushee ? (
                    <button
                      onClick={() => setDraft((d) => ({ ...d, hiddenRusheeIds: toggle(d.hiddenRusheeIds, slide.id) }))}
                      className="btn btn-secondary btn-sm"
                    >
                      {hidden ? 'Show' : 'Hide'}
                    </button>
                  ) : (
                    <button onClick={() => removeSlide(slide.id)} className="btn btn-secondary btn-sm">
                      Remove
                    </button>
                  )}
                </div>

                {open && !isRushee && (
                  <div className="space-y-3 border-t border-line p-4">
                    <input
                      type="text"
                      aria-label="Slide title"
                      placeholder="Title"
                      maxLength={80}
                      value={slide.title}
                      onChange={(e) => editSlide(slide.id, { title: e.target.value })}
                      className="input"
                    />
                    <textarea
                      aria-label="Slide text"
                      placeholder="Text (optional)"
                      rows={4}
                      maxLength={400}
                      value={slide.body}
                      onChange={(e) => editSlide(slide.id, { body: e.target.value })}
                      className="input"
                    />
                  </div>
                )}

                {open && isRushee && (
                  <div className="border-t border-line p-4">
                    {slideComments === undefined && <p className="text-sm text-ink-subtle">Loading comments…</p>}
                    {slideComments === 'error' && (
                      <p className="text-sm text-ink-subtle">Comments could not be loaded. Close and reopen to retry.</p>
                    )}
                    {Array.isArray(slideComments) && slideComments.length === 0 && (
                      <p className="text-sm text-ink-subtle">No written comments yet.</p>
                    )}
                    {Array.isArray(slideComments) && (
                      <ul className="space-y-3">
                        {slideComments.map((comment) => {
                          const commentHidden = draft.hiddenCommentIds.includes(comment.id)
                          return (
                            <li key={comment.id} className="flex items-start justify-between gap-4">
                              <p className={`text-sm text-ink ${commentHidden ? 'line-through opacity-50' : ''}`}>
                                {comment.text}
                              </p>
                              <button
                                onClick={() =>
                                  setDraft((d) => ({ ...d, hiddenCommentIds: toggle(d.hiddenCommentIds, comment.id) }))
                                }
                                className="btn btn-secondary btn-sm flex-shrink-0"
                              >
                                {commentHidden ? 'Show' : 'Hide'}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
        {slides.length === 0 && (
          <p className="mt-6 text-center text-ink-muted">
            No rushees yet. They appear here once their Invite Only decision is published as Yes.
          </p>
        )}
      </div>
    </div>
  )
}
