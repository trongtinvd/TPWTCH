extends PanelContainer
## The end of a game.

func show_result(title: String, text: String, game: GameScreen) -> void:
	%Result.text = title
	%Words.text = text
	var battle: bool = GameScreen.next_options.has("battle")
	%Again.text = "Go on" if battle else "Rematch"
	%Again.pressed.connect(game.leave if battle else game.rematch)
	%Watch.visible = not battle
	%Watch.pressed.connect(game.watch_it)
	%Look.pressed.connect(hide)
	%Menu.visible = not battle
	%Menu.pressed.connect(game.leave)
