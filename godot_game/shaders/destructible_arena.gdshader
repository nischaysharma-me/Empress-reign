shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

// Destructible Elemental Citadel PBR Shader (Jolt Physics Arena Architecture & Fracture Debris)
// Supports per-instance GPU states with ZERO material duplication:
//   - crack_level  (0..1): 3D Voronoi structural fracture fissures & devastation buckling
//   - lava_level   (0..1): Molten magma veins, downward lava flow & thermal vertex slump/melt
//   - freeze_level (0..1): Glacial sapphire ice encasement, clearcoat sheen & frost rime crystals
//   - shock_level  (0..1): Animated branching Lichtenberg lightning-strike arcs & scorched stone

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap, repeat_enable;
uniform sampler2D roughness_tex : hint_roughness_r, filter_linear_mipmap, repeat_enable;
uniform bool has_ao_tex = false;
uniform sampler2D ao_tex : filter_linear_mipmap, repeat_enable;

uniform sampler2D lava_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D lava_emi_tex : source_color, filter_linear_mipmap, repeat_enable;

uniform float triplanar_scale = 0.28;
uniform float normal_scale = 1.35;
uniform float base_roughness = 0.76;
uniform float base_metallic = 0.22;
uniform float base_clearcoat = 0.0;

instance uniform float crack_level = 0.0;
instance uniform float lava_level = 0.0;
instance uniform float freeze_level = 0.0;
instance uniform float shock_level = 0.0;

varying vec3 v_world_pos;
varying vec3 v_world_nrm;
varying vec3 v_local_pos;

vec3 hash33(vec3 p) {
	p = fract(p * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.xxy + p.yxx) * p.zyx);
}

// 3D Voronoi edge distance for sharp masonry & rock fracture cracks
float voronoi_crack(vec3 p) {
	vec3 ip = floor(p);
	vec3 fp = fract(p);
	float d1 = 8.0;
	float d2 = 8.0;
	for (int z = -1; z <= 1; z++) {
		for (int y = -1; y <= 1; y++) {
			for (int x = -1; x <= 1; x++) {
				vec3 off = vec3(float(x), float(y), float(z));
				vec3 h = hash33(ip + off);
				vec3 r = off + 0.15 + 0.70 * h - fp;
				float d = dot(r, r);
				if (d < d1) {
					d2 = d1;
					d1 = d;
				} else if (d < d2) {
					d2 = d;
				}
			}
		}
	}
	return sqrt(max(0.0, d2)) - sqrt(max(0.0, d1));
}

vec4 triplanar_sample(sampler2D tex, vec3 wp, vec3 wn, float sc) {
	vec3 bw = pow(abs(wn), vec3(4.2));
	bw /= max(0.0001, bw.x + bw.y + bw.z);
	vec4 cx = texture(tex, wp.zy * sc);
	vec4 cy = texture(tex, wp.xz * sc);
	vec4 cz = texture(tex, wp.xy * sc);
	return cx * bw.x + cy * bw.y + cz * bw.z;
}

