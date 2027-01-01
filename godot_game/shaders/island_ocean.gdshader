shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

// Stormy coastal ocean surrounding the Island of Time (PoP 2 Warrior Within vibe)
uniform vec3 deep_color : source_color = vec3(0.03, 0.08, 0.14);
uniform vec3 shallow_color : source_color = vec3(0.08, 0.22, 0.27);
uniform vec3 sky_reflect : source_color = vec3(0.46, 0.30, 0.42);
uniform vec3 sunset_tint : source_color = vec3(0.88, 0.46, 0.22);
uniform vec3 foam_color : source_color = vec3(0.76, 0.80, 0.86);
uniform float wave_height : hint_range(0.0, 2.0) = 0.42;

varying vec3 v_world_pos;
varying float v_crest;

void vertex() {
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float w1 = sin(wp.x * 0.055 + TIME * 1.15) * cos(wp.z * 0.048 - TIME * 0.92);
	float w2 = sin(wp.x * 0.11 - wp.z * 0.08 + TIME * 1.85) * 0.45;
	float w3 = cos(wp.z * 0.14 + wp.x * 0.04 - TIME * 1.45) * 0.25;
	float h = (w1 + w2 + w3) * wave_height;
	VERTEX.y += h;
	v_crest = clamp((w1 + w2 + 0.35) * 0.5, 0.0, 1.0);
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	// Dual scrolling ripple normal perturbation
	vec2 uv1 = v_world_pos.xz * 0.09 + vec2(TIME * 0.06, TIME * 0.04);
	vec2 uv2 = v_world_pos.xz * 0.16 - vec2(TIME * 0.045, -TIME * 0.055);
	float nx = sin(uv1.x * 6.283) * 0.12 + cos(uv2.x * 6.283 + uv2.y * 4.0) * 0.09;
	float nz = cos(uv1.y * 6.283) * 0.12 + sin(uv2.y * 6.283 - uv2.x * 3.5) * 0.09;
	vec3 n = normalize(vec3(nx, 1.0, nz));
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);

	float ndv = clamp(dot(NORMAL, normalize(VIEW)), 0.0, 1.0);
	float fresnel = pow(1.0 - ndv, 3.2);

	// Distance-based shallow turquoise rim near the island coastline
	float r = length(v_world_pos.xz);
	float shore = 1.0 - smoothstep(145.0, 210.0, r);
	vec3 water_col = mix(deep_color, shallow_color, shore * 0.72 + v_crest * 0.22);

	// Golden-violet coastal storm Fresnel reflection
	vec3 refl = mix(sky_reflect, sunset_tint, clamp(fresnel * 0.75 + v_crest * 0.25, 0.0, 1.0));
	vec3 col = mix(water_col, refl, clamp(fresnel * 0.85, 0.08, 0.88));

	// Foam crests & shoreline surf ring
	float shore_foam = (1.0 - smoothstep(148.0, 178.0, r)) * smoothstep(0.58, 0.86, sin(r * 0.48 - TIME * 2.2) * 0.5 + 0.5 + v_crest * 0.35);
	float crest_foam = smoothstep(0.78, 0.96, v_crest) * 0.35;
	col = mix(col, foam_color, clamp(shore_foam * 0.55 + crest_foam, 0.0, 0.72));

	ALBEDO = col;
	ROUGHNESS = mix(0.14, 0.42, clamp(shore_foam + crest_foam, 0.0, 1.0));
	METALLIC = 0.22;
	ALPHA = 0.94;
}
