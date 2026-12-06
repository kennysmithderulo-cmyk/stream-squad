extends CharacterBody2D

@onready var network := get_node("/root/NetworkManager")

var player_id := ""
var target_position := Vector2.ZERO


func _physics_process(_delta: float) -> void:
    var actions: Array = []

    if Input.is_action_pressed("move_left"):
        actions.append("move_left")

    if Input.is_action_pressed("move_right"):
        actions.append("move_right")

    if Input.is_action_pressed("move_up"):
        actions.append("move_up")

    if Input.is_action_pressed("move_down"):
        actions.append("move_down")

    if actions.size() > 0:
        network.send_input(actions)


func apply_server_state(player: Dictionary) -> void:
    player_id = str(player.get("id", player_id))
    target_position = Vector2(
        float(player.get("x", position.x)),
        float(player.get("y", position.y))
    )

    position = target_position
