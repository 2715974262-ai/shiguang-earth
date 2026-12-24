/* Depth-tested WebGL sphere and regional imagery patches. The map overlay shares its camera. */
function earthMesh(parallels, meridians, bounds = [-180, 90, 180, -90]) {
  const [west, north, east, south] = bounds;
  const vertices = new Float32Array((parallels + 1) * (meridians + 1) * 5);
  const triangles = new Uint16Array(parallels * meridians * 6);
  const rad = Math.PI / 180;
  let vertex = 0, index = 0;
  for (let row = 0; row <= parallels; row++) {
    const v = row / parallels;
    const latitude = (north + (south - north) * v) * rad;
    const cosLat = Math.cos(latitude);
    for (let col = 0; col <= meridians; col++) {
      const u = col / meridians;
      const longitude = (west + (east - west) * u) * rad;
      vertices[vertex++] = cosLat * Math.cos(longitude);
      vertices[vertex++] = Math.sin(latitude);
      vertices[vertex++] = cosLat * Math.sin(longitude);
      vertices[vertex++] = u;
      vertices[vertex++] = v;
      if (row === parallels || col === meridians) continue;
      const a = row * (meridians + 1) + col;
      const b = a + meridians + 1;
      triangles.set([a, b, a + 1, a + 1, b, b + 1], index);
      index += 6;
    }
  }
  return { vertices, triangles };
}

function earthCamera(latitude, longitude) {
  const lat = latitude * Math.PI / 180, lon = longitude * Math.PI / 180;
  return [
    -Math.sin(lon), 0, Math.cos(lon),
    -Math.sin(lat) * Math.cos(lon), Math.cos(lat), -Math.sin(lat) * Math.sin(lon),
    Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)
  ];
}

const earthVertexSource = [
  'attribute vec3 position;',
  'attribute vec2 texcoord;',
  'uniform PRECISION vec3 east, north, front;',
  'uniform vec2 scale, center;',
  'uniform float depthBias;',
  'varying PRECISION vec3 world;',
  'varying PRECISION vec2 uv;',
  'void main() {',
  '  vec2 plane = vec2(dot(east, position), dot(north, position));',
  '  gl_Position = vec4(center + scale * plane, -0.9 * dot(front, position) - depthBias, 1.0);',
  '  world = position;',
  '  uv = texcoord;',
  '}'
].join('\n');

const earthFragmentSource = [
  'precision PRECISION float;',
  'uniform sampler2D surface;',
  'uniform PRECISION vec3 sun, front;',
  'uniform float lightMode;',
  'varying PRECISION vec3 world;',
  'varying PRECISION vec2 uv;',
  'void main() {',
  '  vec3 n = normalize(world);',
  '  float viewDot = dot(n, front);',
  '  if (viewDot < 0.0) discard;',
  '  vec3 albedo = texture2D(surface, uv).rgb;',
  '  float incidence = dot(n, sun);',
  '  float daylight = smoothstep(-0.085, 0.095, incidence);',
  '  vec3 night = albedo * vec3(0.14, 0.20, 0.32) + vec3(0.006, 0.010, 0.022);',
  '  vec3 day = albedo * (0.95 + 0.14 * max(0.0, incidence));',
  '  float twilight = smoothstep(-0.11, 0.0, incidence) * smoothstep(0.14, 0.0, incidence);',
  '  vec3 twilightTint = vec3(0.32, 0.14, 0.09) * twilight * 0.45;',
  '  vec3 realtimeColor = mix(night, day, daylight) + twilightTint;',
  '  vec3 fullDayColor = albedo * (0.94 + 0.12 * viewDot);',
  '  vec3 nocturnalColor = albedo * vec3(0.24, 0.32, 0.48) + vec3(0.012, 0.018, 0.036);',
  '  vec3 color = lightMode > 1.5 ? nocturnalColor : (lightMode > 0.5 ? fullDayColor : realtimeColor);',
  '  float fresnel = pow(1.0 - clamp(viewDot, 0.0, 1.0), 3.1);',
  '  float atmosBright = lightMode > 1.5 ? 0.48 : (lightMode > 0.5 ? 0.85 : mix(0.38, 0.95, daylight));',
  '  vec3 atmosColor = mix(vec3(0.28, 0.46, 0.84), vec3(0.46, 0.72, 1.0), atmosBright);',
  '  color += atmosColor * fresnel * (0.42 * atmosBright + 0.12);',
  '  gl_FragColor = vec4(color, 1.0);',
  '}'
].join('\n');

