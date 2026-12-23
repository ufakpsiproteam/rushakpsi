'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import RusheePhoto from '@/components/RusheePhoto'
import { resolvePhotoUrl } from '@/lib/resolvePhotoUrl'

export interface PresentationRushee {
  id: string
  name: string
  major: string
  year: string
  photo: string | null
  avgScore: number
  evaluations: number
  professionalInterviewScore: number | null
  casualInterviewScore: number | null
}

interface BidNightPresentationProps {
  rushees: PresentationRushee[]
  initialIndex?: number
  /** Must be referentially stable (useCallback) — results are cached per rushee. */
  loadComments: (rusheeId: string) => Promise<string[]>
  onExit: (lastRusheeId: string | null) => void
}

// The photo renders at ~29% of the slide width. One size is shared by the
// slide and the preloader so both hit the same signed-URL cache entry.
const PHOTO_SIZE = 800

// Longer comments are split across several screens rather than shrunk or
// cut off, so everything stays readable from the back of the room.
const MAX_CHARS_PER_SCREEN = 300

interface CommentScreen {
  text: string
  comment: number
  part: number
  parts: number
}

function splitComment(text: string): string[] {
  const screens: string[] = []
  let rest = text.trim().replace(/\s+/g, ' ')
  while (rest.length > MAX_CHARS_PER_SCREEN) {
    const window = rest.slice(0, MAX_CHARS_PER_SCREEN)
    const sentenceEnd = Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '))
    const wordEnd = window.lastIndexOf(' ')
    const cut =
      sentenceEnd > MAX_CHARS_PER_SCREEN / 2 ? sentenceEnd + 1 : wordEnd > 0 ? wordEnd : MAX_CHARS_PER_SCREEN
    screens.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) screens.push(rest)
  return screens
}

/** Long enough to read aloud comfortably, bounded so the slide keeps moving. */
function readingTimeMs(text: string): number {
  return Math.min(16000, Math.max(5000, 2500 + text.length * 50))
}

function formatScore(score: number | null): string {
  return score === null ? '—' : String(Number(Number(score).toFixed(1)))
}