void vertex() {
	v_local_pos = VERTEX;
	vec3 v = VERTEX;

	// Devastation structural buckle (> 45% crack damage)
	if (crack_level > 0.45) {
		float dev = (crack_level - 0.45) * 1.8;
		float jitter = sin(v.y * 5.2 + v.x * 3.7) * cos(v.z * 4.3);
		v += NORMAL * (jitter * 0.055 * dev);
	}

	// Molten by Lava: thermal slump sag (softens downward and bulges slightly at base!)
	if (lava_level > 0.02) {
		float h_fac = clamp(v.y * 0.25 + 0.5, 0.0, 1.4);
		v.y *= (1.0 - lava_level * 0.16 * h_fac);
		float bulge = 1.0 + lava_level * 0.14 * (1.1 - clamp(h_fac, 0.0, 1.0));
		v.xz *= bulge;
	}

	// Frozen Ice Crust: slight crystalline expansion shell
	if (freeze_level > 0.02) {
		v += NORMAL * (0.025 * freeze_level);
	}

	// Struck by Lightning: high-frequency electromagnetic tremor
	if (shock_level > 0.05) {
		float buzz = sin(TIME * 58.0 + v.y * 14.0) * 0.022 * shock_level;
		v.xz += vec2(buzz, -buzz);
	}

	VERTEX = v;
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_nrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 wn = normalize(v_world_nrm);
	vec3 wp = v_world_pos;

	vec3 base_alb = triplanar_sample(albedo_tex, wp, wn, triplanar_scale).rgb * albedo_color.rgb;
	vec3 base_nrm = triplanar_sample(normal_tex, wp, wn, triplanar_scale).rgb;
	float rough = clamp(triplanar_sample(roughness_tex, wp, wn, triplanar_scale).r * base_roughness * 1.25, 0.05, 1.0);
	float metal = base_metallic;
	float clearc = base_clearcoat;
	float ao_val = has_ao_tex ? triplanar_sample(ao_tex, wp, wn, triplanar_scale).r : 1.0;
	vec3 emi = vec3(0.0);

	// 1. Structural Fracture Cracks & Devastation Fissures (Voronoi multi-octave)
	float total_stress = clamp(max(crack_level, max(lava_level * 0.75, shock_level * 0.65)), 0.0, 1.0);
	float crack_mask = 0.0;
	float fine_crack = 0.0;
	if (total_stress > 0.02) {
		float e1 = voronoi_crack(wp * 1.15);
		float e2 = voronoi_crack(wp * 2.85 + vec3(4.2, 1.7, 8.9));
		float w1 = mix(0.015, 0.135, total_stress);
		float w2 = mix(0.005, 0.085, max(0.0, total_stress - 0.25) * 1.33);
		crack_mask = 1.0 - smoothstep(0.0, w1, e1);
		fine_crack = (1.0 - smoothstep(0.0, w2, e2)) * smoothstep(0.2, 0.8, total_stress);
		float cm = clamp(crack_mask + fine_crack * 0.75, 0.0, 1.0);

		// Darken shattered mortar crevices & deepen AO
		base_alb = mix(base_alb, vec3(0.025, 0.028, 0.038), cm * 0.88);
		ao_val *= (1.0 - cm * 0.75);
		rough = mix(rough, 0.96, cm * 0.7);
		metal = mix(metal, 0.05, cm * 0.7);

		// Devastated core stress glow (> 55% structural damage even without elemental hit)
		if (crack_level > 0.55) {
			float stress_glow = (crack_level - 0.55) * 2.2 * crack_mask;
			emi += vec3(1.0, 0.42, 0.12) * stress_glow * 1.1;
		}
	}

	// 2. MOLTEN BY LAVA: Flowing incandescent magma inside cracks & across melted stone/steel!
	if (lava_level > 0.01) {
		vec3 lava_wp = wp + vec3(0.0, TIME * 0.28, 0.0);
		vec3 lava_alb = triplanar_sample(lava_tex, lava_wp, wn, 0.22).rgb;
		vec3 lava_glow = triplanar_sample(lava_emi_tex, lava_wp, wn, 0.22).rgb;

		float vein_lava = clamp(crack_mask * 1.35 + fine_crack + lava_level * 0.68, 0.0, 1.0) * smoothstep(0.0, 0.35, lava_level);
		float pool_lava = smoothstep(0.28, 0.92, lava_level);
		float m_blend = clamp(max(vein_lava, pool_lava), 0.0, 1.0);

		// Char surrounding rock black-red, fill veins & melted crust with white-hot orange magma
		base_alb = mix(base_alb * mix(1.0, 0.38, lava_level), lava_alb, m_blend);
		rough = mix(rough, 0.34, m_blend);
		metal = mix(metal, 0.04, lava_level);
		float pulse = 0.88 + 0.12 * sin(TIME * 5.5 + wp.y * 2.5);
		vec3 hot_vein = mix(vec3(1.0, 0.26, 0.02), vec3(1.0, 0.86, 0.24), crack_mask * lava_level);
		emi += (lava_glow * 2.8 * pool_lava + hot_vein * vein_lava * 3.4) * pulse;
	}

	// 3. FROZEN: Crystalline glacial sapphire ice crust, clearcoat specular & frosted cracks!
	if (freeze_level > 0.01) {
		float sparkle = pow(max(0.0, sin(wp.x * 16.0 + wp.z * 13.0) * cos(wp.y * 17.0 - wp.x * 11.0)), 6.0);
		vec3 ice_tint = mix(vec3(0.42, 0.82, 0.98), vec3(0.86, 0.97, 1.0), 0.45 + crack_mask * 0.55);
		float ice_cov = clamp(freeze_level * (0.78 + 0.35 * wn.y + crack_mask * 0.4), 0.0, 1.0);

		base_alb = mix(base_alb, ice_tint, ice_cov * 0.82);
		rough = mix(rough, 0.08, ice_cov);
		metal = mix(metal, 0.12, ice_cov);
		clearc = max(clearc, ice_cov * 0.92);

		float fresnel = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
		emi += (vec3(0.24, 0.78, 1.0) * (fresnel * 1.15 + crack_mask * 0.85) + vec3(0.9, 0.98, 1.0) * sparkle * 0.9) * freeze_level;
	}

	// 4. STRUCK BY LIGHTNING: High-voltage branching Lichtenberg plasma arcs & charred scorch!
	if (shock_level > 0.01) {
		vec3 l_pos = wp * 2.35 + vec3(0.0, -TIME * 4.5, 0.0);
		float bolt_edge = voronoi_crack(l_pos);
		float flicker = 0.55 + 0.45 * sin(TIME * 34.0 + wp.y * 9.0);
		float arc = (1.0 - smoothstep(0.0, 0.055 * shock_level, bolt_edge)) * flicker;
		float crack_arc = crack_mask * shock_level * (0.7 + 0.3 * sin(TIME * 26.0));

		// Scorch rock around lightning strike
		base_alb *= mix(1.0, 0.48, shock_level * 0.7);
		vec3 bolt_col = mix(vec3(0.62, 0.36, 1.0), vec3(0.75, 0.96, 1.0), clamp(arc, 0.0, 1.0));
		emi += bolt_col * (arc * 4.4 + crack_arc * 2.8) * shock_level;
	}

	ALBEDO = base_alb;
	NORMAL_MAP = base_nrm;
	NORMAL_MAP_DEPTH = normal_scale;
	ROUGHNESS = rough;
	METALLIC = metal;
	AO = ao_val;
	AO_LIGHT_AFFECT = 0.65;
	if (clearc > 0.01) {
		CLEARCOAT = clearc;
		CLEARCOAT_ROUGHNESS = 0.12;
	}
	EMISSION = emi;
}
