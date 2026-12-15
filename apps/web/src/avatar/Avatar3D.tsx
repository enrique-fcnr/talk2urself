import { useEffect, useRef, useState, type RefObject } from 'react';
import { mountKelly, type BrainProbe } from './kelly';
import type { AvatarPlayback } from '../../../../shared/lip-sync';
import type { ConversationState } from '../../../../shared/protocol';
// Spacing between the page text and the top of Kelly's head, in pixels.
const textGap=16;
export default function Avatar3D({ playbackRef, state, recording, theme, brainProbe, hero = false, brainLocator, onNewMemory, subjectTop, restBelow, micLevel, brainOut = false, invite = false }: { playbackRef: RefObject<AvatarPlayback | null>; state: ConversationState; recording: boolean; theme: 'light' | 'dark'; brainProbe?: RefObject<BrainProbe | null>; 
  // Home screen: Kelly alone in the centre as a large portrait, running off the bottom of the page.
  hero?: boolean;
  brainLocator?: RefObject<(() => { x: number; y: number } | null) | null>; onNewMemory?: () => void;
  subjectTop?: RefObject<(() => number | null) | null>;
  // Space kept clear at the bottom during the conversation.
  restBelow?: number;
  micLevel?: () => number; brainOut?: boolean; invite?: boolean }) {
  const host=useRef<HTMLDivElement>(null),stateRef=useRef(state),recordingRef=useRef(recording),themeRef=useRef(theme);
  const heroRef=useRef(hero),newMemoryRef=useRef(onNewMemory),restRef=useRef(restBelow),micRef=useRef(micLevel),outRef=useRef(brainOut),inviteRef=useRef(invite); micRef.current=micLevel; outRef.current=brainOut; inviteRef.current=invite; newMemoryRef.current=onNewMemory; restRef.current=restBelow; heroRef.current=hero;
  const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
  stateRef.current=state; recordingRef.current=recording; themeRef.current=theme;
  useEffect(()=>{
    if(!host.current)return;
    try { return mountKelly(host.current,{getPlayback:()=>playbackRef.current,getState:()=>stateRef.current,getRecording:()=>recordingRef.current,getMicLevel:()=>micRef.current?.() ?? 0,getBrainOut:()=>outRef.current,getInvite:()=>inviteRef.current,getTheme:()=>themeRef.current,
      // The conversation's framing does not depend on the home screen's copy: room for the captions above, a small rest below.
      getHeadroom:()=>innerWidth<700 ? 120 : textGap*2,
      getFootroom:()=>restRef.current ?? 28,
      // The reference portrait: the head starts a quarter of the way down and leaves room for the shoulders. Narrow screens
      // keep the copy on top, so she starts lower and is sized by the width.
      getHero:()=>{ if (!heroRef.current) return null; const h=innerHeight, w=innerWidth;
        return w<800 ? { top:h*.42,height:Math.min(h*.27,w*.56) } : { top:h*.265,height:Math.min(h*.39,w*.3) }; },
      portrait:true,onReady:()=>setReady(true),onBrainProbe:(probe)=>{ if (brainProbe) brainProbe.current=probe; },onBrainLocator:(locate)=>{ if (brainLocator) brainLocator.current=locate; },onNewMemory:()=>newMemoryRef.current?.(),onSubjectTop:(locate)=>{ if (subjectTop) subjectTop.current=locate; },onError:()=>setFailed(true)}); }
    catch { setFailed(true); }
  },[playbackRef]);
  // Kelly fades in once loaded; the still image only stands in when 3D is unavailable.
  return <><div ref={host} className={`avatar-3d${ready && !failed ? ' ready' : ''}`} aria-hidden="true" />{failed ? <img src={`/avatars/${state==='idle' ? 'sleeping' : 'awake'}.png`} className="avatar-image visible" alt="" aria-hidden="true" /> : null}</>;
}
