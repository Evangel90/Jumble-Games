# Jumble Games: commentary script

The commentary is a football-style two-person booth:
- **Max** (lead): play-by-play, all energy.
- **Nia** (co-commentator): explains what the encryption is doing.

The voices are **generated** with Kokoro, an open-source text-to-speech model (Apache-2.0), by `tools/audio/make_voice.py`. The demo video's narration is a real person (see the brief). Players can switch the commentary voice off with **V**; captions stay on.

There are 380 lines in total. This file is generated from `app/src/audio/lines.ts`.

| Who | Key | Line |
|---|---|---|
| Max | `intro.1` | Good evening, and welcome to a packed Jumble Dome! Eight players, thirty-two tiles, and trapdoors that nobody in this building can see! |
| Max | `intro.2` | What a night we have in store! It's Jumble Games, round one, the Trapdoor Floor! |
| Nia | `intro.co.1` | And that's the beauty of it, Max. The floor is encrypted on-chain. Not the players, not the producers, not even us. |
| Nia | `intro.co.2` | The trapdoors are drawn by encrypted randomness, right there on the chain. Nobody can peek, and nobody can rig them. |
| Max | `choose.1` | And we're underway! Thirty seconds on the clock. Pick your tile! |
| Max | `choose.2` | Here we go! Thirty-two tiles, and some of them are deadly. Choose wisely! |
| Max | `again.1.n1` | Round One! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.1.n2` | Round Two! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.1.n3` | Round Three! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.1.n4` | Round Four! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.1.n5` | Round Five! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.1.n6` | Round Six! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.1.n7` | Round Seven! Same floor, fresh trapdoors. Pick your tile! |
| Max | `again.2.n1` | Here comes round One! Thirty seconds, and the holes aren't going anywhere! |
| Max | `again.2.n2` | Here comes round Two! Thirty seconds, and the holes aren't going anywhere! |
| Max | `again.2.n3` | Here comes round Three! Thirty seconds, and the holes aren't going anywhere! |
| Max | `again.2.n4` | Here comes round Four! Thirty seconds, and the holes aren't going anywhere! |
| Max | `again.2.n5` | Here comes round Five! Thirty seconds, and the holes aren't going anywhere! |
| Max | `again.2.n6` | Here comes round Six! Thirty seconds, and the holes aren't going anywhere! |
| Max | `again.2.n7` | Here comes round Seven! Thirty seconds, and the holes aren't going anywhere! |
| Nia | `round.co.1` | Careful now. A tile that held last round could have a brand new trapdoor under it. |
| Nia | `round.co.2` | Those open holes are out of play. Everywhere else, the danger starts again from scratch. |
| Max | `spectate.1` | You're out of this one, but stay with us. Let's see who's left standing! |
| Max | `pick.1` | Ooh, you've gone for that one! Brave, very brave! |
| Max | `pick.2` | Interesting choice! Let's see if it holds! |
| Max | `repick.1` | Oh, a change of heart! |
| Max | `repick.2` | Second thoughts! Can't blame you! |
| Max | `seal.1.dami` | Dami commits! |
| Max | `seal.1.rosa` | Rosa commits! |
| Max | `seal.1.kenji` | Kenji commits! |
| Max | `seal.1.aisha` | Aisha commits! |
| Max | `seal.1.bjorn` | Bjorn commits! |
| Max | `seal.1.priya` | Priya commits! |
| Max | `seal.1.marcus` | Marcus commits! |
| Max | `seal.1.lena` | Lena commits! |
| Max | `seal.2.dami` | And Dami has locked it in! |
| Max | `seal.2.rosa` | And Rosa has locked it in! |
| Max | `seal.2.kenji` | And Kenji has locked it in! |
| Max | `seal.2.aisha` | And Aisha has locked it in! |
| Max | `seal.2.bjorn` | And Bjorn has locked it in! |
| Max | `seal.2.priya` | And Priya has locked it in! |
| Max | `seal.2.marcus` | And Marcus has locked it in! |
| Max | `seal.2.lena` | And Lena has locked it in! |
| Max | `seal.3.dami` | Dami makes the call! |
| Max | `seal.3.rosa` | Rosa makes the call! |
| Max | `seal.3.kenji` | Kenji makes the call! |
| Max | `seal.3.aisha` | Aisha makes the call! |
| Max | `seal.3.bjorn` | Bjorn makes the call! |
| Max | `seal.3.priya` | Priya makes the call! |
| Max | `seal.3.marcus` | Marcus makes the call! |
| Max | `seal.3.lena` | Lena makes the call! |
| Max | `seal.4.dami` | Out goes Dami! |
| Max | `seal.4.rosa` | Out goes Rosa! |
| Max | `seal.4.kenji` | Out goes Kenji! |
| Max | `seal.4.aisha` | Out goes Aisha! |
| Max | `seal.4.bjorn` | Out goes Bjorn! |
| Max | `seal.4.priya` | Out goes Priya! |
| Max | `seal.4.marcus` | Out goes Marcus! |
| Max | `seal.4.lena` | Out goes Lena! |
| Max | `bumped.1.dami` | Dami got there first! Find another tile! |
| Max | `bumped.1.rosa` | Rosa got there first! Find another tile! |
| Max | `bumped.1.kenji` | Kenji got there first! Find another tile! |
| Max | `bumped.1.aisha` | Aisha got there first! Find another tile! |
| Max | `bumped.1.bjorn` | Bjorn got there first! Find another tile! |
| Max | `bumped.1.priya` | Priya got there first! Find another tile! |
| Max | `bumped.1.marcus` | Marcus got there first! Find another tile! |
| Max | `bumped.1.lena` | Lena got there first! Find another tile! |
| Max | `ten.1` | Ten seconds! Ten seconds to go! Get it locked in! |
| Max | `lock.1` | That's it! Everybody's locked in! And the lights go... OUT! |
| Max | `lock.2` | Time's up! Everybody's committed! Kill the lights! |
| Nia | `dark.co.1` | Everyone can see where everyone's standing. The secret is the floor: the chain works out who's on a trapdoor without ever seeing it. |
| Nia | `dark.co.2` | That's fully homomorphic encryption for you. Maths on secrets, out in the open. |
| Nia | `dark.co.3` | And the decryption is shared across a whole network of key holders. Nobody can do it alone. |
| Max | `dark.1` | You could hear a pin drop in here! |
| Max | `dark.2` | Somebody out there is standing on thin air, and they don't know it yet! |
| Max | `dark.3` | The tension in this stadium is unbearable! |
| Max | `dark.4` | Hearts are pounding! Come on, give us the verdict! |
| Max | `walk.1` | The verdict is in! Here we go! |
| Max | `walk.2` | The chain has spoken! Let's find out! |
| Max | `safe.1.dami` | Dami... SAFE! |
| Max | `safe.1.rosa` | Rosa... SAFE! |
| Max | `safe.1.kenji` | Kenji... SAFE! |
| Max | `safe.1.aisha` | Aisha... SAFE! |
| Max | `safe.1.bjorn` | Bjorn... SAFE! |
| Max | `safe.1.priya` | Priya... SAFE! |
| Max | `safe.1.marcus` | Marcus... SAFE! |
| Max | `safe.1.lena` | Lena... SAFE! |
| Max | `safe.2.dami` | Dami is STILL STANDING! |
| Max | `safe.2.rosa` | Rosa is STILL STANDING! |
| Max | `safe.2.kenji` | Kenji is STILL STANDING! |
| Max | `safe.2.aisha` | Aisha is STILL STANDING! |
| Max | `safe.2.bjorn` | Bjorn is STILL STANDING! |
| Max | `safe.2.priya` | Priya is STILL STANDING! |
| Max | `safe.2.marcus` | Marcus is STILL STANDING! |
| Max | `safe.2.lena` | Lena is STILL STANDING! |
| Max | `safe.3.dami` | Dami survives! |
| Max | `safe.3.rosa` | Rosa survives! |
| Max | `safe.3.kenji` | Kenji survives! |
| Max | `safe.3.aisha` | Aisha survives! |
| Max | `safe.3.bjorn` | Bjorn survives! |
| Max | `safe.3.priya` | Priya survives! |
| Max | `safe.3.marcus` | Marcus survives! |
| Max | `safe.3.lena` | Lena survives! |
| Max | `fall.1.dami` | OH! Dami IS GONE! |
| Max | `fall.1.rosa` | OH! Rosa IS GONE! |
| Max | `fall.1.kenji` | OH! Kenji IS GONE! |
| Max | `fall.1.aisha` | OH! Aisha IS GONE! |
| Max | `fall.1.bjorn` | OH! Bjorn IS GONE! |
| Max | `fall.1.priya` | OH! Priya IS GONE! |
| Max | `fall.1.marcus` | OH! Marcus IS GONE! |
| Max | `fall.1.lena` | OH! Lena IS GONE! |
| Max | `fall.2.dami` | Down goes Dami! Straight through the floor! |
| Max | `fall.2.rosa` | Down goes Rosa! Straight through the floor! |
| Max | `fall.2.kenji` | Down goes Kenji! Straight through the floor! |
| Max | `fall.2.aisha` | Down goes Aisha! Straight through the floor! |
| Max | `fall.2.bjorn` | Down goes Bjorn! Straight through the floor! |
| Max | `fall.2.priya` | Down goes Priya! Straight through the floor! |
| Max | `fall.2.marcus` | Down goes Marcus! Straight through the floor! |
| Max | `fall.2.lena` | Down goes Lena! Straight through the floor! |
| Max | `fall.3.dami` | Dami drops into the pit! |
| Max | `fall.3.rosa` | Rosa drops into the pit! |
| Max | `fall.3.kenji` | Kenji drops into the pit! |
| Max | `fall.3.aisha` | Aisha drops into the pit! |
| Max | `fall.3.bjorn` | Bjorn drops into the pit! |
| Max | `fall.3.priya` | Priya drops into the pit! |
| Max | `fall.3.marcus` | Marcus drops into the pit! |
| Max | `fall.3.lena` | Lena drops into the pit! |
| Max | `you.next` | And finally... it's YOU! |
| Max | `you.safe` | YOU'RE SAFE! WHAT A PICK! WHAT A PICK! |
| Max | `you.fall` | Oh no! You've gone through! Down the well you go! |
| Max | `results.1.n1` | And that's the round! One players still standing! |
| Max | `results.1.n2` | And that's the round! Two players still standing! |
| Max | `results.1.n3` | And that's the round! Three players still standing! |
| Max | `results.1.n4` | And that's the round! Four players still standing! |
| Max | `results.1.n5` | And that's the round! Five players still standing! |
| Max | `results.1.n6` | And that's the round! Six players still standing! |
| Max | `results.1.n7` | And that's the round! Seven players still standing! |
| Max | `results.2.n1` | What a round! One survivors, and we go again! |
| Max | `results.2.n2` | What a round! Two survivors, and we go again! |
| Max | `results.2.n3` | What a round! Three survivors, and we go again! |
| Max | `results.2.n4` | What a round! Four survivors, and we go again! |
| Max | `results.2.n5` | What a round! Five survivors, and we go again! |
| Max | `results.2.n6` | What a round! Six survivors, and we go again! |
| Max | `results.2.n7` | What a round! Seven survivors, and we go again! |
| Max | `results.all` | Unbelievable! Nobody fell! Every single one of them survives! |
| Nia | `results.co.1` | And remember, those open trapdoors stay open. Next round, everyone knows where they are. |
| Nia | `results.co.2` | The picks were never the secret. The floor is, and most of it is still encrypted. The danger's still out there. |
| Max | `escalate.1` | Round three! From now on, twice as many new trapdoors open up every round! |
| Max | `held.1.dami` | Dami's on a trapdoor! It's not opening! |
| Max | `held.1.rosa` | Rosa's on a trapdoor! It's not opening! |
| Max | `held.1.kenji` | Kenji's on a trapdoor! It's not opening! |
| Max | `held.1.aisha` | Aisha's on a trapdoor! It's not opening! |
| Max | `held.1.bjorn` | Bjorn's on a trapdoor! It's not opening! |
| Max | `held.1.priya` | Priya's on a trapdoor! It's not opening! |
| Max | `held.1.marcus` | Marcus's on a trapdoor! It's not opening! |
| Max | `held.1.lena` | Lena's on a trapdoor! It's not opening! |
| Max | `held.2.dami` | Dami is on a trapdoor! Hold on, hold on! |
| Max | `held.2.rosa` | Rosa is on a trapdoor! Hold on, hold on! |
| Max | `held.2.kenji` | Kenji is on a trapdoor! Hold on, hold on! |
| Max | `held.2.aisha` | Aisha is on a trapdoor! Hold on, hold on! |
| Max | `held.2.bjorn` | Bjorn is on a trapdoor! Hold on, hold on! |
| Max | `held.2.priya` | Priya is on a trapdoor! Hold on, hold on! |
| Max | `held.2.marcus` | Marcus is on a trapdoor! Hold on, hold on! |
| Max | `held.2.lena` | Lena is on a trapdoor! Hold on, hold on! |
| Max | `you.held` | You're on a trapdoor! But it hasn't opened! |
| Max | `wheel.1` | Too many down! It's the wheel! Encrypted randomness decides who stays! |
| Max | `wheelwin.1.dami` | It lands on Dami! Dami stays alive! |
| Max | `wheelwin.1.rosa` | It lands on Rosa! Rosa stays alive! |
| Max | `wheelwin.1.kenji` | It lands on Kenji! Kenji stays alive! |
| Max | `wheelwin.1.aisha` | It lands on Aisha! Aisha stays alive! |
| Max | `wheelwin.1.bjorn` | It lands on Bjorn! Bjorn stays alive! |
| Max | `wheelwin.1.priya` | It lands on Priya! Priya stays alive! |
| Max | `wheelwin.1.marcus` | It lands on Marcus! Marcus stays alive! |
| Max | `wheelwin.1.lena` | It lands on Lena! Lena stays alive! |
| Max | `wheelwin.2.dami` | The wheel saves Dami! |
| Max | `wheelwin.2.rosa` | The wheel saves Rosa! |
| Max | `wheelwin.2.kenji` | The wheel saves Kenji! |
| Max | `wheelwin.2.aisha` | The wheel saves Aisha! |
| Max | `wheelwin.2.bjorn` | The wheel saves Bjorn! |
| Max | `wheelwin.2.priya` | The wheel saves Priya! |
| Max | `wheelwin.2.marcus` | The wheel saves Marcus! |
| Max | `wheelwin.2.lena` | The wheel saves Lena! |
| Max | `you.wheel` | It's YOU! The wheel keeps you in! |
| Max | `wheeldrop.1` | And for the rest... the doors open! Down they go! |
| Max | `over.1` | That's the Trapdoor Floor done! Four players go through to the Hidden Path! |
| Max | `you.through` | And you're through! On to game two! |
| Max | `you.out` | Heartbreak! That's the end of the road for you tonight. |
| Nia | `over.co.1` | And the rest of that floor stays encrypted until the tournament is over. Nobody knows how close they came. |
| Max | `p2.intro.1` | Welcome to game two, the Hidden Path! Four players, five rows of pillars, and a path that nobody can see! |
| Max | `p2.intro.2` | The floor is gone! In its place, the Hidden Path! Pillars, fog, and one safe way across! |
| Nia | `p2.intro.co.1` | Each row has three safe pillars side by side, and that band only shifts two columns from row to row. The path itself is encrypted on-chain. |
| Nia | `p2.intro.co.2` | And here's the twist, Max. Every step is encrypted. We'll see who moves up a row, but never which pillar they used. |
| Max | `p2.spectate.1` | You're watching this one. Four players, one hidden path! |
| Max | `p2.choose.1` | Pick your pillar! Choose wisely! |
| Max | `p2.choose.2` | Out into the fog! Where will they step? |
| Max | `p2.again.1` | Next round! Back out into the fog! |
| Max | `p2.again.2` | Here we go again! Pick your pillar! |
| Nia | `p2.round.co.1` | Remember, a miss tells you where the band isn't. That's information. |
| Nia | `p2.round.co.2` | Nobody can copy anyone here. Every column is private. |
| Nia | `p2.round.co.3` | The players only learn from their own steps. Nobody else gives anything away. |
| Max | `p2.sent.1.dami` | Dami's step is in! |
| Max | `p2.sent.1.rosa` | Rosa's step is in! |
| Max | `p2.sent.1.kenji` | Kenji's step is in! |
| Max | `p2.sent.1.aisha` | Aisha's step is in! |
| Max | `p2.sent.1.bjorn` | Bjorn's step is in! |
| Max | `p2.sent.1.priya` | Priya's step is in! |
| Max | `p2.sent.1.marcus` | Marcus's step is in! |
| Max | `p2.sent.1.lena` | Lena's step is in! |
| Max | `p2.sent.2.dami` | Dami has made a move! |
| Max | `p2.sent.2.rosa` | Rosa has made a move! |
| Max | `p2.sent.2.kenji` | Kenji has made a move! |
| Max | `p2.sent.2.aisha` | Aisha has made a move! |
| Max | `p2.sent.2.bjorn` | Bjorn has made a move! |
| Max | `p2.sent.2.priya` | Priya has made a move! |
| Max | `p2.sent.2.marcus` | Marcus has made a move! |
| Max | `p2.sent.2.lena` | Lena has made a move! |
| Max | `p2.scan.1.dami` | Dami uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.rosa` | Rosa uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.kenji` | Kenji uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.aisha` | Aisha uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.bjorn` | Bjorn uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.priya` | Priya uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.marcus` | Marcus uses the scan! A private look at one pillar! |
| Max | `p2.scan.1.lena` | Lena uses the scan! A private look at one pillar! |
| Max | `p2.you.scan` | You're scanning! Only you will see the answer! |
| Nia | `p2.scan.safe` | That pillar's safe. And only you know it. |
| Nia | `p2.scan.bad` | Not that one! Good thing you looked first. |
| Max | `p2.lock.1` | All the steps are in! Into the fog they go! |
| Max | `p2.lock.2` | Everyone's committed! Hold your breath! |
| Nia | `p2.check.co.1` | Right now the contract compares every encrypted column with the encrypted path. It never learns where anyone stepped. |
| Nia | `p2.check.co.2` | In a moment the network decrypts just four answers. Did each player move up? Yes or no. |
| Nia | `p2.check.co.3` | The columns stay secret until the very end of the game. |
| Max | `p2.check.1` | Hold on to your seats! |
| Max | `p2.check.2` | The pillars are straining! |
| Max | `p2.adv.1.dami` | Dami finds solid ground! |
| Max | `p2.adv.1.rosa` | Rosa finds solid ground! |
| Max | `p2.adv.1.kenji` | Kenji finds solid ground! |
| Max | `p2.adv.1.aisha` | Aisha finds solid ground! |
| Max | `p2.adv.1.bjorn` | Bjorn finds solid ground! |
| Max | `p2.adv.1.priya` | Priya finds solid ground! |
| Max | `p2.adv.1.marcus` | Marcus finds solid ground! |
| Max | `p2.adv.1.lena` | Lena finds solid ground! |
| Max | `p2.adv.2.dami` | Dami moves up a row! |
| Max | `p2.adv.2.rosa` | Rosa moves up a row! |
| Max | `p2.adv.2.kenji` | Kenji moves up a row! |
| Max | `p2.adv.2.aisha` | Aisha moves up a row! |
| Max | `p2.adv.2.bjorn` | Bjorn moves up a row! |
| Max | `p2.adv.2.priya` | Priya moves up a row! |
| Max | `p2.adv.2.marcus` | Marcus moves up a row! |
| Max | `p2.adv.2.lena` | Lena moves up a row! |
| Max | `p2.adv.3.dami` | Dami is safe! Up they go! |
| Max | `p2.adv.3.rosa` | Rosa is safe! Up they go! |
| Max | `p2.adv.3.kenji` | Kenji is safe! Up they go! |
| Max | `p2.adv.3.aisha` | Aisha is safe! Up they go! |
| Max | `p2.adv.3.bjorn` | Bjorn is safe! Up they go! |
| Max | `p2.adv.3.priya` | Priya is safe! Up they go! |
| Max | `p2.adv.3.marcus` | Marcus is safe! Up they go! |
| Max | `p2.adv.3.lena` | Lena is safe! Up they go! |
| Max | `p2.miss.1.dami` | Dami's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.rosa` | Rosa's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.kenji` | Kenji's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.aisha` | Aisha's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.bjorn` | Bjorn's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.priya` | Priya's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.marcus` | Marcus's pillar crumbles! The cable catches them! |
| Max | `p2.miss.1.lena` | Lena's pillar crumbles! The cable catches them! |
| Max | `p2.miss.2.dami` | Crumble! Dami stays put! |
| Max | `p2.miss.2.rosa` | Crumble! Rosa stays put! |
| Max | `p2.miss.2.kenji` | Crumble! Kenji stays put! |
| Max | `p2.miss.2.aisha` | Crumble! Aisha stays put! |
| Max | `p2.miss.2.bjorn` | Crumble! Bjorn stays put! |
| Max | `p2.miss.2.priya` | Crumble! Priya stays put! |
| Max | `p2.miss.2.marcus` | Crumble! Marcus stays put! |
| Max | `p2.miss.2.lena` | Crumble! Lena stays put! |
| Max | `p2.across.1.dami` | Dami is ACROSS! Dami has crossed the Hidden Path! |
| Max | `p2.across.1.rosa` | Rosa is ACROSS! Rosa has crossed the Hidden Path! |
| Max | `p2.across.1.kenji` | Kenji is ACROSS! Kenji has crossed the Hidden Path! |
| Max | `p2.across.1.aisha` | Aisha is ACROSS! Aisha has crossed the Hidden Path! |
| Max | `p2.across.1.bjorn` | Bjorn is ACROSS! Bjorn has crossed the Hidden Path! |
| Max | `p2.across.1.priya` | Priya is ACROSS! Priya has crossed the Hidden Path! |
| Max | `p2.across.1.marcus` | Marcus is ACROSS! Marcus has crossed the Hidden Path! |
| Max | `p2.across.1.lena` | Lena is ACROSS! Lena has crossed the Hidden Path! |
| Max | `p2.you.next` | And now... your step! |
| Max | `p2.you.adv` | Solid! You're up a row! |
| Max | `p2.you.miss` | It crumbles! Hang on, the cable's got you! |
| Max | `p2.you.across` | YOU'RE ACROSS! What a crossing! |
| Nia | `p2.results.co.1` | Nobody knows which pillars the others used. Only where they are. |
| Nia | `p2.results.co.2` | Every miss is a clue, but only for the player who made it. |
| Max | `p2.over.1` | That's the Hidden Path done! Two players go through to the final, the Marbles Duel! |
| Max | `p2.you.through` | And you're in the final! Game three awaits! |
| Max | `p2.you.out` | So close! That's the end of the road for you. |
| Nia | `p2.over.co.1` | And now the path can be revealed. It was fixed from the very first step, and it never changed. |
| Max | `p3.intro.1` | Welcome to the final! The Marbles Duel! Two players, twenty marbles, and only one champion! |
| Max | `p3.intro.2` | This is it, the final! Ten marbles each, six rounds, odd or even! |
| Nia | `p3.intro.co.1` | Each pouch is encrypted on-chain, Max. The players can see their own, and nobody in this building sees either. |
| Nia | `p3.intro.co.2` | Here's the twist: the hidden count and the call are both sealed. The contract checks odd or even without ever looking. |
| Max | `p3.you.hide.1` | Your turn to hide! How many marbles go in the vault? |
| Max | `p3.you.hide.2` | You're hiding this round. Big or small? Your call! |
| Max | `p3.you.call.1` | Odd or even? Make the call! |
| Max | `p3.you.call.2` | You're calling this round. Read your opponent! Odd or even? |
| Max | `p3.hide.1.dami` | Dami is hiding the marbles this round. |
| Max | `p3.hide.1.rosa` | Rosa is hiding the marbles this round. |
| Max | `p3.hide.1.kenji` | Kenji is hiding the marbles this round. |
| Max | `p3.hide.1.aisha` | Aisha is hiding the marbles this round. |
| Max | `p3.hide.1.bjorn` | Bjorn is hiding the marbles this round. |
| Max | `p3.hide.1.priya` | Priya is hiding the marbles this round. |
| Max | `p3.hide.1.marcus` | Marcus is hiding the marbles this round. |
| Max | `p3.hide.1.lena` | Lena is hiding the marbles this round. |
| Max | `p3.hide.2.dami` | Dami has the vault. How many will go in? |
| Max | `p3.hide.2.rosa` | Rosa has the vault. How many will go in? |
| Max | `p3.hide.2.kenji` | Kenji has the vault. How many will go in? |
| Max | `p3.hide.2.aisha` | Aisha has the vault. How many will go in? |
| Max | `p3.hide.2.bjorn` | Bjorn has the vault. How many will go in? |
| Max | `p3.hide.2.priya` | Priya has the vault. How many will go in? |
| Max | `p3.hide.2.marcus` | Marcus has the vault. How many will go in? |
| Max | `p3.hide.2.lena` | Lena has the vault. How many will go in? |
| Nia | `p3.hide.co.1` | Remember, if the call is right, the caller takes everything in the vault. If it is wrong, the caller pays that many. |
| Nia | `p3.hide.co.2` | Hide a lot and you risk a lot. Hide a little and you win a little. |
| Max | `p3.last` | Final round! Everything comes down to this! |
| Nia | `p3.sealed.1` | Both moves are sealed. The contract compares them without ever seeing them. |
| Nia | `p3.sealed.2` | Two encrypted inputs, one encrypted answer. |
| Nia | `p3.check.co.1` | Right now the chain is working out the parity of a number it cannot read. |
| Nia | `p3.check.co.2` | Only one thing comes out of this: right, or wrong. The count stays secret. |
| Nia | `p3.check.co.3` | Even the marbles that change hands are moved inside the encryption. |
| Max | `p3.check.lead.1` | You could hear a pin drop in here! |
| Max | `p3.check.lead.2` | The tension in the Dome right now! |
| Max | `p3.check.lead.3` | Come on! |
| Max | `p3.right.1.dami` | Dami calls it right! |
| Max | `p3.right.1.rosa` | Rosa calls it right! |
| Max | `p3.right.1.kenji` | Kenji calls it right! |
| Max | `p3.right.1.aisha` | Aisha calls it right! |
| Max | `p3.right.1.bjorn` | Bjorn calls it right! |
| Max | `p3.right.1.priya` | Priya calls it right! |
| Max | `p3.right.1.marcus` | Marcus calls it right! |
| Max | `p3.right.1.lena` | Lena calls it right! |
| Max | `p3.right.2.dami` | Right call from Dami! They take the vault! |
| Max | `p3.right.2.rosa` | Right call from Rosa! They take the vault! |
| Max | `p3.right.2.kenji` | Right call from Kenji! They take the vault! |
| Max | `p3.right.2.aisha` | Right call from Aisha! They take the vault! |
| Max | `p3.right.2.bjorn` | Right call from Bjorn! They take the vault! |
| Max | `p3.right.2.priya` | Right call from Priya! They take the vault! |
| Max | `p3.right.2.marcus` | Right call from Marcus! They take the vault! |
| Max | `p3.right.2.lena` | Right call from Lena! They take the vault! |
| Max | `p3.wrong.1.dami` | Wrong call from Dami! |
| Max | `p3.wrong.1.rosa` | Wrong call from Rosa! |
| Max | `p3.wrong.1.kenji` | Wrong call from Kenji! |
| Max | `p3.wrong.1.aisha` | Wrong call from Aisha! |
| Max | `p3.wrong.1.bjorn` | Wrong call from Bjorn! |
| Max | `p3.wrong.1.priya` | Wrong call from Priya! |
| Max | `p3.wrong.1.marcus` | Wrong call from Marcus! |
| Max | `p3.wrong.1.lena` | Wrong call from Lena! |
| Max | `p3.wrong.2.dami` | Dami guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.rosa` | Rosa guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.kenji` | Kenji guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.aisha` | Aisha guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.bjorn` | Bjorn guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.priya` | Priya guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.marcus` | Marcus guessed wrong, and that's going to cost them! |
| Max | `p3.wrong.2.lena` | Lena guessed wrong, and that's going to cost them! |
| Max | `p3.you.right` | You called it! The vault is yours! |
| Max | `p3.you.wrong` | Wrong call! You'll have to pay up! |
| Max | `p3.you.fooled` | They guessed wrong! You keep your marbles and take theirs! |
| Max | `p3.you.caught` | They read you! Those marbles are gone! |
| Nia | `p3.results.1` | Only the two finalists know the score. Up here, all we've seen is right or wrong. |
| Nia | `p3.results.2` | Each finalist decrypts their own pouch, privately. The crowd stays in the dark. |
| Nia | `p3.results.3` | Marbles only change hands, so each finalist can work out the other pouch. Nobody else can. |
| Nia | `p3.empty` | A pouch is empty! The contract checked it, and revealed only that it's over. |
| Nia | `p3.cap` | Six rounds done. The contract compares both pouches in secret, and reveals only the winner. |
| Nia | `p3.coin` | Dead level! Ten each! The encrypted coin decides it! |
| Max | `p3.champ.dami` | Dami is the champion of the Jumble Games! |
| Max | `p3.champ.rosa` | Rosa is the champion of the Jumble Games! |
| Max | `p3.champ.kenji` | Kenji is the champion of the Jumble Games! |
| Max | `p3.champ.aisha` | Aisha is the champion of the Jumble Games! |
| Max | `p3.champ.bjorn` | Bjorn is the champion of the Jumble Games! |
| Max | `p3.champ.priya` | Priya is the champion of the Jumble Games! |
| Max | `p3.champ.marcus` | Marcus is the champion of the Jumble Games! |
| Max | `p3.champ.lena` | Lena is the champion of the Jumble Games! |
| Max | `p3.you.champ` | You are the champion of the Jumble Games! What a final! |
| Max | `p3.you.lose` | So close! A brilliant final, but not tonight. |
| Nia | `p3.champ.co` | And now every secret can be decrypted for the replay. Every floor, every path, every pouch. |
