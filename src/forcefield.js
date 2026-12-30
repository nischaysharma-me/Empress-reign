import * as THREE from 'three';

const FORCEFIELD_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FORCEFIELD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uOvercharge;
  uniform float uOpacity;

  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  // Distance to nearest hexagon edge in 2D honeycomb space
  float hexEdgeDist(vec2 p) {
    const vec2 s = vec2(1.0, 1.7320508);
    vec2 a = mod(p, s) - s * 0.5;
    vec2 b = mod(p - s * 0.5, s) - s * 0.5;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    vec2 av = abs(gv);
    float d = max(av.x, dot(av, normalize(vec2(1.0, 1.7320508))));
    return 0.5 - d;
  }

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);
    if (!gl_FrontFacing) N = -N;

    // Crisp sci-fi/arcane Fresnel rim
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.25);

    // Spherical hex projection without pole pinching artifacts
    vec3 np = normalize(vLocalPos);
    float theta = atan(np.z, np.x);
    float phi = asin(clamp(np.y, -1.0, 1.0));
    float density = mix(10.0, 13.5, uOvercharge);
    vec2 hexUv = vec2(theta * 1.9, phi * 3.0) * (density * 0.32);
    hexUv.y += uTime * (0.18 + uOvercharge * 0.22);

    float edge = hexEdgeDist(hexUv);
    float hexLine = smoothstep(0.085, 0.015, edge);
    float hexFill = smoothstep(0.28, 0.02, edge) * 0.22;

    // Travelling vertical energy scan-wave & shimmer pulse
    float scan = sin(np.y * 11.0 - uTime * (4.2 + uOvercharge * 3.2)) * 0.5 + 0.5;
    scan = pow(scan, 4.0);
    float pulse = 0.82 + 0.18 * sin(uTime * (5.0 + uOvercharge * 4.0) + np.y * 4.0);

    float energy = fresnel * 1.25 + hexLine * (0.52 + scan * 0.55 + fresnel * 0.45) + hexFill + scan * 0.22;
    energy *= pulse * (1.0 + uOvercharge * 0.38);

    vec3 baseCol = mix(uColor, uRimColor, clamp(fresnel * 0.85 + scan * 0.45 + uOvercharge * 0.28, 0.0, 1.0));
    vec3 finalCol = mix(baseCol, vec3(1.0), clamp(hexLine * scan * 0.65 + pow(fresnel, 3.0) * 0.45, 0.0, 0.85));

    float alpha = clamp((fresnel * 0.72 + hexLine * 0.48 + scan * 0.16 + 0.06) * uOpacity * (1.0 + uOvercharge * 0.25), 0.0, 0.92);
    gl_FragColor = vec4(finalCol * (1.15 + uOvercharge * 0.35), alpha);
  }
`;

/**
 * Creates a real-time GLSL Hexagonal Energy Forcefield material for character shields.
 */
export function createForcefieldMaterial(colorHex = 0x27f584, rimHex = null, opacity = 0.82) {
  const base = new THREE.Color(colorHex);
  const rim = rimHex !== null
    ? new THREE.Color(rimHex)
    : base.clone().lerp(new THREE.Color(0xffffff), 0.55);

  return new THREE.ShaderMaterial({
    vertexShader: FORCEFIELD_VERT,
    fragmentShader: FORCEFIELD_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: base },
      uRimColor: { value: rim },
      uOvercharge: { value: 0 },
      uOpacity: { value: opacity }
    }
  });
}

const VOID_DOME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFade;

  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  float hexEdgeDist(vec2 p) {
    const vec2 s = vec2(1.0, 1.7320508);
    vec2 a = mod(p, s) - s * 0.5;
    vec2 b = mod(p - s * 0.5, s) - s * 0.5;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    vec2 av = abs(gv);
    return 0.5 - max(av.x, dot(av, normalize(vec2(1.0, 1.7320508))));
  }

  void main() {
    if (vLocalPos.y < -0.02) discard; // Crisp hemisphere above arena floor

    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);
    if (!gl_FrontFacing) N = -N;

    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.0);

    vec3 np = normalize(vLocalPos);
    float theta = atan(np.z, np.x);
    float swirl = sin(theta * 6.0 + np.y * 9.0 - uTime * 3.4) * 0.5 + 0.5;
    float vortex = sin(theta * 3.0 - np.y * 7.0 + uTime * 2.2) * 0.5 + 0.5;

    vec2 hexUv = vec2(theta * 3.2 + uTime * 0.12, np.y * 7.5 - uTime * 0.28);
    float hexLine = smoothstep(0.075, 0.012, hexEdgeDist(hexUv));

    // Ground intersection energy ring
    float groundRim = smoothstep(0.18, 0.0, vLocalPos.y);

    vec3 abyss = vec3(0.02, 0.05, 0.08);
    vec3 emerald = vec3(0.15, 0.96, 0.52);
    vec3 violet = vec3(0.62, 0.28, 0.98);

    vec3 plasma = mix(violet, emerald, clamp(swirl * 0.72 + groundRim * 0.4, 0.0, 1.0));
    float glow = fresnel * 0.95 + hexLine * (0.38 + vortex * 0.35) + groundRim * 1.15 + pow(swirl * vortex, 2.0) * 0.35;
    vec3 col = mix(abyss, plasma, clamp(glow, 0.0, 1.0));

    float alpha = clamp((0.26 + fresnel * 0.52 + hexLine * 0.28 + groundRim * 0.55) * uFade, 0.0, 0.88);
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Creates the Null-Void Event-Horizon Dome shader (dark abyssal interior + emerald-violet hex horizon).
 */
export function createVoidDomeMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: FORCEFIELD_VERT,
    fragmentShader: VOID_DOME_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFade: { value: 1.0 }
    }
  });
}