function createEarthSurface(host, before, onChange) {
  const canvas = document.createElement('canvas');
  canvas.className = 'earth-surface';
  canvas.setAttribute('aria-hidden', 'true');
  let gl;
  try { gl = canvas.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return null; }
  if (!gl) return null;

  const baseImage = new Image();
  let scene = null, revision = 0, frameKey = '', redrawFrame = 0;
  const tiles = createEarthTileLoader(invalidate);
  const gpuTiles = new Map();

  function invalidate() {
    revision++;
    if (!redrawFrame) redrawFrame = requestAnimationFrame(() => {
      redrawFrame = 0;
      onChange();
    });
  }

  function shader(type, source, precision) {
    const compiled = gl.createShader(type);
    gl.shaderSource(compiled, source.replaceAll('PRECISION', precision));
    gl.compileShader(compiled);
    if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(compiled));
    return compiled;
  }

  function allocateMesh({ vertices, triangles }, image) {
    const positions = gl.createBuffer(), indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    return { positions, indices, count: triangles.length, texture: upload(image) };
  }

  function upload(image) {
    let source = image;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (source && (source.naturalWidth > max || source.naturalHeight > max)) {
      source = document.createElement('canvas');
      const scale = Math.min(max / image.naturalWidth, max / image.naturalHeight);
      source.width = Math.floor(image.naturalWidth * scale);
      source.height = Math.floor(image.naturalHeight * scale);
      const ctx = source.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, source.width, source.height);
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    if (source) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      const isPowerOfTwo = n => n > 0 && (n & (n - 1)) === 0;
      if (isPowerOfTwo(source.naturalWidth || source.width) && isPowerOfTwo(source.naturalHeight || source.height)) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0,0,0,255]));
    }
    return texture;
  }

  function initialize() {
    if (!baseImage.naturalWidth || gl.isContextLost()) return;
    try {
      const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ? 'highp' : 'mediump';
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, earthVertexSource, precision));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, earthFragmentSource, precision));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      const attribute = Object.fromEntries(['position','texcoord'].map(name => [name,gl.getAttribLocation(program,name)]));
      const uniform = Object.fromEntries(['center','scale','east','north','front','surface','sun','depthBias','lightMode']
        .map(name => [name,gl.getUniformLocation(program,name)]));
      gl.enableVertexAttribArray(attribute.position);
      gl.enableVertexAttribArray(attribute.texcoord);
      gl.activeTexture(gl.TEXTURE0);
      const base = allocateMesh(earthMesh(96,192), baseImage);
      gl.uniform1i(uniform.surface, 0);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Earth texture could not be uploaded');
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clearColor(0, 0, 0, 0);
      scene = { program, uniform, attribute, base };
      frameKey = '';
    } catch (error) {
      scene = null;
      console.warn('Using the fallback globe:', error);
    }
    canvas.hidden = !scene;
  }

  function drawMesh(mesh) {
    const { attribute } = scene;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.positions);
    gl.vertexAttribPointer(attribute.position, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(attribute.texcoord, 2, gl.FLOAT, false, 20, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
    gl.bindTexture(gl.TEXTURE_2D, mesh.texture);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  function drawTiles() {
    const images = tiles.images();
    if (!images.length) return;
    gl.uniform1f(scene.uniform.depthBias, 0.00034);
    for (const entry of images) {
      let patch = gpuTiles.get(entry.id);
      if (!patch) {
        patch = allocateMesh(earthMesh(16,16,earthTerrainTileBounds(entry)), entry.image);
        gpuTiles.set(entry.id, patch);
      } else {
        gpuTiles.delete(entry.id);
        gpuTiles.set(entry.id, patch);
      }
      drawMesh(patch);
    }
    while (gpuTiles.size > 52) {
      const [id, patch] = gpuTiles.entries().next().value;
      gl.deleteBuffer(patch.positions);
      gl.deleteBuffer(patch.indices);
      gl.deleteTexture(patch.texture);
      gpuTiles.delete(id);
    }
  }

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    scene = null;
    tiles.reset();
    gpuTiles.clear();
    canvas.hidden = true;
    invalidate();
  });
  canvas.addEventListener('webglcontextrestored', () => { initialize(); invalidate(); });
  baseImage.onload = () => { initialize(); invalidate(); };
  baseImage.onerror = invalidate;
  host.insertBefore(canvas, before);
  canvas.hidden = true;
  baseImage.src = earthTextureData;

  return {
    canvas,
    paint(view) {
      if (!scene || gl.isContextLost()) return false;
      const { w, h, dpr, cx, cy, radius, latitude, longitude, lightMode = 0 } = view;
      const axes = earthCamera(latitude, longitude);
      tiles.schedule(view, axes);
      const minute = Math.floor(Date.now() / 30000);
      const key = [w,h,dpr,cx,cy,radius,latitude,longitude,lightMode,minute,revision].join('/');
      if (key === frameKey) return true;
      frameKey = key;
      const width = Math.round(w*dpr), height = Math.round(h*dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const { uniform, base } = scene;
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(uniform.center, 2*cx/w - 1, 1 - 2*cy/h);
      gl.uniform2f(uniform.scale, 2*radius/w, 2*radius/h);
      gl.uniform3fv(uniform.east, axes.slice(0,3));
      gl.uniform3fv(uniform.north, axes.slice(3,6));
      gl.uniform3fv(uniform.front, axes.slice(6,9));
      gl.uniform3fv(uniform.sun, earthSunDirection(minute * 30000));
      gl.uniform1f(uniform.lightMode, lightMode);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(uniform.depthBias, 0);
      drawMesh(base);
      if (view.zoom >= 2.25) drawTiles();
      return true;
    }
  };
}
