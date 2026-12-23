// pauses.hpp - a function that stops at co_yield and goes on at the next step(): long work in slices, without a thread
#pragma once
#include <coroutine>
#include <exception>
#include <utility>

namespace tpw {

class Pauses {
 public:
  struct promise_type {
    std::exception_ptr error;
    Pauses get_return_object() { return Pauses(std::coroutine_handle<promise_type>::from_promise(*this)); }
    std::suspend_always initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    std::suspend_always yield_value(char) noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() { error = std::current_exception(); }
  };
  Pauses() = default;
  Pauses(Pauses&& o) noexcept : at_(std::exchange(o.at_, nullptr)) {}
  Pauses& operator=(Pauses&& o) noexcept {
    std::swap(at_, o.at_);
    return *this;
  }
  ~Pauses() {
    if (at_) at_.destroy();
  }
  // goes on to the next pause; false = it is done. Throws what the work threw
  bool step() {
    if (!at_ || at_.done()) return false;
    at_.resume();
    if (at_.promise().error) std::rethrow_exception(std::exchange(at_.promise().error, nullptr));
    return !at_.done();
  }

 private:
  explicit Pauses(std::coroutine_handle<promise_type> at) : at_(at) {}
  std::coroutine_handle<promise_type> at_ = nullptr;
};

}  // namespace tpw
