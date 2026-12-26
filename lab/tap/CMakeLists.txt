# SPDX-License-Identifier: MIT
# Tap: a pass-through effect that streams the audio of its chain over UDP.

lab_add_plugin(Tap VERSION 0.1.0
    TapPlugin.cpp)

find_package(Threads REQUIRED)
target_link_libraries(Tap PRIVATE Threads::Threads)
