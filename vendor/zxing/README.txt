Barcode reader for browsers without the built-in BarcodeDetector (every iPhone browser).
Loaded by app.js only on such phones, at the first scan; kept in the offline cache after that.

zxing-wasm 3.1.9 (npm), files taken unchanged from the package:
  zxing-reader.js     <- dist/iife/reader/index.js
  zxing_reader.wasm   <- dist/reader/zxing_reader.wasm
https://github.com/Sec-ant/zxing-wasm

Licences:
  zxing-wasm: MIT, see LICENSE-zxing-wasm.txt
  zxing-cpp and the zxing-wasm C++ bindings compiled into the .wasm: Apache License 2.0,
  see LICENSE-zxing-cpp-Apache-2.0.txt (https://github.com/zxing-cpp/zxing-cpp)
