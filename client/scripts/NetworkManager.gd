extends Node

signal state_received(state: Dictionary)

const SERVER_URL := "ws://localhost:8080"
const ROOM_ID := "room_001"

var socket := WebSocketPeer.new()
var is_connected := false


func _ready() -> void:
    connect_to_server()


func connect_to_server() -> void:
    socket.connect_to_url(SERVER_URL)


func _process(_delta: float) -> void:
    socket.poll()

    var state := socket.get_ready_state()

    if state == WebSocketPeer.STATE_OPEN and not is_connected:
        is_connected = true
        send_message({
            "type": "join",
            "room_id": ROOM_ID
        })

    if state == WebSocketPeer.STATE_OPEN:
        while socket.get_available_packet_count() > 0:
            var packet := socket.get_packet()
            var text := packet.get_string_from_utf8()
            var parsed = JSON.parse_string(text)

            if parsed is Dictionary:
                state_received.emit(parsed)


func send_message(message: Dictionary) -> void:
    if socket.get_ready_state() != WebSocketPeer.STATE_OPEN:
        return

    socket.send_text(JSON.stringify(message))


func send_input(actions: Array) -> void:
    send_message({
        "type": "input",
        "room_id": ROOM_ID,
        "actions": actions
    })
