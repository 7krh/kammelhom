import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClientMatchView, MatchState, createClientView } from '@kammelhom/engine';
import { createGameAudio } from '../audio/gameAudio';
import { installPressFeedback } from '../audio/pressFeedback';
import { soundEngine } from '../audio/sounds';
import { preloadCoreCardAssets } from '../components/cards/cardAssets';
import { GameTable } from '../components/table/GameTable';
import { EMPTY_META, RoomMeta } from '../net/useGameSocket';
import { SCENARIOS, Scenario, Snap } from './scenarios';
import { SOUND_SLOTS, SoundSlot } from './soundSlots';
import { renderRecipe, toWav } from './renderSound';
import '../index.css';
import '../styles/look.css';
import '../styles/press.css';
import '../styles/pip.css';
import '../styles/clean.css';
import './soundLab.css';

/**
 * Sound lab (`npm run sounds`): makes a real moment happen on the real table and plays it with the
 * game's own sound code, so sounds and their timing can be judged together. Dev server only.
 */

/** The wait before the next move; mirrors the bot pacing in server/src/rooms/RoomManager.ts. */
function paceAfter(s: Snap): number {
  const r = s.round!;
  if (s.phase === 'round_over') return 2600;
  if (s.phase === 'kasho') return 3000;
  if (s.phase === 'qayd_review' || s.phase === 'sawa_pending') return 1900;
  if (r.awaitingLastTrickFinalize) return 0;
  if (r.biddingPhase === 'r1_fresh' && r.bids.length === 0) return 2700 + (r.dealNumber === 1 ? 1130 : 0);
  if (r.biddingPhase === 'hokm_confirm' || r.biddingPhase === 'hokm2_suit') return 850;
  if (r.biddingPhase === 'r2_fresh' && r.r2FreshCount === 0) return 1350;
  if (s.phase === 'doubling') return 1100;
  if (s.phase !== 'playing') return 1100;
  if (r.currentTrickIndex === 0 && r.currentTrick.length === 0) return 1700;
  return 910;
}

