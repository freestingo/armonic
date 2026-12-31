"""The conversation with Armonic, when things don't go smoothly."""

import socket

import pytest

from armonic_worker.problem import Problem
from armonic_worker.server import PROTOCOL, NotWanted, Server

STEP = {"song": "abc", "stage": "separate", "recording": "original.mp3", "seconds": 10}


def test_it_asks_for_work_with_its_key_and_its_language(armonic, server):
    armonic.answers["POST work"].append((200, STEP))
    assert server.next_step() == STEP
    assert server.next_step() is None
    assert armonic.told("POST work") == [{"protocol": PROTOCOL, "busy": False}] * 2
    assert armonic.keys == {"Bearer secret"}


def test_it_says_the_name_of_its_laptop_every_time(armonic, tmp_path):
    (tmp_path / "piano.flac").write_bytes(b"piano")
    server = Server(armonic.address, "secret", "Café, 1st floor: 50% off/on")
    server.next_step()
    server.download("abc", "original.mp3", tmp_path)
    server.upload("abc", tmp_path / "piano.flac")
    server.report("abc", 0.5, 60)
    server.finish("abc", "separate")
    server.fail("abc", "It's too long.")
    assert len(armonic.asked) == 6
    assert armonic.names == {"Caf%C3%A9%2C%201st%20floor%3A%2050%25%20off/on"}


@pytest.mark.parametrize(("has_card", "header"), [(False, None), (True, "yes")])
def test_it_says_whether_its_laptop_has_a_graphics_card(armonic, has_card, header):
    server = Server(armonic.address, "secret", has_card=has_card)
    server.next_step()
    server.report("abc", 0.5, 60)
    assert armonic.cards == {header}


def test_a_busy_laptop_says_so(armonic, server):
    armonic.answers["POST work"].append((204, b""))
    assert server.next_step(is_busy=True) is None
    assert armonic.told("POST work") == [{"protocol": PROTOCOL, "busy": True}]


@pytest.mark.parametrize(
    "answer",
    [
        (502, b""),
        (503, {"problem": "The drive can't be reached"}),
        (500, b"<html>"),
        (401, {"problem": "Wrong key"}),
        (404, b"Is this another website?"),
    ],
)
def test_it_keeps_asking_until_armonic_can_help(armonic, server, answer, capsys):
    armonic.answers["POST work"] += [answer, answer, (200, STEP)]
    assert server.next_step() == STEP
    said = capsys.readouterr().out
    # Once is enough. Otherwise a long night without a connection would fill the log.
    assert said.count("keep trying") == 1
    assert "Armonic is back" in said
    assert "secret" not in said


def test_it_waits_for_an_armonic_that_is_not_there_yet(armonic):
    with socket.socket() as reserved:
        reserved.bind(("127.0.0.1", 0))
        nobody = f"http://127.0.0.1:{reserved.getsockname()[1]}"
    server = Server(nobody, "secret", pause=0.01)
    attempts = []
    send = server._send

    def count(*what, **more):
        attempts.append(what)
        if len(attempts) == 4:
            server._address = f"{armonic.address}/api/laptop"
        return send(*what, **more)

    server._send = count
    assert server.next_step() is None
    assert len(attempts) == 4


def test_half_a_recording_never_counts(armonic, server, tmp_path):
    armonic.answers["GET songs/abc/original.mp3"] += [("breaks off", b"half"), (200, b"all of it")]
    file = server.download("abc", "original.mp3", tmp_path)
    assert file.read_bytes() == b"all of it"


@pytest.mark.parametrize("status", [401, 500, 502, 503])
def test_a_result_is_sent_again_from_the_start(armonic, server, tmp_path, status):
    (tmp_path / "piano.flac").write_bytes(b"piano" * 1000)
    armonic.answers["PUT songs/abc/piano.flac"].append((status, {"problem": "Not now"}))
    server.upload("abc", tmp_path / "piano.flac")
    assert [body for _, body in armonic.asked] == [b"piano" * 1000] * 2


@pytest.mark.parametrize("status", [409, 410])
def test_it_notices_that_nobody_wants_the_song_any_more(armonic, server, status):
    armonic.always["POST songs/abc/finish"] = (status, {"problem": "It was deleted"})
    with pytest.raises(NotWanted):
        server.finish("abc", "separate")


def test_a_missing_recording_is_a_problem_of_the_song(armonic, server, tmp_path):
    missing = (404, {"problem": "This file is missing."})
    armonic.always["GET songs/abc/original.mp3"] = missing
    with pytest.raises(Problem, match=r"This file is missing\."):
        server.download("abc", "original.mp3", tmp_path)
