import { useEffect, useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Logo } from '../components/Logo';
import { Icon } from '../components/Icon';
import { useSession, signUp, logIn } from '../store/zeroStore';
import { isValidUsername, normalizeUsername } from '../fabric/fabric-identity';
import { fabricDHT } from '../fabric/fabric-dht';
import { fabricTransport } from '../fabric/fabric-transport';
import { safeHaptic } from '../lib/format';

type Mode = 'landing' | 'signup' | 'login' | 'recover';

export const Route = createFileRoute('/auth')({
  component: AuthScreen,
});

function AuthScreen() {
  const session = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('landing');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pow, setPow] = useState<{ nonce: number; hash: string; ms: number } | null>(null);
  const [phrase, setPhrase] = useState<string[] | null>(null);

  useEffect(() => {
    if (session) navigate({ to: '/home', replace: true });
  }, [session, navigate]);

  const checkUsername = (raw: string) => {
    const clean = normalizeUsername(raw);
    if (!isValidUsername(clean)) return '3–20 chars · lowercase letters, numbers, _';
    const claim = fabricDHT.getHandleClaim(clean);
    if (claim) return 'That handle is already claimed on the mesh.';
    return '';
  };

  const submitSignup = async () => {
    setError('');
    const problem = checkUsername(username);
    if (problem) return setError(problem);
    if (password.length < 6) return setError('Master password must be at least 6 characters.');
    if (confirm !== password) return setError('Passwords do not match.');
    setBusy(true);
    try {
      const { createIdentitySession } = await import('../fabric/fabric-identity');
      const result = await createIdentitySession(username, password);
      setPow({ nonce: result.powNonce, hash: result.powHashHex, ms: result.powElapsedMs });
      await signUp(username, password, displayName);
      setPhrase(result.session.recoveryPhrase);
      setMode('recover');
      void safeHaptic('heavy');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign up failed');
    } finally {
      setBusy(false);
    }
  };

  const submitLogin = async () => {
    setError('');
    if (!isValidUsername(normalizeUsername(username))) return setError('Enter a valid username.');
    if (!password) return setError('Enter your master password.');
    setBusy(true);
    try {
      const s = await logIn(username, password);
      void safeHaptic('medium');
      navigate({ to: '/home' });
      void s;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'recover' && phrase) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-6 py-10">
        <div className="w-full max-w-md animate-fade-up">
          <div className="mb-6 text-center">
            <Logo size={72} className="mx-auto" />
            <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight">ZERO</h1>
            <p className="mt-1 text-sm font-semibold text-ash">Your 12-word recovery phrase</p>
          </div>
          <div className="rounded-3xl border border-hairline bg-charcoal p-5">
            <p className="mb-3 text-xs leading-relaxed text-ash">
              These 12 words are derived from your Argon2id Brain-Key. Write them down. They prove
              ownership of <span className="font-bold text-white">@{normalizeUsername(username)}</span> on
              the ZERO-FABRIC mesh.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {phrase.map((word, i) => (
                <div key={word + i} className="rounded-xl border border-hairline bg-black px-2 py-2.5 text-center">
                  <span className="mr-1 text-[10px] font-bold tabular-nums text-muted">{i + 1}</span>
                  <span className="font-grotesk text-[13px] font-bold text-white">{word}</span>
                </div>
              ))}
            </div>
            {pow ? (
              <p className="mt-3 text-[10px] font-semibold text-muted">
                PoW handle claim · nonce {pow.nonce} · {pow.hash.slice(0, 12)}… · {pow.ms} ms
              </p>
            ) : null}
          </div>
          <button
            onClick={() => {
              void safeHaptic('heavy');
              navigate({ to: '/home' });
            }}
            className="mt-6 w-full rounded-full bg-white py-3.5 font-display text-sm font-extrabold text-black transition active:scale-[0.98]"
          >
            Enter ZERO
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'landing') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-6 py-10">
        <div className="w-full max-w-md text-center animate-fade-up">
          <Logo size={72} className="mx-auto" />
          <h1 className="mt-5 font-display text-5xl font-extrabold tracking-tighter">ZERO</h1>
          <p className="mt-2 text-sm font-medium leading-relaxed text-ash">
            The X-style social platform powered by the serverless ZERO-FABRIC mesh.
            <br />
            No servers. No ads. No #1234 tags.
          </p>
          <div className="mt-8 space-y-3">
            <button
              onClick={() => {
                void safeHaptic('light');
                setMode('signup');
              }}
              className="w-full rounded-full bg-white py-3.5 font-display text-sm font-extrabold text-black transition active:scale-[0.98]"
            >
              Create indestructible account
            </button>
            <button
              onClick={() => {
                void safeHaptic('light');
                setMode('login');
              }}
              className="w-full rounded-full border border-strong py-3.5 font-display text-sm font-extrabold text-white transition hover:border-white active:scale-[0.98]"
            >
              Log in with Brain-Key
            </button>
          </div>
          <div className="mt-10 grid grid-cols-3 gap-2 text-center">
            <MeshStat value={String(fabricTransport.getConnectedPeers())} label="Peers" />
            <MeshStat value={String(fabricTransport.getDhtNodes())} label="DHT nodes" />
            <MeshStat value="16" label="Vault replicas" />
          </div>
        </div>
      </div>
    );
  }

  const isSignup = mode === 'signup';
  return (
    <div className="flex min-h-dvh flex-col px-6 py-10">
      <div className="mx-auto w-full max-w-md animate-fade-up">
        <div className="mb-8 flex items-center gap-3">
          <button
            onClick={() => setMode('landing')}
            aria-label="Back"
            className="rounded-full border border-hairline p-2 text-ash transition hover:border-white hover:text-white"
          >
            <Icon name="arrowLeft" size={18} />
          </button>
          <Logo size={40} />
          <div>
            <h1 className="font-display text-lg font-extrabold">{isSignup ? 'Create account' : 'Welcome back'}</h1>
            <p className="text-xs font-semibold text-ash">
              {isSignup ? 'Argon2id Brain-Key · 12-word backup' : 'Brain-Key recovers from the 16-peer vault'}
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <Field
            label="Username"
            value={username}
            onChange={setUsername}
            placeholder="e.g. void_arch"
            hint={username ? checkUsername(username) || 'Clean handle available on the mesh' : 'Lowercase letters, numbers, underscore'}
            mono
          />
          {isSignup ? (
            <Field label="Display name (optional)" value={displayName} onChange={setDisplayName} placeholder="VOID ARCH" />
          ) : null}
          <Field
            label="Master password"
            value={password}
            onChange={setPassword}
            type="password"
            placeholder="At least 6 characters"
          />
          {isSignup ? (
            <Field label="Confirm password" value={confirm} onChange={setConfirm} type="password" placeholder="Repeat it" />
          ) : null}
        </div>

        {error ? (
          <p className="mt-4 rounded-2xl border border-white/20 bg-charcoal px-4 py-3 text-xs font-bold text-white">
            {error}
          </p>
        ) : null}

        <button
          onClick={() => void (isSignup ? submitSignup() : submitLogin())}
          disabled={busy}
          className="mt-6 w-full rounded-full bg-white py-3.5 font-display text-sm font-extrabold text-black transition active:scale-[0.98] disabled:opacity-50"
        >
          {busy ? 'Deriving Brain-Key…' : isSignup ? 'Sign up' : 'Log in'}
        </button>

        <button
          onClick={() => {
            setError('');
            setMode(isSignup ? 'login' : 'signup');
          }}
          className="mt-3 w-full text-center text-xs font-bold text-ash transition hover:text-white"
        >
          {isSignup ? 'Already have a Brain-Key? Log in' : 'New to ZERO? Create an account'}
        </button>

        <div className="mt-8 rounded-2xl border border-hairline bg-charcoal p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Icon name="shield" size={14} />
            ZERO-FABRIC identity
          </div>
          <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-ash">
            <li>· Argon2id key derivation — reinstall anywhere, same account</li>
            <li>· Ed25519 signatures + X25519 E2EE for DMs</li>
            <li>· PoW-gated handle claims prevent username squatting</li>
            <li>· Profile vault replicated to 16 closest DHT peers</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
  type = 'text',
  mono = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  type?: string;
  mono?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-ash">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect="off"
        className={`w-full rounded-2xl border border-hairline bg-black px-4 py-3 text-sm text-white placeholder:text-muted focus:border-white focus:outline-none ${
          mono ? 'font-grotesk' : ''
        }`}
      />
      {hint ? <span className="mt-1 block text-[11px] font-semibold text-muted">{hint}</span> : null}
    </label>
  );
}

function MeshStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-hairline bg-charcoal px-2 py-3">
      <div className="font-display text-xl font-extrabold tabular-nums">{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-ash">{label}</div>
    </div>
  );
}
