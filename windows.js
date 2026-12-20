// Hero: a building at night whose lit windows spell כיף. One fragment shader, no library.
// Without WebGL the page shows the word as plain text instead (.no-gl in style.css).

const canvas = document.querySelector('.hero canvas');
const sign = document.querySelector('.sign');
const hero = canvas.parentElement;
let still = matchMedia('(prefers-reduced-motion: reduce)').matches;
// A software renderer would run this shader on the CPU; those devices get the plain word instead.
const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });

// The windows beside the posted plans come on when the top of the list rises into the upper part
// of the screen, and go dark when it drops back out of it (style.css, .wait). The switch is that
// high so the whole list is on screen for both.
// shortcut: on a window taller than about 1700px the page ends before the list gets that high,
// so they never light; compute the line from the page height if that ever matters. Once you are past the list they stay lit.
const plans = document.querySelector('.posts ul');
plans.classList.add('wait');
new IntersectionObserver(([e]) => {
  plans.classList.toggle('wait', !e.isIntersecting && e.boundingClientRect.top > 0);
}, { rootMargin: '0px 0px -62% 0px' }).observe(plans);

const FRAG = `
precision highp float;
uniform vec2 uRes, uGrid, uMouse;
uniform float uTime, uReveal;
uniform sampler2D uMask;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 g = uv * uGrid;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float r = hash(id), r2 = hash(id + 17.0);

  // Windows inside the word come on one by one as uReveal rises.
  float word = smoothstep(0.3, 0.75, texture2D(uMask, (id + 0.5) / uGrid).r);
  word *= smoothstep(r2 * 0.8, r2 * 0.8 + 0.12, uReveal);

  // A few neighbors are home too, each on a slow schedule of their own.
  float home = step(0.955, r) * smoothstep(-0.1, 0.1, sin(uTime * (0.08 + r2 * 0.12) + r2 * 40.0)) * 0.5;
  home *= step(uv.y, 0.9); // none behind the top bar, where one reads as a stray logo mark

  // Someone notices you walking past.
  vec2 d = (id + 0.5 - uMouse * uGrid) * vec2(0.72, 1.0);
  float near = smoothstep(3.2, 0.0, length(d)) * step(0.35, r2) * 0.55;

  float lit = max(word, max(home, near));

  // Over the word itself the party notices you: its windows flare, and a ripple runs out from the pointer.
  float hover = smoothstep(8.0, 0.0, length(d)) * word;

  // Pane with a mullion and a transom bar.
  vec2 px = uGrid / uRes;
  vec2 a = abs(f - 0.5);
  float pane = smoothstep(0.31 + px.x, 0.31 - px.x, a.x) * smoothstep(0.37 + px.y, 0.37 - px.y, a.y);
  pane *= smoothstep(0.02, 0.02 + px.x * 2.0, a.x) * smoothstep(0.018, 0.018 + px.y * 2.0, abs(f.y - 0.66));

  vec3 wall = vec3(0.059, 0.090, 0.082);
  vec3 dark = vec3(0.095, 0.138, 0.126);
  vec3 warm = mix(vec3(0.83, 0.69, 0.42), vec3(0.97, 0.84, 0.60), r);
  warm *= (0.82 + 0.18 * f.y) * (1.0 - 0.05 * sin(uTime * 2.3 + r * 50.0));
  warm = mix(warm, vec3(1.0, 0.96, 0.84), hover * 0.7) * (1.0 + hover * (0.3 + 0.3 * sin(length(d) * 1.5 - uTime * 6.0)));

  vec3 col = mix(wall, mix(dark, warm, lit), pane);
  // Light spilling onto the wall around the word.
  col += vec3(0.83, 0.69, 0.42) * texture2D(uMask, uv).r * uReveal * 0.06 * (1.0 - pane);
  gl_FragColor = vec4(col, 1.0);
}`;

function start() {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);

  const u = (name) => gl.getUniformLocation(prog, name);
  const [uRes, uGrid, uMouse, uTime, uReveal] = ['uRes', 'uGrid', 'uMouse', 'uTime', 'uReveal'].map(u);

  const mask = document.createElement('canvas');
  const ctx = mask.getContext('2d');
  let mouse = [-1, -1];
  let lit = still ? 1 : 0; // how far the load sequence has got, 0..1
  let litFrom = 0;
  let raf = 0;
  let visible = true;
  let heroH = 1;
  let drawn = 0;

  // One mask pixel per window: draw the word where .sign sits, at window resolution.
  function layout() {
    const w = hero.clientWidth;
    const h = (heroH = hero.clientHeight);
    const dpr = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);

    const cellH = w < 800 ? 14 : 27; // small enough on a phone that the three letters stay apart
    const rows = Math.round(h / cellH);
    const cols = Math.round(w / (cellH * 0.72));
    mask.width = cols;
    mask.height = rows;

    const box = sign.getBoundingClientRect();
    const top = box.top - hero.getBoundingClientRect().top;
    ctx.setTransform(cols / w, 0, 0, rows / h, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.font = '900 100px "Frank Ruhl Libre"';
    const m = ctx.measureText('כיף');
    const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const size = 100 * Math.min(box.width / m.width, box.height / inkH);
    ctx.font = `900 ${size}px "Frank Ruhl Libre"`;
    const ascent = (m.actualBoundingBoxAscent * size) / 100;
    ctx.fillText('כיף', box.left + box.width / 2, top + (box.height - (inkH * size) / 100) / 2 + ascent);

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform2f(uGrid, cols, rows);
    gl.drawArrays(gl.TRIANGLES, 0, 3); // resizing cleared the canvas; don't show a black frame
  }

  function draw(now) {
    raf = !still && visible && !document.hidden ? requestAnimationFrame(draw) : 0;
    // Nothing here moves fast, so 30 frames a second is enough, also on 120Hz phones.
    if (now - drawn < 30) return;
    drawn = now;
    if (!still) {
      litFrom ||= now;
      lit = Math.min(1, (now - litFrom) / 2600);
    }
    // The word goes dark again as the hero scrolls away.
    const gone = still ? 0 : Math.min(1, Math.max(0, scrollY / (heroH * 0.7)));
    gl.uniform1f(uReveal, lit * (1 - gone));
    gl.uniform1f(uTime, still ? 0 : now / 1000);
    gl.uniform2f(uMouse, mouse[0], mouse[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(draw); };

  // Phones drop the context when a tab sits in the background: stop, and show the plain word.
  canvas.addEventListener('webglcontextlost', () => {
    still = true;
    cancelAnimationFrame(raf);
    document.documentElement.classList.add('no-gl');
  });
  // The observer also fires once on observe, which is the first layout.
  new ResizeObserver(() => { layout(); wake(); }).observe(hero);
  if (still) return;

  // Nothing is drawn while the hero is off screen or the tab is hidden.
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(hero);
  document.addEventListener('visibilitychange', wake);
  hero.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse = [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
  });
  hero.addEventListener('pointerleave', () => { mouse = [-1, -1]; });
}

if (!gl) {
  document.documentElement.classList.add('no-gl');
} else {
  // The mask is drawn with the page's font, so wait for the Hebrew file.
  document.fonts.load('900 100px "Frank Ruhl Libre"', 'כיף').then(start).catch((e) => {
    console.error(e);
    document.documentElement.classList.add('no-gl');
  });
}
