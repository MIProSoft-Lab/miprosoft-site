// A problem that doesn't stop the build, said once: in the log and, in GitHub
// Actions, as an annotation in the run's summary.
const said = new Set();
export function warn(message) {
  if (said.has(message)) return;
  said.add(message);
  console.warn(process.env.GITHUB_ACTIONS ? `::warning title=Site content::${message}` : `Warning: ${message}`);
}
