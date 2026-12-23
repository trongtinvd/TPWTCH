// library.cpp - the library for a web page (and for Godot's web build, which talks to it through JavaScript): tpw_request takes a
// request as text and gives the answer as text (api/library.hpp). The text lives until the next request.
#include "api/library.hpp"

#include <emscripten/emscripten.h>

#include <string>

extern "C" EMSCRIPTEN_KEEPALIVE const char* tpw_request(const char* text) {
  static tpw::api::Library library;
  static std::string answer;
  answer = library.request(std::string(text));
  return answer.c_str();
}
