shader_type spatial;
render_mode blend_add, depth_draw_never, cull_disabled, unshaded;

// Real-time Hexagonal Energy Forcefield (direct port of src/forcefield.js)

uniform vec4 base_color : source_color = vec4(0.15, 0.96, 0.52, 1.0);
uniform vec4 rim_color : source_color = vec4(1.0, 0.82, 0.40, 1.0);
uniform float overcharge : hint_range(0.0, 1.0) = 0.0;
uniform float opacity : hint_range(0.0, 1.0) = 0.86;

varying vec3 v_local_pos;

float hex_edge_dist(vec2 p) {
	const vec2 s = vec2(1.0, 1.7320508);
	vec2 a = mod(p, s) - s * 0.5;
	vec2 b = mod(p - s * 0.5, s) - s * 0.5;
	vec2 gv = dot(a, a) < dot(b, b) ? a : b;
	vec2 av = abs(gv);
	float d = max(av.x, dot(av, normalize(vec2(1.0, 1.7320508))));
	return 0.5 - d;
}

void vertex() {
	v_local_pos = VERTEX;
}

void fragment() {
	float ndv = clamp(abs(dot(normalize(NORMAL), normalize(VIEW))), 0.0, 1.0);
	float fresnel = pow(1.0 - ndv, 2.25);

	vec3 np = normalize(v_local_pos);
	float theta = atan(np.z, np.x);
	float phi = asin(clamp(np.y, -1.0, 1.0));
	float density = mix(10.0, 13.5, overcharge);
	vec2 hex_uv = vec2(theta * 1.9, phi * 3.0) * (density * 0.32);
	hex_uv.y += TIME * (0.18 + overcharge * 0.22);

	float edge = hex_edge_dist(hex_uv);
	float hex_line = smoothstep(0.085, 0.015, edge);
	float hex_fill = smoothstep(0.28, 0.02, edge) * 0.22;

	float scan = sin(np.y * 11.0 - TIME * (4.2 + overcharge * 3.2)) * 0.5 + 0.5;
	scan = pow(scan, 4.0);
	float pulse = 0.82 + 0.18 * sin(TIME * (5.0 + overcharge * 4.0) + np.y * 4.0);

	float energy = fresnel * 1.25 + hex_line * (0.52 + scan * 0.55 + fresnel * 0.45) + hex_fill + scan * 0.22;
	energy *= pulse * (1.0 + overcharge * 0.38);

	vec3 col = mix(base_color.rgb, rim_color.rgb, clamp(fresnel * 0.85 + scan * 0.45 + overcharge * 0.28, 0.0, 1.0));
	col = mix(col, vec3(1.0), clamp(hex_line * scan * 0.65 + pow(fresnel, 3.0) * 0.45, 0.0, 0.85));

	ALBEDO = col * (1.35 + overcharge * 0.45);
	ALPHA = clamp((fresnel * 0.72 + hex_line * 0.48 + scan * 0.16 + 0.06) * opacity * (1.0 + overcharge * 0.25), 0.0, 0.92);
}
