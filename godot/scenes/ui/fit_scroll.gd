class_name FitScroll
extends ScrollContainer
## A list as high as its content, up to a limit; above that it scrolls. Its first child is the content.

@export var highest := 260.0:
	set(x):
		highest = x
		fit()

var _content: Control

func _ready() -> void:
	horizontal_scroll_mode = SCROLL_MODE_DISABLED
	for c in get_children():
		if c is Control:
			_content = c
			c.minimum_size_changed.connect(fit)
			break
	resized.connect(fit)
	fit()

func fit() -> void:
	if _content:
		custom_minimum_size.y = minf(_content.get_combined_minimum_size().y, highest)
