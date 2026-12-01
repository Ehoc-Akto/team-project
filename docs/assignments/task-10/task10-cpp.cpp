#include <iostream>
#include <string>

int add(int a, int b) {
    int sum = a + b;
    return sum;
}

int main() {
    int a = 20;
    int b = 22;
    int result = add(a, b);
    std::cout << "Result: " << result << std::endl;
    std::string name = "Byte AI";
    std::cout << "Name: " << name << std::endl;
    return 0;
}
