import json
import os
import tempfile
import unittest
from unittest.mock import patch

import server


class TraduccionApertiumTests(unittest.TestCase):
    @patch("server.subprocess.run")
    def test_translate_one_uses_spanish_to_cusco_quechua_mode(self, run_mock):
        class Result:
            returncode = 0
            stdout = "Allin p'unchay\n"
            stderr = ""

        run_mock.return_value = Result()
        result = server.translate_one("Buenos días")
        self.assertEqual(result, "Allin p'unchay")
        args = run_mock.call_args.args[0]
        self.assertEqual(args[-1], "spa-quz")
        self.assertEqual(args[0], "apertium")
        self.assertEqual(run_mock.call_args.kwargs["input"], "Buenos días\n")

    @patch("server.subprocess.run")
    def test_translate_one_rejects_empty_output(self, run_mock):
        class Result:
            returncode = 0
            stdout = "\n"
            stderr = ""

        run_mock.return_value = Result()
        with self.assertRaises(RuntimeError):
            server.translate_one("Buenos días")

    @patch("server.subprocess.run")
    def test_translate_many_preserves_original_order(self, run_mock):
        def fake_run(args, input, **kwargs):
            class Result:
                returncode = 0
                stdout = input.strip()[::-1] + "\n"
                stderr = ""
            return Result()

        run_mock.side_effect = fake_run
        self.assertEqual(server.translate_many(["uno", "dos"]), ["onu", "sod"])


if __name__ == "__main__":
    unittest.main()
