// check.hpp - counts and names what differs, for the commands of the command line.
#pragma once
#include <iostream>
#include <string>

namespace tpw::cli {

struct Check {
  int passed = 0, failed = 0, limit = 20;
  bool eq(const std::string& what, const std::string& got, const std::string& want) {
    if (got == want) return ++passed, true;
    if (++failed <= limit) std::cout << "FAIL " << what << "\n  expected " << want << "\n  got      " << got << "\n";
    return false;
  }
  // the last line; the exit code. enough: whether there was anything to check
  int report(const std::string& about, bool enough) const {
    std::cout << "---- " << passed << " passed, " << failed << " failed (" << about << ")\n";
    return failed || !enough ? 1 : 0;
  }
};

}  // namespace tpw::cli
