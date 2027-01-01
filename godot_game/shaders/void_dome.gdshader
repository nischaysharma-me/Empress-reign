shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled, unshaded;

// Null-Void Event-Horizon Dome (direct port of createVoidDomeMaterial in src/forcefield.js)

uniform float fade : hint_range(0.0, 1.0) = 1.0;

varying vec3 v_local_pos;

float hex_edge_dist(vec2 p) {
	const vec2 s = vec2(1.0, 1.7320508);
	vec2 a = mod(p, s) - s * 0.5;
	vec2 b = mod(p - s * 0.5, s) - s * 0.5;
	vec2 gv = dot(a, a) < dot(b, b) ? a : b;
	vec2 av = abs(gv);
	return 0.5 - max(av.x, dot(av, normalize(vec2(1.0, 1.7320508))));
}

void vertex() {
	v_local_pos = VERTEX;
}

void fragment() {
	if (v_local_pos.y < -0.02) {
		discard;
	}

	float ndv = clamp(abs(dot(normalize(NORMAL), normalize(VIEW))), 0.0, 1.0);
	float fresnel = pow(1.0 - ndv, 2.0);

	vec3 np = normalize(v_local_pos);
	float theta = atan(np.z, np.x);
	float swirl = sin(theta * 6.0 + np.y * 9.0 - TIME * 3.4) * 0.5 + 0.5;
	float vortex = sin(theta * 3.0 - np.y * 7.0 + TIME * 2.2) * 0.5 + 0.5;

	vec2 hex_uv = vec2(theta * 3.2 + TIME * 0.12, np.y * 7.5 - TIME * 0.28);
	float hex_line = smoothstep(0.075, 0.012, hex_edge_dist(hex_uv));

	float ground_rim = smoothstep(0.18, 0.0, np.y);

	vec3 abyss = vec3(0.02, 0.05, 0.08);
	vec3 emerald = vec3(0.15, 0.96, 0.52);
	vec3 violet = vec3(0.62, 0.28, 0.98);

	vec3 plasma = mix(violet, emerald, clamp(swirl * 0.72 + ground_rim * 0.4, 0.0, 1.0));
	float glow = fresnel * 0.95 + hex_line * (0.38 + vortex * 0.35) + ground_rim * 1.15 + pow(swirl * vortex, 2.0) * 0.35;
	ALBEDO = mix(abyss, plasma, clamp(glow, 0.0, 1.0)) * 1.35;
	ALPHA = clamp((0.26 + fresnel * 0.52 + hex_line * 0.28 + ground_rim * 0.55) * fade, 0.0, 0.88);
}
