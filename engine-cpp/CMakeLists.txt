# The C++ rules engine (design: the project doc CPP_ENGINE_DESIGN; how to build: README.md here).
# The library is standard C++20: no platform calls, no files, no clock in a rule, no threads.
cmake_minimum_required(VERSION 3.20)
project(tpwtch_engine CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
# a * b + c is two roundings on every computer, as in JS. Compilers may make one step of it where the processor can (newer PCs, phones):
# the last digit differs then, and the same game would not be the same everywhere
if(MSVC)
  add_compile_options(/fp:precise)
else()
  add_compile_options(-ffp-contract=off)
endif()
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release)
endif()

add_library(tpwtch STATIC 
  core/canon.cpp core/hash.cpp core/value.cpp
  cards/loader.cpp cards/check.cpp
  state/state.cpp state/state_json.cpp
  rules/pool.cpp rules/eval.cpp rules/board.cpp rules/targets.cpp rules/stats.cpp rules/known.cpp
  rules/moves.cpp rules/triggers.cpp rules/damage.cpp rules/stack.cpp rules/combat.cpp rules/turn.cpp
  nodes/math.cpp nodes/flow.cpp nodes/sets.cpp nodes/values.cpp nodes/history.cpp nodes/cards.cpp nodes/passives.cpp
  nodes/choices.cpp nodes/statuses.cpp nodes/actions.cpp
  view/text.cpp view/names.cpp view/view.cpp view/log.cpp
  bot/greedy.cpp api/cards.cpp api/game.cpp api/library.cpp
  ${CMAKE_CURRENT_BINARY_DIR}/catalog.cpp)
add_custom_command(OUTPUT ${CMAKE_CURRENT_BINARY_DIR}/catalog.cpp
  COMMAND ${CMAKE_COMMAND} -DIN=${CMAKE_CURRENT_SOURCE_DIR}/cards/catalog.json -DOUT=${CMAKE_CURRENT_BINARY_DIR}/catalog.cpp
          -P ${CMAKE_CURRENT_SOURCE_DIR}/cards/embed.cmake
  DEPENDS cards/catalog.json cards/embed.cmake)
target_compile_features(tpwtch PUBLIC cxx_std_20)
target_include_directories(tpwtch PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_include_directories(tpwtch SYSTEM PUBLIC third_party)
if(MSVC)
  target_compile_options(tpwtch PRIVATE /W4 /utf-8)
else()
  target_compile_options(tpwtch PRIVATE -Wall -Wextra -Wpedantic)
  if(CMAKE_CXX_COMPILER_ID STREQUAL "GNU")  # a false alarm of GCC about std::variant in initializer lists
    target_compile_options(tpwtch PRIVATE -Wno-maybe-uninitialized)
  endif()
endif()

# for a web page: tpw_request of wasm/library.cpp, as tpwtch.js + tpwtch.wasm (emcmake cmake ..)
if(EMSCRIPTEN)
  target_compile_options(tpwtch PUBLIC -fwasm-exceptions)
  add_executable(tpwtch-web wasm/library.cpp)
  target_link_libraries(tpwtch-web PRIVATE tpwtch)
  set_target_properties(tpwtch-web PROPERTIES OUTPUT_NAME tpwtch)
  set(stack STACK_SIZE)
  if(EMSCRIPTEN_VERSION VERSION_LESS 3.1.27)
    set(stack TOTAL_STACK)
  endif()
  target_link_options(tpwtch-web PRIVATE -fwasm-exceptions -sMODULARIZE -sEXPORT_NAME=TpwLibrary -sALLOW_MEMORY_GROWTH
    -sINITIAL_MEMORY=64MB -s${stack}=5MB -sEXPORTED_RUNTIME_METHODS=ccall -sENVIRONMENT=web,node)
  return()
endif()

option(TPWTCH_CLI "The command line: tests, bot games" ON)
if(NOT TPWTCH_CLI)
  return()
endif()
add_executable(tpwtch-cli cli/main.cpp cli/states.cpp cli/play.cpp cli/suites.cpp cli/views.cpp cli/bots.cpp cli/games.cpp
               cli/checks.cpp cli/scenes.cpp cli/fuzz.cpp)
target_link_libraries(tpwtch-cli PRIVATE tpwtch)

enable_testing()
add_test(NAME vectors COMMAND tpwtch-cli vectors ${CMAKE_CURRENT_SOURCE_DIR})
# every golden game from start to end, a hash after every command
add_test(NAME play COMMAND tpwtch-cli play ${CMAKE_CURRENT_SOURCE_DIR})
# small tests of cards and rules, written as data (tests/scenes/README.md)
add_test(NAME scenes COMMAND tpwtch-cli scenes ${CMAKE_CURRENT_SOURCE_DIR})
# random games: nothing stops the engine, and a replay is the same game
set(FUZZ_SEED 1 CACHE STRING "the first random game")
add_test(NAME fuzz COMMAND tpwtch-cli fuzz ${CMAKE_CURRENT_SOURCE_DIR} 20 ${FUZZ_SEED})
# what the engine answered before: states of the golden games, the commands and spell nodes of the old test suites (3200 tests of the JS
# engine this one was made from), what the seats see, the greedy bot, whole games, the card check. tests/bless.sh writes them again
add_test(NAME answers COMMAND ${CMAKE_COMMAND} -E tar xf ${CMAKE_CURRENT_SOURCE_DIR}/tests/answers.tar.xz WORKING_DIRECTORY ${CMAKE_BINARY_DIR})
set_tests_properties(answers PROPERTIES FIXTURES_SETUP answers)
foreach(name states suites views bots games checks)
  add_test(NAME ${name} COMMAND tpwtch-cli ${name} ${CMAKE_BINARY_DIR}/${name}.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(${name} PROPERTIES FIXTURES_REQUIRED answers)
endforeach()