const fileUrl = (file: string) => `assets/audio/${file}.wav`;
const shortName = (url: string) => url.replace(/^.*\/audio\//, '').replace(/\.\w+$/, '');
const noop = () => {};

let runNumber = 1;

function SoundLab() {
  const [view, setView] = useState<ClientMatchView | null>(null);
  const [meta, setMeta] = useState<RoomMeta>(EMPTY_META);
  const [run, setRun] = useState(0);
  const [active, setActive] = useState<Scenario>(SCENARIOS[0]);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [log, setLog] = useState<{ at: number; name: string }[]>([]);
  const [status, setStatus] = useState('');
  const audio = useRef(createGameAudio());
  const timers = useRef<number[]>([]);
  const token = useRef(0);
  const last = useRef<{ scenario: Scenario; rec: ReturnType<Scenario['record']> } | null>(null);

  const play = useCallback(async (scenario: Scenario, again = false) => {
    const mine = ++token.current;
    soundEngine.unlock();
    soundEngine.cancelAll();
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setActive(scenario);
    setStatus('Setting it up...');
    await new Promise((r) => setTimeout(r, 30));

    try {
      if (!again || last.current?.scenario !== scenario) last.current = { scenario, rec: scenario.record() };
    } catch (e) {
      setStatus((e as Error).message);
      return;
    }
    if (mine !== token.current) return;
    const { snaps, myTurnSec, chat } = last.current!.rec;
    const runId = ++runNumber;
    const opening = scenario.id === 'start';
    const base = snaps[0].round!.dealNumber;
    const wait = (ms: number) =>
      new Promise<boolean>((ok) => timers.current.push(window.setTimeout(() => ok(mine === token.current), ms)));

    const show = (s: Snap, first: boolean, m: Partial<RoomMeta> = {}) => {
      const state: MatchState = structuredClone(s);
      state.roomId = `LAB-${runId}`;
      if (state.round && !opening) {
        state.round.roundNumber += 1; // past the VS screen
        state.round.dealNumber += 1 + runId * 10 - base;
      }
      state.callouts = state.callouts.map((c) => ({ ...c, createdAt: first || seen.has(c.id) ? 0 : Date.now() }));
      s.callouts.forEach((c) => seen.add(c.id));
      const v = createClientView(state, 0);
      const nextMeta = { ...EMPTY_META, ...m };
      audio.current.onState(v);
      audio.current.onMeta(nextMeta);
      setView(v);
      setMeta(nextMeta);
    };
    const seen = new Set<string>();

    audio.current.reset();
    setRun(runId);
    setLog([]);
    setStatus('Playing');
    const t0 = performance.now();
    soundEngine.onPlay = (url, inSec) => {
      if (mine !== token.current) return;
      setLog((l) => [...l, { at: (performance.now() - t0) / 1000 + inSec, name: shortName(url) }].sort((a, b) => a.at - b.at));
    };

    show(snaps[0], true);
    for (let i = 1; i < snaps.length; i++) {
      const prev = snaps[i - 1];
      if (!(await wait(paceAfter(prev)))) return;
      const s = snaps[i];
      const done = s.round!.completedTricks;
      const trick = done.length === prev.round!.completedTricks.length + 1 && s.phase === 'playing' ? done[done.length - 1] : null;
      if (!trick) {
        const mineNow = myTurnSec && i === snaps.length - 1;
        show(s, false, mineNow ? { turnDeadlineAt: Date.now() + myTurnSec * 1000, turnTotalSec: myTurnSec } : {});
        continue;
      }
      const reveal = {
        plays: trick.plays, winnerSeat: trick.winnerSeat, trickIndex: trick.index, sweeping: false,
        isLastTrick: Boolean(s.round!.awaitingLastTrickFinalize), tapDeadlineAt: Date.now() + 1150, tappedSeats: [],
      };
      show(s, false, { trickReveal: reveal });
      if (!(await wait(1150))) return;
      show(s, false, { trickReveal: { ...reveal, sweeping: true } });
      if (!(await wait(460))) return;
      if (!reveal.isLastTrick) show(s, false);
    }
    if (scenario.presses) {
      if (!(await wait(500))) return;
      for (const [at, sound] of scenario.presses) timers.current.push(window.setTimeout(sound, at * 1000));
      if (!(await wait(scenario.presses[scenario.presses.length - 1][0] * 1000))) return;
    }
    if (chat) {
      if (!(await wait(900))) return;
      soundEngine.playChatPing();
    }
    if (await wait(myTurnSec ? myTurnSec * 1000 : 2500)) setStatus('Done');
  }, []);

  useEffect(() => () => { soundEngine.onPlay = null; }, []);

  const choose = async (slot: SoundSlot, option: number) => {
    soundEngine.unlock();
    setPicks((p) => ({ ...p, [slot.id]: option }));
    try {
      if (option < 0) slot.files.forEach((f) => soundEngine.setOverride(fileUrl(f), null));
      else {
        const takes = await Promise.all(slot.options[option][1].map((r) => renderRecipe(r, slot.options[option][2] ?? slot.level)));
        takes.forEach((t, i) => soundEngine.setOverride(fileUrl(slot.files[i]), t));
      }
      void play(active, true);
    } catch (e) {
      setStatus((e as Error).message);
    }
  };

  const save = async () => {
    try {
      let saved = 0;
      for (const slot of SOUND_SLOTS) {
        const option = picks[slot.id] ?? -1;
        if (option < 0) continue;
        const takes = await Promise.all(slot.options[option][1].map((r) => renderRecipe(r, slot.options[option][2] ?? slot.level)));
        for (let i = 0; i < takes.length; i++) {
          const res = await fetch(`/lab-audio/save/${slot.files[i]}`, { method: 'POST', body: toWav(takes[i]) });
          if (!res.ok) throw new Error(`Could not save ${slot.label}`);
        }
        saved++;
      }
      setStatus(saved ? `Saved ${saved} choice${saved > 1 ? 's' : ''} to the game` : 'Choose a different sound first');
      if (saved) setPicks({});
    } catch (e) {
      setStatus((e as Error).message);
    }
  };

  const groups = [...new Set(SCENARIOS.map((s) => s.group))];
  const slots = active.slots.map((id) => SOUND_SLOTS.find((s) => s.id === id)!);
  const changed = Object.values(picks).filter((p) => p >= 0).length;

  return (
    <div className="lab" dir="ltr">
      <div className="lab-table">
        {view ? (
          <GameTable
            key={run}
            match={view}
            meta={meta}
            connected
            inDiscord={false}
            onUpdateSettings={noop} onSwitchSeat={noop} onStartGame={noop} onCut={noop} onBid={noop}
            onDouble={noop} onDeclareProjects={noop} onPlayCard={noop} onClaimSawa={noop} onAcceptSawa={noop}
            onTakeTrick={noop} onOpenQayd={noop} onCancelQayd={noop} onSubmitQayd={noop} onQuickQayd={noop}
            onDismissQaydVerdict={noop} onNextRound={noop} onReturnFromAfk={noop} onSendChat={noop}
            onSendEmote={noop} onLeave={noop} onNotify={noop}
          />
        ) : (
          <p className="lab-empty">Choose a moment to see and hear it here.</p>
        )}
      </div>

      {view && (
        <section className="lab-sounds">
          <h2>Sounds in this moment</h2>
          <p>Choose another one and the same moment plays again.</p>
          {slots.map((slot) => (
            <div key={slot.id} className="lab-slot">
              <h3>{slot.label}</h3>
              <div className="lab-row">
                <button aria-pressed={(picks[slot.id] ?? -1) < 0} onClick={() => void choose(slot, -1)}>In the game</button>
                {slot.options.map(([name], i) => (
                  <button key={name} aria-pressed={picks[slot.id] === i} onClick={() => void choose(slot, i)}>{name}</button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      <aside className="lab-panel">
        <h1>Sound lab</h1>
        <p>Choose a moment. It happens on the table with the game's real sounds and timing.</p>
        {groups.map((g) => (
          <section key={g}>
            <h2>{g}</h2>
            <div className="lab-row">
              {SCENARIOS.filter((s) => s.group === g).map((s) => (
                <button key={s.id} data-scenario={s.id} aria-pressed={view !== null && active.id === s.id} onClick={() => void play(s)}>
                  {s.label}
                </button>
              ))}
            </div>
          </section>
        ))}
        <section>
          <h2>What played, and when</h2>
          <ol className="lab-log">
            {log.map((x, i) => (
              <li key={i}><span>{x.at.toFixed(2)} s</span> {x.name}</li>
            ))}
          </ol>
        </section>
        <footer>
          <button onClick={() => void play(active, true)}>Play again</button>
          <button className="lab-save" onClick={() => void save()}>Save {changed || ''} to the game</button>
          <span role="status">{status}</span>
        </footer>
      </aside>
    </div>
  );
}

preloadCoreCardAssets();
installPressFeedback();
soundEngine.muted = false; // the game on this computer may be muted
createRoot(document.getElementById('root')!).render(<SoundLab />);
