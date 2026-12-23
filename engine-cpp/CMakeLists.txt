# The C++ rules engine (design: the project doc CPP_ENGINE_DESIGN; how to build: README.md here).
# The library is standard C++20: no platform calls, no files, no clock in a rule, no threads.
cmake_minimum_required(VERSION 3.20)
project(tpwtch_engine CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release)
endif()

add_library(tpwtch STATIC core/canon.cpp core/hash.cpp cards/loader.cpp)
target_include_directories(tpwtch PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_include_directories(tpwtch SYSTEM PUBLIC third_party)
if(MSVC)
  target_compile_options(tpwtch PRIVATE /W4 /utf-8)
else()
  target_compile_options(tpwtch PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(tpwtch-cli cli/main.cpp)
target_link_libraries(tpwtch-cli PRIVATE tpwtch)

enable_testing()
add_test(NAME vectors COMMAND tpwtch-cli vectors ${CMAKE_CURRENT_SOURCE_DIR})
