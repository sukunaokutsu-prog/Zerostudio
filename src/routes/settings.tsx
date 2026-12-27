import { useEffect, useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Avatar } from '../components/Avatar';
import { Icon, type IconName } from '../components/Icon';
import { Modal } from '../components/Sheet';
import { EmptyState } from '../components/EmptyState';
import { Logo } from '../components/Logo';
import {
  useZeroStore,
  useSession,
  currentPrefs,
  currentUsername,
  updateWeights,
  updateNotificationPrefs,
  setStorageCap,
  clearCache,
  changePassword,
  logOut,
  storageUsageMB,
  setPrivacy,
  getProfile,
  journalSnapshot,
} from '../store/zeroStore';
import { DEFAULT_WEIGHTS, loadWeights } from '../fabric/ZeroRank';
import { fabricDHT } from '../fabric/fabric-dht';
import { fabricTransport } from '../fabric/fabric-transport';
import { safeHaptic } from '../lib/format';
import type { AlgorithmWeights } from '../types/zero';

export const Route = createFileRoute('/settings')({
  component: SettingsRoute,
});

function SettingsRoute() {
  const session = useSession();
  const navigate = useNavigate();
  const snapshot = useZeroStore((s) => s);
  const meshStats = snapshot.meshStats;
  const [phraseOpen, setPhraseOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [cacheCleared, setCacheCleared] = useState(false);
  const [saved, setSaved] = useState(false);
  const me = currentUsername();
  const profile = getProfile(me);
  const prefs = currentPrefs();

  useEffect(() => {
    if (!session) navigate({ to: '/auth', replace: true });
  }, [session, navigate]);

  if (!session) return null;

  const weights = loadWeights();

  const savePassword = async () => {
    setError('');
    if (newPassword.length < 6) return setError('New password must be at least 6 characters.');
    if (newPassword !== confirm) return setError('Passwords do not match.');
    try {
      await changePassword(oldPassword, newPassword);
      setPasswordOpen(false);
      setOldPassword('');
      setNewPassword('');
      setConfirm('');
      void safeHaptic('heavy');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    }
  };

  const doClearCache = async () => {
    await clearCache();
    setCacheCleared(true);
    void safeHaptic('medium');
    setTimeout(() => setCacheCleared(false), 2500);
  };

  const saveSnapshot = async () => {
    await journalSnapshot();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="space-y-5 px-4 py-5 pb-24">
      <section className="flex items-center gap-3 rounded-3xl border border-hairline bg-charcoal p-4">
        <Avatar src={profile?.avatarCid ?? null} username={session.username} size={56} ring />
        <div className="min-w-0">
          <div className="truncate font-display text-lg font-extrabold text-white">
            {profile?.displayName || session.username.toUpperCase()}
          </div>
          <div className="truncate text-xs font-semibold text-ash">@{session.username}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[10px] font-bold text-muted">
            <Icon name="shield" size={11} />
            Brain-Key · {session.publicKeyHex.slice(0, 12)}…
          </div>
        </div>
      </section>

      <Section title="Account" icon="user">
        <Row
          icon="key"
          label="View 12-word recovery phrase"
          hint="Derived from your Argon2id Brain-Key"
          onClick={() => setPhraseOpen(true)}
        />
        <Row
          icon="lock"
          label="Change master password"
          hint="Re-encrypts the local AES-256-GCM vault"
          onClick={() => setPasswordOpen(true)}
        />
        <Row
          icon={profile?.privacy === 'private' ? 'lock' : 'globe'}
          label={profile?.privacy === 'private' ? 'Private account' : 'Public account'}
          hint={profile?.privacy === 'private' ? 'Followers need approval' : 'Anyone can follow you'}
          action={
            <button
              onClick={() => {
                setPrivacy(profile?.privacy === 'private' ? 'public' : 'private');
                void safeHaptic('medium');
              }}
              className={`relative h-6 w-11 rounded-full transition ${profile?.privacy === 'private' ? 'bg-white' : 'bg-strong'}`}
              aria-label="Toggle private account"
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-black transition-all ${
                  profile?.privacy === 'private' ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          }
        />
        <Row
          icon="logout"
          label="Log out"
          hint="Session stays derivable from your Brain-Key"
          onClick={() => {
            logOut();
            navigate({ to: '/auth' });
          }}
          danger
        />
      </Section>

      <Section title="My Algorithm" icon="sliders">
        <p className="mb-3 text-[11px] leading-relaxed text-ash">
          ZeroRank runs 100% on-device. Tune the weights — re-ranking finishes in under 5 ms after every
          swipe. Dislikes carry a strict −6.0 penalty.
        </p>
        <Slider label="Watch completion" value={weights.watchCompletion} min={0} max={10} step={0.1}
          onChange={(v) => updateWeights({ ...weights, watchCompletion: v })} />
        <Slider label="Re-watch" value={weights.rewatch} min={0} max={10} step={0.1}
          onChange={(v) => updateWeights({ ...weights, rewatch: v })} />
        <Slider label="Likes" value={weights.likes} min={0} max={10} step={0.1}
          onChange={(v) => updateWeights({ ...weights, likes: v })} />
        <Slider label="Shares" value={weights.shares} min={0} max={10} step={0.1}
          onChange={(v) => updateWeights({ ...weights, shares: v })} />
        <Slider label="Following boost" value={weights.followingBoost} min={0} max={10} step={0.1}
          onChange={(v) => updateWeights({ ...weights, followingBoost: v })} />
        <Slider label="Wildcard discovery" value={weights.wildcardDiscovery} min={0} max={10} step={0.1}
          onChange={(v) => updateWeights({ ...weights, wildcardDiscovery: v })} />
        <button
          onClick={() => {
            updateWeights({ ...DEFAULT_WEIGHTS });
            void safeHaptic('light');
          }}
          className="mt-3 w-full rounded-full border border-hairline py-2.5 text-xs font-extrabold text-ash transition hover:border-white hover:text-white"
        >
          Reset to ZERO defaults
        </button>
      </Section>

      <Section title="Notification Studio" icon="bell">
        <Toggle label="Direct messages" hint="zero_dms channel with inline reply"
          value={prefs.notificationPrefs.dms}
          onChange={(v) => updateNotificationPrefs({ dms: v })} />
        <Toggle label="Social activity" hint="zero_social channel"
          value={prefs.notificationPrefs.social}
          onChange={(v) => updateNotificationPrefs({ social: v })} />
        <Toggle label="Custom sound" hint="Minimal monochrome chime"
          value={prefs.notificationPrefs.sound}
          onChange={(v) => updateNotificationPrefs({ sound: v })} />
        <Toggle label="Message preview" hint="Show sender and body in the island"
          value={prefs.notificationPrefs.preview}
          onChange={(v) => updateNotificationPrefs({ preview: v })} />
      </Section>

      <Section title="Mesh Vault Control" icon="database">
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <Metric value={String(meshStats.connectedPeers)} label="Live peers" />
          <Metric value={String(meshStats.dhtNodes)} label="DHT nodes" />
          <Metric value={`${meshStats.storageUsedMB.toFixed(1)} MB`} label="Vault used" />
        </div>
        <div className="mb-3 rounded-2xl border border-hairline bg-black p-3">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold">
            <span className="text-ash">Storage cap</span>
            <span className="tabular-nums text-white">{prefs.storageCapMB} MB</span>
          </div>
          <input
            type="range"
            min={50}
            max={500}
            step={10}
            value={prefs.storageCapMB}
            onChange={(e) => setStorageCap(Number(e.target.value))}
            className="w-full accent-white"
            aria-label="Storage cap"
          />
          <div className="mt-1 flex justify-between text-[9px] font-bold text-muted">
            <span>50 MB</span>
            <span>500 MB</span>
          </div>
        </div>
        <div className="mb-3 space-y-1">
          {fabricTransport.getRelayFleet().map((relay) => (
            <div key={relay.id} className="flex items-center gap-2 text-[11px]">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              <span className="font-grotesk font-bold text-white">{relay.url}</span>
              <span className="ml-auto text-muted">{relay.kind}</span>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void doClearCache()}
            className="flex-1 rounded-full border border-hairline py-2.5 text-xs font-extrabold text-ash transition hover:border-white hover:text-white"
          >
            {cacheCleared ? 'Cache cleared' : 'Clear cache'}
          </button>
          <button
            onClick={() => void saveSnapshot()}
            className="flex-1 rounded-full border border-hairline py-2.5 text-xs font-extrabold text-ash transition hover:border-white hover:text-white"
          >
            {saved ? 'Journal saved' : 'Snapshot journal'}
          </button>
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-muted">
          Blob cache: {meshStats.storageUsedMB.toFixed(1)} MB · dead-drops stored on 7 closest peers ·
          profiles replicated to 16 peers · relay status{' '}
          <span className="font-bold text-white">{fabricTransport.getRelayStatus()}</span>
        </p>
      </Section>

      <section className="flex flex-col items-center gap-2 pb-6 pt-2 text-center">
        <Logo size={40} />
        <span className="font-display text-sm font-extrabold text-white">ZERO v1.0.0</span>
        <span className="text-[10px] font-semibold text-muted">
          ZERO-FABRIC · serverless P2P mesh · Argon2id · Ed25519 · X25519 · AES-256-GCM · RS(6+4)
        </span>
      </section>

      <Modal open={phraseOpen} onClose={() => setPhraseOpen(false)} title="12-word recovery phrase">
        <p className="mb-3 text-[11px] leading-relaxed text-ash">
          Keep these words offline. They are derived from your Brain-Key for @{session.username}.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {session.recoveryPhrase.map((word, i) => (
            <div key={word + i} className="rounded-xl border border-hairline bg-black px-2 py-2.5 text-center">
              <span className="mr-1 text-[10px] font-bold tabular-nums text-muted">{i + 1}</span>
              <span className="font-grotesk text-[13px] font-bold text-white">{word}</span>
            </div>
          ))}
        </div>
      </Modal>

      <Modal open={passwordOpen} onClose={() => setPasswordOpen(false)} title="Change master password">
        <div className="space-y-3">
          <input
            type="password"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            placeholder="Current master password"
            className="w-full rounded-2xl border border-hairline bg-black px-4 py-3 text-sm text-white placeholder:text-muted focus:border-white focus:outline-none"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New master password"
            className="w-full rounded-2xl border border-hairline bg-black px-4 py-3 text-sm text-white placeholder:text-muted focus:border-white focus:outline-none"
          />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Confirm new password"
            className="w-full rounded-2xl border border-hairline bg-black px-4 py-3 text-sm text-white placeholder:text-muted focus:border-white focus:outline-none"
          />
          {error ? <p className="text-xs font-bold text-white">{error}</p> : null}
          <button
            onClick={() => void savePassword()}
            className="w-full rounded-full bg-white py-3 text-sm font-extrabold text-black transition active:scale-[0.98]"
          >
            Re-encrypt vault
          </button>
        </div>
      </Modal>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: IconName; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <Icon name={icon} size={15} className="text-ash" />
        <h2 className="text-xs font-bold uppercase tracking-widest text-ash">{title}</h2>
      </div>
      <div className="divide-y divide-hairline rounded-3xl border border-hairline bg-charcoal">
        {children}
      </div>
    </section>
  );
}

function Row({
  icon,
  label,
  hint,
  onClick,
  action,
  danger = false,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  onClick?: () => void;
  action?: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-elevated">
      <Icon name={icon} size={17} className={danger ? 'text-white' : 'text-ash'} />
      <span className="min-w-0 flex-1">
        <span className={`block text-[13px] font-bold ${danger ? 'text-white' : 'text-white'}`}>{label}</span>
        {hint ? <span className="block truncate text-[11px] text-muted">{hint}</span> : null}
      </span>
      {action ?? <Icon name="chevronRight" size={15} className="text-muted" />}
    </button>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-bold text-white">{label}</span>
        <span className="block text-[11px] text-muted">{hint}</span>
      </span>
      <button
        onClick={() => {
          onChange(!value);
          void safeHaptic('light');
        }}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${value ? 'bg-white' : 'bg-strong'}`}
        aria-label={label}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-black transition-all ${value ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
        <span className="text-ash">{label}</span>
        <span className="tabular-nums text-white">{value.toFixed(1)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-white"
        aria-label={label}
      />
    </div>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-hairline bg-black px-2 py-2.5">
      <div className="font-display text-sm font-extrabold tabular-nums text-white">{value}</div>
      <div className="text-[9px] font-bold uppercase tracking-wider text-ash">{label}</div>
    </div>
  );
}
