const { parse } = require('csv-parse/sync');

function parseCsvToObjects(csvText) {
  return parse(csvText, { columns: true, skip_empty_lines: true });
}

module.exports = { parseCsvToObjects };
