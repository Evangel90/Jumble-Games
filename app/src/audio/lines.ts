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
  youTimeUpKept: [
    L('you.timeup.kept.1', "Time's up! Your selection is sealed, just as you left it!"),
    L('you.timeup.kept.2', "That's time! Your choice goes in exactly as it stands!"),
  ],
  youTimeUpPicked: [
    L('you.timeup.picked.1', "Time's up! You hadn't chosen, so a move has been picked for you!"),
    L('you.timeup.picked.2', "That's time, and no choice from you! One is made for you!"),
  ],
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
    C('p2.intro.co.3', 'Each row has just two safe pillars, side by side, and that pair only shifts two columns from row to row. The path itself is encrypted on-chain.'),
    C('p2.intro.co.2', "And here's the twist, Max. Every step is encrypted. We'll see who moves up a row, but never which pillar they used."),
  ],
  p2spectate: [L('p2.spectate.1', "You're watching this one. Four players, one hidden path!")],
  p2choose: [L('p2.choose.1', 'Pick your pillar! Choose wisely!'), L('p2.choose.2', 'Out into the fog! Where will they step?')],
  p2chooseAgain: [L('p2.again.1', 'Next round! Back out into the fog!'), L('p2.again.2', 'Here we go again! Pick your pillar!')],
  p2roundCo: [
    C('p2.round.co.4', 'Remember, a miss comes with a hint. Left or right. And only the player who fell gets to see it.'),
    C('p2.round.co.2', 'Nobody can copy anyone here. Every column is private.'),
    C('p2.round.co.3', 'The players only learn from their own steps. Nobody else gives anything away.'),
  ],
  p2sent: [L('p2.sent.1', "{name}'s step is in!"), L('p2.sent.2', '{name} has made a move!')],
  p2lock: [L('p2.lock.1', 'All the steps are in! Into the fog they go!'), L('p2.lock.2', "Everyone's committed! Hold your breath!")],
  p2checkCo: [
    C('p2.check.co.1', 'Right now the contract compares every encrypted column with the encrypted path. It never learns where anyone stepped.'),
    C('p2.check.co.2', 'In a moment the network decrypts just four answers. Did each player move up? Yes or no.'),
    C('p2.check.co.3', 'The columns stay secret until the very end of the game.'),
    C('p2.check.co.4', "Every column left its player's browser already encrypted. The chain is working on numbers it cannot read."),
    C('p2.check.co.5', 'The answer is being opened by a network of key holders. No single one of them could decrypt it alone.'),
    C('p2.check.co.6', 'And anyone who falls gets a private hint. Left or right. Sealed for that one player.'),
    C('p2.check.co.7', "Nothing about the path leaks here. One bit per player comes out. Moved up, or didn't."),
    C('p2.check.co.8', 'This wait is what makes it fair, Max. The check runs on-chain, in the open, on encrypted values.'),
  ],
  p2checkLead: [
    L('p2.check.1', 'Hold on to your seats!'),
    L('p2.check.2', 'The pillars are straining!'),
    L('p2.check.3', 'Nobody move! The pillars are deciding!'),
    L('p2.check.4', 'Look at that drop! You would not catch me out there!'),
    L('p2.check.5', 'The whole Dome is holding its breath!'),
    L('p2.check.6', 'Any second now! Which pillars hold?'),
  ],
  p2waitRival: [
    L('p2.wait.rival.1', "There's {name}, out on a pillar and not daring to look down!"),
    L('p2.wait.rival.2', '{name} looks calm out there. Confidence, or a very good poker face?'),
    C('p2.wait.rival.4', "Only {name} knows which pillar {name} picked. Whether it holds, nobody knows yet. Not even {name}."),
  ],
  p2youJumped: [
    C('p2.you.jumped.1', "You're out there. Your column was encrypted before it ever left your screen."),
    C('p2.you.jumped.2', "That's your step, sealed. Nobody else can see which pillar you chose."),
  ],
  p2adv: [L('p2.adv.1', '{name} finds solid ground!'), L('p2.adv.2', '{name} moves up a row!'), L('p2.adv.3', '{name} is safe! Up they go!')],
  p2miss: [L('p2.miss.1', "{name}'s pillar crumbles! The cable catches them!"), L('p2.miss.2', 'Crumble! {name} stays put!')],
  p2across: [L('p2.across.1', '{name} is ACROSS! {name} has crossed the Hidden Path!')],
  p2youNext: [L('p2.you.next', 'And now... your step!')],
  p2youAdv: [L('p2.you.adv', "Solid! You're up a row!")],
  p2youMiss: [L('p2.you.miss', "It crumbles! Hang on, the cable's got you!")],
  p2hintLeft: [C('p2.hint.left', 'Your hint is in, and only you can read it. The path is to your left.')],
  p2hintRight: [C('p2.hint.right', 'Your hint is in, and only you can read it. The path is to your right.')],
  p2youAcross: [L('p2.you.across', "YOU'RE ACROSS! What a crossing!")],
  p2results: [
    C('p2.results.co.1', 'Nobody knows which pillars the others used. Only where they are.'),
    C('p2.results.co.2', 'Every miss is a clue, but only for the player who made it.'),
    C('p2.results.co.3', 'Each fall came with a private hint. The contract worked it out on encrypted numbers, and only that player can open it.'),
  ],
  p2over: [L('p2.over.2', "That's the Hidden Path done! Two players go through to the final, the Cover Duel!")],
  p2wheel: [L('p2.wheel.1', "We have a tie for the final! It goes to the wheel!"), L('p2.wheel.2', 'Level for the last place! Bring out the wheel!')],
  p2wheelWin: [L('p2.wheel.win.1', 'It lands on {name}! {name} is in the final!'), L('p2.wheel.win.2', 'The wheel picks {name}! Through to the final!')],
  p2youWheel: [L('p2.you.wheel', "It's YOU! The wheel puts you in the final!")],
  p2tieCo: [C('p2.tie.co.2', 'More players made it than there were places left. So the last place went to the wheel, and the wheel only shows encrypted randomness drawn on-chain. Nobody could see it coming, and nobody could steer it.')],
  p2capTieCo: [C('p2.cap.tie.co.2', 'The rounds were up, with runners level on distance for the last place. So it went to the wheel, and the wheel only shows encrypted randomness drawn on-chain. Nobody could steer it.')],
  p2capCo: [C('p2.cap.co.1', 'The rounds are up. From here it goes on distance. Whoever got furthest along the path takes the open place.')],
  p2youThrough: [L('p2.you.through', "And you're in the final! Game three awaits!")],
  p2youOut: [L('p2.you.out', "So close! That's the end of the road for you.")],
  p2overCo: [C('p2.over.co.1', 'And now the path can be revealed. It was fixed from the very first step, and it never changed.')],
  // ---- Game 3: Cover Duel (D41) ----
  p3intro: [
    L('cd.intro.1', 'Welcome to the final! The Cover Duel! Three covers, three lives, and only one champion!'),
    L('cd.intro.2', "This is it, the final! Hide, aim, and fire! Three hits and you're out!"),
  ],
  p3introCo: [
    C('cd.intro.co.1', "Both finalists seal a hiding place and a shot at the same time, Max. It's encrypted on-chain, so neither can see the other's move."),
    C('cd.intro.co.2', 'Nobody can peek, and nobody can change their mind. Both moves are decrypted together, in one go.'),
  ],
  p3you: [L('cd.you.1', 'Pick a cover to hide behind, and pick one to shoot at!'), L('cd.you.2', 'Where are they hiding? Take your pick, and take your shot!')],
  p3watch: [L('cd.watch.1', 'Both finalists are choosing. Where to hide, and where to fire!'), L('cd.watch.2', 'Hide and aim! The clock is running!')],
  p3teaseCo: [
    C('cd.tease.co.1', 'That shape behind the covers is only a tease. The real hiding place is sealed until both have moved.'),
    C('cd.tease.co.2', 'One chance in three, Max. Unless you can read your opponent.'),
  ],
  p3break: [L('cd.break', 'Round five, and a cover comes down on each side! Only two places left to hide!')],
  p3breakCo: [C('cd.break.co', 'Two covers each now. Every shot is a coin flip.')],
  p3last: [L('cd.last', 'Round eight! The last round before we count the lives!')],
  p3sudden: [L('cd.sudden', 'Sudden death! The next clean hit wins the Jumble Games!')],
  p3sealed: [C('cd.sealed.1', 'Both moves are sealed. Not even the contract can read them yet.'), C('cd.sealed.2', 'Two encrypted moves, locked in. No take-backs.')],
  p3checkCo: [
    C('cd.check.co.1', "Right now the chain holds two hiding places and two shots, and it can't read any of them."),
    C('cd.check.co.2', 'They come out together, or not at all. Nobody gets to see first.'),
    C('cd.check.co.3', "A sealed move can't be withheld either. Once it's in, it will be revealed."),
  ],
  p3checkLead: [L('p3.check.lead.1', "You could hear a pin drop in here!"), L('p3.check.lead.2', 'The tension in the Dome right now!'), L('cd.check.lead.3', 'Fingers on the triggers!')],
  p3hit: [L('cd.hit.1', '{name} finds the target!'), L('cd.hit.2', 'A direct hit from {name}!')],
  p3both: [L('cd.both', "They've hit each other! Both shots land!")],
  p3miss: [L('cd.miss.1', 'Both miss! Paint all over the barricades!'), L('cd.miss.2', 'Nothing! Two shots, two covers!')],
  p3youHit: [L('cd.you.hit', 'You got them! What a shot!')],
  p3youStruck: [L('cd.you.struck', "They found you! That's a life gone!")],
  p3results: [
    C('cd.results.1', 'Every move is public now, so look for the pattern. Your opponent certainly is.'),
    C('cd.results.2', 'The lives are out in the open. The next move never is.'),
    C('cd.results.3', 'Same question every round. Where would you hide?'),
  ],
  p3knockout: [C('cd.knockout', "Three hits. That's the knockout.")],
  p3cap: [C('cd.cap', 'Eight rounds done, and it goes on lives.')],
  p3suddenWin: [C('cd.sudden.win', 'One hit, one miss. Sudden death is over.')],
  p3coin: [C('cd.coin', 'Still level after twelve rounds! The encrypted coin decides it!')],
  p3champ: [L('p3.champ', '{name} is the champion of the Jumble Games!')],
  p3youChamp: [L('p3.you.champ', 'You are the champion of the Jumble Games! What a final!')],
  p3youLose: [L('p3.you.lose', 'So close! A brilliant final, but not tonight.')],
  p3champCo: [C('cd.champ.co', 'And now every secret can be decrypted for the replay. Every floor, every path, every shot.')],
} satisfies Record<string, Line[]>

export type LineGroup = keyof typeof LINES
