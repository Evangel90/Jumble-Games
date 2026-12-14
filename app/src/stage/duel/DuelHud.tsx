import { useProgress } from "@react-three/drei";
import { score } from "../../audio/score";
import { CaptionBar, ChainList, SoundToggle, Timer, useTicker } from "../Hud";
import { SeatGlyph } from "../SeatGlyph";
import { useShow } from "../show";
import { CAST, ME } from "../trapdoor/round";
import { useNet } from "../../chain/net";
import { Credits } from "../Credits";
import { CupClaim } from "../CupClaim";
import {
  BREAK_ROUND,
  IMPACT_AT,
  ROUND_CAP,
  START_LIVES,
  livesShown,
  opponentOf,
  standing,
  useDuel,
} from "./duel";

const SLOT_NAMES = ["Left", "Centre", "Right"];

function Lives({ n }: { n: number }) {
  return (
    <span className="lives" aria-label={`${n} of ${START_LIVES} lives`}>
      {Array.from({ length: START_LIVES }, (_, i) => (
        <i key={i} className={i < n ? "on" : ""}>
          ♥
        </i>
      ))}
    </span>
  );
}

function Plates() {
  const st = useDuel();
  useTicker(st.phase === "reveal");
  return (
    <div className="roster">
      {st.finalists.map((seat) => {
        const c = CAST[seat];
        const you = seat === ME;
        const status =
          st.champion !== null
            ? st.champion === seat
              ? "champion"
              : "runner-up"
            : st.phase === "choosing"
              ? st.locked[seat]
                ? "sealed"
                : "choosing"
              : st.sudden
                ? "sudden death"
                : "";
        return (
          <div
            key={c.id}
            className={`seat ${st.champion === seat ? "safe" : st.champion !== null ? "out" : st.locked[seat] ? "sealed" : "thinking"} ${you ? "me" : ""}`}
            style={{ ["--seat" as string]: c.color }}
            title="Lives are public. Where each finalist hides and aims is sealed until both have moved."
          >
            <SeatGlyph glyph={c.glyph} color={c.color} size={18} />
            <span className="seat-name">{you ? "You" : c.name}</span>
            <span className="seat-row">
              <Lives n={livesShown(st, seat)} />
            </span>
            <span className="seat-status">{status}</span>
          </div>
        );
      })}
    </div>
  );
}

function LowerThird() {
  const st = useDuel();
  useTicker(st.phase === "reveal");
  const v = st.verdict;
  if (
    st.phase !== "reveal" ||
    !v ||
    performance.now() / 1000 - st.revealAt < IMPACT_AT
  )
    return null;
  const [a, b] = st.finalists;
  const playing = st.finalists.includes(ME);
  const name = (s: number) => (s === ME ? "You" : CAST[s].name);
  const both = v.hit[a] && v.hit[b];
  const none = !v.hit[a] && !v.hit[b];
  const struck = v.hit[a] ? a : b;
  const shooter = opponentOf(st, struck);
  const lead = both || none ? a : shooter;
  const c = CAST[lead];
  const good = !both && !none && (!playing || !v.hit[ME]);
  return (
    <div
      key={st.round}
      className="lower-third pop"
      style={{ ["--seat" as string]: c.color }}
    >
      <div className="lt-seat">
        {both ? (
          "BOTH SHOTS LAND"
        ) : none ? (
          "BOTH SHOTS MISS"
        ) : (
          <>
            <SeatGlyph glyph={c.glyph} color={c.color} size={14} />{" "}
            {name(shooter).toUpperCase()} FIRED AT THE{" "}
            {SLOT_NAMES[v.shot[shooter]].toUpperCase()} COVER
          </>
        )}
      </div>
      <div className={`lt-state ${none ? "" : good ? "ok" : "bad"}`}>
        {both ? "Both hit!" : none ? "Missed!" : "Hit!"}
      </div>
      <div className="lt-sub">
        {none
          ? `${name(a)} hid ${SLOT_NAMES[v.hide[a]].toLowerCase()}, ${name(b)} hid ${SLOT_NAMES[v.hide[b]].toLowerCase()}`
          : v.sudden
            ? both
              ? "Sudden death goes on"
              : `${name(struck)} ${struck === ME ? "are" : "is"} out`
            : both
              ? "A life each"
              : `${name(struck)} ${struck === ME ? "lose" : "loses"} a life`}
      </div>
    </div>
  );
}

async function enter() {
  try {
    await score.start();
  } catch (e) {
    console.warn("audio failed to start", e);
  }
  useDuel.getState().ready();
}

