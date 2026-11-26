/**
 * The commentary booth, football style: MAX (lead, play-by-play, all energy) and
 * NIA (co-commentator, explains what the encryption is doing).
 *
 * Every line has a stable key. Voice files are generated offline by
 * tools/audio/make_voice.py into /audio/vo/<key>.mp3, and /audio/vo/manifest.json maps
 * key → duration. `{name}` lines exist per contestant (`<key>.<id>`), `{n}` lines per
 * count (`<key>.n<count>`).
 */
export type Who = 'lead' | 'co'
export interface Line {
  key: string
  text: string
  who: Who
  /** Delivery: hype lines are faster and brighter. */
  hype?: boolean
}

export const SPEAKERS: Record<Who, string> = { lead: 'Max', co: 'Nia' }

const L = (key: string, text: string, hype = true): Line => ({ key, text, who: 'lead', hype })
const C = (key: string, text: string): Line => ({ key, text, who: 'co' })

export const LINES = {
  intro: [
    L('intro.1', 'Good evening, and welcome to a packed Jumble Dome! Eight players, thirty-two tiles, and trapdoors that nobody in this building can see!'),
    L('intro.2', "What a night we have in store! It's Jumble Games, round one, the Trapdoor Floor!"),
  ],
  introCo: [
    C('intro.co.1', "And that's the beauty of it, Max. The floor is encrypted on-chain. Not the players, not the producers, not even us."),
    C('intro.co.2', 'The trapdoors are drawn by encrypted randomness, right there on the chain. Nobody can peek, and nobody can rig them.'),
  ],
  choose: [
    L('choose.1', "And we're underway! Thirty seconds on the clock. Pick your tile!"),
    L('choose.2', 'Here we go! Thirty-two tiles, and some of them are deadly. Choose wisely!'),
  ],
  chooseAgain: [
    L('again.1', 'Round {n}! Same floor, fresh trapdoors. Pick your tile!'),
    L('again.2', "Here comes round {n}! Thirty seconds, and the holes aren't going anywhere!"),
  ],
  roundCo: [
    C('round.co.1', 'Careful now. A tile that held last round could have a brand new trapdoor under it.'),
    C('round.co.2', 'Those open holes are out of play. Everywhere else, the danger starts again from scratch.'),
  ],
  spectate: [L('spectate.1', "You're out of this one, but stay with us. Let's see who's left standing!")],
  firstPick: [
    L('pick.1', "Ooh, you've gone for that one! Brave, very brave!"),
    L('pick.2', "Interesting choice! Let's see if it holds!"),
  ],
  changePick: [L('repick.1', 'Oh, a change of heart!'), L('repick.2', "Second thoughts! Can't blame you!")],
  seal: [
    L('seal.1', '{name} commits!'),
    L('seal.2', 'And {name} has locked it in!'),
    L('seal.3', '{name} makes the call!'),
    L('seal.4', 'Out goes {name}!'),
  ],
  bumped: [L('bumped.1', '{name} got there first! Find another tile!')],
  tenSeconds: [L('ten.1', 'Ten seconds! Ten seconds to go! Get it locked in!')],
  lock: [
    L('lock.1', "That's it! Everybody's locked in! And the lights go... OUT!"),
    L('lock.2', "Time's up! Everybody's committed! Kill the lights!"),
  ],
  blackoutCo: [
    C('dark.co.1', "Everyone can see where everyone's standing. The secret is the floor: the chain works out who's on a trapdoor without ever seeing it."),
    C('dark.co.2', "That's fully homomorphic encryption for you. Maths on secrets, out in the open."),
    C('dark.co.3', 'And the decryption is shared across a whole network of key holders. Nobody can do it alone.'),
  ],
  blackoutLead: [
    L('dark.1', 'You could hear a pin drop in here!'),
    L('dark.2', "Somebody out there is standing on thin air, and they don't know it yet!"),
    L('dark.3', 'The tension in this stadium is unbearable!'),
    L('dark.4', 'Hearts are pounding! Come on, give us the verdict!'),
  ],
  walkout: [
    L('walk.1', 'The verdict is in! Here we go!'),
    L('walk.2', "The chain has spoken! Let's find out!"),
  ],
  survive: [L('safe.1', '{name}... SAFE!'), L('safe.2', '{name} is STILL STANDING!'), L('safe.3', '{name} survives!')],
  fall: [
    L('fall.1', 'OH! {name} IS GONE!'),
    L('fall.2', 'Down goes {name}! Straight through the floor!'),
    L('fall.3', '{name} drops into the pit!'),
  ],
  youNext: [L('you.next', "And finally... it's YOU!")],
  youSafe: [L('you.safe', "YOU'RE SAFE! WHAT A PICK! WHAT A PICK!")],
  youFall: [L('you.fall', "Oh no! You've gone through! Down the well you go!")],
  results: [
    L('results.1', "And that's the round! {n} players still standing!"),
    L('results.2', 'What a round! {n} survivors, and we go again!'),
  ],
  resultsAll: [L('results.all', 'Unbelievable! Nobody fell! Every single one of them survives!')],
  resultsCo: [
    C('results.co.1', 'And remember, those open trapdoors stay open. Next round, everyone knows where they are.'),
    C('results.co.2', "The picks were never the secret. The floor is, and most of it is still encrypted. The danger's still out there."),
  ],
  escalate: [L('escalate.1', 'Round three! And from now on, the trapdoors come in twice as fast!')],
  held: [
    L('held.1', "{name}'s on a trapdoor! It's not opening!"),
    L('held.2', '{name} is on a trapdoor! Hold on, hold on!'),
  ],
  youHeld: [L('you.held', "You're on a trapdoor! But it hasn't opened!")],
  wheel: [L('wheel.1', "Too many down! It's the wheel! Encrypted randomness decides who stays!")],
  wheelWin: [L('wheelwin.1', 'It lands on {name}! {name} stays alive!'), L('wheelwin.2', 'The wheel saves {name}!')],
  youWheel: [L('you.wheel', "It's YOU! The wheel keeps you in!")],
  wheelDrop: [L('wheeldrop.1', 'And for the rest... the doors open! Down they go!')],
  gameOver: [L('over.1', "That's the Trapdoor Floor done! Four players go through to the Hidden Path!")],
  youThrough: [L('you.through', "And you're through! On to game two!")],
  youOut: [L('you.out', "Heartbreak! That's the end of the road for you tonight.")],
  gameOverCo: [
    C('over.co.1', 'And the rest of that floor stays encrypted until the tournament is over. Nobody knows how close they came.'),
  ],
} satisfies Record<string, Line[]>

export type LineGroup = keyof typeof LINES
