import { useEffect, useRef } from 'react';

// Two still pictures, one over the other: the cursor (or a finger) melts the front one open like a liquid, showing the
// back one, and the opening flows and closes by itself. Without WebGL the front picture simply stays.
//
// A small buffer holds how open each spot is (red) and where it is flowing (green, blue). Every frame it is carried along
// that flow and fades, and the cursor's stroke is painted in. The picture is then cut where the buffer passes a threshold,
// which is what gives neighbouring drops their merging, liquid edge.
const vertex = 'attribute vec2 p; varying vec2 v; void main(){ v=p*.5+.5; gl_Position=vec4(p,0.,1.); }';
const noise = `
  vec2 hash(vec2 p){ p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453)*2.-1.; }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p), u=f*f*(3.-2.*f);
    return mix(mix(dot(hash(i),f),dot(hash(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(hash(i+vec2(0,1)),f-vec2(0,1)),dot(hash(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y); }`;
const flow = `precision highp float; varying vec2 v; uniform sampler2D was; uniform vec2 from, to, push, texel; uniform float aspect, radius, dt, time, on;
  ${noise}
  void main(){
    vec2 speed=(texture2D(was,v).gb-.5)*2.;
    vec2 drift=vec2(noise(v*5.+time*.25),noise(v*5.+40.-time*.22))*.035+vec2(0.,-.012);
    vec2 at=v-(speed*.55+drift)*dt;
    vec4 c=texture2D(was,at), blur=(texture2D(was,at+vec2(texel.x,0.))+texture2D(was,at-vec2(texel.x,0.))+texture2D(was,at+vec2(0.,texel.y))+texture2D(was,at-vec2(0.,texel.y)))*.25;
    c=mix(c,blur,.22);
    float open=max(0.,c.r-dt*(.2+.22*c.r)-.0016);
    vec2 run=(c.gb-.5)*2.*exp(-dt*1.7);
    vec2 a=(v-from)*vec2(aspect,1.), b=(to-from)*vec2(aspect,1.);
    float along=clamp(dot(a,b)/max(dot(b,b),1e-6),0.,1.), away=length(a-b*along);
    float wobble=1.+.38*noise(v*9.+time*.8);
    float stroke=(1.-smoothstep(radius*.15,radius*wobble,away))*on;
    open=max(open,stroke); run=mix(run,clamp(push,-1.,1.),stroke*.6);
    gl_FragColor=vec4(open,run*.5+.5,1.);
  }`;
const show = `precision highp float; varying vec2 v; uniform sampler2D was, front, back; uniform vec2 texel; uniform float time;
  ${noise}
  float at(vec2 p){ return texture2D(was,p).r; }
  void main(){
    vec2 ripple=vec2(noise(v*14.+time*.3),noise(v*14.+9.-time*.3))*.006;
    vec2 q=v+ripple; float m=at(q);
    vec2 slope=vec2(at(q+vec2(texel.x*1.5,0.))-at(q-vec2(texel.x*1.5,0.)),at(q+vec2(0.,texel.y*1.5))-at(q-vec2(0.,texel.y*1.5)));
    float open=smoothstep(.27,.31,m), lip=smoothstep(.1,.29,m)*(1.-smoothstep(.31,.52,m));
    // The liquid's raised edge bends the picture under it and catches the light.
    vec2 bend=slope*lip*.04; vec2 uv=vec2(v.x,1.-v.y)+vec2(bend.x,-bend.y);
    vec4 color=mix(texture2D(front,uv),texture2D(back,uv),open);
    float shine=pow(max(0.,dot(normalize(vec3(-slope*5.,.55)),normalize(vec3(-.5,.75,.55)))),14.)*lip;
    color.rgb+=vec3(.93,.87,1.)*shine*.5*color.a;
    gl_FragColor=color;
  }`;
const gridW = 240;
// How long the stroke stays wet under a cursor that stopped, and until everything has closed (ms).
const wetFor = 600, settleFor = 4200;

type Point = { x: number; y: number };

