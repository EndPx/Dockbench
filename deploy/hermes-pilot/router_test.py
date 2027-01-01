import unittest

from router import text_prompt


class PromptTests(unittest.TestCase):
    def test_resumed_prompt_includes_complete_recent_turn(self):
        prompt = text_prompt([
            {"role": "system", "content": "Local configuration"},
            {"role": "user", "content": "Our reference is NORTH-27."},
            {"role": "assistant", "content": "Recorded."},
            {"role": "user", "content": "What is the reference?"},
        ])
        self.assertIn("NORTH-27", prompt)
        self.assertNotIn("Local configuration", prompt)
        self.assertTrue(prompt.endswith("What is the reference?"))

    def test_history_preserves_byte_limit_and_current_message(self):
        messages = [
            {"role": "user", "content": "é" * 500},
            {"role": "assistant", "content": "Acknowledge."},
            {"role": "user", "content": "Continue here."},
        ]
        self.assertEqual(text_prompt(messages), "Continue here.")
        with self.assertRaises(ValueError):
            text_prompt([{"role": "user", "content": "é" * 513}])

    def test_tool_results_are_rejected(self):
        with self.assertRaises(ValueError):
            text_prompt([
                {"role": "tool", "content": "A private tool result"},
                {"role": "user", "content": "Continue."},
            ])


if __name__ == "__main__":
    unittest.main()
