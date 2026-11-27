/**
 * Contestant cards for the select screen. All fictional (docs/CASTING.md). Stats are flavour
 * only: every seat plays by exactly the same rules.
 */
export interface Bio {
  age: number
  job: string
  line: string
  stats: [string, number][]
}

export const BIOS: Record<string, Bio> = {
  dami: { age: 28, job: 'Sprinter', line: 'First instinct, full speed.', stats: [['Nerve', 4], ['Luck', 3], ['Focus', 3]] },
  rosa: { age: 35, job: 'Paramedic', line: "I don't panic. I plan.", stats: [['Nerve', 5], ['Luck', 2], ['Focus', 4]] },
  kenji: { age: 22, job: 'Puzzle streamer', line: 'Everything is a pattern.', stats: [['Nerve', 2], ['Luck', 3], ['Focus', 5]] },
  aisha: { age: 25, job: 'Architecture student', line: 'Read the floor, not the crowd.', stats: [['Nerve', 3], ['Luck', 3], ['Focus', 5]] },
  bjorn: { age: 45, job: 'Ferry captain', line: 'Steady hands win long games.', stats: [['Nerve', 5], ['Luck', 2], ['Focus', 3]] },
  priya: { age: 32, job: 'Chess coach', line: 'Three moves ahead, always.', stats: [['Nerve', 3], ['Luck', 2], ['Focus', 5]] },
  marcus: { age: 55, job: 'Retired teacher', line: "I've seen every trick in the book.", stats: [['Nerve', 4], ['Luck', 4], ['Focus', 3]] },
  lena: { age: 22, job: 'Gymnast', line: 'Light feet, no fear.', stats: [['Nerve', 4], ['Luck', 4], ['Focus', 2]] },
}
