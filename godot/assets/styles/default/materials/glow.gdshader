shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, shadows_disabled;
// The pulsing border of a card that can be used now. One plane, a little larger than the card.
uniform vec3 colour : source_color = vec3(1.0, 0.89, 0.48);
uniform vec2 size = vec2(2.1, 2.8);
uniform vec2 card = vec2(1.6, 2.3);
uniform float speed = 2.6;

void fragment() {
	vec2 p = abs((UV - 0.5) * size) - card * 0.5;
	float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0);
	float line = 1.0 - smoothstep(0.0, 0.05, abs(d - 0.02));
	float halo = exp(-max(d, 0.0) * 11.0) * step(0.0, d) * 0.75 + exp(d * 14.0) * step(d, 0.0) * 0.35;
	float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(TIME * speed), 2.0);
	ALBEDO = colour;
	ALPHA = clamp(line * 0.8 + halo, 0.0, 1.0) * pulse;
}
