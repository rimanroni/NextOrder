const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error('Install Node.js 24 LTS from https://nodejs.org, then reopen this window.');
  console.error('NextOrder requires at least Node.js 22.13.');
  process.exitCode = 1;
} else {
  console.log(`Node.js ${process.versions.node} is available.`);
}
