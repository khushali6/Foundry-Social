// Most suites exercise the full admin API; the team lock has its own test.
process.env.OVELLE_UNLOCK_TEAM = '1';
// Never run a real Higgsfield CLI from tests (one may be installed with Ovelle): suites that need one inject a fake runner.
process.env.OVELLE_HIGGSFIELD_CLI = '/nonexistent/higgsfield';