export default function LiquidReveal({ front, back, alt, className = '' }: { front: string; back: string; alt: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = host.current!, element = document.createElement('canvas');
    const context = element.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!context) return;
    const gl = context;
    element.setAttribute('aria-hidden', 'true'); box.append(element);
    let frame = 0, disposed = false, last = 0, clock = 0, movedAt = 0, ready = false, ratio = 1, gridH = 264;
    const build = (source: string) => {
      const program = gl.createProgram()!;
      for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, source]] as const) {
        const shader = gl.createShader(type)!; gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
      }
      gl.bindAttribLocation(program, 0, 'p'); gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) console.warn('Liquid reveal unavailable', gl.getProgramInfoLog(program));
      const places = new Map<string, WebGLUniformLocation | null>();
      return { program, at: (name: string) => { if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name)); return places.get(name)!; } };
    };
    const moving = build(flow), drawing = build(show);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const texture = () => {
      const made = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, made);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      return made;
    };
    let sides: { map: WebGLTexture; target: WebGLFramebuffer }[] = [];
    const still = () => {
      for (const side of sides) { gl.bindFramebuffer(gl.FRAMEBUFFER, side.target); gl.clearColor(0, 128 / 255, 128 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    const pictures = [texture(), texture()];
    const load = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = url; });
    function paint() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, element.width, element.height); gl.useProgram(drawing.program);
      [sides[0].map, ...pictures].forEach((map, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, map); });
      gl.uniform1i(drawing.at('was'), 0); gl.uniform1i(drawing.at('front'), 1); gl.uniform1i(drawing.at('back'), 2);
      gl.uniform2f(drawing.at('texel'), 1 / gridW, 1 / gridH); gl.uniform1f(drawing.at('time'), clock); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function size() {
      const density = Math.min(2, devicePixelRatio || 1), w = Math.round(box.clientWidth * density), h = Math.round(box.clientHeight * density);
      if (w && h && (element.width !== w || element.height !== h)) { element.width = w; element.height = h; if (ready) paint(); }
    }
    let goal: Point | null = null, tip: Point | null = null;
    function step(now: number) {
      const dt = Math.min(.033, Math.max(.004, (now - last) / 1000)); last = now; clock += dt;
      const before = tip ?? goal;
      if (goal) { const pull = 1 - Math.exp(-dt * 13); tip = tip ? { x: tip.x + (goal.x - tip.x) * pull, y: tip.y + (goal.y - tip.y) * pull } : { ...goal }; }
      const dx = tip && before ? tip.x - before.x : 0, dy = tip && before ? tip.y - before.y : 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, sides[1].target); gl.viewport(0, 0, gridW, gridH); gl.useProgram(moving.program);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sides[0].map); gl.uniform1i(moving.at('was'), 0);
      gl.uniform2f(moving.at('from'), before?.x ?? -9, before?.y ?? -9); gl.uniform2f(moving.at('to'), tip?.x ?? -9, tip?.y ?? -9);
      gl.uniform2f(moving.at('push'), dx / dt * .35, dy / dt * .35); gl.uniform2f(moving.at('texel'), 1 / gridW, 1 / gridH);
      gl.uniform1f(moving.at('aspect'), ratio); gl.uniform1f(moving.at('radius'), .15); gl.uniform1f(moving.at('dt'), dt);
      gl.uniform1f(moving.at('time'), clock); gl.uniform1f(moving.at('on'), goal && now - movedAt < wetFor ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); sides.reverse(); paint();
      // Nothing left to flow: stop drawing until the cursor comes back.
      if (now - movedAt < settleFor) frame = requestAnimationFrame(step); else { frame = 0; tip = null; still(); paint(); }
    }
    // The whole hero listens, so the stroke enters the picture from outside rather than popping up inside it.
    const listener = box.closest('section') ?? box;
    const move = (event: Event) => {
      const { clientX, clientY } = event as PointerEvent, rect = box.getBoundingClientRect();
      goal = { x: (clientX - rect.left) / rect.width, y: 1 - (clientY - rect.top) / rect.height };
      movedAt = performance.now();
      if (!frame) { last = movedAt; frame = requestAnimationFrame(step); }
    };
    const away = () => { goal = null; tip = null; };
    const observer = new ResizeObserver(size);
    Promise.all([load(front), load(back)]).then((images) => {
      if (disposed || gl.isContextLost()) return;
      ratio = images[0].naturalWidth / images[0].naturalHeight; gridH = Math.round(gridW / ratio); box.style.aspectRatio = String(ratio);
      sides = [0, 1].map(() => {
        const map = texture(), target = gl.createFramebuffer()!;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gridW, gridH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
        return { map, target };
      });
      still(); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      const limit = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
      images.forEach((image, i) => {
        // Drawings have no pixels of their own, and very large files would not fit: both go through a canvas.
        const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight)), copy = document.createElement('canvas');
        copy.width = Math.round(image.naturalWidth * scale); copy.height = Math.round(image.naturalHeight * scale);
        copy.getContext('2d')!.drawImage(image, 0, 0, copy.width, copy.height);
        gl.bindTexture(gl.TEXTURE_2D, pictures[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, copy);
      });
      size(); ready = true; paint(); box.dataset.live = 'true'; observer.observe(box);
      listener.addEventListener('pointermove', move); listener.addEventListener('pointerdown', move); listener.addEventListener('pointerleave', away);
      element.addEventListener('webglcontextlost', () => { cancelAnimationFrame(frame); delete box.dataset.live; });
    }).catch(() => { /* The plain picture stays. */ });
    return () => {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); delete box.dataset.live; element.remove();
      listener.removeEventListener('pointermove', move); listener.removeEventListener('pointerdown', move); listener.removeEventListener('pointerleave', away);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [front, back]);
  return <div ref={host} className={`liquid ${className}`}><img src={front} alt={alt} draggable={false} /></div>;
}
