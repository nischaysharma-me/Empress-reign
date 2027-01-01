shader_type spatial;
render_mode blend_add, depth_draw_never, cull_disabled, unshaded;

// Animated arcane storm barrier wall

uniform vec4 color_a : source_color = vec4(0.62, 0.18, 1.0, 1.0);
uniform vec4 color_b : source_color = vec4(0.15, 0.96, 0.52, 1.0);

void fragment() {
	float v = UV.y;
	float u = UV.x;
	float wave1 = sin(u * 62.8318 + TIME * 1.8 + v * 12.0) * 0.5 + 0.5;
	float wave2 = sin(u * 37.6991 - TIME * 2.4 - v * 18.0) * 0.5 + 0.5;
	float veins = pow(wave1 * wave2, 2.2);
	float ground_glow = pow(clamp(1.0 - v, 0.0, 1.0), 2.5);
	float top_fade = smoothstep(0.0, 0.22, 1.0 - v);

	vec3 col = mix(color_a.rgb, color_b.rgb, wave1 * 0.28 + ground_glow * 0.32);
	ALBEDO = col * (1.2 + veins * 1.8 + ground_glow * 1.4);
	ALPHA = clamp((0.12 + veins * 0.35 + ground_glow * 0.52) * top_fade, 0.0, 0.78);
}
