// library.hpp - the whole library behind one function, for clients in another language (Godot, a web page): a request as JSON,
// the answer as JSON. {do: "..", ..} ->
// clang-format off
//   load    {cards, types, stages: the files}   {list, avatars, arts, stages, fullPool}   first of all; games go on with theirs
//   catalog {}                                  cards/catalog.json: every node a spell can have
//   check   {card} or {stage}: a file being made   {problems, boxes, nodes}: Cards::check in api/cards.hpp
//   deck    {deck}                              {problem, warning}                        "" = none
//   new     {game: options of api/game.hpp}     {game: its number}
//   replay  {replay, n?}                        {game}                                    a replay played up to its command n
//   send    {game, seat, cmd, rev?}             {why}                                     "" = done
//   state   {game, seat, all?}                  the state for a seat
//   left    {game, seat}                        {life, cards, extra}                      its cards still in hand, deck, extra deck
//   think   {game, ms, limit?}                  {more}                                    the bot thinks about ms long
//   bot     {game}                              {sent}                                    the bot plays what it decided
//   save    {game}                              the replay
//   close   {game}                              {}
// clang-format on
// Something wrong: {error: why}. While one thread is inside, a request from another gets {error: "busy"}.
#pragma once
#include <chrono>
#include <map>
#include <memory>
#include <mutex>
#include <optional>

#include "api/game.hpp"

namespace tpw::api {

class Library {
 public:
  Json request(const Json& r);
  std::string request(const std::string& text);  // the same as texts

 private:
  struct Playing {
    std::unique_ptr<Game> game;
    int rev = -1;                                 // the bot has thought about this version ..
    std::chrono::steady_clock::time_point since;  // .. from then on
  };
  Json done(const Json& r);
  std::mutex busy_;
  std::optional<Cards> cards_;
  std::map<int, Playing> games_;
  int next_ = 1;
};

const Json& catalog();  // cards/catalog.json, built into the library

}  // namespace tpw::api
