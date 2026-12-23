@tool
class_name GradientBox
extends StyleBox
## A panel or button background: a colour running into another, a border, round corners, a shadow. Everything is set in the Inspector.

@export var from := Color(0.114, 0.145, 0.314, 0.94): set = _set_from
@export var to := Color(0.043, 0.059, 0.149, 0.94): set = _set_to
@export_range(0, 180) var angle := 160.0: set = _set_angle  ## 180 = from the top down
@export var border_color := Color(0.788, 0.647, 0.29, 0.5): set = _set_border_color
@export_range(0, 12) var border_width := 1: set = _set_border_width
@export_range(0, 60) var radius := 10: set = _set_radius
@export var shadow_color := Color(0, 0, 0, 0.45): set = _set_shadow_color
@export_range(0, 40) var shadow_size := 0: set = _set_shadow_size

var _edge: StyleBoxFlat

func _set_from(x: Color) -> void: from = x; _changed()
func _set_to(x: Color) -> void: to = x; _changed()
func _set_angle(x: float) -> void: angle = x; _changed()
func _set_border_color(x: Color) -> void: border_color = x; _changed()
func _set_border_width(x: int) -> void: border_width = x; _changed()
func _set_radius(x: int) -> void: radius = x; _changed()
func _set_shadow_color(x: Color) -> void: shadow_color = x; _changed()
func _set_shadow_size(x: int) -> void: shadow_size = x; _changed()

func _changed() -> void:
	_edge = null
	emit_changed()

func _draw(canvas: RID, rect: Rect2) -> void:
	if _edge == null:
		_edge = StyleBoxFlat.new()
		_edge.draw_center = false
		_edge.set_border_width_all(border_width)
		_edge.border_color = border_color
		_edge.set_corner_radius_all(radius)
	if rect.size.x < 2 or rect.size.y < 2:
		return
	if shadow_size > 0:
		var shade := StyleBoxFlat.new()
		shade.bg_color = Color(shadow_color, 0.0)
		shade.draw_center = false
		shade.set_corner_radius_all(radius)
		shade.shadow_color = shadow_color
		shade.shadow_size = shadow_size
		shade.shadow_offset = Vector2(0, shadow_size / 3.0)
		shade.draw(canvas, rect)
	fill(canvas, rect, from, to, angle, minf(radius, minf(rect.size.x, rect.size.y) / 2.0))
	if border_width > 0:
		_edge.draw(canvas, rect)

## A rounded rectangle with a gradient, for anything that draws itself.
static func fill(canvas: RID, rect: Rect2, a: Color, b: Color, degrees: float, r: float) -> void:
	var points := PackedVector2Array()
	var colors := PackedColorArray()
	var way := Vector2.UP.rotated(deg_to_rad(degrees))
	var reach := absf(way.x) * rect.size.x / 2 + absf(way.y) * rect.size.y / 2
	var middle := rect.get_center()
	for corner in 4:
		var c: Vector2 = [Vector2(rect.end.x - r, rect.position.y + r), rect.end - Vector2(r, r),
			Vector2(rect.position.x + r, rect.end.y - r), rect.position + Vector2(r, r)][corner]
		var steps := 1 if r < 1.0 else 6
		for i in steps:
			var turn := -PI / 2 + (corner + (float(i) / (steps - 1) if steps > 1 else 0.0)) * PI / 2
			var p := c + Vector2.from_angle(turn) * r if r >= 1.0 else c
			points.append(p)
			colors.append(a.lerp(b, clampf(((p - middle).dot(way) / reach + 1.0) / 2.0, 0.0, 1.0)))
	var fan := PackedInt32Array()
	for i in range(2, points.size()):
		fan.append_array([0, i - 1, i])
	RenderingServer.canvas_item_add_triangle_array(canvas, fan, points, colors)
