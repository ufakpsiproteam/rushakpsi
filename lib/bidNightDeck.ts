import { supabase } from '@/lib/supabase'

export interface CustomSlide {
  id: string
  title: string
  body: string
}

/** A brother's written comment. `id` is the evaluation it came from. */
export interface DeckComment {
  id: string
  text: string
}

export type Decision = 'bid' | 'no_bid' | 'later'

export interface DeckSettings {
  slideOrder: string[]
  hiddenRusheeIds: string[]
  hiddenCommentIds: string[]
  customSlides: CustomSlide[]
}

export interface DeckState {
  settings: DeckSettings
  decisions: Record<string, Decision>
}

export type DeckSlide<R> = { kind: 'rushee'; id: string; rushee: R } | ({ kind: 'custom' } & CustomSlide)

export const EMPTY_DECK: DeckState = {
  settings: { slideOrder: [], hiddenRusheeIds: [], hiddenCommentIds: [], customSlides: [] },
  decisions: {},
}

/** Every slide in presenting order, hidden rushees included. Slides with no saved position go last. */
export function orderSlides<R extends { id: string }>(rushees: R[], settings: DeckSettings): DeckSlide<R>[] {
  const position = new Map(settings.slideOrder.map((id, i) => [id, i]))
  const slides: DeckSlide<R>[] = [
    ...settings.customSlides.map((slide) => ({ kind: 'custom' as const, ...slide })),
    ...rushees.map((rushee) => ({ kind: 'rushee' as const, id: rushee.id, rushee })),
  ]
  const at = (id: string) => position.get(id) ?? Number.MAX_SAFE_INTEGER
  return slides.sort((a, b) => at(a.id) - at(b.id))
}

export function visibleSlides<R extends { id: string }>(rushees: R[], settings: DeckSettings): DeckSlide<R>[] {
  const hidden = new Set(settings.hiddenRusheeIds)
  return orderSlides(rushees, settings).filter((slide) => !hidden.has(slide.id))
}

/** True when bid_night_deck hasn't been created yet (its migration hasn't been run). */
function isMissingTable(error: any): boolean {
  return error?.code === 'PGRST205' || error?.code === '42P01'
}

function deckError(error: any): Error {
  return new Error(
    isMissingTable(error)
      ? 'this needs a database update that has not been run yet (20261223_create_bid_night_deck.sql).'
      : error?.message || 'please try again.'
  )
}

/**
 * Throws on any failure except the table not existing yet: presenting with
 * settings that silently failed to load would show comments an admin hid.
 */
export async function loadDeck(): Promise<DeckState> {
  const [deck, staged] = await Promise.all([
    (supabase as any).from('bid_night_deck').select('*').maybeSingle(),
    (supabase as any).from('rushee_standing_staging').select('rushee_id, staged_bid_status'),
  ])
  if (deck.error && !isMissingTable(deck.error)) throw deck.error
  if (staged.error) throw staged.error

  const decisions: Record<string, Decision> = {}
  for (const id of deck.data?.later_rushee_ids ?? []) decisions[id] = 'later'
  for (const row of staged.data ?? []) {
    if (row.staged_bid_status !== null) decisions[row.rushee_id] = row.staged_bid_status ? 'bid' : 'no_bid'
  }

  return {
    settings: {
      slideOrder: deck.data?.slide_order ?? [],
      hiddenRusheeIds: deck.data?.hidden_rushee_ids ?? [],
      hiddenCommentIds: deck.data?.hidden_evaluation_ids ?? [],
      customSlides: deck.data?.custom_slides ?? [],
    },
    decisions,
  }
}

async function upsertDeck(columns: Record<string, unknown>) {
  const { error } = await (supabase as any)
    .from('bid_night_deck')
    .upsert({ id: true, ...columns, updated_at: new Date().toISOString() }, { onConflict: 'id' })
  if (error) throw deckError(error)
}

export async function saveDeckSettings(settings: DeckSettings) {
  await upsertDeck({
    slide_order: settings.slideOrder,
    hidden_rushee_ids: settings.hiddenRusheeIds,
    hidden_evaluation_ids: settings.hiddenCommentIds,
    custom_slides: settings.customSlides,
  })
}

/**
 * Bid / No bid are staged exactly as the Rushees page stages them, so
 * nothing reaches a rushee until an admin publishes from there.
 */
export async function saveDecision(
  rusheeId: string,
  decision: Decision | null,
  previous: Record<string, Decision>
) {
  // First, so a missing table can't leave a bid cleared but "later" unsaved.
  if (decision === 'later' || previous[rusheeId] === 'later') {
    const later = Object.keys(previous).filter((id) => previous[id] === 'later' && id !== rusheeId)
    await upsertDeck({ later_rushee_ids: decision === 'later' ? [...later, rusheeId] : later })
  }

  const { data: { user } } = await supabase.auth.getUser()
  const staged = decision === 'bid' ? true : decision === 'no_bid' ? false : null
  const { error } = await (supabase as any).from('rushee_standing_staging').upsert(
    {
      rushee_id: rusheeId,
      staged_bid_status: staged,
      staged_bid_status_by: staged === null ? null : user?.id ?? null,
      staged_bid_status_at: staged === null ? null : new Date().toISOString(),
    },
    { onConflict: 'rushee_id' }
  )
  if (error) throw error
}
