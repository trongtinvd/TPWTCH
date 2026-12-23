// extension.cpp - the library as a Godot class: Tpw.request(Dictionary) -> Dictionary (api/library.hpp). It may be called from a
// thread.
#include <gdextension_interface.h>

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>

#include "api/library.hpp"

namespace {

using godot::Array, godot::Dictionary, godot::String, godot::Variant;
using tpw::Json;

String toGodot(const std::string& s) { return String::utf8(s.data(), static_cast<int64_t>(s.size())); }
Variant toGodot(const Json& j) {
  switch (j.type()) {
    case Json::value_t::boolean:
      return j.get<bool>();
    case Json::value_t::number_integer:
    case Json::value_t::number_unsigned:
      return j.get<int64_t>();
    case Json::value_t::number_float: {
      const double x = j.get<double>();
      if (x == static_cast<double>(static_cast<int64_t>(x))) return static_cast<int64_t>(x);
      return x;
    }
    case Json::value_t::string:
      return toGodot(j.get_ref<const std::string&>());
    case Json::value_t::array: {
      Array out;
      out.resize(static_cast<int64_t>(j.size()));
      for (std::size_t i = 0; i < j.size(); ++i) out[static_cast<int64_t>(i)] = toGodot(j[i]);
      return out;
    }
    case Json::value_t::object: {
      Dictionary out;
      for (const auto& [k, v] : j.items()) out[toGodot(k)] = toGodot(v);
      return out;
    }
    default:
      return {};
  }
}
std::string toText(const String& s) {
  const godot::CharString c = s.utf8();
  return {c.get_data(), static_cast<std::size_t>(c.length())};
}
Json toJson(const Variant& v) {
  switch (v.get_type()) {
    case Variant::BOOL:
      return static_cast<bool>(v);
    case Variant::INT:
      return static_cast<int64_t>(v);
    case Variant::FLOAT: {
      const double x = v;
      if (x == static_cast<double>(static_cast<int64_t>(x)))
        return static_cast<int64_t>(x);  // Godot reads every number of a file as one
      return x;
    }
    case Variant::STRING:
    case Variant::STRING_NAME:
      return toText(v);
    case Variant::DICTIONARY: {
      const Dictionary d = v;
      const Array keys = d.keys();
      Json out = Json::object();
      for (int64_t i = 0; i < keys.size(); ++i) out[toText(keys[i])] = toJson(d[keys[i]]);
      return out;
    }
    case Variant::NIL:
      return nullptr;
    default: {
      if (v.get_type() < Variant::ARRAY) return toText(v.stringify());
      const Array a = v;  // the packed arrays too
      Json out = Json::array();
      for (int64_t i = 0; i < a.size(); ++i) out.push_back(toJson(a[i]));
      return out;
    }
  }
}

}  // namespace

class Tpw : public godot::RefCounted {
  GDCLASS(Tpw, godot::RefCounted)

 public:
  Dictionary request(const Dictionary& r) { return toGodot(library_.request(toJson(r))); }

 protected:
  static void _bind_methods() { godot::ClassDB::bind_method(godot::D_METHOD("request", "request"), &Tpw::request); }

 private:
  tpw::api::Library library_;
};

extern "C" GDExtensionBool GDE_EXPORT tpwtch_init(GDExtensionInterfaceGetProcAddress get, GDExtensionClassLibraryPtr library,
                                                  GDExtensionInitialization* init) {
  const godot::GDExtensionBinding::InitObject start(get, library, init);
  start.register_initializer([](godot::ModuleInitializationLevel level) {
    if (level == godot::MODULE_INITIALIZATION_LEVEL_SCENE) GDREGISTER_CLASS(Tpw);
  });
  start.register_terminator([](godot::ModuleInitializationLevel) {});
  start.set_minimum_library_initialization_level(godot::MODULE_INITIALIZATION_LEVEL_SCENE);
  return start.init();
}
