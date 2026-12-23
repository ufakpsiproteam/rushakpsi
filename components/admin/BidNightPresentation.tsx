'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import RusheePhoto from '@/components/RusheePhoto'
import { resolvePhotoUrl } from '@/lib/resolvePhotoUrl'
import type { Decision, DeckComment, DeckSlide } from '@/lib/bidNightDeck'

export interface PresentationRushee {
  id: string
  name: string
  major: string
  year: string
  photo: string | null
  avgScore: number
  /** How many brothers gave a score, i.e. how many avgScore is based on. */
  scoredBy: number
  casualEvents: number
  professionalEvents: number
  professionalInterviewScore: number | null
  casualInterviewScore: number | null
  /** The rushee's own answer to why they're interested, if they applied. */
  whyInterested: string | null
  bidPublished: boolean
}

interface BidNightPresentationProps {
  /** Must not be empty. */
  slides: DeckSlide<PresentationRushee>[]
  initialIndex?: number
  hiddenCommentIds: string[]
  decisions: Record<string, Decision>
  /** Saves a decision (null clears it). Rejects if it could not be saved. */
  onDecide: (rusheeId: string, decision: Decision | null) => Promise<void>
  /** Must be referentially stable (useCallback) — results are cached per rushee. */
  loadComments: (rusheeId: string) => Promise<DeckComment[]>
  onExit: (lastSlideId: string) => void
}

// The photo renders at ~29% of the slide width. One size is shared by the
// slide and the preloader so both hit the same signed-URL cache entry.
const PHOTO_SIZE = 800

// Longer comments are split across several screens rather than shrunk or
// cut off, so everything stays readable from the back of the room.
const MAX_CHARS_PER_SCREEN = 300

// Comments this short share a screen, up to this many at a time.
const SHORT_COMMENT_CHARS = 110
const MAX_COMMENTS_PER_SCREEN = 3
// Five lines of grouped comments fit beside the photo, at about 60 characters each.
const MAX_GROUPED_LINES = 5
const lineCount = (text: string) => Math.ceil(text.length / 60)

interface Screen {
  heading: string
  /** Position within the comments, e.g. "2–4 of 6". */
  label: string
  texts: string[]
}

