"""Boots the exported starter project in MPF's smart virtual platform (no hardware)."""
import json
import os
import unittest

from mpf.tests.MpfGameTestCase import MpfGameTestCase

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class TestTinyTable(MpfGameTestCase):

    def get_config_file(self):
        return "config.yaml"

    def get_absolute_machine_path(self):
        return os.path.join(ROOT, "build", "tiny-table")

    def get_machine_path(self):
        return self.get_absolute_machine_path()

    def get_platform(self):
        return "smart_virtual"

    def setUp(self):
        super().setUp()
        self.advance_time_and_run(10)

    def step(self, action):
        if action["do"] == "start":
            self.hit_and_release_switch("s_start")
        elif action["do"] == "plunge":
            self.release_switch_and_run("s_plunger_lane", 0)
        elif action["do"] == "hit":
            self.hit_and_release_switch("s_" + action["part"])
        elif action["do"] == "drain":
            empty = [n for n in ("s_trough_1", "s_trough_2", "s_trough_3")
                     if not self.machine.switch_controller.is_active(self.machine.switches[n])]
            self.hit_switch_and_run(empty[0], 0)
        self.advance_time_and_run(10)

    def test_same_scenario_as_the_bench(self):
        self.assertEqual(3, self.machine.ball_devices["bd_trough"].balls)
        with open(os.path.join(ROOT, "test", "scenarios", "tiny-table.json"), encoding="utf-8") as f:
            steps = json.load(f)
        for number, action in enumerate(steps, 1):
            with self.subTest(step=number, action=action["do"]):
                self.step(action)
                expect = action["expect"]
                self.assertEqual(expect["playing"], self.machine.game is not None)
                if expect["playing"]:
                    self.assertBallNumber(expect["ball"])
                    self.assertPlayerVarEqual(expect["score"], "score")

    def test_flippers_and_bumpers_are_only_live_during_a_ball(self):
        rules = self.machine.default_platform.rules
        self.assertEqual(0, len(rules))
        self.step({"do": "start"})
        # 3 bumpers, plus main and hold windings on 2 flippers
        self.assertEqual(7, len(rules))


if __name__ == "__main__":
    unittest.main()
