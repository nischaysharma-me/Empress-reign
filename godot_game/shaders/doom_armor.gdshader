shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

// Bespoke AAA Forged Titanium, Gunmetal Mask, Antique Gold & Arcane Rune Shader for Doctor Doom.
// Consumes baked vertex COLOR_0 channels from rig_doctor_doom.mjs:
//   R = Geometric Crevice Ambient Occlusion
//   G = Dihedral Curvature / Bevel Edge-Wear (0 flat -> 1 sharp ridge)
//   B = Vertical Height / Weathering
//   A = Ornate Trim Accent Mask

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D roughness_tex : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec2 uv_scale = vec2(2.5, 2.5);
// 0 = Brushed Forged Titanium, 1 = Dark Forged Gunmetal / Mask, 2 = Antique Latverian Gold, 3 = Arcane Emerald Rune
uniform int material_mode = 0;
uniform float is_clone_tint : hint_range(0.0, 1.0) = 0.0;

varying vec3 v_obj_pos;
varying vec4 v_data;

float hash21(vec2 p) {
	p = fract(p * vec2(211.7, 389.3));
	p += dot(p, p + 19.19);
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

	float v_ao = clamp(v_data.r > 0.001 ? v_data.r : 0.88, 0.22, 1.0);
	float v_edge = clamp(v_data.g, 0.0, 1.0);
	float v_height = clamp(v_data.b > 0.001 ? v_data.b : 0.5, 0.0, 1.0);
	float ndotv = clamp(dot(normalize(NORMAL), normalize(VIEW)), 0.0, 1.0);
	float fresnel = pow(1.0 - ndotv, 3.2);

	// Procedural battle-wear micro-scratches across steel bevels
	float scratch = smoothstep(0.76, 0.96, hash21(floor(v_obj_pos.zy * 58.0) + floor(v_obj_pos.x * 8.0)));
	float wear_mask = clamp(v_edge * 0.85 + scratch * v_edge * 0.45, 0.0, 1.0);
	// Lower boot/greave ash patina
	float lower_grime = smoothstep(0.24, 0.02, v_height) * 0.45;

	if (material_mode == 3) {
		// Glowing Saturated Latverian Emerald Arcane Rune Channels (no ACES whiteout clipping!)
		float pulse = 0.85 + 0.15 * sin(TIME * 3.8 + v_obj_pos.y * 5.0);
		ALBEDO = vec3(0.02, 0.24, 0.11);
		METALLIC = 0.05;
		ROUGHNESS = 0.22;
		EMISSION = vec3(0.04, 0.88, 0.40) * (1.25 * pulse);
		AO = 1.0;
	} else if (material_mode == 2) {
		// Engraved Antique Latverian Gold (Pauldron Trim, Clasps, Chain, War-Belt Buckle)
		vec3 cavity = vec3(0.24, 0.16, 0.05);
		vec3 gold_base = vec3(0.788, 0.612, 0.235) * mix(0.84, 1.18, tex_alb.r);
		vec3 gold_edge = vec3(0.965, 0.855, 0.549);
		vec3 col = mix(cavity, gold_base, smoothstep(0.18, 0.85, v_ao));
		col = mix(col, gold_edge, wear_mask * 0.72);
		col = mix(col, vec3(0.14, 0.11, 0.08), lower_grime * 0.5);

		ALBEDO = col;
		METALLIC = 0.96;
		ROUGHNESS = clamp(mix(0.46, 0.20, smoothstep(0.22, 0.82, v_ao)) - wear_mask * 0.08 + tex_rgh * 0.18, 0.16, 0.54);
		CLEARCOAT = 0.55;
		CLEARCOAT_ROUGHNESS = 0.15;
		NORMAL_MAP = tex_nrm;
		NORMAL_MAP_DEPTH = 0.95;
		AO = mix(0.28, 1.0, v_ao);
		AO_LIGHT_AFFECT = 0.68;
		EMISSION = vec3(0.0);
	} else if (material_mode == 1) {
		// Dark Forged Gunmetal Iron (Mask Crevices, Under-Plates, Joints)
		vec3 soot = vec3(0.06, 0.07, 0.09);
		vec3 gunmetal = vec3(0.20, 0.23, 0.27) * mix(0.82, 1.20, tex_alb.b);
		vec3 worn_steel = vec3(0.62, 0.67, 0.74);
		vec3 col = mix(soot, gunmetal, smoothstep(0.15, 0.88, v_ao));
		col = mix(col, worn_steel, wear_mask * 0.65);
		col += vec3(0.18, 0.34, 0.30) * fresnel * 0.18;

		ALBEDO = col;
		METALLIC = 0.94;
		ROUGHNESS = clamp(mix(0.68, 0.28, wear_mask * 0.65 + v_ao * 0.35) + (tex_rgh - 0.5) * 0.20, 0.22, 0.78);
		CLEARCOAT = 0.32;
		CLEARCOAT_ROUGHNESS = 0.22;
		NORMAL_MAP = tex_nrm;
		NORMAL_MAP_DEPTH = 1.15;
		AO = mix(0.22, 1.0, v_ao);
		AO_LIGHT_AFFECT = 0.74;
		EMISSION = vec3(0.0);
	} else {
		// Mode 0: Battle-Worn Brushed Forged Titanium (Pauldrons, Gauntlets, Greaves, Gorget, Breastplate)
		vec3 oiled = vec3(0.18, 0.20, 0.24);
		vec3 titanium = vec3(0.557, 0.596, 0.651) * mix(0.84, 1.18, tex_alb.b);
		vec3 bright_bevel = vec3(0.812, 0.847, 0.902);
		vec3 col = mix(oiled, titanium, smoothstep(0.20, 0.88, v_ao));
		col = mix(col, bright_bevel, wear_mask * 0.75);
		col = mix(col, vec3(0.15, 0.14, 0.13), lower_grime);
		// Crisp cool silver-emerald silhouette rim reflection
		col += vec3(0.24, 0.44, 0.42) * fresnel * 0.22;

		ALBEDO = col;
		METALLIC = 0.96;
		ROUGHNESS = clamp(mix(0.76, 0.26, smoothstep(0.20, 0.85, v_ao)) - wear_mask * 0.10 + (tex_rgh - 0.35) * 0.24 + lower_grime * 0.35, 0.16, 0.80);
		CLEARCOAT = 0.42;
		CLEARCOAT_ROUGHNESS = 0.18;
		NORMAL_MAP = tex_nrm;
		NORMAL_MAP_DEPTH = 1.08;
		AO = mix(0.25, 1.0, v_ao);
		AO_LIGHT_AFFECT = 0.68;
		EMISSION = vec3(0.0);
	}

	if (is_clone_tint > 0.5 && material_mode != 3) {
		ALBEDO = mix(ALBEDO, vec3(0.15, 0.96, 0.52), 0.26);
		EMISSION += vec3(0.12, 0.88, 0.46) * (0.20 + 0.55 * fresnel);
	}
}