const DECISIONS: Record<Decision, { label: string; key: string }> = {
  bid: { label: 'Bid', key: 'b' },
  no_bid: { label: 'No bid', key: 'n' },
  later: { label: 'Come back later', key: 'l' },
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

function buildScreens(comments: DeckComment[], whyInterested: string | null): Screen[] {
  const screens: Screen[] = []

  const ownWords = splitComment(whyInterested ?? '')
  if (ownWords.length > 0) {
    screens.push({
      heading: 'In their own words',
      label: 'From their application',
      texts: [ownWords.length > 1 ? `${ownWords[0]} …` : ownWords[0]],
    })
  }

  const heading = 'What brothers said'
  let i = 0
  while (i < comments.length) {
    let end = i
    let lines = 0
    while (
      end < comments.length &&
      end - i < MAX_COMMENTS_PER_SCREEN &&
      comments[end].text.length <= SHORT_COMMENT_CHARS &&
      lines + lineCount(comments[end].text) <= MAX_GROUPED_LINES
    ) {
      lines += lineCount(comments[end].text)
      end++
    }

    if (end - i > 1) {
      screens.push({
        heading,
        label: `${i + 1}–${end} of ${comments.length}`,
        texts: comments.slice(i, end).map((c) => c.text),
      })
      i = end
    } else {
      splitComment(comments[i].text).forEach((part, p, parts) =>
        screens.push({
          heading,
          label: `${i + 1} of ${comments.length}${parts.length > 1 ? ` (part ${p + 1}/${parts.length})` : ''}`,
          texts: [part],
        })
      )
      i++
    }
  }
  return screens
}

/** Long enough to read aloud comfortably, bounded so the slide keeps moving. */
function readingTimeMs(texts: string[]): number {
  return Math.min(16000, Math.max(5000, 2500 + texts.join(' ').length * 50))
}

function formatScore(score: number | null): string {
  return score === null ? '—' : String(Number(Number(score).toFixed(1)))
}

export default function BidNightPresentation({
  slides,
  initialIndex = 0,
  hiddenCommentIds,
  decisions,
  onDecide,
  loadComments,
  onExit,
}: BidNightPresentationProps) {
  const [index, setIndex] = useState(initialIndex)
  const [screenIndex, setScreenIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const [cursorHidden, setCursorHidden] = useState(false)
  const [comments, setComments] = useState<Record<string, DeckComment[] | 'error'>>({})
  const requested = useRef(new Set<string>())
  const savingDecision = useRef(false)
  const allCommentsRef = useRef<HTMLDivElement>(null)

  const slide = slides[index]
  const rushee = slide.kind === 'rushee' ? slide.rushee : null
  const loaded = comments[slide.id]
  const decision = decisions[slide.id]

  const visibleComments = useMemo(
    () => (Array.isArray(loaded) ? loaded.filter((c) => !hiddenCommentIds.includes(c.id)) : []),
    [loaded, hiddenCommentIds]
  )
  const whyInterested = rushee?.whyInterested ?? null
  const screens = useMemo(
    () => (Array.isArray(loaded) ? buildScreens(visibleComments, whyInterested) : []),
    [loaded, visibleComments, whyInterested]
  )
  const screen = screens[screenIndex]
  const cycling = !paused && !showSearch && !showAll && screens.length > 1

  const goTo = useCallback(
    (next: number) => {
      if (next < 0 || next >= slides.length) return
      setIndex(next)
      setScreenIndex(0)
      setShowAll(false)
    },
    [slides.length]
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

  // Pressing the same decision again clears it, so a slip is easy to undo.
  const decide = useCallback(
    async (next: Decision) => {
      if (!rushee || rushee.bidPublished || savingDecision.current) return
      savingDecision.current = true
      setDecisionError(null)
      try {
        await onDecide(rushee.id, decision === next ? null : next)
      } catch (error) {
        console.error('Error saving decision:', error)
        const reason = error instanceof Error ? error.message : 'please try again.'
        setDecisionError(`Not saved for ${rushee.name}: ${reason}`)
      } finally {
        savingDecision.current = false
      }
    },
    [rushee, decision, onDecide]
  )

  const goToNextLater = useCallback(() => {
    for (let step = 1; step <= slides.length; step++) {
      const i = (index + step) % slides.length
      if (decisions[slides[i].id] === 'later') return goTo(i)
    }
  }, [index, slides, decisions, goTo])

  // Load this slide's comments plus its neighbours', and warm the
  // neighbours' photos, so moving between slides never shows a spinner.
  useEffect(() => {
    for (const i of [index, index + 1, index - 1]) {
      const target = slides[i]?.kind === 'rushee' ? slides[i].rushee : null
      if (!target || requested.current.has(target.id)) continue
      requested.current.add(target.id)

      loadComments(target.id)
        .then((result) => setComments((prev) => ({ ...prev, [target.id]: result })))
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
  }, [index, slides, loadComments])

  // Auto-advance through the comments, looping back to the first.
  useEffect(() => {
    if (!cycling || !screen) return
    const timer = setTimeout(() => stepComment(1), readingTimeMs(screen.texts))
    return () => clearTimeout(timer)
  }, [cycling, screen, stepComment])

  // PageUp/PageDown are what presentation clickers send.
  useEffect(() => {
    function scrollAll(direction: number) {
      allCommentsRef.current?.scrollBy({ top: direction * window.innerHeight * 0.3, behavior: 'smooth' })
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (showSearch) closeSearch()
        else if (showAll) setShowAll(false)
        else onExit(slide.id)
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
        End: () => goTo(slides.length - 1),
        ArrowDown: () => (showAll ? scrollAll(1) : stepComment(1)),
        ArrowUp: () => (showAll ? scrollAll(-1) : stepComment(-1)),
        ' ': () => setPaused((p) => !p),
        a: () => rushee && setShowAll((open) => !open),
        r: goToNextLater,
        [DECISIONS.bid.key]: () => decide('bid'),
        [DECISIONS.no_bid.key]: () => decide('no_bid'),
        [DECISIONS.later.key]: () => decide('later'),
      }
      // A held-down key must not toggle a decision on and off.
      const action = e.key.length === 1 && e.repeat ? undefined : actions[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [index, slide.id, rushee, slides.length, showSearch, showAll, goTo, goToNextLater, stepComment, decide, closeSearch, onExit])

  // The browser handles Esc itself in full screen and never sends the
  // keypress, so leaving full screen is what ends the presentation.
  useEffect(() => {
    function handleFullscreenChange() {
      if (!document.fullscreenElement) onExit(slide.id)
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [slide.id, onExit])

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

  const matches = slides
    .map((s, i) => ({
      i,
      id: s.id,
      title: s.kind === 'rushee' ? s.rushee.name : s.title,
      detail: s.kind === 'rushee' ? s.rushee.major : 'Custom slide',
    }))
    .filter((match) => match.title.toLowerCase().includes(query.trim().toLowerCase()))

  function selectMatch(i: number) {
    goTo(i)
    closeSearch()
  }

  const laterCount = slides.filter((s) => decisions[s.id] === 'later').length
  const decisionLabel = rushee?.bidPublished ? 'Bid published' : decision && DECISIONS[decision].label

  const stats = rushee
    ? [
        {
          label: `Overall, from ${rushee.scoredBy} evaluation${rushee.scoredBy === 1 ? '' : 's'}`,
          value: rushee.scoredBy > 0 ? formatScore(rushee.avgScore) : '—',
          suffix: ' / 5',
        },
        { label: 'Professional interview', value: formatScore(rushee.professionalInterviewScore), suffix: ' / 20' },
        { label: 'Casual interview', value: formatScore(rushee.casualInterviewScore), suffix: ' / 10' },
        {
          label: `${rushee.casualEvents} casual • ${rushee.professionalEvents} professional`,
          value: String(rushee.casualEvents + rushee.professionalEvents),
          suffix: rushee.casualEvents + rushee.professionalEvents === 1 ? ' event' : ' events',
        },
      ]
    : []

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
              key={slide.id}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -40 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 flex items-center gap-[4cqw] px-[5cqw] pt-[3cqw] pb-[6cqw]"
            >
              {rushee ? (
                <>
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

                    <dl className="mt-[1.8cqw] flex justify-between gap-[1.5cqw]">
                      {stats.map((score) => (
                        <div key={score.label} className="flex flex-col-reverse whitespace-nowrap">
                          <dt className="text-[1.15cqw] text-on-inverse/75">{score.label}</dt>
                          <dd className="text-[3.2cqw] font-bold leading-tight tabular-nums">
                            {score.value}
                            <span className="text-[1.4cqw] font-normal text-on-inverse/60">{score.suffix}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>

                    <div className="relative mt-[1.8cqw] flex min-h-0 flex-1 flex-col border-t border-on-inverse/20 pt-[1.4cqw]">
                      {/* Fills along the divider until the next comment. */}
                      {cycling && screen && (
                        <motion.div
                          key={screenIndex}
                          aria-hidden="true"
                          initial={{ width: '0%' }}
                          animate={{ width: '100%' }}
                          transition={{ duration: readingTimeMs(screen.texts) / 1000, ease: 'linear' }}
                          className="absolute left-0 top-[-0.15cqw] h-[0.3cqw] bg-[var(--portal-gold-accent)]"
                        />
                      )}
                      <div className="flex items-center justify-between text-[1.2cqw] text-[var(--portal-gold-accent)]">
                        <span>{screen?.heading ?? 'What brothers said'}</span>
                        {screen && (
                          <span className="tabular-nums">
                            {paused && 'Paused • '}
                            {screen.label}
                          </span>
                        )}
                      </div>
                      <div className="relative mt-[1cqw] min-h-0 flex-1">
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.div
                            key={screen ? screenIndex : 'status'}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -12 }}
                            transition={{ duration: 0.3 }}
                            className={`space-y-[0.8cqw] break-words ${
                              screen
                                ? screen.texts.length > 1
                                  ? 'text-[1.65cqw] leading-[1.35]'
                                  : screen.texts[0].length > 160
                                    ? 'text-[1.75cqw] leading-[1.45]'
                                    : 'text-[2.3cqw] leading-[1.4]'
                                : 'text-[1.75cqw] text-on-inverse/60'
                            }`}
                          >
                            {screen ? (
                              screen.texts.map((text, i) => (
                                <p
                                  key={i}
                                  className={screen.texts.length > 1 ? 'border-l-[0.2cqw] border-on-inverse/30 pl-[1cqw]' : ''}
                                >
                                  {text}
                                </p>
                              ))
                            ) : (
                              <p>
                                {loaded === undefined
                                  ? 'Loading comments…'
                                  : loaded === 'error'
                                    ? 'Comments could not be loaded.'
                                    : 'No written comments yet.'}
                              </p>
                            )}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                slide.kind === 'custom' && (
                  <div className="flex w-full flex-col items-center gap-[2cqw] text-center">
                    <h1 className="line-clamp-3 break-words text-[6cqw] leading-[1.15]">{slide.title}</h1>
                    {slide.body && (
                      <>
                        <div className="h-[0.25cqw] w-[10cqw] bg-[var(--portal-gold-accent)]" />
                        <p className="line-clamp-[8] max-w-[70cqw] whitespace-pre-line break-words text-[2.3cqw] leading-[1.5] text-on-inverse/85">
                          {slide.body}
                        </p>
                      </>
                    )}
                  </div>
                )
              )}
            </motion.div>
          </AnimatePresence>

          <div role="status" className="absolute right-[5cqw] top-[2cqw] flex items-center gap-[1.5cqw] text-[1.3cqw]">
            {decisionError && <span className="max-w-[60cqw]">{decisionError}</span>}
            {decisionLabel && (
              <span className="rounded-full border-[0.15cqw] border-[var(--portal-gold-accent)] px-[1.4cqw] py-[0.4cqw] font-semibold text-[var(--portal-gold-accent)]">
                {decisionLabel}
              </span>
            )}
          </div>

          <div className="absolute inset-x-[5cqw] bottom-[1.4cqw] flex items-end justify-between text-[1.05cqw] leading-[1.6] text-on-inverse/60">
            <span className={`transition-opacity duration-500 ${cursorHidden ? 'opacity-0' : ''}`}>
              ← → slide &nbsp;•&nbsp; ↑ ↓ comment &nbsp;•&nbsp; Space pause &nbsp;•&nbsp; A all comments &nbsp;•&nbsp; / search &nbsp;•&nbsp; Esc exit
              <br />
              B bid &nbsp;•&nbsp; N no bid &nbsp;•&nbsp; L come back later &nbsp;•&nbsp; R next to come back to
            </span>
            <span className="tabular-nums">
              {laterCount > 0 && `${laterCount} to come back to • `}
              {index + 1} / {slides.length}
            </span>
          </div>

          {showAll && rushee && (
            <div className="absolute inset-0 flex flex-col bg-inverse-soft px-[8cqw] pb-[3cqw] pt-[3cqw]">
              <div className="flex items-baseline justify-between border-b border-on-inverse/20 pb-[1.2cqw]">
                <h2 className="text-[2.8cqw]">
                  {rushee.name}: all comments ({visibleComments.length})
                </h2>
                <span className="text-[1.2cqw] text-on-inverse/60">↑ ↓ scroll &nbsp;•&nbsp; A close</span>
              </div>
              <div ref={allCommentsRef} className="min-h-0 flex-1 space-y-[1.4cqw] overflow-y-auto py-[1.6cqw]">
                {visibleComments.map((comment) => (
                  <p
                    key={comment.id}
                    className="whitespace-pre-line break-words border-l-[0.2cqw] border-[var(--portal-gold-accent)] pl-[1.4cqw] text-[1.7cqw] leading-[1.45]"
                  >
                    {comment.text}
                  </p>
                ))}
                {visibleComments.length === 0 && (
                  <p className="text-[1.7cqw] text-on-inverse/60">
                    {loaded === undefined
                      ? 'Loading comments…'
                      : loaded === 'error'
                        ? 'Comments could not be loaded.'
                        : 'No written comments yet.'}
                  </p>
                )}
              </div>
            </div>
          )}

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
                  {matches.map((match) => (
                    <button
                      key={match.id}
                      onClick={() => selectMatch(match.i)}
                      className="block w-full px-[1.6cqw] py-[0.9cqw] text-left text-[1.5cqw] hover:bg-surface-sunken"
                    >
                      {match.title} <span className="text-ink-subtle">• {match.detail}</span>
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
