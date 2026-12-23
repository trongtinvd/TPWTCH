# cmake -DIN=catalog.json -DOUT=catalog.cpp -P embed.cmake: a file as a C++ array, so the library needs no files
file(READ ${IN} hex HEX)
string(REGEX REPLACE "([0-9a-f][0-9a-f])" "0x\\1," bytes "${hex}")
string(REGEX REPLACE "(0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,0x..,)" "\\1\n" bytes "${bytes}")
file(WRITE ${OUT} "#include <cstddef>\nnamespace tpw::api {\nextern const unsigned char kCatalog[];\nextern const std::size_t kCatalogSize;\nconst unsigned char kCatalog[] = {\n${bytes}\n};\nconst std::size_t kCatalogSize = sizeof(kCatalog);\n}  // namespace tpw::api\n")
