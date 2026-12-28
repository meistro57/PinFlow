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


class TestTinyTableV2(TestTinyTable):

    def get_absolute_machine_path(self):
        return os.path.join(ROOT, "build", "tiny-table-v2")


class TestRebuiltCatalogV2(TestTinyTable):

    def get_absolute_machine_path(self):
        return os.path.join(ROOT, "build", "rebuilt-catalog-v2")


class TestSlingshotTargetLaneV2(MpfGameTestCase):

    def get_config_file(self):
        return "config.yaml"

    def get_absolute_machine_path(self):
        return os.path.join(ROOT, "build", "slingshot-target-lane-v2")

    def get_machine_path(self):
        return self.get_absolute_machine_path()

    def get_platform(self):
        return "smart_virtual"

    def setUp(self):
        super().setUp()
        self.advance_time_and_run(10)

    def _start_ball(self):
        self.hit_and_release_switch("s_start")
        self.advance_time_and_run(10)
        self.release_switch_and_run("s_plunger_lane", 0)
        self.advance_time_and_run(10)

    def step(self, action):
        if action["do"] == "start":
            self.hit_and_release_switch("s_start")
        elif action["do"] == "plunge":
            self.release_switch_and_run("s_plunger_lane", 0)
        elif action["do"] == "hit":
            self.hit_and_release_switch("s_" + action.get("switch", action["part"]))
        elif action["do"] == "drain":
            self._drain_trough()
            return
        self.advance_time_and_run(10)

    def test_all_parts_scenario_matches_bench(self):
        with open(os.path.join(ROOT, "test", "scenarios", "all-parts.json"), encoding="utf-8") as f:
            steps = json.load(f)
        for number, action in enumerate(steps, 1):
            with self.subTest(step=number, action=action["do"]):
                self.step(action)
                expect = action["expect"]
                self.assertEqual(expect["playing"], self.machine.game is not None)
                if expect["playing"]:
                    self.assertBallNumber(expect["ball"])
                    self.assertPlayerVarEqual(expect["score"], "score")

    def _drain_trough(self):
        empty = [name for name in ("s_trough_1", "s_trough_2", "s_trough_3")
                 if not self.machine.switch_controller.is_active(self.machine.switches[name])]
        self.assertTrue(empty)
        self.hit_switch_and_run(empty[0], 0)
        self.advance_time_and_run(10)

    def test_target_and_rollover_have_playfield_active_tag_and_hits_register(self):
        for name in ("s_target_left", "s_target_right", "s_rollover_lane"):
            self.assertIn("playfield_active", self.machine.switches[name].tags)
        self._start_ball()
        self.assertIsNotNone(self.machine.game)
        self.assertEqual(1, self.machine.game.player.ball)
        hits = []
        def target_handler(**kwargs):
            hits.append("target")
        def rollover_handler(**kwargs):
            hits.append("rollover")
        self.machine.events.add_handler("s_target_left_active", target_handler)
        self.machine.events.add_handler("s_rollover_lane_active", rollover_handler)
        self.hit_switch_and_run("s_target_left", 0.01)
        self.assertTrue(self.machine.switch_controller.is_active(self.machine.switches["s_target_left"]))
        self.release_switch_and_run("s_target_left", 0.01)
        self.hit_switch_and_run("s_rollover_lane", 0.01)
        self.assertTrue(self.machine.switch_controller.is_active(self.machine.switches["s_rollover_lane"]))
        self.release_switch_and_run("s_rollover_lane", 0.01)
        self.assertEqual(["target", "rollover"], hits)

    def test_slingshot_coils_are_live_only_during_a_ball(self):
        left = self.machine.autofire_coils["a_slingshot_left"]
        right = self.machine.autofire_coils["a_slingshot_right"]
        self.assertFalse(left._enabled)
        self.assertFalse(right._enabled)
        self.assertEqual(0, len(self.machine.default_platform.rules))
        self.hit_and_release_switch("s_slingshot_left_switch")
        self.advance_time_and_run(0.05)
        self.assertEqual(0, len(self.machine.default_platform.rules))
        self._start_ball()
        self.assertIsNotNone(self.machine.game)
        self.assertEqual(1, self.machine.game.player.ball)
        self.assertTrue(left._enabled)
        self.assertTrue(right._enabled)
        self.assertGreater(len(self.machine.default_platform.rules), 0)
        self.assertIsNotNone(left._rule)
        self.hit_and_release_switch("s_slingshot_left_switch")
        self.advance_time_and_run(0.05)
        self.assertIn("c_slingshot_left", self.machine.coils)
        for ball in range(1, 4):
            self._drain_trough()
            if ball < 3:
                self.release_switch_and_run("s_plunger_lane", 0)
                self.advance_time_and_run(10)
        self.assertIsNone(self.machine.game)
        self.assertEqual(0, len(self.machine.default_platform.rules))
        self.assertFalse(left._enabled)
        self.assertFalse(right._enabled)


if __name__ == "__main__":
    unittest.main()
