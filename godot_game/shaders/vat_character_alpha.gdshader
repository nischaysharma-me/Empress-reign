shader_type spatial;
render_mode blend_mix, depth_prepass_alpha, cull_disabled, diffuse_burley, specular_schlick_ggx;

// GPU Vertex Animation Texture (VAT) Run Shader — Alpha / Spectral Emissive Variant
// Used for arcane hand-flames and spectral emerald Doombot Clones.

uniform sampler2D vat_pos_tex : filter_nearest, repeat_disable;
uniform sampler2D vat_nrm_tex : filter_nearest, repeat_disable;
uniform vec2 vat_inv_size = vec2(0.00048828125, 0.00390625);
uniform int vat_frame_count = 12;
uniform float vat_duration = 0.916667;

instance uniform float anim_speed = 1.0;
instance uniform float phase_offset = 0.0;

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform bool has_albedo_tex = false;
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform vec2 uv_scale = vec2(1.0, 1.0);

uniform float roughness_val = 0.5;
uniform float metallic_val = 0.0;
uniform vec3 emission_color : source_color = vec3(0.0);
uniform float emission_energy = 0.0;

void vertex() {
	float fc = float(max(1, vat_frame_count));
	float cycle = fract((TIME * anim_speed) / max(0.05, vat_duration) + phase_offset);
	float frame_f = cycle * fc;
	int f0 = int(floor(frame_f)) % max(1, vat_frame_count);
	int f1 = (f0 + 1) % max(1, vat_frame_count);
	float alpha = fract(frame_f);

	vec2 uv0 = vec2(UV2.x * vat_inv_size.x, (UV2.y + float(f0)) * vat_inv_size.y);
	vec2 uv1 = vec2(UV2.x * vat_inv_size.x, (UV2.y + float(f1)) * vat_inv_size.y);

	vec3 p0 = textureLod(vat_pos_tex, uv0, 0.0).xyz;
	vec3 p1 = textureLod(vat_pos_tex, uv1, 0.0).xyz;
	vec3 n0 = textureLod(vat_nrm_tex, uv0, 0.0).xyz;
	vec3 n1 = textureLod(vat_nrm_tex, uv1, 0.0).xyz;

	VERTEX = mix(p0, p1, alpha);
	vec3 n_anim = mix(n0, n1, alpha);
	float n_len = length(n_anim);
	NORMAL = (n_len > 0.001) ? (n_anim / n_len) : vec3(0.0, 1.0, 0.0);
}

void fragment() {
	vec2 uv = UV * uv_scale;
	vec4 base_c = albedo_color;
	if (has_albedo_tex) {
		base_c *= texture(albedo_tex, uv);
	}
	ALBEDO = base_c.rgb;
	ALPHA = base_c.a;
	ROUGHNESS = clamp(roughness_val, 0.04, 1.0);
	METALLIC = clamp(metallic_val, 0.0, 1.0);
	if (emission_energy > 0.001) {
		EMISSION = emission_color * emission_energy;
	}
}
