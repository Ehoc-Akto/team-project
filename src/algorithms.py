"""Функции для учебного анализа и измерения качества кода."""


def linear_search(values: list[int], target: int) -> int:
    """Возвращает индекс первого вхождения target или -1."""
    for index, value in enumerate(values):
        if value == target:
            return index
    return -1


def insertion_sort(values: list[int]) -> list[int]:
    """Сортирует копию списка методом вставок."""
    result = values.copy()
    for index in range(1, len(result)):
        key = result[index]
        position = index - 1
        while position >= 0 and result[position] > key:
            result[position + 1] = result[position]
            position -= 1
        result[position + 1] = key
    return result


def fibonacci(number: int) -> int:
    """Возвращает число Фибоначчи для неотрицательного number."""
    if number < 0:
        raise ValueError("number must be non-negative")
    if number == 0:
        return 0
    if number == 1:
        return 1
    previous, current = 0, 1
    for _ in range(2, number + 1):
        previous, current = current, previous + current
    return current


def calculate_average(values: list[float]) -> float:
    """Возвращает среднее арифметическое непустого списка."""
    if not values:
        raise ValueError("values must not be empty")
    return sum(values) / len(values)


if __name__ == "__main__":
    print(insertion_sort([5, 2, 9, 1, 7]))
