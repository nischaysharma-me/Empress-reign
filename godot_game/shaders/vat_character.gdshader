shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_disabled, diffuse_burley, specular_schlick_ggx;

// GPU Vertex Animation Texture (VAT) Run Shader — Opaque PBR Variant
// Animates full skeletal Run + billowing cape 100% on GPU (0 CPU bones, 0 Skeleton3D skinning!).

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

uniform float roughness_val = 0.6;
uniform bool has_roughness_tex = false;
uniform sampler2D roughness_tex : hint_roughness_r, filter_linear_mipmap, repeat_enable;

uniform float metallic_val = 0.0;
uniform bool has_metallic_tex = false;
uniform sampler2D metallic_tex : filter_linear_mipmap, repeat_enable;

uniform bool has_normal_tex = false;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap, repeat_enable;
uniform float normal_scale = 1.0;

uniform bool has_ao_tex = false;
uniform sampler2D ao_tex : filter_linear_mipmap, repeat_enable;

uniform float clearcoat_val = 0.0;
uniform float clearcoat_rough = 0.3;
uniform vec3 emission_color : source_color = vec3(0.0);
uniform float emission_energy = 0.0;

void vertex() {
	float fc = float(max(1, vat_frame_count));
	float cycle = fract((TIME * anim_speed) / max(0.05, vat_duration) + phase_offset);
	float frame_f = cycle * fc;
	int f0 = int(floor(frame_f)) % max(1, vat_frame_count);
	int f1 = (f0 + 1) % max(1, vat_frame_count);
	float alpha = fract(frame_f);

	// UV2 stores exact half-pixel texel center (col + 0.5, block_row + 0.5)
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

	// Gram-Schmidt re-orthogonalize tangent basis against animated VAT normal for crisp Sobel normal maps
	vec3 t_ortho = TANGENT - NORMAL * dot(NORMAL, TANGENT);
	float t_len = length(t_ortho);
	vec3 ref_axis = (abs(NORMAL.y) < 0.92) ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	TANGENT = (t_len > 0.001) ? (t_ortho / t_len) : normalize(cross(ref_axis, NORMAL));
	BINORMAL = normalize(cross(NORMAL, TANGENT));
}

void fragment() {
	vec2 uv = UV * uv_scale;
	vec3 base_rgb = albedo_color.rgb;
	if (has_albedo_tex) {
		base_rgb *= texture(albedo_tex, uv).rgb;
	}
	ALBEDO = base_rgb;

	float r = roughness_val;
	if (has_roughness_tex) {
		r *= texture(roughness_tex, uv).r;
	}
	ROUGHNESS = clamp(r, 0.04, 1.0);

	float m = metallic_val;
	if (has_metallic_tex) {
		m *= texture(metallic_tex, uv).r;
	}
	METALLIC = clamp(m, 0.0, 1.0);

	if (has_normal_tex) {
		NORMAL_MAP = texture(normal_tex, uv).rgb;
		NORMAL_MAP_DEPTH = normal_scale;
	}
	if (has_ao_tex) {
		AO = texture(ao_tex, uv).r;
		AO_LIGHT_AFFECT = 0.55;
	}
	if (clearcoat_val > 0.001) {
		CLEARCOAT = clearcoat_val;
		CLEARCOAT_ROUGHNESS = clearcoat_rough;
	}
	if (emission_energy > 0.001) {
		EMISSION = emission_color * emission_energy;
	}
}
