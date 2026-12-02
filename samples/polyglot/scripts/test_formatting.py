import unittest

from scripts.formatting import format_quantity


class FormatQuantityTest(unittest.TestCase):
    def test_marks_low_stock(self) -> None:
        self.assertEqual(format_quantity(3), "3 (low)")

    def test_plain_quantity(self) -> None:
        self.assertEqual(format_quantity(50), "50")


if __name__ == "__main__":
    unittest.main()
