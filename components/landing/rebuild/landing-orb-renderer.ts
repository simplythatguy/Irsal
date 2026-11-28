// The landing's copy of Studio v2's voice orb renderer, in Irsal blue, so the
// landing renders the same wherever it ships. Keep it in step with
// components/studio/voice-orb-renderer.ts.
const vertexSource = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform float time;
uniform float energy;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float field(vec2 p) {
  float value = 0.0, weight = 0.5;
  for (int i = 0; i < 3; i++) {
    value += weight * noise(p);
    p = p * 2.03 + vec2(4.7, 9.2);
    weight *= 0.45;
  }
  return value;
}
void main() {
  vec2 p = uv * 1.8;
  // Two independently advecting fields deform the colour boundaries. There
  // is no rigid geometry or rotation of the image/coordinate system.
  vec2 flow = vec2(
    field(p + vec2(time * 0.23, -time * 0.31)),
    field(p + vec2(5.2 - time * 0.27, 1.3 + time * 0.19))
  );
  vec2 fold = vec2(
    field(p + 2.1 * flow + vec2(1.7, 9.2 + time * 0.16)),
    field(p + 1.8 * flow + vec2(8.3 - time * 0.18, 2.8))
  );
  float water = field(p + (2.0 + energy * 0.4) * fold);
  float tide = water + (uv.y - 0.5) * 0.27;
  vec3 deep = vec3(0.13, 0.16, 0.58);
  vec3 brand = vec3(0.32, 0.40, 0.92);
  vec3 bright = vec3(0.47, 0.70, 1.0);
  vec3 light = vec3(0.87, 0.93, 1.0);
  vec3 color = mix(deep, brand, smoothstep(0.20, 0.49, tide));
  color = mix(color, bright, smoothstep(0.43, 0.64, tide));
  float crest = smoothstep(0.48, 0.56, tide) - smoothstep(0.58, 0.69, tide);
  color = mix(color, light, crest * 0.87);
  float rim = smoothstep(0.27, 0.73, distance(uv, vec2(0.42, 0.57)));
  color *= 1.0 - rim * 0.13;
  gl_FragColor = vec4(color, 1.0);
}`;

export function createVoiceOrbRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  function compile(type: number, source: string) {
    if (!gl) return null;
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  }
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const release = () => {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  if (!vertex || !fragment || !program || !buffer) {
    release();
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    release();
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const timeUniform = gl.getUniformLocation(program, 'time');
  const energyUniform = gl.getUniformLocation(program, 'energy');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const forcedColors = matchMedia('(forced-colors: active)');
  let frame = 0;
  let previous = 0;
  let time = 0;
  let level = 0;
  let energy = 0;
  let moving = true;
  let lost = false;
  const reduced = () => reducedMotion.matches || document.documentElement.dataset.reduceMotion === 'true';
  const canMove = () => moving && !lost && !reduced() && !forcedColors.matches && !document.hidden;
  const draw = () => {
    gl.uniform1f(timeUniform, time);
    gl.uniform1f(energyUniform, reduced() ? 0 : energy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.dataset.renderer = 'webgl';
  };
  const tick = (now: number) => {
    frame = 0;
    if (!canMove()) return;
    const elapsed = now - previous;
    // Cap this small decorative canvas at 30fps, independently of display Hz.
    if (elapsed >= 1000 / 30) {
      const dt = Math.min(elapsed / 1000, 0.08);
      previous = now;
      energy += (level - energy) * (1 - Math.exp(-dt * 9));
      time += dt * (0.55 + energy * 1.8);
      draw();
    }
    frame = requestAnimationFrame(tick);
  };
  const refresh = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (lost || document.hidden || forcedColors.matches) return;
    draw();
    if (canMove()) {
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  const contextLost = () => {
    lost = true;
    cancelAnimationFrame(frame);
    canvas.dataset.renderer = 'fallback';
  };
  canvas.addEventListener('webglcontextlost', contextLost);
  reducedMotion.addEventListener('change', refresh);
  forcedColors.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  refresh();
  return {
    setLevel(value: number) { level = Math.max(0, Math.min(1, value)); },
    setMoving(value: boolean) {
      if (moving === value) return;
      moving = value;
      refresh();
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', contextLost);
      reducedMotion.removeEventListener('change', refresh);
      forcedColors.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      release();
    },
  };
}
