shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

// Bespoke AAA Royal Velvet & Embroidered Mantle Shader for Doctor Doom.
// Consumes baked vertex COLOR_0 channels from rig_doctor_doom.mjs:
//   R = Sculpted Pleat / Hood Cavity Ambient Occlusion (0.38 valley -> 1.0 ridge)
//   G = Fold Ridge Highlight Factor
//   B = Vertical Height / Weathering (0.0 bottom hem -> 1.0 shoulders)
//   A = Ornate Gold & Emerald Trim Border Mask (hem band, side edges, hood rim)

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D roughness_tex : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec2 uv_scale = vec2(4.0, 4.0);
uniform vec3 base_tint : source_color = vec3(0.055, 0.245, 0.145);
uniform vec3 fold_tint : source_color = vec3(0.022, 0.088, 0.052);
uniform vec3 gold_tint : source_color = vec3(0.847, 0.698, 0.322);
uniform vec3 lining_tint : source_color = vec3(0.26, 0.038, 0.068);
uniform float is_inner_lining : hint_range(0.0, 1.0) = 0.0;
uniform float is_clone_tint : hint_range(0.0, 1.0) = 0.0;
uniform float arcane_pulse : hint_range(0.0, 1.0) = 0.25;

varying vec3 v_obj_pos;
varying vec4 v_data;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

void vertex() {
	v_obj_pos = VERTEX;
	v_data = COLOR;
}

void fragment() {
	vec2 uv_t = UV * uv_scale;
	vec3 tex_alb = texture(albedo_tex, uv_t).rgb;
	vec3 tex_nrm = texture(normal_tex, uv_t).rgb;
	float tex_rgh = texture(roughness_tex, uv_t).r;

	// If COLOR_0 wasn't present, fallback gracefully to safe defaults
	float v_ao = clamp(v_data.r > 0.001 ? v_data.r : 0.85, 0.22, 1.0);
	float v_ridge = clamp(v_data.g, 0.0, 1.0);
	float v_height = clamp(v_data.b > 0.001 ? v_data.b : 0.5, 0.0, 1.0);
	float v_trim = clamp(v_data.a, 0.0, 1.0);

	float ndotv = clamp(dot(normalize(NORMAL), normalize(VIEW)), 0.0, 1.0);
	float fresnel = pow(1.0 - ndotv, 3.0);

	if (is_inner_lining > 0.5) {
		// Deep matte-satin royal crimson quilted velvet inner cape lining (zero sky mirror glare!)
		vec2 q_uv = v_obj_pos.xy * 18.0;
		vec2 cell = fract(vec2(q_uv.x + q_uv.y, q_uv.x - q_uv.y)) - 0.5;
		float stitch = smoothstep(0.42, 0.49, max(abs(cell.x), abs(cell.y)));
		vec3 col = lining_tint * mix(1.0, 0.45, stitch) * (0.85 + 0.25 * tex_alb.r);
		// Subtle dark burgundy grazing velvet sheen
		col += vec3(0.22, 0.03, 0.06) * pow(1.0 - ndotv, 3.0) * 0.28;
		// Hem soot darkening on bottom 18%
		float soot = smoothstep(0.18, 0.0, v_height);
		col = mix(col, vec3(0.03, 0.025, 0.028), soot * 0.55);

		ALBEDO = col;
		METALLIC = 0.0;
		SPECULAR = 0.10;
		ROUGHNESS = mix(0.88, 0.96, stitch);
		NORMAL_MAP = tex_nrm;
		NORMAL_MAP_DEPTH = 0.65;
		AO = mix(0.82, 0.35, stitch) * v_ao;
		AO_LIGHT_AFFECT = 0.72;
		EMISSION = vec3(0.0);
	} else {
		// Outer Royal Latverian Emerald Velvet Mantle
		vec3 weave_mod = mix(vec3(0.76), vec3(1.18), tex_alb.g);
		vec3 velvet = mix(fold_tint, base_tint * weave_mod, smoothstep(0.25, 0.95, v_ao));

		// Subtle vertical micro-pleat brush along X/Y world-like object coords
		float micro_fold = 0.5 + 0.5 * sin(v_obj_pos.x * 42.0 + sin(v_obj_pos.y * 8.0) * 0.8);
		velvet *= mix(0.92, 1.08, micro_fold);

		// Ornate Gold & Emerald Embroidered Border / Hem / Hood Trim
		float trim_mask = smoothstep(0.28, 0.62, v_trim);
		float band_coord = fract(v_obj_pos.x * 9.5 + v_obj_pos.y * 9.5);
		float edge_coord = abs(fract(v_height * 16.0) - 0.5);
		// Repeating Latverian diamond-chevron embroidery motif
		vec2 d_uv = fract(vec2(v_obj_pos.x * 10.5, v_obj_pos.y * 10.5)) - 0.5;
		float diamond = 1.0 - smoothstep(0.22, 0.30, abs(d_uv.x) + abs(d_uv.y));
		float double_rail = smoothstep(0.55, 0.72, v_trim) * (1.0 - smoothstep(0.76, 0.88, v_trim))
			+ smoothstep(0.88, 0.96, v_trim);
		float gold_thread = clamp(max(double_rail * 0.95, diamond * trim_mask * 0.92), 0.0, 1.0);
		float emerald_inlay = clamp(trim_mask * (1.0 - gold_thread) * (0.45 + 0.55 * sin(band_coord * 6.2831)), 0.0, 1.0);

		vec3 col = mix(velvet, vec3(0.04, 0.30, 0.16), emerald_inlay * 0.65);
		vec3 gold_col = gold_tint * mix(0.78, 1.24, 0.5 + 0.5 * edge_coord);
		col = mix(col, gold_col, gold_thread);

		// Lower-hem battle soot & dust weathering (bottom 18% of cape)
		float noise_w = hash21(floor(v_obj_pos.xy * 18.0));
		float soot = smoothstep(0.18, 0.0, v_height) * mix(0.65, 1.0, noise_w);
		col = mix(col, vec3(0.032, 0.034, 0.030), soot * (0.58 - 0.28 * gold_thread));

		// Velvet grazing fuzz sheen + crisp silver-emerald rim light separating silhouette
		vec3 velvet_sheen = mix(vec3(0.14, 0.52, 0.30), vec3(0.95, 0.82, 0.45), gold_thread);
		col += velvet_sheen * fresnel * (0.34 + 0.18 * v_ridge) * (1.0 - soot * 0.55);

		float metallic = mix(0.04, 0.86, gold_thread);
		float rough = mix(clamp(0.74 + tex_rgh * 0.20, 0.72, 0.96), 0.28, gold_thread);
		rough = mix(rough, 0.96, soot * 0.6);

		ALBEDO = col;
		METALLIC = metallic;
		ROUGHNESS = rough;
		NORMAL_MAP = tex_nrm;
		NORMAL_MAP_DEPTH = mix(1.25, 0.75, gold_thread);
		AO = mix(0.24, 1.0, v_ao);
		AO_LIGHT_AFFECT = 0.72;
		// Very faint arcane pulse inside embroidered gold-emerald rim
		EMISSION = vec3(0.08, 0.48, 0.26) * (diamond * trim_mask * 0.08 * arcane_pulse);
	}

	if (is_clone_tint > 0.5) {
		ALBEDO = mix(ALBEDO, vec3(0.12, 0.88, 0.48), 0.28);
		EMISSION += vec3(0.10, 0.85, 0.45) * (0.18 + 0.65 * fresnel);
	}
}
