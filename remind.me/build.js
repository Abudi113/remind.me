const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, 'public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir);
}

const filesToMove = [
  'index.html',
  'dashboard.html',
  'login.html',
  'register.html',
  'styles.css',
  'dashboard.css',
  'script.js'
];

filesToMove.forEach(file => {
  const src = path.join(__dirname, file);
  const dest = path.join(publicDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log(`Copied ${file} to public/`);
  }
});

console.log("Build script completed successfully.");