export default function BidNightPresentation({
  rushees,
  initialIndex = 0,
  loadComments,
  onExit,
}: BidNightPresentationProps) {
  const [index, setIndex] = useState(initialIndex)
  const [screenIndex, setScreenIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [cursorHidden, setCursorHidden] = useState(false)
  const [comments, setComments] = useState<Record<string, string[] | 'error'>>({})
  const requested = useRef(new Set<string>())

  const rushee = rushees[index]
  const currentComments = comments[rushee.id]

  const screens = useMemo<CommentScreen[]>(() => {
    if (!Array.isArray(currentComments)) return []
    return currentComments.flatMap((text, comment) =>
      splitComment(text).map((part, i, all) => ({ text: part, comment, part: i, parts: all.length }))
    )
  }, [currentComments])
  const screen = screens[screenIndex]

  const goTo = useCallback(
    (next: number) => {
      if (next < 0 || next >= rushees.length) return
      setIndex(next)
      setScreenIndex(0)
    },
    [rushees.length]
  )

  const stepComment = useCallback(
    (delta: number) => {
      if (screens.length === 0) return
      setScreenIndex((i) => (i + delta + screens.length) % screens.length)
    },
    [screens.length]
  )

  const closeSearch = useCallback(() => {
    setShowSearch(false)
    setQuery('')
  }, [])

  // Load this slide's comments plus its neighbours', and warm the
  // neighbours' photos, so moving between slides never shows a spinner.
  useEffect(() => {
    for (const i of [index, index + 1, index - 1]) {
      const target = rushees[i]
      if (!target || requested.current.has(target.id)) continue
      requested.current.add(target.id)

      loadComments(target.id)
        .then((loaded) => setComments((prev) => ({ ...prev, [target.id]: loaded })))
        .catch((error) => {
          console.error('Error loading comments:', error)
          // Forget the request so revisiting the slide retries it.
          requested.current.delete(target.id)
          setComments((prev) => ({ ...prev, [target.id]: 'error' }))
        })

      if (i !== index) {
        resolvePhotoUrl(target.photo, undefined, { width: PHOTO_SIZE }).then((url) => {
          if (url) new Image().src = url
        })
      }
    }
  }, [index, rushees, loadComments])

  // Auto-advance through the comments, looping back to the first.
  useEffect(() => {
    if (paused || showSearch || !screen || screens.length < 2) return
    const timer = setTimeout(() => stepComment(1), readingTimeMs(screen.text))
    return () => clearTimeout(timer)
  }, [paused, showSearch, screen, screens.length, stepComment])

  // PageUp/PageDown are what presentation clickers send.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (showSearch) closeSearch()
        else onExit(rushee.id)
        return
      }
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f')) {
        e.preventDefault()
        if (showSearch) closeSearch()
        else setShowSearch(true)
        return
      }
      if (showSearch || e.metaKey || e.ctrlKey || e.altKey) return

      const actions: Record<string, () => void> = {
        ArrowRight: () => goTo(index + 1),
        PageDown: () => goTo(index + 1),
        ArrowLeft: () => goTo(index - 1),
        PageUp: () => goTo(index - 1),
        Home: () => goTo(0),
        End: () => goTo(rushees.length - 1),
        ArrowDown: () => stepComment(1),
        ArrowUp: () => stepComment(-1),
        ' ': () => setPaused((p) => !p),
      }
      const action = actions[e.key]
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [index, rushee.id, rushees.length, showSearch, goTo, stepComment, closeSearch, onExit])

  // The browser handles Esc itself in full screen and never sends the
  // keypress, so leaving full screen is what ends the presentation.
  useEffect(() => {
    function handleFullscreenChange() {
      if (!document.fullscreenElement) onExit(rushee.id)
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [rushee.id, onExit])

  // Hide the mouse pointer once it has been still for a few seconds.
  useEffect(() => {
    let timer = setTimeout(() => setCursorHidden(true), 3000)
    function handleMove() {
      setCursorHidden(false)
      clearTimeout(timer)
      timer = setTimeout(() => setCursorHidden(true), 3000)
    }
    window.addEventListener('mousemove', handleMove)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('mousemove', handleMove)
    }
  }, [])

  const matches = rushees
    .map((r, i) => ({ rushee: r, i }))
    .filter(({ rushee: r }) => r.name.toLowerCase().includes(query.trim().toLowerCase()))

  function selectMatch(i: number) {
    goTo(i)
    closeSearch()
  }

  const scores = [
    { label: 'Overall', value: rushee.evaluations > 0 ? formatScore(rushee.avgScore) : '—', max: 5 },
    { label: 'Professional interview', value: formatScore(rushee.professionalInterviewScore), max: 20 },
    { label: 'Casual interview', value: formatScore(rushee.casualInterviewScore), max: 10 },
  ]

  return (
    <MotionConfig reducedMotion="user">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bid night presentation"
        className={`fixed inset-0 z-[100] flex items-center justify-center bg-inverse-soft text-on-inverse ${
          cursorHidden && !showSearch ? 'cursor-none' : ''
        }`}
      >
        {/* 16:9 stage. Everything inside is sized in cqw (1% of the stage
            width) so the slide looks identical on any projector. */}
        <div
          className="relative overflow-hidden"
          style={{ width: 'min(100vw, 177.78vh)', aspectRatio: '16 / 9', containerType: 'inline-size' }}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={rushee.id}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -40 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 flex items-center gap-[4cqw] px-[5cqw] pt-[3cqw] pb-[6cqw]"
            >
              <div className="h-[36cqw] w-[29cqw] flex-shrink-0 overflow-hidden rounded-[1.2cqw] border-[0.25cqw] border-[var(--portal-gold-accent)] bg-inverse">
                <RusheePhoto
                  photo={rushee.photo}
                  alt={rushee.name}
                  size={PHOTO_SIZE}
                  className="h-full w-full object-cover"
                  fallback={
                    <div className="flex h-full w-full items-center justify-center text-[10cqw] text-on-inverse/40">
                      {rushee.name.charAt(0)}
                    </div>
                  }
                />
              </div>

              <div className="flex h-[36cqw] min-w-0 flex-1 flex-col">
                <h1
                  className={`line-clamp-2 pb-[0.6cqw] leading-[1.1] ${rushee.name.length > 24 ? 'text-[3.4cqw]' : 'text-[4.6cqw]'}`}
                >
                  {rushee.name}
                </h1>
                <p className="mt-[0.6cqw] text-[1.9cqw] text-on-inverse/75">
                  {rushee.major} • {rushee.year}
                </p>

                <dl className="mt-[1.8cqw] flex gap-[3cqw]">
                  {scores.map((score) => (
                    <div key={score.label} className="flex flex-col-reverse">
                      <dt className="text-[1.2cqw] text-on-inverse/75">{score.label}</dt>
                      <dd className="text-[3.2cqw] font-bold leading-tight tabular-nums">
                        {score.value}
                        <span className="text-[1.4cqw] font-normal text-on-inverse/60"> / {score.max}</span>
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-[1.8cqw] flex min-h-0 flex-1 flex-col border-t border-on-inverse/20 pt-[1.4cqw]">
                  <div className="flex items-center justify-between text-[1.2cqw] text-[var(--portal-gold-accent)]">
                    <span>What brothers said</span>
                    {screen && (
                      <span className="tabular-nums">
                        {paused && 'Paused • '}
                        {screen.comment + 1} of {(currentComments as string[]).length}
                        {screen.parts > 1 && ` (part ${screen.part + 1}/${screen.parts})`}
                      </span>
                    )}
                  </div>
                  <div className="relative mt-[1cqw] min-h-0 flex-1">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.p
                        key={screen ? screenIndex : 'status'}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -12 }}
                        transition={{ duration: 0.3 }}
                        className={`break-words ${
                          screen
                            ? screen.text.length > 160
                              ? 'text-[1.75cqw] leading-[1.45]'
                              : 'text-[2.3cqw] leading-[1.4]'
                            : 'text-[1.75cqw] text-on-inverse/60'
                        }`}
                      >
                        {screen
                          ? screen.text
                          : currentComments === undefined
                            ? 'Loading comments…'
                            : currentComments === 'error'
                              ? 'Comments could not be loaded.'
                              : 'No written comments yet.'}
                      </motion.p>
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="absolute inset-x-[5cqw] bottom-[1.8cqw] flex justify-between text-[1.05cqw] text-on-inverse/60">
            <span className={`transition-opacity duration-500 ${cursorHidden ? 'opacity-0' : ''}`}>
              ← → rushee &nbsp;•&nbsp; ↑ ↓ comment &nbsp;•&nbsp; Space pause &nbsp;•&nbsp; / search &nbsp;•&nbsp; Esc exit
            </span>
            <span className="tabular-nums">
              {index + 1} / {rushees.length}
            </span>
          </div>

          {showSearch && (
            <div
              className="absolute inset-0 flex justify-center bg-inverse-soft/80 pt-[8cqw]"
              onClick={closeSearch}
            >
              <div
                className="flex max-h-[36cqw] w-[50cqw] flex-col self-start overflow-hidden rounded-[1cqw] bg-surface text-ink"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  autoFocus
                  type="text"
                  aria-label="Search for a rushee"
                  placeholder="Search for a rushee..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && matches[0]) selectMatch(matches[0].i)
                  }}
                  className="w-full border-b border-line bg-transparent p-[1.6cqw] text-[1.8cqw] outline-none"
                />
                <div className="overflow-y-auto">
                  {matches.map(({ rushee: r, i }) => (
                    <button
                      key={r.id}
                      onClick={() => selectMatch(i)}
                      className="block w-full px-[1.6cqw] py-[0.9cqw] text-left text-[1.5cqw] hover:bg-surface-sunken"
                    >
                      {r.name} <span className="text-ink-subtle">• {r.major}</span>
                    </button>
                  ))}
                  {matches.length === 0 && (
                    <p className="p-[1.6cqw] text-[1.5cqw] text-ink-subtle">No rushee matches that name.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </MotionConfig>
  )
}
