import unittest

from src.algorithms import calculate_average, fibonacci, insertion_sort, linear_search


class AlgorithmsTest(unittest.TestCase):
    def test_linear_search_found(self):
        self.assertEqual(linear_search([4, 8, 15, 16, 23, 42], 16), 3)

    def test_linear_search_not_found(self):
        self.assertEqual(linear_search([4, 8, 15], 99), -1)

    def test_insertion_sort(self):
        self.assertEqual(insertion_sort([5, 2, 9, 1, 7]), [1, 2, 5, 7, 9])

    def test_insertion_sort_empty(self):
        self.assertEqual(insertion_sort([]), [])

    def test_insertion_sort_duplicate_and_negative_values(self):
        self.assertEqual(insertion_sort([3, -1, 3, 2, -1]), [-1, -1, 2, 3, 3])

    def test_insertion_sort_does_not_modify_input(self):
        values = [5, 2, 9]
        insertion_sort(values)
        self.assertEqual(values, [5, 2, 9])

    def test_fibonacci(self):
        self.assertEqual(fibonacci(0), 0)
        self.assertEqual(fibonacci(1), 1)
        self.assertEqual(fibonacci(10), 55)

    def test_fibonacci_negative(self):
        with self.assertRaises(ValueError):
            fibonacci(-1)

    def test_calculate_average(self):
        self.assertAlmostEqual(calculate_average([1.0, 2.0, 3.0]), 2.0)

    def test_calculate_average_empty(self):
        with self.assertRaises(ValueError):
            calculate_average([])


if __name__ == "__main__":
    unittest.main()
