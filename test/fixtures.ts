// Fake credentials assembled at runtime so this file never contains a literal
// token that secret scanners or GitHub push protection would flag.
const rep = (c: string, n: number) => c.repeat(n);
const mix = (n: number) => 'Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z'.repeat(4).slice(0, n);

export const FAKE = {
  github: 'gh' + 'p_' + mix(36),
  gitlab: 'gl' + 'pat-' + mix(20),
  githubPat: 'github' + '_pat_' + mix(60),
  anthropic: 'sk-' + 'ant-api03-' + mix(40),
  openai: 'sk-' + 'proj-' + mix(48),
  awsId: 'AK' + 'IA' + rep('Q', 4) + '7EXAMPLE2345',
  awsSecret: mix(40).replace(/[^A-Za-z0-9]/g, 'a'),
  stripe: 'sk' + '_live_' + mix(24),
  slack: 'xo' + 'xb-' + '1234567890-' + mix(20),
  google: 'AI' + 'za' + mix(35),
  npm: 'np' + 'm_' + mix(36),
  huggingface: 'h' + 'f_' + mix(34).replace(/[^A-Za-z]/g, 'q'),
  supabaseSecret: 'sb' + '_secret_' + mix(32),
  supabasePublishable: 'sb' + '_publishable_' + mix(32),
  jwt: 'ey' + 'JhbGciOiJIUzI1NiJ9.' + 'ey' + 'Jyb2xlIjoic2VydmljZV9yb2xlIn0.' + mix(43),
  pem:
    '-----BEGIN ' + 'PRIVATE KEY-----\n' + mix(64) + '\n' + mix(64) + '\n-----END ' + 'PRIVATE KEY-----',
  custom: 'whsec' + '_' + mix(30), // a webhook secret with no known pattern
  dbPassword: 'Tr0ub4dor' + '&3horse',
};

/** A PGP private key block and a PEM key cut off before its END line (`head -4 id_rsa`). */
export const FAKE_KEYS = {
  pgp:
    '-----BEGIN PGP ' + 'PRIVATE KEY BLOCK-----\nComment: test\n\n' + mix(64) + '\n' + mix(60) + '\n=abcd\n-----END PGP ' +
    'PRIVATE KEY BLOCK-----',
  truncatedPem: '-----BEGIN RSA ' + 'PRIVATE KEY-----\n' + mix(64) + '\n' + mix(64) + '\n' + mix(32),
};