export function DuelHud() {
  const st = useDuel();
  const carriedOver = useShow((s) => s.carriedOver);
  const { active, progress } = useProgress();
  useTicker(st.phase === "choosing");
  const playing = st.finalists.includes(ME);
  const left = Math.max(
    0,
    Math.ceil(st.phaseLength - (performance.now() / 1000 - st.phaseAt)),
  );
  const [a, b] = st.finalists;
  const opp = playing ? opponentOf(st, ME) : b;
  const oppName = CAST[opp].name;
  const mine = playing ? standing(st, ME) : [];
  const theirs = standing(st, opp);
  const ready = st.myHide !== null && st.myShot !== null;
  const roundLabel = st.sudden
    ? "Sudden death"
    : `Round ${st.round} of ${ROUND_CAP}`;

  return (
    <div className="hud">
      {(st.phase === "loading" || active) && !carriedOver && (
        <div className="loader">
          <div className="brand-mark">JUMBLE GAMES</div>
          <div className="bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          {st.loaded && !active ? (
            <button className="cta enter" onClick={enter}>
              Enter the game
            </button>
          ) : (
            <div className="brand-sub">
              Raising the covers · {Math.round(progress)}%
            </div>
          )}
          <div className="brand-sub dim">The final practice · sound on</div>
        </div>
      )}
      {st.phase === "intro" && performance.now() / 1000 - st.phaseAt < 4 && (
        <div className="title-card">
          <div className="tc-small">The final</div>
          <div className="tc-big">Cover Duel</div>
        </div>
      )}

      <header className="brand">
        <div className="brand-mark small">JUMBLE GAMES</div>
        <div className="brand-sub">
          {st.round > 0 ? `${roundLabel} · ` : ""}Cover Duel
        </div>
      </header>

      {st.phase !== "loading" && st.phase !== "intro" && <Plates />}
      <ChainList chain={st.chain} />
      {st.champion !== null && <Credits />}
      {st.phase !== "loading" && <SoundToggle />}
      <LowerThird />

      <div className="bottom-stack">
        <CaptionBar />
        <div className="dock">
          {st.phase === "intro" && (
            <button className="cta ghost" onClick={st.skipIntro}>
              Skip intro
            </button>
          )}
          {st.phase === "choosing" &&
            (!playing ? (
              <div className="prompt">
                <b>
                  {CAST[a].name} against {CAST[b].name}.
                </b>{" "}
                Each seals a cover to hide behind and a cover to shoot at. When
                both are in, they stand and fire together. A shot at the right
                cover costs a life.
                <Timer left={left} />
              </div>
            ) : st.locked[ME] ? (
              <div className="prompt">
                {st.timedOut ? (
                  <>
                    <b>Time's up.</b>{' '}
                    {st.timedOut === 'kept' ? 'Your hide and your shot were sealed, just as you left them.' : 'What you had not chosen was picked for you; the rest was sealed as you left it.'}
                  </>
                ) : (
                  <>
                    <b>Sealed.</b> Waiting for {oppName}.
                  </>
                )}
                <Timer left={left} />
              </div>
            ) : (
              <>
                <div className="prompt">
                  <b>
                    {st.sudden
                      ? "Sudden death."
                      : st.round === BREAK_ROUND
                        ? "A cover is down."
                        : "Hide and aim."}
                  </b>{" "}
                  Tap one of your covers to hide behind it and one of{" "}
                  {oppName}'s to aim at it (or use the buttons), then seal
                  both. {oppName} is doing the same, and neither of you can
                  see the other's choice.
                  <Timer left={left} />
                </div>
                <div className="cover-picks">
                  <div
                    className="stepper"
                    style={{ ["--seat" as string]: CAST[ME].color }}
                  >
                    <span className="stepper-label">Hide</span>
                    {[0, 1, 2].map((slot) => (
                      <button
                        key={slot}
                        className={`cta ghost cover ${st.myHide === slot ? "on" : ""}`}
                        disabled={!mine.includes(slot) || st.sending}
                        onClick={() => st.setHide(slot)}
                      >
                        {SLOT_NAMES[slot]}
                      </button>
                    ))}
                  </div>
                  <div className="stepper">
                    <span className="stepper-label">Shoot</span>
                    {[0, 1, 2].map((slot) => (
                      <button
                        key={slot}
                        className={`cta ghost cover shot ${st.myShot === slot ? "on" : ""}`}
                        disabled={!theirs.includes(slot) || st.sending}
                        onClick={() => st.setShot(slot)}
                      >
                        {SLOT_NAMES[slot]}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  className="cta"
                  disabled={!ready || st.sending}
                  onClick={st.lockIn}
                >
                  {st.sending
                    ? "Encrypting & sending…"
                    : ready
                      ? "Seal target & position"
                      : st.myHide === null
                        ? "Pick a cover to hide behind"
                        : "Pick a cover to shoot at"}
                </button>
                {st.netError && <div className="net-error">{st.netError}</div>}
              </>
            ))}
          {(st.phase === "stepping" || st.phase === "checking") && (
            <div className="prompt dark">
              Both moves are encrypted. Nobody, the chain included, can read
              either one until they're decrypted together.
            </div>
          )}
          {st.phase === "results" &&
            (st.champion !== null ? (
              <>
                <div
                  className={`verdict ${st.champion === ME ? "ok" : playing ? "bad" : "ok"}`}
                >
                  {st.champion === ME
                    ? "You are the champion"
                    : playing
                      ? `${CAST[st.champion].name} wins the final`
                      : `${CAST[st.champion].name} is the champion`}
                </div>
                {st.online && <CupClaim />}
                {!st.online && (
                  <button className="cta" onClick={st.replay}>
                    Play the final again
                  </button>
                )}
                <button
                  className="cta ghost"
                  onClick={() => {
                    useNet.getState().leave();
                    window.location.href = "/";
                  }}
                >
                  New tournament
                </button>
              </>
            ) : (
              <div
                className={`verdict ${playing ? (st.lives[ME] >= st.lives[opp] ? "ok" : "bad") : "ok"}`}
              >
                {st.sudden
                  ? "Sudden death: the next round with one hit decides it"
                  : playing
                    ? st.lives[ME] > st.lives[opp]
                      ? `You lead: ${st.lives[ME]} lives to ${st.lives[opp]}`
                      : st.lives[ME] < st.lives[opp]
                        ? `You trail: ${st.lives[ME]} lives to ${st.lives[opp]}`
                        : `Level: ${st.lives[ME]} lives each`
                    : `${CAST[a].name} ${st.lives[a]}, ${CAST[b].name} ${st.lives[b]}`}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
