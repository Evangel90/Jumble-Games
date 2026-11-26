# Jumble Games: commentary script

The commentary is a football-style two-person booth:
- **Max** (lead): play-by-play, all energy.
- **Nia** (co-commentator): explains what the encryption is doing.

The voices are **generated** with Kokoro, an open-source text-to-speech model (Apache-2.0), by `tools/audio/make_voice.py`. The demo video's narration is a real person (see the brief). Players can switch the commentary voice off with **V**; captions stay on.

There are 188 lines in total. This file is generated from `app/src/audio/lines.ts`.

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
| Max | `escalate.1` | Round three! And from now on, the trapdoors come in twice as fast! |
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
