// The end of a session record. These files grow large and only their last lines matter.
const fs = require("node:fs");

function fileTail(file) {
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const tail = Buffer.alloc(Math.min(size, 64 * 1024));
    const n = fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    return tail.toString("utf8", 0, n);
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { fileTail };
