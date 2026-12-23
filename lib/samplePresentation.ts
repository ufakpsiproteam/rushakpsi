import type { PresentationRushee } from '@/components/admin/BidNightPresentation'

/**
 * Made-up rushees and comments for rehearsing the bid-night presentation
 * on localhost. Nothing here is read from or written to the database, so
 * nobody's real invite/bid decision has to change just to test the slides.
 * Only offered in development — see app/admin/slides/page.tsx.
 */
type SampleRushee = PresentationRushee & { comments: string[] }

const SAMPLE_RUSHEES: SampleRushee[] = [
  {
    id: 'sample-1',
    name: 'Sample Avery',
    major: 'Finance',
    year: 'Sophomore',
    photo: null,
    avgScore: 4.6,
    evaluations: 6,
    professionalInterviewScore: 17.5,
    casualInterviewScore: 9,
    comments: [
      'Introduced themselves to everyone at the table and remembered names later that night.',
      'Really strong communicator. Explained a class project clearly to people outside the major.',
      'Asked what brothers actually get out of the professional program instead of just asking about parties.',
      'Easy to talk to and funny.',
      'Seemed a little nervous at the first event but was much more comfortable by the second.',
      'Would be a great fit for the case competition team.',
    ],
  },
  {
    id: 'sample-2',
    name: 'Sample Jordan',
    major: 'Marketing',
    year: 'Freshman',
    photo: null,
    avgScore: 4.1,
    evaluations: 5,
    professionalInterviewScore: 15,
    casualInterviewScore: 8.5,
    comments: [
      'Lots of energy, and pulled quieter people into the conversation.',
      'Already runs social media for another club and had real numbers to share about it.',
      'I would like to see more follow-through. They said they would email me and never did.',
      'Great attitude and very coachable.',
      'Knew about our service events and asked how to help with the next one.',
    ],
  },
  {
    // One long comment, to show how it splits across several screens.
    id: 'sample-3',
    name: 'Sample Riley',
    major: 'Industrial and Systems Engineering',
    year: 'Junior',
    photo: null,
    avgScore: 3.8,
    evaluations: 4,
    professionalInterviewScore: 18,
    casualInterviewScore: 6.5,
    comments: [
      'We talked for about twenty minutes at the professional event. They walked me through an internship where they rebuilt a scheduling process, and were honest about what went wrong the first time. When I asked what they would do differently, they had a thoughtful answer about getting feedback sooner. They were quieter in the bigger group, but one on one they were engaged and asked good follow-up questions. I think they would grow a lot here and bring a perspective we do not have much of right now.',
      'Very prepared for the professional interview.',
      'Hard to get to know in a group setting. I would want another conversation first.',
      'Offered to help clean up after the event without being asked.',
    ],
  },
  {
    id: 'sample-4',
    name: 'Sample Morgan Longlastname-Hyphenated',
    major: 'Accounting',
    year: 'Sophomore',
    photo: null,
    avgScore: 3.2,
    evaluations: 3,
    professionalInterviewScore: 12.5,
    casualInterviewScore: null,
    comments: [
      'Friendly, but spent most of the event with people they already knew.',
      'Interested in accounting recruiting and asked good questions about it.',
      'Had to leave early, so I did not get much time with them.',
    ],
  },
  {
    // A single comment stays on screen and does not cycle.
    id: 'sample-5',
    name: 'Sample Casey',
    major: 'Economics',
    year: 'Freshman',
    photo: null,
    avgScore: 4,
    evaluations: 1,
    professionalInterviewScore: 14,
    casualInterviewScore: 7,
    comments: ['Kind and genuine. I hope more brothers get the chance to meet them.'],
  },
  {
    id: 'sample-6',
    name: 'Sample Taylor',
    major: 'Undeclared',
    year: 'Freshman',
    photo: null,
    avgScore: 0,
    evaluations: 0,
    professionalInterviewScore: null,
    casualInterviewScore: null,
    comments: [],
  },
]

export const samplePresentationRushees: PresentationRushee[] = SAMPLE_RUSHEES

export async function loadSampleComments(rusheeId: string): Promise<string[]> {
  return SAMPLE_RUSHEES.find((r) => r.id === rusheeId)?.comments ?? []
}
