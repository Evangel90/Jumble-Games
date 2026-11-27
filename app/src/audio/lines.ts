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
  escalate: [L('escalate.1', 'Round three! From now on, twice as many new trapdoors open up every round!')],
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
  // ---- Game 2: Hidden Path ------------------------------------------------------------
  p2intro: [
    L('p2.intro.1', 'Welcome to game two, the Hidden Path! Four players, five rows of pillars, and a path that nobody can see!'),
    L('p2.intro.2', 'The floor is gone! In its place, the Hidden Path! Pillars, fog, and one safe way across!'),
  ],
  p2introCo: [
    C('p2.intro.co.1', 'Each row has three safe pillars side by side, and that band only shifts two columns from row to row. The path itself is encrypted on-chain.'),
    C('p2.intro.co.2', "And here's the twist, Max. Every step is encrypted. We'll see who moves up a row, but never which pillar they used."),
  ],
  p2spectate: [L('p2.spectate.1', "You're watching this one. Four players, one hidden path!")],
  p2choose: [L('p2.choose.1', 'Pick your pillar! Choose wisely!'), L('p2.choose.2', 'Out into the fog! Where will they step?')],
  p2chooseAgain: [L('p2.again.1', 'Next round! Back out into the fog!'), L('p2.again.2', 'Here we go again! Pick your pillar!')],
  p2roundCo: [
    C('p2.round.co.1', "Remember, a miss tells you where the band isn't. That's information."),
    C('p2.round.co.2', 'Nobody can copy anyone here. Every column is private.'),
    C('p2.round.co.3', 'The players only learn from their own steps. Nobody else gives anything away.'),
  ],
  p2sent: [L('p2.sent.1', "{name}'s step is in!"), L('p2.sent.2', '{name} has made a move!')],
  p2scan: [L('p2.scan.1', '{name} uses the scan! A private look at one pillar!')],
  p2youScan: [L('p2.you.scan', "You're scanning! Only you will see the answer!")],
  p2scanSafe: [C('p2.scan.safe', "That pillar's safe. And only you know it.")],
  p2scanBad: [C('p2.scan.bad', 'Not that one! Good thing you looked first.')],
  p2lock: [L('p2.lock.1', 'All the steps are in! Into the fog they go!'), L('p2.lock.2', "Everyone's committed! Hold your breath!")],
  p2checkCo: [
    C('p2.check.co.1', 'Right now the contract compares every encrypted column with the encrypted path. It never learns where anyone stepped.'),
    C('p2.check.co.2', 'In a moment the network decrypts just four answers. Did each player move up? Yes or no.'),
    C('p2.check.co.3', 'The columns stay secret until the very end of the game.'),
  ],
  p2checkLead: [L('p2.check.1', 'Hold on to your seats!'), L('p2.check.2', 'The pillars are straining!')],
  p2adv: [L('p2.adv.1', '{name} finds solid ground!'), L('p2.adv.2', '{name} moves up a row!'), L('p2.adv.3', '{name} is safe! Up they go!')],
  p2miss: [L('p2.miss.1', "{name}'s pillar crumbles! The cable catches them!"), L('p2.miss.2', 'Crumble! {name} stays put!')],
  p2across: [L('p2.across.1', '{name} is ACROSS! {name} has crossed the Hidden Path!')],
  p2youNext: [L('p2.you.next', 'And now... your step!')],
  p2youAdv: [L('p2.you.adv', "Solid! You're up a row!")],
  p2youMiss: [L('p2.you.miss', "It crumbles! Hang on, the cable's got you!")],
  p2youAcross: [L('p2.you.across', "YOU'RE ACROSS! What a crossing!")],
  p2results: [
    C('p2.results.co.1', 'Nobody knows which pillars the others used. Only where they are.'),
    C('p2.results.co.2', 'Every miss is a clue, but only for the player who made it.'),
  ],
  p2over: [L('p2.over.1', "That's the Hidden Path done! Two players go through to the final, the Marbles Duel!")],
  p2youThrough: [L('p2.you.through', "And you're in the final! Game three awaits!")],
  p2youOut: [L('p2.you.out', "So close! That's the end of the road for you.")],
  p2overCo: [C('p2.over.co.1', 'And now the path can be revealed. It was fixed from the very first step, and it never changed.')],
  // ---- Game 3: Marbles Duel ----
  p3intro: [
    L('p3.intro.1', "Welcome to the final! The Marbles Duel! Two players, twenty marbles, and only one champion!"),
    L('p3.intro.2', "This is it, the final! Ten marbles each, six rounds, odd or even!"),
  ],
  p3introCo: [
    C('p3.intro.co.1', "Each pouch is encrypted on-chain, Max. The players can see their own, and nobody in this building sees either."),
    C('p3.intro.co.2', "Here's the twist: the hidden count and the call are both sealed. The contract checks odd or even without ever looking."),
  ],
  p3youHide: [L('p3.you.hide.1', 'Your turn to hide! How many marbles go in the vault?'), L('p3.you.hide.2', "You're hiding this round. Big or small? Your call!")],
  p3youCall: [L('p3.you.call.1', 'Odd or even? Make the call!'), L('p3.you.call.2', "You're calling this round. Read your opponent! Odd or even?")],
  p3hide: [L('p3.hide.1', '{name} is hiding the marbles this round.'), L('p3.hide.2', '{name} has the vault. How many will go in?')],
  p3hideCo: [
    C('p3.hide.co.1', 'Remember, if the call is right, the caller takes everything in the vault. If it is wrong, the caller pays that many.'),
    C('p3.hide.co.2', 'Hide a lot and you risk a lot. Hide a little and you win a little.'),
  ],
  p3last: [L('p3.last', 'Final round! Everything comes down to this!')],
  p3sealed: [C('p3.sealed.1', 'Both moves are sealed. The contract compares them without ever seeing them.'), C('p3.sealed.2', 'Two encrypted inputs, one encrypted answer.')],
  p3checkCo: [
    C('p3.check.co.1', 'Right now the chain is working out the parity of a number it cannot read.'),
    C('p3.check.co.2', 'Only one thing comes out of this: right, or wrong. The count stays secret.'),
    C('p3.check.co.3', 'Even the marbles that change hands are moved inside the encryption.'),
  ],
  p3checkLead: [L('p3.check.lead.1', "You could hear a pin drop in here!"), L('p3.check.lead.2', 'The tension in the Dome right now!'), L('p3.check.lead.3', 'Come on!')],
  p3right: [L('p3.right.1', '{name} calls it right!'), L('p3.right.2', 'Right call from {name}! They take the vault!')],
  p3wrong: [L('p3.wrong.1', 'Wrong call from {name}!'), L('p3.wrong.2', "{name} guessed wrong, and that's going to cost them!")],
  p3youRight: [L('p3.you.right', 'You called it! The vault is yours!')],
  p3youWrong: [L('p3.you.wrong', "Wrong call! You'll have to pay up!")],
  p3youFooled: [L('p3.you.fooled', 'They guessed wrong! You keep your marbles and take theirs!')],
  p3youCaught: [L('p3.you.caught', 'They read you! Those marbles are gone!')],
  p3results: [
    C('p3.results.1', "Only the two finalists know the score. Up here, all we've seen is right or wrong."),
    C('p3.results.2', 'Each finalist decrypts their own pouch, privately. The crowd stays in the dark.'),
    C('p3.results.3', 'Marbles only change hands, so each finalist can work out the other pouch. Nobody else can.'),
  ],
  p3empty: [C('p3.empty', "A pouch is empty! The contract checked it, and revealed only that it's over.")],
  p3cap: [C('p3.cap', 'Six rounds done. The contract compares both pouches in secret, and reveals only the winner.')],
  p3coin: [C('p3.coin', 'Dead level! Ten each! The encrypted coin decides it!')],
  p3champ: [L('p3.champ', '{name} is the champion of the Jumble Games!')],
  p3youChamp: [L('p3.you.champ', 'You are the champion of the Jumble Games! What a final!')],
  p3youLose: [L('p3.you.lose', 'So close! A brilliant final, but not tonight.')],
  p3champCo: [C('p3.champ.co', 'And now every secret can be decrypted for the replay. Every floor, every path, every pouch.')],
} satisfies Record<string, Line[]>

export type LineGroup = keyof typeof LINES
