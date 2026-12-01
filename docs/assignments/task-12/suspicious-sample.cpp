#include <windows.h>
#include <winhttp.h>
#include <iostream>
#pragma comment(lib, "winhttp.lib")

static void networkMarkers() {
    HINTERNET session = WinHttpOpen(
        L"ByteAI-Static-Analysis",
        WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0);
    if (session) WinHttpCloseHandle(session);
}

static void registryMarkers() {
    HKEY key = nullptr;
    RegOpenKeyExA(HKEY_CURRENT_USER,
                  "Software\\ByteAI\\StaticAnalysis",
                  0,
                  KEY_READ,
                  &key);
    if (key) RegCloseKey(key);
}

static void filesystemMarkers() {
    HANDLE file = CreateFileA(
        "C:\\Temp\\byteai-static-analysis.txt",
        GENERIC_WRITE,
        0,
        nullptr,
        CREATE_ALWAYS,
        FILE_ATTRIBUTE_NORMAL,
        nullptr);
    if (file != INVALID_HANDLE_VALUE) {
        const char content[] = "static analysis marker";
        DWORD written = 0;
        WriteFile(file, content, sizeof(content) - 1, &written, nullptr);
        CloseHandle(file);
    }
}

int main() {
    std::cout << "Safe static-analysis marker. No network activity." << std::endl;
    std::cout << "network.example.invalid" << std::endl;
    std::cout << "Software\\ByteAI\\StaticAnalysis" << std::endl;
    std::cout << "C:\\Temp\\byteai-static-analysis.txt" << std::endl;
    return 0;
}
