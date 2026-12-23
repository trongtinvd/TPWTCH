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
               cli/checks.cpp)
target_link_libraries(tpwtch-cli PRIVATE tpwtch)

enable_testing()
add_test(NAME vectors COMMAND tpwtch-cli vectors ${CMAKE_CURRENT_SOURCE_DIR})
# every golden game from start to end, a hash after every command
add_test(NAME play COMMAND tpwtch-cli play ${CMAKE_CURRENT_SOURCE_DIR})
# states of the golden games, written by the JS engine first (needs Node; without it this test is left out)
find_program(NODE node)
if(NODE)
  add_test(NAME write-states COMMAND ${NODE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/run.js --cpp-states=${CMAKE_BINARY_DIR}/states.jsonl)
  add_test(NAME states COMMAND tpwtch-cli states ${CMAKE_BINARY_DIR}/states.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(write-states PROPERTIES FIXTURES_SETUP states)
  set_tests_properties(states PROPERTIES FIXTURES_REQUIRED states)
  # every command and spell node the JS test suites run, done again
  add_test(NAME write-suites COMMAND ${NODE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/run.js --cpp-suites=${CMAKE_BINARY_DIR}/suites.jsonl)
  add_test(NAME suites COMMAND tpwtch-cli suites ${CMAKE_BINARY_DIR}/suites.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(write-suites PROPERTIES FIXTURES_SETUP suites)
  set_tests_properties(suites PROPERTIES FIXTURES_REQUIRED suites)
  # what each seat sees in the golden games
  add_test(NAME write-views COMMAND ${NODE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/run.js --cpp-views=${CMAKE_BINARY_DIR}/views.jsonl)
  add_test(NAME views COMMAND tpwtch-cli views ${CMAKE_BINARY_DIR}/views.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(write-views PROPERTIES FIXTURES_SETUP views)
  set_tests_properties(views PROPERTIES FIXTURES_REQUIRED views)
  # cards with mistakes: what the card check says of them
  add_test(NAME write-checks COMMAND ${NODE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/run.js --cpp-check=${CMAKE_BINARY_DIR}/checks.jsonl)
  add_test(NAME checks COMMAND tpwtch-cli checks ${CMAKE_BINARY_DIR}/checks.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(write-checks PROPERTIES FIXTURES_SETUP checks)
  set_tests_properties(checks PROPERTIES FIXTURES_REQUIRED checks)
  # what the greedy bot decides in some of them
  add_test(NAME write-bots COMMAND ${NODE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/run.js --cpp-bots=${CMAKE_BINARY_DIR}/bots.jsonl --games=12 --step=60)
  add_test(NAME bots COMMAND tpwtch-cli bots ${CMAKE_BINARY_DIR}/bots.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(write-bots PROPERTIES FIXTURES_SETUP bots)
  set_tests_properties(bots PROPERTIES FIXTURES_REQUIRED bots)
  # whole games through the API, as a client plays them
  add_test(NAME write-games COMMAND ${NODE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/run.js --cpp-games=${CMAKE_BINARY_DIR}/games.jsonl)
  add_test(NAME games COMMAND tpwtch-cli games ${CMAKE_BINARY_DIR}/games.jsonl ${CMAKE_CURRENT_SOURCE_DIR})
  set_tests_properties(write-games PROPERTIES FIXTURES_SETUP games)
  set_tests_properties(games PROPERTIES FIXTURES_REQUIRED games)
endif()
