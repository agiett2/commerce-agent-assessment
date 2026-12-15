const fs = require('fs');
const os = require('os');
const path = require('path');

// The suites truncate every data file, so they must never see the real data/ directory.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'store-api-test-'));
