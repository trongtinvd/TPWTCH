class_name GameSession
extends Node
## One game: sends the commands of the player, hands out what the seat may see, and lets the bot think without stopping the picture.

signal state_changed(state: Dictionary)  ## engine-cpp/api/game.hpp: {seat, rev, waiting, view, actions, log, game}
signal refused(why: String)
signal bot_thinking(yes: bool)

const BOT_MS := 650  # a bot takes at least this long, so that its moves can be followed

var id := 0
var seat := 0  ## the seat on screen
var state := {}
var log_entries := [[], []]  ## each seat's whole log
var paused := false
var hold_until := 0  ## the bot waits for the animations (ms, Time.get_ticks_msec)

var _thinking := false
var _since := 0
var _task := -1
var _more := [true]

func start(options: Dictionary) -> String:
	return _opened(Library.request({"do": "new", "game": options}))

func start_replay(replay: Dictionary, upto := -1) -> String:
	return _opened(Library.request({"do": "replay", "replay": replay, "n": upto}))

func _opened(got: Dictionary) -> String:
	if got.has("error"):
		return str(got.error)
	id = got.game
	refresh()
	return ""

## A replay after its command n: another game takes the place of this one.
func show_replay(replay_: Dictionary, n: int) -> String:
	var got := Library.request({"do": "replay", "replay": replay_, "n": n})
	if got.has("error"):
		return str(got.error)
	if id:
		Library.request({"do": "close", "game": id})
	log_entries = [[], []]
	return _opened(got)

## "" = done, else why not.
func send(command: Dictionary) -> String:
	if _thinking:
		return "wait"
	var got := Library.request({"do": "send", "game": id, "seat": seat, "cmd": command, "rev": state.get("rev", -1)})
	var why := str(got.get("error", got.get("why", "")))
	if why:
		refused.emit(why)
	refresh()
	return why

func refresh() -> void:
	var got := Library.request({"do": "state", "game": id, "seat": seat})
	if got.has("error"):
		push_error("state: " + str(got.error))
		return
	log_entries[seat].append_array(got.log)
	state = got
	state_changed.emit(state)

## The other player's side (playing against yourself).
func change_seat() -> void:
	seat = 1 - seat
	refresh()

func replay() -> Dictionary:
	return Library.request({"do": "save", "game": id})

func _process(_delta: float) -> void:
	if id == 0 or paused:
		return
	if not _thinking:
		if state.get("bot", false):
			_begin()
		return
	if _task >= 0:
		if not WorkerThreadPool.is_task_completed(_task):
			return
		WorkerThreadPool.wait_for_task_completion(_task)
		_task = -1
		_more[0] = false
	elif _more[0]:
		_more[0] = Library.request({"do": "think", "game": id, "ms": 10}).get("more", false)
	if _more[0] or Time.get_ticks_msec() - _since < BOT_MS or Time.get_ticks_msec() < hold_until:
		return
	_thinking = false
	bot_thinking.emit(false)
	var got := Library.request({"do": "bot", "game": id})
	if not got.get("sent", false):
		refused.emit("the bot cannot play on")
	refresh()

func _begin() -> void:
	_thinking = true
	_since = Time.get_ticks_msec()
	_more[0] = true
	bot_thinking.emit(true)
	if Library.has_threads():
		var game := id
		_task = WorkerThreadPool.add_task(func() -> void:
			while Library.request({"do": "think", "game": game, "ms": 1000}).get("more", false):
				pass)

func _exit_tree() -> void:
	if _task >= 0:
		WorkerThreadPool.wait_for_task_completion(_task)
	if id:
		Library.request({"do": "close", "game": id})
