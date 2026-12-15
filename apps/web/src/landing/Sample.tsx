import { useEffect, useRef, useState } from 'react';

// A voice sample that draws its own waveform while it plays.
export default function Sample({ src, label }: { src: string; label: string }) {
  const audio = useRef<HTMLAudioElement>(null), canvas = useRef<HTMLCanvasElement>(null), [playing, setPlaying] = useState(false);
  const graph = useRef<{ analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> } | null>(null);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const draw = () => {
      const element = canvas.current, context = element?.getContext('2d'), node = graph.current;
      if (element && context && node) {
        node.analyser.getByteTimeDomainData(node.data);
        const { width, height } = element; context.clearRect(0, 0, width, height);
        context.strokeStyle = '#8724fb'; context.lineWidth = 2; context.beginPath();
        node.data.forEach((value, i) => { const x = i / (node.data.length - 1) * width, y = (value / 255) * height; if (i) context.lineTo(x, y); else context.moveTo(x, y); });
        context.stroke();
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  function toggle() {
    const element = audio.current!;
    if (!graph.current) {
      const context = new AudioContext(), analyser = context.createAnalyser(); analyser.fftSize = 1024;
      context.createMediaElementSource(element).connect(analyser); analyser.connect(context.destination);
      graph.current = { analyser, data: new Uint8Array(analyser.fftSize) };
    }
    if (element.paused) { void element.play(); } else { element.pause(); }
  }
  return <div className="sample">
    <button className={`play${playing ? ' on' : ''}`} onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} ${label}`}>{playing ? '❚❚' : '▶'}</button>
    <canvas ref={canvas} width={480} height={64} />
    <audio ref={audio} src={src} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
  </div>;
}
