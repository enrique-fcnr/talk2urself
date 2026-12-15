import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { BrainLayout } from '../brain/layout';
import LiquidReveal from './LiquidReveal';
import { contact } from './contact';
import Sample from './Sample';
import { back, brainFront, brainSide, front, listening, turned } from './portrait';
import logo from '../brand/logo-light.png';
import video from '../../landing/media/conversation.mp4';
import poster from '../../landing/media/conversation-poster.jpg';
import realVoice from '../../landing/media/voice-real-pt.m4a';
import clonedVoice from '../../landing/media/voice-clone-pt.m4a';
import demoJson from '../../landing/brain-demo.json';

// Positions and text only (see scripts/landing-brain.mts).
const demoBrain = demoJson as unknown as BrainLayout;
const subjectCount = new Set(demoBrain.points.map((point) => point.memory.category?.key ?? point.memory.slot)).size;
const BrainView = lazy(() => import('../brain/BrainView'));


// True once the element has come into view (it then stays true).
function useSeen<T extends Element>(margin = '-15% 0px') {
  const ref = useRef<T>(null), [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); observer.disconnect(); } }, { rootMargin: margin });
    observer.observe(element);
    return () => observer.disconnect();
  }, [margin]);
  return [ref, seen] as const;
}

function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const [ref, seen] = useSeen<HTMLDivElement>('-6% 0px');
  return <div ref={ref} className={`reveal${seen ? ' in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}

const Open = () => <a className="pill" href="/app">Open app</a>;
const Access = ({ children = 'Request access', light = false }: { children?: ReactNode; light?: boolean }) => <a className={light ? 'pill light' : 'pill'} href={contact} target="_blank" rel="noreferrer">{children}</a>;

// The hero: the avatar as a still portrait, which the cursor melts open over the brain.
function Hero() {
  return <section className="hero" id="home">
    <header className="bar">
      <a className="logo" href="#home" aria-label="Talk2urself"><img src={logo} alt="" /></a>
      <nav aria-label="Main navigation"><a className="pill" href="#home" aria-current="page">Home</a><a href="#conversation">Conversation</a><a href="#memories">Memories</a><a href="#voice">Voice</a></nav>
      <div className="pills bar-actions"><Access light /><Open /></div>
    </header>
    <LiquidReveal className="hero-portrait" front={front} back={back} alt="Portrait of the talk2urself avatar" />
    <div className="hero-copy">
      <p className="label">Voice clone</p>
      <h1>Talk to a wiser<br />version of you</h1>
      <div className="pills"><Open /><Access light /><a className="pill plain" href="#demo">Watch demo</a></div>
    </div>
  </section>;
}

// The frame most chapters share: a number in a black circle, the picture, then label, two-tone title and a short text.
function Chapter({ id, number, label, topic, title, text, children }: { id?: string; number: string; label: string; topic: string; title: string; text?: ReactNode; children: ReactNode }) {
  return <section className="chapter" id={id}>
    <span className="number" aria-hidden="true">{number}</span>
    <div className="chapter-body">{children}</div>
    <Reveal className="chapter-foot">
      <div><p className="label small">{label}</p><h2><span>{topic}:</span> {title}</h2></div>
      {text ? <p className="note">{text}</p> : null}
    </Reveal>
  </section>;
}

function Manifesto() {
  return <section className="manifesto">
    <Reveal className="card manifesto-text">
      <p className="label">Talk2urself</p>
      <p className="statement">You talk, it listens. <span>Talk2urself</span> remembers what you tell it, answers out loud, and slowly starts to speak in your own voice.</p>
      <p className="meta"><span>Personal project</span><i>/</i><span>Enrique Fernandes</span><i>/</i><span>Private demo</span></p>
    </Reveal>
    <Reveal className="card manifesto-picture" delay={100}>
      <img src={turned} alt="" loading="lazy" />
      <div className="mini"><strong>20<small>min</small></strong><div className="track" /><p>Of your speech to the final clone</p></div>
    </Reveal>
  </section>;
}

function Demo() {
  const player = useRef<HTMLVideoElement>(null), [muted, setMuted] = useState(true);
  const [ref, seen] = useSeen<HTMLElement>('0px');
  useEffect(() => { if (seen) void player.current?.play().catch(() => {}); }, [seen]);
  return <section className="demo" id="demo" ref={ref} aria-label="A real conversation, recorded on a phone">
    <div className="phone"><video ref={player} src={video} poster={poster} muted={muted} loop playsInline preload="metadata" /></div>
    <button className="pill light" onClick={() => { const element = player.current!; element.muted = !muted; setMuted(!muted); void element.play().catch(() => {}); }}>
      <i className="dot" />{muted ? 'Turn sound on' : 'Mute'}</button>
  </section>;
}

const wave = [.12, .2, .34, .24, .46, .7, .52, .88, .64, 1, .76, .9, .56, .72, .4, .5, .28, .36, .18, .12];
function Vision() {
  return <Chapter id="conversation" number="01" label="Where technology goes quiet" topic="The Vision" title="Calm Conversation"
    text="No buttons to hold and no screen to watch. It hears when you start and when you are done, and it answers out loud. The rest stays out of your way.">
    <div className="vision">
      <img src={listening} alt="" loading="lazy" />
      <Reveal className="smoke">
        <p>Your voice<span>Listening</span></p>
        <div className="wave" aria-hidden="true">{wave.map((height, i) => <i key={i} style={{ height: `${height * 100}%` }} />)}</div>
        <p className="scale"><span>Start</span><b>Speaking</b><span>Pause</span></p>
      </Reveal>
    </div>
  </Chapter>;
}

// One answer, followed from the question to the voice.
const turn: { name: string; fill: number; tone: string; body: ReactNode }[] = [
  { name: 'It hears you', fill: 78, tone: 'dots', body: <p>“Should I take the job offer in Berlin?”</p> },
  { name: 'It looks through your memories', fill: 92, tone: 'grey', body: <ul><li>Six months of expenses saved <b>0.61</b></li><li>Design leadership in two years <b>0.58</b></li><li>Pros and cons, then sleep on it <b>0.55</b></li></ul> },
  { name: 'It answers with them', fill: 100, tone: 'deep', body: <p>“Write the pros and cons tonight and sleep on it. If your six months of savings stay intact, it’s worth a real look.”</p> },
  { name: 'It says it out loud', fill: 70, tone: 'dots', body: <p>Spoken sentence by sentence, while the rest is still being written.</p> },
];
function Scope() {
  const [ref, seen] = useSeen<HTMLOListElement>();
  return <Chapter number="02" label="One question, start to finish" topic="Every Turn" title="From Voice to Voice">
    <ol ref={ref} className={`columns${seen ? ' in' : ''}`}>{turn.map(({ name, fill, tone, body }, i) => <li key={name}>
      <span className="step">{String(i + 1).padStart(2, '0')}</span>
      <div className="column"><div className={`fill ${tone}`} style={{ height: `${fill}%`, transitionDelay: `${i * 120}ms` }}>{body}</div></div>
      <span className="name">{name}</span>
    </li>)}</ol>
  </Chapter>;
}

const facts: [string, string, number][] = [['2', 'languages, picked up from how you speak', 2], ['3', 'clones of your voice, each one closer', 3], ['0', 'buttons to hold while you talk', 0]];
function Product() {
  return <section className="chapter product">
    <span className="number" aria-hidden="true">03</span>
    <Reveal className="product-head"><p className="label small">Made to be spoken to</p><h2><span>The Product:</span> Built Around You</h2></Reveal>
    <div className="product-grid">
      <Reveal className="card product-portrait"><h3>It keeps what you share</h3><img src={brainFront} alt="" loading="lazy" /><p><strong>Every turn</strong>New facts are kept</p></Reveal>
      <div className="product-side">
        <Reveal className="card product-facts" delay={100}><h3>Knowing<br />by listening</h3>
          <dl>{facts.map(([value, text, dots]) => <div key={text}><dt>{value}</dt><dd>{text}</dd><span aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} className={i < dots ? 'on' : ''} />)}</span></div>)}</dl></Reveal>
        <Reveal><h3 className="big">A clone that grows<br />as you talk</h3><p className="note">After each answer, anything new you shared is picked out, given a subject and kept, ready for the next time it matters.</p></Reveal>
      </div>
    </div>
  </section>;
}

// What happens to something you say, as callouts around the brain.
const path: [string, string][] = [['Heard', 'your words, written down as you speak'], ['Picked out', 'only what says something about you'], ['Given a subject', 'family, work, goals, values'], ['Linked', 'to the memories closest in meaning']];
function Anatomy() {
  return <section className="anatomy">
    <span className="number" aria-hidden="true">04</span>
    <Reveal className="anatomy-stage"><img src={brainSide} alt="A brain seen from the side, with violet light in its folds" loading="lazy" />
      <ol>{path.map(([name, text]) => <li key={name}><i /><span>{name}<small>{text}</small></span></li>)}</ol></Reveal>
    <Reveal className="chapter-foot"><div><p className="label small">From a sentence to a memory</p><h2><span>The Mind:</span> How It Remembers</h2></div></Reveal>
  </section>;
}

const marks: [string, string][] = [[`${demoBrain.points.length} memories`, 'one point of light each'], [`${subjectCount} subjects`, 'each with its own region'], ['Linked by meaning', 'related memories are joined'], ['Open one', 'click a point to read it']];
function Memories() {
  const [ref, seen] = useSeen<HTMLDivElement>('200px 0px');
  return <Chapter id="memories" number="05" label="Turn it, open a memory" topic="Inside" title="A Living Memory"
    text="Only the memories closest to what you said go into an answer. These belong to Maya, a made-up person.">
    <div ref={ref} className="card brain-stage">
      {seen ? <Suspense fallback={null}><BrainView origin={{ x: 0, y: 0 }} recall={null} theme="light" demo={demoBrain} /></Suspense> : null}
      <ul className="marks">{marks.map(([name, text]) => <li key={name}><i /><span>{name}<small>{text}</small></span></li>)}</ul>
    </div>
  </Chapter>;
}

// The voice: how far a conversation takes it, then the real voice and the clone saying the same line. In Portuguese: a
// clone is made in one language and sounds most like the speaker in it, and Portuguese is Enrique's.
const round = 2 * Math.PI * 130, stages: [string, string][] = [['0 min', 'A borrowed voice'], ['2.5 min', 'First clone'], ['10 min', 'Second clone'], ['20 min', 'Final clone']];
function Voice() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  return <Chapter id="voice" number="06" label="Listen to both" topic="Your Voice" title="It Becomes Yours"
    text="Minutes of Portuguese speech in conversation; English has its own, shorter track. Each clone is built in one language and sounds most like you in it.">
    <div className="voice">
      <div ref={ref} className="card ring">
        <div className="dial">
          <svg viewBox="0 0 300 300" aria-hidden="true"><circle className="dotted" cx="150" cy="150" r="130" /><circle className="solid" cx="150" cy="150" r="130" strokeDasharray={round} strokeDashoffset={seen ? round * .5 : round} /></svg>
          <p><strong>20 min</strong>to the final clone</p>
        </div>
        <ol>{stages.map(([at, name]) => <li key={at}><b>{at}</b>{name}</li>)}</ol>
      </div>
      <div className="card listen">
        <p className="statement" lang="pt-BR">“Toda vez que a gente conversa, eu aprendo um pouco mais sobre quem você é.”</p>
        <p className="note">“Every time we talk, I learn a little more about who you are.”</p>
        <div className="pair"><p className="label">Enrique, recorded</p><Sample src={realVoice} label="the real voice" /></div>
        <div className="pair"><p className="label">The clone</p><Sample src={clonedVoice} label="the clone" /></div>
      </div>
    </div>
  </Chapter>;
}

function End() {
  return <footer className="end">
    <h2>The Future<br />Sounds Like You.</h2>
    <img className="end-portrait" src={front} alt="" loading="lazy" />
    <div className="end-foot"><img src={logo} alt="Talk2urself" /><p>A personal project by Enrique Fernandes, by invitation for now. To talk to it yourself, send a message.</p><Access>Request access on LinkedIn</Access></div>
  </footer>;
}

export default function Landing() {
  // One voice at a time: starting a sample stops the other one.
  useEffect(() => {
    const only = (event: Event) => document.querySelectorAll('audio').forEach((other) => { if (event.target instanceof HTMLAudioElement && other !== event.target) other.pause(); });
    document.addEventListener('play', only, true);
    return () => document.removeEventListener('play', only, true);
  }, []);
  return <main><Hero /><Manifesto /><Demo /><Vision /><Scope /><Product /><Anatomy /><Memories /><Voice /><End /></main>;
}
